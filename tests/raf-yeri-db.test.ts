// Ürünün son bilinen yeri (docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer), gerçek Postgres'te: sayımın raf notu ve bölümü, Ürün
// bul'un kartında ve kasanın menü kaleminde (imzalı uçla):
// - yalnız kasada uygulanmış sayımın geri alınmamış okutması; süren, bekleyen, onaylı, iptal ve geri çekilmiş sayım sayılmaz; sonuç
//   denemenin devrinden önce, sırasında ve sonra aynı;
// - bölümler: bölümün bugünkü adı, boş bölüm bir şey değiştirmez, adlı bölümü yazan kartta yer tekrarlanmaz (kasanın metninde
//   kalır), arşivdeki bölümün yerine eski not dönmez; iç depolar ya da stok kapalıyken deponun yeri ya da hiçbir yer okunmaz;
// - kör sayım: personelin yanıtında deneme stoğu varken de adet yok, yer var;
// - menü işareti olay başına bir kez ve bildirimin işleminden sonra; `rev` ve `updatedAt` oynamaz; işaret yazılamasa da belge
//   uygulanmıştır ve kilitli işaret satırı bildirimi bekletmez; kafenin yanıtı ve sorguları değişmez.
// Saf kural tests/raf-yeri.test.ts'te.
//
// RAF_YERI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/raf-yeri-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { PosMenuItem } from "../src/lib/menu/pos-menu";
import type { GecisGovdesi } from "../src/lib/perakende/stok-kasa";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

const SERVER_URL = process.env.RAF_YERI_TEST_DATABASE_URL;
const DB_NAME = `lm_raf_yeri_${process.pid}`;
const KASA = "KASA-ornek-R1";
const SUBE = "nairobi";
const MENU = "https://ladmin.ornek.invalid/api/panel/pos/menu";
// Uydurma anahtarlar; gerçek değil
const ANAHTAR: Record<string, string> = {
  tuzla: "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh",
  marina: "marina-kasasi-uydurma-anahtar-0123456789-abcdef",
  [SUBE]: "nairobi-kasasi-uydurma-anahtar-0123456789-abcde",
};
const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"];
type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;
type Urun = "bej" | "gri" | "havlu";
type Okutma = { u: Urun; raf?: string; bolum?: number; adet?: number };
type Asama = "sayiliyor" | "kasada" | "incelemede" | "onaylandi" | "uygulandi";

describe("ürünün son bilinen yeri, veritabanında", { skip: !SERVER_URL && "RAF_YERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let d: typeof import("../src/server/perakende/ic-depo");
  let bul: typeof import("../src/server/perakende/urun-bul");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let devir: typeof import("../src/server/perakende/stok-devir");
  let ozellik: typeof import("../src/server/branch-features");
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  let menu: typeof import("../src/server/asilpos/menu");
  const kisi = {} as Record<"ana" | "personel", Kisi>;
  const urun = {} as Record<Urun, number>;
  const BARKOD: Record<Urun, string> = { bej: "8680000000013", gri: "8680000000020", havlu: "8680000000037" };
  let arka = 0;
  /** Yanıttan sonraya bırakılan işler (`after`) */
  const afters: (() => unknown)[] = [];
  const gunluk: string[] = [];
  let gunlukluIstemci: postgres.Sql;
  let gunlukluDb: DB;
  const globalDb = globalThis as unknown as { __lafDb?: DB };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "raf-yeri-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET", "ASILPOS_UZAKTAN_PANEL_SECRET"]) delete process.env[k];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => ({ get: () => undefined, set: () => {} }), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((x) => ({ ...x, active: true }))).onConflictDoNothing();
    await db.insert(s.branches).values({ id: SUBE, name: "Nairobi", sortOrder: 4, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: STOKLU });
    const yeniKisi = async (name: string, email: string, role: "admin" | "staff", branchId: string | null): Promise<Kisi> => {
      const [{ id }] = await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id });
      return { id, name, role, branchId };
    };
    kisi.ana = await yeniKisi("Asıl", "asil@ornek.com", "admin", null);
    kisi.personel = await yeniKisi("Otieno", "otieno@ornek.com", "staff", SUBE);
    const k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    y = await import("../src/server/perakende/depo-bolumu");
    d = await import("../src/server/perakende/ic-depo");
    bul = await import("../src/server/perakende/urun-bul");
    kasa = await import("../src/server/perakende/stok-kasa");
    devir = await import("../src/server/perakende/stok-devir");
    ozellik = await import("../src/server/branch-features");
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    menu = await import("../src/server/asilpos/menu");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)`);
    const yeni = async (ad: string, barkod: string, renk?: string) =>
      (await k.urunOlustur(kisi.ana, SUBE, { ad, barkod, fiyat: 1_990_00, ...(renk ? { grupKodu: "DC", nitelikler: [{ name: "Colour", value: renk }] } : {}) }, db)).urun.id;
    urun.bej = await yeni("Duvet Cover", BARKOD.bej, "Beige");
    urun.gri = await yeni("Duvet Cover", BARKOD.gri, "Grey");
    urun.havlu = await yeni("Bath Towel", BARKOD.havlu);
    arka = (await d.depoKaydet(kisi.ana, SUBE, { ad: "Back room" }, db)).id;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, secret] of Object.entries(ANAHTAR)) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    for (const id of Object.keys(ANAHTAR)) await db.transaction((tx) => menu.writeMenuKaynagi(tx, id, "panel", "test"));
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, sorgu) => void gunluk.push(sorgu) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Yalnız bu testin geçici veritabanında: her test temiz sayımlarla başlar */
  beforeEach(async () => {
    await db.execute(sql`truncate magaza_stok_belgeleri, magaza_stok_bolum_hareketleri, magaza_depo_bolumleri, magaza_stok_ozetleri cascade`);
    await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, SUBE));
    await db.update(s.magazaDepolari).set({ ad: "Back room", arsivlendiAt: null }).where(eq(s.magazaDepolari.id, arka));
    afters.length = 0;
  });

  /** Yanıttan sonraki işler koşar */
  const sonra = async () => {
    for (const fn of afters.splice(0)) await fn();
  };
  const sayac = async (sube = SUBE) => Number(((await db.select({ v: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, `pos_menu:${sube}`)))[0]?.v as { n?: number } | undefined)?.n ?? 0);
  const okut = async (belge: number, l: readonly Okutma[], geriAlinan?: string) => {
    const idler: string[] = [];
    for (const o of l) {
      const an = new Date().toISOString();
      const id = randomUUID();
      const r = await b.okutmalariYaz(kisi.ana, belge, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: an, olaylar: [{ id, zaman: an, adet: o.adet ?? 7, urunId: urun[o.u], bolum: o.raf ?? null, bolumId: o.bolum ?? null, ...(geriAlinan ? { geriAlinan } : {}) }] }, db);
      assert.equal(r.yazilan, 1, JSON.stringify(r));
      idler.push(id);
    }
    return idler;
  };
  const surumu = async (id: number) => (await db.select({ surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0].surum;
  const bildir = async (id: number, o: { egitim?: boolean; anahtar?: string; uygulanan?: [number, number][]; depo?: number | null } = {}) =>
    b.kasaUygulandiYaz(
      SUBE,
      { belge: id, surum: await surumu(id), kasa: KASA, egitim: o.egitim ?? false, an: new Date(), uygulanan: o.uygulanan ?? [], uygulanmayan: [], depoBakiyeleri: o.depo ? (o.uygulanan ?? []).map(([u, n]): [number, number, number] => [o.depo!, u, n]) : [], anahtar: o.anahtar ?? randomUUID() },
      db,
    );
  /** Sayımı açar, okutur ve istenen aşamaya kadar götürür (uygulanan sayımın yanıttan sonraki işleri de koşar) */
  const say = async (l: readonly Okutma[], o: { depo?: number | null; asama?: Asama; egitim?: boolean } = {}) => {
    const asama = o.asama ?? "uygulandi";
    const { id } = await b.belgeAc(kisi.ana, SUBE, { tur: "sayim", kapsam: "tam", depo: o.depo ?? null }, db);
    await okut(id, l);
    if (asama === "sayiliyor") return id;
    const { surum } = await b.sayimiBitir(kisi.ana, id, db);
    if (asama === "kasada") return id;
    const urunler = [...new Set(l.map((x) => urun[x.u]))];
    await b.kasaSonucuYaz(SUBE, { belge: id, surum, kasa: KASA, egitim: o.egitim ?? false, satirlar: urunler.map((u) => [u, 0, 7, 0]), sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    if (asama === "incelemede") return id;
    await b.sayimiOnayla(kisi.ana, id, await bakilmisOnay(b, kisi.ana, id, "degistirme", db), db);
    if (asama === "onaylandi") return id;
    await bildir(id, { egitim: o.egitim, depo: o.depo, uygulanan: urunler.map((u) => [u, 7]) });
    await sonra();
    return id;
  };
  const kart = async (u: Urun, k: Kisi = kisi.ana) => (await bul.urunBul(k, SUBE, BARKOD[u], db))!;
  /** Karttaki yerler: "Raf 3", "Back room: R1, R4" */
  const yerler = async (u: Urun) => ((await kart(u)).raflar ?? []).map((x) => `${x.depoAdi ? `${x.depoAdi}: ` : ""}${x.raflar.join(", ")}`);
  const sor = async (sube: string, o: { etag?: string; gunlukle?: boolean } = {}) => {
    const u = new URL(`${MENU}?sube=${sube}`);
    menu.posMenuLimiter.reset();
    const sakli = { info: console.info, asil: globalDb.__lafDb };
    console.info = () => {};
    if (o.gunlukle) globalDb.__lafDb = gunlukluDb;
    try {
      const res = await menuRoute.GET(new Request(u.href, { headers: { ...signedHeaders(ANAHTAR[sube], "GET", u, "", Date.now()), ...(o.etag ? { "if-none-match": o.etag } : {}) } }) as unknown as NextRequest);
      const text = await res.text();
      await sonra();
      return { status: res.status, etag: res.headers.get("etag")!, text, items: text ? ((JSON.parse(text) as { items?: PosMenuItem[] }).items ?? []) : [] };
    } finally {
      console.info = sakli.info;
      globalDb.__lafDb = sakli.asil;
    }
  };
  const kalem = async (u: Urun) => (await sor(SUBE)).items.find((x) => x.id === `r${urun[u]}`)!;
  const ozet = (bakiyeler: [number, number][], depoBakiyeleri: [number, number, number][] | null, egitim = false) =>
    kasa.kasaOzetiYaz(SUBE, { kasa: KASA, anahtar: randomUUID(), egitim, an: new Date(), neden: "gun_sonu", gun: "2026-12-24", bakiyeler, disarida: 0, ...(depoBakiyeleri ? { depoBakiyeleri } : {}) } as Parameters<typeof kasa.kasaOzetiYaz>[1], db);
  const devral = (ids: readonly number[], ek: Partial<GecisGovdesi> = {}) =>
    devir.gecisiIsle(SUBE, { v: 4, sube: SUBE, kasa: KASA, anahtar: `gecis-${randomUUID()}`, an: new Date(), neden: "deneme_bitti", belgeler: ids.map((id) => [id, new Date(), []]), duzeltmeler: [], ...ek } as unknown as GecisGovdesi, db);

  test("yalnız uygulanmış sayımın canlı okutması; öbür durumlar ve geri alınan okutma görünmez", async () => {
    assert.equal("raflar" in (await kart("bej")), false, "yer yokken yanıtta alan yok");
    assert.equal("raf" in (await kalem("bej")), false, "yer yokken kalemde alan yok");
    // Süren sayım: iki raf, biri geri alınmış
    const id = await say([{ u: "bej", raf: "Raf 3" }, { u: "gri", raf: "R1" }], { asama: "sayiliyor" });
    const [yanlis] = await okut(id, [{ u: "bej", raf: "R9" }]);
    await okut(id, [{ u: "bej", adet: -7 }], yanlis);
    assert.deepEqual(await yerler("bej"), [], "sayılıyor");
    const { surum } = await b.sayimiBitir(kisi.ana, id, db);
    assert.deepEqual(await yerler("bej"), [], "kasada");
    await b.kasaSonucuYaz(SUBE, { belge: id, surum, kasa: KASA, egitim: false, satirlar: [[urun.bej, 0, 7, 0], [urun.gri, 0, 7, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    assert.deepEqual(await yerler("bej"), [], "incelemede");
    await b.sayimiOnayla(kisi.ana, id, await bakilmisOnay(b, kisi.ana, id, "degistirme", db), db);
    assert.deepEqual(await yerler("bej"), [], "onaylandı");
    assert.equal("raf" in (await kalem("bej")), false);
    await bildir(id);
    await sonra();
    assert.deepEqual(await yerler("bej"), ["Raf 3"], "uygulandı: geri alınan R9 yok");
    const k = await kart("bej");
    assert.deepEqual([k.raflar![0].depoId, k.cesitler[0].raflar?.map((x) => x.raflar)], [null, [["R1"]]], "çeşidin yeri de");
    assert.equal((await kalem("bej")).raf, "Raf 3");
    assert.equal("raf" in (await kalem("havlu")), false);

    // Sonraki iptal edilen ve geri çekilen sayımlar ve notsuz uygulanan sayım eski notu değiştirmez
    await b.belgeyiIptalEt(kisi.ana, await say([{ u: "bej", raf: "X1" }], { asama: "incelemede" }), "Yanlış sayım", db);
    await b.belgeyiGeriCek(kisi.ana, await say([{ u: "bej", raf: "X2" }], { asama: "onaylandi" }), "Yanlış sayım", db);
    await say([{ u: "bej" }, { u: "bej", raf: "   " }]);
    assert.deepEqual(await yerler("bej"), ["Raf 3"]);
    assert.deepEqual((await kart("bej")).raflar, k.raflar, "tarihi de eski sayımın");
    // Yeni notlu sayım yalnız okuttuğu ürünün yerini değiştirir; deponun sayımı Mağaza'nınkine dokunmaz
    await say([{ u: "bej", raf: "R10" }, { u: "bej", raf: "r 2" }]);
    await say([{ u: "bej", raf: "R4" }, { u: "bej", raf: "R1" }], { depo: arka });
    assert.deepEqual([await yerler("bej"), await yerler("gri")], [["r 2, R10", "Back room: R1, R4"], ["R1"]]);
    assert.equal((await kalem("bej")).raf, "r 2, R10 · Back room: R1, R4");
  });

  test("deneme sayımı gerçek sayım gibi: devirden önce ve sonra sonuç aynı; devirde uygulanan sayım bir kez haber verir", async () => {
    const ids = [await say([{ u: "bej", raf: "Raf 3" }], { egitim: true }), await say([{ u: "bej", raf: "R1" }], { egitim: true, depo: arka })];
    const once = [(await kart("bej")).raflar, (await kalem("bej")).raf];
    assert.equal(once[1], "Raf 3 · Back room: R1");
    let n = await sayac();
    // Uygulanmış sayımlar gerçek olur: yer değişmez, işaret oynamaz
    await devral(ids);
    const [{ egitim }] = await db.select({ egitim: s.magazaStokBelgeleri.egitim }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, ids[0]));
    assert.equal(egitim, false);
    await sonra();
    assert.deepEqual([(await kart("bej")).raflar, (await kalem("bej")).raf], once);
    assert.equal(await sayac(), n, "yer değişmedi");

    // Bildirimi gelmeden devirde uygulanan sayım: işaret bir kez; aynı mesaj yeniden: yok
    const bekleyen = [...ids, await say([{ u: "gri", raf: "R5" }, { u: "bej", raf: "R6" }], { egitim: true, asama: "onaylandi" })];
    n = await sayac();
    const anahtar = `gecis-${randomUUID()}`;
    await devral(bekleyen, { anahtar, neden: "geri_yukle" });
    assert.equal(await sayac(), n, "bildirim işareti beklemez");
    await sonra();
    assert.equal(await sayac(), n + 1);
    assert.deepEqual([await yerler("gri"), await yerler("bej")], [["R5"], ["R6", "Back room: R1"]]);
    await devral(bekleyen, { anahtar, neden: "geri_yukle" });
    await sonra();
    assert.equal(await sayac(), n + 1, "yinelenen mesaj");
  });

  test("bölümler: bugünkü adı, boş bölüm, Bölümsüz, adlı pay ve arşiv", async () => {
    await say([{ u: "havlu", raf: "R7" }, { u: "bej", raf: "R7" }], { depo: arka });
    const a1 = (await y.bolumKaydet(kisi.ana, SUBE, arka, { ad: "Shelf A" }, db)).id;
    assert.deepEqual([await yerler("havlu"), await yerler("bej")], [["Back room: R7"], ["Back room: R7"]], "boş bölüm yeri değiştirmez");
    // Denemede bölüme sayım: bölüm defterine yazılmaz, yeri bölümün adıdır
    await say([{ u: "bej", bolum: a1 }], { depo: arka, egitim: true });
    assert.deepEqual(await yerler("bej"), ["Back room: Shelf A"]);
    // Gerçek özette yalnız Bölümsüz'de duran ürünün notu kalır
    await ozet([[urun.bej, 7], [urun.havlu, 7]], [[arka, urun.bej, 7], [arka, urun.havlu, 7]]);
    assert.deepEqual(await yerler("havlu"), ["Back room: R7"]);
    // Gerçek sayım bölüme yazınca kart bölümü zaten söyler: yer tekrarlanmaz, kasanın metninde kalır
    await say([{ u: "bej", bolum: a1 }], { depo: arka });
    const k = await kart("bej");
    assert.ok(k.stok.durum === "adet" && k.stok.dagilim?.depolar[0].bolumler?.some((x) => x.id === a1), JSON.stringify(k.stok));
    assert.equal("raflar" in k, false, "adlı bölüm yazarken yer yok");
    assert.equal((await kalem("bej")).raf, "Back room: Shelf A");
    // Ad değişince yeni ad; arşivlenince eski not geri gelmez
    await y.bolumKaydet(kisi.ana, SUBE, arka, { id: a1, ad: "Shelf B" }, db);
    assert.equal((await kalem("bej")).raf, "Back room: Shelf B");
    await db.update(s.magazaDepoBolumleri).set({ arsivlendiAt: new Date() }).where(eq(s.magazaDepoBolumleri.id, a1));
    assert.equal("raf" in (await kalem("bej")), false);
    assert.equal((await kalem("havlu")).raf, "Back room: R7");
  });

  test("iç depolar kapalıyken deponun yeri, stok kapalıyken hiçbir yer; arşivdeki depo atlanır", async () => {
    await say([{ u: "havlu", raf: "Raf 3" }]);
    await say([{ u: "havlu", raf: "R1" }], { depo: arka });
    assert.deepEqual([await yerler("havlu"), (await kalem("havlu")).raf], [["Raf 3", "Back room: R1"], "Raf 3 · Back room: R1"]);
    await db.update(s.magazaDepolari).set({ arsivlendiAt: new Date() }).where(eq(s.magazaDepolari.id, arka));
    assert.deepEqual([await yerler("havlu"), (await kalem("havlu")).raf], [["Raf 3"], "Raf 3"]);
    await db.update(s.magazaDepolari).set({ arsivlendiAt: null }).where(eq(s.magazaDepolari.id, arka));
    await db.update(s.branches).set({ features: STOKLU.filter((x) => x !== "icdepo") }).where(eq(s.branches.id, SUBE));
    assert.deepEqual([await yerler("havlu"), (await kalem("havlu")).raf], [["Raf 3"], "Raf 3"]);
    await db.update(s.branches).set({ features: ["barkod", "varyant"] }).where(eq(s.branches.id, SUBE));
    const k = await kart("havlu");
    assert.deepEqual([k.stok, "raflar" in k, "raf" in (await kalem("havlu"))], [{ durum: "kapali" }, false, false]);
    gunluk.length = 0;
    await sor(SUBE, { gunlukle: true });
    assert.ok(gunluk.some((q) => /"perakende_urunler"/.test(q)), "günlük boş");
    assert.deepEqual(gunluk.filter((q) => /magaza_stok_okutmalari/.test(q)), [], "stok kapalıyken okutmalara gidilmez");
  });

  test("kör sayım: personelin yanıtında deneme stoğu varken de adet yok, son bilinen yer var; yönetici ikisini de görür", async () => {
    await say([{ u: "bej", raf: "Raf 3" }, { u: "gri", raf: "R2" }], { egitim: true });
    await ozet([[urun.bej, 41], [urun.gri, 43]], [[arka, urun.bej, 12]], true);
    const acik = await kart("bej", kisi.personel);
    assert.deepEqual([acik.stok.durum, acik.stok.durum === "adet" && acik.stok.deneme], ["adet", true]);
    await say([{ u: "bej", raf: "GIZLI" }], { asama: "sayiliyor" });
    const gizli = await kart("bej", kisi.personel);
    const metin = JSON.stringify(gizli);
    assert.deepEqual([gizli.stok, gizli.cesitler[0].stok], [{ durum: "gizli" }, { durum: "gizli" }]);
    assert.doesNotMatch(metin, /"miktar"|"deneme"|"dagilim"|GIZLI/, "yanıtta ne adet ne süren sayımın rafı");
    assert.deepEqual([gizli.raflar?.[0].raflar, gizli.cesitler[0].raflar?.[0].raflar], [["Raf 3"], ["R2"]]);
    const yonetici = await kart("bej");
    assert.deepEqual([yonetici.stok.durum === "adet" && yonetici.stok.miktar, yonetici.raflar], [41, gizli.raflar]);
  });

  test("menü işareti olay başına bir kez, işlemden sonra; ürünün sürümü oynamaz; kasanın alanında miktar yok", async () => {
    const urunSatiri = async () => (await db.select({ rev: s.perakendeUrunler.rev, updatedAt: s.perakendeUrunler.updatedAt }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, urun.bej)))[0];
    const ilk = await urunSatiri();
    let n = await sayac();
    const oynadi = async (ne: string, beklenen: number) => {
      await sonra();
      const yeni = await sayac();
      assert.equal(yeni - n, beklenen, `${ne}: sayaç ${n} → ${yeni}`);
      n = yeni;
    };
    const once = await sor(SUBE);
    const id = await say([{ u: "bej", raf: "Raf 3", adet: 8 }, { u: "bej", raf: "R1", adet: 5 }], { asama: "onaylandi" });
    await oynadi("okutma, bitirme, onay", 0);
    const anahtar = randomUUID();
    assert.deepEqual(await bildir(id, { anahtar }), { tekrar: false });
    assert.equal(await sayac(), n, "bildirimin işlemi işareti yazmaz");
    await oynadi("uygulandı", 1);
    assert.deepEqual(await bildir(id, { anahtar }), { tekrar: true });
    await oynadi("yinelenen bildirim", 0);
    const yeni = await sor(SUBE, { etag: once.etag });
    assert.equal(yeni.status, 200, "eski işaretle 304 değil");
    const k = yeni.items.find((x) => x.id === `r${urun.bej}`)!;
    assert.deepEqual([k.raf, k.rev], ["R1, Raf 3", ilk.rev]);
    assert.deepEqual(await urunSatiri(), ilk, "ürünün satırına dokunulmaz");
    // Kalemin başka hiçbir alanı değişmedi: miktar, tarih yok
    const { raf: _raf, ...kalan } = k;
    assert.deepEqual(kalan, once.items.find((x) => x.id === k.id));

    await say([{ u: "gri" }]);
    await oynadi("notsuz sayım", 0);
    const mk = (await b.belgeAc(kisi.ana, SUBE, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" }, db)).id;
    await okut(mk, [{ u: "gri" }]);
    await b.belgeyiTamamla(kisi.ana, mk, db);
    await bildir(mk);
    await oynadi("mal kabul", 0);

    const depo = (await d.depoKaydet(kisi.ana, SUBE, { ad: "Annex" }, db)).id;
    await d.depoKaydet(kisi.ana, SUBE, { id: depo, ad: "Annex", not: "arka kapı" }, db);
    await oynadi("yeni depo ve notu", 0);
    await d.depoKaydet(kisi.ana, SUBE, { id: depo, ad: "Annex 2", not: "arka kapı" }, db);
    await oynadi("deponun adı", 1);
    const raf = (await y.bolumKaydet(kisi.ana, SUBE, depo, { ad: "A1" }, db)).id;
    await oynadi("yeni bölüm", 0);
    await y.bolumKaydet(kisi.ana, SUBE, depo, { id: raf, ad: "A2" }, db);
    await oynadi("bölümün adı", 1);
    for (const [ne, is] of [
      ["bölüm arşivi", () => y.bolumArsivle(kisi.ana, SUBE, depo, raf, db)],
      ["bölüm arşivden", () => y.bolumGeriAl(kisi.ana, SUBE, depo, raf, db)],
      ["depo arşivi", () => d.depoArsivle(kisi.ana, SUBE, depo, db)],
      ["depo arşivden", () => d.depoGeriAl(kisi.ana, SUBE, depo, db)],
    ] as const) {
      await is();
      await oynadi(ne, 1);
      await is();
      await oynadi(`${ne}, yeniden`, 0);
    }

    // Stok ve iç depolar aynı işlemde; başka özellik ve kafe oynatmaz
    const cevir = (branchId: string, feature: "icdepo" | "stok" | "barkod" | "garson", on: boolean) => db.transaction((tx) => ozellik.setBranchFeatureTx(tx, { branchId, feature, on }, { name: "test" }));
    for (const f of ["icdepo", "stok"] as const) {
      for (const on of [false, true]) {
        await cevir(SUBE, f, on);
        assert.equal(await sayac(), n + 1, `${f} ${on}: aynı işlemde`);
        await oynadi(`${f} ${on}`, 1);
      }
    }
    await cevir(SUBE, "barkod", false);
    await oynadi("barkod", 0);
    const tuzla = await sayac("tuzla");
    await cevir("tuzla", "garson", false);
    assert.equal(await sayac("tuzla"), tuzla, "kafenin aç-kapası işareti oynatmaz");
    await cevir("tuzla", "garson", true);
  });

  test("işaret yazılamasa da belge uygulanmıştır; kilitli işaret satırı kasanın bildirimini bekletmez", async () => {
    const n = await sayac();
    const id = await say([{ u: "bej", raf: "Raf 3" }], { asama: "onaylandi" });
    await db.execute(sql.raw(`create function raf_yeri_patla() returns trigger language plpgsql as $$ begin raise exception 'deneme hatası'; end $$`));
    await db.execute(sql.raw(`create trigger raf_yeri_patla before insert or update on integration_state for each row when (new.key = 'pos_menu:${SUBE}') execute function raf_yeri_patla()`));
    const satirlar: string[] = [];
    const eski = console.error;
    console.error = (...a: unknown[]) => void satirlar.push(a.map(String).join(" "));
    try {
      assert.deepEqual(await bildir(id), { tekrar: false });
      await sonra();
    } finally {
      console.error = eski;
      await db.execute(sql.raw(`drop trigger raf_yeri_patla on integration_state`));
    }
    assert.equal(satirlar.length, 1, satirlar.join("\n"));
    assert.deepEqual([(await db.select({ durum: s.magazaStokBelgeleri.durum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0].durum, await yerler("bej")], ["uygulandi", ["Raf 3"]]);
    assert.equal(await sayac(), n, "işaret oynamadı");

    // Başka bir yazım şubenin işaretini tutarken gelen bildirim
    const ikinci = await say([{ u: "bej", raf: "Raf 4" }], { asama: "onaylandi" });
    let birak = () => {};
    let tutuldu = () => {};
    const tutulana = new Promise<void>((r) => (tutuldu = r));
    const tutan = db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from integration_state where key = ${`pos_menu:${SUBE}`} for update`);
      tutuldu();
      await new Promise<void>((r) => (birak = r));
    });
    await tutulana;
    let saat: ReturnType<typeof setTimeout> | undefined;
    try {
      const sonuc = await Promise.race([bildir(ikinci), new Promise((r) => (saat = setTimeout(() => r("bekledi"), 5000)))]);
      assert.deepEqual(sonuc, { tekrar: false });
    } finally {
      clearTimeout(saat);
      birak();
      await tutan;
    }
    await sonra();
    assert.equal(await sayac(), n + 1);
  });

  test("kafe: menünün yanıtı ve sorguları mağazanın sayımından etkilenmez", async () => {
    const oku = async (sube: string) => {
      gunluk.length = 0;
      const r = await sor(sube, { gunlukle: true });
      return { status: r.status, etag: r.etag, text: r.text.replace(/"now":"[^"]+"/, ""), sorgular: [...gunluk] };
    };
    // İlk soru içeriğin özetini yazar
    for (const sube of ["tuzla", "marina"]) await sor(sube);
    const once = [await oku("tuzla"), await oku("marina")];
    await say([{ u: "bej", raf: "Raf 3" }]);
    const simdi = [await oku("tuzla"), await oku("marina")];
    assert.deepEqual(simdi, once);
    assert.equal(once[0].status, 200);
    assert.deepEqual(once.flatMap((x) => x.sorgular).filter((q) => /magaza_|perakende_/.test(q)), []);
  });
});
