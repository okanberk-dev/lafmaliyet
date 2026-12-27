/**
 * Raporların süzgeci (docs/RAPORLAR.md): ekran ile dışa aktarılan dosya (src/app/api/export/rapor) ayı ve görünümü aynı işlevden
 * okur; düğme ekranın seçimini adrese yazar (`raporAdresi`). Saf; tests/rapor-dosyasi.test.ts
 */

import { ALL_BRANCHES, BRANCH_PARAM, type BranchScope, tumuMu } from "./branches";

/** Dışa aktarılan raporlar ve ekranları */
export const RAPOR_YOLLARI = {
  karsilastirma: "/panel/raporlar",
  iscilik: "/panel/raporlar/iscilik",
  kacak: "/panel/raporlar/kacak",
  kayip: "/panel/raporlar/kayip",
} as const;

export type RaporAdi = keyof typeof RAPOR_YOLLARI;

export const raporMu = (v: unknown): v is RaporAdi => typeof v === "string" && Object.hasOwn(RAPOR_YOLLARI, v);

/** Raporun ayı: istenen ay; verilmediyse ya da ileri bir aysa bu ay (`current`, iş gününe göre) */
export const raporAyi = (istenen: string | null, current: string): string => (istenen && istenen <= current ? istenen : current);

export type IscilikGorunumu = "hafta" | "gun";

/** İşçilik / ciro'nun görünümü. Günlük yalnız kişisel ücreti görene (`maas`): tek kişinin günü o kişinin ücretidir */
export function iscilikGorunumu(istenen: string | string[] | null | undefined, ucretGorur: boolean): IscilikGorunumu {
  return ucretGorur && (Array.isArray(istenen) ? istenen[0] : istenen) === "gun" ? "gun" : "hafta";
}

export interface RaporSuzgeci {
  ay: string;
  /** Dönemin ay sayısı (Şube karşılaştırma, Kayıp önleme) */
  sure?: number;
  gorunum?: IscilikGorunumu;
}

/** Ekrandaki raporun dosyası: aynı süzgeç, aynı şube. "Tümü" ve sınırlı yöneticinin kümesi `hepsi` (uç kişinin şubelerine daraltır) */
export function raporAdresi(rapor: RaporAdi, scope: BranchScope, s: RaporSuzgeci): string {
  const q = new URLSearchParams({ rapor, ay: s.ay });
  if (s.sure) q.set("sure", String(s.sure));
  if (s.gorunum === "gun") q.set("gorunum", s.gorunum);
  q.set(BRANCH_PARAM, tumuMu(scope) ? ALL_BRANCHES : scope);
  return `/api/export/rapor?${q}`;
}
