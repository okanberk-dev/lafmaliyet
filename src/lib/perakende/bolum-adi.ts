/**
 * Yazılan bölüm adının kararı (docs/MAGAZA-STOK.md › Bölüm adları): sayım açılırken, sayarken ve bölümler sayfasında aynı kural.
 * Aynı ad aynı bölümdür; arşivdeki ad geri önerilir, çok benzeyen ad sorulur, okutulan barkod ad sayılmaz. Sunucu kuralı kilit
 * altında yineler (src/server/perakende/depo-bolumu.ts › bolumBulYaDaEkle).
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır. Metinler ./bolum-adi-metin.ts'te.
 */

import { ayrilmisBolumAdiMi, BOLUM_AD_EN_COK } from "./depo-bolumu";
import { adiylaBul, depoAdlariAyni } from "./ic-depo";
import { denetimKarakteriVar, metinYaz } from "./katalog";
import { rafAnahtari } from "./raf-yeri";

export interface AdliBolum {
  id: number;
  ad: string;
  arsiv?: boolean;
}

export type BolumAdiKarari<T extends AdliBolum = AdliBolum> =
  | { durum: "hata"; neden: "bos" | "uzun" | "ayrilmis" | "karakter" | "barkod" }
  /** Ad zaten var: o bölüm seçilir */
  | { durum: "var"; bolum: T }
  /** Aynı ad arşivde: geri alıp seçmek sorulur */
  | { durum: "arsiv"; bolum: T }
  /** R1 ile R-1: aynı yer mi, sorulur */
  | { durum: "benzer"; bolum: T; ad: string }
  | { durum: "yeni"; ad: string };

/** Yalnız rakamdan (aradaki boşluk ve tire sayılmaz) oluşan bu kadar haneli yazı barkod sayılır; "12" ve "2 - 3" bölüm adı olabilir */
const BARKOD_EN_AZ = 6;
export function barkodaBenziyor(ad: string): boolean {
  const rakamlar = metinYaz(ad).replace(/[\s\p{Pd}]/gu, "");
  return rakamlar.length >= BARKOD_EN_AZ && /^\d+$/.test(rakamlar);
}

/** Adın içinde kendi başına kod sayılan rakam dizisi: EAN-8 ve uzunu */
const KOD_HANESI = /\d{8,}/g;

/**
 * Yazılanın okutulan kod dışında kalanı: "Koridor 8690000000017" → "Koridor", yalnız kodsa boş. Kısa ya da harfli kod ancak `taniyor`
 * (katalog) biliyorsa koddur, 6 karakterden kısası adın parçasıdır ("Raf 12"). Kod yoksa yazı değişmez
 */
export function kodsuzAd(yazilan: string, taniyor: (kod: string) => boolean = () => false): string {
  const ad = metinYaz(yazilan);
  if (barkodaBenziyor(ad) || taniyor(ad)) return "";
  const kalan = ad
    .split(" ")
    .filter((x) => !(x.length >= BARKOD_EN_AZ && /\d/.test(x) && taniyor(x)))
    .join(" ");
  return metinYaz(kalan.replace(KOD_HANESI, " "));
}

/**
 * Karar tablosu, ilk uyan geçer. `taniyor`: katalogda bu barkod var mı (el terminali ad alanına okuttuysa); `ayri`: benzer ad
 * soruldu, kişi ayrı bölüm istedi
 */
export function bolumAdiKarari<T extends AdliBolum>(yazilan: string, bolumler: readonly T[], o: { taniyor?: (kod: string) => boolean; ayri?: boolean } = {}): BolumAdiKarari<T> {
  const ad = metinYaz(yazilan);
  if (!ad) return { durum: "hata", neden: "bos" };
  if (ad.length > BOLUM_AD_EN_COK) return { durum: "hata", neden: "uzun" };
  if (denetimKarakteriVar(ad)) return { durum: "hata", neden: "karakter" };
  if (ayrilmisBolumAdiMi(ad)) return { durum: "hata", neden: "ayrilmis" };
  // Kayıtlı ad barkoda benzese de o bölümdür
  const ayni = bolumler.filter((x) => depoAdlariAyni(x.ad, ad));
  const etkin = adiylaBul(ayni.filter((x) => !x.arsiv), ad);
  if (etkin) return { durum: "var", bolum: etkin };
  if (kodsuzAd(ad, o.taniyor) !== ad) return { durum: "hata", neden: "barkod" };
  if (ayni.length) return { durum: "arsiv", bolum: adiylaBul(ayni, ad)! };
  if (!o.ayri) {
    const anahtar = rafAnahtari(ad);
    const benzer = bolumler.filter((x) => rafAnahtari(x.ad) === anahtar).sort((a, b) => Number(!!a.arsiv) - Number(!!b.arsiv));
    if (benzer.length) return { durum: "benzer", bolum: benzer[0], ad };
  }
  return { durum: "yeni", ad };
}

/** Ad alanının altında önerilen eski raf notları: bölüm olabilecek, bölümlerde olmayan ilk altısı */
export const RAF_ONERISI_EN_COK = 6;
export function rafNotuOnerileriSec(notlar: readonly string[], bolumler: readonly AdliBolum[]): string[] {
  const out: string[] = [];
  for (const x of notlar) {
    const k = bolumAdiKarari(x, [...bolumler, ...out.map((ad, i) => ({ id: -1 - i, ad }))]);
    if (k.durum === "yeni") out.push(k.ad);
    if (out.length >= RAF_ONERISI_EN_COK) break;
  }
  return out;
}
