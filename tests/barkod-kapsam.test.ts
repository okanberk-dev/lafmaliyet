// Barkod okuyucu katmanı kafeye dokunmaz (KP-47a; docs/BARKOD.md › Yalnız perakende şubede): okuyucu modüllerini
// (src/lib/barkod, src/components/barkod) yalnız izin listesindeki dosyalar içe aktarabilir. Listede yalnız mağaza sayımı
// (KP-48a) var: Tuzla, Marina ve "Tümü"nün hiçbir ekranı okuyucuyu taşımaz (sayım ekranı yalnız perakende şubede açılır).
// Mal kabul (KP-49) kendi sayfalarını ekler; o sayfalar okuyucuyu yalnız okuyucuEtkin(şube) doğruyken açar.
// İçerik güvenliği politikası bu işte değişmez (kamera KP-47b'ye kaldı): script-src'de WASM izni yok.
//
// Çalıştırma: npx tsx --test tests/barkod-kapsam.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";

const root = process.cwd();
const src = join(root, "src");

/** Okuyucu modüllerinin klasörleri (kökten) */
const OKUYUCU_KLASORLERI = ["src/lib/barkod", "src/components/barkod"];

/**
 * Okuyucu modüllerini içe aktarabilecek dosyalar (kökten, eğik çizgiyle). Mağaza sayımının kapısı (okuyucuEtkin) ve
 * ekranı (KP-48a); KP-49 kendi sayfalarını ekler
 */
const IZIN_LISTESI: readonly string[] = [
  "src/app/panel/magaza/sayim/kapi.tsx",
  "src/components/magaza/sayim-ekrani.tsx",
  // Ürünler'in arama kutusu ve Ürün bul (KP-23): yalnız mağazanın ürün ekranları (kafede menüde yok, sayfa boş durum çizer)
  "src/components/magaza/urun-arama.tsx",
  "src/components/magaza/urun-bul-ekrani.tsx",
  // Ürün formu (yeni ve düzenleme): formdayken okutulan kod Barkod alanına gider, odaktaki kutuya yazılıp formu kaydetmez
  "src/components/magaza/urun-formu.tsx",
];

function dosyalar(dir: string): string[] {
  return readdirSync(dir).flatMap((ad) => {
    const p = join(dir, ad);
    if (statSync(p).isDirectory()) return dosyalar(p);
    return /\.(tsx?|jsx?|mjs)$/.test(ad) ? [p] : [];
  });
}

const kok = (p: string) => relative(root, p).split(sep).join("/");
const okuyucuMu = (yol: string) => OKUYUCU_KLASORLERI.some((k) => yol === k || yol.startsWith(`${k}/`));

/** Dosyanın içe aktardığı yollar: import / export … from, yan etkili import, dinamik import() ve require() */
function iceAktarmalar(metin: string): string[] {
  const out = new Set<string>();
  for (const m of metin.matchAll(/(?:import|export)\s[^'"`;]*?from\s*["']([^"']+)["']/g)) out.add(m[1]);
  for (const m of metin.matchAll(/import\s*["']([^"']+)["']/g)) out.add(m[1]);
  for (const m of metin.matchAll(/(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g)) out.add(m[1]);
  return [...out];
}

/** İçe aktarma yolunu kökten yola çevirir (@/ ve göreli); paket adıysa null */
function coz(dosya: string, yol: string): string | null {
  if (yol.startsWith("@/")) return `src/${yol.slice(2)}`;
  if (yol.startsWith(".")) return kok(resolve(dirname(dosya), yol));
  return null;
}

test("iceAktarmalar: içe aktarma biçimlerini bulur", () => {
  const ornek = [
    'import { a } from "@/lib/barkod/algilayici";',
    "import type { B } from '../barkod/okutma';",
    'export { c } from "./x";',
    'import "@/components/barkod/okutma-kutusu";',
    'const d = await import("@/lib/barkod/bicim");',
    'const e = require("../lib/barkod");',
    "import {\n  f,\n  g,\n} from \"@/components/barkod/use-barkod-okuyucu\";",
  ].join("\n");
  assert.deepEqual(iceAktarmalar(ornek).sort(), [
    "../barkod/okutma",
    "../lib/barkod",
    "./x",
    "@/components/barkod/okutma-kutusu",
    "@/components/barkod/use-barkod-okuyucu",
    "@/lib/barkod/algilayici",
    "@/lib/barkod/bicim",
  ]);
});

test("okuyucu modüllerini yalnız izin listesindeki dosyalar içe aktarır (bugün hiçbiri: kafe sayfaları yüklemez)", () => {
  const bulgu: string[] = [];
  for (const f of dosyalar(src)) {
    const ad = kok(f);
    if (okuyucuMu(ad) || IZIN_LISTESI.includes(ad)) continue;
    for (const yol of iceAktarmalar(readFileSync(f, "utf8"))) {
      const hedef = coz(f, yol);
      if (hedef && okuyucuMu(hedef)) bulgu.push(`${ad} → ${yol}`);
    }
  }
  assert.deepEqual(bulgu, [], "okuyucu katmanını içe aktaran sayfa izin listesine (perakende ekranı) eklenmeli");
});

test("okuyucu modülleri var ve dışarıya yalnız kendi klasörlerinden ve ortak araçlardan bağlanır", () => {
  const modul = OKUYUCU_KLASORLERI.flatMap((k) => dosyalar(join(root, k)));
  assert.ok(modul.length >= 6, modul.map(kok).join(", "));
  // Saf çekirdek DOM'a, React'e ve Next'e bağlı değil
  for (const f of dosyalar(join(root, "src/lib/barkod"))) {
    const metin = readFileSync(f, "utf8");
    for (const yol of iceAktarmalar(metin)) assert.ok(yol.startsWith("."), `${kok(f)} → ${yol}: çekirdek yalnız göreli saf modül içe aktarır`);
    assert.doesNotMatch(metin, /\b(?:document|window|navigator)\./, kok(f));
    assert.doesNotMatch(metin, /^["']use client["']/m, kok(f));
  }
});

test("içerik güvenliği politikası değişmedi: WASM izni yok (kamera KP-47b'de)", () => {
  const csp = readFileSync(join(root, "src/lib/csp.ts"), "utf8");
  assert.doesNotMatch(csp, /wasm-unsafe-eval/);
});
