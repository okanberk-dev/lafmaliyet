import { SegmentedLinks } from "@/components/ui/segmented";
import { istekDili } from "@/server/dil";

import { kontrolMetin } from "./kontrol-metin";

/**
 * Kontrol listesi sekmeleri: yöneticide Bugün · Geçmiş · Listeler, personelde Bugün · Geçmiş (son 7 gün; dalga 10
 * §2.5). SECTION_TABS'te değil: Kontrol listeleri menünün üst düzey öğesi, Yardım'ın sekme yolu iki düzeyli bir menü
 * öğesi ister (tests/yardim.test.ts).
 */
const kontrolTabs = (m: typeof kontrolMetin.tr) => [
  { href: "/panel/kontrol", label: m.bugun },
  { href: "/panel/kontrol/gecmis", label: m.gecmis },
  { href: "/panel/kontrol/duzenle", label: m.listeler },
] as const;

export async function KontrolTabs({ current, role }: { current: ReturnType<typeof kontrolTabs>[number]["href"]; role: "admin" | "staff" }) {
  const dil = await istekDili();
  const m = kontrolMetin(dil);
  const KONTROL_TABS = kontrolTabs(m);
  // yönetici-kapsamı: sube sekme rolün
  const tabs = role === "admin" ? KONTROL_TABS : KONTROL_TABS.filter((t) => t.href !== "/panel/kontrol/duzenle");
  return <SegmentedLinks label={m.kontrolListeleriSekmeleri} value={current} options={tabs.map((t) => ({ value: t.href, label: t.label, href: t.href }))} />;
}
