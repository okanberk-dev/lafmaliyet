// Perakende kataloğundan (KP-20; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §4) ÖNCE kafenin bugünkü çıktısı, gerçek
// Postgres'te. Kabul ölçütü "kafe ekranlarında tek perakende kalemi görünmez": Tuzla'nın ve Marina'nın ürün listesi, kasaya
// giden menü ucu (/api/panel/pos/menu) ve bağlantı yanıtı (/api/panel/pos/baglanti) ile şube profili düzenlemesinin kilit
// yanıtları tests/fixtures/perakende-katalog/ altındaki dosyalarla BAYT BAYT aynı kalır. Dosyalar katalog yokken (taban dalda)
// üretildi; sonraki PR'lar onları DEĞİŞTİRMEDEN geçer. Profil kilidinde siteye bağlı olmayan Türkiye şubesi (Kapalı Şube) de
// var: Tuzla ve Marina öbür kilitlerde durur, o ise katalog kilidine dek gider (KP-20 incelemesi; dosya taban dalda yenilendi).
//
// Kurulum para altın testlerinin veritabanıdır (tests/helpers/para-altin-db.ts, "verisiz": Tuzla, Marina, pasif Kapalı Şube ve
// verisiz Kenya perakende şubesi Nairobi; saat 25 Kasım 2026 09:30'da donuk). Üstüne: üç şubenin kasa anahtarı, Marina'nın menü
// kipi "panel" ve Tuzla'nınki "karma" (kalemler menü ucunda gitsin), asıl yönetici Ali.
//
// Sonra (KP-20 ile) Nairobi'nin kataloğu veri katmanıyla doldurulur (üç ürün, biri arşivde) ve aynı okumalar yeniden yapılır:
// çıktı yine aynı dosyalarla bayt bayt aynıdır, Nairobi'nin profili ise kataloğu yüzünden kilitlenir. Mağazanın KDV'si
// (sahibin kararı, 14 Aralık 2026) seçildikten sonra da aynı: mağazanın seçimi kafenin menüsüne, bağlantısına, ETag'ine ve
// profiline dokunmaz.
//
// PERAKENDE_SABIT_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). İlk üretim ya da
// bilinçli yenileme: PERAKENDE_SABIT_YAZ=1.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/perakende-katalog-sabit-db.test.ts

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";

import { ASILPOS_GROUP, BRANCH_IDENTITY_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import * as s from "../src/server/db/schema";

import { ilkFark, kararli } from "./helpers/para-altin";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.PERAKENDE_SABIT_TEST_DATABASE_URL;
const DB_NAME = `lm_perakende_sabit_${process.pid}`;
const YAZ = process.env.PERAKENDE_SABIT_YAZ === "1";
const DIZIN = join(process.cwd(), "tests/fixtures/perakende-katalog");
// Uydurma anahtarlar; gerçek değil
const ANAHTAR: Record<string, string> = {
  tuzla: "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh",
  marina: "marina-kasasi-uydurma-anahtar-0123456789-abcdef",
  [KENYA.id]: "nairobi-kasasi-uydurma-anahtar-0123456789-abcde",
};
const BASE = "https://ladmin.laffogato.net";
/** Kafe şubeleri: çıktısı sabit olanlar */
const KAFE = ["tuzla", "marina"] as const;

/** Çıktıyı beklenen dosyayla bayt bayt karşılaştırır (yazma kipinde dosyayı yazar) */
function sabit(ad: string, deger: unknown): void {
  const metin = kararli(deger);
  const p = join(DIZIN, `${ad}.json`);
  if (YAZ) {
    mkdirSync(DIZIN, { recursive: true });
    writeFileSync(p, metin);
    return;
  }
  assert.ok(existsSync(p), `${ad}: beklenen dosya yok (${p}); ilk üretim için PERAKENDE_SABIT_YAZ=1`);
  const beklenen = readFileSync(p, "utf8");
  if (metin !== beklenen) assert.fail(`${ad}: çıktı değişti. ${ilkFark(beklenen, metin)}`);
}

describe("perakende kataloğu: kafenin bugünkü çıktısı sabit", { skip: !SERVER_URL && "PERAKENDE_SABIT_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  let baglantiRoute: typeof import("../src/app/api/panel/pos/baglanti/route");
  /** Yanıttan sonraya bırakılan işler (`after`): her istekten sonra koşulur */
  const afters: (() => unknown)[] = [];
  let ilk: Record<string, unknown>;
  /** Nairobi'nin kataloğu doluyken aynı okumalar */
  let dolu: Record<string, unknown>;
  /** Nairobi varsayılan KDV'sini (C) seçtikten sonra aynı okumalar */
  let kdvli: Record<string, unknown>;

  /** İmzalı GET; yanıttan sonra `after` işleri koşulur */
  const iste = async (route: { GET: (r: NextRequest) => Promise<Response> }, yol: string, sube: string) => {
    const u = new URL(`${BASE}${yol}`);
    u.searchParams.set("sube", sube);
    const sakli = { info: console.info, warn: console.warn };
    console.info = () => {};
    console.warn = () => {};
    let res: Response;
    try {
      res = await route.GET(new Request(u.href, { headers: signedHeaders(ANAHTAR[sube], "GET", u, "", Date.now()) }) as unknown as NextRequest);
    } finally {
      Object.assign(console, sakli);
    }
    const metin = await res.text();
    for (const fn of afters.splice(0)) await fn();
    return { durum: res.status, etag: res.headers.get("etag"), onbellek: res.headers.get("cache-control"), metin };
  };

  /** Ürünler & kârlılık sayfasının okumaları (src/app/panel/urunler/page.tsx): seçili kapsamda yönetici olarak */
  const urunListesi = async () => {
    const { withBranchScope } = await import("../src/server/branch-scope");
    const { loadModel } = await import("../src/server/data/dataset");
    const { loadProductMemberships } = await import("../src/server/menu/sale-items");
    const { loadPanelBranchProductPrices } = await import("../src/server/data/branch-prices");
    const out: Record<string, unknown> = {};
    for (const k of [...KAFE, ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, k);
      out[k] = await withBranchScope(k, async () => {
        const model = await loadModel();
        const uyelik = await loadProductMemberships();
        const subeFiyati = k === ALL_BRANCHES ? null : await loadPanelBranchProductPrices(k);
        return {
          urunler: model.products.map((pc) => ({
            id: pc.product.id,
            ad: pc.product.name,
            boy: pc.product.size,
            kategori: pc.category?.name ?? null,
            aktif: pc.product.active,
            fiyat: pc.price,
            maliyet: pc.cost,
            birimKar: pc.unitProfit,
            durum: pc.status,
          })),
          kategoriler: model.ds.categories,
          // Sorgu sırası verilmeyen okumalar kimliğe göre (üretimde sıra anlam taşımaz: ürün kimliğiyle aranır)
          uyelik: [...uyelik].sort((a, b) => a[0] - b[0]).map(([id, m]) => [id, { ...m, branches: [...m.branches].sort((x, y) => x.branchId.localeCompare(y.branchId)) }]),
          subeFiyati: subeFiyati && [...subeFiyati].sort((a, b) => a[0] - b[0]),
        };
      });
    }
    return out;
  };

  /** Kasaya giden menü ve bağlantı yanıtı (Tuzla ve Marina'nın kasası soruyor) */
  const kasaYanitlari = async () => {
    const menu: Record<string, unknown> = {};
    const baglanti: Record<string, unknown> = {};
    const { posMenuLimiter } = await import("../src/server/asilpos/menu");
    for (const k of KAFE) {
      posMenuLimiter.reset();
      menu[k] = await iste(menuRoute, "/api/panel/pos/menu", k);
      baglanti[k] = await iste(baglantiRoute, "/api/panel/pos/baglanti", k);
    }
    return { menu, baglanti };
  };

  /** Şube profili düzenlemesinin yanıtları (Yönetim konsolu, asıl yönetici): Tuzla ve Marina'nın kilidi */
  const profilKilidi = async () => {
    const dal = await import("../src/server/auth/dal");
    const { updateBranch } = await import("../src/server/actions/branches");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const [ali] = await o.db.select().from(s.users).where(eq(s.users.id, o.users.admin));
    await dal.startYonetimSession(ali);
    const out: Record<string, unknown> = {};
    for (const k of KAFE) {
      out[`${k}: iş türü perakende`] = await updateBranch({ id: k, isTuru: "perakende", sektor: "ev_yasam" });
      out[`${k}: ülke Kenya`] = await updateBranch({ id: k, ulke: "KE" });
      out[`${k}: iş türü kafe (aynı)`] = await updateBranch({ id: k, isTuru: "kafe" });
    }
    // Siteye bağlı olmayan, kasası kullanımda olmayan Türkiye şubesi (Kapalı Şube): öbür kilitlere takılmadan profil
    // kurallarının sonuna dek gider. Perakendeye geçer ve kafeye döner; kataloğu yoktur, başka şubenin kataloğu onu kilitlemez
    out["kapali: iş türü perakende"] = await updateBranch({ id: "kapali", isTuru: "perakende", sektor: "ev_yasam" });
    out["kapali: iş türü kafe"] = await updateBranch({ id: "kapali", isTuru: "kafe" });
    const satirlar = await o.db.select().from(s.branches).orderBy(s.branches.id);
    out.subeler = satirlar
      .filter((b) => [...KAFE, "kapali"].includes(b.id))
      .map((b) => [b.id, b.country, b.currency, b.businessType, b.sector, b.locale, b.ownership, b.features, b.active, b.posSource]);
    return out;
  };

  const hepsi = async () => ({ urunler: await urunListesi(), ...(await kasaYanitlari()), kilit: await profilKilidi() });

  before(async () => {
    // Asıl yönetici tohumun yöneticisi (Ali): profil düzenlemesi yalnız onun konsol oturumuyla
    process.env.LADMIN_ANA_ADMIN = "ali@ornek.com";
    o = await kur(SERVER_URL!, DB_NAME, "verisiz");
    const require = createRequire(import.meta.url);
    const p = require.resolve("next/server");
    const nextServer = require("next/server") as typeof import("next/server");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { ...nextServer, connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) } } as unknown as NodeJS.Module;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, key] of Object.entries(ANAHTAR)) await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: key }, "test"));
    // Kapalı Şube'nin kimliği (varsayılan profilden çıkan şube önce işletme adını ve fiş başlığını ister)
    await o.db.transaction((tx) => putBranchSetting(tx, BRANCH_IDENTITY_GROUP, "kapali", { isletme: "Kapalı Şube Ltd", fisUst: "KAPALI ŞUBE" }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    // Tohumun ürünlerinin satış kalemi (ürün yazımının eşitlemesi; menü ucu kalemleri buradan okur)
    const { syncSaleItems } = await import("../src/server/menu/sale-items");
    const urunIdleri = (await o.db.select({ id: s.products.id }).from(s.products)).map((r) => r.id);
    await o.db.transaction((tx) => syncSaleItems(tx, urunIdleri, { by: "test" }));
    // Kalemler iki şubenin menüsünde (Marina'da ilk on kalem dışarıda: şube ayrımı da çıktıya girsin); damgalar sabit
    const kalemler = (await o.db.select({ id: s.saleItems.id }).from(s.saleItems).orderBy(s.saleItems.id)).map((r) => r.id);
    const an = new Date("2026-11-20T06:00:00Z");
    await o.db.insert(s.saleItemBranches).values([
      ...kalemler.map((id) => ({ saleItemId: id, branchId: "tuzla", addedBy: "test", addedAt: an, updatedAt: an })),
      ...kalemler.slice(10).map((id) => ({ saleItemId: id, branchId: "marina", addedBy: "test", addedAt: an, updatedAt: an })),
    ]);
    const { writeMenuKaynagi } = await import("../src/server/asilpos/menu");
    await o.db.transaction((tx) => writeMenuKaynagi(tx, "marina", "panel", "test"));
    await o.db.transaction((tx) => writeMenuKaynagi(tx, "tuzla", "karma", "test"));
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    baglantiRoute = await import("../src/app/api/panel/pos/baglanti/route");
    ilk = await hepsi();
    // Nairobi'nin perakende kataloğu (KP-20): veri katmanıyla, asıl yönetici Ali
    const katalog = await import("../src/server/perakende/katalog");
    const [ali] = await o.db.select().from(s.users).where(eq(s.users.id, o.users.admin));
    const kisi = { id: ali.id, name: ali.name, role: ali.role, branchId: ali.branchId };
    await katalog.urunOlustur(kisi, KENYA.id, { ad: "Duvet Cover Set", barkod: "8680000000013", sku: "MC-DCS-BEJ", grupKodu: "MC-DCS", nitelikler: [{ name: "Colour", value: "Beige" }], kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00, listeFiyati: 2_840_00, vergiKodu: "B", alisMaliyeti: 820_00 });
    await katalog.urunOlustur(kisi, KENYA.id, { ad: "Duvet Cover Set", barkod: "8680000000020", sku: "MC-DCS-GRI", grupKodu: "MC-DCS", nitelikler: [{ name: "Colour", value: "Grey" }], kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    const havlu = await katalog.urunOlustur(kisi, KENYA.id, { ad: "Bath Towel", sku: "MC-BT-01", fiyat: 890_00, satisBirimi: "adet" });
    await katalog.urunArsivle(kisi, KENYA.id, havlu.urun.id, true);
    dolu = await hepsi();
    // Mağazanın KDV'si: Nairobi varsayılanını C seçer (yalnız onun menü işareti oynar)
    await katalog.magazaKdvYaz(kisi, KENYA.id, "C");
    kdvli = await hepsi();
  });

  after(async () => {
    await o?.kapat();
  });

  test("kurulum: Nairobi perakende ve Kenya'da; kafe şubelerinin menüsünde kalem var", async () => {
    const [n] = await o.db.select().from(s.branches).where(eq(s.branches.id, KENYA.id));
    assert.deepEqual([n.businessType, n.country, n.currency], ["perakende", "KE", "KES"]);
    const menu = ilk.menu as Record<string, { durum: number; metin: string }>;
    for (const k of KAFE) {
      assert.equal(menu[k].durum, 200, k);
      assert.ok((JSON.parse(menu[k].metin) as { items: unknown[] }).items.length > 0, `${k}: menü ucunda kalem yok`);
    }
  });

  test("Tuzla ve Marina'nın ürün listesi (Ürünler & kârlılık, Tümü dahil) bugünkü gibi", () => sabit("urun-listesi", ilk.urunler));
  test("Tuzla ve Marina'nın kasasına giden menü ucu yanıtı bugünkü gibi", () => sabit("menu-ucu", ilk.menu));
  test("Tuzla ve Marina'nın bağlantı yanıtı bugünkü gibi", () => sabit("baglanti", ilk.baglanti));
  test("Tuzla ve Marina'nın şube profili düzenlemesi bugünkü gibi (kilit metinleri)", () => sabit("profil-kilidi", ilk.kilit));

  test("Nairobi'nin kataloğu doluyken Tuzla ve Marina'nın ürün listesi, menü ucu, bağlantı yanıtı ve profil kilidi aynı", async () => {
    assert.equal((await o.db.select().from(s.perakendeUrunler)).length, 3);
    sabit("urun-listesi", dolu.urunler);
    sabit("menu-ucu", dolu.menu);
    sabit("baglanti", dolu.baglanti);
    sabit("profil-kilidi", dolu.kilit);
  });

  test("Nairobi varsayılan KDV'sini seçtikten sonra Tuzla ve Marina'nın ürün listesi, menü ucu (ETag dahil), bağlantı yanıtı ve profil kilidi aynı", () => {
    sabit("urun-listesi", kdvli.urunler);
    sabit("menu-ucu", kdvli.menu);
    sabit("baglanti", kdvli.baglanti);
    sabit("profil-kilidi", kdvli.kilit);
  });

  test("Nairobi'nin kataloğu doluyken profili kilitli: iş türü, ülke ve para birimi değişmez", async () => {
    const { updateBranch } = await import("../src/server/actions/branches");
    const kilit = { ok: false, error: "Şubenin perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez" };
    assert.deepEqual(await updateBranch({ id: KENYA.id, isTuru: "kafe" }), kilit);
    assert.deepEqual(await updateBranch({ id: KENYA.id, ulke: "TR" }), kilit);
    const [n] = await o.db.select().from(s.branches).where(eq(s.branches.id, KENYA.id));
    assert.deepEqual([n.businessType, n.country, n.currency], ["perakende", "KE", "KES"]);
  });
});
