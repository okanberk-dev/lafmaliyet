// Kasanın gün sonu fotoğrafı ucunun saf kuralları (GF1; src/lib/asilpos/gun-fotografi.ts, docs/ASILPOS.md › Kasanın gün
// sonu fotoğrafı): gövde, depodaki yol (tekrar güvenliği ve kaynak işareti), gönderenin adı, etiket. Uç ve veritabanı
// tests/kasa-gun-fotografi-db.test.ts'te.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { cleanSender, isPosFotoKey, parsePosFotoBody, posFotoKey, posFotoKeyPrefix, posFotoKeys, posFotoMonthPrefixes } from "../src/lib/asilpos/gun-fotografi";
import { photoCaption, photoExt } from "../src/lib/photo-rules";
import { PHOTO_KEY_RE, photoKey } from "../src/server/storage/drivers";

const PNG_HEAD = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0]);
const body = (o: Record<string, unknown> = {}) => JSON.stringify({ version: 1, date: "2026-12-01", tur: "kasa-okc", requestId: "01JF0000000000000000000001", gorsel: Buffer.from(PNG_HEAD).toString("base64"), ...o });

describe("kasanın gün sonu fotoğrafı: gövde", () => {
  test("geçerli gövde: tarih, istek, ad ve görsel (türü içerikten)", () => {
    const r = parsePosFotoBody(body({ gonderen: "  Ayşe\n Yılmaz ", sube: "marina", bilinmeyen: 1 }));
    assert.ok(r.ok, "geçerli");
    assert.deepEqual([r.data.date, r.data.requestId, r.data.gonderen, r.data.sube, r.data.mime, r.data.bytes.length], ["2026-12-01", "01JF0000000000000000000001", "Ayşe Yılmaz", "marina", "image/png", PNG_HEAD.length]);
  });

  test("ilk sorunlu alan döner; tür yalnız kasa-okc; görsel olmayan içerik 400; büyük görsel 413", () => {
    const field = (text: string) => {
      const r = parsePosFotoBody(text);
      return r.ok ? "ok" : `${r.status}:${"field" in r.body ? r.body.field : r.body.error}`;
    };
    assert.equal(field("["), "400:body");
    assert.equal(field("[]"), "400:body");
    assert.equal(field(body({ version: "1" })), "400:version");
    assert.equal(field(body({ date: "2026-13-01" })), "400:date");
    assert.equal(field(body({ date: "01.12.2026" })), "400:date");
    assert.equal(field(body({ tur: "kasa-pos" })), "400:tur");
    assert.equal(field(body({ tur: undefined })), "400:tur");
    assert.equal(field(body({ requestId: "a b c d e f g h" })), "400:requestId");
    assert.equal(field(body({ requestId: "x".repeat(65) })), "400:requestId");
    assert.equal(field(body({ gonderen: 5 })), "400:gonderen");
    assert.equal(field(body({ gonderen: "ş".repeat(80) })), "ok", "80 karakter (bayt değil)");
    assert.equal(field(body({ sube: "Marina" })), "400:sube");
    assert.equal(field(body({ gorsel: "" })), "400:gorsel");
    assert.equal(field(body({ gorsel: "a" })), "400:gorsel");
    assert.equal(field(body({ gorsel: Buffer.from("GIF89a....").toString("base64") })), "400:gorsel");
    assert.equal(field(body({ gorsel: Buffer.from("%PDF-1.4").toString("base64") })), "400:gorsel");
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(PNG_HEAD);
    assert.equal(field(body({ gorsel: Buffer.from(big).toString("base64") })), "413:too_large");
    assert.equal(field(body({ gorsel: Buffer.from(big.subarray(0, 2 * 1024 * 1024)).toString("base64") })), "ok", "tam 2 MB geçer");
  });

  test("gönderenin adı: kontrol karakterleri ve fazla boşluk sadeleşir; boş ad null", () => {
    assert.equal(cleanSender("Ali\u0000\u2028Veli\t"), "Ali Veli");
    assert.equal(cleanSender("   "), null);
    assert.equal(cleanSender(null), null);
    assert.equal(cleanSender(42), null);
  });
});

describe("kasanın gün sonu fotoğrafı: depodaki yol", () => {
  test("aynı şube, gün ve requestId aynı yolu verir; panelin yol kuralına uyar; gün ve şube önekte", () => {
    const a = posFotoKey("marina", "2026-12-01", "istek-0001", "image/jpeg");
    assert.equal(a, posFotoKey("marina", "2026-12-01", "istek-0001", "image/jpeg"));
    assert.match(a, PHOTO_KEY_RE);
    assert.ok(a.startsWith(posFotoKeyPrefix("marina", "2026-12-01")));
    assert.ok(a.startsWith("kasa-okc/2026/12/20261201-"));
    assert.notEqual(a, posFotoKey("tuzla", "2026-12-01", "istek-0001", "image/jpeg"), "şube yolda");
    assert.notEqual(a, posFotoKey("marina", "2026-12-02", "istek-0001", "image/jpeg"), "gün yolda");
    assert.notEqual(a, posFotoKey("marina", "2026-12-01", "istek-0002", "image/jpeg"), "istek yolda");
    assert.notEqual(posFotoKeyPrefix("marina", "2026-12-01"), posFotoKeyPrefix("tuzla", "2026-12-01"));
    assert.deepEqual(
      posFotoKeys("marina", "2026-12-01", "istek-0001").map((k) => k.split(".").pop()),
      ["jpg", "png", "webp"],
    );
    for (const mime of ["image/jpeg", "image/png", "image/webp"] as const) assert.ok(posFotoKey("marina", "2026-12-01", "istek-0001", mime).endsWith(`.${photoExt(mime)}`));
  });

  test("kaynak işareti: kasanın yolu tanınır, panelin rastgele yolu (sürüm 4 kimlik) hiçbir zaman", () => {
    assert.ok(isPosFotoKey(posFotoKey("marina", "2026-12-01", "istek-0001", "image/png")));
    for (let i = 0; i < 500; i++) assert.equal(isPosFotoKey(photoKey("kasa-okc", new Date(), randomUUID(), "jpg")), false);
    assert.equal(isPosFotoKey(null), false);
    assert.equal(isPosFotoKey(posFotoKey("marina", "2026-12-01", "istek-0001", "image/png").replace("kasa-okc/", "kasa-z/")), false);
  });

  test("etiket: kasadan gelen fotoğraf 'AsilPOS'tan · Ayşe · saat'; öbürleri bugünkü gibi", () => {
    const at = "2026-12-01T20:52:00.000Z";
    assert.equal(photoCaption("kasa-okc", at, "Ayşe", "Pavo gün sonu fişi", "asilpos"), "Pavo gün sonu fişi · AsilPOS'tan · Ayşe · 23:52");
    assert.equal(photoCaption("kasa-okc", at, null, undefined, "asilpos"), "Yazarkasa Z · AsilPOS'tan · 23:52");
    assert.equal(photoCaption("kasa-okc", at, "Ayşe"), "Yazarkasa Z · 23:52 · Ayşe");
  });
});

describe("kasanın gün sonu fotoğrafı: kaynak", () => {
  test("uç pos/gun ve bağlantı ucuna dokunmaz; günlüğe görsel ve ad yazmaz", () => {
    const route = readFileSync("src/app/api/panel/pos/gun-fotografi/route.ts", "utf8");
    assert.match(route, /posRequestCaller/);
    assert.doesNotMatch(route, /gonderen|requestId\}/);
    const gun = readFileSync("src/app/api/pos/gun/route.ts", "utf8");
    assert.doesNotMatch(gun, /fotograf/);
  });
});

test("satırsız dosya süpürmesinin ay önekleri: pencere üç aya yayılınca ortadaki ay da listelenir, yıl sınırı geçilir", () => {
  // cutoff 1 Aralık → pencere 31 Ekim–30 Kasım: eskiden yalnız uçların ayları (Ekim, Aralık) listeleniyordu, Kasım atlanıyordu
  assert.deepEqual(posFotoMonthPrefixes("2026-10-31", "2026-12-01"), ["2026/10", "2026/11", "2026/12"]);
  assert.deepEqual(posFotoMonthPrefixes("2027-02-14", "2027-03-17"), ["2027/02", "2027/03"]);
  assert.deepEqual(posFotoMonthPrefixes("2026-12-15", "2027-01-15"), ["2026/12", "2027/01"]);
  assert.deepEqual(posFotoMonthPrefixes("2026-11-02", "2026-11-30"), ["2026/11"]);
  assert.deepEqual(posFotoMonthPrefixes("2026-12-02", "2026-11-30"), []);
});
