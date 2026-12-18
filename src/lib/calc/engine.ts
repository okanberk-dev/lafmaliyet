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
