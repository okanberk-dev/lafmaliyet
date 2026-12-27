"use client";

import { ExternalLink } from "lucide-react";

import { TwoFactorCard } from "@/app/panel/hesap/two-factor";
import { kullanicilarMetin } from "@/app/panel/kullanicilar/kullanicilar-metin";
import { useMetin } from "@/components/dil/dil-saglayici";
import { buttonClass } from "@/components/ui/button";
import { Card, CardFooter } from "@/components/ui/card";

import { yoneticilerMetin } from "./yoneticiler-metin";

/*
 * Yönetim konsolu › Yöneticiler › İki adımlı doğrulama (asıl yöneticinin kendi hesabı; isteğe bağlı). Kart panelin
 * Hesabım'ındakiyle aynı bileşen ve aynı kurallar (aç: parola → QR → kod → kurtarma kodları; kapat: parola ve kod ya da
 * kurtarma kodu; yeni kurtarma kodları: parola); eylemler konsolun (src/server/actions/yonetim-hesap.ts), oturum konsol
 * oturumu. Kalan kurtarma kodu 2 ve altındaysa uyarı. Genel durum'un "iki adımlı kapalı" maddesi buraya (#iki-adim) gelir.
 */

export function IkiAdimKarti({ acik, kalanKod, hesabim }: { acik: boolean; kalanKod: number; hesabim: string }) {
  const m = useMetin(yoneticilerMetin).hesabiniz;
  const k = useMetin(kullanicilarMetin).yonetici;
  return (
    <Card id="iki-adim" className="scroll-mt-24">
      {/* Açmak ve kapatmak oturum sürümünü artırır: bu konsol açık kalır, öteki oturumlar kapanır */}
      <TwoFactorCard enabled={acik} recoveryLeft={kalanKod} konsol oturumNotu={m.oturumNotu} />
      <CardFooter className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-ink-mute">{m.oturumlar}</span>
        <a href={hesabim} className={buttonClass("ghost", "sm", "max-sm:w-full")}>
          {k.hesabim} <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </CardFooter>
    </Card>
  );
}
