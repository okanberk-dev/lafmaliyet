"use server";

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import type { Role } from "@/lib/constants";
import { dilli, zMetin } from "@/lib/dil/hata";
import { personelIletiMetin } from "@/lib/personel-ileti-metin";
import { requireUser } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { sendPush } from "@/server/push/send";
import { isPushEndpoint } from "@/server/push/webpush";

import { canliEylemMetin } from "./canli-hata-metin";
import { attempt, UserError } from "./util";

// Bu cihazın bildirim aboneliği. Abonelik tarayıcı profiline bağlıdır: aynı tarayıcıda başka biri giriş yaparsa
// abonelik ona geçer; çıkışta silinir. Oturum sürümüyle saklanır (src/server/push/send.ts). Abonelik başka kişiye geçince
// bütün seçimler başlangıç değerine döner (önceki kişinin seçimi yeni kişinin değildir).
// Aynı kişinin seçimini tarayıcı da hatırlar: yeniden abone olunca geri yazar (push-client.ts rememberTopics).

const zKey = z.string().trim().min(16).max(200).regex(/^[A-Za-z0-9_-]+=*$/, zMetin(canliEylemMetin, (m) => m.bildirim.anahtar));

/** "Onay bildirimleri" seçiminin sütunu: müdürünki ayrı (src/server/db/schema/entegrasyon-bildirim.ts managerApprovals) */
const onaySutunu = (rol: Role) => (rol === "manager" ? "managerApprovals" : "approvals");

const subscriptionSchema = z.object({
  endpoint: z.string().trim().max(1024).refine(isPushEndpoint, zMetin(canliEylemMetin, (m) => m.bildirim.servisTaninmadi)),
  keys: z.object({ p256dh: zKey, auth: zKey }),
  label: z.string().trim().max(80).nullish(),
});

/** Abonelik kaydı (açılışta da çağrılır: aynı adres güncellenir, kişi ve oturum sürümü tazelenir) */
export async function savePushSubscription(input: z.input<typeof subscriptionSchema>) {
  return attempt(async () => {
    const me = await requireUser("kendi");
    const data = subscriptionSchema.parse(input);
    const db = getDb();
    const [u] = await db.select({ sessionVersion: s.users.sessionVersion }).from(s.users).where(eq(s.users.id, me.id)).limit(1);
    if (!u) throw new UserError(dilli(canliEylemMetin, (m) => m.bildirim.kullaniciYok));
    const values = {
      userId: me.id,
      endpoint: data.endpoint,
      p256dh: data.keys.p256dh.replace(/=+$/, ""),
      auth: data.keys.auth.replace(/=+$/, ""),
      label: data.label || null,
      sessionVersion: u.sessionVersion,
      failures: 0,
      updatedAt: new Date(),
    };
    // Kayıtlı abonelik başkasınındı (oturumu çıkış yapmadan düştü): onun kapattıkları yeni kişiyi sessizce susturmasın, açtığı
    // kontrol listesi bildirimi istemeyene gitmesin. Aynı kişinin seçimi durur, kartta görünür ve oradan değişir
    const devir = sql`${s.pushSubscriptions.userId} <> excluded.user_id`;
    const [row] = await db
      .insert(s.pushSubscriptions)
      .values(values)
      .onConflictDoUpdate({
        target: s.pushSubscriptions.endpoint,
        set: {
          ...values,
          karaoke: sql`case when ${devir} then true else ${s.pushSubscriptions.karaoke} end`,
          reminders: sql`case when ${devir} then true else ${s.pushSubscriptions.reminders} end`,
          orders: sql`case when ${devir} then null else ${s.pushSubscriptions.orders} end`,
          checklists: sql`case when ${devir} then false else ${s.pushSubscriptions.checklists} end`,
          approvals: sql`case when ${devir} then true else ${s.pushSubscriptions.approvals} end`,
          managerApprovals: sql`case when ${devir} then true else ${s.pushSubscriptions.managerApprovals} end`,
        },
      })
      .returning({ karaoke: s.pushSubscriptions.karaoke, reminders: s.pushSubscriptions.reminders, orders: s.pushSubscriptions.orders, checklists: s.pushSubscriptions.checklists, approvals: s.pushSubscriptions[onaySutunu(me.role)] });
    // Sipariş bildirimi seçilmemişse role göre: barın personel cihazında açık, yöneticininkinde kapalı
    // `kisi`, `rol`: seçimin tarayıcıdaki anahtarı (push-client.ts rememberTopics)
    return { kisi: me.id, rol: me.role, karaoke: row.karaoke, reminders: row.reminders, orders: row.orders ?? me.role === "staff", checklists: row.checklists, approvals: row.approvals };
  });
}

/** Bu cihazda bildirimleri kapatır ya da çıkışta aboneliği siler */
export async function deletePushSubscription(endpoint: string) {
  return attempt(async () => {
    const me = await requireUser("kendi");
    const e = z.string().max(1024).parse(endpoint);
    await getDb()
      .delete(s.pushSubscriptions)
      .where(and(eq(s.pushSubscriptions.endpoint, e), eq(s.pushSubscriptions.userId, me.id)));
    return null;
  });
}

/** Bu cihazda hangi bildirimler gelsin: yalnız verilen konular yazılır (açık kalmış ikinci sekme öbürlerini eski hâline döndürmesin) */
export async function setPushTopics(endpoint: string, topics: { karaoke?: boolean; reminders?: boolean; orders?: boolean; checklists?: boolean; approvals?: boolean }) {
  return attempt(async () => {
    const me = await requireUser("kendi");
    const e = z.string().max(1024).parse(endpoint);
    const { approvals, ...t } = z.object({ karaoke: z.boolean().optional(), reminders: z.boolean().optional(), orders: z.boolean().optional(), checklists: z.boolean().optional(), approvals: z.boolean().optional() }).parse(topics);
    const [row] = await getDb()
      .update(s.pushSubscriptions)
      .set({ ...t, [onaySutunu(me.role)]: approvals, updatedAt: new Date() })
      .where(and(eq(s.pushSubscriptions.endpoint, e), eq(s.pushSubscriptions.userId, me.id)))
      .returning({ id: s.pushSubscriptions.id });
    if (!row) throw new UserError(dilli(canliEylemMetin, (m) => m.bildirim.cihazKayitliDegil));
    return null;
  });
}

/** Kişinin kendi cihazlarına deneme bildirimi */
export async function sendTestPush() {
  return attempt(async () => {
    const me = await requireUser("kendi");
    const r = await sendPush(
      "test",
      (dil) => ({ kind: "test", title: personelIletiMetin(dil).bildirim.deneme, body: personelIletiMetin(dil).bildirim.denemeGovde, url: "/panel/karaoke", tag: "laf-test", ring: true }),
      { userIds: [me.id], ttl: 300 },
    );
    if (!r.sent) throw new UserError(dilli(canliEylemMetin, (m) => (r.failed ? m.bildirim.gonderilemedi : m.bildirim.cihazYok)));
    return r;
  });
}
