/**
 * Yurt dışı mağazasının Satışlar ekranının metinleri, şubenin diline göre (desen src/lib/perakende/stok-ozeti-metin.ts). Her
 * metin iki dilde; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok (tests/satislar-magaza-cesit.test.ts tarar). Başlıklarda
 * sonda nokta yok. Ürün adı ve nitelikler çevrilmez. Ay bilgisi formununki src/app/panel/satislar/ay-bilgisi-metin.ts'te (kafeyle ortak).
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { katalog } from "../dil/katalog";

import type { MagazaSatisDurumu } from "./satis-gruplari";

/**
 * Geçiş günü girilmemiş yurt dışı şubesinde kime ne denir (Satışlar ve Kasa raporu): asıl yöneticiye `konsolda`, öbür
 * herkese `istenir`: Ayarlar bu para biriminde kapalı,
 * gün yalnız Yönetim konsolunda girilir (docs/ASILPOS.md › Geçiş günü)
 */
export const GECIS_GUNU_METNI = katalog("geçiş günü", {
  tr: {
    konsolda: "Geçiş günü Yönetim konsolu › Şubeler ve kasalar › şubenin sayfasında girilir.",
    istenir: "Geçiş günü henüz girilmedi: gelen günler deneme sayılır. Asıl yöneticiden isteyin.",
  },
  en: {
    konsolda: "Enter it in the management console, on the branch’s page.",
    istenir: "The switch-over day has not been entered: days that arrive count as a trial. Ask the primary admin.",
  },
});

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
  /** Sayının yanındaki ad (sayı ayrı biçimlenir) */
  adet: (n: number) => string;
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
  /** Asıl yöneticiye (günü o girer) ve öbür yöneticiye */
  gecisYokAciklama: string;
  gecisYokIstenir: string;
  gecisGir: string;
  once: string;
  onceAciklama: (gun: string) => string;
  satirYok: string;
  satirYokAciklama: string;
  // Elle girilmiş eski satır
  elleBaslik: string;
  /** Geçiş günü yok ya da ay geçişten önce: satırlar ayın tek sayılan kaynağı */
  elleTekKaynak: string;
  /** Geçiş ayı: elle satırlar ve kasanın geçiş gününden itibaren günleri birlikte sayılır */
  elleGecisAyi: (gun: string) => string;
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
  adet: () => "adet",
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
  gecisYokAciklama: `Satışlar AsilPOS'un gün sonlarından gelir, elle satır yazılmaz. Geçiş günü girilene kadar gelen günler deneme sayılır. ${GECIS_GUNU_METNI.tr.konsolda}`,
  gecisYokIstenir: `Satışlar AsilPOS'un gün sonlarından gelir, elle satır yazılmaz. ${GECIS_GUNU_METNI.tr.istenir}`,
  gecisGir: "Geçiş gününü gir",
  once: "Bu ay geçiş gününden önce",
  onceAciklama: (gun) => `AsilPOS satışları ${gun} gününden itibaren sayılır.`,
  satirYok: "Bu ay için satış satırı yok",
  satirYokAciklama: "Kasanın gün sonları geldikçe dolar. Süren ayda gün, kasa raporu girilince sayılır.",
  elleBaslik: "Elle yazılmış satır var",
  elleTekKaynak: "Bu ayın cirosu yalnız bu satırlardan; kasanın bu aydaki günleri sayılmaz. Silinen satır ay toplamından düşer ve yeniden yazılamaz.",
  elleGecisAyi: (gun) => `Kasanın günleri ${gun} gününden itibaren sayılır, bu satırlar ondan önceki satışlar içindir. O günden sonraki satış elle de yazıldıysa iki kez sayılır; yalnız o satırı silin.`,
  elle: "Elle",
  elleEklenmez: "Mağazanın satışları AsilPOS'un gün sonlarından gelir; elle satır eklenmez.",
  sil: (ad) => `Sil: ${ad}`,
  silBaslik: "Satır silinsin mi?",
  silAciklama: (ad) => `${ad} bu aydan silinir, yeniden yazılamaz.`,
  silOnay: "Satırı sil",
  silindi: "Satır silindi",
  vazgec: "Vazgeç",
  kapat: "Kapat",
};

const sayi = (n: number) => n.toLocaleString("en-GB");
/** İngilizcede sayı ve sözün tekili ya da çoğulu ("1 line", "2 lines") */
const cogul = (n: number, tek: string, cok: string) => `${sayi(n)} ${n === 1 ? tek : cok}`;

const EN: MagazaSatisMetinleri = {
  baslik: "Sales list",
  aciklama: "Lines come from AsilPOS: the products sold this month, in this store's currency.",
  nasil:
    "The till's end-of-day figures are added up by product over the month; a product in another colour or size has its own line. A line the till sent without a product ID is under Unlinked lines. In the current month a day counts once its cash report is in.",
  notBaslik: "Lines include VAT",
  not: "Card commission is the card total in the cash reports × the store's card terminal rate (Branches). It is not part of profit.",
  notOranli:
    "The month's revenue excluding VAT, gross margin and profit after recorded expenses are on the Overview and Income and expenses pages. Card commission is the card total in the cash reports × the store's card terminal rate (Branches). It is not part of profit.",
  ciro: "Revenue (incl. VAT)",
  ciroAlt: (ay, n) => `${ay} · ${cogul(n, "line", "lines")}`,
  satilan: "Items sold",
  adet: (n) => (Math.abs(n) === 1 ? "item" : "items"),
  satilanAlt: (n) => cogul(n, "product", "products"),
  komisyon: "Card commission",
  komisyonAlt: (kart, oran) => `Card ${kart} × ${oran === null ? "the store's card terminal rate" : `card terminal rate ${oran}%`} (Branches)`,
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
  gecisYokAciklama: `Sales come from the end of day on the AsilPOS till; lines are not typed in. Days that arrive before the switch-over day is entered count as a trial. ${GECIS_GUNU_METNI.en.konsolda}`,
  gecisYokIstenir: `Sales come from the end of day on the AsilPOS till; lines are not typed in. ${GECIS_GUNU_METNI.en.istenir}`,
  gecisGir: "Enter the switch-over day",
  once: "This month is before the switch-over day",
  onceAciklama: (gun) => `AsilPOS sales count from ${gun}.`,
  satirYok: "No sales lines for this month",
  satirYokAciklama: "It fills in as the till's end-of-day figures arrive. In the current month a day counts once its cash report is in.",
  elleBaslik: "Some lines were typed in",
  elleTekKaynak: "This month's revenue comes only from these lines; the till's days in this month are not counted. A deleted line leaves the month total and cannot be typed in again.",
  elleGecisAyi: (gun) => `The till's days count from ${gun}; these lines are for sales before it. A sale from that day on that was also typed in is counted twice. Delete only that line.`,
  elle: "Typed in",
  elleEklenmez: "The store's sales come from the end of day on the AsilPOS till; lines are not typed in.",
  sil: (ad) => `Delete: ${ad}`,
  silBaslik: "Delete this line?",
  silAciklama: (ad) => `${ad} will be removed from this month and cannot be typed in again.`,
  silOnay: "Delete line",
  silindi: "Line deleted",
  vazgec: "Cancel",
  kapat: "Close",
};

export const magazaSatisMetin = katalog<MagazaSatisMetinleri>("mağaza satışları", { tr: TR, en: EN });

/** Dilin metinleri; tanınmayan dil Türkçe */
export function magazaSatisMetinleri(dil: string | null | undefined): MagazaSatisMetinleri {
  return magazaSatisMetin(dil);
}

/**
 * Elle yazılmış satırların notu, ayın durumuna göre: geçiş günü yokken ve ondan önceki ayda satırlar tek kaynaktır, silmek
 * önerilmez (yeniden yazılamaz); iki kez sayılma yalnız geçiş ayında olabilir. `gun`: geçiş gününün yazılışı
 */
export function elleSatirNotu(m: MagazaSatisMetinleri, durum: MagazaSatisDurumu, gun: string | null): { tone: "neutral" | "warn"; text: string } {
  if (durum === "sayilir" && gun) return { tone: "warn", text: m.elleGecisAyi(gun) };
  return { tone: "neutral", text: durum === "once" && gun ? `${m.elleTekKaynak} ${m.onceAciklama(gun)}` : m.elleTekKaynak };
}
