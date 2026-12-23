import { cashOutsTotal, teslimTotalOf, type CashOutKind } from "@/lib/cash-outs";
import { computeCash } from "@/lib/cash-report";
import type { ParaBicimi } from "@/lib/format";
import type { CashPrefill, PrefillField, PrefillPlan, ReadCheck, ReadValue } from "@/lib/photo-read/kasa";

import type { PosDayZ, PosIadeler, PosOffDevice, PosOkc, PosPayment } from "./day";
import { kurus, toKurus } from "../money";
import type { Dil } from "@/lib/dil";
import { asilposKasaMetin } from "./kasa-metin";

/**
 * Kasa raporunun "AsilPOS'tan doldur"u (saf; docs/ASILPOS.md › Kasa raporu): AsilPOS'un gün sonu Z özeti formun ModPOS Z
 * ve kasa alanlarına, fotoğraf okumasının biçimiyle (CashPrefill, `source: "asilpos"`). Form aynı kuralla uygular: yalnız
 * boş alanlar dolar, yazılmış ve farklı olanın altında "AsilPOS'ta …" ve "AsilPOS'takini yaz" çıkar; hiçbir şey
 * kendiliğinden kaydedilmez, personel bakıp gönderir. Rakamlar AsilPOS'un kendi hesabıdır (tahmin yok): güveni hep "high".
 * Kasa alanlarında AsilPOS'un teslimi gün içinde çıkana katılır, çekmeceye giren nakit "Gün içinde kasaya giren"e
 * yazılır (asilposTill). Personele de gider: yalnız formun zaten yazdırdığı rakamlar (maliyet, kâr, komisyon, ödeme
 * kanalı yok).
 */

/** Günün AsilPOS özeti: formun "AsilPOS'tan doldur" bandı */
export interface AsilposDay {
  /** AsilPOS'un son gönderiminin geldiği an (ISO); düzeltme yeniden gönderilince değişir */
  receivedAt: string;
  prefill: CashPrefill;
  /**
   * AsilPOS'un kasa hareketleri ayrı ayrı (denetim E-35): harcama ve gün içindeki teslim. Formda "Gün içinde çıkan"
   * birleşiktir (harcama + teslim); bilgi satırı panelin Kasadan çıkanlar'ıyla bunları karşılaştırır. `iade`: önceki gün
   * nakit iadesi (KP-17a; mağaza kasası, yalnız varken): o da "Gün içinde çıkan"dadır ama Kasadan çıkanlar'a satır olmaz
   * (Aylık harcamalar'a gitmez, fişsiz çıkış sayılmaz: unreceiptedCashOut)
   */
  till: { spent: number; handed: number; iade?: number };
  /**
   * Kartla bahşiş + kartla cari tahsilatı (Z'nin kartında yok, banka POS'unda var); eski gövdede 0. Personelin formuna
   * da gider: kart karşılaştırması her okurda aynı kuralla düşer (form, kayıtlı görünüm, WhatsApp; G11). Rakam
   * personelin yazdığı Banka POS ile kartın farkından zaten çıkar; metinlerde tutarı yalnız yöneticinin metni yazar
   */
  cardExtra: number;
  /**
   * Faz 2: yazarkasadan geçmeyen satış ödemeleri (gövdenin `offDevice`'ı; eski gövdede null). Mali fişi yazarkasada
   * kesilmediği için yazarkasanın kartında ve nakdinde, Pavo'nun banka gün sonunda yoktur; kart karşılaştırması kartı,
   * yazarkasanın nakit ve toplam satırları ikisini düşer (withCardExtra). Tutarı yalnız yöneticinin metni yazar
   */
  offDevice: (PosOffDevice & { okcCard?: number | null }) | null;
  /**
   * Önceki gün iadeleri (KP-17a; mağaza kasası, gövdenin `iadeler`'i): Kasa raporunun ve gün ekranının ayrı bölümü. Yalnız
   * iadesi olan günde var (kafede alan yok)
   */
  iadeler?: PosIadeler;
}

/** "Gün içinde çıkan"ın önceki gün nakit iadesi satırının adı (kasanın Kasa raporu metniyle aynı) */
export const iadeNakitEtiketi = (dil: Dil = "tr") => asilposKasaMetin(dil).prefill.oncekiGunNakitIadesi;
export const IADE_NAKIT_ETIKETI = iadeNakitEtiketi();

/** Önceki gün nakit iadesi (gövdenin `iadeler.cash`'i); blok yoksa 0 */
export function iadeNakdi(iadeler: Pick<PosIadeler, "cash"> | null | undefined): number {
  return iadeler && iadeler.cash > 0 ? iadeler.cash : 0;
}

/**
 * Gün AsilPOS'ta sayılmadan kapandıysa sayılan nakit boş kalır, altında bu yazar. Sayım panelde yapılmaz: form o anda
 * Z'nin rakamlarını gösterir, sayım kör olmaz. AsilPOS'un kasa föyüne girilen sayımla AsilPOS günü yeniden gönderir.
 */
export const asilposNoCountText = (dil: Dil = "tr") => asilposKasaMetin(dil).prefill.asilposGunSonuSayimi;
export const ASILPOS_NO_COUNT_TEXT = asilposNoCountText();


/**
 * AsilPOS'un kasa hareketleri → panelin kasa alanları (docs/ASILPOS.md › Kasa raporu). AsilPOS'ta teslim gün açıkken,
 * sayımdan önce çekmeceden çıkar; panelin "Teslim edilen"i ise sayımdan sonra verilen paradır (olması gerekenden değil
 * devirden düşer). Bu yüzden teslim gün içinde çıkana katılır, Teslim edilen 0 olur; nakit satış dışında çekmeceye
 * giren (`cashIn`: giriş, nakit tahsilat ve nakit bahşiş; eski gövdede yoksa 0) panelin "Gün içinde kasaya giren"idir:
 *
 *   gün içinde çıkan = harcama + teslim
 *   gün içinde giren = giren
 *
 * Böylece panelin olması gerekeni (açılış + nakit + giren − çıkan, computeCash) AsilPOS'unkine eşit olur, devir sayılan
 * nakittir; giren çıkandan fazla da olsa (bahşiş, tahsilat günü) eksi tutar ya da kesinti gerekmez. Mağaza kasasının
 * önceki gün nakit iadesi (KP-17a, `iade`) çekmeceden çıkmıştır ve gövdenin kasa alanlarının hiçbirinde yoktur: gün içinde
 * çıkana katılır (gün içinde çıkan = harcama + teslim + nakit iade), olması gereken kasanınkiyle tutar. AsilPOS kendi
 * olması gerekenini (`expectedCash`) gönderdiyse ve panelin aynı rakamlarla hesabından 0,01 TL'den fazla ayrılıyorsa
 * bilgi satırı AsilPOS'un rakamını gösterir.
 */
function asilposTill(z: PosDayZ, para: ParaBicimi, iade = 0, dil: Dil = "tr"): { cashOut: number; cashIn: number; checks: ReadCheck[] } {
  const m = asilposKasaMetin(dil);
  const cashOut = kurus(z.cashOut + z.handedOver + iade);
  const cashIn = z.cashIn ?? 0;
  const checks: ReadCheck[] = [];
  if (iade > 0) {
    checks.push({
      fields: [],
      level: "info",
      text: m.prefill.gunIcindeCikanAsilpos(para.money(iade)),
    });
  }
  if (z.expectedCash !== null && z.expectedCash !== undefined) {
    const panel = computeCash({ ...z, cashIn, cashOut, countedCash: z.countedCash ?? 0, handedOver: 0, bankPos: null }).expectedCash;
    const gap = toKurus(panel) - toKurus(z.expectedCash);
    if (Math.abs(gap) > 1) {
      checks.push({
        fields: [],
        level: "info",
        text: m.prefill.asilposOlmasiGerekenNakit(para.money(z.expectedCash), para.money(panel), para.money(Math.abs(gap) / 100), gap < 0 ? m.prefill.az : m.prefill.fazla),
      });
    }
  }
  return { cashOut, cashIn, checks };
}

/**
 * Mobil para (P12; docs/KASA-RAPORU.md › Mobil para): AsilPOS'un mobil para ödemelerinin toplamı (`kind: "mobil"`, kasa
 * onları `zField: other` ile gönderir: Diğer'in içindeki pay). Hiç yoksa 0. Kasa raporunun kuralı (mobileMoneyError:
 * 0 ≤ mobil ≤ Diğer) aşılırsa değer yok (`value` null: otomatik raporun birleştirmesi kayıtlı değere dokunmaz, "AsilPOS'tan
 * doldur" alanı doldurmaz) ve not nedenini söyler. Otomatik rapor (src/lib/asilpos/gun-sonu.ts autoValuesOf) ve "AsilPOS'tan
 * doldur" (asilposPrefill) aynı kuralı buradan alır; yalnız şubede mobil para açıkken çağrılır (mobilParaAcik)
 */
export function autoMobileOf(payments: readonly Pick<PosPayment, "amount" | "kind">[], other: number, para: ParaBicimi, dil: Dil = "tr"): { value: number | null; note: string | null } {
  const m = asilposKasaMetin(dil);
  const sum = kurus(payments.reduce((a, p) => a + (p.kind === "mobil" ? p.amount : 0), 0));
  if (sum - other >= 0.005) return { value: null, note: m.prefill.mobilParaYazilmadiAsilpos(para.money(sum), para.money(other)) };
  return { value: sum, note: null };
}

/**
 * AsilPOS'un Z özeti → formun alanları (zNo metin: formdaki Z no metindir). `iade`: önceki gün nakit iadesi (iadeNakdi;
 * kafede 0), gün içinde çıkana katılır. `mobil`: şubede mobil para açıksa günün ödemeleri (otomatik raporun kuralı,
 * autoMobileOf: Diğer'i aşarsa alan dolmaz, bandın bilgi satırı nedenini söyler); kapalıysa null, `mobileMoney` anahtarı
 * hiç olmaz (Türkiye bugünkü gibi)
 */
export function asilposPrefill(z: PosDayZ, para: ParaBicimi, iade = 0, mobil: readonly Pick<PosPayment, "amount" | "kind">[] | null = null, dil: Dil = "tr"): CashPrefill {
  const values: Partial<Record<PrefillField, ReadValue>> = {};
  const put = (field: PrefillField, value: number | string | null) => {
    if (value !== null) values[field] = { value, confidence: "high" };
  };
  const till = asilposTill(z, para, iade, dil);
  put("zNo", String(z.zNo));
  put("receipts", z.receipts);
  put("zTotal", z.zTotal);
  put("cash", z.cash);
  put("card", z.card);
  put("mealCard", z.mealCard);
  put("online", z.online);
  put("other", z.other);
  put("offRevenue", z.offRevenue);
  put("discounts", z.discounts);
  put("openingCash", z.openingCash);
  put("cashIn", till.cashIn);
  put("cashOut", till.cashOut);
  put("countedCash", z.countedCash);
  // AsilPOS'un teslimi sayımdan önce çıktı (gün içinde çıkanda); sayımdan sonra teslim AsilPOS'ta yok
  put("handedOver", 0);
  const mobile = mobil === null ? null : autoMobileOf(mobil, z.other, para, dil);
  if (mobile) put("mobileMoney", mobile.value);
  const checks = mobile?.note ? [...till.checks, { fields: [], level: "info" as const, text: mobile.note }] : till.checks;
  return { source: "asilpos", values, checks, missing: z.countedCash === null ? ["countedCash"] : [] };
}

/**
 * Kartla bahşiş + kartla cari tahsilatı: banka POS'unun gördüğü, Z'nin kartına girmeyen (eski gövdede 0). Gün sonu tam:
 * yazarkasadan geçmeyen kart ödemelerinin bahşişi (offDevice.cardTips) Pavo'nun batch'inde de yoktur, düşer (AsilPOS'un
 * cardBasis'iyle aynı; yoksa Banka POS dolunca her kart satırı yanlış bir bahşiş farkı gösterirdi)
 */
export function asilposCardExtra(z: PosDayZ, offDevice?: Pick<PosOffDevice, "cardTips"> | null): number {
  return kurus(Math.max(0, (z.cardTips ?? 0) + (z.cardCollections ?? 0) - (offDevice?.cardTips ?? 0)));
}

/**
 * Saklanan Z özetinden günün AsilPOS özeti (Kasa raporunun okuyucusu: src/server/data/asilpos-day.ts). `offDevice`
 * gövdenin üst düzey alanıdır (Z'nin değil): ayrı sütundan gelir, yoksa (eski gövde) null. `mobil`: şubede mobil para
 * açıksa günün ödemeleri (asilposPrefill), kapalıysa null
 */
export function asilposDayOf(
  z: PosDayZ,
  receivedAt: Date | string,
  para: ParaBicimi,
  offDevice?: PosOffDevice | null,
  okc?: Pick<PosOkc, "voided"> & Partial<Pick<PosOkc, "card">> | null,
  iadeler?: PosIadeler | null,
  mobil: readonly Pick<PosPayment, "amount" | "kind">[] | null = null,
  dil: Dil = "tr",
): AsilposDay {
  // Gün sonu tam: cihazda iptal edilen belgenin ödemesi Z'de kalır, yazarkasanın ve Pavo'nun toplamında yoktur
  // (okc.cash = z.cash − offDevice.cash − voided.cash): karşılaştırmalar onu da düşer
  const card = kurus((offDevice?.card ?? 0) + (okc?.voided.card ?? 0));
  const cash = kurus((offDevice?.cash ?? 0) + (okc?.voided.cash ?? 0));
  // Önceki gün iadeleri (KP-17a): yalnız varken (kafenin özeti bugünkü gibi, alan yok)
  const iade = iadeNakdi(iadeler);
  return {
    receivedAt: typeof receivedAt === "string" ? receivedAt : receivedAt.toISOString(),
    prefill: asilposPrefill(z, para, iade, mobil, dil),
    till: { spent: z.cashOut, handed: z.handedOver, ...(iade > 0 ? { iade } : {}) },
    cardExtra: asilposCardExtra(z, offDevice),
    // Cihaz belgelerinin kartı da: raporun yazarkasa kartı ondan geldiyse kart karşılaştırması bahşişi düşmez (okcFromDevice)
    offDevice: card > 0 || cash > 0 || okc?.card != null ? { card, cash, ...(okc?.card != null ? { okcCard: okc.card } : {}) } : null,
    ...(iadeler ? { iadeler } : {}),
  };
}

/**
 * "Gün içinde çıkan"ın iki kaynağı (denetim E-35): panelin Kasadan çıkanlar'ı kaynaktır (Aylık harcamalar ve tedarikçi
 * ödemeleri oradan okunur), AsilPOS'un harcama + teslimi bilgidir. Sahip sorusu 5 yanıtlandı (23 Kasım 2026, Faz 3):
 * kasa hareketlerini gönderen AsilPOS'un günü satır satır gelir (src/server/asilpos/cash-moves.ts) ve ikisi kendiliğinden
 * tutar; bu satır eski AsilPOS'un gününde ya da panele AsilPOS'ta olmayan bir çıkış girildiğinde görünür.
 * İkisi tutmuyorsa formun bilgi satırı: "AsilPOS'ta harcama 450 ₺ + teslim 5.000 ₺; Kasadan çıkanlar'da 450 ₺." Fark
 * AsilPOS'taki teslim kadarsa ne yapılacağı söylenir: teslim Kasadan çıkanlar'a "Teslim" olarak eklenince Gün içinde
 * çıkan kendiliğinden toplamı alır (fişsiz çıkış ya da sahte eksik olmaz). Tutuyorsa null.
 */
export function asilposOutsCheck(till: AsilposDay["till"], outsTotal: number, para: ParaBicimi, dil: Dil = "tr"): ReadCheck | null {
  const m = asilposKasaMetin(dil);
  const asilpos = kurus(till.spent + till.handed);
  const panel = kurus(outsTotal);
  if (Math.abs(toKurus(asilpos) - toKurus(panel)) <= 1) return null;
  const parts = [m.prefill.harcama(para.money(till.spent)), ...(till.handed > 0 ? [m.prefill.teslim(para.money(till.handed))] : [])].join(" + ");
  const head = m.prefill.asilpos(parts, panel > 0 ? m.prefill.kasadanCikanlar(para.money(panel)) : m.prefill.kasadanCikanlarBirSey);
  const gap = kurus(asilpos - panel);
  const tail =
    till.handed > 0 && Math.abs(toKurus(gap) - toKurus(till.handed)) <= 1
      ? m.prefill.teslimiKasadanCikanlarTeslim(para.money(asilpos))
      : gap > 0
        ? m.prefill.asilposVarPaneldeYok(para.money(gap))
        : m.prefill.paneldeFazlaAsilposGirilmemis(para.money(-gap));
  return { fields: [], level: "info", text: head + tail };
}

/**
 * Formun "Gün içinde çıkan"ının kendiliğinden değeri: Kasadan çıkanlar'ın toplamı, mağaza kasasının önceki gün nakit
 * iadesi varsa (KP-17a, `till.iade`) ona eklenmiş. İade Kasadan çıkanlar'da satır değildir (fişi iade belgesi) ama
 * çekmeceden çıkmıştır: olması gereken kasanın z.expectedCash'iyle ancak böyle tutar. İadesiz günde toplam aynen döner
 */
export function formOutsTotal(outsTotal: number, till: AsilposDay["till"] | null | undefined): number {
  return till?.iade ? kurus(outsTotal + till.iade) : outsTotal;
}

/**
 * Yeni formun "Gün içinde çıkan"ının kendiliğinden yazılan değeri: Kasadan çıkanlar'da satır varsa toplamı (önceki gün nakit
 * iadesi eklenmiş; formOutsTotal), yoksa null: alan boş kalır, AsilPOS'un ön doldurması harcama + teslim + nakit iadeyle
 * doldurur (asilposPrefill). İade tek başına alanı doldurmaz: dolu alanı ön doldurma doldurmaz, harcama ve teslim kaybolur,
 * fark iadesiz günden ayrılırdı
 */
export function formOutsAuto(outsCount: number, outsTotal: number, till: AsilposDay["till"] | null | undefined): number | null {
  return outsCount > 0 ? formOutsTotal(outsTotal, till) : null;
}

/**
 * İstemciye (Kasa raporu formu, geç rapor, Onaylar kartı) giden AsilPOS günü: önceki gün iadelerinin bloğu çıkar. Formun
 * işi yalnız `till.iade`dir; ödeme yolları, belgeler ve ürün adları tarayıcıya gitmez (personele ödeme kanalları okunmaz,
 * docs/ASILPOS.md) ve çok iadeli günde yük şişmez. İade kartı sunucu bileşenidir (src/app/panel/kasa/iade-card.tsx).
 * İadesiz gün (kafe) aynen döner
 */
export function formAsilposDay<T extends AsilposDay | null | undefined>(d: T): T {
  if (!d || !("iadeler" in d)) return d;
  const { iadeler: _drop, ...rest } = d;
  void _drop;
  return rest as T;
}

/**
 * Raporun "Gün içinde çıkan"ı kayıtlı kasadan çıkanlardan fazlaysa farkın ne kadarı AsilPOS'ta olup Kasadan çıkanlar'a
 * girilmemiş teslim (E-35): o kısım fişsiz çıkış sayılmaz (geç rapor ve düzeltme kartı), kalanı (`rest`) yine
 * fişsizdir. Panelde "Teslim" satırı olarak girilmiş kısım (`teslimTotal`) AsilPOS'un tesliminden düşülür: teslimin
 * bir kısmı girildiyse yalnız kalanı beklenir (`handed`). Fark beklenenden azsa (başka bir yanlış) ayrıştırılmaz: null.
 * Panelde "Teslim" diye girilen bir tedarikçi ödemesi AsilPOS'ta harcamaysa bu ihtiyatlıdır (fişsizi az değil çok gösterir).
 */
export function asilposHandedGap(cashOut: number, outsTotal: number, till: AsilposDay["till"] | null, teslimTotal = 0): { handed: number; rest: number } | null {
  if (!till || till.handed <= 0) return null;
  const pending = kurus(Math.max(0, till.handed - teslimTotal));
  if (pending < 1) return null;
  const gap = kurus(cashOut - outsTotal);
  if (toKurus(gap) < toKurus(pending) - 100) return null;
  const rest = kurus(gap - pending);
  return { handed: pending, rest: rest < 1 ? 0 : rest };
}

/** Fişsiz çıkışın hesabı (unreceiptedCashOut) */
export interface UnreceiptedOut {
  /** O günün kasadan çıkan satırlarının toplamı */
  total: number;
  /** Raporda yazan (önceki gün nakit iadesi hariç: AsilposDay.till.iade) − satırların toplamı (eksi: satırlar fazla) */
  gap: number;
  /** Farkın AsilPOS'ta olup Kasadan çıkanlar'a girilmemiş teslim kısmı (fişsiz değil; E-35); yoksa null */
  asilposHanded: number | null;
  /** Fişsiz kalan tutar (1 ₺ ve üstü); yoksa 0 */
  unreceipted: number;
}

/**
 * "Gün içinde kasadan çıkan"ın fişsiz kısmı (denetim 25 Kasım 2026, bulgu 2): raporda yazan tutar o günün kasadan çıkan
 * satırlarının toplamından fazlaysa farkı. Personel satır girmeden alana tutar yazınca olması gereken nakit düşer ve açık
 * "tutuyor" görünür; bu yüzden yöneticinin her yeri aynı hesabı okur: onay kartları (düzeltme, geç rapor), raporun
 * Kontrol listesi, ay listesinin rozeti, tek gün görünümünün özeti, kasa e-postası ve zil. AsilPOS gününde farkın AsilPOS'ta
 * olup Kasadan çıkanlar'a girilmemiş teslim kadarı fişsiz sayılmaz (asilposHandedGap; `till` ModPOS gününde null). 1 ₺'nin
 * altı yok sayılır (CASH_TOLERANCE). `date` verilirse `UNRECEIPTED_SINCE`'ten önceki gün fişsiz sayılmaz (o günlerde
 * Kasadan çıkanlar yoktu; ay listesi eski aylarda uyarıyla dolmasın)
 */
export function unreceiptedCashOut(cashOut: number, outs: readonly { kind: CashOutKind; amount: number }[], till: AsilposDay["till"] | null, date?: string): UnreceiptedOut {
  const total = cashOutsTotal([...outs]);
  // Önceki gün nakit iadesi (KP-17a; mağaza kasası) Kasadan çıkanlar'da satır değildir, fişi iade belgesidir: fişsiz değil
  if (till?.iade) cashOut = kurus(cashOut - till.iade);
  const gap = kurus(cashOut - total);
  if (date !== undefined && date < UNRECEIPTED_SINCE) return { total, gap, asilposHanded: null, unreceipted: 0 };
  const split = gap >= 1 ? asilposHandedGap(cashOut, total, till, teslimTotalOf([...outs])) : null;
  const rest = split ? split.rest : gap;
  return { total, gap, asilposHanded: split?.handed ?? null, unreceipted: rest >= 1 ? kurus(rest) : 0 };
}

/**
 * Fişsiz çıkışın başladığı gün (inceleme, 25 Kasım 2026): "Kasadan çıkanlar" (cash_outs, drizzle/0025) 23 Ekim 2026'da
 * geldi. Öncesinde gün içinde çıkan yalnız rapordaki tutar ve notuydu, satır girilemezdi: o günler fişsiz sayılmaz
 */
export const UNRECEIPTED_SINCE = "2026-10-23";

/**
 * AsilPOS'un kasa hareketleri henüz gelmedi mi: günün kasası AsilPOS'unsa ve gün sonu gelmediyse (yönetici raporu gün
 * sonundan önce girdi). O arada AsilPOS'un harcamaları Kasadan çıkanlar'a düşmemiştir; "Fişsiz çıkış" hesaplanmaz, gün
 * sonu gelince hesaplanır (yanlış alarm olmasın)
 */
export function asilposMovesPending(state: { asilpos: boolean; day: AsilposDay | null } | null | undefined): boolean {
  return Boolean(state?.asilpos && !state.day);
}

/**
 * "AsilPOS'tan doldur"dan sonraki satır (form, alanların şimdiki işaretlerinden de kurar: yalnız sayılar okunur).
 * `writer`: alanları kim yazdı; "staff" yöneticinin "Düzeltip onayla"sında (personelin yazdıkları; yönetici bir şey
 * yazmadı)
 */
export function asilposSummary(plan: { fill: readonly unknown[]; differs: readonly unknown[]; missing: readonly unknown[] } | PrefillPlan, writer: "self" | "staff" = "self", dil: Dil = "tr"): string {
  const m = asilposKasaMetin(dil);
  const filled = plan.fill.length;
  const differs = plan.differs.length;
  const written = writer === "staff" ? m.prefill.personelinYazdigindan : m.prefill.yazdiginizdan;
  if (filled && differs) return m.prefill.asilposAlanDoldurulduAlan(filled, differs, written);
  if (filled) return m.prefill.asilposAlanDoldurulduKontrol(filled);
  if (differs) return m.prefill.asilposAlanFarkliTuruncu(differs, written);
  if (plan.missing.length) return asilposNoCountText(dil);
  return writer === "staff" ? m.prefill.personelinYazdiklariAsilposAyni : m.prefill.yazdiklarinizAsilposAyni;
}
