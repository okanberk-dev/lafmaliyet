// Mağaza stok belgesinin kasa uçları (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md, not docs/MAGAZA-STOK.md § 9), gerçek
// Postgres'te, yol işleyicilerinin kendisiyle ve imzalı istekle:
// - imza ve şube: anahtar yokken 503, imzasız ve yabancı anahtarla 401, sorgudaki ya da gövdedeki başka şube 409 `wrong_branch`;
//   başka şubenin anahtarıyla belge kimliği bilinse de 404 `belge_yok`; kafe ve stoğu kapalı mağaza 409 `perakende_degil`;
// - liste: sıra (mal kabul ve çıkış önce, sayım sonra), kör satırlar, açık belgelerin başlığı, işaret bağlantınınkiyle aynı,
//   ilk çeken kasa belgeyi alır (başka kasa görmez), sorgu denetimi, 1 MB'ı aşan sayfada `devam` ve sonraki sayfa, hız sınırı;
// - bildirimler: sonuç, durum, uygulandı, olaylar ve özet; aynı tekrar anahtarı ikinci kayıt açmaz (işlem geçmişi dahil),
//   sürüm değişince `belge_degisti` (durum, sürüm), başka kasa `baska_kasa`, kapalı belgeye okutma `belge_kapali`, gövde
//   sınırı 413, bilinmeyen alan 400 ve alanı, olaylarda kasa başına hız sınırı;
// - eğitim: deneme özeti gerçeğin yerine geçmez, gerçek özet ve "deneme bitti" deneme bakiyelerini siler; uygulandının
//   bakiyeleri aynı kipin özetine işlenir; eski anlı özet yok sayılır;
// - bağlantı: `stok` yalnız perakende ve stoğu açık şubede; kafede ve stoksuz mağazada alan yok, seviye yazılmaz; işaret
//   okunamazsa alan gitmez; kasanın seviyesine göre Bitir, tamamla ve onayın uyarısı;
// - hammadde uçları perakende şubeye 409 `perakende_sube`; "Kasayı serbest bırak" uygulanmamış belgeleri bırakır.
// Kafenin kasa uçlarının bugünkü çıktısı (bayt bayt, sorgu günlüğü) tests/stok-kasa-sabit-db.test.ts'te.
//
// STOK_KASA_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-kasa-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, gt, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { SIGNATURE_HEADER, signedHeaders, TIMESTAMP_HEADER } from "../src/lib/karaoke/signature";
import { KASA_STOK_METNI, STOK_SOZLESME_SEVIYESI } from "../src/lib/perakende/stok-kasa";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

const SERVER_URL = process.env.STOK_KASA_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_kasa_${process.pid}`;
const ASIL = "asil@ornek.com";
const BASE = "https://ladmin.laffogato.net";
// Uydurma anahtarlar; gerçek değil
const ANAHTAR: Record<string, string> = {
  nairobi: "nairobi-uydurma-kasa-anahtari-0123456789-abcdefgh",
  mombasa: "mombasa-uydurma-kasa-anahtari-0123456789-abcdefgh",
  kisumu: "kisumu-uydurma-kasa-anahtari-0123456789-abcdefghi",
  nakuru: "nakuru-uydurma-kasa-anahtari-0123456789-abcdefghi",
  tuzla: "tuzla-uydurma-kasa-anahtari-0123456789-abcdefghij",
  garissa: "garissa-uydurma-kasa-anahtari-0123456789-abcdefgh",
  eldoret: "eldoret-uydurma-kasa-anahtari-0123456789-abcdefgh",
};
const YABANCI = "hicbir-subenin-olmayan-anahtar-0123456789-abcdefg";
const KASA_A = "KASA-nairobi-A1";
const KASA_B = "KASA-nairobi-B2";

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;
type Yol = { GET?: (r: NextRequest) => Promise<Response>; POST?: (r: NextRequest) => Promise<Response> };
type Yanit = { durum: number; govde: Record<string, unknown>; retryAfter: string | null; onbellek: string | null };

describe("stok belgesinin kasa uçları, veritabanında", { skip: !SERVER_URL && "STOK_KASA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let sk: typeof import("../src/server/perakende/stok-kasa");
  let uc: typeof import("../src/server/asilpos/stok-belgesi");
  const kisi = {} as Record<"ana" | "nairobiMuduru", Kisi>;
  const urun = { bej: 0, gri: 0, tava: 0, mombasa: 0, garissa: 0 };
  const yol = {} as Record<"belgeler" | "isaret" | "sonuc" | "durum" | "uygulandi" | "olaylar" | "ozet" | "baglanti" | "malzemeler" | "giris", Yol>;
  /** Yanıttan sonraya bırakılan işler (`after`): her istekten sonra koşulur */
  const afters: (() => unknown)[] = [];
  /** Nairobi'nin belgeleri: kasada sayım, onaylı mal kabul, onaylı çıkış, taslak mal kabul */
  const belge = { sayim: 0, malKabul: 0, cikis: 0, taslak: 0 };

  const ADRES: Record<keyof typeof yol, string> = {
    belgeler: "/api/panel/pos/stok/belgeler",
    isaret: "/api/panel/pos/stok/isaret",
    sonuc: "/api/panel/pos/stok/belge/sonuc",
    durum: "/api/panel/pos/stok/belge/durum",
    uygulandi: "/api/panel/pos/stok/belge/uygulandi",
    olaylar: "/api/panel/pos/stok/belge/olaylar",
    ozet: "/api/panel/pos/stok/ozet",
    baglanti: "/api/panel/pos/baglanti",
    malzemeler: "/api/panel/pos/stok/malzemeler",
    giris: "/api/panel/pos/stok/giris",
  };

  type IstekSecenegi = { sorgu?: Record<string, string>; govde?: unknown; ham?: string; imza?: false | string };

  /** İmzalı isteği yol işleyicisine verir (günlüğe dokunmaz; eşzamanlı istekler için) */
  const cagir = async (ad: keyof typeof yol, sube: string, o: IstekSecenegi = {}): Promise<Yanit> => {
    const route = yol[ad];
    const yontem = route.GET ? "GET" : "POST";
    const u = new URL(`${BASE}${ADRES[ad]}`);
    for (const [k, v] of Object.entries(o.sorgu ?? { sube })) u.searchParams.set(k, v);
    const govde = o.ham ?? (o.govde === undefined ? "" : JSON.stringify(o.govde));
    const basliklar: Record<string, string> = o.imza === false ? {} : signedHeaders(o.imza ?? ANAHTAR[sube], yontem, u, govde, Date.now());
    if (yontem === "POST") basliklar["content-type"] = "application/json";
    const istek = new Request(u.href, { method: yontem, headers: basliklar, ...(yontem === "POST" ? { body: govde } : {}) }) as unknown as NextRequest;
    const res = await route[yontem]!(istek);
    const metin = await res.text();
    return { durum: res.status, govde: metin ? (JSON.parse(metin) as Record<string, unknown>) : {}, retryAfter: res.headers.get("retry-after"), onbellek: res.headers.get("cache-control") };
  };

  /** Günlük susturulur (ya da `yakala`'ya toplanır) */
  const sessiz = async <T>(fn: () => Promise<T>, yakala?: string[]): Promise<T> => {
    const sakli = { info: console.info, warn: console.warn, error: console.error };
    const topla = yakala ? (...a: unknown[]) => void yakala.push(a.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : String(x))).join(" ")) : () => {};
    Object.assign(console, { info: topla, warn: topla, error: topla });
    try {
      return await fn();
    } finally {
      Object.assign(console, sakli);
    }
  };

  /** İmzalı istek (anahtar `sube`'nün ya da verilen); yanıttan sonra `after` işleri koşulur */
  const iste = async (ad: keyof typeof yol, sube: string, o: IstekSecenegi = {}, yakala?: string[]): Promise<Yanit> => {
    const r = await sessiz(() => cagir(ad, sube, o), yakala);
    for (const fn of afters.splice(0)) await fn();
    return r;
  };

  const liste = (sube: string, kasa: string, ek: Record<string, string> = {}) => iste("belgeler", sube, { sorgu: { sube, kasa, v: "1", ...ek } });
  const baglanti = (sube: string, stok?: string) => iste("baglanti", sube, { sorgu: { sube, uygulanan: "", ksurum: "0.60.0", kbuild: "202612100900", ...(stok === undefined ? {} : { stok }) } });
  let anahtarSayaci = 0;
  const anahtar = () => `tekrar-${++anahtarSayaci}-${randomUUID().slice(0, 8)}`;
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const sonGecmis = async () => (await db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(asc(s.activityLog.id))).at(-1)?.id ?? 0;
  const gecmisSonra = async (id: number) =>
    db.select({ userName: s.activityLog.userName, action: s.activityLog.action, detail: s.activityLog.detail, branchId: s.activityLog.branchId }).from(s.activityLog).where(gt(s.activityLog.id, id)).orderBy(asc(s.activityLog.id));
  const sinirlariSifirla = () => {
    uc.stokBelgeLimiter.reset();
    uc.stokIsaretLimiter.reset();
    uc.stokOlayLimiter.reset();
  };
  const simdi = () => new Date().toISOString();
  const okut = (id: number, olaylar: { urunId?: number; barkod?: string; adet?: number }[], kim: Kisi = kisi.ana) =>
    b.okutmalariYaz(kim, id, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: simdi(), olaylar: olaylar.map((x) => ({ id: randomUUID(), barkod: x.barkod ?? null, urunId: x.urunId ?? null, adet: x.adet ?? 1, zaman: simdi() })) }, db);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-kasa-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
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
      // Stoğu kapalı mağaza
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA, features: ["barkod", "varyant"] },
      // Sayfalama: büyük belgeler
      { id: "nakuru", name: "Nakuru", sortOrder: 7, ...MAGAZA },
      // Yarışlar, durumun tekrar anahtarları, özetin süzgeci ve ileri an
      { id: "garissa", name: "Garissa", sortOrder: 8, ...MAGAZA },
      // Büyük katalogda sayılmayanlar 12.000'i aşar
      { id: "eldoret", name: "Eldoret", sortOrder: 9, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: "admin" | "manager", branchId: string | null) =>
      (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    kisi.ana = { id: await u("Asıl", ASIL, "admin", null), name: "Asıl", role: "admin", branchId: null };
    kisi.nairobiMuduru = { id: await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi"), name: "Wanjiru", role: "manager", branchId: "nairobi" };
    const k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    sk = await import("../src/server/perakende/stok-kasa");
    uc = await import("../src/server/asilpos/stok-belgesi");
    const yeni = async (sube: string, girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(kisi.ana, sube, girdi)).urun.id;
    urun.bej = await yeni("nairobi", { ad: "Duvet Cover Beige", barkod: "8680000000013", sku: "DCB-1", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.gri = await yeni("nairobi", { ad: "Duvet Cover Grey", barkod: "8680000000020", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.tava = await yeni("nairobi", { ad: "Frying Pan", barkod: "8680000000051", kategoriYolu: "Kitchen", fiyat: 1_200_00 });
    urun.mombasa = await yeni("mombasa", { ad: "Duvet Cover Beige", barkod: "8680000000013", fiyat: 1_990_00 });
    urun.garissa = await yeni("garissa", { ad: "Cushion", barkod: "8680000000099", fiyat: 500_00 });
    yol.belgeler = await import("../src/app/api/panel/pos/stok/belgeler/route");
    yol.isaret = await import("../src/app/api/panel/pos/stok/isaret/route");
    yol.sonuc = await import("../src/app/api/panel/pos/stok/belge/sonuc/route");
    yol.durum = await import("../src/app/api/panel/pos/stok/belge/durum/route");
    yol.uygulandi = await import("../src/app/api/panel/pos/stok/belge/uygulandi/route");
    yol.olaylar = await import("../src/app/api/panel/pos/stok/belge/olaylar/route");
    yol.ozet = await import("../src/app/api/panel/pos/stok/ozet/route");
    yol.baglanti = await import("../src/app/api/panel/pos/baglanti/route");
    yol.malzemeler = await import("../src/app/api/panel/pos/stok/malzemeler/route");
    yol.giris = await import("../src/app/api/panel/pos/stok/giris/route");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("anahtar yokken her uç 503 `not_configured`; önbelleğe alınmaz", async () => {
    for (const ad of ["belgeler", "isaret", "sonuc", "durum", "uygulandi", "olaylar", "ozet"] as const) {
      const r = await iste(ad, "nairobi", ad === "belgeler" || ad === "isaret" ? { sorgu: { sube: "nairobi", kasa: KASA_A, v: "1" } } : { govde: { v: 1, sube: "nairobi" } });
      assert.deepEqual([r.durum, r.govde, r.onbellek], [503, { error: "not_configured" }, "no-store"], ad);
    }
    // Anahtarlar şube ayarlarına
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, key] of Object.entries(ANAHTAR)) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: key }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
  });

  test("bağlantı: `stok` yalnız perakende ve stoğu açık şubede; kafede ve stoksuz mağazada alan yok, seviye yazılmaz", async () => {
    const n = await baglanti("nairobi", "1");
    assert.equal(n.durum, 200);
    assert.deepEqual(n.govde.stok, { isaret: "0", v: STOK_SOZLESME_SEVIYESI });
    for (const [sube, stok] of [["tuzla", "1"], ["tuzla", undefined], ["kisumu", "1"]] as const) {
      const r = await baglanti(sube, stok);
      assert.equal(r.durum, 200, sube);
      assert.equal("stok" in r.govde, false, sube);
    }
    const kayitlar = (await db.execute(sql`select key, value from integration_state where key like 'pos_kasa_stok:%' order by key`)) as unknown as { key: string; value: { seviye: number | null } }[];
    assert.deepEqual(
      kayitlar.map((r) => [r.key, r.value.seviye]),
      [["pos_kasa_stok:nairobi", 1]],
    );
    // İşaret okunamazsa alan gitmez (yanıtın gerisi döner): okuma hata verirse null
    const bozuk = { select: () => ({ from: () => ({ where: async () => Promise.reject(new Error("bağlantı koptu")) }) }) } as unknown as DB;
    const sakli = console.error;
    console.error = () => {};
    try {
      assert.equal(await sk.baglantiStok(bozuk, { id: "nairobi", kind: "fiziksel", active: true, businessType: "perakende", features: STOKLU }), null);
    } finally {
      console.error = sakli;
    }
    // Kafe şubesinde sorgu bile yok: veritabanına dokunan her şey hata verir, sonuç yine null
    const dokunma = new Proxy({}, { get: () => assert.fail("kafe şubesinde sorgu") }) as unknown as DB;
    assert.equal(await sk.baglantiStok(dokunma, { id: "tuzla", kind: "fiziksel", active: true, businessType: "kafe", features: [] }), null);
  });

  test("kasanın stok seviyesine göre Bitir, tamamla ve onayın uyarısı (engellemez)", async () => {
    // Mombasa'nın kasası hiç sormadı: bilinmiyor
    const sayim = await b.belgeAc(kisi.ana, "mombasa", { tur: "sayim", kapsam: "tam" }, db);
    await okut(sayim.id, [{ barkod: "8680000000013", adet: 2 }]);
    const bit = await b.sayimiBitir(kisi.ana, sayim.id, db);
    assert.equal(bit.kasaUyarisi, KASA_STOK_METNI.bilinmiyor);
    // Eski kasa (soruda `stok` yok): desteklemiyor
    await baglanti("mombasa");
    const mk = await b.belgeAc(kisi.ana, "mombasa", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-201" }, db);
    await okut(mk.id, [{ barkod: "8680000000013", adet: 3 }]);
    assert.equal((await b.belgeyiTamamla(kisi.ana, mk.id, db)).kasaUyarisi, KASA_STOK_METNI.desteklemiyor);
    // Defter kapalı (stok=0): kapalı
    await baglanti("mombasa", "0");
    await b.kasaSonucuYaz("mombasa", { belge: sayim.id, surum: bit.surum, kasa: "KASA-mombasa-1", egitim: false, satirlar: [[urun.mombasa, 2, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    assert.equal((await b.sayimiOnayla(kisi.ana, sayim.id, await bakilmisOnay(b, kisi.ana, sayim.id, "degistirme", db), db)).kasaUyarisi, KASA_STOK_METNI.kapali);
    // Destekliyor: uyarı yok
    await baglanti("mombasa", "1");
    const ck = await b.belgeAc(kisi.ana, "mombasa", { tur: "cikis", neden: "hasar" }, db);
    await okut(ck.id, [{ barkod: "8680000000013" }]);
    assert.equal((await b.belgeyiTamamla(kisi.ana, ck.id, db)).kasaUyarisi, null);
    assert.equal((await belgeOku(ck.id)).durum, "onaylandi");
  });

  test("imza ve şube: imzasız ve yabancı anahtar 401, sorgudaki ya da gövdedeki başka şube 409, kafe ve stoksuz mağaza `perakende_degil`", async () => {
    sinirlariSifirla();
    assert.deepEqual((await iste("belgeler", "nairobi", { sorgu: { sube: "nairobi", kasa: KASA_A, v: "1" }, imza: false })).govde, { error: "unauthorized" });
    assert.equal((await iste("belgeler", "nairobi", { sorgu: { sube: "nairobi", kasa: KASA_A, v: "1" }, imza: YABANCI })).durum, 401);
    assert.equal((await iste("sonuc", "nairobi", { govde: { v: 1, sube: "nairobi" }, imza: YABANCI })).durum, 401);
    // Sorgudaki şube anahtarınki değil
    const w = await iste("belgeler", "nairobi", { sorgu: { sube: "mombasa", kasa: KASA_A, v: "1" } });
    assert.deepEqual([w.durum, w.govde], [409, { error: "wrong_branch", sube: "mombasa", expected: "nairobi" }]);
    // Gövdedeki şube anahtarınki değil
    const g = await iste("ozet", "nairobi", { govde: { v: 1, sube: "mombasa", kasa: KASA_A, anahtar: anahtar(), egitim: false, an: simdi(), neden: "gun_sonu", bakiyeler: [] } });
    assert.deepEqual([g.durum, g.govde], [409, { error: "wrong_branch", sube: "mombasa", expected: "nairobi" }]);
    // Kafe ve stoğu kapalı mağaza
    for (const sube of ["tuzla", "kisumu"]) {
      assert.deepEqual((await liste(sube, KASA_A)).govde, { error: "perakende_degil" }, sube);
      const r = await iste("ozet", sube, { govde: { v: 1, sube, kasa: KASA_A, anahtar: anahtar(), egitim: false, an: simdi(), neden: "gun_sonu", bakiyeler: [] } });
      assert.deepEqual([r.durum, r.govde], [409, { error: "perakende_degil" }], sube);
      const d = await iste("durum", sube, { govde: { v: 1, sube, kasa: KASA_A, anahtar: anahtar(), belge: 1, surum: 1, egitim: false, durum: "bekliyor", neden: "urun_yok" } });
      assert.deepEqual([d.durum, d.govde], [409, { error: "perakende_degil" }], sube);
    }
  });

  test("kısa stok sorusu: işaret bağlantınınkiyle aynı, aralığı panel söyler (iş sürerken 3, durunca 15, iş yokken 60 sn); kafe ve imza", async () => {
    sinirlariSifirla();
    const sor = (sube: string, o: IstekSecenegi = {}) => iste("isaret", sube, { sorgu: { sube }, ...o });
    assert.deepEqual([(await sor("nairobi", { imza: false })).durum, (await sor("nairobi", { imza: YABANCI })).durum], [401, 401]);
    assert.deepEqual((await sor("nairobi", { sorgu: { sube: "mombasa" } })).govde, { error: "wrong_branch", sube: "mombasa", expected: "nairobi" });
    for (const sube of ["tuzla", "kisumu"]) {
      const r = await sor(sube);
      assert.deepEqual([r.durum, r.govde], [409, { error: "perakende_degil" }], sube);
    }
    // Hiç belgesi olmayan mağaza: iş yok
    const bos = await sor("eldoret");
    assert.deepEqual([bos.durum, bos.onbellek], [200, "no-store"]);
    assert.deepEqual({ ...bos.govde, simdi: null }, { ok: true, stok: { isaret: "0", v: STOK_SOZLESME_SEVIYESI }, sonra: 60, suren: false, simdi: null });
    // Sayım açıldı: hızlı; işaret bağlantı sorusununkiyle aynı
    const sayim = await b.belgeAc(kisi.ana, "eldoret", { tur: "sayim", kapsam: "tam" }, db);
    const acik = await sor("eldoret");
    assert.deepEqual([acik.govde.sonra, acik.govde.suren], [3, true]);
    assert.deepEqual(acik.govde.stok, (await baglanti("eldoret", "5")).govde.stok);
    const geri = (dk: number) => sql`now() - make_interval(mins => ${dk})`;
    const eskit = async (dk: number) => {
      await db.update(s.magazaStokBelgeleri).set({ updatedAt: geri(dk), acildiAt: geri(dk) }).where(eq(s.magazaStokBelgeleri.id, sayim.id));
      await db.update(s.magazaStokCihazlari).set({ sonTemas: geri(dk) }).where(eq(s.magazaStokCihazlari.belgeId, sayim.id));
    };
    // Kimse okutmuyor: seyrek; telefonun gönderimi yeniden hızlandırır, işareti değiştirmez
    await eskit(40);
    assert.deepEqual([(await sor("eldoret")).govde.sonra, (await sor("eldoret")).govde.suren], [15, true]);
    await db.insert(s.magazaStokCihazlari).values({ belgeId: sayim.id, cihaz: "tel-1", kisiId: kisi.ana.id, sonTemas: new Date() });
    const okutuyor = await sor("eldoret");
    assert.deepEqual([okutuyor.govde.sonra, okutuyor.govde.stok], [3, acik.govde.stok]);
    // Üç gündür unutulmuş açık belge kasayı sık sordurmaz
    await eskit(3 * 24 * 60);
    assert.deepEqual([(await sor("eldoret")).govde.sonra, (await sor("eldoret")).govde.suren], [60, false]);
    // Kapanan belgenin ardından bir süre hızlı (art arda mal girişi), sonra iş yok
    await b.belgeyiIptalEt(kisi.ana, sayim.id, "deneme", db);
    assert.deepEqual([(await sor("eldoret")).govde.sonra, (await sor("eldoret")).govde.suren], [3, true]);
    await eskit(40);
    assert.deepEqual([(await sor("eldoret")).govde.sonra, (await sor("eldoret")).govde.suren], [60, false]);
    // Kendi sınırı: belge listesinin payını yemez
    sinirlariSifirla();
    for (let i = 0; i < 60; i++) assert.equal((await sor("eldoret")).durum, 200);
    const dolu = await sor("eldoret");
    assert.deepEqual([dolu.durum, dolu.retryAfter], [429, "60"]);
    assert.equal((await liste("eldoret", KASA_A)).durum, 200);
    sinirlariSifirla();
  });

  test("liste: sıra, kör satırlar, açık belgeler, işaret; ilk çeken kasa alır, başka kasa görmez; sorgu denetimi", async () => {
    sinirlariSifirla();
    const sayim = await b.belgeAc(kisi.nairobiMuduru, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    await okut(sayim.id, [{ barkod: "8680000000013" }, { barkod: "8680000000013" }, { barkod: "8680000000020" }], kisi.nairobiMuduru);
    await b.sayimiBitir(kisi.nairobiMuduru, sayim.id, db);
    const mk = await b.belgeAc(kisi.ana, "nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-118" }, db);
    await okut(mk.id, [{ barkod: "8680000000051", adet: 3 }]);
    await b.belgeyiTamamla(kisi.ana, mk.id, db);
    const ck = await b.belgeAc(kisi.ana, "nairobi", { tur: "cikis", neden: "hasar" }, db);
    await okut(ck.id, [{ barkod: "8680000000020" }]);
    await b.belgeyiTamamla(kisi.ana, ck.id, db);
    const taslak = await b.belgeAc(kisi.ana, "nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-77", tedarikciAdi: "Acme Textiles" }, db);
    Object.assign(belge, { sayim: sayim.id, malKabul: mk.id, cikis: ck.id, taslak: taslak.id });

    const r = await liste("nairobi", KASA_A);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.onbellek, "no-store");
    const g = r.govde as { v: number; sube: string; simdi: string; isaret: string; belgeler: Record<string, unknown>[]; acik: Record<string, unknown>[]; devam?: string };
    assert.deepEqual([g.v, g.sube, "devam" in g], [1, "nairobi", false]);
    assert.ok(!Number.isNaN(Date.parse(g.simdi)));
    assert.deepEqual(
      g.belgeler.map((x) => [x.id, x.tur, x.durum]),
      [
        [mk.id, "mal_kabul", "onaylandi"],
        [ck.id, "cikis", "onaylandi"],
        [sayim.id, "sayim", "kasada"],
      ],
    );
    // İşaret bağlantı yanıtınınkiyle aynı
    assert.deepEqual((await baglanti("nairobi", "1")).govde.stok, { isaret: g.isaret, v: STOK_SOZLESME_SEVIYESI });
    // Mal kabul: [ürün, barkod, sku, adet]; çıkışın nedeni; sayım kör: beklenen ve fark yok, [ürün, barkod, sku, sayılan, ilk, son]
    assert.deepEqual(g.belgeler[0].satirlar, [[urun.tava, "8680000000051", null, 3]]);
    assert.equal(g.belgeler[1].neden, "hasar");
    const sayimCikti = g.belgeler[2] as { satirlar: unknown[][]; kapsam: string; acilis: boolean; bitti: string };
    assert.deepEqual(
      sayimCikti.satirlar.map((x) => x.slice(0, 4)),
      [
        [urun.bej, "8680000000013", "DCB-1", 2],
        [urun.gri, "8680000000020", null, 1],
      ],
    );
    for (const x of sayimCikti.satirlar) assert.equal(x.length, 6);
    assert.deepEqual([sayimCikti.kapsam, sayimCikti.acilis, typeof sayimCikti.bitti], ["tam", false, "string"]);
    assert.ok(!("egitim" in sayimCikti) && !("sayilmayanlar" in sayimCikti));
    // Açık belgeler yalnız başlık
    assert.deepEqual(
      g.acik.map((x) => [x.id, x.tur, Object.keys(x).sort()]),
      [[taslak.id, "mal_kabul", ["acildi", "id", "tur"]]],
    );
    // Verilen belgeler ilk çeken kasanın; başka kasa görmez, ilk kasa yine görür
    for (const id of [mk.id, ck.id, sayim.id]) {
      const x = await belgeOku(id);
      assert.equal(x.kasaKimligi, KASA_A);
      assert.ok(x.cekildiAt instanceof Date);
    }
    assert.equal((await belgeOku(taslak.id)).kasaKimligi, null);
    assert.deepEqual((await liste("nairobi", KASA_B)).govde.belgeler, []);
    assert.equal(((await liste("nairobi", KASA_A)).govde.belgeler as unknown[]).length, 3);
    // devam imleci: ilk belgeden sonrakiler
    const sonraki = await liste("nairobi", KASA_A, { devam: `0.${(await belgeOku(mk.id)).onaylandiAt!.getTime()}.${mk.id}` });
    assert.deepEqual(
      (sonraki.govde.belgeler as { id: number }[]).map((x) => x.id),
      [ck.id, sayim.id],
    );
    // Sorgu denetimi
    for (const [ek, alan] of [
      [{ v: "6" }, "v"],
      [{ v: "x" }, "v"],
      [{ kasa: "kisa" }, "kasa"],
      [{ kasa: "KASA nairobi" }, "kasa"],
      [{ devam: "zz" }, "devam"],
    ] as const) {
      const x = await liste("nairobi", KASA_A, ek);
      assert.deepEqual([x.durum, x.govde], [400, { error: "invalid", field: alan }], JSON.stringify(ek));
    }
    const subesiz = await iste("belgeler", "nairobi", { sorgu: { kasa: KASA_A, v: "1" } });
    assert.deepEqual([subesiz.durum, subesiz.govde], [400, { error: "invalid", field: "sube" }]);
    // Başka mağazanın anahtarı: yalnız kendi belgeleri (Mombasa'nınkiler), Nairobi'ninki yok
    const m = await liste("mombasa", "KASA-mombasa-1");
    assert.equal(m.durum, 200);
    assert.ok((m.govde.belgeler as { id: number }[]).every((x) => ![mk.id, ck.id, sayim.id].includes(x.id)));
  });

  test("liste: 1 MB'ı aşan yanıt sayfalara bölünür (`devam`), her sayfada en az bir belge, sıra korunur", async () => {
    sinirlariSifirla();
    const URUN = 6000;
    const ek = "X".repeat(30);
    const satirlar = Array.from({ length: 2 * URUN }, (_, i) => ({ branchId: "nakuru", ad: `Urun ${i}`, barkod: `B${String(i).padStart(6, "0")}${ek}`, sku: `S${String(i).padStart(6, "0")}${ek}`, fiyat: 100 }));
    const idler: number[] = [];
    for (let i = 0; i < satirlar.length; i += 1000) idler.push(...(await db.insert(s.perakendeUrunler).values(satirlar.slice(i, i + 1000)).returning({ id: s.perakendeUrunler.id })).map((r) => r.id));
    const buyukler: number[] = [];
    for (let parca = 0; parca < 2; parca++) {
      const mk = await b.belgeAc(kisi.ana, "nakuru", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: `C-2026-3${parca}` }, db);
      const benim = idler.slice(parca * URUN, (parca + 1) * URUN);
      for (let i = 0; i < benim.length; i += 200) await okut(mk.id, benim.slice(i, i + 200).map((urunId) => ({ urunId })));
      await b.belgeyiTamamla(kisi.ana, mk.id, db);
      buyukler.push(mk.id);
    }
    const ilk = await liste("nakuru", "KASA-nakuru-1");
    assert.equal(ilk.durum, 200);
    const ilkGovde = ilk.govde as { belgeler: { id: number; satirlar: unknown[] }[]; devam?: string; isaret: string };
    assert.deepEqual(
      ilkGovde.belgeler.map((x) => [x.id, x.satirlar.length]),
      [[buyukler[0], URUN]],
    );
    assert.equal(typeof ilkGovde.devam, "string");
    const ikinci = await liste("nakuru", "KASA-nakuru-1", { devam: ilkGovde.devam! });
    const ikinciGovde = ikinci.govde as { belgeler: { id: number; satirlar: unknown[] }[]; devam?: string; isaret: string };
    assert.deepEqual(
      ikinciGovde.belgeler.map((x) => [x.id, x.satirlar.length]),
      [[buyukler[1], URUN]],
    );
    assert.equal(ikinciGovde.devam, undefined);
    assert.equal(ikinciGovde.isaret, ilkGovde.isaret);
    // Her sayfa 1 MB'ın altında
    for (const g of [ilk.govde, ikinci.govde]) assert.ok(Buffer.byteLength(JSON.stringify(g), "utf8") <= 1024 * 1024);
    // Seviye 3: depolar her sayfada ve sayfanın bütçesinden düşülür; bölünme aynı kalır (aynı kasa kendi belgelerini yine alır)
    const [depoSatiri] = await db.insert(s.magazaDepolari).values({ branchId: "nakuru", ad: "Arka depo", kod: "ARKA" }).returning({ id: s.magazaDepolari.id });
    const depolar = [{ id: depoSatiri.id, ad: "Arka depo", kod: "ARKA", aktif: true }];
    const ilk3 = await liste("nakuru", "KASA-nakuru-1", { v: "3" });
    const ilk3Govde = ilk3.govde as { belgeler: { id: number }[]; depolar: unknown; devam?: string };
    assert.deepEqual([ilk3.durum, ilk3Govde.depolar, ilk3Govde.belgeler.map((x) => x.id), typeof ilk3Govde.devam], [200, depolar, [buyukler[0]], "string"]);
    const ikinci3 = await liste("nakuru", "KASA-nakuru-1", { v: "3", devam: ilk3Govde.devam! });
    const ikinci3Govde = ikinci3.govde as { belgeler: { id: number }[]; depolar: unknown; devam?: string };
    assert.deepEqual([ikinci3Govde.depolar, ikinci3Govde.belgeler.map((x) => x.id), ikinci3Govde.devam], [depolar, [buyukler[1]], undefined]);
    for (const g of [ilk3.govde, ikinci3.govde]) assert.ok(Buffer.byteLength(JSON.stringify(g), "utf8") <= 1024 * 1024);
  });

  test("sonuç: kabul, aynı anahtar ve aynı sürüm tekrar (ikinci kayıt yok), sürüm ve kasa denetimi, gövde denetimi", async () => {
    sinirlariSifirla();
    const x = await belgeOku(belge.sayim);
    const govde = { v: 1, sube: "nairobi", kasa: KASA_A, anahtar: anahtar(), belge: belge.sayim, surum: x.surum, egitim: false, satirlar: [[urun.bej, 3, -1, 0], [urun.gri, 1, 0, 1]], sayilmayanlar: [[urun.tava, 4]], kasadaYok: [], disarida: 0 };
    const once = await sonGecmis();
    const r = await iste("sonuc", "nairobi", { govde });
    assert.deepEqual([r.durum, r.govde.ok, r.govde.tekrar], [200, true, false], JSON.stringify(r.govde));
    assert.equal((await belgeOku(belge.sayim)).durum, "incelemede");
    const ara = await sonGecmis();
    assert.deepEqual(
      (await gecmisSonra(once)).map((g) => [g.userName, g.action, g.branchId]),
      [["AsilPOS", "Kasa sayımın farkını gönderdi", "nairobi"]],
    );
    // Aynı anahtar: her denetimden önce tekrar (başka kasa kimliğiyle de); aynı sürüme yeni anahtar da tekrar
    assert.deepEqual((await iste("sonuc", "nairobi", { govde })).govde.tekrar, true);
    assert.deepEqual((await iste("sonuc", "nairobi", { govde: { ...govde, kasa: KASA_B } })).govde.tekrar, true);
    assert.deepEqual((await iste("sonuc", "nairobi", { govde: { ...govde, anahtar: anahtar() } })).govde.tekrar, true);
    assert.equal(await sonGecmis(), ara, "tekrar işlem geçmişine yazmaz");
    // Başka kasa
    const bk = await iste("sonuc", "nairobi", { govde: { ...govde, kasa: KASA_B, anahtar: anahtar() } });
    assert.deepEqual([bk.durum, bk.govde], [409, { error: "baska_kasa" }]);
    // Sürüm değişti
    const eski = await iste("sonuc", "nairobi", { govde: { ...govde, anahtar: anahtar(), surum: x.surum + 50 } });
    assert.deepEqual([eski.durum, eski.govde], [409, { error: "belge_degisti", durum: "incelemede", surum: x.surum }]);
    // Başka şubenin anahtarıyla Nairobi'nin belgesi: yok
    const ms = await iste("sonuc", "mombasa", { govde: { ...govde, sube: "mombasa", kasa: "KASA-mombasa-1", anahtar: anahtar() } });
    assert.deepEqual([ms.durum, ms.govde], [404, { error: "belge_yok" }]);
    // Gövde: bilinmeyen alan, seviye, şube, bozuk JSON, sınır
    for (const [g, alan] of [
      [{ ...govde, anahtar: anahtar(), tutar: 5 }, "tutar"],
      [{ ...govde, anahtar: anahtar(), v: 6 }, "v"],
      [{ ...govde, anahtar: anahtar(), sube: undefined }, "sube"],
      [{ ...govde, anahtar: "kisa" }, "anahtar"],
      [{ ...govde, anahtar: anahtar(), satirlar: [[urun.bej, 1.5, 0, 0]] }, "satirlar"],
    ] as const) {
      const y = await iste("sonuc", "nairobi", { govde: g });
      assert.deepEqual([y.durum, y.govde], [400, { error: "invalid", field: alan }], alan);
    }
    assert.deepEqual((await iste("sonuc", "nairobi", { ham: "{bozuk" })).govde, { error: "invalid", field: "govde" });
    const cok = await iste("sonuc", "nairobi", { govde: { ...govde, anahtar: anahtar(), satirlar: Array.from({ length: 12_001 }, (_, i) => [i + 1, 0, 0, 0]) } });
    assert.deepEqual([cok.durum, cok.govde], [413, { error: "too_large" }]);
  });

  test("durum: bekletme yazılır, aynı neden tekrar; 4 KB'ı aşan gövde 413; yeniden hesap onaylı sayımı kasaya döndürür", async () => {
    sinirlariSifirla();
    const mk = await belgeOku(belge.malKabul);
    const govde = { v: 1, sube: "nairobi", kasa: KASA_A, anahtar: anahtar(), belge: belge.malKabul, surum: mk.surum, egitim: false, durum: "bekliyor", neden: "urun_yok", sayi: 1 };
    assert.deepEqual((await iste("durum", "nairobi", { govde })).govde.tekrar, false);
    assert.equal((await belgeOku(belge.malKabul)).kasaDurumNeden, "urun_yok");
    assert.deepEqual((await iste("durum", "nairobi", { govde: { ...govde, anahtar: anahtar() } })).govde.tekrar, true);
    const buyuk = await iste("durum", "nairobi", { ham: JSON.stringify({ ...govde, anahtar: anahtar(), dolgu: "x".repeat(5000) }) });
    assert.deepEqual([buyuk.durum, buyuk.govde], [413, { error: "too_large" }]);
    // Onaylı sayım "eğitim değişti" ile yeni sürümle kasaya döner
    await b.sayimiOnayla(kisi.nairobiMuduru, belge.sayim, await bakilmisOnay(b, kisi.nairobiMuduru, belge.sayim, "degistirme", db), db);
    const onayli = await belgeOku(belge.sayim);
    const geri = await iste("durum", "nairobi", { govde: { ...govde, anahtar: anahtar(), belge: belge.sayim, surum: onayli.surum, neden: "egitim_degisti", sayi: null } });
    assert.deepEqual([geri.durum, geri.govde.tekrar], [200, false]);
    const sonra = await belgeOku(belge.sayim);
    assert.deepEqual([sonra.durum, sonra.surum > onayli.surum], ["kasada", true]);
  });

  test("eğitim: deneme kipindeki sonuç belgeyi eğitimli onaya taşır; listede `egitim` ve onaylı satırlar (fark)", async () => {
    sinirlariSifirla();
    const x = await belgeOku(belge.sayim);
    const r = await iste("sonuc", "nairobi", { govde: { v: 1, sube: "nairobi", kasa: KASA_A, anahtar: anahtar(), belge: belge.sayim, surum: x.surum, egitim: true, satirlar: [[urun.bej, 3, -1, 0], [urun.gri, 1, 0, 0]], sayilmayanlar: [] } });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    await b.sayimiOnayla(kisi.nairobiMuduru, belge.sayim, await bakilmisOnay(b, kisi.nairobiMuduru, belge.sayim, "degistirme", db), db);
    const l = await liste("nairobi", KASA_A);
    const sayim = (l.govde.belgeler as Record<string, unknown>[]).find((y) => y.id === belge.sayim)!;
    assert.deepEqual([sayim.durum, sayim.egitim, sayim.sayilmayanlar, typeof sayim.onaylandi, sayim.onaylayan], ["onaylandi", true, "degistirme", "string", "Wanjiru"]);
    assert.deepEqual(
      (sayim.satirlar as unknown[][]).map((y) => [y[0], y[3], y[5]]),
      [
        [urun.bej, 2, -1],
        [urun.gri, 1, 0],
      ],
    );
  });

  test("özet: gerçek ve deneme ayrı; eski an yok sayılır; uygulandının bakiyeleri aynı kipe; gerçek özet ve deneme bitti denemeyi siler", async () => {
    sinirlariSifirla();
    const ozet = (o: Record<string, unknown>) => iste("ozet", "nairobi", { govde: { v: 1, sube: "nairobi", kasa: KASA_A, anahtar: anahtar(), egitim: false, neden: "gun_sonu", gun: "2026-12-10", bakiyeler: [], ...o } });
    const t = (dk: number) => new Date(Date.UTC(2026, 11, 10, 18, dk)).toISOString();
    const gercek = await ozet({ an: t(0), bakiyeler: [[urun.bej, 5], [urun.gri, 2]] });
    assert.deepEqual([gercek.durum, gercek.govde.tekrar], [200, false]);
    // Eski an: tekrar, değişmez
    assert.equal((await ozet({ an: t(-5), bakiyeler: [[urun.bej, 99]] })).govde.tekrar, true);
    // Deneme özeti gerçeğin yerine geçmez
    assert.equal((await ozet({ an: t(10), egitim: true, gun: null, neden: "belge", bakiyeler: [[urun.bej, 50]] })).govde.tekrar, false);
    let o = await sk.stokOzeti("nairobi", db);
    assert.deepEqual(o.gercek?.bakiyeler, [
      [urun.bej, 5],
      [urun.gri, 2],
    ]);
    assert.deepEqual(o.deneme?.bakiyeler, [[urun.bej, 50]]);
    // Uygulandı (mal kabul, gerçek): bakiyeler gerçek özete işlenir, anı değişmez; aynı anahtar tekrar
    const mk = await belgeOku(belge.malKabul);
    const uyg = { v: 1, sube: "nairobi", kasa: KASA_A, anahtar: anahtar(), belge: belge.malKabul, surum: mk.surum, egitim: false, an: t(20), uygulanan: [[urun.tava, 3]], uygulanmayan: [], bakiyeler: [[urun.tava, 3]] };
    const once = await sonGecmis();
    assert.deepEqual((await iste("uygulandi", "nairobi", { govde: uyg })).govde.tekrar, false);
    assert.deepEqual((await iste("uygulandi", "nairobi", { govde: uyg })).govde.tekrar, true);
    assert.deepEqual(
      (await gecmisSonra(once)).map((g) => [g.userName, g.action]),
      [["AsilPOS", "Kasa stok belgesini uyguladı"]],
    );
    assert.equal((await belgeOku(belge.malKabul)).durum, "uygulandi");
    o = await sk.stokOzeti("nairobi", db);
    assert.deepEqual(o.gercek?.bakiyeler, [
      [urun.bej, 5],
      [urun.gri, 2],
      [urun.tava, 3],
    ]);
    assert.equal(o.gercek?.an.toISOString(), t(0));
    // Başka kasa uygulayamaz
    const ck = await belgeOku(belge.cikis);
    const bk = await iste("uygulandi", "nairobi", { govde: { ...uyg, anahtar: anahtar(), kasa: KASA_B, belge: belge.cikis, surum: ck.surum } });
    assert.deepEqual([bk.durum, bk.govde], [409, { error: "baska_kasa" }]);
    // Gerçek özet denemenin bakiyelerini siler
    assert.equal((await ozet({ an: t(30), bakiyeler: [[urun.bej, 4]] })).govde.tekrar, false);
    o = await sk.stokOzeti("nairobi", db);
    assert.deepEqual([o.gercek?.bakiyeler, o.deneme], [[[urun.bej, 4]], null]);
    // Yeni deneme, sonra "deneme bitti": silinir
    await ozet({ an: t(40), egitim: true, neden: "belge", gun: null, bakiyeler: [[urun.gri, 7]] });
    assert.deepEqual((await sk.stokOzeti("nairobi", db)).deneme?.bakiyeler, [[urun.gri, 7]]);
    assert.equal((await ozet({ an: t(41), egitim: true, neden: "deneme_bitti", gun: null })).govde.tekrar, false);
    assert.equal((await sk.stokOzeti("nairobi", db)).deneme, null);
    // Satırlar: şube başına en çok iki (gerçek, deneme)
    assert.equal((await db.select().from(s.magazaStokOzetleri).where(eq(s.magazaStokOzetleri.branchId, "nairobi"))).length, 2);
  });

  test("olaylar: kasadaki okutma belgeye yazılır (kişi adı, cihaz), aynı olay bir kez; başka kasa, kapalı belge, kasa başına hız", async () => {
    sinirlariSifirla();
    const olay = { id: randomUUID(), barkod: "8680000000013", adet: 2, kisi: "Amina", zaman: simdi() };
    const govde = { v: 1, sube: "nairobi", kasa: KASA_A, belge: belge.taslak, gonderim: simdi(), olaylar: [olay] };
    const r = await iste("olaylar", "nairobi", { govde });
    assert.deepEqual([r.durum, r.govde.ok, r.govde.yazilan, r.govde.yinelenen], [200, true, 1, 0], JSON.stringify(r.govde));
    assert.deepEqual([(await iste("olaylar", "nairobi", { govde })).govde.yazilan, (await iste("olaylar", "nairobi", { govde })).govde.yinelenen], [0, 1]);
    const yazilan = await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, belge.taslak));
    assert.deepEqual(
      yazilan.map((y) => [y.urunId, y.adet, y.kisiAdi, y.kisiId, y.cihaz, y.cihazAdi]),
      [[urun.bej, 2, "Amina", null, `kasa:${KASA_A}`, "Kasa"]],
    );
    // Başka kasanın çektiği belge (çıkış Kasa A'nın): başka kasa
    const bk = await iste("olaylar", "nairobi", { govde: { ...govde, kasa: KASA_B, belge: belge.cikis, olaylar: [{ ...olay, id: randomUUID() }] } });
    assert.deepEqual([bk.durum, bk.govde], [409, { error: "baska_kasa" }]);
    // Uygulanmış mal kabule okutma: kapalı
    const kp = await iste("olaylar", "nairobi", { govde: { ...govde, belge: belge.malKabul, olaylar: [{ ...olay, id: randomUUID() }] } });
    assert.deepEqual([kp.durum, kp.govde], [409, { error: "belge_kapali" }]);
    // Başka şubenin belgesi
    const ms = await iste("olaylar", "mombasa", { govde: { ...govde, sube: "mombasa", kasa: "KASA-mombasa-1", olaylar: [{ ...olay, id: randomUUID() }] } });
    assert.deepEqual([ms.durum, ms.govde], [404, { error: "belge_yok" }]);
    // 200'den fazla olay sınır
    const cok = await iste("olaylar", "nairobi", { govde: { ...govde, olaylar: Array.from({ length: 201 }, () => ({ ...olay, id: randomUUID() })) } });
    assert.equal(cok.durum, 413);
    // Kasa başına dakikada 60 (bozuk olayla hızlı: sınır olay çözümünden önce sayılır); öbür kasa etkilenmez
    sinirlariSifirla();
    const bozuk = { ...govde, olaylar: [{ ...olay, id: "uuid-degil" }] };
    for (let i = 0; i < 60; i++) assert.equal((await iste("olaylar", "nairobi", { govde: bozuk })).durum, 400);
    const asan = await iste("olaylar", "nairobi", { govde: bozuk });
    assert.deepEqual([asan.durum, asan.govde, asan.retryAfter], [429, { error: "rate_limited" }, "60"]);
    assert.equal((await iste("olaylar", "nairobi", { govde: { ...bozuk, kasa: KASA_B } })).durum, 400);
    // Liste ve bildirimlerin payını yemez
    assert.equal((await liste("nairobi", KASA_A)).durum, 200);
  });

  test("hız sınırı: liste ve bildirimler şube başına dakikada 30, sonra 429 ve Retry-After", async () => {
    sinirlariSifirla();
    for (let i = 0; i < 30; i++) assert.equal((await liste("nairobi", KASA_A)).durum, 200, String(i));
    const r = await iste("ozet", "nairobi", { govde: { v: 1, sube: "nairobi" } });
    assert.deepEqual([r.durum, r.govde, r.retryAfter], [429, { error: "rate_limited" }, "60"]);
    // Başka şube etkilenmez
    assert.equal((await liste("mombasa", "KASA-mombasa-1")).durum, 200);
    sinirlariSifirla();
  });

  test("hammadde uçları perakende şubeye 409 `perakende_sube`; kafede aynı", async () => {
    const m = await iste("malzemeler", "nairobi");
    assert.deepEqual([m.durum, m.govde], [409, { error: "perakende_sube" }]);
    const once = await sonGecmis();
    const g = await iste("giris", "nairobi", { govde: { sube: "nairobi", gun: new Date().toISOString().slice(0, 10), anahtar: anahtar(), kalemler: [{ malzeme: 1, miktar: 1, birim: "KG", carpan: 1000 }] } });
    assert.deepEqual([g.durum, g.govde], [409, { error: "perakende_sube" }]);
    assert.deepEqual(await gecmisSonra(once), []);
    assert.equal((await iste("malzemeler", "tuzla")).durum, 200);

    // Şube denetimi önce: başka şubenin sorusu perakende şubeden de `wrong_branch`
    const yanlis = { error: "wrong_branch", sube: "tuzla", expected: "nairobi" };
    const wm = await iste("malzemeler", "nairobi", { sorgu: { sube: "tuzla" } });
    assert.deepEqual([wm.durum, wm.govde], [409, yanlis]);
    const wg = await iste("giris", "nairobi", { sorgu: { sube: "tuzla" }, govde: { sube: "nairobi", gun: new Date().toISOString().slice(0, 10), anahtar: anahtar(), kalemler: [] } });
    assert.deepEqual([wg.durum, wg.govde], [409, yanlis]);
    // Perakende denetimi şube denetiminden hemen sonra: gövdeye ve hız sınırına bakılmaz; iş türü yalnız şubenin satırından
    // (mağaza stok tablosu okunmaz; sorgu günlüğü)
    const bozuk = await iste("giris", "nairobi", { ham: "{" });
    assert.deepEqual([bozuk.durum, bozuk.govde], [409, { error: "perakende_sube" }]);
    const sorgular: string[] = [];
    const istemci = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {}, debug: (_c, q) => void sorgular.push(q) });
    try {
      const { drizzle } = await import("drizzle-orm/postgres-js");
      const gdb = drizzle(istemci, { schema: s }) as unknown as DB;
      const girisi = await import("../src/server/asilpos/stok-girisi");
      const murl = new URL(`${BASE}${ADRES.malzemeler}?sube=nairobi`);
      const mh = signedHeaders(ANAHTAR.nairobi, "GET", murl, "", Date.now());
      const mr = await sessiz(() => girisi.servePosStockIngredients(gdb, { secret: ANAHTAR.nairobi, branchId: "nairobi", url: murl, timestamp: mh[TIMESTAMP_HEADER], signature: mh[SIGNATURE_HEADER] }));
      assert.deepEqual([mr.status, mr.body], [409, { error: "perakende_sube" }]);
      const gurl = new URL(`${BASE}${ADRES.giris}?sube=nairobi`);
      const gh = signedHeaders(ANAHTAR.nairobi, "POST", gurl, "{", Date.now());
      const dolu = { hit: () => false };
      const gr = await sessiz(() => girisi.receivePosStockEntry({ secret: ANAHTAR.nairobi, branchId: "nairobi", url: gurl, body: "{", timestamp: gh[TIMESTAMP_HEADER], signature: gh[SIGNATURE_HEADER] }, { db: gdb, limiter: dolu }));
      assert.deepEqual([gr.status, gr.body], [409, { error: "perakende_sube" }], "sınır dolu, gövde bozuk: yine perakende_sube");
    } finally {
      await istemci.end();
    }
    // Bağlantının kendi tür sorgusu (pg_catalog) dışında yalnız şubenin satırı
    const uygulamanin = sorgular.filter((q) => !/pg_catalog/.test(q));
    assert.deepEqual(uygulamanin, Array(2).fill('select "business_type" from "branches" where "branches"."id" = $1 limit $2'));
  });

  test("liste yarışı: aynı anda çeken iki kasadan yalnız biri belgeyi alır (ilk çeken alır), öbürü görmez", async () => {
    for (let i = 0; i < 6; i++) {
      sinirlariSifirla();
      const mk = await b.belgeAc(kisi.ana, "garissa", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: `C-YARIS-${i}` }, db);
      await okut(mk.id, [{ barkod: "8680000000099", adet: 2 }]);
      await b.belgeyiTamamla(kisi.ana, mk.id, db);
      const A = `KASA-yarisA-${i}x`;
      const B = `KASA-yarisB-${i}x`;
      const [ra, rb] = await sessiz(() => Promise.all([cagir("belgeler", "garissa", { sorgu: { sube: "garissa", kasa: A, v: "1" } }), cagir("belgeler", "garissa", { sorgu: { sube: "garissa", kasa: B, v: "1" } })]));
      assert.deepEqual([ra.durum, rb.durum], [200, 200], `deneme ${i}`);
      const aldi = (r: Yanit) => (r.govde.belgeler as { id: number }[]).some((x) => x.id === mk.id);
      assert.equal(Number(aldi(ra)) + Number(aldi(rb)), 1, `deneme ${i}: belge iki kasaya birden verildi`);
      const sahibi = (await belgeOku(mk.id)).kasaKimligi;
      assert.equal(sahibi, aldi(ra) ? A : B, `deneme ${i}: belgeyi alan kasa sahibi`);
      // Kaybeden kasa sonradan da görmez; belge uygulanınca listeden çıkar
      assert.equal(aldi(await liste("garissa", aldi(ra) ? B : A)), false);
      const u = await iste("uygulandi", "garissa", { govde: { v: 1, sube: "garissa", kasa: sahibi, anahtar: anahtar(), belge: mk.id, surum: (await belgeOku(mk.id)).surum, egitim: false, an: simdi(), uygulanan: [[urun.garissa, 2]] } });
      assert.equal(u.durum, 200, JSON.stringify(u.govde));
    }
  });

  test("durum: k1, k2, sonra k1'in yeniden denemesi tekrar; son neden geri dönmez, işlem geçmişine üçüncü satır düşmez", async () => {
    sinirlariSifirla();
    const ck = await b.belgeAc(kisi.ana, "garissa", { tur: "cikis", neden: "hasar" }, db);
    await okut(ck.id, [{ barkod: "8680000000099" }]);
    await b.belgeyiTamamla(kisi.ana, ck.id, db);
    const kasa = "KASA-garissa-1";
    assert.equal((await liste("garissa", kasa)).durum, 200);
    const surum = (await belgeOku(ck.id)).surum;
    const ortak = { v: 1, sube: "garissa", kasa, belge: ck.id, surum, egitim: false, durum: "bekliyor" };
    const k1 = { ...ortak, anahtar: anahtar(), neden: "urun_yok", sayi: 1 };
    const k2 = { ...ortak, anahtar: anahtar(), neden: "seviye", sayi: null };
    const once = await sonGecmis();
    const sonuclar = [];
    for (const g of [k1, k2, k1, k2]) {
      const r = await iste("durum", "garissa", { govde: g });
      sonuclar.push([r.durum, r.govde.tekrar]);
    }
    assert.deepEqual(sonuclar, [
      [200, false],
      [200, false],
      [200, true],
      [200, true],
    ]);
    assert.equal((await belgeOku(ck.id)).kasaDurumNeden, "seviye");
    assert.deepEqual(
      (await gecmisSonra(once)).map((g) => g.action),
      ["Kasa stok belgesini bekletiyor", "Kasa stok belgesini bekletiyor"],
    );
    // Uygulandı: ileri an (bozuk saatli kasa) şimdiye çekilir, uygulama yine yazılır; bakiyelerde başka şubenin ürünü atılır
    await iste("ozet", "garissa", { govde: { v: 1, sube: "garissa", kasa, anahtar: anahtar(), egitim: false, an: simdi(), neden: "gun_sonu", bakiyeler: [[urun.garissa, 9]] } });
    const ileri = new Date(Date.now() + 10 * 365 * 86_400_000).toISOString();
    const u = await iste("uygulandi", "garissa", { govde: { v: 1, sube: "garissa", kasa, anahtar: anahtar(), belge: ck.id, surum, egitim: false, an: ileri, uygulanan: [[urun.garissa, -1]], bakiyeler: [[urun.garissa, 8], [urun.mombasa, 7], [999_999, 3]] } });
    assert.deepEqual([u.durum, u.govde.tekrar], [200, false], JSON.stringify(u.govde));
    const sonra = await belgeOku(ck.id);
    assert.equal(sonra.durum, "uygulandi");
    assert.ok(sonra.uygulandiAt!.getTime() <= Date.now(), "uygulama anı panelin saatinden ileri değil");
    assert.deepEqual((await sk.stokOzeti("garissa", db)).gercek?.bakiyeler, [[urun.garissa, 8]]);
  });

  test("özet: eşzamanlı aynı anahtar tek kayıt; ileri an 400; bakiyelerde yalnız şubenin ürünleri", async () => {
    sinirlariSifirla();
    await db.delete(s.magazaStokOzetleri).where(eq(s.magazaStokOzetleri.branchId, "garissa"));
    for (const egitim of [false, true]) {
      const govde = { v: 1, sube: "garissa", kasa: "KASA-garissa-1", anahtar: anahtar(), egitim, an: simdi(), neden: egitim ? "belge" : "gun_sonu", bakiyeler: [[urun.garissa, 4]] };
      const once = await sonGecmis();
      const r = await sessiz(() => Promise.all([0, 1, 2].map(() => cagir("ozet", "garissa", { govde }))));
      assert.deepEqual(r.map((x) => x.durum), [200, 200, 200]);
      assert.deepEqual(r.map((x) => x.govde.tekrar).sort(), [false, true, true], `eğitim=${egitim}`);
      assert.equal((await gecmisSonra(once)).length, 1, `eğitim=${egitim}: işlem geçmişine tek satır`);
    }
    // Panelin saatinden çok ileri an: 400 `an`; ardından gelen gerçek özet yazılır (özet donmaz)
    const ileri = await iste("ozet", "garissa", { govde: { v: 1, sube: "garissa", kasa: "KASA-garissa-1", anahtar: anahtar(), egitim: false, an: new Date(Date.now() + 86_400_000).toISOString(), neden: "gun_sonu", bakiyeler: [[urun.garissa, 1]] } });
    assert.deepEqual([ileri.durum, ileri.govde], [400, { error: "invalid", field: "an" }]);
    const bugun = await iste("ozet", "garissa", { govde: { v: 1, sube: "garissa", kasa: "KASA-garissa-1", anahtar: anahtar(), egitim: false, an: simdi(), neden: "gun_sonu", bakiyeler: [[urun.garissa, 2], [urun.mombasa, 10], [999_999, 3]] } });
    assert.deepEqual([bugun.durum, bugun.govde.tekrar], [200, false]);
    assert.deepEqual((await sk.stokOzeti("garissa", db)).gercek?.bakiyeler, [[urun.garissa, 2]], "başka şubenin ve olmayan ürün atılır");
  });

  test("olay anı UTC'de 0000 yılına düşerse 400 (500 değil); hata yolunda günlüğe kişi adı ve gövde değeri yazılmaz", async () => {
    sinirlariSifirla();
    const mk = await b.belgeAc(kisi.ana, "garissa", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-0000", tedarikciAdi: "Acme Textiles" }, db);
    const olay = { id: randomUUID(), barkod: "8680000000099", adet: 1, kisi: "Wanjiru Kamau", zaman: simdi() };
    const govde = { v: 1, sube: "garissa", kasa: "KASA-garissa-1", belge: mk.id, gonderim: simdi(), olaylar: [olay] };
    const sifir = await iste("olaylar", "garissa", { govde: { ...govde, olaylar: [{ ...olay, zaman: "0001-01-01T00:00:00+01:00" }] } });
    assert.deepEqual([sifir.durum, sifir.govde], [400, { error: "invalid", field: "olaylar" }]);
    const gonderim = await iste("olaylar", "garissa", { govde: { ...govde, gonderim: "0001-01-01T00:00:00+01:00" } });
    assert.deepEqual([gonderim.durum, gonderim.govde], [400, { error: "invalid", field: "gonderim" }]);
    // Veritabanı hatası (geçici kısıt): 500, günlükte sorgu var ama parametreler (kişi adı, olay kimliği, barkod) yok
    await db.execute(sql.raw(`alter table magaza_stok_okutmalari add constraint gecici_kisi_ck check (kisi_adi is distinct from 'Wanjiru Kamau') not valid`));
    const gunluk: string[] = [];
    try {
      const r = await iste("olaylar", "garissa", { govde }, gunluk);
      assert.deepEqual([r.durum, r.govde], [500, { error: "server_error" }]);
    } finally {
      await db.execute(sql.raw(`alter table magaza_stok_okutmalari drop constraint gecici_kisi_ck`));
    }
    const hata = gunluk.filter((g) => g.includes("yazılamadı"));
    assert.equal(hata.length, 1, gunluk.join("\n"));
    assert.match(hata[0], /gecici_kisi_ck/);
    for (const g of gunluk) {
      assert.doesNotMatch(g, /Wanjiru|Kamau|8680000000099|params/i, g);
      assert.ok(!g.includes(olay.id), g);
      for (const v of Object.values(ANAHTAR)) assert.ok(!g.includes(v), "anahtar günlükte");
    }
    // Kısıt kalkınca aynı gönderim yazılır
    assert.equal((await iste("olaylar", "garissa", { govde })).govde.yazilan, 1);
    // Saati sıfırlanmış telefon (1970, 1999) reddedilmez: an panel saatine çevrilir (açılıştan önceye düşmez), cihazın saati
    // saklanır (doğrulama, 11 Ara 2026: 2000–2100 aralığı bütün gönderimi reddediyordu)
    for (const yil of ["1970-01-01T00:10:00.000Z", "1999-12-31T23:50:00.000Z"]) {
      const olay1970 = { id: randomUUID(), barkod: "8680000000099", urunId: null, adet: 1, zaman: yil };
      const y = await b.okutmalariYaz(kisi.ana, mk.id, { cihaz: "telefon-saatsiz-01", cihazAdi: "Zebra", gonderim: yil, olaylar: [olay1970] }, db);
      assert.equal(y.yazilan, 1, yil);
      const [satir] = await db.select({ zaman: s.magazaStokOkutmalari.zaman, istemci: s.magazaStokOkutmalari.istemciZamani }).from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.id, olay1970.id));
      assert.equal(satir.istemci.toISOString(), yil);
      assert.ok(satir.zaman.getTime() > Date.UTC(2026, 0, 1), `panel anı ${satir.zaman.toISOString()}`);
    }
    // Saklanamayan yıl (0000) yine biçim hatası
    await assert.rejects(b.okutmalariYaz(kisi.ana, mk.id, { cihaz: "telefon-saatsiz-01", cihazAdi: "Zebra", gonderim: "0000-06-01T00:00:00.000Z", olaylar: [{ id: randomUUID(), barkod: "8680000000099", urunId: null, adet: 1, zaman: simdi() }] }, db), /geçersiz/);
  });

  test("kafe şubesinin imzasıyla bütün kasa uçları mağaza tablolarını okumadan `perakende_degil` (sorgu günlüğü)", async () => {
    const sorgular: string[] = [];
    const istemci = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {}, debug: (_c, q) => void sorgular.push(q) });
    try {
      const { drizzle } = await import("drizzle-orm/postgres-js");
      const gdb = drizzle(istemci, { schema: s }) as unknown as DB;
      const serbest = { hit: () => true };
      const ortak = { v: 1, sube: "tuzla", kasa: "KASA-tuzla-0001", anahtar: anahtar(), belge: belge.malKabul, surum: 1, egitim: false };
      const govdeler = {
        sonuc: { ...ortak, satirlar: [], sayilmayanlar: [] },
        durum: { ...ortak, durum: "bekliyor", neden: "urun_yok" },
        uygulandi: { ...ortak, an: simdi(), uygulanan: [] },
        ozet: { v: 1, sube: "tuzla", kasa: "KASA-tuzla-0001", anahtar: anahtar(), egitim: false, an: simdi(), neden: "gun_sonu", bakiyeler: [] },
        olaylar: { v: 1, sube: "tuzla", kasa: "KASA-tuzla-0001", belge: belge.malKabul, gonderim: simdi(), olaylar: [{ id: randomUUID(), barkod: "8680000000013", adet: 1, zaman: simdi() }] },
      } as const;
      for (const [tur, g] of Object.entries(govdeler) as [keyof typeof govdeler, unknown][]) {
        const url = new URL(`${BASE}/api/panel/pos/stok/x?sube=tuzla`);
        const body = JSON.stringify(g);
        const h = signedHeaders(ANAHTAR.tuzla, "POST", url, body, Date.now());
        const r = await sessiz(() => uc.receivePosStokBildirimi(tur, { secret: ANAHTAR.tuzla, branchId: "tuzla", url, body, timestamp: h[TIMESTAMP_HEADER], signature: h[SIGNATURE_HEADER] }, { db: gdb, limiter: serbest }));
        assert.deepEqual([r.status, r.body], [409, { error: "perakende_degil" }], tur);
      }
      const lurl = new URL(`${BASE}/api/panel/pos/stok/belgeler?sube=tuzla&kasa=KASA-tuzla-0001&v=1`);
      const lh = signedHeaders(ANAHTAR.tuzla, "GET", lurl, "", Date.now());
      const l = await sessiz(() => uc.servePosStokBelgeleri({ secret: ANAHTAR.tuzla, branchId: "tuzla", url: lurl, timestamp: lh[TIMESTAMP_HEADER], signature: lh[SIGNATURE_HEADER] }, { db: gdb, limiter: serbest }));
      assert.deepEqual([l.status, l.body], [409, { error: "perakende_degil" }]);
    } finally {
      await istemci.end();
    }
    assert.ok(sorgular.some((q) => /"branches"/.test(q)), "günlükte şubenin sorgusu yok");
    assert.deepEqual(sorgular.filter((q) => /magaza_stok_|perakende_/i.test(q)), []);
  });

  test("büyük katalog: 12.001 sayılmayanla sonuç kabul edilir; onayda Sıfırla seçilemez, Değiştirme seçilir", async () => {
    sinirlariSifirla();
    const N = 12_002;
    const idler: number[] = [];
    const satirlar = Array.from({ length: N }, (_, i) => ({ branchId: "eldoret", ad: `Urun ${i}`, barkod: `E${String(i).padStart(7, "0")}`, fiyat: 100 }));
    for (let i = 0; i < N; i += 1000) idler.push(...(await db.insert(s.perakendeUrunler).values(satirlar.slice(i, i + 1000)).returning({ id: s.perakendeUrunler.id })).map((r) => r.id));
    const sayim = await b.belgeAc(kisi.ana, "eldoret", { tur: "sayim", kapsam: "tam" }, db);
    await okut(sayim.id, [{ urunId: idler[0], adet: 2 }]);
    const bit = await b.sayimiBitir(kisi.ana, sayim.id, db);
    const kasa = "KASA-eldoret-1";
    assert.equal((await liste("eldoret", kasa)).durum, 200);
    // Yinelenen kimliklerle 66.000 giriş (gövde 1 MB'ın altında): kimlik başına bağ parametresi 65.534 sınırına takılıp 500
    // dönerdi (doğrulama, 11 Ara 2026); tek dizi parametresiyle 200 ve yinelenenler tek satır
    const sayilmayanlar = [...idler.slice(1).map((id) => [id, 1]), ...Array.from({ length: 66_000 - (N - 1) }, () => [idler[1], 1])];
    const govde = { v: 1, sube: "eldoret", kasa, anahtar: anahtar(), belge: sayim.id, surum: bit.surum, egitim: false, satirlar: [[idler[0], 2, 0, 0]], sayilmayanlar };
    const r = await iste("sonuc", "eldoret", { govde });
    assert.deepEqual([r.durum, r.govde.tekrar], [200, false], JSON.stringify(r.govde));
    assert.equal((await belgeOku(sayim.id)).durum, "incelemede");
    await assert.rejects(b.sayimiOnayla(kisi.ana, sayim.id, { sayilmayanlar: "sifirla" }, db), /Sıfırla seçilemez/);
    assert.equal((await b.sayimiOnayla(kisi.ana, sayim.id, { sayilmayanlar: "degistirme" }, db)).durum, "onaylandi");
  });

  test("kasaya tek parça gidemeyecek büyüklükteki belge (12.000 satır, uzun barkod ve stok kodu) tamamlanmaz ve bitmez", async () => {
    sinirlariSifirla();
    // Nakuru'nun 12.000 ürünü 37'şer karakter barkod ve stok koduyla (sayfalama testinde açıldı)
    const urunler = (await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "nakuru")).orderBy(asc(s.perakendeUrunler.id))).map((r) => r.id);
    assert.equal(urunler.length, 12_000);
    const mk = await b.belgeAc(kisi.ana, "nakuru", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-BUYUK" }, db);
    for (let i = 0; i < urunler.length; i += 200) await okut(mk.id, urunler.slice(i, i + 200).map((urunId) => ({ urunId })));
    await assert.rejects(b.belgeyiTamamla(kisi.ana, mk.id, db), /kasaya tek parça gidemeyecek kadar büyük.*iki belgeye bölün/);
    assert.equal((await belgeOku(mk.id)).durum, "taslak", "işlem geri alındı");
    const sayim = await b.belgeAc(kisi.ana, "nakuru", { tur: "sayim", kapsam: "tam" }, db);
    for (let i = 0; i < urunler.length; i += 200) await okut(sayim.id, urunler.slice(i, i + 200).map((urunId) => ({ urunId })));
    await assert.rejects(b.sayimiBitir(kisi.ana, sayim.id, db), /kasaya tek parça gidemeyecek kadar büyük.*bölüm bölüm sayın/);
    assert.equal((await belgeOku(sayim.id)).durum, "sayiliyor");
    // Sığan en büyük belge: 6.000 satır (sayfalama testi) tek sayfada
    for (const id of [mk.id, sayim.id]) await b.belgeyiIptalEt(kisi.ana, id, "Test: belge çok büyük", db);
  });

  test("Kasayı serbest bırak: uygulanmamış belgelerin kasası bırakılır, yeni kasa listeyi alır; kafede belge tablosuna gidilmez", async () => {
    sinirlariSifirla();
    const { releaseTill } = await import("../src/server/asilpos/acilis");
    const once = await sonGecmis();
    await releaseTill(db, { branchId: "nairobi", by: "test" });
    assert.equal((await belgeOku(belge.cikis)).kasaKimligi, null);
    assert.equal((await belgeOku(belge.sayim)).kasaKimligi, null);
    assert.equal((await belgeOku(belge.malKabul)).kasaKimligi, KASA_A, "uygulanmış belge kasasında kalır");
    assert.deepEqual(
      (await gecmisSonra(once)).filter((g) => g.action === "Stok belgelerinin kasası bırakıldı").map((g) => [g.userName, g.branchId, g.detail]),
      [["AsilPOS", "nairobi", "2 belge yeni kasaya açıldı (kasa serbest bırakıldı)"]],
    );
    // Serbest bırakma anahtarı yeniler: yeni anahtarla yeni kasa listeyi alır
    const yeniAnahtar = (await import("../src/server/asilpos/branch")).posKeyOf;
    const anahtarNairobi = (await yeniAnahtar("nairobi", db))!;
    const r = await iste("belgeler", "nairobi", { sorgu: { sube: "nairobi", kasa: KASA_B, v: "1" }, imza: anahtarNairobi });
    assert.deepEqual(
      (r.govde.belgeler as { id: number }[]).map((x) => x.id).sort((p, q) => p - q),
      [belge.cikis, belge.sayim].sort((p, q) => p - q),
    );
    // Eski anahtar artık geçmez
    assert.equal((await liste("nairobi", KASA_A)).durum, 401);
    // Kafe: belge tablosuna gidilmez (kasaSahipliginiBirak şubenin satırından karar verir)
    const sorgular: string[] = [];
    const istemci = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {}, debug: (_c, q) => void sorgular.push(q) });
    try {
      const { drizzle } = await import("drizzle-orm/postgres-js");
      const gdb = drizzle(istemci, { schema: s }) as unknown as DB;
      assert.equal(await gdb.transaction((tx) => b.kasaSahipliginiBirak(tx, "tuzla")), 0);
    } finally {
      await istemci.end();
    }
    assert.ok(sorgular.length > 0);
    assert.deepEqual(sorgular.filter((q) => /magaza_stok_/.test(q)), []);
    // Kafe şubesinin işlem geçmişine stok satırı düşmez
    assert.ok((await gecmisSonra(once)).every((g) => g.branchId !== "tuzla" || !/Stok/.test(g.action)));
  });

  test("kasa bırakılırken geri çekme ya da bildirim sürüyorsa sırasını bekler: belgeler ters sırada kilitlenip biri hata almaz", async () => {
    const { sql } = await import("drizzle-orm");
    let bitti = false;
    let birakma: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      // Geri çekmenin tuttuğu sıra (şube → bildirim sırası → belgeler)
      await b.bildirimSirasi(tx, "nairobi");
      birakma = db.transaction((t) => b.kasaSahipliginiBirak(t, "nairobi")).then(() => void (bitti = true));
      const bekleyen = async () => Number((await tx.execute<{ n: number }>(sql`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())`))[0].n);
      for (let i = 0; i < 100 && !bitti && !(await bekleyen()); i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(bitti, false, "bırakma sırasını beklemeli");
      // Beklerken hiçbir belgeyi tutmaz: geri çekmenin kilitleyeceği belge ve sayım boştadır
      await tx.execute(sql`select id from magaza_stok_belgeleri where branch_id = 'nairobi' for update nowait`);
    });
    await birakma;
    assert.equal(bitti, true);
  });

  test("kasa bırakılırken belgeler numara sırasıyla kilitlenir: aynı anda belge listesini alan kasayla kilitlenmez", async () => {
    const { sql } = await import("drizzle-orm");
    const [ilk, son] = await db.execute<{ id: number; k: string | null }>(sql`select id, kasa_kimligi k from magaza_stok_belgeleri where branch_id = 'nairobi' and durum not in ('uygulandi', 'iptal', 'geri_cekildi') order by id limit 2`);
    assert.ok(ilk && son);
    // İlk belge en son yazılır: tabloda ötekinin arkasına geçer
    for (const { id } of [son, ilk]) await db.execute(sql`update magaza_stok_belgeleri set kasa_kimligi = ${KASA_A} where id = ${id}`);
    let birakma: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await tx.execute(sql`select id from magaza_stok_belgeleri where id = ${son.id} for update`);
      birakma = db.transaction((t) => b.kasaSahipliginiBirak(t, "nairobi"));
      const bekliyor = async () => Number((await tx.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and pg_backend_pid() = any(pg_blocking_pids(pid))`))[0].n);
      for (let i = 0; i < 100 && !(await bekliyor()); i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(await bekliyor(), 1, "bırakma son belgeyi bekler");
      // Beklerken ilk belgeyi tutar: listeyi alan kasa onda sıraya girer, son belgeyi ters sırada istemez
      const bos = await db.transaction((t) => t.execute(sql`select id from magaza_stok_belgeleri where id = ${ilk.id} for update skip locked`));
      assert.equal(bos.length, 0, "ilk belge kilitli olmalı");
    });
    assert.ok(Number(await birakma) >= 2);
    for (const { id, k } of [ilk, son]) await db.execute(sql`update magaza_stok_belgeleri set kasa_kimligi = ${k} where id = ${id}`);
  });

  test("her bildirim imzanın şubesine yazar; tekrar ve hata günlüğe gövde ya da anahtar yazmaz", async () => {
    sinirlariSifirla();
    const satirlar: string[] = [];
    const sakli = console.info;
    console.info = (...a: unknown[]) => void satirlar.push(a.map(String).join(" "));
    try {
      const res = await uc.receivePosStokBildirimi("ozet", { secret: null, branchId: null, url: new URL(`${BASE}/api/panel/pos/stok/ozet`), body: "{}", timestamp: null, signature: null });
      assert.equal(res.status, 503);
    } finally {
      console.info = sakli;
    }
    assert.equal(satirlar.length, 1);
    assert.match(satirlar[0], /^\[asilpos stok ozet\] anahtar=- durum=503 sonuc=not_configured/);
    for (const v of Object.values(ANAHTAR)) assert.ok(!satirlar[0].includes(v));
    // Başka şubenin özeti yok: Mombasa ve Nakuru'nun özet tablosunda satırı yok (özeti yalnız kendi anahtarıyla gönderilenler)
    const subeler = (await db.select({ b: s.magazaStokOzetleri.branchId }).from(s.magazaStokOzetleri)).map((r) => r.b);
    assert.deepEqual([...new Set(subeler)].sort(), ["garissa", "nairobi"]);
    assert.ok((await db.select().from(s.magazaStokBelgeleri).where(and(eq(s.magazaStokBelgeleri.branchId, "tuzla")))).length === 0);
  });
});
