import type { ReactNode } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs, SectionTabsSkeleton } from "@/components/panel/section-tabs";
import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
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
  yukleniyor = false,
  toplam,
  dil,
}: {
  path: string;
  title: string;
  description: string;
  more?: string;
  actions?: ReactNode;
  role: Role;
  /**
   * Seçili şubenin tipi (KP-10; yükleme iskeletinde verilmez): para biriminin sınıfına girer (PN13: Kaçak raporu yabancı
   * para birimli mağazada açık, kafede kapalı)
   */
  tip?: SubeTipi | null;
  /**
   * Seçili şubenin para birimi (P10b): yabancı para birimli şubede Şube karşılaştırma ve İşçilik / ciro (para birimine
   * bağlı ekranlar) sekmesi yok, Kaçak raporu yalnız mağazada var (PN13), Kayıp önleme tek kalınca sekme çizilmez. Yalnız
   * şubenin para biriminde açık ekran (Kayıp önleme, mağazada Kaçak raporu) verir; para birimine bağlı ekranlar zaten Türk
   * lirasında açılır
   */
  para?: string | null;
  /**
   * Yükleme iskeleti (şubenin tipi ve para birimi bilinmez): sekme yerine aynı boyda iskelet (SectionTabsSkeleton; PN13
   * artığı: Kaçak raporu mağazada da açık, tipsiz sekmeler orada bir an kafenin dört sekmesini gösteriyordu)
   */
  yukleniyor?: boolean;
  /** Rapor "Tümü"de toplam gösterir: toplama girmeyen şubelerin satırı (toplamda-yok.tsx); yükleme iskeletinde verilmez */
  toplam?: ReactNode;
  /** Bağlam satırının ve sekmelerin dili (mağazanın raporu: mağaza ekranlarının dili); verilmezse Türkçe */
  dil?: Dil;
}) {
  return (
    <PageHeader
      path={path}
      role={role}
      dil={dil}
      title={title}
      description={description}
      more={more}
      actions={actions}
      toplam={toplam}
      tabs={yukleniyor ? <SectionTabsSkeleton /> : <SectionTabs section="raporlar" current={path} role={role} tip={tip} para={para} dil={dil} />}
    />
  );
}
