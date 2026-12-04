import "server-only";

import { inArray, like, sql } from "drizzle-orm";

import { posYerelUrunlerKey, readSaklananYerelUrunler, type SaklananYerelUrunler, type YerelUrunListesi } from "@/lib/asilpos/yerel-urunler";
import { schema as s, type DB } from "@/server/db";

/**
 * Kasanın yerel ürün listesinin saklanması (K7; integration_state › `pos_yerel_urunler:<şube>`, tek satır). Gün sonu
 * ucu (status.ts) yazar, Ürünler › "Kasada var, panelde yok" (yerel-urunler.ts) okur. Ağır içe aktarma yok: gün sonu
 * yolunda çalışır.
 */

type Exec = Pick<DB, "execute">;

/**
 * Şubenin son listesini yazar: yalnız saklanandan yeni (`at`) liste üzerine yazar (yeniden gönderilen eski gün o anın
 * listesini taşır; sıra karışırsa eski liste yenisini ezmez). Dönen: yazıldı mı
 */
export async function saveYerelUrunler(db: Exec, branchId: string, liste: YerelUrunListesi, now: Date = new Date()): Promise<boolean> {
  const value = JSON.stringify({ ...liste, alindi: now.toISOString() } satisfies SaklananYerelUrunler);
  const rows = (await db.execute(sql`
    insert into integration_state (key, value) values (${posYerelUrunlerKey(branchId)}, ${value}::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()
    where coalesce(integration_state.value ->> 'at', '') <= excluded.value ->> 'at'
    returning key`)) as unknown as { key: string }[];
  return rows.length > 0;
}

/** Şubelerin saklanan listeleri (bozuk satır yok sayılır) */
export async function readYerelUrunler(db: DB, branchIds?: readonly string[]): Promise<Map<string, SaklananYerelUrunler>> {
  const prefix = posYerelUrunlerKey("");
  const rows = await db
    .select({ key: s.integrationState.key, value: s.integrationState.value })
    .from(s.integrationState)
    .where(branchIds ? inArray(s.integrationState.key, branchIds.map(posYerelUrunlerKey)) : like(s.integrationState.key, `${prefix}%`));
  const out = new Map<string, SaklananYerelUrunler>();
  for (const r of rows) {
    const liste = readSaklananYerelUrunler(r.value);
    if (liste) out.set(r.key.slice(prefix.length), liste);
  }
  return out;
}

