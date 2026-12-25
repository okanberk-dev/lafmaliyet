import type { EksiNotu } from "@/lib/perakende/sayilmayan-satir";
import { sayilmayanSatirMetni } from "@/lib/perakende/sayilmayan-satir-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import type { SatirNotu } from "@/server/perakende/sayilmayan-satir";

/** Fark listesinde sayılmayan ürünün açıklaması (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı); söylenecek bir şey yoksa çizilmez */
export function SayilmayanNotu({ not, dil }: { not: SatirNotu | undefined; dil: SubeDili }) {
  if (!not?.eksi) return null;
  return <Eksi not={not.eksi} dil={dil} />;
}

function Eksi({ not, dil }: { not: EksiNotu; dil: SubeDili }) {
  const m = sayilmayanSatirMetni(dil).eksi;
  const stok = not.tur === "simdi" ? null : not.stok;
  return (
    <p className="text-xs text-ink-soft" data-eksi-notu={not.tur}>
      {m[not.tur]}
      {stok === null ? null : ` ${m.stok(stok)}`}
    </p>
  );
}
