/**
 * Bölümlere ayrılmış deponun tam sayımında ürün başına tek an (docs/MAGAZA-STOK.md §16 › Bölümler › Sayım). Kasa ürünün bütün
 * okutmalarını ilk okutmanın anındaki stokla karşılaştırır. Bölümler sırayla sayılır: arada bir bölüme mal gelir ya da bölümden mal
 * çıkarsa sonraki bölümün okutması o hareketi de görür, kasa aynı hareketi belgeden bir kez daha yazar.
 *
 * Böyle ürün kasaya gitmez, stoğu belgelerin yazdığı gibi kalır. Fark hareketle açıklanıyorsa sayım kaydı doğrulamıştır; yoksa ürün
 * sayımın dışındadır ve onaylayan işaretler. Kasaya düzeltilmiş rakam gönderilmez.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil. Okuyan src/server/perakende/tam-sayim.ts.
 */

/** Ürünün bir bölümdeki canlı okutmaları; bölümü yazılmamışlar tek yer (null) */
export interface TamSayimYeri {
  id: number | null;
  adet: number;
  ilk: number;
  son: number;
}

export interface TamSayimHareketi {
  an: number;
  /** Deponun toplamındaki değişim */
  toplam: number;
  /** Belgede adıyla yazılan bölümler, işaretli */
  bolumler: readonly (readonly [bolumId: number, miktar: number])[];
}

export interface TamSayimGirdisi {
  /** Kasanın ilk okutmanın anında beklediği */
  beklenen: number;
  bitti: number;
  yerler: readonly TamSayimYeri[];
  /** Bölümün gezilmeye başlandığı an: herhangi bir ürünün ilk okutması. Hiç okutma olmayan bölüm yok */
  gezildi: ReadonlyMap<number, number>;
  hareketler: readonly TamSayimHareketi[];
}

/**
 * Kasaya gitmeyecek ürünün beklenen adedi (kasanınki ve sayanın gördüğü hareket): sayılana eşitse kaydı sayım doğruladı, değilse
 * ürün sayımın dışında. Bugünkü gibi yazılacak üründe null
 */
export function tamSayimKarari(g: TamSayimGirdisi): { beklenen: number } | null {
  const okutulan = new Map(g.yerler.map((y) => [y.id, y]));
  const bolumsuz = okutulan.get(null);
  if (g.yerler.length === (bolumsuz ? 1 : 0)) return null;
  const ilk = Math.min(...g.yerler.map((y) => y.ilk));
  const sonIlk = Math.max(...g.yerler.map((y) => y.ilk));
  const bitti = Math.max(g.bitti, ...g.yerler.map((y) => y.son));
  /** Bölüme bakılan an; hiç gezilmeyene kasanın anında bakılmış sayılır */
  const bakildi = (id: number) => okutulan.get(id)?.ilk ?? g.gezildi.get(id) ?? ilk;
  const okutulmayan = [...g.gezildi].filter(([id]) => !okutulan.has(id));
  const sayilan = g.yerler.reduce((a, y) => a + y.adet, 0);

  /** Bölümlerin gördüğü ama kasanın beklediğinde olmayan hareket; kasanın beklediğinde olup bölümün görmediği eksi */
  let hareket = 0;
  /** Böyle hareket var; bölümü yazılmadığı için bilinemeyen var; bir yerin iki okutması arasına düşen var */
  let gerekli = false;
  let belirsiz = false;
  let arada = false;
  /** Okutulmayan bölüme bakıldıktan sonra gelen mal */
  const sonradan = new Map<number, number>();
  for (const h of [...g.hareketler].sort((x, y) => x.an - y.an)) {
    if (h.an > bitti) break;
    const sonra = h.an > ilk;
    for (const [id, n] of h.bolumler) {
      let gorulen = h.an <= bakildi(id) ? n : 0;
      if (!gorulen && !okutulan.has(id)) {
        // Sonradan gelenden çok çıktıysa kalanı bölümde duruyordu: okutulmadığına göre sayan ürüne gelmeden çıkmıştır
        const kalan = (sonradan.get(id) ?? 0) + n;
        gorulen = Math.min(0, kalan);
        sonradan.set(id, Math.max(0, kalan));
      }
      const fark = gorulen - (sonra ? 0 : n);
      if (fark !== 0) gerekli = true;
      hareket += fark;
    }
    const adsiz = h.toplam - h.bolumler.reduce((a, [, n]) => a + n, 0);
    if (adsiz !== 0) {
      // Bütün okutmalardan sonra bölümü yazılmadan çıkan mal, sayanın bulamadığı mal olabilir
      if (sonra && (h.an <= sonIlk || (adsiz < 0 && sayilan < g.beklenen))) belirsiz = true;
      if (!sonra && adsiz > 0 && okutulmayan.some(([, an]) => an < h.an)) belirsiz = true;
    }
    if (bolumsuz && sonra && h.an <= sonIlk) belirsiz = true;
    if (g.yerler.some((y) => h.an > y.ilk && h.an <= y.son && (y.id === null || adsiz !== 0 || h.bolumler.some(([id]) => id === y.id)))) arada = true;
  }
  // Bölümü yazılmamış okutma hangi bölümü gördüğünü söylemez: hareket hesaba katılamaz
  if (bolumsuz && gerekli) [gerekli, belirsiz, hareket] = [false, true, 0];

  const beklenen = g.beklenen + hareket;
  return gerekli || ((belirsiz || arada) && sayilan !== beklenen) ? { beklenen } : null;
}

/** Satırın farkı, okuyan ekranlar için: kasaya gitmeyen ama sayımın doğruladığı üründe 0, sayımın dışında kalanda null */
export function sayilanFark(x: { sayilan: number; beklenen: number | null; fark: number | null }): number | null {
  return x.fark ?? (x.beklenen !== null && x.beklenen === x.sayilan ? 0 : null);
}
