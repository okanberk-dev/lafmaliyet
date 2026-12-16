// Para kapıları (P10c; docs/PARA-BICIMI.md › P10c), gerçek Postgres'te. Para altınının kurulumuna (tests/helpers/para-altin-db.ts,
// "verili": Nairobi KES perakende, işaretli 777.777 KES verisiyle) para birimi KES olan bir kafe (Mombasa) eklenir:
// - sabit gideri durdurma ve silme, yatırımı silme kaydın şubesiyle (ayniParaKaydi): Tuzla seçiliyken Kenya'nın kalemi,
//   Kenya seçiliyken Türkiye'nin ve işletme genelinin kalemi durdurulmaz, silinmez; kendi kalemi serbest;
// - harcamayı geri almada kasadan çıkan satır yalnız aynı para birimli şubedeyse bağlanır; fişin KDV'si her şubede aynı
//   kuralla (Kenya kasasının KDV'li harcaması silinip geri alınır, bağı ve KDV'si yerine döner);
// - açılış öncesi kayıtların toplu ataması yabancı para birimli şubeye yazmaz;
// - menünün fiyatı ana para biriminde: Kenya kafesi kalemin menüsüne alınmaz (ürün kartı, Yeni ürün), oradan çıkarmak
//   serbest; fiyat eylemleri ekran sınıfı "hazir" olsa da Kenya şubesine şube fiyatı yazmaz, sabitlemez;
// - Türkiye seçimlerinde aynı eylemler bugünkü gibi.
//
// PARA_KAPILARI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/para-kapilari-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import { backfillForeignTargetText } from "../src/lib/branch-backfill";
import { EKRAN_PARA_SINIFI, paraKapaliHatasiMetni, type EkranParaKaydi } from "../src/lib/ekran-para";
import { yabanciMenuSubesiHatasi } from "../src/lib/menu/branches";
import { BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI } from "../src/lib/yabanci-rapor";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";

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
});
