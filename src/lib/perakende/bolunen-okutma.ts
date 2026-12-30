/**
 * Bir kısmı doğru ürüne geçen okutma (docs/MAGAZA-STOK.md › Barkodu düzeltme): 10 adetlik tek satır geri alınır, 6 kalan ve 4 geçen
 * olarak yeniden yazılır. Hangisinin yerine hangilerinin geçtiği belgenin düzeltme kaydındadır (`BarkodDuzeltmesi.bolunen`): eski satırı
 * bilen telefonun bekleyen geri alması parçalarını bununla bulur.
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

export interface BolunenOkutma {
  /** Bölünen (geri alınan) okutma ve yerine yazılan iki okutma */
  asil: string;
  kalan: string;
  gecen: string;
}

/** `adet` dolana kadar verilen sırayla geçen okutmalar; sonuncusu fazlaysa bölünür (en çok bir okutma). Toplamları `adet`'ten az olmamalı */
export function gecenOkutmalar(okutmalar: readonly { id: string; adet: number }[], adet: number): { tam: string[]; bolunen: { id: string; gecen: number; kalan: number } | null } {
  const tam: string[] = [];
  let kalan = adet;
  for (const o of okutmalar) {
    if (kalan <= 0) break;
    if (o.adet > kalan) return { tam, bolunen: { id: o.id, gecen: kalan, kalan: o.adet - kalan } };
    tam.push(o.id);
    kalan -= o.adet;
  }
  return { tam, bolunen: null };
}

/** Bölünmeyle yazılmış okutmaların ilk asılı (parçası da bölünmüşse en baştaki): dosyanın satırları bununla sayılır */
export function parcalarinAsillari(kayitlar: readonly { bolunen?: BolunenOkutma }[] | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  // Kayıtlar yapılış sırasıyladır: asıl, parçasından önce bölünmüştür
  for (const { bolunen: b } of kayitlar ?? []) if (b) for (const x of [b.kalan, b.gecen]) out.set(x, out.get(b.asil) ?? b.asil);
  return out;
}

/** Okutmanın bugünkü parçaları: bölünmemişse kendisi. Parçası da bölünmüşse onun parçaları; düzeltme geri alınmış olsa da bölünme durur */
export function okutmaParcalari(kayitlar: readonly { bolunen?: BolunenOkutma }[] | null | undefined, id: string): string[] {
  const b = kayitlar?.find((x) => x.bolunen?.asil === id)?.bolunen;
  return b ? [...okutmaParcalari(kayitlar, b.kalan), ...okutmaParcalari(kayitlar, b.gecen)] : [id];
}
