// Yönetim konsolunun güvenlik sıkılaştırması (10 Aralık 2026; docs/planlar/yonetim-konsolu.md › Güvenlik): kademeli
// hesap kilidi ve kilit e-postası (F1), konsol oturumunun 12 saatlik mutlak süresi (F2), parola onayı isteyen konsol
// işleri (F3), konsol yanıtının önbelleği (F4), oturumsuz ziyaretçinin yönlendirmesi (F5), iki adımlıyı kapatmanın
// ikinci adımı (F7) ve konsolda isteğe bağlı iki adımlı. Saf: veritabanı yok; veritabanlı kısım
// tests/konsol-guvenlik-db.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { SignJWT } from "jose";
import { NextRequest } from "next/server";

import { KILIT_EPOSTA_ARALIK_DK, KILIT_KADEMELERI_DK, KILIT_SERI_SAAT, kalanSureMetni, kilitDakikasi, kilitSuresiMetni } from "../src/lib/giris-kilidi";
import { needsStepUp, stepUpWhat } from "../src/lib/step-up";
import { konsolOturumYolu, YONETIM_GIRIS, YONETIM_OTURUM_BITTI, YONETIM_PAROLA } from "../src/lib/yonetim-host";
import { proxy } from "../src/proxy";
import { expiredLoginQuery, signYonetim, verifyYonetim, YONETIM_COOKIE, YONETIM_SAAT } from "../src/server/auth/session";

const ROOT = join(__dirname, "..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
/** Dışa verilen işlevin gövdesi (bir sonraki dışa verilen bildirime kadar) */
function body(src: string, fn: string): string {
  const start = src.indexOf(`export async function ${fn}(`);
  assert.ok(start >= 0, `${fn} bulunamadı`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

// ---------------------------------------------------------------- F1

test("kademeli kilit: 15 dakika, 1 saat, 6 saat; sonra 6 saatte kalır; seri 24 saatte sıfırlanır; e-posta saatte en çok bir", () => {
  assert.deepEqual(KILIT_KADEMELERI_DK, [15, 60, 360]);
  assert.deepEqual([1, 2, 3, 4, 9].map(kilitDakikasi), [15, 60, 360, 360, 360]);
  assert.equal(kilitDakikasi(0), 15, "seri yoksa ilk kademe");
  assert.equal(KILIT_SERI_SAAT, 24);
  assert.equal(KILIT_EPOSTA_ARALIK_DK, 60);
  assert.deepEqual([15, 60, 360].map(kilitSuresiMetni), ["15 dakika", "1 saat", "6 saat"]);
});

test("kalan süre: bir saate kadar dakika (bugünkü söz), üstü saat", () => {
  const now = Date.parse("2026-12-10T10:00:00Z");
  const at = (ms: number) => new Date(now + ms);
  assert.equal(kalanSureMetni(at(14 * 60_000 + 1), now), "15 dakika");
  assert.equal(kalanSureMetni(at(10), now), "1 dakika");
  assert.equal(kalanSureMetni(at(-5), now), "1 dakika", "geçmiş kilit en az bir dakika");
  assert.equal(kalanSureMetni(at(60 * 60_000), now), "60 dakika");
  assert.equal(kalanSureMetni(at(61 * 60_000), now), "2 saat");
  assert.equal(kalanSureMetni(at(6 * 60 * 60_000), now), "6 saat");
});

test("kilit: kademe yalnız asıl yöneticide, sayaç ve e-posta sınırı veritabanında; kilit e-postası logLock'tan", () => {
  const k = read("src/server/auth/giris-korumalari.ts");
  assert.match(k, /export const charge = \(userId: number, deviceId: string \| null, kademeli = false\)/);
  assert.match(k, /lockStreak/);
  assert.match(k, /kilitUyarisi\(/);
  for (const [f, n] of [
    ["src/server/actions/yonetim-giris.ts", 2],
    ["src/server/actions/auth.ts", 2],
    ["src/server/asilpos/acilis.ts", 2],
  ] as const) {
    assert.equal(read(f).match(/charge\(user\.id, [a-zA-Z]+, isAnaAdmin\(user\)\)/g)?.length, n, f);
  }
  const u = read("src/server/auth/kilit-uyarisi.ts");
  assert.match(u, /if \(!isEmailConfigured\(\)\) return;/, "anahtar yoksa sessizce geçer");
  assert.match(u, /lockMailAt/);
  assert.match(u, /after\(/, "e-posta girişi bekletmez");
  assert.match(u, /dateTimeTR\(i\.at\)\.replace\(\/\\u00a0\/g, " "\)/, "tarihteki bölünmez boşluk düz boşluğa çevrilir (yeni cihaz e-postası gibi)");
});

// ---------------------------------------------------------------- F2

test("konsol oturumu 12 saat: belirteç 12 saatte biter, eski 30 günlük belirteç de 12 saatten sonra geçmez; panel oturumu aynı", async () => {
  assert.equal(YONETIM_SAAT, 12);
  const now = new Date("2026-12-10T08:00:00Z");
  const t = await signYonetim({ sub: "7", name: "Asıl", role: "admin", sv: 1 }, now);
  assert.equal((await verifyYonetim(t, new Date(now.getTime() + 11 * 3600_000)))?.sub, "7");
  assert.equal(await verifyYonetim(t, new Date(now.getTime() + 12 * 3600_000 + 1000)), null);
  // Bu sürümden önce verilen 30 günlük konsol belirteci: süresi bitmemiş olsa da 12 saati geçince düşer
  // Kodla aynı anahtar: CI AUTH_SECRET verir, yerelde geliştirme anahtarına düşülür
  const sir = process.env.AUTH_SECRET;
  const key = new TextEncoder().encode(sir && sir.length >= 32 ? sir : "gelistirme-icin-guvensiz-anahtar-degistirin-lutfen");
  const iat = Math.floor(now.getTime() / 1000);
  const eski = await new SignJWT({ name: "Asıl", role: "admin", sv: 1, typ: "yonetim" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("7")
    .setIssuedAt(iat)
    .setExpirationTime(iat + 30 * 86400)
    .sign(key);
  assert.equal((await verifyYonetim(eski, new Date(now.getTime() + 3600_000)))?.sub, "7");
  assert.equal(await verifyYonetim(eski, new Date(now.getTime() + 13 * 3600_000)), null);
  const s = read("src/server/auth/session.ts");
  assert.match(s, /export async function signSession[\s\S]*?setExpirationTime\(`\$\{SESSION_DAYS\}d`\)/, "panel oturumu 30 gün kalır");
});

// ---------------------------------------------------------------- F3

test("parola onayı: yöneticinin kilidini açmak ve oturumlarını kapatmak onay ister, personelinki istemez", () => {
  assert.equal(needsStepUp({ kind: "unlock", targetRole: "admin" }), true);
  assert.equal(needsStepUp({ kind: "signout", targetRole: "admin" }), true);
  assert.equal(needsStepUp({ kind: "unlock", targetRole: "manager" }), false);
  assert.equal(needsStepUp({ kind: "signout", targetRole: "staff" }), false);
  assert.equal(stepUpWhat({ kind: "unlock", targetRole: "admin" }), "yöneticinin kilidini açma");
  assert.equal(stepUpWhat({ kind: "signout", targetRole: "admin" }), "yöneticinin oturumlarını kapatma");
});

test("parola onayı: kasa güncellemesinin üç işi, kilit ve oturum işleri requireStepUp ister; istemci parola penceresiyle", () => {
  const k = read("src/server/actions/kasa-guncelleme.ts");
  for (const fn of ["kasaSimdiGuncelle", "kasaSurumuSabitle", "kasaSabitlemeyiKaldir"]) {
    const b = body(k, fn);
    assert.match(b, /, confirm\?: StepUpConfirm\)/, fn);
    assert.ok(b.indexOf("requireAnaAdmin(") < b.indexOf("requireStepUp(me, confirm,"), `${fn}: önce asıl yönetici`);
    assert.ok(b.indexOf("requireStepUp(me, confirm,") < b.indexOf("kasaUcunaGonder("), `${fn}: onay kasa ucundan önce`);
  }
  const st = read("src/server/actions/settings.ts");
  for (const [fn, kind] of [
    ["unlockUser", "unlock"],
    ["signOutUserEverywhere", "signout"],
  ]) {
    const b = body(st, fn);
    assert.match(b, /, confirm\?: StepUpConfirm\)/, fn);
    assert.match(b, new RegExp(`const change: StepUpCase = \\{ kind: "${kind}", targetRole: target\\.role \\};`), fn);
    assert.ok(b.indexOf("requireAnaAdmin(") < b.indexOf("requireStepUp("), `${fn}: ret parola sorusundan önce`);
    assert.ok(b.indexOf("requireStepUp(") < b.indexOf(".update(s.users)"), `${fn}: onay yazımdan önce`);
  }
  const ui = read("src/app/yonetim/(konsol)/lisans/kasa-guncelleme.tsx");
  assert.match(ui, /ConfirmPasswordDialog/);
  assert.doesNotMatch(ui, /ConfirmDialog\b(?! *\/>)[^P]/, "onaysız pencere kalmadı");
  for (const fn of ["kasaSimdiGuncelle", "kasaSurumuSabitle", "kasaSabitlemeyiKaldir"]) assert.match(ui, new RegExp(`${fn}\\([^)]*\\}, \\{ password \\}\\)`), fn);
  const y = read("src/app/yonetim/(konsol)/yoneticiler/yoneticiler-client.tsx");
  assert.match(y, /unlockUser\(q\.u\.id, confirm\)/);
  assert.match(y, /signOutUserEverywhere\(q\.u\.id, confirm\)/);
});

// ---------------------------------------------------------------- F4, F5

test("oturum denetimi: /yonetim altındaki GET ve HEAD (next-action başlığı da); giriş, parola kurtarma ve oturum-bitti hariç", () => {
  assert.equal(konsolOturumYolu("/yonetim", "GET"), true);
  assert.equal(konsolOturumYolu("/yonetim/yoneticiler", "HEAD"), true);
  assert.equal(konsolOturumYolu("/yonetim/sube/marina", "GET"), true);
  assert.equal(konsolOturumYolu("/yonetim", "POST"), false, "POST eylemin işi");
  assert.equal(konsolOturumYolu(YONETIM_GIRIS, "GET"), false);
  assert.equal(konsolOturumYolu(`${YONETIM_GIRIS}/kod`, "GET"), false);
  assert.equal(konsolOturumYolu(YONETIM_OTURUM_BITTI, "GET"), false);
  assert.equal(konsolOturumYolu(YONETIM_PAROLA, "GET"), false, "Parolamı unuttum oturumsuz açılır");
  assert.equal(konsolOturumYolu(`${YONETIM_PAROLA}x`, "GET"), true, "parola yolu parça sınırında");
  assert.equal(konsolOturumYolu("/yonetimx", "GET"), false);
  assert.equal(konsolOturumYolu(`${YONETIM_GIRIS}x`, "GET"), true, "giriş yolu parça sınırında");
  assert.equal(konsolOturumYolu("/_next/data/x", "GET"), false);
  assert.equal(konsolOturumYolu("/icons/a.png", "GET"), false);
});

test("proxy konsolda: çerezsiz /yonetim girişe 307; geçersiz çerez oturum-bitti'ye; geçerli imza geçer; yanıt private, no-store", async () => {
  const host = "yonetim.laffogato.net";
  const istek = (path: string, cookie?: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
    proxy(new NextRequest(`https://${host}${path}`, { method: init.method ?? "GET", headers: { host, ...(cookie ? { cookie: `${YONETIM_COOKIE}=${cookie}` } : {}), ...init.headers } }));
  let r = await istek("/yonetim");
  assert.equal(r.status, 307);
  assert.equal(r.headers.get("location"), `https://${host}${YONETIM_GIRIS}`);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  r = await istek("/yonetim/yoneticiler", undefined, { headers: { "next-action": "x" } });
  assert.equal(r.headers.get("location"), `https://${host}${YONETIM_GIRIS}`, "next-action başlıklı GET de kapıdan geçer");
  r = await istek("/yonetim/lisans", "bozuk");
  assert.equal(r.status, 307);
  assert.equal(r.headers.get("location"), `https://${host}${YONETIM_OTURUM_BITTI}?${await expiredLoginQuery("bozuk")}`);
  const panelOturumu = await new SignJWT({ name: "A", role: "admin", sv: 1, typ: "session" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("7")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode("gelistirme-icin-guvensiz-anahtar-degistirin-lutfen"));
  r = await istek("/yonetim", panelOturumu);
  assert.equal(r.status, 307, "panel belirteci konsol çerezinde geçmez");
  const t = await signYonetim({ sub: "7", name: "Asıl", role: "admin", sv: 1 });
  r = await istek("/yonetim/yoneticiler", t);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-middleware-next"), "1");
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  // Giriş sayfası, oturum-bitti, sunucu eylemi ve POST oturuma bakılmadan geçer
  for (const [path, init] of [
    [YONETIM_GIRIS, {}],
    [`${YONETIM_OTURUM_BITTI}?oturum=bitti&s=x`, {}],
    ["/yonetim", { method: "POST", headers: { "next-action": "abc" } }],
  ] as const) {
    r = await istek(path, undefined, init);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("cache-control"), "private, no-store", path);
  }
  // Konsolun dışındaki açık yollar (simgeler) önbelleğe dokunulmaz
  r = await istek("/icons/icon-192.png");
  assert.equal(r.headers.get("cache-control"), null);
});

// ---------------------------------------------------------------- F7 ve konsolda iki adımlı

test("iki adımlı: gövdeler tek yerde; kapatma parola ve geçerli kod ya da kurtarma kodu ister; konsolda requireYonetim ve konsol oturumu", () => {
  const ia = read("src/server/auth/iki-adim.ts");
  assert.match(ia, /^import "server-only";/);
  const kapat = ia.slice(ia.indexOf("export async function ikiAdimiKapat"), ia.indexOf("export async function kurtarmaKodlariniYenile"));
  assert.ok(kapat.indexOf("requirePassword(") >= 0 && kapat.indexOf("requirePassword(") < kapat.indexOf("secondFactorOk("), "önce parola, sonra kod");
  assert.ok(kapat.indexOf("kodHatalari.hit(") < kapat.indexOf("secondFactorOk("), "kod denemesi doğrulamadan önce sayılır");
  assert.ok(kapat.indexOf("secondFactorOk(") < kapat.indexOf("totpEnabled: false"), "kod yazımdan önce");
  const auth = read("src/server/actions/auth.ts");
  assert.match(body(auth, "disableTotp"), /ikiAdimiKapat\(me, password, code, rotateSessions\)/);
  const k = read("src/server/actions/yonetim-hesap.ts");
  assert.match(k, /^"use server";/);
  for (const fn of ["konsolIkiAdimBaslat", "konsolIkiAdimOnayla", "konsolIkiAdimVazgec", "konsolIkiAdimKapat", "konsolKurtarmaKodlari"]) {
    assert.match(body(k, fn), /const me = await requireYonetim\(\);/, fn);
  }
  assert.match(k, /await startYonetimSession\(u\);/, "konsol oturumu yenilenir, panel çerezi yazılmaz");
  assert.doesNotMatch(k, /startSession\(/);
  // Genel durum'un maddesi Yöneticiler'deki karta götürür
  assert.match(read("src/lib/konsol-durum.ts"), /KONSOL_IKI_ADIM_YOLU/);
});
