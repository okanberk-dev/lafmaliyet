import { and, count, desc, eq, gte, lt, sql, sum } from "drizzle-orm";

import { todayTR } from "@/lib/reminders";
import type { DB } from "@/server/db";
import * as s from "@/server/db/schema";

import type { AsistanKanali } from "./belirtec";
import type { SesAyToplami } from "./tavan";
import type { GorusmeKaydi } from "./webhook";

/*
 * Asistanın oturum ve görüşme kayıtları (docs/ASISTAN-SES.md › Oturum ucu, Görüşme kaydı). Veritabanı dışarıdan verilir
 * (testler kendi geçici veritabanıyla çağırır); "server-only" yok, yalnız sunucu modülleri içe aktarır.
 *
 * - Kişi başı günlük görüşme sınırı asistan_oturumlari'ndan sayılır (İstanbul günü). Sayma ve yazma tek işlemde, kişiye
 *   özel danışma kilidiyle: aynı anda gelen iki istek sınırı aşamaz (çok örnekli sunucuda da).
 * - Görüşme `conversation_id` ile tekildir: aynı olay iki kez gelirse ikincisi yazılmaz.
 * - Saklama 90 gün: günlük iş eski görüşme ve oturum satırlarını siler.
 */

/** Görüşme ve oturum satırlarının saklama süresi (gün; sahibin kararı, EL1 planı §12 karar 6) */
export const SAKLAMA_GUN = 90;

/** İstanbul'da bugünün başı */
export const gunBasi = (now: Date) => new Date(`${todayTR(now)}T00:00:00+03:00`);
/** İstanbul'da bu ayın başı */
export const ayBasi = (now: Date) => new Date(`${todayTR(now).slice(0, 7)}-01T00:00:00+03:00`);

export interface OturumKaydiGirdisi {
  kimlik: string;
  userId: number;
  userName: string;
  rol: string;
  kanal: AsistanKanali;
  /** "hepsi" ya da şube kimlikleri */
  kapsam: "hepsi" | readonly string[];
  /** Görüşmenin bağlı olduğu ekran şubesi */
  sube?: string | null;
}

/** Kişinin bugünkü oturum sayısı */
export async function bugunkuOturumSayisi(db: DB, userId: number, now: Date): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(s.asistanOturumlari)
    .where(and(eq(s.asistanOturumlari.userId, userId), gte(s.asistanOturumlari.createdAt, gunBasi(now))));
  return Number(r?.n ?? 0);
}

/**
 * Oturum satırını yazar; kişinin bugünkü oturumu `sinir`e ulaştıysa yazmaz. Sayma ve yazma kişiye özel kilitle tek
 * işlemde
 */
export async function oturumKaydet(db: DB, g: OturumKaydiGirdisi, sinir: number, now: Date): Promise<{ ok: true; id: number } | { ok: false }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`asistan-oturum:${g.userId}`}))`);
    const [r] = await tx
      .select({ n: count() })
      .from(s.asistanOturumlari)
      .where(and(eq(s.asistanOturumlari.userId, g.userId), gte(s.asistanOturumlari.createdAt, gunBasi(now))));
    if (Number(r?.n ?? 0) >= sinir) return { ok: false as const };
    const [row] = await tx
      .insert(s.asistanOturumlari)
      .values({ kimlik: g.kimlik, userId: g.userId, userName: g.userName, rol: g.rol, kanal: g.kanal, kapsam: g.kapsam === "hepsi" ? "hepsi" : g.kapsam.join(","), sube: g.sube ?? null, createdAt: now })
      .returning({ id: s.asistanOturumlari.id });
    return { ok: true as const, id: row.id };
  });
}

export interface BulunanOturum {
  id: number;
  userId: number | null;
  userName: string;
  rol: string;
  kanal: AsistanKanali;
}

/** Oturum kimliğinden oturum (webhook görüşmeyi kişiye bağlar); yoksa null */
export async function oturumBul(db: DB, kimlik: string): Promise<BulunanOturum | null> {
  const [r] = await db
    .select({ id: s.asistanOturumlari.id, userId: s.asistanOturumlari.userId, userName: s.asistanOturumlari.userName, rol: s.asistanOturumlari.rol, kanal: s.asistanOturumlari.kanal })
    .from(s.asistanOturumlari)
    .where(eq(s.asistanOturumlari.kimlik, kimlik))
    .limit(1);
  return r ?? null;
}

/** Sesle iş isteğinin görüşmesi (islem.ts): kimin, hangi şube için, ne zaman açıldı; yoksa null */
export async function sesGorusmesi(db: DB, kimlik: string): Promise<{ id: number; userId: number | null; sube: string | null; createdAt: Date } | null> {
  const o = s.asistanOturumlari;
  const [r] = await db.select({ id: o.id, userId: o.userId, sube: o.sube, createdAt: o.createdAt }).from(o).where(eq(o.kimlik, kimlik)).limit(1);
  return r ?? null;
}

/** Sesle istenen bir işin süresi ve hatası görüşmenin satırına eklenir (söz, işin adı ya da sonucu yazılmaz) */
export async function islemOlc(db: DB, oturumId: number, ms: number, hata: boolean): Promise<void> {
  const o = s.asistanOturumlari;
  await db
    .update(o)
    .set({
      islemSayisi: sql`${o.islemSayisi} + 1`,
      islemMs: sql`${o.islemMs} + ${ms}::int`,
      islemEnUzunMs: sql`greatest(${o.islemEnUzunMs}, ${ms}::int)`,
      ...(hata ? { islemHatasi: sql`${o.islemHatasi} + 1` } : {}),
    })
    .where(eq(o.id, oturumId));
}

/** Görüşmeyi yazar; aynı conversation_id varsa yazmaz ("vardi") */
export async function gorusmeKaydet(db: DB, k: GorusmeKaydi): Promise<"yeni" | "vardi"> {
  const rows = await db
    .insert(s.asistanGorusmeleri)
    .values({
      conversationId: k.conversationId,
      oturumId: k.oturumId,
      userId: k.userId,
      userName: k.userName,
      rol: k.rol,
      kanal: k.kanal,
      baslangic: k.baslangic,
      sureSn: k.sureSn,
      aracSayisi: k.aracSayisi,
      aracAdlari: k.aracAdlari,
      kredi: k.kredi,
      llmKredi: k.llmKredi,
      usd: k.usd,
      durum: k.durum,
      hata: k.hata,
      dokum: k.dokum,
    })
    .onConflictDoNothing({ target: s.asistanGorusmeleri.conversationId })
    .returning({ id: s.asistanGorusmeleri.id });
  return rows.length ? "yeni" : "vardi";
}

export interface AyMaliyeti {
  gorusme: number;
  kredi: number;
  /** ElevenLabs'in bildirdiği USD toplamı (bildirilen satırlarda) */
  usd: number;
  /** USD bildirmeyen görüşme sayısı */
  usdsuz: number;
}

/** Bu ayın (İstanbul) görüşme sayısı, kredi ve USD toplamı */
export async function ayMaliyeti(db: DB, now: Date): Promise<AyMaliyeti> {
  const [r] = await db
    .select({
      n: count(),
      kredi: sum(s.asistanGorusmeleri.kredi),
      usd: sum(s.asistanGorusmeleri.usd),
      usdsuz: sql<number>`count(*) filter (where ${s.asistanGorusmeleri.usd} is null)`,
    })
    .from(s.asistanGorusmeleri)
    .where(gte(s.asistanGorusmeleri.createdAt, ayBasi(now)));
  return { gorusme: Number(r?.n ?? 0), kredi: Number(r?.kredi ?? 0), usd: Number(r?.usd ?? 0), usdsuz: Number(r?.usdsuz ?? 0) };
}

/** Bu ayın (İstanbul) sesli görüşmeleri ve sesten yazılı asistana giden sorular: aylık tutar sınırının girdisi (tavan.ts) */
export async function sesAyToplami(db: DB, now: Date): Promise<SesAyToplami> {
  const g = s.asistanGorusmeleri;
  const o = s.asistanOturumlari;
  const bas = ayBasi(now);
  const [[r], [k], [c]] = await Promise.all([
    db
      .select({
        usd: sum(g.usd),
        kredi: sql<number>`coalesce(sum(${g.kredi}) filter (where ${g.usd} is null), 0)`,
        usdsuzSn: sql<number>`coalesce(sum(${g.sureSn}) filter (where ${g.usd} is null), 0)`,
        kredisizSn: sql<number>`coalesce(sum(${g.sureSn}) filter (where ${g.usd} is null and ${g.kredi} is null), 0)`,
      })
      .from(g)
      .where(and(gte(g.createdAt, bas), eq(g.kanal, "sesli"))),
    db
      .select({ n: count() })
      .from(o)
      .where(and(gte(o.createdAt, bas), eq(o.kanal, "sesli"), sql`not exists (select 1 from ${g} where ${g.oturumId} = ${o.id})`)),
    db
      .select({ usd: sum(s.aiCalls.costUsd) })
      .from(s.aiCalls)
      .where(and(gte(s.aiCalls.at, bas), eq(s.aiCalls.feature, "asistan_ses"))),
  ]);
  return { usd: Number(r?.usd ?? 0), kredi: Number(r?.kredi ?? 0), usdsuzSn: Number(r?.usdsuzSn ?? 0), kredisizSn: Number(r?.kredisizSn ?? 0), kayitsiz: Number(k?.n ?? 0), kopruUsd: Number(c?.usd ?? 0) };
}

/** Kırılımın ham satırı: İstanbul günü, kişi ve kanal başına toplam (Ayarlar › Asistan'ın maliyet ayrıntısı) */
export interface KirilimSatiri {
  /** YYYY-MM-DD (İstanbul) */
  gun: string;
  /** Kişinin adı (görüşmedeki; yoksa null) */
  kisi: string | null;
  kanal: "sesli" | "yazili" | null;
  gorusme: number;
  kredi: number;
  usd: number;
  usdsuz: number;
}

/** Bu ayın (İstanbul) görüşmeleri gün, kişi ve kanal başına; yalnız asistan_gorusmeleri (dış çağrı yok) */
export async function ayKirilimSatirlari(db: DB, now: Date): Promise<KirilimSatiri[]> {
  const g = s.asistanGorusmeleri;
  const gun = sql<string>`to_char(${g.createdAt} at time zone 'Europe/Istanbul', 'YYYY-MM-DD')`;
  const rows = await db
    .select({
      gun,
      kisi: g.userName,
      kanal: g.kanal,
      n: count(),
      kredi: sum(g.kredi),
      usd: sum(g.usd),
      usdsuz: sql<number>`count(*) filter (where ${g.usd} is null)`,
    })
    .from(g)
    .where(gte(g.createdAt, ayBasi(now)))
    .groupBy(gun, g.userName, g.kanal);
  return rows.map((r) => ({ gun: r.gun, kisi: r.kisi, kanal: r.kanal, gorusme: Number(r.n ?? 0), kredi: Number(r.kredi ?? 0), usd: Number(r.usd ?? 0), usdsuz: Number(r.usdsuz ?? 0) }));
}

/** Görüşmede sesle istenen işlerin ölçümü (oturum satırından): sözün bitişinden panelin sonucuna; eski görüşmede null */
export interface IsOlcumu {
  islemSayisi: number | null;
  islemMs: number | null;
  islemEnUzunMs: number | null;
  islemHatasi: number | null;
}

const IS_OLCUMU = {
  islemSayisi: s.asistanOturumlari.islemSayisi,
  islemMs: s.asistanOturumlari.islemMs,
  islemEnUzunMs: s.asistanOturumlari.islemEnUzunMs,
  islemHatasi: s.asistanOturumlari.islemHatasi,
};

export type GorusmeSatiri = Omit<typeof s.asistanGorusmeleri.$inferSelect, "dokum"> & IsOlcumu;

/** Görüşmeler sayfasının listesi (en yeni önce; döküm yok) */
export async function gorusmeListesi(db: DB, limit = 100, offset = 0): Promise<GorusmeSatiri[]> {
  const g = s.asistanGorusmeleri;
  return db
    .select({
      id: g.id,
      conversationId: g.conversationId,
      oturumId: g.oturumId,
      userId: g.userId,
      userName: g.userName,
      rol: g.rol,
      kanal: g.kanal,
      baslangic: g.baslangic,
      sureSn: g.sureSn,
      aracSayisi: g.aracSayisi,
      aracAdlari: g.aracAdlari,
      kredi: g.kredi,
      llmKredi: g.llmKredi,
      usd: g.usd,
      durum: g.durum,
      hata: g.hata,
      createdAt: g.createdAt,
      ...IS_OLCUMU,
    })
    .from(g)
    .leftJoin(s.asistanOturumlari, eq(s.asistanOturumlari.id, g.oturumId))
    .orderBy(desc(g.createdAt), desc(g.id))
    .limit(limit)
    .offset(offset);
}

/** Tek görüşme (döküm dahil); yoksa null */
export async function gorusme(db: DB, id: number): Promise<typeof s.asistanGorusmeleri.$inferSelect | null> {
  const [r] = await db.select().from(s.asistanGorusmeleri).where(eq(s.asistanGorusmeleri.id, id)).limit(1);
  return r ?? null;
}

/** Saklama sınırı: bu andan eski görüşme ve oturum satırları silinir (tam 90 × 24 saat önce) */
export const saklamaSiniri = (now: Date) => new Date(now.getTime() - SAKLAMA_GUN * 24 * 60 * 60 * 1000);

/**
 * Saklama süresi (90 gün) dolan görüşme ve oturum satırlarını siler; silinen sayılar. Satır bütünüyle silinir: döküm, kişi
 * adı ve rol de gider (ayın maliyeti için 90 gün yeter: kart yalnız bu ayı okur). Ses zaten hiç saklanmaz
 */
export async function asistanKayitlariniTemizle(db: DB, now: Date): Promise<{ gorusme: number; oturum: number }> {
  const sinir = saklamaSiniri(now);
  const g = await db.delete(s.asistanGorusmeleri).where(lt(s.asistanGorusmeleri.createdAt, sinir)).returning({ id: s.asistanGorusmeleri.id });
  const o = await db.delete(s.asistanOturumlari).where(lt(s.asistanOturumlari.createdAt, sinir)).returning({ id: s.asistanOturumlari.id });
  return { gorusme: g.length, oturum: o.length };
}
