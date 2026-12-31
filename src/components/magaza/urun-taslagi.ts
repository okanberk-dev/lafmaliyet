/**
 * Ekrandaki ürün formunda kaydedilmemiş değişiklik var mı. Form değişince yazar; kaydedilince, kapanınca ya da sayfası gizlenince
 * bırakır. Aynı sayfadaki "Etiket bas" penceresi okur: etiket kayıtlı bilgiyle basılır, verilen kod sayfayı yenileyip formu siler
 */
let acik = 0;

export function urunTaslagiVar(): () => void {
  acik++;
  let birakildi = false;
  return () => {
    if (!birakildi) acik--;
    birakildi = true;
  };
}

export const urunTaslagiAcik = (): boolean => acik > 0;
