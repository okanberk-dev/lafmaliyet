"use client";

import { ArchiveRestore, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { SILINENLER_GUN } from "@/lib/perakende/sayim-silme";
import { sayimSilmeMetinleri } from "@/lib/perakende/sayim-silme-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { stokSayiminiGeriAl, stokSayiminiSil } from "@/server/actions/stok-belgesi";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/*
 * Asıl yöneticinin sayım silmesi (docs/MAGAZA-STOK.md › Sayımı silme): biten sayımın satırında "Sil", listenin altındaki
 * Silinenler'de "Geri al". Düğmeyi yalnız asıl yöneticiye sayfa koyar, sunucu yeniden denetler
 */

/** Biten sayımın "Sil" düğmesi, onay penceresiyle: stoğun değişmediği ve ne kadar süre geri alınabildiği yazar. `engel`: silinemiyorsa nedeni, onay düğmesi çıkmaz */
export function SayimSil({ belgeId, uygulandi, engel, dil }: { belgeId: number; /** Kasa uyguladı: farkı stokta kalır */ uygulandi: boolean; engel?: string; dil: SubeDili }) {
  const m = sayimSilmeMetinleri(dil);
  const om = onayMetinleri(dil);
  const ad = sayimMetinleri(dil).belgeAdi(belgeId);
  const hataMetni = useHataMetni();
  const router = useRouter();
  const [acik, setAcik] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const sil = () => {
    setHata(yeniDeneme);
    basla(async () => {
      const r = await eylemSonucu(() => stokSayiminiSil(belgeId, uygulandi), "kayit");
      if (!r.ok) {
        setHata(denemeHatasi(hataMetni(r.error, dil)));
        // Durumu değişmiş olabilir: pencere yeni durumu yazsın
        router.refresh();
        return;
      }
      setAcik(false);
      toast.success(m.silindi(ad));
      router.refresh();
    });
  };

  return (
    <>
      <Button variant="ghost" size="sm" className="text-bad" onClick={() => (setHata(null), setAcik(true))} aria-label={m.silEtiket(ad)} data-sayim-sil={belgeId}>
        <Trash2 size={16} aria-hidden="true" />
        {m.sil}
      </Button>
      <Dialog
        open={acik}
        onClose={() => !bekliyor && setAcik(false)}
        title={engel ? m.silinmez(ad) : m.baslik(ad)}
        closeLabel={om.kapat}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => setAcik(false)} disabled={bekliyor} data-autofocus="">
              {engel ? om.kapat : om.vazgec}
            </Button>
            {engel ? null : (
              <Button variant="danger" size="lg" onClick={sil} disabled={bekliyor} data-sayim-sil-onay="">
                {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                {m.sil}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm text-ink" lang={dil}>
          {engel ? (
            <p data-sayim-sil-engeli="">{engel}</p>
          ) : (
            <>
              <p>{uygulandi ? m.uygulandi : m.uygulanmadi}</p>
              <p className="text-ink-mute">{m.sure(SILINENLER_GUN)}</p>
            </>
          )}
          {hata ? (
            <Uyari ton="bad" alert>
              {hata}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}

/** Silinenler satırının "Geri al" düğmesi: hiçbir şey silmez, onay sorulmaz */
export function SayimGeriAl({ belgeId, dil }: { belgeId: number; dil: SubeDili }) {
  const m = sayimSilmeMetinleri(dil);
  const ad = sayimMetinleri(dil).belgeAdi(belgeId);
  const hataMetni = useHataMetni();
  const router = useRouter();
  const [hata, setHata] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const geriAl = () => {
    setHata(yeniDeneme);
    basla(async () => {
      const r = await eylemSonucu(() => stokSayiminiGeriAl(belgeId), "kayit");
      if (!r.ok) return void setHata(denemeHatasi(hataMetni(r.error, dil)));
      toast.success(m.alindi(ad));
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="secondary" size="sm" onClick={geriAl} disabled={bekliyor} aria-label={m.geriAlEtiket(ad)} data-sayim-geri-al={belgeId}>
        {bekliyor ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ArchiveRestore size={16} aria-hidden="true" />}
        {m.geriAl}
      </Button>
      {hata ? (
        <Uyari ton="bad" alert>
          {hata}
        </Uyari>
      ) : null}
    </div>
  );
}
