"use client";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import { kitMetin } from "@/components/ui/kit-metin";
import { KodluMetin } from "@/components/ui/kodlu-metin";
import { KopyalaDugmesi } from "@/components/ui/uyari-kopyala";
import { kodSatiri, uyariOku } from "@/lib/uyari/cumle";
import { digestOku } from "@/lib/uyari/siniflandir";
import type { KapaliSinifi } from "@/lib/veritabani-kapali";

/**
 * Giriş formlarının hata kutusunun içi (src/app/giris/auth-ui.tsx › AuthError): panel veritabanına ulaşamayınca başlık,
 * nedeni, verinin durduğu, kotada sahibin yolu, uyarının kodu ve Kopyala. Hata ekranı (error-view.tsx) aynı metinleri
 * gösterir. `kod`: hatanın `digest`'i ("kota-2871234567").
 */
export function KapaliKutusu({ kod: digest, sinif }: { kod: string; sinif: KapaliSinifi }) {
  const dil = useSayfaDili();
  const { kapali: m } = kitMetin(dil).hata;
  const uyari = digestOku(digest);
  return (
    <span className="min-w-0">
      <span className="block font-semibold">{m.baslik}</span>
      <span className="block text-pretty">
        {m.neden[sinif]} {m.veri}
      </span>
      {sinif === "kota" ? <span className="mt-1 block text-xs leading-5">{m.sahip}</span> : null}
      {uyari ? (
        <>
          <span className="mt-1 block font-mono text-xs leading-5 break-all">{kodSatiri(uyari.kod, uyari.kayit, dil)}</span>
          <KopyalaDugmesi {...uyari} gorunum="satir" className="mt-2" />
        </>
      ) : null}
    </span>
  );
}

/**
 * Formun kendi hata satırı: metnin sonunda uyarı kodu varsa ("… (P-202)") altında Kopyala, yoksa yalnız metin. `dugme`: Kopyala'nın
 * sınıfları, sayfanın zemininde durmayan satırda (siyah kamera penceresi)
 */
export function KodluSatir({ metin, dugme }: { metin: string; dugme?: string }) {
  const uyari = uyariOku(metin);
  return (
    <span className="min-w-0">
      <KodluMetin metin={metin} />
      {uyari ? (
        <span className="mt-2 block">
          <KopyalaDugmesi key={metin} {...uyari} gorunum="satir" className={dugme} />
        </span>
      ) : null}
    </span>
  );
}
