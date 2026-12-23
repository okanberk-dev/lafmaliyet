import Link from "next/link";

import type { Dil } from "@/lib/dil";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { ekranTipteAcik, type SubeTipi } from "@/lib/sube-tipi";

import { kabukMetin } from "./kabuk-metin";

type Sube = { id: string; name: string; currency?: string } & SubeTipi;

/** Şubenin adı nereye götürür: aynı ekran o şubede açıksa orası, kapalıysa (ör. Şube karşılaştırma) şubenin Genel bakış'ı */
const hedefEkran = (path: string, b: Sube) => (ekranParadaAcik(path, b.currency, b) && ekranTipteAcik(path, b) ? path : "/panel");

/** "Toplamda yok: Nairobi (Kenya şilini)" satırı, okumasız (toplamda-yok.tsx); şube yoksa hiçbir şey */
export function ToplamdaYokSatiri({ path, dil = "tr", subeler }: { path: string; dil?: Dil; subeler: readonly Sube[] }) {
  if (!subeler.length) return null;
  const m = kabukMetin(dil).sube;
  return (
    <p className="mt-1 text-xs text-ink-mute" data-toplamda-yok={subeler.length}>
      {m.toplamdaYok}{" "}
      {subeler.map((b, i) => (
        <span key={b.id}>
          {i ? ", " : null}
          <Link href={`${hedefEkran(path, b)}?sube=${encodeURIComponent(b.id)}`} className="font-medium text-ink underline underline-offset-4">
            {b.name}
          </Link>{" "}
          ({m.para[b.currency ?? ""] ?? b.currency})
        </span>
      ))}
    </p>
  );
}
