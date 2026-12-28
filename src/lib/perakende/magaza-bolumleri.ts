/**
 * Mağaza'nın miktarının bölümlerin son sayımıyla gösterilmesi (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri). Satış, iade ve mal
 * girişi Mağaza'da bölüm söylemez: bölümlerin kaydı son sayımda bulunandır, kasanın adediyle arasındaki fark hiçbir bölüme
 * yazılmaz, adıyla söylenir.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil
 */

export interface MagazaBolumPayi {
  id: number;
  ad: string;
  /** `sayimda` verilmişse ondan sonra çıkan düşülmüş */
  miktar: number;
  /** Ürün tek bölümdeyse sonradan çıkan oradandır: son sayımdaki adet */
  sayimda?: number;
}
export interface MagazaDagilimi {
  bolumler: MagazaBolumPayi[];
  /** Artı: henüz bir bölümde sayılmayan. Eksi: sayımdan sonra çıkan, hangi bölümden olduğu bilinmeyen */
  acik: number;
}

/** Etkin bölümü olmayan mağazada null: ekran yalnız Mağaza'nın miktarını yazar */
export function magazaDagilimi(miktar: number, bolumler: readonly { id: number; ad: string; arsiv: boolean }[], stok: ReadonlyMap<number, number> | undefined): MagazaDagilimi | null {
  if (bolumler.every((b) => b.arsiv)) return null;
  const l: MagazaBolumPayi[] = bolumler.flatMap((b) => {
    const n = stok?.get(b.id) ?? 0;
    return n > 0 ? [{ id: b.id, ad: b.ad, miktar: n }] : [];
  });
  const acik = miktar - l.reduce((t, x) => t + x.miktar, 0);
  if (acik >= 0 || l.length !== 1) return { bolumler: l, acik };
  const [x] = l;
  const kalan = Math.max(0, x.miktar + acik);
  return { bolumler: [{ ...x, miktar: kalan, sayimda: x.miktar }], acik: Math.min(0, x.miktar + acik) };
}

/** Mağaza'nın ürün miktarlarının seçilen bölümdeki kısmı; `bolum` null: henüz bir bölümde sayılmayan. Sıfırdan farklı olanlar */
export function magazaBolumBakiyesi(bakiyeler: readonly (readonly [number, number])[], bolum: number | null, dagilim: (urunId: number, miktar: number) => MagazaDagilimi | null): [number, number][] {
  return bakiyeler.flatMap(([urunId, n]): [number, number][] => {
    const d = dagilim(urunId, n);
    const q = bolum === null ? Math.max(0, d?.acik ?? 0) : (d?.bolumler.find((x) => x.id === bolum)?.miktar ?? 0);
    return q ? [[urunId, q]] : [];
  });
}
