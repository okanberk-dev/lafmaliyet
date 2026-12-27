// Panelin yardımcı metinleri sade (sahibin isteği 24.11.2026: "sitedeki gereksiz olan bilgileri de temizle"; site =
// ladmin paneli): kurulumu çoktan bitmiş bağlantıların geliştirici talimatı (ortam değişkeni, Vercel menüsü, belge yolu)
// her zaman görünen ⓘ'lerde durmaz; kurulmamış bağlantının kendi durum satırı talimatı yine verir. Yardım'ın kendi
// içerik testleri tests/yardim.test.ts ve tests/yardim-personel.test.ts'te.
// Çalıştırma: npx tsx --test tests/sade-metinler.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { turkceKaynak } from "./helpers/turkce-kaynak";
import { asilposKartMetin } from "../src/app/panel/ayarlar/asilpos-metin";
import { ayarlarMetin } from "../src/app/panel/ayarlar/sayfa-metin";
import { yedekIndirMetin } from "../src/app/panel/ayarlar/yedek-metin";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
/** Yorumlar atılır: belge yolu kodun açıklamasında kalabilir, ekranda değil */
const code = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

test("Ayarlar › AsilPOS (kasa): anahtar talimatı yok; geçiş günü seçildikten sonra 'Eski kasa sayılır' cümlesi yok", () => {
  const card = code("src/app/panel/ayarlar/asilpos-card.tsx");
  for (const p of [card, code("src/app/panel/ayarlar/asilpos-metin.ts")]) assert.doesNotMatch(p, /LAFMALIYET_SYNC_SECRET|Açılış sırası|docs\/ASILPOS\.md/);
  assert.match(card, /anySwitch\s*\?\s*m\.aciklama :/);
  assert.equal(asilposKartMetin.tr.aciklama, "Kafenin kasası AsilPOS her iş gününü kapanışta buraya gönderir.");
});

test("Ayarlar › laffogato.net ve Yedek: bağlıyken imza ve belge yolu anlatılmaz", () => {
  for (const p of ["src/app/panel/ayarlar/page.tsx", "src/app/panel/ayarlar/sayfa-metin.ts"]) {
    const page = code(p);
    assert.doesNotMatch(page, /imzalı ping|dört bağlantı: aynı anahtar/, p);
    assert.doesNotMatch(page, /docs\/YEDEK\.md/, p);
  }
  assert.doesNotMatch(code("src/app/panel/ayarlar/backup-client.tsx"), /docs\/YEDEK\.md/);
});

test("Karaoke ve Site menüsü: eşitlemenin iç işleyişi (imzalı ping, sorgu sıklığı) ekranda anlatılmaz", () => {
  for (const p of ["src/app/panel/karaoke/karaoke-admin.tsx", "src/app/panel/urunler/site/site-menu-matching.tsx"]) {
    const src = code(p);
    assert.doesNotMatch(src, /imzalı bir ping|Sürekli sorgu yapılmaz|en çok beş dakikada/, p);
  }
});

test("Ayarlar › laffogato.net bağlıyken açıklama özeti tekrarlamaz; menü iki yönlü", () => {
  assert.match(code("src/app/panel/ayarlar/page.tsx"), /description=\{configured \? m\.aciklama : m\.aciklamaKurulmadi\}/);
  assert.doesNotMatch(code("src/app/panel/ayarlar/sayfa-metin.ts"), /Karaoke rezervasyonları, menü, uygulama siparişleri ve online satışlar siteden kendiliğinden gelir/);
  assert.match(ayarlarMetin.tr.site.aciklama, /panelde değişen menü fiyatı siteye yazılır/);
});

test("Yedek: belgeli yedek panelden inemeyecek kadar büyükse ne yapılacağı yazılı (belge yolu değil)", () => {
  // Söz katalogda, iki dilde; kart ve eylem onu yazar
  assert.match(code("src/app/panel/ayarlar/backup-client.tsx"), /m\.belgeSigmaz\(documentsTooBigText\(/);
  const action = code("src/server/actions/backup.ts");
  assert.doesNotMatch(action + code("src/app/panel/ayarlar/yedek-metin.ts"), /docs\/YEDEK\.md/);
  assert.match(action, /m\.hata\.belgeSigmaz|\.belgeSigmaz\(documentsTooBigText\(/);
  assert.match(yedekIndirMetin.tr.belgeSigmaz(""), /belgeli yedeği geliştiriciden isteyin/);
  assert.match(yedekIndirMetin.tr.hata.belgeSigmaz(""), /geliştiriciden isteyin/);
});

test("Yönetim konsolu › Yeni şube (sihirbaz): ekranda geliştirici dili ve uzun tire yok; davet gitmediği söylenir", () => {
  for (const p of ["src/components/sube-sihirbazi/sube-sihirbazi.tsx", "src/components/sube-sihirbazi/sihirbaz-metin.ts", "src/lib/sube-sihirbazi.ts", "src/lib/sube-sihirbazi-metin.ts", "src/lib/sube-acma-metin.ts", "src/lib/sube-tipi-metin.ts", "src/app/yonetim/(konsol)/yeni-sube/page.tsx"]) {
    const src = code(p);
    assert.doesNotMatch(src, /docs\/|createBranch\(|LAFMALIYET_|Vercel|ladmin|lafmaliyet/, p);
    assert.doesNotMatch(src, /[–—]/, p);
  }
  const sihirbaz = turkceKaynak("src/components/sube-sihirbazi/sube-sihirbazi.tsx");
  // Franchise: davet gönderilmez, hesap açılmaz (sayfada söylenir)
  assert.ok(sihirbaz.includes('title="Sahibe davet gönderilmez"'));
  // "Sırada" özellikler seçilir, notuyla
  assert.ok(sihirbaz.includes("Kasaya eklenince açılır"));
  // Perakendede "Barista" yerine "Kasiyer" (saklanan rol aynı: kasiyer)
  assert.match(sihirbaz, /etiket=\{personelEtiketi\(t\.tip, rol\)\}/);
});
