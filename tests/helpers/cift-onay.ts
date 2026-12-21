// Çift onay (docs/planlar/asistan-2.md § 4.7; AS1-5): yüksek riskli kartın Onayla'sından sonra kullanıcının yeniden
// yazdığı tutarlar. Testler kartın tutarlarını Türkçe biçimde (12.500,5) yazar: arayüzdeki kullanıcı gibi.

import { confirmAmountsOf, type OpCard } from "../../src/lib/assistant/ops";

/** Kartın yeniden yazılacak tutarları, kartın sırasıyla (öteki kartlarda boş) */
export function retype(card: Pick<OpCard, "confirmAmounts">): string[] {
  return confirmAmountsOf(card).map((a) => a.amount.toLocaleString("tr-TR", { maximumFractionDigits: 2 }));
}
