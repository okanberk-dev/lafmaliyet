// Mağaza stok belgesinin korumaları, gerçek Postgres'te (docs/MAGAZA-STOK.md):
// - yazılmayan okutmalar: belge kapandıktan sonra gelen okutma belgeye girmez, ama barkodu, ürünü, adedi ve cihazıyla kayda
//   geçer; yetkili belgede görür, personelin yanıtında yok; yinelenen gönderim artırmaz; belgenin satırları, toplamı ve
//   sürümü değişmez; kayıt kasaya gitmez; kişi adı tutmaz;
// - eski bakiye yenisini ezmez: kasanın "uygulandı" bildirimleri ters sırayla gelirse ürünün ve (depo, ürün) çiftinin yeni
//   bakiyesi kalır. Kıyaslanan an bakiyenin kasada okunduğu andır: ikisini de kasa yazar ve panelin saatine kendisi çevirir
//   (ürünü son yazan bildirimin anı, yoksa özetin anı). Eşit an, bozuk ya da çok ileri an ve anı bilinmeyen kayıt eskisi gibi
//   yazılır; yinelenen bildirim (aynı anahtar) hiçbir şey yazmaz; bildirim bu yüzden hiçbir durumda reddedilmez;
// - transferin kaynak uyarısı: yetkili bütün ürünleri görür; personelin yanıtında yalnız "kaynağa bak" vardır, ürün, sayı ve
//   miktar yoktur, ürün sayısıyla değişmez; sayımı süren ürün için o da gelmez;
// - geri çekilen transferin düzeltmesi ters yönde transferdir (sayım ya da stok çıkışı değil).
//
// STOK_KORUMA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-belgesi-korumalari-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { BELGE_KAPALI } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.STOK_KORUMA_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_koruma_${process.pid}`;

const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const };
const OZELLIKLER = ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"];
const KASA = "KASA-0001-koruma";

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("mağaza stok belgesinin korumaları, veritabanında", { skip: !SERVER_URL && "STOK_KORUMA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  const kisi = {} as Record<"ana" | "mudur" | "personel", Kisi>;
  const urun = { bej: 0, gri: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-korumalari-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA, features: OZELLIKLER },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA, features: OZELLIKLER },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    kasa = await import("../src/server/perakende/stok-kasa");
    urun.bej = await yeniUrun("Duvet Cover Beige", "8680000000013");
    urun.gri = await yeniUrun("Duvet Cover Grey", "8680000000020");
    await db.execute(sql`insert into integration_state (key, value) values ('pos_kasa_stok:nairobi', ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const yeniUrun = async (ad: string, barkod: string) => (await k.urunOlustur(kisi.ana, "nairobi", { ad, barkod, kategoriYolu: "Bedroom", fiyat: 1_000_00 })).urun.id;
  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const simdi = () => new Date().toISOString();
  const olay = (x: { barkod?: string; urunId?: number; adet?: number; geriAlinan?: string }) => ({ id: randomUUID(), zaman: simdi(), adet: 1, ...x });
  const gonder = (belgeId: number, olaylar: ReturnType<typeof olay>[], cihaz = "telefon-otieno-1", kim = kisi.personel) =>
    b.okutmalariYaz(kim, belgeId, { cihaz, cihazAdi: "TC21", gonderim: simdi(), olaylar }, db);
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const gecmis = (action: string) => db.select().from(s.activityLog).where(and(eq(s.activityLog.action, action), eq(s.activityLog.branchId, "nairobi"))).orderBy(desc(s.activityLog.id));

  // ---------------------------------------------------------------- Yazılmayan okutmalar

  test("onaydan sonra gelen okutma barkodu, ürünü, adedi ve cihazıyla kayda geçer; belge değişmez, yetkili görür", async () => {
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" }, db);
    const ilk = olay({ barkod: "8680000000013", adet: 3 });
    await gonder(mk.id, [ilk]);
    await b.belgeyiTamamla(kisi.mudur, mk.id, db);
    const once = await belgeOku(mk.id);
    const onceDetay = JSON.stringify(await b.belgeGetir(kisi.personel, mk.id, db));
    assert.deepEqual(await b.yazilmayanOkutmalar(kisi.mudur, mk.id, "nairobi", db), []);

    const gec = [olay({ barkod: "8680000000013" }), olay({ barkod: "8680000000020", adet: 4 }), olay({ barkod: "8680000000013", adet: 2 }), olay({ barkod: "5550001112223" }), olay({ urunId: urun.gri })];
    await red(gonder(mk.id, gec), BELGE_KAPALI);
    // Yanıtı kaybolan gönderim yeniden gelir: artmaz
    await red(gonder(mk.id, gec), BELGE_KAPALI);
    // Başka telefon ayrı durur; belgeye yazılmış okutmanın geri alınması da kayda geçer (eksi)
    await red(gonder(mk.id, [olay({ barkod: "8680000000013", adet: -3, geriAlinan: ilk.id })], "telefon-baska-2222"), BELGE_KAPALI);

    const liste = await b.yazilmayanOkutmalar(kisi.mudur, mk.id, "nairobi", db);
    assert.deepEqual(
      liste.map((c) => ({ cihaz: c.cihaz, cihazAdi: c.cihazAdi, satirlar: c.satirlar })),
      [
        {
          cihaz: "telefon-otieno-1",
          cihazAdi: "TC21",
          satirlar: [
            { barkod: "8680000000013", ad: "Duvet Cover Beige", adet: 3 },
            { barkod: "8680000000020", ad: "Duvet Cover Grey", adet: 5 },
            { barkod: "5550001112223", ad: null, adet: 1 },
          ],
        },
        { cihaz: "telefon-baska-2222", cihazAdi: "TC21", satirlar: [{ barkod: "8680000000013", ad: "Duvet Cover Beige", adet: -3 }] },
      ],
    );
    // Belge, satırları, toplamı ve sürümü aynı; personelin yanıtı bayt bayt aynı
    const sonra = await belgeOku(mk.id);
    assert.deepEqual({ ...sonra, kasaBildirimleri: null }, { ...once, kasaBildirimleri: null });
    assert.equal(JSON.stringify(await b.belgeGetir(kisi.personel, mk.id, db)).replace(/"sonTemas":"[^"]*"/g, ""), onceDetay.replace(/"sonTemas":"[^"]*"/g, ""));
    // Kayıtta kişi adı yok; işlem geçmişinin satırı bugünkü gibi
    assert.doesNotMatch(JSON.stringify(sonra.kasaBildirimleri), /Otieno|Wanjiru/);
    assert.deepEqual((await gecmis("Kapalı stok belgesine okutma geldi")).map((x) => x.detail), [`Mal kabul #${mk.id} (onaylandı), cihaz TC21: okutma yazılmadı, barkodları ve adetleri belgenin sayfasında`]);
    // Kasaya giden belgede kayıt yok
    assert.match(JSON.stringify(await kasa.belgeListesi("nairobi", KASA, null, db, 4)), /8680000000013|"belgeler"/);
    assert.doesNotMatch(JSON.stringify(await kasa.belgeListesi("nairobi", KASA, null, db, 4)), /yazilmayan|5550001112223/);

    await red(b.yazilmayanOkutmalar(kisi.personel, mk.id, "nairobi", db), b.STOK_ONAY_YOK);
    await red(b.yazilmayanOkutmalar(kisi.ana, mk.id, "mombasa", db), "Belge bulunamadı");
    // Geri çekilen belgede kayıt durur; birbirini götüren okutma ve geri alması gösterilmez
    await b.belgeyiGeriCek(kisi.mudur, mk.id, "Yanlış girildi", db);
    const yanlis = olay({ barkod: "7770001112223" });
    await red(gonder(mk.id, [yanlis, olay({ barkod: "7770001112223", adet: -1, geriAlinan: yanlis.id })]), BELGE_KAPALI);
    const son = await b.yazilmayanOkutmalar(kisi.mudur, mk.id, "nairobi", db);
    assert.deepEqual(son.map((c) => c.satirlar.length), [3, 1]);
  });

  test("yazılmayan okutma: açık belgede kayıt oluşmaz; kasanın bildirimi kaydı silmez", async () => {
    const c = await b.belgeAc(kisi.personel, "nairobi", { tur: "cikis", neden: "hasar" }, db);
    await gonder(c.id, [olay({ barkod: "8680000000020" })]);
    assert.deepEqual((await belgeOku(c.id)).kasaBildirimleri, {});
    const t = await b.belgeyiTamamla(kisi.mudur, c.id, db);
    await red(gonder(c.id, [olay({ barkod: "8680000000013" })]), BELGE_KAPALI);
    await b.kasaUygulandiYaz("nairobi", { belge: c.id, surum: t.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [[urun.gri, 1]], uygulanmayan: [], anahtar: "koruma-uygulandi-1" }, db);
    await red(gonder(c.id, [olay({ barkod: "8680000000013", adet: 2 })]), BELGE_KAPALI);
    assert.deepEqual((await b.yazilmayanOkutmalar(kisi.mudur, c.id, "nairobi", db)).map((x) => x.satirlar), [[{ barkod: "8680000000013", ad: "Duvet Cover Beige", adet: 3 }]]);
    assert.equal((await belgeOku(c.id)).kasaBildirimleri.uygulandi.anahtar, "koruma-uygulandi-1");
  });

  const kart = async (id: number) => (await b.yazilmayanOkutmalar(kisi.mudur, id, "nairobi", db)).map((c) => ({ cihaz: c.cihaz, satirlar: c.satirlar.map((x) => [x.barkod, x.adet]) }));
  const TEL = "telefon-otieno-1";
  const kapaliKabul = async (okutmalar: ReturnType<typeof olay>[] = [olay({ barkod: "8680000000020" })]) => {
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" }, db);
    await gonder(mk.id, okutmalar);
    await b.belgeyiTamamla(kisi.mudur, mk.id, db);
    return mk.id;
  };
  const duzeltme = (olayId: string, yeniAdet: number) => ({ olayId, yeniAdet, geriAlmaId: randomUUID(), yeniOlayId: yeniAdet > 0 ? randomUUID() : null, cihaz: TEL, cihazAdi: "TC21", zaman: simdi(), gonderim: simdi() });

  test("kapanmış belgede adet düzeltmesi: okutması da yazılmamışsa kart düzeltilen adedi gösterir, tekrarı değiştirmez", async () => {
    const id = await kapaliKabul();
    const ilk = olay({ barkod: "8680000000013" });
    await red(gonder(id, [ilk]), BELGE_KAPALI);
    const elli = duzeltme(ilk.id, 50);
    for (let i = 0; i < 2; i++) {
      await red(b.adetDuzelt(kisi.personel, id, elli, db), BELGE_KAPALI);
      assert.deepEqual(await kart(id), [{ cihaz: TEL, satirlar: [["8680000000013", 50]] }]);
    }
    // Düzeltilen okutma yeniden düzeltilir, sonra sıfırlanır: kartta hayalet adet kalmaz
    const on = duzeltme(elli.yeniOlayId!, 12);
    await red(b.adetDuzelt(kisi.personel, id, on, db), BELGE_KAPALI);
    assert.deepEqual(await kart(id), [{ cihaz: TEL, satirlar: [["8680000000013", 12]] }]);
    const sifir = duzeltme(on.yeniOlayId!, 0);
    for (let i = 0; i < 2; i++) await red(b.adetDuzelt(kisi.personel, id, sifir, db), BELGE_KAPALI);
    assert.deepEqual(await kart(id), []);
    // Hiç bilinmeyen okutmanın düzeltmesi: neden yine belgenin kapalı olması, açık belgede bulunamaması
    await red(b.adetDuzelt(kisi.personel, id, duzeltme(randomUUID(), 5), db), BELGE_KAPALI);
    assert.deepEqual(await kart(id), []);
    const acik = await b.belgeAc(kisi.personel, "nairobi", { tur: "cikis", neden: "hasar" }, db);
    await red(b.adetDuzelt(kisi.personel, acik.id, duzeltme(ilk.id, 5), db), "Geri alınan okutma bu belgede yok");
    await b.belgeyiIptalEt(kisi.mudur, acik.id, "Test bitti", db);
  });

  test("yazılmayan geri alma ve düzeltme açık belgenin kurallarına uyar: bir okutma bir kez geri alınır, bir kez düzeltilir", async () => {
    const a = olay({ barkod: "8680000000013", adet: 4 });
    const bes = olay({ barkod: "8680000000020", adet: 5 });
    const id = await kapaliKabul([a, bes, olay({ barkod: "8680000000013", adet: -4, geriAlinan: a.id })]);
    // Belge açıkken geri alınmış okutmanın ikinci geri alması, yazılmayan gerçek okutmayı örtmez
    await red(gonder(id, [olay({ barkod: "8680000000013", adet: 4 })]), BELGE_KAPALI);
    await red(gonder(id, [olay({ barkod: "8680000000013", adet: -4, geriAlinan: a.id })]), BELGE_KAPALI);
    assert.deepEqual(await kart(id), [{ cihaz: TEL, satirlar: [["8680000000013", 4]] }]);
    // Aynı okutmanın iki düzeltmesinden yalnız ilki; tutmayan ve asılı bilinmeyen geri alma da sayılmaz
    await red(b.adetDuzelt(kisi.personel, id, duzeltme(bes.id, 7), db), BELGE_KAPALI);
    await red(b.adetDuzelt(kisi.personel, id, duzeltme(bes.id, 7), db), BELGE_KAPALI);
    await red(gonder(id, [olay({ barkod: "8680000000020", adet: -5, geriAlinan: bes.id }), olay({ barkod: "8680000000020", adet: -9, geriAlinan: randomUUID() })]), BELGE_KAPALI);
    assert.deepEqual(await kart(id), [{ cihaz: TEL, satirlar: [["8680000000013", 4], ["8680000000020", 2]] }]);
  });

  test("yazılmayan okutma sonradan belgeye girerse kayıttan düşer; kayıttaki okutmanın geri alması açık belgede de işlenir", async () => {
    const c = await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    await gonder(c.id, [olay({ barkod: "8680000000013", adet: 10 })]);
    const bit = await b.sayimiBitir(kisi.personel, c.id, db);
    await b.kasaSonucuYaz("nairobi", { belge: c.id, surum: bit.surum, kasa: KASA, egitim: false, satirlar: [[urun.bej, 10, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    const onay = await b.sayimiOnayla(kisi.mudur, c.id, { sayilmayanlar: "degistirme" }, db);
    const yedi = olay({ barkod: "8680000000013", adet: 7 });
    const kalan = olay({ barkod: "8680000000020", adet: 2 });
    await red(gonder(c.id, [yedi, kalan]), BELGE_KAPALI);
    assert.deepEqual(await kart(c.id), [{ cihaz: TEL, satirlar: [["8680000000013", 7], ["8680000000020", 2]] }]);
    await b.kasaDurumuYaz("nairobi", { belge: c.id, surum: onay.surum, kasa: KASA, neden: "yeniden_hesap" }, db);
    // Yanıtı kaybolan gönderim yeniden gelir, bu kez belgeye girer
    assert.equal((await gonder(c.id, [yedi])).yazilan, 1);
    assert.deepEqual(await kart(c.id), [{ cihaz: TEL, satirlar: [["8680000000020", 2]] }]);
    assert.equal((await gonder(c.id, [yedi])).yinelenen, 1);
    assert.deepEqual(await kart(c.id), [{ cihaz: TEL, satirlar: [["8680000000020", 2]] }]);
    const g = await gonder(c.id, [olay({ barkod: "8680000000020", adet: -2, geriAlinan: kalan.id })]);
    assert.deepEqual(g.reddedilen.map((x) => x.neden), ["geri_alinan_yok"]);
    assert.deepEqual(await kart(c.id), []);
    // Belgeye giren son okutmayla kayıt bütünüyle kalkar
    assert.equal((await gonder(c.id, [kalan])).yazilan, 1);
    assert.deepEqual(await kart(c.id), [{ cihaz: TEL, satirlar: [["8680000000020", -2]] }], "geri alması yazılmadı");
    await b.belgeyiIptalEt(kisi.mudur, c.id, "Test bitti", db);
  });

  test("yazılmayan düzeltme: sayım yeniden açılınca aynı düzeltme ya da düz geri alma belgeye girerse kartta bir şey kalmaz", async () => {
    for (const sonraki of ["düzeltme", "geri alma"] as const) {
      const c = await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
      const bir = olay({ barkod: "8680000000013" });
      await gonder(c.id, [bir]);
      const bit = await b.sayimiBitir(kisi.personel, c.id, db);
      await b.kasaSonucuYaz("nairobi", { belge: c.id, surum: bit.surum, kasa: KASA, egitim: false, satirlar: [[urun.bej, 1, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
      const onay = await b.sayimiOnayla(kisi.mudur, c.id, { sayilmayanlar: "degistirme" }, db);
      const elli = duzeltme(bir.id, 50);
      await red(b.adetDuzelt(kisi.personel, c.id, elli, db), BELGE_KAPALI);
      assert.deepEqual(await kart(c.id), [{ cihaz: TEL, satirlar: [["8680000000013", 49]] }]);
      // Yazılmayan yeni adet de düzeltildi: ona bağlı olan da birlikte kalkar
      if (sonraki === "geri alma") await red(b.adetDuzelt(kisi.personel, c.id, duzeltme(elli.yeniOlayId!, 12), db), BELGE_KAPALI);
      await b.kasaDurumuYaz("nairobi", { belge: c.id, surum: onay.surum, kasa: KASA, neden: "yeniden_hesap" }, db);
      if (sonraki === "düzeltme") await b.adetDuzelt(kisi.personel, c.id, duzeltme(bir.id, 50), db);
      else assert.equal((await gonder(c.id, [olay({ barkod: "8680000000013", adet: -1, geriAlinan: bir.id })])).yazilan, 1);
      const [t] = await db.select({ adet: sql<number>`sum(${s.magazaStokOkutmalari.adet})::int` }).from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, c.id));
      assert.equal(t.adet, sonraki === "düzeltme" ? 50 : 0, sonraki);
      assert.deepEqual(await kart(c.id), [], sonraki);
      assert.ok(!("yazilmayan" in (await belgeOku(c.id)).kasaBildirimleri), "boş kayıt kalmaz");
      await b.belgeyiIptalEt(kisi.mudur, c.id, "Test bitti", db);
    }
  });

  test("yeniden açılan sayımda da yetkili yazılmayan okutmaları görür: listedeki işaretin sayfada karşılığı vardır", async () => {
    const c = await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    await gonder(c.id, [olay({ barkod: "8680000000013" })]);
    const bit = await b.sayimiBitir(kisi.personel, c.id, db);
    await b.kasaSonucuYaz("nairobi", { belge: c.id, surum: bit.surum, kasa: KASA, egitim: false, satirlar: [[urun.bej, 1, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    const onay = await b.sayimiOnayla(kisi.mudur, c.id, { sayilmayanlar: "degistirme" }, db);
    await red(gonder(c.id, [olay({ barkod: "8680000000020", adet: 7 })]), BELGE_KAPALI);
    await b.kasaDurumuYaz("nairobi", { belge: c.id, surum: onay.surum, kasa: KASA, neden: "yeniden_hesap" }, db);
    assert.equal((await b.saymayaDevam(kisi.mudur, c.id, db)).durum, "sayiliyor");
    const satir = (await b.belgeleriListele(kisi.mudur, "nairobi", { tur: "sayim" }, db)).belgeler.find((x) => x.id === c.id);
    assert.equal(satir?.yazilmayanVar, true);
    assert.deepEqual(await kart(c.id), [{ cihaz: TEL, satirlar: [["8680000000020", 7]] }]);
    await red(b.yazilmayanOkutmalar(kisi.personel, c.id, "nairobi", db), b.STOK_ONAY_YOK);
    // Sayılıyor dalı okutma ekranıyla erken döner: kart orada da çizilir, yalnız yetkiliye okunur
    const sayfa = readFileSync("src/app/panel/magaza/sayim/[id]/page.tsx", "utf8");
    const sayilirken = sayfa.slice(sayfa.indexOf('if (belge.durum === "sayiliyor"'), sayfa.indexOf("// Bitmiş sayım"));
    assert.match(sayilirken, /<YazilmayanOkutmalar /);
    assert.match(sayilirken, /beklenenGorur\(k\.me\.role\) \? yazilmayanOkutmalar\(/);
    await b.belgeyiIptalEt(kisi.mudur, c.id, "Test bitti", db);
  });

  test("yetkili kayda yönlendirilir: işlem geçmişi ve belge listesi; personelin listesinde iz yok", async () => {
    const id = await kapaliKabul();
    await red(gonder(id, [olay({ barkod: "8680000000013" })]), BELGE_KAPALI);
    assert.equal((await gecmis("Kapalı stok belgesine okutma geldi"))[0].detail, `Mal kabul #${id} (onaylandı), cihaz TC21: okutma yazılmadı, barkodları ve adetleri belgenin sayfasında`);
    const satir = async (kim: Kisi) => (await b.belgeleriListele(kim, "nairobi", { tur: "mal_kabul" }, db)).belgeler;
    assert.deepEqual((await satir(kisi.mudur)).filter((x) => x.id === id).map((x) => x.yazilmayanVar), [true]);
    assert.ok((await satir(kisi.personel)).every((x) => !("yazilmayanVar" in x)));
  });

  test("kasanın gönderimi tam parçaysa kart kasanın denetim kaydına yönlendirir", async () => {
    const id = await kapaliKabul();
    const yolla = (n: number) =>
      assert.rejects(b.kasaOkutmalariYaz("nairobi", { belge: id, kasa: KASA, gonderim: { cihaz: `kasa:${KASA}`, cihazAdi: null, gonderim: simdi(), olaylar: Array.from({ length: n }, () => olay({ barkod: "8680000000013" })) }, kisiler: new Map() }, db));
    await yolla(99);
    assert.deepEqual((await b.yazilmayanOkutmalar(kisi.mudur, id, "nairobi", db)).map((c) => c.devamiOlabilir), [false]);
    await yolla(100);
    const [c] = await b.yazilmayanOkutmalar(kisi.mudur, id, "nairobi", db);
    assert.deepEqual([c.devamiOlabilir, c.satirlar[0].adet], [true, 199]);
  });

  // ---------------------------------------------------------------- Eski bakiye yenisini ezmez

  const DAKIKA = 60_000;
  let depo = 0;
  const depoAc = async () => (depo ||= (await db.insert(s.magazaDepolari).values({ branchId: "nairobi", ad: "Arka depo" }).returning({ id: s.magazaDepolari.id }))[0].id);
  const ozetYaz = async (an: Date, bakiyeler: [number, number][], depoBakiyeleri: [number, number, number][] | undefined, egitim = false) =>
    kasa.kasaOzetiYaz("nairobi", { kasa: KASA, anahtar: `ozet-${randomUUID()}`, egitim, an, neden: "belge", gun: null, bakiyeler, depoBakiyeleri, disarida: 0 }, db);
  const ozetOku = async () => {
    const o = await kasa.stokOzeti("nairobi", db);
    return { bakiyeler: o.gercek?.bakiyeler, depoBakiyeleri: o.gercek?.depoBakiyeleri };
  };
  /** Tamamlanmış yeni bir mal kabulün "uygulandı" bildirimi */
  const uygulandi = async (an: Date, bakiyeler: [number, number][], depoBakiyeleri?: [number, number, number][], egitim = false, anahtar = `uygulandi-${randomUUID()}`) => {
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" }, db);
    await gonder(mk.id, [olay({ urunId: urun.bej })]);
    const t = await b.belgeyiTamamla(kisi.mudur, mk.id, db);
    const g = { belge: mk.id, surum: t.surum, kasa: KASA, egitim, an, uygulanan: [[urun.bej, 1]] as [number, number][], uygulanmayan: [], bakiyeler, depoBakiyeleri, anahtar };
    const r = await b.kasaUygulandiYaz("nairobi", g, db);
    assert.equal((await belgeOku(mk.id)).durum, "uygulandi", "bildirim her durumda yazılır");
    return { g, r };
  };

  test("iki bakiye ters sırayla gelir: ürün ve depo başına yenisi kalır; eşit an bugünkü gibi yazılır; yinelenen bildirim yazmaz", async () => {
    const d = await depoAc();
    const t0 = Date.now() - 60 * DAKIKA;
    const t = (dk: number) => new Date(t0 + dk * DAKIKA);
    await ozetYaz(t(0), [[urun.bej, 5], [urun.gri, 2]], [[d, urun.bej, 1]]);
    const yeni = await uygulandi(t(20), [[urun.bej, 9]], [[d, urun.bej, 4]]);
    // Daha önce uygulanmış belgenin bildirimi sonra gelir: bej'i eskiye döndürmez, yalnız kendi ürünü yazılır
    const gec = await uygulandi(t(10), [[urun.bej, 7], [urun.gri, 3]], [[d, urun.bej, 2], [d, urun.gri, 1]]);
    assert.deepEqual(gec.r, { tekrar: false });
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 9], [urun.gri, 3]], depoBakiyeleri: [[d, urun.bej, 4], [d, urun.gri, 1]] });
    // Özetten de eski bildirim: özet onu zaten içeriyor
    await uygulandi(t(-5), [[urun.bej, 1], [urun.gri, 1]], [[d, urun.gri, 8]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 9], [urun.gri, 3]], depoBakiyeleri: [[d, urun.bej, 4], [d, urun.gri, 1]] });
    // Eşit an: son gelen yazılır
    await uygulandi(t(20), [[urun.bej, 11]], [[d, urun.bej, 6]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 11], [urun.gri, 3]], depoBakiyeleri: [[d, urun.bej, 6], [d, urun.gri, 1]] });
    // Yinelenen bildirim: aynı anahtarla yeniden gelen eski gönderim
    assert.deepEqual(await b.kasaUygulandiYaz("nairobi", yeni.g, db), { tekrar: true });
    assert.deepEqual((await ozetOku()).bakiyeler, [[urun.bej, 11], [urun.gri, 3]]);
  });

  test("depoda sıfıra inen ürünü eski bildirim geri getirmez; yeni özet anları sıfırlar ve kendi anıyla kıyaslanır", async () => {
    const d = await depoAc();
    const t0 = Date.now() - 50 * DAKIKA;
    const t = (dk: number) => new Date(t0 + dk * DAKIKA);
    await ozetYaz(t(0), [[urun.bej, 5]], [[d, urun.bej, 3]]);
    await uygulandi(t(10), [[urun.bej, 5]], [[d, urun.bej, 0]]);
    await uygulandi(t(5), [[urun.bej, 6]], [[d, urun.bej, 4]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 5]], depoBakiyeleri: [] });
    // Özette olmayan depo çifti özetin anında sıfırdır: özetten eski bildirim onu da geri getirmez
    await uygulandi(t(-1), [], [[d, urun.gri, 4]]);
    assert.deepEqual((await ozetOku()).depoBakiyeleri, []);
    await ozetYaz(t(20), [[urun.bej, 8]], [[d, urun.bej, 2]]);
    await uygulandi(t(15), [[urun.bej, 1]], [[d, urun.bej, 1]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 8]], depoBakiyeleri: [[d, urun.bej, 2]] });
    await uygulandi(t(21), [[urun.bej, 10]], [[d, urun.bej, 3]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 10]], depoBakiyeleri: [[d, urun.bej, 3]] });
  });

  test("saat: çok ileri an yazılır ama sonrakini durdurmaz; deneme ayrı; saklanan anlar bozuksa bildirim yine işlenir", async () => {
    const t0 = Date.now() - 20 * DAKIKA;
    const t = (dk: number) => new Date(t0 + dk * DAKIKA);
    await ozetYaz(t(0), [[urun.bej, 5]], undefined);
    // Panelin saatinden günlerce ileri an: bugünkü gibi yazılır, anı saklanmaz; ardından gelen doğru saatli bakiye de yazılır
    await uygulandi(new Date(Date.now() + 3 * 86_400_000), [[urun.bej, 6]]);
    assert.deepEqual((await ozetOku()).bakiyeler, [[urun.bej, 6]]);
    await uygulandi(t(2), [[urun.bej, 7]]);
    assert.deepEqual((await ozetOku()).bakiyeler, [[urun.bej, 7]]);
    // Kasanın saati birkaç dakika ileride: anı panelin saatini aşmadan saklanır, düzelen saatle gelen bakiye durmaz
    await uygulandi(new Date(Date.now() + 4 * DAKIKA), [[urun.bej, 8]]);
    await uygulandi(new Date(), [[urun.bej, 9]]);
    assert.deepEqual((await ozetOku()).bakiyeler, [[urun.bej, 9]]);
    // Deneme kendi özetiyle kıyaslanır; gerçek özete dokunmaz
    await ozetYaz(t(0), [[urun.bej, 100]], undefined, true);
    await uygulandi(t(3), [[urun.bej, 101]], undefined, true);
    await uygulandi(t(1), [[urun.bej, 99]], undefined, true);
    const o = await kasa.stokOzeti("nairobi", db);
    assert.deepEqual([o.gercek?.bakiyeler, o.deneme?.bakiyeler], [[[urun.bej, 9]], [[urun.bej, 101]]]);
    // Bozuk kayıt: bildirim reddedilmez, bakiye özetin anıyla kıyaslanıp yazılır ve kayıt yeniden kurulur
    for (const bozuk of ['"x"', "[1]", '{"gercek": 4}', '{"gercek": {"ozet": 1, "urun": []}}']) {
      await db.execute(sql`update integration_state set value = ${bozuk}::jsonb where key = 'pos_kasa_stok_anlar:nairobi'`);
      await uygulandi(t(4), [[urun.bej, 12]]);
      assert.deepEqual((await ozetOku()).bakiyeler, [[urun.bej, 12]], bozuk);
      await uygulandi(t(3), [[urun.bej, 1]]);
      assert.deepEqual((await ozetOku()).bakiyeler, [[urun.bej, 12]], bozuk);
    }
  });

  test("özetin anı panelin saatinden ileriyse özetten sonra gelen bildirim yine yazılır", async () => {
    const d = await depoAc();
    await ozetYaz(new Date(Date.now() + 1500), [[urun.bej, 5]], [[d, urun.bej, 5]]);
    const an = new Date(Date.now() + 200);
    // Bildirim özetin anı geçtikten sonra ulaşır
    await new Promise((r) => setTimeout(r, 1700));
    await uygulandi(an, [[urun.bej, 7]], [[d, urun.bej, 7]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 7]], depoBakiyeleri: [[d, urun.bej, 7]] });
    // Özet gelmeden önceki bildirim eskidir
    await uygulandi(new Date(Date.now() - 5 * DAKIKA), [[urun.bej, 1]], [[d, urun.bej, 1]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 7]], depoBakiyeleri: [[d, urun.bej, 7]] });
  });

  test("geç gelen özet, ondan sonra bildirilmiş ürünü ve depo çiftini geri döndürmez; öbürlerini yeniler", async () => {
    const d = await depoAc();
    // Önceki denemelerin özetinden yeni olsun
    const t0 = Date.now();
    const t = (ms: number) => new Date(t0 + ms);
    await ozetYaz(t(0), [[urun.bej, 5], [urun.gri, 2]], [[d, urun.bej, 5], [d, urun.gri, 2]]);
    await new Promise((r) => setTimeout(r, 300));
    await uygulandi(t(200), [[urun.bej, 9]], [[d, urun.bej, 0]]);
    await ozetYaz(t(100), [[urun.bej, 5], [urun.gri, 3]], [[d, urun.bej, 5], [d, urun.gri, 3]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 9], [urun.gri, 3]], depoBakiyeleri: [[d, urun.gri, 3]] });
    // Korunan bakiyenin anı da durur: araya giren eski bildirim yazılmaz; daha yeni özet hepsini yeniler
    await uygulandi(t(150), [[urun.bej, 6]], [[d, urun.bej, 6]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 9], [urun.gri, 3]], depoBakiyeleri: [[d, urun.gri, 3]] });
    await ozetYaz(t(250), [[urun.bej, 8]], [[d, urun.bej, 1]]);
    assert.deepEqual(await ozetOku(), { bakiyeler: [[urun.bej, 8]], depoBakiyeleri: [[d, urun.bej, 1]] });
  });

  // ---------------------------------------------------------------- Transferin kaynak uyarısı

  test("kaynak uyarısı: yetkili 25 ürünün hepsini görür; personel yalnız kaynağa bakması gerektiğini, miktarsız ve sayısız", async () => {
    const d = await depoAc();
    const cok: number[] = [];
    for (let i = 0; i < 25; i++) cok.push(await yeniUrun(`Cushion ${String(i).padStart(2, "0")}`, `86810000${String(i).padStart(5, "0")}`));
    await ozetYaz(new Date(), [...cok.map((id): [number, number] => [id, 4321]), [urun.bej, 50]], []);
    const ac = async (kalem: [number, number][]) => {
      const tr = await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", hedefDepo: d }, db);
      await gonder(tr.id, kalem.map(([urunId, adet]) => olay({ urunId, adet })));
      return tr.id;
    };
    const personelin = async (id: number) => {
      const x = await b.tamamlamaOnizlemesi(kisi.personel, id, "nairobi", db);
      return { ...x, belge: null, cihazlar: null, simdi: null };
    };
    const yirmibes = await ac(cok.map((id) => [id, 5000]));
    const m = await b.tamamlamaOnizlemesi(kisi.mudur, yirmibes, "nairobi", db);
    assert.equal(m.kaynakUyarisi?.toplam, 25);
    assert.deepEqual(m.kaynakUyarisi?.satirlar.map((x) => [x.aktarilan, x.bilinen]), Array.from({ length: 25 }, () => [5000, 4321]));
    assert.ok(!("kaynagaBak" in m), "yetkilide personelin uyarısı yok");
    const p25 = await personelin(yirmibes);
    assert.equal(p25.kaynagaBak, true);
    assert.ok(!("kaynakUyarisi" in p25));
    assert.doesNotMatch(JSON.stringify(p25), /4321|Cushion|bilinen/);
    // Uyarı ürün sayısını söylemez: bir ürünün fazlasıyla aynı; fazla yoksa anahtar hiç yok
    const bir = await ac([[cok[0], 5000]]);
    const p1 = await personelin(bir);
    assert.deepEqual({ ...p1, ozet: null }, { ...p25, ozet: null });
    assert.ok(!("kaynagaBak" in (await personelin(await ac([[cok[0], 4321]])))));
    // Sayımı süren ürün: personele hiçbir ipucu yok, yetkili görmeye devam eder
    const sayim = await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    assert.ok(!("kaynagaBak" in (await personelin(yirmibes))));
    assert.equal((await b.tamamlamaOnizlemesi(kisi.mudur, yirmibes, "nairobi", db)).kaynakUyarisi?.toplam, 25);
    await b.belgeyiIptalEt(kisi.mudur, sayim.id, "Yanlış açıldı", db);
    // Uyarı engel değildir
    assert.equal((await b.belgeyiTamamla(kisi.personel, yirmibes, db)).durum, "onaylandi");
  });

  // ---------------------------------------------------------------- Transferin geri çekilmesi

  test("geri çekilen transferi kasa önceden uyguladıysa geçmiş ters yönde transferi söyler; mal kabulde cümle eskisi gibi", async () => {
    const d = await depoAc();
    const geriCek = async (id: number) => {
      const t = await b.belgeyiTamamla(kisi.mudur, id, db);
      await b.belgeyiGeriCek(kisi.mudur, id, "Yanlış yer", db);
      await b.kasaUygulandiYaz("nairobi", { belge: id, surum: t.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [[urun.bej, 1]], uygulanmayan: [], anahtar: `gec-${randomUUID()}` }, db);
      return [(await gecmis("Stok belgesi geri çekildi"))[0].detail, (await gecmis("Geri çekme geç kaldı"))[0].detail];
    };
    const tr = await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", hedefDepo: d }, db);
    await gonder(tr.id, [olay({ urunId: urun.bej })]);
    assert.deepEqual(await geriCek(tr.id), [
      `Depo transferi #${tr.id}: Yanlış yer; kasada uygulanmadı, stoğa etkisi yok; kasa önceden uyguladıysa düzeltmesi ters yönde transferdir`,
      `Depo transferi #${tr.id}: kasa geri çekmeden önce uygulamıştı; düzeltme ters yönde depo transferiyle yapılır`,
    ]);
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" }, db);
    await gonder(mk.id, [olay({ urunId: urun.bej })]);
    assert.deepEqual(await geriCek(mk.id), [
      `Mal kabul #${mk.id}: Yanlış yer; kasada uygulanmadı, stoğa etkisi yok`,
      `Mal kabul #${mk.id}: kasa geri çekmeden önce uygulamıştı; düzeltme yeni sayımla ya da stok çıkışıyla yapılır`,
    ]);
  });
});
