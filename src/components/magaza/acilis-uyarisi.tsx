"use client";

import { AlertTriangle, CalendarCheck, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { sayimEylemHatasi, type SayimEylemHatasi } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { stokSayiminiAcilisaCevir, stokSayiminiAcilisIsaretle } from "@/server/actions/stok-belgesi";

import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * Mağazada uygulanmış sayım yokken açılış sayımı olmayan sayımın uyarısı (yalnız `stok.onay`; docs/MAGAZA-STOK.md › Açılış
 * sayımı olmayan ilk sayım): sayılırken ve onaya gelince. `cevrilebilir` (sunucunun kuralı: tam sayım, Mağaza'da) ise "Açılış
 * sayımına çevir", onay penceresiyle ve belgenin sürümüyle. `isaret`: aynı kart, açılış sayımı olmayan mağazanın uygulanmış ilk
 * tam sayımında (yalnız yönetici) "Açılış sayımı olarak işaretle"
 */
export function AcilisUyarisi({ belgeId, surum, dil, cevrilebilir, isaret = false }: { belgeId: number; surum: number; dil: SubeDili; cevrilebilir: boolean; isaret?: boolean }) {
  const sm = sayimMetinleri(dil);
  const m = isaret ? sm.acilisIsareti : sm.acilisDegil;
  const om = onayMetinleri(dil);
  const router = useRouter();
  const [acik, setAcik] = useState(false);
  const [hata, setHata] = useState<SayimEylemHatasi | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const cevir = () => {
    setHata(yeniDeneme);
    basla(async () => {
      const r = await eylemSonucu(() => (isaret ? stokSayiminiAcilisIsaretle : stokSayiminiAcilisaCevir)(belgeId, surum), "kayit");
      if (!r.ok) {
        setHata(denemeHatasi(sayimEylemHatasi(r.error)));
        return;
      }
      setAcik(false);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink sm:flex-row sm:items-center sm:justify-between" data-acilis-uyarisi={isaret ? "isaret" : ""}>
      <p className="flex min-w-0 items-start gap-2">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{m.uyari}</span>
      </p>
      {cevrilebilir ? (
        <Button
          variant="secondary"
          size="lg"
          className="sm:shrink-0"
          onClick={() => {
            setHata(null);
            setAcik(true);
          }}
          data-acilisa-cevir=""
        >
          <CalendarCheck size={18} aria-hidden="true" />
          {m.cevir}
        </Button>
      ) : null}
      <Dialog
        open={acik}
        onClose={() => !bekliyor && setAcik(false)}
        title={m.baslik}
        description={m.aciklama}
        closeLabel={om.kapat}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => setAcik(false)} disabled={bekliyor}>
              {om.vazgec}
            </Button>
            {hata?.kod === "belge_degisti" || hata?.kod === "acilis_olmaz" ? (
              <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                {om.yenidenYukle}
              </Button>
            ) : (
              <Button variant="primary" size="lg" onClick={cevir} disabled={bekliyor} data-acilisa-cevir-onay="">
                {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                {bekliyor ? m.cevriliyor : m.cevir}
              </Button>
            )}
          </>
        }
      >
        <div lang={dil}>
          {hata ? (
            <Uyari ton="bad" alert>
              {hata.kod === "genel" && !hata.metin ? genelMetin(dil) : om.hata(hata)}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
