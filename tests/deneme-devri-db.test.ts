// Denemenin devri (sözleşme docs/MAGAZA-STOK-SOZLESME.md › Denemenin devri, not docs/MAGAZA-STOK.md › Kasa uçları), gerçek
// Postgres'te, yol işleyicilerinin kendisiyle ve imzalı istekle:
// - `uygulananlar`: yalnız bu şubenin bu kasanın uyguladığı belgeleri, uygulama anına göre, sayfalı; `belge` ile onaylı ve geri
//   çekilmişler de (kimliği bu kasanınki ya da boş); okumak hiçbir şeyi değiştirmez; yanıt ortak örnekle (tests/fixtures/
//   stok-belgesi-panel.json) aynı;
// - `gecis`: belgeler bir kez gerçek olur, sayımların beklenen miktarı ve farkı düzelir; aynı mesaj iki kez, iki istek birden, ters
//   sırayla ve parça parça gelince sonuç aynı; geç gelen `uygulandi` belgeyi denemeye döndürmez; gün silinince belge gerçek olmaz;
//   uygulanmamış deneme sayımları yeni sürümle kasaya döner, araya giren geç okutma sayımın saklanan onayını düşürmez; yalnız en eski açılış sayımı açılış kalır;
//   depo bölümleri tests/devir-bolumleri-db.test.ts'te;
// - sınırlar: başka şubenin ve başka kasanın belgesi, bilinmeyen ürün ve alan, seviye, stoksuz mağaza ve kafe.
//
// DENEME_DEVRI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/deneme-devri-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { asc, eq, gt, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

const SERVER_URL = process.env.DENEME_DEVRI_TEST_DATABASE_URL;
const DB_NAME = `lm_deneme_devri_${process.pid}`;
const ASIL = "asil@ornek.com";
// Uydurma anahtarlar; gerçek değil
const ANAHTAR = (sube: string) => `${sube}-uydurma-kasa-anahtari-0123456789-abcdefgh`;
const KASA = "KASA-nairobi-A1";
const KASA_B = "KASA-nairobi-B2";
const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };
const ORNEK = JSON.parse(readFileSync("tests/fixtures/stok-belgesi-panel.json", "utf8")) as { uygulananlar: Record<string, unknown> & { belgeler: Record<string, unknown>[] }; gecis: Record<string, unknown> };

type Belge = typeof s.magazaStokBelgeleri.$inferSelect;
type Satir = Omit<typeof s.magazaStokBelgeSatirlari.$inferInsert, "belgeId">;
type Yanit = { durum: number; govde: Record<string, unknown> };
const AN = (gun: number, saat = 9) => new Date(Date.UTC(2026, 11, gun, saat)).toISOString();

describe("denemenin devri, veritabanında", { skip: !SERVER_URL && "DENEME_DEVRI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let uc: typeof import("../src/server/asilpos/stok-belgesi");
  let ana: import("../src/server/perakende/stok-belgesi").StokKisisi;
  let kullanici = 0;
  const urun: Record<"bej" | "gri" | "tava" | "mombasa", number> = { bej: 0, gri: 0, tava: 0, mombasa: 0 };
  const yol = {} as Record<"uygulananlar" | "gecis" | "uygulandi" | "sonuc" | "belgeler" | "ozet", { GET?: (r: NextRequest) => Promise<Response>; POST?: (r: NextRequest) => Promise<Response> }>;
  const ADRES: Record<keyof typeof yol, string> = {
    uygulananlar: "/api/panel/pos/stok/uygulananlar",
    gecis: "/api/panel/pos/stok/gecis",
    uygulandi: "/api/panel/pos/stok/belge/uygulandi",
    sonuc: "/api/panel/pos/stok/belge/sonuc",
    belgeler: "/api/panel/pos/stok/belgeler",
    ozet: "/api/panel/pos/stok/ozet",
  };

  const iste = async (ad: keyof typeof yol, o: { sube?: string; imza?: string | false; sorgu?: Record<string, string>; govde?: unknown; ham?: string }): Promise<Yanit> => {
    const sube = o.sube ?? "nairobi";
    const yontem = yol[ad].GET ? "GET" : "POST";
    const u = new URL(`https://ladmin.laffogato.net${ADRES[ad]}`);
    for (const [k, v] of Object.entries(o.sorgu ?? { sube })) u.searchParams.set(k, v);
    const govde = o.ham ?? (o.govde === undefined ? "" : JSON.stringify(o.govde));
    const headers: Record<string, string> = o.imza === false ? {} : signedHeaders(o.imza ?? ANAHTAR(sube), yontem, u, govde, Date.now());
    const sakli = { info: console.info, error: console.error };
    Object.assign(console, { info: () => {}, error: () => {} });
    try {
      const res = await yol[ad][yontem]!(new Request(u.href, { method: yontem, headers, ...(yontem === "POST" ? { body: govde } : {}) }) as unknown as NextRequest);
      assert.equal(res.headers.get("cache-control"), "no-store");
      return { durum: res.status, govde: (await res.json()) as Record<string, unknown> };
    } finally {
      Object.assign(console, sakli);
    }
  };
  const arsiv = (ek: Record<string, string> = {}, sube = "nairobi", kasa = KASA) => iste("uygulananlar", { sube, sorgu: { sube, kasa, v: "4", ...ek } });
  const mesaj = (ek: Record<string, unknown> = {}) => ({ v: 4, sube: "nairobi", kasa: KASA, anahtar: `gecis-${randomUUID()}`, an: AN(20), neden: "deneme_bitti", belgeler: [], duzeltmeler: [], ...ek });
  const gecis = (g: ReturnType<typeof mesaj>, sube = "nairobi") => iste("gecis", { sube, govde: { ...g, sube } });
  const kabul = (r: Yanit, ek: Record<string, unknown> = {}) => {
    const { simdi, ...gerisi } = r.govde;
    assert.deepEqual([r.durum, gerisi], [200, { ok: true, tekrar: false, yok: [], baskaKasa: [], ...ek }]);
    assert.ok(Date.parse(String(simdi)) > 0);
  };

  /** Yalnız bu testin geçici veritabanında */
  const temizle = () => db.execute(sql`truncate magaza_stok_belgeleri cascade`);
  let surum = 1000;
  /** Belgeyi doğrudan yazar (uçların ve eylemlerin yolu aşağıdaki uçtan uca testte) */
  const belge = async (ek: Partial<typeof s.magazaStokBelgeleri.$inferInsert> = {}, satirlar: Satir[] = []): Promise<number> => {
    const tur = ek.tur ?? "sayim";
    const [r] = await db
      .insert(s.magazaStokBelgeleri)
      .values({
        branchId: "nairobi", tur, durum: "uygulandi", surum: ++surum, kasaKimligi: KASA, egitim: true,
        ...(tur === "sayim" ? { kapsam: "tam", sayilmayanlar: "degistirme" as const } : tur === "mal_kabul" ? { kaynakTur: "ithalat", kaynakNo: `C-${surum}` } : { neden: "hasar" }),
        acanId: kullanici, onaylayanAdi: "Wanjiru", acildiAt: new Date(AN(10)), bittiAt: tur === "sayim" ? new Date(AN(10, 10)) : null, onaylandiAt: new Date(AN(10, 11)), uygulandiAt: (ek.durum ?? "uygulandi") === "uygulandi" ? new Date(AN(10, 12)) : null,
        ...ek,
      } as typeof s.magazaStokBelgeleri.$inferInsert)
      .returning({ id: s.magazaStokBelgeleri.id });
    if (satirlar.length) await db.insert(s.magazaStokBelgeSatirlari).values(satirlar.map((x) => ({ ...x, belgeId: r.id })));
    return r.id;
  };
  const oku = async (id: number): Promise<Belge> => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const satirlar = async (id: number) =>
    (await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId))).map((r) => [r.urunId, r.sayilan, r.beklenen, r.fark]);
  const sonGecmis = async () => (await db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(asc(s.activityLog.id))).at(-1)?.id ?? 0;
  const gecmis = async (id: number) => (await db.select({ kim: s.activityLog.userName, action: s.activityLog.action, detail: s.activityLog.detail, sube: s.activityLog.branchId }).from(s.activityLog).where(gt(s.activityLog.id, id)).orderBy(asc(s.activityLog.id)));
  /** Şubenin bütün belge ve satırlarının tam hâli: "hiçbir şey değişmedi" denetimi */
  const fotograf = async () => JSON.stringify([await db.select().from(s.magazaStokBelgeleri).orderBy(asc(s.magazaStokBelgeleri.id)), (await db.execute(sql`select * from magaza_stok_belge_satirlari order by belge_id, urun_id`)) as unknown]);
  const sayimSatirlari = (): Satir[] => [
    { urunId: urun.bej, sayilan: 5, beklenen: 3, fark: 2, hareketGordu: false },
    { urunId: urun.gri, sayilan: 4, beklenen: 4, fark: 0, hareketGordu: false },
  ];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "deneme-devri-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    for (const k of Object.keys(process.env)) if (/SYNC_SECRET/.test(k)) delete process.env[k];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA, features: ["barkod", "varyant"] },
      { id: "nakuru", name: "Nakuru", sortOrder: 7, ...MAGAZA },
    ]);
    [{ id: kullanici }] = await db.insert(s.users).values({ name: "Asıl", email: ASIL, role: "admin", branchId: null, passwordHash: "x" }).returning({ id: s.users.id });
    ana = { id: kullanici, name: "Asıl", role: "admin", branchId: null };
    const k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    uc = await import("../src/server/asilpos/stok-belgesi");
    const yeni = async (sube: string, girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(ana, sube, girdi)).urun.id;
    urun.bej = await yeni("nairobi", { ad: "Duvet Cover Beige", barkod: "8680000000013", sku: "DCB-1", fiyat: 1_990_00 });
    urun.gri = await yeni("nairobi", { ad: "Duvet Cover Grey", barkod: "8680000000020", fiyat: 1_990_00 });
    urun.tava = await yeni("nairobi", { ad: "Frying Pan", barkod: "8680000000051", fiyat: 1_200_00 });
    urun.mombasa = await yeni("mombasa", { ad: "Duvet Cover Beige", barkod: "8680000000013", fiyat: 1_990_00 });
    yol.uygulananlar = await import("../src/app/api/panel/pos/stok/uygulananlar/route");
    yol.gecis = await import("../src/app/api/panel/pos/stok/gecis/route");
    yol.uygulandi = await import("../src/app/api/panel/pos/stok/belge/uygulandi/route");
    yol.sonuc = await import("../src/app/api/panel/pos/stok/belge/sonuc/route");
    yol.belgeler = await import("../src/app/api/panel/pos/stok/belgeler/route");
    yol.ozet = await import("../src/app/api/panel/pos/stok/ozet/route");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const id of ["nairobi", "mombasa", "kisumu", "nakuru", "tuzla"]) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: ANAHTAR(id) }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    uc.stokBelgeLimiter.reset();
    await temizle();
  });

  test("uçtan uca: denemede sayılan ve uygulanan sayım ile mal kabul gerçek olur; mesaj yeniden gelince hiçbir şey değişmez, ikinci satır düşmez", async () => {
    const sayim = await b.belgeAc(ana, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    const okut = (id: number, barkod: string, adet: number) =>
      b.okutmalariYaz(ana, id, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), barkod, urunId: null, adet, zaman: new Date().toISOString() }] }, db);
    await okut(sayim.id, "8680000000013", 5);
    const bit = await b.sayimiBitir(ana, sayim.id, db);
    const ortak = { v: 3, sube: "nairobi", kasa: KASA, egitim: true };
    assert.equal((await iste("sonuc", { govde: { ...ortak, anahtar: "sonuc-0001", belge: sayim.id, surum: bit.surum, satirlar: [[urun.bej, 3, 2, 0]], sayilmayanlar: [[urun.tava, 1]] } })).durum, 200);
    await b.sayimiOnayla(ana, sayim.id, await bakilmisOnay(b, ana, sayim.id, "sifirla", db), db);
    const mk = await b.belgeAc(ana, "nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-301" }, db);
    await okut(mk.id, "8680000000020", 6);
    await b.belgeyiTamamla(ana, mk.id, db);
    const uyg = async (id: number, anahtar: string, uygulanan: number[][]) => ({ ...ortak, anahtar, belge: id, surum: (await oku(id)).surum, an: new Date(Date.now() - 60_000).toISOString(), uygulanan });
    const uygSayim = await uyg(sayim.id, "uyg-sayim-1", [[urun.bej, 2], [urun.tava, -1]]);
    assert.equal((await iste("uygulandi", { govde: uygSayim })).durum, 200);
    assert.equal((await iste("uygulandi", { govde: await uyg(mk.id, "uyg-kabul-1", [[urun.gri, 6]]) })).durum, 200);
    const eski = await oku(sayim.id);
    assert.deepEqual([eski.durum, eski.egitim, eski.gercekOlduAt], ["uygulandi", true, null]);

    // Kasa arşivi okur: sayım ve mal kabul, uygulama bilgisiyle
    const a = await arsiv();
    assert.deepEqual((a.govde.belgeler as { id: number; egitim: boolean; durum: string }[]).map((x) => [x.id, x.durum, x.egitim]), [[sayim.id, "uygulandi", true], [mk.id, "uygulandi", true]]);

    // Deneme satışları silindi: sayımda bej için bir satış vardı, beklenen 3 değil 4
    const ilk = await sonGecmis();
    const g = mesaj({
      an: new Date().toISOString(),
      belgeler: [[sayim.id, eski.uygulandiAt!.toISOString(), []], [mk.id, (await oku(mk.id)).uygulandiAt!.toISOString(), []]],
      duzeltmeler: [[sayim.id, urun.bej, 4, 1], [sayim.id, urun.gri, 2, -2]],
    });
    kabul(await gecis(g));
    for (const id of [sayim.id, mk.id]) {
      const r = await oku(id);
      assert.deepEqual([r.durum, r.egitim, r.gercekOlduAt?.toISOString(), r.surum], ["uygulandi", false, g.an, id === sayim.id ? eski.surum : r.surum]);
    }
    assert.deepEqual(await satirlar(sayim.id), [[urun.bej, 5, 4, 1], [urun.gri, 0, 2, -2], [urun.tava, 0, 1, -1]], "düzeltildi; satırı olmayan ürün sayılmamış satır oldu");
    const yazilan = await gecmis(ilk);
    assert.deepEqual(yazilan, [{ kim: "AsilPOS", action: "Deneme bitti: stok belgeleri gerçek stok oldu", detail: "2 belge gerçek stok, 2 sayım satırı düzeltildi", sube: "nairobi" }]);
    // Sayfaların okuduğu: artık deneme değil, düzeltilmiş fark
    const sayfa = await b.farkListesi(ana, sayim.id, "nairobi", {}, db);
    assert.deepEqual(sayfa.satirlar.map((x) => [x.urunId, x.beklenen, x.fark]).sort((x, y) => Number(x[0]) - Number(y[0])), [[urun.bej, 4, 1], [urun.gri, 2, -2], [urun.tava, 1, -1]]);
    assert.equal((await b.belgeGetir(ana, mk.id, db)).belge.egitim, false);

    const once = await fotograf();
    kabul(await gecis(g), { tekrar: true });
    // Geç gelen `uygulandi` (aynı ya da başka anahtarla) belgeyi denemeye döndürmez
    assert.equal((await iste("uygulandi", { govde: uygSayim })).govde.tekrar, true);
    assert.equal((await iste("uygulandi", { govde: { ...uygSayim, anahtar: "uyg-sayim-2" } })).govde.tekrar, true);
    assert.equal(await fotograf(), once);
    assert.equal((await gecmis(ilk)).length, 1);
  });

  test("ters sıra, aynı an ve farklı ürünler: ürün başına en yeni an kazanır, hiçbir düzeltme kaybolmaz", async () => {
    const id = await belge({}, sayimSatirlari());
    const eski = mesaj({ an: AN(18), neden: "gun_silindi", duzeltmeler: [[id, urun.bej, 10, -5], [id, urun.gri, 11, -7]] });
    const yeni = mesaj({ an: AN(19), neden: "gun_silindi", duzeltmeler: [[id, urun.bej, 20, -15]] });
    const parca = mesaj({ an: AN(19), neden: "gun_silindi", duzeltmeler: [[id, urun.tava, 30, -30]] });
    const beklenen = [[urun.bej, 5, 20, -15], [urun.gri, 4, 11, -7], [urun.tava, 0, 30, -30]];
    for (const sira of [[yeni, eski, parca], [eski, yeni, parca], [parca, yeni, eski], [parca, eski, yeni]]) {
      await db.delete(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id));
      await db.insert(s.magazaStokBelgeSatirlari).values(sayimSatirlari().map((x) => ({ ...x, belgeId: id })));
      await db.update(s.magazaStokBelgeleri).set({ kasaBildirimleri: {} }).where(eq(s.magazaStokBelgeleri.id, id));
      for (const m of sira) kabul(await gecis(m));
      assert.deepEqual(await satirlar(id), beklenen);
      const once = await fotograf();
      for (const m of [...sira].reverse()) kabul(await gecis(m), { tekrar: true });
      assert.equal(await fotograf(), once);
    }
    const r = await oku(id);
    assert.deepEqual([r.egitim, r.gercekOlduAt, r.kasaBildirimleri.gecis.an], [true, null, AN(19)], "gün silmek denemeyi bitirmez");
  });

  test("gerçek olma ters sırada kaybolmaz ve bir kez olur: önce yeni düzeltme, sonra eski `deneme_bitti`, sonra başka devir", async () => {
    const id = await belge({}, sayimSatirlari());
    kabul(await gecis(mesaj({ an: AN(20), neden: "gun_silindi", duzeltmeler: [[id, urun.bej, 9, -4]] })));
    kabul(await gecis(mesaj({ an: AN(19), belgeler: [[id, AN(10, 12), []]], duzeltmeler: [[id, urun.bej, 7, -2], [id, urun.gri, 6, -2]] })));
    let r = await oku(id);
    assert.deepEqual([r.egitim, r.gercekOlduAt?.toISOString()], [false, AN(19)]);
    assert.deepEqual(await satirlar(id), [[urun.bej, 5, 9, -4], [urun.gri, 4, 6, -2]]);
    const ilk = await sonGecmis();
    kabul(await gecis(mesaj({ an: AN(21), neden: "geri_yukle", belgeler: [[id, AN(10, 12), []]] })));
    r = await oku(id);
    assert.deepEqual([r.egitim, r.gercekOlduAt?.toISOString(), r.uygulandiAt?.toISOString()], [false, AN(19), AN(10, 12)]);
    assert.equal((await gecmis(ilk)).length, 0, "değişen bir şey yoksa işlem geçmişine satır düşmez");
  });

  test("parça parça ve aynı anda: ikisi birden gelen aynı mesajın biri `tekrar` alır; parçaların hepsi yazılır", async () => {
    const a = await belge({}, sayimSatirlari());
    const c = await belge({ tur: "mal_kabul" }, [{ urunId: urun.tava, sayilan: 7 }]);
    const ilk = await sonGecmis();
    const bir = mesaj({ belgeler: [[a, AN(10, 12), []]], duzeltmeler: [[a, urun.bej, 8, -3]] });
    const iki = mesaj({ belgeler: [[c, AN(10, 12), []]], duzeltmeler: [[a, urun.gri, 9, -5]] });
    const y = await Promise.all([gecis(bir), gecis(bir), gecis(iki), gecis(iki)]);
    assert.deepEqual(y.map((x) => x.durum), [200, 200, 200, 200]);
    assert.deepEqual([y[0].govde.tekrar, y[1].govde.tekrar].sort(), [false, true]);
    assert.deepEqual([y[2].govde.tekrar, y[3].govde.tekrar].sort(), [false, true]);
    assert.deepEqual(await satirlar(a), [[urun.bej, 5, 8, -3], [urun.gri, 4, 9, -5]]);
    for (const id of [a, c]) assert.deepEqual([(await oku(id)).egitim, (await oku(id)).gercekOlduAt?.toISOString()], [false, AN(20)]);
    assert.equal((await gecmis(ilk)).length, 2);
  });

  test("`uygulandi`'sı ulaşmamış belge: onaylı ve geri çekilmiş belge uygulanmış olur, boş kasa kimliği alınır, sonra gelen `uygulandi` `tekrar`", async () => {
    const onayli = await belge({ tur: "mal_kabul", durum: "onaylandi", egitim: null, kasaKimligi: null }, [{ urunId: urun.bej, sayilan: 2 }, { urunId: urun.tava, sayilan: 3 }]);
    const cekilmis = await belge({ tur: "cikis", durum: "geri_cekildi", egitim: null }, [{ urunId: urun.gri, sayilan: 1 }]);
    const ileri = new Date(Date.now() + 3_600_000).toISOString();
    kabul(await gecis(mesaj({ belgeler: [[onayli, AN(12), [[urun.tava, "hizmet"], [urun.gri, "urun_yok"]]], [cekilmis, ileri, []]] })));
    const r = await oku(onayli);
    assert.deepEqual([r.durum, r.egitim, r.uygulandiAt?.toISOString(), r.gercekOlduAt?.toISOString(), r.kasaKimligi], ["uygulandi", false, AN(12), AN(20), KASA]);
    const c = await oku(cekilmis);
    assert.equal(c.durum, "uygulandi");
    assert.ok(c.uygulandiAt!.getTime() <= Date.now(), "panelin saatinden ileri an şimdiye çekilir");
    const sr = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, onayli)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId));
    assert.deepEqual(sr.map((x) => x.uygulanmadi), [null, "hizmet"]);
    const once = await fotograf();
    const gec = await iste("uygulandi", { govde: { v: 1, sube: "nairobi", kasa: KASA, egitim: true, anahtar: "gec-kalan-1", belge: onayli, surum: r.surum, an: AN(12), uygulanan: [[urun.bej, 2]], uygulanmayan: [[urun.tava, "hizmet"]] } });
    assert.deepEqual([gec.durum, gec.govde.tekrar], [200, true]);
    assert.equal(await fotograf(), once);
  });

  test("`ortak_kod` (seviye 5): `uygulandi` ile de ulaşmamış belgenin devriyle de satıra yazılır, arşivde nedeniyle görünür", async () => {
    const satir = [{ urunId: urun.bej, sayilan: 2 }, { urunId: urun.gri, sayilan: 3 }];
    const ulasan = await belge({ tur: "sayim", durum: "onaylandi", egitim: true }, satir);
    const surum = (await oku(ulasan)).surum;
    const uygulanmayan = [[urun.bej, "ortak_kod"], [urun.gri, "ortak_kod"]] as [number, string][];
    const u = await iste("uygulandi", { govde: { v: 5, sube: "nairobi", kasa: KASA, egitim: true, anahtar: "ortak-kod-1", belge: ulasan, surum, an: AN(12), uygulanan: [], uygulanmayan } });
    assert.deepEqual([u.durum, u.govde.tekrar], [200, false], JSON.stringify(u.govde));
    // Şubede aynı anda tek açık sayım olur: ikincisi ilki uygulanınca
    const ulasmayan = await belge({ tur: "sayim", durum: "onaylandi", egitim: true }, satir);
    kabul(await gecis(mesaj({ belgeler: [[ulasan, AN(12), []], [ulasmayan, AN(13), uygulanmayan]] })));
    for (const id of [ulasan, ulasmayan]) {
      const sr = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId));
      assert.deepEqual(sr.map((x) => x.uygulanmadi), ["ortak_kod", "ortak_kod"]);
    }
    const arsivde = (await arsiv({ belge: [ulasan, ulasmayan].join(",") })).govde.belgeler as { id: number }[];
    assert.deepEqual(arsivde.map((x) => x.id), [ulasan, ulasmayan]);
    for (const x of arsivde) assert.equal(JSON.stringify(x).split('"ortak_kod"').length - 1, 2, JSON.stringify(x));
  });

  test("deneme bitince uygulanmamış deneme sayımı yeni sürümle kasaya döner; gerçek sonuç, başka kasa, gün silme ve geri getirme dokunmaz", async () => {
    // Açık sayım şubede tektir: onaylı ve incelemede sayım ayrı turda
    for (const durum of ["onaylandi", "incelemede"] as const) {
      const ortak = { durum, onaylayanId: kullanici, sonucAt: new Date(AN(10, 11)), sayilmayanlar: "sifirla" as const, ...(durum === "incelemede" ? { onaylandiAt: null, onaylayanAdi: null, onaylayanId: null, sayilmayanlar: null } : {}) };
      const id = await belge(ortak, [...sayimSatirlari(), { urunId: urun.tava, sayilan: 0, sayilmadi: true, beklenen: 4, fark: -4 }]);
      const once = await oku(id);
      for (const neden of ["gun_silindi", "geri_yukle"]) kabul(await gecis(mesaj({ neden })));
      kabul(await iste("gecis", { govde: mesaj({ kasa: KASA_B }) }));
      assert.deepEqual(await oku(id), once, "yalnız bu kasanın deneme bitişi döndürür");
      const ilk = await sonGecmis();
      kabul(await gecis(mesaj()));
      const r = await oku(id);
      assert.deepEqual([r.durum, r.egitim, r.sonucAt, r.onaylandiAt, r.onaylayanAdi, r.sayilmayanlar, r.kasaKimligi, r.gercekOlduAt], ["kasada", null, null, null, null, null, KASA, null]);
      assert.ok(r.surum > once.surum, "kasa listeyi yeniden çeker");
      assert.deepEqual(await satirlar(id), [[urun.bej, 5, null, null], [urun.gri, 4, null, null]]);
      assert.deepEqual((await gecmis(ilk)).map((x) => x.detail), ["1 sayım yeniden hesaplanmak üzere kasaya döndü"]);
      const l = await iste("belgeler", { sorgu: { sube: "nairobi", kasa: KASA, v: "3" } });
      assert.deepEqual((l.govde.belgeler as { id: number; durum: string }[]).map((x) => [x.id, x.durum]), [[id, "kasada"]]);
      // Yeni sürümün gerçek sonucu gelir; geciken eski mesaj onu geri göndermez
      assert.equal((await iste("sonuc", { govde: { v: 1, sube: "nairobi", kasa: KASA, egitim: false, anahtar: `gercek-${durum}`, belge: id, surum: r.surum, satirlar: [[urun.bej, 5, 0, 0], [urun.gri, 4, 0, 0]], sayilmayanlar: [] } })).durum, 200);
      kabul(await gecis(mesaj()));
      assert.deepEqual([(await oku(id)).durum, (await oku(id)).egitim], ["incelemede", false]);
      await db.update(s.magazaStokBelgeleri).set({ durum: "iptal" }).where(eq(s.magazaStokBelgeleri.id, id));
    }
  });

  test("bölünmüş `deneme_bitti`: `uygulandi`'sı ulaşmamış sayım, onu anan parça hangi sırada gelirse gelsin düzeltmesi ve onayıyla gerçek olur", async () => {
    const [{ id: havlu }] = await db.insert(s.perakendeUrunler).values({ branchId: "nairobi", ad: "Towel", fiyat: 100 }).returning({ id: s.perakendeUrunler.id });
    const satirBilgisi = (): Satir[] => [
      { urunId: urun.bej, sayilan: 5, beklenen: 3, fark: 2, hareketGordu: true, ilkOkutma: new Date(AN(10, 8)), sonOkutma: new Date(AN(10, 9)) },
      { urunId: urun.gri, sayilan: 4, beklenen: 9, fark: -5, hareketGordu: false, karar: "ret" },
      { urunId: urun.tava, sayilan: 0, sayilmadi: true, beklenen: 4, fark: -4, hareketGordu: false },
    ];
    const sonHal = async (id: number) => {
      const belgesi = { ...(await oku(id)), id: 0, surum: 0, createdAt: null, updatedAt: null, kasaBildirimleri: null };
      const sr = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId));
      return { belgesi, satirlar: sr.map((x) => ({ ...x, belgeId: 0 })) };
    };
    // Parçalar: başka belge; sayımın kendisi; sayımın düzeltmesi. "sonuc": kasanın dönen sayıma araya giren yeni sonucu
    type Adim = "baska" | "sayim" | "duzeltme" | "hepsi" | "baska+duzeltme" | "sonuc";
    const dene = async (sira: Adim[]) => {
      await temizle();
      uc.stokBelgeLimiter.reset();
      const x = await belge({ durum: "onaylandi", onaylayanId: kullanici, sonucAt: new Date(AN(10, 10)), disarida: 2, sayilmayanlar: "sifirla" }, satirBilgisi());
      const c = await belge({ tur: "mal_kabul" }, [{ urunId: urun.tava, sayilan: 7 }]);
      const cBelge = [[c, AN(10, 12), []]];
      const xBelge = [[x, AN(10, 13), [[urun.gri, "urun_yok"]]]];
      const duzeltmeler = [[x, urun.bej, 9, -4]];
      const govde: Record<Exclude<Adim, "sonuc">, Record<string, unknown>> = {
        baska: { belgeler: cBelge },
        sayim: { belgeler: xBelge },
        duzeltme: { duzeltmeler },
        hepsi: { belgeler: [...cBelge, ...xBelge], duzeltmeler },
        "baska+duzeltme": { belgeler: cBelge, duzeltmeler },
      };
      const giden = [];
      for (const ad of sira) {
        if (ad === "sonuc") {
          const r = await iste("sonuc", { govde: { v: 1, sube: "nairobi", kasa: KASA, egitim: false, anahtar: `ara-sonuc-${x}`, belge: x, surum: (await oku(x)).surum, satirlar: [[urun.bej, 1, 4, 0], [urun.gri, 4, 0, 0]], sayilmayanlar: [[havlu, 3]] } });
          assert.equal(r.durum, 200);
          assert.equal((await oku(x)).durum, "incelemede");
          continue;
        }
        const m = mesaj(govde[ad]);
        kabul(await gecis(m));
        giden.push(m);
      }
      const once = await fotograf();
      for (const m of [...giden].reverse()) kabul(await gecis(m), { tekrar: true });
      const gec = await iste("uygulandi", { govde: { v: 1, sube: "nairobi", kasa: KASA, egitim: true, anahtar: `gec-kalan-${x}`, belge: x, surum: 1, an: AN(10, 13), uygulanan: [[urun.bej, 2]], uygulanmayan: [] } });
      assert.deepEqual([gec.durum, gec.govde.tekrar], [200, true]);
      assert.equal(await fotograf(), once);
      return sonHal(x);
    };
    const tek = await dene(["hepsi"]);
    assert.deepEqual([tek.belgesi.durum, tek.belgesi.egitim, tek.belgesi.gercekOlduAt?.toISOString(), tek.belgesi.uygulandiAt?.toISOString(), tek.belgesi.sayilmayanlar, tek.belgesi.onaylayanId], ["uygulandi", false, AN(20), AN(10, 13), "sifirla", kullanici]);
    assert.deepEqual(tek.satirlar.map((r) => [r.urunId, r.sayilan, r.beklenen, r.fark, r.sayilmadi, r.karar, r.uygulanmadi]), [[urun.bej, 5, 9, -4, false, null, null], [urun.gri, 4, 9, -5, false, "ret", "urun_yok"], [urun.tava, 0, 4, -4, true, null, null]]);
    const siralar: Adim[][] = [
      ["baska+duzeltme", "sayim"], ["sayim", "baska+duzeltme"],
      ["baska", "sayim", "duzeltme"], ["baska", "duzeltme", "sayim"], ["sayim", "baska", "duzeltme"], ["sayim", "duzeltme", "baska"], ["duzeltme", "baska", "sayim"], ["duzeltme", "sayim", "baska"],
      ["baska", "sonuc", "duzeltme", "sayim"], ["baska", "sonuc", "sayim", "duzeltme"],
    ];
    for (const sira of siralar) assert.deepEqual(await dene(sira), tek, sira.join(" → "));
  });

  test("iki parçanın arasına giren geç okutma ve barkod eşleşmesi saklanan onayı düşürmez; yalnız kişinin eylemi düşürür", async () => {
    const { urunOlustur } = await import("../src/server/perakende/katalog");
    const p = s.perakendeUrunler;
    const birim = (satisBirimi: string) => db.update(p).set({ satisBirimi } as Partial<typeof p.$inferInsert>).where(eq(p.id, urun.gri));
    const [{ satisBirimi: adet }] = await db.select({ satisBirimi: p.satisBirimi }).from(p).where(eq(p.id, urun.gri));
    const olay = (barkod: string, n: number) => ({ id: randomUUID(), barkod, urunId: null, adet: n, zaman: new Date().toISOString() });
    const okut = (id: number, barkod: string, n: number) => b.okutmalariYaz(ana, id, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: new Date().toISOString(), olaylar: [olay(barkod, n)] }, db);
    /** Okutulmuş (biri tanınmayan barkodlu), denemede onaylanmış, `uygulandi`'sı ulaşmamış bölüm sayımı */
    const onayliSayim = async (kod: string) => {
      await temizle();
      uc.stokBelgeLimiter.reset();
      const id = await belge(
        { durum: "onaylandi", kapsam: "bolum", kapsamKategoriler: ["Bedroom"], kapsamUrunler: [urun.bej, urun.gri], bitirenId: kullanici, onaylayanId: kullanici, sonucAt: new Date(AN(10, 10)), disarida: 2, sayilmayanlar: "sifirla" },
        [
          { urunId: urun.bej, sayilan: 5, beklenen: 3, fark: 2, hareketGordu: true, ilkOkutma: new Date(AN(10, 8)), sonOkutma: new Date(AN(10, 9)) },
          { urunId: urun.gri, sayilan: 4, beklenen: 9, fark: -5, hareketGordu: false, karar: "ret", kapsamDisi: true, ilkOkutma: new Date(AN(10, 8)), sonOkutma: new Date(AN(10, 8)) },
          { urunId: urun.tava, sayilan: 0, sayilmadi: true, beklenen: 4, fark: -4, hareketGordu: false },
        ],
      );
      const an = new Date(AN(10, 8));
      await db.insert(s.magazaStokOkutmalari).values(
        [[urun.bej, "8680000000013", 5], [urun.gri, "8680000000020", 4], [null, kod, 3]].map(([urunId, barkod, n]) => ({ id: randomUUID(), belgeId: id, urunId, barkod, barkodNorm: barkod, adet: n, cihaz: "telefon-test-01", zaman: an, istemciZamani: an })) as (typeof s.magazaStokOkutmalari.$inferInsert)[],
      );
      return id;
    };
    const hal = async (id: number) => ({
      belgesi: { ...(await oku(id)), id: 0, surum: 0, createdAt: null, updatedAt: null, kasaBildirimleri: null },
      satirlar: (await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId))).map((x) => ({ ...x, belgeId: 0 })),
    });
    const anan = (id: number) => mesaj({ belgeler: [[id, AN(10, 13), []]], duzeltmeler: [[id, urun.bej, 9, -4]] });
    let sira = 0;
    const kod = () => `KOLI-DEVIR-${++sira}`;
    const ilk = await onayliSayim(kod());
    kabul(await gecis(anan(ilk)));
    const tek = await hal(ilk);
    assert.deepEqual([tek.belgesi.durum, tek.belgesi.egitim, tek.belgesi.onaylayanId, tek.belgesi.bitirenId], ["uygulandi", false, kullanici, kullanici]);

    // Araya girenler: ürünü sayımda olan ve olmayan geç okutma, bekleyen barkodun eşleşmesi, sınıra takılıp okutmaya açılan sayım
    type Ara = "gec" | "yeniUrun" | "esle" | "sonuc" | "engel";
    const beklenen: Record<Ara, string> = { gec: "kasada", yeniUrun: "kasada", esle: "kasada", sonuc: "incelemede", engel: "sayiliyor" };
    const araya = async (id: number, k: string, ne: Ara) => {
      if (ne === "gec") await okut(id, "8680000000013", 2);
      if (ne === "yeniUrun") await okut(id, "8680000000051", 1);
      if (ne === "esle") await urunOlustur(ana, "nairobi", { ad: `Carton ${k}`, barkod: k, fiyat: 100 });
      if (ne === "sonuc") {
        const r = await iste("sonuc", { govde: { v: 1, sube: "nairobi", kasa: KASA, egitim: false, anahtar: `ara-${randomUUID()}`, belge: id, surum: (await oku(id)).surum, satirlar: [[urun.bej, 1, 6, 0]], sayilmayanlar: [] } });
        assert.equal(r.durum, 200);
      }
      if (ne === "engel") {
        await birim("metre");
        await okut(id, "8680000000013", 1);
        await birim(adet);
      }
      assert.equal((await oku(id)).durum, beklenen[ne], ne);
    };
    try {
      for (const aralar of [["gec"], ["yeniUrun"], ["esle"], ["gec", "esle", "gec"], ["gec", "sonuc"], ["sonuc", "gec"], ["engel"], ["gec", "engel"]] as Ara[][]) {
        const k = kod();
        const id = await onayliSayim(k);
        kabul(await gecis(mesaj()));
        for (const ne of aralar) await araya(id, k, ne);
        const once = await sonGecmis();
        const m = anan(id);
        kabul(await gecis(m));
        assert.deepEqual(await hal(id), tek, aralar.join(" → "));
        const [satir, ...fazla] = await gecmis(once);
        assert.equal(fazla.length, 0);
        assert.ok(satir.detail?.includes(`katılmadı: Sayım #${id}`), "işlem geçmişi katılmayan okutmayı söyler");
        const f = await fotograf();
        kabul(await gecis(m), { tekrar: true });
        assert.equal(await fotograf(), f);
      }

      // Geç okutmadan sonra kişinin eylemi saklanan onayı yine düşürür
      for (const ad of ["devam", "iptal", "bitir"] as const) {
        const k = kod();
        const id = await onayliSayim(k);
        kabul(await gecis(mesaj()));
        await araya(id, k, ad === "bitir" ? "engel" : "gec");
        if (ad === "devam") await b.saymayaDevam(ana, id, db);
        if (ad === "iptal") await b.belgeyiIptalEt(ana, id, "Yanlış yer", db);
        if (ad === "bitir") await b.sayimiBitir(ana, id, db);
        const f = await fotograf();
        kabul(await gecis(anan(id)), { yok: [id] });
        assert.equal(await fotograf(), f, ad);
      }
    } finally {
      await birim(adet);
    }
  });

  test("düzeltmenin andığı sayım kasaya dönmez; dönen sayıma bu arada dokunulduysa ya da onaydan dönmediyse `yok`", async () => {
    const onayli = { durum: "onaylandi", onaylayanId: kullanici, sonucAt: new Date(AN(10, 11)) };
    const x = await belge(onayli, sayimSatirlari());
    const once = await oku(x);
    kabul(await gecis(mesaj({ neden: "gun_silindi", an: AN(19), duzeltmeler: [[x, urun.bej, 9, -4]] })));
    kabul(await gecis(mesaj()));
    assert.deepEqual([(await oku(x)).durum, (await oku(x)).surum, (await oku(x)).onaylayanId], ["onaylandi", once.surum, kullanici], "başka mesajın düzelttiği sayım uygulanmıştır");
    assert.deepEqual(await satirlar(x), [[urun.bej, 5, 9, -4], [urun.gri, 4, 4, 0]]);
    await temizle();

    // Kasaya döndükten sonra panelde yeniden açılan, iptal edilen; ve hiç onaylanmamış sayım
    for (const ad of ["devam", "iptal", "incelemede"] as const) {
      const id = await belge(ad === "incelemede" ? { durum: "incelemede", onaylandiAt: null, onaylayanAdi: null, sonucAt: new Date(AN(10, 11)) } : onayli, sayimSatirlari());
      kabul(await gecis(mesaj()));
      assert.equal((await oku(id)).durum, "kasada");
      if (ad === "devam") await b.saymayaDevam(ana, id, db);
      if (ad === "iptal") await b.belgeyiIptalEt(ana, id, "Yanlış yer", db);
      const f = await fotograf();
      kabul(await gecis(mesaj({ belgeler: [[id, AN(10, 13), []]], duzeltmeler: [[id, urun.bej, 9, -4]] })), { yok: [id] });
      assert.equal(await fotograf(), f, ad);
      await temizle();
    }
  });

  test("yalnız düzeltmenin andığı, uygulanmış sayılamayan belge de `yok`: kasaya bağlanmaz, anahtar saklamaz, öbür kasa onu çeker", async () => {
    for (const durum of ["sayiliyor", "kasada", "incelemede", "iptal"] as const) {
      const id = await belge({ durum, kasaKimligi: null, egitim: null, onaylandiAt: null, onaylayanAdi: null }, sayimSatirlari());
      const once = await fotograf();
      const g = mesaj({ neden: "gun_silindi", duzeltmeler: [[id, urun.bej, 9, -4]] });
      for (let i = 0; i < 2; i++) kabul(await gecis(g), { yok: [id] });
      assert.equal(await fotograf(), once, durum);
      if (durum === "kasada") {
        const l = await iste("belgeler", { sorgu: { sube: "nairobi", kasa: KASA_B, v: "3" } });
        assert.deepEqual((l.govde.belgeler as { id: number }[]).map((x) => x.id), [id]);
      }
      await temizle();
    }
  });

  test("yalnız en eski uygulanan gerçek açılış sayımı açılış kalır; deneme ve iç depo sayımı karışmaz", async () => {
    const ikinci = await belge({ acilis: true, uygulandiAt: new Date(AN(12)) }, sayimSatirlari());
    const ilkSayim = await belge({ acilis: true, uygulandiAt: new Date(AN(11)) }, sayimSatirlari());
    const denemede = await belge({ acilis: true, uygulandiAt: new Date(AN(10)) }, sayimSatirlari());
    const ilk = await sonGecmis();
    kabul(await gecis(mesaj({ belgeler: [[ikinci, AN(12), []]] })));
    assert.equal((await oku(ikinci)).acilis, true, "tek gerçek açılış");
    kabul(await gecis(mesaj({ belgeler: [[ilkSayim, AN(11), []]] })));
    assert.deepEqual([(await oku(ilkSayim)).acilis, (await oku(ikinci)).acilis, (await oku(denemede)).acilis], [true, false, true]);
    assert.deepEqual((await gecmis(ilk)).map((x) => x.detail), ["1 belge gerçek stok", "1 belge gerçek stok, 1 açılış sayımı düz sayıma döndü"]);
  });

  test("depodaki belge gerçek olur; bölümü okutulmamış mal bölümlere yazılmaz", async () => {
    const d = await import("../src/server/perakende/ic-depo");
    const depo = await d.depoKaydet(ana, "nairobi", { ad: "Arka depo" }, db);
    const [bolum] = await db.insert(s.magazaDepoBolumleri).values({ branchId: "nairobi", depoId: depo.id, ad: "Raf 1" } as typeof s.magazaDepoBolumleri.$inferInsert).returning();
    const id = await belge({ tur: "mal_kabul", depoId: depo.id }, [{ urunId: urun.bej, sayilan: 2 }]);
    kabul(await gecis(mesaj({ belgeler: [[id, AN(10, 12), []]] })));
    assert.deepEqual([(await oku(id)).egitim, (await oku(id)).depoId, (await oku(id)).gercekOlduAt?.toISOString()], [false, depo.id, AN(20)]);
    assert.equal((await db.select().from(s.magazaStokBolumHareketleri)).length, 0);
    assert.deepEqual((await db.select().from(s.magazaDepoBolumleri))[0], bolum);
  });

  test("sınırlar: başka şubenin ve olmayan belge `yok`, başka kasanınki `baskaKasa`; ikisi de değişmez, bu kasanın belgesi yazılır", async () => {
    const bizim = await belge({}, sayimSatirlari());
    const oteki = await belge({ kasaKimligi: KASA_B }, sayimSatirlari());
    const mombasa = await belge({ branchId: "mombasa" }, [{ urunId: urun.mombasa, sayilan: 1 }]);
    const iptal = await belge({ durum: "iptal", egitim: null }, sayimSatirlari());
    const once = [await oku(oteki), await oku(mombasa), await oku(iptal)];
    const g = mesaj({ belgeler: [bizim, oteki, mombasa, iptal, 999_999].map((id) => [id, AN(10, 12), []]), duzeltmeler: [[oteki, urun.bej, 0, 0], [mombasa, urun.bej, 0, 0], [bizim, urun.bej, 6, -1]] });
    kabul(await gecis(g), { yok: [mombasa, iptal, 999_999], baskaKasa: [oteki] });
    assert.deepEqual([await oku(oteki), await oku(mombasa), await oku(iptal)], once);
    assert.equal((await oku(bizim)).egitim, false);
    kabul(await gecis(g), { tekrar: true, yok: [mombasa, iptal, 999_999], baskaKasa: [oteki] });
    // Arşivde de yok
    assert.deepEqual((await arsiv()).govde.belgeler as unknown[], ((await arsiv({ belge: [bizim, oteki, mombasa, iptal].join(",") })).govde.belgeler));
    assert.deepEqual(((await arsiv()).govde.belgeler as { id: number }[]).map((x) => x.id), [bizim]);
  });

  test("sınırlar: reddedilen mesaj hiçbir şey yazmaz (bilinmeyen ürün, sayım olmayan belgenin düzeltmesi, gün silmede belge, bozuk an, alan, seviye, şube)", async () => {
    const id = await belge({}, sayimSatirlari());
    const mk = await belge({ tur: "mal_kabul" }, [{ urunId: urun.bej, sayilan: 1 }]);
    const once = await fotograf();
    const ilk = await sonGecmis();
    const b0 = [[id, AN(10, 12), []]];
    const red = async (ek: Record<string, unknown>, field: string) => assert.deepEqual(await gecis(mesaj(ek)), { durum: 400, govde: { error: "invalid", field } }, field);
    await red({ belgeler: b0, duzeltmeler: [[id, urun.bej, 1, 1], [id, 987_654, 1, 1]] }, "duzeltmeler");
    await red({ belgeler: b0, duzeltmeler: [[id, urun.mombasa, 1, 1]] }, "duzeltmeler");
    await red({ belgeler: b0, duzeltmeler: [[mk, urun.bej, 1, 1]] }, "duzeltmeler");
    await red({ neden: "gun_silindi", belgeler: b0 }, "belgeler");
    await red({ belgeler: b0, an: new Date(Date.now() + 3_600_000).toISOString() }, "an");
    await red({ belgeler: b0, egitim: true }, "egitim");
    await red({ v: 3, belgeler: b0 }, "v");
    assert.deepEqual(await iste("gecis", { govde: { ...mesaj({ belgeler: b0 }), sube: "mombasa" } }), { durum: 409, govde: { error: "wrong_branch", sube: "mombasa", expected: "nairobi" } });
    assert.equal((await iste("gecis", { govde: mesaj({ belgeler: b0 }), imza: ANAHTAR("mombasa") })).durum, 409);
    assert.equal((await iste("gecis", { govde: mesaj({ belgeler: b0 }), imza: "hicbir-subenin-olmayan-anahtar-0123456789-abcdefg" })).durum, 401);
    assert.equal((await iste("gecis", { ham: " ".repeat(1024 * 1024 + 1) })).durum, 413);
    for (const sube of ["kisumu", "tuzla"]) {
      assert.deepEqual(await gecis(mesaj(), sube), { durum: 409, govde: { error: "perakende_degil" } }, sube);
      assert.deepEqual(await arsiv({}, sube), { durum: 409, govde: { error: "perakende_degil" } }, sube);
    }
    assert.equal(await fotograf(), once);
    assert.equal((await gecmis(ilk)).length, 0);
  });

  test("`uygulananlar`: sorgu denetimi, `belge` ile onaylı ve geri çekilmişler, yalnız okur; hız sınırı ortak", async () => {
    const uygulandi = await belge({}, sayimSatirlari());
    const onayli = await belge({ tur: "mal_kabul", durum: "onaylandi", kasaKimligi: null, egitim: null }, [{ urunId: urun.bej, sayilan: 1 }]);
    const cekilmis = await belge({ tur: "cikis", durum: "geri_cekildi", egitim: null }, [{ urunId: urun.bej, sayilan: 1 }]);
    const oteki = await belge({ tur: "cikis", durum: "onaylandi", kasaKimligi: KASA_B, egitim: null });
    const taslak = await belge({ tur: "cikis", durum: "taslak", egitim: null });
    const once = await fotograf();
    const idler = (r: Yanit) => (r.govde.belgeler as { id: number }[]).map((x) => x.id);
    assert.deepEqual(idler(await arsiv()), [uygulandi]);
    assert.deepEqual(idler(await arsiv({ belge: [taslak, oteki, cekilmis, onayli, uygulandi, 999_999].join(",") })), [uygulandi, onayli, cekilmis]);
    assert.equal(await fotograf(), once, "okumak kasa kimliği ve çekilme anı yazmaz");
    for (const [ek, field] of [[{ v: "3" }, "v"], [{ v: "" }, "v"], [{ kasa: "kısa" }, "kasa"], [{ belge: "" }, "belge"], [{ belge: "1,x" }, "belge"], [{ belge: Array.from({ length: 101 }, (_, i) => i + 1).join(",") }, "belge"], [{ devam: "x" }, "devam"], [{ devam: "0.999999999999999.1" }, "devam"]] as const) {
      assert.deepEqual(await arsiv(ek), { durum: 400, govde: { error: "invalid", field } }, JSON.stringify(ek));
    }
    const { v: _v, simdi: _s, ...liste } = (await iste("belgeler", { sorgu: { sube: "nairobi", kasa: KASA, v: "4" } })).govde;
    const { v, simdi, ...ucuncu } = (await iste("belgeler", { sorgu: { sube: "nairobi", kasa: KASA, v: "3" } })).govde;
    assert.ok([_v, v].join() === "4,3" && _s && simdi, "yanıtın seviyesi istenendir");
    assert.deepEqual(liste, ucuncu, "liste seviye 3'tekiyle aynı");
    const { v: _v5, simdi: _s5, ...besinci } = (await iste("belgeler", { sorgu: { sube: "nairobi", kasa: KASA, v: "5" } })).govde;
    assert.ok(_v5 === 5 && _s5);
    assert.deepEqual(besinci, ucuncu, "liste seviye 5'te de aynı");
    assert.equal((await iste("belgeler", { sorgu: { sube: "nairobi", kasa: KASA, v: "6" } })).durum, 400);
    uc.stokBelgeLimiter.reset();
    let r: Yanit = { durum: 200, govde: {} };
    for (let i = 0; i < 31; i++) r = i % 2 ? await arsiv() : await gecis(mesaj());
    assert.equal(r.durum, 429);
  });

  test("`uygulananlar` sayfaları: 200 belgede bir ve 1 MB'da bir böler, hiçbir belge atlanmaz ya da yinelenmez (aynı andakiler dahil)", async () => {
    const sayfala = async (ek: Record<string, string> = {}) => {
      const gorulen: number[] = [];
      let devam: string | undefined;
      let sayfa = 0;
      do {
        uc.stokBelgeLimiter.reset();
        const r = await arsiv({ ...ek, ...(devam ? { devam } : {}) });
        assert.equal(r.durum, 200);
        gorulen.push(...(r.govde.belgeler as { id: number }[]).map((x) => x.id));
        devam = r.govde.devam as string | undefined;
        sayfa++;
      } while (devam);
      return { gorulen, sayfa };
    };
    // Küçük belgeler: ikisinden biri aynı anda uygulanmış
    await db.execute(sql`insert into magaza_stok_belgeleri (branch_id, tur, durum, surum, kasa_kimligi, egitim, neden, acan_id, onaylandi_at, uygulandi_at)
      select 'nairobi', 'cikis', 'uygulandi', 5000 + i, ${KASA}, true, 'hasar', ${kullanici}, ${AN(10)}::timestamptz, ${AN(10)}::timestamptz + (i / 2) * interval '1 minute' from generate_series(1, 401) i`);
    const hepsi = (await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).orderBy(asc(s.magazaStokBelgeleri.id))).map((x) => x.id);
    assert.deepEqual(await sayfala(), { gorulen: hepsi, sayfa: 3 });
    // Büyük belgeler: 9.000 satırlık iki sayım tek sayfaya sığmaz
    await temizle();
    await db.execute(sql`insert into perakende_urunler (branch_id, ad, fiyat, sku)
      select 'nairobi', 'Ürün ' || i, 100, 'UZUN-STOK-KODU-' || repeat('X', 20) || i from generate_series(1, 9000) i`);
    const buyuk = [await belge(), await belge(), await belge({ tur: "cikis" })];
    await db.execute(sql`insert into magaza_stok_belge_satirlari (belge_id, urun_id, sayilan, beklenen, fark)
      select b.id, u.id, 1, 2, -1 from magaza_stok_belgeleri b, perakende_urunler u where u.sku like 'UZUN-%' and b.tur = 'sayim'`);
    for (const ek of [{}, { belge: buyuk.join(",") }] as Record<string, string>[]) assert.deepEqual(await sayfala(ek), { gorulen: buyuk, sayfa: 2 });
  });

  test("yanıt ve mesaj ortak örnekle aynı (kasanın testleri de bu dosyayı okur)", async () => {
    await db.execute(sql`insert into perakende_urunler (id, branch_id, ad, fiyat, barkod, sku) values
      (900501, 'nakuru', 'Frying Pan', 100, '8680000000051', null), (900502, 'nakuru', 'Duvet Cover Grey', 100, '8680000000020', null),
      (900503, 'nakuru', 'Duvet Cover Beige', 100, '8680000000013', 'DCB-1'), (900504, 'nakuru', 'Towel', 100, null, 'HV-GRI-70')`);
    const o = { branchId: "nakuru", onaylayanAdi: "Ayşe Mwangi", bittiAt: null };
    const kabulBelgesi = await belge({ ...o, tur: "mal_kabul", surum: 3, onaylandiAt: new Date("2026-12-12T08:40:00Z"), uygulandiAt: new Date("2026-12-12T08:41:00Z") }, [{ urunId: 900501, sayilan: 3 }, { urunId: 900502, sayilan: 2, uygulanmadi: "urun_yok" }]);
    const sayimBelgesi = await belge(
      { ...o, surum: 6, kapsam: "tam", acilis: true, sayilmayanlar: "sifirla", bittiAt: new Date("2026-12-12T08:20:00Z"), onaylandiAt: new Date("2026-12-12T08:50:00Z"), uygulandiAt: new Date("2026-12-12T08:51:00Z") },
      [
        { urunId: 900501, sayilan: 9, beklenen: 3, fark: 6, karar: "ret", ilkOkutma: new Date(1765527600000), sonOkutma: new Date(1765527600000) },
        { urunId: 900503, sayilan: 2, beklenen: 3, fark: -1, ilkOkutma: new Date(1765527600000), sonOkutma: new Date(1765527600000) },
        { urunId: 900504, sayilan: 0, beklenen: 4, fark: -4, sayilmadi: true },
      ],
    );
    const r = await arsiv({}, "nakuru");
    const duz = (x: unknown) => JSON.parse(JSON.stringify(x).replaceAll("9005", "5").replaceAll(`"id":${kabulBelgesi},`, '"id":12,').replaceAll(`"id":${sayimBelgesi},`, '"id":14,')) as Record<string, unknown>;
    assert.deepEqual({ ...duz(r.govde), sube: ORNEK.uygulananlar.sube, simdi: ORNEK.uygulananlar.simdi }, ORNEK.uygulananlar);
    const g = JSON.parse(JSON.stringify(ORNEK.gecis).replace(/\b50([1-4])\b/g, "90050$1")) as { belgeler: [number, ...unknown[]][]; duzeltmeler: [number, ...unknown[]][] };
    const yerelKimlik = ([id, ...x]: [number, ...unknown[]]) => [id === 12 ? kabulBelgesi : sayimBelgesi, ...x];
    kabul(await gecis(mesaj({ ...g, belgeler: g.belgeler.map(yerelKimlik), duzeltmeler: g.duzeltmeler.map(yerelKimlik) }), "nakuru"));
    assert.deepEqual([(await oku(kabulBelgesi)).egitim, (await oku(sayimBelgesi)).egitim], [false, false]);
  });
});
