/**
 * Kasa raporu fotoğrafının okunması: ModPOS Z raporu ve banka POS gün sonu fişi (saf; tests/fotograf-okuma.test.ts).
 * Model rakamları yazıldığı gibi aktarır; toplamlar, denetimler ve forma eşleme burada. Belge beklenen tür değilse
 * hiçbir alan dolmaz (Z bölümüne POS fişi okutulunca kart alt toplamları "kart" ödemesi gibi gelirdi). Yazarkasanın
 * (banka POS) mali Z'si iki bölümde de alan doldurmaz: ModPOS bölümünde mali rakamlar ModPOS alanlarına ve Z no'su
 * ModPOS'un Z no sırasına karışırdı; Banka POS bölümünde toplamı Banka POS'a yazılırdı (kartın satırı değil). Kendi
 * bölümü dalga 13 PR-b'de gelir (docs/planlar/okc-z.md); o zamana kadar Banka POS bölümü K.KARTI satırını elle
 * yazdırır. Okuma formu yalnız boş alanlarda doldurur (İndirim dahil); personelin yazdığı değer üzerine yazılmaz.
 * Kayıttan sonra kaydedilen değerlerle okunan değerler karşılaştırılır ("Fotoğraftan farklı"). Ayrıntı: docs/FOTOGRAF.md.
 */

import { dayRevenue, REVENUE_TOLERANCE } from "@/lib/cash-revenue";
import type { ParaBicimi } from "@/lib/format";
import { OKC_PREFILL_ENABLED, type OkcField, type OkcVatLine, okcFieldLabels, okcSuggestText } from "@/lib/okc-z";
import { longDateTR } from "@/lib/reminders";

import { businessDayOf, clean, IMAGE_ISSUES, lowest, printedAmount, round2, type Confidence, docNames, issueText, unreadableText } from "./common";
import type { AmountRaw, IssueRaw, KasaPos, KasaZ } from "./schemas";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { fotoMetin } from "./foto-metin";

export type { Confidence } from "./common";

/**
 * ModPOS alanları, banka gün sonu (`bankPos`) ve yazarkasanın (banka POS) mali Z alanları (`okc*`, dalga 13 PR-b,
 * src/lib/okc-z.ts). Yazarkasa anahtarları ModPOS'unkilerden ayrıdır: iki sayaç birbiriyle karşılaştırılmaz.
 */
export type ReadField = "zTotal" | "cash" | "card" | "mealCard" | "online" | "other" | "discounts" | "offRevenue" | "zNo" | "receipts" | "bankPos" | OkcField;
/**
 * Kasa fotoğrafının türü: `kasa-okc` yazarkasanın mali Z'si (src/lib/photo-read/okc.ts); `kasa-pos` yalnız eski
 * fotoğraflar, eski okumalar ve geçişteki eski sayfalar için kalır (plan D2, §6.3, §6.6)
 */
export type CashPhotoKind = "kasa-z" | "kasa-pos" | "kasa-okc";
/** Okumanın türü (fotoğrafın türüyle aynı) */
export type CashReadKind = CashPhotoKind;

/** Tutar alanları (ötekiler Z no'lar ve fiş sayıları) */
export const MONEY_FIELDS: readonly ReadField[] = [
  "zTotal",
  "cash",
  "card",
  "mealCard",
  "online",
  "other",
  "discounts",
  "offRevenue",
  "bankPos",
  "okcTotal",
  "okcVatTotal",
  "okcCash",
  "okcCard",
  "okcMealCard",
  "okcOther",
  "okcT1",
  "okcV1",
  "okcT10",
  "okcV10",
  "okcT20",
  "okcV20",
];

/** Z no gibi metin olarak karşılaştırılan ve fiş sayısı gibi tam sayı olan alanlar */
const ZNO_FIELDS: readonly PrefillField[] = ["zNo", "okcZNo"];
const COUNT_FIELDS: readonly PrefillField[] = ["receipts", "okcReceipts"];

/** Alanların adı (uyarı ve "fotoğraftan farklı" metinlerinde; kasa formundaki etiketlerle aynı sözcükler) */
export const fieldLabels = (dil: Dil = "tr"): Record<ReadField, string> => {
  const m = fotoMetin(dil);
  return {
    zTotal: m.kasa.toplamSatis,
    cash: m.kasa.nakit,
    card: m.kasa.kart,
    mealCard: m.kasa.yemekKarti,
    online: "Online",
    other: m.kasa.diger,
    discounts: m.kasa.indirim,
    offRevenue: m.kasa.odenmezIkram,
    zNo: "Z no",
    receipts: m.kasa.fisSayisi,
    // Yazarkasa bölümü olmayan (eski) raporda "Banka POS" (photoDiffs; okcTextBlock'un eski bloğuyla aynı ad)
    bankPos: m.kasa.bankaGunSonu,
    ...okcFieldLabels(dil),
  };
};
export const FIELD_LABELS = fieldLabels();

export interface ReadValue {
  value: number | string;
  confidence: Confidence;
  /**
   * Yazarkasa okumasında kimliklerin sonucu (src/lib/okc-z.ts): "confirmed" iki ayrı basılı rakam birbirini tutuyor
   * (orta güvende de mavi dolar), "failed" bir kimlik tutmadı (forma yazılmaz, öneri olur). Yoksa denetlenemedi
   */
  status?: "confirmed" | "failed";
  /** "failed" alanın tek, sade nedeni (personel metni) */
  reason?: string;
}

export interface ReadCheck {
  /** Turuncu olacak alanlar (boşsa yalnız kutuda görünür) */
  fields: ReadField[];
  level: "warn" | "info";
  text: string;
  /** Okumanın bütününe dair (fiş başka bir günün, fotoğrafta birden çok fiş): kayıttaki farklar alarm sayılmaz */
  whole?: boolean;
  /** Yalnız yöneticiye (yazarkasa okumasının ayrıntılı metinleri; personelin yanıtından çıkar, plan D17) */
  admin?: true;
}

/** Yazarkasa okumasının yalnız yöneticiye ve sunucuya giden kısmı (personelin yanıtından çıkar, plan D17) */
export interface OkcAdminInfo {
  documentZNo: string | null;
  cumTotal: number | null;
  cumVat: number | null;
  /** Yazarkasa toplamı dışındaki tahsilatlar (faturalı satış, bilgi fişi…) */
  outside: number | null;
  voids: number | null;
}

export interface CashReading {
  kind: CashReadKind;
  ok: boolean;
  /** Okunamadı ya da yanlış belge: kırmızı satır, hiçbir alan dolmaz */
  error: string | null;
  /**
   * `error` bir hata değil yönerge: belge tanındı ama bu bölümün alanını doldurmaz, personel rakamı fişten yazar (Banka
   * POS bölümünde yazarkasanın Z'si: hangi satır). Turuncu; "Yeniden dene" ve öteki bölüm düğmesi yok
   */
  advice?: boolean;
  /** Yanlış bölüme okutulan fiş: aynı fotoğraf öteki bölüme okutulabilir */
  switchTo: CashPhotoKind | null;
  /** Fişteki iş günü (05:00'ten önce basılan bir önceki gün) */
  printedDay: string | null;
  values: Partial<Record<ReadField, ReadValue>>;
  /** Fişte olması gerekirken okunamayanlar: personel fişten yazar */
  missing: ReadField[];
  checks: ReadCheck[];
  /** Yazarkasa okumasında okunan KDV dökümü (sıfır gruplar yok, orana göre sıralı) */
  okcVat?: OkcVatLine[];
  /** Yazarkasa okumasında yalnız yöneticiye ve sunucuya (kümülatif, toplam dışı tahsilat) */
  okcAdmin?: OkcAdminInfo;
  /**
   * Yazarkasa okumasında toplam dışı tahsilat görüldü (tutarı yalnız `okcAdmin`de). Personelin yanıtında da kalır:
   * formun canlı denetimi ödemelerin günlük toplamdan fazlasını tutmadı saymaz (okc-z.ts K4)
   */
  extraTakings?: true;
}

/** Kasa bölümünün alanları: fotoğrafta yok, yalnız AsilPOS'un gün sonu doldurur */
export type TillField = "openingCash" | "cashIn" | "cashOut" | "countedCash" | "handedOver";
/**
 * Ön doldurmanın yazabildiği alanlar: Z alanları (fotoğraf, AsilPOS), kasa alanları (AsilPOS) ve mobil para (yalnız mobil
 * paralı şubede AsilPOS'un ödemelerinden; src/lib/asilpos/prefill.ts asilposPrefill)
 */
export type PrefillField = ReadField | TillField | "mobileMoney";

/**
 * Formun çizdiği ön doldurma alanları: mobil para alanı yalnız mobil paralı şubenin formunda çizilir (Kasa raporu formu;
 * geç rapor ve "Düzeltip onayla" çizmez). Çizilmeyen alan ön doldurmaya, AsilPOS'tan farka ve bandın sayımına girmez:
 * bant görünmeyen bir alanı "dolduruldu" ya da "farklı" saymasın
 */
export function cizilenAlanlar<F extends string>(alanlar: readonly F[], mobilPara: boolean): F[] {
  return mobilPara ? [...alanlar] : alanlar.filter((f) => f !== "mobileMoney");
}

/**
 * Forma uygulanan ön doldurma: fotoğraf okuması ya da AsilPOS'un gün sonu (`asilpos`, docs/ASILPOS.md; ModPOS'un günlük
 * dökümü hiç gelmedi, yerini AsilPOS aldı). Okuma da bu biçimdedir (değerler, denetimler, eksikler); form ikisini aynı
 * kuralla uygular (prefillPlan): yalnız boş alanlar dolar, yazılmış ve farklı olanın altında öneri çıkar.
 */
export interface CashPrefill {
  source: "photo" | "modpos" | "asilpos";
  values: Partial<Record<PrefillField, ReadValue>>;
  checks: ReadCheck[];
  /** Kaynakta olması gerekirken olmayanlar (formda boşsa turuncu) */
  missing?: PrefillField[];
}

const PAYMENT_FIELD = { cash: "cash", card: "card", meal_card: "mealCard", online: "online", other: "other" } as const;
const PAYMENT_FIELDS: readonly ReadField[] = ["cash", "card", "mealCard", "online", "other"];

export const failed = (kind: CashReadKind, error: string, switchTo: CashPhotoKind | null = null): CashReading => ({
  kind,
  ok: false,
  error,
  switchTo,
  printedDay: null,
  values: {},
  missing: [],
  checks: [],
});

/** "Bu bir alışveriş fişi gibi görünüyor." (tanınmayan belge: "Bu başka bir belge gibi görünüyor.") */
export function looksLike(documentType: string, dil: Dil = "tr"): string {
  const m = fotoMetin(dil);
  const name = documentType === "other" ? undefined : docNames(dil)[documentType];
  return name ? m.kasa.buBirGibiGorunuyor(name) : m.kasa.buGibiGorunuyor(docNames(dil).other);
}

/** Banka POS bölümüne okutulan yazarkasa Z'sinin yönergesi: Banka POS'a Z'nin kart satırı yazılır */
export const fiscalZCardText = (dil: Dil = "tr") => fotoMetin(dil).kasa.buYazarkasaninZRaporu;
export const FISCAL_Z_CARD_TEXT = fiscalZCardText();

/**
 * Yanlış belgenin metni: ModPOS bölümüne yazarkasanın Z'si ya da POS fişi Banka POS bölümüne, Banka POS bölümüne
 * ModPOS'un Z'si ModPOS bölümüne okutulabilir. Banka POS bölümüne okutulan yazarkasa Z'si yalnız yönergedir (alan yok)
 */
function wrongDocument(expected: CashPhotoKind, documentType: string, dil: Dil = "tr"): CashReading {
  const m = fotoMetin(dil);
  if (expected === "kasa-z") {
    // Öteki bölüm yazarkasanın (banka POS) Z bölümüdür: banka gün sonu fişi de orada yedek alanı doldurur (okc-z.md §3.3).
    // Düğme "kasa-pos" der: dağıtımdan önce açılmış sayfa onu tanır ve D2'nin eski yolundan okutur; yeni form onu
    // "kasa-okc"ye çevirir (cash-form.tsx onSwitch). `kasa-pos`un kaldırıldığı PR'da "kasa-okc" olur
    if (documentType === "fiscal_z_report") return failed("kasa-z", m.kasa.buYazarkasaninBankaPos, "kasa-pos");
    return documentType === "bank_pos_end_of_day"
      ? failed("kasa-z", m.kasa.buBirBankaGun, "kasa-pos")
      : failed("kasa-z", m.kasa.eskiKasaZRaporunun(looksLike(documentType, dil)));
  }
  if (documentType === "fiscal_z_report") return { ...failed("kasa-pos", fiscalZCardText(dil)), advice: true };
  return documentType === "z_report"
    ? failed("kasa-pos", m.kasa.buEskiKasaninZ, "kasa-z")
    : failed("kasa-pos", m.kasa.bankaPosGunSonu(looksLike(documentType, dil)));
}

/** Tutar okunurken fişteki metinle modelin sayısı tutmadıysa uyarı */
export function mismatchCheck(field: ReadField, a: AmountRaw, dil: Dil = "tr"): ReadCheck {
  const m = fotoMetin(dil);
  return { fields: [field], level: "warn", text: m.kasa.okumaTutarsizFisteFisle(clean(a.text, 30) ?? "") };
}

/**
 * Fotoğrafın sorunları: görüntü sorunları güveni "high" olmayan alanları turuncu yapar. Birden çok fiş okumanın
 * bütününü şüpheli yapar (rakam öteki fişten okunmuş olabilir)
 */
export function issueChecks(issues: IssueRaw[], values: Partial<Record<ReadField, ReadValue>>, skip: IssueRaw[] = [], dil: Dil = "tr"): ReadCheck[] {
  const unsure = (Object.keys(values) as ReadField[]).filter((f) => values[f]!.confidence !== "high");
  const out: ReadCheck[] = [];
  for (const issue of [...new Set(issues)]) {
    if (issue === "not_a_document" || skip.includes(issue)) continue;
    const check: ReadCheck = { fields: IMAGE_ISSUES.includes(issue) ? unsure : [], level: "warn", text: issueText(dil)[issue] };
    if (issue === "multiple_documents") check.whole = true;
    out.push(check);
  }
  return out;
}

/** Fişteki gün raporun günü değilse uyarı (okumanın bütünü başka bir günün olabilir). `question`: "Z raporu mu" */
export function dayCheck(printedDay: string | null, day: string, question: string, dil: Dil = "tr"): ReadCheck | null {
  const m = fotoMetin(dil);
  if (!printedDay || printedDay === day) return null;
  return { fields: [], level: "warn", text: m.kasa.fistekiTarihBuRapor(longDateTR(printedDay, dil), longDateTR(day, dil), question), whole: true };
}

/** Sıra: önce uyarılar, sonra bilgiler (ekranda en çok dördü) */
export const ordered = (checks: (ReadCheck | null)[]) => {
  const list = checks.filter((c): c is ReadCheck => c !== null);
  return [...list.filter((c) => c.level === "warn"), ...list.filter((c) => c.level === "info")];
};

/** Z raporu okuması → forma gidecek değerler ve denetimler */
export function normalizeZ(raw: KasaZ, ctx: { day: string; prevZNo: string | null }, para: ParaBicimi, dil: Dil = "tr"): CashReading {
  const m = fotoMetin(dil);
  if (raw.documentType !== "z_report") return wrongDocument("kasa-z", raw.documentType, dil);
  if (!raw.readable || raw.issues.includes("not_a_document")) return failed("kasa-z", unreadableText(dil));
  const values: Partial<Record<ReadField, ReadValue>> = {};
  const checks: (ReadCheck | null)[] = [];
  const imageTrouble = raw.issues.some((i) => IMAGE_ISSUES.includes(i));

  const total = printedAmount(raw.total);
  if (total.value !== null) values.zTotal = { value: total.value, confidence: total.confidence };
  if (total.mismatch) checks.push(mismatchCheck("zTotal", raw.total, dil));

  // Ödeme satırları türlerine göre toplanır; alanın güveni satırlarının en düşüğü. Hiçbir satırı okunamayan alan
  // doldurulmaz, "okunamadı" olur
  const sums = new Map<ReadField, { value: number; confidence: Confidence; read: boolean }>();
  const add = (field: ReadField, value: number | null, confidence: Confidence) => {
    const prev = sums.get(field);
    sums.set(field, {
      value: round2((prev?.value ?? 0) + (value ?? 0)),
      confidence: lowest(prev?.confidence ?? "high", value === null ? "low" : confidence),
      read: Boolean(prev?.read) || value !== null,
    });
  };
  const comps: { label: string; value: number | null; confidence: Confidence }[] = [];
  for (const line of raw.paymentLines) {
    const a = printedAmount(line.amount);
    const label = clean(line.label, 40) ?? "?";
    if (line.kind === "comp") {
      // Eksi basılmış ikram satırı da tutarıyla (KP-10)
      comps.push({ label, value: a.value === null ? null : Math.abs(a.value), confidence: a.confidence });
      checks.push({ fields: [], level: "info", text: m.kasa.odenmezIkramOlarakAlindi(label) });
      continue;
    }
    const field: ReadField = line.kind === "unknown" ? "other" : PAYMENT_FIELD[line.kind];
    add(field, a.value, a.confidence);
    if (a.mismatch) checks.push(mismatchCheck(field, line.amount, dil));
    if (line.kind === "unknown") {
      checks.push({ fields: ["other"], level: "warn", text: m.kasa.taninmayanOdemeSatiriDiger(label, a.value === null ? m.kasa.okunamadi : para.money(a.value)) });
    }
  }
  // Ödeme bölümü okunduysa satırı olmayan nakit ve kart 0'dır (ModPOS 0,00 satırlarını da basar; eksikse turuncu)
  if (raw.paymentLines.length) {
    for (const f of ["cash", "card"] as const) if (!sums.has(f)) sums.set(f, { value: 0, confidence: "medium", read: true });
  }
  const unreadLines: ReadField[] = [];
  for (const [field, s] of sums) {
    if (s.read) values[field] = { value: s.value, confidence: s.confidence };
    else unreadLines.push(field);
  }

  // İndirim, ödenmez ve iade toplamı bazı Z'lerde eksi basılır ("-250,00"): tutarıyla alınır (KP-10; form bu alanlarda
  // eksiyi kabul etmez, iade bilgisi de atlanmasın)
  const abs = (a: ReturnType<typeof printedAmount>) => (a.value === null ? a : { ...a, value: Math.abs(a.value) });
  if (raw.discounts.text !== null) {
    const d = abs(printedAmount(raw.discounts));
    if (d.value !== null) values.discounts = { value: d.value, confidence: d.confidence };
    if (d.mismatch) checks.push(mismatchCheck("discounts", raw.discounts, dil));
    if (d.value !== null && total.value !== null && d.value >= total.value && d.value > 0) {
      checks.push({ fields: ["discounts"], level: "warn", text: m.kasa.indirimZToplamindanBuyuk });
    }
  }
  // Ödenmez / ikram: basılmış toplamı, yoksa ödeme bölümündeki ikram satırları
  if (raw.comps.text !== null) {
    const c = abs(printedAmount(raw.comps));
    if (c.value !== null) values.offRevenue = { value: c.value, confidence: c.confidence };
    if (c.mismatch) checks.push(mismatchCheck("offRevenue", raw.comps, dil));
  } else if (comps.length) {
    values.offRevenue = {
      value: round2(comps.reduce((a, c) => a + (c.value ?? 0), 0)),
      confidence: comps.reduce<Confidence>((a, c) => lowest(a, c.value === null ? "low" : c.confidence), "high"),
    };
  }
  if (raw.refunds.text !== null) {
    const r = abs(printedAmount(raw.refunds));
    if (r.value !== null && r.value !== 0) checks.push({ fields: [], level: "info", text: m.kasa.zRaporundaIadeVar(para.money(r.value)) });
  }

  // Z no ve fiş sayısının güveni yok: görüntü sorunu varsa turuncu
  const plainConfidence: Confidence = imageTrouble ? "medium" : "high";
  const zNo = clean(raw.zNo, 30);
  if (zNo) values.zNo = { value: zNo, confidence: plainConfidence };
  if (raw.receiptCount !== null && raw.receiptCount >= 0 && raw.receiptCount <= 100_000) values.receipts = { value: raw.receiptCount, confidence: plainConfidence };

  // Ödeme türlerinin toplamı Z toplamını ya da Z toplamı − ödenmez'i tutmalı: formun ve kayıtlı raporun kuralı
  // (src/lib/cash-revenue.ts dayRevenue; KP-08). İkramlı günde Z toplamı ödenmezi içerir, ödemeler ondan azdır; yalnız
  // ikisini de tutmayınca uyarılır (okunan alanlar turuncu olur)
  const paid = PAYMENT_FIELDS.filter((f) => values[f]);
  if (values.zTotal && paid.length) {
    const sum = round2(paid.reduce((a, f) => a + Number(values[f]!.value), 0));
    const day = dayRevenue({ zTotal: Number(values.zTotal.value), offRevenue: values.offRevenue ? Number(values.offRevenue.value) : null, payments: sum });
    const diff = round2(sum - day.revenue);
    if (Math.abs(diff) >= REVENUE_TOLERANCE) {
      checks.push({
        fields: ["zTotal", ...paid],
        level: "warn",
        text: m.kasa.odemeTurlerininToplamiZ(para.money(sum), para.money(Math.abs(diff)), diff > 0 ? m.kasa.fazla : m.kasa.az),
      });
    }
  }

  const printedDay = businessDayOf(raw.date, raw.time);
  checks.push(dayCheck(printedDay, ctx.day, m.kasa.zRaporuMu, dil));
  // Z no sırayla artar: arada atlanan ya da eski bir Z raporu
  const cur = zNo && /^\d+$/.test(zNo) ? Number(zNo) : null;
  const prev = ctx.prevZNo && /^\d+$/.test(ctx.prevZNo.trim()) ? Number(ctx.prevZNo.trim()) : null;
  if (cur !== null && prev !== null) {
    if (cur > prev + 1) checks.push({ fields: [], level: "info", text: m.kasa.oncekiRaporunZNo(ctx.prevZNo!.trim(), zNo ?? "", cur - prev - 1) });
    else if (cur <= prev) checks.push({ fields: ["zNo"], level: "warn", text: m.kasa.zNoOncekiRaporunkinden(zNo ?? "", ctx.prevZNo!.trim()) });
  }
  checks.push(...issueChecks(raw.issues, values, undefined, dil));

  const missing: ReadField[] = [];
  if (!values.zTotal) missing.push("zTotal");
  if (!raw.paymentLines.length) missing.push("cash", "card");
  missing.push(...unreadLines.filter((f) => !missing.includes(f)));
  return { kind: "kasa-z", ok: true, error: null, switchTo: null, printedDay, values, missing, checks: ordered(checks) };
}

/**
 * Banka POS gün sonu fişi okuması → Banka POS alanı (yazarkasanın Z'si alan doldurmaz, yönerge olur). Eski kayıt: yalnız
 * eski `kasa-pos` fotoğraflarının kayıtlı okumaları için çağrılır (src/server/data/cash-photos.ts); yeni okuma `kasa-okc`
 */
export function normalizePos(raw: KasaPos, ctx: { day: string }, para: ParaBicimi, dil: Dil = "tr"): CashReading {
  const m = fotoMetin(dil);
  if (raw.documentType !== "bank_pos_end_of_day") return wrongDocument("kasa-pos", raw.documentType, dil);
  if (!raw.readable || raw.issues.includes("not_a_document")) return failed("kasa-pos", unreadableText(dil));
  const values: Partial<Record<ReadField, ReadValue>> = {};
  const checks: (ReadCheck | null)[] = [];
  const net = printedAmount(raw.netTotal);
  const sales = printedAmount(raw.salesTotal);
  const refunds = raw.refundTotal.text === null ? null : printedAmount(raw.refundTotal);
  if (net.mismatch) checks.push(mismatchCheck("bankPos", raw.netTotal, dil));
  if (sales.mismatch) checks.push(mismatchCheck("bankPos", raw.salesTotal, dil));
  if (refunds?.mismatch) checks.push(mismatchCheck("bankPos", raw.refundTotal, dil));
  // Satış − iade bizim hesabımız; net yazılmamışsa o kullanılır
  const computed = sales.value === null ? null : round2(sales.value - (refunds?.value ?? 0));
  if (net.value !== null) {
    values.bankPos = { value: net.value, confidence: net.confidence };
    if (computed !== null && Math.abs(net.value - computed) >= 1) {
      checks.push({ fields: ["bankPos"], level: "warn", text: m.kasa.netToplamSatisIade(para.money(net.value), para.money(computed)) });
    }
  } else if (computed !== null) {
    values.bankPos = { value: computed, confidence: lowest(sales.confidence, refunds?.confidence ?? "high") };
  }
  if (raw.issues.includes("multiple_documents")) {
    checks.push({ fields: ["bankPos"], level: "warn", text: m.kasa.fisteBirdenFazlaCihaz });
  }
  const printedDay = businessDayOf(raw.date, raw.time);
  checks.push(dayCheck(printedDay, ctx.day, m.kasa.posFisiMi, dil));
  checks.push(...issueChecks(raw.issues, values, ["multiple_documents"], dil));
  return { kind: "kasa-pos", ok: true, error: null, switchTo: null, printedDay, values, missing: values.bankPos ? [] : ["bankPos"], checks: ordered(checks) };
}

/** Formdaki metin: tutar "12975,5" (form böyle gösterir), Z no olduğu gibi, fiş sayısı tam sayı */
export function fieldText(field: PrefillField, value: number | string, dil: Dil = "tr"): string {
  if (ZNO_FIELDS.includes(field)) return String(value);
  if (COUNT_FIELDS.includes(field)) return String(Math.round(Number(value)));
  return ortakBicim(dil).sayiGirdisi(round2(Number(value)));
}

/** Formdaki değer okunanla aynı mı (tutarlar 0,005 hassasiyetle; Z no baştaki sıfırlar sayılmadan) */
export function sameValue(field: PrefillField, typed: string, value: number | string, dil: Dil = "tr"): boolean {
  if (ZNO_FIELDS.includes(field)) return normalizeZNo(typed) === normalizeZNo(String(value));
  const n = ortakBicim(dil).tutarOku(typed);
  return typeof n === "number" && Math.abs(n - Number(value)) < 0.005;
}

const normalizeZNo = (s: string) => s.trim().replace(/^0+(?=\d)/, "");

/** Alanın turuncu nedeni: önce uyarı metni, yoksa güveni orta */
export function fieldWarnings(reading: Pick<CashReading, "checks">): Partial<Record<PrefillField, string>> {
  const out: Partial<Record<PrefillField, string>> = {};
  for (const c of reading.checks) if (c.level === "warn") for (const f of c.fields) out[f] ??= c.text;
  return out;
}

export const unsureText = (dil: Dil = "tr") => fotoMetin(dil).kasa.fotograftaNetDegilFisle;
export const UNSURE_TEXT = unsureText();
export const missingText = (dil: Dil = "tr") => fotoMetin(dil).kasa.fotograftaOkunamadiFistenYazin;
export const MISSING_TEXT = missingText();

export interface PrefillPlan {
  /** Boş alanlara yazılacaklar; `warn` turuncu nedeni (yoksa yalnız "Fotoğraftan" ya da "AsilPOS'tan") */
  fill: { field: PrefillField; text: string; warn: string | null }[];
  /** Yazılanla farklı olanlar: değer kalır, "Fotoğrafta …" ve "Fotoğraftakini yaz" (AsilPOS'ta: "AsilPOS'takini yaz") görünür */
  differs: { field: PrefillField; photo: number | string; text: string }[];
  /**
   * Güveni düşük (tahmin) ya da bir kimliği tutmayan (yazarkasa, `reason` ile): doldurulmaz, turuncu "fişten yazın" ve
   * "Fotoğraftakini yaz" görünür
   */
  unsure: { field: PrefillField; photo: number | string; text: string; reason?: string }[];
  /** Fişte (kaynakta) olması gerekirken okunamayanlar (boşsa turuncu) */
  missing: PrefillField[];
}

/**
 * Okumanın (ya da AsilPOS'un gün sonunun, CashPrefill) forma uygulanışı: yalnız boş alanlar dolar; yazılmış ve farklı
 * olan değer kalır. Güveni düşük okuma (fotoğrafta tahmin) alana yazılmaz: personel fişe bakıp yazar ya da
 * "Fotoğraftakini yaz"a basar. `current` formdaki alanlar: formda olmayan alan atlanır.
 */
export function prefillPlan(reading: CashReading | CashPrefill, current: Partial<Record<PrefillField, string>>, o: { okcPrefill?: boolean } = {}, dil: Dil = "tr"): PrefillPlan {
  const plan: PrefillPlan = { fill: [], differs: [], unsure: [], missing: [] };
  if ("ok" in reading && !reading.ok) return plan;
  // Yazarkasa Z'si canlı değerlendirmeden geçene kadar yalnız öneri (src/lib/okc-z.ts OKC_PREFILL_ENABLED)
  const suggestOnly = "kind" in reading && reading.kind === "kasa-okc" && !(o.okcPrefill ?? OKC_PREFILL_ENABLED);
  const warns = fieldWarnings(reading);
  for (const [field, v] of Object.entries(reading.values) as [PrefillField, ReadValue][]) {
    if (!(field in current)) continue;
    const typed = (current[field] ?? "").trim();
    const text = fieldText(field, v.value, dil);
    if (typed) {
      if (!sameValue(field, typed, v.value, dil)) plan.differs.push({ field, photo: v.value, text });
      continue;
    }
    // Yazarkasa (D7): tutmayan alan yazılmaz; doğrulanan alan orta güvende de mavi dolar; güveni düşük hiç dolmaz
    if (v.status === "failed") plan.unsure.push({ field, photo: v.value, text, reason: v.reason ?? warns[field] ?? unsureText(dil) });
    else if (suggestOnly) plan.unsure.push({ field, photo: v.value, text, reason: warns[field] ?? (v.confidence === "high" ? okcSuggestText(dil) : unsureText(dil)) });
    else if (v.confidence === "low") plan.unsure.push({ field, photo: v.value, text });
    else if (v.status === "confirmed") plan.fill.push({ field, text, warn: null });
    else plan.fill.push({ field, text, warn: warns[field] ?? (v.confidence === "medium" ? unsureText(dil) : null) });
  }
  const missing: readonly PrefillField[] = reading.missing ?? [];
  plan.missing = missing.filter((f) => f in current && !(current[f] ?? "").trim());
  return plan;
}

/**
 * İkinci banka POS fişi (iki cihaz) "Toplama ekle" / "Yerine yaz" ile sorulur; seçmek kişinin onayıdır. Rakam net
 * değilse (`unsure`: soruda da söylenir) ya da bir denetime takıldıysa (`warn`) seçilen değer yine de turuncu kalır,
 * tahmin edilen rakam temiz bir "Fotoğraftan" gibi görünmez.
 */
export function posPromptMarks(reading: CashReading, para: ParaBicimi, dil: Dil = "tr"): { warn: string | null; unsure: string | null } {
  const m = fotoMetin(dil);
  const v = reading.values.bankPos;
  if (!v) return { warn: null, unsure: null };
  const unsure = v.confidence === "low" ? m.kasa.fotograftaNetOkunamadiFisle(para.money(Number(v.value))) : v.confidence === "medium" ? unsureText(dil) : null;
  return { warn: v.confidence === "low" ? unsure : (fieldWarnings(reading).bankPos ?? unsure), unsure };
}

/** Okumadan sonraki yeşil satır */
export function prefillSummary(kind: CashReadKind, plan: PrefillPlan, dil: Dil = "tr"): string {
  const m = fotoMetin(dil);
  const doc = kind === "kasa-z" ? m.kasa.zRaporu : kind === "kasa-okc" ? m.kasa.yazarkasaZRaporu : m.kasa.bankaPosFisi;
  const orange = plan.fill.some((f) => f.warn) || plan.unsure.length > 0 || plan.missing.length > 0 || plan.differs.length > 0;
  // Yalnız banka gün sonu (fişi): Z raporu denmez; doldurma kapısı kapalıyken alan dolmaz, öneri olur
  const planned = [...plan.fill, ...plan.differs, ...plan.unsure];
  if (kind === "kasa-okc" && planned.length && planned.every((f) => f.field === "bankPos")) {
    if (plan.fill.length) return m.kasa.bankaGunSonuFisinden;
    if (plan.differs.length) return m.kasa.bankaGunSonuFisi;
    return m.kasa.bankaGunSonuFisi2;
  }
  if (plan.fill.length) {
    const from = kind === "kasa-z" ? m.kasa.zRaporundan : kind === "kasa-okc" ? m.kasa.bankaPosZRaporundan : m.kasa.bankaPosFisinden;
    return m.kasa.doldurulduAlan(from, plan.fill.length, orange ? m.kasa.turuncuOlanlariFisleKarsilastirip : m.kasa.kontrolEdipGonderin);
  }
  if (plan.differs.length) return m.kasa.okunduAlanYazdiginizdanFarkli(doc, plan.differs.length);
  if (orange) return m.kasa.okunduTuruncuAlanlariFisten(doc);
  return m.kasa.okunduYazdiklarinizFotograflaAyni(doc);
}

export interface PhotoDiff {
  field: ReadField;
  label: string;
  photo: number | string;
  /** Raporda yazılan; boş bırakılan alan null */
  saved: number | string | null;
  confidence: Confidence;
  /**
   * Değerin geldiği okumada bu alanı turuncu yapan bir uyarı vardı (tutmayan toplam, tanınmayan satır, tutarsız
   * okuma) ya da okumanın bütünü şüpheliydi (başka bir günün fişi, fotoğrafta birden çok fiş)
   */
  excused: boolean;
}

export type SavedFields = Partial<Record<ReadField, number | string | null>>;

/**
 * Kaydedilmiş raporun karşılaştırılan alanları. İndirim yalnız yazıldıysa karşılaştırılır: alan isteğe bağlı ve eski
 * raporlarda hiç yoktu; boş bırakılan indirim "fotoğraftan farklı" sayılmaz (kasaya giren bir para değil).
 */
export function savedFields(f: {
  zTotal: number;
  cash: number;
  card: number;
  mealCard: number;
  online: number;
  other: number;
  offRevenue: number | null;
  discounts?: number | null;
  zNo: string | null;
  receipts: number | null;
  bankPos: number | null;
  okcZNo?: string | null;
  okcReceipts?: number | null;
  okcTotal?: number | null;
  okcVatTotal?: number | null;
  okcCash?: number | null;
  okcCard?: number | null;
  okcMealCard?: number | null;
  okcOther?: number | null;
  okcVat?: OkcVatLine[] | null;
}): SavedFields {
  const out: SavedFields = { zTotal: f.zTotal, cash: f.cash, card: f.card, mealCard: f.mealCard, online: f.online, other: f.other, offRevenue: f.offRevenue, zNo: f.zNo, receipts: f.receipts, bankPos: f.bankPos };
  if (f.discounts != null) out.discounts = f.discounts;
  // Yazarkasa alanları yalnız bölüm yazıldıysa karşılaştırılır (eski raporlarda hiç yok; bölüm isteğe bağlı, D15).
  // Zorunlu üçü (toplam, nakit, kart; okcFormError) ve Z no hep; Ayrıntılar'daki isteğe bağlı alanlar (fiş sayısı, KDV,
  // döküm, yemek kartı, diğer) indirim gibi yalnız yazıldıysa: doldurma kapısı kapalıyken boş bırakılan ayrıntı
  // "fotoğraftan farklı" sayılmaz
  if (f.okcTotal != null) {
    Object.assign(out, { okcZNo: f.okcZNo ?? null, okcTotal: f.okcTotal, okcCash: f.okcCash ?? null, okcCard: f.okcCard ?? null });
    if (f.okcReceipts != null) out.okcReceipts = f.okcReceipts;
    if (f.okcVatTotal != null) out.okcVatTotal = f.okcVatTotal;
    if (f.okcMealCard != null) out.okcMealCard = f.okcMealCard;
    if (f.okcOther != null) out.okcOther = f.okcOther;
    // KDV dökümü: yalnız yazılan oranlar
    for (const rate of [1, 10, 20] as const) {
      const line = (f.okcVat ?? []).find((l) => l.rate === rate);
      if (line) {
        out[`okcT${rate}`] = line.total;
        out[`okcV${rate}`] = line.vat;
      }
    }
  }
  return out;
}

/**
 * Kaydedilen rapor ile okunanlar: her alan için o alanı okuyan son okuma (uzun Z raporu iki fotoğrafla çekilebilir).
 * Tutarlar 1 ₺, Z no metin (baştaki sıfırlar sayılmadan), fiş sayısı tam sayı farkıyla. Banka POS iki cihazın fişi
 * okunduysa okumaların toplamına da eşit sayılır ("Toplama ekle"). Okumalar eskiden yeniye sırayla verilir.
 */
export function photoDiffs(readings: CashReading[], saved: SavedFields, dil: Dil = "tr"): PhotoDiff[] {
  const m = fotoMetin(dil);
  const ok = readings.filter((r) => r.ok);
  const out: PhotoDiff[] = [];
  for (const field of Object.keys(fieldLabels(dil)) as ReadField[]) {
    if (!(field in saved)) continue;
    const source = [...ok].reverse().find((r) => r.values[field] !== undefined);
    if (!source) continue;
    const read = source.values[field]!;
    const s = saved[field] ?? null;
    let differs: boolean;
    if (ZNO_FIELDS.includes(field)) differs = s === null || normalizeZNo(String(s)) !== normalizeZNo(String(read.value));
    else if (COUNT_FIELDS.includes(field)) differs = s === null || Math.round(Number(s)) !== Math.round(Number(read.value));
    else {
      const same = (v: number) => s !== null && Math.abs(Number(s) - v) < 1;
      differs = !same(Number(read.value));
      if (differs && field === "bankPos") {
        const all = ok.filter((r) => (r.kind === "kasa-pos" || r.kind === "kasa-okc") && r.values.bankPos).map((r) => Number(r.values.bankPos!.value));
        if (all.length > 1 && same(round2(all.reduce((a, v) => a + v, 0)))) differs = false;
      }
    }
    if (differs) {
      // Tutmayan alan (yazarkasa kimliği) da özürlüdür: forma yazılmamıştı, personel fişten yazdı
      const excused = read.status === "failed" || source.checks.some((c) => c.level === "warn" && (c.whole === true || c.fields.includes(field)));
      // Yazarkasa bölümü yazılmamış (eski) raporda alan bugünkü adıyla değil, eski "Banka POS" adıyla (§3.7)
      const label = field === "bankPos" && !("okcTotal" in saved) ? m.kasa.bankaPos : fieldLabels(dil)[field];
      out.push({ field, label, photo: read.value, saved: s, confidence: read.confidence, excused });
    }
  }
  return out;
}

/**
 * Alarm sayılan farklar: net (high) okunmuş ve kendisine bir uyarı düşmemiş alan. Turuncu bir alanın (soluk baskı,
 * tutmayan toplam, tanınmayan satır) ya da başka güne ait / birden çok fişli okumanın düzeltilmesi alarm değil. İlgisiz
 * bir uyarı (ör. Z no sırası, fişte alışılmadık yazılar) net okunmuş öteki alanların alarmını gizlemez.
 */
export function suspiciousDiffs(readings: CashReading[], saved: SavedFields, dil: Dil = "tr"): PhotoDiff[] {
  return photoDiffs(readings, saved, dil).filter((d) => d.confidence === "high" && !d.excused);
}

const shown = (d: PhotoDiff, v: number | string | null, para: ParaBicimi, dil: Dil = "tr") => {
  const m = fotoMetin(dil);
  return (v === null ? m.kasa.bos : ZNO_FIELDS.includes(d.field) || COUNT_FIELDS.includes(d.field) ? String(v) : para.money(Number(v)));
};

/** "Kart (fotoğrafta 8.915 ₺, raporda 8.951 ₺)" */
export function photoDiffText(d: PhotoDiff, para: ParaBicimi, withSaved = true, dil: Dil = "tr"): string {
  const m = fotoMetin(dil);
  return withSaved ? m.kasa.fotograftaRaporda(d.label, shown(d, d.photo, para, dil), shown(d, d.saved, para, dil)) : m.kasa.fotografta(d.label, shown(d, d.photo, para, dil));
}
