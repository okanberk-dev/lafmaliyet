// Bölüm sayımı (docs/MAGAZA-STOK.md › Bölüm sayımı) gerçek eylemlerle, gerçek Postgres'te; kasa zamanlı bir benzetimdir
// (tests/helpers/zamanli-kasa.ts). Saf eşi tests/bolum-sayimi.test.ts.
// - tarifin örnek tablosu (docs/planlar/kalan/bolum-sayimi.md §4.4), aynı belgeden üç yanıt, mesajların iki sırası;
// - binden çok tohumlu ürün senaryosu, raflarda gerçekten duran malla karşılaştırılır;
// - bitişin sorduğu her şey, geç gelen okutma, baştan say, sayımdan çıkar, kasanın kabul etmediği rakam;
// - kasaya giden biçim, kör sayım, arşiv, deneme kipi, ürünün yeri; öbür sayımların çıktısı değişmez.
//
// BOLUM_SAYIMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/bolum-sayimi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, test } from "node:test";

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { bolumOnayBulgulari, onayEngeli, onayiHesapla, type BolumOnayCevaplari } from "../src/lib/perakende/bolum-onayi";
import { BOLUM_ACIK_BELGE, BOLUM_ARSIVDE, BOLUM_YOK } from "../src/lib/perakende/depo-bolumu";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { gerekenIsaretler } from "../src/lib/perakende/onay-noktalari";
import * as s from "../src/server/db/schema";
import { bolumBelgeleriniYanitla } from "./helpers/bakilmis-onay";
import { A, B, ORNEKLER, rastgele } from "./helpers/bolum-dunyasi";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.BOLUM_SAYIMI_TEST_DATABASE_URL;
const DB_NAME = `lm_bolum_sayimi_${process.pid}`;
const KASA = "KASA-nairobi-B1";
const SUBE = "nairobi";
const M = magazaHata.tr.belge.bolumSayimi;
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
type Satir = [urun: number, adet: number, bolum?: number | null];

describe("bölüm sayımı, veritabanında", { skip: !SERVER_URL && "BOLUM_SAYIMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let bs: typeof import("../src/server/perakende/bolum-sayimi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let ry: typeof import("../src/server/perakende/raf-yeri");
  let kasa: ZamanliKasa;
  const kisi = {} as Record<"mudur" | "personel", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "bolum-sayimi-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    await db.insert(s.branches).values({ id: SUBE, name: "Nairobi", sortOrder: 4, ...MAGAZA });
    const u = async (name: string, email: string, role: Rol): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId: SUBE, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId: SUBE };
    };
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff");
    b = await import("../src/server/perakende/stok-belgesi");
    bs = await import("../src/server/perakende/bolum-sayimi");
    y = await import("../src/server/perakende/depo-bolumu");
    ry = await import("../src/server/perakende/raf-yeri");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
    kasa = new ZamanliKasa(db, SUBE, KASA, { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // Düşen test açık sayım bırakır, şubede tek açık sayım olur: sonrakiler onun yüzünden düşmesin
  afterEach(async () => {
    const t = s.magazaStokBelgeleri;
    await db.update(t).set({ durum: "iptal" }).where(and(eq(t.branchId, SUBE), inArray(t.durum, ["sayiliyor", "kasada", "incelemede", "onaylandi"])));
  });

  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.stack);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const gecmis = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const satirlarOku = (id: number) => db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId));

  // ---------------------------------------------------------------- Dünya

  let sira = 0;
  /** Sanal saat: testin başından on saat önce, dakikayla */
  const BAS = Date.now() - 10 * 3_600_000;
  const dk = (n: number) => new Date(BAS + Math.round(n * 60_000));

  /** Yeni depo ve bölümleri */
  const depoAc = async (n: number) => {
    const [d] = await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: `Depo ${++sira}` }).returning({ id: s.magazaDepolari.id });
    const l = await db
      .insert(s.magazaDepoBolumleri)
      .values(Array.from({ length: n }, (_, i) => ({ branchId: SUBE, depoId: d.id, ad: `Raf ${String.fromCharCode(65 + (i % 26))}${i > 25 ? i : ""}` })))
      .returning({ id: s.magazaDepoBolumleri.id });
    return { id: d.id, bolum: l.map((x) => x.id) };
  };
  const urunAc = async (n = 1, ek: Partial<typeof s.perakendeUrunler.$inferInsert> = {}) =>
    (
      await db
        .insert(s.perakendeUrunler)
        .values(Array.from({ length: n }, () => ({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `86${String(sira).padStart(11, "0")}`, fiyat: 1_000_00, ...ek })))
        .returning({ id: s.perakendeUrunler.id })
    ).map((x) => x.id);
  /** Başlangıç stoğu: bölümlerin kaydı (taşımayla yazılmış gibi) ve Bölümsüz */
  const baslangic = async (depo: number, l: { urun: number; bolumler: [number, number][]; bolumsuz: number }[], an = -60) => {
    const satirlar = l.flatMap((x) => x.bolumler.filter(([, n]) => n).map(([bolumId, miktar]) => ({ branchId: SUBE, bolumId, urunId: x.urun, islemId: randomUUID(), miktar, an: dk(an) })));
    if (satirlar.length) await db.insert(s.magazaStokBolumHareketleri).values(satirlar);
    for (const x of l) kasa.oyna(depo, x.urun, dk(an).getTime(), x.bolumsuz + x.bolumler.reduce((a, [, n]) => a + n, 0));
    await kasa.ozet();
  };
  const CIHAZ = "telefon-otieno-1";
  /** Okutmalar; `an` dakika, verilmezse şimdi */
  const okut = async (belge: number, l: Satir[], an?: number, o: { kim?: Kisi; cihaz?: string; barkod?: string } = {}) => {
    const gonderim = new Date().toISOString();
    const zaman = an === undefined ? gonderim : dk(an).toISOString();
    const olaylar = l.map(([urunId, adet, bolumId]) => ({ id: randomUUID(), zaman, adet, ...(o.barkod ? { barkod: o.barkod } : { urunId }), ...(bolumId === undefined ? {} : { bolumId }) }));
    for (let i = 0; i < olaylar.length; i += 200) {
      const parti = olaylar.slice(i, i + 200);
      const r = await b.okutmalariYaz(o.kim ?? kisi.personel, belge, { cihaz: o.cihaz ?? CIHAZ, cihazAdi: "Zebra 1", gonderim, olaylar: parti }, db);
      assert.equal(r.yazilan, parti.length, JSON.stringify(r));
    }
    return olaylar.map((x) => x.id);
  };
  const erkenAc = (id: number) => db.update(s.magazaStokBelgeleri).set({ acildiAt: dk(-30) }).where(eq(s.magazaStokBelgeleri.id, id));
  /** Deponun mal belgesi, `an` dakikasında tamamlanmış: artı mal kabul, eksi çıkış */
  const malBelgesi = async (depo: number, l: Satir[], an: number) => {
    const giris = l[0][1] > 0;
    const id = (await b.belgeAc(kisi.mudur, SUBE, giris ? { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo } : { tur: "cikis", neden: "hasar", depo }, db)).id;
    await erkenAc(id);
    await okut(id, l.map(([u, n, x]) => [u, Math.abs(n), x ?? null]), an, { kim: kisi.mudur });
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, l.map(([u]) => u));
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(an) }).where(eq(s.magazaStokBelgeleri.id, id));
    return id;
  };
  const mal = async (depo: number, l: Satir[], an: number) => {
    const id = await malBelgesi(depo, l, an);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  const sayimAc = async (depo: number, bolumler: number[], kim = kisi.personel) => {
    const { id } = await b.belgeAc(kim, SUBE, { tur: "sayim", kapsam: "bolum", depo, bolumler }, db);
    await erkenAc(id);
    return id;
  };
  const bitir = (id: number) => b.sayimiBitir(kisi.personel, id, db);
  const bosDe = (id: number, ...bolumler: number[]) => bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: bolumler.map((x) => ({ id: x, durum: "bos" as const })) }, db);
  /** Onay ekranını okuyup yanıtlayan ve bütün kutuları işaretleyen yetkili; belge sorusuna kasanın yanıtını verir (tests/bolum-sayimi-belgeleri-db.test.ts) */
  const ekran = async (id: number, c: BolumOnayCevaplari = {}) => {
    const o = (await bs.bolumOnayiOku(kisi.mudur, id, SUBE, db))!;
    assert.ok(o, "onay ekranı açık");
    const satirlar = onayiHesapla(o.satirlar, c, o.tamami);
    const bilinmeyenler = await b.bilinmeyenBarkodlar(db, id);
    return { o, satirlar, engel: onayEngeli(satirlar, c, o.tamami), ...bolumOnayBulgulari(satirlar, { onceki: new Map(o.onceki), telefonlar: o.telefonlar, yolda: o.yolda, bilinmeyenler }) };
  };
  const onayla = async (id: number, c: BolumOnayCevaplari = {}, bakilan?: string[]) => {
    await bolumBelgeleriniYanitla(bs, kisi.mudur, id, db);
    const { surum } = await belgeOku(id);
    const e = await ekran(id, c);
    return b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum, bakilan: bakilan ?? e.isaretler, bolum: c as Parameters<typeof b.sayimiOnayla>[2]["bolum"] }, db);
  };
  /** Ürünün deponun bölümlerindeki stoğu, Bölümsüz'ü ve toplamı */
  const durum = async (depo: { id: number; bolum: number[] }, urun: number) => {
    const kayit = (await y.bolumBakiyeleri(db, SUBE, { depoIds: [depo.id], urunIds: [urun] })).get(depo.id)?.get(urun) ?? new Map<number, number>();
    const bolumler = depo.bolum.map((x) => kayit.get(x) ?? 0);
    const toplam = kasa.stok(depo.id, urun);
    return { bolumler, bolumsuz: toplam - bolumler.reduce((a, n) => a + n, 0), toplam };
  };
  const bekle = async (depo: { id: number; bolum: number[] }, urun: number, bolumler: number[], bolumsuz: number, ad: string) =>
    assert.deepEqual(await durum(depo, urun), { bolumler, bolumsuz, toplam: bolumsuz + bolumler.reduce((a, n) => a + n, 0) }, ad);
  const iptal = (id: number) => b.belgeyiIptalEt(kisi.mudur, id, "Sınama bitti", db);

  // ---------------------------------------------------------------- Örnek tablosu

  test("tarifin örnek tablosu gerçek eylemlerle: D, kasaya giden toplam, işaret ve bölümlerin son hali", async () => {
    for (const [no, once, belgeler, farklar, toplamlar, sonra, isaretler] of ORNEKLER) {
      const depo = await depoAc(2);
      const [urun] = await urunAc();
      const bolum = (i: number) => depo.bolum[i === A ? 0 : 1];
      await baslangic(depo.id, [{ urun, bolumler: [[bolum(A), once[0]], [bolum(B), once[1]]], bolumsuz: once[2] }]);
      for (const [i, x] of belgeler.entries()) {
        const sayilan = [...new Set([...x.okutma.map((o) => o[0]), ...(x.gezildi ?? []).map((g) => g[0])])];
        const id = await sayimAc(depo.id, sayilan.map(bolum));
        if (x.okutma.length) await okut(id, x.okutma.map(([n, adet]) => [urun, adet, bolum(n)]));
        const bos = sayilan.filter((n) => !x.okutma.some((o) => o[0] === n));
        if (bos.length) await bosDe(id, ...bos.map(bolum));
        await bitir(id);
        await kasa.sonuc(id);
        const c = { bulunamayan: x.cevap ?? null, kalan: x.kalan ?? ("birak" as const) };
        const { isaretler: gereken } = await ekran(id, c);
        assert.equal(gereken.some((g) => g.startsWith("baska:")), isaretler?.[i] ?? false, `örnek ${no}: işaret`);
        if (gereken.length) await red(onayla(id, c, []), magazaHata.tr.belge.onay.bakilmadi);
        await onayla(id, c);
        const giden = (await kasa.cikti(id)).c;
        assert.equal(giden.sifirla, undefined, `örnek ${no}: kasaya sıfırlama gitmez`);
        assert.deepEqual(giden.satirlar.map((r) => [r[0], r[3], r[5]]), [[urun, toplamlar[i], farklar[i]]], `örnek ${no}: giden satır`);
        assert.equal(await kasa.uygula(id), "uygulandi");
      }
      await bekle(depo, urun, sonra.slice(0, 2), sonra[2], `örnek ${no}`);
    }
  });

  test("örnek 9a: bulunmayan ürün olduğu gibi bırakılır; satır kasaya gitmez, belge biter", async () => {
    const depo = await depoAc(2);
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [[depo.bolum[0], 5], [depo.bolum[1], 4]], bolumsuz: 0 }]);
    const id = await sayimAc(depo.id, [depo.bolum[0]]);
    await bosDe(id, depo.bolum[0]);
    await bitir(id);
    await kasa.sonuc(id);
    await red(onayla(id), M.bulunamayan(1));
    await onayla(id, { bulunamayan: "birak" });
    assert.deepEqual((await kasa.cikti(id)).c.satirlar, []);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, urun, [5, 4], 0, "9a");
  });

  test("ürün başına yanıt: bütün belgenin yanıtından önce gelir", async () => {
    const depo = await depoAc(1);
    const l = await urunAc(3);
    await baslangic(depo.id, l.map((urun) => ({ urun, bolumler: [[depo.bolum[0], 3]], bolumsuz: 0 })));
    const id = await sayimAc(depo.id, depo.bolum);
    await okut(id, [[l[0], 3]]);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id, { bulunamayan: "bolumsuz", urunler: [[l[2], "sifirla"]], kalan: "birak" });
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, l[0], [3], 0, "sayılan");
    await bekle(depo, l[1], [0], 3, "Bölümsüz'e");
    await bekle(depo, l[2], [0], 0, "sıfırlandı");
  });

  // ---------------------------------------------------------------- Hareketler

  for (const onceUygulandi of [true, false]) {
    test(`14, 15, 23: okutmadan sonraki hareket korunur (belge sayımdan ${onceUygulandi ? "önce" : "sonra"} uygulandı)`, async () => {
      const depo = await depoAc(2);
      const [u14, u15, u23] = await urunAc(3);
      const [x, z] = depo.bolum;
      await baslangic(depo.id, [
        { urun: u14, bolumler: [[x, 5], [z, 4]], bolumsuz: 0 },
        { urun: u15, bolumler: [[x, 5], [z, 4]], bolumsuz: 0 },
        { urun: u23, bolumler: [], bolumsuz: 10 },
      ]);
      const id = await sayimAc(depo.id, [x]);
      await okut(id, [[u14, 3], [u15, 3], [u23, 10]], 10);
      await bitir(id);
      await kasa.sonuc(id);
      const giris = await malBelgesi(depo.id, [[u14, 5, x]], 20);
      const cikis = await malBelgesi(depo.id, [[u15, -2, x], [u23, -4, x]], 21);
      if (onceUygulandi) for (const m of [giris, cikis]) await kasa.uygula(m);
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
      if (!onceUygulandi) for (const m of [cikis, giris]) await kasa.uygula(m);
      await bekle(depo, u14, [8, 4], 0, "14");
      await bekle(depo, u15, [1, 4], 0, "15");
      await bekle(depo, u23, [6, 0], 0, "23");
    });
  }

  test("16, 19, 22: sayım sürerken adıyla giren, henüz rafa konmamış ve kaydı boş bölümden çıkan mal", async () => {
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [u16, u19, u22] = await urunAc(3);
    await baslangic(depo.id, [
      { urun: u16, bolumler: [[x, 3], [z, 4]], bolumsuz: 0 },
      { urun: u19, bolumler: [[x, 3], [z, 4]], bolumsuz: 0 },
      { urun: u22, bolumler: [], bolumsuz: 10 },
    ]);
    const id = await sayimAc(depo.id, [x, z]);
    await okut(id, [[u16, 3, x], [u19, 3, x], [u22, 6, x]], 10);
    await mal(depo.id, [[u16, 5, z], [u19, 5, null]], 12);
    await mal(depo.id, [[u22, -2, x]], 13);
    await okut(id, [[u16, 9, z], [u19, 4, z], [u22, 4, z]], 15);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id, { kalan: "eksik" });
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, u16, [3, 9], 0, "16");
    await bekle(depo, u19, [3, 4], 5, "19: bölümsüz giren malın kalanı eksik sayılmaz");
    await bekle(depo, u22, [4, 4], 0, "22");
  });

  test("17: bölümü yazılmadan giren mal; baştan sayılınca 12, eski okutmayla toplanıp 24 değil; geç gelen eski okutma sayılmaz", async () => {
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [urun, obur] = await urunAc(2);
    await baslangic(depo.id, [
      { urun, bolumler: [[x, 3], [z, 4]], bolumsuz: 0 },
      { urun: obur, bolumler: [[x, 2]], bolumsuz: 0 },
    ]);
    const id = await sayimAc(depo.id, [x, z]);
    await okut(id, [[urun, 3, x], [obur, 2, x]], 10);
    await mal(depo.id, [[urun, 5, null]], 12);
    await okut(id, [[urun, 9, z]], 15);
    await bitir(id);
    await kasa.sonuc(id);
    const e = await ekran(id);
    assert.deepEqual(e.engel, { ne: "yeniden", urun: 1 });
    await red(onayla(id), M.yeniden(1));
    const { surum } = await belgeOku(id);
    await red(bs.urunleriBastanSay(kisi.personel, id, { surum, urunler: [urun] }, db), /.+/);
    await bs.urunleriBastanSay(kisi.mudur, id, { surum, urunler: [urun] }, db);
    assert.equal((await belgeOku(id)).durum, "sayiliyor");
    assert.match((await gecmis()).detail ?? "", /1 ürün .*, 2 okutma geri alındı/);
    // Yeniden okutulmadan bitmez; adet ve stok söylenmez
    await red(bitir(id), M.yenidenBekliyor((await db.select({ ad: s.perakendeUrunler.ad }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, urun)))[0].ad));
    await okut(id, [[urun, 3, x]]);
    await okut(id, [[urun, 9, z]], undefined, { cihaz: "telefon-wanjiru-2", kim: kisi.mudur });
    await bitir(id);
    await kasa.sonuc(id);
    // İkinci telefonun kuyruğunda kalmış, baştan say denmeden önceki okutma
    await okut(id, [[urun, 9, z]], 16, { cihaz: "telefon-wanjiru-2", kim: kisi.mudur });
    assert.equal((await belgeOku(id)).durum, "kasada", "geç okutma belgeyi kasaya döndürür, sayımı açmaz");
    await kasa.sonuc(id);
    const son = await ekran(id);
    assert.equal(son.o.eskiOkutma, 1);
    assert.equal(son.engel, null);
    await onayla(id, { kalan: "eksik" });
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, urun, [3, 9], 0, "17");
    await bekle(depo, obur, [2, 0], 0, "öbür ürün baştan sayılmadı");
  });

  test("baştan sayılan ürün hiçbir bölümde yok: söylenince sayım biter, bölümlerinden düşer; sonra okutulursa yanıt düşer", async () => {
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [urun, obur] = await urunAc(2);
    await baslangic(depo.id, [{ urun, bolumler: [[x, 3]], bolumsuz: 0 }, { urun: obur, bolumler: [[x, 1], [z, 1]], bolumsuz: 0 }]);
    const id = await sayimAc(depo.id, [x, z]);
    await okut(id, [[urun, 2, x], [obur, 1, x], [obur, 1, z]], 10);
    await bitir(id);
    await kasa.sonuc(id);
    await bs.urunleriBastanSay(kisi.mudur, id, { surum: (await belgeOku(id)).surum, urunler: [urun] }, db);
    await red(bs.yenidenYokYaz(kisi.personel, id, obur, true, db), M.yenidenDegil);
    await bs.yenidenYokYaz(kisi.personel, id, urun, true, db);
    const [okutma] = await okut(id, [[urun, 1, z]]);
    assert.equal((await belgeOku(id)).sayimBolumleri!.yeniden[0].yok, undefined, "okutulunca yanıt düşer");
    await b.adetDuzelt(kisi.personel, id, { olayId: okutma, yeniAdet: 0, geriAlmaId: randomUUID(), cihaz: CIHAZ, zaman: new Date().toISOString(), gonderim: new Date().toISOString() }, db);
    await red(bitir(id), /Baştan sayılacak ürün/);
    await bs.yenidenYokYaz(kisi.personel, id, urun, true, db);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id, { bulunamayan: "sifirla" });
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, urun, [0, 0], 0, "yok denen ürün");
  });

  // ---------------------------------------------------------------- Bitiş

  test("bitiş: yanıtsız bölüm, bölümü yazılmamış ve sayımda olmayan bölümdeki okutma; hepsi boş depo; sayılmayan bölüme dokunulmaz", async () => {
    const depo = await depoAc(3);
    const baska = await depoAc(1);
    const [x, z, w] = depo.bolum;
    const [urun, obur] = await urunAc(2);
    await baslangic(depo.id, [{ urun, bolumler: [[x, 5], [z, 4], [w, 3]], bolumsuz: 0 }, { urun: obur, bolumler: [[z, 7]], bolumsuz: 0 }]);
    await red(b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", depo: depo.id, bolumler: [baska.bolum[0]] }, db), BOLUM_YOK);
    await red(b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", depo: depo.id }, db), magazaHata.tr.belge.kategoriEnAz);
    await red(b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", bolumler: [x] }, db), BOLUM_YOK);
    await red(b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam", depo: depo.id, bolumler: [x] }, db), M.kapsam);
    await red(b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", depo: depo.id, bolumler: [x], kategoriler: ["Bath"] }, db), M.kapsam);
    const id = await sayimAc(depo.id, [x]);
    assert.equal((await belgeOku(id)).sayimBolumleri!.varsayilan, x, "tek bölüm varsayılandır");
    await red(bitir(id), M.yanitsiz("Raf A"));
    const [, bolumsuz] = await okut(id, [[urun, 5], [urun, 1, null]]);
    await red(bitir(id), M.bolumsuzOkutma(1));
    await b.okutmaBolumuDegistir(kisi.personel, id, { okutmaId: bolumsuz }, x, db);
    await red(b.okutmaBolumuDegistir(kisi.personel, id, { okutmaId: bolumsuz }, w, db), M.sayimdaDegil);
    await okut(id, [[urun, 3, z]]);
    await red(bitir(id), M.disOkutma("Raf B"));
    await red(bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: z, durum: "bos" }] }, db), M.sayimdaDegil);
    await red(bs.sayimBolumleriniYaz(kisi.personel, id, { ekle: [baska.bolum[0]] }, db), BOLUM_YOK);
    await bs.sayimBolumleriniYaz(kisi.personel, id, { ekle: [z, w] }, db);
    assert.equal((await belgeOku(id)).sayimBolumleri!.varsayilan, null, "ikinci bölümle varsayılan biter");
    await red(bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: z, durum: "sayilmadi" }] }, db), M.okutmaVar("Raf B"));
    await red(bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: w, durum: "bitti" }] }, db), M.okutmaYok("Raf C"));
    await red(bitir(id), M.yanitsiz("Raf C"));
    await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: w, durum: "sayilmadi" }, { id: x, durum: "bitti" }] }, db);
    await bitir(id);
    await kasa.sonuc(id);
    const e = await ekran(id, { bulunamayan: "sifirla" });
    assert.equal(e.o.tamami, false, "sayılmayan bölüm var");
    assert.deepEqual(e.o.bolumler.map((r) => r.durum), ["bitti", "sayiliyor", "sayilmadi"]);
    await onayla(id, { bulunamayan: "sifirla" });
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, urun, [6, 3, 3], 0, "sayılmayan bölüm yerinde");
    await bekle(depo, obur, [0, 0, 0], 0, "bulunmayan ürün sıfırlandı");
    // Hepsi boş
    const bos = await sayimAc(depo.id, [z, w]);
    await bosDe(bos, z);
    await red(bitir(bos), M.yanitsiz("Raf C"));
    await bs.sayimBolumleriniYaz(kisi.personel, bos, { durumlar: [{ id: z, durum: "sayilmadi" }, { id: w, durum: "sayilmadi" }] }, db);
    await red(bitir(bos), M.bolumKalmadi);
    await bosDe(bos, z, w);
    await bitir(bos);
    await kasa.sonuc(bos);
    await onayla(bos, { bulunamayan: "bolumsuz" });
    assert.equal(await kasa.uygula(bos), "uygulandi");
    await bekle(depo, urun, [6, 0, 0], 6, "boş bölümler");
  });

  test("bitişten sonra gelen okutma: sayılan bölüme kasaya döner; sayılmadı denen, bölümsüz ve sayımda olmayan bölüme sayımı yeniden açar", async () => {
    const depo = await depoAc(3);
    const [x, z, w] = depo.bolum;
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [], bolumsuz: 9 }]);
    const id = await sayimAc(depo.id, [x, z]);
    await okut(id, [[urun, 4, x]], 10);
    await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: z, durum: "sayilmadi" }] }, db);
    await bitir(id);
    await kasa.sonuc(id);
    await okut(id, [[urun, 1, x]], 11);
    assert.equal((await belgeOku(id)).durum, "kasada");
    assert.equal((await satirlarOku(id))[0].sayilan, 5);
    await okut(id, [[urun, 2, z]], 12);
    let r = await belgeOku(id);
    assert.equal(r.durum, "sayiliyor");
    assert.equal(r.sayimBolumleri!.bolumler.find((q) => q.id === z)!.durum, "sayiliyor");
    assert.match((await gecmis()).detail ?? "", /sayılmadı denen bölüme okutma geldi \(Raf B\)/);
    assert.deepEqual(await satirlarOku(id), []);
    for (const [bolum, neden] of [[null, /bölümü yazılmamış okutma var \(1\)/], [w, /sayımda olmayan bölümde okutma var \(Raf C\)/]] as const) {
      await bitir(id);
      const [okutma] = await okut(id, [[urun, 1, bolum]], 13);
      r = await belgeOku(id);
      assert.equal(r.durum, "sayiliyor", String(neden));
      assert.match((await gecmis()).detail ?? "", neden);
      await b.adetDuzelt(kisi.personel, id, { olayId: okutma, yeniAdet: 0, geriAlmaId: randomUUID(), cihaz: CIHAZ, zaman: new Date().toISOString(), gonderim: new Date().toISOString() }, db);
    }
    // Bekleyen barkod bitişten sonra ürüne bağlanır
    await okut(id, [[0, 3, x]], 14, { barkod: "7770000000017" });
    await bitir(id);
    await kasa.sonuc(id);
    assert.equal((await ekran(id)).isaretler[0], "bilinmeyen:1:3");
    await db.transaction(async (tx) => {
      const belgeler = await b.acikBelgeleriKilitle(tx, SUBE);
      await tx.update(s.perakendeUrunler).set({ barkod: "7770000000017" }).where(eq(s.perakendeUrunler.id, urun));
      await b.tanitilanBarkodlariBagla(tx, kisi.mudur, SUBE, belgeler, [{ barkod: "7770000000017" }]);
    });
    assert.equal((await belgeOku(id)).durum, "kasada");
    assert.equal((await satirlarOku(id))[0].sayilan, 5 + 2 + 3);
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, urun, [8, 2, 0], 0, "geç okutmalar");
  });

  // ---------------------------------------------------------------- Onay

  test("cevaptan sonra uygulanan belge: aynı ana düşen kasaya döndürür, bölümden taşıma rakamı yeniler, bekleyen belge onayı durdurur", async () => {
    const depo = await depoAc(3);
    const [x, z, w] = depo.bolum;
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [[x, 4], [z, 4], [w, 2]], bolumsuz: 0 }]);
    const id = await sayimAc(depo.id, [x, z]);
    await okut(id, [[urun, 4, x]], 10);
    const m = await malBelgesi(depo.id, [[urun, 3, z]], 12);
    await okut(id, [[urun, 7, z]], 15);
    await bitir(id);
    await kasa.sonuc(id);
    await red(onayla(id), M.bekleyenBelge((await db.select({ ad: s.perakendeUrunler.ad }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, urun)))[0].ad, m));
    await kasa.uygula(m);
    const eski = (await belgeOku(id)).surum;
    await red(onayla(id), M.kasayaDondu);
    const r = await belgeOku(id);
    assert.equal(r.durum, "kasada");
    assert.ok(r.surum > eski, "yeni sürüm");
    assert.equal((await gecmis()).action, "Bölüm sayımı yeniden kasaya gitti");
    // Kasa yanıtlarken bir belge daha: yanıt eskidir, yeniden sorulur
    const m2 = await malBelgesi(depo.id, [[urun, -1, z]], 11);
    const gonder = await kasa.uygula(m2, { bildir: false });
    await (gonder as () => Promise<unknown>)();
    await kasa.sonuc(id);
    // Yalnız sayılmayan bölümün kaydı değişti
    await db.insert(s.magazaStokBolumHareketleri).values({ branchId: SUBE, bolumId: w, urunId: urun, islemId: randomUUID(), miktar: -1, an: dk(-20) });
    const once = (await belgeOku(id)).surum;
    if ((await belgeOku(id)).durum === "kasada") await kasa.sonuc(id);
    await red(onayla(id), M.degisti);
    const yeni = await belgeOku(id);
    assert.equal(yeni.durum, "incelemede");
    assert.ok(yeni.surum > once);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    const son = await durum(depo, urun);
    assert.deepEqual(son.bolumler, [4, 7, 1]);
  });

  test("kasa aynı rakamları iki kez kabul etmezse üçüncü kez onaylanmaz; ürün sayımdan çıkarılınca belge biter", async () => {
    const depo = await depoAc(2);
    const [x] = depo.bolum;
    const [urun, obur] = await urunAc(2);
    await baslangic(depo.id, [{ urun, bolumler: [[x, 5]], bolumsuz: 0 }, { urun: obur, bolumler: [], bolumsuz: 2 }]);
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[urun, 3], [obur, 2]], 10);
    await bitir(id);
    await kasa.sonuc(id);
    for (const kez of [1, 2]) {
      const { surum } = await onayla(id);
      await b.kasaDurumuYaz(SUBE, { belge: id, surum, kasa: KASA, neden: "yeniden_hesap", sayi: 1, anahtar: randomUUID() }, db);
      const r = await belgeOku(id);
      assert.equal(r.durum, "kasada");
      assert.equal(r.sayimBolumleri!.reddedilen!.kez, kez);
      await kasa.sonuc(id);
    }
    await red(onayla(id), M.reddedildi);
    await red(bs.urunleriSayimdanCikar(kisi.personel, id, { surum: (await belgeOku(id)).surum, urunler: [urun], cikar: true }, db), /.+/);
    await bs.urunleriSayimdanCikar(kisi.mudur, id, { surum: (await belgeOku(id)).surum, urunler: [urun], cikar: true }, db);
    assert.ok((await ekran(id)).o.satirlar.find((r) => r.urunId === urun)!.cikarildi);
    // Çıkarma, belge yeniden sayılıp kasaya gitse de durur
    await b.saymayaDevam(kisi.mudur, id, db);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id);
    assert.deepEqual((await kasa.cikti(id)).c.satirlar.map((r) => r[0]), [obur]);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, urun, [5, 0], 0, "çıkarılan ürün değişmez");
    await bekle(depo, obur, [2, 0], 0, "öbür ürün yerleşti");
  });

  test("kasada başka ürünle aynı sayılabilecek ve adetle satılmayan ürün hesaba girmez, onay ekranında görünür", async () => {
    const depo = await depoAc(1);
    const [x] = depo.bolum;
    const [ayri] = await urunAc();
    const [ilk] = await urunAc(1, { barkod: "8690000000012" });
    const [ikinci] = await urunAc(1, { sku: "8690000000012" });
    const [kumas] = await urunAc(1, { satisBirimi: "metre" });
    await baslangic(depo.id, [ayri, ilk, ikinci, kumas].map((urun) => ({ urun, bolumler: [[x, 5]], bolumsuz: 0 })));
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[ayri, 4], [ilk, 13], [ikinci, 1]], 10);
    await bitir(id);
    assert.deepEqual((await kasa.sonuc(id)).satirlar.map((r) => r[0]), [ayri]);
    const { o, isaretler } = await ekran(id);
    // Kumaş okutulmadı, adedi yazılmayan okutma yalnız ilk ikisinin
    assert.deepEqual(isaretler.map((i) => i.split(":").slice(0, 3)), [["disarida", "2", "14"]]);
    await red(onayla(id, {}, []), magazaHata.tr.belge.onay.bakilmadi);
    assert.deepEqual(new Map(o.satirlar.map((r) => [r.urunId, r.hesap.disarida ?? null])), new Map([[ayri, null], [ilk, "kasada_ortak"], [ikinci, "kasada_ortak"], [kumas, "adetsiz"]]));
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, ayri, [4], 0, "sayılan");
    for (const u of [ilk, ikinci, kumas]) await bekle(depo, u, [5], 0, "hesap dışı ürün değişmez");
  });

  test("kasada olmayan ürün: adedi yazılmaz, işaret ister; hepsi kasada yoksa onaylanmaz", async () => {
    const depo = await depoAc(1);
    const [var_, yok] = await urunAc(2);
    await baslangic(depo.id, [{ urun: var_, bolumler: [], bolumsuz: 2 }]);
    kasa.bilinmeyen.add(yok);
    const id = await sayimAc(depo.id, depo.bolum);
    await okut(id, [[yok, 3]], 10);
    await bitir(id);
    await kasa.sonuc(id);
    await red(onayla(id, { bulunamayan: "bolumsuz", kalan: "birak" }), magazaHata.tr.belge.onay.hicbiriKasadaYok);
    await iptal(id);
    const iki = await sayimAc(depo.id, depo.bolum);
    await okut(iki, [[yok, 3], [var_, 2]], 10);
    await bitir(iki);
    await kasa.sonuc(iki);
    assert.deepEqual((await ekran(iki)).isaretler, ["kasada_yok:1"]);
    await onayla(iki);
    assert.equal(await kasa.uygula(iki), "uygulandi");
    await bekle(depo, var_, [2], 0, "kasadaki ürün");
    assert.equal((await durum(depo, yok)).bolumler[0], 0, "kasada olmayan ürün bölüme yazılmaz");
  });

  test("onay yalnız değiştirmeyle, yalnız yetkiliyle, denemede hiç; deneme kipinde açılmaz", async () => {
    const depo = await depoAc(1);
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [], bolumsuz: 2 }]);
    const id = await sayimAc(depo.id, depo.bolum);
    await okut(id, [[urun, 2]], 10);
    await bitir(id);
    kasa.egitim = true;
    await kasa.sonuc(id);
    kasa.egitim = false;
    const { surum } = await belgeOku(id);
    await red(b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "sifirla", surum }, db), M.sifirlanmaz);
    await red(b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum }, db), M.denemeSonucu);
    await red(b.sayimiOnayla(kisi.personel, id, { sayilmayanlar: "degistirme", surum }, db), /.+/);
    await iptal(id);
    await db.update(s.magazaStokOzetleri).set({ egitim: true }).where(eq(s.magazaStokOzetleri.branchId, SUBE));
    await db.execute(sql`update integration_state set value = value || '{"mode":"egitim"}'::jsonb where key like 'pos_kasa%'`);
    const { denemeUyarisiOku } = await import("../src/server/perakende/deneme-uyarisi");
    const [sube] = await db.select().from(s.branches).where(eq(s.branches.id, SUBE));
    assert.ok(await denemeUyarisiOku(sube, db), "kasa denemede");
    await red(sayimAc(depo.id, depo.bolum), M.denemede);
    await db.update(s.magazaStokOzetleri).set({ egitim: false }).where(eq(s.magazaStokOzetleri.branchId, SUBE));
    await db.execute(sql`update integration_state set value = value - 'mode' where key like 'pos_kasa%'`);
    await db.update(s.magazaStokBelgeleri).set({ egitim: false }).where(eq(s.magazaStokBelgeleri.id, id));
    await kasa.ozet();
  });

  // ---------------------------------------------------------------- Çevre

  test("arşiv: sayılan bölüm arşivlenmez; arşivdeki bölümle sayım açılmaz ve sayıma eklenmez", async () => {
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const id = await sayimAc(depo.id, [x]);
    await red(y.bolumArsivle(kisi.mudur, SUBE, depo.id, x, db), BOLUM_ACIK_BELGE);
    await y.bolumArsivle(kisi.mudur, SUBE, depo.id, z, db);
    await red(bs.sayimBolumleriniYaz(kisi.personel, id, { ekle: [z] }, db), BOLUM_ARSIVDE);
    await iptal(id);
    await red(sayimAc(depo.id, [z]), BOLUM_ARSIVDE);
    // Aynı anda arşivle ve aç: ikisi birden olmaz
    for (let i = 0; i < 5; i++) {
      const d = await depoAc(1);
      const [ac, arsiv] = await Promise.allSettled([b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", depo: d.id, bolumler: d.bolum }, db), y.bolumArsivle(kisi.mudur, SUBE, d.id, d.bolum[0], db)]);
      assert.equal([ac, arsiv].filter((r) => r.status === "fulfilled").length, 1, "biri geçer");
      if (ac.status === "fulfilled") await iptal(ac.value.id);
    }
  });

  test("ürünün yeri: sayılan bölümler üst üste birikir, öbür bölümün sayımı öncekini silmez", async () => {
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [], bolumsuz: 10 }]);
    const yer = async () => (await ry.rafSozleri(db, SUBE, depo.id, [urun])).get(urun)?.raflar.map((r) => r.ad) ?? [];
    for (const [bolum, adet, bekle_] of [[x, 6, ["Raf A"]], [z, 4, ["Raf A", "Raf B"]]] as const) {
      const id = await sayimAc(depo.id, [bolum]);
      await okut(id, [[urun, adet]]);
      await bitir(id);
      await kasa.sonuc(id);
      await onayla(id);
      await kasa.uygula(id);
      assert.deepEqual((await yer()).sort(), bekle_);
    }
  });

  // ---------------------------------------------------------------- Kör sayım, kayıp raporu, büyük sayım

  test("sayan kişinin gördüğü her yanıt, stok kaydı varken ve yokken bayt bayt aynı; Bitir'in soruları dahil", async () => {
    const { bolumOnayiOku, urunleriBastanSay, yenidenYokYaz } = bs;
    // Kimlikler adetlerle ve birbirleriyle karışmasın: her tablonunki kendi aralığında
    for (const [i, tablo] of ["magaza_stok_belgeleri", "perakende_urunler", "magaza_depo_bolumleri", "magaza_depolari"].entries()) await db.execute(sql`select setval(pg_get_serial_sequence(${tablo}, 'id'), ${(i + 5) * 1_000_000}::int)`);
    /** Aynı sayım, ayrı depo ve ürünler; kimlik, ad ve anlar yer tutucuya çevrilir */
    const gorulen = async (stoklu: boolean) => {
      const depo = await depoAc(3);
      const [x, z, w] = depo.bolum;
      const urunler = await urunAc(4);
      const [bir, iki, okunmayan, cikan] = urunler;
      if (stoklu)
        await baslangic(depo.id, [
          { urun: bir, bolumler: [[x, 977], [z, 31]], bolumsuz: 983 },
          { urun: iki, bolumler: [[w, 971]], bolumsuz: 0 },
          { urun: okunmayan, bolumler: [[x, 967]], bolumsuz: -11 },
          { urun: cikan, bolumler: [[z, 953]], bolumsuz: 0 },
        ]);
      const id = await sayimAc(depo.id, [x, z]);
      const [{ ad: depoAdi }] = await db.select({ ad: s.magazaDepolari.ad }).from(s.magazaDepolari).where(eq(s.magazaDepolari.id, depo.id));
      const kayit = await db.select({ id: s.perakendeUrunler.id, ad: s.perakendeUrunler.ad, barkod: s.perakendeUrunler.barkod }).from(s.perakendeUrunler).where(inArray(s.perakendeUrunler.id, urunler));
      const soz: [string, string][] = [
        [depoAdi, "Depo"],
        ...kayit.sort((a, c) => a.id - c.id).flatMap((k, i): [string, string][] => [[k.ad, `Ürün-${i}`], [k.barkod!, `Barkod-${i}`], [String(k.id), `#urun${i}`]]),
        ...depo.bolum.map((v, i): [string, string] => [String(v), `#bolum${i}`]),
        [String(depo.id), "#depo"],
        [String(id), "#belge"],
      ];
      const yaz = (v: unknown) =>
        soz
          .reduce((a, [ne, neye]) => a.replaceAll(ne, neye), JSON.stringify(v) ?? "yanıt yok")
          .replace(/"(surum|an)":\d+/g, "$1")
          .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "AN")
          .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "KIMLIK");
      const out: string[] = [];
      const p = kisi.personel;
      const dene = async (ad: string, is: () => Promise<unknown>) => out.push(`${ad}: ${await is().then(yaz, (e: Error) => `${e.constructor.name} ${yaz(e.message)}`)}`);
      const bak = async (asama: string) => {
        await dene(`${asama} başlık`, () => b.sayimBasligi(p, id, SUBE, db));
        await dene(`${asama} durum`, () => b.sayimDurumu(p, id, SUBE, { cihaz: CIHAZ, son: 50 }, db));
        await dene(`${asama} cihazlar`, () => b.sayimCihazlari(p, id, SUBE, db));
        await dene(`${asama} bölümler`, () => b.belgeninBolumleri(p, id, SUBE, ["sayim"], db));
        await dene(`${asama} belge`, () => b.belgeGetir(p, id, db));
        await dene(`${asama} fark`, () => b.farkListesi(p, id, SUBE, {}, db));
        await dene(`${asama} onay`, () => bolumOnayiOku(p, id, SUBE, db));
      };
      await bak("açık");
      await dene("bitir yanıtsız", () => bitir(id));
      await okut(id, [[bir, 6, x], [iki, 2, x], [cikan, 1, x]], 5);
      await okut(id, [[bir, 1, null]], 6);
      await dene("bitir bölümsüz", () => bitir(id));
      await db.delete(s.magazaStokOkutmalari).where(and(eq(s.magazaStokOkutmalari.belgeId, id), sql`bolum_id is null`));
      await dene("bitir", () => bitir(id));
      await dene("boş", () => bosDe(id, z));
      await bak("sayılıyor");
      await dene("bitir", () => bitir(id));
      await bak("kasada");
      await kasa.sonuc(id);
      await bak("incelemede");
      await urunleriBastanSay(kisi.mudur, id, { surum: (await belgeOku(id)).surum, urunler: [bir, cikan] }, db);
      await bak("baştan");
      await dene("bitir bekleyen", () => bitir(id));
      await okut(id, [[bir, 5, x]], undefined);
      await dene("yok", () => yenidenYokYaz(p, id, cikan, true, db));
      await bak("yeniden okutuldu");
      await dene("bitir", () => bitir(id));
      await kasa.sonuc(id);
      await onayla(id, { bulunamayan: "bolumsuz" });
      await bak("onaylı");
      assert.equal(await kasa.uygula(id), "uygulandi");
      await bak("uygulandı");
      return out;
    };
    const [var_, yok] = [await gorulen(true), await gorulen(false)];
    assert.equal(var_.length, yok.length);
    for (const [i, x] of var_.entries()) assert.equal(x, yok[i]);
    assert.ok(var_.length > 50);
    // Karşılaştırma gerçekten yanıt gördü: durum ve belge okunur, fark ve onay ekranı sayana kapalıdır
    assert.ok(var_.filter((x) => / (durum|belge|başlık|cihazlar): \{/.test(x)).length >= 28);
    assert.ok(var_.filter((x) => / (fark|onay): /.test(x)).every((x) => /: (UserError|ForbiddenError|Error|null)/.test(x)), var_.filter((x) => / (fark|onay): /.test(x)).join("\n").slice(0, 600));
    assert.doesNotMatch(var_.join("\n"), /9[5-8]\d\b|1008|1991/);
  });

  test("sayım açıkken gelen mal kasanın menüsünü bir bayt değiştirmez; uygulanınca yer bir kez değişir", async () => {
    const { loadPosMenuContent, readMenuDurumu } = await import("../src/server/asilpos/menu");
    const depo = await depoAc(2);
    const [x] = depo.bolum;
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [[x, 3]], bolumsuz: 4 }]);
    const menu = async () => JSON.stringify([await loadPosMenuContent(db, SUBE, new Date(BAS)), await readMenuDurumu(db, SUBE, new Date(BAS))]);
    const id = await sayimAc(depo.id, [x]);
    const once = await menu();
    await okut(id, [[urun, 7, x]], 5);
    await mal(depo.id, [[urun, 5, null]], 8);
    assert.equal(await menu(), once);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await menu(), once, "onay da yeri değiştirmez, uygulama değiştirir");
    await kasa.uygula(id);
    assert.notEqual(await menu(), once);
  });

  test("bütün bölümler sayılıp kalan eksik denince deponun toplamı, aynı okutmalı tam sayımınkiyle aynı", async () => {
    const { onayNoktalariOku } = await import("../src/server/perakende/onay-noktalari");
    for (let tohum = 1; tohum <= 4; tohum++) {
      const sonuclar: number[][] = [];
      for (const tam of [false, true]) {
        const r = rastgele(tohum * 101);
        const depo = await depoAc(3);
        const urunler = await urunAc(20);
        await baslangic(depo.id, urunler.map((urun) => ({ urun, bolumler: depo.bolum.map((x): [number, number] => [x, r.olur(0.5) ? 0 : r.tam(6)]), bolumsuz: r.olur(0.4) ? 0 : r.tam(7) })));
        const l = urunler.flatMap((u) => depo.bolum.flatMap((x): Satir[] => { const n = r.olur(0.5) ? 0 : 1 + r.tam(6); return n ? [[u, n, x]] : []; }));
        const id = tam ? (await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam", depo: depo.id }, db)).id : await sayimAc(depo.id, depo.bolum);
        if (tam) await erkenAc(id);
        await okut(id, l, 5);
        await bitir(id);
        await kasa.sonuc(id);
        if (tam) {
          const { noktalar } = await onayNoktalariOku(db, await belgeOku(id), (await satirlarOku(id)) as Parameters<typeof onayNoktalariOku>[2], []);
          await b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "sifirla", surum: (await belgeOku(id)).surum, bakilan: gerekenIsaretler(noktalar, "sifirla") }, db);
        } else await onayla(id, { bulunamayan: "sifirla", kalan: "eksik" });
        assert.equal(await kasa.uygula(id), "uygulandi");
        sonuclar.push(urunler.map((u) => kasa.stok(depo.id, u)));
        assert.deepEqual(sonuclar.at(-1), urunler.map((u) => l.filter((x) => x[0] === u).reduce((a, x) => a + x[1], 0)), `tohum ${tohum}: raflardaki adet`);
      }
      assert.deepEqual(sonuclar[0], sonuclar[1], `tohum ${tohum}`);
    }
  });

  test("onaydan sonra fark listesi ve kayıp raporu deponun gerçek farkını yazar; bölümler arası yerleşme kayıp değildir", async () => {
    const { magazaKacakOku } = await import("../src/server/perakende/kacak");
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [eksik, yerlesen, bolumsuza, sifir, kalan] = await urunAc(5, { alisMaliyeti: 100_00 });
    await baslangic(depo.id, [
      { urun: eksik, bolumler: [[x, 5], [z, 3]], bolumsuz: 0 },
      { urun: yerlesen, bolumler: [[z, 2]], bolumsuz: 6 },
      { urun: bolumsuza, bolumler: [[x, 4]], bolumsuz: 0 },
      { urun: sifir, bolumler: [[x, 7], [z, 1]], bolumsuz: 0 },
      { urun: kalan, bolumler: [], bolumsuz: 9 },
    ]);
    const oncekiRapor = await magazaKacakOku(SUBE, null, new Date(), db);
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[eksik, 4], [yerlesen, 6], [kalan, 2]], 5);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id, { bulunamayan: "bolumsuz", urunler: [[sifir, "sifirla"]] });
    const beklenen = new Map([[eksik, -1], [yerlesen, 0], [bolumsuza, 0], [sifir, -7], [kalan, 0]]);
    const dogrula = async (asama: string) => {
      const l = await b.farkListesi(kisi.mudur, id, SUBE, { boy: 50 }, db);
      assert.deepEqual(l.satirlar.filter((r) => r.fark).map((r) => [r.urunId, r.fark]).sort((a, c) => a[0]! - c[0]!), [[eksik, -1], [sifir, -7]], asama);
      const { rapor } = await magazaKacakOku(SUBE, null, new Date(), db);
      const satir = new Map(rapor!.satirlar.map((r) => [r.urunId, r]));
      for (const [u, fark] of beklenen) assert.equal(satir.get(u)?.fark ?? 0, fark, `${asama}: ürün ${u}`);
      assert.equal(rapor!.net - (oncekiRapor.rapor?.net ?? 0), -8 * 100_00, asama);
      assert.equal(rapor!.sayilmayan, oncekiRapor.rapor?.sayilmayan ?? 0, `${asama}: sayılmayan ürün diye yazılmaz`);
    };
    await dogrula("onaylı");
    assert.equal(await kasa.uygula(id), "uygulandi");
    await dogrula("uygulandı");
    await bekle(depo, sifir, [0, 1], 0, "yalnız sayılan bölümde sıfır");
    await bekle(depo, bolumsuza, [0, 0], 4, "Bölümsüz'e alındı");
  });

  /** Şimdi gelip bölümüne konan mal: uygulanır */
  const simdiGelen = async (depo: number, urun: number, adet: number, bolum: number) => {
    const m = (await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo }, db)).id;
    await okut(m, [[urun, adet, bolum]], undefined, { kim: kisi.mudur });
    await b.belgeyiTamamla(kisi.mudur, m, db, null, null, [urun]);
    assert.equal(await kasa.uygula(m), "uygulandi");
  };

  test("bölüm gezilirken, ürün daha okutulmadan adıyla çıkan mal sorulmaz ve hiçbir yanıtla ikinci kez düşülmez", async () => {
    for (const cevap of ["sifirla", "birak", "bolumsuz"] as const) {
      const depo = await depoAc(2);
      const [x, z] = depo.bolum;
      const [p, q] = await urunAc(2);
      await baslangic(depo.id, [
        { urun: p, bolumler: [[x, 4], [z, 3]], bolumsuz: 0 },
        { urun: q, bolumler: [[x, 1]], bolumsuz: 0 },
      ]);
      const id = await sayimAc(depo.id, [x, z]);
      await okut(id, [[p, 3, z]], 10);
      await okut(id, [[q, 1, x]], 11);
      await mal(depo.id, [[p, -4, x]], 12);
      await bitir(id);
      await kasa.sonuc(id);
      const c = { bulunamayan: cevap, kalan: "birak" } as const;
      assert.equal((await ekran(id, c)).satirlar.find((y) => y.urunId === p), undefined, `${cevap}: hiçbir şey değişmiyor, sorulmaz`);
      await onayla(id, c);
      assert.equal(await kasa.uygula(id), "uygulandi");
      await bekle(depo, p, [0, 3], 0, cevap);
    }
  });

  test("boş denen bölüme sonradan gelen mal: sayım yeniden açılıp bitirilse de bulunamadı sayılmaz", async () => {
    for (const nasil of ["bitişten önce", "baştan say", "saymaya devam"] as const) {
      const depo = await depoAc(2);
      const [x, z] = depo.bolum;
      const [p, q] = await urunAc(2);
      await baslangic(depo.id, [
        { urun: p, bolumler: [], bolumsuz: 0 },
        { urun: q, bolumler: [[x, 2]], bolumsuz: 0 },
      ]);
      const id = await sayimAc(depo.id, [x, z]);
      await okut(id, [[q, 2, x]]);
      await bosDe(id, z);
      if (nasil === "bitişten önce") await simdiGelen(depo.id, p, 5, z);
      await bitir(id);
      await kasa.sonuc(id);
      if (nasil !== "bitişten önce") {
        await simdiGelen(depo.id, p, 5, z);
        if (nasil === "saymaya devam") await b.saymayaDevam(kisi.mudur, id, db);
        else {
          await bs.urunleriBastanSay(kisi.mudur, id, { surum: (await belgeOku(id)).surum, urunler: [q] }, db);
          await okut(id, [[q, 2, x]]);
        }
        // Bitir'in sorusu yeniden yanıtlanır: ilk bakılan an kalır
        await bosDe(id, z);
        await bitir(id);
        await kasa.sonuc(id);
      }
      const c = { bulunamayan: "sifirla", kalan: "birak" } as const;
      assert.equal((await ekran(id, c)).satirlar.find((y) => y.urunId === p)?.sonuc?.bulunamayan ?? 0, 0, nasil);
      await onayla(id, c);
      assert.equal(await kasa.uygula(id), "uygulandi");
      await bekle(depo, p, [0, 5], 0, nasil);
    }
  });

  test("baştan sayılan ürün bölümün ilk okutması olsa da bölümün gezildiği an kaymaz", async () => {
    // Raf A 10'da P ile gezilmeye başlandı, 12'de Q geldi. P baştan sayılınca Q "bulunamadı" olmaz
    const depo = await depoAc(1);
    const [x] = depo.bolum;
    const [p, q, r] = await urunAc(3);
    await baslangic(depo.id, [
      { urun: p, bolumler: [[x, 4]], bolumsuz: 0 },
      { urun: r, bolumler: [[x, 1]], bolumsuz: 0 },
    ]);
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[p, 3, x]], 10);
    await mal(depo.id, [[q, 5, x]], 12);
    await okut(id, [[r, 1, x]], 15);
    await bitir(id);
    await kasa.sonuc(id);
    await bs.urunleriBastanSay(kisi.mudur, id, { surum: (await belgeOku(id)).surum, urunler: [p] }, db);
    await okut(id, [[p, 4, x]]);
    await bitir(id);
    await kasa.sonuc(id);
    const c = { bulunamayan: "sifirla", kalan: "birak" } as const;
    assert.equal((await ekran(id, c)).satirlar.find((y) => y.urunId === q)?.sonuc?.bulunamayan ?? 0, 0);
    await onayla(id, c);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, q, [5], 0, "Q");

    // Bölümü yazılmadan gelen mal, ürün baştan sayılınca da "eksik" sorulmaz: henüz rafa konmamış olabilir
    const iki = await depoAc(2);
    const [k, l] = iki.bolum;
    const [u] = await urunAc(1);
    await baslangic(iki.id, [{ urun: u, bolumler: [[k, 3], [l, 4]], bolumsuz: 0 }]);
    const s2 = await sayimAc(iki.id, [k, l]);
    await okut(s2, [[u, 3, k]], 10);
    await mal(iki.id, [[u, 5, null]], 12);
    await okut(s2, [[u, 3, l]], 15);
    await bitir(s2);
    await kasa.sonuc(s2);
    await bs.urunleriBastanSay(kisi.mudur, s2, { surum: (await belgeOku(s2)).surum, urunler: [u] }, db);
    await okut(s2, [[u, 3, k], [u, 4, l]]);
    await bitir(s2);
    await kasa.sonuc(s2);
    const son = (await ekran(s2, { kalan: "birak" })).satirlar.find((y) => y.urunId === u)!.sonuc!;
    assert.deepEqual([son.durum, son.fark, son.bolumsuzSonra, son.eksikSorulur], ["tamam", 0, 5, false]);
    await iptal(s2);
  });

  test("geri çekilen sayımı kasa uygulamış, bildirimi sonraki sayımdan sonra gelmiş: sonraki sayımın bölümleri kalır", async () => {
    for (const sonraki of ["bölüm", "tam"] as const) {
      const depo = await depoAc(2);
      const [x, z] = depo.bolum;
      const [p] = await urunAc(1);
      await baslangic(depo.id, [{ urun: p, bolumler: [], bolumsuz: 10 }]);
      const c = { bulunamayan: "bolumsuz", kalan: "birak" } as const;
      const ilk = await sayimAc(depo.id, [x]);
      await okut(ilk, [[p, 6, x]]);
      await bitir(ilk);
      await kasa.sonuc(ilk);
      await onayla(ilk, c);
      const gonder = (await kasa.uygula(ilk, { bildir: false })) as () => Promise<unknown>;
      await b.belgeyiGeriCek(kisi.mudur, ilk, "Yanlış", db);
      const iki = sonraki === "bölüm" ? await sayimAc(depo.id, [x, z]) : (await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam", depo: depo.id }, db)).id;
      await okut(iki, [[p, 8, x], [p, 2, z]]);
      await bitir(iki);
      await kasa.sonuc(iki);
      if (sonraki === "bölüm") await onayla(iki, c);
      else await b.sayimiOnayla(kisi.mudur, iki, { sayilmayanlar: "degistirme" }, db);
      assert.equal(await kasa.uygula(iki), "uygulandi");
      await bekle(depo, p, [8, 2], 0, `${sonraki}: ikinci sayım`);
      await gonder();
      assert.equal((await belgeOku(ilk)).durum, "uygulandi");
      await bekle(depo, p, [8, 2], 0, `${sonraki}: geç bildirim`);
    }
  });

  test("yeni sayımda boş çıkan bölüm: geri çekilen eski sayımın bildirimi oraya yazmaz, hangi sırada gelirse gelsin", async () => {
    // [yeni sayımda okutulan, beklenen bölümler, Bölümsüz]; boş olanda ürünün yeni sayımda satırı yoktur, üçüncü bölüm sayılmadı
    for (const [okutulan, bolumler, bolumsuz] of [[[[1, 8]], [0, 8, 0], 2], [[], [0, 0, 0], 10]] as [[number, number][], number[], number][]) {
      for (const once of [false, true]) {
        const ad = `${okutulan.length ? "öbür bölümde bulundu" : "hiç bulunmadı"}, ${once ? "yeni sayım uygulanmadan" : "uygulandıktan sonra"}`;
        const depo = await depoAc(3);
        const [x, z] = depo.bolum;
        const [p, q] = await urunAc(2);
        await baslangic(depo.id, [{ urun: p, bolumler: [], bolumsuz: 10 }, { urun: q, bolumler: [], bolumsuz: 1 }]);
        const c = { bulunamayan: "bolumsuz", kalan: "birak" } as const;
        const ilk = await sayimAc(depo.id, [x]);
        await okut(ilk, [[p, 6, x]]);
        await bitir(ilk);
        await kasa.sonuc(ilk);
        await onayla(ilk, c);
        const gonder = (await kasa.uygula(ilk, { bildir: false })) as () => Promise<unknown>;
        await b.belgeyiGeriCek(kisi.mudur, ilk, "Yanlış", db);
        const iki = await sayimAc(depo.id, [x, z]);
        await bosDe(iki, x);
        await okut(iki, [[q, 1, z], ...okutulan.map(([i, n]): Satir => [p, n, depo.bolum[i]])]);
        await bitir(iki);
        await kasa.sonuc(iki);
        await onayla(iki, c);
        if (once) await gonder();
        assert.equal(await kasa.uygula(iki), "uygulandi");
        if (!once) await gonder();
        assert.equal((await belgeOku(ilk)).durum, "uygulandi");
        await bekle(depo, p, bolumler, bolumsuz, ad);
        await bekle(depo, q, [0, 1, 0], 0, `${ad}: öbür ürün`);
      }
    }
  });

  test("yeni sayımda satırı kasaya gitmeyen ürün: boş çıkan bölüme geç gelen eski sayım yazmaz, olduğu gibi bırakılan bölüm değişmez", async () => {
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [p, q] = await urunAc(2);
    await baslangic(depo.id, [{ urun: p, bolumler: [[x, 4]], bolumsuz: 6 }, { urun: q, bolumler: [], bolumsuz: 1 }]);
    const ilk = await sayimAc(depo.id, [z]);
    await okut(ilk, [[p, 6, z]]);
    await bitir(ilk);
    await kasa.sonuc(ilk);
    await onayla(ilk);
    const gonder = (await kasa.uygula(ilk, { bildir: false })) as () => Promise<unknown>;
    await b.belgeyiGeriCek(kisi.mudur, ilk, "Yanlış", db);
    const iki = await sayimAc(depo.id, [x, z]);
    await bosDe(iki, x);
    await okut(iki, [[q, 1, z]]);
    await bitir(iki);
    await kasa.sonuc(iki);
    await onayla(iki, { bulunamayan: "birak", kalan: "birak" });
    assert.equal(await kasa.uygula(iki), "uygulandi");
    assert.equal((await satirlarOku(iki)).find((r) => r.urunId === p)?.sayilmadi, true, "kasaya gitmedi");
    await gonder();
    await bekle(depo, p, [4, 0], 6, "eski bildirimden sonra");
  });

  test("yeni sayımdan çıkarılan ürün sayılmamıştır: geç gelen eski sayım bölümünü yazar", async () => {
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [p, q] = await urunAc(2);
    await baslangic(depo.id, [{ urun: p, bolumler: [], bolumsuz: 10 }, { urun: q, bolumler: [], bolumsuz: 1 }]);
    const ilk = await sayimAc(depo.id, [x]);
    await okut(ilk, [[p, 6, x]]);
    await bitir(ilk);
    await kasa.sonuc(ilk);
    await onayla(ilk);
    const gonder = (await kasa.uygula(ilk, { bildir: false })) as () => Promise<unknown>;
    await b.belgeyiGeriCek(kisi.mudur, ilk, "Yanlış", db);
    const iki = await sayimAc(depo.id, [x, z]);
    await okut(iki, [[p, 1, x], [q, 1, z]]);
    await bitir(iki);
    await kasa.sonuc(iki);
    await bs.urunleriSayimdanCikar(kisi.mudur, iki, { surum: (await belgeOku(iki)).surum, urunler: [p], cikar: true }, db);
    await onayla(iki, { bulunamayan: "birak", kalan: "birak" });
    assert.equal(await kasa.uygula(iki), "uygulandi");
    await gonder();
    await bekle(depo, p, [6, 0], 4, "eski bildirimden sonra");
  });

  test("ürünün bulunmadığı bölüme gezildikten sonra giren mal, sayım sonra uygulansa da orada kalır", async () => {
    const depo = await depoAc(2);
    const [x] = depo.bolum;
    const [p, q] = await urunAc(2);
    await baslangic(depo.id, [{ urun: q, bolumler: [], bolumsuz: 1 }]);
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[q, 1, x]], 10);
    const kabul = await malBelgesi(depo.id, [[p, 5, x]], 12);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id, { kalan: "birak" });
    assert.equal(await kasa.uygula(kabul), "uygulandi");
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, p, [5, 0], 0, "sayımdan sonra");
  });

  test("boş denen bölümde yanıt geri alınınca bölüm yeniden gezilmiş sayılır", async () => {
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const id = await sayimAc(depo.id, [x, z]);
    const bakildi = async () => (await belgeOku(id)).sayimBolumleri!.bolumler.find((y) => y.id === x)?.bakildi;
    await bosDe(id, x);
    const ilk = await bakildi();
    assert.ok(ilk);
    await bosDe(id, x);
    assert.equal(await bakildi(), ilk, "yeniden boş denince ilk an kalır");
    await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: x, durum: "sayiliyor" }] }, db);
    assert.equal(await bakildi(), undefined);
    await bosDe(id, x);
    assert.ok(await bakildi());
    const [p] = await urunAc(1);
    await okut(id, [[p, 1, x]]);
    assert.equal(await bakildi(), undefined, "boş denen bölümde okutma çıktı");
    await iptal(id);
  });

  test("kasanın düzelttiği fark uygulandı bildiriminden önce gelse de bölümler yazılır", async () => {
    const { gecisiIsle } = await import("../src/server/perakende/stok-devir");
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [p] = await urunAc(1);
    await baslangic(depo.id, [{ urun: p, bolumler: [[x, 7], [z, 7]], bolumsuz: 0 }]);
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[p, 6, x]]);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id);
    const gonder = (await kasa.uygula(id, { bildir: false })) as () => Promise<unknown>;
    await gecisiIsle(SUBE, { v: 4, sube: SUBE, kasa: KASA, anahtar: `gecis-${randomUUID()}`, an: new Date(), neden: "geri_yukle", belgeler: [], duzeltmeler: [[id, p, 9, 4]] }, db);
    await gonder();
    assert.equal((await belgeOku(id)).durum, "uygulandi");
    await bekle(depo, p, [6, 7], 0, "düzeltmeden sonra varan bildirim");
  });

  test("kasanın düzelttiği fark: arşivden giden hedef deponun toplamı kalır, satır kendi içinde tutar", async () => {
    const { gecisiIsle, uygulananBelgeler } = await import("../src/server/perakende/stok-devir");
    const depo = await depoAc(2);
    const [x, z] = depo.bolum;
    const [p] = await urunAc(1);
    await baslangic(depo.id, [{ urun: p, bolumler: [[x, 7], [z, 7]], bolumsuz: 0 }]);
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[p, 6, x]]);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    const hedef = async () => ((await uygulananBelgeler(SUBE, KASA, [id], null, db)).belgeler[0].satirlar as unknown[][]).map((r) => [r[0], r[3], r[5]]);
    assert.deepEqual(await hedef(), [[p, 13, -1]]);
    // Kasa eski bir belgeyi yitirdi: sayım anında 14 değil 9 bekliyormuş, fark artı 4
    for (const [beklenen, fark] of [[9, 4], [18, -5], [14, -1]]) {
      await gecisiIsle(SUBE, { v: 4, sube: SUBE, kasa: KASA, anahtar: `gecis-${randomUUID()}`, an: new Date(), neden: "geri_yukle", belgeler: [], duzeltmeler: [[id, p, beklenen, fark]] }, db);
      assert.deepEqual(await hedef(), [[p, 13, fark]], `${beklenen} bekleniyormuş`);
      const [r] = await satirlarOku(id);
      assert.deepEqual([r.sayilan, r.fark, r.beklenen], [6, fark, 6 - fark]);
    }
    await bekle(depo, p, [6, 7], 0, "bölümler değişmedi");
  });

  test("sonraki tam sayım: önceki bölüm sayımının adedi deponun toplamıdır; iptal edilen sayımda okutulup bölümü yeniden sayılmayan ürün unutulmuş sayılır", async () => {
    const { onayNoktalariOku } = await import("../src/server/perakende/onay-noktalari");
    const { unutulanOkutmalar } = await import("../src/server/perakende/sayilmayan-satir");
    const depo = await depoAc(3);
    const [x, z] = depo.bolum;
    const [p, q, r] = await urunAc(3);
    await baslangic(depo.id, [{ urun: p, bolumler: [[x, 5], [z, 4]], bolumsuz: 0 }, { urun: q, bolumler: [[x, 2]], bolumsuz: 0 }, { urun: r, bolumler: [], bolumsuz: 3 }]);
    const tamAc = async () => (await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "tam", depo: depo.id }, db)).id;
    const unutulan = async (id: number) => (await unutulanOkutmalar(kisi.mudur, id, SUBE, db))?.satirlar.map((y) => [y.urunId, y.adet]).sort((k, l) => k[0] - l[0]) ?? null;
    const bolumSay = async (bolum: number, l: Satir[]) => {
      const id = await sayimAc(depo.id, [bolum]);
      await okut(id, l);
      await bitir(id);
      await kasa.sonuc(id);
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
    };
    const iptalEdilen = await tamAc();
    await okut(iptalEdilen, [[p, 5, x], [p, 4, z], [q, 2, x], [r, 3]]);
    await iptal(iptalEdilen);
    await bolumSay(x, [[p, 5, x], [q, 2, x], [r, 1, x]]);
    // P'nin öbür bölümü ve R'nin bölümü yazılmamış okutması yeniden sayılmadı
    assert.deepEqual(await unutulan(iptalEdilen), [[p, 9], [r, 3]]);
    await bolumSay(z, [[p, 4, z]]);
    assert.deepEqual(await unutulan(iptalEdilen), [[r, 3]], "iki bölüm sayımı birlikte");

    const tam = await tamAc();
    await okut(tam, [[p, 10, x]]);
    await bitir(tam);
    await kasa.sonuc(tam);
    assert.deepEqual(await unutulan(tam), [[r, 3]]);
    const n = await onayNoktalariOku(db, await belgeOku(tam), await satirlarOku(tam), []);
    assert.deepEqual([n.onceki.get(p)?.adet, n.artanlar], [9, [p]], "bölümde 4 değil, depoda 9 sayılmıştı");
    await iptal(tam);
  });

  test("kasanın açık belge listesinde bölüm sayımı kategori sayımı diye görünmez", async () => {
    const { belgeListesi } = await import("../src/server/perakende/stok-kasa");
    const depo = await depoAc(2);
    const id = await sayimAc(depo.id, [depo.bolum[0]]);
    const acik = (await belgeListesi(SUBE, KASA, null, db, 4)).acik as { id: number; kapsam?: string }[];
    assert.deepEqual(Object.keys(acik.find((e) => e.id === id)!), ["id", "tur", "yer", "acildi"]);
    await iptal(id);
  });

  test("büyük sayım: 1.500 ürün, 50.000 okutma, 200 bölüm; bitir, sonuç, geç okutma, onay ve uygulama saniyeler içinde", async () => {
    const depo = await depoAc(200);
    const urunler = await urunAc(1_500);
    await baslangic(depo.id, urunler.map((urun, i) => ({ urun, bolumler: [[depo.bolum[i % 200], 5], [depo.bolum[(i * 7) % 200], 5]].filter((v, j, l) => l.findIndex((w) => w[0] === v[0]) === j) as [number, number][], bolumsuz: 20 })));
    const id = await sayimAc(depo.id, depo.bolum);
    const [ilk, son] = [urunler[0], depo.bolum[0]];
    await db.execute(sql`
      insert into magaza_stok_okutmalari (id, belge_id, urun_id, barkod, barkod_norm, adet, bolum, bolum_id, kisi_id, kisi_adi, cihaz, cihaz_adi, zaman, istemci_zamani)
      select gen_random_uuid(), ${id}, u.id, u.barkod, u.barkod, 1, t.ad, t.id, ${kisi.personel.id}, 'Otieno', 'telefon-' || (n % 6), 'Zebra', ${dk(5).toISOString()}::timestamptz + n * interval '1 millisecond', ${dk(5).toISOString()}::timestamptz + n * interval '1 millisecond'
      from generate_series(0, 49999) n
      join perakende_urunler u on u.id = ${ilk} + (n % 1500)
      join magaza_depo_bolumleri t on t.id = ${son} + ((n % 1500) * 7 + (n / 1500) % 2) % 200
    `);
    const [{ n }] = (await db.execute(sql`select count(*)::int n from magaza_stok_okutmalari where belge_id = ${id}`)) as unknown as { n: number }[];
    assert.equal(n, 50_000);
    const sureler: Record<string, number> = {};
    const olc = async <T,>(ad: string, is: () => Promise<T>): Promise<T> => {
      const t = performance.now();
      const r = await is();
      sureler[ad] = Math.round(performance.now() - t);
      return r;
    };
    await olc("ekran", () => b.sayimDurumu(kisi.personel, id, SUBE, { cihaz: "telefon-1", son: 50 }, db));
    await olc("cihazlar", () => b.sayimCihazlari(kisi.personel, id, SUBE, db));
    await olc("bitir", () => bitir(id));
    await olc("sonuç", () => kasa.sonuc(id));
    await olc("geç okutma", () => okut(id, urunler.slice(0, 200).map((u, i): Satir => [u, 1, depo.bolum[i]])));
    assert.equal((await belgeOku(id)).durum, "kasada");
    await kasa.sonuc(id);
    const c: BolumOnayCevaplari = { bulunamayan: "bolumsuz", kalan: "eksik" };
    const e = await olc("onay ekranı", () => ekran(id, c));
    assert.equal(e.o.satirlar.length, 1_500);
    await olc("onay", async () => b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum: (await belgeOku(id)).surum, bakilan: e.isaretler, bolum: c as Parameters<typeof b.sayimiOnayla>[2]["bolum"] }, db));
    assert.equal(await olc("uygulama", () => kasa.uygula(id)), "uygulandi");
    console.log(`büyük sayım (ms): ${JSON.stringify(sureler)}`);
    for (const [ad, ms] of Object.entries(sureler)) assert.ok(ms < 10_000, `${ad}: ${ms} ms`);
    // Belgedeki örnek ürünler: sayılan her bölümde okutulan kadar, Bölümsüz boş
    for (const u of [urunler[3], urunler[777], urunler[1_499]]) {
      const okunan = (await db.execute(sql`select bolum_id, sum(adet)::int n from magaza_stok_okutmalari where belge_id = ${id} and urun_id = ${u} group by 1`)) as unknown as { bolum_id: number; n: number }[];
      const d = await durum(depo, u);
      assert.equal(d.bolumsuz, 0);
      assert.deepEqual(d.bolumler.flatMap((v, i) => (v ? [[depo.bolum[i], v]] : [])), okunan.map((v) => [v.bolum_id, v.n]).sort((a, z) => a[0] - z[0]));
    }
  });

  test("tohumlu dünya: kırkar ürün, belgeler ve sayım iç içe; son hal raflarda gerçekten duran mal", async () => {
    let baslanan = 0;
    let bastan = 0;
    let gorunen = 0;
    for (let tohum = 1; tohum <= 26; tohum++) {
      const r = rastgele(tohum);
      const depo = await depoAc(3);
      const urunler = await urunAc(40);
      const gercek = new Map(urunler.map((u) => [u, new Map(depo.bolum.map((x) => [x, r.olur(0.35) ? 0 : r.tam(8)]))]));
      const topla = (u: number) => [...gercek.get(u)!.values()].reduce((a, n) => a + n, 0);
      await baslangic(depo.id, urunler.map((urun) => ({ urun, bolumler: depo.bolum.map((x): [number, number] => [x, r.olur(0.4) ? 0 : r.tam(8)]), bolumsuz: r.tam(9) - 4 })));
      let t = 1;
      /** Bölümü söylenmeden hareket gören ürün: kalanı eksik sayılamaz, toplamının yanlışı Bölümsüz'de görünür */
      const adsiz = new Set<number>();
      /** Bir belgede birçok ürün: raflar değişir, belgenin bir kısmında bölüm söylenmez */
      const olay = async (an?: number) => {
        t = an ?? t + 1 + r.tam(3);
        const giris = r.olur(0.5);
        const l: Satir[] = [];
        for (const u of urunler) {
          if (!r.olur(0.25)) continue;
          const raflar = gercek.get(u)!;
          const x = r.sec(depo.bolum);
          const adet = giris ? 1 + r.tam(6) : Math.min(raflar.get(x)!, 1 + r.tam(6));
          if (!adet) continue;
          raflar.set(x, raflar.get(x)! + (giris ? adet : -adet));
          const soylenmedi = r.olur(0.2);
          if (soylenmedi) adsiz.add(u);
          l.push([u, giris ? adet : -adet, soylenmedi ? null : x]);
        }
        return l.length ? malBelgesi(depo.id, l, t) : null;
      };
      const bekleyen: number[] = [];
      const uygulaHepsini = async () => {
        for (const m of bekleyen.splice(0)) await kasa.uygula(m);
      };
      for (let i = r.tam(3); i > 0; i--) {
        const m = await olay();
        if (m) await kasa.uygula(m);
      }
      const id = await sayimAc(depo.id, depo.bolum);
      const gez = async (bolum: number, liste: readonly number[], an?: number) => {
        const l = liste.flatMap((u): Satir[] => (gercek.get(u)!.get(bolum)! > 0 ? [[u, gercek.get(u)!.get(bolum)!, bolum]] : []));
        if (l.length) await okut(id, l, an);
        else await bosDe(id, bolum);
      };
      for (const bolum of [...depo.bolum].sort(() => r.sayi() - 0.5)) {
        t += 1;
        await gez(bolum, urunler, t);
        if (!r.olur(0.6)) continue;
        const m = await olay();
        if (m && r.olur(0.7)) await kasa.uygula(m);
        else if (m) bekleyen.push(m);
      }
      await bitir(id);
      await kasa.sonuc(id);
      const c: BolumOnayCevaplari = { bulunamayan: tohum % 2 ? "sifirla" : "bolumsuz", kalan: "eksik" };
      for (let tur = 0; ; tur++) {
        assert.ok(tur < 6, `tohum ${tohum}: sonu gelmiyor`);
        if ((await belgeOku(id)).durum === "kasada") await kasa.sonuc(id);
        const e = await ekran(id, c);
        const liste = e.satirlar.filter((x) => x.sonuc?.durum === "yeniden").map((x) => x.urunId);
        if (liste.length && !bekleyen.length) {
          await bs.urunleriBastanSay(kisi.mudur, id, { surum: (await belgeOku(id)).surum, urunler: liste }, db);
          bastan += liste.length;
          for (const bolum of depo.bolum) {
            const l = liste.flatMap((u): Satir[] => (gercek.get(u)!.get(bolum)! > 0 ? [[u, gercek.get(u)!.get(bolum)!, bolum]] : []));
            if (l.length) await okut(id, l);
          }
          for (const u of liste) if (!topla(u)) await bs.yenidenYokYaz(kisi.personel, id, u, true, db);
          const bosalan = (await belgeOku(id)).sayimBolumleri!.bolumler;
          for (const x of bosalan) await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: x.id, durum: "bos" }] }, db).catch(() => {});
          await bitir(id);
          continue;
        }
        const hata = await onayla(id, c).then(() => null, (x: Error) => x.message);
        if (hata === null) break;
        assert.ok(hata === M.kasayaDondu || hata === M.degisti || hata.includes("belge kasayı bekliyor") || hata.includes("Baştan sayılması"), `tohum ${tohum}: ${hata}`);
        await uygulaHepsini();
      }
      // Onaydan sonra gelen haber, iki sırayla
      const sonra = r.olur(0.5) ? await olay((Date.now() - BAS) / 60_000) : null;
      if (sonra && r.olur(0.5)) {
        const gonder = (await kasa.uygula(sonra, { bildir: false })) as () => Promise<unknown>;
        assert.equal(await kasa.uygula(id), "uygulandi", `tohum ${tohum}`);
        await gonder();
      } else {
        assert.equal(await kasa.uygula(id), "uygulandi", `tohum ${tohum}`);
        if (sonra) await kasa.uygula(sonra);
      }
      await uygulaHepsini();
      const yanlis: unknown[] = [];
      for (const u of urunler) {
        baslanan++;
        const x = await durum(depo, u);
        const raflar = [...gercek.get(u)!.values()];
        if (!adsiz.has(u) ? x.toplam !== topla(u) || raflar.some((n, i) => n !== x.bolumler[i]) : x.toplam !== topla(u) && x.bolumsuz === 0) yanlis.push({ u, x, gercek: raflar });
        if (x.toplam !== topla(u)) gorunen++;
      }
      assert.deepEqual(yanlis, [], `tohum ${tohum}`);
    }
    assert.ok(baslanan >= 1_000, `${baslanan} ürün`);
    assert.ok(gorunen < baslanan / 20, `${gorunen} ürünün yanlışı Bölümsüz'de`);
    assert.ok(bastan > 0 && bastan < baslanan / 3, `${bastan} baştan sayıldı`);
  });

  // ---------------------------------------------------------------- Sayım sürerken taşıma

  const tasi = (depo: number, kaynak: number | null, hedef: number | null, satirlar: [number, number][], kim = kisi.mudur) =>
    y.bolumTasi(kim, SUBE, { islemId: randomUUID(), depoId: depo, kaynakBolumId: kaynak, hedefBolumId: hedef, satirlar: satirlar.map(([urunId, adet]) => ({ urunId, adet })) }, db);
  const yerAdlari = async (depo: number, urun: number) => ((await ry.rafSozleri(db, SUBE, depo, [urun])).get(urun)?.raflar.map((r) => r.ad) ?? []).sort();
  const KAPALI = magazaHata.tr.depoBolumu.sayimda;
  const BOLUMDE = magazaHata.tr.depoBolumu.bolumSayimda;

  test("taşıma: sayım sürerken yetkili yalnız sayımda olmayan bölümler arasında taşır, dört adımda; personel hiç", async () => {
    const depo = await depoAc(4);
    const [x, z, c, d] = depo.bolum;
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [[x, 6], [z, 3], [c, 5]], bolumsuz: 2 }]);
    const id = await sayimAc(depo.id, [x, z]);
    // "Sayılmadı" denen bölüm de sayımdadır: geç gelen okutma onu geri getirir
    await bs.sayimBolumleriniYaz(kisi.personel, id, { durumlar: [{ id: z, durum: "sayilmadi" }] }, db);
    const adim = async (ad: string, n: number) => {
      assert.equal((await belgeOku(id)).durum, ad);
      for (const [k, h] of [[x, c], [c, x], [z, c], [c, z], [null, c], [c, null], [x, z]] as const) await red(tasi(depo.id, k, h, [[urun, 9_999]]), BOLUMDE);
      for (const [k, h] of [[c, d], [x, c], [null, c], [z, c]] as const) for (const adet of [1, 9_999]) await red(tasi(depo.id, k, h, [[urun, adet]], kisi.personel), KAPALI);
      await tasi(depo.id, c, d, [[urun, 1]]);
      await bekle(depo, urun, [6, 3, 5 - n, n], 2, ad);
      const m = await y.bolumdekiler(kisi.mudur, SUBE, depo.id, c, db);
      assert.deepEqual([m.sayimda, m.sayim, m.bekleyen, m.urunler.map((u) => [u.id, u.adet, !!u.bekliyor])], [true, { id, bolumler: [x, z] }, 0, [[urun, 5 - n, false]]], ad);
      assert.deepEqual((await y.bolumdekiler(kisi.personel, SUBE, depo.id, c, db)).sayim, { id, bolumler: null }, ad);
    };
    await adim("sayiliyor", 1);
    await okut(id, [[urun, 6, x]]);
    await bitir(id);
    await adim("kasada", 2);
    await kasa.sonuc(id);
    await adim("incelemede", 3);
    await onayla(id);
    await adim("onaylandi", 4);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, urun, [6, 3, 1, 4], 2, "uygulandı");
    await tasi(depo.id, null, x, [[urun, 2]], kisi.personel);
    assert.equal((await y.bolumdekiler(kisi.mudur, SUBE, depo.id, c, db)).sayim, null);
  });

  test("taşıma: sayımın rakamı, kasaya giden ve sayılan bölümün sonu taşımayla da taşımasız da aynı", async () => {
    const calis = async (tasinir: boolean) => {
      const depo = await depoAc(4);
      const [x, z, c, d] = depo.bolum;
      const [bir, iki] = await urunAc(2);
      await baslangic(depo.id, [{ urun: bir, bolumler: [[x, 6], [z, 2], [c, 5]], bolumsuz: 4 }, { urun: iki, bolumler: [[c, 7]], bolumsuz: 0 }]);
      const t = async (n: number) => { if (tasinir) await tasi(depo.id, c, d, [[bir, n], [iki, n]]); };
      const id = await sayimAc(depo.id, [x, z]);
      await t(1);
      await okut(id, [[bir, 9, x], [bir, 1, z], [iki, 2, x]], 10);
      await mal(depo.id, [[bir, 3, x], [iki, 4, c]], 12);
      await bitir(id);
      await t(1);
      await kasa.sonuc(id);
      await t(1);
      const e = await ekran(id);
      await onayla(id);
      await t(1);
      const giden = (await kasa.cikti(id)).c.satirlar.map((r) => [r[3], r[5]]);
      const cikis = await malBelgesi(depo.id, [[bir, -2, x]], 14);
      await kasa.uygula(cikis);
      assert.equal(await kasa.uygula(id), "uygulandi");
      const son = await Promise.all([bir, iki].map((u) => durum(depo, u)));
      return { giden, satirlar: [...e.satirlar].sort((p, q) => p.urunId - q.urunId).map((r) => [r.sonuc?.fark, r.sonuc?.yerlesen, r.sonuc?.bolumsuzSonra, r.sonuc?.sonra.map(([, n]) => n)]), son: son.map((r) => [r.bolumler[0], r.bolumler[1], r.bolumler[2] + r.bolumler[3], r.bolumsuz, r.toplam]) };
    };
    assert.deepEqual(await calis(true), await calis(false));
  });

  /** Bir satırı tutar, işleri verilen sırayla kuyruğa sokar, sonra bırakır: hangisinin önce geçtiği bellidir */
  const sirayla = async (tablo: "magaza_depolari" | "perakende_urunler", satir: number, isler: (() => Promise<unknown>)[]) => {
    const tutan = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const kos: Promise<unknown>[] = [];
    try {
      await tutan.begin(async (q) => {
        await q`select id from ${q(tablo)} where id = ${satir} for update`;
        for (const [i, is] of isler.entries()) {
          kos.push(is().then(() => null, (e: Error) => e.message));
          for (let k = 0; ; k++) {
            const [{ n }] = await q<{ n: number }[]>`select count(distinct pid)::int n from pg_locks where not granted and database = (select oid from pg_database where datname = current_database())
              or not granted and locktype = 'transactionid' and pid in (select pid from pg_stat_activity where datname = current_database())`;
            if (n > i) break;
            assert.ok(k < 200, "iş kilitte beklemedi");
            await new Promise((r) => setTimeout(r, 5));
          }
        }
      });
      return await Promise.all(kos);
    } finally {
      await tutan.end();
    }
  };

  test("taşıma ile sayıma bölüm ekleme ve sayım açma yarışı: önce eklenen bölümden taşınmaz, önce taşınan mal rafta sayılır", async () => {
    for (const acik of [true, false]) for (const onceTasima of [true, false]) {
      const depo = await depoAc(3);
      const [x, c, d] = depo.bolum;
      const [urun] = await urunAc();
      await baslangic(depo.id, [{ urun, bolumler: [[c, 5]], bolumsuz: 0 }]);
      let id = acik ? await sayimAc(depo.id, [x]) : 0;
      const t = () => tasi(depo.id, c, d, [[urun, 2]]);
      const e = async () => void (acik ? await bs.sayimBolumleriniYaz(kisi.personel, id, { ekle: [c] }, db) : (id = (await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", depo: depo.id, bolumler: [c] }, db)).id));
      const ad = `${acik ? "bölüm ekleme" : "sayım açma"}, önce ${onceTasima ? "taşıma" : "sayım"}`;
      assert.deepEqual(await sirayla("magaza_depolari", depo.id, onceTasima ? [t, e] : [e, t]), onceTasima ? [null, null] : [null, BOLUMDE], ad);
      await okut(id, [[urun, onceTasima ? 3 : 5, c]]);
      if (acik) await bosDe(id, x);
      await bitir(id);
      await kasa.sonuc(id);
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
      await bekle(depo, urun, onceTasima ? [0, 3, 2] : [0, 5, 0], 0, ad);
    }
  });

  test("taşımadan sonra sayıma eklenen bölüm: taşımadan önceki okutması da doğru sayılır", async () => {
    const depo = await depoAc(3);
    const [x, c, d] = depo.bolum;
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [[c, 5]], bolumsuz: 0 }]);
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[urun, 5, c]], 5);
    await tasi(depo.id, c, d, [[urun, 2]]);
    await bs.sayimBolumleriniYaz(kisi.personel, id, { ekle: [c] }, db);
    await red(tasi(depo.id, d, c, [[urun, 2]]), BOLUMDE);
    await bosDe(id, x);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bekle(depo, urun, [0, 3, 2], 0, "sonradan eklendi");
  });

  test("taşıma: ürünün yerinde yalnız iki bölümün adı değişir, sayılan bölümde kayıtlı olduğu yazılmaz; sayım uygulanınca yer bölümlerin son halidir", async () => {
    const depo = await depoAc(4);
    const [x, , c, d] = depo.bolum;
    const [kayitli, sozsuz, notlu] = await urunAc(3);
    await baslangic(depo.id, [kayitli, sozsuz, notlu].map((urun) => ({ urun, bolumler: [[x, 4], [c, 2]] as [number, number][], bolumsuz: 0 })));
    const soz = (urunId: number, raflar: string[], kaynak: "elle" | "bolum") => db.insert(s.magazaStokRafKayitlari).values({ branchId: SUBE, urunId, depoId: depo.id, raflar, kaynak, an: dk(-50), kisiAdi: "Wanjiru" });
    await soz(kayitli, ["Raf A", "Raf C"], "bolum");
    await soz(notlu, ["R7", "raf c"], "elle");
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[kayitli, 4], [notlu, 4]], 5);
    await tasi(depo.id, c, d, [[kayitli, 1], [sozsuz, 2], [notlu, 2]]);
    assert.deepEqual([await yerAdlari(depo.id, kayitli), await yerAdlari(depo.id, sozsuz), await yerAdlari(depo.id, notlu)], [["Raf A", "Raf C", "Raf D"], ["Raf D"], ["R7", "Raf D"]]);
    await tasi(depo.id, c, d, [[kayitli, 1]]);
    assert.deepEqual(await yerAdlari(depo.id, kayitli), ["Raf A", "Raf D"]);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id, { bulunamayan: "bolumsuz" });
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.deepEqual([await yerAdlari(depo.id, kayitli), await yerAdlari(depo.id, sozsuz), await yerAdlari(depo.id, notlu)], [["Raf A", "Raf D"], ["Raf D"], ["Raf A", "Raf D"]]);
  });

  test("taşıma: yeni bulunan mal taşımadan sonra uygulanan sayımla ürünün yerine girer; sayım sürerken elle yazılan yer kalır", async () => {
    const depo = await depoAc(3);
    const [x, c, d] = depo.bolum;
    const [tasinan, elle] = await urunAc(2);
    await baslangic(depo.id, [tasinan, elle].map((urun) => ({ urun, bolumler: [[c, 2]] as [number, number][], bolumsuz: 3 })));
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[tasinan, 3], [elle, 3]], 5);
    await tasi(depo.id, c, d, [[tasinan, 2]]);
    await db.insert(s.magazaStokRafKayitlari).values({ branchId: SUBE, urunId: elle, depoId: depo.id, raflar: ["Kolon 4"], kaynak: "elle", an: new Date(), kisiAdi: "Wanjiru" });
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.deepEqual([await yerAdlari(depo.id, tasinan), await yerAdlari(depo.id, elle)], [["Raf A", "Raf C"], ["Kolon 4"]]);
  });

  test("taşıma ve kör sayım: yetkili taşırken sayanın gördüğü her yanıt, sayılan bölümde stok varken ve yokken aynı", async () => {
    const gorulen = async (stoklu: boolean, tasinan: number) => {
      const depo = await depoAc(4);
      const [x, z, c, d] = depo.bolum;
      const l = await urunAc(3);
      await baslangic(depo.id, l.map((urun) => ({ urun, bolumler: [[x, stoklu ? 977 : 0], [c, 5]] as [number, number][], bolumsuz: stoklu ? 983 : 0 })));
      // Sayımdan önce yazılan yer bilinen sınırdır, karşılaştırmaya girmez
      await tasi(depo.id, c, d, [[l[2], 1]], kisi.personel);
      const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", depo: depo.id, bolumler: [x, z] }, db);
      const ilk = (await y.bolumTasimalari(kisi.personel, SUBE, depo.id, null, db)).tasimalar;
      const out: unknown[] = [];
      const bak = async () => {
        const dene = (p: Promise<unknown>) => p.then((r) => r, (e: Error) => `${e.constructor.name} ${e.message}`);
        for (const kaynak of [null, x, c, d]) {
          const r = await y.bolumdekiler(kisi.personel, SUBE, depo.id, kaynak, db);
          out.push([r.urunler, r.gizli, r.sayimda, r.sayim?.bolumler, r.bekleyen, r.yerler, r.sayimlar]);
        }
        for (const [k, h] of [[c, d], [x, c], [null, c]] as const) for (const n of [1, 9_999]) out.push(await dene(tasi(depo.id, k, h, [[l[0], n]], kisi.personel)));
        const g = await y.bolumTasimalari(kisi.personel, SUBE, depo.id, null, db);
        assert.deepEqual(g.tasimalar, ilk, "sayım açıldıktan sonraki taşıma sayana yazmaz: sırası kaç ürün taşındığını söylerdi");
        out.push([g.gizli, g.sonraki, g.tasimalar.length - ilk.length]);
        out.push(await Promise.all(l.slice(0, 2).map((u) => yerAdlari(depo.id, u))));
      };
      await bak();
      await tasi(depo.id, c, d, l.slice(0, tasinan).map((u): [number, number] => [u, 1]));
      await bak();
      await okut(id, [[l[0], 2, x]]);
      await bosDe(id, z);
      await bitir(id);
      await bak();
      await kasa.sonuc(id);
      await bak();
      assert.equal((await y.bolumTasimalari(kisi.mudur, SUBE, depo.id, null, db)).tasimalar.length, ilk.length + 1, "yetkili görür");
      await iptal(id);
      assert.equal((await y.bolumTasimalari(kisi.personel, SUBE, depo.id, null, db)).tasimalar.length, ilk.length + 1, "sayım bitince görünür");
      return out;
    };
    assert.deepEqual(await gorulen(true, 1), await gorulen(false, 1));
  });

  test("taşıma: onaylanmış sayım kendi ürünlerini bekletmez, onaylı mal kabul bekletir; tam ve kategori sayımı bütün depoyu kapatır", async () => {
    const { bolumKasaBekliyor } = await import("../src/lib/perakende/depo-bolumu");
    const depo = await depoAc(3);
    const [x, c, d] = depo.bolum;
    const [urun, gelen] = await urunAc(2);
    await baslangic(depo.id, [urun, gelen].map((u) => ({ urun: u, bolumler: [[x, 2], [c, 5]] as [number, number][], bolumsuz: 0 })));
    const id = await sayimAc(depo.id, [x]);
    await okut(id, [[urun, 2], [gelen, 2]], 5);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id);
    const m = await malBelgesi(depo.id, [[gelen, 1, c]], 20);
    const ad = (await db.select({ ad: s.perakendeUrunler.ad }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, gelen)))[0].ad;
    await tasi(depo.id, c, d, [[urun, 1]]);
    await red(tasi(depo.id, c, d, [[gelen, 1]]), bolumKasaBekliyor(ad));
    assert.equal((await y.bolumdekiler(kisi.mudur, SUBE, depo.id, c, db)).bekleyen, 1);
    await kasa.uygula(m);
    assert.equal(await kasa.uygula(id), "uygulandi");
    await tasi(depo.id, c, d, [[gelen, 1]]);
    for (const kapsam of [{ kapsam: "tam" as const }, { kapsam: "bolum" as const, kategoriler: ["Bath"] }]) {
      const s2 = (await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", ...kapsam, depo: depo.id }, db)).id;
      await red(tasi(depo.id, c, d, [[urun, 1]]), KAPALI);
      const l = await y.bolumdekiler(kisi.mudur, SUBE, depo.id, c, db);
      assert.deepEqual([l.sayimda, l.sayim], [true, { id: s2, bolumler: null }]);
      await iptal(s2);
    }
  });

  /** Ürünün bu depodaki geçerli sözü ve onu yazan */
  const yerSozu = async (depo: number, urun: number) => {
    const x = (await ry.rafSozleri(db, SUBE, depo, [urun])).get(urun);
    return [x?.kaynak, (x?.raflar ?? []).map((r) => r.ad).sort()];
  };
  const elleYaz = (depo: number, urunId: number, raflar: string[], an: Date) => db.insert(s.magazaStokRafKayitlari).values({ branchId: SUBE, urunId, depoId: depo, raflar, kaynak: "elle", an, kisiAdi: "Wanjiru" });

  test("sayım kapanınca taşınan ürünün yeri bölümlerin son halinden yazılır: uygulandı, iptal, geri çekildi, iç depolar kapalıyken iptal; elle yazılan kalır", async () => {
    const subeOzelligi = (features: string[]) => db.update(s.branches).set({ features }).where(eq(s.branches.id, SUBE));
    for (const son of ["uygulandi", "iptal", "geri_cekildi", "kapaliyken_iptal"] as const) {
      const depo = await depoAc(4);
      const [a, bb, c, d] = depo.bolum;
      const [sozsuz, eskiSozlu, sayimda, elle, bosalan] = await urunAc(5);
      await baslangic(depo.id, [
        { urun: sozsuz, bolumler: [[bb, 4], [d, 2]], bolumsuz: 0 },
        { urun: eskiSozlu, bolumler: [[bb, 4], [d, 2]], bolumsuz: 0 },
        { urun: sayimda, bolumler: [[a, 3], [bb, 4]], bolumsuz: 0 },
        { urun: elle, bolumler: [[bb, 4], [d, 2]], bolumsuz: 0 },
        { urun: bosalan, bolumler: [[bb, 1]], bolumsuz: 0 },
      ]);
      await elleYaz(depo.id, eskiSozlu, ["Arka raf"], dk(-50));
      const id = await sayimAc(depo.id, [a]);
      await tasi(depo.id, bb, c, [sozsuz, eskiSozlu, sayimda, elle].map((u): [number, number] => [u, 4]));
      await tasi(depo.id, bb, c, [[bosalan, 1]]);
      await mal(depo.id, [[bosalan, -1, c]], (Date.now() - BAS) / 60_000);
      assert.deepEqual([await yerSozu(depo.id, sozsuz), await yerSozu(depo.id, eskiSozlu)], [["bolum", ["Raf C"]], ["bolum", ["Arka raf", "Raf C"]]], "sayım sürerken yalnız taşımanın iki bölümü değişir");
      await elleYaz(depo.id, elle, ["Kolon 4"], new Date());
      if (son === "iptal") await iptal(id);
      else if (son === "kapaliyken_iptal") {
        await subeOzelligi(MAGAZA.features.filter((x) => x !== "icdepo"));
        await iptal(id).finally(() => subeOzelligi(MAGAZA.features));
        assert.equal((await belgeOku(id)).durum, "iptal");
        // Yer yazılamadı ama iptal durmadı
        assert.deepEqual(await yerSozu(depo.id, sozsuz), ["bolum", ["Raf C"]]);
        continue;
      } else {
        await bosDe(id, a);
        await bitir(id);
        await kasa.sonuc(id);
        await onayla(id, { bulunamayan: "birak" });
        if (son === "uygulandi") assert.equal(await kasa.uygula(id), "uygulandi");
        else await b.belgeyiGeriCek(kisi.mudur, id, "Yanlış onaylandı", db);
      }
      assert.equal((await belgeOku(id)).durum, son);
      assert.deepEqual(
        await Promise.all([sozsuz, eskiSozlu, sayimda, elle, bosalan].map((u) => yerSozu(depo.id, u))),
        [["bolum", ["Raf C", "Raf D"]], ["bolum", ["Raf C", "Raf D"]], ["bolum", ["Raf A", "Raf C"]], ["elle", ["Kolon 4"]], ["bolum", []]],
        son,
      );
    }
  });

  test("sayım kapanınca yeri zaten doğru olan ürüne yeniden yazılmaz: sayımdan önce taşınan ve sayım sürerken taşınan", async () => {
    const depo = await depoAc(3);
    const [a, bb, c] = depo.bolum;
    const [once, dogru] = await urunAc(2);
    await baslangic(depo.id, [once, dogru].map((urun) => ({ urun, bolumler: [[bb, 4]] as [number, number][], bolumsuz: 0 })));
    await tasi(depo.id, bb, c, [[once, 1]]);
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", depo: depo.id, bolumler: [a] }, db);
    await tasi(depo.id, bb, c, [[dogru, 1]]);
    const t = s.magazaStokRafKayitlari;
    const say = async () => (await db.select({ id: t.id }).from(t).where(eq(t.depoId, depo.id))).length;
    assert.deepEqual([await yerSozu(depo.id, once), await yerSozu(depo.id, dogru)], [["bolum", ["Raf B", "Raf C"]], ["bolum", ["Raf B", "Raf C"]]]);
    const n = await say();
    await iptal(id);
    assert.equal(await say(), n);
  });

  test("tohumlu dünya, sayım sürerken serbest bölümler arasında rastgele taşımalarla: kasaya giden, sayılan bölümler ve toplam aynı; taşınanın yeri son hali", async () => {
    let tasinan = 0;
    for (let tohum = 1; tohum <= 6; tohum++) {
      const calis = async (tasinir: boolean) => {
        const [r, rt] = [rastgele(tohum * 211), rastgele(tohum * 977)];
        const depo = await depoAc(6);
        const [sayilan, serbest] = [depo.bolum.slice(0, 3), depo.bolum.slice(3)];
        const urunler = await urunAc(20);
        await baslangic(depo.id, urunler.map((urun) => ({ urun, bolumler: depo.bolum.map((x): [number, number] => [x, r.olur(0.4) ? 0 : r.tam(8)]), bolumsuz: r.tam(5) })));
        const tasindi = new Set<number>();
        const gezdir = async () => {
          if (!tasinir) return;
          for (let i = 0; i < 2; i++) {
            const k = rt.sec(serbest);
            const h = rt.sec(serbest.filter((x) => x !== k));
            const l = (await y.bolumdekiler(kisi.mudur, SUBE, depo.id, k, db)).urunler.flatMap((u): [number, number][] => (!u.bekliyor && rt.olur(0.4) ? [[u.id, 1 + rt.tam(u.adet)]] : []));
            if (l.length) await tasi(depo.id, k, h, l);
            for (const [u] of l) tasindi.add(u);
          }
        };
        const id = await sayimAc(depo.id, sayilan);
        await gezdir();
        for (const [i, bolum] of sayilan.entries()) {
          await okut(id, urunler.flatMap((u): Satir[] => (r.olur(0.6) ? [[u, 1 + r.tam(8), bolum]] : [])), 5 + i * 3);
          const l = urunler.flatMap((u): Satir[] => (r.olur(0.2) ? [[u, 1 + r.tam(3), r.sec(depo.bolum)]] : []));
          if (l.length) await mal(depo.id, l, 6 + i * 3);
          await gezdir();
        }
        await bitir(id);
        await gezdir();
        await kasa.sonuc(id);
        await gezdir();
        const c: BolumOnayCevaplari = { bulunamayan: tohum % 2 ? "sifirla" : "bolumsuz", kalan: "birak" };
        const yeniden = (await ekran(id, c)).satirlar.filter((x) => x.sonuc?.durum === "yeniden").length;
        assert.equal(yeniden, 0, `tohum ${tohum}: baştan sayılacak yok`);
        await onayla(id, c);
        await gezdir();
        const sirasi = new Map(urunler.map((u, i) => [u, i]));
        const giden = (await kasa.cikti(id)).c.satirlar.map((x) => [sirasi.get(x[0]), x[3], x[5]]);
        assert.equal(await kasa.uygula(id), "uygulandi");
        const son = await Promise.all(urunler.map((u) => durum(depo, u)));
        for (const u of tasindi) {
          const { bolumler } = son[sirasi.get(u)!];
          assert.deepEqual(await yerSozu(depo.id, u), ["bolum", depo.bolum.flatMap((_, i) => (bolumler[i] > 0 ? [`Raf ${"ABCDEF"[i]}`] : []))], `tohum ${tohum}: yer`);
        }
        tasinan += tasindi.size;
        return { giden, son: son.map((x) => [x.bolumler.slice(0, 3), x.bolumler.slice(3).reduce((t, n) => t + n, 0), x.bolumsuz, x.toplam]) };
      };
      assert.deepEqual(await calis(true), await calis(false), `tohum ${tohum}`);
    }
    assert.ok(tasinan > 60, `${tasinan} ürün taşındı`);
  });

  test("bir depoda sayım uygulanırken öbür depoda taşıma: birbirini kilitlemez", async () => {
    const [bir, iki] = [await depoAc(2), await depoAc(2)];
    const [sayilan, tasinan] = await urunAc(2);
    await baslangic(bir.id, [{ urun: sayilan, bolumler: [[bir.bolum[0], 4]], bolumsuz: 0 }]);
    await baslangic(iki.id, [{ urun: tasinan, bolumler: [[iki.bolum[0], 5]], bolumsuz: 0 }]);
    const id = await sayimAc(bir.id, [bir.bolum[0]]);
    await okut(id, [[sayilan, 4]]);
    await bitir(id);
    await kasa.sonuc(id);
    await onayla(id);
    const bildir = (await kasa.uygula(id, { bildir: false })) as () => Promise<unknown>;
    // Taşınan ürünün satırı tutulur: taşıma yarıda, uygulama ardında bekler
    assert.deepEqual(await sirayla("perakende_urunler", tasinan, [() => tasi(iki.id, iki.bolum[0], iki.bolum[1], [[tasinan, 2]]), bildir]), [null, null]);
    assert.equal((await belgeOku(id)).durum, "uygulandi");
    await bekle(iki, tasinan, [3, 2], 0, "taşındı");
  });

  test("taşınan ürünün yerini düzelten iptal ile aynı deponun taşıması birbirini kilitlemez", async () => {
    const depo = await depoAc(4);
    const [a, bb, c, d] = depo.bolum;
    const [urun] = await urunAc();
    await baslangic(depo.id, [{ urun, bolumler: [[bb, 4], [d, 2]], bolumsuz: 0 }]);
    const id = await sayimAc(depo.id, [a]);
    await tasi(depo.id, bb, c, [[urun, 1]]);
    assert.deepEqual(await sirayla("perakende_urunler", urun, [() => iptal(id), () => tasi(depo.id, bb, c, [[urun, 1]])]), [null, null]);
    assert.deepEqual(await yerSozu(depo.id, urun), ["bolum", ["Raf B", "Raf C", "Raf D"]]);
    await bekle(depo, urun, [0, 2, 2, 2], 0, "iki kez taşındı");
  });

  test("seçildikten sonra sayılıp uygulanan bölümün taşıması reddedilir: mal ikinci kez taşınmaz; sayılmayan bölüm, iptal edilen sayım, yeni seçim ve düzeltme geçer", async () => {
    const depo = await depoAc(4);
    const [x, z, c, d] = depo.bolum;
    const [urun, eksi] = await urunAc(2);
    await baslangic(depo.id, [{ urun, bolumler: [[c, 6]], bolumsuz: 0 }, { urun: eksi, bolumler: [[x, 5]], bolumsuz: 0 }]);
    const okundu = async () => (await y.bolumdekiler(kisi.personel, SUBE, depo.id, c, db)).an;
    const gonder = (kaynak: number | null, hedef: number | null, an: string | undefined, islemId: string = randomUUID(), kim = kisi.personel) =>
      y.bolumTasi(kim, SUBE, { islemId, depoId: depo.id, kaynakBolumId: kaynak, hedefBolumId: hedef, satirlar: [{ urunId: urun, adet: 3 }], ...(an ? { okundu: an } : {}) }, db);
    const say = async (bolumler: number[], satirlar: [number, number, number][], bos: number[] = []) => {
      const id = await sayimAc(depo.id, bolumler);
      if (satirlar.length) await okut(id, satirlar);
      if (bos.length) await bosDe(id, ...bos);
      return id;
    };
    const uygula = async (id: number) => {
      await bitir(id);
      await kasa.sonuc(id);
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
    };
    const once = await okundu();
    // Yazılmış ama yanıtı gelmemiş taşıma: sayımdan sonra yinelenince yine başarı, ikinci kez yazılmaz
    const yazilan = randomUUID();
    await gonder(c, d, once, yazilan);
    await bekle(depo, urun, [0, 0, 3, 3], 0, "ilk taşıma");
    // 1 daha elle D'ye taşındı ama yazılmadı; D sayıldı, 3 + 3 bulundu
    const iptalli = await say([d], []);
    await iptal(iptalli);
    const atlanan = await say([x, z], [[eksi, 5, x]]);
    await bs.sayimBolumleriniYaz(kisi.personel, atlanan, { durumlar: [{ id: z, durum: "sayilmadi" }] }, db);
    await uygula(atlanan);
    await gonder(d, z, once);
    await gonder(z, d, once);
    const sayilan = await say([d], [[urun, 6, d]]);
    await uygula(sayilan);
    // Kasanın saati geri: karar panelin yazdığı onay anıyla verilir
    await db.update(s.magazaStokBelgeleri).set({ uygulandiAt: dk(-45) }).where(eq(s.magazaStokBelgeleri.id, sayilan));
    const SAYILDI = magazaHata.tr.depoBolumu.bolumSayildi;
    const son = await durum(depo, urun);
    for (const [k, h] of [[c, d], [d, c], [null, d]] as const) await red(gonder(k, h, once), SAYILDI);
    await red(gonder(c, d, once, randomUUID(), kisi.mudur), SAYILDI);
    assert.deepEqual(await gonder(c, d, once, yazilan), { urun: 1, adet: 3, tekrar: true });
    assert.deepEqual(await durum(depo, urun), son, "ret hiçbir şey yazmaz");
    await red(y.bolumTasi(kisi.mudur, SUBE, { islemId: randomUUID(), depoId: depo.id, kaynakBolumId: c, hedefBolumId: d, satirlar: [{ urunId: urun, adet: 1 }], okundu: "dün" }, db), magazaHata.tr.belge.bilgiGecersiz);
    // Sayımdan sonra okunan listeyle ve eski ekranın an taşımayan isteğiyle geçer
    await gonder(d, c, await okundu());
    await gonder(c, d, undefined);
    // Eksiği kapatan düzeltmeyi sunucu o anki eksikle zaten denetler
    kasa.oyna(depo.id, eksi, Date.now(), -2);
    await kasa.ozet();
    const eksik = (await y.urununBolumleri(kisi.mudur, SUBE, depo.id, eksi, db))?.eksik;
    assert.equal(eksik, 2);
    const duzelt = (adet: number, ...ek: { urunId: number; adet: number }[]) =>
      y.bolumTasi(kisi.mudur, SUBE, { islemId: randomUUID(), depoId: depo.id, kaynakBolumId: x, hedefBolumId: null, satirlar: [{ urunId: eksi, adet }, ...ek], duzeltme: { urunId: eksi, adet: 2 }, okundu: once }, db);
    // Eksiğin üstündeki adet ve başka ürün düzeltme değildir: sayılan bölümden ikinci kez çıkardı
    await red(duzelt(4), SAYILDI);
    await red(duzelt(2, { urunId: urun, adet: 1 }), SAYILDI);
    await duzelt(2);
  });

  test("taşıma geçmişi: sayana yalnız sayım sürerken yapılan taşıma varsa liste boş ama sayım yüzünden gizli", async () => {
    const depo = await depoAc(3);
    const [x, c, d] = depo.bolum;
    const [urun] = await urunAc();
    const id = await sayimAc(depo.id, [x]);
    await mal(depo.id, [[urun, 5, c]], 5);
    const oku = async (kim: Kisi) => {
      const g = await y.bolumTasimalari(kim, SUBE, depo.id, null, db);
      return [g.tasimalar.length, g.gizli];
    };
    assert.deepEqual([await oku(kisi.personel), await oku(kisi.mudur)], [[0, true], [0, false]]);
    await tasi(depo.id, c, d, [[urun, 1]]);
    assert.deepEqual([await oku(kisi.personel), await oku(kisi.mudur)], [[0, true], [1, false]]);
    await iptal(id);
    assert.deepEqual(await oku(kisi.personel), [1, false]);
  });
});
