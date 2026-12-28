import { actionErrorText } from "@/components/ui/action-error";
import { cevrimdisi, istekHatasi } from "@/lib/uyari/siniflandir";

import type { sayimFormMetin } from "./form-metin";

/** Sayım iki istekle kaydolur: önce kalemler, sonra listede olmayanlar */
export interface KayitAdimi {
  /** Bu kayıtta kalemlerin sayımı yazıldı, düşen istek ek kalemlerinki */
  sayim: boolean;
  /** Düşen istek yola çıkarken cihaz çevrimdışıydı */
  gitmedi: boolean;
}

/**
 * Yanıt yerine hata atan kaydın bildirimi (ağ kesildi, sunucu yanıt vermedi, sayfa eski). Yanıtı yolda kaybolan sayım
 * yazılmış olabilir: "kaydedilemedi" denmez (docs/UYARILAR.md). Yeniden denemek zararsızdır: aynı sayım ikinci kez yazılmaz
 * (src/server/actions/stock.ts › base). Uyarının kodu metnin sonunda durur, Kopyala oradan okunur.
 */
export function sayimKayitHatasi(e: unknown, adim: KayitAdimi, soz: ReturnType<typeof sayimFormMetin>["form"], eylem: { yenile: () => void; yeniden: () => void }) {
  const cumle = actionErrorText(e, "kayit", adim.gitmedi && cevrimdisi());
  const duruyor = soz.yazdiklarinizBuCihazdaDuruyor;
  // Panel yeniden yayınlandı, sayfa eski: yeniden denemek hep düşer, yenilemek gerekir (taslak bu cihazda durur)
  const eski = istekHatasi(e, { gitmedi: false }).kod === "P-204";
  return {
    baslik: adim.sayim ? soz.sayimYazildiEkKalemlerde : cumle,
    secenek: {
      description: adim.sayim ? `${duruyor} ${cumle}` : duruyor,
      action: eski ? { label: soz.yenile, onClick: eylem.yenile } : { label: soz.tekrarDene, onClick: eylem.yeniden },
    },
  };
}
