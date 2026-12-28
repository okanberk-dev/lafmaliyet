/**
 * Mağaza'nın bölüm sayımında depodan başka söylenenler (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri): satış bölüm söylemediği için
 * "Bölümsüz" yerine bölümü bilinmeyen çıkış ve henüz sayılmamış mal vardır. Öbür cümleler ./bolum-sayimi-metin.ts'ten gelir.
 *
 * Saf: DOM'a ve Next'e bağlı değil
 */

import { katalog } from "../dil/katalog";
import type { SubeDili } from "../sube-tipi";
import { bolumSayimiMetinleri, type BolumSayimiMetinleri } from "./bolum-sayimi-metin";

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const trF = (n: number) => (n > 0 ? `+${tr(n)}` : n < 0 ? `−${tr(-n)}` : tr(n));
const enF = (n: number) => (n > 0 ? `+${en(n)}` : n < 0 ? `−${en(-n)}` : en(n));
const adetler = (n: number) => `${en(n)} ${n === 1 ? "piece" : "pieces"}`;
const urunler = (n: number) => `${en(n)} ${n === 1 ? "product" : "products"}`;

type Kismi<T> = { [K in keyof T]?: T[K] extends (...a: never[]) => unknown ? T[K] : T[K] extends object ? Kismi<T[K]> : T[K] };

export const magazaBolumSayimiMetinleri = katalog<Kismi<BolumSayimiMetinleri>>("mağazanın bölüm sayımı", {
  tr: {
    ac: {
      aciklama: "Mağazanın yalnız seçtiğiniz bölümlerini sayın; öteki bölümler olduğu gibi kalır",
      kapsam: { tam: "Mağazanın tamamı", kategori: "Bu kategorilerin tamamı", bolum: "Yalnız seçtiğiniz bölümler, öteki bölümler değişmez" },
    },
    okut: { aciklama: "Yalnız bu bölümler değişir; mağazanın öteki bölümlerine dokunulmaz" },
    onay: {
      aciklama: "Yalnız sayılan bölümler değişir, mağazanın toplamı bölümlerin toplamıdır. Son sayımdan bu yana satılan ve gelen mal hesaba katıldı; satışların açıklamadığı eksik size sorulur",
      toplam: { yerlesen: "Önceden sayılmamış, şimdi bölümüne yazılan", kalan: "Henüz bir bölümde sayılmayan", kalanGor: "Bölümü bilinmeyen ya da sayılmayan ürünler" },
      yeniden: { aciklama: "Sayım sürerken bu ürünlerin malı girdi ya da çıktı; doğru rakam çıkarılamıyor" },
      bulunamayan: {
        baslik: (u, n) => `${tr(n)} adet bulunamadı ve satışlar bunu açıklamıyor (${tr(u)} ürün)`,
        aciklama: "Bu ürünler sayılan bölümde önceki sayımda vardı, bu sayımda orada bulunmadı ya da daha az bulundu",
        cevap: { sifirla: "Eksik say", bolumsuz: "Başka yerde olabilir, toplam değişmesin", birak: "Bu bölümün eski adedi kalsın" },
        etki: (f) => `Mağazanın toplamı ${trF(f)} adet değişir`,
        etkisiz: "Mağazanın toplamı değişmez",
        satir: (ad, n) => `${ad}: son sayımda ${tr(n)} adet vardı, bulunamadı`,
      },
      kalan: {
        baslik: "Hiçbir bölümde bulunamayanlar eksik mi?",
        aciklama: (u, n) => `${tr(u)} ürünün ${tr(n)} adedi hiçbir bölümde bulunamadı`,
        cevap: { eksik: "Eksik say", birak: "Beklesin" },
        cevapAciklama: { eksik: "Mağazanın toplamından düşer", birak: "Mağazanın toplamı değişmez, ürün “henüz bir bölümde sayılmadı” diye görünür" },
      },
      satirlar: {
        bolum: (k, n) => `son sayımda ${tr(k)}, şimdi ${tr(n)}`,
        bulunamadi: (k) => `son sayımda ${tr(k)}, bulunamadı`,
        birakildi: (k) => `son sayımda ${tr(k)}, olduğu gibi kalır`,
        bolumsuzden: (n) => `${tr(n)} adet daha önce hiçbir bölümde sayılmamıştı, sayıldığı bölüme yazılır`,
        bolumsuzEksi: (n) => `Eksiğin ${tr(n)} adedi son sayımdan sonra çıkmış, yeniden düşülmez`,
        degismez: "mağaza toplamı değişmez",
        degisir: (o, s, f) => `mağaza toplamı ${tr(o)} → ${tr(s)} (${trF(f)})`,
        bolumsuzKalan: (n) => (n < 0 ? `${tr(-n)} adet çıktı, hangi bölümden olduğu bilinmiyor` : `${tr(n)} adet henüz bir bölümde sayılmadı`),
      },
      engel: { kalan: "Hiçbir bölümde bulunamayanlar için seçim yapın" },
      pencere: {
        yerlesen: (u, n) => `${tr(u)} ürünün önceden sayılmamış ${tr(n)} adedi sayıldığı bölüme yazılır`,
        fark: (e, f) => `Mağazanın toplamından ${tr(e)} adet düşer, ${tr(f)} adet eklenir`,
        kalan: (u, n) => `${tr(u)} ürünün ${tr(n)} adedi henüz bir bölümde sayılmadı`,
      },
    },
  },
  en: {
    ac: {
      aciklama: "Count only the sections you choose in the shop; the other sections stay as they are",
      kapsam: { tam: "The whole shop", kategori: "Everything in these categories", bolum: "Only the sections you choose, the others don't change" },
    },
    okut: { aciklama: "Only these sections change; the other sections of the shop stay as they are" },
    onay: {
      aciklama: "Only the counted sections change, and the shop total is the sum of its sections. What was sold and received since the last count is already taken into account; you are asked about anything missing that sales don't explain",
      toplam: { yerlesen: "Not counted before, now recorded in a section", kalan: "Not counted in any section yet", kalanGor: "Products with an unknown section or not counted yet" },
      yeniden: { aciklama: "Goods came in or went out while these products were being counted, so the right figure can't be worked out" },
      bulunamayan: {
        baslik: (u, n) => `${adetler(n)} not found, and sales don't explain ${n === 1 ? "it" : "them"} (${urunler(u)})`,
        aciklama: "These products were in a counted section at the last count but weren't found there now, or fewer were found",
        cevap: { sifirla: "Count as missing", bolumsuz: "May be somewhere else, keep the total", birak: "Keep the old amount of this section" },
        etki: (f) => `The shop total changes by ${enF(f)}`,
        etkisiz: "The shop total doesn't change",
        satir: (ad, n) => `${ad}: ${adetler(n)} at the last count, not found`,
      },
      kalan: {
        baslik: "Is what wasn't found in any section missing?",
        aciklama: (u, n) => `${adetler(n)} of ${urunler(u)} ${n === 1 ? "wasn't" : "weren't"} found in any section`,
        cevap: { eksik: "Count as missing", birak: "Leave for now" },
        cevapAciklama: { eksik: "Taken off the shop total", birak: "The shop total doesn't change, the product shows as “not counted in any section yet”" },
      },
      satirlar: {
        bolum: (k, n) => `${en(k)} at the last count, ${en(n)} now`,
        bulunamadi: (k) => `${en(k)} at the last count, not found`,
        birakildi: (k) => `${en(k)} at the last count, stays as it is`,
        bolumsuzden: (n) => `${adetler(n)} hadn't been counted in any section before, now recorded where counted`,
        bolumsuzEksi: (n) => `${en(n)} of the missing pieces left after the last count and ${n === 1 ? "isn't" : "aren't"} deducted again`,
        degismez: "shop total doesn't change",
        degisir: (o, s, f) => `shop total ${en(o)} → ${en(s)} (${enF(f)})`,
        bolumsuzKalan: (n) => (n < 0 ? `${adetler(-n)} left, it is not known from which section` : `${adetler(n)} not counted in any section yet`),
      },
      engel: { kalan: "Choose what to do with the stock that wasn't found in any section" },
      pencere: {
        yerlesen: (u, n) => `${adetler(n)} of ${urunler(u)} that hadn't been counted before ${n === 1 ? "is" : "are"} recorded in the section where counted`,
        fark: (e, f) => `The shop total goes down by ${en(e)} and up by ${en(f)}`,
        kalan: (u, n) => `${adetler(n)} of ${urunler(u)} not counted in any section yet`,
      },
    },
  },
});

function birlestir<T>(alt: T, ust: Kismi<T>): T {
  const r = { ...alt };
  for (const k of Object.keys(ust) as (keyof T)[]) {
    const [a, u] = [alt[k], ust[k as keyof Kismi<T>]];
    r[k] = (u && typeof u === "object" ? birlestir(a, u as Kismi<typeof a>) : u) as T[keyof T];
  }
  return r;
}

const magazaninki = {
  tr: birlestir(bolumSayimiMetinleri.tr, magazaBolumSayimiMetinleri.tr),
  en: birlestir(bolumSayimiMetinleri.en, magazaBolumSayimiMetinleri.en),
};

/** Sayılan yerin metinleri: depoda bugünküler */
export const bolumSayimiMetni = (dil: SubeDili, magaza: boolean): BolumSayimiMetinleri => (magaza ? magazaninki[dil === "en" ? "en" : "tr"] : bolumSayimiMetinleri(dil));
