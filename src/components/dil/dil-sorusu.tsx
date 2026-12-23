"use client";

import { useState } from "react";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import type { Dil } from "@/lib/dil";
import { dilOnerisiniYanitla } from "@/server/actions/dil";
import { konsolDilOnerisiniYanitla } from "@/server/actions/yonetim-hesap";

import { dilMetin } from "./dil-metin";

/**
 * Girişte dil düğmesini kullanan kişiye bir kez: hesabında da bu dil kullanılsın mı (docs/DIL.md › Ortak cihaz). Soru
 * önerilen dildedir. Yanıt ne olursa olsun soru bir daha gelmez; yanıtsız kalırsa birkaç dakikada düşer
 */
export function DilSorusuKutusu({ dil, konsol }: { dil: Dil; konsol?: boolean }) {
  const m = dilMetin(dil);
  const [kapandi, setKapandi] = useState(false);
  const [bekliyor, basla] = useActionTransition();
  if (kapandi) return null;
  const yanitla = (evet: boolean) =>
    basla(async () => {
      const res = konsol ? await konsolDilOnerisiniYanitla(evet) : await dilOnerisiniYanitla(evet);
      if (res.ok) setKapandi(true);
    });
  return (
    <section lang={dil} aria-label={m.dil} data-component="dil-sorusu" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface px-4 py-3 ring-1 ring-card-line">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{m.soru}</p>
        <p className="text-[13px] leading-5 text-ink-mute">{m.soruNot}</p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={bekliyor} onClick={() => yanitla(true)}>
          {m.evet}
        </Button>
        <Button size="sm" variant="ghost" disabled={bekliyor} onClick={() => yanitla(false)}>
          {m.hayir}
        </Button>
      </div>
    </section>
  );
}
