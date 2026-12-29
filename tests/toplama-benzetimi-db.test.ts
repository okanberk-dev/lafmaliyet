// Mağaza'nın bölüm sayımı ve önceki sayımların toplanması, rastgele yerlerin hayatında (tests/helpers/toplama-benzetimi.ts): birkaç
// sabit tohum. Uzun koşusu kasanın gerçek koduyla elle yapıldı (docs/MAGAZA-STOK.md § 16); buradaki kasa zamanlı benzetimdir
// (tests/helpers/zamanli-kasa.ts). Düşen tohumun günlüğü iletide yazar.
//
// TOPLAMA_BENZETIMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/toplama-benzetimi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";
import { Benzetim, SanalSaat, type BenzetimAyari, type BenzetimKasasi, type BenzetimOrtami } from "./helpers/toplama-benzetimi";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.TOPLAMA_BENZETIMI_TEST_DATABASE_URL;
const DB_NAME = `lm_toplama_benzetimi_${process.pid}`;
const SUBE = "nairobi";

describe("toplama ve bölüm sayımı, rastgele yerlerde", { skip: !SERVER_URL && "TOPLAMA_BENZETIMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let kasa: ZamanliKasa;
  let ortam: BenzetimOrtami;
  let depoAc: (ad: string) => Promise<number>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "toplama-benzetimi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...(require("next/server") as typeof import("next/server")), connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values({ id: SUBE, name: "Nairobi", sortOrder: 4, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] });
    const [u] = await db.insert(s.users).values({ name: "Wanjiru", email: "wanjiru@ornek.com", role: "manager", branchId: SUBE, passwordHash: "x" }).returning({ id: s.users.id });
    const kisi = { id: u.id, name: "Wanjiru", role: "manager" as const, branchId: SUBE };
    const b = await import("../src/server/perakende/stok-belgesi");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
    kasa = new ZamanliKasa(db, SUBE, "KASA-nairobi-B1", { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") });
    const ic = await import("../src/server/perakende/ic-depo");
    depoAc = async (ad) => (await ic.depoKaydet(kisi, SUBE, { ad }, db)).id;
    ortam = { db, sube: SUBE, kisi, kasa: kasaTuru(), b, bs: await import("../src/server/perakende/bolum-sayimi"), y: await import("../src/server/perakende/depo-bolumu"), st: await import("../src/server/perakende/sayim-topla") };
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Kasanın bir turu: bekleyen belgeler eskiden yeniye, sonra özet */
  function kasaTuru(): BenzetimKasasi {
    return {
      oyna: (yer, urun, an, adet) => kasa.oyna(yer, urun, an, adet),
      stok: (yer, urun) => kasa.stok(yer, urun),
      tur: async (tut) => {
        const t = s.magazaStokBelgeleri;
        const bekleyen = await db.select({ id: t.id, durum: t.durum }).from(t).where(and(eq(t.branchId, SUBE), inArray(t.durum, ["kasada", "onaylandi"]))).orderBy(asc(t.id));
        const haberler: (() => Promise<unknown>)[] = [];
        for (const x of bekleyen) {
          if (x.durum === "kasada") await kasa.sonuc(x.id);
          else {
            const r = await kasa.uygula(x.id, tut ? { bildir: false } : {});
            if (typeof r === "function") haberler.push(r);
          }
        }
        await kasa.ozet();
        return async () => {
          for (const g of haberler) await g();
        };
      },
    };
  }

  let sira = 0;
  /** Boş bir mağazada tohumun hayatı; söz tutulmazsa olanlar iletidedir */
  async function yasa(tohum: number, ayar: Omit<BenzetimAyari, "urunler" | "yer" | "adim"> & { depo?: true }) {
    await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depolari, magaza_stok_ozetleri, activity_log cascade`);
    kasa.hareketler = [];
    const { depo, ...a } = ayar;
    const urunler = (
      await db
        .insert(s.perakendeUrunler)
        .values(Array.from({ length: 10 }, () => ({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `869${String(sira).padStart(10, "0")}`, fiyat: 100_000 })))
        .returning({ id: s.perakendeUrunler.id })
    ).map((x) => x.id);
    const yer = depo ? await depoAc("Arka depo") : null;
    const saat = new SanalSaat(Date.now() - 60 * 3_600_000);
    const w = new Benzetim(ortam, { yer, urunler, adim: 6, ...a }, tohum, saat);
    try {
      await w.yasa();
    } finally {
      saat.birak();
    }
    assert.deepEqual(w.hatalar, [], `tohum ${tohum}:\n${w.gunluk.join("\n")}`);
    return w.say;
  }
  async function hepsi(tohumlar: readonly number[], ayar: Parameters<typeof yasa>[1]) {
    const say: Record<string, number> = {};
    for (const t of tohumlar) for (const [k, n] of Object.entries(await yasa(t, ayar))) say[k] = (say[k] ?? 0) + n;
    return say;
  }

  // Tohumlar bilerek seçildi: bozulan kuralı yakalarlar. 1: arşivlenen bölüm, 2: geç gelen "uygulandı", 14: bölümsüz tam sayımdan eski
  // adet; depoda 15: çıkan malın bölüme geri gelmesi
  test("mağaza: kesin denen tutar, doğru stok sorulmadan bozulmaz, hiçbir toplama asılı kalmaz", async () => {
    const say = await hepsi([1, 2, 3, 4, 5, 14], { alan: 3 });
    // Söz ancak bunlar yaşandıysa sınanmıştır
    for (const k of ["kesin", "kesin değil", "toplama", "geç uygulanan toplama", "arşivlenen bölüm", "bölümsüz tam sayım", "bölüm sayımı karşılaştırması"]) assert.ok(say[k] > 0, `${k}: ${JSON.stringify(say)}`);
  });
  test("depo: kesin denen tutar, doğru stok sorulmadan bozulmaz, hiçbir toplama asılı kalmaz", async () => {
    const say = await hepsi([1, 2, 3, 15], { alan: 3, depo: true });
    for (const k of ["kesin", "kesin değil", "toplama", "arşivlenen bölüm", "bölüm sayımı karşılaştırması"]) assert.ok(say[k] > 0, `${k}: ${JSON.stringify(say)}`);
  });
  // Mal sayım sürerken yer değiştirir, belgesi okutmadan ya da bitişten sonra tamamlanır; onaylayan gerçeği söyler
  test("mağaza: belgesi geç tamamlanan mal yanıtlanınca doğru stok bozulmaz", async () => {
    const say = await hepsi([1, 2, 3, 4, 5, 6], { alan: 3, gec: true });
    for (const k of ["geç tamamlanan belge", "sorulan belge", "kesin", "toplama", "bölüm sayımı karşılaştırması"]) assert.ok(say[k] > 0, `${k}: ${JSON.stringify(say)}`);
  });
  test("depo: belgesi geç tamamlanan mal yanıtlanınca doğru stok bozulmaz", async () => {
    const say = await hepsi([1, 2, 3, 4], { alan: 3, depo: true, gec: true });
    for (const k of ["geç tamamlanan belge", "sorulan belge", "kesin", "toplama", "bölüm sayımı karşılaştırması"]) assert.ok(say[k] > 0, `${k}: ${JSON.stringify(say)}`);
  });
  // Mal sayımdan önce raftan alınıp belgeye okutulur, belge sayımdan sonra tamamlanır: sayılanlardan mı çıktı, bilinmez. 7: ilk toplama
  // azını yazdıktan sonra ikincisi "kesin" diyordu
  test("sayımdan önce hazırlanıp sonra tamamlanan çıkış: kesin denen yine tutar", async () => {
    const [magaza, depo] = [await hepsi([2, 4, 7], { alan: 3, hazir: true }), await hepsi([1, 2], { alan: 3, hazir: true, depo: true })];
    const say = Object.fromEntries(Object.keys({ ...magaza, ...depo }).map((k) => [k, Math.min(magaza[k] ?? 0, depo[k] ?? 0)]));
    for (const k of ["hazırlanıp sonra tamamlanan çıkış", "kesin", "kesin değil", "toplama"]) assert.ok(say[k] > 0, `${k}: ${JSON.stringify(say)}`);
  });
  // Aynı teslimatın kimi ürünü sayılırken raftaydı, kimi sonra geldi: belgeye tek yanıt ikisinden birini bozardı. 135, 142: yeniden
  // sayılan bölümün artışı o teslimattandı, "kesin" denip aradaki belgeli giriş bölümden sayılıyordu
  test("mağaza: bir kısmı sayılmış teslimat ürün ürün yanıtlanınca doğru stok bozulmaz", async () => {
    const say = await hepsi([1, 2, 3, 4, 135, 142], { alan: 3, karisik: true });
    for (const k of ["ürün ürün yanıt", "kesin", "toplama"]) assert.ok(say[k] > 0, `${k}: ${JSON.stringify(say)}`);
  });
  // Sonraki toplama öncekinin yanıtlarıyla başlar: hiçbir ürünün yanıtı kendiliğinden dönmez. 30: aradaki satış, artan bölümdendi
  test("mağaza: önce sayımların bir kısmı toplanınca yanıtlar sonradan sorulan ürüne geçmez, işaretler kaybolmaz", async () => {
    const say = await hepsi([1, 2, 30, 66], { alan: 3, karisik: true, parcali: true });
    for (const k of ["parçalı toplama", "yeniden sorulan belge", "hazır gelen yanıt", "ürün ürün yanıt", "kesin"]) assert.ok(say[k] > 0, `${k}: ${JSON.stringify(say)}`);
  });
});
