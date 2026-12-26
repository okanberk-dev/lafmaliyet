// Yabancı şubenin aylık muhasebe dosyası (KP-50, PN11; sahibin kararı S-01: eTIMS'ten önce muhasebeciye aylık çalışma kitabı):
// para birimi Türk lirası olmayan TEK şubenin ayı, kasanın gün sonu Z'lerinden. Gün gün brüt satış, vergi koduna göre
// matrah ve vergi, ödeme türleri (mobil para ayrı sütun), önceki gün iadeleri (iadenin günü ve ayında; PN05'in kuralı) ve
// stok çıkışları. Her tutar şubenin para biriminde; sayı, tarih ve metin şubenin profilinden (ülke tablosu, para biçimi,
// şubenin dili). Türk lirası tutar ya da başka şube bu dosyaya girmez: veri tek şubenin, yükleyici Türk lirası şubesini
// reddeder (src/server/muhasebe/yabanci-aylik.ts). Türkiye'nin muhasebe paketi (./paket.ts) ayrıdır ve değişmez.
//
// Saf: veritabanına dokunmaz; tests/yabanci-aylik-excel.test.ts sınar, veriyi src/server/muhasebe/yabanci-aylik.ts toplar.

import ExcelJS from "exceljs";

import { cellWidth, excelDate, HEADER_ARGB, TOTAL_ARGB } from "../../app/api/export/workbook";
import type { PosDayZ, PosPayment } from "../asilpos/day";
import { markaAdi } from "../eposta-marka";
import { paraBicimi, type ParaBicimi } from "../format";
import { sumKurus, toKurus } from "../money";
import { isSubeDili, type SubeDili, ulkeOf, type UlkeBilgisi } from "../sube-tipi";

// ---------------------------------------------------------------------------- Dosyanın verisi

/** Vergi satırı (kasanın KDV dökümünün satırı): vergi kodu (kodsuz şubede null), oran (yüzde), matrah ve vergi */
export interface YabanciVergiSatiri {
  code: string | null;
  rate: number;
  base: number;
  vat: number;
}

/** Ödeme türlerinin tutarları. `mobile` mobil para (M-Pesa; kasada `kind: mobil`, Z'de Diğer'in içinde): `other` ondan arta kalan */
export interface YabanciOdemeler {
  cash: number;
  card: number;
  mobile: number;
  other: number;
  mealCard: number;
  online: number;
}

/** Kasanın bir günü (pos_day_reports): Z'nin rakamları */
export interface YabanciGun {
  date: string;
  zNo: number;
  receipts: number;
  /** Z toplamı: KDV dahil satış, indirimler düşülmüş */
  sales: number;
  discounts: number;
  /** Günün vergi dökümü; kasa göndermediyse null (matrah sütunları boş, Not söyler) */
  vat: YabanciVergiSatiri[] | null;
  pay: YabanciOdemeler;
  /** Mobil para ödemeleri Z'nin Diğer'ini aşıyor (tutarsız): mobil sütun 0, Diğer Z'deki gibi, Not söyler */
  mobileOver?: true;
}

/** Önceki gün iadeleri, iadenin yapıldığı gün (gün sonu bloğu `iadeler`; KP-17a) */
export interface YabanciIade {
  date: string;
  count: number;
  /** KDV dahil */
  total: number;
  pay: YabanciOdemeler;
  vat: YabanciVergiSatiri[];
}

/** Stok çıkışı belgesinin bir satırı (mağaza stok belgesi, `cikis`; tamamlanmış, deneme kipi dışı) */
export interface YabanciStokCikisi {
  date: string;
  belge: number;
  /** Nedenin kodu (hasar, kayip, tedarikciye_iade, ic_kullanim, numune, diger); şubenin dilinde yazılır */
  neden: string | null;
  urun: string;
  sku: string | null;
  barkod: string | null;
  adet: number;
  /** Kasa belgeyi uyguladı mı (değilse tamamlandı, kasaya gidiyor) */
  uygulandi: boolean;
}

export interface YabanciAylikVeri {
  month: string;
  /** Şubenin profili: ülke, para birimi ve dil buradan (sabit yok) */
  branch: { id: string; name: string; country: string; currency: string; locale?: string | null };
  createdAt: Date;
  /** Ay sürüyor: dosyada gelen günler var, başlık bunu söyler */
  ayBitmedi?: true;
  /**
   * Ayın deneme günleri (şubenin AsilPOS'a geçiş gününden önce ya da geçiş günü boş): `days` ve `iadeler`'de yoklar, dosya
   * sayılarını ve nedenini yazar; yoksa anahtar yok
   */
  deneme?: { gun: number; gecisGunu: string | null };
  /** Z'si olan sayılan günler (tarih sırasıyla) */
  days: YabanciGun[];
  /** İadesi olan günler (tarih sırasıyla); iade bu dosyanın ayında yapıldı, satışın ayı ne olursa olsun */
  iadeler: YabanciIade[];
  /** Kasanın gönderdiği ama panelin okuyamadığı iade blokları (gün): düşülmedi, Özet söyler */
  iadeOkunamadi: string[];
  /** Ayın mobil para ödeme türlerinin adları ("M-Pesa"): başlıkta */
  mobileNames: string[];
  /** Şubede mobil para açık mı (açıksa sütun hep var; kapalıyken yalnız ayda mobil ödeme varsa) */
  mobileOn: boolean;
  /** Stok çıkışları: `acik` şubede stok takibi açık mı (kapalıyken ve çıkış yokken sayfa bunu söyler) */
  stok: { acik: boolean; satirlar: YabanciStokCikisi[] };
}

/**
 * Z'nin ödeme türleri: nakit, kart, yemek kartı ve online Z'nin alanları; mobil para kasanın `kind: mobil` ödemelerinin
 * toplamı (Z'de Diğer'in içinde), Diğer ondan arta kalan. Mobil para Diğer'i aşarsa (tutarsız gün) ayrılmaz: mobil 0, Diğer
 * Z'deki gibi, `over` (otomatik kasa raporunun kuralı, src/lib/asilpos/prefill.ts autoMobileOf)
 */
export function zOdemeleri(z: Pick<PosDayZ, "cash" | "card" | "mealCard" | "online" | "other">, payments: readonly Pick<PosPayment, "amount" | "kind">[]): { pay: YabanciOdemeler; over: boolean } {
  const mobile = sumKurus(payments.filter((p) => p.kind === "mobil").map((p) => p.amount));
  const over = toKurus(mobile) > toKurus(z.other);
  return {
    pay: { cash: z.cash, card: z.card, mealCard: z.mealCard, online: z.online, mobile: over ? 0 : mobile, other: over ? z.other : sumKurus([z.other, -mobile]) },
    over,
  };
}

// ---------------------------------------------------------------------------- Metinler (şubenin dilinde)

interface Metinler {
  vergi: string;
  muaf: string;
  sayfa: { ozet: string; gunluk: string; iade: string; stok: string };
  baslik: (sube: string, ay: string) => string;
  ayBitmedi: string;
  /** Dosyaya girmeyen deneme günleri; `gecis` geçiş günü (yazılmış), girilmemişse null */
  deneme: (n: number, gecis: string | null) => string;
  olusturma: (an: string, birim: string, ulke: string) => string;
  kaynak: string;
  bolum: { satis: string; vergi: string; odeme: string; stok: string };
  gun: string;
  fis: string;
  brut: string;
  brutNot: string;
  indirim: string;
  iadeToplam: string;
  netSatis: string;
  netSatisNot: string;
  vergiBaslik: { kod: string; matrah: string; vergi: string; iadeMatrah: string; iadeVergi: string; netMatrah: string; netVergi: string };
  odemeBaslik: { tur: string; satis: string; iade: string; net: string };
  odeme: { cash: string; card: string; mobile: string; other: string; mealCard: string; online: string };
  toplam: string;
  vergisizGun: (n: number) => string;
  vergisizNot: string;
  iadeYok: string;
  iadeOkunamadi: (gunler: string) => string;
  mobilFazla: string;
  stokOzet: (belge: number, adet: number) => string;
  stokYok: string;
  stokKapali: string;
  g: { tarih: string; zNo: string; fis: string; brut: string; matrah: (etiket: string) => string; vergiS: (etiket: string) => string; matrahT: string; vergiT: string; not: string };
  i: { tarih: string; belge: string; toplam: string; not: string; aciklama: string };
  s: { tarih: string; belge: string; neden: string; urun: string; sku: string; barkod: string; adet: string; durum: string; uygulandi: string; kasaya: string; aciklama: string };
  neden: Record<string, string>;
  dosyaAdi: string;
  yok: string;
}

const TR: Metinler = {
  vergi: "KDV",
  muaf: "muaf",
  sayfa: { ozet: "Özet", gunluk: "Günlük satış", iade: "Önceki gün iadeleri", stok: "Stok çıkışları" },
  baslik: (sube, ay) => `${sube} · Aylık muhasebe dosyası · ${ay}`,
  ayBitmedi: "Ay bitmedi",
  deneme: (n, gecis) => `${n} deneme günü bu dosyada yok: şubenin AsilPOS'a geçiş ${gecis ? `gününden (${gecis}) önce` : "günü girilmemiş"}.`,
  olusturma: (an, birim, ulke) => `Oluşturulma: ${an} · Para birimi: ${birim} · Ülke: ${ulke}`,
  kaynak: "Tutarlar kasanın gün sonu Z raporlarından, şubenin para biriminde. Panelin kayıtlarıdır; resmi defter ve beyan muhasebecinindir.",
  bolum: { satis: "Satış", vergi: "Vergi koduna göre matrah ve vergi", odeme: "Ödeme türleri", stok: "Stok çıkışları" },
  gun: "Z raporu olan gün",
  fis: "Fiş",
  brut: "Brüt satış (KDV dahil)",
  brutNot: "Z toplamı: indirimler düşülmüş",
  indirim: "İndirimler",
  iadeToplam: "Önceki gün iadeleri (KDV dahil)",
  netSatis: "Net satış (KDV dahil)",
  netSatisNot: "Brüt satış − önceki gün iadeleri",
  vergiBaslik: { kod: "Vergi", matrah: "Matrah", vergi: "Vergi", iadeMatrah: "İade matrahı", iadeVergi: "İade vergisi", netMatrah: "Net matrah", netVergi: "Net vergi" },
  odemeBaslik: { tur: "Ödeme türü", satis: "Satış", iade: "İade", net: "Net" },
  odeme: { cash: "Nakit", card: "Kart", mobile: "Mobil para", other: "Diğer", mealCard: "Yemek kartı", online: "Online" },
  toplam: "TOPLAM",
  vergisizGun: (n) => `${n} günde kasa vergi dökümü göndermedi: o günlerin matrahı ve vergisi tablolarda yok (Günlük satış'ın Not sütunu).`,
  iadeOkunamadi: (g) => `Önceki gün iadeleri okunamadı (${g}): o günlerin iadesi düşülmedi.`,
  vergisizNot: "Kasa bu günün vergi dökümünü göndermedi",
  iadeYok: "Bu ay önceki gün iadesi yok.",
  mobilFazla: "Mobil para ödemeleri Diğer'i aşıyor: mobil para ayrılmadı, Diğer Z'deki gibi",
  stokOzet: (b, a) => `${b} belge, ${a} adet (Stok çıkışları sayfası)`,
  stokYok: "Bu ay stok çıkışı yok.",
  stokKapali: "Bu şubede stok takibi kapalı: stok çıkışı yok.",
  g: { tarih: "Tarih", zNo: "Z no", fis: "Fiş", brut: "Brüt satış (KDV dahil)", matrah: (e) => `${e} matrah`, vergiS: (e) => `${e} vergi`, matrahT: "Matrah toplamı", vergiT: "Vergi toplamı", not: "Not" },
  i: { tarih: "İadenin günü", belge: "İade belgesi", toplam: "İade toplamı (KDV dahil)", not: "Not", aciklama: "İadeler iadenin yapıldığı günün ve ayın satırındadır (satışın günü değişmez). Brüt satışa girmez; net satış = brüt satış − iade, net matrah = matrah − iade matrahı." },
  s: { tarih: "Tarih", belge: "Belge no", neden: "Neden", urun: "Ürün", sku: "Stok kodu", barkod: "Barkod", adet: "Adet", durum: "Durum", uygulandi: "Kasada uygulandı", kasaya: "Tamamlandı, kasaya gidiyor", aciklama: "Tamamlanmış stok çıkışı belgeleri, tamamlandığı gün; adet (tutar kasanın stok defterindedir). Deneme kipindeki, iptal edilen ve geri çekilen belgeler yok." },
  neden: { hasar: "Hasar", kayip: "Kayıp", tedarikciye_iade: "Tedarikçiye iade", ic_kullanim: "Mağaza kullanımı", numune: "Numune", diger: "Diğer" },
  dosyaAdi: "muhasebe",
  yok: "Bu ay kasanın Z raporu yok.",
};

const EN: Metinler = {
  vergi: "VAT",
  muaf: "exempt",
  sayfa: { ozet: "Summary", gunluk: "Daily sales", iade: "Refunds", stok: "Stock exits" },
  baslik: (sube, ay) => `${sube} · Monthly accounts file · ${ay}`,
  ayBitmedi: "Month not finished",
  deneme: (n, gecis) => `${n} training day(s) are not in this file: ${gecis ? `they are before the branch's switch-over day (${gecis})` : "the branch's switch-over day has not been entered"}.`,
  olusturma: (an, birim, ulke) => `Created: ${an} · Currency: ${birim} · Country: ${ulke}`,
  kaynak: "Amounts are from the till's end-of-day Z reports, in the branch's currency. These are the panel's records; the official books and tax returns are the accountant's.",
  bolum: { satis: "Sales", vergi: "Taxable amount and VAT by tax code", odeme: "Payment types", stok: "Stock exits" },
  gun: "Days with a Z report",
  fis: "Receipts",
  brut: "Gross sales (VAT incl.)",
  brutNot: "Z total: discounts deducted",
  indirim: "Discounts",
  iadeToplam: "Refunds of earlier sales (VAT incl.)",
  netSatis: "Net sales (VAT incl.)",
  netSatisNot: "Gross sales − refunds",
  vergiBaslik: { kod: "Tax", matrah: "Taxable", vergi: "VAT", iadeMatrah: "Refund taxable", iadeVergi: "Refund VAT", netMatrah: "Net taxable", netVergi: "Net VAT" },
  odemeBaslik: { tur: "Payment type", satis: "Sales", iade: "Refunds", net: "Net" },
  odeme: { cash: "Cash", card: "Card", mobile: "Mobile money", other: "Other", mealCard: "Meal card", online: "Online" },
  toplam: "TOTAL",
  vergisizGun: (n) => `On ${n} day(s) the till sent no VAT breakdown: their taxable amount and VAT are not in the tables (see the Note column of Daily sales).`,
  iadeOkunamadi: (g) => `Refunds could not be read (${g}): they are not deducted.`,
  vergisizNot: "The till sent no VAT breakdown for this day",
  iadeYok: "No refunds of earlier sales this month.",
  mobilFazla: "Mobile money payments exceed Other: mobile money not split out, Other as on the Z",
  stokOzet: (b, a) => `${b} document(s), ${a} unit(s) (Stock exits sheet)`,
  stokYok: "No stock exits this month.",
  stokKapali: "Stock tracking is off in this branch: no stock exits.",
  g: { tarih: "Date", zNo: "Z no", fis: "Receipts", brut: "Gross sales (VAT incl.)", matrah: (e) => `${e} taxable`, vergiS: (e) => `${e} VAT`, matrahT: "Taxable total", vergiT: "VAT total", not: "Note" },
  i: { tarih: "Refund date", belge: "Refund documents", toplam: "Refund total (VAT incl.)", not: "Note", aciklama: "Refunds are on the day and month they were made (the sale's day does not change). They are not in gross sales; net sales = gross sales − refunds, net taxable = taxable − refund taxable." },
  s: { tarih: "Date", belge: "Document no", neden: "Reason", urun: "Product", sku: "SKU", barkod: "Barcode", adet: "Quantity", durum: "Status", uygulandi: "Applied at the till", kasaya: "Completed, going to the till", aciklama: "Completed stock exit documents, on the day they were completed; quantities (values are in the till's stock ledger). Training-mode, cancelled and withdrawn documents are not included." },
  neden: { hasar: "Damaged", kayip: "Lost", tedarikciye_iade: "Returned to supplier", ic_kullanim: "Store use", numune: "Sample", diger: "Other" },
  dosyaAdi: "accounts",
  yok: "No Z reports from the till this month.",
};

const METINLER: Record<SubeDili, Metinler> = { tr: TR, en: EN };

/** Dosyanın dili: şubenin dili (profil), okunmamışsa ülkenin varsayılan dili */
export function dosyaDili(branch: Pick<YabanciAylikVeri["branch"], "country" | "locale">): SubeDili {
  return isSubeDili(branch.locale) ? branch.locale : ulkeOf(branch.country).varsayilanDil;
}

/** Sayı ve tarih biçiminin yereli: dil ülkenin varsayılan diliyse ülkenin yereli (en-KE), değilse dilin kendisi */
function yerelOf(ulke: UlkeBilgisi, dil: SubeDili): string {
  return dil === ulke.varsayilanDil ? ulke.yerel : dil;
}

/** Çalışma kitabının tarih biçimi yerelden: gün, ay ve yılın sırası ve ayracı ("dd/mm/yyyy", "dd.mm.yyyy") */
export function tarihBicimi(yerel: string): string {
  const parts = new Intl.DateTimeFormat(yerel, { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(Date.UTC(2026, 10, 25)));
  const kod: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = { day: "dd", month: "mm", year: "yyyy" };
  return parts.map((p) => (p.type === "literal" ? p.value : (kod[p.type] ?? ""))).join("");
}

/** Çalışma kitabının para biçimi: şubenin kesri (`ondalik` verilirse o) ve para biriminin işareti ("#,##0 \"KES\"") */
export function paraBicimKodu(p: Pick<ParaBicimi, "simge" | "kod">, ondalik: number): string {
  const sayi = `#,##0${ondalik > 0 ? `.${"0".repeat(ondalik)}` : ""}`;
  const isaret = (p.simge || p.kod).replace(/"/g, "");
  return `${sayi} "${isaret}";[Red]-${sayi} "${isaret}"`;
}

/** Dosyanın adı: "accounts-2026-11-nairobi.xlsx" (şubenin dilinde önek) */
export function yabanciAylikDosyaAdi(d: Pick<YabanciAylikVeri, "month" | "branch">): string {
  return `${METINLER[dosyaDili(d.branch)].dosyaAdi}-${d.month}-${d.branch.id.replace(/[^a-z0-9-]/gi, "")}.xlsx`;
}

// ---------------------------------------------------------------------------- Vergi kodları

/** Vergi sütununun anahtarı: kod ve oran birlikte (aynı kod iki oranla gelirse iki sütun, hiçbiri karışmaz) */
const vergiAnahtari = (v: Pick<YabanciVergiSatiri, "code" | "rate">) => `${v.code ?? ""}|${v.rate}`;

interface VergiSutunu {
  key: string;
  code: string | null;
  rate: number;
  etiket: string;
}

/**
 * Dosyanın vergi sütunları: önce ülke tablosundaki kodlar (profilin sırasıyla; ayda hiç satırı olmayan kod da: muhasebeci
 * her kodu görür), sonra verideki öteki kod ve oranlar (oran büyükten küçüğe). Etiket "VAT B 16%", muafta "VAT A exempt"
 */
export function vergiSutunlari(d: Pick<YabanciAylikVeri, "branch" | "days" | "iadeler">): VergiSutunu[] {
  const ulke = ulkeOf(d.branch.country);
  const m = METINLER[dosyaDili(d.branch)];
  const yuzde = (rate: number) => (m === TR ? `%${rate}` : `${rate}%`);
  const out: VergiSutunu[] = [];
  const ekle = (code: string | null, rate: number, muaf: boolean) => {
    const key = vergiAnahtari({ code, rate });
    if (out.some((c) => c.key === key)) return;
    out.push({ key, code, rate, etiket: [m.vergi, code, muaf ? m.muaf : yuzde(rate)].filter(Boolean).join(" ") });
  };
  for (const k of ulke.kod === d.branch.country ? (ulke.vergi?.kodlar ?? []) : []) ekle(k.kod, k.oran, k.muaf === true);
  const veride = [...d.days.flatMap((g) => g.vat ?? []), ...d.iadeler.flatMap((i) => i.vat)].sort((a, b) => b.rate - a.rate || (a.code ?? "").localeCompare(b.code ?? ""));
  for (const v of veride) ekle(v.code, v.rate, false);
  return out;
}

/** Satırların kod (ve oran) başına matrahı ve vergisi */
function vergiToplami(satirlar: readonly YabanciVergiSatiri[], key: string): { base: number; vat: number } {
  const xs = satirlar.filter((v) => vergiAnahtari(v) === key);
  return { base: sumKurus(xs.map((v) => v.base)), vat: sumKurus(xs.map((v) => v.vat)) };
}

// ---------------------------------------------------------------------------- Özet

export interface YabanciAylikOzet {
  days: number;
  receipts: number;
  sales: number;
  discounts: number;
  refunds: number;
  refundCount: number;
  net: number;
  vergi: { key: string; etiket: string; base: number; vat: number; refundBase: number; refundVat: number }[];
  odeme: { key: keyof YabanciOdemeler; sales: number; refunds: number }[];
  vergisizGun: number;
  stokBelge: number;
  stokAdet: number;
}

const ODEME_SIRASI: (keyof YabanciOdemeler)[] = ["cash", "card", "mobile", "other", "mealCard", "online"];

/**
 * Dosyada görünen ödeme sütunları: nakit, kart ve Diğer hep; mobil para şubede açıkken ya da ayda mobil ödeme varken;
 * yemek kartı ve online yalnız ayda tutarı varken (yabancı mağazada bu türler yoksa sütun da yok)
 */
export function odemeSutunlari(d: Pick<YabanciAylikVeri, "days" | "iadeler" | "mobileOn">): (keyof YabanciOdemeler)[] {
  const var_ = (k: keyof YabanciOdemeler) => [...d.days, ...d.iadeler].some((x) => toKurus(x.pay[k]) !== 0);
  return ODEME_SIRASI.filter((k) => k === "cash" || k === "card" || k === "other" || (k === "mobile" ? d.mobileOn || var_(k) : var_(k)));
}

/** Ayın rakam özeti (Özet sayfası ve testler): her toplam satırların kuruşla toplamı */
export function yabanciAylikOzet(d: YabanciAylikVeri): YabanciAylikOzet {
  const sales = sumKurus(d.days.map((g) => g.sales));
  const refunds = sumKurus(d.iadeler.map((i) => i.total));
  const gunVergi = d.days.flatMap((g) => g.vat ?? []);
  const iadeVergi = d.iadeler.flatMap((i) => i.vat);
  return {
    days: d.days.length,
    receipts: d.days.reduce((a, g) => a + g.receipts, 0),
    sales,
    discounts: sumKurus(d.days.map((g) => g.discounts)),
    refunds,
    refundCount: d.iadeler.reduce((a, i) => a + i.count, 0),
    net: sumKurus([sales, -refunds]),
    vergi: vergiSutunlari(d).map((c) => {
      const s = vergiToplami(gunVergi, c.key);
      const r = vergiToplami(iadeVergi, c.key);
      return { key: c.key, etiket: c.etiket, base: s.base, vat: s.vat, refundBase: r.base, refundVat: r.vat };
    }),
    odeme: odemeSutunlari(d).map((k) => ({ key: k, sales: sumKurus(d.days.map((g) => g.pay[k])), refunds: sumKurus(d.iadeler.map((i) => i.pay[k])) })),
    vergisizGun: d.days.filter((g) => g.vat === null).length,
    stokBelge: new Set(d.stok.satirlar.map((x) => x.belge)).size,
    stokAdet: d.stok.satirlar.reduce((a, x) => a + x.adet, 0),
  };
}

// ---------------------------------------------------------------------------- Çalışma kitabı

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_ARGB } };
const TOTAL_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOTAL_ARGB } };
const MUTED: Partial<ExcelJS.Font> = { color: { argb: "FF71717A" } };
const BOLD: Partial<ExcelJS.Font> = { bold: true };

type Col = { key: string; header: string; width?: number; fmt?: string };

/** Başlık satırı (beyaz yazı, koyu zemin) */
function baslikSatiri(ws: ExcelJS.Worksheet, values: (string | null)[], sagaYasla: boolean[]) {
  const h = ws.addRow(values);
  h.height = 30;
  values.forEach((_, i) => {
    const cell = h.getCell(i + 1);
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: "middle", wrapText: true, horizontal: sagaYasla[i] ? "right" : "left" };
  });
  return h;
}

function toplamSatiri(row: ExcelJS.Row, n: number) {
  for (let c = 1; c <= n; c++) {
    const cell = row.getCell(c);
    cell.font = BOLD;
    cell.fill = TOTAL_FILL;
  }
}

/** Tablo sayfası: başlık, boş satır, sütun başlıkları (donuk, sayfa başına yazılır) */
function tabloSayfasi(wb: ExcelJS.Workbook, name: string, cols: Col[], title: string) {
  const ws = wb.addWorksheet(name, {
    views: [{ state: "frozen", ySplit: 3 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = cols.map((c) => ({ key: c.key, width: c.width ?? 14, style: c.fmt ? { numFmt: c.fmt } : {} }));
  ws.addRow([title]).font = { bold: true, size: 13, color: { argb: HEADER_ARGB } };
  ws.addRow([]);
  baslikSatiri(
    ws,
    cols.map((c) => c.header),
    cols.map((c) => Boolean(c.fmt)),
  );
  ws.pageSetup.printTitlesRow = "3:3";
  return ws;
}

/** Sütun genişliklerini başlık ve veri satırlarına göre açar (en çok 48; altındaki açıklama satırları sayılmaz) */
function genislet(ws: ExcelJS.Worksheet, n: number) {
  for (let c = 1; c <= n; c++) {
    const col = ws.getColumn(c);
    let need = 0;
    col.eachCell({ includeEmpty: false }, (cell, row) => {
      if (row >= 3) need = Math.max(need, cellWidth(cell));
    });
    if (need + 2 > (col.width ?? 10)) col.width = Math.min(need + 2, 48);
  }
}

/**
 * Yabancı şubenin aylık muhasebe dosyası: Özet, Günlük satış, Önceki gün iadeleri, Stok çıkışları (sekmeler hep var; boşken
 * sayfa bunu açıkça yazar). Tarihler tarih hücresi (şubenin yerelinin sırasıyla), tutarlar şubenin para birimiyle biçimli
 * sayı: satış ve ödemeler şubenin kesriyle, matrah ve vergi iki ondalıkla (kasanın vergi dökümü iki ondalıklıdır).
 * Para birimi panelce tanınmıyorsa dosya kurulmaz (tutar "—" ya da başka işaretle yazılmaz)
 */
export function buildYabanciAylikWorkbook(d: YabanciAylikVeri): ExcelJS.Workbook {
  const para = paraBicimi(d.branch.currency);
  if (!para.bilinen) throw new Error(`Şubenin para birimi tanınmıyor (${d.branch.currency || "boş"}): dosya kurulmaz`);
  const ulke = ulkeOf(d.branch.country);
  const dil = dosyaDili(d.branch);
  const m = METINLER[dil];
  const yerel = yerelOf(ulke, dil);
  const DATE = tarihBicimi(yerel);
  const MONEY = paraBicimKodu(para, para.kesir);
  const TAX = paraBicimKodu(para, Math.max(para.kesir, 2));
  const ayAdi = new Intl.DateTimeFormat(yerel, { timeZone: "UTC", month: "long", year: "numeric" }).format(excelDate(`${d.month}-01`));
  const an = new Intl.DateTimeFormat(yerel, { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d.createdAt);
  const s = yabanciAylikOzet(d);
  const vergiler = vergiSutunlari(d);
  const odemeler = odemeSutunlari(d);
  const mobilAdi = d.mobileNames.length ? `${m.odeme.mobile} (${d.mobileNames.join(", ")})` : m.odeme.mobile;
  const gunAdi = (g: string) => new Intl.DateTimeFormat(yerel, { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }).format(excelDate(g));
  const denemeNotu = d.deneme ? m.deneme(d.deneme.gun, d.deneme.gecisGunu && gunAdi(d.deneme.gecisGunu)) : null;
  const odemeAdi = (k: keyof YabanciOdemeler) => (k === "mobile" ? mobilAdi : m.odeme[k]);

  const wb = new ExcelJS.Workbook();
  wb.creator = markaAdi("asil", dil);
  wb.created = d.createdAt;

  // ---------------------------------------------------------------- Özet
  const ov = wb.addWorksheet(m.sayfa.ozet, { pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ov.columns = [{ width: 34 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
  ov.addRow([`${m.baslik(d.branch.name, ayAdi)}${d.ayBitmedi ? ` · ${m.ayBitmedi}` : ""}`]).font = { bold: true, size: 16, color: { argb: HEADER_ARGB } };
  ov.addRow([m.olusturma(an, para.kod, ulke.kod === d.branch.country ? ulke.ad[dil] : d.branch.country)]).font = MUTED;
  ov.addRow([m.kaynak]).font = MUTED;
  ov.addRow([]);
  const bolum = (t: string) => {
    ov.addRow([]);
    ov.addRow([t]).font = { bold: true, size: 12, color: { argb: HEADER_ARGB } };
  };
  const satir = (label: string, value: number, fmt?: string, note = "") => {
    const r = ov.addRow([label, value, note]);
    if (fmt) r.getCell(2).numFmt = fmt;
    r.getCell(3).font = MUTED;
    return r;
  };
  bolum(m.bolum.satis);
  satir(m.gun, s.days);
  satir(m.fis, s.receipts);
  satir(m.brut, s.sales, MONEY, m.brutNot);
  satir(m.indirim, s.discounts, MONEY);
  satir(m.iadeToplam, s.refunds, MONEY);
  satir(m.netSatis, s.net, MONEY, m.netSatisNot).font = BOLD;
  if (denemeNotu) ov.addRow([denemeNotu]).font = MUTED;

  bolum(m.bolum.vergi);
  const vb = m.vergiBaslik;
  baslikSatiri(ov, [vb.kod, vb.matrah, vb.vergi, vb.iadeMatrah, vb.iadeVergi, vb.netMatrah, vb.netVergi], [false, true, true, true, true, true, true]);
  for (const v of s.vergi) {
    const r = ov.addRow([v.etiket, v.base, v.vat, v.refundBase, v.refundVat, sumKurus([v.base, -v.refundBase]), sumKurus([v.vat, -v.refundVat])]);
    for (let c = 2; c <= 7; c++) r.getCell(c).numFmt = TAX;
  }
  const vt = (k: "base" | "vat" | "refundBase" | "refundVat") => sumKurus(s.vergi.map((v) => v[k]));
  const vtRow = ov.addRow([m.toplam, vt("base"), vt("vat"), vt("refundBase"), vt("refundVat"), sumKurus([vt("base"), -vt("refundBase")]), sumKurus([vt("vat"), -vt("refundVat")])]);
  for (let c = 2; c <= 7; c++) vtRow.getCell(c).numFmt = TAX;
  toplamSatiri(vtRow, 7);
  if (s.vergisizGun) ov.addRow([m.vergisizGun(s.vergisizGun)]).font = MUTED;

  bolum(m.bolum.odeme);
  const ob = m.odemeBaslik;
  baslikSatiri(ov, [ob.tur, ob.satis, ob.iade, ob.net], [false, true, true, true]);
  for (const o of s.odeme) {
    const r = ov.addRow([odemeAdi(o.key), o.sales, o.refunds, sumKurus([o.sales, -o.refunds])]);
    for (let c = 2; c <= 4; c++) r.getCell(c).numFmt = MONEY;
  }
  const os = sumKurus(s.odeme.map((o) => o.sales));
  const oi = sumKurus(s.odeme.map((o) => o.refunds));
  const otRow = ov.addRow([m.toplam, os, oi, sumKurus([os, -oi])]);
  for (let c = 2; c <= 4; c++) otRow.getCell(c).numFmt = MONEY;
  toplamSatiri(otRow, 4);
  if (d.days.some((g) => g.mobileOver)) ov.addRow([`${m.mobilFazla}.`]).font = MUTED;
  if (d.iadeOkunamadi.length) ov.addRow([m.iadeOkunamadi(d.iadeOkunamadi.map((g) => new Intl.DateTimeFormat(yerel, { timeZone: "UTC" }).format(excelDate(g))).join(", "))]).font = MUTED;

  bolum(m.bolum.stok);
  ov.addRow([d.stok.satirlar.length ? m.stokOzet(s.stokBelge, s.stokAdet) : d.stok.acik ? m.stokYok : m.stokKapali]);

  // ---------------------------------------------------------------- Günlük satış
  const gCols: Col[] = [
    { key: "date", header: m.g.tarih, width: 12, fmt: DATE },
    { key: "zNo", header: m.g.zNo, width: 8 },
    { key: "receipts", header: m.g.fis, width: 8 },
    { key: "sales", header: m.g.brut, fmt: MONEY },
    ...vergiler.flatMap((v) => [
      { key: `b:${v.key}`, header: m.g.matrah(v.etiket), fmt: TAX },
      { key: `v:${v.key}`, header: m.g.vergiS(v.etiket), fmt: TAX },
    ]),
    { key: "base", header: m.g.matrahT, fmt: TAX },
    { key: "vat", header: m.g.vergiT, fmt: TAX },
    ...odemeler.map((k) => ({ key: `p:${k}`, header: odemeAdi(k), fmt: MONEY })),
    { key: "note", header: m.g.not, width: 36 },
  ];
  const gs = tabloSayfasi(wb, m.sayfa.gunluk, gCols, `${d.branch.name} · ${m.sayfa.gunluk} · ${ayAdi}`);
  for (const g of d.days) {
    const row: Record<string, unknown> = { date: excelDate(g.date), zNo: g.zNo, receipts: g.receipts, sales: g.sales };
    if (g.vat) {
      for (const v of vergiler) {
        const t = vergiToplami(g.vat, v.key);
        row[`b:${v.key}`] = t.base;
        row[`v:${v.key}`] = t.vat;
      }
      row.base = sumKurus(g.vat.map((v) => v.base));
      row.vat = sumKurus(g.vat.map((v) => v.vat));
    }
    for (const k of odemeler) row[`p:${k}`] = g.pay[k];
    row.note = [g.vat ? null : m.vergisizNot, g.mobileOver ? m.mobilFazla : null].filter(Boolean).join(" · ");
    gs.addRow(row);
  }
  if (d.days.length) {
    gs.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + d.days.length, column: gCols.length } };
    const t: Record<string, unknown> = { date: m.toplam, receipts: s.receipts, sales: s.sales };
    for (const v of s.vergi) {
      t[`b:${v.key}`] = v.base;
      t[`v:${v.key}`] = v.vat;
    }
    t.base = sumKurus(s.vergi.map((v) => v.base));
    t.vat = sumKurus(s.vergi.map((v) => v.vat));
    for (const o of s.odeme) t[`p:${o.key}`] = o.sales;
    toplamSatiri(gs.addRow(t), gCols.length);
  }
  genislet(gs, gCols.length);
  if (!d.days.length && !denemeNotu) gs.addRow({ date: m.yok }).font = MUTED;
  if (denemeNotu) gs.addRow({ date: denemeNotu }).font = MUTED;

  // ---------------------------------------------------------------- Önceki gün iadeleri
  const iCols: Col[] = [
    { key: "date", header: m.i.tarih, width: 12, fmt: DATE },
    { key: "count", header: m.i.belge, width: 10 },
    { key: "total", header: m.i.toplam, fmt: MONEY },
    ...odemeler.map((k) => ({ key: `p:${k}`, header: odemeAdi(k), fmt: MONEY })),
    ...vergiler.flatMap((v) => [
      { key: `b:${v.key}`, header: m.g.matrah(v.etiket), fmt: TAX },
      { key: `v:${v.key}`, header: m.g.vergiS(v.etiket), fmt: TAX },
    ]),
  ];
  const is = tabloSayfasi(wb, m.sayfa.iade, iCols, `${d.branch.name} · ${m.sayfa.iade} · ${ayAdi}`);
  for (const i of d.iadeler) {
    const row: Record<string, unknown> = { date: excelDate(i.date), count: i.count, total: i.total };
    for (const k of odemeler) row[`p:${k}`] = i.pay[k];
    for (const v of vergiler) {
      const t = vergiToplami(i.vat, v.key);
      row[`b:${v.key}`] = t.base;
      row[`v:${v.key}`] = t.vat;
    }
    is.addRow(row);
  }
  if (d.iadeler.length) {
    is.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + d.iadeler.length, column: iCols.length } };
    const t: Record<string, unknown> = { date: m.toplam, count: s.refundCount, total: s.refunds };
    for (const o of s.odeme) t[`p:${o.key}`] = o.refunds;
    for (const v of s.vergi) {
      t[`b:${v.key}`] = v.refundBase;
      t[`v:${v.key}`] = v.refundVat;
    }
    toplamSatiri(is.addRow(t), iCols.length);
  }
  genislet(is, iCols.length);
  if (!d.iadeler.length) is.addRow({ date: m.iadeYok }).font = MUTED;
  if (d.iadeOkunamadi.length) is.addRow({ date: m.iadeOkunamadi(d.iadeOkunamadi.map((g) => new Intl.DateTimeFormat(yerel, { timeZone: "UTC" }).format(excelDate(g))).join(", ")) }).font = MUTED;
  is.addRow([]);
  is.addRow({ date: m.i.aciklama }).font = MUTED;

  // ---------------------------------------------------------------- Stok çıkışları
  const sCols: Col[] = [
    { key: "date", header: m.s.tarih, width: 12, fmt: DATE },
    { key: "belge", header: m.s.belge, width: 10 },
    { key: "neden", header: m.s.neden, width: 22 },
    { key: "urun", header: m.s.urun, width: 36 },
    { key: "sku", header: m.s.sku, width: 14 },
    { key: "barkod", header: m.s.barkod, width: 16 },
    { key: "adet", header: m.s.adet, width: 10, fmt: "#,##0" },
    { key: "durum", header: m.s.durum, width: 24 },
  ];
  const ss = tabloSayfasi(wb, m.sayfa.stok, sCols, `${d.branch.name} · ${m.sayfa.stok} · ${ayAdi}`);
  for (const x of d.stok.satirlar) {
    ss.addRow({
      date: excelDate(x.date),
      belge: x.belge,
      neden: x.neden ? (m.neden[x.neden] ?? x.neden) : "",
      urun: x.urun,
      sku: x.sku ?? "",
      barkod: x.barkod ?? "",
      adet: x.adet,
      durum: x.uygulandi ? m.s.uygulandi : m.s.kasaya,
    });
  }
  if (d.stok.satirlar.length) {
    ss.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + d.stok.satirlar.length, column: sCols.length } };
    toplamSatiri(ss.addRow({ date: m.toplam, adet: s.stokAdet }), sCols.length);
  }
  genislet(ss, sCols.length);
  if (!d.stok.satirlar.length) ss.addRow({ date: d.stok.acik ? m.stokYok : m.stokKapali }).font = MUTED;
  ss.addRow([]);
  ss.addRow({ date: m.s.aciklama }).font = MUTED;

  for (const ws of wb.worksheets) {
    ws.headerFooter.oddHeader = `&L&B${d.branch.name.replace(/&/g, "&&")}&B&C${ws.name}&R${ayAdi}`;
    ws.headerFooter.oddFooter = `&L${an}&R&P / &N`;
  }
  return wb;
}
