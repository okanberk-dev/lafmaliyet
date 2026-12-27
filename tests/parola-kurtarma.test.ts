// Asıl yöneticinin parola kurtarma kodları ve E-posta gönderimi kartı: saf parçalar ve kaynak taraması
// (src/server/auth/parola-kurtarma-kodu.ts, src/lib/parola-kodlari-metni.ts, src/lib/eposta-durumu.ts; veritabanı tarafı
// tests/parola-kurtarma-db.test.ts):
// - kod biçimi, ayrı tuz ve önek: iki adımlının kurtarma kodu parola kodu yerine geçmez; kişiye özel;
// - kod tek kullanımlık (listeden düşer), harf büyüklüğü ve tire fark etmez, biçimsiz kod tutmaz;
// - E-posta gönderimi kartı yalnız var / yok alır, adımları docs/DEPLOY.md ile aynı;
// - asıl yöneticinin e-posta kilidinin metni nedeni ve yolu söyler;
// - kurtarma eyleminin tek ret sözü, oturumsuz sayfa, değer yazdırmama.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { ASIL_EPOSTA_SABIT } from "../src/lib/asil-yonetici";
import { EPOSTA_ACMA_ADIMLARI, EPOSTA_KAPALIYKEN, epostaDurumu } from "../src/lib/eposta-durumu";
import { parolaKodlariMetni } from "../src/lib/parola-kodlari-metni";
import { hashRecoveryCode } from "../src/server/auth/totp";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;

// Kod modülü yalnız sunucuda (import "server-only"): test o paketi boş bir modülle taklit edip sonra yükler
let kodlar: typeof import("../src/server/auth/parola-kurtarma-kodu");
let KURTARMA_RET: string;
let PAROLA_KODU_ONEKI: string;
let PAROLA_KODU_SAYISI: number;
let parolaKodlariUret: (typeof kodlar)["parolaKodlariUret"];
let parolaKoduListesi: (typeof kodlar)["parolaKoduListesi"];
let parolaKodunuDus: (typeof kodlar)["parolaKodunuDus"];
let parolaKoduOzeti: (typeof kodlar)["parolaKoduOzeti"];
before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  kodlar = await import("../src/server/auth/parola-kurtarma-kodu");
  ({ KURTARMA_RET, PAROLA_KODU_ONEKI, PAROLA_KODU_SAYISI, parolaKodlariUret, parolaKoduListesi, parolaKodunuDus, parolaKoduOzeti } = kodlar);
});

test("kod modülü yalnız sunucuda", () => {
  assert.match(read("src/server/auth/parola-kurtarma-kodu.ts"), /^import "server-only";/);
});

test("kodlar: sekiz, iki adımlınınkiyle aynı biçim, hepsi farklı", () => {
  const codes = parolaKodlariUret();
  assert.equal(codes.length, PAROLA_KODU_SAYISI);
  assert.equal(PAROLA_KODU_SAYISI, 8);
  for (const c of codes) assert.match(c, /^[a-z0-9]{5}-[a-z0-9]{5}$/);
  assert.equal(new Set(codes).size, codes.length);
});

test("özet: kendi öneki, kişiye özel tuz, iki adımlının kurtarma kodu özetinden farklı", async () => {
  const [code] = parolaKodlariUret(1);
  const a = await parolaKoduOzeti(7, code);
  assert.ok(a.startsWith(PAROLA_KODU_ONEKI));
  assert.ok(!a.includes(code.replace("-", "")), "kod özette açık değil");
  assert.equal(await parolaKoduOzeti(7, code.toUpperCase().replace("-", " ")), a, "harf büyüklüğü ve ayraç fark etmez");
  assert.notEqual(await parolaKoduOzeti(8, code), a, "başka kişinin özeti farklı");
  const iki = await hashRecoveryCode(7, code);
  assert.notEqual(iki.slice(iki.indexOf("$") + 1), a.slice(PAROLA_KODU_ONEKI.length), "iki adımlının tuzuyla aynı değil");
});

test("kodu düşür: doğru kod listeden çıkar (tek kullanımlık); yanlış, başkasının, biçimsiz ya da iki adımlının kodu tutmaz", async () => {
  const codes = parolaKodlariUret(3);
  const hashes = await Promise.all(codes.map((c) => parolaKoduOzeti(5, c)));
  const kalan = await parolaKodunuDus(5, hashes, codes[1]);
  assert.deepEqual(kalan, [hashes[0], hashes[2]]);
  assert.equal(await parolaKodunuDus(5, kalan!, codes[1]), null, "aynı kod ikinci kez tutmaz");
  assert.deepEqual(await parolaKodunuDus(5, hashes, ` ${codes[0].toUpperCase()} `), [hashes[1], hashes[2]]);
  assert.equal(await parolaKodunuDus(6, hashes, codes[0]), null, "başka kişinin kimliğiyle tutmaz");
  assert.equal(await parolaKodunuDus(5, hashes, "abcde-fghjk"), null);
  assert.equal(await parolaKodunuDus(5, hashes, codes[0].slice(0, 7)), null, "eksik kod");
  assert.equal(await parolaKodunuDus(5, [], codes[0]), null, "kod yoksa");
  // İki adımlının kurtarma kodu (aynı biçim) parola kodu listesinde olsa bile özet tutmaz
  const iki = await hashRecoveryCode(5, codes[0]);
  assert.equal(await parolaKodunuDus(5, parolaKoduListesi([iki]), codes[0]), null);
  assert.equal(await parolaKodunuDus(5, [iki], codes[0]), null);
});

test("saklanan liste: yalnız öneki tutan metinler", () => {
  assert.deepEqual(parolaKoduListesi(null), []);
  assert.deepEqual(parolaKoduListesi("pk1$x"), []);
  assert.deepEqual(parolaKoduListesi(["pk1$a", "v2$b", 3, "pk1$c"]), ["pk1$a", "pk1$c"]);
});

test("indirilen metin: hesap, kodlar, nerede kullanılacağı", () => {
  const t = parolaKodlariMetni(["aaaaa-bbbbb", "ccccc-ddddd"], "asil@ornek.com");
  assert.match(t, /Hesap: asil@ornek\.com/);
  assert.match(t, /aaaaa-bbbbb\nccccc-ddddd/);
  assert.match(t, /Yönetim konsolunun giriş sayfasındaki "Parolamı unuttum"/);
  assert.match(t, /bir kez/);
});

test("E-posta gönderimi kartı: yalnız var / yok; kapalıyken ne çalışmaz; adımlar DEPLOY.md ile aynı", () => {
  const kapali = epostaDurumu({ anahtar: false, gonderen: false });
  assert.deepEqual([kapali.acik, kapali.etiket], [false, "Kapalı"]);
  assert.match(kapali.ozet, /RESEND_API_KEY tanımlı değil/);
  assert.match(kapali.gonderen, /EMAIL_FROM\): Ödemeler & hatırlatıcılar/);
  const acik = epostaDurumu({ anahtar: true, gonderen: true });
  assert.deepEqual([acik.acik, acik.etiket], [true, "Açık"]);
  assert.match(acik.gonderen, /tanımlı \(EMAIL_FROM\)/);
  assert.ok(EPOSTA_KAPALIYKEN.some((x) => /Parolamı unuttum/.test(x)));
  const adimlar = EPOSTA_ACMA_ADIMLARI.join("\n");
  for (const re of [/Resend hesabına/, /Domains: laffogato\.net/, /DNS kayıtlarını/, /API Keys/, /Settings › Environment Variables: Production için RESEND_API_KEY/, /L'Affogato Panel <bildirim@laffogato\.net>/, /Redeploy/]) {
    assert.match(adimlar, re);
  }
  const deploy = read("docs/DEPLOY.md");
  EPOSTA_ACMA_ADIMLARI.forEach((a, i) => assert.ok(deploy.includes(`${i + 1}. ${a}`), `DEPLOY.md'de adım ${i + 1}`));
  for (const x of EPOSTA_KAPALIYKEN) assert.ok(deploy.includes(`- ${x}`), `DEPLOY.md'de: ${x}`);
  // Kart değer okumaz: yalnız iki boolean alır; sayfa da değeri değil var / yok'u verir
  const sayfa = read("src/app/yonetim/(konsol)/yoneticiler/page.tsx");
  assert.match(sayfa, /<EpostaKarti anahtar=\{v\.emailConfigured\} gonderen=\{v\.emailFromSet\} \/>/);
  const veri = read("src/server/yonetici-hesaplari.ts");
  assert.match(veri, /emailFromSet: hasEmailFromEnv\(\)/);
  assert.match(read("src/server/notify/resend.ts"), /return Boolean\(process\.env\.EMAIL_FROM\?\.trim\(\)\);/);
});

test("asıl yöneticinin e-postası: kilidin metni nedeni ve yolu söyler; iki ekranda da kilitli", () => {
  assert.match(ASIL_EPOSTA_SABIT, /^Asıl yöneticinin e-postası buradan değişmez: asıl yönetici yetkisi bu adrese bağlıdır\./);
  assert.match(ASIL_EPOSTA_SABIT, /komut satırından/);
  assert.match(ASIL_EPOSTA_SABIT, /LADMIN_ANA_ADMIN/);
  assert.match(ASIL_EPOSTA_SABIT, /asıl yönetici işleri kapalı/);
  const kart = read("src/app/yonetim/(konsol)/yoneticiler/parola-kartlari.tsx");
  assert.match(kart, /id="hk-eposta" type="email" value=\{email\} readOnly/);
  assert.match(read("src/app/yonetim/(konsol)/yoneticiler/page.tsx"), /epostaKilidi=\{cozHata\(ASIL_EPOSTA_SABIT\)\}/);
  const dlg = read("src/app/yonetim/(konsol)/yoneticiler/yoneticiler-client.tsx");
  assert.match(dlg, /hint=\{u\.anaAdmin \? cozHata\(ASIL_EPOSTA_SABIT\) :/);
  assert.match(dlg, /readOnly=\{Boolean\(u\.anaAdmin\)\}/);
});

test("kurtarma eylemi: tek ret sözü, kod ve parola yazılmaz; oturumsuz sayfa; konsol girişi oraya gider", () => {
  const src = read("src/server/actions/yonetim-parola.ts");
  // Doğrulamadan sonraki her ret aynı söz ya da kilit / sınır sözü
  const sonra = src.slice(src.indexOf("const ip = clientIp"));
  const metinler = [...sonra.matchAll(/return fail\((.*)\);$/gm)].map((m) => m[1]);
  assert.ok(metinler.length >= 4);
  for (const m of metinler) assert.match(m, /^$|^TOO_MANY$|^lockedMessage\(|^h\.locked \? lockedMessage\(h\.locked\) : KURTARMA_RET$|^r\.locked \? lockedMessage\(r\.locked\) : KURTARMA_RET$/, m);
  assert.ok(!/logActivity\([^)]*(kod|password|ikinci)\b[^)]*\)/.test(src.replace(/"[^"]*"/g, '""')), "işlem geçmişine kod ya da parola gitmez");
  assert.match(KURTARMA_RET, /^Parola yenilenemedi\./);
  assert.match(src, /isAnaAdminEmail\(email\) \?/, "yalnız asıl yöneticinin adresi veritabanında aranır");
  assert.match(src, /charge\(user\.id, deviceId, true\)/, "girişle ortak, kademeli kilit");
  const giris = read("src/app/yonetim/giris/page.tsx");
  assert.match(giris, /parolaUnuttum=\{YONETIM_PAROLA\}/);
  assert.match(read("src/app/yonetim/giris/giris-form.tsx"), /Parolanız yenilendi, giriş yapın/);
  assert.match(read("src/app/giris/page.tsx"), /asilKurtarma=\{panelden\(YONETIM_PAROLA\)\}/);
  assert.match(read("src/app/giris/login-form.tsx"), /Asıl yöneticiyseniz:/);
  assert.match(read("src/app/giris/login-form.tsx"), /Kullanıcılar › Giriş bağlantısı/);
});
