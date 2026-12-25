// Azalan ürün haberi gerçek Postgres'te (docs/MAGAZA-STOK.md › Az kalan haberi): kasanın özeti gerçek yolundan yazılır
// (src/server/perakende/stok-kasa.ts kasaOzetiYaz), haber Bugün'ün mağaza kartında, zilde, sabah e-postasında ve asistanda okunur.
// Kişiler: yönetici, Nairobi müdürü ve personeli, Tuzla (kafe) müdürü. Bütün adlar uydurma.
// - Sayı Stok özeti'nin az kalan süzgecininki: eşiği 0 olan ürün, sıfır ve eksi stok sayılmaz; deneme özeti haber olmaz.
// - Şube başına tek satır; aynı durumda aynı kimlik, yeni ürün azalınca ve düzelen yeniden azalınca yeni kimlik.
// - Personel (kör sayım) hiçbir yerde sayı görmez, onun için özete sorgu gitmez; stoğu kapalı şube ve kafe de sorgusuz.
//
// AZ_KALAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/az-kalan-haberi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { azKalanKey } from "../src/lib/az-kalan-haberi";
import { BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.AZ_KALAN_TEST_DATABASE_URL;
const DB_NAME = `lm_az_kalan_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  getAll() {
    return [...this.values].map(([name, value]) => ({ name, value }));
  }
  has(name: string) {
    return this.values.has(name);
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
  delete(name: string) {
    this.values.delete(name);
  }
}

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
interface Kisi {
  id: number;
  name: string;
  role: Rol;
  branchId: string | null;
}
type KisiAdi = "ana" | "mudur" | "personel" | "kafeMuduru";

describe("azalan ürün haberi, veritabanında", { skip: !SERVER_URL && "AZ_KALAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let jar = new Jar();
  let reqHeaders = new Headers({ "next-action": "test", host: HOST });
  const kisi = {} as Record<KisiAdi, Kisi>;
  const urun: Record<"havlu" | "perde" | "tabak" | "kase", number> = { havlu: 0, perde: 0, tabak: 0, kase: 0 };
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "az-kalan-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "stoksuz", name: "Stoksuz", sortOrder: 5, ...MAGAZA, features: ["barkod"] },
    ]);
    const u = async (ad: KisiAdi, name: string, role: Rol, branchId: string | null) => {
      const email = ad === "ana" ? ASIL : `${ad.toLowerCase()}@ornek.com`;
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      kisi[ad] = { id, name, role, branchId };
    };
    await u("ana", "Asıl", "admin", null);
    await u("mudur", "Wanjiru", "manager", "nairobi");
    await u("personel", "Otieno", "staff", "nairobi");
    await u("kafeMuduru", "Mehmet", "manager", "tuzla");
    session = await import("../src/server/auth/session");
    const k = await import("../src/server/perakende/katalog");
    const ekle = async (ad: string, azEsigi: number | null) => (await k.urunOlustur(kisi.ana, "nairobi", { ad, sku: `ORN-${ad.slice(7).toUpperCase()}`, fiyat: 1_000_00, kategoriYolu: "Home", ...(azEsigi === null ? {} : { azEsigi }) }, db)).urun.id;
    urun.havlu = await ekle("Sample Towel", null);
    urun.perde = await ekle("Sample Curtain", 10);
    urun.tabak = await ekle("Sample Plate", 0);
    urun.kase = await ekle("Sample Bowl", null);
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_c, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // ---------------------------------------------------------------- Yardımcılar

  let dakika = 0;
  /** Kasanın özeti gerçek yolundan; her çağrı bir dakika sonrası (ilki 14 Aralık 2026 21.05 Nairobi) */
  const ozet = async (stok: Partial<Record<keyof typeof urun, number>>, egitim = false) => {
    const an = new Date(Date.UTC(2026, 11, 14, 18, 5 + dakika++));
    const { kasaOzetiYaz } = await import("../src/server/perakende/stok-kasa");
    const bakiyeler = Object.entries(stok).map(([k, q]) => [urun[k as keyof typeof urun], q] as [number, number]);
    await kasaOzetiYaz("nairobi", { kasa: "KASA-ornek-0001", anahtar: `ozet-anahtari-${dakika}`, egitim, an, neden: "gun_sonu", gun: "2026-12-14", bakiyeler, disarida: 0 } as Parameters<typeof kasaOzetiYaz>[1], db);
    return an;
  };
  const ozetSorgusu = () => gunluk.filter((q) => /magaza_stok_ozetleri|perakende_urunler/.test(q));

  // ---------------------------------------------------------------- Testler

  test("Bugün: az kalan sayısı Stok özeti'nin süzgecininki, özetin anıyla; eşiği 0 olan, biten ve deneme özeti sayılmaz", async () => {
    const { magazaGunu } = await import("../src/server/perakende/stok-belgesi");
    assert.equal("azKalan" in (await magazaGunu(kisi.ana, "nairobi")), false, "özet yokken alan yok");
    await ozet({ havlu: 1, perde: 1, kase: 1 }, true);
    assert.equal("azKalan" in (await magazaGunu(kisi.ana, "nairobi")), false, "deneme özeti haber değil");
    // Havlu bol, tabak eşiği 0, kase bitti
    await ozet({ havlu: 40, perde: 50, tabak: 1, kase: 0 });
    assert.equal("azKalan" in (await magazaGunu(kisi.ana, "nairobi")), false, "az kalan yok");
    const an = await ozet({ havlu: 3, perde: 10, tabak: 1, kase: 0 });
    for (const k of [kisi.ana, kisi.mudur]) assert.deepEqual((await magazaGunu(k, "nairobi")).azKalan, { sayi: 2, an: an.toISOString() }, k.name);
    const { stokOzetiEkrani } = await import("../src/server/perakende/stok-ozeti");
    assert.equal((await stokOzetiEkrani(kisi.ana, "nairobi", { suzgec: "az" }, db)).satirlar.length, 2, "ekranın listesiyle aynı");
  });

  test("Bugün: personelin kartında az kalan yok, onun için özete sorgu gitmez; kafe müdürü mağazayı açamaz", async () => {
    const { magazaGunu } = await import("../src/server/perakende/stok-belgesi");
    gunluk.length = 0;
    assert.equal("azKalan" in (await magazaGunu(kisi.personel, "nairobi", gunlukluDb)), false);
    assert.ok(gunluk.length > 0, "kartın kendi sorguları günlükte");
    assert.deepEqual(ozetSorgusu(), []);
    await assert.rejects(magazaGunu(kisi.kafeMuduru, "nairobi"));
  });
//EKLE
});
