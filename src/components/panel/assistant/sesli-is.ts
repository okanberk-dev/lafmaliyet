"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useDil } from "@/components/dil/dil-saglayici";
import type { OpCardState } from "@/lib/assistant/ops";
import { pageFromLocation } from "@/lib/assistant/page-context";
import type { Question } from "@/lib/assistant/question";
import { kartIste, kopruIste, olcumGonder } from "@/lib/asistan-ses/is-istemci";
import { isOturumu, type Evre, type IsOturumu, type Kumanda } from "@/lib/asistan-ses/is-oturumu";
import type { OturumOzeti } from "@/lib/asistan-ses/istemci";
import { sesMetin } from "@/lib/asistan-ses/ses-metin";

import { kendiligindenUygula } from "./kart-onay";

/**
 * Sesli asistan sekmesinin iş bağı (docs/ASISTAN-SES.md › Sesle iş yapma): olay sırasını yürüten iş oturumunu (is-oturumu.ts)
 * panelin uçlarına ve ekrandaki kartların düğmelerine bağlar. Karar burada verilmez. Kartların kumandası her çizimden sonra
 * yenilenir (`kumanda`; op-card.tsx), söz de dokunuş da aynı kancayı (kart-onay.ts) kullanır.
 */

interface SesliIsOrtami {
  /** Ekranın şubesi */
  branch: string | undefined;
  kartEkle: (state: OpCardState) => void;
  kartDegisti: (next: OpCardState) => void;
  metinEkle: (metin: string) => void;
  soruEkle: (soru: Question) => void;
  /** Ekranın şubesi görüşmeninkinden ayrıldı */
  subeAyrildi: (sube: string) => void;
}

export interface SesliIs {
  /** Ekrandaki durum cümlesi */
  evre: Evre;
  /** Bu görüşmede sözle onaylanabilecek kart; önceki görüşmenin kartı değil */
  acik: AcikKart | null;
  /** Görüşme açılırken: yeni iş oturumu. `sube`: istekle giden ekran şubesi */
  ac: (ozet: OturumOzeti, sube: string | undefined) => IsOturumu;
  /** Süren görüşmenin iş oturumu; olay dinleyicileri okur */
  simdiki: () => IsOturumu | null;
  kapat: () => void;
  /** OpCardView'a verilir */
  kumanda: (id: string, k: Kumanda | null) => void;
  /** Saniyede bir: durum cümlesini tazeler; görüşme kapanmalı mı, etkinlik bildirilmeli mi */
  nabiz: () => "sessiz" | "etkin" | null;
}

interface AcikKart {
  id: string;
  /** Kart ikinci kez soruyor */
  ikinci: boolean;
}

const izi = (k: Kumanda) => [k.state.status, k.state.message ?? "", k.busy, k.ikinci, k.kesinHazir, k.canUndo].join("|");

export function useSesliIs(o: SesliIsOrtami): SesliIs {
  const dil = useDil();
  const [evre, setEvre] = useState<Evre>("hazir");
  const [acik, setAcik] = useState<AcikKart | null>(null);
  const isRef = useRef<IsOturumu | null>(null);
  const kartlar = useRef(new Map<string, { k: Kumanda; iz: string }>());
  const subeRef = useRef(o.branch);
  const gorusmeSubesi = useRef<{ id: string | undefined; ad: string } | null>(null);
  const son = useRef(o);
  const durdur = useRef<AbortController | null>(null);

  useEffect(() => {
    son.current = o;
  });

  useEffect(() => {
    durdur.current = new AbortController();
    return () => {
      durdur.current?.abort();
      isRef.current?.kapat();
      isRef.current = null;
    };
  }, []);

  // Şube değişince açık kart ve ilk onay düşer
  useEffect(() => {
    if (subeRef.current === o.branch) return;
    subeRef.current = o.branch;
    const g = gorusmeSubesi.current;
    if (!isRef.current || !g || g.id === o.branch) return;
    isRef.current.subeDegisti();
    son.current.subeAyrildi(g.ad);
  }, [o.branch]);

  /** İş oturumunun hâlini ekrana alır */
  const tazele = useCallback((is: IsOturumu) => {
    setEvre(is.evre());
    const id = is.acikKart();
    const ikinci = id !== null && kartlar.current.get(id)?.k.ikinci === true;
    setAcik((x) => (id === null ? null : x?.id === id && x.ikinci === ikinci ? x : { id, ikinci }));
  }, []);

  const kumanda = useCallback((id: string, k: Kumanda | null) => {
    if (!k) {
      kartlar.current.delete(id);
      return;
    }
    const iz = izi(k);
    const degisti = kartlar.current.get(id)?.iz !== iz;
    kartlar.current.set(id, { k, iz });
    if (degisti) isRef.current?.kartGuncellendi(id);
  }, []);

  const ac = (ozet: OturumOzeti, sube: string | undefined): IsOturumu => {
    const oturum = ozet.oturumKimligi ?? "";
    const ag = window.fetch.bind(window);
    const ad = ozet.sube?.ad ?? sesMetin(dil).butunSubeler;
    gorusmeSubesi.current = { id: sube, ad };
    isRef.current?.kapat();
    setAcik(null);
    const is = isOturumu({
      dil,
      kanal: ozet.kanal,
      simdi: () => Date.now(),
      bekle: (ms) => new Promise((coz) => window.setTimeout(coz, ms)),
      subeAyni: () => subeRef.current === sube,
      subeAdi: () => ad,
      kartIste: (g) => kartIste(ag, g, { oturum, sube: sube ?? null }),
      kopru: (g) => kopruIste(ag, g, { oturum, page: pageFromLocation(window.location.pathname, window.location.search, sube) ?? undefined }, dil, durdur.current?.signal),
      kartGoster: (card) => son.current.kartEkle({ card, status: "pending" }),
      uygula: (card) => kendiligindenUygula(card, (next) => son.current.kartDegisti(next), dil, "ses"),
      kumanda: (id) => kartlar.current.get(id)?.k ?? null,
      soruGoster: (q) => son.current.soruEkle(q),
      metinGoster: (metin) => son.current.metinEkle(metin),
      olcum: (x) => void olcumGonder(ag, x, oturum),
      degisti: () => {
        if (isRef.current) tazele(isRef.current);
      },
    });
    isRef.current = is;
    // Ekranda duran kartlar (önceki görüşmeninki, belgeninki) yeni oturuma bildirilir: kart değişmeden `kumanda` bildirmez
    for (const id of kartlar.current.keys()) is.kartGuncellendi(id);
    return is;
  };

  const kapat = useCallback(() => {
    isRef.current?.kapat();
    isRef.current = null;
    setEvre("hazir");
    setAcik(null);
  }, []);

  return {
    evre,
    acik,
    ac,
    simdiki: useCallback(() => isRef.current, []),
    kapat,
    kumanda,
    nabiz: useCallback(() => {
      const is = isRef.current;
      if (!is) return null;
      tazele(is);
      return is.sessizMi() ? "sessiz" : is.canliTut() ? "etkin" : null;
    }, [tazele]),
  };
}
