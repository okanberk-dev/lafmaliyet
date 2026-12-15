// Önceki gün iadeleri (KP-17 c, panel): kafenin (Tuzla, Marina) iadeler bloğu olmayan gün sonu gerçek Postgres'te bugünkü
// gibi kabul edilir, saklanır ve okunur. Çıktılar iade işinden ÖNCEKİ koddan yazıldı (tests/helpers/iade-sabit.ts); bu test
// ve dosyaları DEĞİŞMEZ. Saf eşi: tests/iade-kafe-sabit.test.ts.
//
// Kapsam: gövdenin yazımı (storePosDay: pos_day_reports'un bugünkü sütunları, günün satırları, sürüm geçmişi), Kasa
// raporunun okuyucuları (loadAsilposDay: ön doldurma; loadKasaAsilposDays; loadAsilposDayDetail: AsilPOS gün ekranı),
// gün sonu otomasyonu (runAsilposDayEnd: kendiliğinden yazılan Kasa raporu, olması gereken, fark ve gün sonu e-postası),
// kayıtlı raporun metni (reportTextSections) ve Satışlar'ın ay okuması (loadAsilposMonthSales).
//
// Kendi geçici veritabanını açar (IADE_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: IADE_TEST_DATABASE_URL=postgres://ci:ci@localhost:5432/postgres npx tsx --test tests/iade-kafe-sabit-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { and, asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { parsePosDay } from "../src/lib/asilpos/day";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { sabit } from "./helpers/iade-sabit";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.IADE_TEST_DATABASE_URL;
const DB_NAME = `laffogato_iade_sabit_${process.pid}`;
/** 27 Ekim 2026 00:30 (iş günü hâlâ 26 Ekim): altın gövdenin günü */
const NOW = new Date("2026-10-27T00:30:00+03:00");
const DAY = "2026-10-26";
const SWITCH = "2026-10-01";
const GOVDE = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/asilpos-gun.golden.json"), "utf8")) as Record<string, unknown>;
/** Şubenin gövdesi: Tuzla'nın kasa hareketleri kendi kimlikleriyle (iki kasa aynı kimliği yazmaz) */
const govdeOf = (sube: string) => ({
  ...GOVDE,
  sube,
  cashMoves: (GOVDE.cashMoves as { id: string }[]).map((m) => (sube === "tuzla" ? { ...m, id: `${m.id.slice(0, -1)}T` } : m)),
});
const SUBELER = [
  { id: "tuzla", name: "Tuzla" },
  { id: "marina", name: "Marina" },
] as const;

describe("kafe sabit: iadeler bloğu olmayan gün veritabanında bugünkü gibi", { skip: !SERVER_URL && "IADE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  const sent: { to: string[]; subject: string; text: string; html: string }[] = [];
  const realFetch = globalThis.fetch;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    // Metin sıralaması sunucunun varsayılanından bağımsız: sabit dosyalar bayt sırasıyla (C.UTF-8) yazıldı; en_US ya da ICU
    // sunucuda "ÇAY" C'nin yanına düşer. Sağlayıcı açıkça libc: ICU varsayılanlı sunucuda yalnız LOCALE verilirse veritabanı
    // ICU kalır ve "C.UTF-8"i tanımayıp dil duyarlı sıralar
    await admin.unsafe(`CREATE DATABASE ${DB_NAME} TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER libc LOCALE 'C.UTF-8'`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "iade-sabit-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      RESEND_API_KEY: "re_test_iade_sabit",
    });
    delete process.env.LAFFOGATO_URL;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    // İki şubenin kasası AsilPOS (canlıdaki gibi), geçiş günü ayın başı
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    for (const b of SUBELER) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b.id, { switchDay: SWITCH }, "İade sabit testi"));
    const { saveCashSettings } = await import("../src/server/data/cash-reports");
    await saveCashSettings({ recipients: ["sahip@ornek.com"], emailEnabled: true, whatsapp: null }, "tuzla");
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const href = String(input instanceof Request ? input.url : input);
      if (href.startsWith("https://api.resend.com/")) {
        const body = JSON.parse(String(init?.body)) as { to: string[]; subject: string; text: string; html: string };
        sent.push({ to: body.to, subject: body.subject, text: body.text, html: body.html });
        return new Response(JSON.stringify({ id: `em_${sent.length}` }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return realFetch(input, init);
    }) as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  for (const b of SUBELER) {
    test(`${b.name}: gün kabul edilir ve bugünkü sütunlarıyla saklanır`, async () => {
      const { storePosDay } = await import("../src/server/asilpos/ingest");
      const parsed = parsePosDay(JSON.stringify(govdeOf(b.id)), NOW);
      assert.ok(parsed.ok, "gövde geçerli");
      const r = await storePosDay(db, parsed.data, NOW, b.id);
      const r2 = s.posDayReports;
      const [row] = await db
        .select({
          date: r2.date,
          branchId: r2.branchId,
          z: r2.z,
          payments: r2.payments,
          ikram: r2.ikram,
          bankPos: r2.bankPos,
          offDevice: r2.offDevice,
          refunds: r2.refunds,
          iptal: r2.iptal,
          correction: r2.correction,
          cashMoves: r2.cashMoves,
          companyCardExpenses: r2.companyCardExpenses,
          okc: r2.okc,
          collections: r2.collections,
          shiftCounts: r2.shiftCounts,
          discountLines: r2.discountLines,
          revision: r2.revision,
          workedStaff: r2.workedStaff,
          source: r2.source,
          receivedAt: r2.receivedAt,
        })
        .from(r2)
        .where(and(eq(r2.date, DAY), eq(r2.branchId, b.id)));
      const sales = await db
        .select({ posName: s.posDailySales.posName, productId: s.posDailySales.productId, qty: s.posDailySales.qty, revenue: s.posDailySales.revenue, gross: s.posDailySales.gross, isAddon: s.posDailySales.isAddon, isService: s.posDailySales.isService, listPrices: s.posDailySales.listPrices })
        .from(s.posDailySales)
        .where(and(eq(s.posDailySales.date, DAY), eq(s.posDailySales.branchId, b.id)))
        .orderBy(asc(s.posDailySales.posName));
      const revs = await db
        .select({ revision: s.posDayRevisions.revision, zNo: s.posDayRevisions.zNo, correction: s.posDayRevisions.correction, body: s.posDayRevisions.body })
        .from(s.posDayRevisions)
        .where(and(eq(s.posDayRevisions.date, DAY), eq(s.posDayRevisions.branchId, b.id)));
      // Sürüm geçmişinin gövdesi jsonb: anahtar sırası Postgres'in; metin olarak karşılaştırılır
      sabit(`db/${b.id}/kabul`, { sonuc: r, ozet: row, satirlar: sales, gecmis: revs.map((x) => ({ ...x, body: JSON.stringify(x.body) })) });
    });

    test(`${b.name}: Kasa raporunun okuyucuları ve AsilPOS gün ekranı`, async () => {
      const day = await import("../src/server/data/asilpos-day");
      const tek = await day.loadAsilposDay(DAY, db, b.id);
      const kasa = await day.loadKasaAsilpos(DAY, db, b.id);
      const ay = await day.loadKasaAsilposDays("2026-10-01", "2026-10-31", db);
      const detay = await day.loadAsilposDayDetail(DAY, db, b.id);
      sabit(`db/${b.id}/okuyucular`, { tek, kasa, ay: ay(DAY, b.id), detay });
    });

    test(`${b.name}: gün sonu otomasyonu (rapor, olması gereken, fark, e-posta) ve kayıtlı raporun metni`, async () => {
      const gun = await import("../src/server/asilpos/gun-sonu");
      const { computeCash } = await import("../src/lib/cash-report");
      const { reportTextSections } = await import("../src/server/cash/report-email");
      const bas = sent.length;
      const sonuc = await gun.runAsilposDayEnd(db, DAY, b.id, NOW, { noPavoWait: true });
      const [rep] = await db.select().from(s.cashReports).where(and(eq(s.cashReports.date, DAY), eq(s.cashReports.branchId, b.id)));
      assert.ok(rep, "rapor yazıldı");
      // Kimlik ve damgalar (veritabanının saati) dışında bütün sütunlar. Sabitten sonra gelen, kafede hep boş sütun (mobil
      // para, P8a-3: yalnız Kenya) burada boş olduğu denetlenip dökümden çıkar: sabit dosyalar değişmez
      const SONRADAN = ["mobileMoney"] as const;
      for (const k of SONRADAN) assert.equal(rep[k], null, `${k} kafede boş`);
      const alanlar = Object.fromEntries(Object.entries(rep).filter(([k]) => !["id", "createdAt", "updatedAt", "emailedAt", ...SONRADAN].includes(k)));
      const c = computeCash(rep);
      const [durum] = await db.select({ autoValues: s.asilposDayEnds.autoValues, missing: s.asilposDayEnds.missing }).from(s.asilposDayEnds).where(and(eq(s.asilposDayEnds.date, DAY), eq(s.asilposDayEnds.branchId, b.id)));
      sabit(`db/${b.id}/gun-sonu`, {
        sonuc,
        rapor: alanlar,
        beklenen: c.expectedCash,
        fark: c.cashDiff,
        durum,
        epostalar: sent.slice(bas).map((m) => ({ to: m.to, subject: m.subject, text: m.text, html: m.html })),
        metin: await reportTextSections(rep, b.name, ANA_PARA_BICIMI),
      });
    });
  }

  test("Satışlar: ayın AsilPOS okuması (Tuzla, Marina, Tümü)", async () => {
    const { loadAsilposMonthSales } = await import("../src/server/data/asilpos-sales");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const froms = { tuzla: SWITCH, marina: SWITCH };
    const out: Record<string, unknown> = {};
    for (const scope of ["tuzla", "marina", "hepsi"]) out[scope] = await withBranchScope(scope, () => loadAsilposMonthSales(db, froms));
    sabit("db/satislar", out);
  });
});
