// Hesap motorunun giriş dosyası: kod `engine/` altındaki modüllerdedir, bu dosya onları yeniden dışa aktarır. Motoru
// kullanan her yer buradan (`@/lib/calc/engine`) içe aktarır; modüller birbirini doğrudan içe aktarır.
//
//   engine/yardimcilar.ts: Yardımcılar (ay, yuvarlama, oran)
//   engine/urun-ekonomisi.ts: Ürün ekonomisi
//   engine/surumler.ts: Geçerlilik aralığı ve "şu aydan itibaren" sürümler
//   engine/personel.ts: Personel maliyeti
//   engine/sabit-giderler.ts: Sabit giderler, kira stopajı, gün oranı
//   engine/sayim-birimi.ts: Sayım birimi
//   engine/model-tanimlari.ts: Modelin türleri, Gelir-gider satır adları ve hücre metinleri
//   engine/model.ts: createModel, Model ve yıl toplamı
//
// createModel ayın kurallarını kurar, sonra modelin bölümlerini sırayla (bölümler yalnız ona açıktır, buradan açılmaz):
//
//   engine/model-temel.ts: Ayın kurallarının tipi, veri kümesinin haritaları
//   engine/model-pos-komisyonu.ts: Kart payı ve banka POS komisyonu
//   engine/model-recete-adet.ts: Reçete miktarı, satış adedi, tüketim, zayi ve ikram
//   engine/model-site-satislari.ts: laffogato.net online satışları
//   engine/model-urunler.ts: Birim maliyet, ürün hesabı, zayi ve ikramın maliyeti
//   engine/model-satislar.ts: Ayın satışları, satış listesinin dönemi, online satışın maliyeti
//   engine/model-personel-sabit.ts: Ayın personeli ve sabit giderleri
//   engine/model-stok.ts: Stok sayımı ve FIFO
//   engine/model-harcamalar.ts: Faturalar, aylık harcamalar, başabaşın sabit gideri
//   engine/model-mal-maliyeti.ts: Mal maliyeti ve stok akışı
//   engine/model-ciro-kdv.ts: KDV hariç ciro, önceki gün iadeleri
//   engine/model-gelir-gider.ts: Ayın Gelir-gider hesabı (pnlMonth)
//   engine/model-gelir-gider-satirlari.ts: Gelir-gider satırları ve hücre değeri
//
// Modüller arası paylaşılan iç yardımcılar (sum, groupVersions, versionAt, withVersion) kendi modüllerinden dışa açılır
// ama buradan açılmaz: o modüllerin dışa açtıkları aşağıda adlarıyla sayılır, ötekiler bütünüyle (`export *`).

export {
  productKey,
  daysInMonth,
  shiftMonth,
  monthOfDate,
  currentMonthTR,
  yearMonths,
  ceilTo,
  ratioOrZero,
  normalizeSupplier,
} from "./engine/yardimcilar";
export * from "./engine/urun-ekonomisi";
export {
  inRange,
  activeFromRange,
  fixedAt,
  staffAt,
  fixedHistory,
  staffHistory,
  planVersionChange,
  mealCardCarry,
  valueMonthFor,
  rangeStatus,
} from "./engine/surumler";
export type { FixedHistoryEntry, StaffHistoryEntry, VersionPlan, RangeStatus } from "./engine/surumler";
export * from "./engine/personel";
export * from "./engine/sabit-giderler";
export * from "./engine/sayim-birimi";
export * from "./engine/model-tanimlari";
export * from "./engine/model";
