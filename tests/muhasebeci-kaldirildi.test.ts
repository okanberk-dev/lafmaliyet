// Muhasebeci rolü kaldırıldı (4 Aralık 2026, sahibin kararı: "Sistemi muhasebeciye vermek istemiyorum, o tarz şeyleri
// kaldır"). Saf kurallar ve kaynak taraması: rol verilemez, hiçbir ekranı ve yeteneği yok, oturumu tanınmaz; muhasebeciye
// özel ekran, menü ve e-posta (ay kapanış e-postası, alıcılar, "Şimdi gönder", günlük işin adımı) kalktı; yöneticinin
// paket indirmesi kalır. Öteki rollerin yetkisi değişmedi (tablo burada sabit). Veritabanı (göç, giriş, Kullanıcılar):
// tests/muhasebeci-kaldirildi-db.test.ts.
// Çalıştırma: npx tsx --test tests/muhasebeci-kaldirildi.test.ts

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { BOTTOM_NAV, NAV_TREE, navTreeFor } from "../src/components/panel/nav";
import { ROLE_ORDER, ROLES } from "../src/lib/constants";
import { blockReasonOf, RECIPIENT_LISTS } from "../src/lib/notify-recipients";
import { ASSIGNABLE_ROLES, CAPABILITIES, canOpen, homeFor, isRetiredRole, isRole, RETIRED_ROLES, retiredRedirect, ROLE_PERMISSIONS, TWO_FACTOR_ROLES } from "../src/lib/roles";
import { asistanRoluIzinli, asistanSesAyariOf, ASISTAN_ROLLERI } from "../src/server/asistan-ses/bayrak";
import { semaKaynagi } from "./helpers/bolunmus-kaynak";
import { turkceKaynak } from "./helpers/turkce-kaynak";

process.env.AUTH_SECRET ??= "muhasebeci-kaldirildi-saf-testi-icin-otuz-iki-karakter";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const exists = (p: string) => existsSync(join(process.cwd(), p));

test("rol: verilebilen üç rol; muhasebeci kaldırılan rol, adı eski hesaplar için okunur", () => {
  assert.deepEqual([...ASSIGNABLE_ROLES], ["admin", "manager", "staff"]);
  assert.deepEqual([...ROLE_ORDER], ["admin", "manager", "staff"]);
  assert.deepEqual([...RETIRED_ROLES], ["accountant"]);
  assert.equal(isRetiredRole("accountant"), true);
  for (const r of ASSIGNABLE_ROLES) assert.equal(isRetiredRole(r), false, r);
  assert.equal(ROLES.accountant, "Muhasebeci", "eski hesabın ve İşlem geçmişinin adı");
  assert.equal(isRole("accountant"), false, "oturum çerezi ve veritabanı satırı rolü tanımaz");
  // Veritabanı değeri ve kısıtı aynen (eski satırlar okunur, göç DROP etmez)
  const schema = semaKaynagi();
  assert.match(schema, /role: text\("role", \{ enum: \["admin", "manager", "staff", "accountant"\] \}\)/);
  assert.match(schema, /check\("users_role_ck", sql`\$\{t\.role\} in \('admin','manager','staff','accountant'\)`\)/);
});

test("öteki rollerin yetkisi değişmedi (yönetici, müdür, personel aynen); muhasebeci hiçbir yetenekte ve ekranda yok", () => {
  const without = Object.fromEntries(Object.entries(CAPABILITIES).map(([cap, roles]) => [cap, [...roles]]));
  assert.deepEqual(without, {
    "kayit.yaz": ["admin", "manager", "staff"],
    "isletme.yonet": ["admin", "manager"],
    "kasa.rakam": ["admin", "manager"],
    "karaoke.tutar": ["admin"],
    onay: ["admin", "manager"],
    "vardiya.yaz": ["admin", "manager"],
    "rapor.sube": ["admin", "manager"],
    "muhasebe.oku": ["admin"],
    "kategori.tum": ["admin"],
    maas: ["admin"],
    yonetim: ["admin"],
    "sube.tumu": ["admin"],
    // Perakende kataloğu (KP-20): yönetici ve müdür; muhasebeci yine yok
    "katalog.yonet": ["admin", "manager"],
    // Mağaza stok belgesi (KP-46a): sayan personel dahil, yetkili yönetici ve müdür; muhasebeci yine yok
    "stok.say": ["admin", "manager", "staff"],
    "stok.onay": ["admin", "manager"],
  });
  for (const p of ["/panel", "/panel/hesap", "/panel/kasa", "/panel/faturalar", "/panel/gelir-gider", "/panel/harcamalar", "/panel/muhasebe"]) {
    assert.equal(canOpen("accountant", p), false, p);
  }
  assert.equal(homeFor("accountant"), "/giris");
  assert.deepEqual([...TWO_FACTOR_ROLES], ["admin", "manager"]);
  for (const p of ROLE_PERMISSIONS) assert.equal("accountant" in p, false, p.label);
});

test("ekran ve menü: Muhasebe ekranı kalktı, eski adresi Ayarlar › Muhasebe paketi'ne; menüde muhasebeci öğesi yok", () => {
  assert.equal(exists("src/app/panel/muhasebe"), false);
  assert.equal(retiredRedirect("/panel/muhasebe"), "/panel/ayarlar#muhasebe");
  assert.deepEqual(navTreeFor("accountant"), []);
  assert.deepEqual(BOTTOM_NAV.accountant, []);
  const roles = NAV_TREE.flatMap((n) => [...n.roles, ...(n.children ?? []).flatMap((c) => c.roles)]);
  assert.equal(roles.includes("accountant"), false);
  for (const f of ["src/components/panel/nav.ts", "src/components/panel/notifications.tsx", "src/components/panel/sidebar.tsx"]) {
    assert.doesNotMatch(read(f), /\/panel\/muhasebe/, f);
  }
});

test("Kullanıcılar ve Yönetim konsolu: muhasebeci seçeneği yok; sunucu rolü reddeder, eski hesabı yeniden aktif yapmaz", () => {
  const users = read("src/app/panel/kullanicilar/users-client.tsx");
  assert.doesNotMatch(users, /value: "accountant"/);
  assert.match(read("src/app/yonetim/(konsol)/yoneticiler/yoneticiler-client.tsx"), /const ALT_ROLLER: readonly YeniAltRol\[\] = \["manager", "staff"\];/);
  const settings = turkceKaynak("src/server/actions/settings.ts");
  assert.match(settings, /const zRole = z\.enum\(ASSIGNABLE_ROLES, \{ message: "Muhasebeci rolü kaldırıldı: yönetici, müdür ya da personel seçin" \}\);/);
  assert.match(settings, /if \(next && isRetiredRole\(before\.role\)\) throw new UserError\("Muhasebeci rolü kaldırıldı: yönetici, müdür ya da personel seçin"\);/);
  // Giriş ve oturum
  assert.match(read("src/server/actions/auth.ts"), /if \(!user \|\| !user\.active \|\| isRetiredRole\(user\.role\)\) \{/);
  assert.match(read("src/server/auth/dal.ts"), /if \(isRetiredRole\(u\.role\)\) return null;/);
  // Bildirim ve e-posta kitlesi de (göçün geri alma SQL'i hesabı etkin yapsa bile)
  assert.match(read("src/server/notify/reachable.ts"), /eq\(s\.users\.active, true\),\n\s+notInArray\(s\.users\.role, \[\.\.\.RETIRED_ROLES\]\),/);
});

test("e-posta: muhasebeciye aylık paket gitmez (alıcılar, ay kapanınca gönderim, Şimdi gönder, günlük işin adımı yok); indirme kalır", () => {
  for (const f of ["src/server/actions/muhasebe.ts", "src/server/notify/muhasebe-template.ts", "src/lib/muhasebe/paket-ayar.ts", "src/app/panel/ayarlar/package-client.tsx"]) {
    assert.equal(exists(f), false, f);
  }
  assert.doesNotMatch(read("src/app/api/cron/gunluk/route.ts"), /sendAccountingPackage|muhasebeTask/);
  assert.doesNotMatch(read("src/server/muhasebe/paket.ts"), /sendEmail|sendAccountingPackage/);
  assert.deepEqual([...RECIPIENT_LISTS], ["cash", "digest"]);
  // Muhasebeci hesabının adresine kasa ve sabah e-postası da gitmez (pasif sayılır)
  assert.equal(blockReasonOf({ role: "accountant", active: true }), "inactive");
  assert.equal(blockReasonOf({ role: "admin", active: true }), null);
  // Yöneticinin indirmesi kalır
  assert.ok(exists("src/app/api/muhasebe/paket/route.ts"));
  const card = read("src/app/panel/ayarlar/package-card.tsx");
  assert.match(card, /<PackageDownload months=\{months\}/);
  assert.doesNotMatch(card, /savePackageOptions|sendPackageNow|PackageOptions|sendableRecipients/);
});

test("asistan: muhasebeci seçenek değil; kayıtlı ayarda kalsa da düşer ve izin vermez", () => {
  assert.deepEqual([...ASISTAN_ROLLERI], ["admin", "manager"]);
  const ayar = asistanSesAyariOf({ enabled: true, deneme: false, roller: ["admin", "accountant"] });
  assert.deepEqual(ayar.roller, ["admin"]);
  assert.equal(asistanRoluIzinli({ ...ayar, roller: ["admin", "accountant" as "admin"] }, "accountant"), false);
  assert.doesNotMatch(read("src/app/panel/ayarlar/asistan-settings.tsx"), /accountant/);
});

test("göç: hesap silinmez, pasif olur, oturumu kapanır; rol değeri kalır", () => {
  const sql = read("drizzle/0120_muhasebeci_kaldir.sql");
  assert.doesNotMatch(sql, /\bDELETE\b|\bDROP\b|ALTER TABLE/i);
  assert.match(sql, /UPDATE "users" SET "active" = false, "session_version" = "session_version" \+ 1 WHERE "role" = 'accountant' AND "active" = true;/);
  assert.match(sql, /UPDATE "user_tokens" SET "expires_at" = now\(\)/);
  const journal = JSON.parse(read("drizzle/meta/_journal.json")) as { entries: { tag: string }[] };
  assert.ok(journal.entries.some((e) => e.tag === "0120_muhasebeci_kaldir"));
});
