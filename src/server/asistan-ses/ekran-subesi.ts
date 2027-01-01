import "server-only";

import { screenBranch } from "@/lib/assistant/page-context";
import type { BranchScope } from "@/lib/branches";
import { branchScope } from "@/server/branch-scope";

/** Ekranın şubesi: tarayıcının gönderdiği (tanınırsa), yoksa çerezdeki seçim */
export async function ekranSubesi(raw: string | null): Promise<BranchScope> {
  const cerez = await branchScope();
  return screenBranch(raw, cerez.branches) ?? cerez.scope;
}
