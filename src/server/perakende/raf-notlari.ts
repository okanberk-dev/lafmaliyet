import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { hasFeature } from "@/lib/branch-features";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_KAPALI, depoBakiyeleriOku, yerBakiyeleri } from "@/lib/perakende/ic-depo";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { rafDugmeleri } from "@/lib/perakende/raf-notu";
import { rafAnahtari, raflariSinirla, raflarAyni, tasinanSoz, type RafDurumu } from "@/lib/perakende/raf-yeri";
import { BELGE_SATIR_EN_COK } from "@/lib/perakende/stok-belgesi";
import { bakiyeleriOku } from "@/lib/perakende/stok-ozeti";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { belgeDepolariniKilitle } from "./ic-depo";
import { MAGAZA_YERI, rafKilidi, raflariHazirla, raflariYaz, type RafSatiri } from "./raf-kaydi";
import { rafSozleri } from "./raf-yeri";
import { BELGE_YOK, belgeEtiketi, belgeKapisi, gecmiseYaz, kisiKapisi, subeKilitle, type Belge, type Exec, type StokKisisi, type StokSubesi, type Tx } from "./stok-belgesi";
import { stokOzeti } from "./stok-kasa";
import { yerde, type Yer } from "./yer";

/**
 * Uygulanmış belgenin raf notlarıyla toplu iş (docs/MAGAZA-STOK.md › Raf notları; `stok.onay`): transferden sonra notları malla
 * birlikte taşıma, sayımda yanlış yazılmış rafı değiştirme. Yazan yalnız `raflariYaz`; belge, okutma, satır ve özet değişmez,
 * yanıtta miktar yoktur. Sonda sayım ekranının raf düğmeleri (yalnız okur).
 *
 * Transfer: "transferin anı" iki tarihtir. Mal çıktığı yerden belge tamamlanınca ayrılır (`onaylandi_at`): ondan sonra söylenen
 * söz malın yeni yerini bilir. Kaynağın notu, belge kasada uygulanırken bilinendir (`uygulandi_at`): o sırada süren sayımın notu
 * değildir, kendi yerinde kalır.
 */

export interface NotluUrun {
  urunId: number;
  ad: string;
  /** "Beige · 200x220" */
  nitelik: string;
  raflar: string[];
}

/** Transferle taşınabilecek not. `kaynaktaStok`: ürünün çıktığı yerde hâlâ stoğu var (seçilmemiş başlar). `fazla`: hedefte ondan çok raf olur, en yenileri kalır */
export interface TasinacakNot extends NotluUrun {
  kaynaktaStok?: true;
  fazla?: true;
}

const ms = (d: Date | null) => d?.getTime() ?? 0;
/** Sözün tarihi saniyenin binde birinden ince gelirse yukarı yuvarlanır: yazılan satır yerine geçtiği sözden eski kalmaz */
const tarih = (an: number) => new Date(Math.ceil(an));

const urunHatasi = magazaHata.tr.raf.urunSecin;
const secimSemasi = z.array(z.number({ message: urunHatasi }).int({ message: urunHatasi }).min(1, { message: urunHatasi }).max(2_147_483_647, { message: urunHatasi }), { message: urunHatasi }).min(1, { message: urunHatasi }).max(BELGE_SATIR_EN_COK, { message: urunHatasi });

function secimOku(ids: unknown): Set<number> {
  const p = secimSemasi.safeParse(ids);
  if (!p.success) throw new UserError(urunHatasi);
  return new Set(p.data);
}

/** Adların sırası şubenin dilinde (R2, R10'dan önce) */
async function siralayici(db: Exec, sube: StokSubesi): Promise<Intl.Collator> {
  const [b] = await db.select({ dil: s.branches.locale }).from(s.branches).where(eq(s.branches.id, sube.id));
  return new Intl.Collator(b?.dil === "en" ? "en" : "tr", { numeric: true });
}

/** Ürünlerin adı ve niteliği; `l` ada göre döner */
async function adlariyla<T extends { urunId: number }>(db: Exec, sube: StokSubesi, l: readonly T[]): Promise<(T & Pick<NotluUrun, "ad" | "nitelik">)[]> {
  if (!l.length) return [];
  const u = s.perakendeUrunler;
  const rows = await db
    .select({ id: u.id, ad: u.ad, nitelikler: u.nitelikler })
    .from(u)
    .where(and(eq(u.branchId, sube.id), sql`${u.id} = any(${`{${l.map((x) => x.urunId).join(",")}}`}::int[])`));
  const adlar = new Map(rows.map((r) => [r.id, r]));
  const sira = await siralayici(db, sube);
  return l
    .flatMap((x) => {
      const r = adlar.get(x.urunId);
      return r ? [{ ...x, ad: r.ad, nitelik: niteliklerOzeti(r.nitelikler) }] : [];
    })
    .sort((a, c) => sira.compare(a.ad, c.ad) || sira.compare(a.nitelik, c.nitelik) || a.urunId - c.urunId);
}

// ---------------------------------------------------------------- Transferden sonra notları taşıma

async function transferKapisi(db: DB, kisi: StokKisisi, belgeId: unknown, yazim: boolean): Promise<{ belge: Belge; sube: StokSubesi }> {
  kisiKapisi(kisi, "stok.onay");
  const { belge, sube } = await belgeKapisi(db, kisi, belgeId, yazim);
  if (belge.tur !== "transfer") throw new UserError(BELGE_YOK);
  if (belge.durum !== "uygulandi") throw new UserError(magazaHata.tr.raf.transferUygulanmadi);
  if (!hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
  return { belge, sube };
}

interface TasimaAdayi {
  urunId: number;
  /** Kaynakta transferin anındaki not */
  not: RafDurumu;
  /** Hedefin yeni sözü; null: hedefe bir şey yazılmaz */
  hedef: NonNullable<ReturnType<typeof tasinanSoz>> | null;
}

/**
 * Transferin taşınabilir notları: kasada uygulanan satırların ürünlerinden, transferin anında kaynakta rafı yazılı olan ve bu
 * transferle daha önce taşınmamış olanlar. Ne hedefi ne kaynağı değiştirecek ürün yoktur
 */
async function tasinacaklar(db: Exec, b: Belge): Promise<TasimaAdayi[]> {
  const sr = s.magazaStokBelgeSatirlari;
  const t = s.magazaStokRafKayitlari;
  const satirlar = await db
    .select({ urunId: sr.urunId })
    .from(sr)
    .where(and(eq(sr.belgeId, b.id), sql`${sr.sayilan} > 0`, isNull(sr.uygulanmadi), sql`not exists (select 1 from ${t} where ${t.kaynak} = 'transfer' and ${t.belgeId} = ${b.id} and ${t.urunId} = ${sr.urunId})`));
  const notlar = new Map([...(await rafSozleri(db, b.branchId, b.depoId, satirlar.map((x) => x.urunId), { transfer: b.id }))].filter(([, x]) => x.raflar.length));
  if (!notlar.size) return [];
  const ids = [...notlar.keys()];
  const kaynak = await rafSozleri(db, b.branchId, b.depoId, ids);
  const hedef = await rafSozleri(db, b.branchId, b.hedefDepoId, ids);
  const hedefinSozu = await rafSozleri(db, b.branchId, b.hedefDepoId, ids, { tasinansiz: true });
  const ayrildi = ms(b.onaylandiAt ?? b.uygulandiAt);
  return ids.flatMap((urunId): TasimaAdayi[] => {
    const not = notlar.get(urunId)!;
    const simdi = kaynak.get(urunId);
    const x = { urunId, not, hedef: tasinanSoz(not, hedef.get(urunId), (hedefinSozu.get(urunId)?.an ?? 0) > ayrildi) };
    const kaynakBosalir = !!simdi?.raflar.length && simdi.an <= not.an;
    return x.hedef || kaynakBosalir ? [x] : [];
  });
}

/** Belgenin depolarından biri arşivde mi: arşivdeki deponun yeri okunmaz ve yazılmaz */
async function depoArsivde(db: Exec, b: Belge): Promise<boolean> {
  const t = s.magazaDepolari;
  const ids = [b.depoId, b.hedefDepoId].filter((x) => x !== null);
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(t).where(and(eq(t.branchId, b.branchId), isNull(t.arsivlendiAt), sql`${t.id} = any(${`{${ids.join(",")}}`}::int[])`));
  return Number(r.n) !== ids.length;
}

/** Transferin kaynağında hâlâ stoğu olan ürünler; kasa oranın miktarını bildirmediyse boş (bilinmiyor) */
async function kaynaktaKalanlar(db: DB, b: Belge): Promise<Set<number>> {
  const { gercek, deneme } = await stokOzeti(b.branchId, db);
  const oz = gercek ?? deneme;
  const dagilim = depoBakiyeleriOku(oz?.depoBakiyeleri);
  if (!oz || !dagilim) return new Set();
  return new Set(yerBakiyeleri(bakiyeleriOku(oz.bakiyeler), dagilim, b.depoId).flatMap(([u, q]) => (q > 0 ? [u] : [])));
}

/** Transferin belgesindeki "Raf notlarını da taşı" listesi: ada göre, miktarsız. Depolardan biri arşivdeyse boş */
export async function tasinacakRafNotlari(kisi: StokKisisi, belgeId: unknown, db: DB = getDb()): Promise<TasinacakNot[]> {
  const { belge, sube } = await transferKapisi(db, kisi, belgeId, false);
  if (await depoArsivde(db, belge)) return [];
  const l = await tasinacaklar(db, belge);
  if (!l.length) return [];
  const kalan = await kaynaktaKalanlar(db, belge);
  return (await adlariyla(db, sube, l)).map(({ urunId, ad, nitelik, not, hedef }) => ({
    urunId,
    ad,
    nitelik,
    raflar: not.raflar.map((x) => x.ad),
    ...(kalan.has(urunId) ? { kaynaktaStok: true as const } : {}),
    ...(hedef?.dusen ? { fazla: true as const } : {}),
  }));
}

/** Düğmedeki ürün sayısı; belge uygulanmış transfer değilse, iç depolar kapalıysa ya da depo arşivdeyse 0 */
export async function tasinacakRafNotuSayisi(kisi: StokKisisi, belgeId: number, db: DB = getDb()): Promise<number> {
  kisiKapisi(kisi, "stok.onay");
  const { belge, sube } = await belgeKapisi(db, kisi, belgeId, false);
  if (belge.tur !== "transfer" || belge.durum !== "uygulandi" || !hasFeature(sube, "icdepo") || (await depoArsivde(db, belge))) return 0;
  return (await tasinacaklar(db, belge)).length;
}

/**
 * Seçilen ürünlerin notlarını transferin hedefine taşır. Hedef: bilinen raflar ve taşınanlar; hedefte transferden sonra bir söz
 * söylendiyse o kalır. Kaynak: notun kendi tarihiyle boş satır, daha sonra uygulanan sayımın notu durur. Ürün bir transferde bir
 * kez taşınır (tekil dizin): yeniden istenirse yazılmaz, aynı anda gelen iki istek sırayla işler
 */
export async function rafNotlariniTasi(kisi: StokKisisi, belgeId: unknown, urunIds: unknown, db: DB = getDb()): Promise<{ urun: number }> {
  const { belge } = await transferKapisi(db, kisi, belgeId, true);
  const secilen = secimOku(urunIds);
  return db.transaction(async (tx) => {
    const adlar = await yaziyaHazirla(tx, belge, [belge.depoId, belge.hedefDepoId]);
    const l = (await tasinacaklar(tx, belge)).filter((x) => secilen.has(x.urunId));
    if (!l.length) return { urun: 0 };
    const satirlar = l.flatMap(({ urunId, not, hedef }): RafSatiri[] => [
      ...(hedef ? [{ urunId, depoId: belge.hedefDepoId, raflar: hedef.raflar, an: tarih(hedef.an), belgeId: belge.id }] : []),
      { urunId, depoId: belge.depoId, raflar: [], an: tarih(not.an), belgeId: belge.id },
    ]);
    const yer = (id: number | null) => (id === null ? MAGAZA_YERI : (adlar.get(id) ?? `#${id}`));
    await gecmiseYaz(tx, kisi, belge.branchId, "Raf notları taşındı", `${belgeEtiketi(belge)}: ${yer(belge.depoId)} → ${yer(belge.hedefDepoId)}, ${l.length} ürün`);
    await raflariYaz(tx, kisi, belge.branchId, satirlar, "transfer");
    return { urun: l.length };
  });
}

// ---------------------------------------------------------------- Sayımda yanlış yazılmış rafı değiştirme

export interface SayimRafNotlari {
  /** Sayımda yazılmış raflar, ada göre; deponun bölümü olan ad yoktur (bölüm taşımayla değişir) */
  raflar: string[];
  /** Yeri bugün hâlâ bu sayımdan bilinen ürünler, bütün raflarıyla */
  urunler: NotluUrun[];
}

async function sayimKapisi(db: DB, kisi: StokKisisi, belgeId: unknown, yazim: boolean): Promise<{ belge: Belge; sube: StokSubesi }> {
  kisiKapisi(kisi, "stok.onay");
  const { belge, sube } = await belgeKapisi(db, kisi, belgeId, yazim);
  if (belge.tur !== "sayim") throw new UserError(BELGE_YOK);
  if (belge.durum !== "uygulandi") throw new UserError(magazaHata.tr.raf.sayimUygulanmadi);
  if (belge.depoId !== null && !hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
  return { belge, sube };
}

/** Sayılan yerde bugünkü sözü bu sayımın olan (ya da bu sayımın düzeltilmiş notu olan) ürünler ve değiştirilebilir raflar */
async function sayiminSozleri(db: Exec, b: Belge): Promise<{ sozler: Map<number, RafDurumu>; raflar: Map<string, string> }> {
  const sr = s.magazaStokBelgeSatirlari;
  const satirlar = await db.select({ urunId: sr.urunId }).from(sr).where(eq(sr.belgeId, b.id));
  const hepsi = await rafSozleri(db, b.branchId, b.depoId, satirlar.map((x) => x.urunId));
  const sozler = new Map([...hepsi].filter(([, x]) => x.belgeId === b.id && (x.kaynak === "sayim" || x.kaynak === "toplu") && x.raflar.length));
  const t = s.magazaDepoBolumleri;
  const bolumler = await db.select({ ad: t.ad }).from(t).where(and(eq(t.branchId, b.branchId), yerde(t.depoId, b.depoId)));
  const bolum = new Set(bolumler.map((x) => x.ad));
  // Aynı rafın yazımlarından en son yazılanı
  const raflar = new Map<string, string>();
  for (const { ad } of [...sozler.values()].flatMap((x) => x.raflar).sort((x, y) => x.an - y.an)) if (!bolum.has(ad)) raflar.set(rafAnahtari(ad)!, ad);
  return { sozler, raflar };
}

/** Uygulanmış sayımın sayfasındaki "Yanlış raf notunu değiştir": raflar ve ürünleri, miktarsız. Sayılan depo arşivdeyse boş */
export async function sayimRafNotlari(kisi: StokKisisi, belgeId: unknown, db: DB = getDb()): Promise<SayimRafNotlari> {
  const { belge, sube } = await sayimKapisi(db, kisi, belgeId, false);
  const { sozler, raflar } = await sayiminSozleri(db, belge);
  const urunler = await adlariyla(db, sube, [...sozler].map(([urunId, x]) => ({ urunId, raflar: x.raflar.map((y) => y.ad) })));
  return { raflar: [...raflar.values()].sort((await siralayici(db, sube)).compare), urunler };
}

/** Sayımın sayfasında düğme görünsün mü: uygulanmış, iç depoya bağlıysa özelliği açık, değiştirilebilir rafı olan sayım */
export async function sayimRafNotuVar(kisi: StokKisisi, belgeId: number, db: DB = getDb()): Promise<boolean> {
  kisiKapisi(kisi, "stok.onay");
  const { belge, sube } = await belgeKapisi(db, kisi, belgeId, false);
  if (belge.tur !== "sayim" || belge.durum !== "uygulandi" || (belge.depoId !== null && !hasFeature(sube, "icdepo"))) return false;
  return (await sayiminSozleri(db, belge)).raflar.size > 0;
}

/**
 * Sayımda yanlış yazılmış rafı seçilen ürünlerde değiştirir: yalnız o raf değişir, ürünün öbür rafları durur. Söz notun kendi
 * tarihiyle yazılır: daha sonra söylenen her söz yine geçer. Yeri artık bu sayımdan bilinmeyen ürüne ve aynı kalan listeye yazılmaz
 */
export async function sayimRafNotunuDegistir(kisi: StokKisisi, belgeId: unknown, girdi: unknown, db: DB = getDb()): Promise<{ urun: number }> {
  const { belge } = await sayimKapisi(db, kisi, belgeId, true);
  const p = z.object({ eski: z.string(), yeni: z.string(), urunIds: z.unknown() }).strict().safeParse(girdi);
  if (!p.success) throw new UserError(magazaHata.tr.belge.bilgiGecersiz);
  const secilen = secimOku(p.data.urunIds);
  const eski = rafAnahtari(p.data.eski);
  const yeni = rafAnahtari(p.data.yeni) === null ? null : raflariHazirla([p.data.yeni])[0];
  if (eski === null || yeni === null) throw new UserError(magazaHata.tr.raf.yeniYazin);
  return db.transaction(async (tx) => {
    await yaziyaHazirla(tx, belge, [belge.depoId]);
    const { sozler, raflar } = await sayiminSozleri(tx, belge);
    const eskiAd = raflar.get(eski);
    if (eskiAd === undefined) return { urun: 0 };
    const satirlar = [...sozler].flatMap(([urunId, x]): RafSatiri[] => {
      if (!secilen.has(urunId) || !x.raflar.some((y) => rafAnahtari(y.ad) === eski)) return [];
      const oteki = x.raflar.filter((y) => rafAnahtari(y.ad) !== eski);
      const l = raflariSinirla([{ ad: yeni, an: Number.POSITIVE_INFINITY }, ...oteki]).raflar;
      return raflarAyni(l, x.raflar.map((y) => y.ad)) ? [] : [{ urunId, depoId: belge.depoId, raflar: l, an: tarih(x.an), belgeId: belge.id }];
    });
    if (!satirlar.length) return { urun: 0 };
    await gecmiseYaz(tx, kisi, belge.branchId, "Raf notu değişti", `${belgeEtiketi(belge)}: ${eskiAd} → ${yeni}, ${satirlar.length} ürün`);
    await raflariYaz(tx, kisi, belge.branchId, satirlar, "toplu");
    return { urun: satirlar.length };
  });
}

// ---------------------------------------------------------------- Sayım ekranının raf düğmeleri

/** Düğme önerisinin baktığı uygulanmış sayım sayısı */
const ONERI_SAYIMI = 3;

/**
 * Yerde yazılmış raf notları: önce verilen sayımın, sonra o yerde uygulanmış son üç sayımın notları, en son yazılan önce. Yalnız ad:
 * ürün, miktar ve kimin yazdığı yoktur (kör sayım). Kapısız, tek okuma
 */
export async function rafNotuAdlari(db: Exec, subeId: string, yer: Yer, belgeId: number | null = null): Promise<string[]> {
  const rows = (await db.execute(sql`
    select btrim(o.bolum) ad, coalesce(bool_or(o.belge_id = ${belgeId}::int), false) bu, max(o.zaman) an
    from magaza_stok_okutmalari o
    where o.belge_id in (
        select ${belgeId}::int union all
        (select b.id from magaza_stok_belgeleri b
          where b.branch_id = ${subeId} and b.tur = 'sayim' and b.durum = 'uygulandi' and b.depo_id is not distinct from ${yer}::int
          order by b.uygulandi_at desc limit ${ONERI_SAYIMI})
      )
      and o.bolum_id is null and btrim(o.bolum) <> '' and o.geri_alinan is null
      and not exists (select 1 from magaza_stok_okutmalari g where g.geri_alinan = o.id)
    group by 1 order by 2 desc, 3 desc limit 40
  `)) as unknown as { ad: string }[];
  return rows.map((r) => r.ad);
}

/** Sayım ekranında raf düğmelerini tamamlayan adlar (`rafNotuAdlari`) */
export async function rafNotuOnerileri(kisi: StokKisisi, belgeId: unknown, db: DB = getDb()): Promise<string[]> {
  kisiKapisi(kisi, "stok.say");
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  if (belge.tur !== "sayim") throw new UserError(BELGE_YOK);
  return rafDugmeleri(await rafNotuAdlari(db, belge.branchId, belge.depoId, belge.id));
}

// ---------------------------------------------------------------- Ortak

/** Okuyup yazan işlerin kilitleri (sıra: şube, depolar, raf kilidi) ve depoların adları. Süren sayımın okutması beklemez */
async function yaziyaHazirla(tx: Tx, belge: Belge, depolar: readonly (number | null)[]): Promise<Map<number, string>> {
  const sube = await subeKilitle(tx, belge.branchId);
  if (depolar.some((x) => x !== null) && !hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
  const adlar = await belgeDepolariniKilitle(tx, sube.id, depolar);
  await rafKilidi(tx, sube.id);
  return adlar;
}
