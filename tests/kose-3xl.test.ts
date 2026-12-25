// Köşe kararı (docs/TASARIM.md §1 "Köşe rolü", 19 Aralık 2026):
// - rounded-3xl (20 px, kartla pencerenin arası) giriş ekranları dışında kullanılmaz: kart, bölüm ve kuyu rounded-card (18),
//   pencere ve alt sayfa rounded-modal (22);
// - giriş ekranları kendi dilindedir: kart authCard (20 px) ve ekranın yükleme iskeleti aynı köşede;
// - iskeletin (Skeleton) köşesi yerini tuttuğu gerçek öğeden: kontrol hap, kutu kart, kitte karşılığı olmayan varsayılan.
// src/components/akmanos sahibin kuralıyla dokunulmaz, taramaya girmez.
// Çalıştırma: npx tsx --test tests/kose-3xl.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

import { cn } from "../src/lib/utils";

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** src altındaki .ts/.tsx/.css dosyaları (akmanos hariç) */
function kaynaklar(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (p !== "src/components/akmanos") walk(p);
      } else if (/\.(tsx?|css)$/.test(e.name)) out.push(p);
    }
  };
  walk("src");
  return out;
}

/** Giriş dilindeki ekranlar: giriş, iki adımlı doğrulama kurulumu, davet, bağlan, konsolun girişi ve parola kurtarması */
const GIRIS_DILI = /^src\/app\/(giris|davet|baglan|yonetim\/giris|yonetim\/parola)\//;

const AUTH_CARD = /export const authCard = "[^"]*\brounded-3xl\b/;

test("rounded-3xl yalnız giriş ekranlarında; panelde ve ortak bileşenlerde yok", () => {
  const disarida: string[] = [];
  for (const f of kaynaklar()) {
    const satirlar = read(f).split("\n");
    satirlar.forEach((l, i) => {
      if (/\brounded(-[trblse]{1,2})?-3xl\b/.test(l) && !GIRIS_DILI.test(f)) disarida.push(`${relative(ROOT, join(ROOT, f))}:${i + 1}`);
    });
  }
  assert.deepEqual(disarida, [], "giriş ekranları dışında rounded-3xl");
  assert.match(read("src/app/giris/auth-ui.tsx"), AUTH_CARD, "giriş kartı kendi dilinde 20 px");
  // Token kalır: giriş kartı ve AkmanOS kullanır
  assert.match(read("src/app/globals.css"), /--radius-3xl: 1\.25rem;/);
});

test("giriş ekranlarının yükleme iskeleti kartın köşesinde", () => {
  for (const f of ["src/app/giris/page.tsx", "src/app/giris/iki-adim/page.tsx", "src/app/yonetim/giris/page.tsx", "src/app/davet/page.tsx", "src/app/baglan/page.tsx"]) {
    const s = read(f);
    const iskelet = s.match(/<Suspense fallback=\{<div aria-busy="true" aria-label="Yükleniyor" className="([^"]+)" \/>\}>/);
    assert.ok(iskelet, `${f}: iskelet`);
    assert.match(iskelet[1], /\brounded-3xl\b/, `${f}: kartla aynı köşe`);
    assert.doesNotMatch(iskelet[1], /\brounded-2xl\b/, f);
  }
});

test("pencere ve alt sayfa rounded-modal; bölüm, katlanır özet ve kuyu rounded-card", () => {
  const sheet = read("src/app/panel/hatirlaticilar/sheet.tsx");
  assert.match(sheet, /rounded-t-modal pb-\[env\(safe-area-inset-bottom\)\]/);
  assert.match(sheet, /sm:rounded-modal sm:pb-0/);
  assert.match(read("src/app/panel/urunler/filter-sheet.tsx"), /flex-col rounded-t-modal bg-surface/);
  assert.match(read("src/components/panel/scan-editor.tsx"), /sm:rounded-modal sm:shadow/);
  assert.match(read("src/components/ui/dialog.tsx"), /ortada `rounded-modal` \(22 px\) pencere/);
  // Ödemeler: E-posta bildirimleri ve Tüm hatırlatıcılar bölümü yanındaki liste kartıyla eş; özet dış kabın köşesinde
  for (const f of ["src/app/panel/hatirlaticilar/notifications-section.tsx", "src/app/panel/hatirlaticilar/all-reminders.tsx"]) {
    const s = read(f);
    assert.match(s, /rounded-card bg-panel/, f);
    assert.match(s, /<summary[^>]*\brounded-card\b/, `${f}: özet`);
  }
  // Kartın kenarına oturan katlanır bölüm: kap ve özet aynı köşede (yoksa özetin odak halkası temel kuralın 10 px'iyle
  // kartın köşesinden taşar)
  for (const [f, ozet] of [
    ["src/app/panel/personel/belgeler/docs-board.tsx", "\\{soz\\.ayrilanlarinBelgeleriKisiHatirlatilmaz"],
    ["src/app/panel/raporlar/kacak/page.tsx", "\\{soz\\.butunKalemler\\("],
    ["src/app/panel/raporlar/kacak/magaza.tsx", "\\{m\\.hepsi\\("],
  ]) {
    const s = read(f);
    const m = s.match(new RegExp(`<details className="([^"]+)">\\s*<summary className="([^"]+)">${ozet}`));
    assert.ok(m, `${f}: katlanır bölüm`);
    assert.match(m[1], /\brounded-card\b/, `${f}: kap`);
    assert.match(m[2], /\brounded-card\b/, `${f}: özet`);
  }
  // Hesabım'ın iki adımlı doğrulaması (panel): QR kuyusu ve kurtarma kodu kuyusu kart; giriş ekranındaki eşi kendi dilinde
  const tf = read("src/app/panel/hesap/two-factor.tsx");
  assert.match(tf, /gap-3 rounded-card bg-panel p-4/);
  assert.match(tf, /grid grid-cols-2 gap-2 rounded-card bg-panel p-4/);
  assert.match(read("src/app/giris/iki-adim/setup.tsx"), /authCard|rounded-lg/);
});

test("Skeleton varsayılanı rounded-xl; çağrıda verilen köşe onu ezer", () => {
  assert.match(read("src/components/ui/misc.tsx"), /cn\("animate-pulse rounded-xl bg-panel", className\)/);
  assert.equal(cn("animate-pulse rounded-xl bg-panel", "h-9 flex-1 rounded-full"), "animate-pulse bg-panel h-9 flex-1 rounded-full");
  assert.equal(cn("animate-pulse rounded-xl bg-panel", "h-32 rounded-card bg-surface/70"), "animate-pulse h-32 rounded-card bg-surface/70");
});

test("iskeletler yerini tuttuğu öğenin köşesinde", () => {
  const skel = (f: string) => [...read(f).matchAll(/<Skeleton (?:key=\{i\} )?className=(?:"([^"]+)"|\{`([^`]+)`\})/g)].map((m) => m[1] ?? m[2]);
  // Reçete defteri: arama alanı ve ambalaj anahtarı hap, kategori çipleri şeridi hap, reçete kartları kart
  assert.deepEqual(skel("src/app/panel/receteler/page.tsx"), ["h-9 flex-1 rounded-full", "h-9 w-28 rounded-full sm:w-40", "h-10 w-full max-w-xl rounded-full", "h-56 rounded-card"]);
  // Reçete kartı: başlık ikonu kitin CardHeader ikonu (rounded-full daire, ikon karosu değil) olduğu için hap; başlık yazısı,
  // malzeme karosu ve satırı kendi köşesinde; fiyat ve fire alanı, özet sekmesi hap; özet listesi ve alttaki kart kart
  assert.match(read("src/components/ui/card.tsx"), /flex size-9 shrink-0 items-center justify-center rounded-full bg-sunken/);
  assert.deepEqual(skel("src/app/panel/urunler/[id]/page.tsx"), [
    "size-9 rounded-full bg-surface",
    "h-9 w-56 bg-surface",
    "size-9 shrink-0 bg-surface",
    "h-11 flex-1 bg-surface/70",
    "h-56 rounded-card",
    "h-10 w-44 bg-surface",
    "h-52 rounded-card bg-surface",
    "h-9 rounded-full bg-surface",
    "h-9 rounded-full bg-surface",
    "h-10 rounded-full bg-surface",
    "h-32 rounded-card bg-surface/70",
  ]);
  // Ayarlar: tabletteki bölüm sekmeleri hap, bölüm kartları kart
  assert.deepEqual(skel("src/app/panel/ayarlar/page.tsx"), ["h-40 rounded-card max-sm:h-20", "h-10 w-28 shrink-0 rounded-full", "h-28 rounded-card max-sm:h-20", "${h} rounded-card max-sm:h-20"]);
  // Siteye bağlama penceresinin seçenek satırları (gerçekleri rounded-xl düğme) varsayılanda
  assert.deepEqual(skel("src/app/panel/urunler/site-link-dialog.tsx"), ["h-12 bg-surface/70"]);
  for (const f of ["src/app/panel/kullanicilar/page.tsx", "src/app/panel/hesap/page.tsx", "src/app/panel/ayarlar/asistan-gorusmeleri/page.tsx"]) {
    for (const c of skel(f)) assert.match(c, /\brounded-card\b/, `${f}: kart yerini tutan iskelet`);
  }
});
