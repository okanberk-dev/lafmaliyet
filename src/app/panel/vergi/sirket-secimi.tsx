"use client";

import { Landmark } from "lucide-react";

import { useSirketTipiFormu } from "@/components/panel/sirket-tipi-formu";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { SirketAyari } from "@/lib/vergi/sirket";

/**
 * Vergi ekranında şirket tipi seçilmemişken en üstteki kutu: Ayarlar › Şirket tipi'yle aynı seçim ve aynı kayıt
 * (useSirketTipiFormu). Kaydedince kâr vergisi ve geçici vergi kartları rakamlarıyla gelir; kutu kalkar
 */
export function SirketSecimi({ saved, today }: { saved: SirketAyari; today: string }) {
  const f = useSirketTipiFormu(saved, today);
  return (
    <Card id="sirket-sec" className="@container scroll-mt-20">
      <CardHeader
        icon={<Landmark />}
        title="Şirket tipini seçin"
        description="Kâr vergisi ve geçici vergi şirket tipine göre hesaplanır. Seçim Ayarlar › Şirket tipi'nde de durur."
      />
      <CardContent className="space-y-4">
        {f.fields}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {f.dirty ? (
            <Button variant="ghost" onClick={f.reset} disabled={f.busy}>
              Vazgeç
            </Button>
          ) : null}
          <Button onClick={f.save} disabled={!f.dirty || f.busy || f.problem !== null}>
            {f.busy ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
