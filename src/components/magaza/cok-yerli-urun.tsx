"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { notunBolumu } from "@/lib/perakende/bolum-yerlesim";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import type { BolumdekiUrun } from "@/server/perakende/depo-bolumu";

/*
 * Sayımda birden çok yerde okutulmuş ürün (docs/MAGAZA-STOK.md › Hızlı ayırma): her yer için bölüm ve adet. Sayılanların toplamı
 * Bölümsüz'deki adede sığıyorsa kutular dolu gelir; sığmıyorsa taşıma önerilmez, iki yer birlikte yeniden sayılır. Yeri sonradan
 * düzeltilmiş üründe adet bilinmez, kutular boştur. "Yerleştir" bölüm başına bir taşıma gönderir (bolumler-arasi.tsx)
 */

/** Adet kutusuna yazılan en çok hane: kutuya düşen barkod adet sayılmaz */
const ADET_HANESI = 7;

export function CokYerliUrun({
  x,
  yerAdi,
  bolumler,
  kapali,
  dil,
  onYerlestir,
}: {
  x: BolumdekiUrun;
  yerAdi: (yer: string) => string;
  /** Seçilebilen bölümler (arşivde olmayanlar) */
  bolumler: readonly { id: number; ad: string; arsiv: boolean }[];
  kapali: boolean;
  dil: SubeDili;
  onYerlestir: (yerler: { bolumId: number; adet: number }[]) => void;
}) {
  const m = depoBolumuMetinleri(dil).tasima;
  const yerler = x.yerlesim?.yerler ?? [];
  const sayilan = yerler.reduce((t, y) => t + y.adet, 0);
  const sigar = sayilan <= x.adet;
  const [adetler, setAdetler] = useState<Record<string, number>>(() => Object.fromEntries(yerler.map((y) => [y.yer, y.adet])));
  const [hedefler, setHedefler] = useState<Record<string, number | undefined>>(() => Object.fromEntries(yerler.map((y) => [y.yer, notunBolumu(y.yer, bolumler)?.id])));
  const yazilan = yerler.filter((y) => (adetler[y.yer] ?? 0) > 0);
  const toplam = yazilan.reduce((t, y) => t + adetler[y.yer], 0);
  const ad = [x.ad, niteliklerOzeti(x.nitelikler)].filter(Boolean).join(" ");
  const kapaliSatir = kapali || !!x.bekliyor;
  const yerlestir = () => {
    const l = new Map<number, number>();
    for (const y of yazilan) l.set(hedefler[y.yer]!, (l.get(hedefler[y.yer]!) ?? 0) + adetler[y.yer]);
    onYerlestir([...l].map(([bolumId, adet]) => ({ bolumId, adet })));
  };
  return (
    <li className="flex flex-col gap-2 px-4 py-3" data-cok-yerli={x.id}>
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-ink [overflow-wrap:anywhere]">{ad}</span>
        <span className="text-sm text-ink-soft tabular">{m.burada(x.adet)}</span>
        {x.bekliyor ? <span className="text-xs text-warn">{m.bekliyor}</span> : null}
      </div>
      {!sigar ? (
        <p className="text-sm text-warn" data-cok-yerli-sigmaz="">
          {m.suz.sigmaz(x.adet, sayilan)}: {yerler.map((y) => yerAdi(y.yer)).join(", ")}
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {yerler.map((y) => (
              <li key={y.yer} className="flex flex-wrap items-center gap-2" data-yer-satiri={y.yer}>
                <span className="min-w-0 flex-1 basis-28 text-sm text-ink [overflow-wrap:anywhere]">
                  {yerAdi(y.yer)}
                  {y.adet ? <span className="text-ink-mute"> · {m.suz.sayilan(y.adet)}</span> : null}
                </span>
                <select
                  value={String(hedefler[y.yer] ?? "")}
                  disabled={kapaliSatir}
                  aria-label={m.suz.hangiBolum(yerAdi(y.yer))}
                  onChange={(e) => setHedefler((h) => ({ ...h, [y.yer]: e.target.value ? Number(e.target.value) : undefined }))}
                  className={cn(fieldControl, "h-11 min-w-0 flex-1 basis-32")}
                  data-yer-bolumu=""
                >
                  <option value="">{m.secin}</option>
                  {bolumler
                    .filter((b) => !b.arsiv)
                    .map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.ad}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={adetler[y.yer] || ""}
                  placeholder="0"
                  disabled={kapaliSatir}
                  aria-label={m.suz.yerAdedi(ad, yerAdi(y.yer))}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, "");
                    if (v.length <= ADET_HANESI) setAdetler((a) => ({ ...a, [y.yer]: Number(v) }));
                  }}
                  className={cn(fieldControl, "h-11 w-20 text-center tabular")}
                  data-yer-adedi=""
                />
              </li>
            ))}
          </ul>
          {toplam > x.adet ? (
            <p role="alert" className="text-sm text-bad">
              {m.suz.fazla(x.adet)}
            </p>
          ) : null}
          <div>
            <Button type="button" variant="secondary" size="lg" disabled={kapaliSatir || !toplam || toplam > x.adet || yazilan.some((y) => hedefler[y.yer] === undefined)} onClick={yerlestir} data-yerlestir={toplam}>
              <ArrowRight size={16} aria-hidden="true" />
              {m.suz.yerlestir}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}
