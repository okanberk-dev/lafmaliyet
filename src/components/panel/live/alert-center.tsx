"use client";

import { BellRing, Plus } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useIsYeri } from "@/components/panel/is-yeri";
import { canliMetin } from "@/components/panel/live/canli-metin";
import { toastUnreachable } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { osNotificationSilent } from "@/lib/audio-output";
import { BRANCH_PARAM } from "@/lib/branches";
import type { Role } from "@/lib/constants";
import { roomBusyUntil } from "@/lib/karaoke/overlap";
import { alarmPlan, eventMessage, isBlock, isLive, isPlayable, phase, sessionEnd, sessionStart, timeRange, trClock, type KaraokeSessionDTO, type PlannedAlarm } from "@/lib/karaoke/session";
import { ALERTS_REFRESH_EVENT, LIVE_POLL, listensForAlerts, livePollDue, pushCovers, refreshesScreen, soundRow } from "@/lib/live-poll";
import { callRingMessage, callsToRing } from "@/lib/site-orders/calls";
import { dueRingMessage, dueSoonToRing, ordersToRing, ringMessage } from "@/lib/site-orders/feed";
import { dueInstant, planReminderAlerts, reminderAlarm, ringingReminders } from "@/lib/user-reminders";
import { endKaraokeSession, extendKaraokeSession } from "@/server/actions/karaoke";

import { useClock } from "./clock";
import { applyOutput, syncQuietFlag } from "./output-client";
import { onlyComputerOn, setBranchScope, setShellRole, updatePrefs, usePrefs } from "./prefs";
import { pushSupport, registerServiceWorker, subscribeDevice, useDeviceTopics } from "./push-client";
import { ReminderAlerts, showReminder } from "./reminder-alerts";
import {
  alarmOwnersNow,
  alarmRinging,
  audioState,
  onlyComputerActive,
  play,
  scheduleBurst,
  setOnlyComputer,
  startAlarm,
  stopAlarm,
  unlockAudio,
  useAlarmOwners,
  useAlertsAudible,
  useAudioState,
} from "./sounds";
import { bindLive, getLive, liveNow, patchLive, refreshLive, resetLive, useLive } from "./store";

/** Çalan uyarıların anahtarları (sayfa yenilense de aynı uyarı ikinci kez çalmasın) */
const FIRED_KEY = "laf:calan-uyarilar";

/** Bu cihazda az önce başlatılan sayaçlar: başlatan "Sayaç başladı"yı gördü, "Karaoke başladı" ikinci kez çıkmasın */
const STARTED_HERE = new Set<number>();
export function startedOnThisDevice(sessionId: number): void {
  STARTED_HERE.add(sessionId);
}
/**
 * Bu cihazdan elle eklenen rezervasyonlar (sitenin kimliği): ekleyen "Rezervasyon eklendi"yi gördü, aynı rezervasyon için
 * "Yeni karaoke rezervasyonu" zili bu cihazda ikinci kez çalmasın (öteki cihazlarda çalar). Sayaç ve alarm her yerde aynı
 */
const ADDED_HERE = new Set<string>();
export function addedOnThisDevice(externalId: string): void {
  ADDED_HERE.add(externalId);
}
/**
 * Bu cihazdan kaldırılan elle satırlar (sitenin kimliği): kaldıran "Rezervasyon kaldırıldı"yı gördü, aynı satır için
 * "Karaoke rezervasyonu iptal edildi" zili bu cihazda ikinci kez çalmasın (öteki cihazlarda çalar). İstek gitmeden
 * işaretlenir (eşitleme yanıttan önce gelebilir); site kaldırmazsa işaret geri alınır.
 */
const REMOVED_HERE = new Set<string>();
export function removedOnThisDevice(externalId: string, removed = true): void {
  if (removed) REMOVED_HERE.add(externalId);
  else REMOVED_HERE.delete(externalId);
}
/** Bu cihazda yapılan elle eklemenin / kaldırmanın kendi olayı (ekleyen ya da kaldıran sonucu zaten gördü) */
function ownDeskEvent(s: Pick<KaraokeSessionDTO, "externalId" | "lastEvent">): boolean {
  if (!s.externalId) return false;
  return (s.lastEvent === "created" && ADDED_HERE.has(s.externalId)) || (s.lastEvent === "cancelled" && REMOVED_HERE.has(s.externalId));
}
/**
 * Karaoke uyarıları dakikada bir yeniden planlanır: 12 saatten ilerideki başlangıç veri değişmeden de zamanında kurulur
 * (sabah açılan bar ekranı, akşamki rezervasyon), uykudan uyanan cihazın kaçan zamanlayıcısı yeniden kurulur. Aynı uyarı
 * iki kez çalmaz (anahtar).
 */
const REPLAN_MS = 60_000;
/** Karaoke ekranı: bu cihazda karaoke uyarıları kapalıysa satır her zaman; başka ekranda yalnız oturum sürerken ya da yakınken */
const KARAOKE_PATH = "/panel/karaoke";
/** Duyurulan karaoke olayları (aynı yeni rezervasyon için iki kez zil çalmasın) */
const SEEN_KEY = "laf:duyurulan-olaylar";
/** Bu cihazın gördüğü laffogato.net siparişleri (aynı yeni sipariş için iki kez zil çalmasın) */
const SEEN_ORDERS_KEY = "laf:gorulen-siparisler";
/** Hazırlanma zili bu cihazda çalmış planlı siparişler (vaktine 15 dakika kala bir kez) */
const DUE_RUNG_KEY = "laf:planli-siparis-zili";
/** Bu cihazın gördüğü masa çağrıları ("Garson çağır"; aynı çağrı için iki kez zil çalmasın) */
const SEEN_CALLS_KEY = "laf:gorulen-cagrilar";
/** Siparişlerin ve masa çağrılarının ekranı: zilin "Gör"ü ve bildirimin adresi */
const ORDERS_PATH = "/panel/siparisler";

function loadKeys(key: string): Set<string> {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(key) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

function saveKeys(key: string, set: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...set].slice(-300)));
  } catch {
    // Saklanamadı: bu sayfada geçerli
  }
}

const sessionName = (s: KaraokeSessionDTO, m: typeof canliMetin.tr) => s.customerName || (s.source === "panel" ? m.karaoke.rezervasyonsuz : "Karaoke");

/**
 * Sekme arka plandayken (ya da küçültülmüşken) sistem bildirimi; izin yoksa bir şey yapmaz. Sesi sayfa kendisi
 * (seçilen hoparlörden) çaldıysa bildirim sessizdir: işletim sisteminin bildirim sesi varsayılan çıkıştan, yani
 * müziğin çaldığı Bluetooth hoparlörden gelirdi.
 */
/**
 * Sistem bildirimi sessiz mi: "yalnız bu bilgisayar" açıkken hep (işletim sisteminin sesi genel hoparlörden çalar),
 * değilse sesi sekme kendisi çalıyorsa
 */
const quietOs = (soundOn: boolean) => osNotificationSilent(onlyComputerActive(), soundOn && audioState() === "ready");

async function notify(title: string, body: string, tag: string, url: string, opts: { requireInteraction?: boolean; silent?: boolean } = {}) {
  if (typeof document === "undefined" || document.visibilityState === "visible" || pushSupport() !== "granted") return;
  const reg = await registerServiceWorker();
  await reg
    ?.showNotification(title, { body, tag, requireInteraction: opts.requireInteraction ?? false, silent: opts.silent ?? false, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", lang: "tr", data: { url } })
    .catch(() => {});
}

/**
 * Karaoke şeridinin yüksekliği kabukta --alarm-h olur (globals.css): içerik, telefondaki üst çubuk (başlık, zil, menü)
 * ve çekmece şeridin altına iner; şerit sabit kalır ama hiçbir düğmeyi örtmez. Şerit kalkınca boşluk da kalkar.
 */
function reserveAlarmSpace(el: HTMLDivElement) {
  const root = document.documentElement;
  const set = () => root.style.setProperty("--alarm-h", `${el.offsetHeight}px`);
  set();
  const observer = new ResizeObserver(set);
  observer.observe(el);
  return () => {
    observer.disconnect();
    root.style.removeProperty("--alarm-h");
  };
}

/** Panel düzenindeki ses yuvası (app/panel/layout.tsx); düzen kalıcı olduğu için bir kez bulunur */
const noopSubscribe = () => () => {};
const soundSlotOf = () => document.getElementById("ses-yuvasi");

/**
 * Panelin uyarı motoru (kabukta bir kez; hangi ekranda olunursa olsun çalışır): canlı veriyi yönetir, karaoke
 * oturumlarının başlangıç / az kaldı / süre doldu uyarılarını ve saatli kişisel hatırlatmaları zamanında çalar (hatırlatma
 * ekranın ortasında açılır, yapılana kadar köşede durur: reminder-alerts.tsx), yeni
 * rezervasyonda, laffogato.net'ten gelen yeni uygulama siparişinde ve masa çağrısında (bu cihazda sipariş zili açıksa;
 * masa siparişi daha uzun, çağrı kapı zili) zil çalar, süre dolunca "Haber verdim" denene kadar alarmı sürdürür ve üstte şerit gösterir.
 *
 * İstek bütçesi (src/lib/live-poll.ts; veritabanı Neon'un ücretsiz planında, her kontrol onu uyandırır): sekme öndeyken
 * bildirim açıkken 30 dakikada, kapalıyken dakikada bir, ekran 10 dakikadır kullanılmıyorsa ve bir saat içinde oturum
 * ya da saatli hatırlatıcı yoksa 10 dakikada bir; son karaoke çekmesi başarısızken (sarı satır) bildirim açık olsa da
 * dakikada bir (site canlı uç sorulunca yeniden denenir); arka planda yalnız bildirim gelmeyen ve zili açık cihaz (bar
 * ekranı) 10 dakikada bir sorar (yeni sipariş ve rezervasyon zili en geç ~10 dakikada); alarm çalarken (başka cihazda
 * susturulursa burada da sussun) 15 saniyede bir. "Bildirim açık": izin, kayıtlı abonelik ve zili açık konular
 * (pushCovers). Hepsi ETag'li; değişiklik yoksa 304.
 *
 * Canlı veri kabuktaki kullanıcıya bağlıdır (`userId`, sunucudan): kabuk açılınca depo bu kişiye bağlanır, kapanınca
 * (çıkış, oturum düştü, giriş sayfası) boşalır; hatırlatıcılar yalnız bu kişininse kurulur. Oturum düşünce (401) sayfa
 * sunucudan yeniden istenir, sunucu giriş sayfasına gönderir: ortak tablette önceki kişinin ekranı ve verisi açık
 * kalmaz (denetim KA-01).
 */
export function AlertCenter({ role, userId, branchScope = null }: { role: Role; userId: number; branchScope?: string | null }) {
  const dil = useDil();
  const m = useMetin(canliMetin);
  // Kabuk verir: mağazada "kafenin hoparlörü" yok (docs/DIL.md › Mağazanın sözü)
  const isYeri = useIsYeri();
  const live = useLive();
  const prefs = usePrefs(role);
  const onlyComputer = onlyComputerOn(prefs);
  const audible = useAlertsAudible();
  const router = useRouter();
  const pathname = usePathname();
  const audio = useAudioState();
  const alarmOwners = useAlarmOwners();
  /** Sürekli sesli bir hatırlatma çalıyor ("Yaptım" ya da "Sesi kes"e kadar; reminder-alerts.tsx) */
  const reminderRinging = ringingReminders(alarmOwners).length > 0;
  const [busy, setBusy] = useState<number | null>(null);
  /** Uzatma sitedeki bir rezervasyonla ya da kapatılan saatle çakışıyor: personele sorulur */
  const [clash, setClash] = useState<{ s: KaraokeSessionDTO; minutes: number; title: string; message: string } | null>(null);
  /** Karaoke uyarılarının yeniden planlanma sayacı (REPLAN_MS) */
  const [planTick, setPlanTick] = useState(0);
  const fired = useRef<Set<string> | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const seenOrders = useRef<Set<string> | null>(null);
  const dueRung = useRef<Set<string> | null>(null);
  const seenCalls = useRef<Set<string> | null>(null);
  /** Sıradaki planlı siparişin zil anı gelince artar (veri değişmeden zilin bakması için) */
  const [dueTick, setDueTick] = useState(0);
  const bursts = useRef(new Map<string, () => void>());
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  const data = live.data;
  const sessions = useMemo(() => data?.karaoke.sessions ?? [], [data]);
  // Savunma: yanıt kabuktaki kullanıcının değilse hiçbir hatırlatıcı kurulmaz (başkasının notu bu ekranda açılmasın)
  const reminders = useMemo(() => (data && data.me.id === userId ? data.reminders : []), [data, userId]);
  // Bugün süren ya da sürecek oturum varken saniyede bir, yoksa yarım dakikada bir
  const now = useClock(sessions.some(isLive) ? 1000 : 30_000);
  const overtime = prefs.karaokeAlarms && now ? sessions.filter((s) => phase(s, now) === "overtime") : [];
  const overtimeKey = overtime.map((s) => s.id).join(",");

  /**
   * Karaoke, hatırlatıcı ya da Bugün ekranındaysa sunucu bileşenleri de yenilensin (Bugün ikisini de gösterir); onay
   * bildiriminde Onaylar ve taslak sayfası da (src/lib/live-poll.ts › refreshesScreen)
   */
  const refreshScreen = useCallback(
    (kind?: string) => {
      if (refreshesScreen(pathRef.current, kind)) router.refresh();
    },
    [router],
  );

  // Açılışta ve sekmeye dönünce, ağ gelince canlı veri. Depo önce bu kullanıcıya bağlanır (başkasının ya da düşmüş
  // oturumun verisi varsa boşalır); kabuk kapanınca boşaltılır
  useEffect(() => {
    bindLive(userId);
    void refreshLive();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshLive();
    };
    const onOnline = () => void refreshLive();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onOnline);
      resetLive();
      // Kabuk kapandı (çıkış, giriş sayfası) ya da başka kullanıcı geldi: önceki kişinin sürekli sesli hatırlatması giriş
      // ekranında çalmaya devam etmesin (orada susturacak düğme yok). Her hatırlatma kendi alarmını susturur; karaoke
      // alarmını kendi etkisinin temizliği keser
      for (const id of ringingReminders(alarmOwnersNow())) stopAlarm(reminderAlarm(id));
    };
  }, [userId]);

  // Oturum düştü (401) ya da çerez artık başka bir kullanıcının: sayfa sunucudan yeniden istenir; sunucu giriş
  // sayfasına gönderir (kabuk kapanır) ya da kabuğu yeni kullanıcıyla çizer. Kabuk aynı kişiyle kalırsa (çerez o arada
  // yenilendi: ad değişikliği, iki adımlı doğrulama açıldı) canlı veri yarım dakika sonra yeniden istenir
  const signedOut = live.signedOut;
  useEffect(() => {
    if (!signedOut) return;
    router.refresh();
    const retry = window.setTimeout(() => {
      bindLive(userId);
      void refreshLive();
    }, 30_000);
    return () => window.clearTimeout(retry);
  }, [signedOut, router, userId]);

  // Service worker: bildirim gelince canlı veriyi yenile (zil, aşağıdaki olay karşılaştırmasından çalar)
  useEffect(() => {
    if (pushSupport() === "unsupported") return;
    void registerServiceWorker();
    const onMessage = (e: MessageEvent) => {
      const msg = e.data as { type?: string; kind?: string; title?: string; body?: string; url?: string; ring?: boolean } | null;
      // Dokunulan bildirimin ekranı (sw.js › notificationclick): mağaza sayfasını bildirim işçisi götüremez
      if (msg?.type === "laf:git" && msg.url?.startsWith("/panel")) router.push(msg.url);
      if (msg?.type !== "laf:push") return;
      // Servis çalışanına yanıt: sesi bu sekme (seçilen hoparlörden) çalacaksa sistem bildirimi sessiz gösterilir
      const willRing =
        prefs.sound &&
        audioState() === "ready" &&
        // yönetici-kapsamı: kendi cihazın ses tercihi
        (msg.kind === "test" || (msg.kind === "karaoke" && (prefs.karaokeAlarms || role === "admin")) || (msg.kind === "orders" && prefs.orderAlerts));
      // "Yalnız bu bilgisayar": sistem bildirimi her durumda sessiz (sesi genel hoparlörden çalardı)
      e.ports[0]?.postMessage({ willRing, quiet: onlyComputerActive() });
      if (msg.kind === "approvals" || msg.kind === "shifts" || msg.kind === "checklists") {
        // Onay bildirimi (yöneticiye ve müdüre personelin yeni isteği, personele isteğinin sonucu; src/server/staff-requests/push.ts), vardiya
        // bildirimi (vardiyası değişen kişiye, planı yazılmamış haftada yöneticiye; src/server/vardiya/notify.ts) ve kontrol listesi
        // hatırlatması (src/server/notify/checklist-alerts.ts): canlı veride yok.
        // Sekme öndeyken sistem bildirimi çıkmaz (sw.js): bildirim burada, zil ve açık ekran yenilenir
        refreshScreen(msg.kind);
        window.dispatchEvent(new Event(ALERTS_REFRESH_EVENT));
        if (document.visibilityState === "visible" && msg.title) {
          const url = msg.url;
          // Ekran zaten açıksa düğme yalnız başka şubenin (birden çoksa "Tümü") listesine götürür
          const sube = url ? new URLSearchParams(url.split("#")[0].split("?")[1]).get(BRANCH_PARAM) : null;
          const acik = url !== undefined && pathRef.current === url.split(/[?#]/)[0] && (!sube || sube === branchScope);
          toast.info(msg.title, {
            id: `${msg.kind === "shifts" ? "vardiya" : msg.kind === "checklists" ? "kontrol" : "onay"}-${url ?? msg.title}`,
            description: msg.body,
            duration: 10_000,
            action: url && !acik ? { label: m.gor, onClick: () => router.push(url) } : undefined,
          });
        }
        return;
      }
      void refreshLive().then(() => refreshScreen(msg.kind));
      // Karaoke misafiri gelmedi (yöneticiye; src/server/karaoke/no-show-push.ts): zil çalmaz, sekme öndeyken sistem
      // bildirimi çıkmadığı için burada söylenir
      if (msg.kind === "karaoke-gelmedi" && document.visibilityState === "visible" && msg.title) toast.info(msg.title, { id: "karaoke-gelmedi", description: msg.body, duration: 10_000 });
      if (msg.kind === "test") {
        if (prefs.sound) play("test");
        toast.success(msg.title ?? m.denemeBildirimi, { description: msg.body });
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [m, prefs.sound, prefs.karaokeAlarms, prefs.orderAlerts, role, refreshScreen, router, branchScope]);

  // Ses çıkışı: bu cihazda seçilen hoparlör (Bluetooth hoparlörde müzik çalarken uyarılar bilgisayardan gelsin);
  // hoparlör takılıp çıkınca yeniden uygulanır
  // "Yalnız bu bilgisayar" (Tuzla Köyiçi'nde varsayılan): ses yalnız seçilen hoparlörden, yoksa susar; sistem
  // bildirimi hep sessiz (servis çalışanı da işareti okur)
  const { outputId, outputLabel } = prefs;
  useEffect(() => setBranchScope(branchScope), [branchScope]);
  // Sayfadaki kart (Bu cihazda uyarılar) müdürde de uyarıyı çalan kabuğun tercihini yazsın
  useEffect(() => setShellRole(role), [role]);
  // Şube seçimi değişince canlı veri hemen yeniden istenir: karaoke, sipariş ve masa çağrısı seçili şubenin özelliğine
  // göre gelir (docs/SUBE.md › Şube özellikleri); eski şubenin listesi bir sonraki yoklamaya dek kalmasın
  const shownScope = useRef(branchScope);
  useEffect(() => {
    if (shownScope.current === branchScope) return;
    shownScope.current = branchScope;
    void refreshLive();
  }, [branchScope]);
  useEffect(() => {
    setOnlyComputer(onlyComputer);
    void syncQuietFlag(onlyComputerActive());
  }, [onlyComputer]);
  useEffect(() => {
    void applyOutput(role, { outputId, outputLabel }, onlyComputer);
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const onChange = () => void applyOutput(role, { outputId, outputLabel }, onlyComputer);
    md.addEventListener("devicechange", onChange);
    return () => md.removeEventListener("devicechange", onChange);
  }, [role, outputId, outputLabel, onlyComputer]);

  // İzin verilmişse abonelik her açılışta tazelenir (sunucu anahtarı değiştiyse yenisi alınır)
  const publicKey = data?.push.publicKey ?? null;
  useEffect(() => {
    if (publicKey && pushSupport() === "granted") void subscribeDevice(publicKey, false).catch(() => null);
  }, [publicKey]);

  // Yedek kontrol (src/lib/live-poll.ts): zamanlayıcı beş saniyede bir yalnız vaktin gelip gelmediğine bakar; sorulma
  // anı son başarılı yanıttan (bildirim, sekmeye dönüş ve eylemler de sorar) ya da son yedek isteğinden sayılır.
  // Bildirim açık: izin, kayıtlı abonelik (yukarıdaki tazeleme yazar) ve zili açık konular aboneliğinde de açık.
  const topics = useDeviceTopics();
  const pushOn = pushCovers({ granted: Boolean(publicKey) && pushSupport() === "granted", topics, orderAlerts: prefs.orderAlerts, karaokeAlarms: prefs.karaokeAlarms });
  // Alarm çalarken sık sorulur: başka cihazda "Haber verdim" / "Yaptım" denirse burada da sussun
  const ringing = overtime.length > 0 || reminderRinging;
  const soon =
    sessions.some((s) => isLive(s) && !s.endedAt && sessionEnd(s) > now && sessionStart(s) - now < LIVE_POLL.soonMs) ||
    reminders.some((r) => {
      const at = dueInstant(r);
      return r.active && at !== null && at > now && at - now < LIVE_POLL.soonMs;
    });
  // Son karaoke çekmesi düştü: bildirim gelmez, site bu sekmenin sorusuyla yeniden denenir (bildirim açık olsa da sık)
  const failing = Boolean(data?.karaoke.error);
  // Bu cihaz yeni sipariş / rezervasyonda zil çalar: bildirim gelmiyorsa arka planda da seyrek sorar (bar ekranı)
  const listening = listensForAlerts(prefs, audio === "ready");
  const poll = useRef({ pushOn, ringing, soon, failing, listening });
  useEffect(() => {
    poll.current = { pushOn, ringing, soon, failing, listening };
  }, [pushOn, ringing, soon, failing, listening]);
  useEffect(() => {
    let lastTouch = Date.now();
    let lastAsked = Date.now();
    const touch = () => {
      lastTouch = Date.now();
    };
    document.addEventListener("pointerdown", touch, { capture: true, passive: true });
    document.addEventListener("keydown", touch, { capture: true });
    const id = window.setInterval(() => {
      const nowMs = Date.now();
      const p = poll.current;
      const input = { visible: document.visibilityState === "visible", ringing: p.ringing, pushOn: p.pushOn, sinceActiveMs: nowMs - lastTouch, soon: p.soon, failing: p.failing, listening: p.listening };
      if (!livePollDue(input, Math.max(lastAsked, getLive().checkedAt), nowMs)) return;
      lastAsked = nowMs;
      void refreshLive();
    }, LIVE_POLL.tickMs);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("pointerdown", touch, { capture: true });
      document.removeEventListener("keydown", touch, { capture: true });
    };
  }, []);

  // Ses: ilk dokunuşta açılır
  useEffect(() => {
    const unlock = () => void unlockAudio();
    document.addEventListener("pointerdown", unlock, { capture: true });
    document.addEventListener("keydown", unlock, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", unlock, { capture: true });
      document.removeEventListener("keydown", unlock, { capture: true });
    };
  }, []);

  // Yeni / iptal / saat değişikliği: verideki olaylar bir kez duyurulur (ilk yüklemede eskiler sessizce işaretlenir)
  useEffect(() => {
    if (!data) return;
    const first = seen.current === null;
    seen.current ??= loadKeys(SEEN_KEY);
    let changed = false;
    for (const s of data.karaoke.sessions) {
      if (!s.lastEvent || !s.lastEventAt) continue;
      const key = `${s.id}:${s.lastEvent}:${s.lastEventAt}`;
      if (seen.current.has(key)) continue;
      seen.current.add(key);
      changed = true;
      // İlk yüklemede yalnız son iki dakikanın olayları duyurulur (bildirimden açılan sayfa yeniden çalmasın diye)
      if (first && Date.parse(s.lastEventAt) < liveNow() - 120_000) continue;
      // Kapatılan saat rezervasyon değil (sunucu olay yazmaz; savunma); bu cihazdan elle eklenen ya da kaldırılan satırı
      // ekleyen / kaldıran gördü
      if (isBlock(s) || ownDeskEvent(s)) continue;
      // Yeni ya da saati değişen rezervasyon şu an süren rezervasyonsuz sayaçla kesişiyor: "… · Oda şu an 22:15'e kadar dolu"
      const busyUntil = s.lastEvent === "created" || s.lastEvent === "changed" ? roomBusyUntil(s, data.karaoke.sessions, liveNow()) : null;
      const msg = eventMessage(s.lastEvent, { startsAt: sessionStart(s), endsAt: sessionEnd(s), guests: s.guests, name: s.customerName, status: s.status, paymentStatus: s.paymentStatus }, liveNow(), busyUntil, dil);
      // yönetici-kapsamı: kendi cihazın ses tercihi
      if (prefs.sound && (prefs.karaokeAlarms || role === "admin")) play(s.lastEvent === "created" ? "ring" : "warn");
      const show = s.lastEvent === "created" ? toast.success : toast;
      show(msg.title, { description: msg.body, duration: 12_000, action: { label: m.gor, onClick: () => router.push("/panel/karaoke") } });
    }
    if (changed) saveKeys(SEEN_KEY, seen.current);
  }, [m, data, prefs.sound, prefs.karaokeAlarms, role, router]);

  // laffogato.net'ten yeni uygulama siparişi: bu cihazın görmediği her yeni (`new`) sipariş bir kez çalar; masa siparişi
  // önce ve daha uzun. Zil kapalı cihazda da görülmüş sayılır (sonradan açılınca eskiler için çalmasın).
  useEffect(() => {
    // Yayın sırasında eski sunucudan gelen yanıtta sipariş alanı olmayabilir
    if (!data?.orders) return;
    const first = seenOrders.current === null;
    seenOrders.current ??= loadKeys(SEEN_ORDERS_KEY);
    const { ring, markSeen } = ordersToRing(data.orders.list, seenOrders.current, { first, nowMs: liveNow() });
    if (!markSeen.length) return;
    for (const id of markSeen) seenOrders.current.add(id);
    saveKeys(SEEN_ORDERS_KEY, seenOrders.current);
    if (!ring.length || !prefs.orderAlerts) return;
    const table = ring.some((o) => o.fulfillment === "table");
    if (prefs.sound) play(table ? "table" : "ring");
    const msg = ringMessage(ring, dil);
    (table ? toast.warning : toast.success)(msg.title, {
      description: msg.body,
      duration: table ? 30_000 : 15_000,
      action: { label: m.gor, onClick: () => router.push(ORDERS_PATH) },
    });
    void notify(msg.title, msg.body, `siparis-${ring[0].id}`, ORDERS_PATH, { silent: quietOs(prefs.sound) });
  }, [dil, m, data, prefs.orderAlerts, prefs.sound, router]);

  // Masa çağrısı ("Garson çağır"): bu cihazın görmediği her açık çağrı bir kez, siparişten ayrı desenle (kapı zili);
  // ilk yüklemede iki dakikadan eskiler sessizce görülmüş sayılır. Sipariş zili kapalı cihazda da görülmüş sayılır
  // (src/lib/site-orders/calls.ts › callsToRing)
  useEffect(() => {
    if (!data?.orders) return;
    const first = seenCalls.current === null;
    seenCalls.current ??= loadKeys(SEEN_CALLS_KEY);
    const { ring, markSeen } = callsToRing(data.orders.calls, seenCalls.current, { first, nowMs: liveNow() });
    if (!markSeen.length) return;
    for (const id of markSeen) seenCalls.current.add(id);
    saveKeys(SEEN_CALLS_KEY, seenCalls.current);
    if (!ring.length || !prefs.orderAlerts) return;
    if (prefs.sound) play("call");
    const msg = callRingMessage(ring, dil);
    toast.warning(msg.title, { description: msg.body, duration: 30_000, action: { label: m.gor, onClick: () => router.push(ORDERS_PATH) } });
    void notify(msg.title, msg.body, `cagri-${ring[0].id}`, ORDERS_PATH, { silent: quietOs(prefs.sound) });
  }, [dil, m, data, prefs.orderAlerts, prefs.sound, router]);

  // Planlı sipariş (gel-al, "Yarın 09:00"): vaktine 15 dakika kala bir kez hazırlanma zili; ekran sonradan açılsa da
  // (src/lib/site-orders/feed.ts › dueSoonToRing). Sıradaki zilin anına zamanlayıcı kurulur.
  useEffect(() => {
    if (!data?.orders) return;
    dueRung.current ??= loadKeys(DUE_RUNG_KEY);
    const { ring, markRung, nextAt } = dueSoonToRing(data.orders.list, dueRung.current, liveNow());
    if (markRung.length) {
      for (const id of markRung) dueRung.current.add(id);
      saveKeys(DUE_RUNG_KEY, dueRung.current);
    }
    if (ring.length && prefs.orderAlerts) {
      if (prefs.sound) play("ring");
      const msg = dueRingMessage(ring, liveNow(), dil);
      toast.warning(msg.title, { description: msg.body, duration: 30_000, action: { label: m.gor, onClick: () => router.push(ORDERS_PATH) } });
      void notify(msg.title, msg.body, `planli-${ring[0].id}`, ORDERS_PATH, { silent: quietOs(prefs.sound) });
    }
    if (nextAt === null) return;
    const id = window.setTimeout(() => setDueTick((n) => n + 1), Math.min(Math.max(1000, nextAt - liveNow()), 2_147_000_000));
    return () => window.clearTimeout(id);
  }, [dil, m, data, dueTick, prefs.orderAlerts, prefs.sound, router]);

  const fire = useCallback(
    (a: PlannedAlarm) => {
      fired.current ??= loadKeys(FIRED_KEY);
      if (fired.current.has(a.key)) return;
      fired.current.add(a.key);
      saveKeys(FIRED_KEY, fired.current);
      const s = sessions.find((x) => x.id === a.sessionId);
      if (!s || !isLive(s) || s.endedAt) return;
      // Ad yalnız ekrandaki toast'ta; sistem bildirimi kilit ekranında ve bildirim merkezinde görünür, adı taşımaz
      // (KVKK, senkron P0; Web Push metni de adsız: src/lib/karaoke/session.ts › pushMessages)
      const name = sessionName(s, m);
      const range = timeRange(sessionStart(s), sessionEnd(s));
      const silent = quietOs(prefs.sound);
      if (a.kind === "start") {
        // Sayacı bu cihaz başlattı: bildirim sayacın üstünü kapatmasın (başlatma bildirimi zaten çıktı)
        if (STARTED_HERE.has(s.id)) return;
        // Geç kurulan (ya da geç tetiklenen) başlangıç: oturum bu arada bittiyse duyurulmaz (süre doldu evresi kendi alarmını çalar)
        if (liveNow() >= sessionEnd(s)) return;
        if (prefs.sound) play("start");
        const detail = `${s.guests ? m.karaoke.kisi(s.guests) : ""}${range}`;
        toast(m.karaoke.basladiAd(name), { description: detail, duration: 15_000 });
        void notify(m.karaoke.basladi, detail, `karaoke-start-${s.id}`, "/panel/karaoke", { silent });
      } else if (a.kind === "warn") {
        if (prefs.sound) play("warn");
        const end = m.karaoke.bitis(trClock(sessionEnd(s)).time);
        toast.warning(m.karaoke.kaldiAd(prefs.warnMinutes, name), { description: end, duration: 20_000 });
        void notify(m.karaoke.kaldi(prefs.warnMinutes), end, `karaoke-warn-${s.id}`, "/panel/karaoke", { silent });
      } else {
        // Süre doldu: şerit ve alarm döngüsü aşağıdaki evre hesabından; burada saat ilerletilir ve bildirim gider
        bursts.current.get(a.key)?.();
        bursts.current.delete(a.key);
        void notify(m.karaoke.doldu, m.karaoke.haberVerin, `karaoke-end-${s.id}`, "/panel/karaoke", { requireInteraction: true, silent });
      }
    },
    [sessions, prefs.sound, prefs.warnMinutes, m],
  );

  // Dakikada bir yeniden plan (REPLAN_MS): veri değişmese de ilerideki uyarı zamanında kurulur, kaçan zamanlayıcı yenilenir
  useEffect(() => {
    const id = window.setInterval(() => setPlanTick((n) => n + 1), REPLAN_MS);
    return () => window.clearInterval(id);
  }, []);

  // Karaoke uyarılarını ve saatli hatırlatmaları kur
  useEffect(() => {
    if (!data) return;
    fired.current ??= loadKeys(FIRED_KEY);
    const timers: number[] = [];
    const nowMs = liveNow();
    if (prefs.karaokeAlarms) {
      for (const a of alarmPlan(data.karaoke.sessions, nowMs, prefs.warnMinutes)) {
        if (fired.current.has(a.key)) continue;
        const delay = Math.max(0, a.at - liveNow());
        timers.push(window.setTimeout(() => fire(a), delay));
        // Arka planda zamanlayıcı gecikse de bitiş sesi ses saatinden tam zamanında
        if (a.kind === "end" && prefs.sound && delay > 1000) bursts.current.set(a.key, scheduleBurst(Date.now() + delay));
      }
    }
    if (prefs.reminderAlerts) {
      // Saatli hatırlatmalar (src/lib/user-reminders.ts › planReminderAlerts): vaktinde ya da birkaç dakika geç (sekme
      // arka plandaydı, bilgisayar uykudan uyandı) sesle; bu cihazda hiç açılmamış, yarım günden yeni kaçanlar sessiz
      // açılır pencereyle; daha eskisi yalnız köşedeki kartta (reminder-alerts.tsx). Yalnız kabuğun kullanıcısının
      // hatırlatıcıları (reminders)
      const plan = planReminderAlerts(reminders, fired.current, nowMs);
      for (const { r, key } of plan.late) {
        fired.current.add(key);
        showReminder(r);
      }
      if (plan.late.length) saveKeys(FIRED_KEY, fired.current);
      for (const { r, key, at } of plan.timers) {
        timers.push(
          window.setTimeout(
            () => {
              fired.current?.add(key);
              if (fired.current) saveKeys(FIRED_KEY, fired.current);
              // Hatırlatıcının kendi sesi (docs/HATIRLATICILAR.md): "surekli" "Yaptım" ya da "Sesi kes"e kadar çalar
              // (pencereyi kapatmak kesmez), "tek" bir zil, "yok" sessiz. Cihazın ses anahtarı kapalıysa hiçbiri çalmaz.
              const surekli = r.sound === "surekli";
              if (prefs.sound && r.sound !== "yok") {
                if (surekli) startAlarm(reminderAlarm(r.id));
                else play("reminder");
              }
              // Ekranın ortasında açılır pencere; kapatılınca yapılana kadar köşede kart (reminder-alerts.tsx)
              showReminder(r);
              void notify(m.hatirlatma.baslik(r.title), r.note ?? m.hatirlatma.saat(r.dueTime), `hatirlatici-${r.id}`, "/panel/hatirlaticilarim", {
                requireInteraction: true,
                silent: quietOs(prefs.sound),
              });
            },
            Math.max(0, at - liveNow()),
          ),
        );
      }
    }
    const map = bursts.current;
    return () => {
      for (const t of timers) window.clearTimeout(t);
      for (const cancel of map.values()) cancel();
      map.clear();
    };
  }, [m, data, reminders, prefs.karaokeAlarms, prefs.reminderAlerts, prefs.warnMinutes, prefs.sound, fire, planTick]);

  // Süresi dolan oturum varken alarm döngüsü (ses açıksa); sekme arkadaysa başlık yanıp söner. Alarmın sahibi "karaoke":
  // burada susturmak sürekli sesli hatırlatmanın alarmını kesmez (sounds.ts)
  useEffect(() => {
    if (!overtimeKey || !prefs.sound || audio !== "ready") {
      stopAlarm("karaoke");
      return;
    }
    startAlarm("karaoke");
    return () => stopAlarm("karaoke");
  }, [overtimeKey, prefs.sound, audio]);
  // Cihazın ses anahtarı kapanınca çalan sürekli hatırlatmalar da susar (her biri kendi alarmını keser)
  useEffect(() => {
    if (!prefs.sound) for (const id of ringingReminders(alarmOwnersNow())) stopAlarm(reminderAlarm(id));
  }, [prefs.sound]);
  useEffect(() => {
    if (!overtimeKey) return;
    const original = document.title;
    let on = false;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        document.title = original;
        return;
      }
      on = !on;
      document.title = on ? m.karaoke.sureDoldu : original;
    }, 1000);
    return () => {
      window.clearInterval(id);
      document.title = original;
    };
  }, [m, overtimeKey]);

  async function acknowledge(s: KaraokeSessionDTO) {
    const kart = `karaoke-bitir-${s.id}`;
    setBusy(s.id);
    patchLive((d) => ({ ...d, karaoke: { ...d.karaoke, sessions: d.karaoke.sessions.map((x) => (x.id === s.id ? { ...x, endedAt: new Date(liveNow()).toISOString() } : x)) } }));
    if (alarmRinging() && overtime.length <= 1) stopAlarm("karaoke");
    try {
      const res = await endKaraokeSession(s.id);
      if (!res.ok) toast.error(res.error);
      else toast.dismiss(kart);
    } catch (e) {
      // Bitirilemedi (bağlantı yok, panel güncellendi): iyimser bitiş geri alınır; alarm düğmeleri açık kalır
      patchLive((d) => ({ ...d, karaoke: { ...d.karaoke, sessions: d.karaoke.sessions.map((x) => (x.id === s.id ? { ...x, endedAt: s.endedAt } : x)) } }));
      toastUnreachable(e, kart);
    } finally {
      setBusy(null);
    }
    void refreshLive().then(() => refreshScreen());
  }

  async function extend(s: KaraokeSessionDTO, minutes: number, force = false) {
    setBusy(s.id);
    let res: Awaited<ReturnType<typeof extendKaraokeSession>>;
    try {
      res = await extendKaraokeSession(s.id, minutes, { force });
    } catch (e) {
      // Süre eklenerek uzar, her uzatma ayrı iştir: kart kimlik almaz, sonrakinin sonucu bunu ne kapatır ne de arkasında kalır
      toastUnreachable(e);
      return;
    } finally {
      setBusy(null);
    }
    if (res.ok && res.data.conflict) {
      // Sitedeki bir rezervasyonla ya da kapatılan saatle çakışıyor: uzatılmadı, personele sorulur
      setClash({ s, minutes, title: res.data.conflict.title, message: res.data.conflict.message });
      return;
    }
    if (res.ok) {
      patchLive((d) => ({
        ...d,
        karaoke: { ...d.karaoke, sessions: d.karaoke.sessions.map((x) => (x.id === s.id ? { ...x, extraMinutes: x.extraMinutes + minutes, endedAt: null } : x)) },
      }));
      toast.success(m.karaoke.uzatildi(sessionName(s, m), minutes), { description: m.karaoke.yeniBitis(trClock(sessionEnd(s) + minutes * 60_000).time) });
    } else toast.error(res.error);
    void refreshLive().then(() => refreshScreen());
  }

  const timedReminderToday = reminders.some((r) => {
    const at = dueInstant(r);
    return at !== null && at > now && at - now < 24 * 3_600_000;
  });
  const soundSlot = useSyncExternalStore(noopSubscribe, soundSlotOf, () => null);
  const needsSound =
    prefs.sound &&
    audio === "locked" &&
    ((prefs.karaokeAlarms && sessions.some((s) => isLive(s) && sessionEnd(s) > now)) || (prefs.reminderAlerts && (timedReminderToday || reminderRinging)) || overtime.length > 0);
  // Satır ilk dokunuşta (ses açılınca) kalkmaz, sayfa değişene kadar "açık" olarak kalır: içerik dokunuşun altında kaymaz
  const [soundShownOn, setSoundShownOn] = useState<string | null>(null);
  const sound = soundRow({ needsSound, audioReady: audio === "ready", pathname, shownOn: soundShownOn });
  if (sound.shownOn !== soundShownOn) setSoundShownOn(sound.shownOn);
  // Bu cihazda karaoke uyarıları kapalı: saat gelince ses, sayaç uyarısı ve "süre doldu" alarmı bu cihazda yok. Karaoke
  // ekranında her zaman, başka ekranda oturum sürerken ya da bir saat içinde başlayacakken söylenir; "Aç" ile açılınca
  // satır o sayfada "açık" olarak kalır (içerik dokunuşun altında kaymaz; soundRow'un kuralı)
  const karaokeNear = sessions.some((s) => isPlayable(s) && !s.endedAt && sessionEnd(s) > now && sessionStart(s) - now < LIVE_POLL.soonMs);
  const alarmsOff = !prefs.karaokeAlarms && (pathname === KARAOKE_PATH || karaokeNear);
  const [alarmsShownOn, setAlarmsShownOn] = useState<string | null>(null);
  const alarmsRow = soundRow({ needsSound: alarmsOff, audioReady: prefs.karaokeAlarms, pathname, shownOn: alarmsShownOn });
  // Sayfanın başındaki ses satırları ("Uyarı sesleri susturuldu", "Sesli uyarılar kapalı", karaoke uyarıları) yalnız
  // personelde: yönetici her sayfada sürekli uyarı görmesin (sahibin isteği, 25 Kasım 2026); ayarı Siparişler › Bu
  // cihazda uyarılar kartında durur, alarmlar ve pencereler yine çıkar
  // yönetici-kapsamı: kendi yalnız görünüm
  const pageRows = role !== "admin";
  if (alarmsRow.shownOn !== alarmsShownOn) setAlarmsShownOn(alarmsRow.shownOn);

  return (
    <>
      {overtime.length ? (
        <div role="alert" ref={reserveAlarmSpace} className="no-print fixed inset-x-0 top-0 z-[70] px-3 pt-[max(0.5rem,env(safe-area-inset-top))] lg:left-[17.5rem]">
          <div className="mx-auto max-w-3xl space-y-2">
            {overtime.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-card bg-bad px-4 py-3 text-on-solid shadow-[0_12px_40px_rgba(0,0,0,0.25)]">
                <BellRing size={20} className="shrink-0 motion-safe:animate-bounce" aria-hidden="true" />
                {/* Metnin tabanı var (basis-56): dar ekranda düğmeler metnin altına iner, metin sütunu daralıp satır satır kırılmaz */}
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold">{m.karaoke.dolduAd} {sessionName(s, m)}</p>
                  <p className="text-[13px] text-on-solid/85 tabular">
                    {s.guests ? m.karaoke.kisi(s.guests) : ""}
                    {m.karaoke.bitti(trClock(sessionEnd(s)).time, Math.max(0, Math.round((now - sessionEnd(s)) / 60_000)))}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={() => void extend(s, 15)}
                    className="inline-flex h-11 cursor-pointer items-center gap-1 rounded-full bg-on-solid/15 px-3 text-sm font-medium hover:bg-on-solid/25 disabled:opacity-60"
                  >
                    <Plus size={15} aria-hidden="true" /> {m.karaoke.onBes}
                  </button>
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={() => void acknowledge(s)}
                    className="inline-flex h-11 cursor-pointer items-center rounded-full bg-on-solid px-4 text-sm font-semibold text-bad hover:bg-on-solid/90 disabled:opacity-60"
                  >
                    {m.karaoke.haberVerdim}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <ConfirmDialog
        open={clash !== null}
        onClose={() => setClash(null)}
        onConfirm={() => {
          const c = clash;
          setClash(null);
          if (c) void extend(c.s, c.minutes, true);
        }}
        title={clash?.title ?? m.karaoke.sitedeVar}
        description={clash?.message}
        confirmLabel={m.karaoke.yineUzat}
        tone="primary"
      />
      {/* Saati gelen hatırlatma: ortada açılır pencere, yapılana kadar köşede kart (her ekranda; kabukta bir kez) */}
      <ReminderAlerts userId={userId} enabled={prefs.reminderAlerts} now={now} onChanged={() => refreshScreen()} />
      {/* Ses kilitliyken sayfanın başındaki yuvaya tek satır (yüzen hap içeriği örtüyordu; §4.6). Yuva yoksa hiçbir
          şey çizilmez. İlk dokunuşta ses açılır; satır kalkmaz, aynı yükseklikte "Sesli uyarılar açık"a döner (düğmenin
          görünmez eşi yeri tutar) ve sayfa değişince kalkar (soundRow) */}
      {/* "Yalnız bu bilgisayar" açık ama hoparlör seçilmemiş ya da bağlı değil: sesler genel hoparlöre gitmesin diye susar */}
      {pageRows && prefs.sound && !audible && soundSlot
        ? createPortal(
            <Notice
              tone="warn"
              size="sm"
              title={m.ses.susturuldu}
              text={isYeri === "kafe" ? m.ses.susturulduNeden : m.magaza.susturulduNeden}
              className="no-print mb-4"
              action={
                <Button size="xs" variant="secondary" onClick={() => router.push(`${ORDERS_PATH}#uyari-sesleri`)}>
                  {m.ses.hoparlorSec}
                </Button>
              }
            />,
            soundSlot,
          )
        : null}
      {pageRows && alarmsRow.row && soundSlot
        ? createPortal(
            alarmsRow.row === "locked" ? (
              <Notice
                tone="warn"
                risk="bar"
                size="sm"
                title={m.karaoke.kapali}
                text={m.karaoke.kapaliNot}
                className="no-print mb-4"
                action={
                  <Button size="xs" variant="secondary" onClick={() => updatePrefs(role, { karaokeAlarms: true })} aria-label={m.karaoke.buCihazdaAc}>
                    {m.karaoke.ac}
                  </Button>
                }
              />
            ) : (
              <Notice
                tone="good"
                size="sm"
                title={m.karaoke.acik}
                className="no-print mb-4"
                action={
                  <span aria-hidden="true" className="invisible">
                    <Button size="xs" variant="secondary" tabIndex={-1}>
                      {m.karaoke.ac}
                    </Button>
                  </span>
                }
              />
            ),
            soundSlot,
          )
        : null}
      {pageRows && sound.row && soundSlot
        ? createPortal(
            sound.row === "locked" ? (
              <Notice
                tone="neutral"
                size="sm"
                title={m.ses.kapali}
                className="no-print mb-4"
                action={
                  <Button size="xs" variant="secondary" onClick={() => void unlockAudio()}>
                    {m.ses.sesiAc}
                  </Button>
                }
              />
            ) : (
              <Notice
                tone="good"
                size="sm"
                title={m.ses.acik}
                className="no-print mb-4"
                action={
                  <span aria-hidden="true" className="invisible">
                    <Button size="xs" variant="secondary" tabIndex={-1}>
                      {m.ses.sesiAc}
                    </Button>
                  </span>
                }
              />
            ),
            soundSlot,
          )
        : null}
    </>
  );
}
