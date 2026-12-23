import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthShell, HesapMarkasi } from "@/app/giris/auth-shell";
import { girisMetin } from "@/app/giris/giris-metin";
import { formatExpiry } from "@/app/panel/kullanicilar/access";
import { GirisKoku } from "@/components/dil/giris-koku";
import { gecerliDil, type Dil } from "@/lib/dil";
import { markaMetin } from "@/lib/marka-metin";
import { tokenStatus } from "@/server/auth/tokens";
import { loadToken } from "@/server/auth/user-tokens";
import { ekliBaslik, girisDili } from "@/server/dil";
import { hesapMarkasi } from "@/server/notify/hesap-markasi";

import { InviteCard } from "./card";
import { TokenProblem } from "./problem";
import { SetPasswordForm } from "./set-password-form";

/*
 * Herkese açık: davet ve parola sıfırlama bağlantısı (/davet?t=…). Oturum gerektirmez ve oturum açmaz.
 * Sayfayı açmak bağlantıyı tüketmez (WhatsApp önizlemesi de açar); yalnızca parola kaydedilince kullanılmış sayılır.
 * Adresteki anahtar başka siteye gitmesin diye sayfa yönlendiren (referrer) bilgisi göndermez.
 */
/** Davetin dili bağlantıdadır (`?dil=`, davet edenin seçtiği; çereze yazılmaz), yoksa bu cihazın giriş dili */
const davetDili = async (searchParams: PageProps<"/davet">["searchParams"]): Promise<Dil> => {
  const { dil } = await searchParams;
  return gecerliDil(dil) ? dil : girisDili();
};

export async function generateMetadata({ searchParams }: PageProps<"/davet">): Promise<Metadata> {
  const dil = await davetDili(searchParams);
  return { title: ekliBaslik(girisMetin(dil).baslik.davet, dil), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default function InvitePage({ searchParams }: PageProps<"/davet">) {
  return (
    <AuthShell dilDugmesi>
      {/* dil-sabit: iskelet önceden çizilir, kişiyi bilmez */}
      <Suspense fallback={<div aria-busy="true" aria-label="Yükleniyor" className="h-[460px] w-full animate-pulse rounded-3xl bg-white/15" />}>
        <InviteContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function InviteContent({ searchParams }: { searchParams: PageProps<"/davet">["searchParams"] }) {
  const dil = await davetDili(searchParams);
  const m = girisMetin(dil);
  const { t } = await searchParams;
  const raw = Array.isArray(t) ? t[0] : t;
  const found = await loadToken(raw);
  // Bağlantının hesabının markası: davet e-postasındaki adla aynı. Tanınmayan bağlantıda hesap bilinmez, metin bugünkü
  const marka = found ? await hesapMarkasi(found.user.id) : "laffogato";
  const asil = marka === "asil" ? markaMetin(dil) : null;
  const status = found ? tokenStatus(found.token, found.user) : "invalid";
  if (!found || status !== "ok") {
    return (
      <GirisKoku dil={dil}>
        <HesapMarkasi marka={marka} />
        <InviteCard title={m.davet.baslik} subtitle={asil?.panelAdi ?? m.affogatoPaneli}>
          <TokenProblem status={status === "ok" ? "invalid" : status} />
        </InviteCard>
      </GirisKoku>
    );
  }
  const invite = found.token.kind === "invite";
  return (
    <GirisKoku dil={dil}>
    <HesapMarkasi marka={marka} />
    <InviteCard title={invite ? m.davet.hosGeldiniz(found.user.name.split(/\s+/)[0]) : m.davet.yeniBelirle} subtitle={asil ? (invite ? asil.parolaBelirleyin : asil.panelAdi) : invite ? m.davet.belirleyin : m.affogatoPaneli}>
      <SetPasswordForm token={raw!} name={found.user.name} email={found.user.email} kind={found.token.kind} until={formatExpiry(found.token.expiresAt.toISOString(), dil)} />
    </InviteCard>
    </GirisKoku>
  );
}
