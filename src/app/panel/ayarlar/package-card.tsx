import { FileArchive } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { businessDate } from "@/lib/cash-report";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { monthTitle, prevMonth } from "@/lib/closed-period";
import type { Dil } from "@/lib/dil";
import { selectedBranchRow } from "@/server/branch-scope";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";

import { PackageDownload } from "./package-download";
import { paketMetin } from "./paket-metin";
import { SectionCard } from "./section-card";

/** Seçilebilen aylar: geçen aydan geriye 12 ay */
const MONTHS = 12;

/**
 * Ayarlar › Muhasebe paketi (docs/MUHASEBE-PAKETI.md): ayın faturaları, harcamaları, kasa raporları, yazarkasa Z KDV
 * dökümü ve sabit giderleri tek .xlsx'te; yönetici istediği ayı indirir. Muhasebeciye e-postayla gönderim (alıcılar,
 * ay kapanınca kendiliğinden, "Şimdi gönder") 4 Aralık 2026'da kaldırıldı (sahibin kararı: "Sistemi muhasebeciye vermek
 * istemiyorum"); eski ayar satırı silinmedi, okunmuyor.
 */
export async function PackageCard({ dil = "tr" }: { dil?: Dil }) {
  const metin = paketMetin(dil);
  const branch = await selectedBranchRow();
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): paket kendi şubelerinin; tek şubesi varsa ikinci bağlantı yok
  const kisi = kapsamliKisiOf();
  const butunAdi = kisi ? (kisi.subeKapsami!.length > 1 ? metin.subelerimin : null) : metin.butunSubeler;
  const kapsam = !branch ? (kisi ? metin.kapsam.kendi : metin.kapsam.butun) : kisi ? metin.kapsam.sube(branch.name) : metin.kapsam.subeVeButun(branch.name);
  const months: { month: string; title: string }[] = [];
  let m = prevMonth(businessDate().slice(0, 7));
  for (let i = 0; i < MONTHS; i++, m = prevMonth(m)) months.push({ month: m, title: monthTitle(m, dil) });
  return (
    <SectionCard
      id="muhasebe"
      icon={<FileArchive />}
      title={metin.baslik}
      summary={metin.ozet}
      description={metin.aciklama(kapsam)}
    >
      <CardContent>
        {/* Başka para birimli şubede o şubenin paketi kapalı (P6): bağlantı yerine metin, bütün şubelerin paketi açık */}
        <PackageDownload months={months} butunAdi={butunAdi} branch={branch ? { id: branch.id, name: branch.name } : null} kapali={branch ? yabanciKapsamKapali("dosya:/api/muhasebe/paket", branch.id, [branch], dil) : null} />
      </CardContent>
    </SectionCard>
  );
}
