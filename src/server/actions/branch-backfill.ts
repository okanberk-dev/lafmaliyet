"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { BRANCH_ID_MAX } from "@/lib/branches";
import { requireAdmin } from "@/server/auth/dal";
import { applyBackfill, previewBackfill, undoBackfill } from "@/server/branch-backfill";

import { attempt } from "./util";

// Açılış öncesi kayıtları ilk şubeye toplu atama (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Açılış öncesi kayıtlar).
// Üç eylem de yalnız yönetici. Kurallar src/lib/branch-backfill.ts, veritabanı src/server/branch-backfill.ts.

const kindSchema = z.enum(["sabit", "yatirim", "harcama", "hatirlatici"]);

/** Önizleme: aday kayıtlar kayıt kayıt (yazmaz). `target`: hedef şube; verilmezse ilk açılan şube */
export async function previewBranchBackfill(target?: string | null) {
  return attempt(async () => {
    await requireAdmin("isletme");
    return previewBackfill(z.string().max(BRANCH_ID_MAX).nullish().parse(target) ?? null);
  });
}

const applySchema = z.object({
  target: z.string().min(1, "Hedef şubeyi seçin").max(BRANCH_ID_MAX),
  picks: z
    .array(z.object({ kind: kindSchema, id: z.number().int().positive() }))
    .min(1, "Atanacak kayıt seçin")
    .max(2000, "Tek seferde en fazla 2000 kayıt"),
});

/** Seçilen kayıtları hedef şubeye yazar (tek işlem; işlem geçmişine eski → yeni şube; toplu kimlikle Geri al) */
export async function applyBranchBackfill(input: z.input<typeof applySchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const { target, picks } = applySchema.parse(input);
    const result = await applyBackfill(me, target, picks);
    refresh();
    return result;
  });
}

/** Toplu atamayı toplu kimlikle geri alır: hâlâ hedef şubede duran kayıtlar işletme geneline döner */
export async function undoBranchBackfill(batchId: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const result = await undoBackfill(me, z.string().max(64).parse(batchId));
    refresh();
    return result;
  });
}
