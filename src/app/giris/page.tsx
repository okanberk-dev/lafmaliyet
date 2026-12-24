import type { Metadata } from "next";
import { Suspense } from "react";

import { girisMetin } from "@/app/giris/giris-metin";
import { GirisKoku } from "@/components/dil/giris-koku";
import { gecerliDil, type Dil } from "@/lib/dil";
import { panelden, YONETIM_PAROLA } from "@/lib/yonetim-host";
import { ekliBaslik, girisDili } from "@/server/dil";
import { isEmailConfigured } from "@/server/notify/resend";

import { AuthShell } from "./auth-shell";
import { LoginForm } from "./login-form";

/** Bağlantının dili (`?dil=`; davet ve parola sayfasından gelen), yoksa bu cihazın giriş dili */
const sayfaninDili = async (searchParams: PageProps<"/giris">["searchParams"]): Promise<Dil> => {
  const { dil } = await searchParams;
  return gecerliDil(dil) ? dil : girisDili();
};

export async function generateMetadata({ searchParams }: PageProps<"/giris">): Promise<Metadata> {
  const dil = await sayfaninDili(searchParams);
  return { title: ekliBaslik(girisMetin(dil).baslik.giris, dil), robots: { index: false, follow: false } };
}

export default function LoginPage({ searchParams }: PageProps<"/giris">) {
  return (
    <AuthShell dilDugmesi>
      {/* Adres (?next, ?oturum) okunana kadar kartın yeri tutulur; sayfa boş görünmesin; dil-sabit: iskelet önceden çizilir */}
      <Suspense fallback={<div aria-busy="true" aria-label="Yükleniyor" className="h-[388px] w-full animate-pulse rounded-3xl bg-white/15" />}>
        <GirisIcerigi searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function GirisIcerigi({ searchParams }: { searchParams: PageProps<"/giris">["searchParams"] }) {
  return (
    <GirisKoku dil={await sayfaninDili(searchParams)}>
      {/* E-posta kapalıyken "Parolamı unuttum" asıl yöneticiyi konsolun parola kurtarma sayfasına yönlendirir */}
      <LoginForm emailConfigured={isEmailConfigured()} asilKurtarma={panelden(YONETIM_PAROLA)} />
    </GirisKoku>
  );
}
