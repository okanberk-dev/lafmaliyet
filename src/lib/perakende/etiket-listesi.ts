import { KALEM_EN_COK, KOPYA_EN_COK } from "./etiket";

/**
 * Etiketler sayfasının listesi (docs/PERAKENDE-KATALOG.md §9.10): ürün başına bir satır ve kaç etiket basılacağı.
 *
 * Saf: DOM'a ve Next'e bağlı değil. Ekran src/components/magaza/etiket-listesi.tsx
 */
export interface EtiketSatiri {
  id: number;
  ad: string;
  nitelik: string;
  kod: string;
  /** Yazılırken kutu boşsa null */
  kopya: number | null;
}

/** Ürün listeye bir etiketle girer, listedeyse bir artar ve başa gelir. Sınırdaysa liste değişmez, nedeni döner */
export function listeyeEkle(l: readonly EtiketSatiri[], u: Omit<EtiketSatiri, "kopya">): { liste: EtiketSatiri[]; kopya: number } | "cokKopya" | "cokUrun" {
  const eski = l.find((x) => x.id === u.id);
  const kopya = (eski?.kopya ?? 0) + 1;
  if (kopya > KOPYA_EN_COK) return "cokKopya";
  if (!eski && l.length >= KALEM_EN_COK) return "cokUrun";
  return { liste: [{ ...u, kopya }, ...l.filter((x) => x.id !== u.id)], kopya };
}

/** Sekmede saklanan liste; bozuk satır ve ikinci kez yazılan ürün atılır */
export function etiketListesiOku(v: unknown): EtiketSatiri[] {
  if (!Array.isArray(v)) return [];
  const out = new Map<number, EtiketSatiri>();
  for (const x of v as (Partial<Record<keyof EtiketSatiri, unknown>> | null)[]) {
    if (!x || !Number.isInteger(x.id) || (x.id as number) < 1 || typeof x.ad !== "string" || out.has(x.id as number) || out.size >= KALEM_EN_COK) continue;
    const kopya = Number.isInteger(x.kopya) && (x.kopya as number) >= 1 && (x.kopya as number) <= KOPYA_EN_COK ? (x.kopya as number) : 1;
    out.set(x.id as number, { id: x.id as number, ad: x.ad, nitelik: typeof x.nitelik === "string" ? x.nitelik : "", kod: typeof x.kod === "string" ? x.kod : "", kopya });
  }
  return [...out.values()];
}
