/**
 * Sayım açma formunun bölümleri (docs/MAGAZA-STOK.md › Bölüm sayımı): yerin kayıtlı adları, son sayım günleriyle; adet yok (kör
 * sayım). Son kullanılanlar üstte, sonra hiç sayılmayanlar, sonra en uzun süredir sayılmayan.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır
 */

import type { AdliBolum } from "./bolum-adi";
import { sonBolumlerUste } from "./depo-bolumu";

/** Kayıtların anahtarı ve adresteki `?depo=`: deponun kimliği ya da "magaza" */
export const MAGAZA_ANAHTARI = "magaza";
export const yerAnahtari = (yer: number | null): string => (yer === null ? MAGAZA_ANAHTARI : String(yer));

export interface SayilacakBolum extends AdliBolum {
  /** Son sayımının anı (epoch ms) ve şubenin dilinde günü; hiç sayılmadıysa null */
  an: number | null;
  gun: string | null;
}

/** Yerin en son uygulanan ya da onaylanan tam sayımı */
export interface SonTamSayim {
  id: number;
  gun: string;
}

/** Yeni tam sayımın yerine geçeceği sayım bu süre içindeyse söylenir */
export const TAM_SAYIM_NOTU_MS = 14 * 24 * 60 * 60 * 1000;

/** Düğmelerin sırası; arşivdekiler listede yoktur (yalnız adı yazılınca geri önerilir) */
export function sayilacakSira<T extends SayilacakBolum>(bolumler: readonly T[], sonlar: readonly number[]): T[] {
  const etkin = bolumler.filter((b) => !b.arsiv);
  const { sonlar: ust, oteki } = sonBolumlerUste(etkin, sonlar);
  return [...ust, ...oteki.map((b, i) => ({ b, i })).sort((x, y) => (x.b.an ?? -1) - (y.b.an ?? -1) || x.i - y.i).map((x) => x.b)];
}
