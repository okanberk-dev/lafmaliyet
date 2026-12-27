// Ad eşlemesinin şube ayrımı (P7; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P7; kural src/lib/ad-esleme.ts;
// docs/SUBE.md › Ad eşlemesi ve yabancı şube), gerçek Postgres'te. Kütükte Kenya şubesi var (Nairobi, KES; açılış kapısı
// eylemi reddettiği için satır doğrudan yazılır) ve "Espresso" adı Türkiye'nin ürününe hafızada bağlı. Her yolda:
//
// - Nairobi'nin satırı ürünsüz kalır: gün alımı (satış kalemi, sitenin kalemi, ad hafızası; kasanın hizmet işareti kalır),
//   "adı hatırla"nın yeniden bağlaması (ay toplamı, ay vermeden, HİZMET), elle eşleştirmenin hafızası, öneriler, "Yeni ürün
//   aç", "Panelde ürün aç (siteden)" (kalemin kimliği ve ad), Kasada var, ikram ve stok defterinin okuma anı bağı;
// - Nairobi'nin satırını elle bağlayan eylem doğal bir metinle reddeder, hiçbir şey yazmaz (ad hafızası da);
// - Türkiye reçetesiyle Nairobi'nin satırından stok düşmez;
// - Türkiye'de "eski ürün" denen ad Nairobi'nin satırında okunmaz: satır eşleşmemiş kalır (AsilPOS kartı, veri kümesi,
//   asistanın günlük satışı, stok defterinin bekleyenleri);
// - Tuzla ve Marina'nın satırları aynı yollarda bugünkü gibi bağlanır (Nairobi varken de).
//
// Nairobi yokken bugünkü davranış tests/ad-esleme-db.test.ts'te (P7'de değişmedi).
// AD_ESLEME_YABANCI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: AD_ESLEME_YABANCI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/ad-esleme-yabanci-db.test.ts

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import type { YerelUrun } from "../src/lib/asilpos/yerel-urunler";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES } from "../src/lib/branches";
import { singleTill } from "../src/lib/pos/tills";
import * as s from "../src/server/db/schema";

import { GECIS, gunGovdesi, gunYaz, hafiza, kurAdEsleme, kutukOkumasi, listeSatiri, listeYaz, NAIROBI, satirlar, SIMDI, sorgulariYakala, type AdEslemeOrtami, type Temel } from "./helpers/ad-esleme-db";

const URL_ = process.env.AD_ESLEME_YABANCI_TEST_DATABASE_URL;

/** Eylemin ret metni (src/lib/ad-esleme.ts yabanciSatirMetni) */
const RET = "Nairobi başka para birimiyle (KES) çalışıyor; satışları paneldeki ürünlere bağlanmaz, kasanın gönderdiği kimlikle şubenin kataloğuna bağlanır.";
const yerel = (id: string, name: string, posNames: string[]): YerelUrun => ({ id, name, category: "Sıcak içecekler", posNames, price: 90, priceL: null, kdv: 10, active: true, hidden: false, twin: null });

/** Eylemin sonucu ret mi (attempt'in biçimi: { ok: false, error }) */
function reddedildi(r: { ok: boolean; error?: string }, ne: string): void {
  assert.equal(r.ok, false, `${ne}: reddedilmedi: ${JSON.stringify(r)}`);
  assert.equal(r.error, RET, ne);
}

describe("ad eşlemesi ve yabancı para birimli şube (P7): Nairobi'nin satırı Türkiye ürününe bağlanmaz", { skip: !URL_ && "AD_ESLEME_YABANCI_TEST_DATABASE_URL yok" }, () => {
  let o: AdEslemeOrtami;
  let t: Temel;
  const urunSayisi = async () => (await o.db.select({ id: s.products.id }).from(s.products)).length;
  const hafizaSayisi = async () => (await o.db.select().from(s.posMappings)).length;

  before(async () => {
    o = await kurAdEsleme(URL_!, `lm_ad_esleme_ke_${process.pid}`, { kenya: true });
  });
  after(async () => {
    await o?.kapat();
  });
  beforeEach(async () => {
    t = await o.sifirla();
  });

  test("kütükte Nairobi Kenya şilini ile; Espresso adı Türkiye ürününe hafızada bağlı", async () => {
    const [b] = await o.db.select({ currency: s.branches.currency }).from(s.branches).where(eq(s.branches.id, NAIROBI.id));
    assert.equal(b?.currency, "KES");
    assert.equal((await hafiza(o.db, "Espresso"))?.productId, t.espresso);
  });

  test("gün alımı: satış kalemi, sitenin kalemi ve ad hafızası Nairobi'nin satırını bağlamaz; hizmet işareti kalır; Marina'nınkini bağlar", async () => {
    await o.db.transaction((tx) => o.saleItems.syncSaleItems(tx, [t.ihlamur]));
    const [{ saleItemId }] = await o.db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, t.ihlamur));
    assert.ok(saleItemId, "Ihlamur'un satış kalemi var");
    const satirlarGun = [{ posName: "IHLAMUR KASA", saleItemId }, { posName: "LATTE ORTA", siteMenuId: "mnu-0700", slot: "M" as const }, { posName: "Espresso" }, { posName: "KARAOKE", isService: true }];
    const ke = await o.ingest.storePosDay(o.db, gunGovdesi("2026-12-05", satirlarGun, NAIROBI.currency), new Date(SIMDI), NAIROBI.id);
    assert.deepEqual(ke, { ok: true, lines: 4, matched: 1, unmatched: ["Espresso", "IHLAMUR KASA", "LATTE ORTA"] });
    const tr = await o.ingest.storePosDay(o.db, gunGovdesi("2026-12-05", satirlarGun), new Date(SIMDI), "marina");
    assert.deepEqual(tr, { ok: true, lines: 4, matched: 4, unmatched: [] });
    const yazilan = await o.db
      .select({ branchId: s.posDailySales.branchId, posName: s.posDailySales.posName, productId: s.posDailySales.productId, isService: s.posDailySales.isService, saleItemId: s.posDailySales.saleItemId, siteMenuId: s.posDailySales.siteMenuId })
      .from(s.posDailySales)
      .orderBy(s.posDailySales.id);
    assert.deepEqual(
      yazilan.map((x) => [x.branchId, x.posName, x.productId, x.isService]),
      [
        ["nairobi", "IHLAMUR KASA", null, false],
        ["nairobi", "LATTE ORTA", null, false],
        ["nairobi", "Espresso", null, false],
        ["nairobi", "KARAOKE", null, true],
        ["marina", "IHLAMUR KASA", t.ihlamur, false],
        ["marina", "LATTE ORTA", t.latte, false],
        ["marina", "Espresso", t.espresso, false],
        ["marina", "KARAOKE", null, true],
      ],
    );
    // Kasanın gönderdiği kimlikler veri olarak saklanır (KP-20b'nin perakende kataloğu kullanabilir); bağ kurulmaz
    assert.deepEqual(yazilan.filter((x) => x.branchId === "nairobi").map((x) => [x.saleItemId, x.siteMenuId]).slice(0, 2), [
      [saleItemId, null],
      [null, "mnu-0700"],
    ]);
  });

  test("adı hatırla (ay toplamı ve ay vermeden): Türkiye satırları bağlanır, Nairobi'ninki ürünsüz kalır; HİZMET de Nairobi'ye geçmez", async () => {
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "MOCHA" }]);
    await gunYaz(o.db, "tuzla", "2026-11-10", [{ posName: "MOCHA" }]);
    await gunYaz(o.db, NAIROBI.id, "2026-12-01", [{ posName: "MOCHA" }]);
    await gunYaz(o.db, NAIROBI.id, "2026-11-12", [{ posName: "mocha" }]);
    const r = await o.withBranchScope("marina", () =>
      o.sales.matchAsilposName({ month: "2026-12", posName: "MOCHA", productId: t.latte, isService: false, current: { productId: null, isService: false } }),
    );
    assert.deepEqual(r, { ok: true, data: { days: 1, others: 1 } });
    assert.deepEqual((await satirlar(o.db, "MOCHA")).map((x) => [x.branchId, x.productId]), [
      ["marina", t.latte],
      ["nairobi", null],
      ["tuzla", t.latte],
    ]);
    assert.deepEqual((await satirlar(o.db, "mocha")).map((x) => x.productId), [null]);
    // Ay vermeden (Ayarlar › AsilPOS): ürün ve HİZMET
    await gunYaz(o.db, "marina", "2026-12-02", [{ posName: "CAY" }, { posName: "KARAOKE SAATI" }]);
    await gunYaz(o.db, NAIROBI.id, "2026-12-02", [{ posName: "CAY" }, { posName: "KARAOKE SAATI" }]);
    assert.deepEqual(await o.sales.matchAsilposName({ month: null, posName: "CAY", productId: t.ihlamur, isService: false }), { ok: true, data: { days: 0, others: 1 } });
    assert.deepEqual(await o.sales.matchAsilposName({ month: null, posName: "KARAOKE SAATI", productId: null, isService: true }), { ok: true, data: { days: 0, others: 1 } });
    assert.deepEqual((await satirlar(o.db, "CAY")).map((x) => [x.branchId, x.productId, x.isService]), [
      ["marina", t.ihlamur, false],
      ["nairobi", null, false],
    ]);
    assert.deepEqual((await satirlar(o.db, "KARAOKE SAATI")).map((x) => [x.branchId, x.productId, x.isService]), [
      ["marina", null, true],
      ["nairobi", null, false],
    ]);
  });

  test("elle bağlama: satırı yalnız Nairobi'de olan ad reddedilir, ad hafızaya yazılmaz", async () => {
    await gunYaz(o.db, NAIROBI.id, "2026-12-01", [{ posName: "CHAI LATTE" }]);
    const ay = await o.withBranchScope(NAIROBI.id, () =>
      o.sales.matchAsilposName({ month: "2026-12", posName: "CHAI LATTE", productId: t.latte, isService: false, current: { productId: null, isService: false } }),
    );
    reddedildi(ay, "ay toplamı");
    reddedildi(await o.sales.matchAsilposName({ month: null, posName: "CHAI LATTE", productId: t.latte, isService: false }), "ay vermeden");
    reddedildi(await o.sales.matchAsilposName({ month: null, posName: "CHAI LATTE", productId: null, isService: true }), "HİZMET");
    reddedildi(await o.sales.setLegacyMatch({ month: "2026-12", posName: "CHAI LATTE", lineId: null }), "eski ürün");
    assert.equal(await hafiza(o.db, "CHAI LATTE"), undefined, "hafızaya yazılmadı");
    assert.deepEqual((await satirlar(o.db, "CHAI LATTE")).map((x) => [x.productId, x.isService]), [[null, false]]);
    // İkram adı (hiç satırı yok) ay vermeden bugünkü gibi bağlanır: hafıza işletme genelidir, Türkiye'nin kararı
    assert.equal((await o.sales.matchAsilposName({ month: null, posName: "DOGUM GUNU KEKI", productId: t.ihlamur, isService: false })).ok, true);
  });

  test("eski ürün: Tuzla satırının kimliğiyle yalnız Nairobi'de geçen ad hafızaya yazılmaz; başka ad (Nairobi varken de) bugünkü gibi", async () => {
    const [keks, gofret] = await listeYaz(o.db, "tuzla", "2026-12", [{ posName: "KEKS" }, { posName: "GOFRET" }]);
    await gunYaz(o.db, NAIROBI.id, "2026-12-01", [{ posName: "UGALI" }, { posName: "MANDAZI" }]);
    reddedildi(await o.sales.setLegacyMatch({ month: "2026-12", posName: "UGALI", lineId: keks.id }), "eski ürün");
    assert.equal(await hafiza(o.db, "UGALI"), undefined, "UGALI eski ürün yapılmadı");
    assert.equal(await hafiza(o.db, "KEKS"), undefined);
    // Satırın kendi adıyla (büyük / küçük harf farkı yok) bugünkü gibi
    assert.deepEqual(await o.sales.setLegacyMatch({ month: "2026-12", posName: "keks", lineId: keks.id }), { ok: true, data: null });
    assert.equal((await hafiza(o.db, "KEKS"))?.legacy, true);
    // Satırın adından farklı, Nairobi'de geçmeyen ad (bayat sayfa) Nairobi varken de Tuzla'da bugünkü gibi kabul edilir
    const [kurabiye] = await listeYaz(o.db, "tuzla", "2026-12", [{ posName: "KURABIYE" }]);
    assert.deepEqual(await o.sales.setLegacyMatch({ month: "2026-12", posName: "ESKI AD", lineId: kurabiye.id }), { ok: true, data: null });
    assert.equal((await hafiza(o.db, "ESKI AD"))?.legacy, true);
    // Yeni ürün aç satırın kendi adını hatırlar (istekteki adı değil): Nairobi'de geçen adla gelse de Tuzla satırı bugünkü gibi
    // bağlanır, Nairobi'nin adı hafızaya yazılmaz ve onun satırı ürünsüz kalır
    const yeni = await o.withBranchScope("tuzla", () =>
      o.sales.createProductForSalesLine({ month: "2026-12", posName: "MANDAZI", lineId: gofret.id, name: "Gofret", size: "Tek", categoryId: t.cat, price: 60 }),
    );
    assert.equal(yeni.ok, true, JSON.stringify(yeni));
    const pid = yeni.ok ? yeni.data.productId : -1;
    assert.equal((await listeSatiri(o.db, gofret.id)).productId, pid);
    assert.equal((await hafiza(o.db, "GOFRET"))?.productId, pid);
    assert.equal(await hafiza(o.db, "MANDAZI"), undefined);
    assert.deepEqual((await satirlar(o.db, "MANDAZI")).map((x) => [x.branchId, x.productId]), [[NAIROBI.id, null]]);
  });

  test("ay vermeden: yalnız Nairobi'nin ikramında ya da iptalinde geçen ad reddedilir; Marina'nın ikramında da geçen ad bağlanır", async () => {
    await gunYaz(o.db, NAIROBI.id, "2026-12-04", [], [
      { posName: "MAZIWA IKRAM", qty: 1, menuValue: 300, reason: "Personel" },
      { posName: "CHAI IKRAM", qty: 1, menuValue: 300, reason: "Personel" },
    ]);
    await gunYaz(o.db, "marina", "2026-12-04", [], [{ posName: "chai ikram", qty: 1, menuValue: 300, reason: "Personel" }]);
    await o.db
      .update(s.posDayReports)
      .set({ iptal: [{ posName: "MANDAZI IPTAL", siteMenuId: null, slot: null, qty: 1, listValue: 200, reason: "Yanlış ürün", prepared: true, refund: false }] })
      .where(eq(s.posDayReports.branchId, NAIROBI.id));
    reddedildi(await o.sales.matchAsilposName({ month: null, posName: "MAZIWA IKRAM", productId: t.latte, isService: false }), "yalnız Nairobi'nin ikramı");
    reddedildi(await o.sales.matchAsilposName({ month: null, posName: "Mandazi Iptal", productId: t.ihlamur, isService: false }), "yalnız Nairobi'nin iptali");
    assert.equal(await hafiza(o.db, "MAZIWA IKRAM"), undefined);
    assert.equal(await hafiza(o.db, "MANDAZI IPTAL"), undefined);
    assert.deepEqual(await o.sales.matchAsilposName({ month: null, posName: "CHAI IKRAM", productId: t.latte, isService: false }), { ok: true, data: { days: 0, others: 0 } });
    assert.equal((await hafiza(o.db, "CHAI IKRAM"))?.productId, t.latte);
    // Okurken Nairobi'nin ikramı yine bağlanmaz, Marina'nınki bağlanır
    const ke = await o.ikram.loadAsilposIkram(o.db, singleTill(NAIROBI.id, GECIS), {}, NAIROBI.id);
    assert.deepEqual(ke.lines.map((l) => [l.posName, l.productId]), [["MAZIWA IKRAM", null], ["CHAI IKRAM", null], ["MANDAZI IPTAL", null]]);
    const tr = await o.ikram.loadAsilposIkram(o.db, singleTill("marina", GECIS), {}, "marina");
    assert.deepEqual(tr.lines.map((l) => [l.posName, l.productId]), [["chai ikram", t.latte]]);
  });

  test("kütük işlem başına bir kez: toplu öneri satır başına okumaz (Nairobi varken de)", async () => {
    const liste = await listeYaz(o.db, "tuzla", "2026-10", Array.from({ length: 30 }, (_, i) => ({ posName: `KEK ${i + 1}` })));
    const { out, sorgular } = await sorgulariYakala(o.db, () => o.sales.applyLineMatches("2026-10", liste.map((l) => ({ lineId: l.id, productId: t.ihlamur }))));
    assert.deepEqual(out, { ok: true, data: { applied: 30, skipped: 0 } });
    assert.equal(kutukOkumasi(sorgular), 1);
  });

  test("öneriler: AsilPOS ay toplamında Türkiye satırları bağlanır, yalnız Nairobi'de kalan ad uygulanmaz", async () => {
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "TOST" }]);
    await gunYaz(o.db, NAIROBI.id, "2026-12-01", [{ posName: "TOST" }, { posName: "MANDAZI" }]);
    const a = await o.sales.applyAsilposMatches("2026-12", [
      { posName: "TOST", productId: t.latte },
      { posName: "MANDAZI", productId: t.ihlamur },
    ]);
    assert.deepEqual(a, { ok: true, data: { applied: 1, skipped: 1 } });
    assert.deepEqual((await satirlar(o.db, "TOST")).map((x) => [x.branchId, x.productId]), [
      ["marina", t.latte],
      ["nairobi", null],
    ]);
    assert.deepEqual((await satirlar(o.db, "MANDAZI")).map((x) => x.productId), [null]);
    assert.equal(await hafiza(o.db, "MANDAZI"), undefined);
    const yalniz = await o.sales.applyAsilposMatches("2026-12", [{ posName: "MANDAZI", productId: t.ihlamur }]);
    assert.equal(yalniz.ok, false);
  });

  test("eski kasa satırı: Nairobi'nin satırını eşleştirmek, eski ürün yapmak, yeni ürün açmak ve öneriyle bağlamak reddedilir; hiçbir şey yazılmaz", async () => {
    const [ke] = await listeYaz(o.db, NAIROBI.id, "2026-10", [{ posName: "ESPRESSO" }]);
    const [tr] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "WAFFLE" }]);
    const once = { urun: await urunSayisi(), hafiza: await hafizaSayisi() };
    reddedildi(await o.sales.setLineMatch(ke.id, t.espresso, false), "ürün");
    reddedildi(await o.sales.setLineMatch(ke.id, null, true), "HİZMET");
    reddedildi(await o.sales.setLineMatch(ke.id, null, false), "eşleşmeyi kaldır (hafızayı silerdi)");
    reddedildi(await o.sales.setLegacyMatch({ month: "2026-10", posName: "ESPRESSO", lineId: ke.id }), "eski ürün");
    reddedildi(await o.sales.applyLineMatches("2026-10", [{ lineId: tr.id, productId: t.ihlamur }, { lineId: ke.id, productId: t.espresso }]), "öneri (Tuzla satırıyla birlikte)");
    reddedildi(
      await o.withBranchScope(NAIROBI.id, () => o.sales.createProductForSalesLine({ month: "2026-10", posName: "ESPRESSO", lineId: ke.id, name: "Kenya Espresso", size: "Tek", categoryId: t.cat, price: 250 })),
      "yeni ürün aç",
    );
    assert.equal((await listeSatiri(o.db, ke.id)).productId, null);
    assert.equal((await listeSatiri(o.db, tr.id)).productId, null, "aynı istekteki Tuzla satırı da yazılmadı (tek işlem)");
    assert.deepEqual({ urun: await urunSayisi(), hafiza: await hafizaSayisi() }, once);
    assert.equal((await hafiza(o.db, "ESPRESSO"))?.productId, t.espresso, "Türkiye'nin hafızası silinmedi");
    // Mağazaya yeni elle satır yazılmaz (satışları AsilPOS'tan gelir); duran satırın düzeltilmesinde hafıza uygulanmaz: ürünsüz.
    // Mağaza olmayan yurt dışı şubesinin yeni satırı: tests/yabanci-rapor-db.test.ts (Mombasa)
    const yeni = await o.sales.saveLine({ id: null, month: "2026-10", posName: "ESPRESSO", qty: 1, revenue: 250, branchId: NAIROBI.id });
    assert.equal(yeni.ok, false, "mağazaya elle satır");
    const duzelt = await o.sales.saveLine({ id: ke.id, month: "2026-10", posName: "ESPRESSO", qty: 1, revenue: 250 });
    assert.equal(duzelt.ok, true, JSON.stringify(duzelt));
    const keSatirlari = await o.db.select().from(s.salesLines).where(eq(s.salesLines.branchId, NAIROBI.id));
    assert.equal(keSatirlari.length, 1);
    assert.ok(keSatirlari.every((x) => x.productId === null && !x.isService), "Nairobi'nin satırlarına hafıza uygulanmadı");
    // Türkiye'nin elle eşleştirmesi Nairobi'nin aynı adlı AsilPOS gününe geçmez
    await gunYaz(o.db, NAIROBI.id, "2026-12-01", [{ posName: "WAFFLE" }]);
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "WAFFLE" }]);
    assert.deepEqual(await o.sales.setLineMatch(tr.id, t.ihlamur, false), { ok: true, data: { others: 0 } });
    assert.deepEqual((await satirlar(o.db, "WAFFLE")).map((x) => [x.branchId, x.productId]), [
      ["marina", t.ihlamur],
      ["nairobi", null],
    ]);
  });

  test("Yeni ürün aç (AsilPOS): yalnız Nairobi'de olan ad reddedilir, ürün açılmaz; iki şubede olan adda Türkiye satırları bağlanır", async () => {
    await gunYaz(o.db, NAIROBI.id, "2026-12-01", [{ posName: "SAMOSA" }, { posName: "BROWNIE" }]);
    await gunYaz(o.db, "marina", "2026-12-02", [{ posName: "BROWNIE" }]);
    const n = await urunSayisi();
    reddedildi(await o.withBranchScope(ALL_BRANCHES, () => o.sales.createProductForSalesLine({ month: "2026-12", posName: "SAMOSA", lineId: null, name: "Samosa", size: "Tek", categoryId: t.cat, price: 90 })), "yalnız Nairobi");
    assert.equal(await urunSayisi(), n, "ürün açılmadı");
    const b = await o.withBranchScope("marina", () => o.sales.createProductForSalesLine({ month: "2026-12", posName: "BROWNIE", lineId: null, name: "Brownie", size: "Tek", categoryId: t.cat, price: 120 }));
    assert.equal(b.ok, true, JSON.stringify(b));
    const bid = b.ok ? b.data.productId : 0;
    assert.deepEqual((await satirlar(o.db, "BROWNIE")).map((x) => [x.branchId, x.productId]), [
      ["marina", bid],
      ["nairobi", null],
    ]);
  });

  test("Panelde ürün aç (siteden): Nairobi seçiliyken ve ad yalnız Nairobi'deyken reddedilir; Tümü'de kalemin kimliği ve ad Nairobi'nin satırlarını bağlamaz", async () => {
    await gunYaz(o.db, NAIROBI.id, "2026-12-01", [{ posName: "HİNDİ SANDVİÇ", siteMenuId: "mnu-0500", slot: "M" }, { posName: "KENYA SANDVIC", siteMenuId: "mnu-0500", slot: "M" }]);
    const ke = await listeYaz(o.db, NAIROBI.id, "2026-12", [{ posName: "HİNDİ SANDVİÇ" }]);
    const girdi = { month: "2026-12", posName: "HİNDİ SANDVİÇ", slot: "M" as const, siteMenuId: "mnu-0500", name: "Hindi Sandviç", categoryId: t.cat, rows: [{ slot: "M" as const, size: "Tek" as const }] };
    const n = await urunSayisi();
    reddedildi(await o.withBranchScope(NAIROBI.id, () => o.sales.openSiteProductForSalesLine(girdi)), "Nairobi seçili");
    reddedildi(await o.withBranchScope(ALL_BRANCHES, () => o.sales.openSiteProductForSalesLine(girdi)), "ad yalnız Nairobi'de");
    assert.equal(await urunSayisi(), n, "ürün açılmadı");
    await gunYaz(o.db, "marina", "2026-12-02", [{ posName: "HİNDİ SANDVİÇ", siteMenuId: "mnu-0500", slot: "M" }]);
    const [tr] = await listeYaz(o.db, "tuzla", "2026-12", [{ posName: "HİNDİ SANDVİÇ" }]);
    const r = await o.withBranchScope(ALL_BRANCHES, () => o.sales.openSiteProductForSalesLine(girdi));
    assert.equal(r.ok, true, JSON.stringify(r));
    const pid = r.ok ? r.data.productId : 0;
    assert.ok(pid, "ürün açıldı");
    assert.deepEqual((await satirlar(o.db, "HİNDİ SANDVİÇ")).map((x) => [x.branchId, x.productId]), [
      ["marina", pid],
      ["nairobi", null],
    ]);
    assert.deepEqual((await satirlar(o.db, "KENYA SANDVIC")).map((x) => x.productId), [null], "kalemin kimliği Nairobi'nin satırını bağlamadı");
    assert.equal((await listeSatiri(o.db, tr.id)).productId, pid);
    assert.equal((await listeSatiri(o.db, ke[0].id)).productId, null, "Tümü'de Nairobi'nin eski kasa satırı bağlanmadı");
  });

  test("Kasada var, panelde yok: Nairobi'nin kasa ürünü bağlanmaz ve panele alınmaz; Marina'nınki bağlanınca Nairobi'nin satırı ürünsüz kalır", async () => {
    await o.yerelKayit.saveYerelUrunler(o.db, NAIROBI.id, { version: 1, at: "2026-12-09T21:00:00.000Z", total: 1, truncated: 0, twins: 0, items: [yerel("01IHL", "Ihlamur", ["IHLAMUR"])] });
    await o.yerelKayit.saveYerelUrunler(o.db, "marina", { version: 1, at: "2026-12-09T21:00:00.000Z", total: 2, truncated: 0, twins: 0, items: [yerel("01IHL", "Ihlamur", ["IHLAMUR"]), yerel("01PAP", "Papatya Çayı", ["PAPATYA ÇAYI"])] });
    await gunYaz(o.db, NAIROBI.id, "2026-12-01", [{ posName: "IHLAMUR" }, { posName: "PAPATYA ÇAYI" }]);
    await gunYaz(o.db, "marina", "2026-12-02", [{ posName: "IHLAMUR" }]);
    await gunYaz(o.db, "tuzla", "2026-12-02", [{ posName: "PAPATYA ÇAYI" }]);
    const n = await urunSayisi();
    reddedildi(await o.kasadaVar.bindLocalProduct({ branchId: NAIROBI.id, kasaId: "01IHL" }), "Bağla");
    reddedildi(await o.kasadaVar.takeLocalProduct({ branchId: NAIROBI.id, kasaId: "01IHL", name: "Kenya Ihlamur", categoryId: t.cat, rows: [{ posName: "IHLAMUR", size: "Tek" }] }), "Panele al");
    assert.equal(await urunSayisi(), n);
    assert.equal(await hafiza(o.db, "IHLAMUR"), undefined);
    const b = await o.kasadaVar.bindLocalProduct({ branchId: "marina", kasaId: "01IHL" });
    assert.equal(b.ok, true, JSON.stringify(b));
    assert.deepEqual(b.ok && [b.data.lines, b.data.digerSube], [1, 0]);
    const p = await o.kasadaVar.takeLocalProduct({ branchId: "marina", kasaId: "01PAP", name: "Papatya Çayı", categoryId: t.cat, rows: [{ posName: "PAPATYA ÇAYI", size: "Tek" }] });
    assert.equal(p.ok, true, JSON.stringify(p));
    assert.deepEqual(p.ok && [p.data.lines, p.data.digerSube], [1, 1]);
    assert.deepEqual((await satirlar(o.db, "IHLAMUR")).map((x) => [x.branchId, x.productId === null]), [
      ["marina", false],
      ["nairobi", true],
    ]);
    assert.deepEqual((await satirlar(o.db, "PAPATYA ÇAYI")).map((x) => [x.branchId, x.productId === null]), [
      ["nairobi", true],
      ["tuzla", false],
    ]);
  });

  test("ikram: Nairobi'nin ikramı sitenin kalemi ve ad hafızasıyla bağlanmaz; Marina'nınki bağlanır", async () => {
    const ikram = [
      { posName: "ESPRESSO", qty: 2, menuValue: 500, reason: "Doğum günü" },
      { posName: "LATTE IKRAM", siteMenuId: "mnu-0700", slot: "M" as const, qty: 1, menuValue: 400, reason: "Personel" },
    ];
    await gunYaz(o.db, NAIROBI.id, "2026-12-04", [], ikram);
    await gunYaz(o.db, "marina", "2026-12-04", [], ikram);
    const ke = await o.ikram.loadAsilposIkram(o.db, singleTill(NAIROBI.id, GECIS), {}, NAIROBI.id);
    assert.deepEqual(ke.lines.map((l) => [l.branchId, l.posName, l.productId, l.isService]), [
      ["nairobi", "ESPRESSO", null, false],
      ["nairobi", "LATTE IKRAM", null, false],
    ]);
    const tr = await o.ikram.loadAsilposIkram(o.db, singleTill("marina", GECIS), {}, "marina");
    assert.deepEqual(tr.lines.map((l) => [l.posName, l.productId]), [
      ["ESPRESSO", t.espresso],
      ["LATTE IKRAM", t.latte],
    ]);
    // İki kasa birlikte okunduğunda da satır kendi şubesinin kuralıyla
    const iki = await o.withBranchScope(ALL_BRANCHES, () => o.ikram.loadAsilposIkram(o.db, { marina: GECIS, [NAIROBI.id]: GECIS }));
    assert.deepEqual(
      iki.lines.filter((l) => l.posName === "ESPRESSO").map((l) => [l.branchId, l.productId]),
      [["marina", t.espresso]],
      "Tümü'de Nairobi'nin günü okunmaz (P4), Marina'nınki bağlı",
    );
  });

  test("stok defteri: Nairobi'nin ürünsüz satırı okuma anında da bağlanmaz, Türkiye reçetesiyle stok düşmez; Marina'nınki düşer", async () => {
    const gun = [{ posName: "ESPRESSO", qty: 3 }, { posName: "LATTE ORTA", qty: 1, siteMenuId: "mnu-0700", slot: "M" as const }];
    await gunYaz(o.db, NAIROBI.id, "2026-12-05", gun);
    await gunYaz(o.db, "marina", "2026-12-05", gun);
    const cikis = async (branchId: string, currency: string | null) => {
      const ds = await o.withBranchScope(branchId, () => o.dataset.loadDataset());
      const sube = { id: branchId, kind: "fiziksel" as const, active: true, features: [] as string[], currency };
      return o.stokDefteri.loadLedgerOutflows({ branch: sube, branchId, startsOn: "2026-12-05", to: "2026-12-05", switchDay: null, model: { ds } });
    };
    const ke = await cikis(NAIROBI.id, "KES");
    assert.equal(ke.moves.get(t.sut), undefined, `Nairobi'den süt düşmedi: ${JSON.stringify(ke.moves.get(t.sut))}`);
    assert.deepEqual(ke.pending.map((p) => p.name).sort(), ["ESPRESSO", "LATTE ORTA"]);
    const tr = await cikis("marina", null);
    const satis = (tr.moves.get(t.sut) ?? []).filter((m) => m.kind === "satis").reduce((a, m) => a + m.qty, 0);
    assert.equal(satis, -(3 * 30 + 200));
    assert.deepEqual(tr.pending, []);
  });

  // ---------------------------------------------------------------- "Eski ürün" işareti (pos_mappings.legacy)

  /**
   * "KEKS" (satış) ve "TADIM" (Nairobi'de yalnız ikram) iki şubede ürünsüz, Marina'da ikisine de "eski ürün" denir. Ad
   * Marina'da da geçtiği için eylem kabul eder: hafıza işletme genelidir
   */
  const eskiKeks = async () => {
    const ikram = [{ posName: "TADIM", qty: 2, menuValue: 90, reason: "Personel" }];
    await gunYaz(o.db, "marina", "2026-12-05", [{ posName: "KEKS", qty: 3 }, { posName: "TADIM" }], ikram);
    await gunYaz(o.db, NAIROBI.id, "2026-12-05", [{ posName: "KEKS", qty: 3 }], ikram);
    for (const posName of ["KEKS", "TADIM"]) {
      assert.deepEqual(await o.withBranchScope("marina", () => o.sales.setLegacyMatch({ month: "2026-12", posName, lineId: null })), { ok: true, data: null });
      assert.equal((await hafiza(o.db, posName))?.legacy, true);
    }
  };

  test("eski ürün işareti, Ayarlar › AsilPOS kartı: Marina'da ad eşleşmeyen sayılmaz, Nairobi'de satışı ve ikramı eşleşmeyen kalır", async () => {
    await eskiKeks();
    const { loadAsilposCard } = await import("../src/server/asilpos/status");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const gecis = (switchDay: string | null) => o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, NAIROBI.id, { switchDay }, "eski ürün testi"));
    const kart = async (branchId: string) => {
      const k = await loadAsilposCard(o.db, branchId, new Date(SIMDI));
      return { satis: k.unmatched.map((u) => u.posName), satisSayisi: k.unmatchedCount, ikram: k.unmatchedIkram.map((u) => u.posName), ikramSayisi: k.unmatchedIkramCount };
    };
    await gecis(GECIS);
    try {
      assert.deepEqual(await kart("marina"), { satis: [], satisSayisi: 0, ikram: [], ikramSayisi: 0 });
      assert.deepEqual(await kart(NAIROBI.id), { satis: ["KEKS"], satisSayisi: 1, ikram: ["TADIM"], ikramSayisi: 1 });
    } finally {
      await gecis(null);
    }
  });

  test("eski ürün işareti, veri kümesi: Tuzla'nın ve Tümü'nün satırı işaretlenir, Nairobi'ninki işaretten önceki gibi (alan hiç yok)", async () => {
    const [tr] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "KEKS" }]);
    await listeYaz(o.db, NAIROBI.id, "2026-10", [{ posName: "KEKS" }]);
    const oku = (scope: string) => o.withBranchScope(scope, async () => (await o.dataset.loadDataset()).salesLines);
    const once = await oku(NAIROBI.id);
    assert.deepEqual(once.map((l) => [l.posName, "legacy" in l]), [["KEKS", false]]);
    assert.deepEqual(await o.sales.setLegacyMatch({ month: "2026-10", posName: "KEKS", lineId: tr.id }), { ok: true, data: null });
    for (const scope of ["tuzla", ALL_BRANCHES]) assert.deepEqual((await oku(scope)).map((l) => [l.posName, l.legacy]), [["KEKS", true]], scope);
    assert.deepEqual(await oku(NAIROBI.id), once);
  });

  test("eski ürün işareti, asistanın günlük satışı: Marina'nın satırı bağlı sayılır, Nairobi'ninki sayılmaz", async () => {
    await eskiKeks();
    const { assistantReads } = await import("../src/server/assistant-reads");
    const oku = async (branchId: string) => (await assistantReads.dailySales("2026-12-05", "2026-12-05", branchId)).map((x) => [x.name, x.matched]);
    assert.deepEqual(await oku("marina"), [["KEKS", true], ["TADIM", true]]);
    assert.deepEqual(await oku(NAIROBI.id), [["KEKS", false]]);
  });

  test("eski ürün işareti, stok defteri: Marina'nın adedi atlanır, Nairobi'ninki eşleşmeyen olarak bekler", async () => {
    await eskiKeks();
    const cikis = async (branchId: string, currency: string | null) => {
      const ds = await o.withBranchScope(branchId, () => o.dataset.loadDataset());
      const sube = { id: branchId, kind: "fiziksel" as const, active: true, features: [] as string[], currency };
      const out = await o.stokDefteri.loadLedgerOutflows({ branch: sube, branchId, startsOn: "2026-12-05", to: "2026-12-05", switchDay: GECIS, model: { ds } });
      return { bekleyen: out.pending.map((p) => [p.kind, p.name, p.qty]), eski: out.skipped.legacy };
    };
    assert.deepEqual(await cikis("marina", null), { bekleyen: [], eski: 3 + 1 + 2 });
    assert.deepEqual(await cikis(NAIROBI.id, "KES"), { bekleyen: [["eslesmedi", "KEKS", 3], ["eslesmedi", "TADIM", 2]], eski: 0 });
  });
});
