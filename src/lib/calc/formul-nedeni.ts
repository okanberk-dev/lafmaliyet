import type { Dil } from "../dil";

/** `evaluateExpression`'ın nedenleri (src/lib/calc/expr.ts) kişinin dilinde; tanınmayan neden olduğu gibi kalır */
const EN: readonly [RegExp, string][] = [
  [/^Geçersiz sayı: (.*)$/, "invalid number: $1"],
  [/^Beklenmeyen karakter: (.*)$/, "unexpected character: $1"],
  [/^Sıfıra bölme$/, "division by zero"],
  [/^Formül eksik$/, "the formula is incomplete"],
  [/^Bilinmeyen değişken: (.*)$/, "unknown variable: $1"],
  [/^Kapanmayan parantez$/, "unclosed bracket"],
  [/^Beklenmeyen ifade: (.*)$/, "unexpected term: $1"],
  [/^Formülün sonu anlaşılamadı$/, "couldn’t read the end of the formula"],
  [/^Geçersiz sonuç$/, "invalid result"],
];

export function formulNedeni(hata: unknown, dil: Dil): string {
  const mesaj = hata instanceof Error ? hata.message : String(hata);
  if (dil === "tr") return mesaj;
  const [desen, metin] = EN.find(([r]) => r.test(mesaj)) ?? [null, ""];
  return desen ? mesaj.replace(desen, metin) : mesaj;
}
