import "server-only";

// yönetici-kapsamı: kapali dosya: okuduğu kartların hiçbiri şubelerle sınırlı yöneticiye açık değil (arac-kapsami.ts › SINIRLI_ARACLAR)

import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { ALL_BRANCHES } from "@/lib/branches";
import { consistency } from "@/lib/calc/insights";
import { invoiceBranchValue } from "@/lib/invoice-branch";
import { displayUnit } from "@/lib/stock-estimate";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";

/*
 * Kritik eşik, faturanın şubesi, "Alım yok (0)" ve bulgu kartlarının kayıtları (T25, docs/ASISTAN-ISLEMLER.md § 2.7; SALT
 * OKUR): önizleme, bayatlık, uygulama ve doğrulama aynı işlevle okur.
 */

/** Eşik kendi biriminde (gr, ml, adet; satır yoksa null) ve ekranda yazıldığı birim. Birim değişirse aynı sayı başka miktardır */
export const zEsik = z.object({ qty: z.number().nullable(), birim: z.string() });
export type Esik = z.output<typeof zEsik>;
/** Şubenin eşiği; malzeme silindiyse null */
export async function esikOku(branchId: string, ingredientId: number): Promise<Esik | null> {
  const db = getDb();
  const [[i], [e]] = await Promise.all([
    db.select({ unit: s.ingredients.unit, countUnit: s.ingredients.countUnit }).from(s.ingredients).where(eq(s.ingredients.id, ingredientId)).limit(1),
    db.select({ qty: s.stockThresholds.qty }).from(s.stockThresholds).where(and(eq(s.stockThresholds.branchId, branchId), eq(s.stockThresholds.ingredientId, ingredientId))).limit(1),
  ]);
  return i ? { qty: e?.qty ?? null, birim: displayUnit(i).unit } : null;
}

export const zFaturaSubesi = z.object({ value: z.string().nullable(), supplier: z.string(), date: z.string(), payable: z.number() });
/** Faturanın şubesi ("isletme": işletme geneli; null: seçilmemiş); fatura silindiyse null */
export async function faturaSubesiOku(id: number): Promise<z.output<typeof zFaturaSubesi> | null> {
  const i = s.invoices;
  const [r] = await getDb()
    .select({ branchId: i.branchId, companyWide: i.companyWide, supplier: i.supplier, date: i.date, payable: i.payable })
    // para-kapsamı: tek fatura, kimliğiyle; şubesi yabancı para birimli şube olamaz (P3, src/lib/invoice-branch.ts)
    .from(i)
    .where(eq(i.id, id))
    .limit(1);
  return r ? { value: invoiceBranchValue(r), supplier: r.supplier, date: r.date, payable: r.payable } : null;
}

/** Malzemenin o ayki satırı, Tutarlılık'ın "Tümü" görünümündeki gibi (elle alım işletme genelinindir); listede yoksa null */
export async function tutarlilikSatiri(month: string, ingredientId: number) {
  // Modelden yalnız miktar ve sayım durumu okunur
  // şube-ayrımı: asistan.alim-yok
  const model = await loadModel({ scope: ALL_BRANCHES });
  const r = consistency(model, month).rows.find((x) => x.ingredient.id === ingredientId);
  return r ? { stock: r.stock, purchased: r.purchased, stockDrop: r.stockDrop } : null;
}
/** Ayın yazılı alım satırı; yoksa null */
export async function alimSatiri(month: string, ingredientId: number): Promise<{ qty: number; note: string | null } | null> {
  const p = s.purchaseQuantities;
  const [r] = await getDb().select({ qty: p.qty, note: p.note }).from(p).where(and(eq(p.month, month), eq(p.ingredientId, ingredientId))).limit(1);
  return r ?? null;
}

export const zBulgu = z.object({ section: z.string(), title: z.string(), detail: z.string().nullable(), resolved: z.boolean() });
export type Bulgu = z.output<typeof zBulgu>;
/** Tutarlılık'ın bütün bulguları (işletme geneli), ekrandaki sırayla */
export const bulgular = () => getDb().select().from(s.findings).orderBy(desc(s.findings.createdAt), desc(s.findings.id));
export async function bulguOku(id: number): Promise<Bulgu | null> {
  const [r] = await getDb().select().from(s.findings).where(eq(s.findings.id, id)).limit(1);
  return r ? zBulgu.parse(r) : null;
}
