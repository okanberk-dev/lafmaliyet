// Konsoldan kasa güncellemesi (O1; docs/ASILPOS.md › Konsoldan kasa güncellemesi): kasa ucunun yanıtlarının okunması,
// şube eşlemesi, metinler, imzalı istek (anahtar, yol, gövde, tek kullanımlık imza için her çağrıda yeni zaman) ve eylemlerin
// kapısı (kaynak).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { geride, kasaListesiOku, kasaUcuHatasi, kurulumSubesi, lisansAktif, PANEL_KASA_YOLU, simdiGuncelleMetni } from "../src/lib/asilpos/kasa-guncelleme";
import { verifySignature } from "../src/lib/karaoke/signature";

const require = createRequire(import.meta.url);
const p = require.resolve("server-only");
require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;

const ROOT = join(import.meta.dirname, "..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

const ID = "a".repeat(24);
const satir = (o: Record<string, unknown> = {}) => ({
  id: ID,
  ad: "Marina kasa",
  surum: "0.27.0",
  build: 1796000000,
  lastSeen: 1796000100000,
  online: true,
  gunAcik: false,
  mod: "otomatik",
  kod: "MARINA",
  sube: "marina",
  lisans: { durum: "aktif", state: "aktif", message: "Lisans aktif" },
  hedef: null,
  istekBekliyor: false,
  kipEngeli: null,
  guncelleme: null,
  sabit: null,
  bilinmeyenAlan: 1,
  ...o,
});

test("liste: bozuk satır atlanır, bilinmeyen alan zarar vermez, ok olmayan gövde okunmaz", () => {
  assert.equal(kasaListesiOku(null), null);
  assert.equal(kasaListesiOku({ ok: false }), null);
  const l = kasaListesiOku({
    ok: true,
    enYeni: { build: 1796100000, version: "0.28.0" },
    kurulumlar: [satir(), { id: "kısa" }, satir({ id: "b".repeat(24), sube: null, kod: null, gunAcik: "evet", sabit: { build: 1795000000, surum: "0.26.0", at: 5, kim: "Okan", neden: "deneme", donus: false, donuldu: true } })],
    surumler: [{ build: 1796100000, surum: "0.28.0", tarih: "2026-12-04", not: null }, { surum: "bozuk" }],
  });
  assert.ok(l, "liste okunmalı");
  assert.equal(l.kurulumlar.length, 2);
  assert.equal(l.kurulumlar[1].gunAcik, null, "yanlış türdeki alan null");
  assert.equal(l.kurulumlar[1].sabit?.build, 1795000000);
  assert.deepEqual(l.enYeni, { build: 1796100000, version: "0.28.0" });
  assert.equal(l.surumler.length, 1);
});

test("eşleme, lisans, geride", () => {
  const subeler = [{ id: "tuzla" }, { id: "marina" }];
  assert.equal(kurulumSubesi({ sube: "marina" }, subeler), "marina");
  assert.equal(kurulumSubesi({ sube: "MARINA " }, subeler), "marina");
  assert.equal(kurulumSubesi({ sube: "kadikoy" }, subeler), null);
  assert.equal(kurulumSubesi({ sube: null }, subeler), null);
  assert.equal(lisansAktif({ lisans: { durum: "aktif", state: "aktif", message: "" } }), true);
  assert.equal(lisansAktif({ lisans: { durum: "aktif", state: "kapali", message: "" } }), false);
  assert.equal(lisansAktif({ lisans: null }), false);
  const enYeni = { build: 10, version: "0.2.0" };
  assert.equal(geride({ build: 9, sabit: null }, enYeni), true);
  assert.equal(geride({ build: 10, sabit: null }, enYeni), false);
  assert.equal(geride({ build: 9, sabit: { build: 9, surum: "", at: 1, kim: "", neden: "", donus: false, donuldu: true } }, enYeni), false, "sabit kasa geride sayılmaz");
  assert.equal(geride({ build: null, sabit: null }, enYeni), false);
});

test("metinler: Şimdi güncelle sonucu ve ucun hata kodları", () => {
  assert.deepEqual(simdiGuncelleMetni({ sonuc: "guncel" }), { ok: true, metin: "Kasa zaten en güncel sürümde." });
  assert.match(simdiGuncelleMetni({ sonuc: "istendi", surum: "0.28.0" }).metin, /0\.28\.0.*gün kapalıyken/);
  assert.equal(simdiGuncelleMetni({ sonuc: "sabit", not: "Kasanın sürümü sabit (0.26.0)" }).ok, false);
  assert.equal(simdiGuncelleMetni({ sonuc: "kip" }).ok, false);
  assert.equal(simdiGuncelleMetni({}).ok, false);
  assert.match(kasaUcuHatasi(409, { error: "x", code: "license_inactive" }), /lisansı aktif değil/);
  assert.match(kasaUcuHatasi(409, { error: "x", code: "replay" }), /zaten işlendi/);
  assert.equal(kasaUcuHatasi(400, { error: "Sürüm anlaşılamadı", code: "bad_body" }), "Sürüm anlaşılamadı");
  assert.match(kasaUcuHatasi(502, null), /502/);
});

test("istek: panelin anahtarıyla imzalı, Uzaktan'ın kökünde, her çağrıda yeni imza; anahtar yoksa gitmez", async () => {
  const { kasaUcunaGonder, kasaListesi } = await import("../src/server/asilpos/kasa-guncelleme");
  const KEY = "p".repeat(40);
  const env = { ASILPOS_UZAKTAN_PANEL_SECRET: KEY, ASILPOS_CLOUD_URL: "https://uzaktan.test/yol?x=1" };
  const seen: { url: string; body: string; ts: string | null; sig: string | null }[] = [];
  const fetchImpl = (async (u: URL | string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    seen.push({ url: String(u), body: String(init?.body), ts: h.get("x-laf-timestamp"), sig: h.get("x-laf-signature") });
    return new Response(JSON.stringify({ ok: true, kurulumlar: [satir()], enYeni: null, surumler: [] }), { status: 200 });
  }) as typeof fetch;
  let t = 1_796_000_000_000;
  const now = () => (t += 1000);
  const r = await kasaListesi({ env, fetchImpl, now });
  assert.ok(r.ok, "liste okunmalı");
  assert.equal(r.liste.kurulumlar.length, 1);
  await kasaUcunaGonder("simdi-guncelle", { kurulum: ID }, { env, fetchImpl, now });
  assert.equal(seen.length, 2);
  for (const s of seen) {
    assert.equal(s.url, `https://uzaktan.test${PANEL_KASA_YOLU}`, "yalnız köken: ortamdaki yol ve sorgu atılır");
    assert.ok(verifySignature(KEY, { method: "POST", url: new URL(s.url), body: s.body, timestamp: s.ts, signature: s.sig, now: Number(s.ts) * 1000 }), "imza panelin anahtarıyla");
  }
  assert.deepEqual(JSON.parse(seen[1].body), { islem: "simdi-guncelle", kurulum: ID });
  assert.notEqual(seen[0].sig, seen[1].sig);
  // Anahtar yok ya da kasanın anahtarıyla aynı: istek gitmez
  const before = seen.length;
  const none = await kasaUcunaGonder("liste", {}, { env: { ASILPOS_CLOUD_URL: "https://uzaktan.test" }, fetchImpl });
  assert.equal(none.ok, false);
  const same = await kasaUcunaGonder("liste", {}, { env: { ...env, ASILPOS_CLOUD_SECRET: KEY }, fetchImpl });
  assert.equal(same.ok, false);
  assert.equal(seen.length, before);
  // Ucun hatası cümleye; ağ hatası fırlatmaz
  const r409 = await kasaUcunaGonder("sabit-kaldir", { kurulum: ID, at: 5 }, { env, fetchImpl: (async () => new Response(JSON.stringify({ error: "x", code: "pin_changed" }), { status: 409 })) as typeof fetch });
  assert.deepEqual(r409, { ok: false, status: 409, error: "Sabitleme bu arada değişti; listeyi yenileyip yeniden deneyin." });
  const down = await kasaUcunaGonder("liste", {}, { env, fetchImpl: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch });
  assert.equal(down.ok, false);
});

test("kaynak: eylemler yalnız asıl yönetici (konsol oturumu), imza ve anahtar günlüğe yazılmaz", () => {
  const src = read("src/server/actions/kasa-guncelleme.ts");
  for (const fn of ["kasaSimdiGuncelle", "kasaSurumuSabitle", "kasaSabitlemeyiKaldir"]) {
    const body = src.slice(src.indexOf(`export async function ${fn}(`));
    assert.match(body.slice(0, 400), /const me = await requireAnaAdmin\("kasaGuncelleme"\);/, fn);
  }
  const server = read("src/server/asilpos/kasa-guncelleme.ts");
  for (const line of server.split("\n").filter((l) => /console\./.test(l))) assert.doesNotMatch(line, /anahtar|signature|headers|body|json/i, line);
});
