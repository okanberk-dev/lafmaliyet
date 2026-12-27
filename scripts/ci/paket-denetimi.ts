/**
 * Derlenen işlevlerin paketinde çalışma anında diskten okunan dosyalar var mı (next.config.ts › outputFileTracingIncludes:
 * kodla okumanın çekirdeği ve dil verisi, PDF yazı tipleri). `next build`den sonra koşar (CI › "Yayın paketi"). Yerelde
 * eksik dosya görünmez, canlıda "Cannot find module" olur (docs/FOTOGRAF.md › Çalışma ortamı ve boyut).
 */
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import nextConfig from "../../next.config";

const root = process.cwd();
let missing = 0;
for (const [key, patterns] of Object.entries(nextConfig.outputFileTracingIncludes ?? {})) {
  const route = key.replace(/\\/g, "");
  const trace = ["route", "page"].map((n) => join(root, ".next/server/app", route, `${n}.js.nft.json`)).find((f) => existsSync(f));
  const wanted = patterns.flatMap((p) => globSync(p, { cwd: root })).filter((f) => statSync(join(root, f)).isFile());
  if (!trace || !wanted.length) {
    console.error(`✗ ${route}: ${trace ? "kalıplara uyan dosya yok" : "derleme çıktısı yok"}`);
    missing++;
    continue;
  }
  const traced = new Set((JSON.parse(readFileSync(trace, "utf8")) as { files: string[] }).files.map((f) => relative(root, resolve(dirname(trace), f))));
  const absent = wanted.map((f) => relative(root, join(root, f))).filter((f) => !traced.has(f));
  if (absent.length) {
    console.error(`✗ ${route}: pakette yok: ${absent.slice(0, 5).join(", ")}${absent.length > 5 ? ` (+${absent.length - 5})` : ""}`);
    missing++;
  } else console.log(`✓ ${route}: ${wanted.length} dosya pakette`);
}
process.exit(missing ? 1 : 0);
