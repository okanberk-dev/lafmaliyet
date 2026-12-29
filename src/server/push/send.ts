import "server-only";

import { and, eq, inArray, sql, type SQL } from "drizzle-orm";

import type { Dil } from "@/lib/dil";
import { appUrl } from "@/server/auth/tokens";
import { getDb, schema as s } from "@/server/db";
import { iletiDilleriOf } from "@/server/dil";
import { reachableUser } from "@/server/notify/reachable";
import { open, seal } from "@/server/secret-box";

import { encryptPayload, generateVapidKeys, isPushEndpoint, publicKeyOf, vapidAuthorization, type VapidKeys } from "./webpush";

/** Bildirimin içeriği (şifreli gider; service worker /sw.js gösterir) */
export interface PushMessage {
  kind: "karaoke" | "karaoke-gelmedi" | "orders" | "reminders" | "approvals" | "checklists" | "shifts" | "test";
  title: string;
  body: string;
  /** Bildirime dokununca açılan panel adresi */
  url: string;
  /** Aynı etiketli bildirim öncekinin yerine geçer */
  tag: string;
  /** Kullanıcı kapatana kadar ekranda kalsın (yeni rezervasyon) */
  requireInteraction?: boolean;
  /** Açık sekme için: zil sesi çalınsın mı */
  ring?: boolean;
  /** Metnin dili (telefonun sesli okuması); yoksa Türkçe. İşlevle verilen metinde gönderici yazar */
  dil?: Dil;
}

/** Gönderimin konusu: aboneliğin hangi tercihine bakılır (`konuKosullari`) */
export type PushTopic = "karaoke" | "orders" | "reminders" | "approvals" | "decision" | "checklists" | "shifts" | "test";

const KEY = "webpush_vapid";

/**
 * VAPID anahtarları: ortamda VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY varsa onlar; yoksa ilk kullanımda üretilip
 * veritabanında (özel anahtar AUTH_SECRET ile şifreli) saklanır, kurulum gerekmez. Eşzamanlı ilk iki istek farklı
 * anahtar üretse de yalnız ilk yazılan kalır.
 */
export async function getVapidKeys(): Promise<VapidKeys> {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) {
    if (publicKeyOf(envPrivate) !== envPublic) throw new Error("VAPID_PUBLIC_KEY ile VAPID_PRIVATE_KEY birbirini tutmuyor");
    return { publicKey: envPublic, privateKey: envPrivate };
  }
  const db = getDb();
  const read = async () => {
    const [row] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, KEY)).limit(1);
    const v = row?.value as { publicKey?: string; privateKey?: string } | undefined;
    const privateKey = v?.privateKey ? open(v.privateKey, "webpush") : null;
    return v?.publicKey && privateKey ? { publicKey: v.publicKey, privateKey } : row ? "unreadable" : null;
  };
  const found = await read();
  if (found && found !== "unreadable") return found;
  const fresh = generateVapidKeys();
  const value = { publicKey: fresh.publicKey, privateKey: seal(fresh.privateKey, "webpush"), createdAt: new Date().toISOString() };
  if (found === "unreadable") {
    // AUTH_SECRET değişmiş: eski anahtar açılamıyor. Yenisi yazılır; cihazlar açılışta yeni anahtarla yeniden abone olur.
    await db.update(s.integrationState).set({ value, updatedAt: new Date() }).where(eq(s.integrationState.key, KEY));
    return fresh;
  }
  await db.insert(s.integrationState).values({ key: KEY, value }).onConflictDoNothing();
  const stored = await read();
  if (!stored || stored === "unreadable") throw new Error("Bildirim anahtarı kaydedilemedi");
  return stored;
}

/** Tarayıcının abone olurken kullandığı genel anahtar (applicationServerKey) */
export async function vapidPublicKey(): Promise<string | null> {
  try {
    return (await getVapidKeys()).publicKey;
  } catch (e) {
    console.error("[push] anahtar", (e as Error).message);
    return null;
  }
}

export interface PushResult {
  sent: number;
  removed: number;
  failed: number;
  /**
   * `failed`'ın belirsiz olanı (yoksa alan da yok): yanıt süresinde gelmedi ya da ağ koptu, servis bildirimi almış olabilir.
   * Gidemeyeni yeniden deneyen bunu "gitmedi" saymaz (e-postadaki `uncertain`; src/server/notify/resend-http.ts)
   */
  uncertain?: number;
}

/** "Onay bildirimleri" anahtarının satırdaki değeri: müdürünki kendi sütununda (src/server/db/schema/entegrasyon-bildirim.ts) */
const onayAcik = sql`case when ${s.users.role} = 'manager' then ${s.pushSubscriptions.managerApprovals} else ${s.pushSubscriptions.approvals} end`;

/** Konunun aboneliğin tercihindeki karşılığı; tercihi olmayan konuda (vardiya, deneme) boş */
function konuKosullari(topic: PushTopic): SQL[] {
  const conditions: SQL[] = [];
  if (topic === "karaoke") conditions.push(eq(s.pushSubscriptions.karaoke, true));
  if (topic === "orders") conditions.push(sql`coalesce(${s.pushSubscriptions.orders}, ${s.users.role} = 'staff')`);
  if (topic === "reminders") conditions.push(eq(s.pushSubscriptions.reminders, true));
  if (topic === "checklists") conditions.push(eq(s.pushSubscriptions.checklists, true));
  // Yeni istek ve mağaza belgesi: alıcıları isteğe karar verebilenler (yönetici, müdür), "Onay bildirimleri" anahtarı ikisinde de
  // görünür ve geçer
  if (topic === "approvals") conditions.push(onayAcik);
  // Kendi isteğinin sonucu: tercihe yalnız yöneticide bakılır. Müdürün anahtarı ona gelen isteklerindir, personelin cihazında
  // anahtar yok (yöneticiyken kapatılıp sonra rolü değişen cihaz olabilir)
  if (topic === "decision") conditions.push(sql`(${s.pushSubscriptions.approvals} or ${s.users.role} <> 'admin')`);
  return conditions;
}

/** Aboneliğin bildirim alabilmesi: hesap bildirim alabiliyor ve abonelik geçerli oturum sürümüyle alınmış */
const aboneKosullari = (): SQL[] => [reachableUser(), eq(s.users.sessionVersion, s.pushSubscriptions.sessionVersion)];

/**
 * Konunun anahtarı açık ve bildirim alabilen en az bir cihazı olan kişiler: `sendPush`'un o konuda ulaşacağı küme. Kontrol
 * listesi hatırlatması kimin için kayıt açacağını buradan bilir (src/server/notify/checklist-alerts.ts)
 */
export async function pushAcanlar(topic: "checklists"): Promise<Set<number>> {
  const rows = await getDb()
    .selectDistinct({ userId: s.pushSubscriptions.userId })
    .from(s.pushSubscriptions)
    .innerJoin(s.users, eq(s.users.id, s.pushSubscriptions.userId))
    .where(and(...aboneKosullari(), ...konuKosullari(topic)));
  return new Set(rows.map((r) => r.userId));
}

/**
 * Aboneliklere bildirim gönderir: yalnız bildirim alabilen hesaplar (etkin ve şubesi kapalı müdür değil: panele giremeyen
 * müdürün cihazına hiçbir konuda gitmez; src/server/notify/reachable.ts) ve aboneliği alırken geçerli olan oturum sürümü
 * hâlâ geçerliyse (parola, rol ya da erişim değişince eski cihaza gitmez). `topic` aboneliğin tercihine bakar (karaoke /
 * sipariş / hatırlatıcı / onay / kontrol listesi; sipariş tercihi seçilmemişse personel cihazında açık, yöneticininkinde
 * kapalı); "test" herkese değil yalnız `userIds`'e gider. "approvals" (docs/ONAYLAR.md): yöneticiye ve isteğin şubesinin
 * müdürüne personelin yeni açtığı istek (etiket `istek-<id>`), mağazanın onay bekleyen belgesi (docs/BILDIRIMLER.md › Mağaza
 * belgeleri). "decision": isteğin sonucu, kişiye özel, yalnız isteyen (etiket `istek-<id>-sonuc`); aynı tercihe yalnız
 * yöneticide bakılır (src/server/staff-requests/push.ts); ikisinde de tutar yok. "checklists" (docs/KONTROL-LISTELERI.md § 6):
 * kişiye özel; tercihi cihazda açılmadıkça kapalı. "shifts" (docs/VARDIYA.md › Bildirimler):
 * kişiye özel, yalnız `userIds`'e (vardiyası değişen kişi, planı yazılmamış haftada yöneticiler); cihaz tercihi yok,
 * bildirim açık her cihazına gider. Süresi geçmiş abonelik (404/410) silinir; art arda 10 kez başarısız olan da ("checklists"
 * dışında: o konu gidemeyen bildirimi kendisi yeniden dener, denemeler ayrı bildirim değildir). Hata
 * fırlatmaz, sonucu sayar. `message` işlevse metin her cihaza sahibinin dilinde gider (docs/BILDIRIMLER.md › Alıcının dili):
 * her dil bir kez kurulur; hazır verilen metin olduğu gibi gider (çağıran dili kendisi çözmüştür).
 */
export async function sendPush(
  topic: PushTopic,
  message: PushMessage | ((dil: Dil) => PushMessage),
  opts: { userIds?: number[]; ttl?: number; urgency?: "high" | "normal" } = {},
): Promise<PushResult> {
  const result: PushResult = { sent: 0, removed: 0, failed: 0 };
  if (opts.userIds && !opts.userIds.length) return result;
  // Vardiya bildirimi kişiye özeldir: alıcısız çağrı herkese gitmesin
  if (topic === "shifts" && !opts.userIds) return result;
  // İsteğin sonucu ve kontrol listesi de
  if ((topic === "decision" || topic === "checklists") && !opts.userIds) return result;
  const db = getDb();
  const conditions = [...aboneKosullari(), ...konuKosullari(topic)];
  if (opts.userIds) conditions.push(inArray(s.pushSubscriptions.userId, opts.userIds));
  const subs = await db
    .select({ id: s.pushSubscriptions.id, userId: s.pushSubscriptions.userId, endpoint: s.pushSubscriptions.endpoint, p256dh: s.pushSubscriptions.p256dh, auth: s.pushSubscriptions.auth })
    .from(s.pushSubscriptions)
    .innerJoin(s.users, eq(s.users.id, s.pushSubscriptions.userId))
    .where(and(...conditions));
  if (!subs.length) return result;
  let keys: VapidKeys;
  try {
    keys = await getVapidKeys();
  } catch (e) {
    console.error("[push] anahtar yok:", (e as Error).message);
    return { ...result, failed: subs.length };
  }
  const at = new Date().toISOString();
  const diller = typeof message === "function" ? await iletiDilleriOf(subs.map((x) => x.userId), db) : null;
  const payloads = new Map<Dil, string>();
  const payloadOf = (dil: Dil): string => {
    const hazir = payloads.get(dil);
    if (hazir !== undefined) return hazir;
    const p = JSON.stringify({ ...(typeof message === "function" ? { ...message(dil), ...(dil === "en" ? { dil } : {}) } : message), at });
    payloads.set(dil, p);
    return p;
  };
  const subject = process.env.VAPID_SUBJECT?.trim() || appUrl();
  const one = async (sub: (typeof subs)[number]) => {
    if (!sub.p256dh || !sub.auth || !isPushEndpoint(sub.endpoint)) {
      await db.delete(s.pushSubscriptions).where(eq(s.pushSubscriptions.id, sub.id));
      result.removed++;
      return;
    }
    try {
      const body = encryptPayload({ p256dh: sub.p256dh, auth: sub.auth, payload: payloadOf(diller?.get(sub.userId) ?? "tr") });
      const res = await fetch(sub.endpoint, {
        method: "POST",
        headers: {
          Authorization: await vapidAuthorization({ endpoint: sub.endpoint, keys, subject }),
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(opts.ttl ?? 12 * 3600),
          Urgency: opts.urgency ?? "high",
        },
        body: new Uint8Array(body),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }).catch((e: unknown) => {
        result.uncertain = (result.uncertain ?? 0) + 1;
        throw e;
      });
      if (res.status === 404 || res.status === 410) {
        await db.delete(s.pushSubscriptions).where(eq(s.pushSubscriptions.id, sub.id));
        result.removed++;
      } else if (res.ok) {
        // Servis aldı: cihazın kaydı yazılamasa da gitmiştir
        result.sent++;
        await db
          .update(s.pushSubscriptions)
          .set({ lastSuccessAt: new Date(), failures: 0 })
          .where(eq(s.pushSubscriptions.id, sub.id))
          .catch((e: unknown) => console.error("[push] cihaz kaydı", (e as Error).message));
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch (e) {
      result.failed++;
      console.warn("[push] gönderilemedi:", new URL(sub.endpoint).hostname, (e as Error).message);
      // Aynı bildirim saat içinde 5 dakikada bir yeniden denenir (src/server/notify/checklist-alerts.ts): sayılsaydı servisin
      // bir saatlik arızası sağlam cihazın aboneliğini ve seçimlerini silerdi
      if (topic === "checklists") return;
      const [row] = await db
        .update(s.pushSubscriptions)
        .set({ failures: sql`${s.pushSubscriptions.failures} + 1` })
        .where(eq(s.pushSubscriptions.id, sub.id))
        .returning({ failures: s.pushSubscriptions.failures });
      if (row && row.failures >= 10) {
        await db.delete(s.pushSubscriptions).where(eq(s.pushSubscriptions.id, sub.id));
        result.removed++;
      }
    }
  };
  // Aynı anda en çok 5 istek. Cihazın kaydı yazılamazsa gönderim düşmez: hata yalnız hiçbir bildirim çıkmadan önce atılır
  // (gidemeyeni yeniden deneyenler buna güvenir)
  const kaydet = (e: unknown) => console.error("[push] cihaz kaydı", (e as Error).message);
  for (let i = 0; i < subs.length; i += 5) await Promise.all(subs.slice(i, i + 5).map((sub) => one(sub).catch(kaydet)));
  return result;
}
