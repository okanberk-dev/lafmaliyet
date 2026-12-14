"use client";

import { Landmark } from "lucide-react";

import { useSirketTipiFormu } from "@/components/panel/sirket-tipi-formu";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { kurumMu, SECILMEDI, SIRKET_TIPI_ADLARI, type SirketAyari } from "@/lib/vergi/sirket";

import { SectionCard } from "./section-card";

/**
 * Ayarlar › Şirket tipi (sade Vergi bölümü, 14 Aralık 2026; docs/VERGI.md): şahıs, limited ya da anonim; kurumda ilk kez
 * kuruluş sorusu ve kuruluş yılı. Firma geneli tek değer (şube başına değil). Vergi ekranının kâr vergisi ve geçici vergi
 * kartları buna göre hesaplanır; seçilmemişse rakam göstermez. Kayıt saveCompanyType (yalnız yönetici)
 */
export function SirketTipiCard({ saved, today }: { saved: SirketAyari; today: string }) {
  const f = useSirketTipiFormu(saved, today);
  const tip = saved.companyType ? SIRKET_TIPI_ADLARI[saved.companyType] : SECILMEDI;
  const summary = kurumMu(saved.companyType) && saved.firstActivity === "ilk" && saved.foundedYear ? `${tip} · kuruluş ${saved.foundedYear}` : tip;
  return (
    <SectionCard
      id="sirket"
      icon={<Landmark />}
      title="Şirket tipi"
      summary={summary}
      dirty={f.dirty}
      description="Vergi ekranının kâr vergisi ve geçici vergi kartları buna göre hesaplanır; firma geneli, bütün şubeler aynı."
      actions={
        f.dirty ? (
          <>
            <Button variant="ghost" onClick={f.reset} disabled={f.busy}>
              Vazgeç
            </Button>
            <Button onClick={f.save} disabled={f.busy || f.problem !== null}>
              {f.busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        ) : null
      }
    >
      <CardContent>{f.fields}</CardContent>
    </SectionCard>
  );
}
