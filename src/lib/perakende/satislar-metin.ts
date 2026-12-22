/**
 * Yurt dışı mağazasının Satışlar ekranının metinleri, şubenin diline göre (desen src/lib/perakende/stok-ozeti-metin.ts). Her
 * metin iki dilde; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok (tests/satislar-magaza-cesit.test.ts tarar). Başlıklarda
 * sonda nokta yok. Ürün adı ve nitelikler çevrilmez. Ay bilgisi formu Satışlar'ın ortak bileşenidir, metni burada değil.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import type { SubeDili } from "../sube-tipi";

export interface MagazaSatisMetinleri {
  baslik: string;
  aciklama: string;
  /** Başlığın ⓘ açıklaması */
  nasil: string;
  /** Tutarların KDV'si; `oran`: ülkenin KDV oranı biliniyor (KDV hariç ciro ve kâr öbür ekranlarda) */
  notBaslik: string;
  not: string;
  notOranli: string;
  // Sayaçlar
  ciro: string;
  ciroAlt: (ay: string, n: number) => string;
  satilan: string;
  adet: string;
  satilanAlt: (n: number) => string;
  komisyon: string;
  /** `oran` yazılmış yüzde ("1,5"); şubelerin oranı tek değilse null */
  komisyonAlt: (kart: string, oran: string | null) => string;
  komisyonYok: string;
  // Tablo
  tabloBaslik: string;
  tabloAciklama: string;
  sutun: { urun: string; adet: string; ciro: string; ortalama: string; islem: string };
  ortalama: string;
  skuKisa: string;
  ayToplami: string;
  bagsizBaslik: string;
  bagsizAciklama: string;
  bagsizSayisi: (n: number) => string;
  // Boş durumlar
  gecisYok: string;
  gecisYokAciklama: string;
  gecisGir: string;
  once: string;
  onceAciklama: (gun: string) => string;
  satirYok: string;
  satirYokAciklama: string;
  // Elle girilmiş eski satır
  elleBaslik: string;
  elleAciklama: string;
  elle: string;
  /** Sunucu yeni elle satırı reddeder (src/server/actions/sales.ts saveLine) */
  elleEklenmez: string;
  sil: (ad: string) => string;
  silBaslik: string;
  silAciklama: (ad: string) => string;
  silOnay: string;
  silindi: string;
  vazgec: string;
  kapat: string;
}

const TR: MagazaSatisMetinleri = {
  baslik: "Satışlar",
  aciklama: "Satırlar AsilPOS'tan gelir: ayın satılan ürünleri, bu mağazanın para biriminde.",
  nasil:
    "Kasanın gün sonları ay içinde ürüne göre toplanır; rengi ya da bedeni farklı olan ürün ayrı satırdır. Kasadan ürün kimliği olmadan gelen satır Bağsız satırlar bölümündedir. Süren ayda gün, kasa raporu girilince sayılır.",
  notBaslik: "Satırlar KDV dahil",
  not: "Kart komisyonu kasa raporlarındaki kart × mağazanın POS oranı (Şubeler). Kâr / zarara girmez.",
  notOranli:
    "Ayın KDV hariç cirosu, brüt marjı ve kayıtlı giderlerle kârı Genel bakış'ta ve Gelir-gider'de. Kart komisyonu kasa raporlarındaki kart × mağazanın POS oranı (Şubeler). Kâr / zarara girmez.",
  ciro: "Ciro (KDV dahil)",
  ciroAlt: (ay, n) => `${ay} · ${n.toLocaleString("tr-TR")} satır`,
  satilan: "Satılan ürün",
  adet: "adet",
  satilanAlt: (n) => `${n.toLocaleString("tr-TR")} çeşit`,
  komisyon: "Kart komisyonu",
  komisyonAlt: (kart, oran) => `Kart ${kart} × ${oran === null ? "mağazanın POS oranı" : `POS oranı %${oran}`} (Şubeler)`,
  komisyonYok: "Kart tutarı kasa raporlarından alınmadı (ciro ya da kartlı oran elle yazıldı ya da rapor yok)",
  tabloBaslik: "Satış satırları",
  tabloAciklama: "Kasanın gün sonlarından, ürüne göre ay toplamı; düzenlenmez.",
  sutun: { urun: "Ürün", adet: "Adet", ciro: "Ciro (KDV dahil)", ortalama: "Ort. fiyat", islem: "İşlemler" },
  ortalama: "ort.",
  skuKisa: "SKU",
  ayToplami: "Ay toplamı",
  bagsizBaslik: "Bağsız satırlar",
  bagsizAciklama: "Kasadan ürün kimliği olmadan geldi (renkleri tek satırda birleşmiş eski günler, hizmetler); hangi çeşit olduğu bilinmez. Ay toplamına dahildir.",
  bagsizSayisi: (n) => `${n.toLocaleString("tr-TR")} satır`,
  gecisYok: "Kasa kurulup geçiş günü girilince dolar",
  gecisYokAciklama: "Satışlar AsilPOS'un gün sonlarından gelir, elle satır yazılmaz. Geçiş günü girilene kadar gelen günler deneme sayılır. Geçiş günü Ayarlar › AsilPOS'ta girilir.",
  gecisGir: "Geçiş gününü gir",
  once: "Bu ay geçiş gününden önce",
  onceAciklama: (gun) => `AsilPOS satışları ${gun} gününden itibaren sayılır.`,
  satirYok: "Bu ay için satış satırı yok",
  satirYokAciklama: "Kasanın gün sonları geldikçe dolar. Süren ayda gün, kasa raporu girilince sayılır.",
  elleBaslik: "Elle yazılmış satır var",
  elleAciklama: "Bu ayda elle yazılmış satırlar kasanın günleriyle birlikte iki kez sayılabilir; aynı satış kasadan da geliyorsa satırı silin.",
  elle: "Elle",
  elleEklenmez: "Mağazanın satışları AsilPOS'un gün sonlarından gelir; elle satır eklenmez.",
  sil: (ad) => `Sil: ${ad}`,
  silBaslik: "Satır silinsin mi?",
  silAciklama: (ad) => `${ad} bu aydan silinir.`,
  silOnay: "Satırı sil",
  silindi: "Satır silindi",
  vazgec: "Vazgeç",
  kapat: "Kapat",
};

const sayi = (n: number) => n.toLocaleString("en-GB");
/** İngilizcede sayı ve sözün tekili ya da çoğulu ("1 line", "2 lines") */
const cogul = (n: number, tek: string, cok: string) => `${sayi(n)} ${n === 1 ? tek : cok}`;

const EN: MagazaSatisMetinleri = {
  baslik: "Sales",
  aciklama: "Lines come from AsilPOS: the products sold this month, in this store's currency.",
  nasil:
    "The till's end-of-day figures are added up by product over the month; a product in another colour or size has its own line. A line the till sent without a product ID is under Unlinked lines. In the current month a day counts once its cash report is in.",
  notBaslik: "Lines include VAT",
  not: "Card commission is the card total in the cash reports × the store's POS rate (Branches). It is not part of profit.",
  notOranli:
    "The month's revenue excluding VAT, gross margin and profit after recorded expenses are on the Overview and Income and expenses pages. Card commission is the card total in the cash reports × the store's POS rate (Branches). It is not part of profit.",
  ciro: "Revenue (incl. VAT)",
  ciroAlt: (ay, n) => `${ay} · ${cogul(n, "line", "lines")}`,
  satilan: "Items sold",
  adet: "items",
  satilanAlt: (n) => cogul(n, "product", "products"),
  komisyon: "Card commission",
  komisyonAlt: (kart, oran) => `Card ${kart} × ${oran === null ? "the store's POS rate" : `POS rate ${oran}%`} (Branches)`,
  komisyonYok: "No card total from the cash reports (revenue or card share typed in, or no report yet)",
  tabloBaslik: "Sales lines",
  tabloAciklama: "Month total by product from the till's end-of-day figures; read only.",
  sutun: { urun: "Product", adet: "Qty", ciro: "Revenue (incl. VAT)", ortalama: "Avg. price", islem: "Actions" },
  ortalama: "avg.",
  skuKisa: "SKU",
  ayToplami: "Month total",
  bagsizBaslik: "Unlinked lines",
  bagsizAciklama: "The till sent these without a product ID (older days with colours merged into one line, services), so the exact product is not known. They are part of the month total.",
  bagsizSayisi: (n) => cogul(n, "line", "lines"),
  gecisYok: "Fills in once the till is set up and the switch-over day is entered",
  gecisYokAciklama: "Sales come from the end of day on the AsilPOS till; lines are not typed in. Days that arrive before the switch-over day is entered count as training. Enter it in Settings › AsilPOS.",
  gecisGir: "Enter the switch-over day",
  once: "This month is before the switch-over day",
  onceAciklama: (gun) => `AsilPOS sales count from ${gun}.`,
  satirYok: "No sales lines for this month",
  satirYokAciklama: "It fills in as the till's end-of-day figures arrive. In the current month a day counts once its cash report is in.",
  elleBaslik: "Some lines were typed in",
  elleAciklama: "Lines typed in for this month can be counted twice next to the till's days. Delete a line if the till also sends that sale.",
  elle: "Typed in",
  elleEklenmez: "The store's sales come from the end of day on the AsilPOS till; lines are not typed in.",
  sil: (ad) => `Delete: ${ad}`,
  silBaslik: "Delete this line?",
  silAciklama: (ad) => `${ad} will be removed from this month.`,
  silOnay: "Delete line",
  silindi: "Line deleted",
  vazgec: "Cancel",
  kapat: "Close",
};

const METINLER: Readonly<Record<SubeDili, MagazaSatisMetinleri>> = { tr: TR, en: EN };

/** Dilin metinleri; tanınmayan dil Türkçe */
export function magazaSatisMetinleri(dil: string | null | undefined): MagazaSatisMetinleri {
  return dil === "en" ? METINLER.en : METINLER.tr;
}
