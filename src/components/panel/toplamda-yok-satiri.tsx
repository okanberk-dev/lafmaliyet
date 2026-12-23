import Link from "next/link";

import type { Dil } from "@/lib/dil";

import { kabukMetin } from "./kabuk-metin";

/** "Toplamda yok: Nairobi (Kenya şilini)" satırı, okumasız (toplamda-yok.tsx); şube yoksa hiçbir şey */
export function ToplamdaYokSatiri({ path, dil = "tr", subeler }: { path: string; dil?: Dil; subeler: readonly { id: string; name: string; currency?: string }[] }) {
  if (!subeler.length) return null;
  const m = kabukMetin(dil).sube;
  return (
    <p className="mt-1 text-xs text-ink-mute" data-toplamda-yok={subeler.length}>
      {m.toplamdaYok}{" "}
      {subeler.map(({ currency = "", ...b }, i) => (
        <span key={b.id}>
          {i ? ", " : null}
          <Link href={`${path}?sube=${encodeURIComponent(b.id)}`} className="font-medium text-ink underline underline-offset-4">
            {b.name}
          </Link>{" "}
          ({m.para[currency] ?? currency})
        </span>
      ))}
    </p>
  );
}
