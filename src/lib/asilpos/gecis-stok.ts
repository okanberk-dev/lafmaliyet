import { bakiyeleriOku } from "../perakende/stok-ozeti";
import type { DenemeUyarisi } from "../perakende/deneme-uyarisi";
import { depoBakiyeleriOku, yerBakiyeleri } from "../perakende/ic-depo";

/**
 * Geçiş günü seçilirken mağazanın stoğu (docs/ASILPOS.md › Geçiş günü): Mağaza'nın stoğu 0'ken, onay bekleyen sayım varken ya
 * da kasa stok durumunu hiç bildirmemişken pencere söyler ve açık onay ister. Bilgidir: gün yine kaydedilir. Kafede ve stoğu
 * kapalı mağazada yoktur.
 *
 * Saf: veritabanına ve Next'e bağlı değil. Okuyan src/server/perakende/gecis-stok.ts, çizen
 * src/components/sube-islemleri/gecis-stok.tsx.
 */

export interface GecisStokDurumu {
  /** Mağazanın ülkesi (özetin anı mağazanın saatiyle yazılır) */
  ulke: string | null;
  /** Kasanın son özeti (kasa denemedeyse denemeninki); hiç gelmediyse null */
  ozet: {
    an: string;
    /** Mağaza'da stoğu 0'dan çok olan ürün sayısı */
    magazaUrun: number;
    /** İç depolarda duran adet */
    depoAdet: number;
  } | null;
  /** Onay bekleyen sayımlar (zilin ve Bugün'ün kuralı) */
  sayimlar: number[];
  /** Kasa şimdi deneme kipindeyse (denemede kapanan günler panele gelmez) deneme bitince stoğun kalıp kalmayacağı; değilse null */
  denemede: DenemeUyarisi | null;
}

export type GecisStokUyarisi = "ozetYok" | "magazaBos" | "sayimBekliyor" | "denemede";

/** Saklanan özet satırından Mağaza'nın ve iç depoların durumu; Mağaza = toplam − depolar */
export function stokDurumuOf(satir: { an: Date; bakiyeler: unknown; depoBakiyeleri: unknown } | null): GecisStokDurumu["ozet"] {
  if (!satir) return null;
  const depolar = depoBakiyeleriOku(satir.depoBakiyeleri);
  return {
    an: satir.an.toISOString(),
    magazaUrun: yerBakiyeleri(bakiyeleriOku(satir.bakiyeler), depolar, null).filter(([, q]) => q > 0).length,
    depoAdet: (depolar ?? []).reduce((n, [, , q]) => n + Math.max(q, 0), 0),
  };
}

export function gecisStokUyarilari(d: GecisStokDurumu): GecisStokUyarisi[] {
  return [
    ...(!d.ozet ? (["ozetYok"] as const) : d.ozet.magazaUrun === 0 ? (["magazaBos"] as const) : []),
    ...(d.sayimlar.length ? (["sayimBekliyor"] as const) : []),
    ...(d.denemede ? (["denemede"] as const) : []),
  ];
}

/** Açık onay ister mi. Denemenin sürmesi tek başına istemez: gün önceden seçilir, deneme o güne kadar sürebilir */
export const onayGerekir = (uyarilar: readonly GecisStokUyarisi[]): boolean => uyarilar.some((u) => u !== "denemede");
