// Yöneticinin şube kapsamı: sızıntı süpürmesi (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te. Öbür dosyalar
// alan alan sınar; bu dosya kaydın kendisini gezer: panelin bütün sayfaları ve kabuk (menü, şube seçici, komut paleti) iki kafe
// ve iki yurt dışı mağazasıyla, her şubede "IZ-<şube>" izli kayıtlarla çizilir. İstemciye giden veri de taranır.
// - sınırlı yönetici: açık (KAPSAMLI_YUZEYLER) her sayfada şubeleri dışındaki iz, ad ve kimlik yok; kaydı olmayan sayfa açılmaz;
//   öbür şubenin kaydı kimliğiyle açılmaz (yeni sayfa da kendiliğinden süpürmeye girer);
// - asıl yönetici ile bütün şubeleri gören yönetici: her sayfada aynı veri, bütün şubeler;
// - müdür ve personel: kendi şubesinin verisi gelir, öbür şubelerin izi gelmez.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-sizinti-db.test.ts

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { kasaStokKey } from "../src/lib/perakende/stok-kasa";
import { addDays } from "../src/lib/reminders";
import { KAPSAMLI_YUZEYLER } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";
import { agacMetni, coz, istemciKancalari } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_sizinti_${process.pid}`;
const ASIL = "asil@ornek.com";
const SECRET = randomBytes(32).toString("hex");

const SUBELER = ["tuzla", "marina", "nairobi", "mombasa"] as const;
type Sube = (typeof SUBELER)[number];
const MAGAZALAR = ["nairobi", "mombasa"] as const;
const AD: Record<Sube, string> = { tuzla: "Tuzla", marina: "Marina", nairobi: "Nairobi", mombasa: "Mombasa" };

// "asil" ile "genel" aynı hesaptır: asıl yönetici, sayfa çizilirken ortam değişkeninin gösterdiği kişidir (fark yalnız bundan)
type Kisi = "genel" | "n" | "l" | "t" | "ikiMagaza" | "magazaKanal" | "kanal" | "mudur" | "personel" | "magazaMuduru";
const KISILER: Record<Kisi, { role: "admin" | "manager" | "staff"; branchId: Sube | null; branchScoped: boolean; gorur: readonly Sube[] }> = {
  genel: { role: "admin", branchId: null, branchScoped: false, gorur: SUBELER },
  // Bütün Türk lirası şubeleri (işletme geneli de onun)
  n: { role: "admin", branchId: null, branchScoped: true, gorur: ["tuzla", "marina"] },
  // Tek yurt dışı mağazası
  l: { role: "admin", branchId: null, branchScoped: true, gorur: ["nairobi"] },
  // Tek kafe (işletme geneli onun değil)
  t: { role: "admin", branchId: null, branchScoped: true, gorur: ["tuzla"] },
  // Kafesi olmayan kümeler: iki mağaza, mağaza ile online kanal, yalnız online kanal
  ikiMagaza: { role: "admin", branchId: null, branchScoped: true, gorur: ["nairobi", "mombasa"] },
  magazaKanal: { role: "admin", branchId: null, branchScoped: true, gorur: ["nairobi"] },
  kanal: { role: "admin", branchId: null, branchScoped: true, gorur: [] },
  mudur: { role: "manager", branchId: "tuzla", branchScoped: false, gorur: ["tuzla"] },
  personel: { role: "staff", branchId: "marina", branchScoped: false, gorur: ["marina"] },
  magazaMuduru: { role: "manager", branchId: "nairobi", branchScoped: false, gorur: ["nairobi"] },
};

/** Kafelerin ortak kataloğu: kafesi olmayan sınırlı yönetici hammaddeyi, online kanalı da yoksa menüyü hiçbir sayfada görmez */
const KAFE_MALZEMESI = "Deneme hammadde";
const katalogIzi = (adlar: string) => new RegExp(`.{0,60}(?:${adlar}).{0,40}`, "i");

/** Panelin bütün sayfaları (dosya sisteminden: yeni sayfa kendiliğinden süpürmeye girer) */
const SAYFALAR = (readdirSync("src/app/panel", { recursive: true }) as string[])
  .filter((f) => /(^|\/)page\.tsx$/.test(f))
  .map((f) => `/panel/${f}`.replace(/\/page\.tsx$/, ""))
  .sort();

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

describe("Yöneticinin şube kapsamı: sızıntı süpürmesi", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let jar = new Jar();
  const ids = {} as Record<Kisi, number>;
  const bugun = businessDate();
  const dun = addDays(bugun, -1);
  const ay = dun.slice(0, 7);
  /** Kimlikle açılan sayfanın (yol) o şubedeki kaydı */
  const kimlik: Record<string, Partial<Record<Sube, string>>> = {};
  let kafeUrunu = "";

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
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    istemciKancalari("/panel");
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    for (const [i, id] of MAGAZALAR.entries())
      await db.insert(s.branches).values({ id, name: AD[id], kind: "fiziksel", posSource: "asilpos", sortOrder: 4 + i, currency: "KES", country: "KE", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"], active: true, email: `${id}@ornek.com` });

    for (const k of Object.keys(KISILER) as Kisi[]) {
      const { role, branchId, branchScoped } = KISILER[k];
      ids[k] = (await db.insert(s.users).values({ name: `Deneme ${k}`, email: `${k}@ornek.com`, role, branchId, branchScoped, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    }
    await db.insert(s.userBranchScopes).values([...["online", "tuzla", "marina"].map((branchId) => ({ userId: ids.n, branchId })), { userId: ids.l, branchId: "nairobi" }, { userId: ids.t, branchId: "tuzla" }, ...["nairobi", "mombasa"].map((branchId) => ({ userId: ids.ikiMagaza, branchId })), ...["nairobi", "online"].map((branchId) => ({ userId: ids.magazaKanal, branchId })), { userId: ids.kanal, branchId: "online" }]);

    const kategori = (await db.insert(s.expenseCategories).values({ name: "Deneme gideri", section: "genel", sortOrder: 50 }).returning({ id: s.expenseCategories.id }))[0].id;
    const cari = (await db.insert(s.suppliers).values({ name: "Deneme tedarikçi", key: "deneme-tedarikci" }).returning({ id: s.suppliers.id }))[0].id;
    await db.insert(s.supplierEntries).values({ supplierId: cari, kind: "borc", date: dun, amount: 90, description: "Deneme borcu", costMode: "fatura", createdByName: "x" });
    const urunGrubu = (await db.insert(s.categories).values({ name: "Deneme kahve" }).returning({ id: s.categories.id }))[0].id;
    kafeUrunu = String((await db.insert(s.products).values({ categoryId: urunGrubu, name: "Deneme latte", size: "M", price: 100 }).returning({ id: s.products.id }))[0].id);
    const liste = async (name: string, branchId: Sube | null) => {
      const [t] = await db.insert(s.checklistTemplates).values({ name, branchId, opensAt: "05:00", dueAt: "23:00", activeFrom: new Date("2026-01-01T00:00:00Z") }).returning({ id: s.checklistTemplates.id });
      const [m] = await db.insert(s.checklistItems).values({ templateId: t.id, label: `${name} maddesi`, type: "check" }).returning({ id: s.checklistItems.id });
      return { t: t.id, m: m.id };
    };
    const ortakListe = await liste("Ortak deneme listesi", null);
    const kaydet = (yol: string, b: Sube, id: string | number) => ((kimlik[yol] ??= {})[b] = String(id));

    for (const [i, b] of SUBELER.entries()) {
      const iz = `IZ-${b}`;
      const n = i + 1;
      await db.insert(s.users).values({ name: `${iz} hesap`, email: `iz-${b}@ornek.com`, role: "staff", branchId: b, passwordHash: "x" });
      kaydet("/panel/subeler/[id]", b, b);
      await db.insert(s.invoices).values({ date: dun, supplier: `${iz} firma`, description: iz, invoiceNo: `${iz}-1`, category: "Hammadde & İçecek", amount: 100 + n, payable: 120 + n, unpaid: true, note: iz, dueDate: addDays(bugun, 2), branchId: b, companyWide: false });
      await db.insert(s.expenseEntries).values({ date: dun, categoryId: kategori, description: `${iz} harcama`, amount: 30 + n, branchId: b, createdBy: iz });
      const [sabit] = await db.insert(s.fixedExpenses).values({ name: `${iz} sabit`, section: "genel", amount: 40 + n, note: iz, branchId: b, sortOrder: n }).returning({ id: s.fixedExpenses.id });
      await db.insert(s.fixedExpenseVersions).values({ fixedExpenseId: sabit.id, fromMonth: ay, period: "aylik", amount: 45 + n });
      await db.insert(s.investments).values({ name: `${iz} yatırım`, amount: 50 + n, note: iz, branchId: b });
      await db.insert(s.reminders).values({ title: `${iz} ödeme`, amount: 60 + n, dueDate: addDays(bugun, 1), anchorDate: addDays(bugun, 1), repeat: "monthly", note: iz, branchId: b });
      await db.insert(s.months).values({ month: ay, branchId: b, openDays: 20, posRevenue: 1000 * n, note: `${iz} ay notu` });
      await db.insert(s.salesLines).values({ month: ay, branchId: b, posName: `${iz} ürün`, qty: 3, revenue: 300 + n, note: iz });
      await db.insert(s.posDailySales).values({ date: dun, branchId: b, posName: `${iz} kasa ürünü`, qty: 1, revenue: 10 });
      await db.insert(s.cashReports).values({ date: dun, branchId: b, zTotal: 100 * n, cash: 100 * n, countedCash: 100 * n - 7, cashDiff: -7, handedOver: 10, handedTo: iz, note: `${iz} rapor`, submittedByName: iz, countedByName: iz, revision: 1 });
      await db.insert(s.cashOuts).values({ date: dun, branchId: b, amount: 5, kind: "teslim", description: iz, createdByName: iz });
      await db.insert(s.wasteEntries).values({ date: dun, branchId: b, kind: "zayi", name: `${iz} zayi`, qty: 1, unit: "adet", createdByName: iz });
      for (const [gun, status] of [[-5, "pending"], [-6, "rejected"]] as const) {
        const date = addDays(bugun, gun);
        await db.insert(s.staffRequests).values({ kind: "kapali-gun", subject: b === "tuzla" ? `gun:${date}` : `gun:${date}:${b}`, day: date, title: iz, payload: { date, reason: iz, branchId: b }, requestedByName: iz, status, ...(status === "rejected" ? { reviewedAt: new Date(), reviewedByName: iz } : {}) });
      }
      await db.insert(s.specialDays).values({ dateFrom: addDays(bugun, 20), dateTo: addDays(bugun, 20), kind: "kapali", title: `${iz} kapalı`, effect: -1, branchId: b, createdByName: iz });
      await db.insert(s.shifts).values({ date: bugun, branchId: b, personRef: `n:${iz}`, personName: iz, kind: "work", startMin: 600, endMin: 900 });
      const l = await liste(`${iz} liste`, b);
      kaydet("/panel/kontrol/[id]", b, l.t);
      kaydet("/panel/kontrol/duzenle/[id]", b, l.t);
      for (const { t, m } of [l, ortakListe]) {
        const [run] = await db.insert(s.checklistRuns).values({ templateId: t, date: bugun, branchId: b, name: `${iz} kayıt`, opensAt: "05:00", dueAt: "23:00", items: [{ id: m, label: `${iz} madde`, type: "check", section: null, hint: null, required: true, unit: null, min: null, max: null }] as never }).returning({ id: s.checklistRuns.id });
        await db.insert(s.checklistAnswers).values({ runId: run.id, itemId: m, note: iz, answeredByName: iz });
      }
      const [p] = await db.insert(s.staff).values({ name: `${iz} personel`, netSalary: 1000, startMonth: ay, branchId: b }).returning({ id: s.staff.id });
      await db.insert(s.staffAdvances).values({ staffId: p.id, kind: "avans", amount: 10, date: dun, note: iz, createdByName: iz });
      await db.insert(s.staffDocuments).values({ staffId: p.id, kind: "hijyen", label: iz, note: iz, validUntil: addDays(bugun, 10), createdByName: iz });
      await db.insert(s.activityLog).values({ userName: iz, action: "Kasa raporu", detail: `${iz} kaydı`, branchId: b });
      await db.insert(s.notificationRecipients).values({ email: `adres-${iz.toLowerCase()}@ornek.com`, branchIds: [b], active: true });
    }

    // Kafelerin AsilPOS kasası, geçiş günü, sayımı ve gün sonları (Tahmini stok ve Ayarlar'ın kasa kartı); şubeler arası transfer
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const [malzeme] = await db.insert(s.ingredients).values({ name: KAFE_MALZEMESI, unit: "ml", countUnit: "LT", category: "Süt" }).returning({ id: s.ingredients.id });
    for (const b of ["tuzla", "marina"] as const) {
      await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: addDays(bugun, -40) }, "x"));
      await db.insert(s.stockCounts).values({ month: addDays(`${ay}-01`, -1).slice(0, 7), branchId: b, ingredientId: malzeme.id, qty: 41_500, factor: 1 });
      await db.insert(s.posDayReports).values({ date: dun, branchId: b, z: { zNo: 41, zTotal: 98_765, receiptCount: 321, openedAt: `${dun}T07:00:00.000Z`, closedAt: `${dun}T21:00:00.000Z` }, payments: [], ikram: [], source: "asilpos" } as never);
      await db.insert(s.stockEntries).values({ branchId: b, date: dun, ingredientId: malzeme.id, kind: "transfer", qty: b === "tuzla" ? 5 : -5, enteredQty: b === "tuzla" ? 5 : -5, enteredUnit: "ml", transferKey: "deneme-transfer", createdByName: "x" } as never);
    }

    // Mağazalar: ürün, iç depo, açık sayım, tamamlanmayı bekleyen çıkış, tamamlanmış mal kabul ve depo transferi
    const katalog = await import("../src/server/perakende/katalog");
    const belge = await import("../src/server/perakende/stok-belgesi");
    const depo = await import("../src/server/perakende/ic-depo");
    const ana = { id: ids.genel, name: "Deneme genel", role: "admin" as const };
    for (const [i, b] of MAGAZALAR.entries()) {
      const iz = `IZ-${b}`;
      await db.insert(s.integrationState).values({ key: kasaStokKey(b), value: { seviye: 3, at: new Date().toISOString() } });
      const barkod = i === 0 ? "8680000000013" : "8680000000099";
      const urun = (await katalog.urunOlustur(ana, b, { ad: `${iz} havlu`, sku: `${iz}-1`, barkod, fiyat: 100_000 + i * 100, alisMaliyeti: 40_000 + i * 100 }, db)).urun;
      kaydet("/panel/magaza/urunler/[id]", b, urun.id);
      const d = await depo.depoKaydet(ana, b, { ad: `${iz} depo`, kod: null, not: null }, db);
      const okut = async (id: number) =>
        belge.okutmalariYaz(ana, id, { cihaz: "tel-0123456789abcdef0001", cihazAdi: null, gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), barkod, adet: 2, geriAlinan: null, bolum: null, zaman: new Date().toISOString() }] }, db);
      const sayim = await belge.belgeAc(ana, b, { tur: "sayim", kapsam: "tam", not: iz }, db);
      kaydet("/panel/magaza/sayim/[id]", b, sayim.id);
      kaydet("/panel/magaza/sayim/[id]/dosya", b, sayim.id);
      const cikis = await belge.belgeAc(ana, b, { tur: "cikis", neden: "hasar", not: iz }, db);
      await okut(cikis.id);
      kaydet("/panel/magaza/stok-cikisi/[id]", b, cikis.id);
      const kabul = await belge.belgeAc(ana, b, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: `${iz}-F1`, tedarikciAdi: `${iz} supplier` }, db);
      await okut(kabul.id);
      kaydet("/panel/magaza/mal-kabul/[id]", b, kabul.id);
      const transfer = await belge.belgeAc(ana, b, { tur: "transfer", hedefDepo: d.id }, db);
      await okut(transfer.id);
      kaydet("/panel/magaza/depo-transferi/[id]", b, transfer.id);
    }
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  type Cizim = { agac: string } | { kapali: string };
  /** Sayfanın sunucu ağacı kişi olarak (istemciye giden prop'lar dahil); kapısı kapalıysa gittiği adres ya da "yok" */
  const ciz = async (k: Kisi, yol: string, o: { cerez?: string | null; sp?: Record<string, string>; id?: string; asil?: boolean } = {}): Promise<Cizim> => {
    process.env.LADMIN_ANA_ADMIN = o.asil ? `${k}@ornek.com` : ASIL;
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
    if (o.cerez) jar.set(BRANCH_COOKIE, o.cerez);
    return tutucu.kisiDeposu.run({}, async () => {
      try {
        if (yol === "kabuk") {
          const Kabuk = ((await import("../src/app/panel/layout")) as unknown as { default: (p: unknown) => unknown }).default;
          return { agac: agacMetni(await coz(Kabuk({ children: null }))) };
        }
        const Sayfa = ((await import(`../src/app${yol}/page`)) as { default: (p: unknown) => unknown }).default;
        const params = { id: o.id ?? "0", cari: "deneme-tedarikci" };
        return { agac: agacMetni(await coz(Sayfa({ params: Promise.resolve(params), searchParams: Promise.resolve(o.sp ?? {}) }))) };
      } catch (e) {
        if ((e as Error).message === "NEXT_REDIRECT") return { kapali: (e as Error & { to: string }).to };
        if ((e as Error).message === "NEXT_NOT_FOUND") return { kapali: "yok" };
        throw new Error(`${k} ${yol}: ${(e as Error).message}`, { cause: e });
      }
    });
  };
  /** Kimlikle açılan sayfada verilecek kayıt: şubenin kaydı; ürün sayfası kafenin ortak kataloğu */
  const kayitOf = (yol: string, b: Sube): string | undefined => (yol === "/panel/urunler/[id]" ? kafeUrunu : kimlik[yol]?.[b]);
  /** Metinde kişinin görmediği şubelerin izi, adı ya da kimliği (boşsa sızıntı yok) */
  const sizinti = (r: Cizim, k: Kisi): string[] => {
    if ("kapali" in r) return SUBELER.filter((b) => !KISILER[k].gorur.includes(b) && r.kapali.includes(b));
    return SUBELER.filter((b) => !KISILER[k].gorur.includes(b)).flatMap((b) => new RegExp(`.{0,60}(?:iz-${b}|"${b}"|\\b${AD[b]}\\b).{0,40}`, "i").exec(r.agac)?.[0] ?? []);
  };

  /** Çizimin saatten bağımsız metni (sayfanın "şimdi"si iki çizimde ayrıdır) */
  const sabitMetin = (r: Cizim) => JSON.stringify(r).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "AN").replace(/\b1[6-9]\d{11}\b/g, "MS");
  /** Çizimdeki kayıt izleri, geçtiği sırayla */
  const izler = (r: Cizim) => ("agac" in r ? (r.agac.match(/iz-(?:tuzla|marina|nairobi|mombasa)/gi) ?? []) : []);

  test("sınırlı yönetici: açık her sayfada ve kabukta öbür şubelerin izi, adı ve kimliği yok; kendi kayıtları gelir", async () => {
    const sorunlar: string[] = [];
    let kendi = 0;
    for (const k of ["n", "l"] as const) {
      const disi = k === "n" ? "nairobi" : "mombasa";
      for (const yol of ["kabuk", ...Object.keys(KAPSAMLI_YUZEYLER)]) {
        const bizim = KISILER[k].gorur[0];
        for (const [cerez, sp] of [[null, {}], [disi, { sube: disi, ay }], [k === "l" ? "tuzla" : ALL_BRANCHES, { sube: ALL_BRANCHES }], [bizim, { ay }]] as const) {
          const r = await ciz(k, yol, { cerez, sp, id: kayitOf(yol, bizim) });
          sorunlar.push(...sizinti(r, k).map((x) => `${k} ${yol} (${cerez}): ${x}`));
          if ("agac" in r && r.agac.includes(`IZ-${bizim}`)) kendi++;
          if (KAPSAMLI_YUZEYLER[yol] === "isletme" && k === "l" && "kapali" in r && r.kapali !== dal.KAPSAM_DISI_YOLU) sorunlar.push(`${k} ${yol}: ${r.kapali}`);
        }
      }
    }
    assert.deepEqual(sorunlar, []);
    assert.ok(kendi > 100, `kendi kayıtlarını gösteren çizim: ${kendi}`);
  });

  test("kafesi olmayan sınırlı yönetici (iki mağaza, mağaza ile kanal, yalnız kanal): kafelerin kaydı, adı ve kataloğu hiçbir sayfada yok", async () => {
    const sorunlar: string[] = [];
    const tara = async (k: Kisi, not = "") => {
      for (const yol of ["kabuk", ...Object.keys(KAPSAMLI_YUZEYLER)])
        for (const cerez of [null, "online", ALL_BRANCHES, "tuzla"]) {
          const r = await ciz(k, yol, { cerez, id: kayitOf(yol, KISILER[k].gorur[0] ?? "tuzla") });
          sorunlar.push(...sizinti(r, k).map((x) => `${k}${not} ${yol} (${cerez}): ${x}`));
          const katalog = "agac" in r ? katalogIzi(k === "ikiMagaza" || k === "l" ? `${KAFE_MALZEMESI}|Deneme latte|Deneme kahve` : KAFE_MALZEMESI).exec(r.agac)?.[0] : null;
          if (katalog) sorunlar.push(`${k}${not} ${yol} (${cerez}): ${katalog}`);
        }
    };
    for (const k of ["ikiMagaza", "magazaKanal", "kanal", "l"] as const) await tara(k);
    // Aynı mağazalar Türk lirasıyla (konsolun çok şubeli kümede izin verdiği hâl): para birimi kapısı hiçbir ekranı kapatmaz
    await db.update(s.branches).set({ currency: "TRY", country: "TR", locale: "tr" }).where(inArray(s.branches.id, [...MAGAZALAR]));
    try {
      await tara("ikiMagaza", " (TL)");
      await tara("magazaKanal", " (TL)");
      await tara("l", " (TL)");
    } finally {
      await db.update(s.branches).set({ currency: "KES", country: "KE", locale: "en" }).where(inArray(s.branches.id, [...MAGAZALAR]));
    }
    assert.deepEqual(sorunlar, []);
  });

  test("Personelin Yardım'ı: mağazayla sınırlı yöneticide kafe adımları yok, müdürün kartı var; kafeyle sınırlı yöneticide ve genel yöneticide kafe adımları", async () => {
    const yardim = async (k: Kisi, cerez: string | null = null) => {
      const r = await ciz(k, "/panel/yardim/personel", { cerez });
      assert.ok("agac" in r, k);
      return r.agac;
    };
    for (const k of ["l", "ikiMagaza"] as const) {
      const agac = await yardim(k);
      assert.doesNotMatch(agac, /Bar ekranı açık kalsın|Akşam kasa raporu|Zayi ve ikram/, k);
      assert.match(agac, /Müdür ne yapar\?/, k);
    }
    const t = await yardim("t");
    assert.match(t, /Bar ekranı açık kalsın/);
    assert.match(t, /Müdür ne yapar\?/);
    const genel = await yardim("genel");
    assert.match(genel, /Bar ekranı açık kalsın/);
    assert.doesNotMatch(genel, /Müdür ne yapar\?|Müdür olarak/, "bütün şubeleri gören yöneticide bugünkü gibi");
    const mudur = await yardim("mudur");
    assert.match(mudur, /Müdür olarak/);
  });

  test("tek kafeyle sınırlı yönetici: öbür kafenin kasa kartı, transferdeki adı ve kimliği yok; kendi kasası gelir", async () => {
    const { forgetPosTills } = await import("../src/server/pos/tills");
    const sorunlar: string[] = [];
    for (const kaynak of ["asilpos", "modpos"] as const) {
      await db.update(s.branches).set({ posSource: kaynak }).where(eq(s.branches.id, "tuzla"));
      forgetPosTills();
      for (const yol of ["kabuk", ...Object.keys(KAPSAMLI_YUZEYLER)]) {
        const r = await ciz("t", yol, { id: kayitOf(yol, "tuzla") });
        sorunlar.push(...sizinti(r, "t").map((x) => `${kaynak} ${yol}: ${x}`));
        if (kaynak === "asilpos" && "agac" in r && yol === "/panel/ayarlar") assert.match(r.agac, /98765/, "kendi kasasının günü");
        if ("agac" in r && yol === "/panel/sayim/mal-girisi") {
          assert.match(r.agac, /başka bir şube/);
          assert.doesNotMatch(r.agac, /iki şubedeki satırı/, "iptal düğmesi yok: öbür ucu onun değil");
        }
      }
    }
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    forgetPosTills();
    assert.deepEqual(sorunlar, []);
  });

  test("sınırlı yönetici: kaydı olmayan sayfa açılmaz; öbür şubenin kaydı kimliğiyle açılmaz", async () => {
    const sorunlar: string[] = [];
    for (const k of ["n", "l"] as const) {
      for (const yol of SAYFALAR.filter((y) => !(y in KAPSAMLI_YUZEYLER))) {
        const r = await ciz(k, yol);
        // Eski adresler (şube ekleme, özel günler) veri okumadan yönlendirir. Yurt dışı şubesinde ekran önce para biriminden
        // kapanabilir: veri okumayan kart
        if ("agac" in r && !/"on":\[[^\]]*\],"locked":true/.test(r.agac)) sorunlar.push(`${k} ${yol}: açık`);
        sorunlar.push(...sizinti(r, k).map((x) => `${k} ${yol}: ${x}`));
      }
      for (const [yol, kayitlar] of Object.entries(kimlik))
        for (const [b, id] of Object.entries(kayitlar) as [Sube, string][]) {
          if (KISILER[k].gorur.includes(b)) continue;
          for (const cerez of [null, b]) sorunlar.push(...sizinti(await ciz(k, yol, { cerez, id }), k).map((x) => `${k} ${yol} ${b} (${cerez}): ${x}`));
        }
    }
    assert.deepEqual(sorunlar, []);
  });

  test("asıl yönetici ile bütün şubeleri gören yönetici: her sayfada aynı veri; bütün şubelerin kaydı", async () => {
    const farkli = new Set<string>();
    const izFarki: string[] = [];
    const gorulen = new Set<string>();
    for (const yol of ["kabuk", ...SAYFALAR])
      for (const b of [null, ...SUBELER]) {
        const o = { cerez: b, id: kayitOf(yol, b ?? "tuzla") };
        const genel = await ciz("genel", yol, o);
        const asil = await ciz("genel", yol, { ...o, asil: true });
        if (sabitMetin(genel) !== sabitMetin(asil)) farkli.add(yol);
        if (String(izler(genel)) !== String(izler(asil))) izFarki.push(`${yol} (${b ?? "Tümü"})`);
        if (b === null && "agac" in genel) for (const x of SUBELER) if (genel.agac.includes(`IZ-${x}`)) gorulen.add(`${x} ${yol}`);
      }
    assert.deepEqual(izFarki, [], "kayıtlar aynı");
    // Yalnız asıl yöneticinin işi olan düğme ve bağlantılar (konsol adresi, kasa anahtarı, kendi e-postasının kilidi)
    assert.deepEqual([...farkli].sort(), ["/panel/ayarlar", "/panel/hesap", "/panel/kullanicilar", "/panel/sube-ekleme", "/panel/subeler", "/panel/subeler/[id]"]);
    for (const b of SUBELER) for (const yol of ["/panel/kullanicilar", "/panel/onaylar", "/panel/ayarlar", "/panel/personel/belgeler"]) assert.ok(gorulen.has(`${b} ${yol}`), `${b} ${yol}`);
  });

  test("müdür ve personel: kendi şubesinin kaydı gelir, öbür şubelerin izi gelmez", async () => {
    const sorunlar: string[] = [];
    const kendi: Record<string, number> = {};
    for (const k of ["mudur", "personel", "magazaMuduru"] as const) {
      const bizim = KISILER[k].branchId!;
      for (const yol of ["kabuk", ...SAYFALAR])
        for (const cerez of [null, k === "magazaMuduru" ? "mombasa" : "nairobi"]) {
          const r = await ciz(k, yol, { cerez, id: kayitOf(yol, bizim) });
          // Şube listesi (ad ve kimlik) kabukta ve kapalı kartta bugün de gider; kayıt gitmez
          sorunlar.push(...izler(r).filter((x) => x.toLowerCase() !== `iz-${bizim}`).map((x) => `${k} ${yol} (${cerez}): ${x}`));
          if ("agac" in r && r.agac.includes(`IZ-${bizim}`)) kendi[k] = (kendi[k] ?? 0) + 1;
        }
    }
    assert.deepEqual(sorunlar, []);
    for (const k of ["mudur", "personel", "magazaMuduru"]) assert.ok((kendi[k] ?? 0) > 5, `${k}: ${kendi[k] ?? 0}`);
  });
});
