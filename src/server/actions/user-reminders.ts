"use server";

import { and, count, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { ALL_BRANCHES } from "@/lib/branches";
import { foldName } from "@/lib/cash-plan";
import type { Role } from "@/lib/constants";
import { dilli } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { hatirlaticiHata, hatirlaticiSiniri } from "@/lib/hatirlatici-ortak-metin";
import { todayTR } from "@/lib/reminders";
import { anchorTimeOnEdit, completeTarget, isTime, MAX_ACTIVE, postponeTarget, type UserRepeat } from "@/lib/user-reminders";
import { adminActor, managedBranch } from "@/lib/roles";
import { requireCan } from "@/server/auth/dal";
import { mudurEkibiKosulu } from "@/server/data/user-reminders";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";
import { hesapSeciciKosulu } from "@/server/yonetici-kapsami";

import { attempt, UserError, zDate, zOptText, zText } from "./util";

// Kişisel hatırlatıcılar: her eylem yalnız oturumdaki kişinin KENDİ kayıtlarına dokunur (sorgu userId ile
// süzülür); başkasının kimliği verilse de "bulunamadı" döner. İşlem geçmişine yazılmaz (kişisel not, işletme
// kaydı değil).
//
// Tek istisna EKLEME (4 Kasım 2026, sahibin isteği): yönetici hatırlatıcıyı başka bir kullanıcıya atayabilir
// (Ayşe, Mehmet ...). Atanan kayıt o kişinindir — yalnız o görür, erteler, tamamlar ve siler; atayan onu
// sonradan göremez ve değiştiremez. Kim kurduğu `createdByName`'de durur, ekranda "… kurdu" diye görünür. Müdür de
// (26 Aralık 2026) yalnız kendi şubesinin etkin, yönetici olmayan kişilerine kurar; kayıt aynı kurallarla o kişinindir.

const zId = z.number().int().positive();
const zTime = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isTime(v), "Saat SS:DD biçiminde olmalı (ör. 15:30)");

const reminderSchema = z.object({
  id: zId.nullable(),
  title: zText("Başlık", 120),
  note: zOptText(500),
  dueDate: zDate,
  dueTime: zTime,
  repeat: z.enum(["none", "daily", "weekly", "monthly"]),
  sound: z.enum(["tek", "surekli", "yok"]).default("tek"),
  /** Yalnız EKLEMEDE, yöneticide ve müdürde (assignTarget): hatırlatıcıyı bu kullanıcıya kur (boşsa kendine) */
  forUserId: zId.nullish().transform((v) => v ?? null),
});

const mine = (id: number, userId: number) => and(eq(s.userReminders.id, id), eq(s.userReminders.userId, userId));

/**
 * Asistanın kartının ek bilgisi (docs/ASISTAN-ISLEMLER.md § 2.8); ekran göndermez. `gorulen`: kartın gördüğü kayıt; satır
 * kilitliyken ondan farklıysa (ya da silindiyse) yazılmaz. `tek`: aynı başlık ve günle açık kaydı bu arada eklendiyse
 * ikincisi açılmaz. `hedef`: kartta yazan yeni zaman (boşsa kapanır); dakika ya da gün geçse de o yazılır
 */
const zHali = z.object({
  title: z.string(),
  note: z.string().nullable(),
  dueDate: z.string(),
  dueTime: z.string().nullable(),
  anchorDate: z.string(),
  anchorTime: z.string().nullable(),
  repeat: z.enum(["none", "daily", "weekly", "monthly"]),
  sound: z.enum(["tek", "surekli", "yok"]),
  active: z.boolean(),
  doneAt: z.string().nullable(),
});
type Hali = z.input<typeof zHali>;
type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** Kişinin kaydı kilitlenir; kartın gördüğünden farklıysa durur */
async function kilitle(tx: Tx, id: number, userId: number, gorulen: Hali | undefined) {
  const [r] = await tx.select().from(s.userReminders).where(mine(id, userId)).for("update");
  if (gorulen && JSON.stringify(r && zHali.parse({ ...r, doneAt: r.doneAt?.toISOString() ?? null })) !== JSON.stringify(zHali.parse(gorulen))) throw new UserError(dilli(hatirlaticiHata, (m) => m.kartDegisti));
  return r;
}

export async function saveUserReminder(input: z.input<typeof reminderSchema>, kart?: { gorulen?: Hali; tek?: true }) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "kendi"));
    const { id, forUserId, ...data } = reminderSchema.parse(input);
    const db = getDb();
    let yazilan = id;
    if (id) {
      await db.transaction(async (tx) => {
        const prev = await kilitle(tx, id, me.id, kart?.gorulen);
        if (!prev) throw new UserError("Hatırlatıcı bulunamadı");
        // Tarih elle değişirse tekrarın günü de yeni tarihe bağlanır; tamamlanmış tek seferlik yeniden açılır. Saat de:
        // elle değişen saat serinin saati olur, ertelenmiş dönemin formundaki erteleme saati olmaz (anchorTimeOnEdit)
        const anchorDate = prev.dueDate !== data.dueDate || prev.repeat !== data.repeat ? data.dueDate : prev.anchorDate;
        const anchorTime = anchorTimeOnEdit(prev, data.dueTime);
        // Sahibi değişmez: atama yalnız eklemede olur, sonradan devredilmez
        await tx
          .update(s.userReminders)
          .set({ ...data, anchorDate, anchorTime, active: true, updatedAt: new Date() })
          .where(mine(id, me.id));
      });
    } else {
      const hedef = await assignTarget(me, forUserId);
      const [{ n }] = await db
        .select({ n: count() })
        .from(s.userReminders)
        .where(and(eq(s.userReminders.userId, hedef), eq(s.userReminders.active, true)));
      if (n >= MAX_ACTIVE) {
        throw new UserError(hatirlaticiSiniri(hedef === me.id, MAX_ACTIVE));
      }
      const [yeni] = await db.transaction(async (tx) => {
        if (kart?.tek) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`hatirlatici:${hedef}`}))`);
          const acik = await tx
            .select({ title: s.userReminders.title })
            .from(s.userReminders)
            .where(and(eq(s.userReminders.userId, hedef), eq(s.userReminders.active, true), eq(s.userReminders.dueDate, data.dueDate)));
          if (acik.some((r) => foldName(r.title) === foldName(data.title))) throw new UserError(dilli(hatirlaticiHata, (m) => m.ayniVar));
        }
        return tx
          .insert(s.userReminders)
          .values({
            ...data,
            userId: hedef,
            anchorDate: data.dueDate,
            anchorTime: data.dueTime,
            // Kendine kurduğunda "kim kurdu" yazılmaz: liste sade kalsın
            createdBy: hedef === me.id ? null : me.id,
            createdByName: hedef === me.id ? null : me.name,
          })
          .returning({ id: s.userReminders.id });
      });
      yazilan = yeni.id;
    }
    refresh();
    return { id: yazilan };
  });
}

/**
 * Hatırlatıcı kime kurulacak. Boşsa kendine. Başkası verildiyse yönetici etkin bir kullanıcıya, müdür kendi şubesinin
 * ekibine (`mudurEkibiKosulu`) kurabilir; personel başkasına kuramaz (kendi kimliğini vermesi serbesttir). Müdürün reddi tek
 * metin: öteki şubenin kişisi, etkin olmayan, yönetici ve hiç olmayan kimlik birbirinden ayırt edilmez.
 */
async function assignTarget(me: { id: number; role: Role; realRole: Role; branchId?: string | null }, forUserId: number | null): Promise<number> {
  if (forUserId === null || forUserId === me.id) return me.id;
  const mudurSubesi = managedBranch(me);
  if (mudurSubesi) {
    const [kisi] = await getDb()
      .select({ id: s.users.id })
      .from(s.users)
      .where(and(eq(s.users.id, forUserId), mudurEkibiKosulu(mudurSubesi)))
      .limit(1);
    if (!kisi) throw new UserError("Hatırlatıcıyı yalnız kendinize ya da kendi şubenizin etkin çalışanlarına kurabilirsiniz");
    return kisi.id;
  }
  // yönetici-kapsamı: sube hedef aşağıda kişinin şubeleriyle (hesapSeciciKosulu)
  if (me.role !== "admin") throw new UserError("Hatırlatıcıyı yalnız kendinize kurabilirsiniz");
  const [hedef] = await getDb()
    .select({ id: s.users.id })
    .from(s.users)
    // Şubelerle sınırlı yönetici yalnız listesindeki kişilere kurar (assignablePeople ile aynı koşul); öbür hesaplarda koşul yok
    .where(and(eq(s.users.id, forUserId), eq(s.users.active, true), hesapSeciciKosulu(ALL_BRANCHES)))
    .limit(1);
  if (!hedef) throw new UserError("Kişi bulunamadı");
  return hedef.id;
}

export async function deleteUserReminder(id: number) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "kendi"));
    const [d] = await getDb().delete(s.userReminders).where(mine(zId.parse(id), me.id)).returning({ id: s.userReminders.id });
    if (!d) throw new UserError("Hatırlatıcı bulunamadı");
    refresh();
    return null;
  });
}

/** Kartta yazan yeni zaman; boş: kapanır */
const zHedef = z.object({ dueDate: zDate, dueTime: zTime }).nullable();
type Snapshot = { dueDate: string; dueTime: string | null; active: boolean; doneAt: string | null };

/**
 * Tamamlandı: tekrar eden bir sonraki döneme serinin saatiyle ilerler (bugünü geçene kadar; "1 saat sonra" ertelemesi
 * yalnız o dönemindi, `completeTarget`), tek seferlik kapanır. Dönen `prev` bildirimdeki "Geri al" ile kaydı eski
 * hâline getirir (saat çapası hiç değişmediği için geri almada yazılmaz).
 */
export async function completeUserReminder(id: number, kart?: { gorulen: Hali; hedef: z.input<typeof zHedef> }) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "kendi"));
    const rid = zId.parse(id);
    const { target, prev } = await getDb().transaction(async (tx) => {
      const r = await kilitle(tx, rid, me.id, kart?.gorulen);
      if (!r) throw new UserError("Hatırlatıcı bulunamadı");
      if (!r.active) throw new UserError("Bu hatırlatıcı zaten tamamlanmış");
      const prev: Snapshot = { dueDate: r.dueDate, dueTime: r.dueTime, active: r.active, doneAt: r.doneAt?.toISOString() ?? null };
      const target = kart ? zHedef.parse(kart.hedef) : completeTarget({ dueDate: r.dueDate, dueTime: r.dueTime, anchorDate: r.anchorDate, anchorTime: r.anchorTime, repeat: r.repeat as UserRepeat }, todayTR());
      await tx
        .update(s.userReminders)
        .set(target ? { ...target, doneAt: new Date(), updatedAt: new Date() } : { active: false, doneAt: new Date(), updatedAt: new Date() })
        .where(mine(rid, me.id));
      return { target, prev };
    });
    refresh();
    const next = target?.dueDate ?? null;
    return { next, prev, nextLabel: next ? ortakBicim(await istekDili()).tarih(next) : null };
  });
}

const snapshotSchema = z.object({
  dueDate: zDate,
  dueTime: zTime,
  active: z.boolean(),
  doneAt: z
    .string()
    .max(40)
    .nullable()
    .refine((v) => v === null || !Number.isNaN(new Date(v).getTime()), "Geçersiz tarih"),
});

/**
 * Geri al: "Tamamlandı" ya da "Ertele"den önceki hâl. Asistanın kartının Geri al'ı `kart` ile gelir: düzenlemenin öncesinde
 * kaydın bütün alanları (`kayit`) da geri yazılır
 */
export async function restoreUserReminder(id: number, prev: z.input<typeof snapshotSchema>, kart?: { gorulen: Hali; kayit?: Hali }) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "kendi"));
    const snap = snapshotSchema.parse(prev);
    const rid = zId.parse(id);
    const alanlar = kart?.kayit ? zHali.omit({ dueDate: true, dueTime: true, active: true, doneAt: true }).parse(kart.kayit) : {};
    await getDb().transaction(async (tx) => {
      if (!(await kilitle(tx, rid, me.id, kart?.gorulen))) throw new UserError("Hatırlatıcı bulunamadı");
      await tx
        .update(s.userReminders)
        .set({ ...alanlar, dueDate: snap.dueDate, dueTime: snap.dueTime, active: snap.active, doneAt: snap.doneAt ? new Date(snap.doneAt) : null, updatedAt: new Date() })
        .where(mine(rid, me.id));
    });
    refresh();
    return null;
  });
}

/** Ertele: bir saat (saatliyse) ya da ertesi gün. Yalnız bu dönemin tarih ve saati kayar; çapalar (gün, saat) kalır */
export async function postponeUserReminder(id: number, by: "hour" | "day", kart?: { gorulen: Hali; hedef: z.input<typeof zHedef> }) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "kendi"));
    const rid = zId.parse(id);
    const step = z.enum(["hour", "day"]).parse(by);
    const out = await getDb().transaction(async (tx) => {
      const r = await kilitle(tx, rid, me.id, kart?.gorulen);
      if (!r) throw new UserError("Hatırlatıcı bulunamadı");
      if (!r.active) throw new UserError("Tamamlanmış hatırlatıcı ertelenemez");
      const prev: Snapshot = { dueDate: r.dueDate, dueTime: r.dueTime, active: r.active, doneAt: r.doneAt?.toISOString() ?? null };
      const target = zHedef.parse(kart?.hedef ?? null) ?? postponeTarget(r, step, new Date());
      await tx.update(s.userReminders).set({ ...target, updatedAt: new Date() }).where(mine(rid, me.id));
      return { ...target, prev };
    });
    refresh();
    return out;
  });
}
