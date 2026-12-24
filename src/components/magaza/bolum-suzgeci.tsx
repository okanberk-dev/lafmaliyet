"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { fieldControl } from "@/components/ui/form";
import { cn } from "@/lib/utils";

/*
 * Stok özetinin "Bölüm" süzgeci (docs/MAGAZA-STOK.md › Depo bölümleri): seçilen depoda Tümü, bölümler ve Bölümsüz. Adresleri
 * sunucu verir (süzgeç, arama ve yer korunur); seçim o adrese gider
 */

export function BolumSuzgeci({ etiket, secili, secenekler }: { etiket: string; secili: string; secenekler: readonly { deger: string; ad: string; adres: string }[] }) {
  const router = useRouter();
  const [bekliyor, basla] = useTransition();
  return (
    <div className="flex max-w-sm items-center gap-2">
      <label htmlFor="stok-bolum" className="text-sm font-medium text-ink-soft">
        {etiket}
      </label>
      <select
        id="stok-bolum"
        className={cn(fieldControl, "h-11 min-w-0 flex-1")}
        value={secili}
        aria-busy={bekliyor || undefined}
        onChange={(e) => {
          const x = secenekler.find((s) => s.deger === e.target.value);
          if (x) basla(() => router.push(x.adres));
        }}
        data-bolum-suzgeci={secili}
      >
        {secenekler.map((x) => (
          <option key={x.deger} value={x.deger}>
            {x.ad}
          </option>
        ))}
      </select>
    </div>
  );
}
