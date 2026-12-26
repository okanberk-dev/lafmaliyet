import "server-only";

import { and, eq, isNull, notInArray, type SQL } from "drizzle-orm";
import { PgTransaction, type PgColumn } from "drizzle-orm/pg-core";

import { yabanciSatirMetni } from "@/lib/ad-esleme";
import { posDaySchema } from "@/lib/asilpos/day";
import { anaParaSubesi, sortBranches } from "@/lib/branches";
import { posMatchKey } from "@/lib/calc/pos-paste";
import { ikiDilde } from "@/lib/dil/hata";
import { KAPSAM_METINLERI } from "@/lib/yonetici-kapsami";
import { schema as s, type DB } from "@/server/db";
import { satirGorunur } from "@/server/kapsam-kosulu";
import { UserError } from "@/server/user-error";

/**
 * Ad eşlemesinin şube ayrımı, sunucu yarısı (P7; kural src/lib/ad-esleme.ts; docs/SUBE.md › Ad eşlemesi ve yabancı şube).
 * Kütük çağıranın işleminin içinden okunur (eşleştirmeyle aynı anda yazılan şube yok sayılmasın) ve işlem başına bir kez:
 * aynı işlemde satır satır çağrılsa da (toplu "Önerileri uygula", her eşleştirmenin ardından ad hafızasının yeniden
 * bağlaması) ilk okuma kullanılır. Yabancı para birimli şube yokken (bugün) `yabanciHaric` koşul eklemez: Tuzla ve
 * Marina'nın sorguları P7'den önceki gibidir, fark yazan işlem başına bu tek kütük okumasıdır.
 */

/** Okuyucu: veritabanı ya da işlem (yalnız select) */
type Reader = Pick<DB, "select">;

export interface YabanciSube {
  id: string;
  name: string;
  currency: string | null;
}

/** İşlem başına okunan kütük (işlem bitince işlem nesnesiyle düşer) */
const islemBellegi = new WeakMap<object, Promise<YabanciSube[]>>();

async function oku(db: Reader): Promise<YabanciSube[]> {
  const rows = await db.select({ id: s.branches.id, name: s.branches.name, currency: s.branches.currency, sortOrder: s.branches.sortOrder }).from(s.branches);
  return sortBranches(rows.filter((b) => !anaParaSubesi(b))).map((b) => ({ id: b.id, name: b.name, currency: b.currency }));
}

/**
 * Para birimi ana para birimi olmayan şubeler (pasifler dahil, kütüğün sırasıyla); bugün boş. İşlemin içinden çağrılınca
 * işlem başına bir kez okunur; işlem dışında (veritabanının kendisiyle) her çağrıda
 */
export async function yabanciSubeler(db: Reader): Promise<YabanciSube[]> {
  if (!(db instanceof PgTransaction)) return oku(db);
  let kutuk = islemBellegi.get(db);
  if (!kutuk) {
    kutuk = oku(db);
    islemBellegi.set(db, kutuk);
  }
  return kutuk;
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
  if (!b) return;
  const gorunur = satirGorunur(b.id);
  throw new UserError(ikiDilde((dil) => (gorunur ? yabanciSatirMetni(b, dil) : KAPSAM_METINLERI[dil].KAYIT)));
}

const ikramSemasi = posDaySchema.shape.ikram;
const iptalSemasi = posDaySchema.shape.iptal;

/**
 * Ad (posMatchKey) yalnız yabancı para birimli şubede mi geçiyor (Ayarlar › AsilPOS'un ay vermeden eşleştirmesi): ürünsüz
 * gün sonu satırları ile gün sonlarının ikram ve iptal satırları birlikte. Yabancı şubede geçip ana para birimindeki hiçbir
 * şubede geçmiyorsa o yabancı şube (ilk); Türkiye'de de geçiyorsa ya da hiç geçmiyorsa (hafıza işletme genelidir) null.
 * Yabancı şube yoksa hiçbir şey okunmaz
 */
export async function yalnizYabancidaGecen(db: Reader, yabanci: readonly YabanciSube[], posName: string): Promise<YabanciSube | null> {
  if (!yabanci.length) return null;
  const key = posMatchKey(posName);
  const d = s.posDailySales;
  const r = s.posDayReports;
  const [acik, gunler] = await Promise.all([
    db.select({ posName: d.posName, branchId: d.branchId }).from(d).where(and(isNull(d.productId), eq(d.isService, false))),
    db.select({ branchId: r.branchId, ikram: r.ikram, iptal: r.iptal }).from(r),
  ]);
  const subeler = new Set<string>();
  for (const x of acik) if (posMatchKey(x.posName) === key) subeler.add(x.branchId);
  for (const g of gunler) {
    if (subeler.has(g.branchId)) continue;
    const ikram = ikramSemasi.safeParse(g.ikram);
    const iptal = g.iptal ? iptalSemasi.safeParse(g.iptal) : null;
    const adlar = [...(ikram.success ? ikram.data : []), ...(iptal?.success && iptal.data ? iptal.data : [])];
    if (adlar.some((l) => posMatchKey(l.posName) === key)) subeler.add(g.branchId);
  }
  const ilk = yabanciOlan(yabanci, subeler);
  if (!ilk) return null;
  return [...subeler].every((id) => yabanciOlan(yabanci, [id])) ? ilk : null;
}
