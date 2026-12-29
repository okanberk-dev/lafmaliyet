/**
 * Belgenin ürünü kasada yokken hangi ürünler olduğu (docs/MAGAZA-STOK.md › Ürünü kasaya inmemiş belge). Kasa yalnız sayıyı
 * bildirir (`durum` `urun_yok`, docs/MAGAZA-STOK-SOZLESME.md); adlar kasanın son stok bildiriminden bulunur: kasa stoğu tutulan
 * her ürünü sıfırıyla bildirir, bildirimde olmayan ürün o an kasada yoktu. Bildirim gün sonunda ve belge uygulanınca gelir,
 * eski olabilir: sayıyla tutmayan adlar kesin diye yazılmaz (`kesin`).
 *
 * Saf: DOM'a, veritabanına ve Next'e bağlı değil. Okuyan: src/server/perakende/kasada-yok.ts; metinler: ./kasada-yok-metin.ts
 */

/** Ürünü kasa bu hâliyle hiç almaz (./kasa-menu.ts; satışta olmayan yeni ürünü kasa açmaz): menüyü yenilemek yetmez */
export type KasayaGitmemeNedeni = "arsivde" | "satis_disi" | "fiyat_sifir" | "vergi_kodu" | "kdv_yok";

/** Belgenin adedi sıfırdan büyük bir ürünü */
export interface KasadaYokAdayi {
  urunId: number;
  ad: string;
  guncellendi: Date;
  neden: KasayaGitmemeNedeni | null;
}

/** Kasanın bildirdikleri: son stok bildirimi (hiç gelmediyse null) ve ürün listesini son aldığı an (hiç almadıysa null) */
export interface KasaninBildikleri {
  ozet: { an: Date; urunler: ReadonlySet<number> } | null;
  menuAt: Date | null;
}

export interface KasadaYokUrunu {
  urunId: number;
  ad: string;
  neden?: KasayaGitmemeNedeni;
}

export interface KasadaYok {
  /** Kasada olmayan ürün sayısı: bekleyen belgede kasanın bildirdiği (eski kasa bildirmeyebilir), Tamamla'da bulunan */
  sayi: number | null;
  /**
   * Adların hepsi gerçekten kasada yok. Değilse son bildirimde görünmeyenlerdir (bir kısmı sonradan inmiş olabilir); hiç bildirim
   * yoksa (`an` null) kasaya gönderilmeyenlerdir (önce inmiş, sonra satıştan kalkmış olabilir)
   */
  kesin: boolean;
  /** Adların dayandığı stok bildiriminin anı */
  an: string | null;
  /** Bilinen adlar: önce panelde düzeltilecekler, sonra ada göre; kasanın sayısından az olabilir */
  urunler: KasadaYokUrunu[];
}

/** Kasa ürün listesini, ürün son kez kaydedildikten sonra aldı ve ürün o listede vardı */
const menuyleIndi = (u: KasadaYokAdayi, menuAt: Date | null): boolean => !u.neden && menuAt !== null && u.guncellendi <= menuAt;

const satirlar = (l: readonly KasadaYokAdayi[]): KasadaYokUrunu[] =>
  [...l].sort((a, b) => Number(!a.neden) - Number(!b.neden) || a.ad.localeCompare(b.ad, "tr") || a.urunId - b.urunId).map((u) => ({ urunId: u.urunId, ad: u.ad, ...(u.neden ? { neden: u.neden } : {}) }));

/** Bildirimde olmayanlar; bildirim hiç gelmediyse yalnız kasaya hiç gönderilmeyenler bilinir */
const gorunmeyen = (urunler: readonly KasadaYokAdayi[], ozet: KasaninBildikleri["ozet"]) => urunler.filter((u) => (ozet ? !ozet.urunler.has(u.urunId) : u.neden !== null));

/** Kasanın `urun_yok` ile bekleyen belgesi. Görünmeyen ürün kasanın sayısından çoksa menüyle inmiş olanlar elenir */
export function bekleyenKasadaYok(urunler: readonly KasadaYokAdayi[], k: KasaninBildikleri & { sayi: number | null }): KasadaYok {
  let l = gorunmeyen(urunler, k.ozet);
  if (k.sayi !== null && l.length > k.sayi) {
    const inmeyen = l.filter((u) => !menuyleIndi(u, k.menuAt));
    if (inmeyen.length >= k.sayi) l = inmeyen;
  }
  return { sayi: k.sayi, kesin: k.ozet !== null && k.sayi !== null && l.length > 0 && l.length <= k.sayi, an: k.ozet?.an.toISOString() ?? null, urunler: satirlar(l) };
}

/** Kasaya kendiliğinden gelecek ürün var mı (yalnız panelde düzeltilecekler kaldıysa yok); bilinmiyorsa var sayılır */
export const kendiligindenGelecek = (v: KasadaYok): boolean => v.an === null || !v.urunler.length || v.urunler.some((u) => !u.neden) || (v.sayi ?? 0) > v.urunler.length;

/** Tamamlanmak üzere olan belge: kasada görünmeyen ürün yoksa ya da kasa hiç stok bildirmediyse null */
export function tamamlarkenKasadaYok(urunler: readonly KasadaYokAdayi[], k: KasaninBildikleri): KasadaYok | null {
  const l = k.ozet ? gorunmeyen(urunler, k.ozet).filter((u) => !menuyleIndi(u, k.menuAt)) : [];
  return l.length ? { sayi: l.length, kesin: false, an: k.ozet!.an.toISOString(), urunler: satirlar(l) } : null;
}
