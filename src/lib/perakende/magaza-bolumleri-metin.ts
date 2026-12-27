/**
 * Mağaza'nın bölümlerinin metinleri, şubenin diline göre (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri). Deponun bölümleriyle ortak
 * olanlar ./depo-bolumu-metin.ts'tedir; burada yalnız Mağaza'da başka söylenenler var. Cümlelerde sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil
 */

import { katalog } from "../dil/katalog";

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const parca = (n: number) => `${en(n)} ${n === 1 ? "piece" : "pieces"}`;
const urunler = (n: number) => `${en(n)} ${n === 1 ? "product" : "products"}`;

export interface MagazaBolumleriMetinleri {
  /** Miktarın yanında */
  sonraCikti: (sayimda: number, cikan: number) => string;
  bilinmeyen: (n: number) => string;
  sayilmadi: (n: number) => string;
  /** Süzgeçte ve listede: hiçbir bölümde sayılmamış mal */
  sayilmayan: string;
  bolumler: string;
  duzenle: string;
  baslik: string;
  aciklama: string;
  /** Kuralın tek cümlesi */
  kural: string;
  bos: string;
  /** Bölümü olmayan iç depo */
  depoBos: string;
  ornek: string;
  /** Tam sayım açılırken: yerin yakın tarihli tam sayımı var */
  sonTam: (yer: string, gun: string, id: number) => string;
  bolumSayimina: string;
  /** Arama kutusu */
  ara: string;
  bulunamadi: string;
  sonSayim: (gun: string) => string;
  hicSayilmadi: string;
  buBolumuSay: string;
  arsivOnayi: (ad: string, adet: number) => string;
  bilinmeyenCikis: (urun: number, adet: number) => string;
  sayilmayanlar: (urun: number, adet: number) => string;
  /** Kasanın özeti henüz gelmediyse */
  ozetYok: string;
}

export const magazaBolumleriMetinleri = katalog<MagazaBolumleriMetinleri>("mağazanın bölümleri", {
  tr: {
    sonraCikti: (sayimda, cikan) => `sayımda ${tr(sayimda)}, sonra ${tr(cikan)} adet çıktı`,
    bilinmeyen: (n) => `Sayımdan sonra ${tr(n)} adet çıktı, hangi bölümden olduğu bilinmiyor`,
    sayilmadi: (n) => `${tr(n)} adet henüz bir bölümde sayılmadı`,
    sayilmayan: "Henüz bir bölümde sayılmayan",
    bolumler: "Bölümler",
    duzenle: "Bölümleri düzenle",
    baslik: "Mağazanın bölümleri",
    aciklama: "Koridor, kasa arkası, vitrin: sayarken seçtiğiniz yerler. Adı burada değiştirin, her yerde yeni adıyla görünür",
    kural: "Aynı adlı bölümü yeniden saymak yalnız o bölümün adedini değiştirir, yeni adlı bölüm toplama eklenir, saymadıklarınız olduğu gibi kalır",
    bos: "Bu mağazada henüz bölüm yok. Saydığınız yere bir ad verin: Koridor 1, Kasa arkası",
    depoBos: "Bu depoda henüz bölüm yok. Saydığınız yere bir ad verin: Raf 1, Kapı yanı",
    ornek: "Koridor 1",
    sonTam: (yer, gun, id) => `${yer} ${gun} tarihinde tam sayıldı (#${id}): yeni tam sayım onun yerine geçer, toplanmaz. Bir kısmını sayacaksanız bölüm sayımını seçin`,
    bolumSayimina: "Bölüm sayımına geç",
    ara: "Bölüm ara",
    bulunamadi: "Bu adla bölüm yok",
    sonSayim: (gun) => `Son sayım: ${gun}`,
    hicSayilmadi: "Hiç sayılmadı",
    buBolumuSay: "Bu bölümü say",
    arsivOnayi: (ad, adet) => (adet ? `“${ad}” arşivlensin mi? Kayıtlı ${tr(adet)} adet “henüz bir bölümde sayılmadı” olur; stok değişmez` : `“${ad}” arşivlensin mi? Stok değişmez, bölümü sonra geri alabilirsiniz`),
    bilinmeyenCikis: (urun, adet) => `Çıkan, bölümü bilinmeyen: ${tr(urun)} ürün, ${tr(adet)} adet`,
    sayilmayanlar: (urun, adet) => `Henüz bir bölümde sayılmayan: ${tr(urun)} ürün, ${tr(adet)} adet`,
    ozetYok: "Kasa henüz stok bildirmedi: adetler ilk bildirimden sonra görünür",
  },
  en: {
    sonraCikti: (sayimda, cikan) => `${en(sayimda)} when counted, then ${parca(cikan)} left`,
    bilinmeyen: (n) => `${parca(n)} left after the count, it is not known from which section`,
    sayilmadi: (n) => `${parca(n)} not counted in any section yet`,
    sayilmayan: "Not counted in any section yet",
    bolumler: "Sections",
    duzenle: "Edit sections",
    baslik: "Shop sections",
    aciklama: "Aisle, behind the till, window: the places you pick while counting. Rename a section here and it shows its new name everywhere",
    kural: "Counting a section with the same name again only changes that section's amount, a section with a new name is added to the total, and what you do not count stays as it is",
    bos: "This shop has no sections yet. Give the place you are counting a name: Aisle 1, Behind the till",
    depoBos: "This stockroom has no sections yet. Give the place you are counting a name: Shelf 1, By the door",
    ornek: "Aisle 1",
    sonTam: (yer, gun, id) => `${yer} was counted in full on ${gun} (#${id}): a new full count replaces it, the two are not added up. To count only a part, choose a section count`,
    bolumSayimina: "Switch to a section count",
    ara: "Search sections",
    bulunamadi: "No section with this name",
    sonSayim: (gun) => `Last count: ${gun}`,
    hicSayilmadi: "Never counted",
    buBolumuSay: "Count this section",
    arsivOnayi: (ad, adet) => (adet ? `Archive “${ad}”? The ${parca(adet)} recorded there become “not counted in any section yet”; stock does not change` : `Archive “${ad}”? Stock does not change and you can restore the section later`),
    bilinmeyenCikis: (urun, adet) => `Left, section not known: ${urunler(urun)}, ${parca(adet)}`,
    sayilmayanlar: (urun, adet) => `Not counted in any section yet: ${urunler(urun)}, ${parca(adet)}`,
    ozetYok: "The till has not reported stock yet: amounts appear after its first report",
  },
});
