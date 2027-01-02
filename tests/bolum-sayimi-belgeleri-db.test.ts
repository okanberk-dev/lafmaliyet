// Bölüm sayımında okutulduktan sonra tamamlanan mal belgesi (docs/MAGAZA-STOK.md › Sayımdan sonra tamamlanan belge) gerçek
// eylemlerle, gerçek Postgres'te; kasa zamanlı bir benzetimdir (tests/helpers/zamanli-kasa.ts). Düz sayımın eşi
// tests/sayim-belgeleri-db.test.ts, saf eşi tests/bolum-sayimi-belgeleri.test.ts.
// - mal sayılmadan yer değiştirmiş, belgesi sayımdan sonra tamamlanmışsa kasa onu ikinci kez işlerdi;
// - onaylayan, belgedeki malın sayılanların içinde olup olmadığını söyler; söylemeden onaylanmaz.
//
// BOLUM_SAYIMI_BELGELERI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda
// kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/bolum-sayimi-belgeleri-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, test } from "node:test";

import { and, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { bolumOnayBulgulari, onayEngeli, onayiHesapla, type BolumOnayCevaplari } from "../src/lib/perakende/bolum-onayi";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.BOLUM_SAYIMI_BELGELERI_TEST_DATABASE_URL;
const DB_NAME = `lm_bolum_sayimi_belgeleri_${process.pid}`;
const SUBE = "nairobi";
const KASA = "KASA-nairobi-S1";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

const H = magazaHata.tr.belge;

type DB = import("../src/server/db").DB;
type Rol = "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
type Yer = number | null;

describe("bölüm sayımında okutulduktan sonra tamamlanan belge, veritabanında", { skip: !SERVER_URL && "BOLUM_SAYIMI_BELGELERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let bs: typeof import("../src/server/perakende/bolum-sayimi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let sb: typeof import("../src/server/perakende/sayim-belgeleri");
  let tp: typeof import("../src/server/perakende/sayim-topla");
  let kasa: ZamanliKasa;
  const kisi = {} as Record<"mudur" | "personel", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "bolum-sayimi-belgeleri-icin-otuz-iki-karakterlik-anahtar" });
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
    bs = await import("../src/server/perakende/bolum-sayimi");
    y = await import("../src/server/perakende/depo-bolumu");
    sb = await import("../src/server/perakende/sayim-belgeleri");
    tp = await import("../src/server/perakende/sayim-topla");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
    kasa = new ZamanliKasa(db, SUBE, KASA, { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // Düşen test açık sayım bırakır, yerde tek açık sayım olur: sonrakiler onun yüzünden düşmesin
  afterEach(async () => {
    const t = s.magazaStokBelgeleri;
    await db.update(t).set({ durum: "iptal" }).where(and(eq(t.branchId, SUBE), inArray(t.durum, ["sayiliyor", "kasada", "incelemede", "onaylandi"])));
  });

  // ---------------------------------------------------------------- Dünya

  let sira = 0;
  /** Sanal saat: testin başından yirmi saat önce, dakikayla */
  const BAS = Math.floor(Date.now() / 1000) * 1000 - 20 * 3_600_000;
  const dk = (n: number) => new Date(BAS + Math.round(n * 60_000));
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const depoAc = async () => (await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: `Depo ${++sira}` }).returning({ id: s.magazaDepolari.id }))[0].id;
  const urunAc = async (ek: Partial<typeof s.perakendeUrunler.$inferInsert> = {}) =>
    (await db.insert(s.perakendeUrunler).values({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `86${String(sira).padStart(11, "0")}`, fiyat: 1_000_00, ...ek }).returning({ id: s.perakendeUrunler.id }))[0].id;
  const bolumAc = async (yer: Yer, ad = "Raf") => (await y.bolumKaydet(kisi.mudur, SUBE, yer, { ad: `${ad} ${++sira}` }, db)).id;
  /** Önceki testin Mağaza bölümleri kapanır: "bütün bölümler" yalnız bu testinkiler */
  const magazayiKapat = async () => {
    for (const x of await y.depolarinBolumleri(db, SUBE, [null])) if (!x.arsiv) await y.bolumArsivle(kisi.mudur, SUBE, null, x.id, db);
    const h = s.magazaStokBolumHareketleri;
    await db.update(h).set({ an: dk(-60) }).where(sql`${h.an} > ${dk(1000).toISOString()}::timestamptz`);
  };
  type Okutma = readonly [urun: number, adet: number, an: number, bolum?: number];
  const okut = async (belge: number, l: readonly Okutma[], kim = kisi.personel) => {
    const olaylar = l.map(([urunId, adet, an, bolumId]) => ({ id: randomUUID(), zaman: dk(an).toISOString(), adet, urunId, ...(bolumId ? { bolumId } : {}) }));
    const r = await b.okutmalariYaz(kim, belge, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar }, db);
    assert.equal(r.yazilan, olaylar.length, JSON.stringify(r));
  };
  const erkenAc = (id: number) => db.update(s.magazaStokBelgeleri).set({ acildiAt: dk(-90) }).where(eq(s.magazaStokBelgeleri.id, id));
  /** Eylem sanal saatin o anında çalışır */
  const saatinde = async <T>(an: number, is: () => Promise<T>): Promise<T> => {
    const D = globalThis.Date;
    const simdi = dk(an).getTime();
    try {
      globalThis.Date = class extends D {
        constructor(...a: unknown[]) {
          super(...((a.length ? a : [simdi]) as [number]));
        }
        static now() {
          return simdi;
        }
      } as DateConstructor;
      return await is();
    } finally {
      globalThis.Date = D;
    }
  };
  type Ac = Parameters<typeof b.belgeAc>[2];
  /** `an` dakikasında tamamlanmış, kasanın henüz uygulamadığı mal belgesi */
  const belgesi = async (ac: Record<string, unknown>, l: readonly (readonly [urun: number, adet: number, bolum?: number])[], an: number) => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, ac as Ac, db);
    await erkenAc(id);
    await okut(id, l.map(([u, n, bolum]) => [u, n, an, bolum] as const), kisi.mudur);
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, l.map(([u]) => u));
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(an) }).where(eq(s.magazaStokBelgeleri.id, id));
    return id;
  };
  const uygulanan = async (...a: Parameters<typeof belgesi>) => {
    const id = await belgesi(...a);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  const transfer = (kaynak: Yer, hedef: Yer) => ({ tur: "transfer", ...(kaynak === null ? {} : { depo: kaynak }), ...(hedef === null ? {} : { hedefDepo: hedef }) });
  const malKabul = (depo: Yer = null) => ({ tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", ...(depo === null ? {} : { depo }) });

  const sayimAc = async (yer: Yer, bolumler: number[]) => {
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", bolumler, ...(yer === null ? {} : { depo: yer }) } as Ac, db);
    await erkenAc(id);
    return id;
  };
  const bitir = async (id: number, an: number) => {
    await saatinde(an, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
  };
  const ekran = async (id: number, c: BolumOnayCevaplari = {}) => {
    const o = (await bs.bolumOnayiOku(kisi.mudur, id, SUBE, db))!;
    assert.ok(o, "onay ekranı açık");
    const satirlar = onayiHesapla(o.satirlar, c, o.tamami);
    return { o, satirlar, engel: onayEngeli(satirlar, c, o.tamami), ...bolumOnayBulgulari(satirlar, { onceki: new Map(o.onceki), telefonlar: o.telefonlar, yolda: o.yolda, bilinmeyenler: await b.bilinmeyenBarkodlar(db, id) }) };
  };
  const onayla = async (id: number, c: BolumOnayCevaplari = {}) => {
    const { surum } = await belgeOku(id);
    const e = await ekran(id, c);
    return b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum, bakilan: e.isaretler, bolum: c as Parameters<typeof b.sayimiOnayla>[2]["bolum"] }, db);
  };
  const uygulat = async (id: number, c?: BolumOnayCevaplari) => {
    await onayla(id, c);
    assert.equal(await kasa.uygula(id), "uygulandi");
  };
  const yanitla = async (id: number, belge: number, icinde: boolean) => sb.sayimBelgesiniYanitla(kisi.mudur, id, { belge, icinde, surum: (await belgeOku(id)).surum }, db);

  // ---------------------------------------------------------------- Temel iki durum

  test("Mağaza: depoya gitmiş malın transferi sayımdan sonra tamamlandı: sayılan adet kalır, mal iki kez düşmez", async () => {
    await magazayiKapat();
    const depo = await depoAc();
    const raf = await bolumAc(null);
    const urun = await urunAc();
    kasa.oyna(null, urun, dk(1).getTime(), 48);
    const id = await sayimAc(null, [raf]);
    await okut(id, [[urun, 30, 10, raf]]);
    await bitir(id, 12);
    const belge = await uygulanan(transfer(null, depo), [[urun, 18]], 20);
    await yanitla(id, belge, false);
    await uygulat(id);
    assert.deepEqual([kasa.stok(null, urun), kasa.stok(depo, urun)], [30, 18]);
  });

  test("depo: sayılan malın mal kabulü sayımdan sonra tamamlandı: mal iki kez girmez", async () => {
    const depo = await depoAc();
    const raf = await bolumAc(depo);
    const urun = await urunAc();
    const id = await sayimAc(depo, [raf]);
    await okut(id, [[urun, 5, 10, raf]]);
    await bitir(id, 12);
    const belge = await uygulanan(malKabul(depo), [[urun, 5, raf]], 20);
    await yanitla(id, belge, true);
    await uygulat(id);
    assert.equal(kasa.stok(depo, urun), 5);
  });

  // ---------------------------------------------------------------- Soru ve onay

  const red = (is: Promise<unknown>, metin: string) => assert.rejects(is, (e: Error) => (assert.equal(e.message, metin), true));
  const sorular = async (id: number) => (await bs.bolumOnayiOku(kisi.mudur, id, SUBE, db))!.sonraki;
  /** Bölümlerin malı ve Bölümsüz'de kalan */
  const yerler = async (yer: Yer, urun: number, bolumler: number[]) => {
    const k = (await y.bolumBakiyeleri(db, SUBE, { depoIds: [yer], urunIds: [urun] })).get(yer)?.get(urun) ?? new Map<number, number>();
    const l = bolumler.map((x) => k.get(x) ?? 0);
    return [...l, kasa.stok(yer, urun) - l.reduce((a, n) => a + n, 0)];
  };
  const HEPSI = { bulunamayan: "sifirla", kalan: "eksik" } as const;

  test("soru onay ekranındadır, rakamları yerin toplamıdır; yanıtsız onaylanmaz, yanıt onaya kadar değişir", async () => {
    await magazayiKapat();
    const depo = await depoAc();
    const [raf, oteki] = [await bolumAc(null), await bolumAc(null)];
    const urun = await urunAc();
    kasa.oyna(null, urun, dk(1).getTime(), 48);
    const id = await sayimAc(null, [raf]);
    await okut(id, [[urun, 30, 10, raf]]);
    await bitir(id, 12);
    assert.deepEqual(await sorular(id), []);
    const belge = await uygulanan(transfer(null, depo), [[urun, 18]], 20);
    const [q, ...baska] = await sorular(id);
    assert.deepEqual([q.id, q.tur, q.giris, q.urun, q.adet, q.icinde, q.bolumde, baska.length], [belge, "transfer", false, 1, 18, null, true, 0]);
    // Öbür bölüm sayılmadı: 48'in 18'i orada bekliyor; mal sayıldıysa transfer sonra çıktı
    assert.deepEqual([q.ornekler[0].sayilan, q.ornekler[0].icindeyse, q.ornekler[0].disindaysa], [30, 30, 30]);
    await red(onayla(id, HEPSI), H.onay.belgeYaniti);
    assert.equal((await belgeOku(id)).durum, "incelemede");
    await red(sb.sayimBelgesiniYanitla(kisi.personel, id, { belge, icinde: true }, db), H.onayYok);
    await red(yanitla(id, id, true), H.degisti);
    const eski = (await belgeOku(id)).surum;
    await yanitla(id, belge, true);
    await red(sb.sayimBelgesiniYanitla(kisi.mudur, id, { belge, icinde: false, surum: eski }, db), H.degisti);
    assert.equal((await sorular(id))[0].icinde, true);
    await yanitla(id, belge, false);
    assert.equal((await sorular(id))[0].icinde, false);
    assert.ok((await belgeOku(id)).surum > eski, "her yanıt yeni sürüm");
    await uygulat(id, HEPSI);
    assert.deepEqual([kasa.stok(null, urun), kasa.stok(depo, urun)], [30, 18]);
    assert.deepEqual(await yerler(null, urun, [raf, oteki]), [30, 0, 0]);
  });

  test("bölümü yazılan ve yazılmayan mal kabul: içindeyse sayılan kalır, sonra geldiyse üstüne eklenir", async () => {
    for (const [ad, adiyla, icinde, beklenen] of [
      ["adıyla, içinde", true, true, [5, 0]],
      ["adıyla, sonra geldi", true, false, [10, 0]],
      ["bölümsüz, içinde", false, true, [5, 0]],
      ["bölümsüz, sonra geldi", false, false, [5, 5]],
    ] as const) {
      const depo = await depoAc();
      const raf = await bolumAc(depo);
      const urun = await urunAc();
      const id = await sayimAc(depo, [raf]);
      await okut(id, [[urun, 5, 10, raf]]);
      await bitir(id, 12);
      const belge = await uygulanan(malKabul(depo), [adiyla ? [urun, 5, raf] : [urun, 5]], 20);
      const [q] = await sorular(id);
      assert.deepEqual([q.giris, q.ornekler[0].icindeyse, q.ornekler[0].disindaysa], [true, 5, 10], ad);
      await yanitla(id, belge, icinde);
      await uygulat(id, HEPSI);
      assert.deepEqual(await yerler(depo, urun, [raf]), beklenen, ad);
    }
  });

  test("bölümü yazılan ve yazılmayan çıkış: zaten çıkmışsa sayılan kalır, sonra çıktıysa düşer", async () => {
    for (const [ad, adiyla, icinde, beklenen] of [
      ["adıyla, zaten çıkmıştı", true, false, [6, 0]],
      ["adıyla, sonra çıktı", true, true, [4, 0]],
      ["bölümsüz, zaten çıkmıştı", false, false, [6, 0]],
      ["bölümsüz, sonra çıktı", false, true, [4, 0]],
    ] as const) {
      const depo = await depoAc();
      const raf = await bolumAc(depo);
      const urun = await urunAc();
      await uygulanan(malKabul(depo), [[urun, 8, raf]], 1);
      const id = await sayimAc(depo, [raf]);
      await okut(id, [[urun, 6, 10, raf]]);
      await bitir(id, 12);
      const belge = await uygulanan({ tur: "cikis", neden: "hasar", depo }, [adiyla ? [urun, 2, raf] : [urun, 2]], 20);
      await yanitla(id, belge, icinde);
      await uygulat(id, HEPSI);
      assert.deepEqual(await yerler(depo, urun, [raf]), beklenen, ad);
    }
  });

  test("ürün iki bölümde: çıkan mal bölümlerden birine yazıldı, öbürünün malı değişmez", async () => {
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const urun = await urunAc();
    await uygulanan(malKabul(depo), [[urun, 7, k1]], 1);
    await uygulanan(malKabul(depo), [[urun, 4, k2]], 2);
    const id = await sayimAc(depo, [k1, k2]);
    // K1'den 3 adet alınmış, fişi sonra tamamlanacak
    await okut(id, [[urun, 4, 10, k1], [urun, 4, 11, k2]]);
    await bitir(id, 12);
    const belge = await uygulanan(transfer(depo, null), [[urun, 3, k1]], 20);
    await yanitla(id, belge, false);
    await uygulat(id, HEPSI);
    assert.deepEqual(await yerler(depo, urun, [k1, k2]), [4, 4, 0]);
    assert.equal(kasa.stok(null, urun), 3);
  });

  test("transferin iki ucu da sayıldı: Mağaza'da zaten çıkmış, depoda zaten sayılmış mal bir kez taşınır", async () => {
    await magazayiKapat();
    const depo = await depoAc();
    const [reyon, raf] = [await bolumAc(null), await bolumAc(depo)];
    const urun = await urunAc();
    kasa.oyna(null, urun, dk(1).getTime(), 20);
    const magaza = await sayimAc(null, [reyon]);
    await okut(magaza, [[urun, 12, 10, reyon]]);
    await bitir(magaza, 12);
    const belge = await uygulanan(transfer(null, depo), [[urun, 8, raf]], 20);
    await yanitla(magaza, belge, false);
    await uygulat(magaza, HEPSI);
    // Şubede tek açık sayım olur; depo transfer tamamlanmadan okutuldu
    const depoda = await sayimAc(depo, [raf]);
    await okut(depoda, [[urun, 8, 14, raf]]);
    await bitir(depoda, 16);
    const [q] = await sorular(depoda);
    assert.deepEqual([q.giris, q.icinde, q.ornekler[0].icindeyse, q.ornekler[0].disindaysa], [true, null, 8, 16]);
    await yanitla(depoda, belge, true);
    await uygulat(depoda, HEPSI);
    assert.deepEqual([kasa.stok(null, urun), kasa.stok(depo, urun)], [12, 8]);
    assert.deepEqual([await yerler(null, urun, [reyon]), await yerler(depo, urun, [raf])], [[12, 0], [8, 0]]);
  });

  test("sayarken satış: satılan bir kez düşer, transfer hiç düşmez", async () => {
    await magazayiKapat();
    const depo = await depoAc();
    const raf = await bolumAc(null);
    const urun = await urunAc();
    kasa.oyna(null, urun, dk(1).getTime(), 40);
    const id = await sayimAc(null, [raf]);
    await okut(id, [[urun, 30, 10, raf]]);
    kasa.oyna(null, urun, dk(11).getTime(), -2);
    await bitir(id, 12);
    const belge = await uygulanan(transfer(null, depo), [[urun, 10]], 20);
    kasa.oyna(null, urun, dk(25).getTime(), -1);
    await yanitla(id, belge, false);
    await uygulat(id, HEPSI);
    assert.equal(kasa.stok(null, urun), 27);
  });

  test("birden çok belge: her belge kendi yanıtıyla", async () => {
    await magazayiKapat();
    const depo = await depoAc();
    const raf = await bolumAc(null);
    const urun = await urunAc();
    kasa.oyna(null, urun, dk(1).getTime(), 40);
    const id = await sayimAc(null, [raf]);
    await okut(id, [[urun, 25, 10, raf]]);
    await bitir(id, 12);
    const onceden = await uygulanan(transfer(null, depo), [[urun, 10]], 20);
    const sonradan = await uygulanan({ tur: "cikis", neden: "hasar" }, [[urun, 3]], 21);
    const gelen = await uygulanan(malKabul(), [[urun, 6]], 22);
    assert.deepEqual((await sorular(id)).map((x) => x.id), [onceden, sonradan, gelen]);
    await yanitla(id, onceden, false);
    await yanitla(id, sonradan, true);
    await red(onayla(id, HEPSI), H.onay.belgeYaniti);
    await yanitla(id, gelen, true);
    await uygulat(id, HEPSI);
    // 25 sayıldı (gelen 6 içindeydi, transfer çıkmıştı), sonra 3 hasarlı çıktı
    assert.equal(kasa.stok(null, urun), 22);
  });

  test("kasayı bekleyen belge: rakamı değiştiren yanıt kasayı bekler, kasanın yanıtı beklemez", async () => {
    for (const [icinde, kalan] of [[true, 5], [false, 10]] as const) {
      const depo = await depoAc();
      const raf = await bolumAc(depo);
      const urun = await urunAc();
      const id = await sayimAc(depo, [raf]);
      await okut(id, [[urun, 5, 10, raf]]);
      await bitir(id, 12);
      const belge = await belgesi(malKabul(depo), [[urun, 5, raf]], 20);
      await red(onayla(id, HEPSI), H.onay.belgeYaniti);
      await yanitla(id, belge, icinde);
      assert.deepEqual((await sorular(id)).map((x) => [x.icinde, x.bekliyor]), [[icinde, true]]);
      if (icinde) {
        await red(onayla(id, HEPSI), H.onay.belgeKasada);
        assert.equal(await kasa.uygula(belge), "uygulandi");
        await uygulat(id, HEPSI);
      } else {
        await uygulat(id, HEPSI);
        assert.equal(await kasa.uygula(belge), "uygulandi");
      }
      assert.deepEqual(await yerler(depo, urun, [raf]), [kalan, 0], String(icinde));
    }
  });

  test("yanıtlanan belge geri çekilir ya da kasa ürünün satırını yazmazsa yanıt düşer, onay yeniden ister", async () => {
    for (const nasil of ["geri", "yazilmadi"] as const) {
      const depo = await depoAc();
      const raf = await bolumAc(depo);
      const [urun, diger] = [await urunAc(), await urunAc()];
      const id = await sayimAc(depo, [raf]);
      await okut(id, [[urun, 5, 10, raf]]);
      await bitir(id, 12);
      const belge = await belgesi(malKabul(depo), [[urun, 5, raf], [diger, 1, raf]], 20);
      await yanitla(id, belge, true);
      if (nasil === "geri") await b.belgeyiGeriCek(kisi.mudur, belge, "Yanlış fiş", db);
      else assert.equal(await kasa.uygula(belge, { uygulanmayan: [[urun, "hizmet"]] }), "uygulandi");
      const { surum } = await belgeOku(id);
      await red(onayla(id, HEPSI), H.degisti);
      assert.ok((await belgeOku(id)).surum > surum, nasil);
      assert.deepEqual(await sorular(id), [], nasil);
      await uygulat(id, HEPSI);
      assert.deepEqual(await yerler(depo, urun, [raf]), [5, 0], nasil);
    }
  });

  test("bulunmayan ürünün çıkışı sorulmaz ve bir daha düşmez", async () => {
    for (const adiyla of [true, false]) {
      const depo = await depoAc();
      const raf = await bolumAc(depo);
      const [urun, duran] = [await urunAc(), await urunAc()];
      await uygulanan(malKabul(depo), [[urun, 5, raf], [duran, 2, raf]], 1);
      const id = await sayimAc(depo, [raf]);
      await okut(id, [[duran, 2, 10, raf]]);
      await bitir(id, 12);
      const belge = await belgesi(transfer(depo, null), [adiyla ? [urun, 5, raf] : [urun, 5]], 20);
      assert.deepEqual(await sorular(id), []);
      await red(onayla(id, HEPSI), H.degisti);
      const { satirlar } = await ekran(id, HEPSI);
      assert.equal(satirlar.find((x) => x.urunId === urun)?.sonuc?.bulunamayan ?? 0, 0, "bulunamayan mal belgede");
      // Kasa belgeyi uygulamazsa mal eksik kalırdı: sayım onu bekler
      await assert.rejects(onayla(id, HEPSI), /belge kasayı bekliyor/);
      assert.equal(await kasa.uygula(belge), "uygulandi");
      await uygulat(id, HEPSI);
      assert.deepEqual([await yerler(depo, urun, [raf]), await yerler(depo, duran, [raf]), kasa.stok(null, urun)], [[0, 0], [2, 0], 5], String(adiyla));
    }
  });

  /** Yerin bölümlerinin önceki sayımı: kayıt ve kasa doğru */
  const ilkSayim = async (yer: Yer, l: readonly Okutma[]) => {
    const id = await sayimAc(yer, [...new Set(l.map((x) => x[3]!))]);
    await okut(id, l);
    await bitir(id, 3);
    await uygulat(id, HEPSI);
  };

  test("bulunmayan ürünün çıkışı sayılmayan bölümden de olabilirse sorulur: kayıp gizlenmez", async () => {
    // Reyon'da 4, Vitrin'de 6; yalnız Reyon sayıldı ve bulunmadı, 6 adet sonra çıktı
    for (const [once, son] of [[false, 0], [true, 4]] as const) {
      await magazayiKapat();
      const depo = await depoAc();
      const [reyon, vitrin] = [await bolumAc(null), await bolumAc(null)];
      const [urun, duran] = [await urunAc(), await urunAc()];
      await ilkSayim(null, [[urun, 4, 1, reyon], [duran, 1, 1, reyon], [urun, 6, 2, vitrin]]);
      const id = await sayimAc(null, [reyon]);
      await okut(id, [[duran, 1, 10, reyon]]);
      await bitir(id, 12);
      const belge = await uygulanan(transfer(null, depo), [[urun, 6]], 20);
      await red(onayla(id, HEPSI), H.onay.belgeYaniti);
      const [q] = await sorular(id);
      assert.deepEqual([q.ornekler[0].sayilan, q.ornekler[0].icindeyse, q.ornekler[0].disindaysa], [0, 0, 4]);
      await yanitla(id, belge, !once);
      await uygulat(id, HEPSI);
      assert.equal(kasa.stok(null, urun), son, once ? "sayılmadan önce çıkmıştı" : "sayılmayan bölümden çıktı");
    }
  });

  const SIFIRLA = { bulunamayan: "sifirla", kalan: "eksik" } as const;
  const sorulanlar = async (id: number) => ((await bs.bolumOnayiOku(kisi.mudur, id, SUBE, db))?.sonraki ?? []).map((x) => [x.id, x.icinde]);

  test("depo: bölüm gezildikten sonra gelen malın çıkışı sorulur: kayıp gizlenmez", async () => {
    for (const adli of [true, false]) {
      const depo = await depoAc();
      const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
      const [urun, duran] = [await urunAc(), await urunAc()];
      // K1'deki 3 kayıp; sayımdan sonra 5 geldi, 3'ü çıktı
      await uygulanan(malKabul(depo), [[urun, 3, k1], [duran, 1, k1], [duran, 1, k2]], 1);
      const id = await sayimAc(depo, [k1, k2]);
      await okut(id, [[duran, 1, 10, k1], [duran, 1, 12, k2]]);
      await bitir(id, 14);
      await uygulanan(malKabul(depo), [adli ? [urun, 5, k1] : [urun, 5]], 20);
      const cikis = await uygulanan(transfer(depo, null), [adli ? [urun, 3, k1] : [urun, 3]], 21);
      assert.deepEqual(await sorulanlar(id), [[cikis, null]], `adıyla ${adli}`);
      await yanitla(id, cikis, true);
      await uygulat(id, SIFIRLA);
      assert.equal(kasa.stok(depo, urun), 2, `adıyla ${adli}`);
    }
  });

  test("depo: boş bölüme sayımdan sonra gelip çıkan mal sorulmaz, sayımdan önce de sayılmaz", async () => {
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(depo), [[urun, 5, k2], [duran, 1, k1]], 1);
    const id = await sayimAc(depo, [k1, k2]);
    await okut(id, [[duran, 1, 10, k1], [urun, 5, 11, k2]]);
    await bitir(id, 12);
    await uygulanan(malKabul(depo), [[urun, 5, k1]], 20);
    await uygulanan(transfer(depo, null), [[urun, 3, k1]], 21);
    assert.deepEqual(await sorulanlar(id), []);
    await uygulat(id, SIFIRLA);
    assert.equal(kasa.stok(depo, urun), 7);
  });

  test("Mağaza: sayımdan sonra gelen malın bir kısmı geri gitti: kayıp gizlenmez", async () => {
    await magazayiKapat();
    const depo = await depoAc();
    const [r1, r2] = [await bolumAc(null), await bolumAc(null)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(depo), [[urun, 20]], 0.5);
    const ilk = await sayimAc(null, [r1, r2]);
    await okut(ilk, [[urun, 3, 1, r1], [duran, 1, 1, r1], [duran, 1, 2, r2]]);
    await bitir(ilk, 3);
    await uygulat(ilk, SIFIRLA);
    const id = await sayimAc(null, [r1]);
    await okut(id, [[duran, 1, 10, r1]]);
    await bitir(id, 12);
    await uygulanan(transfer(depo, null), [[urun, 5]], 20);
    const geri = await uygulanan(transfer(null, depo), [[urun, 3]], 21);
    assert.deepEqual(await sorulanlar(id), [[geri, null]]);
    await yanitla(id, geri, true);
    await uygulat(id, SIFIRLA);
    assert.equal(kasa.stok(null, urun), 2);
  });

  test("boş denen bölümün malı ilk okutmadan ya da bitişten önce çıktıysa soru ekranda da var: onay kilitlenmez", async () => {
    for (const okutmali of [true, false]) {
      const depo = await depoAc();
      const [k1, k2, k3] = [await bolumAc(depo), await bolumAc(depo), await bolumAc(depo)];
      const [urun, duran] = [await urunAc(), await urunAc()];
      await uygulanan(malKabul(depo), [[urun, 3, k1], [urun, 5, k3], [duran, 1, k2]], 1);
      const id = await sayimAc(depo, okutmali ? [k1, k2] : [k1]);
      await saatinde(10, () => bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: k1, durum: "bos" }] }, db));
      const cikis = await uygulanan(transfer(depo, null), [[urun, 3]], 12);
      if (okutmali) await okut(id, [[duran, 1, 14, k2]]);
      await bitir(id, 16);
      assert.deepEqual(await sorulanlar(id), [[cikis, null]], `okutmalı ${okutmali}`);
      await yanitla(id, cikis, false);
      await uygulat(id, { bulunamayan: "sifirla" });
      assert.equal(kasa.stok(depo, urun), 5, `okutmalı ${okutmali}`);
    }
  });

  test("sorulmadan önce sayılan çıkış, kasa eski mal kabulü uygulayınca sorulur: yanıtlanmış görünmez", async () => {
    const depo = await depoAc();
    const [k1, k2, k3] = [await bolumAc(depo), await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(depo), [[urun, 3, k1], [duran, 1, k1], [duran, 1, k2]], 1);
    // 5'i K3'e konmuş, kasa henüz uygulamadı; K1'deki 3 kayıp, çıkan 3 K3'ten
    const gelen = await belgesi(malKabul(depo), [[urun, 5, k3]], 2);
    const id = await sayimAc(depo, [k1, k2]);
    await okut(id, [[duran, 1, 10, k1]]);
    const cikis = await belgesi(transfer(depo, null), [[urun, 3]], 11);
    await okut(id, [[duran, 1, 12, k2]]);
    await saatinde(14, () => b.sayimiBitir(kisi.personel, id, db));
    for (const x of [gelen, cikis]) assert.equal(await kasa.uygula(x), "uygulandi");
    await kasa.sonuc(id);
    if ((await belgeOku(id)).durum === "kasada") await kasa.sonuc(id);
    assert.deepEqual(await sorulanlar(id), [[cikis, null]]);
    // Sayım sürerken, bölümü yazılmadan sonra çıktıysa ürün baştan sayılır
    await yanitla(id, cikis, true);
    assert.equal((await ekran(id, SIFIRLA)).satirlar.find((x) => x.urunId === urun)?.sonuc?.durum, "yeniden");
    await yanitla(id, cikis, false);
    await uygulat(id, { bulunamayan: "sifirla" });
    assert.equal(kasa.stok(depo, urun), 5);
  });

  test("depo: malın çıkışı işlenmiş, girişi sayımdan sonra tamamlanmış: sayım eksiyi kapatmaz, ürün baştan sayılır", async () => {
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(depo), [[urun, 2, k1], [urun, 2, k2], [duran, 1, k1]], 1);
    // 4 daha gelmiş, belgesi açık; onlar ve K1'deki 2 birlikte çıktı
    await uygulanan(transfer(depo, null), [[urun, 6]], 5);
    const id = await sayimAc(depo, [k1]);
    await okut(id, [[duran, 1, 10, k1]]);
    await bitir(id, 12);
    const sonuc = async () => (await ekran(id, { bulunamayan: "sifirla" })).satirlar.find((x) => x.urunId === urun)?.sonuc;
    assert.deepEqual([(await sonuc())?.durum, (await sonuc())?.fark], ["tamam", 2], "girişi yoksa eksi kapanır");
    await uygulanan(malKabul(depo), [[urun, 4]], 20);
    await assert.rejects(onayla(id, { bulunamayan: "sifirla" }), /rakamlar yenilendi/);
    assert.equal((await sonuc())?.durum, "yeniden");
    assert.equal(kasa.stok(depo, urun), 2, "sayım yazılmadı, stok zaten doğru");
  });

  test("eksi stoklu ürünü baştan saydıran mal kabul geri çekilince ürün yeniden onaylanabilir; başka belge sayıma dokunmaz", async () => {
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(depo), [[urun, 2, k1], [urun, 2, k2], [duran, 1, k1]], 1);
    await uygulanan(transfer(depo, null), [[urun, 6]], 5);
    const id = await sayimAc(depo, [k1]);
    await okut(id, [[duran, 1, 10, k1]]);
    await bitir(id, 12);
    const sonuc = async () => (await ekran(id, { bulunamayan: "sifirla" })).satirlar.find((x) => x.urunId === urun)?.sonuc;
    const gelen = await belgesi(malKabul(depo), [[urun, 4]], 20);
    await assert.rejects(onayla(id, { bulunamayan: "sifirla" }), /rakamlar yenilendi/);
    assert.equal((await sonuc())?.durum, "yeniden");
    // İlgisiz belgenin geri çekilmesi rakamlara dokunmaz
    const once = (await belgeOku(id)).surum;
    const baska = await belgesi(malKabul(depo), [[duran, 1]], 21);
    await b.belgeyiGeriCek(kisi.mudur, baska, "Yanlış fiş", db);
    assert.deepEqual([(await belgeOku(id)).surum, (await sonuc())?.durum], [once, "yeniden"]);
    // Mal hiç gelmemiş: baştan saymak gerekmez, ilk onay geçer
    await b.belgeyiGeriCek(kisi.mudur, gelen, "Yanlış fiş", db);
    assert.deepEqual([(await sonuc())?.durum, (await sonuc())?.fark], ["tamam", 2]);
    assert.ok((await belgeOku(id)).surum > once, "açık kalan onay ekranı eski rakamla onaylamaz");
    await uygulat(id, { bulunamayan: "sifirla" });
    assert.equal(kasa.stok(depo, urun), 0);
  });

  test("geri çekilen belgenin ürünü başka yerin onay bekleyen sayımında da varsa asıl sayımın rakamları yine yenilenir", async () => {
    const [obur, depo] = [await depoAc(), await depoAc()];
    const [o1, k1, k2] = [await bolumAc(obur), await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(obur), [[urun, 1, o1]], 1);
    await uygulanan(malKabul(depo), [[urun, 2, k1], [urun, 2, k2], [duran, 1, k1]], 1);
    await uygulanan(transfer(depo, null), [[urun, 6]], 5);
    const ilk = await sayimAc(obur, [o1]);
    const id = await sayimAc(depo, [k1]);
    await okut(ilk, [[urun, 1, 10, o1]]);
    await okut(id, [[duran, 1, 10, k1]]);
    for (const x of [ilk, id]) await bitir(x, 12);
    assert.deepEqual([(await belgeOku(ilk)).durum, (await belgeOku(id)).durum], ["incelemede", "incelemede"], "iki yerin sayımı birlikte onay bekler");
    const gelen = await belgesi(malKabul(depo), [[urun, 4]], 20);
    await assert.rejects(onayla(id, { bulunamayan: "sifirla" }), /rakamlar yenilendi/);
    const sonuc = async () => (await ekran(id, { bulunamayan: "sifirla" })).satirlar.find((x) => x.urunId === urun)?.sonuc?.durum;
    assert.equal(await sonuc(), "yeniden");
    await b.belgeyiGeriCek(kisi.mudur, gelen, "Yanlış fiş", db);
    assert.equal(await sonuc(), "tamam");
    for (const x of [id, ilk]) await uygulat(x, { bulunamayan: "sifirla" });
    assert.deepEqual([kasa.stok(depo, urun), kasa.stok(obur, urun)], [0, 1]);
  });

  test("yanıtlanan belge geri çekilince ürün \"baştan sayın\"da kalmaz: eksiye düşen, bölümü tutmayan ve kasanın yanıtı eskiyen", async () => {
    const durum = async (id: number, urun: number) => (await ekran(id, { bulunamayan: "sifirla" })).satirlar.find((x) => x.urunId === urun)?.sonuc?.durum;
    for (const ne of ["eksi", "bolum", "kasa"] as const) {
      const depo = await depoAc();
      const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
      const [urun, duran] = [await urunAc(), await urunAc()];
      const id = await sayimAc(depo, [k1, k2]);
      await okut(id, [[urun, ne === "bolum" ? 5 : 2, 10, k1], [duran, 1, 10, k2]]);
      await bitir(id, 12);
      const gelen = await belgesi(malKabul(depo), ne === "bolum" ? [[urun, 3, k1], [urun, 2, k2]] : [[urun, 4, k1]], 20);
      await yanitla(id, gelen, true);
      assert.equal(await durum(id, urun), "yeniden", ne);
      if (ne === "kasa") await uygulanan(malKabul(depo), [[duran, 1, k2]], 8);
      await b.belgeyiGeriCek(kisi.mudur, gelen, "Yanlış fiş", db);
      if (ne === "kasa") {
        assert.equal((await belgeOku(id)).durum, "kasada", "kasa farkı yeniden hesaplar");
        await kasa.sonuc(id);
      }
      assert.equal(await durum(id, urun), "tamam", ne);
      await uygulat(id, { bulunamayan: "sifirla" });
      assert.equal(kasa.stok(depo, urun), ne === "bolum" ? 5 : 2, ne);
    }
  });

  test("mal kabul geri çekilirken sayım iptal edilir ya da geç okutma gelirse ikisi de yazılır, kilitlenme olmaz", async () => {
    for (const ne of ["iptal", "okutma"] as const) {
      const depo = await depoAc();
      const [k1, k2, urun, duran] = [await bolumAc(depo), await bolumAc(depo), await urunAc(), await urunAc()];
      await uygulanan(malKabul(depo), [[urun, 2, k1], [urun, 2, k2], [duran, 1, k1]], 1);
      await uygulanan(transfer(depo, null), [[urun, 6]], 5);
      const id = await sayimAc(depo, [k1]);
      await okut(id, [[duran, 1, 10, k1]]);
      await bitir(id, 12);
      const gelen = await belgesi(malKabul(depo), [[urun, 4]], 20);
      await assert.rejects(onayla(id, { bulunamayan: "sifirla" }), /rakamlar yenilendi/);
      // Başka bir yazım şubenin sürüm kilidini tutarken ikisi de sıraya girer
      let birak!: () => void;
      const bekle = new Promise<void>((r) => (birak = r));
      const tutan = db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(4601, hashtext(${SUBE}))`);
        await bekle;
      });
      const sirada = () => new Promise((r) => setTimeout(r, 250));
      await sirada();
      const geri = b.belgeyiGeriCek(kisi.mudur, gelen, "Yanlış fiş", db);
      await sirada();
      const obur = ne === "iptal" ? b.belgeyiIptalEt(kisi.mudur, id, "Vazgeçildi", db) : okut(id, [[duran, 1, 11, k1]]);
      await sirada();
      birak();
      const r = await Promise.allSettled([geri, obur, tutan]);
      assert.deepEqual(r.map((x) => (x.status === "fulfilled" ? "ok" : String((x.reason as { cause?: unknown }).cause ?? x.reason))), ["ok", "ok", "ok"], ne);
      assert.equal((await belgeOku(gelen)).durum, "geri_cekildi");
      if (ne === "okutma") await b.belgeyiIptalEt(kisi.mudur, id, "Deneme bitti", db);
    }
  });

  test("depo: Bölümsüz'de kayıtlı mal sayımdan önce adıyla çıktı, sonra aynı bölüme mal geldi: çıkış sorulur, iki kez düşmez", async () => {
    for (const ikiBolum of [false, true]) {
      const depo = await depoAc();
      const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
      const [urun, duran] = [await urunAc(), await urunAc()];
      // Bölümü yazılmamış 3'ü K1'deydi, 5. dakikada çıktı; K1 10'da gezildi, ürün yok
      await uygulanan(malKabul(depo), [[urun, 3], ...(ikiBolum ? [[urun, 2, k2] as [number, number, number]] : []), [duran, 1, k1]], 1);
      const id = await sayimAc(depo, ikiBolum ? [k1, k2] : [k1]);
      await okut(id, [[duran, 1, 10, k1], ...(ikiBolum ? [[urun, 2, 11, k2] as [number, number, number, number]] : [])]);
      if (!ikiBolum) await uygulanan(malKabul(depo), [[urun, 5, k1]], 11);
      await bitir(id, 12);
      const cikis = await uygulanan(transfer(depo, null), [[urun, 3, k1]], 20);
      if (ikiBolum) await uygulanan(malKabul(depo), [[urun, 5, k1]], 21);
      assert.deepEqual(await sorulanlar(id), [[cikis, null]], `iki bölüm ${ikiBolum}`);
      await yanitla(id, cikis, false);
      await uygulat(id, SIFIRLA);
      assert.equal(kasa.stok(depo, urun), ikiBolum ? 7 : 5, `iki bölüm ${ikiBolum}`);
    }
  });

  test("depo: Bölümsüz'de kayıtlı malın adıyla çıkışı, öbür sayılan bölümün gerçek kaybını örtmez", async () => {
    const depo = await depoAc();
    const [k1, k2, k3] = [await bolumAc(depo), await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    // Bölümü yazılmamış 2'si K2'deydi, 5. dakikada çıktı; K1'deki 4'ün 2'si kayıp
    await uygulanan(malKabul(depo), [[urun, 2], [urun, 4, k1], [urun, 4, k3], [duran, 1, k2]], 1);
    const id = await sayimAc(depo, [k1, k2]);
    await okut(id, [[urun, 2, 10, k1], [duran, 1, 11, k2]]);
    await bitir(id, 12);
    const cikis = await uygulanan(transfer(depo, null), [[urun, 2, k2]], 20);
    await yanitla(id, cikis, false);
    await uygulat(id, { bulunamayan: "sifirla" });
    assert.equal(kasa.stok(depo, urun), 6);
  });

  test("depo: gelip bir kısmı çıkan malın çıkışı önce tamamlandı: sayılmayan bölümün sağlam malı düşmez", async () => {
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const urun = await urunAc();
    await uygulanan(malKabul(depo), [[urun, 4, k1]], 1);
    // 3. dakikada K2'ye 6 geldi, 8'de 5'i çıktı
    const id = await sayimAc(depo, [k2]);
    await okut(id, [[urun, 1, 10, k2]]);
    await bitir(id, 12);
    const cikis = await uygulanan(transfer(depo, null), [[urun, 5, k2]], 20);
    const gelen = await uygulanan(malKabul(depo), [[urun, 6, k2]], 21);
    await yanitla(id, cikis, false);
    await yanitla(id, gelen, true);
    await uygulat(id, { bulunamayan: "sifirla" });
    assert.equal(kasa.stok(depo, urun), 5);
  });

  const durumu = async (sayim: number, urun: number) => (await ekran(sayim, SIFIRLA)).satirlar.find((x) => x.urunId === urun)?.sonuc?.durum;

  test("depo: gelip sayılmadan çıkan malın girişi sayım sürerken işlendi: sayım eksiyi kapatmaz, ürün baştan sayılır", async () => {
    // 3. dakikada K1'e 6 geldi (belgesi sayım sürerken), 8'de çıktı (belgesi sonra)
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(depo), [[duran, 1, k1], [urun, 6, k2]], 1);
    const id = await sayimAc(depo, [k1, k2]);
    await okut(id, [[duran, 1, 10, k1], [urun, 6, 11, k2]]);
    await uygulanan(malKabul(depo), [[urun, 6, k1]], 12);
    await bitir(id, 14);
    const cikis = await uygulanan(transfer(depo, null), [[urun, 6]], 20);
    await yanitla(id, cikis, false);
    assert.equal(await durumu(id, urun), "yeniden");
  });

  test("Mağaza: kasa eksi, sayılmayan bölüme konan malın girişi sonra işlendi: ürün baştan sayılır", async () => {
    // 5 geldi, sayılmayan R1'e kondu, 3'ü belgesinden önce satıldı
    await magazayiKapat();
    const [r1, r2] = [await bolumAc(null), await bolumAc(null)];
    const [satilan, raftaki] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(null), [[satilan, 2]], 0.5);
    const ilk = await sayimAc(null, [r1, r2]);
    await okut(ilk, [[raftaki, 1, 1, r1], [satilan, 2, 1, r2]]);
    await bitir(ilk, 2);
    await uygulat(ilk, SIFIRLA);
    kasa.oyna(null, satilan, dk(5).getTime(), -3);
    const iki = await sayimAc(null, [r2]);
    await okut(iki, [[satilan, 2, 10, r2]]);
    await bitir(iki, 12);
    const gelen = await uygulanan(malKabul(null), [[satilan, 5]], 20);
    await yanitla(iki, gelen, false);
    assert.equal(await durumu(iki, satilan), "yeniden");
    assert.equal(kasa.stok(null, satilan), 4, "sayım yazılmadı, stok zaten doğru");
    // Aynı sanal saati kullanan sonraki sayımlara eksi ürün karışmasın
    kasa.oyna(null, satilan, dk(5).getTime(), 3);
  });

  test("bölümü yazılmadan önce çıkan mal, boş bulunan bölümün kaydını da boşaltır", async () => {
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(depo), [[urun, 2, k1], [duran, 1, k1]], 1);
    await uygulanan(malKabul(depo), [[urun, 5, k2]], 2);
    const id = await sayimAc(depo, [k1]);
    await okut(id, [[duran, 1, 10, k1]]);
    await bitir(id, 12);
    const belge = await uygulanan(transfer(depo, null), [[urun, 2]], 20);
    await yanitla(id, belge, false);
    const x = (await ekran(id, HEPSI)).satirlar.find((z) => z.urunId === urun)?.sonuc;
    assert.deepEqual([x?.fark, x?.bulunamayan], [0, 0], "kaydı değişen satır ekranda");
    await uygulat(id, HEPSI);
    assert.deepEqual(await yerler(depo, urun, [k1, k2]), [0, 5, 0]);
  });

  test("depo: sayım sürerken tamamlanıp kasayı bekleyen belge bitişten önceyse onay onu bekler", async () => {
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const [urun, duran] = [await urunAc(), await urunAc()];
    await uygulanan(malKabul(depo), [[urun, 3, k1], [duran, 2, k2]], 1);
    // Bölümü yazılmamış 5 adet 2. bölümdeydi; 1. bölüm okutulduktan sonra oradan çıktı, 2. bölüm ondan sonra gezildi
    await uygulanan(malKabul(depo), [[urun, 5]], 2);
    const id = await sayimAc(depo, [k1, k2]);
    await okut(id, [[urun, 3, 10, k1]]);
    const belge = await belgesi(transfer(depo, null), [[urun, 5, k2]], 14);
    await okut(id, [[duran, 2, 16, k2]]);
    await bitir(id, 18);
    await assert.rejects(onayla(id, HEPSI), /belge kasayı bekliyor/);
    assert.equal(await kasa.uygula(belge), "uygulandi");
    await red(onayla(id, HEPSI), H.bolumSayimi.kasayaDondu);
    await kasa.sonuc(id);
    await uygulat(id, HEPSI);
    assert.deepEqual(await yerler(depo, urun, [k1, k2]), [3, 0, 0]);
  });

  test("kodu ortak ürün hesaba girmez: belgesi sorulmaz, onayı tutmaz", async () => {
    const depo = await depoAc();
    const raf = await bolumAc(depo);
    const [iki, tek] = [await urunAc({ barkod: "8690000000012" }), await urunAc()];
    await urunAc({ sku: "8690000000012" });
    const id = await sayimAc(depo, [raf]);
    await okut(id, [[iki, 5, 10, raf], [tek, 3, 11, raf]]);
    await bitir(id, 12);
    assert.equal((await ekran(id)).o.satirlar.find((x) => x.urunId === iki)?.hesap.disarida, "kasada_ortak");
    await uygulanan(malKabul(depo), [[iki, 5, raf], [tek, 3, raf]], 20);
    const l = await sorular(id);
    assert.deepEqual(l.map((x) => [x.urun, x.adet]), [[1, 3]]);
    await yanitla(id, l[0].id, true);
    await uygulat(id, HEPSI);
    assert.equal(kasa.stok(depo, tek), 3);
  });

  test("sayım kasadayken tamamlanan belge: rakam eskidiyse sayım yeniden kasaya gider, soru sonra yanıtlanır", async () => {
    const depo = await depoAc();
    const [k1, k2] = [await bolumAc(depo), await bolumAc(depo)];
    const urun = await urunAc();
    const id = await sayimAc(depo, [k1, k2]);
    await okut(id, [[urun, 5, 10, k1], [urun, 2, 30, k2]]);
    await bitir(id, 32);
    // İki bölümün okutmaları arasında tamamlanmış ama kasada bitişten sonra uygulanan belge
    const belge = await uygulanan(malKabul(depo), [[urun, 5, k1]], 20);
    await red(yanitla(id, belge, true), H.bolumSayimi.kasayaDondu);
    assert.equal((await belgeOku(id)).durum, "kasada");
    await kasa.sonuc(id);
    await yanitla(id, belge, true);
    await uygulat(id, HEPSI);
    assert.deepEqual(await yerler(depo, urun, [k1, k2]), [5, 2, 0]);
  });

  // ---------------------------------------------------------------- Sayımları topla

  test("Sayımları topla yanıtlanmış bölüm sayımını, belge zamanında tamamlanmış gibi okur", async () => {
    /** Köşe sayıldı; sonra raftan mal çıktı ya da rafa mal geldi, raf sayıldı. Belge sayımdan önce ya da sonra tamamlandı */
    const dene = async (tur: "cikti" | "geldi" | "sonra_cikti", raftaVar: boolean, gec: boolean) => {
      await magazayiKapat();
      const depo = await depoAc();
      const raf = await bolumAc(null);
      const [urun, dolgu] = [await urunAc(), await urunAc()];
      const { id: ilk } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam" }, db);
      await erkenAc(ilk);
      await okut(ilk, [[urun, 18, 2], [dolgu, 1, 2]]);
      await saatinde(3, () => b.sayimiBitir(kisi.personel, ilk, db));
      await kasa.sonuc(ilk);
      await b.sayimiOnayla(kisi.mudur, ilk, await bakilmisOnay(b, kisi.mudur, ilk, "degistirme", db), db);
      assert.equal(await kasa.uygula(ilk), "uygulandi");
      const belgeYaz = (an: number) => uygulanan(tur === "geldi" ? { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: `F-${++sira}`, tedarikciAdi: "Örnek Tekstil" } : transfer(null, depo), [[urun, 6]], an);
      if (!gec && tur !== "sonra_cikti") await belgeYaz(8);
      const id = await sayimAc(null, [raf]);
      await okut(id, [...(raftaVar ? [[urun, 30, 10, raf] as const] : []), [dolgu, 2, 10, raf]]);
      await bitir(id, 12);
      if (gec || tur === "sonra_cikti") {
        const belge = await belgeYaz(20);
        if (raftaVar) await yanitla(id, belge, tur !== "cikti");
        else assert.deepEqual(await sorular(id), []);
      }
      await uygulat(id, { bulunamayan: "sifirla", kalan: "birak" });
      const kasada = kasa.stok(null, urun);
      await kasa.ozet();
      const girdi = { secilen: [{ belge: ilk, ad: `Köşe ${raf}` }] };
      const o = await tp.toplamaOnizle(kisi.mudur, SUBE, null, girdi, db);
      const x = o.satirlar.find((z) => z.urunId === urun);
      const { id: toplama } = await tp.toplamayiYaz(kisi.mudur, SUBE, null, girdi, o.oz, db);
      await kasa.sonuc(toplama);
      assert.equal(await kasa.uygula(toplama), "uygulandi");
      return { kasada, bolumler: x?.bolumler.map((z) => z[1]), toplam: x?.toplam, fark: x?.fark, enCok: x?.enCokFark, son: kasa.stok(null, urun), depoda: kasa.stok(depo, urun) };
    };
    for (const tur of ["cikti", "geldi"] as const) {
      for (const raftaVar of [true, false]) {
        const [zamaninda, gec] = [await dene(tur, raftaVar, false), await dene(tur, raftaVar, true)];
        // Yanıt malın sayılanların içinde olduğunu da söyler: zamanında gelen 6 adet köşede de olabilirdi, burada rakam kesindir
        const beklenen = tur === "geldi" && raftaVar ? { ...zamaninda, enCok: zamaninda.fark } : zamaninda;
        assert.deepEqual(gec, beklenen, `${tur}, rafta ${raftaVar ? "var" : "yok"}`);
      }
    }
    // Sayıldı, sonra çıktı: toplam bir kez düşer
    const sonra = await dene("sonra_cikti", true, true);
    assert.deepEqual([sonra.son, sonra.depoda], [42, 6]);
  });

  test("Sayımları topla bir belgenin her ürününü kendi yanıtıyla okur: bulunmayanın yanıtı bulunana geçmez", async () => {
    for (const [a, c] of [[6, 3], [3, 6]] as const) {
      await magazayiKapat();
      const depo = await depoAc();
      const raf = await bolumAc(null);
      const [bulunan, bulunmayan, dolgu] = [await urunAc(), await urunAc(), await urunAc()];
      const { id: ilk } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam" }, db);
      await erkenAc(ilk);
      await okut(ilk, [[bulunan, 18, 2], [bulunmayan, 9, 2], [dolgu, 1, 2]]);
      await saatinde(3, () => b.sayimiBitir(kisi.personel, ilk, db));
      await kasa.sonuc(ilk);
      await b.sayimiOnayla(kisi.mudur, ilk, await bakilmisOnay(b, kisi.mudur, ilk, "degistirme", db), db);
      assert.equal(await kasa.uygula(ilk), "uygulandi");
      // Bölümsüz'de duran ürün sayıma özetten girer
      await kasa.ozet();
      const id = await sayimAc(null, [raf]);
      await okut(id, [[bulunan, 30, 10, raf], [dolgu, 2, 10, raf]]);
      await bitir(id, 12);
      const belge = await uygulanan(transfer(null, depo), [[bulunan, a], [bulunmayan, c]], 20);
      await yanitla(id, belge, true);
      await uygulat(id, { bulunamayan: "sifirla", kalan: "birak" });
      await kasa.ozet();
      const girdi = { secilen: [{ belge: ilk, ad: `Köşe ${raf}` }] };
      const o = await tp.toplamaOnizle(kisi.mudur, SUBE, null, girdi, db);
      const { id: toplama } = await tp.toplamayiYaz(kisi.mudur, SUBE, null, girdi, o.oz, db);
      await kasa.sonuc(toplama);
      assert.equal(await kasa.uygula(toplama), "uygulandi");
      assert.deepEqual([kasa.stok(null, bulunan), kasa.stok(null, bulunmayan)], [48 - a, 9 - c], `${a} ve ${c}`);
    }
  });

  // ---------------------------------------------------------------- Ters sıra: sayım önce onaylandı

  test("Tamamla penceresi: belge açıldıktan sonra aynı yerde sayılıp onaylanan ürünü söyler, engellemez", async () => {
    await magazayiKapat();
    const [depo, baska] = [await depoAc(), await depoAc()];
    const [reyon, raf] = [await bolumAc(null), await bolumAc(depo)];
    const [urun, diger, sayilmayan] = [await urunAc(), await urunAc(), await urunAc()];
    /** Açık belge: `an` dakikasında açılmış, malı okutulmuş */
    const taslak = async (ac: Record<string, unknown>, an: number, l: readonly number[] = [urun, diger, sayilmayan]) => {
      const { id } = await b.belgeAc(kisi.mudur, SUBE, ac as Ac, db);
      await db.update(s.magazaStokBelgeleri).set({ acildiAt: dk(an) }).where(eq(s.magazaStokBelgeleri.id, id));
      await okut(id, l.map((u) => [u, 4, an + 0.5] as const), kisi.mudur);
      return id;
    };
    const uyari = async (id: number, kim = kisi.personel) => (await b.tamamlamaOnizlemesi(kim, id, SUBE, db)).sayildi;
    const [once, sonra, baskaYer, tasima, iade] = [await taslak(malKabul(depo), 5), await taslak(malKabul(depo), 11), await taslak(malKabul(baska), 5), await taslak(transfer(null, depo), 5), await taslak({ tur: "cikis", neden: "hasar", depo }, 5)];
    const say = async (yer: Yer, bolum: number, l: readonly Okutma[]) => {
      const id = await sayimAc(yer, [bolum]);
      await okut(id, l);
      await bitir(id, 14);
      return id;
    };
    const depoda = await say(depo, raf, [[urun, 4, 10, raf], [diger, 2, 10, raf]]);
    assert.equal(await uyari(once), undefined, "onaylanmamış sayım belgeyi kendi onayında sorar");
    await uygulat(depoda, HEPSI);
    const adlar = async (l: readonly number[]) => (await db.select({ ad: s.perakendeUrunler.ad }).from(s.perakendeUrunler).where(inArray(s.perakendeUrunler.id, [...l]))).map((x) => x.ad).sort();
    const depoAdi = (await db.select({ ad: s.magazaDepolari.ad }).from(s.magazaDepolari).where(eq(s.magazaDepolari.id, depo)))[0].ad;
    const giris = { yon: "giris", yer: depoAdi, sayimlar: [depoda], urunler: await adlar([urun, diger]) };
    for (const kim of [kisi.personel, kisi.mudur]) assert.deepEqual((await uyari(once, kim))?.map((x) => ({ ...x, urunler: [...x.urunler].sort() })), [giris], kim.role);
    assert.deepEqual([await uyari(sonra), await uyari(baskaYer)], [undefined, undefined]);
    assert.deepEqual((await uyari(tasima))?.map((x) => [x.yon, x.yer, x.sayimlar]), [["giris", depoAdi, [depoda]]]);
    assert.deepEqual((await uyari(iade))?.map((x) => [x.yon, x.yer]), [["cikis", depoAdi]]);
    // Kaynağı da sayılınca transfer iki ucu da söyler
    const magazada = await say(null, reyon, [[urun, 3, 12, reyon]]);
    // Öbür testlerin malı aynı dakikalarda oynadı: bulunmayanı beklesin
    await uygulat(magazada, { bulunamayan: "sifirla", kalan: "birak" });
    assert.deepEqual((await uyari(tasima))?.map((x) => [x.yon, x.yer, x.sayimlar, x.urunler.length]), [["cikis", null, [magazada], 1], ["giris", depoAdi, [depoda], 2]]);
    // Uyarı engel değildir
    await b.belgeyiTamamla(kisi.mudur, once, db, null, null, [urun, diger, sayilmayan]);
    assert.equal(await uyari(once), undefined, "tamamlanan belgede söylenmez");
  });
});
