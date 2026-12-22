import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";

import { ALL_BRANCHES, type BranchScope, isKume, kumeIdleri, kumeOrtak } from "@/lib/branches";
import type { DB } from "@/server/db";
import * as s from "@/server/db/schema";

import { kiskac } from "./kapsam-kosulu";

import { gunBasi } from "./asistan-ses/kayit";

/*
 * Asistanın fiyat önerileri (docs/ASISTAN-SES.md › Fiyat önerisi; EL1 planı §3.4, §6). Veritabanı dışarıdan verilir
 * (testler kendi geçici veritabanıyla çağırır); "server-only" yok, yalnız sunucu modülleri içe aktarır.
 *
 * - `fiyatOnerisiYaz` YALNIZ fiyat_onerileri'ne yazar: ürünün fiyatına, şube fiyatına ve başka hiçbir tabloya dokunmaz
 *   (tests/asistan-ses-fiyat-db.test.ts). Ürün ve kapsam başına tek bekleyen öneri: aynı ürüne yeni öneri gelirse bekleyen
 *   satır güncellenir (`surum` artar), yeni satır açılmaz.
 * - Kişi başı günlük sınır: bir İstanbul gününde en çok `GUNLUK_ONERI_SINIRI` farklı ürüne öneri (güncellenen satır yeni
 *   öneri sayılmaz). Sayma ve yazma tek işlemde, önce ürün + kapsam, sonra kişi danışma kilidiyle.
 * - Onaylar'da yönetici öneriyi görür; "Okundu" yalnız durumu değiştirir, fiyatı ürünün sayfasında kendisi değiştirir.
 */

/** Kişi başı bir günde en çok kaç farklı ürüne fiyat önerisi */
export const GUNLUK_ONERI_SINIRI = 10;
/** Gerekçenin en uzun boyu */
export const GEREKCE_EN_UZUN = 300;

export interface FiyatOnerisiGirdisi {
  productId: number;
  /** "hepsi" ya da şube kimliği */
  kapsam: string;
  oneri: number;
  mevcutFiyat: number;
  gerekce: string;
  kanal: "sesli" | "yazili";
  userId: number;
  userName: string;
}

export type FiyatOnerisiSonucu = { ok: true; id: number; guncellendi: boolean; surum: number } | { ok: false; neden: "sinir" };

/** Öneriyi yazar (bekleyen varsa günceller). Fiyata dokunmaz */
export async function fiyatOnerisiYaz(db: DB, g: FiyatOnerisiGirdisi, now: Date): Promise<FiyatOnerisiSonucu> {
  const t = s.fiyatOnerileri;
  return db.transaction(async (tx) => {
    // İki kilit, her zaman bu sırayla (kilitlenme olmasın): ürün + kapsam (iki kişi aynı ürüne aynı anda öneri yazarsa
    // ikincisi birincinin satırını görüp günceller; tekillik kuralına takılıp hata vermez), sonra kişi (günlük sınır)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`fiyat-onerisi-urun:${g.productId}:${g.kapsam}`}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`fiyat-onerisi:${g.userId}`}))`);
    const [var_] = await tx
      .select({ id: t.id, surum: t.surum })
      .from(t)
      .where(and(eq(t.productId, g.productId), eq(t.kapsam, g.kapsam), eq(t.status, "bekliyor")))
      .limit(1)
      .for("update");
    const gerekce = g.gerekce.slice(0, GEREKCE_EN_UZUN);
    if (var_) {
      const [row] = await tx
        .update(t)
        .set({ oneri: g.oneri, mevcutFiyat: g.mevcutFiyat, gerekce, kanal: g.kanal, requestedBy: g.userId, requestedByName: g.userName, surum: var_.surum + 1, updatedAt: now })
        .where(eq(t.id, var_.id))
        .returning({ id: t.id, surum: t.surum });
      return { ok: true as const, id: row.id, guncellendi: true, surum: row.surum };
    }
    const [n] = await tx
      .select({ n: count() })
      .from(t)
      .where(and(eq(t.requestedBy, g.userId), gte(t.createdAt, gunBasi(now))));
    if (Number(n?.n ?? 0) >= GUNLUK_ONERI_SINIRI) return { ok: false as const, neden: "sinir" as const };
    const [row] = await tx
      .insert(t)
      .values({ productId: g.productId, kapsam: g.kapsam, oneri: g.oneri, mevcutFiyat: g.mevcutFiyat, gerekce, kanal: g.kanal, requestedBy: g.userId, requestedByName: g.userName, createdAt: now, updatedAt: now })
      .returning({ id: t.id, surum: t.surum });
    return { ok: true as const, id: row.id, guncellendi: false, surum: row.surum };
  });
}

export interface BekleyenFiyatOnerisi {
  id: number;
  productId: number;
  urun: string;
  boy: string;
  kapsam: string;
  oneri: number;
  mevcutFiyat: number;
  /** Ürünün bugünkü taban fiyatı (öneriden sonra değiştiyse kart söyler) */
  bugunkuFiyat: number;
  gerekce: string;
  kanal: "sesli" | "yazili";
  surum: number;
  requestedByName: string;
  updatedAt: Date;
}

/**
 * Önerinin kapsam koşulu: "Tümü"de yok; tek şubede o şubenin ve "hepsi" kapsamlı öneriler. Kapsamlı yöneticinin kümesinde
 * şubelerininkiler; bütün şubelerin önerisi yalnız işletme geneli de onunsa (kumeOrtak)
 */
function oneriKosulu(scope: BranchScope) {
  // yönetici-kapsamı: sube genel "Tümü"; küme aşağıda
  if (scope === ALL_BRANCHES) return undefined;
  const ortak = !isKume(scope) || kumeOrtak(scope) ? [ALL_BRANCHES] : [];
  return inArray(s.fiyatOnerileri.kapsam, [...(isKume(scope) ? kumeIdleri(scope) : [scope]), ...ortak]);
}

/** Kapsamın bekleyen önerileri: "Tümü"de hepsi, tek şubede o şubenin ve "hepsi" kapsamlılar; en yeni önce */
export async function bekleyenFiyatOnerileri(db: DB, scope: BranchScope, limit = 50): Promise<BekleyenFiyatOnerisi[]> {
  const t = s.fiyatOnerileri;
  const kapsamlar = oneriKosulu(scope);
  return db
    .select({
      id: t.id,
      productId: t.productId,
      urun: s.products.name,
      boy: s.products.size,
      kapsam: t.kapsam,
      oneri: t.oneri,
      mevcutFiyat: t.mevcutFiyat,
      bugunkuFiyat: s.products.price,
      gerekce: t.gerekce,
      kanal: t.kanal,
      surum: t.surum,
      requestedByName: t.requestedByName,
      updatedAt: t.updatedAt,
    })
    .from(t)
    .innerJoin(s.products, eq(s.products.id, t.productId))
    .where(and(eq(t.status, "bekliyor"), kapsamlar))
    .orderBy(desc(t.updatedAt))
    .limit(limit);
}

/** Kapsamın bekleyen öneri sayısı (asistanın onaylar_bekleyen aracı) */
export async function bekleyenFiyatOnerisiSayisi(db: DB, scope: BranchScope): Promise<number> {
  const t = s.fiyatOnerileri;
  const [r] = await db
    .select({ n: count() })
    .from(t)
    .where(and(eq(t.status, "bekliyor"), oneriKosulu(scope)));
  return Number(r?.n ?? 0);
}

/**
 * Öneriyi "okundu" yapar (yalnız gösterilen sürüm bekliyorsa). Fiyata dokunmaz. Değişen satır yoksa false (başka biri
 * okundu yaptı ya da öneri güncellendi: kart yenilenir)
 */
export async function fiyatOnerisiOkundu(db: DB, g: { id: number; surum: number; userId: number; userName: string }, now: Date): Promise<boolean> {
  const t = s.fiyatOnerileri;
  const rows = await db
    .update(t)
    .set({ status: "okundu", reviewedBy: g.userId, reviewedByName: g.userName, reviewedAt: now, updatedAt: now })
    // Şubelerle sınırlı yönetici yalnız gördüğü öneriyi okundu yapar
    .where(and(eq(t.id, g.id), eq(t.surum, g.surum), eq(t.status, "bekliyor"), oneriKosulu(kiskac(ALL_BRANCHES))))
    .returning({ id: t.id });
  return rows.length > 0;
}
