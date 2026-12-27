import "server-only";

import { eq } from "drizzle-orm";
import { after } from "next/server";

import { noShowAtOf, noShowMessage } from "@/lib/karaoke/no-show";
import { karaokeBranchId } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { yoneticiAlicilari } from "@/server/notify/reachable";
import { sendPush, type PushResult } from "@/server/push/send";

/*
 * "Gelmedi" işaretinin yöneticiye telefon bildirimi (docs/KARAOKE.md › Gelmedi). Konu "karaoke": cihazında karaoke
 * bildirimleri açık yöneticiler. Metinde misafirin adı ve tutar yok (kilit ekranı).
 */

/**
 * İşaretleyen eylem işlemden (commit) sonra, yalnız işareti kendisi yazdıysa çağırır. Bildirim yanıttan sonra gider
 * (`after`); bildirim servisi düşse de işaret etkilenmez. Hata fırlatmaz.
 */
export function pushNoShow(sessionId: number, byId: number): void {
  try {
    after(() =>
      sendNoShowPush(getDb(), sessionId, byId).catch((e: unknown) => {
        console.error("[push] karaoke gelmedi", (e as Error).message);
      }),
    );
  } catch {
    // İstek dışında (betik, test) bildirim gönderilmez
  }
}

/** Satır yeniden okunur: işaret arada geri alındıysa gitmez. Alıcılar karaokenin şubesini gören yöneticiler (işaretleyen hariç) */
export async function sendNoShowPush(db: DB, sessionId: number, byId: number, now = new Date()): Promise<PushResult | null> {
  const [row] = await db.select().from(s.karaokeSessions).where(eq(s.karaokeSessions.id, sessionId)).limit(1);
  if (!row || row.status === "cancelled" || !noShowAtOf(row)) return null;
  const userIds = await yoneticiAlicilari(db, await karaokeBranchId(db), byId);
  if (!userIds.length) return null;
  const r = { startsAt: row.startsAt.getTime(), endsAt: row.endsAt.getTime(), guests: row.guests, by: row.noShowBy };
  return sendPush(
    "karaoke",
    (dil) => ({ kind: "karaoke-gelmedi", ...noShowMessage(r, now.getTime(), dil), url: "/panel/karaoke", tag: `karaoke-gelmedi-${row.id}` }),
    { userIds, ttl: 12 * 3600, urgency: "normal" },
  );
}
