// Mağazanın Kasa raporu sayfası (docs/KASA-RAPORU.md › Raporun beklendiği ilk gün, Ülkeye bağlı alanlar), gerçek Postgres'te.
// Türkiye altınının veritabanı ve Kenya eki (tests/helpers/para-altin-db.ts: Nairobi, KES):
// - personelin "Girilmemiş günler"i, Bugün'ün ve zilin sınırı şubenin açılış gününden, AsilPOS'a geçiş günü sonraysa
//   ondan başlar; açılıştan önceki deneme raporu günleri eksik saydırmaz; Tuzla ve Marina'da sınır değişmez;
// - kapalı işaretli güne kayıt reddi şubenin iş türünün sözcüğüyle;
// - formda gizli alanın (yemek kartı, online) kayıtlı tutarı düzeltmede kaybolmaz.
// Saf kurallar tests/kasa-raporu.test.ts ve tests/kasa-alanlari.test.ts.
//
// KASA_MAGAZA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kasa-magaza-raporu-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";

import { CLOSED_TEXT, closedText } from "../src/lib/closed-days";
import { cozHata } from "../src/lib/dil/hata";
import { addDays } from "../src/lib/reminders";
import { isYeriMetni } from "../src/lib/sube-tipi";
import * as s from "../src/server/db/schema";

import type { ReactElement, ReactNode } from "react";

import { BUGUN, girisYap, KENYA_TUTAR, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const URL_ = process.env.KASA_MAGAZA_TEST_DATABASE_URL;
const hata = (r: unknown) => ((r as { ok: boolean }).ok ? null : (r as { error: string }).error);

describe("Mağazanın kasa raporu", { skip: !URL_ && "KASA_MAGAZA_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_kasa_magaza_${process.pid}`, "verili");
    await o.db.update(s.branches).set({ sector: "ev_yasam", openedOn: "2026-11-20" }).where(eq(s.branches.id, "nairobi"));
  });
  after(async () => {
    await o?.kapat();
  });

  const devir = KENYA_TUTAR + 7_777;
  const alanlar = (date: string) => ({
    date,
    zNo: null,
    receipts: null,
    zTotal: 10_750,
    cash: 3_000,
    card: 7_000,
    mealCard: 500,
    online: 250,
    other: 0,
    openingCash: devir,
    cashIn: 0,
    cashOut: 0,
    cashOutNote: null,
    countedCash: devir + 3_000,
    handedOver: 0,
    bankPos: null,
    offRevenue: null,
    note: "Deneme",
    discounts: null,
    countedBy: null,
    photos: [] as number[],
    branchId: "nairobi",
  });

  test("geçiş günü girilmemişken müdür nedenini okur, günler eksik rapor sayılmaz; geçiş günü girilince satır kalkar", async () => {
    istemciKancalari("/panel/kasa");
    const Sayfa = (await import("../src/app/panel/kasa/page")).default as unknown as (p: { searchParams: Promise<Record<string, string>> }) => ReactElement<{ children: ReactNode }>;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const { GECIS_GUNU_METNI } = await import("../src/lib/perakende/satislar-metin");
    const { forgetPosTills } = await import("../src/server/asilpos/branch");
    const { tutucuyla } = await import("../src/server/auth/istek-tutucusu");
    const [mudur] = await o.db.insert(s.users).values({ name: "Örnek Müdür", email: "mudur@ornek.com", role: "manager", passwordHash: "x", branchId: "nairobi" }).returning({ id: s.users.id });
    const cizim = async (kim: number, sp: Record<string, string>, sube = "nairobi") => {
      await girisYap(o, kim, sube);
      return metin(await tutucuyla(() => ciz(Sayfa({ searchParams: Promise.resolve(sp) }).props.children)));
    };
    const satir = (yazi: string) => [GECIS_GUNU_METNI.tr.istenir, GECIS_GUNU_METNI.en.istenir].some((m) => yazi.includes(m));
    const eksik = /Rapor girilmedi|No report entered/;
    const ay = await cizim(mudur.id, { ay: "2026-11" });
    assert.ok(satir(ay), "müdür kime soracağını okur");
    assert.doesNotMatch(ay, eksik);
    assert.ok(satir(await cizim(mudur.id, { gun: o.seed.d1 })), "günün görünümünde de");
    // Günü giremeyen her yönetici (şubeleriyle sınırlı olan da) aynı satırı okur; asıl yönetici nereye gireceğini
    const [sinirli] = await o.db.insert(s.users).values({ name: "Örnek Sınırlı", email: "sinirli@ornek.com", role: "admin", branchScoped: true, passwordHash: "x" }).returning({ id: s.users.id });
    await o.db.insert(s.userBranchScopes).values({ userId: sinirli.id, branchId: "nairobi" });
    for (const kim of [sinirli.id, o.users.admin]) assert.ok(satir(await cizim(kim, { ay: "2026-11" })));
    const oncekiAsil = process.env.LADMIN_ANA_ADMIN;
    process.env.LADMIN_ANA_ADMIN = (await o.db.select({ email: s.users.email }).from(s.users).where(eq(s.users.id, o.users.admin)))[0].email;
    try {
      const asil = await cizim(o.users.admin, { ay: "2026-11" });
      assert.ok(!satir(asil));
      assert.ok([GECIS_GUNU_METNI.tr.konsolda, GECIS_GUNU_METNI.en.konsolda].some((m) => asil.includes(m)), "asıl yönetici günü nereye gireceğini okur");
    } finally {
      if (oncekiAsil === undefined) delete process.env.LADMIN_ANA_ADMIN;
      else process.env.LADMIN_ANA_ADMIN = oncekiAsil;
    }
    // Kafede satır yok, eksik günleri bugünkü gibi
    const kafe = await cizim(o.users.admin, { ay: "2026-11" }, "tuzla");
    assert.ok(!satir(kafe));
    assert.match(kafe, eksik);
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-20" }, "Mağaza kasa raporu testi"));
    forgetPosTills();
    const sonra = await cizim(mudur.id, { ay: "2026-11" });
    assert.ok(!satir(sonra));
    assert.match(sonra, eksik, "geçişten sonraki raporsuz gün yine eksik");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: null }, "Mağaza kasa raporu testi"));
    forgetPosTills();
  });

  test("girilmemiş günler açılıştan, geçiş günü sonraysa ondan başlar; açılıştan önceki deneme raporu saydırmaz", async () => {
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const { staffLateDays } = await import("../src/server/data/cash-late");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const { ilkBeklenenGun } = await import("../src/server/cash/rapor-baslangici");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await girisYap(o, o.users.admin, "nairobi");
    assert.equal(hata(await submitCashReport({ ...alanlar("2026-11-12"), revision: 0, handedTo: null })), null);
    const gunler = () => withBranchScope("nairobi", () => staffLateDays({ id: o.users.subesizPersonel })).then((l) => l.map((d) => d.date));
    const acilis = await gunler();
    assert.ok(acilis.length > 0, "açılıştan sonraki raporsuz günler listede");
    assert.ok(acilis.every((d) => d >= "2026-11-20"), acilis.join(", "));
    assert.equal(await ilkBeklenenGun("nairobi", "2026-11-12"), "2026-11-20");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-22" }, "Mağaza kasa raporu testi"));
    await girisYap(o, o.users.admin, "nairobi");
    assert.deepEqual(await gunler(), acilis.filter((d) => d >= "2026-11-22"));
    assert.equal(await ilkBeklenenGun("nairobi", "2026-11-12"), "2026-11-22");
    // Hiç rapor girilmemiş kasada rapor beklenmez (bugünkü kural)
    assert.equal(await ilkBeklenenGun("nairobi", null), null);
  });

  test("asistanın eksik günleri ve ay bilgisi aynı güne bakar; açılıştan önce AsilPOS gün sonu gelen gün kayıttır", async () => {
    const { TOOLS } = await import("../src/server/mcp/tools");
    const { loadModel } = await import("../src/server/data/dataset");
    const { staffLateDays } = await import("../src/server/data/cash-late");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const arac = TOOLS.find((t) => t.name === "kasa_raporlari")!;
    await girisYap(o, o.users.admin, "nairobi");
    const kasa = () =>
      withBranchScope("nairobi", () => (arac.run as (a: unknown, c: unknown) => Promise<{ eksikGunler: string[]; uyarilar: string[] }>)(arac.inputSchema.parse({ baslangic: "2026-11-01", bitis: BUGUN }), { base: "", now: SIMDI }));
    const ay = () => withBranchScope("nairobi", async () => (await loadModel()).ds.months.find((m) => m.month === "2026-11")!.kasa!.till.missing);
    // Geçiş günü 22 Kasım (önceki test), ilk rapor 12 Kasım
    const r = await kasa();
    assert.ok(r.eksikGunler.length > 0);
    assert.ok(r.eksikGunler.every((d) => d >= "2026-11-22"), r.eksikGunler.join(", "));
    assert.ok(r.uyarilar.some((u) => u.endsWith("günün raporu yok; mağaza o günler kapalı olabilir.")), r.uyarilar.join(" | "));
    assert.deepEqual(await ay(), r.eksikGunler);
    // Geçiş günü öne alınır: açılış (20 Kasım) sınırdır, ondan önce gün sonu gelen 18 Kasım üç yerde de kalır
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-14" }, "Mağaza kasa raporu testi"));
    const [ornek] = await o.db.select().from(s.posDayReports).where(eq(s.posDayReports.branchId, "nairobi")).limit(1);
    await o.db.insert(s.posDayReports).values({ ...ornek, date: "2026-11-18" });
    await girisYap(o, o.users.admin, "nairobi");
    const once = (l: string[]) => l.filter((d) => d < "2026-11-20");
    assert.deepEqual(once((await kasa()).eksikGunler), ["2026-11-18"]);
    assert.deepEqual(once(await ay()), ["2026-11-18"]);
    assert.deepEqual(once((await withBranchScope("nairobi", () => staffLateDays({ id: o.users.subesizPersonel }))).map((d) => d.date)), ["2026-11-18"]);
  });

  test("sabah e-postasının kontrol kutusu: şubenin e-postasında açılıştan önceki dün için kasa raporu notu yok, sonrasında var; Tuzla'da bugünkü gibi", async () => {
    const { loadKontrolDigest } = await import("../src/server/data/checklists");
    const eski = new Date("2026-11-01T06:00:00Z");
    for (const branchId of ["nairobi", "tuzla"]) {
      const [l] = await o.db
        .insert(s.checklistTemplates)
        .values({ name: `Deneme kapanışı ${branchId}`, branchId, schedule: "daily", opensAt: "20:00", dueAt: "23:00", activeFrom: eski, createdAt: eski })
        .returning({ id: s.checklistTemplates.id });
      await o.db.insert(s.checklistItems).values({ templateId: l.id, label: "Kapı kilitlendi", type: "check", createdAt: eski });
    }
    const not = async (gun: string, sube: string) => {
      await girisYap(o, o.users.admin, sube);
      const k = await loadKontrolDigest(new Date(`${gun}T09:00:00+03:00`), sube, (key) => `${key}:${sube}:deneme`);
      assert.ok(k, `${sube} ${gun}: kutu var`);
      return k.box.lines.some((l) => l.text.startsWith("Dün kasa raporu da girilmedi"));
    };
    assert.equal(await not("2026-11-17", "nairobi"), false, "16 Kasım açılıştan önce");
    assert.equal(await not("2026-11-22", "nairobi"), true, "21 Kasım açılıştan sonra");
    // Kafede ilk rapordan sonraki ilk raporsuz gün, bugünkü gibi not alır (şubenin açılış gününe bakılmaz)
    const tuzla = new Set((await o.db.select({ date: s.cashReports.date }).from(s.cashReports).where(eq(s.cashReports.branchId, "tuzla"))).map((r) => r.date));
    let bos = [...tuzla].sort()[0];
    while (tuzla.has(bos)) bos = addDays(bos, 1);
    await o.db.update(s.branches).set({ openedOn: BUGUN }).where(eq(s.branches.id, "tuzla"));
    assert.equal(await not(addDays(bos, 1), "tuzla"), true, `kafe ${bos}`);
    await o.db.update(s.branches).set({ openedOn: null }).where(eq(s.branches.id, "tuzla"));
  });

  test("Tuzla ve Marina: Bugün'ün ve zilin sınırı ilk rapor (bugünkü gibi)", async () => {
    const { ilkBeklenenGun } = await import("../src/server/cash/rapor-baslangici");
    await girisYap(o, o.users.admin, "tuzla");
    for (const id of ["tuzla", "marina"]) {
      const [sube] = await o.db.select({ openedOn: s.branches.openedOn }).from(s.branches).where(eq(s.branches.id, id));
      const ilk = sube.openedOn ?? "2026-07-09";
      assert.equal(await ilkBeklenenGun(id, ilk), ilk, id);
    }
  });

  test("kapalı işaretli güne kayıt reddi: mağazada 'mağaza', kafede bugünkü metin", async () => {
    const { closedDayRefusal } = await import("../src/server/closed-days");
    await o.db.insert(s.specialDays).values(["nairobi", "tuzla"].map((branchId) => ({ kind: "kapali" as const, title: "Tadilat", dateFrom: "2026-11-03", dateTo: "2026-11-03", branchId, effect: -1, createdByName: "Deneme" })));
    assert.equal(await closedDayRefusal("2026-11-03", "staff", o.db, "tuzla"), CLOSED_TEXT.refusal);
    assert.equal(await closedDayRefusal("2026-11-03", "staff", o.db, "nairobi"), "Bu gün mağaza kapalı işaretli; kayıt girilemez. Kapalı değilse yöneticiye söyleyin");
    // Kasadan çıkan ve zayi bu metni düz atar: ekranda okuyanın dilinde çıkar, mağazanın sözüyle
    assert.equal(cozHata((await closedDayRefusal("2026-11-03", "staff", o.db, "nairobi"))!, "en"), isYeriMetni(closedText("en").refusal, "perakende"));
    assert.equal(cozHata((await closedDayRefusal("2026-11-03", "staff", o.db, "tuzla"))!, "en"), closedText("en").refusal);
    assert.notEqual(isYeriMetni(closedText("en").refusal, "perakende"), closedText("en").refusal, "İngilizcede de mağazanın sözü");
    assert.equal(await closedDayRefusal("2026-11-03", "admin", o.db, "nairobi"), null);
    assert.equal(await closedDayRefusal("2026-11-04", "staff", o.db, "nairobi"), null);
  });

  test("gizli alanın kayıtlı tutarı düzeltmede kalır: form değeri kayıttan alır ve geri gönderir", async () => {
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const { getCashReport } = await import("../src/server/data/cash-reports");
    const { gizliOdemeler, odemeAlanlari, tutarliOdemeler } = await import("../src/lib/kasa-alanlari");
    const { listBranches } = await import("../src/server/branches");
    await girisYap(o, o.users.admin, "nairobi");
    assert.equal(hata(await submitCashReport({ ...alanlar(BUGUN), revision: 0, handedTo: null })), null);
    const dto = (await getCashReport(BUGUN, "admin", "nairobi"))!;
    assert.deepEqual([dto.mealCard, dto.online], [500, 250]);
    const kural = odemeAlanlari((await listBranches()).find((b) => b.id === "nairobi")!);
    assert.deepEqual(kural, { yemekKarti: false, online: null });
    // Kayıtlı tutar alanı görünür tutar; yazarkasanın yemek kartı boş, gizli kalır
    assert.deepEqual(gizliOdemeler(kural, tutarliOdemeler(dto)), ["okcMealCard"]);
    assert.equal(hata(await submitCashReport({ ...alanlar(BUGUN), mealCard: dto.mealCard, online: dto.online, note: "Düzeltildi", revision: dto.revision, handedTo: null })), null);
    const [kayit] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, "nairobi"), eq(s.cashReports.date, BUGUN)));
    assert.deepEqual([Number(kayit.mealCard), Number(kayit.online), kayit.note, kayit.revision], [500, 250, "Düzeltildi", 2]);
  });
});
