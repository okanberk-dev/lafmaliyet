/**
 * GS1 sağlama hanesi ve UPC-E genişletmesi: tek kopya (docs/BARKOD.md › Biçim ve sağlama hanesi). Okuyucu katmanının biçim
 * tanıması (src/lib/barkod/bicim.ts) ve perakende kataloğunun barkod denetimi (src/lib/perakende/katalog.ts) buradan alır.
 * Okuyucu katmanının dışında durur: katalog her şubenin sunucu kodunca okunur, okuyucu modülleri ise yalnız mağaza
 * ekranlarına girer (tests/barkod-kapsam.test.ts).
 *
 * Saf: DOM'a, Next'e ve başka modüle bağlı değil.
 */

/**
 * GS1 sağlama hanesi (EAN-13, EAN-8, UPC-A, GTIN): sağdan başlayarak rakamlar sırayla 3 ve 1 ile çarpılır, toplamı 10'un
 * katına tamamlayan rakam. `veri` sağlama hanesi OLMADAN verilir
 */
export function gs1SaglamaHanesi(veri: string): number {
  let toplam = 0;
  for (let i = 0; i < veri.length; i++) {
    const rakam = veri.charCodeAt(veri.length - 1 - i) - 48;
    toplam += rakam * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (toplam % 10)) % 10;
}

/** Sağlama hanesi dahil kodun sağlaması tutuyor mu (yalnız rakam, en az 2 hane) */
export function gs1Tutar(kod: string): boolean {
  if (!/^\d{2,}$/.test(kod)) return false;
  return gs1SaglamaHanesi(kod.slice(0, -1)) === kod.charCodeAt(kod.length - 1) - 48;
}

/**
 * UPC-E'yi (8 hane: sayı sistemi 0 ya da 1, altı veri hanesi, sağlama) 12 haneli UPC-A'ya genişletir. Son veri hanesi
 * kuralı seçer: 0–2 → üretici kodunun ilk ikisi + o hane + "0000" + ürünün üç hanesi; 3 → üç hane + "00000" + iki hane;
 * 4 → dört hane + "00000" + bir hane; 5–9 → beş hane + "0000" + o hane. Sağlama hanesi aynen taşınır (UPC-E'nin sağlaması
 * genişletilmiş UPC-A'nın sağlamasıdır). Biçim tutmazsa null
 */
export function upcEGenislet(kod: string): string | null {
  if (!/^[01]\d{7}$/.test(kod)) return null;
  const ns = kod[0];
  const d = kod.slice(1, 7);
  const c = kod[7];
  const son = Number(d[5]);
  let govde: string;
  if (son <= 2) govde = `${d[0]}${d[1]}${d[5]}0000${d[2]}${d[3]}${d[4]}`;
  else if (son === 3) govde = `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`;
  else if (son === 4) govde = `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`;
  else govde = `${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}0000${d[5]}`;
  return `${ns}${govde}${c}`;
}
