/**
 * Günlük işlerin ekranları iki dilde (docs/DIL.md): Kontrol listeleri, Vardiya, Personel, Karaoke, Ödemeler, Özel günler,
 * Harcamalar, İşçilik / ciro, personelin Yardım'ı. Türkçe yazımı öteki testler sabitler; burada onların görmediği Türkçe
 * metinler ve İngilizcenin davranışı durur.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

import { gecmisMetin } from "../src/app/panel/giderler/gecmis-metin";
import { harcamaMetin } from "../src/app/panel/harcamalar/harcama-metin";
import type { CategoryRow, EntryRow } from "../src/app/panel/harcamalar/monthly-expenses";
import { expenseBreakdowns } from "../src/app/panel/harcamalar/summary";
import { nakitMetin } from "../src/app/panel/hatirlaticilar/nakit/nakit-metin";
import { odemelerMetin } from "../src/app/panel/hatirlaticilar/odemeler-metin";
import { dolulukMetin } from "../src/app/panel/karaoke/doluluk/doluluk-metin";
import { karaokeMetin } from "../src/app/panel/karaoke/karaoke-metin";
import { kontrolMetin } from "../src/app/panel/kontrol/kontrol-metin";
import { belgeMetin } from "../src/app/panel/personel/belge-metin";
import { personelMetin } from "../src/app/panel/personel/personel-metin";
import { vardiyaMetin } from "../src/app/panel/vardiya/vardiya-metin";
import { expenseBranchName } from "../src/components/panel/expense-branch-field";
import { pendingRulesNotice } from "../src/lib/bordro/rules";
import { partTimeUnlinkedText } from "../src/lib/calc/engine/model-tanimlari";
import * as k from "../src/lib/checklists";
import { compareEmptyText } from "../src/lib/branch-view";
import { EXPENSE_SHARED } from "../src/lib/branches";
import { listBlock } from "../src/lib/checklist-month";
import { reminderDriftText } from "../src/lib/cash-plan";
import { listeAyMetin } from "../src/lib/checklist-month-metin";
import { cozHata } from "../src/lib/dil/hata";
import { FIXED_ESTIMATE_DESCRIPTION } from "../src/lib/constants";
import { giderHata } from "../src/lib/giderler-hata-metin";
import { harcamaKayitMetin, kayitliAciklama, saklananAciklama } from "../src/lib/harcama-kayit-metin";
import * as isc from "../src/lib/iscilik";
import { iscilikMetin } from "../src/lib/iscilik-metin";
import { deskMessageFor, deskReply, deskWhen, deskWhenProblem } from "../src/lib/karaoke/desk";
import { karaokeOrtakMetin } from "../src/lib/karaoke/karaoke-ortak-metin";
import { longDayText, minutesText, monthsRange, percentText, weekdayRange, weekdayShort } from "../src/lib/karaoke/occupancy-text";
import { overlapConflict } from "../src/lib/karaoke/overlap";
import { durationLabel, eventMessage } from "../src/lib/karaoke/session";
import { karaokeErrorText } from "../src/lib/karaoke/sync-text";
import { CHANGE_MODE_LABELS, fromMonthAblative, sgkOffLegalText, versionValueText } from "../src/lib/month-settings";
import { advanceProblem, balanceWarning } from "../src/lib/staff-advances";
import { docInputProblem, docKindCountryProblem, docStatusText, docTitle } from "../src/lib/staff-docs";
import { calisanYokMetni } from "../src/lib/sube-tipi";
import { epostasizNotu } from "../src/lib/ozet-para";
import { allDroppedSentence } from "../src/lib/notify-recipients";
import { odemelerHata } from "../src/lib/odemeler-hata-metin";
import { odemelerOrtakMetin } from "../src/lib/odemeler-ortak-metin";
import { digestSummary, repeatLabel } from "../src/lib/reminders";
import { epostaNedeni } from "../src/lib/staff-errors";
import { unassignedText } from "../src/lib/upcoming-scope";
import { resendErrorText } from "../src/server/notify/resend-http";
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
  // Bugün olmayan listenin nedeni
  const liste = { active: true, weekdays: [1, 2, 3, 4, 5, 6, 7], opensAt: "08:00", activeFrom: "2026-10-22T14:00:00+03:00", inactiveFrom: null };
  const neden = (degisen: object, dil?: "en") => k.absentReason({ ...liste, ...degisen }, "2026-10-22", dil);
  assert.deepEqual([neden({}), neden({}, "en")], ["yarından", "from tomorrow"]);
  assert.deepEqual([neden({ active: false }), neden({ active: false }, "en")], ["pasif", "off"]);
  assert.deepEqual([neden({ weekdays: [5] }), neden({ weekdays: [5] }, "en")], ["Cum", "Fri"]);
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
  assert.match(partTimeUnlinkedText([{ name: "Ayşe" }], "en"), /^Ayşe: not linked to anyone in Shifts/);
});

test("sabit giderin hatırlatıcı cümlesi: Türkçesi bugünkü, İngilizcede tutar ve ay İngilizce yazılır", async () => {
  const { fixedReminderMessage } = await sunucu<typeof import("../src/server/data/fixed-follow")>("../src/server/data/fixed-follow");
  const r = { updated: [{ id: 1, title: "Kira", branchId: null, from: 192000, to: 240000 }], later: [{ id: 1, title: "Kira", branchId: null, from: 240000, month: "2027-01", amount: 1250 }], manual: [] };
  assert.equal(fixedReminderMessage(r)?.replaceAll("\u00a0", " "), "Ödemeler'deki “Kira” hatırlatıcısı da güncellendi: 192.000 ₺ → 240.000 ₺ (KDV dahil). Ödemeler'deki “Kira” hatırlatıcısı Ocak 2027 itibarıyla 1.250 ₺ (KDV dahil) sayılır; nakit planı da öyle öder.");
  assert.equal(fixedReminderMessage(r, "en")?.replaceAll("\u00a0", " "), "The “Kira” reminder in Payments was updated too: 192,000 ₺ → 240,000 ₺ (VAT included). The “Kira” reminder in Payments counts as 1,250 ₺ (VAT included) from January 2027; the cash plan pays it that way too.");
  assert.equal(fixedReminderMessage({ updated: [], later: [], manual: [] }, "en"), null);
  // Birden çok hatırlatıcıda adın yanına şubesi yazılır
  const iki = { updated: r.updated, later: [], manual: [{ id: 2, title: "Kira", branchId: "marina", amount: 1000, expected: 2000 }] };
  assert.match(fixedReminderMessage(iki, "tr", new Map([["marina", "Marina"]]))!, /“Kira · İşletme geneli” .*“Kira · Marina” hatırlatıcısında/);
  assert.match(fixedReminderMessage(iki, "en", new Map([["marina", "Marina"]]))!, /“Kira · Whole business” .*“Kira · Marina” reminder/);
});

test("ay seçicinin kipleri ve işletme geneli giderin adı kişinin dilinde", () => {
  assert.deepEqual(Object.values(CHANGE_MODE_LABELS), ["Şu aydan itibaren", "Yalnız bu ay"]);
  assert.deepEqual(Object.values(CHANGE_MODE_LABELS).map((t) => cozHata(t, "en")), ["From this month", "Only this month"]);
  const secim = { options: [{ id: "tuzla", name: "Tuzla" }], defaultId: "tuzla", ask: true };
  assert.deepEqual([expenseBranchName(secim, EXPENSE_SHARED), expenseBranchName(secim, EXPENSE_SHARED, "en"), expenseBranchName(secim, "tuzla", "en")], ["İşletme geneli", "Whole business", "Tuzla"]);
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

test("karaoke: çakışma sorusu, doluluk yazımları, zil ve saklanan eşitleme hatası kişinin dilinde", () => {
  const now = Date.parse("2026-10-24T17:00:00Z");
  const site = { id: 1, source: "site", status: "confirmed", paymentStatus: "paid", customerName: "Deniz", guests: 4, startsAt: "2026-10-24T17:00:00Z", endsAt: "2026-10-24T19:00:00Z", extraMinutes: 0, endedAt: null, desk: null } as unknown as Parameters<typeof overlapConflict>[0][number];
  const soru = (dil?: "en") => overlapConflict([site], "start", now, dil);
  assert.equal(soru()?.title, "Sitede rezervasyon var");
  assert.equal(soru()?.message, "Bu saatte sitede Deniz adına 20:00–22:00 rezervasyon var. Yine de başlatılsın mı?");
  assert.equal(soru("en")?.title, "There is a booking on the website");
  assert.equal(soru("en")?.message, "There is a booking on the website at this time: Deniz, 20:00–22:00. Start anyway?");

  const yaz = (dil: "tr" | "en") => [weekdayRange(0, 4, dil), weekdayShort(1, dil), percentText(0.756, dil), monthsRange(["2026-01", "2026-03"], dil), minutesText(95, dil), longDayText("2026-02-05", dil), durationLabel(0, dil), deskWhen("2026-10-24", 20, 2, dil)].map((x) => x.replaceAll("\u00a0", " "));
  assert.deepEqual(yaz("tr"), ["Pazartesi–Cuma", "Sal", "%76", "Ocak–Mart 2026", "1 sa 35 dk", "5 Şubat 2026", "0 dk", "24 Eki 20:00–22:00"]);
  assert.deepEqual(yaz("en"), ["Monday–Friday", "Tue", "76%", "January–March 2026", "1 h 35 min", "5 February 2026", "0 min", "24 Oct 20:00–22:00"]);

  const olay = (dil?: "en") => eventMessage("created", { startsAt: now, endsAt: now + 7_200_000, guests: 1, name: "Deniz", status: "requested", paymentStatus: "none" }, now, now + 600_000, dil);
  assert.deepEqual(olay(), { title: "Yeni karaoke rezervasyonu", body: "Bugün 20:00–22:00 · 1 kişi · Deniz · onay bekliyor · Oda şu an 20:10'a kadar dolu" });
  assert.deepEqual(olay("en"), { title: "New karaoke booking", body: "Today 20:00–22:00 · 1 guest · Deniz · waiting for confirmation · The room is busy until 20:10" });

  const uzak = deskWhenProblem({ date: "2027-12-24", startHour: 20, hours: 2 }, { today: "2026-10-24", minutes: 0 })!.message;
  assert.equal(uzak, "En çok 60 gün sonrası seçilebilir");
  assert.equal(cozHata(uzak, "en"), "You can choose at most 60 days ahead");
  assert.equal(karaokeErrorText("Site Ocak 2026 için eksik yanıt verdi", "en"), "The website gave an incomplete answer for January 2026");
  assert.equal(karaokeErrorText("Site yanıt vermedi (HTTP 500)", "en"), "The website didn’t answer (HTTP 500)");
  assert.equal(karaokeErrorText("Site yanıt vermedi (HTTP 500)", "tr"), "Site yanıt vermedi (HTTP 500)");
});

test("işçilik / ciro: gün ve hafta yazımı, yöntem ve boş hâl kişinin dilinde", () => {
  assert.deepEqual([isc.dayLabel("2026-11-26", "en"), isc.weekLabel("2026-11-02", "2026-11-08", "en"), isc.weekLabel("2026-10-26", "2026-11-01", "en")], ["26 Nov Thu", "2–8 Nov", "26 Oct – 1 Nov"]);
  assert.equal(isc.LABOR_METHOD, "Tam zamanlının aylık işveren maliyeti ayın günlerine eşit bölünür, part-time'ın günlük ücreti Vardiya'da çalıştığı güne yazılır (Gelir-gider'in personel kuralı); ciro KDV hariç.");
  assert.match(cozHata(isc.LABOR_METHOD, "en"), /^A full-timer’s monthly employer cost is split evenly .* revenue excl\. VAT\.$/);
  const bos = (dil?: "en") => compareEmptyText("online", [{ id: "online", name: "Örnek kanal", kind: "online" }], dil);
  assert.deepEqual(bos(), { title: "Örnek kanal seçili: kanalın kasası yok", description: "Rapor fiziksel şubelerin kasasıyla kurulur. Soldan bir şube seçin ya da şubeleri yan yana gösterin." });
  assert.equal(bos("en").title, "Örnek kanal is selected: the channel has no till");
  assert.equal(iscilikMetin("tr").kisininUcretiHesabaGirmedi(2), "2 kişinin ücreti hesaba girmedi");
  assert.equal(iscilikMetin("en").kisininUcretiHesabaGirmedi(1), "The pay of 1 person isn’t included");
});

test("ödemeler: özet, fark, tekrar ve gönderim yanıtı kişinin dilinde; dil verilmeyen çağrı Türkçe", () => {
  const nbsp = (x: string | null) => x?.replaceAll("\u00a0", " ");
  const sonuc = { count: 3, invoices: 1, prices: 2, system: 1, holds: 1, boxes: ["dünkü kontrol listeleri"] };
  assert.equal(digestSummary(sonuc), "3 hatırlatma · 1 yeni fatura · 1 fiyat onayı · dünkü kontrol listeleri · 2 zam · 1 sistem uyarısı");
  assert.equal(digestSummary(sonuc, "en"), "3 reminders · 1 new invoice · 1 price approval · 1 other section · 2 price rises · 1 system alert");
  const fark = { title: "Kira", ended: null, month: "2026-11", fixedAmount: 25000, reminderAmount: 24000 } as unknown as Parameters<typeof reminderDriftText>[0];
  assert.equal(nbsp(reminderDriftText(fark)), "Kira: Kasım 2026 döneminde sabit giderde 25.000 ₺ (KDV dahil); hatırlatıcıda 24.000 ₺");
  assert.equal(nbsp(reminderDriftText({ ...fark, ended: "2026-10" })), "Kira: sabit gider Ekim 2026 ayında bitti; hatırlatıcı Kasım 2026 döneminde hâlâ 24.000 ₺");
  assert.equal(nbsp(reminderDriftText(fark, "en")), "Kira: the fixed expense is 25,000 ₺ (incl. VAT) for November 2026; the reminder has 24,000 ₺");
  assert.deepEqual([unassignedText(2), unassignedText(1, "en")], ["2 faturanın şubesi seçilmemiş", "1 invoice has no branch chosen"]);
  assert.deepEqual([repeatLabel("monthly", "2026-11-05"), repeatLabel("monthly", "2026-11-05", null, "en"), repeatLabel("yearly", "2026-04-30", null, "en")], ["Her ay 5'inde", "Monthly on day 5", "Every year on 30 April"]);
  const not = [{ sube: { name: "Örnek", currency: "KES" }, sayi: 2 }];
  assert.equal(epostasizNotu(not), "2 ödeme kalemi hiçbir e-postaya girmiyor: şubesi başka para birimiyle çalışıyor (Örnek (KES)), Ödemeler orada kapalı, Türk lirası özetine de katılmaz");
  assert.match(epostasizNotu(not, "en") ?? "", /^2 payments aren’t in any email/);
  // Günlüğe ve bildirime Türkçesi yazılır; ekran okuyanın dilinde gösterir (epostaNedeni)
  const alan = resendErrorText(403, JSON.stringify({ message: "The ornek.com domain is not verified." }));
  assert.equal(alan, "ornek.com alan adı Resend'de doğrulanmamış; bu adresten e-posta çıkmaz. Doğrulanmış bir gönderen adresi yazın.");
  assert.match(epostaNedeni(alan, "en"), /^The domain ornek\.com isn’t verified in Resend/);
  assert.equal(epostaNedeni(resendErrorText(429, ""), "en"), "Resend is getting too many requests right now; try again a little later.");
  assert.equal(epostaNedeni(allDroppedSentence("Etkin bildirim adreslerinin", [{ email: "ayse@ornek.com", reason: "staff" }]), "en"), "Active notification addresses: all belong to staff, branch manager or inactive accounts: ayse@ornek.com (staff account).");
});

test("cümle parçası olan metnin başındaki ve sonundaki boşluk iki dilde de durur", async () => {
  const bosluk = (x: string) => `${/^\s/.test(x)}-${/\s$/.test(x)}`;
  const farkli: string[] = [];
  for (const katalog of [belgeMetin, gecmisMetin, giderHata, dolulukMetin, harcamaMetin, iscilikMetin, karaokeMetin, karaokeOrtakMetin, kontrolMetin, listeAyMetin, nakitMetin, odemelerHata, odemelerMetin, odemelerOrtakMetin, personelMetin, vardiyaMetin] as unknown as Record<"tr" | "en", Record<string, unknown>>[])
    for (const [k, tr] of Object.entries(katalog.tr)) {
      const yaz = (v: unknown) => (typeof v === "function" ? (v as (...a: unknown[]) => unknown)("X", "Y", "Z", "T", "U") : v);
      const [a, b] = [yaz(tr), yaz(katalog.en[k])];
      if (typeof a === "string" && typeof b === "string" && bosluk(a) !== bosluk(b)) farkli.push(k);
    }
  assert.deepEqual(farkli, []);
});

test("harcamalar: panelin yazdığı açıklama okuyanın dilinde, kayda yine Türkçe döner; kişinin yazdığı olduğu gibi", () => {
  const kayitli = [FIXED_ESTIMATE_DESCRIPTION, "Gelir-gider tablosundan aktarıldı", "Gelir-gider tablosundan · Kasım kampanyası"];
  assert.deepEqual([harcamaKayitMetin.tr.tahmini, harcamaKayitMetin.tr.tablodan, harcamaKayitMetin.tr.tablodanNotlu("Kasım kampanyası")], kayitli);
  assert.deepEqual(kayitli.map((x) => kayitliAciklama(x, "en")), [
    "The fixed expense’s amount excl. VAT (an estimate): write the amount you paid",
    "Moved from the Income & expenses table",
    "From the Income & expenses table · Kasım kampanyası",
  ]);
  for (const x of [...kayitli, "Reklam", ""]) {
    assert.equal(saklananAciklama(kayitliAciklama(x, "en"), "en"), x);
    assert.equal(kayitliAciklama(x), x);
    assert.equal(saklananAciklama(x), x);
  }
  assert.equal(kayitliAciklama("Reklam", "en"), "Reklam");
  const kategori = { id: 1, name: "Reklam", section: "genel", panelGroup: "reklam", monthTotal: 10 } as unknown as CategoryRow;
  const kayit = { id: 1, date: "2026-11-01", categoryId: 1, description: kayitli[1], amount: 10, note: null, photoId: null, shared: false } as unknown as EntryRow;
  const satir = (dil: "tr" | "en") => expenseBreakdowns("2026-11", [kategori], [kayit], [], false, dil).ads[0].rows[0].label;
  assert.equal(satir("tr"), kayitli[1]);
  assert.equal(satir("en"), "Moved from the Income & expenses table");
});

test("kontrol: fotoğraf cümlesi okuyanın dilinde gösterilir, kayda Türkçe döner", () => {
  const tr = "Fotoğrafta müşteri ya da çalışan görünmesin.";
  const en = "No customers or staff should be visible in the photo.";
  assert.equal(k.PHOTO_PRIVACY_HINT, tr);
  for (const bas of ["", "Tezgâhın tamamı görünsün. "]) {
    assert.equal(k.maddeIpucu(bas + tr, "en"), bas + en);
    assert.equal(k.maddeIpucu(bas + en, "tr"), bas + tr);
    assert.equal(k.maddeIpucu(bas + tr, "tr"), bas + tr);
  }
  assert.equal(k.maddeIpucu("Kapıyı kontrol edin", "en"), "Kapıyı kontrol edin");
  const duzenle = readFileSync("src/app/panel/kontrol/duzenle/[id]/template-editor.tsx", "utf8");
  assert.match(duzenle, /setHint\(PHOTO_PRIVACY_HINT\)/);
  assert.match(duzenle, /setHint\(maddeIpucu\(e\.target\.value, "tr"\)\)/);
  assert.match(readFileSync("src/app/panel/kontrol/[id]/run-form.tsx", "utf8"), /maddeIpucu\(item\.hint, dil\)/);
});

test("karaoke: sitenin Türkçe reddi İngilizce okuyana panelin sözüyle, Türkçe okuyana olduğu gibi", () => {
  const ret = (status: number, body: unknown) => {
    const r = deskReply("create", status, body);
    assert.ok(!r.ok);
    return [deskMessageFor("staff", r, "create"), deskMessageFor("staff", r, "create", "en")];
  };
  const dolu = "Bu saatlerin bir kısmı dolu. Takvime bakıp başka bir saat seç.";
  assert.deepEqual(ret(409, { error: "slot_taken", field: "startHour", message: dolu }), [dolu, "Part of these hours is taken. Choose another time."]);
  const cok = "Bu e-postanın zaten iki açık rezervasyonu var.";
  assert.deepEqual(ret(409, { error: "too_many", field: "email", message: cok }), [cok, "This email address already has two open bookings. Leave the email empty and try again."]);
  const kisi = "Kişi sayısı 1 ile 10 arasında olmalı.";
  const [kisiTR, kisiEN] = ret(400, { error: "invalid", field: "guests", message: kisi });
  assert.equal(kisiTR, kisi);
  assert.match(kisiEN, /^The website didn’t accept this field: /);
  assert.deepEqual(ret(409, { error: "baska", message: "Şu an olmaz." }), ["Şu an olmaz.", "The website didn’t accept it; refresh the list and try again."]);
  // Panelin kurduğu ret ve kurulum hatası da
  assert.match(ret(404, { error: "not_found" })[1], /^This line wasn’t found/);
  assert.match(ret(401, null)[1], /^There’s a problem with the site connection/);
  const yanitsiz = deskReply("create", 500, null);
  assert.ok(!yanitsiz.ok);
  assert.doesNotMatch(deskMessageFor("admin", yanitsiz, "create", "en"), /[çğışöüİ]|vermedi/);
  // Uzun rozet iki dilde de alta iner: Türkçesi de 320 px'te satırı taşırır
  const pano = readFileSync("src/app/panel/karaoke/karaoke-board.tsx", "utf8");
  assert.match(pano, /sarar = "whitespace-normal /);
  assert.match(pano, /<Badge tone=\{status\.tone\} dot className=\{sarar\}>/);
  assert.equal(pano.split("whitespace-normal").length, 2);
});

test("karaoke doluluğu: ay ay tablosunda oturumun yanındaki rezervasyon sayısı okuyanın dilinde", () => {
  assert.deepEqual([dolulukMetin.tr.oturumRez(8, 6), dolulukMetin.en.oturumRez(8, 6)], ["8 (6 rez.)", "8 (6 booked)"]);
  const tablo = readFileSync("src/app/panel/karaoke/doluluk/month-compare.tsx", "utf8");
  assert.match(tablo, /m\.oturumRez\(sessions, s\.sessions\.site\)/);
});

test("İngilizce sayı ve ekran adları: tek kişi tekil, ayarın ve bölümün tek adı var, aylık belge mağazaya kafe demez", () => {
  assert.equal(vardiyaMetin.en.kisiToplam(1, "8 h"), "1 person · 8 h in total");
  assert.equal(vardiyaMetin.en.kisiToplam(3, "24 h"), "3 people · 24 h in total");
  const metinler = (o: object) => Object.values(o).map((x) => (typeof x === "function" ? String(x("1", "2", "3", "4", "5")) : String(x))).join("\n");
  assert.doesNotMatch(metinler(listeAyMetin.en), /caf[ée]/i);
  for (const m of [personelMetin.en, gecmisMetin.en]) {
    assert.match(metinler(m), /Settings › Period closing/);
    assert.doesNotMatch(metinler(m), /Closed periods/);
  }
  assert.match(odemelerMetin.en.kapatincaPersonelinKontrolListesi, /Cash report › Report recipients/);
});
