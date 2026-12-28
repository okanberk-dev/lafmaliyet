// Veritabanı sürücüsünün düzeltmesi (scripts/surucu-yamasi.mjs) kuruluma nasıl ulaşır: package.json tam sürümü ister, kurulumun
// sonunda betik çalışır, iki biçimi de (src ve cjs/src) düzeltir, sabit bağlı kopyalara dokunmaz, ikinci çalıştırmada bir şey
// yazmaz, sürüm ya da metin başkaysa tek satırla durur; canlı derleme düzeltilmemiş sürücüyle başlamaz, derlemenin çıktısına da
// bakılır. Düzeltmenin yaptığı iş: tests/surucu-kopma.test.ts. Ağa çıkılmaz, kurulu paketin kopyasıyla çalışır.
// Çalıştırma: npx tsx --test tests/surucu-yamasi.test.ts

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { after, test } from "node:test";

import { derlemedekiSurucu, derlemeHatasi, PARCALAR, SURUM, surucuHatasi, surucuKlasorleri, surucuyuYamala, yamala } from "../scripts/surucu-yamasi.mjs";

const require = createRequire(import.meta.url);
const oku = (yol: string) => readFileSync(yol, "utf8");
const DOSYALAR = ["src", "cjs/src"].flatMap((b) => Object.keys(PARCALAR).map((ad) => `${b}/${ad}`));

const gecici = mkdtempSync(join(tmpdir(), "surucu-yamasi-"));
after(() => rmSync(gecici, { recursive: true, force: true }));
let sira = 0;
const yeniKok = () => {
  const kok = join(gecici, String(++sira));
  mkdirSync(kok, { recursive: true });
  return kok;
};
/** Paketin ilk hâli (npm'in indirdiği): kurulu paketin kopyası, `.asil` dosyaları yerlerinde */
function asilPaket(hedef: string) {
  const kurulu = join("node_modules", "postgres");
  cpSync(kurulu, hedef, { recursive: true });
  for (const d of DOSYALAR) {
    const asil = join(hedef, `${d}.asil`);
    if (!existsSync(asil)) continue;
    copyFileSync(asil, join(hedef, d));
    rmSync(asil);
  }
  return hedef;
}
const icerik = (paket: string) => DOSYALAR.map((d) => oku(join(paket, d)));
const artik = (paket: string) => ["src", "cjs/src"].flatMap((b) => readdirSync(join(paket, b))).filter((x) => x.endsWith(".yeni"));
/** Betiği kurulumdaki gibi, o klasörün kendi kopyasıyla koşar */
function kur(kok: string, env: Record<string, string> = {}, ...argv: string[]) {
  mkdirSync(join(kok, "scripts"), { recursive: true });
  copyFileSync("scripts/surucu-yamasi.mjs", join(kok, "scripts", "surucu-yamasi.mjs"));
  const r = spawnSync(process.execPath, ["scripts/surucu-yamasi.mjs", ...argv], { cwd: kok, encoding: "utf8", env: { PATH: process.env.PATH, ...env } as unknown as NodeJS.ProcessEnv });
  return { kod: r.status, out: r.stdout, err: r.stderr };
}

test("kurulu sürücü düzeltilmiş; betiklerin, testlerin ve drizzle-orm'un yüklediği paket aynı", () => {
  assert.equal(surucuHatasi(), null, "npm ci çalıştırın (kurulum betikleri açık); elle: node scripts/surucu-yamasi.mjs");
  const koken = join(process.cwd(), "node_modules", "postgres") + sep;
  const yuklenen = require.resolve("postgres");
  assert.equal(yuklenen, join(koken, "cjs", "src", "index.js"), "require: cjs/src");
  assert.equal(createRequire(require.resolve("drizzle-orm/postgres-js")).resolve("postgres"), yuklenen);
  const { exports: giris } = JSON.parse(oku(join(koken, "package.json"))) as { exports: { import: string; default: string } };
  assert.deepEqual([giris.import, giris.default], ["./src/index.js", "./cjs/src/index.js"], "import: src (üretim derlemesi)");
  // İki biçimin düzeltilen yerleri aynı: yalnız import / require satırları başka
  const govde = (d: string) => oku(join(koken, d)).split("\n").filter((x) => !/^(import|export default|const .*require|module\.exports)|^\} (from|= require)/.test(x)).join("\n");
  for (const ad of Object.keys(PARCALAR)) assert.equal(PARCALAR[ad as keyof typeof PARCALAR].every(([, yeni]) => govde(`src/${ad}`).includes(yeni) && govde(`cjs/src/${ad}`).includes(yeni)), true, ad);
});

test("package.json ve kilit dosyası tam bu sürümü ister; düzeltme kurulumun sonunda, denetim derlemenin iki ucunda", () => {
  const pkg = JSON.parse(oku("package.json")) as { dependencies: Record<string, string>; scripts: Record<string, string> };
  assert.equal(pkg.dependencies.postgres, SURUM, "aralık değil tam sürüm: başka sürüme düzeltme uymaz");
  const kilit = (JSON.parse(oku("package-lock.json")) as { packages: Record<string, { version?: string; dependencies?: Record<string, string> }> }).packages;
  assert.equal(kilit[""].dependencies?.postgres, SURUM);
  assert.deepEqual(Object.entries(kilit).filter(([yol]) => yol.endsWith("node_modules/postgres")).map(([yol, p]) => [yol, p.version]), [["node_modules/postgres", SURUM]], "ağaçta tek sürücü");
  assert.equal(pkg.scripts.postinstall, "node scripts/surucu-yamasi.mjs");
  assert.equal(pkg.scripts.build, "tsx scripts/predeploy.ts && next build && node scripts/surucu-yamasi.mjs --derleme");
  // CI `next build`i predeploy'suz koşar: derlemenin denetimi "Yayın paketi" adımında
  assert.match(oku("scripts/ci/paket-denetimi.ts"), /const surucu = derlemeHatasi\(join\(root, "\.next"\)\);\n[^\n]+\nprocess\.exit\(missing \|\| surucu \? 1 : 0\);\n$/);
  // Yalnız Node'un kendi modülleri: --omit=dev kurulumda da çalışır
  for (const [, modul] of oku("scripts/surucu-yamasi.mjs").matchAll(/^import .* from "([^"]+)";$/gm)) assert.match(modul, /^node:/);
});

test("kurulum: iki biçim de düzelir, sabit bağlı kopya bozulmaz, ikinci çalıştırma bir şey yazmaz, artık dosya kalmaz", () => {
  const kok = yeniKok();
  const paket = asilPaket(join(kok, "node_modules", "postgres"));
  const once = icerik(paket);
  // Başka bir klasörün node_modules'ü aynı dosyaları sabit bağla paylaşıyor
  const komsu = join(kok, "komsu");
  mkdirSync(komsu);
  DOSYALAR.forEach((d, i) => linkSync(join(paket, d), join(komsu, String(i))));

  const ilk = kur(kok);
  assert.deepEqual([ilk.kod, ilk.err], [0, ""]);
  assert.equal(ilk.out, `✓ Veritabanı sürücüsü düzeltildi (postgres ${SURUM}, 4 dosya)\n`);
  const sonra = icerik(paket);
  DOSYALAR.forEach((d, i) => {
    assert.equal(sonra[i], yamala(once[i], PARCALAR[d.split("/").at(-1) as keyof typeof PARCALAR]), d);
    assert.notEqual(sonra[i], once[i], d);
    assert.equal(oku(join(komsu, String(i))), once[i], `${d}: paylaşılan kopya eski hâliyle`);
    assert.equal(oku(join(paket, `${d}.asil`)), once[i], `${d}: aslı saklanır`);
    const r = spawnSync(process.execPath, ["--check", join(paket, d)], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  });
  assert.equal(surucuHatasi(kok), null);

  const an = DOSYALAR.map((d) => statSync(join(paket, d)).mtimeMs);
  const ikinci = kur(kok);
  assert.deepEqual([ikinci.kod, ikinci.out], [0, `✓ Veritabanı sürücüsü zaten düzeltilmiş (postgres ${SURUM}, 4 dosya)\n`]);
  assert.deepEqual(DOSYALAR.map((d) => statSync(join(paket, d)).mtimeMs), an);
  assert.deepEqual(artik(paket), []);
});

test("saklanan node_modules (Vercel): eski bir düzeltmeyle kalan ya da yarım kalan kurulum aslından yeniden üretilir", () => {
  const kok = yeniKok();
  const paket = asilPaket(join(kok, "node_modules", "postgres"));
  assert.equal(surucuyuYamala(kok).yazilan, 4);
  const dogru = icerik(paket);
  writeFileSync(join(paket, DOSYALAR[0]), `${dogru[0]}\n// önceki sürümün düzeltmesi\n`);
  copyFileSync(join(paket, `${DOSYALAR[1]}.asil`), join(paket, DOSYALAR[1]));
  assert.match(surucuHatasi(kok) ?? "", /düzeltilmemiş/);
  assert.deepEqual(surucuyuYamala(kok), { sorun: null, yazilan: 2, dosya: 4 });
  assert.deepEqual(icerik(paket), dogru);
  // Yarıda kesilen kurulum düzeltilmiş dosyayı aslı saklanmadan bırakmaz: önce aslı yazılır
  assert.match(oku("scripts/surucu-yamasi.mjs"), /yerineYaz\(`\$\{yol\}\.asil`, asil\);\s+yerineYaz\(yol, yeni\);/);
  // npm aynı klasöre paketi yeniden indirdi, `.asil` kaldı: yeni dosya aslın kendisidir
  copyFileSync(join(paket, `${DOSYALAR[2]}.asil`), join(paket, DOSYALAR[2]));
  assert.equal(surucuyuYamala(kok).yazilan, 1);
  assert.deepEqual(icerik(paket), dogru);
});

test("başka bir paketin altındaki ikinci sürücü de düzeltilir; bağlantılı klasör izlenmez", () => {
  const kok = yeniKok();
  const nm = join(kok, "node_modules");
  const kopyalar = [join(nm, "postgres"), join(nm, "bir-paket", "node_modules", "postgres"), join(nm, "@kapsam", "paket", "node_modules", "postgres")];
  for (const k of kopyalar) asilPaket(k);
  symlinkSync(kok, join(nm, "kendisi"), "junction");
  // Adı "postgres" ile biten kapsamlı paket (@vercel/postgres) sürücü değildir
  mkdirSync(join(nm, "@kapsam", "postgres"), { recursive: true });
  writeFileSync(join(nm, "@kapsam", "postgres", "package.json"), JSON.stringify({ name: "@kapsam/postgres", version: "0.10.0" }));
  assert.deepEqual(surucuKlasorleri(kok).sort(), [...kopyalar].sort());
  assert.match(surucuHatasi(kok) ?? "", /düzeltilmemiş/);
  assert.deepEqual(surucuyuYamala(kok), { sorun: null, yazilan: 12, dosya: 12 });
  assert.equal(surucuHatasi(kok), null);
});

test("sürüm ya da metin başkaysa kurulum tek satırla durur, hiçbir dosyaya dokunulmaz", () => {
  const dene = (boz: (paket: string) => void, beklenen: RegExp) => {
    const kok = yeniKok();
    const paket = asilPaket(join(kok, "node_modules", "postgres"));
    boz(paket);
    const once = icerik(paket);
    const r = kur(kok);
    assert.equal(r.kod, 1);
    assert.equal(r.out, "");
    assert.match(r.err, beklenen);
    assert.equal(r.err.trim().split("\n").length, 1, r.err);
    assert.match(r.err, /docs\/DEPLOY\.md § 3 › Sürücü düzeltmesi/);
    assert.deepEqual(icerik(paket), once);
    assert.equal(DOSYALAR.some((d) => existsSync(join(paket, `${d}.asil`))), false);
    assert.equal(surucuHatasi(kok) === null, false);
  };
  dene((p) => {
    const pkg = JSON.parse(oku(join(p, "package.json"))) as { version: string };
    writeFileSync(join(p, "package.json"), JSON.stringify({ ...pkg, version: "3.4.12" }));
  }, /^✗ Veritabanı sürücüsünün düzeltmesi postgres 3\.4\.9 için yazıldı, kurulu olan 3\.4\.12 \(node_modules\/postgres\): package\.json'da sürümü "3\.4\.9" yapın/);
  // Son dosyanın metni başka: önceki dosyalar da yazılmaz
  dene((p) => writeFileSync(join(p, "cjs/src/index.js"), oku(join(p, "cjs/src/index.js")).replace("queries.length && connect(c, queries.shift())", "")), /^✗ .*metni beklenenden başka \(node_modules\/postgres\/cjs\/src\/index\.js\): node_modules\/postgres klasörünü silip npm install çalıştırın/);
  const bos = kur(yeniKok());
  assert.deepEqual([bos.kod, bos.err.startsWith("✗ Veritabanı sürücüsü (postgres) kurulu değil")], [1, true]);
  // Aynı metin iki kez geçiyorsa hangisi olduğu bilinmez
  assert.equal(yamala("a b a", [["a", "c"]]), null);
  assert.equal(yamala("a b", [["a", "$&$1"]]), "$&$1 b", "yeni metin olduğu gibi");
});

test("paketlerin diske inmediği kurulum (--package-lock-only, --dry-run) düşmez ve bir şey yazmaz", () => {
  for (const ad of ["npm_config_package_lock_only", "npm_config_dry_run"]) {
    const kok = yeniKok();
    assert.deepEqual(kur(kok, { [ad]: "true" }), { kod: 0, out: "", err: "" });
    asilPaket(join(kok, "node_modules", "postgres"));
    assert.equal(kur(kok, { [ad]: "true" }).kod, 0);
    assert.match(surucuHatasi(kok) ?? "", /düzeltilmemiş/);
  }
});

test("canlı derleme: düzeltilmemiş sürücüyle (--ignore-scripts) başlamaz; tek satır, veritabanına gidilmez, önizlemede de", () => {
  const kok = yeniKok();
  cpSync("scripts", join(kok, "scripts"), { recursive: true });
  for (const ad of ["package.json", "tsconfig.json"]) copyFileSync(ad, join(kok, ad));
  for (const ad of ["src", "tests"]) symlinkSync(join(process.cwd(), ad), join(kok, ad), "junction");
  mkdirSync(join(kok, "node_modules"));
  for (const ad of readdirSync("node_modules")) if (ad !== "postgres" && !ad.startsWith(".")) symlinkSync(join(process.cwd(), "node_modules", ad), join(kok, "node_modules", ad), "junction");
  asilPaket(join(kok, "node_modules", "postgres"));
  const tsx = join(dirname(require.resolve("tsx/package.json")), "dist", "cli.mjs");
  const derle = (env: Record<string, string>) => {
    const r = spawnSync(process.execPath, [tsx, "scripts/predeploy.ts"], { cwd: kok, encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } as unknown as NodeJS.ProcessEnv });
    return { kod: r.status, out: r.stdout, err: r.stderr };
  };
  for (const env of [{}, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", DATABASE_URL: ["postgres:", "", "u:p@127.0.0.1:1", "x"].join("/") }] as Record<string, string>[]) {
    const r = derle(env);
    assert.equal(r.kod, 1, r.out + r.err);
    assert.match(r.err, /^✗ Veritabanı sürücüsü düzeltilmemiş \(node_modules\/postgres\/src\/connection\.js\): [^\n]*node scripts\/surucu-yamasi\.mjs çalıştırın[^\n]*\n$/);
    assert.equal(r.out, "");
  }
  assert.equal(kur(kok).kod, 0);
  const r = derle({});
  assert.deepEqual([r.kod, r.err], [0, ""], "düzeltilince bugünkü gibi (veritabanı yok: atlanır)");
});

test("derlemenin çıktısı: sürücünün her kopyası düzeltilmiş olmalı; hiç bulunamazsa denetim de düşer", () => {
  const kok = yeniKok();
  const yaz = (ad: string, metin: string) => {
    mkdirSync(dirname(join(kok, ".next", ad)), { recursive: true });
    writeFileSync(join(kok, ".next", ad), metin);
  };
  const DUZGUN = "e&&t.shared.retries++;t.shared.sessiz=t.shared.sessiz||a;c.reserved&&c.reserved.koptu(e)";
  const hata = () => derlemeHatasi(join(kok, ".next"));
  assert.match(hata() ?? "", /bulunamadı/);
  yaz("server/chunks/a.js", "başka bir parça");
  assert.match(hata() ?? "", /bulunamadı/);
  yaz("server/chunks/b.js", DUZGUN);
  yaz("server/chunks/ssr/c.js", DUZGUN);
  yaz("static/chunks/istemci.js", "shared.retries");
  assert.equal(hata(), null);
  assert.deepEqual(kur(kok, {}, "--derleme"), { kod: 0, out: "✓ Derlemedeki veritabanı sürücüsü düzeltilmiş\n", err: "" });
  yaz("server/chunks/ssr/d.js", "e&&t.shared.retries++");
  yaz("server/chunks/ssr/e.js", DUZGUN.replace("koptu", "x"));
  assert.deepEqual(derlemedekiSurucu(join(kok, ".next")).bozuk, ["server/chunks/ssr/d.js", "server/chunks/ssr/e.js"]);
  const r = kur(kok, {}, "--derleme");
  assert.equal(r.kod, 1);
  assert.match(r.err, /^✗ Derlemede düzeltilmemiş veritabanı sürücüsü var \(server\/chunks\/ssr\/d\.js, \+1\): derleme önbelleğini silip yeniden derleyin [^\n]*\n$/);
});
