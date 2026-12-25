// Mağaza stok belgesinin kasa uçlarından (KP-46b; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §4) ÖNCE kafenin kasa
// uçlarının bugünkü çıktısı, gerçek Postgres'te. Kabul ölçütü: Tuzla'nın ve Marina'nın bağlantı yanıtı bayt bayt aynı ve
// sorularında mağaza stok tablosu okunmaz; hammadde mal girişi ucu ve malzeme listesi kafe şubelerinde bugünkü gibi.
//
// Ne neyi kapsar:
// - Bağlantı yanıtının kendisi KP-20'nin dosyasıyla (tests/fixtures/perakende-katalog/baglanti.json) karşılaştırılır; o dosyayı
//   tests/perakende-katalog-sabit-db.test.ts ve tests/stok-belgesi-sabit-db.test.ts de okur. Burada kasa gerçek kasa gibi sorar
//   (sube, uygulanan, ksurum, kbuild) ve ayrıca sorguya `stok` koyarak: kafe şubesinde yanıt yine aynı dosyayla aynı.
// - Sorgu günlüğü: Tuzla'nın ve Marina'nın bağlantı sorusu, malzeme listesi ve mal girişi süresince veritabanına giden her
//   sorgu yakalanır; hiçbirinde `magaza_stok_` yok.
// - Hammadde uçları (GET /api/panel/pos/stok/malzemeler, POST /api/panel/pos/stok/giris) Tuzla ve Marina için imzalı
//   istekle, yol işleyicisinin kendisiyle: yanıt (durum, gövde, başlıklar), yinelenen giriş, yanlış şube, imzasız istek ve
//   işlem geçmişine düşen satırlar tests/fixtures/stok-kasa/ dosyalarıyla aynı.
// - "Tümü"nün kasası yoktur: kasa uçlarında "Tümü" diye bir soru gelmez. "Tümü"nün ekranları (menü ağacı, ürün listesi, sayım
//   ilerlemesi) tests/stok-belgesi-sabit-db.test.ts'tedir.
//
// Kurulum KP-20'nin ve KP-46a'nın altın testinin kurulumudur (para altın veritabanı "verisiz"; saat 25 Kasım 2026 09:30'da
// donuk; üç şubenin kasa anahtarı, Marina'nın menü kipi "panel", Tuzla'nınki "karma"; Nairobi'nin stoğu açık). İkinci aşama:
// Nairobi'ye katalog, sayım, mal kabul ve stok çıkışı yazılır, Nairobi'nin kasası sorguda `stok` ile sorar; Tuzla ve Marina'nın
// aynı okumaları AYNI dosyalarla karşılaştırılır.
//
// Dosyalar kasa uçlarından önce (taban dalda) üretildi; sonraki PR'lar onları DEĞİŞTİRMEDEN geçer.
// STOK_KASA_SABIT_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). İlk üretim ya da
// bilinçli yenileme: STOK_KASA_SABIT_YAZ=1.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-kasa-sabit-db.test.ts

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { asc, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

import { ilkFark, kararli } from "./helpers/para-altin";
import { BUGUN, KENYA, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.STOK_KASA_SABIT_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_kasa_sabit_${process.pid}`;
const YAZ = process.env.STOK_KASA_SABIT_YAZ === "1";
const DIZIN = join(process.cwd(), "tests/fixtures/stok-kasa");
/** KP-20'nin bağlantı dosyası: yalnız okunur */
const KATALOG_DIZINI = join(process.cwd(), "tests/fixtures/perakende-katalog");
// Uydurma anahtarlar; gerçek değil (KP-20'nin altın testiyle aynı)
const ANAHTAR: Record<string, string> = {
  tuzla: "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh",
  marina: "marina-kasasi-uydurma-anahtar-0123456789-abcdef",
  [KENYA.id]: "nairobi-kasasi-uydurma-anahtar-0123456789-abcde",
};
const BASE = "https://ladmin.laffogato.net";
const KAFE = ["tuzla", "marina"] as const;

/** Çıktıyı beklenen dosyayla bayt bayt karşılaştırır (yazma kipinde yalnız bu testin dosyasını yazar) */
function sabit(ad: string, deger: unknown, dizin = DIZIN): void {
  const metin = kararli(deger);
  const p = join(dizin, `${ad}.json`);
  if (YAZ && dizin === DIZIN) {
    mkdirSync(DIZIN, { recursive: true });
    writeFileSync(p, metin);
    return;
  }
  assert.ok(existsSync(p), `${ad}: beklenen dosya yok (${p}); ilk üretim için STOK_KASA_SABIT_YAZ=1`);
  const beklenen = readFileSync(p, "utf8");
  if (metin !== beklenen) assert.fail(`${ad}: çıktı değişti. ${ilkFark(beklenen, metin)}`);
}

type Yol = { GET?: (r: NextRequest) => Promise<Response>; POST?: (r: NextRequest) => Promise<Response> };

describe("stok belgesinin kasa uçları: kafenin kasa uçları sabit", { skip: !SERVER_URL && "STOK_KASA_SABIT_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let baglantiRoute: Yol;
  let malzemelerRoute: Yol;
  let girisRoute: Yol;
  /** Yanıttan sonraya bırakılan işler (`after`): her istekten sonra koşulur */
  const afters: (() => unknown)[] = [];
  /** Sorgu günlüğü: günlüklü bağlantı açıkken veritabanına giden her sorgu */
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  let ilk: Record<string, unknown>;
  let dolu: Record<string, unknown>;
  let ilkSorgular: string[];
  let doluSorgular: string[];

  const globalDb = globalThis as unknown as { __lafDb?: DB };

  /** İş süresince uçlar günlüklü bağlantıyı kullanır (getDb() her istekte globali okur) */
  const gunlukle = async <T>(fn: () => Promise<T>): Promise<{ sonuc: T; sorgular: string[] }> => {
    const asil = globalDb.__lafDb;
    gunluk.length = 0;
    globalDb.__lafDb = gunlukluDb;
    try {
      const sonuc = await fn();
      return { sonuc, sorgular: [...gunluk] };
    } finally {
      globalDb.__lafDb = asil;
    }
  };

  /** İmzalı istek; yanıttan sonra `after` işleri koşulur */
  const iste = async (route: Yol, yontem: "GET" | "POST", yol: string, sube: string, o2: { sorgu?: Record<string, string>; govde?: unknown; imza?: boolean } = {}) => {
    const u = new URL(`${BASE}${yol}`);
    for (const [k, v] of Object.entries(o2.sorgu ?? { sube })) u.searchParams.set(k, v);
    const govde = o2.govde === undefined ? "" : JSON.stringify(o2.govde);
    const basliklar: Record<string, string> = o2.imza === false ? {} : signedHeaders(ANAHTAR[sube], yontem, u, govde, Date.now());
    if (yontem === "POST") basliklar["content-type"] = "application/json";
    const sakli = { info: console.info, warn: console.warn };
    console.info = () => {};
    console.warn = () => {};
    let res: Response;
    try {
      const istek = new Request(u.href, { method: yontem, headers: basliklar, ...(yontem === "POST" ? { body: govde } : {}) }) as unknown as NextRequest;
      res = await route[yontem]!(istek);
    } finally {
      Object.assign(console, sakli);
    }
    const metin = await res.text();
    for (const fn of afters.splice(0)) await fn();
    return { durum: res.status, onbellek: res.headers.get("cache-control"), retryAfter: res.headers.get("retry-after"), metin };
  };

  /** Bağlantı sorusu gerçek kasa gibi: şube, uyguladığı özet, sürüm ve derleme; isteğe bağlı `stok` */
  const baglanti = async (sube: string, stok?: string) => {
    const sorgu: Record<string, string> = { sube, uygulanan: "", ksurum: "0.49.0", kbuild: "202612010900" };
    if (stok !== undefined) sorgu.stok = stok;
    const r = await iste(baglantiRoute, "GET", "/api/panel/pos/baglanti", sube, { sorgu });
    return { durum: r.durum, etag: null, onbellek: r.onbellek, metin: r.metin };
  };

  /** Hammaddenin ilk malzemesi ve birimi (malzeme listesinden; kasa da oradan seçer) */
  let malzeme: { id: number; unit: string; factor: number };
  let sayac = 0;

  /** Kafe şubelerinin kasa uçları: bağlantı (stoklu ve stoksuz soru), malzeme listesi, mal girişi; işlem geçmişinin yeni satırları */
  const kafeCiktilari = async (etiket: string) => {
    const baslangic = (await o.db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(asc(s.activityLog.id))).at(-1)?.id ?? 0;
    const { stokGirisLimiter } = await import("../src/server/asilpos/stok-girisi");
    const baglantiYaniti: Record<string, unknown> = {};
    const baglantiStoklu: Record<string, unknown> = {};
    const baglantiStokSifir: Record<string, unknown> = {};
    const malzemeler: Record<string, unknown> = {};
    const giris: Record<string, unknown> = {};
    for (const k of KAFE) {
      baglantiYaniti[k] = await baglanti(k);
      baglantiStoklu[k] = await baglanti(k, "1");
      baglantiStokSifir[k] = await baglanti(k, "0");
      malzemeler[k] = await iste(malzemelerRoute, "GET", "/api/panel/pos/stok/malzemeler", k);
      malzemeler[`${k}: imzasız`] = await iste(malzemelerRoute, "GET", "/api/panel/pos/stok/malzemeler", k, { imza: false });
      malzemeler[`${k}: başka şube`] = await iste(malzemelerRoute, "GET", "/api/panel/pos/stok/malzemeler", k, { sorgu: { sube: k === "tuzla" ? "marina" : "tuzla" } });
      stokGirisLimiter.reset();
      const anahtar = `kasa-sabit-${etiket}-${k}-${++sayac}`;
      const kayit = { sube: k, gun: BUGUN, kalemler: [{ malzeme: malzeme.id, miktar: 2, birim: malzeme.unit, carpan: malzeme.factor }], anahtar, kisi: "Ayşe", not: "Sabit test" };
      const yol = "/api/panel/pos/stok/giris";
      giris[k] = await iste(girisRoute, "POST", yol, k, { govde: kayit });
      giris[`${k}: yinelenen`] = await iste(girisRoute, "POST", yol, k, { govde: kayit });
      giris[`${k}: başka şube (sorgu)`] = await iste(girisRoute, "POST", yol, k, { sorgu: { sube: k === "tuzla" ? "marina" : "tuzla" }, govde: { ...kayit, anahtar: `${anahtar}-b` } });
      giris[`${k}: başka şube (gövde)`] = await iste(girisRoute, "POST", yol, k, { govde: { ...kayit, sube: k === "tuzla" ? "marina" : "tuzla", anahtar: `${anahtar}-c` } });
      giris[`${k}: eski gün`] = await iste(girisRoute, "POST", yol, k, { govde: { ...kayit, gun: "2026-11-01", anahtar: `${anahtar}-d` } });
      giris[`${k}: bozuk gövde`] = await iste(girisRoute, "POST", yol, k, { govde: { ...kayit, anahtar: `${anahtar}-e`, tutar: 5 } });
      giris[`${k}: imzasız`] = await iste(girisRoute, "POST", yol, k, { govde: { ...kayit, anahtar: `${anahtar}-f` }, imza: false });
    }
    // Hız sınırı (şube başına dakikada 12): saat donuk, aynı pencerede 13. istek 429 ve Retry-After
    stokGirisLimiter.reset();
    const sinir: unknown[] = [];
    for (let i = 0; i < 13; i++) {
      const r = await iste(girisRoute, "POST", "/api/panel/pos/stok/giris", "marina", { govde: { sube: "marina", gun: BUGUN, kalemler: [{ malzeme: malzeme.id, miktar: 1, birim: malzeme.unit, carpan: malzeme.factor }], anahtar: `kasa-sabit-${etiket}-sinir-${i}` } });
      sinir.push([r.durum, r.retryAfter]);
    }
    stokGirisLimiter.reset();
    const gecmis = (
      await o.db
        .select({ userName: s.activityLog.userName, userId: s.activityLog.userId, action: s.activityLog.action, detail: s.activityLog.detail, branchId: s.activityLog.branchId, via: s.activityLog.via })
        .from(s.activityLog)
        .where(gt(s.activityLog.id, baslangic))
        .orderBy(asc(s.activityLog.id))
    ).filter((r) => r.branchId === null || (KAFE as readonly string[]).includes(r.branchId));
    return { baglantiYaniti, baglantiStoklu, baglantiStokSifir, malzemeler, giris, sinir, gecmis };
  };

  /** Karşılaştırma: bağlantı KP-20'nin dosyasıyla, hammadde uçları ve işlem geçmişi bu testin dosyalarıyla */
  const karsilastir = (c: Record<string, unknown>) => {
    sabit("baglanti", c.baglantiYaniti, KATALOG_DIZINI);
    sabit("baglanti", c.baglantiStoklu, KATALOG_DIZINI);
    sabit("baglanti", c.baglantiStokSifir, KATALOG_DIZINI);
    sabit("malzemeler", c.malzemeler);
    sabit("giris", c.giris);
    sabit("giris-hiz-siniri", c.sinir);
    sabit("islem-gecmisi", c.gecmis);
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
    // Nairobi'de mağaza stoğu açık (ev ve yaşamın varsayılan perakende özellikleri: stok, sayım, mal kabul dahil)
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["barkod", "varyant", "stok", "malkabul", "sayim"] }).where(eq(s.branches.id, KENYA.id));
    // Sorgu günlüklü ikinci bağlantı (aynı veritabanı): uçlar istek süresince bunu kullanır
    const url = process.env.DATABASE_URL!;
    gunlukluIstemci = postgres(url, { prepare: false, max: 2, onnotice: () => {}, debug: (_baglanti, sorgu) => void gunluk.push(sorgu) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
    baglantiRoute = await import("../src/app/api/panel/pos/baglanti/route");
    malzemelerRoute = await import("../src/app/api/panel/pos/stok/malzemeler/route");
    girisRoute = await import("../src/app/api/panel/pos/stok/giris/route");
    const liste = JSON.parse((await iste(malzemelerRoute, "GET", "/api/panel/pos/stok/malzemeler", "marina")).metin) as { items: { id: number; units: { unit: string; factor: number }[] }[] };
    const ilkMalzeme = liste.items[0];
    assert.ok(ilkMalzeme, "malzeme listesi boş");
    malzeme = { id: ilkMalzeme.id, unit: ilkMalzeme.units[0].unit, factor: ilkMalzeme.units[0].factor };
    ({ sonuc: ilk, sorgular: ilkSorgular } = await gunlukle(() => kafeCiktilari("ilk")));

    // İkinci aşama: Nairobi'nin kataloğu, sayımı (okutma, bitiş, kasanın sonucu, onay), tamamlanmış mal kabulü ve açık stok
    // çıkışı; veri katmanının kendisiyle (asıl yönetici Ali)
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
    await gonder(sayim.id, [{ barkod: "8680000000013" }, { barkod: "8680000000013" }, { barkod: "8680000000020", adet: 4 }]);
    const bit = await belge.sayimiBitir(kisi, sayim.id, o.db);
    await belge.kasaSonucuYaz(KENYA.id, { belge: sayim.id, surum: bit.surum, kasa: "KASA-SABIT-nairobi", egitim: false, satirlar: [[bej, 3, -1, 0], [gri, 5, -1, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, o.db);
    await belge.sayimiOnayla(kisi, sayim.id, await bakilmisOnay(belge, kisi, sayim.id, "degistirme", o.db), o.db);
    const mk = await belge.belgeAc(kisi, KENYA.id, { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-118" }, o.db);
    await gonder(mk.id, [{ barkod: "8680000000013", adet: 12 }]);
    await belge.belgeyiTamamla(kisi, mk.id, o.db);
    const ck = await belge.belgeAc(kisi, KENYA.id, { tur: "cikis", neden: "hasar" }, o.db);
    await gonder(ck.id, [{ barkod: "8680000000020" }]);
    // Nairobi'nin kasası stoklu sorar (çıktısı burada sabitlenmez: mağaza şubesi), hammadde uçlarını da dener
    await baglanti(KENYA.id, "1");
    await iste(malzemelerRoute, "GET", "/api/panel/pos/stok/malzemeler", KENYA.id);
    ({ sonuc: dolu, sorgular: doluSorgular } = await gunlukle(() => kafeCiktilari("dolu")));
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await o?.kapat();
  });

  test("kurulum: Nairobi perakende ve stoğu açık; Tuzla ve Marina kafe; malzeme listesinde birim var", async () => {
    const subeler = await o.db.select({ id: s.branches.id, tur: s.branches.businessType, ozellik: s.branches.features }).from(s.branches).orderBy(s.branches.id);
    const by = new Map(subeler.map((b) => [b.id, b]));
    assert.deepEqual([by.get(KENYA.id)?.tur, by.get(KENYA.id)?.ozellik.includes("stok")], ["perakende", true]);
    for (const k of KAFE) assert.equal(by.get(k)?.tur, "kafe", k);
    assert.ok(malzeme.unit.length > 0, "malzemenin birimi yok");
  });

  test("Tuzla ve Marina'nın bağlantı yanıtı (stoksuz, stok=1 ve stok=0 sorusuyla) KP-20'nin dosyasıyla bayt bayt aynı", () => {
    sabit("baglanti", ilk.baglantiYaniti, KATALOG_DIZINI);
    sabit("baglanti", ilk.baglantiStoklu, KATALOG_DIZINI);
    sabit("baglanti", ilk.baglantiStokSifir, KATALOG_DIZINI);
  });

  test("Tuzla ve Marina'nın malzeme listesi ve mal girişi (yanıtlar, hız sınırı, işlem geçmişi) bugünkü gibi", () => {
    sabit("malzemeler", ilk.malzemeler);
    sabit("giris", ilk.giris);
    sabit("giris-hiz-siniri", ilk.sinir);
    sabit("islem-gecmisi", ilk.gecmis);
  });

  test("kafe şubelerinin kasa sorularında mağaza stok tabloları ve perakende kataloğu okunmaz (sorgu günlüğü)", () => {
    assert.ok(ilkSorgular.length > 0, "sorgu günlüğü boş: günlüklü bağlantı kullanılmadı");
    assert.ok(ilkSorgular.some((q) => /integration_state|branch_settings|"branches"/.test(q)), "günlükte bağlantı sorusunun sorguları yok");
    // Bağlantı ucu kataloğun sızıntı kapısında izinli (tests/perakende-katalog.test.ts): kafe dalının korumasıdır; mağaza stok
    // tablolarıyla birlikte perakende_ tabloları (katalog dahil) da hiç okunmaz
    const MAGAZA = /magaza_stok_|perakende_/i;
    assert.deepEqual(ilkSorgular.filter((q) => MAGAZA.test(q)), []);
    assert.deepEqual(doluSorgular.filter((q) => MAGAZA.test(q)), []);
  });

  test("Nairobi'de stok belgeleri yazılıyken ve Nairobi'nin kasası stoklu sorarken Tuzla ve Marina'nın kasa uçları aynı dosyalarla aynı", async () => {
    assert.equal((await o.db.select().from(s.magazaStokBelgeleri)).length, 3);
    karsilastir(dolu);
  });
});
