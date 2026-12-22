// Konsoldan kasa güncellemesi (O1; docs/ASILPOS.md › Konsoldan kasa güncellemesi): kasa ucunun yanıtlarının okunması,
// şube eşlemesi, metinler, imzalı istek (anahtar, yol, gövde, tek kullanımlık imza için her çağrıda yeni zaman) ve eylemlerin
// kapısı (kaynak).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { geride, islemHedefi, kasaListesiOku, kasaUcuHatasi, kurulumlariEsle, kurulumSubesi, lisansAktif, PANEL_KASA_YOLU, sabitlenebilirSurumler, simdiGuncelleMetni, UC_YOK_METNI, yenilemeli, type KasaKurulumu } from "../src/lib/asilpos/kasa-guncelleme";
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

test("eşleme: kasa kendini kısa şube koduyla tanıtır (tiresiz, en çok 12 karakter)", () => {
  // Uzun ve tireli kimlikte kısa kod şubenin kimliğiyle birebir aynı olmaz; kasa "eşleşmemiş" görünür, güncelleme gönderilemezdi
  const subeler = [{ id: "tuzla" }, { id: "marina" }, { id: "magaza-nairobi-merkez" }, { id: "cadde-2" }];
  assert.equal(kurulumSubesi({ sube: "magazanairob" }, subeler), "magaza-nairobi-merkez");
  assert.equal(kurulumSubesi({ sube: "MAGAZANAIROB" }, subeler), "magaza-nairobi-merkez");
  assert.equal(kurulumSubesi({ sube: "cadde2" }, subeler), "cadde-2");
  // Kısaltma ve yarım kod şubenin sayılmaz
  assert.equal(kurulumSubesi({ sube: "mag" }, subeler), null);
  assert.equal(kurulumSubesi({ sube: "tzl" }, subeler), null);
  assert.equal(kurulumSubesi({ sube: "---" }, subeler), null);
  // Aynı kısa kodu veren iki şube: hangisi olduğu bilinmez, işlem yapılmaz; kimliği birebir yazan yine bulunur
  const ikiz = [{ id: "magaza-nairobi-merkez" }, { id: "magaza-nairobi-bati" }, { id: "magazanairob" }];
  assert.equal(kurulumSubesi({ sube: "magazanairob" }, ikiz), "magazanairob");
  assert.equal(kurulumSubesi({ sube: "magazanairob" }, ikiz.slice(0, 2)), null);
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
  assert.deepEqual(simdiGuncelleMetni({ sonuc: "guncel" }), { ok: true, baslik: "Kasa zaten güncel (konsol)", metin: "Kasa zaten en güncel sürümde." });
  assert.match(simdiGuncelleMetni({ sonuc: "istendi", surum: "0.28.0" }).metin, /0\.28\.0.*gün kapalıyken/);
  assert.equal(simdiGuncelleMetni({ sonuc: "sabit", not: "Kasanın sürümü sabit (0.26.0)" }).ok, false);
  assert.equal(simdiGuncelleMetni({ sonuc: "kip" }).ok, false);
  assert.equal(simdiGuncelleMetni({}).ok, false);
  assert.match(kasaUcuHatasi(409, { error: "x", code: "license_inactive" }), /lisansı aktif değil/);
  assert.match(kasaUcuHatasi(409, { error: "x", code: "replay" }), /zaten işlendi/);
  assert.equal(kasaUcuHatasi(400, { error: "Sürüm anlaşılamadı", code: "bad_body" }), "Sürüm anlaşılamadı");
  assert.match(kasaUcuHatasi(502, null), /502/);
  // Başlık sonuca göre: "istendi" yalnız başarıda
  assert.equal(simdiGuncelleMetni({ sonuc: "istendi" }).baslik, "Kasaya güncelleme istendi (konsol)");
  assert.equal(simdiGuncelleMetni({ sonuc: "guncel" }).baslik, "Kasa zaten güncel (konsol)");
  for (const sonuc of ["kip", "sabit", undefined]) assert.equal(simdiGuncelleMetni({ sonuc }).baslik, "Kasaya güncelleme gönderilmedi (konsol)");
  // 404: ucun kendi not_found'u ile ucun hiç olmaması ayrı
  assert.equal(kasaUcuHatasi(404, null), UC_YOK_METNI);
  assert.equal(kasaUcuHatasi(404, { error: "Not Found" }), UC_YOK_METNI);
  assert.match(kasaUcuHatasi(404, { error: "Kurulum bulunamadı", code: "not_found" }), /bulunamadı/);
  assert.equal(yenilemeli(409), true);
  assert.equal(yenilemeli(404), true);
  assert.equal(yenilemeli(0, true), true);
  assert.equal(yenilemeli(401), false);
  assert.equal(yenilemeli(0), false);
});

const kurulumOku = (o: Record<string, unknown>) => kasaListesiOku({ ok: true, kurulumlar: [satir(o)] })!.kurulumlar[0] as KasaKurulumu;

test("eşleme: şube başına en son görülen güncel, öbürleri eski; eşleşmeyen eski sayılmaz", () => {
  const subeler = [{ id: "tuzla" }, { id: "marina" }];
  const yeni = kurulumOku({ id: "y".repeat(24), sube: "marina", lastSeen: 2000 });
  const eski = kurulumOku({ id: "e".repeat(24), sube: "marina", lastSeen: 1000 });
  const hic = kurulumOku({ id: "h".repeat(24), sube: "marina", lastSeen: null });
  const tuzla = kurulumOku({ id: "t".repeat(24), sube: "tuzla", lastSeen: 10 });
  const yabanci = kurulumOku({ id: "x".repeat(24), sube: "kadikoy" });
  const e = kurulumlariEsle([eski, hic, yeni, tuzla, yabanci], subeler);
  assert.deepEqual(
    e.map((s) => [s.kurulum.id[0], s.subeId, s.eski]),
    [["e", "marina", true], ["h", "marina", true], ["y", "marina", false], ["t", "tuzla", false], ["x", null, false]],
  );
  // Eşit son görülmede kimliği küçük olan güncel (sıra değişse de aynı sonuç)
  const a = kurulumOku({ id: "a".repeat(24), sube: "tuzla", lastSeen: 5 });
  const b = kurulumOku({ id: "b".repeat(24), sube: "tuzla", lastSeen: 5 });
  assert.deepEqual(kurulumlariEsle([b, a], subeler).map((s) => s.eski), [true, false]);
  assert.deepEqual(kurulumlariEsle([a, b], subeler).map((s) => s.eski), [false, true]);
});

test("eylemin hedefi: listede, şubeyle eşleşmiş ve şubenin güncel kurulumu olmalı", () => {
  const subeler = [{ id: "marina" }];
  const yeni = kurulumOku({ id: "y".repeat(24), sube: "marina", lastSeen: 2000 });
  const eski = kurulumOku({ id: "e".repeat(24), sube: "marina", lastSeen: 1000 });
  const yabanci = kurulumOku({ id: "x".repeat(24), sube: "baska-isletme" });
  const liste = { kurulumlar: [yeni, eski, yabanci], enYeni: null, surumler: [] };
  const ok = islemHedefi(liste, yeni.id, subeler);
  assert.ok(ok.ok && ok.satir.subeId === "marina");
  const r1 = islemHedefi(liste, eski.id, subeler);
  assert.ok(!r1.ok && /eski kurulumu/.test(r1.error));
  const r2 = islemHedefi(liste, yabanci.id, subeler);
  assert.ok(!r2.ok && /eşleşmiyor/.test(r2.error), "başka işletmenin kasası reddedilir");
  const r3 = islemHedefi(liste, "z".repeat(24), subeler);
  assert.ok(!r3.ok && /listesinde yok/.test(r3.error));
});

test("sabitleme: kasadakinden eski sürüm listelenmez", () => {
  const v = (build: number) => ({ build, surum: `0.${build}.0`, tarih: null, not: null });
  const surumler = [v(30), v(29), v(28), v(27)];
  assert.deepEqual(sabitlenebilirSurumler({ build: 29 }, surumler).map((x) => x.build), [30, 29]);
  assert.deepEqual(sabitlenebilirSurumler({ build: null }, surumler).map((x) => x.build), [30, 29, 28, 27], "kasanın sürümü bilinmiyorsa hepsi (kasa denetler)");
  assert.deepEqual(sabitlenebilirSurumler({ build: 31 }, surumler), []);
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
  assert.deepEqual(r409, { ok: false, status: 409, error: "Sabitleme bu arada değişti; liste yenilendi, yeniden bakıp deneyin.", yenile: true });
  const r404 = await kasaUcunaGonder("liste", {}, { env, fetchImpl: (async () => new Response("<html>yok</html>", { status: 404 })) as typeof fetch });
  assert.deepEqual(r404, { ok: false, status: 404, error: UC_YOK_METNI, yenile: true });
  const down = await kasaUcunaGonder("liste", {}, { env, fetchImpl: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch });
  assert.equal(down.ok, false);
  assert.equal(!down.ok && down.yenile, false, "bağlantı yoksa yenilemek bir şey değiştirmez");
  const zaman = await kasaUcunaGonder("sabitle", { kurulum: ID, build: 5 }, { env, fetchImpl: (async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }) as typeof fetch });
  assert.equal(!zaman.ok && zaman.yenile, true, "zaman aşımında işlem yapılmış olabilir: liste yenilenir");
});

test("kaynak: eylemler yalnız asıl yönetici (konsol oturumu), imza ve anahtar günlüğe yazılmaz", () => {
  const src = read("src/server/actions/kasa-guncelleme.ts");
  for (const fn of ["kasaSimdiGuncelle", "kasaSurumuSabitle", "kasaSabitlemeyiKaldir"]) {
    const body = src.slice(src.indexOf(`export async function ${fn}(`));
    assert.match(body.slice(0, 400), /const me = await requireAnaAdmin\("kasaGuncelleme"\);/, fn);
    // Hedef, kasa ucuna gitmeden önce sunucuda Merkez'in listesinden denetlenir; günlükteki ad istemciden alınmaz
    const govde = body.slice(0, body.indexOf("\n}\n"));
    assert.ok(govde.indexOf("await hedefKasa(d.kurulum)") > 0 && govde.indexOf("await hedefKasa(d.kurulum)") < govde.indexOf("kasaUcunaGonder("), `${fn}: hedef önce denetlenir`);
    assert.doesNotMatch(govde, /d\.ad\b|d\.surum\b/, `${fn}: ad ve sürüm adı sunucudan`);
  }
  assert.match(src, /const h = islemHedefi\(r\.liste, kurulumId, subeler\);/);
  assert.match(src, /const subeler = tum\.filter\(\(b\) => b\.kind === "fiziksel" && !b\.deletedAt\);/, "yalnız fiziksel şube eşleşir (Silinenler'deki hariç)");
  const server = read("src/server/asilpos/kasa-guncelleme.ts");
  for (const line of server.split("\n").filter((l) => /console\./.test(l))) assert.doesNotMatch(line, /anahtar|signature|headers|body|json/i, line);
});
