import "server-only";

import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { bolumBakiyesi, depoBolumDagilimi, depoUrunleri, type BolumPayi, type BolumSuzgeci } from "@/lib/perakende/depo-bolumu";
import {
  DEPO_ACIK_BELGE,
  DEPO_AD_VAR,
  DEPO_ARSIVDE,
  DEPO_COK,
  DEPO_DOLU,
  DEPO_EN_COK,
  DEPO_KAPALI,
  DEPO_KOD_VAR,
  DEPO_YETKI_YOK,
  DEPO_YOK,
  depoAdlariAyni,
  depoBakiyeleriOku,
  depoKaydetSemasi,
  yerBakiyeleri,
  type YerSecimi,
} from "@/lib/perakende/ic-depo";
import { magazaBolumBakiyesi, magazaDagilimi, type MagazaDagilimi } from "@/lib/perakende/magaza-bolumleri";
import { belgeSemaHatasi, type BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import { depoSeviyede } from "@/lib/perakende/stok-kasa";
import { can } from "@/lib/roles";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { bolumBakiyeleri, depolarinBolumleri } from "./depo-bolumu";
import { rafIsaretiniOynat } from "./raf-yeri";
import { gecmiseYaz, kasaStokDestegi, kisiKapisi, subeKapisi, subeKilitle, tekilIhlali, type Exec, type StokKisisi, type Tx } from "./stok-belgesi";

/**
 * Mağazanın iç depolarının veri katmanı (docs/MAGAZA-STOK.md › İç depolar ve depo transferi): liste, belge açarken seçilecek
 * depolar, ekleme ve düzenleme, arşiv ve arşivden çıkarma; stok belgesinin veri katmanı (src/server/perakende/stok-belgesi.ts)
 * belgenin depolarını buradan kilitler ve adlarını buradan okur. Depo tablosuna yazan tek yer.
 *
 * Kapı: depoları yalnız `stok.onay` sahibi (yönetici, müdür) görür ve düzenler; belge açarken seçilecekleri sayan da (`stok.say`)
 * alır ama miktar görmez (kör sayım). Şube kapısı stok belgesininki (perakende, stok açık, "Tümü" değil, müdür kendi şubesi);
 * yazımda ayrıca İç depolar özelliği açık olmalı. Kasanın seviyesi depo açmayı durdurmaz (depolar kasa güncellenmeden de
 * adlandırılır), yalnız seçimleri boşaltır.
 *
 * Her yazım tek işlemdir; kilit sırası şube satırı (`for share`; ekleme kolunda sayı sınırı için `for update`) → belge satırı →
 * depo satırı → danışma kilidi. Satır silinmez: kullanılmayan depo arşivlenir (içinde stok ya da açık belgesi yokken). Adı ya da
 * arşivi değişen depo, kasaya giden son bilinen yeri de değiştirir: işlemden sonra menü işareti oynar (raf-yeri.ts).
 */

const KIMLIK_EN_COK = 2_147_483_647;

/** Arşivi durduran açık belgelerin durumları (sayılıyor, kasada, incelemede, taslak, onaylandı) */
export const ACIK_BELGE_DURUMLARI = ["sayiliyor", "kasada", "incelemede", "taslak", "onaylandi"] as const satisfies readonly BelgeDurumu[];

function kimlikGecerli(id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && id >= 1 && id <= KIMLIK_EN_COK;
}

/** Depoları düzenleyen ve tam listeyi gören kişi: `stok.onay` (yönetici, müdür); şubesiz müdür reddedilir */
function depoYetkisi(kisi: StokKisisi): void {
  if (!can(kisi.role, "stok.onay")) throw new UserError(DEPO_YETKI_YOK);
  kisiKapisi(kisi, "stok.onay");
}

export interface DepoSatiri {
  id: number;
  ad: string;
  kod: string | null;
  not: string | null;
  arsiv: boolean;
  /** Kasanın son gerçek özetinde bu depoda sıfırdan farklı ürün sayısı ve toplam adet; kasa dağılımı bildirmediyse null */
  urun: number | null;
  adet: number | null;
}

/** Şubenin bütün depoları (arşivdekiler dahil), ada göre; yetkiliye kasanın son gerçek özetinden ürün ve adet sayısıyla */
export async function depolariListele(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<DepoSatiri[]> {
  depoYetkisi(kisi);
  const sube = await subeKapisi(db, kisi, subeId, false);
  const t = s.magazaDepolari;
  const o = s.magazaStokOzetleri;
  const [rows, [oz]] = await Promise.all([
    db.select().from(t).where(eq(t.branchId, sube.id)).orderBy(asc(sql`lower(${t.ad})`), asc(t.id)),
    db.select({ depoBakiyeleri: o.depoBakiyeleri }).from(o).where(and(eq(o.branchId, sube.id), eq(o.egitim, false))),
  ]);
  const dagilim = depoBakiyeleriOku(oz?.depoBakiyeleri);
  const sayi = new Map<number, { urun: number; adet: number }>();
  for (const [depo, , q] of dagilim ?? []) {
    if (q === 0) continue;
    const x = sayi.get(depo) ?? { urun: 0, adet: 0 };
    x.urun += 1;
    x.adet += q;
    sayi.set(depo, x);
  }
  return rows.map((r) => ({
    id: r.id,
    ad: r.ad,
    kod: r.kod,
    not: r.not,
    arsiv: r.arsivlendiAt !== null,
    urun: dagilim ? (sayi.get(r.id)?.urun ?? 0) : null,
    adet: dagilim ? (sayi.get(r.id)?.adet ?? 0) : null,
  }));
}

/**
 * Belge açarken seçilecek depolar (`stok.say`): arşivde olmayanlar, ada göre; miktar YOK (kör sayım). İç depolar kapalıysa ya
 * da kasanın son bildirdiği seviye depoları bilmiyorsa boş: ekran yer seçimini hiç çizmez
 */
export async function depoSecenekleri(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<{ id: number; ad: string }[]> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  if (!hasFeature(sube, "icdepo")) return [];
  if (!depoSeviyede((await kasaStokDestegi(sube.id, db)).seviye)) return [];
  const t = s.magazaDepolari;
  return db
    .select({ id: t.id, ad: t.ad })
    .from(t)
    .where(and(eq(t.branchId, sube.id), isNull(t.arsivlendiAt)))
    .orderBy(asc(sql`lower(${t.ad})`), asc(t.id));
}

/** Şubenin depolarının adları (arşivdekiler dahil): belge başlıkları ve işlem geçmişi için. Kapısız, yalnız sunucu içi */
export async function depoAdlari(db: Exec, subeId: string): Promise<Map<number, string>> {
  const t = s.magazaDepolari;
  return new Map((await db.select({ id: t.id, ad: t.ad }).from(t).where(eq(t.branchId, subeId))).map((r) => [r.id, r.ad]));
}

/** Stok özetinin ve Ürün bul'un depoları (ada göre); miktar yok */
export type OzetDeposu = { id: number; ad: string; arsiv: boolean };

/**
 * Stok özetinin yer seçimi ve Ürün bul'un dağılımı için şubenin depoları, ada göre: yalnız İç depolar açık ve özet depo
 * dağılımını biliyorken (`depo_bakiyeleri` NULL değil). Arşivdeki depo yalnız özette sıfırdan farklı kaydı varsa (özet bayat
 * olabilir: arşiv boş depoyu ister) ya da bölümlerinde stok görünüyorsa. `bolumsuz` (deneme stoğu bölümlere ayrılmaz): bölümlerin
 * defterine bakılmaz. Değilse ya da gösterilecek depo yoksa null. Kapısız, sunucu içi: çağıranın kapısı geçilmiştir
 */
export async function ozetDepolari(db: Exec, sube: Parameters<typeof hasFeature>[0], depoBakiyeleri: readonly (readonly [number, number, number])[] | null, secenek: { bolumsuz?: boolean } = {}): Promise<OzetDeposu[] | null> {
  if (!depoBakiyeleri || !hasFeature(sube, "icdepo")) return null;
  const kayitli = new Set(depoBakiyeleri.filter(([, , q]) => q !== 0).map(([depo]) => depo));
  const t = s.magazaDepolari;
  const rows = await db
    .select({ id: t.id, ad: t.ad, arsivlendiAt: t.arsivlendiAt })
    .from(t)
    .where(eq(t.branchId, sube.id))
    .orderBy(asc(sql`lower(${t.ad})`), asc(t.id));
  // Özet sıfır miktarı saklamaz: arşivdeki deponun bölümlerinde kalan stok da görünür
  const belirsiz = secenek.bolumsuz ? [] : rows.filter((r) => r.arsivlendiAt !== null && !kayitli.has(r.id)).map((r) => r.id);
  if (belirsiz.length) for (const id of (await bolumBakiyeleri(db, sube.id, { depoIds: belirsiz })).keys()) kayitli.add(id!);
  const out = rows.filter((r) => r.arsivlendiAt === null || kayitli.has(r.id)).map((r) => ({ id: r.id, ad: r.ad, arsiv: r.arsivlendiAt !== null }));
  return out.length ? out : null;
}

/**
 * Stok özetinin gösterilen yeri ve o yerin bakiyeleri (docs/MAGAZA-STOK.md › İç depolar ve depo transferi). Girdi gösterilen
 * özetin toplamları (`bakiyeleriOku`) ve ham depo dağılımı (özet yoksa `undefined`). İstenen yer (Tümü, Mağaza ya da depo) yalnız
 * yer seçimi varken (`ozetDepolari`) ve depo listedeyse geçerli; değilse Tümü. Bakiyeler `yerBakiyeleri` ile: Tümü toplam,
 * Mağaza toplam − Σ depolar, depo yalnız kendi kaydı. `yerler` Mağaza (`id: null`) ve depolar; seçim yoksa boş.
 *
 * Bölümü olan depo seçiliyken `bolum` (docs/MAGAZA-STOK.md › Depo bölümleri): bakiyeler bölüm defteriyle birleşir (özet sıfır
 * miktarı saklamaz; bölümünde stok görünen ürün 0 ile listededir), seçilen bölümde yalnız o bölümün miktarları. `paylar` ürünün
 * bölümlere dağılımı (bölüm seçiliyken boş). Deneme özetinde bölüm yoktur. Mağaza'nın etkin bölümü varsa Mağaza seçiliyken ve yer
 * seçimi olmayan mağazada bölüm yine vardır (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri)
 */
export async function ozetYeri(
  db: Exec,
  sube: Parameters<typeof hasFeature>[0],
  toplam: [number, number][],
  depoBakiyeleri: unknown,
  istenen: "tumu" | YerSecimi = "tumu",
  secenek: { bolum?: BolumSuzgeci; deneme?: boolean; dil?: string } = {},
): Promise<{ yer: "tumu" | YerSecimi; yerler: { id: number | null; ad: string; arsiv: boolean }[]; bakiyeler: [number, number][]; bolum?: OzetBolumleri }> {
  const dagilim = depoBakiyeleriOku(depoBakiyeleri);
  const depolar = await ozetDepolari(db, sube, dagilim);
  const yer: "tumu" | YerSecimi = depolar && (istenen === null || (typeof istenen === "number" && depolar.some((d) => d.id === istenen))) ? istenen : "tumu";
  const sonuc = depolar ? { yer, yerler: [{ id: null, ad: "Mağaza", arsiv: false }, ...depolar], bakiyeler: yerBakiyeleri(toplam, dagilim, yer) } : { yer, yerler: [], bakiyeler: toplam };
  // Yer seçimi olmayan mağazada her şey Mağaza'dadır
  if (yer === "tumu" && depolar) return sonuc;
  const bolumler = await depolarinBolumleri(db, sube.id, [typeof yer === "number" ? yer : null], secenek.dil);
  if (typeof yer === "number" ? !bolumler.length : bolumler.every((b) => b.arsiv)) return sonuc;
  if (secenek.deneme) return { ...sonuc, bolum: { deneme: true, secili: "tumu", bolumler: [], paylar: () => [] } };
  if (typeof yer !== "number") return { ...sonuc, ...(await magazaBolumleri(db, sube.id, bolumler, sonuc.bakiyeler, secenek.bolum)) };
  const stok = (await bolumBakiyeleri(db, sube.id, { depoIds: [yer] })).get(yer) ?? new Map<number, Map<number, number>>();
  const dolu = new Set([...stok.values()].flatMap((x) => [...x.keys()]));
  const gorunen = bolumler.filter((b) => !b.arsiv || dolu.has(b.id)).map((b) => ({ id: b.id, ad: b.ad, arsiv: b.arsiv }));
  if (!gorunen.length) return sonuc;
  const bakiyeler = depoUrunleri(sonuc.bakiyeler, stok);
  const secili = secenek.bolum === null || gorunen.some((b) => b.id === secenek.bolum) ? secenek.bolum! : "tumu";
  if (secili !== "tumu") return { ...sonuc, bakiyeler: bolumBakiyesi(bakiyeler, stok, secili), bolum: { secili, bolumler: gorunen, paylar: () => [] } };
  return { ...sonuc, bakiyeler, bolum: { secili, bolumler: gorunen, paylar: (urunId, miktar) => depoBolumDagilimi(miktar, gorunen, stok.get(urunId)) } };
}

/** Mağaza'nın bölümleriyle stok özeti: `bolum` null henüz bir bölümde sayılmayanlardır */
async function magazaBolumleri(db: Exec, subeId: string, bolumler: readonly { id: number; ad: string; arsiv: boolean }[], bakiyeler: [number, number][], istenen: BolumSuzgeci = "tumu"): Promise<{ bakiyeler: [number, number][]; bolum: OzetBolumleri }> {
  const stok = (await bolumBakiyeleri(db, subeId, { depoIds: [null] })).get(null) ?? new Map<number, Map<number, number>>();
  const magaza = (urunId: number, miktar: number) => magazaDagilimi(miktar, bolumler, stok.get(urunId));
  const hepsi = depoUrunleri(bakiyeler, stok);
  const gorunen = bolumler.filter((b) => !b.arsiv).map(({ id, ad, arsiv }) => ({ id, ad, arsiv }));
  const secili = istenen === null || gorunen.some((b) => b.id === istenen) ? istenen : "tumu";
  if (secili === "tumu") return { bakiyeler: hepsi, bolum: { secili, bolumler: gorunen, paylar: () => [], magaza } };
  return { bakiyeler: magazaBolumBakiyesi(hepsi, secili, magaza), bolum: { secili, bolumler: gorunen, paylar: () => [], magaza: () => null } };
}

/** Seçilen yerin bölümleri (stok özeti); deneme özetinde liste boş ve `deneme` */
export interface OzetBolumleri {
  secili: BolumSuzgeci;
  bolumler: { id: number; ad: string; arsiv: boolean }[];
  paylar: (urunId: number, miktar: number) => BolumPayi[];
  /** Yalnız Mağaza'da: miktarın bölümlerin son sayımıyla dağılımı */
  magaza?: (urunId: number, miktar: number) => MagazaDagilimi | null;
  deneme?: true;
}

/**
 * Sayım belgesinin sayılan yeri (sayımın ekranındaki rozet; null: Mağaza): `stok.say`, şube kapısı. Başka şubenin belgesi ya da
 * bulunmayan belge null (sayfanın kendi başlık okuması "bulunamadı" der). Miktar yok
 */
export async function sayimYeri(kisi: StokKisisi, subeId: string, belgeId: number, db: DB = getDb()): Promise<{ id: number; ad: string } | null> {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const b = s.magazaStokBelgeleri;
  const t = s.magazaDepolari;
  const [r] = await db
    .select({ id: t.id, ad: t.ad })
    .from(b)
    .innerJoin(t, eq(t.id, b.depoId))
    .where(and(eq(b.id, belgeId), eq(b.branchId, sube.id), eq(t.branchId, sube.id)))
    .limit(1);
  return r ?? null;
}

/**
 * Belgenin depolarını işlemin içinde paylaşımlı kilitler (`for share`; kilit sırası şube → belge → depo → danışma kilidi):
 * şubenin deposu değilse `DEPO_YOK`, arşivdeyse `DEPO_ARSIVDE`. Arşivle yarışta ya belge arşivi görür ya arşiv açık belgeyi.
 * Adları döner (kimliğe göre)
 */
export async function belgeDepolariniKilitle(tx: Tx, subeId: string, ids: readonly (number | null | undefined)[]): Promise<Map<number, string>> {
  const liste = [...new Set(ids.filter((x): x is number => x != null))].sort((a, b) => a - b);
  if (!liste.length) return new Map();
  if (!liste.every(kimlikGecerli)) throw new UserError(DEPO_YOK);
  const t = s.magazaDepolari;
  const rows = await tx
    .select({ id: t.id, ad: t.ad, arsiv: t.arsivlendiAt })
    .from(t)
    .where(and(eq(t.branchId, subeId), inArray(t.id, liste)))
    .orderBy(asc(t.id))
    .for("share");
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const id of liste) {
    const r = byId.get(id);
    if (!r) throw new UserError(DEPO_YOK);
    if (r.arsiv) throw new UserError(DEPO_ARSIVDE);
  }
  return new Map(rows.map((r) => [r.id, r.ad]));
}

/** Yazım kapısı: yetkili, şube yazılabilir, İç depolar açık */
export async function yazimKapisi(db: DB, kisi: StokKisisi, subeId: string) {
  depoYetkisi(kisi);
  const sube = await subeKapisi(db, kisi, subeId, true);
  if (!hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
  return sube;
}

/** İşlemin içinde şubenin kuralları yeniden (özellik o arada kapatılmış olabilir) */
export async function subeyiKilitle(tx: Tx, subeId: string, kilit: "share" | "update" = "share"): Promise<void> {
  const sube = await subeKilitle(tx, subeId, kilit);
  if (!hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
}

/**
 * Şubenin depo adı kilidi (danışma kilidi, işlem sonuna dek; kilit sırasında en sonda): ad denetimi ve yazımı şubede sırayla
 * işler. Ekleme şube satırının yazım kilidiyle zaten sıradadır ama iki deponun eşzamanlı yeniden adlandırılması yalnız
 * paylaşımlı şube kilidi alır; veritabanının `lower(ad)` dizini de Türkçe I/ı'yı ve (yerel ayar C ise) ASCII dışı harfleri
 * yakalamaz. Kilit olmasa ikisi de öbürünün eski adını okur, adları yalnız büyük-küçük harfle ayrılan iki depo kalır
 */
export async function adKilidi(tx: Tx, subeId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(4602, hashtext(${subeId}))`);
}

/** Depo satırı kilitli (`for update`); şubenin değilse `DEPO_YOK` */
export async function depoKilitle(tx: Tx, subeId: string, id: unknown) {
  if (!kimlikGecerli(id)) throw new UserError(DEPO_YOK);
  const t = s.magazaDepolari;
  const [r] = await tx.select().from(t).where(and(eq(t.id, id), eq(t.branchId, subeId))).for("update");
  if (!r) throw new UserError(DEPO_YOK);
  return r;
}

export interface KaydedilenDepo {
  id: number;
  ad: string;
  kod: string | null;
  not: string | null;
  arsiv: boolean;
}

/**
 * Depo ekle (`id` yok) ya da adını, kodunu, notunu güncelle. Ad şubede büyük-küçük harf ayrımsız tekil (arşivdekiler dahil),
 * "Mağaza" ayrılmış; kod tekil; bir mağazada en çok 50 depo (arşiv dahil; sınır şube satırının yazım kilidi altında sayılır).
 * Ad ve kod denetimi şubenin ad kilidi (`adKilidi`) altında sırayla işler; veritabanının tekil dizinleri yedektir: ihlal aynı
 * cümleye çevrilir
 */
export async function depoKaydet(kisi: StokKisisi, subeId: string, girdi: unknown, db: DB = getDb()): Promise<KaydedilenDepo> {
  const sube = await yazimKapisi(db, kisi, subeId);
  const p = depoKaydetSemasi.safeParse(girdi);
  if (!p.success) throw new UserError(belgeSemaHatasi(p.error));
  const d = p.data;
  const t = s.magazaDepolari;
  let adDegisti = false;
  try {
    const depo = await db.transaction(async (tx) => {
      // Şubenin bütün depo adları (en çok 50, arşiv dahil) uygulamada karşılaştırılır: yerel ayardan bağımsız
      const ayniAd = async (haric?: number) =>
        (await tx.select({ id: t.id, ad: t.ad }).from(t).where(eq(t.branchId, sube.id))).filter((x) => x.id !== haric && depoAdlariAyni(x.ad, d.ad));
      const ayniKod = (haric?: number) =>
        d.kod
          ? tx
              .select({ id: t.id })
              .from(t)
              .where(and(eq(t.branchId, sube.id), eq(t.kod, d.kod), haric ? ne(t.id, haric) : undefined))
              .limit(1)
          : Promise.resolve([]);
      if (d.id == null) {
        await subeyiKilitle(tx, sube.id, "update");
        const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(t).where(eq(t.branchId, sube.id));
        if (Number(n) >= DEPO_EN_COK) throw new UserError(DEPO_COK);
        await adKilidi(tx, sube.id);
        if ((await ayniAd()).length) throw new UserError(DEPO_AD_VAR);
        if ((await ayniKod()).length) throw new UserError(DEPO_KOD_VAR);
        const [r] = await tx.insert(t).values({ branchId: sube.id, ad: d.ad, kod: d.kod, not: d.not, olusturanId: kisi.id, guncelleyenId: kisi.id }).returning();
        await gecmiseYaz(tx, kisi, sube.id, "Depo eklendi", `${r.ad}${r.kod ? ` (${r.kod})` : ""}`);
        return { id: r.id, ad: r.ad, kod: r.kod, not: r.not, arsiv: r.arsivlendiAt !== null };
      }
      await subeyiKilitle(tx, sube.id);
      const eski = await depoKilitle(tx, sube.id, d.id);
      await adKilidi(tx, sube.id);
      if ((await ayniAd(eski.id)).length) throw new UserError(DEPO_AD_VAR);
      if ((await ayniKod(eski.id)).length) throw new UserError(DEPO_KOD_VAR);
      const degisen = [eski.ad !== d.ad ? "ad" : null, eski.kod !== d.kod ? "kod" : null, eski.not !== d.not ? "not" : null].filter((x): x is string => !!x);
      if (!degisen.length) return { id: eski.id, ad: eski.ad, kod: eski.kod, not: eski.not, arsiv: eski.arsivlendiAt !== null };
      const [r] = await tx.update(t).set({ ad: d.ad, kod: d.kod, not: d.not, guncelleyenId: kisi.id, updatedAt: new Date() }).where(eq(t.id, eski.id)).returning();
      await gecmiseYaz(tx, kisi, sube.id, "Depo güncellendi", `${r.ad}: ${degisen.join(", ")}${eski.ad !== r.ad ? ` (önceki adı ${eski.ad})` : ""}`);
      adDegisti = eski.ad !== r.ad;
      return { id: r.id, ad: r.ad, kod: r.kod, not: r.not, arsiv: r.arsivlendiAt !== null };
    });
    if (adDegisti) rafIsaretiniOynat(db, sube.id);
    return depo;
  } catch (e) {
    if (e instanceof UserError) throw e;
    const ihlal = tekilIhlali(e);
    if (ihlal?.includes("magaza_depolari_ad")) throw new UserError(DEPO_AD_VAR);
    if (ihlal?.includes("magaza_depolari_kod")) throw new UserError(DEPO_KOD_VAR);
    throw e;
  }
}

/**
 * Depoyu arşivle: yeni belgede seçilmez, geçmiş belgelerde adı görünür. Kasanın son GERÇEK özetinde bu depoda sıfırdan farklı
 * miktar varsa (`DEPO_DOLU`) ya da depoyu kaynak veya hedef olarak kullanan açık belge varsa (`DEPO_ACIK_BELGE`) arşivlenmez.
 * Kasa depo dağılımını hiç bildirmediyse (özet ya da dağılım yok) stok engeli geçer. Arşivdeki depoda bir şey yapmaz
 */
export async function depoArsivle(kisi: StokKisisi, subeId: string, id: unknown, db: DB = getDb()): Promise<KaydedilenDepo> {
  const sube = await yazimKapisi(db, kisi, subeId);
  let degisti = false;
  const depo = await db.transaction(async (tx) => {
    await subeyiKilitle(tx, sube.id);
    const r = await depoKilitle(tx, sube.id, id);
    if (r.arsivlendiAt) return { id: r.id, ad: r.ad, kod: r.kod, not: r.not, arsiv: true };
    const o = s.magazaStokOzetleri;
    const [oz] = await tx.select({ depoBakiyeleri: o.depoBakiyeleri }).from(o).where(and(eq(o.branchId, sube.id), eq(o.egitim, false)));
    if ((depoBakiyeleriOku(oz?.depoBakiyeleri) ?? []).some(([depo, , q]) => depo === r.id && q !== 0)) throw new UserError(DEPO_DOLU);
    const b = s.magazaStokBelgeleri;
    const [acik] = await tx
      .select({ id: b.id })
      .from(b)
      .where(and(eq(b.branchId, sube.id), or(eq(b.depoId, r.id), eq(b.hedefDepoId, r.id)), inArray(b.durum, [...ACIK_BELGE_DURUMLARI])))
      .limit(1);
    if (acik) throw new UserError(DEPO_ACIK_BELGE);
    const an = new Date();
    await tx.update(s.magazaDepolari).set({ arsivlendiAt: an, guncelleyenId: kisi.id, updatedAt: an }).where(eq(s.magazaDepolari.id, r.id));
    await gecmiseYaz(tx, kisi, sube.id, "Depo arşivlendi", r.ad);
    degisti = true;
    return { id: r.id, ad: r.ad, kod: r.kod, not: r.not, arsiv: true };
  });
  if (degisti) rafIsaretiniOynat(db, sube.id);
  return depo;
}

/** Depoyu arşivden çıkar: yeniden seçilebilir. Arşivde olmayan depoda bir şey yapmaz */
export async function depoGeriAl(kisi: StokKisisi, subeId: string, id: unknown, db: DB = getDb()): Promise<KaydedilenDepo> {
  const sube = await yazimKapisi(db, kisi, subeId);
  let degisti = false;
  const depo = await db.transaction(async (tx) => {
    await subeyiKilitle(tx, sube.id);
    const r = await depoKilitle(tx, sube.id, id);
    if (!r.arsivlendiAt) return { id: r.id, ad: r.ad, kod: r.kod, not: r.not, arsiv: false };
    await tx.update(s.magazaDepolari).set({ arsivlendiAt: null, guncelleyenId: kisi.id, updatedAt: new Date() }).where(eq(s.magazaDepolari.id, r.id));
    await gecmiseYaz(tx, kisi, sube.id, "Depo arşivden çıkarıldı", r.ad);
    degisti = true;
    return { id: r.id, ad: r.ad, kod: r.kod, not: r.not, arsiv: false };
  });
  if (degisti) rafIsaretiniOynat(db, sube.id);
  return depo;
}
