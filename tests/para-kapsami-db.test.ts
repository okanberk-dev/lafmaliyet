// "Tümü" yalnız ana para birimini toplar (P4; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1), gerçek Postgres'te.
// Kurulum para altın testlerinin veritabanıdır (tests/helpers/para-altin-db.ts): Tuzla, Marina, pasif "Kapalı Şube" (Türk
// lirası) ve ülkesi KE, para birimi KES olan etkin Nairobi (işaretli 777.777'lik verisiyle). Üstüne bu testin eki: Nairobi'nin
// denetim kaydı ve bildirim günlüğü satırı, işletme geneli (şubesiz) gider ve yatırım, pasif Türk lirası şubesinin kasa raporu
// ve yatırımı.
//
// Denetlenen (Türkiye altınlarının kendisi tests/para-altin*-db.test.ts'te):
// 1. Para DIŞI tablolar "Tümü"de Kenya'yı göstermeye devam eder: denetim kaydı, bildirim günlüğü, personel listesi.
// 2. Yabancı şube seçiliyken yalnız kendi verisi; işletme geneli (şubesiz, Türk lirası) kayıt görünmez.
// 3. Pasif Türk lirası şubesinin parası "Tümü"de kalır (pasif şubenin parası işletmenindir); pasif ya da etkin yabancı
//    şubeninki kalmaz.
// 4. Yabancı şube varken Tümü'nün para sorgusuna koşul eklenir; yokken eklenmediği tests/para-kapsami-yok-db.test.ts'te.
//
// PARA_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: PARA_KAPSAMI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-kapsami-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, KENYA_TUTAR, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.PARA_KAPSAMI_TEST_DATABASE_URL;
const skip = !SERVER_URL && "PARA_KAPSAMI_TEST_DATABASE_URL yok";

/** Pasif Türk lirası şubesinin işaretli tutarı */
const PASIF_TUTAR = 4_321;
/** İşletme geneli (şubesiz) giderin ve yatırımın işaretli tutarı */
const ORTAK_TUTAR = 6_543;

/** Veritabanının ham istemcisine giden sorgular (drizzle'ın sarmalayıcısı `client.unsafe`'i her sorguda yeniden okur) */
async function sorgulariYakala<T>(o: Ortam, fn: () => Promise<T>): Promise<{ out: T; sorgular: string[] }> {
  const client = o.db.$client as unknown as { unsafe: (q: string, ...rest: unknown[]) => unknown };
  const asil = client.unsafe;
  const sorgular: string[] = [];
  client.unsafe = (q: string, ...rest: unknown[]) => {
    sorgular.push(q);
    return asil.call(client, q, ...rest);
  };
  try {
    return { out: await fn(), sorgular };
  } finally {
    client.unsafe = asil;
  }
}


describe("para kapsamı: Kenya şubesi ve verisi var", { skip }, () => {
  let o: Ortam;
  const scope = () => import("../src/server/branch-scope");

  before(async () => {
    o = await kur(SERVER_URL!, `laffogato_para_kapsami_${process.pid}`, "verili");
    // Para dışı: Nairobi'nin denetim kaydı ve bildirim günlüğü satırı
    await o.db.insert(s.activityLog).values({ action: "Nairobi kasası açıldı", detail: "Nairobi denetim kaydı", branchId: KENYA.id });
    await o.db.insert(s.notificationLog).values({ key: "nairobi-gun-sonu", subject: "Nairobi gün sonu", branchId: KENYA.id });
    // İşletme geneli (şubesiz) gider ve yatırım
    const [{ id: cat }] = await o.db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).orderBy(s.expenseCategories.id).limit(1);
    await o.db.insert(s.expenseEntries).values({ date: o.seed.d1, categoryId: cat, amount: ORTAK_TUTAR, description: "İşletme geneli gider", branchId: null });
    await o.db.insert(s.investments).values({ name: "İşletme geneli yatırım", amount: ORTAK_TUTAR, date: o.seed.d1, branchId: null });
    // Pasif Türk lirası şubesinin kasa raporu ve yatırımı
    await o.db.insert(s.cashReports).values({ date: "2026-10-02", branchId: "kapali", zNo: "1", receipts: 3, zTotal: PASIF_TUTAR, cash: PASIF_TUTAR, card: 0, mealCard: 0, openingCash: 0, countedCash: PASIF_TUTAR, submittedByName: "Kapalı Kasa" });
    await o.db.insert(s.investments).values({ name: "Kapalı şube yatırımı", amount: PASIF_TUTAR, date: "2026-10-02", branchId: "kapali" });
  });
  after(async () => {
    await o?.kapat();
  });

  test("para dışı tablolar Tümü'de Kenya'yı da gösterir: denetim kaydı, bildirim günlüğü, personel listesi", async () => {
    const { branchWhere } = await scope();
    // Ayarlar › Etkinlik'in okuması (src/app/panel/ayarlar/page.tsx: branchWhere(s.activityLog.branchId, scope))
    const log = await o.db.select().from(s.activityLog).where(branchWhere(s.activityLog.branchId, ALL_BRANCHES));
    assert.ok(log.some((r) => r.branchId === KENYA.id), "Tümü'nün denetim kaydında Nairobi yok");
    const { recentNotifications } = await import("../src/server/notify/digest");
    assert.ok((await recentNotifications(50, ALL_BRANCHES)).some((r) => r.branchId === KENYA.id), "Tümü'nün bildirim günlüğünde Nairobi yok");
    assert.ok((await recentNotifications(50, KENYA.id)).every((r) => r.branchId === KENYA.id));
    const { listScopeStaff } = await import("../src/server/staff-docs");
    assert.ok((await listScopeStaff(o.db, ALL_BRANCHES)).some((r) => r.branchId === KENYA.id), "Tümü'nün personel listesinde (belgeler, vardiya) Nairobi yok");
  });

  test("para tabloları Tümü'de Kenya'yı göstermez: kasa satırları, avanslar, yatırımlar, modelin gideri ve personeli", async () => {
    const { tillRows } = await import("../src/server/data/cash-reports");
    const { listAdvances } = await import("../src/server/staff-advances");
    const { loadInvestments } = await import("../src/server/data/investments");
    const { loadModel } = await import("../src/server/data/dataset");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const { withBranchScope } = await scope();
    const [rows, advances, investments, model] = await withBranchScope(ALL_BRANCHES, () => Promise.all([tillRows(), listAdvances(o.db, ALL_BRANCHES), loadInvestments(ALL_BRANCHES, o.db), loadModel()]));
    assert.equal(rows.filter((r) => r.branchId === KENYA.id).length, 0, "Tümü'nün kasa satırlarında Nairobi");
    assert.equal(advances.filter((r) => r.branchId === KENYA.id).length, 0, "Tümü'nün avanslarında Nairobi");
    assert.equal(investments.filter((r) => r.branchId === KENYA.id).length, 0, "Tümü'nün yatırımlarında Nairobi");
    assert.equal((model.ds.expenseEntries ?? []).filter((e) => e.branchId === KENYA.id).length, 0, "Tümü'nün giderlerinde Nairobi");
    assert.equal(model.ds.staff.filter((x) => x.netSalary === KENYA_TUTAR).length, 0, "Tümü'nün personel giderinde Nairobi'nin maaşı");
    // İşletme geneli kayıt Tümü'de kalır
    assert.ok((model.ds.expenseEntries ?? []).some((e) => e.branchId === null && e.amount === ORTAK_TUTAR), "Tümü'de işletme geneli gider yok");
    assert.ok(investments.some((r) => r.branchId === null && r.amount === ORTAK_TUTAR), "Tümü'de işletme geneli yatırım yok");
  });

  test("pasif Türk lirası şubesinin parası Tümü'de kalır", async () => {
    const { tillRows } = await import("../src/server/data/cash-reports");
    const { loadInvestments } = await import("../src/server/data/investments");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const { withBranchScope } = await scope();
    const rows = await withBranchScope(ALL_BRANCHES, () => tillRows());
    assert.ok(rows.some((r) => r.branchId === "kapali" && r.zTotal === PASIF_TUTAR), "pasif şubenin kasa raporu Tümü'den düştü");
    assert.ok((await loadInvestments(ALL_BRANCHES, o.db)).some((r) => r.branchId === "kapali" && r.amount === PASIF_TUTAR), "pasif şubenin yatırımı Tümü'den düştü");
  });

  test("yabancı şube seçiliyken yalnız kendi verisi; işletme geneli kayıt görünmez", async () => {
    const { tillRows } = await import("../src/server/data/cash-reports");
    const { loadInvestments } = await import("../src/server/data/investments");
    const { loadModel } = await import("../src/server/data/dataset");
    const { listAdvances } = await import("../src/server/staff-advances");
    // Kipi "Tutarla göster" olsa da (işletme geneli kayıtlar alanı firma kipinde) yabancı şubede işletme geneli yok
    await girisYap(o, o.users.admin, KENYA.id);
    const { withBranchScope, withBranchView, sharedShownFor, areaScope } = await scope();
    await withBranchView({ ortak_gider: "firma", odemeler: "firma", karsilastirma: "firma", nakit: "firma" }, async () => {
      assert.equal(await sharedShownFor(KENYA.id), false, "yabancı şubede işletme geneli kayıt gösterildi");
      assert.equal(await sharedShownFor("marina"), true, "Türk lirası şubesinde firma kipi bozuldu");
      await withBranchScope(KENYA.id, async () => {
        assert.equal(await areaScope("odemeler"), KENYA.id, "yabancı şubede firma kipi Tümü'ye döndü");
        assert.equal(await areaScope("karsilastirma"), KENYA.id);
        const [rows, investments, model, advances] = await Promise.all([tillRows(), loadInvestments(KENYA.id, o.db, true), loadModel(), listAdvances(o.db, KENYA.id)]);
        assert.ok(rows.length > 0 && rows.every((r) => r.branchId === KENYA.id), "yabancı şubenin kasa satırları");
        assert.ok(investments.length > 0 && investments.every((r) => r.branchId === KENYA.id), "yabancı şubede işletme geneli yatırım");
        assert.ok((model.ds.expenseEntries ?? []).length > 0 && (model.ds.expenseEntries ?? []).every((e) => e.branchId === KENYA.id), "yabancı şubede işletme geneli gider");
        assert.ok(advances.length > 0 && advances.every((r) => r.branchId === KENYA.id));
      });
      await withBranchScope("marina", async () => {
        assert.equal(await areaScope("odemeler"), ALL_BRANCHES, "Türk lirası şubesinde firma kipi bozuldu");
      });
    });
  });

  test("yabancı şube seçiliyken Gelir-gider'in elle yazılan (işletme geneli, Türk lirası) hücreleri ve işletmenin ayları girmez", async () => {
    const { loadModel } = await import("../src/server/data/dataset");
    await girisYap(o, o.users.admin, KENYA.id);
    const { withBranchScope, withBranchView } = await scope();
    const ay = o.seed.month;
    // Kip "Tutarla göster" (firma): Türk lirası şubesinde işletme geneli payı bilgi satırında görünür, yabancı şubede görünmez
    const oku = () => withBranchView({ ortak_gider: "firma" }, () => withBranchScope(KENYA.id, () => loadModel()));
    const once = (await oku()).pnlMonth(ay);
    // pnl_entries şubesizdir: elle yazılan mal ve gider hücresi, silinmiş sabit giderin hücresi (işletme geneli)
    const yazilan = await o.db
      .insert(s.pnlEntries)
      .values([
        { month: ay, rowKey: "manual:diger_mal", amount: ORTAK_TUTAR },
        { month: ay, rowKey: "manual:su", amount: ORTAK_TUTAR },
        { month: ay, rowKey: "fixed:987654", amount: ORTAK_TUTAR },
        { month: ay, rowKey: "stopaj:987654", amount: ORTAK_TUTAR },
      ])
      .returning({ id: s.pnlEntries.id });
    try {
      const model = await oku();
      const pm = model.pnlMonth(ay);
      assert.equal(model.ds.pnlEntries.length, 0, "yabancı şubenin modelinde işletme geneli Gelir-gider hücresi");
      assert.equal(pm.purchases, once.purchases, "yabancı şubenin alınan malına Türk lirası hücresi eklendi");
      assert.deepEqual(pm.sections, once.sections, "yabancı şubenin gider bölümlerine Türk lirası hücresi eklendi");
      assert.equal(pm.shared.total, 0, "yabancı şubede işletme geneli payı (bilgi) tutarla");
      assert.deepEqual(pm.shared.parts, []);
      assert.equal(model.ds.sharedCostsHidden, true);
      assert.equal(model.ds.companyMonths, undefined, "yabancı şubenin modeli işletmenin (Türk lirası) aylarını taşıyor");
      // Türk lirası şubesinde aynı kipte işletme geneli payı görünür (kural yalnız yabancı şubeye)
      await girisYap(o, o.users.admin, "marina");
      const marina = await withBranchView({ ortak_gider: "firma" }, () => withBranchScope("marina", () => loadModel()));
      assert.ok(marina.ds.companyMonths !== undefined, "Türk lirası şubesinde işletmenin ayları düştü");
      assert.ok(marina.pnlMonth(ay).shared.parts.some((x) => x.key === "manual:su" && x.amount === ORTAK_TUTAR), "Türk lirası şubesinde işletme geneli payı bozuldu");
    } finally {
      for (const r of yazilan) await o.db.delete(s.pnlEntries).where(eq(s.pnlEntries.id, r.id));
    }
  });

  test("kasadan çıkan isteğinin olası tekrarı yöneticide de isteğin para birimiyle: Türk lirası isteğinde Nairobi'nin satırı yok", async () => {
    const { cashOutCards } = await import("../src/server/data/cash-out-requests");
    const satir = (amount: number) => ({ kind: "harcama", amount, store: "Deneme Market", description: null, receiptDate: null, receiptNo: null, vat: null, docType: "fis", categoryId: null, photoId: null });
    const istek = (branchId: string, amount: number, anahtar: string) => ({
      kind: "kasa-cikan" as const,
      subject: `cikan-yeni:${anahtar}`,
      day: o.seed.d1,
      title: "Kasadan çıkan isteği",
      payload: { op: "ekle", day: o.seed.d1, cashOutId: null, line: satir(amount), before: null, branchId },
      requestedByName: "Deneme Personel",
    });
    const yazilan = await o.db
      .insert(s.staffRequests)
      .values([istek("tuzla", KENYA_TUTAR, "tr-kenya-tutari"), istek(KENYA.id, ORTAK_TUTAR, "ke-ortak-tutar"), istek(KENYA.id, KENYA_TUTAR, "ke-kendi")])
      .returning({ id: s.staffRequests.id });
    try {
      // Yönetici (bütün kategoriler): kartın şubesi isteğin şubesi
      const kartlar = await cashOutCards(new Date(`${o.seed.d1}T12:00:00+03:00`));
      const tekrarOf = (id: number) => {
        const c = kartlar.find((k) => k.id === id);
        assert.ok(c && c.kind === "kasa-cikan", `kart ${id}`);
        return c.context.duplicates;
      };
      const [tr, keOrtak, keKendi] = yazilan.map((r) => tekrarOf(r.id));
      assert.ok(!tr.some((d) => d.includes("Nairobi")), `Türk lirası isteğinde Nairobi'nin satırı tekrar sayıldı: ${tr.join(" | ")}`);
      assert.ok(!keOrtak.some((d) => d.includes("İşletme geneli")), `yabancı şubenin isteğinde işletme geneli gider tekrar sayıldı: ${keOrtak.join(" | ")}`);
      assert.ok(keKendi.some((d) => d.includes("Nairobi")), `yabancı şubenin kendi satırı tekrar sayılmadı: ${keKendi.join(" | ")}`);
    } finally {
      for (const r of yazilan) await o.db.delete(s.staffRequests).where(eq(s.staffRequests.id, r.id));
    }
  });

  test("yabancı şube varken Tümü'nün para sorgusu yabancı şubeleri dışarıda bırakır (koşul eklenir)", async () => {
    const { tillRows } = await import("../src/server/data/cash-reports");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const { withBranchScope } = await scope();
    const { sorgular } = await sorgulariYakala(o, () => withBranchScope(ALL_BRANCHES, () => tillRows()));
    assert.ok(sorgular.some((q) => /from "cash_reports"/.test(q) && /"branch_id" not in \(/.test(q)), "kasa raporlarının sorgusunda koşul yok");
  });
});
