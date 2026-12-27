// Ad eşlemesinin bugünkü davranışı Tuzla ve Marina'da (P7'den önce sabitlenir; plan: AsilPOS deposunun
// docs/09-KENYA-PERAKENDE.md §5.1 P7 "Tuzla ve Marina: değişmez"; docs/SUBE.md › Ad eşlemesi ve yabancı şube). Her yol
// gerçek Postgres'te, kendi çekirdeğiyle ya da sunucu eylemiyle:
//
// - gün alımı (storePosDay): satış kalemi, sitenin kalemi ve ad hafızası adımı; kasanın hizmet işareti; iki şubede;
// - "adı hatırla" (Satışlar'daki AsilPOS ay toplamı, matchAsilposName): aynı ayın iki şubedeki ürünsüz günleri ve öteki
//   ayların ürünsüz günleri bağlanır, başka ürüne bağlı gün değişmez; ay vermeden (Ayarlar › AsilPOS) ürün ve HİZMET;
// - elle eşleştirme (setLineMatch): eski kasa satırı, aynı ayın aynı şubedeki aynı adlı satırı, iki şubenin ürünsüz AsilPOS
//   günleri; öbür ay ve öbür şubenin eski kasa satırı değişmez;
// - önerileri uygula (applyLineMatches, applyAsilposMatches);
// - eski kasa satırı ekleme ve ad düzeltme (saveLine): hafızadaki ad satırı bağlar;
// - "Eski ürün" (setLegacyMatch; istekteki ad satırın adından farklı da olabilir, hafızaya istekteki ad yazılır) ve "Yeni
//   ürün aç" (createProductForSalesLine; satırın kendi adı hatırlanır), "Panelde ürün aç (siteden)" (openSiteProductForSalesLine; sitenin kalemiyle
//   ve adla, "Tümü"de iki şubenin eski kasa satırı);
// - Ürünler › "Kasada var, panelde yok" (Bağla, Panele al): öbür şubenin ürünsüz satırı da bağlanır;
// - okuma anında bağlananlar: AsilPOS ikramı (loadAsilposIkram) ve stok defterinin gün sonu satırı (loadLedgerOutflows;
//   reçeteyle stok düşer).
//
// Bu dosya P7'de değişmez: yabancı para birimli şubenin kuralı tests/ad-esleme-yabanci-db.test.ts'te.
// AD_ESLEME_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: AD_ESLEME_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/ad-esleme-db.test.ts

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import type { YerelUrun } from "../src/lib/asilpos/yerel-urunler";
import { ALL_BRANCHES } from "../src/lib/branches";
import { singleTill } from "../src/lib/pos/tills";
import * as s from "../src/server/db/schema";

import { GECIS, gunGovdesi, gunYaz, hafiza, kurAdEsleme, listeSatiri, listeYaz, satirlar, SIMDI, type AdEslemeOrtami, type Temel } from "./helpers/ad-esleme-db";

const URL_ = process.env.AD_ESLEME_TEST_DATABASE_URL;

const yerel = (id: string, name: string, posNames: string[]): YerelUrun => ({ id, name, category: "Sıcak içecekler", posNames, price: 90, priceL: null, kdv: 10, active: true, hidden: false, twin: null });

describe("ad eşlemesi: Tuzla ve Marina'nın bugünkü davranışı", { skip: !URL_ && "AD_ESLEME_TEST_DATABASE_URL yok" }, () => {
  let o: AdEslemeOrtami;
  let t: Temel;

  before(async () => {
    o = await kurAdEsleme(URL_!, `lm_ad_esleme_tr_${process.pid}`, { kenya: false });
  });
  after(async () => {
    await o?.kapat();
  });
  beforeEach(async () => {
    t = await o.sifirla();
  });

  test("gün alımı: satış kalemi, sitenin kalemi ve ad hafızası satırı ürüne bağlar; hizmet işareti HİZMET; iki şubede aynı", async () => {
    await o.db.transaction((tx) => o.saleItems.syncSaleItems(tx, [t.ihlamur]));
    const [{ saleItemId }] = await o.db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, t.ihlamur));
    assert.ok(saleItemId, "Ihlamur'un satış kalemi var");
    const gun = gunGovdesi("2026-12-05", [
      { posName: "IHLAMUR KASA", saleItemId },
      { posName: "LATTE ORTA", siteMenuId: "mnu-0700", slot: "M" },
      { posName: "Espresso" },
      { posName: "KARAOKE", isService: true },
      { posName: "BILINMEYEN" },
    ]);
    const r = await o.ingest.storePosDay(o.db, gun, new Date(SIMDI), "marina");
    assert.deepEqual(r, { ok: true, lines: 5, matched: 4, unmatched: ["BILINMEYEN"] });
    const yazilan = await o.db.select({ posName: s.posDailySales.posName, productId: s.posDailySales.productId, isService: s.posDailySales.isService }).from(s.posDailySales).orderBy(s.posDailySales.id);
    assert.deepEqual(yazilan, [
      { posName: "IHLAMUR KASA", productId: t.ihlamur, isService: false },
      { posName: "LATTE ORTA", productId: t.latte, isService: false },
      { posName: "Espresso", productId: t.espresso, isService: false },
      { posName: "KARAOKE", productId: null, isService: true },
      { posName: "BILINMEYEN", productId: null, isService: false },
    ]);
    // Tuzla'nın günü (kasası ModPOS; gün yine saklanır) aynı hafızayla bağlanır
    const tuzla = await o.ingest.storePosDay(o.db, gunGovdesi("2026-12-05", [{ posName: "ESPRESSO" }, { posName: "LATTE ORTA", siteMenuId: "mnu-0700", slot: "M" }]), new Date(SIMDI), "tuzla");
    assert.deepEqual(tuzla, { ok: true, lines: 2, matched: 2, unmatched: [] });
    assert.deepEqual((await satirlar(o.db, "ESPRESSO")).map((x) => [x.branchId, x.productId]), [["tuzla", t.espresso]]);
  });

  test("adı hatırla (Satışlar'daki AsilPOS ay toplamı): ayın iki şubedeki ürünsüz günleri ve öteki ayların ürünsüz günleri bağlanır", async () => {
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "MOCHA" }]);
    await gunYaz(o.db, "marina", "2026-12-02", [{ posName: "mocha" }]);
    await gunYaz(o.db, "marina", "2026-12-03", [{ posName: "MOCHA", productId: t.ihlamur }]);
    await gunYaz(o.db, "marina", "2026-11-20", [{ posName: "MOCHA" }]);
    await gunYaz(o.db, "tuzla", "2026-12-01", [{ posName: "MOCHA" }]);
    await gunYaz(o.db, "tuzla", "2026-11-10", [{ posName: "MOCHA" }]);
    const r = await o.withBranchScope("marina", () =>
      o.sales.matchAsilposName({ month: "2026-12", posName: "MOCHA", productId: t.latte, isService: false, current: { productId: null, isService: false } }),
    );
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.ok && r.data, { days: 2, others: 2 });
    assert.deepEqual(
      (await satirlar(o.db, "MOCHA")).map((x) => [x.branchId, x.date, x.productId]),
      [
        ["marina", "2026-11-20", t.latte],
        ["marina", "2026-12-01", t.latte],
        ["marina", "2026-12-03", t.ihlamur],
        ["tuzla", "2026-11-10", t.latte],
        ["tuzla", "2026-12-01", t.latte],
      ],
    );
    assert.deepEqual((await satirlar(o.db, "mocha")).map((x) => x.productId), [t.latte], "büyük / küçük harf farkı yok");
    assert.equal((await hafiza(o.db, "MOCHA"))?.productId, t.latte);
  });

  test("ay vermeden (Ayarlar › AsilPOS): iki şubenin ürünsüz satırları ürüne ya da HİZMET'e bağlanır", async () => {
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "CAY" }, { posName: "KARAOKE SAATI" }]);
    await gunYaz(o.db, "tuzla", "2026-11-15", [{ posName: "CAY" }, { posName: "KARAOKE SAATI" }]);
    const urun = await o.sales.matchAsilposName({ month: null, posName: "CAY", productId: t.ihlamur, isService: false });
    assert.deepEqual(urun.ok && urun.data, { days: 0, others: 2 });
    const hizmet = await o.sales.matchAsilposName({ month: null, posName: "KARAOKE SAATI", productId: null, isService: true });
    assert.deepEqual(hizmet.ok && hizmet.data, { days: 0, others: 2 });
    assert.deepEqual((await satirlar(o.db, "CAY")).map((x) => [x.branchId, x.productId, x.isService]), [
      ["marina", t.ihlamur, false],
      ["tuzla", t.ihlamur, false],
    ]);
    assert.deepEqual((await satirlar(o.db, "KARAOKE SAATI")).map((x) => [x.branchId, x.productId, x.isService]), [
      ["marina", null, true],
      ["tuzla", null, true],
    ]);
  });

  test("elle eşleştirme (eski kasa satırı): satır ve aynı ayın aynı şubedeki aynı adlı satırı; iki şubenin ürünsüz AsilPOS günleri; öbür ay ve öbür şube değişmez", async () => {
    const [ekim, ekim2] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "WAFFLE" }, { posName: "Waffle" }]);
    const [eylul] = await listeYaz(o.db, "tuzla", "2026-09", [{ posName: "WAFFLE" }]);
    const [marinaEkim] = await listeYaz(o.db, "marina", "2026-10", [{ posName: "WAFFLE" }]);
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "WAFFLE" }]);
    await gunYaz(o.db, "tuzla", "2026-12-02", [{ posName: "waffle" }]);
    const r = await o.sales.setLineMatch(ekim.id, t.ihlamur, false);
    assert.deepEqual(r, { ok: true, data: { others: 1 } });
    assert.deepEqual(
      [await listeSatiri(o.db, ekim.id), await listeSatiri(o.db, ekim2.id), await listeSatiri(o.db, eylul.id), await listeSatiri(o.db, marinaEkim.id)].map((l) => l.productId),
      [t.ihlamur, t.ihlamur, null, null],
    );
    assert.deepEqual((await satirlar(o.db, "WAFFLE")).map((x) => [x.branchId, x.productId]), [["marina", t.ihlamur]]);
    assert.deepEqual((await satirlar(o.db, "waffle")).map((x) => [x.branchId, x.productId]), [["tuzla", t.ihlamur]]);
    assert.equal((await hafiza(o.db, "WAFFLE"))?.productId, t.ihlamur);
    // HİZMET de aynı yoldan: satır ve hafıza
    const [kara] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "KARAOKE" }]);
    assert.equal((await o.sales.setLineMatch(kara.id, null, true)).ok, true);
    assert.deepEqual([(await listeSatiri(o.db, kara.id)).isService, (await hafiza(o.db, "KARAOKE"))?.isService], [true, true]);
  });

  test("önerileri uygula: eski kasa satırı ve AsilPOS ay toplamı (ayın iki şubedeki günleri, öteki aylar)", async () => {
    const [kek] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "KEK" }]);
    const l = await o.sales.applyLineMatches("2026-10", [{ lineId: kek.id, productId: t.ihlamur }]);
    assert.deepEqual(l, { ok: true, data: { applied: 1, skipped: 0 } });
    assert.equal((await listeSatiri(o.db, kek.id)).productId, t.ihlamur);
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "TOST" }]);
    await gunYaz(o.db, "tuzla", "2026-12-02", [{ posName: "TOST" }]);
    await gunYaz(o.db, "marina", "2026-11-03", [{ posName: "TOST" }]);
    const a = await o.sales.applyAsilposMatches("2026-12", [{ posName: "TOST", productId: t.latte }]);
    assert.deepEqual(a, { ok: true, data: { applied: 1, skipped: 0 } });
    assert.deepEqual((await satirlar(o.db, "TOST")).map((x) => [x.branchId, x.date, x.productId]), [
      ["marina", "2026-11-03", t.latte],
      ["marina", "2026-12-01", t.latte],
      ["tuzla", "2026-12-02", t.latte],
    ]);
    assert.equal((await hafiza(o.db, "TOST"))?.productId, t.latte);
  });

  test("eski kasa satırı ekleme ve ad düzeltme: hafızadaki ad satırı bağlar", async () => {
    const yeni = await o.sales.saveLine({ id: null, month: "2026-10", posName: "espresso", qty: 2, revenue: 200, branchId: "tuzla" });
    assert.deepEqual(yeni, { ok: true, data: { linked: true } });
    const [eklenen] = await o.db.select().from(s.salesLines).where(eq(s.salesLines.posName, "espresso"));
    assert.equal(eklenen.productId, t.espresso);
    const [yanlis] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "ESPRSO" }]);
    const duzelt = await o.sales.saveLine({ id: yanlis.id, month: "2026-10", posName: "ESPRESSO", qty: 1, revenue: 100 });
    assert.deepEqual(duzelt, { ok: true, data: { linked: true } });
    assert.equal((await listeSatiri(o.db, yanlis.id)).productId, t.espresso);
  });

  test("Yeni ürün aç: eski kasa satırı ve AsilPOS ay toplamı; aynı adlı ürünsüz satırlar iki şubede bağlanır", async () => {
    const [gofret] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "GOFRET" }]);
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "GOFRET" }]);
    const a = await o.withBranchScope("tuzla", () => o.sales.createProductForSalesLine({ month: "2026-10", posName: "GOFRET", lineId: gofret.id, name: "Gofret", size: "Tek", categoryId: t.cat, price: 60 }));
    assert.equal(a.ok, true, JSON.stringify(a));
    const pid = a.ok ? a.data.productId : 0;
    assert.equal((await listeSatiri(o.db, gofret.id)).productId, pid);
    assert.deepEqual((await satirlar(o.db, "GOFRET")).map((x) => [x.branchId, x.productId]), [["marina", pid]]);
    await gunYaz(o.db, "marina", "2026-12-02", [{ posName: "BROWNIE" }]);
    await gunYaz(o.db, "tuzla", "2026-12-03", [{ posName: "BROWNIE" }]);
    const b = await o.withBranchScope("marina", () => o.sales.createProductForSalesLine({ month: "2026-12", posName: "BROWNIE", lineId: null, name: "Brownie", size: "Tek", categoryId: t.cat, price: 120 }));
    assert.equal(b.ok, true, JSON.stringify(b));
    const bid = b.ok ? b.data.productId : 0;
    assert.deepEqual((await satirlar(o.db, "BROWNIE")).map((x) => [x.branchId, x.productId]), [
      ["marina", bid],
      ["tuzla", bid],
    ]);
  });

  test("eski ürün ve Yeni ürün aç: istekteki ad eski kasa satırının adından farklıysa da (bayat sayfa) çalışır", async () => {
    const [kek, gofret] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "KEK" }, { posName: "GOFRET" }]);
    assert.deepEqual(await o.sales.setLegacyMatch({ month: "2026-10", posName: "ESKI AD", lineId: kek.id }), { ok: true, data: null });
    const eski = await hafiza(o.db, "ESKI AD");
    assert.deepEqual([eski?.productId, eski?.isService, eski?.legacy], [null, false, true]);
    assert.equal(await hafiza(o.db, "KEK"), undefined);
    assert.equal((await listeSatiri(o.db, kek.id)).productId, null, "satıra dokunulmaz");
    const a = await o.withBranchScope("tuzla", () =>
      o.sales.createProductForSalesLine({ month: "2026-10", posName: "BASKA AD", lineId: gofret.id, name: "Gofret", size: "Tek", categoryId: t.cat, price: 60 }),
    );
    assert.equal(a.ok, true, JSON.stringify(a));
    const pid = a.ok ? a.data.productId : 0;
    assert.equal((await listeSatiri(o.db, gofret.id)).productId, pid);
    // Yeni ürün aç satırın kendi adını hatırlar
    assert.equal((await hafiza(o.db, "GOFRET"))?.productId, pid);
    assert.equal(await hafiza(o.db, "BASKA AD"), undefined);
  });

  test("eski ürün işareti işletme geneli: iki şubede de ürünsüz geçen ada Marina'da denince Tuzla'da da geçer, Tuzla'da geri alınınca ikisinde de kalkar", async () => {
    // Ad hafızası şubesizdir (docs/SUBE.md › Ad eşlemesi ve yabancı şube): Tuzla ile Marina ayrılmaz
    const [tuzla] = await listeYaz(o.db, "tuzla", "2026-12", [{ posName: "KEKS" }]);
    await gunYaz(o.db, "marina", "2026-12-05", [{ posName: "KEKS" }]);
    const { loadAsilposCard } = await import("../src/server/asilpos/status");
    const isaret = async () => ({
      tuzla: (await o.withBranchScope("tuzla", () => o.dataset.loadDataset())).salesLines.map((l) => l.legacy ?? false),
      marina: (await o.withBranchScope("marina", () => o.dataset.loadDataset())).salesLines.map((l) => l.legacy ?? false),
      marinaKarti: (await loadAsilposCard(o.db, "marina", new Date(SIMDI))).unmatchedCount,
    });
    assert.deepEqual(await isaret(), { tuzla: [false], marina: [false], marinaKarti: 1 });
    assert.deepEqual(await o.withBranchScope("marina", () => o.sales.setLegacyMatch({ month: "2026-12", posName: "KEKS", lineId: null })), { ok: true, data: null });
    assert.deepEqual(await isaret(), { tuzla: [true], marina: [true], marinaKarti: 0 });
    assert.equal((await o.sales.setLineMatch(tuzla.id, null, false)).ok, true);
    assert.deepEqual(await isaret(), { tuzla: [false], marina: [false], marinaKarti: 1 });
    assert.equal(await hafiza(o.db, "KEKS"), undefined);
  });

  test("Panelde ürün aç (siteden), Tümü'de: kalemle gelen iki şubenin satırları, ad hafızası ve ayın iki şubedeki eski kasa satırları", async () => {
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "HİNDİ SANDVİÇ", siteMenuId: "mnu-0500", slot: "M" }]);
    await gunYaz(o.db, "tuzla", "2026-12-02", [{ posName: "HINDI (ESKI AD)", siteMenuId: "mnu-0500", slot: "M" }]);
    await gunYaz(o.db, "tuzla", "2026-11-04", [{ posName: "HİNDİ SANDVİÇ" }]);
    const [tl] = await listeYaz(o.db, "tuzla", "2026-12", [{ posName: "HİNDİ SANDVİÇ" }]);
    const [ml] = await listeYaz(o.db, "marina", "2026-12", [{ posName: "hindi sandviç" }]);
    const r = await o.withBranchScope(ALL_BRANCHES, () =>
      o.sales.openSiteProductForSalesLine({ month: "2026-12", posName: "HİNDİ SANDVİÇ", slot: "M", siteMenuId: "mnu-0500", name: "Hindi Sandviç", categoryId: t.cat, rows: [{ slot: "M", size: "Tek" }] }),
    );
    assert.equal(r.ok, true, JSON.stringify(r));
    const pid = r.ok ? r.data.productId : 0;
    assert.ok(pid, "ürün açıldı ve satırın boyu bağlandı");
    assert.deepEqual((await satirlar(o.db, "HİNDİ SANDVİÇ")).map((x) => [x.branchId, x.date, x.productId]), [
      ["marina", "2026-12-01", pid],
      ["tuzla", "2026-11-04", pid],
    ]);
    assert.deepEqual((await satirlar(o.db, "HINDI (ESKI AD)")).map((x) => x.productId), [pid], "kalemin kimliğiyle");
    assert.deepEqual([(await listeSatiri(o.db, tl.id)).productId, (await listeSatiri(o.db, ml.id)).productId], [pid, pid]);
    assert.equal((await hafiza(o.db, "HİNDİ SANDVİÇ"))?.productId, pid);
  });

  test("Kasada var, panelde yok: Bağla ve Panele al öbür şubenin ürünsüz satırını da bağlar", async () => {
    await o.yerelKayit.saveYerelUrunler(o.db, "marina", { version: 1, at: "2026-12-09T21:00:00.000Z", total: 2, truncated: 0, twins: 0, items: [yerel("01IHL", "Ihlamur", ["IHLAMUR"]), yerel("01PAP", "Papatya Çayı", ["PAPATYA ÇAYI"])] });
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "IHLAMUR" }]);
    await gunYaz(o.db, "tuzla", "2026-12-02", [{ posName: "IHLAMUR" }, { posName: "PAPATYA ÇAYI" }]);
    const b = await o.kasadaVar.bindLocalProduct({ branchId: "marina", kasaId: "01IHL" });
    assert.equal(b.ok, true, JSON.stringify(b));
    assert.deepEqual(b.ok && [b.data.lines, b.data.digerSube], [2, 1]);
    assert.deepEqual((await satirlar(o.db, "IHLAMUR")).map((x) => [x.branchId, x.productId]), [
      ["marina", t.ihlamur],
      ["tuzla", t.ihlamur],
    ]);
    const p = await o.kasadaVar.takeLocalProduct({ branchId: "marina", kasaId: "01PAP", name: "Papatya Çayı", categoryId: t.cat, rows: [{ posName: "PAPATYA ÇAYI", size: "Tek" }] });
    assert.equal(p.ok, true, JSON.stringify(p));
    assert.deepEqual(p.ok && [p.data.lines, p.data.digerSube], [1, 1]);
    const [papatya] = await o.db.select({ id: s.products.id }).from(s.products).where(eq(s.products.name, "Papatya Çayı"));
    assert.deepEqual((await satirlar(o.db, "PAPATYA ÇAYI")).map((x) => [x.branchId, x.productId]), [["tuzla", papatya.id]]);
  });

  test("okuma anında: AsilPOS ikramı sitenin kalemi ve ad hafızasıyla ürüne bağlanır", async () => {
    await gunYaz(o.db, "marina", "2026-12-04", [], [
      { posName: "ESPRESSO", qty: 2, menuValue: 200, reason: "Doğum günü" },
      { posName: "LATTE IKRAM", siteMenuId: "mnu-0700", slot: "M", qty: 1, menuValue: 185, reason: "Personel" },
      { posName: "BILINMEYEN IKRAM", qty: 1, menuValue: 50, reason: "Müşteri" },
    ]);
    const ik = await o.ikram.loadAsilposIkram(o.db, singleTill("marina", GECIS), {}, "marina");
    assert.deepEqual(
      ik.lines.map((l) => [l.branchId, l.posName, l.productId]),
      [
        ["marina", "ESPRESSO", t.espresso],
        ["marina", "LATTE IKRAM", t.latte],
        ["marina", "BILINMEYEN IKRAM", null],
      ],
    );
  });

  test("okuma anında: stok defterinde ürünsüz gün sonu satırı ad hafızasıyla bağlanır, reçeteyle stok düşer", async () => {
    await gunYaz(o.db, "marina", "2026-12-05", [{ posName: "ESPRESSO", qty: 3 }, { posName: "LATTE ORTA", qty: 1, siteMenuId: "mnu-0700", slot: "M" }, { posName: "BILINMEYEN", qty: 4 }]);
    const ds = await o.withBranchScope("marina", () => o.dataset.loadDataset());
    const sube = { id: "marina", kind: "fiziksel" as const, active: true, features: [] as string[], currency: null };
    const out = await o.stokDefteri.loadLedgerOutflows({ branch: sube, branchId: "marina", startsOn: "2026-12-05", to: "2026-12-05", switchDay: null, model: { ds } });
    const sut = out.moves.get(t.sut) ?? [];
    const satis = sut.filter((m) => m.kind === "satis").reduce((a, m) => a + m.qty, 0);
    assert.equal(satis, -(3 * 30 + 200), `sütün satış çıkışı: ${JSON.stringify(sut)}`);
    assert.deepEqual(out.pending.map((p) => p.name), ["BILINMEYEN"]);
  });
});
