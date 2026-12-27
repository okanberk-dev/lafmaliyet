// Panelin uyarı motoru (src/components/panel/live/alert-center.tsx), hatırlatma penceresi (reminder-alerts.tsx), cihaz kartı
// (device-alerts.tsx) ve sipariş ekranının verisi (orders-board.tsx › useOrdersFeed) için kanca sahnesi düzeni
// (tests/helpers/kanca-sahnesi.ts): canlı veri deposu, cihaz tercihleri, ses, bildirim ve saat modülleri denetlenebilir
// sahtelerle değiştirilir, sunucu eylemleri kaydedilir. Bileşenler `canliKur()` çağrıldıktan SONRA
// yüklenmeli (require önbelleğindeki sahteleri görsünler). Tarayıcı nesneleri sahteOrtam'dan; window'un zamanlayıcıları
// elle işletilir (`zamanla`).

import { createRequire } from "node:module";
import { join } from "node:path";

import type { DevicePrefs } from "../../src/components/panel/live/prefs";
import type { DeviceTopics, PushSupport } from "../../src/components/panel/live/push-client";
import type { AudioState } from "../../src/components/panel/live/sounds";
import type { KaraokeSessionDTO } from "../../src/lib/karaoke/session";
import type { LiveResponse } from "../../src/lib/live";

const require = createRequire(import.meta.url);
const root = join(__dirname, "..", "..");
const src = (p: string) => join(root, "src", p);
const stub = (path: string, exports: unknown) => {
  require.cache[path] = { id: path, filename: path, loaded: true, exports } as unknown as NodeJS.Module;
};

export interface Kayit {
  tur: string;
  arg: unknown[];
}

export interface CanliDurum {
  data: LiveResponse | null;
  signedOut: boolean;
  checkedAt: number;
  prefs: DevicePrefs;
  audio: AudioState;
  topics: DeviceTopics | null;
  push: PushSupport;
  /** useClock'un verdiği an */
  now: number;
  /** liveNow (sunucu saati) */
  liveNow: number;
  pathname: string;
  /** Çalan alarmların sahipleri (sounds.ts) */
  owners: Set<string>;
  /** Çağrı günlüğü: ses, eylem, bildirim, depo */
  kayit: Kayit[];
  /** Sunucu eylemlerinin yanıtı (verilmezse { ok: true, data: {} }) */
  eylem: Record<string, (...a: unknown[]) => Promise<unknown>>;
}

export const canli: CanliDurum = {
  data: null,
  signedOut: false,
  checkedAt: 0,
  prefs: { sound: true, karaokeAlarms: true, orderAlerts: true, reminderAlerts: true, warnMinutes: 10, wakeLock: false, outputId: "", outputLabel: "", onlyComputer: null },
  audio: "ready",
  topics: null,
  push: "unsupported",
  now: 0,
  liveNow: 0,
  pathname: "/panel",
  owners: new Set(),
  kayit: [],
  eylem: {},
};

const yaz = (tur: string) => (...arg: unknown[]) => {
  canli.kayit.push({ tur, arg });
};
/** Günlükte bu türün çağrıları (bağımsız değişkenleriyle) */
export const cagrilar = (tur: string) => canli.kayit.filter((k) => k.tur === tur).map((k) => k.arg);

let kuruldu = false;

/** canliKur'un sahtelerle değiştirdiği modüllerin gerçeği (sahteler önbelleğe girmeden yüklenir) */
export const gercek = {} as { pushClient: typeof import("../../src/components/panel/live/push-client") };

/** Gerçek push-client.ts'in taze kopyası: modül service worker kaydını ve kişiyi saklar, her test kendi sahte kaydıyla başlasın */
export function yeniPushClient(): typeof import("../../src/components/panel/live/push-client") {
  const yol = src("components/panel/live/push-client.ts");
  const sahte = require.cache[yol];
  delete require.cache[yol];
  try {
    return require(yol) as typeof import("../../src/components/panel/live/push-client");
  } finally {
    require.cache[yol] = sahte;
  }
}

/** Modül sahtelerini require önbelleğine koyar (bir kez) */
export function canliKur(): void {
  if (kuruldu) return;
  kuruldu = true;
  stub(require.resolve("server-only"), {});
  const nav = require("next/navigation") as Record<string, unknown>;
  stub(require.resolve("next/navigation"), {
    ...nav,
    useRouter: () => ({ push: yaz("router.push"), replace() {}, refresh: yaz("router.refresh"), prefetch() {}, back() {}, forward() {} }),
    usePathname: () => canli.pathname,
    useSearchParams: () => new URLSearchParams(""),
  });
  const toast = Object.assign(yaz("toast"), {
    success: yaz("toast.success"),
    error: yaz("toast.error"),
    warning: yaz("toast.warning"),
    info: yaz("toast.info"),
    message: yaz("toast.message"),
    dismiss: yaz("toast.dismiss"),
  });
  stub(require.resolve("sonner"), { ...(require("sonner") as object), toast });

  const sahibi = () => [...canli.owners].join(",");
  stub(src("components/panel/live/sounds.ts"), {
    ALARM_RINGS: 3,
    alarmOwnersNow: sahibi,
    useAlarmOwners: sahibi,
    alarmRinging: () => canli.owners.size > 0,
    audioState: () => canli.audio,
    useAudioState: () => canli.audio,
    subscribeAudio: () => () => {},
    useAlertsAudible: () => true,
    alertsAudible: () => true,
    onlyComputerActive: () => false,
    setOnlyComputer: () => {},
    useOutputStatus: () => "ok",
    unlockAudio: async () => true,
    scheduleBurst: () => () => {},
    play: yaz("play"),
    startAlarm: (owner: string) => {
      canli.owners.add(owner);
      canli.kayit.push({ tur: "startAlarm", arg: [owner] });
    },
    stopAlarm: (...arg: unknown[]) => {
      if (arg.length && arg[0] !== undefined) canli.owners.delete(arg[0] as string);
      else canli.owners.clear();
      canli.kayit.push({ tur: "stopAlarm", arg });
    },
  });
  stub(src("components/panel/live/store.ts"), {
    useLive: () => ({ data: canli.data, offset: 0, error: null, signedOut: canli.signedOut, checkedAt: canli.checkedAt, changedAt: 0 }),
    getLive: () => ({ data: canli.data, offset: 0, error: null, signedOut: canli.signedOut, checkedAt: canli.checkedAt, changedAt: 0 }),
    subscribeLive: () => () => {},
    liveNow: () => canli.liveNow,
    bindLive: yaz("bindLive"),
    resetLive: yaz("resetLive"),
    refreshLive: () => {
      canli.kayit.push({ tur: "refreshLive", arg: [] });
      return Promise.resolve();
    },
    patchLive: (fn: (d: LiveResponse) => LiveResponse) => {
      if (canli.data) canli.data = fn(canli.data);
      canli.kayit.push({ tur: "patchLive", arg: [canli.data] });
    },
  });
  const eylem = (ad: string, varsayilan: () => unknown = () => ({ ok: true, data: {} })) => (...a: unknown[]) => {
    canli.kayit.push({ tur: ad, arg: a });
    return canli.eylem[ad] ? canli.eylem[ad](...a) : Promise.resolve(varsayilan());
  };
  const prefs = require(src("components/panel/live/prefs.ts")) as Record<string, unknown>;
  stub(src("components/panel/live/prefs.ts"), { ...prefs, usePrefs: () => canli.prefs, updatePrefs: yaz("updatePrefs"), setBranchScope: yaz("setBranchScope") });
  stub(src("server/actions/push.ts"), {
    savePushSubscription: eylem("savePushSubscription"),
    deletePushSubscription: eylem("deletePushSubscription"),
    setPushTopics: eylem("setPushTopics"),
    sendTestPush: eylem("sendTestPush", () => ({ ok: true, data: { sent: 1 } })),
  });
  // Gerçek modül (yukarıdaki sahte eylemlerle): abonelik ve konu kaydı tests/canli-yoklama.test.ts'te sınanır
  gercek.pushClient = require(src("components/panel/live/push-client.ts")) as typeof import("../../src/components/panel/live/push-client");
  stub(src("components/panel/live/push-client.ts"), {
    pushSupport: () => canli.push,
    registerServiceWorker: async () => {
      canli.kayit.push({ tur: "registerServiceWorker", arg: [] });
      return null;
    },
    useDeviceTopics: () => canli.topics,
    noteDeviceTopics: yaz("noteDeviceTopics"),
    rememberTopics: yaz("rememberTopics"),
    subscribeDevice: eylem("subscribeDevice", () => ({ ok: false, error: "Bildirim izni verilmedi" })),
    deviceLabel: () => "Deneme",
    currentEndpoint: () => (canli.eylem.currentEndpoint ? canli.eylem.currentEndpoint() : Promise.resolve(null)),
    unsubscribeDevice: eylem("unsubscribeDevice", () => undefined),
    forgetDeviceOnSignOut: async () => {},
  });
  stub(src("components/panel/live/clock.ts"), { useClock: () => canli.now });
  stub(src("components/panel/live/output-client.ts"), { applyOutput: async () => "ok", syncQuietFlag: async () => {}, QUIET_CACHE: "", QUIET_KEY: "" });
  stub(src("server/actions/site-orders.ts"), { advanceSiteOrder: eylem("advanceSiteOrder") });
  stub(src("server/actions/table-calls.ts"), { ackTableCall: eylem("ackTableCall") });
  stub(src("server/actions/karaoke.ts"), new Proxy({}, { get: (_, k) => (typeof k === "string" ? eylem(k) : undefined) }));
  stub(src("server/actions/notifications.ts"), { loadPanelNotifications: async () => [] });
  stub(src("server/actions/user-reminders.ts"), {
    completeUserReminder: eylem("completeUserReminder"),
    postponeUserReminder: eylem("postponeUserReminder"),
    restoreUserReminder: eylem("restoreUserReminder"),
    saveUserReminder: eylem("saveUserReminder"),
    deleteUserReminder: eylem("deleteUserReminder"),
  });
}

/** Durumu baştan kurar (her testin başında) */
export function canliSifirla(o: Partial<CanliDurum> = {}): void {
  Object.assign(canli, {
    data: null,
    signedOut: false,
    checkedAt: 0,
    prefs: { sound: true, karaokeAlarms: true, orderAlerts: true, reminderAlerts: true, warnMinutes: 10, wakeLock: false, outputId: "", outputLabel: "", onlyComputer: null },
    audio: "ready",
    topics: null,
    push: "unsupported",
    now: 0,
    liveNow: 0,
    pathname: "/panel",
    owners: new Set(),
    kayit: [],
    eylem: {},
    ...o,
  });
}

/** Boş canlı yanıt; alanlar üstüne yazılır */
export function canliVeri(o: Partial<LiveResponse> & { userId?: number } = {}): LiveResponse {
  const { userId = 1, ...rest } = o;
  return {
    serverNow: new Date(canli.liveNow).toISOString(),
    me: { id: userId, role: "admin" },
    karaoke: { configured: true, sessions: [], okAt: null, error: null },
    orders: undefined as unknown as LiveResponse["orders"],
    reminders: [],
    push: { publicKey: null },
    ...rest,
  };
}

export interface Zamanlayici {
  id: number;
  fn: () => void;
  ms: number;
  tekrar: boolean;
  acik: boolean;
}

/** window.setTimeout / setInterval sahtesi: çağrılar kaydedilir, elle işletilir */
export function zamanla() {
  const liste: Zamanlayici[] = [];
  let son = 0;
  const kur = (tekrar: boolean) => (fn: () => void, ms = 0) => {
    const z = { id: ++son, fn, ms, tekrar, acik: true };
    liste.push(z);
    return z.id;
  };
  const sil = (id: number) => {
    const z = liste.find((x) => x.id === id);
    if (z) z.acik = false;
  };
  return {
    liste,
    alanlar: { setTimeout: kur(false), setInterval: kur(true), clearTimeout: sil, clearInterval: sil },
    /** Açık zamanlayıcılar (aralığa göre süzülebilir) */
    acik: (ms?: number) => liste.filter((z) => z.acik && (ms === undefined || z.ms === ms)),
    /** Zamanlayıcıyı bir kez işletir (tek seferlik olan kapanır) */
    isle(z: Zamanlayici) {
      if (!z.tekrar) z.acik = false;
      z.fn();
    },
  };
}

/** Karaoke oturumu (tests/karaoke.test.ts'teki gibi; alanlar üstüne yazılır) */
export function karaokeOturumu(over: Partial<KaraokeSessionDTO> = {}): KaraokeSessionDTO {
  return {
    id: 1,
    source: "site",
    externalId: "krk-0001",
    date: "2026-10-24",
    startsAt: "2026-10-24T17:00:00.000Z",
    endsAt: "2026-10-24T19:00:00.000Z",
    extraMinutes: 0,
    endedAt: null,
    endedBy: null,
    guests: 4,
    customerName: "Ayşe",
    note: null,
    status: "confirmed",
    paymentStatus: "paid",
    totalMinor: null,
    refund: null,
    refundMinor: null,
    lastEvent: null,
    lastEventAt: null,
    createdBy: null,
    desk: null,
    bookedAt: null,
    ...over,
  };
}

/** Uyarı motorunun dokunduğu tarayıcı alanları (sahteOrtam'a verilir): zamanlayıcılar, başlık, ses yuvası */
export function motorOrtami(z: ReturnType<typeof zamanla>, belge: Record<string, unknown> = {}) {
  return {
    window: { ...z.alanlar },
    document: { title: "Panel", getElementById: () => null, documentElement: { style: { setProperty() {}, removeProperty() {} } }, ...belge },
  };
}
