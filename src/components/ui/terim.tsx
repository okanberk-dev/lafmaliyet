"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useIstekDili } from "@/components/dil/dil-saglayici";
import { terimMetni, type TerimAdi } from "@/lib/terimler";
import { cn } from "@/lib/utils";

import { balonKonumu, terimAcikMi, type TerimOlay } from "./terim-core";

/**
 * Terim açıklaması (TERİM-1): ekrandaki teknik sözcük kesik alt çizgiyle yazılır; masaüstünde üzerine gelince,
 * telefonda dokununca, klavyeyle odaklanınca kısa açıklaması (src/lib/terimler.ts, tek kaynak) açılır. Esc, başka yere
 * dokunmak, kaydırmak ya da pencereyi boyutlandırmak kapatır. Balon gövdeye (portal) çizilir; tablonun kaydırma kabı onu
 * kesmez, açık bir modal pencerenin (dialog) içindeyse o pencereye çizilir. Üstte yer yoksa alta açılır, ekran
 * kenarından taşmaz (dar telefonda 12 px içeride kalır). Açık ve koyu temada aynı belirteçlerle okunur (bg-ink / text-on-solid).
 *
 * Erişilebilirlik: açıkken `aria-describedby` balona (`role="tooltip"`) bağlanır; klavyeyle odaklanınca balon kendiliğinden
 * açıldığı için ekran okuyucu açıklamayı okur, dokunmada aç/kapa düğmesi gibi çalışır (`aria-expanded`). Açıklama sayfaya
 * yalnız açıkken yazılır: kapalıyken sayfa metnini ve etiket adlarını kirletmez. Sözlükte olmayan kimlik açıklamasız düz
 * metin olarak çizilir (tip denetimi yazım hatasını zaten yakalar).
 *
 * Kullanım: `<Terim ad="geçiş dönemi">geçiş dönemi</Terim>`; çocuk verilmezse sözlükteki yazılış görünür.
 * Etiket, düğme ya da bağlantının içine konmaz (iç içe etkileşimli öğe olur).
 */
export function Terim({ ad, children, className }: { ad: TerimAdi; children?: ReactNode; className?: string }) {
  const tanim = terimMetni(ad, useIstekDili());
  const ref = useRef<HTMLSpanElement>(null);
  const pointer = useRef<string>("");
  const id = useId();
  const reduce = useReducedMotion();
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean; host: HTMLElement } | null>(null);
  const open = pos !== null;

  const show = () => {
    const el = ref.current;
    if (!el) return;
    // Satır sonunda bölünen terimde ilk parça: balon sözcüğün göründüğü yere açılır
    const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
    const host = el.closest<HTMLElement>("dialog[open]") ?? document.body;
    setPos({ ...balonKonumu(r, window.innerWidth), host });
  };
  const hide = () => setPos(null);
  // Her olay saf geçiş işlevinden (terim-core.ts) geçer; açık kalacaksa konum yenilenir, kapanacaksa balon kalkar
  const gec = (olay: TerimOlay) => (terimAcikMi(open, olay) ? show() : hide());

  // Açıkken Esc, kaydırma, yeniden boyutlandırma ve dışarı dokunma kapatır (sabit konumlu balon yerinde asılı kalmasın;
  // dokunmatikte span odak almayabilir, bu yüzden blur'a güvenilmez)
  useEffect(() => {
    if (!open) return;
    const kapat = (olay: TerimOlay) => {
      if (!terimAcikMi(true, olay)) setPos(null);
    };
    const onScroll = () => kapat({ tur: "kaydirma" });
    const onResize = () => kapat({ tur: "boyutlandirma" });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && kapat({ tur: "tus", tus: e.key });
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) kapat({ tur: "disari-dokunma" });
    };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", onResize);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onResize);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open]);

  if (!tanim) return <>{children ?? ad}</>;

  return (
    <>
      <span
        ref={ref}
        tabIndex={0}
        role="button"
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        data-terim={ad}
        onPointerEnter={(e) => gec({ tur: "giris", pointer: e.pointerType })}
        onPointerLeave={(e) => gec({ tur: "cikis", pointer: e.pointerType })}
        onFocus={(e) => gec({ tur: "odak", gorunurOdak: e.currentTarget.matches(":focus-visible") })}
        onBlur={() => gec({ tur: "odak-kaybi" })}
        onPointerDown={(e) => {
          pointer.current = e.pointerType;
        }}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          gec({ tur: "tikla", pointer: pointer.current });
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            gec({ tur: "tus", tus: e.key });
          }
        }}
        className={cn(
          // Kesik alt çizgi; dokunmatikte görünmez kenar dokunma alanını büyütür
          "relative cursor-help rounded-sm underline decoration-dashed decoration-ink-quiet decoration-1 underline-offset-[3px] outline-none hover:decoration-ink-mute focus-visible:ring-2 focus-visible:ring-accent/50 pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']",
          className,
        )}
      >
        {children ?? tanim.ad}
      </span>
      {pos
        ? createPortal(
            <AnimatePresence>
              {open ? (
                <motion.span
                  id={id}
                  role="tooltip"
                  data-terim-balon={ad}
                  initial={reduce ? false : { opacity: 0, y: pos.below ? -4 : 4, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? undefined : { opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  style={{ left: pos.x, top: pos.y }}
                  className={cn(
                    "pointer-events-none fixed z-[200] w-64 max-w-[80vw] -translate-x-1/2 rounded-xl bg-ink px-3 py-2 text-left text-xs leading-relaxed font-normal tracking-normal whitespace-normal text-on-solid normal-case shadow-[0_12px_40px_rgba(0,0,0,0.18)]",
                    pos.below ? "" : "-translate-y-full",
                  )}
                >
                  {tanim.aciklama}
                </motion.span>
              ) : null}
            </AnimatePresence>,
            pos.host,
          )
        : null}
    </>
  );
}
