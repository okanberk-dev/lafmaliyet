// Mühürlü veritabanı adresini yeniden mühürleyen betik (scripts/adres-muhurle.ts): AUTH_SECRET değişince ve panel veritabanının
// sunucusuna taşınınca. Adres ve parola çıktıda, hatada hiç görünmez.
// Çalıştırma: npx tsx --test tests/adres-muhurle.test.ts

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";

import { yenidenMuhurle } from "../scripts/adres-muhurle";
import { muhurle, MuhurHatasi, panelAnahtari } from "../src/lib/muhurlu-kutu";
import { sslOption } from "../src/server/db";
import { panelAdresi } from "../src/server/db/adres";

const KOK = join(__dirname, "..");
const ESKI = "deneme-icin-uydurma-en-az-otuz-iki-karakter-0123456789";
const YENI = "baska-uydurma-gizli-en-az-otuz-iki-karakter-9876543210";
const PAROLA = "uydurma%2Fparola%40yeni";
const ADRES = `postgres://panel:${PAROLA}@veri.deneme.test:443/panel?sslmode=verify-full`;
const KUTU = muhurle(panelAnahtari(ESKI).acik, "yeni-adres", ADRES);
const GIZLILER = [PAROLA, decodeURIComponent(PAROLA), "veri.deneme.test", ESKI, YENI];

const ac = (kutu: string, gizli: string) => panelAdresi({ PANEL_DATABASE_URL_SIFRELI: kutu, AUTH_SECRET: gizli });

test("AUTH_SECRET değişince: yeni kutu aynı adresi yalnız yeni gizliyle açar", () => {
  const kutu = yenidenMuhurle({ PANEL_DATABASE_URL_SIFRELI: KUTU, ESKI_AUTH_SECRET: ESKI, YENI_AUTH_SECRET: YENI });
  assert.deepEqual(ac(kutu, YENI), { url: ADRES, yer: "yeni" });
  assert.throws(() => ac(kutu, ESKI), /açılamadı/);
});

test("panel veritabanının sunucusuna taşınınca: yalnız sunucu ve bağlantı biçimi değişir, parola aynen kalır", () => {
  const kutu = yenidenMuhurle({ PANEL_DATABASE_URL_SIFRELI: KUTU, AUTH_SECRET: ESKI, IC_SUNUCU: "veri-ic:5432" });
  const adres = ac(kutu, ESKI)?.url;
  assert.equal(adres, `postgres://panel:${PAROLA}@veri-ic:5432/panel?sslmode=disable`);
  assert.equal(sslOption(adres!), false, "iç ağda TLS istenmez: veritabanı kapsayıcısı TLS konuşmuyor");
  const ikisi = yenidenMuhurle({ PANEL_DATABASE_URL_SIFRELI: KUTU, ESKI_AUTH_SECRET: ESKI, YENI_AUTH_SECRET: YENI, IC_SUNUCU: "veri-ic:5432" });
  assert.equal(ac(ikisi, YENI)?.url, adres);
});

test("eksik ya da yanlış değerde kutu çıkmaz; neden yazılır, gizli yazılmaz", () => {
  const eski = { DATABASE_URL: "postgres://eskikisi:eski-uydurma@eski.deneme.test/eskidb" };
  for (const [ad, ortam, ileti] of [
    ["değişen yok", { PANEL_DATABASE_URL_SIFRELI: KUTU, AUTH_SECRET: ESKI }, /Değişecek bir şey yok/],
    ["kutu yok, Neon'un adresi var", { ...eski, ESKI_AUTH_SECRET: ESKI, YENI_AUTH_SECRET: YENI }, /PANEL_DATABASE_URL_SIFRELI verilmedi/],
    ["eski gizli yanlış", { PANEL_DATABASE_URL_SIFRELI: KUTU, ESKI_AUTH_SECRET: YENI, YENI_AUTH_SECRET: `${YENI}x` }, /açılamadı/],
    ["yeni gizli kısa", { PANEL_DATABASE_URL_SIFRELI: KUTU, ESKI_AUTH_SECRET: ESKI, YENI_AUTH_SECRET: "kisa" }, /32 karakterden kısa/],
    ["kullanıcı başka", { PANEL_DATABASE_URL_SIFRELI: muhurle(panelAnahtari(ESKI).acik, "yeni-adres", ADRES.replace("//panel:", "//tasima:")), ESKI_AUTH_SECRET: ESKI, YENI_AUTH_SECRET: YENI }, /yalnız panel kullanıcısı ve panel veritabanı/],
    ["veritabanı başka", { PANEL_DATABASE_URL_SIFRELI: muhurle(panelAnahtari(ESKI).acik, "yeni-adres", ADRES.replace("/panel?", "/baska?")), AUTH_SECRET: ESKI, IC_SUNUCU: "veri-ic:5432" }, /yalnız panel kullanıcısı ve panel veritabanı/],
    ["iç ad bozuk", { PANEL_DATABASE_URL_SIFRELI: KUTU, AUTH_SECRET: ESKI, IC_SUNUCU: "veri-ic" }, /IC_SUNUCU anlaşılmadı/],
    ["iç ada adres yazılmış", { PANEL_DATABASE_URL_SIFRELI: KUTU, AUTH_SECRET: ESKI, IC_SUNUCU: "x@veri-ic:5432" }, /IC_SUNUCU anlaşılmadı/],
  ] as const) {
    assert.throws(() => yenidenMuhurle(ortam), (e: unknown) => {
      assert.ok(e instanceof Error);
      assert.match(e.message, ileti, ad);
      assert.equal([...GIZLILER, "eski-uydurma", "eski.deneme.test"].filter((g) => e.message.includes(g)).length, 0, `${ad}: hata gizli taşıyor`);
      return true;
    }, ad);
  }
  assert.throws(() => yenidenMuhurle({}), MuhurHatasi);
});

test("komut olarak: yalnız kutuyu yazar", () => {
  const { DATABASE_URL: _a, PANEL_DATABASE_URL: _b, PANEL_DATABASE_URL_SIFRELI: _c, AUTH_SECRET: _d, ...temiz } = process.env;
  void [_a, _b, _c, _d];
  const kos = (ek: Record<string, string>) => spawnSync(process.execPath, ["--import", "tsx", "scripts/adres-muhurle.ts"], { cwd: KOK, encoding: "utf8", env: { ...temiz, NODE_ENV: "development", ...ek }, timeout: 60_000 });
  const iyi = kos({ PANEL_DATABASE_URL_SIFRELI: KUTU, ESKI_AUTH_SECRET: ESKI, YENI_AUTH_SECRET: YENI });
  assert.equal(iyi.status, 0);
  assert.deepEqual(ac(iyi.stdout.trim().split("\n").at(-1)!, YENI), { url: ADRES, yer: "yeni" });
  const kotu = kos({ PANEL_DATABASE_URL_SIFRELI: KUTU, ESKI_AUTH_SECRET: YENI, YENI_AUTH_SECRET: `${YENI}x` });
  assert.equal(kotu.status, 1);
  assert.match(kotu.stderr, /^Mühürlenemedi: .*açılamadı/);
  const cikti = iyi.stdout + iyi.stderr + kotu.stdout + kotu.stderr;
  assert.equal(GIZLILER.filter((g) => cikti.includes(g)).length, 0, "çıktı gizli taşıyor");
});
