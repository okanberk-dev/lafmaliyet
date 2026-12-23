import "server-only";

import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { callSummary, connectionLabel, whenLabel, type CallView, type ConnectionView } from "@/lib/mcp/oauth";
import { todayTR } from "@/lib/reminders";
import { appUrl } from "@/server/auth/tokens";
import { getDb } from "@/server/db";

import { listConnections, recentCalls } from "./store";

const flat = (s: string) => s.replace(/\u00a0/g, " ");

/**
 * Yöneticinin bağlantıları ve son soruları (Hesabım › Bağlı uygulamalar; yalnız yönetici için çağrılır). İstemciye
 * istemci kimliği ya da anahtar gitmez; tarihler İstanbul saatiyle kişinin dilinde metin olarak hazırlanır.
 */
export async function loadMyConnections(userId: number, dil: Dil): Promise<{ rows: ConnectionView[]; calls: CallView[]; mcpUrl: string }> {
  const db = getDb();
  const f = ortakBicim(dil);
  const now = new Date();
  const [rows, calls] = await Promise.all([listConnections(db, userId, now), recentCalls(db, userId, 20)]);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      label: connectionLabel(r, r.host),
      host: r.host,
      connected: flat(f.tarihSaat(r.createdAt)),
      lastUsed: r.lastUsedAt ? flat(f.tarihSaat(r.lastUsedAt)) : null,
      expires: f.tarih(todayTR(r.expiresAt)),
    })),
    calls: calls.map((c) => ({ when: whenLabel(c.at, now, dil), summary: callSummary(c.tool, c.args, dil), ok: c.ok })),
    mcpUrl: `${appUrl()}/api/mcp`,
  };
}
