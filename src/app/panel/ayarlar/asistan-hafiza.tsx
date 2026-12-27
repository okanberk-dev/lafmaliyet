"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { hafizaKaydiniSil, hafizayiTemizle } from "@/server/actions/asistan-hafiza";

import { hafizaKartMetin } from "./asistan-hafiza-metin";

export interface HafizaSatiri {
  id: number;
  key: string;
  value: string;
}

/**
 * Ayarlar › Asistan'daki hafıza listesi (docs/ASISTAN-ISLEMLER.md § 1.21): kişinin panel asistanına "hatırla" dediği
 * tercihler; tek kaydı ya da hepsini onayla siler. Buradan ekleme yok: yazmanın tek yolu sohbetteki açık istek. `satirlar`
 * null ise liste okunamamıştır; `enCok` kişi başına sınır
 */
export function AsistanHafizasi({ satirlar, enCok }: { satirlar: HafizaSatiri[] | null; enCok: number }) {
  const m = useMetin(hafizaKartMetin);
  // Onay penceresinin konusu: tek kayıt ya da hepsi
  const [konu, setKonu] = useState<HafizaSatiri | "hepsi" | null>(null);
  const [pending, start] = useActionTransition();

  function sil(hedef: HafizaSatiri | "hepsi") {
    start(async () => {
      const res = hedef === "hepsi" ? await hafizayiTemizle() : await hafizaKaydiniSil(hedef.id);
      setKonu(null);
      if (!res.ok) return void toast.error(res.error);
      toast.success(hedef === "hepsi" ? m.hepsiSilindi : res.data.deleted ? m.silindi : m.zatenYok);
    });
  }

  return (
    <section aria-label={m.baslik} className="space-y-2 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-medium text-ink">{m.baslik}</h3>
        {satirlar?.length ? <span className="text-[13px] tabular text-ink-mute">{m.sayi(satirlar.length, enCok)}</span> : null}
      </div>
      <p className="text-[13px] leading-5 text-pretty text-ink-mute">{m.aciklama}</p>
      {satirlar === null ? (
        <p className="text-ink">{m.okunamadi}</p>
      ) : satirlar.length === 0 ? (
        <p className="text-ink">{m.bos}</p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {satirlar.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <div className="text-[13px] text-ink-mute">{s.key}</div>
                  <div className="text-ink">{s.value}</div>
                </div>
                <Button variant="ghost" size="sm" className="min-h-11" aria-label={m.silEtiketi(s.key)} disabled={pending} onClick={() => setKonu(s)}>
                  {m.sil}
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="secondary" size="sm" className="min-h-11" disabled={pending} onClick={() => setKonu("hepsi")}>
            {m.hepsiniSil}
          </Button>
        </>
      )}
      <ConfirmDialog
        open={konu !== null}
        onClose={() => setKonu(null)}
        onConfirm={() => konu && sil(konu)}
        pending={pending}
        title={konu === "hepsi" ? m.hepsiOnay : konu ? m.silOnay(konu.key) : ""}
        description={konu === "hepsi" ? m.hepsiOnayMetni : m.silOnayMetni}
        confirmLabel={konu === "hepsi" ? m.hepsiniSil : m.sil}
      />
    </section>
  );
}
