import "server-only";

import { eksiNotu, type EksiNotu } from "@/lib/perakende/sayilmayan-satir";
import { depoBakiyeleriOku, yerBakiyeleri } from "@/lib/perakende/ic-depo";
import { getDb, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { belgeKapisi, BELGE_YOK, kisiKapisi, type FarkSatiri, type StokKisisi } from "./stok-belgesi";
import { stokOzeti } from "./stok-kasa";

/*
 * Sayılmayan ürünün satırını açıklayan okumalar (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı; kural
 * src/lib/perakende/sayilmayan-satir.ts). Yalnız `stok.onay`: sayanın ekranı bunları çağırmaz, çağırsa da yanıt almaz (kör
 * sayım). Hiçbiri yazmaz; onayı, belgeyi ve kasaya gideni değiştirmez
 */

/** Yetkilinin bu şubedeki sayımı; değilse "Belge bulunamadı" */
async function sayimOku(db: DB, kisi: StokKisisi, belgeId: unknown, subeId: string) {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  if (belge.tur !== "sayim" || belge.branchId !== subeId) throw new UserError(BELGE_YOK);
  return belge;
}

/** Sayılmayan satırın açıklaması */
export interface SatirNotu {
  eksi: EksiNotu | null;
}

/**
 * Belgenin yerindeki bugünkü stok: kasanın son gerçek özetinden (denemeninki değil). Özette olmayan ürün, dağılımı bilinmeyen
 * depo ve özeti hiç gelmemiş mağaza bilinmez (null)
 */
async function bugunkuStok(db: DB, subeId: string, depoId: number | null): Promise<(urunId: number) => number | null> {
  const { gercek } = await stokOzeti(subeId, db);
  const toplam = gercek?.bakiyeler;
  if (!toplam) return () => null;
  const dagilim = depoBakiyeleriOku(gercek.depoBakiyeleri);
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
  const eksiVar = sayilmayan.some((x) => (x.beklenen ?? 0) < 0);
  const stok = eksiVar ? await bugunkuStok(db, b.branchId, b.depoId) : () => null;
  const belge = { durum: b.durum, sayilmayanlar: b.sayilmayanlar, gercekOldu: b.gercekOlduAt !== null };
  return new Map(sayilmayan.map((x) => [x.urunId, { eksi: eksiNotu(belge, x, stok(x.urunId)) }]));
}
