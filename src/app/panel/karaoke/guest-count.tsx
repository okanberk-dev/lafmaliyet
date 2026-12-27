"use client";

import { useMetin } from "@/components/dil/dil-saglayici";
import { cn } from "@/lib/utils";

import { karaokeMetin } from "./karaoke-metin";

/**
 * Adın yanındaki kişi sayısı: "Ayşe Yılmaz · 4 kişi". Nokta satırda yer kaplamaz: uzun soyadı satırı doldurunca da adın
 * yanında kalır; sayı alta iner, boşluklar satır sonunda düşer, yeni satır "·" ile başlamaz.
 */
export function GuestCount({ guests, className }: { guests: number; className?: string }) {
  const soz = useMetin(karaokeMetin);
  return (
    <span className={cn("whitespace-pre-wrap text-ink-mute", className)}>
      <span className="inline-block w-0 indent-1">·</span>
      {`   ${soz.kisi2(guests)}`}
    </span>
  );
}
