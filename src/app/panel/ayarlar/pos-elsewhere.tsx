import type { ReactNode } from "react";

import { ButtonLink } from "@/components/ui/button";
import { BRANCH_PARAM } from "@/lib/branches";
import { asilposDurumMetin } from "@/lib/asilpos/durum-metin";
import type { Dil } from "@/lib/dil";
import { posElsewhereText } from "@/lib/pos-cards";

import { SectionCard } from "./section-card";
import type { SettingsSectionId } from "./sections";

/**
 * Seçili şubede kullanılmayan kasa sisteminin kartı (Ayarlar › AsilPOS; şube kapsamı C P2-2): kapalıyken tek
 * satır "Bu şubede kullanılmıyor", açılınca sistemin hangi şubenin kasası olduğu ve o şubeyi seçtiren bağlantı
 * (`?sube=`, seçici çereze benimsetir; bölüm adresle açılır). Veri okunmaz: kartın durumu o şube seçiliyken görünür.
 * Sunucu bileşeni; düğmeler bağlantıdır (44 px).
 */
export function PosElsewhereCard({
  id,
  icon,
  title,
  system,
  users,
  dil,
}: {
  id: Extract<SettingsSectionId, "asilpos">;
  icon: ReactNode;
  title: string;
  /** Metindeki adı: "AsilPOS" */
  system: string;
  /** Sistemin kullanıldığı şubeler */
  users: readonly { id: string; name: string }[];
  dil: Dil;
}) {
  const m = asilposDurumMetin(dil).baskaSubede;
  return (
    <SectionCard
      id={id}
      icon={icon}
      title={title}
      summary={m.ozet}
      description={`${m.ozet}. ${posElsewhereText(system, users, dil)}`}
      actions={users.map((b) => (
        <ButtonLink key={b.id} href={`/panel/ayarlar?${BRANCH_PARAM}=${encodeURIComponent(b.id)}#${id}`} variant="secondary" className="min-h-11">
          {m.git(b.name)}
        </ButtonLink>
      ))}
    />
  );
}
