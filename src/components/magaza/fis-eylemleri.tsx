"use client";

import { Ban, Loader2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useActionTransition } from "@/components/ui/action-error";
import { fieldControl } from "@/components/ui/form";
import { fisEylemHatasi, type FisEylemHatasi, type FisTuru } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { gecis, type BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { stokBelgesiniGeriCek, stokBelgesiniIptalEt } from "@/server/actions/stok-belgesi";

import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * Yetkilinin mal kabul ve stok çıkışı eylemleri (KP-49; yalnız `stok.onay`, sunucu da denetler): İptal (taslak) ve Geri çek
 * (tamamlandı, kasa uygulamadan önce; kasa uyguladıysa düğme yok). Her biri onay penceresiyle ve belgenin sürümüyle; nedeni
 * zorunlu, hazır nedenler tek dokunuş. Kural belgenin geçişlerinden (GECISLER)
 */

type Eylem = "iptal" | "geri_cek";

export function FisEylemleri({ tur, belgeId, surum, durum, dil, yer = "ekran" }: { tur: FisTuru; belgeId: number; surum: number; durum: BelgeDurumu; dil: SubeDili; yer?: "ekran" | "liste" }) {
  const fm = fisMetinleri(dil);
  const tm = fm.tur[tur];
  const om = onayMetinleri(dil);
  const router = useRouter();
  const [acik, setAcik] = useState<Eylem | null>(null);
  const [neden, setNeden] = useState("");
  const [hata, setHata] = useState<FisEylemHatasi | null>(null);
  const [bekliyor, basla] = useActionTransition();
  const eylemler = (["geri_cek", "iptal"] as const).filter((e) => gecis(e, tur, durum).ok);
  if (!eylemler.length) return null;

  const ac = (e: Eylem) => {
    setAcik(e);
    setNeden("");
    setHata(null);
  };
  const yap = () => {
    if (!acik) return;
    const e = acik;
    setHata(null);
    if (neden.trim().length < 3) {
      setHata({ kod: "neden_kisa" });
      return;
    }
    basla(async () => {
      try {
        const r = e === "iptal" ? await stokBelgesiniIptalEt(belgeId, neden.trim(), surum) : await stokBelgesiniGeriCek(belgeId, neden.trim(), surum);
        if (!r.ok) {
          setHata(fisEylemHatasi(r.error));
          return;
        }
        setAcik(null);
        router.refresh();
      } catch {
        setHata({ kod: "genel", metin: "" });
      }
    });
  };

  const boy = yer === "ekran" ? "lg" : "sm";
  const hazir = acik === "iptal" ? tm.hazirNedenler.iptal : acik === "geri_cek" ? tm.hazirNedenler.geriCek : [];

  return (
    <>
      <div className={cn("flex flex-wrap gap-2", yer === "ekran" && "max-sm:flex-col")} data-fis-eylemleri="">
        {eylemler.includes("geri_cek") ? (
          <Button variant="secondary" size={boy} onClick={() => ac("geri_cek")} data-eylem="geri_cek">
            <Undo2 size={16} aria-hidden="true" />
            {om.geriCek}
          </Button>
        ) : null}
        {eylemler.includes("iptal") ? (
          <Button variant="ghost" size={boy} className="text-bad" onClick={() => ac("iptal")} data-eylem="iptal">
            <Ban size={16} aria-hidden="true" />
            {tm.iptal}
          </Button>
        ) : null}
      </div>
      <Dialog
        open={acik != null}
        onClose={() => !bekliyor && setAcik(null)}
        title={acik === "iptal" ? tm.iptalBaslik : tm.geriCekBaslik}
        description={acik === "iptal" ? tm.iptalAciklama : tm.geriCekAciklama}
        closeLabel={om.kapat}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => setAcik(null)} disabled={bekliyor}>
              {om.vazgec}
            </Button>
            {hata?.kod === "belge_degisti" ? (
              <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                {om.yenidenYukle}
              </Button>
            ) : (
              <Button variant="danger" size="lg" onClick={yap} disabled={bekliyor} data-eylem-onay={acik ?? ""}>
                {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                {acik === "iptal" ? tm.iptal : om.geriCek}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3" lang={dil}>
          <label className="flex flex-col gap-1">
            <span className="text-[13px] font-medium text-ink-soft">{om.neden}</span>
            <input
              type="text"
              value={neden}
              maxLength={300}
              placeholder={om.nedenYerTutucu}
              onChange={(e) => setNeden(e.target.value)}
              className={cn(fieldControl, "h-11")}
              data-neden=""
              data-barkod-yok=""
              autoComplete="off"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {hazir.map((h) => (
              <Button key={h} variant={neden === h ? "primary" : "secondary"} size="sm" onClick={() => setNeden(h)}>
                {h}
              </Button>
            ))}
          </div>
          {hata ? (
            <Uyari ton="bad" alert>
              {hata.kod === "genel" && !hata.metin ? genelMetin(dil) : fm.hata(hata, tur)}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
