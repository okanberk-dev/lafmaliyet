// İletiler alıcının dilinde, gerçek Postgres'te (docs/BILDIRIMLER.md › Alıcının dili): aynı ileti dil başına bir kez kurulur
// ve gönderilir, kimse başkasının dilinde almaz; kayıttaki konu hep Türkçedir, bu yüzden İngilizce giden e-posta da "gitti",
// "sayımsızdı" ya da "düzeltildi" olarak tanınır; dil yüzünden kimseye iki kez gitmez, kimse atlanmaz.
//
// DIL_ILETI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler; Resend'e giden istek yakalanır (gerçek e-posta gitmez).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/dil-ileti-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, mock, test } from "node:test";

import { and, eq, inArray, like } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { ingilizceIleti, turkceSozler } from "./helpers/ileti-ingilizce";
import { denemeCihazi } from "./helpers/push-oku";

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
  const alan = (mails: typeof o.giden, e: string) => mails.filter((m) => m.to.includes(e));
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
      const { recentNotifications } = await import("../src/server/notify/digest");
      assert.ok((await o.db.select().from(s.notificationLog).where(like(s.notificationLog.key, "dil:%"))).length, "yarım gönderimin işareti");
      assert.ok(!JSON.stringify(await recentNotifications(50)).includes("dil:"), "işaret bildirim listesinde görünmez");
      const sonra = await gidenler(async () => assert.equal((await isle(govde)).email, "sent"));
      assert.deepEqual(sonra.map((m) => m.to.includes(SAHIP)), [!ingilizce], "yalnız almamış olan");
      assert.deepEqual(await gidenler(() => isle(govde)), []);
    }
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

  /** Marina'nın gününü hiç gelmemiş hâline döndürür (alıcıları: kasa@ornek.com Türkçe, SECEN İngilizce) */
  const marinaGunu = async () => {
    const gun = (x: { branchId: AnyPgColumn; date: AnyPgColumn }) => and(eq(x.branchId, "marina"), eq(x.date, o.seed.d1));
    for (const tablo of [s.asilposDayEnds, s.cashReports, s.posDayReports]) await o.db.delete(tablo).where(gun(tablo));
    await o.db.delete(s.notificationLog).where(like(s.notificationLog.key, `%marina%${o.seed.d1}%`));
    const govde = JSON.parse(readFileSync("tests/fixtures/asilpos-gun-iade.json", "utf8").replaceAll("2026-10-26", o.seed.d1)) as { bankPos: object | null; z: Record<string, unknown> };
    return { govde, pavosuz: { ...govde, bankPos: null } };
  };

  test("gün sonunun bir dili düştükten sonra gelen Pavo karşılaştırması herkese bir kez ulaşır", async () => {
    const KASA = "kasa@ornek.com";
    const kisa = (m: (typeof o.giden)[number]) => / · Pavo /.test(m.subject);
    /** Pavo'nun sonucunu (hata kodunu) anlatan e-posta */
    const pavolu = (m: (typeof o.giden)[number]) => m.text.includes("5085");
    for (const ingilizce of [true, false]) {
      const [alan1, alamayan] = ingilizce ? [KASA, SECEN] : [SECEN, KASA];
      for (const yineDuser of [false, true]) {
        const { govde, pavosuz } = await marinaGunu();
        const ilk = await gidenler(() => duser(ingilizce, async () => assert.equal((await isle(pavosuz, "marina")).email, "failed")));
        assert.deepEqual(ilk.map((m) => m.to), [[alan1]]);
        const sonra = await gidenler(async () => {
          const is = () => isle(govde, "marina");
          const r = await (yineDuser ? duser(ingilizce, is) : is());
          assert.deepEqual([r.email, r.pavo], [yineDuser ? "failed" : "sent", "sent"], JSON.stringify(r));
        });
        // Gün sonunu almış olana yalnız karşılaştırma; almamış olana karşılaştırmayı taşıyan gün sonu
        assert.deepEqual(sonra.map((m) => [m.to[0], kisa(m)]), [...(yineDuser ? [] : [[alamayan, false]]), [alan1, true]]);
        const son = await gidenler(async () => {
          const r = await isle(govde, "marina");
          assert.deepEqual([r.email, r.pavo], [yineDuser ? "sent" : "same", "same"], JSON.stringify(r));
        });
        assert.deepEqual(son.map((m) => [m.to[0], kisa(m)]), yineDuser ? [[alamayan, false]] : []);
        const hepsi = [...ilk, ...sonra, ...son];
        for (const e of [KASA, SECEN]) assert.equal(alan(hepsi, e).filter(pavolu).length, 1, `${e}: karşılaştırma bir kez\n${alan(hepsi, e).map((m) => m.text).join("\n---\n")}`);
        assert.deepEqual(await gidenler(() => isle(govde, "marina")), []);
      }
    }
  });

  test("gün sonunun bir dili düştükten sonra değişen gün: önceki e-postayı almış olan 'kasa sayıldı' ya da 'düzeltildi' okur, almamış olanın ilk e-postası yalındır", async () => {
    const ISARET = / · (kasa sayıldı|düzeltildi|till counted|corrected)(?: · |$)/;
    const isaret = (mails: typeof o.giden, e: string) => alan(mails, e).map((m) => ISARET.exec(m.subject)?.[1] ?? "");
    const KASA = "kasa@ornek.com";
    for (const [ingilizce, sayimsiz, beklenen] of [
      [true, true, [["kasa sayıldı"], [""]]],
      [true, false, [["düzeltildi"], [""]]],
      [false, true, [[""], ["till counted"]]],
      [false, false, [[""], ["corrected"]]],
    ] as const) {
      const { pavosuz: govde } = await marinaGunu();
      const ilkGun = { ...govde, z: { ...govde.z, ...(sayimsiz ? { countedCash: null, cashDiff: null } : { receipts: 9 }) } };
      const isleM = (g: object) => isle(g, "marina");
      const ilk = await gidenler(() => duser(ingilizce, () => isleM(ilkGun)));
      assert.deepEqual([...isaret(ilk, KASA), ...isaret(ilk, SECEN)], [""], "ilk e-posta yalın");
      const ikinci = await gidenler(() => isleM(govde));
      assert.deepEqual([isaret(ikinci, KASA), isaret(ikinci, SECEN)], beklenen);
      const [kayit] = await o.db.select({ subject: s.notificationLog.subject }).from(s.notificationLog).where(and(eq(s.notificationLog.branchId, "marina"), like(s.notificationLog.key, `%:marina:${o.seed.d1}`)));
      assert.equal(kayit.subject, alan(ikinci, KASA)[0].subject);
      // Düzeltmenin bir dili düşer: yeniden denenen, gidenin aynı işaretiyle gider; sonrakini herkes "düzeltildi" okur
      const ucuncu = { ...govde, z: { ...govde.z, receipts: 11 } };
      const yarim = await gidenler(() => duser(ingilizce, () => isleM(ucuncu)));
      const kalan = await gidenler(() => isleM(ucuncu));
      assert.deepEqual([isaret([...yarim, ...kalan], KASA), isaret([...yarim, ...kalan], SECEN)], [["düzeltildi"], ["corrected"]]);
      assert.deepEqual([yarim.length, kalan.length], [1, 1]);
    }
    // Aynı içeriğin yeniden denemesi düzeltme sayılmaz: almamış olanın ilk e-postası, kaydın konusu da yalın
    const { pavosuz: govde } = await marinaGunu();
    await gidenler(() => duser(true, () => isle(govde, "marina")));
    const sonra = await gidenler(() => isle(govde, "marina"));
    assert.deepEqual([isaret(sonra, KASA), isaret(sonra, SECEN)], [[], [""]]);
    assert.deepEqual(await o.db.select({ key: s.notificationLog.key }).from(s.notificationLog).where(like(s.notificationLog.key, "dil:%-gun-marina-%")), [], "herkese ulaşınca işaret kalmaz");
  });

  // ---------------------------------------------------------------- Sabah e-postası ve sistem uyarısı

  const FIRMA = "firma-adresi@ornek.com";
  const MAGAZA_ADRESI = "magaza-adresi@ornek.com";
  let belgeNo = 0;
  /** Şubenin bir personel belgesi bitiyor: sabah e-postasının haberi */
  const belge = async (branchId: string) => {
    const [kisi] = await o.db.insert(s.staff).values({ name: `Jane ${++belgeNo}`, netSalary: 1, branchId, startMonth: o.seed.month }).returning({ id: s.staff.id });
    await o.db.insert(s.staffDocuments).values({ staffId: kisi.id, kind: "hijyen", validUntil: "2026-12-05" });
    return `Jane ${belgeNo}`;
  };
  /** Belge haberi taşıyan e-postalar (kontrol bekleyen fatura her koşuda ayrıca haberdir) */
  const belgeli = (mails: typeof o.giden) => mails.filter((m) => /Jane \d/.test(m.text)).map((m) => m.subject);
  const ozet = async () => (await import("../src/server/notify/digest")).runReminderDigest("manual");

  test("sabah e-postası: aynı grupta iki dil, mağazanın adresi mağazanın dilinde; ikinci koşu kimseye yinelemez", async () => {
    await o.db.update(s.notificationRecipients).set({ active: false });
    await o.db.insert(s.notificationRecipients).values([
      { email: FIRMA, branchIds: [], active: true },
      { email: SECEN, branchIds: [], active: true },
      { email: MAGAZA_ADRESI, branchIds: [N], active: true },
      { email: MAGAZANIN, branchIds: [N], active: true },
    ]);
    const tuzlali = await belge("tuzla");
    const nairobili = await belge(N);
    const mails = await gidenler(async () => assert.equal((await ozet()).status, "sent"));
    const [tr, ...trBaska] = alan(mails, FIRMA);
    const [en, ...enBaska] = alan(mails, SECEN);
    assert.deepEqual([trBaska.length, enBaska.length], [0, 0]);
    assert.deepEqual([tr.to, en.to], [[FIRMA], [SECEN]]);
    assert.match(tr.html, /<html lang="tr"/);
    assert.match(tr.subject, /personel belgesi 30 gün içinde bitiyor/);
    assert.match(en.html, /<html lang="en"/);
    assert.match(en.subject, /staff documents? expires? within 30 days/);
    for (const m of [tr, en]) for (const k of [tuzlali, nairobili]) assert.ok(m.text.includes(k), `${m.subject}: ${k}`);
    assert.equal(en.text.split("\n").length, tr.text.split("\n").length, "aynı satırlar, başka dil");
    // Mağazanın e-postası: hesapsız adres de dil seçmemiş yöneticisi de mağazanın dilinde, tek gönderim
    const magaza = alan(mails, MAGAZA_ADRESI);
    assert.equal(magaza.length, 1);
    assert.deepEqual([...magaza[0].to].sort(), [MAGAZA_ADRESI, MAGAZANIN].sort());
    ingilizceIleti("mağazanın sabah e-postası", magaza[0]);
    assert.ok(magaza[0].text.includes(nairobili) && !magaza[0].text.includes(tuzlali));
    const kayit = await o.db.select({ subject: s.notificationLog.subject }).from(s.notificationLog).where(like(s.notificationLog.key, "belge:%"));
    assert.ok(kayit.length);
    for (const k of kayit) assert.match(k.subject ?? "", /personel belgesi/, "kaydın konusu Türkçe");
    assert.deepEqual(belgeli(await gidenler(ozet)), [], "ikinci koşu");
  });

  test("sabah e-postasında bir dil düşerse yeniden denemede yalnız o dil gider", async () => {
    await belge("tuzla");
    const ilk = await gidenler(() => duser(true, ozet));
    assert.deepEqual([alan(ilk, FIRMA).length, alan(ilk, SECEN).length], [1, 0]);
    const sonra = await gidenler(ozet);
    assert.deepEqual([alan(sonra, FIRMA).length, alan(sonra, SECEN).length], [0, 1]);
    assert.deepEqual(belgeli(await gidenler(ozet)), []);
  });

  /** `gun` gün sonraki sabahın özeti */
  const sabah = async (gun: number, is: () => Promise<unknown> = ozet) => {
    mock.timers.setTime(SIMDI.getTime() + gun * 86_400_000);
    try {
      return await gidenler(is);
    } finally {
      mock.timers.setTime(SIMDI.getTime());
    }
  };
  /** Adresin e-postalarında geçen adlar (`aranan`dan) */
  const gecen = (mails: typeof o.giden, e: string, aranan: readonly string[]) => alan(mails, e).map((m) => aranan.filter((a) => m.text.includes(a)));

  test("sabah e-postasında bir dil düşerse ertesi sabah da yalnız almamış olan alır; yeni haber herkese, eskisi yinelenmeden gider", async () => {
    // Mağazanın özetinde de iki dil olsun
    await o.db.insert(s.notificationRecipients).values({ email: SAHIP, branchIds: [N], active: true });
    const fatura = async (supplier: string) => {
      await o.db.insert(s.invoices).values({ supplier, date: o.seed.d1, description: "Fatura", category: "diger", amount: 100, payable: 100, origin: "parasut" });
      return supplier;
    };
    try {
      for (const [i, ingilizce] of [true, false].entries()) {
        const [alanlar, alamayanlar] = ingilizce ? [[FIRMA, SAHIP], [SECEN, MAGAZANIN]] : [[SECEN, MAGAZANIN], [FIRMA, SAHIP]];
        const gun = i * 4;
        const [belgesi, magazali, faturasi] = [await belge("tuzla"), await belge(N), await fatura(`Tedarikçi ${i}a`)];
        const ilk = await sabah(gun, () => duser(ingilizce, ozet));
        const hepsi = [belgesi, magazali, faturasi];
        assert.deepEqual(gecen(ilk, alanlar[0], hepsi), [hepsi]);
        assert.deepEqual(gecen(ilk, alanlar[1], hepsi), [[magazali]]);
        assert.deepEqual(alamayanlar.flatMap((e) => alan(ilk, e)), []);
        // Aynı gün yeniden: yalnız almamış olana denenir, yine düşer
        assert.deepEqual(await sabah(gun, () => duser(ingilizce, ozet)), []);
        // Ertesi sabah, bir de yeni belge ve yeni fatura var
        const [yeni, yeniFatura] = [await belge("tuzla"), await fatura(`Tedarikçi ${i}b`)];
        hepsi.push(yeni, yeniFatura);
        const ertesi = await sabah(gun + 1);
        assert.deepEqual(gecen(ertesi, alanlar[0], hepsi), [[yeni, yeniFatura]], "gidene yalnız yenisi");
        assert.deepEqual(gecen(ertesi, alanlar[1], hepsi), [], "mağazanın yeni haberi yok");
        assert.deepEqual(gecen(ertesi, alamayanlar[0], hepsi), [hepsi], "alamayana hepsi, tek e-postada");
        assert.deepEqual(gecen(ertesi, alamayanlar[1], hepsi), [[magazali]]);
        for (const e of [...alanlar, ...alamayanlar]) assert.deepEqual(gecen(await sabah(gun + 2), e, hepsi).flat(), [], `üçüncü sabah: ${e}`);
      }
      const { recentNotifications } = await import("../src/server/notify/digest");
      assert.ok(!JSON.stringify(await recentNotifications(50)).includes('"dil:'), "işaretler bildirim listesinde görünmez");
    } finally {
      await o.db.delete(s.notificationRecipients).where(eq(s.notificationRecipients.email, SAHIP));
    }
  });

  test("sabah e-postası: ikinci dilin okuması gönderimin süresini yemez; okunamayan kutu Türkçe kalır, iki dil de gider", async () => {
    const { DIGEST_EXTRA_SOURCES } = await import("../src/server/notify/digest-extras");
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const kaynak = DIGEST_EXTRA_SOURCES.find((k) => k.key === "staffDocs")!;
    const asil = kaynak.load;
    // Türkçe okuma 3 sn sürer (saat ilerler); İngilizcesi ya hiç bitmez ya bir 3 sn daha yer
    for (const [sinir, denenir] of [[11_300, true], [5_000, false]] as const) {
      const ad = await belge("tuzla");
      let ingilizce = 0;
      kaynak.load = async (today, ctx) => {
        if (ctx.dil !== "en") return (mock.timers.setTime(SIMDI.getTime() + 3_000), asil(today, ctx));
        ingilizce += 1;
        if (denenir) return new Promise<never>(() => {});
        mock.timers.setTime(SIMDI.getTime() + 6_000);
        return asil(today, ctx);
      };
      const basla = performance.now();
      try {
        const mails = await gidenler(async () => assert.equal((await runReminderDigest("cron", { syncedToday: true, sendDeadlineAt: SIMDI.getTime() + sinir })).status, "sent"));
        const sure = performance.now() - basla;
        assert.ok(sure < 3_500, `ikinci okuma kalan süreyle sınırlı: ${Math.round(sure)} ms`);
        for (const e of [FIRMA, SECEN]) assert.deepEqual(gecen(mails, e, [ad]), [[ad]], e);
        assert.match(alan(mails, SECEN)[0].html, /<html lang="en"/);
        assert.equal(ingilizce > 0, denenir);
      } finally {
        kaynak.load = asil;
        mock.timers.setTime(SIMDI.getTime());
      }
    }
  });

  test("sistem uyarısında bir dil düşerse ertesi gün eskisi yalnız almamış olana, yenisi herkese gider", async () => {
    const { sendSystemEmail } = await import("../src/server/jobs/alerts");
    const uyari = [{ key: "deneme:ertesi-gun", title: "Uyarı bir", body: "Ayrıntı" }];
    const ortam = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    const gonder = (gun: number, sonuc: string) => sabah(gun, async () => assert.equal(await sendSystemEmail(uyari, new Date()), sonuc));
    try {
      assert.deepEqual((await duser(true, () => gonder(0, "error"))).map((m) => [m.to.includes(FIRMA), m.to.includes(SECEN)]), [[true, false]]);
      uyari.push({ key: "deneme:ertesi-gun-yeni", title: "Uyarı iki", body: "Ayrıntı" });
      const ertesi = await gonder(1, "sent");
      assert.deepEqual(gecen(ertesi, FIRMA, ["Uyarı bir", "Uyarı iki"]), [["Uyarı iki"]]);
      assert.deepEqual(gecen(ertesi, SECEN, ["Uyarı bir", "Uyarı iki"]), [["Uyarı bir", "Uyarı iki"]]);
    } finally {
      if (ortam === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = ortam;
    }
  });

  test("deneme e-postası ve sistem uyarısı alıcının dilinde", async () => {
    const { sendTestNotification } = await import("../src/server/actions/reminders");
    await girisYap(o, o.users.admin, "tuzla");
    const deneme = await gidenler(async () => {
      const r = await sendTestNotification();
      assert.ok(r.ok, JSON.stringify(r));
    });
    assert.deepEqual([alan(deneme, FIRMA).length, alan(deneme, SECEN).length], [1, 1]);
    assert.match(alan(deneme, FIRMA)[0].html, /<html lang="tr"/);
    ingilizceIleti("deneme", alan(deneme, SECEN)[0]);

    const { sendSystemEmail } = await import("../src/server/jobs/alerts");
    const { DB_QUOTA_ABOUT } = await import("../src/server/notify/digest-template");
    const { quotaMessage } = await import("../src/lib/db-quota");
    const uyari = (dil: "tr" | "en") => [{ key: "db-kota:90:deneme", ...quotaMessage(90, 450 * 1024 * 1024, 512, dil) }];
    // Sistem uyarısı yalnız canlıda gider: ortam değişkeni bu çağrı süresince (istek yine yakalanır)
    const ortam = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    const sistem = await gidenler(async () => assert.equal(await sendSystemEmail(uyari("tr"), SIMDI, DB_QUOTA_ABOUT, uyari), "sent")).finally(() => {
      if (ortam === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = ortam;
    });
    assert.match(alan(sistem, FIRMA)[0].subject, /^L'Affogato · Veritabanı/);
    ingilizceIleti("kota uyarısı", alan(sistem, SECEN)[0]);
  });

  // ---------------------------------------------------------------- Haftalık özet

  test("haftalık özet: yöneticiye kendi dilinde; biri reddedilirse ertesi gün yalnız o dil gider; kayıt ve geçmiş Türkçe", async () => {
    const { runWeeklyStep, sendWeeklySampleTo } = await import("../src/server/weekly/send");
    const ortam = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    const gun = (d: string) => new Date(`${d}T08:10:00+03:00`);
    const kos = (d: string) => {
      mock.timers.setTime(gun(d).getTime());
      return gidenler(() => runWeeklyStep(gun(d), { deadlineAt: Date.now() + 52_000 }));
    };
    const firmanin = (mails: typeof o.giden) => mails.filter((m) => !/^Nairobi: /.test(m.subject));
    const subenin = (mails: typeof o.giden) => mails.filter((m) => /^Nairobi: /.test(m.subject));
    try {
      const pzt = await duser(true, () => kos("2026-11-30"));
      assert.deepEqual(firmanin(pzt).map((m) => m.to.includes(SAHIP)), [true], "Türkçesi gitti, İngilizcesi reddedildi");
      assert.match(firmanin(pzt)[0].subject, /^Haftalık özet: /);
      assert.ok(!firmanin(pzt)[0].to.includes(MAGAZANIN), "işletme geneli özet yalnız işletme geneli onun olana");
      const sali = await kos("2026-12-01");
      const [en, ...baska] = firmanin(sali);
      assert.equal(baska.length, 0);
      assert.deepEqual(en.to, [SECEN], "salı yalnız almamış olan");
      assert.match(en.html, /<html lang="en"/);
      assert.match(en.subject, /^Weekly summary: /);
      assert.match(en.text, /This summary|Open the panel: /);
      // Mağazanın özeti: mağazaya bağlı yönetici ve İngilizce seçen İngilizce, sahip Türkçe
      assert.deepEqual(subenin(pzt).map((m) => m.to.includes(SAHIP)), [true]);
      const [magaza] = subenin(sali);
      assert.deepEqual([...magaza.to].sort(), [MAGAZANIN, SECEN].sort());
      ingilizceIleti("mağazanın haftalık özeti", magaza);
      assert.match(magaza.subject, /^Nairobi: Weekly summary: /);
      assert.deepEqual(await kos("2026-12-02"), [], "hafta kapandı");
      const kayit = await o.db.select({ subject: s.notificationLog.subject, ok: s.notificationLog.ok }).from(s.notificationLog).where(like(s.notificationLog.key, "haftalik%"));
      assert.equal(kayit.length, 2);
      for (const k of kayit) assert.ok(k.ok && /Haftalık özet: /.test(k.subject ?? ""), JSON.stringify(k));
      // Örnek: tıklayanın dilinde, kaydı Türkçe
      const [secen] = await o.db.select().from(s.users).where(eq(s.users.email, SECEN));
      const [ornek] = await gidenler(async () => assert.ok((await sendWeeklySampleTo(secen as never, gun("2026-12-02"))).ok));
      assert.match(ornek.subject, /^Sample · Weekly summary: /);
      const [ornekKaydi] = await o.db.select({ subject: s.notificationLog.subject }).from(s.notificationLog).where(like(s.notificationLog.key, "haftalik-ornek:%"));
      assert.match(ornekKaydi.subject ?? "", /^Örnek · Haftalık özet: /);
    } finally {
      mock.timers.setTime(SIMDI.getTime());
      if (ortam === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = ortam;
    }
  });

  test("haftalık özet: ikinci dilin okuması gönderimin süresini yemez; okunamayan madde Türkçe kalır, iki dil de gider", async () => {
    const { runWeeklyStep } = await import("../src/server/weekly/send");
    const { COLLECTORS } = await import("../src/server/weekly/collect");
    const { WEEKLY_MIN_WINDOW_MS } = await import("../src/lib/weekly/core");
    const ortam = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    try {
      // Türkçe okuma `gecen` kadar sürer (saat ilerler); İngilizce okuma hiç bitmez: yalnız kalan süreyle beklenebilir
      for (const [gun, gecen, denenir] of [["2026-12-07", 3_900, true], ["2026-12-14", 4_600, false]] as const) {
        const an = new Date(`${gun}T08:10:00+03:00`);
        mock.timers.setTime(an.getTime());
        let ingilizce = 0;
        const yavas: (typeof COLLECTORS)[number] = {
          source: "satir",
          timeoutMs: 4_000,
          run: async (ctx) => {
            if (ctx.dil === "tr") return (mock.timers.setTime(an.getTime() + gecen), {});
            ingilizce += 1;
            return new Promise<never>(() => {});
          },
        };
        COLLECTORS.push(yavas);
        const basla = performance.now();
        const mails = await gidenler(async () => assert.equal((await runWeeklyStep(an, { deadlineAt: an.getTime() + WEEKLY_MIN_WINDOW_MS })).status, "sent")).finally(() => COLLECTORS.splice(COLLECTORS.indexOf(yavas), 1));
        const sure = performance.now() - basla;
        assert.ok(sure < 3_000, `ikinci okuma kalan süreyle sınırlı: ${Math.round(sure)} ms`);
        assert.equal(ingilizce > 0, denenir, gun);
        const firmanin = mails.filter((m) => !/^Nairobi: /.test(m.subject));
        assert.deepEqual(firmanin.map((m) => [m.to.includes(SAHIP), m.to.includes(SECEN)]), [[true, false], [false, true]]);
        assert.match(firmanin[1].subject, /^Weekly summary: /);
      }
    } finally {
      mock.timers.setTime(SIMDI.getTime());
      if (ortam === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = ortam;
    }
  });

  // ---------------------------------------------------------------- Telefon bildirimi, vardiya ve kontrol listesi

  test("telefon bildirimi her cihaza sahibinin dilinde, her dil bir kez kurulur; aynı etiket", async () => {
    const { sendPush } = await import("../src/server/push/send");
    const cihazlar = new Map<string, ReturnType<typeof denemeCihazi>>();
    const kisiler = await o.db.select().from(s.users).where(inArray(s.users.email, [SAHIP, MAGAZANIN, SECEN]));
    for (const u of kisiler) {
      const c = denemeCihazi();
      cihazlar.set(u.email, c);
      await o.db.insert(s.pushSubscriptions).values({ userId: u.id, sessionVersion: u.sessionVersion, endpoint: `https://fcm.googleapis.com/fcm/send/${u.id}`, ...c.abonelik });
    }
    const alinan = new Map<string, ReturnType<ReturnType<typeof denemeCihazi>["oku"]>>();
    const once = globalThis.fetch;
    globalThis.fetch = (async (u: string, init?: RequestInit) => {
      const kisi = kisiler.find((k) => String(u).endsWith(`/${k.id}`));
      if (!kisi) return once(u, init);
      alinan.set(kisi.email, cihazlar.get(kisi.email)!.oku(init!.body as Uint8Array));
      return new Response(null, { status: 201 });
    }) as typeof fetch;
    try {
      const kurulan: string[] = [];
      const r = await sendPush("test", (dil) => (kurulan.push(dil), { kind: "test", title: dil === "en" ? "Test notification" : "Deneme bildirimi", body: "", url: "/panel", tag: "t" }), { userIds: kisiler.map((k) => k.id) });
      assert.equal(r.sent, 3);
      assert.deepEqual(kurulan.sort(), ["en", "tr"], "dil başına bir kez");
      assert.deepEqual([SAHIP, MAGAZANIN, SECEN].map((e) => alinan.get(e)!.title), ["Deneme bildirimi", "Test notification", "Test notification"]);
      // Kişisel hatırlatıcının sabah bildirimi: kişinin dilinde, kişiye bir kez
      const { pushReminderSummaries } = await import("../src/server/notify/reminder-push");
      alinan.clear();
      await o.db.insert(s.userReminders).values(kisiler.map((k) => ({ userId: k.id, title: "Call the bank", dueDate: "2026-11-30", anchorDate: "2026-11-30" })));
      assert.equal((await pushReminderSummaries("2026-11-30")).sent, 3);
      assert.equal(alinan.get(SAHIP)!.title, "Bugün 1 hatırlatıcınız var");
      assert.equal(alinan.get(MAGAZANIN)!.title, "You have 1 reminder today");
      assert.equal(alinan.get(SECEN)!.tag, alinan.get(SAHIP)!.tag);
    } finally {
      globalThis.fetch = once;
      await o.db.delete(s.pushSubscriptions);
      await o.db.delete(s.userReminders);
    }
  });

  test("vardiya değişikliği ve kontrol listesi hatırlatması: mağazanın personeli İngilizce, kafeninki Türkçe; kayıt Türkçe, ikinci koşu göndermez", async () => {
    const { sendShiftChangeNotices } = await import("../src/server/vardiya/notify");
    const magaza = await ekle({ email: "magaza-personel@ornek.com", role: "staff", branchId: N });
    const kafe = await ekle({ email: "kafe-personel@ornek.com", role: "staff", branchId: "tuzla" });
    const w = { kind: "work" as const, start: 600, end: 1080, startMin: 600, endMin: 1080 };
    const mails = await gidenler(async () => {
      const r = await sendShiftChangeNotices(o.db, [magaza, kafe].map((userId) => ({ userId, date: "2026-12-01", before: null, after: w }) as never), { id: N, name: "Nairobi" });
      assert.equal(r.emailed, 2, JSON.stringify(r));
    });
    const [en, tr] = ["magaza-personel@ornek.com", "kafe-personel@ornek.com"].map((e) => mails.find((m) => m.to.includes(e))!);
    ingilizceIleti("vardiya", en, ["magaza-personel"]);
    assert.match(en.subject, /^Your shifts have changed/);
    assert.match(tr.subject, /^Vardiyanız değişti/);
    assert.match(tr.html, /<html lang="tr"/);

    const { runChecklistAlerts } = await import("../src/server/notify/checklist-alerts");
    const sablonlar = await o.db
      .insert(s.checklistTemplates)
      .values([N, "tuzla"].map((branchId) => ({ name: `Opening ${branchId}`, branchId, opensAt: "08:00", dueAt: "09:30", activeFrom: new Date("2026-11-01T00:00:00Z") })))
      .returning();
    await o.db.insert(s.checklistItems).values(sablonlar.map((t) => ({ templateId: t.id, label: "Lights on" })));
    const an = new Date("2026-11-24T10:05:00+03:00");
    mock.timers.setTime(an.getTime());
    try {
      const liste = (await gidenler(() => runChecklistAlerts(an))).filter((m) => /Opening/.test(m.subject));
      const personel = (e: string) => liste.filter((m) => m.to.includes(e));
      assert.equal(personel("magaza-personel@ornek.com").length, 1, liste.map((m) => `${m.to}: ${m.subject}`).join("\n"));
      ingilizceIleti("kontrol listesi", personel("magaza-personel@ornek.com")[0]);
      assert.match(personel("magaza-personel@ornek.com")[0].subject, /^Opening nairobi checklist is late/);
      assert.match(personel("kafe-personel@ornek.com")[0].subject, /^Opening tuzla listesi gecikti/);
      const kayit = await o.db.select({ subject: s.notificationLog.subject }).from(s.notificationLog).where(like(s.notificationLog.key, "kontrol-eposta:%"));
      for (const k of kayit) assert.doesNotMatch(k.subject ?? "", /is late|is due/);
      assert.deepEqual(await gidenler(() => runChecklistAlerts(an)), [], "ikinci koşu");
    } finally {
      mock.timers.setTime(SIMDI.getTime());
    }
  });
});
