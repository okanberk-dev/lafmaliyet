import "server-only";

import { and, asc, eq, lte } from "drizzle-orm";

import { todayTR } from "@/lib/reminders";
import { reminderPushText } from "@/lib/user-reminders";
import { getDb, schema as s } from "@/server/db";
import { sendPush } from "@/server/push/send";

import { gundeBirGonder } from "./gunde-bir";
import { reachableUser } from "./reachable";

/**
 * Sabah özeti (günlük iş, /api/cron/gunluk): bugün ya da önceden kalmış açık kişisel hatırlatıcısı olan her kişinin
 * "sabah özeti" açık cihazlarına tek bildirim. Kimsenin hatırlatıcısı başkasına gitmez. İş aynı gün yeniden çalışırsa özetini
 * almış kişiye ikinci kez gitmez, gidemeyen yeniden denenir (gunde-bir.ts); `users` bu çalışmada gönderilen kişiler.
 */
export async function pushReminderSummaries(today = todayTR()): Promise<{ users: number; sent: number; failed: number }> {
  const rows = await getDb()
    .select({ userId: s.userReminders.userId, title: s.userReminders.title, dueTime: s.userReminders.dueTime, dueDate: s.userReminders.dueDate })
    .from(s.userReminders)
    .innerJoin(s.users, eq(s.users.id, s.userReminders.userId))
    // Bildirim alabilen hesaplar: pasif hesap ve şubesi kapalı müdür (panele giremez) özeti almaz
    .where(and(eq(s.userReminders.active, true), lte(s.userReminders.dueDate, today), reachableUser()))
    .orderBy(asc(s.userReminders.dueDate), asc(s.userReminders.dueTime));
  const byUser = new Map<number, typeof rows>();
  for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  let users = 0;
  let sent = 0;
  let failed = 0;
  for (const [userId, list] of byUser) {
    const res = await gundeBirGonder("hatirlatici", today, userId, () =>
      sendPush(
        "reminders",
        (dil) => ({
          kind: "reminders",
          ...reminderPushText(list, today, dil),
          url: "/panel/hatirlaticilarim",
          tag: `hatirlatici-ozet-${today}`,
        }),
        { userIds: [userId], ttl: 6 * 3600, urgency: "normal" },
      ),
    );
    if (!res) continue;
    users++;
    sent += res.sent;
    failed += res.failed;
  }
  return { users, sent, failed };
}
