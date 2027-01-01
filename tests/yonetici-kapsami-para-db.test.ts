// Yöneticinin şube kapsamı: raporlar, para, kafe kataloğu ve indirilen dosyalar (docs/ROLLER.md › Şubelerle sınırlı yönetici),
// gerçek Postgres'te. Her şubede aynı kayıtlar "IZ-<şube>" metniyle, işletme geneli kayıtlar "IZ-ortak" ile durur:
// - okuma: Genel bakış, raporlar ve para ekranlarının sunucu ağacında (istemciye giden veri dahil) kişinin şubeleri dışındaki iz yok;
//   işletme geneli iz yalnız bütün Türk lirası şubeleri onunsa; bütün şubeleri gören yönetici hepsini görür;
// - işletme geneli ekranlar (tedarikçiler, cari, vergi, nakit, komisyon, ürün kataloğu, Paraşüt) işletme geneli onun değilse açılmaz;
// - kimlik: öbür şubenin faturası, harcaması, sabit gideri, yatırımı, ödemesi, satış satırı ve kasa satırı her eylemde reddedilir, metin
//   şube adı taşımaz, kayıt değişmez; kendi şubesinde aynı eylem geçer;
// - dosyalar: dışa aktarım ve muhasebe paketi şube verilmese de kişinin şubelerinde kalır; bulgular dosyada yok.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-para-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import ExcelJS from "exceljs";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { cashDaySubject } from "../src/lib/cash-requests";
import { addDays } from "../src/lib/reminders";
import { acikAdres, KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";
import { agacMetni, ciz, coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_para_${process.pid}`;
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

type Key = "ana" | "genel" | "n" | "t" | "l" | "mudur";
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
};
const SUBELER = ["tuzla", "marina", "nairobi"] as const;
type Sube = (typeof SUBELER)[number];
type Sinirli = "n" | "t" | "l";
const GORUR: Record<Sinirli, readonly Sube[]> = { n: ["tuzla", "marina"], t: ["tuzla"], l: ["nairobi"] };
const AD: Record<Sube, RegExp> = { tuzla: /Tuzla/, marina: /Marina/, nairobi: /Nairobi/ };

/** Ekranın şubenin tipinde, özelliğinde ya da para biriminde kapalı olduğunu söyleyen kart (FeatureOff; veri okunmaz) */
const KAPALI_KART = /"on":\[[^\]]*\],"locked":true/;

describe("Yöneticinin şube kapsamı: raporlar, para, kafe kataloğu, dosyalar", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;
  const bugun = businessDate();
  const dun = addDays(bugun, -1);
  const ay = dun.slice(0, 7);
  type Kayit = { fatura: number; harcama: number; sabit: number; surum: number; yatirim: number; odeme: number; satis: number; cikan: number; belge: number };
  const kayit = {} as Record<Sube | "ortak", Kayit>;
  let kategori = 0;
  let borc = 0;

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
    istemciKancalari("/panel");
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
    kategori = (await db.insert(s.expenseCategories).values({ name: "Reklam denemesi", section: "genel", sortOrder: 50 }).returning({ id: s.expenseCategories.id }))[0].id;
    const [kart] = await db.insert(s.suppliers).values({ name: "IZ-ortak tedarikçi", key: "iz-ortak-tedarikci" }).returning({ id: s.suppliers.id });
    borc = (await db.insert(s.supplierEntries).values({ supplierId: kart.id, kind: "borc", date: dun, amount: 90, description: "IZ-ortak borç", costMode: "fatura", createdByName: "x" }).returning({ id: s.supplierEntries.id }))[0].id;
    await db.insert(s.pnlEntries).values({ month: ay, rowKey: "manual:diger_mal", amount: 11, note: "IZ-ortak hücre" });
    // Bulgunun şubesi yok
    await db.insert(s.findings).values({ section: "Fiyat", title: "IZ-bulgu" });
    let n = 0;
    for (const b of [...SUBELER, "ortak"] as const) {
      const iz = `IZ-${b}`;
      const branchId = b === "ortak" ? null : b;
      n++;
      const [fatura] = await db
        .insert(s.invoices)
        .values({ date: dun, supplier: `${iz} firma`, description: iz, invoiceNo: `${iz}-1`, category: "Hammadde & İçecek", amount: 100 + n, payable: 120 + n, unpaid: true, note: iz, dueDate: addDays(bugun, 2), branchId, companyWide: branchId === null })
        .returning({ id: s.invoices.id });
      const [belge] = await db.insert(s.invoiceDocuments).values({ invoiceId: fatura.id, source: "upload", fileName: `${iz}.pdf`, mime: "application/pdf", size: 4, data: Buffer.from("%PDF") }).returning({ id: s.invoiceDocuments.id });
      const [harcama] = await db.insert(s.expenseEntries).values({ date: dun, categoryId: kategori, description: `${iz} harcama`, amount: 30 + n, branchId, createdBy: iz }).returning({ id: s.expenseEntries.id });
      const [sabit] = await db.insert(s.fixedExpenses).values({ name: `${iz} sabit`, section: "genel", amount: 40 + n, note: iz, branchId, sortOrder: n }).returning({ id: s.fixedExpenses.id });
      const [surum] = await db.insert(s.fixedExpenseVersions).values({ fixedExpenseId: sabit.id, fromMonth: ay, period: "aylik", amount: 45 + n }).returning({ id: s.fixedExpenseVersions.id });
      const [yatirim] = await db.insert(s.investments).values({ name: `${iz} yatırım`, amount: 50 + n, note: iz, branchId }).returning({ id: s.investments.id });
      const [odeme] = await db.insert(s.reminders).values({ title: `${iz} ödeme`, amount: 60 + n, dueDate: addDays(bugun, 1), anchorDate: addDays(bugun, 1), repeat: "monthly", note: iz, branchId }).returning({ id: s.reminders.id });
      if (branchId) await db.insert(s.months).values({ month: ay, branchId, openDays: 20, posRevenue: 1000 * n, note: `${iz} ay notu` });
      const [satis] = branchId ? await db.insert(s.salesLines).values({ month: ay, branchId, posName: `${iz} ürün`, qty: 3, revenue: 300 + n, note: iz }).returning({ id: s.salesLines.id }) : [{ id: 0 }];
      const [cikan] = branchId ? await db.insert(s.cashOuts).values({ date: dun, branchId, amount: 5, kind: "teslim", store: "IZ-ortak tedarikçi", description: iz, createdByName: iz }).returning({ id: s.cashOuts.id }) : [{ id: 0 }];
      if (branchId) {
        await db.insert(s.staff).values({ name: `${iz} personel`, netSalary: 1000, branchId });
        await db.insert(s.cashReports).values({ date: dun, branchId, zTotal: 100 * n, cash: 100 * n, countedCash: 100 * n - 7, note: `${iz} rapor`, submittedByName: iz, countedByName: iz, revision: 1 });
        await db.insert(s.wasteEntries).values({ date: dun, branchId, kind: "zayi", name: `${iz} zayi`, qty: 1, unit: "adet", createdByName: iz });
        await db.insert(s.posDailySales).values({ date: dun, branchId, posName: `${iz} kasa ürünü`, qty: 1, revenue: 10 });
        await db.insert(s.specialDays).values({ dateFrom: addDays(dun, -3), dateTo: addDays(dun, -3), kind: "kapali", title: `${iz} kapalı`, effect: -1, branchId, createdByName: iz });
      }
      kayit[b] = { fatura: fatura.id, harcama: harcama.id, sabit: sabit.id, surum: surum.id, yatirim: yatirim.id, odeme: odeme.id, satis: satis.id, cikan: cikan.id, belge: belge.id };
    }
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
  type Sonuc = { ok: true; data: unknown } | { ok: false; error: string };
  /** Eylem reddedilir: metin beklenen (verildiyse), öbür şubenin adı ya da izi yok */
  const ret = async (p: Promise<unknown>, beklenen: string | RegExp | null, ne: string) => {
    const r = (await p) as Sonuc;
    assert.equal(r.ok, false, ne);
    if (r.ok) return;
    if (beklenen instanceof RegExp) assert.match(r.error, beklenen, ne);
    else if (beklenen !== null) assert.equal(r.error, beklenen, ne);
    assert.doesNotMatch(r.error, /IZ-|nairobi|marina|tuzla/i, `${ne}: metin şubeyi söylemez`);
  };
  const gecer = async (p: Promise<unknown>, ne: string) => {
    const r = (await p) as Sonuc;
    assert.ok(r.ok, `${ne}: ${r.ok ? "" : r.error}`);
    return r.data;
  };

  type Sayfa = (p: Record<string, unknown>) => unknown;
  /** Sayfanın sunucu ağacı, kişi olarak; kapısı kapalıysa yönlendirdiği adres */
  const sayfa = async (k: Key, cerez: string | null, modul: string, sp: Record<string, string> = {}, params: Record<string, string> = {}): Promise<{ agac: string } | { kapali: string }> => {
    const Sayfa = ((await import(`../src/app/panel/${modul}`)) as { default: Sayfa }).default;
    await signIn(k, cerez);
    reqHeaders = new Headers();
    return tutucu.kisiDeposu.run({}, async () => {
      try {
        return { agac: agacMetni(await coz(Sayfa({ searchParams: Promise.resolve(sp), params: Promise.resolve(params) }))) };
      } catch (e) {
        if ((e as Error).message === "NEXT_REDIRECT") return { kapali: (e as Error & { to: string }).to };
        throw e;
      }
    });
  };
  /** Metinde kişinin göremediği iz, şube adı, işletme geneli iz ya da bulgu: bulunanlar (boşsa sızıntı yok) */
  const sizinti = (metin: string, k: Sinirli): string[] => {
    const parca = (r: RegExp) => new RegExp(`.{0,70}(?:${r.source}).{0,70}`).exec(metin)?.[0];
    return [
      ...SUBELER.filter((b) => !GORUR[k].includes(b)).flatMap((b) => [parca(new RegExp(`IZ-${b}|"${b}"`)), parca(AD[b])]),
      parca(/IZ-bulgu/),
      k === "n" ? undefined : parca(/IZ-ortak/),
    ].filter((x): x is string => x !== undefined);
  };

  test("sayfalar: kişinin şubeleri dışındaki iz sunucu ağacında yok, kendi izi var; genel yönetici hepsini görür", async () => {
    const SAYFALAR: Record<string, { modul: string; sp?: Record<string, string>; iz: boolean; yabanci?: "kapali" }> = {
      "Genel bakış": { modul: "page", iz: true },
      Analiz: { modul: "analiz/page", iz: false },
      Faturalar: { modul: "faturalar/page", iz: true },
      "Gelir-gider": { modul: "gelir-gider/page", iz: true },
      "Sabit giderler": { modul: "giderler/page", iz: true },
      "Aylık harcamalar": { modul: "harcamalar/page", sp: { ay }, iz: true },
      Ödemeler: { modul: "hatirlaticilar/page", iz: true },
      "Şube karşılaştırma": { modul: "raporlar/page", iz: false },
      "İşçilik / ciro": { modul: "raporlar/iscilik/page", iz: false },
      Kaçak: { modul: "raporlar/kacak/page", iz: false },
      "Kayıp önleme": { modul: "raporlar/kayip/page", iz: false },
      Satışlar: { modul: "satislar/page", sp: { ay }, iz: true },
      Tutarlılık: { modul: "tutarlilik/page", sp: { ay }, iz: false },
      Fiyatlar: { modul: "urunler/fiyatlar/page", iz: false },
      "Fiyatlar › Kasaya işle": { modul: "urunler/fiyatlar/page", sp: { sekme: "kasa" }, iz: false },
      "Personelin Yardım'ı": { modul: "yardim/personel/page", iz: false },
      "Fiyatlar › Geçmiş": { modul: "urunler/fiyatlar/page", sp: { sekme: "gecmis" }, iz: false },
    };
    const sorunlar: string[] = [];
    for (const [ad, s0] of Object.entries(SAYFALAR)) {
      for (const k of ["n", "t", "l"] as const)
        for (const cerez of [null, ALL_BRANCHES, "nairobi", "marina"]) {
          const r = await sayfa(k, cerez, s0.modul, s0.sp);
          if (!("agac" in r)) {
            sorunlar.push(`${ad}: ${k} (${cerez}) kapalı: ${r.kapali}`);
            continue;
          }
          sorunlar.push(...sizinti(r.agac, k).map((x) => `${ad}: ${k} (${cerez}) sızıntı: ${x}`));
          // Kendi izi: Türk lirası ekranları yabancı şubede kapalı kart çizer, o yüzden yalnız kafe şubeleri
          const kendi = cerez && GORUR[k].includes(cerez as Sube) ? (cerez as Sube) : GORUR[k][0];
          if (s0.iz && k !== "l" && !r.agac.includes(`IZ-${kendi}`)) sorunlar.push(`${ad}: ${k} (${cerez}) kendi izi yok`);
        }
      const genel = await sayfa("genel", ALL_BRANCHES, s0.modul, s0.sp);
      assert.ok("agac" in genel, ad);
      // Ödeme listesi (tedarikçi kartlarının IBAN'ı) işletme genelinin: bütün Türk lirası şubeleri onun olmayana verilmez
      if (ad === "Ödemeler") {
        const liste = async (k: Key) => {
          const r = await sayfa(k, null, s0.modul);
          return "agac" in r && r.agac.includes('"nameHrefs"');
        };
        assert.deepEqual([await liste("genel"), await liste("n"), await liste("t"), await liste("l")], [true, true, false, false], "ödeme listesi");
      }
      if (s0.iz) assert.match(genel.agac, /IZ-marina/, `${ad}: genel yönetici bütün şubeleri görür`);
    }
    assert.deepEqual(sorunlar, []);
  });

  test("işletme geneli ekranlar: bütün Türk lirası şubeleri onunsa açık ve yurt dışı şubenin izi yok; değilse kapalı", async () => {
    const SAYFALAR: Record<string, { modul: string; params?: Record<string, string>; iz?: RegExp }> = {
      "Nakit planı": { modul: "hatirlaticilar/nakit/page", iz: /IZ-(?:tuzla|ortak)/ },
      Komisyon: { modul: "komisyonlar/page" },
      Vergi: { modul: "vergi/page" },
      Tedarikçiler: { modul: "tedarikciler/page", iz: /IZ-ortak/ },
      "Cari hesap": { modul: "tedarikciler/[cari]/page", params: { cari: "iz-ortak-tedarikci" } },
      Paraşüt: { modul: "parasut/page" },
      Hammaddeler: { modul: "hammaddeler/page" },
      "Reçete defteri": { modul: "receteler/page" },
      Ürünler: { modul: "urunler/page" },
      "Kasada var": { modul: "urunler/kasada/page" },
      "Site menüsü": { modul: "urunler/site/page" },
      Yardım: { modul: "yardim/page" },
    };
    const sorunlar: string[] = [];
    for (const [ad, s0] of Object.entries(SAYFALAR)) {
      for (const cerez of [null, "tuzla", "nairobi"]) {
        const r = await sayfa("n", cerez, s0.modul, {}, s0.params);
        assert.ok("agac" in r, `${ad}: n açık olmalı`);
        sorunlar.push(...sizinti(r.agac, "n").map((x) => `${ad}: n (${cerez}) sızıntı: ${x}`));
        if (s0.iz && cerez !== "tuzla") assert.match(r.agac, s0.iz, `${ad}: n (${cerez})`);
      }
      assert.deepEqual(await sayfa("t", null, s0.modul, {}, s0.params), { kapali: "/panel/kapsam-disi" }, `${ad}: t`);
      // Yurt dışı şubesinde ekran önce para biriminden kapanabilir (veri okumayan kart); açıksa kapsamdan kapanır
      const l = await sayfa("l", null, s0.modul, {}, s0.params);
      if ("agac" in l) sorunlar.push(...sizinti(l.agac, "l").map((x) => `${ad}: l sızıntı: ${x}`), ...(KAPALI_KART.test(l.agac) ? [] : [`${ad}: l açık`]));
      else assert.equal(l.kapali, "/panel/kapsam-disi", `${ad}: l`);
    }
    assert.deepEqual(sorunlar, []);
  });

  /** Kayıtların tamamı: reddedilen eylemden sonra hiçbir satır değişmemiş olmalı */
  const butunKayitlar = async () =>
    JSON.stringify(
      await Promise.all([s.invoices, s.expenseEntries, s.fixedExpenses, s.fixedExpenseVersions, s.investments, s.reminders, s.salesLines, s.months, s.pnlEntries, s.cashOuts, s.supplierEntries, s.expenseCategories, s.invoiceDocuments].map((x) => db.select().from(x as typeof s.invoices).then((r) => r.map((y) => JSON.stringify(y)).sort()))),
    );
  /** Eylem kapıda kapalı: kapsam dışı ekranına yönlendirir */
  const kapida = (p: Promise<unknown>, ne: string) => assert.rejects(p, (e: Error & { to?: string }) => e.message === "NEXT_REDIRECT" && e.to === "/panel/kapsam-disi", ne);

  const faturaGirdisi = (x: Record<string, unknown>) =>
    ({ id: null, date: dun, supplier: "Yeni firma", description: null, invoiceNo: null, category: "Hammadde & İçecek", amount: 10, discount: 0, payable: 12, unpaid: true, note: null, dueDate: null, ...x }) as never;
  const harcamaGirdisi = (x: Record<string, unknown>) => ({ id: null, date: dun, categoryId: kategori, description: "yeni", amount: 5, paymentMethod: null, note: null, ...x }) as never;
  const sabitGirdisi = (x: Record<string, unknown>) => ({ id: null, name: "yeni", section: "genel", period: "aylik", amount: 5, note: null, ...x }) as never;
  const odemeGirdisi = (x: Record<string, unknown>) => ({ id: null, title: "yeni", kind: "odeme", amount: 5, dueDate: addDays(bugun, 3), repeat: "none", remindDaysBefore: 3, note: null, active: true, ...x }) as never;

  test("kimlik: öbür şubenin kaydı her eylemde reddedilir, metin şubeyi söylemez, hiçbir kayıt değişmez", async () => {
    const fatura = await import("../src/server/actions/invoices");
    const harcama = await import("../src/server/actions/expenses");
    const gider = await import("../src/server/actions/costs");
    const odeme = await import("../src/server/actions/reminders");
    const satis = await import("../src/server/actions/sales");
    const pnl = await import("../src/server/actions/pnl");
    const hedef = await import("../src/server/actions/ay-sonu");
    const fiyat = await import("../src/server/actions/prices");
    const menu = await import("../src/server/actions/sale-item-branches");
    const once = await butunKayitlar();
    // Türk lirası şubelerinin hepsi onun olmayan yöneticide işletme geneli kayıt da öbür şubenin kaydı gibi
    for (const [k, dis] of [["n", "nairobi"], ["t", "marina"], ["t", "ortak"], ["l", "tuzla"], ["l", "ortak"]] as const) {
      await signIn(k);
      const o = kayit[dis];
      const ne = `${k} → ${dis}`;
      const hal = { id: o.fatura, unpaid: false, paidAt: dun, paidVia: null, paymentRequestedAt: null };
      await ret(fatura.saveInvoice(faturaGirdisi({ id: o.fatura })), KAYIT, `${ne} fatura düzelt`);
      await ret(fatura.setInvoicePaid(o.fatura, true), KAYIT, `${ne} fatura öde`);
      await ret(fatura.setInvoicePaid([kayit[GORUR[k][0]].fatura, o.fatura], true), KAYIT, `${ne} toplu ödemede tek yabancı kayıt yeter`);
      await ret(fatura.setInvoicePayment([o.fatura], { status: "paid" }), KAYIT, `${ne} ödeme penceresi`);
      await ret(fatura.restoreInvoicePayment([hal]), KAYIT, `${ne} ödemeyi geri al`);
      await ret(fatura.setInvoiceCategory([{ id: o.fatura, category: "Kira & AVM" }]), KAYIT, `${ne} kategori`);
      await ret(fatura.setInvoiceBranch({ ids: [o.fatura], value: GORUR[k][0] }), KAYIT, `${ne} faturayı kendi şubesine çekmek`);
      await ret(fatura.setInvoiceBranch({ ids: [kayit[GORUR[k][0]].fatura], value: GORUR[k][0], previous: [{ id: o.fatura, value: GORUR[k][0] }] }), KAYIT, `${ne} geri al listesiyle`);
      await ret(fatura.confirmInvoices([o.fatura]), KAYIT, `${ne} onay`);
      await ret(fatura.deleteInvoice(o.fatura), KAYIT, `${ne} fatura sil`);
      await ret(fatura.deleteInvoiceDocument(o.belge), KAYIT, `${ne} belge sil`);
      await ret(harcama.saveExpenseEntry(harcamaGirdisi({ id: o.harcama })), KAYIT, `${ne} harcama düzelt`);
      await ret(harcama.deleteExpenseEntry(o.harcama), KAYIT, `${ne} harcama sil`);
      await ret(harcama.convertFixedToMonthly(o.sabit, ay), KAYIT, `${ne} aylık girişe çevir`);
      await ret(gider.saveFixedExpense(sabitGirdisi({ id: o.sabit })), KAYIT, `${ne} sabit gider düzelt`);
      await ret(gider.endFixedExpense(o.sabit, ay), KAYIT, `${ne} sabit gider bitir`);
      await ret(gider.deleteFixedExpenseVersion(o.surum), KAYIT, `${ne} sürüm sil`);
      await ret(gider.deleteFixedExpense(o.sabit), KAYIT, `${ne} sabit gider sil`);
      await ret(gider.fixedExpenseDeleteBlockers([o.sabit]), KAYIT, `${ne} silme engeli`);
      await ret(gider.saveInvestment({ id: o.yatirim, name: "x", amount: 1, date: null, note: null }), KAYIT, `${ne} yatırım düzelt`);
      await ret(gider.deleteInvestment(o.yatirim), KAYIT, `${ne} yatırım sil`);
      await ret(odeme.saveReminder(odemeGirdisi({ id: o.odeme })), KAYIT, `${ne} ödeme düzelt`);
      await ret(odeme.deleteReminder(o.odeme), KAYIT, `${ne} ödeme sil`);
      await ret(odeme.setReminderActive(o.odeme, false), KAYIT, `${ne} ödeme kapat`);
      await ret(odeme.markReminderDone(o.odeme), KAYIT, `${ne} ödendi`);
      await ret(odeme.postponeReminder(o.odeme, "week"), KAYIT, `${ne} ertele`);
      await ret(odeme.postponeInvoice(o.fatura, "week"), KAYIT, `${ne} fatura ertele`);
      await ret(odeme.setInvoiceDueDate(o.fatura, bugun), KAYIT, `${ne} vade`);
      await ret(odeme.addFixedExpenseReminder(o.sabit, addDays(bugun, 5)), KAYIT, `${ne} giderden ödeme`);
      await ret(odeme.restoreReminder(kayit[GORUR[k][0]].odeme, { dueDate: bugun, anchorDate: bugun, active: true, lastDoneAt: null }, o.odeme), KAYIT, `${ne} geri alırken öbür kaydı silmek`);
      await ret(pnl.setPnlCell(ay, `fixed:${o.sabit}`, 1), KAYIT, `${ne} gelir-gider hücresi`);
      if (dis === "ortak") {
        await ret(pnl.setPnlCell(ay, "manual:diger_mal", 1), KAYIT, `${ne} elle satır`);
        await ret(fatura.saveInvoice(faturaGirdisi({ branch: "isletme" })), YAZIM, `${ne} işletme geneli fatura`);
        await ret(fatura.setInvoiceBranch({ ids: [kayit[GORUR[k][0]].fatura], value: null }), YAZIM, `${ne} faturanın şubesini kaldırmak`);
        await ret(harcama.saveExpenseEntry(harcamaGirdisi({ branchId: "isletme" })), YAZIM, `${ne} işletme geneli harcama`);
        await ret(gider.saveFixedExpense(sabitGirdisi({ branchId: "isletme" })), YAZIM, `${ne} işletme geneli sabit gider`);
        await ret(gider.saveInvestment({ id: null, name: "x", amount: 1, date: null, note: null, branchId: "isletme" }), YAZIM, `${ne} işletme geneli yatırım`);
        await ret(odeme.saveReminder(odemeGirdisi({ branchId: "isletme" })), YAZIM, `${ne} işletme geneli ödeme`);
        await ret(hedef.saveProfitTarget({ scope: ALL_BRANCHES, amount: 1 }), YAZIM, `${ne} Tümü'nün hedefi`);
        continue;
      }
      await ret(satis.saveLine({ id: o.satis, month: ay, posName: "x", qty: 1, revenue: 1 }), KAYIT, `${ne} satış satırı düzelt`);
      await ret(satis.deleteLine(o.satis), KAYIT, `${ne} satış satırı sil`);
      // Gövdedeki şube
      await ret(fatura.saveInvoice(faturaGirdisi({ branch: dis })), YAZIM, `${ne} fatura ekle`);
      await ret(fatura.setInvoiceBranch({ ids: [kayit[GORUR[k][0]].fatura], value: dis }), YAZIM, `${ne} faturayı oraya taşımak`);
      await ret(fatura.restoreInvoice({ date: dun, supplier: "x", description: null, invoiceNo: null, category: "Hammadde & İçecek", amount: 1, discount: 0, payable: 1, unpaid: false, note: null, source: "manual", origin: "manual", externalId: null, vat: 0, dueDate: null, parasutUnpaid: null, outstanding: null, branchId: dis } as never), YAZIM, `${ne} silineni oraya geri almak`);
      await ret(harcama.saveExpenseEntry(harcamaGirdisi({ branchId: dis })), YAZIM, `${ne} harcama ekle`);
      await ret(harcama.restoreExpenseEntry({ date: dun, categoryId: kategori, description: "x", amount: 1, paymentMethod: null, note: null, branchId: dis }), YAZIM, `${ne} harcamayı geri al`);
      await ret(gider.saveFixedExpense(sabitGirdisi({ branchId: dis })), YAZIM, `${ne} sabit gider ekle`);
      await ret(gider.saveInvestment({ id: null, name: "x", amount: 1, date: null, note: null, branchId: dis }), YAZIM, `${ne} yatırım ekle`);
      await ret(odeme.saveReminder(odemeGirdisi({ branchId: dis })), YAZIM, `${ne} ödeme ekle`);
      await ret(satis.saveLine({ id: null, month: ay, posName: "x", qty: 1, revenue: 1, branchId: dis }), YAZIM, `${ne} satış satırı ekle`);
      await ret(satis.saveMonthInfo({ month: ay, openDays: 1, posRevenue: 1, discounts: null, offRevenue: null, note: null, branchId: dis }), YAZIM, `${ne} ay bilgisi`);
      await ret(pnl.setMonthNote(ay, "x", dis), YAZIM, `${ne} ay notu`);
      await ret(pnl.setMonthField(ay, "openDays", 3, dis), YAZIM, `${ne} açık gün`);
      await ret(hedef.saveProfitTarget({ scope: dis, amount: 1 }), YAZIM, `${ne} hedef kâr`);
      await ret(fiyat.setBranchPrice({ branch: dis, siteMenuId: "latte", effectiveFrom: new Date().toISOString(), M: 10 }), YAZIM, `${ne} şube fiyatı`);
      await ret(fiyat.pinBranch({ branch: dis, site: [], panel: [] }), YAZIM, `${ne} sabitle`);
      await ret(fiyat.undoBranchPin({ branch: dis }), YAZIM, `${ne} sabitlemeyi geri al`);
      await ret(menu.setProductBranch({ productId: 1, branchId: dis, onMenu: true }), YAZIM, `${ne} menüye al`);
      await ret(menu.setPanelBranchPrice({ saleItemId: 1, branchId: dis, effectiveFrom: new Date().toISOString(), M: 10 }), YAZIM, `${ne} panel fiyatı`);
    }
    assert.equal(await butunKayitlar(), once, "reddedilen eylem hiçbir kaydı değiştirmez");
  });

  test("ana şubenin fiyatı, cari ve katalog bütün Türk lirası şubelerinin: tek şubeli yöneticide kapalı; kasa satırı şubesiyle", async () => {
    const fiyat = await import("../src/server/actions/prices");
    const cari = await import("../src/server/actions/cari");
    const secenek = await import("../src/server/actions/cari-options");
    const urun = await import("../src/server/actions/products");
    const satis = await import("../src/server/actions/sales");
    const nakit = await import("../src/server/actions/cash-plan");
    const hedef = { cardId: 1 };
    const once = await butunKayitlar();
    await signIn("t");
    await ret(fiyat.setBranchPrice({ branch: "tuzla", siteMenuId: "latte", effectiveFrom: new Date().toISOString(), M: 10, immediate: true }), /son listesinde yok/, "hangi şubeleri etkilediği bilinmeyen kalem yazılmaz");
    for (const k of ["t", "l"] as const) {
      await signIn(k);
      await kapida(cari.dismissCashOut({ cashOutId: kayit[GORUR[k][0]].cikan }), `${k} cari`);
      await kapida(cari.payDebt(borc), `${k} borç`);
      await kapida(secenek.loadDebtOptions({ date: dun }), `${k} cari seçenekleri`);
      await kapida(urun.deleteProduct(1), `${k} ürün`);
      await kapida(satis.setLineMatch(kayit[GORUR[k][0]].satis, null, true), `${k} eşleştirme`);
      await kapida(nakit.saveCashPlanExcluded([] as never), `${k} nakit planı`);
    }
    // Cari onun olan yönetici de öbür şubenin kasa satırını bağlayamaz, listede görmez
    await signIn("n");
    await ret(cari.dismissCashOut({ cashOutId: kayit.nairobi.cikan }), KAYIT, "n öbür kasa satırı");
    await ret(cari.convertCashOutToPayment({ target: hedef, cashOutId: kayit.nairobi.cikan, allocation: { mode: "none", lines: [] }, note: null, photoId: null } as never), KAYIT, "n ödemeye çevir");
    const satirlar = JSON.stringify(await gecer(secenek.loadKasaLines({ date: dun, names: ["IZ-ortak tedarikçi"], convert: true }), "kasa satırları"));
    assert.match(satirlar, /Tuzla/);
    assert.doesNotMatch(satirlar, /nairobi/i);
    const adaylar = JSON.stringify(await gecer(secenek.loadDebtOptions({ date: dun }), "gider adayları"));
    assert.match(adaylar, /IZ-marina/);
    assert.match(adaylar, /IZ-ortak/);
    assert.doesNotMatch(adaylar, /IZ-nairobi/);
    assert.equal(await butunKayitlar(), once);
  });

  test("gider kategorileri her kasaya gider: okunur, yazılmaz; genel yönetici yazar", async () => {
    const harcama = await import("../src/server/actions/expenses");
    const girdi = { id: null, name: "Yeni kategori", section: "genel", panelGroup: "diger", invoiceCategory: null, monthly: false, active: true } as const;
    for (const k of ["n", "t", "l"] as const) {
      await signIn(k);
      await ret(harcama.saveExpenseCategory(girdi), GENEL, `${k} kategori ekle`);
      await ret(harcama.saveExpenseCategory({ ...girdi, id: kategori, name: "x" }), GENEL, `${k} kategori düzenle`);
      await ret(harcama.deleteExpenseCategory(kategori), GENEL, `${k} kategori sil`);
    }
    // Kendi sabit gideri aynı adlı kategori yokken aylık girişe çevrilemez: kategori açmak bütün şubelere uygulanır
    await signIn("t");
    await ret(harcama.convertFixedToMonthly(kayit.tuzla.sabit, ay), GENEL, "çevirme kategori açmaz");
    await signIn("genel");
    const { id } = (await gecer(harcama.saveExpenseCategory(girdi), "genel yönetici")) as { id: number };
    await gecer(harcama.deleteExpenseCategory(id), "genel yönetici siler");
  });

  test("kendi şubesinde tam yönetici: fatura, harcama, sabit gider, yatırım, ödeme, satış, ay notu", async () => {
    const fatura = await import("../src/server/actions/invoices");
    const harcama = await import("../src/server/actions/expenses");
    const gider = await import("../src/server/actions/costs");
    const odeme = await import("../src/server/actions/reminders");
    const satis = await import("../src/server/actions/sales");
    const pnl = await import("../src/server/actions/pnl");
    const { loadRecentPaid } = await import("../src/server/data/recent-paid");
    const kimlik = (r: unknown) => (r as { id: number }).id;
    for (const [k, sube] of [["t", "tuzla"], ["l", "nairobi"]] as const) {
      await signIn(k);
      if (k === "t") {
        // Tek şubeli form şube göndermez: fatura şubesiz kalmaz, kendi şubesine yazılır
        const f = kimlik(await gecer(fatura.saveInvoice(faturaGirdisi({})), "fatura"));
        assert.equal((await db.select().from(s.invoices).where(eq(s.invoices.id, f)))[0].branchId, sube);
        await gecer(fatura.setInvoicePaid(f, true), "ödendi");
        const son = await olarak(k, null, () => loadRecentPaid());
        assert.ok(son.some((e) => e.kind === "invoice" && e.id === f), "son ödenenlerde kendi faturası");
        await signIn(k);
        await gecer(odeme.undoRecentPaid("invoice", f), "son ödenenlerden geri al");
        await gecer(fatura.deleteInvoice(f), "fatura sil");
        const o = await gecer(odeme.saveReminder(odemeGirdisi({ title: "kendi ödemesi" })), "ödeme");
        assert.equal(o, null);
        const [yeni] = await db.select().from(s.reminders).where(eq(s.reminders.title, "kendi ödemesi"));
        assert.equal(yeni.branchId, sube);
        await gecer(odeme.deleteReminder(yeni.id), "ödeme sil");
      }
      const h = kimlik(await gecer(harcama.saveExpenseEntry(harcamaGirdisi({})), `${k} harcama`));
      assert.equal((await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.id, h)))[0].branchId, sube);
      const kopya = (await gecer(harcama.deleteExpenseEntry(h), `${k} harcama sil`)) as Parameters<typeof harcama.restoreExpenseEntry>[0];
      const h2 = kimlik(await gecer(harcama.restoreExpenseEntry(kopya), `${k} harcama geri al`));
      const g = kimlik(await gecer(gider.saveFixedExpense(sabitGirdisi({ name: `${k} gideri` })), `${k} sabit gider`));
      assert.equal((await db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, g)))[0].branchId, sube);
      const y = kimlik(await gecer(gider.saveInvestment({ id: null, name: "y", amount: 1, date: null, note: null }), `${k} yatırım`));
      await gecer(gider.deleteInvestment(y), `${k} yatırım sil`);
      await gecer(satis.saveLine({ id: kayit[sube].satis, month: ay, posName: `IZ-${sube} ürün`, qty: 4, revenue: 400 }), `${k} satış satırı`);
      await gecer(pnl.setMonthNote(ay, `IZ-${sube} ay notu`, sube), `${k} ay notu`);
      await db.delete(s.expenseEntries).where(eq(s.expenseEntries.id, h2));
      await db.delete(s.fixedExpenses).where(eq(s.fixedExpenses.id, g));
    }
  });

  test("dosyalar: dışa aktarım ve muhasebe paketi şube verilmese de kişinin şubelerinde kalır; belge ve kalemler faturanın şubesiyle", async () => {
    const { NextRequest } = await import("next/server");
    const disa = await import("../src/app/api/export/route");
    const paket = await import("../src/app/api/muhasebe/paket/route");
    const yabanci = await import("../src/app/api/muhasebe/yabanci-aylik/route");
    const belge = await import("../src/app/api/faturalar/[id]/belge/route");
    const kalem = await import("../src/app/api/faturalar/[id]/kalemler/route");
    const istek = (yol: string) => new NextRequest(`http://localhost${yol}`);
    const metniOku = async (r: Response) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await r.arrayBuffer()) as never);
      return wb.worksheets.map((ws) => `[${ws.name}]${JSON.stringify(ws.getSheetValues())}`).join("\n");
    };
    const sorunlar: string[] = [];
    for (const k of ["n", "t", "l"] as const)
      for (const sube of ["", "&sube=nairobi", "&sube=marina", `&sube=${ALL_BRANCHES}`]) {
        await signIn(k);
        const x = await disa.GET(istek(`/api/export?ay=${ay}${sube}`));
        assert.equal(x.status, 200, `${k} dışa aktarım ${sube}`);
        const kitap = await metniOku(x);
        sorunlar.push(...sizinti(kitap, k).map((y) => `dışa aktarım ${k} (${sube}): ${y}`));
        assert.match(kitap, new RegExp(`IZ-${GORUR[k][0]}|IZ-marina`), `${k} kendi izi`);
        if (k === "t") assert.doesNotMatch(kitap, /\[(?:Hammaddeler|Reçete Kartları|Alım Miktarları|Ürün Kârlılık|Ayarlar)\]/, "ortak kayıtların sekmeleri yok");
        if (k === "n") assert.match(kitap, /\[Hammaddeler\]/);
        await signIn(k);
        const m = await paket.GET(istek(`/api/muhasebe/paket?ay=${ay}${sube}`));
        // Yurt dışı şubesinin paketi yok: başka şubenin (Türk lirası) paketine düşülmez
        if (k === "l") assert.equal(m.status, 409, `l paket ${sube}`);
        else sorunlar.push(...sizinti(await metniOku(m), k).map((y) => `paket ${k} (${sube}): ${y}`));
      }
    assert.deepEqual(sorunlar, []);
    await signIn("l");
    assert.equal((await yabanci.GET(istek(`/api/muhasebe/yabanci-aylik?ay=${ay}&sube=nairobi`))).status, 200);
    await signIn("n");
    assert.equal((await yabanci.GET(istek(`/api/muhasebe/yabanci-aylik?ay=${ay}&sube=nairobi`))).status, 404);
    for (const [k, dis] of [["n", "nairobi"], ["t", "marina"], ["t", "ortak"], ["l", "tuzla"]] as const) {
      const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
      await signIn(k);
      assert.equal((await belge.GET(istek("/x"), params(kayit[dis].fatura))).status, 404, `${k} belge ${dis}`);
      assert.equal((await belge.GET(istek(`/x?belge=${kayit[dis].belge}`), params(kayit[GORUR[k][0]].fatura))).status, 404, `${k} kendi faturasından öbürünün dosyası`);
      assert.equal((await kalem.GET(istek("/x"), params(kayit[dis].fatura))).status, 404, `${k} kalemler ${dis}`);
      assert.equal((await belge.GET(istek("/x"), params(kayit[GORUR[k][0]].fatura))).status, 200, `${k} kendi belgesi`);
      assert.equal((await kalem.GET(istek("/x"), params(kayit[GORUR[k][0]].fatura))).status, 200, `${k} kendi kalemleri`);
    }
    // Genel yöneticinin dosyası bugünkü gibi: bulgular ve ortak sekmeler dosyada
    await signIn("genel");
    const hepsi = await metniOku(await disa.GET(istek(`/api/export?ay=${ay}`)));
    for (const x of [/IZ-tuzla/, /IZ-marina/, /IZ-ortak/, /IZ-bulgu/, /\[Hammaddeler\]/, /bütün şubeler ve laffogato\.net/]) assert.match(hepsi, x);
  });

  test("Onaylar › Kasa: öbür şubenin bekleyen istekleri kartları düşürmez ve anılmaz; kişi kendi şubelerininkini, genel yönetici hepsini görür", async () => {
    const { loadCashRequestQueue, pendingCashBellRows } = await import("../src/server/data/cash-requests");
    const { loadKasaAsilposDays } = await import("../src/server/data/asilpos-day");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const gun = addDays(bugun, -4);
    const tutar = { receipts: 1, card: 0, mealCard: 0, online: 0, other: 0, openingCash: 0, cashIn: 0, cashOut: 0, cashOutNote: null, handedOver: 0, bankPos: null, offRevenue: null, discounts: null };
    const raporlar = new Map((await db.select().from(s.cashReports).where(eq(s.cashReports.date, dun))).map((r) => [r.branchId, r.id]));
    // Şubenin dünü AsilPOS'un gün sonuyla: düzeltmenin kartı kasadan çıkanı onunla karşılaştırır
    const z = { zNo: 1, receipts: 1, zTotal: 100, cash: 100, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    const YUK: Record<"kasa-gec" | "kasa-duzeltme" | "kasa-silme" | "kasa-cikan" | "foto-kaldir", (b: Sube) => { day: string; subject: string; payload: object }> = {
      "kasa-gec": (b) => ({ day: gun, subject: cashDaySubject(gun, b), payload: { ...tutar, date: gun, zNo: "70", zTotal: 100, cash: 100, countedCash: 100, handedTo: null, photos: [], cashDiff: 0, branchId: b, note: `IZ-${b} not` } }),
      "kasa-duzeltme": (b) => {
        const base = { ...tutar, zNo: null, zTotal: 100, cash: 100, countedCash: 93, note: `IZ-${b} rapor` };
        return { day: dun, subject: cashDaySubject(dun, b), payload: { date: dun, reportId: raporlar.get(b), baseRevision: 1, base: { ...base, date: dun, cashDiff: -7, countedByName: `IZ-${b}` }, baseCountedBy: null, proposed: { ...base, cashOut: 5, countedBy: ids.genel, countedByName: `IZ-${b}` }, gate: "kilitli" } };
      },
      "kasa-silme": (b) => ({ day: dun, subject: cashDaySubject(dun, b), payload: { date: dun, reportId: raporlar.get(b), baseRevision: 1, snapshot: { ...tutar, zNo: null, zTotal: 100, cash: 100, countedCash: 93, note: `IZ-${b} rapor`, date: dun, cashDiff: -7, countedByName: `IZ-${b}` }, photos: 0 } }),
      "kasa-cikan": (b) => ({ day: gun, subject: `cikan-yeni:${b}`, payload: { op: "ekle", day: gun, cashOutId: null, before: null, branchId: b, line: { kind: "harcama", amount: 12, store: `IZ-${b} yer`, description: null, docType: "yok", receiptDate: null, receiptNo: null, vat: null, categoryId: null, photoId: null } } }),
      "foto-kaldir": (b) => ({ day: dun, subject: `foto:${b}`, payload: { photoId: 999_000, photoKind: "kasa-z", reportId: raporlar.get(b), day: dun } }),
    };
    const ekle = async (turler: (keyof typeof YUK)[]) => {
      const satirlar = turler.flatMap((kind) => SUBELER.map((b) => ({ kind, title: `IZ-${b} istek`, message: `IZ-${b} ileti`, requestedBy: ids.genel, requestedByName: `IZ-${b} kişi`, ...YUK[kind](b) })));
      return (await db.insert(s.staffRequests).values(satirlar as (typeof s.staffRequests.$inferInsert)[]).returning({ id: s.staffRequests.id })).map((r) => r.id);
    };
    const sil = async (idler: number[]) => {
      for (const id of idler) await db.delete(s.staffRequests).where(eq(s.staffRequests.id, id));
    };
    const subeleri = (xs: readonly object[]) => xs.map((x) => (x as { branchId?: string | null }).branchId ?? null).sort();
    await db.insert(s.posDayReports).values(SUBELER.map((branchId) => ({ date: dun, branchId, z, payments: [], ikram: [], source: "asilpos" })) as (typeof s.posDayReports.$inferInsert)[]);
    for (const b of ["marina", "nairobi"]) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: dun }, "IZ"));
    try {
      // Ay listesinin ve zilin gün sonları da: öbür şubenin gün sonu kişinin kendi şubesininkini düşürmez
      const gunSonu = (k: Key, b: Sube) => olarak(k, ALL_BRANCHES, async () => (await loadKasaAsilposDays(dun, dun))(dun, b).day !== null);
      assert.deepEqual([await gunSonu("genel", "marina"), await gunSonu("genel", "nairobi")], [true, true]);
      assert.deepEqual([await gunSonu("n", "marina"), await gunSonu("n", "nairobi"), await gunSonu("l", "nairobi"), await gunSonu("l", "marina")], [true, false, true, false]);
      for (const kind of Object.keys(YUK) as (keyof typeof YUK)[]) {
        const acilan = await ekle([kind]);
        try {
          assert.deepEqual(subeleri(await olarak("genel", ALL_BRANCHES, () => loadCashRequestQueue())), [...SUBELER].sort(), `${kind}: genel yönetici hepsini görür`);
          for (const k of ["n", "t", "l"] as const) {
            const kartlar = await olarak(k, ALL_BRANCHES, () => loadCashRequestQueue());
            assert.deepEqual(subeleri(kartlar), [...GORUR[k]].sort(), `${k} ${kind}`);
            assert.deepEqual(sizinti(JSON.stringify(kartlar), k), [], `${k} ${kind}`);
          }
        } finally {
          await sil(acilan);
        }
      }
      // Sayfanın kendisi ve zil: hepsi birlikte beklerken
      const acilan = await ekle(["kasa-gec", "kasa-duzeltme", "kasa-cikan", "foto-kaldir"]);
      try {
        for (const k of ["n", "t", "l"] as const) {
          const r = await sayfa(k, ALL_BRANCHES, "onaylar/page");
          assert.ok("agac" in r, k);
          assert.deepEqual(sizinti(r.agac, k), [], `${k} sayfa`);
          for (const b of GORUR[k]) assert.ok(r.agac.includes(`IZ-${b} kişi`), `${k} sayfa: ${b}`);
          const zil = await olarak(k, ALL_BRANCHES, () => pendingCashBellRows());
          assert.deepEqual([...new Set(subeleri(zil))], [...GORUR[k]].sort(), `${k} zil`);
          assert.deepEqual(sizinti(JSON.stringify(zil), k), [], `${k} zil`);
        }
      } finally {
        await sil(acilan);
      }
    } finally {
      await db.delete(s.posDayReports).where(eq(s.posDayReports.date, dun));
      await db.delete(s.branchSettings);
    }
  });

  test("kapalı ekrana bağlantı çizilmez: Genel bakış, Fiyatlar, Onaylar ve fatura kalemleri; ekranı açık olan yöneticide çizilir", async () => {
    const { NextRequest } = await import("next/server");
    const kalem = await import("../src/app/api/faturalar/[id]/kalemler/route");
    // Çözülmüş ağaçta eşzamanlı bileşenler (kart, başlık) prop'uyla durur; Onaylar'ın düğmesi yüklenme yerinde (Suspense)
    // herkeste bir kez çizili, kapı açıksa ikinci kez
    const EKRANLAR: [string, RegExp, number][] = [
      ["page", /"urunlerAcik":true/g, 0],
      ["urunler/fiyatlar/page", /"urunlerAcik":true/g, 0],
      ["onaylar/page", /"\/panel\/receteler(?:\?[^"]*)?"/g, 1],
    ];
    const cizer = async (k: Key) => {
      const out: boolean[] = [];
      for (const [modul, adres, yuklenirken] of EKRANLAR) {
        const r = await sayfa(k, null, modul);
        assert.ok("agac" in r, `${k} ${modul}`);
        out.push((r.agac.match(adres)?.length ?? 0) > yuklenirken);
      }
      await signIn(k);
      const r = await kalem.GET(new NextRequest("http://localhost/x"), { params: Promise.resolve({ id: String(kayit.tuzla.fatura) }) });
      const { acik } = (await r.json()) as { acik: { hammaddeler: boolean; parasut: boolean } };
      return [...out, acik.hammaddeler, acik.parasut];
    };
    // Tek kafe; sonra iki kafe, online kanal onun değil
    assert.deepEqual(await cizer("t"), [false, false, false, false, false]);
    await db.insert(s.userBranchScopes).values({ userId: ids.t, branchId: "marina" });
    try {
      assert.deepEqual(await cizer("t"), [false, false, false, false, false]);
    } finally {
      await db.delete(s.userBranchScopes).where(and(eq(s.userBranchScopes.userId, ids.t), eq(s.userBranchScopes.branchId, "marina")));
    }
    assert.deepEqual(await cizer("n"), [true, true, true, true, true]);
    assert.deepEqual(await cizer("genel"), [true, true, true, true, true]);
  });

  test("kapalı ekrana bağlantı çizilmez: Genel bakış'ın sekmeleri ve dökümü, Analiz, Sayım, Eldeki stok, Tutarlılık, Kasaya işle, Siparişler", async () => {
    const [kat] = await db.insert(s.categories).values({ name: "Deneme kategorisi" }).returning({ id: s.categories.id });
    const [urun] = await db.insert(s.products).values({ categoryId: kat.id, name: "Deneme içeceği", size: "M", price: 150, siteMenuId: "deneme-kalemi", siteMenuSlot: "M" }).returning({ id: s.products.id });
    const [malzeme] = await db.insert(s.ingredients).values({ name: "Deneme malzemesi", category: "Süt", unit: "ml", packagePrice: 50, packageSize: 1000 }).returning({ id: s.ingredients.id });
    await db.insert(s.recipeItems).values({ productId: urun.id, ingredientId: malzeme.id, qty: 200 });
    const satirlar = await db.insert(s.salesLines).values({ month: ay, branchId: "tuzla", posName: "Deneme içeceği", qty: 40, revenue: 6000, productId: urun.id }).returning({ id: s.salesLines.id });
    // Sayfa, sunucunun istemciye verdiği ağaç (kapalı sekme ve pencereler prop'uyla durur) ve çizilmiş hâli
    const cizili = async (k: Key, modul: string, sp: Record<string, string>) => {
      const Sayfa = ((await import(`../src/app/panel/${modul}`)) as { default: Sayfa }).default;
      await signIn(k, "tuzla");
      reqHeaders = new Headers();
      return tutucu.kisiDeposu.run({}, async () => {
        const kisi = await dal.requireUser("sube");
        const cozulmus = await coz(Sayfa({ searchParams: Promise.resolve(sp), params: Promise.resolve({}) }));
        const agac = agacMetni(cozulmus);
        const adresler = [...(await ciz(cozulmus)).matchAll(/href="(\/panel[^"]*)"/g), ...agac.matchAll(/"href":"(\/panel[^"]*)"/g)].map((m) => m[1]);
        return { agac, adresler, kapali: [...new Set(adresler)].filter((a) => acikAdres(kisi, a) === null) };
      });
    };
    // Bayrağın adı: sayfanın alt bileşenlere verdiği karar. `bag`: ekranı açık olanda çizilen adres
    const EKRANLAR: { modul: string; sp?: Record<string, string>; bayraklar?: string[]; bag?: RegExp }[] = [
      { modul: "page", sp: { ay }, bayraklar: ["urunlerAcik"], bag: /^\/panel\/urunler\/\d+/ },
      { modul: "analiz/page", sp: { ay }, bayraklar: ["urunlerAcik"], bag: /^\/panel\/urunler\/\d+/ },
      { modul: "sayim/page", sp: { ay }, bayraklar: ["hammaddelerAcik"], bag: /^\/panel\/hammaddeler/ },
      { modul: "sayim/eldeki/page" },
      { modul: "tutarlilik/page", sp: { ay }, bayraklar: ["onayAcik", "baglaAcik"] },
      { modul: "urunler/fiyatlar/page", sp: { sekme: "kasa" }, bayraklar: ["siteAcik"] },
      { modul: "siparisler/page" },
    ];
    const sorunlar: string[] = [];
    const bak = async (k: Key, acik: boolean, ne: string) => {
      for (const { modul, sp = {}, bayraklar = [], bag } of EKRANLAR) {
        // Tükenenler kartı yalnız site bağlıyken çizilir (kayıttan okunur, siteye istek gitmez)
        if (modul === "siparisler/page") process.env.KARAOKE_SYNC_SECRET = SECRET;
        const r = await cizili(k, modul, sp);
        delete process.env.KARAOKE_SYNC_SECRET;
        sorunlar.push(...r.kapali.map((a) => `${ne} ${modul}: kapalı ekrana bağlantı ${a}`));
        for (const b of bayraklar) {
          if (!r.agac.includes(`"${b}":${acik}`)) sorunlar.push(`${ne} ${modul}: ${b} ${acik} değil`);
          if (r.agac.includes(`"${b}":${!acik}`)) sorunlar.push(`${ne} ${modul}: ${b} ${!acik}`);
        }
        if (acik && bag && !r.adresler.some((a) => bag.test(a))) sorunlar.push(`${ne} ${modul}: açık ekranın bağlantısı yok`);
        // Site siparişin ve Tükendi'nin şubesini göndermez: tek şubeyi gören yönetici listeyi kendi şubesininki sanmasın
        if (modul === "siparisler/page" && k === "t" && ne === "tek kafe" && !r.agac.includes('"siteWide":"Bütün şubeler"')) sorunlar.push(`${ne} ${modul}: "Bütün şubeler" rozeti yok`);
        // Tükendi bütün şubelerde kapatır: kart bunu söyler ve önce sorar, öbür şubenin adı sayfaya gitmez
        if (modul === "siparisler/page" && ne === "tek kafe") for (const [iz, olmali] of [['"baskaSube":true', true], ['"lockedStaff":true', true], ["Marina", false]] as const) if (r.agac.includes(iz) !== olmali) sorunlar.push(`${ne} ${modul}: ${iz} ${olmali ? "yok" : "var"}`);
        // Siteye bağlı şubelerin hepsini gören: görmediği mağaza siteye bağlı değil, ek uyarı ve ön soru yok; mağazanın adı da yazmaz
        if (modul === "siparisler/page" && (k === "n" || k === "genel")) for (const iz of ['"baskaSube":true', '"lockedStaff":true', '"branches":["Tuzla","Marina","Nairobi"]']) if (r.agac.includes(iz)) sorunlar.push(`${ne} ${modul}: ${iz} var`);
        if (modul === "siparisler/page" && (k === "n" || k === "genel") && !r.agac.includes('"branches":["Tuzla","Marina"]')) sorunlar.push(`${ne} ${modul}: Tükendi'nin şubeleri yok`);
        // Sipariş satırının reçete bağlantısı canlı veriyle çizilir: kalemin reçetesi ancak ekran açıksa istemciye gider
        if (modul === "siparisler/page" && r.agac.includes('"deneme-kalemi|M"') !== acik) sorunlar.push(`${ne} ${modul}: reçete bağlantısı ${acik ? "yok" : "var"}`);
      }
    };
    try {
      await bak("t", false, "tek kafe");
      await db.insert(s.userBranchScopes).values({ userId: ids.t, branchId: "marina" });
      await bak("t", false, "iki kafe");
      await bak("n", true, "bütün Türk lirası şubeleri");
      await bak("genel", true, "genel yönetici");
      assert.deepEqual(sorunlar, []);
    } finally {
      await db.delete(s.userBranchScopes).where(and(eq(s.userBranchScopes.userId, ids.t), eq(s.userBranchScopes.branchId, "marina")));
      await db.delete(s.salesLines).where(eq(s.salesLines.id, satirlar[0].id));
      await db.delete(s.products).where(eq(s.products.id, urun.id));
      await db.delete(s.ingredients).where(eq(s.ingredients.id, malzeme.id));
      await db.delete(s.categories).where(eq(s.categories.id, kat.id));
    }
  });

  test("çalışma takvimi: Tuzla onun değilken Tümü'de ve online kanalda kendi şubesinin açık günü ve akşam saati", async () => {
    const { loadModel } = await import("../src/server/data/dataset");
    const { loadToday } = await import("../src/server/data/today");
    const takvim = async (k: Key, cerez: string) => olarak(k, cerez, async (me) => [(await loadModel()).settings.acikGun, (await loadToday(me)).facts.eveningHour]);
    const scopes = async (subeler: string[]) => {
      await db.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, ids.t));
      await db.insert(s.userBranchScopes).values(subeler.map((branchId) => ({ userId: ids.t, branchId })));
    };
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: "isletme.takvim", value: { openDays: 11, eveningHour: 17 }, updatedBy: "Deneme" },
      { branchId: "marina", grp: "isletme.takvim", value: { openDays: 22, eveningHour: 21 }, updatedBy: "Deneme" },
    ]);
    try {
      await scopes(["marina", "online"]);
      for (const cerez of [ALL_BRANCHES, "online", "marina", "tuzla"]) assert.deepEqual(await takvim("t", cerez), [22, 21], cerez);
      await scopes(["tuzla", "marina"]);
      assert.deepEqual(await takvim("t", ALL_BRANCHES), [11, 17]);
      assert.deepEqual(await takvim("t", "marina"), [22, 21]);
      for (const k of ["n", "genel"] as const) {
        assert.deepEqual(await takvim(k, ALL_BRANCHES), [11, 17], k);
        assert.deepEqual(await takvim(k, "online"), [11, 17], k);
      }
    } finally {
      await db.delete(s.branchSettings).where(eq(s.branchSettings.grp, "isletme.takvim"));
      await scopes(["tuzla"]);
    }
  });
});
