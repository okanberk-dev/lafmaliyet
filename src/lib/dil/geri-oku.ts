/**
 * Saklanan metnin değişkenleri (docs/DIL.md › Saklanan metin): kataloğun Türkçe işlevinin kurduğu cümle veritabanında durur,
 * okuyanın dilinde gösterilirken değişkenleri aynı işlevin kalıbından geri okunur. Kalıp elle yazılmaz: cümle değişirse
 * kalıbı da değişir
 */

const AC = "\ue000";
const KAPA = "\ue001";
const kacis = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Metni kuran değişkenler, işlevin sırasıyla; metin o kalıpta değilse null */
export function geriOku<A extends (string | number)[]>(kur: (...a: A) => string, metin: string): { [K in keyof A]: string } | null {
  const isaretler = Array.from({ length: kur.length }, (_, i) => `${AC}${i}${KAPA}`);
  const sira: number[] = [];
  const kalip = kur(...(isaretler as unknown as A))
    .split(new RegExp(`${AC}(\\d+)${KAPA}`))
    .map((parca, i) => (i % 2 ? (sira.push(Number(parca)), "([\\s\\S]*?)") : kacis(parca)))
    .join("");
  const m = new RegExp(`^${kalip}$`).exec(metin);
  if (!m) return null;
  const out = isaretler.map(() => "");
  sira.forEach((n, i) => (out[n] = m[i + 1]));
  return out as { [K in keyof A]: string };
}

/** Türkçe cümle öbür dilin aynı cümlesiyle; `tr` kalıbında değilse null */
export function kalipCevir<A extends (string | number)[]>(tr: (...a: A) => string, en: (...a: A) => string, metin: string): string | null {
  const a = geriOku(tr, metin);
  return a && en(...(a as unknown as A));
}

/**
 * Panelin cümlesi metnin neresindeyse öbür dildekiyle; önüne ve ardına yazılan olduğu gibi kalır (düzeltme kutusunda kişi
 * panelin sözüne ekleyebilir). `kalip` değişkenin düzenli ifadesi, `cevir` onun öbür dildeki yazımı; tanımıyorsa null: cümle
 * yazıldığı gibi durur
 */
export function gomuluCevir(kaynak: (a: string) => string, hedef: (a: string) => string, kalip: string, cevir: (a: string) => string | null, metin: string): string {
  const cumle = kacis(kaynak(AC)).replace(AC, () => `(${kalip})`);
  return metin.replace(new RegExp(cumle, "g"), (soz: string, a: string) => {
    const b = cevir(a);
    return b === null ? soz : hedef(b);
  });
}

/** Türkçe yazılmış tutar İngilizce ayraçlarla: "1.250,50 ₺" → "1,250.50 ₺" */
export const ayracEN = (tutar: string): string => tutar.replace(/[.,]/g, (c) => (c === "." ? "," : "."));

/** Türkçe yazılmış yüzde İngilizcede: "%40,3" → "40.3%", "−%2,5" → "−2.5%" */
export const yuzdeEN = (yuzde: string): string => ayracEN(yuzde).replace(/%([\d.,]+)/g, "$1%");
