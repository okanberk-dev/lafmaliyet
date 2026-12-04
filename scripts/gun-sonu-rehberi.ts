/*
 * Basılı gün sonu rehberi (E5): kasanın (AsilPOS) gün sonu adımlarından (`DAY_CLOSE_STEPS`, kasa deposunda
 * src/pages/cash/DayCloseGuide.tsx) A4'e basılacak tek sayfalık HTML üretir. Adımların metni kasanın kendisinden okunur,
 * burada yazılmaz: adımlar değişince bu betik yeniden çalıştırılır. Kasa deposuna dokunmaz (yalnız okur).
 *
 * Çalıştırma:
 *   npx tsx scripts/gun-sonu-rehberi.ts --kasa <kasa deposunun klasörü> [--cikti docs/Gun-Sonu-Rehberi.html] [--kopya ~/Downloads/Gun-Sonu-Rehberi.html]
 * Kasa deposunun git'teki `origin/main`'i okunur (çalışma kopyasındaki yarım iş değil); git yoksa dosyanın kendisi.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface Step {
  title: string;
  detail: string;
}

const GUIDE = "src/pages/cash/DayCloseGuide.tsx";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const home = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

/** TS kaynağındaki tek ya da çift tırnaklı dizgenin değeri (yalnız \\' \\" \\\\ kaçışları; şablon dizgesi yok) */
const unquote = (q: string) => q.slice(1, -1).replace(/\\(['"\\])/g, "$1");

/** `DAY_CLOSE_STEPS` dizisinin `{ title, detail }` öğeleri, sırasıyla. Biçim beklenenden farklıysa hata */
export function parseSteps(src: string): Step[] {
  const start = src.indexOf("export const DAY_CLOSE_STEPS");
  if (start < 0) throw new Error("DAY_CLOSE_STEPS bulunamadı");
  const open = src.indexOf("= [", start);
  const end = src.indexOf("\n];", open);
  if (open < 0 || end < 0) throw new Error("DAY_CLOSE_STEPS dizisi okunamadı");
  const body = src.slice(open + 3, end);
  const str = String.raw`('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")`;
  const re = new RegExp(String.raw`\{\s*title:\s*${str},\s*detail:\s*${str},?\s*\}`, "g");
  const steps = [...body.matchAll(re)].map((m) => ({ title: unquote(m[1]), detail: unquote(m[2]) }));
  // Her öğe yakalandı mı: "title:" sayısı adım sayısıyla aynı olmalı
  const titles = (body.match(/\btitle:/g) ?? []).length;
  if (!steps.length || steps.length !== titles) throw new Error(`Adımlar okunamadı (${steps.length}/${titles})`);
  return steps;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A4, tek sayfa: başlık, şube/tarih/imza satırı, numaralı adımlar ve işaret kutusu */
export function renderGuide(steps: Step[], meta: { kasaSurumu: string | null; tarih: string }): string {
  const items = steps
    .map((s, i) => `<li><span class="n">${i + 1}</span><div><h2>${esc(s.title)}</h2><p>${esc(s.detail)}</p></div><span class="box" aria-hidden="true"></span></li>`)
    .join("\n");
  const kaynak = `Kaynak: AsilPOS gün sonu adımları${meta.kasaSurumu ? ` (kasa sürüm ${esc(meta.kasaSurumu)})` : ""}, ${esc(meta.tarih)}. Adımlar değişince bu sayfa yeniden üretilir.`;
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gün sonu rehberi</title>
<style>@page{size:A4;margin:14mm}body{font-family:Inter,Segoe UI,Arial,sans-serif;color:#1d1d1f;background:#fff;margin:0;padding:16px}h1{font-size:24px;margin:0 0 4px}.sub{color:#555;margin:0 0 10px;font-size:13px}.fill{display:flex;gap:18px;margin:0 0 14px;font-size:13px;color:#333}.fill span{flex:1;border-bottom:1px solid #999;padding-bottom:2px}ol{list-style:none;padding:0;margin:0}li{display:flex;gap:12px;align-items:flex-start;border:1px solid #ddd;border-radius:10px;padding:10px 12px;margin-bottom:8px;break-inside:avoid}.n{flex:0 0 30px;height:30px;border-radius:50%;background:#e8590c;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;-webkit-print-color-adjust:exact;print-color-adjust:exact}h2{font-size:16px;margin:2px 0 4px}p{margin:0;font-size:13px;line-height:1.45}.box{flex:0 0 22px;height:22px;border:2px solid #999;border-radius:4px;margin-left:auto}.foot{margin-top:14px;font-size:11px;color:#777}</style></head>
<body><h1>Gün sonu rehberi</h1><p class="sub">AsilPOS · her akşam bu sırayla · kasanın gün sonu ekranıyla aynı adımlar</p>
<div class="fill"><span>Şube:</span><span>Tarih:</span><span>Kapatan:</span></div><ol>
${items}
</ol><p class="foot">${kaynak}</p></body></html>
`;
}

function readKasa(repo: string): { src: string; version: string | null } {
  const git = (path: string) => execFileSync("git", ["-C", repo, "show", `origin/main:${path}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try {
    const pkg = JSON.parse(git("package.json")) as { version?: string };
    return { src: git(GUIDE), version: pkg.version ?? null };
  } catch {
    const file = join(repo, GUIDE);
    if (!existsSync(file)) throw new Error(`${file} yok: --kasa ile kasa deposunu verin`);
    const pkgFile = join(repo, "package.json");
    const version = existsSync(pkgFile) ? ((JSON.parse(readFileSync(pkgFile, "utf8")) as { version?: string }).version ?? null) : null;
    return { src: readFileSync(file, "utf8"), version };
  }
}

function main() {
  const kasa = arg("--kasa");
  if (!kasa) throw new Error("--kasa ile kasa (AsilPOS) deposunun klasörünü verin");
  const repo = resolve(home(kasa));
  const out = resolve(arg("--cikti") ?? "docs/Gun-Sonu-Rehberi.html");
  const copy = arg("--kopya");
  const { src, version } = readKasa(repo);
  const steps = parseSteps(src);
  const tarih = new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
  const html = renderGuide(steps, { kasaSurumu: version, tarih });
  writeFileSync(out, html);
  if (copy) writeFileSync(resolve(home(copy)), html);
  console.log(`${steps.length} adım → ${out}${copy ? ` ve ${copy}` : ""}`);
}

if (process.argv[1] && /gun-sonu-rehberi\.ts$/.test(process.argv[1])) main();
