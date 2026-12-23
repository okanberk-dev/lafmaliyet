import { CalendarClock, CircleSlash, MicVocal, ShoppingBag, TimerOff, UsersRound } from "lucide-react";

import { ActivityItem, ActivityList } from "@/components/ui/activity";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { PastelTone } from "@/components/ui/icon-tile";
import { bugunMetin } from "@/lib/bugun-metin";
import type { Dil } from "@/lib/dil";

import type { CafeLine } from "./logic";

/** Satırın ikonu ve karo rengi (ActivityItem: 0 yeşil, 1 turuncu, 2 mavi, 3 kırmızı, 4 mor) */
function look(line: CafeLine): { icon: React.ReactNode; tone: PastelTone } {
  if (line.tone === "warn") return { icon: <TimerOff />, tone: 3 };
  switch (line.key) {
    case "oda":
      return { icon: <MicVocal />, tone: 0 };
    case "karaoke":
      return { icon: <MicVocal />, tone: 4 };
    case "siradaki":
      return { icon: <CalendarClock />, tone: 2 };
    case "siparis":
      return { icon: <ShoppingBag />, tone: 1 };
    case "tukendi":
      return { icon: <CircleSlash />, tone: 3 };
    // Bugünün vardiyası (docs/VARDIYA.md): Vardiya ekranına götürür
    case "vardiya":
      return { icon: <UsersRound />, tone: 2 };
  }
}

/**
 * Bugün · "Bugün kafede": karaoke odası (süren oturum, günün rezervasyonları, sıradaki), açık uygulama siparişleri, tükenen
 * ürünler ve bugünün vardiyası. (Satış tahmininin yoğunluk ve tatlı satırları 4 Kasım 2026'da tahminle birlikte kalktı.)
 * Statik özet: sayaç, alarm ve siparişin aşaması bar ekranında kalır; satırlar oraya (ya da satırın kendi adresine,
 * ör. Tükenenler) götürür. Tutar yok. Karaoke seçili şubede kullanılmıyorsa (şube özelliği) bar ekranı Siparişler
 * (`barHref`).
 */
export function TodayCafe({ lines, barHref = "/panel/karaoke", dil = "tr" }: { lines: CafeLine[]; barHref?: string; dil?: Dil }) {
  const m = bugunMetin(dil);
  return (
    <Card>
      <CardHeader
        icon={<MicVocal />}
        title={m.bugunKafede}
        actions={
          <ButtonLink href={barHref} variant="secondary" size="sm" className="pointer-coarse:h-11">
            {m.barEkrani}
          </ButtonLink>
        }
      />
      <CardContent className="px-3 sm:px-5">
        <ActivityList>
          {lines.map((l) => {
            const { icon, tone } = look(l);
            return (
              <ActivityItem
                key={l.key}
                icon={icon}
                tone={tone}
                title={l.text}
                href={l.href ?? barHref}
                dot={l.tone === "warn" ? "danger" : undefined}
                wrap
              />
            );
          })}
        </ActivityList>
      </CardContent>
    </Card>
  );
}
