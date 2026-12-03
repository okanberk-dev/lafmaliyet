import "server-only";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { eq } from "drizzle-orm";

import { getDb, schema as s } from "@/server/db";

import { loadAsistanSesAyari } from "./ayar";
import { asistanSesAyariOku } from "./bayrak";
import { telaffuzSdkIstemcisi } from "./telaffuz-sdk";
import { TELAFFUZ_DURUM_ANAHTARI, telaffuzDurumuOf, telaffuzEsitle, type TelaffuzSonucu } from "./telaffuz";

/*
 * Sabah işinin telaffuz adımı (src/app/api/cron/gunluk/route.ts; docs/ASISTAN-SES.md › Telaffuz sözlüğü). Adlar panelin
 * verisinden: etkin şubeler, Ayarlar › Asistan'daki işletme adı, kategoriler, etkin ürünler ve hammaddeler. Durum integration_state
 * `asistan.telaffuz`'da (göç yok). API anahtarı yalnız sunucuda; hiçbir yanıta ve günlüğe yazılmaz.
 */

/** ElevenLabs çağrısının en uzun süresi (sabah işinin kuyruğu 55 sn) */
const ISTEK_SURESI_SN = 8;

async function panelAdlari(): Promise<string[]> {
  const db = getDb();
  const [subeler, kategoriler, urunler, hammaddeler, ayar] = await Promise.all([
    db.select({ ad: s.branches.name }).from(s.branches).where(eq(s.branches.active, true)),
    db.select({ ad: s.categories.name }).from(s.categories),
    db.select({ ad: s.products.name }).from(s.products).where(eq(s.products.active, true)),
    db.select({ ad: s.ingredients.name }).from(s.ingredients),
    loadAsistanSesAyari(),
  ]);
  return [...subeler, ...kategoriler, ...urunler, ...hammaddeler].map((x) => x.ad).concat(ayar.isletmeAdi ? [ayar.isletmeAdi] : []);
}

export async function asistanTelaffuzGuncelle(now = new Date()): Promise<TelaffuzSonucu> {
  return telaffuzEsitle({
    acik: async () => (await asistanSesAyariOku(process.env, loadAsistanSesAyari)) !== null,
    agentId: process.env.ELEVENLABS_PANEL_AGENT_ID,
    adlar: panelAdlari,
    durumOku: async () => {
      const [row] = await getDb().select().from(s.integrationState).where(eq(s.integrationState.key, TELAFFUZ_DURUM_ANAHTARI)).limit(1);
      return telaffuzDurumuOf(row?.value);
    },
    durumYaz: async (d) => {
      await getDb()
        .insert(s.integrationState)
        .values({ key: TELAFFUZ_DURUM_ANAHTARI, value: d })
        .onConflictDoUpdate({ target: s.integrationState.key, set: { value: d, updatedAt: new Date() } });
    },
    istemci: () => telaffuzSdkIstemcisi(new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY!.trim(), timeoutInSeconds: ISTEK_SURESI_SN, maxRetries: 0 })),
    now: () => now,
  });
}
