import "server-only";

import { createHash } from "node:crypto";

import { and, count, gte, inArray, lte, ne } from "drizzle-orm";
import { after } from "next/server";

import type { Dil } from "@/lib/dil";
import { epostaMarkasiOf, markaliGonderen } from "@/lib/eposta-marka";
import { addDays, todayTR } from "@/lib/reminders";
import { missingPlans, planReminderText, planReminderWeek, shiftChangeNotice, type ShiftChange } from "@/lib/vardiya-bildirim";
import { listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { iletiDilleriOf } from "@/server/dil";
import { gundeBirGonder } from "@/server/notify/gunde-bir";
import { isEmailConfigured, resolveFrom, sendEmail } from "@/server/notify/resend";
import { loadNotifySettings } from "@/server/notify/settings";
import { renderShiftChange } from "@/server/notify/vardiya-template";
import { reachableUser, yoneticiAlicilari } from "@/server/notify/reachable";
import { sendPush, type PushMessage } from "@/server/push/send";

import { shiftBranches } from "./store";

/*
 * Vardiya bildirimlerinin gönderimi (kurallar src/lib/vardiya-bildirim.ts; docs/VARDIYA.md › Bildirimler):
 * - Vardiyası değişen kişiye: bildirimi açık cihazlarına push; hiçbir cihaza gidemediyse (cihaz yok) hesabının e-posta
 *   adresine e-posta ("Hatırlatma e-postaları" açıksa ve Resend kuruluysa). Hesabı olmayan çalışana gidemez.
 * - Gelecek haftanın planı yazılmadıysa yöneticilere: zil (src/server/bell/vardiya.ts) ve günlük işin push'u (Cuma–Pazar
 *   sabahı, şube ve gün başına bir kez).
 */

/** Kaydı yapan eylem çağırır: bildirimler yanıttan sonra gider (kayıt beklemez, bildirim servisi düşse de kayıt etkilenmez) */
export function notifyShiftChanges(changes: ShiftChange[], branch: { id: string; name: string }): void {
  if (!changes.length) return;
  try {
    after(() =>
      sendShiftChangeNotices(getDb(), changes, branch)
        .then((r) => {
          if (r.failed) console.warn("[vardiya] bildirim", r);
        })
        .catch((e: unknown) => console.error("[vardiya] bildirim", (e as Error).message)),
    );
  } catch {
    // İstek dışında (betik, test) bildirim gönderilmez
  }
}

export interface ShiftNoticeRun {
  pushed: number;
  emailed: number;
  /** Bildirim açık cihazı yok ve e-posta gönderilemedi (kapalı ya da kurulmadı) */
  skipped: number;
  failed: number;
}

/**
 * Değişiklikleri kişi kişi gönderir (kişi başına tek bildirim; etkin olmayan hesaba, şubesi kapalı müdüre ve kaldırılan rolün
 * eski hesabına gitmez: kapalı şubenin müdürü panele giremez,
 * src/server/notify/reachable.ts). Kişiler kaydın denetiminden geçmiştir (store.ts › shiftAccounts)
 */
export async function sendShiftChangeNotices(db: DB, changes: readonly ShiftChange[], branch: { id: string; name: string }): Promise<ShiftNoticeRun> {
  const run: ShiftNoticeRun = { pushed: 0, emailed: 0, skipped: 0, failed: 0 };
  const byUser = new Map<number, ShiftChange[]>();
  for (const c of changes) byUser.set(c.userId, [...(byUser.get(c.userId) ?? []), c]);
  if (!byUser.size) return run;
  const [users, branches] = await Promise.all([
    db
      .select({ id: s.users.id, name: s.users.name, email: s.users.email, branchId: s.users.branchId })
      .from(s.users)
      .where(and(inArray(s.users.id, [...byUser.keys()]), reachableUser(), ne(s.users.role, "accountant"))),
    listBranches(db),
  ]);
  const manyBranches = branches.filter((b) => b.active).length > 1;
  const diller = await iletiDilleriOf(users.map((u) => u.id), db);
  let mail: { from: string } | null | undefined;
  for (const u of users) {
    const dil = diller.get(u.id);
    const notice = shiftChangeNotice(byUser.get(u.id) ?? [], branch, { manyBranches }, dil);
    const push = await sendPush("shifts", { kind: "shifts", title: notice.title, body: notice.body, url: notice.url, tag: notice.tag, ...(dil === "en" ? { dil } : {}) }, { userIds: [u.id], ttl: 24 * 3600, urgency: "normal" });
    if (push.sent) {
      run.pushed++;
      continue;
    }
    // Bildirim açık cihaz yok: e-posta (ayar bir kez okunur)
    if (mail === undefined) {
      const settings = isEmailConfigured() ? await loadNotifySettings() : null;
      mail = settings?.emailEnabled ? { from: resolveFrom(settings.from) } : null;
    }
    if (!mail || !u.email) {
      run.skipped++;
      continue;
    }
    // Kişinin kilitli olduğu şubenin markası: mağaza personelinin e-postasında L'Affogato yok
    const marka = epostaMarkasiOf(branches, u.branchId);
    const msg = renderShiftChange({ name: u.name, title: notice.title, branchName: branch.name, week: notice.week, lines: notice.lines, url: notice.url, marka, dil }, todayTR());
    const idem = createHash("sha256").update(`vardiya:${u.id}:${branch.id}:${notice.lines.join("|")}`).digest("hex");
    const res = await sendEmail({ from: markaliGonderen(mail.from, marka), to: [u.email], ...msg, idempotencyKey: `vardiya-${idem}` }, { attempts: 2 });
    if (res.ok) run.emailed++;
    else {
      run.failed++;
      console.error("[vardiya] e-posta gönderilemedi:", res.error);
    }
  }
  return run;
}

/** Gelecek haftanın planı yazılmamış şubeler (vardiyası planlanabilen şubeler; hatırlatma zamanı değilse boş) */
export async function missingNextWeekPlans(
  db: DB,
  now: Date = new Date(),
): Promise<{ monday: string; branches: { id: string; name: string }[]; manyBranches: boolean; physical: string[] }> {
  const monday = planReminderWeek(now);
  if (!monday) return { monday: "", branches: [], manyBranches: false, physical: [] };
  const physical = shiftBranches(await listBranches(db));
  const base = { monday, manyBranches: physical.length > 1, physical: physical.map((b) => b.id) };
  if (!physical.length) return { ...base, branches: [] };
  const rows = await db
    .select({ branchId: s.shifts.branchId, n: count() })
    .from(s.shifts)
    .where(and(gte(s.shifts.date, monday), lte(s.shifts.date, addDays(monday, 6))))
    .groupBy(s.shifts.branchId);
  const counts = new Map(rows.map((r) => [r.branchId, r.n]));
  return { ...base, branches: missingPlans(physical, counts).map((b) => ({ id: b.id, name: b.name })) };
}

/**
 * Günlük işin adımı (Cuma–Pazar sabahı; Perşembe akşamından sonra): gelecek haftanın planı yazılmamış her şube için
 * etkin yöneticilere push. Şube, hafta ve gün başına bir kez (gunde-bir.ts; iş iki kez çalışsa da, gidemeyen yeniden denenir). Hata
 * çağırana fırlar (günlük iş yakalar ve adıma yazar).
 */
export async function pushPlanReminders(db: DB = getDb(), now: Date = new Date()): Promise<{ status: "skip" | "sent"; tried: number; sent: number; failed: number }> {
  const { monday, branches, manyBranches } = await missingNextWeekPlans(db, now);
  if (!branches.length) return { status: "skip", tried: 0, sent: 0, failed: 0 };
  // Şubelerle sınırlı yönetici yalnız kendi şubesinin hatırlatmasında; şubeyi gören yönetici hiçbirinde yoksa kayıt da yazılmaz
  const alicilar = new Map(await Promise.all(branches.map(async (b) => [b.id, await yoneticiAlicilari(db, b.id)] as const)));
  if (![...alicilar.values()].some((x) => x.length)) return { status: "skip", tried: 0, sent: 0, failed: 0 };
  const today = todayTR(now);
  let tried = 0;
  let sent = 0;
  let failed = 0;
  for (const b of branches) {
    const userIds = alicilar.get(b.id)!;
    if (!userIds.length) continue;
    const text = planReminderText(b, monday, { manyBranches });
    const metin = (dil: Dil): PushMessage => {
      const t = planReminderText(b, monday, { manyBranches }, dil);
      return { kind: "shifts", title: t.title, body: t.body, url: t.href, tag: t.id };
    };
    const r = await gundeBirGonder("vardiya", today, b.id, () => sendPush("shifts", metin, { userIds, ttl: 12 * 3600, urgency: "normal" }), db);
    if (!r) continue;
    tried++;
    sent += r.sent;
    failed += r.failed;
    // Son gönderimler'in satırı; bildirim gitti, satır yazılamazsa öteki şubelerin bildirimi durmaz
    if (r.sent || !r.failed || r.uncertain) {
      await db
        .insert(s.notificationLog)
        .values({ key: `vardiya-plan:${b.id}:${monday}:${today}`, channel: "push", subject: text.title, recipients: "(yöneticiler)", ok: true, branchId: b.id })
        .onConflictDoNothing()
        .catch((e: Error) => console.error("[vardiya] hatırlatmanın kaydı yazılamadı:", e.message));
    }
  }
  return { status: "sent", tried, sent, failed };
}
