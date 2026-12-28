import "server-only";

import { and, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { rafNotuOnerileriSec, type AdliBolum } from "@/lib/perakende/bolum-adi";
import type { BolumNumaralari } from "@/lib/perakende/bolum-numarasi";
import { depoUrunleri } from "@/lib/perakende/depo-bolumu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_ARSIVDE } from "@/lib/perakende/ic-depo";
import { magazaDagilimi } from "@/lib/perakende/magaza-bolumleri";
import { rafTarihi } from "@/lib/perakende/raf-yeri";
import { TAM_SAYIM_NOTU_MS, yerAnahtari, type SayilacakBolum, type SonTamSayim } from "@/lib/perakende/sayim-acma";
import { okutmaBarkodu, OKUTMAYA_ACIK_DURUMLAR } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { bolumSayimiMi, sayimaBolumKat } from "./bolum-sayimi";
import { bolumBakiyeleri, bolumBulYaDaEkle, depolarinBolumleri, depoMiktarlari, verilenNumaralar, type BulunanBolum } from "./depo-bolumu";
import { rafNotuAdlari } from "./raf-notlari";
import { ayrilanNumaralar } from "./sayim-topla";
import { barkodlariEsle, belgeKapisi, belgeKilitle, kisiKapisi, subeKapisi, type Exec, type StokKisisi } from "./stok-belgesi";
import { yeriKilitle, yerlerde, yerSubesiniKilitle, type Yer } from "./yer";

/**
 * Yerin (Mağaza ya da iç depo) kayıtlı bölüm adları sayım açarken ve sayarken (docs/MAGAZA-STOK.md › Bölüm adları): son sayım
 * günleri, eski raf notlarından öneriler, sayarken yazılan yeni ad ve Mağaza'nın bölümler sayfası. Sayana (`stok.say`) giden hiçbir
 * yanıtta adet yoktur
 */

const SAYIM_SONU = ["onaylandi", "uygulandi"] as const;
const b = s.magazaStokBelgeleri;
const o = s.magazaStokOkutmalari;
/** Sayımın bittiği an */
const sayimAni = sql<Date>`coalesce(${b.bittiAt}, ${b.onaylandiAt}, ${b.uygulandiAt})`;
const sayilmis = (subeId: string): SQL => and(eq(b.branchId, subeId), eq(b.tur, "sayim"), inArray(b.durum, [...SAYIM_SONU]), sql`${b.egitim} is distinct from true`)!;

/** Sayım günlerinin yazımı: şubenin yereli ve saat dilimi; `dil` adların sırası */
export interface Takvim {
  yerel: string;
  saatDilimi: string;
  dil: string;
}

/** Bölümlerin son sayımı (bölüm → epoch ms): bölüm sayımında sayılan, öbür sayımlarda okutulan; toplamada eski sayımın günü. Deneme sayımı sayılmaz */
async function sonSayimlar(db: Exec, subeId: string, bolumIds: readonly number[]): Promise<Map<number, number>> {
  if (!bolumIds.length) return new Map();
  const dizi = `{${bolumIds.join(",")}}`;
  const rows = (await db.execute(sql`
    select x.id, max(extract(epoch from x.an) * 1000)::float8 an from (
      select (e->>'id')::int id, case when ${b.sayimBolumleri} ? 'toplanan' then to_timestamp((e->>'bakildi')::float8 / 1000) else ${sayimAni} end an
        from ${b} cross join lateral jsonb_array_elements(${b.sayimBolumleri}->'bolumler') e
        where ${sayilmis(subeId)} and ${b.sayimBolumleri} is not null and e->>'durum' <> 'sayilmadi'
      union all
      select ${o.bolumId}, ${sayimAni}
        from ${o} join ${b} on ${b.id} = ${o.belgeId}
        where ${o.bolumId} = any(${dizi}::int[]) and ${sayilmis(subeId)} and ${b.sayimBolumleri} is null and ${o.geriAlinan} is null
          and not exists (select 1 from ${o} g where g.geri_alinan = ${o.id})
    ) x where x.id = any(${dizi}::int[]) and x.an is not null group by 1
  `)) as unknown as { id: number; an: number }[];
  return new Map(rows.map((r) => [r.id, Number(r.an)]));
}

/**
 * Stoğa yazılmadan kapanan toplamanın (iptal, geri çekme) bölümleri: eski sayımları hâlâ toplanabilir, hiç sayılmamış görünürlerse
 * başka bir yer için seçilir ve o sayımın adedi ezilirdi. Gün eski sayımınkidir
 */
async function toplanmayiBekleyenler(db: Exec, subeId: string, bolumIds: readonly number[]): Promise<Map<number, number>> {
  if (!bolumIds.length) return new Map();
  const rows = (await db.execute(sql`
    select (e->>'id')::int id, max((e->>'bakildi')::float8) an from ${b} cross join lateral jsonb_array_elements(${b.sayimBolumleri}->'bolumler') e
      where ${b.branchId} = ${subeId} and ${b.tur} = 'sayim' and ${b.durum} in ('iptal', 'geri_cekildi') and ${b.sayimBolumleri} ? 'toplanan' and (e->>'id')::int = any(${`{${bolumIds.join(",")}}`}::int[]) group by 1
  `)) as unknown as { id: number; an: number }[];
  return new Map(rows.map((r) => [r.id, Number(r.an)]));
}

/** Kişinin sayabileceği yerler: Mağaza her zaman, depolar yalnız İç depolar açıkken */
const yerlerOf = (sube: Parameters<typeof hasFeature>[0], depoIds: readonly number[]): Yer[] => [null, ...(hasFeature(sube, "icdepo") ? depoIds : [])];

/**
 * Sayım açarken seçilecek bölümler (`stok.say`), yer başına (`yerAnahtari`): arşivdekiler de, adları yazılınca geri önerilsin.
 * Bölümü olmayan yer yanıtta yoktur
 */
export async function sayilacakBolumler(kisi: StokKisisi, subeId: string, depoIds: readonly number[], t: Takvim, db: DB = getDb()): Promise<Record<string, SayilacakBolum[]>> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const l = await depolarinBolumleri(db, sube.id, yerlerOf(sube, depoIds), t.dil);
  const sonlar = await sonSayimlar(db, sube.id, l.map((x) => x.id));
  const bekleyen = await toplanmayiBekleyenler(db, sube.id, l.flatMap((x) => (sonlar.has(x.id) ? [] : [x.id])));
  const out: Record<string, SayilacakBolum[]> = {};
  for (const x of l) {
    const an = sonlar.get(x.id) ?? bekleyen.get(x.id) ?? null;
    (out[yerAnahtari(x.depoId)] ??= []).push({ id: x.id, ad: x.ad, ...(x.arsiv ? { arsiv: true } : {}), an, gun: an === null ? null : rafTarihi(new Date(an).toISOString(), t.yerel, t.saatDilimi) });
  }
  return out;
}

/**
 * Yerlerin bölüm numaraları (`stok.say`): verilmiş olanlar (arşivdekiler ve adı değişenler dahil) ve toplanmamış eski sayımlara
 * ayrılanlar. Ekran sıradakini bundan bulur (src/lib/perakende/bolum-numarasi.ts); her yer yanıttadır
 */
export async function bolumNumaralari(kisi: StokKisisi, subeId: string, depoIds: readonly number[], db: DB = getDb()): Promise<Record<string, BolumNumaralari>> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const yerler = yerlerOf(sube, depoIds);
  const [bolumler, ayrilan] = await Promise.all([verilenNumaralar(db, sube.id, yerler), ayrilanNumaralar(db, sube.id, yerler)]);
  return Object.fromEntries(yerler.map((yer) => [yerAnahtari(yer), { dolu: bolumler.get(yer) ?? [], ayrilan: ayrilan.get(yer) ?? [] }]));
}

/** Yerlerin son iki haftadaki en yeni tam sayımı (`stok.say`): yeni tam sayım onun yerine geçer */
export async function sonTamSayimlar(kisi: StokKisisi, subeId: string, depoIds: readonly number[], t: Takvim, db: DB = getDb()): Promise<Record<string, SonTamSayim>> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const rows = await db
    .select({ id: b.id, depoId: b.depoId, an: sql<string>`${sayimAni}::text` })
    .from(b)
    .where(and(sayilmis(sube.id), eq(b.kapsam, "tam"), yerlerde(b.depoId, yerlerOf(sube, depoIds)), gte(sayimAni, sql`${new Date(Date.now() - TAM_SAYIM_NOTU_MS).toISOString()}::timestamptz`)))
    .orderBy(sql`${sayimAni} desc`, sql`${b.id} desc`);
  const out: Record<string, SonTamSayim> = {};
  for (const r of rows) out[yerAnahtari(r.depoId)] ??= { id: r.id, gun: rafTarihi(new Date(r.an).toISOString(), t.yerel, t.saatDilimi) };
  return out;
}

export interface MagazaBolumleri {
  bolumler: { id: number; ad: string; arsiv: boolean; urun: number; adet: number; gun: string | null }[];
  /** Kasanın son gerçek özetinden; özet yoksa null. `bilinmeyen`: çıkan, hangi bölümden olduğu bilinmeyen */
  acik: { bilinmeyen: { urun: number; adet: number }; sayilmayan: { urun: number; adet: number } } | null;
}

/**
 * Mağaza'nın bölümleri sayfası (`stok.onay`): adetler stok özetinin bölüm süzgeciyle aynı kuraldan (`magazaDagilimi`). Özet yoksa
 * bölümlerin son sayımda bulunan adedi
 */
export async function magazaBolumleriniListele(kisi: StokKisisi, subeId: string, t: Takvim, db: DB = getDb()): Promise<MagazaBolumleri> {
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const [bolumler, stoklar, ozet] = await Promise.all([depolarinBolumleri(db, sube.id, [null], t.dil), bolumBakiyeleri(db, sube.id, { depoIds: [null] }), depoMiktarlari(db, sube.id, null)]);
  const sonlar = await sonSayimlar(db, sube.id, bolumler.map((x) => x.id));
  const stok = stoklar.get(null) ?? new Map<number, Map<number, number>>();
  const yeni = () => ({ urun: 0, adet: 0 });
  const toplam = new Map(bolumler.map((x) => [x.id, yeni()]));
  const acik = { bilinmeyen: yeni(), sayilmayan: yeni() };
  const ekle = (x: { urun: number; adet: number } | undefined, n: number) => {
    if (!x || !n) return;
    x.urun++;
    x.adet += n;
  };
  if (ozet)
    for (const [urunId, q] of depoUrunleri(ozet, stok)) {
      const d = magazaDagilimi(q, bolumler, stok.get(urunId));
      for (const x of d?.bolumler ?? []) ekle(toplam.get(x.id), x.miktar);
      if (d) ekle(d.acik > 0 ? acik.sayilmayan : acik.bilinmeyen, Math.abs(d.acik));
    }
  else for (const u of stok.values()) for (const [id, n] of u) ekle(toplam.get(id), n);
  return {
    bolumler: bolumler.map((x) => {
      const an = sonlar.get(x.id);
      return { id: x.id, ad: x.ad, arsiv: x.arsiv, ...toplam.get(x.id)!, gun: an === undefined ? null : rafTarihi(new Date(an).toISOString(), t.yerel, t.saatDilimi) };
    }),
    acik: ozet && bolumler.some((x) => !x.arsiv) ? acik : null,
  };
}

/** Mağaza'nın bölümü var mı, arşivdekiler dahil (`stok.onay`): sayım listesinin "Bölümler" bağlantısı */
export async function magazaBolumuVar(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<boolean> {
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const t = s.magazaDepoBolumleri;
  const [r] = await db.select({ id: t.id }).from(t).where(and(eq(t.branchId, sube.id), isNull(t.depoId))).limit(1);
  return !!r;
}

/** Yerde daha önce yazılmış raf notlarından bölüm olabilecek adlar (`stok.say`), yer başına */
export async function bolumOnerileri(kisi: StokKisisi, subeId: string, depoIds: readonly number[], db: DB = getDb()): Promise<Record<string, string[]>> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const yerler = yerlerOf(sube, depoIds);
  const bolumler = await depolarinBolumleri(db, sube.id, yerler);
  const out: Record<string, string[]> = {};
  for (const yer of yerler) {
    const l = rafNotuOnerileriSec(await rafNotuAdlari(db, sube.id, yer), bolumler.filter((x) => x.depoId === yer));
    if (l.length) out[yerAnahtari(yer)] = l;
  }
  return out;
}

/** Okutma ekranının adları (`stok.say`): yerin arşivdekiler dahil bölümleri ve bu sayımın notları dışında raf notlarından öneriler */
export async function sayimBolumAdlari(kisi: StokKisisi, subeId: string, yer: Yer, dil: string, db: DB = getDb()): Promise<{ adlar: AdliBolum[]; oneriler: string[] }> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const [adlar, notlar] = await Promise.all([depolarinBolumleri(db, sube.id, [yer], dil), rafNotuAdlari(db, sube.id, yer)]);
  return { adlar: adlar.map((x) => ({ id: x.id, ad: x.ad, ...(x.arsiv ? { arsiv: true } : {}) })), oneriler: rafNotuOnerileriSec(notlar, adlar) };
}

/**
 * Yeni bölüm adı (`stok.say`): sayım açarken ve sayarken. Aynı ad varsa odur, arşivdeyse geri gelir, yoksa eklenir; kaç kez
 * gelirse gelsin tek bölümdür. `belgeId`: süren sayım; bölüm sayımına ad da katılır. Barkod olarak bilinen kod ad olmaz
 */
export async function yeniBolumEkle(kisi: StokKisisi, subeId: string, yer: Yer, yazilan: string, belgeId: number | null = null, db: DB = getDb()): Promise<BulunanBolum> {
  kisiKapisi(kisi, "stok.say");
  const sube = belgeId === null ? await subeKapisi(db, kisi, subeId, true) : (await belgeKapisi(db, kisi, belgeId, true)).sube;
  if (sube.id !== subeId) throw new UserError(magazaHata.tr.belge.yok);
  return db.transaction(async (tx) => {
    await yerSubesiniKilitle(tx, sube.id, yer);
    const belge = belgeId === null ? null : await belgeKilitle(tx, belgeId, sube.id);
    if (belge && (belge.tur !== "sayim" || belge.depoId !== yer)) throw new UserError(magazaHata.tr.belge.yok);
    if (belge && !(OKUTMAYA_ACIK_DURUMLAR as readonly string[]).includes(belge.durum)) throw new UserError(magazaHata.tr.belge.kapali);
    if ((await yeriKilitle(tx, sube.id, yer)).arsivlendiAt) throw new UserError(DEPO_ARSIVDE);
    const kod = okutmaBarkodu(yazilan);
    const r = await bolumBulYaDaEkle(tx, kisi, sube.id, yer, yazilan, { barkod: kod !== null && (await barkodlariEsle(tx, sube.id, [kod])).size > 0, numarayla: true });
    if (belge && bolumSayimiMi(belge)) await sayimaBolumKat(tx, belge, kisi, [r]);
    return r;
  });
}
