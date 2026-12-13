/**
 * Sade Vergi bölümünün hesapları (saf): kâr vergisi (şahısta ücret dışı gelir vergisi tarifesi, kurumda düz oran), asgari
 * kurumlar vergisi ve muafiyeti, kâr payı stopajı, kümülatif geçici vergi, yıllık beyanda kalan ve şahsın iki taksidi, KDV
 * devreden zinciri, 100 ₺'ye yuvarlama. Değerler src/lib/vergi/kurallar-2026.ts'ten gelir; tarife hesabı bordronun
 * `incomeTax`'ıdır (tek dilim kuralı). Kâr Gelir-gider'in kârıdır (yönetim verisi), vergi matrahı değildir: sonuçlar
 * tahmindir. Saf modül; tests/vergi-sade.test.ts.
 */

import type { Bracket } from "../bordro/rules";
import { incomeTax } from "../bordro/payroll";
import { kurus } from "../money";

/** Ekrandaki tutarlar 100 ₺'ye yuvarlanır (eksi sıfır yazılmaz) */
export function yuzlukYuvarla(v: number): number {
  const r = Math.round(v / 100) * 100;
  return Object.is(r, -0) ? 0 : r;
}

/** Şahsın yıllık gelir vergisi: kâr × ücret dışı tarife; kâr yoksa (≤ 0) 0 */
export function gelirVergisi(kar: number, tarife: readonly Bracket[]): number {
  return kar > 0 ? kurus(incomeTax(kar, tarife)) : 0;
}

/** Düz oranlı vergi (kurumlar vergisi, asgari kurumlar vergisi, geçici vergi): kâr × oran; kâr yoksa 0 */
export function oranliVergi(kar: number, oran: number): number {
  return kar > 0 ? kurus(kar * oran) : 0;
}

/** Kâr payı stopajı: dağıtılan kâr × oran (dağıtım yoksa 0) */
export function karPayiStopaji(dagitilan: number, oran: number): number {
  return oranliVergi(dagitilan, oran);
}

/** Asgari kurumlar vergisinin durumu: muaf (ilk kez kuruldu, ilk 3 hesap dönemi), uygulanır, bilinmiyor (soru yanıtsız) */
export type AsgariDurumu = "muaf" | "uygulanir" | "bilinmiyor";

/**
 * Yılın asgari kurumlar vergisi durumu. İlk kez kurulan şirket kuruluş yılı dahil `muafDonem` hesap dönemi muaftır;
 * devir, birleşme ya da tür değişikliğiyle kurulan muaf değildir. Soru yanıtsızsa bilinmiyor. Kuruluş yılı yoksa hesap
 * döneminin başının yılı (eski modülün kuralı)
 */
export function asgariDurumu(yil: number, ilkKurulus: "ilk" | "devir" | null, kurulusYili: number | null, muafDonem: number): { durum: AsgariDurumu; muafSon: number | null } {
  if (ilkKurulus === null) return { durum: "bilinmiyor", muafSon: null };
  if (ilkKurulus === "devir" || kurulusYili === null) return { durum: "uygulanir", muafSon: null };
  const muafSon = kurulusYili + muafDonem - 1;
  return { durum: yil <= muafSon ? "muaf" : "uygulanir", muafSon };
}

export interface GeciciDonem {
  /** Çeyrek (1–4) */
  ceyrek: number;
  /** Yıl başından çeyrek sonuna kâr */
  kumulatifKar: number;
  /** Kümülatif kâr × oran */
  hesaplanan: number;
  /** Önceki çeyreklerin tahmini toplamı */
  onceki: number;
  /** Bu dönemin tahmini: hesaplanan − önceki, eksiye düşmez */
  odenecek: number;
}

/**
 * Yılın geçici vergi dönemleri, kümülatif: her çeyrekte yıl başından o çeyreğin sonuna kâr × oran − önceki dönemlerin
 * tahmini; eksi çıkarsa 0 (fazlası iade değil, sonraki dönemde mahsup). `kumulatifKarlar`: sırayla 1., 2. … çeyreğin
 * kümülatif kârı
 */
export function geciciDonemler(kumulatifKarlar: readonly number[], oran: number): GeciciDonem[] {
  const out: GeciciDonem[] = [];
  let onceki = 0;
  kumulatifKarlar.forEach((kumulatifKar, i) => {
    const hesaplanan = oranliVergi(kumulatifKar, oran);
    const odenecek = Math.max(0, kurus(hesaplanan - onceki));
    out.push({ ceyrek: i + 1, kumulatifKar, hesaplanan, onceki, odenecek });
    onceki = kurus(onceki + odenecek);
  });
  return out;
}

/** Yıllık beyanda kalan: yıllık vergi − yıl içinde ödenen geçici vergiler; eksiye düşmez (fazlası mahsup ya da iade) */
export function beyandaKalan(yillikVergi: number, odenenGecici: number): number {
  return Math.max(0, kurus(yillikVergi - odenenGecici));
}

/** Şahsın kalan vergisinin iki taksidi (Mart ve Temmuz sonu): ilk yarı kuruşa yuvarlanır, kalan ikinci taksit */
export function ikiTaksit(kalan: number): [number, number] {
  const ilk = kurus(kalan / 2);
  return [ilk, kurus(kalan - ilk)];
}

export interface KdvAyi {
  /** "YYYY-MM" */
  month: string;
  /** Satışların KDV'si */
  satis: number;
  /** İndirilecek KDV: alış faturaları ve harcamalar */
  alis: number;
}

export interface KdvZinciri extends KdvAyi {
  /** Önceki aydan devreden indirilecek KDV */
  devredenOnceki: number;
  /** Ödenecek KDV (eksiye düşmez) */
  odenecek: number;
  /** Sonraki aya devreden */
  devreden: number;
}

/**
 * KDV zinciri: her ay satış KDV'si − alış KDV'si − önceki aydan devreden; eksiyse ödenecek 0 ve fark sonraki aya devreder.
 * İlk ayın devredeni 0 (zincir yıl başından ya da hesap döneminin başından)
 */
export function kdvZinciri(aylar: readonly KdvAyi[]): KdvZinciri[] {
  let devreden = 0;
  return aylar.map((a) => {
    const fark = kurus(a.satis - a.alis - devreden);
    const out = { ...a, devredenOnceki: devreden, odenecek: Math.max(0, fark), devreden: Math.max(0, -fark) };
    devreden = out.devreden;
    return out;
  });
}
