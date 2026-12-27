// Ayarlar formunun alan tanımları ve metin ↔ değer dönüşümleri (saf; istemci formu ve testler kullanır). Alan adları ve
// ipuçları alanlar-metin.ts'te; sayı okuyan ve yazan işlevler dili alır (docs/DIL.md › Sayılar).

import type { Settings } from "@/lib/calc/types";
import type { Dil } from "@/lib/dil";
import { belirsizMi, ortakBicim, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";

import { ayarAlaniMetin } from "./alanlar-metin";

export type NumericKey =
  | "kdv"
  | "kdvHizmet"
  | "komisyon"
  | "kartOrani"
  | "hedefMaliyet"
  | "fire"
  | "shotTek"
  | "shotCift"
  | "pompa"
  | "pompaPure"
  | "dondurmaTop"
  | "tkGr"
  | "potGr"
  | "potMl"
  | "mealCardDaily"
  | "mealCardDays"
  | "alisKdvAmbalaj"
  | "alisKdvGida";

export type FieldDef = {
  key: NumericKey;
  /** Türkçe adı ve ipucu; ekrana `alanSozu` ile yazılır */
  label: string;
  hint: string;
  kind: "pct" | "num" | "int";
  /** Reçete formüllerindeki adı (ShotTek …) */
  formula?: string;
  /** Varsayım: ölçülüp yazılması gereken tahmini değer (alanda "Varsayım" rozeti) */
  assumption?: boolean;
  /** %0,5'in altı (0 hariç) gerçekçi değil: "0,1" yanlışlıkla binde bir olarak yazılmış olabilir */
  sane?: boolean;
  /** 0 olamaz */
  positive?: boolean;
  max?: number;
};

/** Alanın okuyanın dilindeki adı ve ipucu */
export const alanSozu = (f: Pick<FieldDef, "key">, dil: Dil = "tr"): { ad: string; ipucu: string } => ayarAlaniMetin(dil).alan[f.key];

const alanlar = (tanimlar: readonly Omit<FieldDef, "label" | "hint">[]): FieldDef[] =>
  tanimlar.map((f) => {
    const { ad, ipucu } = alanSozu(f, "tr");
    return { ...f, label: ad, hint: ipucu };
  });

export const RATE_FIELDS: FieldDef[] = alanlar([
  { key: "kdv", kind: "pct", sane: true },
  { key: "kdvHizmet", kind: "pct", sane: true },
  { key: "komisyon", kind: "pct", sane: true },
  { key: "kartOrani", kind: "pct" },
  { key: "hedefMaliyet", kind: "pct", sane: true, positive: true },
  { key: "fire", kind: "pct" },
  { key: "alisKdvAmbalaj", kind: "pct" },
  { key: "alisKdvGida", kind: "pct" },
]);

export const MEASURE_FIELDS: FieldDef[] = alanlar([
  { key: "shotTek", formula: "ShotTek", kind: "num" },
  { key: "shotCift", formula: "ShotCift", kind: "num" },
  // dil-sabit: reçete formülündeki ad
  { key: "pompa", formula: "Pompa", kind: "num" },
  { key: "pompaPure", formula: "PurePompa", kind: "num" },
  { key: "dondurmaTop", formula: "DondurmaTop", kind: "num", assumption: true },
  { key: "tkGr", formula: "TKGr", kind: "num", assumption: true },
  { key: "potGr", formula: "PotGr", kind: "num" },
  { key: "potMl", formula: "PotMl", kind: "num", assumption: true, positive: true },
]);
// Ayda kaç gün açık (acikGun) 25 Kasım 2026'dan beri şube başına: Şube ayarları › Çalışma takvimi (şube ayarı
// isletme.takvim; docs/SUBE.md › Şube başına ayarlar)

/**
 * Personel yemek kartı (Faz 5, sahibin kararı 11): Maaşlar'da yemek kartı işaretli kişinin işveren maliyetine günlük
 * tutar × gün eklenir, brütleştirilmez (Gelir-gider'de "PERSONEL YEMEK KARTI" satırı)
 */
export const PERSONNEL_FIELDS: FieldDef[] = alanlar([
  { key: "mealCardDaily", kind: "num" },
  { key: "mealCardDays", kind: "int", positive: true, max: 31 },
]);

export const ALL_FIELDS = [...RATE_FIELDS, ...MEASURE_FIELDS, ...PERSONNEL_FIELDS];

export const toText = (v: number, kind: FieldDef["kind"], dil: Dil = "tr") => {
  const b = ortakBicim(dil);
  return kind === "pct" ? b.yuzdeGirdisi(v, 2) : b.num(v, kind === "int" ? 0 : 2);
};
export const textsOf = (settings: Settings, dil: Dil = "tr") => Object.fromEntries(ALL_FIELDS.map((f) => [f.key, toText(Number(settings[f.key]), f.kind, dil)])) as Record<NumericKey, string>;

const oku = (text: string, kind: FieldDef["kind"], dil: Dil) => (kind === "pct" ? ortakBicim(dil).yuzdeOku(text) : ortakBicim(dil).tutarOku(text));
/** Yüzde alanı yüzde puanı okur: "10", "%10", "10%" → 0,1; "0,1" → 0,001 (okuyucu zaten 100'e böler). İki türlü okunan yazım null */
export const parseField = (text: string, kind: FieldDef["kind"], dil: Dil = "tr"): number | null => sayiYa(oku(text, kind, dil));
/** Yüzdenin gösterimi: "%10", "10%" */
const yuzde = (v: number, dil: Dil) => (dil === "en" ? `${ortakBicim(dil).yuzdeGirdisi(v, 4)}%` : `%${ortakBicim(dil).yuzdeGirdisi(v, 4)}`);
/** Alanın gösterim biçimi: "%10", "1.800", "30" */
export const shown = (v: number, f: FieldDef, dil: Dil = "tr") => (f.kind === "pct" ? yuzde(v, dil) : ortakBicim(dil).num(v, f.kind === "int" ? 0 : 2));

/** Okunan değerin sorunu (kayıttan önce alanın altında; sunucu aynı sınırları ayrıca denetler) */
export function problemOf(f: FieldDef, text: string, dil: Dil = "tr"): string | null {
  const m = ayarAlaniMetin(dil).sorun;
  if (text.trim() === "") return m.bos;
  if (belirsizMi(oku(text, f.kind, dil))) return belirsizSozu(text, dil);
  const v = parseField(text, f.kind, dil);
  if (v === null) return f.kind === "pct" ? m.yuzde : m.sayi;
  if (v < 0) return m.negatif;
  if (f.kind === "pct" && v > 1) return m.yuzdenBuyuk;
  if (f.positive && v === 0) return m.sifir;
  if (f.sane && v > 0 && v < 0.005) return m.kesir(ortakBicim(dil).yuzdeGirdisi(v, 4));
  if (f.kind === "int" && !Number.isInteger(v)) return m.tamSayi;
  if (f.max !== undefined && v > f.max) return m.enFazla(f.max);
  return null;
}

/**
 * Alan kayıtlı değerden farklı mı? Biçim farkı ("10" / "10,00") ve ekranda yuvarlanan ondalıklar
 * değişiklik sayılmaz; kayıttan sonra yazılan değer kayıtlı değere eşitse de temiz sayılır.
 */
export function isClean(text: string, baseText: string, current: number | null, kind: FieldDef["kind"] = "num", dil: Dil = "tr") {
  if (text.trim() === baseText.trim()) return true;
  const v = parseField(text, kind, dil);
  // İki türlü okunan yazım değişikliktir: kaydedilmez, alan nedenini söyler
  if (v === null) return text.trim() === "" && current === null;
  const b = parseField(baseText, kind, dil);
  if (b !== null && Math.abs(v - b) < 1e-9) return true;
  return current !== null && Math.abs(v - current) < 1e-9;
}

/**
 * Kutuda yazılmakta olan sayı başka dilin yazımıyla. Okunamayan yazım olduğu gibi kalır. İki türlü okunan noktalı tutar (İngilizce
 * "1.250") boşalır: Türkçede sorulmadan başka sayı okunurdu; bu formda boş kutu kaydedilmez, alan yeniden sorar. Yüzde ve virgülle
 * yazılan ondalık ("20,5", "0,35") boşalmaz: Türkçesi tek türlüdür. Boşu kaydedilen kutu (asistanın kredi fiyatı) boşalan yazımı
 * kayıtlı değere çevirir
 */
export function yazimiCevir(text: string, kind: FieldDef["kind"], yazildigi: Dil, dil: Dil): string {
  if (yazildigi === dil) return text;
  const okunan = oku(text, kind, yazildigi);
  if (belirsizMi(okunan)) return kind === "pct" || !text.includes(".") ? text : "";
  const v = sayiYa(okunan);
  if (v === null) return text;
  const b = ortakBicim(dil);
  return kind === "pct" ? b.yuzdeGirdisi(v, 6) : b.miktarGirdisi(v, "", 6);
}

/** Dil form açıkken değişti: el değmemiş kutu kayıtlı değerin yeni dildeki yazımını alır, yazılan sayı aynı kalır (yazim-dili.ts) */
export const yazimlariCevir = (vals: Record<NumericKey, string>, kayitli: Settings, yazildigi: Dil, dil: Dil) =>
  Object.fromEntries(
    ALL_FIELDS.map(({ key, kind }) => {
      const v = Number(kayitli[key]);
      return [key, isClean(vals[key], toText(v, kind, yazildigi), v, kind, yazildigi) ? toText(v, kind, dil) : yazimiCevir(vals[key], kind, yazildigi, dil)];
    }),
  ) as Record<NumericKey, string>;
