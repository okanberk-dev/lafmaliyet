import "server-only";

import { sql } from "drizzle-orm";

import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Sabah işinin kendi gönderim kaydı olmayan iki bildirimi (kişisel hatırlatıcı özeti, ay sonu sayımı) günde bir kez gitsin: iş aynı
 * gün ikinci kez çalışabilir (src/server/jobs/telafi.ts; adımın yeniden denenmesi, bir-daha.ts). Konu başına tek satır
 * (integration_state `sabah_bildirimi:<konu>`: `{ gun, giden: [...] }`); gün değişince liste baştan başlar. Göndermeden hemen
 * önce sahiplenilir: `true` ise bu çalışma gönderir. Bağlantı tam o sırada koparsa o bildirim o gün gitmez (iki kez gitmesinden iyidir)
 */
export async function gundeBirSahiplen(konu: "hatirlatici" | "sayim", gun: string, kime: string | number, db: DB = getDb()): Promise<boolean> {
  const t = s.integrationState;
  const kim = String(kime);
  const ilk = sql`jsonb_build_object('gun', ${gun}::text, 'giden', jsonb_build_array(${kim}::text))`;
  const rows = await db
    .insert(t)
    .values({ key: `sabah_bildirimi:${konu}`, value: ilk })
    .onConflictDoUpdate({
      target: t.key,
      set: {
        value: sql`case when ${t.value}->>'gun' = ${gun}::text then jsonb_set(${t.value}, '{giden}', ${t.value}->'giden' || jsonb_build_array(${kim}::text)) else ${ilk} end`,
        updatedAt: new Date(),
      },
      setWhere: sql`${t.value}->>'gun' is distinct from ${gun}::text or not (${t.value}->'giden' ? ${kim}::text)`,
    })
    .returning({ key: t.key });
  return rows.length > 0;
}
