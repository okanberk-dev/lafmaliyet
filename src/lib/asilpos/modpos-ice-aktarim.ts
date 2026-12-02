import type { OkcVatLine } from "@/lib/okc-z";

/**
 * Eski kasadan içe aktarılmış günün biçimi (modpos_import_days satırı; TL, panelin kasa raporu alanlarıyla aynı adlar).
 * Günler 29 Kasım 2026'da Ayarlar'dan dosyayla içe aktarılmıştı; MK4-c'de o ekran kalktı (veri yerinde, salt okunur).
 * Kasaya giden uç (GET /api/panel/pos/modpos-gunler) ve Kasa ekranı günleri okur (src/server/asilpos/modpos-gecmis.ts
 * loadImportedDays); uçta içe aktarılan gün esastır (MP5, MODPOS_UC_SIRASI: içe aktarılan > kasa raporu > kapanmış föy),
 * Kasa raporu › Günden güne'de en düşük önceliklidir (MODPOS_KASA_SIRASI). Saf tip; yazan yoktur.
 */
export interface ModposImportDay {
  date: string;
  zNo: string | null;
  receipts: number | null;
  cash: number;
  card: number;
  mealCard: number;
  online: number;
  other: number;
  discounts: number | null;
  offRevenue: number;
  vat: OkcVatLine[] | null;
}
