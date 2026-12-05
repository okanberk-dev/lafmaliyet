import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, gte, inArray, sql } from "drizzle-orm";

import { STOCK_LEDGER_GROUP } from "@/lib/branch-settings/groups";
import { businessDate } from "@/lib/cash-report";
import { GOODS_CATEGORIES } from "@/lib/constants";
import { addDays } from "@/lib/reminders";
import { dateTR, num } from "@/lib/format";
import { baseQtyOf, entryUnits, type EntryFormKind } from "@/lib/stok-defteri/mal-girisi";
import { resolveBranchSetting } from "@/server/branch-settings";
import { getDb, schema as s, type DB } from "@/server/db";
import { lockLedgerBranches, sealedWriteCheck } from "@/server/stok-defteri-muhurlu";

/**
 * Elle stok hareketinin yazım çekirdeği (ST1-4; docs/STOK-DEFTERI.md § Mal girişi): panelin eylemi
 * (src/server/actions/stok-girisi.ts) ve kasanın imzalı ucu (src/server/asilpos/stok-girisi.ts) aynı denetimlerle yazar.
 * Yetki, rol ve gün kuralı çağıranın işidir; burada: açık dönemin başından önceye yazmama, mühürlü döneme yazmama (ST1-6
 * dilim 2a), malzemenin varlığı, birim ve çarpanın malzemeden doğrulanması, satır başına tekrar anahtarı (`client_key` =
 * anahtar + ":" + sıra; aynı anda gelen iki istekte ikincisi yazılmaz). Gelir-gider ve sayım tablolarına yazmaz.
 *
 * Dönem denetimleri (mühürlü dönem, açık dönemin başı) önce bir kez (yanıtın sırası bugünkü gibi: gün, malzeme, birim,
 * fatura), sonra yazımla AYNI işlemde şubenin defter kilidinin içinde yeniden yapılır: mühür aynı kilidi alır, kilitten sonra
 * gelen yazım dönemi mühürlü bulur ve reddedilir (src/server/stok-defteri-muhurlu.ts). Tekrar her denetimden önce yanıtlanır:
 * mühürden önce kabul edilmiş kaydın yeniden gönderimi yine "tekrar" alır.
 */

export interface EntryLineIn {
  ingredientId: number;
  qty: number;
  unit: string;
  factor: number;
  amount?: number | null;
}

/**
 * Bu anahtarla kayıt yazılmış mı (ilk satırın anahtarı). Tekrar, doğrulamalardan ÖNCE yanıtlanır: yolda kalan isteğin
 * yeniden denemesi gün değiştikten, birim değiştikten ya da yeni dönem açıldıktan sonra gelse de "tekrar" alır, 400 değil
 * (yoksa çağıran reddedildi sanıp yeniden girer ve mal iki kez sayılır)
 */
export async function stockEntryRepeated(db: DB, clientKey: string | null): Promise<boolean> {
  if (!clientKey) return false;
  const [hit] = await db.select({ id: s.stockEntries.id }).from(s.stockEntries).where(eq(s.stockEntries.clientKey, `${clientKey}:0`)).limit(1);
  return !!hit;
}

/** Aynı anahtarla farklı satır sayısında eşzamanlı istek: yarım yazım geri alınır */
class PartialRepeat extends Error {}

export type WriteEntriesResult =
  | { ok: true; count: number; repeated: boolean; names: string[] }
  | { ok: false; field: "gun" | "donem" | "malzeme" | "birim" | "fatura" | "sube"; message: string };

type Ing = { id: number; name: string; unit: string; countUnit: string | null; active: boolean };

/**
 * Şubelerin dönem denetimi, sırayla: önce mühürlü dönem (`donem`: o döneme yazılmaz; o dönemin sayımı o günkü hareketi zaten
 * içerir, yeniden girilmez), sonra açık dönemin başı (`gun`). İhlal ya da null; dönemi açık, durdurulmuş ya da hiç dönemi
 * olmayan şubede yalnız ikincisi (bugünkü gibi). `transfer`: şubeler [çıkan, giren] (yalnız ret iletisinin metni için)
 */
async function periodsIssue(
  db: Pick<DB, "select">,
  date: string,
  branches: readonly { id: string; label?: string }[],
  opts: { transfer?: boolean } = {},
): Promise<{ field: "gun" | "donem"; message: string } | null> {
  const sealed = await sealedWriteCheck(
    db,
    branches.map((b) => ({ branchId: b.id, date })),
    "yazim",
    opts,
  );
  if (sealed) return { field: "donem", message: sealed };
  for (const b of branches) {
    const early = await periodIssue(db, b.id, date, b.label);
    if (early) return { field: "gun", message: early };
  }
  return null;
}

/** Şubenin açık stok döneminin başından önceye yazılmaz; ihlal iletisi ya da null */
async function periodIssue(db: Pick<DB, "select">, branchId: string, date: string, label?: string): Promise<string | null> {
  const [open] = await db
    .select({ startsOn: s.stockLedgerPeriods.startsOn })
    .from(s.stockLedgerPeriods)
    .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "acik")))
    .limit(1);
  return open && date < open.startsOn ? `${label ? `${label}: s` : "S"}ürekli stok ${dateTR(open.startsOn)} gününden açık; daha önceye yazılmaz` : null;
}

/** Satırların malzemesi, etkinliği, birimi ve çarpanı (sunucuda malzemeden); sorun yoksa malzemeler */
async function linesIssue(db: DB, lines: readonly EntryLineIn[]): Promise<{ ok: true; byId: Map<number, Ing> } | { ok: false; field: "malzeme" | "birim"; message: string }> {
  const ids = [...new Set(lines.map((l) => l.ingredientId))];
  const known = await db
    .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit, active: s.ingredients.active })
    .from(s.ingredients)
    .where(inArray(s.ingredients.id, ids));
  const byId = new Map(known.map((k) => [k.id, k]));
  if (ids.some((id) => !byId.has(id))) return { ok: false, field: "malzeme", message: "Malzeme bulunamadı; sayfayı yenileyin" };
  const passive = known.find((k) => !k.active);
  if (passive) return { ok: false, field: "malzeme", message: `${passive.name} kullanımdan kaldırılmış; sayfayı yenileyin` };
  // Birim ve çarpan sunucuda malzemeden: sayım birimi ya da malzemenin kendi birimi (çarpan 1)
  for (const l of lines) {
    const ing = byId.get(l.ingredientId)!;
    if (!entryUnits(ing).some((u) => u.unit === l.unit && Math.abs(u.factor - l.factor) < 1e-9)) return { ok: false, field: "birim", message: `${ing.name}: birim değişmiş; sayfayı yenileyin` };
  }
  return { ok: true, byId };
}

/**
 * Mal girişinin bağlanabileceği fatura (§8.4): şubenin elle girilmiş, mal alışı kategorisindeki, kalemi olmayan faturası.
 * Sorun yoksa null
 */
export async function linkableInvoiceIssue(db: DB, branchId: string, invoiceId: number): Promise<string | null> {
  const inv = s.invoices;
  const [row] = await db
    .select({
      id: inv.id,
      branchId: inv.branchId,
      source: inv.source,
      category: inv.category,
      lines: sql<number>`(select count(*) from ${s.parasutBillLines} where ${s.parasutBillLines.invoiceId} = ${inv.id})`.mapWith(Number),
    })
    .from(inv)
    .where(eq(inv.id, invoiceId))
    .limit(1);
  if (!row) return "Fatura bulunamadı; sayfayı yenileyin";
  if (row.branchId !== branchId) return "Fatura bu şubenin değil";
  if (row.source !== "manual" || !GOODS_CATEGORIES.includes(row.category)) return "Yalnız elle girilmiş mal alışı faturasına bağlanır";
  if (row.lines > 0) return "Bu faturanın kalemleri zaten geldi: stoğa kalemleriyle girer, mal girişi gerekmez";
  return null;
}

export async function writeStockEntries(a: {
  branchId: string;
  date: string;
  kind: EntryFormKind;
  lines: readonly EntryLineIn[];
  supplier: string | null;
  note: string | null;
  clientKey: string | null;
  source: "panel" | "kasa" | "uzaktan" | "asistan";
  createdBy: number | null;
  createdByName: string;
  /** Elle girilmiş (kalemsiz) faturaya bağlama (yalnız mal girişi; §8.4) */
  invoiceId?: number | null;
  db?: DB;
}): Promise<WriteEntriesResult> {
  const db = a.db ?? getDb();
  if (await stockEntryRepeated(db, a.clientKey)) return { ok: true, count: a.lines.length, repeated: true, names: [] };
  // Mühürlü döneme ve açık stok döneminin başından önceye yazılmaz (kayıt hiçbir döneme girmez, sayılmış ya da mühürlenmiş
  // dönemi sessizce değiştirirdi); yazımın işleminde kilidin içinde yeniden bakılır
  const early = await periodsIssue(db, a.date, [{ id: a.branchId }]);
  if (early) return { ok: false, ...early };
  const checked = await linesIssue(db, a.lines);
  if (!checked.ok) return checked;
  const { byId } = checked;
  const invoiceId = a.kind === "giris" ? (a.invoiceId ?? null) : null;
  if (invoiceId !== null) {
    const issue = await linkableInvoiceIssue(db, a.branchId, invoiceId);
    if (issue) return { ok: false, field: "fatura", message: issue };
  }
  const keyOf = (i: number) => (a.clientKey ? `${a.clientKey}:${i}` : null);
  const out = await db
    .transaction(async (tx): Promise<{ repeated: boolean } | { issue: { field: "gun" | "donem"; message: string } }> => {
    // Şubenin defter kilidi: mühürle aynı anda yazılmaz (mühür aynı kilidi alır)
    await lockLedgerBranches(tx, [a.branchId]);
    // Aynı formun ikinci basışı ya da yolda kalan isteğin tekrarı: ilk satırın anahtarı varsa yeni kayıt açılmaz; aynı
    // anda gelen iki istekte ikincinin satırları benzersiz anahtara çarpar ve yazılmaz (onConflictDoNothing)
    if (a.clientKey) {
      const [hit] = await tx.select({ id: s.stockEntries.id }).from(s.stockEntries).where(eq(s.stockEntries.clientKey, keyOf(0)!)).limit(1);
      if (hit) return { repeated: true };
    }
    // Kilidin içinde yeniden: bu arada şube mühürlendiyse (ya da yeni dönem açıldıysa) yazılmaz
    const late = await periodsIssue(tx, a.date, [{ id: a.branchId }]);
    if (late) return { issue: late };
    const rows = await tx
      .insert(s.stockEntries)
      .values(
        a.lines.map((l, i) => ({
          branchId: a.branchId,
          date: a.date,
          kind: a.kind,
          ingredientId: l.ingredientId,
          qty: baseQtyOf(l),
          enteredQty: l.qty,
          enteredUnit: l.unit,
          factor: l.factor,
          amount: l.amount ?? null,
          supplier: a.supplier,
          note: a.note,
          source: a.source,
          clientKey: keyOf(i),
          createdBy: a.createdBy,
          createdByName: a.createdByName,
          invoiceId,
        })),
      )
      .onConflictDoNothing({ target: s.stockEntries.clientKey })
      .returning({ id: s.stockEntries.id });
    // Aynı anahtarla, farklı satır sayısıyla eşzamanlı ikinci istek: satırların bir kısmı çarpıştıysa yarım kayıt bırakılmaz
    if (rows.length > 0 && rows.length < a.lines.length) throw new PartialRepeat();
    return { repeated: rows.length === 0 };
  })
    .catch((e: unknown) => {
      if (e instanceof PartialRepeat) return { repeated: true };
      throw e;
    });
  if ("issue" in out) return { ok: false, ...out.issue };
  const names = a.lines.map((l) => `${byId.get(l.ingredientId)!.name} ${num(l.qty)} ${l.unit}`);
  return { ok: true, count: a.lines.length, repeated: out.repeated, names };
}

/** İşlem geçmişinin satırı: "8 Aralık: Süt 2 LT, Kahve 1 KG ve 3 kalem daha · not" */
export function entryLogText(date: string, names: readonly string[], note: string | null): string {
  return `${date}: ${names.slice(0, 6).join(", ")}${names.length > 6 ? ` ve ${names.length - 6} kalem daha` : ""}${note ? ` · ${note}` : ""}`;
}

/**
 * Şubeler arası transfer (ST1-4c; tasarım §9.3): her satır için çift kayıt, çıkan şubede eksi, giren şubede artı, çiftin
 * ortak `transfer_key`'i (transferin kimliği + satır sırası). Tutar yok: giren şubeye çıkan şubenin FIFO maliyetiyle girer (okuyucu). İki şubenin de açık döneminin
 * başından önceye ve iki şubeden birinin mühürlü dönemine yazılmaz (ST1-6 dilim 2a); yazım iki şubenin defter kilidini kimlik
 * sırasıyla alır ve denetimi kilidin içinde yeniden yapar. Tekrar anahtarı mal girişindeki gibi (`anahtar:0` ilk satırın
 * çıkışı). Yetki çağıranın işidir (yalnız yönetici).
 */
export async function writeStockTransfer(a: {
  fromBranchId: string;
  toBranchId: string;
  date: string;
  lines: readonly EntryLineIn[];
  note: string | null;
  clientKey: string | null;
  createdBy: number | null;
  createdByName: string;
  db?: DB;
}): Promise<WriteEntriesResult> {
  const db = a.db ?? getDb();
  if (a.fromBranchId === a.toBranchId) return { ok: false, field: "sube", message: "Çıkan ve giren şube aynı olamaz" };
  if (await stockEntryRepeated(db, a.clientKey)) return { ok: true, count: a.lines.length, repeated: true, names: [] };
  const branchNames = new Map((await db.select({ id: s.branches.id, name: s.branches.name }).from(s.branches).where(inArray(s.branches.id, [a.fromBranchId, a.toBranchId]))).map((b) => [b.id, b.name]));
  const sides = [a.fromBranchId, a.toBranchId].map((id) => ({ id, label: branchNames.get(id) ?? id }));
  const early = await periodsIssue(db, a.date, sides, { transfer: true });
  if (early) return { ok: false, ...early };
  const checked = await linesIssue(db, a.lines);
  if (!checked.ok) return checked;
  const { byId } = checked;
  const keyOf = (i: number) => (a.clientKey ? `${a.clientKey}:${i}` : null);
  const out = await db
    .transaction(async (tx): Promise<{ repeated: boolean } | { issue: { field: "gun" | "donem"; message: string } }> => {
      // İki şubenin defter kilidi, kimlik sırasıyla (ters yöndeki transferle ve karşı şubeleri de aynı sırayla kilitleyen mühürle
      // kilitlenmez)
      await lockLedgerBranches(tx, [a.fromBranchId, a.toBranchId]);
      if (a.clientKey) {
        const [hit] = await tx.select({ id: s.stockEntries.id }).from(s.stockEntries).where(eq(s.stockEntries.clientKey, keyOf(0)!)).limit(1);
        if (hit) return { repeated: true };
      }
      const late = await periodsIssue(tx, a.date, sides, { transfer: true });
      if (late) return { issue: late };
      // Satır başına bir anahtar: çıkış ve girişi birebir eşler (aynı malzeme iki satırda olsa da), iptal ikisini kapatır
      const transferId = randomUUID();
      const base = { date: a.date, kind: "transfer" as const, note: a.note, source: "panel" as const, createdBy: a.createdBy, createdByName: a.createdByName };
      const rows = await tx
        .insert(s.stockEntries)
        .values(
          a.lines.flatMap((l, i) => {
            const qty = baseQtyOf(l);
            const line = { ...base, transferKey: `${transferId}:${i}`, ingredientId: l.ingredientId, enteredQty: l.qty, enteredUnit: l.unit, factor: l.factor, amount: null };
            return [
              { ...line, branchId: a.fromBranchId, qty: -qty, clientKey: keyOf(2 * i) },
              { ...line, branchId: a.toBranchId, qty, clientKey: keyOf(2 * i + 1) },
            ];
          }),
        )
        .onConflictDoNothing({ target: s.stockEntries.clientKey })
        .returning({ id: s.stockEntries.id });
      if (rows.length > 0 && rows.length < a.lines.length * 2) throw new PartialRepeat();
      return { repeated: rows.length === 0 };
    })
    .catch((e: unknown) => {
      if (e instanceof PartialRepeat) return { repeated: true };
      throw e;
    });
  if ("issue" in out) return { ok: false, ...out.issue };
  const names = a.lines.map((l) => `${byId.get(l.ingredientId)!.name} ${num(l.qty)} ${l.unit}`);
  return { ok: true, count: a.lines.length, repeated: out.repeated, names };
}

/**
 * Mal girişi formunun (panel ve kasa) "faturalı mal burada yeniden girilmez" uyarısı gösterilsin mi: şubenin stok kipi
 * seçildiyse ondan (faturalı: evet, faturasız: hayır; ST1-4c, §9.1), seçilmediyse şubeye son 62 günde fatura geldiyse
 */
export async function entryInvoiceWarning(db: DB, branchId: string, now: Date = new Date()): Promise<boolean> {
  const { value } = await resolveBranchSetting(STOCK_LEDGER_GROUP, branchId, db);
  if (value.kip) return value.kip === "faturali";
  const [inv] = await db
    .select({ id: s.invoices.id })
    .from(s.invoices)
    .where(and(eq(s.invoices.branchId, branchId), gte(s.invoices.date, addDays(businessDate(now), -62))))
    .limit(1);
  return !!inv;
}
