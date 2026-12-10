// Ad eşlemesinin şube ayrımı (P7) yabancı şube YOKKEN (bugünkü canlı durum) şube kütüğünü kaç kez okur. Kural
// (src/server/asilpos/ad-esleme.ts yabanciSubeler, src/server/data/asilpos-ikram.ts loadAsilposIkram; docs/SUBE.md › Ad
// eşlemesi ve yabancı şube): yazan eylem kütüğü işlem başına bir kez okur (toplu "Önerileri uygula" satır başına değil);
// AsilPOS ikramının okuması çağıranın verdiği kütükle kütüğe gitmez (veri kümesi, yani Genel bakış ve öteki ekranların modeli,
// verir), verilmezse en çok bir kez. Sonuçlar tests/ad-esleme-db.test.ts'te (bugünkü davranış), Kenya'lı durum
// tests/ad-esleme-yabanci-db.test.ts'te.
//
// AD_ESLEME_SORGU_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: AD_ESLEME_SORGU_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/ad-esleme-sorgu-db.test.ts

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { ALL_BRANCHES } from "../src/lib/branches";
import { singleTill } from "../src/lib/pos/tills";

import { GECIS, gunYaz, kurAdEsleme, kutukOkumasi, listeYaz, sorgulariYakala, type AdEslemeOrtami, type Temel } from "./helpers/ad-esleme-db";

const URL_ = process.env.AD_ESLEME_SORGU_TEST_DATABASE_URL;

describe("ad eşlemesi: yabancı şube yokken şube kütüğü okuması", { skip: !URL_ && "AD_ESLEME_SORGU_TEST_DATABASE_URL yok" }, () => {
  let o: AdEslemeOrtami;
  let t: Temel;

  before(async () => {
    o = await kurAdEsleme(URL_!, `lm_ad_esleme_sorgu_${process.pid}`, { kenya: false });
  });
  after(async () => {
    await o?.kapat();
  });
  beforeEach(async () => {
    t = await o.sifirla();
  });

  test("yakalayıcı işlemin içindeki sorguları da görür", async () => {
    const { sorgular } = await sorgulariYakala(o.db, () => o.db.transaction((tx) => tx.execute("select 1 as bir")));
    assert.ok(sorgular.some((q) => q.includes("select 1 as bir")), JSON.stringify(sorgular));
  });

  test("Önerileri uygula (eski kasa, 40 satır): kütük işlemde bir kez okunur, satır başına değil", async () => {
    const satirlar = await listeYaz(
      o.db,
      "tuzla",
      "2026-10",
      Array.from({ length: 40 }, (_, i) => ({ posName: `KEK ${i + 1}` })),
    );
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "KEK 1" }]);
    const { out, sorgular } = await sorgulariYakala(o.db, () => o.sales.applyLineMatches("2026-10", satirlar.map((l) => ({ lineId: l.id, productId: t.ihlamur }))));
    assert.deepEqual(out, { ok: true, data: { applied: 40, skipped: 0 } });
    assert.equal(kutukOkumasi(sorgular), 1, "kütük satır başına okundu");
  });

  test("tek eşleştirmeler: elle eşleştirme, adı hatırla, eski ürün ve Yeni ürün aç kütüğü bir kez okur", async () => {
    const [kek, waffle] = await listeYaz(o.db, "tuzla", "2026-10", [{ posName: "KEK" }, { posName: "WAFFLE" }]);
    await gunYaz(o.db, "marina", "2026-12-01", [{ posName: "MOCHA" }, { posName: "BROWNIE" }]);
    for (const [ad, fn] of [
      ["elle eşleştirme", () => o.sales.setLineMatch(kek.id, t.ihlamur, false)],
      ["eski ürün", () => o.sales.setLegacyMatch({ month: "2026-10", posName: "WAFFLE", lineId: waffle.id })],
      [
        "adı hatırla (ay toplamı)",
        () => o.withBranchScope("marina", () => o.sales.matchAsilposName({ month: "2026-12", posName: "MOCHA", productId: t.latte, isService: false, current: { productId: null, isService: false } })),
      ],
      [
        "Yeni ürün aç (AsilPOS)",
        () => o.withBranchScope("marina", () => o.sales.createProductForSalesLine({ month: "2026-12", posName: "BROWNIE", lineId: null, name: "Brownie", size: "Tek", categoryId: t.cat, price: 120 })),
      ],
    ] as const) {
      const { out, sorgular } = await sorgulariYakala(o.db, fn as () => Promise<{ ok: boolean }>);
      assert.equal(out.ok, true, `${ad}: ${JSON.stringify(out)}`);
      assert.equal(kutukOkumasi(sorgular), 1, `${ad}: kütük ${kutukOkumasi(sorgular)} kez okundu`);
    }
  });

  test("AsilPOS ikramı: verilen kütükle kütük okunmaz (veri kümesi verir); verilmezse en çok bir kez, Tümü'nün para koşuluyla aynı okuma", async () => {
    await gunYaz(o.db, "marina", "2026-12-04", [{ posName: "ESPRESSO" }], [{ posName: "ESPRESSO", qty: 1, menuValue: 100, reason: "Personel" }]);
    const { listBranches } = await import("../src/server/branches");
    const kutuk = await listBranches(o.db);
    const kasalar = singleTill("marina", GECIS);
    for (const [ad, fn, beklenen] of [
      ["Tümü, kütük verildi", () => o.withBranchScope(ALL_BRANCHES, () => o.ikram.loadAsilposIkram(o.db, kasalar, {}, undefined, kutuk)), 0],
      ["Marina seçili, kütük verildi", () => o.withBranchScope("marina", () => o.ikram.loadAsilposIkram(o.db, kasalar, {}, undefined, kutuk)), 0],
      ["tek kasa, kütük verildi", () => o.ikram.loadAsilposIkram(o.db, kasalar, {}, "marina", kutuk), 0],
      ["Tümü, kütük verilmedi", () => o.withBranchScope(ALL_BRANCHES, () => o.ikram.loadAsilposIkram(o.db, kasalar)), 1],
    ] as const) {
      const { out, sorgular } = await sorgulariYakala(o.db, fn);
      assert.deepEqual(out.lines.map((l) => [l.posName, l.productId]), [["ESPRESSO", t.espresso]], ad);
      assert.equal(kutukOkumasi(sorgular), beklenen, `${ad}: kütük ${kutukOkumasi(sorgular)} kez okundu`);
    }
    // Veri kümesi kendi kütüğünü verir (Genel bakış, Ürünler, Satışlar…: Marina ve Tümü'de ikram okuması kütüğe gitmez)
    const { readFileSync } = await import("node:fs");
    assert.match(readFileSync("src/server/data/dataset.ts", "utf8"), /loadAsilposIkram\(db, viewSwitchDays, \{\}, undefined, branches\)/);
  });
});
