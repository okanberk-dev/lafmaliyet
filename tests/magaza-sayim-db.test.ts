// Telefonun mağaza sayımı (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu), gerçek Postgres'te, uçların kendisiyle
// (src/app/api/magaza/sayim/*, oturum çerezi ve köken başlığıyla):
// - kapı: oturumsuz ve kaldırılmış rol (muhasebeci) 401, başka siteden POST 403, "Tümü" 400, stoğu kapalı mağaza 409, kafe
//   şubesi 409 `perakende_degil` (sorgu günlüğünde mağaza tabloları ve perakende kataloğu yok), başka şubenin belgesi 404
//   (kimliğiyle de), başka hesabın kuyruğu 409 `baska_kullanici`;
// - okutma: yazıldı, bilinmeyen barkod, metre ürünü reddedildi (gönderimin kalanı yazılır), kesirli adet kendi koduyla, aynı
//   kimlik ikinci kez (aynı gönderimde de, yeniden gönderimde de) "yinelenen"; iki telefon aynı ürünü sayar, toplam ikisinin;
// - elle adet: geri alma ve yeni olay tek gönderimde; aynı düzeltme yeniden gelirse ikinci kez yazılmaz;
// - kapalı sayım: okutmalar 200 ile "belge_kapali" reddedilir (telefon gönderilemeyenlere taşır, bir daha denemez);
// - açılış sayımı: personel açamaz, müdür açar; açık sayım varken ikinci sayım açık olanın kimliğini verir; uygulanmış sayım
//   varken açılış sayımı seçilmez;
// - kör sayım: okutma yanıtı, ekranın verisi ve sözlük beklenen, fark, stok, fiyat taşımaz; yetkili (müdür) için de;
//   değerle de: kasanın stok özeti ve sayımın kasa sonucu (beklenen, fark) veritabanındayken o ayırt edici sayılar personel,
//   müdür ve yöneticinin hiçbir yanıtında yok (sayılırken ve kasanın sonucundan sonra geç gelen okutmada);
// - sözlük: ETag ile 304; arşivdeki ürün de var; başka mağazanın ürünü yok;
// - sayılan yer (İç depolar): Sayım aç eylemi depoyu geçirir; açılış sayımında depo, başka şubenin deposu ve eski kasa depo
//   koduyla reddedilir; tek açık sayım kuralı depoyla da geçerli; sayımın ekranı yerini adıyla okur (Mağaza'da boş).
// Kafenin çıktısının (Tuzla, Marina, Tümü) aynı kaldığı tests/stok-belgesi-sabit-db.test.ts'te.
//
// MAGAZA_SAYIM_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-sayim-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { KOR_SAYIM_YASAK_ANAHTARLAR, type SayimOlayYaniti } from "../src/lib/perakende/sayim-ucu";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MAGAZA_SAYIM_TEST_DATABASE_URL;
const DB_NAME = `lm_magaza_sayim_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const BASE = `https://${HOST}`;

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
  delete(name: string) {
    this.values.delete(name);
  }
}

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff" | "accountant";
type Yol = { GET?: (r: Request) => Promise<Response>; POST?: (r: Request) => Promise<Response> };
interface Yanit {
  durum: number;
  govde: Record<string, unknown> | null;
  basliklar: Headers;
}

/** JSON'un bütün anahtarları (iç içe) */
function anahtarlar(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) anahtarlar(x, out);
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      anahtarlar(x, out);
    }
  return out;
}

describe("telefonun mağaza sayımı, veritabanında", { skip: !SERVER_URL && "MAGAZA_SAYIM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let olaylarRoute: Yol;
  let belgeRoute: Yol;
  let sozlukRoute: Yol;
  let durumRoute: Yol;
  let eylem: typeof import("../src/server/actions/magaza-sayim");
  const jar = new Jar();
  const kisi = {} as Record<"ana" | "muhasebeci" | "nairobiMuduru" | "nairobiPersoneli" | "mombasaMuduru" | "tuzlaMuduru", { id: number; name: string; role: Rol; branchId: string | null }>;
  const urun = { bej: 0, gri: 0, kumas: 0, arsiv: 0, mombasa: 0 };
  let sayim = 0;
  let mombasaSayimi = 0;
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  const globalDb = globalThis as unknown as { __lafDb?: DB };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "magaza-sayim-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test", host: HOST, origin: BASE }) });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA, features: ["barkod", "varyant"] },
      { id: "nakuru", name: "Nakuru", sortOrder: 7, ...MAGAZA, active: false },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null) => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", ASIL, "admin", null);
    kisi.muhasebeci = await u("Muhasebe", "muhasebe@ornek.com", "accountant", null);
    kisi.nairobiMuduru = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.nairobiPersoneli = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    kisi.tuzlaMuduru = await u("Tuzla Müdür", "tzmudur@ornek.com", "manager", "tuzla");
    session = await import("../src/server/auth/session");
    const k = await import("../src/server/perakende/katalog");
    const yeni = async (sube: string, girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(kisi.ana, sube, girdi)).urun.id;
    urun.bej = await yeni("nairobi", { ad: "Duvet Cover Beige", barkod: "8680000000013", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.gri = await yeni("nairobi", { ad: "Duvet Cover Grey", barkod: "8680000000020", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.kumas = await yeni("nairobi", { ad: "Curtain Fabric", barkod: "8680000000037", kategoriYolu: "Living > Fabric", satisBirimi: "metre", fiyat: 450_00 });
    urun.arsiv = await yeni("nairobi", { ad: "Old Cushion", barkod: "8680000000044", kategoriYolu: "Living > Cushions", fiyat: 300_00 });
    await k.urunArsivle(kisi.ana, "nairobi", urun.arsiv, true);
    urun.mombasa = await yeni("mombasa", { ad: "Mombasa Only", barkod: "8680000000099", fiyat: 100_00 });
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
    olaylarRoute = await import("../src/app/api/magaza/sayim/olaylar/route");
    belgeRoute = await import("../src/app/api/magaza/sayim/belge/route");
    sozlukRoute = await import("../src/app/api/magaza/sayim/sozluk/route");
    durumRoute = await import("../src/app/api/magaza/sayim/durum/route");
    eylem = await import("../src/server/actions/magaza-sayim");
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Kişinin oturumu çerezde (yoksa çerez silinir) */
  const oturum = async (k: (typeof kisi)[keyof typeof kisi] | null) => {
    jar.values.clear();
    if (!k) return;
    const sv = (await db.select().from(s.users).where(eq(s.users.id, k.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv }));
  };

  const cagir = async (route: Yol, yontem: "GET" | "POST", yol: string, o: { sorgu?: Record<string, string>; govde?: unknown; ham?: string; basliklar?: Record<string, string> } = {}): Promise<Yanit> => {
    const u = new URL(`${BASE}${yol}`);
    for (const [k, v] of Object.entries(o.sorgu ?? {})) u.searchParams.set(k, v);
    const basliklar: Record<string, string> = { host: HOST, ...(yontem === "POST" ? { origin: BASE, "content-type": "application/json" } : {}), ...o.basliklar };
    const govde = o.ham ?? (o.govde === undefined ? undefined : JSON.stringify(o.govde));
    const sakli = console.error;
    console.error = () => {};
    let r: Response;
    try {
      r = await route[yontem]!(new Request(u.href, { method: yontem, headers: basliklar, ...(govde !== undefined ? { body: govde } : {}) }));
    } finally {
      console.error = sakli;
    }
    const metin = await r.text();
    return { durum: r.status, govde: metin ? (JSON.parse(metin) as Record<string, unknown>) : null, basliklar: r.headers };
  };

  const simdi = () => new Date().toISOString();
  const olay = (barkod: string, adet = 1, ek: Record<string, unknown> = {}) => ({ id: randomUUID(), barkod, adet, geriAlinan: null, bolum: null, zaman: simdi(), ...ek });
  const zarf = (k: { id: number }, belge: number, olaylar: unknown[] | undefined, ek: Record<string, unknown> = {}) => ({
    v: 1,
    sube: "nairobi",
    belge,
    kisi: k.id,
    cihaz: "tel-0123456789abcdef0001",
    cihazAdi: null,
    gonderim: simdi(),
    ...(olaylar ? { olaylar } : {}),
    ...ek,
  });
  const gonder = (govde: unknown, basliklar?: Record<string, string>) => cagir(olaylarRoute, "POST", "/api/magaza/sayim/olaylar", { govde, basliklar });
  const belgeAl = (sube: string, belge: number, cihaz = "tel-0123456789abcdef0001") => cagir(belgeRoute, "GET", "/api/magaza/sayim/belge", { sorgu: { sube, belge: String(belge), cihaz } });
  const sozlukAl = (sube: string, basliklar?: Record<string, string>) => cagir(sozlukRoute, "GET", "/api/magaza/sayim/sozluk", { sorgu: { sube }, basliklar });
  const durumAl = (sube: string, belge: number, cihaz?: string) => cagir(durumRoute, "GET", "/api/magaza/sayim/durum", { sorgu: { sube, belge: String(belge), ...(cihaz ? { cihaz } : {}) } });
  const sonucOf = (y: Yanit) => Object.fromEntries((y.govde as unknown as SayimOlayYaniti).sonuclar.map((x) => [x.id, [x.durum, x.kod ?? null]]));
  const korMu = (y: Yanit, ad: string) => {
    const k = anahtarlar(y.govde);
    for (const yasak of KOR_SAYIM_YASAK_ANAHTARLAR) assert.equal(k.has(yasak), false, `${ad}: ${yasak}`);
  };

  test("sayım aç: personel açılış sayımı açamaz, müdür açar; açık sayım varken ikincisi açık olanı gösterir", async () => {
    await oturum(kisi.nairobiPersoneli);
    const r1 = await eylem.magazaSayimiAc("nairobi", { kapsam: "tam", acilis: true });
    assert.deepEqual([r1.ok, !r1.ok && r1.kod], [false, "acilis_yetki"]);
    assert.equal((await db.select().from(s.magazaStokBelgeleri)).length, 0, "red belge yazmadı");
    await oturum(kisi.nairobiMuduru);
    const r2 = await eylem.magazaSayimiAc("nairobi", { kapsam: "tam", acilis: true });
    assert.ok(r2.ok);
    sayim = r2.id;
    await oturum(kisi.nairobiPersoneli);
    const r3 = await eylem.magazaSayimiAc("nairobi", { kapsam: "bolum", kategoriler: ["Bedroom"] });
    assert.deepEqual(r3, { ok: false, kod: "acik_sayim_var", metin: (r3 as { metin: string }).metin, acikId: sayim });
    // Yeni bölümüyle açılan sayımın yanıtı kaybolup yeniden denendi: bölüm zaten açılmış, süren sayıma gidilir
    const b = s.magazaDepoBolumleri;
    const [bolum] = await db.insert(b).values({ branchId: "nairobi", ad: "Section 1" }).returning({ id: b.id });
    assert.deepEqual(await eylem.magazaSayimiAc("nairobi", { kapsam: "bolum", yeni: [1] }), r3);
    await db.delete(b).where(eq(b.id, bolum.id));
    // Personel başka şubede açamaz; tanınmayan alan reddedilir
    assert.equal((await eylem.magazaSayimiAc("mombasa", { kapsam: "tam" })).ok, false);
    assert.equal((await eylem.magazaSayimiAc("nairobi", { kapsam: "tam", beklenen: 3 })).ok, false);
    await oturum(kisi.mombasaMuduru);
    const m = await eylem.magazaSayimiAc("mombasa", { kapsam: "tam" });
    assert.ok(m.ok);
    mombasaSayimi = m.id;
  });

  test("kapı: oturumsuz ve kaldırılmış rol 401, başka siteden 403, Tümü 400, stok kapalı 409, kapalı şube 409", async () => {
    await oturum(null);
    for (const r of [await gonder(zarf({ id: 1 }, sayim, [olay("8680000000013")])), await belgeAl("nairobi", sayim), await sozlukAl("nairobi"), await durumAl("nairobi", sayim)]) assert.deepEqual([r.durum, r.govde?.hata], [401, "oturum_yok"]);
    // Muhasebeci rolü kaldırıldı (oturumu açılmaz): sayım yetkisi olmayan hiçbir oturum uca giremez
    await oturum(kisi.muhasebeci);
    assert.deepEqual([(await belgeAl("nairobi", sayim)).durum, (await sozlukAl("nairobi")).govde?.hata], [401, "oturum_yok"]);
    assert.equal((await gonder(zarf(kisi.muhasebeci, sayim, [olay("8680000000013")]))).durum, 401);
    await oturum(kisi.nairobiPersoneli);
    const yabanci = await gonder(zarf(kisi.nairobiPersoneli, sayim, [olay("8680000000013")]), { origin: "https://baska.ornek" });
    assert.deepEqual([yabanci.durum, yabanci.govde?.hata], [403, "yetki_yok"]);
    await oturum(kisi.ana);
    assert.deepEqual([(await sozlukAl(ALL_BRANCHES)).durum, (await sozlukAl(ALL_BRANCHES)).govde?.hata], [400, "sube_yok"]);
    assert.deepEqual([(await sozlukAl("kisumu")).durum, (await sozlukAl("kisumu")).govde?.hata], [409, "stok_kapali"]);
    const kapali = await gonder({ ...zarf(kisi.ana, sayim, [olay("8680000000013")]), sube: "nakuru" });
    assert.deepEqual([kapali.durum, kapali.govde?.hata], [409, "sube_kapali"]);
    // Okutmalar yazılmadı
    assert.equal((await db.select().from(s.magazaStokOkutmalari)).length, 0);
  });

  test("kapı: kafe şubesi 409 perakende_degil ve mağaza tablolarına, kataloğa hiç sorgu gitmez", async () => {
    const asil = globalDb.__lafDb;
    globalDb.__lafDb = gunlukluDb;
    gunluk.length = 0;
    try {
      for (const [k, sube] of [
        [kisi.ana, "tuzla"],
        [kisi.ana, "marina"],
        [kisi.tuzlaMuduru, "tuzla"],
      ] as const) {
        await oturum(k);
        for (const r of [await gonder({ ...zarf(k, sayim, [olay("8680000000013")]), sube }), await belgeAl(sube, sayim), await sozlukAl(sube), await durumAl(sube, sayim, "tel-0123456789abcdef0001")]) assert.deepEqual([r.durum, r.govde?.hata], [409, "perakende_degil"], `${k.name} ${sube}`);
      }
    } finally {
      globalDb.__lafDb = asil;
    }
    assert.ok(gunluk.some((q) => /"branches"/.test(q)), "günlükte şube sorgusu yok: günlüklü bağlantı kullanılmadı");
    assert.deepEqual(gunluk.filter((q) => /magaza_stok_|perakende_/.test(q)), []);
  });

  test("kapı: başka şubenin belgesi 404 (kimliğiyle de), başka şube 404; başka hesabın kuyruğu 409", async () => {
    await oturum(kisi.nairobiPersoneli);
    // Mombasa'nın sayımı Nairobi'den istenirse
    const r1 = await belgeAl("nairobi", mombasaSayimi);
    assert.deepEqual([r1.durum, r1.govde?.hata], [404, "belge_yok"]);
    const d1 = await durumAl("nairobi", mombasaSayimi);
    assert.deepEqual([d1.durum, d1.govde?.hata], [404, "belge_yok"]);
    const r2 = await gonder(zarf(kisi.nairobiPersoneli, mombasaSayimi, [olay("8680000000099")]));
    assert.deepEqual([r2.durum, r2.govde?.hata], [404, "belge_yok"]);
    // Personel başka şubeyi isteyemez
    const r3 = await belgeAl("mombasa", mombasaSayimi);
    assert.deepEqual([r3.durum, r3.govde?.hata], [404, "belge_yok"]);
    // Kuyruk başka hesabın: aynı telefonda başka kişi girdi
    const r4 = await gonder(zarf(kisi.nairobiMuduru, sayim, [olay("8680000000013")]));
    assert.deepEqual([r4.durum, r4.govde?.hata], [409, "baska_kullanici"]);
    // Bozuk istek
    assert.equal((await cagir(olaylarRoute, "POST", "/api/magaza/sayim/olaylar", { ham: "{bozuk" })).durum, 400);
    assert.equal((await gonder({ ...zarf(kisi.nairobiPersoneli, sayim, undefined) })).durum, 400, "ne olay ne düzeltme");
    assert.equal((await gonder(zarf(kisi.nairobiPersoneli, sayim, Array.from({ length: 201 }, () => olay("8680000000013"))))).durum, 413);
    assert.equal((await db.select().from(s.magazaStokOkutmalari)).length, 0);
  });

  let bejOkutma = "";

  test("okutma: yazıldı, bilinmeyen, metre ürünü ve kesirli adet reddedildi, kalanı yazılır; aynı kimlik yinelenen; kör", async () => {
    await oturum(kisi.nairobiPersoneli);
    const bej = olay("8680000000013");
    const bej2 = olay(" 8680000000013 ");
    const bilinmez = olay("123456789");
    const kumas = olay("8680000000037");
    const kesirli = olay("8680000000020", 1.5);
    const arsiv = olay("8680000000044", 2);
    bejOkutma = bej.id;
    const r = await gonder(zarf(kisi.nairobiPersoneli, sayim, [bej, bej2, bilinmez, kumas, kesirli, arsiv, { ...bej }], { yeniAlan: "ileri uyum" }));
    assert.equal(r.durum, 200);
    assert.equal(r.basliklar.get("cache-control"), "no-store");
    assert.deepEqual(sonucOf(r), {
      [bej.id]: ["yazildi", null],
      [bej2.id]: ["yazildi", null],
      [bilinmez.id]: ["bilinmeyen", null],
      [kumas.id]: ["reddedildi", "adetle_sayilmiyor"],
      [kesirli.id]: ["reddedildi", "adet_gecersiz"],
      [arsiv.id]: ["yazildi", null],
    });
    // Aynı gönderimde iki kez gelen kimlik: biri yazıldı, öbürü yinelenen
    const y = r.govde as unknown as SayimOlayYaniti;
    assert.deepEqual(y.sonuclar.filter((x) => x.id === bej.id).map((x) => x.durum).sort(), ["yazildi", "yinelenen"]);
    assert.deepEqual(y.ozet, { urun: 2, adet: 5, okutma: 4, bilinmeyen: 1 });
    assert.deepEqual(new Map(y.urunler.map((x) => [x.urunId, x.sayilan])), new Map([[urun.bej, 2], [urun.arsiv, 2]]));
    assert.deepEqual(y.bilinmeyenler, [{ barkod: "123456789", sayilan: 1 }]);
    assert.deepEqual(y.belge, { id: sayim, durum: "sayiliyor", okutmayaAcik: true });
    korMu(r, "okutma yanıtı");
    // Yeniden gönderim (bağlantı yanıttan önce koptu): hiçbiri ikinci kez yazılmaz
    const t = await gonder(zarf(kisi.nairobiPersoneli, sayim, [bej, bej2, bilinmez, arsiv]));
    assert.deepEqual(Object.values(sonucOf(t)), Array(4).fill(["yinelenen", null]));
    const ty = t.govde as unknown as SayimOlayYaniti;
    assert.deepEqual(ty.ozet, y.ozet);
    // Yinelenen olayın ürünü ve barkodu da yanıtın toplamlarında: telefon ekrandaki toplamı ve ilerlemeyi yeniden kurar
    // (yoksa yanıtı kaybolan gönderimden sonra sayfa yenilenene kadar eksik kalırdı)
    assert.deepEqual(new Map(ty.urunler.map((x) => [x.urunId, x.sayilan])), new Map([[urun.bej, 2], [urun.arsiv, 2]]));
    assert.deepEqual(ty.bilinmeyenler, [{ barkod: "123456789", sayilan: 1 }]);
    assert.deepEqual(
      Object.fromEntries(ty.sonuclar.map((x) => [x.id, x.urunId])),
      { [bej.id]: urun.bej, [bej2.id]: urun.bej, [bilinmez.id]: null, [arsiv.id]: urun.arsiv },
      "yinelenen olay eşlendiği ürünü söyler",
    );
    assert.deepEqual(
      Object.fromEntries(y.sonuclar.filter((x) => x.durum !== "reddedildi" && x.durum !== "yinelenen").map((x) => [x.id, x.urunId])),
      { [bej.id]: urun.bej, [bej2.id]: urun.bej, [bilinmez.id]: null, [arsiv.id]: urun.arsiv },
      "yazılan olay eşlendiği ürünü söyler",
    );
    assert.equal((await db.select().from(s.magazaStokOkutmalari)).length, 4);
  });

  test("iki telefon aynı ürünü sayar: toplam ikisinin; ekranın verisi kişinin ve cihazın son okutmaları", async () => {
    await oturum(kisi.nairobiMuduru);
    const a = olay("8680000000020", 3);
    const r = await gonder({ ...zarf(kisi.nairobiMuduru, sayim, [a]), cihaz: "tel-mudur-telefonu-0002" });
    assert.deepEqual(sonucOf(r), { [a.id]: ["yazildi", null] });
    await oturum(kisi.nairobiPersoneli);
    const b = olay("8680000000020", 2);
    const r2 = await gonder(zarf(kisi.nairobiPersoneli, sayim, [b]));
    const y = r2.govde as unknown as SayimOlayYaniti;
    assert.deepEqual(y.urunler, [{ urunId: urun.gri, sayilan: 5 }], "gönderimin ürünleri: iki telefonun toplamı");
    const d = await belgeAl("nairobi", sayim);
    assert.equal(d.durum, 200);
    const g = d.govde as { belge: { id: number; acilis: boolean; acan: string }; urunler: { urunId: number; sayilan: number }[]; son: { id: string; barkod: string }[]; ozet: unknown; kapsamUrun: number | null };
    assert.deepEqual([g.belge.id, g.belge.acilis, g.belge.acan, g.kapsamUrun], [sayim, true, "Wanjiru", null]);
    assert.deepEqual(new Map(g.urunler.map((x) => [x.urunId, x.sayilan])), new Map([[urun.bej, 2], [urun.arsiv, 2], [urun.gri, 5]]));
    assert.ok(g.son.some((x) => x.id === b.id), "personelin son okutması");
    assert.ok(!g.son.some((x) => x.id === a.id), "müdürün okutması personelin listesinde yok");
    korMu(d, "ekranın verisi (personel)");
    // Yetkili (stok.onay) için de kör: ekranın verisinde beklenen ve fark yok
    await oturum(kisi.nairobiMuduru);
    const dm = await belgeAl("nairobi", sayim, "tel-mudur-telefonu-0002");
    assert.ok((dm.govde as typeof g).son.some((x) => x.id === a.id));
    korMu(dm, "ekranın verisi (müdür)");
  });

  test("elle adet: geri alma ve yeni olay tek gönderimde; aynı düzeltme ikinci kez yazılmaz", async () => {
    await oturum(kisi.nairobiPersoneli);
    const duzeltme = { olayId: bejOkutma, yeniAdet: 4, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), zaman: simdi() };
    const r = await gonder(zarf(kisi.nairobiPersoneli, sayim, undefined, { duzeltme }));
    assert.equal(r.durum, 200);
    assert.deepEqual(sonucOf(r), { [duzeltme.geriAlmaId]: ["yazildi", null], [duzeltme.yeniOlayId]: ["yazildi", null] });
    const y = r.govde as unknown as SayimOlayYaniti;
    // Bej: iki okutma (1 + 1); düzeltilen okutma 1'den 4'e: 1 + 4
    assert.deepEqual(y.urunler, [{ urunId: urun.bej, sayilan: 5 }]);
    korMu(r, "düzeltme yanıtı");
    const once = (await db.select().from(s.magazaStokOkutmalari)).length;
    const t = await gonder(zarf(kisi.nairobiPersoneli, sayim, undefined, { duzeltme }));
    assert.equal(t.durum, 200);
    // Yanıtı kaybolan düzeltme yeniden gelir: reddedilmez (telefon gönderilemeyenlere taşımaz), yinelenen
    assert.deepEqual(sonucOf(t), { [duzeltme.geriAlmaId]: ["yinelenen", null], [duzeltme.yeniOlayId]: ["yinelenen", null] });
    assert.equal((await db.select().from(s.magazaStokOkutmalari)).length, once, "ikinci kez yazılmadı");
    const g = (await belgeAl("nairobi", sayim)).govde as { urunler: { urunId: number; sayilan: number }[] };
    assert.equal(g.urunler.find((x) => x.urunId === urun.bej)?.sayilan, 5, "yeniden gelen düzeltme toplamı değiştirmedi");
  });

  test("sözlük: barkod, ad, birim; arşivdeki ürün var, başka mağazanınki yok; ETag ile 304; fiyat ve stok yok", async () => {
    await oturum(kisi.nairobiPersoneli);
    const r = await sozlukAl("nairobi");
    assert.equal(r.durum, 200);
    assert.equal(r.basliklar.get("cache-control"), "private, no-cache");
    const urunler = (r.govde as { urunler: [number, string, string, string, string, 0 | 1][] }).urunler;
    assert.deepEqual(new Map(urunler.map((x) => [x[0], [x[1], x[3], x[5]]])), new Map([
      [urun.bej, ["8680000000013", "adet", 0]],
      [urun.gri, ["8680000000020", "adet", 0]],
      [urun.kumas, ["8680000000037", "metre", 0]],
      [urun.arsiv, ["8680000000044", "adet", 1]],
    ]));
    assert.ok(urunler.every((x) => x.length === 6), "satırda yalnız altı alan (fiyat yok)");
    assert.ok(!JSON.stringify(r.govde).includes("199000"), "fiyat yok");
    korMu(r, "sözlük");
    const etag = r.basliklar.get("etag");
    assert.ok(etag);
    const r2 = await sozlukAl("nairobi", { "if-none-match": etag });
    assert.deepEqual([r2.durum, r2.govde], [304, null]);
    await oturum(kisi.mombasaMuduru);
    const m = await sozlukAl("mombasa");
    assert.deepEqual((m.govde as { urunler: unknown[][] }).urunler.map((x) => x[0]), [urun.mombasa]);
    assert.notEqual(m.basliklar.get("etag"), etag);
  });

  test("kör sayım, değerle: kasanın stok özeti ve sayımın beklenen ve farkı veritabanındayken hiçbir yanıt o sayıları taşımaz", async () => {
    const b = await import("../src/server/perakende/stok-belgesi");
    // Ayırt edici sayılar: yanıtta görünürlerse kör sayım bozulmuştur (anahtar adı değişse de değer yakalanır)
    const ozet = { bej: 987_101, gri: 987_102, arsiv: 987_103, kumas: 987_104 };
    const beklenen = { bej: 987_201, gri: 987_202, arsiv: 987_203, kumas: 987_204 };
    await db.insert(s.magazaStokOzetleri).values({
      branchId: "nairobi",
      egitim: false,
      an: new Date(),
      neden: "gun_sonu",
      gun: "2026-12-11",
      bakiyeler: [[urun.bej, ozet.bej], [urun.gri, ozet.gri], [urun.arsiv, ozet.arsiv], [urun.kumas, ozet.kumas]],
      disarida: 0,
      kasaKimligi: "KASA-kor-nairobi",
      anahtar: "kor-ozet-1",
    });
    const yasakSayilar = (): number[] => [...Object.values(ozet), ...Object.values(beklenen)];
    const sayilar = new Set<number>();
    const degerlerKor = (y: Yanit, ad: string) => {
      korMu(y, ad);
      const metin = JSON.stringify(y.govde);
      for (const n of [...yasakSayilar(), ...sayilar]) assert.doesNotMatch(metin, new RegExp(`(?<![0-9])-?${n}(?![0-9])`), `${ad}: ${n}`);
    };
    const hepsi = async (ad: string) => {
      for (const k of [kisi.nairobiPersoneli, kisi.nairobiMuduru, kisi.ana]) {
        await oturum(k);
        const g = await gonder(zarf(k, sayim, [olay("8680000000013")]));
        assert.equal(g.durum, 200, `${ad} ${k.name}: okutma`);
        degerlerKor(g, `${ad} · okutma (${k.name})`);
        const d = await belgeAl("nairobi", sayim);
        assert.equal(d.durum, 200, `${ad} ${k.name}: ekranın verisi`);
        degerlerKor(d, `${ad} · ekranın verisi (${k.name})`);
        const sz = await sozlukAl("nairobi");
        assert.equal(sz.durum, 200, `${ad} ${k.name}: sözlük`);
        degerlerKor(sz, `${ad} · sözlük (${k.name})`);
      }
    };
    // 1. Sayım sürerken (kasanın gün sonu özeti panelde)
    await hepsi("sayılırken");
    // 2. Sayım bitti, kasa beklenen ve farkı yazdı (incelemede); geç gelen okutma yine yazılır, yanıtlar yine kör
    const bit = await b.sayimiBitir(kisi.nairobiMuduru, sayim, db);
    const sayilan = new Map((await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, sayim))).map((x) => [x.urunId, x.sayilan]));
    const satir = (id: number, bek: number): [number, number, number, 0 | 1] => {
      const fark = (sayilan.get(id) ?? 0) - bek;
      sayilar.add(Math.abs(fark));
      return [id, bek, fark, 0];
    };
    await b.kasaSonucuYaz(
      "nairobi",
      { belge: sayim, surum: bit.surum, kasa: "KASA-kor-nairobi", egitim: false, satirlar: [satir(urun.bej, beklenen.bej), satir(urun.gri, beklenen.gri), satir(urun.arsiv, beklenen.arsiv)], sayilmayanlar: [[urun.kumas, beklenen.kumas]], kasadaYok: [], disarida: 0 },
      db,
    );
    const [bel] = await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, sayim));
    assert.equal(bel.durum, "incelemede", "kasanın sonucu yazıldı");
    const yazilan = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, sayim));
    assert.ok(yazilan.some((x) => x.beklenen === beklenen.bej), "beklenen veritabanında");
    await hepsi("kasanın sonucundan sonra");
  });

  test("kapalı sayım: okutmalar 200 ile belge_kapali reddedilir, yazılmaz", async () => {
    const { belgeyiIptalEt } = await import("../src/server/perakende/stok-belgesi");
    await belgeyiIptalEt(kisi.mombasaMuduru, mombasaSayimi, "Yanlış açıldı", db);
    await oturum(kisi.mombasaMuduru);
    const a = olay("8680000000099");
    const r = await gonder({ ...zarf(kisi.mombasaMuduru, mombasaSayimi, [a]), sube: "mombasa" });
    assert.equal(r.durum, 200);
    assert.deepEqual(sonucOf(r), { [a.id]: ["reddedildi", "belge_kapali"] });
    assert.equal((r.govde as unknown as SayimOlayYaniti).belge.okutmayaAcik, false);
    assert.equal((await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, mombasaSayimi))).length, 0);
  });

  test("açılış sayımı: mağazada uygulanmış sayım varsa seçilmez", async () => {
    const b = await import("../src/server/perakende/stok-belgesi");
    // Mombasa'da uygulanmış sayımı doğrudan yaz (kasanın uyguladığı sayım)
    await oturum(kisi.mombasaMuduru);
    const ac = await eylem.magazaSayimiAc("mombasa", { kapsam: "tam" });
    assert.ok(ac.ok);
    assert.equal(await b.acilisSecilebilir(kisi.mombasaMuduru, "mombasa"), true);
    await db.update(s.magazaStokBelgeleri).set({ durum: "uygulandi" }).where(eq(s.magazaStokBelgeleri.id, ac.id));
    assert.equal(await b.acilisSecilebilir(kisi.mombasaMuduru, "mombasa"), false);
    const r = await eylem.magazaSayimiAc("mombasa", { kapsam: "tam", acilis: true });
    assert.deepEqual([r.ok, !r.ok && r.kod], [false, "acilis_uygulanmis"]);
    assert.equal(await b.acilisSecilebilir(kisi.nairobiPersoneli, "nairobi"), false, "personel açılış sayımını seçemez");
  });

  test("sayım sürerken katalogda karşılığı oluşan barkod: sonraki okutma ürünüyle yazılır, yanıt ürünü söyler, sözlüğün ETag'i değişir", async () => {
    await oturum(kisi.mombasaMuduru);
    const ac = await eylem.magazaSayimiAc("mombasa", { kapsam: "tam" });
    assert.ok(ac.ok);
    const kod = "6290000077771";
    const ilk = olay(kod);
    const r1 = await gonder({ ...zarf(kisi.mombasaMuduru, ac.id, [ilk]), sube: "mombasa" });
    const y1 = r1.govde as unknown as SayimOlayYaniti;
    assert.deepEqual(y1.sonuclar.map((x) => [x.durum, x.urunId]), [["bilinmeyen", null]]);
    const once = (await sozlukAl("mombasa")).basliklar.get("etag");
    // Müdür bilinmeyen barkodu yeni ürüne bağlar (KP-20 kataloğu)
    const k = await import("../src/server/perakende/katalog");
    const yeniUrun = (await k.urunOlustur(kisi.ana, "mombasa", { ad: "New Arrival Throw", barkod: kod, fiyat: 500_00 })).urun.id;
    // Ürün tanıtılmadan okutulan olay da ona bağlandı (Bekleyen barkod): toplam üç
    const iki = [olay(kod), olay(kod)];
    const r2 = await gonder({ ...zarf(kisi.mombasaMuduru, ac.id, iki), sube: "mombasa" });
    const y2 = r2.govde as unknown as SayimOlayYaniti;
    assert.deepEqual(y2.sonuclar.map((x) => [x.durum, x.urunId]), [["yazildi", yeniUrun], ["yazildi", yeniUrun]], "telefon sözlüğünde olmayan ürünü yanıttan görür");
    assert.deepEqual(y2.urunler, [{ urunId: yeniUrun, sayilan: 3 }]);
    const sonra = await sozlukAl("mombasa", { "if-none-match": once! });
    assert.equal(sonra.durum, 200, "sözlük değişti: telefonun koşullu isteği yeni sözlüğü alır");
    assert.ok((sonra.govde as { urunler: unknown[][] }).urunler.some((x) => x[0] === yeniUrun && x[2] === "New Arrival Throw"));
  });
  test("stok kodu: barkodu olmayan ürün yazılan koduyla sayılır; aynı kodlu iki ürün, barkodlu ve arşivdeki ürün bilinmeyen kalır; sonradan verilen barkod okutmayı ayırmaz", async () => {
    await oturum(kisi.mombasaMuduru);
    const id = (await eylem.magazaSayimiAc("mombasa", { kapsam: "tam" })) as { ok: boolean; id?: number; kod?: string };
    const sayimId = id.ok ? id.id! : (await db.select().from(s.magazaStokBelgeleri).where(sql`branch_id = 'mombasa' and durum = 'sayiliyor'`))[0].id;
    const k = await import("../src/server/perakende/katalog");
    const u = s.perakendeUrunler;
    const yeni = async (ad: string, sku: string, barkod?: string) => (await k.urunOlustur(kisi.ana, "mombasa", { ad, sku, ...(barkod ? { barkod } : {}), fiyat: 500_00 })).urun.id;
    const sepet = await yeni("Woven Basket", "BSK-01");
    const noktali = await yeni("Bath Mat", "MAT-07.");
    const ciftler = [await yeni("Candle Red", "CNDL-A"), await yeni("Candle Blue", "CNDL-B")];
    await db.update(u).set({ sku: "CNDL" }).where(sql`id in (${ciftler[0]}, ${ciftler[1]})`).catch(() => undefined);
    const cift = (await db.select({ sku: u.sku }).from(u).where(eq(u.id, ciftler[1])))[0].sku === "CNDL" ? "CNDL" : null;
    await yeni("Clock", "CLK-01", "8680000000556");
    const eski = await yeni("Old Vase", "VASE-01");
    await db.update(u).set({ arsivlendiAt: new Date() }).where(eq(u.id, eski));
    const gonderOf = async (kodlar: string[]) => {
      const olaylar = kodlar.map((x) => olay(x));
      const y = (await gonder({ ...zarf(kisi.mombasaMuduru, sayimId, olaylar), sube: "mombasa" })).govde as unknown as SayimOlayYaniti;
      const by = new Map(y.sonuclar.map((x) => [x.id, x.urunId ?? null]));
      return olaylar.map((o) => by.get(o.id));
    };
    const kodlar = ["BSK-01", "bsk-01", "MAT-07", ...(cift ? [cift] : []), "CLK-01", "VASE-01", "8680000000556"];
    const beklenen = [sepet, sepet, noktali, ...(cift ? [null] : []), null, null];
    const sonuc = await gonderOf(kodlar);
    assert.deepEqual(sonuc.slice(0, -1), beklenen);
    assert.ok(sonuc.at(-1), "barkoduyla bulunur");
    // Telefonun sözlüğü aynı ürünleri aynı kuralla bulur (çevrimdışı ad ve ses doğru); eski telefonun okuduğu liste değişmez
    const { SayimSozlugu } = await import("../src/lib/perakende/sayim-sozluk");
    const g = (await sozlukAl("mombasa")).govde as unknown as import("../src/lib/perakende/sayim-sozluk").SozlukYaniti;
    const sozluk = new SayimSozlugu(g.urunler, g.kodlar);
    assert.deepEqual(kodlar.slice(0, -1).map((x) => sozluk.bul(x)?.id ?? null), beklenen);
    assert.equal(sozluk.bul("BSK-01")?.ad, "Woven Basket");
    assert.ok(g.urunler.every((x) => x[1]), "barkodlu ürünlerin listesinde barkodsuz ürün yok");
    // Bitir penceresi bilinmeyen kodları söyler
    const { sayimCihazlari } = await import("../src/server/perakende/stok-belgesi");
    const c = await sayimCihazlari(kisi.mombasaMuduru, sayimId, "mombasa", db);
    assert.deepEqual(c.bilinmeyen, { kodlar: ["CLK-01", ...(cift ? [cift] : []), "VASE-01"].sort(), sayi: cift ? 3 : 2 });
    // Barkod sonradan verildi: sayılan adet aynı üründe
    await k.urunGuncelle(kisi.ana, "mombasa", sepet, { barkod: "8680000000563" }, db);
    assert.deepEqual(await gonderOf(["8680000000563"]), [sepet]);
    const net = await db.select({ urunId: s.magazaStokOkutmalari.urunId, n: sql<number>`sum(adet)::int` }).from(s.magazaStokOkutmalari).where(sql`belge_id = ${sayimId} and urun_id = ${sepet}`).groupBy(s.magazaStokOkutmalari.urunId);
    assert.deepEqual(net, [{ urunId: sepet, n: 3 }]);
    // Yazılan kodun kendi ürünü barkodlu ya da arşivde: benzer kodlu barkodsuz ürüne yazılmaz, telefon da aynısını söyler.
    // Benzerlik: ekranda gösterilmeyen sondaki nokta ya da yalnız boşluğun yeri. Tam yazılan kod yine kendi ürününü bulur
    await yeni("Throw", "NV-1", "8680000000587");
    const noktaliEs = await yeni("Throw Long", "NV-1.");
    const arsivli = await yeni("Tray", "TR-1");
    await db.update(u).set({ arsivlendiAt: new Date() }).where(eq(u.id, arsivli));
    await yeni("Tray Long", "TR-1.");
    await yeni("Rug", "RG 1 23", "8680000000594");
    await yeni("Rug Long", "RG 12 3");
    const benzer = ["NV-1", "nv-1", "TR-1", "RG 1 23", "NV-1."];
    const benzerBeklenen = [null, null, null, null, noktaliEs];
    assert.deepEqual(await gonderOf(benzer), benzerBeklenen);
    const g2 = (await sozlukAl("mombasa")).govde as unknown as import("../src/lib/perakende/sayim-sozluk").SozlukYaniti;
    const sozluk2 = new SayimSozlugu(g2.urunler, g2.kodlar, g2.kapaliKodlar);
    assert.deepEqual(benzer.map((x) => sozluk2.bul(x)?.id ?? null), benzerBeklenen);
    assert.deepEqual(g2.kapaliKodlar, ["NV-1", "RG123", "TR-1"], "yalnız barkodsuz bir ürünle karışabilecek kodlar gider");
  });

  test("sayılan yer (İç depolar): eylem depoyu geçirir; açılışta, başka şubenin deposunda ve eski kasada depo koduyla reddedilir; tek açık sayım", async () => {
    const b = await import("../src/server/perakende/stok-belgesi");
    const d = await import("../src/server/perakende/ic-depo");
    const seviye = (v: number) =>
      db.execute(sql`insert into integration_state (key, value) values ('pos_kasa_stok:eldoret', ${JSON.stringify({ seviye: v, at: simdi() })}::jsonb)
        on conflict (key) do update set value = excluded.value`);
    await db.insert(s.branches).values({ id: "eldoret", name: "Eldoret", sortOrder: 8, ...MAGAZA, features: [...STOKLU, "icdepo"] });
    await seviye(3);
    const arka = (await d.depoKaydet(kisi.ana, "eldoret", { ad: "Back room" }, db)).id;
    const mombasaDeposu = await (async () => {
      await db.update(s.branches).set({ features: [...STOKLU, "icdepo"] }).where(eq(s.branches.id, "mombasa"));
      try {
        return (await d.depoKaydet(kisi.mombasaMuduru, "mombasa", { ad: "Back room" }, db)).id;
      } finally {
        await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, "mombasa"));
      }
    })();
    await oturum(kisi.ana);
    // Açılış sayımı yalnız Mağaza'da; başka şubenin deposu bulunmaz; red belge yazmaz
    const r1 = await eylem.magazaSayimiAc("eldoret", { kapsam: "tam", acilis: true, depo: arka });
    assert.deepEqual([r1.ok, !r1.ok && r1.kod, !r1.ok && r1.depo], [false, "depo", "acilis_depoda"]);
    const r2 = await eylem.magazaSayimiAc("eldoret", { kapsam: "tam", depo: mombasaDeposu });
    assert.deepEqual([r2.ok, !r2.ok && r2.kod, !r2.ok && r2.depo], [false, "depo", "yok"]);
    // Kasa depoları bilmiyorsa (seviye 2) açılmaz
    await seviye(2);
    const r3 = await eylem.magazaSayimiAc("eldoret", { kapsam: "bolum", kategoriler: ["Bedroom"], depo: arka });
    assert.deepEqual([r3.ok, !r3.ok && r3.depo], [false, "kasa_eski"]);
    assert.equal((await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.branchId, "eldoret"))).length, 0, "red belge yazmadı");
    await seviye(3);
    // Depoda sayım: açılır, yeri satırda ve ekranın rozetinde; personel de okur
    const ac = await eylem.magazaSayimiAc("eldoret", { kapsam: "tam", depo: arka });
    assert.ok(ac.ok, JSON.stringify(ac));
    const satir = (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, ac.id)))[0];
    assert.deepEqual([satir.depoId, satir.hedefDepoId, satir.acilis], [arka, null, false]);
    assert.deepEqual(await d.sayimYeri(kisi.ana, "eldoret", ac.id, db), { id: arka, ad: "Back room" });
    // Yerde tek açık sayım: deponun ikincisi açılmaz, açık olana gider
    const r4 = await eylem.magazaSayimiAc("eldoret", { kapsam: "tam", depo: arka });
    assert.deepEqual([r4.ok, !r4.ok && r4.kod, !r4.ok && r4.acikId], [false, "acik_sayim_var", ac.id]);
    // Başka şubenin kişisi ve başka şubenin adresi yeri okumaz
    await assert.rejects(d.sayimYeri(kisi.nairobiMuduru, "eldoret", ac.id, db), /kendi şubenizde/);
    assert.equal(await d.sayimYeri(kisi.ana, "nairobi", ac.id, db), null);
    // Mağaza'daki sayımın yeri boş (rozet yok)
    await b.belgeyiIptalEt(kisi.ana, ac.id, "Yanlış yer seçildi", db);
    const magaza = await eylem.magazaSayimiAc("eldoret", { kapsam: "tam" });
    assert.ok(magaza.ok);
    assert.equal(await d.sayimYeri(kisi.ana, "eldoret", magaza.id, db), null);
    assert.equal((await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, magaza.id)))[0].depoId, null);
  });

  test("birlikte sayım: her yerin sayımı ayrı açılır, aynı yere ikincisi açılmaz; açılış sayımı tek başına durur; aynı anda açılınca da", async () => {
    const b = await import("../src/server/perakende/stok-belgesi");
    const d = await import("../src/server/perakende/ic-depo");
    await db.insert(s.branches).values({ id: "thika", name: "Thika", sortOrder: 9, ...MAGAZA, features: [...STOKLU, "icdepo"] });
    await db.execute(sql`insert into integration_state (key, value) values ('pos_kasa_stok:thika', ${JSON.stringify({ seviye: 3, at: simdi() })}::jsonb)`);
    const arka = (await d.depoKaydet(kisi.ana, "thika", { ad: "Back room" }, db)).id;
    const mahzen = (await d.depoKaydet(kisi.ana, "thika", { ad: "Cellar" }, db)).id;
    await oturum(kisi.ana);
    // Altı istek aynı anda, üç yere ikişer: her yerde biri açılır, öbürü o yerin açık sayımını gösterir
    const r = await Promise.all([null, arka, mahzen, null, arka, mahzen].map((depo) => eylem.magazaSayimiAc("thika", { kapsam: "tam", ...(depo ? { depo } : {}) })));
    const acilan = r.filter((x) => x.ok).map((x) => (x as { id: number }).id);
    assert.equal(acilan.length, 3, JSON.stringify(r));
    for (const x of r.filter((x) => !x.ok)) assert.equal((x as { kod: string }).kod, "acik_sayim_var");
    const acikler = await b.acikSayimlar(kisi.ana, "thika", db);
    assert.deepEqual(acikler.map((x) => [x.yer, x.yerAdi, x.durum, x.tur, x.acilis]), [
      [null, null, "sayiliyor", "tam", false],
      [arka, "Back room", "sayiliyor", "tam", false],
      [mahzen, "Cellar", "sayiliyor", "tam", false],
    ]);
    for (const x of acikler) assert.equal(await b.acikSayim(kisi.ana, "thika", x.yer, db), x.id);
    // Bugün kartı: biri onay beklerken öbürü sayılıyor
    const [magaza, depo] = acikler;
    await db.update(s.magazaStokBelgeleri).set({ durum: "incelemede" }).where(eq(s.magazaStokBelgeleri.id, magaza.id));
    const gun = await b.magazaGunu(kisi.ana, "thika", db);
    assert.deepEqual([gun.onay?.id, gun.sayim?.id], [magaza.id, Math.max(depo.id, acikler[2].id)], "en son açılan");
    assert.deepEqual([gun.onay?.sayi, gun.sayim?.sayi], [undefined, 2], "iki yer birden sayılıyor: kart listeye götürür");
    // Açılış sayımı: başka yerin sayımı açıkken açılmaz, çevrilmez; sürerken başka yer açılmaz
    await db.update(s.magazaStokBelgeleri).set({ durum: "sayiliyor" }).where(eq(s.magazaStokBelgeleri.id, magaza.id));
    const surumu = (await db.select({ n: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, magaza.id)))[0].n;
    await assert.rejects(b.acilisaCevir(kisi.ana, magaza.id, db, surumu), { message: b.ACILIS_TEK });
    assert.deepEqual(await b.acilisUyarisi(kisi.ana, magaza.id, "thika", db), { cevrilebilir: false }, "çevirme düğmesi de çıkmaz");
    await b.belgeyiIptalEt(kisi.ana, magaza.id, "Yeniden açılacak", db);
    const r2 = await eylem.magazaSayimiAc("thika", { kapsam: "tam", acilis: true });
    assert.deepEqual([r2.ok, !r2.ok && r2.kod], [false, "acilis_tek"]);
    await b.belgeyiIptalEt(kisi.ana, depo.id, "Yeniden açılacak", db);
    await b.belgeyiIptalEt(kisi.ana, acikler[2].id, "Yeniden açılacak", db);
    // Açılış sayımı ile deponun sayımı aynı anda istendi: yalnız biri açılır
    const r3 = await Promise.all([eylem.magazaSayimiAc("thika", { kapsam: "tam", acilis: true }), eylem.magazaSayimiAc("thika", { kapsam: "tam", depo: arka })]);
    assert.deepEqual(r3.map((x) => (x.ok ? "acildi" : x.kod)).sort(), ["acildi", "acilis_tek"]);
  });

  test("birlikte sayım: üç kişi aynı sayımı aynı anda okutur, hiçbiri kaybolmaz ya da iki kez yazılmaz; kim hangi bölümde görünür, adet görünmez", async () => {
    const belge = (await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(sql`branch_id = 'thika' and durum = 'sayiliyor'`))[0];
    await db.execute(sql`update magaza_stok_belgeleri set durum = 'iptal' where id = ${belge.id}`);
    const k = await import("../src/server/perakende/katalog");
    for (const [ad, barkod] of [["Towel", "8680000000501"], ["Mug", "8680000000518"]] as const) await k.urunOlustur(kisi.ana, "thika", { ad, barkod, fiyat: 100_00 });
    const bolumler = await db.insert(s.magazaDepoBolumleri).values([{ branchId: "thika", ad: "Section 1" }, { branchId: "thika", ad: "Section 2" }]).returning({ id: s.magazaDepoBolumleri.id });
    const [b1, b2] = bolumler.map((x) => x.id);
    const u = async (name: string, email: string) => ({ id: (await db.insert(s.users).values({ name, email, role: "staff", branchId: "thika", passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role: "staff" as const, branchId: "thika" });
    const kisiler = [await u("Kamau", "kamau@ornek.com"), await u("Njeri", "njeri@ornek.com"), await u("Mwangi", "mwangi@ornek.com")];
    await oturum(kisi.ana);
    const ac = await eylem.magazaSayimiAc("thika", { kapsam: "bolum", bolumler: [b1, b2] });
    assert.ok(ac.ok, JSON.stringify(ac));
    const tel = (i: number) => `tel-birlikte00000${i}`;
    const yerleri = [b1, b2, b2];
    // Her kişi beş gönderim, her gönderimde iki ürün; her gönderim iki kez (bağlantı kesilip yinelenmiş gibi). Oturumlar sırayla
    // kurulur, gönderimler aynı anda gider: veri katmanı kişiyle çağrılır
    const b = await import("../src/server/perakende/stok-belgesi");
    const istekler = kisiler.flatMap((x, i) =>
      Array.from({ length: 5 }, () => {
        const olaylar = ["8680000000501", "8680000000518"].map((barkod) => ({ ...olay(barkod, 2), bolumId: yerleri[i] }));
        return [1, 2].map(() => () => b.okutmalariYaz(x, ac.id, { cihaz: tel(i), cihazAdi: null, gonderim: simdi(), olaylar }, db));
      }).flat(),
    );
    const sonuc = await Promise.all(istekler.map((f) => f()));
    assert.equal(sonuc.reduce((n, r) => n + r.yazilan, 0), 30);
    assert.equal(sonuc.reduce((n, r) => n + r.yinelenen, 0), 30);
    const [toplam] = await db.select({ n: sql<number>`sum(adet)::int`, b1: sql<number>`(sum(adet) filter (where bolum_id = ${b1}))::int` }).from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, ac.id));
    assert.deepEqual([toplam.n, toplam.b1], [60, 20]);
    // Kamau'nun ekranı: öbür ikisi ve bölümleri; kendisi yok
    await oturum(kisiler[0]);
    const y = await durumAl("thika", ac.id, tel(0));
    assert.equal(y.durum, 200);
    korMu(y, "durum");
    assert.deepEqual(y.govde!.sayanlar, [
      { cihaz: tel(2), kisi: "Mwangi", cihazAdi: null, bolum: b2 },
      { cihaz: tel(1), kisi: "Njeri", cihazAdi: null, bolum: b2 },
    ]);
    assert.deepEqual(Object.keys(y.govde!).sort(), ["durum", "kasaDurum", "sayanlar", "surum"]);
    // Cihazsız soru (kasayı bekleyen sayfa) kişi listesi taşımaz
    assert.equal("sayanlar" in (await durumAl("thika", ac.id)).govde!, false);
    // Dosyadan yükleyen "sayıyor" görünmez: başında kimse yok
    await db.execute(sql`insert into magaza_stok_cihazlari (belge_id, cihaz, kisi_id, kisi_adi, cihaz_adi, son_temas) values (${ac.id}, 'dosya:0123456789abcdef', ${kisiler[2].id}, 'Mwangi', 'liste.xlsx', now())`);
    await db.execute(sql`update magaza_stok_okutmalari set cihaz = 'dosya:0123456789abcdef' where id = (select id from magaza_stok_okutmalari where belge_id = ${ac.id} and cihaz = ${tel(2)} limit 1)`);
    assert.deepEqual(((await durumAl("thika", ac.id, tel(0))).govde!.sayanlar as { cihaz: string }[]).map((x) => x.cihaz), [tel(2), tel(1)]);
    // On dakikadır okutmayan görünmez
    await db.execute(sql`update magaza_stok_cihazlari set son_temas = now() - interval '11 minutes' where belge_id = ${ac.id} and cihaz = ${tel(1)}`);
    await db.execute(sql`update magaza_stok_okutmalari set varis_at = now() - interval '11 minutes' where belge_id = ${ac.id} and cihaz = ${tel(1)}`);
    assert.deepEqual(((await durumAl("thika", ac.id, tel(0))).govde!.sayanlar as { kisi: string }[]).map((x) => x.kisi), ["Mwangi"]);
    // İki kişi aynı anda bitirir: biri bitirir, öbürüne "zaten bitti" denir, sayım bir kez kasaya gider
    const bitir = await Promise.allSettled([b.sayimiBitir(kisiler[0], ac.id, db), b.sayimiBitir(kisiler[1], ac.id, db)]);
    assert.equal(bitir.filter((x) => x.status === "fulfilled").length, 1, JSON.stringify(bitir));
    const son = await durumAl("thika", ac.id, tel(0));
    assert.deepEqual([son.govde!.durum, (son.govde!.sayanlar as unknown[]).length], ["kasada", 1]);
  });
});
