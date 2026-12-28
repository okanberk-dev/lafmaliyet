/**
 * Yeni bölümün metinleri, şubenin diline göre (docs/MAGAZA-STOK.md › Bölüm adları): sayım açarken, sayarken, kamera penceresinde
 * ve mal kabulde aynı seçim. Adın hata cümleleri ./depo-bolumu-metin.ts'tedir. Cümlelerde sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil
 */

import { katalog } from "../dil/katalog";

/** Üç ve daha çok numara arasız sıralı: "1–4" yazılır */
const ardisik = (n: readonly number[]) => n.length > 2 && n.at(-1)! - n[0] === n.length - 1;
const liste = (yerel: string, l: string[]) => new Intl.ListFormat(yerel, { type: "conjunction" }).format(l);

export interface BolumAdiMetinleri {
  /** Sistemin verdiği ad (./bolum-numarasi.ts) */
  numarali: (n: number) => string;
  /** Listenin altındaki tek düğme */
  yeniEkle: (ad: string) => string;
  /** Bölümü olmayan yerde hazır bölümlerin üstünde */
  bolumYok: string;
  /** Toplanmamış eski sayımların alacağı numaralar, küçükten büyüğe: neden 1'den başlamadığı */
  ayrilan: (...n: number[]) => string;
  /** Seçilen numaranın bölümü kayıtlı, adı sonradan değişmiş */
  zatenVar: (ad: string) => string;
  eklendi: (ad: string) => string;
  /** Bölüm listesi açıkken okutuldu */
  onceSec: string;
  /** Okutma yapılmayan sayfada (bölümler, toplama) ad kutusunda okutuldu */
  kodAlinmadi: string;
  /** Bağlantı yok ya da yanıt gelmedi; ad okutmalarla gider */
  sonraGider: (ad: string) => string;
}

export const bolumAdiMetinleri = katalog<BolumAdiMetinleri>("bölüm adı", {
  tr: {
    numarali: (n) => `${n}. bölüm`,
    yeniEkle: (ad) => `Yeni bölüm ekle: ${ad}`,
    bolumYok: "Burada henüz bölüm yok: her ayrı yer için bir bölüm seçin",
    ayrilan: (...n) => `${ardisik(n) ? `${n[0]}–${n.at(-1)}.` : liste("tr", n.map((x) => `${x}.`))} bölüm henüz toplanmamış önceki sayımlara ayrıldı`,
    zatenVar: (ad) => `“${ad}” zaten var, seçildi`,
    eklendi: (ad) => `“${ad}” eklendi ve seçildi`,
    onceSec: "Yazılmadı: önce bölümü seçin, sonra yeniden okutun",
    kodAlinmadi: "Okutulan barkod ada yazılmadı",
    sonraGider: (ad) => `“${ad}” seçildi, bağlantı gelince kaydedilir; okutmaya devam edebilirsiniz`,
  },
  en: {
    numarali: (n) => `Section ${n}`,
    yeniEkle: (ad) => `Add new section: ${ad}`,
    bolumYok: "No sections here yet: choose one section for each separate place",
    ayrilan: (...n) => `${n.length > 1 ? "Sections" : "Section"} ${ardisik(n) ? `${n[0]}–${n.at(-1)}` : liste("en-GB", n.map(String))} ${n.length > 1 ? "are" : "is"} kept for earlier counts that have not been added up yet`,
    zatenVar: (ad) => `“${ad}” already exists, selected`,
    eklendi: (ad) => `“${ad}” added and selected`,
    onceSec: "Not recorded: choose the section first, then scan again",
    kodAlinmadi: "The scanned barcode was not added to the name",
    sonraGider: (ad) => `“${ad}” is selected and will be saved when the connection is back; you can keep scanning`,
  },
});
