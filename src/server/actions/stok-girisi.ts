"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { stokHata } from "@/lib/stok-hata-metin";
import { isPanelAssistantVia } from "@/lib/activity-via";
import { BRANCH_ID_MAX, tillBranches, zFormBranch } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { num } from "@/lib/format"; // dil-sabit: işlem geçmişinin sayısı
import { ENTRY_FORM_KINDS, entryDayIssue, entryLineIssue, STOCK_ENTRY_LABEL, STOCK_ENTRY_MAX_LINES, stockEntryLineSchema, transferIssue } from "@/lib/stok-defteri/mal-girisi";
import { currentVia } from "@/server/activity-via";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { azHaberiEskit } from "@/server/az-kalan-durumu";
import { formBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { kapsamKaydiKapisi, kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { entryLogText, writeStockEntries, writeStockTransfer } from "@/server/stok-girisi";
import { lockLedgerBranches, sealedWriteCheck } from "@/server/stok-defteri-muhurlu";

import { logActivity } from "./log";
import { attempt, UserError, zClientKey, zDate, zOptText } from "./util";
import { ekranAcikOlmali, paraAcikOlmali } from "@/server/ekran-tipi";

// Elle stok hareketi (ST1-4; docs/STOK-DEFTERI.md › Mal girişi): faturasız şubenin mal girişi ve yöneticinin düzeltmesi.
// Personel ve müdür mal girişini bugünün iş gününe yazar, tutar yazamaz; yönetici son 62 güne yazar, tutar girer, düzeltir
// ve iptal eder. Kayıt şubenin stok defterini besler; Gelir-gider mal maliyeti değişmez. Silme yok, iptal var. ST1-4c:
// yönetici mal girişini elle girilmiş (kalemsiz) faturaya bağlar ve şubeler arası transfer yazar.

const entrySchema = z.object({
  kind: z.enum(ENTRY_FORM_KINDS),
  date: zDate,
  lines: z.array(stockEntryLineSchema).min(1, zMetin(stokHata, (m) => m.enAzBirSatirGirin)).max(STOCK_ENTRY_MAX_LINES, zMetin(stokHata, (m) => m.birKayittaEnCokSatir(STOCK_ENTRY_MAX_LINES))),
  supplier: zOptText(120),
  /** Düzeltmede neden zorunlu */
  note: zOptText(300),
  clientKey: zClientKey,
  /** Formun şubesi (stok sayımıyla aynı kural: etkin fiziksel şube, kilitli personelde kendi şubesi) */
  branchId: zFormBranch,
  /** Elle girilmiş kalemsiz faturaya bağlama (yalnız yönetici, yalnız mal girişi; §8.4) */
  invoiceId: z.number().int().positive().nullish(),
});

export async function addStockEntries(input: z.input<typeof entrySchema>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz", "sube");
    await ekranAcikOlmali("/panel/sayim/mal-girisi");
    const { branchId: raw, ...d } = entrySchema.parse(input);
    // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi formBranch'ten
    const admin = me.role === "admin";
    if (d.kind === "duzeltme" && !admin) throw new UserError(dilli(stokHata, (m) => m.duzeltmeyiYalnizYoneticiYapar));
    if (d.kind === "duzeltme" && !d.note) throw new UserError(dilli(stokHata, (m) => m.duzeltmeninNedeniniYazin));
    if (!admin && d.lines.some((l) => l.amount !== null && l.amount !== undefined)) throw new UserError(dilli(stokHata, (m) => m.tutariYalnizYoneticiGirer));
    if (d.invoiceId && !admin) throw new UserError(dilli(stokHata, (m) => m.faturayaBaglamayiYalnizYoneticiYapar));
    if (d.invoiceId && d.kind !== "giris") throw new UserError(dilli(stokHata, (m) => m.yalnizMalGirisiFaturayaBaglanir));
    for (const l of d.lines) {
      if (entryLineIssue(d.kind, l, "tr")) throw new UserError(ikiDilde((dil) => entryLineIssue(d.kind, l, dil)!));
    }
    const today = businessDate();
    // Personel ve müdür her zaman bugünün iş gününe yazar: gece açık kalan sekmenin dünkü günü yok sayılır
    const date = admin ? d.date : today;
    if (entryDayIssue(date, today, "giris", "tr")) throw new UserError(ikiDilde((dil) => entryDayIssue(date, today, "giris", dil)!));
    // "kasa:" öneki kasanın anahtarlarına ayrılmıştır (kasa:<şube>:<anahtar>): panel onu taklit edemez
    if (d.clientKey?.startsWith("kasa:")) throw new UserError(dilli(stokHata, (m) => m.gecersizFormAnahtariSayfayiYenileyin));
    const branchId = await formBranch(raw, "count", { requireExplicit: true });
    // Şubelerle sınırlı yönetici yalnız kendi şubesinin faturasına bağlar
    if (d.invoiceId && kapsamliKisiOf(me)) {
      const [fatura] = await getDb().select({ branchId: s.invoices.branchId }).from(s.invoices).where(eq(s.invoices.id, d.invoiceId)).limit(1);
      if (fatura) kapsamKaydiKapisi(fatura.branchId, me);
    }
    // Kapı seçili kapsama yukarıda bakar; kaydın şubesi ayrıca (P3): Tuzla ya da "Tümü" seçiliyken de para birimi Türk lirası
    // olmayan şubeye tutarlı mal girişi yazılmaz
    await paraAcikOlmali("/panel/sayim/mal-girisi", branchId);
    const out = await writeStockEntries({
      branchId,
      date,
      kind: d.kind,
      lines: d.lines.map((l) => ({ ...l, amount: admin ? (l.amount ?? null) : null })),
      supplier: d.supplier,
      note: d.note,
      clientKey: d.clientKey,
      // Panel asistanının onay kartından gelen çağrı (ST1-7) kaydı "asistan" kaynağıyla yazar; geri kalan her şey aynı
      source: isPanelAssistantVia(currentVia()) ? "asistan" : "panel",
      createdBy: typeof me.id === "number" ? me.id : null,
      createdByName: me.name,
      invoiceId: d.invoiceId ?? null,
    });
    if (!out.ok) throw new UserError(out.message);
    if (!out.repeated) await logActivity(me, STOCK_ENTRY_LABEL[d.kind], `${entryLogText(date, out.names, d.note)}${d.invoiceId ? ` · fatura #${d.invoiceId}` : ""}`, { branchId });
    refresh();
    return { count: d.lines.length, repeated: out.repeated };
  });
}

const voidSchema = z.object({
  id: z.number().int().positive(),
  reason: z.string().trim().min(3, zMetin(stokHata, (m) => m.iptalinNedeniniYazin)).max(300),
});

/**
 * İptal (yönetici, nedenle): satır kalır, deftere girmez; işlem geçmişine düşer. Transfer satırı eşiyle birlikte iptal edilir
 * (iki şubenin defteri birlikte düzelir). Kaydın tarihi şubesinin mühürlü dönemindeyse (transferde iki şubeden birininkinde)
 * iptal edilmez (ST1-6 dilim 2a): mühürlü dönem donmuştur; hatalı kayıt o dönemin sayım farkına zaten yansıdı, yeni döneme
 * düzeltme girilmez. Denetim iptalle aynı işlemde, satırların şubelerinin defter kilidi (kimlik sırasıyla) alındıktan sonra
 */
export async function voidStockEntry(input: z.input<typeof voidSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/mal-girisi");
    const { id, reason } = voidSchema.parse(input);
    const db = getDb();
    const row = await db.transaction(async (tx) => {
      // Satırın (transferde eşinin de) şubesi ve günü değişmez: önce okunur, şubelerin kilidi alınır, sonra satır kilitlenir
      const [head] = await tx.select({ transferKey: s.stockEntries.transferKey }).from(s.stockEntries).where(eq(s.stockEntries.id, id));
      const pair = head?.transferKey
        ? await tx.select({ id: s.stockEntries.id, branchId: s.stockEntries.branchId, date: s.stockEntries.date }).from(s.stockEntries).where(eq(s.stockEntries.transferKey, head.transferKey))
        : await tx.select({ id: s.stockEntries.id, branchId: s.stockEntries.branchId, date: s.stockEntries.date }).from(s.stockEntries).where(eq(s.stockEntries.id, id));
      // Şubelerle sınırlı yönetici: transferin iki ucu da onun şubeleri olmalı
      for (const r of pair) kapsamKaydiKapisi(r.branchId, me);
      // Satırın (transferde iki ucun) şubesi para birimince açık olmalı (P3; kapı seçili kapsama yukarıda bakar)
      for (const b of new Set(pair.map((r) => r.branchId))) await paraAcikOlmali("/panel/sayim/mal-girisi", b);
      await lockLedgerBranches(
        tx,
        pair.map((r) => r.branchId),
      );
      const [cur] = await tx.select({ transferKey: s.stockEntries.transferKey }).from(s.stockEntries).where(eq(s.stockEntries.id, id)).for("update");
      const ids = cur?.transferKey ? (await tx.select({ id: s.stockEntries.id }).from(s.stockEntries).where(eq(s.stockEntries.transferKey, cur.transferKey))).map((r) => r.id) : [id];
      // Mühürlü döneme ait kayıt iptal edilmez (iptal edilen satır mühürlü rakamdan düşmezdi)
      const sealed = await sealedWriteCheck(
        tx,
        pair.map((r) => ({ branchId: r.branchId, date: r.date })),
        "iptal",
      );
      if (sealed) throw new UserError(sealed);
      const done = await tx
        .update(s.stockEntries)
        .set({ voidedAt: new Date(), voidedBy: me.name, voidReason: reason })
        .where(and(inArray(s.stockEntries.id, ids), isNull(s.stockEntries.voidedAt)))
        .returning({ id: s.stockEntries.id, kind: s.stockEntries.kind, date: s.stockEntries.date, branchId: s.stockEntries.branchId, ingredientId: s.stockEntries.ingredientId, enteredQty: s.stockEntries.enteredQty, enteredUnit: s.stockEntries.enteredUnit });
      await azHaberiEskit(tx, done.map((r) => r.branchId));
      return done.find((r) => r.id === id) ?? null;
    });
    if (!row) throw new UserError(dilli(stokHata, (m) => m.kayitBulunamadiYaDaZaten));
    const [ing] = await db.select({ name: s.ingredients.name }).from(s.ingredients).where(eq(s.ingredients.id, row.ingredientId));
    await logActivity(me, `${STOCK_ENTRY_LABEL[row.kind]} iptal edildi`, `${row.date}: ${ing?.name ?? `#${row.ingredientId}`} ${num(row.enteredQty)} ${row.enteredUnit} · ${reason}`, { branchId: row.branchId });
    refresh();
    return null;
  });
}

const zBranch = z.string().trim().min(1, zMetin(stokHata, (m) => m.subeSecin)).max(BRANCH_ID_MAX);

const transferSchema = z.object({
  /** Çıkan ve giren şube (etkin fiziksel şubeler; kasası olan) */
  fromBranchId: zBranch,
  toBranchId: zBranch,
  date: zDate,
  lines: z.array(stockEntryLineSchema).min(1, zMetin(stokHata, (m) => m.enAzBirSatirGirin)).max(STOCK_ENTRY_MAX_LINES, zMetin(stokHata, (m) => m.birKayittaEnCokSatir(STOCK_ENTRY_MAX_LINES))),
  note: zOptText(300),
  clientKey: zClientKey,
});

/**
 * Şubeler arası transfer (ST1-4c; tasarım §9.3; yalnız yönetici): malzeme çıkan şubeden FIFO ile düşer, giren şubeye aynı
 * maliyetle girer. Gün mal girişiyle aynı sınırda (son 62 gün, ileri gün yok); iki şubenin de açık döneminin başından önceye
 * yazılmaz. İşlem geçmişine iki şubenin adıyla
 */
export async function addStockTransfer(input: z.input<typeof transferSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/mal-girisi");
    const d = transferSchema.parse(input);
    if (transferIssue(d.fromBranchId, d.toBranchId, "tr")) throw new UserError(ikiDilde((dil) => transferIssue(d.fromBranchId, d.toBranchId, dil)!));
    for (const l of d.lines) {
      if (entryLineIssue("transfer", l, "tr")) throw new UserError(ikiDilde((dil) => entryLineIssue("transfer", l, dil)!));
    }
    const today = businessDate();
    if (entryDayIssue(d.date, today, "transfer", "tr")) throw new UserError(ikiDilde((dil) => entryDayIssue(d.date, today, "transfer", dil)!));
    if (d.clientKey?.startsWith("kasa:")) throw new UserError(dilli(stokHata, (m) => m.gecersizFormAnahtariSayfayiYenileyin));
    for (const b of [d.fromBranchId, d.toBranchId]) kapsamKaydiKapisi(b, me);
    const tills = tillBranches(await listBranches());
    const name = (id: string) => tills.find((b) => b.id === id)?.name;
    if (!name(d.fromBranchId) || !name(d.toBranchId)) throw new UserError(dilli(stokHata, (m) => m.subeBulunamadiKasasiOlanEtkin));
    // Transfer maliyeti taşır: iki ucun da para birimi ekranda gösterilebilmeli (P3; kapı seçili kapsama yukarıda bakar)
    await paraAcikOlmali("/panel/sayim/mal-girisi", d.fromBranchId);
    await paraAcikOlmali("/panel/sayim/mal-girisi", d.toBranchId);
    const out = await writeStockTransfer({
      fromBranchId: d.fromBranchId,
      toBranchId: d.toBranchId,
      date: d.date,
      lines: d.lines.map((l) => ({ ...l, amount: null })),
      note: d.note,
      clientKey: d.clientKey,
      createdBy: typeof me.id === "number" ? me.id : null,
      createdByName: me.name,
    });
    if (!out.ok) throw new UserError(out.message);
    if (!out.repeated) {
      const detail = `${name(d.fromBranchId)} → ${name(d.toBranchId)} · ${entryLogText(d.date, out.names, d.note)}`;
      await logActivity(me, STOCK_ENTRY_LABEL.transfer, detail, { branchId: d.fromBranchId });
      await logActivity(me, STOCK_ENTRY_LABEL.transfer, detail, { branchId: d.toBranchId });
    }
    refresh();
    return { count: d.lines.length, repeated: out.repeated };
  });
}
