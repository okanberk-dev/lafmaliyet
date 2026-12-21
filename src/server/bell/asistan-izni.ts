import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { standingLabel, standingRunOf, type StandingRun } from "@/lib/assistant/kalici-izin";
import { addDays, todayTR } from "@/lib/reminders";
import type { PanelNotification } from "@/server/actions/notifications";
import type { CurrentUser } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { standingBellRows } from "@/server/kalici-izin-kayit";

/** Zilin satırının bağlantısı: Ayarlar › Asistan: izinler ve hafıza (Geri al ve Kartı aç orada) */
export const STANDING_HREF = "/panel/ayarlar#asistan-izinleri";

/**
 * Asistanın kalıcı izinlerinin zil satırları (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21, docs/BILDIRIMLER.md): yalnız
 * izni veren yöneticinin zilinde, Onaylar başlığında, son çalıştırması bugün ya da dün olan izin başına bir satır:
 * - yapıldı: "Asistan yaptı: …" (Geri al Ayarlar'da, 24 saat; geri alındıysa satır düşer);
 * - kart bıraktı: "Asistan onayınızı bekliyor: …" (sınır aşıldı; kart onaylanınca, vazgeçilince ya da süresi dolunca düşer);
 * - yapılamadı ya da sonucu belirsiz: nedeniyle;
 * - izin kendiliğinden kapandı: nedeniyle (süresi doldu, hesap pasif, rol değişti, şubesi kapalı).
 * Yapılacak iş yoksa satır yok. İzin tablosu boşken sorgu tek ve boş döner (zil bayt bayt aynı)
 */
export async function standingBell(user: Pick<CurrentUser, "id" | "role">, now: Date = new Date()): Promise<PanelNotification[]> {
  if (user.role !== "admin") return [];
  const today = todayTR(now);
  const rows = await standingBellRows(user.id, [today, addDays(today, -1)]);
  if (!rows.length) return [];
  const runs = rows.map((r) => ({ row: r, run: standingRunOf(r.lastRun) })).filter((x): x is { row: (typeof rows)[number]; run: StandingRun } => x.run !== null);
  const opIds = runs.flatMap((x) => (x.run.opId ? [x.run.opId] : []));
  const ops = opIds.length
    ? await getDb()
        .select({ id: s.assistantOps.id, status: s.assistantOps.status, expiresAt: s.assistantOps.expiresAt })
        .from(s.assistantOps)
        .where(and(inArray(s.assistantOps.id, opIds), eq(s.assistantOps.userId, user.id)))
    : [];
  const opOf = new Map(ops.map((o) => [o.id, o]));
  const out: PanelNotification[] = [];
  for (const { row, run } of runs) {
    const label = standingLabel(row.tool);
    const op = run.opId ? opOf.get(run.opId) : undefined;
    const base = { id: `asistan-izni-${row.id}-${run.day}-${run.status}`, timeLabel: "", unread: true, href: STANDING_HREF, group: "onay" as const };
    switch (run.status) {
      case "yapildi":
        if (op?.status !== "done") break;
        out.push({ ...base, kind: "info", title: `Asistan yaptı: ${label}`, body: `${run.message} Geri al: Ayarlar › Asistan (24 saat).` });
        break;
      case "kart":
        if (op?.status !== "pending" || op.expiresAt <= now) break;
        out.push({ ...base, kind: "warning", title: `Asistan onayınızı bekliyor: ${label}`, body: run.message });
        break;
      case "yapilamadi":
        out.push({ ...base, kind: "warning", title: `Asistan yapamadı: ${label}`, body: run.message });
        break;
      case "belirsiz":
        out.push({ ...base, kind: "warning", title: `Asistanın işinin sonucu belirsiz: ${label}`, body: run.message });
        break;
      case "kapandi":
        out.push({ ...base, kind: "info", title: `Kalıcı izin kapandı: ${label}`, body: run.message });
        break;
      case "degisiklik-yok":
        break;
    }
  }
  return out;
}
