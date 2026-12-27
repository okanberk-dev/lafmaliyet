"use client";

import { Landmark } from "lucide-react";

import { useMetin } from "@/components/dil/dil-saglayici";
import { useSirketTipiFormu } from "@/components/panel/sirket-tipi-formu";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { kurumMu, type SirketAyari } from "@/lib/vergi/sirket";
import { sirketMetin } from "@/lib/vergi/sirket-metin";

import { ayarBolumuMetin } from "./sayfa-metin";
import { SectionCard } from "./section-card";

/**
 * Ayarlar › Şirket tipi (sade Vergi bölümü, 14 Aralık 2026; docs/VERGI.md): şahıs, limited ya da anonim; kurumda ilk kez
 * kuruluş sorusu ve kuruluş yılı. Firma geneli tek değer (şube başına değil). Vergi ekranının kâr vergisi ve geçici vergi
 * kartları buna göre hesaplanır; seçilmemişse rakam göstermez. Kayıt saveCompanyType (yalnız yönetici)
 */
export function SirketTipiCard({ saved, today }: { saved: SirketAyari; today: string }) {
  const { ad, secilmedi, kart: m } = useMetin(sirketMetin);
  const bolum = useMetin(ayarBolumuMetin);
  const f = useSirketTipiFormu(saved, today);
  const tip = saved.companyType ? ad[saved.companyType] : secilmedi;
  const summary = kurumMu(saved.companyType) && saved.firstActivity === "ilk" && saved.foundedYear ? m.ozet(tip, saved.foundedYear) : tip;
  return (
    <SectionCard
      id="sirket"
      icon={<Landmark />}
      title={bolum.sirket}
      summary={summary}
      dirty={f.dirty}
      description={m.aciklama}
      actions={
        f.dirty ? (
          <>
            <Button variant="ghost" onClick={f.reset} disabled={f.busy}>
              {m.vazgec}
            </Button>
            <Button onClick={f.save} disabled={f.busy || f.problem !== null}>
              {f.busy ? m.kaydediliyor : m.kaydet}
            </Button>
          </>
        ) : null
      }
    >
      <CardContent>{f.fields}</CardContent>
    </SectionCard>
  );
}
