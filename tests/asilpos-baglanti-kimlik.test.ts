// Kasanın bağlantı yanıtındaki kimlik (TUT-1 PR-4 panel payı; docs/ASILPOS.md › Kimlik): şube ayarı `sube.kimlik`
// (İşletme adı ve fiş) → `kimlik: { isletme, adres, telefon, fisUst, fisAlt }`, yalnız dolu alanlar. Sözleşme AsilPOS
// 0.14.0'ın (`server/sync/panel-kimlik.ts`): alan adları, sınırlar (60/200/30/300/300) ve temizleme kuralı aynı.
//
// - grup: şubenin kendisinin ("aynı" yok), eski kayıt yok, boşken her alan null;
// - temizleme: denetim karakteri düşer, fiş üstü ve altında satır sonu kalır, uzunluk sınıra kesilir;
// - alan: hiçbiri dolu değilse null (alan gitmez: kasa kendi ayarını kullanır);
// - uçlar: bağlantı yanıtı, kurulum kodu ve kasa açılışı aynı yardımcıdan; özete ve günlüğe girmez; kurulumda üst düzey
//   `isletme` yok (kasa onu yerel ayarına kalıcı yazar, DS-8'e ayrılmış);
// - kasa sürümü: 0.14.0'dan eski kasa kimliği almaz, kart bunu söyler.
//
// Çalıştırma: npx tsx --test tests/asilpos-baglanti-kimlik.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { KIMLIK_KASA_SURUMU, baglantiKimlik, kasaKimlikAlir } from "../src/lib/asilpos/baglanti-kimlik";
import { BRANCH_IDENTITY_GROUP, BRANCH_IDENTITY_MAX, BRANCH_SETTING_GROUPS, branchSettingGroup, identityText } from "../src/lib/branch-settings/groups";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

test("grup: şubenin kendisinin, eski kaydı yok, boşken bütün alanlar null; kütükte", () => {
  assert.equal(BRANCH_IDENTITY_GROUP.id, "sube.kimlik");
  assert.equal(BRANCH_IDENTITY_GROUP.linkable, false);
  assert.equal(BRANCH_IDENTITY_GROUP.legacyKey, null);
  assert.deepEqual(BRANCH_IDENTITY_GROUP.secretFields, []);
  assert.deepEqual(BRANCH_IDENTITY_GROUP.read({}, {}), { isletme: null, adres: null, telefon: null, fisUst: null, fisAlt: null });
  assert.ok((BRANCH_SETTING_GROUPS as readonly unknown[]).includes(BRANCH_IDENTITY_GROUP));
  assert.equal(branchSettingGroup("sube.kimlik"), BRANCH_IDENTITY_GROUP);
});

test("sınırlar kasanın Ayarlar sınırları: ad 60, adres 200, telefon 30, fiş üstü ve altı 300", () => {
  assert.deepEqual(BRANCH_IDENTITY_MAX, { isletme: 60, adres: 200, telefon: 30, fisUst: 300, fisAlt: 300 });
  assert.equal(identityText("isletme", "a".repeat(80))!.length, 60);
  assert.equal(identityText("adres", "b".repeat(250))!.length, 200);
  assert.equal(identityText("telefon", "1".repeat(40))!.length, 30);
  assert.equal(identityText("fisUst", "c".repeat(400))!.length, 300);
  assert.equal(identityText("fisAlt", "d".repeat(400))!.length, 300);
});

test("temizleme: denetim karakteri düşer; satır sonu yalnız fiş üstü ve altında kalır; metin olmayan ve boş null", () => {
  assert.equal(identityText("isletme", "  L'Affogato\u0007 "), "L'Affogato");
  assert.equal(identityText("adres", "Marina\nTuzla\tİstanbul"), "MarinaTuzlaİstanbul");
  assert.equal(identityText("fisUst", "Satır 1\r\nSatır 2\u0000"), "Satır 1\nSatır 2");
  assert.equal(identityText("fisAlt", "Teşekkürler\nlaffogato.net"), "Teşekkürler\nlaffogato.net");
  assert.equal(identityText("telefon", "   "), null);
  assert.equal(identityText("telefon", 5), null);
  assert.equal(identityText("isletme", null), null);
  assert.equal(identityText("isletme", undefined), null);
});

test("alan: yalnız dolu alanlar; hiçbiri dolu değilse ya da kayıt yoksa null (alan gitmez)", () => {
  assert.equal(baglantiKimlik(null), null);
  assert.equal(baglantiKimlik(BRANCH_IDENTITY_GROUP.read({}, {})), null);
  assert.equal(baglantiKimlik({ isletme: " ", adres: "", telefon: null }), null);
  assert.deepEqual(baglantiKimlik({ isletme: "L'Affogato", adres: "Marina, Tuzla", telefon: null, fisUst: null, fisAlt: "" }), { isletme: "L'Affogato", adres: "Marina, Tuzla" });
  const tam = baglantiKimlik({ isletme: "L'Affogato", adres: "Adres", telefon: "0216 000 00 00", fisUst: "Üst", fisAlt: "Alt\nİkinci" })!;
  assert.deepEqual(Object.keys(tam), ["isletme", "adres", "telefon", "fisUst", "fisAlt"]);
  // Bilinmeyen anahtar alana girmez
  assert.deepEqual(baglantiKimlik({ isletme: "A", ...({ businessName: "B" } as object) }), { isletme: "A" });
});

test("Tuzla ve Marina aynı biçim: aynı girdide aynı anahtarlar, değer şubenin", () => {
  const tuzla = baglantiKimlik({ isletme: "L'Affogato", adres: "Tuzla adresi", telefon: "1", fisUst: "Ü", fisAlt: "A" })!;
  const marina = baglantiKimlik({ isletme: "L'Affogato", adres: "Marina adresi", telefon: "2", fisUst: "Ü", fisAlt: "A" })!;
  assert.deepEqual(Object.keys(tuzla), Object.keys(marina));
  assert.notEqual(tuzla.adres, marina.adres);
});

test("bağlantı ucu: alan imzadaki şubeden, yalnız doluysa; özete ve günlük satırına girmez", () => {
  const src = read("src/app/api/panel/pos/baglanti/route.ts");
  assert.match(src, /kasaKimligi\(db, branchId\)/);
  assert.match(src, /\.\.\.\(kimlik \? \{ kimlik \} : \{\}\)/);
  const log = src.slice(src.indexOf("console.info("), src.indexOf(");", src.indexOf("console.info(")));
  assert.doesNotMatch(log, /kimlik/);
  // Özet (`surum`) yalnız `baglanti`dan: dagitilanBaglantilar kimliği görmez
  assert.doesNotMatch(read("src/lib/asilpos/baglanti-dagitim.ts"), /kimlik/);
});

test("kurulum kodu ve kasa açılışı aynı yardımcıdan: yalnız `kimlik`; üst düzey `isletme` yok; boşsa yanıt bugünkü", () => {
  const kurulum = read("src/server/asilpos/kurulum.ts");
  assert.match(kurulum, /export async function kurulumKimligi\(db: DB, branchId: string\): Promise<\{ kimlik\?: BaglantiKimlik \}>/);
  assert.match(kurulum, /return kimlik \? \{ kimlik \} : \{\};/);
  assert.match(kurulum, /\.\.\.kipi, \.\.\.kimlik, \.\.\.kurulumProfili\(branch\) \}/);
  assert.match(read("src/server/asilpos/acilis.ts"), /\.\.\.kipi, \.\.\.kimlik, \.\.\.kurulumProfili\(branch\) \}/);
  // Kasa (AsilPOS sitesiz-kurulum.ts) üst düzey `isletme`'yi yerel ayarına kalıcı yazar ve fiş başlığını ezer: DS-8'in
  // işletme profiline ayrılmış alan; ne kurulum yanıtının türünde ne de değerinde bulunur
  const fn = kurulum.slice(kurulum.indexOf("export async function kurulumKimligi"), kurulum.indexOf("/** Kurulum yanıtının DS-1 alanları"));
  assert.doesNotMatch(fn.replace(/^\s*\/\/.*$/gm, ""), /isletme/);
  assert.doesNotMatch(kurulum.slice(kurulum.indexOf("export type RedeemResult"), kurulum.indexOf("/** Kapalı şubenin kodu")), /isletme/);
  // Okunamazsa null (yanıtın gerisi döner)
  assert.match(read("src/server/asilpos/kimlik.ts"), /catch \(e\)[\s\S]*return null/);
});

test("kasa sürümü: 0.14.0 ve üstü kimliği alır, eskisi almaz; bilinmiyorsa kart kesin konuşmaz", () => {
  assert.equal(KIMLIK_KASA_SURUMU, "0.14.0");
  assert.equal(kasaKimlikAlir("0.14.0"), true);
  assert.equal(kasaKimlikAlir("0.14.3"), true);
  assert.equal(kasaKimlikAlir("1.0.0"), true);
  assert.equal(kasaKimlikAlir("0.13.9"), false);
  assert.equal(kasaKimlikAlir("0.9.0"), false);
  assert.equal(kasaKimlikAlir(null), null);
  assert.equal(kasaKimlikAlir(""), null);
  // Kart sürümü sayfadan alır ve eski kasada notu gösterir; sayfa sürümü yalnız AsilPOS şubesinde okur
  const kart = read("src/app/panel/subeler/[id]/kimlik-card.tsx");
  assert.match(kart, /kasaKimlikAlir\(kasaSurum\)/);
  assert.match(kart, /alir === false \?/);
  assert.match(read("src/app/panel/subeler/[id]/page.tsx"), /asilposHere \? readKasaSurumu\(branch\.id\) : Promise\.resolve\(null\)/);
});
