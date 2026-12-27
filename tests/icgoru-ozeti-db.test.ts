// İçgörülerin günlük yapay zekâ özeti (AI1 Katman 2) gerçek Postgres'te, sahte istemciyle (ağ yok): bugünün özeti yoksa bir
// kez yazılır ve saklanır, ikinci çağrı modeli çağırmaz; kapsamlar ve diller ayrı; içgörü yoksa, ayar kapalıysa ya da aylık tutar
// sınırı dolduysa çağrı yok; maliyet satırı ai_calls'a Haiku 5.5 ile düşer, istem ve yanıt yazılmaz; modele giden metinde
// bağlantı ve kişi verisi yok.
//
// Kendi geçici veritabanını açar (ICGORU_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: ICGORU_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/icgoru-ozeti-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { Icgoru } from "../src/lib/calc/icgoruler";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.ICGORU_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const DB_NAME = `laffogato_icgoru_ozet_${process.pid}`;
const DAY = "2026-12-04";

const item = (o: Partial<Icgoru> = {}): Icgoru => ({
  id: "ciro-hafta:tuzla",
  tur: "ciro-hafta",
  sube: null,
  baslik: "Tuzla: ciro geçen haftadan %18 düşük",
  konu: "ciro",
  rakam: "Bu hafta 120.000 ₺",
  neden: "Son 7 gün ile önceki 7 gün.",
  href: "/panel/kasa",
  bak: "Kasa raporu",
  onem: "yuksek",
  ton: "kotu",
  siddet: 1,
  ...o,
});

describe("içgörü özeti: veritabanında", { skip: !SERVER_URL && "ICGORU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let ozet: typeof import("../src/server/icgoru-ozeti");
  let claude: typeof import("../src/server/ai/claude");
  const calls: { model: string; system: unknown; task: string }[] = [];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    // Sahte istemci yalnız geliştirmede ve AI_REPLAY=1 iken devreye girer (src/server/ai/replay.ts); anahtar yok, ağ yok
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "icgoru-ozeti-testi-icin-en-az-otuz-iki-karakterlik-anahtar", NODE_ENV: "development", AI_REPLAY: "1" });
    delete process.env.ANTHROPIC_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    const replay = require("../src/server/ai/replay") as typeof import("../src/server/ai/replay");
    stub(require.resolve("../src/server/ai/replay"), {
      ...replay,
      replayClient: () => ({
        beta: {
          messages: {
            create: async (params: { model: string; system: unknown; messages: { content: unknown }[] }) => {
              const content = params.messages[0].content;
              const task = typeof content === "string" ? content : (content as { type: string; text?: string }[]).map((b) => b.text ?? "").join("");
              calls.push({ model: params.model, system: params.system, task });
              return {
                model: params.model,
                stop_reason: "end_turn",
                content: [{ type: "text", text: JSON.stringify({ ozet: task.includes("Bozuk") ? "kısa" : "Tuzla'da ciro geçen haftadan %18 düşük; kasa raporlarına ve kampanyalara bakın." }) }],
                usage: { input_tokens: 900, output_tokens: 120 },
              };
            },
          },
        },
      }),
    });
    claude = await import("../src/server/ai/claude");
    ozet = await import("../src/server/icgoru-ozeti");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("bir kez yazılır ve saklanır; ikinci çağrı modeli çağırmaz; kapsamlar ayrı; maliyet satırı Haiku 5.5", async () => {
    const run = (scope: string) => ozet.ensureInsightSummary({ scope, scopeName: scope === "hepsi" ? "Tümü" : "Tuzla", day: DAY, items: [item()], userId: null });
    assert.equal(await run("hepsi"), "yazildi");
    assert.equal(await run("hepsi"), "var");
    assert.equal(calls.length, 1, "ikinci açılışta çağrı yok");
    assert.equal(await run("tuzla"), "yazildi");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].model, "claude-haiku-5-5");
    assert.match(calls[0].task, /^Kapsam: Tümü\.\nNotlar:\n1\. \[yüksek\] Tuzla: ciro geçen haftadan %18 düşük — Bu hafta 120\.000 ₺\./);
    assert.ok(!calls[0].task.includes("/panel/"), "bağlantı gitmez");
    const saved = await ozet.loadInsightSummary("hepsi", DAY);
    assert.match(saved?.text ?? "", /^Tuzla'da ciro/);
    assert.equal(await ozet.loadInsightSummary("hepsi", "2026-12-05"), null, "ertesi gün yeniden yazılır");
    const rows = await db.select().from(s.aiCalls).where(eq(s.aiCalls.feature, "ozet"));
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.model === "claude-haiku-5-5" && r.status === "ok" && r.costUsd > 0 && r.costUsd < 0.01), JSON.stringify(rows.map((r) => [r.model, r.status, r.costUsd])));
    assert.ok(rows.every((r) => !JSON.stringify(r).includes("Tuzla'da ciro")), "yanıt ai_calls'a yazılmaz");
  });

  test("her dilin özeti kendi kaydında: Türkçesi varken İngilizcesi ayrıca yazılır, birbirinin yerine geçmez", async () => {
    const before = calls.length;
    const en = item({ baslik: "Tuzla: revenue fell 18%", rakam: "120,000 ₺ this week", neden: "Last 7 days and the 7 days before." });
    const run = (dil: "tr" | "en", scope: string) => ozet.ensureInsightSummary({ scope, scopeName: dil === "en" ? "All" : "Tümü", day: DAY, items: [dil === "en" ? en : item()], userId: null, dil });
    const turkcesi = await ozet.loadInsightSummary("hepsi", DAY);
    assert.ok(turkcesi);
    assert.equal(await ozet.loadInsightSummary("hepsi", DAY, "en"), null, "Türkçe özet İngilizce okuyana gösterilmez");
    assert.equal(await run("en", "hepsi"), "yazildi");
    assert.equal(await run("en", "hepsi"), "var");
    assert.equal(calls.length, before + 1);
    assert.match(calls.at(-1)!.task, /^Scope: All\.\nNotes:\n1\. \[high\] Tuzla: revenue fell 18%/);
    assert.match(JSON.stringify(calls.at(-1)!.system), /plain English/);
    assert.ok(!JSON.stringify(calls[0].system).includes("plain English"));
    assert.ok(await ozet.loadInsightSummary("hepsi", DAY, "en"));
    assert.deepEqual(await ozet.loadInsightSummary("hepsi", DAY), turkcesi, "Türkçe kayıt değişmedi");
    // Tersi: yalnız İngilizcesi yazılan kapsamın Türkçesi yok
    assert.equal(await run("en", "marina"), "yazildi");
    assert.equal(await ozet.loadInsightSummary("marina", DAY), null);
  });

  test("şubenin özetine nakit uyarısı girmez; başka not yoksa çağrı da yok", async () => {
    const nakit = item({ id: "nakit:sinar", tur: "nakit", baslik: "Sınar: nakit planı 5 gün sonra eksiye düşüyor" });
    const run = (scope: string, items: Icgoru[]) => ozet.ensureInsightSummary({ scope, scopeName: "Sınar", day: DAY, items, userId: null });
    const before = calls.length;
    assert.equal(await run("sinar", [nakit]), "bos");
    assert.equal(calls.length, before);
    assert.equal(await run("sinar", [nakit, item()]), "yazildi");
    assert.doesNotMatch(calls.at(-1)!.task, /nakit/);
    assert.match(calls.at(-1)!.task, /\n1\. \[yüksek\] Tuzla: ciro/);
  });

  test("bozuk yanıt kapsam başına günde en çok iki kez denenir; öbür kapsamın payı ayrı", async () => {
    const before = calls.length;
    const run = (scope: string, scopeName: string) => ozet.ensureInsightSummary({ scope, scopeName, day: DAY, items: [item()], userId: null });
    assert.equal(await run("bozuk", "Bozuk"), "hata");
    assert.equal(await run("bozuk", "Bozuk"), "hata");
    assert.equal(await run("bozuk", "Bozuk"), "deneme-bitti");
    assert.equal(calls.length, before + 2, "üçüncü açılışta model çağrılmadı");
    assert.equal(await ozet.loadInsightSummary("bozuk", DAY), null);
  });

  test("içgörü yoksa, ayar kapalıysa ya da aylık sınır dolduysa çağrı yok", async () => {
    const before = calls.length;
    assert.equal(await ozet.ensureInsightSummary({ scope: "marina", scopeName: "Marina", day: DAY, items: [], userId: null }), "bos");
    await claude.saveAiSettings({ insightSummary: false });
    assert.equal(await ozet.ensureInsightSummary({ scope: "marina", scopeName: "Marina", day: DAY, items: [item()], userId: null }), "kapali");
    await claude.saveAiSettings({ insightSummary: true });
    await db.insert(s.aiCalls).values({ feature: "ozet", model: "claude-haiku-5-5", status: "ok", costUsd: 1 });
    assert.equal(await ozet.ensureInsightSummary({ scope: "marina", scopeName: "Marina", day: DAY, items: [item()], userId: null }), "sinir");
    assert.equal(calls.length, before, "hiçbirinde model çağrılmadı");
  });
});
