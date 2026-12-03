// Asistanın fiyat önerisi gerçek Postgres'te (src/server/fiyat-onerileri.ts; docs/ASISTAN-SES.md › Fiyat önerisi):
// öneri yalnız fiyat_onerileri'ne yazılır, ürünün fiyatı ve şube fiyatları DEĞİŞMEZ; aynı ürüne (ve kapsama) yeni öneri
// bekleyen satırı günceller (tek satır, sürüm artar; iki kişi aynı anda yazsa da); kişi başı günlük sınır aynı anda gelen isteklerde de aşılmaz;
// "okundu" yalnız gösterilen sürümü kapatır ve fiyata dokunmaz; kapsamın bekleyenleri ve sayısı. Migration 0116 boş
// veritabanına uygulanır.
//
// ASISTAN_FIYAT_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_fiyat_<pid>)
// açar, migration'ları uygular, sonunda siler.
// Çalıştırma: ASISTAN_FIYAT_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/asistan-ses-fiyat-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { bekleyenFiyatOnerileri, bekleyenFiyatOnerisiSayisi, fiyatOnerisiOkundu, fiyatOnerisiYaz, GUNLUK_ONERI_SINIRI, type FiyatOnerisiGirdisi } from "../src/server/fiyat-onerileri";

const SERVER_URL = process.env.ASISTAN_FIYAT_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_fiyat_${process.pid}`;

describe("Asistanın fiyat önerisi: yalnız öneri satırı, fiyat değişmez", { skip: !SERVER_URL && "ASISTAN_FIYAT_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let client: postgres.Sql;
  let db: DB;
  let uid = 0;
  let mudur = 0;
  const urunler: number[] = [];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    client = postgres(url.href, { max: 6, onnotice: () => {} });
    db = drizzle(client, { schema: s }) as unknown as DB;
    await migrate(db, { migrationsFolder: "drizzle" });
    [{ id: uid }] = await db.insert(s.users).values({ email: "yonetici@test.local", name: "Yönetici Ayşe", passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    [{ id: mudur }] = await db.insert(s.users).values({ email: "mudur@test.local", name: "Müdür Ali", passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    const [kat] = await db.insert(s.categories).values({ name: "Kahve" }).returning({ id: s.categories.id });
    for (let i = 0; i < GUNLUK_ONERI_SINIRI + 3; i++) {
      const [p] = await db.insert(s.products).values({ name: `Ürün ${i}`, size: "M", price: 100 + i, categoryId: kat.id }).returning({ id: s.products.id });
      urunler.push(p.id);
    }
  });

  after(async () => {
    await client?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const girdi = (productId: number, over: Partial<FiyatOnerisiGirdisi> = {}): FiyatOnerisiGirdisi => ({
    productId,
    kapsam: "dogu",
    oneri: 120,
    mevcutFiyat: 100,
    gerekce: "Süt zammı maliyet oranını yükseltti",
    kanal: "sesli",
    userId: uid,
    userName: "Yönetici Ayşe",
    ...over,
  });

  const fiyatlar = async () => (await db.select({ id: s.products.id, price: s.products.price, updatedAt: s.products.updatedAt }).from(s.products)).sort((a, b) => a.id - b.id);

  test("öneri yalnız fiyat_onerileri'ne yazılır; ürünün fiyatı değişmez; aynı ürüne yenisi bekleyeni günceller", async () => {
    const once = await fiyatlar();
    const now = new Date("2026-12-02T09:00:00Z");
    const r1 = await fiyatOnerisiYaz(db, girdi(urunler[0]), now);
    assert.deepEqual(r1.ok && { guncellendi: r1.guncellendi, surum: r1.surum }, { guncellendi: false, surum: 1 });
    const r2 = await fiyatOnerisiYaz(db, girdi(urunler[0], { oneri: 125, userId: mudur, userName: "Müdür Ali", kanal: "yazili" }), new Date("2026-12-02T09:05:00Z"));
    assert.ok(r1.ok && r2.ok && r2.id === r1.id && r2.guncellendi && r2.surum === 2, "aynı satır güncellendi");
    const satirlar = await db.select().from(s.fiyatOnerileri);
    assert.equal(satirlar.length, 1);
    assert.equal(satirlar[0].oneri, 125);
    assert.equal(satirlar[0].requestedByName, "Müdür Ali");
    assert.equal(satirlar[0].kanal, "yazili");
    assert.equal(satirlar[0].status, "bekliyor");
    // Başka kapsamda aynı ürün ayrı öneri
    await fiyatOnerisiYaz(db, girdi(urunler[0], { kapsam: "hepsi" }), now);
    assert.equal((await db.select().from(s.fiyatOnerileri)).length, 2);
    assert.deepEqual(await fiyatlar(), once, "ürünlerin fiyatı ve güncellenme anı aynı");
  });

  test("kapsamın bekleyenleri ve sayısı; okundu yalnız gösterilen sürümü kapatır, fiyata dokunmaz", async () => {
    const once = await fiyatlar();
    const dogu = await bekleyenFiyatOnerileri(db, "dogu");
    assert.deepEqual(dogu.map((r) => r.kapsam).sort(), ["dogu", "hepsi"]);
    assert.equal(await bekleyenFiyatOnerisiSayisi(db, "bati"), 1, "batıda yalnız bütün şubeler için olan");
    assert.equal(await bekleyenFiyatOnerisiSayisi(db, "hepsi"), 2);
    const hedef = dogu.find((r) => r.kapsam === "dogu")!;
    assert.equal(hedef.urun, "Ürün 0");
    assert.equal(hedef.bugunkuFiyat, 100);
    const now = new Date("2026-12-02T10:00:00Z");
    assert.equal(await fiyatOnerisiOkundu(db, { id: hedef.id, surum: 1, userId: uid, userName: "Yönetici Ayşe" }, now), false, "eski sürüm kapanmaz");
    assert.equal(await fiyatOnerisiOkundu(db, { id: hedef.id, surum: hedef.surum, userId: uid, userName: "Yönetici Ayşe" }, now), true);
    assert.equal(await fiyatOnerisiOkundu(db, { id: hedef.id, surum: hedef.surum, userId: uid, userName: "Yönetici Ayşe" }, now), false, "ikinci kez değişmez");
    const [satir] = await db.select().from(s.fiyatOnerileri).where(eq(s.fiyatOnerileri.id, hedef.id));
    assert.equal(satir.status, "okundu");
    assert.equal(satir.reviewedByName, "Yönetici Ayşe");
    assert.equal(await bekleyenFiyatOnerisiSayisi(db, "dogu"), 1);
    // Okunan önerinin ürününe yeni öneri yeni satır açar
    const r = await fiyatOnerisiYaz(db, girdi(urunler[0]), now);
    assert.ok(r.ok && !r.guncellendi && r.id !== hedef.id, "yeni satır");
    assert.deepEqual(await fiyatlar(), once);
  });

  test("aynı ürüne ve kapsama iki kişi aynı anda öneri yazarsa ikisi de yazılır: biri açar, öbürü günceller (tekillik hatası yok)", async () => {
    // Önceki bir gün: günlük sınır testinin sayımına girmesin
    const now = new Date("2026-11-30T09:00:00Z");
    const urun = urunler[GUNLUK_ONERI_SINIRI + 1];
    for (let tur = 0; tur < 5; tur++) {
      const kapsam = `yaris-${tur}`;
      const sonuc = await Promise.all([
        fiyatOnerisiYaz(db, girdi(urun, { kapsam, oneri: 130 }), now),
        fiyatOnerisiYaz(db, girdi(urun, { kapsam, oneri: 135, userId: mudur, userName: "Müdür Ali" }), now),
      ]);
      assert.ok(sonuc.every((r) => r.ok), "ikisi de yazıldı");
      assert.deepEqual(sonuc.map((r) => r.ok && r.guncellendi).sort(), [false, true]);
      const satirlar = await db.select().from(s.fiyatOnerileri).where(eq(s.fiyatOnerileri.kapsam, kapsam));
      assert.equal(satirlar.length, 1);
      assert.equal(satirlar[0].surum, 2);
    }
  });

  test("günlük sınır: aynı anda gelen isteklerde de kişi başı farklı ürün sınırı aşılmaz; güncelleme sayılmaz; ertesi gün açılır", async () => {
    const now = new Date("2026-12-03T09:00:00Z");
    const kisi = { userId: mudur, userName: "Müdür Ali" };
    const sonuc = await Promise.all(urunler.slice(0, GUNLUK_ONERI_SINIRI + 3).map((p) => fiyatOnerisiYaz(db, girdi(p, { ...kisi, kapsam: "bati" }), now)));
    assert.equal(sonuc.filter((r) => r.ok).length, GUNLUK_ONERI_SINIRI);
    assert.ok(sonuc.filter((r) => !r.ok).every((r) => !r.ok && r.neden === "sinir"), "kalanlar sınır");
    // Bekleyen öneriyi güncellemek sınıra takılmaz
    const ilk = urunler.find((_, i) => sonuc[i].ok)!;
    const g = await fiyatOnerisiYaz(db, girdi(ilk, { ...kisi, kapsam: "bati", oneri: 140 }), now);
    assert.ok(g.ok && g.guncellendi, "güncelleme sınırda da yazılır");
    // İstanbul'da ertesi gün sayım sıfırdan
    const yarin = await fiyatOnerisiYaz(db, girdi(urunler[GUNLUK_ONERI_SINIRI + 2], { ...kisi, kapsam: "bati" }), new Date("2026-12-03T21:30:00Z"));
    assert.ok(yarin.ok, "ertesi gün açılır");
  });
});
