/** "Diğer şubeyle aynı" seçiminin retleri ve ayar gruplarının cümle içindeki adı (rules.ts, src/server/branch-settings.ts) */

import type { Dil } from "@/lib/dil";
import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const subeAyariMetin = katalog("şube ayarı", {
  tr: {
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
};

export const ayarGrubuAdi = (grup: { id?: string; label: string }, dil: Dil = "tr"): string => (dil === "en" && grup.id && GRUP_EN[grup.id]) || grup.label;

/** Cümle içinde: "kasa raporu alıcıları", "cash report recipients" */
export const ayarGrubuCumlede = (grup: { id?: string; label: string }, dil: Dil = "tr"): string => {
  const ad = ayarGrubuAdi(grup, dil);
  if (dil === "tr") return ad.toLocaleLowerCase("tr-TR");
  return ad.startsWith("Paraşüt") ? ad : ad.charAt(0).toLowerCase() + ad.slice(1);
};
