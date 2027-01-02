// Bölümü sistem adlandırır, sayan listeden seçer (docs/MAGAZA-STOK.md › Bölüm adları) gerçek eylemlerle, gerçek Postgres'te. Kasa
// zamanlı bir benzetimdir (tests/helpers/zamanli-kasa.ts). Numaranın saf kuralı tests/bolum-numarasi.test.ts.
// - bölümsüz depoda ve Mağaza'da hazır bölümler: 5 + 4 = 9, ikincisi yeniden sayılıp 3 çıkarsa 8; seçilmeyen öneri kaydedilmez;
// - verilmiş numara (arşivdeki, adı değişen) yeniden önerilmez; ad değişince okutmalar eşleşmeye devam eder;
// - iki telefon ve çevrimdışı iki kişi aynı numarayı eklerse tek bölüm olur, okutma kaybolmaz;
// - iç depoya mal kabulde bölüm açarken ve okuturken aynı yoldan eklenir, stok üstüne eklenir;
// - liste, onay, fark listesi ve stok özeti hangi bölümün sayıldığını, yetkiliye bölüm bölüm adedi de söyler; sayana adet gitmez;
// - toplanmamış eski sayımların numaraları yeni sayıma önerilmez: eski sayımın adedi toplanır, değişmez.
//
// BOLUM_SECIMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/bolum-secimi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, test } from "node:test";

import { eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { bolumOnayBulgulari, onayiHesapla } from "../src/lib/perakende/bolum-onayi";
import { HAZIR_BOLUM, numaraliBolum, siradakiNumaralar } from "../src/lib/perakende/bolum-numarasi";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { yerAnahtari } from "../src/lib/perakende/sayim-acma";
import { okutmaGonderimiSemasi } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.BOLUM_SECIMI_TEST_DATABASE_URL;
const DB_NAME = `lm_bolum_secimi_${process.pid}`;
const SUBE = "nairobi";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "tr" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type DB = import("../src/server/db").DB;
type Kisi = { id: number; name: string; role: "manager" | "staff"; branchId: string };
type Yer = number | null;

describe("bölümü sistem adlandırır, sayan seçer, veritabanında", { skip: !SERVER_URL && "BOLUM_SECIMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let bs: typeof import("../src/server/perakende/bolum-sayimi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let yb: typeof import("../src/server/perakende/yer-bolumleri");
  let st: typeof import("../src/server/perakende/sayim-topla");
  let kasa: ZamanliKasa;
  let depo: number;
  const kisi = {} as Record<"mudur" | "personel", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "bolum-secimi-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const u = async (name: string, email: string, role: Kisi["role"]): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email, role, branchId: SUBE, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId: SUBE });
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff");
    depo = (await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: "Arka depo" }).returning({ id: s.magazaDepolari.id }))[0].id;
    b = await import("../src/server/perakende/stok-belgesi");
    bs = await import("../src/server/perakende/bolum-sayimi");
    y = await import("../src/server/perakende/depo-bolumu");
    yb = await import("../src/server/perakende/yer-bolumleri");
    st = await import("../src/server/perakende/sayim-topla");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
    kasa = new ZamanliKasa(db, SUBE, "KASA-nairobi-B1", { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // Her test boş mağazayla başlar
  afterEach(async () => {
    await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depo_bolumleri, magaza_stok_ozetleri, activity_log restart identity cascade`);
    kasa.hareketler = [];
  });

  // ---------------------------------------------------------------- Yardımcılar

  let sira = 0;
  /** Sanal saat: testin başından elli saat önce, dakikayla */
  const BAS = Date.now() - 50 * 3_600_000;
  const dk = (n: number) => new Date(BAS + Math.round(n * 60_000));
  const saatle = async <R>(an: number, is: () => Promise<R>): Promise<R> => {
    const D = globalThis.Date;
    const gercek = Date.now;
    Date.now = () => dk(an).getTime();
    try {
      globalThis.Date = class extends D {
        constructor(...a: unknown[]) {
          super(...((a.length ? a : [BAS + Math.round(an * 60_000)]) as [number]));
        }
      } as DateConstructor;
      return await is();
    } finally {
      globalThis.Date = D;
      Date.now = gercek;
    }
  };
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const urunAc = async () => (await db.insert(s.perakendeUrunler).values({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `86${String(sira).padStart(11, "0")}`, fiyat: 1_000_00 }).returning({ id: s.perakendeUrunler.id }))[0].id;
  const erkenAc = (id: number) => db.update(s.magazaStokBelgeleri).set({ acildiAt: dk(-30) }).where(eq(s.magazaStokBelgeleri.id, id));
  /** `bolum`: kimlik ya da telefonda numarasını beklemeyen ad */
  const okut = async (belge: number, urunId: number, adet: number, an: number, bolum?: number | string, cihaz = "telefon-otieno-1", ek: { sayimaKat?: true } = {}) => {
    const zaman = dk(an).toISOString();
    const olay = { id: randomUUID(), zaman, adet, urunId, ...(bolum === undefined ? {} : typeof bolum === "number" ? { bolumId: bolum } : { bolum, bolumId: null }), ...ek };
    const govde = { cihaz, cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [olay] };
    assert.ok(okutmaGonderimiSemasi.safeParse(govde).success, "gönderim geçerli");
    const r = await b.okutmalariYaz(kisi.personel, belge, govde, db);
    assert.equal(r.yazilan, 1, JSON.stringify(r));
    return olay.id;
  };
  const okutma = async (id: string) => (await db.select({ bolum: s.magazaStokOkutmalari.bolum, bolumId: s.magazaStokOkutmalari.bolumId }).from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.id, id)))[0];
  const sayimAc = async (yer: Yer, bolumler: number[]) => {
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", bolumler, ...(yer === null ? {} : { depo: yer }) }, db);
    await erkenAc(id);
    return id;
  };
  const onayla = async (id: number) => {
    const o = (await bs.bolumOnayiOku(kisi.mudur, id, SUBE, db))!;
    const c = { bulunamayan: "sifirla", kalan: "eksik" } as const;
    const { isaretler } = bolumOnayBulgulari(onayiHesapla(o.satirlar, c, o.tamami), { onceki: new Map(o.onceki), telefonlar: o.telefonlar, yolda: o.yolda, bilinmeyenler: o.bilinmeyenler });
    await b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum: (await belgeOku(id)).surum, bakilan: isaretler, bolum: c }, db);
    assert.equal(await kasa.uygula(id), "uygulandi");
  };
  /** Ekranın yolu: bölümün adı listeden gelir, kimliği seçilince sunucudan; sayım açılır, okutulur, onaylanır, kasa uygular */
  const bolumSay = async (yer: Yer, ad: string, urun: number, adet: number, an?: number) => {
    const { id: bolum } = await yb.yeniBolumEkle(kisi.personel, SUBE, yer, ad, null, db);
    const id = await sayimAc(yer, [bolum]);
    // `an` yoksa şimdi: toplama da gerçek saatle yazılır, ondan sonraki sayım ondan sonra okutulmalı
    await okut(id, urun, adet, an ?? (Date.now() - BAS) / 60_000, bolum);
    if (an === undefined) await b.sayimiBitir(kisi.personel, id, db);
    else await saatle(an + 1, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
    await onayla(id);
    return id;
  };
  /** Yerin eski, bölümsüz tam sayımı, kasada uygulanmış */
  const tamSay = async (yer: Yer, urun: number, adet: number, an: number) => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam", ...(yer === null ? {} : { depo: yer }) }, db);
    await erkenAc(id);
    await okut(id, urun, adet, an);
    await saatle(an + 1, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
    await b.sayimiOnayla(kisi.mudur, id, await bakilmisOnay(b, kisi.mudur, id, "degistirme", db), db);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  const numaralar = async (yer: Yer) => (await yb.bolumNumaralari(kisi.personel, SUBE, [depo], db))[yerAnahtari(yer)];
  /** Ekranın hazır göstereceği adlar */
  const oneriler = async (yer: Yer, kac = HAZIR_BOLUM) => {
    const n = await numaralar(yer);
    return siradakiNumaralar(kac, n.dolu, n.ayrilan).map((x) => numaraliBolum("tr", x));
  };
  const bolumler = async (yer: Yer) => (await y.depolarinBolumleri(db, SUBE, [yer], "tr")).map((x) => x.ad);
  const hal = async (urun: number, yer: Yer) => {
    const adlar = await y.depolarinBolumleri(db, SUBE, [yer], "tr");
    const m = (await y.bolumBakiyeleri(db, SUBE, { depoIds: [yer], urunIds: [urun] })).get(yer)?.get(urun) ?? new Map<number, number>();
    return `${adlar.flatMap((x) => (m.get(x.id) ? [`${x.ad} ${m.get(x.id)}`] : [])).join(", ") || "bölüm yok"} = ${kasa.stok(yer, urun)}`;
  };
  const GUN = { yerel: "tr-TR", saatDilimi: "Africa/Nairobi", dil: "tr" };

  // ---------------------------------------------------------------- Kabul

  for (const yerAdi of ["iç depo", "Mağaza"] as const) {
    test(`${yerAdi}: hazır "1. bölüm" 5, "2. bölüm" 4: toplam 9; "2. bölüm" yeniden 3: toplam 8; seçilmeyen öneri kaydedilmez`, async () => {
      const yer = yerAdi === "Mağaza" ? null : depo;
      const havlu = await urunAc();
      assert.deepEqual(await oneriler(yer), ["1. bölüm", "2. bölüm", "3. bölüm"]);
      await bolumSay(yer, "1. bölüm", havlu, 5, 10);
      assert.equal(await hal(havlu, yer), "1. bölüm 5 = 5");
      assert.deepEqual(await oneriler(yer, 1), ["2. bölüm"]);
      await bolumSay(yer, "2. bölüm", havlu, 4, 20);
      assert.equal(await hal(havlu, yer), "1. bölüm 5, 2. bölüm 4 = 9");
      await bolumSay(yer, "2. bölüm", havlu, 3, 30);
      assert.equal(await hal(havlu, yer), "1. bölüm 5, 2. bölüm 3 = 8");
      assert.deepEqual(await bolumler(yer), ["1. bölüm", "2. bölüm"]);
      assert.deepEqual(await bolumler(yer === null ? depo : null), [], "öteki yere dokunulmaz");
    });
  }

  // ---------------------------------------------------------------- Numara

  test("arşivdeki ve adı değişen bölümün numarası yeniden önerilmez; kaç kez değişirse değişsin", async () => {
    const ekle = (ad: string) => yb.yeniBolumEkle(kisi.personel, SUBE, depo, ad, null, db);
    const [bir, iki] = [await ekle("1. bölüm"), await ekle("2. bölüm")];
    await y.bolumArsivle(kisi.mudur, SUBE, depo, bir.id, db);
    assert.deepEqual(await oneriler(depo, 1), ["3. bölüm"]);
    for (const ad of ["Kapı yanı", "9. bölüm", "Üst raflar"]) await y.bolumKaydet(kisi.mudur, SUBE, depo, { id: iki.id, ad }, db);
    assert.deepEqual((await numaralar(depo)).dolu, [1, 2, 9]);
    assert.deepEqual(await oneriler(depo, 1), ["3. bölüm"]);
    // Yalnız büyük harfi değişen ad numarayı iki kez saymaz; öteki yer kendi numaralarını tutar
    await y.bolumKaydet(kisi.mudur, SUBE, depo, { id: iki.id, ad: "ÜST RAFLAR" }, db);
    assert.deepEqual((await numaralar(depo)).dolu, [1, 2, 9]);
    assert.deepEqual(await oneriler(null), ["1. bölüm", "2. bölüm", "3. bölüm"]);
  });

  test("ad değişince okutmalar eşleşmeye devam eder: kimlikle gelen, telefonda bekleyen adla gelen ve sonraki sayım", async () => {
    const havlu = await urunAc();
    const { id: bolum } = await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "1. bölüm", null, db);
    const id = await sayimAc(depo, [bolum]);
    const ilk = await okut(id, havlu, 2, 10, bolum);
    await y.bolumKaydet(kisi.mudur, SUBE, depo, { id: bolum, ad: "Kapı yanı" }, db);
    const kimlikle = await okut(id, havlu, 2, 11, bolum);
    const adla = await okut(id, havlu, 1, 12, "1. bölüm", "telefon-atieno-2");
    for (const x of [ilk, kimlikle, adla]) assert.equal((await okutma(x)).bolumId, bolum);
    assert.deepEqual(await bolumler(depo), ["Kapı yanı"], "eski adla ikinci bölüm açılmaz");
    await saatle(13, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await hal(havlu, depo), "Kapı yanı 5 = 5");
    await bolumSay(depo, "Kapı yanı", havlu, 4, 30);
    assert.equal(await hal(havlu, depo), "Kapı yanı 4 = 4");
  });

  test("adı değişip arşivlenen bölüme telefonda bekleyen numarayla gelen okutma onu geri getirir", async () => {
    const havlu = await urunAc();
    const ekle = (ad: string) => yb.yeniBolumEkle(kisi.personel, SUBE, null, ad, null, db);
    const [bir, iki] = [await ekle("1. bölüm"), await ekle("2. bölüm")];
    await y.bolumKaydet(kisi.mudur, SUBE, null, { id: iki.id, ad: "Vitrin" }, db);
    await y.bolumArsivle(kisi.mudur, SUBE, null, iki.id, db);
    const id = await sayimAc(null, [bir.id]);
    const x = await okut(id, havlu, 1, 10, "2. bölüm");
    assert.equal((await okutma(x)).bolumId, iki.id);
    assert.deepEqual((await y.depolarinBolumleri(db, SUBE, [null], "tr")).map((z) => [z.ad, z.arsiv]), [["1. bölüm", false], ["Vitrin", false]]);
  });

  test("aynı numara: iki telefon aynı anda ve çevrimdışı iki kişi, dilleri başka olsa da tek bölüm; okutma kaybolmaz", async () => {
    const havlu = await urunAc();
    const ekle = (ad: string) => yb.yeniBolumEkle(kisi.personel, SUBE, null, ad, null, db);
    const l = await Promise.all([ekle("1. bölüm"), ekle("1. bölüm"), ekle("Section 1")]);
    assert.equal(new Set(l.map((x) => x.id)).size, 1);
    const id = await sayimAc(null, [l[0].id]);
    const okutmalar = await Promise.all([okut(id, havlu, 3, 10, "2. bölüm", "telefon-otieno-1"), okut(id, havlu, 2, 11, "2. bölüm", "telefon-atieno-2"), okut(id, havlu, 1, 12, "Section 2", "telefon-kamau-3")]);
    const yazilan = await Promise.all(okutmalar.map(okutma));
    assert.equal(new Set(yazilan.map((x) => x.bolumId)).size, 1);
    assert.ok(yazilan[0].bolumId, "bölüme yazıldı");
    assert.equal((await bolumler(null)).length, 2);
    const [{ n }] = (await db.execute(sql`select sum(adet)::int n from magaza_stok_okutmalari where belge_id = ${id}`)) as unknown as { n: number }[];
    assert.equal(n, 6);
  });

  test("verilmiş numara elle de başka bölüme yazılamaz: ne adı değişen bölümünki ne öteki dildeki; bölümün kendisi geri alabilir", async () => {
    const [bir, iki] = [await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "1. bölüm", null, db), await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "2. bölüm", null, db)];
    await y.bolumKaydet(kisi.mudur, SUBE, depo, { id: bir.id, ad: "Kasa yanı" }, db);
    for (const ad of ["1. bölüm", "Section 1"]) {
      await assert.rejects(y.bolumKaydet(kisi.mudur, SUBE, depo, { id: iki.id, ad }, db), { message: magazaHata.tr.depoBolumu.numaraVar });
      await assert.rejects(y.bolumKaydet(kisi.mudur, SUBE, depo, { ad }, db), { message: magazaHata.tr.depoBolumu.numaraVar });
    }
    await assert.rejects(y.bolumKaydet(kisi.mudur, SUBE, depo, { ad: "Section 2" }, db), { message: magazaHata.tr.depoBolumu.numaraVar });
    assert.deepEqual(await y.bolumleriEkle(kisi.mudur, SUBE, depo, { adlar: ["1. bölüm", "Kapı önü"] }, db).then((r) => [r.eklenen.map((x) => x.ad), r.var]), [["Kapı önü"], [{ ad: "Kasa yanı", arsiv: false }]]);
    // Telefonda "1. bölüm" diye bekleyen okutma hâlâ o bölümündür
    assert.equal((await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "1. bölüm", null, db)).id, bir.id);
    assert.equal((await y.bolumKaydet(kisi.mudur, SUBE, depo, { id: bir.id, ad: "1. bölüm" }, db)).ad, "1. bölüm");
    // Öteki yer kendi numaralarını tutar
    assert.equal((await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "1. bölüm" }, db)).ad, "1. bölüm");
  });

  // ---------------------------------------------------------------- Sayım açarken seçilen yeni bölümler

  test("sayım yeni bölümleriyle tek işlemde açılır: açılamazsa bölüm de kalmaz, numara harcanmaz", async () => {
    const eski = (await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "Rampa", null, db)).id;
    const ac = (yer: Yer, yeni: number[], bolumler: number[] = []) => yb.yeniBolumluSayimAc(kisi.personel, SUBE, { depo: yer, bolumler, yeni }, db);
    const r = await ac(depo, [2, 1], [eski]);
    const l = await db.select().from(s.magazaDepoBolumleri).where(eq(s.magazaDepoBolumleri.depoId, depo));
    const idOf = (ad: string) => l.find((x) => x.ad === ad)?.id;
    assert.deepEqual(r.bolumler, [eski, idOf("1. bölüm"), idOf("2. bölüm")]);
    const belge = await belgeOku(r.id);
    assert.deepEqual([belge.kapsam, belge.depoId, belge.sayimBolumleri!.bolumler.map((x) => x.id)], ["bolum", depo, r.bolumler]);
    // Aynı yere ikinci sayım açılmaz, istenen yeni bölüm de kalmaz; başka yerin sayımı ayrı açılır (birlikte sayım)
    const onceki = await bolumler(depo);
    await assert.rejects(ac(depo, [3]), { message: b.ACIK_SAYIM_VAR });
    assert.deepEqual(await bolumler(depo), onceki);
    await b.belgeyiIptalEt(kisi.mudur, r.id, "Yanlış açıldı", db);
    await assert.rejects(ac(999_999, [1]));
    for (const yeni of [[], [0], [1, 1], [1.5], ["1"]]) await assert.rejects(ac(null, yeni as number[]), String(yeni));
    assert.deepEqual(await bolumler(null), []);
    assert.deepEqual((await ac(null, [1])).bolumler.length, 1);
    assert.deepEqual(await bolumler(null), ["1. bölüm"]);
  });

  test("form açıkken başkası aynı numarayı açıp saydıysa yeni sayım açılmaz, adedi değişmez; adı değişmiş ve arşivdeki bölüm de", async () => {
    const havlu = await urunAc();
    await bolumSay(depo, "1. bölüm", havlu, 5, 10);
    const ac = () => yb.yeniBolumluSayimAc(kisi.personel, SUBE, { depo, bolumler: [], yeni: [1, 2] }, db);
    await assert.rejects(ac(), { message: magazaHata.tr.depoBolumu.buArada });
    assert.deepEqual([await hal(havlu, depo), await bolumler(depo)], ["1. bölüm 5 = 5", ["1. bölüm"]]);
    const [{ id }] = await db.select().from(s.magazaDepoBolumleri).where(eq(s.magazaDepoBolumleri.depoId, depo));
    await y.bolumKaydet(kisi.mudur, SUBE, depo, { id, ad: "Kapı yanı" }, db);
    await assert.rejects(ac(), { message: magazaHata.tr.depoBolumu.buArada });
    const bos = await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "2. bölüm", null, db);
    await y.bolumArsivle(kisi.mudur, SUBE, depo, bos.id, db);
    await assert.rejects(yb.yeniBolumluSayimAc(kisi.personel, SUBE, { depo, bolumler: [], yeni: [2] }, db), { message: magazaHata.tr.depoBolumu.buArada });
    assert.equal((await db.select().from(s.magazaDepoBolumleri).where(eq(s.magazaDepoBolumleri.id, bos.id)))[0].arsivlendiAt !== null, true, "arşivden çıkmaz");
  });

  test("sayımda olmayan bölüm kimliğiyle okutulur, sonra sayıma katılır: adı bu arada değişse de ikinci bölüm açılmaz", async () => {
    const havlu = await urunAc();
    const koridor = (await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "Koridor 1", null, db)).id;
    await bolumSay(depo, "Koridor 1", havlu, 5, 10);
    const id = (await yb.yeniBolumluSayimAc(kisi.personel, SUBE, { depo, bolumler: [], yeni: [1] }, db)).id;
    await erkenAc(id);
    await y.bolumKaydet(kisi.mudur, SUBE, depo, { id: koridor, ad: "Koridor A" }, db);
    await okut(id, havlu, 4, 30, koridor);
    await bs.sayimBolumleriniYaz(kisi.personel, id, { ekle: [koridor] }, db);
    assert.deepEqual(await bolumler(depo), ["1. bölüm", "Koridor A"]);
    await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: (await belgeOku(id)).sayimBolumleri!.bolumler[0].id, durum: "sayilmadi" }] }, db);
    await saatle(31, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await hal(havlu, depo), "Koridor A 4 = 4");
  });

  test("çevrimdışı telefonun listeden kattığı bölüm okutmasıyla sayıma girer: bitmiş sayım yeniden açılmaz, arşivdeki bölüm geri alınır", async () => {
    const havlu = await urunAc();
    const vitrin = (await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "Vitrin", null, db)).id;
    const kapi = (await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "Kapı yanı", null, db)).id;
    const { id, bolumler: [bir] } = await yb.yeniBolumluSayimAc(kisi.personel, SUBE, { depo, bolumler: [], yeni: [1] }, db);
    await erkenAc(id);
    await okut(id, havlu, 5, 10, bir);
    const sayilan = async () => (await belgeOku(id)).sayimBolumleri!.bolumler.map((x) => x.id);
    // İşaretsiz okutma (eski sayfa) bugünkü gibi: bölüm sayıma kendiliğinden girmez
    await okut(id, havlu, 1, 11, kapi);
    assert.deepEqual(await sayilan(), [bir]);
    await b.okutmaBolumuDegistir(kisi.personel, id, { kaynakBolumId: kapi }, bir, db);
    await saatle(12, () => b.sayimiBitir(kisi.personel, id, db));
    assert.equal((await belgeOku(id)).durum, "kasada");
    // Öteki telefon çevrimdışıydı: listeden Vitrin'i seçip okutmuştu, bölüm bu arada arşivlendi
    await y.bolumArsivle(kisi.mudur, SUBE, depo, vitrin, db);
    await okut(id, havlu, 4, 11, vitrin, "telefon-amina-2", { sayimaKat: true });
    assert.deepEqual([(await belgeOku(id)).durum, await sayilan()], ["kasada", [bir, vitrin]]);
    assert.equal((await db.select().from(s.magazaDepoBolumleri).where(eq(s.magazaDepoBolumleri.id, vitrin)))[0].arsivlendiAt, null);
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await hal(havlu, depo), "1. bölüm 6, Vitrin 4 = 10");
  });

  test("geç gelip geri alınan ya da reddedilen okutma bölümünü bitmiş sayıma katmaz: kimlikle de adla da", async () => {
    const [havlu, metrelik] = [await urunAc(), await urunAc()];
    await db.update(s.perakendeUrunler).set({ satisBirimi: "MTR" }).where(eq(s.perakendeUrunler.id, metrelik));
    const vitrin = (await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "Vitrin", null, db)).id;
    const { id, bolumler: [bir] } = await yb.yeniBolumluSayimAc(kisi.personel, SUBE, { depo, bolumler: [], yeni: [1] }, db);
    await erkenAc(id);
    await okut(id, havlu, 5, 10, bir);
    await saatle(12, () => b.sayimiBitir(kisi.personel, id, db));
    const zaman = dk(11).toISOString();
    for (const [bolum, ne] of [[{ bolum: "Vitrin", bolumId: vitrin, sayimaKat: true }, "kimlikle"], [{ bolum: "Raf 9", bolumId: null }, "adla"]] as const) {
      const asil = { id: randomUUID(), zaman, adet: 1, urunId: havlu, ...bolum };
      const gonder = (olaylar: object[]) => b.okutmalariYaz(kisi.personel, id, { cihaz: "telefon-amina-2", cihazAdi: "Zebra 2", gonderim: new Date().toISOString(), olaylar } as never, db);
      assert.equal((await gonder([asil, { id: randomUUID(), zaman, adet: -1, urunId: havlu, geriAlinan: asil.id }])).yazilan, 2);
      assert.equal((await gonder([{ id: randomUUID(), zaman, adet: 1, urunId: metrelik, ...bolum }])).reddedilen.length, 1);
      const belge = await belgeOku(id);
      assert.deepEqual([belge.durum, belge.sayimBolumleri!.bolumler.map((x) => x.id)], ["kasada", [bir]], ne);
    }
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await hal(havlu, depo), "1. bölüm 5 = 5");
  });

  test("sayımdan çıkarılan ürün bölümün adedine girmez: liste, onay ve stok özeti onaylananı gösterir", async () => {
    const [havlu, runner] = [await urunAc(), await urunAc()];
    const { id, bolumler: [bir] } = await yb.yeniBolumluSayimAc(kisi.personel, SUBE, { depo: null, bolumler: [], yeni: [1] }, db);
    await erkenAc(id);
    await okut(id, havlu, 5, 10, bir);
    await okut(id, runner, 50, 11, bir);
    await saatle(12, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
    const liste = async () => (await b.belgeleriListele(kisi.mudur, SUBE, { tur: "sayim" }, db)).belgeler.find((x) => x.id === id)!.bolumAdetleri;
    assert.deepEqual(await liste(), [{ ad: "1. bölüm", adet: 55 }]);
    const cikar = async (cikar: boolean) => bs.urunleriSayimdanCikar(kisi.mudur, id, { surum: (await belgeOku(id)).surum, urunler: [runner], cikar }, db);
    await cikar(true);
    assert.deepEqual(await liste(), [{ ad: "1. bölüm", adet: 5 }]);
    await cikar(false);
    assert.deepEqual(await liste(), [{ ad: "1. bölüm", adet: 55 }]);
    await cikar(true);
    await onayla(id);
    assert.deepEqual([await liste(), await hal(havlu, null)], [[{ ad: "1. bölüm", adet: 5 }], "1. bölüm 5 = 5"]);
  });

  test("eski özel adlı bölümler durur: adla bulunur, numara almaz, hazır numaralar onların yanında gelir", async () => {
    const vitrin = await yb.yeniBolumEkle(kisi.personel, SUBE, null, "Vitrin", null, db);
    assert.equal((await yb.yeniBolumEkle(kisi.personel, SUBE, null, "VİTRİN", null, db)).id, vitrin.id);
    assert.deepEqual(await numaralar(null), { dolu: [], ayrilan: [] });
    assert.deepEqual(await oneriler(null, 1), ["1. bölüm"]);
  });

  test("numaralar sayana gider, adet gitmez; İç depolar kapalıyken depolar yoktur", async () => {
    await tamSay(null, await urunAc(), 5, 10);
    const hepsi = await yb.bolumNumaralari(kisi.personel, SUBE, [depo], db);
    assert.deepEqual(Object.keys(hepsi).sort(), [String(depo), "magaza"].sort());
    assert.doesNotMatch(JSON.stringify(hepsi), /adet|miktar|urun|sayilan|beklenen/i, "kör sayım");
    await db.update(s.branches).set({ features: MAGAZA.features.filter((x) => x !== "icdepo") }).where(eq(s.branches.id, SUBE));
    try {
      assert.deepEqual(Object.keys(await yb.bolumNumaralari(kisi.personel, SUBE, [depo], db)), ["magaza"]);
    } finally {
      await db.update(s.branches).set({ features: MAGAZA.features }).where(eq(s.branches.id, SUBE));
    }
  });

  // ---------------------------------------------------------------- Bölüm bölüm adet

  test("sayılan bölümler adediyle: yetkilinin listesi, onayı ve fark listesi; sayana yalnız adlar, stok özetinde son sayımın bölümleri", async () => {
    const [havlu, runner] = [await urunAc(), await urunAc()];
    const ekle = async (ad: string) => (await yb.yeniBolumEkle(kisi.personel, SUBE, depo, ad, null, db)).id;
    const [bir, iki, uc] = [await ekle("1. bölüm"), await ekle("2. bölüm"), await ekle("3. bölüm")];
    const id = await sayimAc(depo, [bir, iki, uc]);
    await okut(id, havlu, 5, 10, bir);
    await okut(id, havlu, 4, 11, iki);
    await okut(id, runner, 2, 12, iki);
    const fazla = await okut(id, runner, 3, 13, bir);
    await b.okutmalariYaz(kisi.personel, id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: dk(14).toISOString(), adet: -3, urunId: runner, geriAlinan: fazla }] }, db);
    // Tanınmayan barkod stoğa girmez, bölümün adedine de
    await b.okutmalariYaz(kisi.personel, id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: dk(15).toISOString(), adet: 1, barkod: "4006381333931", bolumId: iki }] }, db);
    await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: uc, durum: "sayilmadi" }] }, db);
    const SAYILAN = [{ ad: "1. bölüm", adet: 5 }, { ad: "2. bölüm", adet: 6 }, { ad: "3. bölüm", adet: null }];
    const liste = async (k: Kisi) => (await b.belgeleriListele(k, SUBE, { tur: "sayim" }, db)).belgeler.find((x) => x.id === id)!;
    assert.deepEqual((await liste(kisi.mudur)).bolumAdetleri, SAYILAN);
    assert.equal("bolumAdetleri" in (await liste(kisi.personel)), false, "kör sayım");
    assert.deepEqual((await liste(kisi.personel)).sayilanBolumler, ["1. bölüm", "2. bölüm", "3. bölüm"]);

    await saatle(16, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
    assert.deepEqual((await bs.bolumOnayiOku(kisi.mudur, id, SUBE, db))!.bolumler.map(({ ad, adet }) => ({ ad, adet })), SAYILAN);
    await onayla(id);
    assert.deepEqual((await b.sayimSonrasi(kisi.mudur, id, SUBE, db)).yetkili!.bolumAdetleri, SAYILAN);
    assert.doesNotMatch(JSON.stringify(await b.sayimSonrasi(kisi.personel, id, SUBE, db)), /adet/i);
    assert.deepEqual((await b.farkListesi(kisi.mudur, id, SUBE, {}, db)).satirlar.map((x) => [x.urunId, x.bolumler]).sort((x, y) => Number(x[0]) - Number(y[0])), [[havlu, [["1. bölüm", 5], ["2. bölüm", 4]]], [runner, [["2. bölüm", 2]]]]);
    const { stokOzetiEkrani } = await import("../src/server/perakende/stok-ozeti");
    assert.deepEqual((await stokOzetiEkrani(kisi.mudur, SUBE, {}, db)).sonSayim?.bolumler, SAYILAN);
  });

  test("toplamanın ve bölümsüz sayımın listesi: toplama eski sayımların adedini bölüm bölüm yazar, tam sayımda bölüm yoktur", async () => {
    const havlu = await urunAc();
    const eski = [await tamSay(null, havlu, 5, 10), await tamSay(null, havlu, 4, 100)];
    const t = await topla(null);
    const l = (await b.belgeleriListele(kisi.mudur, SUBE, { tur: "sayim" }, db)).belgeler;
    assert.deepEqual(l.find((x) => x.id === t)!.bolumAdetleri, [{ ad: "1. bölüm", adet: 5 }, { ad: "2. bölüm", adet: 4 }]);
    for (const id of eski) assert.equal("bolumAdetleri" in l.find((x) => x.id === id)!, false);
  });

  // ---------------------------------------------------------------- Mal kabul

  /** Deponun (null: Mağaza) mal belgesi; `giris` değilse stok çıkışı */
  const malAc = async (yer: Yer, bolum?: number, giris = true) => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { ...(giris ? { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" } : { tur: "cikis", neden: "hasar" }), ...(yer === null ? {} : { depo: yer }), ...(bolum === undefined ? {} : { bolum }) }, db);
    await erkenAc(id);
    return id;
  };

  test("bölümsüz iç depoya mal kabul: hazır bölüm açarken, sıradaki okuturken seçilir; stok üstüne eklenir, iki telefonun adı tek bölümdür", async () => {
    const havlu = await urunAc();
    assert.deepEqual(await oneriler(depo), ["1. bölüm", "2. bölüm", "3. bölüm"]);
    const bir = await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "1. bölüm", null, db);
    const id = await malAc(depo, bir.id);
    await okut(id, havlu, 5, 10);
    const iki = await yb.yeniBolumEkle(kisi.personel, SUBE, depo, "2. bölüm", id, db);
    await okut(id, havlu, 4, 11, iki.id);
    // İnternet yokken seçilen bölüm adıyla gelir
    await okut(id, havlu, 1, 12, "3. bölüm", "telefon-otieno-1");
    await okut(id, havlu, 1, 13, "3. bölüm", "telefon-atieno-2");
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, [havlu]);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(await hal(havlu, depo), "1. bölüm 5, 2. bölüm 4, 3. bölüm 2 = 11");
    const ikinci = await malAc(depo, bir.id);
    await okut(ikinci, havlu, 3, 20);
    await b.belgeyiTamamla(kisi.mudur, ikinci, db, null, null, [havlu]);
    assert.equal(await kasa.uygula(ikinci), "uygulandi");
    assert.equal(await hal(havlu, depo), "1. bölüm 8, 2. bölüm 4, 3. bölüm 2 = 14", "mal kabul yerine geçmez, ekler");
  });

  test("Mağaza'ya mal kabul ve depodan çıkış bölüm eklemez: adla gelen okutma yazılır, bölüm açılmaz", async () => {
    const havlu = await urunAc();
    for (const id of [await malAc(null), await malAc(depo, undefined, false)]) {
      const x = await okut(id, havlu, 1, 10, "1. bölüm");
      assert.deepEqual(await okutma(x), { bolum: "1. bölüm", bolumId: null });
      const yer = (await belgeOku(id)).depoId;
      await assert.rejects(yb.yeniBolumEkle(kisi.personel, SUBE, yer, "1. bölüm", id, db), { message: magazaHata.tr.belge.yok });
    }
    assert.deepEqual([await bolumler(null), await bolumler(depo)], [[], []]);
  });

  // ---------------------------------------------------------------- Toplanmamış eski sayımlar

  const ekran = (yer: Yer) => st.toplamaEkrani(kisi.mudur, SUBE, yer, { ad: (n) => numaraliBolum("tr", n), dil: "tr" }, db);
  /** Ekranın hazır getirdiği seçim ve adlarla */
  const topla = async (yer: Yer) => {
    const girdi = { secilen: (await ekran(yer)).sayimlar.filter((x) => x.isaretli).map((x) => ({ belge: x.id, ad: x.ad })) };
    const o = await st.toplamaOnizle(kisi.mudur, SUBE, yer, girdi, db);
    const { id } = await st.toplamayiYaz(kisi.mudur, SUBE, yer, girdi, o.oz, db);
    await kasa.sonuc(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };

  for (const yerAdi of ["iç depo", "Mağaza"] as const) {
    test(`${yerAdi}: toplanmamış iki eski sayımın numaraları yeni sayıma önerilmez; sonra toplanınca hiçbirinin adedi değişmez`, async () => {
      const yer = yerAdi === "Mağaza" ? null : depo;
      const havlu = await urunAc();
      await tamSay(yer, havlu, 5, 10);
      assert.deepEqual(await oneriler(yer), ["1. bölüm", "2. bölüm", "3. bölüm"], "tek tam sayım toplanmaz, numara ayrılmaz");
      await tamSay(yer, havlu, 4, 100);
      assert.deepEqual((await ekran(yer)).sayimlar.map((x) => x.ad), ["1. bölüm", "2. bölüm"]);
      assert.deepEqual(await numaralar(yer), { dolu: [], ayrilan: [1, 2] });
      const [ad] = await oneriler(yer);
      assert.equal(ad, "3. bölüm");
      await bolumSay(yer, ad, havlu, 2, 200);
      // Eski sayımların adları yeni bölüm açılınca da kaymaz
      assert.deepEqual((await ekran(yer)).sayimlar.map((x) => x.ad), ["1. bölüm", "2. bölüm", ""]);
      await topla(yer);
      assert.equal(await hal(havlu, yer), "1. bölüm 5, 2. bölüm 4, 3. bölüm 2 = 11");
      // Toplanınca adları listededir, yenisi dördüncüdür
      assert.deepEqual(await numaralar(yer), { dolu: [1, 2, 3], ayrilan: [] });
      assert.deepEqual(await oneriler(yer, 1), ["4. bölüm"]);
      await bolumSay(yer, "2. bölüm", havlu, 3);
      assert.equal(await hal(havlu, yer), "1. bölüm 5, 2. bölüm 3, 3. bölüm 2 = 10");
    });
  }

  test("ayrılmış numara yine de gelirse (açık kalmış eski sayfa, çevrimdışı telefon) toplamanın adları kayar, adetler yine toplanır", async () => {
    const havlu = await urunAc();
    await tamSay(depo, havlu, 5, 10);
    await tamSay(depo, havlu, 4, 100);
    await bolumSay(depo, "1. bölüm", havlu, 2, 200);
    assert.deepEqual((await ekran(depo)).sayimlar.map((x) => x.ad), ["2. bölüm", "3. bölüm", ""]);
    assert.deepEqual(await numaralar(depo), { dolu: [1], ayrilan: [2, 3] });
    await topla(depo);
    assert.equal(await hal(havlu, depo), "1. bölüm 2, 2. bölüm 5, 3. bölüm 4 = 11");
  });

  test("toplama verilmiş numarayı eski sayıma vermez: adı değişen bölümünkini de, öteki dildekini de", async () => {
    const havlu = await urunAc();
    const { id } = await yb.yeniBolumEkle(kisi.personel, SUBE, null, "1. bölüm", null, db);
    await y.bolumKaydet(kisi.mudur, SUBE, null, { id, ad: "Vitrin" }, db);
    await yb.yeniBolumEkle(kisi.personel, SUBE, null, "Section 2", null, db);
    await tamSay(null, havlu, 5, 10);
    await tamSay(null, havlu, 4, 100);
    assert.deepEqual((await ekran(null)).sayimlar.map((x) => x.ad), ["3. bölüm", "4. bölüm"]);
    assert.deepEqual(await numaralar(null), { dolu: [1, 2], ayrilan: [3, 4] });
  });

  test("60 günden eski, toplamada işaretsiz gelen tam sayımlara numara ayrılmaz", async () => {
    const havlu = await urunAc();
    const l = [await tamSay(null, havlu, 5, 10), await tamSay(null, havlu, 4, 100)];
    await db.update(s.magazaStokBelgeSatirlari).set({ ilkOkutma: new Date(Date.now() - 61 * 86_400_000) }).where(inArray(s.magazaStokBelgeSatirlari.belgeId, l));
    assert.deepEqual((await ekran(null)).sayimlar.map((x) => x.isaretli), [false, false]);
    assert.deepEqual(await numaralar(null), { dolu: [], ayrilan: [] });
  });

  test("iptal edilen toplamanın bölümleri listede eski sayımın gününü yazar, hiç sayılmamış görünmez", async () => {
    const havlu = await urunAc();
    await tamSay(null, havlu, 5, 10);
    await tamSay(null, havlu, 4, 100);
    const girdi = { secilen: (await ekran(null)).sayimlar.map((x) => ({ belge: x.id, ad: x.ad })) };
    const { id } = await st.toplamayiYaz(kisi.mudur, SUBE, null, girdi, (await st.toplamaOnizle(kisi.mudur, SUBE, null, girdi, db)).oz, db);
    await b.belgeyiIptalEt(kisi.mudur, id, "Sonra toplanacak", db);
    const { magaza } = await yb.sayilacakBolumler(kisi.personel, SUBE, [], GUN, db);
    // Telefonun saat farkı milisaniyeyi oynatır
    assert.deepEqual(magaza.map((x) => [x.ad, Math.round((x.an! - BAS) / 60_000)]), [["1. bölüm", 10], ["2. bölüm", 100]]);
    assert.deepEqual(await numaralar(null), { dolu: [1, 2], ayrilan: [] });
    // Üçüncü yer eklenir, toplama onu ezmez
    await bolumSay(null, "3. bölüm", havlu, 2, 200);
    await topla(null);
    assert.equal(await hal(havlu, null), "1. bölüm 5, 2. bölüm 4, 3. bölüm 2 = 11");
  });
});
