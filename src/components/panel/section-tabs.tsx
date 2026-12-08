import { SegmentedLinks } from "@/components/ui/segmented";
import type { Role } from "@/lib/constants";
import type { SubeTipi } from "@/lib/sube-tipi";

import { sectionTabsFor, type SECTION_TABS } from "./nav";

/**
 * Aynı menü öğesinin altındaki ekranlar arasında sekme (Giderler ↔ Personel, Sayım ↔ Zayi & ikram ↔ Tutarlılık).
 * `current` o sayfanın adresidir; sayfa bunu kendisi verir, böylece bileşen sunucuda kalır. `role` kişinin açabildiği
 * sekmeleri seçer (personel Tutarlılık'ı görmez); `tip` seçili şubenin tipi (KP-10; içerik yüklenince sayfa verir): tipinde
 * kapalı ekranın sekmesi yok (yabancı şubede Maaşlar ve Nakit planı, perakendede Sayım, Tutarlılık ve Kaçak). Tek sekme
 * kalırsa hiçbir şey çizilmez.
 */
export function SectionTabs({ section, current, role, tip }: { section: keyof typeof SECTION_TABS; current: string; role: Role; tip?: SubeTipi | null }) {
  const tabs = sectionTabsFor(section, role, tip);
  if (!tabs.length) return null;
  return <SegmentedLinks label="Bölüm sekmeleri" value={current} options={tabs.map((t) => ({ value: t.href, label: t.label, href: t.href }))} />;
}
