// Para kapıları (P10c; docs/PARA-BICIMI.md › P10c), gerçek Postgres'te. Para altınının kurulumuna (tests/helpers/para-altin-db.ts,
// "verili": Nairobi KES perakende, işaretli 777.777 KES verisiyle) para birimi KES olan bir kafe (Mombasa) eklenir:
// - sabit gideri durdurma ve silme, yatırımı silme kaydın şubesiyle (ayniParaKaydi): Tuzla seçiliyken Kenya'nın kalemi,
//   Kenya seçiliyken Türkiye'nin ve işletme genelinin kalemi durdurulmaz, silinmez; kendi kalemi serbest;
// - harcamayı geri almada kasadan çıkan satır yalnız aynı para birimli şubedeyse bağlanır; fişin KDV'si her şubede aynı
//   kuralla (Kenya kasasının KDV'li harcaması silinip geri alınır, bağı ve KDV'si yerine döner);
// - açılış öncesi kayıtların toplu ataması yabancı para birimli şubeye yazmaz;
// - menünün fiyatı ana para biriminde: Kenya kafesi kalemin menüsüne alınmaz (ürün kartı, Yeni ürün), oradan çıkarmak
//   serbest; fiyat eylemleri ekran sınıfı "hazir" olsa da Kenya şubesine şube fiyatı yazmaz, sabitlemez;
// - ürün kartının sayfası (sunucu çizimi): menüsünde kaldığı Kenya kafesinin fiyatı lira tabanı değil, varsa şubenin kendi
//   fiyatı; Toplu değiştir'in Şube listesinde Kenya şubesi yok;
// - Türkiye seçimlerinde aynı eylemler bugünkü gibi.
//
// PARA_KAPILARI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/para-kapilari-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { createElement, isValidElement } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { backfillForeignTargetText } from "../src/lib/branch-backfill";
import { EKRAN_PARA_SINIFI, paraKapaliHatasiMetni, type EkranParaKaydi } from "../src/lib/ekran-para";
import { yabanciMenuSubesiHatasi } from "../src/lib/menu/branches";
import { BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI } from "../src/lib/yabanci-rapor";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, coz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.PARA_KAPILARI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_para_kapilari_${process.pid}`;

/** Kenya kafesi: para birimi KES, kafe */
const MOMBASA = { id: "mombasa", name: "Mombasa", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 6, country: "KE", currency: "KES", businessType: "kafe" as const, locale: "en" as const, features: [] as string[] };

/** Ret metni: eylemin `{ ok: false, error }` yanıtı */
function ret(x: { ok: boolean; error?: string }, beklenen: string, ne: string) {
  assert.equal(x.ok, false, `${ne}: reddedilmedi`);
  assert.equal(x.error, beklenen, ne);
}
function tamam(x: { ok: boolean; error?: string }, ne: string) {
  assert.equal(x.ok, true, `${ne}: ${x.error ?? ""}`);
}

describe("Para kapıları (P10c), veritabanında", { skip: !SERVER_URL && "PARA_KAPILARI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  /** Kurulumda yazılan kayıtlar */
  const k = { kira: 0, tuzlaKira: 0, ortak: 0, nairobiYatirim: 0, tuzlaYatirim: 0, kategori: 0, urunKategori: 0 };
  const gecmis = async () => (await o.db.select({ id: s.activityLog.id }).from(s.activityLog)).length;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.insert(s.branches).values(MOMBASA);
    const [cat] = await o.db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).orderBy(s.expenseCategories.id).limit(1);
    const [ucat] = await o.db.select({ id: s.categories.id }).from(s.categories).orderBy(s.categories.id).limit(1);
    k.kategori = cat.id;
    k.urunKategori = ucat.id;
    const kalem = (name: string, branchId: string | null, amount: number) => ({ name, section: "kira" as const, period: "aylik" as const, amount, branchId });
    [{ id: k.kira }] = await o.db.insert(s.fixedExpenses).values(kalem("Mombasa kira", MOMBASA.id, 52_600)).returning({ id: s.fixedExpenses.id });
    [{ id: k.tuzlaKira }] = await o.db.insert(s.fixedExpenses).values(kalem("Tuzla depo kirası", "tuzla", 12_345.5)).returning({ id: s.fixedExpenses.id });
    [{ id: k.ortak }] = await o.db.insert(s.fixedExpenses).values(kalem("Ortak depo", null, 1_000)).returning({ id: s.fixedExpenses.id });
    [{ id: k.nairobiYatirim }] = await o.db.select({ id: s.investments.id }).from(s.investments).where(eq(s.investments.branchId, KENYA.id)).limit(1);
    [{ id: k.tuzlaYatirim }] = await o.db.insert(s.investments).values({ name: "Tuzla buzdolabı", amount: 30_000, date: o.seed.d1, branchId: "tuzla" }).returning({ id: s.investments.id });
  });

  after(async () => {
    await o?.kapat();
  });

  const sabit = async (id: number) => (await o.db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, id)))[0];
  const yatirim = async (id: number) => (await o.db.select().from(s.investments).where(eq(s.investments.id, id)))[0];

  test("sabit gideri durdurma ve silme, yatırımı silme: kaydın şubesi seçimin para biriminde; kendi kaydı ve Türkiye bugünkü gibi", async () => {
    const costs = await import("../src/server/actions/costs");
    // Tuzla ve "Tümü" seçiliyken Kenya'nın kalemi ve yatırımı
    for (const secim of ["tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      const once = await gecmis();
      ret(await costs.endFixedExpense(k.kira, o.ay), BASKA_PARA_KAYDI, `${secim}: Kenya kalemini durdurma`);
      ret(await costs.deleteFixedExpense(k.kira), BASKA_PARA_KAYDI, `${secim}: Kenya kalemini silme`);
      ret(await costs.deleteInvestment(k.nairobiYatirim), BASKA_PARA_KAYDI, `${secim}: Nairobi'nin yatırımını silme`);
      assert.equal(await gecmis(), once, `${secim}: reddedilenler işlem geçmişine yazılmadı`);
    }
    assert.deepEqual([(await sabit(k.kira)).endMonth, (await sabit(k.kira)).active], [null, true], "Kenya kalemi değişmedi");
    assert.ok(await yatirim(k.nairobiYatirim), "Nairobi'nin yatırımı duruyor");

    // Mombasa seçiliyken Türkiye'nin ve işletme genelinin kalemi
    await girisYap(o, o.users.admin, MOMBASA.id);
    ret(await costs.endFixedExpense(k.tuzlaKira, o.ay), BASKA_PARA_KAYDI, "Tuzla kalemini durdurma");
    ret(await costs.deleteFixedExpense(k.tuzlaKira), BASKA_PARA_KAYDI, "Tuzla kalemini silme");
    ret(await costs.endFixedExpense(k.ortak, o.ay), YABANCI_ISLETME_GENELI, "işletme geneli kalemi durdurma");
    ret(await costs.deleteFixedExpense(k.ortak), YABANCI_ISLETME_GENELI, "işletme geneli kalemi silme");
    ret(await costs.deleteInvestment(k.tuzlaYatirim), BASKA_PARA_KAYDI, "Tuzla'nın yatırımını silme");
    assert.ok((await sabit(k.tuzlaKira)) && (await sabit(k.ortak)) && (await yatirim(k.tuzlaYatirim)), "Türkiye kayıtları duruyor");

    // Mombasa kendi kalemini durdurur, yeniden başlatır ve siler; Nairobi'nin (aynı para birimi) yatırımını siler
    tamam(await costs.endFixedExpense(k.kira, o.ay), "kendi kalemini durdurma");
    assert.equal((await sabit(k.kira)).endMonth, o.ay);
    tamam(await costs.endFixedExpense(k.kira, null), "yeniden başlatma");
    tamam(await costs.deleteFixedExpense(k.kira), "kendi kalemini silme (hesaba girmiş ayı yok)");
    assert.equal(await sabit(k.kira), undefined);
    tamam(await costs.deleteInvestment(k.nairobiYatirim), "aynı para birimli şubenin yatırımı");
    assert.equal(await yatirim(k.nairobiYatirim), undefined);

    // Türkiye bugünkü gibi: Tuzla seçiliyken Tuzla'nın ve işletme genelinin kalemi; olmayan kimlik
    await girisYap(o, o.users.admin, "tuzla");
    tamam(await costs.endFixedExpense(k.ortak, o.ay), "Tuzla'dan işletme geneli kalem");
    tamam(await costs.endFixedExpense(k.ortak, null), "geri");
    tamam(await costs.deleteInvestment(k.tuzlaYatirim), "Tuzla'nın yatırımı");
    assert.equal(await yatirim(k.tuzlaYatirim), undefined);
    tamam(await costs.deleteInvestment(987_654), "olmayan yatırım: boş yanıt");
    ret(await costs.endFixedExpense(987_654, null), "Gider bulunamadı", "olmayan kalem");
  });

  test("harcamayı geri alma: kasadan çıkan satır yalnız aynı para birimli şubedeyse bağlanır; fişin KDV'si her şubede aynı kuralla", async () => {
    const ex = await import("../src/server/actions/expenses");
    const cikis = async (branchId: string, amount: number) =>
      (
        await o.db
          .insert(s.cashOuts)
          .values({ date: o.seed.d1, branchId, amount, kind: "harcama", store: "Market", description: "süt", docType: "fis", receiptNo: `P10C-${branchId}-${amount}`, createdByName: "Kasa" })
          .returning({ id: s.cashOuts.id })
      )[0].id;
    const tuzlaCikis = await cikis("tuzla", 250);
    const nairobiCikis = await cikis(KENYA.id, 1_600);
    const mombasaCikis = await cikis(MOMBASA.id, 900);
    const kopya = (branchId: string, amount: number, cashOutId: number) => ({ date: o.seed.d1, categoryId: k.kategori, description: "Geri alma", amount, paymentMethod: "nakit" as const, note: null, cashOutId, branchId });
    const bag = async (r: { ok: boolean; data?: { id: number } }) => (await o.db.select({ c: s.expenseEntries.cashOutId }).from(s.expenseEntries).where(eq(s.expenseEntries.id, r.data!.id)))[0].c;

    // Tuzla: Tuzla'nın satırı bugünkü gibi bağlanır; Nairobi'nin satırına (şilin) bağlanmaz, kayıt bağsız döner
    await girisYap(o, o.users.admin, "tuzla");
    const r1 = await ex.restoreExpenseEntry(kopya("tuzla", 250, tuzlaCikis));
    tamam(r1, "Tuzla'nın satırıyla");
    assert.equal(await bag(r1 as never), tuzlaCikis, "aynı para birimi: bağlandı");
    const r2 = await ex.restoreExpenseEntry(kopya("tuzla", 1_600, nairobiCikis));
    tamam(r2, "Nairobi'nin satırıyla");
    assert.equal(await bag(r2 as never), null, "başka para birimi: bağsız");

    // Mombasa: Nairobi'nin satırı (aynı para birimi) bağlanır, Tuzla'nınki bağlanmaz
    await girisYap(o, o.users.admin, MOMBASA.id);
    const tuzlaCikis2 = await cikis("tuzla", 260);
    const r3 = await ex.restoreExpenseEntry(kopya(MOMBASA.id, 900, mombasaCikis));
    tamam(r3, "Mombasa'nın satırıyla");
    assert.equal(await bag(r3 as never), mombasaCikis);
    const r4 = await ex.restoreExpenseEntry(kopya(MOMBASA.id, 260, tuzlaCikis2));
    tamam(r4, "Tuzla'nın satırıyla");
    assert.equal(await bag(r4 as never), null, "başka para birimi: bağsız");

    // Fişin KDV'si her şubede aynı kuralla (bağımsız inceleme): fotoğrafsız yeni kayıtta yok sayılır, geri almada kopyadaki
    // değeriyle yazılır. Yabancı şubenin harcaması Vergi'ye ve muhasebe paketine girmez (paraBranchWhere), KDV'si de
    const yeni = { id: null, date: o.seed.d1, categoryId: k.kategori, description: "Fişli", amount: 1_160, paymentMethod: "nakit" as const, note: "", branchId: MOMBASA.id };
    const kdv = async (r: { ok: boolean; data?: { id: number } }) => (await o.db.select({ vat: s.expenseEntries.vat }).from(s.expenseEntries).where(eq(s.expenseEntries.id, r.data!.id)))[0].vat;
    for (const [sube, tutar, vergi] of [
      [MOMBASA.id, 1_160, 160],
      ["tuzla", 1_160.4, 193.4],
    ] as const) {
      await girisYap(o, o.users.admin, sube);
      const r = await ex.saveExpenseEntry({ ...yeni, branchId: sube, amount: tutar, vat: vergi });
      tamam(r, `${sube}: fotoğrafsız KDV`);
      assert.equal(await kdv(r as never), null, `${sube}: fotoğrafsız kayıtta KDV yazılmaz`);
      const g = await ex.restoreExpenseEntry({ ...kopya(sube, tutar, 0), cashOutId: null, vat: vergi });
      tamam(g, `${sube}: geri almada KDV`);
      assert.equal(await kdv(g as never), vergi, `${sube}: geri alınan kaydın KDV'si`);
    }
  });

  test("Kenya kasasının KDV'li harcaması: Aylık harcamalar'da silinip geri alınır, kasa bağı ve KDV yerine döner", async () => {
    const co = await import("../src/server/actions/cash-outs");
    const ex = await import("../src/server/actions/expenses");
    // Kasa raporu'nun "Kasadan çıkan" penceresi KDV'yi şubenin para biriminde alır ve bağlı harcamaya yazar
    await girisYap(o, o.users.admin, MOMBASA.id);
    const w = await co.saveCashOut({ id: null, date: o.seed.d1, kind: "harcama", amount: 1_160, store: "Duka", description: "maziwa", receiptDate: null, receiptNo: "KE-KDV-1", vat: 160, docType: "fis", categoryId: k.kategori, toExpenses: true, photoId: null, branchId: MOMBASA.id });
    tamam(w, "kasadan çıkan");
    const expenseId = w.ok ? w.data.expenseId : null;
    assert.ok(expenseId, "Aylık harcamalar'a da yazıldı");
    const cashOutId = w.ok ? w.data.id : 0;
    const satir = async (id: number) => (await o.db.select().from(s.expenseEntries).where(eq(s.expenseEntries.id, id)))[0];
    assert.deepEqual([(await satir(expenseId!)).vat, (await satir(expenseId!)).cashOutId, (await satir(expenseId!)).branchId], [160, cashOutId, MOMBASA.id]);
    const d = await ex.deleteExpenseEntry(expenseId!);
    tamam(d, "silme");
    assert.ok(d.ok);
    assert.deepEqual([d.data.vat, d.data.cashOutId, d.data.branchId], [160, cashOutId, MOMBASA.id], "silmenin kopyası KDV'yi ve kasa bağını taşır");
    const r = await ex.restoreExpenseEntry(d.data);
    tamam(r, "geri al");
    const geri = await satir((r as { data: { id: number } }).data.id);
    assert.deepEqual([geri.amount, geri.vat, geri.cashOutId, geri.branchId], [1_160, 160, cashOutId, MOMBASA.id], "kasa bağı ve KDV yerine döndü");
  });

  test("toplu atama: işletme geneli kayıtlar yabancı para birimli şubeye atanmaz; Türkiye şubesine bugünkü gibi", async () => {
    const bf = await import("../src/server/actions/branch-backfill");
    // Dayanak: sonradan açılan şubenin açılış günü (Marina)
    await o.db.update(s.branches).set({ openedOn: "2026-06-01" }).where(eq(s.branches.id, "marina"));
    const [kayit] = await o.db
      .insert(s.expenseEntries)
      .values({ date: "2026-05-10", categoryId: k.kategori, amount: 75, description: "Açılış öncesi", branchId: null })
      .returning({ id: s.expenseEntries.id });
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const once = await gecmis();
    for (const [id, ad, birim] of [
      [MOMBASA.id, MOMBASA.name, "KES"],
      [KENYA.id, KENYA.name, "KES"],
    ] as const) {
      ret(await bf.applyBranchBackfill({ target: id, picks: [{ kind: "harcama", id: kayit.id }] }), backfillForeignTargetText(ad, birim), `${ad} hedefi`);
    }
    assert.equal(await gecmis(), once, "reddedilen atama yazılmadı");
    const [satir] = await o.db.select({ b: s.expenseEntries.branchId }).from(s.expenseEntries).where(eq(s.expenseEntries.id, kayit.id));
    assert.equal(satir.b, null, "kayıt işletme geneli kaldı");
    const r = await bf.applyBranchBackfill({ target: "tuzla", picks: [{ kind: "harcama", id: kayit.id }] });
    tamam(r, "Tuzla hedefi");
    assert.equal(r.ok && r.data.applied, 1);
  });

  test("menü: Kenya kafesi kalemin menüsüne alınmaz (ürün kartı, Yeni ürün); oradan çıkarmak serbest; Türkiye bugünkü gibi", async () => {
    const products = await import("../src/server/actions/products");
    const sib = await import("../src/server/actions/sale-item-branches");
    const metin = yabanciMenuSubesiHatasi(MOMBASA)!;
    await girisYap(o, o.users.admin, "tuzla");
    const yeni = { name: "P10c Limonata", size: "Tek" as const, categoryId: k.urunKategori, price: 120 };
    // Yeni ürün: Kenya kafesi seçilirse ürün açılmaz
    ret(await products.createProduct({ ...yeni, branches: ["tuzla", MOMBASA.id] }), metin, "Yeni ürün: Tuzla ve Mombasa");
    assert.equal((await o.db.select().from(s.products).where(eq(s.products.name, yeni.name))).length, 0, "ürün açılmadı");
    const acildi = await products.createProduct({ ...yeni, branches: ["tuzla"] });
    tamam(acildi, "Yeni ürün: yalnız Tuzla");
    const [p] = await o.db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, yeni.name));
    const uyelik = async (b: string) =>
      (await o.db.select().from(s.saleItemBranches).where(and(eq(s.saleItemBranches.saleItemId, p.saleItemId!), eq(s.saleItemBranches.branchId, b))))[0];
    const fiyatlar = async (b: string) => (await o.db.select().from(s.saleItemBranchPrices).where(and(eq(s.saleItemBranchPrices.saleItemId, p.saleItemId!), eq(s.saleItemBranchPrices.branchId, b)))).length;

    // Ürün kartı: Tuzla'da satılan kaleme Kenya kafesi eklenmez (lira tabanı şubenin kendi fiyatı diye yazılmaz)
    const once = await gecmis();
    ret(await sib.setProductBranch({ productId: p.id, branchId: MOMBASA.id, onMenu: true }), metin, "Mombasa'ya ekleme");
    assert.equal(await uyelik(MOMBASA.id), undefined, "üyelik yok");
    assert.equal(await fiyatlar(MOMBASA.id), 0, "şube fiyatı yazılmadı");
    assert.equal(await gecmis(), once);
    // Türkiye şubesine ekleme bugünkü gibi: Tuzla'da satılan kalemin bugünkü fiyatı Marina'nın kendi fiyatı olur (P5-Ş1)
    const marina = await sib.setProductBranch({ productId: p.id, branchId: "marina", onMenu: true });
    tamam(marina, "Marina'ya ekleme");
    assert.deepEqual(marina.ok && marina.data.pinned, { M: 120, L: 0 });
    assert.equal((await uyelik("marina"))?.onMenu, true);

    // Daha önce menüye girmiş Kenya üyeliği çıkarılır; yeniden eklenmez
    await o.db.insert(s.saleItemBranches).values({ saleItemId: p.saleItemId!, branchId: MOMBASA.id, onMenu: true, customerMenu: false, addedBy: "eski", addedAt: new Date(), updatedAt: new Date() });
    const cikar = await sib.setProductBranch({ productId: p.id, branchId: MOMBASA.id, onMenu: false });
    tamam(cikar, "Mombasa'dan çıkarma");
    assert.equal(cikar.ok && cikar.data.changed, true);
    assert.equal((await uyelik(MOMBASA.id))?.onMenu, false);
    ret(await sib.setProductBranch({ productId: p.id, branchId: MOMBASA.id, onMenu: true }), metin, "yeniden ekleme");
    assert.equal((await uyelik(MOMBASA.id))?.onMenu, false);
  });

  test("fiyat eylemleri: ekran kapısı bugün reddeder; ekran sınıfı hazır olsa da Kenya şubesine şube fiyatı yazılmaz, sabitlenmez", async () => {
    const prices = await import("../src/server/actions/prices");
    const sib = await import("../src/server/actions/sale-item-branches");
    const [p] = await o.db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, "P10c Limonata"));
    assert.ok(p?.saleItemId, "önceki testin ürünü");
    const an = new Date(Date.now() + 3_600_000).toISOString();
    const istekler = {
      setPanelBranchPrice: () => sib.setPanelBranchPrice({ saleItemId: p.saleItemId!, branchId: MOMBASA.id, effectiveFrom: an, M: 500 }),
      applyBranchPrices: () => prices.applyBranchPrices({ branch: MOMBASA.id, effectiveFrom: an, items: [{ productId: p.id, from: 120, to: 500 }], note: "" }),
      pinBranch: () => prices.pinBranch({ branch: MOMBASA.id, site: [], panel: [{ saleItemId: p.saleItemId!, M: 120, L: 0 }] }),
    };
    await girisYap(o, o.users.admin, "tuzla");
    // Bugün: ekranın para kapısı (Ürünler ve Fiyatlar Kenya'da "para")
    ret(await istekler.setPanelBranchPrice(), paraKapaliHatasiMetni("/panel/urunler"), "bugün: ürün kartının şube fiyatı");
    ret(await istekler.applyBranchPrices(), paraKapaliHatasiMetni("/panel/urunler/fiyatlar"), "bugün: toplu şube fiyatı");
    ret(await istekler.pinBranch(), paraKapaliHatasiMetni("/panel/urunler/fiyatlar"), "bugün: sabitleme");
    // Ekran sınıfı "hazir"a geçse de (yalnız bu testte geçici) eylem para birimini kendisi denetler
    const sinif = EKRAN_PARA_SINIFI as Record<string, EkranParaKaydi>;
    const eski = { urunler: sinif["/panel/urunler"], fiyatlar: sinif["/panel/urunler/fiyatlar"] };
    sinif["/panel/urunler"] = { ...eski.urunler, sinif: "hazir" };
    sinif["/panel/urunler/fiyatlar"] = { ...eski.fiyatlar, sinif: "hazir" };
    try {
      const metin = yabanciMenuSubesiHatasi(MOMBASA)!;
      for (const [ad, istek] of Object.entries(istekler)) ret(await istek(), metin, `hazır: ${ad}`);
    } finally {
      sinif["/panel/urunler"] = eski.urunler;
      sinif["/panel/urunler/fiyatlar"] = eski.fiyatlar;
    }
    assert.equal((await o.db.select().from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.branchId, MOMBASA.id))).length, 0, "Mombasa'ya fiyat yazılmadı");
    // Türkiye bugünkü gibi: Marina'nın şube fiyatı
    tamam(await sib.setPanelBranchPrice({ saleItemId: p.saleItemId!, branchId: "marina", effectiveFrom: an, M: 125.5 }), "Marina'nın şube fiyatı");
  });

  describe("ürün kartı › Satıldığı şubeler, sayfanın çizimi", () => {
    type Kart = typeof import("../src/app/panel/urunler/[id]/branches-card");
    type Bilgi = Parameters<Kart["ProductBranchesCard"]>[0]["info"];
    const SITE_KALEMI = "mnu-9901";
    /** Bağsız ve siteye bağlı kalem: M 200 ₺, L 220 ₺; Tuzla, Marina ve (eskiden kalma) Mombasa'nın menüsünde */
    const urun = { bagsiz: 0, bagsizKalem: 0, bagli: 0 };
    let Sayfa: (p: unknown) => unknown;
    let kart: Kart;

    before(async () => {
      istemciKancalari("/panel/urunler/1");
      Sayfa = (await import("../src/app/panel/urunler/[id]/page")).default as never;
      kart = await import("../src/app/panel/urunler/[id]/branches-card");
      const kalem = async (name: string, siteMenuId: string | null) => {
        const [yeni] = await o.db.insert(s.saleItems).values({ name, categoryId: k.urunKategori, siteMenuId, origin: "panel" }).returning({ id: s.saleItems.id });
        const [m] = await o.db
          .insert(s.products)
          .values((["M", "L"] as const).map((size) => ({ name, size, categoryId: k.urunKategori, price: size === "M" ? 200 : 220, saleItemId: yeni.id, siteMenuId, siteMenuSlot: siteMenuId ? size : null })))
          .returning({ id: s.products.id });
        await o.db.insert(s.saleItemBranches).values(["tuzla", "marina", MOMBASA.id].map((branchId) => ({ saleItemId: yeni.id, branchId, onMenu: true, customerMenu: false, addedBy: "eski", addedAt: new Date(), updatedAt: new Date() })));
        return { id: m.id, saleItemId: yeni.id };
      };
      ({ id: urun.bagsiz, saleItemId: urun.bagsizKalem } = await kalem("T03 Ayran", null));
      ({ id: urun.bagli } = await kalem("T03 Şerbet", SITE_KALEMI));
    });

    const durumYaz = (key: string, value: unknown) =>
      o.db.execute(sql`insert into integration_state (key, value) values (${key}, ${JSON.stringify(value)}::jsonb) on conflict (key) do update set value = excluded.value`);
    const siteMenusu = (items: object[]) => durumYaz("menu_site_items", { now: "2026-11-25T06:00:00.000Z", at: "2026-11-25T06:00:00.000Z", items });
    const siteKalemi = { id: SITE_KALEMI, name: "T03 Şerbet", categoryKey: "soguk", categoryLabel: "Soğuk", priceMinor: 20_000, priceMinorL: 22_000, isActive: true, sortOrder: 1, updatedAt: "2026-11-25T06:00:00.000Z" };

    /** Sayfanın "Satıldığı şubeler" kartına verdiği veri */
    const bilgi = async (id: number, secim: string): Promise<Bilgi> => {
      await girisYap(o, o.users.admin, secim);
      const bul = (n: unknown): Bilgi | null => {
        if (Array.isArray(n)) return n.reduce<Bilgi | null>((r, x) => r ?? bul(x), null);
        if (!isValidElement(n)) return null;
        const p = n.props as { branches?: Bilgi; children?: unknown };
        return p.branches?.branches ? p.branches : bul(p.children);
      };
      const b = bul(await coz(Sayfa({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve({}) })));
      assert.ok(b, "Satıldığı şubeler kartının verisi");
      return b;
    };
    /** Şubenin karttaki satırı, ekranda okunduğu gibi: fiyat, düğme ve anahtar ("Müşteri menüsünde: …" sözünden sonrası) */
    const satir = async (b: Bilgi, id: string) => {
      const yazi = metin(await ciz(createElement(kart.ProductBranchesCard, { info: { ...b, branches: b.branches.filter((x) => x.id === id) } })));
      return yazi.replace(/\s+/g, " ").replace(/^.* Müşteri menüsünde: hayır( \(siteye bağlı değil\))?/, "").trim();
    };
    const TR_ALANLARI = ["id", "name", "member", "onMenu", "customerMenu", "customerListed", "price", "rows"];

    test("bağsız kalem: Mombasa'da lira tabanı yok, 'fiyat girilmemiş'; Tuzla ve Marina bugünkü gibi", async () => {
      for (const secim of ["tuzla", ALL_BRANCHES]) {
        const b = await bilgi(urun.bagsiz, secim);
        assert.deepEqual(b.branches.map((x) => x.id), ["tuzla", "marina", MOMBASA.id], secim);
        assert.equal(await satir(b, MOMBASA.id), "fiyat girilmemiş Menüde", secim);
        for (const id of ["tuzla", "marina"]) {
          const sube = b.branches.find((x) => x.id === id)!;
          assert.deepEqual([Object.keys(sube), sube.price], [TR_ALANLARI, { M: 200, L: 220, from: null }], `${secim}: ${id}, istemciye giden veri aynı`);
          assert.equal(await satir(b, id), "200 ₺ / 220 ₺ taban Şube fiyatı Menüde", `${secim}: ${id}`);
        }
      }
    });

    test("bağsız kalem: Mombasa'nın kendi fiyatı kendi para biriminde; kendi L'si yoksa lira tabanının L'si yazılmaz", async () => {
      const an = new Date("2026-11-20T02:00:00.000Z");
      await o.db.insert(s.saleItemBranchPrices).values({ saleItemId: urun.bagsizKalem, branchId: MOMBASA.id, priceMinor: 45_000, priceMinorL: 0, effectiveFrom: an, source: "panel" });
      const oku = async () => satir(await bilgi(urun.bagsiz, "tuzla"), MOMBASA.id);
      assert.equal(await oku(), "450 KES 20 Kasım 05:00'ten Menüde");
      await o.db.update(s.saleItemBranchPrices).set({ priceMinorL: 52_000 }).where(eq(s.saleItemBranchPrices.saleItemId, urun.bagsizKalem));
      assert.equal(await oku(), "450 KES / 520 KES 20 Kasım 05:00'ten Menüde");
      // L boyu silindi: şubenin satırında kalan L yazılmaz
      await o.db.delete(s.products).where(and(eq(s.products.saleItemId, urun.bagsizKalem), eq(s.products.size, "L")));
      assert.equal(await oku(), "450 KES 20 Kasım 05:00'ten Menüde");
    });

    test("siteye bağlı kalem: sitenin lira tabanı Mombasa'nın fiyatı değil; sitenin satırı okunamadıysa '—'", async () => {
      await siteMenusu([siteKalemi]);
      const b = await bilgi(urun.bagli, "tuzla");
      assert.equal(b.bound, true);
      // Şube fiyatlarının kopyası henüz alınmadı: Mombasa'nın fiyatı bilinmiyor, "girilmemiş" denmez
      assert.equal(await satir(b, MOMBASA.id), "— Menüde");
      const marina = b.branches.find((x) => x.id === "marina")!;
      assert.deepEqual([Object.keys(marina), marina.price], [TR_ALANLARI, { M: 200, L: 220, from: null }]);
      assert.equal(await satir(b, "marina"), "200 ₺ / 220 ₺ taban Menüde");
      // Kopya alındı, şubenin satırı yok
      await durumYaz("menu_site_branch_prices", { now: null, at: "2026-11-25T06:00:00.000Z", rows: [] });
      assert.equal(await satir(await bilgi(urun.bagli, "tuzla"), MOMBASA.id), "fiyat girilmemiş Menüde");
      await durumYaz("menu_site_branch_prices", { now: null, at: "2026-11-25T06:00:00.000Z", rows: [{ id: SITE_KALEMI, branch: MOMBASA.id, priceMinor: 45_000, priceMinorL: 52_000, effectiveFrom: "2026-11-20T02:00:00.000Z", createdAt: "" }] });
      const fiyatli = async () => satir(await bilgi(urun.bagli, "tuzla"), MOMBASA.id);
      assert.equal(await fiyatli(), "450 KES / 520 KES 20 Kasım 05:00'ten Menüde");
      await siteMenusu([{ ...siteKalemi, priceMinorL: 0 }]);
      assert.equal(await fiyatli(), "450 KES 20 Kasım 05:00'ten Menüde", "kalem sitede tek boy");
      // Sitenin listesinde kalem yok: fiyat bilinmiyor, "girilmemiş" denmez
      await siteMenusu([]);
      const yok = await bilgi(urun.bagli, "tuzla");
      for (const id of ["marina", MOMBASA.id]) {
        assert.deepEqual(Object.keys(yok.branches.find((x) => x.id === id)!), TR_ALANLARI, id);
        assert.equal(await satir(yok, id), "— Menüde", id);
      }
    });

    test("Toplu değiştir'in Şube listesinde yabancı para birimli şube yok", async () => {
      const { loadBranchBulk } = await import("../src/server/data/branch-prices");
      const eski = process.env.KARAOKE_SYNC_SECRET;
      process.env.KARAOKE_SYNC_SECRET = randomBytes(32).toString("hex");
      try {
        await durumYaz("menu_sync", { writesBranchPrice: true });
        assert.deepEqual((await loadBranchBulk())?.branches, [{ id: "marina", name: "Marina" }]);
      } finally {
        if (eski === undefined) delete process.env.KARAOKE_SYNC_SECRET;
        else process.env.KARAOKE_SYNC_SECRET = eski;
      }
    });
  });
});
