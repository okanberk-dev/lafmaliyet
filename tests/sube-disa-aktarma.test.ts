// Şubenin kayıtlarının dışa aktarması, saf kısım (src/lib/sube-disa-aktarma.ts; docs/SUBE.md › Şube işlemleri › Dışa aktarma):
// tablo listesinin tutarlılığı, sırların çıkarılması, dosya adı ve uç dosyasının kapıları. Kapsam veritabanının yabancı
// anahtarlarına karşı: tests/sube-silinenler-db.test.ts. Çalıştırma: npx tsx --test tests/sube-disa-aktarma.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { TEL_KAYNAK } from "../src/lib/asilpos/eski-adlar";
import {
  CIKARILAN_SUTUNLAR,
  DISA_AKTARMA_TABLOLARI,
  disaAktarmaDosyaAdi,
  disaAktarmaSatiri,
  GIZLI_SUTUN_DESENI,
  sutunDosyayaGirer,
} from "../src/lib/sube-disa-aktarma";

test("tablo listesi: önce şube satırı, her tablo bir kez, her çocuğun ebeveyni listede ve kendisinden önce", () => {
  assert.equal(DISA_AKTARMA_TABLOLARI[0].tablo, "branches");
  const adlar = DISA_AKTARMA_TABLOLARI.map((t) => t.tablo);
  assert.equal(new Set(adlar).size, adlar.length, "aynı tablo iki kez");
  DISA_AKTARMA_TABLOLARI.forEach((t, i) => {
    if (t.kosul.tur !== "cocuk") return;
    const e = adlar.indexOf(t.kosul.ebeveyn);
    assert.ok(e >= 0 && e < i, `${t.tablo}: ebeveyn ${t.kosul.ebeveyn} listede ve önce`);
    assert.notEqual(DISA_AKTARMA_TABLOLARI[e].kosul.tur, "cocuk", `${t.tablo}: ebeveyn doğrudan şubeye bağlı`);
  });
  // Eski adla duran görünümler dosyaya girmez: satırlar asilpos_* tablolarında
  assert.ok(!adlar.some((a) => a.startsWith(`${TEL_KAYNAK}_`)));
  assert.ok(adlar.includes("asilpos_day_ends") && adlar.includes("setting_versions") && adlar.includes("notification_recipients"));
});

test("sırlar dosyaya girmez: kasa anahtarı, platform anahtarı, kurulum kodu, parola, iki adımlı; fatura dosyası da", () => {
  assert.deepEqual(CIKARILAN_SUTUNLAR, {
    branch_settings: ["secrets"],
    pos_platform_keys: ["sealed"],
    asilpos_installs: ["token_hash", "token_sealed"],
    users: ["password_hash", "totp_secret", "recovery_codes", "password_recovery_codes"],
    invoice_documents: ["data"],
  });
  for (const [tablo, sutunlar] of Object.entries(CIKARILAN_SUTUNLAR)) for (const c of sutunlar) assert.equal(sutunDosyayaGirer(tablo, c), false, `${tablo}.${c}`);
  const ayar = disaAktarmaSatiri("branch_settings", { branch_id: "kas", grp: "asilpos", value: { switchDay: null }, secrets: { secret: "sifreli" }, same_as: null });
  assert.deepEqual(ayar, { branch_id: "kas", grp: "asilpos", value: { switchDay: null }, same_as: null });
  const hesap = disaAktarmaSatiri("users", { id: 4, email: "kas@ornek.com", password_hash: "x", totp_secret: "y", recovery_codes: ["z"], totp_enabled: false, branch_id: "kas", role: "staff" });
  assert.deepEqual(hesap, { id: 4, email: "kas@ornek.com", branch_id: "kas", role: "staff" });
  assert.deepEqual(disaAktarmaSatiri("pos_platform_keys", { branch_id: "kas", platform: "yemeksepeti", field: "apiKey", sealed: "m" }), { branch_id: "kas", platform: "yemeksepeti", field: "apiKey" });
  assert.deepEqual(disaAktarmaSatiri("asilpos_installs", { id: 1, branch_id: "kas", token_hash: "h", token_sealed: "s", revoked_at: null }), { id: 1, branch_id: "kas", revoked_at: null });
});

test("güvenlik ağı: listede olmayan sır sütunu da adından çıkar; sıradan sütunlar kalır", () => {
  for (const c of ["password_recovery_codes", "api_secret", "refresh_token", "key_sealed", "totp_last_step"]) assert.ok(GIZLI_SUTUN_DESENI.test(c), c);
  // Stok defterinin mühür anı ve mühürleyeni sır değil; mühürlü sır sütunları çıkar
  for (const c of ["sealed_at", "sealed_by"]) assert.equal(sutunDosyayaGirer("stock_ledger_periods", c), true, c);
  for (const c of ["sealed", "token_sealed", "sealed_key", "sealed_at_token", "key_sealed_by_x"]) assert.equal(sutunDosyayaGirer("stock_ledger_periods", c), false, c);
  for (const c of ["branch_id", "day_hash", "amount", "z", "note", "storage_key", "product_key"]) assert.equal(sutunDosyayaGirer("cash_reports", c), true, c);
});

test("dosya adı: sube-<kimlik>-<gün>.json", () => {
  assert.equal(disaAktarmaDosyaAdi("bodrum", "2026-12-17"), "sube-bodrum-2026-12-17.json");
});

test("uç: konsol oturumu (asıl yönetici), başka siteden istek reddi, akış, işlem geçmişi, ek dosya başlığı", () => {
  const uc = readFileSync("src/app/yonetim/sube-kayitlari/route.ts", "utf8");
  assert.match(uc, /const me = await getYonetimUser\(\);\s+const m = subeKayitlariMetin\(await istekDili\(\)\);\s+if \(!me\) return metin\(m\.yalnizAsil, 403\);/);
  assert.match(uc, /sec-fetch-site/);
  assert.match(uc, /const kaydet = \(\) => logActivity\(me, "Şube kayıtları indirildi"/);
  assert.match(uc, /new Response\(subeKayitlariAkisi\(db, id, now, kaydet\)/, "işlem geçmişi kaydı dosya bitince");
  assert.match(uc, /"Content-Disposition": `attachment; filename="\$\{disaAktarmaDosyaAdi\(/);
  const okuyucu = readFileSync("src/server/sube-disa-aktarma.ts", "utf8");
  assert.match(okuyucu, /limit \$\{DISA_AKTARMA_SAYFA\} offset \$\{offset\}/, "büyük tablo sayfalı okunur");
  assert.match(okuyucu, /rows\.map\(\(r\) => json\(disaAktarmaSatiri\(tablo, r\)\)\)/, "her satırın sırları çıkar");
});
