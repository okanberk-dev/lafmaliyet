import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { hasFeature } from "@/lib/branch-features";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_KAPALI, DEPO_YOK } from "@/lib/perakende/ic-depo";
import { denetimKarakteriVar, metinYaz } from "@/lib/perakende/katalog";
import { RAF_EN_COK, rafAnahtari, raflarAyni, type RafKaynagi } from "@/lib/perakende/raf-yeri";
import { belgeSemaHatasi, BOLUM_EN_COK } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";
import { touchBranchMenu } from "@/server/menu/sale-items";
import { UserError } from "@/server/user-error";

import { urunEtiketi } from "./depo-bolumu";
import { belgeDepolariniKilitle, depoAdlari } from "./ic-depo";
import { kapi } from "./katalog";
import { rafSozleri } from "./raf-yeri";
import { BELGE_YOK, gecmiseYaz, subeKilitle, type StokKisisi, type Tx } from "./stok-belgesi";

/**
 * Ürünün son bilinen yerini yazma (docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer; kural src/lib/perakende/raf-yeri.ts, okuma
 * raf-yeri.ts). `magaza_stok_raf_kayitlari`'na yazan tek yer. Satırı `raflariYaz` ekler ve satır bir yerdeki rafların tamamıdır;
 * yazılmış satırda yalnız adı değişen bölümün adı değişir (`bolumAdiniTasi`). Sayım, okutma, belge satırı, stok ve özet
 * değişmez, miktar okunmaz ve yazılmaz.
 *
 * Kilit: şubenin ve deponun satırı paylaşımlı (`for share`, okutmayla aynı: süren sayımın okutması beklemez), yazanlar kendi
 * aralarında şubenin danışma kilidiyle sırada (`rafKilidi`). Menü işareti yazımla aynı işlemde, işlem başına bir kez, en son oynar
 */

/** Yazılacak söz: ürünün bir yerdeki raflarının tamamı (boş: yeri bilinmiyor) */
export interface RafSatiri {
  urunId: number;
  /** null: Mağaza */
  depoId: number | null;
  raflar: readonly string[];
  /** Sözün tarihi: elle yazılanda şimdi, taşınan ve toplu düzeltilen notta notun kendi tarihi */
  an: Date;
  belgeId?: number | null;
}

const dizi = (l: readonly number[]) => `{${l.join(",")}}`;

/** Yeri yazanlar şubede sırayla işler (danışma kilidi, işlem sonuna dek; şube ve depo satırlarından sonra alınır) */
export async function rafKilidi(tx: Tx, subeId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(4603, hashtext(${subeId}))`);
}

/** Rafların yazılan hali: boşluklar düzelir, boşlar ve aynı rafın öbür yazımları düşer; uzun ya da çok raf reddedilir */
export function raflariHazirla(l: readonly string[]): string[] {
  const m = new Map<string, string>();
  for (const x of l) {
    const ad = metinYaz(x);
    const anahtar = rafAnahtari(ad);
    if (anahtar === null) continue;
    if (ad.length > BOLUM_EN_COK) throw new UserError(magazaHata.tr.belge.alan.bolum.uzun(BOLUM_EN_COK));
    if (denetimKarakteriVar(ad)) throw new UserError(magazaHata.tr.belge.alan.bolum.karakter);
    if (!m.has(anahtar)) m.set(anahtar, ad);
  }
  if (m.size > RAF_EN_COK) throw new UserError(magazaHata.tr.raf.cok(RAF_EN_COK));
  return [...m.values()];
}

/**
 * Sözleri yazar ve menü işaretini bir kez oynatır (dört iş de bunu kullanır; kapı çağıranın). Şubenin mağaza kuralları işlemin
 * içinde yeniden denetlenir; ürün, depo ve belge bu şubenindir, belge kasada uygulanmıştır, depo adlandırıldıysa İç depolar açıktır ve
 * depo arşivde değildir (bölümler arası taşımada arşivdeki depo da olur: oradan Bölümsüz'e taşınır). Yazılan satır sayısını döner
 */
export async function raflariYaz(tx: Tx, kim: { id: number | null; name: string }, subeId: string, satirlar: readonly RafSatiri[], kaynak: RafKaynagi): Promise<number> {
  if (!satirlar.length) return 0;
  const sube = await subeKilitle(tx, subeId);
  const depolar = [...new Set(satirlar.flatMap((x) => (x.depoId === null ? [] : [x.depoId])))];
  if (depolar.length) {
    if (!hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
    if (kaynak !== "bolum") await belgeDepolariniKilitle(tx, sube.id, depolar);
    else {
      const adlar = await depoAdlari(tx, sube.id);
      if (!depolar.every((d) => adlar.has(d))) throw new UserError(DEPO_YOK);
    }
  }
  await rafKilidi(tx, sube.id);
  const u = s.perakendeUrunler;
  const urunler = [...new Set(satirlar.map((x) => x.urunId))];
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(u).where(and(eq(u.branchId, sube.id), sql`${u.id} = any(${dizi(urunler)}::int[])`));
  if (Number(n) !== urunler.length) throw new UserError(magazaHata.tr.katalog.urunYok);
  const b = s.magazaStokBelgeleri;
  const belgeler = [...new Set(satirlar.flatMap((x) => (x.belgeId == null ? [] : [x.belgeId])))];
  if (belgeler.length) {
    const bulunan = await tx.select({ id: b.id }).from(b).where(and(eq(b.branchId, sube.id), eq(b.durum, "uygulandi"), inArray(b.id, belgeler)));
    if (bulunan.length !== belgeler.length) throw new UserError(BELGE_YOK);
  }
  const kayitlar = satirlar.map((x) => ({
    branchId: sube.id,
    urunId: x.urunId,
    depoId: x.depoId,
    raflar: raflariHazirla(x.raflar),
    kaynak,
    belgeId: x.belgeId ?? null,
    an: x.an,
    kisiId: kim.id,
    kisiAdi: kim.name,
  }));
  for (let i = 0; i < kayitlar.length; i += 1000) await tx.insert(s.magazaStokRafKayitlari).values(kayitlar.slice(i, i + 1000));
  await touchBranchMenu(tx, [sube.id]);
  return kayitlar.length;
}

/**
 * Yerin bölümünün adı değişince o yerin kayıtlarındaki adı da değişir (sayımın okutması bölümü kimliğiyle tutar, notun metni
 * değişmez). Elle yazılmış aynı raf da (R1 = "r 1", `rafAnahtari`), o yerde aynı sayılan başka bölüm (`oburleri`) yoksa. Bölümün yazımıyla aynı işlemde, yer (./yer.ts) kilitliyken; menü işaretini çağıran oynatır
 */
export async function bolumAdiniTasi(tx: Tx, subeId: string, depoId: number | null, eski: string, yeni: string, oburleri: readonly string[]): Promise<void> {
  const t = s.magazaStokRafKayitlari;
  const deponun = and(eq(t.branchId, subeId), depoId === null ? isNull(t.depoId) : eq(t.depoId, depoId));
  const anahtar = rafAnahtari(eski);
  const yazilanlar = (await tx.selectDistinct({ ad: sql<string>`unnest(${t.raflar})` }).from(t).where(deponun)).map((x) => x.ad);
  const ayniSayilanVar = oburleri.some((ad) => rafAnahtari(ad) === anahtar);
  for (const ad of yazilanlar.filter((x) => x === eski || (!ayniSayilanVar && rafAnahtari(x) === anahtar)))
    await tx
      .update(t)
      .set({ raflar: sql`array_replace(${t.raflar}, ${ad}, ${yeni})` })
      .where(and(deponun, sql`${ad} = any(${t.raflar})`));
}

/** İşlem geçmişinde rafların yazılışı: en çok 200 harf */
const rafMetni = (raflar: readonly string[]) => {
  const m = raflar.join(", ");
  return !m ? "bilinmiyor" : m.length <= 200 ? m : `${m.slice(0, 199).replace(/[\ud800-\udbff]$/, "")}…`;
};

export const MAGAZA_YERI = "Mağaza";

const kimlik = z.number({ message: magazaHata.tr.katalog.urunYok }).int({ message: magazaHata.tr.katalog.urunYok }).min(1, { message: magazaHata.tr.katalog.urunYok }).max(2_147_483_647, { message: magazaHata.tr.katalog.urunYok });

/** Ürün bul'un yer penceresi: ürün, yer ve o yerdeki rafların tamamı. Bilinmeyen alan reddedilir */
const yerSemasi = z
  .object(
    {
      urunId: kimlik,
      depoId: z.number({ message: DEPO_YOK }).nullable(),
      raflar: z.array(z.string({ message: magazaHata.tr.belge.alan.bolum.metin }), { message: magazaHata.tr.belge.alan.bolum.metin }).max(200, { message: magazaHata.tr.raf.cok(RAF_EN_COK) }),
    },
    { message: magazaHata.tr.katalog.bilgiGecersiz },
  )
  .strict();
export type YerGirdisi = z.input<typeof yerSemasi>;

/**
 * Ürünün bir yerdeki raflarını elle düzeltir (Ürün bul › Düzelt, Yer yaz; `stok.say`: sayımda notu yazabilen düzeltebilir). Liste
 * yerin tamamıdır; boş liste yeri gizler. Aynı liste yazılmaz. Sayım sürerken de olur: sayıma dokunmaz, sonra uygulanan daha yeni
 * sayımın notu yine geçer. İki kişi aynı anda yazarsa sırayla işler, sonuncusu kalır; geçmişte ikisi de eskisi ve yenisiyle yazar
 */
export async function urunYeriYaz(kisi: StokKisisi, subeId: string, girdi: unknown, db: DB = getDb()): Promise<{ degisti: boolean }> {
  const sube = await kapi(db, kisi, subeId, true, ["stok.say"]);
  const p = yerSemasi.safeParse(girdi);
  if (!p.success) throw new UserError(belgeSemaHatasi(p.error));
  const { urunId, depoId } = p.data;
  const raflar = raflariHazirla(p.data.raflar);
  return db.transaction(async (tx) => {
    const b = await subeKilitle(tx, sube.id);
    if (depoId !== null && !hasFeature(b, "icdepo")) throw new UserError(DEPO_KAPALI);
    const depo = depoId === null ? MAGAZA_YERI : (await belgeDepolariniKilitle(tx, b.id, [depoId])).get(depoId)!;
    await rafKilidi(tx, b.id);
    const u = s.perakendeUrunler;
    const [urun] = await tx.select({ ad: u.ad, nitelikler: u.nitelikler }).from(u).where(and(eq(u.branchId, b.id), eq(u.id, urunId)));
    if (!urun) throw new UserError(magazaHata.tr.katalog.urunYok);
    const once = (await rafSozleri(tx, b.id, depoId, [urunId])).get(urunId);
    const eski = once?.raflar.map((x) => x.ad) ?? [];
    if (raflarAyni(eski, raflar)) return { degisti: false };
    // Saati ileri bir telefonun okutması da olsa düzeltme en son sözdür
    const an = new Date(Math.max(Date.now(), once?.an ?? 0));
    await gecmiseYaz(tx, kisi, b.id, "Ürünün yeri değişti", `${urunEtiketi(urun)} · ${depo}: ${rafMetni(eski)} → ${rafMetni(raflar)}`);
    await raflariYaz(tx, kisi, b.id, [{ urunId, depoId, raflar, an }], "elle");
    return { degisti: true };
  });
}

/** Ürün bul'un yer penceresinde seçilecek depolar: arşivde olmayanlar, ada göre; İç depolar kapalıysa boş. Kapısız, sunucu içi */
export async function yerDepolari(subeId: string, db: DB = getDb()): Promise<{ id: number; ad: string }[]> {
  const b = s.branches;
  const [sube] = await db.select({ id: b.id, kind: b.kind, active: b.active, features: b.features }).from(b).where(eq(b.id, subeId));
  if (!sube || !hasFeature(sube, "stok") || !hasFeature(sube, "icdepo")) return [];
  const t = s.magazaDepolari;
  return db.select({ id: t.id, ad: t.ad }).from(t).where(and(eq(t.branchId, subeId), isNull(t.arsivlendiAt))).orderBy(sql`lower(${t.ad})`, t.id);
}
