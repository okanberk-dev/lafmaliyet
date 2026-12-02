import { eq, or, type SQL } from "drizzle-orm";

import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";

import { schema as s } from "./db";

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
  if (scope === ALL_BRANCHES) return undefined;
  return shared ? or(eq(s.invoices.branchId, scope), eq(s.invoices.companyWide, true)) : eq(s.invoices.branchId, scope);
}
