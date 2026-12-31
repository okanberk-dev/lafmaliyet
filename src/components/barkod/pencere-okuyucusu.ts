/**
 * Okutmayı kendine alan açık pencere (ör. "Etiket bas": basılan etiketi denemek için okutulur). Böyle bir pencere varken sayfanın
 * okuyucusu dinlemez: kod altta kalan forma yazılmaz, sayfa başka ürüne geçmez. Pencere etkisinde açar, kapanınca ya da sayfası
 * gizlenince (Next, geri dönülen sayfayı saklar) bırakır
 */
let acik = 0;
const dinleyenler = new Set<() => void>();
const haberVer = () => dinleyenler.forEach((d) => d());

export function okuyucuyuAl(): () => void {
  acik++;
  haberVer();
  let birakildi = false;
  return () => {
    if (birakildi) return;
    birakildi = true;
    acik--;
    haberVer();
  };
}

export const pencereOkuyor = (): boolean => acik > 0;

export function pencereOkuyucusunuDinle(d: () => void): () => void {
  dinleyenler.add(d);
  return () => dinleyenler.delete(d);
}
