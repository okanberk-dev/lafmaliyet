"use client";

import { Check, ChevronDown, Loader2, MapPin } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fieldControl } from "@/components/ui/form";
import { sonBolumEkle, sonBolumlerUste } from "@/lib/perakende/depo-bolumu";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/*
 * Deponun bölümünü seçme (docs/MAGAZA-STOK.md › Depo bölümleri): okutma ekranında (sayfa penceresi), kamera penceresinde (koyu
 * görünüm; kamera-okutma.tsx › bolum) ve okutmaların bölümü değişirken aynı liste. Son kullanılan üç bölüm üstte, sonra hepsi ada
 * göre, sonda Bölümsüz; düğmeler büyük (eldivenle basılır). Bölüm çoksa üstte arama
 */

export interface SecilecekBolum {
  id: number;
  ad: string;
}

/** Bu kadar bölümden fazlasında arama kutusu görünür */
const ARAMA_ESIGI = 12;

export function BolumListesi({
  dil,
  bolumler,
  sonlar = [],
  secili,
  haric,
  koyu = false,
  disabled = false,
  bolumsuzYok = false,
  onSec,
}: {
  dil: SubeDili;
  /** Etkin bölümler, ada göre */
  bolumler: readonly SecilecekBolum[];
  sonlar?: readonly number[];
  /** null: Bölümsüz; undefined: seçili yok */
  secili?: number | null;
  /** Listede gösterilmeyen (taşırken kaynağın kendisi); null: Bölümsüz */
  haric?: number | null;
  /** Kamera penceresinin koyu zemini */
  koyu?: boolean;
  disabled?: boolean;
  /** Bölüm sayımı: Bölümsüz seçilemez */
  bolumsuzYok?: boolean;
  onSec: (id: number | null) => void;
}) {
  const m = depoBolumuMetinleri(dil);
  const [ara, setAra] = useState("");
  const gorunen = useMemo(() => bolumler.filter((b) => b.id !== haric), [bolumler, haric]);
  const q = ara.trim().toLocaleLowerCase(dil);
  const { sonlar: ust, oteki } = useMemo(() => {
    if (q) return { sonlar: [], oteki: gorunen.filter((b) => b.ad.toLocaleLowerCase(dil).includes(q)) };
    return gorunen.length > 3 ? sonBolumlerUste(gorunen, sonlar) : { sonlar: [], oteki: [...gorunen] };
  }, [gorunen, sonlar, q, dil]);

  const dugme = (id: number | null, ad: string) => (
    <li key={id ?? "yok"}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onSec(id)}
        aria-pressed={secili === id}
        data-bolum-secenegi={id ?? "yok"}
        className={cn(
          "flex min-h-14 w-full cursor-pointer touch-manipulation items-center justify-between gap-3 rounded-card px-4 py-2.5 text-left text-base font-medium [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
          koyu
            ? cn("focus-visible:ring-white/70", secili === id ? "bg-[#c0f21e] text-black" : "bg-white/12 text-white hover:bg-white/20")
            : cn("ring-1 ring-inset focus-visible:ring-accent", secili === id ? "bg-accent-soft text-ink ring-accent" : "bg-surface text-ink ring-line hover:bg-sunken"),
        )}
      >
        <span className="min-w-0">{ad}</span>
        {secili === id ? <Check size={18} className="shrink-0" aria-hidden="true" /> : null}
      </button>
    </li>
  );
  const baslik = (metin: string) => <h3 className={cn("text-[13px] font-medium", koyu ? "text-white/70" : "text-ink-soft")}>{metin}</h3>;
  const izgara = "grid grid-cols-1 gap-2 min-[420px]:grid-cols-2";

  return (
    <div className="flex flex-col gap-3" data-bolum-listesi="" data-barkod-yok="">
      {bolumler.length > ARAMA_ESIGI ? (
        <input
          type="search"
          value={ara}
          onChange={(e) => setAra(e.target.value)}
          aria-label={m.secici.ara}
          placeholder={m.secici.ara}
          autoComplete="off"
          className={cn(koyu ? "h-11 rounded-full bg-white/12 px-4 text-white outline-none placeholder:text-white/60 focus-visible:ring-2 focus-visible:ring-white/70" : cn(fieldControl, "h-11"))}
        />
      ) : null}
      {ust.length ? (
        <>
          {baslik(m.secici.sonlar)}
          <ul className={izgara}>{ust.map((b) => dugme(b.id, b.ad))}</ul>
          {baslik(m.secici.hepsi)}
        </>
      ) : null}
      {q && !oteki.length ? <p className={cn("text-sm", koyu ? "text-white/70" : "text-ink-mute")}>{m.secici.bulunamadi}</p> : null}
      <ul className={izgara}>
        {oteki.map((b) => dugme(b.id, b.ad))}
        {q || haric === null || bolumsuzYok ? null : dugme(null, m.bolumsuz)}
      </ul>
    </div>
  );
}

/** Okutma ekranında şimdiki bölüm: her zaman görünen büyük düğme; basınca liste penceresi */
export function BolumSecici({
  dil,
  bolumler,
  sonlar,
  secili,
  ad,
  disabled,
  bolumsuzYok,
  onSec,
}: {
  dil: SubeDili;
  bolumler: readonly SecilecekBolum[];
  sonlar: readonly number[];
  secili: number | null;
  /** Seçili bölümün görünen adı (Bölümsüz dahil) */
  ad: string;
  disabled?: boolean;
  bolumsuzYok?: boolean;
  onSec: (id: number | null) => void;
}) {
  const m = depoBolumuMetinleri(dil);
  const [acik, setAcik] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setAcik(true)}
        aria-haspopup="dialog"
        data-bolum-secici={secili ?? "yok"}
        className="flex min-h-14 w-full cursor-pointer touch-manipulation items-center gap-3 rounded-card bg-sunken px-4 py-2 text-left ring-1 ring-line ring-inset hover:bg-line/40 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      >
        <MapPin size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] text-ink-soft">{m.bolum}</span>
          <span className="block text-base font-semibold text-ink [overflow-wrap:anywhere]">{ad}</span>
        </span>
        <ChevronDown size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
      </button>
      <Dialog open={acik} onClose={() => setAcik(false)} title={m.secici.sec} closeLabel={m.secici.kapat}>
        <div lang={dil}>
          <BolumListesi
            dil={dil}
            bolumler={bolumler}
            sonlar={sonlar}
            secili={secili}
            bolumsuzYok={bolumsuzYok}
            onSec={(id) => {
              onSec(id);
              setAcik(false);
            }}
          />
        </div>
      </Dialog>
    </>
  );
}

/**
 * Taşıma penceresi: hedef bölümün seçimi; `onay` verilirse seçimden sonra tek cümlelik onay istenir. Cümle, süren iş ve hata kayan
 * listenin dışında, altbilgidedir: bölüm çok olsa da ekranda kalır. İş sürerken liste kapalı; değişmeyen seçimin işareti kalkar
 */
export function BolumTasi({
  dil,
  baslik,
  aciklama,
  bolumler,
  sonlar,
  haric,
  bekliyor,
  hata,
  onay,
  bolumsuzYok,
  onKapat,
  onSec,
}: {
  dil: SubeDili;
  baslik: string;
  aciklama?: string;
  bolumler: readonly SecilecekBolum[];
  sonlar: readonly number[];
  haric: number | null;
  bekliyor: boolean;
  hata: string | null;
  onay?: (hedef: string) => string;
  bolumsuzYok?: boolean;
  onKapat: () => void;
  onSec: (id: number | null) => void;
}) {
  const m = depoBolumuMetinleri(dil);
  const [hedef, setHedef] = useState<number | null | undefined>(undefined);
  const hedefAdi = hedef === undefined ? "" : hedef === null ? m.bolumsuz : (bolumler.find((b) => b.id === hedef)?.ad ?? "");
  const sec = (id: number | null) => {
    setHedef(id);
    if (!onay) onSec(id);
  };
  const cumle = onay && hedef !== undefined ? onay(hedefAdi) : null;
  const notlar =
    cumle || hata || bekliyor ? (
      <div className="flex basis-full flex-col gap-2 text-sm text-ink" lang={dil}>
        {cumle ? (
          <p role="status" className="rounded-card bg-warn-soft px-4 py-3 [overflow-wrap:anywhere]" data-bolum-tasi-metni="">
            {cumle}
          </p>
        ) : null}
        {bekliyor ? (
          <p role="status" className="flex items-center gap-2 text-ink-mute" data-bolum-tasi-durumu="">
            <Loader2 size={16} className="shrink-0 animate-spin" aria-hidden="true" />
            {m.belge.degisiyor}
          </p>
        ) : hata ? (
          <p role="alert" className="rounded-card bg-bad-soft px-4 py-3" data-bolum-tasi-hatasi="">
            {hata}
          </p>
        ) : null}
      </div>
    ) : null;
  return (
    <Dialog
      open
      onClose={() => !bekliyor && onKapat()}
      title={baslik}
      description={aciklama}
      closeLabel={m.secici.kapat}
      footer={
        onay ? (
          <>
            {notlar}
            <Button variant="ghost" size="lg" onClick={onKapat} disabled={bekliyor}>
              {m.vazgec}
            </Button>
            <Button variant="primary" size="lg" disabled={hedef === undefined || bekliyor} onClick={() => hedef !== undefined && onSec(hedef)} data-bolum-tasi-onay="">
              {m.belge.hepsini}
            </Button>
          </>
        ) : (
          (notlar ?? undefined)
        )
      }
    >
      <div lang={dil} data-bolum-tasi="">
        <BolumListesi dil={dil} bolumler={bolumler} sonlar={sonlar} secili={onay || !hata ? hedef : undefined} haric={haric} disabled={bekliyor} bolumsuzYok={bolumsuzYok} onSec={sec} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Son kullanılanlar (cihazda, şube başına)

const sonAnahtari = (sube: string) => `asilpos.bolum.son:${sube}`;

export function sonBolumleriOku(sube: string): number[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(sonAnahtari(sube)) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x) && x > 0) : [];
  } catch {
    return [];
  }
}

export function sonBolumuYaz(sube: string, id: number): number[] {
  const yeni = sonBolumEkle(sonBolumleriOku(sube), id);
  try {
    localStorage.setItem(sonAnahtari(sube), JSON.stringify(yeni));
  } catch {
    // depo yok: sıra yalnız ada göre
  }
  return yeni;
}
