// Azalan ürün haberi gerçek Postgres'te (docs/MAGAZA-STOK.md › Az kalan haberi): kasanın özeti gerçek yolundan yazılır
// (src/server/perakende/stok-kasa.ts kasaOzetiYaz), haber Bugün'ün mağaza kartında, zilde, sabah e-postasında ve asistanda okunur.
// Kişiler: yönetici, Nairobi müdürü ve personeli, Tuzla (kafe) müdürü. Bütün adlar uydurma.
// - Sayı Stok özeti'nin az kalan süzgecininki: eşiği 0 olan ürün, sıfır ve eksi stok sayılmaz; deneme özeti haber olmaz.
// - Şube başına tek satır; aynı durumda aynı kimlik, yeni ürün azalınca ve düzelen yeniden azalınca yeni kimlik. Araya giren
//   ürün gelip gidince değişmeyen ürün yeniden haber olmaz; gün içinde dolup yeniden azalan malzeme ertesi sabah yeniden haberdir.
// - Personel (kör sayım) hiçbir yerde sayı görmez, onun için özete sorgu gitmez; stoğu kapalı şube ve kafe de sorgusuz.
//
// AZ_KALAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/az-kalan-haberi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { azKalanKey } from "../src/lib/az-kalan-haberi";
import { kasaStokAnlarKey } from "../src/lib/perakende/stok-kasa";
import { businessDate } from "../src/lib/cash-report";
import { STOCK_LEDGER_GROUP } from "../src/lib/branch-settings/groups";
import { BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.AZ_KALAN_TEST_DATABASE_URL;
const DB_NAME = `lm_az_kalan_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  getAll() {
    return [...this.values].map(([name, value]) => ({ name, value }));
  }
  has(name: string) {
    return this.values.has(name);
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
type Rol = "admin" | "manager" | "staff";
interface Kisi {
  id: number;
  name: string;
  role: Rol;
  branchId: string | null;
}
type KisiAdi = "ana" | "mudur" | "personel" | "kafeMuduru" | "sinirli";

describe("azalan ürün haberi, veritabanında", { skip: !SERVER_URL && "AZ_KALAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let jar = new Jar();
  let reqHeaders = new Headers({ "next-action": "test", host: HOST });
  const kisi = {} as Record<KisiAdi, Kisi>;
  const urun: Record<"havlu" | "perde" | "tabak" | "kase", number> = { havlu: 0, perde: 0, tabak: 0, kase: 0 };
  const malzeme = { cekirdek: 0, sut: 0 };
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "az-kalan-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "stoksuz", name: "Stoksuz", sortOrder: 5, ...MAGAZA, features: ["barkod"] },
    ]);
    const u = async (ad: KisiAdi, name: string, role: Rol, branchId: string | null) => {
      const email = ad === "ana" ? ASIL : `${ad.toLowerCase()}@ornek.com`;
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      kisi[ad] = { id, name, role, branchId };
    };
    await u("ana", "Asıl", "admin", null);
    await u("mudur", "Wanjiru", "manager", "nairobi");
    await u("personel", "Otieno", "staff", "nairobi");
    await u("kafeMuduru", "Mehmet", "manager", "tuzla");
    // Yalnız Tuzla'yı gören yönetici
    await u("sinirli", "Sınırlı", "admin", null);
    await db.update(s.users).set({ branchScoped: true }).where(eq(s.users.id, kisi.sinirli.id));
    await db.insert(s.userBranchScopes).values({ userId: kisi.sinirli.id, branchId: "tuzla" });
    // Kafeler: Kasım sayımından açılmış iki defter; birinci malzemenin eşiği Tuzla'da eldekinin üstünde, Marina'da yok
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    const malzemeler = await db
      .insert(s.ingredients)
      .values(["Örnek çekirdek", "Örnek süt"].map((name, i) => ({ name, category: "Örnek", unit: "gr" as const, packagePrice: 100, packageSize: 1000, priceSource: "manual" as const, countUnit: "KG" as const, countGroup: "ÖRNEK", sortOrder: i + 1 })))
      .returning({ id: s.ingredients.id });
    [malzeme.cekirdek, malzeme.sut] = malzemeler.map((m) => m.id);
    for (const branchId of ["tuzla", "marina"]) {
      await db.insert(s.months).values({ month: "2026-11", branchId });
      await db.insert(s.stockCounts).values(malzemeler.map((m) => ({ month: "2026-11", branchId, ingredientId: m.id, qty: 5, factor: 1000, countedBy: "Örnek" })));
      await db.insert(s.stockLedgerPeriods).values({ branchId, openingCountMonth: "2026-11", startsOn: "2026-12-01", status: "acik", createdBy: "test" });
      await db.insert(s.branchSettings).values({ branchId, grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [], kip: "faturali" }, updatedBy: "test" });
    }
    session = await import("../src/server/auth/session");
    const k = await import("../src/server/perakende/katalog");
    const ekle = async (ad: string, azEsigi: number | null) => (await k.urunOlustur(kisi.ana, "nairobi", { ad, sku: `ORN-${ad.slice(7).toUpperCase()}`, fiyat: 1_000_00, kategoriYolu: "Home", ...(azEsigi === null ? {} : { azEsigi }) }, db)).urun.id;
    urun.havlu = await ekle("Sample Towel", null);
    urun.perde = await ekle("Sample Curtain", 10);
    urun.tabak = await ekle("Sample Plate", 0);
    urun.kase = await ekle("Sample Bowl", null);
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_c, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // ---------------------------------------------------------------- Yardımcılar

  let dakika = 0;
  /** Kasanın özeti gerçek yolundan; her çağrı bir dakika sonrası (ilki 14 Aralık 2026 21.05 Nairobi) */
  const ozet = async (stok: Partial<Record<keyof typeof urun, number>>, egitim = false) => {
    const an = new Date(Date.UTC(2026, 11, 14, 18, 5 + dakika++));
    const { kasaOzetiYaz } = await import("../src/server/perakende/stok-kasa");
    const bakiyeler = Object.entries(stok).map(([k, q]) => [urun[k as keyof typeof urun], q] as [number, number]);
    await kasaOzetiYaz("nairobi", { kasa: "KASA-ornek-0001", anahtar: `ozet-anahtari-${dakika}`, egitim, an, neden: "gun_sonu", gun: "2026-12-14", bakiyeler, disarida: 0 } as Parameters<typeof kasaOzetiYaz>[1], db);
    return an;
  };
  /** Kişinin panel oturumu yeni çerez kabında; `sube` verilirse şube çerezi de (yöneticinin seçimi) */
  const oturum = async (k0: Kisi, sube?: string) => {
    jar = new Jar();
    reqHeaders = new Headers({ "next-action": "test", host: HOST });
    const sv = (await db.select().from(s.users).where(eq(s.users.id, k0.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(k0.id), name: k0.name, role: k0.role, sv }));
    if (sube) jar.set(BRANCH_COOKIE, sube);
  };
  /** Kişinin zilindeki azalan ürün satırları */
  const zilSatirlari = async (k0: Kisi, sube?: string) => {
    await oturum(k0, sube);
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    return (await loadPanelNotifications()).filter((r) => r.id.startsWith("az-kalan-"));
  };
  const esikKaydi = (branchId: string, ingredientId: number, qty: number) => db.insert(s.stockThresholds).values({ branchId, ingredientId, qty, updatedByName: "test" }).onConflictDoUpdate({ target: [s.stockThresholds.branchId, s.stockThresholds.ingredientId], set: { qty } });
  /** Kafenin saklanan haberi düşer (panelde bunu yazan eylemler yapar) */
  const haberiDusur = (branchId: string) => db.execute(sql`UPDATE integration_state SET value = value - 'haber' WHERE key = ${azKalanKey(branchId)}`);
  const esikYaz = async (branchId: string, ingredientId: number, qty: number) => {
    await esikKaydi(branchId, ingredientId, qty);
    await haberiDusur(branchId);
  };
  const esikleriSil = async () => {
    await db.delete(s.stockThresholds);
    for (const id of ["tuzla", "marina"]) await haberiDusur(id);
  };
  const ozetSorgusu = () => gunluk.filter((q) => /magaza_stok_ozetleri|perakende_urunler/.test(q));
  /** Şubenin söylenmiş az kalanları (kayıt sırasıyla) */
  const kayitliAzlar = async (branchId: string) => {
    const [r] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, azKalanKey(branchId)));
    return ((r?.value as { azlar?: { id: number }[] })?.azlar ?? []).map((x) => x.id);
  };

  // ---------------------------------------------------------------- Testler

  test("Bugün: az kalan sayısı Stok özeti'nin süzgecininki, özetin anıyla; eşiği 0 olan, biten ve deneme özeti sayılmaz", async () => {
    const { magazaGunu } = await import("../src/server/perakende/stok-belgesi");
    assert.equal("azKalan" in (await magazaGunu(kisi.ana, "nairobi")), false, "özet yokken alan yok");
    await ozet({ havlu: 1, perde: 1, kase: 1 }, true);
    assert.equal("azKalan" in (await magazaGunu(kisi.ana, "nairobi")), false, "deneme özeti haber değil");
    // Havlu bol, tabak eşiği 0, kase bitti
    await ozet({ havlu: 40, perde: 50, tabak: 1, kase: 0 });
    assert.equal("azKalan" in (await magazaGunu(kisi.ana, "nairobi")), false, "az kalan yok");
    const an = await ozet({ havlu: 3, perde: 10, tabak: 1, kase: 0 });
    for (const k of [kisi.ana, kisi.mudur]) assert.deepEqual((await magazaGunu(k, "nairobi")).azKalan, { sayi: 2, an: an.toISOString() }, k.name);
    const { stokOzetiEkrani } = await import("../src/server/perakende/stok-ozeti");
    assert.equal((await stokOzetiEkrani(kisi.ana, "nairobi", { suzgec: "az" }, db)).satirlar.length, 2, "ekranın listesiyle aynı");
  });

  test("Bugün: personelin kartında az kalan yok, onun için özete sorgu gitmez; kafe müdürü mağazayı açamaz", async () => {
    const { magazaGunu } = await import("../src/server/perakende/stok-belgesi");
    gunluk.length = 0;
    assert.equal("azKalan" in (await magazaGunu(kisi.personel, "nairobi", gunlukluDb)), false);
    assert.ok(gunluk.length > 0, "kartın kendi sorguları günlükte");
    assert.deepEqual(ozetSorgusu(), []);
    await assert.rejects(magazaGunu(kisi.kafeMuduru, "nairobi"));
  });

  test("zil, mağaza: şube başına tek satır; aynı durumda aynı kimlik, yeni ürün azalınca ve düzelen yeniden azalınca yeni kimlik", async () => {
    const [r, ...baska] = await zilSatirlari(kisi.mudur);
    assert.equal(baska.length, 0);
    assert.deepEqual([r.title, r.body, r.href, r.group], ["2 items are running low · Nairobi", "Sample Towel, Sample Curtain. As of the till’s summary of 14 Dec, 21:07.", "/panel/magaza/stok?durum=az&sube=nairobi", "uyari"]);
    assert.deepEqual((await zilSatirlari(kisi.ana)).map((x) => x.id), [r.id], "yönetici, Tümü: aynı kimlik");
    assert.deepEqual((await zilSatirlari(kisi.ana, "nairobi")).map((x) => x.id), [r.id]);
    assert.deepEqual(await zilSatirlari(kisi.ana, "tuzla"), [], "kafe seçili");
    const kimlik = async () => (await zilSatirlari(kisi.mudur)).map((x) => x.id);
    await ozet({ havlu: 2, perde: 8, tabak: 1, kase: 0 });
    assert.deepEqual(await kimlik(), [r.id], "ertesi gün aynı ürünler: yeni haber değil");
    await ozet({ havlu: 40, perde: 8, tabak: 0, kase: 0 });
    assert.deepEqual(await kimlik(), [r.id], "biri düzeldi: yeni haber değil");
    await ozet({ havlu: 40, perde: 50 });
    assert.deepEqual(await kimlik(), [], "az kalan yok: satır kalkar");
    await ozet({ havlu: 40, perde: 8 });
    const [yeniden] = await kimlik();
    assert.ok(yeniden && yeniden !== r.id, "düzelen ürün yeniden azaldı: yeni haber");
    await ozet({ havlu: 40, perde: 8, kase: 2 });
    const [katilan] = await kimlik();
    assert.ok(katilan && katilan !== yeniden, "yeni ürün azaldı: yeni haber");
    // Deneme özeti ne satırı ne kaydı değiştirir
    await ozet({ havlu: 1, perde: 1, tabak: 1, kase: 1 }, true);
    assert.deepEqual(await kimlik(), [katilan]);
  });

  test("zil, mağaza: başka bir ürün azalıp düzelince değişmeyen ürün yeniden haber olmaz; geri alınan eşiğin haberi sonraki gerçek azalışta yinelenmez", async () => {
    const kimlik = async () => (await zilSatirlari(kisi.mudur)).map((x) => x.id);
    await ozet({ havlu: 1, perde: 50 });
    const [havlu] = await kimlik();
    await ozet({ havlu: 1, perde: 5 });
    const [r] = await zilSatirlari(kisi.mudur);
    assert.notEqual(r.id, havlu, "perde azaldı: yeni haber");
    assert.deepEqual(r.covers, [havlu], "yeni satırı okuyan eskisini de okumuş olur");
    await ozet({ havlu: 1, perde: 50 });
    assert.deepEqual(await kimlik(), [havlu], "perde düzeldi: havlunun haberi eski kimliğiyle, okunmuş kalır");
    // Eşik yükseltilip geri alındı: arada söylenen haberin numarası bir daha verilmez
    const esik = (azEsigi: number) => db.update(s.perakendeUrunler).set({ azEsigi }).where(eq(s.perakendeUrunler.id, urun.perde));
    await esik(60);
    const [esikle] = await kimlik();
    assert.notEqual(esikle, havlu);
    await esik(10);
    assert.deepEqual(await kimlik(), [havlu]);
    await ozet({ havlu: 1, perde: 5 });
    const [gercek] = await kimlik();
    assert.ok(![havlu, r.id, esikle].includes(gercek), "gerçek azalış yeni haberdir");
  });

  test("mağaza: bütün katalog okunmaz (yalnız kendi eşiği olan ürünler ve en çok üç ad); Bugün'ün kartı adları ve haber kaydını okumaz", async () => {
    const { magazaAzKalanBell } = await import("../src/server/bell/az-kalan");
    await oturum(kisi.mudur);
    gunluk.length = 0;
    assert.equal((await magazaAzKalanBell(kisi.mudur, gunlukluDb)).length, 1);
    const urunler = () => gunluk.filter((q) => /from "perakende_urunler"/.test(q));
    assert.ok(urunler().length > 0);
    for (const q of urunler()) assert.match(q, /"az_esigi" is not null|"id" in \(/, q);
    const { magazaGunu } = await import("../src/server/perakende/stok-belgesi");
    gunluk.length = 0;
    assert.equal((await magazaGunu(kisi.mudur, "nairobi", gunlukluDb)).azKalan?.sayi, 2);
    assert.deepEqual([urunler().length, gunluk.filter((q) => /integration_state/.test(q)).length], [1, 0], "yalnız eşikler");
  });

  test("zil, mağaza: yolda beklemiş özet, sonradan uygulanmış miktarı değiştirmez; haber de değişmez", async () => {
    await ozet({ havlu: 1, perde: 50 });
    const [once] = await zilSatirlari(kisi.mudur);
    // Kasa bu özetten sonra bir belgeyi uyguladı: havlu yine 1; ondan önce hazırlanmış özet 40 diyerek geç geldi
    const [oz] = await db.select().from(s.magazaStokOzetleri).where(and(eq(s.magazaStokOzetleri.branchId, "nairobi"), eq(s.magazaStokOzetleri.egitim, false)));
    const anlar = { gercek: { ozet: oz.anahtar, urun: { [urun.havlu]: oz.an.getTime() + 30 * 60_000 }, depo: {} } };
    await db.insert(s.integrationState).values({ key: kasaStokAnlarKey("nairobi"), value: anlar }).onConflictDoUpdate({ target: s.integrationState.key, set: { value: anlar } });
    await ozet({ havlu: 40, perde: 50 });
    assert.deepEqual((await zilSatirlari(kisi.mudur)).map((r) => [r.id, r.title]), [[once.id, once.title]]);
    await db.delete(s.integrationState).where(eq(s.integrationState.key, kasaStokAnlarKey("nairobi")));
  });

  test("zil: personelde, kafe müdüründe, kafe seçili yöneticide ve stoğu kapalı mağazada özete sorgu gitmez", async () => {
    const { magazaAzKalanBell } = await import("../src/server/bell/az-kalan");
    for (const [x, sube] of [
      [kisi.personel, undefined],
      [kisi.kafeMuduru, undefined],
      [kisi.ana, "tuzla"],
      [kisi.ana, "stoksuz"],
    ] as const) {
      await oturum(x, sube);
      gunluk.length = 0;
      assert.deepEqual(await magazaAzKalanBell(x, gunlukluDb), [], x.name);
      assert.deepEqual(ozetSorgusu(), [], `${x.name}: sorgu yok`);
    }
    for (const x of [kisi.personel, kisi.sinirli]) assert.deepEqual(await zilSatirlari(x), [], x.name);
  });

  test("zil, kafe: defterin uyarısı şube başına tek satır, yalnız yöneticide ve kapsamında; eşik yokken ve 0 iken satır yok", async () => {
    const kafe = async (k: Kisi, sube?: string) => (await zilSatirlari(k, sube)).filter((r) => !r.id.startsWith("az-kalan-nairobi-"));
    assert.deepEqual(await kafe(kisi.ana), [], "eşik yok");
    await esikYaz("tuzla", malzeme.cekirdek, 0);
    assert.deepEqual(await kafe(kisi.ana), [], "eşik 0");
    await esikYaz("tuzla", malzeme.cekirdek, 6000);
    const [r, ...baska] = await kafe(kisi.ana);
    assert.equal(baska.length, 0, "Marina'nın eşiği yok");
    assert.deepEqual([r.title, r.body, r.href, r.group], ["1 malzeme azaldı ya da bitti · Tuzla", "Örnek çekirdek. Dönemde henüz gün sonu yok.", "/panel/sayim/eldeki?sube=tuzla", "uyari"]);
    assert.deepEqual((await kafe(kisi.sinirli)).map((x) => x.id), [r.id], "sınırlı yönetici kendi şubesininki");
    assert.deepEqual(await kafe(kisi.ana, "marina"), []);
    assert.deepEqual(await kafe(kisi.kafeMuduru), [], "müdüre gitmez");
    // Söyleyen yazar: kimlik aynı kalır, yeni malzeme azalınca değişir
    assert.deepEqual(await kayitliAzlar("tuzla"), [malzeme.cekirdek]);
    assert.deepEqual((await kafe(kisi.ana)).map((x) => x.id), [r.id]);
    await esikYaz("tuzla", malzeme.sut, 6000);
    const [iki] = await kafe(kisi.ana);
    assert.notEqual(iki.id, r.id);
    assert.match(iki.title, /^2 malzeme/);
    await esikleriSil();
    assert.deepEqual(await kafe(kisi.ana), [], "eşikler kalktı");
    assert.deepEqual(await kayitliAzlar("tuzla"), []);
    await esikYaz("tuzla", malzeme.cekirdek, 6000);
    assert.notEqual((await kafe(kisi.ana))[0].id, r.id, "düzelip yeniden azaldı: yeni haber");
  });

  test("zil, kafe: defter her zil yüklemesinde baştan yürümez, haber en çok 10 dakika saklanır; stoğu yazan işlem hemen düşürür", async () => {
    const { defterAzKalanBell } = await import("../src/server/bell/az-kalan");
    const { writeStockEntries, writeStockTransfer } = await import("../src/server/stok-girisi");
    const { saveStockThreshold } = await import("../src/server/actions/stock-estimate");
    const { voidStockEntry } = await import("../src/server/actions/stok-girisi");
    await esikleriSil();
    await esikYaz("tuzla", malzeme.cekirdek, 6000);
    await oturum(kisi.ana, "tuzla");
    const an = Date.now();
    const sayi = async (dakikaSonra: number, sube = "tuzla") => {
      await oturum(kisi.ana, sube);
      gunluk.length = 0;
      const [r] = await defterAzKalanBell("tr", gunlukluDb, new Date(an + dakikaSonra * 60_000));
      return Number(r?.title.split(" ")[0] ?? 0);
    };
    assert.equal(await sayi(0), 1);
    // Kaydı doğrudan yazılan eşik saklanan haberi düşürmez: defter okunmadığı buradan görülür
    await esikKaydi("tuzla", malzeme.sut, 6000);
    assert.equal(await sayi(9), 1, "saklanan haber");
    assert.equal(gunluk.length, 1, gunluk.join("\n"));
    assert.equal(await sayi(10), 2, "10 dakikada yenilenir");
    // Eşik ekrandan kaldırılınca hemen
    await oturum(kisi.ana, "tuzla");
    assert.ok((await saveStockThreshold({ branchId: "tuzla", ingredientId: malzeme.sut, value: "" })).ok);
    assert.equal(await sayi(11), 1, "eşiği yazan eylem");
    // Mal girişi, iptali ve iki ucuyla transfer
    const satir = (qty: number) => [{ ingredientId: malzeme.cekirdek, qty, unit: "KG", factor: 1000 }];
    const ortak = { date: businessDate(new Date(an)), note: null, clientKey: null, createdBy: null, createdByName: "test" };
    assert.ok((await writeStockEntries({ ...ortak, branchId: "tuzla", kind: "giris", lines: satir(4), supplier: null, source: "panel", db })).ok);
    assert.equal(await sayi(12), 0, "mal girişi");
    const [giris] = await db.select({ id: s.stockEntries.id }).from(s.stockEntries);
    await oturum(kisi.ana, "tuzla");
    assert.ok((await voidStockEntry({ id: giris.id, reason: "yanlış kayıt" })).ok);
    assert.equal(await sayi(13), 1, "giriş iptali");
    await esikYaz("marina", malzeme.cekirdek, 2000);
    assert.equal(await sayi(13, "marina"), 0);
    assert.ok((await writeStockTransfer({ ...ortak, fromBranchId: "marina", toBranchId: "tuzla", lines: satir(4), db })).ok);
    assert.equal(await sayi(14, "marina"), 1, "transfer, çıkan şube");
    assert.equal(await sayi(14), 0, "transfer, giren şube");
    await db.delete(s.stockEntries);
    await esikleriSil();
  });

  test("söylenen haber eşzamanlı söyleyenlerde de tek numara alır; e-posta önizlemesi kaydı değiştirmez", async () => {
    const { defterAzKalanBell } = await import("../src/server/bell/az-kalan");
    const { loadAzKalanDigest } = await import("../src/server/notify/az-kalan-digest");
    await esikYaz("tuzla", malzeme.cekirdek, 6000);
    const once = await db.select().from(s.integrationState).where(eq(s.integrationState.key, azKalanKey("tuzla")));
    const onizleme = await loadAzKalanDigest({ scope: "tuzla", preview: true }, db);
    assert.ok(onizleme, "önizlemede de haber var");
    assert.deepEqual(await db.select().from(s.integrationState).where(eq(s.integrationState.key, azKalanKey("tuzla"))), once, "önizleme yazmaz");
    await oturum(kisi.ana, "tuzla");
    const kimlikler = (await Promise.all([1, 2, 3].map(() => defterAzKalanBell("tr", db)))).map(([r]) => r.id);
    assert.equal(new Set(kimlikler).size, 1, kimlikler.join(" "));
    assert.equal(onizleme.logKeys[0].split(":").at(-1), kimlikler[0].split("-").at(-1), "önizleme ve zil aynı numara");
    // Defter okunurken stok yazıldı: eski okuma kayda geçmez, baştan okunur
    const { azHaberiEskit, azHaberiHam, azHaberiIlerlet } = await import("../src/server/az-kalan-durumu");
    const denemeler: boolean[] = [];
    await azHaberiIlerlet(db, "tuzla", await azHaberiHam(db, "tuzla"), async (d, yeniden) => {
      denemeler.push(yeniden);
      if (!yeniden) await azHaberiEskit(db, ["tuzla"]);
      return { ...d, haber: { an: new Date().toISOString(), adlar: [yeniden ? "yeni okuma" : "eski okuma"], yas: null } };
    });
    assert.deepEqual(denemeler, [false, true]);
    assert.deepEqual(((await azHaberiHam(db, "tuzla")) as { haber: { adlar: string[] } }).haber.adlar, ["yeni okuma"]);
    await esikleriSil();
  });

  test("zil, kafe: saklanan haber eskiyince yazma yarışını kaybeden zil defteri ikinci kez yürümez; giden e-posta yürür", async () => {
    const { defterAzKalanBell } = await import("../src/server/bell/az-kalan");
    const { loadAzKalanDigest } = await import("../src/server/notify/az-kalan-digest");
    await oturum(kisi.ana, "tuzla");
    await esikYaz("tuzla", malzeme.cekirdek, 6000);
    const an = Date.now();
    await defterAzKalanBell("tr", db, new Date(an));
    /** İlk yazmasından hemen önce `rakip` çalışan veritabanı */
    const yarisan = (rakip: () => Promise<unknown>) => {
      let bitti = false;
      return new Proxy(db, {
        get(hedef, ad) {
          const deger = Reflect.get(hedef, ad) as unknown;
          if (ad !== "update" || bitti) return typeof deger === "function" ? deger.bind(hedef) : deger;
          return (tablo: typeof s.integrationState) => ({
            set: (v: Partial<typeof s.integrationState.$inferInsert>) => ({
              where: (kosul: ReturnType<typeof sql>) => ({
                returning: async () => {
                  bitti = true;
                  await rakip();
                  return db.update(tablo).set(v).where(kosul).returning({ key: tablo.key });
                },
              }),
            }),
          });
        },
      }) as DB;
    };
    // Rakip bu zilden 50 ms sonra başladı ve önce yazdı. Araya doğrudan yazılan eşik, defterin yeniden okunup okunmadığını gösterir
    const rakip = async () => {
      await defterAzKalanBell("tr", db, new Date(an + 11 * 60_000 + 50));
      await esikKaydi("tuzla", malzeme.sut, 6000);
    };
    const [r] = await defterAzKalanBell("tr", yarisan(rakip), new Date(an + 11 * 60_000));
    assert.match(r.title, /^1 malzeme/, "rakibin yazdığı haber söylenir");
    // Stok yazıldıysa saklanan haber yoktur: yeniden okunur
    const [y] = await defterAzKalanBell("tr", yarisan(() => haberiDusur("tuzla")), new Date(an + 22 * 60_000));
    assert.match(y.title, /^2 malzeme/);
    // Giden e-posta saklananı kullanmaz
    await db.delete(s.stockThresholds).where(eq(s.stockThresholds.ingredientId, malzeme.sut));
    const e = await loadAzKalanDigest({ scope: "tuzla", preview: false }, yarisan(async () => {
      await defterAzKalanBell("tr", db, new Date(an + 33 * 60_000));
      await esikKaydi("tuzla", malzeme.sut, 6000);
    }), new Date(an + 33 * 60_000));
    assert.match(e!.box.lines[0].strong!, /2 malzeme/);
    await esikleriSil();
  });

  /** Sabah e-postasının kutusu (yalnız bu kaynak); `gonder`: gönderilmiş gibi günlüğe yazar */
  const kutu = async (o: { scope?: string; dil?: "tr" | "en"; gonder?: boolean; now?: Date } = {}) => {
    const { loadAzKalanDigest } = await import("../src/server/notify/az-kalan-digest");
    const r = await loadAzKalanDigest({ scope: o.scope, dil: o.dil, preview: false }, db, o.now);
    if (r && o.gonder) await db.insert(s.notificationLog).values(r.logKeys.map((key) => ({ key, recipients: "x" })));
    return r;
  };

  test("sabah e-postası: şube başına bir satır, yaşıyla; gönderilen haber ertesi sabah yinelenmez, yeni ürün azalınca yalnız o şube", async () => {
    await esikleriSil();
    await esikYaz("tuzla", malzeme.cekirdek, 6000);
    const an = await ozet({ havlu: 1, perde: 50 });
    const ilk = await kutu({ dil: "en" });
    assert.ok(ilk, "haber var");
    assert.deepEqual(ilk.box.lines.map((l) => l.strong), ["Tuzla · 1 ingredient is low or out", "Nairobi · 1 item is running low"]);
    assert.match(ilk.box.lines[1].text, /^Sample Towel\. As of the till’s summary of 14 Dec, 21:\d\d\.$/);
    assert.ok(ilk.box.lines[1].text.includes(`21:${String(an.getUTCMinutes()).padStart(2, "0")}`), "özetin anı");
    assert.doesNotMatch(JSON.stringify(ilk.box), /miktar|esik|KES|₺/);
    // Şubeye bağlı adres yalnız kendi şubesininkini alır
    assert.deepEqual((await kutu({ scope: "nairobi" }))!.logKeys, [ilk.logKeys[1]]);
    assert.deepEqual((await kutu({ scope: "tuzla" }))!.logKeys, [ilk.logKeys[0]]);
    assert.equal(await kutu({ scope: "marina" }), null);
    // Yabancı kasanın kendi haberi Türk lirası haberi sayılmaz
    assert.equal(ilk.regroup!.without!(new Set(["nairobi"]))!.lines.length, 1);
    await kutu({ gonder: true });
    assert.equal(await kutu(), null, "gönderildi: yinelenmez");
    await ozet({ havlu: 1, perde: 50 });
    assert.equal(await kutu(), null, "ertesi gün aynı ürün: yinelenmez");
    await ozet({ havlu: 1, perde: 5 });
    const yeni = await kutu();
    assert.deepEqual(yeni!.box.lines.map((l) => l.strong), ["Nairobi · 2 ürün az kaldı"]);
  });

  test("sabah e-postası, mağaza: haberi gitmiş ürün, arada başka ürün azalıp düzeldi diye yeniden gitmez", async () => {
    await esikleriSil();
    await ozet({ havlu: 1, perde: 50 });
    await kutu({ gonder: true });
    await ozet({ havlu: 1, perde: 5 });
    assert.equal((await zilSatirlari(kisi.mudur)).length, 1, "arada zilde görüldü");
    await ozet({ havlu: 1, perde: 50 });
    assert.equal(await kutu(), null);
    // Düzelip yeniden azalan ürün yeniden gider
    await ozet({ havlu: 40, perde: 50 });
    await ozet({ havlu: 2, perde: 50 });
    assert.deepEqual((await kutu({ gonder: true }))!.box.lines.map((l) => l.strong), ["Nairobi · 1 ürün az kaldı"]);
  });

  test("sabah e-postası, kafe: gün içinde dolup yeniden azalan malzeme ertesi sabah yeniden haberdir; yetmeyen giriş ve süren azalma değildir", async () => {
    await oturum(kisi.ana);
    await esikleriSil();
    await esikYaz("tuzla", malzeme.cekirdek, 2000);
    const sabah = (gun: number) => new Date(Date.UTC(2026, 11, gun, 5));
    const hareket = (gun: number, qty: number) => db.insert(s.stockEntries).values({ branchId: "tuzla", date: `2026-12-${String(gun).padStart(2, "0")}`, kind: qty > 0 ? ("giris" as const) : ("duzeltme" as const), ingredientId: malzeme.cekirdek, qty, enteredQty: qty / 1000, enteredUnit: "KG", factor: 1000, source: "panel" as const, createdByName: "test" });
    const haber = async (gun: number) => (await kutu({ scope: "tuzla", gonder: true, now: sabah(gun) }))?.box.lines.length ?? 0;
    assert.equal(await haber(9), 0, "5 KG var");
    await hareket(9, -4000);
    assert.equal(await haber(10), 1, "azaldı");
    // 10'unda mal geldi ve aynı gün satıldı: 11'inde yine az
    await hareket(10, 9000);
    await hareket(10, -8500);
    assert.equal(await haber(11), 1, "dolup yeniden azaldı");
    await hareket(11, -100);
    assert.equal(await haber(12), 0, "azalma sürüyor");
    // Eşiğin üstüne çıkarmayan giriş düzelme değildir; gün kapanmadan görülmüş azalmada da
    await hareket(12, 300);
    await hareket(12, -200);
    assert.equal(await haber(13), 0);
    await hareket(13, 4000);
    await hareket(13, -3700);
    const gece = new Date(Date.UTC(2026, 11, 13, 18));
    assert.equal((await kutu({ scope: "tuzla", gonder: true, now: gece }))?.box.lines.length, 1, "13'ünde dolup azaldı, o gece görüldü");
    await hareket(14, 100);
    assert.equal(await haber(15), 0, "ertesi gün yetmeyen giriş");
    await db.delete(s.stockEntries);
    await esikleriSil();
  });

  test("sabah e-postası: az kalan yokken kutu yok; gövde kutusuzla bayt bayt aynı", async () => {
    await esikleriSil();
    await ozet({ havlu: 40, perde: 50 });
    assert.equal(await kutu(), null);
    const { loadDigestExtras } = await import("../src/server/notify/digest-extras");
    const { renderDigest } = await import("../src/server/notify/digest-template");
    const ekler = await loadDigestExtras("2026-12-15", { preview: true });
    assert.equal("azKalan" in ekler.extras && ekler.extras.azKalan != null, false);
    const govde = (e: Parameters<typeof renderDigest>[5]) => JSON.stringify(renderDigest([], "2026-12-15", null, null, null, e));
    assert.equal(govde(ekler.extras), govde({ ...ekler.extras, azKalan: undefined }));
  });

  test("zil: tamamlanmayı bekleyen depo transferi yalnız okutması varsa ve İç depolar açıkken; personelde yok", async () => {
    const transferler = async (k: Kisi) => {
      await oturum(k);
      const { loadPanelNotifications } = await import("../src/server/actions/notifications");
      return (await loadPanelNotifications()).filter((r) => r.id.startsWith("magaza-transfer-")).map((r) => [r.title, r.href]);
    };
    const [depo] = await db.insert(s.magazaDepolari).values({ branchId: "nairobi", ad: "Back room" }).returning({ id: s.magazaDepolari.id });
    const [belge] = await db.insert(s.magazaStokBelgeleri).values({ branchId: "nairobi", tur: "transfer", durum: "taslak", surum: 90_001, hedefDepoId: depo.id }).returning({ id: s.magazaStokBelgeleri.id });
    const ozellik = (features: string[]) => db.update(s.branches).set({ features }).where(eq(s.branches.id, "nairobi"));
    await ozellik([...STOKLU, "icdepo"]);
    assert.deepEqual(await transferler(kisi.mudur), [], "boş taslak sayılmaz");
    await db.insert(s.magazaStokOkutmalari).values({ id: randomUUID(), belgeId: belge.id, urunId: urun.havlu, adet: 1, cihaz: "ornek-cihaz-0001", zaman: new Date(), istemciZamani: new Date() });
    for (const k of [kisi.mudur, kisi.ana]) assert.deepEqual(await transferler(k), [["1 stock transfer waiting to be completed · Nairobi", `/panel/magaza/depo-transferi/${belge.id}?sube=nairobi`]], k.name);
    assert.deepEqual(await transferler(kisi.personel), []);
    await ozellik(STOKLU);
    assert.deepEqual(await transferler(kisi.mudur), [], "özellik kapalı: ekranı da kapalı");
  });

  test("asistanın listesi: aynı ürünler, en azdan çoğa, özetin anıyla; özeti olmayan mağazada an yok", async () => {
    const { magazaAzListesi } = await import("../src/server/perakende/az-kalan-haberi");
    const an = await ozet({ havlu: 2, perde: 9, tabak: 1, kase: 0 });
    assert.deepEqual(await magazaAzListesi(db, "nairobi"), { an: an.toISOString(), urunler: [{ ad: "Sample Towel", kalan: 2, esik: 3 }, { ad: "Sample Curtain", kalan: 9, esik: 10 }] });
    assert.deepEqual(await magazaAzListesi(db, "stoksuz"), { an: null, urunler: [] });
  });
});
