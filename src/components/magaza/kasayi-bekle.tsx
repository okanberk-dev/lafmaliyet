"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";

import { beklemeAdimi, notAdimi, yenidenCizilmeli, type BelgeDurumYaniti } from "@/lib/perakende/kasa-bekleme";
import { SAYIM_DURUM_UCU } from "@/lib/perakende/sayim-ucu";

/**
 * Kasanın işini bekleyen belgenin sayfası kendini yeniler (docs/MAGAZA-STOK.md › Kasayı bekleyen belge): belgenin durumunu birkaç
 * saniyede bir küçük bir uçtan sorar, değişince sayfayı yeniden çizdirir. Ekran görünmezken ve yarım saati aşkın dokunulmayınca
 * sormaz; dönünce ya da dokununca hemen sorar. Bir şey çizmez; `kasaAn` ekranda yazan bekleme nedeninin anı (yalnız yetkilinin sayfasında verilir)
 */
export function KasayiBekle({ sube, belge, durum, surum, kasaAn }: { sube: string; belge: number; durum: string; surum: number; kasaAn?: string | null }) {
  const router = useRouter();
  const yenile = useEffectEvent(() => router.refresh());

  useEffect(() => {
    const acilis = Date.now();
    let zamanlayici: number | undefined;
    let soruyor = false;
    let bitti = false;
    let hata = 0;
    let not = 0;
    let dokunus = acilis;
    let durdu = false;
    const planla = (ms?: number) => {
      window.clearTimeout(zamanlayici);
      if (bitti || soruyor || document.visibilityState !== "visible") return;
      const bekle = ms ?? beklemeAdimi(Date.now() - acilis, hata, Date.now() - dokunus);
      durdu = bekle === null;
      if (bekle !== null) zamanlayici = window.setTimeout(sor, bekle);
    };
    async function sor() {
      soruyor = true;
      try {
        const r = await fetch(`${SAYIM_DURUM_UCU}?sube=${encodeURIComponent(sube)}&belge=${belge}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
        // Oturum kapandı ya da belge artık görünmüyor: sayfa söylesin, sorulmaz
        if (r.status === 401 || r.status === 403 || r.status === 404) {
          bitti = true;
          yenile();
          return;
        }
        if (!r.ok) throw new Error(String(r.status));
        hata = 0;
        if (bitti) return;
        if (yenidenCizilmeli({ durum, surum, kasaAn }, (await r.json()) as BelgeDurumYaniti)) {
          // Yeni çizim yeni değerlerle gelir, sorular onunla yeniden başlar; gelmezse (bağlantı) sonraki soru yeniden dener
          yenile();
        } else if (notAdimi(Date.now() - acilis) > not) {
          // Süre notu değişsin (sunucuda yazılır)
          not = notAdimi(Date.now() - acilis);
          yenile();
        }
      } catch {
        hata++;
      } finally {
        soruyor = false;
        planla();
      }
    }
    const gorunum = () => {
      dokunus = Date.now();
      planla(0);
    };
    const dokundu = () => {
      dokunus = Date.now();
      if (durdu) planla(0);
    };
    planla();
    document.addEventListener("visibilitychange", gorunum);
    window.addEventListener("pointerdown", dokundu);
    window.addEventListener("keydown", dokundu);
    return () => {
      bitti = true;
      window.clearTimeout(zamanlayici);
      document.removeEventListener("visibilitychange", gorunum);
      window.removeEventListener("pointerdown", dokundu);
      window.removeEventListener("keydown", dokundu);
    };
  }, [sube, belge, durum, surum, kasaAn]);

  return null;
}
