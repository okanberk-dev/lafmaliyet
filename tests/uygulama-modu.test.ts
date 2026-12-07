// Uygulama kipi (7 Aralık 2026): panel ana ekrana eklenince uygulama gibi açılır. iPhone / iPad'de her ekran boyuna
// açılış ekranı (beyaz boş kare yerine AsilPOS karosu), Chrome / Edge'de ikinci açılışta açık pencere öne gelir,
// ana ekrandan açıkken sayfa esnemez ve başta aşağı çekip bırakınca yenilenir (AppMode, iki rol; göstergede metin yok).
// Hesap'taki "Telefona uygulama olarak ekle" kartı yalnız yöneticide: personelin Hesap'ı aynı kalır (K19).
// Çalıştırma: npx tsx --test tests/uygulama-modu.test.ts

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import manifest from "../src/app/manifest";
import { SPLASH_IMAGES, SPLASH_SCREENS, splashPath } from "../src/lib/app-splash";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("her açılış ekranının görüntüsü var, boyu ekranın piksel boyu", () => {
  assert.equal(SPLASH_SCREENS.length, 18);
  for (const s of SPLASH_SCREENS) {
    const file = join(root, "public", splashPath(s));
    assert.ok(existsSync(file), file);
    const buf = readFileSync(file);
    assert.equal(buf.subarray(1, 4).toString("latin1"), "PNG");
    assert.deepEqual([buf.readUInt32BE(16), buf.readUInt32BE(20)], [s[0] * s[2], s[1] * s[2]], file);
    // Küçük tutulur (paletli PNG): ana ekrana eklerken 18 görüntü birden iner
    assert.ok(buf.length < 32_000, `${file} ${buf.length} bayt`);
  }
  // Aynı ekran iki kez yok (iOS ilk eşleşeni alır)
  assert.equal(new Set(SPLASH_IMAGES.map((i) => i.media)).size, SPLASH_IMAGES.length);
  assert.match(SPLASH_IMAGES[0]!.media, /^\(device-width: 440px\) and \(device-height: 956px\) and \(-webkit-device-pixel-ratio: 3\) and \(orientation: portrait\)$/);
});

test("açılış ekranları ve uygulama kabuğu panelin düzeninde", () => {
  const src = read("src/app/panel/layout.tsx");
  // Next alt düzende appleWebApp'i bütün değiştirir: kökteki üç ayar da yazılı
  assert.match(src, /appleWebApp: \{ capable: true, title: "Asil panel", statusBarStyle: "default", startupImage: SPLASH_IMAGES \}/);
  assert.match(read("src/app/layout.tsx"), /appleWebApp: \{ capable: true, title: "Asil panel", statusBarStyle: "default" \}/);
  assert.match(src, /<AppMode \/>/);
  // Konsol adresi açılış ekranı istemez (kök düzende değil)
  assert.doesNotMatch(read("src/app/layout.tsx"), /startupImage/);
});

test("bildirim: ikinci açılışta açık pencere öne gelir, mağaza uygulaması önerilmez", () => {
  const m = manifest();
  assert.equal(m.display, "standalone");
  assert.deepEqual(m.launch_handler, { client_mode: ["navigate-existing", "auto"] });
  assert.equal(m.prefer_related_applications, false);
});

test("aşağı çekip yenileme yalnız uygulama penceresinde ve dokunmatikte; göstergede metin yok", () => {
  const src = read("src/components/panel/app-mode.tsx");
  assert.match(src, /if \(!active\) return null;/);
  assert.match(src, /matchMedia\("\(pointer: coarse\)"\)/);
  // Pencere, çekmece, palet açıkken ve kendi içinde kayan alanda çekiş onların
  assert.match(src, /dialog\[open\], \[role='dialog'\], \[data-no-pull\]/);
  assert.match(src, /startRefresh\(\(\) => router\.refresh\(\)\)/);
  // Gösterge: aria-hidden, yalnız simge (JSX'te düz metin yok)
  assert.match(src, /aria-hidden="true"/);
  const jsx = src.slice(src.indexOf("if (!active) return null;"));
  assert.doesNotMatch(jsx, />\s*[A-Za-zÇĞİÖŞÜçğıöşü]{2,}[^<{]*</);
  // Uygulama penceresinde sayfa esnemez (tarayıcı sekmesinde dokunulmaz)
  assert.match(read("src/app/globals.css"), /@media \(display-mode: standalone\) \{\s*html \{\s*overscroll-behavior-y: none;/);
});

test("Telefona uygulama olarak ekle kartı yalnız yöneticide (K19)", () => {
  const src = read("src/app/panel/hesap/page.tsx");
  assert.match(src, /\{user\.role === "admin" \? \(\s*<Card id="uygulama"[^>]*>\s*<InstallAppCard \/>/);
  assert.equal(src.match(/<InstallAppCard/g)?.length, 1);
  const card = read("src/app/panel/hesap/install-app.tsx");
  // iPhone / iPad'de yükleme isteği yok: Paylaş › Ana Ekrana Ekle adımları
  assert.match(card, /state\.platform === "ios"/);
  assert.match(card, /Ana Ekrana Ekle/);
  assert.match(card, /promptInstall\(\)/);
});

test("yükleme isteği kabukta yakalanır, kart sonradan açılsa da kullanılır", () => {
  const src = read("src/lib/app-mode.ts");
  assert.match(src, /window\.addEventListener\("beforeinstallprompt", onPrompt\)/);
  assert.match(src, /e\.preventDefault\(\);\s*deferred = e as InstallPromptEvent;/);
  // İstek bir kez kullanılır
  assert.match(src, /deferred = null;\s*refresh\(\);\s*await e\.prompt\(\);/);
  // iPadOS kendini Mac diye tanıtır
  assert.match(src, /\/Macintosh\/\.test\(ua\) && navigator\.maxTouchPoints > 1/);
});
