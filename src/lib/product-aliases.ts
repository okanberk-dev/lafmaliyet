/**
 * Ürünün öteki adları (ARA-AD, 3 Aralık 2026): panelde "Çay", sitede ve kasada "Tea" olan ürün aramada iki adla da
 * bulunsun, kartta ikinci ad görünsün. Kaynaklar: bağlı site kaleminin adı (sitenin son okumasının kopyası) ve kasanın
 * adları (`pos_mappings.posName`, ModPOS ve AsilPOS gün sonundan öğrenilen; hizmet satırı değil). Sunucu tarafı
 * src/server/data/product-aliases.ts; ekranlar: Ürünler, Fiyatlar (Toplu değiştir, Şube fiyatı, Geçmiş), Site menüsü,
 * Cmd-K, Satışlar ve Analiz'in ürün seçicileri.
 *
 * Saf modül, tarayıcıya da girer.
 */

/** Karşılaştırma anahtarı: Türkçe büyük/küçük harf ve aksan duyarsız, tek boşluk (src/components/ui/filters.tsx › fold ile aynı) */
export function aliasKey(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** En çok bu kadar öteki ad (bir ürünün yüzlerce POS adı aramayı ve kartı şişirmesin) */
export const ALIASES_MAX = 6;

/**
 * Panel adından ve birbirinden (harf ve aksan duyarsız) farklı öteki adlar, verilen sırayla (önce sitenin adı, sonra
 * kasanın adları), en çok ALIASES_MAX. Boş ve tekrarlı adlar düşer.
 */
export function productAliases(name: string, others: readonly (string | null | undefined)[]): string[] {
  const seen = new Set([aliasKey(name)]);
  const out: string[] = [];
  for (const o of others) {
    const t = o?.replace(/\s+/g, " ").trim();
    if (!t) continue;
    const k = aliasKey(t);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= ALIASES_MAX) break;
  }
  return out;
}

/** Arama metnine eklenecek kısım: öteki adlar boşlukla */
export const aliasSearchText = (aliases: readonly string[] | null | undefined) => (aliases?.length ? ` ${aliases.join(" ")}` : "");

/** Kartın ikinci satırı: "Diğer ad: Tea" (ilk iki ad); yoksa null */
export function aliasCaption(aliases: readonly string[] | null | undefined): string | null {
  if (!aliases?.length) return null;
  return `Diğer ad: ${aliases.slice(0, 2).join(", ")}${aliases.length > 2 ? "…" : ""}`;
}
