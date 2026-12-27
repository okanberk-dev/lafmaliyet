import { Building2, ChevronRight } from "lucide-react";

import { ButtonLink } from "@/components/ui/button";
import { hasFeature, offFeatureLabels } from "@/lib/branch-features";
import { CALENDAR_GROUP, CASH_REPORT_GROUP, COMMISSION_GROUP, PARASUT_GROUP } from "@/lib/branch-settings/groups";
import { settingMode, type SettingMode } from "@/lib/branch-settings/rules";
import { tillBranches } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { ayarKartiTipteAcik } from "@/lib/sube-tipi";
import { currentBranchScope } from "@/server/branch-scope";
import { settingLinks } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { ayarBagiMetni } from "@/server/kapsam-kosulu";

import { ayarlarMetin } from "./sayfa-metin";
import { SectionCard } from "./section-card";

/**
 * Şube başına ayarlara ve şube özelliklerine giriş (docs/SUBE.md › Şube başına ayarlar, Şube özellikleri): ayarların ve
 * özellik anahtarlarının kendisi Şube ayarları ekranında (/panel/subeler/[id]). Tek şube seçiliyken doğrudan o şubenin
 * ekranı, "Tümü"de şube listesi açılır (her satırda "Kendi ayarı / Tuzla ile aynı"). Özet satırı karaokenin şubesini ve
 * kullanılmayan özellikleri de söyler. Telefonda öteki bölümlerle aynı satır, dokununca ekran açılır.
 */
export async function BranchSettingsLinkCard({ dil }: { dil: Dil }) {
  const { subeAyarlari: m } = ayarlarMetin(dil);
  const [scope, branches, links, parasutLinks, commissionLinks, calendarLinks] = await Promise.all([
    currentBranchScope(),
    listBranches(),
    settingLinks(CASH_REPORT_GROUP.id),
    settingLinks(PARASUT_GROUP.id),
    settingLinks(COMMISSION_GROUP.id),
    settingLinks(CALENDAR_GROUP.id),
  ]);
  const tills = tillBranches(branches);
  const selected = tills.find((b) => b.id === scope) ?? (tills.length === 1 ? tills[0] : null);
  const href = selected ? `/panel/subeler/${encodeURIComponent(selected.id)}` : "/panel/subeler";
  // Şube özellikleri (docs/SUBE.md › Şube özellikleri): karaoke hangi şubede, hangi özellik kullanılmıyor
  const features = (b: (typeof tills)[number]) => {
    const off = offFeatureLabels(b, dil);
    return [hasFeature(b, "karaoke") ? m.karaoke : null, off.length ? m.kullanilmiyor(off) : null].filter(Boolean).join(", ");
  };
  // Bağlar şube adıyla, adın büyük harfi korunur: "rapor alıcıları Tuzla ile aynı, Paraşüt Tuzla ile aynı"
  const linkText = (what: string, own: string, mode: SettingMode) => m.bag(what, mode.kind === "own" ? own : ayarBagiMetni(mode, branches, dil));
  const line = (b: (typeof tills)[number]) =>
    [
      linkText(m.raporAlicilari, m.kendi, settingMode(CASH_REPORT_GROUP, b, links)),
      // Paraşüt yalnız Türkiye şubesinde, komisyon yalnız Türkiye kafesinde (Şube ayarları'nın kartlarıyla aynı koşul)
      ayarKartiTipteAcik("parasut", b) ? linkText(m.parasut, m.kendiHesabi, settingMode(PARASUT_GROUP, b, parasutLinks)) : null,
      // Tek kasada "aynı" yok: komisyon ve takvim satırı yalnız birden çok kasada (yoksa her şey "kendi")
      tills.length > 1 && ayarKartiTipteAcik("komisyon", b) ? linkText(m.komisyon, m.kendi, settingMode(COMMISSION_GROUP, b, commissionLinks)) : null,
      tills.length > 1 ? linkText(m.takvim, m.kendi, settingMode(CALENDAR_GROUP, b, calendarLinks)) : null,
      features(b),
    ]
      .filter(Boolean)
      .join(", ");
  const summary = selected ? `${selected.name} · ${line(selected)}` : tills.map((b) => `${b.name}: ${line(b)}`).join(" · ");
  return (
    <SectionCard
      id="sube-ayarlari"
      href={href}
      icon={<Building2 />}
      title={m.baslik}
      summary={summary}
      description={m.aciklama}
      actions={
        <ButtonLink href={href} variant="dark">
          {selected ? m.ayarlari(selected.name) : m.subeleriAc} <ChevronRight size={16} />
        </ButtonLink>
      }
    />
  );
}
