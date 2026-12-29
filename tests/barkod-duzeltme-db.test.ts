// Yanlış okutulan barkodu düzeltme (docs/MAGAZA-STOK.md › Barkodu düzeltme), gerçek Postgres'te. Katalogda olmayan kodla yapılmış
// okutmalar, belge açıkken, seçilen ürüne geçer:
// - bütün cihazların okutmaları birlikte; adet, bölüm, an, kişi, cihaz, okutulan kod ve belgenin toplamı aynı; Tamamla açılır,
//   kasa uygulayınca stok artar; katalog ve belgenin sürümü değişmez;
// - geri alınır; yinelenen istek bir kez işler; aynı anda iki kişiden biri yazar, öteki nedenini görür;
// - sonradan gelen aynı kod yeniden bilinmeyen satır; kod sonradan başka ürüne tanıtılsa da düzeltilmiş okutma yerinde kalır;
// - düzeltilmiş okutma telefondan geri alınır, adedi düzeltilir, "baştan say" ile geri alınır: işareti taşınır;
// - arşivdeki, metreyle satılan, başka mağazanın ürünü, sınırı aşan adet, kapalı belge ve yetkisiz kişi reddedilir.
//
// BARKOD_DUZELTME_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/barkod-duzeltme-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import { BELGE_KAPALI, SATIR_TOPLAM_EN_COK } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.BARKOD_DUZELTME_TEST_DATABASE_URL;
const DB_NAME = `lm_barkod_duzeltme_${process.pid}`;
const KASA = "KASA-0001-duzeltme";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };
const M = magazaHata.tr.belge.duzeltme;
/** Katalogda olmayan koli kodu ve doğru ürünün barkodu (uydurma) */
const KOLI = "KOLI-0001";
const BARKOD = "8680000000013";

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("yanlış okutulan barkodu düzeltme, veritabanında", { skip: !SERVER_URL && "BARKOD_DUZELTME_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let bs: typeof import("../src/server/perakende/bolum-sayimi");
  let dz: typeof import("../src/server/perakende/barkod-duzeltme");
  let depoYaz: typeof import("../src/server/perakende/ic-depo");
  let bolumYaz: typeof import("../src/server/perakende/depo-bolumu");
  let ana: Kisi;
  let sira = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "barkod-duzeltme-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const p = require.resolve("server-only");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    ana = await kisiEkle("Asıl", "admin", null);
    k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    bs = await import("../src/server/perakende/bolum-sayimi");
    depoYaz = await import("../src/server/perakende/ic-depo");
    bolumYaz = await import("../src/server/perakende/depo-bolumu");
    dz = await import("../src/server/perakende/barkod-duzeltme");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const kisiEkle = async (name: string, role: Rol, branchId: string | null): Promise<Kisi> => {
    const [u] = await db.insert(s.users).values({ name, email: `${randomUUID()}@ornek.com`, role, branchId, passwordHash: "x" }).returning({ id: s.users.id });
    return { id: u.id, name, role, branchId };
  };
  /** Her deneme kendi mağazasında: iki bölümlü bir depo, müdür ve personel; kasa depolu belgeyi tanır */
  const magaza = async () => {
    const id = `magaza${++sira}`;
    await db.insert(s.branches).values({ id, name: `Mağaza ${sira}`, sortOrder: 10 + sira, ...MAGAZA });
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${id}`}, ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)`);
    const depo = (await depoYaz.depoKaydet(ana, id, { ad: "Arka depo" }, db)).id;
    const raflar = [(await bolumYaz.bolumKaydet(ana, id, depo, { ad: "Raf A1" }, db)).id, (await bolumYaz.bolumKaydet(ana, id, depo, { ad: "Raf A2" }, db)).id];
    return { id, depo, raflar, mudur: await kisiEkle(`Müdür ${sira}`, "manager", id), personel: await kisiEkle(`Personel ${sira}`, "staff", id) };
  };
  type Magaza = Awaited<ReturnType<typeof magaza>>;
  type Ek = { bolumId?: number | null; geriAlinan?: string; id?: string };
  const olay = (barkod: string, adet = 1, x: Ek = {}) => ({ id: x.id ?? randomUUID(), zaman: new Date().toISOString(), adet, barkod, ...(x.geriAlinan ? { geriAlinan: x.geriAlinan } : {}), ...(x.bolumId === undefined ? {} : { bolumId: x.bolumId }) });
  const okut = (kim: Kisi, belge: number, cihaz: string, ...olaylar: ReturnType<typeof olay>[]) => b.okutmalariYaz(kim, belge, { cihaz, cihazAdi: null, gonderim: new Date().toISOString(), olaylar }, db);
  const urunEkle = async (sube: string, barkod: string | null, x: { ad?: string; sku?: string; satisBirimi?: "adet" | "metre" } = {}) =>
    (await k.urunOlustur(ana, sube, { ad: x.ad ?? "Örnek ürün", barkod, fiyat: 1_000_00, nitelikler: [{ name: "Colour", value: "Grey" }], ...(x.sku ? { sku: x.sku } : {}), ...(x.satisBirimi ? { satisBirimi: x.satisBirimi } : {}) }, db)).urun.id;
  const malKabul = async (m: Magaza, depo: number | null = m.depo) => (await b.belgeAc(m.personel, m.id, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-1", tedarikciAdi: "Örnek Tedarikçi", ...(depo === null ? {} : { depo }) }, db)).id;
  const okutmalar = (belge: number) => db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, belge)).orderBy(asc(s.magazaStokOkutmalari.varisAt), asc(s.magazaStokOkutmalari.id));
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const gecmis = async (sube: string, action: string) => (await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, sube), eq(s.activityLog.action, action))).orderBy(asc(s.activityLog.id))).map((x) => [x.userName, x.detail]);
  const katalog = (sube: string) => db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, sube)).orderBy(asc(s.perakendeUrunler.id));
  const durum = async (kim: Kisi, m: Magaza, belge: number, cihaz = "telefon-1") => {
    const d = await b.sayimDurumu(kim, belge, m.id, { cihaz, son: 40, turler: ["sayim", "mal_kabul", "cikis", "transfer"] }, db);
    return { ...d, urunler: d.urunler.filter((x) => x.sayilan > 0).map((x) => [x.urunId, x.sayilan]), bilinmeyenler: d.bilinmeyenler.filter((x) => x.sayilan > 0).map((x) => [x.barkod, x.sayilan]) };
  };
  const red = (p: Promise<unknown>, cumle: string | RegExp) =>
    assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  /** Ekranın yolu: önizle, gördüğünü onayla */
  const duzelt = async (kim: Kisi, belge: number, kod: string, urunId: number, id: string = randomUUID()) => {
    const o = await dz.barkodDuzeltmesiniOnizle(kim, belge, { kod, urunId }, db);
    return { id, ...(await dz.barkoduDuzelt(kim, belge, { id, kod, urunId, okutma: o.okutma, adet: o.adet }, db)) };
  };
  const kasaUygular = async (sube: string, id: number) => {
    const x = await belgeOku(id);
    const satirlar = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id));
    const uygulanan = satirlar.map((r): [number, number] => [r.urunId, r.sayilan]);
    await b.kasaUygulandiYaz(sube, { belge: id, surum: x.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan, uygulanmayan: [], bakiyeler: uygulanan, depoBakiyeleri: x.depoId === null ? [] : uygulanan.map(([u, n]): [number, number, number] => [x.depoId!, u, n]), anahtar: randomUUID() }, db);
  };
  /** Kabul senaryosu: koli kodu başka cihazdan 7 kez, doğru ürün 3 kez, hepsi Raf A1'de */
  const senaryo = async () => {
    const m = await magaza();
    const urun = await urunEkle(m.id, BARKOD);
    const belge = await malKabul(m);
    const raf = { bolumId: m.raflar[0] };
    await okut(m.mudur, belge, "telefon-2", ...Array.from({ length: 7 }, () => olay(KOLI, 1, raf)));
    await okut(m.personel, belge, "telefon-1", ...Array.from({ length: 3 }, () => olay(BARKOD, 1, raf)));
    return { m, urun, belge };
  };

  test("koli kodu başka cihazdan 7 kez, doğru ürün 3 kez: düzeltince ürün 10, bölüm ve toplam aynı, Tamamla açılır, stok 10 artar, katalog değişmez", async () => {
    const { m, urun, belge } = await senaryo();
    const once = { okutmalar: await okutmalar(belge), katalog: await katalog(m.id), belge: await belgeOku(belge), durum: await durum(m.personel, m, belge) };
    assert.deepEqual([once.durum.urunler, once.durum.bilinmeyenler, once.durum.ozet.adet], [[[urun, 3]], [[KOLI, 7]], 10]);
    await red(b.belgeyiTamamla(m.personel, belge, db), /bilinmeyen barkodlu okutma var \(7\)/);

    const o = await dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kod: KOLI, urunId: urun }, db);
    assert.deepEqual(o, { kod: KOLI, urun: { id: urun, ad: "Örnek ürün", nitelik: "Grey", barkod: BARKOD, sku: null, engel: null }, okutma: 7, adet: 7, once: 3, sonra: 10 });
    const id = randomUUID();
    const r = await dz.barkoduDuzelt(m.personel, belge, { id, kod: KOLI, urunId: urun, okutma: 7, adet: 7 }, db);
    assert.deepEqual(r, { adet: 7, toplam: 10, geriAlindi: null });

    const sonra = await durum(m.personel, m, belge);
    assert.deepEqual([sonra.urunler, sonra.bilinmeyenler, sonra.ozet], [[[urun, 10]], [], { ...once.durum.ozet, urun: 1, bilinmeyen: 0 }]);
    assert.deepEqual(sonra.bolumler?.map((x) => [x.ad, x.urun, x.adet]), [["Raf A1", 1, 10], ["Raf A2", 0, 0]]);
    assert.deepEqual(sonra.duzeltmeler, [{ id, kod: KOLI, urunId: urun, urun: "Örnek ürün", nitelik: "Grey", adet: 7, kisi: m.personel.name }]);
    // Okutmanın yalnız ürünü ve düzeltmesi değişir: okutulan kod, adet, bölüm, an, kişi ve cihaz aynı
    const satirlar = await okutmalar(belge);
    assert.deepEqual(satirlar.map((x) => ({ ...x, urunId: x.barkod === KOLI ? null : x.urunId, duzeltmeId: null })), once.okutmalar);
    assert.ok(satirlar.filter((x) => x.barkod === KOLI).every((x) => x.urunId === urun && x.duzeltmeId === id), "yedisi de düzeltildi");
    assert.equal((await belgeOku(belge)).surum, once.belge.surum, "kasaya giden bir şey yok: sürüm aynı");
    assert.deepEqual(await gecmis(m.id, "Okutulan barkod düzeltildi"), [[m.personel.name, `Mal kabul #${belge}: ${KOLI} → Örnek ürün · Grey (${BARKOD}), 7 adet (7 okutma)`]]);

    // Okutan telefonun son okutmaları: ürünün kimliği ve düzeltildiği gelir, okutulan kod durur
    const son = (await durum(m.mudur, m, belge, "telefon-2")).son;
    assert.ok(son.length === 7 && son.every((x) => x.barkod === KOLI && x.urunId === urun && x.duzeltildi === true), JSON.stringify(son[0]));
    assert.ok((await durum(m.personel, m, belge)).son.every((x) => !("duzeltildi" in x)), "düzeltilmemiş okutmanın yanıtı bugünkü");

    assert.deepEqual((await b.tamamlamaOnizlemesi(m.personel, belge, m.id, db)).engeller, []);
    await b.belgeyiTamamla(m.personel, belge, db);
    await kasaUygular(m.id, belge);
    assert.equal((await belgeOku(belge)).durum, "uygulandi");
    assert.deepEqual((await db.select({ u: s.magazaStokBelgeSatirlari.urunId, n: s.magazaStokBelgeSatirlari.sayilan }).from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, belge))).map((x) => [x.u, x.n]), [[urun, 10]]);
    const bakiye = (await bolumYaz.bolumBakiyeleri(db, m.id, { depoIds: [m.depo], urunIds: [urun] })).get(m.depo)?.get(urun);
    assert.deepEqual([...(bakiye ?? [])], [[m.raflar[0], 10]], "on adedin hepsi okutulduğu bölümde");
    assert.deepEqual(await katalog(m.id), once.katalog, "ürünün barkodu ve kayıtları aynı");
  });

  test("geri alınca yine 7 bilinmeyen ve 3 ürün; işlem geçmişinde ikisi de yazar; belge kapanınca geri alınmaz", async () => {
    const { m, urun, belge } = await senaryo();
    const once = await okutmalar(belge);
    const d = await duzelt(m.personel, belge, KOLI, urun);
    const geri = { duzeltmeId: d.id, id: randomUUID() };
    assert.deepEqual(await dz.barkodDuzeltmesiniGeriAl(m.mudur, belge, geri, db), { kod: KOLI, adet: 7, eslesen: 0 });
    const x = await durum(m.personel, m, belge);
    assert.deepEqual([x.urunler, x.bilinmeyenler, x.ozet.adet, x.duzeltmeler], [[[urun, 3]], [[KOLI, 7]], 10, undefined]);
    assert.deepEqual(await okutmalar(belge), once, "okutmalar düzeltmeden önceki gibi");
    assert.deepEqual(await gecmis(m.id, "Barkod düzeltmesi geri alındı"), [[m.mudur.name, `Mal kabul #${belge}: ${KOLI} yeniden bilinmeyen barkod, 7 adet (Örnek ürün · Grey ürününden çıktı)`]]);
    await red(b.belgeyiTamamla(m.personel, belge, db), /bilinmeyen barkodlu okutma var \(7\)/);
    // Yeniden düzeltilir, sonra belge tamamlanır: artık geri alınmaz
    const d2 = await duzelt(m.personel, belge, KOLI, urun);
    await b.belgeyiTamamla(m.personel, belge, db);
    await red(dz.barkodDuzeltmesiniGeriAl(m.mudur, belge, { duzeltmeId: d2.id, id: randomUUID() }, db), BELGE_KAPALI);
    await red(dz.barkodDuzeltmesiniOnizle(m.mudur, belge, { kod: KOLI, urunId: urun }, db), BELGE_KAPALI);
    await red(dz.barkoduDuzelt(m.mudur, belge, { id: randomUUID(), kod: KOLI, urunId: urun, okutma: 7, adet: 7 }, db), BELGE_KAPALI);
  });

  test("yanıtı kaybolan istek aynı kimlikle yeniden gelir: bir kez işler, belge arada tamamlanmış olsa da başarı döner", async () => {
    const { m, urun, belge } = await senaryo();
    const istek = { id: randomUUID(), kod: KOLI, urunId: urun, okutma: 7, adet: 7 };
    const ilk = await dz.barkoduDuzelt(m.personel, belge, istek, db);
    assert.deepEqual(await dz.barkoduDuzelt(m.personel, belge, istek, db), ilk);
    const geri = { duzeltmeId: istek.id, id: randomUUID() };
    const g = await dz.barkodDuzeltmesiniGeriAl(m.personel, belge, geri, db);
    assert.deepEqual(await dz.barkodDuzeltmesiniGeriAl(m.personel, belge, geri, db), g);
    assert.deepEqual([(await gecmis(m.id, "Okutulan barkod düzeltildi")).length, (await gecmis(m.id, "Barkod düzeltmesi geri alındı")).length], [1, 1]);
    // İlk istek geri almadan sonra gelirse yeniden uygulanmaz, ne olduğu söylenir
    assert.deepEqual(await dz.barkoduDuzelt(m.personel, belge, istek, db), { adet: 7, toplam: 3, geriAlindi: m.personel.name });
    assert.deepEqual((await durum(m.personel, m, belge)).bilinmeyenler, [[KOLI, 7]]);
    await red(dz.barkodDuzeltmesiniGeriAl(m.mudur, belge, { duzeltmeId: istek.id, id: randomUUID() }, db), M.zatenGeriAlindi(m.personel.name));
    await red(dz.barkodDuzeltmesiniGeriAl(m.mudur, belge, { duzeltmeId: randomUUID(), id: randomUUID() }, db), M.duzeltmeYok);

    const son = { id: randomUUID(), kod: KOLI, urunId: urun, okutma: 7, adet: 7 };
    await dz.barkoduDuzelt(m.personel, belge, son, db);
    await b.belgeyiTamamla(m.personel, belge, db);
    assert.deepEqual(await dz.barkoduDuzelt(m.personel, belge, son, db), { adet: 7, toplam: 10, geriAlindi: null });
    // Aynı kimlik başka bir düzeltme için kullanılmaz
    await red(dz.barkoduDuzelt(m.personel, belge, { ...son, kod: "BASKA-KOD" }, db), M.gecersiz);
  });

  test("iki kişi aynı anda farklı ürüne düzeltirse biri yazar, öteki kimin neye geçirdiğini görür; önizlemeden sonra gelen okutma yazımı durdurur", async () => {
    const { m, urun, belge } = await senaryo();
    const obur = await urunEkle(m.id, "8680000000020", { ad: "Öbür ürün" });
    const iki = await Promise.allSettled([
      dz.barkoduDuzelt(m.personel, belge, { id: randomUUID(), kod: KOLI, urunId: urun, okutma: 7, adet: 7 }, db),
      dz.barkoduDuzelt(m.mudur, belge, { id: randomUUID(), kod: KOLI, urunId: obur, okutma: 7, adet: 7 }, db),
    ]);
    const [yazilan, kalan] = iki[0].status === "fulfilled" ? [0, 1] : [1, 0];
    assert.deepEqual([iki[yazilan].status, iki[kalan].status], ["fulfilled", "rejected"]);
    const cumle = yazilan === 0 ? M.baskasiDuzeltti(m.personel.name, "Örnek ürün") : M.baskasiDuzeltti(m.mudur.name, "Öbür ürün");
    assert.equal((iki[kalan] as PromiseRejectedResult).reason.message, cumle);
    assert.deepEqual((await durum(m.personel, m, belge)).urunler, yazilan === 0 ? [[urun, 10]] : [[urun, 3], [obur, 7]]);

    await okut(m.personel, belge, "telefon-1", olay("KOLI-0002", 2));
    const o = await dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kod: "KOLI-0002", urunId: urun }, db);
    await okut(m.mudur, belge, "telefon-2", olay("KOLI-0002", 5));
    await red(dz.barkoduDuzelt(m.personel, belge, { id: randomUUID(), kod: "KOLI-0002", urunId: urun, okutma: o.okutma, adet: o.adet }, db), M.okutmaDegisti(7));
    assert.equal((await durum(m.personel, m, belge)).bilinmeyenler.length, 1);
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kod: "HIC-OKUTULMADI", urunId: urun }, db), M.beklemiyor);
  });

  test("düzeltmeden sonra gelen aynı kod kaybolmaz ve ürüne yazılmaz: yeniden bilinmeyen satır; ayrı düzeltilir, ayrı geri alınır", async () => {
    const { m, urun, belge } = await senaryo();
    const ilk = await duzelt(m.personel, belge, KOLI, urun);
    const r = await okut(m.mudur, belge, "telefon-2", olay(KOLI, 2, { bolumId: m.raflar[1] }));
    assert.deepEqual(r.sonuclar.map((x) => [x.durum, x.urunId]), [["yazildi", null]]);
    assert.deepEqual([(await durum(m.personel, m, belge)).urunler, (await durum(m.personel, m, belge)).bilinmeyenler], [[[urun, 10]], [[KOLI, 2]]]);
    await duzelt(m.personel, belge, KOLI, urun);
    assert.deepEqual((await durum(m.personel, m, belge)).duzeltmeler?.map((x) => x.adet), [7, 2]);
    await dz.barkodDuzeltmesiniGeriAl(m.personel, belge, { duzeltmeId: ilk.id, id: randomUUID() }, db);
    const x = await durum(m.personel, m, belge);
    assert.deepEqual([x.urunler, x.bilinmeyenler, x.duzeltmeler?.map((y) => y.adet)], [[[urun, 5]], [[KOLI, 7]], [2]]);
  });

  test("kod sonradan başka ürüne tanıtılır: düzeltilmiş okutma yerinde kalır; düzeltme geri alınınca okutma tanıtılan ürüne bağlanır", async () => {
    const { m, urun, belge } = await senaryo();
    const d = await duzelt(m.personel, belge, KOLI, urun);
    const yeni = await urunEkle(m.id, KOLI, { ad: "Kolinin ürünü" });
    assert.deepEqual((await durum(m.personel, m, belge)).urunler, [[urun, 10]]);
    await okut(m.personel, belge, "telefon-1", olay(KOLI, 1));
    assert.deepEqual((await durum(m.personel, m, belge)).urunler, [[urun, 10], [yeni, 1]], "yeni okutma kodun bugünkü ürününe");
    assert.deepEqual(await dz.barkodDuzeltmesiniGeriAl(m.personel, belge, { duzeltmeId: d.id, id: randomUUID() }, db), { kod: KOLI, adet: 7, eslesen: 7 });
    assert.deepEqual([(await durum(m.personel, m, belge)).urunler, (await durum(m.personel, m, belge)).bilinmeyenler], [[[urun, 3], [yeni, 8]], []]);
  });

  test("düzeltilmiş okutma telefondan geri alınır ve adedi düzeltilir: ürününde kalır, düzeltmesi geri alınınca onunla döner", async () => {
    const m = await magaza();
    const urun = await urunEkle(m.id, BARKOD);
    const belge = await malKabul(m);
    const [x, y, z] = [olay(KOLI, 4), olay(KOLI, 5), olay(KOLI, 6)];
    await okut(m.personel, belge, "telefon-1", x, y, z, olay(KOLI, -6, { geriAlinan: z.id }));
    const o = await dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kod: KOLI, urunId: urun }, db);
    assert.deepEqual([o.okutma, o.adet, o.once, o.sonra], [2, 9, 0, 9], "geri alınmış okutma sayılmaz");
    const d = await duzelt(m.personel, belge, KOLI, urun);
    // Düzeltmeyi bilmeyen telefon okutulan kodla geri alır
    const g = await okut(m.personel, belge, "telefon-1", olay(KOLI, -4, { geriAlinan: x.id }));
    assert.deepEqual([g.yazilan, g.sonuclar[0].urunId], [1, urun]);
    const an = new Date().toISOString();
    await b.adetDuzelt(m.personel, belge, { olayId: y.id, yeniAdet: 8, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: "telefon-1", zaman: an, gonderim: an }, db);
    assert.deepEqual([(await durum(m.personel, m, belge)).urunler, (await durum(m.personel, m, belge)).bilinmeyenler], [[[urun, 8]], []]);
    assert.ok((await okutmalar(belge)).every((r) => r.urunId === urun && r.duzeltmeId === d.id), "geri alma ve yeni adet de düzeltmenin");
    assert.equal((await durum(m.personel, m, belge)).duzeltmeler?.[0].adet, 8);
    assert.deepEqual(await dz.barkodDuzeltmesiniGeriAl(m.personel, belge, { duzeltmeId: d.id, id: randomUUID() }, db), { kod: KOLI, adet: 8, eslesen: 0 });
    assert.deepEqual([(await durum(m.personel, m, belge)).urunler, (await durum(m.personel, m, belge)).bilinmeyenler], [[], [[KOLI, 8]]]);
  });

  test("arşivdeki, metreyle satılan ve başka mağazanın ürünü, belge sınırını aşan adet reddedilir; nedeni aramada da yazar", async () => {
    const [m, obur] = [await magaza(), await magaza()];
    const belge = await malKabul(m);
    await okut(m.personel, belge, "telefon-1", olay(KOLI, 7));
    const arsiv = await urunEkle(m.id, BARKOD, { ad: "Eski ürün" });
    await k.urunArsivle(ana, m.id, arsiv, true, db);
    const metre = await urunEkle(m.id, "8680000000020", { ad: "Kumaş", satisBirimi: "metre" });
    const baska = await urunEkle(obur.id, "8680000000037");
    const dolu = await urunEkle(m.id, "8680000000044", { ad: "Dolu ürün" });
    await db.insert(s.magazaStokOkutmalari).values({ id: randomUUID(), belgeId: belge, urunId: dolu, barkod: "8680000000044", barkodNorm: "8680000000044", adet: SATIR_TOPLAM_EN_COK - 6, cihaz: "telefon-1", zaman: new Date(), istemciZamani: new Date() });
    for (const [urunId, cumle] of [[arsiv, M.arsivde], [metre, M.birim], [baska, M.urunYok], [999_999_999, M.urunYok], [dolu, M.cok(SATIR_TOPLAM_EN_COK)]] as const) {
      await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kod: KOLI, urunId }, db), cumle);
      await red(dz.barkoduDuzelt(m.personel, belge, { id: randomUUID(), kod: KOLI, urunId, okutma: 1, adet: 7 }, db), cumle);
    }
    const ara = async (x: string) => (await dz.duzeltmeUrunleri(m.personel, belge, x, db)).urunler.map((u) => [u.id, u.engel]);
    assert.deepEqual([(await dz.duzeltmeUrunleri(m.personel, belge, BARKOD, db)).kodla, (await dz.duzeltmeUrunleri(m.personel, belge, "kumaş", db)).kodla], [true, false]);
    assert.deepEqual(await ara(BARKOD), [[arsiv, "arsiv"]], "barkoduyla: arşivdeki de görünür, nedeni yazar");
    assert.deepEqual(await ara("kumaş"), [[metre, "birim"]], "adıyla");
    const acik = await urunEkle(m.id, "8680000000051", { ad: "Yeni eski ürün" });
    assert.deepEqual(await ara("eski"), [[acik, null], [arsiv, "arsiv"]], "adıyla aranan arşivdeki ürün de sonda, nedeniyle");
    assert.deepEqual(await ara("8680000000037"), [], "başka mağazanın ürünü çıkmaz");
    const kodlu = await urunEkle(m.id, null, { ad: "Tepsi", sku: "TEP-01" });
    assert.deepEqual(await ara("tep-01"), [[kodlu, null]], "stok koduyla");
    assert.deepEqual(Object.keys((await dz.duzeltmeUrunleri(m.personel, belge, "tep-01", db)).urunler[0]).sort(), ["ad", "barkod", "engel", "id", "nitelik", "sku"], "stok, fiyat ve maliyet yok");
    assert.deepEqual((await durum(m.personel, m, belge)).bilinmeyenler, [[KOLI, 7]], "hiçbiri yazmadı");
  });

  test("yetki: başka mağazanın personeli belgeyi bulamaz; şubesiz personel ve depo kapalıyken yazım durur", async () => {
    const { m, urun, belge } = await senaryo();
    const obur = await magaza();
    const istek = { id: randomUUID(), kod: KOLI, urunId: urun, okutma: 7, adet: 7 };
    await red(dz.barkoduDuzelt(obur.personel, belge, istek, db), b.BELGE_YOK);
    await red(dz.barkodDuzeltmesiniOnizle(obur.mudur, belge, istek, db), b.BELGE_YOK);
    await red(dz.duzeltmeUrunleri(obur.personel, belge, "Örnek", db), b.BELGE_YOK);
    await red(dz.barkoduDuzelt({ ...m.personel, branchId: null }, belge, istek, db), b.STOK_SUBESIZ);
    await db.update(s.branches).set({ features: MAGAZA.features.filter((x) => x !== "icdepo") }).where(eq(s.branches.id, m.id));
    await red(dz.barkoduDuzelt(m.personel, belge, istek, db), /.+/);
    await db.update(s.branches).set({ features: MAGAZA.features }).where(eq(s.branches.id, m.id));
    assert.equal((await dz.barkoduDuzelt(m.personel, belge, istek, db)).toplam, 10, "sayan yazar");
  });

  test("stok çıkışı ve depo transferi: bölümü yazılmış okutma bölümünde kalır; iptal edilen belgede düzeltme yok", async () => {
    const m = await magaza();
    const urun = await urunEkle(m.id, BARKOD);
    const transfer = (await b.belgeAc(m.personel, m.id, { tur: "transfer", depo: null, hedefDepo: m.depo }, db)).id;
    await okut(m.personel, transfer, "telefon-1", olay(KOLI, 3, { bolumId: m.raflar[0] }), olay(KOLI, 4, { bolumId: m.raflar[1] }), olay(KOLI, 2, { bolumId: null }));
    await duzelt(m.personel, transfer, KOLI, urun);
    const x = await durum(m.personel, m, transfer);
    assert.deepEqual([x.urunler, x.bolumler?.map((y) => [y.ad, y.urun, y.adet]), x.bolumsuz], [[[urun, 9]], [["Raf A1", 1, 3], ["Raf A2", 1, 4]], { urun: 1, adet: 2 }]);
    const cikis = (await b.belgeAc(m.mudur, m.id, { tur: "cikis", neden: "hasar" }, db)).id;
    await okut(m.personel, cikis, "telefon-1", olay(KOLI, 1));
    const d = await duzelt(m.personel, cikis, KOLI, urun);
    assert.deepEqual((await durum(m.personel, m, cikis)).urunler, [[urun, 1]]);
    await b.belgeyiIptalEt(m.mudur, cikis, "Yanlış açıldı", db);
    await red(dz.barkodDuzeltmesiniGeriAl(m.personel, cikis, { duzeltmeId: d.id, id: randomUUID() }, db), BELGE_KAPALI);
    // Belge kapandıktan sonra da ilk okutulan kod okunur
    assert.deepEqual((await dz.duzeltmeleriOku(m.personel, cikis, db)).map((y) => [y.kod, y.urunId, y.adet, y.kisi]), [[KOLI, urun, 1, m.personel.name]]);
    await red(dz.duzeltmeleriOku((await magaza()).mudur, cikis, db), b.BELGE_YOK);
  });

  test("sayım: düzeltme yalnız sayılırken; kasaya giden sayımda reddedilir, Saymaya devam deyince açılır", async () => {
    const m = await magaza();
    const urun = await urunEkle(m.id, BARKOD);
    const sayim = (await b.belgeAc(m.personel, m.id, { tur: "sayim", kapsam: "tam" }, db)).id;
    await okut(m.personel, sayim, "telefon-1", olay(BARKOD, 3), olay(KOLI, 7));
    await b.sayimiBitir(m.personel, sayim, db);
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, sayim, { kod: KOLI, urunId: urun }, db), BELGE_KAPALI);
    await b.saymayaDevam(m.mudur, sayim, db);
    await duzelt(m.personel, sayim, KOLI, urun);
    await b.sayimiBitir(m.personel, sayim, db);
    const satirlar = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, sayim));
    assert.deepEqual(satirlar.map((r) => [r.urunId, r.sayilan]), [[urun, 10]]);
  });

  test("bölüm sayımı: okutma bölümünde kalır; baştan sayılan ürüne ondan önce okutulmuş kod geçmez; baştan say düzeltilmiş okutmayı da geri alır", async () => {
    const m = await magaza();
    const urun = await urunEkle(m.id, BARKOD);
    const sayim = (await b.belgeAc(m.personel, m.id, { tur: "sayim", kapsam: "bolum", depo: m.depo, bolumler: m.raflar }, db)).id;
    await okut(m.personel, sayim, "telefon-1", olay(BARKOD, 3, { bolumId: m.raflar[0] }), olay(KOLI, 7, { bolumId: m.raflar[1] }), olay("KOLI-0002", 2, { bolumId: m.raflar[1] }));
    const d = await duzelt(m.personel, sayim, KOLI, urun);
    assert.deepEqual((await durum(m.personel, m, sayim)).bolumler?.map((x) => [x.ad, x.urun, x.adet]), [["Raf A1", 1, 3], ["Raf A2", 2, 9]]);

    // Yetkili ürünü baştan saydırır: düzeltilmiş okutma da geri alınır ve düzeltmesinin işaretini taşır
    const { surum } = await b.sayimiBitir(m.personel, sayim, db);
    await b.kasaSonucuYaz(m.id, { belge: sayim, surum, kasa: KASA, egitim: false, satirlar: [[urun, 0, 10, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    await bs.urunleriBastanSay(m.mudur, sayim, { surum: (await belgeOku(sayim)).surum, urunler: [urun] }, db);
    const geriAlmalar = (await okutmalar(sayim)).filter((x) => x.geriAlinan && x.barkod === KOLI);
    assert.deepEqual(geriAlmalar.map((x) => [x.adet, x.duzeltmeId]), [[-7, d.id]]);
    assert.equal((await durum(m.personel, m, sayim)).duzeltmeler, undefined, "adedi kalmayan düzeltme listede yok");

    // Baştan say denmeden önce okutulmuş öbür kod o ürüne geçseydi kendiliğinden geri alınır, adedi kaybolurdu
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, sayim, { kod: "KOLI-0002", urunId: urun }, db), M.bastanSayiliyor);
    await okut(m.personel, sayim, "telefon-1", olay("KOLI-0003", 4, { bolumId: m.raflar[0] }));
    assert.equal((await duzelt(m.personel, sayim, "KOLI-0003", urun)).toplam, 4, "sonradan okutulan geçer");
  });
});
