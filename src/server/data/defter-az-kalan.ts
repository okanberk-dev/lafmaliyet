import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { HABER_ADI, haberAnahtari, type AzKalanHaberi } from "@/lib/az-kalan-haberi";
import type { BranchRow } from "@/lib/branches";
import { STOCK_LEDGER_PATH } from "@/lib/stok-defteri/turler";
import { azHaberDurumlari, azHaberiIsle } from "@/server/az-kalan-durumu";
import { listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { ekranAcikSubeler } from "@/server/ekran-tipi";

import { loadLedgerView } from "./stok-defteri";

/**
 * Kafenin azalan malzeme haberi (docs/STOK-DEFTERI.md › Zil ve sabah e-postası): sürekli stoğu açık şubenin defterindeki
 * uyarılar, Eldeki stok ve Bugün'ün kartıyla aynı listeden (`loadLedgerView().alerts`; kural src/lib/stok-defteri/uyari.ts).
 * Eldeki stok ekranı kapalı şubeye (mağaza, yurt dışı) sorgu gitmez; açık defteri olmayan şubede yalnız o tek satırlık soru
 * sorulur. Zil ve e-posta yalnız yöneticinindir.
 */

async function acikDefterler<T extends Pick<BranchRow, "id">>(db: DB, subeler: readonly T[]): Promise<T[]> {
  if (!subeler.length) return [];
  const p = s.stockLedgerPeriods;
  // para-kapsamı: kimlikler Eldeki stok ekranı açık şubelerden (yalnız ana para birimindeki kasalar); para okunmaz
  const rows = await db.select({ branchId: p.branchId }).from(p).where(and(eq(p.status, "acik"), inArray(p.branchId, subeler.map((b) => b.id))));
  const acik = new Set(rows.map((r) => r.branchId));
  return subeler.filter((b) => acik.has(b.id));
}

/** Şubelerin haberleri, verilen sırayla; uyarısı olmayan şube listede yok. Şubeleri çağıran kişinin kapsamıyla süzer */
export async function defterAzKalanlari(subeler: readonly BranchRow[], db: DB = getDb(), now = new Date()): Promise<AzKalanHaberi[]> {
  const acik = await acikDefterler(db, ekranAcikSubeler(STOCK_LEDGER_PATH, subeler));
  const okunan = (await Promise.all(acik.map(async (sube) => ({ sube, view: await loadLedgerView(sube.id, now) })))).filter((x) => x.view.alerts.length);
  if (!okunan.length) return [];
  const durumlar = await azHaberDurumlari(db, okunan.map((x) => x.sube.id));
  return okunan.map(({ sube, view }) => ({
    tur: "defter" as const,
    subeId: sube.id,
    subeAdi: sube.name,
    ulke: sube.country ?? null,
    sayi: view.alerts.length,
    adlar: view.alerts.slice(0, HABER_ADI).map((a) => a.name),
    yas: view.outflows?.lastDay ?? null,
    anahtar: haberAnahtari(durumlar.get(sube.id)!, view.alerts.map((a) => a.ingredientId)),
  }));
}

/**
 * Sabah işi: açık defterlerin söylenmiş az kalanlarını bugünküyle ilerletir (satış deftere gün sonuyla, günde bir girer).
 * Şubeler sırayla; birinin hatası öbürünü durdurmaz
 */
export async function defterAzHaberiIsle(db: DB = getDb(), now = new Date()): Promise<void> {
  const subeler = (await listBranches(db)).filter((b) => !b.deletedAt);
  for (const sube of await acikDefterler(db, ekranAcikSubeler(STOCK_LEDGER_PATH, subeler))) {
    try {
      const { alerts } = await loadLedgerView(sube.id, now);
      await azHaberiIsle(db, sube.id, [alerts.map((a) => a.ingredientId)]);
    } catch (e) {
      console.error(`Azalan malzeme haberi ilerletilemedi: ${sube.id}`, e);
    }
  }
}
