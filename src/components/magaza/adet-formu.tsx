"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import type { SayimMetinleri } from "@/lib/perakende/sayim-metin";
import { cn } from "@/lib/utils";

/** Elle adet: geri al + yeni olay (0: yalnız geri alınır) */
export function AdetFormu({ m, adet, ad, onKaydet, onVazgec }: { m: SayimMetinleri; adet: number; ad: string; onKaydet: (n: number) => void; onVazgec: () => void }) {
  const [deger, setDeger] = useState(String(adet));
  const [hata, setHata] = useState<string | null>(null);
  const kutu = useRef<HTMLInputElement>(null);
  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2"
      aria-label={m.adetDuzeltBaslik(ad)}
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(deger.trim());
        if (!/^\d+$/.test(deger.trim()) || !Number.isInteger(n) || n < 0 || n > 100_000) {
          setHata(m.adetGecersiz);
          // Düzeltilecek sayı bu kutuya yazılsın: odak okutma kutusuna dönmesin
          kutu.current?.focus();
          return;
        }
        onKaydet(n);
      }}
    >
      <label className="flex w-28 flex-col gap-1">
        <span className="text-[13px] font-medium text-ink-soft">{m.yeniAdet}</span>
        <input ref={kutu} type="text" inputMode="numeric" pattern="[0-9]*" autoFocus value={deger} onChange={(e) => setDeger(e.target.value)} className={cn(fieldControl, "h-11 tabular-nums")} />
      </label>
      <Button type="submit" size="lg">
        {m.kaydet}
      </Button>
      <Button variant="ghost" size="lg" onClick={onVazgec}>
        {m.vazgec}
      </Button>
      <p className={cn("basis-full text-xs", hata ? "text-bad" : "text-ink-mute")}>{hata ?? m.adetSifirNotu}</p>
    </form>
  );
}
