"use client";

import { Archive, ArchiveRestore, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { eylemSonucu } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { magazaUrunuArsivle } from "@/server/actions/magaza-urun";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";
import { eslesmeyiBirak } from "./urun-eslesmesi";

/** Arşivle ya da arşivden al, onay penceresiyle (KP-23): ürünün açıldığı sürümle; arada değiştiyse yeniden yüklenir */
export function UrunArsivDugmesi({ subeId, id, rev, arsivde, dil }: { subeId: string; id: number; rev: number; arsivde: boolean; dil: SubeDili }) {
  const hataMetni = useHataMetni();
  const m = urunMetinleri(dil);
  const router = useRouter();
  const [acik, setAcik] = useState(false);
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState<{ metin: string; degisti: boolean } | null>(null);

  const yap = async () => {
    setBekliyor(true);
    setHata(yeniDeneme);
    try {
      const r = await eylemSonucu(() => magazaUrunuArsivle(subeId, id, !arsivde, rev), "kayit");
      if (!r.ok) {
        const degisti = "kod" in r && r.kod === "degisti";
        setHata(denemeHatasi({ metin: degisti ? m.degisti : hataMetni("metin" in r ? r.metin : r.error, dil), degisti }));
        return;
      }
      eslesmeyiBirak(id, r.eslesme);
      setAcik(false);
      router.refresh();
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <>
      <Button variant={arsivde ? "secondary" : "ghost"} size="lg" onClick={() => (setHata(null), setAcik(true))} data-arsiv-dugmesi={arsivde ? "geri" : "arsivle"}>
        {arsivde ? <ArchiveRestore size={18} aria-hidden="true" /> : <Archive size={18} aria-hidden="true" />}
        {arsivde ? m.arsivdenAl : m.arsivle}
      </Button>
      <Dialog
        open={acik}
        onClose={() => !bekliyor && setAcik(false)}
        title={arsivde ? m.arsivdenSoru : m.arsivSoru}
        description={arsivde ? m.arsivdenAciklama : m.arsivAciklama}
        closeLabel={m.kapat}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => setAcik(false)} disabled={bekliyor} data-autofocus="">
              {m.vazgec}
            </Button>
            {hata?.degisti ? (
              <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                {m.yenidenYukle}
              </Button>
            ) : (
              <Button variant={arsivde ? "primary" : "danger"} size="lg" onClick={yap} disabled={bekliyor} data-arsiv-onay="">
                {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                {arsivde ? m.arsivdenAl : m.arsivle}
              </Button>
            )}
          </>
        }
      >
        <div lang={dil}>
          {hata ? (
            <Uyari ton="bad" alert>
              {hata.metin}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
