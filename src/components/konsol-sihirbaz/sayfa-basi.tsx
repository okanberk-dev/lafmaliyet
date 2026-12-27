import { ArrowLeft } from "lucide-react";

import { ButtonLink } from "@/components/ui/button";
import type { Dil } from "@/lib/dil";
import { konsolSihirbazAdlari } from "@/lib/konsol-sihirbaz-adlari-metin";
import { YONETIM_YOLU } from "@/lib/yonetim-host";
import { konsolMetin } from "@/lib/yonetim-metin";

import { sihirbazMetin } from "./metin";

/** Sihirbaz sayfasının başı kişinin dilinde: Genel durum'a dönüş, sihirbazın adı (Genel durum'daki listeyle aynı) ve açıklaması */
export function SihirbazSayfaBasi({ id, dil }: { id: keyof ReturnType<typeof sihirbazMetin>["sayfa"]; dil: Dil }) {
  return (
    <>
      <div className="mb-4">
        <ButtonLink href={YONETIM_YOLU} variant="ghost" size="sm" className="-ml-3.5">
          <ArrowLeft className="size-3.5" aria-hidden /> {konsolMetin(dil).sekme.genel.ad}
        </ButtonLink>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{konsolSihirbazAdlari(dil)[id].baslik}</h1>
        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-ink-mute">{sihirbazMetin(dil).sayfa[id]}</p>
      </div>
    </>
  );
}
