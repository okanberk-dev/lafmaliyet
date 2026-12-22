import type { Metadata } from "next";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/misc";
import { ASIL_EPOSTA_SABIT } from "@/lib/asil-yonetici";
import { panelBaglantilari } from "@/lib/yonetim-host";
import { requireYonetim } from "@/server/auth/dal";
import { yoneticiHesaplariVerisi } from "@/server/yonetici-hesaplari";

import { EpostaKarti } from "./eposta-karti";
import { IkiAdimKarti } from "./iki-adim-karti";
import { HesabinizKarti, ParolaKodlariKarti } from "./parola-kartlari";
import { Yoneticiler } from "./yoneticiler-client";

export const metadata: Metadata = { title: "Yöneticiler" };

/**
 * Yönetim konsolu › Yöneticiler (docs/ROLLER.md › Yönetici hesapları; docs/planlar/yonetim-konsolu.md › K-B): yönetici
 * hesaplarını yalnız asıl yönetici yönetir. Liste ve işlemler var olan sunucu eylemleriyle (createUser, saveUser,
 * setUserActive, deleteUser, resetUserTwoFactor, unlockUser, signOutUserEverywhere, createAccessLink); hepsi konsol
 * oturumunu kabul eder, yönetici hesabına dokunan işte requireAnaAdmin ister. Yöneticinin gördüğü şubeler
 * (docs/ROLLER.md › Şubelerle sınırlı yönetici) listede rozet, değiştirmek yoneticiKapsaminiKaydet. Üstte asıl yöneticinin kendi hesabı
 * (src/server/actions/yonetim-hesap.ts): giriş e-postası (kilitli, nedeni ve yolu), Parolamı değiştir, parola kurtarma
 * kodları, iki adımlı doğrulama (isteğe bağlı; aç, kapat, kurtarma kodları, kalan kod uyarısı). Altta E-posta gönderimi
 * (açık mı, kapalıyken ne çalışmaz, nasıl açılır). Oturumları ladmin › Hesabım'da. Sayfa requireYonetim ister
 */
export default function YoneticilerPage() {
  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Yöneticiler</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">
          Yönetici hesaplarını yalnız asıl yönetici açar ve yönetir. Müdür ve personel hesapları Asil yönetim paneli › Kullanıcılar&apos;da kalır.
        </p>
      </div>
      <Suspense fallback={<PageSkeleton rows={3} />}>
        <Icerik />
      </Suspense>
    </>
  );
}

async function Icerik() {
  const me = await requireYonetim();
  const v = await yoneticiHesaplariVerisi(me.id);
  return (
    <div className="flex flex-col gap-5">
      <HesabinizKarti email={me.email} epostaKilidi={ASIL_EPOSTA_SABIT} hesabim={panelBaglantilari().hesabim} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <ParolaKodlariKarti kalan={v.benim.parolaKodu} email={me.email} />
        <IkiAdimKarti acik={v.benim.ikiAdim} kalanKod={v.benim.kalanKod} hesabim={panelBaglantilari().hesabim} />
      </div>
      <Yoneticiler
        meId={me.id}
        yoneticiler={v.yoneticiler}
        adaylar={v.adaylar}
        subeler={v.subeler}
        kapsamSubeleri={v.kapsamSubeleri}
        bekleyenBaglantilar={v.bekleyenBaglantilar}
        asilAdres={v.asilAdres}
        emailConfigured={v.emailConfigured}
        twoFactorRequired={v.twoFactorRequired}
        hesabim={panelBaglantilari().hesabim}
      />
      <EpostaKarti anahtar={v.emailConfigured} gonderen={v.emailFromSet} />
    </div>
  );
}
