// E-postanın markası ve şube hesabının adı, gerçek Postgres'te ve gerçek gönderim yollarıyla (docs/BILDIRIMLER.md ›
// E-postanın markası; src/lib/eposta-marka.ts). Resend'e giden istek yakalanır: Kenya mağazasına kilitli kişiye giden
// kurulum, davet, parola, "Parolamı unuttum", vardiya, kontrol listesi, yeni cihaz e-postasında ve gönderen adında L'Affogato yok; Tuzla'nın
// ve şubesiz hesabınki bugünkü gibi. Şube kurulumunda açılan hesap İngilizce şubede yalnız şubenin adını, Türkçe şubede
// "<ad> şubesi" adını alır; kurulum sonucu beklenen Uzaktan anahtarını söyler.
//
// EPOSTA_MARKA_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/eposta-marka-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { addDays, todayTR } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.EPOSTA_MARKA_TEST_DATABASE_URL;
const DB_NAME = `lm_eposta_marka_${process.pid}`;
const ASIL = "asil@ornek.invalid";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

interface Giden {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
}

describe("e-postanın markası, veritabanında", { skip: !SERVER_URL && "EPOSTA_MARKA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let branches: typeof import("../src/server/actions/branches");
  let settings: typeof import("../src/server/actions/settings");
  let invites: typeof import("../src/server/actions/invites");
  let vardiya: typeof import("../src/server/vardiya/notify");
  let yeniCihaz: typeof import("../src/server/auth/new-device");
  const realFetch = globalThis.fetch;
  let giden: Giden[] = [];
  const sonra: (() => unknown)[] = [];
  let jar = new Jar();
  const ids: Record<string, number> = {};

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "eposta-marka-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      ADMIN_2FA_OPTIONAL: "1",
      LADMIN_ANA_ADMIN: ASIL,
      APP_URL: "https://panel.ornek.invalid",
      RESEND_API_KEY: "re_test_eposta_marka",
      EMAIL_FROM: "L'Affogato Panel <bildirim@ornek.invalid>",
      ASILPOS_CLOUD_URL: "https://uzaktan.ornek.invalid",
      ASILPOS_CLOUD_SECRET: "c".repeat(40),
    });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test" }) });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: (fn: () => unknown) => void sonra.push(fn) });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const hedef = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
      if (hedef.hostname !== "api.resend.com") throw new Error(`beklenmeyen istek: ${hedef.href}`);
      giden.push(JSON.parse(String(init?.body ?? "{}")) as Giden);
      return new Response(JSON.stringify({ id: "test" }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const [a] = await db.insert(s.users).values({ name: "Asıl", email: ASIL, role: "admin", passwordHash: "x" }).returning({ id: s.users.id });
    ids.ana = a.id;
    dal = await import("../src/server/auth/dal");
    branches = await import("../src/server/actions/branches");
    settings = await import("../src/server/actions/settings");
    invites = await import("../src/server/actions/invites");
    vardiya = await import("../src/server/vardiya/notify");
    yeniCihaz = await import("../src/server/auth/new-device");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    giden = [];
    sonra.length = 0;
    jar = new Jar();
    const [ana] = await db.select().from(s.users).where(eq(s.users.id, ids.ana));
    await dal.startYonetimSession(ana);
  });

  /** Yakalanan tek e-posta; alıcısı doğru */
  const tek = (kime: string): Giden => {
    assert.equal(giden.length, 1, `tek e-posta beklenir: ${giden.map((g) => g.subject).join(" | ")}`);
    const [g] = giden.splice(0);
    assert.deepEqual(g.to, [kime]);
    return g;
  };
  const markasiz = (g: Giden, ne: string) => {
    assert.equal(g.from, "Asil Panel <bildirim@ornek.invalid>", ne);
    assert.doesNotMatch(`${g.subject}\n${g.html}\n${g.text}`, /Affogato|logo-wordmark/, ne);
  };
  const kafeMarkali = (g: Giden, ne: string) => {
    assert.equal(g.from, "L'Affogato Panel <bildirim@ornek.invalid>", ne);
    assert.match(g.html, /logo-wordmark/, ne);
  };
  const veri = <T,>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
    assert.ok(r.ok, JSON.stringify(r));
    return r.data;
  };
  const hesap = async (email: string) => (await db.select().from(s.users).where(eq(s.users.email, email)))[0];

  test("Kenya mağazasını açmak: şube hesabı yalnız şubenin adıyla; kurulum e-postası markasız; sonuç beklenen Uzaktan anahtarını söyler", async () => {
    const r = veri(
      await branches.createBranch({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", ulke: "KE", isTuru: "perakende", sektor: "ev_yasam", kimlik: { isletme: "Örnek Mağaza", fisUst: "Örnek Mağaza", adres: null }, email: "nairobi@ornek.invalid" }),
    );
    const u = await hesap("nairobi@ornek.invalid");
    assert.deepEqual([u.name, u.role, u.branchId], ["Nairobi", "staff", "nairobi"], "İngilizce şubede hesabın adı şubenin adı");
    const g = tek("nairobi@ornek.invalid");
    markasiz(g, "kurulum");
    assert.ok(!g.html.includes("uzaktan yönetimi"), "anahtar beklenirken uzaktan yönetim vaat edilmez");
    assert.deepEqual(r.kurulum?.uzaktan, { durum: "bekliyor", ad: "ASILPOS_CLOUD_SECRET_NAIROBI", eksik: "yok" });
  });

  test("Türkiye'de kafe açmak bugünkü gibi: '<ad> şubesi' hesabı, L'Affogato markalı e-posta, Uzaktan ortak anahtarla", async () => {
    const r = veri(await branches.createBranch({ id: "bodrum", name: "Bodrum", kind: "fiziksel", posSource: "asilpos", email: "bodrum@ornek.invalid" }));
    assert.equal((await hesap("bodrum@ornek.invalid")).name, "Bodrum şubesi");
    const g = tek("bodrum@ornek.invalid");
    kafeMarkali(g, "kurulum");
    assert.ok(g.html.includes("Bodrum şubesi L&#39;Affogato&#39;ya eklendi.") && g.html.includes("uzaktan yönetimi kendiliğinden alır"));
    assert.deepEqual(r.kurulum?.uzaktan, { durum: "ortak" });
  });

  test("davet, yeni bağlantı, parola ve 'Parolamı unuttum': kişinin şubesinin markasıyla; penceredeki mesaj da", async () => {
    for (const [email, branchId, denetle] of [
      ["magaza-personeli@ornek.invalid", "nairobi", markasiz],
      ["tuzla-personeli@ornek.invalid", "tuzla", kafeMarkali],
    ] as const) {
      const { credentialsText } = await import("../src/app/panel/kullanicilar/access");
      const davet = veri(await settings.createUser({ name: "Deneme Kişi", email, role: "staff", active: true, branchId, mode: "invite" } as never));
      assert.equal(/Affogato/.test(credentialsText(davet)), branchId === "tuzla", "WhatsApp mesajı");
      veri(await invites.emailAccess({ userId: davet.userId, kind: "invite", secret: davet.token!, reason: "new" }));
      denetle(tek(email), "davet");
      const yeni = veri(await invites.createAccessLink(davet.userId));
      assert.equal(yeni.marka, branchId === "tuzla" ? undefined : "asil");
      veri(await invites.emailAccess({ userId: davet.userId, kind: "invite", secret: yeni.token!, reason: "renewed" }));
      denetle(tek(email), "yenilenen davet");
      const f = new FormData();
      f.set("email", email);
      sonra.length = 0;
      await invites.requestPasswordReset({}, f);
      for (const fn of sonra.splice(0)) await fn();
      denetle(tek(email), "Parolamı unuttum");
    }
  });

  test("parolalı yeni hesap ve yöneticinin verdiği yeni parola: mağaza personelinde markasız", async () => {
    const email = "magaza-parolali@ornek.invalid";
    const yeni = veri(await settings.createUser({ name: "Parolalı Kişi", email, role: "staff", active: true, branchId: "nairobi", mode: "password", password: "Uzun-Deneme-4821" } as never));
    assert.equal(yeni.marka, "asil");
    veri(await invites.emailAccess({ userId: yeni.userId, kind: "password", secret: yeni.handle!, reason: "new" }));
    const g = tek(email);
    markasiz(g, "hoş geldin");
    // Mağaza İngilizce şube, kişi dil seçmemiş: ileti şubenin dilinde (docs/BILDIRIMLER.md › Alıcının dili)
    assert.equal(g.subject, "Welcome to the Asil admin panel");
  });

  test("vardiya değişikliği ve müdürün yeni cihaz uyarısı: alıcının şubesinin markasıyla; şubesiz personelinki kafelerin", async () => {
    const ekle = async (email: string, role: "staff" | "manager", branchId: string | null) =>
      (await db.insert(s.users).values({ name: "Vardiya Kişisi", email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id, name: s.users.name, email: s.users.email }))[0];
    const magaza = await ekle("vardiya-magaza@ornek.invalid", "staff", "nairobi");
    const subesiz = await ekle("vardiya-subesiz@ornek.invalid", "staff", null);
    const mudur = await ekle("magaza-muduru@ornek.invalid", "manager", "nairobi");
    const degisim = (userId: number) => [{ userId, date: addDays(todayTR(), 1), before: null, after: { kind: "work" as const, startMin: 600, endMin: 1080, note: null } }];
    assert.equal((await vardiya.sendShiftChangeNotices(db, degisim(magaza.id), { id: "nairobi", name: "Nairobi" })).emailed, 1);
    markasiz(tek(magaza.email), "vardiya");
    assert.equal((await vardiya.sendShiftChangeNotices(db, degisim(subesiz.id), { id: "tuzla", name: "Tuzla" })).emailed, 1);
    kafeMarkali(tek(subesiz.email), "vardiya, şubesiz");
    assert.equal(await yeniCihaz.sendNewDeviceEmail(mudur, "Chrome · Windows", new Date()), true);
    markasiz(tek(mudur.email), "yeni cihaz");
  });

  test("kontrol listesi hatırlatması: her kişiye kendi şubesinin markasıyla", async () => {
    const { runChecklistAlerts } = await import("../src/server/notify/checklist-alerts");
    await db.delete(s.checklistTemplates);
    for (const [name, branchId] of [["Mağaza açılışı", "nairobi"], ["Kafe açılışı", "tuzla"]] as const) {
      const [t] = await db.insert(s.checklistTemplates).values({ name, branchId, opensAt: "08:00", dueAt: "09:30", activeFrom: new Date("2026-12-01T00:00:00Z") }).returning({ id: s.checklistTemplates.id });
      await db.insert(s.checklistItems).values({ templateId: t.id, label: "Kapı açıldı" });
    }
    const r = await runChecklistAlerts(new Date("2026-12-21T10:05:00+03:00"));
    assert.equal(r.alerts.length, 2, JSON.stringify(r));
    assert.equal(r.failed, 0);
    const subesi = new Map((await db.select({ email: s.users.email, branchId: s.users.branchId }).from(s.users)).map((u) => [u.email, u.branchId]));
    const magaza = giden.filter((g) => subesi.get(g.to[0]) === "nairobi");
    const kafe = giden.filter((g) => subesi.get(g.to[0]) !== "nairobi");
    assert.ok(magaza.length > 0 && kafe.length > 0, `iki şubeye de gitti: ${giden.map((g) => g.to[0]).join(", ")}`);
    for (const g of magaza) markasiz(g, g.to[0]);
    for (const g of kafe) kafeMarkali(g, g.to[0]);
    // Plan yokken liste şubesinin ekibine: mağazanınki kafelerin (şubesiz) personeline, kafeninki mağazaya gitmez
    assert.ok(kafe.some((g) => subesi.get(g.to[0]) === null), "şubesiz personel kafenin listesini alır");
    for (const g of kafe) assert.doesNotMatch(JSON.stringify(g), /Mağaza açılışı/i, g.to[0]);
    for (const g of magaza) assert.doesNotMatch(JSON.stringify(g), /Kafe açılışı/i, g.to[0]);
  });
});
