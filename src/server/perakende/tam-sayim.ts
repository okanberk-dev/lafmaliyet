import "server-only";

import { sql } from "drizzle-orm";

import { tamSayimKarari, type TamSayimHareketi, type TamSayimYeri } from "@/lib/perakende/tam-sayim";
import { schema as s } from "@/server/db";

import { subeninOrtakKodlulari } from "./bolum-sayimi";
import { depolarinBolumleri } from "./depo-bolumu";
import type { Belge, Exec, Tx } from "./stok-belgesi";

/*
 * Bölümlere ayrılmış deponun tam sayımında, sayım sürerken giren ya da çıkan malın iki kez sayılacağı ürünler (docs/MAGAZA-STOK.md ›
 * Sayım; kural src/lib/perakende/tam-sayim.ts). Kasanın yanıtı yazılırken bir kez bakılır; sonuç satırın kendisindedir: farkı
 * boş, beklenen adedi hesaplanmış. Farkı boş satır kasaya gitmez (stok-kasa-cikti.ts), ürünün stoğu değişmez
 */

const dizi = (l: readonly number[]) => `{${l.join(",")}}`;
const ms = (x: ReturnType<typeof sql>) => sql`(extract(epoch from ${x}) * 1000)::float8`;
/** Okutma canlı: geri alma değil, geri alınmamış; `o` okutmaların takma adı */
const canli = sql.raw("o.geri_alinan is null and not exists (select 1 from magaza_stok_okutmalari g where g.geri_alinan = o.id)");

type DepoSayimi = Belge & { depoId: number };

/** Kuralın baktığı sayım: deponun tam sayımı. Kategori, bölüm, açılış ve Mağaza sayımı bugünkü gibi */
const bakilir = (b: Belge): b is DepoSayimi => b.tur === "sayim" && b.kapsam === "tam" && b.depoId !== null && !b.sayimBolumleri && !b.acilis;

/** Sayım sürerken gelen ve çıkan mala bu kural bakar mı; deneme kipinin yanıtında gerçek belgelerin hareketi yoktur (`kasaSonucuYaz`) */
export const sayimdaAyrilir = async (db: Exec, b: Belge): Promise<boolean> => bakilir(b) && !b.egitim && (await depolarinBolumleri(db, b.branchId, [b.depoId], "tr")).length > 0;

/** Belgenin anı sayımın ilk okutmasından sonra, bitişinden önce; `x` malBelgeleri'nin takma adı */
const sayimSurerken = (b: DepoSayimi) => sql`
    x.an > (select min(o.zaman) from magaza_stok_okutmalari o where o.belge_id = ${b.id} and o.geri_alinan is null)
      and x.an <= greatest(${b.bittiAt?.toISOString() ?? null}::timestamptz, (select max(o.zaman) from magaza_stok_okutmalari o where o.belge_id = ${b.id} and o.geri_alinan is null))`;

/** Belgenin deposuna mal getiren ya da oradan çıkaran, sayım olmayan gerçek belgeler; `an` kasanın hareketi yazdığı an */
const malBelgeleri = (b: DepoSayimi, durumlar: ReturnType<typeof sql>) => sql`
  select x.id, x.durum, x.onaylandi_at, x.uygulandi_at, x.geri_cekildi_at, x.gercek_oldu_at, x.updated_at, x.tur = 'mal_kabul' or (x.tur = 'transfer' and x.hedef_depo_id = ${b.depoId}) giris,
    coalesce(x.onaylandi_at, x.uygulandi_at) an
  from magaza_stok_belgeleri x
  where x.branch_id = ${b.branchId} and x.tur <> 'sayim' and x.durum in (${durumlar}) and x.egitim is distinct from true
    and (x.depo_id = ${b.depoId} or (x.tur = 'transfer' and x.hedef_depo_id = ${b.depoId}))`;

/**
 * Kasanın yanıtı yazıldıktan sonra: hareketi okutmaya karışan ürünlerin satırını sayımın dışına alır (`tamSayimKarari`). Dönen:
 * dokunulan ürün sayısı. Sayımın ilk okutmasından bitişine dek bu depoda belge yoksa hiçbir şey hesaplanmaz
 */
export async function hareketliUrunleriAyir(tx: Tx, b: Belge): Promise<number> {
  if (!bakilir(b)) return 0;
  const bolumIds = (await depolarinBolumleri(tx, b.branchId, [b.depoId], "tr")).map((x) => x.id);
  if (!bolumIds.length) return 0;
  // Belgenin durumu, satırları ve okutmaları tek sorguda: o sırada uygulanan belge atlanmaz
  const hareketler = (await tx.execute(sql`
    select r.urun_id, ${ms(sql`x.an`)} an, case when x.giris then r.sayilan else -r.sayilan end n, coalesce(a.l, '[]'::json) adli
    from (${malBelgeleri(b, sql`'onaylandi', 'uygulandi'`)}) x
    join magaza_stok_belge_satirlari r on r.belge_id = x.id and r.sayilan > 0 and r.uygulanmadi is null
    join magaza_stok_belge_satirlari c on c.belge_id = ${b.id} and c.urun_id = r.urun_id and not c.sayilmadi and not c.kasada_yok and c.fark is not null
    left join lateral (
      select json_agg(json_build_array(y.bolum_id, y.n)) l from (
        select o.bolum_id, sum(o.adet)::int n from magaza_stok_okutmalari o
        where o.belge_id = x.id and o.urun_id = r.urun_id and o.bolum_id = any(${dizi(bolumIds)}::int[]) and ${canli} group by 1
      ) y
    ) a on true
    where ${sayimSurerken(b)}
  `)) as unknown as { urun_id: number; an: number; n: number; adli: [number, number][] }[];
  if (!hareketler.length) return 0;

  const hareketOf = new Map<number, TamSayimHareketi[]>();
  for (const x of hareketler) {
    const isaret = x.n < 0 ? -1 : 1;
    const h = { an: Number(x.an), toplam: Number(x.n), bolumler: x.adli.map(([id, n]): [number, number] => [id, isaret * n]) };
    hareketOf.set(x.urun_id, [...(hareketOf.get(x.urun_id) ?? []), h]);
  }
  const urunler = [...hareketOf.keys()];
  const yerler = (await tx.execute(sql`
    select o.urun_id, o.bolum_id, sum(o.adet)::int n, ${ms(sql`min(o.zaman)`)} ilk, ${ms(sql`max(o.zaman)`)} son from magaza_stok_okutmalari o
    where o.belge_id = ${b.id} and o.urun_id = any(${dizi(urunler)}::int[]) and ${canli} group by 1, 2`)) as unknown as { urun_id: number; bolum_id: number | null; n: number; ilk: number; son: number }[];
  const yerOf = new Map<number, TamSayimYeri[]>();
  for (const x of yerler) yerOf.set(x.urun_id, [...(yerOf.get(x.urun_id) ?? []), { id: x.bolum_id, adet: x.n, ilk: Number(x.ilk), son: Number(x.son) }]);
  const gezildi = new Map(
    ((await tx.execute(sql`
      select o.bolum_id, ${ms(sql`min(o.zaman)`)} ilk from magaza_stok_okutmalari o
      where o.belge_id = ${b.id} and o.bolum_id is not null and o.geri_alinan is null group by 1`)) as unknown as { bolum_id: number; ilk: number }[]).map((x) => [x.bolum_id, Number(x.ilk)]),
  );
  const sr = s.magazaStokBelgeSatirlari;
  const beklenenler = await tx.select({ urunId: sr.urunId, beklenen: sr.beklenen }).from(sr).where(sql`${sr.belgeId} = ${b.id} and ${sr.urunId} = any(${dizi(urunler)}::int[])`);
  const bitti = b.bittiAt?.getTime() ?? 0;
  const karar = new Map<number, number>();
  for (const { urunId, beklenen } of beklenenler) {
    const l = yerOf.get(urunId);
    if (beklenen === null || !l) continue;
    const k = tamSayimKarari({ beklenen, bitti, yerler: l, gezildi, hareketler: hareketOf.get(urunId)! });
    if (k) karar.set(urunId, k.beklenen);
  }
  if (!karar.size) return 0;

  // Kodu ortak üründe kasanın farkı iki ürünündür: biri dışarıda kalınca öbürünün farkı da tutmaz
  const ortak = await subeninOrtakKodlulari(tx, b.branchId);
  const yazilan = [...karar].filter(([id]) => !ortak.has(id));
  if (!yazilan.length) return 0;
  await tx.execute(sql`
    update magaza_stok_belge_satirlari r set fark = null, beklenen = v.beklenen
    from unnest(${dizi(yazilan.map(([id]) => id))}::int[], ${dizi(yazilan.map(([, n]) => n))}::int[]) v(urun_id, beklenen)
    where r.belge_id = ${b.id} and r.urun_id = v.urun_id`);
  return yazilan.length;
}

/**
 * Satırın okunacak farkı: kasaya gitmeyen ama hareketiyle açıklanan ürün tutmuştur (0). Farkı boş, beklenen adedi dolu kalan
 * satır sayımın dışındadır; kasanın hiç hesaplamadığında beklenen de boştur
 */
export const okunanFark = sql<number | null>`coalesce(${s.magazaStokBelgeSatirlari.fark}, case when not ${s.magazaStokBelgeSatirlari.sayilmadi} and ${s.magazaStokBelgeSatirlari.beklenen} = ${s.magazaStokBelgeSatirlari.sayilan} then 0 end)`;

/**
 * Kasanın yanıtından sonra bir ürünün hareketi değişti mi. Değiştiyse sayım kasaya yeniden sorulur; sonraki yanıt daha yenidir:
 * - ayrılmış ürünün belgesi geri çekildi, ürün kasada uygulanmadı ya da kasa belgeyi yanıttan sonra uyguladı (beklenen adette yoktu);
 * - yanıt yazılırken geri çekilmiş belgeyi kasa meğer uygulamış, haberi sonra geldi: kural o belgeyi görmedi, ürün ayrılmamış olabilir;
 * - denemede uygulanmış belge yanıttan sonra gerçek oldu (stok-devir.ts): kural onu da görmedi.
 * Yazımlar sıralıdır ve anları da o sırayla büyür (stok-belgesi.ts `bildirimSirasi`, `siradakiAn`): hangisinin önce yazıldığı kesindir.
 * Hepsinde haberin yazıldığı ana (`updated_at`) bakılır; kasanın uyguladığı an (`uygulandi_at`) kasanın saatidir, sıra ondan
 * okunmaz. Devrin andığı belge yanıtta görülmüş olabilir: o zaman bir kez boşuna sorulur. Hiç ürün ayrılmayan sayımda (bölümü
 * olmayan depo, deneme kipi) yeni yanıt eskisinin aynısı olurdu: sorulmaz
 */
export async function ayrilanlarEskidi(tx: Exec, b: Belge): Promise<boolean> {
  if (!bakilir(b) || !b.sonucAt || b.egitim) return false;
  // Sütundan okunur: JavaScript'in tarihi milisaniyede kesilir
  const an = sql`(select y.sonuc_at from magaza_stok_belgeleri y where y.id = ${b.id})`;
  const rows = (await tx.execute(sql`
    select 1 from (${malBelgeleri(b, sql`'geri_cekildi', 'uygulandi'`)}) x
    join magaza_stok_belge_satirlari r on r.belge_id = x.id and r.sayilan > 0
    join magaza_stok_belge_satirlari c on c.belge_id = ${b.id} and c.urun_id = r.urun_id and not c.sayilmadi and not c.kasada_yok and c.beklenen is not null
    where ${sayimSurerken(b)}
      and case when x.durum = 'geri_cekildi' then c.fark is null and x.geri_cekildi_at > ${an}
        else x.updated_at > ${an} and case when x.geri_cekildi_at <= ${an} then r.uygulanmadi is null
          when x.gercek_oldu_at is not null then r.uygulanmadi is null or c.fark is null
          else c.fark is null and (r.uygulanmadi is not null or x.an <= c.ilk_okutma) end end
    limit 1`)) as unknown as unknown[];
  return rows.length > 0 && (await depolarinBolumleri(tx, b.branchId, [b.depoId], "tr")).length > 0;
}
