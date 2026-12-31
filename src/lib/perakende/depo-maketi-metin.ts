/**
 * Depo görünümünün (üç boyutlu maket) ve tek Bölümler sayfasının metinleri, şubenin diline göre (docs/MAGAZA-STOK.md › Depo
 * görünümü). Cümlelerde sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil
 */

import { katalog } from "../dil/katalog";

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const urunler = (n: number) => `${en(n)} ${n === 1 ? "product" : "products"}`;
const parca = (n: number) => `${en(n)} ${n === 1 ? "piece" : "pieces"}`;

export interface DepoMaketiMetinleri {
  sayfa: string;
  aciklama: string;
  /** Yer seçimi: Mağaza ve depolar */
  yerler: string;
  yerSayisi: (ad: string, n: number) => string;
  /** Maketin adı, ekran okuyucuya */
  maket: (yer: string, n: number) => string;
  /** Rafın adı, ekran okuyucuya */
  raf: (ad: string, urun: number, adet: number) => string;
  /** Kolilerin ne anlattığı */
  anahtar: string;
  ipucu: string;
  solaCevir: string;
  sagaCevir: string;
  yakinlas: string;
  uzaklas: string;
  basaAl: string;
  secili: string;
  /** Hiçbir bölüm seçili değilken */
  secin: string;
  secinAciklama: string;
  secimiKaldir: string;
  icindekiler: string;
  /** Mağaza'da henüz bir bölümde sayılmayan malın paleti */
  palet: string;
  /** Listede, bölüm yukarıda açıkken */
  yukarida: string;
  goster: (ad: string) => string;
}

export const depoMaketiMetinleri = katalog<DepoMaketiMetinleri>("depo maketi", {
  tr: {
    sayfa: "Bölümler",
    aciklama: "Mağazanın ve depoların rafları tek yerde. Bir rafa dokunun: içindekiler ve yapılabilecekler açılır",
    yerler: "Yer",
    yerSayisi: (ad, n) => `${ad}: ${tr(n)} bölüm`,
    maket: (yer, n) => `${yer}, üç boyutlu görünüm: ${tr(n)} bölüm`,
    raf: (ad, urun, adet) => `${ad}: ${adet ? `${tr(urun)} ürün, ${tr(adet)} adet` : "stok yok"}`,
    anahtar: "Koliler adedi gösterir: en dolu bölümün rafı tam doludur",
    ipucu: "Çevirmek için yana sürükleyin",
    solaCevir: "Sola çevir",
    sagaCevir: "Sağa çevir",
    yakinlas: "Yakınlaş",
    uzaklas: "Uzaklaş",
    basaAl: "Görünümü başa al",
    secili: "Seçili bölüm",
    secin: "Bir rafa dokunun",
    secinAciklama: "Seçtiğiniz bölümün içindekiler, sayım, taşıma ve ad düzeltme burada açılır",
    secimiKaldir: "Seçimi kaldır",
    icindekiler: "İçindeki ürünler",
    palet: "Sayılmayan",
    yukarida: "Yukarıda açık",
    goster: (ad) => `${ad}: görünümde seç`,
  },
  en: {
    sayfa: "Sections",
    aciklama: "The shelves of the shop and the stockrooms in one place. Tap a shelf to see what is in it and what you can do",
    yerler: "Place",
    yerSayisi: (ad, n) => `${ad}: ${en(n)} ${n === 1 ? "section" : "sections"}`,
    maket: (yer, n) => `${yer}, 3D view: ${en(n)} ${n === 1 ? "section" : "sections"}`,
    raf: (ad, urun, adet) => `${ad}: ${adet ? `${urunler(urun)}, ${parca(adet)}` : "no stock"}`,
    anahtar: "Boxes show the amount: the fullest section has a full shelf",
    ipucu: "Drag sideways to turn it",
    solaCevir: "Turn left",
    sagaCevir: "Turn right",
    yakinlas: "Zoom in",
    uzaklas: "Zoom out",
    basaAl: "Reset the view",
    secili: "Selected section",
    secin: "Tap a shelf",
    secinAciklama: "What is in the section, counting, moving and renaming open here",
    secimiKaldir: "Clear the selection",
    icindekiler: "Products inside",
    palet: "Not counted",
    yukarida: "Open above",
    goster: (ad) => `${ad}: select in the view`,
  },
});
