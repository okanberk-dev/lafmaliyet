// Ayarlar › Asistan'daki kurulum düğmesi gerçek Postgres'te (src/server/actions/asistan-ses.ts, kurulum-sunucu.ts;
// docs/ASISTAN-SES.md › Kurulum): yalnız asıl yönetici; önizleme yazmaz; uygulama kaydı, kilidi ve işlem geçmişini yazar;
// kart "Güncelleme var"ı ElevenLabs'e sormadan bilir. SDK gerçek, ağ sahte (tests/helpers/sahte-elevenlabs-http.ts).
//
// ASISTAN_SES_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_kurulum_<pid>)
// açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/postgres npm run test:db -- tests/asistan-ses-kurulum-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import type { Role } from "../src/lib/constants";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { SahteElevenLabsHttp } from "./helpers/sahte-elevenlabs-http";

const SERVER_URL = process.env.ASISTAN_SES_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_kurulum_${process.pid}`;
const ARAC_GIZLI = "db-testi-arac-gizli-degeri-en-az-otuz-iki-karakter";
const API = "sahte-api-anahtari-SIZMAMALI";
const AJAN = "agent_panel";
const ASIL = { id: 0, name: "Ada", email: "sahip@test.local", role: "admin" as Role, branchId: null as string | null, subeKapsami: null as string[] | null, anaIsletme: false };

describe("Asistan kurulumu: düğmenin sunucu tarafı", { skip: !SERVER_URL && "ASISTAN_SES_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let eylem: typeof import("../src/server/actions/asistan-ses");
  let sunucu: typeof import("../src/server/asistan-ses/kurulum-sunucu");
  let me = { ...ASIL };
  let el = new SahteElevenLabsHttp();
  const asilFetch = globalThis.fetch;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "asistan-kurulum-testi-icin-en-az-otuz-iki-karakter",
      AGENT_TOOL_SECRET: ARAC_GIZLI,
      ELEVENLABS_API_KEY: API,
      ELEVENLABS_PANEL_AGENT_ID: AJAN,
      ASISTAN_SES_KOKU: "https://panel.ornek.test",
      LADMIN_ANA_ADMIN: ASIL.email,
      VERCEL_ENV: "production",
    });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    // Gerçek kapı (requireAdmin) yönetici olmayanı ve sınıfsız çağrıda şubelerle sınırlı yöneticiyi yönlendirir
    stub(require.resolve("../src/server/auth/dal"), {
      requireAdmin: async () => {
        if (me.role !== "admin" || me.subeKapsami) throw new Error("NEXT_REDIRECT yetkisiz");
        return { ...me };
      },
      requireUser: async () => ({ ...me }),
      ...dalCapabilities(async () => ({ ...me })),
      getCurrentUser: async () => ({ ...me }),
    });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const [u] = await db.insert(s.users).values({ email: ASIL.email, name: ASIL.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    ASIL.id = u.id;
    eylem = await import("../src/server/actions/asistan-ses");
    sunucu = await import("../src/server/asistan-ses/kurulum-sunucu");
  });

  beforeEach(async () => {
    me = { ...ASIL };
    el = new SahteElevenLabsHttp();
    el.ajanEkle(AJAN, "Panel Asistanı", { agent: { language: "tr", prompt: { prompt: "eski", llm: "claude-sonnet-5-5", tool_ids: [] } }, tts: { model_id: "eleven_v4_turbo", voice_id: "sahibin-sesi" } });
    globalThis.fetch = el.fetch;
    process.env.VERCEL_ENV = "production";
    await db.delete(s.integrationState);
  });

  after(async () => {
    globalThis.fetch = asilFetch;
    await (await import("../src/server/db")).getDb().$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const fark = async () => {
    const r = await eylem.asistanKurulumunuOnizle();
    assert.ok(r.ok && r.data.durum === "fark", `önizleme fark bulmalı: ${JSON.stringify(r)}`);
    return r.data;
  };

  test("önizleme, uygulama ve kart: yazılan ajan geri okunur, kayıt ve işlem geçmişi yazılır, gizli değer hiçbir yerde yok", async () => {
    assert.equal((await sunucu.kurulumKarti(me)).durum, "kurulmadi");
    const o = await fark();
    assert.equal(el.yazmalar.length, 0, "önizleme yazmaz");
    const u = await eylem.asistanKurulumunuUygula(o.parmakIzi);
    assert.ok(u.ok && u.data.durum === "tamam", JSON.stringify(u));
    for (const y of el.yazmalar) assert.match(y.yol, /^\/v1\/convai\/(secrets|tools|agents\/agent_panel)$/);
    const ajan = el.ajanlar.get(AJAN)!;
    const cc = ajan.conversation_config as Record<string, Record<string, unknown>>;
    assert.equal(cc.tts.voice_id, "sahibin-sesi");
    assert.deepEqual((ajan.platform_settings as Record<string, unknown>).privacy, { record_voice: false, retention_days: 90 });
    // Kart: istek atmadan güncel; kodun imzası değişince "Güncelleme var"
    const istek = el.istekler.length;
    const kart = await sunucu.kurulumKarti(me);
    assert.deepEqual([kart.durum, kart.kisi, kart.kullanilan!.llm, kart.engel, kart.yetkili], ["guncel", "Ada", "claude-opus-5-5", null, true]);
    const [kayit] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "asistan.kurulum"));
    await db.update(s.integrationState).set({ value: { ...(kayit.value as object), imza: "eski" } }).where(eq(s.integrationState.key, "asistan.kurulum"));
    assert.equal((await sunucu.kurulumKarti(me)).durum, "guncellemeVar");
    assert.equal(el.istekler.length, istek, "kart ElevenLabs'e sormaz");
    // Araç gizli değeri değişince kart sormadan uyarır
    assert.equal(kart.gizliDegisti, false);
    process.env.AGENT_TOOL_SECRET = `${ARAC_GIZLI}-yeni`;
    const g = await sunucu.kurulumKarti(me);
    assert.deepEqual([g.durum, g.gizliDegisti], ["guncellemeVar", true]);
    process.env.AGENT_TOOL_SECRET = ARAC_GIZLI;
    assert.equal(el.istekler.length, istek);
    // Yeniden önizleme: fark yok, imza yenilenir
    const o2 = await eylem.asistanKurulumunuOnizle();
    assert.ok(o2.ok && o2.data.durum === "guncel", JSON.stringify(o2));
    assert.equal((await sunucu.kurulumKarti(me)).durum, "guncel");
    const gecmis = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Asistan ayarı"));
    assert.deepEqual(gecmis.map((g) => [g.userName, g.detail]), [["Ada", "sesli asistanın kurulumu güncellendi"]]);
    const hepsi = JSON.stringify([o, u, o2, kart, await db.select().from(s.integrationState), gecmis]);
    for (const g of [ARAC_GIZLI, API]) assert.ok(!hepsi.includes(g), "gizli değer sızmaz");
    assert.ok(!JSON.stringify([o, u, o2, kart]).includes(AJAN), "ajan kimliği ekrana gitmez");
  });

  test("öteki yönetici, müdür ve şubelerle sınırlı yönetici çağıramaz; önizleme dağıtımında ve bozuk parmak izinde istek gitmez", async () => {
    me = { ...ASIL, email: "oteki@test.local" };
    for (const r of [await eylem.asistanKurulumunuOnizle(), await eylem.asistanKurulumunuUygula("a".repeat(64))]) {
      assert.deepEqual(r, { ok: false, error: "Bu işlemi yalnız asıl yönetici yapar: sesli asistanı kurmak ve güncellemek" });
    }
    assert.equal((await sunucu.kurulumKarti(me)).yetkili, false);
    for (const over of [{ role: "manager", branchId: "x" }, { role: "staff" }, { subeKapsami: ["x"] }] as Partial<typeof ASIL>[]) {
      me = { ...ASIL, ...over };
      assert.equal((await eylem.asistanKurulumunuOnizle()).ok, false, JSON.stringify(over));
      assert.equal((await eylem.asistanKurulumunuUygula("a".repeat(64))).ok, false, JSON.stringify(over));
    }
    me = { ...ASIL };
    assert.equal((await eylem.asistanKurulumunuUygula("x")).ok, false);
    process.env.VERCEL_ENV = "preview";
    const r = await eylem.asistanKurulumunuOnizle();
    assert.ok(!r.ok && /yalnız canlı panelden/.test(r.error), JSON.stringify(r));
    assert.equal((await sunucu.kurulumKarti(me)).engel, "onizleme");
    // Hiçbir adres tanımlı değilken kart yine açılır; canlıda düğmeyi "kok" kapatır, adres uydurulmaz
    const { ASISTAN_SES_KOKU: kok, APP_URL: app, VERCEL_PROJECT_PRODUCTION_URL: uretim } = process.env;
    for (const k of ["ASISTAN_SES_KOKU", "APP_URL", "VERCEL_PROJECT_PRODUCTION_URL"]) delete process.env[k];
    assert.equal((await sunucu.kurulumKarti(me)).engel, "onizleme");
    process.env.VERCEL_ENV = "production";
    assert.equal((await sunucu.kurulumKarti(me)).engel, "kok");
    const k = await eylem.asistanKurulumunuOnizle();
    assert.ok(!k.ok && /APP_URL/.test(k.error), JSON.stringify(k));
    process.env.ASISTAN_SES_KOKU = kok;
    if (app !== undefined) process.env.APP_URL = app;
    if (uretim !== undefined) process.env.VERCEL_PROJECT_PRODUCTION_URL = uretim;
    assert.equal(el.istekler.length, 0);
  });

  test("kilit: aynı anda iki onaydan biri yazar; süresi geçmiş kilit devralınır; iş bitince kilit kalkar", async () => {
    const o = await fark();
    const ikisi = await Promise.all([eylem.asistanKurulumunuUygula(o.parmakIzi), eylem.asistanKurulumunuUygula(o.parmakIzi)]);
    assert.deepEqual(ikisi.map((r) => (r.ok ? r.data.durum : r.error)).sort(), ["mesgul", "tamam"]);
    const kilit = () => db.select().from(s.integrationState).where(eq(s.integrationState.key, "asistan.kurulum.kilit"));
    assert.equal((await kilit()).length, 0);
    await db.insert(s.integrationState).values({ key: "asistan.kurulum.kilit", value: { no: "eski", bitis: "2020-01-01T00:00:00.000Z" } });
    const r = await eylem.asistanKurulumunuUygula(o.parmakIzi);
    assert.ok(r.ok && r.data.durum === "tamam", JSON.stringify(r));
    await db.insert(s.integrationState).values({ key: "asistan.kurulum.kilit", value: { no: "x", bitis: new Date(Date.now() + 60_000).toISOString() } });
    const m = await eylem.asistanKurulumunuUygula(o.parmakIzi);
    assert.ok(m.ok && m.data.durum === "mesgul", JSON.stringify(m));
    assert.equal((await kilit()).length, 1, "başkasının kilidine dokunulmaz");
  });

  test("dinleme sözcükleri şube ve ürün adları; İngilizce görüşme dili yalnız bu kurulumun ajanında açılır", async () => {
    const { sesOturumDeps: oturumDeps } = await import("../src/server/asistan-ses/varsayilan");
    assert.equal(await oturumDeps.dilSecimi!(AJAN), false, "kurulum kaydı yokken dil gönderilmez");
    const o = await fark();
    await eylem.asistanKurulumunuUygula(o.parmakIzi);
    const asr = (el.ajanlar.get(AJAN)!.conversation_config as Record<string, { keywords?: string[] }>).asr;
    assert.ok(asr.keywords!.includes(DEFAULT_BRANCHES[0].name), JSON.stringify(asr));
    assert.ok(asr.keywords!.length <= 50);
    assert.equal(await oturumDeps.dilSecimi!(AJAN), true);
    assert.equal(await oturumDeps.dilSecimi!("agent_baska"), false);
  });
});
