import { bekleyenKimligi, type BekleyenBelge, type BekleyenGiris } from "../perakende/bekleyen-belge";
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
  /** Kasanın son özeti (kayıtlı kasa denemedeyse denemeninki); hiç gelmediyse null */
  ozet: {
    an: string;
    /** Mağaza'da stoğu 0'dan çok olan ürün sayısı */
    magazaUrun: number;
    /** İç depolarda duran adet */
    depoAdet: number;
  } | null;
  /** Onay bekleyen sayımlar (zilin ve Bugün'ün kuralı) */
  sayimlar: number[];
  /**
   * Mağaza'nın stoğu 0'ken onu ya da iç depoları artıracak, kasayı bekleyen belgeler (../perakende/bekleyen-belge.ts); yoksa anahtar yok.
   * `depoda`: uygulanınca iç depolarda olacak adet. `adres`: belgenin (birden çoksa listenin) panel adresi; pencere konsolun alan adındadır
   */
  bekleyen?: { belgeler: BekleyenBelge[]; depoda: number; adres: string };
  /** Kasa şimdi deneme kipindeyse (denemede kapanan günler panele gelmez) deneme bitince stoğun kalıp kalmayacağı; değilse null */
  denemede: DenemeUyarisi | null;
}

export type GecisStokUyarisi = "ozetYok" | "magazaBos" | "sayimBekliyor" | "denemede";

/**
 * Saklanan özet satırından Mağaza'nın ve iç depoların durumu; Mağaza = toplam − depolar. `icdepo` false: İç depolar özelliği kapalı,
 * Stok özeti gibi toplamla (transfer de açılamaz)
 */
export function stokDurumuOf(satir: { an: Date; bakiyeler: unknown; depoBakiyeleri: unknown } | null, icdepo = true): GecisStokDurumu["ozet"] {
  if (!satir) return null;
  const depolar = icdepo ? depoBakiyeleriOku(satir.depoBakiyeleri) : null;
  return {
    an: satir.an.toISOString(),
    magazaUrun: yerBakiyeleri(bakiyeleriOku(satir.bakiyeler), depolar, null).filter(([, q]) => q > 0).length,
    depoAdet: (depolar ?? []).reduce((n, [, , q]) => n + Math.max(q, 0), 0),
  };
}

/** Mağaza'nın 0 stoğunu ya da iç depoları artıracak bekleyen belgeler ve sonra iç depolarda olacak adet; yoksa null */
export function bekleyenOf(depoAdet: number, girisler: readonly BekleyenGiris[]): Omit<NonNullable<GecisStokDurumu["bekleyen"]>, "adres"> | null {
  const x = girisler.filter((b) => b.hesapta || b.girenler.some(([, adet]) => adet > 0));
  const toplam = (b: BekleyenGiris) => b.girenler.reduce((n, [, adet]) => n + adet, 0);
  const depoda = girisler.reduce((n, b) => n + (b.depo ? toplam(b) : b.tur === "transfer" ? -toplam(b) : 0), depoAdet);
  return x.length ? { belgeler: x.map(bekleyenKimligi), depoda: Math.max(depoda, 0) } : null;
}

/** Bekleyen belgelerin nereye mal getireceği (pencerenin sözü): `depoya` iç depoya giren; adedi belli olan onay bekleyecek sayımdan önce gelir */
export const bekleyenYeri = (belgeler: readonly BekleyenBelge[]): { magazaya: boolean; depoya: "uygulaninca" | "onaylaninca" | null } => ({
  magazaya: belgeler.some((b) => !b.depo),
  depoya: belgeler.some((b) => b.depo && !b.hesapta) ? "uygulaninca" : belgeler.some((b) => b.depo) ? "onaylaninca" : null,
});

export function gecisStokUyarilari(d: GecisStokDurumu): GecisStokUyarisi[] {
  return [
    ...(!d.ozet ? (["ozetYok"] as const) : d.ozet.magazaUrun === 0 ? (["magazaBos"] as const) : []),
    ...(d.sayimlar.length ? (["sayimBekliyor"] as const) : []),
    ...(d.denemede ? (["denemede"] as const) : []),
  ];
}

/** Açık onay ister mi. Denemenin sürmesi tek başına istemez: gün önceden seçilir, deneme o güne kadar sürebilir */
export const onayGerekir = (uyarilar: readonly GecisStokUyarisi[]): boolean => uyarilar.some((u) => u !== "denemede");
