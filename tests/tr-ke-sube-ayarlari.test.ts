// Türkiye ve Kenya ayrı (sahibin kararı, 15 Aralık 2026): Şubeler, Şube ayarları, zil ve Personel belgeleri ülkeye göre.
// Koşul hep şubenin ülkesinden (branches.country), arayüz dilinden değil. Her bulguda: Türkiye şubesinde (Tuzla, Marina,
// İzmir mağazası) bugünkü gibi, Kenya şubesinde (Nairobi mağazası, Mombasa kafesi) Türkiye'ye özgü şey yok; kayıtlı değer
// silinmez.
//
// D1   Şubeler listesinde Paraşüt çipi yalnız Paraşüt'ün kullanıldığı şubede (Türkiye).
// D2   Paraşüt ve komisyon "aynı" bağının iki ucu da o tipte; kayıtlı bağ okunur.
// D4   Zilin kasa raporu satırları kasanın para biriminde kasa raporu açıksa (Kenya mağazası: yok).
// D5   Personel belgelerinde SGK işe giriş yalnız Türkiye'deki kişide beklenir (birim kuralları tests/personel-belge.test.ts).
// D6   Banka POS oranının ipucu Türkiye dışında yemek kartını anmaz.
// D+1  Paraşüt'ün kullanılmadığı şube seçiliyken zilde Paraşüt satırı yok.
// kafe Tuzla ve Marina'nın çipleri, kartları, zil satırlarının kimlikleri ve metinleri aynen.
// (D3 banka alanı örneği: tests/is-turu-acik-noktalar.test.ts; Tuzla ve Marina'nın zil çıktısının sabiti veritabanıyla
// tests/fixtures/para-altin/db/zil-yonetici.json.)
//
// Çalıştırma: npx tsx --test tests/tr-ke-sube-ayarlari.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ayarlarMetin } from "../src/app/panel/ayarlar/sayfa-metin";
import { CALENDAR_GROUP, CASH_REPORT_GROUP, COMMISSION_GROUP, PARASUT_GROUP } from "../src/lib/branch-settings/groups";
import { settingLinkError, settingLinkTargets, settingMode, settingModeText, settingSource, TIPLI_GRUPLAR } from "../src/lib/branch-settings/rules";
import { tillBranches, type BranchRow } from "../src/lib/branches";
import { ekranParadaAcik } from "../src/lib/ekran-para";
import { ayarKartiTipteAcik } from "../src/lib/sube-tipi";
import { zilMetin } from "../src/lib/zil-metin";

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

const kafe = { country: "TR", currency: "TRY", businessType: "kafe" as const, sector: null, locale: "tr" as const };
const tuzla: BranchRow = { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, posRate: 0.02, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"], ...kafe };
const marina: BranchRow = { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1, posRate: 0.02, features: ["siparis", "garson", "yemek_karti", "site"], ...kafe };
const online: BranchRow = { id: "online", name: "laffogato.net", kind: "online", posSource: "yok", active: true, openedOn: null, sortOrder: 2 };
const izmir: BranchRow = { ...marina, id: "izmir", name: "İzmir Mağaza", sortOrder: 3, features: ["barkod", "stok"], businessType: "perakende", sector: "ev_yasam" };
const nairobi: BranchRow = {
  id: "nairobi",
  name: "Nairobi",
  kind: "fiziksel",
  posSource: "asilpos",
  active: true,
  openedOn: null,
  sortOrder: 4,
  features: ["barkod", "varyant", "stok", "iade", "mobilpara"],
  country: "KE",
  currency: "KES",
  businessType: "perakende",
  sector: "ev_yasam",
  locale: "en",
};
const mombasa: BranchRow = { ...marina, id: "mombasa", name: "Mombasa", sortOrder: 5, features: [], country: "KE", currency: "KES", locale: "en" };
const CAFES = [tuzla, marina, online];
const ALL = [tuzla, marina, online, izmir, nairobi, mombasa];

let BranchesAdmin: typeof import("../src/app/panel/subeler/branches-admin").BranchesAdmin;
let posOraniIpucu: typeof import("../src/app/panel/subeler/branches-admin").posOraniIpucu;
let DocsBoard: typeof import("../src/app/panel/personel/belgeler/docs-board").DocsBoard;

before(async () => {
  ({ BranchesAdmin, posOraniIpucu } = await import("../src/app/panel/subeler/branches-admin"));
  ({ DocsBoard } = await import("../src/app/panel/personel/belgeler/docs-board"));
});

// ---------------------------------------------------------------- D1 Paraşüt çipi

/** Sayfanın kurduğu çip metinleri (src/app/panel/subeler/page.tsx BranchesContent) */
function chips(rows: BranchRow[]) {
  const many = tillBranches(rows).length > 1;
  const settingsText = many ? Object.fromEntries(tillBranches(rows).map((b) => [b.id, settingModeText(settingMode(CASH_REPORT_GROUP, b, []), rows)])) : {};
  const parasutText = many ? Object.fromEntries(tillBranches(rows).filter((b) => ayarKartiTipteAcik("parasut", b)).map((b) => [b.id, settingModeText(settingMode(PARASUT_GROUP, b, []), rows)])) : {};
  return { settingsText, parasutText };
}

/** Listenin bir satırı (li) */
const rowOf = (markup: string, name: string) => markup.split("<li ").find((li) => li.includes(`>${name}</span>`)) ?? "";

test("D1: Şubeler listesinde Paraşüt çipi yalnız Türkiye şubesinde; Tuzla ve Marina'nın satırı aynen", () => {
  const page = read("src/app/panel/subeler/veri.ts");
  assert.ok(page.includes('tillBranches(rows).filter((b) => ayarKartiTipteAcik("parasut", b)).map((b) => [b.id, ayarBagiMetni(settingMode(PARASUT_GROUP, b, parasutLinks), rows, dil)])'));
  // Kasa raporu alıcıları ülkeye bağlı değil: her kasada
  assert.ok(page.includes("Object.fromEntries(tillBranches(rows).map((b) => [b.id, ayarBagiMetni(settingMode(CASH_REPORT_GROUP, b, links), rows, dil)]))"));

  const { settingsText, parasutText } = chips(ALL);
  assert.deepEqual(Object.keys(parasutText), ["tuzla", "marina", "izmir"]);
  assert.deepEqual(Object.keys(settingsText), ["tuzla", "marina", "izmir", "nairobi", "mombasa"]);
  const out = html(BranchesAdmin, { rows: ALL, settingsText, parasutText, updateAction: async () => ({ ok: true, data: { id: "x" } }) as never });
  assert.match(rowOf(out, "Tuzla"), /Paraşüt: Kendi ayarı/);
  assert.match(rowOf(out, "Marina"), /Paraşüt: Tuzla ile aynı/);
  assert.match(rowOf(out, "İzmir Mağaza"), /Paraşüt: Kendi ayarı/);
  for (const ke of ["Nairobi", "Mombasa"]) {
    assert.ok(rowOf(out, ke), ke);
    assert.doesNotMatch(rowOf(out, ke), /Paraşüt/, `${ke}: Paraşüt çipi yok`);
    assert.match(rowOf(out, ke), /Alıcılar: Kendi ayarı/, `${ke}: kasa raporu çipi kalır`);
  }

  // Bugünkü kurulum (Tuzla, Marina, online): çipler ve satırlar filtresiz hesapla aynı
  const cafes = chips(CAFES);
  assert.deepEqual(cafes.parasutText, { tuzla: "Kendi ayarı", marina: "Tuzla ile aynı" });
  assert.deepEqual(cafes.settingsText, { tuzla: "Kendi ayarı", marina: "Tuzla ile aynı" });
  const cafeOut = html(BranchesAdmin, { rows: CAFES, ...cafes, updateAction: async () => ({ ok: true, data: { id: "x" } }) as never });
  for (const name of ["Tuzla", "Marina"]) assert.equal(rowOf(cafeOut, name), rowOf(out, name), `${name} satırı aynı`);
});

// ---------------------------------------------------------------- D2 Paraşüt ve komisyon bağı

test("D2: Paraşüt ve komisyon 'aynı' hedefleri ve bağı yalnız o tipteki şubeler arasında; kayıtlı bağ okunur", () => {
  // Grupların kimliği tipli grupların anahtarı (grup yeniden adlanırsa kural sessizce düşmesin)
  assert.deepEqual([...TIPLI_GRUPLAR.keys()], [PARASUT_GROUP.id, COMMISSION_GROUP.id]);
  assert.equal(TIPLI_GRUPLAR.get(PARASUT_GROUP.id)?.kart, "parasut");
  assert.equal(TIPLI_GRUPLAR.get(COMMISSION_GROUP.id)?.kart, "komisyon");

  const ids = (bs: { id: string }[]) => bs.map((b) => b.id);
  // Marina'nın Paraşüt kartı: Türkiye şubeleri (Tuzla, İzmir mağazası); Kenya şubeleri yok
  assert.deepEqual(ids(settingLinkTargets(PARASUT_GROUP, "marina", [], ALL)), ["tuzla", "izmir"]);
  // Komisyon: Türkiye kafeleri (İzmir mağazasının ve Kenya şubelerinin komisyon kartı yok)
  assert.deepEqual(ids(settingLinkTargets(COMMISSION_GROUP, "marina", [], ALL)), ["tuzla"]);
  // Tipe bağlı olmayan gruplar bugünkü gibi her açık şube
  assert.deepEqual(ids(settingLinkTargets(CALENDAR_GROUP, "marina", [], ALL)), ["tuzla", "izmir", "nairobi", "mombasa"]);
  assert.deepEqual(ids(settingLinkTargets(CASH_REPORT_GROUP, "marina", [], ALL)), ["tuzla", "izmir", "nairobi", "mombasa"]);
  // Kenya şubesinin kendisi: Paraşüt ve komisyonda seçenek yok
  assert.deepEqual(settingLinkTargets(PARASUT_GROUP, "nairobi", [], ALL), []);
  assert.deepEqual(settingLinkTargets(COMMISSION_GROUP, "mombasa", [], ALL), []);
  assert.deepEqual(settingLinkTargets(COMMISSION_GROUP, "izmir", [], ALL), []);

  // Sunucu: yeni bağ iki uçta da reddedilir (cümle hangi şubede kullanılmadığını söyler)
  assert.equal(settingLinkError(PARASUT_GROUP, "marina", "nairobi", [], ALL), "Nairobi şubesinde Paraşüt kullanılmıyor (Türkiye'deki şubelerde)");
  assert.equal(settingLinkError(PARASUT_GROUP, "nairobi", "tuzla", [], ALL), "Nairobi şubesinde Paraşüt kullanılmıyor (Türkiye'deki şubelerde)");
  assert.equal(settingLinkError(PARASUT_GROUP, "mombasa", "tuzla", [], ALL), "Mombasa şubesinde Paraşüt kullanılmıyor (Türkiye'deki şubelerde)");
  assert.equal(settingLinkError(COMMISSION_GROUP, "izmir", "tuzla", [], ALL), "İzmir Mağaza şubesinde komisyon ve yemek kartı kullanılmıyor (Türkiye'deki kafelerde)");
  assert.equal(settingLinkError(COMMISSION_GROUP, "marina", "mombasa", [], ALL), "Mombasa şubesinde komisyon ve yemek kartı kullanılmıyor (Türkiye'deki kafelerde)");
  // Türkiye şubeleri arasında bugünkü gibi
  assert.equal(settingLinkError(PARASUT_GROUP, "marina", "tuzla", [], ALL), null);
  assert.equal(settingLinkError(PARASUT_GROUP, "izmir", "tuzla", [], ALL), null);
  assert.equal(settingLinkError(COMMISSION_GROUP, "marina", "tuzla", [], ALL), null);
  assert.equal(settingLinkError(CALENDAR_GROUP, "nairobi", "tuzla", [], ALL), null, "takvim ülkeye bağlı değil");
  // Kimliksiz grup (eski çağrı) tip kuralına girmez
  assert.equal(settingLinkError({ linkable: true, label: "x" }, "nairobi", "tuzla", [], ALL), null);

  // Kural gelmeden kurulmuş bağ (Marina → Nairobi, Nairobi → Tuzla) okunmaya devam eder; satır silinmez
  const stored = [{ branchId: "marina", sameAs: "nairobi" }];
  assert.deepEqual(settingMode(PARASUT_GROUP, marina, stored), { kind: "linked", to: "nairobi", implicit: false });
  assert.equal(settingSource(PARASUT_GROUP, "marina", stored, ALL).from, "nairobi");
  const keLinked = [{ branchId: "nairobi", sameAs: "tuzla" }];
  assert.equal(settingSource(PARASUT_GROUP, "nairobi", keLinked, ALL).from, "tuzla");

  // Bugünkü kurulum: Marina'nın Paraşüt ve komisyon seçenekleri ve bağı aynı
  for (const g of [PARASUT_GROUP, COMMISSION_GROUP]) {
    assert.deepEqual(ids(settingLinkTargets(g, "marina", [], CAFES)), ["tuzla"], g.id);
    assert.equal(settingLinkError(g, "marina", "tuzla", [], CAFES), null, g.id);
    assert.deepEqual(settingLinkTargets(g, "tuzla", [], CAFES), [], `${g.id}: Tuzla ana ayar`);
  }
});

// ---------------------------------------------------------------- D4 ve D+1 zil

test("D4: zil kasa raporunu kasanın para biriminde kasa raporu açıksa sorar; Kasa raporu hazır (P8a): Kenya'da da şilinle sorar", () => {
  // Kasa raporu P8a'dan beri "hazır": kapı her şubede geçer; para birimine geçmemiş ekran için kapı kalır
  for (const b of [tuzla, marina, izmir, nairobi, mombasa]) assert.equal(ekranParadaAcik("/panel/kasa", b.currency, b), true, b.id);
  const kasa = read("src/server/bell/kasa.ts");
  const gate = 'if (tillRow && !ekranParadaAcik("/panel/kasa", tillRow.currency, tillRow)) return [];';
  assert.ok(kasa.includes("const tillRow = till ? known.find((b) => b.id === till) : undefined;"));
  assert.ok(kasa.includes(gate));
  // Kapı okunan kasa belli olunca, raporlar okunmadan ve rol ayrımından önce: yönetici ve personel ikisi de
  const fn = kasa.slice(kasa.indexOf("async function cashNotifications("), kasa.indexOf("async function tillEvenings("));
  assert.ok(fn.indexOf("const till = tills ?") < fn.indexOf(gate));
  assert.ok(fn.indexOf(gate) < fn.indexOf("const reports = await inTill("));
  assert.ok(fn.indexOf(gate) < fn.indexOf('if (user.role !== "admin") return staffCashNotifications('));
  // Tuzla ve Marina'nın satırları: kimlikler ve başlıklar aynen
  for (const s of [
    "id: `kasa-yok-${yesterday}${idPart(g.till)}`,",
    'title: titleOf(noCount ? m.sayilmadiDun : m.raporYokDun, g.till),',
    "id: `kasa-bekliyor-${day}`,",
    "title: m.bugunBekliyor,",
    "id: `kasa-bekliyor-${day}-${b.id}`,",
  ]) {
    assert.ok(kasa.includes(s), s);
  }
  const { sayilmadiDun, raporYokDun, bugunBekliyor } = zilMetin.tr.kasa;
  assert.deepEqual([sayilmadiDun, raporYokDun, bugunBekliyor], ["Dünkü kasa sayılmadı", "Dünkü kasa raporu girilmedi", "Bugünün kasa raporu bekliyor"]);
});

test("D+1: Paraşüt'ün kullanılmadığı şube seçiliyken zilde Paraşüt satırı yok; Tümü ve Türkiye şubeleri aynen", () => {
  for (const b of [tuzla, marina, izmir, online]) assert.equal(ayarKartiTipteAcik("parasut", b), true, b.id);
  for (const b of [nairobi, mombasa]) assert.equal(ayarKartiTipteAcik("parasut", b), false, b.id);
  const n = read("src/server/actions/notifications.ts");
  const fn = n.slice(n.indexOf("async function invoiceNotifications("), n.indexOf("async function commissionNotifications("));
  assert.ok(fn.includes('const [shared, branches] = await Promise.all([sharedShownFor(scope), tumuMu(scope) ? null : listBranches()]);'));
  assert.ok(fn.includes('const tipteAcik = !selected || ayarKartiTipteAcik("parasut", selected);'));
  // Şubelerle sınırlı yöneticide yalnız işletme geneli onunsa; öbür yöneticide tip koşulunun kendisi
  assert.ok(fn.includes("const parasutHere = isletme && tipteAcik;"));
  assert.ok(fn.includes("const account = tumuMu(scope) || !parasutHere ? null : await parasutAccountInfoOf(scope).catch(() => null);"));
  assert.ok(fn.includes("parasutHere ? latestParasutRun(db, account ? [account.id] : undefined).then((r) => (r ? [r] : [])) : [],"));
  assert.ok(fn.includes("parasutHere ? countUnlinkedProducts(scope, shared).catch(() => 0) : 0,"));
  // Satırların kimliği, başlığı ve adresi aynen (Tuzla, Marina, Tümü)
  for (const s of [
    "id: `fatura-eşitleme-${lastRun.id}`,",
    "title: account && account.users.length > 1 ? m.esitlemeHesap : m.esitleme,",
    'href: "/panel/parasut",',
    "id: `fatura-urun-${unlinked}`,",
    'href: "/panel/parasut?durum=bekleyen",',
  ]) {
    assert.ok(fn.includes(s), s);
  }
  assert.deepEqual([zilMetin.tr.fatura.esitlemeHesap, zilMetin.tr.fatura.esitleme], ["Paraşüt eşitlemesi başarısız (hesap geneli)", "Paraşüt eşitlemesi başarısız"]);
});

// ---------------------------------------------------------------- D5 Personel belgeleri

const doc = (id: number, staffId: number, kind: string) =>
  ({
    id,
    staffId,
    staffName: staffId === 1 ? "Ayşe" : "Wanjiru",
    branchId: null,
    kind,
    label: null,
    issuedOn: null,
    validUntil: null,
    note: null,
    hasFile: false,
    contentType: null,
    sizeBytes: null,
    fileName: null,
    createdByName: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    superseded: false,
  }) as const;

test("D5: Kenya mağazasının kişisinde SGK işe giriş 'eksik' değil; Türkiye'deki kişide ve kafede aynen", () => {
  const ayse = { id: 1, name: "Ayşe", left: false, branchName: "Tuzla", country: "TR" };
  const wanjiru = { id: 2, name: "Wanjiru", left: false, branchName: "Nairobi", country: "KE" };
  const docs = [doc(1, 1, "saglik"), doc(2, 2, "saglik")];
  const props = { today: "2026-12-15", storage: true, emptyText: "x" };
  const out = html(DocsBoard, { people: [ayse, wanjiru], docs, ...props });
  assert.match(out, /Eksik: Hijyen eğitimi, SGK işe giriş/, "Ayşe (Türkiye)");
  assert.match(out, /Eksik: Hijyen eğitimi</, "Wanjiru (Kenya): yalnız hijyen");
  assert.equal(out.match(/SGK işe giriş/g)?.length, 1, "SGK yalnız Ayşe'nin satırında");
  assert.match(out, /Hijyen, sağlık raporu ya da SGK girilmemiş/, "karışık kapsamda bugünkü alt metin");
  // Kayıtlı SGK belgesi Kenya'daki kişide görünmeye devam eder
  const withSgk = html(DocsBoard, { people: [wanjiru], docs: [doc(3, 2, "sgk")], ...props });
  assert.match(withSgk, /SGK işe giriş/);
  assert.match(withSgk, /Eksik: Hijyen eğitimi, Sağlık raporu/);
  // Yalnız Kenya mağazasının kişileri: sayacın alt metni SGK'yı anmaz
  const keOnly = html(DocsBoard, { people: [wanjiru], docs: [doc(2, 2, "saglik")], ...props });
  assert.match(keOnly, /Hijyen ya da sağlık raporu girilmemiş/);
  assert.doesNotMatch(keOnly, /SGK/);
  // Kafe: ülkesi TR olan kişiyle ekran, ülke alanı hiç verilmemiş (bugünkü) kişiyle bayt bayt aynı
  const { country: _c, ...ayseEski } = ayse;
  void _c;
  assert.equal(html(DocsBoard, { people: [ayse], docs: [doc(1, 1, "saglik")], ...props }), html(DocsBoard, { people: [ayseEski], docs: [doc(1, 1, "saglik")], ...props }));
});

// ---------------------------------------------------------------- D6 Banka POS oranı

test("D6: banka POS oranının ipucu Türkiye'de bugünkü gibi; Türkiye dışında yemek kartını anmaz", () => {
  const bugunku = "Bankanın kart satışından kestiği oran. Gelir-gider ve Satışlar'daki banka POS komisyonu = kart tutarı (yemek kartı hariç) × bu oran.";
  for (const c of ["TR", undefined, null]) assert.equal(posOraniIpucu(c), bugunku, String(c));
  assert.equal(posOraniIpucu("KE"), "Bankanın kart satışından kestiği oran.");
  const admin = read("src/app/panel/subeler/branches-admin.tsx");
  assert.ok(admin.includes("hint={posOraniIpucu(t.country, dil)}"));
  assert.ok(admin.includes('email: emails[b.id] ?? "", country: b.country });'));
  // Ülke yalnız metin içindir: pencerenin yüküne girmez
  const gonder = admin.slice(admin.indexOf("const gonder = {"), admin.indexOf("};", admin.indexOf("const gonder = {")));
  assert.doesNotMatch(gonder, /country/);
});

// ---------------------------------------------------------------- D1 (Ayarlar özeti) Paraşüt ve komisyon parçası

/** Ayarlar › Şube ayarları kartının özet satırındaki bağ parçaları (src/app/panel/ayarlar/branch-settings-card.tsx line) */
function ozetParcalari(b: BranchRow, rows: BranchRow[]) {
  const tills = tillBranches(rows);
  const linkText = (what: string, own: string, mode: ReturnType<typeof settingMode>) => (mode.kind === "own" ? `${what} ${own}` : `${what} ${settingModeText(mode, rows)}`);
  return [
    linkText("rapor alıcıları", "kendi", settingMode(CASH_REPORT_GROUP, b, [])),
    ayarKartiTipteAcik("parasut", b) ? linkText("Paraşüt", "kendi hesabı", settingMode(PARASUT_GROUP, b, [])) : null,
    tills.length > 1 && ayarKartiTipteAcik("komisyon", b) ? linkText("komisyon", "kendi", settingMode(COMMISSION_GROUP, b, [])) : null,
    tills.length > 1 ? linkText("takvim", "kendi", settingMode(CALENDAR_GROUP, b, [])) : null,
  ]
    .filter(Boolean)
    .join(", ");
}

test("D1 (Ayarlar özeti): Şube ayarları kartında Paraşüt yalnız Türkiye şubesinde, komisyon yalnız Türkiye kafesinde", () => {
  const card = read("src/app/panel/ayarlar/branch-settings-card.tsx");
  assert.ok(card.includes('ayarKartiTipteAcik("parasut", b) ? linkText(m.parasut, m.kendiHesabi, settingMode(PARASUT_GROUP, b, parasutLinks)) : null,'));
  assert.ok(card.includes('tills.length > 1 && ayarKartiTipteAcik("komisyon", b) ? linkText(m.komisyon, m.kendi, settingMode(COMMISSION_GROUP, b, commissionLinks)) : null,'));
  const { parasut, kendiHesabi, komisyon, kendi } = ayarlarMetin.tr.subeAyarlari;
  assert.deepEqual([parasut, kendiHesabi, komisyon, kendi], ["Paraşüt", "kendi hesabı", "komisyon", "kendi"]);
  // Kenya şubeleri: Paraşüt ve komisyon yok, rapor alıcıları ve takvim kalır
  for (const ke of [nairobi, mombasa]) {
    const s = ozetParcalari(ke, ALL);
    assert.doesNotMatch(s, /Paraşüt|komisyon/, ke.name);
    assert.match(s, /^rapor alıcıları .*, takvim /, ke.name);
  }
  // Türkiye mağazası: Paraşüt var, komisyon yok (mağazanın komisyon kartı yok)
  assert.match(ozetParcalari(izmir, ALL), /Paraşüt /);
  assert.doesNotMatch(ozetParcalari(izmir, ALL), /komisyon/);
  // Bugünkü kurulum (Tuzla, Marina, online): Paraşüt ve komisyon parçaları bugünkü gibi
  assert.equal(ozetParcalari(tuzla, CAFES), "rapor alıcıları kendi, Paraşüt kendi hesabı, komisyon kendi, takvim kendi");
  assert.equal(ozetParcalari(marina, CAFES), "rapor alıcıları Tuzla ile aynı, Paraşüt Tuzla ile aynı, komisyon Tuzla ile aynı, takvim Tuzla ile aynı");
});
