"use client";

import { Info, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useKitMetni } from "@/components/ui/kit-dili";
import { cn } from "@/lib/utils";

/**
 * Bilgi notu: üzerine gelince ya da klavyeyle odaklanınca açıklama; dokunmatikte
 * dokununca açılır, başka yere dokununca, kaydırınca ya da Esc ile kapanır. Balon gövdeye (portal) çizilir;
 * tabloların kaydırma kabı onu kesmez. Üstte yer yoksa alta açılır, ekran kenarından taşmaz. Açık bir modal
 * pencerenin (Dialog, telefonda alttan açılan sayfa) içindeyse balon o pencereye çizilir: üst katmandaki pencerenin
 * arkasında kalmaz. `tone="warn"`: simge turuncu uyarı üçgeni, ekran okuyucuya "Dikkat" (ör. Gelir-gider hücresinin uyarısı).
 */
export function InfoTip({
  text,
  className,
  tone,
  label,
  wide,
}: {
  text: ReactNode;
  className?: string;
  tone?: "warn";
  /** Ekran okuyucunun duyduğu ad (varsayılan "Açıklama", uyarıda "Dikkat") */
  label?: string;
  /**
   * Uzun açıklama: balon 20rem (varsayılan 16rem). Yüksekliği ölçülür: üstte sığmazsa alta açılır, ikisine de sığmazsa
   * ekrana sığacak biçimde kaydırılarak yerleşir (başı ya da sonu ekranın dışında kalmaz); dar ekranda kenarlardan taşmaz
   */
  wide?: boolean;
}) {
  const m = useKitMetni();
  const ref = useRef<HTMLSpanElement>(null);
  const pointer = useRef<string>("");
  const id = useId();
  const reduce = useReducedMotion();
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean; host: HTMLElement; anchorTop: number; anchorBottom: number } | null>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  /** Uzun (wide) balonun ölçülmüş üst kenarı; ölçülene dek balon gizli */
  const [placedTop, setPlacedTop] = useState<number | null>(null);

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    // Uzun (wide) açıklama yaklaşık 380px yüksek olabilir: üstte o kadar yer yoksa alta açılır
    const below = r.top < (wide ? 380 : 120);
    // Balon en fazla 16rem; dar ekranda kenarlardan 12px içeride kalsın
    const half = Math.min(wide ? 160 : 128, window.innerWidth * 0.4) + 12;
    const host = ref.current?.closest<HTMLElement>("dialog[open]") ?? document.body;
    setPlacedTop(null);
    setPos({ x: Math.min(Math.max(r.left + r.width / 2, half), window.innerWidth - half), y: below ? r.bottom + 8 : r.top - 8, below, host, anchorTop: r.top, anchorBottom: r.bottom });
  };
  const hide = () => setPos(null);

  // Uzun balon: gerçek yüksekliği ölçülür. Üste sığıyorsa üste, değilse alta; ikisine de sığmazsa ekranın içinde kalacak en yakın yere
  // (simgenin üstünü örtebilir: balon dokunuşa kapalı, dışarı dokunmak ya da kaydırmak kapatır)
  useLayoutEffect(() => {
    if (!wide || !pos) return;
    const h = bubble.current?.offsetHeight ?? 0;
    const edge = 8;
    const vh = window.innerHeight;
    if (pos.anchorTop - 8 - h >= edge) setPlacedTop(pos.anchorTop - 8 - h);
    else if (pos.anchorBottom + 8 + h <= vh - edge) setPlacedTop(pos.anchorBottom + 8);
    else setPlacedTop(Math.max(edge, Math.min(pos.anchorBottom + 8, vh - h - edge)));
  }, [wide, pos]);

  // Açıkken kaydırma ve Esc balonu kapatır (sabit konumlu balon yerinde asılı kalmasın)
  const open = pos !== null;
  useEffect(() => {
    if (!open) return;
    const close = () => setPos(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span className={cn("inline-flex align-middle", className)}>
      <span
        ref={ref}
        tabIndex={0}
        role="button"
        aria-label={label ?? (tone === "warn" ? m.dikkat : m.aciklama)}
        aria-expanded={open}
        aria-describedby={pos ? id : undefined}
        onPointerEnter={(e) => e.pointerType === "mouse" && show()}
        onPointerLeave={(e) => e.pointerType === "mouse" && hide()}
        onFocus={(e) => {
          // Klavyeyle gelince açılır; dokunma ve tıklama odağı açıp kapamayı onClick'e bırakır
          if (e.currentTarget.matches(":focus-visible")) show();
        }}
        onBlur={hide}
        onPointerDown={(e) => {
          pointer.current = e.pointerType;
        }}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          // Farede balon zaten üzerine gelince açık; tıklama onu kapatmasın. Dokunmada aç/kapa.
          if (pointer.current === "mouse") show();
          else if (pos) hide();
          else show();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (pos) hide();
            else show();
          }
        }}
        // Görünen ikon 14px; dokunma alanı görünmez bir kenarla farede 30px'e, dokunmatikte 44px'e çıkar
        className={cn(
          "relative cursor-help rounded-full outline-none after:absolute after:-inset-2 after:content-[''] focus-visible:ring-2 focus-visible:ring-accent/50 pointer-coarse:after:-inset-[15px]",
          tone === "warn" ? "text-warn" : "text-ink-quiet hover:text-ink-mute focus-visible:text-ink-mute",
        )}
      >
        {tone === "warn" ? <TriangleAlert size={14} /> : <Info size={14} />}
      </span>
      {pos
        ? createPortal(
            <AnimatePresence>
              {pos ? (
                <motion.span
                  id={id}
                  ref={bubble}
                  role="tooltip"
                  initial={reduce ? false : { opacity: 0, y: pos.below ? -4 : 4, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? undefined : { opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  style={wide ? { left: pos.x, top: placedTop ?? pos.y, visibility: placedTop === null ? "hidden" : "visible", maxHeight: "calc(100dvh - 16px)" } : { left: pos.x, top: pos.y }}
                  className={cn(
                    "pointer-events-none fixed z-[200] max-w-[80vw] -translate-x-1/2 rounded-xl bg-ink px-3 py-2 text-left text-xs leading-relaxed font-normal tracking-normal whitespace-normal text-on-solid normal-case shadow-[0_12px_40px_rgba(0,0,0,0.18)]",
                    wide ? "w-80" : "w-64",
                    wide ? "overflow-hidden" : pos.below ? "" : "-translate-y-full",
                  )}
                >
                  {text}
                </motion.span>
              ) : null}
            </AnimatePresence>,
            pos.host,
          )
        : null}
    </span>
  );
}
