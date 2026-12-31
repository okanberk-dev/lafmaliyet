"use client";

import { RotateCcw, RotateCw, Undo2, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { memo, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";

import { iconButtonClass } from "@/components/ui/button";
import {
  ayrintiOf,
  bakisiSinirla,
  cizimSirasi,
  dokunmaAlani,
  etiketYerleri,
  ETIKET_BOYU,
  gozCizgisi,
  KAMERA,
  koliSayisi,
  komsuRaf,
  maketKamerasi,
  maketYerlesimi,
  odaCizimi,
  paletCizimi,
  RAF,
  rafCizimi,
  type Bakis,
  type Nokta,
  type Yon,
} from "@/lib/perakende/depo-maketi";
import { depoMaketiMetinleri } from "@/lib/perakende/depo-maketi-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/*
 * Deponun üç boyutlu görünümü (docs/MAGAZA-STOK.md › Depo görünümü): her bölüm bir raf, kolileri adedi. Rafa ya da adına
 * dokununca bölüm seçilir; yana sürükleyince ve düğmelerle döner, seçili rafa yakınlaşır. Hesap src/lib/perakende/depo-maketi.ts'te,
 * çizim SVG: kütüphane yok, raflar gerçek düğmedir (Tab bir kez girer, ok tuşları gezer, Enter ve boşluk seçer). Telefonda dikey
 * kaydırma sayfanındır
 */

export interface MaketBolumu {
  /** "yok": bölümü olmayan mal, yerde palet */
  id: number | "yok";
  ad: string;
  urun: number;
  adet: number;
}

const OKLAR: Readonly<Record<string, Yon>> = { ArrowLeft: "sol", ArrowRight: "sag", ArrowUp: "yukari", ArrowDown: "asagi" };
const ILK: Bakis = { don: KAMERA.don, egim: KAMERA.egim, yakin: 1 };
/** Bundan az oynayan parmak dokunmuştur, sürüklememiştir */
const SURUKLEME_ESIGI = 7;
const SURE = 320;

/** Kısa ekranda (yatık telefon) görünüm ekrandan uzun olmaz */
const boyOf = (en: number, ekran: number) => Math.round(Math.max(240, Math.min(470, ekran * 0.62, Math.max(300, en * 0.62))));

function Dugme({ ad, ikon: Ikon, onClick, kapali = false }: { ad: string; ikon: LucideIcon; onClick: () => void; kapali?: boolean }) {
  return (
    <button type="button" aria-label={ad} title={ad} disabled={kapali} onClick={onClick} className={cn(iconButtonClass(), "size-11")}>
      <Ikon size={18} aria-hidden="true" />
    </button>
  );
}

function Maket({ dil, yer, bolumler, secili, onSec }: { dil: SubeDili; yer: string; bolumler: readonly MaketBolumu[]; secili: number | "yok" | null; onSec: (id: number | "yok") => void }) {
  const m = depoMaketiMetinleri(dil);
  const cerceve = useRef<HTMLDivElement>(null);
  const [{ en, ekran }, setOlcu] = useState({ en: 720, ekran: 900 });
  const [bakis, setBakis] = useState<Bakis>(ILK);
  const [odakta, setOdakta] = useState<number | null>(null);
  const surukleme = useRef<{ x: number; y: number; ilk: Bakis; oynadi: boolean } | null>(null);
  const kare = useRef(0);

  useEffect(() => {
    const el = cerceve.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w) setOlcu({ en: w, ekran: window.innerHeight });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(kare.current);
    };
  }, []);

  const boy = boyOf(en, ekran);
  const y = maketYerlesimi(bolumler.length, en / boy);
  const sira = bolumler.findIndex((b) => b.id === secili);
  const [odak, setOdak] = useState<Nokta | null>(null);
  const ortasi = (i: number): Nokta | null => (y.gozler[i] ? { x: y.gozler[i].x, y: RAF.boy / 2, z: y.gozler[i].z } : null);
  // Listeden seçilince ya da bölüm eklenince yakın görünüm seçili rafın üstünde kalır; maketten seçimde geçiş `sec`tedir
  const [onceki, setOnceki] = useState({ secili, sira, n: bolumler.length, sutun: y.sutun });
  if (onceki.secili !== secili || onceki.sira !== sira || onceki.n !== bolumler.length || onceki.sutun !== y.sutun) {
    setOnceki({ secili, sira, n: bolumler.length, sutun: y.sutun });
    // Aynı bölüm yer değiştirdiyse (ad, yeni bölüm, telefonun dönmesi) görünüm arkasından gider
    if (sira >= 0 && (odakta !== sira || onceki.secili === secili)) {
      setOdakta(sira);
      setOdak(ortasi(sira));
    }
  }
  const kamera = maketKamerasi(bakis, y, { en, boy }, odak);

  /** Yumuşak geçiş; hareketi azaltanda hemen */
  const gec = (hedef: Partial<Bakis>, nereye: Nokta | null = odak) => {
    cancelAnimationFrame(kare.current);
    const son = { ...bakis, ...hedef };
    const bitir = () => {
      setBakis(bakisiSinirla(son));
      setOdak(nereye);
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return bitir();
    let bas = 0;
    const [b0, o0] = [bakis, odak ?? nereye];
    const adim = (an: number) => {
      bas ||= an;
      const t = Math.min(1, (an - bas) / SURE);
      if (t >= 1) return bitir();
      const e = 1 - (1 - t) ** 3;
      const ara = (p: number, q: number) => p + (q - p) * e;
      setBakis({ don: ara(b0.don, son.don), egim: ara(b0.egim, son.egim), yakin: ara(b0.yakin, son.yakin) });
      if (o0 && nereye) setOdak({ x: ara(o0.x, nereye.x), y: nereye.y, z: ara(o0.z, nereye.z) });
      kare.current = requestAnimationFrame(adim);
    };
    kare.current = requestAnimationFrame(adim);
  };
  const sec = (i: number) => {
    setOdakta(i);
    onSec(bolumler[i].id);
    gec({}, ortasi(i));
  };
  const yakinlas = (kat: number) => gec({ yakin: bakisiSinirla({ ...bakis, yakin: bakis.yakin * kat }).yakin }, sira >= 0 ? ortasi(sira) : odak);

  const basildi = (e: PointerEvent) => {
    // İkinci parmak çevirmez: yakınlaştırma hareketi sayfanındır
    if (e.button !== 0 || !e.isPrimary) return;
    cancelAnimationFrame(kare.current);
    surukleme.current = { x: e.clientX, y: e.clientY, ilk: bakis, oynadi: false };
  };
  const oynadi = (e: PointerEvent<SVGSVGElement>) => {
    const s = surukleme.current;
    if (!s || !e.isPrimary || !(e.buttons & 1)) return;
    const [dx, dy] = [e.clientX - s.x, e.clientY - s.y];
    if (!s.oynadi) {
      if (Math.hypot(dx, dy) < SURUKLEME_ESIGI) return;
      s.oynadi = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setBakis(bakisiSinirla({ ...s.ilk, don: s.ilk.don - dx * 0.45, egim: s.ilk.egim + dy * 0.3 }));
  };
  /** Sürükleme bitince gelen tıklama seçim değildir */
  const tiklandi = (e: MouseEvent) => {
    if (surukleme.current?.oynadi) e.stopPropagation();
    surukleme.current = null;
  };

  const sirali = cizimSirasi(y.gozler, kamera.yer);
  // Ölçü bölümlerin en dolusudur: bölümsüz malın yığını rafları boş göstermesin
  const enCok = Math.max(0, ...bolumler.map((b) => (b.id === "yok" ? 0 : b.adet)));
  const oda = odaCizimi(kamera, y);
  const merkezler = y.gozler.map((g) => kamera.yansit({ ...g, y: RAF.boy / 2 }));
  const tusta = odakta !== null && odakta < bolumler.length ? odakta : Math.max(0, sira);
  const tus = (e: KeyboardEvent<SVGGElement>, i: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      // Basılı tutulan tuş seçimi açıp kapatmaz
      if (!e.repeat) sec(i);
      return;
    }
    const yon = OKLAR[e.key];
    if (!yon) return;
    e.preventDefault();
    const k = komsuRaf(merkezler, i, yon);
    setOdakta(k);
    // Yakınken odak ekranın dışına çıkmasın
    if (bakis.yakin > 1) gec({}, ortasi(k));
    cerceve.current?.querySelector<SVGGElement>(`[data-maket-rafi="${bolumler[k].id}"]`)?.focus();
  };
  const tepe = (i: number, h: number) => kamera.yansit({ ...y.gozler[i], y: h });
  const rafBoyu = (i: number) => (bolumler[i].id === "yok" ? 1.35 : RAF.boy);
  const etiketler = etiketYerleri(
    bolumler.map((b, i) => ({ sira: i, ad: b.ad, tepe: tepe(i, rafBoyu(i) + 0.25) })),
    [...(sira >= 0 ? [sira] : []), ...sirali.toReversed().filter((i) => i !== sira)],
    { en, boy },
  );
  const ayrinti = ayrintiOf(bolumler.length);

  return (
    <div className="depo-maketi overflow-hidden rounded-card bg-surface ring-1 ring-line" data-depo-maketi={bolumler.length}>
      <div ref={cerceve}>
        <svg
          viewBox={`0 0 ${en} ${boy}`}
          role="group"
          aria-label={m.maket(yer, bolumler.length)}
          className="block w-full cursor-grab touch-pan-y select-none active:cursor-grabbing"
          onPointerDown={basildi}
          onPointerMove={oynadi}
          onClickCapture={tiklandi}
        >
          <g aria-hidden="true">
            {oda.kalinlik.map((d) => (
              <path key={d} d={d} className="kalinlik" />
            ))}
            <path d={oda.zemin} className="zemin" />
            {oda.duvarlar.map((w) => (
              <path key={w.d} d={w.d} className={w.yuz === "on" ? "duvar" : "duvar-yan"} />
            ))}
            {y.gozler.map((g, i) => (
              <path key={bolumler[i].id} d={gozCizgisi(kamera, g)} className={cn("goz", i === sira && "secili")} />
            ))}
          </g>
          {sirali.map((i) => {
            const b = bolumler[i];
            const koli = koliSayisi(b.adet, enCok || b.adet);
            const raf = b.id === "yok" ? { arkaDirek: "", onDirek: "", parcalar: paletCizimi(kamera, y.gozler[i], koli) } : rafCizimi(kamera, y.gozler[i], koli, b.id, ayrinti);
            return (
              <g
                key={b.id}
                role="button"
                tabIndex={i === tusta ? 0 : -1}
                aria-pressed={i === sira}
                aria-label={m.raf(b.ad, b.urun, b.adet)}
                className={cn("raf", i === sira && "secili")}
                onClick={() => sec(i)}
                onKeyDown={(e) => tus(e, i)}
                data-maket-rafi={b.id}
              >
                <path d={dokunmaAlani(kamera, y.gozler[i])} className="alan" />
                {raf.arkaDirek ? <path d={raf.arkaDirek} className="direk" /> : null}
                {raf.parcalar.map((p, j) => (
                  <path key={j} d={p.d} className={`${p.tur}-${p.yuz}`} />
                ))}
                {raf.onDirek ? <path d={raf.onDirek} className="direk" /> : null}
              </g>
            );
          })}
          {/* Öndeki rafların arkasında kalan seçili raf da belli olsun */}
          {sira >= 0 ? <path d={dokunmaAlani(kamera, y.gozler[sira])} className="secili-iz" aria-hidden="true" /> : null}
          {etiketler.map((e) => {
            const dip = tepe(e.sira, rafBoyu(e.sira));
            return (
              <g key={bolumler[e.sira].id} aria-hidden="true" className={cn("etiket", e.sira === sira && "secili")} onClick={() => sec(e.sira)}>
                <path d={`M${dip.x} ${dip.y}L${e.x} ${e.y + ETIKET_BOYU / 2}`} className="ip" />
                <rect x={e.x - e.en / 2} y={e.y - ETIKET_BOYU / 2} width={e.en} height={ETIKET_BOYU} rx={6} />
                <text x={e.x} y={e.y + 4.2} textAnchor="middle">
                  {e.yazi}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line py-1 pr-1 pl-4">
        <p className="min-w-0 flex-1 basis-56 py-1 text-xs text-ink-mute">
          {m.anahtar}. {m.ipucu}
        </p>
        <div className="-ml-3 flex sm:ml-0">
          <Dugme ad={m.solaCevir} ikon={RotateCw} onClick={() => gec({ don: bakis.don + 45 })} />
          <Dugme ad={m.sagaCevir} ikon={RotateCcw} onClick={() => gec({ don: bakis.don - 45 })} />
          <Dugme ad={m.uzaklas} ikon={ZoomOut} onClick={() => yakinlas(1 / 1.6)} kapali={bakis.yakin <= KAMERA.yakinEnAz} />
          <Dugme ad={m.yakinlas} ikon={ZoomIn} onClick={() => yakinlas(1.6)} kapali={bakis.yakin >= KAMERA.yakinEnCok} />
          <Dugme ad={m.basaAl} ikon={Undo2} onClick={() => gec(ILK)} />
        </div>
      </div>
    </div>
  );
}

/** Sayfada ad yazarken yeniden çizilmez */
export const DepoMaketi = memo(Maket);
