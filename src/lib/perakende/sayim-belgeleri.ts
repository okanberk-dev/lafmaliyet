/**
 * Üründen sonra tamamlanan belge (docs/MAGAZA-STOK.md › Sayımdan sonra tamamlanan belge): kasa, ürünün ilk okutma anındaki stoğu
 * bekler ve sayımın farkını o ana yazar; sonraki mal belgesi sayılan adedin üstüne işler. Belge geç tamamlandıysa mal sayılırken
 * çoktan çıkmış ya da gelmiş olabilir: bunu yalnız onaylayan bilir. "Bu mal sayılan adetlerin içinde mi?" sorusunun yanıtı satırın
 * beklenen adedini değiştirir.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil. Okuyan ve yazan src/server/perakende/sayim-belgeleri.ts.
 */

/**
 * Satırın yanıtlanmış belgesi: işaretli adet (gelen artı, çıkan eksi) ve malın sayılan adetlerin içinde olup olmadığı. `kendi`:
 * onaylayana sorulmadı, bölüm sayımı kendisi yazdı (./bolum-belgeleri.ts)
 */
export type BelgeYaniti = readonly [belge: number, adet: number, icinde: 0 | 1, kendi?: 1];

/** Düz sayımın satırındaki `bolum_hesabi`: kasanın bildirdiği beklenen ve belgelerin yanıtları. Satırın `beklenen` ve `fark`ı yanıtlıdır */
export interface BelgeHesabi {
  beklenen: number;
  belgeler: BelgeYaniti[];
  /** Kasanın sonradan düzelttiği beklenen (stok-devir.ts) */
  duzeltilen?: number;
}

/** `bolum_hesabi` belge yanıtlarını mı taşıyor (düz sayım), yoksa bölüm sayımının hesabı mı */
export const belgeHesabiMi = (h: object | null | undefined): h is BelgeHesabi => !!h && "belgeler" in h;

/** Mal sayımdan önce yer değiştirmiş: çıkan sayılanlarda yok ya da gelen sayılanlarda var. Öbürünü kasa kendiliğinden doğru işler */
export const sayimdanOnce = ([, adet, icinde]: BelgeYaniti): boolean => adet > 0 === (icinde === 1);

/** Kasanın bugünkü davranışını değiştirmeyen yanıt */
export const kasaninYaniti = (giris: boolean): boolean => !giris;

/**
 * Yanıtlı satır: sayımdan önce sayılan belgeler beklenen adede katılır. Kasaya giden adet (`sayılan − önceki belgeler`) sıfırın altına
 * düşerse kasa belgeyi okuyamaz: fark boş kalır, ürün sayımın dışındadır ve stoğu değişmez (onay-noktalari.ts `karisik`)
 */
export function yanitliRakam(kasaBekledi: number, sayilan: number, yanitlar: readonly BelgeYaniti[]): { beklenen: number; fark: number | null } {
  const once = yanitlar.filter(sayimdanOnce).reduce((n, x) => n + x[1], 0);
  const beklenen = kasaBekledi + once;
  return { beklenen, fark: sayilan - once < 0 ? null : sayilan - beklenen };
}

/** Sayımın bir ürününün ilk okutmasından sonra tamamlanmış belge satırı */
export interface SonrakiSatir {
  urunId: number;
  ad: string;
  sayilan: number;
  /** Satırda yazılı yanıtlar */
  yanitlar: readonly BelgeYaniti[];
  belge: number;
  tur: "mal_kabul" | "cikis" | "transfer";
  /** Belgenin tamamlandığı an (ms) */
  an: number;
  /** İşaretli: bu yere giren artı, bu yerden çıkan eksi */
  adet: number;
  /** Kasa belgeyi henüz uygulamadı */
  bekliyor?: boolean;
  /** Ürünün ilk okutmasından sonra tamamlanan, sorulmayan belgelerinin toplamı (işaretli): kasada sayılanın üstüne işler */
  sorulmayan?: number;
  /** Bölüm sayımında: yanıta göre yerin tamamında kalacak adet, bölümlerin hesabıyla (./bolum-belgeleri.ts); null: ürün baştan sayılmalı */
  bolumde?: { evet: number | null; hayir: number | null };
}

/** Onay ekranının sorusu: belge başına bir */
export interface SonrakiBelge {
  id: number;
  tur: SonrakiSatir["tur"];
  /** Mal bu yere geldi; değilse bu yerden çıktı */
  giris: boolean;
  an: string;
  urun: number;
  adet: number;
  /** Mal sayılan adetlerin içinde mi; yanıtlanmadıysa null */
  icinde: boolean | null;
  /** Kasa belgeyi henüz uygulamadı */
  bekliyor?: true;
  /** En çok `SONRAKI_ORNEK_EN_COK`, adedi çok olandan aza */
  ornekler: SonrakiOrnek[];
  /** Yanıta göre sayımın dışında kalacak (bölüm sayımında baştan sayılacak) ürün sayısı, örneklere girmeyenler dahil; öbür belgesi yanıtsız ürün girmez */
  disarida?: { evet: number; hayir: number };
  /** Bölüm sayımının sorusu: rakamlar yerin toplamıdır, sayılmayan bölümler dahil */
  bolumde?: true;
  /** Gelen ürünün çıkan malı da soruluyor: mal gelmiş, sayılmadan yine çıkmış olabilir. O da sayımdan önce gelmiştir ("Evet") */
  gelipGecen?: true;
}
export interface SonrakiOrnek {
  ad: string;
  sayilan: number;
  adet: number;
  /** Yanıta göre bu yerde kalacak adet, ürünün yanıtlanmış öbür belgeleriyle; null: ürün sayımın dışında kalır (`yanitliRakam`), bölüm sayımında baştan sayılır */
  icindeyse: number | null;
  disindaysa: number | null;
  /** Ürünün yanıtlanmamış başka belgesi var: rakam onun yanıtıyla değişebilir */
  degisebilir?: true;
  /** Ürünün sorulmayan belgelerinin toplamı (işaretli), iki rakamın da içinde */
  sorulmayan?: number;
}
export const SONRAKI_ORNEK_EN_COK = 5;

const yanitOf = (x: SonrakiSatir): 0 | 1 | null => x.yanitlar.find(([id, adet]) => id === x.belge && adet === x.adet)?.[2] ?? null;

/** Yanıtlardan sonra bu yerde kalacak adet: kasa sayılanı yazar, sayımdan sonra yer değiştiren mal üstüne işler. Kasaya eksi adet gidecekse null */
function kalacakAdet(sayilan: number, yanitlar: readonly BelgeYaniti[]): number | null {
  const sonra = yanitlar.filter((x) => !sayimdanOnce(x)).reduce((n, x) => n + x[1], 0);
  return yanitliRakam(0, sayilan, yanitlar).fark === null ? null : sayilan + sonra;
}

/** Belge başına soru, tamamlanma sırasıyla. Satırlarının hepsi aynı yanıtı taşımıyorsa (yeni ürün, değişen adet) yanıtlanmamıştır */
export function sonrakiBelgeler(satirlar: readonly SonrakiSatir[]): SonrakiBelge[] {
  const m = new Map<number, SonrakiSatir[]>();
  const urunler = new Map<number, SonrakiSatir[]>();
  for (const x of satirlar) {
    m.set(x.belge, [...(m.get(x.belge) ?? []), x]);
    urunler.set(x.urunId, [...(urunler.get(x.urunId) ?? []), x]);
  }
  return [...m.values()]
    .sort((a, b) => a[0].an - b[0].an || a[0].belge - b[0].belge)
    .map((l) => {
      const giris = l[0].adet > 0;
      const yanitlar = new Set(l.map(yanitOf));
      const [y] = yanitlar;
      const ornek = (x: SonrakiSatir): SonrakiOrnek => {
        const digerleri = urunler.get(x.urunId)!.filter((y) => y.belge !== x.belge);
        const yanitli = digerleri.flatMap((y): BelgeYaniti[] => {
          const icinde = yanitOf(y);
          return icinde === null ? [] : [[y.belge, y.adet, icinde]];
        });
        const kalacak = (icinde: 0 | 1) => {
          if (x.bolumde) return icinde ? x.bolumde.evet : x.bolumde.hayir;
          const n = kalacakAdet(x.sayilan, [...yanitli, [x.belge, x.adet, icinde]]);
          return n === null ? null : n + (x.sorulmayan ?? 0);
        };
        return {
          ad: x.ad,
          sayilan: x.sayilan,
          adet: Math.abs(x.adet),
          icindeyse: kalacak(1),
          disindaysa: kalacak(0),
          ...(yanitli.length < digerleri.length ? { degisebilir: true as const } : {}),
          ...(x.sorulmayan ? { sorulmayan: x.sorulmayan } : {}),
        };
      };
      const ornekler = [...l].sort((a, b) => Math.abs(b.adet) - Math.abs(a.adet) || a.urunId - b.urunId).map(ornek);
      // Öbür belgesi yanıtsız ürünün sonucu daha belli değildir
      const evet = ornekler.filter((x) => x.icindeyse === null && !x.degisebilir).length;
      const hayir = ornekler.filter((x) => x.disindaysa === null && !x.degisebilir).length;
      return {
        id: l[0].belge,
        tur: l[0].tur,
        giris,
        an: new Date(l[0].an).toISOString(),
        urun: l.length,
        adet: l.reduce((n, x) => n + Math.abs(x.adet), 0),
        icinde: yanitlar.size === 1 && y !== null ? y === 1 : null,
        ...(l.some((x) => x.bekliyor) ? { bekliyor: true as const } : {}),
        ornekler: ornekler.slice(0, SONRAKI_ORNEK_EN_COK),
        ...(evet || hayir ? { disarida: { evet, hayir } } : {}),
        ...(l[0].bolumde ? { bolumde: true as const } : {}),
        ...(giris && l.some((x) => urunler.get(x.urunId)!.some((y) => y.adet < 0)) ? { gelipGecen: true as const } : {}),
      };
    });
}

/** Onay için yanıtı beklenen belge var mı */
export const yanitBekleyen = (l: readonly SonrakiBelge[] | null | undefined): boolean => !!l?.some((x) => x.icinde === null);

/**
 * Yanıtı kasaya giden adedi değiştiren, kasanın henüz uygulamadığı belge: belge geri çekilir ya da kasa satırını yazmazsa sayılan
 * adet kasada tutmaz. Sayım, kasa belgeyi uygulayınca onaylanır; kasanın bugünkü davranışını seçen yanıt beklemez
 */
export const kasayiBekleyen = (l: readonly SonrakiBelge[] | null | undefined): SonrakiBelge | undefined => l?.find((x) => x.bekliyor && x.icinde !== null && x.icinde !== kasaninYaniti(x.giris));

/**
 * Sayılmayan ürünün bitişte bu yerde en az kaç adet olduğu: bitişten sonra belgeyle çıkan mal o an oradaydı. "Sıfırla" o kadarını
 * bırakır, belge düşer; yoksa aynı mal iki kez düşerdi. `mallar`: bitişten sonraki belgelerin işaretli adetleri, an sırasıyla
 */
export function bitisteKalan(mallar: readonly number[]): number {
  let toplam = 0;
  let enAz = 0;
  for (const n of mallar) enAz = Math.min(enAz, (toplam += n));
  return 0 - enAz;
}

/** Satırın geçerli yanıtları: belgesi geri çekilmiş, kasada uygulanmamış ya da adedi değişmiş yanıt düşer; `yeni` verilen belgenin yanıtı */
export function gecerliYanitlar(yazili: readonly BelgeYaniti[], bugunku: readonly Pick<SonrakiSatir, "belge" | "adet">[], yeni?: { belge: number; icinde: boolean }): BelgeYaniti[] {
  return bugunku.flatMap((x): BelgeYaniti[] => {
    if (yeni?.belge === x.belge) return [[x.belge, x.adet, yeni.icinde ? 1 : 0]];
    const y = yazili.find(([id, adet]) => id === x.belge && adet === x.adet);
    return y ? [y] : [];
  });
}
