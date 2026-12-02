// Satışlar ekranının saf yardımcıları (tarayıcıda ve testlerde çalışır; sunucu ya da React gerekmez).
// Açık gün sınırı, kâr marjı renk ölçeği (en düşük, ortanca, en yüksek), içe aktarma önizlemesi ve
// eşleştirme önerileri burada; sales-client.tsx yalnızca bunları gösterir.

import { daysInMonth } from "@/lib/calc/engine";
import { parseNumberTR } from "@/lib/calc/expr";
import { createPosMappingIndex, posMatchKey } from "@/lib/calc/pos-paste";
import type { MonthField, TillMonth } from "@/lib/calc/types";
import { listDiscount, type AsilposListPart } from "@/lib/cash-month";
import { money, monthLabel, num, pct } from "@/lib/format";

// ---------------------------------------------------------------- Açık gün

/**
 * Açık gün alanının hatası: boşsa ya da ayın gün sayısını aşmıyorsa null.
 * Sunucu (saveMonthInfo, setMonthField) aynı sınırı uygular; burada kaydetmeden önce görünsün diye.
 */
export function openDaysProblem(text: string, month: string): string | null {
  const t = text.trim();
  if (!t) return null;
  if (!/^\d+$/.test(t)) return "Tam sayı girin";
  const dim = daysInMonth(month);
  return Number(t) > dim ? `En fazla ${dim} gün (${monthLabel(month)} ${dim} gün çeker)` : null;
}

export type MonthPhase = "running" | "closed" | "future";

export function monthPhase(month: string, currentMonth: string): MonthPhase {
  return month === currentMonth ? "running" : month < currentMonth ? "closed" : "future";
}

/**
 * Açık gün alanının altındaki açıklama. Devam eden ayda bu sayı "bugüne kadar geçen gün" olarak
 * ay sonu tahmininde de kullanılır; kapanmış ayda yalnızca sabit giderleri böler.
 */
export function openDaysHint(text: string, month: string, currentMonth: string): string {
  const dim = daysInMonth(month);
  const t = text.trim();
  const n = /^\d+$/.test(t) ? Number(t) : null;
  const phase = monthPhase(month, currentMonth);
  if (n === null || n > dim) {
    return phase === "running" ? `Devam eden ay: bugüne kadar açık olunan gün (ay ${dim} gün)` : `${monthLabel(month)} ${dim} gün çeker`;
  }
  if (n === dim) return `Tüm ay açık (${dim}/${dim} gün)`;
  if (phase === "running") return `Ay sürüyor: ${n}/${dim} gün (tahmin bu sayıyla)`;
  return `${n}/${dim} gün · sabit gider oranı ${pct(n / dim)}`;
}

// ---------------------------------------------------------------- Ay bilgisi: kasa raporlarından

/**
 * Ay bilgisi alanının kipi (kasa raporu olan ayda): "kasa" kasa raporlarından gelen değeri gösterir (salt okunur, dokununca
 * elle kipine geçer), "elle" yazılanı. Kasa uygulanmayan alan hep "elle"dir ve rozetsiz bugünkü gibi davranır.
 */
export type FieldMode = "kasa" | "elle";

/** Kasadan uygulanan (değeri olan) ve elle yazılmamış alan "kasa" kipinde açılır */
export function initialModes(manual: Record<MonthField, number | null>, kasa: Record<MonthField, number | null> | null): Record<MonthField, FieldMode> {
  const mode = (f: MonthField): FieldMode => (kasa?.[f] != null && manual[f] === null ? "kasa" : "elle");
  return { openDays: mode("openDays"), posRevenue: mode("posRevenue"), discounts: mode("discounts"), offRevenue: mode("offRevenue"), cardShare: mode("cardShare") };
}

/** Alanın formdaki metni: açık gün tam sayı, tutar en çok 2 ondalık, oran yüzde ("83,2") */
export function fieldText(f: MonthField, v: number | null): string {
  if (v === null) return "";
  if (f === "openDays") return String(v);
  if (f === "cardShare") return num(v * 100, 2);
  return num(v, 2);
}

/** Formdaki metnin değeri (boş ya da okunamayan null); oran yüzdeden 0–1'e */
export function fieldValue(f: MonthField, text: string): number | null {
  const t = text.trim().replace(/^%/, "").replace(/%$/, "");
  if (!t) return null;
  if (f === "openDays") return /^\d+$/.test(t) ? Number(t) : null;
  const n = parseNumberTR(t);
  if (n === null) return null;
  return f === "cardShare" ? Math.round(n * 100) / 10_000 : n;
}

/** Kartlı satış oranı alanının hatası (yüzde, 0–100); boşsa null */
export function cardShareProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const n = parseNumberTR(t.replace(/%/g, ""));
  if (n === null) return "Oranı yüzde olarak yazın (ör. 83,2)";
  if (n < 0 || n > 100) return "Oran 0 ile 100 arasında olmalı";
  return null;
}

/**
 * Kaydedilecek değer: kasa kipinde ve boş elle alanda null (kasa raporlarından ya da boş). Kasadan gelen değere dokunup
 * değiştirmeden bırakmak elle yazmak sayılmaz: değer kasaya bağlı kalır (sonraki rapor onu yine değiştirir).
 */
export function fieldPayload(f: MonthField, o: { mode: FieldMode; text: string; kasa: number | null; manualBefore: boolean }): number | null {
  if (o.mode === "kasa") return null;
  const t = o.text.trim();
  if (!t) return null;
  if (!o.manualBefore && o.kasa !== null && t === fieldText(f, o.kasa)) return null;
  return fieldValue(f, t);
}

/**
 * Alanın geçerli değeri (tutarlılık kutusu, "Bunu yaz"): gidecek değer; yoksa kasa kipinde, boş alanda ya da kasadan
 * gelen değere dokunulup değiştirilmeden bırakıldığında kasadaki (gidecek değer o zaman da boştur, kasaya bağlı kalır).
 * Okunamayan metin null.
 */
export function effectiveValue(f: MonthField, o: { mode: FieldMode; text: string; kasa: number | null; payload: number | null }): number | null {
  if (o.payload !== null) return o.payload;
  const t = o.text.trim();
  if (o.mode === "kasa" || !t || (o.kasa !== null && t === fieldText(f, o.kasa))) return o.kasa;
  return null;
}

/**
 * Ay formunun liste ↔ POS kutusu (motorun kuralı, engine listDiscounts; hesap sözleşmesi §11): ürün listesi − listeden
 * düşülecek indirim − POS cirosu. AsilPOS'un satırları indirimden sonradır: `asilpos` (sunucudan, asilposListPart) varken
 * yazılan ya da kasadaki indirimden AsilPOS günlerininki düşülür, ay bütünüyle AsilPOS'sa hiç düşülmez. Liste ya da POS
 * cirosu yoksa fark yok (null). `discount` zaten listeden düşülecek olansa (listenin dönemi, engine listPeriod) `asilpos`
 * null verilir
 */
export function listVsPos(o: { list: number; discount: number; pos: number | null; asilpos: AsilposListPart | null }): { discount: number; diff: number | null } {
  const discount = listDiscount(o.discount, o.asilpos);
  return { discount, diff: o.pos !== null && o.list ? Math.round((o.list - discount - o.pos) * 100) / 100 : null };
}

/**
 * Ay bilgisi kaydedilince çıkan bildirim. Bütün alanlar boşalınca ay satırı silinir (saveMonthInfo `removed`); ayın
 * kasa raporu varsa bilgiler oradan gelmeye devam eder: "boşaltıldı, kayıtlı bilgi kalmadı" denmez.
 */
export function monthSavedToast(r: { removed: boolean; kasa: boolean }, label: string): { title: string; description?: string } {
  if (!r.removed) return { title: "Ay bilgileri kaydedildi" };
  if (r.kasa) return { title: "Ay bilgileri kaydedildi", description: "Elle yazılan kalmadı; boş alanlar kasa raporlarından gelir." };
  return { title: "Ay bilgileri boşaltıldı", description: `${label} için kayıtlı bilgi kalmadı.` };
}

/** Değerin kısa gösterimi (ipucunda): "245.300 ₺", "18 gün", "%83,2" */
export function fieldShown(f: MonthField, v: number): string {
  if (f === "openDays") return `${num(v)} gün`;
  if (f === "cardShare") return pct(v);
  return money(v);
}

/**
 * Alanın altındaki kasa açıklaması. Kasa kipinde kaç günlük rapordan geldiği (indirim ve ödenmezde kaç günde
 * girildiği), elle kipinde kasadaki değer; kasa bu alana uygulanmıyorsa null.
 */
export function kasaHint(f: MonthField, kasa: { values: Record<MonthField, number | null>; till: TillMonth } | null, mode: FieldMode, typed: string): string | null {
  const v = kasa?.values[f] ?? null;
  if (!kasa || v === null) return null;
  const t = kasa.till;
  if (mode === "kasa") {
    // Yedek günler de rakam verir (AsilPOS gün sonu G6, ModPOS föyü; docs/MODPOS-API.md › Ay rakamına yedek): payda
    // raporlu gün + AsilPOS günü + föy günü. Föyde indirim yok: o günler indirimin paydasında girilmemiş görünür. Ayın
    // bütün satırları föyse (raporlar başlamadan önceki ay) kaynak "ModPOS föyünden"
    const asilpos = t.asilpos?.length ?? 0;
    const modpos = t.modpos?.length ?? 0;
    const onlyFoy = modpos > 0 && !t.reported && !asilpos;
    const all = t.reported + asilpos + modpos;
    const fallback = `${asilpos ? ` + AsilPOS'tan ${asilpos} gün` : ""}${modpos ? ` + eski kasa kaydından ${modpos} gün` : ""}`;
    const days =
      f === "discounts" ? `${t.discountDays} / ${all} günde girildi` : f === "offRevenue" ? `${t.offDays} / ${all} günde girildi` : onlyFoy ? `${modpos} gün` : `${t.reported} gün${fallback}`;
    // Ciroda, Z toplamlarının içinden düşülen ödenmez söylenir (docs/KASA-RAPORU.md › Ciro ve ödenmez)
    const off = f === "posRevenue" && t.offInPos ? ` Ödenmez / ikram ${fieldShown("offRevenue", t.offInPos)} Z toplamından düşüldü.` : "";
    return `${onlyFoy ? "Eski kasa kaydından" : "Kasa raporlarından"} (${days}).${off} Değiştirmek için dokunun.`;
  }
  return typed.trim() ? `Elle girildi · kasada ${fieldShown(f, v)}` : `Boş bırakırsanız kasadaki kullanılır (${fieldShown(f, v)})`;
}

// ---------------------------------------------------------------- Kâr marjı renk ölçeği

/** Yüzdebirlik (uçlar dahil, doğrusal ara değer; PERCENTILE.INC); sıralı dizi bekler */
export function percentileInc(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const rank = Math.min(1, Math.max(0, p)) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

export interface MarginScale {
  min: number;
  mid: number;
  max: number;
  count: number;
}

/**
 * Ölçeğe giren satır: reçeteli bir ürüne bağlı ve cirosu olan satış (HİZMET ve tahmini maliyetliler dışarıda: eşleşmeyen
 * ve reçetesi boş ürüne bağlı satır)
 */
export function inMarginScale(r: { matched: boolean; isService: boolean; net: number; noRecipe?: boolean }): boolean {
  return r.matched && !r.isService && !r.noRecipe && r.net > 0;
}

/**
 * Kâr marjının üç renkli ölçeği: en düşük kırmızı, ortanca (50. yüzdebirlik) sarı, en yüksek yeşil. Ölçek ayın
 * satırlarından kurulur.
 */
export function marginScale(values: number[]): MarginScale | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length < 2) return null;
  // Hepsi ekranda aynı oranı gösteriyorsa (%78,5 ile %78,5) ölçek yok: eşit marjlar zıt renk almasın
  if (atDisplay(sorted[sorted.length - 1]) === atDisplay(sorted[0])) return null;
  return { min: sorted[0], mid: percentileInc(sorted, 0.5), max: sorted[sorted.length - 1], count: sorted.length };
}

/**
 * Ekrandaki duyarlık (%78,5 = 0,785): renk ve etiket bu duyarlıkla karşılaştırılır. Aynı ürün ve fiyattaki
 * iki satırın marjı kayan nokta yüzünden 1e-16 farklı çıkabilir; ikisi de %78,5 görünüp biri kırmızı biri yeşil olmasın.
 */
const atDisplay = (v: number) => Math.round(v * 1000) / 1000;

/** Ölçekteki yer: en düşük 0, ortanca 0,5, en yüksek 1 (iki parçalı doğrusal renk geçişi) */
export function marginPosition(v: number, s: MarginScale): number {
  if (!Number.isFinite(v)) return 0.5;
  const x = atDisplay(v);
  const min = atDisplay(s.min);
  const mid = atDisplay(s.mid);
  const max = atDisplay(s.max);
  if (x <= min) return 0;
  if (x >= max) return 1;
  if (x <= mid) return mid > min ? ((x - min) / (mid - min)) * 0.5 : 0.5;
  return max > mid ? 0.5 + ((x - mid) / (max - mid)) * 0.5 : 0.5;
}

// Kırmızı / sarı / yeşil uçların yumuşak tonları (koyu yazı okunur kalsın)
const LOW = [253, 205, 205];
const MID = [254, 238, 166];
const HIGH = [196, 239, 206];

const mix = (a: number[], b: number[], t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t));

/** Ölçekteki yere göre zemin rengi, ör. "rgb(253 205 205)" */
export function marginColor(v: number, s: MarginScale): string {
  const p = marginPosition(v, s);
  const c = p <= 0.5 ? mix(LOW, MID, p / 0.5) : mix(MID, HIGH, (p - 0.5) / 0.5);
  return `rgb(${c[0]} ${c[1]} ${c[2]})`;
}

/** Renk tek başına anlam taşımasın: ölçeğin alt / üst dörtte biri sözle de söylenir */
export function marginLevelLabel(v: number, s: MarginScale): string | null {
  const p = marginPosition(v, s);
  if (atDisplay(v) === atDisplay(s.min)) return "Bu ayın en düşük marjı";
  if (atDisplay(v) === atDisplay(s.max)) return "Bu ayın en yüksek marjı";
  if (p < 0.25) return "Bu ayın düşük marjlıları arasında";
  if (p > 0.75) return "Bu ayın yüksek marjlıları arasında";
  return null;
}

// ---------------------------------------------------------------- İçe aktarma önizlemesi

export interface MappingLite {
  posName: string;
  productId: number | null;
  isService: boolean;
  /** "Eski ürün: tahmini maliyetle bırak": ürünü ve hizmeti yok, ad menüden kalkmış bir ürün (pos_mappings.legacy) */
  legacy?: boolean;
  updatedAt?: Date | string | number | null;
}

export interface ProductLite {
  id: number;
  name: string;
  size: string;
  active: boolean;
}

export type PreviewStatus = "matched" | "service" | "legacy" | "new";

/**
 * Yüklenecek satırların hafızadaki eşleşmesi. Anahtar posMatchKey: büyük/küçük harf ve I/İ farkı
 * yok sayılır ("Iced Americano Medium" = "ICED AMERICANO MEDİUM"). Sunucudaki importSales aynısını yapar.
 */
export function previewMatches<R extends { posName: string }>(rows: R[], mappings: MappingLite[], products: ProductLite[]) {
  const index = createPosMappingIndex(mappings);
  const byId = new Map(products.map((p) => [p.id, p]));
  return rows.map((r) => {
    const m = index.get(r.posName);
    const p = m?.productId ? byId.get(m.productId) : undefined;
    const status: PreviewStatus = m?.isService ? "service" : p ? "matched" : m?.legacy ? "legacy" : "new";
    return { ...r, status, label: m?.isService ? "HİZMET" : p ? `${p.name} · ${p.size}` : m?.legacy && !p ? "Eski ürün" : null };
  });
}

/**
 * "Yenisiyle değiştir" kipinde yüklemeden önce sorulacak onay: ayın mevcut satırları silinir. Eklemede ya da boş
 * ayda soru yok (null). Tek dokunuşla 125 satırın gitmesin diye telefonda da masaüstünde de sorulur.
 */
export function replaceConfirm(o: { mode: "replace" | "append"; lineCount: number; newCount: number; label: string }) {
  if (o.mode !== "replace" || o.lineCount <= 0) return null;
  return {
    title: `${o.label}: ${num(o.lineCount)} satır değiştirilsin mi?`,
    description:
      `Bu aydaki ${num(o.lineCount)} satış satırı silinir, yerine okunan ${num(o.newCount)} satır yüklenir. Satırlarda elle yapılan ` +
      "düzeltmeler ve notlar da gider; eşleştirme hafızası ve ay bilgileri (POS ciro, açık gün) kalır. Eklemek için “Koru, üstüne ekle”yi seçin.",
    confirmLabel: `${num(o.lineCount)} satırı değiştir`,
  };
}

// ---------------------------------------------------------------- Eşleştirme önerisi

const SIZE_WORDS: Record<string, string> = { LARGE: "L", L: "L", MEDIUM: "M", M: "M", SMALL: "M" };

/** Karşılaştırma kelimeleri: büyük harf, I/İ ve aksan farkı yok, eş anlamlılar birleşik */
export function nameTokens(s: string): string[] {
  return posMatchKey(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => (t === "ICED" ? "ICE" : t === "CAFFE" || t === "CAFE" ? "" : t === "CH" ? "CHOC" : t))
    .filter(Boolean);
}

/** Yalnızca kelimeleri birebir aynı (boy hariç) ürünü önerir; benzer ama farklı ürünlerde yanlış eşleşmeyi önler. */
export function suggestProduct<P extends ProductLite>(posName: string, products: P[]): P | null {
  const toks = nameTokens(posName);
  let size: string | null = null;
  const last = toks[toks.length - 1];
  if (last && SIZE_WORDS[last]) {
    size = SIZE_WORDS[last];
    toks.pop();
  }
  if (!toks.length) return null;
  const key = [...new Set(toks)].sort().join(" ");
  const candidates = products.filter((p) => p.active && [...new Set(nameTokens(p.name))].sort().join(" ") === key);
  if (!candidates.length) return null;
  return candidates.find((p) => p.size === (size ?? "Tek")) ?? (candidates.length === 1 && !size ? candidates[0] : null);
}

// ---------------------------------------------------------------- Yeni ürün önerisi

export interface NewProductSuggestion {
  name: string;
  size: "M" | "L" | "Tek";
  /** Önerilen satış fiyatı (KDV dahil, TL); satırın adedi ya da cirosu yoksa 0 */
  price: number;
}

const BOY: Record<string, "M" | "L"> = { LARGE: "L", L: "L", BÜYÜK: "L", BUYUK: "L", MEDIUM: "M", M: "M", ORTA: "M", SMALL: "M" };

/**
 * "L'AF CHOCOLATE" → "L'Af Chocolate": her sözcüğün ve kesme işaretinden sonraki harfin baş harfi büyük, kalanı küçük. Adda
 * Türkçeye özgü büyük harf (Ğ Ü Ş Ö Ç İ) varsa Türkçe kuralıyla ("HİNDİ" → "Hindi", I → ı), yoksa İngilizce kuralıyla
 * ("ICED CHAI" → "Iced Chai": ModPOS'un İngilizce adlarında I noktasız ı olmasın)
 */
function titleCaseTR(name: string): string {
  const turkish = /[ĞÜŞÖÇİ]/.test(name);
  const lower = turkish ? name.toLocaleLowerCase("tr-TR") : name.toLowerCase();
  return lower.replace(/(^|[\s'’-])(\p{L})/gu, (_, sep: string, ch: string) => sep + (turkish ? ch.toLocaleUpperCase("tr-TR") : ch.toUpperCase()));
}

/**
 * "Yeni ürün aç" penceresinin ön dolumu, satırdan (kullanıcı değiştirebilir): POS adı sondaki boy sözcüğü (LARGE, MEDIUM, L, M)
 * ayrılarak boy olur, adı düzgün yazıma çevrilir (büyük harfle gelen "L'AF CHOCOLATE LARGE" → "L'Af Chocolate", L); karışık
 * harfle yazılmış ad olduğu gibi kalır. Fiyat: AsilPOS satırında indirimden önceki liste değeri ÷ adet (bilinmiyorsa
 * ciro ÷ adet), ModPOS satırında ciro ÷ adet; kuruşa yuvarlanır.
 */
export function suggestNewProduct(row: { posName: string; qty: number; revenue: number; gross?: number | null }): NewProductSuggestion {
  const words = row.posName.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  let size: NewProductSuggestion["size"] = "Tek";
  const last = words[words.length - 1];
  if (words.length > 1 && last && BOY[posMatchKey(last)]) {
    size = BOY[posMatchKey(last)];
    words.pop();
  }
  const raw = words.join(" ");
  const upper = raw === raw.toLocaleUpperCase("tr-TR");
  const name = upper ? titleCaseTR(raw) : raw;
  const total = row.gross != null && row.gross > 0 ? row.gross : row.revenue;
  const price = row.qty > 0 && total > 0 ? Math.round((total / row.qty) * 100) / 100 : 0;
  return { name, size, price };
}

/** Eşleşmemiş satırlar için tek tıkla uygulanabilecek öneriler (aynı ada tek öneri) */
export function collectSuggestions<R extends { id: number; posName: string; matched: boolean; isService: boolean; legacy?: boolean }, P extends ProductLite>(
  rows: R[],
  products: P[],
): { row: R; product: P }[] {
  const seen = new Set<string>();
  const out: { row: R; product: P }[] = [];
  for (const row of rows) {
    // Eski ürün olarak bırakılan satıra toplu öneri uygulanmaz: karar verilmiş, geri almak için satıra tıklanır
    if (row.matched || row.isService || row.legacy) continue;
    const key = posMatchKey(row.posName);
    if (seen.has(key)) continue;
    const product = suggestProduct(row.posName, products);
    if (!product) continue;
    seen.add(key);
    out.push({ row, product });
  }
  return out;
}

// ---------------------------------------------------------------- Dosya yükleme

/**
 * Satış raporu dosyasının üst sınırı. Dosya Server Action ile gider: next.config'teki serverActions.bodySizeLimit
 * (4,5 MB; varsayılan 1 MB) ve Vercel'in 4,5 MB istek sınırı içinde form payı kalsın. İstemci göndermeden, sunucu
 * okumadan bakar; sınırı aşan istek sunucuya hiç gitmez (yoksa eylem 413 ile düşer, alan "Okunuyor…"da kalırdı).
 */
export const SALES_FILE_MAX_MB = 4;
export const SALES_FILE_MAX_BYTES = SALES_FILE_MAX_MB * 1024 * 1024;

/** Dosya gönderilemezse nedeni (boş ya da sınırı aşıyor), gönderilebilirse null */
export function salesFileProblem(size: number): string | null {
  if (!size) return "Dosya boş";
  if (size > SALES_FILE_MAX_BYTES) return `Dosya ${SALES_FILE_MAX_MB} MB'tan büyük olamaz. Satırları kopyalayıp “Yapıştır” ile de ekleyebilirsiniz.`;
  return null;
}

/**
 * Satırın indirimden önceki (brüt) ve sonraki tutarı: Satışlar'ın iki sütunu (23 Kasım 2026; "net" burada KDV hariç
 * demek, bu değil). ModPOS listesi indirimden öncedir: satır başına indirim bilinmez (`after` null; ayın indirimi kasa
 * raporlarından). AsilPOS satırı ikisini de taşır (`gross` ve ciro); eski AsilPOS'un günü varsa brüt bilinmez (null)
 */
export function discountColumns(r: { asilposDays: number | null; revenue: number; gross: number | null }): { before: number | null; after: number | null } {
  if (r.asilposDays === null) return { before: r.revenue, after: null };
  return { before: r.gross, after: r.revenue };
}

/**
 * Satırların iki sütununun toplamı: brüt bilinmeyen AsilPOS satırında ciro (indirimi bilinmiyor, en az o kadar); ModPOS
 * satırı varken indirimden sonraki toplam satırlardan bilinmez (null)
 */
export function discountTotals(rows: readonly { asilposDays: number | null; revenue: number; gross: number | null }[]): { before: number; after: number | null } {
  let before = 0;
  let after: number | null = 0;
  for (const r of rows) {
    const c = discountColumns(r);
    before += c.before ?? r.revenue;
    after = after === null || c.after === null ? null : after + c.after;
  }
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { before: r2(before), after: after === null ? null : r2(after) };
}
