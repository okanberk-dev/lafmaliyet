/** Fatura kalemi önerisinin kullanım satırı (Ayarlar › Fotoğraftan okuma; src/lib/invoice-line-ai.ts › lineUsageText). Sayılar biçimlenmiş gelir */

import { cogul } from "./dil/cogul";
import { katalog } from "./dil/katalog";

export const kalemOneriKullanimi = katalog("kalem önerisi kullanımı", {
  tr: { satir: (bugun: string, sinir: string, buAy: string) => `Bugün ${bugun} / ${sinir} · bu ay ${buAy} çağrı` },
  en: { satir: (bugun, sinir, buAy) => `Today ${bugun} / ${sinir} · ${cogul(buAy, "call", "calls")} this month` },
});
