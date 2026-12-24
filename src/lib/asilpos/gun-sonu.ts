import { carryCheck, carryDiffText, cashEmailSections, cashReportSections, computeCash, mobileMoneyLabel, openingNeedsNote, reportNo, type CashReportFields, type CashTextSection } from "@/lib/cash-report";
import { cashSectionsHtml, cashSectionsText, plainLine } from "@/lib/cash-text-email";
import { button, callout, emailShell, esc, heading, para as paragraph, section, textRowHtml, type Row, type Tone } from "@/lib/email-kit";
import { markaAdi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { dilYereli, type Dil } from "@/lib/dil";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { kasaRaporuMetin } from "@/lib/kasa-raporu-metin";
import { raporMetni } from "@/lib/rapor-metni-metin";
import { normalizeVat, sameVat, type OkcVatLine } from "@/lib/okc-z";
import { addDays, longDateTR } from "@/lib/reminders";

import { bugunOrtakMetin } from "../bugun-ortak-metin";
import { pavoSectionHtml, pavoSectionText, pavoState } from "./bank-pos";
import { BILDIRIM_ONEKI, ESKI_KASA_KAYNAGI, OTOMATIK_YAZAR } from "./eski-adlar";
import { isBekoOkc, type BankPos, type OkcProvider, type PosDayZ, type PosIadeler, type PosIkram, type PosOffDevice, type PosOkc, type PosPayment } from "./day";
import { asilposPhotoDone, asilposPhotoNeed, photoCheckIn, photoCheckText, photoSourceText, photoUnsureText, type AsilposPhotoCheck, type AsilposPhotoNeed, type AsilposPhotoReport } from "./foto";
import type { AsilposDayDetail } from "./gun-ayrinti";
import { gunSonuMetin } from "./gun-sonu-metin";
import { IADELER_OKUNAMADI_TEXT, iadelerOkunamadiBasligi, iadelerOkunamadiRows, iadeOzetBasligi } from "./iadeler";
import { asilposKasaMetin } from "./kasa-metin";
import { autoMobileOf, iadeNakdi, iadeNakitEtiketi } from "./prefill";
import { kurus } from "../money";

/** Otomatik raporun mobil parası: kuralı "AsilPOS'tan doldur"la ortak (src/lib/asilpos/prefill.ts) */
export { autoMobileOf };

/**
 * AsilPOS gün sonunun otomasyonu (saf; docs/ASILPOS.md › Gün sonu otomasyonu; sunucu tarafı src/server/asilpos/gun-sonu.ts):
 * AsilPOS'un şubesinin (Marina) gün sonu gelince Kasa raporuna kendiliğinden yazılacak alanlar, düzeltme gelince elle
 * düzeltilmiş alanı ezmeyen birleştirme ve gün sonu e-postasının metni. Yalnız geçiş gününden sonraki AsilPOS günleri;
 * ModPOS'taki şube (Tuzla) hiçbir şekilde etkilenmez.
 */

/**
 * Otomatik yazılan rapor alanları: Z, kasa, not ve (gün sonu tam, 24 Kasım 2026) cihazların rakamları. Yazarkasanın Z
 * no'su (okcZNo, Faz 2) AsilPOS'tan gelir: günün son tamamlanan cihaz fişinin mali Z'si (AsilPOS'un `zNo`'sundan ayrı
 * alan); gelmezse (Pavo satış sonucunda Z yok) kayıtlı değer kalır. Banka POS Pavo'nun kendi gün sonlarından (Σ batch;
 * bankPosAuto), yazarkasa alanları AsilPOS'un cihaz belgelerinden (okcAuto). Cihaz rakamı yoksa alan boş kalır
 * (uydurulmaz; birleştirmede boş değer kayıtlıyı silmez), not neyin eksik olduğunu söyler. Kümülatif, KDV kümülatifi ve
 * yazarkasa dışı tahsilat yalnız fotoğraftan (yönetici)
 */
export const AUTO_FIELDS = [
  "zNo",
  "okcZNo",
  "receipts",
  "zTotal",
  "cash",
  "card",
  "mealCard",
  "online",
  "other",
  "offRevenue",
  "discounts",
  "openingCash",
  "cashIn",
  "cashOut",
  "cashOutNote",
  "countedCash",
  "handedOver",
  "note",
  "bankPos",
  "okcReceipts",
  "okcTotal",
  "okcCash",
  "okcCard",
  "okcMealCard",
  "okcOther",
  "okcVat",
  "okcVatTotal",
] as const;
export type AutoField = (typeof AUTO_FIELDS)[number];
export type AutoValue = number | string | OkcVatLine[] | null;
/**
 * Otomatik değerler. `mobileMoney` (mobil para, M-Pesa; P12) AUTO_FIELDS'ta değil: yalnız şubede mobil para açıkken
 * (mobilParaAcik) anahtarı vardır; Türkiye günlerinde anahtar hiç yoktur (auto_values ve birleştirme bugünkü gibi)
 */
export type AutoValues = Record<AutoField, AutoValue> & { mobileMoney?: number | null };
/** Birleştirmenin dolaştığı alanlar: AUTO_FIELDS ve şubede mobil para açıkken `mobileMoney` */
export type MergeField = AutoField | "mobileMoney";

/** Günün cihaz verisi (gövdenin bankPos'u, okc'si ve offDevice'ı; eski AsilPOS'ta yok) */
export interface AutoDevice {
  bankPos?: BankPos | null;
  okc?: PosOkc | null;
  offDevice?: PosOffDevice | null;
  /**
   * Şubede Türkiye'nin cihazları (Pavo banka gün sonu, ÖKC yazarkasa) beklenir mi: şubenin ülkesi TR (P12; Şube ayarları'nın
   * cihaz listesiyle aynı ayrım, src/lib/branch-settings/groups.ts tillDevicesFor). Verilmezse true (bugünkü davranış).
   * false iken gelmeyen Banka POS ve yazarkasa belgesi eksik sayılmaz, fotoğraf istenmez; gelirse bugünkü kural işler
   */
  turkiyeCihazi?: boolean;
}

/**
 * Otomatik raporun "gönderen"i. Veritabanına eski adla yazılır (OTOMATIK_YAZAR; şema src/server/db/schema.ts authorText
 * çevirir), okunurken bu ad gelir
 */
export const ASILPOS_AUTO_BY = "AsilPOS (otomatik)";

/** notification_log anahtarlarının yeni öneki (eski önekler BILDIRIM_ONEKI; temizlik PR'ı A3 anahtarları buna taşır) */
const YENI_BILDIRIM_ONEKI = "asilpos-";

/**
 * Gönderim kaydının okunacak anahtarları (notification_log): önce yeni önekli eşi, sonra yazılan eski önekli anahtar
 * (BILDIRIM_ONEKI). Eski önekli olmayan anahtar tek başına döner. Aynı e-posta iki kez gitmesin diye okuyan her yer ikisine
 * de bakar
 */
export function notifyKeys(key: string): string[] {
  const eski = `${ESKI_KASA_KAYNAGI}-`;
  return Object.values(BILDIRIM_ONEKI).some((p) => key.startsWith(p)) ? [`${YENI_BILDIRIM_ONEKI}${key.slice(eski.length)}`, key] : [key];
}

/** Rapor AsilPOS'un otomatik raporu mu (gönderenden): okunan yeni ad ya da ham eski ad (ad değişikliği; ikisi de) */
export const isAsilposAutoBy = (name: string | null | undefined): boolean => name === ASILPOS_AUTO_BY || name === OTOMATIK_YAZAR;

/** Eksiklerin kısa adı (e-posta; tam metin autoGaps'ten) */
export const MISSING_LABEL: Record<string, string> = gunSonuMetin.tr.eksikler;

/**
 * Eksiğin kısa adı, cihaza göre: Tuzla'nın Beko'sunda (tokenkablo) AsilPOS'a Pavo gün sonu gelmez, banka POS satırı
 * "Pavo gün sonu" demez. Başka cihazda MISSING_LABEL
 */
export function missingLabelOf(key: string, okc?: Pick<PosOkc, "provider"> | null, dil: Dil = "tr"): string {
  const { eksikler } = gunSonuMetin(dil);
  if (key === "bankPos" && isBekoOkc(okc)) return eksikler.bankPosBeko;
  return eksikler[key] ?? key;
}

/** Cihaz boşluklarının tam metinleri (raporun notu ve e-posta söyler; personel bunları değil fotoğrafı görür) */
export const GAP_TEXT = gunSonuMetin.tr.bosluk;

/** "Banka POS: Pavo gün sonu alınamadı (hata 5085: Günsonu alınamadı (kod 5085)); AsilPOS'ta Yönetim › …" */
export function bankFailedText(b: Pick<BankPos, "errorCode" | "message">, dil: Dil = "tr"): string {
  return gunSonuMetin(dil).bankaAlinamadi(b.errorCode ? String(b.errorCode) : null, b.message || null);
}

/**
 * Rapor yokken (AsilPOS'ta sayım yok, fotoğraf bekliyor) ya da rapor yazılmadan önce fotoğrafın karşılaştırılacağı
 * alanlar: otomatik raporun yazacağı değerler (Banka POS = Pavo'nun gün sonları, yazarkasa alanları cihaz belgelerinden;
 * okcAuto ile aynı eşleme). `asilposZNo` AsilPOS'un yazarkasa Z no'su (yoksa null)
 */
export function deviceCompareReport(d: { bankPos: BankPos | null; okc: PosOkc | null; asilposZNo: string | null }): AsilposPhotoReport {
  const okc = d.okc;
  return {
    bankPos: bankPosAuto(d.bankPos).value,
    okcZNo: d.asilposZNo,
    okcTotal: okc?.total ?? null,
    okcCash: okc?.cash ?? null,
    okcCard: okc?.card ?? null,
    okcMealCard: okc?.mealCard ?? null,
    okcOther: okc?.other ?? null,
    okcVat: okc?.vat?.length ? okc.vat : null,
    asilposZNo: d.asilposZNo,
  };
}

/**
 * Raporun Banka POS'u Pavo'nun kendi sonucundan: günün başarılı gün sonlarının toplamı (gün ortasında elle alınan da;
 * Σ batches.total). Son sonuç başarılı değilse (alınamadı ya da belirsiz) alan boş kalır: kapanıştan sonraki kart
 * henüz hiçbir batch'te değil, öncekilerin toplamı günün bankası değildir. Aynı nedenle başarılı sonuç yalnız gün içinde
 * alınmışsa (hiçbir batch `dayClosed` değil: kapanışta gün ortasındaki elle gün sonu son sonuçtur) alan boş kalır. Batch
 * listesi olmayan eski gövdede son sonucun Pavo kartı. Değer yoksa `gap` tam olarak nedenini söyler. `provider`: günün
 * yazarkasası (Beko'da Pavo gün sonu hiç gelmez, gap "Pavo" demez)
 */
export function bankPosAuto(b: BankPos | null | undefined, provider?: OkcProvider | null, dil: Dil = "tr"): { value: number | null; gap: string | null } {
  const bosluk = gunSonuMetin(dil).bosluk;
  if (!b) return { value: null, gap: provider === "tokenkablo" ? bosluk.bankMissingBeko : bosluk.bankMissing };
  if (b.status === "failed") return { value: null, gap: bankFailedText(b, dil) };
  if (b.status !== "ok") return { value: null, gap: bosluk.bankUnknown };
  if (b.batches && b.batches.length) {
    if (b.batches.some((x) => x.total === null)) return { value: null, gap: bosluk.bankNoTotal };
    if (!b.batches.some((x) => x.dayClosed)) return { value: null, gap: bosluk.bankNotClosed };
    return { value: kurus(b.batches.reduce((a, x) => a + (x.total ?? 0), 0)), gap: null };
  }
  return b.pavoCard === null ? { value: null, gap: bosluk.bankNoTotal } : { value: b.pavoCard, gap: null };
}

/** Raporun yazarkasa alanları AsilPOS'un cihaz belgelerinden; cihaz belgesi yoksa hepsi boş */
export function okcAuto(okc: PosOkc | null | undefined): Pick<AutoValues, "okcReceipts" | "okcTotal" | "okcCash" | "okcCard" | "okcMealCard" | "okcOther" | "okcVat" | "okcVatTotal"> {
  if (!okc) return { okcReceipts: null, okcTotal: null, okcCash: null, okcCard: null, okcMealCard: null, okcOther: null, okcVat: null, okcVatTotal: null };
  const vat = okc.vat === null ? null : normalizeVat(okc.vat);
  return {
    okcReceipts: okc.docs,
    okcTotal: okc.total,
    okcCash: okc.cash,
    okcCard: okc.card,
    okcMealCard: okc.mealCard,
    okcOther: okc.other,
    okcVat: vat && vat.length ? vat : null,
    okcVatTotal: vat === null ? null : kurus(vat.reduce((a, l) => a + l.vat, 0)),
  };
}

/**
 * Cihaz boşlukları (anahtar ve tam metin): Banka POS, yazarkasa belgesi, mali Z basan cihazda Z no; sayım yoksa sayılan
 * nakit. Pavo (e-Arşiv, Z basmaz) Z no'suz eksik sayılmaz
 */
export function autoGaps(z: Pick<PosDayZ, "countedCash" | "okcZNo">, device: AutoDevice = {}): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  // Türkiye'nin cihazı olmayan şubede (P12) gelmeyen Banka POS ve yazarkasa belgesi boşluk değildir
  const turkiye = device.turkiyeCihazi !== false;
  const bank = bankPosAuto(device.bankPos, device.okc?.provider);
  if (bank.gap && (turkiye || device.bankPos)) out.push({ key: "bankPos", text: bank.gap });
  if (!device.okc) {
    if (turkiye) out.push({ key: "okc", text: GAP_TEXT.okcMissing });
  } else if (device.okc.zReport && !z.okcZNo) out.push({ key: "okcZNo", text: isBekoOkc(device.okc) ? GAP_TEXT.okcZNoBeko : GAP_TEXT.okcZNo });
  if (z.countedCash === null) out.push({ key: "countedCash", text: MISSING_LABEL.countedCash });
  return out;
}


/** Panelin Kasadan çıkanlar'ı (o gün, o şube) */
export interface DayOuts {
  count: number;
  total: number;
  note: string | null;
}

/**
 * Eksikler (asilpos_day_ends.missing): cihaz boşlukları (autoGaps'in anahtarları; AsilPOS gün sonunda sayım yoksa sayılan
 * nakit: uydurulmaz, rapor yazılmaz) ve `photo` verildiyse istenen gün sonu fotoğrafı eklenene kadar "photo"
 */
export function autoMissing(
  z: Pick<PosDayZ, "countedCash"> & Partial<Pick<PosDayZ, "okcZNo">>,
  device: AutoDevice = {},
  photo?: { attached: number; check?: Pick<AsilposPhotoCheck, "state"> | null },
): string[] {
  const keys = autoGaps({ countedCash: z.countedCash, okcZNo: z.okcZNo ?? null }, device).map((g) => g.key);
  const need = asilposPhotoNeed({ bankPos: device.bankPos, okc: device.okc, ...(device.turkiyeCihazi === false ? { turkiyeCihazi: false } : {}) });
  if (photo && !asilposPhotoDone(need, photo.attached, photo.check ?? null)) keys.push("photo");
  return keys;
}

/**
 * Raporun otomatik notu: kaynağı, açılışın önceki devirden farkı (ve AsilPOS'ta yazılan nedeni), AsilPOS'un kapanış notu ve
 * cihaz boşluklarının tam metni. Personelden bir şey istemez ("panelden ekleyin" yok): cihazın rakamı AsilPOS'ta alınır,
 * fotoğraf ayrı (asilpos_day_ends.missing)
 */
export function autoNote(o: { gaps: readonly string[]; carry: string | null; opening?: string | null; closeNote?: string | null; iadeOkunamadi?: boolean; mobil?: string | null }): string {
  const parts = ["AsilPOS gün sonundan otomatik yazıldı."];
  if (o.carry) parts.push(o.carry);
  if (o.opening) parts.push(o.opening);
  if (o.closeNote) parts.push(`Kapanış notu (AsilPOS): ${o.closeNote}.`);
  // Mağaza kasasının önceki gün iadeleri gönderildi ama okunamadı (KP-17a): fark iade kadar yanlış olabilir, sessiz kalmaz
  if (o.iadeOkunamadi) parts.push(IADELER_OKUNAMADI_TEXT);
  // Mobil para Diğer'i aştığı için yazılmadı (P12, autoMobileOf): sessiz kalmaz
  if (o.mobil) parts.push(o.mobil);
  if (o.gaps.length) parts.push(`Eksik: ${o.gaps.join(" · ")}.`);
  return parts.join(" ");
}

/**
 * AsilPOS'un Z özetinden raporun alanları (eşleme "AsilPOS'tan doldur"unkiyle aynı, src/lib/asilpos/prefill.ts): gün
 * içinde çıkan panelin Kasadan çıkanlar'ıdır (girildiyse; docs/ASILPOS.md E-35), yoksa AsilPOS'un harcama + teslimi;
 * teslim edilen 0. Sayım yoksa `countedCash` null (rapor yazılmaz). `prevCarry`: önceki raporun devri (açılış farkı
 * nota yazılır, AsilPOS'taki açılış kalır). `iade`: mağaza kasasının önceki gün nakit iadesi (KP-17a; iadeNakdi, kafede
 * 0): çekmeceden çıktı, gün içinde çıkana katılır (olması gereken kasanınkiyle tutar); "Neye çıktı" notunu sunucu o satırla
 * kurar (`outs.note`; kasanın metni gibi "…, Önceki gün nakit iadesi"). Kasadan çıkanlar'a satır olmaz. `iadeOkunamadi`:
 * kasa bloğu gönderdi ama okunamadı (saklı işaret, IadelerOkunamadi): nakit iade düşülemedi, not bunu söyler. `mobil`:
 * şubede mobil para açıksa günün ödemeleri (P12, autoMobileOf; kapalıysa null, `mobileMoney` anahtarı hiç olmaz)
 */
export function autoValuesOf(
  date: string,
  z: PosDayZ,
  outs: DayOuts,
  prevCarry: { date: string; amount: number } | null,
  para: ParaBicimi,
  device: AutoDevice = {},
  iade = 0,
  iadeOkunamadi = false,
  mobil: readonly Pick<PosPayment, "amount" | "kind">[] | null = null,
): AutoValues {
  const check = carryCheck(date, z.openingCash, prevCarry);
  const carry =
    check && openingNeedsNote({ check, openingCash: z.openingCash, prevOpening: null, note: null })
      ? `Açılış önceki raporun devrinden ${carryDiffText(check, para)}; AsilPOS'taki açılış yazıldı.`
      : null;
  const opening = asilposOpeningNote(z, carry !== null, para);
  const mobile = mobil === null ? null : autoMobileOf(mobil, z.other, para);
  return {
    zNo: String(z.zNo),
    okcZNo: z.okcZNo ?? null,
    receipts: z.receipts,
    zTotal: z.zTotal,
    cash: z.cash,
    card: z.card,
    mealCard: z.mealCard,
    online: z.online,
    other: z.other,
    offRevenue: z.offRevenue,
    discounts: z.discounts,
    openingCash: z.openingCash,
    cashIn: z.cashIn ?? 0,
    cashOut: iade > 0 ? kurus((outs.count ? outs.total : z.cashOut + z.handedOver) + iade) : outs.count ? outs.total : kurus(z.cashOut + z.handedOver),
    cashOutNote: outs.count || iade > 0 ? outs.note : null,
    countedCash: z.countedCash,
    handedOver: 0,
    // Sayım yoksa rapor yazılmaz (sayılan nakdin boşluğu e-postada): not yalnız cihazların boşluklarını söyler
    note: autoNote({
      gaps: autoGaps(z, device)
        .filter((g) => g.key !== "countedCash")
        .map((g) => g.text),
      carry,
      opening,
      closeNote: z.closeNote ?? null,
      ...(iadeOkunamadi ? { iadeOkunamadi } : {}),
      ...(mobile?.note ? { mobil: mobile.note } : {}),
    }),
    bankPos: bankPosAuto(device.bankPos).value,
    ...okcAuto(device.okc),
    ...(mobile ? { mobileMoney: mobile.value } : {}),
  };
}

/**
 * Kasa zinciri (Faz 3; docs/ASILPOS.md › Kasa zinciri): AsilPOS'un açılışta beklediği (önceki günün devri), fark ve
 * kasiyerin yazdığı neden raporun notuna. Panelin kendi devir denetimi (önceki raporun devri) tutmadıysa onun cümlesi
 * zaten yazılır: yalnız neden eklenir ("Neden (AsilPOS): …"). Panelde önceki rapor yoksa AsilPOS'un farkı (kuruştan
 * büyükse) ve nedeni: "Açılış AsilPOS'ta beklenenden 20,50 ₺ fazla (beklenen 1.279,50 ₺); neden: …". Alanları
 * göndermeyen eski AsilPOS'ta ve farksız, nedensiz açılışta null
 */
export function asilposOpeningNote(z: Pick<PosDayZ, "expectedOpening" | "openingDiff" | "openingReason" | "openingCorrection">, carryNoted: boolean, para: ParaBicimi): string | null {
  const note = openingNoteBody(z, carryNoted, para);
  const fix = openingCorrectionNote(z.openingCorrection);
  return note && fix ? `${note} ${fix}` : (note ?? fix);
}

/**
 * Açılış nakdi düzeltmesi (kasa KASA-24S; kasa #255): gün içinde yanlış yazılan açılış kasada ya da Uzaktan'dan
 * düzeltildiyse kasanın metni raporun notuna ("Düzeltme (AsilPOS): Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak
 * düzeltildi."). Raporun açılışı zaten düzeltilmiş tutardır; not yalnız neyin değiştiğini söyler. Düzeltilmemiş günde ve
 * alanı göndermeyen eski kasada null
 */
export function openingCorrectionNote(text: string | null | undefined): string | null {
  const t = text?.trim().replace(/[.\s]+$/, "");
  return t ? `Düzeltme (AsilPOS): ${t}.` : null;
}

function openingNoteBody(z: Pick<PosDayZ, "expectedOpening" | "openingDiff" | "openingReason">, carryNoted: boolean, para: ParaBicimi): string | null {
  const reason = z.openingReason ?? null;
  if (carryNoted) return reason ? `Neden (AsilPOS): ${reason}.` : null;
  const diff = z.openingDiff ?? null;
  if (diff !== null && z.expectedOpening != null && Math.abs(diff) >= 0.01) {
    return `Açılış AsilPOS'ta beklenenden ${para.money(Math.abs(diff))} ${diff < 0 ? "az" : "fazla"} (beklenen ${para.money(z.expectedOpening)})${reason ? `; neden: ${reason}` : ""}.`;
  }
  return reason ? `Açılış notu (AsilPOS): ${reason}.` : null;
}

const same = (a: AutoValue | undefined, b: AutoValue | undefined) =>
  Array.isArray(a) || Array.isArray(b)
    ? sameVat(Array.isArray(a) ? a : null, Array.isArray(b) ? b : null)
    : typeof a === "number" && typeof b === "number"
      ? Math.round(a * 100) === Math.round(b * 100)
      : (a ?? null) === (b ?? null);

/**
 * Düzeltme gelince birleştirme: kayıtlı değer son otomatik değere eşitse (elle değişmemiş) yenisi yazılır, değilse
 * (personel ya da yönetici düzeltti) kayıtlı kalır. Yeni değer boşsa (ör. sayım yok) kayıtlı kalır. `auto`: bundan
 * sonra karşılaştırılacak otomatik değerler (korunan alanda eskisi)
 */
export function mergeAuto(current: AutoValues, lastAuto: AutoValues, next: AutoValues): { values: AutoValues; auto: AutoValues; changed: MergeField[]; kept: MergeField[] } {
  // Mobil para (P12) yalnız `next` taşıyorsa (şubede açık) dolaşılır; Türkiye günlerinde alan listesi ve nesneler bugünkü
  // gibi. Boş kayıtlı değer ve eski otomatik değerde olmayan anahtar 0 sayılır (raporun boş mobil parası 0'dır, mobileMoneyOf)
  const mobil = "mobileMoney" in next;
  const cur: AutoValues = mobil ? { ...current, mobileMoney: current.mobileMoney ?? 0 } : current;
  const last: AutoValues = mobil ? { ...lastAuto, mobileMoney: lastAuto.mobileMoney ?? 0 } : lastAuto;
  const values = { ...cur };
  const auto = { ...last };
  const changed: MergeField[] = [];
  const kept: MergeField[] = [];
  const fields: readonly MergeField[] = mobil ? [...AUTO_FIELDS, "mobileMoney"] : AUTO_FIELDS;
  for (const f of fields) {
    if (next[f] === null && f !== "cashOutNote" && f !== "offRevenue" && f !== "discounts") continue;
    if (!same(cur[f], last[f])) {
      if (!same(cur[f], next[f])) kept.push(f);
      continue;
    }
    auto[f] = next[f] as never;
    if (!same(cur[f], next[f])) {
      values[f] = next[f] as never;
      changed.push(f);
    }
  }
  // Yeni mobil para birleşmiş raporun Diğer'ini aşarsa (Diğer elle düşürülmüş) yazılmaz: kasa raporunun kuralı (0 ≤ mobil ≤
  // Diğer) bozulur, sonraki her elle kayıt reddedilirdi. Kayıtlı değer kalır, alan korunan sayılır
  const mobilAsar = (v: AutoValues) => typeof v.mobileMoney === "number" && typeof v.other === "number" && v.mobileMoney - v.other >= 0.005;
  if (mobil && changed.includes("mobileMoney") && mobilAsar(values)) {
    values.mobileMoney = cur.mobileMoney;
    auto.mobileMoney = last.mobileMoney;
    changed.splice(changed.indexOf("mobileMoney"), 1);
    kept.push("mobileMoney");
  }
  return { values, auto, changed, kept };
}

/** Kayıtlı raporun otomatik alanları (yazarkasa alanı yoksa boş) */
export function autoValuesOfReport(r: Pick<CashReportFields, Exclude<AutoField, "discounts" | "okcZNo" | "okcReceipts" | "okcTotal" | "okcCash" | "okcCard" | "okcMealCard" | "okcOther" | "okcVat" | "okcVatTotal">> & Partial<Pick<CashReportFields, "discounts" | "okcZNo" | "okcReceipts" | "okcTotal" | "okcCash" | "okcCard" | "okcMealCard" | "okcOther" | "okcVat" | "okcVatTotal">>): AutoValues {
  return Object.fromEntries(AUTO_FIELDS.map((f) => [f, (r as Record<string, unknown>)[f] ?? null])) as AutoValues;
}

/** Yazarkasa alanları (AsilPOS'un cihaz belgeleri ve yazarkasa Z no'su): elle girilmiş raporda grup olarak dolar */
export const OKC_DEVICE_FIELDS = ["okcZNo", "okcReceipts", "okcTotal", "okcCash", "okcCard", "okcMealCard", "okcOther", "okcVat", "okcVatTotal"] as const;
export type DeviceField = "bankPos" | (typeof OKC_DEVICE_FIELDS)[number];

const isBlank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/**
 * Elle girilmiş AsilPOS günü raporunun boş cihaz alanları (denetim 25 Kasım 2026, bulgu 6): yönetici raporu gün sonundan
 * önce (ya da sayımsız gün sonundan sonra) girdiyse AsilPOS'un gönderimi raporu "elle girildi" sayar, Z'ye ve kasaya
 * dokunmaz; yalnız boş cihaz alanları dolar. Banka POS boşsa Pavo'nun gün sonundan (bankPosAuto); yazarkasa alanlarının
 * hiçbiri yazılı değilse AsilPOS'un cihaz belgelerinden ve yazarkasa Z no'sundan, grup olarak (bir yazarkasa alanı elle
 * yazılmışsa hiçbiri yazılmaz: iki kaynağın rakamı bir raporda karışıp "Yazarkasa tutmuyor" demesin). Elle girilen değer
 * hiç ezilmez; cihazın rakamı yoksa alan boş kalır. Yazılacak alan yoksa boş nesne. Doldurulan alan artık boş olmadığı
 * için sonraki gönderimler ona dokunmaz (bir kez dolar)
 */
export function humanDeviceFill(saved: Partial<Pick<CashReportFields, DeviceField>>, next: Pick<AutoValues, DeviceField>): Partial<Pick<AutoValues, DeviceField>> {
  const out: Partial<Pick<AutoValues, DeviceField>> = {};
  if (isBlank(saved.bankPos) && typeof next.bankPos === "number") out.bankPos = next.bankPos;
  if (OKC_DEVICE_FIELDS.every((f) => isBlank(saved[f]))) {
    for (const f of OKC_DEVICE_FIELDS) if (!isBlank(next[f])) out[f] = next[f];
  }
  return out;
}

/**
 * Z'nin ve ikram satırının Faz 2 anahtarları (23 Kasım 2026) ve Z'nin Faz 3 açılış anahtarları (kasa zinciri): günün
 * özetine girmez
 */
const FAZ2_Z_KEYS: ReadonlySet<string> = new Set([
  "listValue",
  "ikramTotal",
  "odenmezTotal",
  "zayiTotal",
  "vat",
  "openedAt",
  "closedAt",
  "okcZNo",
  "expectedOpening",
  "openingDiff",
  "openingReason",
  // Açılış nakdi düzeltmesi (kasa KASA-24S): metin; düzeltilen tutar zaten openingCash'te
  "openingCorrection",
  // Gün sonu tam (24 Kasım 2026): nakit bahşiş (cashIn'in içinde), kapanış notu, föyde sayılan
  "cashTips",
  "closeNote",
  "methodCounts",
]);
const FAZ2_IKRAM_KEYS: ReadonlySet<string> = new Set(["kind", "personKind"]);
/** Gün sonu tam: ödemenin cinsi (cari / havale) özete girmez */
const PAYMENT_SOFT_KEYS: ReadonlySet<string> = new Set(["kind"]);
const withoutKeys = (v: unknown, keys: ReadonlySet<string>): unknown =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !keys.has(k))) : v;

/**
 * Günün içerik özeti (FNV-1a, 32 bit): aynı içerik yeniden gelirse e-posta yinelenmez. Faz 2 anahtarları (Z'nin liste ve
 * tür toplamları, KDV dökümü, açılış / kapanış anı, yazarkasa Z no'su; ikramın türü ve kişi türü) ve Faz 3'ün açılış
 * anahtarları (beklenen, fark, neden: gün açılırken bir kez yazılır, sonra değişmez) özete girmez: aynı
 * rakamlarla yalnız onları ekleyen gönderim (yükseltmeden önce saklanıp sonra yeniden gönderilen gün) düzeltme değildir,
 * "Düzeltildi" e-postası yollamaz. Faz 2 anahtarları öteki alanlardan türer: rakam değişince özet zaten değişir. Önceki
 * gün iadeleri (`iadeler`, mağaza kasası) yalnız varken eklenir: nakit iade kasanın sonucunu değiştirir
 */
export function dayHash(day: { z: unknown; payments: unknown; ikram: unknown; iadeler?: unknown }): string {
  const ikram = Array.isArray(day.ikram) ? day.ikram.map((l) => withoutKeys(l, FAZ2_IKRAM_KEYS)) : day.ikram;
  const payments = Array.isArray(day.payments) ? day.payments.map((p) => withoutKeys(p, PAYMENT_SOFT_KEYS)) : day.payments;
  // Önceki gün iadeleri (KP-17a) yalnız varken özete girer: iadesiz günün (kafe) özeti bugünkü gibi
  const parts = [withoutKeys(day.z, FAZ2_Z_KEYS), payments, ikram];
  const text = JSON.stringify(day.iadeler === undefined || day.iadeler === null ? parts : [...parts, day.iadeler]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * Gün sonu işi bekliyor mu (sabah işinin sırası, catchUpAsilposDayEnds): günün bugünkü içeriği (`hash`) için ya rapor adımı
 * işlenmedi (`doneHash`, asilpos_day_ends.day_hash; yazım düştüyse ya da hiç çalışmadıysa eski ya da boş) ya da gün sonu
 * e-postası gitmedi (`emailedHash`). Satır yoksa gün hiç işlenmedi
 */
export function dayEndPending(state: { doneHash: string | null; emailedHash: string | null } | null, hash: string): boolean {
  return !state || state.doneHash !== hash || state.emailedHash !== hash;
}

/**
 * Sabah işinin gün sırası (25 Kasım 2026: bütçe kısa, en yeni gün yetişmeyebilirdi): işi bekleyen günler önce ve yeniden
 * eskiye (dünkü gün ilk), işlenmiş günler (Pavo, fotoğraf, çalışan e-postasının yeniden denemesi) sona, onlar da yeniden
 * eskiye
 */
export function catchUpOrder<T extends { date: string; pending: boolean }>(days: readonly T[]): T[] {
  return [...days].sort((a, b) => Number(b.pending) - Number(a.pending) || b.date.localeCompare(a.date));
}

// ---------------------------------------------------------------- Gün sonu e-postası

/** Kıyas günü: tarih ve satış (Z toplamı); o gün satış bilinmiyorsa null */
export interface DayCompare {
  date: string;
  zTotal: number | null;
}

/** Kasa raporunun durumu e-postada */
export type ReportState = "auto" | "updated" | "human" | "no-count" | "none";

export interface DayEndMail {
  branchName: string;
  date: string;
  /** Şubenin markası (src/lib/eposta-marka.ts); verilmezse L'Affogato */
  marka?: EpostaMarkasi;
  /** Şubenin para biçimi (subeParasi): konu, gövde ve Pavo bölümünün bütün tutarları bununla (P8) */
  para: ParaBicimi;
  z: PosDayZ;
  payments: readonly PosPayment[];
  ikram: readonly PosIkram[];
  /** Raporun (ya da AsilPOS'un) kasa alanları: olması gereken ve fark bunlardan */
  values: AutoValues | null;
  missing: readonly string[];
  report: ReportState;
  /** AsilPOS günü düzeltip yeniden gönderdi (önceki e-posta sayımlı bir günü taşıyordu) */
  corrected: boolean;
  /**
   * Önceki e-posta sayımsız günü taşıyordu, bu ilk sayımlı olanı (konuda "· kasa sayıldı"; düzeltme sayılmaz). Verilmezse
   * false
   */
  recount?: boolean;
  yesterday: DayCompare;
  lastWeek: DayCompare;
  /** laffogato.net'in o şubeye düşen online satışı (kasadan geçmez); okunamadıysa null */
  online: number | null;
  link: string;
  /** Pavo – AsilPOS kart karşılaştırması (geldiyse; src/lib/asilpos/bank-pos.ts) */
  bankPos?: BankPos | null;
  /** Gün sonu tam: yazarkasanın cihaz belgeleri (gövdenin okc'si; yoksa null) */
  okc?: PosOkc | null;
  /**
   * Şubede Türkiye'nin cihazları beklenir mi (AutoDevice.turkiyeCihazi; P12). false iken "Cihazlar ve fotoğraf" bölümü
   * yalnız gelen cihazı ve istenen ya da eklenen fotoğrafı yazar (gelmeyen Pavo ve yazarkasa boşluk değildir); hiçbiri
   * yoksa bölüm yok. Verilmezse true (bugünkü bölüm)
   */
  turkiyeCihazi?: boolean;
  /**
   * Şubede mobil para açık mı (mobilParaAcik; yalnız Kenya): günün mobil para ödemeleri Diğer'den ayrı satır, "Diğer"
   * yalnız kalanı (autoMobileOf; Diğer'i aşarsa ayrılmaz). Verilmezse hayır
   */
  mobilPara?: boolean;
  /** Gün sonu tam: istenen gün sonu fotoğrafı, eklenen sayı ve fotoğraf ↔ AsilPOS karşılaştırması (verilmezse bölüm yok) */
  /** `reads`: fotoğraf başına okunan satırlar (okcReadRows); yoksa bölüm yok */
  photo?: { need: AsilposPhotoNeed; attached: number; check: AsilposPhotoCheck | null; reads?: readonly (readonly [string, string])[][] } | null;
  /**
   * Faz 2 ayrıntısı (src/lib/asilpos/gun-ayrinti.ts): yazarkasadan geçmeyen, ödeme iptalleri, iptal edilen kalemler,
   * yazarkasa Z no, KDV dökümü, düzeltmenin nedeni. Eski AsilPOS'un gününde bölümleri boş
   */
  detail?: AsilposDayDetail | null;
  /**
   * Kayıtlı kasa raporunun WhatsApp metni bölümleri, yöneticinin satırlarıyla (sunucu kurar: src/server/cash/report-email.ts
   * reportTextSections). E-postanın gövdesi bunlarla başlar (sahibin isteği, 5 Aralık 2026). Rapor yoksa (sayım yok, rapor
   * henüz yazılmadı) ya da okunamadıysa verilmez: başlık, Z ve kasa AsilPOS'un gün sonundan aynı biçimle
   * (dayEndTextSections)
   */
  sections?: readonly CashTextSection[] | null;
  /**
   * Önceki gün iadeleri (KP-17a, mağaza kasası; gövdenin `iadeler`'i): rapor yokken de iade bölümü ve kasa satırı yazılır,
   * olması gereken nakit iadeyi düşer. Kafede yok
   */
  iadeler?: PosIadeler | null;
  /**
   * Kasa önceki gün iadelerini gönderdi ama panel okuyamadı (saklı işaret; IadelerOkunamadi): nakit iade düşülmedi.
   * E-postanın başında ayrı bölüm, AsilPOS'un kendi olması gerekeniyle. Kafede yok
   */
  iadelerOkunamadi?: boolean;
  /**
   * Kayıtlı raporu gönderenin adı (submittedByName): bölümler okunamadığında yedek başlıkta. Verilmezse elle girilen
   * raporda "personel", otomatik raporda AsilPOS
   */
  by?: string | null;
  /** Alıcının dili (docs/BILDIRIMLER.md › Alıcının dili); verilmezse Türkçe */
  dil?: Dil;
}

/** Kıyasın kısa sözü: "%11 fazla" / "%7 az" / "aynı"; kıyas günü bilinmiyorsa ya da cirosu yoksa null */
export function compareWord(today: number, other: number | null, dil: Dil = "tr"): string | null {
  if (other === null || other <= 0) return null;
  const pct = Math.round(((today - other) / other) * 100);
  const soz = gunSonuMetin(dil);
  return pct === 0 ? soz.ayni : soz.kiyas(Math.abs(pct), pct > 0);
}

/** Kıyas metni: "18.000 ₺ (%11 fazla)" / "bilinmiyor" */
export function compareText(today: number, other: number | null, para: ParaBicimi, dil: Dil = "tr"): string {
  if (other === null) return gunSonuMetin(dil).bilinmiyor;
  const word = compareWord(today, other, dil);
  return word === null ? para.money(other) : `${para.money(other)} (${word})`;
}

/**
 * Gün sonu e-postalarının ortak başı, Tuzla'nın kasa e-postasıyla aynı biçim (reportSubject): "Kasa raporu KR-20261122 ·
 * Marina · 22 Kasım Pazar". Gün sonu, Pavo ve fotoğraf e-postası bununla başlar: gelen kutusunda aynı günün e-postaları
 * yan yana durur, aramada birlikte çıkar
 */
export function dayEndSubjectHead(branchName: string, date: string, dil: Dil = "tr"): string {
  return gunSonuMetin(dil).konuBasi(reportNo(date), branchName, longDateTR(date, dil));
}

/**
 * Konu: "Kasa raporu KR-20261122 · Marina · 22 Kasım Pazar · 120 ₺ eksik" (`result`: kasa tutuyor, 120 ₺ eksik, sayım
 * yok). Düzeltmede sonda "· düzeltildi"; sayımsız giden gün sayımla gelince "· kasa sayıldı" (düzeltme değil)
 */
export function dayEndSubject(branchName: string, date: string, o: { result: string; corrected?: boolean; recount?: boolean }, dil: Dil = "tr"): string {
  const soz = gunSonuMetin(dil);
  return `${dayEndSubjectHead(branchName, date, dil)} · ${o.result}${o.recount ? soz.kasaSayildi : o.corrected ? soz.duzeltildi : ""}`;
}

/**
 * Gönderilmiş gün sonu e-postasının konusundan: sayımsız günü mü taşıyordu (sonuç "sayım yok"). Sonraki sayımlı e-posta
 * "düzeltildi" değil "kasa sayıldı" der. Kayıttaki konu her zaman iletinin Türkçesidir (dileGoreGonder), alıcı onu
 * İngilizce almış olsa da. Eski biçimdeki konu ("Marina gün sonu · …") sayımlı sayılır (önceki davranış)
 */
export function dayEndSubjectNoCount(subject: string): boolean {
  return / · sayım yok(?: · |$)/.test(subject);
}

/** Gönderilmiş gün sonu e-postasının konusundaki işaret (dayEndSubject): "kasa sayıldı" ya da "düzeltildi" */
export function dayEndSubjectMarks(subject: string): { recount: boolean; corrected: boolean } {
  return { recount: / · kasa sayıldı(?: · |$)/.test(subject), corrected: / · düzeltildi(?: · |$)/.test(subject) };
}

/** Konudaki kasa sonucu (Kasa bölümünün farkıyla aynı): "kasa tutuyor", "120 ₺ eksik", "sayım yok" */
export function dayEndCashResult(m: Pick<DayEndMail, "z" | "values">, para: ParaBicimi, dil: Dil = "tr"): string {
  const soz = gunSonuMetin(dil);
  const v = m.values;
  const cash = v && typeof v.countedCash === "number" ? computeCash(cashFieldsOf(v)) : null;
  const d = cash ? cash.cashDiff : m.z.cashDiff;
  if (d === null || (!cash && m.z.countedCash === null)) return soz.sayimYok;
  const word = diffWord(d, para, dil);
  return word === soz.tutuyor ? soz.kasaTutuyor : word;
}

/**
 * E-postanın WhatsApp düzenindeki bölümleri (docs/KASA-RAPORU.md › Gün sonu e-postaları): kayıtlı raporun bölümleri (`m.sections`).
 * Verilmediyse aynı işlevle (cashEmailSections) raporun alanlarından (`m.values`; fotoğraf, zayi ve kasadan çıkan
 * satırları olmadan), rapor da yoksa AsilPOS'un gün sonundan: başlık, Z ve kasa ("Sayılan: sayım yok")
 */
export function dayEndTextSections(m: DayEndMail, para: ParaBicimi): CashTextSection[] {
  if (m.sections?.length) return [...m.sections];
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil);
  const meta = { by: m.by?.trim() || (m.report === "human" ? soz.personel : ASILPOS_AUTO_BY), branchName: m.branchName, marka: m.marka, kasa: "AsilPOS" as const, ...(m.iadeler ? { iadeler: m.iadeler } : {}), para };
  if (m.values && typeof m.values.countedCash === "number") return cashEmailSections(fieldsOfValues(m.date, m.values), meta, dil);
  const z = m.z;
  const fields: CashReportFields = {
    date: m.date,
    zNo: String(z.zNo),
    receipts: z.receipts,
    zTotal: z.zTotal,
    cash: z.cash,
    card: z.card,
    mealCard: z.mealCard,
    online: z.online,
    other: z.other,
    openingCash: z.openingCash,
    cashIn: z.cashIn ?? 0,
    cashOut: z.cashOut,
    cashOutNote: null,
    countedCash: 0,
    handedOver: z.handedOver,
    bankPos: null,
    offRevenue: z.offRevenue,
    discounts: z.discounts || null,
    note: null,
    ...(gunMobili(m, para) > 0 ? { mobileMoney: gunMobili(m, para) } : {}),
  };
  // Kayıtlı rapor yok: başlık rapor varmış gibi okunmasın (rapor numarası ve kişi yok); neden yok, ek notta
  // (REPORT_TEXT: "Kasa raporu henüz yok." ya da "… Kasa raporu yazılmadı …", eski e-postanın kutusundaki cümle)
  const base = cashReportSections(fields, meta, "admin", { dil })
    .filter((x) => x.key === "head" || x.key === "z" || x.key === "iade")
    .map((x) => (x.key === "head" ? { ...x, lines: [`*${markaAdi(m.marka ?? "laffogato", dil)} · ${soz.ustSatir(m.branchName)}*`, soz.kaydedilmedi(longDateTR(m.date, dil)), ...x.lines.slice(2)] } : x));
  return [...base, { key: "kasa", lines: [raporMetni(dil).kasa.baslik, ...dayEndKasaLines(m, para)] }];
}

/** Raporun alanları (autoValuesOfReport) rapor metninin girdisi olarak; boş sayı alanı 0, boş metin null */
function fieldsOfValues(date: string, v: AutoValues): CashReportFields {
  const num = (k: AutoField) => (typeof v[k] === "number" ? (v[k] as number) : null);
  const n = (k: AutoField) => num(k) ?? 0;
  const t = (k: AutoField) => (typeof v[k] === "string" ? (v[k] as string) : typeof v[k] === "number" ? String(v[k]) : null);
  return {
    date,
    zNo: t("zNo"),
    receipts: num("receipts"),
    zTotal: n("zTotal"),
    cash: n("cash"),
    card: n("card"),
    mealCard: n("mealCard"),
    online: n("online"),
    other: n("other"),
    openingCash: n("openingCash"),
    cashIn: n("cashIn"),
    cashOut: n("cashOut"),
    cashOutNote: t("cashOutNote"),
    countedCash: n("countedCash"),
    handedOver: n("handedOver"),
    bankPos: num("bankPos"),
    offRevenue: num("offRevenue"),
    discounts: num("discounts"),
    note: t("note"),
    okcZNo: t("okcZNo"),
    okcReceipts: num("okcReceipts"),
    okcTotal: num("okcTotal"),
    okcVatTotal: num("okcVatTotal"),
    okcVat: Array.isArray(v.okcVat) ? v.okcVat : null,
    okcCash: num("okcCash"),
    okcCard: num("okcCard"),
    okcMealCard: num("okcMealCard"),
    okcOther: num("okcOther"),
    // Yalnız mobil parası olan raporda (Kenya): Türkiye'nin alanlarında anahtar yok
    ...(typeof v.mobileMoney === "number" && v.mobileMoney > 0 ? { mobileMoney: v.mobileMoney } : {}),
  };
}

/** Günün mobil parası (Diğer'in içindeki pay); mobil para kapalıysa ya da Diğer'i aşıyorsa 0 */
function gunMobili(m: Pick<DayEndMail, "mobilPara" | "payments" | "z">, para: ParaBicimi): number {
  return m.mobilPara ? (autoMobileOf(m.payments, m.z.other, para).value ?? 0) : 0;
}

/** Mobil para satırının adı: günde tek mobil ödeme türü varsa onun adı ("M-Pesa"), yoksa "Mobil para" */
function mobilAdi(payments: DayEndMail["payments"], dil: Dil): string {
  const adlar = new Set(payments.filter((p) => p.kind === "mobil" && p.amount > 0).map((p) => p.name));
  return adlar.size === 1 ? [...adlar][0] : mobileMoneyLabel(dil);
}

/** Olması gereken nakit: raporun alanlarından (computeCash), rapor yoksa AsilPOS'un hesabı */
function expectedOf(m: DayEndMail): number {
  const z = m.z;
  const cash = cashOf(m);
  return cash ? cash.expectedCash : (z.expectedCash ?? kurus(z.openingCash + z.cash + (z.cashIn ?? 0) - z.cashOut - z.handedOver - iadeNakdi(m.iadeler)));
}

function cashOf(m: Pick<DayEndMail, "values">) {
  const v = m.values;
  return v && typeof v.countedCash === "number" ? computeCash(cashFieldsOf(v)) : null;
}

/** Rapor yokken kasa bölümünün satırları (WhatsApp'ın kasa bölümünün biçimiyle): AsilPOS'un açılışı, hareketleri ve sayımı */
function dayEndKasaLines(m: DayEndMail, para: ParaBicimi): string[] {
  const z = m.z;
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil);
  const kasa = raporMetni(dil).kasa;
  const lines = [kasa.acilis(para.money(z.openingCash)), `+ ${kasa.nakitSatis(para.money(z.cash))}`];
  if (z.cashIn) lines.push(kasa.giren(para.money(z.cashIn)));
  if (z.cashOut) lines.push(kasa.cikan(para.money(z.cashOut), null));
  if (z.handedOver) lines.push(soz.teslimEdilen(para.money(z.handedOver)));
  // Önceki gün nakit iadesi (KP-17a): AsilPOS'un kasa alanlarında yok, olması gereken onu düşer
  const iade = iadeNakdi(m.iadeler);
  if (iade > 0) lines.push(`− ${iadeNakitEtiketi(dil)}: ${para.money(iade)}`);
  lines.push(kasa.olmasiGereken(para.money(expectedOf(m))));
  lines.push(kasa.sayilan(z.countedCash === null ? soz.sayimYok : para.money(z.countedCash)));
  lines.push(resultLine(z.countedCash === null ? null : z.cashDiff, para, dil));
  return lines;
}

/**
 * Rapor yokken kasa sonucunun satırı, WhatsApp'ın biçimiyle: "🔴 *120 ₺ EKSİK*", "✅ *Kasa tutuyor*"; sayım yoksa
 * "⚠️ *Sayım yok*". Konu gibi kuruşuyla (diffWord): 0,50 ₺ fark "tutuyor" yazılmaz (konu "0,50 ₺ eksik" derken gövde
 * çelişmesin)
 */
function resultLine(d: number | null, para: ParaBicimi, dil: Dil): string {
  const soz = gunSonuMetin(dil);
  if (d === null) return `⚠️ *${soz.sayimYokBaslik}*`;
  const word = diffWord(d, para, dil);
  if (word === soz.tutuyor) return `✅ *${raporMetni(dil).kasa.tutuyor}*`;
  return `${d < 0 ? "🔴" : "🟠"} *${word.toLocaleUpperCase(dil)}*`;
}

/**
 * WhatsApp düzenindeki bölümlerden sonraki ek bölümler (satırları; HTML ve düz metin aynı satırlardan): ödeme türlerinin
 * dökümü, ikram edilen, kıyas, laffogato.net, cihazlar ve fotoğraf, fotoğraf ↔ AsilPOS, fotoğrafta okunan, Faz 2
 * ayrıntısı. AsilPOS'un satış, ödeme ve kasa satırı WhatsApp bölümünde aynısıyla varsa yinelenmez; yoksa (rapor AsilPOS'tan
 * farklı yazıldı) kaybolmasın diye "AsilPOS'un gün sonu"nda, ödeme ve ödenmez kendi bölümünde kalır
 */
export function dayEndSections(m: DayEndMail, para: ParaBicimi): { title: string; rows: [string, string][] }[] {
  const z = m.z;
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil);
  // WhatsApp düzenindeki bölümün satırları aynı sözlerle aranır (raporMetni)
  const rm = raporMetni(dil);
  const alan = kasaRaporuMetin(dil).cashReport;
  const textSections = dayEndTextSections(m, para);
  const waIn = (key: CashTextSection["key"]) => (textSections.find((x) => x.key === key)?.lines ?? []).map(plainLine);
  const head = waIn("head");
  const zLines = waIn("z");
  const kasaLines = waIn("kasa");
  // Satırın WhatsApp bölümünde aynısı var mı (tutar ve ad birlikte)
  const inZ = (line: string) => zLines.includes(line);
  // Mobil para (Kenya) Diğer'in içinde gelir: kendi satırı, Diğer yalnız kalanı
  const mobil = gunMobili(m, para);
  const digerKalan = kurus(z.other - mobil);
  // Etiket, tutar ve satırın WhatsApp metnindeki adı (paymentLines)
  const pay: [string, string, string][] = [
    [alan.nakit, para.money(z.cash), alan.nakit],
    [alan.krediBankaKarti, para.money(z.card), alan.krediBankaKarti],
    ...(z.mealCard ? ([[alan.yemekKarti, para.money(z.mealCard), alan.yemekKarti]] as [string, string, string][]) : []),
    ...(z.online ? ([[soz.ek.onlineOdeme, para.money(z.online), alan.online]] as [string, string, string][]) : []),
    ...(mobil > 0 ? ([[mobilAdi(m.payments, dil), para.money(mobil), mobileMoneyLabel(dil)]] as [string, string, string][]) : []),
    ...(digerKalan ? ([[alan.diger, para.money(digerKalan), alan.diger]] as [string, string, string][]) : []),
  ];
  const payRest = pay.filter(([l, v, wa]) => !inZ(`• ${wa}: ${v}`) && !inZ(`• ${l}: ${v}`)).map(([l, v]): [string, string] => [l, v]);
  const detail: [string, string][] = m.payments
    .filter((p) => p.amount > 0)
    .map((p) => [`· ${p.name}${p.count ? ` (${p.count})` : ""}`, para.money(p.amount)]);
  const ikramValue = kurus(m.ikram.reduce((a, l) => a + l.menuValue, 0));
  const ikramQty = kurus(m.ikram.reduce((a, l) => a + l.qty, 0));
  const v = m.values;
  const cash = cashOf(m);
  const zMeta = [rm.z.no(String(z.zNo)), z.receipts ? rm.fis(z.receipts) : null].filter(Boolean).join(" · ");
  const sales: [string, string][] = [
    ...(!inZ(rm.z.toplamSatis(para.money(z.zTotal))) ? ([[soz.ek.toplamSatisZ, para.money(z.zTotal)]] as [string, string][]) : []),
    ...(!head.includes(zMeta) ? ([[soz.ek.zNoFis, soz.ek.zNoFisDegeri(z.zNo, z.receipts)]] as [string, string][]) : []),
    ...(z.discounts && !inZ(rm.z.indirim(para.money(z.discounts))) ? ([[soz.ek.indirim, para.money(z.discounts)]] as [string, string][]) : []),
  ];
  // Açılış AsilPOS'un; olması gereken, sayılan ve fark kayıtlı rapor varsa raporun (eski e-postanın "Kasa (nakit)"
  // bölümündeki gibi), yoksa AsilPOS'un
  const opening = para.money(z.openingCash);
  const expected = para.money(expectedOf(m));
  const counted = z.countedCash === null ? soz.sayimYok : para.money(v && typeof v.countedCash === "number" ? v.countedCash : z.countedCash);
  const diff = cash ? diffWord(cash.cashDiff, para, dil) : z.cashDiff === null ? soz.sayimYok : diffWord(z.cashDiff, para, dil);
  // Fark kasa bölümünde kuruşuyla yazılı mı: WhatsApp'ın satırı 1 ₺'nin altını "Kasa tutuyor" yazar, konu (diffWord)
  // "0,50 ₺ eksik" der; o zaman fark ayrıca yazılır (konu ile gövde çelişmesin, tutar kaybolmasın)
  const lower = (x: string) => x.toLocaleLowerCase(dil);
  const diffShown = kasaLines.some((l) => lower(l).includes(diff === soz.tutuyor ? soz.kasaTutuyor : lower(diff)));
  const cashRows: [string, string][] = [
    ...(!kasaLines.includes(rm.kasa.olmasiGereken(expected)) ? ([[soz.ek.olmasiGereken, expected]] as [string, string][]) : []),
    ...(!kasaLines.includes(rm.kasa.sayilan(counted)) ? ([[soz.ek.sayilan, counted]] as [string, string][]) : []),
    ...(!diffShown ? ([[soz.ek.kasaFarki, diff]] as [string, string][]) : []),
  ];
  const own: [string, string][] = [
    ...sales,
    ...(!kasaLines.includes(rm.kasa.acilis(opening)) ? ([[soz.ek.acilis, opening]] as [string, string][]) : []),
    // Rapor yokken kasa rakamları da AsilPOS'un
    ...(cash ? [] : cashRows),
  ];
  const reportCash = cash ? cashRows : [];
  const offLine = rm.z.odenmez(para.money(z.offRevenue));
  const ikram: [string, string][] = [
    ...(!inZ(offLine) ? ([[soz.ek.odenmez, para.money(z.offRevenue)]] as [string, string][]) : []),
    [soz.ek.ikramEdilen, m.ikram.length ? soz.ek.ikramDegeri(ikramQty, para.money(ikramValue)) : soz.ek.yok],
  ];
  const devices = m.bankPos !== undefined || m.okc !== undefined || m.photo ? deviceRows(m, para) : [];
  return [
    // Önceki gün iadeleri gönderildi ama okunamadı (KP-17a): fark iade kadar yanlış olabilir; AsilPOS'un olması gerekeni
    ...(m.iadelerOkunamadi ? [{ title: iadelerOkunamadiBasligi(dil), rows: iadelerOkunamadiRows(z.expectedCash, para, dil) }] : []),
    // Rapor AsilPOS'tan farklı yazıldıysa AsilPOS'un kendi satış, Z no ve açılış rakamı (WhatsApp bölümünde aynısı yok)
    ...(own.length ? [{ title: soz.ek.kendiRakamlari, rows: own }] : []),
    // Raporun kasa rakamı WhatsApp satırında görünmüyorsa (1 ₺'nin altındaki fark "Kasa tutuyor" yazılır): kuruşuyla
    ...(reportCash.length ? [{ title: soz.ek.raporKasasi, rows: reportCash }] : []),
    ...(payRest.length || detail.length ? [{ title: soz.ek.odemeler, rows: [...payRest, ...detail] }] : []),
    { title: soz.ek.ikramVeOdenmez, rows: ikram },
    {
      title: soz.ek.kiyas,
      rows: [
        [soz.ek.dun(longDateTR(m.yesterday.date, dil)), compareText(z.zTotal, m.yesterday.zTotal, para, dil)],
        [soz.ek.gecenHafta(longDateTR(m.lastWeek.date, dil)), compareText(z.zTotal, m.lastWeek.zTotal, para, dil)],
      ],
    },
    ...(m.online !== null ? [{ title: soz.ek.site, rows: [[soz.ek.onlineSiparis, para.money(m.online)]] as [string, string][] }] : []),
    // Gün sonu tam: Banka POS ve yazarkasa cihazlardan (AsilPOS), personelin fotoğrafı ve AsilPOS'la karşılaştırması
    ...(devices.length ? [{ title: soz.ek.cihazlar, rows: devices }] : []),
    // Fotoğraf ↔ AsilPOS satır satır (yalnız yönetici e-postası; sahibin isteği, 24 Kasım 2026: "farklı olunca belirsin")
    ...(m.photo?.check && (m.photo.check.rows.length || m.photo.check.state === "belirsiz") ? [{ title: soz.foto.baslik, rows: photoRows(m.photo.check, dil) }] : []),
    // Fotoğrafta okunan rakamlar (karşılaştırmadan bağımsız; sahibin isteği, 25 Kasım 2026)
    ...photoReadSections(m.photo?.reads, dil),
    // Faz 2: yazarkasadan geçmeyen, ödeme iptalleri, iptal edilen kalemler, yazarkasa Z no ve KDV (gönderim sırası yazılmaz).
    // Önceki gün iadelerinin özeti WhatsApp düzenindeki bölümde varsa yinelenmez; belgeleri kalır
    ...(m.detail?.sections.filter((x) => x.title !== asilposKasaMetin(dil).gunAyrinti.gonderim && !(x.title === iadeOzetBasligi(dil) && textSections.some((t) => t.key === "iade"))) ?? []),
  ];
}

/** "Fotoğrafta okunan" bölümleri: fotoğraf başına bir bölüm, birden çok fotoğrafta sırasıyla */
function photoReadSections(reads: readonly (readonly [string, string])[][] | undefined, dil: Dil): { title: string; rows: [string, string][] }[] {
  const soz = gunSonuMetin(dil).foto;
  const list = (reads ?? []).filter((r) => r.length);
  return list.map((rows, i) => ({ title: list.length > 1 ? soz.okunanSira(i + 1) : soz.okunan, rows: rows.map(([a, b]) => [a, b] as [string, string]) }));
}

/**
 * Fotoğraf ↔ AsilPOS satırları (gün sonu ve fotoğraf e-postası): okuyan (yapay zekâ / kod), "okunamadı — yönetici baksın"
 * durumu ve her satır "fotoğrafta X · AsilPOS'ta Y · aynı | FARK | okunamadı"
 */
export function photoRows(check: AsilposPhotoCheck, dil: Dil = "tr"): [string, string][] {
  const soz = gunSonuMetin(dil);
  const rows: [string, string][] = [[soz.foto.okuyan, photoSourceText(check, dil)]];
  if (check.state === "belirsiz") rows.push([soz.foto.durum, soz.foto.belirsiz]);
  for (const r of photoCheckIn(check, dil).rows) rows.push([r.label, soz.foto.satir(r.photo, r.asilpos, r.info ? soz.foto.bilgi : r.ok ? soz.ayni : r.unread ? soz.foto.okunamadi : soz.fark)]);
  return rows;
}

/** Z raporu e-postası bu süreden eski fotoğrafa gitmez (yükseltmeden önce eklenmiş eski günlere toplu e-posta yok) */
export const PHOTO_MAIL_FRESH_MS = 48 * 3600_000;

/**
 * Z raporu (gün sonu fotoğrafı) e-postası gerekir mi. Sahibin istekleri: 24 Kasım 2026 "farklı olunca belirsin"; 25 Kasım
 * 2026 "z raporu yükleyince mail gelmedi" ve "z tutsa da tutuyor diye yine rapor şeklinde gönderilsin". Fark ve "yönetici
 * baksın" her zaman; öteki durumlar (tutuyor, okunamadı, okunmadı) fotoğraf tazeyse (`fresh`: son 48 saatte eklendi,
 * photoMailFresh). Gün sonu e-postası fotoğrafı içerse de Z raporu ayrıca gider. Karşılaştırma yoksa e-posta yok
 */
export function photoMailNeeded(check: Pick<AsilposPhotoCheck, "state"> | null | undefined, o: { fresh?: boolean } = {}): boolean {
  if (!check) return false;
  return check.state === "fark" || check.state === "belirsiz" || o.fresh === true;
}

/** En yeni fotoğraf son 48 saatte mi eklendi (photoMailNeeded'in `fresh`'i) */
export function photoMailFresh(newestPhotoAt: Date | null, now: Date): boolean {
  if (!newestPhotoAt) return false;
  return now.getTime() - newestPhotoAt.getTime() <= PHOTO_MAIL_FRESH_MS;
}

/**
 * Karşılaştırmanın özeti (aynı içerik bir kez gider): durum, okuyan ve satırlar; karşılaştırmanın anı ve bilgi satırları
 * girmez (bilgi satırı eklenince gönderilmiş fark e-postası yeniden gitmez)
 */
export function photoCheckHash(check: AsilposPhotoCheck): string {
  // Fotoğraftan okunup raporun boş Z no'suna yazılan numara ("gönderilmedi; raporda 0011") yeni bilgi değildir: özet
  // değişmez (yoksa aynı fotoğraf için ikinci e-posta giderdi). İkinci fotoğraf da bildirilir: fotoğraf sayısı 1'den
  // büyükse özete girer (tek fotoğraflı eski özetler aynı kalır, yükseltmeden sonra yeniden gönderim yok)
  const asilposText = (r: AsilposPhotoCheck["rows"][number]) => (r.label === "Yazarkasa Z no" ? r.asilpos.replace(/; raporda .*$/, "") : r.asilpos);
  const rows = check.rows.filter((r) => !r.info).map((r) => [r.label, r.photo, asilposText(r), r.ok]);
  const text = JSON.stringify(check.photos > 1 ? [check.state, check.source ?? "ai", check.model ?? null, rows, check.photos] : [check.state, check.source ?? "ai", check.model ?? null, rows]);
  return fnv1a(text);
}

/**
 * 25 Kasım 2026'dan önceki özet formülü (Z no'nun "raporda" eki ve fotoğraf sayısı ayrımı yok): yükseltmeden önce gitmiş
 * fotoğraf e-postasının kaydı bu özetle durur; sendPhotoEmail ikisine de bakar (aynı e-posta ikinci kez gitmez)
 */
export function photoCheckHashLegacy(check: AsilposPhotoCheck): string {
  return fnv1a(JSON.stringify([check.state, check.source ?? "ai", check.model ?? null, check.rows.filter((r) => !r.info).map((r) => [r.label, r.photo, r.asilpos, r.ok])]));
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Fotoğraf e-postasının uyarı kutusunun tonu, karşılaştırmanın durumuna göre (sözleri gunSonuMetin foto.hal) */
const PHOTO_MAIL_TONE: Record<AsilposPhotoCheck["state"], Tone> = { uyumlu: "good", fark: "bad", okunamadi: "warn", okunmadi: "warn", belirsiz: "warn" };

/**
 * Fotoğraf e-postası (yalnız yöneticinin alıcıları): gün sonu e-postası gittikten sonra eklenen her gün sonu fotoğrafı
 * (photoMailNeeded). Üstte durum (aynı / FARKLI / okunamadı / yönetici baksın), altında karşılaştırma satır satır,
 * fotoğrafta okunan rakamlar (`reads`, okcReadRows) ve ekleyen; fotoğrafın kendisi e-postaya eklenir (sunucu,
 * sendPhotoEmail). Personele hiçbir zaman gitmez
 */
export function renderPhotoMail(m: {
  branchName: string;
  date: string;
  check: AsilposPhotoCheck;
  link: string;
  /** Fotoğrafta okunanlar (fotoğraf başına satırlar); yoksa bölüm yok */
  reads?: readonly (readonly [string, string])[][];
  /** Ekleyen(ler)in adı */
  by?: string | null;
  /** E-postaya eklenen fotoğraf sayısı */
  attachments?: number;
  /** Şubenin markası (src/lib/eposta-marka.ts); verilmezse L'Affogato */
  marka?: EpostaMarkasi;
  /** Alıcının dili; verilmezse Türkçe */
  dil?: Dil;
}): { subject: string; html: string; text: string } {
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil);
  const st = soz.foto.hal[m.check.state];
  const subject = `${dayEndSubjectHead(m.branchName, m.date, dil)} · ${st.subject}`;
  const rows = photoRows(m.check, dil);
  const headline = m.check.state === "belirsiz" ? soz.foto.fotografaBakin(photoUnsureText(m.check, dil)) : st.headline;
  const reads = (m.reads ?? []).filter((r) => r.length);
  const readSections = reads.map((r, i) => ({ title: reads.length > 1 ? soz.foto.okunanSira(i + 1) : soz.foto.okunan, rows: r }));
  const meta = [
    m.by ? soz.foto.ekleyen(m.by) : null,
    m.attachments ? soz.foto.ekte(m.attachments) : null,
  ].filter((x): x is string => Boolean(x));
  const html = emailShell({
    subject,
    preheader: headline,
    brandSubHtml: soz.foto.ustSatir(esc(m.branchName)),
    dateLabel: `${longDateTR(m.date, dil)} ${m.date.slice(0, 4)}`,
    cardHtml: `${heading(soz.foto.zRaporu, { eyebrow: soz.foto.gunSonuFotografi })}
${callout(PHOTO_MAIL_TONE[m.check.state], [headline, ...meta], { top: 18 })}
${section(soz.foto.baslik, rows.map((x) => mailRow(x, dil)), { top: 28 })}
${readSections.map((x) => section(x.title, x.rows.map(([l, v]) => mailRow([l, v], dil)), { top: 28 })).join("\n")}
${button(m.link, soz.paneldeAc)}`,
    footer: soz.altNot,
    marka: m.marka,
    dil,
  });
  const text = [
    subject,
    "",
    headline,
    ...meta,
    "",
    soz.foto.baslik,
    ...rows.map(([l, v]) => `${l}: ${v}`),
    ...readSections.flatMap((x) => ["", x.title, ...x.rows.map(([l, v]) => `${l}: ${v}`)]),
    "",
    `${soz.paneldeAc}: ${m.link}`,
  ].join("\n");
  return { subject, html, text };
}

/** "Banka POS: 995 ₺ (000278 240 ₺ + 000279 755 ₺)", ya da "boş · <tam neden>"; yazarkasanın kaynağı; fotoğraf */
function deviceRows(m: DayEndMail, para: ParaBicimi): [string, string][] {
  const rows: [string, string][] = [];
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil).cihaz;
  // Türkiye'nin cihazı olmayan şubede (P12) yalnız gelen cihaz ve istenen ya da eklenen fotoğraf
  const turkiye = m.turkiyeCihazi !== false;
  const bank = bankPosAuto(m.bankPos, m.okc?.provider, dil);
  if (turkiye || m.bankPos) {
    if (bank.value === null) rows.push([soz.bankaPos, soz.bos(bank.gap)]);
    else {
      const batches = m.bankPos?.batches?.length ? m.bankPos.batches : null;
      const parts = batches ? batches.map((b) => `${b.batchNo ?? "batch"} ${para.money(b.total)}`).join(" + ") : m.bankPos?.batchNo ? `batch ${m.bankPos.batchNo}` : null;
      rows.push([soz.bankaPos, `${para.money(bank.value)}${parts ? ` (${parts})` : ""}`]);
    }
  }
  if (turkiye || m.okc) rows.push([soz.yazarkasa, m.okc ? soz.belgeler(m.okc.docs, para.money(m.okc.total)) : soz.belgeYok]);
  if (m.photo && (turkiye || !m.photo.need.istenmez || m.photo.attached > 0)) rows.push([soz.fotograf, photoCheckText(m.photo.check, m.photo.need, m.photo.attached, dil)]);
  return rows;
}

function diffWord(d: number, para: ParaBicimi, dil: Dil): string {
  const soz = gunSonuMetin(dil);
  if (Math.abs(d) < 0.005) return soz.tutuyor;
  return `${para.money(Math.abs(d))} ${d < 0 ? soz.eksik : soz.fazla}`;
}

function cashFieldsOf(v: AutoValues) {
  const n = (f: AutoField) => (typeof v[f] === "number" ? (v[f] as number) : 0);
  return {
    zTotal: n("zTotal"),
    cash: n("cash"),
    card: n("card"),
    mealCard: n("mealCard"),
    online: n("online"),
    other: n("other"),
    offRevenue: typeof v.offRevenue === "number" ? v.offRevenue : null,
    openingCash: n("openingCash"),
    cashIn: n("cashIn"),
    cashOut: n("cashOut"),
    countedCash: n("countedCash"),
    handedOver: n("handedOver"),
    bankPos: null,
    okcCard: null,
  };
}

/** Üst satırlar: düzeltme notu, raporun durumu, eksikler */
export function dayEndNotes(m: DayEndMail): string[] {
  const out: string[] = [];
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil);
  // Faz 2: AsilPOS düzeltmenin türünü ve nedenini yollar (yeniden açılış, sonradan sayım); etiketi cümlede yinelenmez
  const etiket = asilposKasaMetin(dil).gunAyrinti.duzeltme("");
  const correction = m.detail?.correction ?? null;
  const why = correction?.startsWith(etiket) ? correction.slice(etiket.length) : correction;
  if (m.recount) out.push(soz.not.sayildi);
  else if (m.corrected) out.push(soz.not.duzeltildi(why));
  out.push(soz.rapor[m.report]);
  const missing = m.report === "human" ? [] : m.missing.map((f) => missingLabelOf(f, m.okc, dil));
  if (missing.length) out.push(soz.not.eksik(missing.join(", ")));
  return out;
}

/**
 * E-postadaki satır (email-kit): "· ödeme türü" satırları küçük ve içeride; "FARK" ve "eksik" kırmızı, "fazla" turuncu,
 * "tutuyor" yeşil (renk tek başına anlam taşımaz: kelime yanında)
 */
function mailRow([label, value]: [string, string], dil: Dil): Row | string {
  if (label.startsWith("· ")) return textRowHtml(null, `${label.slice(2)}: ${value}`, false, { muted: true, indent: true });
  const soz = gunSonuMetin(dil);
  const tone: Tone | null = value.includes(soz.fark) || value.endsWith(` ${soz.eksik}`) ? "bad" : value.endsWith(` ${soz.fazla}`) ? "warn" : value === soz.tutuyor ? "good" : null;
  // Uzun açıklamalı değer (fotoğraf, yazarkasa) sağa sıkışmaz: etiketin altında satır olur
  if (value.length > 34) return textRowHtml(label, value);
  return { label, value, tone };
}

/**
 * Gün sonu e-postası: konu, HTML ve düz metin. Maliyet ve kâr yok (alıcılar yönetici ya da hesabı olmayan adres). Gövde
 * WhatsApp gün sonu metninin düzeninde ve sırasında (sahibin isteği, 5 Aralık 2026; dayEndTextSections), sonra
 * WhatsApp'ta olmayanlar: raporun durumu (düzeltme, eksikler), ek bölümler (dayEndSections), Pavo karşılaştırması,
 * "Panelde aç"
 */
export function renderDayEnd(m: DayEndMail): { subject: string; html: string; text: string } {
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil);
  const para = paraDilde(m.para, dil);
  const subject = `${dayEndSubject(m.branchName, m.date, { result: dayEndCashResult(m, para, dil), corrected: m.corrected, recount: m.recount }, dil)}${m.bankPos && pavoState(m.bankPos) === "fark" ? soz.pavoFark : ""}${m.photo?.check?.state === "fark" ? soz.fotoFarkli : ""}`;
  const textSections = dayEndTextSections(m, para);
  const sections = dayEndSections(m, para);
  const notes = dayEndNotes(m);
  const result = dayEndCashResult(m, para, dil);
  const html = emailShell({
    subject,
    preheader: `${soz.onIzleme(para.money(m.z.zTotal), result)}${m.corrected ? soz.duzeltildi : ""}`,
    brandSubHtml: soz.ustSatir(esc(m.branchName)),
    dateLabel: `${longDateTR(m.date, dil)} ${m.date.slice(0, 4)}`,
    cardHtml: `${cashSectionsHtml(textSections, dil)}
${callout(m.corrected || m.recount ? "warn" : "neutral", notes, { top: 28 })}
${sections.map((x) => section(x.title, x.rows.map((r) => mailRow(r, dil)), { top: 32 })).join("\n")}${m.bankPos ? `\n${pavoSectionHtml(m.bankPos, para, { dil })}` : ""}
${button(m.link, soz.paneldeAc)}`,
    footer: soz.altNot,
    marka: m.marka,
    dil,
  });
  const text = [
    cashSectionsText(textSections),
    "",
    ...notes,
    ...sections.flatMap((s) => ["", s.title, ...s.rows.map(([l, v]) => `${l}: ${v}`)]),
    ...(m.bankPos ? ["", ...pavoSectionText(m.bankPos, para, dil)] : []),
    "",
    `${soz.paneldeAc}: ${m.link}`,
  ].join("\n");
  return { subject, html, text };
}

/** Çalışanların sayımsız gün uyarısı (e-posta, Bugün ve zil aynı cümle): ne oldu, ne yapılacak */
export const STAFF_NO_COUNT_TEXT = bugunOrtakMetin.tr.sayimsizGun.personel;
/** Yöneticinin aynı durumu (Bugün ve zil): rapor neden yok, ne zaman gelir */
export const ASILPOS_NO_COUNT_ADMIN_TEXT = bugunOrtakMetin.tr.sayimsizGun.yonetici;

/**
 * Çalışanların kısa e-postası (saf): sayım varsa "Marina · gün sonu alındı" (Z no, fiş sayısı; `amounts` açıksa ciro ve
 * ödeme türleri), sayım yoksa "Marina · kasa sayılmadı" uyarısı ve ne yapılacağı (teşekkür yok: iş bitmedi). Kasa farkı,
 * maliyet ve karaoke ödemesi hiç girmez. `marka`: şubenin markası (src/lib/eposta-marka.ts; mağazada L'Affogato yok)
 */
export function renderStaffDayEnd(m: { branchName: string; date: string; kind: "alindi" | "sayim-yok"; z: Pick<PosDayZ, "zNo" | "receipts" | "zTotal" | "cash" | "card" | "mealCard" | "other">; amounts: boolean; marka?: EpostaMarkasi; dil?: Dil }, para: ParaBicimi): {
  subject: string;
  html: string;
  text: string;
} {
  const dil = m.dil ?? "tr";
  const soz = gunSonuMetin(dil).calisan;
  const day = longDateTR(m.date, dil);
  if (m.kind === "sayim-yok") {
    const uyari = bugunOrtakMetin(dil).sayimsizGun.personel;
    const subject = soz.sayilmadiKonu(m.branchName, day);
    const text = [soz.sayilmadiMetin(m.branchName, day), "", uyari].join("\n");
    const html = emailShell({
      subject,
      preheader: soz.sayilmadiOn,
      brandSubHtml: soz.ustSatir(esc(m.branchName)),
      dateLabel: day,
      cardHtml: `${heading(soz.sayilmadiBaslik(m.branchName), { eyebrow: day })}
${callout("warn", [uyari], { top: 18 })}`,
      footer: soz.altNot,
      marka: m.marka,
      dil,
    });
    return { subject, html, text };
  }
  const z = m.z;
  // Düz boşluklu, şubenin kesiriyle (Türk lirası "1.234,50 ₺", şilin "5.260 KES"); para birimi bilinmiyorsa "—"
  const tlText = (v: number) => (para.bilinen ? `${v.toLocaleString(dilYereli(dil), { minimumFractionDigits: para.kesir, maximumFractionDigits: para.kesir })} ${para.simge}` : para.money(v));
  const rows: [string, string][] = [[soz.zNo, String(z.zNo)], [soz.fisSayisi, String(z.receipts)]];
  if (m.amounts) {
    rows.push([soz.toplamSatis, tlText(z.zTotal)], [soz.nakit, tlText(z.cash)], [soz.kart, tlText(z.card)]);
    if (z.mealCard) rows.push([soz.yemekKarti, tlText(z.mealCard)]);
    if (z.other) rows.push([soz.diger, tlText(z.other)]);
  }
  const subject = soz.alindiKonu(m.branchName, day);
  const text = [soz.alindiMetin(m.branchName, day), "", ...rows.map(([k, v]) => `${k}: ${v}`), "", soz.tesekkurler].join("\n");
  const html = emailShell({
    subject,
    preheader: soz.alindiOn(z.zNo, z.receipts),
    brandSubHtml: soz.ustSatir(esc(m.branchName)),
    dateLabel: day,
    cardHtml: `${heading(soz.alindiBaslik(m.branchName), { eyebrow: day })}
${section(soz.gunSonu, rows.map(([label, value]) => ({ label, value })), { top: 24 })}
${paragraph(soz.tesekkurler, { top: 24 })}`,
    footer: soz.altNot,
    marka: m.marka,
    dil,
  });
  return { subject, html, text };
}

/** Kıyas günleri: dün ve geçen haftanın aynı günü */
export function compareDays(date: string): { yesterday: string; lastWeek: string } {
  return { yesterday: addDays(date, -1), lastWeek: addDays(date, -7) };
}
