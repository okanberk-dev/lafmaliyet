// Ürünün son bilinen yeri (docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer), gerçek Postgres'te: sayımın raf notu ve bölümü, Ürün
// bul'un kartında ve kasanın menü kaleminde (imzalı uçla):
// - yalnız kasada uygulanmış sayımın geri alınmamış okutması; süren, bekleyen, onaylı, iptal ve geri çekilmiş sayım sayılmaz; sonuç
//   denemenin devrinden önce, sırasında ve sonra aynı;
// - bölümler: bölümün bugünkü adı, boş bölüm bir şey değiştirmez, adlı bölümü yazan kartta yer tekrarlanmaz (kasanın metninde
//   kalır), arşivdeki bölümün yerine eski not dönmez; iç depolar ya da stok kapalıyken deponun yeri ya da hiçbir yer okunmaz;
// - kör sayım: personelin yanıtında deneme stoğu varken de adet yok, yer var;
// - menü işareti olay başına bir kez ve bildirimin işleminden sonra; `rev` ve `updatedAt` oynamaz; işaret yazılamasa da belge
//   uygulanmıştır ve kilitli işaret satırı bildirimi bekletmez; kafenin yanıtı ve sorguları değişmez;
// - yerin yazılması (src/server/perakende/raf-kaydi.ts, raf-notlari.ts): elle düzeltme, bölümler arası taşıma, transferden sonra taşınan
//   notlar. Her yazımdan önce ve sonra okutmalar, belgeler, satırları,
//   özetler ve bölüm defteri bayt bayt aynı (`yaz`); süren sayımın okutması beklemez; yetki ve şube kapıları.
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
const KOMSU = "mombasa";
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
  let rk: typeof import("../src/server/perakende/raf-kaydi");
  let rn: typeof import("../src/server/perakende/raf-notlari");
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  let menu: typeof import("../src/server/asilpos/menu");
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "sinirli" | "komsuMudur" | "kafe" | "subesiz", Kisi>;
  const urun = {} as Record<Urun, number>;
  const BARKOD: Record<Urun, string> = { bej: "8680000000013", gri: "8680000000020", havlu: "8680000000037" };
  let arka = 0;
  /** Başka bir mağazanın ürünü ve deposu */
  const komsu = { urun: 0, depo: 0 };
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
    await db.insert(s.branches).values({ id: KOMSU, name: "Mombasa", sortOrder: 5, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: STOKLU });
    const yeniKisi = async (name: string, email: string, role: "admin" | "manager" | "staff", branchId: string | null): Promise<Kisi> => {
      const [{ id }] = await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id });
      return { id, name, role, branchId };
    };
    kisi.ana = await yeniKisi("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await yeniKisi("Amina", "amina@ornek.com", "manager", SUBE);
    kisi.personel = await yeniKisi("Otieno", "otieno@ornek.com", "staff", SUBE);
    kisi.sinirli = { ...(await yeniKisi("Sınırlı", "sinirli@ornek.com", "admin", null)), subeKapsami: [KOMSU], anaIsletme: false };
    kisi.komsuMudur = await yeniKisi("Wanjiru", "wanjiru@ornek.com", "manager", KOMSU);
    kisi.kafe = await yeniKisi("Barista", "barista@ornek.com", "staff", "tuzla");
    kisi.subesiz = await yeniKisi("Şubesiz", "subesiz@ornek.com", "staff", null);
    const k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    y = await import("../src/server/perakende/depo-bolumu");
    d = await import("../src/server/perakende/ic-depo");
    bul = await import("../src/server/perakende/urun-bul");
    kasa = await import("../src/server/perakende/stok-kasa");
    devir = await import("../src/server/perakende/stok-devir");
    ozellik = await import("../src/server/branch-features");
    rk = await import("../src/server/perakende/raf-kaydi");
    rn = await import("../src/server/perakende/raf-notlari");
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    menu = await import("../src/server/asilpos/menu");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)`);
    const yeni = async (ad: string, barkod: string, renk?: string) =>
      (await k.urunOlustur(kisi.ana, SUBE, { ad, barkod, fiyat: 1_990_00, ...(renk ? { grupKodu: "DC", nitelikler: [{ name: "Colour", value: renk }] } : {}) }, db)).urun.id;
    urun.bej = await yeni("Duvet Cover", BARKOD.bej, "Beige");
    urun.gri = await yeni("Duvet Cover", BARKOD.gri, "Grey");
    urun.havlu = await yeni("Bath Towel", BARKOD.havlu);
    arka = (await d.depoKaydet(kisi.ana, SUBE, { ad: "Back room" }, db)).id;
    komsu.urun = (await k.urunOlustur(kisi.ana, KOMSU, { ad: "Lamp", barkod: "8680000000044", fiyat: 1_000_00 }, db)).urun.id;
    komsu.depo = (await d.depoKaydet(kisi.ana, KOMSU, { ad: "Annex" }, db)).id;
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
      const r = await b.okutmalariYaz(kisi.ana, belge, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: an, olaylar: [{ id, zaman: an, adet: o.adet ?? 7, urunId: urun[o.u], bolum: o.raf ?? null, ...(o.raf ? {} : { bolumId: o.bolum ?? null }), ...(geriAlinan ? { geriAlinan } : {}) }] }, db);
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

  /** Sayım verisi ve stok: bu tabloların hiçbir baytı yer yazılınca değişmez */
  const sayimVerisi = async () => {
    const out: Record<string, string[]> = {};
    for (const t of ["magaza_stok_belgeleri", "magaza_stok_okutmalari", "magaza_stok_belge_satirlari", "magaza_stok_cihazlari", "magaza_stok_ozetleri", "magaza_stok_bolum_hareketleri", "perakende_urunler"])
      out[t] = ((await db.execute(sql.raw(`select row_to_json(x)::text j from ${t} x order by 1`))) as unknown as { j: string }[]).map((r) => r.j);
    return out;
  };
  /** Yeri yazan iş: sayım verisi önce ve sonra aynı, menü işareti beklenen kadar oynar */
  const yaz = async <T,>(is: () => Promise<T>, isaret = 1): Promise<T> => {
    const [once, n] = [await sayimVerisi(), await sayac()];
    const r = await is();
    assert.deepEqual(await sayimVerisi(), once, "sayım verisi değişti");
    assert.equal((await sayac()) - n, isaret, "menü işareti");
    return r;
  };
  const kayitlar = () => db.select().from(s.magazaStokRafKayitlari).orderBy(s.magazaStokRafKayitlari.id);
  const gecmis = async (action: string) => (await db.select().from(s.activityLog).where(eq(s.activityLog.action, action)).orderBy(s.activityLog.id)).map((x) => x.detail);
  const duzelt = (u: Urun, raflar: string[], depoId: number | null = null, k: Kisi = kisi.personel) => rk.urunYeriYaz(k, SUBE, { urunId: urun[u], depoId, raflar }, db);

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

  test("elle düzeltme: eski sayımı geçer, yeni sayıma yenilir; iki uzun raftan biri değişir; boş liste yeri gizler; aynı liste yazılmaz", async () => {
    // 40 harflik üç raf; üçüncüsü fazladan boşlukla yazılır
    const [a, b1, kc] = ["A", "B", "C"].map((h) => `${h} ${"x".repeat(37)}1`);
    await say([{ u: "bej", raf: a }, { u: "bej", raf: b1 }, { u: "gri", raf: "R7" }]);
    await say([{ u: "bej", raf: "R1" }], { depo: arka });
    const ilk = (await kart("bej")).raflar!;
    assert.deepEqual(await yaz(() => duzelt("bej", [a, ` ${kc.replace(" ", "   ")} `])), { degisti: true });
    assert.deepEqual(await yerler("bej"), [`${a}, ${kc}`, "Back room: R1"], "öbür yer değişmez");
    assert.ok((await kart("bej")).raflar![0].an > ilk[0].an, "son bilgi düzeltmenin günü");
    assert.deepEqual([(await kart("bej")).raflar![1], await yerler("gri")], [ilk[1], ["R7"]]);
    assert.equal((await kalem("bej")).raf, `${a}, ${kc} · Back room: R1`);

    // Aynı liste (sırası başka) yazılmaz; yalnız yazımı değişen raf yazılır; aynı rafın iki yazımı teke iner
    const n = (await kayitlar()).length;
    assert.deepEqual(await yaz(() => duzelt("bej", [kc, a]), 0), { degisti: false });
    assert.equal((await kayitlar()).length, n);
    await yaz(() => duzelt("gri", ["r7", "R 7", "  "]));
    assert.deepEqual(await yerler("gri"), ["r7"]);

    // Boş liste: yer yazılmaz, eski not dönmez; yeniden boş kaydetmek bir şey yazmaz
    await yaz(() => duzelt("gri", []));
    assert.deepEqual([await yerler("gri"), "raflar" in (await kart("gri")), "raf" in (await kalem("gri"))], [[], false, false]);
    assert.deepEqual(await yaz(() => duzelt("gri", ["", "  "]), 0), { degisti: false });
    // Yeri hiç bilinmeyen ürüne yer yazılır, depoda da
    await yaz(() => duzelt("havlu", ["R9"], arka));
    assert.deepEqual([await yerler("havlu"), (await kart("havlu", kisi.personel)).raflar?.[0].raflar], [["Back room: R9"], ["R9"]]);

    // Sonra uygulanan daha yeni not yine geçer; notsuz sayım düzeltmeyi bırakır
    await say([{ u: "gri", raf: "R8" }, { u: "bej" }]);
    assert.deepEqual([await yerler("gri"), await yerler("bej")], [["R8"], [`${a}, ${kc}`, "Back room: R1"]]);

    const g = await gecmis("Ürünün yeri değişti");
    assert.equal(g.length, 4, g.join("\n"));
    assert.deepEqual([g[1], g[2], g[3]], ["Duvet Cover Grey · Mağaza: R7 → r7", "Duvet Cover Grey · Mağaza: r7 → bilinmiyor", "Bath Towel · Back room: bilinmiyor → R9"]);
    const k = (await kayitlar()).at(-1)!;
    assert.deepEqual([k.kaynak, k.belgeId, k.kisiId, k.kisiAdi, k.branchId], ["elle", null, kisi.personel.id, "Otieno", SUBE]);
  });

  test("elle düzeltme süren sayımda: sayıma dokunmaz, okutma beklemez; sayanın sonra uygulanan daha yeni notu geçer, daha eski notu geçmez", async () => {
    await say([{ u: "bej", raf: "R1" }]);
    const suren = await say([{ u: "bej", raf: "R2" }], { asama: "sayiliyor" });
    await yaz(() => duzelt("bej", ["R5"]));
    assert.deepEqual(await yerler("bej"), ["R5"]);
    // Yazan işlem açıkken (bütün kilitleri elinde) gelen okutma
    let birak = () => {};
    let tutuldu = () => {};
    const tutulana = new Promise<void>((r) => (tutuldu = r));
    const tutan = db.transaction(async (tx) => {
      await rk.raflariYaz(tx, kisi.mudur, SUBE, [{ urunId: urun.bej, depoId: null, raflar: ["R6"], an: new Date() }, { urunId: urun.gri, depoId: arka, raflar: ["R6"], an: new Date() }], "elle");
      tutuldu();
      await new Promise<void>((r) => (birak = r));
    });
    await tutulana;
    let saat: ReturnType<typeof setTimeout> | undefined;
    try {
      const sonuc = await Promise.race([okut(suren, [{ u: "gri", raf: "R2" }]).then(() => "yazıldı"), new Promise((r) => (saat = setTimeout(() => r("bekledi"), 5000)))]);
      assert.equal(sonuc, "yazıldı", "okutma yeri yazanı beklemez");
    } finally {
      clearTimeout(saat);
      birak();
      await tutan;
    }
    // Sayım uygulanınca: bej düzeltmeden önce okutulmuştu, gri sonra
    const { surum } = await b.sayimiBitir(kisi.ana, suren, db);
    await b.kasaSonucuYaz(SUBE, { belge: suren, surum, kasa: KASA, egitim: false, satirlar: [[urun.bej, 0, 7, 0], [urun.gri, 0, 7, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    await b.sayimiOnayla(kisi.ana, suren, await bakilmisOnay(b, kisi.ana, suren, "degistirme", db), db);
    await bildir(suren);
    assert.deepEqual([await yerler("bej"), await yerler("gri")], [["R6"], ["R2", "Back room: R6"]]);
  });

  test("iki kişi aynı anda düzeltir: sırayla işler, son yazan kalır, geçmişte ikisi de; aynı istek iki kez tek satır yazar", async () => {
    await say([{ u: "bej", raf: "R1" }]);
    const once = (await gecmis("Ürünün yeri değişti")).length;
    await Promise.all([duzelt("bej", ["R2"], null, kisi.personel), duzelt("bej", ["R3"], null, kisi.mudur)]);
    const g = (await gecmis("Ürünün yeri değişti")).slice(once).map(String);
    const son = (await yerler("bej"))[0];
    assert.deepEqual([g.length, g[0].includes(": R1 → "), g[1].endsWith(` → ${son}`), g[1].includes(`: ${son === "R2" ? "R3" : "R2"} → `)], [2, true, true, true], g.join("\n"));
    const r = await Promise.all([duzelt("gri", ["R4"]), duzelt("gri", ["R4"])]);
    assert.deepEqual(r.map((x) => x.degisti).sort(), [false, true]);
    assert.equal((await kayitlar()).filter((x) => x.urunId === urun.gri).length, 1);
  });

  test("elle düzeltme kapıları: başka mağazanın ürünü ve deposu, arşivdeki depo, kapalı iç depolar ve stok, kafe, şubesiz ve sınırlı hesap; bozuk girdi", async () => {
    await say([{ u: "bej", raf: "R1" }]);
    const gir = (g: unknown, k: Kisi = kisi.personel, sube = SUBE) => rk.urunYeriYaz(k, sube, g, db);
    const g = { urunId: urun.bej, depoId: null, raflar: ["R2"] };
    const red = async (is: Promise<unknown>, m: RegExp, ne: string) => assert.rejects(is, (e: Error) => m.test(e.message) && !/[0-9]{2,} adet/.test(e.message), ne);
    await yaz(async () => {
      await red(gir({ ...g, urunId: komsu.urun }), /Ürün bu şubenin kataloğunda yok/, "başka mağazanın ürünü");
      await red(gir({ ...g, depoId: komsu.depo }), /Depo bulunamadı/, "başka mağazanın deposu");
      await red(gir(g, kisi.komsuMudur), /Bu katalog|hesabınız/, "başka mağazanın müdürü");
      await red(gir({ ...g, urunId: komsu.urun }, kisi.personel, KOMSU), /Bu katalog|hesabınız/, "başka mağaza");
      await red(gir(g, kisi.sinirli), /./, "şubelerle sınırlı yönetici");
      await red(gir(g, kisi.subesiz), /Hesabınızda şube yok/, "şubesiz personel");
      await red(gir(g, kisi.kafe), /./, "kafenin personeli");
      for (const sube of ["tuzla", "marina"]) await red(gir(g, kisi.ana, sube), /perakende/, sube);
      await red(gir(g, kisi.ana, "tumu"), /./, "Tümü");
      await red(gir({ ...g, raflar: Array.from({ length: 11 }, (_, i) => `R${i}`) }), /en çok 10 raf/, "on bir raf");
      await red(gir({ ...g, raflar: ["x".repeat(41)] }), /en çok 40 karakter/, "uzun raf");
      await red(gir({ ...g, raflar: ["R\u00071"] }), /yazdırılamayan/, "denetim karakteri");
      for (const x of [null, {}, { ...g, urunId: 0 }, { ...g, urunId: "1" }, { ...g, raflar: "R1" }, { ...g, raflar: [1] }, { ...g, depoId: "x" }, { ...g, miktar: 3 }, { ...g, depoId: 2 ** 40 }]) await red(gir(x), /./, JSON.stringify(x));
      await db.update(s.magazaDepolari).set({ arsivlendiAt: new Date() }).where(eq(s.magazaDepolari.id, arka));
      await red(gir({ ...g, depoId: arka }), /arşiv/, "arşivdeki depo");
      await db.update(s.magazaDepolari).set({ arsivlendiAt: null }).where(eq(s.magazaDepolari.id, arka));
      await db.update(s.branches).set({ features: STOKLU.filter((x) => x !== "icdepo") }).where(eq(s.branches.id, SUBE));
      await red(gir({ ...g, depoId: arka }), /[Ii]ç depolar/, "iç depolar kapalı");
      await db.update(s.branches).set({ features: ["barkod", "varyant"] }).where(eq(s.branches.id, SUBE));
      await red(gir(g), /stok kapalı/, "stok kapalı");
      await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, SUBE));
    }, 0);
    assert.equal((await kayitlar()).length, 0, "reddedilen istek satır bırakmaz");
    // İç depolar kapalıyken Mağaza'nın yeri yazılır; deponun yeri yanıttan çıkar ama kayıt durur
    await duzelt("bej", ["R4"], arka);
    await db.update(s.branches).set({ features: STOKLU.filter((x) => x !== "icdepo") }).where(eq(s.branches.id, SUBE));
    await yaz(() => gir(g));
    assert.deepEqual(await yerler("bej"), ["R2"]);
    assert.deepEqual(await rk.yerDepolari(SUBE, db), []);
    await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, SUBE));
    assert.deepEqual(await yerler("bej"), ["R2", "Back room: R4"]);
    const secilen = await rk.yerDepolari(SUBE, db);
    assert.ok(secilen.some((x) => x.id === arka && x.ad === "Back room") && !secilen.some((x) => x.id === komsu.depo), JSON.stringify(secilen));
  });

  test("kör sayım: süren sayımda yer düzeltmek ne adedi ne sayımın rafını söyler; düzeltmenin yanıtı yalnız değişip değişmediğidir", async () => {
    await say([{ u: "bej", raf: "Raf 3" }]);
    await ozet([[urun.bej, 41]], [[arka, urun.bej, 12]]);
    await say([{ u: "bej", raf: "GIZLI", adet: 97 }], { asama: "sayiliyor" });
    assert.deepEqual(await yaz(() => duzelt("bej", ["Raf 4"])), { degisti: true });
    const metin = JSON.stringify(await kart("bej", kisi.personel)).replace(/"[^"]*T[0-9:.]+Z"/g, '""');
    assert.doesNotMatch(metin, /"miktar"|"dagilim"|GIZLI|\b(41|12|29|97)\b/);
    assert.match(metin, /"Raf 4"/);
    assert.doesNotMatch((await gecmis("Ürünün yeri değişti")).at(-1)!, /\b(41|12|29|97)\b|GIZLI/);
  });

  test("bölümler arası taşıma son sözdür: ürünün kaldığı adlı bölümler yazılır, işaret bir kez oynar, aynı istek yeniden yazmaz", async () => {
    const tasi = (u: Urun, kaynak: number | null, hedef: number | null, adet: number, islemId = randomUUID(), k: Kisi = kisi.ana) =>
      y.bolumTasi(k, SUBE, { islemId, depoId: arka, kaynakBolumId: kaynak, hedefBolumId: hedef, satirlar: [{ urunId: urun[u], adet }] }, db);
    await say([{ u: "bej", raf: "R7" }, { u: "gri", raf: "R7" }], { depo: arka });
    await say([{ u: "bej", raf: "Raf 3" }]);
    const [a, b2] = [(await y.bolumKaydet(kisi.ana, SUBE, arka, { ad: "Shelf A" }, db)).id, (await y.bolumKaydet(kisi.ana, SUBE, arka, { ad: "Shelf B" }, db)).id];
    await ozet([[urun.bej, 14], [urun.gri, 7]], [[arka, urun.bej, 7], [arka, urun.gri, 7]]);
    await sonra();
    const once = await sayimVerisi();
    const n = await sayac();
    const islemId = randomUUID();
    await tasi("bej", null, a, 3, islemId);
    assert.equal(await sayac(), n + 1);
    assert.equal((await kalem("bej")).raf, "Raf 3 · Back room: Shelf A", "Bölümsüz'de kalanın adı yazılmaz, Mağaza'nın notu değişmez");
    assert.deepEqual(await yerler("gri"), ["Back room: R7"], "taşınmayan ürünün notu durur");
    assert.deepEqual(await yerler("bej"), ["Raf 3"], "kart bölümü stokta zaten söyler");
    // Aynı istek ikinci kez: ne satır ne işaret
    const kayit = (await kayitlar()).length;
    assert.equal((await tasi("bej", null, a, 3, islemId)).tekrar, true);
    assert.deepEqual([(await kayitlar()).length, await sayac()], [kayit, n + 1]);
    await tasi("bej", a, b2, 1);
    assert.equal((await kalem("bej")).raf, "Raf 3 · Back room: Shelf A, Shelf B");
    // Reddedilen taşıma satır bırakmaz
    await assert.rejects(tasi("bej", a, b2, 99));
    assert.equal((await kayitlar()).length, kayit + 1);

    // Ad değişince kasanın metni de; elle yazılmış kayıttaki bölüm adı da değişir, öbür deponun ve Mağaza'nın aynı adlı rafı durur
    await duzelt("gri", ["shelf a", "R7"], arka);
    await duzelt("havlu", ["Shelf A"]);
    await sonra();
    const m = await sayac();
    await y.bolumKaydet(kisi.ana, SUBE, arka, { id: a, ad: "Shelf Z" }, db);
    await sonra();
    assert.equal(await sayac(), m + 1);
    assert.deepEqual([(await kalem("bej")).raf, (await kalem("gri")).raf, (await kalem("havlu")).raf], ["Raf 3 · Back room: Shelf B, Shelf Z", "Back room: R7, Shelf Z", "Shelf A"]);

    // Aynı sayılan iki bölüm varsa hangisi olduğu bilinmeyen yazım değişmez
    const ikiz = (await d.depoKaydet(kisi.ana, SUBE, { ad: "Twin" }, db)).id;
    const n1 = (await y.bolumKaydet(kisi.ana, SUBE, ikiz, { ad: "N1" }, db)).id;
    await y.bolumKaydet(kisi.ana, SUBE, ikiz, { ad: "N 1" }, db);
    await duzelt("havlu", ["n-1"], ikiz);
    await sonra();
    await y.bolumKaydet(kisi.ana, SUBE, ikiz, { id: n1, ad: "N9" }, db);
    assert.equal((await kalem("havlu")).raf, "Shelf A · Twin: n-1");
    await duzelt("havlu", [], ikiz);
    await d.depoArsivle(kisi.ana, SUBE, ikiz, db);

    // Bölümsüz'e dönen ürünün yeri yazılmaz, sayımın eski notu geri gelmez
    await tasi("bej", a, null, 2);
    assert.equal((await kalem("bej")).raf, "Raf 3 · Back room: Shelf B");
    await tasi("bej", b2, null, 1);
    assert.equal((await kalem("bej")).raf, "Raf 3");
    // Bölümden çıkmış ve arşivlenmiş bölümün adı yazılmaz; sayımların notları olduğu gibi durur
    await y.bolumArsivle(kisi.ana, SUBE, arka, a, db);
    assert.equal((await kalem("gri")).raf, "Back room: R7");
    const simdi = await sayimVerisi();
    for (const t of Object.keys(once).filter((x) => x !== "magaza_stok_bolum_hareketleri")) assert.deepEqual(simdi[t], once[t], t);
    const satir = (await kayitlar()).filter((x) => x.kaynak === "bolum");
    assert.deepEqual(satir.map((x) => [x.urunId, x.depoId, x.raflar, x.belgeId]), [
      [urun.bej, arka, ["Shelf Z"], null],
      [urun.bej, arka, ["Shelf B", "Shelf Z"], null],
      [urun.bej, arka, ["Shelf B"], null],
      [urun.bej, arka, [], null],
    ]);
  });

  test("bölümler arası taşıma arşivdeki depodan da olur; on ikiden çok bölümde duran ürünün yazılan yerleri ondur, taşındığı bölüm içinde", async () => {
    const ids: number[] = [];
    for (let i = 1; i <= 12; i++) ids.push((await y.bolumKaydet(kisi.ana, SUBE, arka, { ad: `Shelf ${i}` }, db)).id);
    await ozet([[urun.bej, 40]], [[arka, urun.bej, 40]]);
    const tasi = (kaynak: number | null, hedef: number | null, adet: number) => y.bolumTasi(kisi.ana, SUBE, { islemId: randomUUID(), depoId: arka, kaynakBolumId: kaynak, hedefBolumId: hedef, satirlar: [{ urunId: urun.bej, adet }] }, db);
    for (const id of ids) await tasi(null, id, 2);
    const son = (await kayitlar()).at(-1)!;
    assert.deepEqual([son.raflar.length, son.raflar[0]], [10, "Shelf 12"]);
    await db.update(s.magazaDepolari).set({ arsivlendiAt: new Date() }).where(eq(s.magazaDepolari.id, arka));
    await tasi(ids[0], null, 2);
    assert.equal((await kayitlar()).at(-1)!.raflar.length, 10);
    assert.deepEqual(await yerler("bej"), [], "arşivdeki deponun yeri yazılmaz");
  });

  /** Transferi açar, okutur, tamamlar ve (istenirse) kasada uygular */
  const aktar = async (l: readonly Urun[], o: { kaynak?: number | null; hedef?: number | null; asama?: "taslak" | "onaylandi" | "uygulandi"; egitim?: boolean; uygulanmayan?: [number, "urun_yok"][] } = {}) => {
    const [kaynak, hedef] = [o.kaynak ?? null, o.hedef === undefined ? arka : o.hedef];
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "transfer", depo: kaynak, hedefDepo: hedef }, db);
    await okut(id, l.map((u) => ({ u })));
    if (o.asama === "taslak") return id;
    await b.belgeyiTamamla(kisi.personel, id, db);
    if (o.asama !== "onaylandi") await uygula(id, o);
    return id;
  };
  const uygula = async (id: number, o: { egitim?: boolean; uygulanmayan?: [number, "urun_yok"][] } = {}) => {
    await b.kasaUygulandiYaz(SUBE, { belge: id, surum: await surumu(id), kasa: KASA, egitim: o.egitim ?? false, an: new Date(), uygulanan: [], uygulanmayan: o.uygulanmayan ?? [], depoBakiyeleri: [], anahtar: randomUUID() }, db);
    await sonra();
  };
  const notlar = async (belge: number) => (await rn.tasinacakRafNotlari(kisi.mudur, belge, db)).map((x) => ({ u: (Object.keys(urun) as Urun[]).find((u) => urun[u] === x.urunId)!, raflar: x.raflar, kaynakta: x.kaynaktaStok ?? false }));
  const tasiNotlari = (belge: number, l: readonly Urun[], k: Kisi = kisi.mudur) => rn.rafNotlariniTasi(k, belge, l.map((u) => urun[u]), db);

  test("transferden sonra notları taşıma: not hedefe geçer, kaynakta kalkar; mağaza önce ya da sonra sayılsa sonuç aynı; ikinci kez yazılmaz", async () => {
    for (const once of [false, true]) {
      await db.execute(sql`truncate magaza_stok_belgeleri, magaza_stok_ozetleri cascade`);
      await say([{ u: "bej", raf: "R1" }, { u: "gri", raf: "R1" }, { u: "havlu" }]);
      const t = await aktar(["bej", "gri", "havlu"]);
      const magaza = () => say([{ u: "bej", raf: "Raf 3" }]);
      if (once) await magaza();
      assert.deepEqual(await notlar(t), [{ u: "bej", raflar: ["R1"], kaynakta: false }, { u: "gri", raflar: ["R1"], kaynakta: false }], "notu olmayan ürün listede yok");
      assert.equal(await rn.tasinacakRafNotuSayisi(kisi.mudur, t, db), 2);
      assert.deepEqual(await yaz(() => tasiNotlari(t, ["bej"])), { urun: 1 });
      if (!once) await magaza();
      assert.equal((await kalem("bej")).raf, "Raf 3 · Back room: R1");
      assert.deepEqual(await yerler("gri"), ["R1"], "seçilmeyen ürün olduğu gibi");
      // Yeniden: taşınan ürün listede yok, istek satır ve işaret bırakmaz
      assert.deepEqual([(await notlar(t)).map((x) => x.u), await rn.tasinacakRafNotuSayisi(kisi.mudur, t, db)], [["gri"], 1]);
      const n = (await kayitlar()).length;
      assert.deepEqual(await yaz(() => tasiNotlari(t, ["bej"]), 0), { urun: 0 });
      assert.equal((await kayitlar()).length, n);
      // İki kişi aynı anda: biri taşır
      const iki = await Promise.all([tasiNotlari(t, ["bej", "gri"]), tasiNotlari(t, ["gri", "havlu"], kisi.ana)]);
      assert.deepEqual(iki.map((x) => x.urun).sort(), [0, 1]);
      assert.equal((await kayitlar()).length, n + 2);
      assert.deepEqual(await yerler("gri"), ["Back room: R1"]);
    }
    assert.deepEqual((await gecmis("Raf notları taşındı")).at(-1)!.replace(/#\d+/, "#1"), "Depo transferi #1: Mağaza → Back room, 1 ürün");
    const satir = (await kayitlar()).filter((x) => x.kaynak === "transfer" && x.urunId === urun.bej);
    assert.deepEqual(satir.map((x) => [x.depoId, x.raflar, x.belgeId !== null]), [[arka, ["R1"], true], [null, [], true]]);
    assert.equal(satir[0].an.getTime(), satir[1].an.getTime(), "ikisi de notun tarihiyle");
  });

  test("iki transfer iki raf ekler; ilk transfer uygulanırken süren sayımın notu yerinde kalır, ikinci transferle taşınır", async () => {
    await say([{ u: "bej", raf: "R1" }]);
    const suren = await say([{ u: "bej", raf: "R5" }], { asama: "sayiliyor" });
    const t1 = await aktar(["bej"]);
    const { surum } = await b.sayimiBitir(kisi.ana, suren, db);
    await b.kasaSonucuYaz(SUBE, { belge: suren, surum, kasa: KASA, egitim: false, satirlar: [[urun.bej, 0, 7, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    await b.sayimiOnayla(kisi.ana, suren, await bakilmisOnay(b, kisi.ana, suren, "degistirme", db), db);
    await bildir(suren);
    assert.deepEqual((await notlar(t1)).map((x) => x.raflar), [["R1"]], "o an bilinen not R1'di");
    await yaz(() => tasiNotlari(t1, ["bej"]));
    assert.deepEqual(await yerler("bej"), ["R5", "Back room: R1"]);
    const t2 = await aktar(["bej"]);
    await yaz(() => tasiNotlari(t2, ["bej"]));
    assert.deepEqual([await yerler("bej"), (await kalem("bej")).raf], [["Back room: R1, R5"], "Back room: R1, R5"]);

    // Ters yönde transfer: notlar geri döner, depoda yer kalmaz
    const geri = await aktar(["bej"], { kaynak: arka, hedef: null });
    assert.deepEqual((await notlar(geri)).map((x) => x.raflar), [["R1", "R5"]]);
    await yaz(() => tasiNotlari(geri, ["bej"]));
    assert.deepEqual(await yerler("bej"), ["R1, R5"]);
    for (const t of [t1, t2, geri]) assert.deepEqual(await notlar(t), []);
  });

  test("hedefte transferden sonra söylenen söz kalır, kaynağın notu yine kalkar; transferden önceki notla birleşir", async () => {
    await say([{ u: "gri", raf: "R9" }], { depo: arka });
    await say([{ u: "bej", raf: "R1" }, { u: "gri", raf: "R2" }, { u: "havlu", raf: "R3" }]);
    const t = await aktar(["bej", "gri", "havlu"]);
    await say([{ u: "bej", raf: "R4" }], { depo: arka });
    await duzelt("havlu", [], arka); // yeri bilinmeyen depoda boş liste yazılmaz: söz sayılmaz
    assert.deepEqual((await notlar(t)).map((x) => x.u), ["havlu", "bej", "gri"]);
    await yaz(() => tasiNotlari(t, ["bej", "gri", "havlu"]));
    assert.deepEqual([await yerler("bej"), await yerler("gri"), await yerler("havlu")], [["Back room: R4"], ["Back room: R2, R9"], ["Back room: R3"]]);
    assert.deepEqual((await kayitlar()).filter((x) => x.urunId === urun.bej).map((x) => [x.depoId, x.raflar]), [[null, []]], "hedefe satır yazılmadı");
    assert.deepEqual(await notlar(t), []);

    // Kaynağı elle düzeltilmiş ve hedefi yazılmış ürünün taşınacak bir şeyi yoktur
    await say([{ u: "havlu", raf: "R6" }]);
    const t2 = await aktar(["havlu"]);
    await duzelt("havlu", []);
    await duzelt("havlu", ["R7"], arka);
    assert.deepEqual(await notlar(t2), []);
    assert.deepEqual(await yaz(() => tasiNotlari(t2, ["havlu"]), 0), { urun: 0 });
  });

  test("çıktığı yerde stoğu kalan ürün işaretli gelir: önce gerçek özet, yoksa deneme; dağılım bilinmiyorsa kimse; yanıtta miktar yok", async () => {
    await say([{ u: "bej", raf: "R1" }, { u: "gri", raf: "R1" }]);
    const t = await aktar(["bej", "gri"], { egitim: true });
    const kalan = async () => (await notlar(t)).filter((x) => x.kaynakta).map((x) => x.u);
    assert.deepEqual(await kalan(), []);
    await ozet([[urun.bej, 41], [urun.gri, 43]], [[arka, urun.bej, 41], [arka, urun.gri, 12]], true);
    assert.deepEqual(await kalan(), ["gri"]);
    const metin = JSON.stringify(await rn.tasinacakRafNotlari(kisi.mudur, t, db));
    assert.doesNotMatch(metin, /"(miktar|adet|stok|sayilan)"|\b(41|43|12|31|7)\b/);
    await ozet([[urun.bej, 41], [urun.gri, 43]], [[arka, urun.bej, 40], [arka, urun.gri, 43]]);
    assert.deepEqual(await kalan(), ["bej"], "gerçek özet denemeyi geçer");
    await db.update(s.magazaStokOzetleri).set({ depoBakiyeleri: null });
    assert.deepEqual(await kalan(), []);
  });

  test("devirden önce ve sonra taşınacak notlar aynı; kasanın uygulamadığı satır taşınmaz; on raftan çoğunun en yenileri kalır", async () => {
    await say([{ u: "bej", raf: "R1" }, { u: "gri", raf: "R1" }], { egitim: true });
    const t = await aktar(["bej", "gri"], { egitim: true, uygulanmayan: [[urun.gri, "urun_yok"]] });
    const once = await notlar(t);
    assert.deepEqual(once.map((x) => x.u), ["bej"]);
    await devral([t]);
    await sonra();
    assert.deepEqual(await notlar(t), once);

    await duzelt("bej", Array.from({ length: 10 }, (_, i) => `D${i}`), arka);
    await say([{ u: "bej", raf: "R2" }]);
    const t2 = await aktar(["bej"]);
    assert.equal((await rn.tasinacakRafNotlari(kisi.ana, t2, db))[0].fazla, true);
    await yaz(() => tasiNotlari(t2, ["bej"]));
    assert.deepEqual((await kart("bej")).raflar!.map((x) => x.raflar), [["D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "R2"]]);
  });

  test("not taşıma kapıları: uygulanmamış transfer, başka tür, başka mağaza, personel, kafe, arşivdeki depo, kapalı iç depolar; boş ve bozuk seçim", async () => {
    const sayim = await say([{ u: "bej", raf: "R1" }]);
    const [taslak, bekleyen, t] = [await aktar(["bej"], { asama: "taslak" }), await aktar(["bej"], { asama: "onaylandi" }), await aktar(["bej"])];
    const red = async (k: Kisi, belge: unknown, m: RegExp, ids: unknown = [urun.bej]) => {
      await assert.rejects(rn.rafNotlariniTasi(k, belge, ids, db), m);
      if (ids instanceof Array && ids[0] === urun.bej) await assert.rejects(rn.tasinacakRafNotlari(k, belge, db), m);
    };
    await yaz(async () => {
      for (const id of [taslak, bekleyen]) {
        await red(kisi.mudur, id, /uygulanmış transferden sonra/);
        assert.equal(await rn.tasinacakRafNotuSayisi(kisi.mudur, id, db), 0);
      }
      for (const id of [sayim, 999_999, 0, "1", null]) await red(kisi.mudur, id, /Belge bulunamadı/);
      await red(kisi.personel, t, /yetki|müdür|yönetici/i);
      for (const k of [kisi.komsuMudur, kisi.sinirli]) await red(k, t, /Belge bulunamadı/);
      await red(kisi.kafe, t, /./);
      for (const ids of [[], null, "1", [0], [1.5], ["1"]]) await red(kisi.mudur, t, /En az bir ürün seçin/, ids);
      await db.update(s.magazaDepolari).set({ arsivlendiAt: new Date() }).where(eq(s.magazaDepolari.id, arka));
      await assert.rejects(tasiNotlari(t, ["bej"]), /arşiv/);
      assert.deepEqual([await notlar(t), await rn.tasinacakRafNotuSayisi(kisi.ana, t, db)], [[], 0]);
      await db.update(s.magazaDepolari).set({ arsivlendiAt: null }).where(eq(s.magazaDepolari.id, arka));
      await db.update(s.branches).set({ features: STOKLU.filter((x) => x !== "icdepo") }).where(eq(s.branches.id, SUBE));
      await red(kisi.mudur, t, /[Ii]ç depolar/);
      assert.equal(await rn.tasinacakRafNotuSayisi(kisi.ana, t, db), 0);
      await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, SUBE));
    }, 0);
    assert.equal((await kayitlar()).length, 0);
    // Başka mağazanın ürünü seçime karışırsa yok sayılır
    assert.deepEqual(await rn.rafNotlariniTasi(kisi.mudur, t, [komsu.urun, urun.bej], db), { urun: 1 });
    assert.ok((await kayitlar()).every((x) => x.urunId === urun.bej && x.branchId === SUBE));
  });

  const degistir = (belge: unknown, eski: string, yeni: string, l: readonly Urun[], k: Kisi = kisi.mudur) => rn.sayimRafNotunuDegistir(k, belge, { eski, yeni, urunIds: l.map((u) => urun[u]) }, db);
  const sayimNotlari = async (belge: number) => {
    const r = await rn.sayimRafNotlari(kisi.mudur, belge, db);
    return { raflar: r.raflar, urunler: r.urunler.map((x) => [(Object.keys(urun) as Urun[]).find((u) => urun[u] === x.urunId)!, x.raflar]) };
  };

  test("sayımda yanlış yazılmış raf toplu değişir: yalnız o raf, yalnız bugünkü yeri o sayımdan olan ürünler; sonra söylenen söz yine geçer", async () => {
    const x = await say([{ u: "bej", raf: "R1" }, { u: "bej", raf: "R4" }, { u: "gri", raf: "r 1" }, { u: "havlu", raf: "R1" }]);
    await duzelt("havlu", ["R9"]);
    assert.deepEqual(await sayimNotlari(x), { raflar: ["r 1", "R4"], urunler: [["bej", ["R1", "R4"]], ["gri", ["r 1"]]] }, "elle düzeltilen ürün listede yok, rafın son yazımı");
    assert.equal(await rn.sayimRafNotuVar(kisi.mudur, x, db), true);
    assert.deepEqual(await yaz(() => degistir(x, "R1", " R2 ", ["bej", "gri", "havlu"])), { urun: 2 });
    assert.deepEqual([await yerler("bej"), await yerler("gri"), await yerler("havlu")], [["R2, R4"], ["R2"], ["R9"]]);
    assert.equal((await gecmis("Raf notu değişti")).at(-1)!.replace(/#\d+/, "#1"), "Sayım #1: r 1 → R2, 2 ürün");
    const [{ enSon }] = (await db.execute(sql`select max(zaman) "enSon" from magaza_stok_okutmalari o where belge_id = ${x} and urun_id = ${urun.gri}`)) as unknown as { enSon: string }[];
    const satir = (await kayitlar()).filter((r) => r.urunId === urun.gri);
    assert.deepEqual(satir.map((r) => [r.kaynak, r.belgeId, r.depoId]), [["toplu", x, null]]);
    assert.ok(Math.abs(satir[0].an.getTime() - new Date(enSon).getTime()) <= 1, "notun kendi tarihi");

    // Yeniden: eski raf kalmadı; düzeltilmiş not yine değiştirilebilir; aynı yazımla değişiklik satır bırakmaz
    assert.deepEqual(await yaz(() => degistir(x, "R1", "R2", ["bej", "gri"]), 0), { urun: 0 });
    assert.deepEqual(await yaz(() => degistir(x, "R2", "R2", ["bej", "gri"]), 0), { urun: 0 });
    assert.deepEqual(await yaz(() => degistir(x, "R2", "R4", ["bej"])), { urun: 1 });
    assert.deepEqual([await yerler("bej"), await yerler("gri")], [["R4"], ["R2"]], "iki raf bir oldu, seçilmeyen ürün durdu");
    await say([{ u: "gri", raf: "R7" }]);
    assert.deepEqual(await yerler("gri"), ["R7"]);
    assert.deepEqual((await sayimNotlari(x)).urunler, [["bej", ["R4"]]]);

    // Düzeltilen not transferle taşınır; taşındıktan sonra sayımın değildir
    const t = await aktar(["bej"]);
    assert.deepEqual((await notlar(t)).map((r) => r.raflar), [["R4"]]);
    await yaz(() => tasiNotlari(t, ["bej"]));
    assert.deepEqual([await yerler("bej"), await sayimNotlari(x)], [["Back room: R4"], { raflar: [], urunler: [] }]);
    assert.equal(await rn.sayimRafNotuVar(kisi.mudur, x, db), false);
  });

  test("toplu değiştirme: transfer uygulandıktan sonra düzeltilen not, transferin anında bilinen nottur; deponun bölümü olan ad değiştirilmez", async () => {
    const x = await say([{ u: "bej", raf: "R1" }]);
    const t = await aktar(["bej"]);
    await yaz(() => degistir(x, "R1", "R8", ["bej"]));
    assert.deepEqual((await notlar(t)).map((r) => r.raflar), [["R8"]]);

    const [bolum] = await db.insert(s.magazaDepoBolumleri).values({ branchId: SUBE, depoId: arka, ad: "Raf A" }).returning();
    const d = await say([{ u: "gri", bolum: bolum.id }, { u: "gri", raf: "R3" }], { depo: arka });
    assert.deepEqual(await sayimNotlari(d), { raflar: ["R3"], urunler: [["gri", ["R3", "Raf A"]]] });
    assert.deepEqual(await yaz(() => degistir(d, "Raf A", "R5", ["gri"]), 0), { urun: 0 });
    await yaz(() => degistir(d, "R3", "R5", ["gri"]));
    assert.deepEqual(await yerler("gri"), ["Back room: R5, Raf A"]);
  });

  test("toplu değiştirme kapıları: uygulanmamış sayım, başka tür, başka mağaza, personel, kafe, arşivdeki depo, kapalı iç depolar; bozuk girdi", async () => {
    const x = await say([{ u: "bej", raf: "R1" }], { depo: arka });
    const suren = await say([{ u: "gri", raf: "R1" }], { asama: "sayiliyor" });
    const t = await aktar(["bej"], { kaynak: arka, hedef: null });
    const red = async (k: Kisi, belge: unknown, m: RegExp) => {
      await assert.rejects(degistir(belge, "R1", "R2", ["bej"], k), m);
      await assert.rejects(rn.sayimRafNotlari(k, belge, db), m);
    };
    await yaz(async () => {
      await red(kisi.mudur, suren, /uygulanmış sayımda/);
      assert.equal(await rn.sayimRafNotuVar(kisi.mudur, suren, db), false);
      for (const id of [t, 999_999, 0, null]) await red(kisi.mudur, id, /Belge bulunamadı/);
      await red(kisi.personel, x, /yetki|müdür|yönetici/i);
      for (const k of [kisi.komsuMudur, kisi.sinirli]) await red(k, x, /Belge bulunamadı/);
      await red(kisi.kafe, x, /./);
      for (const yeni of ["", "  "]) await assert.rejects(degistir(x, "R1", yeni, ["bej"]), /Doğru rafı yazın/);
      await assert.rejects(degistir(x, "", "R2", ["bej"]), /Doğru rafı yazın/);
      await assert.rejects(degistir(x, "R1", "R".repeat(41), ["bej"]), /40/);
      await assert.rejects(degistir(x, "R1", "R\u0007", ["bej"]));
      await assert.rejects(degistir(x, "R1", "R2", []), /En az bir ürün seçin/);
      for (const g of [null, {}, { eski: 1, yeni: "R2", urunIds: [urun.bej] }, { eski: "R1", yeni: "R2", urunIds: [urun.bej], an: 1 }]) await assert.rejects(rn.sayimRafNotunuDegistir(kisi.mudur, x, g, db), /Belge bilgisi geçersiz/);
      await db.update(s.magazaDepolari).set({ arsivlendiAt: new Date() }).where(eq(s.magazaDepolari.id, arka));
      await assert.rejects(degistir(x, "R1", "R2", ["bej"]), /arşiv/);
      assert.deepEqual([await sayimNotlari(x), await rn.sayimRafNotuVar(kisi.ana, x, db)], [{ raflar: [], urunler: [] }, false]);
      await db.update(s.magazaDepolari).set({ arsivlendiAt: null }).where(eq(s.magazaDepolari.id, arka));
      await db.update(s.branches).set({ features: STOKLU.filter((f) => f !== "icdepo") }).where(eq(s.branches.id, SUBE));
      await red(kisi.mudur, x, /[Ii]ç depolar/);
      await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, SUBE));
    }, 0);
    assert.equal((await kayitlar()).length, 0);
    const metin = JSON.stringify(await rn.sayimRafNotlari(kisi.mudur, x, db));
    assert.doesNotMatch(metin, /"(miktar|adet|stok|sayilan)"/);
  });

  test("sayımın raf düğmeleri: önce bu sayımın notları, sonra aynı yerde uygulanmış son üç sayım; yalnız ad, geri alınan ve bölüm yok", async () => {
    for (const raf of ["Eski", "R1", "R2", "R3"]) await say([{ u: "bej", raf }]);
    await say([{ u: "gri", raf: "Depo rafı" }], { depo: arka });
    const suren = await say([{ u: "bej", raf: "R3" }, { u: "gri" }], { asama: "sayiliyor" });
    const oner = (k: Kisi = kisi.personel, id: unknown = suren) => rn.rafNotuOnerileri(k, id, db);
    assert.deepEqual(await yaz(() => oner(), 0), ["R3", "R2", "R1"]);
    const [, yanlis] = await okut(suren, [{ u: "bej", raf: "r 9" }, { u: "bej", raf: "Yanlış" }]);
    await okut(suren, [{ u: "bej", raf: "Yanlış", adet: -7 }], yanlis);
    assert.deepEqual(await oner(), ["r 9", "R3", "R2", "R1"]);
    for (const k of [kisi.komsuMudur, kisi.sinirli]) await assert.rejects(oner(k), /Belge bulunamadı/);
    await assert.rejects(oner(kisi.kafe));
    await assert.rejects(oner(kisi.mudur, await aktar(["bej"], { asama: "taslak" })), /Belge bulunamadı/);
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
    await duzelt("bej", ["Raf 4"]);
    const simdi = [await oku("tuzla"), await oku("marina")];
    assert.deepEqual(simdi, once);
    assert.equal(once[0].status, 200);
    assert.deepEqual(once.flatMap((x) => x.sorgular).filter((q) => /magaza_|perakende_/.test(q)), []);
  });
});
