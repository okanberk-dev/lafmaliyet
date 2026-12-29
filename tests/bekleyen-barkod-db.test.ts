// Bekleyen barkod (docs/MAGAZA-STOK.md › Bekleyen barkod), gerçek Postgres'te: katalogda olmayan barkod okutulur, ürün
// sonradan tanıtılınca (yeni ürün, Barkod alanı, içe aktarma) okutma kendiliğinden ürüne bağlanır; yeniden okutmak gerekmez.
// - eşleme okutmanınkiyle aynı (denk biçim, iki adayda eşleşmez), yalnız aynı şubede; geri alınan çift birlikte bağlanır;
// - mal kabulde Tamamla açılır; kasadaki ve incelemedeki sayım yeni sürümle kasaya döner; kapanmış belgeye dokunulmaz, söylenir;
// - metre birimi ve 1.000.000 sınırı bekletir; barkod düzeltilince yalnız sonradan bağlanan okutma taşınır;
// - içe aktarma geri alınınca okutma yeniden bekler, ürün arşivlenir; bitir ve tamamla kendi belgesini son kez eşler;
// - ürün tanıtma ile okutma aynı anda gelirse kayıp ve kilitlenme yok.
//
// BEKLEYEN_BARKOD_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/bekleyen-barkod-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { barkodDenkleri, gs1Tutar, upcEKarsiligi } from "../src/lib/gs1";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

const SERVER_URL = process.env.BEKLEYEN_BARKOD_TEST_DATABASE_URL;
const DB_NAME = `lm_bekleyen_${process.pid}`;
const KASA = "KASA-0001-bekleyen";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim"] };

type DB = import("../src/server/db").DB;
type Kisi = { id: number; name: string; role: "admin" | "staff"; branchId: string | null };

describe("bekleyen barkod, veritabanında", { skip: !SERVER_URL && "BEKLEYEN_BARKOD_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let ice: typeof import("../src/server/perakende/ice-aktarma");
  let ana: Kisi;
  let sira = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "bekleyen-barkod-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    ice = await import("../src/server/perakende/ice-aktarma");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Her deneme kendi mağazasında (şubede tek açık sayım) */
  const magaza = async () => {
    const id = `magaza${++sira}`;
    await db.insert(s.branches).values({ id, name: `Mağaza ${sira}`, sortOrder: 10 + sira, ...MAGAZA });
    return id;
  };
  const olay = (barkod: string, adet = 1, x: { geriAlinan?: string; id?: string } = {}) => ({ id: x.id ?? randomUUID(), zaman: new Date().toISOString(), adet, barkod, ...(x.geriAlinan ? { geriAlinan: x.geriAlinan } : {}) });
  const okut = (belge: number, ...olaylar: ReturnType<typeof olay>[]) => b.okutmalariYaz(ana, belge, { cihaz: "telefon-1", cihazAdi: null, gonderim: new Date().toISOString(), olaylar }, db);
  const sayim = async (sube: string) => (await b.belgeAc(ana, sube, { tur: "sayim", kapsam: "tam" }, db)).id;
  const malKabul = async (sube: string) => (await b.belgeAc(ana, sube, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-1", tedarikciAdi: "Örnek Tedarikçi" }, db)).id;
  const urunEkle = (sube: string, barkod: string | null, x: { ad?: string; sku?: string; satisBirimi?: "adet" | "metre" } = {}) => k.urunOlustur(ana, sube, { ad: x.ad ?? "Örnek ürün", barkod, fiyat: 1_000_00, ...(x.sku ? { sku: x.sku } : {}), ...(x.satisBirimi ? { satisBirimi: x.satisBirimi } : {}) }, db);
  const okutmalar = (belge: number) => db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, belge)).orderBy(asc(s.magazaStokOkutmalari.varisAt), asc(s.magazaStokOkutmalari.id));
  const urunleri = async (belge: number) => (await okutmalar(belge)).map((x) => x.urunId);
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const satirlar = async (belge: number) => (await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, belge)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId))).map((x) => [x.urunId, x.sayilan]);
  const gecmis = async (sube: string, action: string) => (await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, sube), eq(s.activityLog.action, action))).orderBy(asc(s.activityLog.id))).map((x) => x.detail);
  const red = (p: Promise<unknown>, cumle: RegExp) => assert.rejects(p, (e: Error) => (assert.equal(e.constructor.name, "UserError", e.message), assert.match(e.message, cumle), true));
  const iceri = async (sube: string, metin: string) => {
    const on = await ice.iceAktarmaOnizle(ana, sube, { ad: "urunler.csv", bayt: new Uint8Array(Buffer.from(metin, "utf8")) }, db);
    assert.equal(on.tur, "onizleme", JSON.stringify(on));
    if (on.tur !== "onizleme") throw new Error("önizleme yok");
    assert.equal(on.sayilar.hatali, 0, JSON.stringify(on.hatalar));
    return ice.iceAktarmaUygula(ana, sube, on.aktarmaId, on.planOzeti, db);
  };
  const kasaSonucu = (sube: string, belge: number, surum: number, kalem: [number, number, number, 0 | 1][]) =>
    b.kasaSonucuYaz(sube, { belge, surum, kasa: KASA, egitim: false, satirlar: kalem, sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);

  test("yeni ürün, Barkod alanı ve içe aktarma: bekleyen okutma ürüne bağlanır, okutmanın öbür alanları aynı kalır", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 2), olay("8680000000013"), olay("8680000000020", 4), olay("8680000000037", 5), olay("8680000000044", 6));
    const once = await okutmalar(sy);
    assert.deepEqual(new Set(once.map((x) => x.urunId)), new Set([null]));

    const a = await urunEkle(sube, "8680000000013");
    assert.deepEqual(a.eslesme, { okutma: 2, belge: 1, urun: 1, kapali: [], kapaliFazla: 0 });
    const barkodsuz = await urunEkle(sube, null, { ad: "Barkodsuz" });
    assert.equal("eslesme" in barkodsuz, false, "bekleyen yoksa yanıt bugünkü");
    const c = await k.urunGuncelle(ana, sube, barkodsuz.urun.id, { barkod: "8680000000020" }, db);
    assert.equal(c.eslesme?.okutma, 1);
    assert.equal("eslesme" in (await k.urunGuncelle(ana, sube, barkodsuz.urun.id, { fiyat: 5_00 }, db)), false);
    const i = await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000037;S-1;Curtain;1200\n8680000000044;S-2;Towel;300\n");
    assert.deepEqual(i.sayilar.eslesme, { okutma: 2, belge: 1, urun: 2, kapali: [], kapaliFazla: 0 });

    const sonra = await okutmalar(sy);
    assert.ok(sonra.every((x) => x.urunId !== null && x.baglandiAt !== null), "hepsi bağlandı ve işaretli");
    assert.deepEqual(sonra.map((x) => ({ ...x, urunId: null, baglandiAt: null })), once);
    assert.deepEqual(await gecmis(sube, "Bekleyen okutmalar ürüne eşleşti"), [`Sayım #${sy}: bekleyen 2 okutma 1 ürüne eşleşti`, `Sayım #${sy}: bekleyen 1 okutma 1 ürüne eşleşti`, `Sayım #${sy}: bekleyen 2 okutma 2 ürüne eşleşti`]);
    // Ürün tanındıktan sonraki okutma işaretsiz
    await okut(sy, olay("8680000000013"));
    assert.equal((await okutmalar(sy)).filter((x) => x.urunId === a.urun.id && x.baglandiAt === null).length, 1);
    const bit = await b.sayimiBitir(ana, sy, db);
    assert.equal(bit.durum, "kasada");
    assert.deepEqual((await satirlar(sy)).map((x) => x[1]), [4, 4, 5, 6]);
  });

  test("denk biçim bağlanır (12 ve 13 hane), iki adayda bağlanmaz; başka şubenin okutması bekler", async () => {
    const [sube, obur] = [await magaza(), await magaza()];
    const [sy, oburSy] = [await sayim(sube), await sayim(obur)];
    await okut(sy, olay("036000291452"));
    await okut(oburSy, olay("036000291452"));
    const u = await urunEkle(sube, "0036000291452");
    assert.deepEqual(await urunleri(sy), [u.urun.id]);
    assert.deepEqual(await urunleri(oburSy), [null], "başka şube");

    // EAN-8 olarak da UPC-E olarak da okunan kod: iki okunuşu iki ürüne çıkarsa eşleşmez
    let kod = "";
    for (let n = 1_000_000; !kod && n < 1_100_000; n++) for (let h = 0; h < 10 && !kod; h++) if (gs1Tutar(`${n}${h}`.padStart(8, "0")) && upcEKarsiligi(`${n}${h}`.padStart(8, "0"))) kod = `${n}${h}`.padStart(8, "0");
    const upcA = upcEKarsiligi(kod)!;
    const ean = kod.padStart(13, "0");
    assert.ok(kod && !barkodDenkleri(ean).includes(upcA), "iki okunuş ayrı ürün");
    await urunEkle(sube, ean, { ad: "Bir" });
    await okut(sy, olay(kod));
    const ilk = (await okutmalar(sy)).find((x) => x.barkodNorm === kod)!;
    assert.ok(ilk.urunId, "tek aday");
    const sube3 = await magaza();
    const sy3 = await sayim(sube3);
    await okut(sy3, olay(kod));
    await iceri(sube3, `Barcode;SKU;Name;Price (KES)\n${ean};S-1;Bir;1200\n${upcA};S-2;İki;300\n`);
    assert.deepEqual(await urunleri(sy3), [null], "iki aday: bekler");
  });

  test("geri alınan çift birlikte bağlanır; bağlanmış okutma telefondan geri alınır ve adedi düzeltilir", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    const [x, y, z] = [olay("8680000000013", 3), olay("8680000000020", 2), olay("8680000000020", 5)];
    await okut(sy, x, olay("8680000000013", -3, { geriAlinan: x.id }), y, z);
    const a = await urunEkle(sube, "8680000000013");
    assert.equal("eslesme" in a, false, "geri alınmış okutma kişiye sayılmaz");
    assert.deepEqual((await okutmalar(sy)).filter((o) => o.barkod === "8680000000013").map((o) => o.urunId), [a.urun.id, a.urun.id]);
    const c = await urunEkle(sube, "8680000000020");
    const geri = await okut(sy, olay("8680000000020", -2, { geriAlinan: y.id }));
    assert.deepEqual([geri.yazilan, geri.sonuclar[0].urunId], [1, c.urun.id]);
    const duz = await b.adetDuzelt(ana, sy, { olayId: z.id, yeniAdet: 7, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: "telefon-1", zaman: new Date().toISOString(), gonderim: new Date().toISOString() }, db);
    assert.equal(duz.yazilan, 2);
    assert.ok((await okutmalar(sy)).filter((o) => o.barkod === "8680000000020").every((o) => o.urunId === c.urun.id && o.baglandiAt), "geri alma ve düzeltme de işaretli: ürünle birlikte taşınır");
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[c.urun.id, 7]], "geri alınan ürün sayılmamıştır");
  });

  test("stok koduyla sonradan bağlanan okutma, ürüne barkod verilince ürününde kalır: kod ekrandaki yazımıyla (sondaki noktasız) yazılmış olsa da", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("MAT-07", 3), olay("TAM-1", 2));
    const noktali = (await urunEkle(sube, null, { ad: "Mat", sku: "MAT-07." })).urun.id;
    const tam = (await urunEkle(sube, null, { ad: "Tray", sku: "TAM-1" })).urun.id;
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[noktali, 3], [tam, 2]], "Bitir okutmaları bağlar");
    await b.saymayaDevam(ana, sy, db);
    await k.urunGuncelle(ana, sube, noktali, { barkod: "8680000000013" }, db);
    await k.urunGuncelle(ana, sube, tam, { barkod: "8680000000020" }, db);
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[noktali, 3], [tam, 2]], "sayılan adet üründen düşmez");
  });

  test("elle yazılan stok kodu: ürün sonradan barkodsuz eklenince bitmiş sayımın okutması da bağlanır (kod noktalı ya da noktasız)", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    const taninan = (await urunEkle(sube, "8680000000013")).urun.id;
    await okut(sy, olay("8680000000013"), olay("mat-07", 3), olay("TAM-1.", 2), olay("ARS-1", 4), olay("DUZ-1", 5), olay("DOS-1", 6), olay("BRM-1", 7));
    const arsivdeki = (await urunEkle(sube, null, { ad: "Tepsi", sku: "GECICI-1" })).urun.id;
    const kodsuz = (await urunEkle(sube, null, { ad: "Kilim" })).urun.id;
    const metreli = (await urunEkle(sube, null, { ad: "Kordon", sku: "GECICI-2", satisBirimi: "metre" })).urun.id;
    const ilk = await b.sayimiBitir(ana, sy, db);
    assert.equal(ilk.durum, "kasada");
    const surumu = async () => (await belgeOku(sy)).surum;
    let onceki = ilk.surum;
    const bagli = async (e: { eslesme?: { okutma: number } | null }, ad: string) => {
      assert.equal(e.eslesme?.okutma, 1, ad);
      const yeni = await surumu();
      assert.ok(yeni > onceki, `${ad}: sayım yeni sürümle kasaya döner`);
      onceki = yeni;
    };
    // Yeni ürün: kart noktalı, okutma noktasız; sonra tersi
    const mat = await urunEkle(sube, null, { ad: "Mat", sku: "MAT-07." });
    await bagli(mat, "yeni ürün");
    const tam = await urunEkle(sube, null, { ad: "Tabak", sku: "TAM-1" });
    await bagli(tam, "noktasız kart");
    // Ürün formunda sonradan yazılan kod, arşivden alma ve satış birimi
    await bagli(await k.urunGuncelle(ana, sube, kodsuz, { sku: "DUZ-1" }, db), "düzenleme");
    await k.urunArsivle(ana, sube, arsivdeki, true, db);
    await db.update(s.perakendeUrunler).set({ sku: "ARS-1." }).where(eq(s.perakendeUrunler.id, arsivdeki));
    await bagli(await k.urunArsivle(ana, sube, arsivdeki, false, db), "arşivden alma");
    assert.deepEqual((await k.urunGuncelle(ana, sube, metreli, { sku: "BRM-1" }, db)).eslesme?.adetsiz, ["BRM-1"], "metreyle satılan ürüne bağlanmaz, nedeni söylenir");
    await bagli(await k.urunGuncelle(ana, sube, metreli, { satisBirimi: "adet" }, db), "satış birimi");
    // İçe aktarma: barkodsuz yeni ürün
    const i = await iceri(sube, "SKU;Name;Price (KES)\nDOS-1.;Sepet;1200\n");
    await bagli(i.sayilar, "içe aktarma");
    const [dosyadan] = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(and(eq(s.perakendeUrunler.branchId, sube), eq(s.perakendeUrunler.ad, "Sepet")));
    assert.deepEqual(
      new Map((await satirlar(sy)) as [number, number][]),
      new Map([[taninan, 1], [mat.urun.id, 3], [tam.urun.id, 2], [arsivdeki, 4], [kodsuz, 5], [dosyadan.id, 6], [metreli, 7]].sort((x, y) => x[0] - y[0]) as [number, number][]),
    );
    assert.equal((await belgeOku(sy)).durum, "kasada");
  });

  test("elle yazılan stok kodu: barkodlu ürüne ve iki ürünün ortak koduna bağlanmaz; kapanmış sayımda kalan kod söylenir", async () => {
    const sube = await magaza();
    const p = await urunEkle(sube, "8680000000013");
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013"), olay("BRK-1", 2), olay("CFT-1", 3), olay("KPL-1", 4));
    const bit = await b.sayimiBitir(ana, sy, db);
    assert.equal("eslesme" in (await urunEkle(sube, "8680000000020", { sku: "BRK-1" })), false, "barkodu olan ürün stok koduyla bulunmaz");
    await db.insert(s.perakendeUrunler).values({ branchId: sube, ad: "İlk", sku: "CFT-1.", fiyat: 100 });
    assert.equal("eslesme" in (await urunEkle(sube, null, { ad: "İkinci", sku: "CFT-1.." })), false, "kod iki ürüne uyuyor");
    assert.equal((await belgeOku(sy)).surum, bit.surum, "sayım yerinde");
    await kasaSonucu(sube, sy, bit.surum, [[p.urun.id, 1, 0, 0]]);
    await b.sayimiOnayla(ana, sy, await bakilmisOnay(b, ana, sy, "degistirme", db), db);
    const u = await urunEkle(sube, null, { ad: "Geç gelen", sku: "KPL-1." });
    assert.deepEqual(u.eslesme, { okutma: 0, belge: 0, urun: 0, kapali: [{ barkod: "KPL-1", belgeId: sy, tur: "sayim" }], kapaliFazla: 0, toplanir: true });
  });

  test("elle yazılan stok kodu düzeltilince sonradan bağlanan okutma yeniden bekler; içe aktarma geri alınınca eski kodun bitmiş sayımdaki okutması bağlanır", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("YZM-1", 2));
    const u = await urunEkle(sube, null, { ad: "Örtü", sku: "YZM-1" });
    assert.equal(u.eslesme?.okutma, 1);
    const d = await k.urunGuncelle(ana, sube, u.urun.id, { sku: "YZM-2" }, db);
    assert.deepEqual([d.eslesme?.okutma, d.eslesme?.bekleyen], [0, 1]);
    assert.deepEqual(await urunleri(sy), [null]);
    await k.urunGuncelle(ana, sube, u.urun.id, { sku: "YZM-1" }, db);
    assert.deepEqual(await urunleri(sy), [u.urun.id]);

    const sube2 = await magaza();
    const v = (await urunEkle(sube2, null, { ad: "Perde", sku: "ESK-1" })).urun.id;
    const i = await iceri(sube2, `Panel ID;SKU;Name;Price (KES)\n${v};YEN-1;Perde;10\n`);
    assert.equal(i.sayilar.alanlar.sku, 1);
    const w = (await urunEkle(sube2, "8680000000013")).urun.id;
    const sy2 = await sayim(sube2);
    await okut(sy2, olay("8680000000013"), olay("ESK-1", 3));
    await b.sayimiBitir(ana, sy2, db);
    const on = await ice.iceAktarmaGeriAlOnizle(ana, sube2, i.aktarmaId, db);
    await ice.iceAktarmaGeriAl(ana, sube2, i.aktarmaId, on.planOzeti, db);
    assert.deepEqual(await satirlar(sy2), [[v, 3], [w, 1]]);
    assert.equal((await belgeOku(sy2)).durum, "kasada");
  });

  test("mal kabul: ürün tanıtılınca Tamamla açılır", async () => {
    const sube = await magaza();
    const mk = await malKabul(sube);
    await okut(mk, olay("8680000000013", 3));
    await red(b.belgeyiTamamla(ana, mk, db), /bilinmeyen barkodlu okutma var \(1\).*kendiliğinden eşleşir/);
    const u = await urunEkle(sube, "8680000000013");
    assert.deepEqual((await b.tamamlamaOnizlemesi(ana, mk, sube, db)).engeller, []);
    await b.belgeyiTamamla(ana, mk, db);
    assert.deepEqual(await satirlar(mk), [[u.urun.id, 3]]);
  });

  test("kasadaki ve incelemedeki sayım yeni sürümle kasaya döner, kasanın farkı silinir", async () => {
    const sube = await magaza();
    const p = await urunEkle(sube, "8680000000013");
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 2), olay("8680000000020", 3), olay("8680000000037", 4));
    const bit = await b.sayimiBitir(ana, sy, db);
    const q = await urunEkle(sube, "8680000000020");
    const b1 = await belgeOku(sy);
    assert.equal(b1.durum, "kasada");
    assert.ok(b1.surum > bit.surum, "yeni sürüm");
    assert.deepEqual(await satirlar(sy), [[p.urun.id, 2], [q.urun.id, 3]]);
    await kasaSonucu(sube, sy, b1.surum, [[p.urun.id, 5, -3, 0], [q.urun.id, 0, 3, 0]]);
    assert.equal((await belgeOku(sy)).durum, "incelemede");
    // Barkodu değişmeyen kayıt belgeye dokunmaz
    await k.urunGuncelle(ana, sube, q.urun.id, { fiyat: 7_00 }, db);
    assert.equal((await belgeOku(sy)).durum, "incelemede");
    const r = await urunEkle(sube, "8680000000037");
    const b2 = await belgeOku(sy);
    assert.deepEqual([b2.durum, b2.sonucAt], ["kasada", null]);
    assert.ok(b2.surum > b1.surum);
    assert.deepEqual(await satirlar(sy), [[p.urun.id, 2], [q.urun.id, 3], [r.urun.id, 4]]);
    assert.ok((await okutmalar(sy)).every((x) => !x.gec), "geç işareti okutmanın kendi anlamıyla kalır");
    assert.match((await gecmis(sube, "Bekleyen okutmalar ürüne eşleşti")).at(-1)!, /bekleyen 1 okutma 1 ürüne eşleşti; sayım yeniden kasaya gitti, fark yeniden hesaplanacak/);
  });

  test("kapanmış belgeye dokunulmaz, ürünü tanıtan kişiye söylenir; iptal edilen belge söylenmez", async () => {
    const sube = await magaza();
    const p = await urunEkle(sube, "8680000000013");
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013"), olay("8680000000020", 3));
    const bit = await b.sayimiBitir(ana, sy, db);
    await kasaSonucu(sube, sy, bit.surum, [[p.urun.id, 1, 0, 0]]);
    await b.sayimiOnayla(ana, sy, await bakilmisOnay(b, ana, sy, "degistirme", db), db);
    const once = await belgeOku(sy);
    const u = await urunEkle(sube, "8680000000020");
    assert.deepEqual(u.eslesme, { okutma: 0, belge: 0, urun: 0, kapali: [{ barkod: "8680000000020", belgeId: sy, tur: "sayim" }], kapaliFazla: 0, toplanir: true });
    assert.deepEqual(await belgeOku(sy), once);
    assert.equal((await okutmalar(sy)).filter((x) => x.urunId === null).length, 1);

    const sube2 = await magaza();
    const iptal = await sayim(sube2);
    await okut(iptal, olay("8680000000020"));
    await b.belgeyiIptalEt(ana, iptal, "Yanlış açıldı", db);
    assert.equal("eslesme" in (await urunEkle(sube2, "8680000000020")), false);
    assert.deepEqual(await urunleri(iptal), [null]);
  });

  test("metreyle satılan ürüne bağlanmaz, adede çevrilince bağlanır; 1.000.000'u aşan kod bekler", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 2));
    const u = await urunEkle(sube, "8680000000013", { satisBirimi: "metre" });
    assert.deepEqual(u.eslesme, { okutma: 0, belge: 0, urun: 0, kapali: [], kapaliFazla: 0, adetsiz: ["8680000000013"], adetsizFazla: 0 }, "okutmanın neden beklediği söylenir");
    assert.deepEqual(await urunleri(sy), [null]);
    assert.equal("eslesme" in (await k.urunGuncelle(ana, sube, u.urun.id, { fiyat: 5_00 }, db)), false);
    const c = await k.urunGuncelle(ana, sube, u.urun.id, { satisBirimi: "adet" }, db);
    assert.equal(c.eslesme?.okutma, 1);
    assert.deepEqual(await urunleri(sy), [u.urun.id]);

    // Aynı ürünün iki denk biçimi ayrı ayrı bekliyor: ikisi birden sınırı aşar, biri bekler
    await okut(sy, ...Array.from({ length: 10 }, () => olay("036000291452", 60_000)));
    await okut(sy, ...Array.from({ length: 10 }, () => olay("0036000291452", 60_000)));
    const v = await urunEkle(sube, "0036000291452");
    assert.equal(v.eslesme?.okutma, 10);
    const rows = await okutmalar(sy);
    assert.equal(rows.filter((x) => x.urunId === v.urun.id).reduce((n, x) => n + x.adet, 0), 600_000);
    assert.equal(rows.filter((x) => x.urunId === null).length, 10);
  });

  test("barkod düzeltme: sonradan bağlanan okutma güncel kataloğa göre taşınır ya da yeniden bekler, okutulurken eşleşen kalır", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    const x = olay("8680000000013", 2);
    await okut(sy, x);
    const yanlis = await urunEkle(sube, "8680000000013", { ad: "Yanlış" });
    await okut(sy, olay("8680000000013"));
    await okut(sy, olay("8680000000013", -2, { geriAlinan: x.id }), olay("8680000000013", 9));
    const dogru = await urunEkle(sube, "8680000000020", { ad: "Doğru" });
    // Barkod üründen alındı: işaretli çift bekler, işaretsiz okutmalar üründe kalır
    await k.urunGuncelle(ana, sube, yanlis.urun.id, { barkod: null }, db);
    const isaretli = async () => (await okutmalar(sy)).filter((o) => o.id === x.id || o.geriAlinan === x.id);
    assert.deepEqual((await isaretli()).map((o) => [o.urunId, o.baglandiAt]), [[null, null], [null, null]]);
    assert.equal((await okutmalar(sy)).filter((o) => o.urunId === yanlis.urun.id).length, 2);
    // Barkod doğru ürüne geçti: çift ona bağlanır
    await k.urunGuncelle(ana, sube, dogru.urun.id, { barkod: "8680000000013" }, db);
    assert.deepEqual((await isaretli()).map((o) => o.urunId), [dogru.urun.id, dogru.urun.id]);
    assert.equal((await okutmalar(sy)).filter((o) => o.urunId === yanlis.urun.id).length, 2);
  });

  test("içe aktarmayı geri alma: okutma yeniden bekler ve ürün arşivlenir; başka kullanım varsa atlanır; yeniden aktarınca bağlanır", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 2), olay("8680000000020", 3));
    const metin = "Barcode;SKU;Name;Price (KES)\n8680000000013;S-1;Curtain;1200\n8680000000020;S-2;Towel;300\n";
    const i = await iceri(sube, metin);
    await okut(sy, olay("8680000000020"));
    const on = await ice.iceAktarmaGeriAlOnizle(ana, sube, i.aktarmaId, db);
    assert.deepEqual([on.arsivlenen, on.atlanan.stok], [1, 1]);
    const g = await ice.iceAktarmaGeriAl(ana, sube, i.aktarmaId, on.planOzeti, db);
    assert.deepEqual([g.arsivlenen, g.atlanan], [1, 1]);
    const rows = await okutmalar(sy);
    assert.deepEqual(rows.filter((x) => x.barkod === "8680000000013").map((x) => [x.urunId, x.baglandiAt]), [[null, null]]);
    assert.ok(rows.filter((x) => x.barkod === "8680000000020").every((x) => x.urunId !== null), "başka kullanımı olan ürün kaldı");
    const tekrar = await iceri(sube, metin);
    assert.equal(tekrar.sayilar.arsivden, 1);
    assert.ok((await urunleri(sy)).every((x) => x !== null), "arşivden dönen ürüne yeniden bağlandı");
  });

  const PERDE = "Barcode;SKU;Name;Price (KES)\n8680000000013;S-1;Curtain;1200\n";
  const geriAl = async (sube: string, aktarmaId: number) => {
    const on = await ice.iceAktarmaGeriAlOnizle(ana, sube, aktarmaId, db);
    const g = await ice.iceAktarmaGeriAl(ana, sube, aktarmaId, on.planOzeti, db);
    assert.deepEqual([g.arsivlenen, g.geriDonen, g.atlanan], [on.arsivlenen, on.geriDonen, on.atlanan.degisti + on.atlanan.cakisma + on.atlanan.stok], "önizleme aynı kararı verir");
    return g;
  };
  const urunOku = async (sube: string, barkod: string) => (await db.select().from(s.perakendeUrunler).where(and(eq(s.perakendeUrunler.branchId, sube), eq(s.perakendeUrunler.barkod, barkod))))[0];

  test("içe aktar, geri al, yeniden içe aktar, yeniden geri al: arşivden dönmüş ürünün okutmaları da yeniden bekler", async () => {
    const sube = await magaza();
    const obur = await urunEkle(sube, "8680000000099", { ad: "Öbür" });
    const sy = await sayim(sube);
    const x = olay("8680000000013", 3);
    await okut(sy, olay("8680000000099"), olay("8680000000013", 5), x, olay("8680000000013", -3, { geriAlinan: x.id }));
    for (const arsivden of [0, 1, 1]) {
      const i = await iceri(sube, PERDE);
      assert.equal(i.sayilar.arsivden, arsivden);
      assert.ok((await urunleri(sy)).every((u) => u !== null), "bağlandı");
      assert.equal((await geriAl(sube, i.aktarmaId)).arsivlenen, 1);
      assert.deepEqual((await okutmalar(sy)).filter((o) => o.barkod === "8680000000013").map((o) => [o.urunId, o.baglandiAt]), [[null, null], [null, null], [null, null]], "çift birlikte bekler");
    }
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[obur.urun.id, 1]], "geri alınan içe aktarmanın ürünü stoğa girmez");
  });

  test("arşivden dönmüş ürün stokta kullanıldıysa geri alma onu atlar: okutması bölünmez, bitmiş sayımda arşive kalkmaz", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 5));
    await geriAl(sube, (await iceri(sube, PERDE)).aktarmaId);
    const i = await iceri(sube, PERDE);
    await okut(sy, olay("8680000000013"));
    const u = (await urunOku(sube, "8680000000013")).id;
    const g = await geriAl(sube, i.aktarmaId);
    assert.deepEqual([g.arsivlenen, g.atlanan], [0, 1]);
    assert.deepEqual(await urunleri(sy), [u, u]);
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[u, 6]]);

    const sube2 = await magaza();
    const sy2 = await sayim(sube2);
    await okut(sy2, olay("8680000000013", 5));
    await geriAl(sube2, (await iceri(sube2, PERDE)).aktarmaId);
    const i2 = await iceri(sube2, PERDE);
    await b.sayimiBitir(ana, sy2, db);
    assert.equal((await geriAl(sube2, i2.aktarmaId)).arsivlenen, 0, "kasadaki sayımın satırında");
    assert.equal((await urunOku(sube2, "8680000000013")).arsivlendiAt, null);
  });

  test("elle arşivden alma bekleyen okutmaları düzenleme gibi bağlar ve sonucu söyler; kapanmış belge değişmez", async () => {
    const sube = await magaza();
    const obur = await urunEkle(sube, "8680000000099", { ad: "Öbür" });
    const [sy, mk] = [await sayim(sube), await malKabul(sube)];
    await okut(sy, olay("8680000000099"), olay("8680000000013", 5));
    await okut(mk, olay("8680000000013", 2));
    await geriAl(sube, (await iceri(sube, PERDE)).aktarmaId);
    const bit = await b.sayimiBitir(ana, sy, db);
    const u = await urunOku(sube, "8680000000013");
    const r = await k.urunArsivle(ana, sube, u.id, false, db);
    assert.deepEqual(r.eslesme, { okutma: 2, belge: 2, urun: 1, kapali: [], kapaliFazla: 0 });
    assert.deepEqual([await satirlar(sy), await urunleri(mk)], [[[obur.urun.id, 1], [u.id, 5]], [u.id]]);
    const b1 = await belgeOku(sy);
    assert.equal(b1.durum, "kasada");
    assert.ok(b1.surum > bit.surum, "sayım yeni sürümle kasaya döndü");
    // Bekleyen yoksa ve arşivlerken yanıt bugünkü
    assert.equal("eslesme" in (await k.urunArsivle(ana, sube, u.id, true, db)), false);
    assert.equal("eslesme" in (await k.urunArsivle(ana, sube, u.id, false, db)), false);

    const sube2 = await magaza();
    const p = await urunEkle(sube2, "8680000000099", { ad: "Öbür" });
    const kapali = await sayim(sube2);
    await okut(kapali, olay("8680000000099"), olay("8680000000013", 5));
    await geriAl(sube2, (await iceri(sube2, PERDE)).aktarmaId);
    const bit2 = await b.sayimiBitir(ana, kapali, db);
    await kasaSonucu(sube2, kapali, bit2.surum, [[p.urun.id, 1, 0, 0]]);
    await b.sayimiOnayla(ana, kapali, await bakilmisOnay(b, ana, kapali, "degistirme", db), db);
    const once = await belgeOku(kapali);
    const perde = await urunOku(sube2, "8680000000013");
    const r2 = await k.urunArsivle(ana, sube2, perde.id, false, db);
    assert.deepEqual(r2.eslesme, { okutma: 0, belge: 0, urun: 0, kapali: [{ barkod: "8680000000013", belgeId: kapali, tur: "sayim" }], kapaliFazla: 0, toplanir: true });
    assert.deepEqual(await belgeOku(kapali), once);
    assert.deepEqual(new Set(await urunleri(kapali)), new Set([p.urun.id, null]));
  });

  test("geri alınan içe aktarmanın ürünü tanınmaz: aynı kodun yeni okutması da, düzeltmesi de bekler; elle arşivlenen ürün bugünkü gibi", async () => {
    const sube = await magaza();
    const obur = await urunEkle(sube, "8680000000099", { ad: "Öbür" });
    const [sy, mk] = [await sayim(sube), await malKabul(sube)];
    const ilk = olay("036000291452", 5);
    const metin = "Barcode;SKU;Name;Price (KES)\n0036000291452;S-1;Curtain;1200\n";
    await okut(sy, olay("8680000000099"), ilk);
    await geriAl(sube, (await iceri(sube, metin)).aktarmaId);
    const perde = await urunOku(sube, "0036000291452");
    assert.ok(perde.arsivlendiAt, "arşivde");
    // Aynı barkodun iki yazımı, kasanın ürün kimliğiyle gönderdiği okutma ve başka belge: hepsi bekler
    const r = await okut(sy, olay("036000291452"), olay("0036000291452"), { ...olay("0036000291452"), urunId: perde.id } as ReturnType<typeof olay>);
    assert.deepEqual(r.sonuclar.map((x) => [x.durum, x.urunId]), [["yazildi", null], ["yazildi", null], ["yazildi", null]]);
    await okut(mk, olay("036000291452", 2));
    await b.adetDuzelt(ana, sy, { olayId: ilk.id, yeniAdet: 7, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: "telefon-1", zaman: new Date().toISOString(), gonderim: new Date().toISOString() }, db);
    assert.ok((await okutmalar(sy)).filter((o) => o.barkod !== "8680000000099").every((o) => o.urunId === null), "geri alma ve düzeltme de bekler");
    assert.equal((await b.sayimSozlugu(ana, sube, db)).some((x) => x[0] === perde.id), false, "telefon da bilinmeyen gösterir");
    assert.deepEqual((await b.tamamlamaOnizlemesi(ana, mk, sube, db)).engeller.map((x) => x.kod), ["bilinmeyen", "bos"], "arşiv engeli yok");
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[obur.urun.id, 1]]);
    // Geç gelen okutma da bekler; yeniden aktarınca hepsi birlikte bağlanır
    await okut(sy, olay("036000291452"));
    assert.equal((await iceri(sube, metin)).sayilar.arsivden, 1);
    assert.deepEqual(await satirlar(sy), [[obur.urun.id, 1], [perde.id, 11]]);
    assert.deepEqual((await b.tamamlamaOnizlemesi(ana, mk, sube, db)).engeller, []);

    // Elle arşivlenen ürün: okutma ürüne yazılır, sayılır; mal kabulde "arşivde" engeli
    const sube2 = await magaza();
    const a = await urunEkle(sube2, "8680000000013");
    await k.urunArsivle(ana, sube2, a.urun.id, true, db);
    const [sy2, mk2] = [await sayim(sube2), await malKabul(sube2)];
    await okut(sy2, olay("8680000000013", 2), olay("8680000000013"));
    await okut(mk2, olay("8680000000013"));
    assert.equal((await b.sayimSozlugu(ana, sube2, db)).find((x) => x[0] === a.urun.id)?.[5], 1);
    assert.deepEqual((await b.tamamlamaOnizlemesi(ana, mk2, sube2, db)).engeller.map((x) => x.kod), ["arsiv"]);
    await b.sayimiBitir(ana, sy2, db);
    assert.deepEqual(await satirlar(sy2), [[a.urun.id, 3]]);
  });

  test("geri alınan içe aktarmanın ürünü kasadan stok koduyla ya da barkodsuz gelirse okutma ürününde kalır: barkodla yeniden bağlanamazdı", async () => {
    const sube = await magaza();
    const mk = await malKabul(sube);
    await geriAl(sube, (await iceri(sube, PERDE)).aktarmaId);
    const perde = await urunOku(sube, "8680000000013");
    const kasadan = (barkod: string | null, adet: number) => ({ ...olay("x", adet), barkod, urunId: perde.id }) as unknown as ReturnType<typeof olay>;
    const r = await okut(mk, kasadan("S-1", 4), kasadan(null, 2), kasadan("8680000000013", 3));
    assert.deepEqual(r.reddedilen, []);
    assert.deepEqual(r.sonuclar.map((x) => x.urunId), [perde.id, perde.id, null], "barkoduyla gelen bekler");
    assert.deepEqual((await b.tamamlamaOnizlemesi(ana, mk, sube, db)).engeller.map((x) => x.kod).sort(), ["arsiv", "bilinmeyen"]);
    // Arşivden alınınca bekleyen de bağlanır, belge bölünmez
    assert.equal((await k.urunArsivle(ana, sube, perde.id, false, db)).eslesme?.okutma, 1);
    await okut(mk, kasadan("S-1", 1));
    assert.ok((await urunleri(mk)).every((x) => x === perde.id));
    assert.deepEqual((await b.tamamlamaOnizlemesi(ana, mk, sube, db)).engeller, []);
  });

  test("dosyadan açılış sayımı geri alınan içe aktarmanın ürününü tanımaz: satırı bilinmeyen görünür, stoğa sessizce girmez", async () => {
    const dosya = await import("../src/server/perakende/sayim-dosya");
    const sube = await magaza();
    const i = await iceri(sube, PERDE);
    const sy = (await b.belgeAc(ana, sube, { tur: "sayim", kapsam: "tam", acilis: true }, db)).id;
    const an = new Date(Date.now() - 86_400_000).toISOString();
    const onizle = async () => {
      const r = await dosya.sayimDosyasiOnizle(ana, sube, sy, { ad: "sayim.csv", bayt: new Uint8Array(Buffer.from(`Barcode,SKU,Quantity,Counted at\n8680000000013,,4,${an}\n,S-1,2,${an}\n`, "utf8")) }, db);
      assert.equal(r.tur, "onizleme", JSON.stringify(r));
      return r.tur === "onizleme" ? r.sayilar : null;
    };
    assert.equal((await onizle())?.hata, 0);
    await geriAl(sube, i.aktarmaId);
    assert.equal((await onizle())?.hata, 2, "barkodla da stok koduyla da");
    await urunEkle(sube, null, { ad: "Benzer kodlu", sku: "S-1." });
    assert.equal((await onizle())?.hata, 2, "kodu benzeyen başka ürüne de yazılmaz");
  });

  test("bekleyen okutması olan kod elle arşivlenmiş ürünündeyse son eşleme hepsini ona toplar (önceki sürümün belgesi)", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 5));
    const [u] = await db.insert(s.perakendeUrunler).values({ branchId: sube, ad: "Eski", barkod: "8680000000013", satisBirimi: "adet", fiyat: 100, arsivlendiAt: new Date() }).returning({ id: s.perakendeUrunler.id });
    await okut(sy, olay("8680000000013"));
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[u.id, 6]], "toplam eksik kalmaz");
  });

  test("elle arşivden alma ile okutma aynı anda: kayıp ve kilitlenme yok", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    for (let tur = 0; tur < 8; tur++) {
      const kod = `99300000000${10 + tur}`;
      await geriAl(sube, (await iceri(sube, `Barcode;SKU;Name;Price (KES)\n${kod};A-${tur};Ürün ${tur};300\n`)).aktarmaId);
      const u = await urunOku(sube, kod);
      const sonuc = await Promise.allSettled([okut(sy, olay(kod)), k.urunArsivle(ana, sube, u.id, false, db), okut(sy, olay(kod), olay(kod))]);
      assert.deepEqual(sonuc.map((x) => (x.status === "rejected" ? String(x.reason) : "tamam")), ["tamam", "tamam", "tamam"]);
    }
    const rows = await okutmalar(sy);
    assert.equal(rows.length, 24);
    assert.ok(rows.every((x) => x.urunId !== null), "bekleyen kalmadı");
  });

  test("geri alınan aktarmanın kopyasındaki barkod satıştaki ürüne geçince bekleyen okutma ona bağlanır; barkodunu bırakan kopya hiçbir okutmada tanınmaz", async () => {
    const sube = await magaza();
    const asil = await urunEkle(sube, null, { ad: "Deneme Havlu", sku: "9XTST0001015." });
    const once = await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000013;9XGECICI;Deneme Havlu;1200\n");
    const [kopya] = await db.update(s.perakendeUrunler).set({ sku: "9XTST0001015" }).where(and(eq(s.perakendeUrunler.branchId, sube), eq(s.perakendeUrunler.sku, "9XGECICI"))).returning({ id: s.perakendeUrunler.id });
    const g = await ice.iceAktarmaGeriAlOnizle(ana, sube, once.aktarmaId, db);
    await ice.iceAktarmaGeriAl(ana, sube, once.aktarmaId, g.planOzeti, db);
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 3));
    assert.deepEqual(await urunleri(sy), [null], "kopya tanınmaz");
    const i = await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000013;9XTST0001015;Deneme Havlu;1200\n");
    assert.deepEqual([i.sayilar.guncel, i.sayilar.eslesme?.okutma], [1, 1]);
    assert.deepEqual(await urunleri(sy), [asil.urun.id], "okutma satıştaki ürüne bağlandı");
    await okut(sy, olay("9XTST0001015", 1));
    assert.equal((await okutmalar(sy)).filter((x) => x.urunId === kopya.id).length, 0, "kopyaya okutma gitmez");
  });

  /** Barkodu satıştaki ürüne geçmiş mağaza: `asil` satıştaki ürün, `kopya` barkodunu bırakmış arşivdeki kopya */
  const devirliMagaza = async () => {
    const sube = await magaza();
    const asil = await urunEkle(sube, null, { ad: "Deneme Havlu", sku: "9XTST0001015." });
    const once = await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000013;9XGECICI;Deneme Havlu;1200\n");
    const [kopya] = await db.update(s.perakendeUrunler).set({ sku: "9XTST0001015" }).where(and(eq(s.perakendeUrunler.branchId, sube), eq(s.perakendeUrunler.sku, "9XGECICI"))).returning({ id: s.perakendeUrunler.id });
    await geriAl(sube, once.aktarmaId);
    assert.equal((await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000013;9XTST0001015;Deneme Havlu;1200\n")).sayilar.guncel, 1);
    assert.equal((await urunOku(sube, "8680000000013")).id, asil.urun.id, "barkod satıştaki üründe");
    return { sube, asil: asil.urun.id, kopya: kopya.id };
  };
  /** Kasanın okutması: menüsündeki eski ürün kimliğiyle */
  const kasaOkutmasi = (urunId: number, barkod: string | null, adet: number) => ({ ...olay("x", adet), barkod, urunId }) as unknown as ReturnType<typeof olay>;

  test("barkodu satıştaki ürüne geçen kopyayı kasa sayımda hâlâ adıyla gönderirse okutma barkodun ürününe yazılır", async () => {
    const { sube, asil, kopya } = await devirliMagaza();
    const sy = await sayim(sube);
    const r = await okut(sy, kasaOkutmasi(kopya, "8680000000013", 3), olay("8680000000013", 2));
    assert.deepEqual([r.reddedilen, r.sonuclar.map((x) => x.urunId)], [[], [asil, asil]]);
    // Kodu barkod olarak başka üründe bulunmayan okutma bugünkü gibi okutulan ürününde kalır
    const s2 = await okut(sy, kasaOkutmasi(kopya, "9XTST0001015", 1), kasaOkutmasi(kopya, null, 1));
    assert.deepEqual(s2.sonuclar.map((x) => x.urunId), [kopya, kopya]);
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[asil, 5], [kopya, 2]], "sayılan adet satıştaki üründe toplanır");
  });

  test("barkodu satıştaki ürüne geçen kopyayı kasa mal kabulde hâlâ adıyla gönderirse gelen mal satıştaki ürüne yazılır", async () => {
    const { sube, asil, kopya } = await devirliMagaza();
    const mk = await malKabul(sube);
    const r = await okut(mk, kasaOkutmasi(kopya, "8680000000013", 4));
    assert.deepEqual([r.reddedilen, r.sonuclar.map((x) => x.urunId)], [[], [asil]]);
    assert.deepEqual((await b.tamamlamaOnizlemesi(ana, mk, sube, db)).engeller, [], "arşivdeki ürün engeli yok");
  });

  test("içe aktarma geçerli barkodun yerine başka numara yazınca ürününü yitiren okutmaların sayısı sonuçta söylenir; ürün formunda da", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 4), olay("8680000000013", 3), olay("8680000000020", 3), olay("8680000000037", 1));
    const ilk = await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000013;S-1;Curtain;1200\n8680000000020;S-2;Towel;300\n8680000000037;S-3;Mug;100\n");
    assert.deepEqual(ilk.sayilar.eslesme, { okutma: 4, belge: 1, urun: 3, kapali: [], kapaliFazla: 0 }, "yitiren yoksa alan da yok");
    // Harfli kod kayıtlı geçerli barkodun üstüne yazılmaz: okutmalar ürününde kalır
    const kod = await ice.iceAktarmaOnizle(ana, sube, { ad: "kod.csv", bayt: new Uint8Array(Buffer.from("Barcode;SKU;Name\nK0012345678;S-1;Curtain\nK0012345679;S-2;Bath towel\n", "utf8")) }, db);
    assert.ok(kod.tur === "onizleme");
    assert.deepEqual([kod.sayilar.guncel, kod.sayilar.degismeyen, kod.uyarilar.map((x) => x.kod)], [1, 1, ["barkod_korundu", "barkod_korundu"]]);
    const ku = await ice.iceAktarmaUygula(ana, sube, kod.aktarmaId, kod.planOzeti, db);
    assert.equal("eslesme" in ku.sayilar, false, "hiçbir okutma ürününü yitirmez");
    assert.equal((await urunOku(sube, "8680000000020")).ad, "Bath towel");
    assert.equal((await okutmalar(sy)).filter((x) => x.urunId === null).length, 0);
    const i = await iceri(sube, "Barcode;SKU\n12345;S-1\n12346;S-2\n");
    assert.deepEqual(i.sayilar.eslesme, { okutma: 0, belge: 0, urun: 0, kapali: [], kapaliFazla: 0, bekleyen: 3 });
    assert.equal((await okutmalar(sy)).filter((x) => x.urunId === null).length, 3);
    // Okutulurken eşleşen okutma üründe kalır: sayılmaz
    const kupa = await urunOku(sube, "8680000000037");
    await okut(sy, olay("8680000000037", 5));
    const f = await k.urunGuncelle(ana, sube, kupa.id, { barkod: "8680000000044" }, db);
    assert.deepEqual(f.eslesme, { okutma: 0, belge: 0, urun: 0, kapali: [], kapaliFazla: 0, bekleyen: 1 });
  });

  test("satıştaki ürünün kendi barkodu yüzünden reddedilen satır: barkodu silinip dosya yeniden yüklenince bitmiş sayımın okutmaları da satıştaki ürüne bağlanır", async () => {
    const sube = await magaza();
    const asil = await urunEkle(sube, "8680000000099", { ad: "Deneme Havlu", sku: "9XTST0001015." });
    const once = await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000013;9XGECICI;Deneme Havlu;1200\n");
    const [kopya] = await db.update(s.perakendeUrunler).set({ sku: "9XTST0001015" }).where(and(eq(s.perakendeUrunler.branchId, sube), eq(s.perakendeUrunler.sku, "9XGECICI"))).returning({ id: s.perakendeUrunler.id });
    await geriAl(sube, once.aktarmaId);
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 3), olay("8680000000099", 1));
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual(await satirlar(sy), [[asil.urun.id, 1]]);

    const dosya = "Barcode;SKU;Name;Price (KES)\n8680000000013;9XTST0001015;Deneme Havlu;1200\n";
    const on = await ice.iceAktarmaOnizle(ana, sube, { ad: "urunler.csv", bayt: new Uint8Array(Buffer.from(dosya, "utf8")) }, db);
    assert.equal(on.tur, "onizleme");
    if (on.tur !== "onizleme") return;
    assert.deepEqual([on.sayilar.hatali, on.hatalar.map((x) => x.kod)], [1, ["arsiv_kopyasinda"]]);
    // Cümlenin söylediği iki adım
    await k.urunGuncelle(ana, sube, asil.urun.id, { barkod: null }, db);
    const i = await iceri(sube, dosya);
    assert.deepEqual([i.sayilar.guncel, i.sayilar.eslesme?.okutma], [1, 1]);
    assert.ok((await okutmalar(sy)).every((x) => x.urunId === asil.urun.id), "iki okutma da satıştaki üründe");
    assert.deepEqual(await satirlar(sy), [[asil.urun.id, 4]], "sayılan adet tek üründe");
    assert.equal((await okutmalar(sy)).filter((x) => x.urunId === kopya.id).length, 0);
  });

  test("bitmiş sayımda kullanılan ürün içe aktarma geri alınırken atlanır", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    await okut(sy, olay("8680000000013", 2));
    const i = await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000013;S-1;Curtain;1200\n");
    await b.sayimiBitir(ana, sy, db);
    assert.equal((await ice.iceAktarmaGeriAlOnizle(ana, sube, i.aktarmaId, db)).atlanan.stok, 1);
  });

  test("bitir ve tamamla kendi belgesini son kez eşler (bu sürümden önce açılmış belge)", async () => {
    const sube = await magaza();
    const [sy, mk] = [await sayim(sube), await malKabul(sube)];
    await okut(sy, olay("8680000000013", 2));
    await okut(mk, olay("8680000000013", 5));
    // Ürün eşleştirme çalışmadan yazılmış (önceki sürümün kaydı)
    const [u] = await db.insert(s.perakendeUrunler).values({ branchId: sube, ad: "Eski", barkod: "8680000000013", satisBirimi: "adet", fiyat: 100 }).returning({ id: s.perakendeUrunler.id });
    const on = await b.tamamlamaOnizlemesi(ana, mk, sube, db);
    assert.deepEqual([on.engeller, on.ozet], [[], { urun: 1, adet: 5 }], "önizleme tamamlamanın sonucunu söyler");
    assert.deepEqual(await urunleri(mk), [null], "önizleme yazmaz");
    await b.belgeyiTamamla(ana, mk, db);
    await b.sayimiBitir(ana, sy, db);
    assert.deepEqual([await satirlar(mk), await satirlar(sy)], [[[u.id, 5]], [[u.id, 2]]]);
  });

  test("ürün tanıtma ile okutma aynı anda: kayıp ve kilitlenme yok", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    for (let tur = 0; tur < 8; tur++) {
      const kod = `99000000000${10 + tur}`;
      const sonuc = await Promise.allSettled([okut(sy, olay(kod)), urunEkle(sube, kod, { ad: `Ürün ${tur}` }), okut(sy, olay(kod), olay(kod))]);
      assert.deepEqual(sonuc.map((x) => (x.status === "rejected" ? String(x.reason) : "tamam")), ["tamam", "tamam", "tamam"]);
    }
    const rows = await okutmalar(sy);
    assert.equal(rows.length, 24);
    assert.ok(rows.every((x) => x.urunId !== null), "bekleyen kalmadı");
  });

  test("okutma belge kilidini tutarken gelen ürün onu bekler ve yazılan okutmayı bağlar", async () => {
    const sube = await magaza();
    const sy = await sayim(sube);
    const u = await urunEkle(sube, null);
    let kayit: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await b.subeKilitle(tx, sube);
      const belge = await b.belgeKilitle(tx, sy, sube);
      kayit = k.urunGuncelle(ana, sube, u.urun.id, { barkod: "8680000000013" }, db);
      await new Promise((r) => setTimeout(r, 300));
      const an = new Date();
      await b.olaylariYazIslemde(tx, belge, sube, { cihaz: "telefon-1", cihazAdi: null, gonderim: an, olaylar: [{ id: randomUUID(), barkod: "8680000000013", urunId: null, adet: 2, geriAlinan: null, bolum: null, not: null, zaman: an }] } as never, { cihaz: "telefon-1", cihazAdi: null }, { kisiId: ana.id, kisiAdi: ana.name });
    });
    await kayit;
    assert.deepEqual(await urunleri(sy), [u.urun.id]);
  });

  /** Kasadaki sayım: `n` ürün sayılmış, `bekleyen` kodlar tanıtılmayı bekliyor */
  const kasadaSayim = async (n: number, bekleyen: string[]) => {
    const sube = await magaza();
    const urunler = await db
      .insert(s.perakendeUrunler)
      .values(Array.from({ length: n }, (_, i) => ({ branchId: sube, ad: `Ürün ${i}`, barkod: `9910000000${100 + i}`, satisBirimi: "adet", fiyat: 100_00 })))
      .returning({ id: s.perakendeUrunler.id, barkod: s.perakendeUrunler.barkod });
    const sy = await sayim(sube);
    for (let i = 0; i < n; i += 100) await okut(sy, ...urunler.slice(i, i + 100).map((x) => olay(x.barkod!)));
    if (bekleyen.length) await okut(sy, ...bekleyen.map((x) => olay(x)));
    assert.equal((await b.sayimiBitir(ana, sy, db)).durum, "kasada");
    return { sube, sy, ids: urunler.map((x) => x.id) };
  };
  const hepsiTamam = async (isler: Promise<unknown>[], ne: string) => assert.deepEqual((await Promise.allSettled(isler)).flatMap((x) => (x.status === "rejected" ? [`${x.reason} ${x.reason?.cause ?? ""}`] : [])), [], ne);

  test("kasadaki sayım varken ürün tanıtma; fiyat, toplu fiyat ve arşivle aynı anda: kilitlenme yok", async () => {
    const TUR = 12;
    const kodlar = Array.from({ length: TUR }, (_, i) => `99200000000${10 + i}`);
    const { sube, sy, ids } = await kasadaSayim(120, kodlar);
    const revOku = async (liste: number[]) => {
      const rows = await db.select({ id: s.perakendeUrunler.id, rev: s.perakendeUrunler.rev }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, sube));
      return rows.filter((x) => liste.includes(x.id)).map((x) => [x.id, x.rev]);
    };
    for (let tur = 0; tur < TUR; tur++) {
      const tanit =
        tur % 3 === 0
          ? urunEkle(sube, kodlar[tur], { ad: `Yeni ${tur}` })
          : tur % 3 === 1
            ? k.urunGuncelle(ana, sube, ids[tur], { barkod: kodlar[tur] }, db)
            : iceri(sube, `Barcode;SKU;Name;Price (KES)\n${kodlar[tur]};Y-${tur};Yeni ${tur};300\n`);
      const hedef = await revOku(ids.slice(80, 110));
      await hepsiTamam(
        [
          tanit,
          ...[20, 45, 70].map((i) => k.urunGuncelle(ana, sube, ids[i], { fiyat: (200 + tur) * 100 }, db)),
          k.urunArsivle(ana, sube, ids[115], tur % 2 === 0, db),
          k.topluUygula(ana, sube, { tur: "fiyat", fiyat: (300 + tur) * 100 }, hedef, db),
        ],
        `tur ${tur}`,
      );
    }
    assert.equal((await belgeOku(sy)).durum, "kasada");
    assert.ok((await urunleri(sy)).every((x) => x !== null), "hepsi bağlandı");
  });

  test("içe aktarmayı geri alırken açılan sayımın okutması görülür: ürün arşivlenmez", async () => {
    const sube = await magaza();
    const i = await iceri(sube, "Barcode;SKU;Name;Price (KES)\n8680000000013;S-1;Curtain;1200\n");
    const on = await ice.iceAktarmaGeriAlOnizle(ana, sube, i.aktarmaId, db);
    let geri: Promise<string> = Promise.resolve("");
    await db.transaction(async (tx) => {
      const sy = (await b.belgeAc(ana, sube, { tur: "sayim", kapsam: "tam" }, tx as unknown as DB)).id;
      const belge = await b.belgeKilitle(tx, sy, sube);
      const an = new Date();
      await b.olaylariYazIslemde(tx, belge, sube, { cihaz: "telefon-1", cihazAdi: null, gonderim: an, olaylar: [{ id: randomUUID(), barkod: "8680000000013", urunId: null, adet: 2, geriAlinan: null, bolum: null, not: null, zaman: an }] } as never, { cihaz: "telefon-1", cihazAdi: null }, { kisiId: ana.id, kisiAdi: ana.name });
      geri = ice.iceAktarmaGeriAl(ana, sube, i.aktarmaId, on.planOzeti, db).then(
        () => "geri alındı",
        (e: Error) => e.message,
      );
      await new Promise((r) => setTimeout(r, 300));
    });
    assert.match(await geri, /değişti/, "okutma görüldü: plan değişti, hiçbir şey yazılmadı");
    const [u] = await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, sube));
    assert.equal(u.arsivlendiAt, null);
  });

  test("bitmiş sayımda adet düzeltmesi okutmanın bugünkü ürününde kalır (barkodu üründen alınmış ya da başka ürüne geçmiş)", async () => {
    const sube = await magaza();
    const q = await urunEkle(sube, "8680000000037", { ad: "Öbür" });
    const sy = await sayim(sube);
    const x = olay("8680000000013", 3);
    await okut(sy, x, olay("8680000000037"));
    const p = await urunEkle(sube, "8680000000013");
    await b.sayimiBitir(ana, sy, db);
    const duzelt = (olayId: string, yeniAdet: number, yeniOlayId: string) =>
      b.adetDuzelt(ana, sy, { olayId, yeniAdet, geriAlmaId: randomUUID(), yeniOlayId, cihaz: "telefon-1", zaman: new Date().toISOString(), gonderim: new Date().toISOString() }, db);
    await k.urunGuncelle(ana, sube, p.urun.id, { barkod: "8680000000020" }, db);
    const ikinci = randomUUID();
    await duzelt(x.id, 5, ikinci);
    assert.deepEqual(await satirlar(sy), [[q.urun.id, 1], [p.urun.id, 5]], "barkodun sahibi yok");
    await k.urunGuncelle(ana, sube, q.urun.id, { barkod: "8680000000013" }, db);
    await duzelt(ikinci, 6, randomUUID());
    assert.deepEqual(await satirlar(sy), [[q.urun.id, 1], [p.urun.id, 6]], "barkod başka üründe");
  });
});
