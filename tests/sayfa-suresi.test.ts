// Kendi süresi (`maxDuration`) olan sayfa Vercel'de ayrı bir işlevdir: öteki sayfaların sıcak örneğini paylaşmaz, seyrek açıldığı için
// ilk açılışı soğuk başlangıca denk gelir (canlıda 2-3 sn, paylaşanlarda bir saniyenin altında). Süreyi yalnız gerçekten gereken sayfa
// taşır: orada başlayan iş kesilmeye göre hesap yapar ("bundan eski iş yarıda kalmıştır"), süre uzarsa iki iş üst üste binebilir.
// Çalıştırma: npx tsx --test tests/sayfa-suresi.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const KOK = join(__dirname, "..", "src", "app", "panel");

/** Süresini koruyan sayfalar ve nedeni */
const SURELI: Record<string, string> = {
  "ayarlar/page.tsx": "Paraşüt eşitlemesi",
  "hammaddeler/page.tsx": "faturayı yapay zekâyla okuma",
  "parasut/page.tsx": "Paraşüt eşitlemesi ve önerileri",
  "sayim/eldeki/page.tsx": "fatura kalemine yapay zekâ önerisi",
  "tedarikciler/[cari]/page.tsx": "Paraşüt'ten geçmiş faturalar",
};

test("kendi süresini yalnız kesilmeye göre hesap yapan sayfalar taşır; öbürleri sıcak işlevi paylaşır", () => {
  const sureli = (readdirSync(KOK, { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => /(^|\/)(page|layout)\.tsx$/.test(f) && /^export const maxDuration\b/m.test(readFileSync(join(KOK, f), "utf8")));
  assert.deepEqual(sureli.sort(), Object.keys(SURELI).sort());
});
