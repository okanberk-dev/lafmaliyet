// Onaylar ve Teslim defteri şubenin para biriminde (docs/PARA-BICIMI.md › Dönüşen ekranlar; docs/ONAYLAR.md), gerçek
// Postgres'te. Türkiye altınının veritabanı ve Kenya eki (tests/helpers/para-altin-db.ts: Nairobi, KES, perakende):
// - Nairobi personelinin isteği gönderilir, küsuratlı şilin reddedilir;
// - Onaylar kartı isteğin şubesinin para biriminde, "Tümü"de lira ve şilin kartları yan yana, hiçbir yerde toplanmaz;
// - Nairobi seçiliyken menünün Türk lirası bölümleri ve kafelerin isteği yok; Nairobi'nin müdürü kafeyi hiç görmez;
// - reçete önerisi Nairobi seçiliyken zilde, Bugün'de ve sayıda yok;
// - onayın işlem geçmişi KES;
// - Teslim defteri: satır şubesinin para biriminde, toplam para birimi başına, tek para biriminde bugünkü tek kart;
// - Nairobi'nin sabah e-postasında yalnız kendi isteği; o istek kafelerin haberi sayılmaz.
//
// ONAYLAR_PARA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/onaylar-para-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { desc, eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { cashDaySubject } from "../src/lib/cash-requests";
import { cozHata } from "../src/lib/dil/hata";
import { KESIRSIZ_TUTAR } from "../src/lib/para";
import * as s from "../src/server/db/schema";

import { BUGUN, girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const URL_ = process.env.ONAYLAR_PARA_TEST_DATABASE_URL;
const TL = /₺|\bTL\b/;
const KAFE = /Tuzla|Marina|Kafe Latte|Kadıköy fırın/;
/** Kenya mağazasının dil seçmemiş müdürü ve personeli iletiyi İngilizce okur (docs/DIL.md) */
const KESIRSIZ_EN = cozHata(KESIRSIZ_TUTAR, "en");
const duz = (html: string) => metin(html).replace(/\s+/g, " ");

describe("Onaylar ve Teslim defteri şubenin para biriminde", { skip: !URL_ && "ONAYLAR_PARA_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  const kisi: Record<"personel" | "mudur" | "tuzlali", number> = { personel: 0, mudur: 0, tuzlali: 0 };
  let istek = 0;
  const sayfalar: Record<string, (p: unknown) => ReactElement<{ children: ReactNode }>> = {};

  before(async () => {
    o = await kur(URL_!, `laffogato_onaylar_para_${process.pid}`, "verili");
    // Tohumun kendi istekleri çıkarılır: sayılar yalnız bu testin açtıkları
    await o.db.delete(s.staffRequests);
    await o.db.delete(s.recipeChangeRequests);
    const ekle = async (name: string, role: "staff" | "manager", branchId: string) =>
      (await o.db.insert(s.users).values({ name, email: `${name.toLowerCase().replace(/\W/g, "-")}@ornek.com`, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    kisi.personel = await ekle("Nairobi Personel", "staff", KENYA.id);
    kisi.mudur = await ekle("Nairobi Mudur", "manager", KENYA.id);
    kisi.tuzlali = await ekle("Tuzlali Personel", "staff", "tuzla");
    istemciKancalari("/panel/onaylar");
    sayfalar.onaylar = (await import("../src/app/panel/onaylar/page")).default as never;
    sayfalar.teslim = (await import("../src/app/panel/kasa/teslim/page")).default as never;
  });
  after(async () => {
    await o?.kapat();
  });

  const onaylar = async () => ciz(sayfalar.onaylar({}));
  const teslim = async () => ciz((sayfalar.teslim({ searchParams: Promise.resolve({ ay: o.seed.d1.slice(0, 7) }) })).props.children);
  const satir = (amount: number, store: string) => ({ kind: "harcama" as const, amount, store, description: "Poşet", receiptDate: null, receiptNo: "", vat: null, docType: "yok" as const, categoryId: null, photoId: null });
  const cikanIste = async (id: number, branchId: string, amount: number, store: string, key: string) => {
    await girisYap(o, id, branchId);
    const { requestCashOutChange } = await import("../src/server/actions/cash-out-requests");
    return requestCashOutChange({ op: "ekle", date: o.seed.d2, cashOutId: null, line: satir(amount, store), message: "Fişi sonra buldum", branchId, clientKey: key });
  };

  test("istek gönderilir; küsuratlı şilin reddedilir", async () => {
    const kusurat = await cikanIste(kisi.personel, KENYA.id, 1_250.5, "Nairobi Duka", "onaylar-para-0");
    assert.equal(kusurat.ok ? null : kusurat.error, KESIRSIZ_EN);
    assert.equal((await o.db.select().from(s.staffRequests)).length, 0, "ret istek açmaz");
    const kes = await cikanIste(kisi.personel, KENYA.id, 1_250, "Nairobi Duka", "onaylar-para-1");
    assert.ok(kes.ok, `gönderilmedi: ${JSON.stringify(kes)}`);
    istek = kes.data.id;
    const tr = await cikanIste(kisi.tuzlali, "tuzla", 900.5, "Kadıköy fırın", "onaylar-para-2");
    assert.ok(tr.ok, `Tuzla'nın kuruşlu isteği: ${JSON.stringify(tr)}`);
    const [iz] = await o.db.select().from(s.activityLog).where(eq(s.activityLog.branchId, KENYA.id)).orderBy(desc(s.activityLog.id)).limit(1);
    assert.match(iz.detail ?? "", /1\.250\sKES/);
    // Şubesi bilinmeyen istek (raporu gitmiş fotoğraf) ve Tuzla'nın reçete önerisi: kafelerin
    await o.db.insert(s.staffRequests).values({ kind: "foto-kaldir", subject: "foto:999999", day: o.seed.d1, title: "Kafe Latte fotoğrafı", payload: { reportId: 999_999, photoId: 1, photoKind: "z", day: o.seed.d1 } as never, requestedBy: kisi.tuzlali, requestedByName: "Kafe Latte Personeli", message: "" });
    const [kategori] = await o.db.select({ id: s.categories.id }).from(s.categories).orderBy(s.categories.id).limit(1);
    const bos = { note: null, items: [] };
    await o.db.insert(s.recipeChangeRequests).values({ kind: "new", proposed: { name: "Kafe Latte", size: "M", categoryId: kategori.id }, requestedBy: kisi.tuzlali, requestedByName: "Tuzlali", before: bos, after: bos } as never);
  });

  test("Onaylar Nairobi seçiliyken açık: kart KES; menünün bölümleri ve kafelerin isteği yok", async () => {
    const { ekranKapaliHatasi } = await import("../src/server/ekran-tipi");
    await girisYap(o, o.users.admin, KENYA.id);
    for (const yol of ["/panel/onaylar", "/panel/kasa/teslim"]) assert.equal(await ekranKapaliHatasi(yol), null, yol);
    const yazi = duz(await onaylar());
    assert.match(yazi, /Nairobi Duka/);
    assert.match(yazi, /1\.250 KES/);
    assert.doesNotMatch(yazi, TL);
    assert.doesNotMatch(yazi, /Kadıköy fırın|900/);
    for (const bolum of [/Reçete defteri/, /Karaoke/, /Fiyat önerileri/]) assert.doesNotMatch(yazi, bolum);
  });

  test("Tümü: kartlar kendi şubesinin para biriminde yan yana, lira ile şilin toplanmaz; reçete bölümü yerinde", async () => {
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const yazi = duz(await onaylar());
    assert.match(yazi, /1\.250 KES/);
    assert.match(yazi, /900,50 ₺/);
    assert.doesNotMatch(yazi, /1\.250 ₺|2\.150|900,50 KES/);
    assert.match(yazi, /Kafe Latte/, "reçete önerisi");
    const { loadCashRequestQueue } = await import("../src/server/data/cash-requests");
    const kart = await loadCashRequestQueue(new Date(), ALL_BRANCHES);
    assert.deepEqual(kart.filter((c) => c.kind === "kasa-cikan").map((c) => [c.branchId, c.birim]).sort(), [[KENYA.id, "KES"], ["tuzla", "TRY"]]);
  });

  test("Tuzla seçiliyken yalnız Tuzla'nın kartı, şilin yok", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const yazi = duz(await onaylar());
    assert.match(yazi, /900,50 ₺/);
    assert.doesNotMatch(yazi, /KES|Nairobi Duka/);
  });

  test("Nairobi'nin müdürü: kendi isteği, kafelerden hiçbir iz; başka şubenin isteğine karar veremez", async () => {
    await girisYap(o, kisi.mudur, KENYA.id);
    const html = await onaylar();
    assert.match(duz(html), /Approvals.*1,250 KES/, "mağazasının dilinde");
    assert.doesNotMatch(html, KAFE);
    assert.doesNotMatch(duz(html), TL);
    const [tr] = (await o.db.select().from(s.staffRequests).where(eq(s.staffRequests.requestedBy, kisi.tuzlali))).filter((r) => r.kind === "kasa-cikan");
    const { reviewCashOutRequest } = await import("../src/server/actions/cash-out-requests");
    const r = await reviewCashOutRequest({ id: tr.id, seenVersion: tr.version, decision: "approve", note: "" });
    assert.equal(r.ok, false, "kafenin isteği");
    assert.doesNotMatch(JSON.stringify(r), KAFE);
  });

  test("zil, Bugün ve sayı: Nairobi seçiliyken reçete önerisi yok, kasa isteği var; Tümü'de ikisi de", async () => {
    const { countPendingRequests, loadReviewQueue } = await import("../src/server/data/recipe-requests");
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    await girisYap(o, o.users.admin, KENYA.id);
    assert.equal(await countPendingRequests(KENYA.id), 0);
    assert.deepEqual(await loadReviewQueue(30, KENYA.id), { pending: [], recent: [] });
    const zil = JSON.stringify(await loadPanelNotifications());
    assert.match(zil, /onay bekliyor/);
    assert.doesNotMatch(zil, /Yeni ürün önerisi|oneri-/);
    assert.doesNotMatch(zil, TL);
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    assert.equal(await countPendingRequests(ALL_BRANCHES), 1);
    assert.match(JSON.stringify(await loadPanelNotifications()), /Yeni ürün önerisi: Kafe Latte/);
  });

  test("sabah e-postası: Nairobi'nin kutusunda yalnız kendi isteği; o istek kafelerin haberi sayılmaz", async () => {
    const { loadForeignDigestExtras, loadDigestExtras, extrasNewsWithout } = await import("../src/server/notify/digest-extras");
    const nairobi = await loadForeignDigestExtras(BUGUN, KENYA);
    const kutu = nairobi.extras.approvals;
    assert.ok(kutu, "Onay bekleyenler kutusu");
    assert.equal(kutu.subjectPart, "1 istek onay bekliyor");
    assert.match(JSON.stringify(kutu), /Nairobi Personel/);
    assert.doesNotMatch(JSON.stringify(kutu), /Tuzlali|Kafe Latte/);
    assert.doesNotMatch(JSON.stringify(kutu), TL);
    // Firmanın kutusu bütün istekler; Nairobi'ninki çıkınca kafelerinki kalır
    const firma = await loadDigestExtras(BUGUN, { preview: true });
    assert.equal(firma.extras.approvals?.subjectPart, "3 istek onay bekliyor");
    const kalan = firma.regroup?.approvals?.without?.(new Set([KENYA.id]));
    assert.equal(kalan?.subjectPart, "2 istek onay bekliyor");
    assert.equal(extrasNewsWithout({ ...firma, extras: { approvals: firma.extras.approvals } }, new Set([KENYA.id])), true);
  });

  test("onay: satır yazılır, işlem geçmişi KES", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const { reviewCashOutRequest } = await import("../src/server/actions/cash-out-requests");
    const [row] = await o.db.select().from(s.staffRequests).where(eq(s.staffRequests.id, istek));
    const r = await reviewCashOutRequest({ id: istek, seenVersion: row.version, decision: "approve", note: "", toExpenses: false });
    assert.ok(r.ok, `onaylanmadı: ${JSON.stringify(r)}`);
    const [cikan] = await o.db.select().from(s.cashOuts).where(eq(s.cashOuts.store, "Nairobi Duka"));
    assert.deepEqual([cikan.branchId, cikan.amount, cikan.date], [KENYA.id, 1_250, o.seed.d2]);
    const [iz] = await o.db.select().from(s.activityLog).where(eq(s.activityLog.action, "Kasadan çıkan")).orderBy(desc(s.activityLog.id)).limit(1);
    assert.match(iz.detail ?? "", /1\.250\sKES/);
    assert.doesNotMatch(iz.detail ?? "", TL);
  });

  test("mağazada bekleyen istek kalmayınca boş durum şubenin dilinde", async () => {
    for (const id of [o.users.admin, kisi.mudur]) {
      await girisYap(o, id, KENYA.id);
      // Genel yönetici şubesi bilinmeyen isteği her kapsamda görür; müdür görmez
      if (id === o.users.admin) await o.db.delete(s.staffRequests).where(eq(s.staffRequests.kind, "foto-kaldir"));
      const yazi = duz(await onaylar());
      assert.match(yazi, /No requests waiting for approval/);
      assert.doesNotMatch(yazi, /1[.,]250/);
      // Son kararlar yöneticinin; yalnız bu mağazanınkiler
      assert.equal(/Son kararlar|Recent decisions/.test(yazi), id === o.users.admin);
      assert.doesNotMatch(yazi, KAFE);
    }
  });

  test("Son kararlar mağaza seçiliyken yalnız onun kararları: silinen zayi kaydının şubesi bilinmeyen isteği kafelerde kalır", async () => {
    const [kayit] = await o.db
      .insert(s.wasteEntries)
      .values({ date: BUGUN, branchId: "tuzla", kind: "zayi", name: "Kafe Latte M", qty: 2, unit: "adet", reason: "Döküldü", createdBy: o.users.admin, createdByName: "Yönetici" })
      .returning({ id: s.wasteEntries.id });
    await girisYap(o, kisi.tuzlali, "tuzla");
    const { requestWasteDelete, reviewWasteRequest } = await import("../src/server/actions/waste-requests");
    const r = await requestWasteDelete({ id: kayit.id, message: "Yanlış girildi", clientKey: "onaylar-para-zayi" });
    assert.ok(r.ok, `istek açılmadı: ${JSON.stringify(r)}`);
    await girisYap(o, o.users.admin, "tuzla");
    const k = await reviewWasteRequest({ id: r.data.id, seenVersion: r.data.version, decision: "approve", note: "" });
    assert.ok(k.ok, `onaylanmadı: ${JSON.stringify(k)}`);
    await girisYap(o, o.users.admin, KENYA.id);
    const magaza = duz(await onaylar());
    assert.match(magaza, /Son kararlar/);
    assert.match(magaza, /Kasadan çıkan/, "mağazanın kendi kararı");
    assert.doesNotMatch(magaza, KAFE);
    for (const kapsam of ["tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, kapsam);
      assert.match(duz(await onaylar()), /Zayi silme: .*Kafe Latte M/, `${kapsam}: kafelerin listesi aynı`);
    }
  });

  test("bekleyen ekleme isteği onayda şubenin bugünkü para birimine göre denetlenir", async () => {
    await girisYap(o, kisi.personel, KENYA.id);
    const r = await cikanIste(kisi.personel, KENYA.id, 700, "Mombasa Duka", "onaylar-para-kusurat");
    assert.ok(r.ok, `gönderilmedi: ${JSON.stringify(r)}`);
    const [row] = await o.db.select().from(s.staffRequests).where(eq(s.staffRequests.id, r.data.id));
    const yuk = row.payload as { line: object };
    await o.db.update(s.staffRequests).set({ payload: { ...yuk, line: { ...yuk.line, amount: 412.5 } } as never }).where(eq(s.staffRequests.id, row.id));
    await girisYap(o, o.users.admin, KENYA.id);
    const { reviewCashOutRequest } = await import("../src/server/actions/cash-out-requests");
    const k = await reviewCashOutRequest({ id: row.id, seenVersion: row.version, decision: "approve", note: "", toExpenses: false });
    assert.equal(k.ok ? null : k.error, KESIRSIZ_TUTAR);
    assert.equal((await o.db.select().from(s.cashOuts).where(eq(s.cashOuts.store, "Mombasa Duka"))).length, 0);
    await o.db.delete(s.staffRequests).where(eq(s.staffRequests.id, row.id));
  });

  test("Kasa düzeltme isteğinin küsuratlı şilini reddedilir (rapora bakmadan)", async () => {
    await girisYap(o, kisi.personel, KENYA.id);
    const { requestCashCorrection } = await import("../src/server/actions/cash-requests");
    const r = await requestCashCorrection({
      date: BUGUN,
      baseRevision: 1,
      branchId: KENYA.id,
      message: "Nakit yanlış yazılmış",
      clientKey: "onaylar-para-duzeltme",
      fields: { zNo: null, receipts: null, zTotal: 1_000.5, cash: 1_000.5, card: 0, mealCard: 0, online: 0, other: 0, openingCash: 0, cashIn: 0, cashOut: 0, cashOutNote: null, countedCash: 1_000, handedOver: 0, bankPos: null, offRevenue: null, note: null, discounts: null } as never,
    });
    assert.equal(r.ok ? null : r.error, KESIRSIZ_EN);
    assert.equal((await o.db.select().from(s.staffRequests).where(eq(s.staffRequests.subject, cashDaySubject(BUGUN, KENYA.id)))).length, 0);
  });

  test("Teslim defteri: satır şubesinin para biriminde, toplam para birimi başına", async () => {
    await o.db.update(s.cashReports).set({ handedOver: 2_000, handedTo: "Banka" }).where(eq(s.cashReports.branchId, "tuzla"));
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const once = duz(await teslim());
    assert.doesNotMatch(once, /KES|Nairobi/);
    assert.match(once, /· iki şube/, "yalnız lira varken bugünkü tek kart");
    await o.db.insert(s.cashOuts).values([
      { date: o.seed.d1, branchId: KENYA.id, amount: 45_000, kind: "teslim", store: "Banka", createdByName: "AsilPOS", asilposId: "teslim-1" },
      { date: o.seed.d1, branchId: KENYA.id, amount: 5_000, kind: "teslim", store: "Wanjiru", createdByName: "Nairobi Kasa" },
    ] as never);
    const hepsi = duz(await teslim());
    assert.match(hepsi, /45\.000 KES/);
    assert.match(hepsi, /2 teslim · 50\.000 KES/, "şilinin kendi toplamı");
    assert.match(hepsi, /Banka: 45\.000 KES/, "aynı alıcının lirası karışmaz");
    const lira = /teslim · ([\d.,]+ ₺)/.exec(once)?.[1];
    assert.ok(lira && hepsi.includes(`teslim · ${lira}`), `lira toplamı aynı: ${lira}`);
    assert.doesNotMatch(hepsi, /45\.000 ₺|47\.000|49\.000|54\.600/);
    // Tek şube: yalnız kendisi
    await girisYap(o, o.users.admin, KENYA.id);
    const ke = duz(await teslim());
    assert.match(ke, /2 teslim · 50\.000 KES/);
    assert.doesNotMatch(ke, TL);
    await girisYap(o, o.users.admin, "tuzla");
    assert.doesNotMatch(duz(await teslim()), /KES|Wanjiru/);
    // Müdür yalnız kendi mağazasını
    await girisYap(o, kisi.mudur, KENYA.id);
    const m = await teslim();
    assert.match(duz(m), /50,000 KES/);
    assert.doesNotMatch(m, KAFE);
    // Silinenler'deki şubenin teslimi "Tümü"de yok
    await o.db.update(s.branches).set({ deletedAt: new Date(), active: false }).where(eq(s.branches.id, KENYA.id));
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    assert.doesNotMatch(duz(await teslim()), /KES|Wanjiru/);
    await o.db.update(s.branches).set({ deletedAt: null, active: true }).where(eq(s.branches.id, KENYA.id));
  });
});
