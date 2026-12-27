// Mağazanın iç depoları ve depo transferi, kasa uçlarında (sözleşme seviyesi 3; docs/MAGAZA-STOK-SOZLESME.md › Sürüm uyumu),
// gerçek Postgres'te, yol işleyicilerinin kendisiyle ve imzalı istekle:
// - bağlantı: panelin duyurduğu seviye; depo eklemek, arşivlemek ya da arşivden çıkarmak işareti değiştirmez; kafe şubesinde alan yok;
// - liste `v=3`: `depolar` (şubenin bütün depoları, arşivdekiler `aktif: false`, kimliğe göre) her yanıtta, depolu belgede
//   `depo`, transferde `hedefDepo`; deposuz belge `v=2`'dekiyle aynı; taslak transfer `acik`'e girmez;
// - `acik` (KP-55): açık sayım, mal kabul ve taslak stok çıkışı; depodaki belgede `yer` (deponun adı), Mağaza'dakinde yok; eski
//   kasanın okuduğu başlık aynı; kasadan okutulan ürün stok çıkışının aynı belgesine yazılır, tamamlanan belge listeden düşer;
// - liste `v=2`: `depolar` yok, transfer ve depolu belge verilmez, kilitlenmez, kasa kimliği yazılmaz;
// - bildirimler: `uygulandi`'nın `depoBakiyeleri` özetin depo dağılımına işlenir (sıfır siler, NULL'a dokunmaz, başka şubenin
//   deposu ve ürünü atılır); `ozet` tam listeyi yazar, alan yokken NULL; deneme kuralları; `durum` `depo_yok`; seviye 3'ün
//   altındaki gövdede `depoBakiyeleri` 400; sözleşmenin üç örnek gövdesi 200.
// Seviye 2 ile bayt bayt aynılık (kafe) tests/stok-kasa-sabit-db.test.ts'te, sayfa bölünmesinde `depolar` tests/stok-kasa-db.test.ts'te.
//
// STOK_KASA_DEPO_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-kasa-depo-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import { STOK_SOZLESME_SEVIYESI } from "../src/lib/perakende/stok-kasa";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.STOK_KASA_DEPO_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_kasa_depo_${process.pid}`;
const BASE = "https://ladmin.laffogato.net";
// Uydurma anahtarlar; gerçek değil
const ANAHTAR: Record<string, string> = {
  nairobi: "nairobi-uydurma-depo-anahtari-0123456789-abcdefgh",
  mombasa: "mombasa-uydurma-depo-anahtari-0123456789-abcdefgh",
  tuzla: "tuzla-uydurma-depo-anahtari-0123456789-abcdefghij",
};
const KASA = "KASA-nairobi-D1";

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;
type Yol = { GET?: (r: NextRequest) => Promise<Response>; POST?: (r: NextRequest) => Promise<Response> };
type Yanit = { durum: number; govde: Record<string, unknown> };
type Belge = Record<string, unknown> & { id: number };

describe("iç depolar ve depo transferi, kasa uçlarında (seviye 3)", { skip: !SERVER_URL && "STOK_KASA_DEPO_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let d: typeof import("../src/server/perakende/ic-depo");
  let uc: typeof import("../src/server/asilpos/stok-belgesi");
  let ana: Kisi;
  const urun = { bej: 0, gri: 0, tava: 0, mombasa: 0 };
  const depo = { arka: 0, ust: 0, mombasa: 0 };
  /** Nairobi'nin belgeleri */
  const belge = { mkDepo: 0, transfer: 0, transferHedef: 0, cikis: 0, mk: 0, sayim: 0, taslak: 0 };
  const yol = {} as Record<"belgeler" | "durum" | "uygulandi" | "olaylar" | "ozet" | "baglanti", Yol>;
  const afters: (() => unknown)[] = [];
  const ADRES: Record<keyof typeof yol, string> = {
    belgeler: "/api/panel/pos/stok/belgeler",
    durum: "/api/panel/pos/stok/belge/durum",
    uygulandi: "/api/panel/pos/stok/belge/uygulandi",
    olaylar: "/api/panel/pos/stok/belge/olaylar",
    ozet: "/api/panel/pos/stok/ozet",
    baglanti: "/api/panel/pos/baglanti",
  };

  /** İmzalı isteği yol işleyicisine verir; günlük susturulur, yanıttan sonra `after` işleri koşulur */
  const iste = async (ad: keyof typeof yol, sube: string, o: { sorgu?: Record<string, string>; govde?: unknown } = {}): Promise<Yanit> => {
    const route = yol[ad];
    const yontem = route.GET ? "GET" : "POST";
    const u = new URL(`${BASE}${ADRES[ad]}`);
    for (const [k, v] of Object.entries(o.sorgu ?? { sube })) u.searchParams.set(k, v);
    const govde = o.govde === undefined ? "" : JSON.stringify(o.govde);
    const basliklar: Record<string, string> = signedHeaders(ANAHTAR[sube], yontem, u, govde, Date.now());
    if (yontem === "POST") basliklar["content-type"] = "application/json";
    const sakli = { info: console.info, warn: console.warn, error: console.error };
    Object.assign(console, { info: () => {}, warn: () => {}, error: () => {} });
    try {
      const res = await route[yontem]!(new Request(u.href, { method: yontem, headers: basliklar, ...(yontem === "POST" ? { body: govde } : {}) }) as unknown as NextRequest);
      const metin = await res.text();
      return { durum: res.status, govde: metin ? (JSON.parse(metin) as Record<string, unknown>) : {} };
    } finally {
      Object.assign(console, sakli);
      for (const fn of afters.splice(0)) await fn();
      uc.stokBelgeLimiter.reset();
    }
  };
  const liste = (v: string, kasa = KASA) => iste("belgeler", "nairobi", { sorgu: { sube: "nairobi", kasa, v } });
  const baglanti = (sube: string, stok?: string) => iste("baglanti", sube, { sorgu: { sube, uygulanan: "", ksurum: "0.85.0", kbuild: "202612211000", ...(stok === undefined ? {} : { stok }) } });
  let sayac = 0;
  const anahtar = () => `depo-kayit-${++sayac}-${randomUUID().slice(0, 8)}`;
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const ozetOku = async (egitim = false) => (await db.select().from(s.magazaStokOzetleri).where(and(eq(s.magazaStokOzetleri.branchId, "nairobi"), eq(s.magazaStokOzetleri.egitim, egitim))))[0];
  const simdi = () => new Date().toISOString();
  const okut = (id: number, urunId: number, adet: number) =>
    b.okutmalariYaz(ana, id, { cihaz: "telefon-depo-01", cihazAdi: "Zebra", gonderim: simdi(), olaylar: Array.from({ length: adet }, () => ({ id: randomUUID(), barkod: null, urunId, adet: 1, zaman: simdi() })) }, db);
  /** Özetin anı her gönderimde ileri gider (eski an yok sayılır) */
  let ozetAni = Date.now() - 6 * 3_600_000;
  const ozetGovdesi = (o: Record<string, unknown>) => ({ v: 3, sube: "nairobi", kasa: KASA, anahtar: anahtar(), egitim: false, an: new Date((ozetAni += 60_000)).toISOString(), neden: "belge", bakiyeler: [], disarida: 0, ...o });
  const uygulandiGovdesi = async (id: number, o: Record<string, unknown>) => ({ v: 3, sube: "nairobi", kasa: KASA, anahtar: anahtar(), belge: id, surum: (await belgeOku(id)).surum, egitim: false, an: simdi(), uygulanan: [], uygulanmayan: [], ...o });

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-kasa-depo-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: "asil@ornek.com" });
    delete process.env.RESEND_API_KEY;
    for (const k of Object.keys(process.env)) if (/SYNC_SECRET/.test(k)) delete process.env[k];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
    ]);
    const id = (await db.insert(s.users).values({ name: "Asıl", email: "asil@ornek.com", role: "admin", branchId: null, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    ana = { id, name: "Asıl", role: "admin", branchId: null };
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [sube, key] of Object.entries(ANAHTAR)) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, sube, { secret: key }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    const k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    d = await import("../src/server/perakende/ic-depo");
    uc = await import("../src/server/asilpos/stok-belgesi");
    const yeni = async (sube: string, girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(ana, sube, girdi)).urun.id;
    urun.bej = await yeni("nairobi", { ad: "Pillow White", barkod: "2000000000017", sku: "PIL-WHT-5070", kategoriYolu: "Bedroom", fiyat: 990_00 });
    urun.gri = await yeni("nairobi", { ad: "Towel Grey", sku: "TWL-GRY-70", kategoriYolu: "Bath", fiyat: 450_00 });
    urun.tava = await yeni("nairobi", { ad: "Frying Pan", barkod: "8680000000051", kategoriYolu: "Kitchen", fiyat: 1_200_00 });
    urun.mombasa = await yeni("mombasa", { ad: "Pillow White", barkod: "2000000000017", fiyat: 990_00 });
    yol.belgeler = await import("../src/app/api/panel/pos/stok/belgeler/route");
    yol.durum = await import("../src/app/api/panel/pos/stok/belge/durum/route");
    yol.uygulandi = await import("../src/app/api/panel/pos/stok/belge/uygulandi/route");
    yol.olaylar = await import("../src/app/api/panel/pos/stok/belge/olaylar/route");
    yol.ozet = await import("../src/app/api/panel/pos/stok/ozet/route");
    yol.baglanti = await import("../src/app/api/panel/pos/baglanti/route");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("bağlantı: panelin duyurduğu seviye; depo eklemek, arşivlemek ve arşivden çıkarmak işareti değiştirmez; kafede alan yok", async () => {
    const once = await baglanti("nairobi", "3");
    assert.equal(once.durum, 200);
    assert.deepEqual(once.govde.stok, { isaret: "0", v: STOK_SOZLESME_SEVIYESI });
    const kayit = (await db.execute(sql`select value from integration_state where key = 'pos_kasa_stok:nairobi'`)) as unknown as { value: { seviye: number } }[];
    assert.equal(kayit[0]?.value.seviye, 3);
    depo.arka = (await d.depoKaydet(ana, "nairobi", { ad: "Arka depo", kod: "arka" }, db)).id;
    depo.ust = (await d.depoKaydet(ana, "nairobi", { ad: "Üst kat" }, db)).id;
    depo.mombasa = (await d.depoKaydet(ana, "mombasa", { ad: "Back room", kod: "BACK" }, db)).id;
    await d.depoKaydet(ana, "nairobi", { id: depo.arka, ad: "Arka depo", kod: "ARKA", not: "Raf 1-4" }, db);
    await d.depoArsivle(ana, "nairobi", depo.ust, db);
    await d.depoGeriAl(ana, "nairobi", depo.ust, db);
    await d.depoArsivle(ana, "nairobi", depo.ust, db);
    assert.deepEqual((await baglanti("nairobi", "3")).govde.stok, { isaret: "0", v: STOK_SOZLESME_SEVIYESI }, "depo yazımı işareti değiştirmez");
    // Kafe şubesi: seviye 3'ü bilen kasa sorsa da alan yok
    const tuzla = await baglanti("tuzla", "3");
    assert.equal(tuzla.durum, 200);
    assert.equal("stok" in tuzla.govde, false);
  });

  test("liste v=2: depolar yok; transfer ve depolu belge verilmez, kilitlenmez, kasa kimliği yazılmaz; deposuz belge bugünkü gibi", async () => {
    const tamamla = async (id: number) => void (await b.belgeyiTamamla(ana, id, db));
    belge.mkDepo = (await b.belgeAc(ana, "nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-901", depo: depo.arka }, db)).id;
    await okut(belge.mkDepo, urun.bej, 24);
    await tamamla(belge.mkDepo);
    belge.transfer = (await b.belgeAc(ana, "nairobi", { tur: "transfer", depo: depo.arka, hedefDepo: null }, db)).id;
    await okut(belge.transfer, urun.bej, 6);
    await okut(belge.transfer, urun.gri, 2);
    await tamamla(belge.transfer);
    belge.transferHedef = (await b.belgeAc(ana, "nairobi", { tur: "transfer", hedefDepo: depo.arka }, db)).id;
    await okut(belge.transferHedef, urun.gri, 1);
    await tamamla(belge.transferHedef);
    belge.cikis = (await b.belgeAc(ana, "nairobi", { tur: "cikis", neden: "hasar" }, db)).id;
    await okut(belge.cikis, urun.tava, 1);
    await tamamla(belge.cikis);
    belge.mk = (await b.belgeAc(ana, "nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-902" }, db)).id;
    await okut(belge.mk, urun.tava, 3);
    await tamamla(belge.mk);
    belge.sayim = (await b.belgeAc(ana, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.arka }, db)).id;
    await okut(belge.sayim, urun.bej, 17);
    await b.sayimiBitir(ana, belge.sayim, db);
    // Taslak transfer açık listeye girmez
    belge.taslak = (await b.belgeAc(ana, "nairobi", { tur: "transfer", depo: depo.arka }, db)).id;

    const r = await liste("2");
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(Object.keys(r.govde), ["v", "sube", "simdi", "isaret", "belgeler", "acik"]);
    const g = r.govde as { v: number; belgeler: Belge[]; acik: unknown[] };
    assert.equal(g.v, 2);
    assert.deepEqual(
      g.belgeler.map((x) => [x.id, x.tur]),
      [
        [belge.cikis, "cikis"],
        [belge.mk, "mal_kabul"],
      ],
    );
    for (const x of g.belgeler) assert.ok(!("depo" in x) && !("hedefDepo" in x), String(x.id));
    assert.deepEqual(g.acik, []);
    // Geri tutulan belgeler kilitlenmedi ve kasaya bağlanmadı; verilenler bağlandı
    for (const id of [belge.mkDepo, belge.transfer, belge.transferHedef, belge.sayim]) {
      const x = await belgeOku(id);
      assert.deepEqual([x.kasaKimligi, x.cekildiAt], [null, null], String(id));
    }
    for (const id of [belge.cikis, belge.mk]) assert.equal((await belgeOku(id)).kasaKimligi, KASA);
    deposuzV2 = g.belgeler;
  });

  let deposuzV2: Belge[] = [];

  test("liste v=3: depolar her yanıtta (arşiv dahil, kimliğe göre); depolu belgede depo, transferde hedefDepo; deposuz belge aynı", async () => {
    const r = await liste("3");
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(Object.keys(r.govde), ["v", "sube", "simdi", "isaret", "depolar", "belgeler", "acik"]);
    const g = r.govde as { v: number; isaret: string; depolar: unknown[]; belgeler: Belge[]; acik: unknown[] };
    assert.equal(g.v, 3);
    assert.deepEqual(g.depolar, [
      { id: depo.arka, ad: "Arka depo", kod: "ARKA", aktif: true },
      { id: depo.ust, ad: "Üst kat", kod: null, aktif: false },
    ]);
    assert.deepEqual(
      g.belgeler.map((x) => [x.id, x.tur, x.depo ?? null, x.hedefDepo ?? null]),
      [
        [belge.mkDepo, "mal_kabul", depo.arka, null],
        [belge.transfer, "transfer", depo.arka, null],
        [belge.transferHedef, "transfer", null, depo.arka],
        [belge.cikis, "cikis", null, null],
        [belge.mk, "mal_kabul", null, null],
        [belge.sayim, "sayim", depo.arka, null],
      ],
    );
    // Alan yalnız değer bir depoyken (null yazılmaz); transfer onaylı, satırları mal kabulün biçiminde
    const tr = g.belgeler[1];
    assert.deepEqual(Object.keys(tr), ["id", "surum", "tur", "durum", "onaylandi", "onaylayan", "depo", "satirlar"]);
    assert.deepEqual(tr.satirlar, [
      [urun.bej, "2000000000017", "PIL-WHT-5070", 6],
      [urun.gri, null, "TWL-GRY-70", 2],
    ]);
    assert.ok(!("hedefDepo" in tr) && !("depo" in g.belgeler[2]));
    const sayim = g.belgeler[5];
    assert.deepEqual(Object.keys(sayim), ["id", "surum", "tur", "durum", "kapsam", "acilis", "bitti", "depo", "satirlar"]);
    // Her belgenin deposu aynı yanıtın depolarında
    const ids = new Set((g.depolar as { id: number }[]).map((x) => x.id));
    for (const x of g.belgeler) for (const k of ["depo", "hedefDepo"]) if (k in x) assert.ok(ids.has(x[k] as number), `${x.id} ${k}`);
    // Deposuz belge v=2'dekiyle bayt bayt aynı
    assert.deepEqual(
      JSON.stringify(g.belgeler.filter((x) => x.id === belge.cikis || x.id === belge.mk)),
      JSON.stringify(deposuzV2),
    );
    assert.deepEqual(g.acik, [], "taslak transfer açık listeye girmez");
    for (const id of [belge.mkDepo, belge.transfer, belge.transferHedef, belge.sayim]) assert.equal((await belgeOku(id)).kasaKimligi, KASA, String(id));
    // Başka şubenin deposu Nairobi'nin listesinde yok; Mombasa'nın listesinde yalnız kendi deposu
    const m = await iste("belgeler", "mombasa", { sorgu: { sube: "mombasa", kasa: "KASA-mombasa-D1", v: "3" } });
    assert.deepEqual(m.govde.depolar, [{ id: depo.mombasa, ad: "Back room", kod: "BACK", aktif: true }]);
    // Depo yokken boş dizi; işaret bağlantınınkiyle aynı
    assert.deepEqual((await baglanti("nairobi", "3")).govde.stok, { isaret: g.isaret, v: STOK_SOZLESME_SEVIYESI });
  });

  test("durum: depo_yok öbür bekleme nedenleri gibi yazılır; belgenin durumu ve sürümü değişmez", async () => {
    const once = await belgeOku(belge.mkDepo);
    const r = await iste("durum", "nairobi", { govde: { v: 3, sube: "nairobi", kasa: KASA, anahtar: anahtar(), belge: belge.mkDepo, surum: once.surum, egitim: false, durum: "bekliyor", neden: "depo_yok", sayi: 1 } });
    assert.deepEqual([r.durum, r.govde.ok, r.govde.tekrar], [200, true, false], JSON.stringify(r.govde));
    const sonra = await belgeOku(belge.mkDepo);
    assert.deepEqual([sonra.durum, sonra.surum, sonra.kasaDurumNeden, sonra.kasaDurumSayi], [once.durum, once.surum, "depo_yok", 1]);
  });

  test("özet: tam liste yazılır (yalnız şubenin deposu ve ürünü, sıfırsız, sıralı); seviye 3 gövdede alan yokken ve seviye 2 gövdede NULL", async () => {
    const r = await iste("ozet", "nairobi", {
      govde: ozetGovdesi({
        bakiyeler: [[urun.bej, 41], [urun.gri, 9], [urun.tava, 0]],
        depoBakiyeleri: [[depo.ust, urun.gri, 2], [depo.arka, urun.gri, 3], [depo.arka, urun.bej, 18], [depo.arka, urun.tava, 0], [depo.mombasa, urun.bej, 5], [depo.arka, urun.mombasa, 4], [999_999, urun.bej, 1]],
      }),
    });
    assert.deepEqual([r.durum, r.govde.tekrar], [200, false], JSON.stringify(r.govde));
    const o = await ozetOku();
    assert.deepEqual(o.depoBakiyeleri, [
      [depo.arka, urun.bej, 18],
      [depo.arka, urun.gri, 3],
      [depo.ust, urun.gri, 2],
    ]);
    // Alan yokken (seviye 3 gövdede de) dağılım bilinmiyor
    assert.equal((await iste("ozet", "nairobi", { govde: ozetGovdesi({ bakiyeler: [[urun.bej, 41]] }) })).durum, 200);
    assert.equal((await ozetOku()).depoBakiyeleri, null);
    // Boş liste: dağılım biliniyor, depoda mal yok
    assert.equal((await iste("ozet", "nairobi", { govde: ozetGovdesi({ bakiyeler: [], depoBakiyeleri: [] }) })).durum, 200);
    assert.deepEqual((await ozetOku()).depoBakiyeleri, []);
    // Seviye 2 gövde: alan yok, dağılım NULL; alan gelirse 400
    assert.equal((await iste("ozet", "nairobi", { govde: ozetGovdesi({ v: 2, bakiyeler: [] }) })).durum, 200);
    assert.equal((await ozetOku()).depoBakiyeleri, null);
    const red = await iste("ozet", "nairobi", { govde: ozetGovdesi({ v: 2, bakiyeler: [], depoBakiyeleri: [] }) });
    assert.deepEqual([red.durum, red.govde], [400, { error: "invalid", field: "depoBakiyeleri" }]);
  });

  test("uygulandı: depoBakiyeleri dağılıma işlenir (sıfır siler; başka şubenin deposu ve ürünü atılır); dağılım NULL iken dokunulmaz", async () => {
    // Sözleşmenin `ozet` örneği: önce dağılım bilinir
    const oz = await iste("ozet", "nairobi", { govde: ozetGovdesi({ bakiyeler: [[urun.bej, 41], [urun.gri, 9], [urun.tava, 0]], depoBakiyeleri: [[depo.arka, urun.bej, 24], [depo.arka, urun.gri, 2]] }) });
    assert.equal(oz.durum, 200, JSON.stringify(oz.govde));
    // Sözleşmenin `uygulandi` örneği: transfer depo → Mağaza
    const u = await iste("uygulandi", "nairobi", {
      govde: await uygulandiGovdesi(belge.transfer, {
        uygulanan: [[urun.bej, 6], [urun.gri, 2]],
        bakiyeler: [[urun.bej, 41], [urun.gri, 9]],
        depoBakiyeleri: [[depo.arka, urun.bej, 18], [depo.arka, urun.gri, 0], [depo.mombasa, urun.bej, 7], [depo.arka, urun.mombasa, 1], [depo.ust, urun.tava, 5]],
      }),
    });
    assert.deepEqual([u.durum, u.govde.tekrar], [200, false], JSON.stringify(u.govde));
    assert.equal((await belgeOku(belge.transfer)).durum, "uygulandi");
    const o = await ozetOku();
    assert.deepEqual(o.depoBakiyeleri, [
      [depo.arka, urun.bej, 18],
      [depo.ust, urun.tava, 5],
    ]);
    assert.deepEqual(o.bakiyeler, [
      [urun.bej, 41],
      [urun.gri, 9],
      [urun.tava, 0],
    ]);
    // Seviye 2 gövdede alan 400
    const red = await iste("uygulandi", "nairobi", { govde: await uygulandiGovdesi(belge.transferHedef, { v: 2, depoBakiyeleri: [] }) });
    assert.deepEqual([red.durum, red.govde], [400, { error: "invalid", field: "depoBakiyeleri" }]);
    // Dağılım bilinmiyorken (NULL) uygulandının depo yaması dokunmaz
    assert.equal((await iste("ozet", "nairobi", { govde: ozetGovdesi({ v: 2, bakiyeler: [[urun.gri, 9]] }) })).durum, 200);
    const n = await iste("uygulandi", "nairobi", { govde: await uygulandiGovdesi(belge.transferHedef, { uygulanan: [[urun.gri, 1]], bakiyeler: [[urun.gri, 9]], depoBakiyeleri: [[depo.arka, urun.gri, 1]] }) });
    assert.equal(n.durum, 200, JSON.stringify(n.govde));
    assert.equal((await ozetOku()).depoBakiyeleri, null);
    // Alan yokken boş: dağılım değişmez
    await iste("ozet", "nairobi", { govde: ozetGovdesi({ bakiyeler: [[urun.bej, 41]], depoBakiyeleri: [[depo.arka, urun.bej, 18]] }) });
    const bos = await iste("uygulandi", "nairobi", { govde: await uygulandiGovdesi(belge.mk, { uygulanan: [[urun.tava, 3]], bakiyeler: [[urun.tava, 3]] }) });
    assert.equal(bos.durum, 200, JSON.stringify(bos.govde));
    assert.deepEqual((await ozetOku()).depoBakiyeleri, [[depo.arka, urun.bej, 18]]);
  });

  test("eğitim: deneme özetinin dağılımı ayrı; uygulandı aynı kipe işler; gerçek özet ve deneme bitti deneme dağılımını da siler", async () => {
    const deneme = (o: Record<string, unknown>) => iste("ozet", "nairobi", { govde: ozetGovdesi({ egitim: true, ...o }) });
    assert.equal((await deneme({ bakiyeler: [[urun.bej, 5]], depoBakiyeleri: [[depo.arka, urun.bej, 5]] })).durum, 200);
    assert.deepEqual((await ozetOku(true)).depoBakiyeleri, [[depo.arka, urun.bej, 5]]);
    const gercekOnce = (await ozetOku()).depoBakiyeleri;
    const u = await iste("uygulandi", "nairobi", { govde: await uygulandiGovdesi(belge.cikis, { egitim: true, uygulanan: [[urun.tava, -1]], bakiyeler: [[urun.bej, 5]], depoBakiyeleri: [[depo.arka, urun.bej, 2]] }) });
    assert.equal(u.durum, 200, JSON.stringify(u.govde));
    assert.deepEqual((await ozetOku(true)).depoBakiyeleri, [[depo.arka, urun.bej, 2]]);
    assert.deepEqual((await ozetOku()).depoBakiyeleri, gercekOnce, "deneme uygulaması gerçek dağılıma dokunmaz");
    // Gerçek özet deneme özetini siler: bakiyeler ve dağılım NULL
    assert.equal((await iste("ozet", "nairobi", { govde: ozetGovdesi({ bakiyeler: [[urun.bej, 41]], depoBakiyeleri: [[depo.arka, urun.bej, 18]] }) })).durum, 200);
    const silinen = await ozetOku(true);
    assert.deepEqual([silinen.bakiyeler, silinen.depoBakiyeleri], [null, null]);
    // Deneme bitti: deneme özetinin ikisi de NULL
    assert.equal((await deneme({ bakiyeler: [[urun.bej, 1]], depoBakiyeleri: [[depo.arka, urun.bej, 1]] })).durum, 200);
    assert.equal((await deneme({ neden: "deneme_bitti", bakiyeler: [], depoBakiyeleri: [] })).durum, 200);
    const bitti = await ozetOku(true);
    assert.deepEqual([bitti.bakiyeler, bitti.depoBakiyeleri], [null, null]);
    assert.deepEqual((await ozetOku()).depoBakiyeleri, [[depo.arka, urun.bej, 18]]);
  });

  test("açık belgeler: sayım, mal kabul ve taslak stok çıkışı; depodakinde `yer`; eski kasanın okuduğu değişmez; kasadan okutulan çıkış aynı belgede", async () => {
    const MK = "KASA-mombasa-D2";
    const mListe = async (v: string) => {
      const r = await iste("belgeler", "mombasa", { sorgu: { sube: "mombasa", kasa: MK, v } });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      return r.govde as { isaret: string; belgeler: Belge[]; acik: Belge[] };
    };
    const isaret = async () => (await baglanti("mombasa", "3")).govde.stok as { isaret: string };
    await isaret(); // kasanın seviyesi yazılır: yer seçimi açılır
    assert.deepEqual((await mListe("3")).acik, []);

    const ac = async (g: Parameters<typeof b.belgeAc>[2]) => (await b.belgeAc(ana, "mombasa", g, db)).id;
    const sayim = await ac({ tur: "sayim", kapsam: "tam", depo: depo.mombasa });
    const mk = await ac({ tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-12", tedarikciAdi: "Acme Textiles" });
    const mkDepo = await ac({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-950", depo: depo.mombasa });
    const once = await isaret();
    const cikis = await ac({ tur: "cikis", neden: "hasar" });
    assert.notDeepEqual(await isaret(), once, "stok çıkışı açılınca işaret değişir: kasa listeyi yeniden çeker");
    const cikisDepo = await ac({ tur: "cikis", neden: "kayip", not: "Raf 3", depo: depo.mombasa });
    await ac({ tur: "transfer", depo: depo.mombasa });

    const an = async (id: number) => (await belgeOku(id)).acildiAt.toISOString();
    const beklenen = [
      { id: sayim, tur: "sayim", kapsam: "tam", yer: "Back room", acildi: await an(sayim) },
      { id: mk, tur: "mal_kabul", acildi: await an(mk) },
      { id: mkDepo, tur: "mal_kabul", yer: "Back room", acildi: await an(mkDepo) },
      { id: cikis, tur: "cikis", acildi: await an(cikis) },
      { id: cikisDepo, tur: "cikis", yer: "Back room", acildi: await an(cikisDepo) },
    ];
    // Yalnız başlık (adet, beklenen, neden ve not yok); taslak transfer girmez; alan ve sıra bayt bayt, her seviyede aynı
    for (const v of ["3", "2", "1"]) assert.equal(JSON.stringify((await mListe(v)).acik), JSON.stringify(beklenen), `v=${v}`);
    // Eski kasa (yalnız mal kabul, `id` ve `acildi`) bugünkünü okur: yeni tür ve `yer` ona görünmez
    const eskiKasa = (acik: Belge[]) => acik.filter((x) => x.tur === "mal_kabul").map((x) => [x.id, x.acildi]);
    assert.deepEqual(eskiKasa((await mListe("2")).acik), [[mk, await an(mk)], [mkDepo, await an(mkDepo)]]);
    // Başka mağazanın listesinde yok
    assert.deepEqual((await liste("3")).govde.acik, []);

    // Deponun adı değişince işaret değişmez; sonraki liste yeni adı verir
    const adOnce = await isaret();
    await d.depoKaydet(ana, "mombasa", { id: depo.mombasa, ad: "Back store", kod: "BACK" }, db);
    assert.deepEqual(await isaret(), adOnce);
    assert.deepEqual((await mListe("3")).acik.map((x) => x.yer ?? null), ["Back store", null, "Back store", null, "Back store"]);

    // Kasadan okutulan ürün deposu olan çıkışın kendisine yazılır, bir kez
    const govde = { v: 3, sube: "mombasa", kasa: MK, belge: cikisDepo, gonderim: simdi(), olaylar: [{ id: randomUUID(), barkod: "2000000000017", adet: 2, kisi: "Amina", zaman: simdi() }] };
    const o = await iste("olaylar", "mombasa", { govde });
    assert.deepEqual([o.durum, o.govde.yazilan, o.govde.yinelenen], [200, 1, 0], JSON.stringify(o.govde));
    const tekrar = await iste("olaylar", "mombasa", { govde });
    assert.deepEqual([tekrar.durum, tekrar.govde.yazilan, tekrar.govde.yinelenen], [200, 0, 1]);
    // Tamamlama panelde: belge açık listeden düşer, kasanın işi olarak gelir; sonra gelen okutma `belge_kapali`
    await b.belgeyiTamamla(ana, cikisDepo, db);
    await b.belgeyiIptalEt(ana, cikis, "Yanlış açıldı", db);
    const son = await mListe("3");
    assert.deepEqual(son.acik.map((x) => x.id), [sayim, mk, mkDepo]);
    assert.deepEqual(
      son.belgeler.map((x) => [x.id, x.tur, x.depo, x.satirlar]),
      [[cikisDepo, "cikis", depo.mombasa, [[urun.mombasa, "2000000000017", null, 2]]]],
    );
    const gec = await iste("olaylar", "mombasa", { govde: { ...govde, olaylar: [{ ...govde.olaylar[0], id: randomUUID() }] } });
    assert.deepEqual([gec.durum, gec.govde], [409, { error: "belge_kapali" }]);
  });

  test("Mağaza'nın bölüm sayımı kasa uçlarında kategori sayımıdır: bölüm hatta yok, alanlar aynı", async () => {
    const bl = await import("../src/server/perakende/depo-bolumu");
    const koridor = (await bl.bolumKaydet(ana, "nairobi", null, { ad: "Koridor 7" }, db)).id;
    for (const x of await db.select().from(s.magazaStokBelgeleri).where(and(eq(s.magazaStokBelgeleri.branchId, "nairobi"), eq(s.magazaStokBelgeleri.tur, "sayim")))) if (!["uygulandi", "iptal"].includes(x.durum)) await b.belgeyiIptalEt(ana, x.id, "Sınama", db);
    const { id } = await b.belgeAc(ana, "nairobi", { tur: "sayim", kapsam: "bolum", bolumler: [koridor] }, db);
    const zaman = new Date().toISOString();
    const olay = (ek: object) => ({ id: randomUUID(), zaman, adet: 2, urunId: urun.bej, ...ek });
    await b.okutmalariYaz(ana, id, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: zaman, olaylar: [olay({ bolum: "Koridor 7", bolumId: koridor }), olay({ bolum: "Koridor 8", bolumId: null })] }, db);
    await b.sayimiBitir(ana, id, db);
    const okuma = async () => {
      const l = (await liste("3")).govde as { belgeler: { id: number }[] };
      return [JSON.stringify(l.belgeler.filter((x) => x.id === id)), JSON.stringify((await baglanti("nairobi", "3")).govde.stok), JSON.stringify((await liste("2")).govde.belgeler)];
    };
    await okuma();
    const once = await okuma();
    assert.match(once[0], /"kapsam":"bolum","kapsamUrunler":\[\],.*"satirlar":\[\[\d+,"2000000000017","PIL-WHT-5070",4,/);
    assert.ok(!/Koridor/.test(once.join()) && !/bolum/i.test(once.join().replaceAll('"kapsam":"bolum"', "")), once[0]);
    const sakli = await belgeOku(id);
    await db.update(s.magazaStokBelgeleri).set({ sayimBolumleri: null, updatedAt: sakli.updatedAt }).where(eq(s.magazaStokBelgeleri.id, id));
    assert.deepEqual(await okuma(), once, "eski sürümün kategori sayımıyla aynı alanlar");
    await db.update(s.magazaStokBelgeleri).set({ sayimBolumleri: sakli.sayimBolumleri, updatedAt: sakli.updatedAt }).where(eq(s.magazaStokBelgeleri.id, id));
    await b.belgeyiIptalEt(ana, id, "Sınama bitti", db);
  });

  test("depo bölümleri kasa uçlarında görünmez: bölümlü ve bölümsüz aynı belgenin listesi, bağlantısı ve bildirim yanıtı bayt bayt aynı", async () => {
    const bl = await import("../src/server/perakende/depo-bolumu");
    const raf = (await bl.bolumKaydet(ana, "nairobi", depo.arka, { ad: "Raf A1" }, db)).id;
    const bolumlu = (await b.belgeAc(ana, "nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-77", tedarikciAdi: "Acme Textiles", depo: depo.arka, bolum: raf }, db)).id;
    await okut(bolumlu, urun.bej, 3);
    await b.belgeyiTamamla(ana, bolumlu, db);
    const { bolumId, updatedAt } = await belgeOku(bolumlu);
    assert.equal(bolumId, raf);
    const okuma = async () => {
      const l = (await liste("3")).govde as Record<string, unknown>;
      return JSON.stringify([{ ...l, simdi: null }, (await baglanti("nairobi", "3")).govde.stok, JSON.stringify((await liste("2")).govde.belgeler)]);
    };
    await okuma(); // kasa belgeyi sahiplenir
    const once = await okuma();
    assert.ok(once.includes(`"id":${bolumlu},`), "belge listede");
    assert.ok(!once.includes("Raf A1") && !/bolum/i.test(once.replaceAll('"kapsam":"bolum"', "")), "bölüm hatta yok");
    // Aynı belge, bölümü hiç seçilmemiş gibi
    await db.update(s.magazaStokOkutmalari).set({ bolumId: null, bolum: null }).where(eq(s.magazaStokOkutmalari.belgeId, bolumlu));
    await db.update(s.magazaStokBelgeleri).set({ bolumId: null, updatedAt }).where(eq(s.magazaStokBelgeleri.id, bolumlu));
    assert.equal(await okuma(), once);
    await db.update(s.magazaStokOkutmalari).set({ bolumId: raf, bolum: "Raf A1" }).where(eq(s.magazaStokOkutmalari.belgeId, bolumlu));
    await db.update(s.magazaStokBelgeleri).set({ bolumId: raf, updatedAt }).where(eq(s.magazaStokBelgeleri.id, bolumlu));

    // Uygulandı bildiriminin yanıtı da aynı; bölümlere yazım yalnız panelde
    const bolumsuz = (await b.belgeAc(ana, "nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-78", tedarikciAdi: "Acme Textiles", depo: depo.arka }, db)).id;
    await okut(bolumsuz, urun.bej, 3);
    await b.belgeyiTamamla(ana, bolumsuz, db);
    await liste("3");
    const yanitlar: string[] = [];
    for (const id of [bolumlu, bolumsuz]) {
      const r = await iste("uygulandi", "nairobi", { govde: await uygulandiGovdesi(id, { uygulanan: [[urun.bej, 3]] }) });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      yanitlar.push(JSON.stringify({ ...r.govde, simdi: null }));
      assert.equal((await belgeOku(id)).durum, "uygulandi");
    }
    assert.equal(yanitlar[0], yanitlar[1]);
    assert.deepEqual(
      (await db.select().from(s.magazaStokBolumHareketleri)).map((x) => [x.belgeId, x.bolumId, x.urunId, x.miktar]),
      [[bolumlu, raf, urun.bej, 3]],
    );
  });
});
