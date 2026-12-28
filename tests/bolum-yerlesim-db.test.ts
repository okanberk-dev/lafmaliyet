// Depodaki malı bölümlere hızlı ayırma, veri katmanı (docs/MAGAZA-STOK.md › Hızlı ayırma), gerçek Postgres'te. Sayımlar ve transferler
// kasanın uygulayıp bıraktığı satırlarla kurulur, taşımalar gerçektir (`bolumTasi`).
// - birden çok bölüm tek seferde: yinelenen ve aynı anda gelen istek bir kez açar, sınır ve geçersiz ad hepsini durdurur, yetki;
// - Bölümsüz'ün süzgeçleri: hangi sayımlar girer, hangi yer kendiliğinden seçilir, taşıma ve geri alma sonrası;
// - geçmiş taşımalar: bugünkü adlar, sayfalar, kör sayımda gizli ürün, başka şube;
// - eşanlamlı arama; rastgele taşımalarda ve aynı anda gelen isteklerde toplam, belgeler, okutmalar ve özet olduğu gibi;
// - okumalar kilit beklemez.
//
// BOLUM_YERLESIM_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/bolum-yerlesim-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { asc, eq, isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { rafNotlari, secilecekAdet, yerdeMi, type YerSuzgeci } from "../src/lib/perakende/bolum-yerlesim";
import { BOLUM_COK, BOLUM_SAYIMDA, BOLUM_SAYISI_EN_COK } from "../src/lib/perakende/depo-bolumu";
import { DEPO_ARSIVDE, DEPO_KAPALI, DEPO_YOK } from "../src/lib/perakende/ic-depo";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.BOLUM_YERLESIM_TEST_DATABASE_URL;
const DB_NAME = `lm_bolum_yerlesim_${process.pid}`;
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
type Okutma = { u: number; n: number; raf?: string | null; geri?: true };

describe("depodaki malı bölümlere hızlı ayırma, veritabanında", { skip: !SERVER_URL && "BOLUM_YERLESIM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let d: typeof import("../src/server/perakende/ic-depo");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "subesiz" | "mombasaMuduru", Kisi>;
  let urunler: number[] = [];
  let depo = 0;
  let mombasaDeposu = 0;
  let surum = 1;
  let saat = Date.parse("2026-12-20T06:00:00Z");
  const an = () => new Date((saat += 60_000));

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "bolum-yerlesim-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      { id: "kafe", name: "Kafe", sortOrder: 6, kind: "fiziksel", posSource: "asilpos", active: true },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId });
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.subesiz = await u("Baraka", "baraka@ornek.com", "staff", null);
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    const adlar = ["Duvet Cover Beige", "Duvet Cover Grey", "Yüz Havlusu", "Cushion", "Vase", "Candle", "Basket", "Mirror"];
    urunler = (await db.insert(s.perakendeUrunler).values(adlar.map((ad, i) => ({ branchId: "nairobi", ad, barkod: `86800000000${10 + i}`, kategoriYolu: i < 2 ? "Bedroom" : "Living", fiyat: 1_990_00 }))).returning({ id: s.perakendeUrunler.id }))
      .map((x) => x.id)
      .sort((a, b) => a - b);
    d = await import("../src/server/perakende/ic-depo");
    y = await import("../src/server/perakende/depo-bolumu");
    for (const sube of ["nairobi", "mombasa"])
      await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${sube}`}, ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)`);
    mombasaDeposu = (await d.depoKaydet(kisi.ana, "mombasa", { ad: "Arka depo" }, db)).id;
  });
  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });
  let depoNo = 0;
  beforeEach(async () => {
    depo = (await d.depoKaydet(kisi.ana, "nairobi", { ad: `Arka depo ${++depoNo}` }, db)).id;
  });

  const red = (p: Promise<unknown>, cumle: string | RegExp) =>
    assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  /** Deponun kasadaki miktarları (ürün sırası → adet) */
  const stok = async (l: Record<number, number>) => {
    const depoBakiyeleri = Object.entries(l).map(([i, n]): [number, number, number] => [depo, urunler[Number(i)], n]);
    const bakiyeler = depoBakiyeleri.map(([, u, n]): [number, number] => [u, n + 5]);
    await db
      .insert(s.magazaStokOzetleri)
      .values({ branchId: "nairobi", egitim: false, an: new Date("2026-12-25T09:00:00Z"), neden: "belge", bakiyeler, depoBakiyeleri, kasaKimligi: "KASA-nairobi-B1", anahtar: randomUUID() })
      .onConflictDoUpdate({ target: [s.magazaStokOzetleri.branchId, s.magazaStokOzetleri.egitim], set: { bakiyeler, depoBakiyeleri } });
  };
  /** Kasanın bıraktığı belge: satırları okutmalardan (geri alınanlar düşer) */
  const belge = async (g: Partial<typeof s.magazaStokBelgeleri.$inferInsert> & { tur: "sayim" | "transfer" }, l: Okutma[], satir: Partial<typeof s.magazaStokBelgeSatirlari.$inferInsert> = {}) => {
    const t = an();
    const [{ id }] = await db
      .insert(s.magazaStokBelgeleri)
      .values({ branchId: "nairobi", surum: ++surum, durum: "uygulandi", egitim: false, uygulandiAt: t, onaylandiAt: t, acanId: kisi.personel.id, ...(g.tur === "sayim" ? { kapsam: "tam" } : {}), ...g })
      .returning({ id: s.magazaStokBelgeleri.id });
    const satirlar = new Map<number, number>();
    for (const o of l) {
      const zaman = an();
      const oku = { belgeId: id, urunId: urunler[o.u], bolum: o.raf ?? null, cihaz: "telefon-otieno-1", kisiId: kisi.personel.id, zaman, istemciZamani: zaman };
      const kimlik = randomUUID();
      await db.insert(s.magazaStokOkutmalari).values({ id: kimlik, adet: o.n, ...oku });
      if (o.geri) await db.insert(s.magazaStokOkutmalari).values({ id: randomUUID(), adet: -o.n, geriAlinan: kimlik, ...oku });
      satirlar.set(urunler[o.u], (satirlar.get(urunler[o.u]) ?? 0) + (o.geri ? 0 : o.n));
    }
    if (satirlar.size) await db.insert(s.magazaStokBelgeSatirlari).values([...satirlar].map(([urunId, sayilan]) => ({ belgeId: id, urunId, sayilan, ...satir })));
    return id;
  };
  const say = (l: Okutma[], g: Partial<typeof s.magazaStokBelgeleri.$inferInsert> = {}) => belge({ depoId: depo, ...g, tur: "sayim" }, l);
  const transfer = (l: Okutma[]) => belge({ tur: "transfer", hedefDepoId: depo }, l);
  const bolumler = async (...adlar: string[]) => (await y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar }, db)).eklenen.map((b) => b.id);
  const tasi = async (kaynak: number | null, hedef: number | null, l: [number, number][], ek: { islemId?: string; kim?: Kisi } = {}) => {
    const girdi = { islemId: ek.islemId ?? randomUUID(), depoId: depo, kaynakBolumId: kaynak, hedefBolumId: hedef, satirlar: l.map(([i, adet]) => ({ urunId: urunler[i], adet })) };
    await y.bolumTasi(ek.kim ?? kisi.personel, "nairobi", girdi, db);
    return girdi.islemId;
  };
  const oku = (kim: Kisi = kisi.personel, kaynak: number | null = null) => y.bolumdekiler(kim, "nairobi", depo, kaynak, db);
  /** Süzgece giren ürünler (sıra → kendiliğinden seçilecek adet) */
  const suz = async (f: YerSuzgeci | string, kim?: Kisi) => {
    const l = await oku(kim);
    const f2 = typeof f === "string" ? { not: `n:${f}` } : f;
    return Object.fromEntries(l.urunler.filter((x) => yerdeMi(x.yerlesim, f2)).map((x) => [urunler.indexOf(x.id), secilecekAdet(x.yerlesim, f2)]));
  };
  const notlar = async (kim?: Kisi) => rafNotlari(await oku(kim), "en").map((n) => `${n.ad} ${n.urun}`);
  const tur = async (i: number) => (await oku()).urunler.find((x) => x.id === urunler[i])?.yerlesim;

  // ---------------------------------------------------------------- Birden çok bölüm

  test("on bölüm tek seferde açılır; yinelenen istek ve var olan ad ikinci kez açmaz; geçmişte tek satır", async () => {
    const adlar = Array.from({ length: 10 }, (_, i) => `Raf A${i + 1}`);
    const ilk = await y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar }, db);
    assert.deepEqual([ilk.eklenen.map((b) => b.ad), ilk.var], [adlar, []]);
    const tekrar = await y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar }, db);
    assert.deepEqual([tekrar.eklenen, tekrar.var.length], [[], 10]);
    await y.bolumArsivle(kisi.mudur, "nairobi", depo, ilk.eklenen[0].id, db);
    const karma = await y.bolumleriEkle(kisi.ana, "nairobi", depo, { adlar: ["raf a1", "RAF A2", " Raf  B1 ", "Raf B1", "Raf B1, üst"] }, db);
    assert.deepEqual([karma.eklenen.map((b) => b.ad), karma.var], [["Raf B1", "Raf B1, üst"], [{ ad: "Raf A1", arsiv: true }, { ad: "Raf A2", arsiv: false }]]);
    const gecmis = (await db.select({ detay: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.action, "Depo bölümleri eklendi"))).map((x) => x.detay);
    assert.deepEqual(gecmis, [`Arka depo ${depoNo} › ${adlar.join(", ")}`, `Arka depo ${depoNo} › Raf B1, Raf B1, üst`]);
  });

  test("aynı anda gelen iki istek ve tek tek ekleme: her ad bir kez", async () => {
    const adlar = Array.from({ length: 30 }, (_, i) => `Raf ${i + 1}`);
    const r = await Promise.allSettled([
      y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar }, db),
      y.bolumleriEkle(kisi.ana, "nairobi", depo, { adlar: [...adlar].reverse() }, db),
      ...["Raf 3", "Raf 40"].map((ad) => y.bolumKaydet(kisi.mudur, "nairobi", depo, { ad }, db)),
    ]);
    assert.equal(r[0].status + r[1].status + r[3].status, "fulfilledfulfilledfulfilled");
    const l = (await y.depoBolumleriniListele(kisi.mudur, "nairobi", depo, db)).bolumler.map((b) => b.ad);
    assert.deepEqual([l.length, new Set(l).size], [31, 31]);
  });

  test("sınır ve geçersiz ad hepsini durdurur; arşivdeki, başka şubenin ve olmayan depo; yetki", async () => {
    const say2 = async () => (await y.depoBolumleriniListele(kisi.mudur, "nairobi", depo, db)).bolumler.length;
    await bolumler("Raf 0");
    await red(y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar: Array.from({ length: BOLUM_SAYISI_EN_COK }, (_, i) => `Raf ${i + 1}`) }, db), BOLUM_COK);
    for (const adlar of [["İyi", "x".repeat(41)], ["İyi", "  "], [], "İyi", undefined, ["İyi", 5]]) await red(y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar }, db), /./);
    await red(y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar: ["İyi"], fazla: 1 }, db), /./);
    for (const id of [mombasaDeposu, 999_999, "1", 0, undefined]) await red(y.bolumleriEkle(kisi.mudur, "nairobi", id, { adlar: ["İyi"] }, db), DEPO_YOK);
    for (const kim of [kisi.personel, kisi.subesiz, kisi.mombasaMuduru]) await red(y.bolumleriEkle(kim, "nairobi", depo, { adlar: ["İyi"] }, db), /./);
    await red(y.bolumleriEkle(kisi.ana, "kafe", depo, { adlar: ["İyi"] }, db), /./);
    await db.update(s.branches).set({ features: MAGAZA.features.filter((f) => f !== "icdepo") }).where(eq(s.branches.id, "nairobi"));
    await red(y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar: ["İyi"] }, db), DEPO_KAPALI);
    await db.update(s.branches).set({ features: MAGAZA.features }).where(eq(s.branches.id, "nairobi"));
    assert.equal(await say2(), 1);
    // Deposuz: Mağaza'nın kendi bölümleri, deponunkilere karışmaz
    await y.bolumleriEkle(kisi.mudur, "nairobi", null, { adlar: ["Koridor 1"] }, db);
    assert.equal(await say2(), 1);
    assert.deepEqual((await db.select({ ad: s.magazaDepoBolumleri.ad }).from(s.magazaDepoBolumleri).where(isNull(s.magazaDepoBolumleri.depoId))).map((b) => b.ad), ["Koridor 1"]);
    await d.depoArsivle(kisi.mudur, "nairobi", depo, db);
    await red(y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar: ["İyi"] }, db), DEPO_ARSIVDE);
  });

  // ---------------------------------------------------------------- Süzgeçler

  test("yazım farkları tek raftır; tek yerde sayılan min(bölümsüz, sayılan) seçilir; sayım süzgeci yalnız notsuz okutmayı", async () => {
    await stok({ 0: 10, 1: 3, 2: 8, 3: 6 });
    const id = await say([{ u: 0, n: 4, raf: "a 1" }, { u: 0, n: 2, raf: "A1 " }, { u: 1, n: 7, raf: "A-1" }, { u: 2, n: 5 }]);
    assert.deepEqual(await notlar(), ["A-1 2"]);
    assert.deepEqual(await suz("a1"), { 0: 6, 1: 3 });
    assert.deepEqual(await suz({ sayim: id }), { 0: 0, 1: 0, 2: 5 });
    const l = await oku();
    assert.deepEqual(l.sayimlar?.map((x) => [x.id, x.kisi]), [[id, "Otieno"]]);
    assert.equal(l.urunler.find((x) => x.id === urunler[3])?.yerlesim, undefined);
  });

  test("raf ayrılıp mal başka bölüme geçince o raf hiçbir şey seçmez, transferle gidip yeniden gelince de; geri alınca yine önerir", async () => {
    await stok({ 0: 10, 1: 5 });
    const id = await say([{ u: 0, n: 10, raf: "A2" }, { u: 1, n: 5, raf: "A2" }]);
    const [a2, c] = await bolumler("A2", "C");
    assert.deepEqual(await suz("a2"), { 0: 10, 1: 5 });
    await tasi(null, a2, [[0, 10]]);
    assert.deepEqual(await suz("a2"), { 1: 5 });
    // Geri alma: taşıma ve tersi birbirini götürür
    await tasi(a2, null, [[0, 10]]);
    assert.deepEqual(await suz("a2"), { 0: 10, 1: 5 });
    await tasi(null, a2, [[0, 10]]);
    await tasi(a2, c, [[0, 4]]);
    // Yeni mal geldi, bölümü sorulmadı: ne raf ne sayım süzgeci seçer
    await stok({ 0: 17, 1: 5 });
    assert.deepEqual([await suz("a2"), await suz({ sayim: id })], [{ 0: 0, 1: 5 }, { 0: 0, 1: 0 }]);
    assert.equal((await tur(0))?.tur, "kalan");
  });

  test("birden çok yerde sayılan: adetleri yerleriyle gelir; elle düzeltilen raf geçer, adedi bilinmez", async () => {
    await stok({ 0: 10, 1: 4, 2: 9 });
    await say([{ u: 0, n: 4, raf: "R1" }, { u: 0, n: 6, raf: "R2" }, { u: 1, n: 7, raf: "R1" }, { u: 1, n: 4, raf: "R2" }, { u: 2, n: 9, raf: "R1" }]);
    assert.deepEqual(await suz("r1"), { 0: 0, 1: 0, 2: 9 });
    assert.deepEqual(await tur(0), { tur: "cok", yerler: [{ yer: "n:r1", adet: 4 }, { yer: "n:r2", adet: 6 }], sayimlar: (await tur(0))!.sayimlar, sec: 0 });
    const rafKaydiYaz = (urunId: number, raflar: string[]) => db.insert(s.magazaStokRafKayitlari).values({ branchId: "nairobi", urunId, depoId: depo, raflar, kaynak: "elle", an: an(), kisiId: kisi.mudur.id });
    await rafKaydiYaz(urunler[2], ["R7"]);
    assert.deepEqual([await suz("r1"), await suz("r7")], [{ 0: 0, 1: 0 }, { 2: 0 }]);
    assert.deepEqual([(await tur(2))?.tur, (await tur(2))?.yerler], ["tek", [{ yer: "n:r7", adet: 0 }]]);
    await rafKaydiYaz(urunler[2], ["R7", "R8"]);
    assert.deepEqual([(await tur(2))?.tur, (await tur(2))?.yerler.map((x) => x.adet)], ["cok", [0, 0]]);
  });

  test("hangi sayımlar girer: uygulanan; iptal, süren, denemede duran, geri alınan okutma ve reddedilen satır girmez", async () => {
    await stok({ 0: 5, 1: 5, 2: 5, 3: 5, 4: 5, 5: 5 });
    await say([{ u: 0, n: 5, raf: "Z1" }], { durum: "iptal", uygulandiAt: null });
    await say([{ u: 0, n: 5, raf: "Z2" }], { egitim: true });
    await say([{ u: 0, n: 5, raf: "Z3", geri: true }]);
    await belge({ tur: "sayim", depoId: depo }, [{ u: 0, n: 5, raf: "Z4" }], { karar: "ret" });
    await belge({ tur: "sayim", depoId: depo }, [{ u: 0, n: 5, raf: "Z5" }], { uygulanmadi: "urun_yok" });
    // Mağaza'nın sayımı: ürün bu depoya hiç transfer edilmedi
    await say([{ u: 0, n: 5, raf: "Z6" }], { depoId: null });
    assert.deepEqual([await notlar(), (await oku()).yerler], [[], undefined]);
    // Denemede sayılıp devirde gerçek olan sayım
    await say([{ u: 1, n: 5, raf: "Y1" }], { gercekOlduAt: an() });
    assert.deepEqual(await suz("y1"), { 1: 5 });
  });

  test("satış alanının sayımı yalnız ondan sonra uygulanan transferin ürününde; sonraki satış alanı sayımının rafı görünmez", async () => {
    // Öbür sınamaların satış alanı sayımlarına girmeyen ürünler
    await stok({ 5: 10, 6: 6, 7: 4 });
    await transfer([{ u: 7, n: 4 }]);
    const id = await say([{ u: 5, n: 10, raf: "A2" }, { u: 6, n: 6, raf: "A2" }, { u: 7, n: 4, raf: "A2" }], { depoId: null });
    assert.deepEqual(await notlar(), [], "transfer sayımdan önce");
    await transfer([{ u: 5, n: 10 }]);
    assert.deepEqual([await suz("a2"), await suz({ sayim: id })], [{ 5: 10 }, { 5: 0 }]);
    await say([{ u: 5, n: 3, raf: "S1" }], { depoId: null });
    assert.deepEqual([await notlar(), await suz("a2")], [["A2 1"], { 5: 10 }]);
    // Deponun kendi sayımı adedin yerine geçer
    await say([{ u: 5, n: 7, raf: "A2" }]);
    assert.deepEqual(await suz("a2"), { 5: 7 });
  });

  test("kör sayım: gizli ürünün rafı, sayımı ve adedi personele gitmez, yetkiliye gider; depo sayımdayken süzgeç yok", async () => {
    await stok({ 0: 10, 3: 6 });
    await say([{ u: 0, n: 10, raf: "A2" }, { u: 3, n: 6, raf: "B7" }]);
    const [a2] = await bolumler("A2");
    const islem = await tasi(null, a2, [[0, 2], [3, 1]]);
    const acik = await say([], { durum: "sayiliyor", uygulandiAt: null, onaylandiAt: null, depoId: null, kapsam: "bolum", kapsamKategoriler: ["Bedroom"] });
    const p = await oku(kisi.personel);
    assert.deepEqual([p.gizli, p.urunler.map((x) => urunler.indexOf(x.id)), await notlar(kisi.personel)], [true, [3], ["B7 1"]]);
    assert.ok(!JSON.stringify(p).includes("A2"), "gizli ürünün rafı yanıtta yok");
    assert.deepEqual(await notlar(kisi.mudur), ["A2 1", "B7 1"]);
    // Geçmiş taşımalar da: ürünün adı, adedi ve kaç ürün olduğu yok; sayım sürdüğü bir kez yazar
    const g = await y.bolumTasimalari(kisi.personel, "nairobi", depo, null, db);
    assert.deepEqual([g.gizli, g.tasimalar.map((t) => [t.urun, t.adet]), Object.keys(g.tasimalar[0])], [true, [[1, 1]], ["sira", "an", "kisi", "kaynak", "hedef", "urun", "adet"]]);
    // Taşımanın istek kimliği gitmez: onunla yinelenen taşıma isteği gizli ürünün adedini tahmin ettirirdi
    assert.ok(!JSON.stringify(g).includes(islem));
    const sira = g.tasimalar[0].sira;
    assert.deepEqual(await y.bolumTasimasininUrunleri(kisi.personel, "nairobi", sira, db), { urunler: [{ id: urunler[3], ad: "Cushion", adet: 1 }] });
    const yetkili = await y.bolumTasimalari(kisi.mudur, "nairobi", depo, null, db);
    assert.deepEqual([yetkili.gizli, yetkili.tasimalar.map((t) => [t.urun, t.adet])], [false, [[2, 3]]]);
    // Sayımın kapsamında bu depodan ürün yokken de aynı yazar: kaç ürünün gizlendiği hiçbir yerden anlaşılmaz
    await db.update(s.magazaStokBelgeleri).set({ kapsamKategoriler: ["Boş kategori"] }).where(eq(s.magazaStokBelgeleri.id, acik));
    const bos = await oku(kisi.personel);
    assert.deepEqual([bos.gizli, bos.urunler.length, (await y.bolumTasimalari(kisi.personel, "nairobi", depo, null, db)).gizli], [true, 2, true]);
    await db.update(s.magazaStokBelgeleri).set({ depoId: depo }).where(eq(s.magazaStokBelgeleri.id, acik));
    const m = await oku(kisi.mudur);
    assert.deepEqual([m.sayimda, m.yerler, m.sayimlar], [true, undefined, undefined]);
    await red(tasi(null, a2, [[0, 1]], { kim: kisi.mudur }), BOLUM_SAYIMDA);
    await db.update(s.magazaStokBelgeleri).set({ durum: "iptal" }).where(eq(s.magazaStokBelgeleri.id, acik));
  });

  // ---------------------------------------------------------------- Geçmiş taşımalar

  test("geçmiş: en yenisi önce, bugünkü adlarla ve arşiv işaretiyle, sayfa sayfa; başka depo ve şube", async () => {
    await stok({ 0: 100, 1: 40 });
    const [a, b2] = await bolumler("Raf A", "Raf B");
    await tasi(null, a, [[0, 60], [1, 3]]);
    await tasi(a, b2, [[0, 20]], { kim: kisi.mudur });
    await tasi(b2, a, [[0, 20]]);
    await y.bolumKaydet(kisi.mudur, "nairobi", depo, { id: a, ad: "Raf Ana" }, db);
    await y.bolumArsivle(kisi.mudur, "nairobi", depo, b2, db);
    const { tasimalar, sonraki } = await y.bolumTasimalari(kisi.personel, "nairobi", depo, null, db);
    const A = { ad: "Raf Ana", arsiv: false };
    const B = { ad: "Raf B", arsiv: true };
    assert.deepEqual(tasimalar.map((t) => [t.kaynak, t.hedef, t.urun, t.adet, t.kisi]), [
      [B, A, 1, 20, "Otieno"],
      [A, B, 1, 20, "Wanjiru"],
      [null, A, 2, 63, "Otieno"],
    ]);
    assert.equal(sonraki, null);
    const { sira } = tasimalar[2];
    assert.deepEqual(await y.bolumTasimasininUrunleri(kisi.personel, "nairobi", sira, db), { urunler: [{ id: urunler[0], ad: "Duvet Cover Beige", adet: 60 }, { id: urunler[1], ad: "Duvet Cover Grey", adet: 3 }] });
    for (let i = 0; i < y.GECMIS_TASIMA_ADIMI; i++) await tasi(null, a, [[0, 1]]);
    const s1 = await y.bolumTasimalari(kisi.personel, "nairobi", depo, null, db);
    const s2 = await y.bolumTasimalari(kisi.personel, "nairobi", depo, s1.sonraki, db);
    assert.deepEqual([s1.tasimalar.length, s2.tasimalar.length, s2.sonraki, s2.tasimalar[0].sira], [y.GECMIS_TASIMA_ADIMI, 3, null, tasimalar[0].sira]);
    for (const kim of [kisi.subesiz, kisi.mombasaMuduru]) {
      await red(y.bolumTasimalari(kim, "nairobi", depo, null, db), /./);
      await red(y.bolumTasimasininUrunleri(kim, "nairobi", sira, db), /./);
    }
    // Başka şubenin taşıması kendi şubesinden sorulunca yok
    for (const no of [sira, 0, "x", null]) assert.deepEqual(await y.bolumTasimasininUrunleri(kisi.mombasaMuduru, "mombasa", no, db), { urunler: [] });
    await red(y.bolumTasimalari(kisi.mombasaMuduru, "mombasa", depo, null, db), DEPO_YOK);
    await red(y.bolumTasimalari(kisi.ana, "kafe", depo, null, db), /./);
  });

  test("arama: dili Türkçe olmayan mağazada İngilizce sözcük Türkçe adı bulur; Türkçe mağazada sorulmaz", async () => {
    assert.deepEqual(await y.esanlamliUrunler(kisi.personel, "nairobi", "towel", db), [urunler[2]]);
    for (const a of ["", "  ", 5, null]) assert.deepEqual(await y.esanlamliUrunler(kisi.personel, "nairobi", a, db), []);
    await db.update(s.branches).set({ locale: "tr" }).where(eq(s.branches.id, "nairobi"));
    assert.deepEqual(await y.esanlamliUrunler(kisi.personel, "nairobi", "towel", db), []);
    await db.update(s.branches).set({ locale: "en" }).where(eq(s.branches.id, "nairobi"));
    for (const kim of [kisi.subesiz, kisi.mombasaMuduru]) await red(y.esanlamliUrunler(kim, "nairobi", "towel", db), /./);
  });

  // ---------------------------------------------------------------- Stok aynı kalır

  const oteki = async () =>
    JSON.stringify([
      await db.select().from(s.magazaStokOzetleri),
      await db.select().from(s.magazaStokBelgeleri).orderBy(asc(s.magazaStokBelgeleri.id)),
      await db.select().from(s.magazaStokBelgeSatirlari).orderBy(asc(s.magazaStokBelgeSatirlari.belgeId), asc(s.magazaStokBelgeSatirlari.urunId)),
      await db.select().from(s.magazaStokOkutmalari).orderBy(asc(s.magazaStokOkutmalari.id)),
    ]);

  test("iki kişi aynı anda ayırınca: rastgele taşıma, yineleme ve bölüm açma; hiçbir bölüm eksiye inmez, toplam ve belgeler aynı", async () => {
    const ilk: Record<number, number> = { 0: 40, 1: 25, 2: 60, 3: 1, 4: 7 };
    await stok(ilk);
    await say([{ u: 0, n: 30, raf: "R1" }, { u: 1, n: 25, raf: "R2" }]);
    const b = await bolumler("R1", "R2", "R3");
    const once = await oteki();
    let tohum = 20261226;
    const rast = (n: number) => (tohum = (tohum * 48271) % 2147483647) % n;
    const yerler: (number | null)[] = [null, ...b];
    let yapilan = 0;
    for (let tur2 = 0; tur2 < 500; tur2++) {
      const istekler = Array.from({ length: 4 }, () => {
        const kaynak = yerler[rast(4)];
        const hedef = yerler.filter((x) => x !== kaynak)[rast(3)];
        const l = [0, 1, 2, 3, 4].filter(() => rast(4) === 0).map((i): [number, number] => [i, 1 + rast(6)]);
        return { kaynak, hedef, l: l.length ? l : ([[0, 1]] as [number, number][]), islemId: randomUUID() };
      });
      // Birinci istek iki kez gönderilir (çift dokunuş); ara sıra yeni bölümler de açılır
      const r = await Promise.allSettled([
        ...[...istekler, istekler[0]].map((x, i) => tasi(x.kaynak, x.hedef, x.l, { islemId: x.islemId, kim: i % 2 ? kisi.mudur : kisi.personel })),
        ...(tur2 % 100 === 0 ? [y.bolumleriEkle(kisi.mudur, "nairobi", depo, { adlar: ["Yeni 1", "Yeni 2"] }, db)] : []),
      ]);
      for (const x of r) if (x.status === "rejected") assert.equal((x.reason as Error).constructor.name, "UserError", String(x.reason));
      yapilan += r.slice(0, 4).filter((x) => x.status === "fulfilled").length;
    }
    assert.ok(yapilan > 500, `yeterince taşıma yapıldı (${yapilan})`);
    const stoklar = (await y.bolumBakiyeleri(db, "nairobi", { depoIds: [depo] })).get(depo)!;
    for (const [i, n] of Object.entries(ilk)) {
      const l = [...(stoklar.get(urunler[Number(i)])?.values() ?? [])];
      assert.ok(l.every((q) => q > 0), "bölüm eksi ya da sıfır yazılmaz");
      assert.ok(l.reduce((t, q) => t + q, 0) <= n, "bölümlerin toplamı deponunkini geçmez");
    }
    const islemler = (await db.execute(sql`select islem_id, urun_id, sum(miktar)::int t, count(*)::int n from magaza_stok_bolum_hareketleri where islem_id is not null group by 1, 2`)) as unknown as { t: number; n: number }[];
    assert.ok(islemler.every((x) => (x.n === 2 && x.t === 0) || x.n === 1), "taşıma ürün başına bir kez yazılır, iki bölüm arasında toplam sıfır");
    assert.equal(await oteki(), once, "özet, belgeler, satırlar ve okutmalar olduğu gibi");
  });

  test("listeler ve geçmiş kilit beklemez: şube ve depo satırı başkasında kilitliyken yanıt gelir", async () => {
    await stok({ 0: 10 });
    await say([{ u: 0, n: 10, raf: "A2" }]);
    await bolumler("A2");
    await db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from branches where id = 'nairobi' for update`);
      await tx.execute(sql`select 1 from magaza_depolari where id = ${depo} for update`);
      const sure = new Promise((_, r) => setTimeout(() => r(new Error("kilit beklendi")), 5_000).unref());
      await Promise.race([Promise.all([oku(), y.bolumTasimalari(kisi.personel, "nairobi", depo, null, db), y.esanlamliUrunler(kisi.personel, "nairobi", "towel", db)]), sure]);
    });
  });
});
