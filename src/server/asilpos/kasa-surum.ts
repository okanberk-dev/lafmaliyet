import "server-only";

import { sql } from "drizzle-orm";

import { KANAL_ALANI } from "@/lib/asilpos/eski-adlar";
import { asilposSettingsHref } from "@/lib/asilpos/kart-yolu";
import { gerideKalanlar, gerideKalanMetni, kanalCoz, type KanalSurumu, type KasaSurumRaporu } from "@/lib/asilpos/kasa-surum";
import { LEGACY_POS_BRANCH_ID } from "@/lib/pos/tills";
import { addDays, todayTR } from "@/lib/reminders";
import type { Dil } from "@/lib/dil";
import { zilGunu } from "@/lib/zil-metin";
import type { PanelNotification } from "@/server/actions/notifications";
import { getDb, schema as s, type DB } from "@/server/db";
import { loadPosTills } from "@/server/pos/tills";

/**
 * Kasanın sürümü (TUT-1 PR-6, panel payı; saf kurallar src/lib/asilpos/kasa-surum.ts). Bağlantı sorusunun `ksurum`'u
 * yanıttan sonra şubenin satırına yazılır (integration_state › `pos_kasa_surum:<şube>` = `{ surum, build, at }`); aynı sürüm en
 * çok 6 saatte bir yeniden yazılır (her 10 dakikalık soru veritabanına yazmasın). Zil (yalnız yönetici, Sistem) kanalın
 * son derlemesinden geride kalan kasayı söyler. Kanal (`ASILPOS_GUNCELLEME_URL`, varsayılan AsilPOS Uzaktan'ın
 * `/guncelleme/surum.json`'u) 15 dakika önbellekte; okunamazsa uyarı yok.
 */

export const kasaSurumKey = (branchId: string) => `pos_kasa_surum:${branchId}`;
const YENIDEN_YAZ_MS = 6 * 3_600_000;

/** Kasanın bildirdiği sürüm (yanıttan sonra; hata yanıtı bozmaz) */
export async function noteKasaSurum(db: Pick<DB, "execute">, branchId: string, surum: string, build: number | null, now: Date = new Date()): Promise<void> {
  try {
    const value = JSON.stringify({ surum, build, at: now.toISOString() });
    const eski = new Date(now.getTime() - YENIDEN_YAZ_MS).toISOString();
    await db.execute(sql`
      insert into integration_state (key, value) values (${kasaSurumKey(branchId)}, ${value}::jsonb)
      on conflict (key) do update set value = excluded.value, updated_at = now()
        where integration_state.value ->> 'surum' is distinct from ${surum} or integration_state.value ->> 'build' is distinct from ${build === null ? null : String(build)}
          or (integration_state.value ->> 'at') < ${eski}`);
  } catch (e) {
    console.error("[asilpos baglanti] kasa sürümü yazılamadı:", e instanceof Error ? e.message : e);
  }
}

/** Açık kasaların son bildirdiği sürümler (bildirmeyen kasa listede yok) */
export async function readKasaSurumleri(db: DB = getDb()): Promise<KasaSurumRaporu[]> {
  const { active } = await loadPosTills(db);
  if (!active.length) return [];
  const [rows, branches] = await Promise.all([
    db.execute(sql`select key, value from integration_state where key in (${sql.join(active.map((id) => sql`${kasaSurumKey(id)}`), sql`, `)})`) as unknown as Promise<{ key: string; value: unknown }[]>,
    db.select({ id: s.branches.id, name: s.branches.name, currency: s.branches.currency }).from(s.branches),
  ]);
  const kutuk = new Map(branches.map((b) => [b.id, b]));
  return rows.flatMap((r) => {
    const v = r.value as { surum?: unknown; build?: unknown; at?: unknown } | null;
    const branchId = r.key.slice(kasaSurumKey("").length);
    if (!v || typeof v.surum !== "string" || typeof v.at !== "string") return [];
    return [{ branchId, name: kutuk.get(branchId)?.name ?? branchId, currency: kutuk.get(branchId)?.currency, surum: v.surum, build: typeof v.build === "number" ? v.build : null, at: v.at }];
  });
}

/** Bir şubenin kasasının son bildirdiği sürüm (Şube ayarları › İşletme adı ve fiş); yoksa ya da okunamazsa null */
export async function readKasaSurumu(branchId: string, db: Pick<DB, "execute"> = getDb()): Promise<string | null> {
  try {
    const rows = (await db.execute(sql`select value from integration_state where key = ${kasaSurumKey(branchId)}`)) as unknown as { value: unknown }[];
    const v = rows[0]?.value as { surum?: unknown } | null | undefined;
    return v && typeof v.surum === "string" ? v.surum : null;
  } catch (e) {
    console.error("[asilpos] kasa sürümü okunamadı:", e instanceof Error ? e.message : e);
    return null;
  }
}

export const GUNCELLEME_KANALI_VARSAYILAN = `https://${KANAL_ALANI}/guncelleme/surum.json`;
const KANAL_ONBELLEK_MS = 15 * 60_000;
let kanalOnbellek: { at: number; kanal: KanalSurumu | null } | null = null;

/** Güncelleme kanalının son sürümü (önbellekli; okunamazsa null) */
export async function kanalSurumu(fetchImpl: typeof fetch = fetch, now: number = Date.now(), env: Record<string, string | undefined> = process.env): Promise<KanalSurumu | null> {
  if (kanalOnbellek && now - kanalOnbellek.at < KANAL_ONBELLEK_MS) return kanalOnbellek.kanal;
  const url = (env.ASILPOS_GUNCELLEME_URL ?? "").trim() || GUNCELLEME_KANALI_VARSAYILAN;
  let kanal: KanalSurumu | null = null;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(4_000), cache: "no-store" });
    if (res.ok) kanal = kanalCoz(await res.json());
  } catch {
    kanal = null;
  }
  kanalOnbellek = { at: now, kanal };
  return kanal;
}

/** Önbelleği düşürür (testler) */
export const kanalOnbellegiSifirla = () => {
  kanalOnbellek = null;
};

/**
 * Zilin Sistem başlığında geride kalan kasa (yalnız yönetici): "Marina kasası eski sürümde (0.7.0)". Kimlik şube, kasanın
 * sürümü ve kanalın sürümünden: kasa güncellenince satır kalkar, yeni bir sürümde yeniden okunmamış olur. Şube seçimine
 * bakılmaz (kasa sürümü işletme geneli bir bakım işidir). Kasanın AsilPOS kartına götürür (asilposSettingsHref)
 */
export async function kasaSurumBell(db: DB = getDb(), now: Date = new Date(), fetchImpl: typeof fetch = fetch, dil: Dil = "tr"): Promise<PanelNotification[]> {
  const raporlar = await readKasaSurumleri(db);
  if (!raporlar.length) return [];
  const kanal = await kanalSurumu(fetchImpl, now.getTime());
  if (!kanal) return [];
  const today = todayTR(now);
  return gerideKalanlar(raporlar, kanal, now).map((k) => {
    const day = todayTR(new Date(k.at));
    return {
      id: `kasa-surum-${k.branchId}-${k.build}-${kanal.build}`,
      kind: "warning" as const,
      ...gerideKalanMetni(k, kanal, dil),
      timeLabel: zilGunu(day, today, addDays(today, -1), dil),
      unread: true,
      href: asilposSettingsHref({ id: k.branchId || LEGACY_POS_BRANCH_ID, currency: k.currency ?? undefined }),
      group: "sistem" as const,
    };
  });
}
