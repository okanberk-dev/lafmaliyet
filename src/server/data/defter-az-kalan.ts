import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { azKalanKey, HABER_ADI, haberDurumuOku, haberIlerlet, haberNumaralari, haberTaze, type AzHaberDurumu, type AzKalanHaberi } from "@/lib/az-kalan-haberi";
import type { BranchRow } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { STOCK_LEDGER_PATH } from "@/lib/stok-defteri/turler";
import { azalmaIzi } from "@/lib/stok-defteri/uyari";
import { azHaberiIlerlet } from "@/server/az-kalan-durumu";
import { getDb, schema as s, type DB } from "@/server/db";
import { ekranAcikSubeler } from "@/server/ekran-tipi";

import { loadLedgerView } from "./stok-defteri";

/**
 * Kafenin azalan malzeme haberi (docs/STOK-DEFTERI.md › Zil ve sabah e-postası): sürekli stoğu açık şubenin defterindeki
 * uyarılar, Eldeki stok ve Bugün'ün kartıyla aynı listeden (`loadLedgerView().alerts`; kural src/lib/stok-defteri/uyari.ts).
 * Eldeki stok ekranı kapalı şubeye (mağaza, yurt dışı) sorgu gitmez; açık defteri olmayan şubede yalnız o tek satırlık soru
 * sorulur. Zil ve e-posta yalnız yöneticinindir.
 *
 * Defteri yürümek pahalıdır (dönemin bütün hareketleri); söylenen haber kayıtta saklanır ve en çok 10 dakika oradan okunur
 * (`haberTaze`). Stoğu yazan eylemler onu hemen düşürür (`azHaberiEskit`); gün sonu, reçete ve sayım en çok 10 dakika geç görünür.
 * Aynı anda okuyan zillerden yazmayı kaybeden defteri ikinci kez yürümez, yazılanı söyler.
 */

export interface DefterHaberSecenegi {
  /** false: kayda yazılmaz (e-postanın önizlemesi) */
  yaz?: boolean;
  /** true: saklanan haber kullanılmaz, defter baştan okunur (giden e-posta) */
  bastan?: boolean;
}

/** Açık defterli şubeler, haber kaydıyla */
async function acikDefterler(db: DB, subeler: readonly BranchRow[]): Promise<{ sube: BranchRow; ham: unknown }[]> {
  if (!subeler.length) return [];
  const p = s.stockLedgerPeriods;
  const k = s.integrationState;
  // para-kapsamı: kimlikler Eldeki stok ekranı açık şubelerden (yalnız ana para birimindeki kasalar); para okunmaz
  const rows = await db
    .select({ branchId: p.branchId, ham: k.value })
    .from(p)
    .leftJoin(k, eq(k.key, sql`${azKalanKey("")} || ${p.branchId}`))
    .where(and(eq(p.status, "acik"), inArray(p.branchId, subeler.map((b) => b.id))));
  const acik = new Map(rows.map((r) => [r.branchId, r.ham]));
  return subeler.flatMap((sube) => (acik.has(sube.id) ? [{ sube, ham: acik.get(sube.id) }] : []));
}

/** Defterin bugünkü uyarılarıyla kaydın sonraki hâli */
async function deftereBak(d: AzHaberDurumu, subeId: string, now: Date): Promise<AzHaberDurumu> {
  const view = await loadLedgerView(subeId, now);
  const satirlar = new Map(view.lines.map((l) => [l.ingredientId, l]));
  const bugun = businessDate(now);
  const simdi = view.alerts.map((a) => ({ id: a.ingredientId, iz: azalmaIzi(satirlar.get(a.ingredientId)?.moves ?? [], view.thresholds[a.ingredientId] ?? null, bugun) }));
  return { ...haberIlerlet(d, simdi), haber: { an: now.toISOString(), adlar: view.alerts.slice(0, HABER_ADI).map((a) => a.name), yas: view.outflows?.lastDay ?? null } };
}

/** Şubelerin haberleri, verilen sırayla; uyarısı olmayan şube listede yok. Şubeleri çağıran kişinin kapsamıyla süzer */
export async function defterAzKalanlari(subeler: readonly BranchRow[], db: DB = getDb(), now = new Date(), { yaz = true, bastan = false }: DefterHaberSecenegi = {}): Promise<AzKalanHaberi[]> {
  const okunan = await Promise.all(
    (await acikDefterler(db, ekranAcikSubeler(STOCK_LEDGER_PATH, subeler))).map(async ({ sube, ham }) => {
      const kayit = haberDurumuOku(ham);
      return { sube, d: !bastan && haberTaze(kayit, now) ? kayit : await azHaberiIlerlet(db, sube.id, ham, async (d, yeniden) => (yeniden && !bastan && haberTaze(d, now) ? d : deftereBak(d, sube.id, now)), yaz) };
    }),
  );
  return okunan.flatMap(({ sube, d }) =>
    d.azlar.length
      ? [{ tur: "defter" as const, subeId: sube.id, subeAdi: sube.name, ulke: sube.country ?? null, sayi: d.azlar.length, adlar: d.haber?.adlar ?? [], yas: d.haber?.yas ?? null, nolar: haberNumaralari(d) }]
      : [],
  );
}
