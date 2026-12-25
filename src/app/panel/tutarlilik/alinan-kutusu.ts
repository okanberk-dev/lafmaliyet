import type { Dil } from "@/lib/dil";
import { belirsizMi, ortakBicim, sayiYa } from "@/lib/dil/ortak-bicim";
import { sayiMetin } from "@/lib/dil/sayi-metin";
import { taslakMiktari } from "@/lib/dil/taslak-sayi";

/**
 * "Alınan" kutusunun yazımı ve okunuşu (docs/DIL.md › Sayılar): Türkçede "2.000", İngilizcede "2000". Üç ondalık:
 * Paraşüt miktarı 1/1000'e yuvarlı saklanır, kutuda olduğu gibi görünür (2'ye yuvarlanınca odaktan çıkmak yazardı)
 */
export const alinanYazisi = (v: number | null, unit: string, dil: Dil): string =>
  v === null ? "" : dil === "tr" ? ortakBicim(dil).num(v, 3) : ortakBicim(dil).miktarGirdisi(v, unit);

/** Kutudaki miktar; boş, okunamayan, iki türlü okunan ya da eksi yazımda null (`alinanHatasi` nedenini söyler) */
export function alinanOku(raw: string, unit: string, dil: Dil): number | null {
  const v = sayiYa(ortakBicim(dil).miktarOku(raw, unit));
  return v !== null && v < 0 ? null : v;
}

/** Dolu ama kaydedilemeyen yazım: iki türlü okunuyorsa o söz, değilse `gecersiz`; kaydedilebilir ya da boş kutuda null */
export function alinanHatasi(raw: string, unit: string, dil: Dil, gecersiz: string): string | null {
  if (!raw.trim() || alinanOku(raw, unit, dil) !== null) return null;
  if (!belirsizMi(ortakBicim(dil).miktarOku(raw, unit))) return gecersiz;
  return raw.includes(",") ? sayiMetin(dil).belirsiz : sayiMetin(dil).binlik;
}

/** Dil değişince kutu: dokunulmamış kutu kayıtlı miktarı yeni dilde yazar, dokunulmuşun yazımı çevrilir */
export const alinanCevir = (raw: string, kayitli: number | null, unit: string, yazildigi: Dil, dil: Dil): string =>
  raw === alinanYazisi(kayitli, unit, yazildigi) ? alinanYazisi(kayitli, unit, dil) : taslakMiktari(raw, yazildigi, dil, unit);
