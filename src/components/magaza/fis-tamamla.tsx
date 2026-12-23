"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/form";
import { useActionTransition } from "@/components/ui/action-error";
import { fisEylemHatasi, gecKalanOnayiGerekir, type FisEylemHatasi, type FisTuru, type TamamlamaEngeli } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { kuyrukAnahtari, kuyrukOku } from "@/lib/perakende/sayim-kuyruk";
import { geridekiCihazlar, kasaUyarisiDurumu } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { KASA_STOK_METNI } from "@/lib/perakende/stok-kasa";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { stokBelgesiniTamamla, stokTamamlamaOnizlemesi } from "@/server/actions/stok-belgesi";

import { cihazKimligi, depoAc } from "./sayim-depo";
import { genelMetin, OkutanCihazlar, Uyari, type CihazVerisi } from "./sayim-bitir";

/*
 * Tamamla (KP-49; docs/MAGAZA-STOK.md › Mal kabul ve stok çıkışı ekranları): mal kabulün ve stok çıkışının okutma ekranında ve
 * listesinde. Pencere belgeye girecek ürünü ve toplam adedi, Tamamla'yı durduranları (bilinmeyen barkod, arşivdeki ürün: varsa
 * onay düğmesi kapalı), okutan cihazları (Bitir'in kalıbı: başka telefonda bekleyen okutma varsa "hâlâ okutuyor olabilir"),
 * gönderilmemiş okutma varsa "tamamlarsanız yazılmaz" uyarısı ve ek onay (sayımdan farklı: kapanan belgeye geç okutma
 * yazılmaz, `belge_kapali` ile reddedilir; onay kutusu işaretlenmeden düğme kapalı), kasanın stok desteğini ve "kasaya gider; kasa uygulamadan önce yetkili geri çekebilir" notunu gösterir. Eylem belgenin
 * sürümüyle ve (mal kabulde) pencerenin gördüğü dosya olayı sayısıyla gider: belge değiştiyse, pencere açıkken dosya eklendiyse ya
 * da geri alındıysa "Belge değişti, yeniden yükleyin". Stok, beklenen ve kasa bakiyesi yok. Depo transferinde
 * yetkili (yalnız onun yanıtında gelir) kaynakta kasanın son bildirdiğinden fazlası aktarılan ürünleri görür: uyarı, engel değil
 */

interface Veri extends CihazVerisi {
  ozet: { urun: number; adet: number };
  engeller: TamamlamaEngeli[];
  dosyaOlayi: number | null;
  kaynakUyarisi: { satirlar: { ad: string; aktarilan: number; bilinen: number }[]; toplam: number; an: string } | null;
}

/** Kasanın bildiriminin anı (pencerede kısa biçim; şubenin dilinde) */
function anMetni(iso: string, dil: SubeDili): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(dil === "en" ? "en-GB" : "tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function FisTamamla({
  tur,
  belgeId,
  surum,
  sube,
  kisiId,
  dil,
  yer = "ekran",
  onAcilis,
  onBitti,
}: {
  tur: FisTuru;
  belgeId: number;
  surum: number;
  sube: string;
  kisiId: number;
  dil: SubeDili;
  yer?: "ekran" | "liste";
  /** Pencere açılmadan önce (okutma ekranı: bu telefonun kuyruğunu göndermeyi dener) */
  onAcilis?: () => Promise<void>;
  onBitti?: () => void;
}) {
  const fm = fisMetinleri(dil);
  const tm = fm.tur[tur];
  const om = onayMetinleri(dil);
  const router = useRouter();
  const [acik, setAcik] = useState(false);
  const [veri, setVeri] = useState<Veri | null>(null);
  const [yukHatasi, setYukHatasi] = useState<FisEylemHatasi | null>(null);
  const [hata, setHata] = useState<FisEylemHatasi | null>(null);
  const [kasaUyarisi, setKasaUyarisi] = useState<string | null>(null);
  const [gecKalanBiliniyor, setGecKalanBiliniyor] = useState(false);
  const [bekliyor, basla] = useActionTransition();

  const ac = async () => {
    setAcik(true);
    setVeri(null);
    setHata(null);
    setYukHatasi(null);
    setKasaUyarisi(null);
    setGecKalanBiliniyor(false);
    try {
      await onAcilis?.().catch(() => undefined);
      const [r, yerelBekleyen] = await Promise.all([
        stokTamamlamaOnizlemesi(belgeId, sube),
        depoAc()
          .then(async (d) => kuyrukOku(await d.oku(kuyrukAnahtari(kisiId, belgeId)), kisiId, belgeId).bekleyen.length)
          .catch(() => 0),
      ]);
      if (!r.ok) {
        setYukHatasi(fisEylemHatasi(r.error));
        return;
      }
      const d = r.data;
      setVeri({ surum: d.belge.surum, durum: d.belge.durum, cihazlar: d.cihazlar, kasa: d.kasa, simdi: d.simdi, yerel: yerelBekleyen, buCihaz: cihazKimligi(), ozet: d.ozet, engeller: d.engeller, dosyaOlayi: d.dosyaOlayi ?? null, kaynakUyarisi: d.kaynakUyarisi ?? null, ...(d.bilinmeyen ? { bilinmeyen: d.bilinmeyen } : {}) });
      if (d.belge.surum !== surum || d.belge.durum !== "taslak") setHata({ kod: "belge_degisti" });
    } catch {
      setYukHatasi({ kod: "genel", metin: "" });
    }
  };

  const tamamla = () => {
    setHata(null);
    basla(async () => {
      try {
        const r = await stokBelgesiniTamamla(belgeId, surum, veri?.dosyaOlayi);
        if (!r.ok) {
          setHata(fisEylemHatasi(r.error));
          return;
        }
        // Kasa stok belgesini desteklemiyorsa (ya da bilinmiyorsa) belge yine kaydedildi: pencere bunu söyleyip kapanır
        const k = kasaUyarisiDurumu(r.data.kasaUyarisi, KASA_STOK_METNI);
        if (k !== "destekliyor") {
          setKasaUyarisi(`${om.kasaStok[k]}. ${fm.kasaUyarisi}`);
          onBitti?.();
          router.refresh();
          return;
        }
        setAcik(false);
        onBitti?.();
        router.refresh();
      } catch {
        setHata({ kod: "genel", metin: "" });
      }
    });
  };

  const hataMetni = (h: FisEylemHatasi) => (h.kod === "genel" && !h.metin ? genelMetin(dil) : fm.hata(h, tur));
  const engelli = !!veri?.engeller.length;
  const gecKalan = !!veri && gecKalanOnayiGerekir({ geride: geridekiCihazlar(veri.cihazlar, { cihaz: veri.buCihaz, kisiId, simdi: veri.simdi }).length, yerel: veri.yerel });

  return (
    <>
      <Button variant={yer === "ekran" ? "primary" : "secondary"} size={yer === "ekran" ? "lg" : "sm"} className={cn(yer === "ekran" && "w-full sm:w-auto")} onClick={() => void ac()} data-fis-tamamla="">
        <CheckCircle2 size={yer === "ekran" ? 18 : 16} aria-hidden="true" />
        {fm.tamamla}
      </Button>
      <Dialog
        open={acik}
        onClose={() => !bekliyor && setAcik(false)}
        title={tm.tamamlaBaslik}
        description={tm.tamamlaAciklama}
        closeLabel={om.kapat}
        footer={
          kasaUyarisi ? (
            <Button variant="primary" size="lg" onClick={() => setAcik(false)} data-kasa-uyarisi-kapat="">
              {om.kapat}
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="lg" onClick={() => setAcik(false)} disabled={bekliyor}>
                {om.vazgec}
              </Button>
              {hata?.kod === "belge_degisti" ? (
                <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
                  {om.yenidenYukle}
                </Button>
              ) : (
                <Button variant="primary" size="lg" onClick={tamamla} disabled={!veri || engelli || bekliyor || (gecKalan && !gecKalanBiliniyor)} data-tamamla-onay="">
                  {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
                  {bekliyor ? fm.tamamlaniyor : tm.tamamlaOnay}
                </Button>
              )}
            </>
          )
        }
      >
        <div className="flex flex-col gap-3" lang={dil} data-tamamla-penceresi="">
          {kasaUyarisi ? (
            <Uyari ton="warn" alert>
              <span data-tamamla-kasa-uyarisi="">{kasaUyarisi}</span>
            </Uyari>
          ) : null}
          {yukHatasi ? <Uyari ton="bad">{hataMetni(yukHatasi)}</Uyari> : null}
          {!veri && !yukHatasi ? (
            <p className="flex items-center gap-2 text-sm text-ink-mute">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              {om.yukleniyor}
            </p>
          ) : null}
          {veri && !kasaUyarisi ? (
            <>
              <p className="text-base font-semibold text-ink tabular-nums" data-tamamla-ozeti="">
                {fm.ozet(veri.ozet.urun, veri.ozet.adet)}
              </p>
              {engelli ? (
                <div className="flex flex-col gap-1.5 rounded-card bg-bad-soft px-4 py-3 text-sm text-ink" role="alert" data-tamamla-engelleri="">
                  <p className="font-semibold">{fm.engelBaslik}</p>
                  <ul className="flex list-disc flex-col gap-1 ps-5">
                    {veri.engeller.map((e) => (
                      <li key={e.kod} data-engel={e.kod}>
                        {fm.engel(e)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {veri.kaynakUyarisi ? (
                <div className="flex flex-col gap-1.5 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" role="status" data-kaynak-uyarisi="">
                  <p className="font-medium">{fm.kaynakUyarisi(veri.kaynakUyarisi.toplam, anMetni(veri.kaynakUyarisi.an, dil))}</p>
                  <ul className="flex flex-col gap-1">
                    {veri.kaynakUyarisi.satirlar.map((x, i) => (
                      <li key={i} className="flex flex-wrap justify-between gap-x-3">
                        <span className="min-w-0 truncate">{x.ad}</span>
                        <span className="shrink-0 text-ink-mute tabular-nums">{fm.kaynakUyarisiSatiri(x.aktarilan, x.bilinen)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <OkutanCihazlar veri={veri} kisiId={kisiId} dil={dil} geriKalanNotu={null} />
              {gecKalan && !engelli ? (
                <div className="flex flex-col gap-1 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink" role="alert" data-gec-kalan="">
                  <p className="font-medium">{fm.gecKalanNotu}</p>
                  <Checkbox
                    label={fm.gecKalanOnay}
                    checked={gecKalanBiliniyor}
                    onChange={(e) => setGecKalanBiliniyor(e.target.checked)}
                    className="min-h-11"
                    data-gec-kalan-onay=""
                  />
                </div>
              ) : null}
            </>
          ) : null}
          {hata ? (
            <Uyari ton="bad" alert>
              {hataMetni(hata)}
            </Uyari>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
