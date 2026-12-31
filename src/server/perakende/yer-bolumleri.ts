import "server-only";

import { and, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { bolumNumarasi, numaraliBolum, type BolumNumaralari } from "@/lib/perakende/bolum-numarasi";
import { BOLUM_BU_ARADA, BOLUM_YOK, depoUrunleri, yeniBolumAlirMi } from "@/lib/perakende/depo-bolumu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_ARSIVDE } from "@/lib/perakende/ic-depo";
import { magazaDagilimi } from "@/lib/perakende/magaza-bolumleri";
import { rafTarihi } from "@/lib/perakende/raf-yeri";
import { TAM_SAYIM_NOTU_MS, yerAnahtari, type SayilacakBolum, type SonTamSayim } from "@/lib/perakende/sayim-acma";
import { okutmaBarkodu, OKUTMAYA_ACIK_DURUMLAR } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { bolumSayimiMi, sayimaBolumKat } from "./bolum-sayimi";
import { bolumBakiyeleri, bolumBulYaDaEkle, depolarinBolumleri, depoMiktarlari, subeDili, verilenNumaralar, type BulunanBolum } from "./depo-bolumu";
import { ayrilanNumaralar } from "./sayim-topla";
import { acilmisBelge, acmaIslemiOku, barkodlariEsle, belgeAc, belgeKapisi, belgeKilitle, kisiKapisi, subeKapisi, type Exec, type StokKisisi } from "./stok-belgesi";
import { yeriKilitle, yerlerde, yerSubesiniKilitle, type Yer } from "./yer";

/**
 * Yerin (Mağaza ya da iç depo) kayıtlı bölüm adları sayım açarken ve sayarken (docs/MAGAZA-STOK.md › Bölüm adları): son sayım
 * günleri, numaraları, eklenen yeni bölüm ve Mağaza'nın bölümler sayfası. Sayana (`stok.say`) giden hiçbir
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

/** Bölümler ekranının yerleri: Mağaza (id ve ad null), sonra depolar ada göre; `bolum` arşivde olmayan bölüm sayısı */
export interface BolumYeri {
  id: Yer;
  ad: string | null;
  arsiv: boolean;
  bolum: number;
}

/**
 * Bölümler ekranında seçilecek yerler (`stok.onay`): Mağaza her zaman, depolar yalnız İç depolar açıkken. Arşivdeki depo ekranda
 * yalnız kendisi açıkken görünür
 */
export async function bolumYerleri(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<BolumYeri[]> {
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const [t, d] = [s.magazaDepoBolumleri, s.magazaDepolari];
  const [sayilar, depolar] = await Promise.all([
    db.select({ depoId: t.depoId, n: sql<number>`count(*)::int` }).from(t).where(and(eq(t.branchId, sube.id), isNull(t.arsivlendiAt))).groupBy(t.depoId),
    hasFeature(sube, "icdepo") ? db.select({ id: d.id, ad: d.ad, arsivlendiAt: d.arsivlendiAt }).from(d).where(eq(d.branchId, sube.id)).orderBy(sql`lower(${d.ad})`, d.id) : [],
  ]);
  const say = new Map(sayilar.map((x) => [x.depoId, x.n]));
  return [{ id: null, ad: null, arsiv: false, bolum: say.get(null) ?? 0 }, ...depolar.map((x) => ({ id: x.id, ad: x.ad, arsiv: x.arsivlendiAt !== null, bolum: say.get(x.id) ?? 0 }))];
}

/** Mağaza'nın bölümü var mı, arşivdekiler dahil (`stok.onay`): sayım listesinin "Bölümler" bağlantısı */
export async function magazaBolumuVar(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<boolean> {
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const t = s.magazaDepoBolumleri;
  const [r] = await db.select({ id: t.id }).from(t).where(and(eq(t.branchId, sube.id), isNull(t.depoId))).limit(1);
  return !!r;
}

/**
 * Yeni bölüm (`stok.say`): sayımda ve iç depoya mal kabulde, belge açarken ya da okuturken seçilen "4. bölüm". Aynı ad ya da numara
 * varsa odur, arşivdeyse geri gelir, yoksa eklenir; kaç kez gelirse gelsin tek bölümdür. `belgeId`: süren belge; bölüm sayımına ad da katılır. Barkod olarak bilinen kod ad olmaz
 */
export async function yeniBolumEkle(kisi: StokKisisi, subeId: string, yer: Yer, yazilan: string, belgeId: number | null = null, db: DB = getDb()): Promise<BulunanBolum> {
  kisiKapisi(kisi, "stok.say");
  const sube = belgeId === null ? await subeKapisi(db, kisi, subeId, true) : (await belgeKapisi(db, kisi, belgeId, true)).sube;
  if (sube.id !== subeId) throw new UserError(magazaHata.tr.belge.yok);
  return db.transaction(async (tx) => {
    await yerSubesiniKilitle(tx, sube.id, yer);
    const belge = belgeId === null ? null : await belgeKilitle(tx, belgeId, sube.id);
    if (belge && (!yeniBolumAlirMi(belge) || belge.depoId !== yer)) throw new UserError(magazaHata.tr.belge.yok);
    if (belge && !(OKUTMAYA_ACIK_DURUMLAR as readonly string[]).includes(belge.durum)) throw new UserError(magazaHata.tr.belge.kapali);
    if ((await yeriKilitle(tx, sube.id, yer)).arsivlendiAt) throw new UserError(DEPO_ARSIVDE);
    const kod = okutmaBarkodu(yazilan);
    const r = await bolumBulYaDaEkle(tx, kisi, sube.id, yer, yazilan, { barkod: kod !== null && (await barkodlariEsle(tx, sube.id, [kod])).size > 0, numarayla: true });
    if (belge && bolumSayimiMi(belge)) await sayimaBolumKat(tx, belge, kisi, [r]);
    return r;
  });
}

/**
 * Bölüm sayımı, açarken seçilen yeni bölümleriyle (numara; adını sistem verir): hepsi tek işlemdedir, sayım açılamazsa bölüm de
 * kalmaz. Numara bu arada verildiyse sayım açılmaz: form onu boş bir bölüm sanıyordu, sayılsaydı başkasının saydığı değişirdi.
 * Dönen `bolumler`: kayıtlılar, sonra yeniler numara sırasıyla. `islem`: `belgeAc`'taki gibi; bölümler de ilk istekte açılanlardır
 */
export async function yeniBolumluSayimAc(kisi: StokKisisi, subeId: string, girdi: { depo: Yer; bolumler: readonly number[]; yeni: readonly number[] }, db: DB = getDb(), islem?: string | null): Promise<{ id: number; bolumler: number[] }> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, true);
  const yeni = [...new Set(girdi.yeni)].sort((x, y) => x - y);
  if (!yeni.length || yeni.length !== girdi.yeni.length || yeni.some((n) => bolumNumarasi(numaraliBolum("tr", n)) !== n)) throw new UserError(BOLUM_YOK);
  const no = acmaIslemiOku(islem);
  return db.transaction(async (tx) => {
    // Bölümlerden önce: yinelenen istek numaraları dolu görür, "bu arada açıldı" derdi
    const acilmis = await acilmisBelge(tx, kisi, sube.id, "sayim", no);
    if (acilmis) return { id: acilmis.id, bolumler: acilmis.sayimBolumleri?.bolumler.map((x) => x.id) ?? [] };
    await yerSubesiniKilitle(tx, sube.id, girdi.depo);
    if ((await yeriKilitle(tx, sube.id, girdi.depo)).arsivlendiAt) throw new UserError(DEPO_ARSIVDE);
    const dil = await subeDili(tx, sube.id);
    const bolumler = [...girdi.bolumler];
    for (const n of yeni) {
      const r = await bolumBulYaDaEkle(tx, kisi, sube.id, girdi.depo, numaraliBolum(dil, n), { numarayla: true });
      if (r.durum !== "eklendi") throw new UserError(BOLUM_BU_ARADA);
      bolumler.push(r.id);
    }
    const { id } = await belgeAc(kisi, sube.id, { tur: "sayim", kapsam: "bolum", bolumler, ...(girdi.depo === null ? {} : { depo: girdi.depo }) }, tx as unknown as DB, no);
    return { id, bolumler };
  });
}
