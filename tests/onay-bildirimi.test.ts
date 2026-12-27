// Onay isteklerinin telefon bildirimleri (docs/ONAYLAR.md › Bildirimler). (1) Dalga 2: personel yeni bir istek açınca push
// aboneliği olan yöneticilere ve isteğin şubesinin müdürüne kısa bildirim (kim, ne istedi, şube). Metnin saf hâli (src/lib/staff-requests.ts
// requestPushText) ve kaynak denetimleri: isteği açan her yol bildirimi işlemden sonra ve yalnız yeni istekte çağırır,
// gönderim isteği yeniden okur (hâlâ bekliyorsa), metinde personelin nedeni ve tutar yok. (2) İsteğin sonucu (21 Aralık
// 2026): onay ya da ret isteyen kişinin telefonuna; metnin saf hâli (src/lib/istek-sonucu.ts decisionPushText: zilin
// başlığı, sabit gövde, zilin adresi; not, tutar ve neden yok) ve karar veren her yolun listesi. Zilin satırları bayt
// bayt aynı (adresler ortak işlevlere taşındı; eski ifadeyle karşılaştırılır). Veritabanında: tests/bildirim-gonderim-db.test.ts.
// Çalıştırma: npx tsx --test tests/onay-bildirimi.test.ts

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { businessDate } from "../src/lib/cash-report";
import { CLOSED_FOLLOW_UP_TEXT, staffResultBell, staffResultHref, type CashRequestKind } from "../src/lib/cash-requests";
import { decisionPushText, DECISION_PUSH_STATUSES, DECISION_PUSH_TEXT, type DecisionFacts } from "../src/lib/istek-sonucu";
import { KaraokeDeletePayload, karaokeRequestWhen, sessionWhen, STAFF_KARAOKE_HREF, staffKaraokeResult } from "../src/lib/karaoke/timer-requests";
import { addDays } from "../src/lib/reminders";
import { can } from "../src/lib/roles";
import { KIND_LABEL, requestPushText, RETIRED_REQUEST_KINDS, STAFF_REQUEST_KINDS, STAFF_REQUEST_STATUSES, type StaffRequestKind } from "../src/lib/staff-requests";
import { LATE_WINDOW_DAYS, staffWasteHref, staffWasteResult, wasteItemText } from "../src/lib/waste-requests";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
const walk = (dir: string): string[] =>
  readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));

test("bildirim metni: başlıkta türün adı, gövdede kim ve ne istedi, birden çok şubede şube; adres karta iner", () => {
  const p = requestPushText({ id: 42, kind: "kasa-duzeltme", title: "22 Ekim kasa düzeltmesi", requestedByName: "Mehmet", branchName: "Tuzla" });
  assert.deepEqual(p, {
    title: "Onay isteği · Kasa düzeltmesi",
    body: "Mehmet: 22 Ekim kasa düzeltmesi · Tuzla",
    url: "/panel/onaylar#istek-42",
    tag: "istek-42",
  });
  const single = requestPushText({ id: 7, kind: "zayi-gec", title: " Latte M ×2 · 15 Eki ", requestedByName: "  ", branchName: null });
  assert.equal(single.body, "Personel: Latte M ×2 · 15 Eki", "şube yokken (tek şube) gövde yalnız kim ve ne; adsız isteyen 'Personel'");
  assert.equal(single.title, "Onay isteği · Geç zayi / ikram");
});

test("her canlı türün bildirim başlığı var; etiket isteğe özel (aynı isteğin bildirimi öncekinin yerine geçer)", () => {
  const retired: readonly StaffRequestKind[] = RETIRED_REQUEST_KINDS;
  for (const kind of STAFF_REQUEST_KINDS.filter((k) => !retired.includes(k))) {
    const p = requestPushText({ id: 1, kind, title: "x", requestedByName: "Ayşe", branchName: null });
    assert.ok(p.title.endsWith(KIND_LABEL[kind]), `${kind}: başlık türün adıyla biter`);
    assert.ok(!/₺|\d+[.,]\d{2}/.test(p.title + p.body), `${kind}: bildirimde tutar yok`);
  }
  assert.notEqual(requestPushText({ id: 1, kind: "kasa-silme", title: "x", requestedByName: "A", branchName: null }).tag, requestPushText({ id: 2, kind: "kasa-silme", title: "x", requestedByName: "A", branchName: null }).tag);
});

test("gönderim: yalnız yeni istek (güncelleme ve çift dokunuş göndermez), yanıttan sonra; istek yeniden okunur; yöneticilere ve karar verebilen müdüre", () => {
  const push = read("src/server/staff-requests/push.ts");
  assert.match(push, /^import "server-only";/);
  assert.match(push, /if \(!out\.created\) return;/, "güncellenen istek (sürüm artar) ve aynı istemci anahtarı yeniden bildirmez");
  assert.match(push, /after\(\(\) =>/, "bildirim yanıttan sonra: personelin isteği beklemez");
  assert.match(push, /eq\(r\.status, "pending"\)/, "arada geri çekilen ya da karara bağlanan istek bildirilmez");
  // Alıcılar isteğin şubesini gören etkin yöneticiler, isteyen hariç (şubelerle sınırlı yönetici başka şubeninkini almaz)
  assert.match(push, /const admins = await yoneticiAlicilari\(db, branchId, row\.requestedBy\);/);
  assert.match(read("src/server/notify/reachable.ts"), /eq\(s\.users\.role, "admin"\), eq\(s\.users\.active, true\), yoneticiKitlesi\(subeId\)/);
  assert.match(push, /sendPush\("approvals", \(dil\) => \(\{ kind: "approvals", \.\.\.text\((?:dil)?\) \}\), \{ userIds: \[\.\.\.admins, \.\.\.mudurler\],/);
  // Müdür: bildirim alabilen (`reachableUsers`), isteyen değil ve kararın kendi kuralından geçen; kural burada yeniden yazılmaz
  assert.match(push, /const mudurler = await istegiKararlayanMudurler\(db, row\);/);
  const mudur = push.slice(push.indexOf("async function istegiKararlayanMudurler"), push.indexOf("export async function sendDecisionPush"));
  assert.match(mudur, /await reachableUsers\(db\)/);
  assert.match(mudur, /await reviewBranchRefusal\(db, u, row\.id\)\) === null/);
  assert.match(mudur, /await adminCategoryOf\(db, /);
  assert.match(push, /requestPushText\(\{ id: row\.id, kind, title: yukluBaslik\(\{ kind, title: row\.title, day: row\.day, payload: row\.payload \}, dil\), requestedByName: row\.requestedByName, branchName \}(?:, dil)?\)/);
  assert.doesNotMatch(push, /r\.message/, "personelin nedeni okunmaz, bildirime girmez");
});

test("isteği açan her yolun eylemi bildirimi çağırır (yeni bir istek yolu eklenince burası da güncellenir)", () => {
  // createOrUpdateRequest'i çağıran alan çekirdekleri: yeni biri eklenirse eylemi pushNewRequest'i çağırmalı
  const cores = walk("src/server")
    .filter((f) => f !== "src/server/staff-requests/core.ts" && /createOrUpdateRequest\(/.test(read(f)))
    .sort();
  assert.deepEqual(cores, [
    "src/server/cash-outs/requests.ts",
    "src/server/cash/late.ts",
    "src/server/cash/requests.ts",
    "src/server/closed-day-requests.ts",
    "src/server/karaoke/timer.ts",
    "src/server/waste/core.ts",
  ]);
  const calls: Record<string, number> = {
    "src/server/actions/cash-requests.ts": 3,
    "src/server/actions/closed-days.ts": 1,
    "src/server/actions/waste-requests.ts": 2,
    "src/server/actions/cash-out-requests.ts": 2,
    "src/server/actions/karaoke.ts": 1,
  };
  for (const [file, n] of Object.entries(calls)) {
    const src = read(file);
    assert.equal((src.match(/pushNewRequest\(/g) ?? []).length, n, `${file}: her istek yolu bir kez`);
  }
  // Her çağrı alanın çekirdeğinden hemen sonra (işlem bitmiş, istek yazılmış)
  assert.match(read("src/server/actions/cash-requests.ts"), /const \{ row, changes, created \} = await inFormTill\(parsed\.branchId, \(\) => proposeCashCorrection\(getDb\(\), asActor\(me, "staff"\), data, undefined, \{ beforeWrite: [^\n]*\}\)\);\n\s+pushNewRequest\(\{ row, created \}\);/);
  assert.match(read("src/server/actions/karaoke.ts"), /const out = await proposeKaraokeDelete\(getDb\(\), me, data\);\n\s+pushNewRequest\(out\);/);
});

test("müdüre gitmeyen tür: kararını yalnız yöneticinin verdiği istek (eylemlerin kapılarıyla eşit; yeni karar yolu burayı da günceller)", () => {
  // Karar eylemi `requireAdmin` ile açılan türler bildirimde de yalnız yöneticinin; öbürleri `requireCan("onay", "sube")`
  const kapilar: Record<string, string> = {
    "src/server/actions/cash-requests.ts reviewCashRequest": 'requireCan("onay", "sube")',
    "src/server/actions/cash-out-requests.ts reviewCashOutRequest": 'requireCan("onay", "sube")',
    "src/server/actions/cash-out-requests.ts reviewPhotoRemoval": 'requireCan("onay", "sube")',
    "src/server/actions/closed-days.ts reviewClosedDay": 'requireCan("onay", "sube")',
    "src/server/actions/waste-requests.ts reviewWasteRequest": 'requireCan("onay", "sube")',
    "src/server/actions/karaoke.ts reviewKaraokeDeleteRequest": 'requireAdmin("isletme")',
  };
  const bulunan: Record<string, string> = {};
  for (const f of walk("src/server/actions")) {
    const src = read(f);
    for (const m of src.matchAll(/export async function (review\w+)\([\s\S]*?\n\}\n/g)) {
      if (!/pushDecision\(/.test(m[0])) continue;
      bulunan[`${f} ${m[1]}`] = /await (require\w+\([^)]*\))/.exec(m[0])?.[1] ?? "kapı yok";
    }
  }
  assert.deepEqual(bulunan, kapilar);
  assert.match(read("src/server/staff-requests/push.ts"), /const YONETICI_KARARLI_TURLER: readonly StaffRequestKind\[\] = \["karaoke-sil"\];/);
});

test("cihazdaki 'Onay bildirimleri' anahtarı isteğe karar verebilende: yönetici ve müdür", () => {
  const device = read("src/components/panel/live/device-alerts.tsx");
  assert.deepEqual((["admin", "manager", "staff"] as const).filter((r) => can(r, "onay")), ["admin", "manager"]);
  assert.match(device, /\{can\(role, "onay"\) \? \(\s+<ToggleRow\s+title="Onay bildirimleri"/);
  assert.match(device, /onChange=\{\(v\) => void changeTopic\("approvals", v\)\}/);
});

// ---------------------------------------------------------------- İsteğin sonucu (personele)

/** 25 Ekim 2026 Pazar 10:00 (Türkiye): dün 24'ü personelde, 11–23 geç rapor / geç kayıt penceresinde */
const NOW = new Date("2026-10-25T07:00:00Z");
/** Yöneticinin serbest yazdığı not: tutar ve kişi adı içerebilir, bildirime girmez */
const NOTE = "Z fotoğrafı okunmuyor; 2.400,50 ₺ yazan fişi Mehmet'e verin";
const facts = (o: Partial<DecisionFacts>): DecisionFacts => ({ id: 42, kind: "kasa-duzeltme", status: "approved", title: "22 Ekim kasa düzeltmesi", day: "2026-10-22", noted: false, ...o });
const NBSP = "\u00a0";

test("isteğin sonucu: başlık zilin satırıyla aynı, gövde sabit cümle; notlu rette 'Nedeni panelde'; adres zilin adresi", () => {
  assert.deepEqual(decisionPushText(facts({}), NOW), {
    title: `22${NBSP}Ekim kasa düzeltmeniz onaylandı`,
    body: "Rapor güncellendi",
    url: "/panel/kasa#isteklerim",
    tag: "istek-42-sonuc",
  });
  // Geç rapor reddedildi (Z fotoğrafını yeniden çekmek gerekir): not panelde, dokununca o güne (geç rapor yeniden girilir)
  assert.deepEqual(decisionPushText(facts({ kind: "kasa-gec", status: "rejected", noted: true, day: "2026-10-24" }), NOW), {
    title: `24${NBSP}Ekim kasa raporu reddedildi`,
    body: DECISION_PUSH_TEXT.reason,
    url: "/panel/kasa?gun=2026-10-24",
    tag: "istek-42-sonuc",
  });
  assert.equal(DECISION_PUSH_TEXT.reason, "Nedeni panelde");
  // Notsuz ret: zilin notsuz gövdesi
  assert.equal(decisionPushText(facts({ kind: "kasa-gec", status: "rejected" }), NOW)?.body, "Rapor kaydedilmedi");
  // Kasadan çıkan ve fotoğraf kaldırma: başlık isteğin tutarsız başlığından (zildeki gibi)
  assert.equal(decisionPushText(facts({ kind: "kasa-cikan", title: `21${NBSP}Ekim kasadan çıkan ekleme`, day: "2026-10-21" }), NOW)?.title, `21${NBSP}Ekim kasadan çıkan ekleme isteğiniz onaylandı`);
  // Zayi: kalem ve gün; pencere içindeyse o güne
  const item = { name: "Latte M", qty: 2, unit: "adet" };
  assert.deepEqual(decisionPushText(facts({ kind: "zayi-gec", item, day: "2026-10-15" }), NOW), {
    title: "Geç kayıt onaylandı: 2× Latte M (15 Eki)",
    body: "Kayıt listeye eklendi",
    url: "/panel/zayi?gun=2026-10-15",
    tag: "istek-42-sonuc",
  });
  assert.equal(decisionPushText(facts({ kind: "zayi-sil", status: "rejected", item, day: "2026-10-15" }), NOW)?.body, "Yönetici not yazmadı");
  assert.equal(decisionPushText(facts({ kind: "zayi-sil", status: "rejected", noted: true, item, day: "2026-10-15" }), NOW)?.body, DECISION_PUSH_TEXT.reason);
  assert.equal(decisionPushText(facts({ kind: "zayi-gec", item, day: "2026-10-05" }), NOW)?.url, "/panel/zayi", "pencere dışı gün");
  // Karaoke sayacı
  assert.deepEqual(decisionPushText(facts({ kind: "karaoke-sil", when: "24 Eki 21:00–23:00" }), NOW), {
    title: "Silme onaylandı: karaoke sayacı 24 Eki 21:00–23:00",
    body: "Sayaç listeden çıktı",
    url: "/panel/karaoke",
    tag: "istek-42-sonuc",
  });
});

test("isteğin sonucu: kapalı gün reddedildi; gün personele kapandıysa gövde raporun yolu (zildeki gibi), not yine yok", () => {
  // 22'si geç rapor penceresinde, rapor yok: Z fotoğrafıyla geç rapor
  assert.deepEqual(decisionPushText(facts({ kind: "kapali-gun", status: "rejected", noted: true, day: "2026-10-22", reported: false }), NOW), {
    title: "22 Eki Per: kapalı gün reddedildi",
    body: CLOSED_FOLLOW_UP_TEXT.late,
    url: "/panel/kasa?gun=2026-10-22",
    tag: "istek-42-sonuc",
  });
  // Pencere dışı: raporu yönetici girer
  assert.equal(decisionPushText(facts({ kind: "kapali-gun", status: "rejected", day: "2026-10-10" }), NOW)?.body, CLOSED_FOLLOW_UP_TEXT.admin);
  // Dün (personelde): notlu ret "Nedeni panelde", notsuz zilin cümlesi; o güne
  assert.deepEqual(decisionPushText(facts({ kind: "kapali-gun", status: "rejected", noted: true, day: "2026-10-24" }), NOW)?.body, DECISION_PUSH_TEXT.reason);
  assert.deepEqual(decisionPushText(facts({ kind: "kapali-gun", status: "rejected", day: "2026-10-24" }), NOW)?.body, "Raporu girin");
  assert.equal(decisionPushText(facts({ kind: "kapali-gun", status: "rejected", day: "2026-10-24" }), NOW)?.url, "/panel/kasa?gun=2026-10-24");
  // Raporu girilmiş gün: girilecek rapor yok, İsteklerim'e
  assert.equal(decisionPushText(facts({ kind: "kapali-gun", status: "rejected", day: "2026-10-22", reported: true }), NOW)?.url, "/panel/kasa#isteklerim");
  assert.equal(decisionPushText(facts({ kind: "kapali-gun", day: "2026-10-24" }), NOW)?.body, "Eksik rapor ve liste uyarıları kalktı");
});

test("isteğin sonucu: yalnız onay ve ret; kapanan, süresi dolan, kaldırılan, geri çekilen ve kaldırılan tür bildirmez", () => {
  assert.deepEqual([...DECISION_PUSH_STATUSES], ["approved", "rejected"]);
  for (const status of STAFF_REQUEST_STATUSES.filter((x) => x !== "approved" && x !== "rejected")) {
    assert.equal(decisionPushText(facts({ status }), NOW), null, status);
    assert.equal(decisionPushText(facts({ kind: "kapali-gun", status }), NOW), null, `kapalı gün ${status}`);
  }
  assert.equal(decisionPushText(facts({ kind: "mal-taslak" }), NOW), null, "kaldırılan tür");
  // Zilin satırı da kurulamıyorsa (gün, kalem ya da sayacın zamanı okunamadı) bildirim yok
  assert.equal(decisionPushText(facts({ day: null }), NOW), null);
  assert.equal(decisionPushText(facts({ kind: "zayi-gec", item: null, day: "2026-10-15" }), NOW), null);
  assert.equal(decisionPushText(facts({ kind: "karaoke-sil", when: null }), NOW), null);
});

test("isteğin sonucu: her canlı türde ve sonuçta başlık ve adres zilin satırıyla aynı; metinde not, tutar ve neden yok", () => {
  const retired: readonly StaffRequestKind[] = RETIRED_REQUEST_KINDS;
  const item = { name: "Süt", qty: 1.5, unit: "lt" };
  const when = "24 Eki 21:00–23:00";
  let n = 0;
  for (const kind of STAFF_REQUEST_KINDS.filter((k) => !retired.includes(k))) {
    for (const status of ["approved", "rejected"] as const) {
      for (const noted of [false, true]) {
        for (const day of ["2026-10-24", "2026-10-18", "2026-10-02"]) {
          const p = decisionPushText(facts({ kind, status, noted, day, item, when, title: "x" }), NOW);
          assert.ok(p, `${kind} ${status}`);
          n++;
          const text = `${p.title} ${p.body}`;
          assert.ok(!/₺|\bTL\b|\d[.,]\d{2}\b/.test(text), `${kind} ${status}: tutar yok: ${text}`);
          assert.ok(!text.includes("Mehmet") && !text.includes("Yönetici:") && !text.includes("Not:"), `${kind} ${status}: not yok: ${text}`);
          assert.equal(p.tag, "istek-42-sonuc");
          if (kind === "zayi-gec" || kind === "zayi-sil") {
            const bell = staffWasteResult({ kind, status, item: wasteItemText(item), day, note: NOTE });
            assert.equal(p.title, bell.title);
            assert.equal(p.url, staffWasteHref(day, NOW));
          } else if (kind === "karaoke-sil") {
            assert.equal(p.title, staffKaraokeResult({ status, when, note: NOTE }).title);
            assert.equal(p.url, STAFF_KARAOKE_HREF);
          } else {
            assert.equal(p.title, staffResultBell({ kind: kind as CashRequestKind, status, day, note: NOTE, title: "x" }).title);
            if (kind !== "kapali-gun" || status === "approved") assert.equal(p.url, staffResultHref(day, NOW, "staff"));
          }
        }
      }
    }
  }
  assert.equal(n, 9 * 2 * 2 * 3);
});

test("zilin satırları bayt bayt aynı: adresler ve yükten okunan alanlar ortak işlevde, eski ifadeyle aynı sonuç", () => {
  // Kasa: önceden zilde satır içi `follow === "late" || staffCanReport(...) ? ... : ...` (tests/kapali-gun.test.ts da tutar)
  const bell = read("src/server/bell/kasa.ts");
  assert.match(bell, /href: staffResultHref\(r\.day!, now, follow\),/);
  // Zayi: önceden `const oldest = addDays(businessDate(now), -LATE_WINDOW_DAYS)` ve satır içi ifade
  const old = (day: string | null, now: Date) => {
    const oldest = addDays(businessDate(now), -LATE_WINDOW_DAYS);
    return day && day >= oldest ? `/panel/zayi?gun=${day}` : "/panel/zayi";
  };
  for (const at of ["2026-10-25T01:30:00Z", "2026-10-25T02:30:00Z", "2026-10-25T20:59:00Z", "2026-12-31T22:00:00Z", "2027-01-01T03:00:00Z"]) {
    const now = new Date(at);
    for (let i = -2; i < 20; i++) {
      const day = addDays(businessDate(now), -i);
      assert.equal(staffWasteHref(day, now), old(day, now), `${at} ${day}`);
    }
    assert.equal(staffWasteHref(null, now), old(null, now));
  }
  const ops = read("src/server/bell/ops.ts");
  assert.match(ops, /const zayiHref = \(day: string \| null\) => staffWasteHref\(day, now\);/);
  assert.match(ops, /href: STAFF_KARAOKE_HREF,/);
  assert.equal(STAFF_KARAOKE_HREF, "/panel/karaoke");
  // Karaoke sayacının zamanı: önceden okuyucuda `KaraokeDeletePayload.safeParse` ve sessionWhen
  const payload = { sessionId: 3, startsAt: "2026-10-24T18:00:00.000Z", endsAt: "2026-10-24T20:00:00.000Z", extraMinutes: 30, guests: null, endedAt: null, endedBy: null, createdBy: null };
  assert.equal(karaokeRequestWhen(payload), sessionWhen(KaraokeDeletePayload.parse(payload)));
  assert.equal(karaokeRequestWhen({ sessionId: 3 }), null);
  assert.match(read("src/server/data/karaoke-requests.ts"), /when: karaokeRequestWhen\(r\.body(?:, dil)?\)/);
  // Zayi kalemi: beyaz liste aynı (tests/zayi-istek.test.ts da tutar); okuyucu ve bildirim aynı işlevden
  const loader = read("src/server/data/waste-requests.ts");
  assert.match(loader, /item: wasteRequestItem\(r\.kind, r\.body\),/);
  assert.match(read("src/server/staff-requests/push.ts"), /wasteRequestItem\(kind, row\.payload\)/);
});

test("isteğin sonucu: gönderim yanıttan sonra, istek yeniden okunur, yalnız isteyene; not yalnız 'var mı' diye okunur", () => {
  const push = read("src/server/staff-requests/push.ts");
  const fn = push.slice(push.indexOf("export function pushDecision"));
  assert.match(fn, /if \(!isDecisionPushStatus\(row\.status\)\) return;/, "kapanan ve süresi dolan istek denenmez bile");
  assert.match(fn, /after\(\(\) =>\s+sendDecisionPush\(getDb\(\), id\)/);
  assert.match(fn, /inArray\(r\.status, \[\.\.\.DECISION_PUSH_STATUSES\]\), notInArray\(r\.kind, \[\.\.\.RETIRED_REQUEST_KINDS\]\)/, "gönderim anında hâlâ onaylı ya da reddedilmiş");
  assert.match(fn, /if \(!row\?\.requestedBy \|\| row\.requestedBy === row\.reviewedBy\) return null;/, "kararı veren kendisiyse gitmez");
  assert.match(fn, /if \(b\?\.deletedAt\) return null;/, "şubesi Silinenler'de");
  // Kendi konusu ("decision"): sonuç müdür ve personelde anahtara bakmaz, türü (açık sekmenin davranışı) onayınki
  assert.match(fn, /sendPush\("decision", \(dil\) => \(\{ kind: "approvals", \.\.\.\(metin\((?:dil)?\) \?\? text\) \}\), \{ userIds: \[row\.requestedBy\], ttl: 24 \* 3600, urgency: "normal" \}\)/);
  assert.equal(fn.match(/reviewNote/g)?.length, 3, "not seçilir (reviewNote: r.reviewNote) ve yalnız `noted` olur");
  assert.match(fn, /noted: Boolean\(row\.reviewNote\?\.trim\(\)\),/);
  assert.doesNotMatch(fn, /r\.message|row\.message/, "personelin nedeni okunmaz");
  // Metnin işlevi notu hiç almaz
  assert.doesNotMatch(read("src/lib/istek-sonucu.ts").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /note: (?!null)/);
});

test("isteğin sonucu: onay ya da ret veren her yolun eylemi pushDecision'ı çekirdeğin hemen ardından çağırır (liste kilitli)", () => {
  // Kararı yazan çekirdekler (decide): yeni biri eklenirse eylemi pushDecision'ı çağırmalı
  const deciders = walk("src/server")
    .filter((f) => f !== "src/server/staff-requests/core.ts" && /\bdecide\(tx, /.test(read(f)))
    .sort();
  assert.deepEqual(deciders, [
    "src/server/cash-outs/requests.ts",
    "src/server/cash/late.ts",
    "src/server/cash/requests.ts",
    "src/server/closed-day-requests.ts",
    "src/server/karaoke/timer.ts",
    "src/server/waste/core.ts",
  ]);
  // İsteği decide dışında onaylı ya da reddedilmiş yazan tek yol: yöneticinin günü doğrudan kapalı işaretlemesi
  const direct = walk("src/server")
    .filter((f) => /\.update\(s\.staffRequests\)\s*\.set\(\{ status: "(approved|rejected)"/.test(read(f)))
    .sort();
  assert.deepEqual(direct, ["src/server/closed-day-requests.ts"]);
  // Çekirdeklerin karar işlevlerini yalnız eylemler çağırır (asistan, Claude bağlantısı ve sesli asistan karar vermez)
  const cores: Record<string, string> = {
    reviewCashRequestCore: "src/server/actions/cash-requests.ts",
    reviewClosedDayCore: "src/server/actions/closed-days.ts",
    markClosedDayCore: "src/server/actions/closed-days.ts",
    reviewWasteRequestCore: "src/server/actions/waste-requests.ts",
    reviewCashOutRequestCore: "src/server/actions/cash-out-requests.ts",
    reviewPhotoRemovalCore: "src/server/actions/cash-out-requests.ts",
    reviewKaraokeDeleteCore: "src/server/actions/karaoke.ts",
    reviewLate: "src/server/cash/requests.ts",
  };
  const all = walk("src");
  for (const [fn, file] of Object.entries(cores)) {
    const callers = all.filter((f) => new RegExp(`\\b${fn}\\(`).test(read(f).replace(new RegExp(`export async function ${fn}\\(`, "g"), ""))).sort();
    assert.deepEqual(callers, [file], `${fn}: yalnız ${file}`);
  }
  const actions = ["reviewCashRequest", "reviewClosedDay", "markClosedDay", "reviewWasteRequest", "reviewCashOutRequest", "reviewPhotoRemoval", "reviewKaraokeDeleteRequest"];
  for (const f of walk("src/server")) {
    const src = read(f);
    for (const a of actions) assert.ok(!new RegExp(`(?<!function )\\b${a}\\(`).test(src), `${f}: ${a} sunucuda çağrılmaz (asistan ya da MCP kararı yok)`);
  }
  const calls: Record<string, number> = {
    "src/server/actions/cash-requests.ts": 1,
    "src/server/actions/closed-days.ts": 2,
    "src/server/actions/waste-requests.ts": 1,
    "src/server/actions/cash-out-requests.ts": 2,
    "src/server/actions/karaoke.ts": 1,
  };
  for (const [file, n] of Object.entries(calls)) assert.equal((read(file).match(/pushDecision\(/g) ?? []).length, n, file);
  assert.match(read("src/server/actions/cash-requests.ts"), /const out = await reviewCashRequestCore\([\s\S]*?\n {4}\}\);\n\s+pushDecision\(out\.request\);/);
  const closed = read("src/server/actions/closed-days.ts");
  assert.match(closed, /const out = await reviewClosedDayCore\([\s\S]*?\n {4}\}\);\n\s+pushDecision\(out\.request\);/);
  assert.match(closed, /markClosedDayCore\([^\n]*\)\);\n\s+\/\/[^\n]*\n\s+for \(const id of out\.approved\) pushDecision\(\{ id, status: "approved" \}\);/);
  assert.match(read("src/server/actions/waste-requests.ts"), /const out = await reviewWasteRequestCore\(getDb\(\), asActor\(me, opsLevel\(me\.role\)\), data\);\n\s+pushDecision\(out\.request\);/);
  const outs = read("src/server/actions/cash-out-requests.ts");
  assert.match(outs, /const out = await reviewCashOutRequestCore\([^\n]*\);\n\s+pushDecision\(out\.request\);/);
  assert.match(outs, /const out = await reviewPhotoRemovalCore\([^\n]*\);\n\s+pushDecision\(out\.request\);/);
  assert.match(read("src/server/actions/karaoke.ts"), /const out = await reviewKaraokeDeleteCore\(getDb\(\), me, data\);\n\s+pushDecision\(out\.request\);/);
});
