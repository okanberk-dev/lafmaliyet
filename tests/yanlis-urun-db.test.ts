// Yanlış okutulan ürünü düzeltme (docs/MAGAZA-STOK.md › Barkodu düzeltme), gerçek Postgres'te. Katalogda olan ama yanlış okutulmuş
// ürünün okutmaları, hepsi ya da bir kısmı, belge açıkken doğru ürüne geçer:
// - 10 adetlik tek satır 6 + 4 olur; bölüm, an, kişi, cihaz ve not aynı, belgenin toplamı hiçbir adımda değişmez, ilk okutma anı korunur;
// - okutmalar birden çok bölümdeyse hangisinden geçeceği sorulur; en yeni okutma önce geçer;
// - geri alma sonradan gelen okutmaları korur; yinelenen istek bir kez işler; aynı anda iki kişiden biri yazar;
// - başka telefonda bekleyen geri alma bölünen okutmanın parçalarını bulur, kapanmış belgede de; bekleyen yeni adet açık cümleyle reddedilir;
// - "baştan say", dosyadan eklenen satır ve sonradan tanıtılan barkod bölünen satırları doğru görür;
// - sayım, mal kabul, stok çıkışı ve transferde çalışır, okutmaya kapalı belgede reddedilir; yanıtlarda beklenen ve stok yoktur.
//
// YANLIS_URUN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yanlis-urun-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import { BELGE_KAPALI, OKUTMA_RED_NEDENLERI, SATIR_TOPLAM_EN_COK } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.YANLIS_URUN_TEST_DATABASE_URL;
const DB_NAME = `lm_yanlis_urun_${process.pid}`;
const HOST = "panel.ornek.com";
const KASA = "KASA-0001-yanlis";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };
const M = magazaHata.tr.belge.duzeltme;
/** Yanlış okutulan ürün, doğrusu ve üçüncü bir ürün (uydurma) */
const [YANLIS, DOGRU, UCUNCU] = ["8680000000020", "8680000000013", "8680000000037"];
const KOLI = "KOLI-0001";

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
type Okutma = typeof s.magazaStokOkutmalari.$inferSelect;

describe("yanlış okutulan ürünü düzeltme, veritabanında", { skip: !SERVER_URL && "YANLIS_URUN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let bs: typeof import("../src/server/perakende/bolum-sayimi");
  let dz: typeof import("../src/server/perakende/barkod-duzeltme");
  let sd: typeof import("../src/server/perakende/sayim-dosya");
  let olaylarUcu: { POST: (r: Request) => Promise<Response> };
  let depoYaz: typeof import("../src/server/perakende/ic-depo");
  let bolumYaz: typeof import("../src/server/perakende/depo-bolumu");
  let ana: Kisi;
  let sira = 0;
  const cerezler = new Map<string, string>();

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "yanlis-urun-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1" });
    const require = createRequire(import.meta.url);
    const yerine = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    yerine("server-only", {});
    const cookies = { get: (ad: string) => (cerezler.has(ad) ? { name: ad, value: cerezler.get(ad)! } : undefined), set: () => {}, delete: () => {}, has: (ad: string) => cerezler.has(ad), getAll: () => [] };
    yerine("next/headers", { cookies: async () => cookies, headers: async () => new Headers({ host: HOST, origin: `https://${HOST}` }) });
    yerine("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    ana = await kisiEkle("Asıl", "admin", null);
    session = await import("../src/server/auth/session");
    k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    bs = await import("../src/server/perakende/bolum-sayimi");
    depoYaz = await import("../src/server/perakende/ic-depo");
    bolumYaz = await import("../src/server/perakende/depo-bolumu");
    dz = await import("../src/server/perakende/barkod-duzeltme");
    sd = await import("../src/server/perakende/sayim-dosya");
    olaylarUcu = await import("../src/app/api/magaza/sayim/olaylar/route");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const kisiEkle = async (name: string, role: Rol, branchId: string | null): Promise<Kisi> => {
    const [u] = await db.insert(s.users).values({ name, email: `${randomUUID()}@ornek.com`, role, branchId, passwordHash: "x" }).returning({ id: s.users.id });
    return { id: u.id, name, role, branchId };
  };
  const urunEkle = async (sube: string, ad: string, barkod: string | null, x: { sku?: string; satisBirimi?: "adet" | "metre" } = {}) =>
    (await k.urunOlustur(ana, sube, { ad, barkod, fiyat: 1_000_00, nitelikler: [{ name: "Colour", value: "Grey" }], ...x }, db)).urun.id;
  /** Her deneme kendi mağazasında: iki bölümlü bir depo, müdür, personel ve üç ürün */
  const magaza = async () => {
    const id = `magaza${++sira}`;
    await db.insert(s.branches).values({ id, name: `Mağaza ${sira}`, sortOrder: 10 + sira, ...MAGAZA });
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${id}`}, ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)`);
    const depo = (await depoYaz.depoKaydet(ana, id, { ad: "Arka depo" }, db)).id;
    const raflar = [(await bolumYaz.bolumKaydet(ana, id, depo, { ad: "Raf A1" }, db)).id, (await bolumYaz.bolumKaydet(ana, id, depo, { ad: "Raf A2" }, db)).id];
    const [yanlis, dogru, ucuncu] = [await urunEkle(id, "Yanlış ürün", YANLIS), await urunEkle(id, "Doğru ürün", DOGRU), await urunEkle(id, "Üçüncü ürün", UCUNCU)];
    return { id, depo, raflar, yanlis, dogru, ucuncu, mudur: await kisiEkle(`Müdür ${sira}`, "manager", id), personel: await kisiEkle(`Personel ${sira}`, "staff", id) };
  };
  type Magaza = Awaited<ReturnType<typeof magaza>>;
  type Ek = { bolumId?: number | null; geriAlinan?: string; id?: string; zaman?: string; not?: string };
  const olay = (barkod: string, adet = 1, x: Ek = {}) => ({ id: x.id ?? randomUUID(), zaman: x.zaman ?? new Date().toISOString(), adet, barkod, ...(x.geriAlinan ? { geriAlinan: x.geriAlinan } : {}), ...(x.bolumId === undefined ? {} : { bolumId: x.bolumId }), ...(x.not ? { not: x.not } : {}) });
  const okut = (kim: Kisi, belge: number, cihaz: string, ...olaylar: ReturnType<typeof olay>[]) => b.okutmalariYaz(kim, belge, { cihaz, cihazAdi: `${cihaz} adı`, gonderim: new Date().toISOString(), olaylar }, db);
  const malKabul = async (m: Magaza) => (await b.belgeAc(m.personel, m.id, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-1", tedarikciAdi: "Örnek Tedarikçi", depo: m.depo }, db)).id;
  const okutmalar = (belge: number) => db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, belge)).orderBy(asc(s.magazaStokOkutmalari.varisAt), asc(s.magazaStokOkutmalari.id));
  const canli = (l: Okutma[]) => l.filter((x) => !x.geriAlinan && !l.some((g) => g.geriAlinan === x.id));
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const gecmis = async (sube: string, action: string) => (await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, sube), eq(s.activityLog.action, action))).orderBy(asc(s.activityLog.id))).map((x) => [x.userName, x.detail]);
  /** Belgenin ürün başına net adetleri ve toplamı */
  const adetler = async (belge: number): Promise<{ [urun: string]: number; toplam: number }> => {
    const l = await okutmalar(belge);
    const out: Record<string, number> = {};
    for (const x of l) out[x.urunId ?? x.barkod!] = (out[x.urunId ?? x.barkod!] ?? 0) + x.adet;
    return { ...Object.fromEntries(Object.entries(out).filter(([, n]) => n !== 0)), toplam: l.reduce((n, x) => n + x.adet, 0) };
  };
  const durum = (kim: Kisi, m: Magaza, belge: number, cihaz = "telefon-1") => b.sayimDurumu(kim, belge, m.id, { cihaz, son: 40, turler: ["sayim", "mal_kabul", "cikis", "transfer"] }, db);
  const red = (p: Promise<unknown>, cumle: string | RegExp) =>
    assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  type Gecis = { adet?: number; bolumId?: number | null; id?: string };
  /** Ekranın yolu: önizle, gördüğünü onayla */
  const gecir = async (kim: Kisi, belge: number, kaynakUrunId: number, urunId: number, x: Gecis = {}) => {
    const { id = randomUUID(), ...secim } = x;
    const o = await dz.barkodDuzeltmesiniOnizle(kim, belge, { kaynakUrunId, urunId, ...secim }, db);
    const istek = { id, kaynakUrunId, urunId, adet: o.adet, kaynakAdet: o.kaynak!.once, ...("bolumId" in secim ? { bolumId: secim.bolumId } : {}) };
    return { id, istek, onizleme: o, sonuc: await dz.barkoduDuzelt(kim, belge, istek, db) };
  };
  const geriAl = (kim: Kisi, belge: number, duzeltmeId: string, id: string = randomUUID()) => dz.barkodDuzeltmesiniGeriAl(kim, belge, { duzeltmeId, id }, db);
  /** Kabul senaryosu: yanlış ürün tek okutmada 10 adet (Raf A1, notuyla, müdürün telefonundan), doğru ürün 3 adet */
  const senaryo = async () => {
    const m = await magaza();
    const belge = await malKabul(m);
    const asil = olay(YANLIS, 10, { bolumId: m.raflar[0], not: "kapı önü" });
    await okut(m.mudur, belge, "telefon-2", asil);
    await okut(m.personel, belge, "telefon-1", olay(DOGRU, 3, { bolumId: m.raflar[0] }));
    return { m, belge, asil: asil.id };
  };

  test("tek okutmadaki 10 adedin 4'ü geçer: 6 ve 7 olur, toplam aynı; yeni satırlar bölümü, anı, kişiyi, cihazı ve notu taşır; Tamamla ve stok doğru", async () => {
    const { m, belge, asil } = await senaryo();
    // Mikrosaniyeli an: kopyada yuvarlanmaz
    await db.execute(sql`update magaza_stok_okutmalari set zaman = zaman - interval '1 hour' + interval '123 microseconds', istemci_zamani = istemci_zamani - interval '456 microseconds' where id = ${asil}`);
    const [once] = (await okutmalar(belge)).filter((x) => x.id === asil);
    const surum = (await belgeOku(belge)).surum;

    const onizleme = await dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kaynakUrunId: m.yanlis, urunId: m.dogru, adet: 4 }, db);
    assert.deepEqual(onizleme, { kod: YANLIS, urun: { id: m.dogru, ad: "Doğru ürün", nitelik: "Grey", barkod: DOGRU, sku: null, engel: null }, okutma: 1, adet: 4, once: 3, sonra: 7, kaynak: { once: 10, sonra: 6 } });
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 10, [m.dogru]: 3, toplam: 13 }, "önizleme yazmaz");

    const { id, sonuc } = await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    assert.deepEqual(sonuc, { adet: 4, toplam: 7, geriAlindi: null });
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 7, toplam: 13 });

    const l = await okutmalar(belge);
    assert.deepEqual(l.find((x) => x.id === asil), once, "asıl okutma silinmez, değişmez");
    const geri = l.filter((x) => x.geriAlinan === asil);
    assert.deepEqual(geri.map((x) => [x.adet, x.urunId, x.bolumId, x.kisiAdi]), [[-10, m.yanlis, m.raflar[0], m.personel.name]], "bir kez geri alınır, düzeltenin adıyla");
    const parcalar = canli(l).filter((x) => x.kisiId === m.mudur.id).sort((x, y) => y.adet - x.adet);
    assert.deepEqual(parcalar.map((x) => [x.adet, x.urunId, x.duzeltmeId]), [[6, m.yanlis, null], [4, m.dogru, id]]);
    const ayni = ({ id: _i, adet: _a, urunId: _u, duzeltmeId: _d, ...x }: Okutma) => (void _i, void _a, void _u, void _d, x);
    for (const x of parcalar) assert.deepEqual(ayni(x), ayni(once), "bölüm, not, an, varış, kişi, cihaz ve okutulan kod aynı");
    const [{ n }] = (await db.execute(sql`select count(distinct (zaman, istemci_zamani, varis_at))::int n from magaza_stok_okutmalari where belge_id = ${belge} and kisi_id = ${m.mudur.id}`)) as unknown as { n: number }[];
    assert.equal(n, 1, "an mikrosaniyesine kadar aynı");
    assert.equal((await belgeOku(belge)).surum, surum, "kasaya giden bir şey yok: sürüm aynı");
    assert.deepEqual(await gecmis(m.id, "Yanlış okutulan ürün düzeltildi"), [[m.personel.name, `Mal kabul #${belge}: Yanlış ürün · Grey (${YANLIS}) → Doğru ürün · Grey (${DOGRU}), 4 adet (10 yerine 6, 3 yerine 7)`]]);

    const d = await durum(m.personel, m, belge);
    assert.deepEqual([d.ozet.adet, d.ozet.urun, d.ozet.bilinmeyen], [13, 2, 0]);
    assert.deepEqual(d.bolumler?.map((x) => [x.ad, x.urun, x.adet]), [["Raf A1", 2, 13], ["Raf A2", 0, 0]]);
    assert.deepEqual(d.duzeltmeler, [{ id, kod: YANLIS, urunId: m.dogru, urun: "Doğru ürün", nitelik: "Grey", adet: 4, kisi: m.personel.name, kaynak: "Yanlış ürün · Grey" }]);
    // Okutan telefonun son okutmaları iki parçayı gösterir, bölünen satırı ve geri almasını göstermez
    const son = (await durum(m.mudur, m, belge, "telefon-2")).son;
    assert.deepEqual(son.map((x) => [x.adet, x.urunId, x.duzeltildi ?? false, x.geriAlindi]).sort((x, y) => Number(y[0]) - Number(x[0])), [[6, m.yanlis, false, false], [4, m.dogru, true, false]]);
    // Bitir ve belge sayfasının cihaz listesinde düzeltme cihaz görünmez
    assert.deepEqual((await b.sayimCihazlari(m.mudur, belge, m.id, db, ["mal_kabul"])).cihazlar.map((x) => x.cihaz).sort(), ["telefon-1", "telefon-2"]);

    await b.belgeyiTamamla(m.personel, belge, db);
    const satirlar = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, belge)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId));
    assert.deepEqual(satirlar.map((x) => [x.urunId, x.sayilan, x.ilkOkutma?.getTime()]), [[m.yanlis, 6, once.zaman.getTime()], [m.dogru, 7, once.zaman.getTime()]], "ilk okutma anı korunur");
    const uygulanan = satirlar.map((r): [number, number] => [r.urunId, r.sayilan]);
    const x = await belgeOku(belge);
    await b.kasaUygulandiYaz(m.id, { belge, surum: x.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan, uygulanmayan: [], bakiyeler: uygulanan, depoBakiyeleri: uygulanan.map(([u, n]): [number, number, number] => [m.depo, u, n]), anahtar: randomUUID() }, db);
    const bakiye = (await bolumYaz.bolumBakiyeleri(db, m.id, { depoIds: [m.depo], urunIds: [m.yanlis, m.dogru] })).get(m.depo);
    assert.deepEqual([[...(bakiye?.get(m.yanlis) ?? [])], [...(bakiye?.get(m.dogru) ?? [])]], [[[m.raflar[0], 6]], [[m.raflar[0], 7]]]);
  });

  test("geri alma sonradan gelen okutmaları korur: geçen 4 adet döner, yeni okutmalar yerinde kalır", async () => {
    const { m, belge } = await senaryo();
    const { id } = await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    await okut(m.mudur, belge, "telefon-2", olay(YANLIS, 2, { bolumId: m.raflar[1] }), olay(DOGRU, 1, { bolumId: m.raflar[1] }));
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 8, [m.dogru]: 8, toplam: 16 });
    assert.deepEqual(await geriAl(m.mudur, belge, id), { kod: YANLIS, adet: 4, eslesen: 0, kaynak: "Yanlış ürün · Grey" });
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 12, [m.dogru]: 4, toplam: 16 });
    assert.ok((await okutmalar(belge)).every((x) => x.duzeltmeId === null), "düzeltmenin işareti kalmaz");
    const d = await durum(m.personel, m, belge);
    assert.deepEqual([d.duzeltmeler, d.bolumler?.map((x) => x.adet)], [undefined, [13, 3]]);
    assert.deepEqual(await gecmis(m.id, "Yanlış ürün düzeltmesi geri alındı"), [[m.mudur.name, `Mal kabul #${belge}: 4 adet yeniden Yanlış ürün · Grey (Doğru ürün · Grey ürününden çıktı)`]]);
    // Geri alınan 4 adet yeniden geçirilebilir
    assert.equal((await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 12 })).sonuc.toplam, 16);
  });

  test("hepsi: bütün cihazların okutmaları geçer, geri alınmışlar yerinde kalır; ürün belgeden kalkar, geri alınca döner", async () => {
    const m = await magaza();
    const belge = await malKabul(m);
    const iptal = olay(YANLIS, 5);
    await okut(m.mudur, belge, "telefon-2", olay(YANLIS, 2, { bolumId: m.raflar[0] }), iptal, olay(YANLIS, -5, { geriAlinan: iptal.id }));
    await okut(m.personel, belge, "telefon-1", olay(YANLIS, 1, { bolumId: m.raflar[1] }), olay(YANLIS, 1, { bolumId: null }));
    const once = await okutmalar(belge);
    // Miktar söylenmezse hepsi; bölüm sorulmaz, her okutma kendi bölümünde kalır
    const { id, onizleme } = await gecir(m.personel, belge, m.yanlis, m.dogru);
    assert.deepEqual([onizleme.okutma, onizleme.adet, onizleme.kaynak, onizleme.once, onizleme.sonra], [3, 4, { once: 4, sonra: 0 }, 0, 4]);
    assert.deepEqual(await adetler(belge), { [m.dogru]: 4, toplam: 4 });
    const l = await okutmalar(belge);
    assert.equal(l.length, once.length, "bölünen satır yok, yeni satır yazılmaz");
    assert.deepEqual(l.map((x) => ({ ...x, urunId: m.yanlis, duzeltmeId: null })), once, "okutmanın yalnız ürünü ve düzeltmesi değişir");
    const d = await durum(m.personel, m, belge);
    assert.deepEqual([d.bolumler?.map((x) => x.adet), d.bolumsuz], [[2, 1], { urun: 1, adet: 1 }]);
    await geriAl(m.personel, belge, id);
    assert.deepEqual(await okutmalar(belge), once, "tam önceki hali");
  });

  test("iki bölüm: bir kısmı geçecekse hangi bölümden olduğu sorulur, yalnız oradan geçer; en yeni okutma önce", async () => {
    const m = await magaza();
    const belge = await malKabul(m);
    const an = (dk: number) => new Date(Date.now() - dk * 60_000).toISOString();
    await db.update(s.magazaStokBelgeleri).set({ acildiAt: new Date(Date.now() - 3_600_000) }).where(eq(s.magazaStokBelgeleri.id, belge));
    const [eski, orta, yeni, obur] = [olay(YANLIS, 3, { bolumId: m.raflar[0], zaman: an(30) }), olay(YANLIS, 5, { bolumId: m.raflar[0], zaman: an(20) }), olay(YANLIS, 2, { bolumId: m.raflar[0], zaman: an(10) }), olay(YANLIS, 6, { bolumId: m.raflar[1], zaman: an(5) })];
    await okut(m.mudur, belge, "telefon-2", yeni, eski, obur, orta);
    const kaynak = await dz.duzeltmeKaynagi(m.personel, belge, m.yanlis, db);
    assert.deepEqual(kaynak, {
      urun: { id: m.yanlis, ad: "Yanlış ürün", nitelik: "Grey", barkod: YANLIS, sku: null, engel: null },
      adet: 16,
      gecebilir: 16,
      bolumler: [{ id: m.raflar[0], ad: "Raf A1", adet: 10 }, { id: m.raflar[1], ad: "Raf A2", adet: 6 }],
    });
    const secim = { kaynakUrunId: m.yanlis, urunId: m.dogru, adet: 4 };
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, secim, db), M.bolumSec);
    await red(dz.barkoduDuzelt(m.personel, belge, { ...secim, id: randomUUID(), kaynakAdet: 16 }, db), M.bolumSec);
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { ...secim, adet: 11, bolumId: m.raflar[0] }, db), M.bolumdeAz(10));
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { ...secim, bolumId: null }, db), M.bolumdeAz(0));
    // Raf A1'den 4: 2 adetlik en yeni okutma tam, 5 adetlik ortadaki 3 + 2 bölünür; en eskisi (ilk okutma anı) kalır
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4, bolumId: m.raflar[0] });
    const l = canli(await okutmalar(belge));
    assert.deepEqual(l.filter((x) => x.urunId === m.dogru).map((x) => [x.adet, x.bolumId, x.istemciZamani.toISOString()]).sort((x, y) => String(x[2]).localeCompare(String(y[2]))), [[2, m.raflar[0], orta.zaman], [2, m.raflar[0], yeni.zaman]]);
    assert.deepEqual(l.filter((x) => x.urunId === m.yanlis).map((x) => [x.adet, x.bolumId, x.istemciZamani.toISOString()]).sort((x, y) => String(x[2]).localeCompare(String(y[2]))), [[3, m.raflar[0], eski.zaman], [3, m.raflar[0], orta.zaman], [6, m.raflar[1], obur.zaman]]);
    assert.deepEqual((await durum(m.personel, m, belge)).bolumler?.map((x) => [x.ad, x.adet]), [["Raf A1", 10], ["Raf A2", 6]], "bölümlerin toplamı değişmez");
    // Bir bölümün hepsi de bölüm seçilerek geçer
    await gecir(m.personel, belge, m.yanlis, m.ucuncu, { adet: 6, bolumId: m.raflar[1] });
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 4, [m.ucuncu]: 6, toplam: 16 });
    // Tek bölümde kaldı: artık sorulmaz
    assert.deepEqual((await dz.duzeltmeKaynagi(m.personel, belge, m.yanlis, db)).bolumler, []);
    await gecir(m.personel, belge, m.yanlis, m.ucuncu, { adet: 1 });
  });

  test("başka telefonda bekleyen geri alma bölünen okutmayı bulur: iki parçası da geri alınır, iki ürünün toplamı da döner", async () => {
    const { m, belge, asil } = await senaryo();
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    const geri = olay(YANLIS, -10, { geriAlinan: asil });
    const r = await okut(m.mudur, belge, "telefon-2", geri);
    assert.deepEqual([r.yazilan, r.yinelenen, r.reddedilen, r.sonuclar.map((x) => [x.id, x.durum])], [1, 0, [], [[geri.id, "yazildi"]]], "telefon tek yanıt alır");
    assert.deepEqual(await adetler(belge), { [m.dogru]: 3, toplam: 3 });
    // Yanıtı kaybolan geri alma yeniden gelir: bir kez işler, yine iki ürünü de söyler
    const tekrar = await okut(m.mudur, belge, "telefon-2", geri);
    assert.deepEqual([tekrar.yazilan, tekrar.yinelenen], [0, 1]);
    for (const x of [r, tekrar]) assert.deepEqual([...new Set([...x.sonuclar.flatMap((y) => y.urunId ?? []), ...(x.ekUrunler ?? [])])].sort(), [m.yanlis, m.dogru].sort());
    assert.deepEqual((await okut(m.personel, belge, "telefon-1", olay(YANLIS, -10, { geriAlinan: asil }))).reddedilen.map((x) => x.neden), ["zaten_geri_alindi"]);
    assert.deepEqual((await okut(m.personel, belge, "telefon-1", olay(YANLIS, -4, { geriAlinan: asil }))).reddedilen.length, 1);
    assert.deepEqual(await adetler(belge), { [m.dogru]: 3, toplam: 3 });
  });

  test("bekleyen geri alma: parçalardan biri geri alınmışsa kalanı, iki kez bölünmüşse hepsi, düzeltme geri alındıysa yine tamamı düşer", async () => {
    const biri = await senaryo();
    await gecir(biri.m.personel, biri.belge, biri.m.yanlis, biri.m.dogru, { adet: 4 });
    const gecen = canli(await okutmalar(biri.belge)).find((x) => x.adet === 4)!;
    await okut(biri.m.mudur, biri.belge, "telefon-2", olay(YANLIS, -4, { geriAlinan: gecen.id }));
    await okut(biri.m.mudur, biri.belge, "telefon-3", olay(YANLIS, -10, { geriAlinan: biri.asil }));
    assert.deepEqual(await adetler(biri.belge), { [biri.m.dogru]: 3, toplam: 3 });

    const iki = await senaryo();
    await gecir(iki.m.personel, iki.belge, iki.m.yanlis, iki.m.dogru, { adet: 4 });
    await gecir(iki.m.personel, iki.belge, iki.m.yanlis, iki.m.ucuncu, { adet: 2 });
    assert.deepEqual(await adetler(iki.belge), { [iki.m.yanlis]: 4, [iki.m.dogru]: 7, [iki.m.ucuncu]: 2, toplam: 13 });
    const r = await okut(iki.m.mudur, iki.belge, "telefon-2", olay(YANLIS, -10, { geriAlinan: iki.asil }));
    assert.deepEqual([r.yazilan, await adetler(iki.belge)], [1, { [iki.m.dogru]: 3, toplam: 3 }]);

    const donen = await senaryo();
    const { id } = await gecir(donen.m.personel, donen.belge, donen.m.yanlis, donen.m.dogru, { adet: 4 });
    await geriAl(donen.m.personel, donen.belge, id);
    await okut(donen.m.mudur, donen.belge, "telefon-2", olay(YANLIS, -10, { geriAlinan: donen.asil }));
    assert.deepEqual(await adetler(donen.belge), { [donen.m.dogru]: 3, toplam: 3 });
  });

  test("telefonda bekleyen yeni adet: bölünen okutmada açık cümleyle reddedilir, sıfırsa geri alır; parçanın adedi düzelir ve düzeltmesiyle döner", async () => {
    const { m, belge, asil } = await senaryo();
    const { id } = await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    const adet = (olayId: string, yeniAdet: number) => {
      const an = new Date().toISOString();
      return b.adetDuzelt(m.mudur, belge, { olayId, yeniAdet, geriAlmaId: randomUUID(), yeniOlayId: yeniAdet ? randomUUID() : null, cihaz: "telefon-2", zaman: an, gonderim: an }, db);
    };
    await red(adet(asil, 8), OKUTMA_RED_NEDENLERI.okutma_bolundu);
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 7, toplam: 13 }, "reddedilen istek yazmaz");
    const gecen = canli(await okutmalar(belge)).find((x) => x.adet === 4)!;
    await adet(gecen.id, 5);
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 8, toplam: 14 });
    assert.deepEqual((await geriAl(m.personel, belge, id)).adet, 5, "düzeltilen adet düzeltmesiyle döner");
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 11, [m.dogru]: 3, toplam: 14 });

    const sifir = await senaryo();
    await gecir(sifir.m.personel, sifir.belge, sifir.m.yanlis, sifir.m.dogru, { adet: 4 });
    const an = new Date().toISOString();
    await b.adetDuzelt(sifir.m.mudur, sifir.belge, { olayId: sifir.asil, yeniAdet: 0, geriAlmaId: randomUUID(), cihaz: "telefon-2", zaman: an, gonderim: an }, db);
    assert.deepEqual(await adetler(sifir.belge), { [sifir.m.dogru]: 3, toplam: 3 });
    // Eski ekrandaki satırın bölümü değiştirilirse parçalarınki değişir
    const bolum = await senaryo();
    await gecir(bolum.m.personel, bolum.belge, bolum.m.yanlis, bolum.m.dogru, { adet: 4 });
    assert.equal((await b.okutmaBolumuDegistir(bolum.m.mudur, bolum.belge, { okutmaId: bolum.asil }, bolum.m.raflar[1], db)).okutma, 2);
    assert.deepEqual((await durum(bolum.m.personel, bolum.m, bolum.belge)).bolumler?.map((x) => x.adet), [3, 10]);
  });

  test("telefonun ucu: bölünen okutmanın geri alması iki ürünün güncel toplamıyla yanıtlanır, bekleyen yeni adet koduyla reddedilir", async () => {
    const { m, belge, asil } = await senaryo();
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    const [{ sv }] = await db.select({ sv: s.users.sessionVersion }).from(s.users).where(eq(s.users.id, m.mudur.id));
    cerezler.set(session.SESSION_COOKIE, await session.signSession({ sub: String(m.mudur.id), name: m.mudur.name, role: m.mudur.role, sv }));
    const gonder = async (govde: Record<string, unknown>) => {
      const an = new Date().toISOString();
      const r = await olaylarUcu.POST(new Request(`https://${HOST}/api/magaza/sayim/olaylar`, { method: "POST", headers: { host: HOST, origin: `https://${HOST}`, "content-type": "application/json" }, body: JSON.stringify({ v: 1, sube: m.id, belge, kisi: m.mudur.id, cihaz: "telefon-2-0000000000", cihazAdi: null, gonderim: an, ...govde }) }));
      assert.equal(r.status, 200);
      return (await r.json()) as import("../src/lib/perakende/sayim-ucu").SayimOlayYaniti;
    };
    const an = new Date().toISOString();
    const [geriAlmaId, yeniOlayId] = [randomUUID(), randomUUID()];
    const adet = await gonder({ duzeltme: { olayId: asil, yeniAdet: 8, geriAlmaId, yeniOlayId, zaman: an } });
    assert.deepEqual(adet.sonuclar.map((x) => [x.id, x.durum, x.kod]), [[geriAlmaId, "reddedildi", "okutma_bolundu"], [yeniOlayId, "reddedildi", "okutma_bolundu"]]);
    const geri = { id: randomUUID(), barkod: YANLIS, adet: -10, geriAlinan: asil, bolum: null, zaman: an };
    for (const durum of ["yazildi", "yinelenen"]) {
      const y = await gonder({ olaylar: [geri] });
      assert.deepEqual(y.sonuclar.map((x) => [x.id, x.durum]), [[geri.id, durum]]);
      assert.deepEqual(y.urunler.map((x) => [x.urunId, x.sayilan]).sort(), [[m.yanlis, 0], [m.dogru, 3]].sort(), durum);
    }
    cerezler.clear();
  });

  test("kamera listesinde bekleyen yeni adet (geri alma ve ekleme aynı anda): okutma bölündüyse ikisi de koduyla reddedilir, geçen adet kaybolmaz", async () => {
    const { m, belge, asil } = await senaryo();
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    const an = (sn: number) => new Date(Date.now() + sn).toISOString();
    // Eksiye iki kez basıldı: 10 yerine 9, sonra 9 yerine 8; arada başka ürün okutuldu
    const [dokuz, sekiz] = [olay(YANLIS, 9, { zaman: an(-300) }), olay(YANLIS, 8, { zaman: an(-100) })];
    const baska = olay(UCUNCU, 1, { zaman: an(-200) });
    const r = await okut(m.mudur, belge, "telefon-2", olay(YANLIS, -10, { geriAlinan: asil, zaman: dokuz.zaman }), dokuz, baska, olay(YANLIS, -9, { geriAlinan: dokuz.id, zaman: sekiz.zaman }), sekiz);
    assert.deepEqual(r.reddedilen.map((x) => x.neden), Array(4).fill("okutma_bolundu"));
    assert.deepEqual(r.sonuclar.map((x) => [x.id, x.durum]), [[baska.id, "yazildi"]]);
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 7, [m.ucuncu]: 1, toplam: 14 });
    // Geri alıp sonra yeniden okutmak adet değişikliği değildir
    await okut(m.mudur, belge, "telefon-2", olay(YANLIS, -10, { geriAlinan: asil, zaman: an(-50) }), olay(YANLIS, 2, { zaman: an(-10) }));
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 2, [m.dogru]: 3, [m.ucuncu]: 1, toplam: 6 });
  });

  test("reddedilen yeni adedin üstüne yapılan değişiklik sonraki gönderimle gelirse de reddedilir: belgenin toplamı şişmez", async () => {
    const { m, belge, asil } = await senaryo();
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    const an = (sn: number) => new Date(Date.now() + sn).toISOString();
    const [dokuz, sekiz] = [olay(YANLIS, 9, { zaman: an(-300) }), olay(YANLIS, 8, { zaman: an(-100) })];
    await okut(m.mudur, belge, "telefon-2", olay(YANLIS, -10, { geriAlinan: asil, zaman: dokuz.zaman }), dokuz);
    // İkinci basış ilk gönderim yoldayken kuyruğa girdi; aynı gönderim yinelenir
    const ikinci = [olay(YANLIS, -9, { geriAlinan: dokuz.id, zaman: sekiz.zaman }), sekiz];
    for (let i = 0; i < 2; i++) assert.deepEqual((await okut(m.mudur, belge, "telefon-2", ...ikinci)).reddedilen.map((x) => x.neden), Array(2).fill("okutma_bolundu"));
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 7, toplam: 13 });
  });

  test("bölünen okutması olan belgede, belge kapalıyken kayda geçmiş okutmanın yeni adedi belge açılınca yazılır", async () => {
    const m = await magaza();
    const belge = (await b.belgeAc(m.mudur, m.id, { tur: "sayim", kapsam: "tam", depo: m.depo }, db)).id;
    await okut(m.personel, belge, "telefon-1", olay(YANLIS, 10));
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    // Onaylanmış sayım kasanın isteğiyle yeniden açılır; burada yalnız durumu değişir
    const durumYap = (durum: "onaylandi" | "sayiliyor") => db.update(s.magazaStokBelgeleri).set({ durum }).where(eq(s.magazaStokBelgeleri.id, belge));
    await durumYap("onaylandi");
    const gec = olay(UCUNCU, 5);
    await red(okut(m.mudur, belge, "telefon-2", gec), BELGE_KAPALI);
    await durumYap("sayiliyor");
    const zaman = new Date().toISOString();
    const r = await okut(m.mudur, belge, "telefon-2", olay(UCUNCU, -5, { geriAlinan: gec.id, zaman }), olay(UCUNCU, 3, { zaman }));
    assert.deepEqual(r.reddedilen.map((x) => x.neden), ["geri_alinan_yok"]);
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 4, [m.ucuncu]: 3, toplam: 13 });
    assert.deepEqual(await b.yazilmayanOkutmalar(m.mudur, belge, m.id, db), [], "yetkilinin kartında kalmaz");
  });

  test("belge tamamlandıktan sonra gelen geri alma: yazılmayan okutmalar kaydında iki ürün de kendi adediyle", async () => {
    const { m, belge, asil } = await senaryo();
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    await b.belgeyiTamamla(m.personel, belge, db);
    const once = await okutmalar(belge);
    const geri = olay(YANLIS, -10, { geriAlinan: asil });
    for (let i = 0; i < 2; i++) await red(okut(m.mudur, belge, "telefon-2", geri), BELGE_KAPALI);
    assert.deepEqual(await okutmalar(belge), once, "belgeye yazılmaz");
    const kayit = (await belgeOku(belge)).kasaBildirimleri?.yazilmayan?.cihazlar ?? [];
    assert.deepEqual(kayit.flatMap((c) => c.satirlar).sort((x, y) => x[2] - y[2]), [[YANLIS, m.yanlis, -6], [DOGRU, m.dogru, -4]], "yinelenen gönderim bir kez");

    // Elle yeni adet: hangi parçanın olduğu bilinmez, okutulan ürünün farkı kayda geçer
    const x = await senaryo();
    await gecir(x.m.personel, x.belge, x.m.yanlis, x.m.dogru, { adet: 4 });
    await b.belgeyiTamamla(x.m.personel, x.belge, db);
    const an = new Date().toISOString();
    const yeniAdet = { olayId: x.asil, yeniAdet: 8, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: "telefon-2", zaman: an, gonderim: an };
    for (let i = 0; i < 2; i++) await red(b.adetDuzelt(x.m.mudur, x.belge, yeniAdet, db), BELGE_KAPALI);
    assert.deepEqual(((await belgeOku(x.belge)).kasaBildirimleri?.yazilmayan?.cihazlar ?? []).flatMap((c) => c.satirlar), [[YANLIS, x.m.yanlis, -2]], "10 yerine 8");

    // Geçen 4 daha önce geri alınmış: belgede 6 duruyor, yeni adet 8 ise eksik 2'dir
    const y = await senaryo();
    await gecir(y.m.personel, y.belge, y.m.yanlis, y.m.dogru, { adet: 4 });
    const gecen = canli(await okutmalar(y.belge)).find((o) => o.adet === 4)!;
    await okut(y.m.personel, y.belge, "telefon-1", olay(YANLIS, -4, { geriAlinan: gecen.id }));
    await b.belgeyiTamamla(y.m.personel, y.belge, db);
    await red(b.adetDuzelt(y.m.mudur, y.belge, { ...yeniAdet, olayId: y.asil, geriAlmaId: randomUUID(), yeniOlayId: randomUUID() }, db), BELGE_KAPALI);
    assert.deepEqual(((await belgeOku(y.belge)).kasaBildirimleri?.yazilmayan?.cihazlar ?? []).flatMap((c) => c.satirlar), [[YANLIS, y.m.yanlis, 2]], "6 yerine 8");
  });

  test("yanıtı kaybolan istek aynı kimlikle yeniden gelir: bir kez böler; geri alınmışsa ne olduğunu söyler", async () => {
    const { m, belge } = await senaryo();
    const { istek, sonuc } = await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    const l = await okutmalar(belge);
    assert.deepEqual(await dz.barkoduDuzelt(m.personel, belge, istek, db), sonuc);
    assert.deepEqual(await okutmalar(belge), l);
    await red(dz.barkoduDuzelt(m.personel, belge, { ...istek, urunId: m.ucuncu }, db), M.gecersiz);
    await red(dz.barkoduDuzelt(m.personel, belge, { ...istek, kaynakUrunId: m.ucuncu }, db), M.gecersiz);
    await red(dz.barkoduDuzelt(m.personel, belge, { id: istek.id, kod: YANLIS, urunId: m.dogru, okutma: 1, adet: 4 }, db), M.gecersiz);
    const geriId = randomUUID();
    const g = await geriAl(m.personel, belge, istek.id, geriId);
    assert.deepEqual(await geriAl(m.personel, belge, istek.id, geriId), g);
    assert.deepEqual(await dz.barkoduDuzelt(m.personel, belge, istek, db), { adet: 4, toplam: 3, geriAlindi: m.personel.name });
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 10, [m.dogru]: 3, toplam: 13 });
    assert.deepEqual([(await gecmis(m.id, "Yanlış okutulan ürün düzeltildi")).length, (await gecmis(m.id, "Yanlış ürün düzeltmesi geri alındı")).length], [1, 1]);
    await red(geriAl(m.mudur, belge, istek.id), M.zatenGeriAlindi(m.personel.name));
    // Belge arada tamamlanmış olsa da ilkinin sonucu döner
    const son = await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 1 });
    await b.belgeyiTamamla(m.personel, belge, db);
    assert.deepEqual(await dz.barkoduDuzelt(m.personel, belge, son.istek, db), son.sonuc);
  });

  test("aynı anda iki kişi: biri yazar, öteki yeni sayıyı görür; hepsi geçtiyse kimin neye geçirdiğini okur", async () => {
    const { m, belge } = await senaryo();
    const istek = (urunId: number, adet: number) => ({ id: randomUUID(), kaynakUrunId: m.yanlis, urunId, adet, kaynakAdet: 10 });
    const iki = await Promise.allSettled([dz.barkoduDuzelt(m.personel, belge, istek(m.dogru, 4), db), dz.barkoduDuzelt(m.mudur, belge, istek(m.dogru, 4), db)]);
    assert.deepEqual(iki.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((iki.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message, M.urunOkutmasiDegisti(6));
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 7, toplam: 13 });

    await gecir(m.personel, belge, m.yanlis, m.ucuncu);
    await red(dz.barkoduDuzelt(m.mudur, belge, { ...istek(m.dogru, 6), kaynakAdet: 6 }, db), M.urunuBaskasiDuzeltti(m.personel.name, "Üçüncü ürün"));
    await red(dz.duzeltmeKaynagi(m.mudur, belge, m.yanlis, db), M.urunuBaskasiDuzeltti(m.personel.name, "Üçüncü ürün"));
    // Önizlemeden sonra okutma geldi: yazılmaz
    await okut(m.personel, belge, "telefon-1", olay(YANLIS, 2));
    const o = await dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kaynakUrunId: m.yanlis, urunId: m.dogru }, db);
    await okut(m.mudur, belge, "telefon-2", olay(YANLIS, 5));
    await red(dz.barkoduDuzelt(m.personel, belge, { id: randomUUID(), kaynakUrunId: m.yanlis, urunId: m.dogru, adet: o.adet, kaynakAdet: o.kaynak!.once }, db), M.urunOkutmasiDegisti(7));
  });

  test("daha önce düzeltilmiş okutma ikinci kez geçirilmez: önce düzeltmesi geri alınır; bilinmeyen kodun düzeltmesi de öyle", async () => {
    const { m, belge } = await senaryo();
    const ilk = await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    assert.deepEqual(await dz.duzeltmeKaynagi(m.personel, belge, m.dogru, db).then((x) => [x.adet, x.gecebilir]), [7, 3]);
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kaynakUrunId: m.dogru, urunId: m.ucuncu, adet: 5 }, db), M.duzeltilmisVar(3));
    // Miktar söylenmezse geçebilenlerin hepsi
    assert.deepEqual((await gecir(m.personel, belge, m.dogru, m.ucuncu)).onizleme.kaynak, { once: 7, sonra: 4 });
    await red(dz.duzeltmeKaynagi(m.personel, belge, m.dogru, db), M.hepsiDuzeltilmis);
    await geriAl(m.personel, belge, ilk.id);
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 10, [m.ucuncu]: 3, toplam: 13 });

    await okut(m.personel, belge, "telefon-1", olay(KOLI, 7));
    const o = await dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kod: KOLI, urunId: m.dogru }, db);
    await dz.barkoduDuzelt(m.personel, belge, { id: randomUUID(), kod: KOLI, urunId: m.dogru, okutma: o.okutma, adet: o.adet }, db);
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kaynakUrunId: m.dogru, urunId: m.ucuncu }, db), M.hepsiDuzeltilmis);
    // Bilinmeyen kodun cümlesi ürün düzeltmesinden etkilenmez
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kod: YANLIS, urunId: m.dogru }, db), M.beklemiyor);
  });

  test("aynı ürün, arşivdeki, metreyle satılan ve başka mağazanın ürünü, sınırı aşan ve belgedekinden çok adet reddedilir", async () => {
    const { m, belge } = await senaryo();
    const obur = await magaza();
    const arsiv = await urunEkle(m.id, "Eski ürün", "8680000000044");
    await k.urunArsivle(ana, m.id, arsiv, true, db);
    const metre = await urunEkle(m.id, "Kumaş", "8680000000051", { satisBirimi: "metre" });
    const dolu = await urunEkle(m.id, "Dolu ürün", "8680000000068");
    await db.insert(s.magazaStokOkutmalari).values({ id: randomUUID(), belgeId: belge, urunId: dolu, barkod: "8680000000068", barkodNorm: "8680000000068", adet: SATIR_TOPLAM_EN_COK - 3, cihaz: "telefon-1", zaman: new Date(), istemciZamani: new Date() });
    const once = await okutmalar(belge);
    for (const [secim, cumle] of [
      [{ urunId: m.yanlis }, M.ayniUrun],
      [{ urunId: arsiv }, M.arsivde],
      [{ urunId: metre }, M.birim],
      [{ urunId: obur.dogru }, M.urunYok],
      [{ urunId: dolu }, M.cok(SATIR_TOPLAM_EN_COK)],
      [{ urunId: m.dogru, adet: 11 }, M.urundeAz(10)],
      [{ urunId: m.dogru, adet: 0 }, M.gecersiz],
      [{ urunId: m.dogru, adet: 1.5 }, M.gecersiz],
      [{ urunId: m.dogru, kaynakUrunId: m.ucuncu }, M.urunBeklemiyor],
      [{ urunId: m.dogru, kaynakUrunId: obur.yanlis }, M.urunBeklemiyor],
    ] as [Record<string, number>, string][]) {
      await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kaynakUrunId: m.yanlis, adet: 4, ...secim }, db), cumle);
      await red(dz.barkoduDuzelt(m.personel, belge, { id: randomUUID(), kaynakUrunId: m.yanlis, adet: 4, kaynakAdet: 10, ...secim }, db), cumle);
    }
    await red(dz.barkoduDuzelt(obur.personel, belge, { id: randomUUID(), kaynakUrunId: m.yanlis, urunId: m.dogru, adet: 4, kaynakAdet: 10 }, db), b.BELGE_YOK);
    await red(dz.duzeltmeKaynagi(obur.mudur, belge, m.yanlis, db), b.BELGE_YOK);
    await red(dz.duzeltmeKaynagi({ ...m.personel, branchId: null }, belge, m.yanlis, db), b.STOK_SUBESIZ);
    assert.deepEqual(await okutmalar(belge), once, "hiçbiri yazmadı");
    // Yanlış okutulan ürünün arşivde olması engel değildir: Tamamla'nın engeli böyle kalkar
    await k.urunArsivle(ana, m.id, m.yanlis, true, db);
    await gecir(m.personel, belge, m.yanlis, m.dogru);
    assert.deepEqual((await adetler(belge))[m.dogru], 13);
    // Geri alma ürünün toplamını sınırın üstüne çıkaramaz
    const son = (await belgeOku(belge)).barkodDuzeltmeleri!.at(-1)!.id;
    await db.insert(s.magazaStokOkutmalari).values({ id: randomUUID(), belgeId: belge, urunId: m.yanlis, barkod: YANLIS, barkodNorm: YANLIS, adet: SATIR_TOPLAM_EN_COK - 3, cihaz: "telefon-1", zaman: new Date(), istemciZamani: new Date() });
    await red(geriAl(m.personel, belge, son), M.cok(SATIR_TOPLAM_EN_COK));
  });

  test("dört belge türünde çalışır; okutmaya kapanan belgede ne geçer ne geri alınır, incelemedeki sayımda Saymaya devam açar", async () => {
    const m = await magaza();
    const turler = {
      mal_kabul: { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-9", tedarikciAdi: "Örnek" },
      cikis: { tur: "cikis", neden: "hasar" },
      transfer: { tur: "transfer", depo: null, hedefDepo: m.depo },
      sayim: { tur: "sayim", kapsam: "tam" },
    } as const;
    for (const [tur, girdi] of Object.entries(turler)) {
      const belge = (await b.belgeAc(m.mudur, m.id, girdi as Parameters<typeof b.belgeAc>[2], db)).id;
      await okut(m.personel, belge, "telefon-1", olay(YANLIS, 10), olay(DOGRU, 3));
      const { id } = await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
      assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 7, toplam: 13 }, tur);
      if (tur === "sayim") await b.sayimiBitir(m.personel, belge, db);
      else await b.belgeyiTamamla(m.mudur, belge, db);
      const kapali = async () => {
        await red(geriAl(m.personel, belge, id), BELGE_KAPALI);
        await red(dz.duzeltmeKaynagi(m.personel, belge, m.yanlis, db), BELGE_KAPALI);
        await red(dz.barkodDuzeltmesiniOnizle(m.personel, belge, { kaynakUrunId: m.yanlis, urunId: m.dogru, adet: 1 }, db), BELGE_KAPALI);
        await red(dz.barkoduDuzelt(m.personel, belge, { id: randomUUID(), kaynakUrunId: m.yanlis, urunId: m.dogru, adet: 1, kaynakAdet: 6 }, db), BELGE_KAPALI);
      };
      await kapali();
      assert.deepEqual((await dz.duzeltmeleriOku(m.personel, belge, db)).map((x) => [x.kaynak, x.urunId, x.adet]), [["Yanlış ürün · Grey", m.dogru, 4]], `${tur}: kapanınca da okunur`);
      if (tur !== "sayim") continue;
      const { surum } = await belgeOku(belge);
      await b.kasaSonucuYaz(m.id, { belge, surum, kasa: KASA, egitim: false, satirlar: [[m.yanlis, 9, 6, 0], [m.dogru, 40, 7, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
      assert.equal((await belgeOku(belge)).durum, "incelemede");
      await kapali();
      await b.saymayaDevam(m.mudur, belge, db);
      await geriAl(m.personel, belge, id);
      assert.deepEqual(await adetler(belge), { [m.yanlis]: 10, [m.dogru]: 3, toplam: 13 });
    }
  });

  test("kör sayım: hiçbir yanıtta beklenen, fark, stok ya da fiyat yok; bölüm sayımında bölümün adedi de yok", async () => {
    const m = await magaza();
    const sayim = (await b.belgeAc(m.personel, m.id, { tur: "sayim", kapsam: "bolum", depo: m.depo, bolumler: m.raflar }, db)).id;
    await okut(m.personel, sayim, "telefon-1", olay(YANLIS, 10, { bolumId: m.raflar[0] }), olay(YANLIS, 1, { bolumId: m.raflar[1] }));
    // Kasa beklenenleri bildirdi, sayım yeniden açıldı: rakamlar belgede var, sayana gitmez
    const { surum } = await b.sayimiBitir(m.personel, sayim, db);
    await b.kasaSonucuYaz(m.id, { belge: sayim, surum, kasa: KASA, egitim: false, satirlar: [[m.yanlis, 7331, 11, 0]], sayilmayanlar: [[m.dogru, 8442]], kasadaYok: [], disarida: 0 }, db);
    await b.saymayaDevam(m.mudur, sayim, db);
    const kaynak = await dz.duzeltmeKaynagi(m.personel, sayim, m.yanlis, db);
    assert.deepEqual(kaynak.bolumler, [{ id: m.raflar[0], ad: "Raf A1", adet: null }, { id: m.raflar[1], ad: "Raf A2", adet: null }]);
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, sayim, { kaynakUrunId: m.yanlis, urunId: m.dogru, adet: 5, bolumId: m.raflar[1] }, db), M.bolumdeYetmiyor);
    for (const bolumId of [m.raflar[1], null]) await red(dz.barkodDuzeltmesiniOnizle(m.personel, sayim, { kaynakUrunId: m.yanlis, urunId: m.dogru, bolumId }, db), M.gecersiz);
    const { onizleme, sonuc, id } = await gecir(m.personel, sayim, m.yanlis, m.dogru, { adet: 4, bolumId: m.raflar[0] });
    const metin = JSON.stringify([kaynak, onizleme, sonuc, (await durum(m.personel, m, sayim)).duzeltmeler, await geriAl(m.personel, sayim, id)]);
    for (const x of ["7331", "8442", "beklenen", "fark", "stok\"", "fiyat", "bakiye"]) assert.ok(!metin.includes(x), x);
    assert.deepEqual([Object.keys(onizleme).sort(), Object.keys(kaynak).sort()], [["adet", "kaynak", "kod", "okutma", "once", "sonra", "urun"], ["adet", "bolumler", "gecebilir", "urun"]]);
  });

  test("bölüm sayımı: baştan sayılan ürün bölünen okutmanın yeni satırlarını sayar; ondan önceki okutma ona geçmez, geri de dönmez", async () => {
    const m = await magaza();
    const sayim = (await b.belgeAc(m.personel, m.id, { tur: "sayim", kapsam: "bolum", depo: m.depo, bolumler: m.raflar }, db)).id;
    await okut(m.personel, sayim, "telefon-1", olay(YANLIS, 10, { bolumId: m.raflar[0] }), olay(UCUNCU, 5, { bolumId: m.raflar[1] }), olay(DOGRU, 3, { bolumId: m.raflar[1] }));
    // Üçüncünün 2'si yanlış ürüne geçmişken yanlış ürün baştan saydırılır: geçen de eskidir, geri alınır
    const ilk = await gecir(m.personel, sayim, m.ucuncu, m.yanlis, { adet: 2 });
    const obur = await gecir(m.personel, sayim, m.yanlis, m.ucuncu, { adet: 3 });
    const { surum } = await b.sayimiBitir(m.personel, sayim, db);
    await b.kasaSonucuYaz(m.id, { belge: sayim, surum, kasa: KASA, egitim: false, satirlar: [[m.yanlis, 0, 9, 0], [m.ucuncu, 0, 6, 0], [m.dogru, 0, 3, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    await bs.urunleriBastanSay(m.mudur, sayim, { surum: (await belgeOku(sayim)).surum, urunler: [m.yanlis] }, db);
    assert.deepEqual(await adetler(sayim), { [m.ucuncu]: 6, [m.dogru]: 3, toplam: 9 });
    // Baştan say'dan önceki okutmalar yanlış ürüne ne geçirilir ne geri döner: kendiliğinden geri alınır, adet kaybolurdu
    await red(dz.barkodDuzeltmesiniOnizle(m.personel, sayim, { kaynakUrunId: m.dogru, urunId: m.yanlis }, db), M.urunBastanSayiliyor);
    await red(geriAl(m.personel, sayim, obur.id), M.kaynakBastanSayiliyor("Yanlış ürün · Grey"));
    assert.deepEqual(await adetler(sayim), { [m.ucuncu]: 6, [m.dogru]: 3, toplam: 9 });
    void ilk;

    // Yeniden okutuldu, bir kısmı yine yanlışmış: yeni satırlar baştan say anından sonradır, sayılır
    await okut(m.personel, sayim, "telefon-1", olay(YANLIS, 8, { bolumId: m.raflar[0] }));
    const { id } = await gecir(m.personel, sayim, m.yanlis, m.dogru, { adet: 3 });
    assert.deepEqual(await adetler(sayim), { [m.yanlis]: 5, [m.ucuncu]: 6, [m.dogru]: 6, toplam: 17 });
    await okut(m.mudur, sayim, "telefon-2", olay(UCUNCU, 1, { bolumId: m.raflar[1] }));
    assert.deepEqual(await adetler(sayim), { [m.yanlis]: 5, [m.ucuncu]: 7, [m.dogru]: 6, toplam: 18 }, "sonraki okutma yeni satırları geri almaz");
    await geriAl(m.personel, sayim, id);
    assert.deepEqual(await adetler(sayim), { [m.yanlis]: 8, [m.ucuncu]: 7, [m.dogru]: 3, toplam: 18 });
    // Onaylayanın "sonradan gelen eski okutma" sayısı bölünmeyi saymaz
    const son = await b.sayimiBitir(m.personel, sayim, db);
    await b.kasaSonucuYaz(m.id, { belge: sayim, surum: son.surum, kasa: KASA, egitim: false, satirlar: [[m.yanlis, 0, 8, 0], [m.ucuncu, 0, 7, 0], [m.dogru, 0, 3, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    assert.equal((await bs.bolumOnayiOku(m.mudur, sayim, m.id, db))?.eskiOkutma, 0);
  });

  test("dosyadan eklenen satır: bölünür, dosya yeniden yüklenince ikinci kez yazılmaz, dosya geri alınınca parçaları da gider", async () => {
    const m = await magaza();
    const belge = await malKabul(m);
    const dosya = { ad: "ceki.csv", bayt: new TextEncoder().encode(`barkod;adet\n${YANLIS};10\n${DOGRU};3\n`) };
    const yukle = async () => {
      const o = await sd.malKabulDosyasiOnizle(m.mudur, m.id, belge, dosya, db);
      assert.ok(o.tur === "onizleme", JSON.stringify(o));
      return sd.malKabulDosyasiUygula(m.mudur, m.id, belge, dosya, { ozet: o.ozet, atla: true }, db);
    };
    const ilk = await yukle();
    assert.equal(ilk.yazilan, 2);
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 7, toplam: 13 });
    await yukle().catch((e: Error) => assert.equal(e.constructor.name, "UserError", e.message));
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 6, [m.dogru]: 7, toplam: 13 }, "yeniden yükleme yazmaz");
    const listede = async () => (await sd.malKabulDosyalari(m.mudur, m.id, belge, db)).map((x) => [x.satir, x.geriAlinan, x.durum]);
    assert.deepEqual(await listede(), [[2, 0, "yuklendi"]], "bölünen satır listede yine bir satırdır");
    assert.equal((await sd.malKabulDosyasiniGeriAl(m.mudur, m.id, belge, ilk.cihaz, db)).geriAlinan, 2);
    assert.deepEqual(await adetler(belge), { toplam: 0 });
    assert.deepEqual(await listede(), [[0, 2, "geri_alindi"]]);
    // Geri alınan dosya yeniden yüklenir: bölünmüş satırı da
    const o = await sd.malKabulDosyasiOnizle(m.mudur, m.id, belge, dosya, db);
    assert.ok(o.tur === "onizleme");
    assert.deepEqual(o.satirlar.map((x) => [x.adet, x.durum, x.yazilir]), [[10, "gecerli", true], [3, "gecerli", true]]);
    await yukle();
    assert.deepEqual(await adetler(belge), { [m.yanlis]: 10, [m.dogru]: 3, toplam: 13 });
  });

  test("dosyadan eklenen satırın bölünen bir parçası telefonda geri alındıysa: dosya geri alınıp yeniden yüklenince o satır yazılmaz, elle değiştiği yazar", async () => {
    const m = await magaza();
    const belge = await malKabul(m);
    const dosya = { ad: "ceki.csv", bayt: new TextEncoder().encode(`barkod;adet\n${YANLIS};10\n`) };
    const onizle = async () => {
      const o = await sd.malKabulDosyasiOnizle(m.mudur, m.id, belge, dosya, db);
      assert.ok(o.tur === "onizleme");
      return o;
    };
    const ilk = await sd.malKabulDosyasiUygula(m.mudur, m.id, belge, dosya, { ozet: (await onizle()).ozet }, db);
    await gecir(m.personel, belge, m.yanlis, m.dogru, { adet: 4 });
    const gecen = canli(await okutmalar(belge)).find((x) => x.urunId === m.dogru)!;
    await okut(m.personel, belge, "telefon-1", olay(YANLIS, -4, { geriAlinan: gecen.id }));
    await sd.malKabulDosyasiniGeriAl(m.mudur, m.id, belge, ilk.cihaz, db);
    assert.deepEqual((await onizle()).satirlar.map((x) => [x.yazilir, x.sorunlar.map((y) => y.kod)]), [[false, ["elle_degisti"]]]);
  });

  test("ürünü ekleyen içe aktarma, okutmaları başka ürüne geçmişken geri alınırsa ürün arşivlenmez: düzeltme geri alınınca okutmalar satıştaki ürüne döner", async () => {
    const ice = await import("../src/server/perakende/ice-aktarma");
    const m = await magaza();
    const YENI = "8680000000044";
    const bayt = new TextEncoder().encode(`SKU,Barcode,Name,Price (KES),Category\nYENI-1,${YENI},Aktarılan ürün,500,Ev\n`);
    const o = await ice.iceAktarmaOnizle(ana, m.id, { ad: "urunler.csv", bayt }, db);
    assert.ok(o.tur === "onizleme", JSON.stringify(o).slice(0, 400));
    const { aktarmaId } = await ice.iceAktarmaUygula(ana, m.id, o.aktarmaId, o.planOzeti, db);
    const [yeni] = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(and(eq(s.perakendeUrunler.branchId, m.id), eq(s.perakendeUrunler.barkod, YENI)));
    const belge = await malKabul(m);
    await okut(m.personel, belge, "telefon-1", olay(YENI, 5));
    const { id } = await gecir(m.personel, belge, yeni.id, m.dogru);
    const g = await ice.iceAktarmaGeriAlOnizle(ana, m.id, aktarmaId, db);
    assert.deepEqual([g.arsivlenen, g.atlanan.stok], [0, 1], "belgede geçiyor");
    // Düzeltme geri alınırsa ürün yine kullanılmıştır; okutması da geri alınmadıkça
    await geriAl(m.personel, belge, id);
    assert.deepEqual(await adetler(belge), { [yeni.id]: 5, toplam: 5 });
    assert.equal((await ice.iceAktarmaGeriAlOnizle(ana, m.id, aktarmaId, db)).arsivlenen, 0);
  });

  test("sonradan bağlanan okutma: geçtikten sonra barkodu başka ürüne verilse de yerinde kalır, geri alınınca ürününe döner", async () => {
    const m = await magaza();
    const belge = await malKabul(m);
    await okut(m.personel, belge, "telefon-1", olay(KOLI, 10));
    const tanitilan = await urunEkle(m.id, "Kolinin ürünü", KOLI);
    assert.deepEqual(await adetler(belge), { [tanitilan]: 10, toplam: 10 });
    const { id } = await gecir(m.personel, belge, tanitilan, m.dogru, { adet: 4 });
    // Ürün tanıtan her yol açık belgelerin okutmalarını yeniden eşler
    await urunEkle(m.id, "Yeni ürün", "8680000000099");
    await db.transaction(async (tx) => {
      await b.bekleyenOkutmalariBagla(tx, ana, m.id, [await belgeOku(belge)]);
    });
    assert.deepEqual(await adetler(belge), { [tanitilan]: 6, [m.dogru]: 4, toplam: 10 });
    await geriAl(m.personel, belge, id);
    assert.deepEqual(await adetler(belge), { [tanitilan]: 10, toplam: 10 });
    assert.ok(canli(await okutmalar(belge)).every((x) => x.baglandiAt !== null), "sonradan bağlandığı unutulmaz");
  });
});
