import type { Metadata } from "next";
import { Suspense } from "react";

import { girisMetin } from "@/app/giris/giris-metin";
import { GirisKoku } from "@/components/dil/giris-koku";
import { panelden, YONETIM_PAROLA } from "@/lib/yonetim-host";
import { ekliBaslik, girisDili } from "@/server/dil";
import { isEmailConfigured } from "@/server/notify/resend";

import { AuthShell } from "./auth-shell";
import { LoginForm } from "./login-form";

export async function generateMetadata(): Promise<Metadata> {
  const dil = await girisDili();
  return { title: ekliBaslik(girisMetin(dil).baslik.giris, dil), robots: { index: false, follow: false } };
}

export default function LoginPage() {
  return (
    <AuthShell dilDugmesi>
      {/* Adres (?next, ?oturum) okunana kadar kartın yeri tutulur; sayfa boş görünmesin; dil-sabit: iskelet önceden çizilir */}
      <Suspense fallback={<div aria-busy="true" aria-label="Yükleniyor" className="h-[388px] w-full animate-pulse rounded-3xl bg-white/15" />}>
        {/* E-posta kapalıyken "Parolamı unuttum" asıl yöneticiyi konsolun parola kurtarma sayfasına yönlendirir */}
        <GirisKoku>
          <LoginForm emailConfigured={isEmailConfigured()} asilKurtarma={panelden(YONETIM_PAROLA)} />
        </GirisKoku>
      </Suspense>
    </AuthShell>
  );
}
