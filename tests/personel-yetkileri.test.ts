// Personel rolünün metinleri bugünkü ekranlarla aynı: Kullanıcılar & roller'deki yetki tablosu personelin her ekranını
// bir satırda sayar, rol seçicinin açıklaması ve Yardım'daki "Personele hesap açmak" da (Bugün, kasa raporu, kontrol
// listeleri, zayi, stok sayımı ve Listeye ekle, reçete defteri ve öneri, karaoke ve bar ekranı).
// Çalıştırma: npx tsx --test tests/personel-yetkileri.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { rolIpucu, yetkiSatirlari } from "../src/lib/rol-yetki-metin";
import { ADMIN_ONLY_PATHS, ROLE_PERMISSIONS, STAFF_PATHS, STAFF_ROLE_HINT } from "../src/lib/roles";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

test("yetki tablosu: personelin her ekranı personele açık bir satırda; satırların ekranları gerçekten personelin", () => {
  const covered = new Set(ROLE_PERMISSIONS.filter((p) => p.staff).flatMap((p) => p.paths ?? []));
  for (const path of STAFF_PATHS) assert.ok(covered.has(path), `${path} yetki tablosunda yok`);
  for (const p of ROLE_PERMISSIONS) {
    assert.ok(p.admin, `${p.label}: yönetici her şeyi yapar`);
    for (const path of p.paths ?? []) assert.ok((STAFF_PATHS as readonly string[]).includes(path), `${p.label}: ${path} personel ekranı değil`);
    if (!p.staff) assert.equal(p.paths, undefined, `${p.label}: yalnız yöneticinin satırı personel ekranı göstermez`);
  }
  // Personel yolunun altındaki yönetici ekranı (Karaoke doluluğu) yönetici satırında
  assert.ok(ADMIN_ONLY_PATHS.includes("/panel/karaoke/doluluk"));
  assert.ok(ROLE_PERMISSIONS.some((p) => !p.staff && /karaoke doluluğu/i.test(p.label)));
  // Bugünkü işler: kasa raporu ve fotoğraf, kontrol listeleri, zayi, Listeye ekle, öneri ve satış fiyatı, bar ekranı
  const staffText = ROLE_PERMISSIONS.filter((p) => p.staff)
    .map((p) => p.label)
    .join(" | ");
  for (const word of ["kasa raporu", "fotoğraf", "kontrol listeleri", "Zayi", "Listeye ekle", "yeni ürün önerisi", "satış fiyatı", "bar ekranı", "Bugün"]) {
    assert.ok(staffText.toLocaleLowerCase("tr-TR").includes(word.toLocaleLowerCase("tr-TR")), word);
  }
  // "tutarsız" Türkçede "çelişkili" diye okunur: rezervasyonların tutarını personelin görmediği açıkça yazılır
  assert.doesNotMatch(staffText, /tutarsız/);
  assert.match(staffText, /rezervasyonlar \(personel tutarları görmez\)/);
  // Tükenen ürün 22 Kasım 2026'da Karaoke ekranından Siparişler'e taşındı: yetki tablosunda Siparişler satırında
  const rowOf = (path: string) => ROLE_PERMISSIONS.find((p) => p.paths?.includes(path))?.label ?? "";
  assert.match(rowOf("/panel/siparisler"), /tükenen ürünü işaretleme/);
  assert.doesNotMatch(rowOf("/panel/karaoke"), /tükenen/);
  // Dalga 10: onaya giden işler ve yeni ekranlar (docs/ONAYLAR.md)
  // Özel günler 4 Aralık 2026'da kaldırıldı (L5): dünü "kafe kapalıydı" diye bildirme Kasa raporu satırında
  for (const word of ["yönetici onaylar", "Kasadaki fiyatlar", "son 7 gün", "kafe kapalıydı", "Yardım"]) {
    assert.ok(`${staffText} | ${STAFF_ROLE_HINT}`.toLocaleLowerCase("tr-TR").includes(word.toLocaleLowerCase("tr-TR")), word);
  }
  assert.ok(ROLE_PERMISSIONS.some((p) => !p.staff && /Onaylar/.test(p.label)));
  // Vergi bölümü 27 Kasım 2026'da kaldırıldı: tabloda satırı yok
  assert.ok(!ROLE_PERMISSIONS.some((p) => /^Vergi, KDV, SGK/.test(p.label)));
  // Hızlı sayım ve mal siparişi 26 Eki 2026'da kaldırıldı: tabloda ve rol açıklamasında yok
  assert.doesNotMatch(`${ROLE_PERMISSIONS.map((p) => p.label).join(" | ")} | ${STAFF_ROLE_HINT}`, /hızlı sayım|mal siparişi|sipariş taslağı/i);
  // Personel maliyet, maaş ve kâr görmez: yalnız yöneticinin satırlarında
  assert.doesNotMatch(staffText, /maliyet|maaş|kâr|komisyon/i);
});

test("rol seçicinin açıklaması ve tablo tek kaynaktan; eski 'yalnız sayım ve reçete' metni kalmadı", () => {
  const users = read("src/app/panel/kullanicilar/users-client.tsx");
  // Seçici ve tablo src/lib/rol-yetki-metin.ts'ten; onun Türkçesi roles.ts'in sabitleridir
  assert.match(users, /\(\["staff", "manager", "admin"\] as const\)\.map\(\(rol\) => \(\{ value: rol, label: roller\[rol\], hint: rolIpucu\(rol, dil, isYeri\) \}\)\)/);
  assert.equal(rolIpucu("staff"), STAFF_ROLE_HINT);
  assert.match(users, /const satirlar = yetkiSatirlari\(useDil\(\), useIsYeri\(\)\);/);
  assert.match(users, /\{satirlar\.map\(\(p\) => \(/);
  assert.deepEqual(yetkiSatirlari().map((p) => p.label), ROLE_PERMISSIONS.map((p) => p.label));
  assert.doesNotMatch(users, /const PERMISSIONS:/);
  for (const word of ["Bugün", "kasa raporu", "listeleri", "zayi", "stok sayımı", "reçete defteri", "karaoke"]) {
    assert.ok(STAFF_ROLE_HINT.toLocaleLowerCase("tr-TR").includes(word.toLocaleLowerCase("tr-TR")), word);
  }
  const yardim = read("src/app/panel/yardim/page.tsx");
  assert.doesNotMatch(yardim, /Personel\s+yalnızca stok sayımını ve reçete defterini görür/);
  const faq = yardim.slice(yardim.indexOf('q: "Personele hesap açmak"'), yardim.indexOf("icon: UserPlus"));
  // Müdür rolü ayrı maddede (docs/ROLLER.md); kaldırılan muhasebecinin notu orada kalabalık etmez (0.49.4)
  const roles = yardim.slice(yardim.indexOf('q: "Müdür hesabı"'));
  assert.ok(roles.length < yardim.length, "Yardım'da roller maddesi var");
  for (const word of ["Müdür", "şubesini seçmek zorunludur", "İki adımlı", "ADMIN_2FA_REQUIRED=1"]) {
    assert.ok(roles.slice(0, 1500).includes(word), `Yardım: ${word}`);
  }
  assert.doesNotMatch(roles.slice(0, 1500), /iki adımlı doğrulama zorunludur/, "iki adımlı koşulsuz zorunlu değil (PR #154)");
  assert.doesNotMatch(roles.slice(0, 1500), /Muhasebeci/, "Müdür maddesinde muhasebeci notu yok");
  for (const word of ["Bugün", "Karaoke", "Kasa raporu", "Kontrol listeleri", "Zayi &amp; ikram", "Reçete", "satış fiyatı", "Stok sayımı", "Listeye ekle", "Hatırlatıcılarım", "Hesabım", "görmez"]) {
    assert.ok(faq.includes(word), `Yardım: ${word}`);
  }
});
