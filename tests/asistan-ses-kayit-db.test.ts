// Asistanın oturum ve görüşme kayıtları gerçek Postgres'te (src/server/asistan-ses/kayit.ts; docs/ASISTAN-SES.md):
// kişi başı günlük sınır aynı anda gelen isteklerde de aşılmaz (danışma kilidi), görüşme conversation_id ile tekilleşir
// (aynı olay iki kez gelirse tek satır), oturum kimliğiyle kişiye bağlanır, ayın maliyeti toplanır, 90 günden eski
// görüşme ve oturum satırları silinir (yenileri kalır; sınır tam 90 gün), ayın maliyet kırılımı gün, kişi ve kanal başına
// toplanır (İstanbul günü). Migration 0114 boş veritabanına uygulanır.
//
// ASISTAN_SES_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_kayit_<pid>)
// açar, migration'ları uygular, sonunda siler.
// Çalıştırma: ASISTAN_SES_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/asistan-ses-kayit-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { asistanKayitlariniTemizle, ayKirilimSatirlari, ayMaliyeti, bugunkuOturumSayisi, gorusmeKaydet, oturumBul, oturumKaydet, saklamaSiniri } from "../src/server/asistan-ses/kayit";
import type { GorusmeKaydi } from "../src/server/asistan-ses/webhook";

const SERVER_URL = process.env.ASISTAN_SES_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_kayit_${process.pid}`;

describe("Asistan kayıtları: günlük sınır, tekilleşme, maliyet, saklama", { skip: !SERVER_URL && "ASISTAN_SES_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let client: postgres.Sql;
  let db: DB;
  let uid = 0;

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
  });

  after(async () => {
    await client?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const girdi = (kimlik: string) => ({ kimlik, userId: uid, userName: "Yönetici Ayşe", rol: "admin", kanal: "yazili" as const, kapsam: ["dogu"] });

  test("günlük sınır: aynı anda gelen 6 istekten yalnız sınır kadarı yazılır; ertesi gün yeniden açılır", async () => {
    const now = new Date("2026-12-02T09:00:00Z");
    const sonuc = await Promise.all(Array.from({ length: 6 }, (_, i) => oturumKaydet(db, girdi(`es-zamanli-oturum-${i}-xxxxxx`), 3, now)));
    assert.equal(sonuc.filter((r) => r.ok).length, 3);
    assert.equal(await bugunkuOturumSayisi(db, uid, now), 3);
    const [satir] = await db.select().from(s.asistanOturumlari).limit(1);
    assert.equal(satir.kapsam, "dogu");
    assert.equal(satir.kanal, "yazili");
    // İstanbul'da ertesi gün (03:00 İstanbul = 00:00 UTC): sayım sıfırdan
    const yarin = new Date("2026-12-02T21:30:00Z");
    assert.equal(await bugunkuOturumSayisi(db, uid, yarin), 0);
    assert.equal((await oturumKaydet(db, girdi("ertesi-gun-oturum-kimligi-00"), 3, yarin)).ok, true);
  });

  test("görüşme: conversation_id ile tekil (ikinci kez 'vardi', tek satır); oturum kimliğiyle kişiye bağlanır", async () => {
    const oturum = await oturumBul(db, "es-zamanli-oturum-0-xxxxxx").then((o) => o ?? oturumBul(db, "ertesi-gun-oturum-kimligi-00"));
    assert.ok(oturum, "oturum bulunmalı");
    assert.equal(oturum.userId, uid);
    assert.equal(await oturumBul(db, "olmayan-oturum-kimligi-000"), null);
    const k: GorusmeKaydi = {
      conversationId: "conv_tekil_1",
      oturumId: oturum.id,
      userId: uid,
      userName: "Yönetici Ayşe",
      rol: "admin",
      kanal: "yazili",
      baslangic: new Date("2026-12-02T09:00:00Z"),
      sureSn: 72,
      aracSayisi: 1,
      aracAdlari: ["gun_sonu"],
      kredi: 500,
      llmKredi: 40,
      usd: 0.06,
      durum: "done",
      hata: null,
      dokum: [{ rol: "kullanici", metin: "Dün nasıldı?" }],
    };
    assert.equal(await gorusmeKaydet(db, k), "yeni");
    assert.equal(await gorusmeKaydet(db, { ...k, kredi: 999 }), "vardi");
    const rows = await db.select().from(s.asistanGorusmeleri).where(eq(s.asistanGorusmeleri.conversationId, "conv_tekil_1"));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kredi, 500, "ilk kayıt kalır");
    assert.deepEqual(rows[0].dokum, [{ rol: "kullanici", metin: "Dün nasıldı?" }]);
    assert.deepEqual(rows[0].aracAdlari, ["gun_sonu"]);
  });

  test("ayın maliyeti ve 90 gün saklama: eski görüşme ve oturum silinir, yenileri kalır", async () => {
    const now = new Date();
    const eski = new Date(now.getTime() - 91 * 24 * 60 * 60 * 1000);
    const [eskiOturum] = await db.insert(s.asistanOturumlari).values({ ...girdi("eski-oturum-kimligi-000000"), kapsam: "hepsi", createdAt: eski }).returning({ id: s.asistanOturumlari.id });
    await db.insert(s.asistanGorusmeleri).values({ conversationId: "conv_eski", oturumId: eskiOturum.id, kredi: 100, createdAt: eski });
    await db.insert(s.asistanGorusmeleri).values({ conversationId: "conv_bu_ay", kredi: 250, usd: null });
    const ay = await ayMaliyeti(db, now);
    assert.ok(ay.gorusme >= 1, "bu ayın görüşmesi sayılır");
    assert.ok(ay.usdsuz >= 1, "USD bildirmeyen sayılır");
    const temiz = await asistanKayitlariniTemizle(db, now);
    assert.deepEqual(temiz, { gorusme: 1, oturum: 1 });
    const kalan = (await db.select({ c: s.asistanGorusmeleri.conversationId }).from(s.asistanGorusmeleri)).map((r) => r.c).sort();
    assert.ok(!kalan.includes("conv_eski") && kalan.includes("conv_bu_ay"));
    assert.equal(await oturumBul(db, "eski-oturum-kimligi-000000"), null);
    assert.deepEqual(await asistanKayitlariniTemizle(db, now), { gorusme: 0, oturum: 0 });
  });

  test("saklama sınırı: 90 günden bir dakika yeni satır kalır, bir dakika eski satır silinir", async () => {
    const now = new Date();
    const sinir = saklamaSiniri(now);
    await db.insert(s.asistanGorusmeleri).values({ conversationId: "conv_sinir_yeni", kredi: 1, createdAt: new Date(sinir.getTime() + 60_000) });
    await db.insert(s.asistanGorusmeleri).values({ conversationId: "conv_sinir_eski", kredi: 1, createdAt: new Date(sinir.getTime() - 60_000) });
    assert.deepEqual(await asistanKayitlariniTemizle(db, now), { gorusme: 1, oturum: 0 });
    const kalan = (await db.select({ c: s.asistanGorusmeleri.conversationId }).from(s.asistanGorusmeleri)).map((r) => r.c);
    assert.ok(kalan.includes("conv_sinir_yeni") && !kalan.includes("conv_sinir_eski"), "sınırın yenisi kalır, eskisi gider");
    await db.delete(s.asistanGorusmeleri).where(eq(s.asistanGorusmeleri.conversationId, "conv_sinir_yeni"));
  });

  test("ayın maliyet kırılımı: İstanbul günü, kişi ve kanal başına toplam; geçen ay ve USD bildirmeyen ayrı sayılır", async () => {
    await db.delete(s.asistanGorusmeleri);
    const now = new Date("2026-12-10T12:00:00Z");
    await db.insert(s.asistanGorusmeleri).values([
      // İstanbul'da 10 Aralık 01:30 (UTC'de 9 Aralık 22:30)
      { conversationId: "k1", userName: "Ayşe", kanal: "sesli", kredi: 100, usd: 0.1, createdAt: new Date("2026-12-09T22:30:00Z") },
      { conversationId: "k2", userName: "Ayşe", kanal: "sesli", kredi: 50, usd: null, createdAt: new Date("2026-12-10T08:00:00Z") },
      { conversationId: "k3", userName: "Ali", kanal: "yazili", kredi: 30, usd: 0.03, createdAt: new Date("2026-12-02T08:00:00Z") },
      // Geçen ay (İstanbul'da 30 Kasım 23:00): sayılmaz
      { conversationId: "k4", userName: "Ali", kanal: "yazili", kredi: 999, usd: 1, createdAt: new Date("2026-11-30T20:00:00Z") },
    ]);
    const r = (await ayKirilimSatirlari(db, now)).sort((a, b) => (a.gun + a.kisi < b.gun + b.kisi ? -1 : 1));
    assert.deepEqual(r, [
      { gun: "2026-12-02", kisi: "Ali", kanal: "yazili", gorusme: 1, kredi: 30, usd: 0.03, usdsuz: 0 },
      { gun: "2026-12-10", kisi: "Ayşe", kanal: "sesli", gorusme: 2, kredi: 150, usd: 0.1, usdsuz: 1 },
    ]);
  });
});
