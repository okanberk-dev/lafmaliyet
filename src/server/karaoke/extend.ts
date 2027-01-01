// "server-only" yok: veritabanıyla gidip gelen test (tests/baglanti-db.test.ts) bu dosyayı doğrudan çalıştırır; eylem
// (src/server/actions/karaoke.ts › extendKaraokeSession) getDb() ile çağırır. "use client" dosyası buraya uzanmaz.

import { and, eq, isNull, ne, sql, type SQL } from "drizzle-orm";

import { NO_SHOW_MINUTES } from "@/lib/karaoke/no-show";
import type { DB } from "@/server/db";
import * as s from "@/server/db/schema";

/** Bir oturum en çok bu kadar uzatılabilir (dakika) */
export const MAX_EXTRA_MINUTES = 12 * 60;

/** "Gelmedi" işaretli değil: src/lib/karaoke/no-show.ts › noShowAtOf'un SQL'deki eşi (işaret yalnız konduğu saatindir) */
export function notNoShow(): SQL {
  const k = s.karaokeSessions;
  return sql`(${k.noShowAt} is null or ${k.noShowAt} < ${k.startsAt} or ${k.noShowAt} >= ${k.startsAt} + make_interval(mins => ${NO_SHOW_MINUTES + 1}))`;
}

/** Asistanın kartının gördüğü oturum (docs/ASISTAN-ISLEMLER.md § 2.8): saatleri, uzatması ya da bitişi değiştiyse yazım tutmaz */
export interface GorulenSeans {
  startsAt: string;
  endsAt: string;
  extraMinutes: number;
  endedAt: string | null;
}
export function gorulenSeans(g: GorulenSeans | undefined): SQL | undefined {
  const k = s.karaokeSessions;
  return g && and(eq(k.startsAt, new Date(g.startsAt)), eq(k.endsAt, new Date(g.endsAt)), eq(k.extraMinutes, g.extraMinutes), g.endedAt === null ? isNull(k.endedAt) : eq(k.endedAt, new Date(g.endedAt)));
}

/**
 * Süreyi tek yazımda uzatır: dakika satırın o anki değerine SQL'de eklenir, 12 saat sınırı da aynı yazımda denetlenir.
 * Bar ekranı ve bir telefon aynı anda +15'e basarsa iki uzatma da yazılır (okuyup sonra yazınca biri kayboluyor, alarm
 * müşterinin ödediğinden önce çalıyordu). Süresi dolup susturulmuş oturum yeniden açılır; iptal edilmiş ve "Gelmedi"
 * işaretli oturum uzatılmaz. Yazıldıysa yeni toplam, yazılmadıysa (yok, iptal, işaretli ya da sınır) null.
 */
export async function addExtraMinutes(db: Pick<DB, "update">, id: number, add: number, now = new Date(), gorulen?: GorulenSeans): Promise<{ extraMinutes: number } | null> {
  const k = s.karaokeSessions;
  const [row] = await db
    .update(k)
    .set({ extraMinutes: sql`${k.extraMinutes} + ${add}`, endedAt: null, endedBy: null, updatedAt: now })
    .where(and(eq(k.id, id), ne(k.status, "cancelled"), notNoShow(), sql`${k.extraMinutes} + ${add} <= ${MAX_EXTRA_MINUTES}`, gorulenSeans(gorulen)))
    .returning({ extraMinutes: k.extraMinutes });
  return row ?? null;
}
