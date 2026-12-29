"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import { Button } from "@/components/ui/button";
import { kitMetin } from "@/components/ui/kit-metin";
import { reportClientError } from "@/lib/client-error-report";
import { AUTO_RETRY, takeAutoRetry } from "@/lib/error-retry";
import { tasiniyorKoduMu, tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { kapaliSinifi } from "@/lib/veritabani-kapali";

import { kapaliDenendi, useKapaliYoklama } from "./kapali-yoklama";

/** Kendiliğinden yeniden denemelerin zamanları (sayfa açık kaldıkça; src/lib/error-retry.ts) */
const autoRetries: number[] = [];

/**
 * Hata ekranı (panelin, uygulamanın ve en dıştaki sınırın ortak görünümü). "Tekrar dene" `retry` çağırır: Next sayfayı
 * sunucudan yeniden ister ve çizer (`reset` yalnız aynı hatalı çıktıyı yeniden çizerdi; veritabanının geçici hatası
 * geçse de ekran düzelmiyordu). `auto`: gözetimsiz ekranda (bar) 10 sn sonra kendiliğinden dener. Tarayıcıda oluşan
 * çizim hatası hata kaydına gider (docs/HATA-KAYDI.md); sunucuda oluşan (kodlu) hatayı sunucu kancası zaten yazdı.
 *
 * Panel veritabanına ulaşamadıysa (kodu nedeni taşır; src/lib/veritabani-kapali.ts) ekran nedeni ve verinin durduğunu
 * söyler, görünür kaldıkça kendiliğinden de dener (kapali-yoklama.ts). Panel yeni sunucusuna taşınırken düşen yazmada da
 * dener, neden taşınma cümlesidir (src/lib/tasiniyor-metin.ts). `musteri`: ekranı müşteri görüyor (QR menü); o zaman neden,
 * sahibin yolu ve hata kodu yazılmaz.
 */
export function ErrorView({ error, retry, auto = false, musteri = false }: { error: unknown; retry: () => void; auto?: boolean; musteri?: boolean }) {
  const dil = useSayfaDili();
  const m = kitMetin(dil);
  const tasiniyor = tasiniyorKoduMu(error);
  const digest = error && typeof error === "object" && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  const sinif = kapaliSinifi(digest);
  const kendiliginden = sinif !== null || tasiniyor;
  const disari = musteri && kendiliginden;
  const [waiting, setWaiting] = useState(false);
  useKapaliYoklama(kendiliginden, retry);

  useEffect(() => {
    reportClientError("boundary", error);
  }, [error]);

  useEffect(() => {
    if (!auto || !takeAutoRetry(autoRetries, Date.now())) return;
    const show = window.setTimeout(() => setWaiting(true), 0);
    const id = window.setTimeout(() => {
      kapaliDenendi();
      retry();
    }, AUTO_RETRY.delayMs);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(id);
    };
  }, [auto, retry]);

  return (
    <div role="alert" className="mx-auto mt-10 max-w-lg rounded-card bg-panel p-6 text-center sm:mt-16 sm:p-8">
      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-bad-soft text-bad">
        <AlertTriangle size={22} aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink">{disari ? m.hata.kapali.musteri.baslik : sinif ? m.hata.kapali.baslik : m.hata.baslik}</h1>
      <p className="mt-2 text-sm text-pretty text-ink-mute">
        {disari ? m.hata.kapali.musteri.metin : sinif ? `${m.hata.kapali.neden[sinif]} ${m.hata.kapali.veri}` : tasiniyor ? `${tasiniyorMetin(dil).ileti}.` : m.hata.metin}
        {waiting ? (
          <span className="mt-1 block">{m.hata.otomatik}</span>
        ) : kendiliginden ? (
          <span className="mt-1 block">{m.hata.kapali.kendiliginden}</span>
        ) : null}
        {sinif === "kota" && !disari ? <span className="mt-3 block text-xs text-ink-quiet">{m.hata.kapali.sahip}</span> : null}
        {digest && !disari ? <span className="mt-1 block font-mono text-xs text-ink-quiet">{m.hata.kod} {digest}</span> : null}
      </p>
      <Button
        className="mt-5"
        onClick={() => {
          kapaliDenendi();
          retry();
        }}
      >
        <RotateCcw size={16} aria-hidden="true" /> {m.hata.tekrar}
      </Button>
    </div>
  );
}
