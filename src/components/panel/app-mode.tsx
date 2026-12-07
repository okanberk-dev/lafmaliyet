"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore, useTransition } from "react";

import { installServerSnapshot, installSnapshot, subscribeInstall, watchInstall } from "@/lib/app-mode";
import { cn } from "@/lib/utils";

/** Bu kadar çekince bırakmak yeniler (piksel, sönümlü çekiş) */
const THRESHOLD = 64;
/** Göstergenin en çok indiği yer */
const MAX = 96;

/** Dokunulan yer kendi içinde kayan bir alanda mı (ve o alan başında değil mi): o zaman çekiş onundur */
function scrolledAncestor(el: Element | null): boolean {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollTop > 0) return true;
  }
  return false;
}

/**
 * Panelin uygulama kabuğu (panel düzeni, iki rol): yükleme isteğini yakalar (`watchInstall`, Hesap'taki kart okur) ve
 * ana ekrandan açılınca **aşağı çekip yenileme** verir. Uygulama penceresinde tarayıcının yenile düğmesi ve çekip
 * yenilemesi yok; sayfanın başındayken aşağı çekip bırakmak sunucudan taze veriyi alır (`router.refresh`, sayfa
 * yeniden yüklenmez, yazılanlar kaybolmaz). Pencere, çekmece ya da kendi içinde kayan alan açıkken çalışmaz.
 * Gösterge yalnız simge (yeni metin yok); tarayıcıda (uygulama dışında) hiçbir şey çizmez.
 */
export function AppMode() {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const state = useSyncExternalStore(subscribeInstall, installSnapshot, installServerSnapshot);
  const dot = useRef<HTMLDivElement>(null);
  const active = state.standalone;

  useEffect(() => watchInstall(), []);

  useEffect(() => {
    if (!active) return;
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    let startY = 0;
    let startX = 0;
    let pull = 0;
    let tracking = false;
    let buzzed = false;

    const paint = (p: number, settle: boolean) => {
      const el = dot.current;
      if (!el) return;
      el.style.transition = settle ? "transform 220ms cubic-bezier(.2,.8,.2,1), opacity 220ms" : "none";
      el.style.transform = `translate3d(-50%, ${p - 48}px, 0)`;
      el.style.opacity = p > 4 ? String(Math.min(1, p / THRESHOLD)) : "0";
      el.style.setProperty("--pull-turn", `${Math.round((p / THRESHOLD) * 270)}deg`);
      el.dataset.ready = p >= THRESHOLD ? "1" : "0";
    };

    const onStart = (e: TouchEvent) => {
      tracking = false;
      if (e.touches.length !== 1 || window.scrollY > 0) return;
      const target = e.target as Element | null;
      // Açık pencere / çekmece / palet: çekiş onların
      if (document.querySelector("dialog[open], [role='dialog'], [data-no-pull]")) return;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [data-no-pull]") || scrolledAncestor(target)) return;
      startY = e.touches[0]!.clientY;
      startX = e.touches[0]!.clientX;
      pull = 0;
      buzzed = false;
      tracking = true;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dy = e.touches[0]!.clientY - startY;
      const dx = Math.abs(e.touches[0]!.clientX - startX);
      // Yana kaydırma (sekmeler, kartlar) ya da yukarı: bırak
      if (dy <= 0 || dx > dy || window.scrollY > 0) {
        if (pull) paint(0, true);
        pull = 0;
        if (dx > 12 || dy < -4) tracking = false;
        return;
      }
      pull = Math.min(MAX, dy * 0.5);
      if (pull >= THRESHOLD && !buzzed) {
        buzzed = true;
        navigator.vibrate?.(8);
      }
      paint(pull, false);
    };
    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (pull >= THRESHOLD) {
        paint(56, true);
        startRefresh(() => router.refresh());
      } else {
        paint(0, true);
      }
      pull = 0;
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [active, router]);

  // Yenileme bitince gösterge yukarı çekilir
  useEffect(() => {
    if (refreshing) return;
    const el = dot.current;
    if (!el || el.style.opacity === "" || el.style.opacity === "0") return;
    el.style.transition = "transform 220ms cubic-bezier(.2,.8,.2,1), opacity 220ms";
    el.style.transform = "translate3d(-50%, -48px, 0)";
    el.style.opacity = "0";
  }, [refreshing]);

  if (!active) return null;
  return (
    <div
      ref={dot}
      aria-hidden="true"
      data-ready="0"
      style={{ transform: "translate3d(-50%, -48px, 0)", opacity: 0 }}
      className="group/pull pointer-events-none fixed top-[calc(var(--mobile-top-h)+env(safe-area-inset-top)+0.75rem)] left-1/2 z-40 grid size-10 place-items-center rounded-full bg-surface text-ink shadow-lift ring-1 ring-line lg:top-[calc(env(safe-area-inset-top)+1rem)]"
    >
      <RefreshCw
        size={18}
        strokeWidth={2.25}
        className={cn("rotate-(--pull-turn) transition-colors group-data-[ready=1]/pull:text-accent", refreshing && "motion-safe:animate-spin text-accent")}
      />
    </div>
  );
}
