/**
 * Hata iletileri kişinin dilinde (docs/DIL.md). Eylemin sonucunun biçimi değişmez (`{ ok: false, error }`): ileti sunucuda
 * isteğin dilinde yazılır.
 *
 * - `dilli(katalog, m => …)`: `UserError`'ın iki dildeki metni; hatanın `message`'ı Türkçesidir (günlük, testler).
 * - `zMetin(katalog, m => …)`: zod iletisi. Değeri Türkçe metnin KENDİSİDİR; İngilizcesi kayıt defterine yazılır, `cozHata`
 *   oradan bulur. İletiyi başka yoldan okuyan kod (`issues[0].message`) Türkçe metni görmeyi sürdürür.
 */

import type { Dil } from "./index";
import type { Katalog } from "./katalog";

export interface DilliMetin {
  readonly tr: string;
  readonly en: string;
}

export const dilli = <T>(k: Katalog<T>, f: (m: T) => string): DilliMetin => ({ tr: f(k.tr), en: f(k.en) });

/** Metni dil alan bir işlevin kurduğu ileti: `new UserError(ikiDilde((dil) => kapaliGunMetni(gun, dil)))` */
export const ikiDilde = (f: (dil: Dil) => string): DilliMetin => ({ tr: f("tr"), en: f("en") });

const KAYIT = new Map<string, string>();

/** İki dilli iletiyi kayıt defterine yazar, Türkçesini döndürür. Aynı Türkçenin iki ayrı İngilizcesi olamaz */
export function hataKaydet(m: DilliMetin): string {
  const eski = KAYIT.get(m.tr);
  if (eski === undefined) KAYIT.set(m.tr, m.en);
  else if (eski !== m.en && process.env.NODE_ENV !== "production") throw new Error(`Aynı iletinin iki İngilizcesi: "${m.tr}" → "${eski}" / "${m.en}"`);
  return m.tr;
}

export const zMetin = <T>(k: Katalog<T>, f: (m: T) => string): string => hataKaydet(dilli(k, f));

/** Kataloğun bütün düz metinlerini kaydeder (hata metinleri sabit olarak dolaşan eski kataloglar) */
export function hatalariKaydet(k: Katalog<object>): void {
  const gez = (tr: object, en: object) => {
    for (const [a, v] of Object.entries(tr)) {
      const e = (en as Record<string, unknown>)[a];
      if (typeof v === "string" && typeof e === "string") hataKaydet({ tr: v, en: e });
      else if (v && e && typeof v === "object" && typeof e === "object") gez(v, e);
    }
  };
  gez(k.tr, k.en);
}

/** Değişkenli cümlelerin çeviricisi (hata-kalip.ts › hataTablosu): kayıt defterinde tam eşleşmeyen iletiye sırayla sorulur */
export interface HataKalibi {
  /** Türkçe iletinin İngilizcesi; tanımıyorsa null */
  en(metin: string): string | null;
  /** İleti bu kalıbın İngilizcesi mi */
  ingilizceMi(metin: string): boolean;
}
const KALIPLAR: HataKalibi[] = [];

export function hataKalibiKaydet(k: HataKalibi): void {
  KALIPLAR.push(k);
}

/** İletinin İngilizcesi; ne kayıt defterinde ne kalıplarda varsa null */
export function hataIngilizcesi(metin: string): string | null {
  const tam = KAYIT.get(metin);
  if (tam !== undefined) return tam;
  for (const k of KALIPLAR) {
    const v = k.en(metin);
    if (v !== null) return v;
  }
  return null;
}

/** İleti kayıtlı bir iletinin İngilizcesi mi: eylem isteğin dilinde döndürür, ekran tanımadığı cümleyi göstermez */
export const ingilizceIletiMi = (metin: string): boolean => [...KAYIT.values()].includes(metin) || KALIPLAR.some((k) => k.ingilizceMi(metin));

/** İletiyi dilde yazar; kayıt defterinde yoksa olduğu gibi */
export const cozHata = (metin: string, dil: Dil): string => (dil === "en" ? (hataIngilizcesi(metin) ?? metin) : metin);
