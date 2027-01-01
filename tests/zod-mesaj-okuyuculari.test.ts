// Zod iletisini `attempt()` dışında okuyan kod (docs/DIL.md › Hatalar): kişiye gösteriliyorsa `cozHata` ya da `zodIletisi`
// (src/lib/dil/zod-iletisi.ts) ile kişinin diline çevrilir; Türkçe kalacaksa (kasaya giden kod, yapay zekâ aracının iletisi)
// aşağıdaki listede nedeni yazılıdır.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const KOK = join(__dirname, "..", "src");
/** dosya → [okuma sayısı, neden] */
const MUAF: Record<string, readonly [number, string]> = {
  "components/panel/scan-editor.tsx": [1, "zod değil: taramanın kendi sorun listesi"],
  "lib/weekly/items.ts": [1, "zod değil: haftalık özetin kendi sorun listesi"],
  "lib/asilpos/day.ts": [4, "kasanın gün paketi: alan adı kasaya kod olarak döner"],
  "lib/asilpos/stok-girisi.ts": [1, "kasaya alan adı döner"],
  "lib/asilpos/uzaktan-fiyat.ts": [1, "kasaya alan adı döner"],
  "lib/perakende/stok-kasa.ts": [1, "kasaya alan adı döner"],
  "lib/perakende/sayim-ucu.ts": [1, "telefonun ucuna alan adı döner"],
  "lib/perakende/katalog.ts": [1, "mağaza kataloğu: ekran hata tablosundan çevirir (urun-metin.ts › hataMetni)"],
  "lib/perakende/stok-belgesi.ts": [1, "mağaza belgesi: ekran hata tablosundan çevirir (urun-metin.ts › hataMetni)"],
  "lib/perakende/bolum-yerlesim.ts": [1, "bölüm adı: ekran hata tablosundan çevirir (depo-bolumu-metin.ts › depoBolumuHatasi)"],
  "lib/karaoke/desk.ts": [1, "karaoke ekranı henüz çevrilmedi"],
  "lib/site-menu/schema.ts": [1, "site menüsü ekranı henüz çevrilmedi"],
  "lib/site-orders/schema.ts": [1, "site siparişleri ekranı henüz çevrilmedi"],
  "lib/site-sales/schema.ts": [1, "site satışları ekranı henüz çevrilmedi"],
  "server/site-menu/push.ts": [1, "yalnız açıklama satırı: siteye giden istek"],
  "server/auth/step-up.ts": [1, "kişi görmez: iki sabit ayırt edilir, ileti UserError'dan gider"],
  "server/ai/run.ts": [1, "yapay zekâya geri verilen düzeltme isteği"],
  "server/asistan-ses/islem.ts": [1, "yalnız eksik alanı bulmak için okunur, kişi sorunun kendi metnini duyar (eksik.ts)"],
  "server/assistant-ops/plan.ts": [3, "asistanın aracına dönen ileti, kişi görmez"],
};

function* dosyalar(d: string): Generator<string> {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) yield* dosyalar(join(d, e.name));
    else if (/\.tsx?$/.test(e.name)) yield join(d, e.name);
  }
}

test("zod iletisini okuyan her satır çevirir ya da gerekçesiyle listededir", () => {
  const kalan: Record<string, number> = {};
  for (const yol of dosyalar(KOK)) {
    const ad = relative(KOK, yol);
    if (ad.startsWith("lib/dil/")) continue;
    const metin = readFileSync(yol, "utf8");
    if (!/issues\[0\]/.test(metin)) continue;
    const satirlar = metin.split("\n");
    satirlar.forEach((satir, i) => {
      if (!/issues\[0\]/.test(satir)) return;
      // Ya aynı satırda ya da hemen altındaki üç satırda çevrilir (ileti önce değişkene alınmışsa)
      if (satirlar.slice(i, i + 4).some((x) => /\b(?:cozHata|zodIletisi|ileti)\(/.test(x))) return;
      kalan[ad] = (kalan[ad] ?? 0) + 1;
    });
  }
  assert.deepEqual(kalan, Object.fromEntries(Object.entries(MUAF).map(([k, [n]]) => [k, n])));
  for (const [k, [, neden]] of Object.entries(MUAF)) assert.ok(neden.length > 10, k);
});
