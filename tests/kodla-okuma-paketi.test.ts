// Kodla okumanın yayın paketi (next.config.ts › outputFileTracingIncludes; docs/FOTOGRAF.md › Kodla okuma). Yerelde
// node_modules eksiksiz olduğu için okuma testleri eksik dosyayı görmez: canlıda okuma "Cannot find module
// 'tesseract.js-core/tesseract-core-relaxedsimd'" ile hiç çalışmıyordu (27 Aralık 2026). Burada yalnız pakete konan
// dosyalarla ayrı bir klasör kurulur, okuma orada koşar (dil verisi klasördeki dosyadan, ağdan değil); fotoğrafı okuyan her yolun paketi aldığı denetlenir.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { after, before, test } from "node:test";

import nextConfig from "../next.config";
import { paketDosyalari } from "../scripts/ci/paket-dosyalari";
import { slipPng } from "./helpers/fis-gorsel";

const ROOT = process.cwd();
const INCLUDES = nextConfig.outputFileTracingIncludes ?? {};
/** Yolun paketine açıkça konan dosya kalıpları (anahtar yolun kendisi; köşeli ayraç kaçışlı) */
const packed = (route: string): string[] => INCLUDES[route.replace(/[[\]\\]/g, "\\$&")] ?? [];

let dir = "";
before(() => {
  dir = mkdtempSync(join(tmpdir(), "lm-okuma-paketi-"));
  for (const file of paketDosyalari(packed("/api/foto"), ROOT)) {
    const from = join(ROOT, file);
    const to = join(dir, file);
    mkdirSync(dirname(to), { recursive: true });
    try {
      linkSync(from, to);
    } catch {
      copyFileSync(from, to);
    }
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const run = (name: string, code: string) => {
  writeFileSync(join(dir, name), code);
  const r = spawnSync(process.execPath, [name], { cwd: dir, encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH, NODE_ENV: "production" } });
  return { status: r.status, out: r.stdout, err: r.stderr.slice(0, 1_500) };
};

test("Pakete konan dosyalar okumaya yeter: fiş yalnız onlarla okunur", { timeout: 90_000 }, () => {
  writeFileSync(join(dir, "fis.png"), slipPng(["PAVO", "Z RAPORU", "Z NO: 0011", "NAKİT|*1.055,00", "TOPLAM|*5.215,00"], { size: 36, width: 980 }));
  // Seçenekler src/server/photo-read/ocr.ts ile aynı
  const r = run(
    "oku.cjs",
    `const { createWorker, OEM } = require("tesseract.js");
(async () => {
  const w = await createWorker("tur", OEM.LSTM_ONLY, { langPath: require("node:path").join(process.cwd(), "node_modules/@tesseract.js-data/tur/4.0.0_best_int"), cacheMethod: "none", gzip: true });
  const res = await w.recognize(require("node:fs").readFileSync("fis.png"));
  await w.terminate();
  console.log(res.data.text);
})();`,
  );
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /5\.215,00/);
});

test("İşlemcinin seçtirdiği üç çekirdek de pakette", () => {
  // createWorker, LSTM okumasında çekirdeği seçen işleve true yollar
  const r = run(
    "cekirdek.cjs",
    `(async () => {
  for (const [relaxedSimd, simd] of [[true, true], [false, true], [false, false]]) {
    const wasm = require.resolve("wasm-feature-detect", { paths: [require.resolve("tesseract.js/package.json")] });
    require.cache[wasm] = { id: wasm, filename: wasm, loaded: true, exports: { simd: async () => simd, relaxedSimd: async () => relaxedSimd } };
    const secen = require("node:path").join(process.cwd(), "node_modules/tesseract.js/src/worker-script/node/getCore.js");
    delete require.cache[secen];
    const core = await require(secen)(true, undefined, { progress() {} });
    if (typeof core !== "function") throw new Error("çekirdek yüklenmedi");
  }
  const { files } = { files: Object.keys(require.cache).filter((f) => f.includes("tesseract.js-core")) };
  for (const f of files) if (!require("node:fs").existsSync(f.replace(/\\.js$/, ".wasm"))) throw new Error("wasm eksik: " + f);
  console.log(files.length);
})();`,
  );
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out.trim(), "3");
});

/** Fotoğrafı okuyabilen yollar: istekte ya da yanıttan sonra (`runAsilposDayEnd`, `readUnreadDayPhotos`) */
const READS = ["/api/foto", "/api/foto/[id]/oku", "/api/panel/pos/gun-fotografi", "/api/pos/gun", "/api/canli", "/api/cron/gunluk", "/api/cron/kontrol", "/panel/kasa"];
/** Okuma koduna yalnız içe aktarmayla bağlı yollar: fotoğraf okumazlar */
const LOOKUP_ONLY: Record<string, string> = {
  "/api/asistan": "yalnız kayıtlı fişlere bakar (recentReceipts)",
  "/api/asistan-ses/belge": "yalnız kayıtlı fişlere bakar (recentReceipts)",
  "/api/asistan-ses/islem": "kart hazırlar; yalnız kayıtlı fişlere bakar (recentReceipts)",
  "/panel/ayarlar": "asistanın kalıcı izninin Kartı aç'ı işlem kartını okur; fotoğraf bu ekranda okunmaz",
  "/panel/onaylar": "kasa formunun fotoğrafı /api/foto'ya yüklenir; gün sonu fotoğrafı yalnız Kasa ekranında eklenir",
  "/panel": "asistan taslağı kayıtlı fişlere bakar (recentReceipts)",
  "/panel/subeler/[id]": "yalnız kasa ayarları; gün sonu fotoğrafı bu ekranda eklenmez",
};

test("Fotoğrafı okuyan her yol paketi alır; okuma koduna bağlanan yeni yol burada karar ister", () => {
  const expected = packed("/api/foto");
  assert.ok(expected.length > 0);
  for (const route of READS) assert.deepEqual(packed(route), expected, `${route}: okuma dosyaları pakette yok`);
  assert.deepEqual(routesReaching("src/server/photo-read/ocr.ts").sort(), [...READS, ...Object.keys(LOOKUP_ONLY)].sort());
});

/** `src/app` altında verilen dosyaya değer içe aktarmasıyla ulaşan yollar (tür içe aktarmaları sayılmaz) */
function routesReaching(target: string): string[] {
  const goal = join(ROOT, target);
  const links = new Map<string, string[]>();
  const resolveFrom = (from: string, spec: string): string | null => {
    const base = spec.startsWith("@/") ? join(ROOT, "src", spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
    if (!base) return null;
    return ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((e) => base + e).find((f) => existsSync(f) && statSync(f).isFile()) ?? null;
  };
  const read = (file: string): string[] => {
    const known = links.get(file);
    if (known) return known;
    const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const specs: string[] = [];
    for (const m of code.matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*["']([^"']+)["']/g)) {
      const names = m[2]!.match(/^\{([\s\S]*)\}$/)?.[1]?.split(",").map((n) => n.trim()).filter(Boolean);
      if (!m[1] && !names?.every((n) => n.startsWith("type "))) specs.push(m[3]!);
    }
    for (const m of code.matchAll(/import\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s+["']([^"']+)["']/g)) specs.push((m[1] ?? m[2])!);
    const found = specs.map((s) => resolveFrom(file, s)).filter((f): f is string => f !== null);
    links.set(file, found);
    return found;
  };
  const reaches = (file: string) => {
    const seen = new Set([file]);
    for (const f of seen) {
      if (f === goal) return true;
      for (const n of read(f)) seen.add(n);
    }
    return false;
  };
  const app = join(ROOT, "src/app");
  // Yerleşim (layout) sayılmaz: içindeki yolların hepsi görünürdü; panelin yerleşimi yalnız asistanı bağlar
  return (readdirSync(app, { recursive: true }) as string[])
    .filter((f) => /(^|\/)(route\.ts|page\.tsx)$/.test(f) && reaches(join(app, f)))
    .map((f) => `/${relative(app, dirname(join(app, f)))}`);
}
