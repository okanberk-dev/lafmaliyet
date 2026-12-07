/**
 * Panelin "uygulama" hâli (ana ekrana eklenmiş, kendi penceresinde açık) ve yükleme isteği.
 *
 * - `isStandalone`: ana ekrandan açıldı mı (Android/masaüstü `display-mode: standalone`, iOS `navigator.standalone`).
 * - Yükleme isteği: Chrome ve Edge panel yüklenebilir olunca `beforeinstallprompt` verir; olay sayfa açılır açılmaz
 *   gelir, Hesap'taki "Telefona uygulama olarak ekle" kartı ise sonradan açılabilir. Bu yüzden olay kabukta
 *   (`AppMode`, panel düzeni) yakalanıp burada saklanır; kart `useInstall` ile okur ve `promptInstall` ile açar.
 * - Platform: iPhone / iPad Safari'de yükleme isteği yok, Paylaş › Ana Ekrana Ekle adımları gösterilir.
 */

export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallPlatform = "ios" | "other";

export interface InstallState {
  /** Ana ekrandan açık (uygulama penceresi) */
  standalone: boolean;
  /** Tarayıcının yükleme penceresi açılabilir (Chrome, Edge) */
  canPrompt: boolean;
  /** Bu oturumda yüklendi (`appinstalled`) */
  installed: boolean;
  platform: InstallPlatform;
}

const SERVER: InstallState = { standalone: false, canPrompt: false, installed: false, platform: "other" };

let deferred: InstallPromptEvent | null = null;
let installed = false;
let snapshot: InstallState = SERVER;
const listeners = new Set<() => void>();

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const ios = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return ios || window.matchMedia("(display-mode: standalone)").matches;
}

function platform(): InstallPlatform {
  const ua = navigator.userAgent;
  // iPadOS 13+ kendini Mac diye tanıtır: dokunmatik Mac yok, dokunma noktası varsa iPad
  const ipad = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  return /iPhone|iPad|iPod/.test(ua) || ipad ? "ios" : "other";
}

function refresh() {
  const next: InstallState = { standalone: isStandalone(), canPrompt: deferred !== null, installed, platform: platform() };
  if (next.standalone !== snapshot.standalone || next.canPrompt !== snapshot.canPrompt || next.installed !== snapshot.installed || next.platform !== snapshot.platform) {
    snapshot = next;
    for (const l of listeners) l();
  }
}

let attached = false;

/** Kabuk bir kez çağırır: yükleme isteğini ve uygulama penceresine geçişi dinler */
export function watchInstall(): () => void {
  if (typeof window === "undefined" || attached) return () => {};
  attached = true;
  const onPrompt = (e: Event) => {
    // Tarayıcının kendi küçük çubuğu yerine panelin kartı açar
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    refresh();
  };
  const onInstalled = () => {
    installed = true;
    deferred = null;
    refresh();
  };
  const mq = window.matchMedia("(display-mode: standalone)");
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  mq.addEventListener("change", refresh);
  refresh();
  return () => {
    attached = false;
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
    mq.removeEventListener("change", refresh);
  };
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  refresh();
  return () => listeners.delete(listener);
}

export const installSnapshot = (): InstallState => snapshot;
export const installServerSnapshot = (): InstallState => SERVER;

/** Tarayıcının yükleme penceresini açar; kabul edilirse true */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  // Olay yalnız bir kez kullanılabilir
  deferred = null;
  refresh();
  await e.prompt();
  const choice = await e.userChoice;
  return choice.outcome === "accepted";
}
