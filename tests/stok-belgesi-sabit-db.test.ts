// Mağaza stok belgesinden (KP-46a; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §4) ÖNCE kafenin bugünkü çıktısı, gerçek
// Postgres'te. Kabul ölçütü: Tuzla, Marina ve "Tümü"nün her çıktısı aynı kalır. KP-20'nin altın testinin
// (tests/perakende-katalog-sabit-db.test.ts) kapsamadıkları burada: panelin menü ağacı (kenar çubuğu, palet, alt menü ve
// sekmeler; yönetici, müdür ve personel; Tuzla, Marina ve "Tümü") ve kafe stok sayımı ekranının verisi (sayım sayfası,
// önceki ay ve şube şube sayım ilerlemesi). KP-20'nin dört dosyası (ürün listesi, menü ucu, bağlantı yanıtı, profil kilidi)
// aynı kurulumla burada da okunur ve AYNI dosyalarla (tests/fixtures/perakende-katalog/) karşılaştırılır.
//
// Kurulum KP-20'nin altın testinin kurulumudur (para altın veritabanı "verisiz": Tuzla, Marina, pasif Kapalı Şube ve verisiz
// Kenya perakende şubesi Nairobi; saat 25 Kasım 2026 09:30'da donuk; üç şubenin kasa anahtarı, Marina'nın menü kipi "panel",
// Tuzla'nınki "karma"). Üstüne: Nairobi'nin stok özelliği açık (mağaza stoğu bu şubede çalışır).
//
// Dosyalar stok belgesi yokken (taban dalda) üretildi; sonraki PR'lar onları DEĞİŞTİRMEDEN geçer. İkinci aşama: Nairobi'ye
// katalog, sayım (okutma, bilinmeyen barkod, geç okutma, kasanın sonucu, onay), mal kabul ve stok çıkışı yazıldıktan sonra
// aynı okumalar AYNI dosyalarla karşılaştırılır.
//
// STOK_BELGESI_SABIT_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). İlk üretim ya da
// bilinçli yenileme: STOK_BELGESI_SABIT_YAZ=1 (yalnız bu testin dosyaları; KP-20'ninkiler burada yazılmaz).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-belgesi-sabit-db.test.ts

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
import { bakilmisOnay } from "./helpers/bakilmis-onay";

import { ilkFark, kararli } from "./helpers/para-altin";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.STOK_BELGESI_SABIT_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_belgesi_sabit_${process.pid}`;
const YAZ = process.env.STOK_BELGESI_SABIT_YAZ === "1";
const DIZIN = join(process.cwd(), "tests/fixtures/stok-belgesi");
/** KP-20'nin dosyaları: yalnız okunur */
const KATALOG_DIZINI = join(process.cwd(), "tests/fixtures/perakende-katalog");
// Uydurma anahtarlar; gerçek değil (KP-20'nin altın testiyle aynı)
const ANAHTAR: Record<string, string> = {
  tuzla: "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh",
  marina: "marina-kasasi-uydurma-anahtar-0123456789-abcdef",
  [KENYA.id]: "nairobi-kasasi-uydurma-anahtar-0123456789-abcde",
};
const BASE = "https://ladmin.laffogato.net";
/** Kafe şubeleri: çıktısı sabit olanlar */
const KAFE = ["tuzla", "marina"] as const;
const ROLLER = ["admin", "manager", "staff"] as const;

/** Çıktıyı beklenen dosyayla bayt bayt karşılaştırır (yazma kipinde yalnız bu testin dosyasını yazar) */
function sabit(ad: string, deger: unknown, dizin = DIZIN): void {
  const metin = kararli(deger);
  const p = join(dizin, `${ad}.json`);
  if (YAZ && dizin === DIZIN) {
    mkdirSync(DIZIN, { recursive: true });
    writeFileSync(p, metin);
    return;
  }
  assert.ok(existsSync(p), `${ad}: beklenen dosya yok (${p}); ilk üretim için STOK_BELGESI_SABIT_YAZ=1`);
  const beklenen = readFileSync(p, "utf8");
  if (metin !== beklenen) assert.fail(`${ad}: çıktı değişti. ${ilkFark(beklenen, metin)}`);
}

describe("stok belgesi: kafenin bugünkü çıktısı sabit", { skip: !SERVER_URL && "STOK_BELGESI_SABIT_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  let baglantiRoute: typeof import("../src/app/api/panel/pos/baglanti/route");
  /** Yanıttan sonraya bırakılan işler (`after`): her istekten sonra koşulur */
  const afters: (() => unknown)[] = [];
  let ilk: Record<string, unknown>;
  let dolu: Record<string, unknown>;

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

  /** Ürünler & kârlılık sayfasının okumaları (KP-20'nin altın testindeki gibi) */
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

  /** Şube profili düzenlemesinin yanıtları (KP-20'nin altın testindeki gibi; asıl yönetici, Yönetim konsolu) */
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
    out["kapali: iş türü perakende"] = await updateBranch({ id: "kapali", isTuru: "perakende", sektor: "ev_yasam" });
    out["kapali: iş türü kafe"] = await updateBranch({ id: "kapali", isTuru: "kafe" });
    const satirlar = await o.db.select().from(s.branches).orderBy(s.branches.id);
    out.subeler = satirlar
      .filter((b) => [...KAFE, "kapali"].includes(b.id))
      .map((b) => [b.id, b.country, b.currency, b.businessType, b.sector, b.locale, b.ownership, b.features, b.active, b.posSource]);
    return out;
  };

  /**
   * Panelin menü ağacı (src/components/panel/sidebar.tsx ve bottom-nav.tsx'in hesabı): veritabanının şube kütüğüyle (Nairobi
   * dahil) Tuzla, Marina ve "Tümü" seçiliyken her rolün kenar çubuğu ağacı, komut paleti, alt menüsü (asistanlı ve
   * asistansız) ve bölüm sekmeleri
   */
  const menuAgaci = async () => {
    const { BRANCH_FEATURE_IDS, featureInScope, kapsamParaBirimi, kapsamSubeTipi } = await import("../src/lib/branch-features");
    const { ekranParadaAcik } = await import("../src/lib/ekran-para");
    const { listBranches } = await import("../src/server/branches");
    const nav = await import("../src/components/panel/nav");
    const kutuk = await listBranches();
    const out: Record<string, unknown> = {};
    for (const scope of [...KAFE, ALL_BRANCHES]) {
      for (const role of ROLLER) {
        const features = BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, kutuk));
        const tip = kapsamSubeTipi(scope, kutuk);
        const para = kapsamParaBirimi(scope, kutuk);
        const allowed = (i: { roles: readonly string[]; href: string }) => i.roles.includes(role) && nav.screenFeatureOn(i.href, features, tip) && ekranParadaAcik(i.href, para);
        out[`${scope}:${role}`] = {
          features,
          tree: nav.paraAgaci(nav.navTreeFor(role, features, tip), para).map((x) => ({ id: x.id, label: x.label, href: x.href ?? null, children: x.children?.map((c) => ({ id: c.id, label: c.label, href: c.href })) ?? null })),
          palette: [...nav.NAV_GROUPS.flatMap((g) => g.items.filter(allowed)), ...nav.NAV_FOOTER.filter(allowed)].map((i) => i.href),
          bottom: [false, true].map((assistant) => nav.bottomNavFor(role, { assistant, features, tip, para }).map((i) => `${i.id}|${i.href ?? ""}`)),
          tabs: Object.fromEntries(Object.keys(nav.SECTION_TABS).map((x) => [x, nav.sectionTabsFor(x as keyof typeof nav.SECTION_TABS, role, tip, para).map((t) => t.href)])),
        };
      }
    }
    return out;
  };

  /**
   * Kafe stok sayımı ekranının verisi (src/app/panel/sayim/page.tsx): şubenin sayım sayfası (bu ay ve önceki ay; yönetici
   * görünümü, FIFO tutarları dahil), sayanlar ve son kayıt anı, sayım durumu, şube şube sayım ilerlemesi ("Tümü" dahil)
   */
  const stokSayimi = async () => {
    const { withBranchScope } = await import("../src/server/branch-scope");
    const { loadModel } = await import("../src/server/data/dataset");
    const { countProgressByBranch } = await import("../src/server/data/count-progress");
    const { countStatus } = await import("../src/app/panel/sayim/logic");
    const { shiftMonth } = await import("../src/lib/calc/engine");
    const { and, sql } = await import("drizzle-orm");
    const out: Record<string, unknown> = {};
    const onceki = shiftMonth(o.ay, -1);
    for (const k of KAFE) {
      await girisYap(o, o.users.admin, k);
      out[k] = await withBranchScope(k, async () => {
        const model = await loadModel({ scope: k });
        const sayanlar = await o.db
          .select({ by: s.stockCounts.countedBy, last: sql<Date | string | null>`max(${s.stockCounts.updatedAt})` })
          .from(s.stockCounts)
          .where(and(eq(s.stockCounts.month, o.ay), eq(s.stockCounts.branchId, k)))
          .groupBy(s.stockCounts.countedBy)
          .orderBy(s.stockCounts.countedBy);
        const sayfa = model.stockSheet(o.ay);
        // An oturumun saat diliminden bağımsız yazılır (ISO, UTC)
        const anlar = sayanlar.map((x) => ({ by: x.by, last: x.last == null ? null : new Date(x.last).toISOString() }));
        return { ay: sayfa, onceki: model.stockSheet(onceki), durum: countStatus(sayfa), sayanlar: anlar };
      });
    }
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    out.ilerleme = await withBranchScope(ALL_BRANCHES, () => countProgressByBranch(o.ay));
    return out;
  };

  const hepsi = async () => ({ urunler: await urunListesi(), ...(await kasaYanitlari()), kilit: await profilKilidi(), menuAgaci: await menuAgaci(), stokSayimi: await stokSayimi() });

  /** KP-20'nin dosyalarıyla ve bu testin dosyalarıyla karşılaştırma */
  const karsilastir = (c: Record<string, unknown>) => {
    sabit("urun-listesi", c.urunler, KATALOG_DIZINI);
    sabit("menu-ucu", c.menu, KATALOG_DIZINI);
    sabit("baglanti", c.baglanti, KATALOG_DIZINI);
    sabit("profil-kilidi", c.kilit, KATALOG_DIZINI);
    sabit("menu-agaci", c.menuAgaci);
    sabit("stok-sayimi", c.stokSayimi);
  };

  before(async () => {
    process.env.LADMIN_ANA_ADMIN = "ali@ornek.com";
    o = await kur(SERVER_URL!, DB_NAME, "verisiz");
    const require = createRequire(import.meta.url);
    const p = require.resolve("next/server");
    const nextServer = require("next/server") as typeof import("next/server");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { ...nextServer, connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) } } as unknown as NodeJS.Module;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, key] of Object.entries(ANAHTAR)) await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: key }, "test"));
    await o.db.transaction((tx) => putBranchSetting(tx, BRANCH_IDENTITY_GROUP, "kapali", { isletme: "Kapalı Şube Ltd", fisUst: "KAPALI ŞUBE" }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    const { syncSaleItems } = await import("../src/server/menu/sale-items");
    const urunIdleri = (await o.db.select({ id: s.products.id }).from(s.products)).map((r) => r.id);
    await o.db.transaction((tx) => syncSaleItems(tx, urunIdleri, { by: "test" }));
    const kalemler = (await o.db.select({ id: s.saleItems.id }).from(s.saleItems).orderBy(s.saleItems.id)).map((r) => r.id);
    const an = new Date("2026-11-20T06:00:00Z");
    await o.db.insert(s.saleItemBranches).values([
      ...kalemler.map((id) => ({ saleItemId: id, branchId: "tuzla", addedBy: "test", addedAt: an, updatedAt: an })),
      ...kalemler.slice(10).map((id) => ({ saleItemId: id, branchId: "marina", addedBy: "test", addedAt: an, updatedAt: an })),
    ]);
    const { writeMenuKaynagi } = await import("../src/server/asilpos/menu");
    await o.db.transaction((tx) => writeMenuKaynagi(tx, "marina", "panel", "test"));
    await o.db.transaction((tx) => writeMenuKaynagi(tx, "tuzla", "karma", "test"));
    // Bu ayın kafe sayımı yarım: Tuzla ve Marina ilk beş hammaddeyi farklı miktarla ve farklı kişiyle saydı (sayım sayfasının
    // satırları, sayanlar ve ilerleme boş kalmasın)
    const hammaddeler = (await o.db.select({ id: s.ingredients.id }).from(s.ingredients).orderBy(s.ingredients.id).limit(5)).map((r) => r.id);
    const sayildi = new Date("2026-11-24T18:00:00Z");
    await o.db.insert(s.stockCounts).values([
      ...hammaddeler.map((id, i) => ({ month: o.ay, branchId: "tuzla", ingredientId: id, qty: 3 + i, factor: 1, countedBy: "Tuzla Sayan", updatedAt: sayildi })),
      ...hammaddeler.slice(0, 3).map((id, i) => ({ month: o.ay, branchId: "marina", ingredientId: id, qty: 11 + i * 2, factor: 1, countedBy: "Marina Sayan", updatedAt: sayildi })),
    ]);
    // Nairobi'de mağaza stoğu açık (ev ve yaşamın varsayılan perakende özellikleri: stok, sayım, mal kabul dahil)
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["barkod", "varyant", "stok", "malkabul", "sayim"] }).where(eq(s.branches.id, KENYA.id));
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    baglantiRoute = await import("../src/app/api/panel/pos/baglanti/route");
    ilk = await hepsi();
    // İkinci aşama: Nairobi'nin kataloğu, sayımı (okutma, bilinmeyen barkod, geç okutma, kasanın sonucu, onay), tamamlanmış
    // mal kabulü ve açık stok çıkışı; veri katmanının kendisiyle (asıl yönetici Ali, Nairobi'nin müdürü yok: yönetici yazar)
    const katalog = await import("../src/server/perakende/katalog");
    const belge = await import("../src/server/perakende/stok-belgesi");
    const [ali] = await o.db.select().from(s.users).where(eq(s.users.id, o.users.admin));
    const kisi = { id: ali.id, name: ali.name, role: ali.role, branchId: ali.branchId };
    const bej = (await katalog.urunOlustur(kisi, KENYA.id, { ad: "Duvet Cover Set", barkod: "8680000000013", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 })).urun.id;
    const gri = (await katalog.urunOlustur(kisi, KENYA.id, { ad: "Duvet Cover Set Grey", barkod: "8680000000020", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 })).urun.id;
    let n = 0;
    const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
    const simdi = () => new Date().toISOString();
    const gonder = (id: number, olaylar: { barkod: string; adet?: number }[]) =>
      belge.okutmalariYaz(kisi, id, { cihaz: "telefon-sabit-01", cihazAdi: "Zebra", gonderim: simdi(), olaylar: olaylar.map((x) => ({ id: uuid(), barkod: x.barkod, adet: x.adet ?? 1, zaman: simdi() })) }, o.db);
    const sayim = await belge.belgeAc(kisi, KENYA.id, { tur: "sayim", kapsam: "tam" }, o.db);
    await gonder(sayim.id, [{ barkod: "8680000000013" }, { barkod: "8680000000013" }, { barkod: "8680000000020", adet: 4 }, { barkod: "0000000000017" }]);
    const bit = await belge.sayimiBitir(kisi, sayim.id, o.db);
    await gonder(sayim.id, [{ barkod: "8680000000020" }]);
    const bel = (await o.db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, sayim.id)))[0];
    assert.ok(bel.surum > bit.surum, "geç okutma sürümü artırdı");
    await belge.kasaSonucuYaz(KENYA.id, { belge: sayim.id, surum: bel.surum, kasa: "KASA-SABIT-nairobi", egitim: false, satirlar: [[bej, 3, -1, 0], [gri, 5, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, o.db);
    await belge.sayimiOnayla(kisi, sayim.id, await bakilmisOnay(belge, kisi, sayim.id, "degistirme", o.db), o.db);
    const mk = await belge.belgeAc(kisi, KENYA.id, { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-118" }, o.db);
    await gonder(mk.id, [{ barkod: "8680000000013", adet: 12 }]);
    await belge.belgeyiTamamla(kisi, mk.id, o.db);
    const ck = await belge.belgeAc(kisi, KENYA.id, { tur: "cikis", neden: "hasar" }, o.db);
    await gonder(ck.id, [{ barkod: "8680000000020" }]);
    dolu = await hepsi();
  });

  after(async () => {
    await o?.kapat();
  });

  test("kurulum: Nairobi perakende, Kenya'da ve stoğu açık; kafe şubelerinin sayım sayfasında satır var", async () => {
    const [n] = await o.db.select().from(s.branches).where(eq(s.branches.id, KENYA.id));
    assert.deepEqual([n.businessType, n.country, n.currency, n.features.includes("stok")], ["perakende", "KE", "KES", true]);
    const sayim = ilk.stokSayimi as Record<string, { ay: { groups: { lines: unknown[] }[] } }>;
    for (const k of KAFE) assert.ok(sayim[k].ay.groups.some((g) => g.lines.length > 0), `${k}: sayım sayfasında satır yok`);
  });

  test("Tuzla, Marina ve Tümü: ürün listesi, menü ucu, bağlantı yanıtı ve profil kilidi KP-20'nin dosyalarıyla aynı", () => {
    sabit("urun-listesi", ilk.urunler, KATALOG_DIZINI);
    sabit("menu-ucu", ilk.menu, KATALOG_DIZINI);
    sabit("baglanti", ilk.baglanti, KATALOG_DIZINI);
    sabit("profil-kilidi", ilk.kilit, KATALOG_DIZINI);
  });
  test("Tuzla, Marina ve Tümü'nün menü ağacı (kenar çubuğu, palet, alt menü, sekmeler; üç rol) bugünkü gibi", () => sabit("menu-agaci", ilk.menuAgaci));
  test("Tuzla ve Marina'nın kafe stok sayımı ekranının verisi ve şube şube sayım ilerlemesi bugünkü gibi", () => sabit("stok-sayimi", ilk.stokSayimi));

  test("Nairobi'de stok belgeleri ve okutmalar yazılıyken Tuzla, Marina ve Tümü'nün bütün okumaları aynı dosyalarla aynı", async () => {
    assert.equal((await o.db.select().from(s.magazaStokBelgeleri)).length, 3);
    assert.equal((await o.db.select().from(s.magazaStokOkutmalari)).length, 7);
    assert.ok((await o.db.select().from(s.magazaStokBelgeSatirlari)).length >= 3);
    karsilastir(dolu);
  });

  test("Nairobi'de stok belgesi varken profili kilitli (kataloğun kilidi önce); Tuzla ve Marina'nın kilit metinleri aynı", async () => {
    const dal = await import("../src/server/auth/dal");
    const { updateBranch } = await import("../src/server/actions/branches");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const [ali] = await o.db.select().from(s.users).where(eq(s.users.id, o.users.admin));
    await dal.startYonetimSession(ali);
    const kilit = { ok: false, error: "Şubenin perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez" };
    assert.deepEqual(await updateBranch({ id: KENYA.id, isTuru: "kafe" }), kilit);
    const [n] = await o.db.select().from(s.branches).where(eq(s.branches.id, KENYA.id));
    assert.deepEqual([n.businessType, n.country, n.currency], ["perakende", "KE", "KES"]);
  });
});
