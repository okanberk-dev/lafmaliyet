/**
 * Sayarken yazılıp sunucunun numarası daha gelmemiş bölüm adları (docs/MAGAZA-STOK.md › Bölüm adları). Ad telefonda durur ve hemen
 * seçilir; okutma `bolum: "Koridor 1"`, `bolumId: null` ile gider, sunucu bölümü bulur ya da ekler. Bağlantı kesikken birden çok ad
 * birikebilir. Geçici kimlik eksidir: bölümlerinkiyle karışmaz ve sunucuya hiç gitmez. Listeden seçilen, sayıma daha katılmamış
 * kayıtlı bölüm de burada bekler (`kayitli`): kimliği bilindiği için okutması kimlikle gider, adı değişse de aynı bölümdür;
 * okutma bölümünü sayıma da katar (`sayimaKat`).
 *
 * Saf: DOM'a, sunucuya ve Next'e bağlı değil
 */

import { BOLUM_AD_EN_COK } from "./depo-bolumu";
import { adiylaBul } from "./ic-depo";
import type { SayimOlayi } from "./sayim-ucu";

export interface YeniAd {
  /** Eksi */
  id: number;
  ad: string;
  /** Kayıtlı bölümün kimliği */
  kayitli?: number;
}

const kimlikMi = (x: unknown): x is number => Number.isInteger(x) && (x as number) > 0;

/** Telefonda saklanan liste; bozuk kayıt boş sayılır */
export function yeniAdlariOku(ham: string | null): YeniAd[] {
  try {
    const l: unknown = JSON.parse(ham ?? "[]");
    if (!Array.isArray(l)) return [];
    return l.filter((x): x is YeniAd => Number.isInteger(x?.id) && x.id < 0 && typeof x.ad === "string" && !!x.ad.trim() && x.ad.length <= BOLUM_AD_EN_COK).map((x) => ({ id: x.id, ad: x.ad, ...(kimlikMi(x.kayitli) ? { kayitli: x.kayitli } : {}) }));
  } catch {
    return [];
  }
}

/** Bölüm (kayıtlıysa kimliğiyle, değilse adıyla) listede varsa onun geçici kimliği, yoksa yenisi */
export function yeniAdKat(l: readonly YeniAd[], ad: string, kayitli?: number): { liste: readonly YeniAd[]; id: number } {
  const var_ = kayitli === undefined ? adiylaBul(l, ad) : l.find((x) => x.kayitli === kayitli);
  if (var_) return { liste: l, id: var_.id };
  const id = Math.min(0, ...l.map((x) => x.id)) - 1;
  return { liste: [...l, { id, ad, ...(kayitli === undefined ? {} : { kayitli }) }], id };
}

/**
 * Sunucunun artık bildiği adlar listeden çıkar: geçici kimlik → bölüm. `yanitlar`: sunucunun ada verdiği bölüm (numaralı bölümün
 * adı bu arada değiştiyse adından bulunmaz). Ada göre tutulur: geçici kimlik yeniden kullanılır, geç gelen yanıt sonraki adı
 * öncekinin bölümüne çevirirdi
 */
export function yeniAdlariCoz(l: readonly YeniAd[], kayitli: readonly { id: number; ad: string }[], yanitlar: ReadonlyMap<string, number> = new Map()): { kalan: readonly YeniAd[]; numaralar: Map<number, number> } {
  const numaralar = new Map<number, number>();
  for (const x of l) {
    const b = x.kayitli === undefined ? (adiylaBul(kayitli, x.ad) ?? kayitli.find((k) => k.id === yanitlar.get(x.ad))) : kayitli.find((k) => k.id === x.kayitli);
    if (b) numaralar.set(x.id, b.id);
  }
  return { kalan: numaralar.size ? l.filter((x) => !numaralar.has(x.id)) : l, numaralar };
}

/** Okutma satırının bölüm alanları */
export interface SatirBolumu {
  bolum: string | null;
  bolumId?: number | null;
  /** Bu cihazda yeni adla okutuldu */
  yeniAd?: true;
}

/** Olay yeni adla mı yazıldı: numarası yok, adı var */
export const yeniAdliMi = (o: Pick<SayimOlayi, "bolum" | "bolumId">): boolean => o.bolumId === null && !!o.bolum;

/**
 * Satırdan türeyen olayın (adet artırma, geri alma) bölümü. Yeni ad ya numarasıyla ya da yine adıyla gider. Sunucudan "bölümsüz"
 * dönmüş satırın yazısı eski bir raf notudur: numarasız gönderilseydi sunucu onu bölüm adı sanırdı
 */
export function olayBolumuOf(x: SatirBolumu, bolum: { id: number; ad: string } | null, varsayilan: number | null): Pick<SayimOlayi, "bolum" | "bolumId"> {
  if (x.yeniAd) return bolum && bolum.id > 0 ? { bolum: bolum.ad, bolumId: bolum.id } : { bolum: x.bolum, bolumId: null };
  if (x.bolumId === undefined) return { bolum: x.bolum };
  if (x.bolumId !== null || !x.bolum) return { bolum: x.bolum, bolumId: x.bolumId };
  return varsayilan === null ? { bolum: x.bolum } : { bolum: null, bolumId: null };
}
