import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { YoneticiEkleSihirbazi } from "@/components/konsol-sihirbaz/yonetici-ekle";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { panelUrl, YONETIM_YOLU } from "@/lib/yonetim-host";
import { createUser, saveUser } from "@/server/actions/settings";
import { requireYonetim } from "@/server/auth/dal";
import { yoneticiHesaplariVerisi } from "@/server/yonetici-hesaplari";

export const metadata: Metadata = { title: "Yönetici ekle" };

/**
 * Yönetim konsolu › Sihirbazlar › Yönetici ekle (docs/ROLLER.md › Yönetici hesapları): yeni yönetici hesabı (createUser)
 * ya da var olan müdür veya personel hesabına yöneticilik (saveUser); iki eylem de asıl yönetici ve parola onayı ister.
 * Adaylar Yöneticiler sekmesinin verisinden (ad, e-posta, rol, şube; parola ve iki adımlı özetleri gitmez). Sayfa
 * requireYonetim ister
 */
export default function YoneticiEklePage() {
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={YONETIM_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> Genel durum
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Yönetici ekle</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">Dört kısa adımda yeni yönetici açın ya da var olan bir hesabı yönetici yapın.</p>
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
