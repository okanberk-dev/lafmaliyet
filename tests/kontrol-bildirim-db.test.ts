// Kontrol listesi hatırlatmasının telefon bildirimi gerçek Postgres'te (docs/KONTROL-LISTELERI.md § 6 › Telefon bildirimi;
// src/server/notify/checklist-alerts.ts). Gerçek gönderim işlevi çalışır; dışarı giden istekler (bildirim servisi, Resend)
// yakalanır, bildirimin gövdesi deneme cihazının anahtarıyla açılır.
// - Alıcı e-postanınkidir (şube, vardiya, kendi ekibi), sonra cihazın "Kontrol listesi bildirimleri" anahtarı (kapalı başlar).
// - Bildirimin sahiplenmesi e-postanınkinden ayrı: aynı dakikadaki tetikler tek bildirim gönderir; biri düşüp yeniden
//   denenince öbürü yinelenmez. E-posta kapalıyken ya da kurulu değilken bildirim gider.
// - Anahtarı açık kimse yoksa ne kayıt yazılır ne hata sayılır: aynı saatte sonradan açan yine alır.
//
// KONTROL_BILDIRIM_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kontrol-bildirim-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, beforeEach, describe, mock, test } from "node:test";

import { and, asc, eq, like } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { NextRequest } from "next/server";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import type { Role } from "../src/lib/constants";
import { can } from "../src/lib/roles";
import * as s from "../src/server/db/schema";
import { denemeCihazi } from "./helpers/push-oku";
import { ciz } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.KONTROL_BILDIRIM_TEST_DATABASE_URL;
const DB_NAME = `lm_kontrol_bildirim_${process.pid}`;
const HOST = "panel.ornek.test";
/** Pazartesi 10:05: ilk bildirim saatinin içi */
const GUN = "2026-12-21";
const AN = new Date(`${GUN}T10:05:00+03:00`);
const saatte = (saat: string) => new Date(`${GUN}T${saat}:00+03:00`);
const ONEK = "kontrol-bildirim";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  getAll() {
    return [...this.values].map(([name, value]) => ({ name, value }));
  }
  has(name: string) {
    return this.values.has(name);
  }
  set(name: string, value: string) {
    this.values.set(name, value);
  }
  delete(name: string) {
    this.values.delete(name);
  }
}

type KisiAdi = "asil" | "deniz" | "ece" | "mert" | "can" | "su" | "nia" | "omar";
interface Kisi {
  id: number;
  email: string;
  name: string;
  role: "admin" | "manager" | "staff";
  branchId: string | null;
}
interface Posta {
  to: string;
  subject: string;
  govde: string;
  anahtar: string | null;
}
interface Gelen {
  cihaz: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  kind: string;
  dil?: string;
}

describe("kontrol listesinin telefon bildirimi, veritabanında", { skip: !SERVER_URL && "KONTROL_BILDIRIM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let isler: typeof import("../src/server/notify/checklist-alerts");
  let ayar: typeof import("../src/server/notify/settings");
  let session: typeof import("../src/server/auth/session");
  let eylem: typeof import("../src/server/actions/push");
  let jar = new Jar();
  const reqHeaders = new Headers({ "next-action": "test", host: HOST });
  const realFetch = globalThis.fetch;
  const kisi = {} as Record<KisiAdi, Kisi>;
  const cihazlar = new Map<string, ReturnType<typeof denemeCihazi>>();
  let postalar: Posta[] = [];
  let gelenler: Gelen[] = [];
  /** Çizilen "Bu cihazda uyarılar" kartlarına verilen rol */
  const kartlar: Role[] = [];
  /** Bildirim servisine giden istek sayısı (gidemeyen dahil) */
  let denemeler: string[] = [];
  /** Cihazın yanıtı (yoksa 201); "yanitsiz": servis iletiyi alır ve teslim eder ama yanıtı süresinde gelmez */
  const cihazYaniti = new Map<string, number | "yanitsiz">();
  /** Yanıtı gelmeyen isteğin süresi (gerçekte 8 sn) */
  let yanitBeklemesi = 20;
  /** Servise giden isteklerin ömrü (TTL, saniye) */
  let omurler: string[] = [];
  /** E-postanın alıcıya göre yanıtı (yoksa 200) */
  const postaYaniti = new Map<string, number>();
  const hatalar: unknown[][] = [];
  const realError = console.error;
  const realWarn = console.warn;
  const realInfo = console.info;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "kontrol-bildirim-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      ADMIN_2FA_OPTIONAL: "1",
      LADMIN_ANA_ADMIN: "asil@ornek.com",
      CRON_SECRET: "deneme-cron",
    });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
    stub("next/navigation", {
      // Kartı çizen sayfaların istemci bileşenleri (aşağıda "kartı çizen üç sayfa")
      useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }),
      usePathname: () => "/panel",
      useSearchParams: () => new URLSearchParams(""),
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
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: () => {} });
    stub("../src/components/panel/live/device-alerts", { DeviceAlerts: (p: { role: Role }) => (kartlar.push(p.role), null) });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const hedef = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
      if (hedef.hostname === "fcm.googleapis.com") {
        const cihaz = hedef.pathname.split("/").pop()!;
        denemeler.push(cihaz);
        omurler.push(new Headers(init?.headers).get("ttl") ?? "");
        const yanit = cihazYaniti.get(cihaz) ?? 201;
        if (yanit === 201 || yanit === "yanitsiz") gelenler.push({ cihaz, ...cihazlar.get(cihaz)!.oku(init!.body as Uint8Array) });
        if (yanit === "yanitsiz") {
          await new Promise((bitti) => setTimeout(bitti, yanitBeklemesi));
          throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        }
        return new Response(null, { status: yanit });
      }
      if (hedef.hostname === "api.resend.com") {
        const govde = String(init?.body ?? "{}");
        const { to, subject } = JSON.parse(govde) as { to: string[]; subject: string };
        assert.equal(to.length, 1, "her kişiye kendi adresine tek e-posta");
        const yanit = postaYaniti.get(to[0]) ?? 200;
        if (yanit === 200) postalar.push({ to: to[0], subject, govde, anahtar: new Headers(init?.headers).get("idempotency-key") });
        return new Response(JSON.stringify(yanit === 200 ? { id: "deneme" } : { message: "deneme reddi" }), { status: yanit, headers: { "content-type": "application/json" } });
      }
      throw new Error(`beklenmeyen istek: ${hedef.hostname}`);
    }) as typeof fetch;

    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", sortOrder: 4, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim"] });
    const ekle = async (ad: KisiAdi, name: string, role: Kisi["role"], branchId: string | null, locale: "tr" | "en" | null = null) => {
      const email = `${ad}@ornek.com`;
      const [u] = await db.insert(s.users).values({ email, name, passwordHash: "x", role, branchId, locale }).returning({ id: s.users.id });
      kisi[ad] = { id: u.id, email, name, role, branchId };
    };
    await ekle("asil", "Asıl Yönetici", "admin", null);
    await ekle("deniz", "Deniz Personel", "staff", "tuzla");
    await ekle("ece", "Ece Personel", "staff", "tuzla", "en");
    await ekle("mert", "Mert Müdür", "manager", "tuzla");
    await ekle("can", "Can Personel", "staff", "marina");
    await ekle("su", "Su Personel", "staff", null);
    await ekle("nia", "Nia Staff", "staff", "nairobi");
    await ekle("omar", "Omar Manager", "manager", "nairobi");
    isler = await import("../src/server/notify/checklist-alerts");
    ayar = await import("../src/server/notify/settings");
    session = await import("../src/server/auth/session");
    eylem = await import("../src/server/actions/push");
    // Gönderilemeyen denemelerin günlüğü test çıktısını kalabalıklaştırmasın
    console.error = (...a: unknown[]) => void hatalar.push(a);
    console.warn = () => {};
    console.info = () => {};
  });

  after(async () => {
    globalThis.fetch = realFetch;
    console.error = realError;
    console.warn = realWarn;
    console.info = realInfo;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    process.env.RESEND_API_KEY = "re_test_kontrol_bildirim";
    sifirla();
    hatalar.length = 0;
    cihazYaniti.clear();
    yanitBeklemesi = 20;
    postaYaniti.clear();
    cihazlar.clear();
    await db.delete(s.checklistRuns);
    await db.delete(s.checklistTemplates);
    await db.delete(s.notificationLog);
    await db.delete(s.pushSubscriptions);
    await db.delete(s.shifts);
    await db.delete(s.specialDays);
    await ayar.saveNotifySettings({ ...ayar.DEFAULT_NOTIFY });
  });

  afterEach(() => {
    delete process.env.RESEND_API_KEY;
  });

  // ---------------------------------------------------------------- Yardımcılar

  /** Aralığı 08:00-09:30 olan tek maddeli liste (10:00'da gecikmiş); `son` verilirse aralık 09:00'dan ona kadar (10:00'da zamanı geldi) */
  const liste = async (name: string, branchId: string | null, son?: string) => {
    const [t] = await db
      .insert(s.checklistTemplates)
      .values({ name, branchId, opensAt: son ? "09:00" : "08:00", dueAt: son ?? "09:30", activeFrom: new Date("2026-12-01T00:00:00Z") })
      .returning({ id: s.checklistTemplates.id });
    await db.insert(s.checklistItems).values({ templateId: t.id, label: `${name} maddesi` });
    return t.id;
  };
  /** Kişinin bildirime açık cihazı; `checklists` verilmezse sütunun varsayılanı */
  const cihaz = async (kim: KisiAdi, o: { checklists?: boolean; ad?: string } = {}) => {
    const ad = o.ad ?? kim;
    const c = denemeCihazi();
    cihazlar.set(ad, c);
    const [u] = await db.select({ v: s.users.sessionVersion }).from(s.users).where(eq(s.users.id, kisi[kim].id));
    await db.insert(s.pushSubscriptions).values({ userId: kisi[kim].id, endpoint: `https://fcm.googleapis.com/fcm/send/${ad}`, ...c.abonelik, sessionVersion: u.v, ...(o.checklists === undefined ? {} : { checklists: o.checklists }) });
  };
  const anahtarAc = (kim: KisiAdi) => db.update(s.pushSubscriptions).set({ checklists: true }).where(eq(s.pushSubscriptions.userId, kisi[kim].id));
  const kayitlar = (onek: string) =>
    db.select({ key: s.notificationLog.key, channel: s.notificationLog.channel, subject: s.notificationLog.subject, recipients: s.notificationLog.recipients, ok: s.notificationLog.ok, error: s.notificationLog.error }).from(s.notificationLog).where(like(s.notificationLog.key, `${onek}:%`)).orderBy(asc(s.notificationLog.key));
  const bildirimAnahtari = (kim: KisiAdi, saat = "10:00", gun = GUN) => `${ONEK}:${gun}:${saat}:${kisi[kim].id}`;
  const cihazlari = () => gelenler.map((g) => g.cihaz).sort();
  const adresler = () => postalar.map((p) => p.to.split("@")[0]).sort();
  const sifirla = () => {
    postalar = [];
    gelenler = [];
    denemeler = [];
    omurler = [];
  };
  const oturum = async (kim: KisiAdi) => {
    jar = new Jar();
    const k = kisi[kim];
    const [u] = await db.select({ v: s.users.sessionVersion }).from(s.users).where(eq(s.users.id, k.id));
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv: u.v }));
  };

  // ---------------------------------------------------------------- Kim, ne zaman, ne alır

  test("anahtarı açık kişi saatte tek bildirim alır, e-postası da gider; kaydı kişiye ve saate bağlı, ikinci koşu göndermez", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    const r = await isler.runChecklistAlerts(AN);
    assert.deepEqual([r.sent, r.failed, r.push], [4, 0, { sent: 1, failed: 0 }], JSON.stringify(r));
    assert.deepEqual(adresler(), ["deniz", "ece", "mert", "su"]);
    assert.deepEqual(gelenler.map(({ cihaz: c, title, body, url, tag, kind }) => ({ c, title, body, url, tag, kind })), [
      { c: "deniz", title: "Açılış listesi gecikti", body: "Son saat 09:30 geçti; 1 madde yapılmadı. Hemen tamamlayın.", url: "/panel/kontrol?sube=tuzla", tag: `kontrol-${GUN}-1000`, kind: "checklists" },
    ]);
    assert.deepEqual(await kayitlar(ONEK), [{ key: bildirimAnahtari("deniz"), channel: "push", subject: "Açılış listesi gecikti", recipients: "(telefon)", ok: true, error: null }]);
    sifirla();
    const ikinci = await isler.runChecklistAlerts(saatte("10:40"));
    assert.deepEqual(ikinci, { skipped: "hatırlatmalar daha önce gönderildi", alerts: [], sent: 0, failed: 0 });
    assert.deepEqual([postalar.length, denemeler.length], [0, 0]);
  });

  test("anahtar kapalı başlar; kapalıyken bildirim de kayıt da yok, aynı saatte sonradan açan bildirimi alır ve e-posta yinelenmez", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz");
    const [abone] = await db.select().from(s.pushSubscriptions);
    assert.equal(abone.checklists, false, "varsayılan kapalı");
    const r = await isler.runChecklistAlerts(AN);
    assert.deepEqual([r.sent, r.failed, r.push], [4, 0, undefined], "kimsenin anahtarı açık değil: hata değil");
    assert.deepEqual([denemeler, await kayitlar(ONEK)], [[], []]);
    sifirla();
    await anahtarAc("deniz");
    const sonra = await isler.runChecklistAlerts(saatte("10:35"));
    assert.deepEqual(sonra, { skipped: "hatırlatmalar daha önce gönderildi", alerts: [], sent: 0, failed: 0, push: { sent: 1, failed: 0 } });
    assert.deepEqual([cihazlari(), postalar.length], [["deniz"], 0]);
  });

  test("listeler tek bildirimde toplanır: geciken önce, liste sayısı başlıkta; misafir, madde ve tutar yazılmaz", async () => {
    await liste("Vitrin", "tuzla", "12:00");
    await liste("Açılış", "tuzla");
    await liste("Depo", "tuzla", "11:00");
    await cihaz("deniz", { checklists: true });
    await isler.runChecklistAlerts(AN);
    assert.equal(gelenler.length, 1);
    const [g] = gelenler;
    assert.equal(g.title, "Açılış listesi gecikti (+2)");
    assert.deepEqual(g.body.split(", ").sort(), ["Depo listesi zamanı geldi", "Vitrin listesi zamanı geldi"]);
    assert.doesNotMatch(JSON.stringify(g), /maddesi|₺|\bTL\b/);
  });

  test("sıradaki bildirim saatinde hâlâ açık liste yeniden sayılır; etiketi o saatin", async () => {
    await liste("Açılış", "tuzla", "18:00");
    await cihaz("deniz", { checklists: true });
    await isler.runChecklistAlerts(AN);
    await isler.runChecklistAlerts(saatte("14:10"));
    assert.deepEqual(gelenler.map((g) => [g.title, g.tag]), [
      ["Açılış listesi zamanı geldi", `kontrol-${GUN}-1000`],
      ["Açılış listesi zamanı geldi", `kontrol-${GUN}-1400`],
    ]);
    // E-posta bugünkü gibi: aynı uyarı ikinci kez gitmez
    assert.equal(postalar.filter((p) => p.to === kisi.deniz.email).length, 1);
  });

  test("alıcılar e-postanınkidir: şube, vardiya ve kendi ekibi kuralı; anahtarı açık olsa da listesi olmayan almaz", async () => {
    await liste("Açılış", "tuzla");
    await liste("Marina açılış", "marina");
    await liste("Store opening", "nairobi");
    for (const kim of Object.keys(kisi) as KisiAdi[]) await cihaz(kim, { checklists: true });
    await isler.runChecklistAlerts(AN);
    assert.deepEqual(cihazlari(), adresler(), "plan yokken: bütün personel, yönetici değil");
    assert.deepEqual(cihazlari(), ["can", "deniz", "ece", "mert", "nia", "omar", "su"]);
    const of = (c: string) => gelenler.find((g) => g.cihaz === c)!;
    assert.equal(of("can").title, "Marina açılış listesi gecikti");
    assert.doesNotMatch(JSON.stringify(gelenler.filter((g) => !["nia", "omar"].includes(g.cihaz))), /Store opening/, "mağazanın listesi yalnız kendi ekibine");
    assert.doesNotMatch(JSON.stringify(gelenler.filter((g) => ["nia", "omar"].includes(g.cihaz))), /Açılış|açılış/);
    assert.match(of("su").title, /\(\+1\)$/, "şubesiz personel iki kafenin listesini alır");
    assert.deepEqual(["can", "nia", "su"].map((c) => of(c).url), ["/panel/kontrol?sube=marina", "/panel/kontrol?sube=nairobi", "/panel/kontrol?sube=hepsi"], "dokununca uyarının şubesi açılır");
    // Vardiya planı varsa yalnız o an vardiyada olan (vardiyaya yazılan yönetici dahil)
    sifirla();
    await db.delete(s.notificationLog);
    const vardiya = (kim: KisiAdi, startMin: number, endMin: number) => ({ branchId: "tuzla", userId: kisi[kim].id, personRef: `u:${kisi[kim].id}`, personName: kisi[kim].name, date: GUN, kind: "work" as const, startMin, endMin });
    await db.insert(s.shifts).values([vardiya("ece", 480, 960), vardiya("asil", 540, 1080), vardiya("deniz", 960, 1380)]);
    await isler.runChecklistAlerts(AN);
    const tuzlali = (xs: string[]) => xs.filter((x) => ["asil", "deniz", "ece", "mert", "su"].includes(x));
    assert.deepEqual(tuzlali(gelenler.filter((g) => /^(Açılış|Opening)/.test(g.title)).map((g) => g.cihaz)).sort(), ["asil", "ece"]);
    assert.deepEqual(cihazlari(), adresler());
  });

  test("metin okuyanın dilinde; kayıttaki konu Türkçe", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await cihaz("ece", { checklists: true });
    await isler.runChecklistAlerts(AN);
    const ece = gelenler.find((g) => g.cihaz === "ece")!;
    assert.equal(ece.dil, "en");
    assert.match(ece.title, / is late$/);
    assert.equal(ece.body, "The 09:30 deadline has passed; 1 item not done. Finish the list now.");
    assert.equal(ece.tag, gelenler.find((g) => g.cihaz === "deniz")!.tag);
    for (const k of await kayitlar(ONEK)) assert.equal(k.subject, "Açılış listesi gecikti");
  });

  test("bildirim saati dışında hiçbir şey gitmez; kapalı gün kuralı e-postanınki", async () => {
    await liste("Açılış", "tuzla");
    await liste("Marina açılış", "marina");
    for (const kim of ["deniz", "can"] as const) await cihaz(kim, { checklists: true });
    for (const saat of ["09:59", "11:00", "23:30"]) assert.match((await isler.runChecklistAlerts(saatte(saat))).skipped ?? "", /^bildirim saati değil/, saat);
    assert.deepEqual([denemeler, postalar], [[], []]);
    // Yalnız Tuzla kapalı: Marina'nınki gider
    const kapali = (branchId: string | null) => db.insert(s.specialDays).values({ dateFrom: GUN, dateTo: GUN, kind: "kapali", title: "Kapalı", createdByName: "Deneme", branchId });
    await kapali("tuzla");
    await isler.runChecklistAlerts(AN);
    assert.deepEqual([cihazlari(), adresler()], [["can"], ["can", "su"]]);
    // İşletme kapalı: hiçbiri
    sifirla();
    await db.delete(s.notificationLog);
    await db.delete(s.specialDays);
    await kapali(null);
    assert.equal((await isler.runChecklistAlerts(AN)).skipped, "gönderilecek hatırlatma yok (kafe kapalı işaretli)");
    assert.deepEqual([denemeler, postalar, await kayitlar(ONEK)], [[], [], []]);
  });

  // ---------------------------------------------------------------- E-postadan bağımsız

  test("e-posta Ayarlar'dan kapalıyken ya da kurulu değilken bildirim gider; e-postanın kaydı yazılmaz, neden aynı", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await ayar.saveNotifySettings({ ...ayar.DEFAULT_NOTIFY, emailEnabled: false });
    assert.deepEqual(await isler.runChecklistAlerts(AN), { skipped: "e-posta hatırlatmaları kapalı", alerts: [], sent: 0, failed: 0, push: { sent: 1, failed: 0 } });
    assert.deepEqual([cihazlari(), postalar, await kayitlar("kontrol-eposta")], [["deniz"], [], []]);
    // İkinci koşu bugünkü sonucu döner
    assert.deepEqual(await isler.runChecklistAlerts(AN), { skipped: "e-posta hatırlatmaları kapalı", alerts: [], sent: 0, failed: 0 });
    // Resend kurulu değil: öğleden sonraki saatte
    sifirla();
    delete process.env.RESEND_API_KEY;
    await liste("Vitrin", "tuzla", "16:00");
    assert.deepEqual(await isler.runChecklistAlerts(saatte("14:05")), { skipped: "RESEND_API_KEY tanımlı değil", alerts: [], sent: 0, failed: 0, push: { sent: 1, failed: 0 } });
    assert.deepEqual([cihazlari(), postalar, await kayitlar("kontrol-eposta")], [["deniz"], [], []]);
    // Anahtarı açık kimse yoksa bugünkü sonuç ve hiç kayıt
    await db.delete(s.pushSubscriptions);
    await db.delete(s.notificationLog);
    assert.deepEqual(await isler.runChecklistAlerts(saatte("14:05")), { skipped: "RESEND_API_KEY tanımlı değil", alerts: [], sent: 0, failed: 0 });
    assert.deepEqual(await db.select().from(s.notificationLog), []);
  });

  test("e-posta bayt bayt aynı: anahtarı açık cihaz e-postanın alıcısını, gövdesini ve anahtarını değiştirmez", async () => {
    await liste("Açılış", "tuzla");
    await liste("Marina açılış", "marina");
    await isler.runChecklistAlerts(AN);
    const once = postalar;
    const onceKayit = await kayitlar("kontrol-eposta");
    assert.equal(once.length, 5);
    sifirla();
    await db.delete(s.notificationLog);
    for (const kim of ["deniz", "ece", "su"] as const) await cihaz(kim, { checklists: true });
    await isler.runChecklistAlerts(AN);
    assert.deepEqual(postalar, once);
    assert.deepEqual(await kayitlar("kontrol-eposta"), onceKayit);
    assert.deepEqual(cihazlari(), ["deniz", "ece", "su"]);
  });

  // ---------------------------------------------------------------- Aynı dakikada birden çok tetik

  test("aynı dakikada üç tetik: kişiye tek bildirim ve tek e-posta", async () => {
    await liste("Açılış", "tuzla");
    await liste("Vitrin", "tuzla", "12:00");
    for (const kim of ["deniz", "ece", "mert"] as const) await cihaz(kim, { checklists: true });
    const sonuclar = await Promise.all([isler.runChecklistAlerts(AN), isler.runChecklistAlerts(AN), isler.runChecklistAlerts(AN)]);
    assert.deepEqual(cihazlari(), ["deniz", "ece", "mert"]);
    assert.equal(denemeler.length, 3);
    // Uyarıları tek koşu sahiplenir: herkese tek e-posta
    assert.deepEqual(adresler(), ["deniz", "ece", "mert", "su"]);
    assert.equal(sonuclar.reduce((n, r) => n + (r.push?.sent ?? 0), 0), 3);
    assert.equal((await kayitlar(ONEK)).length, 3);
  });

  test("/api/cron/kontrol aynı dakikada üç kez çağrılırsa (GitHub, Vercel, elle) ve sekme de tetiklerse yine tek bildirim, tek e-posta", async () => {
    const { GET } = await import("../src/app/api/cron/kontrol/route");
    await liste("Açılış", "tuzla");
    for (const kim of ["deniz", "ece"] as const) await cihaz(kim, { checklists: true });
    mock.timers.enable({ apis: ["Date"], now: AN.getTime() });
    try {
      const cagir = () => GET(new NextRequest(`https://${HOST}/api/cron/kontrol`, { headers: { authorization: "Bearer deneme-cron" } }));
      const [a, b, c] = await Promise.all([cagir(), cagir(), cagir(), isler.runChecklistAlerts()]);
      assert.deepEqual([a.status, b.status, c.status], [200, 200, 200]);
      const govdeler = (await Promise.all([a, b, c].map((r) => r.json()))) as { push?: { sent: number } }[];
      assert.ok(govdeler.every((g) => !g.push || typeof g.push.sent === "number"), "yanıtta giden bildirim sayısı");
      assert.equal((await cagir()).status, 200);
    } finally {
      mock.timers.reset();
    }
    assert.deepEqual(cihazlari(), ["deniz", "ece"]);
    assert.deepEqual(adresler(), ["deniz", "ece", "mert", "su"]);
  });

  // ---------------------------------------------------------------- Gidemeyen bildirim ve e-posta

  test("bildirimi gidemeyen kişinin sahiplenmesi bırakılır; sonraki koşu yalnız onu yeniden dener, e-posta yinelenmez", async () => {
    await liste("Açılış", "tuzla");
    for (const kim of ["deniz", "ece"] as const) await cihaz(kim, { checklists: true });
    cihazYaniti.set("deniz", 500);
    const r = await isler.runChecklistAlerts(AN);
    assert.deepEqual([r.sent, r.failed, r.push], [4, 0, { sent: 1, failed: 1 }], "gidemeyen bildirim e-postanın sayısına girmez");
    assert.deepEqual((await kayitlar(ONEK)).map((k) => k.key), [bildirimAnahtari("ece")]);
    sifirla();
    cihazYaniti.clear();
    const sonra = await isler.runChecklistAlerts(saatte("10:15"));
    assert.deepEqual([sonra.sent, sonra.push], [0, { sent: 1, failed: 0 }]);
    assert.deepEqual([denemeler, postalar], [["deniz"], []]);
    assert.equal((await kayitlar(ONEK)).length, 2);
  });

  test("servis bütün saat 503 verirse cihazın aboneliği ve seçimleri durur: aynı bildirimin yeniden denemeleri hata sayılmaz", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("mert", { checklists: true });
    await db.update(s.pushSubscriptions).set({ karaoke: false, reminders: false });
    cihazYaniti.set("mert", 503);
    for (let dk = 0; dk < 60; dk += 5) await isler.runChecklistAlerts(saatte(`10:${String(dk).padStart(2, "0")}`));
    assert.equal(denemeler.length, 12, "5 dakikada bir yeniden denenir");
    const [abone] = await db.select().from(s.pushSubscriptions);
    assert.ok(abone, "abonelik silinmedi");
    assert.deepEqual([abone.karaoke, abone.reminders, abone.checklists, abone.failures], [false, false, true, 0]);
    // Servis düzelince aynı cihaza gider
    cihazYaniti.clear();
    sifirla();
    await isler.runChecklistAlerts(saatte("14:05"));
    assert.deepEqual(denemeler, [], "10:00'un gecikmesi 14:00'te artık eski");
    await liste("Vitrin", "tuzla", "16:00");
    await isler.runChecklistAlerts(saatte("14:10"));
    assert.deepEqual(cihazlari(), ["mert"]);
    // Öbür konularda sayaç bugünkü gibi: her ayrı bildirimin hatası sayılır
    const { sendPush } = await import("../src/server/push/send");
    cihazYaniti.set("mert", 503);
    assert.deepEqual(await sendPush("test", { kind: "test", title: "Deneme", body: "", url: "/panel", tag: "deneme" }, { userIds: [kisi.mert.id] }), { sent: 0, removed: 0, failed: 1 });
    assert.equal((await db.select().from(s.pushSubscriptions))[0].failures, 1);
  });

  test("teslim edilmiş ama yanıtı gelmemiş bildirim yinelenmez: gitmiş olabilir, sahiplenmesi durur", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    cihazYaniti.set("deniz", "yanitsiz");
    const r = await isler.runChecklistAlerts(AN);
    assert.deepEqual(r.push, { sent: 0, failed: 1 }, "giden sayılmaz");
    assert.deepEqual((await kayitlar(ONEK)).map((k) => k.key), [bildirimAnahtari("deniz")]);
    for (const saat of ["10:10", "10:15", "10:20"]) await isler.runChecklistAlerts(saatte(saat));
    assert.equal(gelenler.length, 1);
  });

  test("servis bildirimi aldıktan sonra cihazın kaydı yazılamazsa bildirim gitmiş sayılır, yinelenmez", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await db.$client.unsafe(`CREATE FUNCTION kaydi_dusur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$;
      CREATE TRIGGER kaydi_dusur BEFORE UPDATE OF last_success_at ON push_subscriptions FOR EACH ROW EXECUTE FUNCTION kaydi_dusur()`);
    try {
      assert.deepEqual((await isler.runChecklistAlerts(AN)).push, { sent: 1, failed: 0 });
      await isler.runChecklistAlerts(saatte("10:10"));
      assert.deepEqual(cihazlari(), ["deniz"]);
    } finally {
      await db.$client.unsafe("DROP TRIGGER kaydi_dusur ON push_subscriptions; DROP FUNCTION kaydi_dusur");
    }
  });

  test("önde yanıt vermeyen cihazlar arkadakileri bekletmez: süre kısa olsa da herkesin bildirimi denenir", async () => {
    await liste("Açılış", "tuzla");
    for (const kim of ["deniz", "ece", "mert", "su"] as const) await cihaz(kim, { checklists: true });
    for (const kim of ["deniz", "ece"] as const) cihazYaniti.set(kim, "yanitsiz");
    await ayar.saveNotifySettings({ ...ayar.DEFAULT_NOTIFY, emailEnabled: false });
    // Yeni gönderime 1,5 sn var (son 8 sn'de başlanmaz), takılan her cihaz 1,7 sn sürer
    yanitBeklemesi = 1_700;
    const r = await isler.runChecklistAlerts(AN, Date.now() + 9_500);
    assert.deepEqual([...denemeler].sort(), ["deniz", "ece", "mert", "su"]);
    assert.deepEqual(r.push, { sent: 2, failed: 2 });
  });

  test("bildirimin ömrü iki saat: 22:00'ninki en geç gönderilse de 01:00'dan sonra telefona düşmez", async () => {
    await liste("Kapanış", "tuzla", "23:30");
    await cihaz("deniz", { checklists: true });
    await isler.runChecklistAlerts(saatte("22:55"));
    assert.deepEqual(omurler, ["7200"]);
  });

  test("e-posta gidemeyip bildirim gidince sonraki koşu yalnız e-postayı dener", async () => {
    await liste("Marina açılış", "marina");
    await cihaz("can", { checklists: true });
    for (const kim of ["can", "su"] as const) postaYaniti.set(kisi[kim].email, 422);
    const r = await isler.runChecklistAlerts(AN);
    assert.deepEqual([r.sent, r.failed, r.push], [0, 2, { sent: 1, failed: 0 }]);
    assert.deepEqual(await kayitlar("kontrol-eposta"), [], "kimseye gidemeyen uyarının sahiplenmesi bırakılır");
    sifirla();
    postaYaniti.clear();
    const sonra = await isler.runChecklistAlerts(saatte("10:15"));
    assert.deepEqual([sonra.sent, sonra.failed, sonra.push], [2, 0, undefined]);
    assert.deepEqual([adresler(), denemeler], [["can", "su"], []]);
  });

  test("iki cihazdan biri alınca bildirim gitmiş sayılır; bütün cihazları silinmiş aboneliğin kaydı kalmaz", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await cihaz("deniz", { checklists: true, ad: "deniz-tablet" });
    await cihaz("ece", { checklists: true });
    cihazYaniti.set("deniz", 500);
    cihazYaniti.set("ece", 410);
    const r = await isler.runChecklistAlerts(AN);
    assert.deepEqual(r.push, { sent: 1, failed: 1 });
    assert.deepEqual((await kayitlar(ONEK)).map((k) => k.key), [bildirimAnahtari("deniz")]);
    assert.equal((await db.select().from(s.pushSubscriptions).where(eq(s.pushSubscriptions.userId, kisi.ece.id))).length, 0, "süresi geçmiş abonelik silinir");
    sifirla();
    cihazYaniti.clear();
    await isler.runChecklistAlerts(saatte("10:15"));
    assert.deepEqual(denemeler, [], "deniz'in tableti almıştı, ece'nin cihazı kalmadı");
    // Aynı saatte yeni cihazını açan Ece alır
    await cihaz("ece", { checklists: true, ad: "ece-yeni" });
    await isler.runChecklistAlerts(saatte("10:20"));
    assert.deepEqual(cihazlari(), ["ece-yeni"]);
  });

  test("yalnız anahtarı açık cihaza gider: kişinin kapalı cihazı susar", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await cihaz("deniz", { checklists: false, ad: "deniz-kasa" });
    await isler.runChecklistAlerts(AN);
    assert.deepEqual(denemeler, ["deniz"]);
  });

  test("süre bitmek üzereyse yeni bildirim sahiplenilmez; sonraki koşu gönderir", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await ayar.saveNotifySettings({ ...ayar.DEFAULT_NOTIFY, emailEnabled: false });
    const r = await isler.runChecklistAlerts(AN, Date.now() + 5_000);
    assert.deepEqual([denemeler, await kayitlar(ONEK), r.push], [[], [], undefined]);
    await isler.runChecklistAlerts(AN);
    assert.deepEqual(cihazlari(), ["deniz"]);
  });

  test("bildirim tarafı bozulursa e-posta gider; kişinin sahiplenmesi bırakılır", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    // Gönderimin kendisi düşer: kayıtlı bildirim anahtarı bozuk (ortamdaki çift birbirini tutmuyor)
    Object.assign(process.env, { VAPID_PUBLIC_KEY: "yanlis", VAPID_PRIVATE_KEY: "yanlis" });
    try {
      const r = await isler.runChecklistAlerts(AN);
      assert.deepEqual([r.sent, r.failed, r.push?.sent], [4, 0, 0]);
      assert.deepEqual(await kayitlar(ONEK), []);
    } finally {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
    }
  });

  test("anahtarı kapalı kişi için kayıt hiç yazılmaz (yazılıp silinmez de), başkasının anahtarı açıkken bile", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await cihaz("ece");
    await db.$client.unsafe(`CREATE TABLE yazilan_kayit (key text);
      CREATE FUNCTION yazilani_say() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO yazilan_kayit VALUES (NEW.key); RETURN NEW; END $$;
      CREATE TRIGGER yazilani_say AFTER INSERT ON notification_log FOR EACH ROW EXECUTE FUNCTION yazilani_say()`);
    try {
      await isler.runChecklistAlerts(AN);
      const yazilan = await db.$client.unsafe(`SELECT key FROM yazilan_kayit WHERE key LIKE '${ONEK}:%'`);
      assert.deepEqual(yazilan.map((r) => r.key), [bildirimAnahtari("deniz")]);
    } finally {
      await db.$client.unsafe("DROP TRIGGER yazilani_say ON notification_log; DROP FUNCTION yazilani_say; DROP TABLE yazilan_kayit");
    }
  });

  test("kimin açtığı okunamazsa e-posta yine gider, iş hata vermez", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await db.$client.unsafe("ALTER TABLE push_subscriptions RENAME COLUMN checklists TO checklists_yok");
    try {
      const r = await isler.runChecklistAlerts(AN);
      assert.deepEqual([r.sent, r.failed, r.push], [4, 0, undefined]);
      assert.equal(postalar.length, 4);
    } finally {
      await db.$client.unsafe("ALTER TABLE push_subscriptions RENAME COLUMN checklists_yok TO checklists");
    }
  });

  test("e-posta kapalıyken listeler okunamazsa iş hata vermez (zil gitmeyen e-posta için uyarmaz); e-posta açıkken hata bugünkü gibi yükselir", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await db.$client.unsafe("ALTER TABLE checklist_runs RENAME TO checklist_runs_yok");
    try {
      await assert.rejects(isler.runChecklistAlerts(AN), "e-posta açık");
      await ayar.saveNotifySettings({ ...ayar.DEFAULT_NOTIFY, emailEnabled: false });
      hatalar.length = 0;
      assert.deepEqual(await isler.runChecklistAlerts(AN), { skipped: "e-posta hatırlatmaları kapalı", alerts: [], sent: 0, failed: 0 });
      assert.equal(hatalar.length, 1, "sunucu günlüğünde");
      assert.deepEqual([denemeler, await kayitlar(ONEK)], [[], []]);
    } finally {
      await db.$client.unsafe("ALTER TABLE checklist_runs_yok RENAME TO checklist_runs");
    }
    await isler.runChecklistAlerts(saatte("10:15"));
    assert.deepEqual(cihazlari(), ["deniz"], "düzelince aynı saatte gider");
  });

  test("e-postalar gitmişken bildirimin alıcıları okunamazsa iş hata vermez, kayıt kalmaz; düzelince bildirim gider", async () => {
    await liste("Açılış", "tuzla");
    await isler.runChecklistAlerts(AN);
    await cihaz("deniz", { checklists: true });
    sifirla();
    await db.$client.unsafe("ALTER TABLE shifts RENAME TO shifts_yok");
    try {
      assert.deepEqual(await isler.runChecklistAlerts(saatte("10:35")), { skipped: "hatırlatmalar daha önce gönderildi", alerts: [], sent: 0, failed: 0 });
      assert.deepEqual([gelenler, await kayitlar(ONEK)], [[], []]);
    } finally {
      await db.$client.unsafe("ALTER TABLE shifts_yok RENAME TO shifts");
    }
    assert.deepEqual((await isler.runChecklistAlerts(saatte("10:40"))).push, { sent: 1, failed: 0 });
    assert.deepEqual([cihazlari(), postalar.length], [["deniz"], 0]);
  });

  test("Bildirimler'in Son gönderimler günlüğünde bildirimin sahiplenmesi listelenmez, e-posta durur", async () => {
    const { recentNotifications } = await import("../src/server/notify/digest");
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await isler.runChecklistAlerts(AN);
    assert.equal((await kayitlar(ONEK)).length, 1);
    const gunluk = (await recentNotifications(50)).map((r) => r.key);
    assert.ok(gunluk.some((k) => k.startsWith("kontrol-eposta:")), gunluk.join(", "));
    assert.deepEqual(gunluk.filter((k) => k.startsWith(`${ONEK}:`)), []);
  });

  test("90 günden eski bildirim kayıtları iş başlarken silinir; yenisi ve e-postanın kaydı durur", async () => {
    const { startJobRun } = await import("../src/server/jobs/runs");
    const once = (gun: number) => new Date(Date.now() - gun * 86_400_000);
    await db.insert(s.notificationLog).values([
      { key: `${ONEK}:2026-01-05:10:00:1`, channel: "push", sentAt: once(91) },
      { key: `${ONEK}:2026-04-05:10:00:1`, channel: "push", sentAt: once(89) },
      { key: "kontrol-eposta:1:2026-01-05:liste:late", sentAt: once(91) },
    ]);
    await startJobRun("kontrol");
    const kalan = await db.select({ key: s.notificationLog.key }).from(s.notificationLog).orderBy(asc(s.notificationLog.key));
    assert.deepEqual(kalan.map((k) => k.key), [`${ONEK}:2026-04-05:10:00:1`, "kontrol-eposta:1:2026-01-05:liste:late"]);
  });

  // ---------------------------------------------------------------- Cihazın kaydı

  test("cihaz başka kişiye geçince hiçbir seçim taşınmaz (kontrol listesi kapalı, öbürleri başlangıç değerinde); aynı kişinin seçimi kalır", async () => {
    const c = denemeCihazi();
    const abonelik = { endpoint: "https://fcm.googleapis.com/fcm/send/ortak", keys: c.abonelik };
    const satir = async () => (await db.select({ userId: s.pushSubscriptions.userId, checklists: s.pushSubscriptions.checklists, approvals: s.pushSubscriptions.approvals, managerApprovals: s.pushSubscriptions.managerApprovals }).from(s.pushSubscriptions))[0];
    await oturum("deniz");
    const ilk = await eylem.savePushSubscription(abonelik);
    assert.ok(ilk.ok, JSON.stringify(ilk));
    assert.deepEqual([ilk.data.checklists, ilk.data.approvals], [false, true], "kontrol listesi kapalı başlar");
    assert.equal((await eylem.setPushTopics(abonelik.endpoint, { karaoke: true, reminders: true, checklists: true, approvals: false })).ok, true);
    // Verilmeyen konuya dokunulmaz (açık kalmış eski sekme)
    assert.equal((await eylem.setPushTopics(abonelik.endpoint, { karaoke: false, reminders: true })).ok, true);
    // Kart yalnız dokunulan konuyu gönderir
    assert.equal((await eylem.setPushTopics(abonelik.endpoint, { reminders: false })).ok, true);
    assert.equal((await eylem.setPushTopics(abonelik.endpoint, { orders: false })).ok, true);
    const ayni = await eylem.savePushSubscription(abonelik);
    assert.ok(ayni.ok, JSON.stringify(ayni));
    assert.deepEqual([ayni.data.karaoke, ayni.data.reminders, ayni.data.orders, ayni.data.checklists, ayni.data.approvals], [false, false, false, true, false], "açılıştaki tazeleme seçimi silmez");
    // Ortak tablet: önceki kişi çıkış yapmadan (oturumu düştü) öbürü girdi. Kapattıkları yeni kişiyi susturmaz
    await oturum("ece");
    const personel = await eylem.savePushSubscription(abonelik);
    assert.ok(personel.ok, JSON.stringify(personel));
    assert.deepEqual([personel.data.karaoke, personel.data.reminders, personel.data.orders], [true, true, true], "siparişte personelin başlangıcı açık");
    await oturum("mert");
    const devir = await eylem.savePushSubscription(abonelik);
    assert.ok(devir.ok, JSON.stringify(devir));
    assert.deepEqual([devir.data.checklists, devir.data.approvals], [false, true]);
    assert.deepEqual(await satir(), { userId: kisi.mert.id, checklists: false, approvals: true, managerApprovals: true });
    // Müdürün anahtarı kendi sütununu yazar, kartta onu okur; başkasına geçince o da başlangıca döner
    assert.equal((await eylem.setPushTopics(abonelik.endpoint, { karaoke: true, reminders: true, approvals: false })).ok, true);
    assert.deepEqual(await satir(), { userId: kisi.mert.id, checklists: false, approvals: true, managerApprovals: false });
    const mert = await eylem.savePushSubscription(abonelik);
    assert.ok(mert.ok, JSON.stringify(mert));
    assert.equal(mert.data.approvals, false);
    await oturum("omar");
    assert.equal((await eylem.savePushSubscription(abonelik)).ok, true);
    assert.deepEqual(await satir(), { userId: kisi.omar.id, checklists: false, approvals: true, managerApprovals: true });
  });

  test("yöneticiyken kapatılmış onay seçimi müdür olunca geçmez; yeniden yönetici olunca yerinde", async () => {
    const c = denemeCihazi();
    const abonelik = { endpoint: "https://fcm.googleapis.com/fcm/send/rol", keys: c.abonelik };
    const rol = async (role: "admin" | "manager", branchId: string | null) => {
      await db.update(s.users).set({ role, branchId }).where(eq(s.users.id, kisi.asil.id));
      kisi.asil.role = role;
      await oturum("asil");
      const r = await eylem.savePushSubscription(abonelik);
      assert.ok(r.ok, JSON.stringify(r));
      return [r.data.kisi, r.data.rol, r.data.approvals];
    };
    try {
      assert.deepEqual(await rol("admin", null), [kisi.asil.id, "admin", true]);
      assert.equal((await eylem.setPushTopics(abonelik.endpoint, { karaoke: true, reminders: true, approvals: false })).ok, true);
      assert.deepEqual(await rol("manager", "tuzla"), [kisi.asil.id, "manager", true]);
      assert.deepEqual(await rol("admin", null), [kisi.asil.id, "admin", false]);
    } finally {
      await rol("admin", null);
    }
  });

  test("kartı çizen üç sayfa karta kişinin gerçek rolünü verir: müdür 'Onay bildirimleri' anahtarını görür, personel görmez", async () => {
    const sayfalar = {
      hatirlaticilarim: (await import("../src/app/panel/hatirlaticilarim/page")).default,
      karaoke: (await import("../src/app/panel/karaoke/page")).default,
      siparisler: (await import("../src/app/panel/siparisler/page")).default,
    };
    for (const kim of ["asil", "mert", "deniz"] as const) {
      await oturum(kim);
      for (const [ad, Sayfa] of Object.entries(sayfalar)) {
        kartlar.length = 0;
        await ciz(Sayfa());
        assert.deepEqual(kartlar, [kisi[kim].role], `${ad}: ${kim}`);
        assert.equal(can(kartlar[0], "onay"), kim !== "deniz", `${ad}: ${kim}`);
      }
    }
  });

  test("anahtarı açık ama oturumu düşmüş (parolası değişmiş) cihaz sayılmaz: kayıt da yazılmaz", async () => {
    await liste("Açılış", "tuzla");
    await cihaz("deniz", { checklists: true });
    await db.update(s.pushSubscriptions).set({ sessionVersion: 999 }).where(and(eq(s.pushSubscriptions.userId, kisi.deniz.id)));
    const r = await isler.runChecklistAlerts(AN);
    assert.deepEqual([denemeler, await kayitlar(ONEK), r.push], [[], [], undefined]);
  });
});
