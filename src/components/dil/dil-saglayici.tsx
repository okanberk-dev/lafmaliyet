"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";

import { gecerliDil, VARSAYILAN_DIL, type Dil } from "@/lib/dil";
import { bicim, type Bicim } from "@/lib/dil/bicim";
import { oturumDiliCereziMetni } from "@/lib/dil/cerez";
import type { Katalog } from "@/lib/dil/katalog";

import { girisDiliSeciminiUnut } from "./giris-secimi";

/** `dil`: bu bölümün dili (mağaza ekranında şubenin dili olabilir); `istek`: isteğin dili (kabuk, eylemlerin iletileri) */
interface DilBaglami {
  dil: Dil;
  istek: Dil;
  saatDilimi?: string;
}

const Baglam = createContext<DilBaglami | null>(null);
// Sunucuda çizilen kopyada etki çalışmaz; React'in uyarısı olmasın
const useBoyamadanOnce = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Dilin istemci bağlamı (docs/DIL.md › Çizim kuralları). Sunucudan `DilKoku` (dil-koku.tsx) ile kurulur. `<html lang>`'a
 * yalnız `kok` olan dokunur (kabuk adaları ve girişten önceki sayfalar); içteki bölüm dili sayfanınkinden farklıysa kendi
 * kabına `lang` yazar, aynıysa hiçbir şey eklemez.
 *
 * - `kok="oturum"`: kabuk. Oturum dilinin aynasını (boyamadan önceki betik okur) da günceller: dili başka yerden değişen
 *   kişinin çerezi eskimez. Giriş sayfasının düğmesinin bu girişte kullanıldığını unutturur (giris-secimi.ts).
 * - `kok="giris"`: girişten önceki sayfa
 */
export function DilSaglayici({ dil, istek = dil, kok, saatDilimi, children }: { dil: Dil; istek?: Dil; kok?: "oturum" | "giris"; saatDilimi?: string; children: ReactNode }) {
  const deger = useMemo(() => ({ dil, istek, saatDilimi }), [dil, istek, saatDilimi]);
  useBoyamadanOnce(() => {
    if (!kok) return;
    const onceki = document.documentElement.lang;
    document.documentElement.lang = dil;
    return () => {
      document.documentElement.lang = onceki;
    };
  }, [dil, kok]);
  useEffect(() => {
    if (kok === "oturum") girisDiliSeciminiUnut();
  }, [kok]);
  useEffect(() => {
    if (kok !== "oturum") return;
    const yeni = oturumDiliCereziMetni(document.cookie, dil, location.protocol === "https:");
    if (yeni) document.cookie = yeni;
  }, [dil, kok]);
  return (
    <Baglam value={deger}>
      {!kok && dil !== istek ? (
        <div lang={dil} className="contents">
          {children}
        </div>
      ) : (
        children
      )}
    </Baglam>
  );
}

/** Bölümün dili. Sağlayıcının dışında Türkçe: henüz çevrilmemiş ekranda ortak parçalar da ekranın dilinde kalır */
export const useDil = (): Dil => useContext(Baglam)?.dil ?? VARSAYILAN_DIL;

/** İsteğin dili: eylemlerin döndürdüğü iletiler bu dildedir (mağaza ekranı şubenin dilinde olsa da) */
export const useIstekDili = (): Dil => useContext(Baglam)?.istek ?? VARSAYILAN_DIL;

/** Mağaza sayfasında şubenin saat dilimi (anlar sunucunun ya da cihazın diliminde yazılmasın); dışında yok */
export const useSaatDilimi = (): string | undefined => useContext(Baglam)?.saatDilimi;

export const useMetin = <T,>(k: Katalog<T>): T => k(useDil());

/** Sayı, tutar ve tarihin gösterimi ve sayı kutularının okunuşu (docs/DIL.md › Sayılar) */
export const useBicim = (): Bicim => bicim(useDil());

function dinle(bildir: () => void): () => void {
  if (typeof MutationObserver === "undefined") return () => {};
  const g = new MutationObserver(bildir);
  g.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  return () => g.disconnect();
}

/** Sayfanın dili, bileşen dışında (eylem hatasının bildirimi); sunucuda Türkçe */
export const sayfaDili = (): Dil => {
  const v = typeof document === "undefined" ? null : document.documentElement?.lang;
  return gecerliDil(v) ? v : VARSAYILAN_DIL;
};

/**
 * Sayfanın dili (`<html lang>`): kökte duran ve sağlayıcının içinde çizilmeyen parçalar (bildirim balonları, hata
 * sayfaları). Sunucuda ve ilk çizimde Türkçe
 */
export const useSayfaDili = (): Dil =>
  useSyncExternalStore(
    dinle,
    sayfaDili,
    () => VARSAYILAN_DIL,
  );
