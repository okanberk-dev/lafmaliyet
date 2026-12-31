import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { and, eq, inArray } from "drizzle-orm";

import { standingLabel, standingRunOf, standingRunText, type StandingRun } from "@/lib/assistant/kalici-izin";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import type { Dil } from "@/lib/dil";
import { addDays, todayTR } from "@/lib/reminders";
import type { PanelNotification } from "@/server/actions/notifications";
import type { CurrentUser } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { standingBellRows } from "@/server/kalici-izin-kayit";

/** Zilin satırının bağlantısı: Ayarlar › Asistan (izinlerin listesi ve Kartı aç orada) */
export const STANDING_HREF = "/panel/ayarlar#asistan";

/**
 * Asistanın kalıcı izinlerinin zil satırları (docs/ASISTAN-ISLEMLER.md § 1.24, docs/BILDIRIMLER.md): yalnız izni verenin zilinde,
 * Onaylar başlığında, son çalışması bugün ya da dün olan izin başına bir satır:
 * - yapıldı: geri alındıysa ya da Geri al süresi bittiyse satır düşer;
 * - onay bekliyor: kart onaylanınca, vazgeçilince ya da süresi dolunca düşer;
 * - yapılamadı, sonucu belirsiz, izin kendiliğinden kapandı: nedeniyle.
 * Yapılacak iş yoksa satır yok. İzin yokken tek sorgu boş döner
 */
export async function standingBell(user: Pick<CurrentUser, "id">, dil: Dil, now: Date = new Date()): Promise<PanelNotification[]> {
  const today = todayTR(now);
  const rows = await standingBellRows(user.id, [today, addDays(today, -1)]);
  if (!rows.length) return [];
  const m = izinMetin(dil).zil;
  const runs = rows.flatMap((row): { row: (typeof rows)[number]; run: StandingRun }[] => {
    const run = standingRunOf(row.lastRun);
    return run ? [{ row, run }] : [];
  });
  const opIds = runs.flatMap((x) => (x.run.opId ? [x.run.opId] : []));
  const ops = opIds.length
    ? await getDb()
        .select({ id: s.assistantOps.id, status: s.assistantOps.status, expiresAt: s.assistantOps.expiresAt })
        .from(s.assistantOps)
        .where(and(inArray(s.assistantOps.id, opIds), eq(s.assistantOps.userId, user.id)))
    : [];
  const opOf = new Map(ops.map((o) => [o.id, o]));
  return runs.flatMap(({ row, run }): PanelNotification[] => {
    const op = run.opId ? opOf.get(run.opId) : undefined;
    if (run.status === "degisiklik-yok") return [];
    // Kartın süresi ve Geri al penceresi 24 saat: ikisi de kartın son geçerliliğiyle biter
    if (run.status === "yapildi" && (op?.status !== "done" || op.expiresAt <= now)) return [];
    if (run.status === "kart" && (op?.status !== "pending" || op.expiresAt <= now)) return [];
    const ek = run.status === "yapildi" ? m.geriAl : run.status === "kart" ? m.kartiAc : null;
    return [
      {
        id: `asistan-izni-${row.id}-${run.day}-${run.status}`,
        kind: run.status === "yapildi" || run.status === "kapandi" ? "info" : "warning",
        title: m[run.status](standingLabel(row.tool, dil)),
        body: [standingRunText(run, dil), ek].filter(Boolean).join(" "),
        timeLabel: "",
        unread: true,
        href: STANDING_HREF,
        group: "onay",
      },
    ];
  });
}
