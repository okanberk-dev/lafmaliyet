import { sayilmayanSatirMetni } from "@/lib/perakende/sayilmayan-satir-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import type { OkutmaOzeti } from "@/server/perakende/sayilmayan-satir";

import { Uyari } from "./sayim-bitir";

/** İptal penceresinde sayımda okutulanlar; okutma yoksa (ya da sayılar okunamadıysa) hiçbir şey çizilmez */
export function IptalOkutmaUyarisi({ ozet, dil }: { ozet: OkutmaOzeti | null; dil: SubeDili }) {
  if (!ozet || (ozet.urun === 0 && ozet.bilinmeyen === 0)) return null;
  const m = sayilmayanSatirMetni(dil).iptal;
  const { urun, adet, bilinmeyen } = ozet;
  return (
    <Uyari ton="warn">
      <span data-iptal-okutma={urun}>{urun ? [m.urun(urun, adet), bilinmeyen ? m.barkod(bilinmeyen) : null].filter(Boolean).join(" ") : m.yalnizBarkod(bilinmeyen)}</span>
    </Uyari>
  );
}
