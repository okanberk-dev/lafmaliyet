"use client";

import { AlertTriangle, Check, ChevronDown, Loader2, MapPin, Plus } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { KodluSatir } from "@/components/panel/kapali-metni";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fieldControl } from "@/components/ui/form";
import { bolumAdiMetinleri } from "@/lib/perakende/bolum-adi-metin";
import { sonBolumEkle, sonBolumlerUste } from "@/lib/perakende/depo-bolumu";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { adAnahtari } from "@/lib/perakende/ic-depo";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/*
 * Yerin bölümünü seçme (docs/MAGAZA-STOK.md › Depo bölümleri): okutma ekranında (sayfa penceresi), kamera penceresinde (koyu
 * görünüm; kamera-okutma.tsx › bolum) ve okutmaların bölümü değişirken aynı liste. Son kullanılan üç bölüm üstte, sonra hepsi ada
 * göre, sonda Bölümsüz; düğmeler büyük (eldivenle basılır). Bölüm çoksa üstte arama. Ad burada ne yazılır ne düzeltilir: yeni
 * bölümün adını sistem verir (`yeni`); bölümü olmayan yerde hazır bölümler öbürleri gibi durur, varsa listenin altında tek düğme
 */

export interface SecilecekBolum {
  id: number;
  ad: string;
  /** Adın altında: bölümü seçmiş öbür belge */
  not?: string;
}

/** Sistemin adlandırdığı, daha kaydedilmemiş bölümler (bolum-numarasi.ts) */
export interface YeniBolumler {
  adlar: readonly string[];
  /** Hazır bölümlerin altında: numaralar neden 1'den başlamıyor */
  not?: string;
  onSec: (ad: string) => void;
}

/** Liste açıldı, kapandı ya da sayfadan kalktı: ekran açık listede okutma yazmaz */
function useAcikBildir(acik: boolean, onAcik?: (acik: boolean) => void) {
  useEffect(() => {
    if (!acik || !onAcik) return;
    onAcik(true);
    return () => onAcik(false);
  }, [acik, onAcik]);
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
  yeni,
  eklenebilir = [],
  uyari = null,
  onAcik,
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
  /** Yeni bölüm açılabilen yerde */
  yeni?: YeniBolumler;
  /** Yerin sayımda olmayan bölümleri: basınca sayıma girer ve seçilir */
  eklenebilir?: readonly SecilecekBolum[];
  /** Ekranın okutma uyarısı: pencere açıkken arkada kalmasın */
  uyari?: string | null;
  /** Pencerede yalnız açıkken duran liste (Bölüm ekle, kamera): göründü ya da kalktı */
  onAcik?: (acik: boolean) => void;
  onSec: (id: number | null) => void;
}) {
  const m = depoBolumuMetinleri(dil);
  const am = bolumAdiMetinleri(dil);
  useAcikBildir(true, onAcik);
  const [ara, setAra] = useState("");
  const hicYok = !bolumler.length && !eklenebilir.length;
  const gorunen = useMemo(() => bolumler.filter((b) => b.id !== haric), [bolumler, haric]);
  const q = adAnahtari(ara);
  const { sonlar: ust, oteki } = useMemo(() => {
    if (q) return { sonlar: [], oteki: gorunen.filter((b) => adAnahtari(b.ad).includes(q)) };
    return gorunen.length > 3 ? sonBolumlerUste(gorunen, sonlar) : { sonlar: [], oteki: [...gorunen] };
  }, [gorunen, sonlar, q]);

  const kart = (ad: string, basili: boolean, bas: () => void, isaret: Record<`data-${string}`, string | number>, not?: string) => (
    <button
      type="button"
      disabled={disabled}
      onClick={bas}
      aria-pressed={basili}
      {...isaret}
      className={cn(
        "flex h-full min-h-14 w-full cursor-pointer touch-manipulation items-center justify-between gap-3 rounded-card px-4 py-2.5 text-left text-base font-medium [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
        koyu
          ? cn("focus-visible:ring-white/70", basili ? "bg-[#c0f21e] text-black" : "bg-white/12 text-white hover:bg-white/20")
          : cn("ring-1 ring-inset focus-visible:ring-accent", basili ? "bg-accent-soft text-ink ring-accent" : "bg-surface text-ink ring-line hover:bg-sunken"),
      )}
    >
      <span className="min-w-0">
        {ad}
        {not ? <span className={cn("block text-[13px] font-normal", koyu ? (basili ? "text-black/70" : "text-white/70") : "text-ink-mute")}>{not}</span> : null}
      </span>
      {basili ? <Check size={18} className="shrink-0" aria-hidden="true" /> : null}
    </button>
  );
  const dugme = (id: number | null, ad: string, not?: string) => kart(ad, secili === id, () => onSec(id), { "data-bolum-secenegi": id ?? "yok" }, not);
  const satir = (b: SecilecekBolum) => <li key={b.id}>{dugme(b.id, b.ad, b.not)}</li>;
  const baslik = (metin: string) => <h3 className={cn("text-[13px] font-medium", koyu ? "text-white/70" : "text-ink-soft")}>{metin}</h3>;
  const soluk = cn("text-sm", koyu ? "text-white/70" : "text-ink-mute");
  const izgara = "grid grid-cols-1 gap-2 min-[420px]:grid-cols-2";

  const suzulmus = q ? eklenebilir.filter((b) => adAnahtari(b.ad).includes(q)) : eklenebilir;
  return (
    <div className="flex flex-col gap-3" data-bolum-listesi="" data-barkod-yok="">
      {uyari ? (
        <p role="alert" className={cn("flex items-start gap-2 rounded-card px-3 py-2 text-sm", koyu ? "bg-white/12 text-white" : "bg-bad-soft text-ink")} data-liste-uyarisi="">
          <AlertTriangle size={18} className={cn("mt-0.5 shrink-0", koyu ? "" : "text-bad")} aria-hidden="true" />
          {uyari}
        </p>
      ) : null}
      {yeni && hicYok ? (
        <div className={cn(soluk, "flex flex-col gap-1")}>
          <p>{am.bolumYok}</p>
          {yeni.not ? <p>{yeni.not}</p> : null}
        </div>
      ) : null}
      {bolumler.length + eklenebilir.length > ARAMA_ESIGI ? (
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
          <ul className={izgara}>{ust.map(satir)}</ul>
          {baslik(m.secici.hepsi)}
        </>
      ) : null}
      {q && !oteki.length && !suzulmus.length ? <p className={soluk}>{m.secici.bulunamadi}</p> : null}
      <ul className={izgara}>
        {oteki.map(satir)}
        {yeni && hicYok ? yeni.adlar.map((ad) => <li key={ad}>{kart(ad, false, () => yeni.onSec(ad), { "data-yeni-bolum": ad })}</li>) : null}
        {q || haric === null || bolumsuzYok ? null : <li key="yok">{dugme(null, m.bolumsuz)}</li>}
      </ul>
      {suzulmus.length ? (
        <>
          {baslik(m.secici.sayimdaOlmayan)}
          <ul className={izgara} data-eklenebilir-bolumler="">
            {suzulmus.map(satir)}
          </ul>
        </>
      ) : null}
      {yeni && !hicYok
        ? yeni.adlar.map((ad) => (
            <button
              key={ad}
              type="button"
              disabled={disabled}
              onClick={() => yeni.onSec(ad)}
              data-yeni-bolum={ad}
              className={cn(
                "flex min-h-14 w-full cursor-pointer touch-manipulation items-center gap-3 rounded-card border border-dashed px-4 py-2.5 text-left text-base font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60",
                koyu ? "border-white/50 text-white hover:bg-white/12 focus-visible:ring-white/70" : "border-line-strong text-ink hover:bg-sunken focus-visible:ring-accent",
              )}
            >
              <Plus size={18} className="shrink-0" aria-hidden="true" />
              {am.yeniEkle(ad)}
            </button>
          ))
        : null}
    </div>
  );
}

/** Yeni bölüm seçilince listenin penceresi de kapanır */
export const kapatan = (yeni: YeniBolumler | undefined, kapat: () => void): YeniBolumler | undefined =>
  yeni && {
    ...yeni,
    onSec: (ad) => {
      yeni.onSec(ad);
      kapat();
    },
  };

/**
 * Okutma ekranında şimdiki bölüm: her zaman görünen büyük düğme; basınca liste penceresi. `kucuk`: yerin bölümü yokken yan düğme.
 * Sayımları topla ekranında her sayımın kendi düğmesi vardır: `etiket` hangisi olduğunu söyler
 */
export function BolumSecici({
  dil,
  bolumler,
  sonlar,
  secili,
  ad,
  etiket,
  aciklama,
  altYazi,
  disabled,
  bolumsuzYok,
  yeni,
  eklenebilir,
  kucuk = false,
  uyari = null,
  onAcik,
  onSec,
}: {
  dil: SubeDili;
  bolumler: readonly SecilecekBolum[];
  sonlar: readonly number[];
  secili: number | null;
  /** Seçili bölümün görünen adı (Bölümsüz dahil) */
  ad: string;
  /** Neyin bölümü ("Sayım #5"): düğmenin okunan adında ve pencerenin başlığında */
  etiket?: string;
  /** Pencerenin başında, listenin üstünde */
  aciklama?: string;
  /** Düğmenin altında duran yazıların `id`leri: düğmeyle okunur */
  altYazi?: string;
  disabled?: boolean;
  bolumsuzYok?: boolean;
  yeni?: YeniBolumler;
  eklenebilir?: readonly SecilecekBolum[];
  kucuk?: boolean;
  /** Ekranın okutma uyarısı: pencere açıkken arkada kalmasın */
  uyari?: string | null;
  onAcik?: (acik: boolean) => void;
  onSec: (id: number | null) => void;
}) {
  const m = depoBolumuMetinleri(dil);
  const [acik, setAcik] = useState(false);
  useAcikBildir(acik, onAcik);
  const kapanan = kapatan(yeni, () => setAcik(false));
  const pencere = (dugme: ReactNode) => (
    <>
      {dugme}
      <Dialog open={acik} onClose={() => setAcik(false)} title={etiket ? `${etiket}: ${m.secici.sec}` : m.secici.sec} description={aciklama} closeLabel={m.secici.kapat}>
        <div lang={dil}>
          <BolumListesi
            dil={dil}
            uyari={uyari}
            bolumler={bolumler}
            sonlar={sonlar}
            secili={secili}
            bolumsuzYok={bolumsuzYok}
            {...(kapanan ? { yeni: kapanan } : {})}
            {...(eklenebilir ? { eklenebilir } : {})}
            onSec={(id) => {
              onSec(id);
              setAcik(false);
            }}
          />
        </div>
      </Dialog>
    </>
  );
  if (kucuk)
    return pencere(
      <Button variant="secondary" size="lg" disabled={disabled} onClick={() => setAcik(true)} aria-haspopup="dialog" data-bolum-secici={secili ?? "yok"}>
        <MapPin size={18} aria-hidden="true" />
        {m.secici.sec}
      </Button>,
    );
  return pencere(
    <button
      type="button"
      disabled={disabled}
      onClick={() => setAcik(true)}
      aria-haspopup="dialog"
      aria-label={etiket ? `${etiket}, ${m.bolum}: ${ad}` : undefined}
      aria-describedby={altYazi}
      data-bolum-secici={secili ?? "yok"}
      className="flex min-h-14 w-full cursor-pointer touch-manipulation items-center gap-3 rounded-card bg-sunken px-4 py-2 text-left ring-1 ring-line ring-inset hover:bg-line/40 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
    >
      <MapPin size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-ink-soft">{m.bolum}</span>
        <span className="block text-base font-semibold text-ink [overflow-wrap:anywhere]">{ad}</span>
      </span>
      <ChevronDown size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
    </button>,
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
            <KodluSatir metin={hata} />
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

const SON_YOK: number[] = [];
const abonelik = () => () => {};
let okunan: { ham: string | null; liste: number[] } = { ham: null, liste: SON_YOK };
/** Sayfa açılırken son kullanılanlar; sunucuda boştur, tarayıcıda yerinden okunur */
export function useSonBolumler(sube: string): number[] {
  return useSyncExternalStore(
    abonelik,
    () => {
      try {
        const ham = localStorage.getItem(sonAnahtari(sube));
        if (ham !== okunan.ham) okunan = { ham, liste: sonBolumleriOku(sube) };
        return okunan.liste;
      } catch {
        return SON_YOK;
      }
    },
    () => SON_YOK,
  );
}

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
