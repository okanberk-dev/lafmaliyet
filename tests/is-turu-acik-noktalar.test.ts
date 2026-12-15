// Şube tipine göre ekranlar (KP-10; docs/SUBE.md › Şube tipine göre ekranlar): incelemeden kalan küçük açıklar.
//
// yemek kartı  Türkiye'ye özel: ülkesi TR olmayan kafe şubesi yemek kartısız doğar ve seçemez (katalogda ülke koşulu,
//              M-Pesa'nın Kenya koşulunun eşi). TR kafe şubesi (kısa form dahil) bugünkü gibi yemek kartıyla.
// düğmeler     "Bu şubede kullanılmıyor" kartının şube düğmeleri yalnız ekranın tipte (ve özelliğe bağlıysa özellikte) açık
//              olduğu şubeleri gösterir: hiçbir düğme kapalı ekrana götürmez.
// banka POS    "Banka POS ve yazarkasa" kartı yabancı şubede de var: Türkiye'nin yazarkasaları seçenekte yok, metin
//              yazarkasa demez. Türkiye şubesinde kart PR öncesiyle aynı.
// WhatsApp     Kasa raporu alıcıları kartında WhatsApp numarası yabancı şubede yok; kayıt numaraya dokunmaz.
// palet        Komut paletinin kayıt araması tipte kapalı ekrana götürmez (perakende şubede hammadde).
//
// Çalıştırma: npx tsx --test tests/is-turu-acik-noktalar.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { screenFeatureOn } from "../src/components/panel/nav";
import { BRANCH_FEATURES, featureChangeError, featureListFor, NEW_BRANCH_FEATURES } from "../src/lib/branch-features";
import { TILL_DEVICES, tillDeviceError, tillDevicesFor } from "../src/lib/branch-settings/groups";
import type { BranchRow } from "../src/lib/branches";
import { adimHatalari, BOS_TASLAK, ozellikDegis, tipKatalogIds, tipSec, ulkeSec } from "../src/lib/sube-sihirbazi";
import { tipKatalogu, yeniSubeOzellikleri } from "../src/lib/sube-tipi";
import { kapiAcikken } from "./helpers/para-kapisi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});
stub("next/navigation", {
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
  usePathname: () => "/panel",
  useSearchParams: () => new URLSearchParams(""),
  redirect: () => {
    throw new Error("redirect");
  },
});

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

function html<P extends object>(component: FunctionComponent<P>, props: P): string {
  return renderToStaticMarkup(createElement(component, props)).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

/** Ekranda okunan metin (etiketler ve öznitelikler atılır) */
const metin = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const tuzla: BranchRow = { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"], country: "TR", businessType: "kafe" };
const marina: BranchRow = { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1, features: ["siparis", "garson", "site"], country: "TR", businessType: "kafe" };
/** Yemek kartı kaydı kalmış Kenya kafe şubesi (kural gelmeden açılmış) */
const mombasa: BranchRow = { id: "mombasa", name: "Mombasa", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 2, features: ["yemek_karti"], country: "KE", businessType: "kafe" };
const nairobi: BranchRow = { id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 3, features: ["barkod"], country: "KE", businessType: "perakende", sector: "ev_yasam" };

let FeatureOff: typeof import("../src/components/panel/feature-off").FeatureOff;
let ekranAcikSubeler: typeof import("../src/server/ekran-tipi").ekranAcikSubeler;
let TillDeviceCard: typeof import("../src/app/panel/subeler/[id]/till-device-card").TillDeviceCard;
let CashSettingsCard: typeof import("../src/app/panel/kasa/cash-settings").CashSettingsCard;

before(async () => {
  ({ FeatureOff } = await import("../src/components/panel/feature-off"));
  ({ ekranAcikSubeler } = await import("../src/server/ekran-tipi"));
  ({ TillDeviceCard } = await import("../src/app/panel/subeler/[id]/till-device-card"));
  ({ CashSettingsCard } = await import("../src/app/panel/kasa/cash-settings"));
});

// ---------------------------------------------------------------- Yemek kartı

test("yemek kartı: Türkiye'de kafe bugünkü gibi yemek kartıyla doğar; yabancı kafe yemek kartısız doğar ve seçemez", () => {
  // Türkiye (ve profili okunmamış şube) bugünkü gibi
  assert.deepEqual(yeniSubeOzellikleri("kafe", null, "TR"), [...NEW_BRANCH_FEATURES]);
  assert.deepEqual(yeniSubeOzellikleri("kafe", null, null), [...NEW_BRANCH_FEATURES]);
  assert.equal(featureListFor({ country: "TR", businessType: "kafe" }), BRANCH_FEATURES, "kafe TR: bugünkü liste, aynı nesne");
  assert.equal(featureListFor({}), BRANCH_FEATURES, "profilsiz: bugünkü liste");
  // Kenya'da kafe: katalogda, Özellikler kartında ve varsayılanda yemek kartı yok
  assert.ok(!tipKatalogu("kafe", null, "KE").some((o) => o.id === "yemek_karti"));
  assert.deepEqual(yeniSubeOzellikleri("kafe", null, "KE"), []);
  assert.deepEqual(
    featureListFor({ country: "KE", businessType: "kafe" }).map((f) => f.id),
    ["karaoke", "siparis", "garson"],
  );
  const ke = { id: "mombasa", name: "Mombasa", kind: "fiziksel" as const, active: true, features: [], country: "KE", businessType: "kafe" };
  assert.equal(featureChangeError(ke, "yemek_karti", true, []), "Bu özellik bu şube türünde yok");
  assert.equal(featureChangeError({ ...ke, country: "TR" }, "yemek_karti", true, []), null);
});

test("sihirbaz: kafe Türkiye'de yemek kartıyla, Kenya'ya geçince düşer ve seçilemez; Türkiye'ye dönünce geri gelir", () =>
  // Kenya'nın kuralları para birimi kapısı açıkken sınanır (bugün kapı yalnız TRY; tests/helpers/para-kapisi.ts)
  kapiAcikken(() => {
    const kafeTr = tipSec(BOS_TASLAK, "kafe");
    assert.deepEqual(kafeTr.ozellikler, ["yemek_karti"]);
    assert.deepEqual(tipKatalogIds(kafeTr), ["karaoke", "siparis", "garson", "yemek_karti"]);
    const kafeKe = ulkeSec(kafeTr, "KE");
    assert.deepEqual(kafeKe.ozellikler, []);
    assert.deepEqual(tipKatalogIds(kafeKe), ["karaoke", "siparis", "garson"]);
    // Önce ülke, sonra tip: Kenya'da kafe yemek kartısız başlar
    assert.deepEqual(tipSec(ulkeSec(BOS_TASLAK, "KE"), "kafe").ozellikler, []);
    // Seçilemez: listede yok, elle eklenirse adım geçmez
    assert.deepEqual(ozellikDegis(kafeKe, "yemek_karti", true).ozellikler, []);
    assert.match(adimHatalari("ozellik", { ...kafeKe, ozellikler: ["yemek_karti"] }, [tuzla]).ozellik ?? "", /bu şube tipinde yok/);
    // Türkiye'ye dönünce varsayılan geri gelir; garson gibi elle seçilen kalır
    const geri = ulkeSec(ozellikDegis(kafeKe, "garson", true), "TR");
    assert.deepEqual(geri.ozellikler, ["garson", "yemek_karti"]);
  }));

// ---------------------------------------------------------------- Kullanılmıyor kartının düğmeleri

test("düğmeler: 'bu şubede kullanılmıyor' kartı tipte kapalı şubeyi listelemez; Tuzla ve Marina'nın düğmeleri bugünkü gibi", () => {
  // Komisyon: Tuzla (yemek kartı açık) ve Mombasa (Kenya kafe, kayıtlı yemek kartı) özelliğe göre açık; Mombasa'da ekran tipte kapalı
  const on = [tuzla, mombasa];
  const out = html(FeatureOff, { title: "Yemek kartı ve platformlar bu şubede kullanılmıyor", path: "/panel/komisyonlar", on, locked: false, admin: true });
  assert.match(out, /Tuzla şubesinde açık\./);
  assert.match(out, /href="\/panel\/komisyonlar\?sube=tuzla"/);
  assert.doesNotMatch(out, /Mombasa/);
  // Yalnız tipte kapalı şube kaldıysa: "Hiçbir şubede açık değil", şube düğmesi yok
  const yalniz = html(FeatureOff, { title: "x", path: "/panel/komisyonlar", on: [mombasa], locked: false, admin: true });
  assert.match(yalniz, /Hiçbir şubede açık değil/);
  assert.doesNotMatch(yalniz, /sube=mombasa/);
  // Tipe bağlı olmayan ekranda ve profilsiz şubede liste bugünkü gibi (Karaoke: kafede her ülkede açık)
  const karaoke = html(FeatureOff, { title: "x", path: "/panel/karaoke", on: [{ id: "mombasa", name: "Mombasa", country: "KE", businessType: "kafe" }, { id: "tuzla", name: "Tuzla" }], locked: false, admin: true });
  assert.match(karaoke, /Mombasa, Tuzla şubelerinde açık/);
  // Bütün FeatureOff çağrıları şube satırını (profiliyle) verir: süzme kartın içinde
  for (const f of ["src/app/panel/komisyonlar/page.tsx", "src/app/panel/karaoke/page.tsx", "src/app/panel/karaoke/doluluk/page.tsx", "src/app/panel/siparisler/page.tsx"]) {
    assert.ok(read(f).includes("<FeatureOff "), f);
  }
});

test("düğmeler: tip kapısının şubeleri ekranın tipte ve özellikte açık olduğu şubeler (komisyon: yemek kartı kapalı Marina yok)", () => {
  const all = [tuzla, marina, mombasa, nairobi];
  assert.deepEqual(ekranAcikSubeler("/panel/komisyonlar", all).map((b) => b.id), ["tuzla"], "Marina'da yemek kartı kapalı, Mombasa Kenya'da");
  assert.deepEqual(ekranAcikSubeler("/panel/hammaddeler", all).map((b) => b.id), ["tuzla", "marina", "mombasa"], "kafe ekranı");
  assert.deepEqual(ekranAcikSubeler("/panel/parasut", all).map((b) => b.id), ["tuzla", "marina"], "Türkiye ekranı");
  assert.deepEqual(ekranAcikSubeler("/panel/karaoke", all).map((b) => b.id), ["tuzla"], "karaoke yalnız Tuzla'da");
  // Kapalı şube (pasif) ve online kanal düğme almaz
  assert.deepEqual(ekranAcikSubeler("/panel/parasut", [{ ...tuzla, active: false }, marina]).map((b) => b.id), ["marina"]);
});

// ---------------------------------------------------------------- Banka POS

test("banka POS: Türkiye şubesinde bugünkü liste; yabancı şubede yalnız 'Başka bir cihaz'; yazarkasa yeni seçilemez", () => {
  assert.equal(tillDevicesFor("TR"), TILL_DEVICES);
  assert.equal(tillDevicesFor(null), TILL_DEVICES, "profilsiz şube bugünkü gibi");
  assert.deepEqual(tillDevicesFor("KE").map((d) => d.id), ["diger"]);
  assert.equal(tillDeviceError("pavo", "TR", null), null);
  assert.equal(tillDeviceError("diger", "KE", null), null);
  assert.equal(tillDeviceError(null, "KE", "pavo"), null, "cihazı boşaltmak serbest");
  assert.equal(tillDeviceError("pavo", "KE", "pavo"), null, "kayıtlı değer aynen kalabilir");
  assert.match(tillDeviceError("tokenx", "KE", null) ?? "", /TokenX Türkiye'deki şubelerin yazarkasası/);
  assert.match(read("src/server/actions/branch-settings.ts"), /const err = tillDeviceError\(d\.device, branch\?\.country, \(await resolveBranchSetting\(TILL_DEVICE_GROUP, d\.branchId, tx\)\)\.value\.device\);\n\s+if \(err\) throw new UserError\(err\);/);
});

test("banka POS kartı: Türkiye şubesinde PR öncesiyle aynı metin; yabancı şubede 'Banka POS', yazarkasa yok", () => {
  const view = (device: "pavo" | null) => ({ branchId: "x", value: { device, registerNo: null, bank: null }, link: null }) as never;
  const tr = html(TillDeviceCard, { view: view(null), asilpos: true, yazarkasa: true });
  assert.match(tr, /Banka POS ve yazarkasa/);
  assert.match(tr, /Yazarkasa sicil no/);
  assert.match(tr, /gelmediyse Pavo/);
  for (const d of TILL_DEVICES) assert.ok(tr.includes(`>${d.label}</option>`), d.id);
  // Banka alanının örneği Türk bankası: yalnız Türkiye şubesinde (15 Aralık 2026, Türkiye ve Kenya ayrı)
  assert.ok(tr.includes('placeholder="ör. Garanti BBVA"'));
  const ke = html(TillDeviceCard, { view: view(null), asilpos: true, yazarkasa: false });
  assert.match(ke, /Banka POS/);
  assert.doesNotMatch(metin(ke), /[Yy]azarkasa|Pavo|TokenX|Beko|sicil/);
  assert.doesNotMatch(ke, /Garanti|placeholder="ör\./, "yabancı şubede Türk bankası örneği yok");
  assert.ok(ke.includes(">Başka bir cihaz</option>") && ke.includes(">Belirtilmedi</option>"));
  // Kural gelmeden kaydedilmiş Türkiye cihazı görünür kalır (seçim sessizce düşmez)
  const eski = html(TillDeviceCard, { view: view("pavo"), asilpos: false, yazarkasa: false });
  assert.ok(eski.includes(">Pavo</option>") && !eski.includes(">TokenX</option>"));
});

// ---------------------------------------------------------------- WhatsApp

test("WhatsApp: kasa raporu alıcılarında numara alanı yabancı şubede yok; Türkiye şubesinde bugünkü gibi; kayıt numaraya dokunmaz", () => {
  const settings = { recipients: ["a@ornek.com"], emailEnabled: true, whatsapp: "905321234567", staffRecipients: [], staffAmounts: false } as never;
  const tr = html(CashSettingsCard, { settings, branchId: "tuzla", emailConfigured: true });
  assert.match(tr, /WhatsApp numarası/);
  assert.match(tr, /Kapalıyken rapor yalnız panelde ve WhatsApp'ta/);
  const ke = html(CashSettingsCard, { settings, branchId: "nairobi", emailConfigured: false, whatsappHere: false });
  assert.doesNotMatch(ke, /WhatsApp/);
  assert.match(ke, /raporlar yalnız panelde/);
  // Bağlı şubenin salt okunur görünümünde de numara yok
  const link = { mode: { kind: "linked" as const, to: "tuzla", implicit: false }, toName: "Tuzla", targets: [], sharedWith: [] };
  assert.doesNotMatch(html(CashSettingsCard, { settings, branchId: "nairobi", emailConfigured: true, link, whatsappHere: false }), /WhatsApp/);
  assert.match(html(CashSettingsCard, { settings, branchId: "marina", emailConfigured: true, link }), /WhatsApp:/);
  // Kart alanı yoksa numarayı göndermez; sunucu gönderilmeyen numarayı yazmaz (kayıtlı değer silinmez)
  assert.match(read("src/app/panel/kasa/cash-settings.tsx"), /\.\.\.\(whatsappHere \? \{ whatsapp \} : \{\}\)/);
  assert.match(read("src/server/actions/cash-report.ts"), /\.\.\.\(report \? \{ recipients: valid, emailEnabled, \.\.\.\(data\.whatsapp !== undefined \? \{ whatsapp \} : \{\}\) \} : \{\}\),/);
  // Kartın verisi şubenin tipinden (Kasa raporu ve Şube ayarları aynı veriyle çizer)
  assert.match(read("src/server/cash/settings-card.ts"), /whatsappHere: branch \? bolumTipteAcik\("kasaWhatsapp", branch\) : true,/);
});

// ---------------------------------------------------------------- Komut paleti

test("palet: kayıt araması tipte kapalı ekrana götürmez; Tuzla, Marina ve Tümü'de liste aynı", () => {
  const index = [
    { kind: "product" as const, label: "Latte", hint: "Ürün", href: "/panel/urunler/1" },
    { kind: "ingredient" as const, label: "Süt", hint: "Hammadde", href: "/panel/hammaddeler?ara=S%C3%BCt" },
    { kind: "supplier" as const, label: "Sütaş", hint: "Tedarikçi", href: "/panel/tedarikciler/sutas" },
  ];
  const kayitlar = (tip: Parameters<typeof screenFeatureOn>[2], features?: Parameters<typeof screenFeatureOn>[1]) =>
    (tip ? index.filter((e) => screenFeatureOn(e.href, features, tip)) : index).map((e) => e.label);
  assert.deepEqual(kayitlar(null), ["Latte", "Süt", "Sütaş"], "Tümü");
  assert.deepEqual(kayitlar(tuzla, ["karaoke", "siparis", "garson", "yemek_karti", "site"]), ["Latte", "Süt", "Sütaş"], "Tuzla");
  assert.deepEqual(kayitlar(marina, ["siparis", "garson", "site"]), ["Latte", "Süt", "Sütaş"], "Marina");
  assert.deepEqual(kayitlar(nairobi, ["barkod"]), ["Latte", "Sütaş"], "perakende: hammadde yok");
  assert.deepEqual(kayitlar(mombasa, ["yemek_karti"]), ["Latte", "Süt", "Sütaş"], "yabancı kafe: hammadde var");
  const sidebar = read("src/components/panel/sidebar.tsx");
  assert.match(sidebar, /const records = tip \? index\.filter\(\(e\) => screenFeatureOn\(e\.href, features, tip\)\) : index;/);
  assert.match(sidebar, /<PanelSearch pages=\{pages\} index=\{records\} /);
});
