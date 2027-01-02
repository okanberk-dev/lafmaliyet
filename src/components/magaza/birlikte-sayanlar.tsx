"use client";

import { Users } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { sayanlarArasi, sayanlariAyir, type BirlikteSayan } from "@/lib/perakende/birlikte-sayim";
import type { BelgeDurumYaniti } from "@/lib/perakende/kasa-bekleme";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { cihazEtiketi } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { SAYIM_DURUM_UCU } from "@/lib/perakende/sayim-ucu";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import { Uyari } from "./sayim-bitir";
import { cihazKimligi } from "./sayim-depo";

const YOK: readonly BirlikteSayan[] = [];

/**
 * Sayımda şu an okutan öbür kişiler (docs/MAGAZA-STOK.md › Birlikte sayım); ekran görünürken sorulur (sayanlarArasi). `hareket`:
 * bu ekranın son okutması, değişince soru sıklaşır. Başka telefon sayımı bitirdiyse `onKapandi`: ekran hemen yenilenir, okutmaya
 * kapanmış sayıma okutulmaz. Sorulamazsa (bağlantı yok) liste boşalır, okutma sürer
 */
export function useSayanlar({ sube, belge, durum, acik, hareket, onKapandi }: { sube: string; belge: number; durum: string; acik: boolean; hareket: string | undefined; onKapandi: () => void }): readonly BirlikteSayan[] {
  const [sayanlar, setSayanlar] = useState<readonly BirlikteSayan[]>(YOK);
  const kapandi = useEffectEvent(onKapandi);
  const canlan = useRef<() => void>(() => {});
  useEffect(() => {
    if (!acik) return;
    let zamanlayici: ReturnType<typeof setTimeout> | undefined;
    let bitti = false;
    let soruyor = false;
    let sonHareket = Date.now();
    const kur = () => {
      clearTimeout(zamanlayici);
      zamanlayici = undefined;
      const ara = sayanlarArasi(Date.now() - sonHareket);
      if (!bitti && ara !== null && document.visibilityState === "visible") zamanlayici = setTimeout(() => void sor(), ara);
      else if (ara === null) setSayanlar(YOK);
    };
    const sor = async () => {
      if (bitti || soruyor || document.visibilityState !== "visible") return;
      soruyor = true;
      try {
        const q = new URLSearchParams({ sube, belge: String(belge), cihaz: cihazKimligi() });
        const r = await fetch(`${SAYIM_DURUM_UCU}?${q}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as BelgeDurumYaniti;
        if (bitti) return;
        const yeni = d.sayanlar ?? YOK;
        setSayanlar((eski) => (JSON.stringify(eski) === JSON.stringify(yeni) ? eski : yeni));
        if (d.durum !== durum) kapandi();
      } catch {
        if (!bitti) setSayanlar(YOK);
      } finally {
        soruyor = false;
        kur();
      }
    };
    const gorunum = () => {
      if (document.visibilityState !== "visible") return;
      sonHareket = Date.now();
      void sor();
    };
    canlan.current = () => {
      // Seyrek sorulurken ya da durmuşken okutuldu: hemen sorulur; sık sorulurken yalnız süre uzar
      const seyrek = sayanlarArasi(Date.now() - sonHareket) !== sayanlarArasi(0);
      sonHareket = Date.now();
      if (seyrek) void sor();
    };
    void sor();
    document.addEventListener("visibilitychange", gorunum);
    return () => {
      bitti = true;
      canlan.current = () => {};
      clearTimeout(zamanlayici);
      document.removeEventListener("visibilitychange", gorunum);
    };
  }, [sube, belge, durum, acik]);
  useEffect(() => canlan.current(), [hareket]);
  return acik ? sayanlar : YOK;
}

/** Kişi adı; adı olmayan kasada "Kasa", telefonda cihazın adı */
function sayanAdi(x: BirlikteSayan, dil: SubeDili): string {
  const om = onayMetinleri(dil);
  return x.kisi ?? cihazEtiketi(x, om.kasa, om.telefon);
}

/** Bölüm düğmesinin altındaki not: "Wanjiru sayıyor"; kimse yoksa undefined */
export function bolumuSayan(sayanlar: readonly BirlikteSayan[], bolum: number, dil: SubeDili): string | undefined {
  const l = [...new Set(sayanlar.filter((x) => x.bolum === bolum).map((x) => sayanAdi(x, dil)))];
  return l.length ? sayimMetinleri(dil).birlikte.sayiyor(l.join(", ")) : undefined;
}

/**
 * Okutma ekranında, bölüm seçicinin altında. Aynı bölümü (bölümsüz sayımda aynı yeri) başkası da okutuyorsa uyarır: okutmalar
 * toplanır, aynı raf iki kez okutulursa iki kez sayılır. Başka bölümdekiler tek satırda. `secili` undefined: bölüm seçilmedi
 */
export function BirlikteSayanlar({ dil, sayanlar, secili, bolumlu, bolumAdi, className }: { dil: SubeDili; sayanlar: readonly BirlikteSayan[]; secili: number | null | undefined; bolumlu: boolean; bolumAdi: (id: number | null) => string; className?: string }) {
  const m = sayimMetinleri(dil).birlikte;
  if (!sayanlar.length) return null;
  const { ayni, oteki } = sayanlariAyir(sayanlar, secili);
  const adlar = (l: readonly BirlikteSayan[]) => [...new Set(l.map((x) => sayanAdi(x, dil)))].join(", ");
  return (
    <div className={cn("flex flex-col gap-2", className)} data-birlikte-sayanlar={sayanlar.length} data-ayni-bolum={ayni.length || undefined}>
      {ayni.length ? <Uyari ton="warn">{bolumlu ? m.ayniBolum(adlar(ayni)) : m.ayniYer(adlar(ayni))}</Uyari> : null}
      {oteki.length ? (
        <p role="status" className="flex items-start gap-2 px-1 text-sm text-ink-soft">
          <Users size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{m.birlikte([...new Set(oteki.map((x) => (bolumlu ? `${sayanAdi(x, dil)} (${bolumAdi(x.bolum)})` : sayanAdi(x, dil))))].join(", "))}</span>
        </p>
      ) : null}
    </div>
  );
}
