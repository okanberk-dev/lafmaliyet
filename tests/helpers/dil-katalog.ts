/** Katalog testlerinin ortak parçaları (tests/dil-katalog.test.ts, scripts/turkce-ascii.ts) */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";

import { katalogMu, type Katalog } from "../../src/lib/dil/katalog";

export const KOK = join(__dirname, "..", "..");

export function tsDosyalari(dir: string, out: string[] = []): string[] {
  for (const ad of readdirSync(join(KOK, dir))) {
    const yol = `${dir}/${ad}`;
    if (statSync(join(KOK, yol)).isDirectory()) tsDosyalari(yol, out);
    else if (/\.tsx?$/.test(ad)) out.push(yol);
  }
  return out;
}

/** Katalog kuran dosyalar: src/lib/dil/katalog.ts'in `katalog(`unu çağıran her dosya (adı `metin.ts` ile bitmese de) */
export const katalogDosyalari = (): string[] =>
  tsDosyalari("src").filter((f) => {
    const kaynak = readFileSync(join(KOK, f), "utf8");
    return /from "[^"]*dil\/katalog"/.test(kaynak) && /\bkatalog(<[^(]*>)?\(/.test(kaynak);
  });

/** Bütün kataloglar, dışa açıldıkları adla */
export async function kataloglar(): Promise<{ dosya: string; ad: string; katalog: Katalog<unknown> }[]> {
  const require = createRequire(import.meta.url);
  try {
    const p = require.resolve("server-only");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  } catch {}
  const out: { dosya: string; ad: string; katalog: Katalog<unknown> }[] = [];
  for (const dosya of katalogDosyalari()) {
    const mod = (await import(join(KOK, dosya))) as Record<string, unknown>;
    for (const [ad, v] of Object.entries(mod)) if (katalogMu(v)) out.push({ dosya: relative(KOK, join(KOK, dosya)), ad, katalog: v });
  }
  return out;
}

/**
 * Metin işlevine verilen örnek değerler: sayı (çoğul), 1 (tekil), metin. İşlevin tipi çalışma anında bilinmez; hepsi
 * denenir, düşen örnek atlanır
 */
export function ornekler(n: number): unknown[][] {
  const s = (v: unknown) => Array.from({ length: n }, () => v);
  return [s(3), s(1), s(0), s("X1"), s(true), s(false), s(null), s(["X1", "X2"]), s(3).map((v, i) => (i === 0 ? "X1" : v)), s("X1").map((v, i) => (i === 0 ? 3 : v))];
}

/** Çoğulu seçilen yer (`{sayi|row is|rows are}`): iki sözü de okunur, anahtarı metin değil */
const cogulYeri = (metin: string): string => metin.replace(/\{\w+\|([^|}]*)\|([^|}]*)\}/g, "$1 $2");

/** Ağaçtaki bütün metinler: düz metinler ve işlevlerin örnek değerlerle çıktıları */
export function metinleri(v: unknown, yol = ""): { yol: string; metin: string }[] {
  if (typeof v === "string") return [{ yol, metin: cogulYeri(v) }];
  if (typeof v === "function") {
    const out: { yol: string; metin: string }[] = [];
    for (const o of ornekler(v.length)) {
      try {
        const r: unknown = (v as (...a: unknown[]) => unknown)(...o);
        for (const m of metinleri(r, `${yol}()`)) if (!/undefined|\[object|NaN/.test(m.metin)) out.push(m);
      } catch {}
    }
    return out;
  }
  if (Array.isArray(v)) return v.flatMap((x, i) => metinleri(x, `${yol}[${i}]`));
  if (v && typeof v === "object" && !("$$typeof" in v)) return Object.entries(v).flatMap(([k, x]) => metinleri(x, yol ? `${yol}.${k}` : k));
  return [];
}

/** Türkçe harf içermeyen, en az iki harfli sözcükler (küçük harf); adres, kod ve karışık harfli adlar dışarıda */
export function asciiSozcukler(metin: string): string[] {
  return (metin.replace(/\{\w+\}/g, " ").replace(/\S*[@/_]\S*|\S+\.\w+/g, " ").match(/\p{L}+/gu) ?? []).filter((s) => /^[A-Za-z]?[a-z]+$/.test(s) && s.length > 1 && !/true|false|null/.test(s)).map((s) => s.toLowerCase());
}
