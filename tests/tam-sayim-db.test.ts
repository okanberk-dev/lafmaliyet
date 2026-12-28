// Bölümlere ayrılmış deponun tam sayımı sürerken giren ya da çıkan mal (docs/MAGAZA-STOK.md › Bölümler › Sayım) gerçek eylemlerle,
// gerçek Postgres'te; kasa zamanlı bir benzetimdir (tests/helpers/zamanli-kasa.ts). Saf eşi tests/tam-sayim.test.ts.
// - tarifin örnek tablosu (docs/planlar/kalan/bolum-sayimi.md §8 B5): iki kez sayılacak ürün kasaya gitmez, stoğu belgelerin yazdığı
//   gibi kalır; rakamı hareketle açıklanmayan ürün işaret ister;
// - yanıttan sonra geri çekilen, uygulanmayan ya da geç uygulanan belge; yeniden hesap; Sıfırla; yalnız dışarıda kalan ürünlü sayım;
// - öbür sayımların satırı ve kasaya gideni kasanın bildirdiği gibi kalır, sayanın gördüğü değişmez.
//
// TAM_SAYIM_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/tam-sayim-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import { gerekenIsaretler } from "../src/lib/perakende/onay-noktalari";
import * as s from "../src/server/db/schema";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.TAM_SAYIM_TEST_DATABASE_URL;
const DB_NAME = `lm_tam_sayim_${process.pid}`;
const KASA = "KASA-nairobi-T1";
const SUBE = "nairobi";
const H = magazaHata.tr.belge.onay;
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type DB = import("../src/server/db").DB;
type Rol = "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
/** Raf: 0 A, 1 B, null bölümü yazılmamış */
type Raf = 0 | 1 | null;
type Okutma = [raf: Raf, adet: number, an: number];
type Mal = [an: number, adet: number, raf: Raf];
interface Ornek {
  /** Ürünün A'da, B'de ve Bölümsüz'de kayıtlı adedi */
  once: [number, number, number];
  okutma: Okutma[];
  mal?: Mal[];
  /** Ürün okutulmadan bölümün gezilmeye başlandığı an */
  gezildi?: [0 | 1, number][];
}

describe("bölümlere ayrılmış deponun tam sayımı, veritabanında", { skip: !SERVER_URL && "TAM_SAYIM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let sb: typeof import("../src/server/perakende/sayim-belgeleri");
  let kasa: ZamanliKasa;
  const kisi = {} as Record<"mudur" | "personel", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "tam-sayim-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    y = await import("../src/server/perakende/depo-bolumu");
    sb = await import("../src/server/perakende/sayim-belgeleri");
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
    kasa.egitim = false;
    const t = s.magazaStokBelgeleri;
    await db.update(t).set({ durum: "iptal" }).where(and(eq(t.branchId, SUBE), inArray(t.durum, ["sayiliyor", "kasada", "incelemede", "onaylandi"])));
  });

  // ---------------------------------------------------------------- Dünya

  let sira = 0;
  /** Sanal gün: saat, testin başından yirmi saat önceden sayılır */
  const BAS = Math.floor(Date.now() / 1000) * 1000 - 20 * 3_600_000;
  const saat = (n: number) => new Date(BAS + Math.round(n * 3_600_000));
  const red = (p: Promise<unknown>, cumle: string) => assert.rejects(p, (e: Error) => (assert.deepEqual([e.constructor.name, e.message], ["UserError", cumle], e.stack), true));
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const satirlarOku = (id: number) => db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId));
  const gecmis = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];

  interface Depo { id: number; raf: number[] }
  const depoAc = async (n = 2): Promise<Depo> => {
    const [d] = await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: `Depo ${++sira}` }).returning({ id: s.magazaDepolari.id });
    if (!n) return { id: d.id, raf: [] };
    const l = await db.insert(s.magazaDepoBolumleri).values(Array.from({ length: n }, (_, i) => ({ branchId: SUBE, depoId: d.id, ad: `Raf ${"ABCD"[i]}` }))).returning({ id: s.magazaDepoBolumleri.id });
    return { id: d.id, raf: l.map((x) => x.id) };
  };
  const urunAc = async (ek: Partial<typeof s.perakendeUrunler.$inferInsert> = {}) =>
    (await db.insert(s.perakendeUrunler).values({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `86${String(sira).padStart(11, "0")}`, fiyat: 1_000_00, alisMaliyeti: 100_00, ...ek }).returning({ id: s.perakendeUrunler.id }))[0].id;
  const baslangic = async (depo: Depo, urun: number, once: readonly number[]) => {
    const l = depo.raf.flatMap((bolumId, i) => (once[i] ? [{ branchId: SUBE, bolumId, urunId: urun, islemId: randomUUID(), miktar: once[i], an: saat(1) }] : []));
    if (l.length) await db.insert(s.magazaStokBolumHareketleri).values(l);
    kasa.oyna(depo.id, urun, saat(1).getTime(), once.reduce((a, n) => a + n, 0));
    await kasa.ozet();
  };
  const okut = async (belge: number, depo: Depo, l: readonly (readonly [urun: number, raf: Raf, adet: number, an: number])[], kim = kisi.personel) => {
    const olaylar = l.map(([urunId, raf, adet, an]) => ({ id: randomUUID(), zaman: saat(an).toISOString(), adet, urunId, ...(raf === null ? {} : { bolumId: depo.raf[raf] }) }));
    const r = await b.okutmalariYaz(kim, belge, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar }, db);
    assert.equal(r.yazilan, olaylar.length, JSON.stringify(r));
    return olaylar.map((x) => x.id);
  };
  const erkenAc = (id: number) => db.update(s.magazaStokBelgeleri).set({ acildiAt: saat(2) }).where(eq(s.magazaStokBelgeleri.id, id));
  /** `an` saatinde tamamlanmış mal belgesi (artı mal kabul, eksi çıkış; `kaynak` verilirse oradan transfer); kasada uygulanmadı */
  const belgesi = async (depo: Depo, l: readonly (readonly [urun: number, adet: number, raf: Raf])[], an: number, kaynak?: Depo) => {
    const ac = kaynak ? { tur: "transfer", depo: kaynak.id, hedefDepo: depo.id } : l[0][1] > 0 ? { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: depo.id } : { tur: "cikis", neden: "hasar", depo: depo.id };
    const { id } = await b.belgeAc(kisi.mudur, SUBE, ac as Parameters<typeof b.belgeAc>[2], db);
    await erkenAc(id);
    await okut(id, depo, l.map(([u, n, raf]) => [u, raf, Math.abs(n), an] as const), kisi.mudur);
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, l.map(([u]) => u));
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: saat(an) }).where(eq(s.magazaStokBelgeleri.id, id));
    return id;
  };
  const mal = async (...a: Parameters<typeof belgesi>) => {
    const id = await belgesi(...a);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  const sayimAc = async (depo: Depo | null, ek: Record<string, unknown> = {}) => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam", ...(depo ? { depo: depo.id } : {}), ...ek } as Parameters<typeof b.belgeAc>[2], db);
    await erkenAc(id);
    return id;
  };
  const bitir = async (id: number) => {
    await b.sayimiBitir(kisi.personel, id, db);
    await kasa.sonuc(id);
  };
  const liste = (id: number, suzgec?: Parameters<typeof b.farkListesi>[3]) => b.farkListesi(kisi.mudur, id, SUBE, { boy: 100, ...suzgec }, db);
  const noktalar = async (id: number) => (await liste(id)).noktalar;
  type Karar = "degistirme" | "sifirla";
  const onayla = async (id: number, karar: Karar = "degistirme", bakilan?: string[]) =>
    b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: karar, surum: (await belgeOku(id)).surum, bakilan: bakilan ?? gerekenIsaretler(await noktalar(id), karar) }, db);
  /** Ürünün A, B ve Bölümsüz'deki stoğu */
  const stok = async (depo: Depo, urun: number) => {
    const kayit = (await y.bolumBakiyeleri(db, SUBE, { depoIds: [depo.id], urunIds: [urun] })).get(depo.id)?.get(urun) ?? new Map<number, number>();
    const raflar = depo.raf.map((x) => kayit.get(x) ?? 0);
    return [...raflar, kasa.stok(depo.id, urun) - raflar.reduce((a, n) => a + n, 0)];
  };

  /** Örneğin dünyası: tek ürünlü depo, sayım açılır, okutma ve belgeler zaman sırasıyla, sayım biter ve kasa yanıtlar */
  const oyna = async (o: Ornek, ek: { belgeler?: (depo: Depo, urun: number) => Promise<unknown> } = {}) => {
    const depo = await depoAc();
    const [urun, dolgu] = [await urunAc(), await urunAc()];
    await baslangic(depo, urun, o.once);
    // Bölümü gezilmiş yapan ürün: gezildiği yerde bir tane
    await baslangic(depo, dolgu, [0, 1].map((raf) => (o.gezildi?.some(([x]) => x === raf) ? 1 : 0)));
    const id = await sayimAc(depo);
    for (const [raf, an] of o.gezildi ?? []) await okut(id, depo, [[dolgu, raf, 1, an]]);
    await okut(id, depo, o.okutma.map(([raf, adet, an]) => [urun, raf, adet, an] as const));
    for (const [an, adet, raf] of o.mal ?? []) await mal(depo, [[urun, adet, raf]], an);
    await ek.belgeler?.(depo, urun);
    await bitir(id);
    const satir = (await satirlarOku(id)).find((x) => x.urunId === urun)!;
    return { id, depo, urun, dolgu, satir };
  };
  /** Kasaya giden onaylı satırlar */
  const giden = async (id: number) => (await kasa.cikti(id)).c.satirlar.map((x) => [x[0], x[3], x[5]]);

  // ---------------------------------------------------------------- Örnek tablosu

  const [A, B] = [0, 1] as const;
  const TUTAN: [ad: string, o: Ornek, son: number[]][] = [
    ["16: A sayıldıktan sonra B'ye mal geldi, B onunla sayıldı", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[12, 5, B]] }, [3, 9, 0]],
    ["16'nın aynası: B sayılmadan önce B'den mal çıktı", { once: [5, 4, 0], okutma: [[A, 5, 10], [B, 2, 15]], mal: [[12, -2, B]] }, [5, 2, 0]],
    ["A'dan sayıldıktan sonra çıktı, B'ye sayılmadan önce geldi", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[11, -2, A], [12, 5, B]] }, [1, 9, 0]],
    ["bölümü yazılmamış mal rafa konmamış, adıyla gelen sayılmış", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[11, 2, null], [12, 5, B]] }, [3, 9, 2]],
    ["B boşken gezildi, sonra mal geldi, sonra A sayıldı", { once: [5, 0, 0], okutma: [[A, 5, 10]], mal: [[9.5, 5, B]], gezildi: [[B, 9]] }, [5, 5, 0]],
    ["B'nin hepsi gezilmeden önce adıyla çıktı", { once: [3, 4, 0], okutma: [[A, 3, 10]], mal: [[12, -4, B]], gezildi: [[B, 14]] }, [3, 0, 0]],
  ];
  for (const [ad, o, son] of TUTAN) {
    test(`iki kez sayılacak mal, kaydı sayım doğruladı: ${ad}`, async () => {
      const { id, depo, urun, satir } = await oyna(o);
      assert.deepEqual([satir.fark, satir.beklenen], [null, satir.sayilan]);
      const l = await liste(id);
      assert.equal(l.noktalar?.karisik, undefined, "işaret istemez");
      assert.equal(l.satirlar.find((x) => x.urunId === urun)?.fark, 0, "fark listesinde tutuyor");
      assert.equal(l.bosalacakBolumler, undefined, "boşalacak bölüm uyarısı yok");
      await onayla(id);
      assert.ok(!(await giden(id)).some(([u]) => u === urun), "kasaya gitmez");
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.deepEqual(await stok(depo, urun), son);
    });
  }

  const DISARIDA: [ad: string, o: Ornek, son: number[]][] = [
    ["17: gelen malın bölümü yazılmamış", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[12, 5, null]] }, [3, 4, 5]],
    ["25: bölümü yazılmamış giriş ve çıkış birbirini götürür", { once: [6, 4, 0], okutma: [[A, 6, 10], [B, 9, 15]], mal: [[11, 5, null], [11.5, -5, null]] }, [6, 4, 0]],
    ["16, B'de bir adet eksik", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 8, 15]], mal: [[12, 5, B]] }, [3, 9, 0]],
    ["50 yazılan mal 45 çıktı", { once: [2, 0, 0], okutma: [[A, 2, 10], [B, 45, 15]], mal: [[12, 50, B]] }, [2, 50, 0]],
    ["tek bölümün iki okutması arasında mal geldi", { once: [4, 0, 0], okutma: [[A, 4, 10], [A, 5, 13]], mal: [[12, 5, A]] }, [9, 0, 0]],
    ["B'nin iki okutması arasında mal geldi", { once: [3, 4, 0], okutma: [[B, 4, 10], [A, 3, 11], [B, 5, 13]], mal: [[12, 5, B]] }, [3, 9, 0]],
    ["okutmaların bir kısmı bölümsüz", { once: [3, 4, 0], okutma: [[A, 3, 10], [null, 9, 15]], mal: [[12, 5, B]] }, [3, 9, 0]],
    ["B'nin hepsi bölümü yazılmadan çıktı", { once: [3, 0, 4], okutma: [[A, 3, 10]], mal: [[12, -4, null]], gezildi: [[B, 14]] }, [3, 0, 0]],
  ];
  for (const [ad, o, son] of DISARIDA) {
    test(`hareketle açıklanmayan rakam sayımın dışında, işaret ister: ${ad}`, async () => {
      const { id, depo, urun, satir } = await oyna(o);
      assert.equal(satir.fark, null);
      assert.ok(satir.beklenen !== null && satir.beklenen !== satir.sayilan, JSON.stringify(satir));
      const l = await liste(id, { suzgec: "karisik" });
      assert.deepEqual([l.noktalar?.karisik, l.sayilar.karisik, l.suzgec, l.satirlar.map((x) => [x.urunId, x.fark])], [{ urun: 1 }, 1, "karisik", [[urun, null]]]);
      assert.equal(l.noktalar?.hesapsiz, undefined, "kasanın hesaplamadığı ürünle karışmaz");
      const isaretler = gerekenIsaretler(l.noktalar, "degistirme");
      assert.ok(isaretler.includes("karisik:1"), String(isaretler));
      await red(onayla(id, "degistirme", isaretler.filter((x) => x !== "karisik:1")), H.bakilmadi);
      await onayla(id, "degistirme", isaretler);
      assert.match((await gecmis()).detail!, /; bakıldı: .*sayılırken hareketi olup sayımın dışında kalan 1 ürün$/);
      assert.ok(!(await giden(id)).some(([u]) => u === urun), "kasaya gitmez");
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.deepEqual(await stok(depo, urun), son);
    });
  }

  const BUGUNKU: [ad: string, o: Ornek, toplam: number, soru: 0 | 1][] = [
    ["14: mal sayılmış bölüme geldi", { once: [5, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]], mal: [[12, 5, A]] }, 12, 1],
    ["15: sayılmış bölümden çıktı", { once: [5, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]], mal: [[11, -2, A]] }, 5, 1],
    ["19: bölümü yazılmamış mal rafa konmadı", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]], mal: [[12, 5, null]] }, 12, 1],
    ["22: Bölümsüz'deki mal sayılırken A'dan çıktı", { once: [0, 0, 10], okutma: [[A, 6, 10], [B, 4, 12]], mal: [[11, -2, A]] }, 8, 1],
    ["26: gezilmiş boş bölüme sonradan geldi", { once: [5, 0, 0], okutma: [[A, 5, 10]], mal: [[11, 5, B]], gezildi: [[B, 9]] }, 10, 0],
    ["hareket yok, bir adet eksik", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 3, 15]] }, 6, 0],
  ];
  for (const [ad, o, toplam, soru] of BUGUNKU) {
    test(`bugünkü gibi yazılır: ${ad}`, async () => {
      const { id, depo, urun, satir } = await oyna(o);
      const beklenen = kasa.stok(depo.id, urun, satir.ilkOkutma!.getTime());
      assert.deepEqual([satir.beklenen, satir.fark], [beklenen, satir.sayilan - beklenen]);
      assert.equal((await noktalar(id))?.karisik, undefined);
      // Malın hareketi okutmalara karışmıyorsa belge sorulur; "sayımdan sonra" yanıtı kasanın bugünkü davranışıdır
      const { belgeler } = await sb.belgeSorulari(db, await belgeOku(id));
      assert.equal(belgeler.length, soru);
      for (const x of belgeler) await sb.sayimBelgesiniYanitla(kisi.mudur, id, { belge: x.id, icinde: !x.giris, surum: (await belgeOku(id)).surum }, db);
      await onayla(id);
      assert.deepEqual((await giden(id)).find(([u]) => u === urun), [urun, satir.sayilan, satir.fark]);
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.equal(kasa.stok(depo.id, urun), toplam);
    });
  }

  // ---------------------------------------------------------------- Sayımdan sonra tamamlanan belge (§11)

  /** Sayım, ardından tamamlanan belge; belge sayımdan sonra biter, sorulursa mal gerçekte sayımdan önce yer değiştirmişti */
  const sonradan = async (okutma: Okutma[], gelen: Mal[], once: Ornek["once"] = [48, 0, 0], gezildi: Ornek["gezildi"] = undefined) => {
    const { id, depo, urun, satir } = await oyna({ once, okutma, mal: gelen, gezildi });
    const sorular = await sb.belgeSorulari(db, await belgeOku(id));
    for (const x of sorular.belgeler) await sb.sayimBelgesiniYanitla(kisi.mudur, id, { belge: x.id, icinde: x.giris, surum: (await belgeOku(id)).surum }, db);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return { soru: sorular.belgeler.length, satir, kasa: kasa.stok(depo.id, urun), stok: await stok(depo, urun) };
  };

  test("son okutmadan sonra tamamlanan çıkış bölümlü depoda da sorulur: raftan önceden çıkmış mal ikinci kez düşülmez", async () => {
    for (const [ad, okutma, gelen] of [
      ["okutma ve belge bölümsüz", [[null, 30, 3]], [[5, -18, null]]],
      ["okutma ve belge bölümlü", [[A, 30, 3]], [[5, -18, A]]],
      ["okutma bölümsüz, belge bölümlü", [[null, 30, 3]], [[5, -18, A]]],
      ["bölümsüz iki okutma arasında", [[null, 20, 3], [null, 10, 5.5]], [[5, -18, null]]],
    ] as [string, Okutma[], Mal[]][]) {
      const r = await sonradan(okutma, gelen);
      assert.deepEqual([r.soru, r.kasa], [1, 30], ad);
    }
  });

  test("hiçbir okutmanın bölümü yazılmamış: iki okutma arasında gelen mal sorulur; yanıt sayılanı ikiye katlamaz", async () => {
    // Kasa 7 bekliyordu, 12 sayıldı, arada 5 geldi: "sonra geldi" bugünkü gibi yazılır, "buradaydı" sayılanı bırakır
    for (const [icinde, toplam] of [[false, 17], [true, 12]] as const) {
      const { id, depo, urun, satir } = await oyna({ once: [0, 0, 7], okutma: [[null, 3, 10], [null, 9, 15]], mal: [[12, 5, null]] });
      assert.deepEqual([satir.beklenen, satir.fark], [7, 5]);
      const { belgeler } = await sb.belgeSorulari(db, await belgeOku(id));
      assert.deepEqual(belgeler.map((x) => [x.giris, x.adet, x.ornekler[0].icindeyse, x.ornekler[0].disindaysa]), [[true, 5, 12, 17]]);
      await sb.sayimBelgesiniYanitla(kisi.mudur, id, { belge: belgeler[0].id, icinde, surum: (await belgeOku(id)).surum }, db);
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.equal(kasa.stok(depo.id, urun), toplam);
    }
  });

  test("gezilmiş boş bölüme adıyla sonradan gelen mal sorulmaz; ürünün bulunduğu ya da gezilmemiş bölüme gelen sorulur", async () => {
    // B gezildi, ürün orada yoktu: gelen mal sayımın dışındadır
    assert.deepEqual(await sonradan([[A, 5, 10]], [[11, 5, B]], [5, 0, 0], [[B, 9]]).then((r) => [r.soru, r.stok]), [0, [5, 5, 0]]);
    // Ürün A'da sayıldı, mal da A'ya yazıldı: sayılanın içinde olabilir
    assert.deepEqual(await sonradan([[A, 8, 10]], [[11, 5, A]], [3, 0, 0]).then((r) => [r.soru, r.kasa]), [1, 8]);
    // B hiç gezilmedi
    assert.deepEqual(await sonradan([[A, 8, 10]], [[11, 5, B]], [3, 0, 0]).then((r) => [r.soru, r.kasa]), [1, 8]);
    // Bölümü yazılmamış
    assert.deepEqual(await sonradan([[A, 8, 10]], [[11, 5, null]], [3, 0, 0], [[B, 9]]).then((r) => [r.soru, r.kasa]), [1, 8]);
  });

  test("ürünün bölümsüz okutması varsa gezilmiş bölüme gelen mal da sorulur: o okutma o bölümde yapılmış olabilir", async () => {
    for (const [ad, okutma, gelen] of [
      ["hepsi bölümsüz", [[null, 30, 3]], [[11, 10, B]]],
      ["kalanı bölümsüz", [[A, 20, 3], [null, 10, 3.5]], [[11, 10, B]]],
      ["belge bitişten önce", [[null, 30, 3]], [[9.5, 10, B]]],
    ] as [string, Okutma[], Mal[]][]) {
      const r = await sonradan(okutma, gelen, [20, 0, 0], [[B, 9]]);
      assert.deepEqual([r.soru, r.kasa], [1, 30], ad);
    }
  });

  test("belge kendi bölümü okutulduktan sonra, ürün başka bölümde okutulmadan önce tamamlandıysa da sorulur", async () => {
    // A'dan 4 adet daha önce çıkmıştı, belgesi A okutulduktan sonra bitti; B sonra okutuldu
    assert.deepEqual(await sonradan([[A, 10, 3], [B, 5, 5]], [[4, -4, A]], [14, 5, 0]).then((r) => [r.soru, r.kasa]), [1, 15]);
    // Aynısı gelen malda
    assert.deepEqual(await sonradan([[A, 14, 3], [B, 5, 5]], [[4, 4, A]], [10, 5, 0]).then((r) => [r.soru, r.kasa]), [1, 19]);
  });

  test("sorudaki sonuç, sorulmayan belgeyi de sayar: kasada kalacak adedin kendisidir", async () => {
    const { id, depo, urun } = await oyna({ once: [5, 0, 0], okutma: [[A, 5, 3]], mal: [[11, 10, B], [12, -4, A]], gezildi: [[B, 9]] });
    const { belgeler } = await sb.belgeSorulari(db, await belgeOku(id));
    assert.deepEqual(belgeler.map((x) => [x.adet, x.ornekler[0].icindeyse, x.ornekler[0].disindaysa, x.ornekler[0].sorulmayan]), [[4, 11, 15, 10]]);
    await sb.sayimBelgesiniYanitla(kisi.mudur, id, { belge: belgeler[0].id, icinde: true, surum: (await belgeOku(id)).surum }, db);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(kasa.stok(depo.id, urun), 11);
  });

  test("Sıfırla: bitişten sonra çıkan ve aynı bölüme gelen mal bölümün rakamını da doğru bırakır", async () => {
    const depo = await depoAc();
    const [sayilan, urun] = [await urunAc(), await urunAc()];
    await baslangic(depo, sayilan, [5, 0, 0]);
    await baslangic(depo, urun, [10, 0, 0]);
    const id = await sayimAc(depo);
    await okut(id, depo, [[sayilan, A, 5, 3]]);
    await b.sayimiBitir(kisi.personel, id, db);
    await db.update(s.magazaStokBelgeleri).set({ bittiAt: saat(4) }).where(eq(s.magazaStokBelgeleri.id, id));
    await kasa.sonuc(id);
    await mal(depo, [[urun, -4, A]], 5);
    await mal(depo, [[urun, 6, A]], 6);
    for (const x of (await sb.belgeSorulari(db, await belgeOku(id))).belgeler) await sb.sayimBelgesiniYanitla(kisi.mudur, id, { belge: x.id, icinde: x.giris, surum: (await belgeOku(id)).surum }, db);
    await onayla(id, "sifirla");
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.deepEqual([kasa.stok(depo.id, urun), await stok(depo, urun)], [6, [6, 0, 0]]);
  });

  test("Sıfırla: bitişten sonra Bölümsüz'den çıkan mal, ürünün bölümünde olmayan stok göstermez", async () => {
    const depo = await depoAc();
    const [sayilan, urun] = [await urunAc(), await urunAc()];
    await baslangic(depo, sayilan, [5, 0, 0]);
    await baslangic(depo, urun, [6, 0, 4]);
    const id = await sayimAc(depo);
    await okut(id, depo, [[sayilan, A, 5, 3]]);
    await b.sayimiBitir(kisi.personel, id, db);
    await db.update(s.magazaStokBelgeleri).set({ bittiAt: saat(4) }).where(eq(s.magazaStokBelgeleri.id, id));
    await kasa.sonuc(id);
    await mal(depo, [[urun, -4, null]], 5);
    await mal(depo, [[urun, 6, B]], 6);
    await onayla(id, "sifirla");
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.deepEqual([kasa.stok(depo.id, urun), await stok(depo, urun)], [6, [0, 6, 0]]);
  });

  // ---------------------------------------------------------------- Belgenin durumu

  const ON_ALTI: Ornek = { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]] };

  test("16, mal transferle geldi: kaynak depoya bakılmaz, hedefte tutuyor", async () => {
    const { id, depo, urun, satir } = await oyna(ON_ALTI, {
      belgeler: async (depo, urun) => {
        const kaynak = await depoAc(0);
        await baslangic(kaynak, urun, [8]);
        await mal(depo, [[urun, 5, B]], 12, kaynak);
      },
    });
    assert.deepEqual([satir.fark, satir.beklenen], [null, 12]);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.deepEqual(await stok(depo, urun), [3, 9, 0]);
  });

  test("sayılan depodan transfer: Mağaza'ya gidende bölüm yazılıdır, rakam açıklanır; başka depoya gidenin okutması oranın bölümünü anlatır, ürün dışarıda kalır", async () => {
    for (const [hedef, beklenen] of [[null, 7], [await depoAc(0), 9]] as const) {
      const { satir, id } = await oyna({ once: [5, 4, 0], okutma: [[A, 5, 10], [B, 2, 15]] }, {
        belgeler: async (depo, urun) => {
          const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "transfer", depo: depo.id, hedefDepo: hedef?.id ?? null }, db);
          await erkenAc(id);
          await okut(id, depo, [[urun, hedef ? null : B, 2, 12]], kisi.mudur);
          await b.belgeyiTamamla(kisi.mudur, id, db, null, null, [urun]);
          await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: saat(12) }).where(eq(s.magazaStokBelgeleri.id, id));
          assert.equal(await kasa.uygula(id), "uygulandi");
        },
      });
      assert.deepEqual([satir.fark, satir.beklenen, satir.sayilan], [null, beklenen, 7], hedef ? "başka depoya" : "Mağaza'ya");
      await b.belgeyiIptalEt(kisi.mudur, id, "Sınama bitti", db);
    }
  });

  test("16, kasa yanıtlarken belge panelde hâlâ onaylı: kural yine bakar; belgenin sonradan uygulanması ya da geç gelen haberi sayımı kasaya döndürmez", async () => {
    for (const sonradan of [false, true]) {
      let haber: () => Promise<unknown> = async () => {};
      const { id, depo, urun, satir } = await oyna(ON_ALTI, {
        belgeler: async (depo, urun) => {
          const belge = await belgesi(depo, [[urun, 5, B]], 12);
          haber = sonradan ? () => kasa.uygula(belge) : ((await kasa.uygula(belge, { bildir: false })) as typeof haber);
        },
      });
      assert.deepEqual([satir.fark, satir.beklenen], [null, 12]);
      await haber();
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.deepEqual(await stok(depo, urun), [3, 9, 0], sonradan ? "sonradan uygulandı" : "haberi geç geldi");
    }
  });

  test("yanıttan sonra belge geri çekildi: onay sayımı bir kez kasaya geri gönderir, sonraki onay geçer", async () => {
    let belge = 0;
    const { id, depo, urun } = await oyna(ON_ALTI, {
      belgeler: async (depo, urun) => {
        belge = await belgesi(depo, [[urun, 5, B]], 12);
      },
    });
    const isaret = gerekenIsaretler(await noktalar(id), "degistirme");
    await b.belgeyiGeriCek(kisi.mudur, belge, "Yanlış fiş", db);
    const { surum } = await belgeOku(id);
    await red(onayla(id, "degistirme", isaret), H.hareketDegisti);
    const sonra = await belgeOku(id);
    assert.deepEqual([sonra.durum, sonra.surum > surum], ["kasada", true]);
    assert.match((await gecmis()).action, /Stok sayımı yeniden kasaya gitti/);
    await kasa.sonuc(id);
    // Mal hiç gelmemiş: rafta bulunan 5 fazla gerçek farktır
    assert.deepEqual((await satirlarOku(id)).filter((x) => x.urunId === urun).map((x) => [x.beklenen, x.fark]), [[7, 5]]);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(kasa.stok(depo.id, urun), 12);
  });

  test("yanıttan sonra belgenin o ürünü kasada uygulanmadı: sayım yeniden sorulur", async () => {
    let belge = 0;
    const { id, urun } = await oyna(ON_ALTI, {
      belgeler: async (depo, urun) => {
        belge = await belgesi(depo, [[urun, 5, B]], 12);
      },
    });
    assert.equal(await kasa.uygula(belge, { uygulanmayan: [[urun, "hizmet"]] }), "uygulandi");
    await red(onayla(id), H.hareketDegisti);
    await kasa.sonuc(id);
    assert.deepEqual((await satirlarOku(id)).filter((x) => x.urunId === urun).map((x) => x.fark), [5]);
    await onayla(id);
  });

  /** 16'nın belgesi kasada uygulanmış, haberi yolda */
  const haberiYolda = async (o: Parameters<ZamanliKasa["uygula"]>[1] = {}, sonra: (belge: number) => Promise<unknown> = async () => {}) => {
    let belge = 0;
    let haber: () => Promise<unknown> = async () => {};
    const d = await oyna(ON_ALTI, {
      belgeler: async (depo, urun) => {
        belge = await belgesi(depo, [[urun, 5, B]], 12);
        haber = (await kasa.uygula(belge, { ...o, bildir: false, ...(o.uygulanmayan ? { uygulanmayan: [[urun, "hizmet"]] } : {}) })) as typeof haber;
        await sonra(belge);
        await new Promise((r) => setTimeout(r, 5));
      },
    });
    return { ...d, belge, haber };
  };
  const geriCek = (belge: number) => b.belgeyiGeriCek(kisi.mudur, belge, "Yanlış fiş", db);
  /** Saati ileri sunucunun anları sonraki sınamalara kalmasın */
  const anlariGeriAl = async (ne: "1 minute" | "2 hours") => {
    const t = s.magazaStokBelgeleri;
    const once = (x: typeof t.sonucAt | typeof t.updatedAt | typeof t.geriCekildiAt) => sql`${x} - ${ne}::interval`;
    await db.update(t).set({ sonucAt: once(t.sonucAt), updatedAt: once(t.updatedAt), geriCekildiAt: once(t.geriCekildiAt) }).where(eq(t.branchId, SUBE));
  };

  /** Kasanın deneme devri mesajı: belge kasada uygulanmıştı, artık gerçek */
  const devret = async (belge: number, uygulanmayan: [number, "hizmet"][] = []) => {
    const { gecisiIsle } = await import("../src/server/perakende/stok-devir");
    const an = new Date();
    return gecisiIsle(SUBE, { v: 4, sube: SUBE, kasa: KASA, anahtar: `gecis-${randomUUID()}`, an, neden: "geri_yukle", belgeler: [[belge, an, uygulanmayan]], duzeltmeler: [] } as Parameters<typeof gecisiIsle>[1], db);
  };
  /** Panelin saati `ms` ileri (eksi: geri) olan başka bir sunucusu yapar */
  const saatiFarkli = async <T,>(ms: number, is: () => Promise<T>): Promise<T> => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() + ms });
    try {
      return await is();
    } finally {
      mock.timers.reset();
    }
  };

  test("kasanın uyguladığı belge haberi gelmeden geri çekildi: haber gelince sayım yeniden sorulur, mal iki kez sayılmaz", async () => {
    for (const ne of ["yanıttan önce çekildi", "yanıttan sonra çekildi", "çekilince haberi de geldi"] as const) {
      const { id, depo, urun, belge, haber } = await haberiYolda({}, ne === "yanıttan önce çekildi" ? geriCek : undefined);
      if (ne === "yanıttan sonra çekildi") {
        await geriCek(belge);
        await red(onayla(id), H.hareketDegisti);
        await kasa.sonuc(id);
      }
      const satir = async () => (await satirlarOku(id)).filter((x) => x.urunId === urun).map((x) => [x.beklenen, x.fark])[0];
      if (ne === "çekilince haberi de geldi") {
        await geriCek(belge);
        await haber();
      } else {
        assert.deepEqual(await satir(), [7, 5], `${ne}: geri çekilmiş belge görülmez`);
        await haber();
        await red(onayla(id), H.hareketDegisti);
        await kasa.sonuc(id);
      }
      assert.deepEqual(await satir(), [12, null], ne);
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.equal(kasa.stok(depo.id, urun), 12, ne);
    }
  });

  test("haberin hemen ardından gelen yanıt belgeyi görmüştür: sayım yeniden sorulmaz", async () => {
    // Çevrimdışı kasa kuyruğunu sırayla boşaltır: önce geri çekilmiş belgenin haberi, hemen ardından sayımın yanıtı
    for (const [ne, o, sonra] of [["geri çekilmiş belgeyi uygulamış", {}, geriCek], ["belgenin ürününü uygulamamış", { uygulanmayan: [] }, undefined]] as const) {
      const x = await haberiYolda(o as Parameters<typeof haberiYolda>[0], sonra);
      await x.haber();
      await red(onayla(x.id), H.hareketDegisti);
      await kasa.sonuc(x.id);
      await onayla(x.id);
      assert.equal(await kasa.uygula(x.id), "uygulandi", ne);
      assert.equal(kasa.stok(x.depo.id, x.urun), 12, `${ne}: mal iki kez sayılmaz`);
    }
  });

  test("panelin sunucularının saati farklı olsa da yazımların sırası bilinir", async () => {
    // Geri çekme yanıttan önce (saati ileri), geç gelen haber yanıttan sonra (saati geri): yanıt belgeyi görmedi
    const x = await haberiYolda({}, (belge) => saatiFarkli(3_000, () => geriCek(belge)));
    assert.deepEqual([x.satir.beklenen, x.satir.fark], [7, 5]);
    await saatiFarkli(-3_000, x.haber);
    await red(onayla(x.id), H.hareketDegisti);
    await kasa.sonuc(x.id);
    await onayla(x.id);
    assert.equal(await kasa.uygula(x.id), "uygulandi");
    assert.equal(kasa.stok(x.depo.id, x.urun), 12);
    // Geri çekme yanıttan sonra, saati geri olan sunucuda
    const y = await haberiYolda();
    await saatiFarkli(-3_000, () => geriCek(y.belge));
    await red(onayla(y.id), H.hareketDegisti);
    await kasa.sonuc(y.id);
    await onayla(y.id);
    assert.equal(await kasa.uygula(y.id), "uygulandi");
    // Haber yanıttan önce, yanıtı saati geri olan sunucu yazar: yanıt haberi görmüştür
    const z = await haberiYolda({}, geriCek);
    await db.update(s.magazaStokBelgeleri).set({ geriCekildiAt: sql`${s.magazaStokBelgeleri.geriCekildiAt} - interval '10 seconds'` }).where(eq(s.magazaStokBelgeleri.id, z.belge));
    await z.haber();
    await red(onayla(z.id), H.hareketDegisti);
    await saatiFarkli(-3_000, () => kasa.sonuc(z.id));
    await onayla(z.id);
    assert.equal(await kasa.uygula(z.id), "uygulandi");
    // Yanıttan sonra denemenin devri, saati geri olan sunucuda, geri çekilmiş belgeyi uygulanmış yazar
    const d = await haberiYolda({}, geriCek);
    await saatiFarkli(-3_000, () => devret(d.belge));
    await red(onayla(d.id), H.hareketDegisti);
    await kasa.sonuc(d.id);
    await onayla(d.id);
    assert.equal(await kasa.uygula(d.id), "uygulandi");
    assert.equal(kasa.stok(d.depo.id, d.urun), 12);
    await anlariGeriAl("1 minute");
  });

  test("denemede uygulanmayan ürün, haberi devirle gelince de yeniden sorulur", async () => {
    let belge = 0;
    const x = await oyna(ON_ALTI, {
      belgeler: async (depo, urun) => {
        belge = await belgesi(depo, [[urun, 5, B]], 12);
      },
    });
    assert.deepEqual([x.satir.beklenen, x.satir.fark], [12, null]);
    await devret(belge, [[x.urun, "hizmet"]]);
    await red(onayla(x.id), H.hareketDegisti);
    await kasa.sonuc(x.id);
    assert.deepEqual((await satirlarOku(x.id)).filter((r) => r.urunId === x.urun).map((r) => r.fark), [5]);
    await onayla(x.id);
  });

  test("denemede uygulanan mal, sayımın yanıtından sonra gerçek oldu: yanıt onu bilmiyordu, sayım yeniden sorulur", async () => {
    let belge = 0;
    const x = await oyna(ON_ALTI, {
      belgeler: async (depo, urun) => {
        belge = await belgesi(depo, [[urun, 5, B]], 12);
        kasa.egitim = true;
        await kasa.uygula(belge);
        kasa.egitim = false;
      },
    });
    assert.deepEqual([x.satir.beklenen, x.satir.fark], [7, 5]);
    await devret(belge);
    await red(onayla(x.id), H.hareketDegisti);
    await kasa.sonuc(x.id);
    await onayla(x.id);
  });

  /** `ilk` son yazımında (işlem geçmişi) bekletilir, bitmeden `ikinci` başlar, sonra ikisi de sürer: iki yazım gerçekten çakışır */
  const cakistir = async (ilk: () => Promise<unknown>, ikinci: () => Promise<unknown>) => {
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    const c = postgres(url.href, { max: 2, prepare: false, onnotice: () => {} });
    let birak!: () => void;
    const kapi = new Promise<void>((r) => (birak = r));
    const kilitte = async (n: number) => {
      for (const son = Date.now() + 15_000; ; await new Promise((r) => setTimeout(r, 20))) {
        const [r] = await c<{ n: number }[]>`select count(*)::int n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`;
        if (r.n >= n) return;
        assert.ok(Date.now() < son, `${n} yazım kilide gelmedi`);
      }
    };
    let tutuldu!: () => void;
    const hazir = new Promise<void>((r) => (tutuldu = r));
    const tutan = c.begin(async (tx) => {
      await tx`lock table activity_log in share mode`;
      tutuldu();
      await kapi;
    });
    const isler: Promise<unknown>[] = [];
    try {
      await hazir;
      isler.push(ilk());
      await kilitte(1);
      isler.push(ikinci());
      await kilitte(2);
    } finally {
      birak();
      await tutan.catch(() => {});
      await Promise.allSettled(isler);
      await c.end();
    }
    await Promise.all(isler);
  };

  test("belgenin haberi ya da geri çekilmesi yazılırken gelen onay onu bekler, sayımı yeniden sorar", async () => {
    for (const ne of ["haber", "geri çekme", "devir"] as const) {
      const x = await haberiYolda({}, ne === "geri çekme" ? undefined : geriCek);
      const ilk = ne === "haber" ? x.haber : () => (ne === "devir" ? devret(x.belge) : geriCek(x.belge)) as Promise<unknown>;
      await cakistir(ilk, () => red(onayla(x.id), H.hareketDegisti));
      if (ne === "geri çekme") await x.haber();
      await kasa.sonuc(x.id);
      await onayla(x.id);
      assert.equal(await kasa.uygula(x.id), "uygulandi", ne);
    }
  });

  test("belgenin haberi ya da geri çekilmesi yazılırken gelen yanıt onu bekler: uzun süren yazım da atlanmaz", async () => {
    for (const [ne, beklenen] of [["haber", [12, null]], ["geri çekme", [7, 5]], ["devir", [12, null]]] as const) {
      const depo = await depoAc();
      const urun = await urunAc();
      await baslangic(depo, urun, [3, 4, 0]);
      const id = await sayimAc(depo);
      await okut(id, depo, [[urun, A, 3, 10], [urun, B, 9, 15]]);
      const belge = await belgesi(depo, [[urun, 5, B]], 12);
      let ilk = () => geriCek(belge) as Promise<unknown>;
      if (ne !== "geri çekme") {
        ilk = (await kasa.uygula(belge, { bildir: false })) as unknown as typeof ilk;
        await geriCek(belge);
        if (ne === "devir") ilk = () => devret(belge);
      }
      await b.sayimiBitir(kisi.personel, id, db);
      await cakistir(ilk, () => kasa.sonuc(id));
      assert.deepEqual((await satirlarOku(id)).filter((x) => x.urunId === urun).map((x) => [x.beklenen, x.fark]), [beklenen], ne);
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.equal(kasa.stok(depo.id, urun), 12, ne);
    }
  });

  test("bölümü olmayan depoda ve deneme kipinde ayrılan ürün yoktur: geç gelen haber sayımı kasaya döndürmez", async () => {
    const { ayrilanlarEskidi } = await import("../src/server/perakende/tam-sayim");
    for (const [ne, bolumSayisi, egitim] of [["bölümü olmayan depo", 0, false], ["deneme kipi", undefined, true]] as const) {
      const depo = await depoAc(bolumSayisi);
      const urun = await urunAc();
      await baslangic(depo, urun, bolumSayisi === 0 ? [7] : [3, 4, 0]);
      const raf = (r: Raf) => (bolumSayisi === 0 ? null : r);
      const id = await sayimAc(depo);
      await okut(id, depo, [[urun, raf(A), 3, 10], [urun, raf(B), 9, 15]]);
      const belge = await belgesi(depo, [[urun, 5, raf(B)]], 12);
      const haber = (await kasa.uygula(belge, { bildir: false })) as unknown as () => Promise<unknown>;
      await geriCek(belge);
      kasa.egitim = egitim;
      await bitir(id);
      kasa.egitim = false;
      await haber();
      const son = await belgeOku(id);
      assert.deepEqual([son.durum, son.egitim ?? false], ["incelemede", egitim], ne);
      assert.equal(await ayrilanlarEskidi(db, son), false, ne);
      await b.belgeyiIptalEt(kisi.mudur, id, "Sınama bitti", db);
    }
  });

  test("kasaya olduğu gibi giden ürünün ilk okutmadan önceki belgesi yanıttan sonra uygulandı: farkı kasa yeniden hesaplar, sayım panelde dönmez", async () => {
    let belge = 0;
    const { id, satir } = await oyna({ once: [5, 0, 0], okutma: [[A, 10, 10]], gezildi: [[B, 9]] }, {
      belgeler: async (depo, urun) => {
        belge = await belgesi(depo, [[urun, 5, A]], 9.5);
      },
    });
    assert.notEqual(satir.fark, null, "satır kasaya gider");
    assert.equal(await kasa.uygula(belge), "uygulandi");
    await onayla(id);
  });

  test("haberi geç gelen geri çekilmiş belgenin ürünü kasada uygulanmamış: yanıt doğrudur, sayım yeniden sorulmaz", async () => {
    const { id, depo, urun, satir, haber } = await haberiYolda({ uygulanmayan: [] }, geriCek);
    assert.deepEqual([satir.beklenen, satir.fark], [7, 5]);
    await haber();
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(kasa.stok(depo.id, urun), 12);
  });

  test("ürünün uygulanmadığı yanıttan önce belliydi, haberi sonra geldi: sayım yeniden sorulur", async () => {
    const { id, depo, urun, satir, haber } = await haberiYolda({ uygulanmayan: [] });
    assert.deepEqual([satir.beklenen, satir.fark], [12, null]);
    await haber();
    await red(onayla(id), H.hareketDegisti);
    await kasa.sonuc(id);
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(kasa.stok(depo.id, urun), 12);
  });

  test("sayım bittikten sonra tamamlanıp geri çekilen belge sayımı kasaya döndürmez", async () => {
    const { id, depo, urun, satir } = await oyna({ ...ON_ALTI, mal: [[12, 5, B]] });
    assert.deepEqual([satir.beklenen, satir.fark], [12, null]);
    await geriCek(await belgesi(depo, [[urun, 2, B]], (Date.now() - BAS) / 3_600_000));
    await onayla(id);
  });

  test("ilk okutmadan önceki belge kasada yanıttan sonra uygulandı: kasanın beklediğinde yoktu, sayım yeniden sorulur", async () => {
    for (const saati of ["bir", "başka belgeyi saati ileri sunucu yazmış"] as const) {
      if (saati !== "bir") {
        const depo = await depoAc();
        const oteki = await belgesi(depo, [[await urunAc(), 1, B]], 9);
        await saatiFarkli(3_600_000, () => geriCek(oteki));
      }
      let belge = 0;
      const { id, depo, urun, satir } = await oyna({ once: [5, 0, 0], okutma: [[A, 5, 10]], gezildi: [[B, 9]] }, {
        belgeler: async (depo, urun) => {
          belge = await belgesi(depo, [[urun, 5, B]], 9.5);
        },
      });
      assert.equal(satir.fark, null, "kasanın 5 beklediği, belgenin saatine göre 10 beklemesi gereken ürün");
      assert.equal(await kasa.uygula(belge), "uygulandi");
      await red(onayla(id), H.hareketDegisti);
      await kasa.sonuc(id);
      assert.deepEqual((await satirlarOku(id)).filter((x) => x.urunId === urun).map((x) => [x.sayilan, x.beklenen, x.fark]), [[5, 5, null]]);
      await onayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
      assert.deepEqual(await stok(depo, urun), [5, 5, 0]);
    }
    await anlariGeriAl("2 hours");
  });

  test("denemede yazılmış belgeye bakılmaz; geri çekilmiş ve sayım bittikten sonra tamamlanan belgeye de", async () => {
    const { satir, id, depo, urun } = await oyna(ON_ALTI, {
      belgeler: async (depo, urun) => {
        await db.update(s.magazaStokBelgeleri).set({ egitim: true }).where(eq(s.magazaStokBelgeleri.id, await belgesi(depo, [[urun, 5, B]], 12)));
        await b.belgeyiGeriCek(kisi.mudur, await belgesi(depo, [[urun, 5, B]], 13), "Yanlış fiş", db);
      },
    });
    assert.deepEqual([satir.beklenen, satir.fark], [7, 5]);
    await b.belgeyiTamamla(kisi.mudur, await (async () => {
      const { id: yeni } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: depo.id }, db);
      await okut(yeni, depo, [[urun, B, 2, 19]], kisi.mudur);
      return yeni;
    })(), db, null, null, [urun]);
    assert.equal((await noktalar(id))?.karisik, undefined);
  });

  test("geri alınan okutma bölüme bakıldığını söylemez: 16'da B önce yanlışlıkla okutulup geri alınmış", async () => {
    const depo = await depoAc();
    const urun = await urunAc();
    await baslangic(depo, urun, [3, 4, 0]);
    const id = await sayimAc(depo);
    await okut(id, depo, [[urun, A, 3, 10]]);
    const [yanlis] = await okut(id, depo, [[urun, B, 1, 11]]);
    const r = await b.okutmalariYaz(kisi.personel, id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: saat(11.1).toISOString(), adet: -1, urunId: urun, bolumId: depo.raf[B], geriAlinan: yanlis }] }, db);
    assert.equal(r.yazilan, 1, JSON.stringify(r));
    await mal(depo, [[urun, 5, B]], 12);
    await okut(id, depo, [[urun, B, 9, 15]]);
    await bitir(id);
    assert.deepEqual((await satirlarOku(id)).map((x) => [x.sayilan, x.beklenen, x.fark]), [[12, 12, null]]);
  });

  // ---------------------------------------------------------------- Onayın sonrası

  test("yeniden hesap: kasanın kabul etmediği onaydan sonra kural yeni yanıtta yeniden işler", async () => {
    const { id, depo, urun, dolgu } = await oyna({ ...ON_ALTI, gezildi: [[A, 9]], mal: [[12, 5, null]] });
    await onayla(id);
    kasa.oyna(depo.id, dolgu, saat(3).getTime(), 4);
    assert.equal(await kasa.uygula(id), "yeniden_hesap");
    assert.equal((await belgeOku(id)).durum, "kasada");
    await kasa.sonuc(id);
    const l = await satirlarOku(id);
    assert.deepEqual([l.find((x) => x.urunId === urun)!.fark, l.find((x) => x.urunId === dolgu)!.fark], [null, -4]);
    assert.deepEqual((await noktalar(id))?.karisik, { urun: 1 });
    await onayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(kasa.stok(depo.id, urun), 12);
  });

  test("saymaya devam: işaret silinir, yeniden bitirilince kural yeni okutmalarla işler", async () => {
    const { id, depo, urun } = await oyna({ ...ON_ALTI, mal: [[12, 5, B]] });
    await b.saymayaDevam(kisi.mudur, id, db);
    assert.deepEqual(await satirlarOku(id), []);
    await okut(id, depo, [[urun, B, 1, 16]]);
    await bitir(id);
    // Rafta bir fazla: artık açıklanmıyor
    assert.deepEqual((await noktalar(id))?.karisik, { urun: 1 });
  });

  test("Sıfırla: dışarıda kalan ürün ne sıfırlanır ne gönderilir, sayım uygulanır", async () => {
    const depo = await depoAc();
    const [urun, unutulan] = [await urunAc(), await urunAc()];
    await baslangic(depo, urun, [3, 4, 0]);
    await baslangic(depo, unutulan, [2, 0, 0]);
    const id = await sayimAc(depo);
    await okut(id, depo, [[urun, A, 3, 10], [urun, B, 9, 15]]);
    await mal(depo, [[urun, 5, null]], 12);
    await bitir(id);
    await onayla(id, "sifirla");
    const { c } = await kasa.cikti(id);
    assert.deepEqual([c.satirlar, c.sifirla?.map((x) => [x[0], x[3]])], [[], [[unutulan, 2]]]);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(kasa.stok(depo.id, urun), 12);
  });

  test("yalnız dışarıda kalan ürünlü sayım: kasaya boş liste gider, sayım uygulandı olur; sonraki sayımda önceki kayıt sayılmaz", async () => {
    const depo = await depoAc();
    const urun = await urunAc();
    await baslangic(depo, urun, [3, 4, 0]);
    const id = await sayimAc(depo);
    await okut(id, depo, [[urun, A, 3, 10], [urun, B, 9, 15]]);
    await mal(depo, [[urun, 5, null]], 12);
    await bitir(id);
    await onayla(id);
    assert.deepEqual((await kasa.cikti(id)).c.satirlar, []);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal((await belgeOku(id)).durum, "uygulandi");
    assert.equal(kasa.stok(depo.id, urun), 12);

    const { onayNoktalariOku } = await import("../src/server/perakende/onay-noktalari");
    const sonraki = await sayimAc(depo);
    await okut(sonraki, depo, [[urun, A, 3, 17], [urun, B, 8, 18]]);
    await bitir(sonraki);
    const n = await onayNoktalariOku(db, await belgeOku(sonraki), await satirlarOku(sonraki), []);
    // Önceki belge mal kabuldür; dışarıda kalan sayımın 12'si değil
    assert.deepEqual([n.onceki.get(urun)?.tur, n.onceki.get(urun)?.adet], ["mal_kabul", 5]);
  });

  test("kaydı doğrulanan ürün sonraki sayımda önceki kayıttır; kayıp raporunda farkı 0, dışarıda kalanınki bilinmiyor", async () => {
    const { magazaKacakOku } = await import("../src/server/perakende/kacak");
    const oku = async () => {
      const { rapor } = await magazaKacakOku(SUBE, null, new Date(), db);
      return { bilinmiyor: rapor?.farkBilinmiyor ?? 0, net: rapor?.net ?? 0, satirlar: rapor?.satirlar ?? [] };
    };
    const once = await oku();
    const tutan = await oyna({ ...ON_ALTI, mal: [[12, 5, B]] });
    await onayla(tutan.id);
    assert.equal(await kasa.uygula(tutan.id), "uygulandi");
    const disarida = await oyna({ ...ON_ALTI, mal: [[12, 5, null]] });
    await onayla(disarida.id);
    assert.equal(await kasa.uygula(disarida.id), "uygulandi");
    const sonra = await oku();
    assert.deepEqual([sonra.bilinmiyor - once.bilinmiyor, sonra.net - once.net], [1, 0]);
    assert.equal(sonra.satirlar.find((x) => x.urunId === tutan.urun)?.fark, 0);
    assert.equal(sonra.satirlar.find((x) => x.urunId === disarida.urun), undefined);

    const { onayNoktalariOku } = await import("../src/server/perakende/onay-noktalari");
    const id = await sayimAc(tutan.depo);
    await okut(id, tutan.depo, [[tutan.urun, A, 3, 17], [tutan.urun, B, 8, 18]]);
    await bitir(id);
    const n = await onayNoktalariOku(db, await belgeOku(id), await satirlarOku(id), []);
    assert.deepEqual([n.onceki.get(tutan.urun)?.tur, n.onceki.get(tutan.urun)?.adet, n.noktalar?.azalan], ["sayim", 12, { urun: 1, adet: 1 }]);
  });

  // ---------------------------------------------------------------- Değişmeyenler

  /** Satırlar kasanın bildirdiği gibi: beklenen, ilk okutmanın anındaki defter; fark ondan */
  const kasaninki = async (id: number, yer: number | null) => {
    const l = (await satirlarOku(id)).filter((x) => !x.sayilmadi);
    assert.ok(l.length, "satır var");
    for (const x of l) {
      const beklenen = kasa.stok(yer, x.urunId, x.ilkOkutma!.getTime());
      assert.deepEqual([x.beklenen, x.fark], [beklenen, x.sayilan - beklenen], `ürün ${x.urunId}`);
    }
    assert.equal((await noktalar(id))?.karisik, undefined);
    return l;
  };

  test("kategori sayımı, deneme kipi, bölümü olmayan depo ve Mağaza: satırlar kasanın bildirdiği gibi", async () => {
    const depo = await depoAc();
    const urun = await urunAc({ kategoriYolu: "Mutfak" });
    await baslangic(depo, urun, [3, 4, 0]);
    const kategori = await sayimAc(depo, { kapsam: "bolum", kategoriler: ["Mutfak"] });
    await okut(kategori, depo, [[urun, A, 3, 10], [urun, B, 9, 15]]);
    await mal(depo, [[urun, 5, B]], 12);
    await bitir(kategori);
    assert.deepEqual((await kasaninki(kategori, depo.id)).map((x) => x.fark), [5]);
    await b.belgeyiIptalEt(kisi.mudur, kategori, "Sınama bitti", db);

    kasa.egitim = true;
    const deneme = await sayimAc(depo);
    await okut(deneme, depo, [[urun, A, 3, 10], [urun, B, 9, 15]]);
    await bitir(deneme);
    assert.equal((await belgeOku(deneme)).egitim, true);
    assert.deepEqual((await kasaninki(deneme, depo.id)).map((x) => x.fark), [5]);
    kasa.egitim = false;
    await b.belgeyiIptalEt(kisi.mudur, deneme, "Sınama bitti", db);

    const duz = await depoAc(0);
    await baslangic(duz, urun, [7]);
    const bolumsuzDepo = await sayimAc(duz);
    await okut(bolumsuzDepo, duz, [[urun, null, 3, 10], [urun, null, 9, 15]]);
    await mal(duz, [[urun, 5, null]], 12);
    await bitir(bolumsuzDepo);
    await kasaninki(bolumsuzDepo, duz.id);
    await b.belgeyiIptalEt(kisi.mudur, bolumsuzDepo, "Sınama bitti", db);

    const magaza = await sayimAc(null);
    kasa.oyna(null, urun, saat(1).getTime(), 7);
    await okut(magaza, duz, [[urun, null, 3, 10], [urun, null, 9, 15]]);
    kasa.oyna(null, urun, saat(12).getTime(), 5);
    await bitir(magaza);
    await kasaninki(magaza, null);
  });

  test("kodu başka ürünle ortak ürün kasanın grubundadır: ona dokunulmaz", async () => {
    const depo = await depoAc();
    const kod = `KOD-${++sira}`;
    const [urun, es] = [await urunAc({ sku: kod }), await urunAc({ sku: kod.toLowerCase() })];
    await baslangic(depo, urun, [3, 4, 0]);
    await baslangic(depo, es, [1, 0, 0]);
    const id = await sayimAc(depo);
    await okut(id, depo, [[urun, A, 3, 10], [es, A, 1, 10], [urun, B, 9, 15]]);
    await mal(depo, [[urun, 5, B]], 12);
    await bitir(id);
    await kasaninki(id, depo.id);
  });

  test("aynı sayımda hareket görmeyen ürün kasanın bildirdiği gibi gider; kasada bekleyen belgenin biçimi değişmez", async () => {
    const depo = await depoAc();
    const [urun, durgun] = [await urunAc(), await urunAc()];
    await baslangic(depo, urun, [3, 4, 0]);
    await baslangic(depo, durgun, [3, 4, 0]);
    const id = await sayimAc(depo);
    await okut(id, depo, [[urun, A, 3, 10], [durgun, A, 3, 10], [urun, B, 9, 15], [durgun, B, 3, 15]]);
    await mal(depo, [[urun, 5, B]], 12);
    await b.sayimiBitir(kisi.personel, id, db);
    const anlar = (await satirlarOku(id)).map((x) => [x.ilkOkutma!.getTime(), x.sonOkutma!.getTime()]);
    const { c } = await kasa.cikti(id);
    assert.deepEqual(c.satirlar.map((x) => [x[0], ...x.slice(3)]), [[urun, 12, ...anlar[0]], [durgun, 6, ...anlar[1]]]);
    await kasa.sonuc(id);
    await onayla(id);
    assert.deepEqual(await giden(id), [[durgun, 6, -1]]);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.deepEqual([kasa.stok(depo.id, urun), kasa.stok(depo.id, durgun)], [12, 6]);
  });

  test("büyük sayım: 6.000 ürün, dört bölümde 48.000 okutma, bütün ürünlere sayım sırasında gelen mal; kasanın yanıtı ve onay saniyeler içinde", async () => {
    const N = 6000;
    const depo = await depoAc(4);
    const urunler: number[] = [];
    for (let i = 0; i < N; i += 1000) {
      const l = Array.from({ length: 1000 }, (_, k) => ({ branchId: SUBE, ad: `Çok ${i + k}`, barkod: `87${String(i + k).padStart(11, "0")}`, fiyat: 100 }));
      urunler.push(...(await db.insert(s.perakendeUrunler).values(l).returning({ id: s.perakendeUrunler.id })).map((x) => x.id));
    }
    const id = await sayimAc(depo);
    const dizi = sql`${`{${urunler.join(",")}}`}::int[]`;
    // Bölüm başına iki saat: A 10-12, B 12-14, C 14-16, D 16-18; her ürün her bölümde iki kez okutulur
    await db.execute(sql`
      insert into magaza_stok_okutmalari (id, belge_id, urun_id, adet, zaman, istemci_zamani, cihaz, bolum_id)
      select gen_random_uuid(), ${id}::int, u.id, 1, ${saat(10).toISOString()}::timestamptz + ((b.n - 1) * 7200 + u.n * 7200.0 / ${N}::int + t.k) * interval '1 second', now(), 'telefon-otieno-1', b.id
      from unnest(${dizi}) with ordinality u(id, n), unnest(${`{${depo.raf.join(",")}}`}::int[]) with ordinality b(id, n), generate_series(0, 1) t(k)`);
    for (const u of urunler) kasa.hareketler.push({ yer: depo.id, urun: u, an: saat(1).getTime(), adet: 6 });
    // Yarısının D'sine 13'te iki tane gelir (bölümü yazılı), kalanının gelen malının bölümü yazılmaz
    const [mk] = await db.insert(s.magazaStokBelgeleri).values({ branchId: SUBE, tur: "mal_kabul", durum: "uygulandi", surum: 990_001, depoId: depo.id, egitim: false, onaylandiAt: saat(13), uygulandiAt: saat(13) }).returning({ id: s.magazaStokBelgeleri.id });
    await db.execute(sql`insert into magaza_stok_belge_satirlari (belge_id, urun_id, sayilan) select ${mk.id}::int, id, 2 from unnest(${dizi}) u(id)`);
    await db.execute(sql`
      insert into magaza_stok_okutmalari (id, belge_id, urun_id, adet, zaman, istemci_zamani, cihaz, bolum_id)
      select gen_random_uuid(), ${mk.id}::int, u.id, 2, ${saat(13).toISOString()}::timestamptz, now(), 'telefon-otieno-1', case when u.n % 2 = 0 then ${depo.raf[3]}::int end from unnest(${dizi}) with ordinality u(id, n)`);
    await b.sayimiBitir(kisi.personel, id, db);
    const satirlar = (await satirlarOku(id)).map((x): [number, number, number, 0 | 1] => [x.urunId, 6, x.sayilan - 6, 0]);
    assert.equal(satirlar.length, N);
    const olc = async (ne: string, sinir: number, f: () => Promise<unknown>) => {
      const bas = performance.now();
      await f();
      const ms = Math.round(performance.now() - bas);
      assert.ok(ms < sinir, `${ne}: ${ms} ms`);
    };
    const { surum } = await belgeOku(id);
    await olc("yanıt", 15_000, () => b.kasaSonucuYaz(SUBE, { belge: id, surum, kasa: KASA, anahtar: "sonuc-buyuk-sayim-1", egitim: false, satirlar, sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db));
    const l = await liste(id);
    assert.deepEqual([l.noktalar?.karisik, l.ozet.farkOlan], [{ urun: N / 2 }, 0]);
    await olc("onay", 15_000, () => onayla(id));
  });

  test("sayan kişi hangi ürünün dışarıda kaldığını göremez: belgesi hareketsiz ürününkiyle aynı", async () => {
    const depo = await depoAc();
    const [urun, tutan, durgun] = [await urunAc(), await urunAc(), await urunAc()];
    for (const u of [urun, tutan, durgun]) await baslangic(depo, u, [3, 4, 0]);
    const id = await sayimAc(depo);
    await okut(id, depo, [urun, tutan, durgun].flatMap((u) => [[u, A, 3, 10], [u, B, 9, 15]] as const));
    await mal(depo, [[urun, 5, null], [tutan, 5, B]], 12);
    const bak = async (asama: string) => {
      const d = await b.belgeGetir(kisi.personel, id, db);
      const [x, z, w] = [urun, tutan, durgun].map((u) => {
        const { urunId, ad, barkod, ...kalan } = d.satirlar.find((r) => r.urunId === u)!;
        assert.ok(urunId && ad && barkod, asama);
        return kalan;
      });
      assert.deepEqual([x, z], [w, w], asama);
      assert.doesNotMatch(JSON.stringify(d), /beklenen|"fark"|karisik|hareketGordu/, asama);
      await assert.rejects(b.farkListesi(kisi.personel, id, SUBE, {}, db), (e: Error) => e.constructor.name === "UserError", asama);
    };
    await bak("sayılıyor");
    await bitir(id);
    await bak("incelemede");
    await onayla(id);
    await bak("onaylı");
    assert.equal(await kasa.uygula(id), "uygulandi");
    await bak("uygulandı");
  });
});
