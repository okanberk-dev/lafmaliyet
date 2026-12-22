// Kasa raporunda yalnız yöneticinin üç işlemi (5 Aralık 2026): "Kümülatifi temizle", "Banka POS'a yaz" ve "Fotoğrafı sil". Müdür kasanın
// rakamlarını yöneticinin düzeyinde okur (kasa.rakam), ama bu eylemler `requireAdmin` ister: müdür düğmeyi görüp basınca
// reddediliyordu. Ekran artık sunucuyla AYNI kurala (`isAdmin`, requireAdmin'in kuralı) bakar; sunucunun kapısı değişmedi.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { paraBicimi } from "../src/lib/format";
import { can, cashAudience, isAdmin } from "../src/lib/roles";
import type { AsilposPhotoCheck } from "../src/lib/asilpos/foto";
import type { CashReportFields } from "../src/lib/cash-report";
import { allActionGates } from "./helpers/action-gates";
import { paraKapsaminda } from "./helpers/para-kapsami";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

// Bileşenlerin dosyaları sunucu eylemlerini içe aktarır ("server-only" Next dışında hata fırlatır)
async function components() {
  const require = createRequire(import.meta.url);
  const marker = require.resolve("server-only");
  require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const [{ CardDetail }, { AsilposPhotoCard }] = await Promise.all([import("../src/app/panel/kasa/cash-summary"), import("../src/app/panel/kasa/asilpos-photo")]);
  return { CardDetail, AsilposPhotoCard };
}

const REPORT = {
  date: "2026-12-04",
  zNo: null,
  receipts: null,
  zTotal: 12_300,
  cash: 3_180,
  card: 9_120,
  mealCard: 0,
  online: 0,
  other: 0,
  openingCash: 0,
  cashIn: 0,
  cashOut: 0,
  cashOutNote: null,
  countedCash: 3_180,
  handedOver: 0,
  bankPos: 9_120,
  offRevenue: null,
  note: null,
  okcZNo: "0188",
  okcTotal: 12_300,
  okcCash: 3_180,
  okcCard: 9_120,
} as unknown as CashReportFields;

const CHECK: AsilposPhotoCheck = { at: "2026-12-04T21:00:00.000Z", photos: 1, state: "uyumlu", rows: [], issues: [], readBankPos: 995 } as unknown as AsilposPhotoCheck;
const PHOTO_STATE = { need: { slip: true, z: false, count: 1 }, attached: 1, pending: 0, line: "Fotoğraf alındı", done: true, auto: true };

test("kural: müdür kasanın rakamlarını yöneticinin düzeyinde okur ama yönetici değildir (requireAdmin'in kuralı)", () => {
  assert.equal(cashAudience("manager"), "admin", "müdür kayıtlı raporun yönetici görünümünü alır");
  assert.equal(can("manager", "kasa.rakam"), true);
  assert.equal(isAdmin("admin"), true);
  assert.equal(isAdmin("manager"), false);
  assert.equal(isAdmin("staff"), false);
  assert.equal(isAdmin(null), false);
});

test("sunucu: iki eylem hâlâ requireAdmin ister ve requireAdmin aynı kurala (isAdmin) bakar — müdür reddedilir", () => {
  const all = allActionGates(root);
  const gate = (name: string) => all.find((a) => a.name === name)?.gates.map((g) => `${g.kind}(${g.args.join(",")})`).join(" ");
  assert.equal(gate("clearOkcCumulative"), "requireAdmin(sube)");
  assert.equal(gate("setAsilposBankPos"), "requireAdmin(sube)");
  const dal = read("src/server/auth/dal.ts");
  assert.match(dal, /export async function requireAdmin\((?:sinif\?: YuzeySinifi)?\): Promise<CurrentUser> \{\n {2}const user = await requireUser\((?:sinif)?\);\n(?: {2}\/\/ yönetici-kapsamı: [^\n]+\n)? {2}if \(!isAdmin\(user\.role\)\) return refuse\(user\);/);
});

test("ekran: kasa sayfası iki düğmenin iznini aynı kuraldan (isAdmin(user.role)) verir", () => {
  const page = read("src/app/panel/kasa/page.tsx");
  assert.match(page, /admin=\{admin \? \{ check: asilposPhoto\.check, bankPos: report\?\.bankPos \?\? null, canWrite: isAdmin\(user\.role\) \} : null\}/);
  // Formun ve ay geçmişinin kümülatif satırı: ikisi de aynı izinle
  assert.match(page, /okcAdmin: okcAdminView\(report, photoInfo\?\.readings \?\? \[\], prevOkc\.cum \?\? null, isAdmin\(user\.role\), para\)/);
  assert.match(page, /okcAdminView\(r, infos\.get\(r\.id\)\?\.readings \?\? \[\], lastCum, isAdmin\(user\.role\), para\)/);
  assert.equal([...page.matchAll(/okcAdminView\(/g)].length, 3, "iki çağrı ve tanım");
});

test("Kümülatifi temizle: müdür kümülatifi görür, düğmeyi görmez; yönetici ikisini de görür", async () => {
  const { CardDetail } = await components();
  const view = { reportId: 7, cumTotal: 1_259_350, cumVat: 118_943.94, outside: null, note: null };
  const html = (canClear: boolean) => renderToStaticMarkup(createElement(CardDetail, { report: REPORT, audience: "admin", okcAdmin: { ...view, canClear }, kasa: "Eski kasa", cardExtra: null, para: paraBicimi("TRY") }));
  const manager = html(false);
  assert.match(manager, /Kümülatif \(cihaz açılışından beri\)/, "müdür kümülatifi okur (kasa.rakam)");
  assert.ok(!manager.includes("Kümülatifi temizle"), "müdürde düğme var");
  assert.ok(html(true).includes("Kümülatifi temizle"), "yöneticide düğme yok");
});

test("Banka POS'a yaz: müdür okunan tutarı görür, düğmeyi görmez; yönetici ikisini de görür", async () => {
  const { AsilposPhotoCard } = await components();
  const html = (canWrite: boolean) =>
    renderToStaticMarkup(paraKapsaminda(createElement(AsilposPhotoCard, { date: "2026-12-04", branchId: "kadikoy", state: PHOTO_STATE, storage: false, reading: "on", admin: { check: CHECK, bankPos: null, canWrite } })));
  const manager = html(false);
  assert.match(manager, /Fotoğrafta 995/, "müdür okunan tutarı görür");
  assert.ok(!manager.includes("Banka POS&#x27;a yaz") && !manager.includes("Banka POS'a yaz"), "müdürde düğme var");
  assert.match(html(true), /Banka POS(&#x27;|')a yaz/, "yöneticide düğme yok");
});

// Üçüncü düğme: kayıtlı raporun "Fotoğrafı sil"i (formda ve ay geçmişinin penceresinde). deleteStoredPhoto requireAdmin
// ister; ekran eskiden rakam gören rolün bayrağına (form: photoUi.admin, pencere: sabit `admin`) bakıyordu
test("sunucu: Fotoğrafı sil hâlâ requireAdmin ister", () => {
  const gate = allActionGates(root).find((a) => a.name === "deleteStoredPhoto")?.gates.map((g) => `${g.kind}(${g.args.join(",")})`).join(" ");
  assert.equal(gate, "requireAdmin(sube)");
});

test("ekran: Fotoğrafı sil formda ve ay geçmişinde aynı kuraldan (isAdmin(user.role)) gelir; Onaylar'da hiç yok", () => {
  const page = read("src/app/panel/kasa/page.tsx");
  assert.equal([...page.matchAll(/canDeletePhoto=\{isAdmin\(user\.role\)\}/g)].length, 2, "form ve ay geçmişi");
  assert.match(read("src/app/panel/kasa/cash-form.tsx"), /<SavedPhotos [^>]*canDelete=\{canDeletePhoto\}/);
  assert.match(read("src/app/panel/kasa/cash-history.tsx"), /<ReportSheet[\s\S]*?canDeletePhoto=\{canDeletePhoto\}/);
  assert.match(read("src/app/panel/kasa/report-sheet.tsx"), /<SavedPhotos photos=\{photos\} diffs=\{\[\]\} canDelete=\{canDeletePhoto\} \/>/);
  assert.match(read("src/app/panel/onaylar/kasa-cards.tsx"), /<SavedPhotos [^>]*canDelete=\{false\}/);
  // SavedPhotos'u başka yer kullanmıyor (yeni kullanım bu testi de güncellemeli)
  const users = ["src/app/panel/kasa/cash-form.tsx", "src/app/panel/kasa/report-sheet.tsx", "src/app/panel/onaylar/kasa-cards.tsx"];
  for (const f of users) assert.equal([...read(f).matchAll(/<SavedPhotos\b/g)].length, 1, f);
});

test("Fotoğrafı sil: müdür fotoğrafları görür, düğmeyi görmez; yönetici ikisini de görür", async () => {
  const require = createRequire(import.meta.url);
  const marker = require.resolve("server-only");
  require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const { SavedPhotos } = await import("../src/app/panel/kasa/cash-photos");
  const photos = [{ id: 41, kind: "kasa-okc", createdAt: "2026-12-04T21:05:00.000Z", byName: "Ayşe", from: null }] as unknown as Parameters<typeof SavedPhotos>[0]["photos"];
  const html = (canDelete: boolean) => renderToStaticMarkup(createElement(SavedPhotos, { photos, diffs: [], canDelete }));
  const manager = html(false);
  assert.match(manager, /Fotoğraflar/, "müdür fotoğrafları görür");
  assert.match(manager, /Ayşe/);
  assert.ok(!manager.includes("Fotoğrafı sil"), "müdürde düğme var");
  assert.ok(!manager.includes("Kaldırılmasını iste"), "müdüre personelin isteği düğmesi de çıkmaz");
  assert.ok(html(true).includes("Fotoğrafı sil"), "yöneticide düğme yok");
});
