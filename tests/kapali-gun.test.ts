// Kapalı gün ve personelin özel günleri (saf; plan docs/planlar/personel-yetki.md §2.9; docs/KASA-RAPORU.md › Kafe
// kapalıydı, docs/OZEL-GUNLER.md): closedDaysIn, ay bilgisi ve komisyonda kapalı günler,
// Bugün'ün dünkü kasa ve kontrol satırlarının dört durumu, personelin özel gün sınırları, kanıtın kuralları (işlem
// geçmişinde sayılmayanlar, Z no boşluğu, açılış, kırmızı satırlar), modelde personelin "Bilmiyorum" günü ve kaynak
// denetimleri (eylemlerin rolleri, personel sayfasının prop'ları, sabit sütunlu okuyucular).
// Çalıştırma: npx tsx --test tests/kapali-gun.test.ts

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { dayTasks, type DayFacts, type DayTask } from "../src/app/panel/bugun/logic";
import { missingSentence, tillMonths } from "../src/lib/cash-month";
import { CLOSED_FOLLOW_UP_TEXT, closedFollowUp, staffResultBell, staffResultHref } from "../src/lib/cash-requests";
import {
  closedBellTitle,
  closedDayBellLists,
  closedDayDigestLists,
  closedDaysIn,
  closedEvidenceText,
  closedForBranch,
  closedMarksOf,
  consecutiveRuns,
  EMPTY_EVIDENCE,
  EVIDENCE_IGNORED_ACTIONS,
  hasPanelEvidence,
  isEvidenceAction,
  mergeBranchContinuity,
  openingText,
  STAFF_SPECIAL_TEXT,
  staffSpecialCheck,
  staffSpecialLine,
  zGapOf,
} from "../src/lib/closed-days";
import type { ChecklistLite } from "../src/lib/checklists";
import { channelTill } from "../src/lib/commission/report";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { assertNoCostKeys } from "./helpers/leak-scan";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const read = (f: string) => yalinKaynak(f);
const tr = (local: string) => new Date(`${local}:00+03:00`);
const sp = (v: string) => v.replace(/ /g, " ");

test("closedDaysIn: yalnız kapalı satırlar, aralıkla kırpılır, raporu olan gün kapalı sayılmaz", () => {
  const special = [
    { kind: "kapali", dateFrom: "2026-11-03", dateTo: "2026-11-05" },
    { kind: "derbi", dateFrom: "2026-11-04", dateTo: "2026-11-04" },
    { kind: "kapali", dateFrom: "2026-10-30", dateTo: "2026-11-01" },
  ];
  assert.deepEqual(closedDaysIn(special, "2026-11-01", "2026-11-30"), ["2026-11-01", "2026-11-03", "2026-11-04", "2026-11-05"]);
  assert.deepEqual(closedDaysIn(special, "2026-11-01", "2026-11-30", ["2026-11-04"]), ["2026-11-01", "2026-11-03", "2026-11-05"]);
  assert.deepEqual(closedDaysIn(special, "2026-11-10", "2026-11-01"), []);
  assert.deepEqual(consecutiveRuns(["2026-11-05", "2026-11-03", "2026-11-04", "2026-11-09"]), [
    { from: "2026-11-03", to: "2026-11-05", days: ["2026-11-03", "2026-11-04", "2026-11-05"] },
    { from: "2026-11-09", to: "2026-11-09", days: ["2026-11-09"] },
  ]);
});

test("ay bilgisi ve komisyon: kapalı günler eksik sayılmaz, ayrı cümleyle yazılır", () => {
  const row = (date: string) => ({ date, zTotal: 1000, card: 500, mealCard: 0, discounts: null, offRevenue: null });
  const rows = ["2026-11-01", "2026-11-02", "2026-11-06"].map(row);
  const [nov] = tillMonths(rows, "2026-11-06", null, [], ["2026-11-03", "2026-11-04"]);
  assert.deepEqual(nov.missing, ["2026-11-05"]);
  assert.deepEqual(nov.closed, ["2026-11-03", "2026-11-04"]);
  assert.equal(sp(missingSentence(nov)), "1 gün rapor yok: 5 Kasım. O günler açıksanız ciro ve açık gün eksik kalır. 2 gün kapalı işaretli: 3, 4 Kasım.");
  assert.equal(sp(missingSentence({ missing: [], closed: ["2026-11-03"] })), "1 gün kapalı işaretli: 3 Kasım.");
  // Yükleyici kapalı gün vermezse alan yok (eski davranış)
  assert.equal("closed" in tillMonths(rows, "2026-11-06")[0], false);
  const till = channelTill(
    rows.map((r) => ({ date: r.date, mealCard: 0, online: 0 })),
    "2026-11",
    "2026-11-06",
    null,
    ["2026-11-03", "2026-11-04"],
  );
  assert.deepEqual(till.missing, ["2026-11-05"]);
  assert.deepEqual(till.closed, ["2026-11-03", "2026-11-04"]);
  // Komisyonun alt satırı kapalı günleri sessizce düşürmez
  const texts = read("src/app/panel/komisyonlar/texts.ts");
  assert.match(texts, /`\$\{g\.closed\.length\} gün kapalı`/);
});

// ---------------------------------------------------------------- Bugün

const NOON = tr("2026-10-22T14:00");
const STOCK = { month: "2026-10", counted: 0, total: 40, prevMonth: "2026-09", prevHasData: true, prevCounted: 40, prevTotal: 40 };
const cash = { today: null, yesterday: null, firstDate: "2026-10-01" };
const staff = (o: Partial<DayFacts> = {}): DayFacts => ({ role: "staff", now: NOON, cash, waste: { count: 0, zayi: null, ikram: null }, stock: STOCK, ...o });
const admin = (o: Partial<DayFacts> = {}): DayFacts => ({ role: "admin", now: NOON, cash, stock: STOCK, system: [], payments: [], invoices: { review: 0 }, ...o });
const row = (tasks: DayTask[], key: string) => tasks.find((t) => t.key === key) ?? null;
const closed = (state: "approved" | "pending" | "rejected", note: string | null = null): DayFacts["closed"] => ({ yesterday: { state, by: "Ahmet", requestId: 7, note } });

test("Bugün › dünkü kasa raporu: bildirim yok, bekliyor, onaylandı, reddedildi (iki rol)", () => {
  // Yok: personele "kapalıysa … “Kafe kapalıydı” deyin"
  assert.match(row(dayTasks(staff(), ANA_PARA_BICIMI), "kasa-dun")!.detail, /kapalıysa raporun sayfasında “Kafe kapalıydı” deyin/);
  // Bekliyor
  const sp1 = row(dayTasks(staff({ closed: closed("pending") }), ANA_PARA_BICIMI), "kasa-dun")!;
  assert.equal(sp1.status, "todo");
  assert.equal(sp1.badge, "Onayda");
  assert.equal(sp1.detail, "Ahmet kapalıydı dedi (onay bekliyor). Kafe açıktıysa raporu bugün girin; yarından itibaren yöneticinin onayıyla girilir.");
  const ad1 = row(dayTasks(admin({ closed: closed("pending") }), ANA_PARA_BICIMI), "kasa-dun")!;
  assert.equal(ad1.badge, "Onay bekliyor");
  assert.equal(ad1.action, "Onaya bak");
  assert.equal(ad1.href, "/panel/onaylar#istek-7");
  // Onaylandı: iki rolde satır yok
  assert.equal(row(dayTasks(staff({ closed: closed("approved") }), ANA_PARA_BICIMI), "kasa-dun"), null);
  assert.equal(row(dayTasks(admin({ closed: closed("approved") }), ANA_PARA_BICIMI), "kasa-dun"), null);
  // Reddedildi: personele yöneticinin notu; yöneticide olağan "Girilmedi"
  const sp2 = row(dayTasks(staff({ closed: closed("rejected", "Z raporu çıkmış") }), ANA_PARA_BICIMI), "kasa-dun")!;
  assert.equal(sp2.detail, "Yönetici bildirimi reddetti: Z raporu çıkmış. Raporu bugün girin.");
  assert.equal(row(dayTasks(staff({ closed: closed("rejected") }), ANA_PARA_BICIMI), "kasa-dun")!.detail, "Yönetici bildirimi reddetti. Raporu bugün girin.");
  assert.equal(row(dayTasks(admin({ closed: closed("rejected") }), ANA_PARA_BICIMI), "kasa-dun")!.badge, "Girilmedi");
});

function list(name: string, run: boolean): ChecklistLite {
  return {
    templateId: name.length,
    name,
    opensAt: "08:00",
    dueAt: "11:00",
    required: 11,
    photos: 0,
    staffAllowed: true,
    run: run ? { required: 11, done: 3, complete: false, photosLeft: 0, photos: 0, missing: [], issues: [], contributors: ["Ayşe"], firstAt: NOON.toISOString(), lastAt: NOON.toISOString() } : null,
  } as ChecklistLite;
}

test("Bugün › dünkü kontrol listeleri (yönetici): onaylı kapalıda açılmamış liste satır değil; bekleyende 'Onaya bak'", () => {
  const yesterday = { day: "2026-10-21", lists: [list("Açılış", false), list("Kapanış", false)] };
  assert.ok(row(dayTasks(admin({ checklistsYesterday: yesterday }), ANA_PARA_BICIMI), "liste-dun"));
  assert.equal(row(dayTasks(admin({ checklistsYesterday: yesterday, closed: closed("approved") }), ANA_PARA_BICIMI), "liste-dun"), null);
  // Açılmış bir liste varsa kapalı olsa da görünür (kanıt)
  assert.ok(row(dayTasks(admin({ checklistsYesterday: { day: "2026-10-21", lists: [list("Açılış", true)] }, closed: closed("approved") }), ANA_PARA_BICIMI), "liste-dun"));
  const pend = row(dayTasks(admin({ checklistsYesterday: yesterday, closed: closed("pending") }), ANA_PARA_BICIMI), "liste-dun")!;
  assert.match(pend.detail, /· Personel kapalıydık dedi \(onay bekliyor\)$/);
  assert.equal(pend.action, "Onaya bak");
  assert.equal(pend.href, "/panel/onaylar#istek-7");
});

// ---------------------------------------------------------------- Kontrol listeleri şube şube (22 Kasım 2026)

/** Şube kütüğü: Tuzla ve Marina açık, online kanal; `marinaFrom`: Marina'nın açılış günü */
const kutuk = (marinaFrom: string | null = null, marinaActive = true) => [
  { id: "tuzla", kind: "fiziksel", active: true, openedOn: null },
  { id: "marina", kind: "fiziksel", active: marinaActive, openedOn: marinaFrom },
  { id: "online", kind: "online", active: true, openedOn: null },
];
const marks = (rows: (string | null)[], branches = kutuk(), day = "2026-11-11") => closedMarksOf(rows.map((branchId) => ({ branchId })), branches, day);
/** Şubeli liste (null: bütün şubelerin listesi) */
const blist = (name: string, branchId: string | null, run = false) => ({ ...list(name, run), branchId });
const names = (lists: { name: string }[]) => lists.map((l) => l.name);

test("kapalı işaretler şube şube: şubeli kayıt kendi şubesinin ya da işletmenin işaretiyle, bütün şubelerin kaydı işletme kapalıyken", () => {
  const none = marks([]);
  assert.deepEqual([none.all, [...none.branches], none.open], [false, [], ["tuzla", "marina"]], "online kanal fiziksel şube değil");
  assert.equal(closedForBranch("tuzla", none), false);
  assert.equal(closedForBranch(null, none), false);
  // Yalnız Tuzla kapalı: Marina açıktı, bütün şubelerin listesi beklenir
  const tuzla = marks(["tuzla"]);
  assert.equal(closedForBranch("tuzla", tuzla), true);
  assert.equal(closedForBranch("marina", tuzla), false, "Tuzla'nın kapalı günü Marina'nın günü değil");
  assert.equal(closedForBranch(null, tuzla), false);
  assert.equal(closedForBranch(undefined, tuzla), false, "şubesi verilmeyen liste bütün şubelerin");
  // İki şube de kendi işaretiyle kapalı: işletme kapalı
  assert.equal(closedForBranch(null, marks(["tuzla", "marina"])), true);
  // İşletme geneli işaret her şubede
  const all = marks([null]);
  assert.deepEqual([closedForBranch("tuzla", all), closedForBranch("marina", all), closedForBranch(null, all)], [true, true, true]);
  // Marina o gün açılmamıştı ya da pasif: Tuzla'nın işareti işletmenin işaretidir (tek şubeli günlerdeki gibi)
  assert.equal(closedForBranch(null, marks(["tuzla"], kutuk("2026-11-20"))), true);
  assert.equal(closedForBranch(null, marks(["tuzla"], kutuk("2026-11-11"))), false, "açılış günü açık sayılır");
  assert.equal(closedForBranch(null, marks(["tuzla"], kutuk(null, false))), true);
});

test("zil › dünkü kontrol listeleri şube şube: Marina'nın kapalı günü Tuzla'nın eksik listesini susturmaz", () => {
  const lists = [blist("Tuzla açılış", "tuzla"), blist("Marina açılış", "marina"), blist("Kapanış", null), blist("Tuvalet", "tuzla", true)];
  assert.deepEqual(names(closedDayBellLists(lists, marks([]))), ["Tuzla açılış", "Marina açılış", "Kapanış", "Tuvalet"]);
  assert.deepEqual(names(closedDayBellLists(lists, marks(["marina"]))), ["Tuzla açılış", "Kapanış", "Tuvalet"]);
  assert.deepEqual(names(closedDayBellLists(lists, marks(["tuzla"]))), ["Marina açılış", "Kapanış", "Tuvalet"]);
  assert.deepEqual(names(closedDayBellLists(lists, marks(["tuzla", "marina"]))), ["Tuvalet"], "açılmış liste kapalı günde de görünür");
  assert.deepEqual(names(closedDayBellLists(lists, marks([null]))), ["Tuvalet"]);
  // Tek şubeli gün (Marina açılmamıştı): eski kural aynen (`!closedYesterday || l.run`)
  const solo = [blist("Tuzla açılış", "tuzla"), blist("Kapanış", null), blist("Tuvalet", "tuzla", true)];
  for (const rows of [[], ["tuzla"], [null]] as (string | null)[][]) {
    const m = marks(rows, kutuk("2026-11-20"));
    assert.deepEqual(closedDayBellLists(solo, m), solo.filter((l) => !rows.length || l.run), `işaret: ${JSON.stringify(rows)}`);
  }
});

test("sabah e-postası › kontrol kutusu şube şube: kapalı şubenin açılmamış listesi düşer; öteki şubenin raporu onu açmaz", () => {
  const lists = [blist("Tuzla açılış", "tuzla"), blist("Marina açılış", "marina"), blist("Kapanış", null)];
  // Marina kapalı, Tuzla açık ve raporlu: önceden Tuzla'nın raporu yüzünden Marina'nın listesi de eksik yazılıyordu
  assert.deepEqual(names(closedDayDigestLists(lists, marks(["marina"]), new Set(["tuzla"]))), ["Tuzla açılış", "Kapanış"]);
  // Tuzla kapalı, Marina raporlu: Tuzla'nın kapalı gününün listesi eksik yazılmaz
  assert.deepEqual(names(closedDayDigestLists(lists, marks(["tuzla"]), new Set(["marina"]))), ["Marina açılış", "Kapanış"]);
  // Marina kapalı, sabah hiçbir rapor yok: önceden kutu hiç çıkmıyor, Tuzla'nın eksik listesi düşüyordu
  assert.deepEqual(names(closedDayDigestLists(lists, marks(["marina"]), new Set())), ["Tuzla açılış", "Kapanış"]);
  // Kapalı işaretli şubede günün izi varsa (aralıklı kapanışın içinde rapor girildi, liste başladı) eksikler yazılır
  assert.deepEqual(names(closedDayDigestLists(lists, marks(["tuzla"]), new Set(["tuzla"]))), ["Tuzla açılış", "Marina açılış", "Kapanış"]);
  const started = [...lists, blist("Tuvalet", "tuzla", true)];
  assert.deepEqual(names(closedDayDigestLists(started, marks(["tuzla"]), new Set())), ["Tuzla açılış", "Marina açılış", "Kapanış", "Tuvalet"]);
  // İşletme kapalı, hiç iz yok: hepsi düşer (kutu yok)
  assert.deepEqual(closedDayDigestLists(lists, marks([null]), new Set()), []);
  assert.deepEqual(closedDayDigestLists(lists, marks(["tuzla", "marina"]), new Set()), []);
  // Tek şubeli gün: eski kural aynen (kapalı + rapor yok + açılan liste yok → kutu yok; iz varsa hepsi)
  const solo = [blist("Tuzla açılış", "tuzla"), blist("Kapanış", null)];
  const m = marks(["tuzla"], kutuk("2026-11-20"));
  assert.deepEqual(closedDayDigestLists(solo, m, new Set()), []);
  assert.deepEqual(names(closedDayDigestLists(solo, m, new Set(["tuzla"]))), ["Tuzla açılış", "Kapanış"]);
  assert.deepEqual(names(closedDayDigestLists([...solo, blist("Tuvalet", "tuzla", true)], m, new Set())), ["Tuzla açılış", "Kapanış", "Tuvalet"]);
  assert.deepEqual(names(closedDayDigestLists(solo, marks([], kutuk("2026-11-20")), new Set())), ["Tuzla açılış", "Kapanış"], "kapalı değilse hepsi");
});

test("kaynak: zil, sabah e-postası ve AsilPOS kanıtı şubesiz okumaz", () => {
  // Zil ve e-posta kapalı günü şube şube okur (önceden şubesiz isClosedDay: herhangi bir şubenin işareti)
  const bell = read("src/server/actions/notifications.ts");
  assert.doesNotMatch(bell, /isClosedDay\(/);
  assert.match(bell, /admin \? closedMarksOn\(yesterday\) : null/);
  assert.match(bell, /closedDayBellLists\(lists\.get\(yesterday\) \?\? \[\], marks\)/);
  const data = read("src/server/data/checklists.ts");
  assert.doesNotMatch(data, /isClosedDay\(/);
  assert.match(data, /closedMarksOn\(day\)/);
  assert.match(data, /closedDayDigestLists\(lists, marks, new Set\(reports\.map\(\(r\) => r\.branchId\)\)\)/);
  // Kaydın şubesi günün listesiyle gelir (şubeli listede listenin, bütün şubelerin listesinde satırın şubesi; şube ayrımı)
  assert.match(read("src/server/checklists/store.ts"), /run: summary,\n {4}branchId: copy\.branchId,/);
  // AsilPOS'un gün sonu kanıtı: şube verilmezse AsilPOS'un şubesininki (günün herhangi bir satırı değil)
  const closed = read("src/server/closed-days.ts");
  const ev = closed.slice(closed.indexOf("async function asilposEvidence"), closed.indexOf("/** İş gününün penceresi"));
  assert.match(ev, /const branches = branchId \? \[branchId\] : countedTillIds\(switchDays\);/, "şube verilmezse sayılan kasalar (çok şube)");
  assert.match(ev, /\.where\(and\(eq\(s\.posDayReports\.date, date\), eq\(s\.posDayReports\.branchId, branch\)\)\)/);
  assert.match(ev, /switchDayFor\(switchDays, branch\)/);
  assert.match(ev, /loadSwitchDays\(db\)/, "geçiş günü şubenin şube ayarından");
  const saved = closed.slice(closed.indexOf("export async function onAsilposDaySaved"), closed.indexOf("export async function onNextReport"));
  assert.match(saved, /await switchDayOf\(branchId, tx\)/);
});

// ---------------------------------------------------------------- Personelin özel günleri

test("personelin özel günü: tür, etki, ad, sıra, yarından, 3 gün, 60 gün, çakışma, 14 gün, düzenleme kilidi, günlük 20", () => {
  const ok = { kind: "derbi", title: "Derbi", dateFrom: "2026-10-25", dateTo: "2026-10-25", effect: 0.15 };
  const ctx = { today: "2026-10-22", ownFutureDays: 0, overlapping: [] as string[], writesToday: 0 };
  const T = STAFF_SPECIAL_TEXT;
  assert.equal(staffSpecialCheck(ok, ctx), null);
  assert.equal(staffSpecialCheck({ ...ok, effect: 0 }, ctx), null);
  assert.equal(staffSpecialCheck({ ...ok, effect: -0.15 }, ctx), null);
  assert.equal(staffSpecialCheck({ ...ok, kind: "kapali" }, ctx), T.kind);
  assert.equal(staffSpecialCheck({ ...ok, effect: 0.3 }, ctx), T.effect);
  assert.equal(staffSpecialCheck({ ...ok, title: "  " }, ctx), "Ad gerekli");
  assert.equal(staffSpecialCheck({ ...ok, dateTo: "2026-10-24" }, ctx), "Bitiş başlangıçtan önce olamaz");
  // Takvimde olmayan gün (biçimi doğru olsa da) kaydedilmez
  assert.equal(staffSpecialCheck({ ...ok, dateFrom: "2026-10-32", dateTo: "2026-10-32" }, ctx), T.date);
  assert.equal(staffSpecialCheck({ ...ok, dateFrom: "2026-11-30", dateTo: "2026-11-31" }, { ...ctx, today: "2026-11-13" }), T.date);
  assert.equal(staffSpecialCheck({ ...ok, dateFrom: "2026-10-22", dateTo: "2026-10-22" }, ctx), T.tomorrow);
  assert.equal(staffSpecialCheck({ ...ok, dateFrom: "2026-10-23", dateTo: "2026-10-25" }, ctx), null);
  assert.equal(staffSpecialCheck({ ...ok, dateFrom: "2026-10-23", dateTo: "2026-10-26" }, ctx), "En çok 3 gün seçilebilir");
  assert.equal(staffSpecialCheck({ ...ok, dateFrom: "2026-12-21", dateTo: "2026-12-21" }, ctx), null);
  assert.equal(staffSpecialCheck({ ...ok, dateFrom: "2026-12-22", dateTo: "2026-12-22" }, ctx), "En çok 60 gün ileriye girilebilir");
  assert.equal(staffSpecialCheck(ok, { ...ctx, overlapping: ["Kampanya"] }), "Bu günlerde zaten bir özel gün var: Kampanya");
  assert.equal(staffSpecialCheck({ ...ok, dateTo: "2026-10-27" }, { ...ctx, ownFutureDays: 11 }), null);
  assert.equal(staffSpecialCheck({ ...ok, dateTo: "2026-10-27" }, { ...ctx, ownFutureDays: 12 }), "Gelecekte en çok 14 gün işaretleyebilirsiniz");
  for (const editing of [{ started: true, adminTouched: false, own: true }, { started: false, adminTouched: true, own: true }, { started: false, adminTouched: false, own: false }]) {
    assert.equal(staffSpecialCheck(ok, { ...ctx, editing }), "Başlamış ya da yöneticinin düzenlediği özel gün değiştirilemez");
  }
  assert.equal(staffSpecialCheck(ok, { ...ctx, editing: { started: false, adminTouched: false, own: true } }), null);
  assert.equal(staffSpecialCheck(ok, { ...ctx, writesToday: 20 }), T.daily);
  assert.equal(staffSpecialLine("25 Eki Cmt", "Derbi / maç · +%15", "Ahmet"), "25 Eki Cmt · Derbi / maç · +%15 · Ahmet ekledi");
  for (const t of Object.values(T)) assert.doesNotMatch(typeof t === "string" ? t : t("x"), /—/);
});


// ---------------------------------------------------------------- Kanıt

test("kanıt: işlem geçmişinde hesap ve hatırlatıcı sayılmaz; silme sayılır", () => {
  for (const a of ["Parola değiştirildi", "Hesap bilgileri değişti", "İki adımlı doğrulama açıldı", "Kurtarma kodları yenilendi", "Diğer cihazlardaki oturumlar kapatıldı", "Hatırlatıcı eklendi", "Özel gün", "Kapalı gün bildirildi", "Bildirim ayarları"]) {
    assert.equal(isEvidenceAction(a), false, a);
  }
  for (const a of ["Kasadan çıkan silindi", "Zayi kaydı silindi", "Kasa raporu", "Kontrol listesi", "Karaoke sayacı silindi"]) assert.equal(isEvidenceAction(a), true, a);
  assert.ok(EVIDENCE_IGNORED_ACTIONS.includes("Hatırlatıcı"));
});

test("kanıt: Z no boşluğu, açılış sürekliliği, kırmızı satırlar ve personelin isteğinin kapısı", () => {
  const prev = { date: "2026-10-21", zNo: "1305" };
  const next = { date: "2026-10-23", zNo: "1307" };
  assert.equal(zGapOf("2026-10-22", prev, next, 0)?.level, "red");
  assert.equal(zGapOf("2026-10-22", prev, next, 1)?.level, "warn");
  assert.equal(zGapOf("2026-10-22", prev, { ...next, zNo: "1306" }, 0), null);
  assert.equal(zGapOf("2026-10-22", prev, { ...next, zNo: "Z-1" }, 0), null);
  assert.equal(zGapOf("2026-10-22", null, next, 0), null);
  assert.equal(sp(openingText({ date: "2026-10-21", carry: 1100 }, { date: "2026-10-23", opening: 1100 }, ANA_PARA_BICIMI)!.text), "23 Ekim açılışı 21 Ekim devriyle tutuyor");
  assert.equal(sp(openingText({ date: "2026-10-21", carry: 1100 }, { date: "2026-10-23", opening: 500 }, ANA_PARA_BICIMI)!.text), "23 Ekim açılışı 21 Ekim devriyle tutmuyor: 600 ₺ az");
  assert.deepEqual(closedEvidenceText(EMPTY_EVIDENCE), { red: [], warn: [], info: [] });
  const e = { ...EMPTY_EVIDENCE, cashOuts: 2, karaoke: 1, staffWrites: 3, zGap: { level: "red" as const, text: "Z eksik" }, site: { cafe: 4, manual: 0, counter: 1, shop: 2 } };
  const lines = closedEvidenceText(e);
  assert.deepEqual(lines.red, ["2 kasadan çıkan satırı", "1 karaoke oturumu", "İşlem geçmişinde personelin 3 kaydı", "Z eksik", "Sitede 4 kafe siparişi", "Kasada ödenen 1 uygulama siparişi"]);
  assert.deepEqual(lines.info, ["Sitede 2 mağaza siparişi (kargo; kafe açıklığını göstermez)"]);
  // Açılış farkı yalnız uyarı
  assert.deepEqual(closedEvidenceText({ ...EMPTY_EVIDENCE, opening: { ok: false, text: "tutmuyor" } }), { red: [], warn: ["tutmuyor"], info: [] });
  // Personelin isteği: panelde iz yoksa açılır (site yöneticinin kartında)
  assert.equal(hasPanelEvidence(EMPTY_EVIDENCE), false);
  assert.equal(hasPanelEvidence({ ...EMPTY_EVIDENCE, waste: 1 }), true);
  assert.equal(hasPanelEvidence({ ...EMPTY_EVIDENCE, zGap: { level: "warn", text: "x" } }), false);
  assert.equal(hasPanelEvidence({ ...EMPTY_EVIDENCE, site: { cafe: 3, manual: 0, counter: 0, shop: 0 } }), false);
  // Kanıtta tutar yok
  for (const l of [...lines.red, ...lines.info]) assert.doesNotMatch(l, /₺/);
  assert.equal(closedBellTitle("23 Eki Per", "revoked"), "23 Eki Per: kapalı gün geri alındı");
});

test("kanıt şube başına (denetim 21 Kasım #1): Z no ve açılış aynı şubenin raporlarıyla, şubelerin sonucu birleşir", () => {
  // Tuzla 1240 → 1241 (arada yalnız bu gün: boşluk yok), Marina 30 → 31; şubeler arası karşılaştırma (30 → 1241) kırmızıydı
  const tuzla = {
    zGap: zGapOf("2026-11-18", { date: "2026-11-17", zNo: "1240" }, { date: "2026-11-19", zNo: "1241" }, 0),
    opening: openingText({ date: "2026-11-17", carry: 1100 }, { date: "2026-11-19", opening: 1100 }, ANA_PARA_BICIMI),
  };
  const marina = {
    zGap: zGapOf("2026-11-18", { date: "2026-11-17", zNo: "0030" }, { date: "2026-11-19", zNo: "0031" }, 0),
    opening: openingText({ date: "2026-11-17", carry: 400 }, { date: "2026-11-19", opening: 400 }, ANA_PARA_BICIMI),
  };
  assert.equal(zGapOf("2026-11-18", { date: "2026-11-17", zNo: "0030" }, { date: "2026-11-19", zNo: "1241" }, 0)?.level, "red", "eski hata: Marina'nın Z'si Tuzla'nınkiyle");
  const both = mergeBranchContinuity([marina, tuzla]);
  assert.equal(both.zGap, null);
  assert.equal(both.opening?.ok, true);
  assert.equal(hasPanelEvidence({ ...EMPTY_EVIDENCE, ...both }), false);
  // Bir şubede kırmızı: kırmızı (öteki şubenin uyarısı ya da boşluğu yokken de)
  const red = { zGap: { level: "red" as const, text: "Z no 1240 (17 Kas) ile 1242 (19 Kas) arasında 1 Z eksik" }, opening: null };
  const warn = { zGap: { level: "warn" as const, text: "uyarı" }, opening: { ok: false, text: "tutmuyor" } };
  assert.deepEqual(mergeBranchContinuity([marina, warn, red]).zGap, red.zGap);
  assert.deepEqual(mergeBranchContinuity([marina, warn]).zGap, warn.zGap);
  assert.equal(hasPanelEvidence({ ...EMPTY_EVIDENCE, ...mergeBranchContinuity([tuzla, red]) }), true);
  // Açılış: ilk tutmayan, yoksa ilk tutan
  assert.deepEqual(mergeBranchContinuity([tuzla, warn]).opening, warn.opening);
  assert.deepEqual(mergeBranchContinuity([tuzla, marina]).opening, tuzla.opening);
  // Komşu raporu olan şube yok
  assert.deepEqual(mergeBranchContinuity([]), { zGap: null, opening: null });
});

// ---------------------------------------------------------------- Kaynak

test("kaynak (denetim 21 Kasım #1): kapalı günün Z no ve açılış sürekliliği ile fotoğrafın Z sırası raporun kendi şubesinden", () => {
  const src = read("src/server/closed-days.ts");
  const next = src.slice(src.indexOf("export async function onNextReport"), src.indexOf("// ---------------------------------------------------------------- Okuyucular"));
  assert.match(next, /report: \{ date: string; branchId: string; zNo: string \| null; openingCash: number \}/);
  assert.match(next, /\.where\(and\(lt\(s\.cashReports\.date, day\), eq\(s\.cashReports\.branchId, report\.branchId\)\)\)/);
  const evidence = src.slice(src.indexOf("export async function closedDayEvidence"), src.indexOf("/** İşlem geçmişine"));
  // Önceki ve sonraki rapor şube başına (DISTINCT ON branch_id), şubeler mergeBranchContinuity ile birleşir
  assert.equal([...evidence.matchAll(/\.selectDistinctOn\(\[s\.cashReports\.branchId\]/g)].length, 2);
  assert.match(evidence, /\.orderBy\(asc\(s\.cashReports\.branchId\), desc\(s\.cashReports\.date\)\)/);
  assert.match(evidence, /\.orderBy\(asc\(s\.cashReports\.branchId\), asc\(s\.cashReports\.date\)\)/);
  assert.match(evidence, /mergeBranchContinuity\(/);
  // writeCashReport raporun kendisini (şubesiyle) verir
  assert.match(read("src/server/cash/report-store.ts"), /await onNextReport\(tx, row\);/);
  // Fotoğraftan okunan ModPOS Z'sinin "eski bir Z raporu" denetimi formun kasasının önceki raporuyla
  const photo = read("src/server/photo-read/read.ts");
  const prevZ = photo.slice(photo.indexOf("async function previousZNo"), photo.indexOf("async function okcTypical"));
  assert.match(prevZ, /eq\(s\.cashReports\.branchId, branchId\)/);
  // Şube formun kasası: okuyucu kasanın şubesini (currentPhysicalBranch, currentTillBranch'in okuması) bir kez okur, istemin
  // para birimi ve önceki Z aynı satırdan (fotografParasi; kasa fotoğrafında hep kasanın satırı)
  const parasi = photo.slice(photo.indexOf("async function fotografParasi"), photo.indexOf("export async function readPhotoFor"));
  assert.match(parasi, /if \(kind !== "fis" \|\| tekrarKasasi\) \{\n\s+const kasa = await currentPhysicalBranch\(\);\n\s+return \{ para: subeParasi\(kasa\), marka: epostaMarkasi\(kasa\), kasa \};/);
  assert.match(photo, /const \[prevZNo, run\] = await Promise\.all\(\[previousZNo\(input\.day, okunan\.kasa!\.id\)/);
});

test("kaynak: eylemler kendi oturumunu ve rolünü denetler; yardımcı dışa verilmez", () => {
  const closedActions = read("src/server/actions/closed-days.ts");
  assert.match(closedActions, /^"use server";/);
  assert.deepEqual([...closedActions.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((m) => m[1]).sort(), ["markClosedDay", "requestClosedDay", "reviewClosedDay"]);
  const body = (src: string, name: string) => src.slice(src.indexOf(`export async function ${name}`));
  // Müdür yöneticinin düzeyinde: istek açmaz, doğrudan işaretler (opsLevel; docs/ROLLER.md)
  assert.match(body(closedActions, "requestClosedDay"), /^export async function \w+\([^)]*\) \{\s*return attempt\(async \(\) => \{\s*const me = await requireCan\("kayit\.yaz"(?:, "\w+")?\);\s*(?:\/\/[^\n]*\n\s*)*if \(opsLevel\(me\.role\) === "admin"\) throw new UserError/);
  assert.match(body(closedActions, "reviewClosedDay"), /^export async function \w+\([^)]*\) \{\s*return attempt\(async \(\) => \{\s*(?:\/\/[^\n]*\n\s*)*const me = await requireCan\("onay"(?:, "\w+")?\);/);
  assert.match(body(closedActions, "markClosedDay"), /^export async function \w+\([^)]*\) \{\s*return attempt\(async \(\) => \{\s*const me = await requireCan\("isletme\.yonet"(?:, "\w+")?\);/);
  const special = read("src/server/actions/special-days-staff.ts");
  assert.match(special, /^"use server";/);
  assert.deepEqual([...special.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((m) => m[1]).sort(), ["deleteStaffSpecialDay", "saveStaffSpecialDay"]);
  for (const n of ["saveStaffSpecialDay", "deleteStaffSpecialDay"]) {
    assert.match(body(special, n), /^export async function \w+\([^)]*\) \{\s*return attempt\(async \(\) => \{\s*const me = (?:adminActor\()?await requireCan\("kayit\.yaz"(?:, "\w+")?\)\)?;\s*(?:\/\/[^\n]*\n\s*)?if \(me\.role === "admin"\) throw new UserError/);
  }
  // Personelin özel gün dönüşü yalnız kimlik; tutar ve tahmin yok
  assert.match(body(special, "saveStaffSpecialDay"), /return \{ id: out\.id \};/);
  assertNoCostKeys(special, "special-days-staff.ts");
  // Dalga 9'un eylemleri personelinkiyle aynı danışma kilidini alır, yöneticinin düzenlemesi updated_by yazar; L5'in
  // ileri tarihli kapalı gün eylemleri (ekle, sil) de aynı kilidi alır: 2 + 2
  const forecast = read("src/server/actions/special-days.ts");
  assert.equal([...forecast.matchAll(/await lockSpecialDays\(tx\);/g)].length, 4);
  assert.match(forecast, /updatedBy: me\.id, updatedByName: me\.name/);
  assert.match(read("src/server/closed-days.ts"), /pg_advisory_xact_lock\(hashtext\('ozel-gun'\)\)/);
});

// Özel günler bölümü 4 Aralık 2026'da kaldırıldı (L5): eski adres Kasa raporu'nun kapalı günler bölümüne yönlenir;
// personelin "Kapalı gün bildirimlerim"i Kasa raporu'nda, ileri tarihli kapalı gün yönetici ve müdürün kartında
test("kaynak: Kapalı gün bildirimlerim Kasa raporu'nda (personel), prop'larda kindHistory, tutar ve gerçekleşen etki yok; okuyucu sabit sütunlu", () => {
  const page = read("src/app/panel/kasa/page.tsx");
  const client = read("src/app/panel/kasa/closed-requests.tsx");
  for (const src of [read("src/app/panel/ozel-gunler/page.tsx"), client]) {
    assert.doesNotMatch(src, /kindHistory|amount|realised|realized|actual/);
    assertNoCostKeys(src, "kapali-gun-bildirimlerim");
  }
  // Liste personelin dalında, kendi bildirimleriyle (yönetici dalı okumaz); kart yalnız bildirim varken
  assert.match(page, /admin \? Promise\.resolve\(\[\]\) : ownClosedRequests\(user\),/);
  // Bildirim yokken de çapa (#kapali-gunler) personelin ekranında: eski adres ve bağlantılar boşa düşmez
  assert.match(page, /\{closedMine\.length \? <ClosedRequestsCard closed=\{closedMine\} isTuru=\{view\.isTuru\} \/> : <span id="kapali-gunler" aria-hidden className="block scroll-mt-24" \/>\}/);
  assert.match(client, /<Card id="kapali-gunler"/);
  assert.match(client, /title="Kapalı gün bildirimlerim"/);
  // Eski adres yönlenir (sayfa ve proxy); ekranın bileşenleri kalktı
  assert.match(read("src/app/panel/ozel-gunler/page.tsx"), /redirect\("\/panel\/kasa#kapali-gunler"\);/);
  for (const f of ["special-days.tsx", "staff-special-days.tsx"]) assert.ok(!existsSync(join(process.cwd(), "src/app/panel/ozel-gunler", f)), f);
  const loader = read("src/server/staff-special.ts");
  const list = loader.slice(loader.indexOf("export async function staffSpecialList"));
  assert.doesNotMatch(list, /\.select\(\)/);
  // Başkasının notu gitmez
  assert.match(list, /note: own \? r\.note : null/);
});

test("kaynak: ileri tarihli kapalı günler (L5) Kasa raporu'nda; yetki markClosedDay'inki, şube formun kasası", () => {
  const actions = read("src/server/actions/special-days.ts");
  const body = (name: string) => actions.slice(actions.indexOf(`export async function ${name}`));
  for (const n of ["saveClosedDayAhead", "deleteClosedDayAhead"]) {
    assert.match(body(n).slice(0, 400), /^export async function \w+\([^)]*\): Promise<ActionResult<[^\n]*>> \{\s*return attempt\(async \(\) => \{\s*const me = await requireCan\("isletme\.yonet"(?:, "\w+")?\);/, n);
  }
  // Ekleme: yarından itibaren, formun kasası (müdür kendi şubesine kilitli; "Tümü"de şubesiz yazım reddedilir), yalnız kapali
  const save = body("saveClosedDayAhead").slice(0, 3000);
  assert.match(save, /if \(d\.dateFrom <= today\) throw new UserError\(CLOSED_AHEAD_TEXT\.notFuture\);/);
  assert.match(save, /const branchId = await formBranch\(d\.branchId, "till", \{ requireExplicit: true \}\);/);
  assert.match(save, /kind: "kapali" as const/);
  assert.match(save, /await logActivity\(me, "Kapalı gün eklendi"/);
  // Silme: bitmemiş satır; bütün şubelerin satırı yalnız yöneticinin, şubenin satırı kilitli hesapta yalnız kendi şubesi
  const del = body("deleteClosedDayAhead").slice(0, 2500);
  assert.match(del, /if \(!closedRangeEditable\(row, today\)\) throw new UserError\(CLOSED_AHEAD_TEXT\.ended\);/);
  // Kapalı ay kilidi silmeyle aynı işlemde (silinen satırın ilk günüyle)
  assert.match(del, /if \(!g\) throw new UserError\("Kapalı gün bulunamadı \(sayfayı yenileyin\)"\);\s*(\/\/[^\n]*\n\s*)+await assertMonthOpen\(tx, g\.dateFrom\);/);
  assert.match(del, /if \(me\.role !== "admin"\) throw new UserError\(CLOSED_AHEAD_TEXT\.sharedAdminOnly\);/);
  assert.match(del, /const refusal = await staffBranchRefusal\(me, row\.branchId\);/);
  assert.match(del, /await revokeClosedRequests\(tx, g\.id, "Yönetici kapalı işaretini kaldırdı"\);/);
  assert.match(del, /await logActivity\(me, "Kapalı gün silindi"/);
  // İşlem geçmişinin adları kapalı gün kanıtına girmez
  for (const a of ["Kapalı gün eklendi", "Kapalı gün silindi"]) assert.equal(isEvidenceAction(a), false, a);
  // Kasa sayfası: kart günden güne görünümünde, kapalı günü işaretleyen rolde; okuma şubenin
  const page = read("src/app/panel/kasa/page.tsx");
  assert.match(page, /const closedAhead = !showForm && can\(user\.role, "isletme\.yonet"\);/);
  assert.match(page, /closedAhead \? loadClosedDaysAhead\(view\.till, today\) : Promise\.resolve\(\[\]\),/);
  assert.match(page, /anchor=\{view\.settings === "rapor-alicilari" \? "kapali-gunler" : `kapali-gunler-\$\{view\.till\}`\}/);
  assert.match(page, /canDeleteShared=\{owner && !kapsamliMi\(user\)\}/);
  const reader = read("src/server/special-days.ts");
  const ahead = reader.slice(reader.indexOf("export async function loadClosedDaysAhead"));
  assert.match(ahead, /eq\(s\.specialDays\.kind, "kapali"\), gte\(s\.specialDays\.dateTo, addDays\(today, -SPECIAL_PAST_DAYS\)\), branchWhereWithShared\(s\.specialDays\.branchId, branchId\)/);
  assert.match(ahead, /\.filter\(\(r\) => closedRangeEditable\(r, today\)\)/);
  const card = read("src/app/panel/kasa/closed-ahead.tsx");
  assert.match(card, /saveClosedDayAhead\(\{ dateFrom: from, dateTo: to \|\| null, note: note\.trim\(\) \|\| null, branchId: till\.id \}\)/);
  assert.match(card, /<Card id=\{anchor\}/);
});

test("zil: reddedilen ya da geri alınan kapalı gün bildirimi; gün personelde, geç rapor penceresinde ya da yalnız yöneticide", () => {
  // 25 Ekim Cumartesi 10:00: dün 24'ü (personelde), 22'si geç rapor penceresinde (dünden eski, son 14 gün), 10'u dışında
  const now = tr("2026-10-25T10:00");
  assert.equal(closedFollowUp("2026-10-24", now, false), "staff");
  assert.equal(closedFollowUp("2026-10-22", now, false), "late");
  assert.equal(closedFollowUp("2026-10-11", now, false), "late");
  assert.equal(closedFollowUp("2026-10-10", now, false), "admin");
  // Gün raporlu (işaret rapor girildiği için kalktı): girilecek rapor yok, zil kendi metnini yazar
  assert.equal(closedFollowUp("2026-10-22", now, true), "staff");
  assert.equal(closedFollowUp("2026-10-10", now, true), "staff");
  assert.equal(CLOSED_FOLLOW_UP_TEXT.late, "Kafe açıktıysa raporu Z fotoğrafıyla geç rapor olarak girin; yönetici onaylar.");
  assert.equal(CLOSED_FOLLOW_UP_TEXT.admin, "Raporu yönetici girecek; Z raporunu yöneticiye iletin.");
  // Notsuz geri alma: gün personeldeyken metin "raporu yönetici girecek" demez
  assert.equal(staffResultBell({ kind: "kapali-gun", status: "revoked", day: "2026-10-24", note: null }).body, "Kapalı işareti kalktı; raporu girin");
  const bell = read("src/server/bell/kasa.ts");
  assert.match(bell, /const follow = r\.kind === "kapali-gun" && r\.status !== "approved" \? closedFollowUp\(r\.day!, now, reported\.has\(r\.day!\)\) : "staff";/);
  assert.match(bell, /body: follow === "staff" \? t\.body : closedFollowUpText\(follow\),/);
  // Adres zil ve isteğin sonucunun telefon bildirimi için tek yerde (src/lib/cash-requests.ts › staffResultHref)
  assert.match(bell, /href: staffResultHref\(r\.day!, now, follow\),/);
  assert.match(read("src/lib/cash-requests.ts"), /return follow === "late" \|\| staffCanReport\(day, now\) \? `\/panel\/kasa\?gun=\$\{day\}` : "\/panel\/kasa#isteklerim";/);
  assert.equal(staffResultHref("2026-10-24", now, "staff"), "/panel/kasa?gun=2026-10-24", "gün personelde");
  assert.equal(staffResultHref("2026-10-22", now, "late"), "/panel/kasa?gun=2026-10-22", "geç rapor penceresi");
  assert.equal(staffResultHref("2026-10-22", now, "staff"), "/panel/kasa#isteklerim");
  assert.equal(staffResultHref("2026-10-10", now, "admin"), "/panel/kasa#isteklerim");
});

// Denetim 21 Kasım #23: satış tahmini (/panel/tahmin) 4 Kasım 2026'da kalktı; Özel günler de 4 Aralık 2026'da (L5):
// personelin özel gün satırı Kasa raporu'nun kapalı günler bölümüne götürür
test("zil: personelin özel gün satırı Kasa raporu'nun kapalı günlerine götürür (kaldırılan /panel/tahmin ve /panel/ozel-gunler'e değil)", () => {
  const bell = read("src/server/bell/kasa.ts");
  assert.match(bell, /href: verb \? "\/panel\/kasa#kapali-gunler" : "\/panel\/kasa",/);
  assert.doesNotMatch(bell.replace(/^\s*\/\/.*$/gm, ""), /\/panel\/ozel-gunler/);
  assert.match(read("src/app/panel/kasa/closed-ahead.tsx"), /<Card id=\{anchor\}/);
  assert.ok(!existsSync(join(process.cwd(), "src/app/panel/tahmin")), "ekran kalktı");
  // Kapalı gün ve özel gün metinlerinde kaldırılan ekranın yolu ya da adı kalmadı
  assert.doesNotMatch(bell.replace(/^\s*\/\/.*$/gm, ""), /\/panel\/tahmin/);
  for (const f of ["src/server/closed-days.ts", "src/lib/closed-days.ts"]) assert.doesNotMatch(read(f), /\/panel\/tahmin|Satış tahmini ›/, f);
});
