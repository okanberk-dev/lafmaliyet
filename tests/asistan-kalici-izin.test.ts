// Asistanın kalıcı izni, saf (docs/ASISTAN-ISLEMLER.md § 1.24): izne açık üç iş (yüksek riskli, kartla geri alınamayan, listede
// olmayan iş kapalı), taslağın sınırları (90 gün, kayıt, para), günü, girdisi, sınır aşımı, sonuç ve kapanış sözleri iki dilde,
// işlem geçmişinin aracısı, kartın süresi, sabah işinin adımı. Kaynak taraması: "izni verenin adına" bağlamını yalnız koşucu
// açar, uygulama yalnız kartın Onayla yoluyla, izin yolu modele ve ses kanalına açılmaz, yedek ve şube kuralları.
// Uçtan uca (gerçek Postgres): tests/asistan-kalici-izin-db.test.ts. Çalıştırma: npx tsx --test tests/asistan-kalici-izin.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { activityViaLine, activityViaView, assistantStandingVia, isActivityVia, isPanelAssistantVia } from "../src/lib/activity-via";
import { searchGuides } from "../src/lib/assistant/guides";
import { izinMesajlari } from "../src/lib/assistant/izin-mesajlari";
import {
  checkStandingDraft,
  describeStanding,
  isoWeekday,
  moneyTotal,
  STANDING_CARD_MS,
  STANDING_CLOSE_REASONS,
  STANDING_DAY_CHOICES,
  STANDING_MAX_ACTIVE,
  STANDING_MAX_DAYS,
  STANDING_MAX_RECORDS,
  STANDING_RUN_STATUSES,
  STANDING_TOOLS,
  standingBreach,
  standingCloseText,
  standingDue,
  standingEnd,
  standingExpiresAt,
  standingInput,
  standingLabel,
  standingNeedsBranch,
  standingRunOf,
  standingRunText,
  standingTemplateOf,
  standingToolRefusal,
  type StandingDraft,
} from "../src/lib/assistant/kalici-izin";
import { izinMetin } from "../src/lib/assistant/kalici-izin-metin";
import { OP_META } from "../src/lib/assistant/op-contract";
import { OP_NAMES } from "../src/lib/assistant/op-specs";
import { cardHistoryLine, cardStanding, IZIN_HISTORY_TAIL, OP_TTL_MS, OP_UNDO_MS, type OpCard } from "../src/lib/assistant/ops";
import { SORMA_SINIFI, type SormaSinifi } from "../src/lib/assistant/sorma-sinifi";
import { TABLE_RULES } from "../src/lib/backup/format";
import { asistanIzniStep } from "../src/lib/job-health";
import { DISA_AKTARMA_TABLOLARI } from "../src/lib/sube-disa-aktarma";

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
/** Yorumsuz kaynak (yorumdaki adlar taramayı yanıltmasın) */
const kod = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const walk = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));

const RET = izinMetin.tr.ret;
const URUN = { kalem: "11111111-1111-4111-8111-111111111111", urun: "Latte" };
const draft = (o: Partial<StandingDraft> = {}): StandingDraft => ({
  tool: "vardiya_hafta_kopyala",
  template: { hedef: "gelecek_hafta" },
  branch: "tuzla",
  weekdays: [7],
  maxRecords: 20,
  maxMoney: 5000,
  days: 30,
  ...o,
});
const ret = (o: Partial<StandingDraft>) => {
  const r = checkStandingDraft(draft(o));
  return r.ok ? null : r.error;
};

// ---------------------------------------------------------------- hangi işe izin verilir

test("izne açık işler yalnız üç: düşük ya da orta riskli, kartla geri alınan, yöneticinin işi", () => {
  assert.deepEqual([...STANDING_TOOLS].sort(), ["urun_satisa_ac", "urun_tukendi_yap", "vardiya_hafta_kopyala"]);
  for (const t of STANDING_TOOLS) {
    assert.notEqual(OP_META[t].risk, "yuksek", t);
    assert.equal(OP_META[t].undo, "kart", t);
    assert.equal(standingToolRefusal(t), null, t);
  }
});

test("listede olmayan her iş ret: para, fiyat, ücret, stok, sayım, silme; satırda kalsa da çalışmaz", () => {
  const disarida = OP_NAMES.filter((n) => !(STANDING_TOOLS as readonly string[]).includes(n));
  assert.ok(disarida.length > 20);
  for (const t of disarida) {
    const beklenen = OP_META[t].risk === "yuksek" ? RET.yuksek : RET.kapali;
    assert.equal(standingToolRefusal(t), beklenen, t);
    assert.equal(ret({ tool: t }), beklenen, t);
    assert.deepEqual(standingTemplateOf(t, {}), { ok: false }, t);
    assert.equal(standingLabel(t), "–", `${t}: aracın adı ekrana düşmez`);
  }
  for (const t of ["yok_boyle", 42, null, undefined, "__proto__", "constructor", ["urun_tukendi_yap"]]) assert.equal(ret({ tool: t }), RET.islemYok, String(t));
});

/** Kararı veren sunucu işlevi ("server-only" sahte) */
function karar() {
  const require = createRequire(import.meta.url);
  const id = require.resolve("server-only");
  require.cache[id] = { id, filename: id, loaded: true, exports: {} } as unknown as NodeJS.Module;
  return (require("../src/server/assistant-ops/izin-kapisi") as typeof import("../src/server/assistant-ops/izin-kapisi")).sormadanYapilirMi;
}

test("sormadan yapılır mı: tek işlev, tek tablo; yalnız 'hemen' sınıfı, sınıfı olmayan iş sorulur", () => {
  const sormadan = karar();
  assert.deepEqual(OP_NAMES.filter((n) => sormadan(n)).sort(), [...STANDING_TOOLS].sort(), "bugün yalnız izne açık üç iş");
  assert.deepEqual(Object.keys(SORMA_SINIFI).sort(), [...STANDING_TOOLS].sort(), "öteki işlerin sınıfı yok");
  // Öteki sınıflar ve sınıfsız iş sorulur
  for (const sinif of ["ikiKez", "hic", undefined, "HEMEN", true] as unknown as SormaSinifi[]) assert.equal(sormadan("urun_tukendi_yap", { urun_tukendi_yap: sinif }), false, String(sinif));
  assert.equal(sormadan("urun_tukendi_yap", {}), false);
  // Tabloya yanlışlıkla "hemen" yazılsa da yüksek riskli ya da kartla geri alınmayan iş sorulur
  const riskli = OP_NAMES.filter((n) => OP_META[n].risk === "yuksek" || OP_META[n].undo !== "kart");
  assert.ok(riskli.length > 5);
  for (const n of riskli) assert.equal(sormadan(n, { [n]: "hemen" }), false, n);
  for (const n of ["yok_boyle", "", 42, null, undefined, "__proto__", "constructor", ["urun_tukendi_yap"]]) assert.equal(sormadan(n), false, String(n));
});

test("kaynak: kararı izin kapısının ikisi ve sabah işi bu işlevden okur; tabloyu başka dosya okumaz", () => {
  const kapi = kod("src/server/assistant-ops/izin-kapisi.ts");
  assert.equal(kapi.match(/sormadanYapilirMi\((row\.)?tool\)/g)?.length, 2, "kart açılırken ve onaylanırken");
  assert.match(kod("src/server/kalici-izin.ts"), /!sormadanYapilirMi\(row\.tool\)/);
  const okuyan = walk("src").filter((p) => /\bSORMA_SINIFI\b/.test(kod(p)) && p !== "src/lib/assistant/sorma-sinifi.ts");
  assert.deepEqual(okuyan, ["src/server/assistant-ops/izin-kapisi.ts"]);
});

test("taslak: kalıp, şube, gün, kayıt ve para sınırı, en çok 90 gün", () => {
  const ok = checkStandingDraft(draft({ weekdays: [7, 1, 1] }));
  assert.ok(ok.ok);
  assert.deepEqual(ok.grant, { tool: "vardiya_hafta_kopyala", template: { hedef: "gelecek_hafta" }, branch: "tuzla", weekdays: [1, 7], maxRecords: 20, maxMoney: 5000, days: 30 });
  assert.equal(ret({ days: STANDING_MAX_DAYS }), null, "90 gün olur");
  for (const days of [91, 0, -1, 365, 1.5, "30", null]) assert.equal(ret({ days }), "Kalıcı izin en çok 90 gün geçerli olur.", String(days));
  assert.deepEqual([...STANDING_DAY_CHOICES], [7, 30, 60, 90]);
  assert.equal(STANDING_MAX_ACTIVE, 10);
  for (const weekdays of [[], [8], [0], [1.5], ["1"], "1", null]) assert.equal(ret({ weekdays }), RET.gun, String(weekdays));
  for (const maxRecords of [0, -1, STANDING_MAX_RECORDS + 1, 1.5, "20", null]) assert.equal(ret({ maxRecords }), RET.kayit(String(STANDING_MAX_RECORDS)), String(maxRecords));
  for (const maxMoney of [-1, Number.NaN, Number.POSITIVE_INFINITY, null, "5"]) assert.equal(ret({ maxMoney }), RET.para, String(maxMoney));
  for (const branch of [null, "", "x'; drop", 4]) assert.equal(ret({ branch }), RET.sube, String(branch));
  for (const template of [null, {}, { hedef: "yarin" }, { hedef: "bu_hafta", fazla: 1 }]) assert.equal(ret({ template }), RET.ayrinti);
  // Menü işinde şube yok, para sınırı sıfır; ürün site menüsündeki kalemiyle bağlı
  const menu = checkStandingDraft(draft({ tool: "urun_tukendi_yap", template: URUN, maxMoney: 999 }));
  assert.ok(menu.ok);
  assert.deepEqual([menu.grant.branch, menu.grant.maxMoney, menu.grant.template], [null, 0, URUN]);
  for (const template of [{ urun: "Latte" }, { kalem: "", urun: "Latte" }, { ...URUN, urun: " " }, { ...URUN, fiyat: 1 }]) assert.equal(ret({ tool: "urun_tukendi_yap", template }), RET.urun);
});

test("90 gün: verilişinden sayılır; satırda daha uzun yazılmış olsa da", () => {
  const verildi = new Date("2026-12-21T05:00:00Z");
  assert.equal(standingExpiresAt(verildi, 30).toISOString(), "2027-01-20T05:00:00.000Z");
  assert.equal(standingExpiresAt(verildi, 400).toISOString(), "2027-03-21T05:00:00.000Z");
  assert.equal(standingEnd({ createdAt: verildi, expiresAt: new Date("2028-01-01T00:00:00Z") }).toISOString(), "2027-03-21T05:00:00.000Z");
  assert.equal(standingEnd({ createdAt: verildi, expiresAt: new Date("2027-01-01T00:00:00Z") }).toISOString(), "2027-01-01T00:00:00.000Z");
});

// ---------------------------------------------------------------- çalışma

test("sınır: kayıt sayısı, para etkisinin mutlak toplamı; bilinmeyen etki sınırı aşmış sayılır", () => {
  const m = (delta: number) => ({ kind: "personel" as const, label: "Günlük", month: "2026-12", delta });
  const s = (maxRecords: number, maxMoney: number) => ({ maxRecords, maxMoney });
  assert.equal(standingBreach(s(5, 2000), 5, [m(1500)]), null, "sınırın kendisi içeride");
  assert.deepEqual(standingBreach(s(4, 2000), 5, [m(1500)]), { kod: "kayit", deger: 5, sinir: 4 });
  assert.deepEqual(standingBreach(s(5, 1000), 2, [m(1500)]), { kod: "para", deger: 1500, sinir: 1000 });
  assert.deepEqual(standingBreach(s(5, 1000), 2, [m(800), m(-800)]), { kod: "para", deger: 1600, sinir: 1000 }, "artı ve eksi birbirini silmez");
  assert.equal(standingBreach(s(50, 0), 0, []), null);
  assert.deepEqual(standingBreach(s(50, 0), null, []), { kod: "kayitOkunamadi" });
  assert.deepEqual(standingBreach(s(50, 0), Number.NaN, []), { kod: "kayitOkunamadi" });
  assert.deepEqual(standingBreach(s(9999, 0), STANDING_MAX_RECORDS + 1, []), { kod: "kayit", deger: STANDING_MAX_RECORDS + 1, sinir: STANDING_MAX_RECORDS }, "satırda sınır büyük yazılsa da");
  assert.deepEqual(standingBreach(s(50, 1e9), 1, [], false), { kod: "paraBilinmiyor" });
  assert.deepEqual(standingBreach(s(50, 1e9), 1, [m(Number.NaN)]), { kod: "paraBilinmiyor" });
  assert.deepEqual(standingBreach(s(50, 1e9), 1, [{ ...m(5), birim: "KES" }]), { kod: "paraBilinmiyor" });
  assert.equal(moneyTotal([m(0.105), m(-0.1)]), 0.21);
});

test("gün: haftanın günü (1 pazartesi … 7 pazar); bugün çalıştıysa yeniden çalışmaz", () => {
  assert.deepEqual(["2026-12-21", "2026-12-27", "2027-01-01"].map(isoWeekday), [1, 7, 5]);
  assert.equal(standingDue({ active: true, weekdays: [1], lastRunDay: null }, "2026-12-21"), true);
  assert.equal(standingDue({ active: true, weekdays: [1], lastRunDay: "2026-12-21" }, "2026-12-21"), false);
  assert.equal(standingDue({ active: true, weekdays: [2], lastRunDay: null }, "2026-12-21"), false);
  assert.equal(standingDue({ active: false, weekdays: [1], lastRunDay: null }, "2026-12-21"), false);
});

test("girdi yalnız kalıptan; okunuşu iki dilde, bozuk kalıpta işin adı", () => {
  assert.deepEqual(standingInput("vardiya_hafta_kopyala", { hedef: "gelecek_hafta" }, "2026-12-27"), { kaynakHafta: "2026-12-27", hedefHafta: "2027-01-03" });
  assert.deepEqual(standingInput("vardiya_hafta_kopyala", { hedef: "bu_hafta" }, "2026-12-21"), { kaynakHafta: "2026-12-14", hedefHafta: "2026-12-21" });
  assert.deepEqual(standingInput("urun_satisa_ac", URUN, "2026-12-21"), { urun: "Latte" });
  assert.match(describeStanding("vardiya_hafta_kopyala", { hedef: "gelecek_hafta" }), /boş vardiya hücreleri bu haftadan doldurulur\. Yazılmış hücreye dokunulmaz/);
  assert.match(describeStanding("vardiya_hafta_kopyala", { hedef: "gelecek_hafta" }, "en"), /^The empty shift cells of next week/);
  assert.equal(describeStanding("vardiya_hafta_kopyala", { hedef: "x" }), izinMetin.tr.is.vardiya_hafta_kopyala);
  assert.deepEqual(STANDING_TOOLS.map(standingNeedsBranch), [true, false, false]);
});

test("sonuç: bozuk kayıt okunmaz; her durum, neden ve kapanış iki dilde yazılır, teknik ad geçmez", () => {
  assert.equal(standingRunOf(null), null);
  assert.equal(standingRunOf({ day: "2026-12-21", at: "x", status: "uydurma" }), null);
  const kart = { day: "2026-12-21", at: "x", status: "kart", neden: { kod: "kayit", deger: 12, sinir: 5 }, opId: "abc" };
  const run = standingRunOf({ ...kart, fazla: 1 });
  assert.ok(run, "okunur");
  assert.deepEqual(run, kart);
  assert.match(standingRunText(run, "tr"), /^12 kayıt değişecekti, izninizin sınırı 5\. Yazılmadı/);
  assert.match(standingRunText(run, "en"), /^12 records would have changed/);
  assert.match(standingRunText({ ...run, neden: { kod: "para", deger: 1500, sinir: 1000 } }, "tr"), /1\.500.*1\.000/);
  for (const dil of ["tr", "en"] as const) {
    for (const status of STANDING_RUN_STATUSES) assert.ok(standingRunText({ day: "", at: "", status }, dil).length > 3, status);
    for (const r of STANDING_CLOSE_REASONS) assert.ok(standingCloseText(r, dil).length > 3, r);
    assert.equal(standingCloseText("bilinmeyen", dil), izinMetin(dil).kapanis.kullanici);
    const metinler = JSON.stringify(izinMetin(dil), (_, v) => (typeof v === "function" ? v("5", "6") : v));
    assert.doesNotMatch(metinler, /Claude|Anthropic|model|cron|assistant_|lafmaliyet/i, dil);
  }
});

test("işlem geçmişinin aracısı 'kalıcı izin #N'; panel asistanının işi sayılır", () => {
  const via = assistantStandingVia(4);
  assert.equal(via, "asistan:izin:4");
  assert.ok(isActivityVia(via) && isPanelAssistantVia(via));
  for (const v of ["asistan:izin:0", "asistan:izin:x", "asistan:izin:", "asistan:izin:4;"]) assert.equal(isActivityVia(v), false, v);
  assert.deepEqual(activityViaView(via), { assistant: true, onBehalf: false, text: "asistan aracılığıyla", step: "kalıcı izin #4" });
  assert.equal(activityViaLine(via, "Ali"), "Ali (asistan aracılığıyla) · kalıcı izin #4");
});

test("kart: kalıcı iznin kartı 24 saat bekler ve geçmişte öyle anılır; öteki kartlar aynı", () => {
  assert.equal(STANDING_CARD_MS, 24 * 3_600_000);
  assert.ok(STANDING_CARD_MS > OP_TTL_MS && STANDING_CARD_MS > OP_UNDO_MS);
  const card = { id: "a".repeat(32), tool: "vardiya_hafta_kopyala", title: "Vardiya kopyalanacak", lines: [], warnings: [], effects: [], undo: "", undoable: true, expiresAt: "", note: null } as unknown as OpCard;
  const duz = cardHistoryLine({ card, status: "done" });
  assert.ok(!duz.includes(IZIN_HISTORY_TAIL));
  assert.equal(cardStanding(card), null);
  const izinli = { ...card, izin: 7 };
  assert.equal(cardStanding(izinli), 7);
  assert.ok(cardHistoryLine({ card: izinli, status: "done" }).includes(IZIN_HISTORY_TAIL));
  const [soru, yanit] = izinMesajlari("Ürünü Tükendi yap", { card: izinli, status: "pending" });
  assert.equal(soru.role, "user");
  assert.match(yanit.text, /Onayla'ya basmadıkça hiçbir şey değişmez/);
  assert.equal(yanit.cards?.[0].card.izin, 7);
  assert.match(izinMesajlari("Mark a product Sold out", { card: izinli, status: "done" }, "en")[1].text, /Undo/);
});

test("sabah işinin adımı: izin çalışmadıysa yazılmaz; süre yetmeyen, yapılamayan ve denetlenemeyen izin görünür", () => {
  const sifir = { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0, errors: 0 };
  assert.equal(asistanIzniStep(sifir), undefined);
  assert.deepEqual(asistanIzniStep({ ...sifir, ran: 2, applied: 1, cards: 1 }), { code: "ok", note: "1 yapıldı, 1 kart onay bekliyor" });
  assert.deepEqual(asistanIzniStep({ ...sifir, ran: 1, failed: 1, closed: 1 }), { code: "ok", note: "1 yapılamadı, 1 izin kapandı" });
  assert.deepEqual(asistanIzniStep({ ...sifir, skipped: 2 }), { code: "late", note: "2 izin süre yetmediği için çalışmadı" });
  assert.deepEqual(asistanIzniStep({ ...sifir, errors: 1 }), { code: "error", error: "1 izin denetlenemedi", note: null });
  assert.deepEqual(asistanIzniStep({ error: "süre doldu" }), { code: "error", error: "süre doldu" });
});

test("sohbet yalnız yolu söyler: rehber Ayarlar › Asistan'a götürür", () => {
  const [ilk] = searchGuides("asistana kalıcı izin vermek");
  assert.equal(ilk?.id, "asistan-kalici-izin");
  assert.equal(ilk.path, "/panel/ayarlar#asistan");
  assert.match(ilk.why, /yalnız asıl yönetici/);
});

// ---------------------------------------------------------------- kaynak taraması

test("kaynak: 'izni verenin adına' bağlamını yalnız koşucu açar; uygulama yalnız planOp ve confirmOp", () => {
  const acan = walk("src").filter((p) => /kaliciIzinAdina\(/.test(kod(p)) && p !== "src/server/kalici-izin-baglami.ts");
  assert.deepEqual(acan, ["src/server/kalici-izin.ts"]);
  const kosan = walk("src").filter((p) => /runStandingPermissions\(/.test(kod(p)) && p !== "src/server/kalici-izin.ts");
  assert.deepEqual(kosan, ["src/app/api/cron/gunluk/route.ts"]);
  const kosucu = kod("src/server/kalici-izin.ts");
  assert.doesNotMatch(kosucu, /from "@\/server\/actions\//, "koşucu hiçbir eylemi doğrudan çağırmaz");
  assert.doesNotMatch(kosucu, /\.(insert|update|delete|execute)\(/, "koşucu hiçbir tabloya kendisi yazmaz");
  assert.match(kosucu, /await planOp\(me, tool, input, \{ scope, now, standing: \{ id: row\.id \}, dil \}\)/);
  assert.match(kosucu, /await confirmOp\(me, opId, now, \[\], dil\)/);
  // Sınır onaydan önce, izin ve asistan yazımdan hemen önce yeniden sorulur
  const sira = ["planOp(", "acmaEngeli(tool", "standingBreach(row", "standingActive(row.id)", "confirmOp(me"].map((x) => kosucu.lastIndexOf(x));
  assert.deepEqual([...sira].sort((a, b) => a - b), sira);
  const kayit = kod("src/server/kalici-izin-kayit.ts");
  assert.deepEqual([...new Set([...kayit.matchAll(/\.(insert|update|delete)\(s\.(\w+)\)/g)].map((m) => m[2]))], ["assistantStanding"]);
});

test("kaynak: izinli kartı yalnız koşucu açar ve onaylar (planOp ve confirmOp kapısı); elle onayda 24 saat", () => {
  assert.match(kod("src/server/assistant-ops/plan.ts"), /izinKartiAcilir\(/);
  assert.match(kod("src/server/assistant-ops/confirm.ts"), /izinKartiOnaylanir\(/);
  const izinli = walk("src").filter((p) => /standing: \{ id: \w+\.id \}/.test(kod(p)));
  assert.deepEqual(izinli, ["src/server/kalici-izin.ts"]);
});

test("kaynak: izne açık işlerin eylemleri ekranı sarmalayıcıyla yeniler (rota işleyicisinde fırlatmaz)", () => {
  const files = new Set(STANDING_TOOLS.map((t) => `src/server/actions/${OP_META[t].action.split(":")[0]}`));
  assert.ok(files.size >= 2);
  for (const f of files) {
    const s = kod(f);
    assert.match(s, /import \{ refresh \} from "@\/server\/ekran-yenile";/, f);
    assert.doesNotMatch(s, /import \{[^}]*\brefresh\b[^}]*\} from "next\/cache"/, f);
  }
});

test("kaynak: Ayarlar'ın eylemleri yalnız asıl yöneticinin; modele ve ses kanalına açık değil; dokunma hedefi 44 px", () => {
  const eylem = kod("src/server/actions/asistan-izinleri.ts");
  const adlar = [...eylem.matchAll(/^export async function (\w+)/gm)].map((m) => m[1]);
  assert.deepEqual(adlar, ["kaliciIzinVer", "kaliciIzniKapat", "kaliciIzinKartiniAc"]);
  assert.equal((eylem.match(/const me = await asilKapisi\(\);/g) ?? []).length, adlar.length);
  assert.match(eylem, /!u\?\.active \|\| !isAnaAdmin\(u\)/);
  for (const p of [...walk("src/server/ai"), ...walk("src/server/asistan-ses"), ...walk("src/lib/asistan-ses"), ...walk("src/server/mcp"), ...walk("src/lib/mcp")])
    assert.doesNotMatch(read(p), /asistan-izinleri|kalici-izin|assistantStanding|assistant_standing/, `${p}: izin yolu asistana açılmış`);
  const ui = read("src/app/panel/ayarlar/asistan-izinleri.tsx");
  const dugmeler = ui.split("<Button").slice(1).map((d) => d.slice(0, d.indexOf(">")));
  assert.ok(dugmeler.length >= 5);
  for (const d of dugmeler) assert.match(d, /className=\{BTN\}/, d);
  assert.match(ui, /const BTN = "min-h-11";/);
  const alanlar = [...ui.matchAll(/<(?:Select|NumberInput|Checkbox)\s[^>]*/g)].map((m) => m[0]);
  assert.ok(alanlar.length >= 7);
  for (const a of alanlar) assert.match(a, /className=\{(ALAN|BTN)\}/, a);
  assert.match(kod("src/app/panel/ayarlar/asistan-card.tsx"), /\{isAnaAdmin\(me\) \? <KaliciIzinler /);
});

test("kural: izin yedeğe girmez (geri yüklenen panel kendiliğinden yazmaz); şubenin dışa aktarması ve kalıcı silmesi izni de taşır", () => {
  assert.ok((TABLE_RULES.assistant_standing as { skip?: string } | undefined)?.skip);
  assert.ok(DISA_AKTARMA_TABLOLARI.some((t) => t.tablo === "assistant_standing"));
  assert.match(kod("src/server/sube-kalici-silme.ts"), /subeSil\("assistant_standing", "[^"]+", "branch"\)/);
  const goc = read("drizzle/0169_asistan_kalici_izin.sql");
  for (const cumle of goc.split("--> statement-breakpoint")) assert.match(cumle.trim(), /^(CREATE (TABLE|INDEX) |ALTER TABLE "\w+" ADD )/, "yalnız ekleme");
  assert.match(goc, new RegExp(`in \\('${STANDING_TOOLS.join("', ?'")}'\\)`), "tablodaki liste koddakiyle aynı");
});
