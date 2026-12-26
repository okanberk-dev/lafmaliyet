// Karaoke "Gelmedi" işareti, saf kurallar (docs/KARAOKE.md › Gelmedi): süre (0. ve 30. dakika dahil, 31. değil), hangi
// oturum işaretlenmez, işaretli oturumun evresi (sayaç, alarm ve çakışma yok), ay özeti ve doluluk (kullanılan süre
// değil, ayrı sayı), saati taşınan rezervasyon, adsız bildirim metni ve göç.
// Veritabanı: tests/karaoke-gelmedi-db.test.ts. Çalıştırma: npx tsx --test tests/karaoke-gelmedi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { karaokeToday } from "../src/app/panel/bugun/logic";
import { monthStats } from "../src/lib/karaoke/month";
import { inNoShowWindow, NO_SHOW_TEXT, noShowAtOf, noShowMessage, noShowRefusal, noShowUndoRefusal } from "../src/lib/karaoke/no-show";
import { computeOccupancy, DEFAULT_ROOM_HOURS, occSessionsOf, resolvePeriod, type OccRow } from "../src/lib/karaoke/occupancy";
import { kpiTexts } from "../src/lib/karaoke/occupancy-text";
import { holdsRoom, noShowUndoConflict, runningOthers, siteOverlaps } from "../src/lib/karaoke/overlap";
import { alarmPlan, isLive, isPlayable, phase, type KaraokeSessionDTO } from "../src/lib/karaoke/session";

const MIN = 60_000;
/** 24 Ekim 2026 20:00 (Türkiye) */
const START = Date.parse("2026-10-24T17:00:00.000Z");
const at = (minutes: number, seconds = 0) => START + minutes * MIN + seconds * 1000;
const iso = (t: number) => new Date(t).toISOString();

const booking = (over: Partial<KaraokeSessionDTO> = {}): KaraokeSessionDTO => ({
  id: 7,
  source: "site",
  externalId: "krk-7",
  date: "2026-10-24",
  startsAt: iso(START),
  endsAt: iso(START + 120 * MIN),
  extraMinutes: 0,
  endedAt: null,
  endedBy: null,
  guests: 4,
  customerName: "Deniz",
  note: null,
  status: "confirmed",
  paymentStatus: "none",
  totalMinor: 120_000,
  refund: null,
  refundMinor: null,
  lastEvent: null,
  lastEventAt: null,
  createdBy: null,
  desk: null,
  bookedAt: null,
  ...over,
});
const marked = (over: Partial<KaraokeSessionDTO> = {}) => booking({ noShowAt: iso(at(12)), noShowBy: "Selin", ...over });

test("süre: 0. ve 30. dakika işaretlenir ve geri alınır, 31. dakika ve başlangıçtan öncesi olmaz", () => {
  for (const t of [at(0), at(30), at(30, 59)]) {
    assert.equal(noShowRefusal(booking(), t), null, iso(t));
    assert.equal(noShowUndoRefusal(booking(), "staff", t), null, iso(t));
  }
  for (const t of [at(31), at(0) - 1, at(-5), at(90)]) {
    assert.equal(noShowRefusal(booking(), t), NO_SHOW_TEXT.window, iso(t));
    assert.equal(noShowUndoRefusal(booking(), "staff", t), NO_SHOW_TEXT.undoStaff, iso(t));
  }
  assert.equal(inNoShowWindow(new Date(START), at(30)), true);
});

test("geri alma: yönetici rezervasyonun bitişine kadar, personel 30 dakika; bitince kimse; ret ne yapılacağını söyler", () => {
  for (const t of [at(0), at(31), at(119, 59)]) assert.equal(noShowUndoRefusal(booking(), "admin", t), null, iso(t));
  for (const role of ["admin", "staff"] as const) assert.equal(noShowUndoRefusal(booking(), role, at(120)), NO_SHOW_TEXT.undoEnded, role);
  for (const text of [NO_SHOW_TEXT.undoStaff, NO_SHOW_TEXT.undoFirst]) {
    assert.match(text, /yönetici/i);
    assert.match(text, /hızlı sayac/i);
  }
});

test("geri alırken odada süren başka oturum: adı ve bitişiyle sorulur; bitmiş, başlamamış, işaretli ya da kapatılan sayılmaz", () => {
  const timer = (over: Partial<KaraokeSessionDTO> = {}) =>
    booking({ id: 20, source: "panel", externalId: null, customerName: null, startsAt: iso(at(15)), endsAt: iso(at(75)), ...over });
  const busy = (list: KaraokeSessionDTO[], t = at(20)) => runningOthers(list, 7, t).map((s) => s.id);
  assert.deepEqual(busy([marked(), timer()]), [20], "işaretlinin kendisi sayılmaz");
  assert.deepEqual(busy([timer({ endedAt: iso(at(18)) })]), []);
  assert.deepEqual(busy([timer()], at(75)), [], "süresi doldu");
  assert.deepEqual(busy([timer({ extraMinutes: 15 })], at(75)), [20], "uzatma dahil");
  assert.deepEqual(busy([timer()], at(14)), [], "başlamadı");
  // Uzamış önceki rezervasyon da odadadır; işaretli, iptal ya da kapatılan saat değildir
  const other = (over: Partial<KaraokeSessionDTO>) => booking({ id: 30, startsAt: iso(at(-60)), endsAt: iso(at(0)), extraMinutes: 30, ...over });
  assert.deepEqual(busy([other({})]), [30]);
  for (const over of [{ status: "cancelled" }, { desk: "block" }, { noShowAt: iso(at(-50)) }] as Partial<KaraokeSessionDTO>[]) assert.deepEqual(busy([other(over)]), []);

  assert.equal(noShowUndoConflict([]), null);
  const c = noShowUndoConflict([timer(), other({})])!;
  assert.match(c.message, /Rezervasyonsuz oturum \(bitişi 21:15\); Deniz \(bitişi 20:30\)/);
  assert.match(c.message, /Yine de geri alınsın mı\?$/);
  assert.match(noShowUndoConflict([timer()], "en")!.message, /Walk-in session \(until 21:15\).*Undo anyway\?$/);
});

test("işaretlenmeyenler: sayaç, kapatılan saat, tutma, iptal ve iade, uzatılmış ya da bitirilmiş oturum", () => {
  const no = (over: Partial<KaraokeSessionDTO>) => noShowRefusal(booking(over), at(10));
  assert.equal(no({ source: "panel", externalId: null }), NO_SHOW_TEXT.bookingOnly);
  assert.equal(no({ desk: "block" }), NO_SHOW_TEXT.bookingOnly);
  assert.equal(no({ status: "requested", paymentStatus: "pending" }), NO_SHOW_TEXT.bookingOnly);
  assert.equal(no({ status: "cancelled" }), NO_SHOW_TEXT.cancelled);
  assert.equal(no({ status: "cancelled", paymentStatus: "refunded" }), NO_SHOW_TEXT.cancelled);
  assert.equal(no({ paymentStatus: "refunding" }), NO_SHOW_TEXT.cancelled);
  assert.equal(no({ paymentStatus: "expired" }), NO_SHOW_TEXT.cancelled);
  assert.equal(no({ extraMinutes: 15 }), NO_SHOW_TEXT.extended);
  assert.equal(no({ endedAt: iso(at(5)) }), NO_SHOW_TEXT.ended);
  // Ödenmiş, onay bekleyen ve köşkte elle alınan rezervasyon işaretlenir
  for (const over of [{ paymentStatus: "paid" }, { status: "requested" }, { desk: "booking" }] as Partial<KaraokeSessionDTO>[]) assert.equal(no(over), null);
});

test("işaretli oturum: sayaç ve alarm yok, oda boş, listelerde sayılmaz; iptal işaretin önündedir", () => {
  const s = marked();
  assert.equal(phase(s, at(13)), "noshow");
  assert.equal(phase(s, at(500)), "noshow", "süre doldu demez");
  assert.equal(phase(marked({ status: "cancelled" }), at(13)), "cancelled");
  assert.equal(isPlayable(s), false);
  assert.equal(isLive(s), false);
  assert.deepEqual(alarmPlan([s], at(13), 10), []);
  assert.ok(alarmPlan([booking()], at(13), 10).length > 0, "işaretsizde alarm kurulur");
  assert.equal(holdsRoom(s), false);
  assert.deepEqual(siteOverlaps({ start: at(13), end: at(73) }, [s]), [], "rezervasyonsuz grup sorulmadan başlar");
  assert.equal(karaokeToday([s], "2026-10-24", at(13)).reservations, 0);
  assert.equal(karaokeToday([booking()], "2026-10-24", at(13)).reservations, 1);
});

test("saati taşınan rezervasyon: işaret eski saatinindir, yeni saatte sayılmaz", () => {
  const row = { startsAt: new Date(START), noShowAt: new Date(at(12)) };
  assert.equal(noShowAtOf(row)?.getTime(), at(12));
  assert.equal(noShowAtOf({ ...row, noShowAt: null }), null);
  assert.equal(noShowAtOf({ ...row, startsAt: new Date(at(120)) }), null, "ileri taşındı");
  assert.equal(noShowAtOf({ ...row, startsAt: new Date(at(-24 * 60)) }), null, "geri taşındı");
});

test("ay özeti: gelmeyen ayrı sayılır, saati kullanılan süreye girmez; ödenmiş ücret ciroda kalır", () => {
  const rows = [booking({ id: 1 }), marked({ id: 2, paymentStatus: "paid", totalMinor: 90_000 }), marked({ id: 3 }), marked({ id: 4, status: "cancelled" })];
  const m = monthStats(rows);
  assert.deepEqual([m.reservations, m.hours, m.noShows, m.cancelled], [1, 2, 2, 1]);
  assert.equal(m.revenueMinor, 120_000 + 90_000, "kasada ödenecek gelmeyenin ücreti alınmadı, ödenmişinki duruyor");
});

test("doluluk: gelmeyen dolu süreye, oturum sayısına ve saat başına gelire girmez; ayrı sayılır, rezervasyon paydasında kalır", () => {
  const row = (over: Partial<OccRow>): OccRow => ({
    id: 1,
    source: "site",
    startsAt: new Date(START),
    endsAt: new Date(START + 120 * MIN),
    extraMinutes: 0,
    endedAt: null,
    guests: 4,
    status: "confirmed",
    paymentStatus: "none",
    totalMinor: 120_000,
    bookedAt: null,
    cancelledAt: null,
    lastEvent: null,
    lastEventAt: null,
    channel: "web",
    ...over,
  });
  const dayMs = 24 * 60 * MIN;
  const period = resolvePeriod("4h", undefined, START + 3 * dayMs);
  const opts = { hours: DEFAULT_ROOM_HOURS };
  const came = row({ id: 1, startsAt: new Date(START - dayMs), endsAt: new Date(START - dayMs + 120 * MIN) });
  const sum = (rows: OccRow[]) => computeOccupancy(occSessionsOf(rows), period, opts).summary;
  const one = sum([came]);
  const both = sum([came, row({ id: 2, noShowAt: new Date(at(12)) })]);
  assert.equal(one.noShows, 0);
  assert.equal(both.noShows, 1);
  assert.equal(both.occupiedMin, one.occupiedMin);
  assert.deepEqual(both.sessions, { site: 1, panel: 0 });
  assert.deepEqual(both.revenue, one.revenue);
  assert.equal(both.cancellations.bookings, 2, "son dakika iptal oranının paydası değişmez");
  // İptal edilen işaretli satır iptaldir; saati taşınmış satır yine doludur
  assert.equal(sum([row({ id: 3, noShowAt: new Date(at(12)), status: "cancelled" })]).noShows, 0);
  const moved = sum([row({ id: 4, noShowAt: new Date(at(12) - dayMs) })]);
  assert.deepEqual([moved.noShows, moved.occupiedMin], [0, 120]);
  assert.match(kpiTexts(both).cancel.sub, /^2 rezervasyon · iptal yok · 1 gelmedi$/);
  assert.equal(kpiTexts(one).cancel.sub, "1 rezervasyon · iptal yok", "gelmeyen yokken metin aynı");
});

test("ay kartı ve doluluk aynı gelmeyen sayısını verir: iade edilen, iadesi süren, süresi dolan ve iptal sayılmaz", () => {
  const states = [
    ["confirmed", "paid", 1],
    ["confirmed", "none", 1],
    ["requested", "none", 1],
    ["confirmed", "refunded", 0],
    ["confirmed", "refunding", 0],
    ["confirmed", "expired", 0],
    ["requested", "expired", 0],
    ["requested", "pending", 0],
    ["cancelled", "refunded", 0],
    ["cancelled", "expired", 0],
    ["cancelled", "none", 0],
  ] as const;
  const period = resolvePeriod("4h", undefined, START + 3 * 24 * 60 * MIN);
  for (const [status, paymentStatus, n] of states) {
    const s = marked({ status, paymentStatus });
    const occ = occSessionsOf([{ ...s, startsAt: new Date(s.startsAt), endsAt: new Date(s.endsAt), endedAt: null, bookedAt: null, cancelledAt: null, lastEventAt: null, channel: "web", noShowAt: new Date(at(12)) } as OccRow]);
    const doluluk = computeOccupancy(occ, period, { hours: DEFAULT_ROOM_HOURS }).summary.noShows;
    assert.deepEqual([monthStats([s]).noShows, doluluk], [n, n], `${status} ${paymentStatus}`);
  }
});

test("bildirim: gün, saat, kişi ve işaretleyen; misafirin adı ve tutar yok", () => {
  const r = { startsAt: START, endsAt: START + 120 * MIN, guests: 4, by: "Selin" };
  assert.deepEqual(noShowMessage(r, at(12)), { title: "Karaoke misafiri gelmedi", body: "Bugün 20:00–22:00 · 4 kişi · Selin işaretledi" });
  assert.deepEqual(noShowMessage({ ...r, guests: null, by: null }, at(12), "en"), { title: "Karaoke guests didn’t come", body: "Today 20:00–22:00" });
});

test("göç: iki boş olabilen sütun, yalnız ekleme (eski kod yazmazken boş)", () => {
  const journal = JSON.parse(readFileSync(join(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
  const entry = journal.entries.find((e) => e.tag.endsWith("_karaoke_gelmedi"));
  assert.ok(entry, "karaoke_gelmedi göçü yok");
  assert.equal(
    readFileSync(join(process.cwd(), "drizzle", `${entry.tag}.sql`), "utf8").trim(),
    'ALTER TABLE "karaoke_sessions" ADD COLUMN "no_show_at" timestamp with time zone;--> statement-breakpoint\nALTER TABLE "karaoke_sessions" ADD COLUMN "no_show_by" text;',
  );
});
