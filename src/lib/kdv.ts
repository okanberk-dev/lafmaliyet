/**
 * Alış faturasının KDV'si (dışa aktarımın Faturalar sekmesi, muhasebe paketi, tedarikçinin fatura bağlama penceresi):
 * faturanın KDV toplamı (`vat`, Paraşüt); yoksa (içe aktarılmışlarda 0) ödenecek − (tutar − iskonto). Tevkifatlı faturada
 * KDV'nin tamamı ve tevkif edilen kısım ayrı okunur. Nakit planının KDV tahmini Vergi bölümüyle birlikte 27 Kasım 2026'da
 * kaldırıldı (KDV beyanını muhasebeci yürütüyor). Saf modül; tests/fatura-kdv.test.ts.
 */

import type { Invoice } from "./calc/types";
import { ayKurus } from "./money";

type PurchaseVatInput = Pick<Invoice, "amount" | "discount" | "payable"> & { vat?: number | null };

/** En yüksek KDV oranı (%1, %10, %20) */
const MAX_VAT_RATE = 0.2;

/**
 * Kayıttaki KDV toplamı, tutarlar onu taşıyabiliyorsa (net tutarın en çok %20'si). Paraşüt bağı kopan (iptal) kayıtta
 * tutarlar panelde değişince `vat` 0 yazılır (saveInvoice, rules.ts amountsChanged); bu sınır ondan önce (24 Ekim
 * 2026) tutarı düşürülmüş kayıtlar içindir: eski `vat`'a güvenilse olmayan KDV indirilir, fark tevkifat sanılırdı.
 */
function storedVat(inv: PurchaseVatInput): number | null {
  const vat = inv.vat ?? 0;
  if (vat <= 0) return null;
  return vat <= (inv.amount - inv.discount) * MAX_VAT_RATE + 1 ? vat : null;
}

/**
 * Alış faturasının indirilecek KDV'si: KDV toplamı (`vat`, tevkifat düşülmemiş); yoksa ödenecek − (tutar − iskonto).
 * İadede (eksi) fark kullanılır.
 */
export function purchaseVat(inv: PurchaseVatInput): number {
  return storedVat(inv) ?? inv.payable - (inv.amount - inv.discount);
}

/**
 * Dosyaya yazılan fatura KDV'si: `purchaseVat` kuruşa yuvarlanmış. Çalışma kitabının Faturalar sekmesi (satır ve TOPLAM)
 * ve muhasebe paketi (Faturalar sütunu, TOPLAM, Özet'in "Faturaların KDV'si") bu tek fonksiyonu kullanır: aynı
 * faturanın KDV'si ve ayın toplamı iki dosyada kuruşu kuruşuna aynı (EX1 PR 5; tests/muhasebe-paketi-kdv.test.ts).
 *
 * Kural (docs/MUHASEBE-PAKETI.md › Faturaların KDV'si): faturada yazan KDV toplamı (Paraşüt'ün `vat`'ı) artıysa ve net
 * tutarın %20'sini (+1 ₺) aşmıyorsa esas odur; ödenecek − net ile farklı olsa da (tevkifat, ÖİV/ÖTV). 0, boş ya da bu
 * sınırı aşıyorsa ödenecek − (tutar − iskonto). İadede (eksi `vat`) yazan KDV kullanılmaz, her zaman ödenecek − net:
 * tevkifatlı ya da ÖİV'li iadede bu, yazan KDV'den farklıdır (storedVat yalnız artı `vat`'ı kabul eder; ana dışa aktarımda
 * da böyle, tests/muhasebe-paketi-kdv.test.ts).
 */
export function roundedPurchaseVat(inv: PurchaseVatInput): number {
  return Math.round(purchaseVat(inv) * 100) / 100;
}

/** Faturadaki KDV tevkifatı: KDV toplamı − tedarikçiye ödenen KDV (ödenecek − net); tevkifatsız ve iadede 0 */
export function purchaseWithheld(inv: PurchaseVatInput): number {
  const vat = storedVat(inv);
  if (vat === null) return 0;
  const withheld = vat - (inv.payable - (inv.amount - inv.discount));
  return withheld > 0.01 ? withheld : 0;
}

/**
 * Dosyaya yazılan tevkifat: `purchaseWithheld`, ayın kuralıyla kuruşa yuvarlı (`tekKurus`: motorun `tekKurusAt(belgenin
 * ayı)`); tevkifatsız faturada null (hücre boş kalır). Çalışma kitabının ve muhasebe paketinin "Tevkifat (KDV-2)" sütunu
 * bu tek fonksiyondan (tests/muhasebe-paketi-kdv.test.ts)
 */
export function roundedPurchaseWithheld(inv: PurchaseVatInput, tekKurus: boolean): number | null {
  const withheld = purchaseWithheld(inv);
  return withheld > 0 ? ayKurus(tekKurus, withheld) : null;
}
