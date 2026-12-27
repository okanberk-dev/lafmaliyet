/**
 * Okutma kutusunun odağı ne zaman geri alacağı (KP-47a; docs/BARKOD.md › Okutma kutusu). Kutu odakta tutulur ki DataWedge'in
 * dize biçimi (metin yalnız odaktaki kutuya gider) kaybolmasın; ama klavyeyle gezinen kullanıcıyı kutuya hapsetmemeli
 * (klavye tuzağı, WCAG 2.1.2):
 *
 * - Odak nereden kaçtıysa kaçsın bakılır: kutudan, adet formundan, seçiciden ya da kapanan pencereden.
 * - Odak boşluğa düştüyse (boş yere dokunmak, odaktaki öğenin kaybolması: kaydedilen adet formu) kutuya döner. Klavyeyle
 *   gezinenin bastığı düğme kaybolduysa ya da kapandıysa (Daha fazla, Geri al) dönmez: sayfadaki yerini yitirmesin.
 * - Pencere kapanınca odak açan düğmeye geri verildiyse (ya da o düğme kalmadıysa) kutuya döner. Pencereyi dokunarak açan
 *   klavyeyle gezinmiyordur: pencere açıkken gelen tuşlar (okuyucunun okuttuğu, pencerenin kutusuna yazılan) bunu değiştirmez.
 * - Sayfanın içerik alanının dışındaki işler (asistan, panel araması, telefon menüsü) kutuyu ilgilendirmez: orada düğmeye ya
 *   da boş yere dokununca odak alınmaz, oraya yazılan belgeye okutma olarak yazılmaz.
 * - Sayfanın içerik alanı (`main`) odaklanabilir: boş yere dokununca odak ona geçer, kutuya döner (fareyle yazı
 *   seçilmediyse). "İçeriğe atla" ile varılandan geri alınmaz.
 * - Odak işaretçiyle (dokunma, fare) bir düğmeye, bağlantıya, onay kutusuna ya da açılır başlığa geçtiyse kutuya döner
 *   (düğmenin işi yine olur); açık pencerenin içindeki düğme hariç.
 * - Klavyeyle (Tab, Shift+Tab) geçilen hiçbir öğeden geri alınmaz: Tab kutudan ileri ve geri çıkar.
 * - Kutunun kendi klavye düğmesine, başka bir yazı kutusuna ve seçiciye geçen odak geri alınmaz.
 * - Ekran isteyince (seçicide seçim yapıldı, iş bitti) seçiciden de alınır; klavyeyle gezinenden yine alınmaz.
 * - Kutu açılırken odağı alır; yalnız klavyeyle seçim yapanı seçiciden çıkarmaz.
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okuyucu.test.ts doğrudan çalıştırır.
 */

/** Odağın geçtiği yer */
export type OdakHedefi = "bos" | "zemin" | "kendi-dugmesi" | "dugme" | "pencerede" | "secici" | "diger";

/** Son kullanıcı girdisinin türü (pointerdown ya da keydown) */
export type SonGiris = "isaretci" | "klavye" | null;

/** `yazidan`: odağı yitiren öğe yazı kutusuydu (okutma kutusunun kendisi, adet kutusu) */
export function odakGeriAlinsinMi(hedef: OdakHedefi, sonGiris: SonGiris, yazidan: boolean): boolean {
  if (hedef === "bos") return yazidan || sonGiris !== "klavye";
  if (hedef === "dugme" || hedef === "zemin") return sonGiris === "isaretci";
  return false;
}

/** Ekran okutma kutusunun odağını istedi (`odakAni`): odaktaki öğeden alınsın mı */
export function odakIstenince(hedef: OdakHedefi, sonGiris: SonGiris): boolean {
  return hedef === "bos" || ((hedef === "secici" || hedef === "dugme" || hedef === "zemin") && sonGiris !== "klavye");
}

/** Kutu yeni açıldı ya da kullanıma açıldı (`autoFocus`): odak alınsın mı */
export function odakAcilista(hedef: OdakHedefi, sonGiris: SonGiris): boolean {
  return hedef !== "secici" || sonGiris !== "klavye";
}
