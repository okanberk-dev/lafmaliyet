"use client";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Checkbox } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { gecisGunuMetin } from "@/lib/asilpos/gecis-metin";
import { gecisStokUyarilari, onayGerekir, type GecisStokDurumu } from "@/lib/asilpos/gecis-stok";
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
      return m.magazaBos(anMetni(an, dil === "en" ? "en-GB" : "tr-TR", saatDilimiOf(stok.ulke)), depoAdet > 0 ? num(depoAdet) : null);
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
