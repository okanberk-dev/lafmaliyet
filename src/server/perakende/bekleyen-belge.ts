import "server-only";

import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";

import type { BekleyenGiris } from "@/lib/perakende/bekleyen-belge";
import { KASAYA_GIDEN_DURUMLAR } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Kasanın uygulamasını bekleyen, Mağaza'nın stoğunu artıracak belgeler (kural src/lib/perakende/bekleyen-belge.ts): iç depodan
 * Mağaza'ya transfer (`icdepo` kapalıyken okunmaz: yer ayrılmaz, toplam değişmez), Mağaza'ya mal kabul ve Mağaza'nın bitmiş ya da onaylı
 * sayımı. Onaylı sayımın etkisi onaylanan farktır (belgenin kasaya giden biçimi: stok-kasa-cikti.ts), sıfırlanan üründe beklenenin
 * tersi. Kapısız iç okuma: çağıran yalnız stoğu açık mağazada ve ancak uyarı çıkacaksa okur
 */
export async function magazayiBekleyenler(subeId: string, icdepo: boolean, db: DB = getDb()): Promise<BekleyenGiris[]> {
  const b = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await db
    .select({
      id: b.id,
      tur: b.tur,
      durum: b.durum,
      urunId: sr.urunId,
      adet: sql<number | null>`case when ${b.tur} <> 'sayim' then ${sr.sayilan} when ${sr.sayilmadi} then case when ${b.sayilmayanlar} = 'sifirla' then -${sr.beklenen} end else ${sr.fark} end`,
    })
    .from(b)
    .leftJoin(sr, and(eq(sr.belgeId, b.id), eq(b.durum, "onaylandi"), eq(sr.kasadaYok, false), sql`${sr.karar} is distinct from 'ret'`))
    .where(
      and(
        eq(b.branchId, subeId),
        or(
          icdepo ? and(eq(b.tur, "transfer"), eq(b.durum, "onaylandi"), isNotNull(b.depoId), isNull(b.hedefDepoId)) : undefined,
          and(eq(b.tur, "mal_kabul"), eq(b.durum, "onaylandi"), isNull(b.depoId)),
          and(eq(b.tur, "sayim"), inArray(b.durum, [...KASAYA_GIDEN_DURUMLAR]), isNull(b.depoId)),
        ),
      ),
    )
    .orderBy(asc(b.id), asc(sr.urunId));
  const out = new Map<number, BekleyenGiris & { girenler: [number, number][] }>();
  for (const r of rows) {
    const x = out.get(r.id) ?? { id: r.id, tur: r.tur as BekleyenGiris["tur"], ...(r.durum === "kasada" ? { hesapta: true as const } : {}), girenler: [] };
    if (r.urunId !== null && r.adet) x.girenler.push([r.urunId, Number(r.adet)]);
    out.set(r.id, x);
  }
  return [...out.values()];
}
