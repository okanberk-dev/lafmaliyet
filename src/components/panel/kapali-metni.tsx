"use client";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import { kitMetin } from "@/components/ui/kit-metin";
import type { KapaliSinifi } from "@/lib/veritabani-kapali";

/**
 * Giriş formlarının hata kutusunun içi (src/app/giris/auth-ui.tsx › AuthError): panel veritabanına ulaşamayınca başlık,
 * nedeni, verinin durduğu, kotada sahibin yolu ve hata kodu. Hata ekranı (error-view.tsx) aynı metinleri gösterir.
 */
export function KapaliKutusu({ kod, sinif }: { kod: string; sinif: KapaliSinifi }) {
  const { kapali: m, kod: kodAdi } = kitMetin(useSayfaDili()).hata;
  return (
    <span className="min-w-0">
      <span className="block font-semibold">{m.baslik}</span>
      <span className="block text-pretty">
        {m.neden[sinif]} {m.veri}
      </span>
      {sinif === "kota" ? <span className="mt-1 block text-xs leading-5">{m.sahip}</span> : null}
      <span className="mt-1 block font-mono text-xs leading-5 break-all">
        {kodAdi} {kod}
      </span>
    </span>
  );
}
