"use client";

import { ExternalLink } from "lucide-react";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Checkbox } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { gecisGunuMetin } from "@/lib/asilpos/gecis-metin";
import { bekleyenYeri, gecisStokUyarilari, onayGerekir, type GecisStokDurumu } from "@/lib/asilpos/gecis-stok";
import { bekleyenBagi, bekleyenCumlesi } from "@/lib/perakende/bekleyen-belge";
import { anMetni, saatDilimiOf } from "@/lib/perakende/urun-ekrani";

/** Geçiş günü penceresinde mağazanın stok uyarıları ve açık onayı (docs/ASILPOS.md › Geçiş günü); uyarı yoksa hiçbir şey */
export function GecisStokUyarisi({ stok, onayli, onOnay }: { stok: GecisStokDurumu; onayli: boolean; onOnay: (onayli: boolean) => void }) {
  const m = useMetin(gecisGunuMetin).stokUyari;
  const dil = useDil();
  const { num } = useBicim();
  const uyarilar = gecisStokUyarilari(stok);
  if (!uyarilar.length) return null;
  const sozler = {
    ozetYok: () => m.ozetYok,
    magazaBos: () => {
      const { an, depoAdet } = stok.ozet!;
      const yazilan = anMetni(an, dil === "en" ? "en-GB" : "tr-TR", saatDilimiOf(stok.ulke));
      const { bekleyen } = stok;
      if (!bekleyen) return m.magazaBos(yazilan, depoAdet > 0 ? num(depoAdet) : null);
      return {
        ...m.magazaBos(yazilan, bekleyen.depoda > 0 ? num(bekleyen.depoda) : null, { cumle: bekleyenCumlesi(bekleyen.belgeler, dil), ...bekleyenYeri(bekleyen.belgeler) }),
        // Yeni sekme: pencerede seçilen gün kaybolmaz
        action: (
          <a href={bekleyen.adres} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-ink underline underline-offset-2 pointer-fine:min-h-5">
            {bekleyenBagi(bekleyen.belgeler, dil)} <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        ),
      };
    },
    sayimBekliyor: () => m.sayim(stok.sayimlar),
    denemede: () => ({ title: m.denemede.title, text: m.denemede[stok.denemede!] }),
  };
  return (
    <div className="space-y-2">
      {uyarilar.map((u) => (
        <Notice key={u} tone="warn" size="sm" {...sozler[u]()} />
      ))}
      {onayGerekir(uyarilar) ? (
        <>
          <p>{m.sonuc}</p>
          <Checkbox label={m.onay} checked={onayli} onChange={(e) => onOnay(e.target.checked)} className="min-h-11" />
        </>
      ) : null}
    </div>
  );
}
