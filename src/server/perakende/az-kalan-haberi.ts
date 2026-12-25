import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { HABER_ADI, haberAnahtari, type AzKalanHaberi } from "@/lib/az-kalan-haberi";
import type { BranchRow } from "@/lib/branches";
import { bakiyeleriOku, stokOzetiHesapla, type StokOzetiSatiri } from "@/lib/perakende/stok-ozeti";
import { stokOzetiSuz } from "@/lib/perakende/stok-ozeti-suz";
import { azHaberDurumlari, azHaberiIsle } from "@/server/az-kalan-durumu";
import { schema as s, type DB } from "@/server/db";

import { azVarsayilaniOku } from "./az-kalan";

/**
 * Mağazanın azalan ürün haberi (docs/MAGAZA-STOK.md › Az kalan haberi): Bugün'ün mağaza kartı, zil, sabah e-postası ve
 * asistanın stok yanıtı buradan okur. Kural ve sayı Stok özeti ekranınınki: aynı hesap (`stokOzetiHesapla`) ve aynı az kalan
 * süzgeci (`stokOzetiSuz`); ikinci bir karşılaştırma yok. Yalnız kasanın GERÇEK özeti: deneme özeti haber olmaz.
 *
 * Kapısız: çağıran yalnız stoğu açık mağazaları verir ve kişinin `stok.onay` yetkisini, şubesini denetlemiştir. Alış maliyeti
 * ve fiyat okunmaz.
 */

type Exec = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Az kalan satırlar, en azdan çoğa */
async function azSatirlari(db: Exec, subeId: string, bakiyeler: unknown): Promise<StokOzetiSatiri[]> {
  const t = s.perakendeUrunler;
  const okunan = bakiyeleriOku(bakiyeler);
  if (!okunan.length) return [];
  const urunler = await db.select({ id: t.id, azEsigi: t.azEsigi, arsivlendiAt: t.arsivlendiAt }).from(t).where(eq(t.branchId, subeId));
  const { esik } = await azVarsayilaniOku(db, subeId);
  const { satirlar } = stokOzetiHesapla(
    okunan,
    urunler.map((u) => ({ id: u.id, ad: "", sku: null, barkod: null, nitelikler: [], satisBirimi: "", arsiv: u.arsivlendiAt !== null, azEsigi: u.azEsigi })),
    { azEsigi: esik },
  );
  return stokOzetiSuz(satirlar, { suzgec: "az" }).sort((a, b) => a.miktar - b.miktar || a.id - b.id);
}

async function urunAdlari(db: DB, satirlar: readonly { id: number }[]): Promise<Map<number, string>> {
  if (!satirlar.length) return new Map();
  const t = s.perakendeUrunler;
  const rows = await db.select({ id: t.id, ad: t.ad }).from(t).where(inArray(t.id, satirlar.map((r) => r.id)));
  return new Map(rows.map((u) => [u.id, u.ad]));
}

/** Mağazaların haberleri, verilen sırayla; özeti ya da az kalanı olmayan mağaza listede yok */
// dışa açık: çağıranlar stok.onay kapısından geçmiş kişinin stoğu açık mağazalarını verir
export async function magazaAzKalanlari(db: DB, subeler: readonly Pick<BranchRow, "id" | "name" | "country">[]): Promise<AzKalanHaberi[]> {
  if (!subeler.length) return [];
  const o = s.magazaStokOzetleri;
  const ozetler = await db
    .select({ subeId: o.branchId, an: o.an, bakiyeler: o.bakiyeler })
    .from(o)
    .where(and(inArray(o.branchId, subeler.map((b) => b.id)), eq(o.egitim, false)));
  const bulunan = (
    await Promise.all(
      subeler.map(async (sube) => {
        const ozet = ozetler.find((x) => x.subeId === sube.id);
        const az = ozet ? await azSatirlari(db, sube.id, ozet.bakiyeler) : [];
        return ozet && az.length ? [{ sube, an: ozet.an, az }] : [];
      }),
    )
  ).flat();
  if (!bulunan.length) return [];
  const [durumlar, adi] = await Promise.all([
    azHaberDurumlari(db, bulunan.map((x) => x.sube.id)),
    urunAdlari(db, bulunan.flatMap((x) => x.az.slice(0, HABER_ADI))),
  ]);
  return bulunan.map(({ sube, an, az }) => ({
    tur: "magaza" as const,
    subeId: sube.id,
    subeAdi: sube.name,
    ulke: sube.country ?? null,
    sayi: az.length,
    adlar: az.slice(0, HABER_ADI).map((r) => adi.get(r.id) ?? `#${r.id}`),
    yas: an.toISOString(),
    anahtar: haberAnahtari(durumlar.get(sube.id)!, az.map((r) => r.id)),
  }));
}

/** Asistanın stok yanıtı: kasanın son gerçek özetinde az kalan ürünler, en azdan çoğa; özet yoksa `an` null */
export interface MagazaAzListesi {
  an: string | null;
  urunler: { ad: string; kalan: number; esik: number }[];
}

// dışa açık: çağıran (asistanın stok aracı) stok.onay'ı ve şubenin kilidini denetlemiştir
export async function magazaAzListesi(db: DB, subeId: string): Promise<MagazaAzListesi> {
  const o = s.magazaStokOzetleri;
  const [ozet] = await db
    .select({ an: o.an, bakiyeler: o.bakiyeler })
    .from(o)
    .where(and(eq(o.branchId, subeId), eq(o.egitim, false)));
  if (!ozet) return { an: null, urunler: [] };
  const az = await azSatirlari(db, subeId, ozet.bakiyeler);
  const adi = await urunAdlari(db, az);
  return { an: ozet.an.toISOString(), urunler: az.map((r) => ({ ad: adi.get(r.id) ?? `#${r.id}`, kalan: r.miktar, esik: r.azEsigi })) };
}

/**
 * Kasanın gerçek özeti yazılırken (aynı işlem ve kilitte) söylenmiş az kalanlar ilerler: önce eski özetinki bugünkü
 * eşiklerle, sonra yenininki
 */
// dışa açık: yalnız kasaOzetiYaz çağırır (imzalı uç, şube imzanın şubesi)
export async function magazaAzHaberiIsle(tx: Parameters<Parameters<DB["transaction"]>[0]>[0], subeId: string, eski: unknown, yeni: unknown): Promise<void> {
  const kimlikler = async (bakiyeler: unknown) => (await azSatirlari(tx, subeId, bakiyeler)).map((x) => x.id);
  await azHaberiIsle(tx, subeId, [await kimlikler(eski), await kimlikler(yeni)]);
}
