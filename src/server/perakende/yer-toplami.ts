import "server-only";

import { sql } from "drizzle-orm";

import type { SayimMali } from "@/lib/perakende/bolum-belgeleri";
import type { BolumHesabi } from "@/lib/perakende/bolum-sayimi";
import { hesabaGiren } from "@/lib/perakende/bolum-sayimi";
import { yerSonrasi, type AcikHareket, type ArsivOlayi, type YerDurumu, type YerGirdisi } from "@/lib/perakende/yer-toplami";
import { schema as s } from "@/server/db";

import { bolumStoklari, depolarinBolumleri } from "./depo-bolumu";
import type { Belge, Exec } from "./stok-belgesi";
import { yerde } from "./yer";

/*
 * Bir yerin uygulanmış belgelerinden okunan hesap girdileri (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri; kural
 * src/lib/perakende/yer-toplami.ts). Yalnız okur; yer (./yer.ts) ve belge çağıranda kilitli olmalı
 */

type YerBelgesi = Pick<Belge, "id" | "branchId" | "depoId">;
export const dizi = (l: readonly number[]) => `{${l.join(",")}}`;
export const msDizisi = (l: readonly number[]) => `{${l.map((t) => `"${new Date(t).toISOString()}"`).join(",")}}`;
export const ms = (x: ReturnType<typeof sql>) => sql`(extract(epoch from ${x}) * 1000)::float8`;
/** Okutma canlı: geri alma değil, geri alınmamış; `o` okutmaların takma adı */
export const canli = sql.raw("o.geri_alinan is null and not exists (select 1 from magaza_stok_okutmalari g where g.geri_alinan = o.id)");

/**
 * Satırın kasada beklenen adedi. Bölüm sayımında `beklenen` sütunu sayılan − farktır, kasanınki hesaptadır (sonradan düzelttiyse
 * düzelttiği). `r`: `magaza_stok_belge_satirlari`'nın takma adı
 */
export const kasaBekledi = (r = "r") => {
  const x = sql.raw(r);
  return sql`coalesce((${x}.bolum_hesabi->>'duzeltilen')::int, (${x}.bolum_hesabi->>'beklenen')::int, ${x}.beklenen)`;
};

/** Satırın belge yanıtları (`BelgeYaniti[]`): düz sayımda `belgeler`, bölüm sayımının hesabında `yanitlar` */
export const belgeYanitlariOf = (r = "r") => {
  const x = sql.raw(r);
  return sql`coalesce(${x}.bolum_hesabi->'belgeler', ${x}.bolum_hesabi->'yanitlar')`;
};

/** Onaylayanın sayımdan önce saydığı belge yanıtları (src/lib/perakende/sayim-belgeleri.ts `sayimdanOnce`) */
const onceSayilan = (r: string) => sql`jsonb_array_elements(${belgeYanitlariOf(r)}) y where ((y->>1)::int > 0) = ((y->>2)::int = 1)`;

/**
 * Sayımdan önce sayılan belgelerden kasanın sayımın üstüne işlediği toplam (işaretli): satırın bıraktığı adet kasada beklenen + fark +
 * budur. Bölüm sayımının hesabı kendi toplamını taşır: sayım sürerken tamamlananı kasa sayımın anında bilir
 */
export const onceToplami = (r = "r") => {
  const x = sql.raw(r);
  return sql`coalesce(case when ${x}.bolum_hesabi->'belgeler' is null then (${x}.bolum_hesabi->>'once')::int else (select sum((y->>1)::int) from ${onceSayilan(r)}) end, 0)::int`;
};

/**
 * Uygulanmış belgelerin yerin toplamına etkisi, ürün başına (`uygulananDegisimler`'in SQL'i): `e.n` işaretli adet, `e.an` etkin
 * an (mal kabul, çıkış ve transferde onay, sayımda ilk okutma), `e.onay` belgenin kendi anı, `e.uygulandi`; `e.kitap` sayımın bıraktığı adet. Belgenin kendisi ve
 * denemenin belgeleri yok.
 *
 * Onaylayan, sayımdan sonra tamamlanan belgenin malı sayılırken çoktan çıkmış ya da gelmiş dediyse belge o sayımdan öncedir: anı
 * sayımınkidir, sayım da o belgeden sonraki adedi (sayılanı) bırakmıştır
 */
export const etkiler = (b: YerBelgesi, urunler: readonly number[]) => sql`
  select r.urun_id, x.id belge, x.tur,
    case when x.tur = 'sayim' then r.fark when x.giris then r.sayilan else -r.sayilan end n,
    case when x.tur <> 'sayim' then least(coalesce(x.onaylandi_at, x.uygulandi_at), yanit.an) when r.sayilmadi then coalesce(x.bitti_at, x.onaylandi_at, x.uygulandi_at)
      else coalesce(r.ilk_okutma, x.bitti_at, x.onaylandi_at, x.uygulandi_at) end an,
    coalesce(x.onaylandi_at, x.uygulandi_at) onay, yanit.an is not null bilinen, x.uygulandi_at uygulandi, ${kasaBekledi()} + r.fark + ${onceToplami()} kitap, case when r.bolum_hesabi->'belgeler' is null then r.bolum_hesabi end hesap
  from (
    select *, tur = 'mal_kabul' or (tur = 'transfer' and ${yerde(sql`hedef_depo_id`, b.depoId)}) giris from magaza_stok_belgeleri
    where branch_id = ${b.branchId} and durum = 'uygulandi' and egitim is false and id <> ${b.id} and (${yerde(sql`depo_id`, b.depoId)} or (tur = 'transfer' and ${yerde(sql`hedef_depo_id`, b.depoId)}))
  ) x join magaza_stok_belge_satirlari r on r.belge_id = x.id
    left join (
      select q.urun_id, (y->>0)::int belge, min(coalesce(q.ilk_okutma, z.bitti_at)) an
      from magaza_stok_belgeleri z join magaza_stok_belge_satirlari q on q.belge_id = z.id cross join lateral (select y from ${onceSayilan("q")}) y(y)
      where z.branch_id = ${b.branchId} and z.tur = 'sayim' and z.durum = 'uygulandi' and z.egitim is false and z.id <> ${b.id} and ${yerde(sql`z.depo_id`, b.depoId)}
        and q.urun_id = any(${dizi(urunler)}::int[]) and q.bolum_hesabi is not null and q.fark is not null and not q.kasada_yok and q.karar is distinct from 'ret' and q.uygulanmadi is null
      group by 1, 2
    ) yanit on yanit.urun_id = r.urun_id and yanit.belge = x.id and x.tur <> 'sayim'
  where r.urun_id = any(${dizi(urunler)}::int[]) and r.uygulanmadi is null
    and case when x.tur = 'sayim' then not r.kasada_yok and r.karar is distinct from 'ret' and r.fark is not null and (not r.sayilmadi or x.sayilmayanlar = 'sifirla') else r.sayilan > 0 end`;

/**
 * Yere `bas`'tan sonra giren (artı) ve oradan çıkan (eksi) mal belgeleri, ürün başına tamamlanma sırasıyla; kasayı bekleyenler de
 * (`bekliyor`). Kural src/lib/perakende/bolum-belgeleri.ts. `bolumIds`: deponun bölümleri; Mağaza'nın belgesi bölüm söylemez, boş verilir
 */
export async function sonrakiMallar(tx: Exec, b: YerBelgesi, urunler: readonly number[], bolumIds: readonly number[], bas: number): Promise<Map<number, SayimMali[]>> {
  if (!urunler.length) return new Map();
  const an = sql`${new Date(bas).toISOString()}::timestamptz`;
  const rows = (await tx.execute(sql`
    select m.*, ${ms(sql`m.onay`)} an from (
      select e.urun_id, e.belge, e.tur, e.n::int n, e.onay, false bekliyor, e.bilinen from (${etkiler(b, urunler)}) e where e.tur <> 'sayim' and e.onay > ${an}
      union all
      select r.urun_id, x.id, x.tur, case when x.tur = 'mal_kabul' or (x.tur = 'transfer' and ${yerde(sql`x.hedef_depo_id`, b.depoId)}) then r.sayilan else -r.sayilan end, x.onaylandi_at, true, false
      from magaza_stok_belgeleri x join magaza_stok_belge_satirlari r on r.belge_id = x.id and r.sayilan > 0 and r.urun_id = any(${dizi(urunler)}::int[])
      where x.branch_id = ${b.branchId} and x.durum = 'onaylandi' and x.tur <> 'sayim' and x.onaylandi_at > ${an}
        and (${yerde(sql`x.depo_id`, b.depoId)} or (x.tur = 'transfer' and ${yerde(sql`x.hedef_depo_id`, b.depoId)}))
    ) m order by m.urun_id, m.onay, m.belge`)) as unknown as { urun_id: number; belge: number; tur: SayimMali["tur"]; n: number; an: number; bekliyor: boolean; bilinen: boolean }[];
  const ids = [...new Set(rows.map((x) => x.belge))];
  const bolumler = new Map<string, [number, number][]>();
  const defter = new Map<string, [number, number][]>();
  if (ids.length && bolumIds.length) {
    const kosul = sql`belge_id = any(${dizi(ids)}::int[]) and urun_id = any(${dizi(urunler)}::int[]) and bolum_id = any(${dizi(bolumIds)}::int[])`;
    const okutulan = (await tx.execute(sql`
      select o.belge_id belge, o.urun_id u, o.bolum_id id, sum(o.adet)::int n from (select * from magaza_stok_okutmalari where ${kosul}) o where ${canli} group by 1, 2, 3 order by 3`)) as unknown as { belge: number; u: number; id: number; n: number }[];
    const yazilan = (await tx.execute(sql`select belge_id belge, urun_id u, bolum_id id, sum(miktar)::int n from magaza_stok_bolum_hareketleri where ${kosul} group by 1, 2, 3 order by 3`)) as unknown as typeof okutulan;
    for (const [m, l] of [[bolumler, okutulan], [defter, yazilan]] as const) for (const x of l) if (x.n) m.set(`${x.belge}:${x.u}`, [...(m.get(`${x.belge}:${x.u}`) ?? []), [x.id, x.n]]);
  }
  const out = new Map<number, SayimMali[]>();
  for (const x of rows) {
    const k = `${x.belge}:${x.urun_id}`;
    const adli = (bolumler.get(k) ?? []).map(([id, n]): [number, number] => [id, x.n < 0 ? 0 - n : n]);
    const mal: SayimMali = { belge: x.belge, tur: x.tur, an: Number(x.an), adet: x.n, bolumler: adli, defter: x.bekliyor ? adli : (defter.get(k) ?? []), ...(x.bekliyor ? { bekliyor: true } : {}), ...(x.bilinen ? { bilinen: true } : {}) };
    out.set(x.urun_id, [...(out.get(x.urun_id) ?? []), mal]);
  }
  return out;
}

export interface MalPenceresi {
  urunId: number;
  /** (bas, son] */
  bas: number;
  son: number;
}

/** Yere giren ve yerden çıkan belgeler (mal kabul, transfer, stok çıkışı), verilen her pencere için; sıra verilenle aynı */
export async function malPencereleri(tx: Exec, b: YerBelgesi, l: readonly MalPenceresi[]): Promise<{ giris: number; cikis: number }[]> {
  const out = l.map(() => ({ giris: 0, cikis: 0 }));
  const acik = l.flatMap((x, i) => (x.son > x.bas ? [{ ...x, i }] : []));
  if (!acik.length) return out;
  const rows = (await tx.execute(sql`
    select w.i, coalesce(sum(e.n) filter (where e.n > 0), 0)::int giris, coalesce(-sum(e.n) filter (where e.n < 0), 0)::int cikis
    from (${etkiler(b, [...new Set(acik.map((x) => x.urunId))])}) e
      join unnest(${dizi(acik.map((x) => x.i))}::int[], ${dizi(acik.map((x) => x.urunId))}::int[], ${msDizisi(acik.map((x) => x.bas))}::timestamptz[], ${msDizisi(acik.map((x) => x.son))}::timestamptz[]) w(i, urun_id, bas, son)
        on w.urun_id = e.urun_id and e.an > w.bas and e.an <= w.son
    where e.tur <> 'sayim' group by 1`)) as unknown as { i: number; giris: number; cikis: number }[];
  for (const r of rows) out[r.i] = { giris: Number(r.giris), cikis: Number(r.cikis) };
  return out;
}

/**
 * Yerin bölümlerinin son gezilişi: onları sayan son bölüm sayımının o bölümde ilk okutması, okutulmadan boş dendiyse o an. Hiç
 * gezilmemiş bölüm yoktur. Tam ve kategori sayımı gezmiş sayılmaz: neyi aradığı bilinmez
 */
export async function bolumGezileri(tx: Exec, b: YerBelgesi): Promise<Map<number, number>> {
  const rows = (await tx.execute(sql`
    select x.id, x.sayim_bolumleri sb, ${ms(sql`coalesce(x.bitti_at, x.onaylandi_at, x.uygulandi_at)`)} bitti,
      (select jsonb_object_agg(o.bolum_id, o.ilk) from (select bolum_id, ${ms(sql`min(zaman)`)} ilk from magaza_stok_okutmalari where belge_id = x.id and bolum_id is not null and geri_alinan is null group by 1) o) ilkler
    from magaza_stok_belgeleri x
    where x.branch_id = ${b.branchId} and ${yerde(sql`x.depo_id`, b.depoId)} and x.tur = 'sayim' and x.sayim_bolumleri is not null and x.durum = 'uygulandi' and x.egitim is false and x.id <> ${b.id}`)) as unknown as {
    sb: NonNullable<Belge["sayimBolumleri"]>;
    bitti: number;
    ilkler: Record<string, number> | null;
  }[];
  const out = new Map<number, number>();
  for (const x of rows) {
    const giren = new Set(hesabaGiren(x.sb));
    for (const y of x.sb.bolumler) {
      if (!giren.has(y.id)) continue;
      const an = Math.min(y.bakildi ?? Infinity, Number(x.ilkler?.[y.id] ?? Infinity));
      out.set(y.id, Math.max(out.get(y.id) ?? -Infinity, an === Infinity ? Number(x.bitti) : an));
    }
  }
  return out;
}

/** Mağaza'da ürünün malı varken arşivlenen bölümler, `an`'a kadar: bölümün kaydını kapatan satırlar yalnız arşivlemeden gelir */
export async function arsivOlaylari(db: Exec, bolumler: readonly number[], an: Date): Promise<Map<number, ArsivOlayi[]>> {
  const rows = (await db.execute(sql`
    select h.urun_id u, h.bolum_id id, ${ms(sql`h.an`)} an, -h.miktar n from magaza_stok_bolum_hareketleri h
    where h.bolum_id = any(${dizi(bolumler)}::int[]) and h.islem_id is not null and h.miktar < 0 and h.an <= ${an.toISOString()}::timestamptz order by h.an, h.id`)) as unknown as { u: number; id: number; an: number; n: number }[];
  const out = new Map<number, ArsivOlayi[]>();
  for (const x of rows) out.set(x.u, [...(out.get(x.u) ?? []), [x.id, Number(x.an), x.n]]);
  return out;
}

/**
 * Ürünlerin yerdeki durumu ve son sayımlarından `anlar`'daki ana kadar giren çıkan mal: sıradaki sayımın `BolumHesabi.yer`'i
 * (`gezildi` ve `hareket` çağıranın). `anlar`: ürün → hesabın anı.
 *
 * Durum son uygulanmış gerçek sayımdan kurulur: bölüm sayımının satırı kendi sonucunu taşır; tam ve kategori sayımından sonra bölümler
 * defterdedir, gerisi tek açık kayıttır; o bölümlerin adedi yalnız üst sınırdır (`eski`). Bölümlerin adedinde defter esastır:
 * o sayımdan sonra arşivlenen bölümün malı ayrı açık kayıttır, başka bölümde bulununca toplam artmaz
 */
export async function yerGirdileri(tx: Exec, b: YerBelgesi, anlar: ReadonlyMap<number, number>): Promise<Map<number, Pick<YerGirdisi, "durum" | "giris" | "cikis" | "eski">>> {
  const urunler = [...anlar.keys()];
  if (!urunler.length) return new Map();
  const bolumIds = (await depolarinBolumleri(tx, b.branchId, [b.depoId], "tr")).map((x) => x.id);
  const an = sql`unnest(${dizi(urunler)}::int[], ${msDizisi([...anlar.values()])}::timestamptz[])`;
  const [sonlar, defter, stoklar, arsivler] = await Promise.all([
    tx.execute(sql`
      select distinct on (e.urun_id) e.urun_id, ${ms(sql`e.an`)} an, e.kitap::int kitap, e.hesap, e.bolumlu,
        ${ms(sql`max(e.an) filter (where not e.bolumlu and e.hesap->'yer' is null) over urun`)} bolumsuz, ${ms(sql`max(e.an) filter (where e.hesap->'yer'->'toplama' is not null) over urun`)} toplama
      from (
        select e.*, exists (select 1 from magaza_stok_okutmalari o where o.belge_id = e.belge and o.urun_id = e.urun_id and o.bolum_id is not null and ${canli}) bolumlu
        from (${etkiler(b, urunler)}) e join ${an} i(urun_id, t) on i.urun_id = e.urun_id and e.an <= i.t where e.tur = 'sayim'
      ) e window urun as (partition by e.urun_id) order by e.urun_id, e.an desc, e.uygulandi desc, e.belge desc`) as unknown as Promise<
      { urun_id: number; an: number; kitap: number; hesap: BolumHesabi | null; bolumlu: boolean; bolumsuz: number | null; toplama: number | null }[]
    >,
    tx.execute(sql`
      select h.urun_id, h.bolum_id, ${ms(sql`max(h.an)`)} an from ${s.magazaStokBolumHareketleri} h join ${an} i(urun_id, t) on i.urun_id = h.urun_id and h.an <= i.t
      where h.bolum_id = any(${dizi(bolumIds)}::int[]) group by 1, 2`) as unknown as Promise<{ urun_id: number; bolum_id: number; an: number }[]>,
    bolumStoklari(tx, bolumIds, new Map([...anlar].map(([id, t]) => [id, new Date(t)]))),
    arsivOlaylari(tx, bolumIds, new Date(Math.max(...anlar.values()))),
  ]);
  const son = new Map(sonlar.map((x) => [x.urun_id, x]));
  const sonAn = new Map(defter.map((x) => [`${x.urun_id}:${x.bolum_id}`, Number(x.an)]));
  const adetler = new Map<number, [bolumId: number, adet: number][]>();
  for (const x of stoklar) if ((x.oAn ?? 0) > 0) adetler.set(x.urunId, [...(adetler.get(x.urunId) ?? []), [x.bolumId, x.oAn!]]);
  const pencereler = await malPencereleri(tx, b, sonlar.map((x) => ({ urunId: x.urun_id, bas: Number(x.an), son: anlar.get(x.urun_id)! })));
  const mallar = new Map(sonlar.map((x, i) => [x.urun_id, pencereler[i]]));
  return new Map(
    urunler.map((urunId) => {
      const x = son.get(urunId);
      const adli = adetler.get(urunId) ?? [];
      const oncesi = (id: number) => sonAn.get(`${urunId}:${id}`)!;
      let durum: YerDurumu;
      let eski: number[] = [];
      if (!x) durum = { kitap: null, bolumler: adli.map(([id, n]) => [id, n, oncesi(id)]), acik: [] };
      else {
        const kendi = x.hesap?.yer ? yerSonrasi({ ...x.hesap, yer: x.hesap.yer }, x.kitap) : null;
        const kendiAn = new Map(kendi?.bolumler.map((y) => [y[0], y[2]]));
        // Bölümsüz sayan sayım bölümleri görmedi: bölümlerin sayımı ondan öncedir
        const bolumler = adli.map(([id, n]): [number, number, number] => [id, n, kendiAn.get(id) ?? (x.bolumlu ? Number(x.an) : Math.min(oncesi(id), Number(x.an) - 1))]);
        const arsivdeki = (arsivler.get(urunId) ?? []).flatMap(([, t, n]): AcikHareket[] => (t > Number(x.an) && t <= anlar.get(urunId)! ? [[t, n!]] : []));
        const acik = [...(kendi?.acik ?? []), ...arsivdeki];
        const kalan = x.kitap - [...bolumler, ...acik].reduce((a, y) => a + y[1], 0);
        const degisti = Math.max(Number(x.an), ...bolumIds.flatMap((id) => sonAn.get(`${urunId}:${id}`) ?? []));
        durum = { kitap: x.kitap, bolumler, acik: !kalan ? acik : kendi ? [...acik, [degisti, kalan]] : [[Number(x.an), kalan], ...acik] };
        // Toplama, bölümlerin adedini o bölümsüz sayımların kendisinden kurar: ondan sonra eski değildirler
        const bolumsuz = Number(x.bolumsuz ?? -Infinity);
        if (bolumsuz > Number(x.toplama ?? -Infinity)) eski = bolumler.filter((y) => y[2] < bolumsuz).map((y) => y[0]).sort((y, z) => y - z);
      }
      durum.bolumler.sort((y, z) => y[0] - z[0]);
      return [urunId, { durum, giris: mallar.get(urunId)?.giris ?? 0, cikis: mallar.get(urunId)?.cikis ?? 0, ...(eski.length ? { eski } : {}) }];
    }),
  );
}
