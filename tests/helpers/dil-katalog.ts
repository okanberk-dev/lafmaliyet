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

/** Aynı metnin iki dildeki hâli: işlevler iki dilde aynı örnek değerlerle çağrılır (`metinleri` gibi, düşen örnek atlanır) */
export function ciftleri(tr: unknown, en: unknown, yol = ""): { yol: string; tr: string; en: string }[] {
  if (typeof tr === "string" && typeof en === "string") return [{ yol, tr: cogulYeri(tr), en: cogulYeri(en) }];
  if (typeof tr === "function" && typeof en === "function")
    return ornekler(Math.max(tr.length, en.length)).flatMap((o) => {
      try {
        return ciftleri((tr as (...a: unknown[]) => unknown)(...o), (en as (...a: unknown[]) => unknown)(...o), `${yol}()`);
      } catch {
        return [];
      }
    });
  if (Array.isArray(tr) && Array.isArray(en)) return tr.flatMap((x, i) => ciftleri(x, en[i], `${yol}[${i}]`));
  if (tr && en && typeof tr === "object" && typeof en === "object" && !("$$typeof" in tr)) return Object.entries(tr).flatMap(([k, x]) => ciftleri(x, (en as Record<string, unknown>)[k], yol ? `${yol}.${k}` : k));
  return [];
}

/**
 * Sayısı 1 iken çoğul yazan İngilizce işlevler ("1 orders"). Sayı `1` ya da biçimlenmiş `"1"` gelir; işlev ikisinden
 * birinde doğru yazıyorsa çağıranı onu veriyordur (tipi denetler)
 */
export function tekilsizler(v: unknown, yol = ""): { yol: string; metin: string }[] {
  if (typeof v === "function") {
    const cikti = [1, "1"].map((bir) => {
      try {
        return metinleri((v as (...a: unknown[]) => unknown)(...Array.from({ length: v.length }, () => bir))).map((m) => m.metin);
      } catch {
        return [];
      }
    });
    const [sayi, yazi] = cikti.map((c) => c.find((m) => TEKILSIZ.test(m)));
    return sayi && yazi ? [{ yol: `${yol}()`, metin: sayi }] : [];
  }
  if (Array.isArray(v)) return v.flatMap((x, i) => tekilsizler(x, `${yol}[${i}]`));
  if (v && typeof v === "object" && !("$$typeof" in v)) return Object.entries(v).flatMap(([k, x]) => tekilsizler(x, yol ? `${yol}.${k}` : k));
  return [];
}

/** "1 orders", "1 new orders": 1'den sonra en çok iki sıfat ve çoğul ad. "3 / 1 items", "of 1 rows" bütünün sayısıdır, sayılmaz */
const TEKILSIZ =
  /(?<![\d.,:–/-])(?<!\d )(?<!\/ )(?<!of )(?<!month’s )\b1 (?:(?!(?:is|isn|was|wasn|has|its|this|and|to|a|the|in|of|on|or|with|for|from|under|can|by|at|gross|net|sales|product|standard|already|list|looks|matches|field|line|day|online)\b)[A-Za-z-]+ ){0,2}(?!(?:is|was|has|its|this|as|does|across|less|gross|sales|series|address|pcs|looks|matches|stays|ends|relies|yes)\b)[a-z]+s(?![\w-])/;

/** Türkçe harf içermeyen, en az iki harfli sözcükler (küçük harf); adres, kod ve karışık harfli adlar dışarıda */
export function asciiSozcukler(metin: string): string[] {
  return (metin.replace(/\{\w+\}/g, " ").replace(/\S*[@/_]\S*|\S+\.\w+/g, " ").match(/\p{L}+/gu) ?? []).filter((s) => /^[A-Za-z]?[a-z]+$/.test(s) && s.length > 1 && !/true|false|null/.test(s)).map((s) => s.toLowerCase());
}
