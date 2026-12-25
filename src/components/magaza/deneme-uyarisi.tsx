import type { DenemeNotu } from "@/lib/perakende/deneme-uyarisi";
import { denemeUyarisiMetni } from "@/lib/perakende/deneme-uyarisi-metin";
import type { SubeDili } from "@/lib/sube-tipi";

import { Uyari } from "./sayim-bitir";
import { Zaman } from "./zaman";

/** Deneme sürerken stok uyarısı (docs/MAGAZA-STOK.md › Deneme sürerken uyarı); `belge`: denemede uygulanmış belgenin notuyla */
export function DenemeUyarisi({ tur, dil, belge = false }: { tur: DenemeNotu; dil: SubeDili; belge?: boolean }) {
  const m = denemeUyarisiMetni(dil);
  const metin = tur === "yolda" ? m.yolda : belge && tur === "kalir" ? m.belgeKalir : m.uyari[tur];
  return (
    <Uyari ton="warn">
      {belge && tur !== "yolda" ? <span data-egitim-notu="">{m.belge} </span> : null}
      <span data-deneme-uyarisi={tur}>{metin}</span>
    </Uyari>
  );
}

/** Denemede uygulanıp gerçek stok olan belgenin notu; `iso`: kasanın gerçek kullanıma geçtiği an */
export function GercekOlduNotu({ iso, yerel, dil }: { iso: string; yerel: string; dil: SubeDili }) {
  const [once, sonra] = denemeUyarisiMetni(dil).gercekOldu.split("{an}");
  return (
    <span data-gercek-oldu={iso}>
      {once}
      <Zaman iso={iso} yerel={yerel} saatli={false} />
      {sonra}
    </span>
  );
}
