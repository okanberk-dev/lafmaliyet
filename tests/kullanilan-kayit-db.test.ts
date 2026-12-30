// Başka kayıtlarda kullanılan satırın silinmesi (src/server/actions/util.ts › attempt), gerçek Postgres'te.
//
// Silme eylemleri önce sorar ("kategoride ürün var"), sonra siler. Soruyla silme arasında başka biri kayıt eklerse silmeyi
// veritabanının bağı durdurur ve kişi "Bu kayıt başka yerlerde kullanıldığı için silinemez" görür. O hatanın kodu sürüme
// bağlıdır: ON DELETE RESTRICT'li bağda Postgres 17 ve öncesi 23503 (foreign_key_violation), 18 ve sonrası 23001
// (restrict_violation) verir; ON DELETE NO ACTION'da hepsi 23503. Tanınmayan kod "İşlem
// tamamlanamadı: panelin içinde bir sorun oldu" (P-900) der ve hata kaydına düşer. Test kod uydurmaz: koştuğu sunucunun gerçek hatasını eylemden geçirir, sunucu
// yükseltilince de aynı iletiyi ister.
//
// KULLANILAN_KAYIT_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kullanilan-kayit-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { kayitKullaniliyor } from "./helpers/kayit-kullaniliyor";
import { sqlState } from "./helpers/lock-race";

const SERVER_URL = process.env.KULLANILAN_KAYIT_TEST_DATABASE_URL;
const DB_NAME = `lm_kullanilan_kayit_${process.pid}`;
const KULLANILIYOR = { ok: false, error: "Bu kayıt başka yerlerde kullanıldığı için silinemez (P-302)", kod: "P-302" };

describe("başka kayıtlarda kullanılan satır silinmez", { skip: !SERVER_URL && "KULLANILAN_KAYIT_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  /** Aynı anda çalışan başka oturum */
  let oteki: postgres.Sql;
  let db: import("../src/server/db").DB;
  let products: typeof import("../src/server/actions/products");
  let util: typeof import("../src/server/actions/util");
  /** Hata kaydına düşen eylem hataları */
  let kaydedilen: unknown[] = [];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kullanilan-kayit-testi-icin-en-az-otuz-iki-karakter" });
    oteki = postgres(url.href, { max: 1, onnotice: () => {} });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    stub("../src/server/errors/action", { reportActionError: (e: unknown) => void kaydedilen.push(e) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const [u] = await db.insert(s.users).values({ email: "test@ornek.com", name: "Test", passwordHash: "x", role: "admin" }).returning();
    const ben = async () => u;
    stub("../src/server/auth/dal", { getCurrentUser: ben, requireUser: ben, getUser: ben, ...dalCapabilities(ben), requireAdmin: ben });
    products = await import("../src/server/actions/products");
    util = await import("../src/server/actions/util");
  });

  after(async () => {
    await oteki?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(() => {
    kaydedilen = [];
  });

  const kategori = async (name: string) => (await db.insert(s.categories).values({ name }).returning({ id: s.categories.id }))[0].id;
  const kategoriler = async (id: number) => (await db.select().from(s.categories).where(eq(s.categories.id, id))).length;
  /** Bu veritabanında bir oturum satır kilidi bekliyor (silme öteki oturumun ürününü bekliyor) ya da `bitti` */
  const kilitBekleniyor = async (bitti: () => boolean) => {
    for (let i = 0; i < 500; i++) {
      const [{ n }] = await admin<{ n: number }[]>`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`;
      if (n > 0 || bitti()) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail("silme öteki oturumu beklemedi");
  };

  test("yarış: kategori silinirken başka oturum içine ürün ekliyor (RESTRICT); ileti açık, hata kaydına düşmez", async () => {
    const id = await kategori("Yarış");
    let birak!: () => void;
    const kapi = new Promise<void>((r) => (birak = r));
    let eklendi!: () => void;
    const hazir = new Promise<void>((r) => (eklendi = r));
    // Ürün eklendi ama öteki oturumun işlemi bitmedi: eylemin "kategoride ürün var mı" sorusu onu görmez
    const ekleme = oteki.begin(async (tx) => {
      await tx`insert into products (category_id, name, size) values (${id}, 'Yeni ürün', 'Tek')`;
      eklendi();
      await kapi;
    });
    let bitti = false;
    let silme: ReturnType<typeof products.deleteCategory> | null = null;
    try {
      await hazir;
      silme = products.deleteCategory(id);
      void silme.finally(() => (bitti = true)).catch(() => {});
      await kilitBekleniyor(() => bitti);
      assert.equal(bitti, false, "silme öteki oturumu beklemeden bitti");
    } finally {
      birak();
      await ekleme;
    }
    assert.deepEqual(await silme, KULLANILIYOR);
    assert.equal(kaydedilen.length, 0, "beklenen durum hata kaydına düşmemeli");
    assert.equal(await kategoriler(id), 1);
    assert.equal((await db.select().from(s.products).where(eq(s.products.categoryId, id))).length, 1);
  });

  test("sunucunun hatası iki tür bağda da tanınır: RESTRICT (ürünün kategorisi) ve NO ACTION (malzemenin stok girişi)", async () => {
    const id = await kategori("Dolu");
    await db.insert(s.products).values({ categoryId: id, name: "Ürün", size: "Tek" });
    const [malzeme] = await db.insert(s.ingredients).values({ name: "Süt", category: "Diğer", unit: "gr", packagePrice: 10, packageSize: 1000 }).returning({ id: s.ingredients.id });
    await db.insert(s.stockEntries).values({ branchId: "tuzla", ingredientId: malzeme.id, date: "2026-12-01", kind: "duzeltme", qty: 1, enteredQty: 1, enteredUnit: "gr", createdByName: "Test" });
    const kategoriyiSil = () => db.delete(s.categories).where(eq(s.categories.id, id));
    await assert.rejects(kategoriyiSil, kayitKullaniliyor);
    assert.deepEqual(await util.attempt(kategoriyiSil), KULLANILIYOR);
    const malzemeyiSil = () => db.delete(s.ingredients).where(eq(s.ingredients.id, malzeme.id));
    await assert.rejects(malzemeyiSil, (e) => sqlState(e) === "23503");
    assert.deepEqual(await util.attempt(malzemeyiSil), KULLANILIYOR);
    assert.equal(kaydedilen.length, 0);
  });

  test("kullanılmayan kategori silinir", async () => {
    const id = await kategori("Boş");
    assert.deepEqual(await products.deleteCategory(id), { ok: true, data: null });
    assert.equal(await kategoriler(id), 0);
  });
});
