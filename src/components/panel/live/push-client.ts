"use client";

import { useSyncExternalStore } from "react";

import { sayfaDili } from "@/components/dil/dil-saglayici";
import { canliMetin } from "@/components/panel/live/canli-metin";
import { deletePushSubscription, savePushSubscription, setPushTopics } from "@/server/actions/push";

/**
 * Tarayıcı tarafı bildirim aboneliği: service worker (/sw.js, kapsamı /panel/) kaydı, izin, abonelik ve sunucuya
 * kayıt. Bildirim içeriği şifreli gelir; sw.js gösterir ve açık sekmeye haber verir (alert-center.tsx).
 */

export type PushSupport = "unsupported" | "default" | "granted" | "denied";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return Notification.permission as PushSupport;
}

let registration: Promise<ServiceWorkerRegistration | null> | null = null;

export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return Promise.resolve(null);
  registration ??= navigator.serviceWorker.register("/sw.js", { scope: "/panel/" }).catch((e: unknown) => {
    console.warn("[bildirim] service worker kaydedilemedi", e);
    registration = null;
    return null;
  });
  return registration;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, publicKey: string): boolean {
  const current = sub.options.applicationServerKey;
  if (!current) return false;
  const a = new Uint8Array(current);
  const b = keyBytes(publicKey);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Bu cihazın sunucuya kayıtlı aboneliğinin konuları; null: abonelik yok ya da kaydedilemedi */
export interface DeviceTopics {
  karaoke: boolean;
  reminders: boolean;
  orders: boolean;
  /** Kontrol listesi bildirimleri (docs/KONTROL-LISTELERI.md § 6) */
  checklists: boolean;
  /** Onay bildirimleri (docs/ONAYLAR.md) */
  approvals: boolean;
}

let deviceTopics: DeviceTopics | null = null;
const topicListeners = new Set<() => void>();

/** Abonelik kaydedilince, konu değişince ya da abonelik kapanınca: uyarı motoru ve bar ekranı bildirimin neyi getirdiğini bilsin */
export function noteDeviceTopics(t: DeviceTopics | null): void {
  deviceTopics = t;
  for (const fn of topicListeners) fn();
}

function subscribeTopics(fn: () => void) {
  topicListeners.add(fn);
  return () => {
    topicListeners.delete(fn);
  };
}

/** Bu cihazın kayıtlı abonelik konuları (src/lib/live-poll.ts pushCovers); kayıt yoksa null */
export function useDeviceTopics(): DeviceTopics | null {
  return useSyncExternalStore(subscribeTopics, () => deviceTopics, () => null);
}

/**
 * Kişinin bu tarayıcıdaki seçimi (localStorage; konu başına bir kayıt, "1" ya da "0"). Çıkış aboneliği siler, tarayıcı da onu
 * ara sıra yeniler: yeni kayıt başlangıç değerleriyle açılır, kişinin açtığı kontrol listesi bildirimi sessizce kapanırdı
 */
const SECIM_KEY = "laf:bildirim-secimi";
/** Rolüne göre başlayan ya da anlamı değişen konular rol başına saklanır: rolü değişenin eski rolündeki seçimi yenisine yazılmaz */
const ROL_KONULARI: readonly (keyof DeviceTopics)[] = ["orders", "approvals"];
/** Bu cihazda aboneliği kaydeden kişi (savePushSubscription) */
let kaydeden: { kisi: number; rol: string } | null = null;
const secimKaydi = (k: keyof DeviceTopics) => `${SECIM_KEY}:${kaydeden?.kisi}${ROL_KONULARI.includes(k) ? `-${kaydeden?.rol}` : ""}:${k}`;

/** Kişinin kaydedilen seçimi (karttaki dokunuşta yalnız değişen konu): aynı kişi yeniden abone olursa geri yazılsın */
export function rememberTopics(t: Partial<DeviceTopics>): void {
  if (!kaydeden) return;
  try {
    for (const k of Object.keys(t) as (keyof DeviceTopics)[]) window.localStorage.setItem(secimKaydi(k), t[k] ? "1" : "0");
  } catch {
    // Saklanamadı: seçim yalnız abonelikte durur
  }
}

/**
 * Aboneliğin kayıtlı konularından kişinin hatırlanan seçimine uymayanlar geri yazılır; yazılamazsa kayıtlı olan döner. Sonuç
 * hatırlanır: seçimini bu özellikten önce yapmış kişininki de ilk çıkışında kaybolmasın
 */
async function restoreTopics(endpoint: string, kayitli: DeviceTopics): Promise<DeviceTopics> {
  const fark: Partial<DeviceTopics> = {};
  try {
    for (const k of Object.keys(kayitli) as (keyof DeviceTopics)[]) {
      const secim = window.localStorage.getItem(secimKaydi(k));
      if (secim !== null && (secim === "1") !== kayitli[k]) fark[k] = secim === "1";
    }
  } catch {
    return kayitli;
  }
  if (Object.keys(fark).length && !(await setPushTopics(endpoint, fark).catch(() => null))?.ok) return kayitli;
  const sonuc = { ...kayitli, ...fark };
  rememberTopics(sonuc);
  return sonuc;
}

/** "Chrome · Windows", "Safari · iPhone" */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : canliMetin(sayfaDili()).tarayici;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}

/**
 * Bu cihazı bildirimlere abone eder (izin yoksa önce sorar; `ask` false ise sormaz, yalnız izin verilmişse yeniler).
 * Sunucunun anahtarı değiştiyse eski abonelik bırakılıp yenisi alınır. Sonuç: abonelik tercihleri ya da hata metni;
 * kayıtlı konular (ya da kaydın olmadığı) useDeviceTopics'e de yazılır.
 */
export async function subscribeDevice(
  publicKey: string,
  ask: boolean,
): Promise<({ ok: true } & DeviceTopics) | { ok: false; error: string }> {
  const res = await subscribeOnce(publicKey, ask);
  noteDeviceTopics(res.ok ? { karaoke: res.karaoke, reminders: res.reminders, orders: res.orders, checklists: res.checklists, approvals: res.approvals } : null);
  return res;
}

async function subscribeOnce(
  publicKey: string,
  ask: boolean,
): Promise<({ ok: true } & DeviceTopics) | { ok: false; error: string }> {
  if (pushSupport() === "unsupported") return { ok: false, error: canliMetin(sayfaDili()).abone.desteksiz };
  let permission = Notification.permission;
  if (permission === "default" && ask) permission = await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, error: permission === "denied" ? canliMetin(sayfaDili()).abone.izinKapali : canliMetin(sayfaDili()).abone.izinVerilmedi };
  const reg = await registerServiceWorker();
  if (!reg) return { ok: false, error: canliMetin(sayfaDili()).abone.servisYok };
  if (!reg.pushManager) return { ok: false, error: canliMetin(sayfaDili()).abone.anaEkran };
  try {
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, publicKey)) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return { ok: false, error: canliMetin(sayfaDili()).abone.eksik };
    const res = await savePushSubscription({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth }, label: deviceLabel() });
    if (!res.ok) return { ok: false, error: res.error };
    const { kisi, rol, ...kayitli } = res.data;
    // Yayın sırasında eski sunucu kişiyi göndermez: seçim kime ait bilinmeden saklanmaz
    kaydeden = kisi && rol ? { kisi, rol } : null;
    return { ok: true, ...(await restoreTopics(json.endpoint, kayitli)) };
  } catch {
    // Gizli pencere, tarayıcının push servisini engelleyen ağ ya da kesilen bağlantı: düğme takılı kalmasın
    return { ok: false, error: canliMetin(sayfaDili()).abone.ulasilamadi };
  }
}

export async function currentEndpoint(): Promise<string | null> {
  const reg = await registerServiceWorker();
  // iPhone Safari'de (ana ekrana eklenmeden) kayıt var ama pushManager yok: hata değil, "abonelik yok"
  return (await reg?.pushManager?.getSubscription())?.endpoint ?? null;
}

/** Bu cihazda bildirimleri kapatır (sunucudan siler, aboneliği bırakır) */
export async function unsubscribeDevice(): Promise<void> {
  const reg = await registerServiceWorker();
  const sub = await reg?.pushManager?.getSubscription();
  noteDeviceTopics(null);
  if (!sub) return;
  await deletePushSubscription(sub.endpoint).catch(() => null);
  await sub.unsubscribe().catch(() => false);
}

/** Çıkışta: bu cihaza başkasının bildirimi gelmesin (en çok 1,5 saniye beklenir) */
export async function forgetDeviceOnSignOut(): Promise<void> {
  if (pushSupport() === "unsupported") return;
  await Promise.race([unsubscribeDevice(), new Promise((r) => setTimeout(r, 1500))]);
}
