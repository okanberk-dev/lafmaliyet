/**
 * Okutma kutusunun odağı ne zaman geri alacağı (KP-47a; docs/BARKOD.md › Okutma kutusu). Kutu odakta tutulur ki DataWedge'in
 * dize biçimi (metin yalnız odaktaki kutuya gider) kaybolmasın; ama klavyeyle gezinen kullanıcıyı kutuya hapsetmemeli
 * (klavye tuzağı, WCAG 2.1.2):
 *
 * - Odak boşluğa düştüyse (boş yere dokunmak, odaktaki öğenin kaybolması) kutuya döner.
 * - Sayfanın içerik alanı (`main`) odaklanabilir: boş yere dokununca odak ona geçer, kutuya döner (fareyle yazı
 *   seçilmediyse). "İçeriğe atla" ile varılandan geri alınmaz.
 * - Odak işaretçiyle (dokunma, fare) bir düğmeye ya da bağlantıya geçtiyse kutuya döner (düğmenin işi yine olur); açık
 *   pencerenin içindeki düğme hariç.
 * - Klavyeyle (Tab, Shift+Tab) geçilen hiçbir öğeden geri alınmaz: Tab kutudan ileri ve geri çıkar.
 * - Kutunun kendi klavye düğmesine, başka bir yazı kutusuna ve seçiciye geçen odak geri alınmaz.
 * - Ekran isteyince (seçicide seçim yapıldı, iş bitti) seçiciden de alınır; klavyeyle gezinenden yine alınmaz.
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okuyucu.test.ts doğrudan çalıştırır.
 */

/** Odağın geçtiği yer */
export type OdakHedefi = "bos" | "zemin" | "kendi-dugmesi" | "dugme" | "pencerede" | "secici" | "diger";

/** Son kullanıcı girdisinin türü (pointerdown ya da keydown) */
export type SonGiris = "isaretci" | "klavye" | null;

export function odakGeriAlinsinMi(hedef: OdakHedefi, sonGiris: SonGiris): boolean {
  if (hedef === "bos") return true;
  if (hedef === "dugme" || hedef === "zemin") return sonGiris === "isaretci";
  return false;
}

/** Ekran okutma kutusunun odağını istedi (`odakAni`): odaktaki öğeden alınsın mı */
export function odakIstenince(hedef: OdakHedefi, sonGiris: SonGiris): boolean {
  return hedef === "bos" || ((hedef === "secici" || hedef === "dugme" || hedef === "zemin") && sonGiris !== "klavye");
}
