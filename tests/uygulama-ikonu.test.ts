// Uygulama ikonu (7 Aralık 2026): panel AsilPOS'un ikonunu taşır (kasa deposu, AsilPOS Uzaktan'ın ikonları: gece
// karosunda noktalı "A", turuncu çizgi); müşterinin QR menüsü (/menu) kafenin L'Af ikonunda kalır. Next'in görüntü
// işleyicisi ikon dosyasının içindeki PNG'yi RGBA ister (RGB olunca derleme "The PNG is not in RGBA format" der ve
// her sayfa hata verir): bütün ikonlar RGBA. favicon.ico düz dosya (public/): src/app'te olsaydı Next onu her sayfaya,
// menüye de yazardı (favicon yalnız kökte tanımlanabilir); böyle her sayfa yalnız kendi ikonunu söyler.
// Çalıştırma: npx tsx --test tests/uygulama-ikonu.test.ts

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p));

/** PNG'nin boyu ve renk türü (6 = RGBA) */
function png(buf: Buffer): { w: number; h: number; colorType: number } {
  assert.equal(buf.subarray(1, 4).toString("latin1"), "PNG");
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), colorType: buf[25]! };
}

test("ikonlar RGBA PNG ve beklenen boyda", () => {
  const sizes: Record<string, number> = {
    "src/app/icon.png": 512,
    "src/app/apple-icon.png": 180,
    "public/icons/icon-192.png": 192,
    "public/icons/icon-512.png": 512,
    "public/icons/icon-maskable-512.png": 512,
    "src/app/menu/icon.png": 512,
    "src/app/menu/apple-icon.png": 192,
  };
  for (const [p, size] of Object.entries(sizes)) {
    const i = png(read(p));
    assert.deepEqual([i.w, i.h, i.colorType], [size, size, 6], p);
  }
});

test("favicon.ico düz dosya (menüye yazılmaz), her karesi RGBA PNG (16, 32, 48)", () => {
  const ico = read("public/favicon.ico");
  assert.equal(existsSync(join(root, "src/app/favicon.ico")), false, "kökteki favicon her sayfaya yazılır");
  assert.equal(ico.readUInt16LE(2), 1, "ICO türü");
  const n = ico.readUInt16LE(4);
  const seen: number[] = [];
  for (let k = 0; k < n; k++) {
    const e = 6 + k * 16;
    const len = ico.readUInt32LE(e + 8);
    const off = ico.readUInt32LE(e + 12);
    const i = png(ico.subarray(off, off + len));
    assert.equal(i.colorType, 6, `${i.w}px kare RGBA değil`);
    seen.push(i.w);
  }
  assert.deepEqual(seen, [16, 32, 48]);
});

test("bildirim maskable ikonu ayrı dosyadan, zemin AsilPOS'un sisi; QR menü kendi ikonunu söyler", () => {
  const manifest = read("src/app/manifest.ts").toString("utf8");
  assert.match(manifest, /\{ src: "\/icons\/icon-maskable-512\.png", sizes: "512x512", type: "image\/png", purpose: "maskable" \}/);
  assert.match(manifest, /background_color: "#fcfcfa",\n {4}theme_color: "#fcfcfa",/);
  assert.match(read("src/app/layout.tsx").toString("utf8"), /themeColor: "#fcfcfa",/);
  assert.match(read("src/app/menu/page.tsx").toString("utf8"), /İkon kafenin\n {2}\/\/ L'Af ikonu \(bu klasördeki icon\.png, apple-icon\.png\)/);
});
