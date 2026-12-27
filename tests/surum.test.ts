// Sürüm 0.2.0 ve sürüm notları (SÜR1): sürüm tek yerde (package.json), Ayarlar'ın altında görünür, notlar Türkçe ve
// güncel, CI'ın sürüm uyarısı saf kararla çalışır ve iş düşürmez.
// Çalıştırma: npx tsx --test tests/surum.test.ts

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { formatPanelVersion, PANEL_VERSION, panelCommit } from "../src/lib/version";
import { surumAyir, surumBuyuk, surumKarari } from "../scripts/ci/surum-uyarisi.mjs";

const root = process.cwd();
const read = (f: string) => readFileSync(join(root, f), "utf8");
const pkg = JSON.parse(read("package.json")) as { version: string };

test("sürüm tek yerde: package.json, kilit dosyası ve PANEL_VERSION aynı", () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(PANEL_VERSION, pkg.version);
  const lock = JSON.parse(read("package-lock.json")) as { version: string; packages: Record<string, { version?: string }> };
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
});

test("sürüm satırı: sürüm ve kısa commit; commit yoksa yalnız sürüm", () => {
  assert.equal(formatPanelVersion("0.2.0", "6540111"), "Asil yönetim paneli 0.2.0 (6540111)");
  assert.equal(formatPanelVersion("0.2.0", ""), "Asil yönetim paneli 0.2.0");
  assert.equal(panelCommit({ VERCEL_GIT_COMMIT_SHA: "65401114AB3c9d0e1f2a3b4c5d6e7f8091a2b3c4" }), "6540111");
  assert.equal(panelCommit({ SOURCE_COMMIT: "abcdef1234567" }), "abcdef1");
  assert.equal(panelCommit({ VERCEL_GIT_COMMIT_SHA: "xyz" }), "");
  assert.equal(panelCommit({}), "");
});

test("Ayarlar sayfası sürümü en altta ve yalnız yönetici ekranında gösterir", () => {
  const page = read("src/app/panel/ayarlar/page.tsx");
  assert.match(page, /formatPanelVersion\(PANEL_VERSION, panelCommit\(\), dil\)/);
  assert.ok(page.indexOf("<BackupCard dil={dil} />") > 0 && page.indexOf("<BackupCard dil={dil} />") < page.indexOf("panel-surumu"), "sürüm satırı en altta");
  // Sayfa yönetici ister; sürüm başka hiçbir kasa, site ya da AsilPOS ucuna girmez
  assert.match(page, /await requireAdmin\("sube"\)/);
  const baska = spawnSync("grep", ["-rlE", "lib/version", "src/app/api", "src/app/menu"], { encoding: "utf8" });
  assert.equal(baska.stdout.trim(), "");
});

test("SURUM-NOTLARI.md: Türkçe, bugünkü sürümün başlığı en üstte, yasak ad yok", () => {
  const md = read("SURUM-NOTLARI.md");
  const basliklar = [...md.matchAll(/^## (\d+\.\d+\.\d+) \((\d{1,2} \p{L}+ \d{4})\)$/gmu)];
  assert.ok(basliklar.length >= 1);
  assert.equal(basliklar[0][1], pkg.version, "en üstteki başlık package.json sürümü");
  // Başlığın tarihi sürümün çıktığı gündür (AGENTS.md › Sürüm ve sürüm notları): sabit bir gün değil, biçimi denetlenir
  assert.match(basliklar[0][2], /^\d{1,2} (Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık) 20\d\d$/);
  assert.doesNotMatch(md, /lafmaliyet|ladmin/i);
  assert.doesNotMatch(md, /#\d{2,}/, "PR numarası yazılmaz");
  assert.match(md, /Asil yönetim paneli/);
  // Şube üyeliğinin yönü: panel siteyi izler (mirrorSiteBranches); "site, şubeleri panelden okur" ters yöndür
  assert.doesNotMatch(md, /site, şubeleri panelden okur/);
  assert.match(md, /panel, şube satırlarını sitenin söylediğine/);
});

test("AGENTS.md ve KALANLAR.md sürüm kuralını söyler", () => {
  assert.match(read("AGENTS.md"), /## Sürüm ve sürüm notları/);
  assert.match(read("AGENTS.md"), /SURUM-NOTLARI\.md/);
  assert.match(read("KALANLAR.md"), /Sürüm \(sahip/);
});

test("sürüm ayrıştırma ve karşılaştırma sayısal", () => {
  assert.deepEqual(surumAyir("0.2.0"), [0, 2, 0]);
  assert.equal(surumAyir("0.2"), null);
  assert.equal(surumAyir(undefined), null);
  assert.equal(surumBuyuk("0.10.0", "0.9.0"), true, "sayısal, metin sırası değil");
  assert.equal(surumBuyuk("0.2.0", "0.2.0"), false);
  assert.equal(surumBuyuk("0.2.1", "0.2.0"), true);
  assert.equal(surumBuyuk("bozuk", "0.2.0"), false);
});

test("sürüm uyarısı: src değişip sürüm artmadıysa ve notlar yazılmadıysa uyarır; yalnız belge, test, betik uyarmaz", () => {
  const kod = ["src/app/panel/ayarlar/page.tsx"];
  assert.deepEqual(surumKarari({ dosyalar: ["docs/AYARLAR.md", "tests/a.test.ts", "scripts/x.ts", "YAPILACAKLAR.md"], ana: "0.2.0", dal: "0.2.0", notlar: false }), []);
  assert.deepEqual(surumKarari({ dosyalar: [...kod, "SURUM-NOTLARI.md", "package.json"], ana: "0.2.0", dal: "0.3.0", notlar: true }), []);
  const surumsuz = surumKarari({ dosyalar: [...kod, "SURUM-NOTLARI.md"], ana: "0.2.0", dal: "0.2.0", notlar: true });
  assert.equal(surumsuz.length, 1);
  assert.match(surumsuz[0], /büyük değil/);
  const notsuz = surumKarari({ dosyalar: kod, ana: "0.2.0", dal: "0.3.0", notlar: false });
  assert.equal(notsuz.length, 1);
  assert.match(notsuz[0], /SURUM-NOTLARI\.md/);
  assert.equal(surumKarari({ dosyalar: kod, ana: "0.2.0", dal: "0.2.0", notlar: false }).length, 2);
  assert.equal(surumKarari({ dosyalar: kod, ana: "0.2.0", dal: "bozuk", notlar: true }).length, 1);
  // Düzeltme (üçüncü hane) de sürüm artışıdır
  assert.deepEqual(surumKarari({ dosyalar: kod, ana: "0.2.0", dal: "0.2.1", notlar: true }), []);
});

test("CI işi: yalnız PR'da, zorunlu değil, iş düşmez; betik hata olsa da 0 ile çıkar", () => {
  const ci = read(".github/workflows/ci.yml");
  const is = ci.slice(ci.indexOf("  surum-uyarisi:"));
  assert.match(is, /name: sürüm uyarısı/);
  assert.match(is, /if: github\.event_name == 'pull_request'/);
  assert.match(is, /continue-on-error: true/);
  assert.match(is, /fetch-depth: 0/);
  assert.match(is, /node scripts\/ci\/surum-uyarisi\.mjs/);
  // Git deposu olmayan klasörden de çökmeden 0 ile çıkar (uyarı yazar)
  const cikti = execFileSync("node", [join(root, "scripts/ci/surum-uyarisi.mjs")], { cwd: "/", encoding: "utf8" });
  assert.match(cikti, /::warning title=Sürüm uyarısı::/);
});
