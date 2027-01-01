/*
 * İşin adı kişinin o anki sözünde geçiyor mu (saf; docs/ASISTAN-ISLEMLER.md § 1.3a; tests/asistan-sorma-sinifi.test.ts).
 * Yalnız `hemen` işin sormadan yapılması için: kararsız kalınca "geçmiyor" denir ve kart tek dokunuş ister. Bu yüzden ek
 * listesi dardır, ad bütün sözcükleriyle ve sırayla aranır. Karşılaştırma yalnız burada: aramalar (resolve.ts) daha geniştir.
 */

/** Bundan uzun ya da çok satırlı ileti kısa bir istek değil, yapıştırılmış metin olabilir */
export const SOZ_EN_UZUN = 300;
/** Kısa, tek satırlık söz mü */
export const kisaSoz = (soz: string): boolean => soz.trim().length <= SOZ_EN_UZUN && !/[\r\n]/.test(soz.trim());

const kucuk = (s: string) => s.normalize("NFC").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFC");
const sade = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/** Sözcükler; kesme işaretinden sonraki ek düşer (Latte'yi → latte) */
const sozcukler = (s: string): string[] => kucuk(s).replace(/(?<=[\p{L}\p{N}])['’ʼ`]\p{L}*/gu, " ").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Harf aynı ya da kişi noktasız, şapkasız yazmış (cilek → çilek). Tersi tutmaz: "şu", "Su" değildir */
const harfUyar = (soz: string, ad: string) => soz === ad || soz === sade(ad);
const basiUyar = (soz: readonly string[], ad: readonly string[]) => soz.length >= ad.length && ad.every((h, i) => harfUyar(soz[i], h));

/** Çoğul, iyelik, durum eki (sadeleştirilmiş: ı → i, ü → u) */
const EK = /^(?:l[ae]r)?(?:[iu]?m[iu]z|[iu]?n[iu]z|[iu]?m|s?[iu]|l[ae]ri)?(?:[yn]?[iu]|[iu]n|[yn][iu]n|[yn]?[ae]|n?[dt][ae]n?|y?l[ae])?$/;
/** Tek sözcüklük, üç harf ve altındaki adda yalnız karışmayan ekler: "Su" + "nu", "şunu"nun şapkasız yazımıdır */
const KISA_EK_UNLU = /^(?:l[ae]r[iu]?|y[iuae]|d[ae]n?)$/;
const KISA_EK_UNSUZ = /^(?:l[ae]r[iu]?|[iuae]|[iu]n|[dt][ae]n?)$/;
const UNLU = /[aeiou]$/;
const YUMUSAR: Readonly<Record<string, readonly string[]>> = { k: ["ğ", "g"], p: ["b"], ç: ["c"], t: ["d"] };

/** Adın son sözcüğü ek almış olabilir; yumuşama yalnız ünlüyle başlayan ekten önce (ekmek → ekmeği) */
function sonSozcukUyar(soz: string, ad: string, tek: boolean): boolean {
  const s = [...soz];
  const a = [...ad];
  if (basiUyar(s, a)) {
    const ek = sade(s.slice(a.length).join(""));
    if (!ek) return true;
    if (/\d$/.test(ad)) return false;
    return a.length > 3 || !tek ? EK.test(ek) : (UNLU.test(sade(ad)) ? KISA_EK_UNLU : KISA_EK_UNSUZ).test(ek);
  }
  const son = a.at(-1)!;
  if (a.length <= 3 || !Object.hasOwn(YUMUSAR, son) || s.length <= a.length || !basiUyar(s, a.slice(0, -1)) || !YUMUSAR[son].includes(s[a.length - 1])) return false;
  const ek = sade(s.slice(a.length).join(""));
  return /^[aiue]/.test(ek) && EK.test(ek);
}

/** `ad` bütün sözcükleriyle, sırayla ve yan yana `soz`de geçiyor mu; yalnız son sözcük ek alır */
export function adGeciyor(ad: string, soz: string): boolean {
  const metin = soz.trim();
  if (!metin || !kisaSoz(metin)) return false;
  const a = sozcukler(ad);
  const s = sozcukler(metin);
  if (!a.length) return false;
  for (let i = 0; i + a.length <= s.length; i++) {
    if (a.every((w, j) => (j === a.length - 1 ? sonSozcukUyar(s[i + j], w, a.length === 1) : basiUyar([...s[i + j]], [...w]) && s[i + j].length === w.length))) return true;
  }
  return false;
}

/**
 * Kartın adı ve aynı türden kayıtların adları (kartınki dahil) → sözde aranacaklar (types.ts Plan). Aynı ad birden çok kayıttaysa
 * söz hangisi olduğunu söylemez
 */
export function adKosulu(ad: string, hepsi: readonly string[]): { adlar: string[]; karisan: string[]; belirsiz: boolean } {
  const yalin = (x: string) => sozcukler(x).map(sade).join(" ");
  const ayni = hepsi.filter((x) => yalin(x) === yalin(ad)).length;
  return { adlar: [ad], karisan: hepsi.filter((x) => yalin(x) !== yalin(ad)), belirsiz: ayni > 1 };
}

const SIRKET_EKI = new Set(["san", "sanayi", "sanayii", "tic", "ticaret", "ltd", "limited", "sti", "sirketi", "as", "anonim", "ve", "ith", "ithalat", "ihr", "ihracat", "paz", "pazarlama"]);

/** Tedarikçinin adı, sonundaki şirket ekleri olmadan ("Metro Gıda San. ve Tic. Ltd. Şti." → "Metro Gıda"): kişi eki söylemez */
export function firmaCekirdegi(ad: string): string {
  const p = ad.trim().split(/\s+/);
  while (p.length && SIRKET_EKI.has(sade(kucuk(p.at(-1)!)).replace(/[^\p{L}\p{N}]/gu, ""))) p.pop();
  return p.length ? p.join(" ") : ad.trim();
}
