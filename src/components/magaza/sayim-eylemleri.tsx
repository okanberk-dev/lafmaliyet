"use client";

import { Ban, Loader2, RotateCcw, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { fieldControl } from "@/components/ui/form";
import { sayimEylemHatasi, sayimEylemleriOf, type SayimEylemHatasi, type YetkiliEylem as Eylem } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import type { BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { stokBelgesiniGeriCek, stokBelgesiniIptalEt, stokIptalOzeti, stokSaymayaDevam } from "@/server/actions/stok-belgesi";
import type { OkutmaOzeti } from "@/lib/perakende/sayilmayan-satir";

import { IptalOkutmaUyarisi } from "./iptal-okutma-uyarisi";
import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * Yetkilinin sayım eylemleri (KP-48b; yalnız `stok.onay`, sunucu da denetler): Saymaya devam (kasada, incelemede), İptal
 * (sayılıyor, kasada, incelemede) ve Geri çek (onaylandı, kasa uygulamadan önce). Her biri onay penceresiyle ve belgenin
 * sürümüyle; iptalin ve geri çekmenin nedeni zorunlu (sözleşme: ikisi de nedenlidir), hazır nedenler tek dokunuş. İptal penceresi açılınca
 * sayımda okutulan ürün ve adet okunur ve stoğa girmeyecekleri yazılır; okunamazsa pencere onsuz çalışır
 */

export function SayimEylemleri({ belgeId, surum, durum, dil, yer = "ekran", yalniz, toplama = false }: { belgeId: number; surum: number; durum: BelgeDurumu; dil: SubeDili; yer?: "ekran" | "liste"; /** Yalnız bu eylem (uyarının içinde) */ yalniz?: Eylem; /** Önceki sayımların toplaması: saymaya devam edilmez */ toplama?: boolean }) {
  const om = onayMetinleri(dil);
  const router = useRouter();
  const [acik, setAcik] = useState<Eylem | null>(null);
  const [neden, setNeden] = useState("");
  const [hata, setHata] = useState<SayimEylemHatasi | null>(null);
  /** İptal penceresinin sayıları; undefined: okunuyor */
  const [okutulan, setOkutulan] = useState<OkutmaOzeti | null | undefined>(null);
  const [bekliyor, basla] = useActionTransition();
  const eylemler = sayimEylemleriOf(durum).filter((e) => (!yalniz || e === yalniz) && !(toplama && e === "devam"));
  if (!eylemler.length) return null;

  const ac = (e: Eylem) => {
    setAcik(e);
    setNeden("");
    setHata(null);
    // Toplama belgesinde okutma yoktur
    if (e !== "iptal" || toplama) return;
    setOkutulan(undefined);
    stokIptalOzeti(belgeId).then(
      (r) => setOkutulan(r.ok ? r.data : null),
      () => setOkutulan(null),
    );
  };
  const yap = () => {
    if (!acik) return;
    const e = acik;
    setHata(yeniDeneme);
    if (e !== "devam" && neden.trim().length < 3) {
      setHata({ kod: "neden_kisa" });
      return;
    }
    basla(async () => {
      const r = await eylemSonucu(() => (e === "devam" ? stokSaymayaDevam(belgeId, surum) : e === "iptal" ? stokBelgesiniIptalEt(belgeId, neden.trim(), surum) : stokBelgesiniGeriCek(belgeId, neden.trim(), surum)), "kayit");
      if (!r.ok) {
        setHata(denemeHatasi(sayimEylemHatasi(r.error)));
        return;
      }
      setAcik(null);
      router.refresh();
    });
  };

  const boy = yer === "ekran" ? "lg" : "sm";
  const tm = toplama && acik !== "devam" ? sayimToplaMetinleri(dil).belge[acik === "iptal" ? "iptal" : "geriCek"] : null;
  const baslik = tm?.baslik ?? (acik === "devam" ? om.saymayaDevamBaslik : acik === "iptal" ? om.iptalBaslik : om.geriCekBaslik);
  const aciklama = tm?.aciklama ?? (acik === "devam" ? om.saymayaDevamAciklama : acik === "iptal" ? om.iptalAciklama : om.geriCekAciklama);
  const dugme = acik === "devam" ? om.saymayaDevam : acik === "iptal" ? om.iptal : om.geriCek;
  const hazir = tm ? tm.nedenler : acik === "iptal" ? om.hazirNedenler.iptal : acik === "geri_cek" ? om.hazirNedenler.geriCek : [];

  return (
    <>
      <div className={cn("flex flex-wrap gap-2", yer === "ekran" && "max-sm:flex-col")} data-sayim-eylemleri="">
        {eylemler.includes("devam") ? (
          <Button variant="secondary" size={boy} onClick={() => ac("devam")} data-eylem="devam">
            <RotateCcw size={16} aria-hidden="true" />
            {om.saymayaDevam}
          </Button>
        ) : null}
        {eylemler.includes("geri_cek") ? (
          <Button variant="secondary" size={boy} onClick={() => ac("geri_cek")} data-eylem="geri_cek">
            <Undo2 size={16} aria-hidden="true" />
            {om.geriCek}
          </Button>
        ) : null}
        {eylemler.includes("iptal") ? (
          <Button variant="ghost" size={boy} className="text-bad" onClick={() => ac("iptal")} data-eylem="iptal">
            <Ban size={16} aria-hidden="true" />
            {om.iptal}
          </Button>
        ) : null}
      </div>
      <Dialog
        open={acik != null}
        onClose={() => !bekliyor && setAcik(null)}
        title={baslik}
        description={aciklama}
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
              <Button variant={acik === "devam" ? "primary" : "danger"} size="lg" onClick={yap} disabled={bekliyor || (acik === "iptal" && okutulan === undefined)} data-eylem-onay={acik ?? ""}>
                {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                {dugme}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3" lang={dil}>
          {acik === "iptal" ? <IptalOkutmaUyarisi ozet={okutulan ?? null} dil={dil} /> : null}
          {acik && acik !== "devam" ? (
            <>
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
            </>
          ) : null}
          {hata ? (
            <Uyari ton="bad" alert>
              {hata.kod === "genel" && !hata.metin ? genelMetin(dil) : om.hata(hata)}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
