// Asıl yöneticinin sayım silmesi ve geri alması (docs/MAGAZA-STOK.md › Sayımı silme), gerçek Postgres'te ve gerçek eylemlerle.
// - yalnız asıl yönetici siler ve geri alır: başka yönetici, müdür ve personel reddedilir, oturum değil hesabın bugünkü adresi geçer;
// - yalnız biten sayım silinir; süren, kasayı bekleyen ve süren toplamadaki sayım nedeniyle reddedilir;
// - silmek listeden kaldırır, okutmaya, satıra, stoğa, sürüme ve kasaya giden belgeye dokunmaz; geri alınca satır bayt bayt aynıdır;
// - silinen sayım toplanmaz, uygulanmamış okutmaları sorulmaz; uygulanmış olanın stoktaki yeri hesapta kalır;
// - 30 gün dolunca geri alınmaz ve Silinenler'de yazmaz, satırı veritabanında durur; geri çekilen sayımı kasa uygulamışsa geri gelir.
//
// SAYIM_SILME_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import { SILINENLER_GUN } from "../src/lib/perakende/sayim-silme";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.SAYIM_SILME_TEST_DATABASE_URL;
const DB_NAME = `lm_sayim_silme_${process.pid}`;
const SUBE = "nairobi";
const ASIL = "asil@ornek.com";
const H = magazaHata.tr.belge;
const YALNIZ_ASIL = "Bu işlemi yalnız asıl yönetici yapar: sayım silmek ya da silinen sayımı geri almak";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
type Son = "uygulandi" | "sayiliyor" | "kasada" | "incelemede" | "onaylandi" | "iptal" | "geri_cekildi";

class Jar {
  values = new Map<string, string>();
  get = (n: string) => (this.values.has(n) ? { name: n, value: this.values.get(n)! } : undefined);
  getAll = () => [...this.values].map(([name, value]) => ({ name, value }));
  has = (n: string) => this.values.has(n);
  set = (n: string, v: string) => void this.values.set(n, v);
  delete = (n: string) => void this.values.delete(n);
}

describe("sayım silme, veritabanında", { skip: !SERVER_URL && "SAYIM_SILME_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let st: typeof import("../src/server/perakende/sayim-topla");
  let sl: typeof import("../src/server/perakende/sayim-silme");
  let sy: typeof import("../src/server/perakende/sayilmayan-satir");
  let eylem: typeof import("../src/server/actions/stok-belgesi");
  let session: typeof import("../src/server/auth/session");
  let kasa: ZamanliKasa;
  const jar = new Jar();
  const kisi = {} as Record<"asil" | "yonetici" | "mudur" | "personel" | "mombasa", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "sayim-silme-testi-icin-en-az-otuz-iki-karakterlik-anahtar", LADMIN_ANA_ADMIN: ASIL });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values([
      { id: SUBE, name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId });
    kisi.asil = await u("Asıl", ASIL, "admin", null);
    kisi.yonetici = await u("Deniz", "deniz@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", SUBE);
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", SUBE);
    kisi.mombasa = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    session = await import("../src/server/auth/session");
    b = await import("../src/server/perakende/stok-belgesi");
    st = await import("../src/server/perakende/sayim-topla");
    sl = await import("../src/server/perakende/sayim-silme");
    sy = await import("../src/server/perakende/sayilmayan-satir");
    eylem = await import("../src/server/actions/stok-belgesi");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
    kasa = new ZamanliKasa(db, SUBE, "KASA-nairobi-B1", { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  afterEach(async () => {
    await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depo_bolumleri, magaza_stok_ozetleri, activity_log restart identity cascade`);
    kasa.hareketler = [];
  });

  const red = (p: Promise<unknown>, cumle: string) =>
    assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.stack);
      assert.equal(e.message, cumle);
      return true;
    });
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const gecmis = async () => (await db.select({ kim: s.activityLog.userName, ne: s.activityLog.action, ayrinti: s.activityLog.detail }).from(s.activityLog).orderBy(asc(s.activityLog.id))).map((x) => `${x.kim}: ${x.ne}: ${x.ayrinti}`);
  const oturum = async (k: Kisi) => {
    jar.values.clear();
    const sv = (await db.select().from(s.users).where(eq(s.users.id, k.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv }));
  };
  /** Belgelerin, satırlarının, okutmalarının ve cihazlarının veritabanındaki tam yazımı */
  const iz = async () => {
    const oku = async (t: string) => ((await db.execute(sql.raw(`select t::text x from ${t} t order by 1`))) as unknown as { x: string }[]).map((r) => r.x);
    return { belgeler: await oku("magaza_stok_belgeleri"), satirlar: await oku("magaza_stok_belge_satirlari"), okutmalar: await oku("magaza_stok_okutmalari"), cihazlar: await oku("magaza_stok_cihazlari") };
  };

  let sira = 0;
  const BAS = Date.now() - 50 * 3_600_000;
  const dk = (n: number) => new Date(BAS + n * 60_000);
  const urunAc = async (n = 1) =>
    (await db.insert(s.perakendeUrunler).values(Array.from({ length: n }, () => ({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `86${String(sira).padStart(11, "0")}`, fiyat: 1_000_00 }))).returning({ id: s.perakendeUrunler.id })).map((r) => r.id);
  const okut = async (belge: number, l: readonly (readonly [urun: number, adet: number])[], an: number) => {
    const govde = { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: l.map(([urunId, adet]) => ({ id: randomUUID(), zaman: dk(an).toISOString(), adet, urunId })) };
    const r = await b.okutmalariYaz(kisi.personel, belge, govde, db);
    assert.equal(r.yazilan, l.length, JSON.stringify(r));
  };
  /** Bir sayım: `an` dakikasında okutulur, `son`'a kadar yürür */
  const say = async (l: readonly (readonly [urun: number, adet: number])[], an: number, son: Son = "uygulandi") => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    await db.update(s.magazaStokBelgeleri).set({ acildiAt: dk(-30) }).where(eq(s.magazaStokBelgeleri.id, id));
    await okut(id, l, an);
    if (son === "sayiliyor") return id;
    await b.sayimiBitir(kisi.personel, id, db);
    if (son === "kasada") return id;
    await kasa.sonuc(id);
    if (son === "incelemede") return id;
    if (son === "iptal") return (await b.belgeyiIptalEt(kisi.mudur, id, "Yanlış yer", db), id);
    await b.sayimiOnayla(kisi.mudur, id, await bakilmisOnay(b, kisi.mudur, id, "degistirme", db), db);
    if (son === "onaylandi") return id;
    if (son === "geri_cekildi") return (await b.belgeyiGeriCek(kisi.mudur, id, "Yanlış yer", db), id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  const listedekiler = async (k = kisi.asil) => (await b.belgeleriListele(k, SUBE, { tur: "sayim" }, db)).belgeler.map((x) => x.id);
  const silinenler = async () => (await sl.silinenSayimlar(kisi.asil, SUBE, db)).map((x) => x.id);
  const ekran = () => st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
  const topla = async (l: readonly (readonly [belge: number, ad: string])[]) => {
    const g = { secilen: l.map(([belge, ad]) => ({ belge, ad })) };
    const o = await st.toplamaOnizle(kisi.mudur, SUBE, null, g, db);
    return (await st.toplamayiYaz(kisi.mudur, SUBE, null, g, o.oz, db)).id;
  };

  test("asıl yönetici biten sayımı siler: listeden kalkar, Silinenler'e girer; stok, okutmalar, satırlar ve sürüm aynı kalır; geri alınca satır bayt bayt aynıdır", async () => {
    const [havlu, bardak] = await urunAc(2);
    const uygulanan = await say([[havlu, 5], [bardak, 2]], 10);
    const iptal = await say([[havlu, 9]], 100, "iptal");
    const cekilen = await say([[havlu, 8]], 200, "geri_cekildi");
    const once = await iz();
    const cikti = JSON.stringify((await kasa.cikti(uygulanan)).c);
    assert.deepEqual(await listedekiler(), [cekilen, iptal, uygulanan]);

    await oturum(kisi.asil);
    for (const [id, yazildi] of [[uygulanan, true], [iptal, false], [cekilen, false]] as const) {
      const r = await eylem.stokSayiminiSil(id, yazildi);
      assert.deepEqual(r, { ok: true, data: { id } });
    }
    assert.deepEqual(await listedekiler(), []);
    assert.equal((await b.belgeleriListele(kisi.mudur, SUBE, {}, db)).toplam, 0, "müdürün listesinde de yok");
    assert.deepEqual(await silinenler(), [cekilen, iptal, uygulanan], "son silinen önce");
    const [ilk] = await sl.silinenSayimlar(kisi.asil, SUBE, db);
    assert.deepEqual([ilk.kim, ilk.durum, ilk.kalanGun], ["Asıl", "geri_cekildi", SILINENLER_GUN]);
    const sonra = await iz();
    assert.deepEqual({ ...sonra, belgeler: [] }, { ...once, belgeler: [] }, "okutma, satır ve cihaz kaydı silinmez");
    assert.equal(sonra.belgeler.length, 3);
    assert.equal(kasa.stok(null, havlu), 5);
    assert.equal(JSON.stringify((await kasa.cikti(uygulanan)).c), cikti, "kasa silinmeyi görmez");
    // Sayfası bağlantısıyla açılır ve silindiğini söyler
    assert.deepEqual((await b.sayimSonrasi(kisi.personel, uygulanan, SUBE, db)).silindi?.kim, "Asıl");

    // İkinci "Sil" ve ikinci "Geri al" bir şey yazmaz
    const an = (await belgeOku(uygulanan)).silindiAt;
    assert.ok((await eylem.stokSayiminiSil(uygulanan, true)).ok);
    assert.deepEqual((await belgeOku(uygulanan)).silindiAt, an);
    for (const id of [uygulanan, iptal, cekilen, cekilen]) assert.deepEqual(await eylem.stokSayiminiGeriAl(id), { ok: true, data: { id } });
    assert.deepEqual(await iz(), once);
    assert.deepEqual(await silinenler(), []);
    assert.deepEqual(await listedekiler(), [cekilen, iptal, uygulanan]);
    assert.equal((await b.sayimSonrasi(kisi.personel, uygulanan, SUBE, db)).silindi, undefined);
    const g = (await gecmis()).filter((x) => /silin/i.test(x));
    assert.deepEqual(g.map((x) => x.split(": ").slice(0, 3).join(": ")), [
      `Asıl: Stok sayımı silindi: Sayım #${uygulanan}`,
      `Asıl: Stok sayımı silindi: Sayım #${iptal}`,
      `Asıl: Stok sayımı silindi: Sayım #${cekilen}`,
      `Asıl: Silinen sayım geri alındı: Sayım #${uygulanan}`,
      `Asıl: Silinen sayım geri alındı: Sayım #${iptal}`,
      `Asıl: Silinen sayım geri alındı: Sayım #${cekilen}`,
    ]);
  });

  test("başka yönetici, müdür ve personel silemez, geri alamaz, Silinenler'i okuyamaz; hesabın bugünkü adresi geçer", async () => {
    const [havlu] = await urunAc();
    const id = await say([[havlu, 5]], 10);
    const once = await iz();
    // Müdürün mağazası İngilizce
    for (const [k, error] of [[kisi.yonetici, YALNIZ_ASIL], [kisi.mudur, "Only the primary admin can do this: delete a count or bring back a deleted one"]] as const) {
      await oturum(k);
      assert.deepEqual(await eylem.stokSayiminiSil(id, true), { ok: false, error }, k.name);
      assert.deepEqual(await eylem.stokSayiminiGeriAl(id), { ok: false, error }, k.name);
      await red(sl.silinenSayimlar(k, SUBE, db), YALNIZ_ASIL);
    }
    await red(sl.sayimiSil(kisi.personel, id, db), b.STOK_ONAY_YOK);
    await red(sl.sayimiSil(kisi.mombasa, id, db), YALNIZ_ASIL);
    // Asıl yöneticinin adresi değişti ya da hesabı kapandı: elindeki kişi kaydı eski olsa da geçmez
    for (const yeni of [{ email: "eski@ornek.com" }, { active: false }, { role: "manager" as const, branchId: SUBE }]) {
      await db.update(s.users).set(yeni).where(eq(s.users.id, kisi.asil.id));
      await red(sl.sayimiSil(kisi.asil, id, db), YALNIZ_ASIL);
      await db.update(s.users).set({ email: ASIL, active: true, role: "admin", branchId: null }).where(eq(s.users.id, kisi.asil.id));
    }
    assert.deepEqual(await iz(), once);
  });

  test("süren, kasayı bekleyen ve sayım olmayan belge silinmez", async () => {
    const [havlu] = await urunAc();
    for (const son of ["sayiliyor", "kasada", "incelemede"] as const) {
      const id = await say([[havlu, 5]], 10, son);
      await red(sl.sayimiSil(kisi.asil, id, db), H.silme.bitmedi(id));
      await b.belgeyiIptalEt(kisi.mudur, id, "Test", db);
      assert.deepEqual(await sl.sayimiSil(kisi.asil, id, db), { id });
    }
    const onayli = await say([[havlu, 5]], 10, "onaylandi");
    await red(sl.sayimiSil(kisi.asil, onayli, db), H.silme.onayli(onayli));
    const { id: mal } = await b.belgeAc(kisi.mudur, SUBE, { tur: "cikis", neden: "hasar" }, db);
    await b.belgeyiIptalEt(kisi.mudur, mal, "Test", db);
    await red(sl.sayimiSil(kisi.asil, mal, db), H.yok);
    await red(sl.sayimiGeriAl(kisi.asil, mal, db), H.yok);
    await assert.rejects(db.execute(sql`update magaza_stok_belgeleri set silindi_at = now() where id = ${mal}`), "veritabanı da kabul etmez");
    await assert.rejects(db.execute(sql`update magaza_stok_belgeleri set silindi_at = now() where id = ${onayli}`));
  });

  test("süren toplamadaki sayım silinmez; silinen sayım toplama listesinde ve seçiminde yoktur, geri alınca döner", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const uc = await say([[havlu, 1]], 200, "iptal");
    const id = await topla([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    await red(sl.sayimiSil(kisi.asil, ilk, db), H.silme.suren(id));
    await b.belgeyiIptalEt(kisi.mudur, id, "Yanlış", db);

    await sl.sayimiSil(kisi.asil, uc, db);
    assert.deepEqual((await ekran()).sayimlar.map((x) => x.id), [ilk, iki, id]);
    await red(st.toplamaOnizle(kisi.mudur, SUBE, null, { secilen: [{ belge: ilk, ad: "1. bölüm" }, { belge: uc, ad: "3. bölüm" }] }, db), H.toplama.secilmez(uc));
    await sl.sayimiGeriAl(kisi.asil, uc, db);
    assert.deepEqual((await ekran()).sayimlar.map((x) => x.id), [ilk, iki, uc, id]);
    await st.toplamaOnizle(kisi.mudur, SUBE, null, { secilen: [{ belge: ilk, ad: "1. bölüm" }, { belge: uc, ad: "3. bölüm" }] }, db);

    // Silinen toplama ekranda anılmaz; adları durur, ikinci bir bölüm takımı açılmaz
    assert.equal((await ekran()).onceki, id);
    await sl.sayimiSil(kisi.asil, id, db);
    const e = await ekran();
    assert.deepEqual([e.onceki, e.sayimlar.map((x) => [x.id, x.ad])], [null, [[ilk, "1. bölüm"], [iki, "2. bölüm"], [uc, "3. bölüm"]]]);
  });

  /** Toplamayı kasa uygular */
  const toplaUygula = async (l: readonly (readonly [belge: number, ad: string])[]) => {
    const id = await topla(l);
    await kasa.sonuc(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await kasa.ozet();
    return id;
  };

  test("stoğa yazılmış son toplamadaki sayım silinmez: sonraki toplama mallarını sessizce stoktan düşürürdü; işareti kaldırılıp yeniden toplanınca silinir", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 7]], 100, "iptal");
    const t1 = await toplaUygula([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    assert.equal(kasa.stok(null, havlu), 12);
    assert.deepEqual([...(await sl.silmeEngelleri(kisi.asil, SUBE, db))].sort((x, y) => x[0] - y[0]), [[ilk, { neden: "yazilan", toplama: t1 }], [iki, { neden: "yazilan", toplama: t1 }]]);
    for (const x of [ilk, iki]) await red(sl.sayimiSil(kisi.asil, x, db), H.silme.yazilan(t1));
    // Toplama silinse de stoktaki yeri durur: sayımları yine silinmez
    await sl.sayimiSil(kisi.asil, t1, db);
    await red(sl.sayimiSil(kisi.asil, iki, db), H.silme.yazilan(t1));

    const t2 = await toplaUygula([[ilk, "1. bölüm"]]);
    assert.equal(kasa.stok(null, havlu), 5);
    await red(sl.sayimiSil(kisi.asil, ilk, db), H.silme.yazilan(t2));
    await sl.sayimiSil(kisi.asil, iki, db);
    assert.deepEqual([(await silinenler()).sort((x, y) => x - y), kasa.stok(null, havlu)], [[iki, t1], 5]);
  });

  test("onay penceresinin gördüğü durum değiştiyse silinmez: \"stoğa yazılmamıştı\" diye onaylanan sayımı kasa meğer uygulamış", async () => {
    const [havlu] = await urunAc();
    const id = await say([[havlu, 5]], 10, "onaylandi");
    const haber = (await kasa.uygula(id, { bildir: false })) as () => Promise<unknown>;
    await b.belgeyiGeriCek(kisi.mudur, id, "Yanlış", db);
    await haber();
    await oturum(kisi.asil);
    assert.deepEqual(await eylem.stokSayiminiSil(id, false), { ok: false, error: H.silme.durumDegisti });
    assert.equal((await belgeOku(id)).silindiAt, null);
    assert.equal((await eylem.stokSayiminiSil(id, true)).ok, true);
  });

  test("silinen uygulanmış sayım toplamada sorulurken silindiği yazar", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const uc = await say([[havlu, 3]], 200, "iptal");
    await kasa.ozet();
    const sorulan = async () => (await st.toplamaOnizle(kisi.mudur, SUBE, null, { secilen: [{ belge: ilk, ad: "1. bölüm" }, { belge: uc, ad: "3. bölüm" }] }, db)).sorular.secilmeyen;
    assert.deepEqual(await sorulan(), [{ belge: iki, urun: 1 }]);
    await sl.sayimiSil(kisi.asil, iki, db);
    assert.deepEqual(await sorulan(), [{ belge: iki, urun: 1, silindi: true }]);
  });

  test("kapalı şubede sayım silinmez ama silinmiş olan geri alınır: 30 gün işlemeyi sürdürür", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    await sl.sayimiSil(kisi.asil, ilk, db);
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, SUBE));
    try {
      await assert.rejects(sl.sayimiSil(kisi.asil, iki, db), /Kapalı şubede/);
      await sl.sayimiGeriAl(kisi.asil, ilk, db);
      assert.deepEqual([await silinenler(), (await belgeOku(ilk)).silindiAt], [[], null]);
    } finally {
      await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, SUBE));
    }
  });

  test("silinince toplanacak sayım tek kalıyorsa \"Sayımları topla\" çıkmaz", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    await say([[havlu, 4]], 100);
    assert.deepEqual(await st.toplanabilirYerler(db, SUBE), [null]);
    await sl.sayimiSil(kisi.asil, ilk, db);
    assert.deepEqual(await st.toplanabilirYerler(db, SUBE), []);
  });

  test("uygulanmış sayımı silmek stok hesabını değiştirmez: öbür sayımın toplaması onu yine sayar", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    await kasa.ozet();
    const onizle = () => st.toplamaOnizle(kisi.mudur, SUBE, null, { secilen: [{ belge: ilk, ad: "1. bölüm" }] }, db);
    const once = await onizle();
    await sl.sayimiSil(kisi.asil, iki, db);
    const { sorular, ...sonra } = await onizle();
    const { sorular: eskiSorular, ...onceki } = once;
    assert.deepEqual(sonra, onceki);
    assert.deepEqual(sorular.secilmeyen, eskiSorular.secilmeyen.map((x) => ({ ...x, silindi: true })));
  });

  test("silinen iptal sayımın okutmaları sonraki sayımda sorulmaz; uygulanan sayımın notu kalır", async () => {
    const [havlu, bardak, tabak] = await urunAc(3);
    kasa.oyna(null, bardak, dk(1).getTime(), 3);
    kasa.oyna(null, tabak, dk(1).getTime(), 2);
    const tabakli = await say([[tabak, 2]], 5);
    const iptal = await say([[havlu, 5], [bardak, 3]], 10, "iptal");
    const yeni = await say([[havlu, 5]], 100, "incelemede");
    const sorulan = async () => (await sy.unutulanOkutmalar(kisi.mudur, yeni, SUBE, db))?.kaynaklar.map((x) => x.id) ?? [];
    const notlar = async () => {
      const { satirlar } = await b.farkListesi(kisi.mudur, yeni, SUBE, { suzgec: "sayilmayan" }, db);
      const n = await sy.sayilmayanNotlari(kisi.mudur, yeni, SUBE, satirlar, db);
      return JSON.stringify([...n].sort((x, y) => x[0] - y[0]));
    };
    const [soruOnce, notOnce] = [await sorulan(), await notlar()];
    assert.deepEqual(soruOnce, [iptal]);
    await sl.sayimiSil(kisi.asil, iptal, db);
    assert.deepEqual(await sorulan(), []);
    assert.equal(await sy.unutulanOkutmalar(kisi.mudur, iptal, SUBE, db), null, "kendi sayfasında da sorulmaz");
    assert.equal((await notlar()).includes(`"belge":${iptal}`), false);
    await sl.sayimiGeriAl(kisi.asil, iptal, db);
    assert.deepEqual([await sorulan(), await notlar()], [soruOnce, notOnce]);
    await sl.sayimiSil(kisi.asil, tabakli, db);
    assert.equal(await notlar(), notOnce);
  });

  test("30 gün dolunca geri alınmaz ve Silinenler'de yazmaz; kaydı durur. Son gün geri alınır", async () => {
    const [havlu] = await urunAc();
    const id = await say([[havlu, 5]], 10);
    await sl.sayimiSil(kisi.asil, id, db);
    const gunOnce = (gun: number, dakika: number) => db.execute(sql`update magaza_stok_belgeleri set silindi_at = now() - make_interval(days => ${gun}) + make_interval(mins => ${dakika}) where id = ${id}`);
    await gunOnce(SILINENLER_GUN, 0);
    assert.deepEqual([await silinenler(), await listedekiler()], [[], []]);
    await red(sl.sayimiGeriAl(kisi.asil, id, db), H.silme.sureDoldu(SILINENLER_GUN));
    assert.equal((await iz()).okutmalar.length, 1, "kaydı ve okutması durur");
    await gunOnce(SILINENLER_GUN, 5);
    assert.deepEqual((await sl.silinenSayimlar(kisi.asil, SUBE, db)).map((x) => x.kalanGun), [1]);
    assert.deepEqual(await sl.sayimiGeriAl(kisi.asil, id, db), { id });
    assert.deepEqual(await listedekiler(), [id]);
  });

  test("silinen, geri çekilmiş sayımı kasa meğer uygulamış: listeye kendiliğinden döner ve geçmişe yazılır", async () => {
    const [havlu] = await urunAc();
    const id = await say([[havlu, 5]], 10, "onaylandi");
    const haber = (await kasa.uygula(id, { bildir: false })) as () => Promise<unknown>;
    await b.belgeyiGeriCek(kisi.mudur, id, "Yanlış", db);
    await sl.sayimiSil(kisi.asil, id, db);
    await haber();
    const x = await belgeOku(id);
    assert.deepEqual([x.durum, x.silindiAt, x.silenId, x.silenAdi], ["uygulandi", null, null, null]);
    assert.deepEqual([await listedekiler(), await silinenler()], [[id], []]);
    assert.ok((await gecmis()).some((g) => g.startsWith("AsilPOS: Silinen sayım geri geldi: ")), (await gecmis()).join("\n"));
  });

  test("denemenin devri de aynı: geri çekilip silinen sayımı kasa uygulamışsa listeye döner; denemede uygulanıp silinen sayım silinmiş kalır", async () => {
    const [havlu] = await urunAc();
    const uygulanan = await say([[havlu, 3]], 5);
    await db.update(s.magazaStokBelgeleri).set({ egitim: true }).where(eq(s.magazaStokBelgeleri.id, uygulanan));
    const id = await say([[havlu, 5]], 10, "onaylandi");
    await b.belgeyiGeriCek(kisi.mudur, id, "Yanlış", db);
    for (const x of [uygulanan, id]) await sl.sayimiSil(kisi.asil, x, db);
    const { gecisiIsle } = await import("../src/server/perakende/stok-devir");
    const an = new Date();
    const r = await gecisiIsle(SUBE, { neden: "deneme_bitti", kasa: "KASA-nairobi-B1", anahtar: "devir-0001", an, belgeler: [[uygulanan, an, []], [id, an, []]], duzeltmeler: [] } as unknown as Parameters<typeof gecisiIsle>[1], db);
    assert.equal(r.gercek, 2, JSON.stringify(r));
    assert.deepEqual([(await belgeOku(id)).durum, await listedekiler(), await silinenler()], ["uygulandi", [id], [uygulanan]]);
    assert.ok((await gecmis()).some((g) => g.includes(`silinen sayım kasada uygulanmış, listeye geri geldi: Sayım #${id}`)), (await gecmis()).join("\n"));
  });

  test("silinen sayım açılış sayımı olarak işaretlenmez", async () => {
    const [havlu] = await urunAc();
    const id = await say([[havlu, 5]], 10);
    assert.equal(await b.acilisIsaretlenebilir(kisi.asil, id, SUBE, db), true);
    await sl.sayimiSil(kisi.asil, id, db);
    assert.equal(await b.acilisIsaretlenebilir(kisi.asil, id, SUBE, db), false);
    await red(b.acilisOlarakIsaretle(kisi.asil, id, db), H.silme.silinmis);
    await sl.sayimiGeriAl(kisi.asil, id, db);
    await b.acilisOlarakIsaretle(kisi.asil, id, db);
  });

  test("aynı anda basılan sil ile topla: ikisinden yalnız biri olur", async () => {
    const [havlu] = await urunAc();
    for (let i = 0; i < 4; i++) {
      const ilk = await say([[havlu, 5]], 10);
      const iki = await say([[havlu, 4]], 100);
      const [t, x] = await Promise.allSettled([topla([[ilk, "1. bölüm"], [iki, "2. bölüm"]]), sl.sayimiSil(kisi.asil, ilk, db)]);
      assert.equal([t, x].filter((r) => r.status === "fulfilled").length, 1, JSON.stringify([t, x]));
      await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depo_bolumleri, magaza_stok_ozetleri restart identity cascade`);
      kasa.hareketler = [];
    }
  });
});
