import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { belirsizMi, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";

import { personelMetin } from "./personel-metin";

// SGK oran alanlarının okunması ve denetimi (saf; testleri tests/personel-rates.test.ts).
//
// Alana her zaman yüzde puanı yazılır: "14", "%14", "14%" ve "% 14" hepsi 0,14 olur (parsePercentInput).
// Eskiden "%15,75" iki kez 100'e bölünüyordu (0,001575). Ayrıca işçi kesintileri toplamı %100'e ulaşırsa
// brüt = net ÷ (1 − kesinti) sonsuz / negatif olur; bu kaydedilmez.


export type Rates = { isciSgk: number; isciIssizlik: number; isverenSgk: number; isverenIssizlik: number };
export type RateKey = keyof Rates;
export type RateTexts = Record<RateKey, string>;

export const RATE_KEYS: RateKey[] = ["isciSgk", "isciIssizlik", "isverenSgk", "isverenIssizlik"];

/** Kayıtlı oranlardan alan metinleri: 0,14 → "14" */
export function toRateTexts(r: Rates, dil: Dil = "tr"): RateTexts {
  const { yuzdeGirdisi } = bicim(dil);
  return {
    isciSgk: yuzdeGirdisi(r.isciSgk),
    isciIssizlik: yuzdeGirdisi(r.isciIssizlik),
    isverenSgk: yuzdeGirdisi(r.isverenSgk),
    isverenIssizlik: yuzdeGirdisi(r.isverenIssizlik),
  };
}

/** Yazılan oranlar dil değişince aynı sayı kalır ("19,75" → "19.75"); okunamayan yazım olduğu gibi (docs/DIL.md › Sayılar) */
export function oranlariCevir(t: RateTexts, yazildigi: Dil, dil: Dil): RateTexts {
  if (yazildigi === dil) return t;
  return Object.fromEntries(
    RATE_KEYS.map((k) => {
      const v = t[k].trim() ? sayiYa(bicim(yazildigi).yuzdeOku(t[k].trim())) : null;
      return [k, v === null ? t[k] : bicim(dil).yuzdeGirdisi(v, 6)];
    }),
  ) as RateTexts;
}

export interface RateCheck {
  /** Okunan oranlar (kesir); okunamayan alan null */
  values: Record<RateKey, number | null>;
  /** Kaydı engelleyen alan hataları */
  errors: Partial<Record<RateKey, string>>;
  /** Kaydı engellemeyen ama şüpheli değerler (ör. 0,1575 yazılmış: %0,16) */
  warnings: Partial<Record<RateKey, string>>;
  /** Alanlar arası hata (işçi kesintileri toplamı) */
  formError: string | null;
  /** Hepsi geçerli: kaydedilebilir */
  ok: boolean;
}

const pctText = (v: number, dil: Dil = "tr") => (dil === "en" ? `${bicim(dil).yuzdeGirdisi(v)}%` : `%${bicim(dil).yuzdeGirdisi(v)}`);

export function checkRates(t: RateTexts, dil: Dil = "tr"): RateCheck {
  const m = personelMetin(dil);
  const { yuzdeOku } = bicim(dil);
  const values = {} as Record<RateKey, number | null>;
  const errors: RateCheck["errors"] = {};
  const warnings: RateCheck["warnings"] = {};
  for (const k of RATE_KEYS) {
    const text = t[k].trim();
    const okunan = text === "" ? null : yuzdeOku(text);
    const v = sayiYa(okunan);
    values[k] = v;
    if (text === "") errors[k] = m.oranYazinYoksa0;
    else if (belirsizMi(okunan)) errors[k] = belirsizSozu(text, dil);
    else if (v === null) errors[k] = m.sayiYazinOr14;
    else if (v < 0) errors[k] = m.negatifOlamaz;
    else if (v >= 1) errors[k] = m.n100DenKucukOlmali;
    else if (v > 0 && v < 0.01) warnings[k] = m.cokDusukYuzdeOlarak(pctText(v, dil));
    else if (v > 0.4) warnings[k] = m.alisilmadikYuksekBirOran(pctText(v, dil));
  }
  const employee = (values.isciSgk ?? 0) + (values.isciIssizlik ?? 0);
  const formError =
    !errors.isciSgk && !errors.isciIssizlik && employee >= 1
      ? m.isciSgkIsciIssizlik(pctText(employee, dil))
      : null;
  return { values, errors, warnings, formError, ok: Object.keys(errors).length === 0 && !formError };
}

/** Değişiklik var mı (biçim farkı sayılmaz: "14" ile "%14" aynı) */
export function ratesChanged(t: RateTexts, saved: Rates, dil: Dil = "tr"): boolean {
  const { yuzdeOku } = bicim(dil);
  return RATE_KEYS.some((k) => {
    const v = sayiYa(yuzdeOku(t[k].trim()));
    return v === null || Math.abs(v - saved[k]) > 1e-9;
  });
}
