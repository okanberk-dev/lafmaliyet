/**
 * Sayımın kesinleşmesi ve dönem mührü (tasarım docs/planlar/surekli-stok.md §10.1, §10.2, §4.4; ST1-6 dilim 1). Saf:
 * veritabanı yok; sunucu tarafı src/server/stok-defteri-muhur.ts.
 *
 * - **Kesinleşme (§10.1):** ay sonu sayımı ertesi ayın 11'i 05:00'te (personelin düzeltme penceresi 10'unda kapanır; iş günü
 *   kuralı), ay Dönem kapanışı ile kapanırsa ya da yönetici "Dönemi mühürle" derse, hangisi önce.
 * - **Dönemi kapatan sayım:** açılış sayımından sonraki İLK tam ay sonu sayımı; ayı bitmiş olmalı (süren ayın sayımı değil).
 * - **Mühür:** dönem kapatan sayımın ayının son gününe kadar yürür; kalem başına fark = sayılan − beklenen, `sayim_farki`
 *   hareketi o günün bütün hareketlerinden sonra (fifo.ts orderMoves). Eksi fark (kaçak) defterin sıradaki çıkacak
 *   katmanlarından (FIFO, en eski), artı fark (fazla) son alış fiyatıyla (mal-girisi.ts withEntryCosts: kendisinden önceki en
 *   yeni girişin birim maliyeti, yoksa ay sonu fiyatı); dönem eksiyle kapanıyorsa artı fark önce eksiği kapatır (§5.3).
 * - **Yeni dönem** sayımın kendi FIFO katmanlarıyla açılır (§6.3 ile aynı, sayım çıpadır); defterin farkla düzeltilmiş kapanış
 *   değeri ile yeni açılış değeri arasındaki ayrım "değerleme farkı"dır, gizlenmez (§10.2).
 *
 * Mühürlenen dönemin hareketleri (farksız yürüyüş + tek sayım farkı satırı) gün + malzeme + tür + kaynak başına tek satıra
 * toplanır ve saklanır (`stock_ledger_moves`); özet `summary`'ye yazılır. Satış gibi hareketler açık dönemde görünen
 * değerleriyle kalır; artı fark eksiği kapatınca eksik parçanın yeniden değerlenmesi farkın değerindedir. Mühürden sonra
 * kaynakta olan değişiklik kapanmış dönemi değiştirmez (§4.4).
 * - **Transfer değerleme farkı (§9.3, §18 dördüncü ön koşul):** alıcının mührü gönderenin açık yürüyüşünü her zaman kendi
 *   kesimiyle okur (kesim seçimi yok). Gönderen alıcıdan SONRA mühürlenirken alıcının saklı girişi olan transfer çıkışını o
 *   donmuş değere sabitler (`transferPins`); kendi FIFO değeriyle farkı aynı türde (`transfer_cikis`), miktarsız, ayırt edici
 *   kaynaklı (`transferDiffRef`) ayrı bir satır olarak saklar; özette `transferDiff`. Fark eksi ya da artı olabilir. Yürüyüş
 *   (katmanlar, beklenen, kapanış) ve türlerin toplamı değişmez: aynı toplamın iki satıra bölünmüş gösterimi. Fark satırının
 *   doğduğu durumların tam listesi: zincir (gönderenin çıkışı alıcıdan aynı dönemde gelmiş katmandan düşer; alıcının mührü o
 *   katmanı tahmini fiyatla görür), iki mühür arasında gönderenin dönemine geç kayıt (fatura, mal girişi, düzeltme, gün sonu),
 *   gönderenin dönemi alıcınınkinden uzun (o ayın sayımı eksik ya da sonradan silindi: kesimden sonraki giriş yetmeyen çıkışı
 *   değerler), tahmini fiyatla dondurulan giriş (alıcının kesiminde yetmeyen parça ay sonu fiyatıyla göründü, gönderen sonra
 *   gerçek maliyetle yürür; daha ucuz geç girişte fark artıdır). İki şubede çıkış +
 *   giriş = 0; istisnalar: malzeme bir şubede izlenmiyor ya da yeniden sayılmalı (o satır saklanmaz, sabitlenecek ya da
 *   sabitlenen değer yoktur); miktarı tutmayan eş (uygulama yollarından oluşmaz; sunucu uyarı günlüğü yazar,
 *   `unpinnedTransferPeers`) ve yuvarlama düzeyindeki fark sabitlenmez.
 */
import { shiftMonth, type StockSheet } from "@/lib/calc/engine";
import type { Unit } from "@/lib/calc/types";
import { dateTimeTR, dateTR, locativeTR, monthLabel } from "@/lib/format";
import { monthEnd } from "@/lib/reminders";

import { openingFromSheet, startsOnFor } from "./baslangic";
import { needsRecount, unitAtCount } from "./birim";
import { onHand, type OnHandLine } from "./eldeki";
import type { LedgerMove, LedgerMoveInput, LedgerMoveKind, LedgerOpening } from "./turler";

const EPS = 1e-9;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Sayımın kesinleştiği ayın günü (ertesi ayın): personelin geçen ayın sayımını düzeltebildiği son gün 10'udur
 * (src/app/panel/sayim/logic.ts COUNT_GRACE_DAYS; test eşitliği denetler), 11'i 05:00'te pencere kapanır
 */
export const COUNT_FINAL_DAY = 11;

/** Ay sonu sayımının kesinleştiği iş günü (YYYY-MM-DD): ertesi ayın 11'i (iş günü 05:00'te başlar) */
export function countFinalDay(month: string): string {
  return `${shiftMonth(month, 1)}-${String(COUNT_FINAL_DAY).padStart(2, "0")}`;
}

/** Sayımı kesinleştiren: düzeltme penceresi kapandı, ay Dönem kapanışı ile kapandı, yönetici "Dönemi mühürle" dedi */
export type CountFinalReason = "pencere" | "kapanis" | "elle";

/**
 * Sayım kesinleşti mi (§10.1; hangisi önce). `today`: iş günü (businessDate, 05:00 kuralı); `closedMonths`: Dönem kapanışı
 * ile kapanmış aylar; `manual`: yöneticinin "Dönemi mühürle"si. Kesinleşmediyse null
 */
export function countFinality(a: { month: string; today: string; closedMonths: Iterable<string>; manual?: boolean }): CountFinalReason | null {
  if (new Set(a.closedMonths).has(a.month)) return "kapanis";
  if (a.today >= countFinalDay(a.month)) return "pencere";
  return a.manual ? "elle" : null;
}

/**
 * Dönemi kapatan sayım (§10.1): şubenin sayım kaydı olan aylarından, açılış sayımından sonraki İLK TAM ay sonu sayımı. Ayı
 * bitmiş olmalı: iş gününün ayından önce (süren ayın sayımı ay sonunda yapılır, dönemi kapatmaz). Yoksa null
 */
export function closingCountOf(a: { openingMonth: string; months: Iterable<string>; isComplete: (month: string) => boolean; today: string }): string | null {
  const thisMonth = a.today.slice(0, 7);
  const candidates = [...new Set(a.months)].filter((m) => MONTH.test(m) && m > a.openingMonth && m < thisMonth).sort();
  for (const m of candidates) if (a.isComplete(m)) return m;
  return null;
}

/** Mühürlenemezse sebebi (sunucu ve ekran aynı cümleyi kullanır) */
export function sealIssue(c: { open: boolean; closing: string | null; finality: CountFinalReason | null; finalDay?: string | null }): string | null {
  if (!c.open) return "Bu şubede açık sürekli stok yok.";
  if (!c.closing) return "Dönemi kapatacak tam bir ay sonu sayımı yok: açılıştan sonraki ayın sayımı, ay bitince ve bütün kalemler sayılınca mühürlenir.";
  if (!c.finality) return `Sayım henüz kesinleşmedi${c.finalDay ? ` (${c.finalDay} 05:00'te kesinleşir)` : ""}; yönetici isterse Dönemi mühürle diyebilir.`;
  return null;
}

// ---------------------------------------------------------------- Dönemi mühürle düğmesi, günlük iş, mühürlü dönemin notu (ST1-6 dilim 2b)

/** Günlük işin mühür ve kesinleşmede `sealed_by` / `created_by` olarak yazdığı ad (§4.2); elle mühürde yöneticinin adı yazar */
export const LEDGER_AUTO_SEALER = "otomatik";

/**
 * Mührün `bekliyor` nedeninin türü (sunucu src/server/stok-defteri-muhur.ts SealResult; günlük iş ve ekran bununla ayırır,
 * metinle değil):
 * - `kesinlesmedi`: dönemi kapatan tam sayım yok ya da henüz kesinleşmedi. Olağan bekleyiş; günlük iş bildirmez.
 * - `gecici`: yarış (dönem okunurken değişti: stok hareketi, karşı şubenin mührü, açılış dondurma) ya da defterin kilidi
 *   süre sınırında alınamadı. Kendiliğinden geçer; günlük iş not yazar, ertesi sabah yeniden bakar.
 * - `engel`: kendiliğinden çözülmeyen (maliyeti okunamayan gelen transfer). Biri bir şey yapmadıkça her sabah aynı kalır;
 *   günlük işte adım HATA sayılır (iş "kısmen": zil ve e-posta), ekranda düğme basılamaz.
 */
export type SealWait = "kesinlesmedi" | "gecici" | "engel";

/**
 * Maliyeti okunamayan gelen transferin engel metni (sunucu ve ekran aynı cümleyi kullanır): hangi şubeden, hangi gün, neden ve
 * ne yapılacağı. Rakam yok
 */
/** Mührü durduran engel: maliyeti okunamayan ilk gelen transferin gönderen şubesi (adı), günü ve kalan transfer sayısı */
export interface SealBlocker {
  from: string;
  date: string;
  more: number;
}

export function sealBlockedText(a: SealBlocker): string {
  return `Bu dönemde ${a.from} şubesinden gelen transfer var (${dateTR(a.date)}${a.more > 0 ? ` ve ${a.more} transfer daha` : ""}) ve gönderen şubenin o günü artık güncel döneminde değil (sürekli stok durdurulup yeniden başlatıldı ya da çıkış o günün mühürlü kaydında yok): transferin maliyeti okunamıyor. Bu kendiliğinden düzelmez: dönem, o transfer iptal edilince mühürlenir (Stok sayımı › Mal girişi › Son kayıtlar, yönetici).`;
}

/**
 * Engelin KISA satırı (sabah işinin hatası; zil 200, sabah e-postası 300 karakterde keser): ne olduğu ve ne yapılacağı,
 * şube adı hariç (adımı şubeyle başlatır). Uzun açıklama (`sealBlockedText`) adımın notunda, Günlük işler'de ve kartta
 */
export function sealBlockedShort(a: SealBlocker): string {
  return `dönem mühürlenemiyor; ${a.from} şubesinden gelen ${dateTR(a.date)}${a.more > 0 ? ` (+${a.more})` : ""} transferinin maliyeti okunamıyor. Transfer iptal edilince mühürlenir (Mal girişi › Son kayıtlar).`;
}

/** Kapatan dönemin (açılış günü – kapatan sayımın ayının son günü) bekleyen kayıtları: onay penceresi sayılarıyla söyler */
export interface LedgerSealPending {
  /** Bekleyen girişler (bilgi satırı hariç: geç fatura bir şey beklemez) */
  entries: number;
  /** Bekleyen satışlar (ürüne bağlanmamış ya da reçetesiz satırlar) */
  sales: number;
  /** Gün sonu gelmeyen günler (kapalı işaretli olmayan) */
  missingDays: number;
}

/**
 * Açık dönemin mühür durumu (Eldeki stok'un "Dönem mührü" kartı): dönemi kapatacak sayım (yoksa null), kesinleşip
 * kesinleşmediği, mührü durduran engel ve bekleyen kayıtlar. Düğme yalnız kapatan sayım varken ve engel yokken basılır
 * (`sealButtonIssue`); kesinleşmemiş sayımı yönetici beklemeden mühürleyebilir (§10.1, kesinleşme "elle")
 */
export interface LedgerSealState {
  /** Açık dönemin kimliği (düğme bunu gönderir: çift tıklama ya da arada başka mühür ikinci dönemi mühürlemesin) */
  periodId: number;
  /** Açık dönemin ilk günü */
  startsOn: string;
  /** Açılış sayımının ayı */
  openingMonth: string;
  /** Dönemi kapatacak sayımın ayı (açılıştan sonraki ilk tam ay sonu sayımı, ayı bitmiş); yoksa null. Düğme bunu da gönderir */
  closingMonth: string | null;
  /** Kapatan sayım kesinleştiyse nedeni (pencere kapandı ya da ay Dönem kapanışı ile kapandı); değilse null */
  finality: CountFinalReason | null;
  /**
   * Mührü durduran, kendiliğinden çözülmeyen engel (`sealBlockedText`; mühürle aynı ön denetim, src/server/data/stok-defteri.ts
   * sealBlocker); yoksa ya da kapatan sayım yoksa null
   */
  blocked: string | null;
  /** Kapatan dönemin bekleyen kayıtları; kapatan sayım yoksa hepsi 0 */
  pending: LedgerSealPending;
}

/** Düğme basılamıyorsa nedeni (sade Türkçe; sunucunun iletisiyle aynı cümle, `sealIssue` ve engel); basılabiliyorsa null */
export function sealButtonIssue(s: LedgerSealState | null): string | null {
  if (!s) return sealIssue({ open: false, closing: null, finality: null });
  if (!s.closingMonth) return sealIssue({ open: true, closing: null, finality: null });
  return s.blocked;
}

/**
 * Kartın açıklaması: düğme neden basılamıyor (engel varsa engel ve ne yapılacağı; kendiliğinden mühür vaadi YOK), ya da sayım
 * ne zaman kesinleşir ve günlük iş ne zaman kendiliğinden mühürler. Rakam yok
 */
export function sealStateText(s: LedgerSealState | null): string {
  if (!s?.closingMonth) return sealButtonIssue(s) ?? "";
  const month = monthLabel(s.closingMonth);
  if (s.blocked) return `Dönem ${month} sayımıyla mühürlenemiyor, günlük iş de mühürlemez. ${s.blocked}`;
  return s.finality
    ? `${month} sayımı kesinleşti; dönem sabahki günlük işte (08:00–09:00) kendiliğinden mühürlenir. Hemen kapatmak için Dönemi mühürle'ye basın.`
    : `${month} sayımı ${dateTR(countFinalDay(s.closingMonth))} 05:00'te kesinleşir; o sabah günlük iş dönemi kendiliğinden mühürler. Beklemeden kapatmak için Dönemi mühürle'ye basın.`;
}

/**
 * Bekleyen kayıtların satırı (onay penceresi): dönemde bekleyen giriş, bekleyen satış ya da gün sonu gelmeyen gün varsa
 * sayılarıyla; yoksa null (satır görünmez)
 */
export function sealPendingLine(p: LedgerSealPending): string | null {
  const parts = [
    ...(p.entries > 0 ? [`${p.entries} bekleyen giriş`] : []),
    ...(p.sales > 0 ? [`${p.sales} bekleyen satış`] : []),
    ...(p.missingDays > 0 ? [`gün sonu gelmeyen ${p.missingDays} gün`] : []),
  ];
  if (!parts.length) return null;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} ve ${parts.at(-1)}`;
  return `Dönemde ${list} var: mühürlenince bunlar dönemin sayım farkına girer; sonradan gelse ya da düzeltilse de bu döneme yazılmaz.`;
}

/**
 * "Dönemi mühürle"nin onay penceresi: hangi şube, hangi günler kapanır; bekleyen kayıtlar (varsa); mühürden sonra o günlere
 * panelden ve kasadan stok hareketi yazılamaz ve o günlerin kaydı iptal edilemez (§18 ön koşul 2); personel o ayın sayımını
 * değiştiremez (ön koşul 3); ekrandan geri alınamaz. Kendiliğinden mühür yalnız engel yoksa anılır. Rakam yalnız tarih ve
 * bekleyen kayıtların sayısı. Kapatan sayım yoksa çağrılmaz (düğme basılamaz)
 */
export function sealConfirmText(a: { branch: string; state: LedgerSealState & { closingMonth: string } }): { title: string; lines: string[] } {
  const { branch, state } = a;
  const endsOn = sealEndsOn(state.closingMonth);
  const month = monthLabel(state.closingMonth);
  const span = `${dateTR(state.startsOn)} – ${dateTR(endsOn)}`;
  const pending = sealPendingLine(state.pending);
  const auto = state.blocked
    ? null
    : state.finality
      ? "Sayım kesinleşti: basmazsanız dönem sabahki günlük işte kendiliğinden mühürlenir."
      : `Sayım normalde ${dateTR(countFinalDay(state.closingMonth))} 05:00'te kesinleşir ve dönem o sabah kendiliğinden mühürlenir; şimdi mühürlerseniz beklemeden kesinleşir.`;
  return {
    title: `${branch}: stok dönemi ${dateTR(endsOn)} tarihine kadar mühürlensin mi?`,
    lines: [
      `${branch} şubesinin stok dönemi (${span}) ${month} sayımıyla kapanır: dönemin hareketleri ve sayım farkı saklanır, yeni dönem ${dateTR(startsOnFor(state.closingMonth))} tarihinden ${month} sayımıyla açılır.`,
      ...(pending ? [pending] : []),
      `Mühürden sonra ${span} günlerine panelden ve kasadan stok hareketi (mal girişi, düzeltme, transfer) yazılamaz; o günlerin kayıtları iptal edilemez.`,
      `Personel ${month} sayımını artık değiştiremez.`,
      ...(auto ? [auto] : []),
      "Mühür ekrandan geri alınamaz. Stok sayımı, Gelir-gider ve kapalı aylar değişmez.",
    ],
  };
}

/**
 * Günlük işin ucuz ön bakışı (veritabanında dönem satırı ve kapalı aylar; model yok): açık dönemde bu sabah yapılacak iş
 * OLABİLİR mi. `freeze`: açılış dondurulmamış ve açılış sayımı kesinleşmiş (kesin iş). `seal`: açılıştan sonra ayı bitmiş ve
 * kesinleşmiş bir ay var (gerekli koşul: mühür ayrıca o ayın sayımının tam olmasını ister, `closingCountOf`). İkisi de false
 * ise mühür çekirdeği de hiçbir şey yazmazdı (kapatan sayım her zaman bu aralıktadır): şubeye hiç inilmez
 */
export function ledgerWorkByDate(a: { openingMonth: string; openingFrozen: boolean; today: string; closedMonths: Iterable<string> }): { freeze: boolean; seal: boolean } {
  const closed = [...a.closedMonths];
  const freeze = !a.openingFrozen && countFinality({ month: a.openingMonth, today: a.today, closedMonths: closed }) !== null;
  const thisMonth = a.today.slice(0, 7);
  let seal = false;
  for (let m = shiftMonth(a.openingMonth, 1); m < thisMonth; m = shiftMonth(m, 1)) {
    if (countFinality({ month: m, today: a.today, closedMonths: closed })) {
      seal = true;
      break;
    }
  }
  return { freeze, seal };
}

/**
 * Şubenin son mühürlü dönemi (yönetici; Eldeki stok): hangi aylar, hangi günler, ne zaman, elle mi kendiliğinden mi. Rakam
 * yok. Mühürlü dönem yoksa null. `periods`: şubenin dönemleri (sıra fark etmez)
 */
export function lastSealedNote(
  periods: readonly { status: string; openingCountMonth: string; closingCountMonth: string | null; startsOn: string; sealedAt: Date | string | null; sealedBy: string | null }[],
): string | null {
  const p = periods.filter((x) => x.status === "muhurlu" && x.closingCountMonth).sort((a, b) => (a.startsOn < b.startsOn ? 1 : a.startsOn > b.startsOn ? -1 : 0))[0];
  if (!p?.closingCountMonth) return null;
  const how = p.sealedBy === LEDGER_AUTO_SEALER ? "kendiliğinden (günlük iş)" : `elle${p.sealedBy ? ` (${p.sealedBy})` : ""}`;
  return `${monthLabel(p.openingCountMonth)} sayımından ${monthLabel(p.closingCountMonth)} sayımına (${dateTR(p.startsOn)} – ${dateTR(sealEndsOn(p.closingCountMonth))}) · ${p.sealedAt ? `${dateTimeTR(p.sealedAt)} · ` : ""}${how}`;
}

// ---------------------------------------------------------------- Mühürlü dönemin kapısı (ST1-6 dilim 2a, plan §18)

/** Mühürlü dönemin günleri: ilk günü ve kapanış sayımının ayının son günü (ikisi dahil) */
export interface SealedSpan {
  startsOn: string;
  endsOn: string;
}

/**
 * Tarih şubenin MÜHÜRLÜ bir döneminde mi (tek tanım; mal girişi, düzeltme, transfer ve iptal yazımı bunu kullanır,
 * src/server/stok-defteri-muhurlu.ts). Mühürlü dönem donmuştur: o döneme yazılan kayıt hiçbir döneme girmezdi. Açık,
 * durdurulmuş ya da hiç dönemi olmayan şube mühürlü sayılmaz (bugünkü gibi davranır). `periods`: şubenin dönemleri
 */
export function sealedPeriodOn(periods: readonly { status: string; startsOn: string; closingCountMonth: string | null }[], date: string): SealedSpan | null {
  for (const p of periods) {
    if (p.status !== "muhurlu" || !p.closingCountMonth) continue;
    const endsOn = sealEndsOn(p.closingCountMonth);
    if (p.startsOn <= date && date <= endsOn) return { startsOn: p.startsOn, endsOn };
  }
  return null;
}

/** Şubenin mühürlü döneminin yeri: "Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026)" */
const sealedWhere = (branch: string, span: SealedSpan) => `${branch} şubesinin mühürlenmiş stok döneminde (${dateTR(span.startsOn)} – ${dateTR(span.endsOn)})`;

/**
 * Mühürlü döneme mal girişi ya da düzeltme yazımının ya da bir kaydın iptalinin reddi: tarih, şube, dönemin aralığı ve ne
 * yapılacağı. Yeni dönemin açılışı o dönemin sayımıdır (§8.3, §10.2): o günkü hareket sayımda zaten vardır (gelen mal sayıldı,
 * çıkan mal sayımda yoktu); bugünün tarihiyle yeniden girmek onu yeni dönemde ikinci kez sayar (gelen malda sahte fazla, çıkan
 * malda ertesi sayımda sahte kazanç). Yalnız sayımdan SONRA olan hareket bugünün tarihiyle girilir. Mühürlü dönemdeki hatalı
 * kayıt da o dönemin sayım farkına zaten yansıdı, yeni döneme düzeltme girilmez (bağımsız incelemeler, 5 Aralık 2026). Giriş
 * ve düzeltme (iki yön) tek metin; transfer `sealedTransferIssue`. Miktar, tutar ve sayı yok (personel görebilir, K9)
 */
export function sealedWriteIssue(a: { date: string; branch: string; span: SealedSpan; action: "yazim" | "iptal" }): string {
  const where = sealedWhere(a.branch, a.span);
  return a.action === "yazim"
    ? `${dateTR(a.date)} günü ${where}: o döneme kayıt yazılmaz. O dönemin sayımı o günkü hareketi zaten içerir (gelen mal sayıldı, çıkan mal sayımda yoktu); yeniden girmeyin. Hareket sayımdan sonra olduysa bugünün tarihiyle girin.`
    : `Bu kayıt (${dateTR(a.date)}) ${where}: iptal edilmez. O dönemin sayım farkı bunu zaten içeriyor; yeni döneme düzeltme girmeyin.`;
}

/** Transferin bir tarafı: şubenin adı ve tarih o şubenin mühürlü dönemindeyse dönemin günleri (değilse null) */
export interface TransferSide {
  branch: string;
  span: SealedSpan | null;
}

/**
 * Mühürlü döneme transfer yazımının reddi (en az bir taraf mühürlü): hangi şubenin dönemi mühürlü (ikisi de olabilir) ve ne
 * yapılacağı. Mühürlü şubenin sayımı bu hareketi zaten içerir, o şubeye kayıt girilmez; öbür şube mühürlü değilse hareket orada
 * aynı günün tarihiyle tek taraflı girilir: mal o şubeye geldiyse mal girişi, o şubeden çıktıysa eksi düzeltme (öbür şubenin
 * dönemi o güne açık değilse o yazım kendi iletisiyle reddedilir). Yalnız metin seçer; ret kararı `sealedWriteCheck`'te.
 * Miktar, tutar ve sayı yok (K9)
 */
export function sealedTransferIssue(a: { date: string; from: TransferSide; to: TransferSide }): string {
  const day = dateTR(a.date);
  const { from, to } = a;
  if (from.span && to.span)
    return `${day} günü iki şubenin de stok dönemi mühürlenmiş: ${from.branch} (${dateTR(from.span.startsOn)} – ${dateTR(from.span.endsOn)}) ve ${to.branch} (${dateTR(to.span.startsOn)} – ${dateTR(to.span.endsOn)}). Bu transfer yazılmaz; iki şubenin sayımı da bu hareketi zaten içerir, hiçbir şubeye kayıt girmeyin.`;
  if (from.span)
    return `${day} günü ${sealedWhere(from.branch, from.span)}: bu transfer yazılmaz. ${from.branch} şubesinin sayımı bu hareketi zaten içerir; o şubeye kayıt girmeyin. Malı ${to.branch} şubesine aynı günün tarihiyle mal girişi olarak girin.`;
  if (to.span)
    return `${day} günü ${sealedWhere(to.branch, to.span)}: bu transfer yazılmaz. ${to.branch} şubesinin sayımı bu hareketi zaten içerir; o şubeye kayıt girmeyin. Çıkan malı ${from.branch} şubesinde aynı günün tarihiyle eksi düzeltme olarak girin.`;
  throw new Error("sealedTransferIssue: iki taraf da mühürlü değil");
}

/**
 * Yönetici ayı mühürlediyse personelin o aya sayım düzeltme penceresi kapanır (§10.1, kesinleşme "elle"). Miktar, tutar ve
 * sayı yok (K9)
 */
export const STAFF_SEALED_COUNT_MESSAGE = "Bu ayın sayımı yönetici tarafından mühürlendi; personel artık değiştiremez. Düzeltme gerekiyorsa yöneticiye haber verin.";

// ---------------------------------------------------------------- Mühürden sonra sayım (ST1-6 dilim 6-3a, docs/STOK-DEFTERI.md §10d)

/**
 * Sayım yazımı şubenin defter kilidini paylaşımlı biçimde bekler; özel biçimini yalnız mühür değil mal girişi, transfer,
 * iptal, başlatma ve durdurma, "Kalanları 0 say" ve karşı şubenin mührü de tutar. Süre dolarsa hiçbir şey yazılmaz, kişi
 * yeniden kaydeder
 */
export const COUNT_LEDGER_BUSY_TEXT = "Stok defteri şu an başka bir kayıt yazıyor; birkaç saniye sonra yeniden kaydedin.";

/**
 * Veritabanı mührü geri çevirdi (tetik, kısıt) ya da yazım düştü: işlem geri alındı. Sabah işinin zil ve e-posta satırı ve
 * düğmenin iletisi; tam hata yalnız sunucu günlüğünde (sorgu iletisi SQL'i ve özet JSON'unu taşır)
 */
export const SEAL_WRITE_FAILED_TEXT = "Stok mührü yazılamadı; ayrıntı sunucu kaydında.";
/** Açılış dondurma veritabanında düştü (sabah işinin satırı; tam hata sunucu günlüğünde) */
export const OPENING_WRITE_FAILED_TEXT = "Stok açılışı yazılamadı; ayrıntı sunucu kaydında.";

/** Şube adları: "Marina", "Tuzla ve Marina" */
const branchList = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} ve ${names[names.length - 1]}`);

/**
 * Personel, herhangi bir şubede mühürlü dönemi kapatan aya "Listeye ekle" yapamaz (açık soru 1, karar b): sayım listesi
 * şubelerde ortaktır, kalem o şubenin mühürlü sayımına da girerdi. Kendi şubesi o ayda mühürlüyse önce
 * STAFF_SEALED_COUNT_MESSAGE söylenir; bu metin yalnız başka şube mühürlüyken (Listede olmayanlar kendi şubesinde açık).
 * Miktar, tutar ve sayı yok (K9)
 */
export function staffSealedListIssue(month: string, branches: readonly string[]): string {
  return `${monthLabel(month)} sayımı ${locativeTR(branchList(branches))} mühürlendi; liste şubelerde ortak olduğu için bu aya kalem eklenmez. Malı Listede olmayanlar'a yazın; kalem içinde bulunduğumuz aydan eklenebilir.`;
}

/**
 * Yönetici mühürlü aya kalem ekledi (izinli): eklemenin yanıtında görünen uyarı. Liste ortak: kalem mühürlü şubenin o ayki
 * listesine de girer, sayılana dek o şubenin sayımı eksik görünür
 */
export function adminSealedListNote(month: string, branches: readonly string[]): string {
  const many = branches.length > 1;
  const where = many ? "bu şubelerin" : "o şubenin";
  return `${monthLabel(month)} sayımı ${branchList(branches)} ${many ? "şubelerinde" : "şubesinde"} mühürlü. Eklenen kalem ${where} mühürlü stok dönemine kendiliğinden geçmez; kalem sayılana dek ${where} ${monthLabel(month)} sayımı eksik görünür.`;
}

/**
 * Stok sayımı'nda yöneticiye: gösterilen ay şubenin mühürlü bir stok dönemini kapatıyor. Sayım yönetici için açık kalır;
 * düzeltme mühürlü döneme (sayım farkı, sonraki dönemin açılışı) kendiliğinden geçmez
 */
export function sealedCountNotice(branch: string, span: SealedSpan): { title: string; text: string } {
  return {
    title: "Bu ayın sayımı mühürlü bir stok dönemini kapatıyor",
    text: `Bu ayın sayımı ${branch} şubesinin mühürlenmiş stok dönemini (${dateTR(span.startsOn)} – ${dateTR(span.endsOn)}) kapatıyor. Burada yaptığınız düzeltme stok defterine kendiliğinden geçmez.`,
  };
}

/** Sayım farkı hareketinin kaynağı ("sayim:2026-12": dönemi kapatan sayım) */
export const countDiffRef = (month: string) => `sayim:${month}`;

/** Miktar ve değer (malzemenin kendi biriminde; değer KDV hariç TL, yuvarlanmaz) */
export interface QtyValue {
  qty: number;
  value: number;
}

/** Transfer değerleme farkı satırının kaynağı: çıkan satırın kaynağına bağlı ("transfer-farki:giris:12") */
export const transferDiffRef = (outRef: string) => `transfer-farki:${outRef}`;

/**
 * Saklı satır transfer değerleme farkı mı (`transfer_cikis` türünde, miktarsız): transfer maliyeti DEĞİLDİR. Gelen transferin
 * maliyetini okuyanlar (loadSealedTransferOuts, transferCostsFrom) kaynağı tam eşleyerek ve yalnız eksi miktarlı satırı okur
 */
export const isTransferDiffRef = (ref: string | null | undefined): boolean => !!ref && ref.startsWith("transfer-farki:");

/**
 * Alıcının mühürde saklı girişleri (§9.3, §18 dördüncü ön koşul): gönderenin çıkan satırının kaynağı (`giris:<kimlik>`) →
 * alıcının saklı `transfer_giris` satırının miktarı ve değeri (artı). Gönderen mühürlenirken bu çıkışlar o değere sabitlenir
 */
export type TransferPins = ReadonlyMap<string, QtyValue>;

/** Çıkan miktar (eksi) alıcının saklı girişinin miktarını (artı) tutuyor mu: tutmayan eş sabitlenmez */
const pinQtyMatches = (outQty: number, pinQty: number) => Math.abs(pinQty + outQty) <= 1e-6 * Math.max(1, Math.abs(outQty));

/**
 * Mührün saklanacak satırlarında miktarı alıcının saklı girişini tutmayan transfer çıkışları (saf): `pinTransferOuts` bunları
 * sessizce sabitlemez (iki şubede çıkış + giriş = 0 o çiftte tutmaz). Uygulama yollarından oluşmaz (transferin iki satırı
 * aynı miktarla yazılır); sunucu uyarı günlüğü yazar. Çıkışı saklanmayan eş (malzeme gönderende izlenmiyor ya da yeniden
 * sayılmalı) burada yoktur: o durum beklenen istisnadır
 */
export function unpinnedTransferPeers(rows: readonly SealMoveRow[], pins: TransferPins): { ref: string; outQty: number; pinQty: number }[] {
  const outQty = new Map<string, number>();
  for (const r of rows) if (r.kind === "transfer_cikis" && r.ref && pins.has(r.ref)) outQty.set(r.ref, (outQty.get(r.ref) ?? 0) + r.qty);
  return [...outQty].filter(([ref, q]) => !pinQtyMatches(q, pins.get(ref)!.qty)).map(([ref, q]) => ({ ref, outQty: q, pinQty: pins.get(ref)!.qty }));
}

/**
 * Gönderenin hareketlerinde alıcının saklı girişi olan transfer çıkışlarını sabitler (saf): çıkışın değeri alıcının donmuş
 * girişinin eksisi olur; FIFO değeriyle farkı aynı gün, aynı türde (`transfer_cikis`), miktarsız, `transferDiffRef` kaynaklı
 * ayrı bir satırdır (eksi ya da artı). İkisinin toplamı FIFO değeridir: yürüyüş ve türlerin toplamı değişmez. Miktarı tutmayan
 * eş (olmamalı; sunucu `unpinnedTransferPeers` ile uyarı yazar) ve yuvarlama düzeyindeki fark sabitlenmez. Girdi değişmez
 */
export function pinTransferOuts(moves: readonly LedgerMove[], pins: TransferPins): LedgerMove[] {
  if (!pins.size) return [...moves];
  const out: LedgerMove[] = [];
  for (const m of moves) {
    const pin = m.kind === "transfer_cikis" && m.ref ? pins.get(m.ref) : undefined;
    const diff = pin ? m.value + pin.value : 0;
    if (!pin || !pinQtyMatches(m.qty, pin.qty) || Math.abs(diff) <= 1e-6 * Math.max(1, Math.abs(pin.value))) {
      out.push(m);
      continue;
    }
    out.push({ ...m, value: -pin.value });
    out.push({ date: m.date, kind: "transfer_cikis", qty: 0, value: diff, shortQty: 0, ref: transferDiffRef(m.ref!) });
  }
  return out;
}

/** Mühürlenen dönemin bir malzemesi (özetin satırı). Miktarlar malzemenin kendi biriminde; ekran `factor` ile çevirir */
export interface SealLine {
  ingredientId: number;
  name: string;
  group: string;
  /** Açılıştaki sayım birimi ve çarpanı */
  countUnit: string;
  factor: number;
  opening: QtyValue;
  /**
   * Türe göre hareket toplamları (başlangıç ve sayım farkı hariç), farksız yürüyüşten: açılış + türler = beklenen. Saklanan
   * satırların türe göre toplamıyla aynıdır: `transfer_cikis` transfer değerleme farkını da içerir (gönderenin FIFO değeri)
   */
  kinds: Partial<Record<LedgerMoveKind, QtyValue>>;
  /**
   * Transfer değerleme farkı (sürüm 2; değer, miktarsız): `kinds.transfer_cikis.value`'nun transfer maliyeti OLMAYAN parçası.
   * Gönderen alıcıdan sonra mühürlendi ve çıkışını alıcının saklı girişine sabitledi; kendi FIFO değeriyle farkı (eksi: FIFO
   * değeri alıcının dondurduğundan büyük; artı: küçük). Transfer maliyeti = `kinds.transfer_cikis.value − transferDiff`
   * (alıcının girişinin eksisi); raporlar "Transfer (giden)"i böyle, farkı ayrı gösterir. Sürüm 1 özetinde yok (0 say)
   */
  transferDiff?: number;
  /** Beklenen: dönem sonundaki defter bakiyesi, farktan önce (eksi olabilir) */
  expected: QtyValue;
  /** Sayılan miktar (dönemi kapatan sayım, kendi biriminde); sayılmadıysa ya da yeniden sayılmalıysa null */
  counted: number | null;
  /**
   * Sayım farkı: miktar sayılan − beklenen; değer kapanış − beklenen (eksi kaçak, artı fazla). Artı fark dönemin eksiğini
   * kapatırsa eksik parçanın yeniden değerlenmesi de buradadır. Fark yoksa (sayılmadı, yeniden sayılmalı) null
   */
  diff: QtyValue | null;
  /** Defterin farkla düzeltilmiş kapanışı */
  closing: QtyValue;
  /** Yeni dönemin açılışı (sayımın kendi FIFO değeri); sayılmadıysa null */
  next: QtyValue | null;
  /** Değerleme farkı = yeni açılış değeri − kapanış değeri (§10.2; sayılmayan kalemde kapanış değerinin eksisi) */
  valuation: number;
  /** Birim ailesi açılıştan sonra değişti: hareketleri bakiyeye katılmadı, fark yazılmadı */
  recount: boolean;
  /** Farktan önce eksiyle kapanıyordu (eksik parti: girişi kaydedilmemiş ya da gecikmiş) */
  short: boolean;
}

/** Mühürde saklanan hareket (gün + malzeme + tür + kaynak başına bir satır) */
export interface SealMoveRow {
  ingredientId: number;
  date: string;
  kind: LedgerMoveKind;
  /** İşaretli, malzemenin kendi biriminde */
  qty: number;
  /** FIFO değeri, KDV hariç, yuvarlanmaz */
  value: number;
  ref: string | null;
}

/** Dönem özeti (`stock_ledger_periods.summary`) */
export interface LedgerSealSummary {
  /**
   * Biçimin sürümü (özet sonradan genişlerse eski mühürler ayırt edilsin). 2: satırda ve toplamda `transferDiff` (transfer
   * değerleme farkı, §18 dördüncü ön koşul); 1'i okuyan yerler aynen okur (yalnız alan yok)
   */
  version: 1 | 2;
  openingMonth: string;
  closingMonth: string;
  startsOn: string;
  endsOn: string;
  lines: SealLine[];
  /**
   * Defterde izlenmeyen malzemeler: başlangıç sayımında yok (sayım listesine sonradan girmiş), dönemde hareketi ya da kapanış
   * sayımı var. Hareketleri dönemde düşmedi; yeni dönem sayımlarıyla açılır
   */
  untracked: { ingredientId: number; name: string; counted: number | null; next: number }[];
  /** İzlenmeyen kalemlerin değeri (su ve buz, listede olmayanlar): açılışta ve yeni açılışta */
  extras: { opening: number; next: number };
  totals: {
    /** Açılış değeri (şubenin açılış sayımı tutarı: malzemeler + izlenmeyenler) */
    openingValue: number;
    /** Beklenenin değeri (izlenen malzemeler) */
    expectedValue: number;
    /** Kaçak (eksi farkların toplamı, ≤ 0), fazla (artı farkların toplamı, ≥ 0), net */
    loss: number;
    gain: number;
    diffValue: number;
    /** Farkla düzeltilmiş kapanış (izlenen malzemeler) */
    closingValue: number;
    /** Yeni dönemin açılış değeri (kapanış sayımının Stok sayımı tutarı: malzemeler + izlenmeyenler) */
    nextOpeningValue: number;
    /** Değerleme farkı (izlenen malzemeler): Σ (yeni açılış − kapanış) */
    valuationDiff: number;
    /** İzlenmeyen malzemelerin yeni açılıştaki değeri */
    untrackedValue: number;
    /** Transfer değerleme farkı (izlenen malzemeler; sürüm 2, sürüm 1'de yok): Σ satırların `transferDiff`'i */
    transferDiff?: number;
  };
  /** "Olduğundan büyük görünebilir" uyarıları (§10.3): okuyucu verir, mühür olduğu gibi saklar */
  warnings: SealWarnings;
}

export interface SealWarnings {
  /** Gün sonu gelmeyen (kapalı işaretli olmayan) günler: o günlerin satışı düşmedi */
  missingDays: string[];
  /** Bekleyen satış satırı (bağlanmamış ya da reçetesiz ürün) */
  pendingSales: number;
  /** Bekleyen giriş satırı (Bekleyenler) */
  pendingEntries: number;
  /** Farktan önce eksiyle kapanan kalem */
  shortLines: number;
  /** Yeniden sayılmalı kalem */
  recount: number;
  /** Kapanış sayımında boş (sayılmadı) kalem */
  uncounted: number;
}

/** Mührün sonucu: saklanacak hareketler, özet ve yeni dönemin açılışı */
export interface LedgerSeal {
  closingMonth: string;
  endsOn: string;
  moves: SealMoveRow[];
  summary: LedgerSealSummary;
  /** Yeni dönemin açılışı: kapanış sayımının FIFO katmanları (şube kipi), ilk günü kapanış ayının ertesi ayının 1'i */
  nextOpening: LedgerOpening;
}

/** Dönemin son günü: kapanış sayımının ayının son günü */
export const sealEndsOn = (closingMonth: string) => monthEnd(`${closingMonth}-01`);

/**
 * Dönemi mühürler (saf). `opening`: dönemin açılışı (kesinleşmiş ya da sayımdan); `moves`: dönemin ilk gününden `endsOn`'a
 * kadar bütün hareketleri (çıkış, fatura, mal girişi, transfer, düzeltme; okuyucu süzer); `closing`: dönemi kapatan
 * sayımın Stok sayımı tablosu (şube kipi); `currentUnit`: malzemenin bugünkü birimi. Girdiler değişmez
 */
export function sealLedger(a: {
  opening: LedgerOpening;
  moves: ReadonlyMap<number, readonly LedgerMoveInput[]>;
  closing: StockSheet;
  currentUnit?: (ingredientId: number) => Unit | undefined;
  /** İzlenmeyenler listesine hiç girmeyen malzemeler (su ve buz: miktar olarak izlenmez, §5.6) */
  ignore?: ReadonlySet<number>;
  warnings?: Omit<SealWarnings, "shortLines" | "recount" | "uncounted">;
  /** Alıcının saklı girişleri: döneminde çıkan ve alıcı tarafında mühürlü girişi olan transferler (pinTransferOuts) */
  transferPins?: TransferPins;
}): LedgerSeal {
  const closingMonth = a.closing.month;
  const endsOn = sealEndsOn(closingMonth);
  if (endsOn < a.opening.startsOn) throw new Error(`Mühür: kapanış (${closingMonth}) dönemin ilk gününden (${a.opening.startsOn}) önce`);
  // Dönemin dışındaki hareket mühre girmez (okuyucu zaten süzer; burada ikinci güvence)
  const within = new Map<number, LedgerMoveInput[]>();
  for (const [id, list] of a.moves) within.set(id, list.filter((m) => m.date >= a.opening.startsOn && m.date <= endsOn && m.kind !== "sayim_farki"));

  const before = onHand(a.opening, within, a.currentUnit);
  const counted = new Map<number, { base: number; unit: Unit; name: string }>();
  for (const g of a.closing.groups)
    for (const l of g.lines) {
      if (l.qty === null || l.ingredient.priceSource === "water") continue;
      counted.set(l.ingredient.id, { base: l.qty * l.factor, unit: unitAtCount(l.ingredient.unit, l.factor, l.countUnit), name: l.ingredient.name });
    }

  // Sayım farkı: dönemin son günü, o günün bütün hareketlerinden sonra; birim maliyeti yok (artı fark son alış fiyatıyla)
  const withDiff = new Map(within);
  const openingUnit = new Map(a.opening.lines.map((l) => [l.ingredientId, l.unit]));
  const diffOf = new Map<number, number>();
  for (const l of before) {
    const c = counted.get(l.ingredientId);
    if (!c || l.recount || needsRecount(openingUnit.get(l.ingredientId)!, c.unit)) continue;
    const d = c.base - l.qty;
    diffOf.set(l.ingredientId, d);
    if (Math.abs(d) <= EPS) continue;
    withDiff.set(l.ingredientId, [...(within.get(l.ingredientId) ?? []), { date: endsOn, kind: "sayim_farki", qty: d, ref: countDiffRef(closingMonth) }]);
  }
  const after = onHand(a.opening, withDiff, a.currentUnit);

  // Transfer değerleme farkı: alıcının saklı girişi olan çıkış o değere sabitlenir, fark ayrı satır (toplam aynı)
  const pins = a.transferPins ?? new Map<string, QtyValue>();
  const pinnedMoves = before.map((b) => pinTransferOuts(b.moves, pins));

  const nextOpening = openingFromSheet(a.closing, startsOnFor(closingMonth));
  const nextById = new Map(nextOpening.lines.map((l) => [l.ingredientId, l]));
  const tracked = new Set(a.opening.lines.map((l) => l.ingredientId));

  const lines: SealLine[] = after.map((l: OnHandLine, i) => {
    const b = before[i];
    const o = a.opening.lines[i];
    const c = counted.get(l.ingredientId);
    const hasDiff = diffOf.has(l.ingredientId);
    if (hasDiff && Math.abs(l.qty - c!.base) > 1e-6 * Math.max(1, Math.abs(c!.base))) {
      throw new Error(`Mühür: ${l.name} kapanışı sayımla tutmadı (${l.qty} ≠ ${c!.base})`);
    }
    const next = nextById.get(l.ingredientId);
    // Türler farksız yürüyüşten (beklenen de oradan): artı fark eksiği kapatınca farklı yürüyüşte satışın eksik parçası
    // farkın fiyatına döner; o yeniden değerleme farkın değerindedir (kapanış − beklenen), türlere ikinci kez girmez
    const kinds: Partial<Record<LedgerMoveKind, QtyValue>> = {};
    let transferDiff = 0;
    for (const m of pinnedMoves[i]) {
      if (m.kind === "baslangic" || m.kind === "sayim_farki") continue;
      const k = (kinds[m.kind] ??= { qty: 0, value: 0 });
      k.qty += m.qty;
      k.value += m.value;
      if (isTransferDiffRef(m.ref)) transferDiff += m.value;
    }
    return {
      ingredientId: l.ingredientId,
      name: l.name,
      group: l.group,
      countUnit: l.countUnit,
      factor: l.factor,
      opening: { qty: o.qty, value: o.value },
      kinds,
      transferDiff,
      expected: { qty: b.qty, value: b.value },
      counted: hasDiff ? c!.base : null,
      diff: hasDiff ? { qty: diffOf.get(l.ingredientId)!, value: l.value - b.value } : null,
      closing: { qty: l.qty, value: l.value },
      next: next ? { qty: next.qty, value: next.value } : null,
      valuation: (next?.value ?? 0) - l.value,
      recount: l.recount,
      short: b.qty < -EPS,
    };
  });

  const untrackedIds = new Set<number>();
  for (const id of counted.keys()) if (!tracked.has(id)) untrackedIds.add(id);
  for (const [id, list] of within) if (!tracked.has(id) && list.length) untrackedIds.add(id);
  for (const id of a.ignore ?? []) untrackedIds.delete(id);
  const untracked = [...untrackedIds]
    .map((id) => {
      const next = nextById.get(id);
      const c = counted.get(id);
      return { ingredientId: id, name: c?.name ?? next?.name ?? `#${id}`, counted: c ? c.base : null, next: next?.value ?? 0 };
    })
    .sort((x, y) => x.name.localeCompare(y.name, "tr"));

  const sum = (f: (l: SealLine) => number) => lines.reduce((s, l) => s + f(l), 0);
  const diffs = lines.map((l) => l.diff?.value ?? 0);
  const warnings: SealWarnings = {
    missingDays: a.warnings?.missingDays ?? [],
    pendingSales: a.warnings?.pendingSales ?? 0,
    pendingEntries: a.warnings?.pendingEntries ?? 0,
    shortLines: lines.filter((l) => l.short).length,
    recount: lines.filter((l) => l.recount).length,
    uncounted: lines.filter((l) => !l.recount && !counted.has(l.ingredientId)).length,
  };
  const summary: LedgerSealSummary = {
    version: 2,
    openingMonth: a.opening.month,
    closingMonth,
    startsOn: a.opening.startsOn,
    endsOn,
    lines,
    untracked,
    extras: { opening: a.opening.extras.reduce((s, e) => s + e.value, 0), next: nextOpening.extras.reduce((s, e) => s + e.value, 0) },
    totals: {
      openingValue: a.opening.value,
      expectedValue: sum((l) => l.expected.value),
      loss: diffs.reduce((s, v) => (v < 0 ? s + v : s), 0),
      gain: diffs.reduce((s, v) => (v > 0 ? s + v : s), 0),
      diffValue: diffs.reduce((s, v) => s + v, 0),
      closingValue: sum((l) => l.closing.value),
      nextOpeningValue: nextOpening.value,
      valuationDiff: sum((l) => l.valuation),
      untrackedValue: untracked.reduce((s, u) => s + u.next, 0),
      transferDiff: sum((l) => l.transferDiff ?? 0),
    },
    warnings,
  };
  // Saklanan satırlar özetle aynı yürüyüşten: farksız yürüyüşün hareketleri (alıcının saklı girişi olan transfer çıkışı
  // sabitlenmiş, farkı ayrı satır) + değeri özetteki fark olan tek sayım farkı satırı (Σ satırlar = açılış + türler + fark = kapanış)
  const stored = before.map((b, i) => {
    const d = lines[i].diff;
    if (!d || Math.abs(d.qty) <= EPS) return { ingredientId: b.ingredientId, moves: pinnedMoves[i] };
    const diffMove: LedgerMove = { date: endsOn, kind: "sayim_farki", qty: d.qty, value: d.value, shortQty: 0, ref: countDiffRef(closingMonth) };
    return { ingredientId: b.ingredientId, moves: [...pinnedMoves[i], diffMove] };
  });
  return { closingMonth, endsOn, moves: sealMoveRows(stored), summary, nextOpening };
}

/**
 * Yürüyüşün hareketlerini saklanacak satırlara toplar: malzeme + gün + tür + kaynak başına bir satır (miktar ve değer
 * toplanır), yürüyüş sırasıyla. Yeniden sayılmalı malzemenin bakiyeye katılmayan hareketleri yürüyüşte de yoktur
 */
export function sealMoveRows(lines: readonly Pick<OnHandLine, "ingredientId" | "moves">[]): SealMoveRow[] {
  const out: SealMoveRow[] = [];
  for (const l of lines) {
    const byKey = new Map<string, SealMoveRow>();
    for (const m of l.moves as readonly LedgerMove[]) {
      const ref = m.ref ?? null;
      const key = `${m.date}|${m.kind}|${ref ?? ""}`;
      const row = byKey.get(key);
      if (row) {
        row.qty += m.qty;
        row.value += m.value;
        continue;
      }
      const created: SealMoveRow = { ingredientId: l.ingredientId, date: m.date, kind: m.kind, qty: m.qty, value: m.value, ref };
      byKey.set(key, created);
      out.push(created);
    }
  }
  return out;
}
