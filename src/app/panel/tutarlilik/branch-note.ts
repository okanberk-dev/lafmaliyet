import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";

import { tutarlilikMetin } from "./tutarlilik-metin";

/**
 * Tutarlılık'ın şube kipinde alınanın dayanağı: şubesi boş faturalar (işletme geneli ya da seçilmemiş) ve elle yazılan
 * alımlar dahil değil ("3 şubesiz fatura, 2 elle alım dahil değil"); ikisi de yoksa yalnız kural. Sayfa kişinin dilini verir; indirilen dosya
 * (src/app/api/export/route.ts) dil vermez, notu Türkçedir
 */
export function branchPurchaseNote(o: { invoices: number; manual: number }, dil: Dil = "tr"): string {
  const soz = tutarlilikMetin(dil);
  const { num } = ortakBicim(dil);
  const parts = [o.invoices ? soz.subesizFatura(num(o.invoices)) : null, o.manual ? soz.elleAlim(num(o.manual)) : null].filter(Boolean);
  return parts.length ? soz.dahilDegil(parts.join(", ")) : soz.isletmeGeneliFaturalarVe;
}
