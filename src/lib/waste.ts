import type { Dil } from "./dil";
import { miktarBirimi } from "./dil/birim";
import { ortakBicim } from "./dil/ortak-bicim";
import { zayiMetin } from "./zayi-ekran-metin";

/**
 * Zayi ve ikram (saf; testli: tests/zayi-ikram.test.ts). Personel gün içinde atılan / bozulan (zayi) ve ödenmeden
 * verilen (ikram: müşteriye, personele, tadım) ürün ya da hammaddeyi girer. Tutarlılık ekranı bunları satıştan ayrı
 * tüketim olarak gösterir, kasa raporu günün özetini taşır. Ayrıntı: docs/ZAYI-IKRAM.md.
 */

export type WasteKind = "zayi" | "ikram";

export const WASTE_KIND_LABEL: Record<WasteKind, string> = { zayi: zayiMetin.tr.zayi, ikram: zayiMetin.tr.ikram };

/** Hızlı seçilen nedenler (serbest not ayrıca yazılır) */
export const WASTE_REASONS: Record<WasteKind, string[]> = {
  zayi: [zayiMetin.tr.bozulduTarihiGecti, zayiMetin.tr.dokulduKirildi, zayiMetin.tr.yanlisHazirlandi, zayiMetin.tr.musteriGeriGonderdi, zayiMetin.tr.diger],
  ikram: [zayiMetin.tr.musteri, zayiMetin.tr.personel, zayiMetin.tr.tadimDeneme, zayiMetin.tr.diger],
};

/** Türün adı kişinin dilinde */
export const wasteKindLabel = (kind: WasteKind, dil: Dil = "tr"): string => zayiMetin(dil)[kind];

/**
 * Hızlı seçilen nedenin adı kişinin dilinde. Kayda hep Türkçesi yazılır (herkesin göreceği tek değer); elle yazılmış ya da
 * AsilPOS'tan gelen neden olduğu gibi kalır
 */
export function wasteReasonText(reason: string, dil: Dil = "tr"): string {
  if (dil === "tr") return reason;
  const tr = zayiMetin.tr;
  const a = NEDENLER.find((k) => tr[k] === reason);
  return a ? zayiMetin(dil)[a] : reason;
}
const NEDENLER = ["bozulduTarihiGecti", "dokulduKirildi", "yanlisHazirlandi", "musteriGeriGonderdi", "diger", "musteri", "personel", "tadimDeneme"] as const;

/** Seçilebilen kalem: menü ürünü (adet) ya da hammadde (sayım biriminde; yoksa kendi biriminde) */
export interface WasteChoice {
  type: "product" | "ingredient";
  id: number;
  name: string;
  /** "adet" ya da KG, LT, ADET, DİLİM, gr, ml… */
  unit: string;
  /** Girilen miktar × factor = malzemenin kendi birimi (KG → gr: 1000) */
  factor: number;
  /** Arama için: kategori ya da grup */
  group: string;
}

/** Ürünün kayıttaki adı: "Latte M", "Cookie" (tek boy) */
export function productLabel(p: { name: string; size: string }): string {
  return p.size === "Tek" ? p.name : `${p.name} ${p.size}`;
}

/** "2 adet", "1,5 KG" */
export function qtyText(qty: number, unit: string, dil: Dil = "tr"): string {
  return miktarBirimi(ortakBicim(dil).num(qty, 3), unit, dil);
}

export interface WasteLine {
  kind: WasteKind;
  name: string;
  qty: number;
  unit: string;
}

/**
 * Günün özeti, kalem kalem: "2× Latte M, 1× Cookie" (adetli ürünler), hammaddede miktar ("Süt 1,5 LT"). Aynı
 * kalem birleştirilir; en çok `max` kalem, kalanı "+3".
 */
export function summarize(lines: WasteLine[], kind: WasteKind, max = 6, dil: Dil = "tr"): string | null {
  const merged = new Map<string, { name: string; qty: number; unit: string }>();
  for (const l of lines.filter((x) => x.kind === kind)) {
    const key = `${l.name}|${l.unit}`;
    const cur = merged.get(key) ?? { name: l.name, qty: 0, unit: l.unit };
    cur.qty += l.qty;
    merged.set(key, cur);
  }
  if (!merged.size) return null;
  const parts = [...merged.values()].map((m) => (m.unit === "adet" ? `${ortakBicim(dil).num(m.qty, 3)}× ${m.name}` : `${m.name} ${qtyText(m.qty, m.unit, dil)}`));
  return parts.length > max ? `${parts.slice(0, max).join(", ")} +${parts.length - max}` : parts.join(", ");
}

/** Arama: Türkçe büyük/küçük harf ve aksan farkı gözetmeden, kelime kelime */
export function matchesChoice(choice: Pick<WasteChoice, "name" | "group">, query: string): boolean {
  const fold = (s: string) =>
    s
      .toLocaleLowerCase("tr")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/ı/g, "i");
  const hay = fold(`${choice.name} ${choice.group}`);
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

/**
 * db:reset'te zayi / ikram kayıtları kalır (kasa raporları ve kasadan çıkanlar gibi; scripts/seed.ts). Ürünler ve
 * hammaddeler ilk aktarımdan yeniden yüklenip kimlikleri baştan sayıldığı için kayıt yalnız aynı kimlikte aynı adı taşıyan
 * ürüne ya da hammaddeye bağlı kalır (ilk aktarımdan gelenler); yoksa (sonradan eklenip silinen kalem) yalnız adıyla durur
 * ve tüketim hesabına girmez.
 */
export function relinkWaste<W extends { productId: number | null; ingredientId: number | null; name: string }>(
  rows: readonly W[],
  products: readonly { id: number; name: string; size: string }[],
  ingredients: readonly { id: number; name: string }[],
): W[] {
  const product = new Map(products.map((p) => [p.id, productLabel(p)]));
  const ingredient = new Map(ingredients.map((i) => [i.id, i.name]));
  return rows.map((w) => ({
    ...w,
    productId: w.productId !== null && product.get(w.productId) === w.name ? w.productId : null,
    ingredientId: w.ingredientId !== null && ingredient.get(w.ingredientId) === w.name ? w.ingredientId : null,
  }));
}
