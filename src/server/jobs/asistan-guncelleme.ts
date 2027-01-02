import "server-only";

import { eq, sql } from "drizzle-orm";

import { appUrl } from "@/server/auth/tokens";
import { getDb, schema as s } from "@/server/db";

/**
 * Sesli asistanın kendiliğinden güncellemesinin tetiği (docs/ASISTAN-SES.md › Kendiliğinden güncelleme): panelin yeni sürümü
 * çıkınca zaten gelen bir istek (kasanın bağlantı sorusu, açık panel sekmesi, kontrol listesi işi) yanıttan sonra bakar ve
 * /api/cron/asistan'ı Vercel'in çağırdığı gibi (CRON_SECRET) çağırır. Uç çağrılır, iş burada çalışmaz: kendi 60 saniyesi olur
 * ve sık gelen istekler asistanın araç tanımlarını yüklemez. Fark olup olmadığına uç bakar; aynıysa ElevenLabs'e sorulmaz.
 */
export const ASISTAN_GUNCELLEME_ANAHTARI = "asistan.kurulum.oto";
/** Aynı süreçte en çok 10 dakikada bir bakılır (tek küçük sorgu) */
const BAKIS_ARASI_MS = 10 * 60_000;
/** Bu sürümü güncel görülen süreç bu kadar bakmaz */
const GUNCEL_ARASI_MS = 3 * 3_600_000;
/** Sürüm aynıyken günde bir: yeni şube ve ürün adları dinleme sözcüklerine girsin */
const AYNI_SURUM_SAAT = 24;
/** Duran güncelleme yarım saat arayla, sürüm başına günde en çok bu kadar denenir */
const DENEME_ARASI_DK = 30;
const DENEME_EN_COK = 4;
/** Çağrının yanıtı bu kadar beklenir: iş kendi başına sürer, sonucunu kendisi yazar */
const BEKLEME_MS = 8_000;

let sonrakiBakis = -Infinity;

/** Testler için */
export function asistanBakisiniSifirla(): void {
  sonrakiBakis = -Infinity;
}

const surum = () => process.env.VERCEL_GIT_COMMIT_SHA?.trim() || "bilinmiyor";

/** Bu istek baksın mı (sorgusuz): canlı panel, anahtarlar var, son bakıştan yeterince geçti */
export function claimAsistanGuncelleme(now = new Date()): boolean {
  const e = process.env;
  if (e.VERCEL_ENV !== "production" || !e.CRON_SECRET || !e.ELEVENLABS_API_KEY?.trim() || !e.ELEVENLABS_PANEL_AGENT_ID?.trim()) return false;
  if (now.getTime() < sonrakiBakis) return false;
  sonrakiBakis = now.getTime() + BAKIS_ARASI_MS;
  return true;
}

/** Aynı anda bakan isteklerden yalnız biri `true` alır: sürüm yeni, günü doldu ya da duran denemenin sırası geldi */
async function sahiplen(now: Date): Promise<boolean> {
  const t = s.integrationState;
  const at = now.toISOString();
  const yeniTur = sql`(${t.value}->>'surum' is distinct from ${surum()}::text or (${t.value}->>'ilk')::timestamptz <= ${at}::timestamptz - make_interval(hours => ${AYNI_SURUM_SAAT}::int))`;
  const rows = await getDb()
    .insert(t)
    .values({ key: ASISTAN_GUNCELLEME_ANAHTARI, value: { surum: surum(), ilk: at, at, n: 1, tamam: false } })
    .onConflictDoUpdate({
      target: t.key,
      set: {
        value: sql`jsonb_build_object('surum', ${surum()}::text, 'ilk', case when ${yeniTur} then ${at}::text else ${t.value}->>'ilk' end, 'at', ${at}::text, 'n', case when ${yeniTur} then 1 else (${t.value}->>'n')::int + 1 end, 'tamam', false)`,
        updatedAt: now,
      },
      setWhere: sql`${yeniTur} or (${t.value}->>'tamam' = 'false' and (${t.value}->>'n')::int < ${DENEME_EN_COK}::int and (${t.value}->>'at')::timestamptz <= ${at}::timestamptz - make_interval(mins => ${DENEME_ARASI_DK}::int))`,
    })
    .returning({ key: t.key });
  return rows.length > 0;
}

/** Uç işini bitirince: bu turda yeniden çağrılmasın */
export async function asistanGuncellemesiTamam(): Promise<void> {
  const t = s.integrationState;
  await getDb()
    .update(t)
    .set({ value: sql`${t.value} || '{"tamam": true}'::jsonb` })
    .where(eq(t.key, ASISTAN_GUNCELLEME_ANAHTARI));
}

/** Gerekiyorsa ucu çağırır. Hata fırlatmaz (yanıttan sonra çalışır) */
export async function asistanGuncellemesiniTetikle(now = new Date()): Promise<"bekle" | "cagrildi" | "hata"> {
  try {
    if (!(await sahiplen(now))) {
      sonrakiBakis = now.getTime() + GUNCEL_ARASI_MS;
      const [r] = await getDb().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, ASISTAN_GUNCELLEME_ANAHTARI)).limit(1);
      // Duran deneme beklerken yarım saat sonra yeniden bakılsın
      if ((r?.value as { tamam?: boolean } | undefined)?.tamam === false) sonrakiBakis = now.getTime() + BAKIS_ARASI_MS;
      return "bekle";
    }
    const url = new URL("/api/cron/asistan", appUrl());
    // Anahtar açık ağdan şifresiz ya da yönlendirilen adrese gitmez
    if (url.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("panelin adresi https değil");
    const r = await fetch(url, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(BEKLEME_MS) }).catch((e: Error) => {
      if (e.name === "TimeoutError") return null;
      throw e;
    });
    await r?.body?.cancel();
    if (r && !r.ok) console.warn(`[asistan-ses] kendiliğinden güncelleme HTTP ${r.status}`);
    return "cagrildi";
  } catch (e) {
    console.error("[asistan-ses] kendiliğinden güncelleme", e);
    return "hata";
  }
}
