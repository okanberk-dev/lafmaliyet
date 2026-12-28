/**
 * Derlenen işlevlerin paketinde çalışma anında diskten okunan dosyalar var mı (next.config.ts › outputFileTracingIncludes:
 * kodla okumanın çekirdeği ve dil verisi, PDF yazı tipleri). `next build`den sonra koşar (CI › "Yayın paketi"). Yerelde
 * eksik dosya görünmez, canlıda "Cannot find module" olur (docs/FOTOGRAF.md › Çalışma ortamı ve boyut). Derlemenin içindeki
 * veritabanı sürücüsünün düzeltilmiş olduğuna da bakar (scripts/surucu-yamasi.mjs; canlı derlemede bunu package.json › build yapar).
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import nextConfig from "../../next.config";
import { derlemeHatasi } from "../surucu-yamasi.mjs";
import { paketDosyalari } from "./paket-dosyalari";

const root = process.cwd();
let missing = 0;
for (const [key, patterns] of Object.entries(nextConfig.outputFileTracingIncludes ?? {})) {
  const route = key.replace(/\\/g, "");
  const trace = ["route", "page"].map((n) => join(root, ".next/server/app", route, `${n}.js.nft.json`)).find((f) => existsSync(f));
  const empty = patterns.filter((p) => !paketDosyalari([p], root).length);
  if (!trace || empty.length) {
    console.error(`✗ ${route}: ${trace ? `kalıba uyan dosya yok: ${empty.join(", ")}` : "derleme çıktısı yok"}`);
    missing++;
    continue;
  }
  const traced = new Set((JSON.parse(readFileSync(trace, "utf8")) as { files: string[] }).files.map((f) => relative(root, resolve(dirname(trace), f))));
  const wanted = paketDosyalari(patterns, root);
  const absent = wanted.map((f) => relative(root, join(root, f))).filter((f) => !traced.has(f));
  if (absent.length) {
    console.error(`✗ ${route}: pakette yok: ${absent.slice(0, 5).join(", ")}${absent.length > 5 ? ` (+${absent.length - 5})` : ""}`);
    missing++;
  } else console.log(`✓ ${route}: ${wanted.length} dosya pakette`);
}
const surucu = derlemeHatasi(join(root, ".next"));
console[surucu ? "error" : "log"](surucu ? `✗ ${surucu}` : "✓ veritabanı sürücüsü: düzeltilmiş");
process.exit(missing || surucu ? 1 : 0);
