import type { DenemeUyarisi as Tur } from "@/lib/perakende/deneme-uyarisi";
import { denemeUyarisiMetni } from "@/lib/perakende/deneme-uyarisi-metin";
import type { SubeDili } from "@/lib/sube-tipi";

import { Uyari } from "./sayim-bitir";

/** Deneme sürerken stok uyarısı (docs/MAGAZA-STOK.md › Deneme sürerken uyarı); `belge`: denemede uygulanmış belgenin notuyla */
export function DenemeUyarisi({ tur, dil, belge = false }: { tur: Tur; dil: SubeDili; belge?: boolean }) {
  const m = denemeUyarisiMetni(dil);
  return (
    <Uyari ton="warn">
      {belge ? <span data-egitim-notu="">{m.belge} </span> : null}
      <span data-deneme-uyarisi={tur}>{m.uyari[tur]}</span>
    </Uyari>
  );
}
