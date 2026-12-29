"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { toast } from "sonner";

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
 * Bildirim işçisinin iletisi (public/sw.js): bağlantı gelince kabukta da bildirim düşer, panelin uyarı merkezi burada yok. Öndeki
 * sayfaya sistem bildirimi çıkmaz, kabuk kendisi gösterir; dokunulan bildirim ilgili ekrana götürür
 */
export function kabukBildirimi(veri: unknown, { gorunur, git, goster }: { gorunur: boolean; git: (url: string) => void; goster: (b: { baslik: string; metin?: string; url?: string }) => void }): void {
  if (typeof veri !== "object" || veri === null) return;
  const { type, title, body, url: ham } = veri as Record<string, unknown>;
  const url = typeof ham === "string" && ham.startsWith("/panel") ? ham : undefined;
  if (type === "laf:git" && url) git(url);
  else if (type === "laf:push" && gorunur && typeof title === "string") goster({ baslik: title, ...(typeof body === "string" ? { metin: body } : {}), ...(url ? { url } : {}) });
}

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
  useEffect(() => {
    const isci = navigator.serviceWorker;
    if (!isci) return;
    const git = (url: string) => location.assign(url);
    const ileti = (e: MessageEvent) =>
      kabukBildirimi(e.data, {
        gorunur: document.visibilityState === "visible",
        git,
        goster: ({ baslik, metin, url }) => void toast.info(baslik, { id: `kabuk-${url ?? baslik}`, description: metin, duration: 10_000, ...(url ? { action: { label: km.gor, onClick: () => git(url) } } : {}) }),
      });
    isci.addEventListener("message", ileti);
    return () => isci.removeEventListener("message", ileti);
  }, [km]);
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
