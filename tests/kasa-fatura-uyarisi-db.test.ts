// Kasanın mal girişi formunda aynı gün fatura kalemi uyarısı (docs/ASILPOS.md › Kasadan mal girişi; docs/STOK-DEFTERI.md §10b),
// malzeme listesi ucu gerçek Postgres'te:
// - seviye söylemeyen kasaya yanıt bayt bayt bugünkü, fatura okuması hiç çağrılmaz;
// - `v=2`: yanıta yalnız `faturaKalemleri` eklenir (son alan): bugünün ve bir önceki günün, deftere girmiş fatura kalemi olan
//   etkin malzemeleri. Bekleyen fatura, öbür şubenin faturası, iade, daha eski gün ve pasif malzeme yok; kabul edilen eski
//   fatura kabul gününde;
// - gizlilik: gün ve malzeme kimliğinden başka hiçbir şey yok (tedarikçi, numara, miktar, tutar, satır sayısı);
// - fatura okuması düşer, donar ya da geç düşerse liste aynen gider, alan hiç yok; günlükte kimliksiz tek satır; süresi dolan
//   okumayı veritabanı da durdurur, bağlantı havuza döner;
// - giriş ucu değişmedi: uyarılan malzemenin girişi bugünkü gibi yazılır, bilinmeyen alan yine 400.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/kasa-fatura-uyarisi-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const DB_NAME = `laffogato_kasa_fatura_uyari_${process.pid}`;
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const NOW = new Date("2026-12-08T12:00:00+03:00");
const BUGUN = "2026-12-08";
const DUN = "2026-12-07";
const BASE = "https://ladmin.laffogato.net/api/panel/pos/stok";
/** Faturaların ayırt edici izleri: hiçbiri yanıtta geçmemeli */
const IZ = { supplier: "Örnek Kavurucu Tedarik", invoiceNo: "ORN-2026-77123", quantity: 7.25, netTotal: 8431.5 };

type Yanit = { status: number; body: Record<string, unknown> };
type Oku = (db: DB, branchId: string, now: Date) => Promise<string[]>;

describe("kasanın malzeme listesi: deftere girmiş fatura kalemlerinin günü", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let ep: typeof import("../src/server/asilpos/stok-girisi");
  const m = { cekirdek: 0, sut: 0, kakao: 0, seker: 0, cay: 0, eski: 0 };
  let satirNo = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kasa-fatura-uyarisi-testi-icin-en-az-otuz-iki-karakter" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    await db.insert(s.branches).values({ id: "magaza", name: "Örnek mağaza", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 9, businessType: "perakende", sector: "ev_yasam" }).onConflictDoNothing();
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    const malzeme = async (name: string, active = true) =>
      (await db.insert(s.ingredients).values({ name, category: "Örnek", unit: "gr", packagePrice: 100, packageSize: 1000, priceSource: "manual", countUnit: "KG", active }).returning({ id: s.ingredients.id }))[0].id;
    // Kimlik sırası ad sırasının tersi: yanıttaki kimlikler ad sırasıyla değil artan sırayla
    m.sut = await malzeme("Z örnek süt");
    m.cekirdek = await malzeme("Y örnek çekirdek");
    m.kakao = await malzeme("X örnek kakao");
    m.seker = await malzeme("V örnek şeker");
    m.cay = await malzeme("U örnek çay");
    m.eski = await malzeme("T kaldırılmış malzeme", false);
    await db.insert(s.parasutProductLinks).values(Object.entries(m).map(([k, id]) => ({ productKey: `p:${k}`, productName: `Örnek ürün ${k}`, ingredientId: id, factor: 1000 })));
    ep = await import("../src/server/asilpos/stok-girisi");

    await fatura({ date: BUGUN, kalemler: ["cekirdek", "sut", "eski"] });
    await fatura({ date: BUGUN, kalemler: ["cekirdek"] });
    await fatura({ date: DUN, kalemler: ["kakao"] });
    await fatura({ date: "2026-12-06", kalemler: ["seker"] });
    // İade (eksi kalem), öbür şubenin ve şubesi seçilmemiş fatura
    await fatura({ date: BUGUN, kalemler: ["cay"], isaret: -1 });
    await fatura({ date: BUGUN, kalemler: ["cay"], branchId: "tuzla" });
    await fatura({ date: BUGUN, kalemler: ["cay"], branchId: null });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Paraşüt'ten gelmiş fatura ve kalemleri (izli tedarikçi, numara, miktar ve tutarla) */
  async function fatura(p: { date: string; kalemler: (keyof typeof m)[]; branchId?: string | null; isaret?: 1 | -1 }): Promise<number> {
    const isaret = p.isaret ?? 1;
    const [inv] = await db
      .insert(s.invoices)
      .values({ date: p.date, supplier: IZ.supplier, invoiceNo: IZ.invoiceNo, category: "Hammadde & İçecek", amount: IZ.netTotal, payable: IZ.netTotal * 1.2, source: "parasut", origin: "parasut", branchId: p.branchId === undefined ? "marina" : p.branchId })
      .returning({ id: s.invoices.id });
    for (const k of p.kalemler)
      await db.insert(s.parasutBillLines).values({ invoiceId: inv.id, externalId: `l-${++satirNo}`, productKey: `p:${k}`, productName: `Örnek ürün ${k}`, unit: "KG", quantity: isaret * IZ.quantity, unitPrice: IZ.netTotal / IZ.quantity, netTotal: isaret * IZ.netTotal });
    return inv.id;
  }

  const istek = (yontem: "GET" | "POST", url: URL, o: { sube?: string; now?: Date; body?: string; imzasiz?: boolean } = {}) => {
    const now = o.now ?? NOW;
    const h = o.imzasiz ? { "x-laf-timestamp": null, "x-laf-signature": null } : signedHeaders(SECRET, yontem, url, o.body ?? "", now.getTime());
    return { branchId: o.sube ?? "marina", secret: SECRET, url, body: o.body ?? "", timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"], now };
  };
  const liste = (sorgu: string, deps?: { faturaGunleri?: Oku; sinirMs?: number }, o: Parameters<typeof istek>[2] = {}): Promise<Yanit> =>
    (ep.servePosStockIngredients as (...a: unknown[]) => Promise<Yanit>)(db, istek("GET", new URL(`${BASE}/malzemeler${sorgu}`), o), ...(deps ? [deps] : []));

  /** Günlük satırları (console.error); iş bitince eski hâline döner */
  const gunluk: string[] = [];
  const asilHata = console.error;
  const gunlukle = () => {
    console.error = (...a: unknown[]) => void gunluk.push(a.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : String(x))).join(" "));
  };
  afterEach(() => {
    console.error = asilHata;
    gunluk.length = 0;
  });

  /** Bugünkü yanıt, elle yazılmış metin: kurulu kasaların okuduğu alanlar ve sıra */
  const bugunkuMetin = () => {
    const kalem = (id: number, name: string) => `{"id":${id},"name":"${name}","category":"Örnek","units":[{"unit":"KG","factor":1000},{"unit":"gr","factor":1}]}`;
    return `{"version":1,"now":"${NOW.toISOString()}","faturali":true,"items":[${[
      kalem(m.cay, "U örnek çay"),
      kalem(m.seker, "V örnek şeker"),
      kalem(m.kakao, "X örnek kakao"),
      kalem(m.cekirdek, "Y örnek çekirdek"),
      kalem(m.sut, "Z örnek süt"),
    ].join(",")}]}`;
  };

  test("eski kasa: seviye yok, 1 ya da okunmuyor: yanıt bayt bayt bugünkü ve fatura okuması çağrılmaz", async () => {
    let cagri = 0;
    const casus: Oku = async () => {
      cagri++;
      return [];
    };
    for (const q of ["?sube=marina", "", "?sube=marina&v=1", "?sube=marina&v=", "?sube=marina&v=abc", "?sube=marina&v=2.0", "?sube=marina&v=1000"]) {
      const r = await liste(q, { faturaGunleri: casus });
      assert.equal(r.status, 200, q);
      assert.equal(JSON.stringify(r.body), bugunkuMetin(), q);
    }
    assert.equal(cagri, 0);
  });

  test("seviye 2: yalnız son alan eklenir; iki gün, deftere girmiş kalemin etkin malzemesi, artan ve tekil", async () => {
    const r = await liste("?sube=marina&v=2");
    assert.equal(r.status, 200);
    const eklenen = [
      { gun: BUGUN, malzemeler: [m.sut, m.cekirdek] },
      { gun: DUN, malzemeler: [m.kakao] },
    ];
    assert.ok(m.sut < m.cekirdek, "kimlikler artan");
    // Yanıtın kalanı bayt bayt bugünkü: yeni alan en sonda. Çay (iade, öbür şube, şubesiz fatura), şeker (iki gün önce) ve
    // kaldırılmış malzeme yok
    assert.equal(JSON.stringify(r.body), `${bugunkuMetin().slice(0, -1)},"faturaKalemleri":${JSON.stringify(eklenen)}}`);
    assert.equal(JSON.stringify((await liste("?sube=marina&v=9")).body), JSON.stringify(r.body), "bilinmeyen yüksek seviye 2 gibi");
  });

  test("gizlilik: yanıtta gün ve malzeme kimliğinden başka hiçbir şey yok; faturanın izleri ve satır sayısı gitmez", async () => {
    const r = await liste("?sube=marina&v=2");
    const alan = r.body.faturaKalemleri as Record<string, unknown>[];
    for (const g of alan) {
      assert.deepEqual(Object.keys(g), ["gun", "malzemeler"]);
      assert.match(String(g.gun), /^\d{4}-\d\d-\d\d$/);
      assert.ok((g.malzemeler as unknown[]).every((x) => Number.isInteger(x)), "yalnız kimlik");
    }
    const metin = JSON.stringify(r.body);
    for (const iz of [IZ.supplier, IZ.invoiceNo, String(IZ.quantity), String(IZ.netTotal), String(IZ.quantity * 1000), "Örnek ürün"]) assert.ok(!metin.includes(iz), iz);
    // Çekirdek bugün iki ayrı faturada: kimlik bir kez, sayı yok
    assert.equal((alan[0].malzemeler as number[]).filter((x) => x === m.cekirdek).length, 1);
    // Kaldırılmış malzemenin kimliği listede yoktu, burada da yok
    assert.ok(!alan.some((g) => (g.malzemeler as number[]).includes(m.eski)));
  });

  test("iş günü 05:00'te döner: gece yarısından sonra bugün hâlâ dünün günü; ertesi sabah günler kayar", async () => {
    const gunler = async (now: string) => ((await liste("?sube=marina&v=2", undefined, { now: new Date(now) })).body.faturaKalemleri as { gun: string; malzemeler: number[] }[]).map((g) => [g.gun, g.malzemeler]);
    assert.deepEqual(await gunler("2026-12-09T03:00:00+03:00"), [[BUGUN, [m.sut, m.cekirdek]], [DUN, [m.kakao]]]);
    assert.deepEqual(await gunler("2026-12-09T05:30:00+03:00"), [["2026-12-09", []], [BUGUN, [m.sut, m.cekirdek]]]);
  });

  test("yalnız kendi şubesi; denetim sırası aynı: imzasız 401, başka şube 409, mağaza 409; hiçbirinde fatura okunmaz", async () => {
    const tuzla = (await liste("?sube=tuzla&v=2", undefined, { sube: "tuzla" })).body.faturaKalemleri;
    assert.deepEqual(tuzla, [{ gun: BUGUN, malzemeler: [m.cay] }, { gun: DUN, malzemeler: [] }]);
    let cagri = 0;
    const casus: Oku = async () => {
      cagri++;
      return [];
    };
    const deps = { faturaGunleri: casus };
    assert.deepEqual(await liste("?sube=marina&v=2", deps, { imzasiz: true }), { status: 401, body: { error: "unauthorized" } });
    assert.deepEqual(await liste("?sube=tuzla&v=2", deps), { status: 409, body: { error: "wrong_branch", sube: "tuzla", expected: "marina" } });
    assert.deepEqual(await liste("?sube=magaza&v=2", deps, { sube: "magaza" }), { status: 409, body: { error: "perakende_sube" } });
    assert.equal(cagri, 0);
  });

  test("okuma düşerse liste aynen gider, alan yok; günlükte tek satır, şube ve malzeme yazılmaz", async () => {
    gunlukle();
    const hata = () => new Error('Failed query: select "id" from "invoices"\nparams: marina,2026-12-08', { cause: Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }) });
    const dusen: Oku[] = [
      async () => {
        throw hata();
      },
      // Söz dönmeden düşen okuma
      (() => {
        throw hata();
      }) as unknown as Oku,
    ];
    for (const faturaGunleri of dusen) {
      gunluk.length = 0;
      const r = await liste("?sube=marina&v=2", { faturaGunleri });
      assert.equal(r.status, 200);
      assert.equal(JSON.stringify(r.body), bugunkuMetin());
      assert.equal(gunluk.length, 1, gunluk.join("\n"));
      assert.match(gunluk[0], /^\[asilpos stok\] [^\n]*statement timeout$/, "asıl neden, tek satır");
      assert.doesNotMatch(gunluk[0], /marina|2026-12-08|params/);
    }
  });

  test("okuma donarsa ya da çok uzarsa liste süre dolunca aynen gider; geç gelen hata süreci düşürmez", { timeout: 15_000 }, async () => {
    gunlukle();
    const basla = performance.now();
    const donan = await liste("?sube=marina&v=2", { faturaGunleri: () => new Promise<string[]>(() => {}), sinirMs: 60 });
    assert.equal(JSON.stringify(donan.body), bugunkuMetin());
    assert.ok(performance.now() - basla < 3_000, "süre sınırı işler");
    assert.equal(gunluk.length, 1);
    let dusur: (e: Error) => void = () => {};
    const gec = new Promise<string[]>((_, r) => (dusur = r));
    const r = await liste("?sube=marina&v=2", { faturaGunleri: () => gec, sinirMs: 30 });
    assert.equal(JSON.stringify(r.body), bugunkuMetin());
    // Yakalanmayan söz testi düşürürdü
    dusur(new Error("geç kalan hata"));
    await new Promise((x) => setTimeout(x, 20));
    assert.ok(ep.POS_FATURA_OKUMA_SINIRI_MS > 0 && ep.POS_FATURA_OKUMA_SINIRI_MS <= 4_000, "kasa yanıtı 10 sn bekler");
  });

  test("fatura kalemleri kilitliyken okumayı veritabanı da durdurur: bağlantı havuza döner, sonraki istek (eski kasanınki de) beklemez", { timeout: 60_000 }, async () => {
    gunlukle();
    const sureli = (p: Promise<Yanit>) => Promise.race([p, new Promise<null>((x) => setTimeout(() => x(null), 6_000).unref())]);
    const kilitleyen = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const bekleyen = async () => (await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`)[0].n as number;
    try {
      await kilitleyen.unsafe("begin; lock table parasut_bill_lines in access exclusive mode");
      // Havuz 5 bağlantıdır (DB_POOL_MAX): bağlantısını bırakmayan okumayla altı istek hepsini tüketirdi
      const yanitlar = await Promise.all(Array.from({ length: 6 }, () => sureli(liste("?sube=marina&v=2", { sinirMs: 400 }))));
      assert.deepEqual(yanitlar.map((r) => r && JSON.stringify(r.body)), Array(6).fill(bugunkuMetin()), "liste kilitte de gider, alan yok");
      const eski = await sureli(liste("?sube=marina"));
      assert.equal(eski && JSON.stringify(eski.body), bugunkuMetin(), "seviye söylemeyen kasanın isteği bağlantı bekledi");
      assert.equal(gunluk.length, 6, gunluk.join("\n"));
      for (const g of gunluk) assert.doesNotMatch(g, /\n|marina|2026-12-0|params/);
      // Kilit sürerken veritabanında bırakılmış okuma kalmaz
      let kalan = await bekleyen();
      for (let i = 0; kalan && i < 30; i++) {
        await new Promise((x) => setTimeout(x, 100));
        kalan = await bekleyen();
      }
      assert.equal(kalan, 0, "süresi dolan okuma hâlâ kilitte bekliyor");
    } finally {
      await kilitleyen.unsafe("rollback");
      await kilitleyen.end();
    }
    // Kilit kalkınca alan yeniden gelir; süre sınırı havuzun hiçbir bağlantısında kalmaz (sunucunun kendi değeri)
    assert.deepEqual((await liste("?sube=marina&v=2")).body.faturaKalemleri, [{ gun: BUGUN, malzemeler: [m.sut, m.cekirdek] }, { gun: DUN, malzemeler: [m.kakao] }]);
    const [sunucununki] = await admin`show statement_timeout`;
    const havuz = await Promise.all(Array.from({ length: 5 }, () => db.execute(sql`select current_setting('statement_timeout') as sinir, pg_sleep(0.05)`)));
    assert.deepEqual(havuz.map(([r]) => r.sinir), Array(5).fill(sunucununki.statement_timeout));
  });

  test("okuma malzeme listesinin yanında başlar, listeyi beklemez; süresinde biten yavaş okuma yazılır, tanınmayan anahtar atılır", async () => {
    let basla: () => void = () => {};
    const basladi = new Promise<void>((x) => (basla = x));
    // Malzeme sorgusunun yanıtı, fatura okuması başlayana dek bekletilir: okuma listeden sonra başlasaydı ikisi de beklerdi
    const bekleten = new Proxy(db, {
      get(t, k, r) {
        if (k !== "select") return Reflect.get(t, k, r);
        return (...a: unknown[]) => {
          const b = (t.select as (...x: unknown[]) => { from: (tablo: unknown) => { then: (...x: unknown[]) => unknown } })(...a);
          const from = b.from.bind(b);
          b.from = (tablo) => {
            const q = from(tablo);
            if (tablo !== s.ingredients) return q;
            const then = q.then.bind(q);
            q.then = (...x: unknown[]) => basladi.then(() => then(...x));
            return q;
          };
          return b;
        };
      },
    });
    const yavas: Oku = () => {
      basla();
      return new Promise((x) => setTimeout(() => x([`${BUGUN}|${m.sut}`, `${BUGUN}|999999`, "bozuk"]), 80));
    };
    const istegi = ep.servePosStockIngredients as (...a: unknown[]) => Promise<Yanit>;
    const r = await Promise.race([
      istegi(bekleten, istek("GET", new URL(`${BASE}/malzemeler?sube=marina&v=2`)), { faturaGunleri: yavas }),
      new Promise<null>((x) => setTimeout(() => x(null), 3_000).unref()),
    ]);
    assert.ok(r, "fatura okuması listeden sonra başladı");
    assert.deepEqual(r.body.faturaKalemleri, [{ gun: BUGUN, malzemeler: [m.sut] }, { gun: DUN, malzemeler: [] }]);
  });

  test("\"Stoğa ekle\" bekleyen fatura yok; kabul edilen eski fatura kabul gününde, kendi tarihinde değil", async () => {
    const { STOCK_LEDGER_GROUP } = await import("../src/lib/branch-settings/groups");
    await db.insert(s.branchSettings).values({ branchId: "marina", grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [{ from: "2026-11-01", on: false }] }, updatedBy: "test" });
    const oku = async () => (await liste("?sube=marina&v=2")).body.faturaKalemleri;
    assert.deepEqual(await oku(), [{ gun: BUGUN, malzemeler: [] }, { gun: DUN, malzemeler: [] }], "hepsi bekliyor");
    const eski = await fatura({ date: "2026-11-20", kalemler: ["seker"] });
    await db.insert(s.stockInvoiceAccepts).values({ invoiceId: eski, branchId: "marina", acceptedOn: BUGUN, acceptedBy: "test" });
    assert.deepEqual(await oku(), [{ gun: BUGUN, malzemeler: [m.seker] }, { gun: DUN, malzemeler: [] }]);
    // Sürekli stok faturanın tarihinden sonra açıldıysa fatura defterde yok, uyarı da yok
    await db.insert(s.stockLedgerPeriods).values({ branchId: "marina", openingCountMonth: "2026-11", startsOn: "2026-12-01", status: "acik", createdBy: "test" });
    assert.deepEqual(await oku(), [{ gun: BUGUN, malzemeler: [] }, { gun: DUN, malzemeler: [] }]);
    await db.update(s.branchSettings).set({ value: {} }).where(eq(s.branchSettings.branchId, "marina"));
    assert.deepEqual(await oku(), [{ gun: BUGUN, malzemeler: [m.sut, m.cekirdek] }, { gun: DUN, malzemeler: [m.kakao] }]);
  });

  test("giriş ucu değişmedi: uyarılan malzemenin girişi bugünkü gibi yazılır; yanıtında uyarı yok, gövdede bilinmeyen alan 400", async () => {
    const gonder = (govde: Record<string, unknown>, sorgu = "?sube=marina") => {
      const body = JSON.stringify(govde);
      const url = new URL(`${BASE}/giris${sorgu}`);
      return ep.receivePosStockEntry(istek("POST", url, { body }), { db, limiter: { hit: () => true } });
    };
    const kayit = { sube: "marina", gun: BUGUN, anahtar: "ornek-kayit-0001", kisi: "Deneme", kalemler: [{ malzeme: m.cekirdek, miktar: 2, birim: "KG", carpan: 1000 }] };
    const r = await gonder(kayit);
    assert.deepEqual([r.status, r.body], [200, { ok: true, kayit: 1, tekrar: false }]);
    const [row] = await db.select().from(s.stockEntries).where(eq(s.stockEntries.clientKey, "kasa:marina:ornek-kayit-0001:0"));
    assert.deepEqual([row.qty, row.date, row.amount, row.note, row.invoiceId], [2000, BUGUN, null, null, null]);
    assert.deepEqual((await gonder({ ...kayit, anahtar: "ornek-kayit-0002", faturaKalemi: true })).body.error, "invalid");
    assert.equal((await db.select().from(s.stockEntries)).length, 1);
    // Kendi girişi uyarıyı değiştirmez: uyarı yalnız faturadan
    assert.deepEqual((await liste("?sube=marina&v=2")).body.faturaKalemleri, [{ gun: BUGUN, malzemeler: [m.sut, m.cekirdek] }, { gun: DUN, malzemeler: [m.kakao] }]);
  });
});
