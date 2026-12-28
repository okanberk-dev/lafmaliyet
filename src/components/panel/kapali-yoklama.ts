import { useEffect, useEffectEvent } from "react";

import { KAPALI_YOKLAMA, kapaliBekleme } from "@/lib/veritabani-kapali";

/**
 * Son denemenin anı (kendiliğinden ya da düğmeyle). Modülde durur: tutmayan denemede hata sınırı ekranı baştan kurar,
 * sıradaki deneme yine bir dakika sonra olsun
 */
let sonDeneme: number | null = null;

/** Sayfa şimdi yeniden istendi (düğme, bar ekranının kendi denemesi): sıradaki kendiliğinden deneme buna göre */
export function kapaliDenendi(): void {
  sonDeneme = Date.now();
}

/**
 * Veritabanı açıldı mı: sağlık ucu (tek küçük sorgu; sayfanın bütün sorguları kapalı veritabanına gitmesin, bağlantı da
 * yoksa Next sayfayı tarayıcının "internet yok" sayfasına düşürmesin). Konsol adresinde uç yok (404): sayfa denenir.
 */
async function acildi(): Promise<boolean> {
  try {
    const r = await fetch(KAPALI_YOKLAMA.adres, { cache: "no-store", signal: AbortSignal.timeout(KAPALI_YOKLAMA.sureMs) });
    return r.status === 404 || (r.ok && ((await r.json()) as { ok?: unknown }).ok === true);
  } catch {
    return false;
  }
}

/**
 * Veritabanı kapalıyken çıkan hata ekranı kendiliğinden yeniden dener: 30 sn sonra, sonra dakikada bir (KAPALI_YOKLAMA),
 * yalnız ekran görünürken ve aynı anda tek istekle. Açılınca `retry` sayfayı dokunmadan geri getirir.
 */
export function useKapaliYoklama(kapali: boolean, retry: () => void): void {
  const sayfayiIste = useEffectEvent(retry);

  useEffect(() => {
    if (!kapali) return;
    const acilis = Date.now();
    let zamanlayici: number | undefined;
    let soruyor = false;
    let kalkti = false;

    function planla() {
      window.clearTimeout(zamanlayici);
      if (kalkti || soruyor || document.visibilityState !== "visible") return;
      zamanlayici = window.setTimeout(dene, kapaliBekleme({ acilis, son: sonDeneme, simdi: Date.now() }));
    }
    async function dene() {
      soruyor = true;
      kapaliDenendi();
      const acik = await acildi();
      soruyor = false;
      if (kalkti) return;
      kapaliDenendi();
      if (acik) sayfayiIste();
      planla();
    }

    planla();
    document.addEventListener("visibilitychange", planla);
    return () => {
      kalkti = true;
      window.clearTimeout(zamanlayici);
      document.removeEventListener("visibilitychange", planla);
    };
  }, [kapali]);
}
