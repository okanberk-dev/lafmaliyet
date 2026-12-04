"use server";

import { and, eq, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { zFormBranch } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { num } from "@/lib/format";
import { addDays } from "@/lib/reminders";
import { entryLineIssue, STOCK_ENTRY_KINDS, STOCK_ENTRY_LABEL, STOCK_ENTRY_MAX_LINES, stockEntryLineSchema } from "@/lib/stok-defteri/mal-girisi";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { formBranch } from "@/server/branch-scope";
import { getDb, schema as s } from "@/server/db";
import { entryLogText, writeStockEntries } from "@/server/stok-girisi";

import { logActivity } from "./log";
import { attempt, UserError, zClientKey, zDate, zOptText } from "./util";

// Elle stok hareketi (ST1-4; docs/STOK-DEFTERI.md › Mal girişi): faturasız şubenin mal girişi ve yöneticinin düzeltmesi.
// Personel ve müdür mal girişini bugünün iş gününe yazar, tutar yazamaz; yönetici son 62 güne yazar, tutar girer, düzeltir
// ve iptal eder. Kayıt şubenin stok defterini besler; Gelir-gider mal maliyeti değişmez. Silme yok, iptal var.

/** Yöneticinin geçmişe yazabileceği en çok gün */
const ADMIN_BACK_DAYS = 62;

const entrySchema = z.object({
  kind: z.enum(STOCK_ENTRY_KINDS),
  date: zDate,
  lines: z.array(stockEntryLineSchema).min(1, "En az bir satır girin").max(STOCK_ENTRY_MAX_LINES, `Bir kayıtta en çok ${STOCK_ENTRY_MAX_LINES} satır`),
  supplier: zOptText(120),
  /** Düzeltmede neden zorunlu */
  note: zOptText(300),
  clientKey: zClientKey,
  /** Formun şubesi (stok sayımıyla aynı kural: etkin fiziksel şube, kilitli personelde kendi şubesi) */
  branchId: zFormBranch,
});

export async function addStockEntries(input: z.input<typeof entrySchema>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz");
    const { branchId: raw, ...d } = entrySchema.parse(input);
    const admin = me.role === "admin";
    if (d.kind === "duzeltme" && !admin) throw new UserError("Düzeltmeyi yalnız yönetici yapar");
    if (d.kind === "duzeltme" && !d.note) throw new UserError("Düzeltmenin nedenini yazın");
    if (!admin && d.lines.some((l) => l.amount !== null && l.amount !== undefined)) throw new UserError("Tutarı yalnız yönetici girer");
    for (const l of d.lines) {
      const issue = entryLineIssue(d.kind, l);
      if (issue) throw new UserError(issue);
    }
    const today = businessDate();
    // Personel ve müdür her zaman bugünün iş gününe yazar: gece açık kalan sekmenin dünkü günü yok sayılır
    const date = admin ? d.date : today;
    if (date > today) throw new UserError("İleri tarihe giriş yazılmaz");
    if (date < addDays(today, -ADMIN_BACK_DAYS)) throw new UserError(`En çok ${ADMIN_BACK_DAYS} gün geriye yazılır`);
    // "kasa:" öneki kasanın anahtarlarına ayrılmıştır (kasa:<şube>:<anahtar>): panel onu taklit edemez
    if (d.clientKey?.startsWith("kasa:")) throw new UserError("Geçersiz form anahtarı; sayfayı yenileyin");
    const branchId = await formBranch(raw, "count");
    const out = await writeStockEntries({
      branchId,
      date,
      kind: d.kind,
      lines: d.lines.map((l) => ({ ...l, amount: admin ? (l.amount ?? null) : null })),
      supplier: d.supplier,
      note: d.note,
      clientKey: d.clientKey,
      source: "panel",
      createdBy: typeof me.id === "number" ? me.id : null,
      createdByName: me.name,
    });
    if (!out.ok) throw new UserError(out.message);
    if (!out.repeated) await logActivity(me, STOCK_ENTRY_LABEL[d.kind], entryLogText(date, out.names, d.note), { branchId });
    refresh();
    return { count: d.lines.length, repeated: out.repeated };
  });
}

const voidSchema = z.object({
  id: z.number().int().positive(),
  reason: z.string().trim().min(3, "İptalin nedenini yazın").max(300),
});

/** İptal (yönetici, nedenle): satır kalır, deftere girmez; işlem geçmişine düşer */
export async function voidStockEntry(input: z.input<typeof voidSchema>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const { id, reason } = voidSchema.parse(input);
    const db = getDb();
    const [row] = await db
      .update(s.stockEntries)
      .set({ voidedAt: new Date(), voidedBy: me.name, voidReason: reason })
      .where(and(eq(s.stockEntries.id, id), isNull(s.stockEntries.voidedAt)))
      .returning({ id: s.stockEntries.id, kind: s.stockEntries.kind, date: s.stockEntries.date, branchId: s.stockEntries.branchId, ingredientId: s.stockEntries.ingredientId, enteredQty: s.stockEntries.enteredQty, enteredUnit: s.stockEntries.enteredUnit });
    if (!row) throw new UserError("Kayıt bulunamadı ya da zaten iptal edilmiş");
    const [ing] = await db.select({ name: s.ingredients.name }).from(s.ingredients).where(eq(s.ingredients.id, row.ingredientId));
    await logActivity(me, `${STOCK_ENTRY_LABEL[row.kind]} iptal edildi`, `${row.date}: ${ing?.name ?? `#${row.ingredientId}`} ${num(row.enteredQty)} ${row.enteredUnit} · ${reason}`, { branchId: row.branchId });
    refresh();
    return null;
  });
}
