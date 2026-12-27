// Aynı gün fatura kalemi uyarısının tek kaynağı (docs/STOK-DEFTERI.md §10b), gerçek Postgres'te ve gerçek ekranla: panelin mal
// girişi formu (yönetici ve şubesine kilitli personel), asistanın mal girişi kartı ve kasanın malzeme listesi ucu aynı kurulumda
// her malzeme ve gün için aynı yanıtı verir. Kasa yalnız bugüne ve düne yazar, personelin formu yalnız bugüne; karşılaştırma bu
// günlerledir. Üç durum: sürekli stok dönemi yokken (eski tarihli, bugün kabul edilen fatura dahil), dönem açıkken ve dönem
// faturanın tarihinden sonra açılmışken.
//
// STOK_DEFTERI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (panelin süpürme kurulumu) açar,
// sonunda siler.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/fatura-uyarisi-tek-kaynak-db.test.ts
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { signedHeaders } from "../src/lib/karaoke/signature";
import { addDays } from "../src/lib/reminders";
import { invoiceLineKey, SAME_DAY_INVOICE_WARNING } from "../src/lib/stok-defteri/mal-girisi";
import * as s from "../src/server/db/schema";
import { supurmeKur, type Kisi, type Supurme } from "./helpers/panel-supurmesi";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
/** İki kafe: şubesine kilitli kişi (Tuzla'nın müdürü, Marina'nın personeli) formu yönetici olmadan açar */
const KAFELER = [["tuzla", "mudur"], ["marina", "personel"]] as const satisfies readonly (readonly [string, Kisi])[];

describe("aynı gün fatura kalemi: form, kart ve kasa ucu aynı kaynaktan", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let panel: Supurme;
  let ep: typeof import("../src/server/asilpos/stok-girisi");
  let plan: typeof import("../src/server/assistant-ops/plan");
  const m: Record<string, number> = {};
  let satirNo = 0;
  // Stok dönemi ayın birinde başlar: dünün ayı (kasanın iki günü hep içinde) ve ondan önceki ay. Eski fatura ikisinin arasında
  let buAy = "";
  let oncekiAy = "";
  const ayBasi = (gun: string) => `${gun.slice(0, 7)}-01`;
  const oncekiAyi = (gun: string) => addDays(ayBasi(gun), -1).slice(0, 7);

  before(async () => {
    panel = await supurmeKur(SERVER_URL!, `lm_fatura_tek_kaynak_${process.pid}`);
    ep = await import("../src/server/asilpos/stok-girisi");
    plan = await import("../src/server/assistant-ops/plan");
    const { STOCK_LEDGER_GROUP } = await import("../src/lib/branch-settings/groups");
    const { db, bugun, dun } = panel;
    buAy = ayBasi(dun);
    oncekiAy = `${oncekiAyi(buAy)}-01`;
    const eski = addDays(buAy, -3);
    for (const ad of ["Kahve örneği", "Süt örneği", "Şeker örneği", "Kakao örneği", "Çay örneği"]) {
      m[ad] = (await db.insert(s.ingredients).values({ name: ad, category: "Örnek", unit: "gr", packagePrice: 100, packageSize: 1000, priceSource: "manual", countUnit: "KG" }).returning({ id: s.ingredients.id }))[0].id;
      await db.insert(s.parasutProductLinks).values({ productKey: `p:${ad}`, productName: ad, ingredientId: m[ad], factor: 1000 });
    }
    for (const [sube] of KAFELER) {
      // Faturayla stok girişi kapalı: fatura kabul gününde girer. Kabul günü yoksa bekler
      await db.insert(s.branchSettings).values({ branchId: sube, grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [{ from: oncekiAy, on: false }] }, updatedBy: "test" });
      const fatura = async (ad: string, date: string, acceptedOn: string | null) => {
        const [inv] = await db
          .insert(s.invoices)
          .values({ date, supplier: "Örnek toptancı", category: "Hammadde & İçecek", amount: 500, payable: 600, source: "parasut", origin: "parasut", branchId: sube })
          .returning({ id: s.invoices.id });
        await db.insert(s.parasutBillLines).values({ invoiceId: inv.id, externalId: `tk-${++satirNo}`, productKey: `p:${ad}`, productName: ad, unit: "KG", quantity: 1, unitPrice: 500, netTotal: 500 });
        if (acceptedOn) await db.insert(s.stockInvoiceAccepts).values({ invoiceId: inv.id, branchId: sube, acceptedOn, acceptedBy: "test" });
      };
      await fatura("Kahve örneği", bugun, bugun);
      await fatura("Süt örneği", dun, dun);
      await fatura("Şeker örneği", eski, bugun);
      await fatura("Kakao örneği", eski, dun);
      await fatura("Çay örneği", bugun, null);
    }
  });

  after(async () => {
    await panel?.kapat();
  });

  /** Formun satır uyarısı için tarayıcıya giden anahtarları (sayfanın kendisi, kişinin oturumuyla) */
  const formAnahtarlari = async (kisi: Kisi, sube: string): Promise<string[]> => {
    const r = await panel.ciz(kisi, "/panel/sayim/mal-girisi", { cerez: sube });
    assert.ok("agac" in r, `${kisi} formu açar`);
    const liste = /"invoiceLines":(\[[^\]]*\])/.exec(r.agac);
    assert.ok(liste, "formun invoiceLines verisi sayfada");
    return JSON.parse(liste[1]) as string[];
  };
  const kartUyarisi = (sube: string, ad: string, tarih: string) =>
    panel.kisiyle("genel", { cerez: sube }, async () => {
      const kart = await plan.planOp({ id: panel.ids.genel, role: "admin" }, "mal_girisi_ekle", { sube: sube === "tuzla" ? "Tuzla" : "Marina", hammadde: ad, miktar: 1, birim: "KG", tarih }, { scope: sube });
      return kart.warnings.includes(SAME_DAY_INVOICE_WARNING);
    });
  const kasaGunleri = async (sube: string) => {
    const url = new URL(`https://ladmin.ornek.invalid/api/panel/pos/stok/malzemeler?sube=${sube}&v=2`);
    const h = signedHeaders(SECRET, "GET", url, "", Date.now());
    const r = await ep.servePosStockIngredients(panel.db, { branchId: sube, secret: SECRET, url, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"] });
    assert.equal(r.status, 200);
    return r.body.faturaKalemleri as { gun: string; malzemeler: number[] }[];
  };

  /** Dört kaynağı da her malzeme ve gün için sorar; dönen: uyaranlar ("gün|ad") */
  const karsilastir = async (sube: string, kilitli: Kisi): Promise<string[]> => {
    const { bugun, dun } = panel;
    const yonetici = new Set(await formAnahtarlari("genel", sube));
    const personel = await formAnahtarlari(kilitli, sube);
    const kasa = await kasaGunleri(sube);
    assert.deepEqual(kasa.map((g) => g.gun), [bugun, dun]);
    assert.ok(personel.every((k) => k.startsWith(`${bugun}|`)), `personelin formuna yalnız bugün gider: ${personel.join(", ")}`);
    const uyaran: string[] = [];
    for (const [ad, id] of Object.entries(m))
      for (const gun of [bugun, dun]) {
        const cevap = {
          yonetici: yonetici.has(invoiceLineKey(gun, id)),
          kart: await kartUyarisi(sube, ad, gun),
          kasa: kasa.find((g) => g.gun === gun)!.malzemeler.includes(id),
          ...(gun === bugun ? { personel: personel.includes(invoiceLineKey(gun, id)) } : {}),
        };
        assert.equal(new Set(Object.values(cevap)).size, 1, `${sube} ${ad} ${gun === bugun ? "bugün" : "dün"}: ${JSON.stringify(cevap)}`);
        if (cevap.kasa) uyaran.push(`${gun === bugun ? "bugün" : "dün"}: ${ad}`);
      }
    return uyaran.sort();
  };

  test("dönem yokken: eski tarihli, bugün kabul edilen fatura dördünde de bugün uyarır (personelin formu dahil)", async () => {
    for (const [sube, kilitli] of KAFELER) assert.deepEqual(await karsilastir(sube, kilitli), ["bugün: Kahve örneği", "bugün: Şeker örneği", "dün: Kakao örneği", "dün: Süt örneği"], sube);
  });

  test("dönem açıkken: eski faturanın tarihini kapsayan dönemde aynı; ondan sonra açılan dönemde eski fatura dördünde de yok", async () => {
    // Açılmış dönemin başı değiştirilemez (veritabanı kuralı): iki durum iki şubede
    const donemAc = (sube: string, startsOn: string) =>
      panel.db.insert(s.stockLedgerPeriods).values({ branchId: sube, openingCountMonth: oncekiAyi(startsOn), startsOn, status: "acik", createdBy: "test" });
    await donemAc("tuzla", oncekiAy);
    await donemAc("marina", buAy);
    assert.deepEqual(await karsilastir("tuzla", "mudur"), ["bugün: Kahve örneği", "bugün: Şeker örneği", "dün: Kakao örneği", "dün: Süt örneği"]);
    assert.deepEqual(await karsilastir("marina", "personel"), ["bugün: Kahve örneği", "dün: Süt örneği"]);
  });
});
