import { Children, cloneElement, isValidElement, type ReactNode } from "react";

import { namesText } from "@/lib/modpos/kapsam";

/**
 * Yardım metinlerinde ModPOS'a ait parçalar (docs/arsiv/MODPOS-API.md › Hangi şubede görünür; kural src/lib/modpos/kapsam.ts).
 * Metin bir kez yazılır; sayfa onu okuyanın kasasına göre süzer (`forKasa`):
 *
 * - Yöneticinin Yardım'ı firma genelidir: en az bir açık şubenin kasası ModPOS'taysa ModPOS parçaları görünür ve
 *   `<ModposNames />` şubelerin adını yazar ("ModPOS'lu şubede (Tuzla)"); hiçbiri ModPOS'ta değilse parçalar hiç çizilmez.
 * - Personelin Yardım'ı şubeye bağlıdır: şubesine kilitli kişide yalnız kendi şubesinin kasası sayılır (Marina'nın
 *   personeli ModPOS yönergesi görmez); şubesiz hesapta firma geneli kural.
 *
 * Süzme arama metninden önce yapılır: gizlenen parça aramada da bulunmaz. Kütük okunamazsa metin bugünkü gibi (ModPOS
 * parçaları görünür, ad yazılmaz).
 */

/** Yalnız ModPOS'lu şube varken görünen parça */
export function ModposOnly({ children }: { children?: ReactNode }) {
  return <>{children}</>;
}

/** ModPOS'lu şubelerin adı, ayraç içinde ve başta boşlukla: " (Tuzla)". Süzülmeden çizilirse boş */
export function ModposNames() {
  return null;
}

/** Okuyanın kasası: ModPOS parçaları görünsün mü, hangi şubeler için */
export interface KasaHelp {
  modpos: boolean;
  /** ModPOS'lu şubelerin adları (bilinmiyorsa boş: ad yazılmaz) */
  names: readonly string[];
}

/** Kütük okunamadığında: metin bugünkü gibi */
export const KASA_HELP_UNKNOWN: KasaHelp = { modpos: true, names: [] };

/** Ağaçta ModPOS parçası var mı (yoksa metin olduğu gibi kalır: yeniden kurulmaz, anahtarları bozulmaz) */
function hasKasaPart(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(hasKasaPart);
  if (!isValidElement<{ children?: ReactNode }>(node)) return false;
  return node.type === ModposOnly || node.type === ModposNames || hasKasaPart(node.props.children);
}

/** Yardım metnini okuyanın kasasına göre süzer (ModposOnly gizlenir ya da açılır, ModposNames adlara döner) */
export function forKasa(node: ReactNode, k: KasaHelp): ReactNode {
  if (!hasKasaPart(node)) return node;
  // Yeniden kurulan dizi anahtarsız kalmasın (Children.toArray anahtar verir, boşları atar)
  if (Array.isArray(node)) return Children.toArray(node.map((n) => forKasa(n, k)));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (node.type === ModposOnly) return k.modpos ? forKasa(node.props.children, k) : null;
  if (node.type === ModposNames) return k.modpos && k.names.length ? ` (${namesText(k.names)})` : null;
  const kids = Children.toArray(forKasa(node.props.children, k));
  return cloneElement(node, { children: kids.length === 0 ? null : kids.length === 1 ? kids[0] : kids });
}
