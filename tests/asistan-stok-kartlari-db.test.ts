// Panel asistanının stok ve tutarlılık kartları gerçek Postgres'te ve gerçek eylemlerle (T25; docs/ASISTAN-ISLEMLER.md
// § 2.7): kritik stok eşiği, faturanın şubesi, "Alım yok (0)", bulgu yaz ve bulguyu çöz. Kart hiçbir şey yazmaz; onay bir kez
// yazar ve yeniden okununca tutar; kartın gördüğü değiştiyse hiçbir şey yazılmaz; Geri al eski hâli döndürür, sonradan
// değişmişi ezmez. Ortak testler ve oturum taklidi tests/helpers/kart-db.ts'te; saat 18 Aralık 2026 Cuma'da durur.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Çalıştırma: npm run test:db -- tests/asistan-stok-kartlari-db.test.ts

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { and, eq } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { CLOSED_PERIODS_KEY } from "../src/lib/closed-period";
import { NO_PURCHASE_NOTE } from "../src/lib/purchase-notes";
import * as s from "../src/server/db/schema";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";
import { kartTezgahi, type Vaka } from "./helpers/kart-db";

const URL_ = process.env.ASISTAN_TEST_DATABASE_URL;

describe("asistanın stok ve tutarlılık kartları: veritabanında", { skip: !URL_ && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  const x = kartTezgahi({
    ad: "asistan_stok",
    url: URL_,
    now: "2026-12-18T12:00:00+03:00",
    bosalt: "ingredients, stock_thresholds, invoices, purchase_quantities, stock_counts, findings, suppliers, months",
    tablolar,
    tohum: async () => {
      // Marina'nın kasası AsilPOS'ta: tahmini stoğu (ve eşiği) olan şube; Tuzla'nınki yok
      await x.t.db.insert(s.branchSettings).values({ branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" });
    },
  });
  const db = () => x.t.db;

  /** Kartların dokunabildiği bütün kayıtlar (yazım anları ve yazanın adı dışında) */
  async function tablolar() {
    return {
      esik: (await db().select().from(s.stockThresholds).orderBy(s.stockThresholds.branchId, s.stockThresholds.ingredientId)).map((e) => [e.branchId, e.ingredientId, e.qty]),
      fatura: (await db().select().from(s.invoices).orderBy(s.invoices.id)).map((f) => [f.id, f.supplier, f.payable, f.category, f.branchId, f.companyWide]),
      alim: (await db().select().from(s.purchaseQuantities).orderBy(s.purchaseQuantities.month, s.purchaseQuantities.ingredientId)).map((a) => [a.month, a.ingredientId, a.qty, a.note]),
      bulgu: (await db().select().from(s.findings).orderBy(s.findings.id)).map((b) => [b.section, b.title, b.detail, b.resolved]),
      sayim: (await db().select().from(s.stockCounts).orderBy(s.stockCounts.id)).map((c) => [c.branchId, c.month, c.ingredientId, c.qty]),
      tedarikci: (await db().select().from(s.suppliers).orderBy(s.suppliers.id)).map((t) => [t.name, t.defaultBranchId, t.defaultCompanyWide]),
    };
  }

  // ------------------------------------------------ kayıtlar

  const malzeme = (y: Partial<typeof s.ingredients.$inferInsert> = {}) => db().insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "ml", countUnit: "LT", packagePrice: 40, packageSize: 1_000, ...y });
  const malzemeYaz = (set: Partial<typeof s.ingredients.$inferInsert>) => () => db().update(s.ingredients).set(set).where(eq(s.ingredients.id, 1));
  const esik = (qty: number, branchId = "marina") => () => db().insert(s.stockThresholds).values({ branchId, ingredientId: 1, qty }).onConflictDoUpdate({ target: [s.stockThresholds.branchId, s.stockThresholds.ingredientId], set: { qty } });
  const fatura = (y: Partial<typeof s.invoices.$inferInsert> = {}) => db().insert(s.invoices).values({ date: "2026-12-02", supplier: "Kuzey Süt", invoiceNo: "KS-104", category: GOODS_CATEGORIES[0], amount: 600, payable: 600, unpaid: true, branchId: "tuzla", ...y });
  const faturaYaz = (set: Partial<typeof s.invoices.$inferInsert>) => () => db().update(s.invoices).set(set).where(eq(s.invoices.id, 1));
  const say = (month: string, qty: number, branchId = "tuzla") => db().insert(s.stockCounts).values({ month, ingredientId: 1, qty, factor: 1_000, branchId });
  /** Ekim ve kasım sayılmış, kasım alımı girilmemiş süt */
  const sayilmisSut = async () => {
    await malzeme();
    await say("2026-10", 12);
    await say("2026-11", 4);
  };
  const alim = (qty: number, note: string | null = null) => () => db().insert(s.purchaseQuantities).values({ month: "2026-11", ingredientId: 1, qty, note }).onConflictDoUpdate({ target: [s.purchaseQuantities.month, s.purchaseQuantities.ingredientId], set: { qty, note } });
  const bulgu = (y: Partial<typeof s.findings.$inferInsert> = {}) => () => db().insert(s.findings).values({ section: "Kasa", title: "Z ile liste tutmuyor", detail: "Kasım'da 140 fark", ...y });
  const bulguYaz = (set: Partial<typeof s.findings.$inferInsert>) => () => db().update(s.findings).set(set).where(eq(s.findings.id, 1));
  const MARINA_KAPALI = () => db().update(s.branches).set({ active: false }).where(eq(s.branches.id, "marina"));
  const marinaAcik = () => db().update(s.branches).set({ active: true }).where(eq(s.branches.id, "marina"));

  // ------------------------------------------------ ortak kurallar

  const VAKALAR = {
    kritik_stok_esigi: {
      kur: async () => {
        await malzeme();
        await esik(5_000)();
      },
      arac: "hammadde_islemi",
      girdi: { is: "kritik_esik", hammadde: "süt", esik: 7.5, sube: "Marina" },
      baslik: "Marina · Süt kritik stok eşiği 7,5 LT olacak",
      satirlar: ["Şube: Marina", "Malzeme: Süt", "Kritik eşik: 5 LT → 7,5 LT"],
      sonuc: "Süt kritik eşiği 7,5 LT.",
      bayat: [["eşik", esik(6_000)], ["eşik silindi", () => db().delete(s.stockThresholds)], ["sayım birimi", malzemeYaz({ countUnit: null })], ["malzeme silindi", () => db().delete(s.ingredients)]],
      sonradan: [["eşik", esik(8_000)], ["eşik silindi", () => db().delete(s.stockThresholds)], ["sayım birimi", malzemeYaz({ countUnit: null })]],
      gecmis: /Kritik stok eşiği/,
      en: /low-stock threshold of Süt will be 7\.5 LT$/,
      subelik: true,
      yabancidaAcik: true,
    },
    faturanin_geldigi_sube: {
      kur: () => fatura(),
      arac: "fatura_islemi",
      girdi: { is: "sube", tedarikci: "kuzey süt", sube: "Marina" },
      baslik: "Kuzey Süt faturasının şubesi Marina olacak",
      satirlar: ["Fatura: KS-104 (02.12.2026)", "Tutar: 600,00 ₺", "Faturanın şubesi: Tuzla → Marina"],
      sonuc: "Faturanın şubesi: Marina.",
      bayat: [["şubesi", faturaYaz({ branchId: null })], ["işletme geneli oldu", faturaYaz({ branchId: null, companyWide: true })], ["silindi", () => db().delete(s.invoices)]],
      sonradan: [["şubesi", faturaYaz({ branchId: null, companyWide: true })], ["silindi", () => db().delete(s.invoices)]],
      gecmis: /Faturanın şubesi/,
      en: /^The branch of the Kuzey Süt invoice will be Marina$/,
    },
    alim_yok_isaretle: {
      kur: sayilmisSut,
      arac: "hammadde_islemi",
      girdi: { is: "alim_yok", hammadde: "süt", ay: "2026-11" },
      baslik: "Süt · Kasım 2026 için alım yok yazılacak",
      satirlar: ["Ay: Kasım 2026", "Malzeme: Süt", "Alınan miktar: Girilmemiş → 0 ml"],
      sonuc: "Alım yok (0) yazıldı.",
      bayat: [["alım yazıldı", alim(24_000)], ["başkası alım yok dedi", alim(0, NO_PURCHASE_NOTE)], ["sayım silindi", () => db().delete(s.stockCounts), true], ["malzeme silindi", () => db().delete(s.ingredients)]],
      sonradan: [["miktar yazıldı", alim(3_000)], ["0 elle yazıldı", alim(0)]],
      gecmis: /Alım yok/,
      en: /^Süt · no purchase will be recorded for November 2026$/,
    },
    bulgu_yaz: {
      kur: bulgu(),
      arac: "bulgu_islemi",
      girdi: { is: "yaz", bulgu: "Z ile liste", baslik: "Z ile satış listesi tutmuyor", ayrinti: "Kasım'da 140, aralıkta 60 fark" },
      baslik: "Z ile satış listesi tutmuyor · bulgu değişecek",
      satirlar: ["Bölüm: Kasa", "Başlık: Z ile liste tutmuyor → Z ile satış listesi tutmuyor", "Ayrıntı: Kasım'da 140 fark → Kasım'da 140, aralıkta 60 fark"],
      sonuc: "Bulgu yazıldı.",
      bayat: [["ayrıntı", bulguYaz({ detail: "x" })], ["çözüldü", bulguYaz({ resolved: true })], ["silindi", () => db().delete(s.findings)]],
      sonradan: [["bölüm", bulguYaz({ section: "Stok" })], ["silindi", () => db().delete(s.findings)]],
      gecmis: /Bulgu/,
      en: /the finding will change$/,
    },
    bulgu_cozuldu: {
      kur: bulgu(),
      arac: "bulgu_islemi",
      girdi: { is: "durum", bulgu: "z ile liste tutmuyor", cozuldu: true },
      baslik: "Z ile liste tutmuyor · çözüldü işaretlenecek",
      satirlar: ["Bölüm: Kasa", "Başlık: Z ile liste tutmuyor", "Durum: Açık → Çözüldü"],
      sonuc: "Bulgu çözüldü işaretlendi.",
      bayat: [["çözüldü", bulguYaz({ resolved: true })], ["başlık", bulguYaz({ title: "x" })], ["silindi", () => db().delete(s.findings)]],
      sonradan: [["yeniden açıldı", bulguYaz({ resolved: false })], ["silindi", () => db().delete(s.findings)]],
      gecmis: /Bulgu/,
      en: /will be marked as resolved$/,
    },
  } satisfies Record<string, Vaka>;
  x.ortakTestler(VAKALAR);

  // ------------------------------------------------ kritik eşik

  const ESIK = { is: "kritik_esik", hammadde: "süt", esik: 2 };

  test("eşik ilk kez yazılırsa Geri al yok, kart ekrandaki yolu söyler; iki kart aynı anda onaylanırsa bir kez yazılır", async () => {
    await malzeme();
    const { kart, out } = await x.yap("hammadde_islemi", { ...ESIK, esik: 0 }, { kapsam: "marina" });
    assert.deepEqual([kart.undoable, x.satirlari(kart)[2]], [false, "Kritik eşik: Yok → 0 LT"]);
    assert.match(kart.undo, /Tahmini stok/);
    assert.match(out.message, /Süt/);
    assert.deepEqual((await tablolar()).esik, [["marina", 1, 0]]);
    assert.notEqual((await x.geriAl(kart)).status, "undone");
    assert.match((await x.acilmaz("hammadde_islemi", { ...ESIK, esik: 0 }, { kapsam: "marina" })).message, /zaten/);
    await db().delete(s.stockThresholds);
    const [a, b] = [await x.ac("hammadde_islemi", ESIK, { kapsam: "marina" }), await x.ac("hammadde_islemi", { ...ESIK, esik: 3 }, { kapsam: "marina" })];
    const sonuc = await Promise.all([x.onayla(a), x.onayla(b)]);
    assert.equal(sonuc.filter((r) => r.status === "done").length, 1);
  });

  test("eşik kartta ve sonuçta yuvarlanmaz: yazılan üç hane aynen", async () => {
    await malzeme();
    const goster = async (deger: number) => {
      const { kart, out } = await x.yap("hammadde_islemi", { ...ESIK, esik: deger }, { kapsam: "marina" });
      return [kart.title, x.satirlari(kart)[2], out.message].map(x.duz);
    };
    assert.deepEqual(await goster(0.125), ["Marina · Süt kritik stok eşiği 0,125 LT olacak", "Kritik eşik: Yok → 0,125 LT", "Süt kritik eşiği 0,125 LT."]);
    assert.equal((await goster(0.004))[1], "Kritik eşik: 0,125 LT → 0,004 LT");
    await esik(2_500)();
    assert.equal((await goster(2.504))[1], "Kritik eşik: 2,5 LT → 2,504 LT");
    assert.match((await x.acilmaz("hammadde_islemi", { ...ESIK, esik: 2.504 }, { kapsam: "marina" })).message, /zaten 2,504 LT/);
  });

  test("eşik yalnız söylenen şubeye; Tümü'de şube sorulur; tahmini stoğu olmayan, kapalı ve olmayan şubede kart açılmaz", async () => {
    await malzeme();
    await esik(5_000)();
    await db().insert(s.branchSettings).values({ branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" }).onConflictDoNothing();
    const { forgetPosTills } = await import("../src/server/pos/tills");
    await db().update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    forgetPosTills();
    await x.yap("hammadde_islemi", { ...ESIK, sube: "Tuzla" }, { kapsam: "marina" });
    assert.deepEqual((await tablolar()).esik, [["marina", 1, 5_000], ["tuzla", 1, 2_000]]);
    assert.ok((await x.acilmaz("hammadde_islemi", ESIK, { kapsam: ALL_BRANCHES })).secenek?.includes("Marina"));
    await db().delete(s.branchSettings).where(eq(s.branchSettings.branchId, "tuzla"));
    await db().update(s.branches).set({ posSource: "modpos" }).where(eq(s.branches.id, "tuzla"));
    forgetPosTills();
    assert.match((await x.acilmaz("hammadde_islemi", ESIK)).message, /tahmini stoğu yok/);
    await x.acilmaz("hammadde_islemi", { ...ESIK, sube: "Eski Şube" });
    await x.acilmaz("hammadde_islemi", { ...ESIK, sube: "Olmayan" });
  });

  test("eşik: şube kart açıkken kapanırsa yazılmaz; mağazada, sayım listesinde olmayan malzemede ve üç ondalıktan incesinde kart açılmaz", async () => {
    await malzeme();
    const k = await x.ac("hammadde_islemi", ESIK, { kapsam: "marina" });
    try {
      await MARINA_KAPALI();
      assert.notEqual((await x.onayla(k)).status, "done");
      assert.deepEqual((await tablolar()).esik, []);
    } finally {
      await marinaAcik();
    }
    await db().update(s.branches).set({ businessType: "perakende" }).where(eq(s.branches.id, "marina"));
    try {
      assert.match((await x.acilmaz("hammadde_islemi", ESIK, { kapsam: "marina" })).message, /kullanılmıyor/);
    } finally {
      await db().update(s.branches).set({ businessType: "kafe" }).where(eq(s.branches.id, "marina"));
    }
    await malzeme({ name: "Eski şurup", active: false });
    await malzeme({ name: "Bardak suyu", countUnit: null });
    for (const hammadde of ["eski şurup", "bardak suyu"]) await x.acilmaz("hammadde_islemi", { ...ESIK, hammadde }, { kapsam: "marina" });
    await assert.rejects(x.ac("hammadde_islemi", { ...ESIK, esik: 1.23456 }, { kapsam: "marina" }));
    await assert.rejects(x.ac("hammadde_islemi", { ...ESIK, esik: -1 }, { kapsam: "marina" }));
  });

  // ------------------------------------------------ faturanın şubesi

  test("faturanın şubesi: seçilmemişten yazılır ve Geri al yeniden seçilmemiş yapar; işletme geneli açıkça söylenir; tedarikçinin varsayılanı değişmez", async () => {
    await fatura({ branchId: null });
    await db().insert(s.suppliers).values({ name: "Kuzey Süt", key: "kuzey sut" });
    const { kart, out } = await x.yap("fatura_islemi", { is: "sube", tedarikci: "kuzey süt", sube: "işletme geneli" });
    assert.match(out.message, /İşletme geneli/);
    assert.equal(x.satirlari(kart)[2], "Faturanın şubesi: Şubesi seçilmemiş → İşletme geneli");
    const yazili = await tablolar();
    assert.deepEqual(yazili.fatura.map((f) => f.slice(4)), [[null, true]]);
    assert.deepEqual(yazili.tedarikci, [["Kuzey Süt", null, false]]);
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual((await tablolar()).fatura.map((f) => f.slice(4)), [[null, false]]);
  });

  test("faturanın şubesi: söylenmeyen şube seçili şubeden alınmaz; yabancı, kapalı ve aynı şubede kart açılmaz; kapalı ayın faturasında uyarır", async () => {
    await fatura();
    const g = { is: "sube", tedarikci: "kuzey süt" };
    await assert.rejects(x.ac("fatura_islemi", g, { kapsam: "marina" }));
    for (const sube of ["Nairobi", "Eski Şube", "Olmayan"]) await x.acilmaz("fatura_islemi", { ...g, sube });
    assert.match((await x.acilmaz("fatura_islemi", { ...g, sube: "tuzla" })).message, /zaten/);
    await db().insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { "2026-12": { at: "2026-12-18T09:00:00Z", by: "Ali" } } } });
    const { kart } = await x.yap("fatura_islemi", { ...g, sube: "laffogato.net" });
    assert.match(kart.warnings.join(" "), /Aralık 2026 kapalı/);
  });

  test("faturanın şubesi: seçilen şube kart açıkken kapanırsa yazılmaz; birden çok fatura uyarsa sorulur", async () => {
    await fatura();
    const g = { is: "sube", tedarikci: "kuzey süt", sube: "Marina" };
    const k = await x.ac("fatura_islemi", g);
    try {
      await MARINA_KAPALI();
      assert.notEqual((await x.onayla(k)).status, "done");
      assert.equal((await tablolar()).fatura[0][4], "tuzla");
    } finally {
      await marinaAcik();
    }
    await fatura({ invoiceNo: "KS-105", date: "2026-12-09" });
    assert.equal((await x.acilmaz("fatura_islemi", g)).secenek?.length, 2);
    await x.yap("fatura_islemi", { ...g, faturaNo: "KS-105" });
    assert.deepEqual((await tablolar()).fatura.map((f) => f[4]), ["tuzla", "marina"]);
  });

  // ------------------------------------------------ alım yok

  test("alım yok: iki ay üst üste sayılmamış, alımı yazılı ya da gelecek ayda kart açılmaz; stok artmışsa uyarır", async () => {
    await sayilmisSut();
    const g = { is: "alim_yok", hammadde: "süt" };
    assert.match((await x.acilmaz("hammadde_islemi", { ...g, ay: "2026-12" })).message, /sayılmamış/);
    assert.match((await x.acilmaz("hammadde_islemi", { ...g, ay: "2027-01" })).message, /Gelecek/);
    await alim(9_000)();
    assert.match((await x.acilmaz("hammadde_islemi", { ...g, ay: "2026-11" })).message, /alımı zaten yazılı/);
    await alim(0, NO_PURCHASE_NOTE)();
    assert.match((await x.acilmaz("hammadde_islemi", { ...g, ay: "2026-11" })).message, /zaten/);
    await db().delete(s.purchaseQuantities);
    assert.doesNotMatch((await x.ac("hammadde_islemi", { ...g, ay: "2026-11" })).warnings.join(" "), /arttı/);
    await db().update(s.stockCounts).set({ qty: 20 }).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.ingredientId, 1)));
    assert.match((await x.ac("hammadde_islemi", { ...g, ay: "2026-11" })).warnings.join(" "), /arttı/);
  });

  test("alım yok: Paraşüt'ün faturası sonradan gelirse kartın 0'ının yerine geçebilen notla yazılır", async () => {
    await sayilmisSut();
    await x.yap("hammadde_islemi", { is: "alim_yok", hammadde: "süt", ay: "2026-11" });
    assert.deepEqual((await tablolar()).alim, [["2026-11", 1, 0, NO_PURCHASE_NOTE]]);
  });

  test("alım yok: bir kez sorulur; kapanmış aya yazılıyorsa iki kez", async () => {
    await sayilmisSut();
    const g = { is: "alim_yok", hammadde: "süt", ay: "2026-11" };
    assert.equal((await x.ac("hammadde_islemi", g)).sinif, "birKez");
    await db().insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { "2026-11": { at: "2026-12-05T09:00:00.000Z", by: "Ali" } } } });
    assert.equal((await x.ac("hammadde_islemi", g)).sinif, "ikiKez");
  });

  test("alım yok: kart açıkken ay kapanırsa yazılmaz, kart yeniden istenir", async () => {
    await sayilmisSut();
    const kart = await x.ac("hammadde_islemi", { is: "alim_yok", hammadde: "süt", ay: "2026-11" });
    await db().insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { "2026-11": { at: "2026-12-05T09:00:00.000Z", by: "Ali" } } } });
    const r = await x.onayla(kart);
    assert.equal(r.status, "failed");
    assert.match(r.message, /kapandı.*kartı yeniden isteyin/i);
    assert.deepEqual((await tablolar()).alim, []);
  });

  // ------------------------------------------------ bulgular

  test("yeni bulgu: Geri al silmez, çözüldü işaretler; sonradan değiştiyse dokunmaz; aynı açık bulgu ikinci kez açılmaz", async () => {
    const g = { is: "yaz", bolum: "stok", baslik: "Süt sapması yüksek", ayrinti: "Kasım'da 6 LT" };
    await bulgu({ section: "Stok", title: "Eski", resolved: true })();
    const { kart } = await x.yap("bulgu_islemi", g);
    assert.equal(kart.undoable, true);
    assert.deepEqual(x.satirlari(kart), ["Bölüm: Stok", "Başlık: Süt sapması yüksek", "Ayrıntı: Kasım'da 6 LT"]);
    assert.match(kart.undo, /çözüldü/);
    assert.match((await x.acilmaz("bulgu_islemi", g)).message, /zaten/);
    assert.equal((await x.geriAl(kart)).status, "undone");
    assert.deepEqual((await tablolar()).bulgu.at(-1), ["Stok", "Süt sapması yüksek", "Kasım'da 6 LT", true]);
    const { kart: k2 } = await x.yap("bulgu_islemi", { ...g, baslik: "Kahve sapması" });
    await db().update(s.findings).set({ detail: "x" }).where(eq(s.findings.title, "Kahve sapması"));
    assert.notEqual((await x.geriAl(k2)).status, "undone");
    const [a, b] = [await x.ac("bulgu_islemi", { ...g, baslik: "Aynı anda" }), await x.ac("bulgu_islemi", { ...g, baslik: "Aynı anda" })];
    const sonuc = await Promise.all([x.onayla(a), x.onayla(b)]);
    assert.equal(sonuc.filter((r) => r.status === "done").length, 1);
    assert.equal((await tablolar()).bulgu.filter((r) => r[1] === "Aynı anda").length, 1);
  });

  test("bulgu: bölüm söylenmezse Genel; başlıksız, değişikliksiz ve olmayan bulgu reddedilir; İngilizcede bölüm Türkçe saklanır", async () => {
    await x.yap("bulgu_islemi", { is: "yaz", baslik: "Eksik fiş" });
    assert.deepEqual((await tablolar()).bulgu, [["Genel", "Eksik fiş", null, false]]);
    const { kart } = await x.yap("bulgu_islemi", { is: "yaz", bolum: "General", baslik: "Second one" }, { dil: "en" });
    assert.equal(x.satirlari(kart)[0], "Section: General");
    assert.equal((await tablolar()).bulgu[1][0], "Genel");
    assert.match((await x.acilmaz("bulgu_islemi", { is: "yaz", ayrinti: "x yok" })).message, /başlığı/);
    await x.acilmaz("bulgu_islemi", { is: "yaz", bulgu: "eksik fiş" });
    await x.acilmaz("bulgu_islemi", { is: "yaz", bulgu: "olmayan", baslik: "y başlık" });
  });

  test("bulgu: ayrıntı verilmezse satır sonlarıyla korunur; çözülmüş bulgu yeniden açılır, aynı durumda kart açılmaz", async () => {
    await bulgu({ detail: "bir\niki", resolved: true, resolvedAt: new Date("2026-12-01T09:00:00Z") })();
    const { kart } = await x.yap("bulgu_islemi", { is: "yaz", bulgu: "z ile", bolum: "Satış" });
    assert.deepEqual((await tablolar()).bulgu, [["Satış", "Z ile liste tutmuyor", "bir\niki", true]]);
    assert.ok(kart.lines.filter((l) => /bir/.test(l.to)).every((l) => l.yalnizKart), "var olan ayrıntı modele gitmez");
    assert.match((await x.acilmaz("bulgu_islemi", { is: "durum", bulgu: "z ile", cozuldu: true })).message, /zaten/);
    const { kart: ac } = await x.yap("bulgu_islemi", { is: "durum", bulgu: "z ile", cozuldu: false });
    assert.equal(x.satirlari(ac)[2], "Durum: Çözüldü → Açık");
    assert.equal((await x.geriAl(ac)).status, "undone");
    assert.equal((await tablolar()).bulgu[0][3], true);
  });

  test("bulgu: aynı ad açıkken ve çözülmüşken durum kartı değişecek olanı bulur; iki açık bulgu sorulur", async () => {
    await bulgu({ resolved: true })();
    await bulgu({ section: "Satış" })();
    await x.yap("bulgu_islemi", { is: "durum", bulgu: "z ile liste tutmuyor", cozuldu: true });
    assert.deepEqual((await tablolar()).bulgu.map((r) => [r[0], r[3]]), [["Kasa", true], ["Satış", true]]);
    await db().update(s.findings).set({ resolved: false });
    const { secenek } = await x.acilmaz("bulgu_islemi", { is: "durum", bulgu: "z ile", cozuldu: true });
    assert.equal(secenek?.length, 2);
    assert.match(secenek!.join(" "), /Kasa.*Satış|Satış.*Kasa/);
  });
});
