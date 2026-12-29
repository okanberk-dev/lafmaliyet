import "server-only";

import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";

import type { BekleyenGiris } from "@/lib/perakende/bekleyen-belge";
import { KASAYA_GIDEN_DURUMLAR } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Kasanın uygulamasını bekleyen, stoğu artıracak belgeler (kural src/lib/perakende/bekleyen-belge.ts): iç depodan Mağaza'ya transfer,
 * mal kabul ve bitmiş ya da onaylı sayım; iç depoya girenler `depo` adıyla. `icdepo` kapalıyken yer ayrılmaz: transfer ve iç
 * depoya giren okunmaz. Onaylı sayımın etkisi onaylanan farktır (belgenin kasaya giden biçimi: stok-kasa-cikti.ts), sıfırlanan üründe beklenenin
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
      // Transferde `depo_id` kaynaktır: adı yazılmaz
      depo: sql<string | null>`case when ${b.tur} <> 'transfer' then ${s.magazaDepolari.ad} end`,
      urunId: sr.urunId,
      adet: sql<number | null>`case when ${b.tur} <> 'sayim' then ${sr.sayilan} when ${sr.sayilmadi} then case when ${b.sayilmayanlar} = 'sifirla' then -${sr.beklenen} end else ${sr.fark} end`,
    })
    .from(b)
    .leftJoin(sr, and(eq(sr.belgeId, b.id), eq(b.durum, "onaylandi"), eq(sr.kasadaYok, false), sql`${sr.karar} is distinct from 'ret'`))
    .leftJoin(s.magazaDepolari, eq(s.magazaDepolari.id, b.depoId))
    .where(
      and(
        eq(b.branchId, subeId),
        or(
          icdepo ? and(eq(b.tur, "transfer"), eq(b.durum, "onaylandi"), isNotNull(b.depoId), isNull(b.hedefDepoId)) : undefined,
          and(eq(b.tur, "mal_kabul"), eq(b.durum, "onaylandi"), icdepo ? undefined : isNull(b.depoId)),
          and(eq(b.tur, "sayim"), inArray(b.durum, [...KASAYA_GIDEN_DURUMLAR]), icdepo ? undefined : isNull(b.depoId)),
        ),
      ),
    )
    .orderBy(asc(b.id), asc(sr.urunId));
  const out = new Map<number, BekleyenGiris & { girenler: [number, number][] }>();
  for (const r of rows) {
    const x = out.get(r.id) ?? { id: r.id, tur: r.tur as BekleyenGiris["tur"], ...(r.depo ? { depo: r.depo } : {}), ...(r.durum === "kasada" ? { hesapta: true as const } : {}), girenler: [] };
    if (r.urunId !== null && r.adet) x.girenler.push([r.urunId, Number(r.adet)]);
    out.set(r.id, x);
  }
  return [...out.values()];
}

/**
 * Kasa uygulayınca bir yerin (Mağaza: `depoId` null, ya da iç depo) stoğunu değiştirecek, tamamlanmış mal belgeleri: ürün → net adet.
 * O yerden çıkan transfer ve stok çıkışı düşer, oraya giren transfer ve mal kabul eklenir. Kasanın özeti bunları henüz içermez. Sayım
 * girmez: farkı özetin adedini düzeltir, mal taşımaz. Kapısız iç okuma
 */
export async function yerinBekleyenleri(db: Pick<DB, "execute">, subeId: string, depoId: number | null): Promise<Map<number, number>> {
  const burasi = (sutun: "depo_id" | "hedef_depo_id") => sql`b.${sql.identifier(sutun)} is not distinct from ${depoId}::int`;
  const rows = (await db.execute(sql`
    select c.urun_id, sum(case when b.tur = 'mal_kabul' or (b.tur = 'transfer' and ${burasi("hedef_depo_id")}) then c.sayilan else -c.sayilan end)::int adet
    from magaza_stok_belgeleri b join magaza_stok_belge_satirlari c on c.belge_id = b.id
    where b.branch_id = ${subeId} and b.durum = 'onaylandi' and b.tur <> 'sayim' and c.sayilan > 0 and c.uygulanmadi is null
      and (${burasi("depo_id")} or (b.tur = 'transfer' and ${burasi("hedef_depo_id")}))
    group by c.urun_id`)) as unknown as { urun_id: number; adet: number }[];
  return new Map(rows.map((r) => [r.urun_id, r.adet]));
}
