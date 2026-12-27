import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { YoneticiEkleSihirbazi } from "@/components/konsol-sihirbaz/yonetici-ekle";
import { yoneticiEkleMetin } from "@/components/konsol-sihirbaz/yonetici-ekle-metin";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { panelUrl, YONETIM_YOLU } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";
import { createUser, saveUser } from "@/server/actions/settings";
import { requireYonetim } from "@/server/auth/dal";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { yoneticiHesaplariVerisi } from "@/server/yonetici-hesaplari";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => konsolSihirbazAdlari(dil)["yonetici-ekle"].baslik, "konsol");

/**
 * Yönetim konsolu › Sihirbazlar › Yönetici ekle (docs/ROLLER.md › Yönetici hesapları): yeni yönetici hesabı (createUser)
 * ya da var olan müdür veya personel hesabına yöneticilik (saveUser); iki eylem de asıl yönetici ve parola onayı ister.
 * Adaylar Yöneticiler sekmesinin verisinden (ad, e-posta, rol, şube; parola ve iki adımlı özetleri gitmez). Sayfa
 * requireYonetim ister. Dile bağlı metin istek anında çizilen bölümde (docs/DIL.md)
 */
export default function YoneticiEklePage() {
  return (
    <Suspense fallback={<PageSkeleton rows={3} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: sihirbazın verisi okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={YONETIM_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> {konsolMetin(dil).sekme.genel.ad}
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{konsolSihirbazAdlari(dil)["yonetici-ekle"].baslik}</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">{yoneticiEkleMetin(dil).aciklama}</p>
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
    <YoneticiEkleSihirbazi
      adaylar={v.adaylar.filter((a) => a.role === "manager" || a.role === "staff").map((a) => ({ ...a, role: a.role as "manager" | "staff" }))}
      kapsamSubeleri={v.kapsamSubeleri}
      ingilizceSubeler={v.ingilizceSubeler}
      subeAdi={Object.fromEntries(v.subeler.map((b) => [b.id, b.name]))}
      emailConfigured={v.emailConfigured}
      ikiAdimZorunlu={v.twoFactorRequired}
      kullanicilarAdresi={`${panelUrl()}/panel/kullanicilar`}
      createAction={createUser}
      saveAction={saveUser}
    />
  );
}
