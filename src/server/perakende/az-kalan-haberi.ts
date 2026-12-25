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

export interface MagazaAzKalani extends AzKalanHaberi {
  /** İlk ürünler, en azdan çoğa (`enCok` kadar); miktar yalnız yetkilinin yanıtında kullanılır */
  satirlar: { ad: string; miktar: number; esik: number }[];
}

/** Mağazaların haberleri, verilen sırayla; özeti ya da az kalanı olmayan mağaza listede yok */
// dışa açık: çağıranlar stok.onay kapısından geçmiş kişinin stoğu açık mağazalarını verir
export async function magazaAzKalanlari(db: DB, subeler: readonly Pick<BranchRow, "id" | "name" | "country">[], enCok = HABER_ADI): Promise<MagazaAzKalani[]> {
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
  const t = s.perakendeUrunler;
  const [durumlar, adlar] = await Promise.all([
    azHaberDurumlari(db, bulunan.map((x) => x.sube.id)),
    db
      .select({ id: t.id, ad: t.ad })
      .from(t)
      .where(inArray(t.id, bulunan.flatMap((x) => x.az.slice(0, enCok).map((r) => r.id)))),
  ]);
  const adi = new Map(adlar.map((u) => [u.id, u.ad]));
  return bulunan.map(({ sube, an, az }) => {
    const satirlar = az.slice(0, enCok).map((r) => ({ ad: adi.get(r.id) ?? `#${r.id}`, miktar: r.miktar, esik: r.azEsigi }));
    return {
      tur: "magaza" as const,
      subeId: sube.id,
      subeAdi: sube.name,
      ulke: sube.country ?? null,
      sayi: az.length,
      adlar: satirlar.slice(0, HABER_ADI).map((r) => r.ad),
      yas: an.toISOString(),
      anahtar: haberAnahtari(durumlar.get(sube.id)!, az.map((r) => r.id)),
      satirlar,
    };
  });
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
