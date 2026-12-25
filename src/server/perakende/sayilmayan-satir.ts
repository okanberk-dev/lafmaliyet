import "server-only";

import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { depoBakiyeleriOku, yerBakiyeleri } from "@/lib/perakende/ic-depo";
import { baskaSayimlar, eksiNotu, SAYIM_PENCERESI, type BaskaSayim, type EksiNotu } from "@/lib/perakende/sayilmayan-satir";
import type { BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { barkodlariEsle, belgeKapisi, BELGE_YOK, kisiKapisi, type FarkSatiri, type StokKisisi } from "./stok-belgesi";
import { stokOzeti } from "./stok-kasa";

/*
 * Sayılmayan ürünün satırını açıklayan okumalar (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı; kural
 * src/lib/perakende/sayilmayan-satir.ts). Yalnız `stok.onay`: sayanın ekranı bunları çağırmaz, çağırsa da yanıt almaz (kör
 * sayım). Hiçbiri yazmaz; onayı, belgeyi ve kasaya gideni değiştirmez
 */

/** Yetkilinin sayımı (`subeId` verilirse o şubenin); değilse "Belge bulunamadı" */
async function sayimOku(db: DB, kisi: StokKisisi, belgeId: unknown, subeId?: string) {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  if (belge.tur !== "sayim" || (subeId !== undefined && belge.branchId !== subeId)) throw new UserError(BELGE_YOK);
  return belge;
}

/** Sayılmayan satırın açıklaması */
export interface SatirNotu {
  eksi: EksiNotu | null;
  /** Ürünün okutulduğu başka sayımlar */
  baska: BaskaSayim[];
}

type Belge = typeof s.magazaStokBelgeleri.$inferSelect;

/** Belgenin yerindeki (aynı şube, aynı depo ya da Mağaza) son sayımlar, belge dahil; yenisi önce */
async function yerinSayimlari(db: DB, b: Belge): Promise<{ id: number; durum: BelgeDurumu }[]> {
  const t = s.magazaStokBelgeleri;
  const rows = await db
    .select({ id: t.id, durum: t.durum })
    .from(t)
    .where(and(eq(t.branchId, b.branchId), eq(t.tur, "sayim"), b.depoId === null ? isNull(t.depoId) : eq(t.depoId, b.depoId)))
    .orderBy(desc(t.id))
    .limit(SAYIM_PENCERESI + 1);
  return rows.map((r) => ({ id: r.id, durum: r.durum as BelgeDurumu }));
}

const okutmaKodu = sql<string>`coalesce(${s.magazaStokOkutmalari.barkodNorm}, ${s.magazaStokOkutmalari.barkod})`;

/**
 * Bu sayımlarda tanınmadan okutulmuş kodlardan bugün ürünü olanlar. Kapanmış sayımın okutması ürüne sonradan bağlanmaz: ürün
 * kataloğa sayımın ortasında eklendiyse adedinin bir kısmı üründe, bir kısmı kodda durur
 */
async function sonradanTaninan(db: DB, subeId: string, belgeler: readonly number[]): Promise<Map<string, number>> {
  const o = s.magazaStokOkutmalari;
  const kodlar = await db.selectDistinct({ kod: okutmaKodu }).from(o).where(and(inArray(o.belgeId, [...belgeler]), isNull(o.urunId)));
  if (!kodlar.length) return new Map();
  return new Map([...(await barkodlariEsle(db, subeId, kodlar.map((x) => x.kod)))].map(([kod, u]) => [kod, u.id]));
}

/** Ürünlerin aynı yerin başka sayımlarındaki okutmaları; sorgu sayısı satırla artmaz */
async function baskaSayimlardaki(db: DB, b: Belge, urunler: readonly number[]): Promise<Map<number, BaskaSayim[]>> {
  const durum = new Map((await yerinSayimlari(db, b)).filter((x) => x.id !== b.id).map((x) => [x.id, x.durum]));
  if (!durum.size) return new Map();
  const belgeler = [...durum.keys()];
  const istenen = new Set(urunler);
  const kodlar = new Map([...(await sonradanTaninan(db, b.branchId, belgeler))].filter(([, u]) => istenen.has(u)));
  const o = s.magazaStokOkutmalari;
  const kod = sql<string | null>`case when ${o.urunId} is null then ${okutmaKodu} end`;
  const rows = await db
    .select({ belgeId: o.belgeId, urunId: o.urunId, kod, adet: sql<number>`sum(${o.adet})`.mapWith(Number) })
    .from(o)
    .where(and(inArray(o.belgeId, belgeler), or(inArray(o.urunId, [...urunler]), kodlar.size ? and(isNull(o.urunId), inArray(okutmaKodu, [...kodlar.keys()])) : undefined)))
    .groupBy(o.belgeId, o.urunId, kod);
  return baskaSayimlar(rows.map((r) => ({ belgeId: r.belgeId, durum: durum.get(r.belgeId)!, urunId: r.urunId ?? kodlar.get(r.kod!)!, adet: r.adet })));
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
  const [stok, baska] = await Promise.all([eksiVar ? bugunkuStok(db, b.branchId, b.depoId) : () => null, baskaSayimlardaki(db, b, sayilmayan.map((x) => x.urunId))]);
  const belge = { durum: b.durum, sayilmayanlar: b.sayilmayanlar, gercekOldu: b.gercekOlduAt !== null };
  return new Map(sayilmayan.map((x) => [x.urunId, { eksi: eksiNotu(belge, x, stok(x.urunId)), baska: baska.get(x.urunId) ?? [] }]));
}

// ---------------------------------------------------------------- İptal penceresi

/** Sayımda okutulanlar: ürün, adet (yalnız ürünlerin) ve ürünü olmayan kod sayısı; geri alınanlar girmez */
export interface OkutmaOzeti {
  urun: number;
  adet: number;
  bilinmeyen: number;
}

export async function iptalOzeti(kisi: StokKisisi, belgeId: unknown, db: DB = getDb()): Promise<OkutmaOzeti> {
  const b = await sayimOku(db, kisi, belgeId);
  const o = s.magazaStokOkutmalari;
  const kod = sql`case when ${o.urunId} is null then ${okutmaKodu} end`;
  const net = db.select({ urunId: o.urunId, adet: sql<number>`sum(${o.adet})`.as("adet") }).from(o).where(eq(o.belgeId, b.id)).groupBy(o.urunId, kod).having(sql`sum(${o.adet}) > 0`).as("net");
  const [r] = await db
    .select({
      urun: sql<number>`count(${net.urunId})`.mapWith(Number),
      adet: sql<number>`coalesce(sum(${net.adet}) filter (where ${net.urunId} is not null), 0)`.mapWith(Number),
      bilinmeyen: sql<number>`count(*) filter (where ${net.urunId} is null)`.mapWith(Number),
    })
    .from(net);
  return r;
}
