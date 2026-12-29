/**
 * Kaçak raporunun mağazadaki metinleri (src/app/panel/raporlar/kacak/magaza.tsx), mağaza ekranlarının dilinde: kişinin
 * seçimi, yoksa şubenin dili (docs/DIL.md). Sayı ve ay adı hazır yazılmış gelir. Kafenin raporu ayrıdır
 */

import { katalog } from "../dil/katalog";
import { locativeTR } from "../format";

const cok = (n: string, tek: string, coklu: string) => `${n} ${n === "1" ? tek : coklu}`;

export const kacakMetin = katalog("mağazanın kaçak raporu", {
  tr: {
    baslik: "Kaçak raporu",
    aciklama: "Mağazanın sayımıyla kasanın beklenen stoğu arasındaki fark, şubenin para biriminde.",
    nasil:
      "Beklenen stok kasanın kaydıdır: önceki sayım + mal kabul − satış − stok çıkışı. Sayılan bundan azsa fark kaçaktır, fazlaysa çoğu kez okutulmamış bir mal kabuldür. Değer ürünün bugünkü alış maliyetiyle; açılış sayımı ve deneme sürerken yapılan sayım rapora girmez. Deneme bitip gerçek stok olan sayım, yapıldığı ayda girer.",
    dayanak: (sube: string, ay: string, sayim: string) => `${sube} · ${ay} · ${sayim} onaylı sayım ↔ kasanın beklenen stoğu.`,
    kacak: "Kaçak (eksik çıkan)",
    /** Kutunun altı: yöndeki ürün ve adet (ürün yoksa yalnız "0 ürün") */
    yonAlt: (n: string, adet: string | null) => (adet === null ? `${n} ürün` : `${n} ürün, ${adet} adet`),
    fazla: "Fazla çıkan",
    fazlaAlt: "Çoğu kez okutulmamış mal kabul",
    /** Değer yerine adet (yöndeki hiçbir ürünün alış maliyeti yok) */
    adet: (n: string) => `${n} adet`,
    degerYok: (n: string) => `${n} ürün, alış maliyeti girilmediği için değeri hesaplanamadı`,
    degerEksik: (n: string, adet: string) => `${n} ürünün (${adet} adet) alış maliyeti yok, değeri eklenmedi`,
    net: "Net fark",
    netAlt: (n: string) => `${n} ürün karşılaştırıldı`,
    netYok: (n: string) => `${n} ürün karşılaştırıldı, alış maliyeti girilmediği için değeri hesaplanamadı`,
    netEksik: (n: string, haric: string, adet: string) => `${n} ürün karşılaştırıldı, alış maliyeti olmayan ${haric} ürün (${adet} adet) hariç`,
    enCok: { baslik: "En çok kaçan ürünler", aciklama: (n: string) => `Sayımı beklenenden eksik çıkanlar: önce değeri en yüksek olanlar, ardından alış maliyeti olmayanlar adedine göre; ikisinden de en çok ${n} ürün.`, bos: "Eksik çıkan ürün yok." },
    fazlalar: { baslik: "Fazla çıkanlar", aciklama: (n: string) => `Sayımı beklenenden fazla: çoğu kez mal kabulü okutulmamış koli ya da başka yerden getirilen mal. Önce değeri en yüksek olanlar, ardından alış maliyeti olmayanlar adedine göre; ikisinden de en çok ${n} ürün.`, bos: "Fazla çıkan ürün yok." },
    hepsi: (n: string) => `Bütün ürünler (${n})`,
    /** Kesilen listenin altı; `tablo`: `hepsi`nin başlığı */
    gizlenen: (n: string, tablo: string) => `${n} ürün daha var; hepsi alttaki “${tablo}” tablosunda.`,
    satirYok: { baslik: "Karşılaştırılacak ürün yok", aciklama: "Bu ayın sayımlarında kasanın farkını bildirdiği ürün yok." },
    stokKapali: { baslik: "Bu mağazada stok kapalı", aciklama: "Kaçak, mağazanın sayımlarından çıkar: şube ayarlarında Stok özelliği açılınca sayım yapılır ve rapor gelir." },
    sayimYok: {
      baslik: (sube: string, ay: string) => `${locativeTR(sube)} ${ay} sayımı yok`,
      aciklama: "Kaçak, onaylanan sayımın kasanın beklenen stoğuyla farkından çıkar. Açılış sayımı ve deneme sürerken yapılan sayım rapora girmez; deneme bitip gerçek stok olan sayım, yapıldığı ayda girer.",
      sayim: "Sayım",
    },
    maliyetsiz: {
      baslik: "Alış maliyeti girilmemiş ürünler",
      metin: (n: string, eksik: string | null, fazla: string | null, adlar: string) =>
        `Alış maliyeti girilmemiş ${n} ürünün farkı (${[eksik && `${eksik} adet eksik`, fazla && `${fazla} adet fazla`].filter(Boolean).join(", ")}) değere çevrilmedi: ${adlar}. Alış maliyeti girilince değeri de hesaplanır.`,
    },
    girmeyen: {
      baslik: "Rapora girmeyenler",
      sayilmayan: (n: string) => `Sayımın kapsamında olup sayılmayan ${n} ürün rapora girmedi.`,
      kasadaYok: (n: string) => `Kasada karşılığı olmayan ${n} ürün rapora girmedi.`,
      reddedilen: (n: string) => `Onayda reddedilen ${n} satır rapora girmedi.`,
      farkBilinmiyor: (n: string) => `Kasanın farkını bildirmediği ${n} satır rapora girmedi.`,
      bagsiz: (n: string, adlar: string) =>
        `Ayın ${n} satış satırı kataloğa bağlı değil (${adlar}): ürünlerin satış sütununa girmedi. Beklenen stok kasanın kaydından, fark bundan etkilenmez.`,
    },
    sutun: { urun: "Ürün", beklenen: "Beklenen", sayilan: "Sayılan", fark: "Fark", maliyet: "Alış maliyeti", deger: "Değer", oran: "Beklenene oranı" },
    sayimda: (n: string) => `${n} sayımda`,
    sifirlandi: "sayılmadı, onayda sıfırlandı",
    hareket: (malKabul: string, satis: string, cikis: string) => `ay içinde mal kabul ${malKabul} · satış ${satis} · stok çıkışı ${cikis}`,
    maliyetYok: "maliyet yok",
  },
  en: {
    baslik: "Leakage report",
    aciklama: "The difference between the store's counts and the till's expected stock, in the branch's currency.",
    nasil:
      "Expected stock is the till's record: previous count + goods received − sales − stock removals. If less was counted, the difference is leakage; if more, it is most often a goods receipt that wasn't scanned. Valued at the product's purchase cost today; the opening count and counts in training mode aren't in the report. A count that becomes real stock when the trial ends appears in the month it was made.",
    dayanak: (sube, ay, sayim) => `${sube} · ${ay} · ${cok(sayim, "approved count", "approved counts")} ↔ the till's expected stock.`,
    kacak: "Leakage (short)",
    yonAlt: (n, adet) => (adet === null ? cok(n, "product", "products") : `${cok(n, "product", "products")}, ${cok(adet, "unit", "units")}`),
    fazla: "Over",
    fazlaAlt: "Most often a goods receipt that wasn't scanned",
    adet: (n) => cok(n, "unit", "units"),
    degerYok: (n) => `${cok(n, "product", "products")}, no purchase cost entered, so the value can't be worked out`,
    degerEksik: (n, adet) => `${cok(n, "product has", "products have")} no purchase cost (${cok(adet, "unit", "units")}), value not included`,
    net: "Net difference",
    netAlt: (n) => `${cok(n, "product", "products")} compared`,
    netYok: (n) => `${cok(n, "product", "products")} compared, no purchase cost entered, so the value can't be worked out`,
    netEksik: (n, haric, adet) => `${cok(n, "product", "products")} compared, not including ${cok(haric, "product", "products")} with no purchase cost (${cok(adet, "unit", "units")})`,
    enCok: { baslik: "Products with the most leakage", aciklama: (n) => `Counted short of the expected stock: highest value first, then products with no purchase cost by quantity, up to ${n} of each.`, bos: "No product came up short." },
    fazlalar: { baslik: "Products over", aciklama: (n) => `Counted above the expected stock: most often a box whose goods receipt wasn't scanned, or stock brought from elsewhere. Highest value first, then products with no purchase cost by quantity, up to ${n} of each.`, bos: "No product came up over." },
    hepsi: (n) => `All products (${n})`,
    gizlenen: (n, tablo) => (n === "1" ? `1 more product is not shown; it is in the “${tablo}” table below.` : `${n} more products are not shown; they are all in the “${tablo}” table below.`),
    satirYok: { baslik: "No products to compare", aciklama: "The till didn't report a difference for any product in this month's counts." },
    stokKapali: { baslik: "Stock is off in this store", aciklama: "Leakage comes from the store's counts: once Stock is turned on in the branch settings you can count, and the report fills in." },
    sayimYok: {
      baslik: (sube, ay) => `No count at ${sube} in ${ay}`,
      aciklama: "Leakage is the difference between an approved count and the till's expected stock. The opening count and counts in training mode aren't in the report; a count that becomes real stock when the trial ends appears in the month it was made.",
      sayim: "Stock count",
    },
    maliyetsiz: {
      baslik: "Products with no purchase cost",
      metin: (n, eksik, fazla, adlar) =>
        `The difference of ${cok(n, "product", "products")} with no purchase cost (${[eksik && `${cok(eksik, "unit", "units")} short`, fazla && `${cok(fazla, "unit", "units")} over`].filter(Boolean).join(", ")}) has no value: ${adlar}. Once a purchase cost is entered, the value is worked out too.`,
    },
    girmeyen: {
      baslik: "Not in the report",
      sayilmayan: (n) => `${cok(n, "product", "products")} in the scope of the count but not counted.`,
      kasadaYok: (n) => `${cok(n, "product", "products")} not found at the till.`,
      reddedilen: (n) => `${cok(n, "line", "lines")} rejected at approval.`,
      farkBilinmiyor: (n) => `${cok(n, "line", "lines")} whose difference the till didn't report.`,
      bagsiz: (n, adlar) =>
        `${cok(n, "sales line", "sales lines")} of the month ${n === "1" ? "isn't" : "aren't"} linked to the catalogue (${adlar}) and ${n === "1" ? "isn't" : "aren't"} in the sales figures of the products. Expected stock comes from the till's record, so the difference isn't affected.`,
    },
    sutun: { urun: "Product", beklenen: "Expected", sayilan: "Counted", fark: "Difference", maliyet: "Purchase cost", deger: "Value", oran: "Share of expected" },
    sayimda: (n) => `in ${cok(n, "count", "counts")}`,
    sifirlandi: "not counted, set to zero at approval",
    hareket: (malKabul, satis, cikis) => `this month received ${malKabul} · sold ${satis} · removed ${cikis}`,
    maliyetYok: "no cost",
  },
});
