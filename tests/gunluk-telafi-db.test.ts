// Sabah işinin gün içindeki telafisi, gerçek Postgres'te (src/server/jobs/telafi.ts; docs/BILDIRIMLER.md › Sabah işi yarım
// kaldıysa): bugün çalışmamış sabah işi için uç aynı anda gelen isteklerden yalnız birinde, yarım saatte bir ve günde en çok üç
// kez çağrılır; işi tamam günde hiç çağrılmaz. İkinci çalışma sabah bildirimini ve sayım bildirimini aynı kişiye ikinci kez
// göndermez (öteki adımların kendi kayıtları var).
//
// TELAFI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.

import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";

import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { KESINTI_ADIMI, KESINTI_KODU } from "../src/lib/gunluk-telafi";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.TELAFI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_telafi_${process.pid}`;
const GUN = "2026-12-28";
const an = (saat: string) => new Date(`${GUN}T${saat}:00+03:00`);

describe("Sabah işinin telafisi", { skip: !SERVER_URL && "TELAFI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let telafi: typeof import("../src/server/jobs/telafi");
  let sunucu: Server;
  let cagrilar: string[] = [];
  let durum = 200;
  /** Bildirim servisinin yanıtı: 0 ise yanıt hiç gelmez (ağ koptu) */
  let pushDurumu = 201;
  let pushlar: string[] = [];
  let epostalar: string[] = [];
  const gercekFetch = globalThis.fetch;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    sunucu = createServer((req, res) => {
      cagrilar.push(`${req.method} ${req.url} ${req.headers.authorization ?? "-"} ${req.headers.cookie ?? "-"}`);
      res.writeHead(durum, durum === 302 ? { location: "/baska" } : {}).end("{}");
    });
    await new Promise<void>((r) => sunucu.listen(0, "127.0.0.1", r));
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "telafi-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      CRON_SECRET: "deneme-anahtari",
      VERCEL_ENV: "production",
      APP_URL: `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}/`,
    });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const hedef = new URL(String(input));
      if (hedef.hostname === "127.0.0.1") return gercekFetch(input, init);
      if (hedef.hostname === "api.resend.com") {
        epostalar.push((JSON.parse(String(init?.body)) as { subject: string }).subject);
        return Response.json({ id: `deneme-${epostalar.length}` });
      }
      if (hedef.hostname !== "fcm.googleapis.com") return Response.json({ error: "denemede yok" }, { status: 404 });
      if (pushDurumu === 201) pushlar.push(hedef.pathname.split("/").pop()!);
      if (!pushDurumu) throw new TypeError("fetch failed");
      return new Response(null, { status: pushDurumu });
    }) as typeof fetch;
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    telafi = await import("../src/server/jobs/telafi");
  });

  after(async () => {
    globalThis.fetch = gercekFetch;
    await new Promise((r) => sunucu?.close(r));
    await (db as unknown as { $client: postgres.Sql } | undefined)?.$client.end({ timeout: 5 });
    if (admin) {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
      await admin.end({ timeout: 5 });
    }
  });

  beforeEach(async () => {
    await db.delete(s.jobRuns);
    await db.delete(s.integrationState);
    cagrilar = [];
    pushlar = [];
    epostalar = [];
    durum = 200;
    pushDurumu = 201;
    telafi.telafiyiSifirla();
  });

  const kosu = (saat: string, v: Partial<typeof s.jobRuns.$inferInsert> = {}) => db.insert(s.jobRuns).values({ job: "gunluk", startedAt: an(saat), finishedAt: an(saat), status: "ok", steps: {}, ...v });

  test("bugün çalışmamışsa uç Vercel'in çağırdığı gibi çağrılır; aynı anda gelen isteklerden yalnız biri çağırır", async () => {
    await kosu("08:10", { startedAt: new Date("2026-12-27T05:10:00Z") });
    const r = await Promise.all(Array.from({ length: 6 }, () => telafi.gunlukTelafi(an("11:00"))));
    assert.deepEqual(r.sort(), ["bekle", "bekle", "bekle", "bekle", "bekle", "cagrildi"]);
    assert.deepEqual(cagrilar, ["GET /api/cron/gunluk Bearer deneme-anahtari -"]);
  });

  test("yarım saatten önce yeniden çağrılmaz, günde en çok üç kez; ertesi gün yeniden başlar", async () => {
    const r: string[] = [];
    for (const saat of ["10:00", "10:20", "10:31", "11:02", "11:40", "15:00"]) r.push(await telafi.gunlukTelafi(an(saat)));
    assert.deepEqual(r, ["cagrildi", "bekle", "cagrildi", "cagrildi", "bekle", "bekle"]);
    assert.equal(cagrilar.length, 3);
    assert.equal(await telafi.gunlukTelafi(new Date("2026-12-29T10:00:00+03:00")), "cagrildi");
  });

  test("iş tamamsa, sürüyorsa ya da hatası kesintiden değilse çağrılmaz; kesintide adımı düştüyse çağrılır", async () => {
    await kosu("08:10");
    assert.equal(await telafi.gunlukTelafi(an("11:00")), "tamam");
    await db.delete(s.jobRuns);
    await kosu("10:58", { status: "running", finishedAt: null });
    assert.equal(await telafi.gunlukTelafi(an("11:00")), "bekle");
    await db.delete(s.jobRuns);
    await kosu("08:10", { status: "partial", steps: { sync: "error" } });
    assert.equal(await telafi.gunlukTelafi(an("11:00")), "tamam");
    assert.equal(cagrilar.length, 0);
    assert.equal((await db.select().from(s.integrationState)).length, 0, "olağan günde hiçbir şey yazılmaz");
    await db.delete(s.jobRuns);
    await kosu("08:10", { status: "partial", steps: { sync: "error", [KESINTI_ADIMI]: KESINTI_KODU } });
    assert.equal(await telafi.gunlukTelafi(an("11:00")), "cagrildi");
  });

  test("bakış: yalnız telafi saatinde ve anahtar varken, süreç başına 10 dakikada bir; iş tamam görülünce o gün bir daha bakılmaz", async () => {
    assert.equal(telafi.claimGunlukTelafi(an("09:29")), false);
    assert.equal(telafi.claimGunlukTelafi(an("21:00")), false);
    assert.deepEqual([telafi.claimGunlukTelafi(an("10:00")), telafi.claimGunlukTelafi(an("10:09")), telafi.claimGunlukTelafi(an("10:10"))], [true, false, true]);
    await kosu("08:10");
    await telafi.gunlukTelafi(an("10:10"));
    assert.equal(telafi.claimGunlukTelafi(an("16:00")), false);
    assert.equal(telafi.claimGunlukTelafi(new Date("2026-12-29T10:00:00+03:00")), true, "ertesi gün");
    telafi.telafiyiSifirla();
    delete process.env.CRON_SECRET;
    try {
      assert.equal(telafi.claimGunlukTelafi(an("10:00")), false);
    } finally {
      process.env.CRON_SECRET = "deneme-anahtari";
    }
  });

  test("önizlemede çağrılmaz; anahtar yönlendirilen ya da şifresiz adrese gitmez", async () => {
    process.env.VERCEL_ENV = "preview";
    try {
      assert.equal(await telafi.gunlukTelafi(an("11:00")), "tamam");
    } finally {
      process.env.VERCEL_ENV = "production";
    }
    durum = 302;
    assert.equal(await telafi.gunlukTelafi(an("11:00")), "hata");
    assert.deepEqual(cagrilar.map((c) => c.split(" ")[1]), ["/api/cron/gunluk"], "yönlendirme izlenmez");
    const adres = process.env.APP_URL;
    process.env.APP_URL = "http://panel.example.test";
    try {
      assert.equal(await telafi.gunlukTelafi(an("12:00")), "hata");
      assert.equal(cagrilar.length, 1);
    } finally {
      process.env.APP_URL = adres;
    }
  });

  const kisi = async (ad: string, gun: string) => {
    const [u] = await db.insert(s.users).values({ email: `${ad}@example.test`, name: ad, role: "admin", active: true, passwordHash: "x" }).returning({ id: s.users.id, sessionVersion: s.users.sessionVersion });
    const k = createECDH("prime256v1");
    k.generateKeys();
    await db.insert(s.pushSubscriptions).values({ userId: u.id, endpoint: `https://fcm.googleapis.com/fcm/send/${ad}`, p256dh: k.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url"), sessionVersion: u.sessionVersion, reminders: true });
    await db.insert(s.userReminders).values({ userId: u.id, title: "Deneme", dueDate: gun, anchorDate: gun });
  };

  test("ikinci çalışma: hatırlatıcı özeti kişi başına, sayım bildirimi gün başına bir kez gider", async () => {
    const { pushReminderSummaries } = await import("../src/server/notify/reminder-push");
    const { pushMonthEndCount } = await import("../src/server/notify/count-push");
    await kisi("ada", "2026-12-30");
    assert.equal((await pushReminderSummaries("2026-12-31")).sent, 1);
    // Araya giren ikinci kişi özetini alır, birincisi ikinci kez almaz
    await kisi("ece", "2026-12-30");
    assert.deepEqual(await Promise.all([pushReminderSummaries("2026-12-31"), pushReminderSummaries("2026-12-31")]).then((r) => r.reduce((t, x) => t + x.sent, 0)), 1);
    assert.deepEqual(pushlar, ["ada", "ece"]);
    pushlar = [];
    assert.equal((await pushReminderSummaries("2027-01-01")).sent, 2, "ertesi sabah ikisine de");
    pushlar = [];
    await db.insert(s.ingredients).values({ name: "Deneme süt", category: "Süt", unit: "ml", packagePrice: 40, packageSize: 1000, priceSource: "manual", countUnit: "LT", countGroup: "SÜT" });
    const ilk = await pushMonthEndCount(new Date("2026-12-31T08:10:00+03:00"));
    assert.deepEqual([ilk.status, ilk.sent], ["sent", 2]);
    const ikinci = await pushMonthEndCount(new Date("2026-12-31T11:00:00+03:00"));
    assert.deepEqual([ikinci.sent, ikinci.failed, pushlar.length], [0, 0, 2]);
  });

  test("gidemeyen bildirim aynı gün yeniden denenir; gitmiş olabilen denenmez", async () => {
    await db.execute(sql`DELETE FROM push_subscriptions`);
    await db.execute(sql`DELETE FROM user_reminders`);
    const { pushReminderSummaries } = await import("../src/server/notify/reminder-push");
    const { pushMonthEndCount } = await import("../src/server/notify/count-push");
    await kisi("eda", "2027-01-30");
    // Bildirim servisi geri çevirdi: kesin gitmedi
    pushDurumu = 503;
    assert.deepEqual(await pushReminderSummaries("2027-01-31"), { users: 1, sent: 0, failed: 1 });
    assert.deepEqual([(await pushMonthEndCount(new Date("2027-01-31T08:10:00+03:00"))).failed], [1]);
    pushDurumu = 201;
    assert.deepEqual(await pushReminderSummaries("2027-01-31"), { users: 1, sent: 1, failed: 0 }, "ikinci çalışma gönderir");
    assert.equal((await pushMonthEndCount(new Date("2027-01-31T11:00:00+03:00"))).sent, 1);
    assert.equal((await pushReminderSummaries("2027-01-31")).users, 0, "giden bir daha gitmez");
    // Yanıt gelmedi: gitmiş olabilir
    pushDurumu = 0;
    assert.equal((await pushReminderSummaries("2027-02-01")).failed, 1);
    pushDurumu = 201;
    assert.deepEqual(await pushReminderSummaries("2027-02-01"), { users: 0, sent: 0, failed: 0 });
  });

  test("günde bir: bağlantı sahiplenirken, gönderirken ya da bırakırken koparsa bildirim o gün yine gider, iki kez gitmez", async () => {
    const { gundeBirGonder, birakilanlariTemizle } = await import("../src/server/notify/gunde-bir");
    const tamam = { sent: 1, removed: 0, failed: 0 };
    const kopuk = () => Object.assign(new Error("write CONNECTION_CLOSED"), { code: "CONNECTION_CLOSED" });
    let giden = 0;
    const gonder = async () => (giden++, tamam);
    const duser = async () => Promise.reject(kopuk());
    /** Gerçek veritabanı; `once`: sorgu yazılmadan düşer, `sonra`: yazıldı ama yanıtı kayboldu */
    const bozuk = (nasil: ("once" | "sonra" | "saglam")[]) =>
      new Proxy(db, {
        get: (h, ad) =>
          ad !== "execute"
            ? Reflect.get(h, ad)
            : async (q: never) => {
                const n = nasil.shift() ?? "saglam";
                if (n === "once") throw kopuk();
                const r = await db.execute(q);
                if (n === "sonra") throw kopuk();
                return r;
              },
      });
    // Sahiplenme yazıldı, yanıtı kayboldu: aynı koşunun ikinci denemesi (birDaha) kendi kaydını tanır, başka çalışma tanımaz
    await assert.rejects(gundeBirGonder("hatirlatici", GUN, 1, gonder, bozuk(["sonra"])), /CONNECTION_CLOSED/);
    const ikisi = await Promise.all([gundeBirGonder("hatirlatici", GUN, 1, gonder, db), gundeBirGonder("hatirlatici", GUN, 1, gonder, db)]);
    assert.deepEqual([ikisi.filter(Boolean).length, giden], [1, 1], "aynı anda iki çalışmadan yalnız biri");
    // Gönderim başlamadan düştü (alıcıların cihazları okunamadı): kayıt bırakılır
    await assert.rejects(gundeBirGonder("hatirlatici", GUN, 2, duser, db), /CONNECTION_CLOSED/);
    assert.deepEqual(await gundeBirGonder("hatirlatici", GUN, 2, gonder, db), tamam);
    // Bırakma da düştü: aynı süreç yeniden dener; iş biterken de temizlenir (telafi başka sunucuda çalışabilir)
    await assert.rejects(gundeBirGonder("hatirlatici", GUN, 3, duser, bozuk(["saglam", "once"])), /CONNECTION_CLOSED/);
    const kayitli = async () => Object.keys(((await db.select().from(s.integrationState))[0].value as { giden: Record<string, string> }).giden).sort();
    assert.deepEqual(await kayitli(), ["1", "2", "3"]);
    await birakilanlariTemizle(db);
    assert.deepEqual(await kayitli(), ["1", "2"]);
    assert.deepEqual(await gundeBirGonder("hatirlatici", GUN, 3, gonder, db), tamam);
    assert.equal(giden, 3);
    for (const k of [1, 2, 3]) assert.equal(await gundeBirGonder("hatirlatici", GUN, k, gonder, db), null);
    await birakilanlariTemizle(db);
    assert.deepEqual(await kayitli(), ["1", "2", "3"], "giden bildirimin kaydı silinmez");
  });

  test("bildirim gittikten sonra cihazın kaydı yazılamazsa gönderim düşmez (gitmiş bildirim gitmedi sayılmaz)", async () => {
    await db.execute(sql`DELETE FROM push_subscriptions`);
    await kisi("can", "2027-03-01");
    await kisi("cem", "2027-03-01");
    const { sendPush } = await import("../src/server/push/send");
    await db.execute(sql`CREATE FUNCTION dusur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'yazilamaz'; END $$`);
    await db.execute(sql`CREATE TRIGGER dusur BEFORE UPDATE OR DELETE ON push_subscriptions FOR EACH ROW EXECUTE FUNCTION dusur()`);
    try {
      for (const [yanit, beklenen] of [[503, { sent: 0, failed: 2 }], [410, { sent: 0, failed: 2 }], [201, { sent: 2, failed: 0 }]] as const) {
        pushDurumu = yanit;
        const r = await sendPush("reminders", { kind: "reminders", title: "a", body: "b", url: "/panel", tag: "x" });
        assert.deepEqual({ sent: r.sent, failed: r.failed }, beklenen, `${yanit}`);
      }
    } finally {
      await db.execute(sql`DROP TRIGGER dusur ON push_subscriptions`);
    }
  });

  test("sabah işinin kendisi aynı gün iki kez çalışınca (gerçek adımlar) ikinci e-posta ve bildirim gitmez", async () => {
    await db.execute(sql`DELETE FROM push_subscriptions`);
    await db.execute(sql`DELETE FROM user_reminders`);
    const { todayTR } = await import("../src/lib/reminders");
    await kisi("nil", todayTR());
    await db.insert(s.notificationRecipients).values({ email: "muhasebe@example.test", name: "Muhasebe" });
    await db.insert(s.reminders).values({ title: "Kira", kind: "kira", amount: 1000, dueDate: todayTR(), anchorDate: todayTR(), repeat: "none", remindDaysBefore: 0 });
    process.env.RESEND_API_KEY = "re_deneme";
    const { GET } = await import("../src/app/api/cron/gunluk/route");
    const calistir = () => GET({ headers: new Headers({ authorization: "Bearer deneme-anahtari" }) } as never);
    assert.equal((await calistir()).status, 200);
    assert.ok(epostalar.length >= 1, "sabah e-postası gitti");
    assert.deepEqual(pushlar.filter((x) => x === "nil").length >= 1, true, "sabah bildirimi gitti");
    const ilk = { e: [...epostalar], p: [...pushlar], g: (await db.select().from(s.notificationLog)).length };
    assert.equal((await calistir()).status, 200);
    assert.deepEqual({ e: epostalar, p: pushlar, g: (await db.select().from(s.notificationLog)).length }, ilk);
    assert.equal((await db.select().from(s.jobRuns)).length, 2);
  });
});
