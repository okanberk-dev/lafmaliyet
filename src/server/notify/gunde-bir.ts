import "server-only";

import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";

import { getDb, schema as s, type DB } from "@/server/db";
import type { PushResult } from "@/server/push/send";

/**
 * Sabah işinin bildirimleri (kişisel hatırlatıcı özeti, ay sonu sayımı, yazılmamış vardiya planı) günde bir kez gitsin: iş aynı
 * gün ikinci kez çalışabilir (src/server/jobs/telafi.ts; adımın yeniden denenmesi, bir-daha.ts). Konu başına tek satır
 * (integration_state `sabah_bildirimi:<konu>`: `{ gun, giden: { "<kime>": "<jeton>" } }`); gün değişince liste baştan başlar.
 *
 * Bildirim gönderilmeden hemen önce sahiplenilir. Kesin gidemediyse (alıcının cihazları okunamadı, servis geri çevirdi) kayıt
 * silinir, sonraki çalışma yeniden dener; gitmiş olabilirse (`uncertain`) durur: iki kez gitmesinden iyidir. Bağlantı tam
 * sahiplenirken ya da kayıt silinirken koparsa jeton süreçte kalır: aynı işin ikinci denemesi kendi kaydını jetonundan tanır,
 * iş biterken de silinmeye çalışılır (birakilanlariTemizle).
 */
export type GundeBirKonu = "hatirlatici" | "sayim" | "vardiya";
type Yazan = Pick<DB, "execute">;
interface Kayit {
  konu: GundeBirKonu;
  gun: string;
  kim: string;
  jeton: string;
}

const satir = (konu: GundeBirKonu) => `sabah_bildirimi:${konu}`;

/** Sahiplenildi (ya da belki sahiplenildi), bildirim gitmedi, kayıt silinemedi */
const kalan = new Map<string, Kayit>();

/** `true`: bildirim bu çalışmanın; aynı jetonla yeniden sorulunca da `true` (yanıtı kaybolan yazım) */
async function sahiplen(k: Kayit, db: Yazan): Promise<boolean> {
  const ilk = sql`jsonb_build_object('gun', ${k.gun}::text, 'giden', jsonb_build_object(${k.kim}::text, ${k.jeton}::text))`;
  const rows = await db.execute(sql`
    insert into ${s.integrationState} as t (key, value) values (${satir(k.konu)}, ${ilk})
    on conflict (key) do update set
      value = case when t.value->>'gun' = ${k.gun}::text then jsonb_set(t.value, array['giden', ${k.kim}::text], to_jsonb(${k.jeton}::text)) else ${ilk} end,
      updated_at = now()
    where t.value->>'gun' is distinct from ${k.gun}::text or coalesce(t.value->'giden'->>${k.kim}::text, ${k.jeton}::text) = ${k.jeton}::text
    returning t.key`);
  return rows.length > 0;
}

/** Yalnız kendi kaydını siler */
async function birak(k: Kayit, db: Yazan): Promise<void> {
  await db.execute(sql`
    update ${s.integrationState} set value = value #- array['giden', ${k.kim}::text], updated_at = now()
    where key = ${satir(k.konu)} and value->>'gun' = ${k.gun}::text and value->'giden'->>${k.kim}::text = ${k.jeton}::text`);
}

/**
 * Bildirimi günde bir kez gönderir; bugün gönderildiyse (ya da başka bir çalışma gönderiyorsa) null. `gonder` hata atarsa hiçbir
 * bildirim çıkmamıştır (sendPush gönderim başladıktan sonra hata atmaz): kayıt silinir, hata çağırana fırlar
 */
export async function gundeBirGonder(konu: GundeBirKonu, gun: string, kime: string | number, gonder: () => Promise<PushResult>, db: Yazan = getDb()): Promise<PushResult | null> {
  const anahtar = `${konu}|${gun}|${kime}`;
  // Haritadan hemen alınır: aynı anda çalışan ikinci iş aynı jetonla sahiplenemesin
  const k = kalan.get(anahtar) ?? { konu, gun, kim: String(kime), jeton: randomUUID() };
  kalan.delete(anahtar);
  let sahip: boolean;
  try {
    sahip = await sahiplen(k, db);
  } catch (e) {
    kalan.set(anahtar, k);
    throw e;
  }
  if (!sahip) return null;
  let r: PushResult | null = null;
  try {
    return (r = await gonder());
  } finally {
    if (!r || (!r.sent && r.failed > 0 && !r.uncertain)) await birak(k, db).catch(() => void kalan.set(anahtar, k));
  }
}

/** İş biterken: silinemeyen kayıtlar bir kez daha denenir (telafi başka bir sunucuda çalışabilir, jetonu orada yok) */
export async function birakilanlariTemizle(db: Yazan = getDb()): Promise<void> {
  for (const [anahtar, k] of [...kalan]) {
    kalan.delete(anahtar);
    await birak(k, db).catch(() => void kalan.set(anahtar, k));
  }
}
