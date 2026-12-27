"use client";

import { History, Loader2, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { bolumPayiAdi, depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { miktarMetni } from "@/lib/perakende/urun-ekrani";
import type { SubeDili } from "@/lib/sube-tipi";
import { magazaBolumTasimalari, magazaBolumTasimasininUrunleri } from "@/server/actions/magaza-depo-bolumu";
import type { GecmisTasima } from "@/server/perakende/depo-bolumu";

import { Zaman } from "./zaman";

/*
 * Deponun geçmiş taşımaları (docs/MAGAZA-STOK.md › Hızlı ayırma): kapalı durur, açılınca okunur, yeni taşımadan sonra (`surum`)
 * yenilenir. Satırda an, kişi, nereden nereye (bölümün bugünkü adı, arşivdeyse yazar) ve toplam; ürünler istenince iner. Kör
 * sayımın gizlediği ürün yazmaz; sayımın sürdüğü listenin üstünde bir kez söylenir
 */

type Yanit = Awaited<ReturnType<typeof magazaBolumTasimalari>>;

export function GecmisTasimalar({ sube, depo, dil, yerel, surum }: { sube: string; depo: number; dil: SubeDili; yerel: string; surum: number }) {
  const m = depoBolumuMetinleri(dil).tasima;
  const [acik, setAcik] = useState(false);
  const [liste, setListe] = useState<GecmisTasima[] | null>(null);
  const [sonraki, setSonraki] = useState<number | null>(null);
  const [gizli, setGizli] = useState(false);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [hata, setHata] = useState(false);
  const istek = useRef(0);
  const oku = async (once: number | null) => {
    const no = ++istek.current;
    setYukleniyor(true);
    setHata(false);
    const r: Yanit | null = await magazaBolumTasimalari(sube, depo, once).catch(() => null);
    if (no !== istek.current) return;
    setYukleniyor(false);
    if (!r?.ok) {
      setHata(true);
      return;
    }
    const gelen = r.data.tasimalar;
    setListe((l) => (once === null || !l ? gelen : [...l, ...gelen]));
    setSonraki(r.data.sonraki);
    setGizli(r.data.gizli);
  };
  const okunan = useRef(surum);
  useEffect(() => {
    if (!acik || okunan.current === surum) return;
    okunan.current = surum;
    const t = setTimeout(() => void oku(null), 0);
    return () => clearTimeout(t);
  });
  return (
    <details
      className="rounded-card bg-surface ring-1 ring-line"
      data-gecmis-tasimalar=""
      onToggle={(e) => {
        const a = e.currentTarget.open;
        setAcik(a);
        if (a && !liste && !yukleniyor) {
          okunan.current = surum;
          void oku(null);
        }
      }}
    >
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 text-sm font-medium text-ink">
        <History size={16} aria-hidden="true" />
        {m.gecmis.baslik}
      </summary>
      <div className="flex flex-col gap-2 px-4 pb-4">
        <p className="text-sm text-ink-mute">{m.gecmis.aciklama}</p>
        {liste && !liste.length ? <p className="text-sm text-ink-mute">{m.gecmis.bos}</p> : null}
        {liste?.length && gizli ? (
          <p className="text-sm text-ink-mute" data-gecmis-gizli="">
            {m.gizli}
          </p>
        ) : null}
        {liste?.length ? (
          <ul className="divide-y divide-line" data-gecmis-listesi={liste.length}>
            {liste.map((t) => (
              <Tasima key={t.sira} t={t} sube={sube} dil={dil} yerel={yerel} />
            ))}
          </ul>
        ) : null}
        {hata ? (
          <p role="alert" className="text-sm text-bad">
            {m.gecmis.hata}
          </p>
        ) : null}
        {yukleniyor ? (
          <p role="status" className="flex items-center gap-2 text-sm text-ink-mute">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            {m.yukleniyor}
          </p>
        ) : hata || sonraki !== null ? (
          <div>
            <Button type="button" variant="secondary" size="lg" onClick={() => void oku(liste ? sonraki : null)} data-gecmis-devam="">
              {hata ? <RotateCw size={16} aria-hidden="true" /> : null}
              {hata ? m.yenidenDene : m.gecmis.dahaEski}
            </Button>
          </div>
        ) : null}
      </div>
    </details>
  );
}

function Tasima({ t, sube, dil, yerel }: { t: GecmisTasima; sube: string; dil: SubeDili; yerel: string }) {
  const dm = depoBolumuMetinleri(dil);
  const m = dm.tasima.gecmis;
  const [urunler, setUrunler] = useState<{ id: number; ad: string; adet: number }[] | null>(null);
  const [hata, setHata] = useState(false);
  const calisan = useRef(false);
  const ad = (y: GecmisTasima["kaynak"]) => (y ? bolumPayiAdi({ id: 0, ...y }, dm) : dm.bolumsuz);
  const oku = async () => {
    if (urunler || calisan.current) return;
    calisan.current = true;
    setHata(false);
    const r = await magazaBolumTasimasininUrunleri(sube, t.sira).catch(() => null);
    calisan.current = false;
    if (r?.ok) setUrunler(r.data.urunler);
    else setHata(true);
  };
  return (
    <li className="flex flex-col gap-0.5 py-3 text-sm" data-gecmis-tasima={t.sira}>
      <span className="font-medium text-ink [overflow-wrap:anywhere]">{m.satir(ad(t.kaynak), ad(t.hedef))}</span>
      <span className="text-xs text-ink-mute [overflow-wrap:anywhere]">
        <Zaman iso={t.an} yerel={yerel} />
        {t.kisi ? ` · ${t.kisi}` : ""}
        {t.urun ? ` · ${m.toplam(t.urun, t.adet)}` : ""}
      </span>
      {t.urun ? (
        <details onToggle={(e) => (e.currentTarget.open ? void oku() : undefined)}>
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-ink-soft underline">{m.urunler}</summary>
          {hata ? (
            <p role="alert" className="text-sm text-bad">
              {m.hata}
            </p>
          ) : urunler ? (
            <ul className="flex flex-col gap-1" data-gecmis-urunleri={urunler.length}>
              {urunler.map((u) => (
                <li key={u.id} className="flex justify-between gap-3">
                  <span className="min-w-0 text-ink-soft [overflow-wrap:anywhere]">{u.ad}</span>
                  <span className="shrink-0 text-ink tabular">{miktarMetni(u.adet, yerel)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-mute">{dm.tasima.yukleniyor}</p>
          )}
        </details>
      ) : null}
    </li>
  );
}
