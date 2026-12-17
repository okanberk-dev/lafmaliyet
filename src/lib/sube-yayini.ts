/**
 * Şube seçiminin sekmeler arası duyurusu (PN16; src/components/panel/branch-picker.tsx). Seçim çerezdedir (httpOnly; istemci
 * okuyamaz): bir sekmede şube değişince öbür sekmelerin sayfası bir sonraki istekte yeni çerezle çizilir, ama kenar
 * çubuğundaki seçici (düzen, gezinmede yeniden çizilmez) eski değeri gösterirdi. Seçimi değişen sekme yeni değeri
 * `BroadcastChannel`'la duyurur; öbür sekme kendi gösterdiğinden farklıysa sayfayı sunucudan yeniler (görünürse hemen,
 * arka plandaysa öne gelince). Saf: tarayıcıya ve Next'e bağlı değil.
 */

/** Kanalın adı (aynı kökenin sekmeleri) */
export const SUBE_KANALI = "laf-sube";

/** Kanaldaki ileti: yeni seçim */
export interface SubeYayini {
  scope: string;
}

/** Kanaldan gelen veri geçerli bir duyuru mu (başka bir sürümün ya da bozuk iletinin verisi yok sayılır) */
export function subeYayiniOku(veri: unknown): SubeYayini | null {
  if (!veri || typeof veri !== "object") return null;
  const scope = (veri as { scope?: unknown }).scope;
  return typeof scope === "string" && scope.length > 0 && scope.length <= 64 ? { scope } : null;
}

/**
 * Duyurunun bu sekmedeki adımı: "yok" (aynı seçim, okunamayan ileti ya da şubesi kilitli kişi: kilitli personelin seçimi
 * değişmez), "bekle" (sekme arka planda: öne gelince yenilenir), "yenile"
 */
export function subeYayiniAdimi(o: { veri: unknown; scope: string; locked: boolean; gizli: boolean }): "yok" | "bekle" | "yenile" {
  const y = subeYayiniOku(o.veri);
  if (!y || o.locked || y.scope === o.scope) return "yok";
  return o.gizli ? "bekle" : "yenile";
}

/**
 * Seçici çizildiğinde duyurulacak seçim: yalnız bu sekmede seçim gerçekten değiştiyse (önceki çizimde başka bir değer
 * vardı); ilk çizim duyurulmaz. Öbür sekmenin duyurusuyla yenilenen sekme de duyurur: o sekmelerde seçim zaten aynıdır, adım
 * "yok" olur (döngü yok)
 */
export function duyurulacakSecim(onceki: string | null, scope: string): string | null {
  return onceki !== null && onceki !== scope ? scope : null;
}
