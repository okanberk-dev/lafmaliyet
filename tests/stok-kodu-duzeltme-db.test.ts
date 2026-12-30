// Sondaki nokta, gerçek Postgres'te (docs/PERAKENDE-KATALOG.md §10.15 ve §10.17):
// - içe aktarma: kayıtlı kodu noktalı ürün, noktasız kodlu dosyayla güncellenir; ikinci ürün açılmaz, kayıtlı kod değişmez;
//   iki yazım iki ayrı üründeyse satır uygulanmaz;
// - düzeltme betiği kendi sürecinde: kuru çalışma hiçbir şey yazmaz; özetsiz ya da eski özetle yazmaz; uygulama yalnız kodu,
//   sürümü ve geçmişi yazar, çakışana ve arşive dokunmaz; kasaya giden listede ürün, kimlik ve fiyat aynı, yalnız stok kodu
//   değişir ve menü işareti oynar; geri alma listesi eski kodları geri koyar; kafe ve başka mağaza değişmez.
//
// STOK_KODU_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-kodu-duzeltme-db.test.ts
//
// Kodlar, barkodlar, adlar ve mağazalar uydurmadır.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import ExcelJS from "exceljs";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { gs1SaglamaHanesi } from "../src/lib/perakende/katalog";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.STOK_KODU_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_kodu_${process.pid}`;
const U = s.perakendeUrunler;
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim"] };
const ean = (govde: string) => govde + gs1SaglamaHanesi(govde);

describe("sondaki nokta, veritabanında", { skip: !SERVER_URL && "STOK_KODU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let ice: typeof import("../src/server/perakende/ice-aktarma");
  let menu: typeof import("../src/server/asilpos/menu");
  let kisi: import("../src/server/perakende/katalog").KatalogKisisi;
  let url: string;
  let dizin: string;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const adres = new URL(SERVER_URL!);
    adres.pathname = `/${DB_NAME}`;
    url = adres.href;
    dizin = mkdtempSync(join(tmpdir(), "stok-kodu-"));
    Object.assign(process.env, { DATABASE_URL: url, AUTH_SECRET: "stok-kodu-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => ({ get: () => undefined, set: () => {} }), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "kisumu", name: "Kisumu", sortOrder: 10, ...MAGAZA },
      { id: "nakuru", name: "Nakuru", sortOrder: 11, ...MAGAZA },
    ]);
    const [k] = await db.insert(s.users).values({ name: "Deneme", email: "deneme@ornek.com", role: "admin", passwordHash: "x" }).returning({ id: s.users.id });
    kisi = { id: k.id, name: "Deneme", role: "admin", branchId: null };
    ice = await import("../src/server/perakende/ice-aktarma");
    menu = await import("../src/server/asilpos/menu");
    const urun = (branchId: string, ad: string, sku: string, o: Partial<typeof U.$inferInsert> = {}) => ({ branchId, ad, sku, fiyat: 500_00, vergiKodu: "B", olusturanId: kisi.id, ...o });
    await db.insert(U).values([
      urun("kisumu", "Havlu", "9XTST0001015.", { barkod: ean("400000000501") }),
      urun("kisumu", "Tabak", "9XTST0002106."),
      urun("kisumu", "Kupa", "9XTST0003001", { barkod: ean("400000000503") }),
      urun("kisumu", "Yastık noktalı", "9XTST0004001."),
      urun("kisumu", "Yastık noktasız", "9XTST0004001"),
      urun("kisumu", "Eski saat", "9XTST0005001.", { arsivlendiAt: new Date("2026-01-01T00:00:00Z") }),
      urun("kisumu", "Fiyatsız", "9XTST0006001.", { fiyat: 0 }),
      urun("nakuru", "Başka mağaza", "9XTST0001015."),
    ]);
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    if (dizin) rmSync(dizin, { recursive: true, force: true });
  });

  const katalog = async (sube = "kisumu") => (await db.select().from(U).where(eq(U.branchId, sube)).orderBy(asc(U.id))).map((r) => r);
  const kodlar = async (sube = "kisumu") => (await katalog(sube)).map((r) => [r.ad, r.sku, r.rev]);
  const isaret = async (sube: string) => ((await db.select({ v: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, `pos_menu:${sube}`)))[0]?.v as { n?: number } | undefined)?.n ?? 0;
  const dosya = async (satirlar: unknown[][]) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Products");
    for (const r of [["SKU", "Barcode", "Name", "Price", "Category"], ...satirlar]) ws.addRow(r);
    return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  };
  /** Betiği kendi sürecinde, belgedeki komutla çalıştırır */
  const betik = (...args: string[]) =>
    new Promise<{ kod: number; cikti: string }>((ok) => {
      const env = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", DATABASE_URL: url, ASILPOS_CLOUD_URL: "https://127.0.0.1:9" } as unknown as NodeJS.ProcessEnv;
      execFile(process.execPath, ["--import", "tsx", "scripts/stok-kodu-noktasi.ts", ...args], { env, timeout: 60_000 }, (e, out, err) => ok({ kod: e ? Number((e as { code?: number }).code ?? 1) : 0, cikti: `${out}${err}` }));
    });

  /** Temizliğin değiştirebileceği üç alan dışında satırın tamamı */
  const kodsuz = (x: object) => Object.fromEntries(Object.entries(x).filter(([alan]) => !["sku", "rev", "updatedAt"].includes(alan)));

  test("1. içe aktarma: noktasız kodlu dosya noktalı kayıtlı ürünü günceller; ürün sayısı, kod ve kasadaki kimlik aynı", async () => {
    const once = await katalog();
    const menuOnce = await menu.loadPosMenuContent(db, "kisumu", new Date());
    const bayt = await dosya([
      ["9XTST0001015", null, "Havlu", 650, "Bath"],
      ["9XTST0002106", null, "Tabak", 500, null],
      ["9XTST0004001", null, "Hangisi", 700, null],
      ["9XTST0009001.", "K0012345678", "Yeni", 300, null],
    ]);
    const on = await ice.iceAktarmaOnizle(kisi, "kisumu", { ad: "yeni.xlsx", bayt }, db);
    assert.ok(on.tur === "onizleme", "önizleme");
    assert.deepEqual([on.sayilar.satir, on.sayilar.yeni, on.sayilar.guncel, on.sayilar.degismeyen, on.sayilar.hatali], [4, 1, 1, 1, 1]);
    assert.deepEqual(on.hatalar.map((x) => [x.satir, x.kod]), [[4, "stok_kodu_iki_urunde"]]);
    assert.deepEqual(on.uyarilar.map((x) => [x.satir, x.kod]), [[5, "barkod_rakam_degil"]]);
    assert.deepEqual(on.dosyaNotlari.map((x) => [x.kod, x.param?.sayi]), [
      ["nokta_temizlendi", 1],
      ["nokta_kayitli", 2],
    ]);
    assert.deepEqual(on.gruplar?.isaret, { tekrar: 0, barkod: 1, fiyatsiz: 0, kategorisiz: 2 }, "4. satırın ürünü belli değil: kategorisiz sayılmaz");
    // Yeniden açılan taslak aynı grupları gösterir (rapordan)
    assert.deepEqual((await ice.iceAktarmaGetir(kisi, "kisumu", on.aktarmaId, db))?.gruplar, on.gruplar);
    await ice.iceAktarmaUygula(kisi, "kisumu", on.aktarmaId, on.planOzeti, db);
    const sonra = await katalog();
    assert.equal(sonra.length, once.length + 1, "yalnız gerçekten yeni ürün eklendi");
    assert.deepEqual([sonra[0].id, sonra[0].sku, sonra[0].fiyat], [once[0].id, "9XTST0001015.", 650_00]);
    assert.deepEqual([sonra.at(-1)!.sku, sonra.at(-1)!.barkod], ["9XTST0009001", "K0012345678"], "yeni ürün noktasız");
    const menuSonra = await menu.loadPosMenuContent(db, "kisumu", new Date());
    const idler = (m: typeof menuOnce) => m.items.map((i) => i.id);
    assert.deepEqual(idler(menuSonra).slice(0, menuOnce.items.length), idler(menuOnce), "kasadaki ürünlerin kimliği aynı");
  });

  test("2. aynı dosya ikinci kez: 0 işlem; müdür dışındaki mağaza ve kafe etkilenmedi", async () => {
    const bayt = await dosya([["9XTST0001015.", null, "Havlu", 650, "Bath"], ["9XTST0009001", "K0012345678", "Yeni", 300, null]]);
    const on = await ice.iceAktarmaOnizle(kisi, "kisumu", { ad: "ikinci.xlsx", bayt }, db);
    assert.ok(on.tur === "onizleme", "önizleme");
    assert.deepEqual([on.sayilar.yeni, on.sayilar.guncel, on.sayilar.degismeyen], [0, 0, 2]);
    assert.deepEqual(await kodlar("nakuru"), [["Başka mağaza", "9XTST0001015.", 1]]);
  });

  let ozet = "";
  let onceKodlar: unknown;

  test("3. betik, kuru çalışma: sayıları, çakışanı ve kasaya gidenleri söyler; hiçbir şey yazmaz; kafe reddedilir", async () => {
    onceKodlar = await kodlar();
    const gecmis = await db.$count(s.activityLog);
    const n = await isaret("kisumu");
    const r = await betik("--sube", "kisumu");
    assert.equal(r.kod, 0, r.cikti);
    assert.match(r.cikti, /kuru çalışma \(yazmaz\)/);
    assert.match(r.cikti, /Temizlenecek stok kodu: 3 \(2 ürün kasaya gidiyor/, "Fiyatsız kasaya gitmez");
    assert.match(r.cikti, /Çakışan, dokunulmayacak: 1\n/);
    assert.match(r.cikti, /Yastık noktalı: 9XTST0004001\.; aynı kod başka üründe: #\d+ Yastık noktasız \(9XTST0004001\)/);
    assert.match(r.cikti, /Arşivde nokta ile biten, dokunulmayacak: 1/);
    assert.ok(!r.cikti.includes(new URL(url).password + "@"), "parola yazılmaz");
    ozet = /Planın özeti: ([0-9a-f]{64})/.exec(r.cikti)![1];
    assert.deepEqual(await kodlar(), onceKodlar);
    assert.equal(await db.$count(s.activityLog), gecmis);
    assert.equal(await isaret("kisumu"), n);
    const kafe = await betik("--sube", "tuzla");
    assert.equal(kafe.kod, 1);
    assert.match(kafe.cikti, /mağaza değil/);
    const kafeListesi = join(dizin, "kafe.json");
    writeFileSync(kafeListesi, JSON.stringify({ sube: "tuzla", satirlar: [{ id: 1, eski: "9XTST0001015.", yeni: "9XTST0001015" }] }));
    const kafeGeri = await betik("--geri-al", kafeListesi, "--uygula");
    assert.equal(kafeGeri.kod, 1, "geri alma da kafeyi reddeder");
    assert.doesNotMatch(kafeGeri.cikti, /Geri kondu/);
  });

  test("4. betik: katalog kuru çalışmadan sonra değiştiyse yazmaz, liste dosyası da açmaz", async () => {
    await db.update(U).set({ rev: sql`${U.rev} + 1` }).where(and(eq(U.branchId, "kisumu"), eq(U.ad, "Tabak")));
    const liste = join(dizin, "bayat.json");
    const r = await betik("--sube", "kisumu", "--uygula", ozet, "--liste", liste);
    assert.equal(r.kod, 1);
    assert.match(r.cikti, /Katalog kuru çalışmadan sonra değişti/);
    assert.ok(!existsSync(liste), "liste yok");
    ozet = /Planın özeti: ([0-9a-f]{64})/.exec((await betik("--sube", "kisumu")).cikti)![1];
  });

  test("5. betik: ürün kilitliyken yazmadığını söyler ve kendi açtığı liste dosyasını bırakmaz; var olan listenin üstüne yazmaz", async () => {
    const once = await kodlar();
    const liste = join(dizin, "geri.json");
    let birak = () => {};
    const kilit = new Promise<void>((ok) => (birak = ok));
    let kilitlendi = () => {};
    const hazir = new Promise<void>((ok) => (kilitlendi = ok));
    const islem = db.transaction(async (tx) => {
      await tx.select({ id: U.id }).from(U).where(and(eq(U.branchId, "kisumu"), eq(U.ad, "Tabak"))).for("update");
      kilitlendi();
      await kilit;
    });
    await hazir;
    const r = await betik("--sube", "kisumu", "--uygula", ozet, "--liste", liste).finally(birak);
    await islem;
    assert.equal(r.kod, 1);
    assert.match(r.cikti, /Hiçbir şey yazılmadı.*yeniden deneyin/);
    assert.doesNotMatch(r.cikti, /Failed query|select /, "ham sorgu yazılmaz");
    assert.ok(!existsSync(liste), "liste kalmaz: aynı komut yeniden çalışır");
    assert.deepEqual(await kodlar(), once);

    const baska = join(dizin, "baska.json");
    writeFileSync(baska, "başka çalışmanın listesi");
    const v = await betik("--sube", "kisumu", "--uygula", ozet, "--liste", baska);
    assert.equal(v.kod, 1);
    assert.match(v.cikti, /baska\.json zaten var.*Hiçbir şey yazılmadı/);
    assert.doesNotMatch(v.cikti, /EEXIST/);
    assert.equal(readFileSync(baska, "utf8"), "başka çalışmanın listesi");
    assert.deepEqual(await kodlar(), once);
  });

  test("6. betik: sebebi bilinmeyen hatada liste durur, sonucun nasıl anlaşılacağı yazılır", async () => {
    const once = await kodlar();
    await db.execute(sql`create function deneme_hata() returns trigger language plpgsql as $$ begin raise exception 'deneme arizasi'; end $$`);
    await db.execute(sql`create trigger deneme_hata before insert on activity_log for each row when (new.user_name = 'Komut satırı') execute function deneme_hata()`);
    const liste = join(dizin, "belirsiz.json");
    const r = await betik("--sube", "kisumu", "--uygula", ozet, "--liste", liste).finally(async () => {
      await db.execute(sql`drop trigger deneme_hata on activity_log`);
      await db.execute(sql`drop function deneme_hata()`);
    });
    assert.equal(r.kod, 1);
    assert.match(r.cikti, /deneme arizasi/);
    assert.match(r.cikti, /kuru çalıştırın/);
    assert.doesNotMatch(r.cikti, /insert into|params:/, "ham sorgu yazılmaz");
    assert.equal((JSON.parse(readFileSync(liste, "utf8")) as { satirlar: unknown[] }).satirlar.length, 3, "liste durur");
    assert.deepEqual(await kodlar(), once);
  });

  test("7. betik, uygulama: yalnız kod, sürüm ve geçmiş yazılır; kasada ürün, kimlik ve fiyat aynı; liste geri alır", async () => {
    const once = await katalog();
    const menuOnce = await menu.loadPosMenuContent(db, "kisumu", new Date());
    const [n, nakuruN, tuzlaN] = [await isaret("kisumu"), await isaret("nakuru"), await isaret("tuzla")];
    const liste = join(dizin, "geri.json");
    const r = await betik("--sube", "kisumu", "--uygula", ozet, "--liste", liste);
    assert.equal(r.kod, 0, r.cikti);
    assert.match(r.cikti, /✓ Temizlendi: 3 stok kodu/);
    const sonra = await katalog();
    const degisen = new Map(once.filter((x) => ["Havlu", "Tabak", "Fiyatsız"].includes(x.ad)).map((x) => [x.id, x.sku!.slice(0, -1)]));
    assert.equal(degisen.size, 3);
    for (const [i, x] of once.entries()) {
      assert.deepEqual(kodsuz(sonra[i]), kodsuz(x), `${x.ad}: başka alan değişmez`);
      assert.deepEqual([sonra[i].sku, sonra[i].rev], degisen.has(x.id) ? [degisen.get(x.id), x.rev + 1] : [x.sku, x.rev], x.ad);
    }
    // Kasaya giden liste: aynı ürünler, aynı fiyatlar; yalnız stok kodu (sürüm ve an onunla)
    const menuSonra = await menu.loadPosMenuContent(db, "kisumu", new Date());
    assert.deepEqual(menuSonra.items.map(kodsuz), menuOnce.items.map(kodsuz));
    assert.deepEqual(menuSonra.categories, menuOnce.categories);
    assert.equal(menuSonra.items.filter((x, i) => x.sku !== menuOnce.items[i].sku).length, 2);
    assert.deepEqual([await isaret("kisumu"), await isaret("nakuru"), await isaret("tuzla")], [n + 1, nakuruN, tuzlaN], "yalnız bu mağazanın işareti");
    // Geçmiş: ürün başına ve özet
    const g = await db.select().from(s.perakendeUrunGecmisi).where(eq(s.perakendeUrunGecmisi.kisiAdi, "Komut satırı"));
    assert.deepEqual(g.map((x) => [x.tur, x.degisim, x.toplu]), Array(3).fill(["guncellendi", { alanlar: ["sku"] }, true]));
    const a = (await db.select().from(s.activityLog).where(eq(s.activityLog.userName, "Komut satırı")).orderBy(asc(s.activityLog.id))).map((x) => [x.action, x.detail]);
    assert.equal(a.length, 4);
    assert.match(a[0][1]!, /stok kodu 9XTST0001015\. → 9XTST0001015/);
    assert.deepEqual(a[3], ["Stok kodlarının sonundaki nokta temizlendi (komut satırı)", "3 ürün"]);
    assert.deepEqual((JSON.parse(readFileSync(liste, "utf8")) as { satirlar: unknown[] }).satirlar.length, 3);
    // İkinci uygulama yazmaz; var olan listenin üstüne yazılmaz
    assert.equal((await betik("--sube", "kisumu", "--uygula", ozet, "--liste", join(dizin, "ikinci.json"))).kod, 1);

    // Geri alma: arada elle değişen kod atlanır
    await db.update(U).set({ sku: "9XTST0002999", rev: sql`${U.rev} + 1` }).where(and(eq(U.branchId, "kisumu"), eq(U.ad, "Tabak")));
    const kuru = await betik("--geri-al", liste);
    assert.match(kuru.cikti, /3 stok kodunun noktası geri konur\. Kuru çalışma/);
    assert.equal((await katalog()).find((x) => x.ad === "Havlu")!.sku, "9XTST0001015", "kuru çalışma yazmaz");
    const geri = await betik("--geri-al", liste, "--uygula");
    assert.equal(geri.kod, 0, geri.cikti);
    assert.match(geri.cikti, /Geri kondu: 2 stok kodu\. Sonradan değiştiği için atlanan: 1/);
    const son = new Map((await katalog()).map((x) => [x.ad, x.sku]));
    assert.deepEqual([son.get("Havlu"), son.get("Tabak"), son.get("Fiyatsız")], ["9XTST0001015.", "9XTST0002999", "9XTST0006001."]);
    assert.deepEqual(await kodlar("nakuru"), [["Başka mağaza", "9XTST0001015.", 1]], "başka mağaza değişmedi");
  });
});
