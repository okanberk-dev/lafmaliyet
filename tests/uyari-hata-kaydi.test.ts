// Hata kaydı satırının uyarı kodu, Kopyala'sı ve arama (src/lib/uyari/hata-satiri.ts, docs/HATA-KAYDI.md).
// Çalıştırma: npx tsx --test tests/uyari-hata-kaydi.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { aramaOku, aramaSonucu, satirKodu, satirKodYazisi, satirKopyasi } from "../src/lib/uyari/hata-satiri";

const satir = (source: "server" | "action" | "client" | "csp", digests: string[], ek: object = {}) => ({ source, digests, overflow: false, path: "/panel/kasa", lastSeen: new Date("2026-12-28T11:32:00Z"), ...ek });

test("satırın kodu: bizim numaramız, Next'in numarası, kapalı veritabanı, numarasız satır; CSP ve sınır satırında yok", () => {
  assert.deepEqual(satirKodu(satir("action", ["P-110.483920"])), { kod: "P-110", kayit: "483920" });
  assert.deepEqual(satirKodu(satir("server", ["2801426190"])), { kod: "P-900", kayit: "2801426190" });
  assert.deepEqual(satirKodu(satir("server", ["kota-2871234567"])), { kod: "P-101", kayit: "2871234567" });
  assert.deepEqual(satirKodu(satir("server", [])), { kod: "P-900", kayit: null });
  assert.deepEqual(satirKodu(satir("client", [])), { kod: "P-901", kayit: null });
  assert.deepEqual(satirKodu(satir("client", ["bilinmeyen-bicim"])), { kod: "P-901", kayit: null });
  assert.equal(satirKodu(satir("csp", [])), null);
  assert.equal(satirKodu(satir("server", ["1234567"], { overflow: true })), null);
});

test("satırdaki yazı: kod bir kez, numaralar yanında; iki dilde", () => {
  assert.equal(satirKodYazisi(satir("action", ["P-900.483920", "P-900.114207"]), "tr"), "P-900 · kayıt 483920, 114207");
  assert.equal(satirKodYazisi(satir("server", ["kota-2871234567", "2801426190"]), "en"), "P-101 · record 2871234567, P-900 · record 2801426190");
  assert.equal(satirKodYazisi(satir("client", []), "tr"), "P-901");
  assert.equal(satirKodYazisi(satir("csp", []), "tr"), null);
});

test("satırın Kopyala'sı: kod, numara, ekran ve son görüldüğü an; başka hiçbir şey", () => {
  const k = satirKopyasi({ ...satir("action", ["P-900.483920"]), path: "/panel/tedarikciler/ornek-gida?x=1" })!;
  assert.equal(k.metin, "Asil yönetim paneli uyarısı\nP-900 · Panelin içinde tanınmayan bir sorun oldu\nKayıt no: 483920\nEkran: /panel/tedarikciler/…\nSaat: 28.12.2026 14:32");
  assert.equal(satirKopyasi(satir("csp", [])), null);
});

test("arama: kod her yazılışıyla, numara, hatanın kendi kodu ve yapıştırılan Kopyala metni", () => {
  for (const s of ["P-900", "p900", "P 900", " p-900 ", "900", "(P-900)"]) assert.deepEqual(aramaOku(s), { kod: "P-900", kayit: null }, s);
  for (const s of ["483920", " 483920 ", "kayıt 483920", "Kayıt no: 483920", "record 483920"]) assert.deepEqual(aramaOku(s), { kod: null, kayit: "483920" }, s);
  for (const s of ["P-900.483920", "P-900 483920", "P-900, 483920", "(P-900, kayıt 483920)", "Kod P-900 · kayıt 483920", "Code P-900 · record 483920"]) assert.deepEqual(aramaOku(s), { kod: "P-900", kayit: "483920" }, s);
  // Telefonun ve yazışma uygulamasının tireyi değiştirmesi; okunurken bölünen numara
  for (const s of ["P\u2013900", "P\u2014900", "P\u2011900", "P\u2212900", "P\u00a0900", "P - 900"]) assert.deepEqual(aramaOku(s), { kod: "P-900", kayit: null }, s);
  for (const s of ["483 920", "483\u00a0920", "48 39 20", "4 8 3 9 2 0", "kayıt 483 920", "kayıt no: 483 920", "record 483 920"]) assert.deepEqual(aramaOku(s), { kod: null, kayit: "483920" }, s);
  for (const s of ["P\u2013900 483 920", "(P\u2014900, kayıt 483 920)", "P 900 kayıt 483 920"]) assert.deepEqual(aramaOku(s), { kod: "P-900", kayit: "483920" }, s);
  assert.deepEqual(aramaOku("28 71 23 45 67"), { kod: null, kayit: "2871234567" });
  assert.deepEqual(aramaOku("kota\u20132871234567"), { kod: "P-101", kayit: "2871234567" });
  assert.deepEqual(aramaOku("kota-2871234567"), { kod: "P-101", kayit: "2871234567" });
  assert.deepEqual(aramaOku("2801426190"), { kod: null, kayit: "2801426190" });
  assert.deepEqual(aramaOku("K-301"), { kod: "K-301", kayit: null });
  const kopya = satirKopyasi(satir("action", ["P-110.483920"]))!.metin;
  assert.deepEqual(aramaOku(kopya), { kod: "P-110", kayit: "483920" });
  assert.deepEqual(aramaOku(kopya.replaceAll("\n", "")), { kod: "P-110", kayit: "483920" }, "tek satırlık kutuya yapıştırınca satırlar birleşir");
  const numarasiz = kopya.split("\n").filter((x) => !x.startsWith("Kayıt")).join("");
  assert.deepEqual(aramaOku(numarasiz), { kod: "P-110", kayit: null }, "tarih ve saat numara sanılmaz");
  for (const s of ["", "  ", "kasa açılmıyor", "28.12.2026", undefined, ["P-900"], "12"]) assert.equal(aramaOku(s), null, String(s));
});

test("sonuç: önce o olay; numara satırdan düştüyse aynı kodlu satırlar", () => {
  const a = satir("action", ["P-900.111111"]);
  const b = satir("server", ["kota-2871234567"]);
  const c = satir("server", ["2801426190"]);
  const hepsi = [a, b, c, satir("csp", [])];
  assert.deepEqual(aramaSonucu(hepsi, { kod: null, kayit: "111111" }), { satirlar: [a], yakin: false });
  assert.deepEqual(aramaSonucu(hepsi, { kod: "P-900", kayit: null }), { satirlar: [a, c], yakin: false });
  assert.deepEqual(aramaSonucu(hepsi, { kod: "P-900", kayit: "999999" }), { satirlar: [a, c], yakin: true });
  assert.deepEqual(aramaSonucu(hepsi, { kod: null, kayit: "999999" }), { satirlar: [], yakin: false });
  assert.deepEqual(aramaSonucu(hepsi, { kod: "P-101", kayit: "111111" }), { satirlar: [a], yakin: false });
});
