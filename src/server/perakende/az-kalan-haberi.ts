import "server-only";

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { azKalanKey, HABER_ADI, haberIlerlet, haberNumaralari, type AzKalanHaberi, type MagazaAzListesi } from "@/lib/az-kalan-haberi";
import type { BranchRow } from "@/lib/branches";
import { bakiyeleriOku, stokOzetiHesapla, type StokOzetiSatiri } from "@/lib/perakende/stok-ozeti";
import { stokOzetiSuz } from "@/lib/perakende/stok-ozeti-suz";
import { azHaberiHam, azHaberiIlerlet } from "@/server/az-kalan-durumu";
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

/**
 * Verilen her bakiye listesinin az kalan satırları, en azdan çoğa. Katalogdan yalnız kendi eşiği olan ürünler okunur: ötekilere
 * (arşivdekine ve katalogda olmayana da) mağazanın eşiği geçer
 */
async function azSatirlari(db: Exec, subeId: string, ...listeler: unknown[]): Promise<StokOzetiSatiri[][]> {
  const t = s.perakendeUrunler;
  const okunan = listeler.map((l) => bakiyeleriOku(l));
  if (okunan.every((l) => !l.length)) return okunan.map(() => []);
  const esikliler = await db.select({ id: t.id, azEsigi: t.azEsigi }).from(t).where(and(eq(t.branchId, subeId), isNotNull(t.azEsigi)));
  const { esik } = await azVarsayilaniOku(db, subeId);
  const katalog = esikliler.map((u) => ({ id: u.id, ad: "", sku: null, barkod: null, nitelikler: [], satisBirimi: "", arsiv: false, azEsigi: u.azEsigi }));
  return okunan.map((l) => {
    const { satirlar } = stokOzetiHesapla(l, katalog, { azEsigi: esik });
    return stokOzetiSuz(satirlar, { suzgec: "az" }).sort((a, b) => a.miktar - b.miktar || a.id - b.id);
  });
}

/** Kaydın sırası miktarla oynamasın diye kimlik sırasıyla */
const azUrunler = (satirlar: readonly StokOzetiSatiri[]) => satirlar.map(({ id }) => ({ id })).sort((a, b) => a.id - b.id);

async function urunAdlari(db: DB, satirlar: readonly { id: number }[]): Promise<Map<number, string>> {
  if (!satirlar.length) return new Map();
  const t = s.perakendeUrunler;
  const rows = await db.select({ id: t.id, ad: t.ad }).from(t).where(inArray(t.id, satirlar.map((r) => r.id)));
  return new Map(rows.map((u) => [u.id, u.ad]));
}

const ozetSorgusu = (db: DB, subeler: readonly string[]) => {
  const o = s.magazaStokOzetleri;
  const k = s.integrationState;
  return db
    .select({ subeId: o.branchId, an: o.an, bakiyeler: o.bakiyeler, ham: k.value })
    .from(o)
    .leftJoin(k, eq(k.key, sql`${azKalanKey("")} || ${o.branchId}`))
    .where(and(inArray(o.branchId, [...subeler]), eq(o.egitim, false)));
};

/**
 * Mağazaların haberleri, verilen sırayla; özeti ya da az kalanı olmayan mağaza listede yok. Söylenen haberin numarası yazılır
 * (eşik kasanın özetinden sonra değişmiş olabilir); `yaz: false` yalnız okur
 */
// dışa açık: çağıranlar stok.onay kapısından geçmiş kişinin stoğu açık mağazalarını verir
export async function magazaAzKalanlari(db: DB, subeler: readonly Pick<BranchRow, "id" | "name" | "country">[], yaz = true): Promise<AzKalanHaberi[]> {
  if (!subeler.length) return [];
  const ozetler = await ozetSorgusu(db, subeler.map((b) => b.id));
  const bulunan = (
    await Promise.all(
      subeler.map(async (sube) => {
        const okunan = ozetler.find((x) => x.subeId === sube.id);
        if (!okunan) return [];
        let ozet = okunan;
        let az: StokOzetiSatiri[] = [];
        const durum = await azHaberiIlerlet(
          db,
          sube.id,
          okunan.ham,
          async (d, yeniden) => {
            // Kayıt arada değiştiyse kasa yeni özet göndermiş olabilir
            if (yeniden) ozet = (await ozetSorgusu(db, [sube.id]))[0] ?? ozet;
            [az] = await azSatirlari(db, sube.id, ozet.bakiyeler);
            return haberIlerlet(d, azUrunler(az));
          },
          yaz,
        );
        return az.length ? [{ sube, an: ozet.an, az, nolar: haberNumaralari(durum) }] : [];
      }),
    )
  ).flat();
  const adi = await urunAdlari(db, bulunan.flatMap((x) => x.az.slice(0, HABER_ADI)));
  return bulunan.map(({ sube, an, az, nolar }) => ({
    tur: "magaza" as const,
    subeId: sube.id,
    subeAdi: sube.name,
    ulke: sube.country ?? null,
    sayi: az.length,
    adlar: az.slice(0, HABER_ADI).map((r) => adi.get(r.id) ?? `#${r.id}`),
    yas: an.toISOString(),
    nolar,
  }));
}

/** Kasanın son gerçek özeti ve az kalanları; özet yoksa null */
async function sonOzet(db: DB, subeId: string): Promise<{ an: string; az: StokOzetiSatiri[] } | null> {
  const o = s.magazaStokOzetleri;
  const [ozet] = await db
    .select({ an: o.an, bakiyeler: o.bakiyeler })
    .from(o)
    .where(and(eq(o.branchId, subeId), eq(o.egitim, false)));
  if (!ozet) return null;
  const [az] = await azSatirlari(db, subeId, ozet.bakiyeler);
  return { an: ozet.an.toISOString(), az };
}

/** Bugün'ün mağaza kartı: yalnız sayı ve özetin anı; az kalan yoksa null */
// dışa açık: çağıran (magazaGunu) stok.onay'ı ve şubenin kapısını denetlemiştir
export async function magazaAzSayisi(db: DB, subeId: string): Promise<{ sayi: number; an: string } | null> {
  const r = await sonOzet(db, subeId);
  return r?.az.length ? { sayi: r.az.length, an: r.an } : null;
}

// dışa açık: çağıran (asistanın stok aracı) stok.onay'ı ve şubenin kilidini denetlemiştir
export async function magazaAzListesi(db: DB, subeId: string): Promise<MagazaAzListesi> {
  const r = await sonOzet(db, subeId);
  if (!r) return { an: null, urunler: [] };
  const adi = await urunAdlari(db, r.az);
  return { an: r.an, urunler: r.az.map((x) => ({ ad: adi.get(x.id) ?? `#${x.id}`, kalan: x.miktar, esik: x.azEsigi })) };
}

/**
 * Kasanın gerçek özeti yazılırken (aynı işlemde) kayıt ilerler: önce eski özetinki bugünkü eşiklerle (iki özet arasında değişen
 * eşik kaybolmasın), sonra yenininki
 */
// dışa açık: yalnız kasaOzetiYaz çağırır (imzalı uç, şube imzanın şubesi)
export async function magazaAzHaberiIsle(tx: Parameters<Parameters<DB["transaction"]>[0]>[0], subeId: string, eski: unknown, yeni: unknown): Promise<void> {
  const [once, simdi] = await azSatirlari(tx, subeId, eski, yeni);
  await azHaberiIlerlet(tx, subeId, await azHaberiHam(tx, subeId), async (d) => haberIlerlet(haberIlerlet(d, azUrunler(once)), azUrunler(simdi)));
}
