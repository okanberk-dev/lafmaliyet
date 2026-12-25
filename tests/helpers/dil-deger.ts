/**
 * Katalogdaki her işlev iki dilde aynı değerleri yazıyor mu: yerlere ayırt edilir değerler verilir, bir dilde görünüp ötekinde
 * görünmeyen değer (düşen tutar, unutulan ay) döner. Bilerek yalnız bir dilde yazılan değer `muaf`ta adıyla durur
 */
import type { Katalog } from "../../src/lib/dil/katalog";

export function eksikDegerler(k: Katalog<unknown>, muaf: readonly string[] = []): string[] {
  const out: string[] = [];
  const gez = (tr: unknown, en: unknown, yol: string): void => {
    if (typeof tr === "function" && typeof en === "function") {
      if (muaf.includes(yol)) return;
      const a = Array.from({ length: Math.max(tr.length, en.length) }, (_, i) => `⟦${i}⟧`);
      const [t, e] = [String(tr(...a)), String(en(...a))];
      for (const x of a) if (t.includes(x) !== e.includes(x)) out.push(`${yol} ${x}: ${t} / ${e}`);
      return;
    }
    if (tr && typeof tr === "object") for (const x of Object.keys(tr)) gez((tr as Record<string, unknown>)[x], (en as Record<string, unknown>)[x], yol ? `${yol}.${x}` : x);
  };
  gez(k.tr, k.en, "");
  return out;
}
