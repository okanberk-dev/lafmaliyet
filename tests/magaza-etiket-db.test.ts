// Raf ve ürün etiketi (KP-52; docs/PERAKENDE-KATALOG.md › Etiket), gerçek Postgres'te: mağaza içi kod şubede tek, aynı anda
// iki kişide çakışmaz, var olan barkodun üstüne yazmaz, işlem geçmişine yazılır, bekleyen okutmayı bağlamaz ve onunla
// çakışmaz, kasanın ürün listesinin sürümünü ilerletir; etiketin verisi seçimden, süzgeçten ve mal kabulden gelir; yetki,
// şube ve özellik kapısı.
//
// MAGAZA_ETIKET_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-etiket-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { gs1Tutar } from "../src/lib/gs1";
import type { EtiketIstegi } from "../src/lib/perakende/etiket";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MAGAZA_ETIKET_TEST_DATABASE_URL;
const DB_NAME = `lm_etiketler_${process.pid}`;
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "etiket"] };

type DB = import("../src/server/db").DB;
type Kisi = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId: string | null };

describe("etiket, veritabanında", { skip: !SERVER_URL && "MAGAZA_ETIKET_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let e: typeof import("../src/server/perakende/etiket");
  let ana: Kisi;
  let sira = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "magaza-etiket-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const p = require.resolve("server-only");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const [u] = await db.insert(s.users).values({ name: "Asıl", email: "asil@ornek.com", role: "admin", branchId: null, passwordHash: "x" }).returning({ id: s.users.id });
    ana = { id: u.id, name: "Asıl", role: "admin", branchId: null };
    k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    e = await import("../src/server/perakende/etiket");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const magaza = async (x: Record<string, unknown> = {}) => {
    const id = `magaza${++sira}`;
    await db.insert(s.branches).values({ id, name: `Mağaza ${sira}`, sortOrder: 10 + sira, ...MAGAZA, ...x });
    return id;
  };
  const urun = async (sube: string, ad: string, barkod: string | null = null, x: Record<string, unknown> = {}) => (await k.urunOlustur(ana, sube, { ad, barkod, fiyat: 1_250_00, ...x }, db)).urun.id;
  const oku = async (id: number) => (await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, id)))[0];
  const kodlar = async (sube: string) => (await db.select({ k: s.perakendeUrunler.barkod }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, sube)).orderBy(asc(s.perakendeUrunler.id))).map((r) => r.k);
  const red = (p: Promise<unknown>, cumle: RegExp) => assert.rejects(p, (x: Error) => (assert.equal(x.constructor.name, "UserError", x.message), assert.match(x.message, cumle), true));
  const istek = (hedef: EtiketIstegi["hedef"], x: Partial<EtiketIstegi> = {}): EtiketIstegi => ({ hedef, boy: "orta", kopya: 1, baslangic: 1, ...x });

  test("mağaza içi kod: sırayla verilir, var olan barkoda dokunulmaz, sürüm ve işlem geçmişi yazılır", async () => {
    const sube = await magaza();
    const dolu = await urun(sube, "Barkodlu", "4006381333931");
    const [a, c] = [await urun(sube, "Kupa"), await urun(sube, "Tabak")];
    const once = await oku(dolu);
    assert.deepEqual(await e.magazaIciKodVer(ana, sube, [a, dolu, c, c], db), { verilen: 2, zatenVar: 1, olmayan: [] });
    assert.deepEqual(await kodlar(sube), ["4006381333931", "2000000000015", "2000000000022"]);
    assert.deepEqual(await oku(dolu), once, "barkodlu ürünün satırı aynı");
    assert.equal((await oku(a)).rev, 2);
    const gecmis = (await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, sube), eq(s.activityLog.action, "Perakende ürünü güncellendi"))).orderBy(asc(s.activityLog.id))).map((x) => [x.userId, x.detail]);
    assert.deepEqual(gecmis, [
      [ana.id, "Kupa (2000000000015): barkod, mağaza içi kod"],
      [ana.id, "Tabak (2000000000022): barkod, mağaza içi kod"],
    ]);
    // İkinci kez: hepsinin barkodu var
    assert.deepEqual(await e.magazaIciKodVer(ana, sube, [a, c], db), { verilen: 0, zatenVar: 2, olmayan: [] });
  });

  test("aynı anda iki kişi ve kod yazan bir başkası: her ürün tek kod alır, kodlar şubede yinelenmez", async () => {
    const sube = await magaza();
    const ids: number[] = [];
    for (let i = 0; i < 20; i++) ids.push(await urun(sube, `Ürün ${i}`));
    const r = await Promise.all([e.magazaIciKodVer(ana, sube, ids, db), e.magazaIciKodVer(ana, sube, [...ids].reverse(), db), e.magazaIciKodVer(ana, sube, ids.slice(5, 15), db)]);
    assert.equal(r.reduce((t, x) => t + x.verilen, 0), 20, JSON.stringify(r));
    assert.deepEqual(r.flatMap((x) => x.olmayan), []);
    const son = await kodlar(sube);
    assert.equal(new Set(son).size, 20);
    for (const x of son) assert.ok(x && /^20\d{11}$/.test(x) && gs1Tutar(x), String(x));
    for (const id of ids) assert.equal((await oku(id)).rev, 2, "bir kez yazıldı");
  });

  test("sıra arşivdeki ürünün ve bekleyen okutmanın kodundan sonra; başka şubenin sırası ayrı; eski ürün bekleyen koda bağlanmaz", async () => {
    const [sube, obur] = [await magaza(), await magaza()];
    const eski = await urun(sube, "Eski", "2000000000404");
    await k.urunArsivle(ana, sube, eski, true, db);
    const mk = await b.belgeAc(ana, sube, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-1", tedarikciAdi: "Örnek Tedarikçi" }, db);
    await b.okutmalariYaz(ana, mk.id, { cihaz: "telefon-1", cihazAdi: null, gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: new Date().toISOString(), adet: 3, barkod: "2000000000503" }] }, db);
    const [a, z] = [await urun(sube, "Yeni"), await urun(obur, "Yeni")];
    await e.magazaIciKodVer(ana, sube, [a], db);
    await e.magazaIciKodVer(ana, obur, [z], db);
    assert.equal((await oku(a)).barkod, "2000000000510");
    assert.equal((await oku(z)).barkod, "2000000000015");
    const [ok] = await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, mk.id));
    assert.equal(ok.urunId, null, "bekleyen okutma kendi ürününü bekler");
  });

  test("arşivdeki ürün, başka şubenin ürünü ve sınır: kod verilmez", async () => {
    const [sube, obur] = [await magaza(), await magaza()];
    const [ars, yabanci] = [await urun(sube, "Arşivde"), await urun(obur, "Başka")];
    await k.urunArsivle(ana, sube, ars, true, db);
    const r = await e.magazaIciKodVer(ana, sube, [ars, yabanci], db);
    assert.equal(r.verilen, 0);
    assert.deepEqual(r.olmayan.map((x) => x.id), [ars]);
    assert.equal((await oku(yabanci)).barkod, null);
    await red(e.magazaIciKodVer(ana, sube, [], db), /en çok 25 ürüne/);
    await red(e.magazaIciKodVer(ana, sube, Array.from({ length: 26 }, (_, i) => i + 1), db), /en çok 25 ürüne/);
  });

  test("etiketin verisi: ad dosyadaki gibi, renk ve ebat, KES tam şilin; Türkiye mağazasında kuruşlu lira; arşivdeki basılmaz", async () => {
    const sube = await magaza();
    const a = await urun(sube, "NEVRESİM Takımı", "4006381333931", { nitelikler: [{ name: "Color", value: "Beige" }, { name: "Size", value: "200x220" }] });
    const c = await urun(sube, "Kumaş", "4006381333932", { satisBirimi: "metre" });
    const ars = await urun(sube, "Arşivde");
    await k.urunArsivle(ana, sube, ars, true, db);
    const v = await e.etiketVerisi(ana, sube, istek({ suzgec: { durum: "hepsi" } as never }, { kopya: 3 }), db);
    assert.equal(v.sube.dil, "en");
    assert.deepEqual(v.etiketler.map((x) => ({ ...x, etiket: { ...x.etiket, fiyat: x.etiket.fiyat.replace(/\s/g, " ") } })).sort((x, y) => x.etiket.ad.localeCompare(y.etiket.ad)), [
      { etiket: { ad: "Kumaş", nitelik: "price per metre", fiyat: "1,250 KES", barkod: "4006381333932" }, kopya: 3 },
      { etiket: { ad: "NEVRESİM Takımı", nitelik: "Beige · 200x220", fiyat: "1,250 KES", barkod: "4006381333931" }, kopya: 3 },
    ]);
    const o = await e.etiketOzeti(ana, sube, { ids: [a, c, ars] }, db);
    assert.deepEqual({ ...o, sorunlar: o.sorunlar.map((x) => x.id) }, { urun: 2, arsiv: 1, adet: null, sorunlar: [c] });
    const tr = await magaza({ country: "TR", currency: "TRY", locale: "tr" });
    await urun(tr, "Kupa", null, { fiyat: 1_250_50 });
    const t = await e.etiketVerisi(ana, tr, istek({ suzgec: {} }), db);
    assert.equal(t.etiketler[0].etiket.fiyat.replace(/\s/g, " "), "1.250,50 ₺");
    assert.equal(t.sube.dil, "tr");
    await red(e.etiketVerisi(ana, sube, istek({ ids: [ars] }), db), /ürün yok/);
  });

  test("mal kabulden: fişin ürünleri, istenirse kabul edilen adet kadar; başka şubenin fişi bulunmaz; sınır", async () => {
    const [sube, obur] = [await magaza(), await magaza()];
    const [a, c] = [await urun(sube, "Kupa", "4006381333931"), await urun(sube, "Tabak", "8680000000013")];
    await urun(sube, "Fişte olmayan");
    const mk = await b.belgeAc(ana, sube, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-2", tedarikciAdi: "Örnek Tedarikçi" }, db);
    const olay = (barkod: string, adet: number) => ({ id: randomUUID(), zaman: new Date().toISOString(), adet, barkod });
    await b.okutmalariYaz(ana, mk.id, { cihaz: "telefon-1", cihazAdi: null, gonderim: new Date().toISOString(), olaylar: [olay("4006381333931", 3), olay("8680000000013", 5)] }, db);
    const o = await e.etiketOzeti(ana, sube, { belge: mk.id }, db);
    assert.deepEqual([o.urun, o.adet], [2, 8]);
    const kopya = async (x: EtiketIstegi["kopya"]) => (await e.etiketVerisi(ana, sube, istek({ belge: mk.id }, { kopya: x }), db)).etiketler.map((y) => [y.etiket.barkod, y.kopya]).sort();
    assert.deepEqual(await kopya("adet"), [["4006381333931", 3], ["8680000000013", 5]]);
    assert.deepEqual(await kopya(2), [["4006381333931", 2], ["8680000000013", 2]]);
    await red(e.etiketOzeti(ana, obur, { belge: mk.id }, db), /Belge bulunamadı/);
    await b.okutmalariYaz(ana, mk.id, { cihaz: "telefon-1", cihazAdi: null, gonderim: new Date().toISOString(), olaylar: [olay("4006381333931", 4999)] }, db);
    await red(e.etiketVerisi(ana, sube, istek({ belge: mk.id }, { kopya: "adet" }), db), /en çok 5\.000 etiket/);
    assert.ok([a, c].every(Boolean));
  });

  test("kapı: personel, başka mağazanın müdürü, kafe ve özelliği kapalı mağaza reddedilir", async () => {
    const [sube, obur, kapali] = [await magaza(), await magaza(), await magaza({ features: ["barkod", "stok"] })];
    const id = await urun(sube, "Kupa");
    const kisi = async (role: "manager" | "staff", branchId: string): Promise<Kisi> => {
      const [u] = await db.insert(s.users).values({ name: `${role} ${++sira}`, email: `${role}${sira}@ornek.com`, role, branchId, passwordHash: "x" }).returning({ id: s.users.id });
      return { id: u.id, name: role, role, branchId };
    };
    const mudur = await kisi("manager", sube);
    assert.equal((await e.etiketOzeti(mudur, sube, { ids: [id] }, db)).urun, 1);
    for (const [kim, nerede, cumle] of [
      [await kisi("staff", sube), sube, /yalnız yönetici ve müdür/],
      [await kisi("manager", obur), sube, /Bu katalog/],
      [ana, "tuzla", /perakende şubesi değil/],
      [ana, kapali, /etiket basma kapalı/],
    ] as const) {
      await red(e.etiketOzeti(kim, nerede, { ids: [id] }, db), cumle);
      await red(e.etiketVerisi(kim, nerede, istek({ ids: [id] }), db), cumle);
      await red(e.magazaIciKodVer(kim, nerede, [id], db), cumle);
    }
    assert.equal((await oku(id)).barkod, null);
  });
});
