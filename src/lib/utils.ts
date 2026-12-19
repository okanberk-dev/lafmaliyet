import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Kitin köşe adları (globals.css @theme: --radius-card 18px, --radius-modal 22px) tailwind-merge'e köşe ölçüsü olarak
 * tanıtılır: cn("rounded-xl", "rounded-card") tek sınıfa iner, sonra gelen kazanır. Tanıtılmasa ikisi de kalır ve
 * hangisinin geçerli olacağı CSS'teki sıraya kalır.
 *
 * Gölge adları da (globals.css @theme: --shadow-soft, --shadow-lift, --shadow-float, --shadow-glow) gölge ölçüsü olarak
 * tanıtılır. Tanıtılmasa tailwind-merge onları gölge rengi sayar: cn("shadow-lg", "shadow-soft") ikisini tutar,
 * cn("shadow-soft", "shadow-black/10") gölgeyi atar. Tanıyınca ölçü ölçüyü ezer, renk ölçünün yanında kalır.
 */
const twMerge = extendTailwindMerge({
  extend: { theme: { radius: ["card", "modal"], shadow: ["soft", "lift", "float", "glow"] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function slugify(s: string): string {
  return s
    .toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Türkçe karakter duyarlı arama eşleşmesi */
export function matchesSearch(text: string, query: string): boolean {
  if (!query) return true;
  const norm = (x: string) => x.toLocaleLowerCase("tr-TR").normalize("NFKD").replace(/[̀-ͯ]/g, "");
  return norm(text).includes(norm(query));
}
