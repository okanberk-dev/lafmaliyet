import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { PageSkeleton } from "@/components/ui/misc";
import { ASIL_EPOSTA_SABIT } from "@/lib/asil-yonetici";
import { cozHata } from "@/lib/dil/hata";
import { panelBaglantilari } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import { requireYonetim } from "@/server/auth/dal";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { yoneticiHesaplariVerisi } from "@/server/yonetici-hesaplari";

import { EpostaKarti } from "./eposta-karti";
import { IkiAdimKarti } from "./iki-adim-karti";
import { HesabinizKarti, ParolaKodlariKarti } from "./parola-kartlari";
import { Yoneticiler } from "./yoneticiler-client";
import { yoneticilerMetin } from "./yoneticiler-metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolMetin(dil).sekme.yoneticiler.ad, "konsol");

/**
 * Yönetim konsolu › Yöneticiler (docs/ROLLER.md › Yönetici hesapları; docs/planlar/yonetim-konsolu.md › K-B): yönetici
 * hesaplarını yalnız asıl yönetici yönetir. Liste ve işlemler var olan sunucu eylemleriyle (createUser, saveUser,
 * setUserActive, deleteUser, resetUserTwoFactor, unlockUser, signOutUserEverywhere, createAccessLink); hepsi konsol
 * oturumunu kabul eder, yönetici hesabına dokunan işte requireAnaAdmin ister. Yöneticinin gördüğü şubeler
 * (docs/ROLLER.md › Şubelerle sınırlı yönetici) listede rozet, değiştirmek yoneticiKapsaminiKaydet. Üstte asıl yöneticinin kendi hesabı
 * (src/server/actions/yonetim-hesap.ts): giriş e-postası (kilitli, nedeni ve yolu), Parolamı değiştir, parola kurtarma
 * kodları, iki adımlı doğrulama (isteğe bağlı; aç, kapat, kurtarma kodları, kalan kod uyarısı). Altta E-posta gönderimi
 * (açık mı, kapalıyken ne çalışmaz, nasıl açılır). Oturumları ladmin › Hesabım'da. Sayfa requireYonetim ister.
 * Dile bağlı metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function YoneticilerPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={3} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{konsolMetin(dil).sekme.yoneticiler.ad}</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">{yoneticilerMetin(dil).aciklama}</p>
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
  const dil = await istekDili();
  return (
    <div className="flex flex-col gap-5">
      <HesabinizKarti email={me.email} epostaKilidi={cozHata(ASIL_EPOSTA_SABIT, dil)} hesabim={panelBaglantilari().hesabim} />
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
      <EpostaKarti anahtar={v.emailConfigured} gonderen={v.emailFromSet} dil={dil} />
    </div>
  );
}
