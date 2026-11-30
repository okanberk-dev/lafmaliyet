// ModPOS dönemi işareti, günlük ve kasanın son çekimi, saf taraf (docs/ASILPOS.md › ModPOS dönemi › İşaret, günlük ve
// kasanın son çekimi). Sahibin derdi (30 Kasım 2026): Tuzla kasası 29 Kasım 23:15'te içe aktarılan 143 günü kendiliğinden
// almadı; panelden kasanın alıp almadığı görülemiyordu (uç başarıda ve 4xx'te günlüğe satır yazmıyordu).
// - uç her istekte (200, 400, 401, 409, 503, 500) tek günlük satırı yazar; sır yok; yanıtın biçimi değişmez;
// - işaretin biçimi kasa sözleşmesine uyar, kararlıdır, girdilerden biri değişince değişir;
// - bağlantı yanıtına `modpos` yalnız eklenir, özete (`surum`) girmez, okunamazsa alan gitmez;
// - Ayarlar › ModPOS geçmişi kartının şube satırı (aldı / henüz almadı / yeni içe aktarmayı henüz almadı).
// Veritabanında: tests/modpos-isaret-db.test.ts.
// Çalıştırma: npx tsx --test tests/modpos-isaret.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { signedHeaders } from "../src/lib/karaoke/signature";
import {
  MODPOS_ISARET_DESENI,
  modposGunlukSatiri,
  modposIsaret,
  modposKapsamOzeti,
  modposKasaKey,
  modposKasaSatiri,
  readModposKasa,
  saatEki,
  type ModposIsaretGirdisi,
} from "../src/lib/asilpos/modpos-isaret";
import type { ModposDaysData } from "../src/lib/asilpos/modpos-gunler";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

// Uydurma anahtar; gerçek değil
const SECRET = "modpos-isaret-uydurma-anahtar-0123456789-abcdef";
const NOW = new Date("2026-11-30T10:00:00+03:00");
const ENDPOINT = "https://ladmin.ornek.invalid/api/panel/pos/modpos-gunler";

const G: ModposIsaretGirdisi = { switchDay: "2026-11-29", iceAktarim: "1|0|2026-11-29 20:15:00+00|", rapor: "0||", foy: "3|x|y", liste: "513|9|z|w", kapsam: '[["2026-11","2026-11-21"]]' };

test("işaret: kısa, kararlı, sözleşmenin desenine uyar; girdilerden biri değişince değişir", () => {
  const a = modposIsaret(G);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.match(a, MODPOS_ISARET_DESENI);
  assert.equal(modposIsaret({ ...G }), a, "aynı girdi aynı işaret");
  for (const k of Object.keys(G) as (keyof ModposIsaretGirdisi)[]) assert.notEqual(modposIsaret({ ...G, [k]: `${G[k]}!` }), a, k);
  // Sözleşme: 1–64 karakter, [A-Za-z0-9._:-]
  for (const ok of ["a", "0123456789abcdef", "a.b:c-d_e", "x".repeat(64)]) assert.match(ok, MODPOS_ISARET_DESENI, ok);
  for (const bad of ["", "x".repeat(65), "a b", "a/b", "ç"]) assert.doesNotMatch(bad, MODPOS_ISARET_DESENI, bad);
});

test("kapsam girdisi: yalnız şubenin kendi kapsamı ve dönemin ayları; öteki şube ve pencere dışı ay oynatmaz", () => {
  // Tuzla'nın penceresi: 2025-10-25 … 2026-11-28
  const w = { from: "2025-10-25", to: "2026-11-28" };
  const shared = { "2026-11": "2026-11-21" };
  const per = { tuzla: { "2026-11": "2026-11-20" }, marina: { "2026-11": "2026-11-27" } };
  const a = modposKapsamOzeti(shared, per, "tuzla", w);
  assert.equal(a, '[["2026-11","2026-11-20"]]', "şubenin kendi kaydı ortak kaydı ezer");
  // Marina'nın Aralık listesi: ortak kayıtta ve Marina'nın kaydında Aralık (pencere dışı) ve Marina'nın Kasım'ı değişir
  assert.equal(modposKapsamOzeti({ ...shared, "2026-12": "2026-12-05" }, { ...per, marina: { "2026-11": null, "2026-12": "2026-12-05" } }, "tuzla", w), a);
  // Ortak kaydın Kasım'ı değişse de Tuzla'nın kendi Kasım kaydı var: aynı
  assert.equal(modposKapsamOzeti({ "2026-11": "2026-11-27" }, per, "tuzla", w), a);
  // Tuzla'nın kendi kaydı değişince değişir (null: ayın tamamı)
  assert.notEqual(modposKapsamOzeti(shared, { ...per, tuzla: { "2026-11": "2026-11-25" } }, "tuzla", w), a);
  assert.equal(modposKapsamOzeti(shared, { ...per, tuzla: { "2026-11": null } }, "tuzla", w), "[]");
  // Kendi kaydı olmayan ayda ortak kayıt (ucun okuduğu gibi): ortak değişince değişir
  const eski = modposKapsamOzeti({ "2026-10": "2026-10-15" }, per, "tuzla", w);
  assert.equal(eski, '[["2026-10","2026-10-15"],["2026-11","2026-11-20"]]');
  assert.notEqual(modposKapsamOzeti({ "2026-10": "2026-10-20" }, per, "tuzla", w), eski);
  // Bozuk ya da boş kayıt
  assert.equal(modposKapsamOzeti(null, null, "tuzla", w), "[]");
  assert.equal(modposKapsamOzeti("x", { tuzla: "y" }, "tuzla", w), "[]");
});

test("kasanın son çekiminin kaydı: anahtar ve okunuş; bozuk değer null", () => {
  assert.equal(modposKasaKey("tuzla"), "pos_modpos_kasa:tuzla");
  assert.deepEqual(readModposKasa({ at: "2026-11-30T07:00:00.000Z", gun: 143, isaret: "0123456789abcdef" }), { at: "2026-11-30T07:00:00.000Z", gun: 143, isaret: "0123456789abcdef" });
  assert.deepEqual(readModposKasa({ at: "2026-11-30T07:00:00.000Z", gun: 0, isaret: null }), { at: "2026-11-30T07:00:00.000Z", gun: 0, isaret: null });
  assert.equal(readModposKasa({ at: "2026-11-30T07:00:00.000Z", gun: 3, isaret: "a b" })?.isaret, null, "desene uymayan işaret yok sayılır");
  for (const bad of [null, undefined, "x", [], {}, { at: "dün", gun: 1 }, { at: "2026-11-30T07:00:00.000Z", gun: -1 }, { at: "2026-11-30T07:00:00.000Z", gun: 1.5 }])
    assert.equal(readModposKasa(bad), null, JSON.stringify(bad));
});

test("günlük satırı: kalıp, kaynak sayıları; boş değer '-' ya da 0", () => {
  const days = [{ kaynak: "kasa_raporu" as const }, { kaynak: "foy" as const }, { kaynak: "ice_aktarim" as const }, { kaynak: "ice_aktarim" as const }];
  assert.equal(
    modposGunlukSatiri({ anahtar: "tuzla", sube: "tuzla", durum: 200, days, switchDay: "2026-11-29", urun: 31 }),
    "[asilpos modpos] anahtar=tuzla sube=tuzla durum=200 gun=4 kaynak=kasa_raporu:1,foy:1,ice_aktarim:2 gecis=2026-11-29 urun=31",
  );
  assert.equal(
    modposGunlukSatiri({ anahtar: null, sube: null, durum: 401 }),
    "[asilpos modpos] anahtar=- sube=- durum=401 gun=0 kaynak=kasa_raporu:0,foy:0,ice_aktarim:0 gecis=- urun=0",
  );
});

test("saatin bulunma eki", () => {
  const cases: [string, string][] = [
    ["23:15", "'te"],
    ["10:30", "'da"],
    ["09:00", "'da"],
    ["00:00", "'da"],
    ["12:00", "'de"],
    ["23:00", "'te"],
    ["07:40", "'ta"],
    ["08:20", "'de"],
    ["08:50", "'de"],
    ["08:06", "'da"],
    ["08:01", "'de"],
    ["08:04", "'te"],
    ["08:07", "'de"],
    ["08:09", "'da"],
  ];
  for (const [hhmm, ek] of cases) assert.equal(saatEki(hhmm), ek, hhmm);
});

test("kartın şube satırı: aldı, henüz almadı, yeni içe aktarmayı henüz almadı; panelin iç adı geçmez", () => {
  const kayit = { at: "2026-11-29T20:20:00.000Z", gun: 143, isaret: "aaaaaaaaaaaaaaaa" };
  const aldi = modposKasaSatiri({ name: "Tuzla", kayit, isaret: "aaaaaaaaaaaaaaaa", zaman: "29.11.2026 23:20" });
  assert.deepEqual(aldi, { tone: "ok", text: "Tuzla kasası bu geçmişi 29.11.2026 23:20'de aldı (143 gün)" });
  assert.deepEqual(modposKasaSatiri({ name: "Marina", kayit: null, isaret: "aaaaaaaaaaaaaaaa", zaman: "" }), { tone: "mute", text: "Marina: Kasa henüz almadı" });
  const yeni = modposKasaSatiri({ name: "Tuzla", kayit, isaret: "bbbbbbbbbbbbbbbb", zaman: "29.11.2026 23:15" });
  assert.equal(yeni.tone, "warn");
  assert.equal(yeni.text, "Tuzla kasası bu geçmişi 29.11.2026 23:15'te aldı (143 gün). Kasa yeni içe aktarmayı henüz almadı; en geç 10 dakika içinde alır");
  // İşaretlerden biri okunamadıysa son alım olduğu gibi
  assert.equal(modposKasaSatiri({ name: "Tuzla", kayit, isaret: null, zaman: "29.11.2026 23:20" }).tone, "ok");
  assert.equal(modposKasaSatiri({ name: "Tuzla", kayit: { ...kayit, isaret: null }, isaret: "bbbbbbbbbbbbbbbb", zaman: "29.11.2026 23:20" }).tone, "ok");
  const src = read("src/lib/asilpos/modpos-isaret.ts") + read("src/app/panel/ayarlar/modpos-gecmis-card.tsx");
  // Görünen metinlerde panelin iç adı yok (yalnız kod yorumları ve yollar dışında: metin dizgilerinde)
  for (const s of src.match(/"[^"\n]*"|`[^`\n]*`/g) ?? []) assert.doesNotMatch(s, /lafmaliyet|ladmin/i, s);
});

test("uç: her istekte tek günlük satırı (200, 400, 401, 409, 503, 500); sır yok; yanıtın biçimi aynı; işaret yalnız kasa kaydında", async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const { serveModposDays } = await import("../src/server/asilpos/modpos-gunler");
  const data: ModposDaysData = {
    switchDay: "2026-11-29",
    days: [
      { date: "2026-11-27", ciro: 100, kart: 100, nakit: 0, yemek: 0, online: 0, diger: 0, indirim: null, odenmez: 0, ikram: 0, fis: 1, zNo: null, kdv: [], kaynak: "kasa_raporu" },
      { date: "2026-11-28", ciro: 100, kart: 100, nakit: 0, yemek: 0, online: 0, diger: 0, indirim: null, odenmez: 0, ikram: 0, fis: 1, zNo: null, kdv: [], kaynak: "ice_aktarim" },
    ],
    urunler: { from: "2026-11-01", to: "2026-11-28", rows: [{ ad: "Latte", boy: "M", adet: 1, tutar: 100 }] },
  };
  const ask = async (q: string, o: { secret?: string | null; branchId?: string | null; signed?: boolean; load?: () => Promise<ModposDaysData>; mark?: () => Promise<string | null> } = {}) => {
    const url = new URL(`${ENDPOINT}${q}`);
    const h = signedHeaders(SECRET, "GET", url, "", NOW.getTime());
    const lines: string[] = [];
    const saved = { info: console.info, error: console.error };
    console.info = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
    console.error = () => {};
    try {
      const r = await serveModposDays(
        { secret: o.secret === undefined ? SECRET : o.secret, branchId: o.branchId === undefined ? "tuzla" : o.branchId, url, timestamp: h["x-laf-timestamp"], signature: o.signed === false ? null : h["x-laf-signature"], now: NOW },
        o.load ?? (async () => data),
        o.mark ?? (async () => "0123456789abcdef"),
      ).catch((e: unknown) => ({ thrown: e }));
      return { r, lines };
    } finally {
      Object.assign(console, saved);
    }
  };
  const ok = await ask("?sube=tuzla");
  assert.ok(!("thrown" in ok.r), "200 atmaz");
  if (!("thrown" in ok.r)) {
    assert.equal(ok.r.status, 200);
    // Yanıtın biçimi değişmedi: işaret gövdeye girmez
    assert.deepEqual(Object.keys(ok.r.body).sort(), ["days", "now", "sube", "switchDay", "urunler", "version"]);
    assert.deepEqual(ok.r.kasa, { sube: "tuzla", gun: 2, isaret: "0123456789abcdef" });
  }
  assert.deepEqual(ok.lines, ["[asilpos modpos] anahtar=tuzla sube=tuzla durum=200 gun=2 kaynak=kasa_raporu:1,foy:0,ice_aktarim:1 gecis=2026-11-29 urun=1"]);

  // İşaret okunamazsa yanıt yine 200, kayıtta işaret null
  const isaretsiz = await ask("?sube=tuzla", { mark: async () => Promise.reject(new Error("bağlantı koptu")) });
  assert.ok(!("thrown" in isaretsiz.r) && isaretsiz.r.status === 200 && isaretsiz.r.kasa?.isaret === null, "işaretsiz 200");
  assert.equal(isaretsiz.lines.length, 1);

  const cases: [string, Parameters<typeof ask>[1], number, string][] = [
    ["?sube=tuzla", { signed: false }, 401, "anahtar=tuzla sube=tuzla durum=401"],
    ["?sube=tuzla", { branchId: null }, 401, "anahtar=- sube=tuzla durum=401"],
    ["?sube=Tuzla%20x", {}, 400, "anahtar=tuzla sube=- durum=400"],
    ["", {}, 400, "anahtar=tuzla sube=- durum=400"],
    ["?sube=marina", {}, 409, "anahtar=tuzla sube=marina durum=409"],
    ["?sube=tuzla", { secret: null, branchId: null }, 503, "anahtar=- sube=tuzla durum=503"],
  ];
  for (const [q, o, status, head] of cases) {
    const r = await ask(q, o);
    assert.ok(!("thrown" in r.r), q);
    if (!("thrown" in r.r)) assert.deepEqual([r.r.status, "kasa" in r.r], [status, false], `${q} ${status}`);
    assert.equal(r.lines.length, 1, `${q}: tek satır`);
    assert.equal(r.lines[0], `[asilpos modpos] ${head} gun=0 kaynak=kasa_raporu:0,foy:0,ice_aktarim:0 gecis=- urun=0`);
  }
  // Okuma düşerse durum=500 satırı, hata çağırana (uç 500 döner)
  const dus = await ask("?sube=tuzla", { load: async () => Promise.reject(new Error("okunamadı")) });
  assert.ok("thrown" in dus.r, "okuma hatası fırlar");
  assert.deepEqual(dus.lines, ["[asilpos modpos] anahtar=tuzla sube=tuzla durum=500 gun=0 kaynak=kasa_raporu:0,foy:0,ice_aktarim:0 gecis=- urun=0"]);
  // Kasanın anahtarları okunamazsa (route: posRequestCaller) serveModposDays çağrılmaz; satır modposCaller'da
  const { modposCaller } = await import("../src/server/asilpos/modpos-gunler");
  const callerLines: string[] = [];
  const savedInfo = console.info;
  console.info = (...a: unknown[]) => void callerLines.push(a.map(String).join(" "));
  try {
    await assert.rejects(modposCaller(new URL(`${ENDPOINT}?sube=tuzla`), async () => Promise.reject(new Error("anahtarlar okunamadı"))), /anahtarlar okunamadı/);
    await assert.rejects(modposCaller(new URL(`${ENDPOINT}?sube=Tuzla%20x`), async () => Promise.reject(new Error("x"))));
    assert.deepEqual(await modposCaller(new URL(`${ENDPOINT}?sube=tuzla`), async () => ({ secret: SECRET, branchId: "tuzla" })), { secret: SECRET, branchId: "tuzla" });
  } finally {
    console.info = savedInfo;
  }
  assert.deepEqual(callerLines, [
    "[asilpos modpos] anahtar=- sube=tuzla durum=500 gun=0 kaynak=kasa_raporu:0,foy:0,ice_aktarim:0 gecis=- urun=0",
    "[asilpos modpos] anahtar=- sube=- durum=500 gun=0 kaynak=kasa_raporu:0,foy:0,ice_aktarim:0 gecis=- urun=0",
  ], "düşen okuma tek satır, başarılı okuma satır yazmaz");
  // Hiçbir satırda anahtar ya da imza yok
  for (const r of [ok, isaretsiz, dus]) for (const l of r.lines) assert.ok(!l.includes(SECRET) && !l.includes("signature"), l);
});

test("uçlar: kasanın son çekimi 200'den sonra (after); bağlantı yanıtına modpos yalnız eklenir, özete girmez", () => {
  const route = read("src/app/api/panel/pos/modpos-gunler/route.ts");
  assert.match(route, /if \(kasa\) after\(\(\) => noteModposKasa\(getDb\(\), kasa\.sube, kasa\)\);/);
  assert.doesNotMatch(route, /await noteModposKasa/, "yazım yanıtı bekletmez");
  // Anahtar okuma düşerse de günlük satırı (durum=500)
  assert.match(route, /\.\.\.\(await modposCaller\(url, \(\) => posRequestCaller\(request\)\)\),/);
  // Yanıtın gövdesi ucun gövdesi (işaret gövdeye girmez)
  assert.match(route, /return Response\.json\(r\.body, \{ status: r\.status, headers: NO_STORE \}\);/);
  const serve = read("src/server/asilpos/modpos-gunler.ts");
  const handler = serve.slice(serve.indexOf("export async function serveModposDays"));
  assert.ok(handler.indexOf("await mark(") < handler.indexOf("await load("), "işaret içerikten önce okunur");
  assert.match(handler, /body: \{ version: ASILPOS_VERSION, now: \(input\.now \?\? new Date\(\)\)\.toISOString\(\), sube: check\.sube, \.\.\.data \}/);

  const baglanti = read("src/app/api/panel/pos/baglanti/route.ts");
  assert.match(baglanti, /const modpos = await baglantiModpos\(db, branchId\);/);
  assert.ok(baglanti.indexOf("const branchId = caller.branchId;") < baglanti.indexOf("baglantiModpos(db, branchId)"), "imzadaki kasanın şubesi");
  assert.match(baglanti, /\.\.\.\(modpos \? \{ modpos \} : \{\}\) \}, \{ headers: NO_STORE \}\)/);
  // Özet dosyası işareti bilmez
  assert.doesNotMatch(read("src/lib/asilpos/baglanti-dagitim.ts"), /modpos|isaret/i);
  // Okunamazsa alan gitmez: hata yutulur
  const core = read("src/server/asilpos/modpos-isaret.ts");
  const alan = core.slice(core.indexOf("export async function baglantiModpos"), core.indexOf("export async function noteModposKasa"));
  assert.match(alan, /try \{[\s\S]*loadModposIsaret\(db, branchId\)[\s\S]*\} catch \(e\) \{[\s\S]*return null;/);
});
