// Zil bakanın dilinde, gerçek Postgres'te (docs/BILDIRIMLER.md › Alıcının dili): dil seçmeyen Türkçe, İngilizce seçen
// İngilizce okur; aynı durum iki dilde aynı satırlar, aynı kimlikler (dil değişince okunan satır okunmuş kalır). Kişinin
// yazdığı adlar, notlar ve işlem geçmişinin ayrıntısı olduğu gibi; tutar satırın şubesinin para biriminde.
//
// DIL_ILETI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-ileti-zil-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, mock, test } from "node:test";

import { and, eq } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import { revisionDataOf } from "../src/lib/cash-report";
import { cashDaySubject } from "../src/lib/cash-requests";
import { kapaliOlayMetin } from "../src/lib/istek-notu-metin";
import { specialSummary } from "../src/lib/ozel-gun";
import { longDateTR } from "../src/lib/reminders";
import type { PanelNotification } from "../src/server/actions/notifications";
import * as s from "../src/server/db/schema";

import { turkceSozler } from "./helpers/ileti-ingilizce";
import { AKSAM, BUGUN, girisYap, KENYA, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.DIL_ILETI_TEST_DATABASE_URL;

/** Kişinin yazdığı adlar ve sistemin sakladığı kayıt metinleri: İngilizce satırda da olduğu gibi durur */
const YAZILAN = [
  "Ali Yönetici", "Nairobi Kasa", "Nairobi kasa notu", "Nairobi Espresso", "Nairobi Market", "Nairobi süt", "Nairobi döküldü", "Nairobi Kasiyer", "Tuzla buz ve süt", "Kapı kolu gevşek", "Işıklar açık", "Sabah listesi",
  "Ayşe Marina", "Marina döküldü", "Marina süt", "Marina Süt AŞ", "Marina kira", "Marina Elektrik", "Marina Kahve", "Ortak Muhasebe ücreti", "Marina kasa notu", "TZMARK kasa notu", "Marina sayım",
  "Çilekli Latte", "Portakallı Kek", "Tedarikçiyi ara", "Kira", "Ayşe Personel", "tekrar say", "Gün kapanışı için düzeltildi", "Fener – Cimbom",
];
/** Tohumun ürün, hammadde, kontrol listesi ve tedarikçi adları da (before doldurur) */
const kayitAdlari: string[] = [];
const duz = (x: string) => x.replaceAll("\u00a0", " ");

describe("zil bakanın dilinde", { skip: !SERVER_URL && "DIL_ILETI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  const kisi: Record<"ingilizce" | "nairobiMuduru" | "tuzlaPersoneli" | "ingilizcePersonel", number> = { ingilizce: 0, nairobiMuduru: 0, tuzlaPersoneli: 0, ingilizcePersonel: 0 };
  const zil = async (kim: number, secim: string): Promise<PanelNotification[]> => {
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    await girisYap(o, kim, secim);
    return loadPanelNotifications();
  };
  const satir = (rows: readonly PanelNotification[], id: RegExp): PanelNotification => {
    const r = rows.find((x) => id.test(x.id));
    assert.ok(r, `${id} yok: ${rows.map((x) => x.id).join(", ")}`);
    return { ...r, title: duz(r.title), body: duz(r.body) };
  };
  /** Satırda kişinin yazdığından başka Türkçe söz yok */
  const ingilizce = (rows: readonly PanelNotification[], ne: string) => {
    const kalan = rows.flatMap((r) => {
      const sozler = turkceSozler(`${r.title}\n${r.body}\n${r.timeLabel}`, [...YAZILAN, ...kayitAdlari]);
      return sozler.length ? [`${ne} › ${r.id}: ${sozler.join(", ")} <- ${r.title} | ${r.body} | ${r.timeLabel}`] : [];
    });
    assert.deepEqual(kalan, []);
  };

  before(async () => {
    o = await kur(SERVER_URL!, `laffogato_dil_zil_${process.pid}`, "verili");
    const { db, seed } = o;
    const ekle = async (v: Partial<typeof s.users.$inferInsert> & { email: string; role: "admin" | "manager" | "staff" }) =>
      (await db.insert(s.users).values({ name: "Ayşe Personel", passwordHash: "x", ...v }).returning({ id: s.users.id }))[0].id;
    kisi.ingilizce = await ekle({ email: "ingilizce@ornek.com", role: "admin", locale: "en" });
    kisi.nairobiMuduru = await ekle({ email: "mudur@ornek.com", role: "manager", branchId: KENYA.id });
    kisi.tuzlaPersoneli = await ekle({ email: "personel@ornek.com", role: "staff", branchId: "tuzla" });
    kisi.ingilizcePersonel = await ekle({ email: "personel-en@ornek.com", role: "staff", branchId: "tuzla", locale: "en" });
    const at = new Date(SIMDI.getTime() - 3 * 3_600_000);
    // Onay bekleyenler: Nairobi'nin raporuna düzeltme, silme, geç rapor, kasadan çıkan, kapalı gün, geç zayi, karaoke
    const [rep] = await db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, KENYA.id), eq(s.cashReports.date, seed.d1)));
    const base = revisionDataOf(rep);
    const proposed = { ...base, countedCash: (base.countedCash ?? 0) + 1_000, countedBy: o.users.admin, countedByName: "Nairobi Kasa" };
    const ortak = { day: seed.d1, requestedByName: "Ayşe Personel", bumpedAt: at, createdAt: at, updatedAt: at };
    const konu = cashDaySubject(seed.d1, KENYA.id);
    await db.insert(s.staffRequests).values([
      { ...ortak, kind: "kasa-duzeltme", subject: konu, title: "24 Kasım kasa düzeltmesi", payload: { date: seed.d1, reportId: rep.id, baseRevision: rep.revision, base, baseCountedBy: null, proposed, gate: "kilitli" } },
      { ...ortak, kind: "zayi-gec", subject: "zayi-yeni:1", title: "Geç zayi: 2× Latte M · 24 Kas", payload: { branchId: "tuzla", kind: "zayi", name: "Latte M", qty: 2, unit: "adet", date: seed.d1 } },
      { ...ortak, kind: "karaoke-sil", subject: "karaoke:1", title: "Karaoke sayacı silme", payload: { sessionId: 1 } },
      { ...ortak, kind: "kapali-gun", subject: `gun:${seed.d2}:tuzla`, day: seed.d2, title: "23 Kasım kapalıydık", payload: { day: seed.d2, branchId: "tuzla" } },
    ]);
    // Personelin sonuçlanan istekleri (iki personelde aynı)
    for (const requestedBy of [kisi.tuzlaPersoneli, kisi.ingilizcePersonel]) {
      await db.insert(s.staffRequests).values([
        { ...ortak, kind: "kasa-duzeltme", subject: cashDaySubject(seed.d1, "tuzla"), title: "24 Kasım kasa düzeltmesi", payload: {}, requestedBy, status: "rejected", reviewNote: "tekrar say", reviewedByName: "Ali Yönetici" },
        { ...ortak, kind: "zayi-gec", subject: `zayi-yeni:${requestedBy}`, title: "Geç zayi: 2× Latte M · 24 Kas", payload: { branchId: "tuzla", kind: "zayi", name: "Latte M", qty: 2, unit: "adet", date: seed.d1, product: { name: "Latte M" } }, requestedBy, status: "approved", reviewedByName: "Ali Yönetici" },
        { ...ortak, kind: "kapali-gun", subject: `gun:${seed.d2}:tuzla`, day: seed.d2, title: "23 Kasım kapalıydık", payload: { day: seed.d2, branchId: "tuzla" }, requestedBy, status: "rejected", reviewedByName: "Ali Yönetici" },
      ]);
      await db.insert(s.userReminders).values([
        { userId: requestedBy, title: "Tedarikçiyi ara", dueDate: seed.d2, anchorDate: seed.d2 },
        { userId: requestedBy, title: "Tedarikçiyi ara", dueDate: BUGUN, anchorDate: BUGUN, dueTime: "09:00" },
      ]);
    }
    for (const userId of [o.users.admin, kisi.ingilizce]) {
      await db.insert(s.userReminders).values(Array.from({ length: 9 }, (_, i) => ({ userId, title: "Tedarikçiyi ara", dueDate: i ? BUGUN : seed.d2, anchorDate: BUGUN })));
      await db.insert(s.activityLog).values({ userId, userName: "Ali Yönetici", action: "Yeni cihazdan giriş", detail: "iPhone · Safari · 10.0.x.x", at });
    }
    await db.insert(s.parasutSyncRuns).values({ trigger: "cron", status: "error", startedAt: at, finishedAt: at, message: "Paraşüt 20 saniye içinde yanıt vermedi (faturalar)" });
    // Fişsiz çıkış satırının göndereni sistemin kendisi: adı okuyanın dilinde
    await db.update(s.cashReports).set({ submittedByName: "AsilPOS (otomatik)" }).where(and(eq(s.cashReports.date, seed.d1), eq(s.cashReports.branchId, "tuzla")));
    // Reçete önerileri, kapalı gün olayları, ödemeler, kontrol listesi
    const [urun] = await db.select({ id: s.products.id }).from(s.products).limit(1);
    const recete = { items: [], notes: null } as never;
    await db.insert(s.recipeChangeRequests).values([
      { productId: urun.id, requestedByName: "Ayşe Personel", before: recete, after: recete },
      { kind: "new", proposed: { name: "Çilekli Latte", size: "M", price: 165 } as never, requestedByName: "Ayşe Personel", before: recete, after: recete },
      { kind: "new", proposed: { name: "Portakallı Kek", size: "Tek" } as never, requestedByName: "Ayşe Personel", before: recete, after: recete },
    ]);
    await db.insert(s.activityLog).values([
      { userId: kisi.tuzlaPersoneli, userName: "Ayşe Personel", action: "Özel gün", detail: specialSummary({ dateFrom: "2026-11-29", dateTo: "2026-11-29", kind: "derbi", title: "Fener – Cimbom", effect: 0.15 }), branchId: "tuzla", at },
      { userId: o.users.admin, userName: "Ali Yönetici", action: "Kapalı aralığa rapor girildi", detail: kapaliOlayMetin.tr.araligaRapor(longDateTR(seed.d1)), branchId: "marina", at },
      { userId: o.users.admin, userName: "Ali Yönetici", action: "Kapalı gün işareti kaldırıldı (kanıt geldi)", detail: kapaliOlayMetin.tr.kaldirildi(longDateTR(seed.d1), `${kapaliOlayMetin.tr.subede("Marina", "kasa raporu girildi")} · ${kapaliOlayMetin.tr.kapaliKalan("Tuzla")}`), branchId: "marina", at },
    ]);
    await db.insert(s.reminders).values(Array.from({ length: 11 }, (_, i) => ({ title: "Kira", kind: "kira" as const, amount: 1_000 * (i + 1), dueDate: i < 3 ? seed.d2 : i < 5 ? BUGUN : "2026-11-27", anchorDate: BUGUN })));
    await db.insert(s.notificationRecipients).values({ email: "personel@ornek.com" }).onConflictDoNothing();
    const [liste] = await db.insert(s.checklistTemplates).values({ name: "Sabah listesi", branchId: "tuzla", opensAt: "07:00", dueAt: "09:00", activeFrom: new Date("2026-11-01T06:00:00Z") }).returning({ id: s.checklistTemplates.id });
    await db.insert(s.checklistItems).values({ templateId: liste.id, label: "Işıklar açık" });
    for (const tablo of [s.ingredients, s.products, s.checklistTemplates]) kayitAdlari.push(...(await db.select({ ad: tablo.name }).from(tablo)).map((r) => r.ad));
    kayitAdlari.push(...(await db.selectDistinct({ ad: s.reminders.title }).from(s.reminders)).map((r) => r.ad));
    kayitAdlari.push(...(await db.selectDistinct({ ad: s.invoices.supplier }).from(s.invoices)).map((r) => r.ad));
  });
  after(async () => {
    await o?.kapat();
  });

  test("yöneticinin zili: iki dilde aynı satırlar ve kimlikler, İngilizcede yalnız yazılan adlar Türkçe; tutar şubenin para biriminde", async () => {
    for (const an of [SIMDI, AKSAM]) {
      mock.timers.setTime(an.getTime());
      for (const secim of [ALL_BRANCHES, KENYA.id, "tuzla", "marina"]) {
        const tr = await zil(o.users.admin, secim);
        const en = await zil(kisi.ingilizce, secim);
        const kimlik = (rows: PanelNotification[]) => rows.map((r) => [/^(hatirlatici|yeni-cihaz|giris)/.test(r.id) ? r.id.replace(/\d+/g, "#") : r.id, r.kind, r.unread, r.href, r.group]);
        assert.deepEqual(kimlik(en), kimlik(tr), secim);
        ingilizce(en, secim);
      }
    }
    mock.timers.setTime(SIMDI.getTime());
    const [tr, en] = [await zil(o.users.admin, ALL_BRANCHES), await zil(kisi.ingilizce, ALL_BRANCHES)];
    const iki = (id: RegExp) => [satir(tr, id), satir(en, id)].map((r) => [r.title, r.body]);
    assert.deepEqual(iki(/^onay-1-/), [
      ["1 reçete değişikliği onay bekliyor", "Personel önerdi: Latte"],
      ["1 recipe change waiting for approval", "Proposed by staff: Latte"],
    ]);
    assert.deepEqual(iki(/^onay-yeni-\d+$/).map((r) => r[0]), ["Yeni ürün önerisi: Ayşe Marina Latte · Medium (Ayşe Marina)", "New product proposal: Ayşe Marina Latte · Medium (Ayşe Marina)"]);
    assert.ok(satir(tr, /^kasa-fissiz-2026-11-24-r/).body.endsWith(" · AsilPOS (otomatik)"));
    assert.ok(satir(en, /^kasa-fissiz-2026-11-24-r/).body.endsWith(" · AsilPOS (automatic)"));
    assert.deepEqual(iki(/^karaoke-istek-/).map((r) => r[1]), ["Açılışından 10 dakika sonra silinmesi istenen sayaçlar", "Timers staff asked to delete more than 10 minutes after they were opened"]);
    const acilis = async (kim: number) => (await zil(kim, KENYA.id)).filter((r) => r.id.startsWith("kasa-acilis-")).map((r) => [duz(r.title), duz(r.body)])[0];
    assert.deepEqual([await acilis(o.users.admin), await acilis(kisi.ingilizce)], [
      ["Kasa açılışı devirle tutmuyor · Nairobi", "24 Kasım Salı · açılış 7.777 KES, önceki devir 785.554 KES (777.777 KES az) · Nairobi kasa notu"],
      ["Opening cash doesn’t match the carry-over · Nairobi", "Tuesday 24 November · opening 7,777 KES, previous carry-over 785,554 KES (777,777 KES under) · Nairobi kasa notu"],
    ]);
    const oneri = (rows: PanelNotification[]) => rows.filter((r) => /24 Kasım kasa raporu|24 November/.test(duz(r.title))).map((r) => [duz(r.title), duz(r.body)]);
    assert.deepEqual(oneri(tr), [["24 Kasım kasa raporu: düzeltme önerisi", "Ayşe Personel · Sayılan nakit 785.554 KES → 786.554 KES · kasa farkı tutuyor → 1.000 KES fazla"]]);
    assert.deepEqual(oneri(en), [["Cash report for 24 November: proposed correction", "Ayşe Personel · Counted cash 785,554 KES → 786,554 KES · cash difference matches → 1,000 KES over"]]);
    const olay = (rows: PanelNotification[], baslik: RegExp) => rows.filter((r) => r.id.startsWith("kapali-bilgi-") && baslik.test(r.title)).map((r) => duz(r.body));
    assert.deepEqual(olay(tr, /^Kapalı aralığa/), ["Kapalı aralığın içindeki 24 Kasım Salı gününe rapor girildi; aralık sürüyorsa Kasa raporu › İleri tarihli kapalı günler'den düzeltin"]);
    assert.deepEqual(olay(en, /closed period/), ["A report was entered for Tuesday 24 November, inside a closed period; if the period isn’t over, correct it under Cash report › Upcoming closed days"]);
    assert.deepEqual(olay(tr, /işareti kaldırıldı/), ["24 Kasım Salı · Marina: kasa raporu girildi · Tuzla kapalı kalıyor"]);
    assert.deepEqual(olay(en, /mark removed/), ["Tuesday 24 November · Marina: the cash report was entered · still closed: Tuzla"]);
    assert.deepEqual([olay(tr, /özel gün/), olay(en, /special day/)], [["29 Kasım Pazar · Fener – Cimbom (Derbi / maç, +%15)"], ["Sunday 29 November · Fener – Cimbom (Derby / match, +15%)"]]);
    assert.deepEqual(iki(/^fatura-eşitleme-/).map((r) => r[1]), ["Paraşüt 20 saniye içinde yanıt vermedi (faturalar)", "The details are in the panel"]);
    assert.deepEqual(iki(/^yeni-cihaz-/).map((r) => r[0]), ["Yeni cihazdan giriş: iPhone · Safari · 10.0.x.x", "Sign-in from a new device: iPhone · Safari · 10.0.x.x"]);
  });

  test("mağaza müdürü dil seçmemişse şubesinin dilinde, kafe personeli Türkçe, İngilizce seçen personel İngilizce", async () => {
    mock.timers.setTime(AKSAM.getTime());
    const mudur = await zil(kisi.nairobiMuduru, KENYA.id);
    ingilizce(mudur, "müdür");
    assert.deepEqual(mudur.map((r) => [duz(r.title), r.timeLabel]), [["Today’s cash report is waiting", "Today"], ["Cash report for 24 November: proposed correction", "since today"]]);
    mock.timers.setTime(SIMDI.getTime());
    const [tr, en] = [await zil(kisi.tuzlaPersoneli, "tuzla"), await zil(kisi.ingilizcePersonel, "tuzla")];
    ingilizce(en, "personel");
    assert.deepEqual(en.map((r) => [r.kind, r.unread, r.href, r.group]), tr.map((r) => [r.kind, r.unread, r.href, r.group]));
    const baslik = (rows: PanelNotification[], g: string) => rows.filter((r) => r.group === g).map((r) => [duz(r.title), duz(r.body), r.timeLabel]);
    assert.deepEqual(baslik(tr, "hatirlatici"), [["Tedarikçiyi ara", "Zamanı geçti", "23 Kas Pazartesi"], ["Tedarikçiyi ara", "Zamanı geçti", "Bugün 09:00"]]);
    assert.deepEqual(baslik(en, "hatirlatici"), [["Tedarikçiyi ara", "Overdue", "23 Nov Monday"], ["Tedarikçiyi ara", "Overdue", "Today 09:00"]]);
    assert.ok(baslik(tr, "onay").some((r) => r[0] === "24 Kasım kasa düzeltmeniz reddedildi" && r[1] === "Yönetici: tekrar say"), JSON.stringify(tr));
    assert.ok(baslik(en, "onay").some((r) => r[0] === "Request rejected: Cash report correction · 24 November" && r[1] === "Admin: tekrar say"), JSON.stringify(en));
    assert.ok(baslik(en, "kontrol").some((r) => r[0] === "Sabah listesi is late" && r[1] === "Due by 09:00 · 0 / 1 item"), JSON.stringify(en));
  });
});
