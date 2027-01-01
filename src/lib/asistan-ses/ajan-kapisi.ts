import type { Dil } from "@/lib/dil";

import { belgeOzeti, type BelgeOlayi } from "./belge";
import { tutarli } from "./soylenen";
import { soyleMetin } from "./soyle-metin";

/*
 * Ses hizmetine (ElevenLabs ajanına) giden metnin TEK kapısı (docs/ASISTAN-SES.md › Sesle iş yapma). Kişinin iletisi, seçenek
 * düğmesi, bağlam ve tarayıcı araçlarının yanıtı buradan geçer; kapıdan geçmeyen gönderimi tests/asistan-ses-p3-kapi.test.ts
 * kaynakta arar. Kişinin kendi yazdığı aynen gider; panelin yazdığı hiçbir metin tutar taşıyarak çıkmaz.
 */

export interface AjanBaglantisi {
  sendUserMessage(text: string): void;
  sendContextualUpdate(text: string): void;
}

export type AjanaGiden =
  /** Kişinin kendi yazdığı */
  | { tur: "yazilan"; metin: string }
  /** Sorunun düğmesi: metni PANEL yazdı. `gizli`: konusu sese kapalı iş ya da tutarlı seçenek (is-oturumu.ts › sec) */
  | { tur: "secenek"; metin: string; gizli: boolean }
  | { tur: "belge"; olay: BelgeOlayi }
  /** Kişi bu dilde konuşmaya başladı (is-oturumu.ts › dil) */
  | { tur: "yanitDili"; dil: Dil };

/** Kişinin dili değişince ajana giden bağlam: kişiye ait bilgi yok. dil-sabit-blok: ajan okur */
export const YANIT_DILI_BAGLAMI: Readonly<Record<Dil, string>> = {
  tr: "Kişi Türkçe konuşuyor: başka dile geçene dek Türkçe yanıtla.",
  en: "Kişi İngilizce konuşuyor: başka dile geçene dek İngilizce yanıtla (British English), araç yanıtları Türkçe gelse de. Ürün ve kişi adlarını çevirme.",
};

/** Gönderir ve gidenin aynısını döndürür: ses hizmeti iletiyi geri yankılarsa ekran onu yeni söz sanmasın */
export function ajanaGonder(g: AjanBaglantisi, x: AjanaGiden, dil: Dil): string {
  if (x.tur === "belge" || x.tur === "yanitDili") {
    const baglam = x.tur === "belge" ? belgeOzeti(x.olay) : YANIT_DILI_BAGLAMI[x.dil];
    g.sendContextualUpdate(baglam);
    return baglam;
  }
  const ileti = x.tur === "secenek" && (x.gizli || tutarli(x.metin)) ? soyleMetin(dil).ekrandanSectim : x.metin;
  g.sendUserMessage(ileti);
  return ileti;
}

const ALAN_ADI = /^[A-Za-z_]{1,40}$/;
const DURUM = /^[a-z_]{1,40}$/;

/** Aracın ajana dönen yanıtı: iş araçlarında yalnız durum, söylenecek cümle ve eksik alanların adı; tutarlı cümle çıkmaz */
export function ajanaYanit(ham: unknown, dil: Dil): string {
  if (typeof ham !== "string") return "";
  const m = soyleMetin(dil);
  const temiz = (metin: unknown) => (typeof metin === "string" && !tutarli(metin) ? metin : m.ayrintiEkranda);
  if (!ham.startsWith("{")) return temiz(ham);
  let y: { durum?: unknown; soyle?: unknown; eksik?: unknown };
  try {
    y = JSON.parse(ham) as typeof y;
  } catch {
    return m.ayrintiEkranda;
  }
  if (typeof y.durum !== "string" || !DURUM.test(y.durum)) return m.ayrintiEkranda;
  const eksik = Array.isArray(y.eksik) ? y.eksik.filter((a): a is string => typeof a === "string" && ALAN_ADI.test(a)) : [];
  return JSON.stringify({ durum: y.durum, soyle: temiz(y.soyle), ...(eksik.length ? { eksik } : {}) });
}

type Arac = (girdi: unknown) => Promise<unknown>;

/** Tarayıcı araçları, yanıtları kapıdan geçirilmiş. `dil`: görüşme sürerken değişebilir */
export function kapidanGecir<A extends Readonly<Record<string, Arac>>>(araclar: A, dil: Dil | (() => Dil)): { [K in keyof A]: (girdi: unknown) => Promise<string> } {
  const gecen = Object.entries(araclar).map(([ad, calis]) => [ad, async (girdi: unknown) => ajanaYanit(await calis(girdi), typeof dil === "function" ? dil() : dil)] as const);
  return Object.fromEntries(gecen) as { [K in keyof A]: (girdi: unknown) => Promise<string> };
}
