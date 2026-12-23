/**
 * Metin kataloğu (docs/DIL.md): bir alanın Türkçe ve İngilizce metinleri yan yana. İngilizce yarı Türkçeyle aynı tiptedir:
 * eksik ya da fazla anahtar, değişen parametre derlenmez. Değişken içeren metin işlevdir (Türkçenin ekleri `{ad}` ile
 * kurulamaz).
 *
 * Kataloglar adı `metin.ts` ile biten dosyalarda durur ve dışa açılır; `tests/dil-katalog.test.ts` hepsini kendisi bulur
 * (ortak bir dizin yok: yan yana dallar çakışmasın).
 */

import type { Dil } from "./index";

const KATALOG = Symbol.for("panel.katalog");

export interface Katalog<T> {
  /** Dilin metinleri; boş ya da tanınmayan dil Türkçe */
  (dil: Dil | string | null | undefined): T;
  readonly tr: T;
  readonly en: T;
}

/** Katalog kurar. `ad` yalnız testin iletisindedir */
export function katalog<T>(ad: string, metin: { readonly tr: T; readonly en: NoInfer<T> }): Katalog<T> {
  const oku = (dil: Dil | string | null | undefined): T => (dil === "en" ? metin.en : metin.tr);
  Object.defineProperty(oku, KATALOG, { value: ad });
  return Object.assign(oku, { tr: metin.tr, en: metin.en });
}

export function katalogMu(v: unknown): v is Katalog<unknown> {
  return typeof v === "function" && KATALOG in v;
}

export const katalogAdi = (k: Katalog<unknown>): string => (k as unknown as Record<symbol, string>)[KATALOG];
