"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { sayimEylemHatasi, type SayimEylemHatasi } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { stokSayimBelgesiniYanitla } from "@/server/actions/stok-belgesi";

import { genelMetin, Uyari } from "./sayim-bitir";

export interface BelgeSorulari {
  yanitla: (belge: number, icinde: boolean) => void;
  /** Yazılan yanıt, sayfa yeni sürümle gelene dek seçili görünür */
  yazilan: { belge: number; icinde: boolean } | null;
  /** Yazılırken seçim değişmez, odak yerinde kalır */
  kapali: boolean;
  /** Hata sorunun kendi içindedir: telefonda bloğun başı görünmez */
  hata: { belge: number; uyari: ReactNode } | null;
}

/**
 * Sayımdan sonra tamamlanan belgenin yanıtı (docs/MAGAZA-STOK.md › Sayımdan sonra tamamlanan belge): seçilince hemen yazılır, sayfa
 * yeni sürümün rakamlarıyla gelir. Düz sayımın onayı da bölüm sayımınınki de buradan yazar
 */
export function useBelgeSorulari({ belgeId, surum, dil, bekliyor, basla }: { belgeId: number; surum: number; dil: SubeDili; bekliyor: boolean; basla: (is: () => unknown) => void }): BelgeSorulari {
  const om = onayMetinleri(dil);
  const router = useRouter();
  const [yazilan, setYazilan] = useState<{ surum: number; belge: number; icinde: boolean } | null>(null);
  const [hata, setHata] = useState<{ belge: number; hata: SayimEylemHatasi } | null>(null);
  const yanitla = (belge: number, icinde: boolean) => {
    setHata(null);
    setYazilan({ surum, belge, icinde });
    basla(async () => {
      try {
        const r = await stokSayimBelgesiniYanitla(belgeId, { belge, icinde, surum });
        if (r.ok) {
          router.refresh();
          return;
        }
        setHata({ belge, hata: sayimEylemHatasi(r.error) });
      } catch {
        setHata({ belge, hata: { kod: "genel", metin: "" } });
      }
      setYazilan(null);
    });
  };
  return {
    yanitla,
    yazilan: yazilan?.surum === surum ? yazilan : null,
    kapali: bekliyor,
    hata: hata
      ? {
          belge: hata.belge,
          uyari: (
            <div className="flex flex-col items-start gap-2" data-soru-hatasi={hata.belge}>
              <Uyari ton="bad" alert>
                {hata.hata.kod === "genel" && !hata.hata.metin ? genelMetin(dil) : om.hata(hata.hata)}
              </Uyari>
              <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                {om.yenidenYukle}
              </Button>
            </div>
          ),
        }
      : null,
  };
}
