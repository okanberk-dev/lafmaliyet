/**
 * Ayar kaydının sözleri (src/server/actions/settings.ts, src/server/setting-versions.ts): değişen ayarın adı ve değeri, geri
 * alma ve kaldırma satırı, retler. İşlem geçmişine her zaman Türkçesi yazılır; kaydeden kişiye kendi dilindeki gösterilir
 */

import type { Dil } from "./dil";
import { hatalariKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";
import { ortakBicim } from "./dil/ortak-bicim";

export const ayarKaydiMetin = katalog("ayar kaydı", {
  tr: {
    ad: {
      kdv: "Satış KDV",
      kdvHizmet: "Hizmet satışı KDV",
      komisyon: "POS komisyonu",
      kartOrani: "Kartlı satış oranı",
      hedefMaliyet: "Hedef maliyet oranı",
      fire: "Fire payı",
      shotTek: "Tek shot (gr)",
      shotCift: "Çift shot (gr)",
      pompa: "Şurup pompası (ml)",
      pompaPure: "Püre pompası (ml)",
      potGr: "Filtre kahve pot (gr)",
      potMl: "Pottan çıkan (ml)",
      dondurmaTop: "Dondurma topu (ml)",
      tkGr: "Türk kahvesi (gr)",
      mealCardDaily: "Yemek kartı günlük (₺)",
      mealCardDays: "Yemek kartı ayda gün",
      alisKdvAmbalaj: "Ambalajın alış KDV'si",
      alisKdvGida: "Gıdanın alış KDV'si",
      fireExcludesPackaging: "Fire ambalaja uygulanmasın",
      publicMenu: "QR menü yayında",
    },
    otomatik: "otomatik",
    evet: "evet",
    hayir: "hayır",
    degisti: (ad: string, once: string, sonra: string) => `${ad}: ${once} → ${sonra}`,
    stok: (once: string, sonra: string) => `Stok değerleme: ${once} → ${sonra}`,
    fifo: (ay: string) => `FIFO, başlangıç ${ay}`,
    fifoKapali: "ay sonu fiyatı (FIFO kapalı)",
    geriAlindi: (degisiklik: string) => `Geri alındı: ${degisiklik}`,
    kaldirildi: (ad: string, ay: string, deger: string, gecerli: string) => `${ad}: ${ay} değişikliği (${deger}) kaldırıldı, ${gecerli} geçerli`,
  },
  en: {
    ad: {
      kdv: "VAT on sales",
      kdvHizmet: "VAT on service sales",
      komisyon: "POS commission",
      kartOrani: "Share of card sales",
      hedefMaliyet: "Target cost ratio",
      fire: "Wastage allowance",
      shotTek: "Single shot (g)",
      shotCift: "Double shot (g)",
      pompa: "Syrup pump (ml)",
      pompaPure: "Purée pump (ml)",
      potGr: "Filter coffee pot (g)",
      potMl: "Coffee per pot (ml)",
      dondurmaTop: "Ice cream scoop (ml)",
      tkGr: "Turkish coffee (g)",
      mealCardDaily: "Meal card per day (₺)",
      mealCardDays: "Meal card days per month",
      alisKdvAmbalaj: "Purchase VAT on packaging",
      alisKdvGida: "Purchase VAT on food",
      fireExcludesPackaging: "Packaging left out of wastage",
      publicMenu: "QR menu published",
    },
    otomatik: "automatic",
    evet: "yes",
    hayir: "no",
    degisti: (ad, once, sonra) => `${ad}: ${once} → ${sonra}`,
    stok: (once, sonra) => `Stock valuation: ${once} → ${sonra}`,
    fifo: (ay) => `FIFO, starting ${ay}`,
    fifoKapali: "month-end price (FIFO off)",
    geriAlindi: (degisiklik) => `Undone: ${degisiklik}`,
    kaldirildi: (ad, ay, deger, gecerli) => `${ad}: the change of ${ay} (${deger}) was removed; it is ${gecerli} again`,
  },
});

/** Ayarın kaydedilmeme nedenleri; kapalı ayınkiler month-settings-metin.ts'te */
export const ayarKaydiHata = katalog("ayar kaydı hatası", {
  tr: {
    hedefSifir: "Hedef maliyet oranı 0'dan büyük olmalı",
    potSifir: "Pottan çıkan miktar 0'dan büyük olmalı",
    surumTam: "Sürüm tam sayı olmalı",
    gecersizAyar: "Geçersiz ayar",
    baslangicKaldirilamaz: "Başlangıç değeri kaldırılamaz; değiştirmek için yeni bir değer girin.",
    kapaliAyKaldirma: (ay: string) => `${ay} kapalı: kaldırmak kapalı ayın rakamını değiştirirdi. Önce dönemi açın (Ayarlar › Dönem kapanışı).`,
  },
  en: {
    hedefSifir: "The target cost ratio must be greater than 0",
    potSifir: "The coffee per pot must be greater than 0",
    surumTam: "The version must be a whole number",
    gecersizAyar: "This setting isn’t valid",
    baslangicKaldirilamaz: "The starting value can’t be removed; enter a new value to change it.",
    kapaliAyKaldirma: (ay) => `${ay} is closed: removing this would alter the figures of a closed month. Reopen the period first (Settings › Period closing).`,
  },
});
hatalariKaydet(ayarKaydiHata);

/** Değeri yüzde olan ayarlar ("%10 → %20") */
const YUZDELER: ReadonlySet<string> = new Set(["kdv", "kdvHizmet", "komisyon", "kartOrani", "hedefMaliyet", "fire", "alisKdvAmbalaj", "alisKdvGida"]);

/** Ayarın değeri işlem geçmişinde ve bildirimde: "%19,75", "1.250,5", "evet" */
export function ayarDegeri(key: string, value: unknown, dil: Dil = "tr"): string {
  const m = ayarKaydiMetin(dil);
  if (value === null || value === undefined) return m.otomatik;
  if (typeof value === "boolean") return value ? m.evet : m.hayir;
  if (typeof value !== "number") return String(value);
  const n = (v: number, hane: number) => (dil === "en" ? ortakBicim(dil).num(v, hane) : v.toLocaleString("tr-TR", { maximumFractionDigits: hane }));
  if (!YUZDELER.has(key)) return n(value, 2);
  return dil === "en" ? `${n(value * 100, 4)}%` : `%${n(value * 100, 4)}`;
}

/** Ayarın adı; listede olmayan anahtar olduğu gibi */
export const ayarAdi = (key: string, dil: Dil = "tr"): string => (ayarKaydiMetin(dil).ad as Partial<Record<string, string>>)[key] ?? key;
