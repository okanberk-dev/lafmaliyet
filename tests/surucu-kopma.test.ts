// Bağlantı işin ortasında koparsa ya da sunucu tek söz söylemeden kapatırsa (arkası kapalı geçit) hiçbir iş asılı kalmaz:
// sorgu, işlem, reserve(), sağlık ucu, migration, canlı derleme ve günlük yedek sınırlı sürede hatayla biter; istemci durmadan
// yeniden bağlanmaz, hiçbir yazım ikinci kez gönderilmez, havuz sunucu dönünce çalışır. Kusur postgres.js 3.4.9'un içindedir,
// düzeltmesi scripts/surucu-yamasi.mjs (docs/DEPLOY.md § 3): bu dosya düzeltilmemiş sürücüyle düşer. Ağa ve gerçek
// veritabanına çıkılmaz (tests/helpers/sahte-postgres.ts); gerçek Postgres'le: tests/veritabani-baglanti-db.test.ts.
// Çalıştırma: npx tsx --test tests/surucu-kopma.test.ts

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { sql } from "drizzle-orm";
import postgres from "postgres";

import { createDb, type DB } from "../src/server/db";
import { connectionErrorCode } from "../src/server/db/retry";
import * as s from "../src/server/db/schema";

import { sahtePostgres, type Ret, type SahtePostgres } from "./helpers/sahte-postgres";

const KOTA: Ret = { kod: "53000", ileti: "exceeded the compute time quota", onem: "ERROR" };
/** Sözsüz kapanan sunucuda ilk işin en uzun bekleyişi: sürücünün 5 saniyesi, retry.ts'in bir yeniden denemesi ve pay */
const SOZSUZ_SINIR = 8_000;

const bekle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Koşul gerçekleşene kadar bekler; gerçekleşmezse test düşer */
async function olana(kosul: () => boolean, ms = 5_000): Promise<void> {
  for (const son = performance.now() + ms; !kosul(); await bekle(5)) assert.ok(performance.now() < son, `${ms} ms içinde olmadı: ${String(kosul)}`);
}
/** İşin hatası (kodu, süresi); süresinde bitmeyen ya da hatasız biten iş testi düşürür */
async function hatasi(ad: string, ms: number, is: PromiseLike<unknown>): Promise<{ e: unknown; kod: string | undefined; ms: number }> {
  const t = performance.now();
  let zaman: ReturnType<typeof setTimeout> | undefined;
  try {
    const sonuc = await Promise.race([
      Promise.resolve(is).then(() => ({ bitti: true as const, e: null }), (e: unknown) => ({ bitti: false as const, e })),
      new Promise<null>((r) => (zaman = setTimeout(() => r(null), ms))),
    ]);
    if (!sonuc) return assert.fail(`${ad}: ${ms} ms içinde bitmedi (asılı)`);
    if (sonuc.bitti) return assert.fail(`${ad}: hata beklenirdi`);
    const { e } = sonuc;
    return { e, kod: (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code, ms: performance.now() - t };
  } finally {
    clearTimeout(zaman);
  }
}
/** İşin sonucu; süresinde bitmezse test düşer */
async function sonucu<T>(ad: string, ms: number, is: PromiseLike<T>): Promise<T> {
  let zaman: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve(is), new Promise<never>((_, x) => (zaman = setTimeout(() => x(new Error(`${ad}: ${ms} ms içinde bitmedi (asılı)`)), ms)))]);
  } finally {
    clearTimeout(zaman);
  }
}

describe("işin ortasında kopan ve sözsüz kapanan bağlantı", () => {
  let pg: SahtePostgres;
  const havuzlar: DB[] = [];
  const yakalanmamis: unknown[] = [];
  const yakala = (e: unknown) => void yakalanmamis.push(e);
  const eskiUyari = console.warn;
  const havuz = (max = 5) => {
    const db = createDb(pg.url, max);
    havuzlar.push(db);
    return db;
  };
  /** Sunucuya ulaşan sorgularda bu işaretin geçtiği yerler */
  const ulasan = (isaret: string) => pg.sorgular().filter((q) => q.includes(isaret)).length;

  before(() => {
    process.on("unhandledRejection", yakala);
    process.on("uncaughtException", yakala);
    console.warn = () => {};
  });
  after(() => {
    process.off("unhandledRejection", yakala);
    process.off("uncaughtException", yakala);
    console.warn = eskiUyari;
  });
  // Her testin kendi sunucusu: kapanınca, durmadan yeniden bağlanan (düzeltilmemiş) bir istemci de reddedilip durur
  const kur = async () => void (pg = await sahtePostgres(KOTA));
  afterEach(async () => {
    await pg.kapat();
    for (const db of havuzlar.splice(0)) await sonucu("havuz kapanır", 3_000, db.$client.end({ timeout: 0 }));
    await bekle(20);
    assert.deepEqual(yakalanmamis.splice(0).map(String), [], "yakalanmamış hata yok");
  });

  for (const rst of [false, true]) {
    test(`sorgu, yazım ve işlem sürerken kopar (${rst ? "RST" : "FIN"}), sunucu sonra reddeder: hepsi hemen düşer, yazım bir kez gönderilir`, async () => {
      await kur();
      pg.sessiz();
      const db = havuz(3);
      const isler = {
        okuma: db.execute(sql`select 'okuma-1'`).then((x) => x),
        yazim: db.insert(s.integrationState).values({ key: "yazim-1", value: "v" }).then((x) => x),
        islem: db.transaction(async (tx) => tx.execute(sql`insert into t values ('islem-1')`)),
        sirada: db.execute(sql`insert into t values ('sirada-1')`).then((x) => x),
      };
      await olana(() => pg.yanitsiz() >= 3);
      const once = pg.baglanti();
      pg.kesReddet(KOTA, rst);
      const sonuc = Object.fromEntries(await Promise.all(Object.entries(isler).map(async ([ad, is]) => [ad, await hatasi(ad, 3_000, is)] as const)));
      // Okuma bir kez yeniden denenir (retry.ts) ve sunucunun asıl nedenini alır; gönderilmiş yazımın ve işlemin nedeni
      // kopmadır; sırada bekleyen yazım hiç gönderilmedi, yeni bağlantıda reddedilir
      assert.equal(sonuc.okuma.kod, KOTA.kod);
      assert.equal(sonuc.sirada.kod, KOTA.kod);
      for (const ad of ["yazim", "islem"]) assert.ok(connectionErrorCode(sonuc[ad].e), `${ad}: ${sonuc[ad].kod}`);
      assert.ok(pg.baglanti() - once <= 6, `${pg.baglanti() - once} yeni bağlantı`);
      assert.deepEqual([ulasan("integration_state"), ulasan("islem-1"), ulasan("sirada-1")], [1, 1, 0], "hiçbir yazım ikinci kez gönderilmez");
      assert.deepEqual(pg.sorgular().filter((q) => /^(rollback|commit)/i.test(q)), [], "ölü işlemin ROLLBACK'i başka bağlantıya gitmez");
      // Sonraki işler sunucunun reddini hemen alır, açılınca aynı havuz çalışır
      const t = performance.now();
      for (let i = 0; i < 5; i++) assert.equal((await hatasi("sonraki okuma", 3_000, db.execute(sql`select 1`))).kod, KOTA.kod);
      assert.ok(performance.now() - t < 1_000);
      pg.kabul();
      await sonucu("açılınca okuma", 3_000, db.execute(sql`select 1`));
      await sonucu("açılınca işlem", 3_000, db.transaction(async (tx) => tx.execute(sql`insert into t values ('islem-2')`)));
      assert.equal(ulasan("islem-2"), 1);
    });
  }

  test("sunucu tek söz söylemeden kapatıyor: iş 5 saniye bekler, sonra düşer; o kesintide sonraki işler beklemez; açılınca çalışır", async () => {
    await kur();
    pg.sozsuz();
    const db = havuz();
    const ciplak = db.$client;
    const [okuma, yazim, islem, ayrilan, ciplakIslem] = await Promise.all([
      hatasi("okuma", SOZSUZ_SINIR, db.execute(sql`select 1`)),
      hatasi("yazım", SOZSUZ_SINIR, db.execute(sql`insert into t values ('soguk-1')`)),
      hatasi("işlem", SOZSUZ_SINIR, db.transaction(async (tx) => tx.execute(sql`insert into t values ('soguk-2')`))),
      hatasi("reserve", SOZSUZ_SINIR, ciplak.reserve()),
      hatasi("begin", SOZSUZ_SINIR, ciplak.begin(async (tx) => tx`select 1`)),
    ]);
    for (const [ad, r] of Object.entries({ okuma, yazim, islem, ayrilan, ciplakIslem })) {
      assert.equal(r.kod, "CONNECTION_CLOSED", ad);
      assert.ok(r.ms > 4_000, `${ad}: ${Math.round(r.ms)} ms; kısa kesintide hemen düşmez`);
    }
    assert.ok(pg.baglanti() < 5 * 60, `${pg.baglanti()} bağlantı: denemeler arasında beklenir`);
    const once = pg.baglanti();
    const sonraki = await hatasi("sonraki okuma", 1_500, db.execute(sql`select 1`));
    assert.equal(sonraki.kod, "CONNECTION_CLOSED");
    assert.ok(pg.baglanti() - once <= 2, "aynı kesintide yeniden beklenmez");
    pg.kabul();
    await sonucu("açılınca okuma", 3_000, db.execute(sql`select 1`));
    const conn = await sonucu("açılınca reserve", 3_000, ciplak.reserve());
    await sonucu("ayrılan bağlantı", 3_000, conn.unsafe("select 1"));
    conn.release();
    assert.deepEqual([ulasan("soguk-1"), ulasan("soguk-2")], [0, 0], "düşen yazım sonradan gönderilmez");
    // Açılan bağlantı saymayı sıfırlar: ilk kesintiden 5 saniyeden uzun süre sonraki kısa kesinti de beklenir
    pg.sozsuz();
    pg.kes();
    await bekle(20);
    const ikinci = db.execute(sql`insert into t values ('ikinci-kesinti')`).then((x) => x);
    ikinci.catch(() => {});
    await bekle(300);
    pg.kabul();
    await sonucu("ikinci kesinti", 3_000, ikinci);
    assert.equal(ulasan("ikinci-kesinti"), 1);
  });

  test("arada hiç bağlantı açılmadan biten kesinti sonrakine sayılmaz: yarım dakika sonraki kısa kesinti baştan 5 saniye beklenir", async () => {
    await kur();
    pg.sozsuz();
    const db = havuz();
    await hatasi("ilk kesinti", SOZSUZ_SINIR, db.execute(sql`insert into t values ('ilk')`));
    // Kesinti sürerken seyrek gelen iş de baştan beklemez (saat ileri alınır: 20 saniye sonra)
    const asil = performance.now.bind(performance);
    let ileri = 20_000;
    const saat = mock.method(performance, "now", () => asil() + ileri);
    try {
      const seyrek = asil();
      await hatasi("aynı kesintide seyrek iş", 1_500, db.execute(sql`insert into t values ('seyrek')`));
      assert.ok(asil() - seyrek < 1_000, "beklemeden düşer");
      ileri += 31_000;
      const is = db.execute(sql`insert into t values ('yeni-kesinti')`).then((x) => x);
      is.catch(() => {});
      await bekle(300);
      pg.kabul();
      await sonucu("yeni kısa kesinti", 3_000, is);
      assert.equal(ulasan("yeni-kesinti"), 1);
    } finally {
      saat.mock.restore();
    }
  });

  test("kısa sözsüz kesinti kullanıcıya hata olmaz: 0,8 saniyede dönen sunucuda bütün işler geçer, yazım bir kez gider", async () => {
    await kur();
    pg.kabul();
    const db = havuz(2);
    await db.execute(sql`select 1`);
    pg.sozsuz();
    pg.kes();
    await bekle(20);
    const isler = [db.execute(sql`select 1`), db.execute(sql`insert into t values ('kisa-1')`), db.transaction(async (tx) => tx.execute(sql`insert into t values ('kisa-2')`)), db.$client.reserve().then((c) => c.release())];
    const hepsi = Promise.all(isler);
    await bekle(800);
    pg.kabul();
    await sonucu("bütün işler", 3_000, hepsi);
    assert.deepEqual([ulasan("kisa-1"), ulasan("kisa-2")], [1, 1]);
  });

  test("ayrılmış bağlantı (reserve) boştayken kopar: sahibinin sonraki sorgusu düşer, başkasının işlemine karışmaz; release() havuzu bozmaz", async () => {
    await kur();
    pg.kabul();
    const db = havuz(1);
    const conn = await db.$client.reserve();
    await conn.unsafe("select 1");
    pg.kes();
    await bekle(30);
    // Tek yuva şimdi bir işlemin: eski sahibinin sorgusu onun içine düşmemeli
    let bitir!: () => void;
    const acik = new Promise<void>((r) => (bitir = r));
    const islem = db.transaction(async (tx) => {
      await tx.execute(sql`insert into t values ('islem-3')`);
      await acik;
    });
    await olana(() => ulasan("islem-3") > 0);
    const gec = await hatasi("eski sahibin sorgusu", 1_000, conn.unsafe("insert into t values ('eski-sahip')"));
    assert.equal(gec.kod, "CONNECTION_CLOSED");
    conn.release();
    bitir();
    await sonucu("işlem", 2_000, islem);
    assert.equal(ulasan("eski-sahip"), 0);
    await sonucu("sonraki okuma", 2_000, db.execute(sql`select 1`));
    // Sorgusu uçuştayken kopan sahibin sıradaki sorguları da düşer
    const conn2 = await sonucu("ikinci reserve", 2_000, db.$client.reserve());
    pg.sessiz();
    const once = pg.yanitsiz();
    // Parametreli ilk sorgu tanımını beklerken ikincisi sahibinin kendi sırasındadır
    const ikisi = [conn2.unsafe("select $1::text", ["a"]), conn2.unsafe("select 'b'")].map((q, i) => hatasi(`ayrılmış ${i}`, 2_000, q));
    await olana(() => pg.yanitsiz() > once);
    pg.kes();
    for (const r of await Promise.all(ikisi)) assert.equal(r.kod, "CONNECTION_CLOSED");
    conn2.release();
    pg.kabul();
    await sonucu("havuz çalışır", 2_000, db.execute(sql`select 1`));
  });

  for (const rst of [false, true]) {
    test(`bağlantı açılırken (tür okuması sürerken) kopar (${rst ? "RST" : "FIN"}), sunucu sonra reddeder: sorgu ve reserve() düşer`, async () => {
      await kur();
      pg.kabul();
      pg.yanitlama(/typarray/);
      const db = havuz(2);
      const isler = [hatasi("reserve", 3_000, db.$client.reserve()), hatasi("sorgu", 3_000, db.$client.unsafe("insert into t values ('acilis-1')"))];
      await olana(() => pg.yanitsiz() === 2);
      pg.kesReddet(KOTA, rst);
      for (const x of await Promise.all(isler)) assert.equal(x.kod, rst ? "ECONNRESET" : KOTA.kod);
      assert.equal(ulasan("acilis-1"), 0);
    });
  }

  test("bağlantı açılırken kopar ve sunucu kısa süre sözsüz kapatır: sorgu ve reserve() bekler, ikisi de geçer", async () => {
    await kur();
    pg.kabul();
    pg.yanitlama(/typarray/);
    const db = havuz(2);
    const isler = Promise.all([db.$client.reserve(), db.$client.unsafe("insert into t values ('acilis-2')")]);
    isler.catch(() => {});
    await olana(() => pg.yanitsiz() === 2);
    pg.sozsuz();
    pg.kes();
    pg.yanitlama(null);
    await bekle(250);
    pg.kabul();
    const [conn] = await sonucu("kısa kesinti", 3_000, isler);
    await sonucu("ayrılan bağlantı", 1_000, conn.unsafe("select 1"));
    conn.release();
    assert.equal(ulasan("acilis-2"), 1);
    await sonucu("havuz", 1_000, Promise.all([1, 2, 3].map(() => db.execute(sql`select 1`))));
  });

  test("kopma anında yazılan iş: hangi turda gelirse gelsin sonuçlanır, en çok bir kez gönderilir, yuva bozulmaz", async () => {
    await kur();
    pg.kabul();
    const db = havuz(1);
    for (const rst of [false, true]) {
      for (let tur = 0; tur < 12; tur++) {
        await sonucu(`hazırlık ${tur}`, 2_000, db.$client.unsafe("select 1"));
        if (rst) pg.kesReddet(KOTA, true);
        else pg.kes();
        pg.kabul();
        // Kopuşun istemciye ulaştığı an bilinmez: art arda olay döngüsü turlarında birer yazım
        const isler: Promise<unknown>[] = [];
        for (let i = 0; i < 8; i++) {
          isler.push(db.$client.unsafe(`insert into t values ('an-${rst}-${tur}-${i}-')`).then((x) => x, () => null));
          await new Promise((r) => setImmediate(r));
        }
        await sonucu(`${rst ? "RST" : "FIN"} ${tur}`, 2_000, Promise.all(isler));
        for (let i = 0; i < 8; i++) assert.ok(ulasan(`an-${rst}-${tur}-${i}-`) <= 1);
      }
    }
    await sonucu("sonraki işlem", 2_000, db.transaction(async (tx) => tx.execute(sql`select 1`)));
  });

  test("işlem gövdesi dışarıyı beklerken kopar (korumasız istemci): işlem düşer, gövdenin sonraki sorgusu, COMMIT ve ROLLBACK gönderilmez", async () => {
    await kur();
    pg.kabul();
    const db = havuz(1);
    let govde: unknown = null;
    const islem = hatasi("begin", 2_000, db.$client.begin(async (tx) => {
      await tx.unsafe("insert into t values ('govde-1')");
      pg.kes();
      await bekle(50);
      await tx.unsafe("insert into t values ('govde-2')").catch((e: unknown) => (govde = e));
    }));
    assert.equal((await islem).kod, "CONNECTION_CLOSED");
    // Kopuş anında işlemin kendi sırasında bekleyen sorgu da sonuçlanır
    let sirada: Promise<unknown> | undefined;
    const ikinci = hatasi("sıralı begin", 2_000, db.$client.begin(async (tx) => {
      pg.yanitlama(/sirali-1/);
      const once = pg.yanitsiz();
      const ilk = tx.unsafe("insert into t values ('sirali-1', $1::text)", ["a"]);
      sirada = Promise.allSettled([ilk, tx.unsafe("insert into t values ('sirali-2')")]);
      await olana(() => pg.yanitsiz() > once);
      pg.kes();
      await sirada;
    }));
    assert.equal((await ikinci).kod, "CONNECTION_CLOSED");
    await sonucu("gövdenin sorguları", 1_000, sirada!);
    assert.equal(ulasan("sirali-2"), 0);
    await bekle(100);
    assert.equal((govde as { code?: string }).code, "CONNECTION_CLOSED", "gövdenin sorgusu da sonuçlanır");
    assert.deepEqual([ulasan("govde-1"), ulasan("govde-2")], [1, 0]);
    assert.deepEqual(pg.sorgular().filter((q) => /^(rollback|commit)/i.test(q)), []);
    await sonucu("sonraki işlem", 2_000, db.$client.begin((tx) => tx.unsafe("insert into t values ('govde-3')")));
    assert.equal(ulasan("govde-3"), 1);
  });

  test("bir bağlantı kopunca öteki bağlantıda süren uzun iş kesilmez; end() süren iş koparsa da biter", async () => {
    await kur();
    pg.kabul();
    const db = havuz(2);
    const uzun = await db.$client.reserve();
    pg.yanitlama(/kisa-is/);
    const kisa = hatasi("kısa iş", 2_000, db.$client.unsafe("insert into t values ('kisa-is')"));
    await olana(() => pg.yanitsiz() > 0);
    await uzun.unsafe("select 'uzun'");
    const kapanis = db.$client.end();
    await bekle(20);
    pg.kes();
    assert.equal((await kisa).kod, "CONNECTION_CLOSED");
    await sonucu("end()", 2_000, kapanis);
    // Sorgusu kopmuş, yeni işi olmayan havuz
    const db2 = havuz(1);
    const once = pg.yanitsiz();
    const kopan = hatasi("kopan iş", 2_000, db2.$client.unsafe("insert into t values ('kisa-is')"));
    await olana(() => pg.yanitsiz() > once);
    pg.kes();
    await kopan;
    await bekle(20);
    await sonucu("kopuştan sonra end()", 2_000, db2.$client.end());
  });

  test("birden çok sunuculu adres: açılan bağlantının ilk işi sürerken koparsa iş düşer, asılı kalmaz ve boş sonuçla geçmiş sayılmaz", async () => {
    await kur();
    pg.sessiz();
    const { host } = new URL(pg.url);
    const ikili = postgres(pg.url.replace(host, `${host},${host}`), { max: 1, fetch_types: false });
    const is = hatasi("ilk iş", 3_000, ikili.unsafe("insert into t values ('iki-sunuculu')"));
    await olana(() => pg.yanitsiz() > 0);
    pg.kesReddet(KOTA);
    assert.equal((await is).kod, "CONNECTION_CLOSED");
    pg.kabul();
    await sonucu("sonraki iş", 3_000, ikili.unsafe("select 1"));
    assert.equal(ulasan("iki-sunuculu"), 1);
    await ikili.end({ timeout: 0 });
  });

  test("dinlemeyen sunucu (ECONNREFUSED) uzun sürerse bir iş dakikalarca sıra beklemez: denemeler arası en çok 5 saniye", async () => {
    await kur();
    const { backoff } = createDb(pg.url, 1).$client.options as unknown as { backoff: (n: number) => number };
    // İlk denemeler sürücünün kendi bekleyişi (yarısı ile tamamı arası), sonrası sınırlı
    for (const [n, ust] of [[0, 0.01], [1, 0.03], [4, 0.81], [6, 5], [50, 5]] as const) {
      for (let i = 0; i < 20; i++) {
        const sn = backoff(n);
        assert.ok(sn >= ust / 2 - 1e-9 && sn <= ust + 1e-9, `${n}. deneme: ${sn} sn`);
      }
    }
  });
});

// ---------------------------------------------------------------- Sağlık ucu, betikler ve yedek

const require = createRequire(import.meta.url);
const sahteModul = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};

/** Betiği ayrı süreçte koşar */
function betik(dosya: string, env: Record<string, string>): { bitti: Promise<{ kod: number | null; out: string; err: string }>; durdur: () => void } {
  const p = spawn(process.execPath, ["--import", "tsx", dosya], { cwd: process.cwd(), env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  p.stdout.on("data", (d: Buffer) => (out += d.toString()));
  p.stderr.on("data", (d: Buffer) => (err += d.toString()));
  return { bitti: new Promise((resolve) => p.on("close", (kod) => resolve({ kod, out, err }))), durdur: () => void p.kill("SIGKILL") };
}

test("sağlık ucu: sözsüz kapanan sunucuda 503 ve neden, istek asılı kalmaz", async () => {
  sahteModul("server-only", {});
  sahteModul("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
  const pg = await sahtePostgres(KOTA);
  const { DATABASE_URL } = process.env;
  const g = globalThis as { __lafDb?: DB };
  const eski = g.__lafDb;
  const eskiUyari = console.warn;
  console.warn = () => {};
  delete g.__lafDb;
  process.env.DATABASE_URL = pg.url;
  try {
    const { GET } = await import("../src/app/api/health/route");
    const iste = async () => {
      const r = await GET({ nextUrl: new URL("https://panel.ornek.test/api/health?taze=1") } as Parameters<typeof GET>[0]);
      return { durum: r.status, govde: (await r.json()) as { neden?: string } };
    };
    pg.sozsuz();
    assert.deepEqual(await sonucu("sağlık ucu", SOZSUZ_SINIR, iste()), { durum: 503, govde: { ok: false, db: "down", yer: "eski", neden: "yanit_yok" } });
    assert.equal((await sonucu("ikinci yoklama", 1_500, iste())).durum, 503, "aynı kesintide beklemez");
    // İlk sorgu sürerken kopar, sunucu sonra kotayla reddeder: neden sunucunun kendi sözünden
    pg.sessiz();
    const suren = iste();
    await olana(() => pg.yanitsiz() > 0);
    pg.kesReddet(KOTA);
    assert.deepEqual(await sonucu("sürerken kopan yoklama", 3_000, suren), { durum: 503, govde: { ok: false, db: "down", yer: "eski", neden: "kota" } });
    pg.kabul();
    assert.equal((await sonucu("açılınca", 3_000, iste())).durum, 200);
  } finally {
    console.warn = eskiUyari;
    await pg.kapat();
    await (g.__lafDb as DB | undefined)?.$client.end({ timeout: 0 });
    if (eski) g.__lafDb = eski;
    else delete g.__lafDb;
    if (DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = DATABASE_URL;
  }
});

test("canlı derleme ve db:migrate: bağlantı ortada kopar ya da sunucu sözsüz kapatırsa tek satır ve çıkış kodu 1", { timeout: 60_000 }, async () => {
  const canli = { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" };
  const kos = async (ad: string, dosya: string, env: Record<string, string>, hazirla: (pg: SahtePostgres) => void, sirasinda?: (pg: SahtePostgres) => void) => {
    const pg = await sahtePostgres(KOTA);
    hazirla(pg);
    const b = betik(dosya, { ...env, DATABASE_URL: pg.url });
    try {
      if (sirasinda) {
        await olana(() => pg.yanitsiz() > 0, 20_000);
        sirasinda(pg);
      }
      const r = await sonucu(ad, 25_000, b.bitti);
      assert.equal(r.kod, 1, `${ad}: çıkış kodu ${r.kod}\n${r.out}${r.err}`);
      const satirlar = r.err.trim().split("\n");
      assert.equal(satirlar.length, 1, `${ad}: tek satır\n${r.err}`);
      assert.match(satirlar[0], /^(Migration uygulanamadı|Veritabanı hazırlığı başarısız): veritabanına ulaşılamadı \((yanit_yok|kota): .*yayındaki sürüm değişmedi/, ad);
      return pg.baglanti();
    } finally {
      b.durdur();
      await pg.kapat();
    }
  };
  const kopar = (pg: SahtePostgres) => pg.kesReddet(KOTA);
  await Promise.all([
    kos("db:migrate, sürerken kopar", "scripts/migrate.ts", {}, (pg) => pg.sessiz(), kopar),
    kos("canlı derleme, sürerken kopar", "scripts/predeploy.ts", canli, (pg) => pg.sessiz(), kopar),
  ]);
  await Promise.all([
    kos("db:migrate, sözsüz", "scripts/migrate.ts", {}, (pg) => pg.sozsuz()),
    kos("canlı derleme, sözsüz", "scripts/predeploy.ts", canli, (pg) => pg.sozsuz()),
  ]);
});

test("yedek: bağlantı ortada koparsa ROLLBACK gönderilmez ve yedek hemen düşer; yanıtsız ROLLBACK sınırlı beklenir; günlük iş hatayı söyler", { timeout: 60_000 }, async () => {
  sahteModul("server-only", {});
  const { backupLines, GERI_ALMA_SINIRI_MS } = await import("../src/server/backup/core");
  const { runAutoBackup } = await import("../src/server/backup/auto");
  const { kesintiSayisi } = await import("../src/server/db/kapali");
  const pg = await sahtePostgres(KOTA);
  const yakalanmamis: unknown[] = [];
  const yakala = (e: unknown) => void yakalanmamis.push(e);
  process.on("unhandledRejection", yakala);
  process.on("uncaughtException", yakala);
  const eski = { warn: console.warn, error: console.error };
  console.warn = console.error = () => {};
  const db = createDb(pg.url, 2);
  const secenek = { documents: false, createdBy: "test", app: "test" };
  const geriAlma = () => pg.sorgular().filter((q) => /^rollback/i.test(q)).length;
  try {
    // Yedeğin kendi kuralı, sürücüden bağımsız: kopan bağlantıya hiçbir şey gönderilmez, bağlantı havuza verilmez
    const giden: string[] = [];
    const kopuk = Object.assign(new Error("write CONNECTION_CLOSED"), { code: "CONNECTION_CLOSED" });
    const ayrilan = { unsafe: (q: string) => (giden.push(q), /^BEGIN/.test(q) ? Promise.resolve([]) : Promise.reject(kopuk)), release: () => giden.push("havuza") };
    const sahte = { reserve: async () => ayrilan } as unknown as Parameters<typeof backupLines>[0];
    assert.equal((await hatasi("yedek", 1_000, backupLines(sahte, secenek).next())).e, kopuk);
    assert.deepEqual(giden.map((q) => q.trim().split(/\s/)[0]), ["BEGIN", "SELECT"]);
    // Başlık, tablo başlığı ya da bir satır okuyana verildikten sonraki sorguda kopsa da kural aynı
    const sutun = { name: "ad", type: "text", nullable: "YES", def: null };
    for (const [satir, verilen] of [[1, []], [2, [[sutun]]], [3, [[sutun], [{ j: "{}" }]]]] as [number, object[][]][]) {
      const giden: string[] = [];
      const yanitlar: object[][] = [[], [{ exists: false }], [{ name: "ornek" }, { name: "ornek2" }], ...verilen];
      const yari = { unsafe: async (q: string) => (giden.push(q), yanitlar.shift() ?? Promise.reject(kopuk)), release: () => giden.push("havuza") };
      const satirlar = backupLines({ reserve: async () => yari } as unknown as Parameters<typeof backupLines>[0], secenek);
      for (let i = 0; i < satir; i++) assert.equal((await satirlar.next()).done, false);
      assert.equal((await hatasi(`${satir}. satırdan sonra`, 1_000, satirlar.next())).e, kopuk);
      assert.deepEqual(giden.filter((q) => /rollback|havuza/i.test(q)), [], `${satir}. satırdan sonra`);
    }

    // Sorgu uçuştayken kopar, sonra reddedilir
    pg.sessiz();
    const suren = hatasi("yedek", 3_000, backupLines(db.$client, secenek).next());
    await olana(() => pg.yanitsiz() > 0);
    pg.kesReddet(KOTA);
    assert.equal((await suren).kod, "CONNECTION_CLOSED");
    assert.equal(geriAlma(), 0, "ölü bağlantının ROLLBACK'i yok");

    // Günlük iş: aynı kopuş bugünkü hata yolundan (durum "error"), fırlatmaz
    pg.sessiz();
    pg.yanitlama(/to_regclass/);
    const depo = { list: async () => [], put: async () => assert.fail("yarım yedek yazılmaz"), del: async () => {}, get: async () => null } as unknown as NonNullable<Parameters<typeof runAutoBackup>[1]>["store"];
    pg.kabul();
    const once = pg.yanitsiz();
    const kesintiBasi = kesintiSayisi();
    const gunluk = runAutoBackup(new Date("2026-12-28T05:05:00Z"), { db, store: depo, force: true });
    await olana(() => pg.yanitsiz() > once);
    pg.kesReddet(KOTA);
    const r = await sonucu("günlük yedek", 5_000, gunluk);
    assert.equal(r.status, "error");
    assert.match((r as { error: string }).error, /CONNECTION_CLOSED/);
    assert.ok(kesintiSayisi() > kesintiBasi, "sabah işi bunu kesinti sayar, yedek gün içinde yeniden alınır");

    // Yalnız yedeğin bağlantısı RST ile kopar, veritabanı açık: hatanın hemen ardından gelen yazım ölü bağlantıya düşmez
    const tek = createDb(pg.url, 1);
    pg.kabul();
    const bekleyen = pg.yanitsiz();
    const rstli = backupLines(tek.$client, secenek).next().then(() => assert.fail("yedek düşmeliydi"), () => tek.$client.unsafe("insert into t values ('yedekten-sonra')"));
    await olana(() => pg.yanitsiz() > bekleyen);
    pg.kesReddet(KOTA, true);
    pg.kabul();
    await sonucu("RST'den sonraki yazım", 2_000, rstli);
    assert.equal(pg.sorgular().filter((q) => q.includes("yedekten-sonra")).length, 1);
    await sonucu("tek bağlantılı havuz kapanır", 2_000, tek.$client.end());

    // Yedek başka bir nedenle düştü, sunucu ROLLBACK'e yanıt vermiyor: yedeğin kendi hatası sınırlı sürede gelir
    pg.kabul();
    pg.yanitlama(/^rollback/i);
    const t = performance.now();
    const { e } = await hatasi("yanıtsız ROLLBACK", GERI_ALMA_SINIRI_MS + 2_000, backupLines(db.$client, secenek).next());
    assert.ok(e instanceof TypeError, `yedeğin kendi hatası: ${String(e)}`);
    assert.ok(performance.now() - t >= GERI_ALMA_SINIRI_MS - 50);
    assert.equal(geriAlma(), 1);
    // Yanıtsız bağlantı başkasına verilmez; kapanınca yuvası havuza döner
    pg.yanitlama(null);
    for (let i = 0; i < 3; i++) await sonucu("öteki bağlantı", 1_000, db.execute(sql`select 1`));
    pg.kes();
    await bekle(50);
    await sonucu("iki bağlantı birden", 2_000, Promise.all([db.$client.reserve(), db.$client.reserve()]).then((c) => c.forEach((x) => x.release())));
    await bekle(20);
    assert.deepEqual(yakalanmamis.map(String), []);
  } finally {
    process.off("unhandledRejection", yakala);
    process.off("uncaughtException", yakala);
    Object.assign(console, eski);
    await pg.kapat();
    await db.$client.end({ timeout: 0 });
  }
});
