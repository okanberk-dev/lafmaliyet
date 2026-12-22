"use client";

import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import type { Role } from "@/lib/constants";
import Link, { useLinkStatus } from "next/link";
import { useEffect, type Ref } from "react";

import { Icon } from "@/components/akmanos/icons/icon";
import { SPRING_SWAP } from "@/components/akmanos/lib/motion-ease";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import type { BranchFeature } from "@/lib/branch-features";
import type { SubeTipi } from "@/lib/sube-tipi";
import { canOpenFor, type KapsamKisisi } from "@/lib/yonetici-kapsami";
import { cn } from "@/lib/utils";

import { setAssistantOpen, toggleAssistant, useAssistantOpen } from "./assistant/assistant-open";
import { badgeText, bottomNavActive, bottomNavFor, navAdi } from "./nav";
import { useOpenOrdersCount } from "./orders-badge";

/** Ekran klavyesi açıyor sayılan alanlar (onay kutusu, düğme, kaydırıcı değil) */
const TEXT_FIELD =
  "textarea, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file]):not([type=color]):not([type=image]):not([type=hidden])";

function opensKeyboard(el: Element | null) {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  return el.matches(TEXT_FIELD) && !el.matches(":disabled, [readonly]");
}

/**
 * Dokunmatik ekranda bir yazı alanı odaktayken `<html data-keyboard="open">`: alt menü gizlenir ve
 * --mobile-nav-h 0 olur (globals.css), yüzen çubuklar klavyenin hemen üstüne iner. Görünür alanın yüksekliği
 * `--vvh`, üstünün düzene uzaklığı `--vv-top`, ekran klavyesinin düzenin altından örttüğü pay `--keyboard-inset` olarak
 * yazılır: iOS'ta klavye düzeni küçültmez, alttan açılan pencereler (ui/dialog) bu payla klavyenin üstüne çıkar, tam
 * ekran sayfalar (panel asistanı) görünür alana oturur; Android'de düzen küçülür, pay 0.
 *
 * Android'de klavye geri tuşuyla kapanınca odak alanda kalır: görünür alan klavyeyle küçülüp sonra eski boyuna
 * döndüyse klavye kapanmış sayılır (menü geri gelir); alana yeniden dokununca alan yine küçülür ve menü gizlenir.
 */
function useViewportState() {
  useEffect(() => {
    const root = document.documentElement;
    const coarse = window.matchMedia("(pointer: coarse)");
    const vv = window.visualViewport;
    let raf = 0;
    // Klavye kapalıyken görünür alanın yüksekliği (en büyüğü); ekran döndürülünce yeniden ölçülür
    let base = vv?.height ?? window.innerHeight;
    let width = window.innerWidth;
    // Odaktaki alan için klavyenin görünür alanı küçülttüğü görüldü mü / sonra eski boyuna döndü mü
    let shrunk = false;
    let closedByViewport = false;

    const keyboardShown = () => Boolean(vv && vv.scale < 1.01 && vv.height < base * 0.85);

    const measure = () => {
      if (!vv) return;
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        base = vv.height;
      }
      // Yakınlaştırılmışken (iki parmak) ölçüler klavyeyi göstermez
      if (vv.scale > 1.01) return;
      base = Math.max(base, vv.height);
      root.style.setProperty("--vvh", `${Math.round(vv.height)}px`);
      // iOS klavye açılınca görünür alanı yukarı kaydırabilir: tam ekran sayfalar (panel asistanı) bu kadar aşağıdan başlar
      root.style.setProperty("--vv-top", `${Math.max(0, Math.round(vv.offsetTop))}px`);
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      root.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
    };

    const sync = () => {
      cancelAnimationFrame(raf);
      // Odak bir alandan ötekine geçerken (focusout → focusin) menü bir an görünüp kaybolmasın
      raf = requestAnimationFrame(() => {
        const focused = coarse.matches && opensKeyboard(document.activeElement);
        let open = false;
        if (!focused) {
          shrunk = false;
          closedByViewport = false;
        } else if (keyboardShown()) {
          shrunk = true;
          closedByViewport = false;
          open = true;
        } else if (shrunk) {
          // Klavye açılmıştı, alan odakta kaldığı hâlde görünür alan eski boyuna döndü: klavye kapandı
          closedByViewport = true;
        } else {
          // Klavye henüz açılıyor (ya da ölçülemiyor): odak varken açık say
          open = !closedByViewport;
        }
        if (open) root.dataset.keyboard = "open";
        else delete root.dataset.keyboard;
      });
    };
    const onFocusIn = () => {
      shrunk = false;
      closedByViewport = false;
      sync();
    };
    const onResize = () => {
      measure();
      sync();
    };

    measure();
    sync();
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", sync);
    vv?.addEventListener("resize", onResize);
    vv?.addEventListener("scroll", measure);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", sync);
      vv?.removeEventListener("resize", onResize);
      vv?.removeEventListener("scroll", measure);
      delete root.dataset.keyboard;
      root.style.removeProperty("--vvh");
      root.style.removeProperty("--vv-top");
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);
}

/**
 * Dokunulan öğenin bekleme işareti (useLinkStatus): ekran önceden yüklenmemişse ikonun arkasında hap belirip yanıp
 * söner, ekran gelince etkin hap oraya kayar. Hızlı geçişte hiç görünmez (globals.css, .nav-pending-pill).
 */
function PendingPill() {
  const { pending } = useLinkStatus();
  return <span aria-hidden="true" data-pending={pending || undefined} className="nav-pending-pill absolute inset-0 rounded-full bg-sunken" />;
}

/**
 * Telefon ve tabletin alt menüsü (lg altında): 64px + güvenli alan, beyaz kart zemini, her öğe hücrenin tamamı kadar
 * dokunma alanı. Etkin öğenin ikonunun arkasında kitin koyu hapı (kenar çubuğunun etkin satırı gibi), ikon AsilPOS'taki
 * gibi turuncu (koyu temada hap açık, ikon koyu); hap
 * öğeden öğeye yaylı kayar. Etkin öğeye yeniden dokunmak (aynı ekranda) sayfanın başına kaydırır, adresi ve süzgeçleri
 * bozmaz. Yönetici için son öğe "Tümü": çekmeceyi açar. "Ödemeler" öğesinde gecikmiş ödeme sayısı kırmızı rozetle görünür.
 *
 * Panel asistanı (`assistant`: yönetici ya da müdür ve asistan açık; docs/ASISTAN.md): ortadaki "Asistan" sekmesi asistanı açıp
 * kapatır (nav.ts › bottomNavFor). Asistan açıkken alt menü görünür kalır, sekme etkin görünür; asistanın tam ekran
 * sayfası alt menünün üstünde biter. Başka bir öğeye dokununca asistan kapanır (bağlantı o ekrana gider, "Tümü"
 * çekmeceyi açar).
 */
export function BottomNav({
  role,
  pathname,
  overdue = 0,
  menuOpen = false,
  onMenu,
  menuButtonRef,
  assistant = false,
  features,
  tip,
  para,
  kapsam = null,
}: {
  role: Role;
  pathname: string;
  overdue?: number;
  menuOpen?: boolean;
  onMenu?: () => void;
  menuButtonRef?: Ref<HTMLButtonElement>;
  /** Asistan sekmesi (yalnız yönetici ve asistan açıkken; panel düzeni sunucuda belirler) */
  assistant?: boolean;
  /** Seçili kapsamda açık şube özellikleri: kapalı özelliğin öğesi yedeğiyle değişir (nav.ts › withSpares) */
  features?: readonly BranchFeature[];
  /** Tek şube seçiliyken o şubenin tipi (KP-10): tipinde kapalı ekranın öğesi de yedeğiyle değişir */
  tip?: SubeTipi | null;
  /** Tek şube seçiliyken o şubenin para birimi (P3): para biriminde kapalı ekranın öğesi de yedeğiyle değişir */
  para?: string | null;
  /** Şubelerle sınırlı yönetici: yalnız ona açık ekranların öğeleri (`canOpenFor`); kapsamsızda null */
  kapsam?: KapsamKisisi | null;
}) {
  const m = useMetin(kabukMetin);
  const reduce = useReducedMotion();
  useViewportState();
  const dil = useDil();
  const items = bottomNavFor(role, { assistant, features, tip, para }).filter((i) => !kapsam || !i.href || canOpenFor(kapsam, i.href));
  const assistantOpen = useAssistantOpen();
  const active = bottomNavActive(items, pathname, menuOpen, assistant && assistantOpen);
  const badge = badgeText(overdue);
  // Siparişler öğesinin sayısı: açık uygulama siparişi ve masa çağrısı (kabuğun canlı verisinden; ek istek yok)
  const openOrders = useOpenOrdersCount();
  const ordersBadge = badgeText(openOrders);

  return (
    <nav
      data-mobile-nav
      aria-label={m.altMenu}
      className="mobile-nav no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-md lg:hidden"
    >
      <LayoutGroup id="mobile-nav">
        <ul className="mx-auto grid h-16 max-w-xl" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map((item) => {
            const on = active === item.id;
            const showBadge = item.badge === "overdue" && badge;
            const showOrders = item.badge === "orders" && ordersBadge;
            const body = (
              <>
                <span className="relative flex h-8 w-14 items-center justify-center">
                  {item.href ? <PendingPill /> : null}
                  {on ? (
                    // Tıklama almaz: hap bir hücreden ötekine kayarken üstünden geçtiği öğeye dokunuş yutulmaz
                    <motion.span
                      layoutId="mobile-nav-pill"
                      aria-hidden="true"
                      transition={reduce ? { duration: 0 } : SPRING_SWAP}
                      className="pointer-events-none absolute inset-0 rounded-full bg-ink"
                    />
                  ) : null}
                  {/* Etkin sekme koyu hap, ikonu beyaz; koyu temada açık hap, ikonu koyu (docs/KOYU-TEMA.md) */}
                  {/* Asistan sekmesi: parıltı simgesi marka renginde (masaüstündeki düğmeyle aynı), açıkken hapın üstünde beyaz */}
                  <span className={cn("relative z-10", on ? "text-accent dark:text-on-solid" : item.action === "assistant" && "text-accent")}>
                    <Icon icon={item.icon} size="lg" />
                  </span>
                  {showBadge ? (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1 right-1.5 z-20 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-bad px-1 text-[10px] leading-none font-semibold text-on-solid tabular ring-2 ring-card"
                    >
                      {badge}
                    </span>
                  ) : null}
                  {showOrders ? (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1 right-1.5 z-20 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warn px-1 text-[10px] leading-none font-semibold text-on-solid tabular ring-2 ring-card"
                    >
                      {ordersBadge}
                    </span>
                  ) : null}
                </span>
                <span className={cn("max-w-full truncate px-0.5 text-[11px] leading-4", on ? "font-semibold text-ink" : "font-medium")}>{navAdi(item.label, dil)}</span>
              </>
            );
            const cls = cn(
              "flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 outline-none transition-colors select-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-inset",
              on ? "text-ink" : "text-ink-mute active:text-ink",
            );
            const ad = navAdi(item.label, dil);
            const label = showBadge ? m.gecikmisOdeme(ad, overdue) : showOrders ? m.acikSiparis(ad, openOrders) : ad;
            return (
              <li key={item.id} className="min-w-0">
                {item.action === "assistant" ? (
                  <button type="button" onClick={toggleAssistant} aria-label={m.asistan} aria-haspopup="dialog" aria-expanded={assistantOpen} data-assistant-tab className={cls}>
                    {body}
                  </button>
                ) : item.href ? (
                  <Link
                    href={item.href}
                    onClick={(e) => {
                      setAssistantOpen(false);
                      // Etkin öğeye yeniden dokunuş, aynı ekranda: başa kayar (adres, ?ay= ve süzgeçler yerinde kalır)
                      if (on && pathname === item.href && !menuOpen && !assistantOpen) {
                        e.preventDefault();
                        window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
                      }
                    }}
                    aria-current={on && !menuOpen && !assistantOpen ? "page" : undefined}
                    aria-label={label}
                    className={cls}
                  >
                    {body}
                  </Link>
                ) : (
                  <button
                    ref={menuButtonRef}
                    type="button"
                    onClick={() => {
                      setAssistantOpen(false);
                      onMenu?.();
                    }}
                    aria-label={label}
                    aria-haspopup="dialog"
                    aria-expanded={menuOpen}
                    className={cls}
                  >
                    {body}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </LayoutGroup>
    </nav>
  );
}

/** Kabuk yüklenirken alt menünün yeri (aynı yükseklik, boş) */
export function BottomNavSkeleton() {
  return <div aria-hidden="true" className="fixed inset-x-0 bottom-0 z-30 h-[calc(4rem+env(safe-area-inset-bottom))] border-t border-line bg-card lg:hidden" />;
}
