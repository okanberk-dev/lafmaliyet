/** Kasada değişecek fiyatların listesi ve işaretleri */

import { katalog } from "@/lib/dil/katalog";

export const kasaIsleMetin = katalog("kasaIsle", {
  tr: {
    history: {
      elle: "Elle",
      zamOnerisi: "Zam önerisi",
      toplu: "Toplu",
      geriAlindi: "Geri alındı",
      yeniUrun: "Yeni ürün",
      uzaktan: "Uzaktan'dan",
    },
    pos: {
      bugun: "Bugün",
      dun: "Dün",
      gunOnce: (d: string | number) => `${d} gün önce`,
      isaretlenmediFiyatiBuSirada: (label: string | number, price: string | number) => `${label} işaretlenmedi: fiyatı bu sırada ${price} oldu`,
      kasayaBuFiyatiYazip: "Kasaya bu fiyatı yazıp yeniden işaretleyin.",
      fiyatIsaretlenmediBuSirada: (changed: string | number) => `${changed} fiyat işaretlenmedi: bu sırada yeniden değişti`,
      listedeYeniFiyatlariylaDuruyor: "Listede yeni fiyatlarıyla duruyor; kasaya onları yazıp yeniden işaretleyin.",
      kasadaDegisecekFiyatlar: (kasa: string | number, d: string | number, x: string | number, y: string | number) => `Kasada (${kasa}) değişecek fiyatlar · ${d} ${x} ${y}`,
      buIsaretZatenGeri: "Bu işaret zaten geri alındı",
      buIsaretiBaskasiYapti: "Bu işareti başkası yaptı; geri almak için yöneticiye yazın",
      s30DakikaGectiGeri: "30 dakika geçti; geri almak için yöneticiye yazın",
      urunSilinmis: "Ürün silinmiş",
      urunKasayaIsleListesine: "Ürün kasaya işle listesine yeniden girdi; yeni fiyatı işaretleyin",
      fiyatKasadakiEskiFiyata: "Fiyat kasadaki eski fiyata döndü; geri almaya gerek yok",
      buUrunSonraYeniden: "Bu ürün sonra yeniden işaretlendi; son işareti geri alın",
    },
  },
  en: {
    history: {
      elle: "By hand",
      zamOnerisi: "Price rise suggestion",
      toplu: "Batch",
      geriAlindi: "Undone",
      yeniUrun: "New product",
      uzaktan: "From the remote console",
    },
    pos: {
      bugun: "Today",
      dun: "Yesterday",
      gunOnce: (d) => `${d} days ago`,
      isaretlenmediFiyatiBuSirada: (label, price) => `${label} wasn’t marked: its price has just become ${price}`,
      kasayaBuFiyatiYazip: "Enter this price on the till and mark it again.",
      fiyatIsaretlenmediBuSirada: (changed) => `${changed} prices weren’t marked: they have just changed again`,
      listedeYeniFiyatlariylaDuruyor: "They are in the list with their new prices; enter those on the till and mark them again.",
      kasadaDegisecekFiyatlar: (kasa, d, x, y) => `Prices to change on ${kasa} · ${d} ${x} ${y}`,
      buIsaretZatenGeri: "This mark has already been undone",
      buIsaretiBaskasiYapti: "Someone else made this mark; tell an admin if it needs undoing",
      s30DakikaGectiGeri: "30 minutes have passed; tell an admin if it needs undoing",
      urunSilinmis: "The product was deleted",
      urunKasayaIsleListesine: "The product is back in the list to enter on the till; mark its new price",
      fiyatKasadakiEskiFiyata: "The price went back to the old one on the till; no need to undo",
      buUrunSonraYeniden: "This product was marked again later; undo the latest mark",
    },
  },
});
