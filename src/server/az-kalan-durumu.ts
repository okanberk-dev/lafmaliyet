import "server-only";

import { eq, inArray } from "drizzle-orm";

import { azKalanKey, haberDurumuOku, haberIlerlet, type AzHaberDurumu } from "@/lib/az-kalan-haberi";
import { schema as s, type DB } from "@/server/db";

/**
 * Azalan ürün haberinin söylenmiş kimlikleri (src/lib/az-kalan-haberi.ts): integration_state'te şube başına bir satır, yeni
 * tablo ve göç yok. Yalnız ürün kimliği ve sayaç durur; miktar, eşik ve ad yok.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export async function azHaberDurumlari(db: DB, subeler: readonly string[]): Promise<Map<string, AzHaberDurumu>> {
  const t = s.integrationState;
  const rows = subeler.length ? await db.select({ key: t.key, value: t.value }).from(t).where(inArray(t.key, subeler.map(azKalanKey))) : [];
  const m = new Map(rows.map((r) => [r.key, r.value]));
  return new Map(subeler.map((id) => [id, haberDurumuOku(m.get(azKalanKey(id)))]));
}

/**
 * Kaydı sırayla verilen az kalanlarla ilerletir (mağazada önce eski özetinki, sonra yenininki: iki özet arasında değişen eşik
 * kaybolmasın). Değişmediyse yazmaz. Eşzamanlı çağrıyı çağıran önler (kasanın özeti kendi kilidinde, sabah işi tek)
 */
export async function azHaberiIsle(tx: Tx | DB, subeId: string, listeler: readonly (readonly number[])[]): Promise<void> {
  const t = s.integrationState;
  const key = azKalanKey(subeId);
  const [r] = await tx.select({ value: t.value }).from(t).where(eq(t.key, key));
  const once = haberDurumuOku(r?.value);
  const value = listeler.reduce<AzHaberDurumu>(haberIlerlet, once);
  if (value === once || JSON.stringify(value) === JSON.stringify(once)) return;
  const updatedAt = new Date();
  await tx.insert(t).values({ key, value, updatedAt }).onConflictDoUpdate({ target: t.key, set: { value, updatedAt } });
}

/** Sabah e-postasıyla gitmiş haberlerin anahtarları (notification_log); anahtar şubeyi taşır, başka şubenin satırı okunmaz */
export async function gonderilmisHaberler(db: DB, anahtarlar: readonly string[]): Promise<Set<string>> {
  const t = s.notificationLog;
  return new Set((await db.select({ key: t.key }).from(t).where(inArray(t.key, [...anahtarlar]))).map((r) => r.key));
}
