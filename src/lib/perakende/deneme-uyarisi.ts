/**
 * Deneme sürerken stok ekranının uyarısı (docs/MAGAZA-STOK.md › Deneme sürerken uyarı): kasa denemede mi ve hangi uyarı yazılır.
 * Yeni alan yok: kanıt panelin zaten sakladığı bildirimlerdir (stok özeti, belgelerin sonucu ve uygulaması, bağlantı
 * sorusundaki seviye).
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil. Okuyan src/server/perakende/deneme-uyarisi.ts; metinler
 * ./deneme-uyarisi-metin.ts; tests/deneme-uyarisi.test.ts sınar.
 */

/** Deneme bitince stoğu ve sayımları koruyan kasanın sözleşme seviyesi */
export const STOK_KORUYAN_SEVIYE = 4;

/** `bekle`: denemeyi bitirmeden stoğu koruyan kasa sürümü beklenir */
export type DenemeUyarisi = "bekle";

export interface DenemeKaniti {
  /** Şubenin mağaza stoğu var mı (perakende ve `stok` özelliği açık) */
  stokVar: boolean;
  /** Kasanın deneme kipinde ve gerçek kullanımda yaptığı son bildirimin anı (yoksa null) */
  sonDeneme: Date | null;
  sonGercek: Date | null;
  /** Kasanın son bildirdiği stok sözleşmesi seviyesi (bilinmiyorsa null) */
  seviye: number | null;
}

/** Kasanın son bildirimi deneme kipinden mi: gerçek kullanımın sonraki ilk bildirimi denemeyi kapatır */
export function kasaDenemede(k: Pick<DenemeKaniti, "sonDeneme" | "sonGercek">): boolean {
  return k.sonDeneme !== null && (k.sonGercek === null || k.sonDeneme.getTime() > k.sonGercek.getTime());
}

/** Ekrana yazılacak uyarı; gerekmiyorsa null. Bilinmeyen seviye stoğu korumayan sürüm sayılır */
export function denemeUyarisiOf(k: DenemeKaniti): DenemeUyarisi | null {
  if (!k.stokVar || !kasaDenemede(k)) return null;
  return k.seviye !== null && k.seviye >= STOK_KORUYAN_SEVIYE ? null : "bekle";
}
