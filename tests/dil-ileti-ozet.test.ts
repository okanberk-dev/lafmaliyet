// Sabah e-postası ve sistem uyarıları iki dilde (docs/BILDIRIMLER.md › Alıcının dili): İngilizcesinde Türkçe söz kalmaz,
// sayılar aynı kalır yalnız biçimi değişir; Türkçesi dil verilmeden çağrılanla aynı. Türkçenin bayt bayt aynılığını
// altın testler sınar (ozet-turkiye-ayni, hatirlaticilar-digest); gönderimi tests/dil-ileti-db.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { pastCountReminders } from "../src/app/panel/sayim/logic";
import { groupKontrolDigestBox, kontrolDigestBox, runSummary } from "../src/lib/checklists";
import { quotaMessage } from "../src/lib/db-quota";
import { alertItem } from "../src/lib/error-log";
import { paraBicimi } from "../src/lib/format";
import { emailProblems, jobHealth, systemAlerts } from "../src/lib/job-health";
import { yabanciOzetNotu } from "../src/lib/ozet-para";
import { docAlerts, docDigestBox } from "../src/lib/staff-docs";
import { approvalsDigestBox } from "../src/lib/staff-requests";
import { DB_QUOTA_ABOUT, ERROR_LOG_ABOUT, renderDigest, renderDigestPara, renderSystemAlert, type DigestExtras } from "../src/server/notify/digest-template";
import type { Dil } from "../src/lib/dil";

import { ingilizceIleti } from "./helpers/ileti-ingilizce";

const BUGUN = "2026-12-04";
const SIMDI = new Date(`${BUGUN}T09:00:00+03:00`);

type Kalemler = Parameters<typeof renderDigest>[0];
const kalem = (id: number, dueDate: string, daysLeft: number, amount: number | null, stage: "overdue" | "due" | "before") =>
  ({ item: { ref: `r:${id}`, source: "reminder", sourceId: id, kind: "kira", title: `Unit ${id}`, detail: null, amount, dueDate, daysLeft, status: "today", remindDaysBefore: 3, repeat: "none" }, stage }) as unknown as Kalemler[number];
const KALEMLER: Kalemler = [kalem(1, "2026-12-01", -3, 1250.5, "overdue"), kalem(2, BUGUN, 0, 25_000, "due"), kalem(3, "2026-12-07", 3, null, "before")];
const FATURALAR = {
  items: [{ supplier: "Metro", date: "2026-12-03", payable: 1234.56, category: "Market", needsReview: true, unpaid: true, dueDate: "2026-12-20" }],
  reviewCount: 3,
  stockOnlyCount: 1,
  priceHolds: { count: 2, fresh: 1, items: [{ name: "Milk", pct: 0.45 }, { name: "Cups", pct: null }] },
  cashOuts: { count: 3, summary: "Migros 240", duplicates: 2 },
} as unknown as NonNullable<Parameters<typeof renderDigest>[2]>;
const ZAM = {
  changes: [{ name: "Milk", unit: "ml", before: 0.05, after: 0.07, pct: 0.4, monthly: 690 }, { name: "Cheesecake", unit: "dilim", before: 45, after: 60, pct: 0.33, monthly: null }, { name: "Cup", unit: "adet", before: 2, after: 3, pct: 0.5, monthly: null }],
  products: [{ name: "Mocha", size: "M", price: 120, suggestedPrice: 130, basis: "target", ratioBefore: 0.3, ratioAfter: 0.36 }, { name: "Cookie", size: "Tek", price: 60, suggestedPrice: 65, basis: "target", ratioBefore: 0.3, ratioAfter: 0.36 }],
  productCount: 9, monthlyTotal: 1400, basisMonth: "2026-11",
} as unknown as NonNullable<Parameters<typeof renderDigest>[3]>;

/** Ek kutular verilen dilde: belgeler, onaylar (yarım sayımla), kontrol listeleri */
const kutular = (dil?: Dil): DigestExtras => {
  const madde = (id: number, x: object = {}) => ({ id, label: `Fridge ${id}`, type: "check", required: true, hint: null, min: null, max: null, unit: null, ...x });
  const cevap = (itemId: number, x: object = {}) => ({ id: itemId, itemId, status: "ok", value: null, note: null, by: "Grace", at: "2026-12-03T08:00:00Z", photoId: null, photoAt: null, history: [], ...x });
  const run = runSummary([madde(1), madde(2, { type: "number", min: 0, max: 4, unit: "°C" }), madde(3)] as never, [cevap(1, { status: "issue", note: "door" }), cevap(2, { status: "issue", value: 6.5 })] as never, null, dil);
  const liste = { templateId: 1, name: "Closing", opensAt: "08:00", dueAt: "11:00", required: 3, branchId: "nairobi", run } as never;
  const sayim = pastCountReminders(BUGUN, [{ id: "nairobi", name: "Nairobi", progress: { counted: 10, total: 72 } }], true, dil).map((c) => ({ text: `${c.title}. ${c.body}`, tone: "warn" as const }));
  return {
    staffDocs: docDigestBox(docAlerts([{ id: 1, staffId: 1, staffName: "Jane", kind: "hijyen", label: null, validUntil: "2026-12-01" }, { id: 2, staffId: 2, staffName: "Tom", kind: "saglik", label: null, validUntil: "2026-12-20" }] as never, BUGUN, dil), BUGUN, dil)!,
    approvals: approvalsDigestBox({ rows: [{ id: 1, title: "Mocha 130", requestedByName: "Jane", createdAt: new Date("2026-12-02T08:00:00Z") }], ops: [], count: { lines: sayim, href: null } } as never, SIMDI, dil)!,
    kontrol: kontrolDigestBox("2026-12-03", [liste], true, dil)!,
  };
};
const rakamlar = (t: string) => [...t.matchAll(/\d[\d.,]*(?=\s?(?:₺|KES))/g)].map((m) => m[0].replace(/[.,]/g, ""));

test("sabah e-postası İngilizce: konu, gövde, düğme ve düz metin; tutarlar Türkçesiyle aynı", () => {
  const en = renderDigest(KALEMLER, BUGUN, FATURALAR, ZAM, null, kutular("en"), null, undefined, undefined, "en");
  ingilizceIleti("sabah e-postası", en);
  assert.equal(en.subject.replace(/\s/g, " "), "Payment reminder: 1 overdue, 1 due today, 1 coming up · 1 new invoice · 2 prices waiting for approval · price increase: check the price of 9 products · yesterday’s Closing checklist is incomplete · 1 request waiting for approval · 1 staff document has expired · 1 staff document expires within 30 days");
  assert.match(en.text.replace(/\s/g, " "), /1,250\.50 ₺/);
  assert.match(en.text, /\n- Mocha M: /);
  assert.match(en.text, /\n- Cookie One size: /);
  assert.match(en.html, />Cookie · One size</);
  assert.match(en.text.replace(/\u00a0/g, " "), /\n- Cheesecake: 45 ₺\/slice → 60 ₺\/slice /);
  assert.match(en.text.replace(/\u00a0/g, " "), /\n- Cup: 2 ₺\/pc → 3 ₺\/pc /);
  assert.doesNotMatch(en.html, /\/(dilim|adet)\b/);
  const tr = renderDigest(KALEMLER, BUGUN, FATURALAR, ZAM, null, kutular(), null);
  assert.match(tr.text.replace(/\u00a0/g, " "), /\n- Cheesecake: 45 ₺\/dilim → 60 ₺\/dilim /);
  assert.deepEqual(rakamlar(en.text), rakamlar(tr.text));
  assert.match(tr.text, /\n- Cookie Tek: /, "Türkçesi bugünkü gibi");
  assert.match(tr.html, />Cookie · Tek</);
  assert.deepEqual(renderDigest(KALEMLER, BUGUN, FATURALAR, ZAM, null, kutular("tr"), null, undefined, undefined, "tr"), tr);
});

test("başarısız eşitlemenin nedeni: Türkçede kayıttaki ileti, İngilizcede bilineni İngilizce, bilinmeyeni yerine panelin yolu", () => {
  const eposta = (syncError: string, dil: Dil) => renderDigest([], BUGUN, { ...FATURALAR, syncError }, null, null, {}, null, undefined, undefined, dil);
  for (const [neden, en] of [["Yarıda kesildi (işlev süresi doldu)", "Stopped halfway (the time limit was reached)"], ["bilinmeyen hata", "Unknown error"], ["Paraşüt 20 saniye içinde yanıt vermedi (faturalar)", "The details are in the panel"]]) {
    const m = eposta(neden, "en");
    ingilizceIleti(neden, m);
    assert.ok(m.text.includes(`Paraşüt sync failed: ${en}\n`), m.text);
    assert.ok(m.html.includes(en));
    const tr = eposta(neden, "tr");
    assert.ok(tr.text.includes(`Paraşüt eşitlemesi başarısız: ${neden}\n`) && tr.html.includes(neden));
  }
});

test("mağazanın sabah e-postası İngilizce: şubenin parasıyla, şubenin notuyla", () => {
  const para = paraBicimi("KES");
  const en = renderDigestPara({ para, rows: KALEMLER, today: BUGUN, invoices: null, prices: null, extras: kutular("en"), branch: "Nairobi", note: yabanciOzetNotu({ name: "Nairobi", currency: "KES" }, "en"), marka: "asil", dil: "en" });
  ingilizceIleti("mağazanın sabah e-postası", en);
  assert.match(en.subject, /^Nairobi: /);
  assert.match(en.html, />Asil admin panel</);
  assert.match(en.text.replace(/\s/g, " "), /25,000 KES/);
  assert.match(en.text, /Nairobi only, in the branch’s own currency \(KES\)/);
  assert.doesNotMatch(`${en.subject}${en.html}${en.text}`, /₺|\bTL\b/);
});

test("her kutu tek başına İngilizce konu verir; birden çok şubeli grubun kutusu da", () => {
  for (const [ad, kutu] of Object.entries(kutular("en"))) ingilizceIleti(ad, renderDigest([], BUGUN, null, null, null, { [ad]: kutu }, "Nairobi", undefined, "asil", "en"));
  const bos = { templateId: 1, name: "Opening", opensAt: "08:00", dueAt: "11:00", required: 3, branchId: "nairobi", run: null } as never;
  const grup = groupKontrolDigestBox([{ day: "2026-12-03", lists: [bos], cashMissing: true }, { day: "2026-12-03", lists: [bos], cashMissing: false }], "en")!;
  ingilizceIleti("grup", renderDigest([], BUGUN, null, null, null, { kontrol: grup }, null, undefined, undefined, "en"));
});

test("sistem uyarıları İngilizce: günlük işler, kota ve hata kaydı", () => {
  const kosu = (job: string, status: string, message: string | null = null) => ({ id: 1, job, status, startedAt: "2026-12-03T05:05:00.000Z", finishedAt: null, message, trigger: "cron", steps: null });
  for (const status of ["error", "running"]) {
    const sorunlar = emailProblems({ now: SIMDI, mode: "watchdog", runs: [kosu("gunluk", status, status === "error" ? "HTTP 500" : null)] as never, watchSince: "2026-01-01T00:00:00Z", syncedToday: false, dil: "en" });
    assert.ok(sorunlar.length, status);
    const en = renderSystemAlert(sorunlar, BUGUN, undefined, "en");
    ingilizceIleti(`günlük işler ${status}`, en);
    ingilizceIleti(`sabah e-postasında ${status}`, renderDigest([], BUGUN, null, null, { items: sorunlar }, null, null, undefined, undefined, "en"));
  }
  // Çalışmanın iletisi kayda Türkçe yazılır: bilineni İngilizce, bilinmeyeni yerine panelin yolu; Türkçesi kayıttaki gibi
  const ileti = "Sabah e-postası: alıcının adresi geri döndü";
  const sorun = (message: string | null, dil: Dil) => emailProblems({ now: SIMDI, mode: "watchdog", runs: [kosu("gunluk", "error", message)] as never, watchSince: "2026-01-01T00:00:00Z", syncedToday: false, dil })[0].body;
  assert.deepEqual([sorun(ileti, "tr"), sorun(ileti, "en"), sorun("İş yarıda kaldı", "en"), sorun(null, "en")], [ileti, "The details are in the panel", "The job stopped halfway", "Unknown error"]);
  ingilizceIleti("iletisi Türkçe iş", renderSystemAlert([{ title: "Job", body: sorun(ileti, "en") }], BUGUN, undefined, "en"));
  const zil = (runs: object[], dil: Dil) => systemAlerts({ production: true, cronSecret: true, now: SIMDI, parasutSyncErrorAt: null, runs, health: { parasut: jobHealth("parasut", runs as never, SIMDI, { watchSince: "2026-01-01T00:00:00Z" }), gunluk: jobHealth("gunluk", runs as never, SIMDI, { watchSince: "2026-01-01T00:00:00Z" }) }, dil } as Parameters<typeof systemAlerts>[0]);
  const bugun = (job: string, id: number) => ({ ...kosu(job, "error", ileti), id, startedAt: "2026-12-04T05:05:00.000Z" });
  const isler = [bugun("gunluk", 1), bugun("parasut", 2), bugun("kontrol", 3)];
  assert.deepEqual(zil(isler, "tr").map((a) => a.body), [ileti, ileti, ileti]);
  assert.deepEqual(zil(isler, "en").map((a) => a.body), Array(3).fill("The details are in the panel"));
  const kota = quotaMessage(90, 450 * 1024 * 1024, 512, "en");
  ingilizceIleti("kota", renderSystemAlert([kota], BUGUN, DB_QUOTA_ABOUT, "en"));
  const hata = alertItem({ source: "action", name: "Error", message: "write failed", path: "/panel", route: "/panel", digest: "99" } as never, SIMDI, "en");
  ingilizceIleti("hata kaydı", renderSystemAlert([hata], BUGUN, ERROR_LOG_ABOUT, "en"));
});
