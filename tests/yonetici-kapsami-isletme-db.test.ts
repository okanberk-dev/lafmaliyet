// Yöneticinin şube kapsamı: kasa, günlük işletme, kontrol listeleri ve fotoğraflar (docs/ROLLER.md › Şubelerle sınırlı yönetici),
// gerçek Postgres'te. Her şubede aynı kayıtlar "IZ-<şube>" metniyle durur:
// - okuma: yükleyicilerin çıktısında kişinin şubeleri dışındaki iz yok; bütün şubeleri gören yönetici hepsini görür;
// - kimlik: öbür şubenin kaydı kimliğiyle her eylemde reddedilir, metin şube adı taşımaz, kayıt değişmez; kendi şubesinde aynı
//   eylem geçer;
// - bütün şubelere uygulanan kayıt (şubesiz kapalı gün, ortak kontrol listesi) okunur, yazılmaz;
// - kişi seçicileri (kasayı sayan, kime, vardiya) başka işletmenin hesabını göstermez.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-isletme-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { addDays } from "../src/lib/reminders";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_isletme_${process.pid}`;
const ASIL = "asil@ornek.com";
const SECRET = randomBytes(32).toString("hex");
const PAROLA = randomBytes(12).toString("hex");
const { KAYIT, YAZIM, GENEL } = KAPSAM_METINLERI.tr;

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

type Key = "ana" | "genel" | "n" | "t" | "l" | "mudur" | "personel" | "kenya";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager" | "staff"; branchId: string | null; branchScoped: boolean }> = {
  ana: { name: "Asıl Kişi", email: ASIL, role: "admin", branchId: null, branchScoped: false },
  genel: { name: "Genel Kişi", email: "genel@ornek.com", role: "admin", branchId: null, branchScoped: false },
  // Bütün Türk lirası şubeleri (işletme geneli de onun)
  n: { name: "Nehir Kişi", email: "n@ornek.com", role: "admin", branchId: null, branchScoped: true },
  // Tek kafe şubesi
  t: { name: "Tek Kişi", email: "t@ornek.com", role: "admin", branchId: null, branchScoped: true },
  // Tek yurt dışı şubesi
  l: { name: "Lale Kişi", email: "l@ornek.com", role: "admin", branchId: null, branchScoped: true },
  mudur: { name: "Mert Kişi", email: "mert@ornek.com", role: "manager", branchId: "tuzla", branchScoped: false },
  personel: { name: "Pelin Kişi", email: "pelin@ornek.com", role: "staff", branchId: "marina", branchScoped: false },
  kenya: { name: "Kamau Kişi", email: "kamau@ornek.com", role: "staff", branchId: "nairobi", branchScoped: false },
};
const SUBELER = ["tuzla", "marina", "nairobi"] as const;
type Sube = (typeof SUBELER)[number];
const GORUR: Record<"n" | "t" | "l", readonly Sube[]> = { n: ["tuzla", "marina"], t: ["tuzla"], l: ["nairobi"] };

describe("Yöneticinin şube kapsamı: kasa, günlük işletme, kontrol listeleri, fotoğraflar", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;
  const bugun = businessDate();
  const dun = addDays(bugun, -1);
  const kayit = {} as Record<Sube, { rapor: number; cikan: number; zayi: number; istek: number; liste: number; madde: number; ortakRun: number; kasaFoto: number; listeFoto: number; fis: number; kapali: number }>;
  let ortak = { liste: 0, madde: 0, kapali: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", sortOrder: 4, currency: "KES", country: "KE", businessType: "perakende", active: true });
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PAROLA);
    for (const k of Object.keys(BASE) as Key[]) {
      const [row] = await db.insert(s.users).values({ ...BASE[k], passwordHash: hash }).returning({ id: s.users.id });
      ids[k] = row.id;
    }
    await db.insert(s.userBranchScopes).values([...["online", "tuzla", "marina"].map((branchId) => ({ userId: ids.n, branchId })), { userId: ids.t, branchId: "tuzla" }, { userId: ids.l, branchId: "nairobi" }]);
    await db.delete(s.checklistTemplates);
    const madde = async (templateId: number, label: string) => (await db.insert(s.checklistItems).values({ templateId, label, type: "check" }).returning({ id: s.checklistItems.id }))[0].id;
    const acik = new Date("2026-01-01T00:00:00Z");
    const liste = async (name: string, branchId: string | null) => {
      const [t] = await db.insert(s.checklistTemplates).values({ name, branchId, opensAt: "05:00", dueAt: "23:00", activeFrom: acik }).returning({ id: s.checklistTemplates.id });
      return { liste: t.id, madde: await madde(t.id, `${name} maddesi`) };
    };
    ortak = { ...ortak, ...(await liste("Ortak liste", null)) };
    const foto = async (kind: "kasa-z" | "kontrol" | "fis", ad: string) =>
      (await db.insert(s.photos).values({ kind, storageKey: `deneme/${ad}`, contentType: "image/jpeg", sizeBytes: 10, createdBy: ids.personel, linkedAt: new Date() }).returning({ id: s.photos.id }))[0].id;
    for (const b of SUBELER) {
      const iz = `IZ-${b}`;
      // Üç gün üst üste "Tükendi": içgörülerin sık tükenen ürünü (yalnız kendi şubesinin yöneticisine)
      await db.insert(s.activityLog).values([1, 2, 3].map((n) => ({ at: new Date(`${addDays(bugun, -n)}T12:00:00+03:00`), userId: ids.genel, userName: "Genel", action: "Tükendi", detail: `${iz} kek (M) · laffogato.net, uygulama ve QR menü`, branchId: b })));
      const [rapor] = await db.insert(s.cashReports).values({ date: dun, branchId: b, zTotal: 100, cash: 100, countedCash: 100, handedOver: 10, handedTo: iz, note: iz, submittedByName: iz, countedByName: iz, revision: 1 }).returning({ id: s.cashReports.id });
      const kasaFoto = await foto("kasa-z", `${b}-z`);
      await db.insert(s.cashReportPhotos).values({ reportId: rapor.id, photoId: kasaFoto, kind: "kasa-z" });
      const fis = await foto("fis", `${b}-fis`);
      const [cikan] = await db.insert(s.cashOuts).values({ date: dun, branchId: b, amount: 5, description: iz, createdByName: iz, photoId: fis }).returning({ id: s.cashOuts.id });
      const [zayi] = await db.insert(s.wasteEntries).values({ date: dun, branchId: b, kind: "zayi", name: iz, qty: 1, unit: "adet", createdByName: iz }).returning({ id: s.wasteEntries.id });
      const gun = addDays(bugun, -5);
      const [istek] = await db
        .insert(s.staffRequests)
        .values({ kind: "kapali-gun", subject: b === "tuzla" ? `gun:${gun}` : `gun:${gun}:${b}`, day: gun, title: iz, payload: { date: gun, reason: iz, branchId: b }, requestedByName: iz })
        .returning({ id: s.staffRequests.id });
      // Karara bağlanmış istek (Son kararlar)
      await db.insert(s.staffRequests).values({ kind: "kapali-gun", subject: `gun:${addDays(bugun, -6)}:${b}`, day: addDays(bugun, -6), title: `${iz} karar`, payload: { date: addDays(bugun, -6), reason: iz, branchId: b }, requestedByName: iz, status: "rejected", reviewedAt: new Date(), reviewedByName: iz });
      const l = await liste(`${iz} liste`, b);
      const kontrol = async (templateId: number, itemId: number, photoId: number | null) => {
        const [run] = await db.insert(s.checklistRuns).values({ templateId, date: bugun, branchId: b, name: `${iz} kayıt`, opensAt: "05:00", dueAt: "23:00", items: [{ id: itemId, label: `${iz} madde`, type: photoId ? "photo" : "check", section: null, hint: null, required: true, unit: null, min: null, max: null }] as never }).returning({ id: s.checklistRuns.id });
        await db.insert(s.checklistAnswers).values({ runId: run.id, itemId, note: iz, answeredByName: iz, photoId, photoAt: photoId ? new Date() : null });
        return run.id;
      };
      const listeFoto = await foto("kontrol", `${b}-k`);
      await kontrol(l.liste, l.madde, listeFoto);
      const ortakRun = await kontrol(ortak.liste, ortak.madde, null);
      await db.insert(s.shifts).values({ date: bugun, branchId: b, personRef: `n:${iz}`, personName: iz, kind: "work", startMin: 600, endMin: 900 });
      const [kapali] = await db.insert(s.specialDays).values({ dateFrom: addDays(bugun, 20), dateTo: addDays(bugun, 20), kind: "kapali", title: iz, effect: -1, branchId: b, createdByName: iz }).returning({ id: s.specialDays.id });
      kayit[b] = { rapor: rapor.id, cikan: cikan.id, zayi: zayi.id, istek: istek.id, liste: l.liste, madde: l.madde, ortakRun, kasaFoto, listeFoto, fis, kapali: kapali.id };
    }
    ortak.kapali = (await db.insert(s.specialDays).values({ dateFrom: addDays(bugun, 30), dateTo: addDays(bugun, 30), kind: "kapali", title: "Bayram", effect: -1, branchId: null, createdByName: "x" }).returning({ id: s.specialDays.id }))[0].id;
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const signIn = async (k: Key, cerez: string | null = null) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
    if (cerez !== null) jar.set(BRANCH_COOKIE, cerez);
    reqHeaders = new Headers({ "next-action": "test" });
  };
  /** Sayfa ya da rota gibi: tutucu kurulmuş, kapı geçilmiş */
  const olarak = async <T>(k: Key, cerez: string | null, fn: (me: import("../src/server/auth/dal").CurrentUser) => Promise<T>): Promise<T> => {
    await signIn(k, cerez);
    return tutucu.kisiDeposu.run({}, async () => fn(await dal.requireUser("sube")));
  };
  const cikanSatiri = (x: Record<string, unknown>) =>
    ({ id: null, date: dun, kind: "harcama", store: null, receiptDate: null, receiptNo: null, vat: null, docType: "yok", categoryId: null, toExpenses: false, photoId: null, ...x }) as never;
  type Sonuc = { ok: true; data: unknown } | { ok: false; error: string };
  /** Eylem reddedilir: metin beklenen (verildiyse), öbür şubenin adı ya da izi yok */
  const ret = async (p: Promise<unknown>, beklenen: string | null, ne: string) => {
    const r = (await p) as Sonuc;
    assert.equal(r.ok, false, ne);
    if (r.ok) return;
    if (beklenen !== null) assert.equal(r.error, beklenen, ne);
    assert.doesNotMatch(r.error, /IZ-|nairobi|marina/i, `${ne}: metin şubeyi söylemez`);
  };
  const gecer = async (p: Promise<unknown>, ne: string) => {
    const r = (await p) as Sonuc;
    assert.ok(r.ok, `${ne}: ${r.ok ? "" : r.error}`);
    return r.data;
  };

  test("okuma: her yükleyicide yalnız kişinin şubelerinin izi; genel yönetici hepsini görür; seçim ve argüman kapsamı aşmaz", async () => {
    const [cash, cashReq, handover, checklists, branchReq, core, vardiya, waste, today, day] = await Promise.all([
      import("../src/server/data/cash-reports"),
      import("../src/server/data/cash-requests"),
      import("../src/server/data/handover-ledger"),
      import("../src/server/data/checklists"),
      import("../src/server/staff-requests/branch"),
      import("../src/server/staff-requests/core"),
      import("../src/server/vardiya/store"),
      import("../src/server/data/waste"),
      import("../src/server/data/today"),
      import("../src/server/data/branch-day"),
    ]);
    const kapsam = await import("../src/server/branch-scope");
    const outs = await import("../src/server/data/cash-outs");
    const icgoru = await import("../src/server/data/icgoruler");
    const { loadModel } = await import("../src/server/data/dataset");
    const YUKLEYICILER: Record<string, (me: import("../src/server/auth/dal").CurrentUser) => Promise<unknown>> = {
      "kasa raporları": () => cash.cashReportsBetween(dun, bugun),
      "kasa raporları, Tümü verilerek": () => kapsam.withBranchScope(ALL_BRANCHES, () => cash.cashReportsBetween(dun, bugun)),
      "kasadan çıkanlar": () => outs.cashOutsBetween(dun, bugun),
      "teslim defteri": () => handover.handoverLedger(dun.slice(0, 7)),
      "Onaylar kartları": async () => cashReq.loadCashRequestQueue(undefined, await kapsam.currentBranchScope()),
      "Onaylar kartları, varsayılan kapsamla": () => cashReq.loadCashRequestQueue(),
      "Son kararlar": async () => branchReq.requestsInScope(db, await core.recentDecisions(db, 30, new Date(), 200), await kapsam.currentBranchScope()),
      "kontrol listeleri": () => checklists.loadChecklistDay(bugun, "admin"),
      "kontrol geçmişi": () => checklists.loadChecklistHistory(dun, bugun, "admin"),
      "liste şablonları": () => checklists.loadChecklistTemplates({ scoped: true }),
      "bugünün vardiyası": () => vardiya.todayShifts(),
      "zayi": () => waste.wasteEntriesBetween(dun, bugun),
      "Bugün": (me) => today.loadToday(me),
      "şubelerin günü": () => day.loadBranchDay(),
      "içgörüler": () => icgoru.loadIcgoruler(),
      "içgörüler, hesap motoruyla": async () => icgoru.loadIcgoruler({ model: await loadModel(), priceAlerts: { impacts: [] } as never }),
    };
    for (const [ad, yukle] of Object.entries(YUKLEYICILER)) {
      const genel = JSON.stringify(await olarak("genel", ALL_BRANCHES, yukle));
      for (const k of ["n", "t", "l"] as const)
        for (const cerez of [null, ALL_BRANCHES, "nairobi", "marina"]) {
          const metin = JSON.stringify(await olarak(k, cerez, yukle)) ?? "";
          for (const b of SUBELER)
            if (!GORUR[k].includes(b)) {
              assert.doesNotMatch(metin, new RegExp(`IZ-${b}|"${b}"`), `${ad}: ${k} (${cerez}) ${b} görünmez`);
              assert.doesNotMatch(metin, b === "nairobi" ? /Nairobi/ : b === "marina" ? /Marina/ : /Tuzla/, `${ad}: ${k} (${cerez}) ${b} adı`);
            }
          // Kendi şubesinin izi gelir (genelde gelen yükleyicide)
          const kendi = cerez && GORUR[k].includes(cerez as Sube) ? (cerez as Sube) : GORUR[k][0];
          if (genel.includes(`IZ-${kendi}`)) assert.match(metin, new RegExp(`IZ-${kendi}`), `${ad}: ${k} (${cerez}) kendi izi`);
        }
    }
  });

  test("Bugün ve sayaçlar: işletme geneli olgular yalnız işletme geneli onunsa; öbür şubede bekleyen istek sayıyla da söylenmez", async () => {
    const { loadToday } = await import("../src/server/data/today");
    const b = await import("../src/server/staff-requests/branch");
    const olgu = async (k: Key) => (await olarak(k, null, loadToday)).facts;
    assert.equal((await olgu("t")).unpriced ?? null, null);
    assert.equal((await olgu("l")).unlinked ?? null, null);
    assert.notEqual((await olgu("n")).unpriced ?? null, null, "N: hammaddeler işletme geneli onun");
    const say = (k: Key, sube: string | null) => olarak(k, sube, async () => {
      const scope = await (await import("../src/server/branch-scope")).currentBranchScope();
      return [(await b.pendingByKindInScope(db, scope)).reduce((n, x) => n + x.count, 0), await b.pendingOutOfScope(db, scope)];
    });
    assert.deepEqual(await say("genel", ALL_BRANCHES), [3, 0]);
    assert.deepEqual(await say("genel", "tuzla"), [1, 2]);
    assert.deepEqual(await say("n", null), [2, 0]);
    assert.deepEqual(await say("n", "tuzla"), [1, 1], "yalnız kendi öbür şubesi");
    assert.deepEqual(await say("t", null), [1, 0]);
    assert.deepEqual(await say("l", null), [1, 0]);
    // Şubesi bilinmeyen istek: yalnız işletme geneli onunsa
    const [x] = await db.insert(s.staffRequests).values({ kind: "zayi-sil", subject: "zayi:999999", day: dun, title: "Bilinmeyen", payload: { entryId: 999999 }, requestedByName: "?" }).returning({ id: s.staffRequests.id });
    assert.equal((await say("n", null))[0], 3);
    assert.equal((await say("t", null))[0], 1);
    assert.equal((await say("l", null))[0], 1);
    assert.equal(await olarak("t", null, (me) => b.reviewBranchRefusal(db, me, x.id)), KAYIT);
    assert.equal(await olarak("n", null, (me) => b.reviewBranchRefusal(db, me, x.id)), null);
    await db.delete(s.staffRequests).where(eq(s.staffRequests.id, x.id));
  });

  test("kimlik: öbür şubenin kasa, zayi, istek ve ayar kaydı reddedilir ve değişmez", async () => {
    const rapor = await import("../src/server/actions/cash-report");
    const cikan = await import("../src/server/actions/cash-outs");
    const zayi = await import("../src/server/actions/waste");
    const gun = await import("../src/server/actions/closed-days");
    const alim = await import("../src/server/actions/cash-out-invoices");
    const sil = await import("../src/server/actions/waste-requests");
    for (const [k, dis] of [["n", "nairobi"], ["t", "marina"], ["l", "tuzla"]] as const) {
      await signIn(k);
      const o = kayit[dis];
      await ret(rapor.deleteCashReport(o.rapor), KAYIT, `${k} rapor sil`);
      await ret(rapor.resendCashReportEmail(o.rapor), KAYIT, `${k} rapor e-postası`);
      await ret(rapor.clearOkcCumulative(o.rapor), KAYIT, `${k} kümülatif`);
      await ret(rapor.setAsilposBankPos({ date: dun, branchId: dis, amount: 1 }), KAYIT, `${k} banka`);
      await ret(rapor.updateCashSettings({ branchId: dis, recipients: "x@ornek.com", emailEnabled: true }), KAYIT, `${k} alıcılar`);
      await ret(rapor.sendCashTestEmail(dis), KAYIT, `${k} deneme`);
      await ret(rapor.cashReportWhatsapp(dun, dis), YAZIM, `${k} metin`);
      await ret(cikan.deleteCashOut(o.cikan), KAYIT, `${k} çıkan sil`);
      await ret(cikan.saveCashOut(cikanSatiri({ id: o.cikan, amount: 9, description: "yeni", docType: "yok" })), KAYIT, `${k} çıkan düzelt`);
      await ret(cikan.saveCashOut(cikanSatiri({ id: null, amount: 9, description: "yeni", docType: "yok", branchId: dis })), YAZIM, `${k} çıkan ekle`);
      await ret(alim.writeCashOutInvoiceExpense({ id: o.cikan, categoryId: 1 }), KAYIT, `${k} faturalı alım`);
      await ret(alim.dismissCashOutInvoices({ ids: [o.cikan] }), KAYIT, `${k} listeden çıkar`);
      await ret(alim.dismissCashOutInvoices({ ids: [o.cikan], undo: true }), KAYIT, `${k} listeye döndür`);
      await ret(zayi.deleteWasteEntry(o.zayi), KAYIT, `${k} zayi sil`);
      await ret(gun.reviewClosedDay({ id: o.istek, seenVersion: 1, decision: "approve", note: null }), KAYIT, `${k} istek onayı`);
      await ret(sil.reviewWasteRequest({ id: o.istek, seenVersion: 1, decision: "reject", note: null }), KAYIT, `${k} zayi kararı`);
      await ret(gun.markClosedDay({ date: addDays(bugun, -7), note: null, branchId: dis }), YAZIM, `${k} kapalı işaretle`);
      // Çerez başka şubeyi gösterse de yazım kişinin şubesine iner
      jar.set(BRANCH_COOKIE, dis);
      await ret(rapor.deleteCashReport(o.rapor), KAYIT, `${k} çerezle`);
    }
    for (const b of SUBELER) {
      const o = kayit[b];
      assert.equal((await db.select().from(s.cashReports).where(eq(s.cashReports.id, o.rapor))).length, 1);
      assert.equal((await db.select().from(s.cashOuts).where(eq(s.cashOuts.id, o.cikan)))[0].description, `IZ-${b}`);
      assert.equal((await db.select().from(s.wasteEntries).where(eq(s.wasteEntries.id, o.zayi))).length, 1);
      assert.equal((await db.select().from(s.staffRequests).where(eq(s.staffRequests.id, o.istek)))[0].status, "pending");
    }
  });

  test("başka şubenin de kullandığı ayar: o şube onun değilse yazılmaz ve hiçbir şey değişmez; ayrılınca ya da şube onunsa yazılır", async () => {
    const rapor = await import("../src/server/actions/cash-report");
    const ayar = await import("../src/server/actions/branch-settings");
    const { loadCashSettings } = await import("../src/server/data/cash-reports");
    const alicilar = async () => [(await loadCashSettings("tuzla", db)).recipients, (await loadCashSettings("marina", db)).recipients];
    const yaz = (email: string) => rapor.updateCashSettings({ branchId: "tuzla", recipients: email, emailEnabled: true });
    try {
      await signIn("genel");
      await gecer(yaz("ilk@ornek.com"), "genel yönetici yazar");
      // Örtük bağ (Marina'nın satırı yok), sonra elle bağ
      for (const elle of [false, true]) {
        if (elle) await db.insert(s.branchSettings).values({ branchId: "marina", grp: "kasa.rapor", value: {}, sameAs: "tuzla", updatedBy: "Deneme" });
        await signIn("t");
        await ret(yaz("t@ornek.com"), GENEL, elle ? "elle bağ" : "örtük bağ");
        await ret(ayar.saveBranchCalendar({ branchId: "tuzla", openDays: 20, eveningHour: 20 }), GENEL, "çalışma takvimi");
        assert.deepEqual(await alicilar(), [["ilk@ornek.com"], ["ilk@ornek.com"]]);
      }
      // Yalnız kendi şubesinin okuduğu alan (çalışan listesi) yazılır
      await gecer(rapor.updateCashSettings({ branchId: "tuzla", staffRecipients: "garson@ornek.com" }), "çalışan listesi");
      await signIn("n");
      await gecer(yaz("n@ornek.com"), "iki şube de onunsa yazar");
      assert.deepEqual(await alicilar(), [["n@ornek.com"], ["n@ornek.com"]]);
      await gecer(ayar.setBranchSettingLink({ branchId: "marina", group: "kasa.rapor", sameAs: null }), "Marina ayrılır");
      await signIn("t");
      await gecer(yaz("t@ornek.com"), "Marina ayrılınca yazar");
      assert.deepEqual(await alicilar(), [["t@ornek.com"], ["n@ornek.com"]]);
    } finally {
      await db.delete(s.branchSettings).where(inArray(s.branchSettings.grp, ["kasa.rapor", "kasa.calisan", "isletme.takvim"]));
    }
  });

  test("kendi şubesinde tam yönetici: kasadan çıkan, zayi, kapalı gün, alıcılar", async () => {
    const rapor = await import("../src/server/actions/cash-report");
    const cikan = await import("../src/server/actions/cash-outs");
    const gun = await import("../src/server/actions/special-days");
    // Marina kendi alıcılarını kullanır (yoksa Tuzla'nın alıcıları onu da değiştirirdi)
    await db.insert(s.branchSettings).values({ branchId: "marina", grp: "kasa.rapor", value: { recipients: ["marina@ornek.com"], emailEnabled: true }, updatedBy: "Deneme" });
    await signIn("t");
    await gecer(rapor.updateCashSettings({ branchId: "tuzla", recipients: "t@ornek.com", emailEnabled: true }), "alıcılar");
    const yeni = (await gecer(cikan.saveCashOut(cikanSatiri({ id: null, amount: 7, description: "IZ-tuzla ek", docType: "yok" })), "çıkan")) as { id: number };
    assert.equal((await db.select().from(s.cashOuts).where(eq(s.cashOuts.id, yeni.id)))[0].branchId, "tuzla");
    const silinen = (await gecer(cikan.deleteCashOut(yeni.id), "çıkan sil")) as { undo: string };
    await gecer(cikan.restoreCashOut(silinen.undo), "geri al");
    const g = (await gecer(gun.saveClosedDayAhead({ dateFrom: addDays(bugun, 40), dateTo: null, note: null }), "ileri kapalı")) as { id: number };
    assert.equal((await db.select().from(s.specialDays).where(eq(s.specialDays.id, g.id)))[0].branchId, "tuzla");
    await gecer(gun.deleteClosedDayAhead(g.id), "ileri kapalı sil");
  });

  test("bütün şubelere uygulanan kayıt (G): şubesiz kapalı gün ve ortak liste okunur, yazılmaz; genel yöneticide geçer", async () => {
    const gun = await import("../src/server/actions/special-days");
    const liste = await import("../src/server/actions/checklists");
    const kapali = await import("../src/server/closed-days");
    const sablon = (branchId: string | null, name: string) => ({ name, description: null, opensAt: "08:00", dueAt: "11:00", weekdays: [1, 2, 3], staffAllowed: true, active: true, branchId });
    const ozel = { kind: "kapali" as const, title: "Kapalı", dateFrom: addDays(bugun, 50), dateTo: null, effect: 0 as const, note: null };
    for (const k of ["n", "t", "l"] as const) {
      await signIn(k);
      const kendi = GORUR[k][0];
      const dis = SUBELER.find((b) => !GORUR[k].includes(b))!;
      await ret(gun.deleteClosedDayAhead(ortak.kapali), GENEL, `${k} ortak gün sil`);
      await ret(gun.deleteSpecialDay(ortak.kapali), GENEL, `${k} ortak gün sil (özel)`);
      await ret(gun.saveSpecialDay({ ...ozel, branchId: null }), GENEL, `${k} ortak gün ekle`);
      await ret(gun.saveSpecialDay({ ...ozel, id: kayit[kendi].kapali, branchId: null }), GENEL, `${k} şubelinin ortak yapılması`);
      await ret(gun.saveSpecialDay({ ...ozel, id: kayit[dis].kapali, branchId: kendi }), KAYIT, `${k} öbür şubenin günü`);
      await ret(gun.deleteClosedDayAhead(kayit[dis].kapali), KAYIT, `${k} öbür şubenin günü sil`);
      await ret(liste.createChecklistTemplate(sablon(null, `${k} ortak`)), GENEL, `${k} ortak liste`);
      await ret(liste.createChecklistTemplate(sablon(dis, `${k} öbür`)), KAYIT, `${k} öbür şubeye liste`);
      await ret(liste.updateChecklistTemplate(ortak.liste, sablon(null, "Ortak liste")), GENEL, `${k} ortak düzenle`);
      await ret(liste.updateChecklistTemplate(kayit[kendi].liste, sablon(null, `IZ-${kendi} liste`)), GENEL, `${k} listeyi ortak yap`);
      await ret(liste.updateChecklistTemplate(kayit[dis].liste, sablon(kendi, "x")), KAYIT, `${k} öbürünü al`);
      await ret(liste.setChecklistTemplateActive(ortak.liste, false), GENEL, `${k} ortak pasif`);
      await ret(liste.deleteChecklistTemplate(ortak.liste), GENEL, `${k} ortak sil`);
      await ret(liste.deleteChecklistTemplate(kayit[dis].liste), KAYIT, `${k} öbür sil`);
      await ret(liste.saveChecklistItem(ortak.liste, { label: "x", type: "check", section: null, hint: null, required: true, unit: null, min: null, max: null }), GENEL, `${k} ortak madde`);
      await ret(liste.setChecklistItemActive(ortak.madde, false), GENEL, `${k} ortak madde kaldır`);
      await ret(liste.moveChecklistItem(kayit[dis].madde, "up"), KAYIT, `${k} öbür madde`);
      const y = (await gecer(liste.createChecklistTemplate(sablon(kendi, `${k} kendi`)), `${k} kendi listesi`)) as { id: number };
      await gecer(liste.setChecklistTemplateActive(y.id, false), `${k} kendi listesi pasif`);
      await gecer(liste.deleteChecklistTemplate(y.id), `${k} kendi listesi sil`);
    }
    assert.equal((await db.select().from(s.specialDays).where(eq(s.specialDays.id, ortak.kapali))).length, 1);
    assert.deepEqual(await kapali.closedDaysBetween(addDays(bugun, 45), addDays(bugun, 60), db, "nairobi"), []);
    assert.equal((await db.select().from(s.checklistTemplates).where(eq(s.checklistTemplates.id, ortak.liste)))[0].active, true);
    await signIn("genel");
    const g = (await gecer(gun.saveSpecialDay({ ...ozel, branchId: null }), "genel ortak gün")) as { id: number };
    await gecer(gun.deleteSpecialDay(g.id), "genel ortak gün sil");
    // Bütün şubelerin tek günlük işaretini raporla bölmek de bütün şubelere yazar: işlem geri alınır, işaret kalır
    const [tek] = await db.insert(s.specialDays).values({ dateFrom: addDays(bugun, -9), dateTo: addDays(bugun, -9), kind: "kapali", title: "Ortak", effect: -1, branchId: null, createdByName: "x" }).returning({ id: s.specialDays.id });
    const bol = (k: Key) => olarak(k, null, () => db.transaction((tx) => kapali.onReportSaved(tx, addDays(bugun, -9), new Date(), "tuzla")));
    await assert.rejects(bol("n"), (e: Error) => e.message === GENEL);
    assert.equal((await db.select().from(s.specialDays).where(eq(s.specialDays.id, tek.id))).length, 1);
    await bol("genel");
    assert.equal((await db.select().from(s.specialDays).where(eq(s.specialDays.id, tek.id))).length, 0);
    await db.delete(s.specialDays).where(eq(s.specialDays.dateFrom, addDays(bugun, -9)));
  });

  test("kontrol listesi: öbür şubenin listesi ve ortak listenin oradaki kaydı doldurulmaz, sayfası yok; kendi kafesinde dolar, mağazada yok", async () => {
    const { answerChecklistItem } = await import("../src/server/actions/checklists");
    const veri = await import("../src/server/data/checklists");
    const { OTHER_BRANCH_TEXT } = await import("../src/lib/checklists");
    for (const [k, dis] of [["n", "nairobi"], ["t", "marina"], ["l", "tuzla"]] as const) {
      await signIn(k, GORUR[k][0]);
      await ret(answerChecklistItem({ templateId: kayit[dis].liste, date: bugun, itemId: kayit[dis].madde, op: "clear" }), KAYIT, `${k} şubeli liste`);
      await ret(answerChecklistItem({ templateId: ortak.liste, date: bugun, itemId: ortak.madde, op: "issue", note: "x", branch: dis }), YAZIM, `${k} ortak listenin öbür kaydı`);
      await olarak(k, GORUR[k][0], async (me) => {
        await assert.rejects(veri.checkPhotoTarget(me, { templateId: kayit[dis].liste, date: bugun, itemId: kayit[dis].madde }, new Date()), (e: Error) => e.message === KAYIT);
        assert.equal(await veri.checklistRunBranch(dis), k === "l" ? null : GORUR[k][0], "?sube= yok sayılır; mağazada ortak liste yok");
      });
      const kendi = answerChecklistItem({ templateId: ortak.liste, date: bugun, itemId: ortak.madde, op: "ok", branch: GORUR[k][0] });
      // Bütün şubelerin listesi kafelerindir: mağazanın yöneticisi de doldurmaz (docs/KONTROL-LISTELERI.md › Şubeler)
      if (k === "l") await ret(kendi, OTHER_BRANCH_TEXT, "ortak liste mağazada");
      else await gecer(kendi, `${k} ortak liste kendi şubesinde`);
    }
    const [a] = await db.select().from(s.checklistAnswers).where(eq(s.checklistAnswers.runId, kayit.nairobi.ortakRun));
    assert.equal(a.answeredByName, "IZ-nairobi", "mağazanın eski ortak kaydı değişmedi");
  });

  test("fotoğraf: kasa, fiş ve kontrol fotoğrafı yalnız kaydın şubesi onunsa görünür ve silinir; uç 403 verir", async () => {
    const { canViewPhoto } = await import("../src/server/storage/photo-access");
    const { getPhoto } = await import("../src/server/storage/photos");
    const { deleteStoredPhoto } = await import("../src/server/actions/photos");
    const uc = await import("../src/app/api/foto/[id]/route");
    const { NextRequest } = await import("next/server");
    for (const k of ["n", "t", "l", "genel", "mudur"] as const)
      for (const b of SUBELER)
        for (const alan of ["kasaFoto", "fis", "listeFoto"] as const) {
          const id = kayit[b][alan];
          const acik = k === "genel" || (k === "mudur" ? b === "tuzla" : GORUR[k].includes(b));
          assert.equal(await olarak(k, null, async (me) => canViewPhoto(me, (await getPhoto(id))!)), acik, `${k} ${b} ${alan}`);
        }
    await signIn("n");
    const yanit = await uc.GET(new NextRequest(`http://localhost/api/foto/${kayit.nairobi.listeFoto}`), { params: Promise.resolve({ id: String(kayit.nairobi.listeFoto) }) });
    assert.equal(yanit.status, 403);
    assert.doesNotMatch(await yanit.text(), /nairobi|IZ-/i);
    await ret(deleteStoredPhoto(kayit.nairobi.kasaFoto), KAYIT, "n öbür şubenin fotoğrafı");
    assert.equal((await db.select().from(s.photos).where(eq(s.photos.id, kayit.nairobi.kasaFoto))).length, 1);
    // Bağsız fotoğraf: yalnız yükleyen; başkasınınkini kaydına bağlayamaz
    const [f] = await db.insert(s.photos).values({ kind: "fis", storageKey: "deneme/bagsiz", contentType: "image/jpeg", sizeBytes: 1, createdBy: ids.kenya }).returning();
    assert.equal(await olarak("n", null, (me) => canViewPhoto(me, f as never)), false);
    assert.equal(await olarak("genel", null, (me) => canViewPhoto(me, f as never)), true);
    const { saveCashOut } = await import("../src/server/actions/cash-outs");
    await signIn("n");
    await ret(saveCashOut(cikanSatiri({ id: null, amount: 3, description: "x", docType: "fis", photoId: f.id, branchId: "tuzla" })), null, "başkasının fotoğrafı");
  });

  test("kişi seçicileri: başka işletmenin hesabı çıkmaz; kimlikle de yazılmaz; genel yönetici ve müdürde liste bugünkü gibi", async () => {
    const { cashCounters, handoverAdmins } = await import("../src/server/data/cash-reports");
    const v = await import("../src/server/vardiya/store");
    const ad = (xs: { name: string }[]) => xs.map((x) => x.name.split(" ")[0]).sort();
    assert.deepEqual(ad(await olarak("l", null, () => cashCounters("nairobi"))), ["Kamau", "Lale"]);
    assert.deepEqual(ad(await olarak("l", null, () => cashCounters())), ["Kamau", "Lale"], "kasası verilmeyen kart");
    assert.deepEqual(ad(await olarak("n", null, () => cashCounters("marina"))), ["Nehir", "Pelin"]);
    assert.deepEqual(ad(await olarak("n", null, () => handoverAdmins("tuzla"))), ["Nehir", "Tek"]);
    assert.deepEqual(ad(await olarak("genel", null, () => handoverAdmins("tuzla"))), ["Asıl", "Genel", "Nehir", "Tek"], "başka şubelerle sınırlı yönetici çıkmaz");
    assert.deepEqual(ad(await olarak("genel", null, () => cashCounters("nairobi"))), ["Asıl", "Genel", "Kamau", "Lale"]);
    const hafta = (k: Key, b: string) => olarak(k, b, () => v.loadShiftWeek(db, { id: b, name: b }, "2026-12-21", { roster: true }));
    assert.deepEqual(ad((await hafta("l", "nairobi")).others), ["Lale"]);
    assert.deepEqual(ad((await hafta("genel", "nairobi")).others), ["Lale"], "mağazanın ekibi: yalnız kendi hesapları (docs/VARDIYA.md)");
    assert.deepEqual(ad((await hafta("genel", "tuzla")).others), ["Asıl", "Genel", "Nehir", "Tek"]);
    assert.deepEqual([...(await olarak("l", null, () => v.shiftAccounts(db, "nairobi", [`u:${ids.genel}`, `u:${ids.kenya}`, `u:${ids.mudur}`]))).allowed], [ids.kenya]);
    const { saveShiftWeekAction } = await import("../src/server/actions/vardiya");
    const pdf = await import("../src/app/api/vardiya/pdf/route");
    const { NextRequest } = await import("next/server");
    await signIn("l");
    assert.equal((await pdf.GET(new NextRequest("http://localhost/api/vardiya/pdf?sube=tuzla"))).status, 403, "kilitli kapsamda öbür şubenin PDF'i yok");
    await signIn("n");
    assert.equal((await pdf.GET(new NextRequest("http://localhost/api/vardiya/pdf?sube=nairobi"))).status, 404);
    await signIn("n");
    await ret(saveShiftWeekAction({ branchId: "nairobi", week: "2026-12-21", rows: [] } as never), KAYIT, "öbür şubenin vardiyası");
  });

  test("stok: sayım, defter ve transfer yalnız kişinin şubelerinde", async () => {
    const say = await import("../src/server/actions/stock");
    const defter = await import("../src/server/actions/stok-defteri");
    const giris = await import("../src/server/actions/stok-girisi");
    const ay = bugun.slice(0, 7);
    await signIn("t");
    await ret(say.saveStockCounts(ay, [], "marina"), YAZIM, "sayım");
    await ret(defter.startStockLedger({ branchId: "marina", month: ay }), KAYIT, "defter başlat");
    await ret(defter.stopStockLedger({ branchId: "marina" }), KAYIT, "defter durdur");
    await ret(defter.zeroRemainingCounts({ branchId: "marina", month: ay }), KAYIT, "kalanı sıfırla");
    await ret(defter.acceptInvoicesToStock({ branchId: "marina", invoiceIds: null }), KAYIT, "fatura kabul");
    await ret(giris.addStockTransfer({ fromBranchId: "tuzla", toBranchId: "marina", date: bugun, lines: [{ ingredientId: 1, qty: 1, unit: "g" }], note: null } as never), null, "transferin öbür ucu");
    const ing = (await db.insert(s.ingredients).values({ name: "Deneme malzeme", category: "Diğer", unit: "g", packageSize: 1, packagePrice: 1 } as never).returning({ id: s.ingredients.id }))[0].id;
    const [e] = await db.insert(s.stockEntries).values({ branchId: "marina", date: bugun, kind: "giris", ingredientId: ing, qty: 1, enteredQty: 1, enteredUnit: "g", createdByName: "x" } as never).returning({ id: s.stockEntries.id });
    await ret(giris.voidStockEntry({ id: e.id, reason: "deneme" }), KAYIT, "girişin iptali");
    assert.equal((await db.select().from(s.stockEntries).where(eq(s.stockEntries.id, e.id)))[0].voidedAt, null);
  });

  test("canlı uç: karaoke, sipariş ve çağrı yalnız özelliği açık şubesi olanın; fırsatçı işler çalışmaz", async () => {
    await db.update(s.branches).set({ features: ["karaoke", "siparis", "garson"] }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.karaokeSessions).values({ source: "panel", date: bugun, startsAt: new Date(), endsAt: new Date(Date.now() + 3_600_000), customerName: "IZ-tuzla misafir", status: "confirmed", paymentStatus: "none" } as never);
    const uc = await import("../src/app/api/canli/route");
    const { NextRequest } = await import("next/server");
    const oku = async (k: Key) => {
      await signIn(k);
      return (await uc.GET(new NextRequest("http://localhost/api/canli"))).text();
    };
    assert.match(await oku("t"), /IZ-tuzla misafir/);
    assert.match(await oku("n"), /IZ-tuzla misafir/);
    assert.doesNotMatch(await oku("l"), /IZ-tuzla/);
    const karaoke = await import("../src/server/actions/karaoke");
    await signIn("l");
    const r = (await karaoke.startKaraokeTimer({ minutes: 30 } as never)) as Sonuc;
    assert.equal(r.ok, false, "karaoke öbür şubenin");
  });
});
