// Barkod okuyucu katmanı kafeye dokunmaz (KP-47a; docs/BARKOD.md › Yalnız perakende şubede): okuyucu modüllerini
// (src/lib/barkod, src/components/barkod) yalnız izin listesindeki dosyalar içe aktarabilir. Listede yalnız mağaza sayımı
// (KP-48a) var: Tuzla, Marina ve "Tümü"nün hiçbir ekranı okuyucuyu taşımaz (sayım ekranı yalnız perakende şubede açılır).
// Mal kabul (KP-49) kendi sayfalarını ekler; o sayfalar okuyucuyu yalnız okuyucuEtkin(şube) doğruyken açar.
// Kamerayla okutma (KP-47b) kamera düğmesiyle (KameraDugmesi; okutma kutusunun `kamera` seçeneği de onu çizer) açılır;
// kamera penceresi ve çoklu doldurucusu yalnız düğmeye basılınca (dinamik import) yüklenir. İçerik güvenliği politikasının WebAssembly izni (src/lib/csp.ts ›
// WASM_YOLLARI) tam olarak kamerayı açabilen sayfaların yollarındadır: bu test sayfaların içe aktarmalarından çıkarır.
//
// Çalıştırma: npx tsx --test tests/barkod-kapsam.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";

import { WASM_YOLLARI } from "../src/lib/csp";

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
  // Etiketler (KP-52): okutulan ürün etiketi basılacaklar listesine girer
  "src/components/magaza/etiket-listesi.tsx",
  // Etiket penceresi: açıkken okutulan kod altta kalan sayfaya gitmez, pencerede yazar (basılan ilk etiket denenir)
  "src/components/magaza/etiket-penceresi.tsx",
  // Ürün formu (yeni ve düzenleme): formdayken okutulan kod Barkod alanına gider, odaktaki kutuya yazılıp formu kaydetmez
  "src/components/magaza/urun-formu.tsx",
  // Uygulanmış sayımda raf notu düzeltme: pencere açıkken okutulan kod raf kutusuna yazılmaz
  "src/components/magaza/sayim-raf-notu.tsx",
  // Bölümler arası taşıma: okutulan ürünün taşınacak adedi bir artar
  "src/components/magaza/bolumler-arasi.tsx",
  // Barkodu düzelt penceresi: okutma ekranının içinde, yanlış kodun doğru ürünü okutulur (belgeye yazılmaz)
  "src/components/magaza/barkod-duzelt-penceresi.tsx",
  // Bölümler sayfaları: okutulan kod yazılan bölüm adına girmez
  "src/components/magaza/ad-okutmasi.ts",
  // Sayımları toplama: okutulan kod yutulur, sonundaki Enter odaktaki düğmeye basmaz
  "src/components/magaza/sayim-topla.tsx",
  // Bağlantı yokken açılan okutma sayfası: hangi okuyucunun saklanacağını seçer; yalnız okutma ekranından tembel yüklenir
  "src/components/magaza/okutma-kabugu-deposu.ts",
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

/** Değer içe aktarmaları (yalnız tür olanlar paketlenmez): durağan, yan etkili ve dinamik */
function degerAktarmalari(metin: string): string[] {
  const out = new Set<string>();
  for (const m of metin.matchAll(/^\s*(?:import|export)\s+(?!type\s)[^;]*?\sfrom\s+["']([^"']+)["']/gm)) out.add(m[1]);
  for (const m of metin.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) out.add(m[1]);
  for (const m of metin.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g)) out.add(m[1]);
  return [...out];
}

/** Kökten yolu dosyaya çözer (uzantı ya da index) */
function dosyaOf(yol: string): string | null {
  for (const c of [`${yol}.tsx`, `${yol}.ts`, `${yol}/index.tsx`, `${yol}/index.ts`, yol]) {
    try {
      if (statSync(join(root, c)).isFile()) return c;
    } catch {
      // yok
    }
  }
  return null;
}

/**
 * Kamerayı açabilen ekranlar: okutma kutusunu `kamera` düğmesiyle ya da kamera düğmesini (KameraDugmesi) kendisi çizen
 * dosyalar. Okuyucu klasörlerindeki bileşenler (kutunun kendisi düğmeyi çizer) yol değildir, ekranlar sayılır
 */
function kameraAcanlar(): string[] {
  return dosyalar(src)
    .map(kok)
    .filter((f) => !okuyucuMu(f))
    .filter((f) => {
      const metin = readFileSync(join(root, f), "utf8");
      return /<KameraDugmesi\b/.test(metin) || [...metin.matchAll(/<OkutmaKutusu\b[\s\S]*?\/>/g)].some((m) => /\skamera=/.test(m[0]));
    });
}

test("kamera yalnız izin listesindeki mağaza ekranlarında; WebAssembly izni tam olarak onları çizen sayfaların yollarında", () => {
  const acanlar = kameraAcanlar();
  assert.deepEqual(acanlar.sort(), [
    "src/components/magaza/barkod-duzelt-penceresi.tsx",
    "src/components/magaza/bolumler-arasi.tsx",
    "src/components/magaza/etiket-listesi.tsx",
    "src/components/magaza/sayim-ekrani.tsx",
    "src/components/magaza/urun-arama.tsx",
    "src/components/magaza/urun-bul-ekrani.tsx",
    "src/components/magaza/urun-formu.tsx",
  ]);
  for (const f of acanlar) assert.ok(IZIN_LISTESI.includes(f), `${f} izin listesinde değil`);
  // Her sayfanın (ve üstündeki yerleşimlerin) içe aktarma kapanışı
  const kapanis = new Map<string, boolean>();
  const ulasir = (f: string, yigin: Set<string>): boolean => {
    if (kapanis.has(f)) return kapanis.get(f)!;
    if (yigin.has(f)) return false;
    yigin.add(f);
    let var_ = acanlar.includes(f);
    for (const yol of degerAktarmalari(readFileSync(join(root, f), "utf8"))) {
      if (var_) break;
      const hedef = coz(join(root, f), yol);
      const d = hedef ? dosyaOf(hedef) : null;
      if (d && d.startsWith("src/")) var_ = ulasir(d, yigin);
    }
    yigin.delete(f);
    kapanis.set(f, var_);
    return var_;
  };
  const app = "src/app";
  const kameraliYollar: string[] = [];
  for (const f of dosyalar(join(root, app)).map(kok).filter((x) => x.endsWith("/page.tsx"))) {
    const klasor = dirname(f);
    const yerlesimler: string[] = [];
    for (let d = klasor; d.startsWith(app); d = dirname(d)) for (const ad of ["layout.tsx", "template.tsx"]) if (dosyaOf(`${d}/${ad}`)) yerlesimler.push(`${d}/${ad}`);
    if (![f, ...yerlesimler].some((x) => ulasir(x, new Set()))) continue;
    const parcalar = klasor
      .slice(app.length)
      .split("/")
      .filter((p) => p && !/^\(.*\)$/.test(p))
      .map((p) => (/^\[(\w+)\]$/.test(p) ? `:${p.slice(1, -1)}(\\d+)` : p));
    kameraliYollar.push(`/${parcalar.join("/")}`);
  }
  assert.deepEqual(kameraliYollar.sort(), WASM_YOLLARI.map((y) => y.source).sort(), "WASM_YOLLARI kamerayı açabilen sayfalarla aynı olmalı");
});

test("belgelerdeki izinli adres sayısı WASM_YOLLARI ile aynı: yeni sayfa eklenince eski sayı geride kalmaz", () => {
  const SAYILAR = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on", "on bir", "on iki"];
  const beklenen = SAYILAR[WASM_YOLLARI.length];
  assert.ok(beklenen, "SAYILAR listesini uzatın");
  // Dosya → sayının geçtiği yer sayısı (cümle değişip kalıp tutmaz olursa denetim sessizce boşa çıkmasın)
  const yerler: Record<string, number> = { "docs/BARKOD.md": 4, "docs/DEPLOY.md": 2, "src/lib/csp.ts": 1 };
  for (const [dosya, adet] of Object.entries(yerler)) {
    // Satır sonu ve yorum yıldızı cümleyi böler: tek boşluğa indir
    const metin = readFileSync(join(root, dosya), "utf8").replace(/\s*\n(?:\s*\*)?\s*/g, " ");
    const sayilar = [...metin.matchAll(/kamerayı açabilen ((?:on )?\p{L}+) mağaza (?:adres|sayfa)|\bbu ((?:on )?\p{L}+) adres kafe\b/giu)].map((m) => m[1] ?? m[2]);
    assert.deepEqual(sayilar, Array(adet).fill(beklenen), `${dosya}: izinli adres sayısı "${beklenen}" olmalı (belge değişince npm run asistan:bilgi)`);
  }
});

test("kamera penceresi ve çoklu doldurucu yalnız düğmeye basılınca yüklenir: kafe ve mağazanın ilk yükü değişmez", () => {
  const bulgu: string[] = [];
  for (const f of dosyalar(src)) {
    const ad = kok(f);
    const metin = readFileSync(f, "utf8");
    // `import type` derlemede silinir (okutma kutusu pencerenin prop tipini alır): yüke girmez
    for (const m of metin.matchAll(/^\s*(?:import|export)\s(?!type\s)[^;]*?from\s*["']([^"']+)["']/gm)) {
      if (m[1] === "barcode-detector" || m[1].startsWith("barcode-detector/")) bulgu.push(`${ad}: durağan ${m[1]}`);
      if (/kamera-okutma$/.test(m[1])) bulgu.push(`${ad}: durağan ${m[1]}`);
    }
    for (const m of metin.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g)) {
      if (m[1].startsWith("barcode-detector") && ad !== "src/components/barkod/kamera-okutma.tsx") bulgu.push(`${ad}: ${m[1]}`);
      // Pencereyi yalnız kamera düğmesi yükler (okutma kutusu da onu çizer)
      if (/kamera-okutma$/.test(m[1]) && ad !== "src/components/barkod/kamera-dugmesi.tsx") bulgu.push(`${ad}: ${m[1]}`);
    }
    // Pencerenin listesi ve tuş takımı yalnız pencerenin parçasında (değer içe aktarması yalnız pencereden)
    for (const yol of degerAktarmalari(metin)) {
      if (/kamera-(?:listesi|tuslari)$/.test(yol) && ad !== "src/components/barkod/kamera-okutma.tsx") bulgu.push(`${ad}: ${yol}`);
    }
  }
  assert.deepEqual(bulgu, []);
});
