// G2 güvenlik turunun kod payı (4 Aralık 2026), kaynak denetimleri. Kurulum kodunun davranışı veritabanıyla
// tests/kasa-acilis-db.test.ts › "kurulum kodu (G2)". Çalıştırma: npx tsx --test tests/guvenlik-turu.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

test("Paraşüt dönüşü: adresteki serbest metin ekranda gösterilmez; yalnız sabit neden kodu, ayrıntı işlem geçmişinde", () => {
  const route = read("src/app/panel/parasut/baglan/geri/route.ts");
  assert.doesNotMatch(route, /mesaj:/, "dönüş adresine metin yazılmaz");
  // Bağlanmayı başlatan uç da metin yazmaz; hatası işlem geçmişine
  const start = read("src/app/panel/parasut/baglan/route.ts");
  assert.doesNotMatch(start, /mesaj:/);
  assert.match(start, /logActivity\(user, "Paraşüt hesabı bağlanmadı"/);
  // Doğrulanmamış dönüşün açıklaması işlem geçmişine yazılmaz; hata kodu biçimiyle
  assert.doesNotMatch(route, /error_description/);
  assert.match(route, /\/\^\[a-z_\]\{1,40\}\$\/\.test\(error\)/);
  assert.match(route, /back\(\{ baglanti: "hata", neden: error === "access_denied" \? "red" : "parasut" \}\)/);
  assert.match(route, /logActivity\(user, "Paraşüt hesabı bağlanmadı"/);
  const client = read("src/app/panel/parasut/parasut-client.tsx");
  assert.doesNotMatch(client, /search\.get\("mesaj"\)/);
  assert.match(client, /toast\.error\(connectFailText\(connectReason\)\)/);
});

test("kurulum kodu: kurulu şubede yalnız aynı kasa; kasa açılışı bekleyen kodları iptal eder", () => {
  const kurulum = read("src/server/asilpos/kurulum.ts");
  assert.match(kurulum, /\(await loadKasaDurumu\(pending\.branchId, db, now\)\)\.durum === "kurulu"/);
  // Yalnız kurulumdan önce verilmiş kod; sonra verilen yerine geçirme kodu (confirmReplace) çalışır
  assert.match(kurulum, /const oncedenVerilmis = Number\.isFinite\(kuruldu\) && pending\.createdAt\.getTime\(\) <= kuruldu;/);
  assert.match(kurulum, /return \{ status: 410, body: \{ ok: false, error: kuruluHatasi\(pending\.name\), kod: "zaten_kurulu" \} \};/);
  // Denetim kodu tüketmeden önce
  assert.ok(kurulum.indexOf('kod: "zaten_kurulu"') < kurulum.indexOf(".set({ usedAt: now })"));
  const acilis = read("src/server/asilpos/acilis.ts");
  assert.match(acilis, /const k = await ensurePosKey\(tx, branch\.id, "kasa açılışı"\);[\s\S]{0,300}await revokePendingInstalls\(tx, branch\.id, now\);/);
});
