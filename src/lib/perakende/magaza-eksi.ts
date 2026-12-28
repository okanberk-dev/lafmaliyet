import { yerDagilimi } from "./ic-depo";

/**
 * Mağaza'da eksiye düşen ürünler (docs/MAGAZA-STOK.md › Mağaza'da eksiye düşen ürün): satış hep Mağaza'dan düşer, stoğu yalnız
 * iç depoda olan ürün satılınca Mağaza eksiye iner ve kasa satışı durdurmaz. Toplam artı kaldığı için bütün yerlerin
 * listesinde görünmez; Bugün'ün mağaza kartı ve Stok özeti bu sayıyla söyler.
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */
export interface MagazaEksi {
  /** Mağaza'da eksiye düşen ürün sayısı (Stok özeti'nin Mağaza ve "Eksiye düşen" süzgecininki) */
  urun: number;
  /** Bunlardan iç depolarda adedi olanlar: depo transferiyle düzelir */
  depoda: number;
}

/** Özetin toplamlarından ve depo dağılımından; dağılım bilinmiyorsa toplam Mağaza'nındır. Eksiye düşen yoksa null */
export function magazaEksi(bakiyeler: readonly (readonly [number, number])[], depoBakiyeleri: readonly (readonly [number, number, number])[] | null): MagazaEksi | null {
  const out: MagazaEksi = { urun: 0, depoda: 0 };
  for (const { magaza, depolar } of yerDagilimi(bakiyeler, depoBakiyeleri ?? [])!.values()) {
    if (magaza >= 0) continue;
    out.urun += 1;
    if ([...depolar.values()].reduce((n, q) => n + q, 0) > 0) out.depoda += 1;
  }
  return out.urun ? out : null;
}
