// Sayımda okutulduktan sonra tamamlanan mal belgesi (docs/MAGAZA-STOK.md › Sayımdan sonra tamamlanan belge) gerçek eylemlerle, gerçek
// Postgres'te; kasa zamanlı bir benzetimdir (tests/helpers/zamanli-kasa.ts). Saf eşi tests/sayim-belgeleri.test.ts.
// - kasa ürünün ilk okutma anındaki stoğu bekler ve farkı ekler: önce okutulan üründe çıkan mal ikinci kez düşerdi;
// - onaylayan, belgedeki malın sayılanların içinde olup olmadığını söyler; söylemeden onaylanmaz;
// - gelen mal, birden çok belge, satış, kasayı bekleyen, geri çekilen belge, yeniden hesap, deneme, bölümlü depo, önceki sayımları toplama.
//
// SAYIM_BELGELERI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sayim-belgeleri-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, test } from "node:test";

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import { gerekenIsaretler } from "../src/lib/perakende/onay-noktalari";
import * as s from "../src/server/db/schema";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.SAYIM_BELGELERI_TEST_DATABASE_URL;
const DB_NAME = `lm_sayim_belgeleri_${process.pid}`;
const KASA = "KASA-nairobi-S1";
const SUBE = "nairobi";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type DB = import("../src/server/db").DB;
type Rol = "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("sayımda okutulduktan sonra tamamlanan belge, veritabanında", { skip: !SERVER_URL && "SAYIM_BELGELERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let y: typeof import("../src/server/perakende/sayim-belgeleri");
  let tp: typeof import("../src/server/perakende/sayim-topla");
  let kasa: ZamanliKasa;
  const kisi = {} as Record<"mudur" | "personel", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "sayim-belgeleri-testi-icin-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values({ id: SUBE, name: "Nairobi", sortOrder: 4, ...MAGAZA });
    const u = async (name: string, email: string, role: Rol): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email, role, branchId: SUBE, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId: SUBE });
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff");
    b = await import("../src/server/perakende/stok-belgesi");
    y = await import("../src/server/perakende/sayim-belgeleri");
    tp = await import("../src/server/perakende/sayim-topla");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
    kasa = new ZamanliKasa(db, SUBE, KASA, { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // Düşen test açık sayım bırakır, şubede tek açık sayım olur: sonrakiler onun yüzünden düşmesin
  afterEach(async () => {
    kasa.egitim = false;
    const t = s.magazaStokBelgeleri;
    await db.update(t).set({ durum: "iptal" }).where(and(eq(t.branchId, SUBE), inArray(t.durum, ["sayiliyor", "kasada", "incelemede", "onaylandi"])));
  });

  // ---------------------------------------------------------------- Dünya

  type Yer = number | null;
  let sira = 0;
  /** Sanal gün: saat, testin başından yirmi saat önceden sayılır */
  const BAS = Math.floor(Date.now() / 1000) * 1000 - 20 * 3_600_000;
  const saat = (n: number) => new Date(BAS + Math.round(n * 3_600_000));
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const satirlarOku = (id: number) => db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId));
  const gecmis = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
  const depoAc = async () => (await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: `Depo ${++sira}` }).returning({ id: s.magazaDepolari.id }))[0].id;
  const urunAc = async (ek: Partial<typeof s.perakendeUrunler.$inferInsert> = {}) =>
    (await db.insert(s.perakendeUrunler).values({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `86${String(sira).padStart(11, "0")}`, fiyat: 1_000_00, ...ek }).returning({ id: s.perakendeUrunler.id }))[0].id;
  const okut = async (belge: number, l: readonly (readonly [urun: number, adet: number, an: number, bolum?: number])[], kim = kisi.personel) => {
    const olaylar = l.map(([urunId, adet, an, bolumId]) => ({ id: randomUUID(), zaman: saat(an).toISOString(), adet, urunId, ...(bolumId ? { bolumId } : {}) }));
    const r = await b.okutmalariYaz(kim, belge, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar }, db);
    assert.equal(r.yazilan, olaylar.length, JSON.stringify(r));
  };
  const erkenAc = (id: number) => db.update(s.magazaStokBelgeleri).set({ acildiAt: saat(2) }).where(eq(s.magazaStokBelgeleri.id, id));
  type Ac = Parameters<typeof b.belgeAc>[2];
  /** `an` saatinde tamamlanmış, kasanın henüz uygulamadığı mal belgesi */
  const belgesi = async (ac: Record<string, unknown>, l: readonly (readonly [urun: number, adet: number, bolum?: number])[], an: number) => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, ac as Ac, db);
    await erkenAc(id);
    await okut(id, l.map(([u, n, bolum]) => [u, n, an, bolum] as const), kisi.mudur);
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, l.map(([u]) => u));
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: saat(an) }).where(eq(s.magazaStokBelgeleri.id, id));
    return id;
  };
  const uygulanan = async (...a: Parameters<typeof belgesi>) => {
    const id = await belgesi(...a);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  const transfer = (kaynak: Yer, hedef: Yer) => ({ tur: "transfer", ...(kaynak === null ? {} : { depo: kaynak }), ...(hedef === null ? {} : { hedefDepo: hedef }) });
  const malKabul = (depo: Yer = null) => ({ tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", ...(depo === null ? {} : { depo }) });
  const sayimAc = async (depo: Yer = null) => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam", ...(depo === null ? {} : { depo }) } as Ac, db);
    await erkenAc(id);
    return id;
  };
  const bitir = async (id: number) => {
    await b.sayimiBitir(kisi.personel, id, db);
    await kasa.sonuc(id);
  };
  const rakam = async (id: number) => (await satirlarOku(id)).filter((x) => !x.sayilmadi).map((x) => [x.sayilan, x.beklenen, x.fark]);

  const sorular = async (id: number) => (await b.farkListesi(kisi.mudur, id, SUBE, {}, db)).noktalar?.sonraki ?? [];
  const yanitla = async (id: number, belge: number, icinde: boolean) => y.sayimBelgesiniYanitla(kisi.mudur, id, { belge, icinde, surum: (await belgeOku(id)).surum }, db);
  const onayla = async (id: number, karar: "degistirme" | "sifirla" = "degistirme") =>
    b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: karar, surum: (await belgeOku(id)).surum, bakilan: gerekenIsaretler((await b.farkListesi(kisi.mudur, id, SUBE, {}, db)).noktalar, karar) }, db);
  const uygulat = async (id: number) => {
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
  };
  const red = (p: Promise<unknown>, cumle: string) => assert.rejects(p, (e: Error) => (assert.deepEqual([e.constructor.name, e.message], ["UserError", cumle], e.stack), true));
  const H = magazaHata.tr.belge;

  /** Üç ürün: ikisi transferden önce, biri sonra okutuldu. Kasa ilk ikisinde eski stoğu bekler */
  const transferliSayim = async () => {
    const depo = await depoAc();
    const [once1, once2, sonra] = [await urunAc(), await urunAc(), await urunAc()];
    for (const [u, n] of [[once1, 18], [once2, 15], [sonra, 7]]) kasa.oyna(null, u, saat(1).getTime(), n);
    const id = await sayimAc();
    await okut(id, [[once1, 30, 3], [once2, 30, 3.1]]);
    const belge = await uygulanan(transfer(null, depo), [[once1, 18], [once2, 15], [sonra, 7]], 5);
    await okut(id, [[sonra, 12, 6]]);
    await bitir(id);
    const stoklar = () => [once1, once2, sonra].map((u) => [kasa.stok(null, u), kasa.stok(depo, u)]);
    return { depo, urunler: [once1, once2, sonra] as const, id, belge, stoklar };
  };

  test("transferden önce okutulan üründe kasa eski stoğu bekler, sonra okutulanda beklemez; yanıtsız onaylanmaz", async () => {
    const { id, belge, urunler } = await transferliSayim();
    assert.deepEqual(await rakam(id), [[30, 18, 12], [30, 15, 15], [12, 0, 12]]);
    const [x, ...baska] = await sorular(id);
    assert.deepEqual([baska.length, x.id, x.tur, x.giris, x.urun, x.adet, x.icinde], [0, belge, "transfer", false, 2, 33, null]);
    assert.deepEqual(x.ornekler.map((o) => [o.sayilan, o.adet, o.icindeyse, o.disindaysa]), [[30, 18, 12, 30], [30, 15, 15, 30]]);
    await red(onayla(id), H.onay.belgeYaniti);
    assert.equal((await belgeOku(id)).durum, "incelemede");
    assert.equal(urunler.length, 3);
  });

  test("mal sayılırken orada değildiyse sayılan adet kalır, transfer ikinci kez düşmez", async () => {
    const { id, belge, stoklar } = await transferliSayim();
    const { surum } = await belgeOku(id);
    const r = await yanitla(id, belge, false);
    assert.ok(r.surum > surum, "yeni sürüm");
    assert.deepEqual(await rakam(id), [[30, 0, 30], [30, 0, 30], [12, 0, 12]]);
    const kayit = await gecmis();
    assert.deepEqual([kayit.action, kayit.detail], ["Sayımda belge yanıtlandı", `Sayım #${id}: Depo transferi #${belge} ile çıkan 2 ürün (33 adet) sayılan adetlerin içinde değil; beklenen bu belgeyle düzeltildi`]);
    assert.equal((await b.farkListesi(kisi.mudur, id, SUBE, {}, db)).ozet.fazla, 72);
    await uygulat(id);
    assert.deepEqual(stoklar(), [[30, 18], [30, 15], [12, 7]]);
    // Fark = sayılan − beklenen uygulanmış sayımda da tutar (kaçak raporu, fark listesi)
    assert.deepEqual(await rakam(id), [[30, 0, 30], [30, 0, 30], [12, 0, 12]]);
  });

  test("mal sayılıp sonra çıktıysa kasa kendisi düşer; yanıt onaya kadar değişir", async () => {
    const { id, belge, stoklar } = await transferliSayim();
    await yanitla(id, belge, false);
    await yanitla(id, belge, true);
    assert.deepEqual(await rakam(id), [[30, 18, 12], [30, 15, 15], [12, 0, 12]]);
    assert.equal((await sorular(id))[0].icinde, true);
    await uygulat(id);
    assert.deepEqual(stoklar(), [[12, 18], [15, 15], [12, 7]]);
  });

  test("eski ekranın onayı ve yanıtı geçmez; personel yanıtlayamaz; sorulmayan belge reddedilir", async () => {
    const { id, belge } = await transferliSayim();
    const { surum } = await belgeOku(id);
    await yanitla(id, belge, false);
    await red(b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum, bakilan: [] }, db), H.degisti);
    await red(y.sayimBelgesiniYanitla(kisi.mudur, id, { belge, icinde: true, surum }, db), H.degisti);
    await red(y.sayimBelgesiniYanitla(kisi.personel, id, { belge, icinde: true }, db), H.onayYok);
    await red(yanitla(id, id, true), H.degisti);
    assert.deepEqual((await rakam(id))[0], [30, 0, 30]);
  });

  test("gelen mal: sayılanların içindeyse üstüne eklenmez, sonra geldiyse eklenir", async () => {
    for (const [icinde, kalan] of [[true, 20], [false, 32]] as const) {
      const urun = await urunAc();
      kasa.oyna(null, urun, saat(1).getTime(), 5);
      const id = await sayimAc();
      await okut(id, [[urun, 20, 3]]);
      const belge = await uygulanan(malKabul(), [[urun, 12]], 4);
      await bitir(id);
      assert.deepEqual((await sorular(id)).map((x) => [x.giris, x.adet, x.ornekler[0].icindeyse, x.ornekler[0].disindaysa]), [[true, 12, 20, 32]]);
      await yanitla(id, belge, icinde);
      await uygulat(id);
      assert.equal(kasa.stok(null, urun), kalan, String(icinde));
    }
  });

  test("önce satılıp sonra belgesi tamamlanan mal: kasaya eksi adet gitmez, ürün sayımın dışında kalır ya da tutar", async () => {
    // Stok 0; gelen 18 adet belge tamamlanmadan rafa kondu, 5'i satıldı, 13'ü sayıldı: kasa −5 bekler
    const [tutan, tutmayan, dolgu] = [await urunAc(), await urunAc(), await urunAc()];
    for (const u of [tutan, tutmayan]) kasa.oyna(null, u, saat(2.5).getTime(), -5);
    const id = await sayimAc();
    await okut(id, [[tutan, 13, 3], [tutmayan, 12, 3.1], [dolgu, 1, 3.2]]);
    const belge = await uygulanan(malKabul(), [[tutan, 18], [tutmayan, 18]], 4);
    await bitir(id);
    assert.deepEqual(await rakam(id), [[13, -5, 18], [12, -5, 17], [1, 0, 1]]);
    await yanitla(id, belge, true);
    const { noktalar } = await b.farkListesi(kisi.mudur, id, SUBE, {}, db);
    assert.deepEqual([noktalar?.karisik, noktalar?.sonraki?.[0].icinde], [{ urun: 1 }, true]);
    const { c } = await (await onayla(id), kasa.cikti(id));
    assert.deepEqual(c.satirlar.map((x) => [x[0], x[3]]), [[dolgu, 1]]);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.deepEqual([tutan, tutmayan].map((u) => kasa.stok(null, u)), [13, 13]);
  });

  test("satış ve birden çok belge: her belge kendi yanıtıyla", async () => {
    const depo = await depoAc();
    const urun = await urunAc();
    kasa.oyna(null, urun, saat(1).getTime(), 40);
    const id = await sayimAc();
    await okut(id, [[urun, 25, 3]]);
    const onceden = await uygulanan(transfer(null, depo), [[urun, 10]], 4);
    kasa.oyna(null, urun, saat(4.5).getTime(), -2);
    const sonradan = await uygulanan({ tur: "cikis", neden: "hasar" }, [[urun, 3]], 5);
    await bitir(id);
    assert.deepEqual((await sorular(id)).map((x) => x.id), [onceden, sonradan]);
    await yanitla(id, onceden, false);
    await red(onayla(id), H.onay.belgeYaniti);
    await yanitla(id, sonradan, true);
    assert.deepEqual(await rakam(id), [[25, 30, -5]]);
    await uygulat(id);
    // 25 sayıldı, sonra 2 satıldı ve 3 hasarlı çıktı; transfer sayımdan önceydi
    assert.deepEqual([kasa.stok(null, urun), kasa.stok(depo, urun)], [20, 10]);
  });

  test("kasayı bekleyen belge de sorulur; bitişten sonraki belge onayda sorulur", async () => {
    const depo = await depoAc();
    const urun = await urunAc();
    kasa.oyna(null, urun, saat(1).getTime(), 9);
    const id = await sayimAc();
    await okut(id, [[urun, 9, 3]]);
    await bitir(id);
    assert.deepEqual(await sorular(id), []);
    const belge = await belgesi(transfer(null, depo), [[urun, 4]], 5);
    await red(onayla(id), H.onay.belgeYaniti);
    await yanitla(id, belge, false);
    // Sayının doğru kalması belgenin kasada uygulanmasına bağlı: kasa uygulayana dek onaylanmaz, yanıt durur
    assert.deepEqual((await sorular(id)).map((x) => [x.icinde, x.bekliyor]), [[false, true]]);
    await red(onayla(id), H.onay.belgeKasada);
    assert.equal(await kasa.uygula(belge), "uygulandi");
    assert.deepEqual((await sorular(id)).map((x) => [x.icinde, x.bekliyor]), [[false, undefined]]);
    await uygulat(id);
    assert.deepEqual([kasa.stok(null, urun), kasa.stok(depo, urun)], [9, 4]);
  });

  test("kasanın bugünkü davranışını seçen yanıt belgeyi beklemez: belge geri çekilse de sayılan adet kalır", async () => {
    const depo = await depoAc();
    for (const [mal, stok, cekilen, uygulanan_] of [["cikan", 9, 11, 7], ["gelen", 9, 11, 15]] as const) {
      for (const cek of [true, false]) {
        const urun = await urunAc();
        kasa.oyna(null, urun, saat(1).getTime(), stok);
        const id = await sayimAc();
        await okut(id, [[urun, 11, 3]]);
        await bitir(id);
        const belge = await belgesi(mal === "cikan" ? transfer(null, depo) : malKabul(), [[urun, 4]], 5);
        await yanitla(id, belge, mal === "cikan");
        await onayla(id);
        if (cek) await b.belgeyiGeriCek(kisi.mudur, belge, "Yanlış fiş", db);
        else assert.equal(await kasa.uygula(belge), "uygulandi");
        assert.equal(await kasa.uygula(id), "uygulandi");
        assert.equal(kasa.stok(null, urun), cek ? cekilen : uygulanan_, `${mal} ${cek}`);
      }
    }
  });

  test("kasa belgeyi uyguladı ama ürünün satırını yazmadı: yanıt düşer, sayılan adet kalır", async () => {
    const depo = await depoAc();
    const [urun, diger] = [await urunAc(), await urunAc()];
    kasa.oyna(null, urun, saat(1).getTime(), 18);
    kasa.oyna(null, diger, saat(1).getTime(), 9);
    const id = await sayimAc();
    await okut(id, [[urun, 30, 3]]);
    await bitir(id);
    const belge = await belgesi(transfer(null, depo), [[urun, 18], [diger, 2]], 5);
    await yanitla(id, belge, false);
    await red(onayla(id), H.onay.belgeKasada);
    assert.equal(await kasa.uygula(belge, { uygulanmayan: [[urun, "hizmet"]] }), "uygulandi");
    await red(onayla(id), H.degisti);
    assert.deepEqual([await sorular(id), await rakam(id)], [[], [[30, 18, 12]]]);
    await uygulat(id);
    assert.equal(kasa.stok(null, urun), 30);
  });

  test("onay sürerken tamamlanan belge atlanmaz: onay onu bekler ve sorar", async () => {
    const depo = await depoAc();
    const urun = await urunAc();
    kasa.oyna(null, urun, saat(1).getTime(), 18);
    const id = await sayimAc();
    await okut(id, [[urun, 30, 3]]);
    await bitir(id);
    const { id: belge } = await b.belgeAc(kisi.mudur, SUBE, transfer(null, depo) as Ac, db);
    await erkenAc(belge);
    await okut(belge, [[urun, 18, 5]], kisi.mudur);
    const [yazildi, birak] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    // Tamamlama yazdı, işlemi henüz kapanmadı
    const tamamlama = db.transaction(async (tx) => {
      await b.belgeyiTamamla(kisi.mudur, belge, tx as unknown as DB, null, null, [urun]);
      yazildi.resolve();
      await birak.promise;
    });
    await yazildi.promise;
    const onay = onayla(id).then(() => "onaylandı", (e: Error) => e.message);
    await new Promise((r) => setTimeout(r, 300));
    birak.resolve();
    await tamamlama;
    assert.equal(await onay, H.onay.belgeYaniti);
    assert.equal((await belgeOku(id)).durum, "incelemede");
  });

  describe("Sıfırla ve bitişten sonra çıkan mal", () => {
    /** Sayımda bulunmayan ürün: bitişte 10 bekleniyor, sonra belgelerle gelir ve gider */
    const bulunmayan = async (belgeler: readonly (readonly [adet: number, an: number])[], stok = 10) => {
      kasa.hareketler = [];
      const depo = await depoAc();
      const [sayilan, giden] = [await urunAc(), await urunAc()];
      kasa.oyna(null, sayilan, saat(1).getTime(), 3);
      if (stok) kasa.oyna(null, giden, saat(1).getTime(), stok);
      const id = await sayimAc();
      await okut(id, [[sayilan, 3, 3]]);
      await b.sayimiBitir(kisi.personel, id, db);
      await db.update(s.magazaStokBelgeleri).set({ bittiAt: saat(4) }).where(eq(s.magazaStokBelgeleri.id, id));
      await kasa.sonuc(id);
      const acilan: number[] = [];
      for (const [adet, an] of belgeler) acilan.push(await uygulanan(adet < 0 ? transfer(null, depo) : malKabul(), [[giden, Math.abs(adet)]], an));
      return { id, giden, sayilan, depo, belgeler: acilan };
    };

    test("bitişten sonra çıkan mal iki kez düşmez, sonra gelen kalır; hiçbir hâlde eksiye inmez", async () => {
      for (const [belgeler, kalan] of [
        [[[-10, 5]], 0],
        [[[-4, 5]], 0],
        [[[-4, 5], [-3, 6]], 0],
        [[[-4, 5], [6, 6]], 6],
        [[[10, 5], [-4, 6]], 6],
        [[[2, 5], [-5, 6]], 0],
        [[], 0],
        [[[7, 5]], 7],
      ] as const) {
        const { id, giden, sayilan } = await bulunmayan(belgeler);
        await onayla(id, "sifirla");
        assert.equal(await kasa.uygula(id), "uygulandi", JSON.stringify(belgeler));
        assert.deepEqual([kasa.stok(null, giden), kasa.stok(null, sayilan)], [kalan, 3], JSON.stringify(belgeler));
      }
    });

    test("çıkan adet kayıp sayılmaz: nokta, özet, satır ve kasaya giden belge aynı adedi söyler", async () => {
      const { id, giden } = await bulunmayan([[-4, 5]]);
      const f = await b.farkListesi(kisi.mudur, id, SUBE, {}, db);
      assert.deepEqual([f.noktalar?.sifirla?.urun, f.noktalar?.sifirla?.adet, f.ozet.sayilmayanBeklenen], [1, 6, 6]);
      await onayla(id, "sifirla");
      assert.deepEqual((await satirlarOku(id)).filter((x) => x.sayilmadi).map((x) => [x.urunId, x.sayilan, x.beklenen, x.fark]), [[giden, 0, 10, -6]]);
      const { c } = await kasa.cikti(id);
      assert.deepEqual([c.satirlar.filter((x) => x[0] === giden).map((x) => x.slice(3)), c.sifirla], [[[4, saat(4).getTime(), -6]], []]);
      assert.equal(await kasa.uygula(id), "uygulandi");
      const { ayOf, magazaKacakOku } = await import("../src/server/perakende/kacak");
      // Sayım on altı saat önce bitti: ayın ilk gününde önceki ayın raporundadır
      const { rapor } = await magazaKacakOku(SUBE, ayOf(saat(4), "Africa/Nairobi"), new Date(), db);
      assert.deepEqual(rapor!.satirlar.filter((x) => x.urunId === giden).map((x) => [x.beklenen, x.sayilan, x.fark, x.sifirlandi]), [[6, 0, -6, true]]);
    });

    test("Değiştirme'de satır ve belge bugünkü gibi", async () => {
      const { id, giden } = await bulunmayan([[-4, 5]]);
      await onayla(id);
      assert.deepEqual((await satirlarOku(id)).filter((x) => x.sayilmadi).map((x) => [x.beklenen, x.fark]), [[10, -10]]);
      assert.equal((await kasa.cikti(id)).c.sifirla, undefined);
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.equal(kasa.stok(null, giden), 6);
    });

    test("kasa çıkışı henüz uygulamadıysa Sıfırla beklenir, Değiştirme beklenmez", async () => {
      const { id, giden, depo } = await bulunmayan([]);
      const belge = await belgesi(transfer(null, depo), [[giden, 10]], 5);
      await red(onayla(id, "sifirla"), H.onay.belgeKasada);
      assert.equal(await kasa.uygula(belge), "uygulandi");
      await onayla(id, "sifirla");
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.equal(kasa.stok(null, giden), 0);
    });
  });

  test("yanıtlanan belge geri çekilirse rakam kasanınkine döner, onay yeniden ister", async () => {
    const depo = await depoAc();
    const urun = await urunAc();
    kasa.oyna(null, urun, saat(1).getTime(), 9);
    const id = await sayimAc();
    await okut(id, [[urun, 11, 3]]);
    await bitir(id);
    const belge = await belgesi(transfer(null, depo), [[urun, 4]], 5);
    await yanitla(id, belge, false);
    assert.deepEqual(await rakam(id), [[11, 5, 6]]);
    await b.belgeyiGeriCek(kisi.mudur, belge, "Yanlış depo seçildi", db);
    await red(onayla(id), H.degisti);
    assert.deepEqual([await rakam(id), (await gecmis()).action, (await belgeOku(id)).durum], [[[11, 9, 2]], "Sayımda belge yanıtı düştü", "incelemede"]);
    await uygulat(id);
    assert.equal(kasa.stok(null, urun), 11);
  });

  test("kasa yeniden hesaplatırsa ve sayım yeniden açılırsa yanıt silinir, yeniden sorulur", async () => {
    const { id, belge, urunler, stoklar } = await transferliSayim();
    await yanitla(id, belge, false);
    await onayla(id);
    // Kasaya geç ulaşan satış: beklenen adet değişti
    kasa.oyna(null, urunler[0], saat(2).getTime(), -1);
    assert.equal(await kasa.uygula(id), "yeniden_hesap");
    assert.deepEqual((await satirlarOku(id)).map((x) => x.bolumHesabi), [null, null, null]);
    await kasa.sonuc(id);
    assert.equal((await sorular(id))[0].icinde, null);
    await yanitla(id, belge, false);
    await uygulat(id);
    assert.deepEqual(stoklar(), [[30, 18], [30, 15], [12, 7]]);
  });

  test("deneme kipinin sayımı yalnız denemenin belgelerini, gerçek sayım yalnız gerçekleri sorar", async () => {
    const depo = await depoAc();
    const [urun, dolgu] = [await urunAc(), await urunAc()];
    kasa.oyna(null, urun, saat(1).getTime(), 8);
    const id = await sayimAc();
    await okut(id, [[urun, 8, 3], [dolgu, 1, 3]]);
    kasa.egitim = true;
    const deneme = await uygulanan(transfer(null, depo), [[urun, 2]], 4);
    kasa.egitim = false;
    await bitir(id);
    assert.deepEqual(await sorular(id), []);
    await b.belgeyiIptalEt(kisi.mudur, id, "Deneme için", db);
    kasa.egitim = true;
    const ikinci = await sayimAc();
    await okut(ikinci, [[urun, 8, 3.5], [dolgu, 1, 3.5]]);
    await bitir(ikinci);
    assert.deepEqual((await sorular(ikinci)).map((x) => x.id), [deneme]);
  });

  test("Sıfırla bölümlü depoda sayımdan sonra başka bölüme gelen malı silmez: çıkan mal kendi bölümünden sayılır", async () => {
    // [belgeler (bölüm sırası, işaretli adet), depoda kalan, bölümlerde kalan]; bitişte 1. bölümde 6 bekleniyor, bulunamadı
    for (const [belgeler, kalan, bolumler] of [
      [[[1, 4], [0, -5]], 4, [0, 4]],
      [[[0, 4], [0, -5]], 0, [0, 0]],
      [[[1, 4], [0, -5], [1, -3]], 1, [0, 1]],
      // Bölümü söylenmeyen çıkış yeni gelenden de olabilir: bütün depoya bakılır
      [[[1, 4], [null, -4]], 0, null],
    ] as const) {
      kasa.hareketler = [];
      const depo = await depoAc();
      const bol = await db.insert(s.magazaDepoBolumleri).values(["1. bölüm", "2. bölüm"].map((ad) => ({ branchId: SUBE, depoId: depo, ad }))).returning({ id: s.magazaDepoBolumleri.id });
      const [sayilan, urun] = [await urunAc(), await urunAc()];
      kasa.oyna(depo, sayilan, saat(1).getTime(), 3);
      kasa.oyna(depo, urun, saat(1).getTime(), 6);
      await db.insert(s.magazaStokBolumHareketleri).values({ branchId: SUBE, bolumId: bol[0].id, urunId: urun, islemId: randomUUID(), miktar: 6, an: saat(1) });
      await kasa.ozet();
      const id = await sayimAc(depo);
      await okut(id, [[sayilan, 3, 3, bol[0].id]]);
      await b.sayimiBitir(kisi.personel, id, db);
      await db.update(s.magazaStokBelgeleri).set({ bittiAt: saat(4) }).where(eq(s.magazaStokBelgeleri.id, id));
      await kasa.sonuc(id);
      let an = 5;
      for (const [bolum, adet] of belgeler) await uygulanan(adet < 0 ? transfer(depo, null) : malKabul(depo), [[urun, Math.abs(adet), ...(bolum === null ? [] : [bol[bolum].id])] as never], an++);
      await onayla(id, "sifirla");
      assert.equal(await kasa.uygula(id), "uygulandi", JSON.stringify(belgeler));
      assert.equal(kasa.stok(depo, urun), kalan, JSON.stringify(belgeler));
      if (!bolumler) continue;
      const l = await db.select({ bolum: s.magazaStokBolumHareketleri.bolumId, n: sql<number>`sum(${s.magazaStokBolumHareketleri.miktar})::int` }).from(s.magazaStokBolumHareketleri).where(eq(s.magazaStokBolumHareketleri.urunId, urun)).groupBy(s.magazaStokBolumHareketleri.bolumId);
      assert.deepEqual(bol.map((x) => l.find((y) => y.bolum === x.id)?.n ?? 0), bolumler, JSON.stringify(belgeler));
    }
  });

  test("Sıfırla, çıkanın bölümü tahminse bölüm bölüm hesaplamaz: çıkış kasaya girişten önce uygulandıysa olmayan mal bırakılmaz", async () => {
    // Bitişte 1. bölümde 4 bekleniyor, bulunamadı; sonra 2. bölüme gelen 3 adet yine çıktı. Kasa önce çıkışı uygular: 2. bölüm o an boştur
    for (const soylenen of [true, false]) {
      kasa.hareketler = [];
      const depo = await depoAc();
      const [bir, iki] = (await db.insert(s.magazaDepoBolumleri).values(["1. bölüm", "2. bölüm"].map((ad) => ({ branchId: SUBE, depoId: depo, ad }))).returning({ id: s.magazaDepoBolumleri.id })).map((x) => x.id);
      const [sayilan, urun] = [await urunAc(), await urunAc()];
      kasa.oyna(depo, sayilan, saat(1).getTime(), 3);
      kasa.oyna(depo, urun, saat(1).getTime(), 4);
      await db.insert(s.magazaStokBolumHareketleri).values({ branchId: SUBE, bolumId: bir, urunId: urun, islemId: randomUUID(), miktar: 4, an: saat(1) });
      await kasa.ozet();
      const id = await sayimAc(depo);
      await okut(id, [[sayilan, 3, 3, bir]]);
      await b.sayimiBitir(kisi.personel, id, db);
      await db.update(s.magazaStokBelgeleri).set({ bittiAt: saat(4) }).where(eq(s.magazaStokBelgeleri.id, id));
      await kasa.sonuc(id);
      const giris = await belgesi(malKabul(depo), [[urun, 3, iki]], 5);
      await uygulanan(transfer(depo, null), [soylenen ? [urun, 3, iki] : [urun, 3]], 6);
      assert.equal(await kasa.uygula(giris), "uygulandi");
      await onayla(id, "sifirla");
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.equal(kasa.stok(depo, urun), 0, `bölümü söylenen çıkış: ${soylenen}`);
    }
  });

  test("bölümlü depoda, bitişten sonra tamamlanan ama sayılırken çoktan çıkmış mal: bölümler de sayılan adette kalır", async () => {
    const depo = await depoAc();
    const [raf] = await db.insert(s.magazaDepoBolumleri).values({ branchId: SUBE, depoId: depo, ad: "Raf A" }).returning({ id: s.magazaDepoBolumleri.id });
    const urun = await urunAc();
    kasa.oyna(depo, urun, saat(1).getTime(), 18);
    await db.insert(s.magazaStokBolumHareketleri).values({ branchId: SUBE, bolumId: raf.id, urunId: urun, islemId: randomUUID(), miktar: 18, an: saat(1) });
    await kasa.ozet();
    const id = await sayimAc(depo);
    await okut(id, [[urun, 30, 3, raf.id]]);
    await bitir(id);
    // Bitişten sonra: sayım sürerken tamamlanana tam-sayim.ts bakar
    await db.update(s.magazaStokBelgeleri).set({ bittiAt: saat(4) }).where(eq(s.magazaStokBelgeleri.id, id));
    const belge = await uygulanan(transfer(depo, null), [[urun, 18, raf.id]], 5);
    await yanitla(id, belge, false);
    await uygulat(id);
    const [{ n }] = await db.select({ n: sql<number>`sum(${s.magazaStokBolumHareketleri.miktar})::int` }).from(s.magazaStokBolumHareketleri).where(eq(s.magazaStokBolumHareketleri.urunId, urun));
    assert.deepEqual([kasa.stok(depo, urun), n], [30, 30]);
  });

  test("önceki sayımların toplaması yanıtlı sayımı o belgeden sonrası gibi okur: mal ikinci kez düşmez, ikinci kez eklenmez", async () => {
    const { id, belge, urunler, stoklar } = await transferliSayim();
    await yanitla(id, belge, false);
    await uygulat(id);
    // Aynı yerin başka bir köşesi: 4 adet daha
    const ikinci = await sayimAc();
    await okut(ikinci, [[urunler[0], 4, 8]]);
    await bitir(ikinci);
    await uygulat(ikinci);
    assert.deepEqual(stoklar()[0], [4, 18]);
    await kasa.ozet();
    const plan = await tp.toplamaOnizle(kisi.mudur, SUBE, null, { secilen: [{ belge: id, ad: "Köşe" }, { belge: ikinci, ad: "Vitrin" }] }, db);
    // 30 + 4 adet, transferle çıkan 18 düşmeden; yalnız sayımda duranlar değişmez
    assert.deepEqual(plan.satirlar.map((x) => [x.urunId, x.bolumler.map((z) => z[1]), x.fark, x.enCokFark]).sort((x, z) => Number(x[0]) - Number(z[0])), [[urunler[0], [30, 4], 30, 30], [urunler[1], [30], 0, 0], [urunler[2], [12], 0, 0]]);
  });

  test("önceki sayımda da bulunan ürün: toplama transferi bir kez düşer, deponun stoğuna dokunmaz; yanıt ne olursa olsun", async () => {
    for (const icinde of [false, true]) {
      const depo = await depoAc();
      const [urun, dolgu] = [await urunAc(), await urunAc()];
      const ilk = await sayimAc();
      await okut(ilk, [[urun, 18, 2]]);
      await bitir(ilk);
      await uygulat(ilk);
      const iki = await sayimAc();
      await okut(iki, [[urun, 30, 3], [dolgu, 1, 3]]);
      const belge = await uygulanan(transfer(null, depo), [[urun, 18]], 5);
      await bitir(iki);
      await yanitla(iki, belge, icinde);
      await uygulat(iki);
      assert.deepEqual([kasa.stok(null, urun), kasa.stok(depo, urun)], [icinde ? 12 : 30, 18]);
      const girdi = { secilen: [{ belge: ilk, ad: `Köşe ${depo}` }, { belge: iki, ad: `Vitrin ${depo}` }] };
      await kasa.ozet();
      const o = await tp.toplamaOnizle(kisi.mudur, SUBE, null, girdi, db);
      // 18 + 30 bulundu, 18'i depoya gitti
      assert.deepEqual(o.satirlar.filter((x) => x.urunId === urun).map((x) => [x.bolumler.map((z) => z[1]), x.toplam, x.fark]), [[[18, 30], 30, icinde ? 18 : 0]], String(icinde));
      const { id } = await tp.toplamayiYaz(kisi.mudur, SUBE, null, girdi, o.oz, db);
      await kasa.sonuc(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.deepEqual([kasa.stok(null, urun), kasa.stok(depo, urun)], [30, 18]);
    }
  });
});
