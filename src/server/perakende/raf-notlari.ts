import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { hasFeature } from "@/lib/branch-features";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_KAPALI, depoBakiyeleriOku, yerBakiyeleri } from "@/lib/perakende/ic-depo";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { tasinanSoz, type RafDurumu } from "@/lib/perakende/raf-yeri";
import { BELGE_SATIR_EN_COK } from "@/lib/perakende/stok-belgesi";
import { bakiyeleriOku } from "@/lib/perakende/stok-ozeti";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { belgeDepolariniKilitle } from "./ic-depo";
import { MAGAZA_YERI, rafKilidi, raflariYaz, type RafSatiri } from "./raf-kaydi";
import { rafSozleri } from "./raf-yeri";
import { BELGE_YOK, belgeEtiketi, belgeKapisi, gecmiseYaz, kisiKapisi, subeKilitle, type Belge, type Exec, type StokKisisi, type StokSubesi, type Tx } from "./stok-belgesi";
import { stokOzeti } from "./stok-kasa";

/**
 * Uygulanmış belgenin raf notlarıyla toplu iş (docs/MAGAZA-STOK.md › Raf notları; `stok.onay`): transferden sonra notları malla
 * birlikte taşıma. Yazan yalnız `raflariYaz`; belge, okutma, satır ve özet değişmez, yanıtta miktar yoktur.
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

/** Ürünlerin adı ve niteliği; `l` şubenin dilinde ada göre döner */
async function adlariyla<T extends { urunId: number }>(db: Exec, sube: StokSubesi, l: readonly T[]): Promise<(T & Pick<NotluUrun, "ad" | "nitelik">)[]> {
  if (!l.length) return [];
  const u = s.perakendeUrunler;
  const [b] = await db.select({ dil: s.branches.locale }).from(s.branches).where(eq(s.branches.id, sube.id));
  const rows = await db
    .select({ id: u.id, ad: u.ad, nitelikler: u.nitelikler })
    .from(u)
    .where(and(eq(u.branchId, sube.id), sql`${u.id} = any(${`{${l.map((x) => x.urunId).join(",")}}`}::int[])`));
  const adlar = new Map(rows.map((r) => [r.id, r]));
  const sira = new Intl.Collator(b?.dil === "en" ? "en" : "tr", { numeric: true });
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

/** Okuyup yazan işlerin kilitleri (sıra: şube, depolar, raf kilidi) ve depoların adları. Süren sayımın okutması beklemez */
async function yaziyaHazirla(tx: Tx, belge: Belge, depolar: readonly (number | null)[]): Promise<Map<number, string>> {
  const sube = await subeKilitle(tx, belge.branchId);
  if (depolar.some((x) => x !== null) && !hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
  const adlar = await belgeDepolariniKilitle(tx, sube.id, depolar);
  await rafKilidi(tx, sube.id);
  return adlar;
}
