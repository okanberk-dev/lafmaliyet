// Panel veritabanına ulaşamayınca, gerçek istemciyle (postgres.js ve drizzle; tests/helpers/sahte-postgres.ts bağlantıyı
// verilen kodla reddeder, ağa ve gerçek veritabanına çıkılmaz): atılan hata sınıfını hata kodunda taşır, sağlık ucu nedeni
// söyler, giriş formu nedeni gösterir, kasanın imzalı uçları "anahtar yok" demez, canlı derleme tek açık satırla durur.
// Sunucunun iletisi, adresi, kullanıcısı ve parolası hiçbirinde geçmez. Saf kurallar ve ekran: tests/veritabani-kapali.test.ts.
// Çalıştırma: npx tsx --test tests/veritabani-kapali-sunucu.test.ts

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { after, before, mock, test } from "node:test";

import { DrizzleQueryError, eq, sql } from "drizzle-orm";

import { signedHeaders } from "../src/lib/karaoke/signature";
import { kapaliSinifi, KAPALI_YOKLAMA, type KapaliSinifi } from "../src/lib/veritabani-kapali";
import { connectionString, createDb, type DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { GIZLI, sahtePostgres, type Ret, type SahtePostgres } from "./helpers/sahte-postgres";

const KOTA: Ret = { kod: "53000", ileti: "Your account or project has exceeded the compute time quota. Upgrade your plan to increase limits.", onem: "ERROR" };
/** Hiçbir yanıta, koda ve satıra çıkmaması gerekenler: adresin parçaları ve sunucunun kendi iletisi */
const SIZMAZ = new RegExp([...GIZLI, "exceeded", "quota", "password authentication", "Failed query"].join("|"), "i");

const yakala = async (is: () => unknown): Promise<unknown> => {
  try {
    await is();
  } catch (e) {
    return e;
  }
  return assert.fail("hata beklenirdi");
};
const kodu = (e: unknown) => (e as { digest?: unknown }).digest;

let pg: SahtePostgres;
before(async () => {
  pg = await sahtePostgres(KOTA);
});
after(async () => {
  await pg.kapat();
});

test("gerçek istemci: reddedilen bağlantının sınıfı atılan hatanın kodunda (sorgu, ilişkisel okuma, sayım, işlem)", async () => {
  const retler: [KapaliSinifi, Ret][] = [
    ["kota", KOTA],
    ["kota", { ...KOTA, kod: "XX000", ileti: "Your project has exceeded the data transfer quota. Upgrade your plan to increase limits." }],
    ["dolu", { kod: "53300", ileti: "sorry, too many clients already", islev: "InitProcess" }],
    ["kimlik", { kod: "28P01", ileti: `password authentication failed for user "${GIZLI[0]}"`, islev: "auth_failed" }],
    ["kimlik", { kod: "3D000", ileti: `database "${GIZLI[2]}" does not exist`, islev: "InitPostgres" }],
    ["adres", { kod: "XX000", ileti: "The requested endpoint could not be found, or you don't have access to it.", onem: "ERROR" }],
    ["baska", { kod: "57P03", ileti: "the database system is starting up", islev: "ProcessStartupPacket" }],
    ["baska", { kod: "XX000", ileti: "Control plane request failed", onem: "ERROR" }],
  ];
  for (const [sinif, ret] of retler) {
    pg.reddet(ret);
    const db = createDb(pg.url, 1);
    const once = pg.baglanti();
    const yollar: Record<string, () => unknown> = {
      execute: () => db.execute(sql`select 1`),
      select: () => db.select().from(s.users).where(eq(s.users.email, "ayse@ornek.test")),
      iliskisel: () => db.query.users.findMany(),
      sayim: () => db.$count(s.users),
      insert: () => db.insert(s.integrationState).values({ key: "k", value: "v" }),
      islem: () => db.transaction(async (tx) => tx.execute(sql`select 1`)),
    };
    for (const [ad, is] of Object.entries(yollar)) {
      const e = await yakala(is);
      const kod = String(kodu(e));
      assert.equal(kapaliSinifi(kod), sinif, `${ret.kod} ${ad}: ${kod}`);
      assert.doesNotMatch(kod, SIZMAZ);
    }
    assert.equal(pg.baglanti() - once, Object.keys(yollar).length, `${ret.kod}: her sorgu bir kez dener, yeniden gönderilmez`);
    await db.$client.end({ timeout: 1 });
  }
});

test("gerçek istemci: kapalı kapı ve açılış süresi dolan sunucu", async () => {
  // Dinlemeyen kapı
  const bos = net.createServer();
  await new Promise<void>((r) => bos.listen(0, "127.0.0.1", r));
  const { port } = bos.address() as net.AddressInfo;
  await new Promise((r) => bos.close(r));
  const adres = createDb(pg.url.replace(/:\d+\//, `:${port}/`), 1);
  const red = await yakala(() => adres.execute(sql`select 1`));
  assert.equal(kapaliSinifi(kodu(red)), "adres", String(kodu(red)));
  await adres.$client.end({ timeout: 1 });
  // Neon'un "Authentication timed out"u: bugünkü gibi bir kez yeniden denenir, o da düşerse yanıt yok
  pg.reddet({ kod: "08P01", ileti: "Authentication timed out", onem: "ERROR" });
  const eski = console.warn;
  console.warn = () => {};
  try {
    const db = createDb(pg.url, 1);
    const once = pg.baglanti();
    const e = await yakala(() => db.execute(sql`select 1`));
    assert.equal(kapaliSinifi(kodu(e)), "yanit_yok", String(kodu(e)));
    assert.equal(pg.baglanti() - once, 2, "yeniden deneme bugünkü gibi");
    await db.$client.end({ timeout: 1 });
  } finally {
    console.warn = eski;
  }
});

test("gerçek istemci: TLS isteyen adres güvenli bağlantı kuramazsa sertifika", { skip: process.platform !== "linux" && "127.0.0.2 yalnız Linux'ta geri döngü" }, async () => {
  // SSLRequest'e "S" der, el sıkışmaya TLS olmayan baytlarla yanıt verir
  const sunucu = net.createServer((soket) => {
    soket.on("error", () => {});
    soket.once("data", () => {
      soket.write("S");
      soket.once("data", () => soket.end("güvenli değil, düz metin bir yanıt"));
    });
  });
  await new Promise<void>((r) => sunucu.listen(0, "127.0.0.2", r));
  const { port } = sunucu.address() as net.AddressInfo;
  const db = createDb(["postgres:", "", `u:p@127.0.0.2:${port}`, "x"].join("/"), 1);
  try {
    const e = await yakala(() => db.execute(sql`select 1`));
    assert.equal(kapaliSinifi(kodu(e)), "sertifika", `${String(kodu(e))} ${String((e as { cause?: { code?: string } }).cause?.code)}`);
  } finally {
    await db.$client.end({ timeout: 1 });
    await new Promise((r) => sunucu.close(r));
  }
});

test("gerçek istemci: sıradan sorgu hatası ve işlem gövdesinin kendi hatası işaretlenmez", async () => {
  pg.sorguHatasi({ kod: "42P01", ileti: 'relation "yok" does not exist', onem: "ERROR", islev: "parserOpenTable" });
  const db = createDb(pg.url, 1);
  try {
    for (const is of [
      () => db.execute(sql`select * from yok`),
      () => db.select().from(s.users).where(eq(s.users.email, "ayse@ornek.test")),
      () => db.transaction(async (tx) => tx.execute(sql`select * from yok`)),
    ]) {
      const e = await yakala(is);
      assert.ok(e instanceof DrizzleQueryError, String(e));
      assert.equal(kodu(e), undefined);
      assert.ok(!("digest" in e), "alan hiç eklenmez: kodu Next hesaplar");
    }
    // Postgres'in kendi 53000'i: bağlantı açık, aylık hakla ilgisi yok
    pg.sorguHatasi({ kod: "53000", ileti: "exceeded maxAllocatedDescs (492) while trying to open file", onem: "ERROR", islev: "reserveAllocatedDesc" });
    const kaynak = await yakala(() => db.execute(sql`select 1`));
    assert.ok(kaynak instanceof DrizzleQueryError && !("digest" in kaynak), String(kodu(kaynak)));
    pg.kabul();
    // İşlemin içinde başka bir hizmete ulaşılamaması (Paraşüt gibi) panelin veritabanı değildir
    const dis = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.ornek.test"), { code: "ENOTFOUND", syscall: "getaddrinfo" }) });
    const e = await yakala(() => db.transaction(async () => { throw dis; }));
    assert.equal(e, dis, "hatanın kendisi");
    assert.equal(kodu(e), undefined);
    // Açık veritabanında sonuç bugünkü gibi
    assert.deepEqual([...(await db.execute(sql`select 1`))], []);
    assert.deepEqual(await db.select().from(s.users).where(eq(s.users.email, "ayse@ornek.test")), []);
    assert.equal(await db.transaction(async (tx) => (await tx.select().from(s.users)).length + 7), 7);
    // İşlem sürerken veritabanı kapanırsa: gövdenin sorgusu düşer, kod sınıfı taşır
    pg.sorguHatasi({ kod: "57P01", ileti: "terminating connection due to administrator command", islev: "ProcessInterrupts" });
    const kapanan = await yakala(() => db.transaction(async (tx) => tx.select().from(s.users)));
    assert.equal(kapaliSinifi(kodu(kapanan)), "baska", String(kodu(kapanan)));
  } finally {
    pg.reddet(KOTA);
    await db.$client.end({ timeout: 1 });
  }
});

test("adres yok ya da çözülemiyor: sınıf ayar; çözülemeyen adresin parolası hataya girmez", async () => {
  const { DATABASE_URL, POSTGRES_URL } = process.env;
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  try {
    const yok = await yakala(() => connectionString());
    assert.equal(kapaliSinifi(kodu(yok)), "ayar", String(kodu(yok)));
    assert.match((yok as Error).message, /^DATABASE_URL tanımlı değil\. Yerelde \.env\.local dosyasına/);
  } finally {
    if (DATABASE_URL !== undefined) process.env.DATABASE_URL = DATABASE_URL;
    if (POSTGRES_URL !== undefined) process.env.POSTGRES_URL = POSTGRES_URL;
  }
  for (const bozuk of [`postgres://${GIZLI[0]}:${GIZLI[1]}@bozuk ad:5432/x`, `postgres://${GIZLI[0]}:%zz${GIZLI[1]}@db.ornek.test/x`]) {
    const e = await yakala(() => createDb(bozuk));
    assert.equal(kapaliSinifi(kodu(e)), "ayar", String(kodu(e)));
    assert.doesNotMatch(`${JSON.stringify(e, Object.getOwnPropertyNames(e))} ${String((e as Error).cause)}`, SIZMAZ);
  }
});

// ---------------------------------------------------------------- Uçlar ve giriş

const require = createRequire(import.meta.url);
/** Next'in istek bağlamı yok: bağlantı, çerez, başlık ve yönlendirme sahte; gerisi (veritabanı katmanı dahil) gerçek */
function sahteNext() {
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
  stub("next/headers", { cookies: async () => ({ get: () => undefined, set: () => {} }), headers: async () => new Headers() });
  stub("next/navigation", {
    ...(require("next/navigation") as object),
    redirect: (to: string) => {
      throw new Error(`NEXT_REDIRECT ${to}`);
    },
  });
  stub("next/cache", { revalidatePath: () => {}, revalidateTag: () => {} });
}
const ORTAM = ["DATABASE_URL", "POSTGRES_URL", "AUTH_SECRET", "ASILPOS_SYNC_SECRET", "ASILPOS_CLOUD_SECRET", "ERROR_LOG_DISABLED"] as const;

/** Panelin ortak bağlantısı sahte sunucuya; iş bitince ortam ve bağlantı eski hâline */
async function panelde(is: (db: () => DB) => Promise<void>) {
  const eski = Object.fromEntries(ORTAM.map((k) => [k, process.env[k]]));
  const g = globalThis as { __lafDb?: DB };
  const ortak = () => g.__lafDb;
  const { getDb } = await import("../src/server/db");
  const eskiHata = console.error;
  console.error = () => {};
  for (const k of ORTAM) delete process.env[k];
  Object.assign(process.env, { DATABASE_URL: pg.url, AUTH_SECRET: "kapali-veritabani-testi-icin-en-az-otuz-iki-karakter" });
  delete g.__lafDb;
  try {
    await is(getDb);
  } finally {
    console.error = eskiHata;
    await ortak()?.$client.end({ timeout: 1 });
    delete g.__lafDb;
    for (const k of ORTAM) {
      if (eski[k] === undefined) delete process.env[k];
      else process.env[k] = eski[k];
    }
  }
}

test("sağlık ucu: 503 ve neden; adres, kullanıcı ve sunucunun iletisi yok; açılınca bugünkü yanıt", async () => {
  sahteNext();
  await panelde(async () => {
    const { GET } = await import("../src/app/api/health/route");
    const iste = async (q = "") => {
      const r = await GET({ nextUrl: new URL(`https://panel.ornek.test/api/health${q}`) } as Parameters<typeof GET>[0]);
      return { durum: r.status, metin: await r.text() };
    };
    for (const [neden, ret] of [["kota", KOTA], ["kimlik", { kod: "28P01", ileti: "password authentication failed" }], ["dolu", { kod: "53300", ileti: "too many connections" }]] as const) {
      pg.reddet(ret);
      for (const q of ["", "?isler=1"]) assert.deepEqual(await iste(q), { durum: 503, metin: `{"ok":false,"db":"down","neden":"${neden}"}` }, `${neden} ${q}`);
    }
    // Bağlantı açık ama sorgu düşüyor: sınıfı olmayan hata
    pg.sorguHatasi({ kod: "42501", ileti: "permission denied", onem: "ERROR", islev: "aclcheck_error" });
    assert.deepEqual(await iste(), { durum: 503, metin: '{"ok":false,"db":"down","neden":"baska"}' });
    pg.kabul();
    const acik = await iste();
    assert.equal(acik.durum, 200);
    assert.match(acik.metin, /^\{"ok":true,"db":"up","ms":\d+,"ilkMs":\d+\}$/);
  });
  pg.reddet(KOTA);
});

test("sağlık ucu: hata ekranı önbellekteki eski 'açık' yanıtını almaz; uç yine sık sorulmaz", async () => {
  sahteNext();
  // Önceki testlerin ölçümünden sonraki bir an
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 });
  try {
    await panelde(async () => {
      const { GET } = await import("../src/app/api/health/route");
      const iste = async (yol: string) => {
        const r = await GET({ nextUrl: new URL(`https://panel.ornek.test${yol}`) } as Parameters<typeof GET>[0]);
        return { durum: r.status, govde: (await r.json()) as { ok: boolean; cached?: boolean; neden?: string } };
      };
      pg.kabul();
      assert.deepEqual([(await iste("/api/health")).durum, (await iste("/api/health")).govde.cached], [200, true]);
      // Kısa süre önce ölçüldüyse ekrana da önbellekten: adresi durmadan çağıran veritabanını yormaz
      mock.timers.tick(KAPALI_YOKLAMA.tazeMs - 1);
      assert.equal((await iste(KAPALI_YOKLAMA.adres)).govde.cached, true);
      // Ekran en erken 30 saniye sonra sorar: açılmasından önceki ölçüm o sırada hep eskidir
      assert.ok(KAPALI_YOKLAMA.tazeMs < KAPALI_YOKLAMA.ilkMs);
      pg.reddet(KOTA);
      pg.kes();
      await new Promise((r) => setTimeout(r, 50)); // boştaki bağlantının kapanışı istemciye ulaşsın
      mock.timers.tick(1);
      assert.equal((await iste("/api/health")).govde.cached, true, "dış izleme bugünkü gibi 5 dakika önbellekten");
      assert.deepEqual(await iste(KAPALI_YOKLAMA.adres), { durum: 503, govde: { ok: false, db: "down", neden: "kota" } });
      assert.deepEqual(await iste("/api/health"), { durum: 503, govde: { ok: false, db: "down", neden: "kota" } }, "eski yanıt silindi");
      pg.kabul();
      const acik = await iste(KAPALI_YOKLAMA.adres);
      assert.deepEqual([acik.durum, acik.govde.ok, acik.govde.cached], [200, true, undefined]);
    });
  } finally {
    mock.timers.reset();
    pg.reddet(KOTA);
  }
});

test("giriş: veritabanı kapalıyken form hata ekranına düşmez, nedeni ve hata kodunu taşır", async () => {
  sahteNext();
  await panelde(async () => {
    pg.reddet(KOTA);
    const { loginAction } = await import("../src/server/actions/auth");
    const { catchingFormAction } = await import("../src/components/ui/action-error");
    const fd = new FormData();
    fd.set("email", "ayse@ornek.test");
    fd.set("password", "uydurma-parola-2026");
    const atilan = await yakala(() => loginAction({}, fd));
    assert.equal(kapaliSinifi(kodu(atilan)), "kota", String(kodu(atilan)));
    // Next yalnız kodu geçirir (üretimde ileti gizlenir): tarayıcıdaki hata
    const tarayicida = async (): Promise<{ error?: string }> => {
      const e = await yakala(() => loginAction({}, fd));
      throw Object.assign(new Error("An error occurred in the Server Components render."), { digest: kodu(e) });
    };
    const durum = (await catchingFormAction(tarayicida)({}, fd)) as { error?: string; kapali?: string };
    assert.equal(kapaliSinifi(durum.kapali), "kota");
    assert.match(durum.error ?? "", /^Panel veritabanına ulaşamıyor\. .*aylık kullanım hakkı doldu/);
    assert.doesNotMatch(JSON.stringify(durum), SIZMAZ);
  });
});

test("kasanın imzalı uçları: anahtarlar okunamazsa 500 server_error (kasa saklar, yeniden dener); anahtar gerçekten yoksa 503 not_configured", async () => {
  sahteNext();
  const ANAHTAR = "uydurma-kasa-anahtari-en-az-otuz-iki-karakter";
  const istek = (method: "GET" | "POST", yol: string) => {
    const url = new URL(`https://panel.ornek.test${yol}?sube=marina&date=2026-12-25`);
    const body = method === "GET" ? "" : '{"v":1}';
    const headers = { ...signedHeaders(ANAHTAR, method, url, body), "content-type": "application/json" };
    return new Request(url, method === "GET" ? { headers } : { method, headers, body });
  };
  // Kasanın imzaladığı bütün uçlar (iç içe olanlar dahil): yeni uç da bu kurala uyar
  const gez = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? gez(`${dir}/${e.name}`) : e.name === "route.ts" ? [dir] : []));
  const uclar: [ad: string, cagir: () => Promise<{ durum: number; govde: unknown; onbellek: string | null }>][] = [];
  for (const dir of [...gez("src/app/api/pos"), ...gez("src/app/api/panel/pos")]) {
    const mod = (await import(`../${dir}/route.ts`)) as Partial<Record<"GET" | "POST", (r: Request) => Promise<Response>>>;
    for (const method of ["GET", "POST"] as const) {
      const uc = mod[method];
      if (!uc) continue;
      const yol = dir.replace(/^src\/app/, "");
      uclar.push([
        `${method} ${yol}`,
        async () => {
          const r = await uc(istek(method, yol));
          return { durum: r.status, govde: (await r.json()) as unknown, onbellek: r.headers.get("cache-control") };
        },
      ]);
    }
  }
  const adlar = uclar.map(([ad]) => ad);
  for (const ad of ["POST /api/pos/gun", "GET /api/panel/pos/menu", "GET /api/panel/pos/baglanti", "POST /api/panel/pos/gun-fotografi", "POST /api/panel/pos/stok/giris"]) assert.ok(adlar.includes(ad), ad);
  assert.ok(uclar.length >= 20, adlar.join(", "));

  const { teslimPOST } = await import("../src/server/asilpos/acilis-route");
  const teslim = async () => {
    const r = await teslimPOST(istek("POST", "/api/asilpos/acilis/teslim") as never);
    return { durum: r.status, govde: (await r.json()) as { error?: string } };
  };
  const keys = await import("../src/server/asilpos/branch");
  await panelde(async () => {
    process.env.ASILPOS_SYNC_SECRET = ANAHTAR;
    pg.reddet(KOTA);
    for (const [ad, cagir] of uclar) {
      keys.forgetPosKeys();
      assert.deepEqual(await cagir(), { durum: 500, govde: { error: "server_error" }, onbellek: "no-store" }, ad);
    }
    assert.deepEqual(await teslim(), { durum: 500, govde: { ok: false, error: "sunucu", mesaj: "Asil yönetim paneli şu an yanıt veremedi; biraz sonra yeniden deneyin" } });
    // Okunamayan sonuç önbelleğe yazılmaz: veritabanı açılınca aynı istek hemen kabul yoluna girer
    pg.kabul();
    assert.equal(await keys.posKeysConfigured(), true);
    // Anahtar gerçekten yok: bugünkü yanıt
    delete process.env.ASILPOS_SYNC_SECRET;
    for (const [ad, cagir] of uclar) {
      keys.forgetPosKeys();
      assert.deepEqual(await cagir(), { durum: 503, govde: { error: "not_configured" }, onbellek: "no-store" }, ad);
    }
    keys.forgetPosKeys();
    const anahtarsiz = await teslim();
    assert.deepEqual([anahtarsiz.durum, anahtarsiz.govde.error], [503, "not_configured"]);
  });
  pg.reddet(KOTA);
});

// ---------------------------------------------------------------- Betikler

/** Betiği ayrı süreçte koşar (sahte sunucu bu süreçte yanıt verir: eşzamanlı bekleme olmaz) */
function betik(dosya: string, env: Record<string, string>): Promise<{ kod: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["--import", "tsx", dosya], { cwd: process.cwd(), env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d: Buffer) => (out += d.toString()));
    p.stderr.on("data", (d: Buffer) => (err += d.toString()));
    p.on("close", (kod) => resolve({ kod, out, err }));
  });
}

test("canlı derleme ve db:migrate: kapalı veritabanında tek açık satır, çıkış kodu 1", { timeout: 120_000 }, async () => {
  const canli = { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" };
  const satir = (metin: string) => metin.trim().split("\n");
  pg.reddet(KOTA);
  // Çalışma zamanının adresi migration'ınkinden başka: önce o denenir, şemaya hiç gidilmez
  const havuzlu = await betik("scripts/predeploy.ts", { ...canli, DATABASE_URL: `${pg.url}?havuz=1`, DATABASE_URL_UNPOOLED: pg.url });
  // Tek adres: migration'ın bağlantısı
  const tek = await betik("scripts/predeploy.ts", { ...canli, DATABASE_URL: pg.url });
  const goc = await betik("scripts/migrate.ts", { DATABASE_URL: pg.url });
  for (const [ad, r, bas] of [["havuzlu", havuzlu, "Veritabanı hazırlığı başarısız: "], ["tek", tek, "Veritabanı hazırlığı başarısız: "], ["db:migrate", goc, "Migration uygulanamadı: "]] as const) {
    assert.equal(r.kod, 1, `${ad}: ${r.out}${r.err}`);
    const l = satir(r.err);
    assert.equal(l.length, 1, `${ad}: hata çıktısı tek satır:\n${r.err}`);
    assert.ok(l[0].startsWith(`${bas}veritabanına ulaşılamadı (kota: `), l[0]);
    assert.match(l[0], /yayındaki sürüm değişmedi/);
    assert.match(l[0], /Vercel › Storage › Settings › Change Configuration/);
    assert.doesNotMatch(l[0], SIZMAZ, ad);
  }
  assert.doesNotMatch(havuzlu.out, /Hedef:/, "migration'a hiç geçilmez");
  assert.match(goc.out, /^Hedef: 127\.0\.0\.1\/uydurma_vt \(bu bilgisayar\)$/m, "hedef satırı bugünkü gibi");

  pg.reddet({ kod: "28P01", ileti: `password authentication failed for user "${GIZLI[0]}"`, islev: "auth_failed" });
  const kimlik = await betik("scripts/predeploy.ts", { ...canli, DATABASE_URL: pg.url });
  assert.equal(kimlik.kod, 1);
  assert.match(kimlik.err, /^Veritabanı hazırlığı başarısız: veritabanına ulaşılamadı \(kimlik: [^\n]*yayındaki sürüm değişmedi[^\n]*DATABASE_URL[^\n]*\n$/);
  assert.doesNotMatch(kimlik.err, SIZMAZ);
  // Çözülemeyen adres: parola günlüğe yazılmaz
  const bozuk = await betik("scripts/migrate.ts", { DATABASE_URL: `postgres://${GIZLI[0]}:${GIZLI[1]}@bozuk ad:5432/x` });
  assert.equal(bozuk.kod, 1);
  assert.match(bozuk.err, /^Migration uygulanamadı: veritabanına ulaşılamadı \(ayar: [^\n]*\n$/);
  assert.doesNotMatch(bozuk.out + bozuk.err, SIZMAZ);
  // Sıradan hata bugünkü gibi yazılır (sorgu ve sebebiyle)
  pg.sorguHatasi({ kod: "42501", ileti: "permission denied for function", onem: "ERROR", islev: "aclcheck_error" });
  const siradan = await betik("scripts/predeploy.ts", { ...canli, DATABASE_URL: pg.url });
  assert.equal(siradan.kod, 1);
  assert.match(siradan.err, /^Veritabanı hazırlığı başarısız: (?:DrizzleQueryError|Error): Failed query: select pg_try_advisory_lock/);
  assert.match(siradan.err, /code: '42501'/);
  pg.reddet(KOTA);
});

test("betiğin satırı: her sınıfın nedeni ve yapılacağı; bağlantı hatası değilse null", async () => {
  const { baglantiHatasiSatiri } = await import("../scripts/baglanti-hatasi");
  const kodlar: Record<KapaliSinifi, string> = { kota: "53000", dolu: "53300", kimlik: "28P01", adres: "ENOTFOUND", sertifika: "CERT_HAS_EXPIRED", ayar: "VERITABANI_ADRESI_YOK", yanit_yok: "CONNECT_TIMEOUT", baska: "57P03" };
  const satirlar = Object.entries(kodlar).map(([sinif, code]) => {
    const satir = baglantiHatasiSatiri(Object.assign(new Error("gizli ileti"), { code })) ?? "";
    assert.match(satir, new RegExp(`^veritabanına ulaşılamadı \\(${sinif}: [^\\n]+\\); yayındaki sürüm değişmedi\\. [^\\n]+\\.$`), satir);
    assert.doesNotMatch(satir, /gizli ileti/);
    // Vercel'in plan sayfasını yalnız dolan aylık hak açar; ötekilerde sahibi yanlış yere gönderirdi
    assert.equal(/Storage|Planı yükseltin/.test(satir), sinif === "kota", satir);
    // Düşen sorgu yalnız işin ortasında kopmuş olabilen bağlantıda bir şey söyler
    const sorgulu = baglantiHatasiSatiri(new DrizzleQueryError('alter table "urunler" add column x int', [], Object.assign(new Error("gizli ileti"), { code }))) ?? "";
    assert.equal(sorgulu.includes('; düşen sorgu: alter table "urunler" add column x int)'), sinif === "yanit_yok" || sinif === "baska", sorgulu);
    return satir;
  });
  assert.equal(new Set(satirlar).size, 8, "her sınıfın kendi satırı");
  assert.equal(baglantiHatasiSatiri(Object.assign(new Error("x"), { code: "42P01" })), null);
  assert.equal(baglantiHatasiSatiri(new Error("Migration eksik")), null);
});
