/** Yönetim konsoluna taşınan işin yerindeki cümle ve bağlantı (konsol-notu.tsx) ve şube eklemenin eski adresi (/panel/sube-ekleme) */

import { katalog } from "@/lib/dil/katalog";
import { yoneticiHataMetin } from "@/lib/yonetici-metin";

export const konsolNotuMetin = katalog("konsol notu", {
  tr: {
    yapilir: yoneticiHataMetin.tr.konsoldaYapilir,
    ac: "Yönetim konsolunu aç",
    subeEkleme: "Şube ekleme",
    subeEklemeAciklama: "Şube ekleme ve kasa kurulumu Yönetim konsolunda yapılır.",
  },
  en: {
    yapilir: yoneticiHataMetin.en.konsoldaYapilir,
    ac: "Open the Management console",
    subeEkleme: "Add a branch",
    subeEklemeAciklama: "Branches are added and tills are set up in the Management console.",
  },
});
