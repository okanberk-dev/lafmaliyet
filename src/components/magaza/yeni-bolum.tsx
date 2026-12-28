"use client";

import { Check, Loader2, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { bolumAdiKarari, type AdliBolum, type BolumAdiKarari } from "@/lib/perakende/bolum-adi";
import { bolumAdiMetinleri } from "@/lib/perakende/bolum-adi-metin";
import { BOLUM_AD_EN_COK, BOLUM_ADI_HATASI } from "@/lib/perakende/depo-bolumu";
import { depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

/*
 * Bölüm adı yazma alanı (docs/MAGAZA-STOK.md › Bölüm adları): sayım açarken, sayarken ve kamera penceresinde aynı alan ve aynı kural
 * (bolum-adi.ts). Aynı ad yeniden açılmaz, seçilir; arşivdeki ad geri önerilir, benzeyen ad sorulur, okutulan barkod ad olmaz.
 *
 * Alan `data-barkod-yok` işaretli bir öğenin içinde DURMAZ: el terminalinin dize biçimindeki okutması adın içine yazılırdı.
 * Açık olduğu sürece ekran okutma yazmaz (`onAcik`), okutma sessizce eski bölüme de girmez
 */

/** Ekranın bölüm adlarıyla yaptıkları: aynı nesne listede, soruda ve kamera penceresinde */
export interface BolumAdlari {
  /** Yerin kayıtlı bütün adları, arşivdekiler dahil */
  hepsi: readonly AdliBolum[];
  /** Önceki sayımların raf notlarından */
  oneriler: readonly string[];
  /** Yerin hiç bölümü yokken alanın üstünde */
  bos?: string;
  /** Katalog bu kodu tanıyor (okutulan barkod) */
  taniyor?: (kod: string) => boolean;
  /** Ad alanı açıldı ya da kapandı */
  onAcik?: (acik: boolean) => void;
  /** Alan açıkken okutulan yazılmadı: nedeni alanın içinde (alan pencerede de durur, ekranın uyarısı onun arkasında kalırdı) */
  okutma?: string | null;
  /** Yeni (ya da arşivden geri gelen) ad; dönen cümle alanda görünür, null: seçildi */
  onYeni: (ad: string) => Promise<string | null> | string | null;
  /** Yazılan ad kayıtlı: o bölüm seçilir */
  onVar: (b: AdliBolum) => void;
  /** Ad düzeltme (`stok.onay`); dönen cümle alanda görünür */
  onDuzelt?: (id: number, ad: string) => Promise<string | null>;
}

const CIP = "min-h-11 cursor-pointer touch-manipulation rounded-card px-3.5 py-2 text-left text-sm font-medium [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60";

/** Kamera penceresi hep siyahtır: ana düğme pencerenin yeşili, ikincisi yarı saydam (kamera-okutma.tsx'teki gibi) */
const ANA_KOYU = "bg-[#c0f21e] font-semibold text-black hover:bg-[#c0f21e]/90 focus-visible:ring-white/70 focus-visible:ring-offset-black dark:focus-visible:ring-offset-black";
const IKINCI_KOYU = "bg-white/12 text-white hover:bg-white/20 focus-visible:ring-white/70 focus-visible:ring-offset-black dark:focus-visible:ring-offset-black";
const SORU_DUGMESI = "h-auto min-h-11 py-2 whitespace-normal [overflow-wrap:anywhere]";
const ana = (koyu: boolean, ek = "") => (koyu ? ({ variant: "dark", className: cn(ANA_KOYU, ek) } as const) : ({ variant: "primary", className: ek } as const));
const ikinci = (koyu: boolean, acikta: "secondary" | "ghost", ek = "") => (koyu ? ({ variant: "neutral", className: cn(IKINCI_KOYU, ek) } as const) : ({ variant: acikta, className: ek } as const));

export function YeniBolum({ dil, adlar, koyu = false, aciklama, kapanmaz = false, onKapat }: { dil: SubeDili; adlar: BolumAdlari; koyu?: boolean; aciklama?: string; kapanmaz?: boolean; onKapat: () => void }) {
  const m = bolumAdiMetinleri(dil);
  const [soru, setSoru] = useState<Extract<BolumAdiKarari, { durum: "arsiv" | "benzer" }> | null>(null);
  const { ad, setAd, hata, setHata, bekliyor, kaydet, kutu } = useAdAlani(adlar.onAcik);

  const gonder = (yazilan: string, ayri = false) => {
    if (bekliyor) return;
    const k = bolumAdiKarari(yazilan, adlar.hepsi, { ayri, taniyor: adlar.taniyor });
    setSoru(null);
    if (k.durum === "hata") {
      setHata(depoBolumuHatasi(dil, BOLUM_ADI_HATASI[k.neden]));
      // Okutulan kod kutuda kalmaz: ardından yazılan ad ona eklenmesin
      if (k.neden === "barkod") setAd("");
      kutu.current?.focus();
    } else if (k.durum === "var") {
      adlar.onVar(k.bolum);
      onKapat();
    } else if (k.durum === "yeni") kaydet(() => adlar.onYeni(k.ad), onKapat);
    else {
      setHata(null);
      setSoru(k);
    }
  };
  const evet = () => {
    if (!soru) return;
    if (soru.durum === "benzer" && !soru.bolum.arsiv) {
      adlar.onVar(soru.bolum);
      onKapat();
    } else kaydet(() => adlar.onYeni(soru.bolum.ad), onKapat);
  };
  const yumusak = koyu ? "text-white/70" : "text-ink-mute";

  return (
    <div role="group" aria-label={m.yeni} className={cn("flex flex-col gap-3", !koyu && "rounded-card bg-sunken p-4 ring-1 ring-line ring-inset")} data-yeni-bolum-formu="">
      {aciklama ? <p className={cn("text-sm", koyu ? "text-white" : "text-ink")}>{aciklama}</p> : null}
      <AdKutusu etiket={m.ad} ornek={m.ornek} ad={ad} koyu={koyu} kutu={kutu} bekliyor={bekliyor} onAd={(v) => (setAd(v), setSoru(null), setHata(null))} onEnter={() => gonder(ad)} />
      {hata || adlar.okutma ? <Hata metin={hata ?? adlar.okutma!} koyu={koyu} /> : null}
      {soru ? (
        <div role="alert" className={cn("flex flex-col gap-2 rounded-card px-4 py-3 text-sm", koyu ? "bg-white/12 text-white" : "bg-warn-soft text-ink")} data-bolum-adi-sorusu={soru.durum}>
          <p className="[overflow-wrap:anywhere]">{soru.durum === "arsiv" ? m.arsivde(soru.bolum.ad) : m.benzer(soru.bolum.ad)}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="lg" disabled={bekliyor} onClick={evet} {...ana(koyu, SORU_DUGMESI)} data-ad-evet="">
              {soru.durum === "arsiv" ? m.geriAlSec : m.evet(soru.bolum.ad)}
            </Button>
            <Button type="button" size="lg" disabled={bekliyor} onClick={() => (soru.durum === "arsiv" ? setSoru(null) : gonder(soru.ad, true))} {...ikinci(koyu, "secondary", SORU_DUGMESI)} data-ad-hayir="">
              {soru.durum === "arsiv" ? m.vazgec : m.ayri(soru.ad)}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="lg" {...ana(koyu)} disabled={bekliyor} aria-busy={bekliyor || undefined} onClick={() => gonder(ad)} data-ekle-ve-sec="">
            {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
            {bekliyor ? m.ekleniyor : m.ekleVeSec}
          </Button>
          {kapanmaz ? null : (
            <Button type="button" size="lg" {...ikinci(koyu, "ghost")} disabled={bekliyor} onClick={onKapat} data-yeni-bolum-vazgec="">
              {m.vazgec}
            </Button>
          )}
        </div>
      )}
      {adlar.oneriler.length && !soru ? (
        <div className="flex flex-col gap-2">
          <h4 className={cn("text-[13px] font-medium", yumusak)}>{m.oneriler}</h4>
          <ul className="flex flex-wrap gap-2" data-raf-notu-onerileri="">
            {adlar.oneriler.map((x) => (
              <li key={x}>
                <button
                  type="button"
                  disabled={bekliyor}
                  onClick={() => gonder(x)}
                  className={cn(CIP, koyu ? "bg-white/12 text-white hover:bg-white/20 focus-visible:ring-white/70" : "bg-surface text-ink ring-1 ring-line ring-inset hover:bg-line/40 focus-visible:ring-accent")}
                >
                  {x}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** Kayıtlı bölümün adını yerinde düzeltme (`stok.onay`); ad yerinde varsa sunucunun cümlesi görünür */
export function BolumAdiDuzelt({ dil, bolum, koyu = false, onAcik, okutma, onKaydet, onKapat }: { dil: SubeDili; bolum: AdliBolum; koyu?: boolean; onAcik?: (acik: boolean) => void; okutma?: string | null; onKaydet: (id: number, ad: string) => Promise<string | null>; onKapat: () => void }) {
  const m = bolumAdiMetinleri(dil);
  const { ad, setAd, hata, setHata, bekliyor, kaydet, kutu } = useAdAlani(onAcik, bolum.ad);
  const gonder = () => {
    if (bekliyor) return;
    const k = bolumAdiKarari(ad, []);
    if (k.durum === "hata") setHata(depoBolumuHatasi(dil, BOLUM_ADI_HATASI[k.neden]));
    else kaydet(() => onKaydet(bolum.id, ad), onKapat);
  };
  return (
    <div role="group" aria-label={m.adiDuzelt(bolum.ad)} className={cn("flex flex-col gap-3", !koyu && "rounded-card bg-sunken p-4 ring-1 ring-line ring-inset")} data-bolum-adi-duzelt={bolum.id}>
      <AdKutusu etiket={`${bolum.ad}: ${m.yeniAdi}`} ornek={m.ornek} ad={ad} koyu={koyu} kutu={kutu} bekliyor={bekliyor} onAd={(v) => (setAd(v), setHata(null))} onEnter={gonder} />
      {hata || okutma ? <Hata metin={hata ?? okutma!} koyu={koyu} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="lg" {...ana(koyu)} disabled={bekliyor} aria-busy={bekliyor || undefined} onClick={gonder} data-ad-kaydet="">
          {bekliyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
          {m.kaydet}
        </Button>
        <Button type="button" size="lg" {...ikinci(koyu, "ghost")} disabled={bekliyor} onClick={onKapat}>
          {m.vazgec}
        </Button>
      </div>
    </div>
  );
}

function useAdAlani(onAcik: ((acik: boolean) => void) | undefined, ilk = "") {
  const [ad, setAd] = useState(ilk);
  const [hata, setHata] = useState<string | null>(null);
  const [bekliyor, setBekliyor] = useState(false);
  const kutu = useRef<HTMLInputElement>(null);
  const haber = useRef(onAcik);
  useEffect(() => {
    haber.current = onAcik;
  });
  useEffect(() => {
    const h = haber;
    h.current?.(true);
    return () => h.current?.(false);
  }, []);
  const kaydet = (is: () => Promise<string | null> | string | null, bitti: () => void) => {
    const r = is();
    // Yanıt beklenmiyorsa alan aynı anda kapanır: sıradaki okutma yeni bölüme girer
    if (r === null) return bitti();
    if (typeof r === "string") return setHata(r);
    setHata(null);
    setBekliyor(true);
    void r.then((x) => {
      setBekliyor(false);
      if (x === null) bitti();
      else {
        setHata(x);
        kutu.current?.focus();
      }
    });
  };
  return { ad, setAd, hata, setHata, bekliyor, kaydet, kutu };
}

function AdKutusu({ etiket, ornek, ad, koyu, kutu, bekliyor, onAd, onEnter }: { etiket: string; ornek: string; ad: string; koyu: boolean; kutu: React.RefObject<HTMLInputElement | null>; bekliyor: boolean; onAd: (v: string) => void; onEnter: () => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className={cn("text-[13px] font-medium [overflow-wrap:anywhere]", koyu ? "text-white/70" : "text-ink-soft")}>{etiket}</span>
      <input
        ref={kutu}
        type="text"
        value={ad}
        onChange={(e) => onAd(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          // Sayım aç formunun içinde de durur: dıştaki form gönderilmez
          e.preventDefault();
          onEnter();
        }}
        maxLength={BOLUM_AD_EN_COK}
        placeholder={ornek}
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="done"
        autoFocus
        readOnly={bekliyor}
        className={koyu ? "h-12 rounded-full bg-white/12 px-4 text-white outline-none placeholder:text-white/60 focus-visible:ring-2 focus-visible:ring-white/70" : cn(fieldControl, "h-12 text-base")}
        data-bolumun-adi=""
      />
    </label>
  );
}

function Hata({ metin, koyu }: { metin: string; koyu: boolean }) {
  return (
    <p role="alert" className={cn("text-sm", koyu ? "font-medium text-[#ff9a8f]" : "text-bad")} data-bolum-adi-hatasi="">
      {metin}
    </p>
  );
}
