"use client";

import { SunMoon } from "lucide-react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ThemeChoice, themePrefLabel, useThemePref } from "@/components/panel/theme-choice";
import { CardContent } from "@/components/ui/card";

import { ayarlarMetin } from "./sayfa-metin";
import { SectionCard } from "./section-card";

/**
 * Görünüm: açık / koyu tema (docs/KOYU-TEMA.md). Seçim bu tarayıcıda saklanır, hesaba bağlı değildir; profil
 * menüsünde de aynı seçici var. Veriye ve hesaplara dokunmaz.
 */
export function AppearanceCard() {
  const pref = useThemePref();
  const dil = useDil();
  const m = useMetin(ayarlarMetin).gorunum;
  return (
    <SectionCard
      id="gorunum"
      icon={<SunMoon />}
      title={m.baslik}
      summary={themePrefLabel(pref, dil)}
      description={m.aciklama}
    >
      <CardContent>
        <ThemeChoice className="max-w-md bg-panel-deep/60 dark:bg-surface" />
      </CardContent>
    </SectionCard>
  );
}
