import "server-only";

import { notInArray, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

import { yabanciSatirMetni } from "@/lib/ad-esleme";
import { anaParaSubesi, sortBranches } from "@/lib/branches";
import { schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

/**
 * Ad eşlemesinin şube ayrımı, sunucu yarısı (P7; kural src/lib/ad-esleme.ts; docs/SUBE.md › Ad eşlemesi ve yabancı şube).
 * Kütük çağıranın işleminin içinden okunur (eşleştirmeyle aynı anda yazılan şube yok sayılmasın). Yabancı para birimli
 * şube yokken (bugün) `yabanciHaric` koşul eklemez: Tuzla ve Marina'nın sorguları P7'den önceki gibidir, fark yalnız bu
 * kütük okumasıdır.
 */

/** Okuyucu: veritabanı ya da işlem (yalnız select) */
type Reader = Pick<DB, "select">;

export interface YabanciSube {
  id: string;
  name: string;
  currency: string | null;
}

/** Para birimi ana para birimi olmayan şubeler (pasifler dahil, kütüğün sırasıyla); bugün boş */
export async function yabanciSubeler(db: Reader): Promise<YabanciSube[]> {
  const rows = await db.select({ id: s.branches.id, name: s.branches.name, currency: s.branches.currency, sortOrder: s.branches.sortOrder }).from(s.branches);
  return sortBranches(rows.filter((b) => !anaParaSubesi(b))).map((b) => ({ id: b.id, name: b.name, currency: b.currency }));
}

/** Satırın şube sütunu yabancı şubelerden biri değil; yabancı şube yoksa koşul yok (sorgu aynı kalır) */
export function yabanciHaric(col: PgColumn, yabanci: readonly YabanciSube[]): SQL | undefined {
  return yabanci.length ? notInArray(col, yabanci.map((b) => b.id)) : undefined;
}

/** Verilen şubelerden yabancı olanı (ilk) */
export function yabanciOlan(yabanci: readonly YabanciSube[], branchIds: Iterable<string | null | undefined>): YabanciSube | null {
  for (const id of branchIds) {
    const b = id ? yabanci.find((x) => x.id === id) : undefined;
    if (b) return b;
  }
  return null;
}

/** Yabancı şubenin satırını elle bağlayan eylemin kapısı: şubelerden biri yabancıysa UserError (yabanciSatirMetni) */
export function yabanciSatirReddi(yabanci: readonly YabanciSube[], branchIds: Iterable<string | null | undefined>): void {
  const b = yabanciOlan(yabanci, branchIds);
  if (b) throw new UserError(yabanciSatirMetni(b));
}
