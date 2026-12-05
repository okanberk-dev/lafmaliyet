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
import { closingLayers, layersValue, type StockLayer } from "@/lib/calc/fifo";
import type { Unit } from "@/lib/calc/types";
import { dateTimeTR, dateTR, locativeTR, monthLabel, num, tl } from "@/lib/format";
import { monthEnd } from "@/lib/reminders";

import { openingFromSheet, startsOnFor } from "./baslangic";
import { needsRecount, unitAtCount } from "./birim";
import { onHand, type OnHandLine } from "./eldeki";
import { openingMoves } from "./fifo";
import { withEntryCosts } from "./mal-girisi";
import type { LedgerMove, LedgerMoveInput, LedgerMoveKind, LedgerOpening, OpeningExtra, OpeningLine } from "./turler";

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

/** Engelli birden çok şubenin ortak satırının sonu (ne yapılacağı): zil ve e-posta kesse de bu kısım kesilmez */
const SEAL_BLOCKED_TAIL = "Transfer iptal edilince mühürlenir (Mal girişi › Son kayıtlar).";

/**
 * Aynı sabah BİRDEN ÇOK şubenin mührü engellenirse tek KISA satır (sabah işinin hatası; tek şubede `${şube}: ${sealBlockedShort}`):
 * şube başına ayrı kısa satır iki şubede zilin 200 karakterini aşıyordu. Her şube transferin günüyle (gönderen şube ve uzun
 * açıklama adımın notunda); `max`'ı (satırın önüne adımın adı da eklenir) aşarsa yalnız şube adları, o da aşarsa şube sayısı.
 * Ne yapılacağı her zaman satırın sonunda
 */
export function sealBlockedShortMany(items: readonly { branch: string; blocker: SealBlocker }[], max = 180): string {
  const head = "dönem mühürlenemiyor, gelen transferin maliyeti okunamıyor:";
  const detail = items.map(({ branch, blocker: b }) => `${branch} ${dateTR(b.date)}${b.more > 0 ? ` (+${b.more})` : ""}`).join(", ");
  const line = `${head} ${detail}. ${SEAL_BLOCKED_TAIL}`;
  if (line.length <= max) return line;
  const names = `${head} ${items.length} şube (${items.map((i) => i.branch).join(", ")}). ${SEAL_BLOCKED_TAIL}`;
  return names.length <= max ? names : `${head} ${items.length} şube (ayrıntı Günlük işler'de). ${SEAL_BLOCKED_TAIL}`;
}

/**
 * Eksik sayımda uzayan dönem (sabah işinin bildirimi; sunucu src/server/stok-defteri-muhur.ts sealLedgerPeriod `incomplete`):
 * açılıştan sonra ayı bitmiş ve kesinleşmiş bir ayın sayımı var ama hiçbiri TAM değil, dönem mühürlenmez ve bir sonraki tam
 * ay sonu sayımına uzar. `month`: kesinleşmiş eksik ayların en yenisi (bildirim ay başına bir kez, bkz. `incompleteSealKey`)
 */
export interface LedgerIncomplete {
  periodId: number;
  /** Dönemin açılış sayımının ayı (dönem o sayımdan beri açık) */
  openingMonth: string;
  month: string;
  counted: number;
  total: number;
}

/**
 * Eksik sayımda dönemi uzatan ay: açılıştan sonra, ayı bitmiş (iş gününün ayından önce) ve sayımı kesinleşmiş ayların en yenisi.
 * Çağıran bunu yalnız kapatan sayım YOKKEN sorar (`closingCountOf` null): o zaman aralıktaki her ay eksik ya da hiç sayılmamıştır.
 * Kesinleşmiş ay yoksa null (olağan bekleyiş: sayım hâlâ düzeltilebilir)
 */
export function overdueCountMonth(a: { openingMonth: string; today: string; closedMonths: Iterable<string> }): string | null {
  const closed = [...a.closedMonths];
  const thisMonth = a.today.slice(0, 7);
  let last: string | null = null;
  for (let m = shiftMonth(a.openingMonth, 1); m < thisMonth; m = shiftMonth(m, 1)) {
    if (countFinality({ month: m, today: a.today, closedMonths: closed })) last = m;
  }
  return last;
}

/** Eksik sayım bildiriminin kayıt anahtarı (`notification_log`): dönem ve ay başına bir kez, her sabah yeniden gitmez */
export const incompleteSealKey = (x: Pick<LedgerIncomplete, "periodId" | "month">) => `stok-eksik:${x.periodId}:${x.month}`;

/** "65 / 109 kalem sayıldı" (liste boşsa "sayım listesi boş") */
const countedText = (x: Pick<LedgerIncomplete, "counted" | "total">) => (x.total > 0 ? `${x.counted} / ${x.total} kalem sayıldı` : "sayım listesi boş");

/** Eksik sayım bildiriminin başlığı ve metni (yöneticilerin telefonu; işlem geçmişi ve sabah işinin notu da aynı bilgiyi yazar) */
export function incompleteSealNotice(branch: string, x: LedgerIncomplete): { title: string; body: string } {
  return {
    title: `${branch}: ${monthLabel(x.month)} sayımı eksik, stok dönemi mühürlenmedi`,
    body: `${x.total > 0 ? `${monthLabel(x.month)} sayımında ${countedText(x)}` : "Sayım listesi boş"}. Dönem (${monthLabel(x.openingMonth)} sayımından beri açık) ilk tam ay sonu sayımıyla mühürlenir; sayım tamamlanmazsa sonraki aya uzar. Ayrıntı Eldeki stok'ta.`,
  };
}

/** Sabah işinin notu (şube adı hariç): "Aralık 2026 sayımı eksik (65 / 109 kalem sayıldı): dönem mühürlenmedi, …" (yalnız ilk sabah) */
export function incompleteSealNote(x: Pick<LedgerIncomplete, "month" | "counted" | "total">): string {
  return `${monthLabel(x.month)} sayımı eksik (${countedText(x)}): dönem mühürlenmedi, sonraki tam ay sonu sayımına uzar; yöneticilere bildirim gönderildi`;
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
 * düzeltme mühürlü döneme (sayım farkı, sonraki dönemin açılışı) kendiliğinden geçmez, "Yeniden mühürle" geçirir (dilim 6-3b)
 */
export function sealedCountNotice(branch: string, span: SealedSpan): { title: string; text: string } {
  return {
    title: "Bu ayın sayımı mühürlü bir stok dönemini kapatıyor",
    text: `Bu ayın sayımı ${branch} şubesinin mühürlenmiş stok dönemini (${dateTR(span.startsOn)} – ${dateTR(span.endsOn)}) kapatıyor. Burada yaptığınız düzeltme stok defterine kendiliğinden geçmez: deftere geçirmek için Eldeki stok › Dönem mührü kartında Yeniden mühürle'ye basın (yalnız şubenin son mühürlü dönemi).`,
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
  /** Girdi fotoğrafı (yeniden mühür bununla hesaplar; dönem satırının `seal_inputs` sütunu) */
  inputs: SealInputs;
}

/** Dönemin son günü: kapanış sayımının ayının son günü */
export const sealEndsOn = (closingMonth: string) => monthEnd(`${closingMonth}-01`);

/**
 * Dönemi mühürler (saf). `opening`: dönemin açılışı (kesinleşmiş ya da sayımdan); `moves`: dönemin ilk gününden `endsOn`'a
 * kadar bütün hareketleri (çıkış, fatura, mal girişi, transfer, düzeltme; okuyucu süzer); `closing`: dönemi kapatan
 * sayımın Stok sayımı tablosu (şube kipi); `currentUnit`: malzemenin bugünkü birimi. Girdiler değişmez.
 *
 * Sayıma bağlı kısım (fark, farkla kapanış, yeni açılış, değerleme farkı, toplamlar) girdi fotoğrafından (`inputs`, dilim 6-3b)
 * hesaplanır: farksız yürüyüşün sonundaki FIFO durumu (`SealWalkState`) ve kapatan sayım tablosunun değerleme girdileri
 * (`SealSheetInput`). Yeniden mühür (`resealLedger`) aynı fotoğrafla ve aynı işlevlerle (`sealLineOf`, `sealTotals`) hesaplar:
 * düzeltilmiş sayımla baştan mühürlenmiş olsaydı çıkacak sonucun aynısı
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
  const counted = countedFromSheet(a.closing);

  // Transfer değerleme farkı: alıcının saklı girişi olan çıkış o değere sabitlenir, fark ayrı satır (toplam aynı)
  const pins = a.transferPins ?? new Map<string, QtyValue>();
  const pinnedMoves = before.map((b) => pinTransferOuts(b.moves, pins));

  const nextOpening = openingFromSheet(a.closing, startsOnFor(closingMonth));
  const nextById = new Map(nextOpening.lines.map((l) => [l.ingredientId, l]));
  const tracked = new Set(a.opening.lines.map((l) => l.ingredientId));

  // Girdi fotoğrafı: farksız yürüyüşün sonundaki FIFO durumu (sayım farkı o günün bütün hareketlerinden sonra yürür, fifo.ts
  // orderMoves; dönemin son günü en geç gündür) ve artı farkın birim maliyeti (withEntryCosts: farktan önceki en yeni girişin
  // fiyatı, yoksa ay sonu fiyatı; fark hareketi girdinin sonundadır)
  const walk: SealWalkState[] = before.map((b, i) => {
    const o = a.opening.lines[i];
    const own = b.recount ? [] : (within.get(b.ingredientId) ?? []);
    const probe = withEntryCosts([...openingMoves(o.layers, a.opening.startsOn), ...own, { date: endsOn, kind: "sayim_farki", qty: 1 }], o.fallbackUnit);
    return {
      ingredientId: b.ingredientId,
      layers: b.layers.map((l) => ({ qty: l.qty, unitCost: l.unitCost })),
      shorts: b.moves.filter((m) => m.qty < 0 && m.shortQty > EPS).map((m) => m.shortQty),
      gainUnit: probe[probe.length - 1].unitCost ?? o.fallbackUnit,
    };
  });

  const lines: SealLine[] = before.map((b, i) => {
    const o = a.opening.lines[i];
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
    const next = nextById.get(b.ingredientId);
    return sealLineOf(
      {
        ingredientId: b.ingredientId,
        name: b.name,
        group: b.group,
        countUnit: b.countUnit,
        factor: b.factor,
        opening: { qty: o.qty, value: o.value },
        kinds,
        transferDiff,
        expected: { qty: b.qty, value: b.value },
        recount: b.recount,
        short: b.qty < -EPS,
      },
      { state: walk[i], openingUnit: o.unit, fallbackUnit: o.fallbackUnit, counted: counted.get(b.ingredientId), next: next ? { qty: next.qty, value: next.value } : null },
    );
  });

  // İzlenmeyenler: sayılmış ya da dönemde hareketi olan, başlangıçta olmayan malzemeler (su ve buz hariç)
  const movedUntracked = [...within].filter(([id, list]) => !tracked.has(id) && list.length && !a.ignore?.has(id)).map(([id]) => id);
  const untracked = untrackedOf({ counted, tracked, moved: movedUntracked, ignore: a.ignore, next: nextById });

  const summary: LedgerSealSummary = {
    version: 2,
    openingMonth: a.opening.month,
    closingMonth,
    startsOn: a.opening.startsOn,
    endsOn,
    lines,
    untracked,
    extras: { opening: a.opening.extras.reduce((s, e) => s + e.value, 0), next: nextOpening.extras.reduce((s, e) => s + e.value, 0) },
    totals: sealTotals({ lines, untracked, openingValue: a.opening.value, nextOpeningValue: nextOpening.value }),
    warnings: sealWarnings(a.warnings, lines, counted),
  };
  // Saklanan satırlar özetle aynı yürüyüşten: farksız yürüyüşün hareketleri (alıcının saklı girişi olan transfer çıkışı
  // sabitlenmiş, farkı ayrı satır) + değeri özetteki fark olan tek sayım farkı satırı (Σ satırlar = açılış + türler + fark = kapanış)
  const stored = before.map((b, i) => {
    const d = lines[i].diff;
    if (!d || Math.abs(d.qty) <= EPS) return { ingredientId: b.ingredientId, moves: pinnedMoves[i] };
    const diffMove: LedgerMove = { date: endsOn, kind: "sayim_farki", qty: d.qty, value: d.value, shortQty: 0, ref: countDiffRef(closingMonth) };
    return { ingredientId: b.ingredientId, moves: [...pinnedMoves[i], diffMove] };
  });
  const water = a.closing.groups.flatMap((g) => g.lines.filter((l) => l.ingredient.priceSource === "water").map((l) => l.ingredient.id));
  const inputs: SealInputs = { version: 1, walk, sheet: sheetInputsOf(a.closing), movedUntracked, water };
  return { closingMonth, endsOn, moves: sealMoveRows(stored), summary, nextOpening, inputs };
}

// ---------------------------------------------------------------- Ortak hesap: mühür ve yeniden mühür (ST1-6 dilim 6-3b)

/** Kapatan sayımın sayılmış bir kalemi: malzemenin kendi birimindeki miktar, sayım anındaki birim ve ad */
export interface CountedQty {
  base: number;
  unit: Unit;
  name: string;
}

/** Sayım tablosunun sayılmış kalemleri (su ve buz hariç: miktar olarak izlenmez) */
export function countedFromSheet(sheet: Pick<StockSheet, "groups">): Map<number, CountedQty> {
  const counted = new Map<number, CountedQty>();
  for (const g of sheet.groups)
    for (const l of g.lines) {
      if (l.qty === null || l.ingredient.priceSource === "water") continue;
      counted.set(l.ingredient.id, { base: l.qty * l.factor, unit: unitAtCount(l.ingredient.unit, l.factor, l.countUnit), name: l.ingredient.name });
    }
  return counted;
}

/**
 * Sayım farkından önceki FIFO durumu (girdi fotoğrafının yürüyüş kısmı, izlenen her malzeme): farksız yürüyüşün sonunda kalan
 * katmanlar (en eskiden yeniye), kapanmamış eksik parçalar (sırayla) ve artı farkın birim maliyeti. Saklı hareketlerde birim
 * maliyet olmadığı için yeniden mühür bunu kayıttan okur
 */
export interface SealWalkState {
  ingredientId: number;
  layers: { qty: number; unitCost: number }[];
  shorts: number[];
  gainUnit: number;
}

/** Kapatan sayım tablosunun bir satırının değerleme girdisi (Stok sayımı): yöntem, ayın havuzu (en yeniden eskiye), ay sonu fiyatı */
export interface SealSheetInput {
  ingredientId: number;
  valuation: "fifo" | "son-fiyat";
  pool: StockLayer[];
  fallbackUnit: number;
}

/**
 * Mühür anının girdi fotoğrafı (`stock_ledger_periods.seal_inputs`; migration 0122'deki tetik mühürden sonra değiştirmez).
 * Yeniden mühür yalnız bununla ve bugünkü sayımla hesaplar: kaynaklardan (satış, fatura, mal girişi) hiçbir şey okumaz
 */
export interface SealInputs {
  version: 1;
  walk: SealWalkState[];
  sheet: SealSheetInput[];
  /** Dönemde hareketi olan, başlangıçta olmayan malzemeler (su ve buz hariç): sayılmasa da izlenmeyenler listesindedir */
  movedUntracked: number[];
  /**
   * Mühür anında su ve buz olan sayım tablosu kalemleri. Yeniden mühür kalemin su ve buz durumunu buradan alır
   * (`sheetAsSealed`): mühürden sonra değişmesi sayımın değişmesi değildir. Bu alandan önce yazılmış fotoğrafta yok
   */
  water?: number[];
}

/** Sayım tablosunun değerleme girdileri (havuzun tükenmiş ve faturasız parçaları atlanır: takeNewestFirst onları almaz) */
function sheetInputsOf(sheet: Pick<StockSheet, "groups">): SealSheetInput[] {
  return sheet.groups.flatMap((g) =>
    g.lines.map((l) => ({ ingredientId: l.ingredient.id, valuation: l.valuation, pool: l.pool.filter((p) => !p.fallback && p.qty > 0), fallbackUnit: l.fallbackUnit })),
  );
}

/**
 * Sayım farkını farksız yürüyüşün sonuna uygular (fifo.ts walkFifo'nun aynı adımı, aynı sırayla): artı fark önce eksik
 * parçaları kapatır, kalanı `gainUnit` fiyatıyla yeni katman; eksi fark en eski katmandan düşer, yetmeyen kısım eksik parça.
 * Sonuç bakiyesi ve değeri (eksik parça ay sonu fiyatıyla). Girdi değişmez
 */
export function applyCountDiff(state: Pick<SealWalkState, "layers" | "shorts" | "gainUnit">, d: number, fallbackUnit: number): QtyValue {
  const queue = state.layers.map((l) => ({ qty: l.qty, unitCost: l.unitCost }));
  const shorts = state.shorts.map((qty) => ({ qty }));
  if (d > EPS) {
    let left = d;
    while (left > EPS && shorts.length) {
      const s = shorts[0];
      const take = Math.min(left, s.qty);
      s.qty -= take;
      left -= take;
      if (s.qty <= EPS) shorts.shift();
    }
    if (left > EPS) queue.push({ qty: left, unitCost: state.gainUnit });
  } else if (d < -EPS) {
    let left = -d;
    for (const l of queue) {
      if (left <= EPS) break;
      if (l.qty <= EPS) continue;
      const take = Math.min(left, l.qty);
      l.qty -= take;
      left -= take;
    }
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].qty <= EPS) queue.splice(i, 1);
    if (left > EPS) shorts.push({ qty: left });
  }
  const shortQty = shorts.reduce((s, x) => s + x.qty, 0);
  const layersQty = queue.reduce((s, l) => s + l.qty, 0);
  const layersVal = queue.reduce((s, l) => s + l.qty * l.unitCost, 0);
  return { qty: layersQty - shortQty, value: layersVal - shortQty * fallbackUnit };
}

/** Özet satırının sayıma bağlı OLMAYAN kısmı (farksız yürüyüşten; yeniden mühürde değişmez) */
export type SealLineHead = Omit<SealLine, "counted" | "diff" | "closing" | "next" | "valuation">;

/**
 * Özetin bir satırı (mühür ve yeniden mühür aynı işlevi kullanır): sayılan, fark, farkla kapanış, yeni açılış ve değerleme
 * farkı. Fark yalnız sayılmış, yeniden sayılması gerekmeyen ve birim ailesi değişmemiş kalemde
 */
export function sealLineOf(head: SealLineHead, a: { state: SealWalkState; openingUnit: Unit; fallbackUnit: number; counted?: CountedQty; next: QtyValue | null }): SealLine {
  const c = a.counted;
  const hasDiff = !!c && !head.recount && !needsRecount(a.openingUnit, c.unit);
  const d = hasDiff ? c.base - head.expected.qty : 0;
  const closing = hasDiff && Math.abs(d) > EPS ? applyCountDiff(a.state, d, a.fallbackUnit) : { qty: head.expected.qty, value: head.expected.value };
  if (hasDiff && Math.abs(closing.qty - c.base) > 1e-6 * Math.max(1, Math.abs(c.base))) {
    throw new Error(`Mühür: ${head.name} kapanışı sayımla tutmadı (${closing.qty} ≠ ${c.base})`);
  }
  return {
    ingredientId: head.ingredientId,
    name: head.name,
    group: head.group,
    countUnit: head.countUnit,
    factor: head.factor,
    opening: head.opening,
    kinds: head.kinds,
    transferDiff: head.transferDiff,
    expected: head.expected,
    counted: hasDiff ? c.base : null,
    diff: hasDiff ? { qty: d, value: closing.value - head.expected.value } : null,
    closing,
    next: a.next,
    valuation: (a.next?.value ?? 0) - closing.value,
    recount: head.recount,
    short: head.short,
  };
}

/** İzlenmeyenler listesi: sayılmış ya da dönemde hareketi olan, başlangıçta olmayan malzemeler (su ve buz hariç), ada göre */
function untrackedOf(a: {
  counted: ReadonlyMap<number, CountedQty>;
  tracked: ReadonlySet<number>;
  moved: Iterable<number>;
  ignore?: ReadonlySet<number>;
  next: ReadonlyMap<number, Pick<OpeningLine, "name" | "value">>;
}): LedgerSealSummary["untracked"] {
  const ids = new Set<number>();
  for (const id of a.counted.keys()) if (!a.tracked.has(id)) ids.add(id);
  for (const id of a.moved) if (!a.tracked.has(id)) ids.add(id);
  for (const id of a.ignore ?? []) ids.delete(id);
  return [...ids]
    .map((id) => {
      const next = a.next.get(id);
      const c = a.counted.get(id);
      return { ingredientId: id, name: c?.name ?? next?.name ?? `#${id}`, counted: c ? c.base : null, next: next?.value ?? 0 };
    })
    .sort((x, y) => x.name.localeCompare(y.name, "tr"));
}

/** Özetin toplamları (mühür ve yeniden mühür aynı işlevi kullanır; satır sırasıyla toplanır) */
export function sealTotals(a: { lines: readonly SealLine[]; untracked: readonly { next: number }[]; openingValue: number; nextOpeningValue: number }): LedgerSealSummary["totals"] {
  const sum = (f: (l: SealLine) => number) => a.lines.reduce((s, l) => s + f(l), 0);
  const diffs = a.lines.map((l) => l.diff?.value ?? 0);
  return {
    openingValue: a.openingValue,
    expectedValue: sum((l) => l.expected.value),
    loss: diffs.reduce((s, v) => (v < 0 ? s + v : s), 0),
    gain: diffs.reduce((s, v) => (v > 0 ? s + v : s), 0),
    diffValue: diffs.reduce((s, v) => s + v, 0),
    closingValue: sum((l) => l.closing.value),
    nextOpeningValue: a.nextOpeningValue,
    valuationDiff: sum((l) => l.valuation),
    untrackedValue: a.untracked.reduce((s, u) => s + u.next, 0),
    transferDiff: sum((l) => l.transferDiff ?? 0),
  };
}

/** Uyarılar: okuyucunun verdikleri aynen, satırlardan sayılanlar (eksiyle kapanan, yeniden sayılmalı, sayılmayan) */
function sealWarnings(base: Omit<SealWarnings, "shortLines" | "recount" | "uncounted"> | undefined, lines: readonly SealLine[], counted: ReadonlyMap<number, unknown>): SealWarnings {
  return {
    missingDays: base?.missingDays ?? [],
    pendingSales: base?.pendingSales ?? 0,
    pendingEntries: base?.pendingEntries ?? 0,
    shortLines: lines.filter((l) => l.short).length,
    recount: lines.filter((l) => l.recount).length,
    uncounted: lines.filter((l) => !l.recount && !counted.has(l.ingredientId)).length,
  };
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

// ---------------------------------------------------------------- Yeniden mühürle (ST1-6 dilim 6-3b, docs/STOK-DEFTERI.md §10d)

/** Yeniden mührün sayım farkı satırının kaynağı: "sayim:2026-12#2" (ilk mühür "sayim:2026-12", yeniden mühürler 2'den başlar) */
export const resealDiffRef = (month: string, sealNo: number) => `${countDiffRef(month)}#${sealNo}`;

/** Sayımı mühürden sonra değişen kalem: malzemenin kendi birimindeki önceki ve bugünkü sayılan (sayılmadıysa null) */
export interface ResealChange {
  ingredientId: number;
  name: string;
  countUnit: string;
  factor: number;
  before: number | null;
  after: number | null;
  /** Kalem dönemin başlangıcında izleniyordu (sayım farkı yazılır); değilse yalnız izlenmeyenler ve yeni açılış değişir */
  tracked: boolean;
}

/** Saklı özet ile bugünkü sayımın karşılaştırması: değişen kalemler, Listede olmayanlar değişti mi, ekranla sunucunun anahtarı */
export interface ResealDiff {
  changes: ResealChange[];
  extrasChanged: boolean;
  /** Değişikliğin anahtarı: düğme gönderir, sunucu kendi hesabıyla karşılaştırır (ekrandan sonra sayım değiştiyse yazmaz) */
  key: string;
}

const sameQty = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)));

/** İzlenmeyen kalemin karşılaştırma imzası: ad, birim, miktar ve (Listede olmayanlar'da) girilen fiyatla değer */
const extraKey = (e: OpeningExtra) => JSON.stringify([e.reason, e.name, e.unit, e.qty, e.reason === "listede-yok" ? e.value : null]);
const extrasKey = (list: readonly OpeningExtra[]) => list.map(extraKey).sort().join("\n");

/**
 * Kapatan ayın bugünkü sayım tablosu, kalemlerin su ve buz durumu mühür anındaki gibi (girdi fotoğrafı, `SealInputs.water`):
 * mühürden sonra su ve buz yapılan (ya da su ve buz olmaktan çıkan) kalemin sayımı değişmiş sayılmaz. Fotoğrafta alan yoksa
 * (eski fotoğraf) özette sayılmış kalem su ve buz değildi; mühür anında tabloda olmayan kalem ve fotoğraf yoksa bugünkü durum
 */
export function sheetAsSealed(sheet: StockSheet, a: { summary: LedgerSealSummary; inputs?: SealInputs | null }): StockSheet {
  if (!a.inputs) return sheet;
  const water = a.inputs.water ? new Set(a.inputs.water) : null;
  const onSheet = new Set(a.inputs.sheet.map((i) => i.ingredientId));
  const counted = new Set([...a.summary.lines, ...a.summary.untracked].filter((l) => l.counted !== null).map((l) => l.ingredientId));
  const wasWater = (id: number, now: boolean) => (water && onSheet.has(id) ? water.has(id) : counted.has(id) ? false : now);
  let changed = false;
  const groups = sheet.groups.map((g) => {
    const lines = g.lines.map((l) => {
      const now = l.ingredient.priceSource === "water";
      const then = wasWater(l.ingredient.id, now);
      if (then === now) return l;
      changed = true;
      return { ...l, ingredient: { ...l.ingredient, priceSource: then ? ("water" as const) : ("manual" as const) } };
    });
    return { ...g, lines };
  });
  return changed ? { ...sheet, groups } : sheet;
}

/**
 * Saklı özet (ve sonraki dönemin açılışı) ile bugünkü sayım tablosunun karşılaştırması (saf; değerleme yok, yalnız miktarlar):
 * izlenen her kalemin sayılanı (birim ailesi değiştiyse sayılmamış sayılır, mühürle aynı kural), izlenmeyenlerin sayılanı ve
 * Listede olmayanlar ile su ve buz. Kalemin su ve buz durumu mühür anınınki (`sheetAsSealed`, `inputs` verilirse). Uyarı
 * kartı ve yeniden mühür aynı işlevi kullanır
 */
export function resealChanges(a: { summary: LedgerSealSummary; opening: LedgerOpening; nextOpening: LedgerOpening; closing: StockSheet; inputs?: SealInputs | null }): ResealDiff {
  const closing = sheetAsSealed(a.closing, a);
  const counted = countedFromSheet(closing);
  const openingUnit = new Map(a.opening.lines.map((l) => [l.ingredientId, l.unit]));
  const sheetLine = new Map(closing.groups.flatMap((g) => g.lines.map((l) => [l.ingredient.id, l] as const)));
  const display = (id: number, fallback: { countUnit: string; factor: number }) => {
    const l = sheetLine.get(id);
    return l ? { countUnit: l.countUnit, factor: l.factor } : fallback;
  };
  const changes: ResealChange[] = [];
  const tracked = new Set<number>();
  for (const line of a.summary.lines) {
    tracked.add(line.ingredientId);
    const c = counted.get(line.ingredientId);
    const unit = openingUnit.get(line.ingredientId);
    const after = c && !line.recount && unit && !needsRecount(unit, c.unit) ? c.base : null;
    if (sameQty(line.counted, after)) continue;
    changes.push({ ingredientId: line.ingredientId, name: line.name, ...display(line.ingredientId, line), before: line.counted, after, tracked: true });
  }
  const oldUntracked = new Map(a.summary.untracked.map((u) => [u.ingredientId, u]));
  const ids = new Set([...oldUntracked.keys(), ...[...counted.keys()].filter((id) => !tracked.has(id))]);
  for (const id of ids) {
    if (tracked.has(id)) continue;
    const before = oldUntracked.get(id)?.counted ?? null;
    const after = counted.get(id)?.base ?? null;
    if (sameQty(before, after)) continue;
    const name = counted.get(id)?.name ?? oldUntracked.get(id)?.name ?? `#${id}`;
    changes.push({ ingredientId: id, name, ...display(id, { countUnit: "", factor: 1 }), before, after, tracked: false });
  }
  const nowExtras = extrasKey(openingFromSheet(closing, a.nextOpening.startsOn).extras);
  const extrasChanged = nowExtras !== extrasKey(a.nextOpening.extras);
  const key = JSON.stringify([changes.map((c) => [c.ingredientId, c.before, c.after]), extrasChanged ? nowExtras : null]);
  return { changes, extrasChanged, key };
}

/**
 * Kapatan sayım tablosunu mühür anının değerleme girdileriyle yeniden değerler (Stok sayımı'nın aynı kuralı, engine.ts
 * stockSheet): FIFO'da sayılan miktar ayın havuzundan en yeniden geriye, yetmeyen kısım ay sonu fiyatıyla; son fiyatta miktar ×
 * ay sonu fiyatı. Fotoğrafı olmayan satır (mühürden sonra listeye eklenen kalem) bugünkü değerlemesiyle kalır. Sayılar
 * (miktar, çarpan) bugünkü sayımdır. Girdi değişmez
 */
export function revalueSheet(sheet: StockSheet, inputs: readonly SealSheetInput[]): StockSheet {
  const byId = new Map(inputs.map((i) => [i.ingredientId, i]));
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  const groups = sheet.groups.map((g) => {
    const lines = g.lines.map((l) => {
      const v = byId.get(l.ingredient.id);
      if (!v) return l;
      const lastPrice = v.fallbackUnit * l.factor;
      if (v.valuation === "fifo") {
        const { layers, uncovered } = closingLayers(l.qty === null ? 0 : l.qty * l.factor, v.pool, v.fallbackUnit);
        const amount = layersValue(layers);
        return { ...l, valuation: "fifo" as const, layers, uncoveredQty: uncovered, pool: v.pool, fallbackUnit: v.fallbackUnit, amount, unitPrice: l.qty ? amount / l.qty : lastPrice, amountVatIncl: amount * (1 + l.ingredient.vatRate) };
      }
      const amount = (l.qty ?? 0) * lastPrice;
      return { ...l, valuation: "son-fiyat" as const, layers: [], uncoveredQty: 0, pool: [], fallbackUnit: v.fallbackUnit, amount, unitPrice: lastPrice, amountVatIncl: amount * (1 + l.ingredient.vatRate) };
    });
    return { ...g, lines, total: sum(lines.map((l) => l.amount)), totalVatIncl: sum(lines.map((l) => l.amountVatIncl)) };
  });
  return { ...sheet, groups, total: sum(groups.map((g) => g.total)) + sheet.extrasTotal };
}

/** Yeniden mührün sonucu: yeni özet, sonraki dönemin yeni açılışı, eklenecek sayım farkı satırları ve değişenler */
export interface LedgerReseal extends ResealDiff {
  summary: LedgerSealSummary;
  nextOpening: LedgerOpening;
  /** Yalnız sayımı değişen izlenen kalemler için birer `sayim_farki` satırı (fark değişimi, Δ); mevcut satırlar değişmez */
  moves: SealMoveRow[];
  /** Sayım farkının (TL) ve sonraki dönemin açılış değerinin değişimi */
  diffDelta: number;
  nextDelta: number;
}

/**
 * Yeniden mühür (saf; ST1-6 dilim 6-3b, plan §18). Yalnız sayıma bağlı kısım yeniden hesaplanır ve YALNIZ sayımı değişen
 * kalemlere dokunulur: satırları mührün aynı işleviyle (`sealLineOf`) girdi fotoğrafından (`inputs`), toplamları aynı işlevle
 * (`sealTotals`); açılış, türler, transfer farkı ve beklenen değişmez. Sonraki dönemin açılışında yalnız değişen kalemlerin
 * satırı yenilenir, değerine yalnız fark (Δ) eklenir. Sayım farkının değişimi kalem başına ayrı bir `sayim_farki` satırıdır
 * (kaynak `sayim:<ay>#n`). `closing`: kapatan ayın BUGÜNKÜ sayım tablosu (değerlemesi fotoğraftan yenilenir). Değişiklik yoksa null
 */
export function resealLedger(a: {
  summary: LedgerSealSummary;
  opening: LedgerOpening;
  inputs: SealInputs;
  closing: StockSheet;
  nextOpening: LedgerOpening;
  sealNo: number;
}): LedgerReseal | null {
  // Su ve buz durumu mühür anınınki: tablo da açılış da onunla (sheetAsSealed)
  const revalued = sheetAsSealed(revalueSheet(a.closing, a.inputs.sheet), a);
  const diff = resealChanges({ summary: a.summary, opening: a.opening, nextOpening: a.nextOpening, closing: revalued });
  if (!diff.changes.length && !diff.extrasChanged) return null;
  const changed = new Set(diff.changes.map((c) => c.ingredientId));
  const counted = countedFromSheet(revalued);
  const fresh = openingFromSheet(revalued, a.nextOpening.startsOn);
  const freshById = new Map(fresh.lines.map((l) => [l.ingredientId, l]));
  const openingById = new Map(a.opening.lines.map((l) => [l.ingredientId, l]));
  const walkById = new Map(a.inputs.walk.map((w) => [w.ingredientId, w]));

  const moves: SealMoveRow[] = [];
  const lines = a.summary.lines.map((old) => {
    if (!changed.has(old.ingredientId)) return old;
    const o = openingById.get(old.ingredientId);
    const state = walkById.get(old.ingredientId);
    if (!o || !state) throw new Error(`Yeniden mühür: ${old.name} için girdi fotoğrafı yok`);
    const { counted: _c, diff: _d, closing: _cl, next: _n, valuation: _v, ...head } = old;
    void [_c, _d, _cl, _n, _v];
    const next = freshById.get(old.ingredientId);
    const line = sealLineOf(head, { state, openingUnit: o.unit, fallbackUnit: o.fallbackUnit, counted: counted.get(old.ingredientId), next: next ? { qty: next.qty, value: next.value } : null });
    const dq = (line.diff?.qty ?? 0) - (old.diff?.qty ?? 0);
    const dv = (line.diff?.value ?? 0) - (old.diff?.value ?? 0);
    if (Math.abs(dq) > EPS || Math.abs(dv) > EPS) {
      moves.push({ ingredientId: old.ingredientId, date: a.summary.endsOn, kind: "sayim_farki", qty: dq, value: dv, ref: resealDiffRef(a.summary.closingMonth, a.sealNo) });
    }
    return line;
  });

  const tracked = new Set(a.opening.lines.map((l) => l.ingredientId));
  const oldUntracked = new Map(a.summary.untracked.map((u) => [u.ingredientId, u]));
  const untracked = untrackedOf({ counted, tracked, moved: a.inputs.movedUntracked, next: freshById }).map((u) =>
    changed.has(u.ingredientId) ? u : (oldUntracked.get(u.ingredientId) ?? u),
  );

  // Sonraki dönemin açılışı: değişmeyen kalemin satırı aynen (sırası korunur), değişenin satırı yenilenir; değerine yalnız Δ
  const oldNext = new Map(a.nextOpening.lines.map((l) => [l.ingredientId, l]));
  const nextLines: OpeningLine[] = [];
  for (const l of a.nextOpening.lines) {
    if (!changed.has(l.ingredientId)) nextLines.push(l);
    else if (freshById.has(l.ingredientId)) nextLines.push(freshById.get(l.ingredientId)!);
  }
  for (const l of fresh.lines) if (changed.has(l.ingredientId) && !oldNext.has(l.ingredientId)) nextLines.push(l);
  const extrasValue = (list: readonly OpeningExtra[]) => list.reduce((s, e) => s + e.value, 0);
  let nextValue = a.nextOpening.value;
  for (const id of changed) nextValue += (freshById.get(id)?.value ?? 0) - (oldNext.get(id)?.value ?? 0);
  const extras = diff.extrasChanged ? fresh.extras : a.nextOpening.extras;
  if (diff.extrasChanged) nextValue += extrasValue(fresh.extras) - extrasValue(a.nextOpening.extras);
  const nextOpening: LedgerOpening = { ...a.nextOpening, lines: nextLines, extras, value: nextValue, complete: fresh.complete };

  const summary: LedgerSealSummary = {
    ...a.summary,
    version: 2,
    lines,
    untracked,
    extras: { opening: a.summary.extras.opening, next: extrasValue(extras) },
    totals: sealTotals({ lines, untracked, openingValue: a.summary.totals.openingValue, nextOpeningValue: nextOpening.value }),
    warnings: sealWarnings(a.summary.warnings, lines, counted),
  };
  return {
    ...diff,
    summary,
    nextOpening,
    moves,
    diffDelta: summary.totals.diffValue - a.summary.totals.diffValue,
    nextDelta: nextOpening.value - a.nextOpening.value,
  };
}

/** Fotoğrafı olmayan (bu özellikten önce yazılmış) mühür yeniden mühürlenmez */
export const RESEAL_NO_INPUTS_TEXT =
  "Bu dönem girdi fotoğrafı saklanmadan (eski sürümle) mühürlendi; yeniden mühürlenemez. Sayımdaki düzeltme bu döneme geçmez.";

/** Yeniden mühürden sonra mühürlenmiş dönem var (zincirleme yok) ya da sonraki dönem açık değil */
export const RESEAL_NOT_LAST_TEXT =
  "Yalnız şubenin son mühürlü dönemi, sonraki dönem açıkken yeniden mühürlenir (sonraki dönem mühürlendi ya da sürekli stok durduruldu).";

/** Yeniden mühür veritabanında düştü (tetik, kısıt): işlem geri alındı, tam hata sunucu günlüğünde */
export const RESEAL_WRITE_FAILED_TEXT = "Yeniden mühür yazılamadı; ayrıntı sunucu kaydında.";

/** Mührün hesabı için veri okunamadı (yazıma geçilmedi; sabah işinin satırı, tam hata sunucu günlüğünde) */
export const SEAL_READ_FAILED_TEXT = "Stok mührü için veri okunamadı; hiçbir şey yazılmadı, ayrıntı sunucu kaydında.";

/**
 * Yeniden mühürlenemezse nedeni (sunucu ve ekran aynı cümleyi kullanır; sıra: fotoğraf, son dönem, ay kapanışı, sayımın tamlığı);
 * yeniden mühürlenebiliyorsa null
 */
export function resealIssue(c: { hasInputs: boolean; nextOpen: boolean; closingMonth: string; monthClosed: boolean; count: { counted: number; total: number } }): string | null {
  if (!c.hasInputs) return RESEAL_NO_INPUTS_TEXT;
  if (!c.nextOpen) return RESEAL_NOT_LAST_TEXT;
  if (c.monthClosed) return `${monthLabel(c.closingMonth)} Dönem kapanışı'nda kapalı: kapalı ayın sayımı kesindir, dönem yeniden mühürlenmez (ay yeniden açılırsa yeniden mühürlenebilir).`;
  if (c.count.total === 0 || c.count.counted < c.count.total) {
    return `${monthLabel(c.closingMonth)} sayımı eksik (${c.count.counted} / ${c.count.total} kalem): yeniden mühür için listedeki her kalem sayılmalı.`;
  }
  return null;
}

/**
 * Son mühürlü dönemin "sayım mühürden sonra değişti" durumu (Eldeki stok › Dönem mührü kartı; yalnız yönetici). Değişiklik
 * yoksa kart bir şey söylemez (okuyucu null verir). Önizleme (TL) yalnız fotoğraflı mühürde
 */
export interface LedgerResealState {
  periodId: number;
  closingMonth: string;
  startsOn: string;
  endsOn: string;
  /** Sonraki dönemin ilk günü (açılışı değişecek dönem) */
  nextStartsOn: string;
  changes: ResealChange[];
  extrasChanged: boolean;
  key: string;
  /** Basılamıyorsa nedeni (`resealIssue`) */
  issue: string | null;
  /** Önizleme: sayım farkının ve sonraki açılış değerinin değişimi (TL); fotoğraf yoksa ya da basılamıyorsa null */
  diffDelta: number | null;
  nextDelta: number | null;
  /** Mühürden sonra listeye eklenen değişen kalemler (fotoğrafı yok): bugünkü değerlemeyle girer */
  todayPriced: string[];
}

/** Sayım biriminde miktar ("14,5 KG"; sayılmadıysa "sayılmadı") */
const countText = (base: number | null, c: Pick<ResealChange, "countUnit" | "factor">) =>
  base === null ? "sayılmadı" : `${num(base / (c.factor || 1), 3)}${c.countUnit ? ` ${c.countUnit}` : ""}`;

/** Değişen kalemlerin listesi (en çok `max` kalem, kalanı sayıyla): "Espresso çekirdeği 12 → 14,5 KG; Karton bardak 0 → 24 ADET" */
export function resealChangeList(changes: readonly ResealChange[], max = 6): string {
  const shown = changes.slice(0, max).map((c) => `${c.name} ${countText(c.before, c)} → ${countText(c.after, c)}`);
  const rest = changes.length - shown.length;
  return `${shown.join("; ")}${rest > 0 ? ` ve ${rest} kalem daha` : ""}`;
}

const changeCount = (s: Pick<LedgerResealState, "changes" | "extrasChanged">) =>
  [s.changes.length ? `${s.changes.length} kalemde` : null, s.extrasChanged ? "Listede olmayanlar'da" : null].filter(Boolean).join(" ve ");

/**
 * Yeniden mührün sonucu (bildirim ve işlem geçmişi): kaç kalemin sayım düzeltmesi ve kaç sayım farkı satırı geçti. Yalnız
 * Listede olmayanlar (ya da izlenmeyen kalem) değiştiyse satır yazılmadığını söyler
 */
export function resealDoneText(a: { items: number; extras: boolean; moves: number }): string {
  const what = [a.items ? `${a.items} kalemin` : null, a.extras ? "Listede olmayanlar'ın" : null].filter(Boolean).join(" ve ");
  const rows = a.moves ? `${a.moves} sayım farkı satırı eklendi` : "sayım farkı satırı yazılmadı, yalnız dönemin özeti ve sonraki açılış düzeldi";
  return `${what} sayım düzeltmesi deftere geçti (${rows}).`;
}

/** Kartın uyarısı: sayım mühürden sonra değişti, ne değişmedi ve ne yapılacağı (ya da neden yapılamadığı) */
export function resealStateText(s: LedgerResealState): string {
  const month = monthLabel(s.closingMonth);
  const list = s.changes.length ? ` (${resealChangeList(s.changes, 4)})` : "";
  const head = `${month} sayımı mühürden sonra ${changeCount(s)} değişti${list}. Mühürlü dönemin sayım farkı ve ${dateTR(s.nextStartsOn)} açılışı eski sayımla duruyor.`;
  return s.issue ? `${head} ${s.issue}` : `${head} Düzeltmeyi deftere geçirmek için Yeniden mühürle'ye basın.`;
}

/**
 * Onay penceresinin satır cümlesi: sayım farkı satırı yalnız dönem başında izlenen ve sayımı değişen kaleme yazılır; izlenmeyen
 * kalem ve Listede olmayanlar (su dahil) yalnız özeti ve sonraki açılışı düzeltir
 */
function rowsLine(branch: string, span: string, s: LedgerResealState): string {
  const tracked = s.changes.filter((c) => c.tracked).length;
  const untracked = s.changes.length - tracked;
  const fixed = `${branch} şubesinin mühürlü döneminin (${span}) hareketleri ve eski sayım farkı satırları değişmez`;
  const rows = tracked
    ? `${fixed}; ${untracked || s.extrasChanged ? "dönem başında izlenen ve sayımı değişen her kalem" : "değişen her kalem"} için ek bir sayım farkı satırı yazılır.`
    : `${fixed}, yeni sayım farkı satırı yazılmaz.`;
  const rest = [untracked ? "dönem başında izlenmeyen kalemlerde" : null, s.extrasChanged ? "Listede olmayanlar'da (su dahil)" : null].filter(Boolean).join(" ve ");
  const restLine = rest ? ` ${rest[0].toUpperCase()}${rest.slice(1)} satır yazılmaz; yalnız dönemin özeti ve sonraki açılış düzelir.` : "";
  return `Yalnız bu kalemlerin sayımı yeni sayıma göre düzeltilir: ${rows}${restLine}`;
}

const signedTl = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${tl(Math.abs(v), 2)}`;

/**
 * "Yeniden mühürle"nin onay penceresi: neyin değişeceği (yalnız sayımı değişen kalemlerin sayım farkı ve sonraki dönemin
 * açılışı) ve neyin değişmeyeceği, eski rakamların saklandığı, geri alınamayışı. Rakam: miktarlar ve (fotoğraf varsa) TL değişimi
 */
export function resealConfirmText(a: { branch: string; state: LedgerResealState }): { title: string; lines: string[] } {
  const { branch, state } = a;
  const month = monthLabel(state.closingMonth);
  const span = `${dateTR(state.startsOn)} – ${dateTR(state.endsOn)}`;
  const money =
    state.diffDelta !== null && state.nextDelta !== null
      ? `Dönemin sayım farkı ${signedTl(state.diffDelta)}, ${dateTR(state.nextStartsOn)} açılışı ${signedTl(state.nextDelta)} değişir.`
      : null;
  return {
    title: `${branch}: stok dönemi ${month} sayımıyla yeniden mühürlensin mi?`,
    lines: [
      `${month} sayımı mühürden sonra ${changeCount(state)} değişti${state.changes.length ? `: ${resealChangeList(state.changes, 12)}` : ""}.`,
      rowsLine(branch, span, state),
      `${dateTR(state.nextStartsOn)} tarihinde açılan dönemin açılışı bu kalemlerde yeni sayımla değişir; Eldeki stok bundan sonra yeni açılışla hesaplanır.`,
      ...(money ? [money] : []),
      ...(state.todayPriced.length
        ? [`Mühürden sonra listeye eklenen ${state.todayPriced.join(", ")} mühür anının fiyatıyla değil, bugünkü fiyatla değerlenir.`]
        : []),
      "Öbür kalemler, satış, fatura, mal girişi ve transfer kayıtları değişmez; transfer yapılan şubenin mühürlü rakamları da değişmez.",
      "Önceki özet ve önceki açılış saklanır. Yeniden mühür ekrandan geri alınamaz; sayım yine düzeltilirse dönem yeniden mühürlenebilir (sonraki dönem mühürlenmedikçe ve ay kapanmadıkça). Stok sayımı, Gelir-gider ve kapalı aylar değişmez.",
    ],
  };
}
