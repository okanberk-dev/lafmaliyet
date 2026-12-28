/**
 * Bölümün adını sistem verir (docs/MAGAZA-STOK.md › Bölüm adları): "1. bölüm", "2. bölüm"… Sayan listeden seçer, ad yazmaz; adı
 * yalnız yetkili, bölümler sayfasında değiştirir. Sıradaki numara yerin bütün bölümlerine bakar (arşivdekiler, adı sonradan
 * değişenler): verilmiş numara ikinci kez önerilmez. Toplanmamış eski sayımların toplanınca alacağı numaralar da atlanır.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır
 */

import { bolumAdiMetinleri } from "./bolum-adi-metin";
import { adAnahtari } from "./ic-depo";

/** Hiç bölümü olmayan yerde hazır duran bölüm */
export const HAZIR_BOLUM = 3;

/** Yerin verilmiş (`dolu`) ve eski sayımlara ayrılan (`ayrilan`) numaraları, sunucudan */
export interface BolumNumaralari {
  dolu: number[];
  ayrilan: number[];
}
export const NUMARA_YOK: BolumNumaralari = { dolu: [], ayrilan: [] };

export const numaraliBolum = (dil: string | null | undefined, n: number): string => bolumAdiMetinleri(dil).numarali(n);

/** Adın taşıdığı sistem numarası, iki dilde de; başka adda null. Bir yerde en çok 200 bölüm olur: üç haneden uzunu ("2026. bölüm") numara değildir */
export function bolumNumarasi(ad: string): number | null {
  const m = /^(?:([1-9]\d{0,2}) ?\. ?bölüm|section ([1-9]\d{0,2}))$/.exec(adAnahtari(ad));
  return m ? Number(m[1] ?? m[2]) : null;
}

/** Bölümlerin bugün taşıdığı ve adları değişmeden önce taşıdığı numaralar, küçükten büyüğe */
export function taninanNumaralar(bolumler: readonly { ad: string; eskiNumaralar?: readonly number[] | null }[]): number[] {
  const l = bolumler.flatMap((b) => [bolumNumarasi(b.ad) ?? [], b.eskiNumaralar ?? []].flat());
  return [...new Set(l)].sort((a, b) => a - b);
}

/** Verilmemiş ve ayrılmamış en küçük `kac` numara: önce ikinci bölümü seçen birincisini kaybetmez */
export function siradakiNumaralar(kac: number, dolu: readonly number[], ayrilan: readonly number[] = []): number[] {
  const kapali = new Set([...dolu, ...ayrilan]);
  const out: number[] = [];
  for (let n = 1; out.length < kac; n++) if (!kapali.has(n)) out.push(n);
  return out;
}
