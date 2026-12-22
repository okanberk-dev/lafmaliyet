import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthShell } from "@/app/giris/auth-shell";
import { girisMetin } from "@/app/giris/giris-metin";
import { GirisKoku } from "@/components/dil/giris-koku";
import { panelBaglantilari, YONETIM_GIRIS } from "@/lib/yonetim-host";
import { girisDili } from "@/server/dil";
import { isEmailConfigured } from "@/server/notify/resend";

import { ParolaKurtarmaFormu } from "./kurtarma-formu";

export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: girisMetin(await girisDili()).baslik.konsolParola }, robots: { index: false, follow: false } };
}

/**
 * Yönetim konsolu › "Parolamı unuttum" (oturumsuz; proxy oturuma bakmaz: src/lib/yonetim-host.ts › konsolOturumYolu).
 * Asıl yönetici parolasını parola kurtarma koduyla yeniler (eylem src/server/actions/yonetim-parola.ts). E-posta
 * gönderimi açıksa panelin "Parolamı unuttum" sıfırlama bağlantısına da yol verir (bağlantı APP_URL'den). Sayfa yalnız
 * sabit metin ve ortamdaki anahtarın var olup olmadığını okur: hesap, kod ya da e-posta durumu sızdırmaz.
 */
export default function YonetimParolaPage() {
  const p = panelBaglantilari();
  return (
    <AuthShell ad="konsolAdi" dilDugmesi>
      {/* dil-sabit: iskelet önceden çizilir, kişiyi bilmez */}
      <Suspense fallback={<div aria-busy="true" aria-label="Yükleniyor" className="h-[560px] w-full animate-pulse rounded-3xl bg-white/15" />}>
        <GirisKoku>
          <ParolaKurtarmaFormu epostaAcik={isEmailConfigured()} panelSifirlama={p.parolaUnuttum} giris={YONETIM_GIRIS} />
        </GirisKoku>
      </Suspense>
    </AuthShell>
  );
}
