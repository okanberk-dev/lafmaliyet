// İletiler alıcının dilinde, gerçek Postgres'te (docs/BILDIRIMLER.md › Alıcının dili): aynı ileti dil başına bir kez kurulur
// ve gönderilir, kimse başkasının dilinde almaz; kayıttaki konu hep Türkçedir, bu yüzden İngilizce giden e-posta da "gitti",
// "sayımsızdı" ya da "düzeltildi" olarak tanınır; dil yüzünden kimseye iki kez gitmez, kimse atlanmaz.
//
// DIL_ILETI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler; Resend'e giden istek yakalanır (gerçek e-posta gitmez).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-ileti-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";

import { and, eq, like } from "drizzle-orm";

import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { ingilizceIleti, turkceSozler } from "./helpers/ileti-ingilizce";

const SERVER_URL = process.env.DIL_ILETI_TEST_DATABASE_URL;
const N = KENYA.id;

/** Mağazanın gün sonu; `sayilan` null ise sayımsız */
const magazaGunu = (date: string, o: { revision?: number; receipts?: number; sayilan?: number | null } = {}) => ({
  version: 1,
  source: "asilpos",
  revision: o.revision ?? 1,
  sube: N,
  currency: "KES",
  date,
  z: {
    zNo: 12, receipts: o.receipts ?? 9, zTotal: 29_011, cash: 9_011, card: 20_000, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 1_925,
    openingCash: 2_000, cashOut: 0, countedCash: o.sayilan === undefined ? 11_011 : o.sayilan, handedOver: 0, cashDiff: o.sayilan === null ? null : 0, cashIn: 0, expectedCash: 11_011,
    vat: [{ rate: 16, code: "B", base: 25_009.48, vat: 4_001.52 }],
    openedAt: `${date}T05:00:00.000Z`, closedAt: `${date}T18:00:00.000Z`,
  },
  lines: [{ posName: "Mug", siteMenuId: null, slot: null, qty: 29, revenue: 29_011, gross: 30_936, isService: false, isAddon: false }],
  payments: [
    { name: "Cash", zField: "cash", channel: null, count: 5, amount: 9_011, kind: "nakit" },
    { name: "Card", zField: "card", channel: null, count: 4, amount: 20_000, kind: "kart" },
  ],
  ikram: [], iptal: [], cashMoves: [], collections: [], shiftCounts: [], discountLines: [],
});

describe("iletiler alıcının dilinde", { skip: !SERVER_URL && "DIL_ILETI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  /** Mağazanın iletisini alanlar: hesapsız adres, dil seçmemiş mağaza yöneticisi (şubenin dili), sahip (Türkçe), İngilizce seçen yönetici */
  const HESAPSIZ = "muhasebe@ornek.com";
  const MAGAZANIN = "magaza-yoneticisi@ornek.com";
  const SECEN = "ingilizce-secen@ornek.com";
  let SAHIP = "";
  const ekle = async (v: Partial<typeof s.users.$inferInsert> & { email: string; role: "admin" | "manager" | "staff" }) =>
    (await o.db.insert(s.users).values({ name: v.email.split("@")[0], passwordHash: "x", ...v }).returning({ id: s.users.id }))[0].id;
  /** `is` sürerken giden e-postalar */
  const gidenler = async (is: () => Promise<unknown>) => {
    const n = o.giden.length;
    await is();
    return o.giden.slice(n);
  };
  const isle = async (govde: object, branchId = N) => {
    const { parsePosDay } = await import("../src/lib/asilpos/day");
    const { storePosDay } = await import("../src/server/asilpos/ingest");
    const { runAsilposDayEnd } = await import("../src/server/asilpos/gun-sonu");
    const gun = parsePosDay(JSON.stringify(govde), SIMDI);
    assert.ok(gun.ok, JSON.stringify(gun));
    await storePosDay(o.db, gun.data, SIMDI, branchId);
    return runAsilposDayEnd(o.db, o.seed.d1, branchId, SIMDI, { noPavoWait: true });
  };
  /** Resend'in bir dildeki gönderimi düşer (İngilizcenin anahtarı `-en` ile biter) */
  const duser = async <T>(ingilizce: boolean, is: () => Promise<T>): Promise<T> => {
    const once = globalThis.fetch;
    globalThis.fetch = (async (u: string, init?: RequestInit) => {
      const anahtar = new Headers(init?.headers).get("Idempotency-Key") ?? "";
      if (anahtar.endsWith("-en") === ingilizce) return new Response(JSON.stringify({ name: "validation_error", message: "deneme" }), { status: 422 });
      return once(u, init);
    }) as typeof fetch;
    try {
      return await is();
    } finally {
      globalThis.fetch = once;
    }
  };

  before(async () => {
    o = await kur(SERVER_URL!, `laffogato_dil_ileti_${process.pid}`, "verisiz");
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["mobilpara", "barkod", "varyant", "stok"] }).where(eq(s.branches.id, N));
    SAHIP = (await o.db.select({ email: s.users.email }).from(s.users).where(eq(s.users.id, o.users.admin)))[0].email;
    const magazanin = await ekle({ email: MAGAZANIN, role: "admin", branchScoped: true });
    await o.db.insert(s.userBranchScopes).values({ userId: magazanin, branchId: N });
    await ekle({ email: SECEN, role: "admin", locale: "en" });
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, N, { switchDay: `${o.ay}-01` }, "Dil testi"));
    const { saveCashSettings } = await import("../src/server/data/cash-reports");
    await saveCashSettings({ recipients: [HESAPSIZ, SAHIP, MAGAZANIN, SECEN], staffRecipients: ["kasiyer@ornek.com"], emailEnabled: true }, N);
  });
  after(async () => {
    await o?.kapat();
  });

  test("gün sonu: dil başına tek e-posta, sahibinki Türkçe; kaydın konusu Türkçe; aynı gün ikinci kez gitmez", async () => {
    const mails = await gidenler(async () => {
      const r = await isle(magazaGunu(o.seed.d1, { sayilan: null }));
      assert.deepEqual([r.report, r.email, r.staff], ["no-count", "sent", "sent"], JSON.stringify(r));
    });
    assert.deepEqual(mails.map((m) => [...m.to].sort()), [[SAHIP], [HESAPSIZ, SECEN, MAGAZANIN].sort(), ["kasiyer@ornek.com"]]);
    const [tr, en, personel] = mails;
    assert.match(tr.subject, /^Kasa raporu KR-20261124 · Nairobi · .* · sayım yok$/);
    assert.match(tr.html, /<html lang="tr"/);
    assert.match(en.subject, /^Cash report KR-20261124 · Nairobi · Tuesday 24 November · no count$/);
    ingilizceIleti("sayımsız gün", en);
    assert.match(en.text, /Open in the panel: /);
    ingilizceIleti("personelin e-postası", personel);
    assert.match(personel.subject, /till not counted/);
    const kayit = await o.db.select({ subject: s.notificationLog.subject, to: s.notificationLog.recipients }).from(s.notificationLog).where(eq(s.notificationLog.branchId, N));
    for (const k of kayit) assert.doesNotMatch(k.subject ?? "", /Cash report|end of day|till/, `kaydın konusu Türkçe: ${k.subject}`);
    assert.ok(kayit.some((k) => k.subject === tr.subject && k.to?.split(", ").length === 4), JSON.stringify(kayit));
    assert.deepEqual(await gidenler(() => isle(magazaGunu(o.seed.d1, { sayilan: null }))), [], "aynı gün yeniden gelince");
  });

  test("İngilizce giden sayımsız gün sonradan tanınır: sayımla gelince 'kasa sayıldı', ardından 'düzeltildi'", async () => {
    const sayildi = await gidenler(() => isle(magazaGunu(o.seed.d1, { revision: 2 })));
    assert.deepEqual(
      sayildi.filter((m) => !m.to.includes("kasiyer@ornek.com")).map((m) => m.subject.split(" · ").slice(-2)),
      [["kasa tutuyor", "kasa sayıldı"], ["cash matches", "till counted"]],
    );
    const duzeltildi = await gidenler(() => isle(magazaGunu(o.seed.d1, { revision: 3, receipts: 10 })));
    assert.deepEqual(duzeltildi.map((m) => m.subject.split(" · ").slice(-2)), [["kasa tutuyor", "düzeltildi"], ["cash matches", "corrected"]]);
    ingilizceIleti("düzeltme", duzeltildi[1]);
    // Aynı tutarlar iki dilde: yalnız biçimi farklı
    assert.match(duzeltildi[0].text.replace(/\s/g, " "), /Toplam satış: 29\.011 KES/);
    assert.match(duzeltildi[1].text, /Total sales: 29,011\sKES/);
  });

  test("deneme e-postası son gidenin aynısı, her alıcıya kendi dilinde", async () => {
    const gercek = o.giden.slice(-2);
    const { sendCashTestEmail } = await import("../src/server/actions/cash-report");
    await girisYap(o, o.users.admin, N);
    const deneme = await gidenler(async () => assert.ok((await sendCashTestEmail(N)).ok));
    assert.deepEqual(deneme, gercek.map((m, i) => ({ ...m, subject: `${i ? "[Test]" : "[Deneme]"} ${m.subject}` })));
  });

  test("bir dilin gönderimi düşerse yalnız o dil yeniden denenir: kimseye iki kez gitmez, kimse atlanmaz", async () => {
    for (const [i, ingilizce] of [true, false].entries()) {
      const govde = magazaGunu(o.seed.d1, { revision: 4 + i, receipts: 20 + i });
      const ilk = await gidenler(() =>
        duser(ingilizce, async () => {
          const r = await isle(govde);
          assert.equal(r.email, "failed", JSON.stringify(r));
        }),
      );
      assert.deepEqual(ilk.map((m) => m.to.includes(SAHIP)), [ingilizce], "öteki dil gitti");
      const sonra = await gidenler(async () => assert.equal((await isle(govde)).email, "sent"));
      assert.deepEqual(sonra.map((m) => m.to.includes(SAHIP)), [!ingilizce], "yalnız almamış olan");
      assert.deepEqual(await gidenler(() => isle(govde)), []);
    }
    const { recentNotifications } = await import("../src/server/notify/digest");
    assert.ok((await o.db.select().from(s.notificationLog).where(like(s.notificationLog.key, "dil:%"))).length, "yarım gönderimin işareti");
    assert.ok(!JSON.stringify(await recentNotifications(50)).includes("dil:"), "işaret bildirim listesinde görünmez");
  });

  test("elle kaydedilen rapor: hesapsız adres kafede Türkçe, mağazada İngilizce; onay satırı da alıcının dilinde", async () => {
    const { emailReport } = await import("../src/server/cash/report-email");
    const { approvalLine } = await import("../src/lib/cash-requests");
    for (const [branchId, turkce] of [[N, [SAHIP]], ["tuzla", null]] as const) {
      const [r] = await o.db.select({ id: s.cashReports.id }).from(s.cashReports).where(and(eq(s.cashReports.date, o.seed.d1), eq(s.cashReports.branchId, branchId)));
      const mails = await gidenler(async () => {
        const sonuc = await emailReport(r.id, { approval: (dil) => approvalLine("Grace", "Jane", dil) });
        assert.equal(sonuc.status, "sent", JSON.stringify(sonuc));
      });
      if (!turkce) {
        assert.equal(mails.length, 1, "bütün alıcılar Türkçeyken tek gönderim");
        assert.match(mails[0].html, /<html lang="tr"/);
        continue;
      }
      assert.deepEqual(mails.map((m) => m.to.includes(SAHIP)), [true, false]);
      assert.match(mails[0].text, /onayıyla düzeltildi: Grace/);
      ingilizceIleti("kasa raporu", mails[1]);
      assert.match(mails[1].text, /Grace/);
    }
  });

  test("kafenin gün sonu: Türk lirası, İngilizce okuyan yöneticiye İngilizce; WhatsApp metni şubenin dilinde kalır", async () => {
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "marina", { switchDay: `${o.ay}-01` }, "Dil testi"));
    const { saveCashSettings } = await import("../src/server/data/cash-reports");
    await saveCashSettings({ recipients: ["kasa@ornek.com", SECEN], emailEnabled: true }, "tuzla");
    await o.db.delete(s.cashReports).where(eq(s.cashReports.branchId, "marina"));
    await o.db.delete(s.posDayReports).where(and(eq(s.posDayReports.branchId, "marina"), eq(s.posDayReports.date, o.seed.d1)));
    const mails = (await gidenler(() => isle(JSON.parse(readFileSync("tests/fixtures/asilpos-gun-iade.json", "utf8").replaceAll("2026-10-26", o.seed.d1)), "marina"))).filter((m) => /KR-/.test(m.subject));
    assert.deepEqual(mails.map((m) => m.to), [["kasa@ornek.com"], [SECEN]]);
    assert.match(mails[0].subject, /^Kasa raporu KR-/);
    assert.match(mails[1].subject, /^Cash report KR-/);
    assert.match(mails[1].html, /alt="L'Affogato"/);
    assert.match(mails[1].text, /3,544\s₺/);
    // Kasanın kendi adları (ödeme türü, ürün) veri: çevrilmez
    assert.deepEqual(turkceSozler(mails[1].text.split("\n").filter((l) => !/^·|^•|Batch/.test(l)).slice(0, 12).join("\n")), []);
    const { cashReportWhatsapp } = await import("../src/server/actions/cash-report");
    await o.db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, o.users.admin));
    await girisYap(o, o.users.admin, "marina");
    const w = await cashReportWhatsapp(o.seed.d1, "marina");
    assert.match(JSON.stringify(w), /Gün sonu kasa raporu KR-/);
    await o.db.update(s.users).set({ locale: null }).where(eq(s.users.id, o.users.admin));
  });
});
