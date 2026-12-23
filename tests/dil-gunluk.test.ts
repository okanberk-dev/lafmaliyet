/**
 * Günlük işlerin ekranları iki dilde (docs/DIL.md): Kontrol listeleri, Vardiya, Personel, Karaoke, Ödemeler, Özel günler,
 * Harcamalar, İşçilik / ciro, personelin Yardım'ı. Türkçe yazımı öteki testler sabitler; burada onların görmediği Türkçe
 * metinler ve İngilizcenin davranışı durur.
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { gecmisMetin } from "../src/app/panel/giderler/gecmis-metin";
import { harcamaMetin } from "../src/app/panel/harcamalar/harcama-metin";
import type { CategoryRow, EntryRow } from "../src/app/panel/harcamalar/monthly-expenses";
import { expenseBreakdowns } from "../src/app/panel/harcamalar/summary";
import { kontrolMetin } from "../src/app/panel/kontrol/kontrol-metin";
import { belgeMetin } from "../src/app/panel/personel/belge-metin";
import { personelMetin } from "../src/app/panel/personel/personel-metin";
import { vardiyaMetin } from "../src/app/panel/vardiya/vardiya-metin";
import { pendingRulesNotice } from "../src/lib/bordro/rules";
import { partTimeUnlinkedText } from "../src/lib/calc/engine/model-tanimlari";
import * as k from "../src/lib/checklists";
import { listBlock } from "../src/lib/checklist-month";
import { listeAyMetin } from "../src/lib/checklist-month-metin";
import { cozHata } from "../src/lib/dil/hata";
import { giderHata } from "../src/lib/giderler-hata-metin";
import { fromMonthAblative, sgkOffLegalText, versionValueText } from "../src/lib/month-settings";
import { advanceProblem, balanceWarning } from "../src/lib/staff-advances";
import { docInputProblem, docKindCountryProblem, docStatusText, docTitle } from "../src/lib/staff-docs";
import { calisanYokMetni } from "../src/lib/sube-tipi";
import * as v from "../src/lib/vardiya";
import { applyDraft, draftSummary, draftToCells, shiftDraftSystem, SHIFT_DRAFT_SYSTEM } from "../src/lib/vardiya-taslak";

/** `server-only` taşıyan modül testte boş işaretle yüklenir */
async function sunucu<T>(yol: string): Promise<T> {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  return (await import(yol)) as T;
}

const hazir: v.ShiftPreset[] = [
  { key: "morning", label: "Sabahçı", startMin: 540, endMin: 1080 },
  { key: "evening", label: "Akşamcı", startMin: 960, endMin: 1500 },
];

test("vardiya: kutunun İngilizcesi Türkçe kayıtla aynı hücreye okunur", () => {
  for (const cell of [
    { kind: "off", note: null },
    { kind: "off", note: "raporlu" },
    { kind: "work", startMin: 600, endMin: 1080, note: "kasa" },
  ] as v.ShiftCell[])
    for (const dil of ["tr", "en"] as const) {
      const p = v.parseShiftCell(v.formatShiftCell(cell, dil));
      assert.deepEqual(p.ok && p.cell, cell, dil);
    }
  assert.equal(v.formatShiftCell({ kind: "off", note: null }, "en"), "Off");
  assert.equal(v.formatShiftCell({ kind: "off", note: null }), "İzin");
});

test("vardiya: hazır vardiyanın harfi ve kısaltması kişinin dilinde", () => {
  assert.deepEqual(hazir.map((p) => v.presetShort(p)), ["S", "A"]);
  assert.deepEqual(hazir.map((p) => v.presetShort(p, "en")), ["M", "E"]);
  assert.equal(v.expandShiftAbbr(hazir, "m till", "en"), "09:00–18:00 till");
  assert.equal(v.expandShiftAbbr(hazir, "Evening", "en"), "16:00–01:00");
  assert.equal(v.expandShiftAbbr(hazir, "s", "en"), "09:00–18:00", "Türkçe kısaltma İngilizcede de okunur");
  assert.equal(v.expandShiftAbbr(hazir, "m"), "m", "Türkçede yeni kısaltma yok");
});

test("vardiya: hafta, gün ve saat yazımı", () => {
  assert.deepEqual([v.weekLabel("2026-11-23", "en"), v.weekLabel("2026-11-30", "en"), v.weekLabel("2026-12-28", "en")], ["23–29 November 2026", "30 November – 6 December 2026", "28 December 2026 – 3 January 2027"]);
  assert.equal(v.dayLong("2026-11-23", 0, "en"), "Monday 23 November");
  assert.equal(v.dayHeading("2026-11-30", 0, true, "en"), "Mon 30 Nov");
  assert.deepEqual([0, 2400, 2250, 440].map((n) => v.hoursLabel(n, "en")), ["0 h", "40 h", "37.5 h", "7 h 20 min"]);
  assert.deepEqual([0, 2400, 2250, 440].map((n) => v.hoursLabel(n)), ["0 sa", "40 sa", "37,5 sa", "7 sa 20 dk"]);
});

test("vardiya: okunamayan kutunun ve çakışmanın iletisi iki dilde", () => {
  const p = v.parseShiftCell("10-10");
  assert.equal(!p.ok && cozHata(p.error, "en"), "The end can’t be the same as the start.");
  assert.equal(v.staleText([{ name: "Ayşe", day: 1 }, { name: "Ali", day: 4 }], "en"), "The plan changed while you were looking at it (Ayşe, Tuesday and 1 more box); refresh the page.");
  assert.equal(cozHata(v.SHIFT_STALE, "en"), v.staleText([], "en"));
});

test("vardiya taslağı: kutular, atlananlar ve yönerge kişinin dilinde; Türkçe yönerge aynı", () => {
  assert.equal(shiftDraftSystem("tr"), SHIFT_DRAFT_SYSTEM);
  assert.match(shiftDraftSystem("en"), /written in English or Turkish/);
  assert.match(shiftDraftSystem("en"), /one short sentence in English/);
  const ctx = { branch: { id: "tuzla", name: "Tuzla" }, presets: [], people: [{ key: "p1", ref: "u:1", userId: 1, name: "Ayşe", cells: ["", "", "", "", "", "", ""] }] };
  const ham = { assignments: [{ person: "p1", newName: null, days: ["mon"], shift: "off", start: null, end: null, note: null }, { person: "p1", newName: null, days: ["tue"], shift: "morning", start: null, end: null, note: null }], unclear: null } as never;
  const en = draftToCells(ham, ctx, [], "en");
  assert.deepEqual(en.cells, [{ ref: "u:1", day: 0, text: "Off" }]);
  assert.deepEqual(en.skipped, ["Ayşe, Tuesday: this branch has no morning shift set up; write the hours."]);
  assert.deepEqual(draftToCells(ham, ctx).skipped, ["Ayşe, Salı: bu şubede hazır sabahçı vardiyası yok; saatleri yazın."]);
  assert.equal(applyDraft([{ ref: "u:1", userId: 1, name: "Ayşe", texts: ["Off", "", "", "", "", "", ""] }], en).changed, 0);
  assert.equal(draftSummary(1, 2, "en"), "1 box changed · 2 people added");
});

test("kontrol: aralık, değer, günler ve ret metinleri iki dilde", () => {
  const olcu = { min: 0.5, max: 4, unit: "°C" };
  assert.deepEqual([k.rangeText(olcu), k.rangeText(olcu, "en")], ["0,5–4 °C", "0.5–4 °C"]);
  assert.deepEqual([k.rangeText({ min: null, max: 4, unit: null }), k.rangeText({ min: null, max: 4, unit: null }, "en")], ["en çok 4", "at most 4"]);
  assert.deepEqual([k.valueText(olcu, 3.5), k.valueText(olcu, 3.5, "en")], ["3,5 °C", "3.5 °C"]);
  assert.deepEqual([[1, 2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 5], [1, 3]].map((d) => k.weekdaysText(d, "en")), ["Every day", "Weekdays", "Mon, Wed"]);
  for (const t of [k.DAY_CLOSED_TEXT, k.LIST_CHANGED_TEXT]) assert.ok(k.refreshNeeded(t) && k.refreshNeeded(cozHata(t, "en")));
  assert.equal(k.refreshNeeded("Notu yazın"), false);
});

test("kontrol: ölçüm İngilizcede noktayla okunur, iki türlü okunan sayı sorulur; Türkçede ikisi de ondalıktır", () => {
  assert.deepEqual(["3.5", "-18", "−18", "1,5", "abc"].map((r) => k.parseReading(r, false, "en")), [3.5, -18, -18, null, null]);
  assert.deepEqual(["3.5", "3,5", "1,5"].map((r) => k.parseReading(r)), [3.5, 3.5, 1.5]);
  assert.match(k.readingError("1,5", "Enter the number", "en"), /two ways/);
  assert.equal(k.readingError("abc", "Enter the number", "en"), "Enter the number");
  assert.equal(k.readingError("1,5", "Sayıyı yazın"), "Sayıyı yazın");
});

test("kontrol: aylık belgenin satırları şubenin dilinde", () => {
  const girdi = { lite: { name: "Açılış", opensAt: "08:00", dueAt: "10:30", run: null }, run: null, items: [{ id: 1, label: "Vitrin", type: "check" as const, section: null, hint: null, required: true, unit: null, min: null, max: null }], answers: [] };
  assert.deepEqual([listBlock(girdi).stateText, listBlock(girdi).items[0].answer], ["Doldurulmadı", "Yanıtsız"]);
  assert.deepEqual([listBlock(girdi, "en").stateText, listBlock(girdi, "en").items[0].answer], ["Not filled in", "Not answered"]);
});

test("personel belgeleri: durum, ad ve ret metinleri iki dilde", () => {
  const bugun = "2026-12-14";
  assert.deepEqual([null, "2027-03-12", "2026-12-20", "2026-12-15", "2026-12-14", "2026-12-13", "2026-12-09"].map((d) => docStatusText(d, bugun)), ["Süresiz", "12.03.2027 tarihine kadar", "6 gün kaldı", "Yarın bitiyor", "Bugün bitiyor", "Dün bitti", "5 gün önce bitti"]);
  assert.deepEqual([null, "2027-03-12", "2026-12-20", "2026-12-15", "2026-12-09"].map((d) => docStatusText(d, bugun, "en")), ["No end date", "Until 12.03.2027", "6 days left", "Ends tomorrow", "Ended 5 days ago"]);
  assert.equal(docTitle({ kind: "saglik", label: "portör" }, "en"), "Health report · portör", "yazılan ad olduğu gibi");
  assert.equal(cozHata(docInputProblem({ kind: "diger", label: "", issuedOn: null, validUntil: null })!, "en"), "Write the document’s name");
  assert.equal(docKindCountryProblem("sgk", "KE"), "SGK işe giriş belgesi bu kişinin şubesinin ülkesinde kullanılmaz; başka bir tür seçin.");
  assert.equal(docKindCountryProblem("sgk", "KE", null, "en"), "Social security registration isn’t used in the country of this person’s branch; choose another type.");
  assert.equal(calisanYokMetni("avans", null), "Önce Maaşlar'dan çalışanları ekleyin; avanslar burada kişi kişi tutulur.");
  assert.equal(calisanYokMetni("belge", null, "en"), "Add the staff in Payroll first; their documents are entered here, person by person.");
});

test("personel avansı: ret ve uyarı iki dilde", () => {
  const ret = advanceProblem({ kind: "kesinti", amount: 100, date: "2026-12-14" }, { balance: 50, today: "2026-12-14" })!;
  assert.deepEqual([ret, cozHata(ret, "en")], ["Kesinti kalan avansı aşamaz", "The deduction can’t be more than the advance balance"]);
  assert.equal(balanceWarning(200, 100, "en")?.title, "The advance balance is more than one month’s net pay");
});

test("maaşlar: ay değeri, SGK uyarısı, bordro kuralı ve bağlantı metinleri iki dilde", () => {
  assert.deepEqual([versionValueText("isverenSgk", 0.1975), versionValueText("isverenSgk", 0.1975, "en")], ["%19,75", "19.75%"]);
  assert.deepEqual([fromMonthAblative("2027-01"), fromMonthAblative("2027-01", "en")], ["Ocak 2027'den", "January 2027"]);
  assert.match(sgkOffLegalText({ month: "2026-12", value: 0.1575 }, 0.1975, "en"), /December 2026/);
  assert.match(sgkOffLegalText({ month: "2026-12", value: 0.1575 }, 0.1975, "en"), /15\.75%/);
  assert.equal(pendingRulesNotice(2030, "en"), "The payroll and withholding tax rules for 2030 haven’t been entered yet (worked out with 2027).");
  assert.match(partTimeUnlinkedText([{ name: "Ayşe" }]), /^Ayşe: Vardiya kişisi bağlı değil/);
  assert.match(partTimeUnlinkedText([{ name: "Ayşe" }], "en"), /^Ayşe: not linked to a person in Shifts/);
});

test("sabit giderin hatırlatıcı cümlesi: Türkçesi bugünkü, İngilizcede tutar ve ay İngilizce yazılır", async () => {
  const { fixedReminderMessage } = await sunucu<typeof import("../src/server/data/fixed-follow")>("../src/server/data/fixed-follow");
  const r = { updated: [{ title: "Kira", from: 192000, to: 240000 }], later: [{ title: "Kira", month: "2027-01", amount: 1250 }], manual: [] };
  assert.equal(fixedReminderMessage(r)?.replaceAll("\u00a0", " "), "Ödemeler'deki “Kira” hatırlatıcısı da güncellendi: 192.000 ₺ → 240.000 ₺ (KDV dahil). Ödemeler'deki “Kira” hatırlatıcısı Ocak 2027 itibarıyla 1.250 ₺ (KDV dahil) sayılır; nakit planı da öyle öder.");
  assert.equal(fixedReminderMessage(r, "en")?.replaceAll("\u00a0", " "), "The “Kira” reminder in Payments was updated too: 192,000 ₺ → 240,000 ₺ (VAT included). The “Kira” reminder in Payments counts as 1,250 ₺ (VAT included) from January 2027; the cash plan pays it that way too.");
  assert.equal(fixedReminderMessage({ updated: [], later: [], manual: [] }, "en"), null);
});

test("harcamalar: döküm satırları iki dilde; yazılan ad ve açıklama olduğu gibi", () => {
  const c = { id: 1, name: "Reklam", panelGroup: "reklam", invoiceCategory: "reklam", invoiceCategoryName: "Reklam & Tabela" } as unknown as CategoryRow;
  const e = { id: 7, categoryId: 1, date: "2026-12-05", description: "", note: "ilk", photoId: 3, amount: 1250 } as unknown as EntryRow;
  const f = { id: 9, categoryId: 1, date: "2026-12-06", supplier: "Örnek Tabela", net: 100, invoiceCategory: "Reklam & Tabela" };
  const yaz = (dil?: "en") => {
    const d = expenseBreakdowns("2026-12", [c], [e], [f], false, dil);
    return [d.offInvoice[0].rows[0].label, d.offInvoice[0].rows[0].sub, d.fromInvoices[0].note, d.fromInvoices[0].rows[0].sub, d.fromInvoices[0].rows[0].label];
  };
  assert.deepEqual(yaz(), ["Harcama", "05.12.2026 · ilk · fişli", "“Reklam & Tabela” faturaları", "06.12.2026 · faturadan (Reklam & Tabela, KDV hariç)", "Örnek Tabela"]);
  assert.deepEqual(yaz("en"), ["Spending", "05.12.2026 · ilk · with receipt", "“Reklam & Tabela” invoices", "06.12.2026 · from an invoice (Reklam & Tabela, excl. VAT)", "Örnek Tabela"]);
});

test("cümle parçası olan metnin başındaki ve sonundaki boşluk iki dilde de durur", async () => {
  const bosluk = (x: string) => `${/^\s/.test(x)}-${/\s$/.test(x)}`;
  const farkli: string[] = [];
  for (const katalog of [belgeMetin, gecmisMetin, giderHata, harcamaMetin, kontrolMetin, listeAyMetin, personelMetin, vardiyaMetin] as unknown as Record<"tr" | "en", Record<string, unknown>>[])
    for (const [k, tr] of Object.entries(katalog.tr)) {
      const yaz = (v: unknown) => (typeof v === "function" ? (v as (...a: unknown[]) => unknown)("X", "Y", "Z", "T", "U") : v);
      const [a, b] = [yaz(tr), yaz(katalog.en[k])];
      if (typeof a === "string" && typeof b === "string" && bosluk(a) !== bosluk(b)) farkli.push(k);
    }
  assert.deepEqual(farkli, []);
});
