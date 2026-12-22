// Karaoke: rezervasyonsuz oturumun ya da uzatmanın sitedeki rezervasyonla çakışması (docs/KARAOKE.md "Çakışma uyarısı"):
// hangi rezervasyon odayı tutar, çakışma aralığı, personele sorulan metin, uzatmanın aralığı ve sunucu eyleminin sırası.
// Ters yön (senkron planı P5 c): sitede yeni ya da saati değişen rezervasyon, o an süren rezervasyonsuz sayaçla
// kesişiyorsa "Oda şu an 22:30'a kadar dolu" (roomBusyUntil; bildirim, bar ekranının satırı ve zil).
// Çalıştırma: npx tsx --test tests/karaoke-cakisma.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { extensionWindow, holdsRoom, overlapConflict, overlapMessage, overlapText, roomBusyUntil, siteOverlaps, type OverlapSession } from "../src/lib/karaoke/overlap";
import { clockDative, roomBusyText } from "../src/lib/karaoke/session";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const at = (iso: string) => Date.parse(iso);

/** Sitedeki onaylı bir rezervasyon (saatler UTC; İstanbul = UTC+3) */
const booking = (over: Partial<OverlapSession> = {}): OverlapSession => ({
  id: 1,
  source: "site",
  customerName: "Deniz",
  startsAt: "2026-10-24T17:00:00.000Z", // 20:00
  endsAt: "2026-10-24T19:00:00.000Z", // 22:00
  extraMinutes: 0,
  status: "confirmed",
  paymentStatus: "paid",
  endedAt: null,
  ...over,
});

test("odayı tutan rezervasyon: onaylı ya da onay bekleyen / ödenmiş; iptal, tutma, düşen, iade ve bitmiş tutmaz", () => {
  assert.equal(holdsRoom(booking()), true);
  assert.equal(holdsRoom(booking({ status: "confirmed", paymentStatus: "none" })), true, "kasada ödenecek onaylı");
  assert.equal(holdsRoom(booking({ status: "requested", paymentStatus: "none" })), true, "onay bekleyen talep");
  assert.equal(holdsRoom(booking({ status: "requested", paymentStatus: "paid" })), true);
  assert.equal(holdsRoom(booking({ status: "requested", paymentStatus: "pending" })), false, "ödeme sayfası açık tutma");
  assert.equal(holdsRoom(booking({ status: "cancelled", paymentStatus: "refunding" })), false);
  assert.equal(holdsRoom(booking({ paymentStatus: "expired" })), false);
  assert.equal(holdsRoom(booking({ paymentStatus: "refunded" })), false);
  assert.equal(holdsRoom(booking({ endedAt: "2026-10-24T18:30:00.000Z" })), false, "panelde bitti denmiş");
  assert.equal(holdsRoom(booking({ source: "panel" })), false, "rezervasyonsuz sayaç sitedeki rezervasyon değildir");
});

test("çakışma: aralıklar kesişirse; uç uca saatler çakışmaz; uzatma dahil bitiş; kendisi sayılmaz; başlangıca göre sıralı", () => {
  const b = booking();
  const w = (from: string, to: string) => ({ start: at(from), end: at(to) });
  assert.deepEqual(siteOverlaps(w("2026-10-24T16:00:00Z", "2026-10-24T17:30:00Z"), [b]), [b], "19:00–20:30 sayaç 20:00 rezervasyonuna biner");
  assert.deepEqual(siteOverlaps(w("2026-10-24T16:00:00Z", "2026-10-24T17:00:00Z"), [b]), [], "20:00'de biten sayaç 20:00 rezervasyonuyla çakışmaz");
  assert.deepEqual(siteOverlaps(w("2026-10-24T19:00:00Z", "2026-10-24T20:00:00Z"), [b]), [], "22:00'de başlayan çakışmaz");
  assert.deepEqual(siteOverlaps(w("2026-10-24T18:00:00Z", "2026-10-24T18:30:00Z"), [b]), [b], "süren rezervasyonun içinde");
  const extended = booking({ extraMinutes: 30 });
  assert.deepEqual(siteOverlaps(w("2026-10-24T19:10:00Z", "2026-10-24T20:00:00Z"), [extended]), [extended], "uzatılmış rezervasyon 22:30'a kadar");
  assert.deepEqual(siteOverlaps(w("2026-10-24T16:00:00Z", "2026-10-24T18:00:00Z"), [b], b.id), [], "uzatılan oturumun kendisi");
  const later = booking({ id: 2, customerName: "Ali", startsAt: "2026-10-24T19:00:00.000Z", endsAt: "2026-10-24T20:00:00.000Z" });
  const cancelled = booking({ id: 3, status: "cancelled" });
  assert.deepEqual(
    siteOverlaps(w("2026-10-24T16:30:00Z", "2026-10-24T19:30:00Z"), [later, cancelled, b]).map((x) => x.id),
    [1, 2],
  );
  assert.deepEqual(siteOverlaps({ start: 10, end: 10 }, [b]), [], "boş aralık");
});

test("metin: tek rezervasyon adıyla ve saatiyle; adsız; birden çok; başka gün; uzatma", () => {
  const now = at("2026-10-24T15:00:00.000Z"); // 18:00 İstanbul
  assert.equal(overlapMessage([booking()], "start", now), "Bu saatte sitede Deniz adına 20:00–22:00 rezervasyon var. Yine de başlatılsın mı?");
  assert.equal(overlapMessage([booking({ customerName: null })], "start", now), "Bu saatte sitede 20:00–22:00 rezervasyon var. Yine de başlatılsın mı?");
  assert.equal(overlapMessage([booking()], "extend", now), "Bu saatte sitede Deniz adına 20:00–22:00 rezervasyon var. Yine de uzatılsın mı?");
  const ali = booking({ id: 2, customerName: "Ali", startsAt: "2026-10-24T21:30:00.000Z", endsAt: "2026-10-24T23:00:00.000Z" });
  assert.equal(
    overlapText([booking(), ali], now),
    "Bu saatte sitede 2 rezervasyon var: Deniz adına 20:00–22:00; Ali adına Yarın 00:30–02:00.",
    "İstanbul'da gece yarısını geçen rezervasyon ertesi gündür",
  );
  assert.equal(overlapText([booking({ extraMinutes: 15 })], now), "Bu saatte sitede Deniz adına 20:00–22:15 rezervasyon var.", "uzatma dahil bitiş");
  assert.equal(overlapMessage([], "start", now), null);
  const conflict = overlapConflict([booking({ extraMinutes: 15 })], "start", now);
  assert.deepEqual(conflict?.bookings, [{ id: 1, name: "Deniz", startsAt: "2026-10-24T17:00:00.000Z", endsAt: "2026-10-24T19:15:00.000Z" }]);
  assert.equal(overlapConflict([], "start", now), null);
});

test("uzatmanın aralığı: şimdiki bitişten (uzatmalar dahil) yeni bitişe", () => {
  const s = booking({ extraMinutes: 15 });
  assert.deepEqual(extensionWindow(s, 30), { start: at("2026-10-24T19:15:00.000Z"), end: at("2026-10-24T19:45:00.000Z") });
  const next = booking({ id: 2, customerName: "Ali", startsAt: "2026-10-24T19:30:00.000Z", endsAt: "2026-10-24T21:00:00.000Z" });
  assert.deepEqual(siteOverlaps(extensionWindow(s, 30), [s, next], s.id), [next], "+30 dk sonraki rezervasyona biner");
  assert.deepEqual(siteOverlaps(extensionWindow(s, 15), [s, next], s.id), [], "+15 dk tam başlangıca kadar: çakışmaz");
});

test("sunucu: çakışma kaydetmeden önce sorulur, `force` ile yine de kaydedilir; ekran onaylayıp yeniden gönderir", () => {
  const actions = read("src/server/actions/karaoke.ts");
  const start = actions.slice(actions.indexOf("export async function startKaraokeTimer"));
  assert.ok(start.indexOf("if (!data.force)") < start.indexOf(".insert(s.karaokeSessions)"), "sayaç açılmadan önce");
  assert.match(start, /if \(conflict\) return \{ conflict \}/);
  const extend = actions.slice(actions.indexOf("export async function extendKaraokeSession"));
  // Yazım tek adımda (src/server/karaoke/extend.ts addExtraMinutes); çakışma ondan önce sorulur
  assert.ok(extend.indexOf("if (!force)") > 0 && extend.indexOf("if (!force)") < extend.indexOf("await addExtraMinutes(db, sid, add)"), "uzatılmadan önce");
  assert.match(extend, /extensionWindow\(toSessionDTO\(row, \{ admin: false \}\), add\), "extend", row\.id\)/);
  // Yalnız sitedeki rezervasyonlar sorulur (sorgu sütun dışı ifadeye ISO metni verir, board.ts gibi)
  assert.match(actions, /eq\(s\.karaokeSessions\.source, "site"\)/);
  assert.match(actions, /make_interval\(mins => \$\{s\.karaokeSessions\.extraMinutes\}\)`, new Date\(window\.start\)\.toISOString\(\)\)/);
  // "use server": yardımcı dışa verilmez (her dışa verilen işlev herkese açık bir POST ucudur)
  assert.doesNotMatch(actions, /export async function siteConflict/);
  const board = read("src/app/panel/karaoke/karaoke-board.tsx");
  assert.match(board, /if \(res\.data\.conflict\) return void setAsk\(\{ title: res\.data\.conflict\.title, message: res\.data\.conflict\.message \}\)/);
  assert.match(board, /confirmLabel="Yine de başlat"/);
  assert.match(board, /confirmLabel="Yine de uzat"/);
  assert.match(read("src/components/panel/live/alert-center.tsx"), /confirmLabel="Yine de uzat"/);
});

// ---------------------------------------------------------------- Ters yön (P5 c)

/** Panelden açılan rezervasyonsuz sayaç: 21:00'de başladı, 22:30'da biter (saatler UTC; İstanbul = UTC+3) */
const timer = (over: Partial<OverlapSession> = {}): OverlapSession => ({
  id: 50,
  source: "panel",
  customerName: "Masa 4",
  startsAt: "2026-10-24T18:00:00.000Z", // 21:00
  endsAt: "2026-10-24T19:30:00.000Z", // 22:30
  extraMinutes: 0,
  status: "confirmed",
  paymentStatus: "none",
  endedAt: null,
  ...over,
});
/** 21:10: sayaç sürüyor, üye 22:00–23:00'e rezervasyon yapar (docs/planlar/senkron.md › saat-karaoke-oda-gercek-doluluk) */
const NOW = at("2026-10-24T18:10:00.000Z");
const late = (over: Partial<OverlapSession> = {}) =>
  booking({ id: 7, startsAt: "2026-10-24T19:00:00.000Z", endsAt: "2026-10-24T20:00:00.000Z", ...over }); // 22:00–23:00

test("ters yön: sitedeki rezervasyon süren sayaçla kesişirse sayacın bitişi; cümlede yalnız saat", () => {
  assert.equal(roomBusyUntil(late(), [timer()], NOW), at("2026-10-24T19:30:00.000Z"), "sayaç 22:30'a kadar");
  assert.equal(roomBusyText(at("2026-10-24T19:30:00.000Z")), "Oda şu an 22:30'a kadar dolu");
  // Uzatmalar dahil bitiş: 22:00'de biten sayaç +15 dk uzatıldı → 22:15'e kadar
  const extended = timer({ endsAt: "2026-10-24T19:00:00.000Z", extraMinutes: 15 });
  assert.equal(roomBusyUntil(late(), [extended], NOW), at("2026-10-24T19:15:00.000Z"));
  assert.equal(roomBusyText(roomBusyUntil(late(), [extended], NOW)!), "Oda şu an 22:15'e kadar dolu");
  // Sayacın içine düşen rezervasyon da (21:30–22:00)
  assert.equal(roomBusyUntil(late({ startsAt: "2026-10-24T18:30:00.000Z", endsAt: "2026-10-24T19:00:00.000Z" }), [timer()], NOW), at("2026-10-24T19:30:00.000Z"));
  // Rezervasyonun kendi uzatması da aralığa girer (kendi bitişi uzatmalar dahil)
  assert.equal(roomBusyUntil(late({ startsAt: "2026-10-24T17:00:00.000Z", endsAt: "2026-10-24T17:30:00.000Z", extraMinutes: 45 }), [timer()], NOW), at("2026-10-24T19:30:00.000Z"));
  // İki sayaç (biri uzatılmış): en geç biteni
  const second = timer({ id: 51, startsAt: "2026-10-24T18:05:00.000Z", endsAt: "2026-10-24T19:45:00.000Z" });
  assert.equal(roomBusyUntil(late(), [timer(), second], NOW), at("2026-10-24T19:45:00.000Z"));
  // Cümlede misafirin adı ve sayacın etiketi yok
  assert.doesNotMatch(roomBusyText(roomBusyUntil(late(), [timer()], NOW)!), /Deniz|Masa/);
});

test("ters yön: uç uca saatler çakışmaz (sayaç 22:00'de biter, rezervasyon 22:00'de başlar)", () => {
  assert.equal(roomBusyUntil(late(), [timer({ endsAt: "2026-10-24T19:00:00.000Z" })], NOW), null);
  // Uzatmayla tam başlangıca kadar: yine uç uca
  assert.equal(roomBusyUntil(late(), [timer({ endsAt: "2026-10-24T18:45:00.000Z", extraMinutes: 15 })], NOW), null);
  // Rezervasyon sayaç başlamadan biter (20:00–21:00, sayaç 21:00'de başladı)
  assert.equal(roomBusyUntil(late({ startsAt: "2026-10-24T17:00:00.000Z", endsAt: "2026-10-24T18:00:00.000Z" }), [timer()], NOW), null);
  // Bir dakika binerse çakışır
  assert.equal(roomBusyUntil(late(), [timer({ endsAt: "2026-10-24T19:01:00.000Z" })], NOW), at("2026-10-24T19:01:00.000Z"));
});

test("ters yön: bitmiş, süresi dolmuş, silinmiş ya da henüz başlamamış sayaç oda doluluğu değildir", () => {
  assert.equal(roomBusyUntil(late(), [timer({ endedAt: "2026-10-24T18:08:00.000Z" })], NOW), null, "erken bitirildi");
  assert.equal(roomBusyUntil(late(), [], NOW), null, "silinen sayaç listede yok");
  // 23:30'a kadar sürecek sayaç 22:40'ta: hâlâ dolu; süresi dolup susturulmamış sayaç (bitişi geçti) "şu an" sayılmaz
  const long = timer({ endsAt: "2026-10-24T20:30:00.000Z" });
  assert.equal(roomBusyUntil(late(), [long], at("2026-10-24T19:40:00.000Z")), at("2026-10-24T20:30:00.000Z"));
  assert.equal(roomBusyUntil(late(), [timer()], at("2026-10-24T19:31:00.000Z")), null, "22:30'da süresi doldu");
  assert.equal(roomBusyUntil(late(), [timer()], at("2026-10-24T17:59:00.000Z")), null, "sayaç henüz başlamadı");
  assert.equal(roomBusyUntil(late(), [timer({ status: "cancelled" })], NOW), null);
});

test("ters yön: yalnız sitenin geçerli rezervasyonu, yalnız panelin sayacına karşı", () => {
  // Panelin kendi satırı (başka bir sayaç) rezervasyon değil: ileri yön sorar, ters yön değil
  assert.equal(roomBusyUntil(late({ source: "panel" }), [timer()], NOW), null, "site dışı kaynak");
  // Sitede süren başka bir rezervasyon sayaç değil (sitenin kendi kuralı aynı saati ikinci kez satmaz)
  assert.equal(roomBusyUntil(late(), [booking({ id: 9, startsAt: "2026-10-24T18:00:00.000Z", endsAt: "2026-10-24T19:30:00.000Z" })], NOW), null);
  // Odayı tutmayan rezervasyon: iptal, ödeme sayfası açık tutma, düşen, iade, panelde bitti denmiş
  for (const over of [
    { status: "cancelled" as const },
    { status: "requested" as const, paymentStatus: "pending" as const },
    { paymentStatus: "expired" as const },
    { paymentStatus: "refunded" as const },
    { endedAt: "2026-10-24T19:30:00.000Z" },
  ]) {
    assert.equal(roomBusyUntil(late(over), [timer()], NOW), null, JSON.stringify(over));
  }
  // Onay bekleyen kasada ödemeli talep ve köşkte elle alınan rezervasyon odayı tutar; köşkün kapattığı saat rezervasyon değil
  assert.equal(roomBusyUntil(late({ status: "requested", paymentStatus: "none" }), [timer()], NOW), at("2026-10-24T19:30:00.000Z"));
  assert.equal(roomBusyUntil(late({ desk: "booking" }), [timer()], NOW), at("2026-10-24T19:30:00.000Z"));
  assert.equal(roomBusyUntil(late({ desk: "block" }), [timer()], NOW), null, "kapatılan saat");
  assert.equal(roomBusyUntil(late({ startsAt: "2026-10-24T19:00:00.000Z", endsAt: "2026-10-24T19:00:00.000Z" }), [timer()], NOW), null, "boş aralık");
});

test("saatin yönelme eki: okunuşun son sözcüğüne göre", () => {
  const cases: [string, string][] = [
    ["22:15", "22:15'e"],
    ["22:30", "22:30'a"],
    ["22:00", "22:00'ye"],
    ["23:00", "23:00'e"],
    ["00:00", "00:00'a"],
    ["00:30", "00:30'a"],
    ["21:40", "21:40'a"],
    ["21:50", "21:50'ye"],
    ["21:20", "21:20'ye"],
    ["21:06", "21:06'ya"],
    ["21:07", "21:07'ye"],
    ["21:09", "21:09'a"],
    ["21:01", "21:01'e"],
    ["21:04", "21:04'e"],
    ["21:10", "21:10'a"],
    ["10:00", "10:00'a"],
    ["20:00", "20:00'ye"],
    ["21:00", "21:00'e"],
    ["16:00", "16:00'ya"],
    ["19:00", "19:00'a"],
  ];
  for (const [time, want] of cases) assert.equal(clockDative(time), want, time);
});

test("ters yön kodu: eşitleme yalnız yeni ve saati değişen olayda bakar; ekran ve zil aynı işlevi çağırır; ileri yön aynı", () => {
  const sync = read("src/server/karaoke/sync.ts");
  const busy = sync.slice(sync.indexOf("async function withRoomBusy"), sync.indexOf("async function announce"));
  assert.match(busy, /e\.event === "created" \|\| e\.event === "changed"/);
  assert.match(busy, /if \(!events\.some\(asks\)\) return events;/, "olay yoksa sayaç okunmaz");
  assert.match(busy, /eq\(s\.karaokeSessions\.source, "panel"\)/);
  assert.match(busy, /isNull\(s\.karaokeSessions\.endedAt\)/);
  assert.match(busy, /roomBusyUntil\(siteBooking\(e\.r\), running, nowMs\)/);
  // Ters yön rezervasyonu reddetmez, değiştirmez, siteye yazmaz: yalnız okur
  assert.doesNotMatch(busy, /\.insert\(|\.update\(|\.delete\(|signedSiteFetch/);
  assert.match(sync, /await announce\(await withRoomBusy\(applied\.events, now\.getTime\(\)\), now\.getTime\(\)\)/);
  // Sitedeki rezervasyonun ters yöndeki biçimi adsız
  const booking = sync.slice(sync.indexOf("function siteBooking"), sync.indexOf("async function withRoomBusy"));
  assert.match(booking, /customerName: null/);
  assert.doesNotMatch(booking, /firstName|\bnote\b/);
  const board = read("src/app/panel/karaoke/karaoke-board.tsx");
  assert.match(board, /const busyUntil = roomBusyUntil\(s, env\.running, now\);/);
  assert.match(board, /<Notice tone="warn" size="sm" risk="bar" className="mt-2" title=\{roomBusyText\(busyUntil\)\} \/>/);
  const alerts = read("src/components/panel/live/alert-center.tsx");
  assert.match(alerts, /s\.lastEvent === "created" \|\| s\.lastEvent === "changed" \? roomBusyUntil\(s, data\.karaoke\.sessions, liveNow\(\)\) : null/);
  assert.match(alerts, /paymentStatus: s\.paymentStatus \}, liveNow\(\), busyUntil\);/);
  // İleri yön (sayaç başlatma ve uzatma) ters yönü çağırmaz: sorusu ve kuralı aynı kalır
  const actions = read("src/server/actions/karaoke.ts");
  assert.doesNotMatch(actions, /roomBusyUntil/);
  assert.match(actions, /return overlapConflict\(siteOverlaps\(window, rows\.map\(\(r\) => toSessionDTO\(r, \{ admin: false \}\)\), excludeId\), action, Date\.now\(\)\);/);
});
