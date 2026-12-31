// Kendi süresi (`maxDuration`) olan sayfa Vercel'de ayrı bir işlevdir: öteki sayfaların sıcak örneğini paylaşmaz, seyrek açıldığı için
// ilk açılışı soğuk başlangıca denk gelir (canlıda 2-3 sn, paylaşanlarda bir saniyenin altında). Süreyi yalnız gerçekten gereken sayfa
// taşır: çoğunda başlayan iş kesilmeye göre hesap yapar ("bundan eski iş yarıda kalmıştır"), süre uzarsa iki iş üst üste binebilir.
// Çalıştırma: npx tsx --test tests/sayfa-suresi.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const KOK = join(__dirname, "..", "src", "app");

const oku = (f: string) => readFileSync(join(KOK, f), "utf8");

/** Süresini koruyan sayfalar ve nedeni */
const SURELI: Record<string, string> = {
  "panel/ayarlar/page.tsx": "site eşitlemeleri ve yedek",
  "panel/hammaddeler/page.tsx": "faturayı yapay zekâyla okuma",
  "panel/parasut/page.tsx": "Paraşüt eşitlemesi ve önerileri",
  "panel/sayim/eldeki/page.tsx": "fatura kalemine yapay zekâ önerisi",
  "panel/tedarikciler/[cari]/page.tsx": "Paraşüt'ten geçmiş faturalar",
};

test("kendi süresini yalnız listedeki sayfalar taşır (60 saniye); öbürleri sıcak işlevi paylaşır", () => {
  const sureli = (readdirSync(KOK, { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /(^|\/)(page|layout)\.tsx?$/.test(f) && /^\s*export\b[^;]*\bmaxDuration\b/m.test(oku(f)));
  assert.deepEqual(sureli.sort(), Object.keys(SURELI).sort());
  // Yarıda kaldı sayılan süreler 70–120 saniye (yapay zekâ okuması, Paraşüt eşitlemesi): sayfanın süresi bunları aşmaz
  for (const f of sureli) assert.match(oku(f), /^export const maxDuration = 60;$/m, f);
});
