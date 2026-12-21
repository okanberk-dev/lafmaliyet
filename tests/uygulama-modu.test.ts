// Uygulama kipi (7 Aralık 2026): panel ana ekrana eklenince uygulama gibi açılır. iPhone / iPad'de her ekran boyuna
// açılış ekranı (beyaz boş kare yerine AsilPOS karosu), Chrome / Edge'de ikinci açılışta açık pencere öne gelir,
// ana ekrandan açıkken sayfa esnemez ve başta aşağı çekip bırakınca yenilenir (AppMode, iki rol; göstergede metin yok).
// Hesap'taki "Telefona uygulama olarak ekle" kartı yalnız yöneticide: personelin Hesap'ı aynı kalır (K19).
// Kabuk (AppMode), yükleme isteği (src/lib/app-mode.ts) ve Hesap'ın kartı kanca sahnesinde, sahte tarayıcıyla; kartın
// yalnız yöneticide çizildiği tests/uygulama-modu-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/uygulama-modu.test.ts

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { isValidElement, type ReactElement } from "react";

import manifest from "../src/app/manifest";
import { SPLASH_IMAGES, SPLASH_SCREENS, splashPath } from "../src/lib/app-splash";
import { cagrilar, canliKur, canliSifirla } from "./helpers/canli-sahnesi";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const require = createRequire(import.meta.url);

let AppMode: typeof import("../src/components/panel/app-mode").AppMode;
let InstallAppCard: typeof import("../src/app/panel/hesap/install-app").InstallAppCard;
let appMode: typeof import("../src/lib/app-mode");
before(async () => {
  canliKur();
  ({ AppMode } = await import("../src/components/panel/app-mode"));
  ({ InstallAppCard } = await import("../src/app/panel/hesap/install-app"));
  appMode = await import("../src/lib/app-mode");
});

/** Uygulama penceresi (`standalone`), dokunmatik ekran (`coarse`) ve açık pencereler (`dom`: bulunan seçiciler) */
function tarayici(o: { standalone?: boolean; coarse?: boolean; ua?: string; dokunma?: number; dom?: string[]; scrollY?: number } = {}) {
  const dom = new Set(o.dom ?? []);
  return sahteOrtam({
    window: {
      matchMedia: (q: string) => ({
        matches: q === "(display-mode: standalone)" ? Boolean(o.standalone) : q === "(pointer: coarse)" ? Boolean(o.coarse) : false,
        media: q,
        addEventListener() {},
        removeEventListener() {},
      }),
      scrollY: o.scrollY ?? 0,
    },
    document: {
      // Yalnız seçici listesinin öğelerine bakar: "dialog[open], [role='dialog']" listesinde biri bulunuyorsa
      querySelector: (sel: string) => (sel.split(",").some((x) => dom.has(x.trim())) ? {} : null),
    },
    navigator: { userAgent: o.ua ?? "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile", maxTouchPoints: o.dokunma ?? 5, vibrate: () => true },
  });
}

/** Parmak: sayfanın başında `dy` aşağı, `dx` yana çekip bırakır; dokunulan öğe `hedef`; `basinca` dokunduktan hemen sonra */
function cek(ortam: ReturnType<typeof tarayici>, dy: number, o: { dx?: number; hedef?: unknown; basinca?: () => void } = {}) {
  const olay = (tur: string, x: number, y: number) => {
    const e = new Event(tur);
    Object.defineProperty(e, "touches", { value: tur === "touchend" ? [] : [{ clientX: x, clientY: y }] });
    Object.defineProperty(e, "target", { value: o.hedef ?? { closest: () => null, parentElement: null, scrollTop: 0 } });
    ortam.window.dispatchEvent(e);
  };
  olay("touchstart", 50, 100);
  o.basinca?.();
  olay("touchmove", 50 + (o.dx ?? 0) / 2, 100 + dy / 2);
  olay("touchmove", 50 + (o.dx ?? 0), 100 + dy);
  olay("touchend", 0, 0);
}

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

test("açılış ekranları ve uygulama kabuğu panelin düzeninde", async () => {
  // Stil ve yazı tipi modülleri Next'in derlemesinde çözülür: burada boş
  require.extensions[".css"] = (m) => void (m.exports = {});
  const yazitipi = require.resolve("next/font/google");
  require.cache[yazitipi] = { id: yazitipi, filename: yazitipi, loaded: true, exports: new Proxy({}, { get: () => () => ({ variable: "", className: "" }) }) } as unknown as NodeJS.Module;
  const panel = await import("../src/app/panel/layout");
  const kok = await import("../src/app/layout");
  // Next alt düzende appleWebApp'i bütün değiştirir: kökteki üç ayar da yazılı
  assert.deepEqual(panel.metadata.appleWebApp, { capable: true, title: "Asil panel", statusBarStyle: "default", startupImage: SPLASH_IMAGES });
  // Konsol adresi açılış ekranı istemez (kök düzende değil)
  assert.deepEqual(kok.metadata.appleWebApp, { capable: true, title: "Asil panel", statusBarStyle: "default" });
  // Uygulama kabuğu panelin düzeninde (iki rol), bir kez
  const kabuk: ReactElement[] = [];
  const ara = (n: unknown) => {
    if (Array.isArray(n)) n.forEach(ara);
    else if (isValidElement(n)) {
      if (n.type === AppMode) kabuk.push(n);
      for (const v of Object.values(n.props as object)) ara(v);
    }
  };
  ara(panel.default({ children: null } as Parameters<typeof panel.default>[0]));
  assert.equal(kabuk.length, 1);
});

test("bildirim: ikinci açılışta açık pencere öne gelir, mağaza uygulaması önerilmez", () => {
  const m = manifest();
  assert.equal(m.display, "standalone");
  assert.deepEqual(m.launch_handler, { client_mode: ["navigate-existing", "auto"] });
  assert.equal(m.prefer_related_applications, false);
});

test("aşağı çekip yenileme yalnız uygulama penceresinde ve dokunmatikte; göstergede metin yok", () => {
  const yenilendi = () => cagrilar("router.refresh").length;
  const kabukta = (o: Parameters<typeof tarayici>[0], fn: (k: ReturnType<typeof sahne<object>>, ortam: ReturnType<typeof tarayici>) => void) => {
    const ortam = tarayici(o);
    canliSifirla();
    const k = sahne(AppMode, {});
    let kalkti = false;
    try {
      fn(k, ortam);
      k.kaldir();
      kalkti = true;
      assert.equal(ortam.acik(), 0, "kabuk kalkınca dinleyici kalmaz");
    } finally {
      if (!kalkti) k.kaldir();
      ortam.kaldir();
    }
  };
  // Tarayıcı sekmesi: hiçbir şey çizilmez, çekiş tarayıcının
  kabukta({ standalone: false, coarse: true }, (k, ortam) => {
    assert.equal(k.agac, null);
    cek(ortam, 200);
    assert.equal(yenilendi(), 0);
    assert.ok(!ortam.dinleyiciler.some((d) => d.tur.startsWith("touch")));
  });
  // Uygulama penceresi, dokunmatik: sayfanın başında yeterince (64 px sönümlü) çekip bırakınca sunucudan taze veri
  kabukta({ standalone: true, coarse: true }, (k, ortam) => {
    // Gösterge: ekran okuyucudan gizli, yalnız simge
    const gosterge = k.agac as ReactElement<Record<string, unknown>>;
    assert.equal(gosterge.props["aria-hidden"], "true");
    assert.equal(yazi(gosterge), "", "göstergede metin yok");
    assert.deepEqual(k.bul((e) => typeof e.type === "string" && e.type !== "div").map((e) => e.type), [], "yalnız simge");
    cek(ortam, 100);
    assert.equal(yenilendi(), 0, "kısa çekiş yenilemez");
    cek(ortam, 140, { dx: 200 });
    assert.equal(yenilendi(), 0, "yana kaydırma yenilemez");
    cek(ortam, 140);
    assert.equal(yenilendi(), 1);
    // Sayfa başında değil, yazı alanında ya da kendi içinde kayan alanda: çekiş onların
    ortam.window.scrollY = 30;
    cek(ortam, 140);
    // Aşağıdayken başlayan çekiş, sayfa başa varınca da yenilemez
    cek(ortam, 140, { basinca: () => void (ortam.window.scrollY = 0) });
    cek(ortam, 140, { hedef: { closest: (sel: string) => (sel.split(",").some((x) => x.trim() === "input") ? {} : null), parentElement: null, scrollTop: 0 } });
    const kutu = { closest: () => null, scrollTop: 0, parentElement: { scrollTop: 120, parentElement: null } };
    cek(ortam, 140, { hedef: kutu });
    assert.equal(yenilendi(), 1);
  });
  // Pencere, çekmece, palet açıkken çekiş onların
  for (const acik of ["dialog[open]", "[role='dialog']", "[data-no-pull]"]) {
    kabukta({ standalone: true, coarse: true, dom: [acik] }, (_, ortam) => {
      cek(ortam, 140);
      assert.equal(yenilendi(), 0, acik);
    });
  }
  // Fareli bilgisayarda uygulama penceresi: gösterge var, çekiş dinlenmez
  kabukta({ standalone: true, coarse: false }, (_, ortam) => {
    assert.ok(!ortam.dinleyiciler.some((d) => d.tur.startsWith("touch")));
  });
  // Uygulama penceresinde sayfa esnemez (tarayıcı sekmesinde dokunulmaz)
  assert.match(read("src/app/globals.css"), /@media \(display-mode: standalone\) \{\s*html \{\s*overscroll-behavior-y: none;/);
});

// "Telefona uygulama olarak ekle" kartı yalnız yöneticinin Hesap'ında (K19): tests/uygulama-modu-db.test.ts

test("Hesap'ın kartı: iPhone / iPad'de (kendini Mac diye tanıtan iPad dahil) Paylaş › Ana Ekrana Ekle adımları, ötekinde tarayıcı menüsü", () => {
  const durumlar: [string, string, number, RegExp][] = [
    ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1", 5, /Ana Ekrana Ekle/],
    ["iPadOS (Mac diye tanıtır, dokunmatik)", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", 5, /Ana Ekrana Ekle/],
    ["Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", 0, /Tarayıcının menüsünü açın/],
    ["Android", "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile", 5, /Tarayıcının menüsünü açın/],
  ];
  for (const [ne, ua, dokunma, beklenen] of durumlar) {
    const ortam = tarayici({ ua, dokunma });
    const kart = sahne(InstallAppCard, {});
    try {
      assert.match(yazi(kart.agac), beklenen, ne);
      assert.equal(kart.bul((e) => turAdi(e) === "Button").length, 0, `${ne}: yükleme düğmesi yok`);
    } finally {
      kart.kaldir();
      ortam.kaldir();
    }
  }
});

test("yükleme isteği kabukta yakalanır, kart sonradan açılsa da kullanılır; istek bir kez kullanılır", async () => {
  const ortam = tarayici({ standalone: false, coarse: true });
  canliSifirla();
  const kabuk = sahne(AppMode, {});
  try {
    let istendi = 0;
    let kabul: (v: { outcome: "accepted" | "dismissed" }) => void = () => {};
    const istek = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => void istendi++,
      userChoice: new Promise<{ outcome: "accepted" | "dismissed" }>((r) => (kabul = r)),
    });
    ortam.window.dispatchEvent(istek);
    assert.equal(istek.defaultPrevented, true, "tarayıcının kendi çubuğu yerine panelin kartı");
    assert.equal(appMode.installSnapshot().canPrompt, true);
    // Hesap'taki kart sonradan açılır: saklanan istekle tek dokunuşla yükleme
    const kart = sahne(InstallAppCard, {});
    const dugme = () => kart.bul((e) => turAdi(e) === "Button");
    assert.equal(dugme().length, 1);
    assert.match(yazi(dugme()[0]), /Uygulamayı yükle/);
    (dugme()[0].props.onClick as () => void)();
    assert.equal(istendi, 1);
    assert.equal(appMode.installSnapshot().canPrompt, false, "istek bir kez kullanılır");
    assert.equal(await appMode.promptInstall(), false, "ikinci kez açılmaz");
    assert.equal(istendi, 1);
    kabul({ outcome: "accepted" });
    await kart.bekle();
    assert.deepEqual(cagrilar("toast.success").map((a) => a[0]), ["Yüklendi: ana ekrandaki AsilPOS simgesinden açın"]);
    assert.equal(dugme().length, 0);
    kart.kaldir();
    // Yüklendi (appinstalled): kart rozetle söyler
    ortam.window.dispatchEvent(new Event("appinstalled"));
    const sonra = sahne(InstallAppCard, {});
    assert.match(yazi(sonra.agac), /Yüklendi: ana ekrandaki AsilPOS simgesinden açın/);
    sonra.kaldir();
  } finally {
    kabuk.kaldir();
    ortam.kaldir();
  }
  // Kabuk kalkınca dinleme biter
  assert.equal(ortam.acik(), 0);
});
