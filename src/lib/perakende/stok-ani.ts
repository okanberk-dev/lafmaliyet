/**
 * Stok özetindeki bakiyenin anı (docs/MAGAZA-STOK.md › Eski bakiye yenisini ezmez): kasanın "uygulandı" bildirimi geç gelirse
 * taşıdığı bakiye, aynı ürünün daha yeni bir andan saklanan bakiyesinin yerine geçmez.
 *
 * - Kıyaslanan an, bakiyenin kasada okunduğu andır; kasa yazar (bildirimin `an`'ı) ve panelin saatine kendisi çevirir. Özetin
 *   anı da aynı saatin aynı çevrimidir: iki an birbiriyle kıyaslanır, panelin saatiyle değil. Panelle kasanın saati farklı
 *   olsa da sıra bozulmaz.
 * - Saklanan an: o ürünü (depoda o depo ve ürünü) son yazan bildirimin anı; yoksa özetin anı. Özet tam liste olduğundan özette
 *   olmayan ürün de özetin anını taşır. Özetin anı panelin saatinden ileri geldiyse yerine geldiği an geçer (`varis`).
 * - Yeni özet gelince bildirimlerin anları düşer (`ozet`: ait oldukları özetin anahtarı); yalnız özetten sonraki bir andan
 *   bildirilmiş bakiye anıyla birlikte kalır (`ozettenYeniler`): yolda beklemiş özet onu bilmez.
 * - Yalnız ESKİ bakiye yok sayılır. Eşit an, okunamayan an, panelin saatinden 10 dakikadan çok ileri an (bozuk saat) ve
 *   saklanan anın bilinmemesi bakiyeyi eskisi gibi yazdırır.
 *
 * Saf: veritabanına bağlı değil.
 */

import { AN_ILERI_PAYI_MS } from "./stok-kasa";

export interface OzetAnlari {
  /** Anların ait olduğu özetin tekrar anahtarı */
  ozet: string;
  /** Ürün kimliği → an (Unix ms) */
  urun: Record<string, number>;
  /** "<depo>:<ürün>" → an (Unix ms) */
  depo: Record<string, number>;
  /** Özetin panele geldiği an (Unix ms); yalnız özetin anı panelin saatinden ileriyken saklanır */
  varis?: number;
}

const nesne = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const anlar = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries(nesne(v)).filter((x): x is [string, number] => typeof x[1] === "number" && Number.isFinite(x[1])));

/** Saklanan kayıttan bu özetin anları; kayıt yoksa, bozuksa ya da başka özetinse boş */
export function ozetAnlariOku(kayit: unknown, ozet: string): OzetAnlari {
  const k = nesne(kayit);
  return k.ozet === ozet ? { ozet, urun: anlar(k.urun), depo: anlar(k.depo), ...(typeof k.varis === "number" ? { varis: k.varis } : {}) } : { ozet, urun: {}, depo: {} };
}

/** Özetin kıyaslanan anı: kendi anı, ileri geldiyse geldiği an (o andan sonraki bildirim ondan yenidir) */
export function ozetinAni(an: Date, anlar: Pick<OzetAnlari, "varis">): number {
  return Math.min(an.getTime(), anlar.varis ?? Infinity);
}

/** Saklanan anlardan gelen özetin anından yeni olanlar: bakiyeleri özetinkiyle değişmez */
export function ozettenYeniler(saklanan: Record<string, number>, ozetAni: Date, simdi: number): Record<string, number> {
  return Object.fromEntries(Object.entries(saklanan).filter(([, an]) => bakiyeEski(ozetAni.getTime(), an, simdi)));
}

/** Bildirimin anı kıyasa girer mi; girmiyorsa null (bakiye eskisi gibi yazılır, anı saklanmaz) */
export function kiyasAni(an: Date | null | undefined, simdi: number): number | null {
  const ms = an instanceof Date ? an.getTime() : NaN;
  return Number.isFinite(ms) && ms <= simdi + AN_ILERI_PAYI_MS ? ms : null;
}

/** Gelen bakiye saklanandan eski mi. Saklanan an panelin saatinden ilerideyse güvenilmez, kıyaslanmaz */
export function bakiyeEski(gelen: number | null, saklanan: number | null | undefined, simdi: number): boolean {
  return gelen !== null && saklanan != null && saklanan <= simdi && gelen < saklanan;
}
