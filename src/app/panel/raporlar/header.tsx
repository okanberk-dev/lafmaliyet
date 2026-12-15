import type { ReactNode } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import type { Role } from "@/lib/constants";
import type { SubeTipi } from "@/lib/sube-tipi";

/**
 * Raporlar'ın ortak başlığı (docs/RAPORLAR.md): sekmeler kenar çubuğunun Raporlar grubundan türer (SECTION_TABS.raporlar;
 * Şube karşılaştırma · İşçilik / ciro · Kaçak raporu · Kayıp önleme). Yöneticinin; müdür yalnız İşçilik / ciro'yu kendi
 * şubesiyle açar (sekmeler rolüne göre süzülür, tek sekme kalınca çizilmez). `role` zorunlu (varsayılanı yok): iki rolün
 * açtığı ekranın yükleme iskeleti en dar rolü verir. Varsayılan "yönetici" iken İşçilik / ciro yüklenirken müdür
 * yöneticinin sekmelerini görüyordu
 */
export function ReportHeader({
  path,
  title,
  description,
  more,
  actions,
  role,
  tip,
  para,
}: {
  path: string;
  title: string;
  description: string;
  more?: string;
  actions?: ReactNode;
  role: Role;
  /** Seçili şubenin tipi (KP-10): perakende şubede Kaçak raporu sekmesi yok; yükleme iskeletinde verilmez */
  tip?: SubeTipi | null;
  /**
   * Seçili şubenin para birimi (P10b): yabancı para birimli şubede Şube karşılaştırma, İşçilik / ciro ve Kaçak raporu
   * (para birimine bağlı ekranlar) sekmesi yok, Kayıp önleme tek kalınca sekme çizilmez. Yalnız şubenin para biriminde
   * açık ekran (Kayıp önleme) verir; para birimine bağlı ekranlar zaten Türk lirasında açılır
   */
  para?: string | null;
}) {
  return (
    <PageHeader
      path={path}
      role={role}
      title={title}
      description={description}
      more={more}
      actions={actions}
      tabs={<SectionTabs section="raporlar" current={path} role={role} tip={tip} para={para} />}
    />
  );
}
