// Personele ve yöneticiye giden kısa iletiler iki dilde (docs/BILDIRIMLER.md › Alıcının dili): kontrol listesi hatırlatması,
// vardiya değişikliği, karaoke personel e-postası, telefon bildirimleri ve isteğin sonucu. Türkçesi bugünkü metin; adlar ve
// kişinin yazdığı notlar çevrilmez, adres ve etiket dilden bağımsız. Gönderimi tests/dil-ileti-db.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { monthEndCountPush } from "../src/app/panel/sayim/logic";
import { cashOutRequestTitle } from "../src/lib/cash-out-requests";
import { staffResultBell } from "../src/lib/cash-requests";
import type { ChecklistAlert } from "../src/lib/checklist-alerts";
import type { Dil } from "../src/lib/dil";
import { istekBasligi } from "../src/lib/istek-gorunumu";
import { decisionPushText, type DecisionFacts } from "../src/lib/istek-sonucu";
import { pushMessages } from "../src/lib/karaoke/session";
import type { StaffMailSession } from "../src/lib/karaoke/staff-mail";
import { callRingMessage } from "../src/lib/site-orders/calls";
import { ringMessage } from "../src/lib/site-orders/feed";
import { requestPushText, STAFF_REQUEST_KINDS } from "../src/lib/staff-requests";
import { incompleteSealNotice } from "../src/lib/stok-defteri/muhur";
import { reminderPushText } from "../src/lib/user-reminders";
import { planReminderText, shiftChangeNotice } from "../src/lib/vardiya-bildirim";
import { renderChecklistAlert } from "../src/server/notify/checklist-alert-template";
import { renderStaffMorning, renderStaffSoon } from "../src/server/notify/karaoke-staff-template";
import { renderShiftChange } from "../src/server/notify/vardiya-template";

import { ingilizceIleti, turkceSozler } from "./helpers/ileti-ingilizce";

const BUGUN = "2026-11-24";
const uyari = (o: Partial<ChecklistAlert> = {}): ChecklistAlert => ({ key: "k", kind: "late", templateId: 3, listName: "Closing", branchId: "tuzla", shared: false, slot: null, until: "22:00", missing: ["Lock the door", "Count the till"], ...o });
/** Bildirimin başlığı ve gövdesi İngilizce; adresi ve etiketi Türkçesininki */
function bildirim(ad: string, kur: (dil: Dil) => { title: string; body: string; url?: string; tag?: string }, en: [string, string], adlar: string[] = []) {
  const [t, e] = [kur("tr"), kur("en")];
  assert.deepEqual([e.title, e.body].map((x) => x.replace(/\s/g, " ")), en, ad);
  assert.deepEqual([e.url, e.tag], [t.url, t.tag], `${ad}: adres ve etiket`);
  assert.notEqual(t.title, e.title, ad);
  assert.deepEqual(turkceSozler(`${e.title} ${e.body}`, adlar), [], ad);
}

test("kontrol listesi hatırlatması", () => {
  const m = renderChecklistAlert([uyari(), uyari({ kind: "due", listName: "Bar", slot: "14:00", missing: ["Wipe"] })], BUGUN, "asil", "en");
  ingilizceIleti("kontrol listesi", m);
  assert.equal(m.subject, "Closing checklist is late (+1)");
  assert.match(m.text, /LATE: Closing checklist is late\nThe 22:00 deadline has passed; 2 items not done\. Finish the list now\./);
  assert.match(m.text, /DUE: Bar checklist · 14:00 is due\nDeadline 22:00\. 1 item to do\./);
  assert.match(m.html, />Open the checklist</);
  assert.equal(renderChecklistAlert([uyari()], BUGUN).subject, "Closing listesi gecikti");
});

test("vardiya değişikliği ve planı yazılmamış hafta", () => {
  const w = (startMin: number, endMin: number) => ({ kind: "work" as const, startMin, endMin });
  const d = [{ date: "2026-12-01", before: w(600, 1080), after: w(720, 1200) }, { date: "2026-12-02", before: null, after: w(600, 1080) }, { date: "2026-12-03", before: w(600, 1080), after: null }] as unknown as Parameters<typeof shiftChangeNotice>[0];
  const sube = { id: "nairobi", name: "Nairobi" };
  bildirim("vardiya", (dil) => shiftChangeNotice(d, sube, { manyBranches: true }, dil), ["Your shifts have changed · Nairobi", "Tuesday 1 December: 10:00–18:00 → 12:00–20:00 · Wednesday 2 December: 10:00–18:00 (new) · Thursday 3 December: 10:00–18:00 removed"]);
  const n = shiftChangeNotice(d, sube, { manyBranches: true }, "en");
  const m = renderShiftChange({ name: "Ann Lee", title: n.title, branchName: "Nairobi", week: n.week, lines: n.lines, url: n.url, marka: "asil", dil: "en" }, BUGUN);
  ingilizceIleti("vardiya e-postası", m);
  assert.match(m.text, /Ann, these days in your plan have changed:/);
  bildirim("plan", (dil) => planReminderText(sube, "2026-11-30", { manyBranches: true }, dil), ["Nairobi: next week’s shifts aren’t written", "The plan for 30 November – 6 December 2026 is empty. It helps staff if it’s written by Thursday evening."]);
});

test("karaoke personel e-postaları", () => {
  const s: StaffMailSession = { id: 1, source: "site", date: BUGUN, startsAt: `${BUGUN}T17:00:00Z`, endsAt: `${BUGUN}T19:00:00Z`, extraMinutes: 0, endedAt: null, guests: 4, customerName: "Ann", note: "Cake", status: "confirmed", paymentStatus: "none", desk: null };
  const sabah = renderStaffMorning([s, { ...s, id: 2, paymentStatus: "paid" }], BUGUN, "en");
  ingilizceIleti("karaoke sabah", sabah);
  assert.equal(sabah.subject, "2 karaoke bookings today · PAYMENT TO TAKE for 1 booking");
  assert.doesNotMatch(sabah.subject, /Ann/);
  const yakin = renderStaffSoon(s, Date.parse(`${BUGUN}T14:00:00Z`), "en");
  ingilizceIleti("karaoke yakın", yakin);
  assert.equal(yakin.subject, "Karaoke 20:00 (in 3 h) · PAYMENT TO TAKE");
});

test("telefon bildirimleri", () => {
  const r = (title: string, dueDate: string, dueTime: string | null) => ({ title, dueDate, dueTime });
  bildirim("hatırlatıcı", (dil) => reminderPushText([r("Call the bank", BUGUN, "10:00"), r("Order cups", "2026-11-20", null)], BUGUN, dil), ["Reminders: 1 today · 1 overdue", "10:00 Call the bank · Order cups"]);
  bildirim("ay sonu sayımı", (dil) => monthEndCountPush("2026-11-30", { counted: 10, total: 72 }, dil)!, [monthEndCountPush("2026-11-30", { counted: 10, total: 72 }, "en")!.title, monthEndCountPush("2026-11-30", { counted: 10, total: 72 }, "en")!.body]);
  bildirim("eksik sayım", (dil) => incompleteSealNotice("Tuzla", { month: "2026-12", openingMonth: "2026-10", counted: 65, total: 109 } as Parameters<typeof incompleteSealNotice>[1], dil), [
    "Tuzla: the December 2026 count is incomplete, the stock period wasn’t locked",
    "Items counted in December 2026: 65 of 109. The period (open since the October 2026 count) is locked with the first complete month-end count; if the count isn’t completed, it runs on into the next month. Details are in Stock on hand.",
  ]);
  const olay = (event: "created" | "changed") => ({ event, r: { startsAt: `${BUGUN}T17:00:00Z`, endsAt: `${BUGUN}T19:00:00Z`, guests: 4, status: "confirmed" as const, paymentStatus: "paid" as const }, busyUntil: null });
  const an = Date.parse(`${BUGUN}T10:00:00Z`);
  bildirim("karaoke", (dil) => pushMessages([olay("created")], an, dil)[0], ["New karaoke booking", "Today 20:00–22:00 · 4 guests"]);
  assert.equal(pushMessages([olay("created"), olay("changed"), olay("changed"), olay("changed")], an, "en")[0].title, "4 karaoke updates");
  for (const m of [ringMessage([{ label: "Table 4", lines: [] }], "en"), callRingMessage([{ label: "Table 4", reason: "su" } as unknown as Parameters<typeof callRingMessage>[0][number]], "en")]) assert.deepEqual(turkceSozler(`${m.title} ${m.body}`), []);
});

test("onay isteği ve sonucu: her türde; başlık tür ve günle, yöneticinin notu yazıldığı gibi", () => {
  const day = "2026-10-22";
  const cikan = { kind: "kasa-cikan" as const, title: cashOutRequestTitle("ekle", day), day };
  bildirim("istek", (dil) => requestPushText({ id: 4, kind: cikan.kind, title: istekBasligi(cikan, dil), requestedByName: "Ann", branchName: "Tuzla" }, dil), ["Approval request · Cash out", "Ann: Cash out addition · 22 October · Tuzla"]);
  const facts = (o: Partial<DecisionFacts>): DecisionFacts => ({ id: 4, kind: "kasa-duzeltme", status: "approved", title: "", day, noted: false, item: { name: "Latte M", qty: 2, unit: "adet" }, when: "24 Oct 21:00–23:00", ...o });
  const an = new Date("2026-10-24T09:00:00Z");
  for (const kind of STAFF_REQUEST_KINDS)
    for (const status of ["approved", "rejected"])
      for (const noted of [true, false]) {
        const [t, e] = (["tr", "en"] as const).map((dil) => decisionPushText(facts({ kind, status, noted, title: istekBasligi({ kind, title: "Kayıt", day }, dil) }), an, dil));
        assert.equal(e === null, t === null, kind);
        if (!e || !t) continue;
        assert.deepEqual(turkceSozler(`${e.title} ${e.body}`), [], `${kind} ${status}`);
        assert.deepEqual([e.url, e.tag], [t.url, t.tag]);
      }
  assert.deepEqual(staffResultBell({ kind: "kasa-duzeltme", status: "rejected", day, note: "Fişi getir", title: istekBasligi({ kind: "kasa-duzeltme", title: "Kayıt", day }, "en") }, "en"), { title: "Request rejected: Cash report correction · 22\u00a0October", body: "Admin: Fişi getir" });
});
