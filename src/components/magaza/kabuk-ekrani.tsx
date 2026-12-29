"use client";

import { useEffect, useState, type CSSProperties } from "react";

import { DilSaglayici, useSayfaDili } from "@/components/dil/dil-saglayici";
import { Button, ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { kayittanEkran, okutmaSayfasi, type KabukKaydi } from "@/lib/perakende/okutma-kabugu";
import { okutmaKabuguMetin } from "@/lib/perakende/okutma-kabugu-metin";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";

import { kabukKaydiBul } from "./okutma-kabugu-deposu";
import { SayimEkrani } from "./sayim-ekrani";

/**
 * Bağlantı yokken okutma belgesinin yerine açılan sayfa (src/app/okutma-kabugu). Adres belgeninki kalır (işçi yalnız içeriği
 * verir): belge adresten bulunur, telefondaki açılış bilgisinden bugünkü okutma ekranı çizilir. Bilgi yoksa ne olduğunu yazar
 */
export function KabukEkrani() {
  const [acilis, setAcilis] = useState<{ okutma: boolean; kayit: KabukKaydi | null } | null>(null);
  useEffect(() => {
    const yol = location.pathname;
    let iptal = false;
    void kabukKaydiBul(yol).then((kayit) => {
      if (!iptal) setAcilis({ okutma: okutmaSayfasi(yol) !== null, kayit });
    });
    return () => {
      iptal = true;
    };
  }, []);
  const sayfaDili = useSayfaDili();
  const kayit = acilis?.kayit;
  const dil = kayit?.dil ?? sayfaDili;
  const km = okutmaKabuguMetin(dil);
  return (
    // Panelin yapışkan üst çubuğu burada yok
    <main className="mx-auto min-h-dvh w-full max-w-[1400px] bg-background px-4 py-6 text-foreground sm:px-6" style={{ "--mobile-top-h": "0px" } as CSSProperties} data-okutma-kabugu="">
      {!acilis ? (
        <PageSkeleton rows={8} />
      ) : kayit ? (
        <DilSaglayici dil={dil}>
          <h1 lang={dil} className="mb-4 text-2xl leading-8 font-semibold tracking-tight text-ink">
            {kayit.tur === "sayim" ? sayimMetinleri(dil).belgeAdi(kayit.belge.id) : fisMetinleri(dil).tur[kayit.tur].belgeAdi(kayit.belge.id)}
          </h1>
          <SayimEkrani {...kayittanEkran(kayit)} />
        </DilSaglayici>
      ) : (
        <div lang={dil} className="flex flex-col items-start gap-4 rounded-card bg-surface p-4 ring-1 ring-line" data-kabuk-bilgisi-yok="">
          <p className="text-base text-ink">{acilis.okutma ? km.yok : km.dogrudan}</p>
          {acilis.okutma ? (
            <Button variant="primary" size="lg" onClick={() => location.reload()}>
              {km.yeniden}
            </Button>
          ) : (
            <ButtonLink href="/panel" variant="primary" size="lg">
              {km.panel}
            </ButtonLink>
          )}
        </div>
      )}
    </main>
  );
}
