import type { BreakdownGroup, BreakdownRow } from "@/lib/breakdown";
import type { Ingredient } from "@/lib/calc/types";
import { money, num } from "@/lib/format";
import { SEED_INGREDIENT_CATEGORIES, sortByList } from "@/lib/ingredient-lists";
import { activeUses } from "@/lib/ingredient-usage";
import { listName, type NamedList } from "@/lib/named-list";

export { activeUses };

/**
 * Hammaddeler'deki özet kartlarının dökümü (karta dokununca açılan pencere). Saf fonksiyonlar: sayfa sunucuda
 * zaten yüklediği satırlardan ve modelden kurar. Sayılar kartla aynı kuraldan: aktif malzemeler; tahmini =
 * `isEstimate`, reçetede yok = hiçbir aktif ürünün reçetesinde geçmiyor (activeUses 0; yalnız pasif ürünlerin
 * kullandığı malzeme de "reçetede yok", denetim E-58).
 */

/** Liste kartının çapası: dökümdeki bağlantı süzülmüş listeye kayar (telefonda liste kartların çok altında) */
export const LIST_ID = "hammadde-listesi";

/** Hammadde listesine inen bağlantı; süzgeçler adreste (liste istemcide okur) */
export function listHref(filters: { durum?: "tahmini" | "kullanilmayan" | "pasif"; kategori?: string; ara?: string }): string {
  const q = new URLSearchParams(Object.entries(filters).filter((e): e is [string, string] => Boolean(e[1])));
  return `/panel/hammaddeler?${q}#${LIST_ID}`;
}

/** Dökümün kullandığı malzeme alanları (sayfadaki `IngredientRow` bunu karşılar) */
export type DokumIngredient = Pick<Ingredient, "id" | "name" | "category" | "active" | "isEstimate" | "note" | "packagePrice" | "packageSize" | "unit" | "priceSource"> & {
  /** Reçetesinde geçtiği ürün kartları, pasif ürünler dahil (`active` false) */
  usedIn: readonly { active: boolean }[];
};

export interface IngredientBreakdowns {
  /** Hammadde kartı: aktif malzemeler kategori kategori; pasifler ayrı, toplama girmez */
  all: BreakdownGroup[];
  /** Tahmini değer kartı: kategori altında tek tek malzemeler (paket fiyatı, not) */
  estimates: BreakdownGroup[];
  /** Hiçbir reçetede yok kartı: kategori altında tek tek malzemeler */
  unused: BreakdownGroup[];
}

const parts = (xs: (string | null | undefined)[]) => xs.filter(Boolean).join(" · ") || undefined;
/** Uzun not pencereyi uzatmasın (listede de iki satırla kesilir) */
const clip = (s: string | null, max = 140) => {
  const t = s?.trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const packageText = (i: DokumIngredient) => (i.priceSource === "water" ? null : `Paket ${num(i.packageSize, 3)} ${i.unit}`);
/** Kalemin değeri: paket fiyatı (KDV hariç); su ve buz maliyetsiz */
const priceDisplay = (i: DokumIngredient) => (i.priceSource === "water" ? "Maliyetsiz" : money(i.packagePrice));

/** Kategori kategori, kategoride malzeme malzeme; her malzeme 1 sayılır (bölüm başlığında kategorideki sayı) */
function perIngredient(items: DokumIngredient[], categories: NamedList, durum: "tahmini" | "kullanilmayan", sub: (i: DokumIngredient) => string | undefined): BreakdownGroup[] {
  return sortByList(categories, items.map((i) => i.category)).map((c) => ({
    key: c,
    label: listName(categories, c),
    rows: items
      .filter((i) => i.category === c)
      .map((i): BreakdownRow => ({ key: String(i.id), label: i.name, sub: sub(i), amount: 1, display: priceDisplay(i), href: listHref({ durum, ara: i.name }) })),
  }));
}

/** `categories`: kategorilerin Ayarlar'daki adı ve sırası */
export function ingredientBreakdowns(items: DokumIngredient[], categories: NamedList = SEED_INGREDIENT_CATEGORIES): IngredientBreakdowns {
  const active = items.filter((i) => i.active);
  const inactive = items.filter((i) => !i.active);
  const categoryRow = (c: string): BreakdownRow => {
    const xs = active.filter((i) => i.category === c);
    const estimates = xs.filter((i) => i.isEstimate).length;
    const unused = xs.filter((i) => !activeUses(i)).length;
    return {
      key: c,
      label: listName(categories, c),
      sub: parts([estimates ? `${num(estimates)} tahmini` : null, unused ? `${num(unused)} reçetede yok` : null]),
      amount: xs.length,
      href: listHref({ kategori: c }),
    };
  };
  return {
    all: [
      { key: "aktif", rows: sortByList(categories, active.map((i) => i.category)).map(categoryRow) },
      {
        key: "pasif",
        label: "Pasif malzemeler",
        apart: true,
        rows: sortByList(categories, inactive.map((i) => i.category)).map((c) => ({
          key: `pasif:${c}`,
          label: listName(categories, c),
          amount: inactive.filter((i) => i.category === c).length,
          href: listHref({ durum: "pasif", kategori: c }),
        })),
      },
    ],
    estimates: perIngredient(
      active.filter((i) => i.isEstimate),
      categories,
      "tahmini",
      (i) => parts([packageText(i), activeUses(i) ? `${num(activeUses(i))} üründe` : "Reçetede yok", clip(i.note)]),
    ),
    unused: perIngredient(
      active.filter((i) => !activeUses(i)),
      categories,
      "kullanilmayan",
      (i) => parts([packageText(i), i.usedIn.length ? `yalnız ${num(i.usedIn.length)} pasif üründe` : null, i.isEstimate ? "Tahmini fiyat" : null, clip(i.note)]),
    ),
  };
}
