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
    kacakAlt: (n: string) => `${n} ürün`,
    fazla: "Fazla çıkan",
    fazlaAlt: "Çoğu kez okutulmamış mal kabul",
    net: "Net fark",
    netAlt: (n: string) => `${n} ürün karşılaştırıldı`,
    enCok: { baslik: "En çok kaçan ürünler", aciklama: "Sayımı beklenenden en çok değerle eksik çıkanlar.", bos: "Eksik çıkan ürün yok." },
    fazlalar: { baslik: "Fazla çıkanlar", aciklama: "Sayımı beklenenden fazla: çoğu kez mal kabulü okutulmamış koli ya da başka yerden getirilen mal.", bos: "Fazla çıkan ürün yok." },
    hepsi: (n: string) => `Bütün ürünler (${n})`,
    satirYok: { baslik: "Karşılaştırılacak ürün yok", aciklama: "Bu ayın sayımlarında kasanın farkını bildirdiği ürün yok." },
    stokKapali: { baslik: "Bu mağazada stok kapalı", aciklama: "Kaçak, mağazanın sayımlarından çıkar: şube ayarlarında Stok özelliği açılınca sayım yapılır ve rapor gelir." },
    sayimYok: {
      baslik: (sube: string, ay: string) => `${locativeTR(sube)} ${ay} sayımı yok`,
      aciklama: "Kaçak, onaylanan sayımın kasanın beklenen stoğuyla farkından çıkar. Açılış sayımı ve deneme sürerken yapılan sayım rapora girmez; deneme bitip gerçek stok olan sayım, yapıldığı ayda girer.",
      sayim: "Sayım",
    },
    girmeyen: {
      baslik: "Rapora girmeyenler",
      sayilmayan: (n: string) => `Sayımın kapsamında olup sayılmayan ${n} ürün rapora girmedi.`,
      kasadaYok: (n: string) => `Kasada karşılığı olmayan ${n} ürün rapora girmedi.`,
      reddedilen: (n: string) => `Onayda reddedilen ${n} satır rapora girmedi.`,
      farkBilinmiyor: (n: string) => `Kasanın farkını bildirmediği ${n} satır rapora girmedi.`,
      maliyetsiz: (n: string, adlar: string) => `Alış maliyeti girilmemiş ${n} ürünün farkı değere çevrilmedi: ${adlar}.`,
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
    kacakAlt: (n) => cok(n, "product", "products"),
    fazla: "Over",
    fazlaAlt: "Most often a goods receipt that wasn't scanned",
    net: "Net difference",
    netAlt: (n) => `${cok(n, "product", "products")} compared`,
    enCok: { baslik: "Products with the most leakage", aciklama: "Those counted short of the expected stock by the most value.", bos: "No product came up short." },
    fazlalar: { baslik: "Products over", aciklama: "Counted above the expected stock: most often a box whose goods receipt wasn't scanned, or stock brought from elsewhere.", bos: "No product came up over." },
    hepsi: (n) => `All products (${n})`,
    satirYok: { baslik: "No products to compare", aciklama: "The till didn't report a difference for any product in this month's counts." },
    stokKapali: { baslik: "Stock is off in this store", aciklama: "Leakage comes from the store's counts: once Stock is turned on in the branch settings you can count, and the report fills in." },
    sayimYok: {
      baslik: (sube, ay) => `No count at ${sube} in ${ay}`,
      aciklama: "Leakage is the difference between an approved count and the till's expected stock. The opening count and counts in training mode aren't in the report; a count that becomes real stock when the trial ends appears in the month it was made.",
      sayim: "Stock count",
    },
    girmeyen: {
      baslik: "Not in the report",
      sayilmayan: (n) => `${cok(n, "product", "products")} in the scope of the count but not counted.`,
      kasadaYok: (n) => `${cok(n, "product", "products")} not found at the till.`,
      reddedilen: (n) => `${cok(n, "line", "lines")} rejected at approval.`,
      farkBilinmiyor: (n) => `${cok(n, "line", "lines")} whose difference the till didn't report.`,
      maliyetsiz: (n, adlar) => `The difference of ${cok(n, "product", "products")} with no purchase cost has no value: ${adlar}.`,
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
