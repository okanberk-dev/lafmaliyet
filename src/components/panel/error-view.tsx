"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import { Button } from "@/components/ui/button";
import { kitMetin } from "@/components/ui/kit-metin";
import { KopyalaDugmesi } from "@/components/ui/uyari-kopyala";
import { reportClientError } from "@/lib/client-error-report";
import { AUTO_RETRY, takeAutoRetry } from "@/lib/error-retry";
import { uyariRolu, uyariRolunuDinle } from "@/lib/uyari/baglam";
import { ekranMetni, kodSatiri } from "@/lib/uyari/cumle";
import { cevrimdisi, ekranHatasi } from "@/lib/uyari/siniflandir";

import { kapaliDenendi, useKapaliYoklama } from "./kapali-yoklama";

/** Kendiliğinden yeniden denemelerin zamanları (sayfa açık kaldıkça; src/lib/error-retry.ts) */
const autoRetries: number[] = [];

/**
 * Hata ekranı (panelin, uygulamanın ve en dıştaki sınırın ortak görünümü): ne olduğu, neden, ne yapılacağı ve uyarının
 * kodu, kayıt numarası, Kopyala düğmesiyle (docs/UYARILAR.md). "Tekrar dene" `retry` çağırır: Next sayfayı sunucudan
 * yeniden ister ve çizer (`reset` yalnız aynı hatalı çıktıyı yeniden çizerdi; veritabanının geçici hatası geçse de ekran
 * düzelmiyordu). Sekme eski sürümde kaldıysa yeniden istemek yetmez: düğme sayfayı yeniler. `auto`: gözetimsiz ekranda
 * (bar) 10 sn sonra kendiliğinden dener. Tarayıcıda oluşan çizim hatası hata kaydına gider (docs/HATA-KAYDI.md); sunucuda
 * oluşan (numaralı) hatayı sunucu kancası zaten yazdı.
 *
 * Panel veritabanına ulaşamadıysa (hatanın `digest`'i nedeni taşır; src/lib/veritabani-kapali.ts) ekran nedeni ve verinin
 * durduğunu söyler, görünür kaldıkça kendiliğinden de dener (kapali-yoklama.ts). Panel yeni sunucusuna taşınırken düşen
 * yazmada da (P-112) dener, neden taşınma cümlesidir (src/lib/tasiniyor-metin.ts). `musteri`: ekranı müşteri görüyor (QR
 * menü); hangi hata olursa olsun yalnız menünün şu an açılamadığı yazar: neden, sahibin yolu, kod ve Kopyala yok.
 */
export function ErrorView({ error, retry, auto = false, musteri = false }: { error: unknown; retry: () => void; auto?: boolean; musteri?: boolean }) {
  const dil = useSayfaDili();
  const m = kitMetin(dil);
  // Hatanın geldiği andaki durum: internet sonra gelse de ekran nedenini değiştirmez
  const [hata] = useState(() => ekranHatasi(error, { cevrimici: !cevrimdisi() }));
  const [gonderilen, setGonderilen] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const rol = useSyncExternalStore(uyariRolunuDinle, uyariRolu, () => null);
  const { kapali, kod } = hata;
  const kayit = hata.kayit ?? gonderilen;
  const metin = musteri ? m.hata.kapali.musteri : ekranMetni(hata, dil, rol);
  const yenile = kod === "P-204" && !musteri;
  const kendiliginden = kapali !== null || kod === "P-112";
  useKapaliYoklama(kendiliginden, retry);

  useEffect(() => {
    const no = reportClientError("boundary", error, kod);
    if (!no) return;
    const saat = window.setTimeout(() => setGonderilen(no), 0);
    return () => window.clearTimeout(saat);
  }, [error, kod]);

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
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink">{metin.baslik}</h1>
      <p className="mt-2 text-sm text-pretty text-ink-mute">
        {metin.metin}
        {waiting ? <span className="mt-1 block">{m.hata.otomatik}</span> : kendiliginden ? <span className="mt-1 block">{m.hata.kapali.kendiliginden}</span> : null}
        {kapali === "kota" && !musteri ? <span className="mt-3 block text-xs text-ink-mute">{m.hata.kapali.sahip}</span> : null}
        {musteri ? null : <span className="mt-1 block font-mono text-xs text-ink-mute">{kodSatiri(kod, kayit, dil)}</span>}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Button
          onClick={() => {
            if (yenile) return window.location.reload();
            kapaliDenendi();
            retry();
          }}
        >
          <RotateCcw size={16} aria-hidden="true" /> {yenile ? m.yenile : m.hata.tekrar}
        </Button>
        {musteri ? null : <KopyalaDugmesi kod={kod} kayit={kayit} />}
      </div>
    </div>
  );
}
