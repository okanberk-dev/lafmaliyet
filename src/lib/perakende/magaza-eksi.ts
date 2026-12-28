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
  /** Bu ürünlere mal getiren, kasanın uygulamasını bekleyen belgeler; `duzelen`: uygulanınca eksiden çıkacak ürün sayısı. Yoksa anahtar yok */
  bekleyen?: { belgeler: BekleyenBelge[]; duzelen: number };
}

/** Özetin toplamlarından ve depo dağılımından; dağılım bilinmiyorsa toplam Mağaza'nındır. Eksiye düşen yoksa null */
export function magazaEksi(
  bakiyeler: readonly (readonly [number, number])[],
  depoBakiyeleri: readonly (readonly [number, number, number])[] | null,
  bekleyenler: readonly BekleyenGiris[] = [],
): MagazaEksi | null {
  const out: MagazaEksi = { urun: 0, depoda: 0 };
  // Ürün → uygulanınca Mağaza'ya eklenecek ve bunun iç depolardan çıkacak kısmı
  const girecek = new Map<number, { adet: number; depodan: number }>();
  for (const { tur, girenler } of bekleyenler) {
    for (const [urun, adet] of girenler) {
      const x = girecek.get(urun) ?? { adet: 0, depodan: 0 };
      girecek.set(urun, { adet: x.adet + adet, depodan: x.depodan + (tur === "transfer" ? adet : 0) });
    }
  }
  const eksiler = new Set<number>();
  let duzelen = 0;
  for (const [urun, { magaza, depolar }] of yerDagilimi(bakiyeler, depoBakiyeleri ?? [])!) {
    if (magaza >= 0) continue;
    eksiler.add(urun);
    const g = girecek.get(urun);
    if (g && magaza + g.adet >= 0) duzelen += 1;
    else if ([...depolar.values()].reduce((n, q) => n + q, 0) - (g?.depodan ?? 0) > 0) out.depoda += 1;
  }
  out.urun = eksiler.size;
  const belgeler = bekleyenler.filter((b) => b.girenler.some(([urun, adet]) => adet > 0 && eksiler.has(urun))).map(bekleyenKimligi);
  if (belgeler.length) out.bekleyen = { belgeler, duzelen };
  return out.urun ? out : null;
}
