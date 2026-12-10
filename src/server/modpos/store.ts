import "server-only";

import { and, asc, eq, getTableColumns, gte, lte } from "drizzle-orm";

import type { KasaFoyu } from "@/lib/modpos/foy";
import type { ModposSheetPrevious } from "@/lib/modpos/z";
import { andWhere, currentParaBranchWhere, currentTillBranch } from "@/server/branch-scope";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Panelde seçili şubenin koşulu (docs/SUBE.md). Föyün anahtarı (gün, şube): süzmeden okuyan sorgu başka şubenin
 * föyünü döndürebilir. "Tümü" seçiliyken ana para birimindeki şubeler (P4; yabancı şube yokken koşul yok); arka plan işinde de (istek yok) "Tümü"ye düşer. Şube verilirse
 * yalnız o şube (seçiciden bağımsız). Listeler her föyü şubesiyle döndürür: "Tümü"de okuyan rapor ile föyü
 * (şube, gün) ile eşler, günle değil (src/server/data/modpos-day.ts).
 */
const subeKosulu = (branchId?: string) => (branchId !== undefined ? eq(s.modposCashSheets.branchId, branchId) : currentParaBranchWhere(s.modposCashSheets.branchId));

/**
 * Tek günün föyü hep tek şubenindir: verilen şube, yoksa seçili şube; "Tümü"de yazılan şube (Tuzla; kasa formu da
 * oraya yazar). Koşulsuz okusaydı iki şubenin aynı günü varken rastgele birinin föyü dönerdi.
 */
async function gunSubesi(branchId?: string): Promise<string> {
  return branchId ?? (await currentTillBranch());
}

/**
 * Saklanan ModPOS kasa föylerinin okunması (geçmiş; docs/arsiv/MODPOS-API.md › Saklama). Bir kasa günü tek satırdır
 * (modpos_cash_sheets). ModPOS'la canlı bağlantı 29 Kasım 2026'da kaldırıldı (docs/planlar/modpos-kaldirma.md): föy
 * artık çekilmez ve yazılmaz; burada yalnız okuyucular var (Kasa ekranının eski günleri, ay rakamına yedek, kasanın
 * ModPOS dönemi).
 */

export interface ModposSheet {
  day: string;
  /** Föyün şubesi (docs/SUBE.md): rapor ve föy (şube, gün) ile eşlenir */
  branchId: string;
  foy: KasaFoyu;
  /** ModPOS'un gönderdiği ham XML: yalnız loadModposSheet(…, { raw: true }) okur; yoksa (eski föy) null */
  raw?: string | null;
  state: "KAPALI" | "ACIK" | "BOS";
  final: boolean;
  revision: number;
  previous: ModposSheetPrevious | null;
  generatedAt: string | null;
  fetchedAt: string;
  changedAt: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Saklanan föyün en az biçimi (eski ya da bozuk satır okunmaz) */
function isSheet(v: unknown): v is KasaFoyu {
  const o = v as KasaFoyu | null;
  return !!o && typeof o === "object" && typeof o.kasaGunu === "string" && Array.isArray(o.kasalar) && Array.isArray(o.foysuzGunler);
}

type Row = Omit<typeof s.modposCashSheets.$inferSelect, "raw"> & { raw?: string | null };

/** Ham XML dışındaki sütunlar: listeler ve planlayıcı ham föyü taşımaz */
const SHEET_COLS = (() => {
  const { raw, ...cols } = getTableColumns(s.modposCashSheets);
  void raw;
  return cols;
})();

function toSheet(r: Row): ModposSheet | null {
  if (!isSheet(r.sheet)) return null;
  return {
    ...(r.raw !== undefined ? { raw: r.raw } : {}),
    day: r.day,
    branchId: r.branchId,
    foy: r.sheet,
    state: r.state,
    final: r.final,
    revision: r.revision,
    previous: r.previous ?? null,
    generatedAt: iso(r.generatedAt),
    fetchedAt: r.fetchedAt.toISOString(),
    changedAt: r.changedAt.toISOString(),
  };
}

/** Okuyucu: veritabanı ya da işlem (yalnız select) */
type Reader = Pick<DB, "select">;

/** Bir günün tek şubedeki föyü (gunSubesi); `raw: true` ham XML'i de okur (yalnız günün görünümü) */
export async function loadModposSheet(day: string, db: Reader = getDb(), o: { raw?: boolean; branchId?: string } = {}): Promise<ModposSheet | null> {
  const gun = and(eq(s.modposCashSheets.day, day), eq(s.modposCashSheets.branchId, await gunSubesi(o.branchId)));
  const [r] = o.raw ? await db.select().from(s.modposCashSheets).where(gun).limit(1) : await db.select(SHEET_COLS).from(s.modposCashSheets).where(gun).limit(1);
  return r ? toSheet(r) : null;
}

/** [from, to] içindeki föyler, eskiden yeniye (şube verilmezse seçili şube; "Tümü"de her şubeninki, şubesiyle) */
export async function loadModposSheets(from: string, to: string, db: Reader = getDb(), o: { branchId?: string } = {}): Promise<ModposSheet[]> {
  const rows = await db
    .select(SHEET_COLS)
    .from(s.modposCashSheets)
    .where(andWhere(and(gte(s.modposCashSheets.day, from), lte(s.modposCashSheets.day, to)), await subeKosulu(o.branchId)))
    .orderBy(asc(s.modposCashSheets.day), asc(s.modposCashSheets.branchId));
  return rows.flatMap((r) => toSheet(r) ?? []);
}
