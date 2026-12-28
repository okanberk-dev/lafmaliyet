import { bekleyenKimligi, type BekleyenBelge, type BekleyenGiris } from "./bekleyen-belge";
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
  /** Bunlardan iç depolarda adedi olanlar: depo transferiyle düzelir. Bekleyen belgeler uygulanınca eksiden çıkacaklar sayılmaz */
  depoda: number;
  /**
   * Bu ürünlere mal getiren, kasanın uygulamasını bekleyen belgeler; `duzelen`: uygulanınca eksiden çıkacak ürün sayısı, `depoyaGelen`:
   * eksi kalıp malı bekleyen belgeyle iç depoya girecekler (sonra depo transferi ister; `depoda`ya katılmaz). Yoksa anahtar yok
   */
  bekleyen?: { belgeler: BekleyenBelge[]; duzelen: number; depoyaGelen?: number };
}

/** Özetin toplamlarından ve depo dağılımından; dağılım bilinmiyorsa toplam Mağaza'nındır. Eksiye düşen yoksa null */
export function magazaEksi(
  bakiyeler: readonly (readonly [number, number])[],
  depoBakiyeleri: readonly (readonly [number, number, number])[] | null,
  bekleyenler: readonly BekleyenGiris[] = [],
): MagazaEksi | null {
  const out: MagazaEksi = { urun: 0, depoda: 0 };
  // Ürün → uygulanınca Mağaza'ya eklenecek, bunun iç depolardan çıkacak kısmı ve iç depolara girecek
  const girecek = new Map<number, { adet: number; depodan: number; depoya: number }>();
  for (const { tur, depo, girenler } of bekleyenler) {
    for (const [urun, adet] of girenler) {
      const x = girecek.get(urun) ?? { adet: 0, depodan: 0, depoya: 0 };
      if (depo) x.depoya += adet;
      else x.adet += adet;
      if (tur === "transfer") x.depodan += adet;
      girecek.set(urun, x);
    }
  }
  const eksiler = new Set<number>();
  const depoyaGelen = new Set<number>();
  let duzelen = 0;
  for (const [urun, { magaza, depolar }] of yerDagilimi(bakiyeler, depoBakiyeleri ?? [])!) {
    if (magaza >= 0) continue;
    eksiler.add(urun);
    const g = girecek.get(urun) ?? { adet: 0, depodan: 0, depoya: 0 };
    const depoda = [...depolar.values()].reduce((n, q) => n + q, 0) - g.depodan;
    if (magaza + g.adet >= 0) duzelen += 1;
    else if (depoda + g.depoya <= 0) continue;
    else if (depoda > 0) out.depoda += 1;
    else depoyaGelen.add(urun);
  }
  out.urun = eksiler.size;
  const belgeler = bekleyenler.filter((b) => b.girenler.some(([urun, adet]) => adet > 0 && (b.depo ? depoyaGelen : eksiler).has(urun))).map(bekleyenKimligi);
  if (belgeler.length) out.bekleyen = { belgeler, duzelen, ...(depoyaGelen.size ? { depoyaGelen: depoyaGelen.size } : {}) };
  return out.urun ? out : null;
}
