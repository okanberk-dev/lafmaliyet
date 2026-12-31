// Veritabanı şemasının giriş dosyası: tablolar `schema/` altındaki modüllerdedir, bu dosya onları yeniden dışa aktarır.
// drizzle-kit (`drizzle.config.ts`) ve şemayı kullanan her yer buradan (`@/server/db/schema`) okur; modüller birbirini
// doğrudan içe aktarır. Buradan dışa açılmayan tabloyu drizzle-kit görmez: yeni tablo aşağıdaki listeye de yazılır.
//
//   schema/temel.ts: Ortak kolon yardımcıları, Kullanıcılar, Ayarlar, Şubeler ve kanallar, Yöneticinin şube kapsamı,
//    AsilPOS şube kurulumu
//   schema/urun-satis-fatura.ts: Hammaddeler, Ürünler & reçeteler, Aylar & satışlar, Faturalar
//   schema/cari-personel-gider.ts: Tedarikçiler (cari kartları), Personel & giderler, Fatura kategorileri, Hammadde
//    kategorileri ve sayım grupları, Aylık harcamalar
//   schema/stok.ts: Stok sayımı & tutarlılık, Tahmini stok, Sürekli stok defteri
//   schema/entegrasyon-bildirim.ts: Paraşüt entegrasyonu, Hatırlatıcılar ve bildirimler, Günlük işler, Hata kaydı,
//    Reçete değişiklik önerileri, Kişisel hatırlatıcılar, Karaoke, Anlık bildirim
//   schema/kasa-raporu-fotograf.ts: Gün sonu kasa raporu, Zayi ve ikram, Mal siparişi ve hızlı sayım (kaldırıldı),
//    Fotoğraflar ve fotoğraftan okuma
//   schema/komisyon-liste-asistan.ts: Komisyon ve hakediş, Kontrol listeleri, Claude bağlantısı, Sesli ve yazılı
//    asistan, Asistanın önerileri, Asistanın hafızası, Özel günler, Personel istekleri
//   schema/asilpos-vergi-vardiya.ts: AsilPOS (kafenin kasası), ModPOS kasa föyü, Vergi, Vardiya planı, Şube başına
//    ayarlar, Mutabakat
//   schema/perakende.ts: Perakende kataloğu, Mağazanın iç depoları, Mağaza stok belgesi
//
// Dışa açılanlar adlarıyla sayılır (`export *` yok), iki nedenle. Sıra: şemayı ad alanı olarak okuyanlar (drizzle-kit,
// `import * as s`) adları bölünmeden önceki sırayla görür; `export *` modül modül eklerdi. Gizlilik: modüller arası
// paylaşılan iç yardımcılar (createdAt, bytea, updatedAt, branchId, branchIdNullable, authorText, photoCheckJson) kendi
// modüllerinden dışa açılır ama buradan açılmaz.

export {
  users,
  userTokens,
  loginDeviceLocks,
  revokedSessions,
  settings,
  settingVersions,
  branches,
  userBranchScopes,
  asilposInstalls,
  posPlatformKeys,
  posPlatformState,
} from "./schema/temel";
export {
  ingredients,
  ingredientPrices,
  categories,
  products,
  saleItems,
  saleItemBranches,
  saleItemBranchPrices,
  recipeItems,
  productPrices,
  months,
  salesLines,
  posMappings,
  invoices,
} from "./schema/urun-satis-fatura";
export {
  suppliers,
  supplierEntries,
  supplierAllocations,
  invoiceDocuments,
  staff,
  staffVersions,
  staffDocuments,
  staffAdvances,
  fixedExpenses,
  fixedExpenseVersions,
  investments,
  invoiceCategories,
  ingredientCategories,
  countGroups,
  expenseCategories,
  expenseEntries,
  pnlEntries,
} from "./schema/cari-personel-gider";
export {
  stockCounts,
  stockExtras,
  purchaseQuantities,
  stockThresholds,
  stockLedgerPeriods,
  stockLedgerMoves,
  stockLedgerReseals,
  stockLedgerOpeningAdditions,
  stockEntries,
  stockInvoiceAccepts,
  stockCountZeroFills,
  invoiceLineSuggestions,
  findings,
  activityLog,
} from "./schema/stok";
export {
  integrationState,
  parasutSyncRuns,
  parasutBillLines,
  parasutProductLinks,
  parasutCategoryRules,
  ingredientPriceHolds,
  reminders,
  notificationRecipients,
  notificationLog,
  jobRuns,
  errorLog,
  recipeChangeRequests,
  recipeVersions,
  userReminders,
  karaokeSessions,
  karaokeReminders,
  pushSubscriptions,
} from "./schema/entegrasyon-bildirim";
export type { RecipeSnapshot, ProposedProduct } from "./schema/entegrasyon-bildirim";
export {
  cashReports,
  cashReportRevisions,
  cashCounts,
  cashReportPhotos,
  cashOuts,
  wasteEntries,
  reorderItems,
  quickCounts,
  supplierOrders,
  photos,
  aiCalls,
  assistantOps,
  invoiceReadings,
} from "./schema/kasa-raporu-fotograf";
export {
  commissionMonths,
  checklistTemplates,
  checklistItems,
  checklistRuns,
  checklistAnswers,
  mcpClients,
  mcpCodes,
  mcpGrants,
  mcpTokens,
  mcpCalls,
  asistanOturumlari,
  asistanGorusmeleri,
  fiyatOnerileri,
  assistantSuggestions,
  assistantPrefs,
  assistantStanding,
  specialDays,
  posStale,
  posMarks,
  staffRequests,
} from "./schema/komisyon-liste-asistan";
export {
  posDailySales,
  posDayReports,
  posDayRevisions,
  asilposDayEnds,
  modposCashSheets,
  modposImportDays,
  modposImports,
  taxAssets,
  taxFilings,
  taxAdjustments,
  shifts,
  branchSettings,
  reconStatements,
  reconLines,
} from "./schema/asilpos-vergi-vardiya";
export {
  perakendeUrunler,
  perakendeUrunGecmisi,
  perakendeIceAktarmalar,
  perakendeIceAktarmaUrunleri,
  magazaDepolari,
  magazaDepoBolumleri,
  magazaStokBelgeleri,
  magazaStokOkutmalari,
  magazaStokCihazlari,
  magazaStokBelgeSatirlari,
  magazaStokOzetleri,
  magazaStokBolumHareketleri,
  magazaStokRafKayitlari,
} from "./schema/perakende";
