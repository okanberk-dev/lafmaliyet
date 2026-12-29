import "server-only";

import { sql } from "drizzle-orm";

import { TELAFI_ARASI_DK, TELAFI_GUNDE, telafiDurumu, telafiZamani } from "@/lib/gunluk-telafi";
import { trClock } from "@/lib/job-health";
import { appUrl } from "@/server/auth/tokens";
import { getDb, schema as s } from "@/server/db";

import { loadJobRuns } from "./runs";

/**
 * Sabah işinin gün içindeki telafisi (docs/BILDIRIMLER.md › Sabah işi yarım kaldıysa; kuralı src/lib/gunluk-telafi.ts): zaten
 * gelen bir istek (kasanın bağlantı sorusu, açık panel sekmesi, kontrol listesi işi) yanıttan sonra bakar; bugünkü iş
 * veritabanı kapalıyken çalışamadıysa kendi ucumuz, Vercel'in çağırdığı gibi (CRON_SECRET) çağrılır. Uç çağrılır, iş burada
 * çalıştırılmaz: kendi 60 saniyesi olur ve isteği yapanın oturumu ile şube seçimi işe karışmaz.
 */
const TELAFI_ANAHTARI = "gunluk_telafi";
/** Aynı süreçte en çok 10 dakikada bir bakılır (tek küçük sorgu); işi tamam görülen gün bir daha bakılmaz */
const BAKIS_ARASI_MS = 10 * 60_000;
/** Çağrının yanıtı bu kadar beklenir: iş kendi başına sürer, sonucunu job_runs'a kendisi yazar */
const BEKLEME_MS = 8_000;

let sonBakis = -Infinity;
let tamamGun = "";

/** Testler için */
export function telafiyiSifirla(): void {
  sonBakis = -Infinity;
  tamamGun = "";
}

/** Bu istek baksın mı (sorgusuz): telafi saati, anahtar var, bugün tamam görülmedi, son bakıştan 10 dakika geçti */
export function claimGunlukTelafi(now = new Date()): boolean {
  if (!process.env.CRON_SECRET || !telafiZamani(now)) return false;
  if (tamamGun === trClock(now).day || now.getTime() - sonBakis < BAKIS_ARASI_MS) return false;
  sonBakis = now.getTime();
  return true;
}

/** Günde en çok üç, denemeler arası en az yarım saat: aynı anda bakan isteklerden yalnız biri `true` alır */
async function sahiplen(gun: string, now: Date): Promise<boolean> {
  const t = s.integrationState;
  const at = now.toISOString();
  const rows = await getDb()
    .insert(t)
    .values({ key: TELAFI_ANAHTARI, value: { gun, n: 1, at } })
    .onConflictDoUpdate({
      target: t.key,
      set: {
        value: sql`jsonb_build_object('gun', ${gun}::text, 'n', case when ${t.value}->>'gun' = ${gun}::text then (${t.value}->>'n')::int + 1 else 1 end, 'at', ${at}::text)`,
        updatedAt: now,
      },
      setWhere: sql`${t.value}->>'gun' is distinct from ${gun}::text or ((${t.value}->>'n')::int < ${TELAFI_GUNDE}::int and (${t.value}->>'at')::timestamptz <= ${at}::timestamptz - make_interval(mins => ${TELAFI_ARASI_DK}::int))`,
    })
    .returning({ key: t.key });
  return rows.length > 0;
}

/** Bugünkü sabah işine bakar, gerekiyorsa ucu çağırır. Hata fırlatmaz (yanıttan sonra çalışır) */
export async function gunlukTelafi(now = new Date()): Promise<"tamam" | "bekle" | "cagrildi" | "hata"> {
  try {
    const gun = trClock(now).day;
    // Yalnız burada ve gecikmeli: uyarı modülü e-posta şablonlarını da yükler
    const { isProductionRuntime } = await import("./alerts");
    const durum = isProductionRuntime() ? telafiDurumu(await loadJobRuns(1, now), now) : "tamam";
    if (durum === "tamam") tamamGun = gun;
    if (durum !== "gerek") return durum;
    if (!(await sahiplen(gun, now))) return "bekle";
    const url = new URL("/api/cron/gunluk", appUrl());
    // Anahtar açık ağdan şifresiz ya da yönlendirilen adrese gitmez
    if (url.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("panelin adresi https değil");
    console.warn("[cron] bugünkü sabah işi tamamlanmamış, yeniden çağrılıyor");
    const r = await fetch(url, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(BEKLEME_MS) }).catch((e: Error) => {
      if (e.name === "TimeoutError") return null;
      throw e;
    });
    await r?.body?.cancel();
    if (r && !r.ok) console.warn(`[cron] sabah işinin telafisi HTTP ${r.status}`);
    return "cagrildi";
  } catch (e) {
    console.error("[cron] sabah işinin telafisi", e);
    return "hata";
  }
}
