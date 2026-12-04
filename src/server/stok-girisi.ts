import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { dateTR, num } from "@/lib/format";
import { baseQtyOf, entryUnits, type StockEntryKind } from "@/lib/stok-defteri/mal-girisi";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Elle stok hareketinin yazım çekirdeği (ST1-4; docs/STOK-DEFTERI.md § Mal girişi): panelin eylemi
 * (src/server/actions/stok-girisi.ts) ve kasanın imzalı ucu (src/server/asilpos/stok-girisi.ts) aynı denetimlerle yazar.
 * Yetki, rol ve gün kuralı çağıranın işidir; burada: açık dönemin başından önceye yazmama, malzemenin varlığı, birim ve
 * çarpanın malzemeden doğrulanması, satır başına tekrar anahtarı (`client_key` = anahtar + ":" + sıra; aynı anda gelen iki
 * istekte ikincisi yazılmaz). Gelir-gider ve sayım tablolarına yazmaz.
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
  | { ok: false; field: "gun" | "malzeme" | "birim"; message: string };

export async function writeStockEntries(a: {
  branchId: string;
  date: string;
  kind: StockEntryKind;
  lines: readonly EntryLineIn[];
  supplier: string | null;
  note: string | null;
  clientKey: string | null;
  source: "panel" | "kasa" | "uzaktan" | "asistan";
  createdBy: number | null;
  createdByName: string;
  db?: DB;
}): Promise<WriteEntriesResult> {
  const db = a.db ?? getDb();
  if (await stockEntryRepeated(db, a.clientKey)) return { ok: true, count: a.lines.length, repeated: true, names: [] };
  // Açık stok dönemi varsa başından önceye yazılmaz (kayıt defterde görünmez, sayılmış dönemi sessizce değiştirirdi)
  const [open] = await db
    .select({ startsOn: s.stockLedgerPeriods.startsOn })
    .from(s.stockLedgerPeriods)
    .where(and(eq(s.stockLedgerPeriods.branchId, a.branchId), eq(s.stockLedgerPeriods.status, "acik")))
    .limit(1);
  if (open && a.date < open.startsOn) return { ok: false, field: "gun", message: `Sürekli stok ${dateTR(open.startsOn)} gününden açık; daha önceye yazılmaz` };
  const ids = [...new Set(a.lines.map((l) => l.ingredientId))];
  const known = await db
    .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit, active: s.ingredients.active })
    .from(s.ingredients)
    .where(inArray(s.ingredients.id, ids));
  const byId = new Map(known.map((k) => [k.id, k]));
  if (ids.some((id) => !byId.has(id))) return { ok: false, field: "malzeme", message: "Malzeme bulunamadı; sayfayı yenileyin" };
  const passive = known.find((k) => !k.active);
  if (passive) return { ok: false, field: "malzeme", message: `${passive.name} kullanımdan kaldırılmış; sayfayı yenileyin` };
  // Birim ve çarpan sunucuda malzemeden: sayım birimi ya da malzemenin kendi birimi (çarpan 1)
  for (const l of a.lines) {
    const ing = byId.get(l.ingredientId)!;
    if (!entryUnits(ing).some((u) => u.unit === l.unit && Math.abs(u.factor - l.factor) < 1e-9)) return { ok: false, field: "birim", message: `${ing.name}: birim değişmiş; sayfayı yenileyin` };
  }
  const keyOf = (i: number) => (a.clientKey ? `${a.clientKey}:${i}` : null);
  const out = await db
    .transaction(async (tx) => {
    // Aynı formun ikinci basışı ya da yolda kalan isteğin tekrarı: ilk satırın anahtarı varsa yeni kayıt açılmaz; aynı
    // anda gelen iki istekte ikincinin satırları benzersiz anahtara çarpar ve yazılmaz (onConflictDoNothing)
    if (a.clientKey) {
      const [hit] = await tx.select({ id: s.stockEntries.id }).from(s.stockEntries).where(eq(s.stockEntries.clientKey, keyOf(0)!)).limit(1);
      if (hit) return { repeated: true };
    }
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
  const names = a.lines.map((l) => `${byId.get(l.ingredientId)!.name} ${num(l.qty)} ${l.unit}`);
  return { ok: true, count: a.lines.length, repeated: out.repeated, names };
}

/** İşlem geçmişinin satırı: "8 Aralık: Süt 2 LT, Kahve 1 KG ve 3 kalem daha · not" */
export function entryLogText(date: string, names: readonly string[], note: string | null): string {
  return `${date}: ${names.slice(0, 6).join(", ")}${names.length > 6 ? ` ve ${names.length - 6} kalem daha` : ""}${note ? ` · ${note}` : ""}`;
}
