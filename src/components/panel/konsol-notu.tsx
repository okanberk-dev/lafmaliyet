"use client";

import { ExternalLink } from "lucide-react";

import { useMetin } from "@/components/dil/dil-saglayici";
import { cn } from "@/lib/utils";

import { konsolNotuMetin } from "./konsol-notu-metin";

/**
 * ladmin'de Yönetim konsoluna taşınan bir işin yerinde duran tek cümle (docs/planlar/yonetim-konsolu.md › K-C): "Bu iş
 * Yönetim konsolunda yapılır". `href` yalnız sayfayı açan asıl yöneticiyse dolu (sunucu `panelden(...)` ile kurar,
 * src/lib/yonetim-host.ts): konsolun ilgili sayfasına bağlantı; öteki yöneticiye yalnız cümle. `konu` cümlenin önüne
 * hangi işin taşındığını yazar ("Şube açmak ve kasa kurmak"), çağıranın dilinde. İşlev prop'u yok: sunucu ve istemci
 * bileşenleri birlikte kullanır; metin okuyanın dilinde (dil sağlayıcısı yoksa Türkçe)
 */
export function KonsolNotu({ href, konu, className }: { href: string | null; konu?: string; className?: string }) {
  const m = useMetin(konsolNotuMetin);
  return (
    <p className={cn("text-[13px] leading-5 text-pretty text-ink-mute", className)}>
      {konu ? <span className="font-medium text-ink-soft">{konu}: </span> : null}
      {m.yapilir}
      {href ? (
        <>
          {" "}
          <a
            href={href}
            className="inline-flex items-center gap-1 font-medium whitespace-nowrap text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink"
          >
            {m.ac} <ExternalLink size={12} aria-hidden />
          </a>
        </>
      ) : null}
    </p>
  );
}
