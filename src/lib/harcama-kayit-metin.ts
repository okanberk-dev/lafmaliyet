import { FIXED_ESTIMATE_DESCRIPTION } from "./constants";
import type { Dil } from "./dil";
import { gomuluCevir } from "./dil/geri-oku";
import { katalog } from "./dil/katalog";
import { longDateTR } from "./reminders";
import { uzunGunKalibi, uzunGunOku } from "./uzun-gun";

/**
 * Panelin harcamaya kendi yazdığı sözler. Açıklama: sabit gider aylık girişe çevrilince (src/server/actions/expenses.ts ›
 * convertFixedToMonthly). Not: harcamanın nereden geldiği (kasadan çıkan src/server/cash-outs/write.ts, AsilPOS'un şirket kartı
 * src/server/asilpos/card-expenses.ts, faturasız alım src/server/cari/entries.ts)
 */
export const harcamaKayitMetin = katalog("harcama kaydı", {
  tr: {
    tahmini: FIXED_ESTIMATE_DESCRIPTION,
    tablodan: "Gelir-gider tablosundan aktarıldı",
    tablodanNotlu: (not: string) => `Gelir-gider tablosundan · ${not}`,
    kasadan: (gun: string) => `Kasadan · ${gun}`,
    sirketKarti: (gun: string) => `Şirket kartı · AsilPOS · ${gun}`,
    faturasizAlim: "Cari · faturasız",
  },
  en: {
    tahmini: "The fixed expense’s amount excl. VAT (an estimate): write the amount you paid",
    tablodan: "Moved from the Income & expenses table",
    tablodanNotlu: (not) => `From the Income & expenses table · ${not}`,
    kasadan: (gun) => `From the till · ${gun}`,
    sirketKarti: (gun) => `Company card · AsilPOS · ${gun}`,
    faturasizAlim: "Supplier account · without invoice",
  },
});

// Panelin sözü metnin neresindeyse çevrilir, kişinin önüne ve ardına yazdığı olduğu gibi kalır: kutuda gösterilen İngilizce söze
// ekleme yapılınca da kayda söz Türkçesiyle, ekleme yazıldığı gibi döner

function aciklamaCevir(metin: string, kaynak: Dil, hedef: Dil): string {
  const [k, h] = [harcamaKayitMetin(kaynak), harcamaKayitMetin(hedef)];
  const ciftler = [
    [k.tahmini, h.tahmini],
    [k.tablodan, h.tablodan],
    [k.tablodanNotlu(""), h.tablodanNotlu("")],
  ];
  return ciftler.reduce((x, [a, b]) => x.replaceAll(a, () => b), metin);
}

/** Kayıttaki açıklama okuyanın dilinde (docs/DIL.md › Saklanan metin); kişinin yazdığı olduğu gibi */
export const kayitliAciklama = (metin: string, dil: Dil = "tr"): string => (dil === "en" ? aciklamaCevir(metin, "tr", "en") : metin);

/** Kutudaki yazım kayda dönerken: panelin cümlesi yeniden Türkçe (nakit planı tahmini kaydı bu metinden tanır) */
export const saklananAciklama = (metin: string, dil: Dil = "tr"): string => (dil === "en" ? aciklamaCevir(metin, "en", "tr") : metin);

function notCevir(metin: string, kaynak: Dil, hedef: Dil): string {
  const [k, h] = [harcamaKayitMetin(kaynak), harcamaKayitMetin(hedef)];
  const gunCevir = (yazim: string) => {
    const gun = uzunGunOku(yazim, kaynak);
    return gun && longDateTR(gun, hedef);
  };
  return (["kasadan", "sirketKarti"] as const).reduce((x, ad) => gomuluCevir(k[ad], h[ad], uzunGunKalibi(kaynak), gunCevir, x), metin.replaceAll(k.faturasizAlim, () => h.faturasizAlim));
}

/** Harcamanın notu okuyanın dilinde: yalnız panelin yazdığı kaynak ("Kasadan · 21 Ekim Çarşamba"); kişinin yazdığı ve eklediği olduğu gibi */
export const kayitliNot = (metin: string, dil: Dil = "tr"): string => (dil === "en" ? notCevir(metin, "tr", "en") : metin);

/** Not kutusundaki yazım kayda dönerken: panelin cümlesi yeniden Türkçe */
export const saklananNot = (metin: string, dil: Dil = "tr"): string => (dil === "en" ? notCevir(metin, "en", "tr") : metin);

/**
 * Panelin kendi açtığı kategorilerin adı (geçişler drizzle/0011_aylik_harcamalar.sql ve 0090_temizlik_sarf.sql). Kayıtta
 * Türkçe durur: karşılaştırmalar (src/server/data/cari.ts › NAKIT_MALZEME), kasa ve raporların Türkçesi ona bakar
 */
export const kategoriAdiMetin = katalog("harcama kategorisi", {
  tr: {
    nakitMalzeme: "Nakit malzeme alımı",
    bakimOnarim: "Bakım & onarım",
    faturaDisi: "Diğer fatura dışı",
    temizlikSarf: "Temizlik & sarf malzemesi",
  },
  en: {
    nakitMalzeme: "Cash purchases of supplies",
    bakimOnarim: "Maintenance & repairs",
    faturaDisi: "Other without an invoice",
    temizlikSarf: "Cleaning & consumables",
  },
});

const KATEGORI_ADLARI = Object.keys(kategoriAdiMetin.tr) as (keyof typeof kategoriAdiMetin.tr)[];
const KATEGORI_EN: ReadonlyMap<string, string> = new Map(KATEGORI_ADLARI.map((k) => [kategoriAdiMetin.tr[k], kategoriAdiMetin.en[k]]));
const KATEGORI_SATIRI_EN: ReadonlyMap<string, string> = new Map([...KATEGORI_EN].map(([ad, en]) => [ad.toLocaleUpperCase("tr-TR"), en]));

/** Panelin kendi açtığı kategori mi: kayıttaki adı harfi harfine; kişinin yazdığı ya da değiştirdiği ad değil */
export const panelinKategorisi = (ad: string): boolean => KATEGORI_EN.has(ad);

/** Harcama kategorisinin adı okuyanın dilinde: yalnız panelin açtığı ad, harfi harfine; kişinin yazdığı ya da değiştirdiği ad olduğu gibi */
export const kayitliKategori = (ad: string, dil: Dil = "tr"): string => (dil === "en" ? (KATEGORI_EN.get(ad) ?? ad) : ad);

/** Gelir-gider motorunun büyük harfli satır adından (src/lib/calc/engine/model-gelir-gider-satirlari.ts › expenseRows); panelin açtığı ad değilse null */
export const kategoriSatiriEN = (satir: string): string | null => KATEGORI_SATIRI_EN.get(satir) ?? null;

/** Kategori penceresinden kayda dönen ad: gösterilen ad değiştirilmediyse kayıttaki kalır, değiştirildiyse yazılan */
export const saklananKategori = (yazim: string, kayittaki: string | undefined, dil: Dil = "tr"): string =>
  kayittaki !== undefined && yazim.trim() === kayitliKategori(kayittaki, dil) ? kayittaki : yazim;
