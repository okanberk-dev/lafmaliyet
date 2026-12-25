// Azalan ürün haberi gerçek Postgres'te (docs/MAGAZA-STOK.md › Az kalan haberi): kasanın özeti gerçek yolundan yazılır
// (src/server/perakende/stok-kasa.ts kasaOzetiYaz), haber Bugün'ün mağaza kartında, zilde, sabah e-postasında ve asistanda okunur.
// Kişiler: yönetici, Nairobi müdürü ve personeli, Tuzla (kafe) müdürü. Bütün adlar uydurma.
// - Sayı Stok özeti'nin az kalan süzgecininki: eşiği 0 olan ürün, sıfır ve eksi stok sayılmaz; deneme özeti haber olmaz.
// - Şube başına tek satır; aynı durumda aynı kimlik, yeni ürün azalınca ve düzelen yeniden azalınca yeni kimlik.
// - Personel (kör sayım) hiçbir yerde sayı görmez, onun için özete sorgu gitmez; stoğu kapalı şube ve kafe de sorgusuz.
//
// AZ_KALAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/az-kalan-haberi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { azKalanKey } from "../src/lib/az-kalan-haberi";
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
  const esikYaz = (branchId: string, ingredientId: number, qty: number) => db.insert(s.stockThresholds).values({ branchId, ingredientId, qty, updatedByName: "test" }).onConflictDoUpdate({ target: [s.stockThresholds.branchId, s.stockThresholds.ingredientId], set: { qty } });
  const ozetSorgusu = () => gunluk.filter((q) => /magaza_stok_ozetleri|perakende_urunler/.test(q));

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
    // Sabah işi kaydı ilerletir; kimlik aynı kalır, yeni malzeme azalınca değişir
    const { defterAzHaberiIsle } = await import("../src/server/data/defter-az-kalan");
    await defterAzHaberiIsle(db);
    assert.deepEqual((await kafe(kisi.ana)).map((x) => x.id), [r.id]);
    const [kayit] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, azKalanKey("tuzla")));
    assert.deepEqual((kayit.value as { azlar: number[] }).azlar, [malzeme.cekirdek]);
    await esikYaz("tuzla", malzeme.sut, 6000);
    const [iki] = await kafe(kisi.ana);
    assert.notEqual(iki.id, r.id);
    assert.match(iki.title, /^2 malzeme/);
    await db.delete(s.stockThresholds);
    await defterAzHaberiIsle(db);
    assert.deepEqual(await kafe(kisi.ana), [], "eşikler kalktı");
    await esikYaz("tuzla", malzeme.cekirdek, 6000);
    assert.notEqual((await kafe(kisi.ana))[0].id, r.id, "düzelip yeniden azaldı: yeni haber");
  });

  /** Sabah e-postasının kutusu (yalnız bu kaynak); `gonder`: gönderilmiş gibi günlüğe yazar */
  const kutu = async (o: { scope?: string; dil?: "tr" | "en"; gonder?: boolean } = {}) => {
    const { loadAzKalanDigest } = await import("../src/server/notify/az-kalan-digest");
    const r = await loadAzKalanDigest({ scope: o.scope, dil: o.dil }, db);
    if (r && o.gonder) await db.insert(s.notificationLog).values(r.logKeys.map((key) => ({ key, recipients: "x" })));
    return r;
  };

  test("sabah e-postası: şube başına bir satır, yaşıyla; gönderilen haber ertesi sabah yinelenmez, yeni ürün azalınca yalnız o şube", async () => {
    await db.delete(s.stockThresholds);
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

  test("sabah e-postası: az kalan yokken kutu yok; gövde kutusuzla bayt bayt aynı", async () => {
    await db.delete(s.stockThresholds);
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
