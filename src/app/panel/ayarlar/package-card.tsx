import { FileArchive } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { businessDate } from "@/lib/cash-report";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { monthTitle, prevMonth } from "@/lib/closed-period";
import { SUBELERIMIN_HEPSI } from "@/lib/yonetici-kapsami";
import { selectedBranchRow } from "@/server/branch-scope";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";

import { PackageDownload } from "./package-download";
import { SectionCard } from "./section-card";

/** Seçilebilen aylar: geçen aydan geriye 12 ay */
const MONTHS = 12;

/**
 * Ayarlar › Muhasebe paketi (docs/MUHASEBE-PAKETI.md): ayın faturaları, harcamaları, kasa raporları, yazarkasa Z KDV
 * dökümü ve sabit giderleri tek .xlsx'te; yönetici istediği ayı indirir. Muhasebeciye e-postayla gönderim (alıcılar,
 * ay kapanınca kendiliğinden, "Şimdi gönder") 4 Aralık 2026'da kaldırıldı (sahibin kararı: "Sistemi muhasebeciye vermek
 * istemiyorum"); eski ayar satırı silinmedi, okunmuyor.
 */
export async function PackageCard() {
  const branch = await selectedBranchRow();
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): paket kendi şubelerinin; tek şubesi varsa ikinci bağlantı yok
  const kisi = kapsamliKisiOf();
  const butunAdi = kisi ? (kisi.subeKapsami!.length > 1 ? SUBELERIMIN_HEPSI : null) : "Bütün şubeler";
  const kapsam = !branch ? (kisi ? ", şubelerinizin hepsi." : ", bütün şubeler.") : kisi ? `: ${branch.name} şubesinin paketi.` : `: ${branch.name} seçiliyken ${branch.name} şubesinin paketi (KDV beyanı için bütün şubeler), yanında bütün şubeler.`;
  const months: { month: string; title: string }[] = [];
  let m = prevMonth(businessDate().slice(0, 7));
  for (let i = 0; i < MONTHS; i++, m = prevMonth(m)) months.push({ month: m, title: monthTitle(m) });
  return (
    <SectionCard
      id="muhasebe"
      icon={<FileArchive />}
      title="Muhasebe paketi"
      summary="İstediğiniz ayı indirin"
      description={`Ayın faturaları, harcamaları, kasa raporları, yazarkasa Z'lerinin KDV dökümü ve sabit giderleri tek çalışma kitabında (.xlsx)${kapsam} E-postayla kimseye gönderilmez.`}
    >
      <CardContent>
        {/* Başka para birimli şubede o şubenin paketi kapalı (P6): bağlantı yerine metin, bütün şubelerin paketi açık */}
        <PackageDownload months={months} butunAdi={butunAdi} branch={branch ? { id: branch.id, name: branch.name } : null} kapali={branch ? yabanciKapsamKapali("dosya:/api/muhasebe/paket", branch.id, [branch]) : null} />
      </CardContent>
    </SectionCard>
  );
}
