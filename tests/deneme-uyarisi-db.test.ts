// Deneme sürerken stok uyarısının okuması (docs/MAGAZA-STOK.md › Deneme sürerken uyarı), gerçek Postgres'te ve kasanın kendi
// bildirimleriyle: denemede sayım sonucu, uygulama ve özet uyarıyı açar; gerçek özet ve `deneme_bitti` kapatır; seviye son
// bağlantı sorusundan (bilinmiyorsa uyarı); başka şubenin denemesi karışmaz; kasa kaydındaki kimlikle bildirim gelmişse yalnız
// o kasanınkiler sayılır, kayıttaki kimlik bildirimlerdekinden farklıysa her kasa kendi bildirimiyle değerlendirilir; stoğu kapalı mağaza ve kafe sorgusuz null.
//
// DENEME_UYARISI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/deneme-uyarisi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { devirSeviyesinde, kasaStokKey } from "../src/lib/perakende/stok-kasa";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.DENEME_UYARISI_TEST_DATABASE_URL;
const DB_NAME = `lm_deneme_uyarisi_${process.pid}`;
/** Seviye 4 kasasının uyarısı: panelin duyurusu 3'e indirilince "bekle" (duyuruyu geri almak bu dosyayı değiştirtmez) */
const KALIR = devirSeviyesinde(4) ? "kalir" : "bekle";
const KASA = "KASA-0001-deneme";
const ESKI = "KASA-0002-eski";
const YENI = "KASA-0003-yeni";
/** Kasanın şubeye bağlanırken gönderdiği kimlik; stok bildirimleri başka kimlik taşır */
const BAGLANIRKEN = "KASA-0004-baglanirken";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim"] };

type DB = import("../src/server/db").DB;

describe("deneme sürerken stok uyarısı, veritabanında", { skip: !SERVER_URL && "DENEME_UYARISI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  const gunluk: string[] = [];
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let oku: typeof import("../src/server/perakende/deneme-uyarisi").denemeUyarisiOku;
  let kasaDurumu: typeof import("../src/server/asilpos/kasa-durumu");
  let mudur: { id: number; name: string; role: "manager"; branchId: string };
  let urunId = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "deneme-uyarisi-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1" });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      { id: "nakuru", name: "Nakuru", sortOrder: 7, ...MAGAZA },
      { id: "eldoret", name: "Eldoret", sortOrder: 8, ...MAGAZA },
      { id: "thika", name: "Thika", sortOrder: 9, ...MAGAZA },
      ...["kericho", "malindi", "nyeri", "embu", "meru", "lamu"].map((id, i) => ({ id, name: id, sortOrder: 10 + i, ...MAGAZA })),
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA, features: ["barkod", "varyant"] },
    ]);
    const [m] = await db.insert(s.users).values({ name: "Wanjiru", email: "wanjiru@ornek.com", role: "manager", branchId: "nairobi", passwordHash: "x" }).returning({ id: s.users.id });
    mudur = { id: m.id, name: "Wanjiru", role: "manager", branchId: "nairobi" };
    [{ id: urunId }] = await db.insert(s.perakendeUrunler).values({ branchId: "nairobi", ad: "Tea Towel", barkod: "8680000000105", fiyat: 450_00 }).returning({ id: s.perakendeUrunler.id });
    kasa = await import("../src/server/perakende/stok-kasa");
    b = await import("../src/server/perakende/stok-belgesi");
    oku = (await import("../src/server/perakende/deneme-uyarisi")).denemeUyarisiOku;
    kasaDurumu = await import("../src/server/asilpos/kasa-durumu");
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const uyari = async (id: string, d: DB = db) => {
    const [sube] = await db.select().from(s.branches).where(eq(s.branches.id, id));
    return oku(sube, d);
  };
  let an = Date.now() - 3_600_000;
  const ozet = (egitim: boolean, neden: "gun_sonu" | "deneme_bitti" = "gun_sonu", sube = "nairobi") =>
    kasa.kasaOzetiYaz(sube, { kasa: KASA, anahtar: randomUUID(), egitim, an: new Date((an += 1000)), neden, gun: neden === "gun_sonu" ? "2026-12-20" : null, bakiyeler: neden === "gun_sonu" && sube === "nairobi" ? [[urunId, 4]] : [], disarida: 0 }, db);

  test("denemede sayılan, incelenen ve uygulanan sayım uyarıyı açar; onay bugünkü gibi", async () => {
    assert.equal(await uyari("nairobi"), null, "kasa henüz bir şey bildirmedi");
    const { id } = await b.belgeAc(mudur, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    await b.okutmalariYaz(mudur, id, { cihaz: "telefon-deneme-0001", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), barkod: "8680000000105", adet: 2, zaman: new Date().toISOString() }] }, db);
    const { surum } = await b.sayimiBitir(mudur, id, db);
    assert.equal(await uyari("nairobi"), null, "sonuç gelmeden kip bilinmez");
    await b.kasaSonucuYaz("nairobi", { belge: id, surum, kasa: KASA, egitim: true, satirlar: [[urunId, 5, -3, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    assert.equal(await uyari("nairobi"), "bekle", "onay adımı; seviye bilinmiyor");
    await kasa.noteKasaStok(db, "nairobi", 3);
    assert.equal(await uyari("nairobi"), "bekle", "seviye 3");
    const onay = await b.sayimiOnayla(mudur, id, { sayilmayanlar: "degistirme", surum }, db);
    await b.kasaUygulandiYaz("nairobi", { belge: id, surum: onay.surum, kasa: KASA, egitim: true, an: new Date(), uygulanan: [[urunId, 2]], uygulanmayan: [] }, db);
    assert.equal(await uyari("nairobi"), "bekle", "uygulanmış sayım, özet henüz yok");
    assert.equal(await uyari("mombasa"), null, "başka şubenin denemesi karışmaz");
  });

  test("seviye: eski kasa ve kapalı defter uyarır, stoğu koruyan seviyede sayım kalır; kasa geri dönerse yeniden uyarır", async () => {
    for (const [seviye, beklenen] of [[null, "bekle"], [0, "bekle"], [4, KALIR], [3, "bekle"]] as const) {
      await kasa.noteKasaStok(db, "nairobi", seviye);
      assert.equal(await uyari("nairobi"), beklenen, `seviye ${seviye}`);
    }
    await db.delete(s.integrationState).where(eq(s.integrationState.key, kasaStokKey("nairobi")));
    assert.equal(await uyari("nairobi"), "bekle", "seviye kaydı yok");
  });

  test("gerçek özet ve deneme_bitti kapatır; sonraki deneme bildirimi (yeni kasa) yeniden açar", async () => {
    await ozet(true);
    assert.equal(await uyari("nairobi"), "bekle", "deneme özeti");
    await ozet(false);
    assert.equal(await uyari("nairobi"), null, "gerçek kullanımın ilk özeti");
    await ozet(true);
    assert.equal(await uyari("nairobi"), "bekle", "yeni kasa denemede");
    await ozet(true, "deneme_bitti");
    assert.equal(await uyari("nairobi"), null, "deneme bitti");
    await ozet(true, "deneme_bitti", "mombasa");
    assert.equal(await uyari("mombasa"), null, "yalnız bitiş bildirimi");
  });

  // Aynı şubede iki kasa sunucusu: kasa kaydındaki kimlikle (asilpos.kasa:<şube>) bildirim geldiyse geçerli kasa odur
  const kaydet = (sube: string, kimlik: string | null) =>
    kasaDurumu.writeKasaKaydi(db, sube, { durum: kimlik ? "kurulu" : "bos", kimlik, surum: null, at: new Date().toISOString(), by: "deneme", yol: kimlik ? "kod" : "serbest" });
  const ozetOf = (sube: string, kimlik: string, egitim: boolean, neden: "gun_sonu" | "deneme_bitti" = "gun_sonu") =>
    kasa.kasaOzetiYaz(sube, { kasa: kimlik, anahtar: randomUUID(), egitim, an: new Date((an += 1000)), neden, gun: neden === "gun_sonu" ? "2026-12-20" : null, bakiyeler: [], disarida: 0 }, db);
  /** Kasanın deneme kipinde uyguladığı (ya da yalnız farkını hesapladığı) sayım */
  const denemedeSay = async (sube: string, kimlik: string, uygula = true) => {
    const [m] = await db.insert(s.users).values({ name: "Achieng", email: `${sube}-${randomUUID()}@ornek.com`, role: "manager", branchId: sube, passwordHash: "x" }).returning({ id: s.users.id });
    const kisi = { id: m.id, name: "Achieng", role: "manager" as const, branchId: sube };
    const barkod = "8680000000204";
    await db.insert(s.perakendeUrunler).values({ branchId: sube, ad: "Bath Towel", barkod, fiyat: 900_00 }).onConflictDoNothing();
    const [u] = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, sube));
    const { id } = await b.belgeAc(kisi, sube, { tur: "sayim", kapsam: "tam" }, db);
    await b.okutmalariYaz(kisi, id, { cihaz: "telefon-deneme-0002", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), barkod, adet: 2, zaman: new Date().toISOString() }] }, db);
    const { surum } = await b.sayimiBitir(kisi, id, db);
    await b.kasaSonucuYaz(sube, { belge: id, surum, kasa: kimlik, egitim: true, satirlar: [[u.id, 5, -3, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    if (!uygula) return;
    const onay = await b.sayimiOnayla(kisi, id, { sayilmayanlar: "degistirme", surum }, db);
    await b.kasaUygulandiYaz(sube, { belge: id, surum: onay.surum, kasa: kimlik, egitim: true, an: new Date(), uygulanan: [[u.id, 2]], uygulanmayan: [] }, db);
  };

  test("iki kasa, geçerli kasa denemede: öteki kasanın gerçek gün sonu uyarıyı kaldırmaz, denemeyi geçerli kasa bitirir", async () => {
    await kaydet("nakuru", YENI);
    await kasa.noteKasaStok(db, "nakuru", 3);
    await ozetOf("nakuru", ESKI, false);
    assert.equal(await uyari("nakuru"), null, "geçerli kasa henüz bir şey bildirmedi");
    await denemedeSay("nakuru", YENI);
    await ozetOf("nakuru", YENI, true);
    assert.equal(await uyari("nakuru"), "bekle", "geçerli kasa denemede");
    for (const gun of [1, 2]) {
      await ozetOf("nakuru", ESKI, false);
      assert.equal(await uyari("nakuru"), "bekle", `öteki kasa ${gun}. kez gün kapattı`);
    }
    await ozetOf("nakuru", ESKI, true, "deneme_bitti");
    assert.equal(await uyari("nakuru"), "bekle", "öteki kasanın denemesi bitti");
    await ozetOf("nakuru", YENI, true, "deneme_bitti");
    assert.equal(await uyari("nakuru"), null, "geçerli kasa denemeyi bitirdi");
    await ozetOf("nakuru", ESKI, false);
    assert.equal(await uyari("nakuru"), null, "bitiş, öteki kasanın gün sonundan sonra da geçerli");
  });

  test("iki kasa, geçerli kasa gerçek satışta: öteki kasanın denemesi uyarı açmaz", async () => {
    await kaydet("eldoret", YENI);
    await kasa.noteKasaStok(db, "eldoret", 3);
    await denemedeSay("eldoret", YENI);
    await ozetOf("eldoret", YENI, true);
    assert.equal(await uyari("eldoret"), "bekle");
    // Bitiş bildiriminin yerine geçen gerçek özet denemeyi kapatır; öteki kasanın gerçek özeti onun yerine yazılsa da
    await ozetOf("eldoret", YENI, false);
    assert.equal(await uyari("eldoret"), null, "gerçek kullanımın ilk özeti");
    await ozetOf("eldoret", ESKI, false);
    assert.equal(await uyari("eldoret"), null, "öteki kasanın gerçek özeti");
    await ozetOf("eldoret", YENI, false);
    await ozetOf("eldoret", ESKI, true);
    assert.equal(await uyari("eldoret"), null, "öteki kasanın deneme özeti");
    await denemedeSay("eldoret", ESKI);
    assert.equal(await uyari("eldoret"), null, "öteki kasanın denemede uyguladığı sayım");
  });

  test("serbest bırakılan kasa ve yerine gelen: kimlik yokken bütün bildirimler, yeni kasa bildirince yalnız onunkiler", async () => {
    await kaydet("thika", ESKI);
    await denemedeSay("thika", ESKI);
    assert.equal(await uyari("thika"), "bekle");
    await kaydet("thika", null);
    assert.equal(await uyari("thika"), "bekle", "kayıtta kimlik yok: son bildirim geçer");
    await kaydet("thika", YENI);
    assert.equal(await uyari("thika"), "bekle", "kayıttaki kimlikle bildirim yok: son bildirim geçer");
    await ozetOf("thika", YENI, true);
    assert.equal(await uyari("thika"), "bekle", "yeni kasa denemede");
    await ozetOf("thika", YENI, false);
    assert.equal(await uyari("thika"), null, "yeni kasa gerçek satışta");
  });

  test("tek kasa, bildirimlerin kimliği kayıttakinden farklı: denemede uyarır; ilk gerçek özet ve deneme_bitti kaldırır", async () => {
    for (const [sube, bitis] of [["kericho", "gercek"], ["malindi", "deneme_bitti"]] as const) {
      await kaydet(sube, BAGLANIRKEN);
      await kasa.noteKasaStok(db, sube, 3);
      assert.equal(await uyari(sube), null, `${sube}: kasa henüz bildirmedi`);
      await denemedeSay(sube, KASA);
      assert.equal(await uyari(sube), "bekle", `${sube}: denemede uygulanan sayım`);
      await ozetOf(sube, KASA, true);
      assert.equal(await uyari(sube), "bekle", `${sube}: deneme özeti`);
      // Kasa şubeye yeni kimliğiyle yeniden bağlanır; stok bildirimlerinin kimliği değişmez
      await kaydet(sube, YENI);
      assert.equal(await uyari(sube), "bekle", `${sube}: kayıt yenilendi, deneme sürüyor`);
      await (bitis === "gercek" ? ozetOf(sube, KASA, false) : ozetOf(sube, KASA, true, "deneme_bitti"));
      assert.equal(await uyari(sube), null, `${sube}: ${bitis}`);
    }
  });

  test("denemede uygulanan mal kabul tek kanıtken de uyarır (belgenin notu); kimlik kayıttakinden farklı", async () => {
    await kaydet("nyeri", BAGLANIRKEN);
    await db.insert(s.magazaStokBelgeleri).values({ branchId: "nyeri", tur: "mal_kabul", durum: "uygulandi", surum: 1, kaynakTur: "duzeltme", egitim: true, kasaKimligi: KASA, uygulandiAt: new Date() });
    assert.equal(await uyari("nyeri"), "bekle");
  });

  test("iki kasa, ikisinin kimliği de kayıttakinden farklı: denemedeki kasanın uyarısını öteki kasanın gün sonu kaldırmaz", async () => {
    await kaydet("embu", BAGLANIRKEN);
    await kasa.noteKasaStok(db, "embu", 3);
    await ozetOf("embu", ESKI, false);
    assert.equal(await uyari("embu"), null, "yalnız gerçek satış yapan kasa bildirdi");
    await denemedeSay("embu", YENI);
    await ozetOf("embu", ESKI, false);
    assert.equal(await uyari("embu"), "bekle", "öteki kasa gün kapattı");
    await ozetOf("embu", YENI, true);
    await ozetOf("embu", ESKI, false);
    assert.equal(await uyari("embu"), "bekle", "öteki kasanın gerçek özeti deneme özetini sildi, denemedeki sayım durur");
    await ozetOf("embu", YENI, true, "deneme_bitti");
    assert.equal(await uyari("embu"), null, "denemedeki kasa bitirdi");
    await ozetOf("embu", ESKI, false);
    assert.equal(await uyari("embu"), null);
  });

  test("denemedeyken değiştirilen kasa: yeni kasa bağlanıp gerçek satışa geçince eskisinin denemesi uyarı bırakmaz", async () => {
    await kaydet("meru", BAGLANIRKEN);
    await denemedeSay("meru", ESKI);
    await kaydet("meru", null);
    await kaydet("meru", "KASA-0005-baglanirken");
    assert.equal(await uyari("meru"), "bekle", "yeni kasa henüz bildirmedi");
    await ozetOf("meru", YENI, false);
    assert.equal(await uyari("meru"), null, "yeni kasa gerçek satışta");
  });

  test("serbest bırakmanın kimliğini sildiği belge de kanıttır: kasa aynı kimlikle yeniden bağlansa da", async () => {
    await kaydet("lamu", KASA);
    await ozetOf("lamu", KASA, false);
    assert.equal(await uyari("lamu"), null);
    await denemedeSay("lamu", KASA, false);
    assert.equal(await uyari("lamu"), "bekle", "denemede hesaplanan sayım");
    assert.equal(await db.transaction((tx) => b.kasaSahipliginiBirak(tx, "lamu")), 1);
    await kaydet("lamu", null);
    await kaydet("lamu", KASA);
    assert.equal(await uyari("lamu"), "bekle", "belge artık kimliksiz");
    await ozetOf("lamu", KASA, false);
    assert.equal(await uyari("lamu"), null, "sonraki gerçek özet");
  });

  test("stoğu kapalı mağaza ve kafe: sorgusuz null", async () => {
    gunluk.length = 0;
    for (const id of ["kisumu", "tuzla", "marina"]) assert.equal(await uyari(id, gunlukluDb), null, id);
    assert.deepEqual(gunluk, []);
    await uyari("nairobi", gunlukluDb);
    assert.ok(gunluk.length > 0, "günlük sorguyu görüyor");
  });
});
