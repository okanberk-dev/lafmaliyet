import * as fs from "node:fs";
import { join } from "node:path";

/** `fs.globSync` Node 22'den beri var; `@types/node` 20'nin tanımında yok */
const { globSync } = fs as unknown as { globSync: (pattern: string, o: { cwd: string }) => string[] };

/** next.config.ts › outputFileTracingIncludes kalıplarına uyan dosyalar (köke göreli yol, klasörler hariç) */
export function paketDosyalari(patterns: readonly string[], root = process.cwd()): string[] {
  return patterns.flatMap((p) => globSync(p, { cwd: root })).filter((f) => fs.statSync(join(root, f)).isFile());
}
