"use client";

import { ArchiveRestore, Download, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { kitMetin } from "@/components/ui/kit-metin";
import { adOnayiTutar } from "@/lib/sube-silme";
import { subeSilmeMetin } from "@/lib/sube-silme-metin";
import { konsolSubeKayitlariYolu } from "@/lib/yonetim-host";
import { purgeBranch, purgePreview, restoreBranch } from "@/server/actions/branches";

import { silinenlerMetin } from "./metin";

/*
 * Silinenler (Yönetim konsolu › Şubeler ve kasalar › Silinenler; docs/SUBE.md › Şube işlemleri › Silme): satırın "Geri al"
 * ve "Kalıcı sil" düğmeleri. Sunucu eylemleri restoreBranch, purgePreview, purgeBranch (yalnız asıl yönetici, konsol
 * oturumuyla); geri alınan şube kapalı döner, kalıcı silme geri alınamaz (docs/SUBE.md › Kalıcı silme). Okuyanın dilinde
 */

/** Silinenler satırının geri alma düğmesi (onaylı) */
export function GeriAlDugmesi({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const m = useMetin(silinenlerMetin).geriAl;
  const [soru, setSoru] = useState(false);
  const [bekliyor, basla] = useActionTransition();

  function geriAl() {
    basla(async () => {
      const r = await restoreBranch({ id });
      if (!r.ok) return void toast.error(r.error);
      setSoru(false);
      toast.success(m.alindi(name));
      router.refresh();
    });
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setSoru(true)} disabled={bekliyor} className="max-sm:w-full" aria-label={m.etiket(name)}>
        <ArchiveRestore className="size-4" aria-hidden="true" /> {m.dugme}
      </Button>
      <ConfirmDialog
        open={soru}
        onClose={() => setSoru(false)}
        onConfirm={geriAl}
        pending={bekliyor}
        tone="primary"
        confirmLabel={m.dugme}
        title={m.baslik(name)}
        description={m.metin}
      />
    </>
  );
}

type Onizleme = { engeller: { metin: string; sayi: number }[]; silinecek: { tablo: string; sayi: number }[]; bosaltilacak: { tablo: string; sayi: number }[]; birakilacakFoto: number };

const toplam = (rows: { sayi: number }[]) => rows.reduce((a, r) => a + r.sayi, 0);

/**
 * Silinenler'deki şubenin "Kalıcı sil" düğmesi ve penceresi: açılınca önizleme (engeller, silinecek ve boşaltılacak satır
 * sayısı), engel varsa düğme kapalı ve ne yapılacağı yazılı; yoksa şubenin adı yazılır, "Geri alınamaz" uyarısı ve kayıtları
 * yeniden indirme bağlantısı
 */
export function KaliciSilDugmesi({ id, name, sonra }: { id: string; name: string; sonra?: string }) {
  const router = useRouter();
  const m = useMetin(silinenlerMetin).kalici;
  const kit = useMetin(kitMetin);
  const { adTutmuyor } = useMetin(subeSilmeMetin);
  const [acik, setAcik] = useState(false);
  const [onizleme, setOnizleme] = useState<Onizleme | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [ad, setAd] = useState("");
  const [yukleniyor, yukle] = useActionTransition();
  const [bekliyor, basla] = useActionTransition();
  const adTutar = adOnayiTutar(ad, name);
  const engelli = !onizleme || onizleme.engeller.length > 0;

  function ac() {
    setAcik(true);
    setAd("");
    setHata(null);
    setOnizleme(null);
    yukle(async () => {
      const r = await purgePreview({ id });
      if (!r.ok) return void setHata(r.error);
      setOnizleme(r.data);
    });
  }

  function sil() {
    basla(async () => {
      const r = await purgeBranch({ id, confirmName: ad });
      if (!r.ok) return void toast.error(r.error);
      setAcik(false);
      toast.success(m.silindi(name));
      if (sonra) router.push(sonra);
      else router.refresh();
    });
  }

  return (
    <>
      <Button size="sm" variant="danger" onClick={ac} className="max-sm:w-full" aria-label={m.etiket(name)}>
        <Trash2 className="size-4" aria-hidden="true" /> {m.dugme}
      </Button>
      <Dialog
        open={acik}
        onClose={() => setAcik(false)}
        title={m.baslik(name)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAcik(false)} disabled={bekliyor} data-autofocus className="max-sm:bg-panel">
              {kit.vazgec}
            </Button>
            <Button variant="danger" onClick={sil} disabled={bekliyor || engelli || !adTutar}>
              {bekliyor ? kit.bekleyin : m.dugme}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          {hata ? <Notice tone="bad" size="sm" title={hata} /> : null}
          {yukleniyor && !onizleme && !hata ? <p className="text-ink-mute">{m.sayiliyor}</p> : null}
          {onizleme && onizleme.engeller.length > 0 ? (
            <Notice tone="warn" size="sm" title={m.engelBaslik} text={m.engelMetin}>
              <ul className="list-disc space-y-1 pl-5">
                {onizleme.engeller.map((e) => (
                  <li key={e.metin}>{e.metin}</li>
                ))}
              </ul>
            </Notice>
          ) : null}
          {onizleme && onizleme.engeller.length === 0 ? (
            <>
              <Notice tone="bad" size="sm" title={m.geriAlinamaz} text={m.ozet(toplam(onizleme.silinecek), toplam(onizleme.bosaltilacak), onizleme.birakilacakFoto)}>
                <ul className="space-y-0.5 font-mono text-xs">
                  {onizleme.silinecek.map((r) => (
                    <li key={`s-${r.tablo}`}>
                      {r.tablo}: {r.sayi} {m.silinir}
                    </li>
                  ))}
                  {onizleme.bosaltilacak.map((r) => (
                    <li key={`b-${r.tablo}`}>
                      {r.tablo}: {r.sayi} {m.bosalir}
                    </li>
                  ))}
                  {onizleme.birakilacakFoto ? <li key="foto">{m.foto(onizleme.birakilacakFoto)}</li> : null}
                </ul>
              </Notice>
              <a href={konsolSubeKayitlariYolu(id)} download className={buttonClass("secondary", "sm", "max-sm:w-full")}>
                <Download className="size-4" aria-hidden="true" /> {m.yenidenIndir}
              </a>
              <Field label={m.adYazin} htmlFor={`kalici-ad-${id}`} hint={m.adIpucu(name)} error={ad.trim() && !adTutar ? adTutmuyor : undefined}>
                <Input id={`kalici-ad-${id}`} value={ad} autoComplete="off" disabled={bekliyor} onChange={(e) => setAd(e.target.value)} />
              </Field>
            </>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
