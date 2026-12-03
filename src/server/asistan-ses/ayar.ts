import "server-only";

import { eq } from "drizzle-orm";

import { getDb, schema as s } from "@/server/db";

import { ASISTAN_SES_AYAR_ANAHTARI, asistanSesAyariOf, type AsistanSesAyari } from "./bayrak";

/**
 * Asistanın ayarı (integration_state `asistan.settings`; ai.settings deseni). Kayıt yoksa kapalı; PEL-1'in `{ enabled }`
 * kaydı aynen okunur, eksik alan varsayılana düşer (src/server/asistan-ses/bayrak.ts › asistanSesAyariOf).
 */
export async function loadAsistanSesAyari(): Promise<AsistanSesAyari> {
  const [row] = await getDb().select().from(s.integrationState).where(eq(s.integrationState.key, ASISTAN_SES_AYAR_ANAHTARI)).limit(1);
  return asistanSesAyariOf(row?.value);
}

/** Verilen alanları kayda yazar (gerisi kalır); yazılan değer yeniden ayrıştırılır, bozuk alan kaydedilmez */
export async function saveAsistanSesAyari(patch: Partial<AsistanSesAyari>): Promise<AsistanSesAyari> {
  const next = asistanSesAyariOf({ ...(await loadAsistanSesAyari()), ...patch });
  await getDb()
    .insert(s.integrationState)
    .values({ key: ASISTAN_SES_AYAR_ANAHTARI, value: next })
    .onConflictDoUpdate({ target: s.integrationState.key, set: { value: next, updatedAt: new Date() } });
  return next;
}
