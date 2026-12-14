/**
 * Okutma kutusunun odağı ne zaman geri alacağı (KP-47a; docs/BARKOD.md › Okutma kutusu). Kutu odakta tutulur ki DataWedge'in
 * dize biçimi (metin yalnız odaktaki kutuya gider) kaybolmasın; ama klavyeyle gezinen kullanıcıyı kutuya hapsetmemeli
 * (klavye tuzağı, WCAG 2.1.2):
 *
 * - Odak boşluğa düştüyse (boş yere dokunmak, odaktaki öğenin kaybolması) kutuya döner.
 * - Odak işaretçiyle (dokunma, fare) bir düğmeye ya da bağlantıya geçtiyse kutuya döner (düğmenin işi yine olur); açık
 *   pencerenin içindeki düğme hariç.
 * - Klavyeyle (Tab, Shift+Tab) geçilen hiçbir öğeden geri alınmaz: Tab kutudan ileri ve geri çıkar.
 * - Kutunun kendi klavye düğmesine ve başka bir yazı kutusuna geçen odak geri alınmaz.
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okuyucu.test.ts doğrudan çalıştırır.
 */

/** Odağın geçtiği yer */
export type OdakHedefi = "bos" | "kendi-dugmesi" | "dugme" | "pencerede" | "diger";

/** Son kullanıcı girdisinin türü (pointerdown ya da keydown) */
export type SonGiris = "isaretci" | "klavye" | null;

export function odakGeriAlinsinMi(hedef: OdakHedefi, sonGiris: SonGiris): boolean {
  if (hedef === "bos") return true;
  if (hedef === "dugme") return sonGiris === "isaretci";
  return false;
}
