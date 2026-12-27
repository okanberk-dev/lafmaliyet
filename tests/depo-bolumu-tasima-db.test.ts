// Bölümler arası taşıma, veri katmanı (docs/MAGAZA-STOK.md › Bölümler arası taşıma), gerçek Postgres'te. Kasa bir benzetimdir:
// uygulanan belgeyi (depo, ürün) miktarlarına işler ve bildirir. Her taşımadan sonra bölümler + Bölümsüz = deponun miktarı, adlı bölüm
// eksi değil, deponun özeti, belgeler ve okutmalar olduğu gibi.
// - listeleme ve taşıma: bölümden bölüme, Bölümsüz'den, Bölümsüz'e; hepsi ya da hiçbiri; 2.000 satır sınırı; yetki ve şube;
// - yinelenen `islemId`: aynı liste ikinci kez yazılmaz, başka liste reddedilir; aynı anda gelen iki istek bir kez yazılır;
// - son adedi iki kişi aynı anda taşıyamaz; aynı eksik iki bölümden düzeltilemez;
// - depoda açık sayım; satış alanının kör sayımında gizli ürün (listede yok, ret adet söylemez);
// - kasayı bekleyen onaylı mal kabul ve çıkış; kasanın özeti bildirimden önce gelirse eksi Bölümsüz'ün düzeltilmesi;
// - arşivdeki bölüm yalnız kaynak, arşivdeki depodan yalnız Bölümsüz'e.
//
// DEPO_BOLUMU_TASIMA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/depo-bolumu-tasima-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { BOLUM_ARSIVDE, BOLUM_AYNI, BOLUM_DAGILIM_YOK, BOLUM_ISLEM_FARKLI, BOLUM_SAYIMDA, BOLUM_YOK, bolumDuzeltmeAz, bolumDuzeltmeBitti, bolumKasaBekliyor, bolumYetmiyor, TASIMA_SATIR_EN_COK } from "../src/lib/perakende/depo-bolumu";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { DEPO_ARSIVDE, DEPO_KAPALI, DEPO_YOK } from "../src/lib/perakende/ic-depo";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.DEPO_BOLUMU_TASIMA_TEST_DATABASE_URL;
const DB_NAME = `lm_depo_bolumu_tasima_${process.pid}`;
const KASA = "KASA-nairobi-B1";
const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: [...STOKLU, "icdepo"] };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("bölümler arası taşıma, veritabanında", { skip: !SERVER_URL && "DEPO_BOLUMU_TASIMA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let d: typeof import("../src/server/perakende/ic-depo");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "subesiz" | "mombasaMuduru", Kisi>;
  const urun = { bej: 0, gri: 0, havlu: 0, mombasa: 0 };
  const depo = { arka: 0, ust: 0, mombasa: 0 };
  const bolum = { a1: 0, a2: 0, a3: 0, ust: 0, mombasa: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "bolum-tasima-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.subesiz = await u("Baraka", "baraka@ornek.com", "staff", null);
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    const k = await import("../src/server/perakende/katalog");
    const yeni = async (sube: string, ad: string, barkod: string, kategoriYolu: string) => (await k.urunOlustur(kisi.ana, sube, { ad, barkod, kategoriYolu, fiyat: 1_990_00 })).urun.id;
    urun.bej = await yeni("nairobi", "Duvet Cover Beige", "8680000000013", "Bedroom > Bed Linen");
    urun.gri = await yeni("nairobi", "Duvet Cover Grey", "8680000000020", "Bedroom > Bed Linen");
    urun.havlu = await yeni("nairobi", "Towel White", "8680000000037", "Bath");
    urun.mombasa = await yeni("mombasa", "Duvet Cover Beige", "8680000000013", "Bedroom");
    d = await import("../src/server/perakende/ic-depo");
    b = await import("../src/server/perakende/stok-belgesi");
    y = await import("../src/server/perakende/depo-bolumu");
    for (const sube of ["nairobi", "mombasa"])
      await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${sube}`}, ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)`);
    depo.arka = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Arka depo" }, db)).id;
    depo.ust = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Üst kat" }, db)).id;
    depo.mombasa = (await d.depoKaydet(kisi.ana, "mombasa", { ad: "Arka depo" }, db)).id;
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const CIHAZ = "telefon-otieno-1";
  const okut = async (belgeId: number, urunId: number, adet: number, bolumId?: number | null) => {
    const an = new Date().toISOString();
    const r = await b.okutmalariYaz(kisi.personel, belgeId, { cihaz: CIHAZ, cihazAdi: "Zebra 1", gonderim: an, olaylar: [{ id: randomUUID(), zaman: an, adet, urunId, ...(bolumId === undefined ? {} : { bolumId }) }] }, db);
    assert.equal(r.yazilan, 1, JSON.stringify(r));
  };

  // ---- Kasanın benzetimi: "yer:ürün" → miktar (yer 0: Mağaza)
  const kasada = new Map<string, number>();
  const miktar = (yer: number, urunId: number) => kasada.get(`${yer}:${urunId}`) ?? 0;
  const ekle = (yer: number, urunId: number, n: number) => kasada.set(`${yer}:${urunId}`, miktar(yer, urunId) + n);
  const mallar = () => [urun.bej, urun.gri, urun.havlu];
  const toplam = (urunId: number) => [0, depo.arka, depo.ust].reduce((t, x) => t + miktar(x, urunId), 0);
  const ozetYaz = async () => {
    const bakiyeler = mallar().map((u) => [u, toplam(u)] as [number, number]).filter(([, q]) => q !== 0);
    const depoBakiyeleri = [depo.arka, depo.ust].flatMap((x) => mallar().map((u) => [x, u, miktar(x, u)] as [number, number, number])).filter(([, , q]) => q !== 0);
    await db
      .insert(s.magazaStokOzetleri)
      .values({ branchId: "nairobi", egitim: false, an: new Date("2026-12-25T09:00:00Z"), neden: "belge", bakiyeler, depoBakiyeleri, kasaKimligi: KASA, anahtar: randomUUID() })
      .onConflictDoUpdate({ target: [s.magazaStokOzetleri.branchId, s.magazaStokOzetleri.egitim], set: { bakiyeler, depoBakiyeleri } });
  };
  /** Kasa onaylı belgeyi uygular; bildirimi döndürür, `yolda` ise henüz panele yazmaz */
  const uygula = async (id: number, yolda = false) => {
    const [x] = await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id));
    const sr = s.magazaStokBelgeSatirlari;
    const satirlar = await db.select().from(sr).where(eq(sr.belgeId, id)).orderBy(asc(sr.urunId));
    const cift = new Map<string, [number, number]>();
    const isle = (yer: number | null, urunId: number, n: number) => {
      ekle(yer ?? 0, urunId, n);
      if (yer !== null) cift.set(`${yer}:${urunId}`, [yer, urunId]);
    };
    for (const r of satirlar) {
      isle(x.depoId, r.urunId, x.tur === "mal_kabul" ? r.sayilan : -r.sayilan);
      if (x.tur === "transfer") isle(x.hedefDepoId, r.urunId, r.sayilan);
    }
    const bildirim = {
      belge: id,
      surum: x.surum,
      kasa: KASA,
      egitim: false,
      an: new Date(),
      uygulanan: satirlar.map((r) => [r.urunId, r.sayilan] as [number, number]),
      uygulanmayan: [] as [number, string][],
      bakiyeler: satirlar.map((r) => [r.urunId, toplam(r.urunId)] as [number, number]),
      depoBakiyeleri: [...cift.values()].map(([yer, u]) => [yer, u, miktar(yer, u)] as [number, number, number]),
      anahtar: randomUUID(),
    };
    if (!yolda) await b.kasaUygulandiYaz("nairobi", bildirim, db);
    return bildirim;
  };
  /** Bölümü sorulan ürünlere pencerede "Bilmiyorum" denmiş gibi */
  const tamamla = async (id: number) => {
    const sorular = (await b.tamamlamaOnizlemesi(kisi.mudur, id, "nairobi", db)).bolumSorulari ?? [];
    return b.belgeyiTamamla(kisi.mudur, id, db, null, null, sorular.map((x) => x.urunId));
  };
  const malKabul = async (yer: number, satirlar: [number, number, (number | null)?][]) => {
    const { id } = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: yer }, db);
    for (const [u, n, bl] of satirlar) await okut(id, u, n, bl);
    await tamamla(id);
    return id;
  };
  const cikis = async (yer: number, urunId: number, n: number, bolumId?: number | null) => {
    const { id } = await b.belgeAc(kisi.mudur, "nairobi", { tur: "cikis", neden: "hasar", depo: yer }, db);
    await okut(id, urunId, n, bolumId);
    await tamamla(id);
    return id;
  };
  /** { bölüm: miktar }, "yok" Bölümsüz; toplamı deponun miktarı, adlı bölüm eksi değil */
  const dagilim = async (yer: number, urunId: number): Promise<Record<string, number>> => {
    const kayitli = (await y.bolumBakiyeleri(db, "nairobi", { depoIds: [yer], urunIds: [urunId] })).get(yer)?.get(urunId) ?? new Map<number, number>();
    const adlar = new Map((await y.depolarinBolumleri(db, "nairobi", [yer])).map((x) => [x.id, x.ad]));
    const out: Record<string, number> = {};
    for (const [id, q] of kayitli) {
      assert.ok(q > 0, "adlı bölüm eksi ya da sıfır yazılmaz");
      out[adlar.get(id)!] = q;
    }
    const kalan = miktar(yer, urunId) - Object.values(out).reduce((t, q) => t + q, 0);
    if (kalan) out.yok = kalan;
    return out;
  };
  const defter = async () => db.select().from(s.magazaStokBolumHareketleri).orderBy(asc(s.magazaStokBolumHareketleri.id));
  /** Taşımanın dokunmaması gereken her şey */
  const oteki = async () =>
    JSON.stringify([
      await db.select().from(s.magazaStokOzetleri),
      await db.select().from(s.magazaStokBelgeleri).orderBy(asc(s.magazaStokBelgeleri.id)),
      await db.select().from(s.magazaStokBelgeSatirlari).orderBy(asc(s.magazaStokBelgeSatirlari.belgeId), asc(s.magazaStokBelgeSatirlari.urunId)),
      await db.select().from(s.magazaStokOkutmalari).orderBy(asc(s.magazaStokOkutmalari.id)),
    ]);
  const girdi = (kaynakBolumId: number | null, hedefBolumId: number | null, satirlar: [number, number][], ek: { islemId?: string; depoId?: number; duzeltme?: { urunId: number; adet: number } } = {}) => ({
    islemId: ek.islemId ?? randomUUID(),
    depoId: ek.depoId ?? depo.arka,
    kaynakBolumId,
    hedefBolumId,
    satirlar: satirlar.map(([urunId, adet]) => ({ urunId, adet })),
    ...(ek.duzeltme ? { duzeltme: ek.duzeltme } : {}),
  });
  const tasi = (g: ReturnType<typeof girdi>, kim: Kisi = kisi.personel) => y.bolumTasi(kim, "nairobi", g, db);
  /** Ret hiçbir şey yazmaz */
  const yazmadanRed = async (g: unknown, cumle: string | RegExp, kim: Kisi = kisi.personel) => {
    const once = JSON.stringify(await defter());
    await red(y.bolumTasi(kim, "nairobi", g, db), cumle);
    assert.equal(JSON.stringify(await defter()), once);
  };
  const listede = (l: Awaited<ReturnType<typeof y.bolumdekiler>>) => l.urunler.map((x) => [x.id, x.adet, !!x.bekliyor]);

  test("bölümü olmayan mağazada taşınacak depo yok; bölümler açılınca yalnız o depolar, kapı ve şube", async () => {
    assert.deepEqual(await y.tasimaDepolari(kisi.personel, "nairobi", db), []);
    const ac = async (sube: string, yer: number, ad: string) => (await y.bolumKaydet(kisi.ana, sube, yer, { ad }, db)).id;
    bolum.a1 = await ac("nairobi", depo.arka, "Raf A1");
    bolum.a2 = await ac("nairobi", depo.arka, "Raf A2");
    bolum.a3 = await ac("nairobi", depo.arka, "Raf A3");
    bolum.mombasa = await ac("mombasa", depo.mombasa, "Raf A1");
    assert.deepEqual(await y.tasimaDepolari(kisi.personel, "nairobi", db), [
      { id: depo.arka, ad: "Arka depo", arsiv: false, bolumler: [{ id: bolum.a1, ad: "Raf A1", arsiv: false }, { id: bolum.a2, ad: "Raf A2", arsiv: false }, { id: bolum.a3, ad: "Raf A3", arsiv: false }] },
    ]);
    bolum.ust = await ac("nairobi", depo.ust, "Raf A1");
    assert.deepEqual((await y.tasimaDepolari(kisi.personel, "nairobi", db)).map((x) => x.id), [depo.arka, depo.ust]);
    for (const kim of [kisi.mombasaMuduru, kisi.subesiz]) {
      await red(y.tasimaDepolari(kim, "nairobi", db), /./);
      await red(y.bolumdekiler(kim, "nairobi", depo.arka, null, db), /./);
      await yazmadanRed(girdi(null, bolum.a1, [[urun.bej, 1]]), /./, kim);
    }
    await red(y.bolumdekiler(kisi.personel, "nairobi", depo.mombasa, null, db), DEPO_YOK);
    await red(y.bolumdekiler(kisi.personel, "nairobi", depo.arka, bolum.ust, db), BOLUM_YOK);
  });

  test("kasa depo dağılımını bildirmeden taşınmaz", async () => {
    const l = await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, null, db);
    assert.deepEqual([l.urunler, l.dagilim], [[], false]);
    assert.equal((await y.urununBolumleri(kisi.personel, "nairobi", depo.arka, urun.bej, db))?.eksik, null, "dağılım bilinmeden eksik adet söylenmez");
    await yazmadanRed(girdi(null, bolum.a1, [[urun.bej, 1]]), BOLUM_DAGILIM_YOK);
  });

  test("Bölümsüz'den bölüme, bölümden bölüme, bölümden Bölümsüz'e; depo, belgeler ve okutmalar değişmez; geçmişe tek satır", async () => {
    await ozetYaz();
    await uygula(await malKabul(depo.arka, [[urun.bej, 10], [urun.gri, 4], [urun.havlu, 6, bolum.a1]]));
    const once = await oteki();
    const l = await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, null, db);
    assert.deepEqual([listede(l), l.gizli, l.sayimda, l.bekleyen, l.dagilim], [[[urun.bej, 10, false], [urun.gri, 4, false]], false, false, 0, true]);
    assert.deepEqual(Object.keys(l.urunler[0]).sort(), ["ad", "adet", "barkod", "id", "kategoriYolu", "nitelikler", "sku"], "fiyat ve maliyet yanıtta yok");
    assert.deepEqual(listede(await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, bolum.a1, db)), [[urun.havlu, 6, false]]);

    assert.deepEqual(await tasi(girdi(null, bolum.a1, [[urun.bej, 7], [urun.gri, 4]])), { urun: 2, adet: 11, tekrar: false });
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 7, yok: 3 });
    await tasi(girdi(bolum.a1, bolum.a2, [[urun.bej, 5], [urun.havlu, 6]]), kisi.mudur);
    assert.deepEqual(await Promise.all(mallar().map((u) => dagilim(depo.arka, u))), [{ "Raf A1": 2, "Raf A2": 5, yok: 3 }, { "Raf A1": 4 }, { "Raf A2": 6 }]);
    await tasi(girdi(bolum.a2, null, [[urun.bej, 5]]));
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 2, yok: 8 });
    const satirlar = (await defter()).filter((x) => x.islemId !== null);
    assert.ok(satirlar.every((x) => x.belgeId === null));
    assert.deepEqual(satirlar.slice(2, 6).map((x) => [x.bolumId, x.urunId, x.miktar]), [[bolum.a1, urun.bej, -5], [bolum.a2, urun.bej, 5], [bolum.a1, urun.havlu, -6], [bolum.a2, urun.havlu, 6]]);
    assert.equal(await oteki(), once, "kasanın özeti, belgeler ve okutmalar olduğu gibi");
    const g = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Bölümler arası taşındı")).orderBy(desc(s.activityLog.id));
    assert.deepEqual(g.map((x) => x.detail), ["Arka depo: Raf A2 → Bölümsüz, 1 ürün, 5 adet", "Arka depo: Raf A1 → Raf A2, 2 ürün, 11 adet", "Arka depo: Bölümsüz → Raf A1, 2 ürün, 11 adet"]);
  });

  test("ret hiçbir satır yazmaz: aynı yer, başka deponun ve mağazanın bölümü ve ürünü, yetmeyen adet, bozuk liste, kapalı özellik", async () => {
    await yazmadanRed(girdi(bolum.a1, bolum.a1, [[urun.bej, 1]]), BOLUM_AYNI);
    await yazmadanRed(girdi(null, null, [[urun.bej, 1]]), BOLUM_AYNI);
    await yazmadanRed(girdi(bolum.a1, bolum.ust, [[urun.bej, 1]]), BOLUM_YOK);
    await yazmadanRed(girdi(bolum.mombasa, bolum.a1, [[urun.bej, 1]]), BOLUM_YOK);
    await yazmadanRed(girdi(bolum.mombasa, null, [[urun.bej, 1]], { depoId: depo.mombasa }), DEPO_YOK);
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 1], [urun.mombasa, 1]]), magazaHata.tr.katalog.urunYok);
    // Birinci ürün yetse de ikincisi yetmeyince hiçbiri
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 2], [urun.gri, 5]]), bolumYetmiyor("Duvet Cover Grey", 4));
    await yazmadanRed(girdi(null, bolum.a2, [[urun.bej, 9]]), bolumYetmiyor("Duvet Cover Beige", 8));
    await yazmadanRed(girdi(bolum.a3, bolum.a2, [[urun.bej, 1]]), bolumYetmiyor("Duvet Cover Beige", 0));
    await yazmadanRed(girdi(bolum.a1, bolum.a2, []), magazaHata.tr.depoBolumu.satirYok);
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 0]]), magazaHata.tr.depoBolumu.adetGecersiz);
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 1.5]]), magazaHata.tr.depoBolumu.adetGecersiz);
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 1], [urun.bej, 1]]), magazaHata.tr.belge.bilgiGecersiz);
    await yazmadanRed({ ...girdi(bolum.a1, bolum.a2, [[urun.bej, 1]]), islemId: "1" }, magazaHata.tr.belge.bilgiGecersiz);
    await yazmadanRed(girdi(bolum.a1, bolum.a2, Array.from({ length: TASIMA_SATIR_EN_COK + 1 }, (_, i) => [i + 1, 1])), magazaHata.tr.depoBolumu.satirCok(TASIMA_SATIR_EN_COK));
    await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, "nairobi"));
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 1]]), DEPO_KAPALI);
    await red(y.tasimaDepolari(kisi.personel, "nairobi", db), DEPO_KAPALI);
    await db.update(s.branches).set({ features: MAGAZA.features }).where(eq(s.branches.id, "nairobi"));
  });

  test("yinelenen islemId: aynı liste ikinci kez yazılmaz (sırası başka, stok bitmiş, sayım açılmış olsa da), başka liste reddedilir", async () => {
    const g = girdi(bolum.a1, bolum.a2, [[urun.bej, 2], [urun.gri, 4]]);
    assert.deepEqual(await tasi(g), { urun: 2, adet: 6, tekrar: false });
    const once = JSON.stringify(await defter());
    // Kaynak boşaldı: yeni istek reddedilir, aynı istek yine başarı
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 2]]), bolumYetmiyor("Duvet Cover Beige", 0));
    assert.deepEqual(await tasi({ ...g, islemId: g.islemId.toUpperCase(), satirlar: [...g.satirlar].reverse() }), { urun: 2, adet: 6, tekrar: true });
    for (const baska of [girdi(bolum.a1, bolum.a2, [[urun.bej, 2]], g), girdi(bolum.a1, bolum.a2, [[urun.bej, 1], [urun.gri, 4]], g), girdi(bolum.a1, bolum.a3, [[urun.bej, 2], [urun.gri, 4]], g), girdi(bolum.a2, bolum.a1, [[urun.bej, 2], [urun.gri, 4]], g)])
      await yazmadanRed({ ...baska, islemId: g.islemId, depoId: depo.arka }, BOLUM_ISLEM_FARKLI);
    const { id } = await b.belgeAc(kisi.mudur, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.arka }, db);
    assert.deepEqual(await tasi(g), { urun: 2, adet: 6, tekrar: true });
    await b.belgeyiIptalEt(kisi.mudur, id, "deneme", db);
    assert.equal(JSON.stringify(await defter()), once);
    // Aynı istek iki kez aynı anda: bir kez yazılır, ikisi de başarılı
    const iki = girdi(bolum.a2, bolum.a1, [[urun.bej, 2], [urun.gri, 4]]);
    const r = await Promise.all([tasi(iki), tasi(iki)]);
    assert.deepEqual(r.map((x) => x.tekrar).sort(), [false, true]);
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A1": 4 });
  });

  test("son adedi iki kişi aynı anda taşıyamaz: biri taşır, öteki kaç kaldığını okur", async () => {
    const r = await Promise.allSettled([tasi(girdi(bolum.a1, bolum.a2, [[urun.gri, 4]])), tasi(girdi(bolum.a1, bolum.a3, [[urun.gri, 4]]), kisi.mudur)]);
    assert.deepEqual(r.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message, bolumYetmiyor("Duvet Cover Grey", 0));
    const pay = await dagilim(depo.arka, urun.gri);
    assert.equal(Object.values(pay).reduce((t, q) => t + q, 0), 4);
    await tasi(girdi("Raf A2" in pay ? bolum.a2 : bolum.a3, bolum.a1, [[urun.gri, 4]]));
  });

  test("depoda açık sayım varken taşınmaz, bitene kadar her adımda; ret miktardan önce, adet söylemez", async () => {
    const { id } = await b.belgeAc(kisi.mudur, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.arka }, db);
    const g = girdi(bolum.a1, bolum.a2, [[urun.bej, 9_999]]);
    for (const durum of ["sayiliyor", "kasada", "incelemede", "onaylandi"] as const) {
      await db.update(s.magazaStokBelgeleri).set({ durum }).where(eq(s.magazaStokBelgeleri.id, id));
      await yazmadanRed(g, BOLUM_SAYIMDA);
      await yazmadanRed(g, BOLUM_SAYIMDA, kisi.mudur);
      assert.equal((await y.bolumdekiler(kisi.mudur, "nairobi", depo.arka, bolum.a1, db)).sayimda, true, durum);
    }
    await db.update(s.magazaStokBelgeleri).set({ durum: "sayiliyor" }).where(eq(s.magazaStokBelgeleri.id, id));
    const l = await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, bolum.a1, db);
    assert.deepEqual([l.urunler, l.gizli, l.sayimda], [[], true, true], "sayana adet de ürün sayısı da yok");
    // Öteki depo etkilenmez (yetkili)
    assert.equal((await y.bolumdekiler(kisi.mudur, "nairobi", depo.ust, null, db)).sayimda, false);
    await b.belgeyiIptalEt(kisi.mudur, id, "deneme", db);
    assert.equal((await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, bolum.a1, db)).urunler.length, 2);
  });

  test("satış alanının sayımında kör sayana gizli ürün listede yok ve taşınmaz; kaç tane olduğu yazmaz; yetkili taşır", async () => {
    const { id } = await b.belgeAc(kisi.mudur, "nairobi", { tur: "sayim", kapsam: "bolum", kategoriler: ["Bedroom"] }, db);
    const l = await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, bolum.a1, db);
    assert.deepEqual([listede(l), l.gizli, l.sayimda], [[], true, false]);
    assert.ok(!JSON.stringify(l).includes("Duvet"), "gizlenen ürünün adı da yanıtta yok");
    assert.equal(await y.urununBolumleri(kisi.personel, "nairobi", depo.arka, urun.bej, db), null);
    assert.deepEqual(await y.urununBolumleri(kisi.mudur, "nairobi", depo.arka, urun.bej, db), { id: urun.bej, ad: "Duvet Cover Beige", bolumler: [{ id: bolum.a1, ad: "Raf A1", adet: 2 }], eksik: 0 });
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 9_999]]), BOLUM_SAYIMDA);
    // Kapsamdaki ürün listeden çıkınca öteki taşınır
    await yazmadanRed(girdi(bolum.a2, bolum.a1, [[urun.havlu, 1], [urun.bej, 1]]), BOLUM_SAYIMDA);
    await tasi(girdi(bolum.a2, bolum.a1, [[urun.havlu, 1]]));
    await tasi(girdi(bolum.a1, bolum.a2, [[urun.havlu, 1]]));
    await tasi(girdi(bolum.a1, bolum.a2, [[urun.bej, 1]]), kisi.mudur);
    await tasi(girdi(bolum.a2, bolum.a1, [[urun.bej, 1]]), kisi.mudur);
    await b.belgeyiIptalEt(kisi.mudur, id, "deneme", db);
  });

  test("onaylı mal kabul kasayı beklerken ürünü taşınmaz, öteki ürün taşınır; belge uygulanınca taşınır", async () => {
    const id = await malKabul(depo.arka, [[urun.bej, 5, bolum.a3]]);
    const l = await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, bolum.a1, db);
    assert.deepEqual([listede(l), l.bekleyen], [[[urun.bej, 2, true], [urun.gri, 4, false]], 1]);
    assert.equal((await y.bolumdekiler(kisi.personel, "nairobi", depo.ust, null, db)).bekleyen, 0, "yalnız belgenin deposu");
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.gri, 1], [urun.bej, 1]]), bolumKasaBekliyor("Duvet Cover Beige"));
    await tasi(girdi(bolum.a1, bolum.a2, [[urun.gri, 1]]));
    await uygula(id);
    await tasi(girdi(bolum.a3, bolum.a1, [[urun.bej, 5]]));
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 7, yok: 8 });
  });

  test("kasa kapalıyken onaylı çıkış ve transfer: kaynak ve hedef depoda ürün taşınmaz, çıkan mal yine doğru bölümden düşer", async () => {
    const id = await cikis(depo.arka, urun.bej, 6, bolum.a1);
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 7]]), bolumKasaBekliyor("Duvet Cover Beige"));
    await uygula(id);
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 1, yok: 8 });
    const tr = (await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", depo: depo.arka, hedefDepo: depo.ust }, db)).id;
    await okut(tr, urun.havlu, 2, bolum.ust);
    await tamamla(tr);
    await yazmadanRed(girdi(bolum.a2, bolum.a1, [[urun.havlu, 1]]), bolumKasaBekliyor("Towel White"));
    await yazmadanRed(girdi(null, bolum.ust, [[urun.havlu, 1]], { depoId: depo.ust }), bolumKasaBekliyor("Towel White"));
    await uygula(tr);
    assert.deepEqual([await dagilim(depo.arka, urun.havlu), await dagilim(depo.ust, urun.havlu)], [{ "Raf A2": 4 }, { "Raf A1": 2 }]);
  });

  test("kasanın özeti bildirimden önce gelirse: belge bekler, ürün taşınmaz; bildirimden sonra eksi Bölümsüz bölümden düzelir", async () => {
    // Bölümü söylenmeden, ürün iki bölümdeyken çıkan mal Bölümsüz'ü eksiye düşürür
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A1": 3, "Raf A2": 1 });
    const id = await cikis(depo.arka, urun.gri, 2);
    const bildirim = await uygula(id, true);
    await ozetYaz();
    const l = await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, bolum.a1, db);
    assert.deepEqual(listede(l).find(([u]) => u === urun.gri), [urun.gri, 3, true]);
    await yazmadanRed(girdi(bolum.a1, null, [[urun.gri, 2]]), bolumKasaBekliyor("Duvet Cover Grey"));
    await b.kasaUygulandiYaz("nairobi", bildirim, db);
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A1": 3, "Raf A2": 1, yok: -2 });
    // Eksi Bölümsüz'den alınmaz, listede de yok
    await yazmadanRed(girdi(null, bolum.a1, [[urun.gri, 1]]), bolumYetmiyor("Duvet Cover Grey", 0));
    assert.ok(!(await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, null, db)).urunler.some((x) => x.id === urun.gri));
    // Eksik adet o anki defterden okunur: iki bölümden parça parça düzelir, her adımda kalan yazar, bitince sıfır
    const durum = async () => {
      const x = (await y.urununBolumleri(kisi.personel, "nairobi", depo.arka, urun.gri, db))!;
      return [x.eksik, x.bolumler.map((r) => [r.ad, r.adet])];
    };
    assert.deepEqual(await durum(), [2, [["Raf A1", 3], ["Raf A2", 1]]]);
    await tasi(girdi(bolum.a2, null, [[urun.gri, 1]]));
    assert.deepEqual(await durum(), [1, [["Raf A1", 3]]]);
    await tasi(girdi(bolum.a1, null, [[urun.gri, 1]]));
    assert.deepEqual(await durum(), [0, [["Raf A1", 2]]]);
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A1": 2 });
    await tasi(girdi(bolum.a1, bolum.a2, [[urun.gri, 1]]));
  });

  test("düzeltme o anki eksiği aşmaz: iki kişi aynı eksiği iki bölümden düzeltemez; yinelenen istek yine başarı; sayım miktardan önce", async () => {
    await uygula(await malKabul(depo.arka, [[urun.gri, 6, bolum.a1]]));
    await tasi(girdi(bolum.a1, bolum.a2, [[urun.gri, 3]]));
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A1": 4, "Raf A2": 4 });
    await uygula(await cikis(depo.arka, urun.gri, 2));
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A1": 4, "Raf A2": 4, yok: -2 });
    const duzelt = (bolumId: number, adet: number, eksik = adet) => girdi(bolumId, null, [[urun.gri, adet]], { duzeltme: { urunId: urun.gri, adet: eksik } });
    const iki = [duzelt(bolum.a1, 2), duzelt(bolum.a2, 2)];
    const r = await Promise.allSettled([tasi(iki[0]), tasi(iki[1], kisi.mudur)]);
    assert.deepEqual(r.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message, bolumDuzeltmeBitti("Duvet Cover Grey"));
    const pay = await dagilim(depo.arka, urun.gri);
    assert.deepEqual([pay.yok, Object.values(pay).sort()], [undefined, [2, 4]]);
    assert.deepEqual(await tasi(iki[r.findIndex((x) => x.status === "fulfilled")]), { urun: 1, adet: 2, tekrar: true });
    // Düzeltme olmayan taşıma Bölümsüz'e her zaman yapılır
    const dolu = pay["Raf A1"] === 4 ? bolum.a1 : bolum.a2;
    await tasi(girdi(dolu, null, [[urun.gri, 1]]));
    await tasi(girdi(null, dolu, [[urun.gri, 1]]));

    // Eksiğin bir kısmını başkası düzelttiyse kalan yazar; eksikten çoğu, eksik görüldüğü kadarsa taşınır
    await uygula(await cikis(depo.arka, urun.gri, 3));
    await tasi(duzelt(dolu, 1));
    await yazmadanRed(duzelt(dolu, 3), bolumDuzeltmeAz("Duvet Cover Grey", 2));
    const { id } = await b.belgeAc(kisi.mudur, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.arka }, db);
    await yazmadanRed(duzelt(dolu, 3), BOLUM_SAYIMDA);
    await b.belgeyiIptalEt(kisi.mudur, id, "deneme", db);
    await tasi(duzelt(dolu, 3, 2));
    assert.equal((await dagilim(depo.arka, urun.gri)).yok, 1);
  });

  test("stoğu olan bölüm boşaltılınca arşivlenir; arşivdeki bölüm hedef olmaz; arşivde stoğu kalan bölümden ve depodan alınır", async () => {
    await red(y.bolumArsivle(kisi.mudur, "nairobi", depo.arka, bolum.a2, db), /./);
    const icinde = (await y.bolumdekiler(kisi.mudur, "nairobi", depo.arka, bolum.a2, db)).urunler;
    await tasi(girdi(bolum.a2, bolum.a1, icinde.map((x) => [x.id, x.adet])), kisi.mudur);
    await y.bolumArsivle(kisi.mudur, "nairobi", depo.arka, bolum.a2, db);
    await yazmadanRed(girdi(bolum.a1, bolum.a2, [[urun.bej, 1]]), BOLUM_ARSIVDE);
    assert.deepEqual((await y.tasimaDepolari(kisi.personel, "nairobi", db))[0].bolumler.map((x) => x.ad), ["Raf A1", "Raf A3"], "boş arşiv seçenekte yok");
    // Çevrimdışı telefonun arşivdeki bölüme okuttuğu mal
    await db.insert(s.magazaStokBolumHareketleri).values({ branchId: "nairobi", bolumId: bolum.a2, urunId: urun.bej, miktar: 3, islemId: randomUUID(), an: new Date() });
    assert.deepEqual((await y.tasimaDepolari(kisi.personel, "nairobi", db))[0].bolumler.map((x) => [x.ad, x.arsiv]), [["Raf A1", false], ["Raf A2", true], ["Raf A3", false]]);
    await tasi(girdi(bolum.a2, bolum.a3, [[urun.bej, 3]]));
    // Arşivdeki depoda stok kaldıysa yalnız Bölümsüz'e
    await db.update(s.magazaDepolari).set({ arsivlendiAt: new Date() }).where(eq(s.magazaDepolari.id, depo.ust));
    assert.deepEqual((await y.tasimaDepolari(kisi.personel, "nairobi", db)).map((x) => [x.ad, x.arsiv]), [["Arka depo", false], ["Üst kat", true]]);
    await yazmadanRed(girdi(null, bolum.ust, [[urun.havlu, 1]], { depoId: depo.ust }), DEPO_ARSIVDE);
    await tasi(girdi(bolum.ust, null, [[urun.havlu, 2]], { depoId: depo.ust }));
    assert.deepEqual(await dagilim(depo.ust, urun.havlu), { yok: 2 });
  });

  test("çok ürünlü taşıma tek işlemde yazılır; bölüm defterinden hiçbir satır silinmez ya da değişmez", async () => {
    const once = await defter();
    const N = 1_200;
    const kimlikler = await db
      .insert(s.perakendeUrunler)
      .values(Array.from({ length: N }, (_, i) => ({ branchId: "nairobi", ad: `Ürün ${i}`, fiyat: 100, kdvKodu: "A", satisBirimi: "adet" }) as typeof s.perakendeUrunler.$inferInsert))
      .returning({ id: s.perakendeUrunler.id });
    const o = s.magazaStokOzetleri;
    const [onceki] = await db.select().from(o).where(and(eq(o.branchId, "nairobi"), eq(o.egitim, false)));
    await db.update(o).set({ depoBakiyeleri: [...(onceki.depoBakiyeleri as [number, number, number][]), ...kimlikler.map((x) => [depo.arka, x.id, 3] as [number, number, number])] }).where(and(eq(o.branchId, "nairobi"), eq(o.egitim, false)));
    const l = await y.bolumdekiler(kisi.personel, "nairobi", depo.arka, null, db);
    assert.ok(l.urunler.length >= N);
    const g = girdi(null, bolum.a1, kimlikler.map((x) => [x.id, 3]));
    assert.deepEqual(await tasi(g), { urun: N, adet: 3 * N, tekrar: false });
    assert.deepEqual(await tasi(g), { urun: N, adet: 3 * N, tekrar: true });
    const [{ n }] = await db.select({ n: count() }).from(s.magazaStokBolumHareketleri).where(eq(s.magazaStokBolumHareketleri.islemId, g.islemId));
    assert.equal(n, N);
    assert.deepEqual((await defter()).slice(0, once.length), once);
  });
});
