/**
 * Şube ayarlarının paylaşılan sözleri: "Diğer şubeyle aynı" seçiminin ve şubeyi kapatmanın retleri, kartın durum çipi, ayar
 * gruplarının ve cihazların adı (rules.ts, groups.ts, src/server/branch-settings.ts). Kayda ve işlem geçmişine Türkçe ad
 * (groups.ts `label`) yazılır; çevrilen ad yalnız gösterilir
 */

import type { Dil } from "@/lib/dil";
import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const subeAyariMetin = katalog("şube ayarı", {
  tr: {
    kendiAyari: "Kendi ayarı",
    ileAyni: (sube: string) => `${sube} ile aynı`,
    kapatRet: (subeler: string, grup: string, sube: string) => `${subeler}, ${grup} için ${sube} şubesinin ayarını kullanıyor; önce Şube ayarları'ndan ayırın`,
    kapatRetBag: (kim: string, sube: string) => `${kim} bir ayarında ${sube} şubesini kullanıyor; önce Şube ayarları'ndan ayırın`,
    cihazTurkiye: (cihaz: string) => `${cihaz} Türkiye'deki şubelerin yazarkasası; bu şubede "Başka bir cihaz" seçin`,
    taban: { tamSayi: "Tam sayı yazın", enAz: (n: number) => `En az ${n}`, cokBuyuk: "Çok büyük" },
    bagRet: {
      bagsizGrup: (grup: string) => `${grup} şube başına tutulur; başka şubeyle aynı seçilemez`,
      kendisi: "Şube kendisiyle aynı seçilemez",
      anaAyar: (sube: string) => `${sube} öbür şubelerin bağlandığı ana ayardır; başka şubeye bağlanamaz`,
      acikDegil: "Bağlanacak şube açık bir şube olmalı",
      hedefBagli: (sube: string) => `${sube} de başka şubenin ayarını kullanıyor; doğrudan o şubeyi seçin`,
      bagliVar: (subeler: string) => `${subeler} bu şubenin ayarını kullanıyor; önce onu ayırın`,
      parasutYok: (sube: string) => `${sube} şubesinde Paraşüt kullanılmıyor (Türkiye'deki şubelerde)`,
      komisyonYok: (sube: string) => `${sube} şubesinde komisyon ve yemek kartı kullanılmıyor (Türkiye'deki kafelerde)`,
    },
  },
  en: {
    kendiAyari: "Own setting",
    ileAyni: (sube) => `Same as ${sube}`,
    kapatRet: (subeler, grup, sube) => `${subeler}: the ${grup} setting comes from ${sube}; separate it in Branch settings first`,
    kapatRetBag: (kim, sube) => `${kim} takes one of its settings from ${sube}; separate it in Branch settings first`,
    cihazTurkiye: (cihaz) => `${cihaz} is a cash register for branches in Turkey; choose “Another device” for this branch`,
    taban: { tamSayi: "Enter a whole number", enAz: (n) => `At least ${n}`, cokBuyuk: "Too large" },
    bagRet: {
      bagsizGrup: (grup) => `${grup}: kept for each branch on its own; it can’t be the same as another branch`,
      kendisi: "A branch can’t be the same as itself",
      anaAyar: (sube) => `${sube} holds the main setting the other branches use; it can’t use another branch’s setting`,
      acikDegil: "Choose a branch that is open",
      hedefBagli: (sube) => `${sube} also uses another branch’s setting; choose that branch directly`,
      bagliVar: (subeler) => `This branch’s setting is also used by ${subeler}; separate it first`,
      parasutYok: (sube) => `Paraşüt is not used in ${sube} (only in branches in Turkey)`,
      komisyonYok: (sube) => `Commission and meal cards are not used in ${sube} (only in cafes in Turkey)`,
    },
  },
});
hatalariKaydet(subeAyariMetin);

/** Grubun adının İngilizcesi (Türkçesi groups.ts `label`); listede olmayan grup kayıtlı adıyla yazılır */
const GRUP_EN: Readonly<Record<string, string>> = {
  "kasa.rapor": "Cash report recipients",
  "kasa.calisan": "Staff end-of-day email",
  parasut: "Paraşüt account",
  komisyon: "Commission and meal card channels",
  "isletme.takvim": "Working calendar",
  modpos: "Monthly backup of the old till",
  "pos.asilpos": "AsilPOS connection and switch-over day",
  "kasa.cihaz": "Card terminal and cash register",
  "kasa.kor": "Blind count",
  "vardiya.hazir": "Shift presets",
  "pos.menu": "Menu source",
  "stok.defter": "Stock from invoices",
  "sube.kimlik": "Business name and receipt",
  "magaza.kdv": "The store’s VAT",
  "magaza.az-kalan": "The store’s low-stock threshold",
  "ozet.taban": "Weekly summary minimum",
  // Bütün şubelerde ortak ayarlar (groups.ts SHARED_FOR_NOW)
  "uyari.saatleri": "Alert sound hours (09:00–01:00)",
  "kontrol.saatleri": "Checklist reminder times",
};

/** Kasa cihazının İngilizcesi (Türkçesi groups.ts TILL_DEVICES); listede olmayan (Pavo, TokenX) ürün adıdır */
export const CIHAZ_EN: Readonly<Record<string, string>> = { tokenkablo: "Beko (Token, wired)", diger: "Another device" };

export const ayarGrubuAdi = (grup: { id?: string; label: string }, dil: Dil = "tr"): string => (dil === "en" && grup.id && GRUP_EN[grup.id]) || grup.label;

/** Cümle içinde: "kasa raporu alıcıları", "cash report recipients" */
export const ayarGrubuCumlede = (grup: { id?: string; label: string }, dil: Dil = "tr"): string => {
  const ad = ayarGrubuAdi(grup, dil);
  if (dil === "tr") return ad.toLocaleLowerCase("tr-TR");
  return ad.startsWith("Paraşüt") ? ad : ad.charAt(0).toLowerCase() + ad.slice(1);
};
