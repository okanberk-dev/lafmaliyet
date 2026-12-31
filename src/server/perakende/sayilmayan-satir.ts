import "server-only";

import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";

import { hesabaGiren } from "@/lib/perakende/bolum-sayimi";
import { niteliklerOzeti, type UrunNiteligi } from "@/lib/perakende/katalog";
import { depoBakiyeleriOku, yerBakiyeleri } from "@/lib/perakende/ic-depo";
import { baskaSayimlar, eksiNotu, kodSonradanTaninir, SAYIM_PENCERESI, stogaGirmedi, UNUTULAN_SATIR_EN_COK, unutulanAramasi, type BaskaSayim, type OkutmaOzeti, type SatirNotu, type SonrakiStok, type UnutulanOkutma } from "@/lib/perakende/sayilmayan-satir";
import type { BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { tamamiMi } from "./bolum-sayimi";
import { denemedeKalanlar } from "./deneme-uyarisi";
import { depolarinBolumleri } from "./depo-bolumu";
import { barkodlariEsle, belgeKapisi, BELGE_YOK, kisiKapisi, type FarkSatiri, type StokKisisi } from "./stok-belgesi";
import { stokOzeti } from "./stok-kasa";

/*
 * Sayılmayan ürünün satırını açıklayan okumalar (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı; kural
 * src/lib/perakende/sayilmayan-satir.ts). Yalnız `stok.onay`: sayanın ekranı bunları çağırmaz, çağırsa da yanıt almaz (kör
 * sayım). Hiçbiri yazmaz; onayı, belgeyi ve kasaya gideni değiştirmez
 */

/** Yetkilinin sayımı (`subeId` verilirse o şubenin); değilse "Belge bulunamadı" */
async function sayimOku(db: DB, kisi: StokKisisi, belgeId: unknown, subeId?: string) {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  if (belge.tur !== "sayim" || (subeId !== undefined && belge.branchId !== subeId)) throw new UserError(BELGE_YOK);
  return belge;
}

type Belge = typeof s.magazaStokBelgeleri.$inferSelect;

interface Sayim {
  id: number;
  durum: BelgeDurumu;
  /** Sayılan deponun adı; Mağaza'da null */
  yer: string | null;
  /** Denemede uygulandı, gerçek stok olmadı (`denemedeKalanlar`'ın adayı) */
  denemede: boolean;
}

/** Silinen sayım (`sayim-silme.ts`) stoğa yazılmadıysa okutmaları artık sorulmaz; uygulanmışsa stoktaki yeri durur, yazılır */
const silinmedi = or(isNull(s.magazaStokBelgeleri.silindiAt), eq(s.magazaStokBelgeleri.durum, "uygulandi"));

/** Şubenin koşula uyan sayımları, yenisi önce */
async function sayimlariOku(db: DB, subeId: string, kosul: SQL | undefined, enCok?: number): Promise<Sayim[]> {
  const t = s.magazaStokBelgeleri;
  const d = s.magazaDepolari;
  const sorgu = db
    .select({ id: t.id, durum: t.durum, yer: d.ad, denemede: sql<boolean>`${t.durum} = 'uygulandi' and ${t.egitim} is true and ${t.gercekOlduAt} is null` })
    .from(t)
    .leftJoin(d, eq(d.id, t.depoId))
    .where(and(eq(t.branchId, subeId), eq(t.tur, "sayim"), silinmedi, kosul))
    .orderBy(desc(t.id));
  return (await (enCok === undefined ? sorgu : sorgu.limit(enCok))).map((r) => ({ ...r, durum: r.durum as BelgeDurumu }));
}

/** Bu sayımlardan denemede kalıp gerçek stoğa girmeyenler */
const kalanlar = (db: DB, subeId: string, sayimlar: readonly Sayim[]) => denemedeKalanlar(subeId, sayimlar.filter((x) => x.denemede).map((x) => x.id), db);

/** Belgenin yeri: aynı depo ya da Mağaza */
const ayniYer = (b: Belge) => (b.depoId === null ? isNull(s.magazaStokBelgeleri.depoId) : eq(s.magazaStokBelgeleri.depoId, b.depoId));
const baskaYer = (b: Belge) => (b.depoId === null ? isNotNull(s.magazaStokBelgeleri.depoId) : or(isNull(s.magazaStokBelgeleri.depoId), ne(s.magazaStokBelgeleri.depoId, b.depoId)));

/** Mağazanın deposu var mı: varsa stok ve sayım yere göredir, metin hangi yerden söz ettiğini yazar */
const depoluMu = async (db: DB, subeId: string): Promise<boolean> =>
  (await db.select({ id: s.magazaDepolari.id }).from(s.magazaDepolari).where(eq(s.magazaDepolari.branchId, subeId)).limit(1)).length > 0;

/** Belgenin yerindeki son sayımlar, belge dahil */
const yerinSayimlari = (db: DB, b: Belge) => sayimlariOku(db, b.branchId, ayniYer(b), SAYIM_PENCERESI + 1);

/** Stoğa girmeyen sayım ile ondan sonra aynı yerde açılıp kapanmamış ya da uygulanmış sayımlar: kaç sayım geçtiğine bakılmaz */
const sonrakiSayimlar = (db: DB, b: Belge) =>
  sayimlariOku(db, b.branchId, and(ayniYer(b), gte(s.magazaStokBelgeleri.id, b.id), or(eq(s.magazaStokBelgeleri.id, b.id), notInArray(s.magazaStokBelgeleri.durum, ["iptal", "geri_cekildi"]))));

const okutmaKodu = sql<string>`coalesce(${s.magazaStokOkutmalari.barkodNorm}, ${s.magazaStokOkutmalari.barkod})`;

/**
 * Bu sayımlarda tanınmadan okutulmuş kodlardan bugün ürünü olanlar (hangi sayımlarda bakılacağı `kodSonradanTaninir`'da).
 * Kapanmış sayımın okutması ürüne sonradan bağlanmaz: ürün kataloğa sayımın ortasında eklendiyse adedinin bir kısmı üründe, bir
 * kısmı kodda durur
 */
async function sonradanTaninan(db: DB, subeId: string, belgeler: readonly number[]): Promise<Map<string, number>> {
  if (!belgeler.length) return new Map();
  const o = s.magazaStokOkutmalari;
  const kodlar = await db.selectDistinct({ kod: okutmaKodu }).from(o).where(and(inArray(o.belgeId, [...belgeler]), isNull(o.urunId)));
  if (!kodlar.length) return new Map();
  return new Map([...(await barkodlariEsle(db, subeId, kodlar.map((x) => x.kod)))].map(([kod, u]) => [kod, u.id]));
}

/** Ürünlerin şubenin başka sayımlarındaki okutmaları: belgenin yerinin ve öbür yerlerin son sayımları; sorgu sayısı satırla artmaz */
async function baskaSayimlardaki(db: DB, b: Belge, urunler: readonly number[]): Promise<Map<number, BaskaSayim[]>> {
  const [yerinde, baskaYerde] = await Promise.all([yerinSayimlari(db, b), sayimlariOku(db, b.branchId, baskaYer(b), SAYIM_PENCERESI)]);
  const sayimlar = new Map<number, Pick<Sayim, "durum"> & { yer?: string | null }>([...yerinde.filter((x) => x.id !== b.id).map((x) => [x.id, { durum: x.durum }] as const), ...baskaYerde.map((x) => [x.id, x] as const)]);
  if (!sayimlar.size) return new Map();
  const kalan = await kalanlar(db, b.branchId, [...yerinde, ...baskaYerde]);
  const belgeler = [...sayimlar.keys()];
  const taninir = belgeler.filter((id) => kodSonradanTaninir(sayimlar.get(id)!.durum));
  const istenen = new Set(urunler);
  const kodlar = new Map([...(await sonradanTaninan(db, b.branchId, taninir))].filter(([, u]) => istenen.has(u)));
  const o = s.magazaStokOkutmalari;
  const kod = sql<string | null>`case when ${o.urunId} is null then ${okutmaKodu} end`;
  const rows = await db
    .select({ belgeId: o.belgeId, urunId: o.urunId, kod, adet: sql<number>`sum(${o.adet})`.mapWith(Number) })
    .from(o)
    .where(and(inArray(o.belgeId, belgeler), or(inArray(o.urunId, [...urunler]), kodlar.size ? and(isNull(o.urunId), inArray(o.belgeId, taninir), inArray(okutmaKodu, [...kodlar.keys()])) : undefined)))
    .groupBy(o.belgeId, o.urunId, kod);
  return baskaSayimlar(rows.map((r) => {
    const { durum, yer } = sayimlar.get(r.belgeId)!;
    return { belgeId: r.belgeId, durum, urunId: r.urunId ?? kodlar.get(r.kod!)!, adet: r.adet, yer, denemedeKaldi: kalan.has(r.belgeId) };
  }));
}

/**
 * Kasa sonucu bildirdikten sonra stoğu belgeyle değişen ürünler; değer: belgenin yerinde sayıldı mı. Sayılmayan satır yalnız
 * Sıfırla'da stoğu değiştirir
 */
async function sonraIslenenler(db: DB, b: Belge, sonucAt: Date, egitim: boolean, urunler: readonly number[]): Promise<Map<number, boolean>> {
  const t = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await db
    .select({ urunId: sr.urunId, sayildi: sql<boolean>`bool_or(${t.tur} = 'sayim' and not ${sr.sayilmadi} and ${ayniYer(b)})` })
    .from(sr)
    .innerJoin(t, eq(t.id, sr.belgeId))
    .where(
      and(
        inArray(sr.urunId, [...urunler]),
        eq(t.branchId, b.branchId),
        eq(t.durum, "uygulandi"),
        eq(t.egitim, egitim),
        gt(t.uygulandiAt, sonucAt),
        isNull(sr.uygulanmadi),
        eq(sr.kasadaYok, false),
        sql`${sr.karar} is distinct from 'ret'`,
        or(eq(sr.sayilmadi, false), eq(t.sayilmayanlar, "sifirla")),
      ),
    )
    .groupBy(sr.urunId);
  return new Map(rows.map((r) => [r.urunId, r.sayildi]));
}

/**
 * Belgenin yerinde, ondan önceki uygulanmış bir sayımda sayılmış ürünler (şubede aynı anda tek açık sayım olur: önceki sayım
 * numarasıyla bilinir). Denemenin sayımı da girer: satırın altında "sayıldı" diye o da yazılır
 */
async function onceSayilanlar(db: DB, b: Belge, urunler: readonly number[]): Promise<Set<number>> {
  const t = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await db
    .selectDistinct({ urunId: sr.urunId })
    .from(sr)
    .innerJoin(t, eq(t.id, sr.belgeId))
    .where(and(inArray(sr.urunId, [...urunler]), eq(sr.sayilmadi, false), eq(t.branchId, b.branchId), eq(t.tur, "sayim"), eq(t.durum, "uygulandi"), lt(t.id, b.id), ayniYer(b)));
  return new Set(rows.map((r) => r.urunId));
}

/**
 * Kasanın sonucundan önce onaylanan stok çıkışı ya da transferle Mağaza'dan çıkmış ürünler: eksi satıştan olmayabilir. Kasanın
 * uyguladığını henüz bildirmediği belge de girer
 */
async function belgeyleCikanlar(db: DB, b: Belge, sonucAt: Date, urunler: readonly number[]): Promise<Set<number>> {
  const t = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await db
    .selectDistinct({ urunId: sr.urunId })
    .from(sr)
    .innerJoin(t, eq(t.id, sr.belgeId))
    .where(and(inArray(sr.urunId, [...urunler]), isNull(sr.uygulanmadi), eq(t.branchId, b.branchId), inArray(t.tur, ["cikis", "transfer"]), isNull(t.depoId), inArray(t.durum, ["onaylandi", "uygulandi"]), lte(t.onaylandiAt, sonucAt)));
  return new Set(rows.map((r) => r.urunId));
}

const BILINMEYEN: SonrakiStok = { stok: null, sonraSayildi: false, onceSayildi: false, belgeyleCikti: false, denemeGecti: false };

/**
 * Ürünlerin belgenin yerinde, kasanın sonucundan sonraki stoğu: kasanın son gerçek özetinden; belge denemede girilmiş ve gerçek
 * olmamışsa denemenin özetinden. Özet sonuçtan eskiyse yalnız sonra uygulanan bir belgenin yenilediği ürünün stoğu okunur: eski
 * stok sonucun gördüğü satışları bilmez. Özette olmayan ürün, dağılımı bilinmeyen depo ve özeti olmayan mağaza bilinmez (null)
 */
async function bugunkuStok(db: DB, b: Belge, urunler: readonly number[]): Promise<(urunId: number) => SonrakiStok> {
  const { sonucAt } = b;
  if (!sonucAt) return () => BILINMEYEN;
  const egitim = b.egitim === true && b.gercekOlduAt === null;
  const [{ gercek, deneme }, islenen, onceki, cikan] = await Promise.all([stokOzeti(b.branchId, db), sonraIslenenler(db, b, sonucAt, egitim, urunler), onceSayilanlar(db, b, urunler), belgeyleCikanlar(db, b, sonucAt, urunler)]);
  const ozet = egitim ? deneme : gercek;
  const stok = ozet ? yerdekiStok(ozet, b.depoId) : () => null;
  const guncel = (id: number) => !!ozet && (ozet.an > sonucAt || (islenen.has(id) && ozet.updatedAt > sonucAt));
  // Kasa sonuçtan sonra gerçek özet gönderdiyse denemede değildir
  const denemeGecti = egitim && !!gercek && gercek.an > sonucAt;
  return (id) => ({ stok: guncel(id) ? stok(id) : null, sonraSayildi: islenen.get(id) ?? false, onceSayildi: onceki.has(id), belgeyleCikti: cikan.has(id), denemeGecti });
}

/** Özetteki ürünün bu yerdeki miktarı; bilinmiyorsa null */
export function yerdekiStok(ozet: typeof s.magazaStokOzetleri.$inferSelect, depoId: number | null): (urunId: number) => number | null {
  const toplam = ozet.bakiyeler;
  if (!toplam) return () => null;
  const dagilim = depoBakiyeleriOku(ozet.depoBakiyeleri);
  const yerde = new Map(yerBakiyeleri(toplam, dagilim, depoId));
  const bilinen = new Set(depoId === null || dagilim ? toplam.map(([id]) => id) : []);
  // Depo dağılımı yalnız sıfırdan farklı miktarları taşır
  return (id) => yerde.get(id) ?? (bilinen.has(id) ? 0 : null);
}

/** Sayfadaki sayılmayan satırların açıklamaları, ürün kimliğiyle; sayılmayan satır yoksa sorgu yok */
export async function sayilmayanNotlari(kisi: StokKisisi, belgeId: unknown, subeId: string, satirlar: readonly FarkSatiri[], db: DB = getDb()): Promise<Map<number, SatirNotu>> {
  const b = await sayimOku(db, kisi, belgeId, subeId);
  const sayilmayan = satirlar.filter((x) => x.sayilmadi);
  if (!sayilmayan.length) return new Map();
  const eksiler = sayilmayan.filter((x) => (x.beklenen ?? 0) < 0).map((x) => x.urunId);
  const [stok, baska, burada] = await Promise.all([eksiler.length ? bugunkuStok(db, b, eksiler) : () => BILINMEYEN, baskaSayimlardaki(db, b, sayilmayan.map((x) => x.urunId)), depoluMu(db, b.branchId)]);
  const belge = { durum: b.durum, sayilmayanlar: b.sayilmayanlar, gercekOldu: b.gercekOlduAt !== null, depoda: b.depoId !== null };
  return new Map(sayilmayan.map((x) => [x.urunId, { eksi: eksiNotu(belge, x, stok(x.urunId)), baska: baska.get(x.urunId) ?? [], burada }]));
}

// ---------------------------------------------------------------- İptal penceresi

export async function iptalOzeti(kisi: StokKisisi, belgeId: unknown, db: DB = getDb()): Promise<OkutmaOzeti> {
  const b = await sayimOku(db, kisi, belgeId);
  const o = s.magazaStokOkutmalari;
  const kod = sql`case when ${o.urunId} is null then ${okutmaKodu} end`;
  const net = db.select({ urunId: o.urunId, adet: sql<number>`sum(${o.adet})`.as("adet") }).from(o).where(eq(o.belgeId, b.id)).groupBy(o.urunId, kod).having(sql`sum(${o.adet}) > 0`).as("net");
  const [r] = await db
    .select({
      urun: sql<number>`count(${net.urunId})`.mapWith(Number),
      adet: sql<number>`coalesce(sum(${net.adet}) filter (where ${net.urunId} is not null), 0)`.mapWith(Number),
      bilinmeyen: sql<number>`count(*) filter (where ${net.urunId} is null)`.mapWith(Number),
    })
    .from(net);
  return r;
}

// ---------------------------------------------------------------- Unutulan okutma

const pgSayilar = (l: readonly number[]) => `{${l.join(",")}}`;

/**
 * Yerin yalnız bir kısmını sayan bölüm sayımları, saydıkları bölümlerle: öbür bölümdeki okutma onlarla sayılmış olmaz. `toplanan`: önceki
 * sayımların toplamaları, topladıkları sayımlarla: okutmaları yoktur, satırları yalnız o sayımların okutmalarının yerine geçer
 */
async function kismiSayimlar(db: DB, b: Belge, sayimlar: readonly number[]): Promise<{ kismi: { belge_id: number; bolumler: number[] }[]; toplanan: { belge_id: number; kaynak: number[] }[] }> {
  const t = s.magazaStokBelgeleri;
  const rows = sayimlar.length ? await db.select({ id: t.id, sb: t.sayimBolumleri }).from(t).where(and(inArray(t.id, [...sayimlar]), isNotNull(t.sayimBolumleri))) : [];
  const toplanan = rows.flatMap(({ id, sb }) => (sb!.toplanan ? [{ belge_id: id, kaynak: sb!.toplanan.map((x) => x.belge) }] : []));
  if (rows.length === toplanan.length) return { kismi: [], toplanan };
  const bolumler = await depolarinBolumleri(db, b.branchId, [b.depoId]);
  return { kismi: rows.flatMap(({ id, sb }) => (sb!.toplanan || tamamiMi(sb!, bolumler) ? [] : [{ belge_id: id, bolumler: hesabaGiren(sb!) }])), toplanan };
}

/**
 * Belgenin sayfasında yazılacak unutulan okutmalar (hangi sayımlara bakılacağı `unutulanAramasi`'nda); yoksa null. Ürün birkaç
 * iptal edilen sayımda okutulduysa bir kez, son okutulduğu sayımdaki adediyle. Bölüm sayımı yalnız saydığı bölümlerdeki okutmanın
 * yerine geçer. Yalnız bilgi: onayı durdurmaz, hiçbir şey yazmaz
 */
export async function unutulanOkutmalar(kisi: StokKisisi, belgeId: unknown, subeId: string, db: DB = getDb()): Promise<UnutulanOkutma | null> {
  const b = await sayimOku(db, kisi, belgeId, subeId);
  if (b.silindiAt) return null;
  // Stoğa girmeyen sayımın kendi sayfasında pencere yok: notu, ürünler sayılana dek kalır
  const sayimlar = await (stogaGirmedi(b.durum) ? sonrakiSayimlar(db, b) : yerinSayimlari(db, b));
  const kalan = await kalanlar(db, b.branchId, sayimlar);
  const arama = unutulanAramasi({ id: b.id, durum: b.durum as BelgeDurumu, tam: b.kapsam === "tam" }, sayimlar.map((x) => ({ ...x, denemedeKaldi: kalan.has(x.id) })));
  if (!arama) return null;
  const durum = new Map(sayimlar.map((x) => [x.id, x.durum]));
  const taninir = arama.sayan.filter((id) => kodSonradanTaninir(durum.get(id)!));
  const taninan = [...(await sonradanTaninan(db, b.branchId, [...arama.kaynak, ...taninir]))].map(([kod, urun_id]) => ({ kod, urun_id }));
  const sonraki = [...arama.sayan, ...arama.deneme];
  const { kismi, toplanan } = await kismiSayimlar(db, b, arama.sayan);
  const o = s.magazaStokOkutmalari;
  const u = s.perakendeUrunler;
  const rows = (await db.execute(sql`
    with taninan as (select kod, urun_id from jsonb_to_recordset(${JSON.stringify(taninan)}::text::jsonb) as t(kod text, urun_id int)),
    kismi as (select belge_id, bolumler from jsonb_to_recordset(${JSON.stringify(kismi)}::text::jsonb) as k(belge_id int, bolumler int[])),
    toplanan as (select belge_id, kaynak from jsonb_to_recordset(${JSON.stringify(toplanan)}::text::jsonb) as p(belge_id int, kaynak int[])),
    bolumde as (
      select ${o.belgeId} as belge_id, coalesce(${o.urunId}, t.urun_id) as urun_id,
             coalesce(coalesce(${o.urunId}, t.urun_id)::text, 'kod:' || ${okutmaKodu}) as anahtar, coalesce(${o.bolumId}, 0) as bolum, sum(${o.adet})::int as adet
      from ${o} left join taninan t on ${o.urunId} is null and t.kod = ${okutmaKodu}
      where ${o.belgeId} = any(${pgSayilar(arama.kaynak)}::int[])
      group by 1, 2, 3, 4
    ),
    net as materialized (
      select belge_id, urun_id, anahtar, sum(adet)::int as adet, array_agg(bolum) filter (where adet > 0) as bolumler
      from bolumde group by 1, 2, 3 having sum(adet) > 0
    ),
    sayilan as materialized (
      select x.belge_id, x.anahtar from (
        select ${o.belgeId} as belge_id, ${o.urunId}::text as anahtar, ${o.adet} as adet
        from ${o} where ${o.belgeId} = any(${pgSayilar(sonraki)}::int[]) and ${o.urunId} in (select n.urun_id from net n)
        union all
        select ${o.belgeId}, coalesce(t.urun_id::text, 'kod:' || ${okutmaKodu}), ${o.adet}
        from ${o} left join taninan t on t.kod = ${okutmaKodu} and ${o.belgeId} = any(${pgSayilar(taninir)}::int[])
        where ${o.belgeId} = any(${pgSayilar(sonraki)}::int[]) and ${o.urunId} is null
      ) x group by 1, 2 having sum(x.adet) > 0
    ),
    unutulan as (
      select distinct on (n.anahtar) n.belge_id, n.urun_id, n.adet,
             exists (select 1 from sayilan y where y.anahtar = n.anahtar and y.belge_id > n.belge_id) as deneme
      from net n
      where exists (
        select 1 from unnest(n.bolumler) x(bolum) where not exists (
          select 1 from sayilan y left join kismi k on k.belge_id = y.belge_id
          where y.anahtar = n.anahtar and y.belge_id > n.belge_id and y.belge_id = any(${pgSayilar(arama.sayan)}::int[]) and (k.belge_id is null or x.bolum = any(k.bolumler))
        ) and not exists (
          select 1 from toplanan p join magaza_stok_belge_satirlari r on r.belge_id = p.belge_id and r.urun_id = n.urun_id
          where n.belge_id = any(p.kaynak) and r.sayilan > 0 and not r.kasada_yok and r.karar is distinct from 'ret'
        )
      )
      order by n.anahtar, n.belge_id desc
    )
    select x.belge_id as "belgeId", x.urun_id as "urunId", x.adet as "adet", x.deneme as "deneme", ${u.ad} as "ad", ${u.barkod} as "barkod", ${u.nitelikler} as "nitelikler"
    from unutulan x left join ${u} on ${u.id} = x.urun_id
    order by ${u.ad}, x.urun_id
  `)) as unknown as { belgeId: number; urunId: number | null; adet: number; deneme: boolean; ad: string; barkod: string | null; nitelikler: UrunNiteligi[] }[];
  if (!rows.length) return null;
  const urunler = rows.filter((r) => r.urunId !== null);
  const kaynaklar = new Set(rows.map((r) => r.belgeId));
  const depolu = await depoluMu(db, b.branchId);
  // Unutulanlardan denemede kalan sayımda okutulmuş olan: cümle "sayılmadı" demez, denemeyi ayırır
  const deneme = { urun: urunler.some((r) => r.deneme), barkod: rows.some((r) => r.urunId === null && r.deneme) };
  return {
    urun: urunler.length,
    adet: urunler.reduce((n, r) => n + r.adet, 0),
    bilinmeyen: rows.length - urunler.length,
    ...(deneme.urun || deneme.barkod ? { deneme } : {}),
    satirlar: urunler.slice(0, UNUTULAN_SATIR_EN_COK).map((r) => ({ urunId: r.urunId!, ad: r.ad, nitelik: niteliklerOzeti(r.nitelikler), barkod: r.barkod, adet: r.adet })),
    kaynaklar: sayimlar.filter((x) => kaynaklar.has(x.id)).map((x) => ({ id: x.id, geriCekildi: x.durum === "geri_cekildi" })),
    // Sayımların hepsi belgenin yerinde
    ...(depolu ? { yer: sayimlar[0].yer } : {}),
  };
}
