import { FEATURE_ELSEWHERE } from "./branch-features";
import { type BranchRow, type BranchScope, tillBranches, tumuMu } from "./branches";
import { activePosTillIds } from "./pos/tills";

/**
 * Ayarlar'ın AsilPOS kartı seçili şubeye göre (şube kapsamı C P2-2; docs/SUBE.md › Ayarlar'da kasa kartları):
 * kasası o sistem olmayan şube seçiliyken kart "Bu şubede kullanılmıyor" satırına iner ve sistemin kullanıldığı şubeyi
 * seçtiren bağlantıyı gösterir; "Tümü"de kartlar şube adıyla çizilir. Hangi şubenin kasasının ne olduğu kütükten:
 * AsilPOS kasaları `activePosTillIds` (kasa kaynağı AsilPOS olan açık şubeler, hiç yoksa Marina; çok şube). ModPOS kartı
 * canlı bağlantıyla birlikte kaldırıldı (docs/planlar/modpos-kaldirma.md).
 *
 * Saf: veritabanına ve Next'e bağlı değil; `tests/asilpos-sube.test.ts` doğrudan çalıştırır.
 */

type CardBranch = Pick<BranchRow, "id" | "name" | "kind" | "posSource" | "active" | "sortOrder">;

export type PosCardView =
  /** Kart bölümleriyle: `ids` bölümlerin şubeleri, `named` bölüm ve özet şube adıyla ("Tümü"de birden çok kasa) */
  | { kind: "show"; ids: string[]; named: boolean }
  /** Seçili şubede kullanılmıyor: sistemin kullanıldığı şubeler (o şubeyi seçtiren bağlantılar) */
  | { kind: "elsewhere"; users: { id: string; name: string }[] }
  /** Şubelerle sınırlı yöneticinin hiçbir şubesinde bu sistem yok: kart çizilmez */
  | { kind: "none" };

/** Özet satırının metni (kart kapalıyken ve telefonda) */
export const POS_ELSEWHERE = FEATURE_ELSEWHERE;

/** Birden çok kasa açıkken "Tümü"de bölümler şube adıyla */
function namedAll(scope: BranchScope, branches: readonly CardBranch[]): boolean {
  return tumuMu(scope) && tillBranches(branches).length > 1;
}

/**
 * Kartın görünümü: `used` sistemin kullanıldığı şubeler (sıralı). Seçim "Tümü"yse ya da kütükte yoksa bütün bölümler;
 * seçili şube kullanıyorsa yalnız onunki; kullanmıyorsa "kullanılmıyor". Kullanan şubelerin hiçbiri açık fiziksel şube
 * değilse (tek şubeli eski kurulum: AsilPOS'un geri düşüş şubesi kütükte yok) kart bugünkü gibi çizilir, satıra inmez
 */
function cardView(scope: BranchScope, branches: readonly CardBranch[], used: readonly string[]): PosCardView {
  const tills = tillBranches(branches);
  const users = tills.filter((b) => used.includes(b.id)).map((b) => ({ id: b.id, name: b.name }));
  const known = branches.some((b) => b.id === scope && b.active);
  if (tumuMu(scope) || !known || !users.length) return { kind: "show", ids: [...used], named: namedAll(scope, branches) && users.length > 0 };
  if (used.includes(scope)) return { kind: "show", ids: [scope], named: false };
  return { kind: "elsewhere", users };
}

/**
 * AsilPOS kartı (çok şube): kasası AsilPOS olan şube seçiliyken yalnız onun bölümü, "Tümü"de her kasanın adıyla bir bölüm;
 * kasası ModPOS olan şube seçiliyken "kullanılmıyor". `sinirli`: `branches` şubelerle sınırlı yöneticinin süzülmüş kütüğü:
 * eski tek kasalı kurulumun geri düşüş şubesi (activePosTillIds) onun kütüğünde yoksa sayılmaz, başka şubenin kartı çizilmez
 */
export function asilposCardView(scope: BranchScope, branches: readonly CardBranch[], sinirli = false): PosCardView {
  const used = activePosTillIds(branches);
  if (!sinirli) return cardView(scope, branches, used);
  const onun = used.filter((id) => branches.some((b) => b.id === id));
  return onun.length ? cardView(scope, branches, onun) : { kind: "none" };
}

/** "Kullanılmıyor" kartının açıklaması: "AsilPOS Marina şubesinin kasası; ayarları Marina seçiliyken ya da Tümü'nde görünür." */
export function posElsewhereText(system: string, users: readonly { name: string }[]): string {
  const names = users.map((u) => u.name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} ve ${names.at(-1)}` : (names[0] ?? "");
  const whose = names.length > 1 ? `${list} şubelerinin kasası` : `${list} şubesinin kasası`;
  const when = names.length > 1 ? "o şubelerden biri seçiliyken" : `${list} seçiliyken`;
  return `${system} ${whose}; ayarları ${when} ya da Tümü'nde görünür.`;
}
