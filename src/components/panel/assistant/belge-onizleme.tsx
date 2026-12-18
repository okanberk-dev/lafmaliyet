"use client";

import { FileText, LoaderCircle } from "lucide-react";
import { useId, useState } from "react";

import { BELGE_KARTI_ADI, type BelgeKarti, type BelgeOnizleme } from "@/lib/asistan-ses/belge";
import { parseNumberTR } from "@/lib/calc/expr";
import { dateTR, money } from "@/lib/format";
import { kurus } from "@/lib/money";
import { photoUrl } from "@/lib/photo-rules";

/**
 * Sesli asistan sekmesine eklenen belgenin önizlemesi (docs/ASISTAN-SES.md › Dosya ekleme). İçeriği sunucu kurar
 * (`/api/asistan-ses/belge`, `onizle`): okunan değerler, okumanın denetimleri (mevcut kayıtlarla karşılaştırma: "zaten
 * eklenmiş olabilir", kartla ödenmiş, KDV…) ve kaydın şubesi. Burada hiçbir şey kaydedilmez: düğme yalnız mevcut onay
 * kartını hazırlatır (planOp), kayıt kartın Onayla'sında. Tutar okunamadıysa ya da yanlışsa yazılabilir, kategori
 * seçilebilir; kart okunandan farklı tutarı uyarıyla gösterir. Bu bileşen ElevenLabs'e hiçbir şey göndermez.
 */

const ODEME = { nakit: "nakit", kart: "kart", diger: "diğer" } as const;

/** Yazılan tutar: panelin ortak ayrıştırıcısı ("1.250" → 1250, "245,50" → 245,5) ve kuruşa yuvarlama; boş, geçersiz ya da 0 → null */
export function tutarOku(v: string): number | null {
  const n = parseNumberTR(v);
  return n !== null && n > 0 ? kurus(n) : null;
}

export function BelgeOnizlemeKarti({
  onizleme: o,
  mesgul,
  hazir,
  onKart,
  onKaldir,
}: {
  onizleme: BelgeOnizleme;
  mesgul: boolean;
  /** Kartı hazırlandı: düğmeler kalkar */
  hazir: boolean;
  onKart: (tur: BelgeKarti, secim: { tutar: number | null; kategori: string | null }) => void;
  onKaldir: () => void;
}) {
  const id = useId();
  const [tutar, setTutar] = useState(o.tutar !== null ? String(o.tutar).replace(".", ",") : "");
  const [kategori, setKategori] = useState(o.kategori ?? "");
  const yazilan = tutarOku(tutar);
  const satirlar: [string, string][] = [
    ["Belge", o.belgeAdi ?? "okunamadı"],
    ["Toplam", o.tutar !== null ? money(o.tutar) : "okunamadı"],
    ["Tarih", o.tarih ? dateTR(o.tarih) : "okunamadı"],
    ["Yer", o.yer ?? "okunamadı"],
    ["Ne alındı", o.neAlindi ?? "okunamadı"],
    ...(o.kalem ? ([["Kalem", String(o.kalem)]] as [string, string][]) : []),
    ...(o.kdv !== null ? ([["KDV", money(o.kdv)]] as [string, string][]) : []),
    ...(o.fisNo ? ([["Fiş no", o.fisNo]] as [string, string][]) : []),
    ["Ödeme", o.odeme ? ODEME[o.odeme] : "fişte yazmıyor"],
    ["Önerilen kategori", o.kategori ?? "yok"],
    ["Şube", o.sube ?? "seçilmedi"],
  ];
  const sirali: BelgeKarti[] = o.oneri === "kasadan_cikan" ? ["kasadan_cikan", "harcama"] : ["harcama", "kasadan_cikan"];
  return (
    <section aria-label="Belge önizlemesi" className="rounded-card bg-surface p-3.5 text-[13.5px] leading-5 ring-1 ring-line-strong max-lg:ring-line max-sm:text-[14px]" data-component="belge-onizleme">
      <div className="flex items-start gap-2">
        <FileText className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] leading-5 font-semibold text-ink max-sm:text-[15px]">{o.okundu ? "Belge okundu" : "Belge okunamadı"}</h3>
          <p className="mt-0.5 text-[12px] leading-4 text-ink-mute max-sm:text-[13px]">Önizleme; kaydetmek için kart hazırlayıp Onayla&apos;ya basın.</p>
        </div>
        <a href={photoUrl(o.fotoId)} target="_blank" rel="noopener" aria-label="Belge fotoğrafını aç" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- yetkili yol; görsel iyileştirici giriş çerezini taşımaz */}
          <img src={photoUrl(o.fotoId)} alt="" loading="lazy" decoding="async" className="size-12 rounded-lg object-cover ring-1 ring-line" />
        </a>
      </div>
      {o.hata ? (
        <p className="mt-2 text-[12.5px] leading-[18px] text-warn-ink max-sm:text-[13.5px] dark:text-brass-300" role="alert">
          {o.hata}
        </p>
      ) : null}
      {o.sube && o.subeNotu ? <p className="mt-2 text-[12.5px] leading-[18px] text-warn-ink max-sm:text-[13.5px] dark:text-brass-300">{o.subeNotu}</p> : null}
      <dl className="mt-2 space-y-1">
        {satirlar.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 max-sm:flex-col max-sm:items-start max-sm:gap-0">
            <dt className="shrink-0 text-ink-mute">{k}</dt>
            <dd className="min-w-0 text-right break-words text-ink max-sm:text-left">{v}</dd>
          </div>
        ))}
      </dl>
      {o.uyarilar.length ? (
        <div className="mt-3">
          <p className="text-[12.5px] font-medium text-ink-soft max-sm:text-[13.5px]">Mevcut kayıtlarla karşılaştırma ve uyarılar</p>
          <ul className="mt-1 space-y-1 text-[12.5px] leading-[18px] text-warn-ink max-sm:text-[13.5px] max-sm:leading-5 dark:text-brass-300">
            {o.uyarilar.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {hazir ? null : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
            <label className="text-[12px] text-ink-mute max-sm:text-[13px]" htmlFor={`${id}-tutar`}>
              Tutar (₺)
              <input
                id={`${id}-tutar`}
                inputMode="decimal"
                value={tutar}
                onChange={(e) => setTutar(e.target.value)}
                aria-invalid={tutar.trim() !== "" && yazilan === null ? true : undefined}
                className="mt-0.5 block min-h-11 w-full rounded-full bg-panel px-3 text-[16px] text-ink tabular-nums focus:ring-2 focus:ring-ink/25 focus:outline-none lg:text-[14px]"
              />
            </label>
            <label className="text-[12px] text-ink-mute max-sm:text-[13px]" htmlFor={`${id}-kategori`}>
              Gider kategorisi
              <select
                id={`${id}-kategori`}
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                className="mt-0.5 block min-h-11 w-full rounded-full bg-panel px-3 text-[16px] text-ink focus:ring-2 focus:ring-ink/25 focus:outline-none lg:text-[14px]"
              >
                <option value="">Seçilmedi</option>
                {o.kategoriler.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 max-sm:grid-cols-1 lg:grid-cols-1">
            {sirali.map((t, i) => (
              <button
                key={t}
                type="button"
                disabled={mesgul || yazilan === null}
                onClick={() => onKart(t, { tutar: yazilan, kategori: kategori || null })}
                className={
                  i === 0
                    ? "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary px-3 text-[14px] font-semibold text-on-primary hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50 pointer-coarse:min-h-12"
                    : "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-panel px-3 text-[14px] font-medium text-ink ring-1 ring-line-strong hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-50 pointer-coarse:min-h-12"
                }
              >
                {mesgul && i === 0 ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                {BELGE_KARTI_ADI[t]} kartı hazırla
              </button>
            ))}
          </div>
          <p className="mt-2 text-[12px] leading-4 text-ink-mute max-sm:text-[13px]">
            {o.sube ? "Kasadan çıkan: nakit ödendi, para bugünün kasasından çıktı. Harcama: kartla ya da havaleyle ödendi." : (o.subeNotu ?? "Kart tek şubeye yazılır: önce üstteki şube seçiciden şubeyi seçin.")}{" "}
            <button type="button" onClick={onKaldir} className="cursor-pointer underline decoration-current/40 underline-offset-2">
              Kaldır
            </button>
          </p>
        </>
      )}
    </section>
  );
}
