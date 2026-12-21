"use client";

import { Delete } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { barkodMetinleri } from "@/lib/barkod/metin";
import { adetTusu, klavyeTusu, type KlavyeDizisi } from "@/lib/barkod/okutma-listesi";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/*
 * Kamera penceresinin tuş takımı (telefonla okutma; docs/BARKOD.md › Kamerayla okutma › Adet): etkin satırın adedine
 * dokununca açılır, pencerenin altını kaplar. 1-9, 0, Sil, Tamam ve Vazgeç; ilk rakam gösterilen adedin yerine geçer, 0
 * okutmayı geri alır, sınırı aşan rakam yazılmaz (okutma-listesi.ts › adetTusu). Açıkken okutma durur (pencere döngüyü
 * bekletir); Esc ve Android'in geri hareketi önce tuş takımını kapatır (pencerenin onCancel'ı). Masaüstünde rakamlar,
 * Backspace ve Enter de çalışır; okuyucu hızında gelen rakamlar (el terminalinin ya da Bluetooth okuyucunun okutması)
 * yazılmaz, tuş takımı dizinin başındaki hâline döner (okutma-listesi.ts › klavyeTusu). Yalnız pencerenin parçasında
 * yüklenir (kamera-okutma.tsx içe aktarır).
 */

export interface KameraTuslariProps {
  dil: SubeDili;
  /** Satırın ürünü (başlıkta) */
  ad: string;
  /** Satırın şimdiki adedi (açılınca gösterilir) */
  adet: number;
  /** Yazılabilecek en büyük adet */
  enCok: number;
  onTamam: (adet: number) => void;
  onVazgec: () => void;
}

const TUSLAR = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "sil", "0", "tamam"] as const;

const tusSinifi =
  "flex h-14 touch-manipulation cursor-pointer items-center justify-center rounded-2xl text-[22px] font-semibold tabular-nums focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40";

export function KameraTuslari({ dil, ad, adet, enCok, onTamam, onVazgec }: KameraTuslariProps) {
  const m = barkodMetinleri(dil);
  const baslikId = useId();
  const ilkTus = useRef<HTMLButtonElement>(null);
  const [deger, setDeger] = useState(String(adet));
  const [ilk, setIlk] = useState(true);
  const [cok, setCok] = useState(false);
  /** Klavyeden gelen tuşların dizisi ve dizi başlamadan önceki hâl (okuyucunun okutması yazılmasın) */
  const dizi = useRef<{ d: KlavyeDizisi | null; once: { deger: string; ilk: boolean; cok: boolean } }>({ d: null, once: { deger: String(adet), ilk: true, cok: false } });
  const yerel = dil === "en" ? "en-GB" : "tr-TR";

  // Açılınca odak ilk tuşa (kapanınca pencere odağı adedin düğmesine geri verir)
  useEffect(() => {
    ilkTus.current?.focus({ preventScroll: true });
  }, []);

  const bas = (tus: string) => {
    if (tus === "tamam") {
      if (deger !== "") onTamam(Number(deger));
      return;
    }
    const r = adetTusu(deger, tus, enCok, ilk);
    setDeger(r.deger);
    setCok(r.cok);
    setIlk(false);
  };

  const klavye = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    // Enter odaktaki tuşa basmasın: Tamam
    const tus = /^\d$/.test(e.key) ? e.key : e.key === "Backspace" ? "sil" : e.key === "Enter" ? "tamam" : null;
    if (tus === null) return;
    e.preventDefault();
    const r = klavyeTusu(dizi.current.d, tus, e.timeStamp);
    if (r.karar === "yeni") dizi.current.once = { deger, ilk, cok };
    dizi.current.d = r.dizi;
    if (r.karar === "geri") {
      // Okuyucunun okutması: ilk rakamları geri alınır, okutmayı sayfanın okuyucu kancası işler
      const o = dizi.current.once;
      setDeger(o.deger);
      setIlk(o.ilk);
      setCok(o.cok);
      return;
    }
    if (r.karar !== "atla") bas(tus);
  };

  const gosterilen = deger === "" ? "" : Number(deger).toLocaleString(yerel);

  return (
    <div
      role="group"
      aria-labelledby={baslikId}
      data-kamera-tuslari=""
      onKeyDown={klavye}
      className="absolute inset-x-0 bottom-0 z-20 flex max-h-full flex-col gap-3 overflow-y-auto rounded-t-modal bg-neutral-900 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgb(0_0_0/0.6)]"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={baslikId} className="text-[15px] font-semibold">
          {m.kameraAdet}
        </h3>
        <p className="min-w-0 truncate text-[13px] text-white/70">{ad}</p>
      </div>
      <output aria-live="polite" className="flex h-14 items-center justify-end rounded-2xl bg-black px-4 text-[28px] font-semibold tabular-nums ring-1 ring-white/15">
        {gosterilen}
      </output>
      <p className={cn("min-h-5 text-[13px] leading-5", cok ? "text-[#ff8a80]" : "text-white/70")}>{cok ? m.kameraAdetCok(enCok) : m.kameraAdetSifir}</p>
      <div className="mx-auto grid w-full max-w-sm grid-cols-3 gap-2">
        {TUSLAR.map((t, i) => (
          <button
            key={t}
            ref={i === 0 ? ilkTus : undefined}
            type="button"
            data-tus={t}
            onClick={() => bas(t)}
            disabled={t === "tamam" && deger === ""}
            aria-label={t === "sil" ? m.kameraSil : undefined}
            className={cn(tusSinifi, t === "tamam" ? "bg-[#c0f21e] text-[17px] text-black hover:bg-[#c0f21e]/90" : "bg-white/10 text-white hover:bg-white/20")}
          >
            {t === "sil" ? <Delete size={22} aria-hidden="true" /> : t === "tamam" ? m.kameraTamam : t}
          </button>
        ))}
        <button type="button" data-tus="vazgec" onClick={onVazgec} className={cn(tusSinifi, "col-span-3 bg-transparent text-[15px] font-medium text-white/90 ring-1 ring-white/20 hover:bg-white/10")}>
          {m.kameraVazgec}
        </button>
      </div>
    </div>
  );
}
