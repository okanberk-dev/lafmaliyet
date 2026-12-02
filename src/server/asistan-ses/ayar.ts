import "server-only";

import { eq } from "drizzle-orm";

import { getDb, schema as s } from "@/server/db";

import { ASISTAN_SES_AYAR_ANAHTARI, asistanSesAyariOf, type AsistanSesAyari } from "./bayrak";

/**
 * Asistanın ayarı (integration_state `asistan.settings`; ai.settings deseni). Kayıt yoksa kapalı. Yazan işlev ve
 * Ayarlar › Asistan bölümü PEL-2'de.
 */
export async function loadAsistanSesAyari(): Promise<AsistanSesAyari> {
  const [row] = await getDb().select().from(s.integrationState).where(eq(s.integrationState.key, ASISTAN_SES_AYAR_ANAHTARI)).limit(1);
  return asistanSesAyariOf(row?.value);
}
