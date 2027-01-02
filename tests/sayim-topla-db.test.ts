// Önceki sayımların toplanması (docs/MAGAZA-STOK.md › Önceki sayımları toplama) gerçek eylemlerle, gerçek Postgres'te. Kasa zamanlı
// bir benzetimdir (tests/helpers/zamanli-kasa.ts): onaylı farkı kendi beklediğiyle yeniden hesaplar, bir satır tutmazsa belgeyi
// geri çevirir. Hesabın saf eşi tests/sayim-topla.test.ts ve tests/yer-toplami.test.ts.
// - sahibin örneği: havlu 5 ve 4, toplam 9; eski belgeler, satırları, okutmaları ve geçmişleri bayt bayt aynı kalır;
// - arada, sonra, kasa yanıtlarken ve uygularken satılan mal ne kaybolur ne iki kez düşülür;
// - #6'nın dört hali, deneme, iki basış, yetkisi alınan kişi, iki kez geri çevrilen onay, sonradan eklenen sayım;
// - aynı yer, seçilmeyen sayım ve düzeltme fişi sorulmadan yazılmaz; toplanamayan ürün nedeniyle söylenir;
// - iptal edilen, geri çekilen, kategori ve açılış sayımı; iç depo; rastgele mağaza.
//
// SAYIM_TOPLA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sayim-topla-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, test } from "node:test";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import { bolumleriTazele, ekranGirdisi, ilkSecim, yanitla as ekranYaniti, yeniSorulanlar, type EkranSecimi, type ToplamaGirdisi } from "../src/lib/perakende/sayim-topla";
import { okutmaGonderimiSemasi } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";
import { bakilmisOnay, bolumBelgeleriniYanitla } from "./helpers/bakilmis-onay";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const SERVER_URL = process.env.SAYIM_TOPLA_TEST_DATABASE_URL;
const DB_NAME = `lm_sayim_topla_${process.pid}`;
const SUBE = "nairobi";
const KASA = "KASA-nairobi-B1";
const T = magazaHata.tr.belge.toplama;
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
type Bulunan = [urun: number, adet: number][];
type Son = "uygulandi" | "sayiliyor" | "kasada" | "incelemede" | "onaylandi" | "iptal" | "geri_cekildi" | "yanitsiz_iptal";
type Cevap = Partial<Omit<ToplamaGirdisi, "secilen">>;

describe("önceki sayımların toplanması, veritabanında", { skip: !SERVER_URL && "SAYIM_TOPLA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let bs: typeof import("../src/server/perakende/bolum-sayimi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let st: typeof import("../src/server/perakende/sayim-topla");
  let kasa: ZamanliKasa;
  const kisi = {} as Record<"mudur" | "ikinci" | "personel", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "sayim-topla-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
      { id: SUBE, name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: Rol): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email, role, branchId: SUBE, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId: SUBE });
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager");
    kisi.ikinci = await u("Kamau", "kamau@ornek.com", "manager");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff");
    b = await import("../src/server/perakende/stok-belgesi");
    bs = await import("../src/server/perakende/bolum-sayimi");
    y = await import("../src/server/perakende/depo-bolumu");
    st = await import("../src/server/perakende/sayim-topla");
    await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${SUBE}`}, ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
    kasa = new ZamanliKasa(db, SUBE, KASA, { belge: b, kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // Her test kendi mağazasıyla: belgeler, bölümler ve defter boş başlar
  afterEach(async () => {
    await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depo_bolumleri, magaza_stok_ozetleri, activity_log restart identity cascade`);
    await db.update(s.users).set({ active: true, role: "manager" }).where(inArray(s.users.id, [kisi.mudur.id, kisi.ikinci.id]));
    await db.update(s.magazaDepolari).set({ arsivlendiAt: null });
    kasa.hareketler = [];
    kasa.bilinmeyen.clear();
    kasa.egitim = false;
  });

  // ---------------------------------------------------------------- Yardımcılar

  const red = (p: Promise<unknown>, cumle: string | RegExp) =>
    assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.stack);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const satirOku = async (belge: number, urun: number) => (await db.select().from(s.magazaStokBelgeSatirlari).where(and(eq(s.magazaStokBelgeSatirlari.belgeId, belge), eq(s.magazaStokBelgeSatirlari.urunId, urun))))[0];
  const gecmis = async () => (await db.select({ kim: s.activityLog.userName, ne: s.activityLog.action, ayrinti: s.activityLog.detail }).from(s.activityLog).orderBy(asc(s.activityLog.id))).map((x) => `${x.kim}: ${x.ne}: ${x.ayrinti}`);

  let sira = 0;
  /** Sanal saat: testin başından elli saat önce, dakikayla */
  const BAS = Date.now() - 50 * 3_600_000;
  const dk = (n: number) => new Date(BAS + Math.round(n * 60_000));
  const saatle = async <R>(an: number, is: () => Promise<R>): Promise<R> => {
    const D = globalThis.Date;
    const gercek = Date.now;
    Date.now = () => dk(an).getTime();
    try {
      globalThis.Date = class extends D {
        constructor(...a: unknown[]) {
          super(...((a.length ? a : [BAS + Math.round(an * 60_000)]) as [number]));
        }
      } as DateConstructor;
      return await is();
    } finally {
      globalThis.Date = D;
      Date.now = gercek;
    }
  };
  const urunAc = async (n = 1, x: Partial<typeof s.perakendeUrunler.$inferInsert> = {}) =>
    (
      await db
        .insert(s.perakendeUrunler)
        .values(Array.from({ length: n }, () => ({ branchId: SUBE, ad: `Ürün ${++sira}`, barkod: `86${String(sira).padStart(11, "0")}`, fiyat: 1_000_00, ...x })))
        .returning({ id: s.perakendeUrunler.id })
    ).map((r) => r.id);
  const okut = async (belge: number, l: readonly (readonly [urun: number | string, adet: number, bolum?: number])[], an: number, kim = kisi.personel) => {
    const zaman = dk(an).toISOString();
    const olaylar = l.map(([u, adet, bolumId]) => ({ id: randomUUID(), zaman, adet, ...(typeof u === "string" ? { barkod: u } : { urunId: u }), ...(bolumId === undefined ? {} : { bolumId }) }));
    const govde = { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar };
    assert.ok(okutmaGonderimiSemasi.safeParse(govde).success);
    const r = await b.okutmalariYaz(kim, belge, govde, db);
    assert.equal(r.yazilan, olaylar.length, JSON.stringify(r));
  };
  const erkenAc = (id: number) => db.update(s.magazaStokBelgeleri).set({ acildiAt: dk(-30) }).where(eq(s.magazaStokBelgeleri.id, id));

  /** Bir yerin eski sayımı: `an` dakikasında okutulur, bir dakika sonra biter, `son`'a kadar yürür */
  const say = async (l: readonly (readonly [urun: number | string, adet: number])[], an: number, o: { son?: Son; sifirla?: true; depo?: number; kategoriler?: string[]; acilis?: true; adlar?: number } = {}) => {
    const son = o.son ?? "uygulandi";
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", ...(o.kategoriler ? { kapsam: "bolum" as const, kategoriler: o.kategoriler } : { kapsam: "tam" as const }), ...(o.acilis ? { acilis: true } : {}), ...(o.depo ? { depo: o.depo } : {}) }, db);
    await erkenAc(id);
    await okut(id, l.map(([u, n]) => (o.adlar ? [u, n, o.adlar] : [u, n])), an);
    if (son === "sayiliyor") return id;
    await saatle(an + 1, () => b.sayimiBitir(kisi.personel, id, db));
    if (son === "yanitsiz_iptal") return (await b.belgeyiIptalEt(kisi.mudur, id, "Yanlış yer", db), id);
    if (son === "kasada") return id;
    await kasa.sonuc(id);
    if (son === "incelemede") return id;
    if (son === "iptal") return (await b.belgeyiIptalEt(kisi.mudur, id, "Bölüm olacak", db), id);
    await b.sayimiOnayla(kisi.mudur, id, await bakilmisOnay(b, kisi.mudur, id, o.sifirla ? "sifirla" : "degistirme", db), db);
    if (son === "onaylandi") return id;
    if (son === "geri_cekildi") return (await b.belgeyiGeriCek(kisi.mudur, id, "Bölüm olacak", db), id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  const sat = (urun: number, n: number, an: number) => kasa.oyna(null, urun, dk(an).getTime(), -n);
  /** Mağaza'nın (ya da deponun) mal belgesi, `an` dakikasında tamamlanmış */
  const malBelgesi = async (l: Bulunan, an: number, o: { kaynak?: "tedarikci" | "duzeltme"; depo?: number; bolum?: number; hedefDepo?: number } = {}) => {
    const { id } = await b.belgeAc(
      kisi.mudur,
      SUBE,
      o.hedefDepo ? { tur: "transfer", hedefDepo: o.hedefDepo } : l[0][1] > 0 ? { tur: "mal_kabul", kaynakTur: o.kaynak ?? "tedarikci", ...(o.kaynak === "duzeltme" ? {} : { kaynakNo: `F-${++sira}`, tedarikciAdi: "Örnek Tekstil" }), not: "Raf", ...(o.depo ? { depo: o.depo } : {}) } : { tur: "cikis", neden: "hasar", ...(o.depo ? { depo: o.depo } : {}) },
      db,
    );
    await erkenAc(id);
    await okut(id, l.map(([u, n]) => (o.bolum ? [u, Math.abs(n), o.bolum] : [u, Math.abs(n)])), an, kisi.mudur);
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, l.map(([u]) => u));
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(an) }).where(eq(s.magazaStokBelgeleri.id, id));
    return id;
  };
  const mal = async (...x: Parameters<typeof malBelgesi>) => {
    const id = await malBelgesi(...x);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };

  const girdiOf = (l: readonly (readonly [belge: number, ad: string])[], c: Cevap = {}) => ({ secilen: l.map(([belge, ad]) => ({ belge, ad })), ...c });
  const ekranOku = () => st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
  const onizle = (l: readonly (readonly [number, string])[], c: Cevap = {}, yer: number | null = null, kim = kisi.mudur) => st.toplamaOnizle(kim, SUBE, yer, girdiOf(l, c), db);
  const yaz = async (l: readonly (readonly [number, string])[], c: Cevap = {}, yer: number | null = null, kim = kisi.mudur) => {
    const o = await onizle(l, c, yer, kim);
    return (await st.toplamayiYaz(kim, SUBE, yer, girdiOf(l, c), o.oz, db)).id;
  };
  /** Önizlenir, yazılır, kasa yanıtlar (onay kendiliğinden geçer) ve uygular */
  const topla = async (...x: Parameters<typeof yaz>) => {
    const id = await yaz(...x);
    await kasa.sonuc(id);
    assert.equal((await belgeOku(id)).durum, "onaylandi", JSON.stringify((await belgeOku(id)).sayimBolumleri?.onay));
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };
  /** Ekranın gönderdiği girdiyle toplanır, kasa uygular */
  const girdiyleTopla = async (g: unknown) => {
    const { oz } = await st.toplamaOnizle(kisi.mudur, SUBE, null, g, db);
    const { id } = await st.toplamayiYaz(kisi.mudur, SUBE, null, g, oz, db);
    await kasa.sonuc(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
  };
  /** Ürünün kayıtlı bölümleri ve kasadaki toplamı: "1. bölüm 5, 2. bölüm 4 = 9" */
  const hal = async (urun: number, yer: number | null = null) => {
    const adlar = new Map((await y.depolarinBolumleri(db, SUBE, [yer], "tr")).map((x) => [x.id, x.ad]));
    const m = (await y.bolumBakiyeleri(db, SUBE, { depoIds: [yer], urunIds: [urun] })).get(yer)?.get(urun) ?? new Map<number, number>();
    const l = [...adlar].flatMap(([id, ad]) => (m.get(id) ? [`${ad} ${m.get(id)}`] : []));
    return `${l.join(", ") || "bölüm yok"} = ${kasa.stok(yer, urun)}`;
  };
  /** Belgelerin, satırlarının, okutmalarının ve o ana kadarki geçmişin veritabanındaki tam yazımı */
  const iz = async (belgeler: readonly number[], kayit?: number) => {
    const d = `{${belgeler.join(",")}}`;
    const [{ son }] = (await db.execute(sql`select coalesce(max(id), 0)::int son from activity_log`)) as unknown as { son: number }[];
    const oku = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { x: string }[]).map((r) => r.x);
    return {
      kayit: kayit ?? son,
      belgeler: await oku(sql`select t::text x from magaza_stok_belgeleri t where id = any(${d}::int[]) order by id`),
      satirlar: await oku(sql`select t::text x from magaza_stok_belge_satirlari t where belge_id = any(${d}::int[]) order by belge_id, urun_id`),
      okutmalar: await oku(sql`select t::text x from magaza_stok_okutmalari t where belge_id = any(${d}::int[]) order by id`),
      gecmis: await oku(sql`select t::text x from activity_log t where id <= ${kayit ?? son} order by id`),
    };
  };
  /** Bölüm sayımının onayı, ekranın gösterdiği işaretlerle */
  const bolumOnayla = async (id: number) => {
    const o = (await bs.bolumOnayiOku(kisi.mudur, id, SUBE, db))!;
    const { onayiHesapla, bolumOnayBulgulari } = await import("../src/lib/perakende/bolum-onayi");
    const c = { bulunamayan: "sifirla", kalan: "eksik" } as const;
    const { isaretler } = bolumOnayBulgulari(onayiHesapla(o.satirlar, c, o.tamami), { onceki: new Map(o.onceki), telefonlar: o.telefonlar, yolda: o.yolda, bilinmeyenler: [] });
    await b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum: (await belgeOku(id)).surum, bakilan: isaretler, bolum: c }, db);
  };
  const satirOf = (o: Awaited<ReturnType<typeof onizle>>, urun: number) => o.satirlar.find((x) => x.urunId === urun);

  // ---------------------------------------------------------------- Sahibin örneği

  test("havlu ilk sayımda 5, ikincide 4: toplam 9 olur, bölümleri görünür; eski sayımlar bayt bayt aynı kalır", async () => {
    const [havlu, nevresim, dokunulmayan] = await urunAc(3);
    kasa.oyna(null, dokunulmayan, dk(1).getTime(), 6);
    const ilk = await say([[havlu, 5], [nevresim, 2]], 10);
    const iki = await say([[havlu, 4]], 100);
    assert.equal(kasa.stok(null, havlu), 4, "kasa yalnız son sayımı görüyor");
    await kasa.ozet();
    const once = await iz([ilk, iki]);

    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.deepEqual(e.sayimlar.map((x) => [x.id, x.urun, x.adet, x.isaretli, x.ad]), [[ilk, 2, 7, true, "1. bölüm"], [iki, 1, 4, true, "2. bölüm"]]);
    assert.equal(e.acik, null);

    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    assert.deepEqual(o.sayilar, { urun: 2, artan: 1, artanAdet: 5, azalan: 0, azalanAdet: 0, ayni: 1 });
    const r = satirOf(o, havlu)!;
    assert.deepEqual({ bolumler: r.bolumler.map((x) => [o.adlar.find((y) => y[0] === x[0])![1], x[1]]), sonra: r.sonra, toplam: r.toplam, bugun: r.bugun, fark: r.fark }, { bolumler: [["1. bölüm", 5], ["2. bölüm", 4]], sonra: 0, toplam: 9, bugun: 4, fark: 5 });
    assert.equal(satirOf(o, dokunulmayan), undefined, "seçilen sayımlarda olmayan ürün listede yok");
    const [{ an }] = (await db.execute(sql`select an from magaza_stok_ozetleri where branch_id = ${SUBE} order by an desc limit 1`)) as unknown as { an: string | Date }[];
    assert.equal(o.ozetAn, new Date(an).toISOString(), "bugünkü stoğun yanında kasanın bildirdiği an yazar");
    assert.deepEqual(await iz([ilk, iki], once.kayit), once, "önizleme hiçbir şey yazmaz");
    assert.equal((await y.depolarinBolumleri(db, SUBE, [null])).length, 0, "bölümler basınca açılır");

    const id = await topla(l);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
    assert.equal(await hal(nevresim), "1. bölüm 2 = 2");
    assert.equal(await hal(dokunulmayan), "bölüm yok = 6");
    assert.deepEqual(await iz([ilk, iki], once.kayit), once, "eski belgeler, satırlar, okutmalar ve geçmiş bayt bayt aynı");
    const g = await gecmis();
    assert.ok(g.some((x) => x === `Wanjiru: Sayımlar bölümlere ayrılıp toplandı: Sayım #${id}: #${ilk} → 1. bölüm, #${iki} → 2. bölüm; 2 ürün`), g.join("\n"));
    assert.ok(g.some((x) => x.startsWith(`Wanjiru: Stok sayımı onaylandı: Sayım #${id}: `) && /önizleme/.test(x)), g.join("\n"));
    assert.equal((await belgeOku(id)).onaylayanAdi, "Wanjiru");
  });

  test("aynı sayımları ikinci kez toplamak hiçbir şey yazmaz; adları sonradan değişse de", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const ID = await topla([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    const o = await onizle([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    assert.equal(o.yazilacak, 0);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf([[ilk, "1. bölüm"], [iki, "2. bölüm"]]), o.oz, db), T.degismez);
    const [{ id: b1 }] = (await y.depolarinBolumleri(db, SUBE, [null], "tr")).filter((x) => x.ad === "1. bölüm");
    await y.bolumKaydet(kisi.mudur, SUBE, null, { id: b1, ad: "Koridor 1" }, db);
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.equal(e.onceki, ID);
    assert.deepEqual(e.sayimlar.map((x) => [x.id, x.isaretli, x.ad]), [[ilk, true, "Koridor 1"], [iki, true, "2. bölüm"], [ID, false, ""]]);
    await red(yaz([[ilk, "Koridor 1"], [iki, "2. bölüm"]]), T.degismez);
    assert.equal(await hal(havlu), "2. bölüm 4, Koridor 1 5 = 9");
  });

  /** İki eski sayım; "1. bölüm" kayıtlıydı, ekran açıkken adı "Kasa yanı" oldu */
  const adiDegisen = async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const { id } = await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "1. bölüm" }, db);
    await y.bolumKaydet(kisi.mudur, SUBE, null, { id, ad: "Kasa yanı" }, db);
    return { havlu, ilk, iki, id };
  };
  const bolumAdlari = async () => (await y.depolarinBolumleri(db, SUBE, [null], "tr")).map((x) => x.ad);

  test("adı değişmiş bölümün numarası ikinci bir bölüm açmaz: o bölümdür", async () => {
    const { havlu, ilk, iki, id } = await adiDegisen();
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    assert.deepEqual(o.adlar, [[id, "Kasa yanı"], [-1, "2. bölüm"]]);
    await topla(l);
    assert.deepEqual(await bolumAdlari(), ["2. bölüm", "Kasa yanı"]);
    assert.equal(await hal(havlu), "2. bölüm 4, Kasa yanı 5 = 9");
  });

  test("adı değişmiş bölümün numarası iki sayıma seçilirse aynı yer iki kez sayılmıştır, İngilizcesiyle de", async () => {
    const { havlu, ilk, iki } = await adiDegisen();
    await topla([[ilk, "1. bölüm"], [iki, "Section 1"]]);
    assert.deepEqual(await bolumAdlari(), ["Kasa yanı"]);
    assert.equal(await hal(havlu), "Kasa yanı 4 = 4", "yenisi geçerli");
  });

  test("listeden seçilen bölüm kimliğiyle gelir: önizlemeden sonra adı değişse de odur; başka yerin bölümü geçmez", async () => {
    const { havlu, ilk, iki, id } = await adiDegisen();
    const g = { secilen: [{ belge: ilk, bolum: id }, { belge: iki, ad: "2. bölüm" }] };
    const { oz } = await st.toplamaOnizle(kisi.mudur, SUBE, null, g, db);
    await y.bolumKaydet(kisi.mudur, SUBE, null, { id, ad: "Giriş" }, db);
    const t = await st.toplamayiYaz(kisi.mudur, SUBE, null, g, oz, db);
    await kasa.sonuc(t.id);
    assert.equal(await kasa.uygula(t.id), "uygulandi");
    assert.equal(await hal(havlu), "2. bölüm 4, Giriş 5 = 9");
    assert.deepEqual(await bolumAdlari(), ["2. bölüm", "Giriş"]);
    const { id: depo } = await (await import("../src/server/perakende/ic-depo")).depoKaydet(kisi.mudur, SUBE, { ad: "Ön depo" }, db);
    const { id: deponun } = await y.bolumKaydet(kisi.mudur, SUBE, depo, { ad: "Üst raf" }, db);
    await red(st.toplamaOnizle(kisi.mudur, SUBE, null, { secilen: [{ belge: ilk, bolum: deponun }, { belge: iki, ad: "2. bölüm" }] }, db), magazaHata.tr.belge.bilgiGecersiz);
  });

  test("ekran bölümleri eski numaralarıyla verir: liste verilmiş numarayı ikinci kez önermez", async () => {
    const { id } = await adiDegisen();
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.deepEqual(e.adlar.find((x) => x.id === id), { id, ad: "Kasa yanı", eskiNumaralar: [1] });
  });

  // ---------------------------------------------------------------- Satış ve mal

  test("arada, sonra, kasa yanıtlarken ve uygularken satılan mal birer kez düşülür", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    sat(havlu, 1, 50);
    const iki = await say([[havlu, 4]], 100);
    sat(havlu, 2, 150);
    await kasa.ozet();
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    const r = satirOf(o, havlu)!;
    assert.deepEqual({ sonra: r.sonra, toplam: r.toplam, bugun: r.bugun, fark: r.fark, enCok: r.enCok, grup: r.grup, nedenler: r.nedenler }, { sonra: -3, toplam: 6, bugun: 2, fark: 4, enCok: 7, grup: "cok", nedenler: ["satis"] });
    // Önizlemeden sonraki satış önizlemeyi eskitmez
    kasa.oyna(null, havlu, Date.now(), -1);
    const { id } = await st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db);
    kasa.oyna(null, havlu, Date.now() + 1000, -1);
    await kasa.sonuc(id);
    kasa.oyna(null, havlu, Date.now() + 2000, -1);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(kasa.stok(null, havlu), 5 + 4 - 6);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 3");
  });

  test("arada tedarikçiden gelen mal sonraki sayımın içindedir; sonra gelen eklenir", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    await mal([[havlu, 3]], 50);
    const iki = await say([[havlu, 7]], 100);
    await mal([[havlu, 10]], 150);
    const o = await onizle([[ilk, "Ön"], [iki, "Arka"]]);
    assert.deepEqual([satirOf(o, havlu)!.fark, satirOf(o, havlu)!.enCokFark, satirOf(o, havlu)!.nedenler], [5, 8, ["mal"]]);
    await topla([[ilk, "Ön"], [iki, "Arka"]]);
    assert.equal(await hal(havlu), "Arka 7, Ön 5 = 22");
  });

  test("kasayı bekleyen, son sayımdan önceki mal belgesi varken toplanmaz", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const bekleyen = await malBelgesi([[havlu, 3]], 50);
    const iki = await say([[havlu, 7]], 100);
    const l = [[ilk, "Ön"], [iki, "Arka"]] as const;
    const o = await onizle(l);
    assert.equal(o.bekleyen?.id, bekleyen);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), T.bekleyen(bekleyen));
    assert.equal(await kasa.uygula(bekleyen), "uygulandi");
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), T.degisti);
    assert.equal((await onizle(l)).bekleyen, null);
  });

  // ---------------------------------------------------------------- Açık sayım, iki kişi, deneme

  for (const son of ["sayiliyor", "kasada", "incelemede", "onaylandi"] as const) {
    test(`üçüncü sayım ${son}: önizlenir ama toplanmaz, sayıma dokunulmaz`, async () => {
      const [havlu] = await urunAc();
      const ilk = await say([[havlu, 5]], 10);
      const iki = await say([[havlu, 4]], 100);
      const uc = await say([[havlu, 3]], 200, { son });
      const once = await iz([ilk, iki, uc]);
      const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
      assert.deepEqual(e.acik, { id: uc, durum: son, tur: "sayim" });
      assert.deepEqual(e.sayimlar.find((x) => x.id === uc)!.secim, { secilir: false, neden: son });
      const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
      const o = await onizle(l);
      assert.equal(o.sayilar.artan, 1);
      await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), T.acik(uc));
      await red(onizle([...l, [uc, "3. bölüm"]]), T.secilmez(uc));
      assert.deepEqual(await iz([ilk, iki, uc], once.kayit), once);
    });
  }

  test("iki kişi aynı anda basarsa tek belge yazılır; ikinci basış da ikinciyi yazmaz", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    const r = await Promise.allSettled([st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), st.toplamayiYaz(kisi.ikinci, SUBE, null, girdiOf(l), o.oz, db)]);
    const yazilan = r.flatMap((x) => (x.status === "fulfilled" ? [x.value.id] : []));
    assert.equal(yazilan.length, 1);
    assert.equal((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message, T.acik(yazilan[0]));
    await kasa.sonuc(yazilan[0]);
    await kasa.uygula(yazilan[0]);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
    assert.equal((await y.depolarinBolumleri(db, SUBE, [null])).length, 2, "aynı ad iki kez açılmaz");
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), T.degisti);
  });

  test("kasa denemedeyken toplanmaz; deneme sayımı seçilmez", async () => {
    const [havlu] = await urunAc();
    kasa.egitim = true;
    const deneme = await say([[havlu, 9]], 5);
    kasa.egitim = false;
    kasa.hareketler = [];
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.deepEqual(e.sayimlar.map((x) => [x.id, x.secim.secilir || x.secim.neden, x.ad]), [[deneme, "deneme", ""], [ilk, true, "1. bölüm"], [iki, true, "2. bölüm"]]);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    const { id } = await st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db);
    // Basıldıktan sonra kasa denemeye geçti: yanıt deneme stoğundandır
    kasa.egitim = true;
    await kasa.sonuc(id);
    let d = await belgeOku(id);
    assert.deepEqual([d.durum, d.sayimBolumleri!.onay!.engel], ["incelemede", "deneme"]);
    await red(b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum: d.surum }, db), magazaHata.tr.belge.bolumSayimi.denemeSonucu);
    kasa.egitim = false;
    await db.transaction(async (tx) => {
      const x = await b.belgeKilitle(tx, id, SUBE);
      await b.sayimiKasayaDondur(tx, x, "kasada", x.kasaBildirimleri, new Date());
    });
    await kasa.sonuc(id);
    d = await belgeOku(id);
    assert.deepEqual([d.durum, d.sayimBolumleri!.onay!.engel], ["onaylandi", undefined]);
    await kasa.uygula(id);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
  });

  test("denemedeki kasa önce söylenir", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    kasa.egitim = true;
    await say([[havlu, 9]], 200);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    assert.equal((await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: String, dil: "tr" }, db)).deneme, true);
    const o = await onizle(l);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), T.deneme);
  });

  // ---------------------------------------------------------------- Onayın kendiliğinden geçmesi

  test("toplayanın yetkisi arada alındıysa onay geçmez; başka yetkili onaylar", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const id = await yaz([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, kisi.mudur.id));
    await kasa.sonuc(id);
    const d = await belgeOku(id);
    assert.deepEqual([d.durum, d.sayimBolumleri!.onay!.engel, d.onaylayanId], ["incelemede", "kisi", null]);
    await b.sayimiOnayla(kisi.ikinci, id, { sayilmayanlar: "degistirme", surum: d.surum }, db);
    assert.equal((await belgeOku(id)).onaylayanAdi, "Kamau");
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
  });

  test("kasa onayı geri çevirirse bir kez daha kendiliğinden gider, ikincisinde kişiye kalır", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const id = await yaz([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    await kasa.sonuc(id);
    // Kasada belgenin anından önceye yazılan geç satış: onaylı farkla tutmaz
    const an = (await belgeOku(id)).bittiAt!.getTime();
    for (const [i, bekle] of [["onaylandi", undefined], ["incelemede", "iki_kez"]].entries()) {
      kasa.oyna(null, havlu, an - 1000 + i, -1);
      assert.equal(await kasa.uygula(id), "yeniden_hesap");
      assert.equal((await belgeOku(id)).durum, "kasada");
      await kasa.sonuc(id);
      const d = await belgeOku(id);
      assert.deepEqual([d.durum, d.sayimBolumleri!.onay!.engel], bekle);
    }
    await b.sayimiOnayla(kisi.mudur, id, { sayilmayanlar: "degistirme", surum: (await belgeOku(id)).surum }, db);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 7");
  });

  test("arada başka sayımı uygulanan ürün dışarıda kalır, öbürleri yazılır; yeniden toplanınca o da girer", async () => {
    const [havlu, bardak] = await urunAc(2);
    const ilk = await say([[havlu, 5], [bardak, 2]], 10);
    const geri = await say([[havlu, 6]], 50, { son: "onaylandi" });
    // Kasa uyguladı, haberi yolda; bu sırada panelde geri çekildi
    const haber = (await kasa.uygula(geri, { bildir: false })) as () => Promise<unknown>;
    await b.belgeyiGeriCek(kisi.mudur, geri, "Yanlış", db);
    const iki = await say([[havlu, 4], [bardak, 3]], 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const ayri = { ayni: [[ilk, iki, "ayri"]] } satisfies Cevap;
    const id = await yaz(l, ayri);
    await haber();
    assert.equal((await belgeOku(geri)).durum, "uygulandi");
    await kasa.sonuc(id);
    assert.equal((await belgeOku(id)).durum, "onaylandi");
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.deepEqual([(await satirOku(id, havlu)).karar, (await satirOku(id, bardak)).karar], ["ret", null]);
    assert.equal(await hal(havlu), "bölüm yok = 4", "önizlenmeyen rakam yazılmaz, stok olduğu gibi kalır");
    assert.equal(await hal(bardak), "1. bölüm 2, 2. bölüm 3 = 5");
    assert.equal((await b.sayimSonrasi(kisi.mudur, id, SUBE, db)).yetkili!.toplama!.yazilmayan, 1);
    await topla(l, { ...ayri, secilmeyen: [[geri, "yoksay"]] });
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
    assert.equal(await hal(bardak), "1. bölüm 2, 2. bölüm 3 = 5", "ikinci toplama yazılanı bir daha eklemez");
  });

  test("toplanan sayımın kendisi sonradan uygulandı göründüyse de rakam değişir: önizlenmeyen rakam yazılmaz, boş kalan toplama kapanır", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const geri = await say([[havlu, 6]], 50, { son: "onaylandi" });
    const haber = (await kasa.uygula(geri, { bildir: false })) as () => Promise<unknown>;
    await b.belgeyiGeriCek(kisi.mudur, geri, "Yanlış", db);
    const l = [[ilk, "1. bölüm"], [geri, "2. bölüm"]] as const;
    // Panel ikinci sayımın stoğa yazıldığını bilmiyor: +6 görünür
    assert.equal((await onizle(l)).satirlar[0].fark, 6);
    const id = await yaz(l);
    await haber();
    await kasa.sonuc(id);
    const d = await belgeOku(id);
    assert.deepEqual([d.durum, d.sayimBolumleri!.onay!.engel, d.sayimBolumleri!.onay!.kapandi], ["iptal", "degisti", true]);
    assert.equal(await hal(havlu), "bölüm yok = 6");
    assert.equal((await onizle(l)).satirlar[0].fark, 5);
    await topla(l);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 6 = 11");
  });

  test("elle onaylanırken yazılacak ürün kalmadıysa toplama kapanır ve bunu söyler", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const geri = await say([[havlu, 6]], 50, { son: "onaylandi" });
    const haber = (await kasa.uygula(geri, { bildir: false })) as () => Promise<unknown>;
    await b.belgeyiGeriCek(kisi.mudur, geri, "Yanlış", db);
    const id = await yaz([[ilk, "1. bölüm"], [geri, "2. bölüm"]]);
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, kisi.mudur.id));
    await kasa.sonuc(id);
    await haber();
    const d = await belgeOku(id);
    assert.deepEqual([d.durum, d.sayimBolumleri!.onay!.engel], ["incelemede", "kisi"]);
    await red(b.sayimiOnayla(kisi.ikinci, id, { sayilmayanlar: "degistirme", surum: d.surum }, db), T.kapandi);
    const son = await belgeOku(id);
    assert.deepEqual([son.durum, son.iptalEdenId, son.sayimBolumleri!.onay!.kapandi], ["iptal", kisi.ikinci.id, true]);
  });

  test("toplama belgesi saymaya açılmaz, okutma almaz; iptal edilince yalnız adlar kalır", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const id = await yaz([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    const surum = (await belgeOku(id)).surum;
    const olay = { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: new Date().toISOString(), adet: 1, urunId: havlu }] };
    await red(b.okutmalariYaz(kisi.personel, id, olay, db), /okutmaya kapalı/);
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, kisi.mudur.id));
    await kasa.sonuc(id);
    await red(b.saymayaDevam(kisi.ikinci, id, db), T.devamYok);
    await red(bs.urunleriBastanSay(kisi.ikinci, id, { surum, urunler: [havlu] }, db), T.devamYok);
    assert.equal(await bs.bolumOnayiOku(kisi.ikinci, id, SUBE, db), null, "bölüm sayımının onay ekranı açılmaz");
    await b.belgeyiIptalEt(kisi.ikinci, id, "Vazgeçildi", db);
    assert.equal(await hal(havlu), "bölüm yok = 4");
    assert.deepEqual((await y.depolarinBolumleri(db, SUBE, [null], "tr")).map((x) => x.ad), ["1. bölüm", "2. bölüm"]);
    assert.equal((await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, id))).length, 0);
  });

  test("belgenin ekranı: hangi sayım hangi bölüm, bölümler ve sonra çıkanla toplam; onaydan önce de; sayan rakam görmez", async () => {
    const [havlu, nevresim, kasasiz] = await urunAc(3);
    const ilk = await say([[havlu, 5], [nevresim, 2], [kasasiz, 3]], 10);
    const iki = await say([[havlu, 4]], 100);
    sat(havlu, 1, 200);
    kasa.bilinmeyen.add(kasasiz);
    const id = await yaz([[ilk, "Vitrin"], [iki, "Depo önü"]]);
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, kisi.mudur.id));
    await kasa.sonuc(id);
    const oku = async () => {
      const l = await b.farkListesi(kisi.ikinci, id, SUBE, {}, db);
      return { toplama: l.toplama, fark: l.ozet.farkOlan, yalnizFark: (await b.farkListesi(kisi.ikinci, id, SUBE, { suzgec: "fark" }, db)).satirlar.map((x) => x.urunId), satirlar: l.satirlar.map((x) => [x.urunId, x.toplama, x.fark, x.kasadaYok, x.karar]) };
    };
    const beklenen: Awaited<ReturnType<typeof oku>> = {
      toplama: true,
      fark: 1,
      yalnizFark: [havlu],
      satirlar: [
        [havlu, { bolumler: [["Vitrin", 5], ["Depo önü", 4]], sonra: -1, toplam: 8 }, 5, false, null],
        [nevresim, { bolumler: [["Vitrin", 2]], sonra: 0, toplam: 2 }, 0, false, null],
        [kasasiz, { bolumler: [["Vitrin", 3]], sonra: null, toplam: null }, null, true, null],
      ],
    };
    assert.deepEqual(await oku(), beklenen, "onay bekleyen toplamada da ne yazılacağı görünür");
    const sonra = await b.sayimSonrasi(kisi.ikinci, id, SUBE, db);
    assert.deepEqual(sonra.yetkili!.toplama, { sayimlar: [{ id: ilk, bolum: "Vitrin" }, { id: iki, bolum: "Depo önü" }], engel: "kisi" });
    await b.sayimiOnayla(kisi.ikinci, id, { sayilmayanlar: "degistirme", surum: sonra.surum }, db);
    assert.equal(await kasa.uygula(id), "uygulandi");
    beklenen.satirlar[2][4] = "ret";
    assert.deepEqual(await oku(), beklenen);
    assert.deepEqual((await b.sayimSonrasi(kisi.ikinci, id, SUBE, db)).yetkili!.toplama, { sayimlar: [{ id: ilk, bolum: "Vitrin" }, { id: iki, bolum: "Depo önü" }], yazilmayan: 1 });
    assert.equal((await b.sayimSonrasi(kisi.personel, id, SUBE, db)).yetkili, undefined);
    assert.deepEqual((await b.sayimBasligi(kisi.personel, id, SUBE, db)).toplanan, [ilk, iki]);
    assert.equal((await b.sayimSonrasi(kisi.ikinci, iki, SUBE, db)).yetkili!.toplama, undefined);
    assert.equal((await b.farkListesi(kisi.ikinci, iki, SUBE, {}, db)).toplama, undefined);
  });

  test("stok özetinin son sayımı toplama değil, gerçekten sayılan gündür", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const { stokOzetiEkrani } = await import("../src/server/perakende/stok-ozeti");
    const son = async () => (await stokOzetiEkrani(kisi.mudur, SUBE, {}, db)).sonSayim?.id;
    await kasa.ozet();
    assert.equal(await son(), iki);
    await topla([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    await kasa.ozet();
    assert.equal(await son(), iki);
  });

  // ---------------------------------------------------------------- Sorular

  test("aynı yer iki kez sayıldıysa sorulur: yenisi geçerli olur, orada bulunmayan ürün söylenir", async () => {
    const urunler = await urunAc(13);
    const eksik = urunler[12];
    const ilk = await say(urunler.map((u) => [u, 5]), 10);
    const iki = await say(urunler.slice(0, 12).map((u) => [u, 4]), 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    assert.deepEqual(o.sorular.ayni, [{ eski: ilk, yeni: iki, ortak: 12 }]);
    assert.equal(o.yanitsiz, 1);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), T.yanitsiz);
    const ayri = await onizle(l, { ayni: [[ilk, iki, "ayri"]] });
    assert.equal(ayri.yanitsiz, 0);
    assert.equal(ayri.sayilar.artanAdet, 12 * 5);
    const ayni = await onizle(l, { ayni: [[ilk, iki, "ayni"]] });
    assert.deepEqual([ayni.yanitsiz, ayni.sayilar.artanAdet, ayni.suphe], [0, 0, { cok: 0, tek: 0, sayarken: 0, ayni_yer: 1 }]);
    assert.deepEqual(satirOf(ayni, eksik)!.ayniYer, { yeni: iki, eski: ilk });
    await topla(l, { ayni: [[ilk, iki, "ayni"]] });
    assert.equal(await hal(urunler[0]), "2. bölüm 4 = 4");
    assert.equal(await hal(eksik), "2. bölüm 5 = 5");
  });

  test("seçilmeyen, sonraki sayım sorulur: geçerliyse ürünleri toplanmaz, yanlışsa yok sayılır", async () => {
    const [havlu, baska] = await urunAc(2);
    const ilk = await say([[havlu, 5], [baska, 1]], 10);
    const orta = await say([[havlu, 9]], 50);
    const iki = await say([[baska, 2]], 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    assert.deepEqual([o.sorular.secilmeyen, o.yanitsiz], [[{ belge: orta, urun: 1 }], 1]);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), T.yanitsiz);
    const gecerli = await onizle(l, { secilmeyen: [[orta, "gecerli"]] });
    assert.deepEqual(gecerli.toplanmayan.map((x) => [x.urunId, x.neden, x.belge]), [[havlu, "gecerli", orta]]);
    assert.equal(satirOf(gecerli, havlu), undefined);
    await topla(l, { secilmeyen: [[orta, "yoksay"]] });
    assert.equal(await hal(havlu), "1. bölüm 5 = 5");
    assert.equal(await hal(baska), "1. bölüm 1, 2. bölüm 2 = 3");
  });

  test("sonradan girilen düzeltme fişi sorulur; ikinci toplamadan önceki yeni fiş yeniden sorulur", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    // Sahip eksik gördüğü beş havluyu elle girdi
    const elle = await mal([[havlu, 5]], 200, { kaynak: "duzeltme" });
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    assert.deepEqual([o.sorular.fisler.map((x) => [x.belge, x.urun, x.adet]), o.yanitsiz], [[[elle, 1, 5]], 1]);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db), T.yanitsiz);
    assert.equal(satirOf(await onizle(l, { fisler: [[elle, "gelen"]] }), havlu)!.fark, 5);
    await topla(l, { fisler: [[elle, "yerine"]] });
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: String, dil: "tr" }, db);
    assert.deepEqual(e.baslangic.fisler, [[elle, "yerine", [], [[havlu, 9, ...l.map((x) => x[0])]]]]);
    const yeni = await mal([[havlu, 2]], 300, { kaynak: "duzeltme" });
    const tekrar = await onizle(l, { fisler: [[elle, "yerine"]] });
    assert.deepEqual([tekrar.sorular.fisler.map((x) => x.belge), tekrar.yanitsiz], [[elle, yeni], 1]);
    assert.equal((await onizle(l, { fisler: [[elle, "yerine"], [yeni, "gelen"]] })).yazilacak, 0);
  });

  // ---------------------------------------------------------------- Bulunmayan, sıfırlanan, iptal edilen, kategori, açılış

  test("ikinci sayımda okutulmayan ürün: Değiştirme'de kaldı, Sıfırla'da geri gelir", async () => {
    const [havlu, terlik] = await urunAc(2);
    const ilk = await say([[havlu, 7], [terlik, 1]], 10);
    sat(havlu, 1, 50);
    const iki = await say([[terlik, 2]], 100, { sifirla: true });
    assert.equal(kasa.stok(null, havlu), 0, "Sıfırla ilk sayımın havlusunu sıfırladı");
    const o = await onizle([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    assert.deepEqual([satirOf(o, havlu)!.fark, satirOf(o, havlu)!.enCokFark, satirOf(o, havlu)!.grup], [6, 7, "tek"]);
    assert.deepEqual([o.suphe.tek, o.tekFazla], [1, 1], "\"gerçeği en çok 1 adet fazla olabilir\"");
    await topla([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    assert.equal(await hal(havlu), "1. bölüm 7 = 6");
    assert.equal(await hal(terlik), "1. bölüm 1, 2. bölüm 2 = 3");
  });

  test("ikinci sayımda okutulmayan ürün, Değiştirme: stoğu aynı kalır, bölümü yazılır", async () => {
    const [havlu, terlik] = await urunAc(2);
    const ilk = await say([[havlu, 7]], 10);
    const iki = await say([[terlik, 2]], 100);
    await topla([[ilk, "1. bölüm"], [iki, "2. bölüm"]]);
    assert.equal(await hal(havlu), "1. bölüm 7 = 7");
    assert.equal(await hal(terlik), "2. bölüm 2 = 2");
  });

  test("iptal edilen, geri çekilen, kategori ve açılış sayımı seçilebilir; kasa yanıtlamadan iptal edilen seçilemez", async () => {
    const [havlu] = await urunAc(1, { kategoriYolu: "Banyo" });
    const [bardak] = await urunAc(1, { kategoriYolu: "Mutfak" });
    const acilis = await say([[havlu, 5], [bardak, 3]], 10, { acilis: true });
    const iptal = await say([[havlu, 4]], 100, { son: "iptal" });
    const geri = await say([[havlu, 2]], 200, { son: "geri_cekildi" });
    const kategori = await say([[havlu, 1]], 300, { kategoriler: ["Banyo"] });
    const yanitsiz = await say([[havlu, 8]], 400, { son: "yanitsiz_iptal" });
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.deepEqual(
      e.sayimlar.map((x) => [x.id, x.isaretli, x.secim]),
      [
        [acilis, true, { secilir: true, stoksuz: false, kategori: false }],
        [iptal, false, { secilir: true, stoksuz: true, kategori: false }],
        [geri, false, { secilir: true, stoksuz: true, kategori: false }],
        [kategori, false, { secilir: true, stoksuz: false, kategori: true }],
        [yanitsiz, false, { secilir: false, neden: "yanitsiz" }],
      ],
    );
    await red(onizle([[yanitsiz, "A"]]), T.secilmez(yanitsiz));
    await topla([[acilis, "A"], [iptal, "B"], [geri, "C"], [kategori, "D"]]);
    assert.equal(await hal(havlu), "A 5, B 4, C 2, D 1 = 12");
    assert.equal(await hal(bardak), "A 3 = 3", "kategori sayımı kapsamında olmayan ürün için susar");
  });

  test("toplanan, iptal edilmiş sayımın okutmaları unutulmuş sayılmaz; toplanamayanlarınki sayılır", async () => {
    const { unutulanOkutmalar } = await import("../src/server/perakende/sayilmayan-satir");
    const [havlu, terlik] = await urunAc(2);
    const [kumas] = await urunAc(1);
    const iptal = await say([[havlu, 4], [kumas, 2]], 10, { son: "iptal" });
    await db.update(s.perakendeUrunler).set({ satisBirimi: "metre" }).where(eq(s.perakendeUrunler.id, kumas));
    const iki = await say([[terlik, 1]], 100);
    const oku = async () => (await unutulanOkutmalar(kisi.mudur, iptal, SUBE, db))?.satirlar.map((x) => x.urunId).sort((x, y) => x - y);
    assert.deepEqual(await oku(), [havlu, kumas]);
    // Onu katmayan toplama bir şey söylemez
    await topla([[iki, "2. bölüm"]]);
    assert.deepEqual(await oku(), [havlu, kumas]);
    await topla([[iptal, "1. bölüm"], [iki, "2. bölüm"]]);
    assert.deepEqual(await oku(), [kumas]);
  });

  test("unutulan sayım sonradan katılır, yanlış katılan çıkarılır", async () => {
    const [havlu, terlik] = await urunAc(2);
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const uc = await say([[havlu, 3], [terlik, 2]], 200);
    await topla([[ilk, "1. bölüm"], [iki, "2. bölüm"]], { secilmeyen: [[uc, "yoksay"]] });
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
    sat(havlu, 1, 2900);
    await topla([[ilk, "1. bölüm"], [iki, "2. bölüm"], [uc, "3. bölüm"]]);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4, 3. bölüm 3 = 11");
    await topla([[ilk, "1. bölüm"], [iki, "2. bölüm"]], { secilmeyen: [[uc, "yoksay"]] });
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 8");
    const o = await onizle([[ilk, "1. bölüm"], [iki, "2. bölüm"]], { secilmeyen: [[uc, "yoksay"]] });
    assert.deepEqual(o.toplanmayan.map((x) => [x.urunId, x.neden]), [[terlik, "onceki"]], "artık hiçbir seçilen sayımda olmayan ürün söylenir");
    assert.equal(await hal(terlik), "3. bölüm 2 = 2");
  });

  // ---------------------------------------------------------------- Toplanamayanlar

  test("tanınmayan barkod, metreyle satılan, ortak kodlu ve kasada olmayan ürün nedeniyle listelenir, öbürleri yazılır", async () => {
    const [havlu, yok, yeni] = await urunAc(3);
    const [kumas] = await urunAc(1, { satisBirimi: "metre" });
    const [ikizA] = await urunAc(1, { barkod: "0012345678905" });
    const [ikizB] = await urunAc(1, { barkod: "012345678905" });
    kasa.bilinmeyen.add(yok).add(yeni);
    // Birimi sayımdan sonra değişen ürün
    await db.update(s.perakendeUrunler).set({ satisBirimi: "adet" }).where(eq(s.perakendeUrunler.id, kumas));
    const ilk = await say([[havlu, 5], [yok, 3], [kumas, 2], [ikizA, 1], [ikizB, 1], ["8699999999990", 6]], 10);
    await db.update(s.perakendeUrunler).set({ satisBirimi: "metre" }).where(eq(s.perakendeUrunler.id, kumas));
    const iki = await say([[havlu, 4], [yeni, 2]], 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    assert.deepEqual(
      o.toplanmayan.map((x) => [x.urunId ?? x.barkod, x.neden]).sort((a, c) => String(a[1]).localeCompare(String(c[1])) || Number(a[0]) - Number(c[0])),
      [[kumas, "adetsiz"], ["8699999999990", "barkod"], [yeni, "kasada_yok"], [ikizA, "ortak"], [ikizB, "ortak"]].sort((a, c) => String(a[1]).localeCompare(String(c[1])) || Number(a[0]) - Number(c[0])),
    );
    const kumasOnce = kasa.stok(null, kumas);
    // İkinci sayımda okutulmayan ürünü kasanın bilip bilmediği belgede yazmaz: belgeye girer, kasa tanımazsa yazılmaz
    const id = await topla(l);
    assert.deepEqual([(await satirOku(id, yok)).kasadaYok, (await satirOku(id, yok)).karar, (await satirOku(id, yok)).fark], [true, "ret", null]);
    assert.equal(await hal(yok), "bölüm yok = 0");
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
    assert.equal(kasa.stok(null, kumas), kumasOnce);
    const sonra = await onizle(l);
    assert.deepEqual([sonra.yazilacak, sonra.toplanmayan.find((x) => x.urunId === yok)?.neden], [0, "kasada_yok"], "kasanın tanımadığı ürün yeniden önerilmez");
  });

  // ---------------------------------------------------------------- Sonradan kataloğa eklenen barkod

  test("bilinmeyen barkod listesi: açıklaması sayımın durumuna göredir, ürünü sonradan eklenen barkod adıyla işaretlenir", async () => {
    const { onayMetinleri } = await import("../src/lib/perakende/sayim-onay-metin");
    const [havlu] = await urunAc();
    const l = [["8690000000408", 4], ["8690000000415", 5], ["8690000000422", 1], [havlu, 1]] as const;
    const liste = (id: number, x: { ara?: string } = {}) => b.farkListesi(kisi.mudur, id, SUBE, { suzgec: "bilinmeyen", ...x }, db);
    const uygulanan = await say(l, 10);
    const iptal = await say(l, 60, { son: "iptal" });
    const acik = await say(l, 100, { son: "incelemede" });
    assert.deepEqual([(await liste(uygulanan)).bilinmeyenHali, (await liste(iptal)).bilinmeyenHali, (await liste(acik)).bilinmeyenHali], ["toplanir", "stoksuz_toplanir", "acik"]);
    const once = await liste(iptal);
    assert.deepEqual([once.taninan, once.bilinmeyenler.map((x) => x.urun)], [undefined, [undefined, undefined, undefined]]);

    await urunAc(1, { barkod: "8690000000408", ad: "Vazo", nitelikler: [{ name: "Renk", value: "Mavi" }] });
    await urunAc(1, { barkod: "8690000000415", ad: "Eski Tabak", arsivlendiAt: new Date() });
    // Metreyle satılan ürün eklense de sayıma girmez
    const [kumas] = await urunAc(1, { barkod: "8690000000422", ad: "Kumaş", satisBirimi: "metre" });
    assert.deepEqual((await liste(acik)).bilinmeyenler.at(-1)?.urun, { ad: "Kumaş", arsiv: false, adetsiz: true });
    await db.update(s.perakendeUrunler).set({ barkod: null }).where(eq(s.perakendeUrunler.id, kumas));
    for (const id of [uygulanan, iptal]) {
      const sonra = await liste(id);
      assert.deepEqual([sonra.taninan, sonra.sayilar.bilinmeyen, sonra.bilinmeyenler.map((x) => [x.barkod, x.sayilan, x.urun])], [2, 3, [["8690000000408", 4, { ad: "Vazo · Mavi", arsiv: false }], ["8690000000415", 5, { ad: "Eski Tabak", arsiv: true }], ["8690000000422", 1, undefined]]]);
    }
    assert.deepEqual((await liste(iptal, { ara: "0422" })).bilinmeyenler.map((x) => [x.barkod, x.urun]), [["8690000000422", undefined]]);
    assert.equal("bilinmeyenHali" in (await b.farkListesi(kisi.mudur, iptal, SUBE, {}, db)), false);

    // Bölüme okutulmuş sayım toplanamaz: yeniden sayılır; deneme sayımı stoğa yazılmamıştır
    const { id: bolum } = await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "Vitrin" }, db);
    await b.belgeyiIptalEt(kisi.mudur, acik, "Bölümle sayılacak", db);
    const bolumlu = await say([["8690000000422", 1], [havlu, 1]], 150, { adlar: bolum });
    assert.equal((await liste(bolumlu)).bilinmeyenHali, "yazildi");
    await db.update(s.magazaStokBelgeleri).set({ egitim: true }).where(eq(s.magazaStokBelgeleri.id, uygulanan));
    assert.equal((await liste(uygulanan)).bilinmeyenHali, "stoksuz");
    // Kasa yanıtlamadan iptal edilen sayım toplamada seçilmez
    const yanitsiz = await say([["8690000000422", 1], [havlu, 1]], 200, { son: "yanitsiz_iptal" });
    assert.equal((await liste(yanitsiz)).bilinmeyenHali, "stoksuz");

    const [tr, en] = [onayMetinleri("tr"), onayMetinleri("en")];
    for (const m of [tr, en]) for (const h of ["toplanir", "yazildi", "stoksuz_toplanir", "stoksuz"] as const) assert.doesNotMatch(m.bilinmeyenAciklama[h], /kendiliğinden|Onaydan önce|automatically|Before approving/, h);
    assert.match(tr.bilinmeyenAciklama.stoksuz_toplanir, /“Sayımları topla”yı açıp bu sayımı da seçin/);
    assert.equal(tr.bilinmeyenUrunu("Kumaş", false, true), "Artık ürünlerde: Kumaş. Adetle satılmıyor, sayıma girmez");
    assert.match(tr.bilinmeyenAciklama.acik, /Onaydan önce ürünü kataloğa ekleyin.*kendiliğinden eşleşir/);
    assert.equal(tr.bilinmeyenTaninan(11, 23), "23 barkoddan 11 tanesi artık ürünlerde");
    assert.equal(en.bilinmeyenTaninan(1, 3), "1 of 3 barcodes is now in the catalogue");
  });

  test("uygulanmış sayımda ürünsüz kalan barkod ürünü eklenince toplamaya girer; eklenmeyen listede kalır, ikinci toplama bir şey eklemez", async () => {
    const [havlu] = await urunAc();
    const [K1, K2, K3] = ["8690000000101", "8690000000118", "8690000000125"];
    const ilk = await say([[havlu, 5], [K1, 20], [K1, 10], [K2, 3]], 10);
    const iki = await say([[havlu, 4], [K1, 6], [K3, 7]], 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const bekleyen = (o: Awaited<ReturnType<typeof onizle>>) => o.toplanmayan.map((x) => [x.neden, x.belge, x.barkod, x.adet]);
    const once = await onizle(l);
    assert.deepEqual(bekleyen(once), [["barkod", ilk, K1, 30], ["barkod", ilk, K2, 3], ["barkod", iki, K1, 6], ["barkod", iki, K3, 7]]);
    assert.equal(once.taninan, undefined);
    const ekran = async () => (await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db)).sayimlar.map((x) => [x.id, x.taninan ?? null, x.bekleyen ?? null]);
    assert.deepEqual(await ekran(), [[ilk, null, { barkod: 2, adet: 33 }], [iki, null, { barkod: 2, adet: 13 }]]);

    const [vazo] = await urunAc(1, { barkod: K1 });
    const [tabak] = await urunAc(1, { barkod: K2 });
    await kasa.ozet();
    assert.deepEqual(await ekran(), [[ilk, { barkod: 2, adet: 33 }, null], [iki, { barkod: 1, adet: 6 }, { barkod: 1, adet: 7 }]]);
    const eski = await iz([ilk, iki]);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), once.oz, db), T.degisti);
    // İki ürün artık iki sayımda da var: aynı yer mi diye sorulur
    const c: Cevap = { ayni: [[ilk, iki, "ayri"]] };
    assert.deepEqual((await onizle(l)).sorular.ayni, [{ eski: ilk, yeni: iki, ortak: 2 }]);
    const o = await onizle(l, c);
    assert.deepEqual(bekleyen(o), [["barkod", iki, K3, 7]]);
    assert.deepEqual(o.taninan, { barkod: 2, adet: 39 });
    assert.deepEqual([vazo, tabak, havlu].map((u) => satirOf(o, u)).map((x) => [x?.bolumler.map((y) => y[1]), x?.fark, x?.toplam, x?.grup, x?.taninan]), [[[30, 6], 36, 36, null, 36], [[3], 3, 3, null, 3], [[5, 4], 5, 9, null, undefined]]);
    await topla(l, c);
    assert.deepEqual([await hal(vazo), await hal(tabak), await hal(havlu)], ["1. bölüm 30, 2. bölüm 6 = 36", "1. bölüm 3 = 3", "1. bölüm 5, 2. bölüm 4 = 9"]);
    assert.deepEqual(await iz([ilk, iki], eski.kayit), eski, "eski sayımlar bayt bayt aynı");
    await red(yaz(l, c), T.degismez);

    // Son barkodun ürünü de gelince yalnız onun farkı yazılır; arada satılan geri gelmez
    kasa.oyna(null, vazo, Date.now() + 60_000, -2);
    const [bardak] = await urunAc(1, { barkod: K3 });
    const son = await onizle(l, c);
    assert.deepEqual(son.satirlar.filter((x) => x.fark).map((x) => [x.urunId, x.fark]), [[bardak, 7]]);
  });

  test("barkodu sonradan yazılan ürün: öbür barkoduyla sayılanın üstüne eklenir, sayılmayanda kasanın beklediği düşülür", async () => {
    const [K1, K2, K3] = ["8690000000200", "8690000000217", "8690000000224"];
    const [sayilan, sayilmayan, sifirlanan] = await urunAc(3);
    const [dolgu] = await urunAc();
    kasa.oyna(null, sayilmayan, dk(1).getTime(), 6);
    kasa.oyna(null, sifirlanan, dk(1).getTime(), 4);
    const ilk = await say([[sayilan, 5], [K1, 3], [K2, 7], [dolgu, 1]], 10);
    // Sayım bittikten sonra çıkan mal bir kez düşer
    await mal([[sayilmayan, -2]], 50);
    const iki = await say([[dolgu, 1], [K3, 9]], 100, { sifirla: true });
    assert.deepEqual([sayilan, sayilmayan, sifirlanan].map((u) => kasa.stok(null, u)), [0, 0, 0], "ikinci sayım okutulmayanı sıfırladı");
    for (const [u, barkod] of [[sayilan, K1], [sayilmayan, K2], [sifirlanan, K3]] as const) await db.update(s.perakendeUrunler).set({ barkod }).where(eq(s.perakendeUrunler.id, u));
    await kasa.ozet();
    await topla([[ilk, "Ön"], [iki, "Arka"]]);
    assert.deepEqual([await hal(sayilan), await hal(sayilmayan), await hal(sifirlanan)], ["Ön 8 = 8", "Ön 7 = 5", "Arka 9 = 9"]);
  });

  test("iptal edilen sayımın sonradan tanınan barkodu da toplanır; aynı ürünün iki kodu birleşir, bir kısmı geri alınan okutma kalanıyla girer", async () => {
    const [K1, K1b, K2] = ["0036000291452", "036000291452", "8690000000514"];
    const [dolgu] = await urunAc();
    const iptal = await say([[dolgu, 1], [K1, 4], [K1b, 3]], 10, { son: "iptal" });
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    await erkenAc(id);
    await okut(id, [[dolgu, 1], [K2, 6], [K2, 2]], 100);
    const o6 = (await db.select().from(s.magazaStokOkutmalari).where(and(eq(s.magazaStokOkutmalari.belgeId, id), eq(s.magazaStokOkutmalari.adet, 6))))[0];
    const zaman = dk(100.5).toISOString();
    await b.okutmalariYaz(kisi.personel, id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman, adet: -6, barkod: K2, geriAlinan: o6.id }] }, db);
    await saatle(101, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
    await b.sayimiOnayla(kisi.mudur, id, await bakilmisOnay(b, kisi.mudur, id, "degistirme", db), db);
    assert.equal(await kasa.uygula(id), "uygulandi");
    const [fincan] = await urunAc(1, { barkod: K1 });
    const [sise] = await urunAc(1, { barkod: K2 });
    await kasa.ozet();
    const o = await onizle([[iptal, "Ön"], [id, "Arka"]]);
    assert.deepEqual([fincan, sise].map((u) => [satirOf(o, u)?.fark, satirOf(o, u)?.taninan]), [[7, 7], [2, 2]]);
    await topla([[iptal, "Ön"], [id, "Arka"]]);
    assert.deepEqual([await hal(fincan), await hal(sise), await hal(dolgu)], ["Ön 7 = 7", "Arka 2 = 2", "Arka 1, Ön 1 = 2"]);
  });

  test("sayım bitmeden çıkan mal sonradan tanınan barkoddan bir kez düşer; metreyle satılan ve kapsamı bilinmeyen eklenmez", async () => {
    const [K1, K2, K3] = ["8690000000309", "8690000000316", "8690000000323"];
    const [dolgu] = await urunAc(1, { kategoriYolu: "Mutfak" });
    const [tasinan, dista] = await urunAc(2, { kategoriYolu: "Banyo", createdAt: dk(-100) });
    kasa.oyna(null, tasinan, dk(1).getTime(), 10);
    const ilk = await say([[dolgu, 1], [K1, 10], [K2, 4]], 10);
    await mal([[tasinan, -3]], 10.5);
    // Kasanın beklediği, bitiş anındadır: çıkan 3 düşülmüş
    await db.update(s.magazaStokBelgeSatirlari).set({ beklenen: 7 }).where(and(eq(s.magazaStokBelgeSatirlari.belgeId, ilk), eq(s.magazaStokBelgeSatirlari.urunId, tasinan)));
    const iki = await say([[dolgu, 1], [K3, 2]], 100, { kategoriler: ["Mutfak"] });
    await db.update(s.perakendeUrunler).set({ barkod: K1 }).where(eq(s.perakendeUrunler.id, tasinan));
    await db.update(s.perakendeUrunler).set({ barkod: K3 }).where(eq(s.perakendeUrunler.id, dista));
    const [kumas] = await urunAc(1, { barkod: K2, satisBirimi: "metre" });
    const o = await onizle([[ilk, "Ön"], [iki, "Arka"]]);
    assert.deepEqual(o.toplanmayan.map((x) => [x.urunId, x.neden]).sort(), [[dista, "karisti"], [kumas, "adetsiz"]].sort());
    await topla([[ilk, "Ön"], [iki, "Arka"]]);
    assert.equal(kasa.stok(null, tasinan), 7);
  });

  test("sonradan tanınan barkodun ürünü sayım sürerken satılmış olabilir: rakam kesin yazılmaz; ürün sayımdan sonra eklendiyse kesindir", async () => {
    const [K1, K2, K3] = ["8690000000606", "8690000000613", "8690000000620"];
    const [dolgu, okutulmayan, ikiKodlu] = await urunAc(3, { createdAt: dk(-100) });
    kasa.oyna(null, okutulmayan, dk(1).getTime(), 10);
    kasa.oyna(null, ikiKodlu, dk(1).getTime(), 20);
    // Tanınmayan kodlar 10'da okutuldu, ürünler 10.4'te satıldı, bilinen kod 10.8'de okutuldu, sayım 11'de bitti
    sat(okutulmayan, 3, 10.4);
    sat(ikiKodlu, 3, 10.4);
    const { id: ilk } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam" }, db);
    await erkenAc(ilk);
    await okut(ilk, [[dolgu, 1], [K1, 5], [K2, 12], [K3, 4]], 10);
    await okut(ilk, [[ikiKodlu, 8]], 10.8);
    await saatle(11, () => b.sayimiBitir(kisi.personel, ilk, db));
    await kasa.sonuc(ilk);
    await b.sayimiOnayla(kisi.mudur, ilk, await bakilmisOnay(b, kisi.mudur, ilk, "degistirme", db), db);
    assert.equal(await kasa.uygula(ilk), "uygulandi");
    const iki = await say([[dolgu, 1]], 100);
    await db.update(s.perakendeUrunler).set({ barkod: K1 }).where(eq(s.perakendeUrunler.id, okutulmayan));
    await db.update(s.perakendeUrunler).set({ barkod: K2 }).where(eq(s.perakendeUrunler.id, ikiKodlu));
    const [yeni] = await urunAc(1, { barkod: K3 });
    await kasa.ozet();
    const o = await onizle([[ilk, "Ön"], [iki, "Arka"]]);
    assert.deepEqual(
      [okutulmayan, ikiKodlu, yeni, dolgu].map((u) => satirOf(o, u)).map((x) => [x?.toplam, x?.grup, x?.nedenler]),
      [
        [5, "sayarken", ["sayarken"]],
        [20, "sayarken", ["sayarken"]],
        [4, null, []],
        [2, null, []],
      ],
    );
    const { sayimToplaMetinleri } = await import("../src/lib/perakende/sayim-topla-metin");
    assert.equal(sayimToplaMetinleri("tr").onizleme.neden.sayarken, "Sayılırken satılmış olabilir", "kasa bilmiyor: “satıldı” denmez");
  });

  test("toplanacak kod sayısı yalnız gerçekten toplanandır: aynı yerin eski sayımı, metreyle satılan, kodu ortak ve kategorinin dışındaki sayılmaz", async () => {
    const [K1, K2, K3, K4] = ["8690000000705", "8690000000712", "0042100005264", "8690000000736"];
    const [dolgu] = await urunAc(1, { kategoriYolu: "Mutfak" });
    const ekran = async () => (await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db)).sayimlar.map((x) => [x.id, x.taninan ?? null, x.bekleyen ?? null]);
    const ilk = await say([[dolgu, 1], [K1, 5], [K2, 4], [K3, 2]], 10);
    const iki = await say([[dolgu, 1], [K1, 6]], 100);
    const uc = await say([[dolgu, 1], [K4, 3]], 200, { kategoriler: ["Mutfak"] });
    const [vazo] = await urunAc(1, { barkod: K1 });
    await urunAc(1, { barkod: K2, satisBirimi: "metre" });
    // Aynı numaranın 12 ve 13 haneli yazımı iki üründe: kasada hangisinin çıktığı bilinmez
    await urunAc(1, { barkod: K3 });
    await urunAc(1, { barkod: K3.slice(1) });
    await urunAc(1, { barkod: K4, kategoriYolu: "Banyo", createdAt: dk(-100) });
    await kasa.ozet();
    assert.deepEqual(await ekran(), [[ilk, { barkod: 1, adet: 5 }, null], [iki, { barkod: 1, adet: 6 }, null], [uc, null, null]]);
    const o = await onizle([[ilk, "Ön"], [iki, "Ön"]]);
    assert.deepEqual([o.taninan, satirOf(o, vazo)?.taninan, satirOf(o, vazo)?.toplam], [{ barkod: 1, adet: 6 }, 6, 6], "aynı yerin yeni sayımı geçerli");
    const ayri = await onizle([[ilk, "Ön"], [iki, "Arka"]], { ayni: [[ilk, iki, "ayri"]] });
    assert.deepEqual([ayri.taninan, satirOf(ayri, vazo)?.taninan, satirOf(ayri, vazo)?.toplam], [{ barkod: 1, adet: 11 }, 11, 11]);
  });

  test("sayımdan sonra tamamlanıp onayda yanıtlanan belge: toplama belge sayımdan önce tamamlanmış gibi hesaplar", async () => {
    const { sayimBelgesiniYanitla } = await import("../src/server/perakende/sayim-belgeleri");
    const olc = async (belgeAni: number, adet: number, icinde: boolean, sonu: "uygulandi" | "iptal") => {
      const [urun, dolgu] = await urunAc(2, { createdAt: dk(-100) });
      kasa.oyna(null, urun, dk(1).getTime(), 18);
      if (belgeAni < 10) await mal([[urun, adet]], belgeAni);
      // İlk okutma 10'da, ürününki 10.5'te, bitiş 11'de: belge sayım sürerken de tamamlanabilir
      const { id: ilk } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam" }, db);
      await erkenAc(ilk);
      await okut(ilk, [[dolgu, 1]], 10);
      await okut(ilk, [[urun, 30]], 10.5);
      await saatle(11, () => b.sayimiBitir(kisi.personel, ilk, db));
      await kasa.sonuc(ilk);
      if (belgeAni > 10) {
        const m = await mal([[urun, adet]], belgeAni);
        await sayimBelgesiniYanitla(kisi.mudur, ilk, { belge: m, icinde, surum: (await belgeOku(ilk)).surum }, db);
      }
      if (sonu === "iptal") await b.belgeyiIptalEt(kisi.mudur, ilk, "Bölüm olacak", db);
      else {
        await b.sayimiOnayla(kisi.mudur, ilk, await bakilmisOnay(b, kisi.mudur, ilk, "degistirme", db), db);
        assert.equal(await kasa.uygula(ilk), "uygulandi");
      }
      const iki = await say([[urun, 4], [dolgu, 1]], 100);
      await kasa.ozet();
      const c = [[ilk, `Ön ${ilk}`], [iki, `Arka ${iki}`]] as const;
      const cevap: Cevap = { ayni: [[ilk, iki, "ayri"]] };
      const x = satirOf(await onizle(c, cevap), urun);
      const once = [x?.bolumler.map((y) => y[1]), x?.toplam, x?.grup, x?.nedenler];
      await topla(c, cevap);
      const son = kasa.stok(null, urun);
      await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depo_bolumleri, magaza_stok_ozetleri restart identity cascade`);
      kasa.hareketler = [];
      return [once, son];
    };
    for (const sonu of ["uygulandi", "iptal"] as const) {
      const cikan = await olc(5, -18, false, sonu);
      assert.deepEqual(cikan, [[[30, 4], 34, null, []], 34], sonu);
      for (const an of [10.8, 50]) assert.deepEqual(await olc(an, -18, false, sonu), cikan, `çıkan, belge ${an} dakikasında, ${sonu}`);
      const gelen = await olc(5, 12, true, sonu);
      assert.deepEqual(gelen, [[[30, 4], 34, null, []], 34], sonu);
      for (const an of [10.8, 50]) assert.deepEqual(await olc(an, 12, true, sonu), gelen, `gelen, belge ${an} dakikasında, ${sonu}`);
    }
  });

  /** Tek anlı olmayan sayım: her okutma kendi dakikasında */
  const saySirali = async (l: readonly (readonly [urun: number | string, adet: number, an: number])[], bitti: number, o: { depo?: number } = {}) => {
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam", ...(o.depo ? { depo: o.depo } : {}) }, db);
    await erkenAc(id);
    for (const [u, n, an] of l) await okut(id, [[u, n]], an);
    await saatle(bitti, () => b.sayimiBitir(kisi.personel, id, db));
    await kasa.sonuc(id);
    return id;
  };
  const onayla = async (id: number, karar: "degistirme" | "sifirla" = "degistirme") => {
    await b.sayimiOnayla(kisi.mudur, id, await bakilmisOnay(b, kisi.mudur, id, karar, db), db);
    assert.equal(await kasa.uygula(id), "uygulandi");
  };
  const yanitla = async (id: number, belge: number, icinde: boolean) => {
    const { sayimBelgesiniYanitla } = await import("../src/server/perakende/sayim-belgeleri");
    await sayimBelgesiniYanitla(kisi.mudur, id, { belge, icinde, surum: (await belgeOku(id)).surum }, db);
  };
  const ozetle = (o: Awaited<ReturnType<typeof onizle>>, urun: number) => {
    const x = satirOf(o, urun);
    return x && [x.fark, x.enCokFark, x.toplam, x.grup];
  };

  test("ürünü sonradan eklenen barkodun malı sayımdan sonra mal kabulle de girildiyse sorulur: ikinci kez eklenmez", async () => {
    const [K1, K2] = ["8690000000804", "8690000000811"];
    const [dolgu] = await urunAc(1, { createdAt: dk(-100) });
    const ilk = await say([[dolgu, 1], [K1, 4], [K2, 6]], 10);
    const [vazo] = await urunAc(1, { barkod: K1 });
    const [tabak] = await urunAc(1, { barkod: K2 });
    const l = [[ilk, "Ön"]] as const;
    // Barkod eklendi, sonra rafta sayılmış malın mal kabulü girildi: kasada zaten doğru
    const fis = await mal([[vazo, 4]], 50);
    await kasa.ozet();
    const o = await onizle(l);
    assert.deepEqual(o.sorular.fisler.map((x) => [x.belge, x.urun, x.adet]), [[fis, 1, 4]]);
    assert.equal(o.yanitsiz, 1);
    await red(yaz(l), T.yanitsiz);
    const yerine = await onizle(l, { fisler: [[fis, "yerine"]] });
    assert.deepEqual([ozetle(yerine, vazo), ozetle(yerine, tabak)], [[0, 0, 4, null], [6, 6, 6, null]]);
    assert.deepEqual(ozetle(await onizle(l, { fisler: [[fis, "gelen"]] }), vazo), [4, 4, 8, null], "mal sonradan geldiyse sayılanın üstünedir");
    await topla(l, { fisler: [[fis, "yerine"]] });
    assert.deepEqual([await hal(vazo), await hal(tabak)], ["Ön 4 = 4", "Ön 6 = 6"]);
    // Sayılan ürünün sonraki malı bugünkü gibi sorulmaz
    await mal([[dolgu, 3]], 60);
    assert.deepEqual((await onizle(l, { fisler: [[fis, "yerine"]] })).yanitsiz, 0);
  });

  test("teslimatın bir kısmı sayılmış, bir kısmı sayılmamış rafa konduysa ürün ürün yanıtlanır: her ürün raftaki adedini alır", async () => {
    const [K1, K2, K3] = ["8690000004406", "8690000004413", "8690000004420"];
    const [dolgu] = await urunAc(1, { createdAt: dk(-100) });
    const ilk = await say([[dolgu, 1], [K1, 4], [K2, 6], [K3, 2]], 10);
    const [vazo, tabak, kase] = [(await urunAc(1, { barkod: K1 }))[0], (await urunAc(1, { barkod: K2 }))[0], (await urunAc(1, { barkod: K3 }))[0]];
    const l = [[ilk, "Ön"]] as const;
    // Vazonun ve kâsenin dördü sayılırken raftaydı; tabağın beşi sayılmamış rafa kondu: gerçek 4, 11 ve 2
    const fis = await mal([[vazo, 4], [tabak, 5], [kase, 2]], 50);
    await kasa.ozet();
    const toplamlar = async (fisler: Cevap["fisler"]) => {
      const o = await onizle(l, { fisler });
      return [vazo, tabak, kase].map((x) => satirOf(o, x)!.toplam);
    };
    const [soru] = (await onizle(l)).sorular.fisler;
    assert.deepEqual([soru.urun, soru.adet, soru.urunler.map((x) => [x.urunId, x.adet, x.sayilan]).sort((x, z) => x[0] - z[0])], [3, 11, [[vazo, 4, 4], [tabak, 5, 6], [kase, 2, 2]]]);
    assert.ok(soru.urunler.every((x) => x.ad));
    // Tek yanıt ikisinde de tutmuyor
    assert.deepEqual([await toplamlar([[fis, "yerine"]]), await toplamlar([[fis, "gelen"]])], [[4, 6, 2], [8, 11, 4]]);
    assert.deepEqual([await toplamlar([[fis, "yerine", [tabak]]]), await toplamlar([[fis, "gelen", [vazo, kase]]])], [[4, 11, 2], [4, 11, 2]]);
    const c: Cevap = { fisler: [[fis, "yerine", [tabak]]] };
    const id = await topla(l, c);
    assert.deepEqual([kasa.stok(null, vazo), kasa.stok(null, tabak), kasa.stok(null, kase)], [4, 11, 2]);
    assert.deepEqual((await belgeOku(id)).sayimBolumleri!.cevaplar, { yerine: [fis], istisna: [[fis, tabak]], sorulan: [[fis, ...[[vazo, 4, ilk], [tabak, 6, ilk], [kase, 2, ilk]].sort((x, z) => x[0] - z[0])]] });
    // Sonraki toplama aynı yanıtla başlar ve bir şey eklemez
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.deepEqual(e.baslangic.fisler, [[fis, "yerine", [tabak], [[vazo, 4, ilk], [tabak, 6, ilk], [kase, 2, ilk]].sort((x, z) => x[0] - z[0])]]);
    const tekrar = await onizle(l, { fisler: e.baslangic.fisler });
    assert.deepEqual([tekrar.yanitsiz, tekrar.yazilacak], [0, 0]);
  });

  test("ürün ürün yanıt yalnız sorulan ürüne geçer; belge yanıtlanmadan sayılmaz; düzeltme girişinde de verilir", async () => {
    const [havlu, vazo, mum] = await urunAc(3, { createdAt: dk(-100) });
    for (const x of [havlu, vazo, mum]) kasa.oyna(null, x, dk(1).getTime(), 10);
    const ilk = await say([[havlu, 5], [vazo, 5]], 10);
    const l = [[ilk, "Ön"]] as const;
    // Havlunun üçü sayımda eksik kalmıştı, vazonun üçü yeni geldi; mum bu sayımda yok
    const elle = await mal([[havlu, 3], [vazo, 3], [mum, 3]], 60, { kaynak: "duzeltme" });
    await kasa.ozet();
    const farklar = async (c: Cevap) => {
      const o = await onizle(l, c);
      return [satirOf(o, havlu)!.fark, satirOf(o, vazo)!.fark, o.yanitsiz];
    };
    const [soru] = (await onizle(l)).sorular.fisler;
    assert.deepEqual([soru.tur, soru.urunler.map((x) => x.urunId).sort((x, z) => x - z)], ["duzeltme", [havlu, vazo]]);
    const [ikisi, hicbiri] = [await farklar({ fisler: [[elle, "yerine"]] }), await farklar({ fisler: [[elle, "gelen"]] })];
    assert.deepEqual([hicbiri[0]! - ikisi[0]!, hicbiri[1]! - ikisi[1]!], [3, 3]);
    assert.deepEqual(await farklar({ fisler: [[elle, "yerine", [vazo]]] }), [ikisi[0], hicbiri[1], 0]);
    assert.deepEqual(await farklar({ fisler: [[elle, "gelen", [havlu]]] }), [ikisi[0], hicbiri[1], 0]);
    // Sorulmayan ürünün ve başka belgenin işareti rakam değiştirmez
    const [yalin, fazla] = [await onizle(l, { fisler: [[elle, "yerine"]] }), await onizle(l, { fisler: [[elle, "yerine", [mum]], [elle + 1000, "gelen", [havlu]]] })];
    assert.deepEqual([fazla.satirlar, fazla.yanitsiz], [yalin.satirlar, 0]);
    assert.notEqual((await onizle(l, { fisler: [[elle, "yerine", [vazo]]] })).oz, yalin.oz);
  });

  test("sayım listeden çıkarılıp geri alınınca ürünün işareti durur: doğru stok bozulmaz", async () => {
    const [K1, K2] = ["8690000004437", "8690000004444"];
    const [dolgu] = await urunAc(1, { createdAt: dk(-100) });
    const [on, arka] = [await say([[dolgu, 1], [K1, 4]], 10), await say([[dolgu, 1], [K2, 2]], 100, { son: "iptal" })];
    const [vazo, tabak] = [(await urunAc(1, { barkod: K1 }))[0], (await urunAc(1, { barkod: K2 }))[0]];
    // Vazonun dördü sayılırken öndeydi; tabağın beşi sonra geldi: raf 4 ve 7
    const fis = await mal([[vazo, 4], [tabak, 5]], 150);
    await kasa.ozet();
    const ikisi = [[on, "Ön"], [arka, "Arka"]] as const;
    await topla(ikisi, { fisler: [[fis, "yerine", [tabak]]] });
    assert.deepEqual([kasa.stok(null, vazo), kasa.stok(null, tabak)], [4, 7]);
    await kasa.ozet();
    // Arka işaretsiz toplanır, hemen iptal edilir; ekran yeniden açılınca Arka işaretlenir
    const eksik = await yaz([[on, "Ön"]], { fisler: (await ekranOku()).baslangic.fisler });
    await b.belgeyiIptalEt(kisi.mudur, eksik, "Arka unutuldu", db);
    const { fisler } = (await ekranOku()).baslangic;
    assert.deepEqual(fisler, [[fis, "yerine", [tabak], [[vazo, 4, on], [tabak, 2, arka]].sort((x, z) => x[0] - z[0])]]);
    const o = await onizle(ikisi, { fisler });
    assert.deepEqual([o.yanitsiz, satirOf(o, vazo)!.toplam, satirOf(o, tabak)!.toplam, o.yazilacak], [0, 4, 7, 0]);
  });

  test("önceki toplamada sorulmayan ürün belgenin eski yanıtını almaz: belge yeniden sorulur", async () => {
    const K = "8690000004451";
    const [dolgu, tabak, kase] = await urunAc(3, { createdAt: dk(-100) });
    kasa.oyna(null, tabak, dk(1).getTime(), 6);
    const on = await say([[dolgu, 1], [K, 4], [tabak, 6]], 10);
    const [vazo] = await urunAc(1, { barkod: K });
    // Vazonun dördü öndeydi; tabağın üçü ile kâsenin beşi sonra öne kondu
    const fis = await mal([[vazo, 4], [tabak, 3], [kase, 5]], 50);
    await kasa.ozet();
    const ilki = await topla([[on, "Ön"]], { fisler: [[fis, "yerine", [tabak]]] });
    assert.deepEqual([vazo, tabak, kase].map((x) => kasa.stok(null, x)), [4, 9, 5]);
    // Arka sonra sayılır, orada kaydı olmayan iki kâse bulunur: raf 7
    const arka = await say([[dolgu, 2], [kase, 2]], 3100);
    await kasa.ozet();
    const l = [[on, "Ön"], [arka, "Arka"]] as const;
    const { fisler } = (await ekranOku()).baslangic;
    const o = await onizle(l, { fisler });
    assert.deepEqual([o.yanitsiz, yeniSorulanlar(fisler[0], o.sorular.fisler[0].urunler).map((x) => x.urunId)], [1, [kase]]);
    await assert.rejects(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l, { fisler }), o.oz, db));
    // Yanıt yeniden verilir, kâse işaretlenir
    const secim: EkranSecimi = { secilen: [on, arka], bolumler: {}, ayni: [], fisler, secilmeyen: [] };
    const yeniden = ekranYaniti(secim, { soru: "fis", belge: fis, yanit: "yerine", urunler: o.sorular.fisler[0].urunler });
    const son = await onizle(l, { fisler: ekranYaniti(yeniden, { soru: "fisUrunu", belge: fis, urun: kase }).fisler });
    assert.deepEqual([son.yanitsiz, satirOf(son, vazo)!.toplam, satirOf(son, tabak)!.toplam, satirOf(son, kase)!.enCok], [0, 4, 9, 7]);
    // Hangi ürünlere verildiği yazılmamış eski yanıt da yeniden sorulur
    const { cevaplar, ...kalan } = (await belgeOku(ilki)).sayimBolumleri!;
    await db.update(s.magazaStokBelgeleri).set({ sayimBolumleri: { ...kalan, cevaplar: { yerine: cevaplar!.yerine } } }).where(eq(s.magazaStokBelgeleri.id, ilki));
    const eski = (await ekranOku()).baslangic.fisler;
    assert.deepEqual([eski, (await onizle(l, { fisler: eski })).yanitsiz], [[[fis, "yerine", [], []]], 1]);
  });

  // Belgesi girilmeden gelen beş satıldı: kasa o sayımda eksideydi, mal o sayımdan önce gelmişti. "Evet" yanıtı onu da kapsar
  for (const [ad, satilan, karar, bolum, aralik] of [
    ["ilk bölümünki duruyor", 5, "degistirme", "Ön", [4, 9]],
    ["hepsi satıldı, aynı bölüm sıfırlandı", 9, "sifirla", "Arka", [0, 5]],
  ] as const)
    test(`gelip belgesi girilmeden tükenen, sayımda bulunmayan ürünün malı ikinci kez eklenmez: ${ad}`, async () => {
      const [dolgu, urun, tabak] = await urunAc(3, { createdAt: dk(-100) });
      kasa.oyna(null, urun, dk(1).getTime(), 4);
      kasa.oyna(null, tabak, dk(1).getTime(), 1);
      const bir = await say([[urun, 4], [tabak, 1], [dolgu, 1]], 10);
      kasa.oyna(null, urun, dk(60).getTime(), 0 - satilan);
      const iki = await saySirali([[tabak, 2, 100]], 101);
      const fis = await mal([[urun, 5], [tabak, 1]], 120);
      await yanitla(iki, fis, true);
      await onayla(iki, karar);
      await kasa.ozet();
      const o = await onizle([[bir, bolum], [iki, "Arka"]]);
      const x = satirOf(o, urun)!;
      // Gerçek, yazılan en azıdır
      assert.deepEqual([o.yanitsiz, [x.toplam, x.enCok]], [0, aralik]);
    });

  // p sayılırken kasada yoktu ya da kodu sayımdan sonra tanındı: onayın sorusunda yalnız q göründü
  for (const [ad, kod] of [
    ["kasada olmayan", undefined],
    ["kodu sonradan tanınan", "8690000004499"],
  ] as const)
    test(`onayda 'çoktan çıkmıştı' denen belgenin orada gösterilmeyen ürünü sayımdan sonra çıkmış olabilir, en azı yazılır: ${ad}`, async () => {
      const { id: depo } = await (await import("../src/server/perakende/ic-depo")).depoKaydet(kisi.mudur, SUBE, { ad: kod ? "Çıkış deposu 2" : "Çıkış deposu 1" }, db);
      const [q] = await urunAc(1, { createdAt: dk(-100) });
      kasa.oyna(null, q, dk(1).getTime(), 5);
      let p = kod ? 0 : (await urunAc(1, { createdAt: dk(-100) }))[0];
      if (!kod) kasa.bilinmeyen.add(p);
      const bir = await saySirali([[kod ?? p, 4, 10], [q, 4, 10.1]], 11);
      kasa.bilinmeyen.clear();
      if (kod) [p] = await urunAc(1, { barkod: kod });
      await yanitla(bir, await mal([[p, 2], [q, 1]], 50, { hedefDepo: depo }), false);
      await onayla(bir);
      const iki = await say([[p, 1], [q, 2]], 100);
      await kasa.ozet();
      const o = await onizle([[bir, "Köşe"], [iki, "Vitrin"]], { ayni: [[bir, iki, "ayri"]] });
      // İkisi sayılmadan önce çıktıysa Köşe'de 4, sonra çıktıysa 2 var; Vitrin'de 1
      const x = satirOf(o, p);
      assert.deepEqual([o.yanitsiz, satirOf(o, q)?.toplam, x?.toplam, x?.enCok, x?.grup, o.toplanmayan], [0, 6, 3, 5, "cok", []]);
    });

  test("onayda görünmeyen ürünün çıkışında öteki belirsiz çıkış iki varsayımda da sınanır: gösterilen en çok, doğrunun altına inmez", async () => {
    const kod = "8690000004505";
    const [q] = await urunAc(1, { createdAt: dk(-100) });
    kasa.oyna(null, q, dk(1).getTime(), 60);
    const vitrin = await say([[kod, 6], [q, 4]], 10);
    const kose = await saySirali([[kod, 5, 50], [q, 4, 50.1]], 51);
    const [p] = await urunAc(1, { barkod: kod });
    // Köşe'nin çıkanı sayılmadan önce ayrılmıştı, onaylayan doğrusunu söyledi
    await yanitla(kose, await mal([[p, -2], [q, -1]], 57), false);
    await onayla(kose);
    // Vitrin'den bir tane ayrıldı, Vitrin yeniden sayıldı, belge sonra tamamlandı: Vitrin'de 5, Köşe'de 5
    const { id: cikis } = await b.belgeAc(kisi.mudur, SUBE, { tur: "cikis", neden: "hasar", not: "Kırık" }, db);
    await erkenAc(cikis);
    await okut(cikis, [[p, 1]], 95, kisi.mudur);
    const yeniden = await say([[p, 5], [q, 3]], 100);
    await b.belgeyiTamamla(kisi.mudur, cikis, db, null, null, [p]);
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(105) }).where(eq(s.magazaStokBelgeleri.id, cikis));
    assert.equal(await kasa.uygula(cikis), "uygulandi");
    await kasa.ozet();
    const o = await onizle([[vitrin, "Vitrin"], [kose, "Köşe"], [yeniden, "Vitrin"]], { ayni: [[vitrin, kose, "ayri"], [kose, yeniden, "ayri"], [vitrin, yeniden, "ayni"]] });
    const x = satirOf(o, p);
    assert.deepEqual([o.yanitsiz, x?.toplam, x?.enCok], [0, 8, 10]);
  });

  // Köşe'de sayılandan çok mal sonradan çıkmış olamaz: 3'ün hepsi sayımdan önce çıktı; 2 + 2'nin en çok biri sonra
  for (const [ad, sayilan, cikan, toplam, enCok] of [
    ["tek çıkış", 2, [3], 2, 2],
    ["iki çıkış", 3, [2, 2], 1, 3],
  ] as const)
    test(`onayda görünmeyen ürünün rafta bulunandan çok çıkışı sayımdan sonra sayılmaz: ${ad}`, async () => {
      const kod = `869000000451${cikan.length}`;
      const [q] = await urunAc(1, { createdAt: dk(-100) });
      kasa.oyna(null, q, dk(1).getTime(), 60);
      const kose = await saySirali([[kod, sayilan, 10], [q, 4, 10.1]], 11);
      const [p] = await urunAc(1, { barkod: kod });
      for (const [i, n] of cikan.entries()) await yanitla(kose, await mal([[p, -n], [q, -1]], 50 + i * 5), false);
      await onayla(kose);
      await kasa.ozet();
      const o = await onizle([[kose, "Köşe"]]);
      const x = satirOf(o, p);
      assert.deepEqual([o.yanitsiz, x?.toplam, x?.enCok, o.toplanmayan], [0, toplam, enCok, []]);
    });

  // 3 ve 1 sayımdan önce çıktı; sonra 2 geldi, 2 çıktı. "1 sonra çıktı" varsayımında son 2'nin daha geç çıkmış olması malı eksiye düşürür
  for (const [ad, sayilan, once, gelen, giden, toplam, enCok] of [
    ["3 sayıldı", 3, [3, 1], 2, 2, 0, 3],
    ["4 sayıldı", 4, [3, 1], 2, 3, 0, 3],
    ["2 sayıldı", 2, [2, 1], 1, 1, 0, 2],
  ] as const)
    test(`onayda görünmeyen ürünün malı gelip çıktıysa da olanaksız varsayım ürünü toplamanın dışında bırakmaz: ${ad}`, async () => {
      const kod = `869000000452${sayilan}`;
      const [q] = await urunAc(1, { createdAt: dk(-100) });
      kasa.oyna(null, q, dk(1).getTime(), 60);
      const kose = await saySirali([[kod, sayilan, 10], [q, 4, 10.1]], 11);
      const [p] = await urunAc(1, { barkod: kod });
      for (const [i, n] of once.entries()) await yanitla(kose, await mal([[p, -n], [q, -1]], 50 + i * 5), false);
      await onayla(kose);
      await mal([[p, gelen]], 100);
      await mal([[p, -giden]], 110);
      await kasa.ozet();
      const o = await onizle([[kose, "Köşe"]]);
      const x = satirOf(o, p);
      assert.deepEqual([x?.toplam, x?.enCok, o.toplanmayan], [toplam, enCok, []]);
    });

  test("düzeltme girişinde de onayda gösterilmeyen ürünün yanıtı toplamada verilir", async () => {
    const [dolgu, tabak, kase] = await urunAc(3, { createdAt: dk(-100) });
    kasa.oyna(null, tabak, dk(1).getTime(), 8);
    const on = await say([[dolgu, 1], [tabak, 5]], 10);
    kasa.bilinmeyen.add(kase);
    const arka = await saySirali([[kase, 3, 100], [tabak, 2, 100.2]], 101);
    kasa.bilinmeyen.delete(kase);
    const fis = await mal([[tabak, 1], [kase, 2]], 120, { kaynak: "duzeltme" });
    await yanitla(arka, fis, true);
    await onayla(arka);
    const yan = await say([[kase, 1], [dolgu, 1]], 200);
    await kasa.ozet();
    const l = [[on, "Ön"], [arka, "Arka"], [yan, "Yan"]] as const;
    const kasenin = async (fisler: Cevap["fisler"]) => {
      const { toplam, enCok } = satirOf(await onizle(l, { fisler }), kase)!;
      return [toplam, enCok];
    };
    // Eksik kalan ikinin yerine girildiyse 3 + 1. Yeni geldiyse Yan'da bulunan biri o ikiden olabilir: en az 3 + 2, en çok 3 + 2 + 1
    const [icinde, geldi] = [await kasenin([[fis, "yerine"]]), await kasenin([[fis, "gelen"]])];
    assert.deepEqual([icinde[0], geldi], [4, [5, 6]]);
    assert.deepEqual([await kasenin([[fis, "yerine", [kase]]]), await kasenin([[fis, "gelen", [kase]]])], [geldi, icinde]);
  });

  // Teslimat 40'ta gelip Raf'a kondu; Köşe ondan önce, Raf sonra sayıldı, belgesi en son girildi: gerçek 9
  for (const [ad, ilki, yanit] of [["bir sayım eklenince", "az", "gelen"], ["bir sayımın işareti kaldırılınca", "hepsi", "yerine"]] as const)
    test(`belgenin yanıtı verildiği sayımlarındır: ${ad} yeniden sorulur`, async () => {
      const [dolgu, urun] = await urunAc(2, { createdAt: dk(-100) });
      kasa.oyna(null, dolgu, dk(1).getTime(), 1);
      const kose = await say([[urun, 4], [dolgu, 1]], 10, { son: "iptal" });
      const raf = await say([[urun, 5]], 50, { son: "iptal" });
      const fis = await mal([[urun, 5]], 70);
      const vitrin = await say([[dolgu, 1]], 100, { son: "iptal" });
      await kasa.ozet();
      const l = { az: [[kose, "Köşe"], [vitrin, "Vitrin"]], hepsi: [[kose, "Köşe"], [raf, "Raf"], [vitrin, "Vitrin"]] } as const;
      await topla(l[ilki], { fisler: [[fis, yanit]] });
      assert.equal(kasa.stok(null, urun), 9);
      await kasa.ozet();
      const { fisler } = (await ekranOku()).baslangic;
      const obur = l[ilki === "az" ? "hepsi" : "az"];
      const [ayni, degisen] = [await onizle(l[ilki], { fisler }), await onizle(obur, { fisler })];
      assert.deepEqual([ayni.yanitsiz, degisen.yanitsiz], [0, 1]);
      await assert.rejects(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(obur, { fisler }), degisen.oz, db));
      assert.equal(satirOf(await onizle(obur, { fisler: [[fis, yanit === "gelen" ? "yerine" : "gelen"]] }), urun)!.toplam, 9);
    });

  // Onayın sorusu yalnız o sayımda kasanın bildiği, bulunan ürünleri gösterir: P'nin beşi Arka sayıldıktan sonra girişe kondu
  for (const [ad, kur, sayilan] of [
    ["kasada kaydı yoktu", "yok", 3],
    ["kodu sonradan tanındı", "kod", 3],
    ["o sayımda bulunmadı", "bulunmadi", 0],
  ] as const)
    test(`sayımın onayında gösterilmeyen ürün başka ürünün yanıtını almaz: ${ad}`, async () => {
      const K = "8690000004468";
      const [dolgu, tabak] = await urunAc(2, { createdAt: dk(-100) });
      let [urun] = kur === "kod" ? [0] : await urunAc(1, { createdAt: dk(-100) });
      kasa.oyna(null, tabak, dk(1).getTime(), 1);
      if (kur === "yok") kasa.bilinmeyen.add(urun);
      const arka = await saySirali([...(sayilan ? [[urun || K, sayilan, 100] as const] : []), [tabak, 2, 100.2]], 101);
      kasa.bilinmeyen.delete(urun);
      if (!urun) [urun] = await urunAc(1, { barkod: K });
      const fis = await mal([[urun, 5], [tabak, 1]], 120);
      await yanitla(arka, fis, true);
      await onayla(arka);
      const yan = await say([[urun, 1], [dolgu, 1]], 200);
      await kasa.ozet();
      const l = [[arka, "Arka"], [yan, "Yan"]] as const;
      const o = await onizle(l);
      if (sayilan) {
        assert.deepEqual([o.yanitsiz, o.sorular.fisler.map((x) => x.urunler.map((u) => [u.urunId, u.adet]))], [1, [[[urun, 5]]]]);
        const icinde = satirOf(await onizle(l, { fisler: [[fis, "yerine"]] }), urun)!;
        assert.deepEqual([icinde.toplam, icinde.enCok], [4, 4]);
      }
      // Yan'da bulunan biri gelen beşten olabilir: en az sayılan + 5, en çok sayılan + 5 + 1
      const son = await onizle(l, { fisler: [[fis, "gelen"]] });
      const x = satirOf(son, urun);
      assert.deepEqual([satirOf(son, tabak)?.fark ?? 0, x?.toplam ?? kasa.stok(null, urun), x?.enCok ?? kasa.stok(null, urun)], [0, sayilan + 5, sayilan + 6]);
    });

  test("ürünü sonradan eklenen barkodun mal kabulü: sayımın onayındaki yanıt onun için geçmez, kasayı bekleyen durdurur, sonradan görünen ürünü dışarıda bırakır", async () => {
    const K1 = "8690000000903";
    const [dolgu] = await urunAc(1, { createdAt: dk(-100) });
    kasa.oyna(null, dolgu, dk(1).getTime(), 3);
    const ilk = await saySirali([[dolgu, 4, 10], [K1, 4, 10.2]], 11);
    const [vazo] = await urunAc(1, { barkod: K1 });
    const fis = await mal([[vazo, 4], [dolgu, 1]], 50);
    await yanitla(ilk, fis, true);
    await onayla(ilk);
    await kasa.ozet();
    const o = await onizle([[ilk, "Ön"]], { fisler: [[fis, "yerine"]] });
    assert.deepEqual([o.sorular.fisler.map((x) => x.urunler.map((u) => u.urunId)), ozetle(o, vazo), ozetle(o, dolgu)], [[[vazo]], [0, 0, 4, null], [0, 0, 4, null]]);

    const K2 = "8690000000910";
    const iki = await say([[dolgu, 4], [K2, 5]], 100);
    const [tabak] = await urunAc(1, { barkod: K2 });
    const l = [[iki, "Arka"]] as const;
    const bekleyen = await malBelgesi([[tabak, 5]], 150);
    assert.deepEqual((await onizle(l)).bekleyen, { id: bekleyen, ad: (await db.select({ ad: s.perakendeUrunler.ad }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, tabak)))[0].ad });
    await red(yaz(l), T.bekleyen(bekleyen));
    await b.belgeyiGeriCek(kisi.mudur, bekleyen, "Yanlış fiş", db);
    // Önizlemeden sonra, kasa yanıtlamadan giren fiş sorulmamıştır: yalnız o ürün dışarıda kalır
    const id = await yaz(l);
    const gec = await mal([[tabak, 5]], 170);
    await kasa.sonuc(id);
    assert.equal(kasa.stok(null, tabak), 5, `#${gec} zaten kasada`);
    assert.equal((await satirOku(id, tabak)).karar, "ret");
  });

  test("tamamlanmamış mal kabulde de okutulmuş, stoğa hiç girmemiş ürün önizlemede söylenir; tamamlanınca soru olur", async () => {
    const [K1, K2] = ["8690000001108", "8690000001115"];
    const [dolgu] = await urunAc(1, { createdAt: dk(-100) });
    const ilk = await say([[dolgu, 1], [K1, 4], [K2, 6]], 10);
    // Barkodun ürünü yokken açılan mal kabulde aynı mal: ürün eklenince satırı kendiliğinden bağlanır
    const { id: bos } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-76", tedarikciAdi: "Örnek Tekstil" }, db);
    await okut(bos, [[dolgu, 2]], 50);
    const { id: fis } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-77", tedarikciAdi: "Örnek Tekstil" }, db);
    await erkenAc(fis);
    await okut(fis, [[K1, 4], [dolgu, 2]], 50);
    const [vazo] = await urunAc(1, { barkod: K1 });
    await urunAc(1, { barkod: K2 });
    await db.transaction(async (tx) => b.tanitilanBarkodlariBagla(tx, kisi.mudur, SUBE, [await belgeOku(fis)], [{ barkod: K1 }, { barkod: K2 }]));
    const l = [[ilk, "Ön"]] as const;
    const o = await onizle(l);
    assert.deepEqual([o.acikMal, o.sorular.fisler, o.yanitsiz], [[{ belge: fis, transfer: false, urun: 2, adet: 6 }], [], 0], "ürünlerinin hepsi stoğa girmiş belge söylenmez");
    await b.belgeyiTamamla(kisi.mudur, fis, db, null, null, [vazo, dolgu]);
    assert.equal(await kasa.uygula(fis), "uygulandi");
    await kasa.ozet();
    const sonra = await onizle(l);
    assert.deepEqual([sonra.acikMal, sonra.sorular.fisler.map((x) => [x.belge, x.urun, x.adet, x.tur])], [[], [[fis, 2, 6, "mal_kabul"]]], "tamamlanınca aynı ürünler ve adet sorulur");
    // Yanıt belgenin tamamı içindir: kasanın zaten yazdığı ürün de sayılana iner
    const yerine = await onizle(l, { fisler: [[fis, "yerine"]] });
    assert.deepEqual([ozetle(yerine, vazo), ozetle(yerine, dolgu)], [[0, 0, 4, null], [-2, -2, 1, null]]);
    const gelen = await onizle(l, { fisler: [[fis, "gelen"]] });
    assert.deepEqual([ozetle(gelen, vazo), ozetle(gelen, dolgu)], [[4, 4, 8, null], [0, 0, 3, null]]);
  });

  test("Mağaza'da sayılan malın girişi sonradan depoya yapıldıysa da sorulur: aynı mal iki yerde görünmez", async () => {
    const [K1, K2] = ["8690099001306", "8690099001313"];
    const [dolgu, dolgu2] = await urunAc(2, { createdAt: dk(-100) });
    const [ana] = await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: "Toplama deposu 1" }).returning({ id: s.magazaDepolari.id });
    const ilk = await say([[dolgu, 5], [K1, 9]], 10);
    const iki = await say([[dolgu2, 2], [K2, 10]], 20);
    const [vazo] = await urunAc(1, { barkod: K1 });
    const [tabak] = await urunAc(1, { barkod: K2 });
    // Kasanın bildiği mal transferle depoya alındı; bilmediği iki ürün doğrudan depoya mal kabulle girildi
    await mal([[dolgu, 5]], 40, { hedefDepo: ana.id });
    const fis = await malBelgesi([[vazo, 9], [tabak, 12]], 50, { depo: ana.id });
    assert.equal((await onizle([[ilk, "1. bölüm"], [iki, "2. bölüm"]])).bekleyen?.id, fis, "kasa uygulamadan toplanmaz");
    assert.equal(await kasa.uygula(fis), "uygulandi");
    await kasa.ozet();
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l);
    assert.deepEqual(o.sorular.fisler.map((x) => [x.belge, x.urun, x.adet, x.yer]), [[fis, 2, 21, "Toplama deposu 1"]]);
    await red(yaz(l), T.yanitsiz);
    const yerine = await onizle(l, { fisler: [[fis, "yerine"]] });
    assert.deepEqual([ozetle(yerine, vazo)?.[0], ozetle(yerine, tabak)?.[0], ozetle(yerine, dolgu)?.[0]], [0, 0, 0], "sayılandan çok gelen Mağaza'yı eksiye düşürmez");
    const gelen = await onizle(l, { fisler: [[fis, "gelen"]] });
    assert.deepEqual([ozetle(gelen, vazo), ozetle(gelen, tabak)], [[9, 9, 9, null], [10, 10, 10, null]], "başka mal olduğu söylenen giriş Mağaza'nın hesabına girmez");
    await topla(l, { fisler: [[fis, "yerine"]] });
    assert.deepEqual([vazo, tabak, dolgu].map((u) => [kasa.stok(null, u), kasa.stok(ana.id, u)]), [[0, 9], [0, 12], [0, 5]]);
    assert.equal((await onizle(l, { fisler: [[fis, "yerine"]] })).yazilacak, 0, "ikinci toplama bir şey değiştirmez");
  });

  test("sorulmadan toplanıp iki kez yazılan mal, soru yanıtlanıp yeniden toplanınca Mağaza'dan düşer; depo ve satış bozulmaz", async () => {
    const [K1, K2] = ["8690099001337", "8690099001344"];
    const [ana] = await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: "Toplama deposu 2" }).returning({ id: s.magazaDepolari.id });
    const [dolgu, dolgu2] = await urunAc(2, { createdAt: dk(-100) });
    const ilk = await say([[dolgu, 5], [K1, 9]], 10);
    const iki = await say([[dolgu2, 2], [K2, 10]], 20);
    const [vazo] = await urunAc(1, { barkod: K1 });
    const [tabak] = await urunAc(1, { barkod: K2 });
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    await topla(l);
    const fis = await mal([[vazo, 9], [tabak, 10]], 50, { depo: ana.id });
    assert.deepEqual([vazo, tabak].map((u) => [kasa.stok(null, u), kasa.stok(ana.id, u)]), [[9, 9], [10, 10]], "aynı mal iki yerde");
    await kasa.ozet();
    assert.equal((await onizle(l)).yanitsiz, 1);
    await topla(l, { fisler: [[fis, "yerine"]] });
    assert.deepEqual([vazo, tabak, dolgu].map((u) => [kasa.stok(null, u), kasa.stok(ana.id, u)]), [[0, 9], [0, 10], [5, 0]]);
  });

  test("depoya giren mal sonra Mağaza'ya transfer edildiyse yalnız transfer sorulur; sayımdan önce depoya giren sorulmaz", async () => {
    const K1 = "8690099001320";
    const [dolgu] = await urunAc(1, { createdAt: dk(-100) });
    const [ana] = await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: "Toplama deposu 3" }).returning({ id: s.magazaDepolari.id });
    await mal([[dolgu, 3]], 5, { depo: ana.id });
    const ilk = await say([[dolgu, 5], [K1, 9]], 10);
    const [vazo] = await urunAc(1, { barkod: K1 });
    const { id: taslak } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-90", tedarikciAdi: "Örnek Tekstil", depo: ana.id }, db);
    await erkenAc(taslak);
    await okut(taslak, [[vazo, 9]], 30, kisi.mudur);
    assert.deepEqual((await onizle([[ilk, "Ön"]])).acikMal, [{ belge: taslak, transfer: false, urun: 1, adet: 9 }], "depoya giden açık mal kabul de söylenir");
    await b.belgeyiIptalEt(kisi.mudur, taslak, "Deneme", db);
    await mal([[vazo, 9]], 40, { depo: ana.id });
    assert.equal(await kasa.stok(ana.id, vazo), 9);
    await kasa.ozet();
    assert.equal((await onizle([[ilk, "Ön"]])).sorular.fisler.length, 1);
    const { id: tr } = await b.belgeAc(kisi.mudur, SUBE, { tur: "transfer", depo: ana.id }, db);
    await erkenAc(tr);
    await okut(tr, [[vazo, 9]], 50, kisi.mudur);
    await b.belgeyiTamamla(kisi.mudur, tr, db, null, null, [vazo]);
    assert.equal(await kasa.uygula(tr), "uygulandi");
    await kasa.ozet();
    assert.deepEqual((await onizle([[ilk, "Ön"]])).sorular.fisler.map((x) => [x.belge, x.tur, x.yer]), [[tr, "transfer", undefined]]);
  });

  test("bölümü arşivlendikten sonra eklenen barkod: malı başka bölümde sayıldıysa ikinci kez eklenmez, geri alınan bölümde kesin denmez", async () => {
    const K = "8690000001009";
    const [dolgu] = await urunAc(1, { createdAt: dk(-100) });
    const [bir, iki] = [await say([[dolgu, 1], [K, 5]], 10), await say([[dolgu, 2], [K, 4]], 100)];
    const l = [[bir, "A"], [iki, "B"]] as const;
    await topla(l);
    const [A, B] = [await bolumOf("A"), await bolumOf("B")];
    // A kapandı, malı B'ye taşındı; barkod sonra eklendi ve B yeniden sayıldı
    await y.bolumArsivle(kisi.mudur, SUBE, null, A, db);
    const [vazo] = await urunAc(1, { barkod: K });
    await bolumSay([[B, [vazo, 9], [dolgu, 3]]]);
    assert.equal(kasa.stok(null, vazo), 9);
    await kasa.ozet();
    assert.deepEqual(ozetle(await onizle(l), vazo), [0, 0, 9, null]);
    await y.bolumGeriAl(kisi.mudur, SUBE, null, A, db);
    const geri = satirOf(await onizle(l), vazo);
    assert.ok(!geri || geri.fark === 0 || geri.grup !== null, JSON.stringify(geri));
  });

  test("onayda yanıtlanan belgenin, o sayımda okutulmayan ürünü de belgeden sonra sayılmıştır: rakam kesin denmez", async () => {
    const olc = async (zamaninda: boolean, karar: "degistirme" | "sifirla") => {
      const [p, q] = await urunAc(2, { createdAt: dk(-100) });
      kasa.oyna(null, p, dk(1).getTime(), 5);
      kasa.oyna(null, q, dk(1).getTime(), 6);
      const bir = await say([[p, 4]], 10);
      if (zamaninda) await mal([[p, -1], [q, -1]], 50);
      const iki = await saySirali([[q, 5, 100]], 101);
      if (!zamaninda) await yanitla(iki, await mal([[p, -1], [q, -1]], 150), false);
      await onayla(iki, karar);
      await kasa.ozet();
      const o = await onizle([[bir, "Köşe"], [iki, "Vitrin"]]);
      const r = [satirOf(o, p), satirOf(o, q)].map((x) => [x?.fark, x?.enCokFark, x?.toplam, x?.grup, x?.nedenler]);
      await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depo_bolumleri, magaza_stok_ozetleri restart identity cascade`);
      kasa.hareketler = [];
      return r;
    };
    for (const karar of ["degistirme", "sifirla"] as const) assert.deepEqual(await olc(false, karar), await olc(true, karar), karar);
  });

  test("sayılmış malın girişi: yanıt yalnız soruyu doğuran sayımın ürünlerine geçer, kasada doğru duran ürün eksilmez", async () => {
    const K = "8690000001207";
    const [vazo2, tabak] = await urunAc(2, { createdAt: dk(-100) });
    kasa.oyna(null, vazo2, dk(1).getTime(), 5);
    kasa.oyna(null, tabak, dk(1).getTime(), 3);
    // Teslimat iki sayım arasında geldi: 4 vazo sayılmamış yere, 2 adet daha önce sayılmış yere kondu; belgesi sonra tamamlandı
    const [bir, iki] = [await say([[vazo2, 5]], 10), await say([[tabak, 3], [K, 4]], 100)];
    const { id: taslak } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-88", tedarikciAdi: "Örnek Tekstil" }, db);
    await erkenAc(taslak);
    const [vazo] = await urunAc(1, { barkod: K });
    await okut(taslak, [[vazo, 4], [vazo2, 2]], 150);
    const l = [[bir, "Vitrin"], [iki, "Köşe"]] as const;
    assert.deepEqual((await onizle(l)).acikMal, [{ belge: taslak, transfer: false, urun: 1, adet: 4 }], "açık belgenin notu da aynı ürünleri söyler");
    await b.belgeyiIptalEt(kisi.mudur, taslak, "Yeniden girildi", db);
    const fis = await mal([[vazo, 4], [vazo2, 2]], 160);
    await kasa.ozet();
    const o = await onizle(l);
    assert.deepEqual(o.sorular.fisler.map((x) => [x.belge, x.urun, x.adet]), [[fis, 1, 4]]);
    const c: Cevap = { fisler: [[fis, "yerine"]] };
    const yerine = await onizle(l, c);
    assert.deepEqual([ozetle(yerine, vazo), ozetle(yerine, vazo2)], [[0, 0, 4, null], [0, 0, 7, null]]);
    await topla(l, c);
    assert.deepEqual([kasa.stok(null, vazo), kasa.stok(null, vazo2)], [4, 7]);
  });

  test("sayılmış malın girişi: soruyu doğuran sayımda burada olan mal sonraki sayımda da buradaydı, yanıt ona da geçer", async () => {
    const K = "8690000001306";
    const [tabak, dolgu] = await urunAc(2, { createdAt: dk(-100) });
    kasa.oyna(null, tabak, dk(1).getTime(), 3);
    const [bir, iki] = [await say([[dolgu, 1], [K, 4]], 10), await say([[tabak, 5]], 100)];
    const [vazo] = await urunAc(1, { barkod: K });
    // 5 tabağın 2'si bu teslimattandı: sayıldı, sonra belgesiyle bir daha eklendi
    const fis = await mal([[vazo, 4], [tabak, 2]], 150);
    await kasa.ozet();
    assert.deepEqual([kasa.stok(null, vazo), kasa.stok(null, tabak)], [4, 7]);
    const l = [[bir, "Köşe"], [iki, "Vitrin"]] as const;
    const o = await onizle(l, { fisler: [[fis, "yerine"]] });
    assert.deepEqual(o.sorular.fisler.map((x) => [x.belge, x.urun, x.adet]), [[fis, 2, 6]]);
    assert.deepEqual([ozetle(o, vazo), ozetle(o, tabak)], [[0, 0, 4, null], [-2, -2, 5, null]]);
  });

  test("uygulanmış sayımda kasanın yazmadığı ürün de stoğa girmemiştir: malı sonradan girildiyse sorulur, onaydaki yanıt geçer", async () => {
    const [p, q] = await urunAc(2, { createdAt: dk(-100) });
    kasa.oyna(null, q, dk(1).getTime(), 3);
    // Kasa ürünü sayım onaylanırken bilmiyordu, sonra öğrendi
    kasa.bilinmeyen.add(p);
    const bir = await say([[p, 4], [q, 3]], 10);
    assert.equal((await satirOku(bir, p)).kasadaYok, true);
    kasa.bilinmeyen.clear();
    const iki = await say([[q, 2]], 100);
    const fis = await mal([[p, 4]], 150);
    await kasa.ozet();
    const l = [[bir, "Köşe"], [iki, "Vitrin"]] as const;
    assert.deepEqual((await onizle(l)).sorular.fisler.map((x) => [x.belge, x.urun, x.adet]), [[fis, 1, 4]]);
    assert.deepEqual(ozetle(await onizle(l, { fisler: [[fis, "yerine"]] }), p), [0, 0, 4, null]);

    // Kasa satırı onaydan sonra yazmadı
    const [r] = await urunAc(1, { createdAt: dk(-100) });
    const uc = await saySirali([[r, 6, 200]], 201);
    await b.sayimiOnayla(kisi.mudur, uc, await bakilmisOnay(b, kisi.mudur, uc, "degistirme", db), db);
    await kasa.uygula(uc, { uygulanmayan: [[r, "urun_yok"]] });
    const gec = await mal([[r, 6]], 250);
    await kasa.ozet();
    assert.deepEqual((await onizle([[uc, "Raf"]])).sorular.fisler.map((x) => x.belge), [gec]);
  });

  test("kasanın son sayımda tanımadığı ürünün sonraki malı sorulmaz: ürün iki yanıtta da toplanmaz", async () => {
    const [p, r, q] = await urunAc(3, { createdAt: dk(-100) });
    kasa.bilinmeyen.add(p).add(r);
    const bir = await say([[r, 6], [q, 3]], 10);
    kasa.bilinmeyen.delete(r);
    const iki = await say([[p, 4], [q, 2]], 100);
    kasa.bilinmeyen.clear();
    const l = [[bir, "Köşe"], [iki, "Vitrin"]] as const;
    const yalnizP = await mal([[p, 4]], 150);
    await kasa.ozet();
    const o = await onizle(l);
    assert.deepEqual([o.sorular.fisler, o.yanitsiz, o.toplanmayan.map((x) => [x.urunId, x.neden])], [[], 0, [[p, "kasada_yok"]]]);
    for (const y of ["yerine", "gelen"] as const) assert.equal(satirOf(await onizle(l, { fisler: [[yalnizP, y]] }), p), undefined);
    // Aynı belgede toplanan ürün de varsa yalnız o sorulur ve sayılır
    const ikisi = await mal([[p, 1], [r, 2]], 160);
    await kasa.ozet();
    assert.deepEqual((await onizle(l)).sorular.fisler.map((x) => [x.belge, x.urun, x.adet]), [[ikisi, 1, 2]]);
  });

  test("yeni ürünlü teslimat: kasanın tanımadığı ürün toplanmasa da aynı belgenin sayılmış ürünü sorulur", async () => {
    const [bilinen, yeni, dolgu] = await urunAc(3, { createdAt: dk(-100) });
    kasa.oyna(null, bilinen, dk(1).getTime(), 5);
    kasa.bilinmeyen.add(yeni);
    // Teslimat 90. dakikada rafa kondu (bilinenden 5, yeniden 4), mal kabulü 150'de tamamlandı
    const bir = await say([[dolgu, 1]], 10);
    const iki = await say([[bilinen, 10], [yeni, 4]], 100);
    kasa.bilinmeyen.clear();
    const kabul = await mal([[bilinen, 5], [yeni, 4]], 150);
    await kasa.ozet();
    const l = [[bir, "Köşe"], [iki, "Vitrin"]] as const;
    const o = await onizle(l);
    assert.deepEqual([o.sorular.fisler.map((x) => [x.belge, x.urun, x.adet]), o.yanitsiz], [[[kabul, 1, 5]], 1]);
    assert.deepEqual(ozetle(await onizle(l, { fisler: [[kabul, "yerine"]] }), bilinen), [-5, -5, 10, null]);
    assert.deepEqual(ozetle(await onizle(l, { fisler: [[kabul, "gelen"]] }), bilinen), [0, 0, 15, null]);
  });

  test("yeni ürünlü teslimat tamamlanmamışsa önizlemede söylenir, kasayı bekliyorsa toplama onu bekler", async () => {
    const [bilinen, yeni, dolgu] = await urunAc(3, { createdAt: dk(-100) });
    kasa.oyna(null, bilinen, dk(1).getTime(), 5);
    kasa.bilinmeyen.add(yeni);
    const bir = await say([[dolgu, 1]], 10);
    const iki = await say([[bilinen, 10], [yeni, 4]], 100);
    kasa.bilinmeyen.clear();
    await kasa.ozet();
    const l = [[bir, "Köşe"], [iki, "Vitrin"]] as const;
    const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-7", tedarikciAdi: "Örnek Tekstil" }, db);
    await okut(id, [[bilinen, 5], [yeni, 4]], 140, kisi.mudur);
    assert.deepEqual((await onizle(l)).acikMal, [{ belge: id, transfer: false, urun: 1, adet: 5 }]);
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, [bilinen, yeni]);
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(150) }).where(eq(s.magazaStokBelgeleri.id, id));
    assert.equal((await onizle(l)).bekleyen?.id, id);
  });

  test("sayımdan önce hazırlanıp sonra tamamlanan çıkışın sayımda bulunmayan ürünü kesin değildir", async () => {
    const olc = async (bas: number, okutma: number) => {
      const [havlu, dolgu] = await urunAc(2);
      const bir = await say([[havlu, 5], [dolgu, 1]], bas + 10);
      const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "cikis", neden: "hasar", not: "Kırık" }, db);
      await erkenAc(id);
      await okut(id, [[havlu, 2]], bas + okutma, kisi.mudur);
      const iki = await say([[dolgu, 1]], bas + 100);
      await b.belgeyiTamamla(kisi.mudur, id, db, null, null, [havlu]);
      await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(bas + 150) }).where(eq(s.magazaStokBelgeleri.id, id));
      assert.equal(await kasa.uygula(id), "uygulandi");
      await kasa.ozet();
      const o = await onizle([[bir, "Ön"], [iki, "Arka"]]);
      return [ozetle(o, havlu), satirOf(o, havlu)!.nedenler, o.tekFazla];
    };
    // Mal ikinci sayımdan önce raftan alındı: Ön'deki 5'ten mi, Arka'dan mı çıktığı bilinmez (3 ya da 5)
    assert.deepEqual(await olc(0, 50), [[0, 2, 3, "tek"], ["cikis"], 2]);
    assert.deepEqual(await olc(200, 120), [[0, 0, 3, null], [], 0], "sayımdan sonra hazırlandıysa sayılandan çıkmıştır");
  });

  describe("okutulduğu an ile tamamlandığı an arasında sayım olan çıkış kesin değildir", () => {
    /** `okundu`da belgeye okutulan 2 adet; dönen işlev verilen anda tamamlar */
    const hazirla = async (urun: number, okundu: number) => {
      const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "cikis", neden: "hasar", not: "Kırık" }, db);
      await erkenAc(id);
      await okut(id, [[urun, 2]], okundu, kisi.mudur);
      return { id, tamamla: async (an: number) => {
        await b.belgeyiTamamla(kisi.mudur, id, db, null, null, [urun]);
        await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(an) }).where(eq(s.magazaStokBelgeleri.id, id));
        assert.equal(await kasa.uygula(id), "uygulandi");
      } };
    };
    /** Kasada 10, raflarda (Ön ve Arka) 10; hepsinde gerçek 8, çıkanın sayımdan sonra ayrıldığı sayılırsa 6 */
    const bas = async (o: { tanimaz?: true } = {}) => {
      const [urun, dolgu] = await urunAc(2, { createdAt: dk(-100) });
      if (o.tanimaz) kasa.bilinmeyen.add(urun);
      else kasa.oyna(null, urun, dk(1).getTime(), 10);
      return { urun, dolgu };
    };
    const arkayiSay = async (urun: number, belge: { id: number; tamamla: (an: number) => Promise<void> }, cikmisti: boolean) => {
      const { id: arka } = await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "Arka" }, db);
      const { id } = await b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "bolum", bolumler: [arka] }, db);
      await erkenAc(id);
      await okut(id, [[urun, 3, arka]], 200);
      await saatle(201, () => b.sayimiBitir(kisi.personel, id, db));
      await belge.tamamla(201.5);
      await kasa.sonuc(id);
      await bolumBelgeleriniYanitla(bs, kisi.mudur, id, db, () => !cikmisti);
      if ((await belgeOku(id)).durum === "kasada") await kasa.sonuc(id);
      await bolumOnayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
    };
    const aralik = async (l: Parameters<typeof onizle>[0], urun: number) => {
      await kasa.ozet();
      const x = satirOf(await onizle(l), urun)!;
      return [x.toplam, x.enCok, x.grup, x.nedenler.includes("cikis")];
    };
    const BEKLENEN = [6, 8, "cok", true];

    test("son sayım öbür bölümün yeniden sayımıysa", async () => {
      const { urun, dolgu } = await bas();
      const on = await say([[urun, 5], [dolgu, 1]], 10);
      const c = await hazirla(urun, 50);
      const arka = await say([[urun, 3]], 100);
      await c.tamamla(150);
      const yeniden = await say([[urun, 5], [dolgu, 1]], 200);
      assert.deepEqual(await aralik([[on, "Ön"], [arka, "Arka"], [yeniden, "Ön"]], urun), BEKLENEN);
    });

    test("bölüm sayımında sonra çıktı ya da sayılmayan yerdeydi dendiyse", async () => {
      const { urun, dolgu } = await bas();
      const c = await hazirla(urun, 5);
      const on = await say([[urun, 5], [dolgu, 1]], 10);
      const kose = await say([[dolgu, 1]], 60);
      await arkayiSay(urun, c, false);
      assert.deepEqual(await aralik([[on, "Ön"], [kose, "Köşe"]], urun), BEKLENEN);
    });

    test("bölüm sayımında ya da tam sayımda çoktan çıkmıştı dendiyse, daha eski sayımlar için", async () => {
      const { urun, dolgu } = await bas();
      const c = await hazirla(urun, 5);
      const on = await say([[urun, 5], [dolgu, 1]], 10);
      const arka = await say([[urun, 3]], 60);
      await arkayiSay(urun, c, true);
      assert.deepEqual(await aralik([[on, "Ön"], [arka, "Arka"]], urun), BEKLENEN);

      const iki = await bas();
      const d = await hazirla(iki.urun, 5);
      const on2 = await say([[iki.urun, 5], [iki.dolgu, 1]], 10);
      const arka2 = await say([[iki.urun, 3]], 60);
      const uc = await saySirali([[iki.urun, 3, 200]], 201);
      await d.tamamla(201.5);
      await yanitla(uc, d.id, false);
      await onayla(uc);
      assert.deepEqual(await aralik([[on2, "Ön"], [arka2, "Arka"], [uc, "Arka"]], iki.urun), BEKLENEN);
    });

    test("ilk sayımda kasa ürünü tanımıyorsa", async () => {
      const { urun, dolgu } = await bas({ tanimaz: true });
      const c = await hazirla(urun, 5);
      const on = await say([[urun, 5], [dolgu, 1]], 10);
      kasa.bilinmeyen.clear();
      const arka = await say([[urun, 3], [dolgu, 1]], 60);
      await c.tamamla(150);
      assert.deepEqual(await aralik([[on, "Ön"], [arka, "Arka"]], urun), BEKLENEN);
    });

    test("mal iki sayımın ortasında çıkmış olabilir, bölüm üç kez sayıldıysa da", async () => {
      // Ön 2, Arka 5; 100'de okutulan 2 adet Arka'nın rafında bekledi, 250'de alındı: gerçek 5
      const [urun, dolgu] = await urunAc(2, { createdAt: dk(-100) });
      kasa.oyna(null, urun, dk(1).getTime(), 7);
      const [on, bir] = [await say([[urun, 2], [dolgu, 1]], 10), await say([[urun, 5]], 50)];
      const c = await hazirla(urun, 100);
      const [iki, uc] = [await say([[urun, 5]], 200), await say([[urun, 3]], 300)];
      await c.tamamla(400);
      assert.deepEqual(await aralik([[on, "Ön"], [bir, "Arka"], [iki, "Arka"], [uc, "Arka"]], urun), [3, 5, "cok", true]);
    });

    test("arada yalnız bölüm sayımı varsa da: toplamadan sonraki olağan akış", async () => {
      const { urun, dolgu } = await bas();
      const [on, arka] = [await say([[urun, 5], [dolgu, 1]], 10), await say([[urun, 5]], 20)];
      const l = [[on, "Ön"], [arka, "Arka"]] as const;
      await topla(l);
      const c = await hazirla(urun, 30);
      await bolumSay([[await bolumOf("Arka"), [urun, 3]]]);
      const sonra = (Date.now() - BAS) / 60_000 + 20;
      await c.tamamla(sonra);
      assert.deepEqual(await saatle(sonra + 10, () => aralik(l, urun)), BEKLENEN);
    });

    test("her bölüm sonradan yeniden sayıldıysa rakam kesindir", async () => {
      const { urun, dolgu } = await bas();
      const on = await say([[urun, 5], [dolgu, 1]], 10);
      const c = await hazirla(urun, 50);
      const arka = await say([[urun, 3]], 100);
      await c.tamamla(150);
      const [on2, arka2] = [await say([[urun, 5], [dolgu, 1]], 200), await say([[urun, 3]], 250)];
      assert.deepEqual(await aralik([[on, "Ön"], [arka, "Arka"], [on2, "Ön"], [arka2, "Arka"]], urun), [8, 8, null, false]);
    });
  });

  test("kasada olmayan ürünün malı toplamada sorulur: 'sayılanın içinde' denirse ikinci kez eklenmez", async () => {
    const [p, q] = await urunAc(2, { createdAt: dk(-100) });
    kasa.oyna(null, q, dk(1).getTime(), 3);
    kasa.bilinmeyen.add(p);
    const bir = await saySirali([[p, 4, 10], [q, 4, 10.1]], 11);
    kasa.bilinmeyen.clear();
    const fis = await mal([[p, 4], [q, 1]], 50);
    await yanitla(bir, fis, true);
    await onayla(bir);
    const iki = await say([[p, 3], [q, 2]], 100);
    await kasa.ozet();
    assert.equal(kasa.stok(null, p), 3);
    const o = await onizle([[bir, "Köşe"], [iki, "Vitrin"]], { ayni: [[bir, iki, "ayri"]], fisler: [[fis, "yerine"]] });
    assert.deepEqual([o.yanitsiz, o.sorular.fisler.map((x) => x.urunler.map((u) => u.urunId)), ozetle(o, p)], [0, [[p]], [4, 4, 7, null]]);
  });

  test("kasada olmayan ürünün malına seçilmeyen sayımda verilen yanıt, seçilen sayımların sorusunu cevaplamaz", async () => {
    const [p, q, r] = await urunAc(3, { createdAt: dk(-100) });
    kasa.oyna(null, q, dk(1).getTime(), 3);
    kasa.oyna(null, r, dk(1).getTime(), 1);
    kasa.bilinmeyen.add(p);
    // Köşe'de 4 p; sonra gelen 5'i Raf'ta sayıldı, girişi onaydan önce tamamlandı
    const bir = await say([[p, 4], [q, 3]], 10);
    const iki = await saySirali([[p, 5, 60], [r, 2, 60.1]], 61);
    kasa.bilinmeyen.clear();
    const fis = await mal([[p, 5], [r, 1]], 70);
    await yanitla(iki, fis, true);
    await onayla(iki);
    const uc = await say([[q, 3]], 100);
    await kasa.ozet();
    assert.equal(kasa.stok(null, p), 5);
    const sonuc = async (l: Parameters<typeof onizle>[0], c: Cevap) => ozetle(await onizle(l, c), p);
    const secili = [[bir, "Köşe"], [uc, "Vitrin"]] as const;
    assert.deepEqual([await sonuc(secili, { fisler: [[fis, "gelen"]] }), await sonuc(secili, { fisler: [[fis, "yerine"]] })], [[4, 4, 9, null], [-1, -1, 4, null]]);
    // O sayım da seçilirse beşi sayılanın içindedir
    assert.deepEqual(await sonuc([[bir, "Köşe"], [iki, "Raf"], [uc, "Vitrin"]], { ayni: [[bir, iki, "ayri"]], fisler: [[fis, "yerine"]] }), [4, 4, 9, null]);
  });

  test("onayda 'çoktan çıkmıştı' denen belgenin o sayımda bulunmayan ürünü: sorulmamış gelen malla karışırsa en azı yazılır", async () => {
    const { id: depo } = await (await import("../src/server/perakende/ic-depo")).depoKaydet(kisi.mudur, SUBE, { ad: "Orta depo" }, db);
    const [p, q, r] = await urunAc(3, { createdAt: dk(-100) });
    kasa.oyna(null, q, dk(1).getTime(), 6);
    kasa.oyna(null, r, dk(1).getTime(), 5);
    const bir = await saySirali([[q, 5, 10], [r, 3, 10.1]], 11);
    // p sayımda bulunmadı: geleni sorulmaz, gideni belgenin yanıtını alır
    await mal([[p, 5]], 50);
    await yanitla(bir, await mal([[p, 2], [q, 1], [r, 2]], 60, { hedefDepo: depo }), false);
    await onayla(bir);
    await db.update(s.magazaStokBelgeleri).set({ onaylandiAt: dk(80) }).where(eq(s.magazaStokBelgeleri.id, bir));
    const iki = await say([[p, 3]], 100);
    // Onaydan sonra gelen mal yanıtla karışmaz: r'nin rakamı kesindir
    await mal([[r, 5]], 150);
    await kasa.ozet();
    const o = await onizle([[bir, "Vitrin"], [iki, "Köşe"]]);
    assert.deepEqual([ozetle(o, p)?.slice(0, 3), ozetle(o, r)], [[0, 5, 3], [0, 0, 8, null]]);
  });

  test("iptal edilen sayımda 'çoktan çıkmıştı' denen belge, iptalden sonra gelen malı kuşkulu yapmaz", async () => {
    const [p, q] = await urunAc(2, { createdAt: dk(-100) });
    kasa.oyna(null, p, dk(1).getTime(), 14);
    kasa.oyna(null, q, dk(1).getTime(), 3);
    const bir = await saySirali([[p, 10, 10]], 11);
    await yanitla(bir, await mal([[p, -4]], 50), false);
    await b.belgeyiIptalEt(kisi.mudur, bir, "Bölüm olacak", db);
    await db.update(s.magazaStokBelgeleri).set({ iptalAt: dk(80) }).where(eq(s.magazaStokBelgeleri.id, bir));
    const iki = await say([[q, 3]], 100);
    const fis = await mal([[p, 6]], 1500);
    await kasa.ozet();
    assert.equal(kasa.stok(null, p), 16);
    const l = [[bir, "Köşe"], [iki, "Vitrin"]] as const;
    const sonuc = async (c: "gelen" | "yerine") => ozetle(await onizle(l, { fisler: [[fis, c]] }), p);
    assert.deepEqual([await sonuc("gelen"), await sonuc("yerine")], [[0, 0, 16, null], [-6, -6, 10, null]]);
  });

  test("sayılmış malın girişi: malın bir kısmı sonraki sayımda bulunduysa yanıt ona da geçer, bulunmayan adet geri yazılmaz", async () => {
    const [p, q, dolgu] = await urunAc(3, { createdAt: dk(-100) });
    kasa.oyna(null, dolgu, dk(1).getTime(), 3);
    // Teslimat ilk sayımdan önce geldi: 4 p Köşe'ye, 3 q Vitrin'e. Belgesi iki sayım arasında tamamlandı, q'nun 2'si kayboldu
    const bir = await say([[p, 4], [dolgu, 3]], 10, { son: "iptal" });
    const fis = await mal([[p, 4], [q, 3]], 50);
    const iki = await say([[q, 1]], 100);
    await kasa.ozet();
    assert.deepEqual([kasa.stok(null, p), kasa.stok(null, q)], [4, 1]);
    const o = await onizle([[bir, "Köşe"], [iki, "Vitrin"]], { fisler: [[fis, "yerine"]] });
    assert.deepEqual(o.sorular.fisler.map((x) => [x.belge, x.urun, x.adet]), [[fis, 2, 7]]);
    assert.deepEqual([ozetle(o, p), ozetle(o, q)], [[0, 0, 4, null], [0, 0, 1, null]]);
  });

  test("yanıtlanan belge stoğa girmediyse yanıtı toplamaya geçmez; kasayı bekliyorsa toplanmaz", async () => {
    const olc = async (son: "geri" | "yazmadi" | "bekliyor") => {
      const [p, dolgu] = await urunAc(2, { createdAt: dk(-100) });
      kasa.oyna(null, p, dk(1).getTime(), 12);
      kasa.oyna(null, dolgu, dk(1).getTime(), 3);
      const id = await saySirali([[p, 12, 10], [dolgu, 3, 10.1]], 11);
      const cikan = await malBelgesi([[p, -5], [dolgu, -1]], 50);
      await yanitla(id, cikan, false);
      if (son === "geri") await b.belgeyiGeriCek(kisi.mudur, cikan, "Yanlış belge", db);
      if (son === "yazmadi") await kasa.uygula(cikan, { uygulanmayan: [[p, "hizmet"]] });
      await b.belgeyiIptalEt(kisi.mudur, id, "Bölüm olacak", db);
      await kasa.ozet();
      const l = [[id, `Köşe ${id}`]] as const;
      const o = await onizle(l);
      if (son === "bekliyor") {
        assert.equal(o.bekleyen?.id, cikan);
        await red(yaz(l), T.bekleyen(cikan));
        assert.equal(await kasa.uygula(cikan), "uygulandi");
        await kasa.ozet();
        const x = await onizle(l);
        assert.deepEqual([x.bekleyen, ozetle(x, p), ozetle(x, dolgu)], [null, [5, 5, 12, null], [1, 1, 3, null]]);
      } else assert.deepEqual(ozetle(o, p), [0, 0, 12, null], son);
      await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depo_bolumleri, magaza_stok_ozetleri restart identity cascade`);
      kasa.hareketler = [];
    };
    for (const son of ["geri", "yazmadi", "bekliyor"] as const) await olc(son);
  });

  test("gelen de çıkan da sayılanların dışında denirse çıkanın hangisinden olduğu bilinmez: kesin denmez, en azı yazılır", async () => {
    const [p, q] = await urunAc(2, { createdAt: dk(-100) });
    kasa.oyna(null, p, dk(1).getTime(), 2);
    kasa.oyna(null, q, dk(1).getTime(), 3);
    const [bir, iki] = [await say([[p, 2]], 10), await say([[q, 3]], 50)];
    const uc = await saySirali([[p, 2, 100]], 101);
    const [gelen, cikan] = [await mal([[p, 5]], 150), await mal([[p, -1]], 151)];
    await yanitla(uc, gelen, false);
    await yanitla(uc, cikan, false);
    await onayla(uc);
    assert.equal(kasa.stok(null, p), 7, "onaylayanın dediği: 2 + 5");
    await kasa.ozet();
    // Rafta 2 + 4: çıkan, sayılmayan raftaki yeni maldandı
    const x = satirOf(await onizle([[bir, "A"], [iki, "C"], [uc, "A"]]), p);
    assert.deepEqual([x?.fark, x?.enCokFark, x?.toplam, x?.enCok, x?.grup !== null, x?.nedenler.includes("mal")], [-1, 0, 6, 7, true, true]);
  });

  test("ürünün iki kodu ayrı dakikada okutulduysa da sayımdan sonra eklenen ürün satılmış olamaz", async () => {
    const [K1, K1b] = ["0065432109875", "065432109875"];
    const [dolgu] = await urunAc(1, { createdAt: dk(-100) });
    const id = await saySirali([[dolgu, 1, 10], [K1, 4, 10.2], [K1b, 6, 10.6]], 11);
    await onayla(id);
    const [fincan] = await urunAc(1, { barkod: K1 });
    await kasa.ozet();
    assert.deepEqual(ozetle(await onizle([[id, "Ön"]]), fincan), [10, 10, 10, null]);
  });

  test("arşivdeki ad geri alınır, barkoda benzeyen ad kabul edilmez, ad başkasının bölümüyse o bölüm sayılmış olur", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const arka = (await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "Arka oda" }, db)).id;
    await y.bolumArsivle(kisi.mudur, SUBE, null, arka, db);
    const kod = (await db.select({ barkod: s.perakendeUrunler.barkod }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, havlu)))[0].barkod!;
    const hatali = await onizle([[ilk, kod], [iki, " "]]);
    assert.deepEqual(hatali.hatalar, [[ilk, "barkod"], [iki, "bos"]]);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf([[ilk, kod], [iki, " "]]), hatali.oz, db), T.ad);
    const o = await onizle([[ilk, "ARKA ODA"], [iki, "Vitrin"]]);
    assert.deepEqual(o.geriAlinan, ["Arka oda"]);
    await topla([[ilk, "ARKA ODA"], [iki, "Vitrin"]]);
    assert.equal(await hal(havlu), "Arka oda 5, Vitrin 4 = 9");
  });

  // ---------------------------------------------------------------- Bölüm sayımıyla birlikte

  test("toplamadan sonra bölüm sayımı yalnız kendi bölümünü değiştirir; sonraki toplama onu geri almaz", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    sat(havlu, 1, 50);
    const iki = await say([[havlu, 4]], 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    await topla(l);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 8");
    const [{ id: b1 }] = (await y.depolarinBolumleri(db, SUBE, [null], "tr")).filter((x) => x.ad === "1. bölüm");
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", bolumler: [b1] }, db);
    const simdi = (Date.now() - BAS) / 60_000;
    await okut(id, [[havlu, 5, b1]], simdi);
    await b.sayimiBitir(kisi.personel, id, db);
    await kasa.sonuc(id);
    await bolumOnayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9", "ilk bölümde 5 duruyorsa satılan ikinciden, oranın sayımından önce çıkmıştır");
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: String, dil: "tr" }, db);
    assert.deepEqual(e.sayimlar.find((x) => x.id === id)!.secim, { secilir: false, neden: "bolum" });
    assert.equal((await onizle(l)).yazilacak, 0);
  });

  test("bölümlü okutulmuş tam sayım seçilmez", async () => {
    const [havlu] = await urunAc();
    const { id: arka } = await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "Arka oda" }, db);
    const x = await say([[havlu, 5]], 10, { adlar: arka });
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: String, dil: "tr" }, db);
    assert.deepEqual(e.sayimlar.map((r) => [r.id, r.secim]), [[x, { secilir: false, neden: "bolumlu" }]]);
  });

  // ---------------------------------------------------------------- İç depo

  test("depo kendi başına toplanır, Mağaza'ya dokunulmaz; bölümünde mal olan ürün toplanmaz", async () => {
    const [havlu, rafli] = await urunAc(2);
    const { id: depo } = await (await import("../src/server/perakende/ic-depo")).depoKaydet(kisi.mudur, SUBE, { ad: "Arka depo" }, db);
    const { id: raf } = await y.bolumKaydet(kisi.mudur, SUBE, depo, { ad: "Raf 1" }, db);
    const magaza = await say([[havlu, 3]], 5);
    const ilk = await say([[havlu, 5], [rafli, 1]], 10, { depo });
    const iki = await say([[havlu, 4]], 100, { depo });
    await mal([[rafli, 6]], 200, { depo, bolum: raf });
    await kasa.ozet();
    assert.deepEqual(await st.toplanabilirYerler(db, SUBE), [depo]);
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, depo, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.deepEqual(e.sayimlar.map((x) => x.id), [ilk, iki]);
    await red(onizle([[magaza, "1. bölüm"]], {}, depo), T.secilmez(magaza));
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const o = await onizle(l, {}, depo);
    assert.deepEqual(o.toplanmayan.map((x) => [x.urunId, x.neden]), [[rafli, "depo_bolumu"]]);
    assert.equal(satirOf(o, havlu)!.bugun, 4);
    await topla(l, {}, depo);
    assert.equal(await hal(havlu, depo), "1. bölüm 5, 2. bölüm 4 = 9");
    assert.equal(await hal(havlu), "bölüm yok = 3");
    assert.equal(await hal(rafli, depo), "Raf 1 6 = 7");
  });

  // ---------------------------------------------------------------- Onaylanan toplama yolda kalmaz

  /** Yerin bölümleri: ad → kimlik */
  const bolumOf = async (ad: string, yer: number | null = null) => (await y.depolarinBolumleri(db, SUBE, [yer], "tr")).find((x) => x.ad === ad)!.id;
  /** Bölüm sayımı: bugün, verilen bölümler; `l`'de olmayan bölüm boş bulunmuştur */
  const bolumSay = async (l: readonly (readonly [bolum: number, ...urunler: readonly (readonly [urun: number, adet: number])[]])[]) => {
    const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", bolumler: l.map((x) => x[0]) }, db);
    const okutma = l.flatMap(([bolum, ...x]) => x.map(([u, n]) => [u, n, bolum] as const));
    await okut(id, okutma, (Date.now() - BAS) / 60_000);
    const bos = l.filter((x) => x.length === 1).map((x) => x[0]);
    if (bos.length) {
      const { sayimBolumleri: sb } = await belgeOku(id);
      await db.update(s.magazaStokBelgeleri).set({ sayimBolumleri: { ...sb!, bolumler: sb!.bolumler.map((x) => (bos.includes(x.id) ? { ...x, durum: "bos" as const, bakildi: Date.now() } : x)) } }).where(eq(s.magazaStokBelgeleri.id, id));
    }
    await b.sayimiBitir(kisi.personel, id, db);
    await kasa.sonuc(id);
    await bolumOnayla(id);
    assert.equal(await kasa.uygula(id), "uygulandi");
    return id;
  };

  test("eski sayıma sonradan sayılmış bölüm seçilirse o sayım geçerlidir; ekran bölümün son sayımını bilir", async () => {
    const [havlu, vazo] = await urunAc(2);
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4], [vazo, 2]], 100);
    const { id: uc } = await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "3. bölüm" }, db);
    const { id: bos } = await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "Vitrin" }, db);
    const sayim = await bolumSay([[uc, [havlu, 7]]]);
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.deepEqual(e.adlar, [{ id: uc, ad: "3. bölüm", sonSayim: sayim }, { id: bos, ad: "Vitrin" }]);
    await girdiyleTopla({ secilen: [{ belge: ilk, ad: "1. bölüm" }, { belge: iki, bolum: uc }] });
    assert.equal(await hal(havlu), "1. bölüm 5, 3. bölüm 7 = 12");
    const son = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    assert.equal(son.adlar.find((x) => x.id === uc)!.sonSayim, sayim, "toplama bölümü saymaz");
  });

  test("ekran açıkken başka yer için açılan numara: önizleme listenin eskidiğini söyler", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const g = { secilen: [{ belge: ilk, ad: "1. bölüm" }, { belge: iki, ad: "3. bölüm" }] };
    assert.equal((await st.toplamaOnizle(kisi.mudur, SUBE, null, g, db)).listeEski, undefined);
    const { id: uc } = await y.bolumKaydet(kisi.mudur, SUBE, null, { ad: "3. bölüm" }, db);
    await bolumSay([[uc, [havlu, 7]]]);
    assert.equal((await st.toplamaOnizle(kisi.mudur, SUBE, null, g, db)).listeEski, true);
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    const s = bolumleriTazele({ ...ilkSecim(e, "tr"), bolumler: { [ilk]: "1. bölüm", [iki]: "3. bölüm" } }, e, "tr");
    assert.equal((await st.toplamaOnizle(kisi.mudur, SUBE, null, ekranGirdisi(s), db)).listeEski, undefined);
    await girdiyleTopla(ekranGirdisi(s));
    assert.equal(await hal(havlu), "1. bölüm 5, 3. bölüm 7, 4. bölüm 4 = 16", "sayılan hiçbir adet düşmez");
  });

  test("üç benzer sayımda \"aynı yer\" yanıtı toplamayı durdurmaz: onayda sorulmamış soru çıkmaz", async () => {
    const u = await urunAc(30);
    const iki = (l: readonly number[]) => l.map((x) => [x, 2] as const);
    const bir = await say(iki(u.slice(0, 20)), 10);
    const orta = await say(iki([...u.slice(0, 15), ...u.slice(20)]), 100);
    const son = await say(iki(u.slice(0, 20)), 200);
    const l = [[bir, "1. bölüm"], [orta, "2. bölüm"], [son, "3. bölüm"]] as const;
    assert.deepEqual((await onizle(l)).sorular.ayni.map((x) => [x.eski, x.yeni]), [[bir, son], [bir, orta], [orta, son]]);
    await topla(l, { ayni: [[bir, son, "ayni"], [bir, orta, "ayri"], [orta, son, "ayri"]] });
    assert.equal(await hal(u[0]), "2. bölüm 2, 3. bölüm 2 = 4");
    assert.equal(await hal(u[17]), "3. bölüm 2 = 2");
    assert.equal(await hal(u[25]), "2. bölüm 2 = 2");
  });

  test("aynı yer iki kez sayıldıysa, arada başka bir yer daha çok benzese de sorulur ve bir kez toplanır", async () => {
    const u = await urunAc(12);
    const giris = await say(u.map((x) => [x, 5]), 10);
    const vitrin = await say(u.map((x) => [x, 1]), 100);
    const tekrar = await say(u.slice(1).map((x) => [x, 5]), 200);
    const l = [[giris, "Giriş"], [vitrin, "Vitrin"], [tekrar, "3. bölüm"]] as const;
    const o = await onizle(l);
    assert.ok(o.sorular.ayni.some((x) => x.eski === giris && x.yeni === tekrar));
    await topla(l, { ayni: [[giris, vitrin, "ayri"], [giris, tekrar, "ayni"], [vitrin, tekrar, "ayri"]] });
    assert.equal(await hal(u[1]), "3. bölüm 5, Vitrin 1 = 6");
  });

  test("arşivlenen bölüm o andan sonra boştur: aynı sayımların ikinci toplaması malı iki kez saymaz", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const l = [[ilk, "Kasa arkası"], [iki, "Koridor"]] as const;
    await topla(l);
    // Mal Koridor'a taşındı, boşalan bölüm arşivlendi, Koridor sayıldı
    const [kasaArkasi, koridor] = [await bolumOf("Kasa arkası"), await bolumOf("Koridor")];
    await y.bolumArsivle(kisi.mudur, SUBE, null, kasaArkasi, db);
    await bolumSay([[koridor, [havlu, 9]]]);
    assert.equal(await hal(havlu), "Koridor 9 = 9");
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: String, dil: "tr" }, db);
    assert.deepEqual(e.sayimlar.slice(0, 2).map((x) => [x.isaretli, x.ad]), [[true, "Kasa arkası"], [true, "Koridor"]]);
    const o = await onizle(l);
    assert.deepEqual([satirOf(o, havlu)!.fark, o.yazilacak, o.geriAlinan], [0, 0, []], "arşivdeki bölümde mal yok: geri de alınmaz");
    await red(yaz(l), T.degismez);
    // Bölüm geri alınıp boş bulunduysa da
    await y.bolumGeriAl(kisi.mudur, SUBE, null, kasaArkasi, db);
    await bolumSay([[kasaArkasi], [koridor, [havlu, 9]]]);
    assert.deepEqual([satirOf(await onizle(l), havlu)!.fark, (await onizle(l)).yazilacak], [0, 0]);
    // Yeni bir sayım katılınca da yalnız onun malı eklenir
    const [perde] = await urunAc();
    const uc = await say([[perde, 3]], (Date.now() - BAS) / 60_000);
    await topla([...l, [uc, "Vitrin"]]);
    assert.equal(await hal(havlu), "Koridor 9 = 9");
    assert.equal(await hal(perde), "Vitrin 3 = 3");
    assert.equal((await y.depolarinBolumleri(db, SUBE, [null], "tr")).find((x) => x.id === kasaArkasi)!.arsiv, false);
  });

  test("arşivdeki, malı kalmamış bölüm başka ürün yazılırken arşivde kalır", async () => {
    const [havlu, perde] = await urunAc(2);
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    await topla([[ilk, "Kasa arkası"], [iki, "Koridor"]]);
    const kasaArkasi = await bolumOf("Kasa arkası");
    await y.bolumArsivle(kisi.mudur, SUBE, null, kasaArkasi, db);
    const uc = await say([[perde, 3]], (Date.now() - BAS) / 60_000);
    const l = [[ilk, "Kasa arkası"], [iki, "Koridor"], [uc, "Vitrin"]] as const;
    assert.deepEqual((await onizle(l)).geriAlinan, []);
    await topla(l);
    assert.equal(await hal(havlu), "Koridor 4 = 9", "arşivlenen bölümün 5'i toplamda durur, bölümü bilinmez");
    assert.equal((await y.depolarinBolumleri(db, SUBE, [null], "tr")).find((x) => x.id === kasaArkasi)!.arsiv, true);
  });

  test("yazılmayan toplamanın arşivden geri getirdiği bölüm arşive döner; o arada kullanılan dönmez", async () => {
    const { id: depo } = await (await import("../src/server/perakende/ic-depo")).depoKaydet(kisi.mudur, SUBE, { ad: "Yan depo" }, db);
    for (const yer of [null, depo]) {
      const [havlu] = await urunAc();
      const ac = async (ad: string) => (await y.bolumKaydet(kisi.mudur, SUBE, yer, { ad }, db)).id;
      const [arka, vitrin] = [await ac("Arka oda"), await ac("Vitrin")];
      for (const id of [arka, vitrin]) await y.bolumArsivle(kisi.mudur, SUBE, yer, id, db);
      const t = s.magazaDepoBolumleri;
      const arsiv = async () => (await db.select({ an: t.arsivlendiAt }).from(t).where(inArray(t.id, [arka, vitrin])).orderBy(asc(t.id))).map((x) => x.an?.getTime() ?? null);
      const bastaki = await arsiv();
      const ilk = await say([[havlu, 5]], 10, yer ? { depo: yer } : {});
      const iki = await say([[havlu, 4]], 100, yer ? { depo: yer } : {});
      const l = [[ilk, "Arka oda"], [iki, "Vitrin"]] as const;

      const iptal = await yaz(l, {}, yer);
      assert.deepEqual(await arsiv(), [null, null]);
      await b.belgeyiIptalEt(kisi.mudur, iptal, "Yanlış seçildi", db);
      assert.deepEqual(await arsiv(), bastaki, "ilk arşivlendiği anla");
      assert.equal((await gecmis()).filter((x) => x.includes(`(Sayım #${iptal} yazılmadı, bölüm yeniden arşivde)`)).length, 2);

      // Yazılacak ürünü kalmayınca kendiliğinden kapanan
      kasa.bilinmeyen.add(havlu);
      const kapanan = await yaz(l, {}, yer);
      await kasa.sonuc(kapanan);
      assert.equal((await belgeOku(kapanan)).durum, "iptal");
      assert.deepEqual(await arsiv(), bastaki);
      kasa.bilinmeyen.clear();

      // O arada Vitrin'e mal okutulup tamamlandı, kasayı bekliyor: bölüm artık kullanılıyor
      if (yer) {
        const ucuncu = await yaz(l, {}, yer);
        const { id: kabul } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-1", tedarikciAdi: "Örnek Tekstil", depo: yer }, db);
        await okut(kabul, [[havlu, 2, vitrin]], 300, kisi.mudur);
        await b.belgeyiTamamla(kisi.mudur, kabul, db, null, null, [havlu]);
        await b.belgeyiIptalEt(kisi.mudur, ucuncu, "Yanlış seçildi", db);
        assert.deepEqual(await arsiv(), [bastaki[0], null]);
        await b.belgeyiGeriCek(kisi.mudur, kabul, "Deneme", db);
        await y.bolumArsivle(kisi.mudur, SUBE, yer, vitrin, db);
        await db.update(t).set({ arsivlendiAt: new Date(bastaki[1]!) }).where(eq(t.id, vitrin));

        // Süren belgede telefon bölümü seçmiş, henüz okutmamış olabilir: bölüm elinden alınmaz
        const { id: bosKabul } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-2", tedarikciAdi: "Örnek Tekstil", depo: yer }, db);
        const dorduncu = await yaz(l, {}, yer);
        await b.belgeyiIptalEt(kisi.mudur, dorduncu, "Yanlış seçildi", db);
        assert.deepEqual(await arsiv(), [null, null]);
        await b.belgeyiIptalEt(kisi.mudur, bosKabul, "Deneme", db);
      }

      // Yeniden toplanınca bölümler yine geri gelir ve mal yerini bulur
      await topla(l, {}, yer);
      assert.deepEqual(await arsiv(), [null, null]);
      assert.equal(await hal(havlu, yer ?? undefined), "Arka oda 5, Vitrin 4 = 9");
    }
  });

  test("eskiden ayrı açılmış \"Alti\" ve \"Altı\": her sayım kendi bölümüne yazılır, biri arşivde olsa da", async () => {
    const [havlu] = await urunAc();
    // Bugün iki ad aynı sayılır ve ikincisi açılmaz; eski kayıtlarda ikisi de durur
    const t = s.magazaDepoBolumleri;
    const [alti, altı] = (await db.insert(t).values([{ branchId: SUBE, ad: "Alti", arsivlendiAt: dk(1) }, { branchId: SUBE, ad: "Altı" }]).returning({ id: t.id })).map((x) => x.id);
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const g = { secilen: [{ belge: ilk, bolum: alti }, { belge: iki, bolum: altı }], ayni: [], fisler: [], secilmeyen: [] };
    await girdiyleTopla(g);
    assert.equal(await hal(havlu), "Altı 4, Alti 5 = 9");
    // Ekran önceki toplamanın bölümlerini hazır getirir: yine ayrı iki yer
    await y.bolumArsivle(kisi.mudur, SUBE, null, alti, db);
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: String, dil: "tr" }, db);
    assert.deepEqual(ilkSecim(e, "tr").bolumler, { [ilk]: alti, [iki]: altı });
  });

  test("depo: kasa yanıtlamadan gelen mal toplamayı durdurmaz, kendi bölümüne eklenir", async () => {
    const [havlu, bardak] = await urunAc(2);
    const { id: depo } = await (await import("../src/server/perakende/ic-depo")).depoKaydet(kisi.mudur, SUBE, { ad: "Üst depo" }, db);
    const ilk = await say([[havlu, 5], [bardak, 3]], 10, { depo });
    const iki = await say([[havlu, 4]], 100, { depo });
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const id = await yaz(l, {}, depo);
    const birinci = await bolumOf("1. bölüm", depo);
    // Mal kabul "Stoğu topla"dan sonra tamamlandı, kasanın haberi toplamanın yanıtından önce geldi
    const { id: giris } = await b.belgeAc(kisi.mudur, SUBE, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: `F-${++sira}`, tedarikciAdi: "Örnek Tekstil", depo }, db);
    await okut(giris, [[havlu, 1, birinci]], (Date.now() - BAS) / 60_000, kisi.mudur);
    await b.belgeyiTamamla(kisi.mudur, giris, db, null, null, [havlu]);
    assert.equal(await kasa.uygula(giris), "uygulandi");
    await kasa.sonuc(id);
    assert.equal((await belgeOku(id)).durum, "onaylandi", JSON.stringify((await belgeOku(id)).sayimBolumleri?.onay));
    assert.equal(await kasa.uygula(id), "uygulandi");
    assert.equal(await hal(havlu, depo), "1. bölüm 6, 2. bölüm 4 = 10");
    assert.equal(await hal(bardak, depo), "1. bölüm 3 = 3");
  });

  test("depo: çıkan mal ikinci toplamayla bölümlere geri gelmez", async () => {
    const [havlu, perde] = await urunAc(2);
    const { id: depo } = await (await import("../src/server/perakende/ic-depo")).depoKaydet(kisi.mudur, SUBE, { ad: "Çıkışlı depo" }, db);
    const ilk = await say([[havlu, 5]], 10, { depo });
    const iki = await say([[havlu, 4]], 100, { depo });
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    await topla(l, {}, depo);
    const [b1, b2] = [await bolumOf("1. bölüm", depo), await bolumOf("2. bölüm", depo)];
    const simdi = () => (Date.now() - BAS) / 60_000;
    await mal([[havlu, 3]], simdi(), { depo, bolum: b1 });
    await mal([[havlu, -8]], simdi(), { depo, bolum: b1 });
    await mal([[havlu, -4]], simdi(), { depo, bolum: b2 });
    assert.equal(await hal(havlu, depo), "bölüm yok = 0");
    const uc = await say([[perde, 2]], simdi(), { depo });
    const o = await onizle([...l, [uc, "3. bölüm"]], {}, depo);
    assert.deepEqual(o.toplanmayan.map((x) => [x.urunId, x.neden]), [[havlu, "depo_bolumu"]]);
    await topla([...l, [uc, "3. bölüm"]], {}, depo);
    assert.equal(await hal(havlu, depo), "bölüm yok = 0");
    assert.equal(await hal(perde, depo), "3. bölüm 2 = 2");
  });

  test("stoğu eksi kalan ürün yazılacak sayılmaz; yalnız o kaldıysa toplanmaz", async () => {
    const [bardak, havlu] = await urunAc(2);
    const ilk = await say([[bardak, 1], [havlu, 5]], 10);
    const iki = await say([[bardak, 2], [havlu, 4]], 100);
    sat(bardak, 7, 150);
    await kasa.ozet();
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const ayri = { ayni: [[ilk, iki, "ayri"]] } satisfies Cevap;
    const o = await onizle(l, ayri);
    assert.deepEqual([o.yazilacak, o.toplanmayan.map((x) => [x.urunId, x.neden])], [1, [[bardak, "eksi"]]]);
    await topla(l, ayri);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
    await kasa.ozet();
    const iki2 = await onizle(l, ayri);
    assert.deepEqual([iki2.yazilacak, iki2.toplanmayan.map((x) => x.neden)], [0, ["eksi"]]);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l, ayri), iki2.oz, db), T.degismez);
    // Farkı 0 olan ürün de eksideyse yazılmaz
    const [tas] = await urunAc();
    const uc = await say([[tas, 2]], 200);
    sat(tas, 4, 250);
    await kasa.ozet();
    const u = await onizle([[uc, "3. bölüm"]]);
    assert.deepEqual([u.yazilacak, u.toplanmayan.map((x) => [x.urunId, x.neden])], [0, [[tas, "eksi"]]]);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf([[uc, "3. bölüm"]]), u.oz, db), T.degismez);
  });

  test("geri çekilen toplamayı kasa önceden uygulamışsa ve yenisi yapıldıysa söylenir; yeniden toplanınca düzelir", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const gec = async () => (await st.gecUygulananToplamalar(db, SUBE)).map((x) => [x.id, x.yer]);
    const geri = await yaz(l);
    await kasa.sonuc(geri);
    const haber = (await kasa.uygula(geri, { bildir: false })) as () => Promise<unknown>;
    await b.belgeyiGeriCek(kisi.mudur, geri, "Yanlış", db);
    const yeni = await topla(l);
    assert.deepEqual(await gec(), []);
    await haber();
    assert.equal(kasa.stok(null, havlu), 14, "kasa ikisini de uyguladı");
    assert.deepEqual(await gec(), [[geri, null]]);
    const e = await st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: String, dil: "tr" }, db);
    assert.equal(e.gec, geri);
    for (const id of [geri, yeni]) assert.equal((await b.sayimSonrasi(kisi.mudur, id, SUBE, db)).yetkili!.toplama!.gec, geri);
    assert.ok((await gecmis()).some((x) => x.includes("Geri çekme geç kaldı") && x.includes("yeniden toplayın")), (await gecmis()).at(-1));
    assert.equal(satirOf(await onizle(l), havlu)!.fark, -5);
    await topla(l);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
    assert.deepEqual(await gec(), []);
  });

  test("iptal edilen toplamanın adları, seçimi ve yanıtları geri gelir: ikinci bir bölüm takımı açılmaz", async () => {
    const [havlu, bardak] = await urunAc(2);
    const ilk = await say([[havlu, 5], [bardak, 2]], 10);
    const iki = await say([[havlu, 4], [bardak, 1]], 100);
    const uc = await say([[havlu, 1]], 200);
    const ekran = () => st.toplamaEkrani(kisi.mudur, SUBE, null, { ad: (n) => `${n}. bölüm`, dil: "tr" }, db);
    const l = [[ilk, "Giriş"], [iki, "2. bölüm"]] as const;
    const id = await yaz(l, { ayni: [[ilk, iki, "ayri"]], secilmeyen: [[uc, "yoksay"]] });
    await b.belgeyiIptalEt(kisi.mudur, id, "Bölüm adları yanlış", db);
    const e = await ekran();
    assert.deepEqual([e.onceki, e.oncekiYazilmadi], [id, true]);
    assert.deepEqual(e.sayimlar.filter((x) => x.secim.secilir).map((x) => [x.id, x.isaretli, x.ad]), [[ilk, true, "Giriş"], [iki, true, "2. bölüm"], [uc, false, "3. bölüm"]]);
    assert.deepEqual(e.baslangic, { ayni: [[ilk, iki, "ayri"]], fisler: [], secilmeyen: [[uc, "yoksay"]] });
    await girdiyleTopla(ekranGirdisi(ilkSecim(e, "tr")));
    assert.equal(await hal(havlu), "2. bölüm 4, Giriş 5 = 9");
    assert.deepEqual((await y.depolarinBolumleri(db, SUBE, [null], "tr")).map((x) => x.ad).sort(), ["2. bölüm", "Giriş"]);
    const son = await ekran();
    assert.deepEqual([son.oncekiYazilmadi, son.sayimlar.find((x) => x.id === uc)!.isaretli], [undefined, false]);
  });

  test("yazılacak ürünü kalmayan toplama kendiliğinden kapanır, yeni sayımı durdurmaz", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const iki = await say([[havlu, 4]], 100);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    kasa.bilinmeyen.add(havlu);
    const id = await yaz(l);
    await kasa.sonuc(id);
    const d = await belgeOku(id);
    assert.deepEqual([d.durum, d.sayimBolumleri!.onay!.engel, d.sayimBolumleri!.onay!.kapandi, d.iptalEdenId], ["iptal", "kasada_yok", true, null]);
    assert.deepEqual((await b.sayimSonrasi(kisi.mudur, id, SUBE, db)).yetkili!.toplama, { sayimlar: [{ id: ilk, bolum: "1. bölüm" }, { id: iki, bolum: "2. bölüm" }], engel: "kasada_yok", kapandi: true });
    assert.ok((await gecmis()).at(-1)!.startsWith(`AsilPOS: Sayımların toplaması kapandı: Sayım #${id}: `), (await gecmis()).at(-1));
    kasa.bilinmeyen.clear();
    await topla(l);
    assert.equal(await hal(havlu), "1. bölüm 5, 2. bölüm 4 = 9");
  });

  // ---------------------------------------------------------------- Kapılar

  test("yalnız yetkili, yalnız kendi şubesi", async () => {
    const [havlu] = await urunAc();
    const ilk = await say([[havlu, 5]], 10);
    const l = [[ilk, "1. bölüm"]] as const;
    await assert.rejects(onizle(l, {}, null, kisi.personel));
    await assert.rejects(st.toplamaEkrani(kisi.personel, SUBE, null, { ad: String, dil: "tr" }, db));
    await assert.rejects(st.toplamayiYaz(kisi.personel, SUBE, null, girdiOf(l), "0".repeat(64), db));
    await assert.rejects(st.toplamaOnizle({ ...kisi.mudur, branchId: "mombasa" }, SUBE, null, girdiOf(l), db));
    await red(st.toplamaOnizle(kisi.mudur, SUBE, null, { secilen: [{ belge: "x" }] }, db), magazaHata.tr.belge.bilgiGecersiz);
    await red(st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), "özet değil", db), T.degisti);
    await red(st.toplamaOnizle(kisi.mudur, SUBE, null, { secilen: [] }, db), T.bos);
  });

  // ---------------------------------------------------------------- Büyük sayım ve rastgele mağaza

  test("12.000 satırdan çoksa önce stoğu değişenler yazılır, kalanı ikinci toplama yazar", async () => {
    const N = 6100;
    const urunler: number[] = [];
    for (let i = 0; i < 2 * N; i += 2000) urunler.push(...(await urunAc(Math.min(2000, 2 * N - i))));
    const [ortak] = await urunAc();
    const ilk = await say([[ortak, 1]], 10);
    const iki = await say([[ortak, 1]], 100, { sifirla: true });
    // Okutma yolundan geçmek dakikalar sürerdi: satırlar kasanın yazdığı haliyle doğrudan
    await db.execute(sql`
      insert into magaza_stok_belge_satirlari (belge_id, urun_id, sayilan, ilk_okutma, son_okutma, sayilmadi, kasada_yok, beklenen, fark, hareket_gordu)
      select ${ilk}::int, u, 2, ${dk(10).toISOString()}::timestamptz, ${dk(10).toISOString()}::timestamptz, false, false, 0, 2, false from unnest(${`{${urunler.join(",")}}`}::int[]) u
      union all select ${iki}::int, u, 0, null, null, true, false, 2, -2, false from unnest(${`{${urunler.join(",")}}`}::int[]) u`);
    for (const u of urunler) kasa.oyna(null, u, dk(10).getTime(), 0);
    const l = [[ilk, "1. bölüm"], [iki, "2. bölüm"]] as const;
    const bas = performance.now();
    const o = await onizle(l);
    const sure = Math.round(performance.now() - bas);
    assert.equal(o.yazilacak, 12_000);
    assert.equal(o.kalan, 2 * N + 1 - 12_000);
    assert.ok(o.satirlar.length < 3000 && o.kisaldi === 2 * N + 1 - o.satirlar.length, "ekrana hepsi gitmez");
    const id = (await st.toplamayiYaz(kisi.mudur, SUBE, null, girdiOf(l), o.oz, db)).id;
    const yazilan = Math.round(performance.now() - bas);
    await kasa.sonuc(id);
    assert.equal((await belgeOku(id)).durum, "onaylandi", JSON.stringify((await belgeOku(id)).sayimBolumleri?.onay));
    console.log(`# 12.000 satır: önizleme ${sure} ms, yazım ${yazilan - sure} ms, yanıt ve onay ${Math.round(performance.now() - bas) - yazilan} ms`);
    await kasa.uygula(id);
    assert.equal((await belgeOku(id)).sayimBolumleri!.sigmayan, 2 * N + 1 - 12_000);
    await topla(l);
    assert.equal((await onizle(l)).yazilacak, 0);
    assert.equal(kasa.stok(null, urunler[0]), 2);
    assert.equal(kasa.stok(null, urunler.at(-1)!), 2);
  });

  test("rastgele mağaza: yazılan gerçek maldan çok olmaz, kesin denen tam tutar; sakin bir tur her şeyi düzeltir", async () => {
    let tohum = 20261227;
    const rast = (n: number) => ((tohum = (tohum * 1103515245 + 12345) % 2147483648), tohum % n);
    const urunler = await urunAc(60);
    const BOLUM = 3;
    /** Rafta gerçekten duran: ürün → bölüm → adet */
    const raf = new Map(urunler.map((u) => [u, Array.from({ length: BOLUM }, () => (rast(3) ? rast(7) : 0))]));
    const satis = (an: number) => {
      for (const u of urunler) {
        const r = raf.get(u)!;
        const i = rast(BOLUM);
        if (rast(3) || !r[i]) continue;
        const n = 1 + rast(Math.min(2, r[i]));
        r[i] -= n;
        sat(u, n, an);
      }
    };
    const l: [number, string][] = [];
    for (let i = 0; i < BOLUM; i++) {
      satis(100 * i + 50);
      const bulunan = urunler.flatMap((u): [number, number][] => (raf.get(u)![i] ? [[u, raf.get(u)![i]]] : []));
      l.push([await say(bulunan, 100 * i + 80, i === 1 ? { sifirla: true } : {}), `${i + 1}. bölüm`]);
    }
    satis(500);
    // Bölümlerin çoğu ürünü ortak: ekran sorar, ayrı bölümler
    const c: Cevap = { ayni: (await onizle(l)).sorular.ayni.map((x) => [x.eski, x.yeni, "ayri"]) };
    const o = await onizle(l, c);
    const gercek = (u: number) => raf.get(u)!.reduce((a, n) => a + n, 0);
    const once = new Map(urunler.map((u) => [u, kasa.stok(null, u)]));
    await topla(l, c);
    let belirsiz = 0;
    for (const u of urunler) {
      const r = satirOf(o, u);
      if (!r) continue;
      assert.ok(kasa.stok(null, u) <= gercek(u), `${u}: yazılan ${kasa.stok(null, u)}, rafta ${gercek(u)}`);
      if (r.grup === null) assert.equal(kasa.stok(null, u), gercek(u), `${u}: kesin denen ürün tutmuyor`);
      else {
        belirsiz++;
        assert.ok(once.get(u)! + r.enCokFark >= gercek(u), `${u}: en çok denen adet gerçekten az`);
      }
    }
    assert.ok(belirsiz > 3 && belirsiz < 40, `${belirsiz} ürün belirsiz`);
    assert.equal((await onizle(l, c)).yazilacak, 0);
    // Satış yokken üç bölüm birer kez sayılır
    const bolumler = (await y.depolarinBolumleri(db, SUBE, [null], "tr")).map((x) => x.id);
    for (const [i, bolum] of bolumler.entries()) {
      const { id } = await b.belgeAc(kisi.personel, SUBE, { tur: "sayim", kapsam: "bolum", bolumler: [bolum] }, db);
      const bulunan = urunler.flatMap((u): [number, number, number][] => (raf.get(u)![i] ? [[u, raf.get(u)![i], bolum]] : []));
      await okut(id, bulunan, (Date.now() - BAS) / 60_000);
      await b.sayimiBitir(kisi.personel, id, db);
      await kasa.sonuc(id);
      await bolumOnayla(id);
      assert.equal(await kasa.uygula(id), "uygulandi");
    }
    for (const u of urunler) assert.equal(kasa.stok(null, u), gercek(u), `${u}: sakin turdan sonra`);
  });
});
