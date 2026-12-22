"use client";

import { ChevronRight } from "lucide-react";
import { LayoutGroup, motion, useReducedMotion, type Transition } from "motion/react";
import Link, { useLinkStatus } from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode, type RefObject } from "react";

import { Icon } from "@/components/akmanos/icons/icon";
import { SPRING_SWAP } from "@/components/akmanos/lib/motion-ease";
import { useDil } from "@/components/dil/dil-saglayici";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import { cn } from "@/lib/utils";

import { activeChildOf, activeGroupOf, keepGroupOpen, navDilde, navLit, pathMatches, revealDelta, type NavNode } from "./nav";
import { OrdersNavBadge } from "./orders-badge";

/**
 * AkmanOS "Sidebar" bloğundaki SidebarNav (src/components/akmanos/sidebar/sidebar-nav.tsx), Next.js bağlantıları
 * ve adres çubuğuna göre etkin durumla. Beyaz liste kabı, ikon karolu üst öğeler, yaylı açılan alt listeler ve
 * fareyi izleyen tek vurgu (layoutId) aynen korunur.
 *
 * Tek tıklamada açılsın diye: vurgu tıklama almaz (pointer-events-none) ve yalnız fareyle ya da klavye odağıyla
 * taşınır. Eskiden fareyle tıklamanın odak değişimi (önceki bağlantının blur'u) vurguyu basma ile bırakma arasında
 * silip yeniden kuruyordu; basılan öğe DOM'dan kalkınca Chrome/Edge click'i hiç göndermiyor, ilk tıklama boşa
 * gidiyordu. Dokunmatikte "üstüne gelme" yok: iOS ilk dokunuşu üzerine gelme sayıp tıklamayı yutmaz.
 */
const SUBLIST_TRANSITION: Transition = { type: "spring", duration: 0.55, bounce: 0.12 };
/** Adres değişince (ya da kutu görünür olunca) etkin satır bu süre boyunca izlenir: grubun yaylı açılışı ~0,55 sn */
const REVEAL_FOLLOW_MS = 1000;
const REVEAL_RELEASE = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Etkin sayfanın satırı kaydırma kutusunun dışında kalmasın (listenin sonundaki grubun satırı 900 px yüksek dizüstünde
 * kutunun altında kalabilir, telefonun çekmecesinde Nakit planı da). Adres değişince, çekmece açılınca ve kutu
 * görünür olunca (masaüstü genişliğine geçince) kutu yalnız gereken kadar kaydırılır. Grup açılırken kutunun kaydırma
 * payı içerik büyüdükçe artar: açılış sürerken her boyut değişiminde yeniden bakılır. Yalnız kutu kaydırılır
 * (scrollIntoView sayfayı da kaydırabilirdi); kullanıcı listeye dokunur, kaydırır ya da tuşa basarsa bırakılır.
 */
function useRevealActive(box: RefObject<HTMLDivElement | null>, pathname: string) {
  useEffect(() => {
    const el = box.current;
    const list = el?.firstElementChild;
    if (!el || !list) return;
    const shown = () => el.getClientRects().length > 0;
    let until = performance.now() + REVEAL_FOLLOW_MS;
    let wasShown = shown();
    const reveal = () => {
      const now = shown();
      if (now && !wasShown) until = performance.now() + REVEAL_FOLLOW_MS;
      wasShown = now;
      if (!now || performance.now() > until) return;
      const link = el.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!link) return;
      // Kullanıcının kapattığı grupta satır görünmez: grubun başlığı gösterilir
      const target = link.closest("[inert]")?.closest("li")?.querySelector("button") ?? link;
      const delta = revealDelta(el.getBoundingClientRect(), target.getBoundingClientRect());
      if (delta) el.scrollTop += delta;
    };
    const release = () => {
      until = 0;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(el);
    observer.observe(list);
    const opts = { passive: true, capture: true };
    for (const t of REVEAL_RELEASE) el.addEventListener(t, release, opts);
    return () => {
      observer.disconnect();
      for (const t of REVEAL_RELEASE) el.removeEventListener(t, release, opts);
    };
  }, [box, pathname]);
}

function SubList({ open, children }: { open: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  // İlk yükseklik animasyonsuz uygulanır: sayfa açıldığında etkin grup kapalıdan açılırken görünmesin
  const [settled, setSettled] = useState(false);
  const reduce = useReducedMotion();

  // Yükseklik ResizeObserver'la izlenir; her çizimde (fare her satıra geçtiğinde) yeniden kurulmaz
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => setHeight(node.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      initial={false}
      animate={{ height: open ? height : 0 }}
      transition={reduce || !settled ? { duration: 0 } : SUBLIST_TRANSITION}
      onAnimationComplete={() => {
        if (height > 0 && !settled) setSettled(true);
      }}
      className="overflow-hidden"
    >
      {/* Kapalı grubun bağlantıları sekmeyle ve ekran okuyucuyla da ulaşılmaz */}
      <div ref={ref} inert={!open} className="flex flex-col gap-0.5 py-0.5 pr-0 pl-8">
        {children}
      </div>
    </motion.div>
  );
}

/**
 * Tıklanan bağlantının bekleme halkası (useLinkStatus): ekran önceden yüklenmemişse (geliştirmede, ya da kapalı
 * gruptan hemen tıklanınca) sunucudan gelene dek döner; hızlı geçişte hiç görünmez (globals.css, .nav-pending).
 * Yeri hep ayrılı, belirince yazı kaymaz.
 */
function PendingMark({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return <span aria-hidden="true" data-pending={pending || undefined} className={cn("nav-pending shrink-0", className)} />;
}

/** Odak klavyeyle mi geldi: fareyle tıklamada false (vurgu tıklama sırasında taşınmasın); seçiciyi tanımayan tarayıcıda true */
function focusVisible(el: EventTarget) {
  try {
    return el instanceof Element && el.matches(":focus-visible");
  } catch {
    return true;
  }
}

export function SidebarNav({ items: agac, pathname, label }: { items: NavNode[]; pathname: string; label?: string }) {
  const dil = useDil();
  const m = kabukMetin(dil);
  const items = navDilde(agac, dil);
  const ad = label ?? m.sayfalar;
  const reduce = useReducedMotion();
  // Masaüstü kenar çubuğu ile mobil çekmece aynı anda takılı olabilir: vurgular birbirine uçmasın diye ayrı grup
  const groupId = useId();
  const activeParent = activeGroupOf(items, pathname);
  // Kullanıcının açıp kapattıkları; etkin sayfanın grubu her zaman açık
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Başka bölüme gidilince önceki grup kendiliğinden kapanmaz: alttaki satırlar tıklanan öğeyle birlikte yukarı kaymaz
  const [shownParent, setShownParent] = useState(activeParent);
  if (shownParent !== activeParent) {
    setShownParent(activeParent);
    setToggled((t) => keepGroupOpen(t, shownParent));
  }
  // Farenin üstünde durduğu öğe ve klavye odağı (ayrı tutulur: fareyle tıklamanın blur'u vurguyu oynatmaz)
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const isOpen = (id: string) => toggled[id] ?? id === activeParent;
  const scrollBox = useRef<HTMLDivElement>(null);
  useRevealActive(scrollBox, pathname);
  // Kitin menü öğesi (DESIGN.md §5.3): üzerine gelince gri hap (fareyi izleyen tek vurgu), etkin sayfa koyu hap ve
  // beyaz yazı. Etkin satırın kendi zemini olduğu için gri vurgu yalnız öteki satırlarda görünür.
  const lit = (key: string, active: boolean) => !active && navLit(key, false, hovered ?? focused);

  const highlight = (rounded: string) => (
    <motion.span
      layoutId="panel-nav-highlight"
      aria-hidden="true"
      transition={reduce ? { duration: 0 } : SPRING_SWAP}
      className={cn("pointer-events-none absolute inset-0 bg-sunken", rounded)}
    />
  );
  const point = (key: string) => ({
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType === "mouse") setHovered(key);
    },
    onFocus: (e: FocusEvent) => {
      if (focusVisible(e.target)) setFocused(key);
    },
    onBlur: () => setFocused((f) => (f === key ? null : f)),
  });
  const tile = (icon: NavNode["icon"], strong: boolean, onDark = false) => (
    <span
      className={cn(
        "relative z-10 flex size-7 shrink-0 items-center justify-center transition-colors",
        // Seçili ekranın ikonu AsilPOS'taki gibi marka turuncusu (mürekkep hapta 6,1); koyuda hap açık, ikon koyu
        onDark ? "text-accent dark:text-on-solid" : strong ? "text-ink" : "text-ink-mute",
      )}
    >
      <Icon icon={icon} size="sm" />
    </span>
  );

  return (
    <nav aria-label={ad} className="flex min-h-0 flex-1 flex-col gap-3">
      <p className="shrink-0 px-3 text-[0.65rem] font-medium tracking-wide text-ink-mute uppercase">{ad}</p>
      <div ref={scrollBox} className="sidebar-nav-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <LayoutGroup id={`panel-nav${groupId}`}>
          {/* Fare listeden çıkınca vurgu etkin sayfaya döner; satır aralarındaki 2px boşlukta zıplamaz */}
          <ul onPointerLeave={() => setHovered(null)} className="flex flex-col gap-0.5 pb-1">
            {items.map((item) => {
              const key = `p-${item.id}`;
              if (!item.children) {
                const active = pathMatches(pathname, item.href!);
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href!}
                      aria-current={active ? "page" : undefined}
                      {...point(key)}
                      className={cn(
                        "relative flex h-10 min-h-10 w-full items-center gap-2.5 rounded-full pr-3 pl-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/50 pointer-coarse:h-11",
                        active ? "bg-ink text-on-solid" : "text-ink",
                      )}
                    >
                      {lit(key, active) ? highlight("rounded-full") : null}
                      {tile(item.icon, active, active)}
                      <span className={cn("relative z-10 min-w-0 flex-1 truncate", active ? "font-semibold" : "font-medium")}>{item.label}</span>
                      {item.badge === "orders" ? <OrdersNavBadge className="relative z-10" /> : null}
                      <PendingMark className="relative z-10" />
                    </Link>
                  </li>
                );
              }
              const open = isOpen(item.id);
              const parentActive = activeParent === item.id;
              // Grupta tek alt öğe yanar: Fiyatlar'da Ürünler, Nakit planı'nda Ödemeler yanmaz (en uzun eşleşen adres)
              const activeChild = activeChildOf(item.children, pathname);
              return (
                <li key={item.id} className="flex flex-col">
                  <div
                    className={cn("relative flex h-10 min-h-10 w-full items-stretch rounded-full transition-colors pointer-coarse:h-11", parentActive && !open && "bg-ink")}
                    {...point(key)}
                  >
                    {lit(key, parentActive && !open) ? highlight("rounded-full") : null}
                    {/* Düğme satırın tamamını kaplar (44px): üst ve alt kenara dokunmak da grubu açar */}
                    <button
                      type="button"
                      onClick={() => setToggled((t) => ({ ...t, [item.id]: !open }))}
                      aria-expanded={open}
                      className={cn(
                        "relative z-10 flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-full pr-2 pl-2.5 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                        parentActive && !open ? "text-on-solid" : "text-ink",
                      )}
                    >
                      {tile(item.icon, parentActive, parentActive && !open)}
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {/* Kapalı grupta alt satırın sayısı (yöneticide Kafe › Siparişler) başlıkta görünür */}
                      {!open && item.children.some((c) => c.badge === "orders") ? <OrdersNavBadge /> : null}
                      <motion.span
                        animate={{ rotate: open ? 90 : 0 }}
                        transition={reduce ? { duration: 0 } : SPRING_SWAP}
                        className={cn("flex size-7 shrink-0 items-center justify-center", parentActive && !open ? "text-on-solid/70" : "text-ink-mute")}
                      >
                        <ChevronRight className="size-4" strokeWidth={1.75} aria-hidden />
                      </motion.span>
                    </button>
                  </div>
                  <SubList open={open}>
                    {item.children.map((child) => {
                      const active = child.id === activeChild;
                      const ck = `c-${child.id}`;
                      return (
                        <Link
                          key={child.id}
                          href={child.href}
                          aria-current={active ? "page" : undefined}
                          tabIndex={open ? undefined : -1}
                          {...point(ck)}
                          className={cn(
                            "relative flex h-9 min-h-9 items-center rounded-full px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/50 pointer-coarse:h-11",
                            active ? "bg-ink font-medium text-on-solid" : "text-ink-mute hover:text-ink",
                          )}
                        >
                          {lit(ck, active) ? highlight("rounded-full") : null}
                          {/* Soldaki girintide, üst öğenin ikonu hizasında: beklerken halka (etkin alt sayfa koyu hap) */}
                          <PendingMark className="absolute top-1/2 -left-[15px] -translate-y-1/2" />
                          <span className="relative z-10 min-w-0 flex-1 truncate">{child.label}</span>
                          {child.badge === "orders" ? <OrdersNavBadge className="relative z-10" /> : null}
                        </Link>
                      );
                    })}
                  </SubList>
                </li>
              );
            })}
          </ul>
        </LayoutGroup>
      </div>
    </nav>
  );
}
