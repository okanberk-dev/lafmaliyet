"use client";

import { useRouter } from "next/navigation";

import { useMetin } from "@/components/dil/dil-saglayici";
import { ButtonLink } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { zayiMetin } from "@/lib/zayi-ekran-metin";

/**
 * Zayi sayfasının gün şeridi (dalga 10 §2.8): "Bugün · 24 Eki", "Dün · 23 Eki" ve "Önceki gün" seçicisi. Seçici yerel
 * tarih alanı değildir: izin verilen 13 günü listeleyen bir select ("22 Eki Per" … "10 Eki Cmt"); tek değişiklikte
 * o güne gider. Günler ve etiketler sunucudan gelir (iş günüyle). Sayfanın araç satırına parça olarak girer (düğmeler,
 * seçici ve "Kasa raporu" aynı esnek satırda): telefonda seçici "Kasa raporu"yla ikinci satırı paylaşır, üç satır olmaz.
 */
export function WasteDayStrip({
  date,
  today,
  yesterday,
  days,
}: {
  date: string;
  today: { day: string; label: string };
  yesterday: { day: string; label: string };
  /** Önceki günler: [gün, etiket] */
  days: { day: string; label: string }[];
}) {
  const m = useMetin(zayiMetin);
  const router = useRouter();
  const inList = days.some((d) => d.day === date);
  return (
    <>
      <div className="flex items-center gap-2" role="group" aria-label={m.gun}>
        {[
          { ...today, name: m.bugun },
          { ...yesterday, name: m.dun },
        ].map((d) => (
          <ButtonLink key={d.day} href={`/panel/zayi?gun=${d.day}`} variant={d.day === date ? "dark" : "secondary"} size="sm" aria-current={d.day === date ? "page" : undefined}>
            {d.name} · {d.label}
          </ButtonLink>
        ))}
      </div>
      <label className="sr-only" htmlFor="zayi-onceki-gun">
        {m.oncekiGun}
      </label>
      <Select
        id="zayi-onceki-gun"
        value={inList ? date : ""}
        onChange={(e) => {
          if (e.target.value) router.push(`/panel/zayi?gun=${e.target.value}`);
        }}
        className="h-11 w-auto min-w-36 max-sm:flex-1"
      >
        <option value="">{m.oncekiGun}</option>
        {days.map((d) => (
          <option key={d.day} value={d.day}>
            {d.label}
          </option>
        ))}
      </Select>
    </>
  );
}
