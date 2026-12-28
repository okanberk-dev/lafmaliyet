// Mağaza'nın bölüm sayımı (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri) gerçek eylemlerle, gerçek Postgres'te; iç depo kullanmayan
// mağazada. Kasa zamanlı bir benzetimdir (tests/helpers/zamanli-kasa.ts), satışı da kendisi yazar. Saf eşi tests/yer-toplami.test.ts.
// - aynı ad yalnız kendi adedini değiştirir, yeni ad toplama eklenir, sayılmayan bölüm olduğu gibi kalır;
// - satış, iade, mal girişi ve transferle; sayarken satılan ürün; kasadan geç gelen belge; arşivlenen bölüm;
// - rastgele mağaza: bir tam turdan sonra kasadaki toplam rafta duran maldır;
// - tam sayım: bölümle okutulursa bölümler ona uyar, bölümsüz okutulursa kayıtları değişmez;
// - telefonda yazılıp numarasını beklemeyen ad: iki telefon, iki gönderim, arşivdeki ad, barkoda benzeyen ad, raf notu.
//
// MAGAZA_BOLUM_SAYIMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda
// kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-bolum-sayimi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, test } from "node:test";

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { bolumOnayBulgulari, onayEngeli, onayiHesapla, type BolumOnayCevaplari } from "../src/lib/perakende/bolum-onayi";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { okutmaGonderimiSemasi } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.MAGAZA_BOLUM_SAYIMI_TEST_DATABASE_URL;
const DB_NAME = `lm_magaza_bolum_sayimi_${process.pid}`;
const SUBE = "nairobi";
const KASA = "KASA-nairobi-B1";
const M = magazaHata.tr.belge.bolumSayimi;
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim"] };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
type Satir = [urun: number, adet: number, bolum?: number | null];

describe("Mağaza'nın bölüm sayımı, veritabanında", { skip: !SERVER_URL && "MAGAZA_BOLUM_SAYIMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let bs: typeof import("../src/server/perakende/bolum-sayimi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let kasa: ZamanliKasa;
  const kisi = {} as Record<"mudur" | "personel", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "magaza-bolum-sayimi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const t = s.magazaStokBelgeleri;
    await db.update(t).set({ durum: "iptal" }).where(and(eq(t.branchId, SUBE), inArray(t.durum, ["sayiliyor", "kasada", "incelemede", "onaylandi"])));
  });

  const red = (p: Promise<unknown>, cumle: string) =>
    assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.stack);
      assert.equal(e.message, cumle);
      return true;
    });
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];

  let sira = 0;
  /** Sanal saat: testin başından elli saat önce, dakikayla */
  const BAS = Date.now() - 50 * 3_600_000;
  const dk = (n: number) => new Date(BAS + Math.round(n * 60_000));

  const bolumAc = async (...adlar: string[]) => {
    const out: number[] = [];
    for (const ad of adlar) out.push((await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: `${ad} ${++sira}` }, db)).id);
    return out;
  };
  const arsivle = async (id: number, an: number) => {
    const h = s.magazaStokBolumHareketleri;
    const [{ son }] = await db.select({ son: sql<number>`coalesce(max(${h.id}), 0)::int` }).from(h);
    await y.bolumArsivle(kisi.mudur, SUBE, null, id, db);
    await db.update(h).set({ an: dk(an) }).where(and(eq(h.bolumId, id), sql`${h.id} > ${son}`));
  };
  /** Önceki testin bölümleri ve stoğu kapanır: "bütün bölümler" ve "bulunmayanlar" yalnız bu testinkiler */
  const temizle = async (an = 0) => {
    for (const x of await y.depolarinBolumleri(db, SUBE, [null])) if (!x.arsiv) await arsivle(x.id, an);
    kasa.hareketler = [];
    await kasa.ozet();
  };
  const urunAc = async (n = 1) =>
    (
      await db
        .insert(s.perakendeUrunler)
        .values(Array.from({ length: n }, () => ({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `86${String(sira).padStart(11, "0")}`, fiyat: 1_000_00 })))
        .returning({ id: s.perakendeUrunler.id })
    ).map((x) => x.id);
  const CIHAZ = "telefon-otieno-1";
  const okut = async (belge: number, l: Satir[], an?: number, o: { kim?: Kisi; cihaz?: string; ad?: string } = {}) => {
    const gonderim = new Date().toISOString();
    const zaman = an === undefined ? gonderim : dk(an).toISOString();
    const olaylar = l.map(([urunId, adet, bolumId]) => ({ id: randomUUID(), zaman, adet, urunId, ...(bolumId === undefined ? {} : { bolumId }), ...(o.ad === undefined ? {} : { bolum: o.ad }) }));
    const govde = { cihaz: o.cihaz ?? CIHAZ, cihazAdi: "Zebra 1", gonderim, olaylar };
    assert.ok(okutmaGonderimiSemasi.safeParse(govde).success);
    const r = await b.okutmalariYaz(o.kim ?? kisi.personel, belge, govde, db);
    assert.equal(r.yazilan, olaylar.length, JSON.stringify(r));
    return { ids: olaylar.map((x) => x.id), govde };
  };
  const erkenAc = (id: number) => db.update(s.magazaStokBelgeleri).set({ acildiAt: dk(-30) }).where(eq(s.magazaStokBelgeleri.id, id));
  /** Bitiş anı sanal saate çekilir: boş denen bölümün bakıldığı an da */
  const bitir = async (id: number, an: number) => {
    const { sayimBolumleri: sb } = await belgeOku(id);
    if (sb) await db.update(s.magazaStokBelgeleri).set({ sayimBolumleri: { ...sb, bolumler: sb.bolumler.map((x) => (x.bakildi === undefined ? x : { ...x, bakildi: Math.min(x.bakildi, dk(an).getTime()) })) } }).where(eq(s.magazaStokBelgeleri.id, id));
    const gercek = Date.now;
    Date.now = () => dk(an).getTime();
    const D = globalThis.Date;
    try {
      globalThis.Date = class extends D {
        constructor(...a: unknown[]) {
          super(...((a.length ? a : [dk(an).getTime()]) as [number]));
        }
      } as DateConstructor;
      await b.sayimiBitir(kisi.personel, id, db);
    } finally {
      globalThis.Date = D;
      Date.now = gercek;
    }
  };
  /** Mağaza'nın mal belgesi, `an` dakikasında tamamlanmış: artı mal kabul, eksi stok çıkışı */
  const malBelgesi = async (l: [number, number][], an: number) => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, l[0][1] > 0 ? { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" } : { tur: "cikis", neden: "hasar" }, db);
    await erkenAc(id);
    await okut(id, l.map(([u, n]) => [u, Math.abs(n)]), an, { kim: kisi.mudur });
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, l.map(([u]) => u));
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(an) }).where(eq(s.magazaStokBelgeleri.id, id));
    return id;
  };
  const mal = async (l: [number, number][], an: number) => assert.equal(await kasa.uygula(await malBelgesi(l, an)), "uygulandi");
  const sat = (urun: number, n: number, an: number) => kasa.oyna(null, urun, dk(an).getTime(), -n);

  const sayimAc = async (bolumler: number[]) => {
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", bolumler }, db);
    await erkenAc(id);
    return id;
  };
  const ekran = async (id: number, c: BolumOnayCevaplari = {}) => {
    const o = (await bs.bolumOnayiOku(kisi.mudur, id, SUBE, db))!;
    assert.ok(o, "onay ekranı açık");
    const satirlar = onayiHesapla(o.satirlar, c, o.tamami);
    const bilinmeyenler = await b.bilinmeyenBarkodlar(db, id);
    return { o, satirlar, engel: onayEngeli(satirlar, c, o.tamami), ...bolumOnayBulgulari(satirlar, { onceki: new Map(o.onceki), telefonlar: o.telefonlar, yolda: o.yolda, bilinmeyenler }) };
  };
  /** Onay ekranının ilk çizimi */
  const ciz = async (id: number, dil: "tr" | "en") => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
    const { BolumOnayPaneli } = await import("../src/components/magaza/bolum-onay-paneli");
    const { o } = await ekran(id);
    return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => {} } as never }, createElement(BolumOnayPaneli, { belgeId: id, surum: 1, dil, yerel: "tr-TR", onay: o, egitim: false, kasa: "destekliyor" as never })));
  };
  const onayla = async (id: number, c: BolumOnayCevaplari = {}) => {
    const { surum } = await belgeOku(id);
    const e = await ekran(id, c);
    return b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum, bakilan: e.isaretler, bolum: c as Parameters<typeof b.sayimiOnayla>[2]["bolum"] }, db);
  };
  /** Bölümleri `an` dakikasından başlayarak sayar (bölüm başına bir dakika) ve kasada uygular. `bulunan`: bölüm → ürün → adet */
  const say = async (bulunan: [bolum: number, l: [urun: number, adet: number][]][], an: number, c: BolumOnayCevaplari = { bulunamayan: "sifirla", kalan: "eksik" }, arada?: (i: number, an: number) => void | Promise<void>) => {
    const id = await sayimAc(bulunan.map(([x]) => x));
    for (const [i, [bolum, l]] of bulunan.entries()) {
      const dolu = l.filter(([, n]) => n > 0);
      if (dolu.length) await okut(id, dolu.map(([u, n]) => [u, n, bolum]), an + i);
      else await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: bolum, durum: "bos" }] }, db);
      await arada?.(i, an + i);
    }
    // Boş denen bölümün anı sanal saate
    const { sayimBolumleri: sb } = await belgeOku(id);
    await db.update(s.magazaStokBelgeleri).set({ sayimBolumleri: { ...sb!, bolumler: sb!.bolumler.map((x) => (x.bakildi === undefined ? x : { ...x, bakildi: dk(an + bulunan.findIndex((q) => q[0] === x.id)).getTime() })) } }).where(eq(s.magazaStokBelgeleri.id, id));
    await bitir(id, an + bulunan.length);
    await kasa.sonuc(id);
    await onayla(id, c);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  const kayit = async (urun: number, bolumler: number[]) => {
    const m = (await y.bolumBakiyeleri(db, SUBE, { depoIds: [null], urunIds: [urun] })).get(null)?.get(urun) ?? new Map<number, number>();
    return bolumler.map((x) => m.get(x) ?? 0);
  };
  const bekle = async (urun: number, bolumler: number[], adetler: number[], toplam: number, ad: string) => assert.deepEqual({ adetler: await kayit(urun, bolumler), toplam: kasa.stok(null, urun) }, { adetler, toplam }, ad);

  // ---------------------------------------------------------------- Kural

  test("aynı ad yalnız kendi adedini değiştirir, yeni ad toplama eklenir, sayılmayan bölüm olduğu gibi kalır", async () => {
    const [k1, k2] = await bolumAc("Koridor", "Kasa arkası");
    const [havlu, nevresim] = await urunAc(2);
    await say([[k1, [[havlu, 5], [nevresim, 2]]]], 10);
    await bekle(havlu, [k1, k2], [5, 0], 5, "ilk bölüm");
    await say([[k2, [[havlu, 4]]]], 20);
    await bekle(havlu, [k1, k2], [5, 4], 9, "yeni ad toplama eklenir");
    await bekle(nevresim, [k1, k2], [2, 0], 2, "sayılmayan bölümün ürünü değişmez");
    await say([[k1, [[havlu, 3], [nevresim, 2]]]], 30);
    await bekle(havlu, [k1, k2], [3, 4], 7, "aynı ad yalnız kendi adedini değiştirir");
    const c = (await kasa.cikti((await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).orderBy(desc(s.magazaStokBelgeleri.id)).limit(1))[0].id)).c as unknown as Record<string, unknown>;
    assert.equal(c.kapsam, "bolum", "kasa bugünkü kısmi sayımı görür");
    assert.equal("depo" in c, false);
  });

  test("satış bölüm söylemez: sayılan bölümün adedi yerine geçer, satılan iki kez düşülmez", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [u] = await urunAc();
    await say([[k1, [[u, 5]]], [k2, [[u, 4]]]], 100);
    await bekle(u, [k1, k2], [5, 4], 9, "iki bölüm bir sayımda");
    sat(u, 2, 110);
    await bekle(u, [k1, k2], [5, 4], 7, "satış bölümlere yazılmaz");
    await say([[k1, [[u, 3]]]], 120);
    await bekle(u, [k1, k2], [3, 4], 7, "ikisi de k1'den satılmış");
    sat(u, 1, 125);
    await say([[k1, [[u, 3]]]], 130);
    await bekle(u, [k1, k2], [3, 4], 6, "k1 tamam: biri öbür bölümden çıkmış, toplam değişmez");
    await say([[k2, [[u, 3]]]], 140);
    await bekle(u, [k1, k2], [3, 3], 6, "öbür bölüm sayılınca satış yerini bulur");
  });

  test("bulunmayan mal satışla açıklanmıyorsa sorulur; satış açıklıyorsa sorulmaz", async () => {
    await temizle();
    const [k1] = await bolumAc("Koridor");
    const [satilan, kayip] = await urunAc(2);
    await say([[k1, [[satilan, 3], [kayip, 3]]]], 200);
    sat(satilan, 3, 205);
    const id = await sayimAc([k1]);
    await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: k1, durum: "bos" }] }, db);
    await bitir(id, 220);
    await kasa.sonuc(id);
    const e = await ekran(id);
    assert.equal(e.o.magaza, true);
    assert.deepEqual(e.engel, { ne: "bulunamayan", urun: 1 });
    assert.deepEqual(e.satirlar.filter((x) => x.sonuc?.durum === "yanit").map((x) => [x.urunId, x.sonuc!.bulunamayan]), [[kayip, 3]]);
    await red(onayla(id), M.bulunamayan(1));
    await onayla(id, { bulunamayan: "sifirla" });
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(satilan, [k1], [0], 0, "satılan");
    await bekle(kayip, [k1], [0], 0, "kayıp");
  });

  test("bütün bölümler gezildi: hiçbirinde olmayan mal sorulur; biri hiç gezilmediyse sorulmaz", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [u] = await urunAc();
    await mal([[u, 12]], 300);
    const ilk = await sayimAc([k1]);
    await okut(ilk, [[u, 5, k1]], 310);
    await bitir(ilk, 312);
    await kasa.sonuc(ilk);
    assert.equal((await ekran(ilk)).engel, null, "öbür bölüm hiç sayılmadı");
    await onayla(ilk);
    await kasa.uygula(ilk);
    await bekle(u, [k1, k2], [5, 0], 12, "yedisi henüz bir bölümde sayılmadı");
    const iki = await sayimAc([k2]);
    await okut(iki, [[u, 4, k2]], 320);
    await bitir(iki, 322);
    await kasa.sonuc(iki);
    const e = await ekran(iki);
    assert.deepEqual(e.engel, { ne: "kalan", urun: 1 });
    assert.equal(e.satirlar[0].sonuc!.bolumsuzSonra, 3);
    await red(onayla(iki), M.kalanMagaza);
    await onayla(iki, { kalan: "eksik" });
    await kasa.uygula(iki);
    await bekle(u, [k1, k2], [5, 4], 9, "eksik sayıldı");
  });

  test("bölümleri tek tek sayarak hiçbir bölümde olmayan ürün 0'a inmez; hepsi bir sayımda sayılınca sorulur", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [u, dolgu] = await urunAc(2);
    await mal([[u, 6]], 400);
    await say([[k1, [[dolgu, 1]]]], 410);
    await say([[k2, [[dolgu, 1]]]], 420);
    assert.equal(kasa.stok(null, u), 6, "satırı yoktur, sorulmaz");
    await kasa.ozet();
    await say([[k1, [[dolgu, 1]]], [k2, [[dolgu, 1]]]], 430);
    assert.equal(kasa.stok(null, u), 0);
  });

  // ---------------------------------------------------------------- Hareketler

  test("sayarken satılan ürün: birden çok bölümde eksik düşülmez, sıradaki sayım kesinleştirir; tek bölümde kasa kendisi düşer", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [u, tek] = await urunAc(2);
    await say([[k1, [[u, 5], [tek, 5]]], [k2, [[u, 4]]]], 500);
    // k1 sayıldıktan sonra k2'den biri satılır, k2'de üç bulunur
    await say([[k1, [[u, 5], [tek, 5]]], [k2, [[u, 3]]]], 520, { kalan: "eksik" }, (i, an) => void (i === 0 && (sat(u, 1, an + 0.5), sat(tek, 2, an + 0.5))));
    await bekle(u, [k1, k2], [5, 3], 8, "satılan bir kez düştü");
    await bekle(tek, [k1, k2], [5, 0], 3, "okutmadan sonraki satışı kasa düşer");
    await say([[k1, [[tek, 3], [u, 5]]], [k2, [[u, 3]]]], 540);
    await bekle(u, [k1, k2], [5, 3], 8, "sakin sayım aynı toplam");
    await bekle(tek, [k1, k2], [3, 0], 3, "sakin sayım aynı toplam");
  });

  test("mal girişi ve çıkışı: gelen mal bulununca toplam artmaz; bulunmayan sorulur", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [u] = await urunAc();
    await say([[k1, [[u, 5]]], [k2, [[u, 1]]]], 600);
    await mal([[u, 4]], 605);
    await bekle(u, [k1, k2], [5, 1], 10, "gelen mal henüz bir bölümde sayılmadı");
    await say([[k1, [[u, 9]]]], 610);
    await bekle(u, [k1, k2], [9, 1], 10, "gelen mal k1'de bulundu");
    await mal([[u, -2]], 615);
    await say([[k1, [[u, 7]]]], 620);
    await bekle(u, [k1, k2], [7, 1], 8, "çıkan mal k1'den");
  });

  test("denemede giren mal hesaba girmez: bulunmayan yine sorulur", async () => {
    await temizle();
    const [k1] = await bolumAc("Koridor");
    const [u, dolgu] = await urunAc(2);
    await say([[k1, [[u, 5], [dolgu, 1]]]], 640);
    const gercek = [...kasa.hareketler];
    const deneme = await malBelgesi([[u, 4]], 645);
    assert.equal(await kasa.uygula(deneme), "uygulandi");
    // Eski kasada denemedeyken uygulanmış gibi: gerçek stoğa girmez
    await db.update(s.magazaStokBelgeleri).set({ egitim: true, kasaKimligi: "KASA-eski-0", cekildiAt: null, uygulandiAt: dk(645) }).where(eq(s.magazaStokBelgeleri.id, deneme));
    kasa.hareketler = gercek;
    const id = await sayimAc([k1]);
    await okut(id, [[dolgu, 1, k1]], 650);
    await bitir(id, 652);
    await kasa.sonuc(id);
    // Girseydi, kasada karşılığı olmayan dört adet satılmış sanılır, bulunmayanın dördü sorulmazdı
    assert.deepEqual((await ekran(id)).satirlar.filter((x) => x.urunId === u).map((x) => [x.sonuc!.durum, x.sonuc!.bulunamayan]), [["yanit", 5]]);
    await onayla(id, { bulunamayan: "sifirla", kalan: "eksik" });
    await kasa.uygula(id);
    await bekle(u, [k1], [0], 0, "beşi de eksik");
  });

  test("sayım onay beklerken kasadan geç gelen belge: sayım yeniden kasaya gider, sonra doğru toplam", async () => {
    await temizle();
    const [k1] = await bolumAc("Koridor");
    const [u] = await urunAc();
    await say([[k1, [[u, 5]]]], 700);
    const gec = await malBelgesi([[u, 3]], 705);
    const id = await sayimAc([k1]);
    await okut(id, [[u, 8, k1]], 710);
    await bitir(id, 712);
    await kasa.sonuc(id);
    await red(onayla(id), M.bekleyenBelge(`Ürün ${sira}`, gec));
    await kasa.uygula(gec);
    await red(onayla(id), M.kasayaDonduMagaza);
    assert.equal((await belgeOku(id)).durum, "kasada");
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(u, [k1], [8], 8, "üç geldi, beş vardı");
  });

  test("arşivlenen bölümün malı toplamda kalır; başka bölümde bulununca iki kez sayılmaz", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [u] = await urunAc();
    await say([[k1, [[u, 5]]], [k2, [[u, 4]]]], 800);
    await arsivle(k2, 805);
    await bekle(u, [k1, k2], [5, 0], 9, "stok değişmez");
    await say([[k1, [[u, 9]]]], 810);
    await bekle(u, [k1, k2], [9, 0], 9, "mal k1'e taşınmış");
  });

  test("iptal edilen sayım hiçbir şey değiştirmez; baştan sayılan ürün yalnız yeni okutmasıyla girer", async () => {
    await temizle();
    const [k1] = await bolumAc("Koridor");
    const [u] = await urunAc();
    await say([[k1, [[u, 5]]]], 850);
    const bos = await sayimAc([k1]);
    await okut(bos, [[u, 50, k1]], 855);
    await b.belgeyiIptalEt(kisi.mudur, bos, "Yanlış raf", db);
    await bekle(u, [k1], [5], 5, "iptal");
    const id = await sayimAc([k1]);
    await okut(id, [[u, 5, k1]], 860);
    await bitir(id, 862);
    await kasa.sonuc(id);
    const { surum } = await belgeOku(id);
    await bs.urunleriBastanSay(kisi.mudur, id, { surum, urunler: [u] }, db);
    await okut(id, [[u, 4, k1]]);
    await b.sayimiBitir(kisi.personel, id, db);
    await kasa.sonuc(id);
    await onayla(id);
    await kasa.uygula(id);
    await bekle(u, [k1], [4], 4, "baştan");
  });

  test("rastgele mağaza: bir tam turdan sonra kasadaki toplam rafta duran maldır", async () => {
    await temizle();
    let tohum = 41;
    const r = () => {
      tohum = (Math.imul(tohum, 1103515245) + 12345) & 0x7fffffff;
      return tohum / 0x7fffffff;
    };
    const n = (k: number) => Math.floor(r() * k);
    const bolumler = await bolumAc("Koridor", "Vitrin", "Kasa arkası");
    const urunler = await urunAc(25);
    const raf = new Map(urunler.map((u) => [u, bolumler.map(() => n(7))]));
    for (const u of urunler) if (r() < 0.7) kasa.oyna(null, u, dk(-100).getTime(), n(15));
    await kasa.ozet();
    const satis = (an: number) => {
      const u = urunler[n(urunler.length)];
      const l = raf.get(u)!;
      const i = n(3);
      if (!l[i]) return;
      const k = 1 + n(Math.min(2, l[i]));
      l[i] -= k;
      sat(u, k, an);
    };
    let an = 1000;
    const bulunan = (secim: number[]) => secim.map((i): [number, () => [number, number][]] => [bolumler[i], () => urunler.map((u): [number, number] => [u, raf.get(u)![i]])]);
    for (let tur = 0; tur < 14; tur++) {
      const secim = tur < 3 ? [tur] : tur === 3 ? [0, 1, 2] : [0, 1, 2].filter(() => r() < 0.5);
      if (!secim.length) secim.push(n(3));
      for (let k = 0; k < 6; k++) satis(an + k);
      if (r() < 0.6) {
        const gelen = new Map<number, number>();
        for (let k = 0; k < 4; k++) {
          const u = urunler[n(urunler.length)];
          const q = 1 + n(5);
          raf.get(u)![n(3)] += q;
          gelen.set(u, (gelen.get(u) ?? 0) + q);
        }
        await mal([...gelen], an + 8);
      }
      // Her bölüm okutulduğu anda sayılır; aradaki satış sayılmış ya da sayılacak bölümden olabilir
      const id = await sayimAc(secim.map((i) => bolumler[i]));
      for (const [k, [bolum, l]] of bulunan(secim).entries()) {
        const dolu = l().filter(([, q]) => q > 0);
        await okut(id, dolu.map(([u, q]) => [u, q, bolum]), an + 20 + k * 3);
        satis(an + 21.5 + k * 3);
      }
      await bitir(id, an + 40);
      await kasa.sonuc(id);
      await onayla(id, { bulunamayan: "sifirla", kalan: "eksik" });
      assert.equal(await kasa.uygula(id), "uygulandi", `tur ${tur}`);
      await kasa.ozet();
      if (tur >= 3) {
        const yanlis = urunler.filter((u) => kasa.stok(null, u) !== raf.get(u)!.reduce((a, q) => a + q, 0));
        // Sayarken satılan ve o sayımda eksik çıkan ürün sıradaki sayıma kalabilir; sakin turda hepsi doğrudur
        assert.ok(yanlis.length <= 1, `tur ${tur}: ${JSON.stringify(yanlis.map((u) => [u, kasa.stok(null, u), raf.get(u)]))}`);
      }
      an += 60;
    }
    await say(bulunan([0, 1, 2]).map(([x, l]) => [x, l()]), an);
    for (const u of urunler) await bekle(u, bolumler, raf.get(u)!, raf.get(u)!.reduce((a, q) => a + q, 0), `ürün ${u}`);
  });

  // ---------------------------------------------------------------- Tam sayım

  const tamSay = async (l: Satir[], an: number, karar: "sifirla" | "degistirme" = "degistirme") => {
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    await erkenAc(id);
    await okut(id, l, an);
    await bitir(id, an + 2);
    await kasa.sonuc(id);
    await b.sayimiOnayla(kisi.mudur, id, await bakilmisOnay(b, kisi.mudur, id, karar, db), db);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };

  test("tam sayım: bölümle okutulursa bölümler ona uyar, bölümsüz okutulursa birkaç bölümdeki kayıt durur; sıradaki bölüm sayımı doğru", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [u] = await urunAc();
    await say([[k1, [[u, 5]]], [k2, [[u, 4]]]], 2100);
    sat(u, 3, 2105);
    await tamSay([[u, 6]], 2110);
    await bekle(u, [k1, k2], [5, 4], 6, "bölümsüz tam sayım: üçünün hangi bölümden çıktığı bilinmiyor");
    await say([[k1, [[u, 2]]]], 2120);
    await bekle(u, [k1, k2], [2, 4], 6, "üçü de k1'denmiş");
    await tamSay([[u, 7, k1], [u, 1, k2]], 2130);
    await bekle(u, [k1, k2], [7, 1], 8, "bölümlü tam sayım bölümleri de yazar");
    await say([[k2, [[u, 3]]]], 2140);
    await bekle(u, [k1, k2], [7, 3], 10, "sonra yalnız k2");
  });

  test("bölümsüz tam sayımdan sonra: bölümün eski adedi yalnız üst sınırdır, eksiği sessizce düşülmez, sorulur", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Kasa arkası", "Koridor");
    const [u, satilan] = await urunAc(2);
    await say([[k1, [[u, 5], [satilan, 5]]], [k2, [[u, 4], [satilan, 4]]]], 2300);
    sat(u, 1, 2305);
    await mal([[u, 3], [satilan, 3]], 2306);
    await tamSay([[u, 11], [satilan, 12]], 2310);
    await bekle(u, [k1, k2], [5, 4], 11, "tam sayım: satışla gelen mal birbirine karıştı");
    sat(satilan, 1, 2315);
    const id = await sayimAc([k1]);
    await okut(id, [[u, 4, k1], [satilan, 4, k1]], 2320);
    await bitir(id, 2321);
    await kasa.sonuc(id);
    const e = await ekran(id);
    assert.deepEqual(e.engel, { ne: "bulunamayan", urun: 1 }, "tam sayımdan sonra satılan sorulmaz");
    assert.deepEqual(e.satirlar.filter((x) => x.sonuc?.durum === "yanit").map((x) => [x.urunId, x.sonuc!.bulunamayan]), [[u, 1]]);
    const html = await ciz(id, "tr");
    assert.match(html, /1 adet bulunamadı ve satışlar bunu açıklamıyor \(1 ürün\)/);
    assert.match(html, /önceki bölüm sayımında 5, şimdi 4\. Arada bölüm yazılmadan sayım yapıldı/);
    assert.doesNotMatch(html, /eski adedi kalsın/, "okutulan bölümün eski adedi kalamaz");
    assert.match(await ciz(id, "en"), /5 at the last section count, 4 now/);
    await red(onayla(id), M.bulunamayan(1));
    await onayla(id, { bulunamayan: "bolumsuz" });
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(u, [k1, k2], [4, 4], 11, "toplam doğru kaldı");
    await bekle(satilan, [k1, k2], [4, 4], 11, "satılan");
    // Yeniden sayılan bölüm artık eski değildir
    await say([[k1, [[u, 3], [satilan, 4]]]], 2330, {});
    await bekle(u, [k1, k2], [3, 4], 10, "bir eksik artık sorulmadan düşülür");
  });

  test("bölümsüz tam sayımdan sonra arşivlenen bölümün malı başka bölümde bulununca toplam artmaz", async () => {
    await temizle();
    const [k1, k2, k3] = await bolumAc("Kasa arkası", "Koridor", "Vitrin");
    const [u] = await urunAc();
    await say([[k1, [[u, 3]]], [k2, [[u, 5]]]], 2350);
    sat(u, 3, 2355);
    await tamSay([[u, 5]], 2360);
    // Koridordaki 4 vitrine taşındı, koridor arşivlendi
    await arsivle(k2, 2365);
    await say([[k3, [[u, 4]]]], 2370);
    await bekle(u, [k1, k2, k3], [3, 0, 4], 5, "vitrinde bulunan, arşivlenen bölümün malıdır");
    await say([[k1, [[u, 1]]]], 2380);
    await bekle(u, [k1, k3], [1, 4], 5, "eski adet yeniden sayılınca toplam yine tutar");
  });

  // Yardımın söylediği sınır (yardim-metin.ts › magaza-bolum-adlari): kasada eksi görünen, hiçbir yerde bulunmayan ürün
  test("eksi stoklu, hiçbir yerde olmayan ürün: bölümler tek tek sayılınca eksi kalır, hepsi birden sayılınca sıfırlanır", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Kasa arkası", "Koridor");
    const [u, yok] = await urunAc(2);
    sat(yok, 2, 2400);
    await say([[k1, [[u, 3]]]], 2410);
    await say([[k2, [[u, 1]]]], 2420);
    await bekle(yok, [k1, k2], [0, 0], -2, "tek tek");
    await kasa.ozet();
    await say([[k1, [[u, 3]]], [k2, [[u, 1]]]], 2430);
    await bekle(yok, [k1, k2], [0, 0], 0, "hepsi birden");
  });

  // ---------------------------------------------------------------- Numarasını beklemeyen ad

  test("telefonda yazılan ad: iki telefon ve iki gönderim tek bölüm; sayıma katılır, arşivdeki geri gelir", async () => {
    await temizle();
    const [k1] = await bolumAc("Koridor");
    const [u] = await urunAc();
    const id = await sayimAc([k1]);
    await okut(id, [[u, 5, k1]], 2200);
    const { govde } = await okut(id, [[u, 1, null]], 2201, { ad: "Dip köşe" });
    const tekrar = await b.okutmalariYaz(kisi.personel, id, govde, db);
    assert.deepEqual([tekrar.yazilan, tekrar.yinelenen], [0, 1]);
    await Promise.all([okut(id, [[u, 2, null]], 2202, { ad: "DİP KÖŞE", cihaz: "telefon-2" }), okut(id, [[u, 1, null]], 2202, { ad: " dip  köşe ", cihaz: "telefon-3" })]);
    const l = (await y.depolarinBolumleri(db, SUBE, [null])).filter((x) => /dip/i.test(x.ad.toLocaleLowerCase("tr")));
    assert.equal(l.length, 1);
    const sb = (await belgeOku(id)).sayimBolumleri!;
    assert.deepEqual(sb.bolumler.map((x) => [x.id, x.durum]), [[k1, "sayiliyor"], [l[0].id, "sayiliyor"]]);
    assert.equal(sb.varsayilan, null);
    await bitir(id, 2210);
    await kasa.sonuc(id);
    await onayla(id, { kalan: "eksik" });
    await kasa.uygula(id);
    await bekle(u, [k1, l[0].id], [5, 4], 9, "yeni ad toplama eklendi");
    await y.bolumArsivle(kisi.mudur, SUBE, null, l[0].id, db);
    const iki = await sayimAc([k1]);
    await okut(iki, [[u, 4, null]], 2220, { ad: "dip köşe" });
    assert.equal((await y.depolarinBolumleri(db, SUBE, [null])).find((x) => x.id === l[0].id)!.arsiv, false);
    assert.equal((await belgeOku(iki)).sayimBolumleri!.bolumler.length, 2);
  });

  test("yalnız I, İ, ı, i farkıyla yazılmış ad: iki telefonun paketleri de yazılır, bölüm tektir", async () => {
    await temizle();
    const [k1] = await bolumAc("Koridor");
    const [u] = await urunAc();
    const id = await sayimAc([k1]);
    await okut(id, [[u, 1, null]], 2230, { ad: "kapi içi", cihaz: "telefon-1" });
    await Promise.all([okut(id, [[u, 2, null]], 2231, { ad: "KAPI İÇİ", cihaz: "telefon-2" }), okut(id, [[u, 4, null]], 2231, { ad: "Kapı İçi", cihaz: "telefon-3" })]);
    const l = (await y.depolarinBolumleri(db, SUBE, [null])).filter((x) => /^kap/i.test(x.ad));
    assert.deepEqual(l.map((x) => x.ad), ["kapi içi"]);
    const o = s.magazaStokOkutmalari;
    assert.deepEqual((await db.select({ adet: o.adet }).from(o).where(and(eq(o.belgeId, id), eq(o.bolumId, l[0].id))).orderBy(o.adet)).map((x) => x.adet), [1, 2, 4]);
  });

  test("veritabanı adı yine de reddederse okutma paketi düşmez, yazı raf notunda kalır", async () => {
    await temizle();
    const [k1] = await bolumAc("Koridor");
    const [u] = await urunAc();
    const id = await sayimAc([k1]);
    await okut(id, [[u, 1, null]], 2240, { ad: "Ön raf" });
    // Uygulamanın karşılaştırmasından kaba bir dizin: "On raf" ile "Ön raf" veritabanında aynı ad
    const dizin = "magaza_depo_bolumleri_magaza_ad_uq";
    const [{ tanim }] = await db.$client<{ tanim: string }[]>`select indexdef tanim from pg_indexes where indexname = ${dizin}`;
    await db.$client.unsafe(`drop index ${dizin}; create unique index ${dizin} on magaza_depo_bolumleri (branch_id, translate(lower(ad), 'öÖ', 'oo')) where depo_id is null and not (ad ~ '^Koridor')`);
    try {
      const {
        ids: [okutma],
      } = await okut(id, [[u, 2, null]], 2241, { ad: "On raf" });
      const o = s.magazaStokOkutmalari;
      assert.deepEqual((await db.select({ bolum: o.bolum, bolumId: o.bolumId, adet: o.adet }).from(o).where(eq(o.id, okutma)))[0], { bolum: "On raf", bolumId: null, adet: 2 });
    } finally {
      await db.$client.unsafe(`drop index ${dizin}; ${tanim}`);
    }
  });

  test("ad olamayan yazı okutmayı düşürmez; kimliksiz raf notu not kalır; kapalı sayım bölüm açmaz", async () => {
    await temizle();
    const [k1] = await bolumAc("Koridor");
    const [u] = await urunAc();
    const adlar = async () => (await y.depolarinBolumleri(db, SUBE, [null])).length;
    const once = await adlar();
    const id = await sayimAc([k1]);
    const {
      ids: [okutma],
    } = await okut(id, [[u, 1, null]], 2300, { ad: "8690000000017" });
    const o = s.magazaStokOkutmalari;
    assert.deepEqual((await db.select({ bolum: o.bolum, bolumId: o.bolumId }).from(o).where(eq(o.id, okutma)))[0], { bolum: "8690000000017", bolumId: null });
    assert.equal(await adlar(), once);
    await b.belgeyiIptalEt(kisi.mudur, id, "Sınama bitti", db);
    await assert.rejects(okut(id, [[u, 1, null]], 2301, { ad: "Yeni raf" }));
    assert.equal(await adlar(), once);
    const { id: tam } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    await erkenAc(tam);
    await okut(tam, [[u, 2]], 2302, { ad: "Üst raf" });
    assert.equal(await adlar(), once, "raf notu bölüm olmaz");
    await okut(tam, [[u, 2, null]], 2303, { ad: "Üst raf" });
    assert.equal(await adlar(), once + 1, "bölüm adı olarak gönderilen ad bölüm olur");
  });

  // ---------------------------------------------------------------- Sayım açarken ve ekranlarda

  const GUN = { yerel: "tr-TR", saatDilimi: "Africa/Nairobi", dil: "tr" };
  const gun = (an: number) => dk(an).toLocaleDateString("tr-TR", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" });

  test("sayım açarken adlar ve son sayım günü; adet hiçbir yanıtta yok, deneme ve iptal gün yazmaz", async () => {
    await temizle();
    const yb = await import("../src/server/perakende/yer-bolumleri");
    const [k1, k2, k3, k4] = await bolumAc("Koridor", "Vitrin", "Kasa arkası", "Depo kapısı");
    const [u] = await urunAc();
    const oku = async () => new Map((await yb.sayilacakBolumler(kisi.personel, SUBE, [], GUN, db)).magaza.map((x) => [x.id, x]));
    assert.deepEqual([...(await oku()).values()].filter((x) => !x.arsiv).map((x) => [x.an, x.gun]), Array(4).fill([null, null]), "hiç sayılmadı");
    await say([[k1, [[u, 5]]]], 2400);
    // Sayılmadı denen bölüm sayılmış olmaz; iptal edilen ve denemede kalan sayım gün yazmaz
    const iki = await sayimAc([k1, k2]);
    await okut(iki, [[u, 5, k1]], 2410);
    await bs.sayimBolumleriniYaz(kisi.personel, iki, { durumlar: [{ id: k2, durum: "sayilmadi" }] }, db);
    await bitir(iki, 2412);
    await kasa.sonuc(iki);
    await onayla(iki);
    await kasa.uygula(iki);
    const iptal = await sayimAc([k3]);
    await okut(iptal, [[u, 1, k3]], 2420);
    await b.belgeyiIptalEt(kisi.mudur, iptal, "Yanlış yer", db);
    let l = await oku();
    assert.deepEqual([k1, k2, k3, k4].map((x) => l.get(x)!.gun), [gun(2412), null, null, null]);
    // Tam sayımda bölümüyle okutulan da sayılmıştır
    const tam = await tamSay([[u, 5, k1], [u, 2, k4]], 2430);
    l = await oku();
    assert.deepEqual([k1, k2, k3, k4].map((x) => l.get(x)!.an), [dk(2432).getTime(), null, null, dk(2432).getTime()]);
    await arsivle(k4, 2440);
    assert.equal((await oku()).get(k4)!.arsiv, true, "arşivdeki ad da gider: yazılınca geri önerilir");
    const yanit = JSON.stringify([await yb.sayilacakBolumler(kisi.personel, SUBE, [], GUN, db), await yb.sayimBolumAdlari(kisi.personel, SUBE, null, "tr", db)]);
    assert.doesNotMatch(yanit, /adet|miktar|urun|sayilan|beklenen/i, "kör sayım");

    // Yakında tam sayılmış yer: yalnız en yeni tam sayım, denemeninki ve iki haftadan eskisi değil
    const son = () => yb.sonTamSayimlar(kisi.personel, SUBE, [], GUN, db);
    assert.deepEqual(await son(), { magaza: { id: tam, gun: gun(2432) } });
    const t = s.magazaStokBelgeleri;
    await db.update(t).set({ egitim: true }).where(eq(t.id, tam));
    assert.notEqual((await son()).magaza?.id, tam);
    await db.update(t).set({ egitim: false, bittiAt: new Date(Date.now() - 15 * 86_400_000) }).where(eq(t.id, tam));
    assert.notEqual((await son()).magaza?.id, tam);
  });

  test("bölümler sayfası, Stok özeti'nin süzgeci ve Ürün bul aynı adedi yazar; satılan bilinmeyen bölümden çıkmıştır", async () => {
    await temizle();
    const yb = await import("../src/server/perakende/yer-bolumleri");
    const { stokOzetiEkrani } = await import("../src/server/perakende/stok-ozeti");
    const { urunKarti } = await import("../src/server/perakende/urun-bul");
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [iki, tek, yeni] = await urunAc(3);
    await say([[k1, [[iki, 5], [tek, 6]]], [k2, [[iki, 4]]]], 2500);
    sat(iki, 3, 2510);
    sat(tek, 2, 2510);
    await mal([[yeni, 8]], 2520);
    await kasa.ozet();
    const sayfa = await yb.magazaBolumleriniListele(kisi.mudur, SUBE, GUN, db);
    const satir = (id: number) => sayfa.bolumler.find((x) => x.id === id)!;
    assert.deepEqual([k1, k2].map((x) => [satir(x).urun, satir(x).adet, satir(x).gun]), [[2, 9, gun(2502)], [1, 4, gun(2502)]]);
    assert.deepEqual(sayfa.acik, { bilinmeyen: { urun: 1, adet: 3 }, sayilmayan: { urun: 1, adet: 8 } });
    const ozet = async (bolum: number | null) => (await stokOzetiEkrani(kisi.mudur, SUBE, { bolum }, db)).satirlar.filter((x) => [iki, tek, yeni].includes(x.id)).map((x) => [x.id, x.miktar]).sort((x, z) => x[0] - z[0]);
    assert.deepEqual([await ozet(k1), await ozet(k2), await ozet(null)], [[[iki, 5], [tek, 4]], [[iki, 4]], [[yeni, 8]]]);
    const kart = async (kim: Kisi, id: number) => JSON.stringify(await urunKarti(kim, SUBE, id, db));
    const ad = (id: number) => satir(id).ad;
    assert.ok((await kart(kisi.mudur, iki)).includes(ad(k1)));
    const kor = await sayimAc([k1]);
    assert.ok(!/"sayimda":5|"miktar":5/.test(await kart(kisi.personel, iki)), "açık sayımda personel adet görmez");
    await b.belgeyiIptalEt(kisi.mudur, kor, "Sınama bitti", db);
    // Sayfa ve bağlantısı yalnız stok.onay
    await red(yb.magazaBolumleriniListele(kisi.personel, SUBE, GUN, db), magazaHata.tr.belge.onayYok);
    await red(yb.magazaBolumuVar(kisi.personel, SUBE, db), magazaHata.tr.belge.onayYok);
    assert.equal(await yb.magazaBolumuVar(kisi.mudur, SUBE, db), true);
  });

  test("yeni bölüm adı: açarken ve sayarken, iki kez gelse de tek; bölüm sayımına katılır, katalogdaki kod ad olmaz", async () => {
    await temizle();
    const yb = await import("../src/server/perakende/yer-bolumleri");
    const ekle = (ad: string, belge: number | null = null, kim = kisi.personel) => yb.yeniBolumEkle(kim, SUBE, null, ad, belge, db);
    const { BOLUM_AD_BARKOD } = await import("../src/lib/perakende/depo-bolumu");
    const yeni = await ekle(`Koridor ${++sira}`);
    assert.equal(yeni.durum, "eklendi");
    assert.deepEqual(await ekle(yeni.ad.toLocaleUpperCase("tr")), { ...yeni, durum: "var" });
    await y.bolumArsivle(kisi.mudur, SUBE, null, yeni.id, db);
    assert.deepEqual(await ekle(yeni.ad), { ...yeni, durum: "geri_alindi" });
    await db.insert(s.perakendeUrunler).values({ branchId: SUBE, ad: "Kodlu havlu", barkod: "HVL-01", fiyat: 1_000_00 });
    await red(ekle("HVL-01"), BOLUM_AD_BARKOD);

    const id = await sayimAc([yeni.id]);
    const iki = await ekle(`Vitrin ${++sira}`, id);
    await ekle(iki.ad, id);
    assert.deepEqual((await belgeOku(id)).sayimBolumleri!.bolumler.map((x) => x.id), [yeni.id, iki.id]);
    await b.belgeyiIptalEt(kisi.mudur, id, "Sınama bitti", db);
    await red(ekle("Sonradan", id), magazaHata.tr.belge.kapali);

    const { id: tam } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    const uc = await ekle(`Kasa ${++sira}`, tam);
    assert.equal((await belgeOku(tam)).sayimBolumleri, null, "tam sayım bölüm sayımına dönmez");
    // Raf notu yazılan yer sonraki sayımda öneridir; adı bölüm olan önerilmez
    await erkenAc(tam);
    const [u] = await urunAc();
    await okut(tam, [[u, 2]], 2600, { ad: "Üst raf 7" });
    await okut(tam, [[u, 2]], 2601, { ad: uc.ad });
    await bitir(tam, 2610);
    await kasa.sonuc(tam);
    await b.sayimiOnayla(kisi.mudur, tam, await bakilmisOnay(b, kisi.mudur, tam, "degistirme", db), db);
    assert.equal(await kasa.uygula(tam), "uygulandi");
    assert.deepEqual((await yb.sayimBolumAdlari(kisi.personel, SUBE, null, "tr", db)).oneriler.filter((x) => x === "Üst raf 7" || x === uc.ad), ["Üst raf 7"]);
    assert.ok((await yb.bolumOnerileri(kisi.personel, SUBE, [], db)).magaza.includes("Üst raf 7"));
    // Aynı anda iki telefon: tek bölüm
    const l = await Promise.all([ekle("Merdiven altı"), ekle("MERDİVEN ALTI"), ekle(" merdiven  altı")]);
    assert.equal(new Set(l.map((x) => x.id)).size, 1);
  });

  test("sayımdan sonra tamamlanıp onayda yanıtlanan belge: sonraki bölüm sayımı belge sayımdan önce tamamlanmış gibi hesaplar", async () => {
    const { sayimBelgesiniYanitla } = await import("../src/server/perakende/sayim-belgeleri");
    let an = 0;
    const olc = async (stok: number, sayilan: number, adet: number, icinde: boolean | null, bulunan: number, baskaBolum: boolean) => {
      an += 100;
      await temizle();
      const [k1] = await bolumAc("Koridor", ...(baskaBolum ? ["Vitrin"] : []));
      const [u] = await urunAc();
      kasa.oyna(null, u, dk(an).getTime(), stok);
      // Yanıtsız: belge sayımdan önce tamamlanmış
      if (icinde === null) await mal([[u, adet]], an + 5);
      const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam" }, db);
      await erkenAc(id);
      await okut(id, [[u, sayilan, k1]], an + 10);
      await bitir(id, an + 11);
      await kasa.sonuc(id);
      if (icinde !== null) {
        const m = await malBelgesi([[u, adet]], an + 20);
        assert.equal(await kasa.uygula(m), "uygulandi");
        await sayimBelgesiniYanitla(kisi.mudur, id, { belge: m, icinde, surum: (await belgeOku(id)).surum }, db);
      }
      await b.sayimiOnayla(kisi.mudur, id, await bakilmisOnay(b, kisi.mudur, id, "degistirme", db), db);
      assert.equal(await kasa.uygula(id), "uygulandi");
      await bekle(u, [k1], [sayilan], sayilan, "sayımdan sonra");
      const iki = await sayimAc([k1]);
      await okut(iki, [[u, bulunan, k1]], an + 40);
      await bitir(iki, an + 41);
      await kasa.sonuc(iki);
      const { satirlar } = await ekran(iki);
      const x = satirlar.find((q) => q.urunId === u)!;
      // Rakam soru sormadan aynı çıkar: belge ne eksiği açıklar ne fazlayı
      await onayla(iki);
      assert.equal(await kasa.uygula(iki), "uygulandi");
      await bekle(u, [k1], [bulunan], bulunan, "bölüm sayımından sonra");
      return [x.sonuc?.durum, x.sonuc?.fark, x.sonuc?.bolumsuzOnce, x.sonuc?.bolumsuzSonra, x.sonuc?.eksikSorulur];
    };
    for (const baska of [false, true])
      for (const [stok, sayilan, adet, icinde] of [
        [18, 30, -18, false],
        [5, 20, 12, true],
      ] as const)
        for (const bulunan of [sayilan - 5, sayilan + 5]) {
          const ad = `${adet}, ${bulunan} bulundu, ${baska ? "iki bölüm" : "tek bölüm"}`;
          const once = await olc(stok, sayilan, adet, null, bulunan, baska);
          assert.deepEqual(once.slice(0, 2), ["tamam", bulunan - sayilan], ad);
          assert.deepEqual(await olc(stok, sayilan, adet, icinde, bulunan, baska), once, ad);
        }
  });

  test("bitirirken okutulmayan bölüm uyarısı: hiç bölüm seçilmeden yapılan tam sayımda yok", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [u] = await urunAc();
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    await erkenAc(id);
    await okut(id, [[u, 5]], 2700);
    const uyari = async () => (await b.sayimCihazlari(kisi.personel, id, SUBE, db)).okutulmayanBolumler ?? null;
    assert.equal(await uyari(), null);
    await okut(id, [[u, 5, k1]], 2701);
    const adlar = new Map((await y.depolarinBolumleri(db, SUBE, [null])).map((x) => [x.id, x.ad]));
    assert.deepEqual(await uyari(), [adlar.get(k2)]);
  });

  test("onay ekranı Mağaza'nın sözleriyle: satışın açıkladığı eksik sorulmaz, bilinmeyen çıkış ve sayılmayan ayrı yazılır", async () => {
    await temizle();
    const [k1, k2] = await bolumAc("Koridor", "Vitrin");
    const [satilan, kayip, fazla] = await urunAc(3);
    await say([[k1, [[satilan, 5], [kayip, 4], [fazla, 1]]], [k2, [[satilan, 3]]]], 2800);
    sat(satilan, 2, 2805);
    await mal([[fazla, 6]], 2806);
    const id = await sayimAc([k1]);
    await okut(id, [[satilan, 5, k1], [fazla, 2, k1]], 2810);
    await bitir(id, 2812);
    await kasa.sonuc(id);
    const tr = await ciz(id, "tr");
    assert.match(tr, /4 adet bulunamadı ve satışlar bunu açıklamıyor \(1 ürün\)/);
    assert.match(tr, /Eksik say[\s\S]*Başka yerde olabilir, toplam değişmesin[\s\S]*Bu bölümün eski adedi kalsın/, "Eksik say önce");
    assert.match(tr, /2 adet çıktı, hangi bölümden olduğu bilinmiyor/);
    assert.match(tr, /5 adet henüz bir bölümde sayılmadı/);
    assert.match(tr, /son sayımda 1, şimdi 2/);
    for (const html of [tr, await ciz(id, "en")]) assert.doesNotMatch(html, /Bölümsüz|[Dd]epo(?!sit)|[Ss]tockroom|No section|undefined|NaN/);
    await b.belgeyiIptalEt(kisi.mudur, id, "Sınama bitti", db);
  });
});
