import { Skeleton } from "@/components/ui/misc";
import { SegmentedLinks } from "@/components/ui/segmented";
import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import type { SubeTipi } from "@/lib/sube-tipi";

import { kabukMetin } from "./kabuk-metin";
import { navAdi, sectionTabsFor, type SECTION_TABS } from "./nav";

/**
 * Aynı menü öğesinin altındaki ekranlar arasında sekme (Giderler ↔ Personel, Sayım ↔ Zayi & ikram ↔ Tutarlılık).
 * `current` o sayfanın adresidir; sayfa bunu kendisi verir, böylece bileşen sunucuda kalır. `role` kişinin açabildiği
 * sekmeleri seçer (personel Tutarlılık'ı görmez); `tip` seçili şubenin tipi (KP-10; içerik yüklenince sayfa verir): tipinde
 * kapalı ekranın sekmesi yok (yabancı şubede Maaşlar ve Nakit planı, perakendede Sayım, Tutarlılık ve Kaçak). `para`
 * seçili şubenin para birimi (P3; src/lib/ekran-para.ts): para biriminde kapalı ekranın sekmesi yok; şubenin para
 * biriminde açık sayfa (parasız ya da hazır) bunu verir. Tek sekme kalırsa hiçbir şey çizilmez.
 */
export function SectionTabs({ section, current, role, tip, para, dil = "tr" }: { section: keyof typeof SECTION_TABS; current: string; role: Role; tip?: SubeTipi | null; para?: string | null; dil?: Dil }) {
  const tabs = sectionTabsFor(section, role, tip, para);
  if (!tabs.length) return null;
  return <SegmentedLinks label={kabukMetin(dil).bolumSekmeleri} value={current} options={tabs.map((t) => ({ value: t.href, label: navAdi(t.label, dil), href: t.href }))} />;
}

/**
 * Sekme satırının yükleme iskeleti (P3 artığı): iskelet seçili şubenin tipini ve para birimini bilmez; tipsiz çizilen
 * sekmeler Kenya şubesinde ve mağazada bir an kapalı ekranları gösteriyordu. Sekme yerine aynı boyda gri hap: kafede
 * (Sayım · Zayi & ikram) içerik gelince sekmeler aynı yere oturur, satır kaymaz; sekmesiz şubede içerikle kalkar
 */
export function SectionTabsSkeleton() {
  return <Skeleton className="h-10 w-48 max-w-full rounded-full pointer-coarse:h-[52px]" />;
}
