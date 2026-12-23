// Şube profili (KP-3; src/lib/asilpos/profil.ts, kasa deposu docs/03-ENTEGRASYON.md §4i): varsayılan profildeki şubede
// (TR, TRY, kafe, tr; Tuzla ve Marina) null, alan gitmez ve üç yanıt bayt bayt aynı kalır; varsayılan dışı şubede
// sözleşmenin biçimi. Profili bir kez değişip varsayılana dönen şube (`profileChangedAt` dolu) açık varsayılan profil
// gönderir: kasa "alan yoksa değişiklik yok" der. Üç yanıtın veritabanıyla denetimi: tests/sube-tipi-db.test.ts.
//
// Çalıştırma: npx tsx --test tests/kasa-profili.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { kasaProfili, profilDegisiyor, type ProfilSubesi } from "../src/lib/asilpos/profil";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { yeniSubeOzellikleri } from "../src/lib/sube-tipi";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

const sube = (patch: Partial<ProfilSubesi>): ProfilSubesi => ({ id: "nairobi", kind: "fiziksel", active: true, features: [], ...patch });

test("varsayılan profilde null: Tuzla, Marina, online kanal, alanı okunmamış satır, açıkça TR/TRY/kafe/tr", () => {
  for (const b of DEFAULT_BRANCHES) assert.equal(kasaProfili({ ...b, active: true }), null, b.id);
  assert.equal(kasaProfili(sube({ country: "TR", currency: "TRY", businessType: "kafe", locale: "tr", sector: null })), null);
  assert.equal(kasaProfili(sube({})), null);
  assert.equal(kasaProfili(null), null);
});

test("Kenya perakende (ev ve yaşam): sözleşmenin biçimi ve anahtar sırası", () => {
  const p = kasaProfili(
    sube({ country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["stok", "barkod", "iade", "mobilpara", "haricikart", "yemek_karti"] }),
  );
  assert.deepEqual(p, {
    v: 1,
    ulke: "KE",
    isTuru: "perakende",
    sektor: "ev_yasam",
    paraBirimi: "KES",
    yerel: "en-KE",
    kesir: 0,
    dil: "en",
    vergi: { varsayilan: "B", kodlar: [{ kod: "B", oran: 16 }, { kod: "C", oran: 0 }, { kod: "A", oran: 0, muaf: true }] },
    // Kataloğun sırasıyla, tipte olmayan (kafe kimliği) atılır
    ozellikler: ["barkod", "stok", "iade", "mobilpara", "haricikart"],
  });
  // JSON'da sözleşmedeki sıra (kasa bilinmeyen alanı yok sayar; sıra okunurluk için)
  assert.deepEqual(Object.keys(p!), ["v", "ulke", "isTuru", "sektor", "paraBirimi", "yerel", "kesir", "dil", "vergi", "ozellikler"]);
  // Yeni şubenin varsayılan kümesiyle
  const tam = kasaProfili(sube({ country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: yeniSubeOzellikleri("perakende", "ev_yasam", "KE") }));
  assert.deepEqual(tam?.ozellikler, yeniSubeOzellikleri("perakende", "ev_yasam", "KE"));
});

test("varsayılan dışı öbür şubeler: Türkiye'de perakende vergi ve sektörsüz değil; dili İngilizce kafe; Kenya'da kafe", () => {
  const trPerakende = kasaProfili(sube({ country: "TR", currency: "TRY", businessType: "perakende", sector: "ev_yasam", locale: "tr", features: ["barkod", "mobilpara"] }));
  assert.deepEqual(trPerakende, { v: 1, ulke: "TR", isTuru: "perakende", sektor: "ev_yasam", paraBirimi: "TRY", yerel: "tr-TR", kesir: 2, dil: "tr", ozellikler: ["barkod"] });
  const enKafe = kasaProfili(sube({ country: "TR", currency: "TRY", businessType: "kafe", locale: "en", features: ["yemek_karti", "garson"] }));
  assert.deepEqual(enKafe, { v: 1, ulke: "TR", isTuru: "kafe", paraBirimi: "TRY", yerel: "tr-TR", kesir: 2, dil: "en", ozellikler: ["garson", "yemek_karti"] });
  assert.ok(!("sektor" in enKafe!) && !("vergi" in enKafe!));
  const keKafe = kasaProfili(sube({ country: "KE", currency: "KES", businessType: "kafe", locale: "en", features: ["yemek_karti"] }));
  assert.equal(keKafe?.paraBirimi, "KES");
  assert.equal(keKafe?.vergi?.varsayilan, "B");
  assert.ok(!("sektor" in keKafe!));
  // Sahiplik kasaya gitmez
  assert.ok(!JSON.stringify(kasaProfili(sube({ country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", ownership: "franchise" } as Partial<ProfilSubesi>))).includes("franchise"));
});

test("üç yanıt profili en sonda ve yalnız null değilken ekler; yeni sorgu yok, özete ve günlüğe girmez", () => {
  const route = read("src/app/api/panel/pos/baglanti/route.ts");
  assert.match(route, /const profil = kasaProfili\(branch\);/);
  assert.match(route, /\.\.\.\(kimlik \? \{ kimlik \} : \{\}\), \.\.\.\(profil \? \{ profil \} : \{\}\), \.\.\.\(stok \? \{ stok \} : \{\}\), \.\.\.\(kisiler \? \{ kisiDilleri: kisiler \} : \{\}\) \}, \{ headers: NO_STORE \}\)/);
  const govde = route.slice(route.indexOf("export async function GET"));
  for (const l of govde.match(/console\.\w+\([^;]*\);/g) ?? []) assert.doesNotMatch(l, /profil/, l);
  const kurulum = read("src/server/asilpos/kurulum.ts");
  assert.match(kurulum, /\.\.\.kipi, \.\.\.kimlik, \.\.\.kurulumProfili\(branch\) \} \};/);
  assert.match(kurulum, /features: s\.branches\.features, \.\.\.KASA_PROFILI_SUTUNLARI \}\)/);
  const acilis = read("src/server/asilpos/acilis.ts");
  assert.match(acilis, /\.\.\.kipi, \.\.\.kimlik, \.\.\.kurulumProfili\(branch\) \} \};/);
  assert.match(acilis, /features: s\.branches\.features, \.\.\.KASA_PROFILI_SUTUNLARI \}\)/);
  // Profil bağlantı değerlerine (kasanın ayarlar dosyası) ve özete girmez
  assert.doesNotMatch(read("src/lib/asilpos/kurulum.ts"), /profil/);
  assert.doesNotMatch(read("src/lib/asilpos/baglanti-dagitim.ts"), /profil/i);
});

test("damga: varsayılan profilde boşken null, doluyken açık varsayılan profil; varsayılan dışında damgaya bakılmaz", () => {
  const varsayilan = { country: "TR", currency: "TRY", businessType: "kafe", locale: "tr", sector: null, features: ["yemek_karti", "garson"] } as const;
  // Hiç değişmemiş (Tuzla, Marina): alan yok
  assert.equal(kasaProfili(sube({ ...varsayilan, features: [...varsayilan.features], profileChangedAt: null })), null);
  assert.equal(kasaProfili(sube({ ...varsayilan, features: [...varsayilan.features] })), null);
  // Varsayılan dışına çıkıp geri dönmüş: açık varsayılan değerler, sektör ve vergi yok, sözleşmenin anahtar sırası
  const donmus = kasaProfili(sube({ ...varsayilan, features: [...varsayilan.features], profileChangedAt: new Date("2026-12-08T10:00:00Z") }));
  assert.deepEqual(donmus, { v: 1, ulke: "TR", isTuru: "kafe", paraBirimi: "TRY", yerel: "tr-TR", kesir: 2, dil: "tr", ozellikler: ["garson", "yemek_karti"] });
  assert.deepEqual(Object.keys(donmus!), ["v", "ulke", "isTuru", "paraBirimi", "yerel", "kesir", "dil", "ozellikler"]);
  // Varsayılan dışı: bugünkü gibi, damga bir şey değiştirmez
  const ke = { country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "stok"] } as const;
  assert.deepEqual(
    kasaProfili(sube({ ...ke, features: [...ke.features], profileChangedAt: new Date("2026-12-08T10:00:00Z") })),
    kasaProfili(sube({ ...ke, features: [...ke.features], profileChangedAt: null })),
  );
  assert.equal(kasaProfili(sube({ ...ke, features: [...ke.features] }))?.ulke, "KE");
});

test("profilDegisiyor: ülke, iş türü, sektör, dil ve varsayılan dışında profile giren özellik sayılır; Tuzla'nın aç-kapası sayılmaz", () => {
  const tr = sube({ country: "TR", currency: "TRY", businessType: "kafe", locale: "tr", sector: null, features: ["yemek_karti"] });
  // Aynı değer: değişiklik yok
  assert.equal(profilDegisiyor(tr, { ...tr }), false);
  // Varsayılan profildeki kafede özellik aç-kapa (Tuzla, Marina): profil gitmiyor, damga yok
  assert.equal(profilDegisiyor(tr, { ...tr, features: ["yemek_karti", "garson"] }), false);
  assert.equal(profilDegisiyor(tr, { ...tr, features: [] }), false);
  // Dil, ülke, iş türü: varsayılandan çıkış ve varsayılana dönüş
  const en = { ...tr, locale: "en" as const };
  assert.equal(profilDegisiyor(tr, en), true);
  assert.equal(profilDegisiyor(en, tr), true);
  assert.equal(profilDegisiyor(tr, { ...tr, country: "KE", currency: "KES" }), true);
  const perakende = { ...tr, businessType: "perakende" as const, sector: "ev_yasam", features: ["barkod"] };
  assert.equal(profilDegisiyor(perakende, tr), true);
  // Sektör (perakendede profile girer)
  assert.equal(profilDegisiyor(perakende, { ...perakende, sector: "market" }), true);
  // Varsayılan dışı şubede profile giren özellik sayılır, tipin kataloğunda olmayan sayılmaz
  assert.equal(profilDegisiyor(en, { ...en, features: ["yemek_karti", "garson"] }), true);
  assert.equal(profilDegisiyor(perakende, { ...perakende, features: ["barkod", "stok"] }), true);
  assert.equal(profilDegisiyor(perakende, { ...perakende, features: ["barkod", "yemek_karti"] }), false);
  // Sıra farkı (kayıttaki dizi kataloğun sırasına dizilir) değişiklik değildir
  assert.equal(profilDegisiyor({ ...en, features: ["garson", "yemek_karti"] }, { ...en, features: ["yemek_karti", "garson"] }), false);
  // Damganın kendisi karşılaştırmaya girmez
  assert.equal(profilDegisiyor({ ...tr, profileChangedAt: new Date() }, { ...tr, profileChangedAt: null }), false);
});
