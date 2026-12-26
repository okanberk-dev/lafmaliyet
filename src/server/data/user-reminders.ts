import "server-only";

import { and, asc, count, desc, eq, gt, inArray, lte, max, ne, type SQL } from "drizzle-orm";

import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";
import { addDays, todayTR } from "@/lib/reminders";
import { BRANCH_ROLES } from "@/lib/roles";
import type { UserRepeat, UserSound } from "@/lib/user-reminders";
import { getDb, schema as s } from "@/server/db";
import { hesapSeciciKosulu } from "@/server/yonetici-kapsami";

export interface UserReminderDTO {
  id: number;
  title: string;
  note: string | null;
  dueDate: string;
  dueTime: string | null;
  anchorDate: string;
  repeat: UserRepeat;
  /** Bilgisayarda çalan uyarı: tek ses, sürekli ya da sessiz */
  sound: UserSound;
  /** Yönetici ya da şubesinin müdürü kurduysa adı; kendi kurduysa null */
  createdByName: string | null;
  active: boolean;
  doneAt: string | null;
}

const toDTO = (r: typeof s.userReminders.$inferSelect): UserReminderDTO => ({
  id: r.id,
  title: r.title,
  note: r.note,
  dueDate: r.dueDate,
  dueTime: r.dueTime,
  anchorDate: r.anchorDate,
  repeat: r.repeat as UserRepeat,
  sound: r.sound as UserSound,
  createdByName: r.createdByName,
  active: r.active,
  doneAt: r.doneAt?.toISOString() ?? null,
});

/** Kişinin açık hatırlatıcıları (tarih, saat sırasıyla) ve son iki haftada tamamladığı tek seferlikler */
export async function loadMyReminders(userId: number): Promise<{ open: UserReminderDTO[]; done: UserReminderDTO[] }> {
  const db = getDb();
  const [open, done] = await Promise.all([
    db
      .select()
      .from(s.userReminders)
      .where(and(eq(s.userReminders.userId, userId), eq(s.userReminders.active, true)))
      .orderBy(asc(s.userReminders.dueDate), asc(s.userReminders.dueTime), asc(s.userReminders.id)),
    db
      .select()
      .from(s.userReminders)
      .where(and(eq(s.userReminders.userId, userId), eq(s.userReminders.active, false), gt(s.userReminders.doneAt, new Date(Date.now() - 14 * 86_400_000))))
      .orderBy(desc(s.userReminders.doneAt))
      .limit(30),
  ]);
  return { open: open.map(toDTO), done: done.map(toDTO) };
}

/** Zil ve canlı uyarılar için: yarına kadar (gecikenler dahil) açık hatırlatıcılar */
export async function loadDueReminders(userId: number, today = todayTR()): Promise<UserReminderDTO[]> {
  const rows = await getDb()
    .select()
    .from(s.userReminders)
    .where(and(eq(s.userReminders.userId, userId), eq(s.userReminders.active, true), lte(s.userReminders.dueDate, addDays(today, 1))))
    .orderBy(asc(s.userReminders.dueDate), asc(s.userReminders.dueTime))
    .limit(50);
  return rows.map(toDTO);
}

/**
 * Kişinin hatırlatıcılarının değişim işareti (canlı uç ETag'i: değişmediyse veri okunmaz). Sayı silmeyi, son
 * güncelleme anı eklemeyi, düzenlemeyi ve tamamlamayı yakalar.
 */
export async function remindersMarker(userId: number): Promise<string> {
  const [row] = await getDb()
    .select({ n: count(), at: max(s.userReminders.updatedAt) })
    .from(s.userReminders)
    .where(eq(s.userReminders.userId, userId));
  return `${row?.n ?? 0}.${row?.at ? new Date(row.at).getTime().toString(36) : "0"}`;
}

/**
 * Yöneticinin hatırlatıcı kurabileceği kişiler: etkin kullanıcılar, kendisi hariç, ada göre. Yalnız kimlik ve ad
 * döner (e-posta ve rol bu ekrana girmez). Tek şube seçiliyken (şube ayrımı, 27 Kasım 2026) yalnız o şubenin ve şubesi
 * olmayan hesaplar (yöneticiler, şubesiz personel; kasa formunun "Kasayı sayan"ı gibi): önceden Marina seçiliyken
 * Tuzla'nın personeli de listedeydi. "Tümü"de herkes. Şubelerle sınırlı yöneticide yalnız kendi şubelerinin hesapları ve o
 * şubelerle sınırlı yöneticiler (seciciHesapKosulu); başka işletmenin adı ona gitmez
 */
export async function assignablePeople(meId: number, scope: BranchScope = ALL_BRANCHES): Promise<{ id: number; name: string }[]> {
  const u = s.users;
  return getDb()
    .select({ id: u.id, name: u.name })
    .from(u)
    .where(and(eq(u.active, true), ne(u.id, meId), hesapSeciciKosulu(scope)))
    .orderBy(asc(u.name));
}

/**
 * Müdürün ekibi: kendi şubesinin etkin, yönetici olmayan hesapları (şubesiz personel ve o şubeyle sınırlı yönetici değil).
 * Hem "Kime" listesi hem eylemin denetimi (src/server/actions/user-reminders.ts › assignTarget) bu koşulla ayrı ayrı okur
 */
export function mudurEkibiKosulu(branchId: string): SQL | undefined {
  const u = s.users;
  // yönetici-kapsamı: muaf müdürün kuralı (yalnız managedBranch ile gelinir; şubelerle sınırlı yönetici hesapSeciciKosulu'nda)
  return and(eq(u.active, true), eq(u.branchId, branchId), inArray(u.role, [...BRANCH_ROLES]));
}

/** Müdürün hatırlatıcı kurabileceği kişiler: ekibi, kendisi hariç, ada göre; yalnız kimlik ve ad */
export async function mudurEkibi(meId: number, branchId: string): Promise<{ id: number; name: string }[]> {
  const u = s.users;
  return getDb()
    .select({ id: u.id, name: u.name })
    .from(u)
    .where(and(ne(u.id, meId), mudurEkibiKosulu(branchId)))
    .orderBy(asc(u.name));
}
