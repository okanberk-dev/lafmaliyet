import { eq, or, type SQL } from "drizzle-orm";

import { ALL_BRANCHES, type BranchScope, isKume } from "@/lib/branches";

import { schema as s } from "./db";
import { kiskac, kumeKosulu, ortakGorunur } from "./kapsam-kosulu";

/**
 * Faturanın şube koşulu (docs/SUBE.md › Faturanın şubesi; kural src/lib/invoice-branch.ts invoiceInScope): "Tümü"de
 * koşul yok; tek şubede o şubenin faturaları ve bilinçli işletme geneli olanlar. Şubesi seçilmemiş fatura (ikisi de
 * boş) tek şubede görünmez, ekran onu "Şubesi seçilmemiş" uyarısıyla sayar. Çerez okumaz: kapsamı çağıran verir
 * (eşitleme ve betikler de kullanır).
 *
 * `shared` (şube ayrımı 2, 2 Aralık 2026): tek şubede işletme geneli faturalar da görünür mü. İşletme geneli kayıtlar alanı
 * "Yalnız not" kipindeyken (varsayılan; `sharedShownFor`, src/server/branch-scope.ts) hayır: yalnız şubenin kendi faturaları.
 * Varsayılan true (eşitleme, betikler ve eski çağrılar bugünkü kuralla); ekranların yükleyicileri kipi kendileri verir
 */
export function invoiceScopeWhere(scope: BranchScope, shared = true): SQL | undefined {
  // Kıskaç (K20): kapsamlı yöneticinin isteğinde kapsam onun şubeleriyle kesişir; şubesiz fatura (işletme geneli, şubesi
  // seçilmemiş) yalnız bütün Türk lirası şubeleri onunsa
  const k = kiskac(scope);
  if (isKume(k)) return kumeKosulu(s.invoices.branchId, k, true);
  // yönetici-kapsamı: sube kıskaçtan geçmiş kapsam
  if (k === ALL_BRANCHES) return undefined;
  const ortak = shared && ortakGorunur();
  return ortak ? or(eq(s.invoices.branchId, k), eq(s.invoices.companyWide, true)) : eq(s.invoices.branchId, k);
}
