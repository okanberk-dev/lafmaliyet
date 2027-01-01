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

import { eq, sql } from "drizzle-orm";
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
  /** Giden e-postaların metni; Resend gibi aynı tekil anahtar ikinci kez gitmez */
  let metinler: string[] = [];
  const anahtarlar = new Set<string>();
  /** Alıcısıyla: aynı ödeme kimin iletisinde kaç kez */
  let giden: { to: string[]; text: string }[] = [];
  /** E-posta servisinin yanıtı: "red" iletiyi geri çevirir, "kopuk" yanıt vermez ama ileti gitmiştir, "kayip" gitmemiştir */
  let postaDurumu: "ok" | "red" | "kopuk" | "kayip" = "ok";
  /** Yalnız bu adresin iletisi geri çevrilir */
  let redAlici = "";
  /** Yalnız bu adresin iletisi yanıtsız kalır ve gitmez */
  let kayipAlici = "";
  const gercekFetch = globalThis.fetch;
  /** İsteğin çerez kabı; null iken istek dışı (sabah işinin arka planı gibi) */
  let kap: object | null = null;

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
    const headers = require("next/headers") as object;
    stub("next/headers", { ...headers, cookies: async () => kap ?? Promise.reject(new Error("istek yok")) });
    stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const hedef = new URL(String(input));
      if (hedef.hostname === "127.0.0.1") return gercekFetch(input, init);
      if (hedef.hostname === "api.resend.com") {
        if (postaDurumu === "kayip" || (kayipAlici && String(init?.body).includes(kayipAlici))) throw new TypeError("fetch failed");
        if (postaDurumu === "red" || (redAlici && String(init?.body).includes(redAlici))) return Response.json({ message: "Invalid `to` field." }, { status: 422 });
        const anahtar = (init?.headers as Record<string, string>)["Idempotency-Key"];
        if (!anahtarlar.has(anahtar)) {
          const ileti = JSON.parse(String(init?.body)) as { subject: string; text: string; to: string[] };
          giden.push(ileti);
          epostalar.push(ileti.subject);
          metinler.push(ileti.text);
        }
        anahtarlar.add(anahtar);
        if (postaDurumu === "kopuk") throw new TypeError("fetch failed");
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
    metinler = [];
    giden = [];
    anahtarlar.clear();
    postaDurumu = "ok";
    redAlici = "";
    kayipAlici = "";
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
    // Sayılacak malzeme varken ayın ilk on gününde e-postaya geçen ayın yarım sayımı da girer: buradan sonrası günden bağımsız
    await db.delete(s.ingredients);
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

  // ---------------------------------------------------------------- Kesintiye denk gelen gönderim

  const odeme = async (ad: string, ek: Partial<typeof s.reminders.$inferInsert> = {}) => {
    const { todayTR } = await import("../src/lib/reminders");
    await db.insert(s.reminders).values({ title: ad, kind: "kira", amount: 1000, dueDate: todayTR(), anchorDate: todayTR(), repeat: "none", remindDaysBefore: 0, ...ek });
  };
  /** Sabah e-postasının baştan başlayan günü: yalnız "Kira" ödemesi, tek alıcı */
  const sabah = async () => {
    await db.execute(sql`DELETE FROM notification_log`);
    await db.execute(sql`DELETE FROM reminders`);
    await db.execute(sql`DELETE FROM notification_recipients`);
    await db.insert(s.notificationRecipients).values({ email: "muhasebe@example.test", name: "Muhasebe" });
    await odeme("Kira");
    process.env.RESEND_API_KEY = "re_deneme";
    const { runReminderDigest } = await import("../src/server/notify/digest");
    return (tetik: "cron" | "manual" = "cron") => runReminderDigest(tetik, { syncedToday: true, sendDeadlineAt: Date.now() + 4_000 });
  };
  const iceren = (ad: string) => metinler.filter((m) => m.includes(ad)).length;
  const kopuk = () => Object.assign(new Error("write CONNECTION_CLOSED"), { code: "CONNECTION_CLOSED" });

  test("sabah e-postası gitti, günlüğü yazılırken veritabanı kapandı: o gün yeniden çalışınca giden kalem ikinci kez gitmez, yenisi gider", async () => {
    const calistir = await sabah();
    // Yalnız gönderimden sonra yazılan satırlar düşer (kalemin kendi anahtarı)
    await db.execute(sql`CREATE FUNCTION gunluk_dusur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.key LIKE 'dil:%' THEN RETURN NEW; END IF; RAISE EXCEPTION 'kapaniyor' USING ERRCODE = '57P01'; END $$`);
    await db.execute(sql`CREATE TRIGGER gunluk_dusur BEFORE INSERT ON notification_log FOR EACH ROW EXECUTE FUNCTION gunluk_dusur()`);
    try {
      await assert.rejects(calistir());
    } finally {
      await db.execute(sql`DROP TRIGGER gunluk_dusur ON notification_log`);
      await db.execute(sql`DROP FUNCTION gunluk_dusur`);
    }
    assert.deepEqual([iceren("Kira"), metinler.length], [1, 1]);
    await odeme("Elektrik");
    assert.equal((await calistir()).status, "sent");
    assert.deepEqual([iceren("Kira"), iceren("Elektrik"), metinler.length], [1, 1, 2]);
    // Üçüncü çalışmada yalnız günlüğe geçmemiş kalem kaldı: ilk ileti aynı anahtarla sorulur (yeniden gitmez), günlük tamamlanır
    assert.equal((await calistir()).status, "sent");
    assert.equal(metinler.length, 2);
    assert.equal((await calistir()).status, "skipped");
  });

  test("onay bekleyen istek: sabah işi aynı gün yeniden çalışınca e-posta ikinci kez gitmez; karar verilmediyse ertesi sabah yeniden söylenir", async () => {
    const calistir = await sabah();
    const [istek] = await db
      .insert(s.staffRequests)
      .values({ kind: "zayi-gec", subject: "zayi-yeni:deneme", title: "Latte ×2", payload: {}, requestedByName: "Ayşe" })
      .returning({ id: s.staffRequests.id });
    try {
      assert.equal((await calistir()).status, "sent");
      assert.deepEqual([iceren("Kira"), iceren("Latte ×2"), metinler.length], [1, 1, 1]);
      assert.equal((await calistir()).status, "skipped", "aynı gün bir daha gitmez");
      await odeme("Elektrik");
      assert.equal((await calistir()).status, "sent");
      assert.deepEqual([iceren("Elektrik"), iceren("Latte ×2"), metinler.length], [1, 1, 2], "yeni kalemin e-postası isteği yinelemez");
      await birGunGecer();
      assert.equal((await calistir()).status, "sent");
      assert.deepEqual([iceren("Latte ×2"), metinler.length], [2, 3], "karar verilene kadar her sabah");
    } finally {
      await db.delete(s.staffRequests).where(eq(s.staffRequests.id, istek.id));
    }
  });

  test("aynısı içerik değişmeden: ikinci çalışma aynı iletiyi aynı anahtarla sorar ve günlüğü tamamlar", async () => {
    const calistir = await sabah();
    await db.execute(sql`CREATE FUNCTION gunluk_dusur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.key LIKE 'dil:%' THEN RETURN NEW; END IF; RAISE EXCEPTION 'kapaniyor' USING ERRCODE = '57P01'; END $$`);
    await db.execute(sql`CREATE TRIGGER gunluk_dusur BEFORE INSERT ON notification_log FOR EACH ROW EXECUTE FUNCTION gunluk_dusur()`);
    try {
      await assert.rejects(calistir());
    } finally {
      await db.execute(sql`DROP TRIGGER gunluk_dusur ON notification_log`);
      await db.execute(sql`DROP FUNCTION gunluk_dusur`);
    }
    assert.equal((await calistir()).status, "sent");
    assert.equal(metinler.length, 1);
    const kayitlar = (await db.select({ key: s.notificationLog.key }).from(s.notificationLog)).map((r) => r.key);
    assert.equal(kayitlar.filter((k) => !k.startsWith("dil:")).length, 1, "kalemin kendi satırı yazıldı");
    assert.equal(kayitlar.filter((k) => k.startsWith("dil:")).length, 0, "biten gönderimin işareti kalmaz");
  });

  test("sabah e-postasının yanıtı gelmedi (gitmiş olabilir): o gün yeni kalemle yeniden çalışınca yinelenmez, ertesi sabah yeniden söylenir", async () => {
    const calistir = await sabah();
    postaDurumu = "kopuk";
    assert.equal((await calistir()).status, "error");
    postaDurumu = "ok";
    await odeme("Elektrik");
    assert.equal((await calistir()).status, "sent");
    assert.deepEqual([iceren("Kira"), iceren("Elektrik"), metinler.length], [1, 1, 2]);
    // Ertesi sabah: gidip gitmediği bilinmeyen kalem kaybolmaz
    const { addDays, todayTR } = await import("../src/lib/reminders");
    await db.execute(sql`UPDATE notification_log SET key = replace(key, ${todayTR()}, ${addDays(todayTR(), -1)}) WHERE key LIKE 'dil:%'`);
    // Tekil anahtar günü taşır: ertesi günün iletisi Resend için yeni
    anahtarlar.clear();
    assert.equal((await calistir()).status, "sent");
    assert.deepEqual([iceren("Kira"), iceren("Elektrik")], [2, 1]);
    assert.equal((await db.select().from(s.notificationLog).where(sql`key like 'dil:%'`)).length, 0, "eski günün işareti silindi");
  });

  const fatura = async (ad: string) => {
    // Fatura bölümü anıyla ayrılır: iki kayıt aynı milisaniyeye düşmesin
    await new Promise((r) => setTimeout(r, 20));
    await db.insert(s.invoices).values({ date: "2026-12-28", supplier: ad, category: "Komisyon", amount: 60, payable: 72, origin: "parasut" });
  };
  /** Bir gün geçti: kayıtlar ve faturalar bir gün geride, Resend'in anahtarları eskidi */
  const birGunGecer = async () => {
    const { addDays, todayTR } = await import("../src/lib/reminders");
    await db.execute(sql`UPDATE notification_log SET key = replace(key, ${todayTR()}, ${addDays(todayTR(), -1)}), sent_at = sent_at - interval '24 hours'`);
    await db.execute(sql`UPDATE invoices SET created_at = created_at - interval '24 hours'`);
    anahtarlar.clear();
  };
  /** Faturalar bölümünün başlangıcı: dün sabah gitmiş */
  const faturaSabahi = async () => {
    const calistir = await sabah();
    await db.delete(s.reminders);
    await db.delete(s.invoices);
    await db.insert(s.notificationLog).values({ key: "invoices:dun", subject: "Dün", ok: true, sentAt: new Date(Date.now() - 20 * 3_600_000) });
    return calistir;
  };

  test("faturalar: gidip gitmediği bilinmeyen e-postanın faturası, o gün yeni fatura gittiyse de ertesi sabah söylenir", async () => {
    const calistir = await faturaSabahi();
    await fatura("BİRİNCİ");
    postaDurumu = "kayip";
    assert.equal((await calistir()).status, "error");
    postaDurumu = "ok";
    await fatura("İKİNCİ");
    assert.equal((await calistir()).status, "sent");
    assert.deepEqual([iceren("BİRİNCİ"), iceren("İKİNCİ")], [0, 1], "aynı gün yalnız yenisi");
    await birGunGecer();
    await fatura("ÜÇÜNCÜ");
    assert.equal((await calistir()).status, "sent");
    assert.deepEqual([iceren("BİRİNCİ") > 0, iceren("ÜÇÜNCÜ")], [true, 1], "gitmemiş olabilen fatura kaybolmaz");
    await birGunGecer();
    assert.equal((await calistir()).status, "skipped", "günlüğe geçince bir daha söylenmez");
  });

  test("faturalar: aynı günün üçüncü çalışması ikincide gideni yinelemez", async () => {
    const calistir = await faturaSabahi();
    await fatura("BİRİNCİ");
    postaDurumu = "kopuk";
    await calistir();
    postaDurumu = "ok";
    await fatura("İKİNCİ");
    assert.equal((await calistir()).status, "sent");
    await fatura("ÜÇÜNCÜ");
    assert.equal((await calistir()).status, "sent");
    assert.deepEqual(["BİRİNCİ", "İKİNCİ", "ÜÇÜNCÜ"].map(iceren), [1, 1, 1]);
  });

  test("üç bölüm birden takılınca sabah e-postası onsuz ve zamanında gider; fatura sonraki gönderimde söylenir", async () => {
    await faturaSabahi();
    await fatura("BİRİNCİ");
    await odeme("Kira");
    const { runReminderDigest, BOLUM_SINIRI_MS } = await import("../src/server/notify/digest");
    const gonder = () => runReminderDigest("cron", { syncedToday: true, sendDeadlineAt: Date.now() + 47_000 });
    const kilit = postgres(process.env.DATABASE_URL!, { max: 1 });
    let birak = () => {};
    const tutuldu = new Promise<void>((tut) => {
      void kilit.begin(async (t) => {
        await t.unsafe("LOCK TABLE ingredients, invoice_categories, job_runs IN ACCESS EXCLUSIVE MODE");
        tut();
        await new Promise<void>((r) => (birak = r));
      });
    });
    await tutuldu;
    const basi = Date.now();
    try {
      const r = await gonder();
      // Süre, kilit bırakılmadan: takılan sorgular ortak havuzun bağlantılarını tutmaz
      assert.ok(Date.now() - basi < BOLUM_SINIRI_MS * 1.75, `bölümler yan yana beklenir: ${Date.now() - basi} ms`);
      // Ayın ilk on gününde "onay bekleyenler" de geçen ayın sayımı için malzemeleri okur ve takılır: gün teste karışmasın
      const eksik = "eksik" in r ? r.eksik?.filter((b) => b !== "onay bekleyenler").toSorted() : null;
      assert.deepEqual([r.status, eksik], ["sent", ["faturalar", "günlük işler", "zamlar"]]);
    } finally {
      birak();
      await kilit.end();
    }
    assert.deepEqual([iceren("Kira"), iceren("BİRİNCİ")], [1, 0]);
    assert.equal((await gonder()).status, "sent");
    assert.deepEqual([iceren("Kira"), iceren("BİRİNCİ")], [1, 1], "okunamayan bölüm gitmiş sayılmaz");
  });

  test("ayrı bağlantı: takılan okuma süresinde düşer, ortak havuzdaki sorgular ve yazımlar kendi yanıtını alır", async () => {
    const { ayriBaglantiyla, getDb } = await import("../src/server/db");
    const kod = (e: unknown) => (e as { code?: string }).code;
    const kilit = postgres(process.env.DATABASE_URL!, { max: 1 });
    let birak = () => {};
    let kilitli: Promise<unknown> = Promise.resolve();
    await new Promise<void>((tut) => {
      kilitli = kilit.begin(async (t) => {
        await t.unsafe("LOCK TABLE invoice_categories IN ACCESS EXCLUSIVE MODE");
        tut();
        await new Promise<void>((r) => (birak = r));
      });
    });
    try {
      let icteki: unknown = null;
      let gec: Promise<unknown> = Promise.resolve();
      const basi = Date.now();
      const takilan = ayriBaglantiyla(400, async () => {
        icteki = getDb();
        // Süre dolduktan sonra başlatılan sorgu gönderilmez
        gec = new Promise((r) => setTimeout(r, 700)).then(() => getDb().select().from(s.branches));
        gec.catch(() => {});
        await Promise.all(Array.from({ length: 8 }, () => getDb().select().from(s.invoiceCategories)));
      });
      takilan.catch(() => {});
      await new Promise((r) => setTimeout(r, 50));
      // Aynı süreçteki başka istekler: takılan okumanın süresinin iki yanına düşen okumalar ve yazımlar
      const disarida = Array.from({ length: 20 }, (_, i) => db.execute<{ n: number }>(sql`select ${i}::int as n from pg_sleep(0.15)`).then((r) => r[0].n));
      const yazimlar = Array.from({ length: 5 }, (_, i) => db.insert(s.integrationState).values({ key: `ayri-${i}`, value: { i } } as never).returning({ key: s.integrationState.key }));
      await assert.rejects(takilan, (e) => kod(e) === "57014");
      assert.ok(Date.now() - basi < 2_000, `${Date.now() - basi} ms`);
      assert.notEqual(icteki, db, "içeride ortak havuz verilmez");
      assert.deepEqual(await Promise.all(disarida), Array.from({ length: 20 }, (_, i) => i));
      assert.deepEqual((await Promise.all(yazimlar)).map((r) => r[0].key), Array.from({ length: 5 }, (_, i) => `ayri-${i}`));
      await assert.rejects(gec, (e) => kod(e) === "57014");
      assert.equal(getDb(), db, "dışarıda ortak havuz");
      // Biten okumanın sonucu döner; arkasında bıraktığı iş ortak havuzla sürer
      let sonra: Promise<unknown> = Promise.resolve();
      const r = await ayriBaglantiyla(5_000, async () => {
        sonra = new Promise((bitti) => setTimeout(bitti, 50)).then(() => getDb());
        return (await getDb().execute<{ bir: number }>(sql`select 1 as bir`))[0].bir;
      });
      assert.deepEqual([r, (await sonra) === db], [1, true]);
      await assert.rejects(ayriBaglantiyla(5_000, async () => getDb().execute(sql`select * from yok_boyle_tablo`)), "okumanın kendi hatası olduğu gibi gider");
    } finally {
      birak();
      await kilitli;
      await kilit.end();
    }
  });

  /** Tabloyu kilitler; dönen işlev kilidi bırakır */
  const kilitle = async (tablo: string) => {
    const k = postgres(process.env.DATABASE_URL!, { max: 1 });
    let birak = () => {};
    let bitti: Promise<unknown> = Promise.resolve();
    await new Promise<void>((tut) => {
      bitti = k.begin(async (t) => {
        await t.unsafe(`LOCK TABLE ${tablo} IN ACCESS EXCLUSIVE MODE`);
        tut();
        await new Promise<void>((r) => (birak = r));
      });
    });
    return async () => {
      birak();
      await bitti;
      await k.end();
    };
  };

  test("takılan ek kutu öbür kutuyu bekletmez, bırakıldıktan sonra ortak havuza geçmez; adı Günlük işler'in notunda", async () => {
    const { getDb } = await import("../src/server/db");
    const { collectDigestExtras } = await import("../src/server/notify/digest-template");
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const { digestStep } = await import("../src/lib/job-health");
    const ac = await kilitle("staff_documents");
    try {
      let sonra: unknown = null;
      const kutu = { title: "Onay bekleyenler", rows: [], button: { label: "Aç", href: "/panel" } } as never;
      const r = await collectDigestExtras(
        [
          {
            key: "staffDocs",
            news: true,
            load: async () => {
              await getDb()
                .select()
                .from(s.staffDocuments)
                .catch(() => {});
              sonra = await Promise.resolve()
                .then(() => getDb())
                .catch((e: unknown) => e);
              return null;
            },
          },
          {
            key: "approvals",
            news: true,
            load: async () => {
              await new Promise((bitti) => setTimeout(bitti, 50));
              for (let i = 0; i < 6; i++) await getDb().select().from(s.branches);
              return { box: kutu, logKeys: [] };
            },
          },
        ],
        GUN,
        { preview: true },
        600,
      );
      assert.deepEqual([r.okunamayan, Object.keys(r.extras)], [["staffDocs"], ["approvals"]]);
      await new Promise((bitti) => setTimeout(bitti, 100));
      assert.equal((sonra as { code?: string } | null)?.code, "57014", "bırakılan kutunun sonraki sorgusu hiçbir havuza gitmez");

      // Sabah işinin tamamı: ödeme gider, okunamayan kutu notta; başka haber yoksa "haber yok" değil hata
      await faturaSabahi();
      const gonder = () => runReminderDigest("cron", { syncedToday: true, sendDeadlineAt: Date.now() + 47_000 });
      const bos = await gonder();
      assert.match(digestStep(bos).error ?? "", /okunamayan bölüm var: personel belgeleri/);
      await odeme("Kira");
      const dolu = await gonder();
      assert.deepEqual([dolu.status, iceren("Kira")], ["sent", 1]);
      assert.match(digestStep(dolu).note ?? "", /sonrakinde söylenir: personel belgeleri/);
    } finally {
      await ac();
    }
  });

  test("bir grubun okunamayan kutusu: adı nota yazılır, kalem öbür grubun gönderimiyle bitmiş sayılmaz; alıcısı olmayan yükleme sayılmaz", async () => {
    const calistir = await faturaSabahi();
    const { addDays, todayTR } = await import("../src/lib/reminders");
    const { DIGEST_EXTRA_SOURCES } = await import("../src/server/notify/digest-extras");
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const { digestStep } = await import("../src/lib/job-health");
    const kaynak = DIGEST_EXTRA_SOURCES.find((k) => k.key === "staffDocs")!;
    const asil = kaynak.load;
    /** Kutu yalnız verilen kapsamda (undefined: firmaya giden e-postanınki) sıradan bir hatayla düşer */
    const bozuk = (kapsam: string | undefined) => (kaynak.load = async (gun, ctx) => (ctx.scope === kapsam ? Promise.reject(new Error("sıradan hata")) : asil(gun, ctx)));
    const kac = (kime: string) => giden.filter((m) => m.to.includes(kime) && m.text.includes("Belgeli Kişi")).length;
    const alici = (email: string, branchIds: string[]) => db.insert(s.notificationRecipients).values({ email, name: email, branchIds });
    await db.insert(s.branches).values({ id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 2 }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const [kisi] = await db.insert(s.staff).values({ branchId: "marina", name: "Belgeli Kişi", kind: "part_time" as const, dailyWage: 1500, personRef: "n:belgeli", startMonth: "2026-01" }).returning({ id: s.staff.id });
    await db.insert(s.staffDocuments).values({ staffId: kisi.id, kind: "hijyen", validUntil: addDays(todayTR(), 10) } as never);
    try {
      // Yalnız şubeye bağlı alıcı: şubenin kutusu düşünce "haber yok" değil hata; sıradan hata gün içinde yeniden denetmez
      await db.delete(s.notificationRecipients);
      await alici("marina@example.test", ["marina"]);
      bozuk("marina");
      const tek = await calistir();
      assert.match(digestStep(tek).error ?? "", /okunamayan bölüm var: personel belgeleri/);
      assert.ok(!("gecici" in tek), "kesinti değil");
      const elle = await runReminderDigest("manual");
      assert.match(elle.status === "error" ? elle.error : "", /bir bölümü okunamadı/);

      // Kimseye gitmeyecek yüklemenin (firmanın) düşmesi hata değildir
      kaynak.load = async (_gun, ctx) => (ctx.scope === undefined ? Promise.reject(new Error("sıradan hata")) : null);
      assert.equal((await calistir()).status, "skipped");

      // Firma ve Marina: Marina'nın kutusu düşer, firmaya gider; ertesi sabah yalnız Marina'ya
      await alici("muhasebe@example.test", []);
      bozuk("marina");
      const ikili = await calistir();
      assert.deepEqual([ikili.status, kac("muhasebe@example.test"), kac("marina@example.test")], ["sent", 1, 0]);
      assert.match(digestStep(ikili).note ?? "", /sonrakinde söylenir: personel belgeleri/);
      kaynak.load = asil;
      await birGunGecer();
      assert.equal((await calistir()).status, "sent");
      assert.deepEqual([kac("muhasebe@example.test"), kac("marina@example.test")], [1, 1], "öğrenmeyen öğrenir, öğrenene yinelenmez");
      await birGunGecer();
      assert.equal((await calistir()).status, "skipped");
    } finally {
      kaynak.load = asil;
      await db.delete(s.staffDocuments);
      await db.delete(s.staff);
      await db.update(s.branches).set({ active: false }).where(sql`id = 'marina'`);
    }
  });

  test("isteğin şube kütüğü: takılan süreli okumanın sorgusu dışarıdaki okumayı bekletmez, düşürmez", async () => {
    const { ayriBaglantiyla, getDb } = await import("../src/server/db");
    const { currentBranches } = await import("../src/server/branch-scope");
    const { tekKutukle, listBranches } = await import("../src/server/branches");
    const ac = await kilitle("invoice_categories");
    try {
      for (const [ad, oku, sar] of [
        ["istek", currentBranches, (f: () => Promise<void>) => f()],
        ["tek kütük", listBranches, tekKutukle],
      ] as const) {
        kap = { get: () => undefined, has: () => false };
        await sar(async () => {
          const takilan = ayriBaglantiyla(1_500, async () => {
            // İki bağlantısı da kilitte: kütük okuması arkalarında bekler
            const kilitte = [1, 2].map((n) => getDb().execute(sql`select ${n}::int, count(*) from invoice_categories`));
            kilitte.forEach((q) => void Promise.resolve(q).catch(() => {}));
            await new Promise((r) => setTimeout(r, 50));
            await oku();
          });
          takilan.catch(() => {});
          await new Promise((r) => setTimeout(r, 200));
          const basi = Date.now();
          assert.ok((await oku()).length > 0, "şube yok");
          assert.ok(Date.now() - basi < 1_000, `${ad}: ${Date.now() - basi} ms bekledi`);
          await assert.rejects(takilan);
        });
      }
    } finally {
      kap = null;
      await ac();
    }
  });

  test("fatura bölümü hata verince öbür haberler gider; başka haber yoksa 'haber yok' değil hata yazılır", async () => {
    await faturaSabahi();
    await fatura("BİRİNCİ");
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const { digestStep } = await import("../src/lib/job-health");
    const gonder = () => runReminderDigest("cron", { syncedToday: true, sendDeadlineAt: Date.now() + 47_000 });
    await db.execute(sql`ALTER TABLE invoice_categories RENAME TO invoice_categories_yok`);
    try {
      const bos = await gonder();
      assert.deepEqual([bos.status, giden.length], ["error", 0]);
      assert.match(digestStep(bos).error ?? "", /okunamayan bölüm var: faturalar/);
      await odeme("Kira");
      const r = await gonder();
      assert.deepEqual([r.status, iceren("Kira"), iceren("BİRİNCİ")], ["sent", 1, 0]);
      assert.match(digestStep(r).note ?? "", /e-postaya girmedi, sonrakinde söylenir: faturalar/);
      assert.equal(digestStep(r).code, "sent");
      await assert.rejects(runReminderDigest("manual"), "elle gönderimde hata gösterilir");
    } finally {
      await db.execute(sql`ALTER TABLE invoice_categories_yok RENAME TO invoice_categories`);
    }
    assert.equal((await gonder()).status, "sent");
    assert.deepEqual([iceren("Kira"), iceren("BİRİNCİ")], [1, 1]);
  });

  test("içeriğini almış olabilecek alıcıda bölüm okunamazsa 'zaten gönderildi' değil hata yazılır; yeni fatura sonra söylenir", async () => {
    await faturaSabahi();
    await fatura("BİRİNCİ");
    await odeme("Kira");
    const { runReminderDigest } = await import("../src/server/notify/digest");
    const { digestStep } = await import("../src/lib/job-health");
    const gonder = () => runReminderDigest("cron", { syncedToday: true, sendDeadlineAt: Date.now() + 47_000 });
    postaDurumu = "kopuk";
    await gonder();
    postaDurumu = "ok";
    await fatura("İKİNCİ");
    await db.execute(sql`ALTER TABLE invoice_categories RENAME TO invoice_categories_yok`);
    try {
      const r = await gonder();
      assert.equal(r.status, "error");
      assert.match(digestStep(r).error ?? "", /okunamayan bölüm var: faturalar/);
    } finally {
      await db.execute(sql`ALTER TABLE invoice_categories_yok RENAME TO invoice_categories`);
    }
    assert.equal((await gonder()).status, "sent");
    assert.deepEqual([iceren("Kira"), iceren("BİRİNCİ"), iceren("İKİNCİ")], [1, 1, 1]);
  });

  test("faturalar: önce bir dile giden, sonra gidip gitmediği bilinmeyen: üçüncü çalışma başkasını gönderse de ertesi sabah söylenir", async () => {
    const calistir = await faturaSabahi();
    await db.delete(s.notificationRecipients);
    await db.insert(s.notificationRecipients).values([
      { email: "tr@example.test", name: "TR" },
      { email: "en@example.test", name: "EN" },
    ]);
    const [en] = await db.insert(s.users).values({ username: "enkisi", name: "En", role: "admin", email: "en@example.test", locale: "en", passwordHash: "x" } as never).returning({ id: s.users.id });
    await fatura("BİRİNCİ");
    redAlici = "en@example.test";
    await calistir();
    redAlici = "";
    await fatura("İKİNCİ");
    kayipAlici = "tr@example.test";
    await calistir();
    kayipAlici = "";
    await fatura("ÜÇÜNCÜ");
    await calistir();
    const trye = (ad: string) => giden.filter((m) => m.to.includes("tr@example.test") && m.text.includes(ad)).length;
    assert.deepEqual([trye("BİRİNCİ"), trye("İKİNCİ"), trye("ÜÇÜNCÜ")], [1, 0, 1]);
    await birGunGecer();
    await fatura("DÖRDÜNCÜ");
    await calistir();
    assert.deepEqual([trye("İKİNCİ"), trye("DÖRDÜNCÜ")], [1, 1], "belirsiz kalan fatura kaybolmaz");
    await db.delete(s.users).where(sql`id = ${en.id}`);
  });

  test("iki alıcı grubunun ortak ödemesi: birinin iletisi geri çevrildiyse o gün yeniden çalışınca ötekine ikinci kez gitmez", async () => {
    const calistir = await sabah();
    await db.delete(s.reminders);
    await db.insert(s.branches).values({ id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 2 }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.notificationRecipients).values({ email: "marina@example.test", name: "Marina", branchIds: ["marina"] });
    await odeme("Kira", { branchId: "marina" });
    redAlici = "marina@example.test";
    await calistir();
    redAlici = "";
    await odeme("Elektrik");
    await calistir();
    const kac = (kime: string, ne: string) => giden.filter((m) => m.to.includes(kime) && m.text.includes(ne)).length;
    assert.deepEqual([kac("muhasebe@example.test", "Kira"), kac("muhasebe@example.test", "Elektrik"), kac("marina@example.test", "Kira")], [1, 1, 1]);
    await db.update(s.branches).set({ active: false }).where(sql`id = 'marina'`);
  });

  test("iki ayrı e-posta alan adres (lira ve yabancı şube): günlüğü yazılamayan iletiler aynı içerikle sorulur, günlük tamamlanır", async () => {
    const calistir = await sabah();
    const { addDays, todayTR } = await import("../src/lib/reminders");
    await db.insert(s.branches).values({ id: "ornek-ke", name: "Örnek KE", kind: "fiziksel", active: true, currency: "KES", country: "KE", sortOrder: 9, posSource: "asilpos" } as never).onConflictDoNothing();
    await db.insert(s.branches).values({ id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 2 }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const [kisi] = await db.insert(s.staff).values({ branchId: "ornek-ke", name: "Deneme Kişi", kind: "part_time" as const, dailyWage: 1500, personRef: "n:deneme", startMonth: "2026-01" }).returning({ id: s.staff.id });
    await db.insert(s.staffDocuments).values({ staffId: kisi.id, kind: "hijyen", validUntil: addDays(todayTR(), 10) } as never);
    await db.delete(s.notificationRecipients);
    await db.insert(s.notificationRecipients).values([
      { email: "iki@example.test", name: "İki", branchIds: ["marina", "ornek-ke"] },
      { email: "tek@example.test", name: "Tek", branchIds: ["marina"] },
    ]);
    await db.execute(sql`CREATE FUNCTION gunluk_dusur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.key LIKE 'dil:%' THEN RETURN NEW; END IF; RAISE EXCEPTION 'kapaniyor' USING ERRCODE = '57P01'; END $$`);
    await db.execute(sql`CREATE TRIGGER gunluk_dusur BEFORE INSERT ON notification_log FOR EACH ROW EXECUTE FUNCTION gunluk_dusur()`);
    try {
      await assert.rejects(calistir());
    } finally {
      await db.execute(sql`DROP TRIGGER gunluk_dusur ON notification_log`);
      await db.execute(sql`DROP FUNCTION gunluk_dusur`);
    }
    const ilk = giden.length;
    assert.ok(ilk >= 2, "iki ayrı e-posta");
    assert.equal((await calistir()).status, "sent");
    assert.equal(giden.length, ilk, "Resend ikinci kez göndermez");
    const kalan = (await db.select({ key: s.notificationLog.key }).from(s.notificationLog)).map((r) => r.key);
    assert.deepEqual([kalan.some((k) => !k.startsWith("dil:")), kalan.filter((k) => k.startsWith("dil:"))], [true, []], "günlük tamamlandı");
    await db.delete(s.staffDocuments);
    await db.delete(s.staff);
    await db.update(s.branches).set({ active: false }).where(sql`id in ('ornek-ke', 'marina')`);
  });

  test("sabah e-postası geri çevrildi: hiçbir kalem gitmiş sayılmaz, sonraki çalışma hepsini gönderir", async () => {
    const calistir = await sabah();
    postaDurumu = "red";
    assert.equal((await calistir()).status, "error");
    postaDurumu = "ok";
    await odeme("Elektrik");
    assert.equal((await calistir()).status, "sent");
    assert.deepEqual([iceren("Kira"), iceren("Elektrik"), metinler.length], [1, 1, 1]);
  });

  test("veritabanı salt okunurken (taşınma) sabah e-postası gönderilmez: kaydı yazılamazdı", async () => {
    const calistir = await sabah();
    await db.execute(sql.raw(`ALTER DATABASE ${DB_NAME} SET default_transaction_read_only = on`));
    const baglantilariKapat = () => admin`select pg_terminate_backend(pid) from pg_stat_activity where datname = ${DB_NAME}`;
    await baglantilariKapat();
    try {
      await assert.rejects(calistir(), (e: { cause?: { code?: string }; code?: string }) => (e.cause?.code ?? e.code) === "25006");
      assert.equal(metinler.length, 0);
    } finally {
      await admin.unsafe(`ALTER DATABASE ${DB_NAME} RESET default_transaction_read_only`);
      await baglantilariKapat();
    }
    assert.equal((await calistir()).status, "sent");
    assert.equal(metinler.length, 1);
  });

  /** Panelin veritabanı bağlantısı: `key` ile başlayan kayıt yazıldıktan hemen sonraki ilk okuma bir kez düşer */
  const kayittanSonraKop = (onek: string) => {
    const asil = { insert: db.insert, select: db.select };
    let kop = false;
    let koptu = 0;
    const hedef = db as unknown as Record<string, unknown>;
    hedef.insert = (tablo: never) => {
      const b = (asil.insert as (t: never) => { values: (v: never) => unknown }).call(db, tablo);
      const values = b.values.bind(b);
      b.values = (v: never) => {
        if (String((v as { key?: string }).key ?? "").startsWith(onek)) kop = true;
        return values(v);
      };
      return b;
    };
    hedef.select = (...a: never[]) => {
      if (kop) {
        kop = false;
        koptu++;
        throw kopuk();
      }
      return (asil.select as (...x: never[]) => unknown).apply(db, a);
    };
    return { koptu: () => koptu, birak: () => Object.assign(hedef, asil) };
  };

  test("haftalık özet: kayıt yazıldıktan hemen sonra bağlantı koparsa aynı işin ikinci denemesi özeti gönderir; iki kez gitmez", async () => {
    await sabah();
    await db.update(s.users).set({ passwordHash: "x" });
    const { runWeeklyStep } = await import("../src/server/weekly/send");
    const { birDaha } = await import("../src/server/jobs/bir-daha");
    const pazartesi = new Date("2026-12-28T08:10:00+03:00");
    const calistir = () => birDaha(() => runWeeklyStep(pazartesi, { deadlineAt: Date.now() + 20_000 }), { sonAn: Date.now() + 10_000, ara: 5 });
    const kopma = kayittanSonraKop("haftalik:");
    try {
      await calistir();
    } finally {
      kopma.birak();
    }
    assert.equal(kopma.koptu(), 1);
    assert.equal(epostalar.length, 1, "özet gitti");
    assert.equal((await calistir()).status, "skip");
    assert.equal(epostalar.length, 1);
    const [satir] = await db.select().from(s.notificationLog).where(sql`key like 'haftalik:%'`);
    assert.deepEqual([satir.ok, satir.error], [true, null]);
  });

  test("vardiya hatırlatması: kayıttan hemen sonra bağlantı koparsa ikinci deneme bildirimi gönderir; öteki şube de bir kez alır", async () => {
    await db.execute(sql`DELETE FROM notification_log`);
    await db.execute(sql`DELETE FROM push_subscriptions`);
    await kisi("sude", "2027-06-01");
    const { DEFAULT_BRANCHES } = await import("../src/lib/branches");
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }))).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const { pushPlanReminders } = await import("../src/server/vardiya/notify");
    const { birDaha } = await import("../src/server/jobs/bir-daha");
    const cuma = new Date("2026-11-27T08:10:00+03:00");
    const calistir = () => birDaha(() => pushPlanReminders(db, cuma), { sonAn: Date.now() + 10_000, ara: 5 });
    const { sendPush } = await import("../src/server/push/send");
    assert.equal(typeof sendPush, "function");
    // Alıcıların cihazları okunurken bir kez düşer
    const asil = db.select;
    let kaldi = 1;
    (db as unknown as Record<string, unknown>).select = (...a: never[]) => {
      if (kaldi && a[0] && "p256dh" in (a[0] as object)) {
        kaldi--;
        throw kopuk();
      }
      return (asil as (...x: never[]) => unknown).apply(db, a);
    };
    try {
      await calistir();
    } finally {
      (db as unknown as Record<string, unknown>).select = asil;
    }
    assert.equal(kaldi, 0);
    const subeler = (await db.select({ key: s.notificationLog.key }).from(s.notificationLog)).map((r) => r.key.split(":")[1]).sort();
    assert.deepEqual([pushlar.length, subeler], [2, ["marina", "tuzla"]]);
    assert.equal((await calistir()).tried, 0);
    assert.equal(pushlar.length, 2);
  });

  /** Marina ve yabancı şube açık, alıcı yok; kutusu düşürülebilen kaynaklar. `is` bitince hepsi geri alınır */
  const kutuSabahi = async (is: (o: Awaited<ReturnType<typeof kutuOrtami>>) => Promise<void>) => {
    const o = await kutuOrtami();
    try {
      await is(o);
    } finally {
      for (const geri of o.geriAl) geri();
      for (const tablo of [s.staffDocuments, s.staff, s.users, s.invoices, s.reminders, s.notificationRecipients]) await db.delete(tablo);
      await db.update(s.branches).set({ active: false }).where(sql`id IN ('marina', 'ornek-ke')`);
    }
  };
  const kutuOrtami = async () => {
    const calistir = await faturaSabahi();
    const { addDays, todayTR } = await import("../src/lib/reminders");
    const { DIGEST_EXTRA_SOURCES } = await import("../src/server/notify/digest-extras");
    const { digestStep } = await import("../src/lib/job-health");
    await db.delete(s.notificationRecipients);
    const sube = { kind: "fiziksel", posSource: "asilpos", active: true };
    for (const b of [{ id: "marina", name: "Marina", sortOrder: 2, ...sube }, { id: "ornek-ke", name: "Örnek KE", sortOrder: 9, currency: "KES", country: "KE", ...sube, active: false }]) await db.insert(s.branches).values(b as never).onConflictDoUpdate({ target: s.branches.id, set: { active: b.active } });
    const geriAl: (() => void)[] = [];
    return {
      calistir,
      digestStep,
      geriAl,
      alici: (email: string, branchIds: string[] = []) => db.insert(s.notificationRecipients).values({ email, name: email, branchIds }),
      kisi: (email: string, ek: object = {}) => db.insert(s.users).values({ username: email.split("@")[0], name: "Kişi", role: "admin", email, passwordHash: "x", ...ek } as never),
      belge: async (ad: string, sube = "marina") => {
        const [k] = await db.insert(s.staff).values({ branchId: sube, name: ad, kind: "part_time" as const, dailyWage: 1500, personRef: `n:${ad}`, startMonth: "2026-01" }).returning({ id: s.staff.id });
        await db.insert(s.staffDocuments).values({ staffId: k.id, kind: "hijyen", validUntil: addDays(todayTR(), 10) } as never);
      },
      /** 60 günü geçmiş hakediş uyarısı, kanal başına bir */
      hakedis: async (kanallar: string[]) => {
        await db.insert(s.integrationState).values({ key: "komisyon.since", value: "2026-01-01" });
        for (const ad of kanallar) await db.insert(s.invoices).values({ date: addDays(todayTR(), -75), supplier: ad, category: "Komisyon", amount: 60, payable: 72 } as never);
      },
      /** Kutunun okuması `sart` sağlanınca düşer; dönen işlev düzeltir */
      boz: (key: string, sart: (ctx: { scope?: unknown; gitmis?: ReadonlySet<string> }) => boolean, hata = () => new Error("sıradan hata")) => {
        const k = DIGEST_EXTRA_SOURCES.find((x) => x.key === key)!;
        const asil = k.load;
        const geri = () => void (k.load = asil);
        geriAl.push(geri);
        k.load = async (gun, ctx) => (sart(ctx) ? Promise.reject(hata()) : asil(gun, ctx));
        return geri;
      },
      /** Kutu hep bu içerikle gelir */
      koy: (key: string, icerik: unknown) => {
        const k = DIGEST_EXTRA_SOURCES.find((x) => x.key === key)!;
        const asil = k.load;
        geriAl.push(() => void (k.load = asil));
        k.load = (async () => icerik) as typeof k.load;
      },
      kac: (kime: string, ne: string) => giden.filter((m) => m.to.includes(`${kime}@example.test`) && m.text.includes(ne)).length,
    };
  };
  const kesinti = () => Object.assign(new Error("write CONNECTION_CLOSED"), { code: "CONNECTION_CLOSED" });

  for (const sube of ["marina", "ornek-ke"])
    for (const dusen of ["ilk", "yeniden"] as const)
      test(`kalemi almış alıcı (${sube}): ertesi sabah kutunun ${dusen} okuması düşerse de ikinci kez almaz, yenisini herkes bir kez alır`, () =>
        kutuSabahi(async (o) => {
          await db.update(s.branches).set({ active: true }).where(sql`id = ${sube}`);
          for (const dil of ["tr", "en"]) {
            await o.kisi(`${dil}@example.test`, { locale: dil });
            await o.alici(`${dil}@example.test`, [sube]);
          }
          await o.belge("Belge Bir", sube);
          redAlici = "en@example.test";
          await o.calistir();
          redAlici = "";
          await birGunGecer();
          await o.belge("Belge İki", sube);
          const geri = o.boz("staffDocs", (c) => c.scope === sube && !!c.gitmis?.size === (dusen === "yeniden"));
          await o.calistir();
          geri();
          for (let gun = 0; gun < 2; gun++) {
            await birGunGecer();
            await o.calistir();
          }
          assert.deepEqual(["Belge Bir", "Belge İki"].flatMap((b) => [o.kac("tr", b), o.kac("en", b)]), [1, 1, 1, 1]);
        }));

  test("firmanın kutusu ertesi sabah okunamaz, kalanı okunurken düzelir: aldığı kalem ikinci kez gitmez", () =>
    kutuSabahi(async (o) => {
      await o.alici("muhasebe@example.test");
      await o.alici("marina@example.test", ["marina"]);
      await o.belge("Belge Bir");
      await o.hakedis(["Pluxee"]);
      const duzelt = ["staffDocs", "commission"].map((k) => o.boz(k, (c) => c.scope === "marina"));
      await o.calistir();
      duzelt.forEach((f) => f());
      await birGunGecer();
      o.boz("staffDocs", (c) => c.scope === undefined && !c.gitmis?.size);
      await o.calistir();
      assert.deepEqual([o.kac("muhasebe", "Belge Bir"), o.kac("marina", "Belge Bir"), o.kac("muhasebe", "Pluxee"), o.kac("marina", "Pluxee")], [1, 1, 1, 1]);
    }));

  test("kutuya sığmayan uyarılar (en çok beş): bir grup bir gün geride kalsa da hepsi iki gruba da bir kez söylenir", () =>
    kutuSabahi(async (o) => {
      const kanallar = ["Pluxee", "Multinet", "Edenred", "Metropol", "Setcard", "Getir", "Yemeksepeti", "Trendyol"];
      await o.alici("muhasebe@example.test");
      await o.alici("marina@example.test", ["marina"]);
      await o.hakedis(kanallar);
      const duzelt = o.boz("commission", (c) => c.scope === "marina");
      await o.calistir();
      duzelt();
      for (let gun = 0; gun < 4; gun++) {
        await birGunGecer();
        await o.calistir();
      }
      for (const kime of ["muhasebe", "marina"]) assert.deepEqual(kanallar.map((k) => o.kac(kime, k)), kanallar.map(() => 1), kime);
      assert.equal((await o.calistir()).status, "skipped");
    }));

  test("hiçbir adresine gidilemeyen grubun okunamayan kutusu: hata ve not yok, öbür grubun kalemi biter", () =>
    kutuSabahi(async (o) => {
      await o.kisi("eski@example.test", { active: false });
      await o.alici("muhasebe@example.test");
      await o.alici("eski@example.test", ["marina"]);
      o.boz("staffDocs", (c) => c.scope === "marina");
      assert.equal((await o.calistir()).status, "skipped");
      await o.belge("Belge Bir");
      const r = await o.calistir();
      assert.deepEqual([r.status, "eksik" in r, o.kac("muhasebe", "Belge Bir")], ["sent", false, 1]);
      assert.ok((await db.select().from(s.notificationLog)).some((x) => x.key.startsWith("belge:")), "kalem bitti");
    }));

  test("firmanın okunamayan kutusu yabancı şubenin kendi kalemini açık tutmaz", () =>
    kutuSabahi(async (o) => {
      await db.update(s.branches).set({ active: true }).where(sql`id = 'ornek-ke'`);
      await o.alici("ke@example.test", ["ornek-ke"]);
      await o.alici("muhasebe@example.test");
      await o.belge("Belge KE", "ornek-ke");
      o.boz("staffDocs", (c) => c.scope === undefined);
      await o.calistir();
      assert.ok((await db.select().from(s.notificationLog)).some((x) => x.key.startsWith("belge:") && x.key.endsWith(":ornek-ke")), "yabancının kalemi bitti");
    }));

  test("kalemi bitmeyen e-posta: Son gönderimler'de görünür, haftalık özet bu sabah söyleneni yinelemez", () =>
    kutuSabahi(async (o) => {
      const { recentNotifications } = await import("../src/server/notify/digest");
      const { buildWeekly } = await import("../src/server/weekly/collect");
      await o.alici("muhasebe@example.test");
      await o.alici("marina@example.test", ["marina"]);
      await o.hakedis(["Pluxee"]);
      const haftalik = async () => (await buildWeekly(new Date(), { budgetMs: 60_000 })).summary.items.filter((i) => i.newsKeys?.some((k) => k.startsWith("komisyon:"))).length;
      assert.equal(await haftalik(), 1);
      o.boz("commission", (c) => c.scope === "marina");
      await o.calistir();
      assert.deepEqual((await recentNotifications(10)).filter((x) => x.key !== "invoices:dun").map((x) => [x.key.split(":")[0], x.recipients]), [["ozet", "muhasebe@example.test"]]);
      assert.equal(await haftalik(), 0);
    }));

  test("e-posta geri çevrilirken bir kutu kesintiden okunamadıysa gün içinde yeniden denenir; kontrol listesi notu hatada da yazılır", () =>
    kutuSabahi(async (o) => {
      await o.alici("muhasebe@example.test");
      await odeme("Kira");
      o.boz("kontrol", () => true, kesinti);
      redAlici = "muhasebe@example.test";
      const r = await o.calistir();
      assert.deepEqual([r.status, "gecici" in r], ["error", true]);
      assert.match(o.digestStep(r).note ?? "", /Kontrol geçmişi/);
    }));

  test("firmanın e-postası geri çevrilirken şubeninki gittiyse haftalık özet o haberi düşürmez", () =>
    kutuSabahi(async (o) => {
      const { buildWeekly } = await import("../src/server/weekly/collect");
      await o.alici("muhasebe@example.test");
      await o.alici("marina@example.test", ["marina"]);
      await o.hakedis(["Pluxee"]);
      redAlici = "muhasebe@example.test";
      await o.calistir();
      assert.deepEqual([o.kac("muhasebe", "Pluxee"), o.kac("marina", "Pluxee")], [0, 1]);
      const { items } = (await buildWeekly(new Date(), { budgetMs: 60_000 })).summary;
      assert.equal(items.filter((i) => i.newsKeys?.some((k) => k.startsWith("komisyon:"))).length, 1);
    }));

  test("yalnız onay bekleyenleri taşıyan e-posta da Son gönderimler'de görünür", () =>
    kutuSabahi(async (o) => {
      const { recentNotifications } = await import("../src/server/notify/digest");
      await o.alici("muhasebe@example.test");
      o.koy("approvals", { box: { title: "Onay bekleyenler", lines: [{ text: "1 istek onay bekliyor" }], href: "/panel/onaylar", link: "Aç", subjectPart: null }, logKeys: [] });
      assert.equal((await o.calistir()).status, "sent");
      assert.deepEqual((await recentNotifications(10)).filter((x) => x.key !== "invoices:dun").map((x) => [x.ok, x.recipients]), [[true, "muhasebe@example.test"]]);
    }));

  test("yalnız bir şubenin alıcısına giden kalem o şubenin Son gönderimler'inde görünür; işletme geneli alıcı da aldıysa yalnız Tümü'de", () =>
    kutuSabahi(async (o) => {
      const { recentNotifications } = await import("../src/server/notify/digest");
      const satirlar = async (kapsam?: string) => (await recentNotifications(20, kapsam)).filter((x) => x.key !== "invoices:dun").map((x) => x.recipients);
      await o.alici("marina@example.test", ["marina"]);
      await odeme("Kira", { branchId: "marina" });
      await o.calistir();
      assert.deepEqual([await satirlar("marina"), await satirlar("tuzla"), await satirlar()], [["marina@example.test"], [], ["marina@example.test"]]);
      await o.alici("muhasebe@example.test");
      await odeme("Elektrik", { branchId: "marina" });
      await o.calistir();
      assert.deepEqual([(await satirlar("marina")).length, (await satirlar()).length], [1, 2]);
    }));

  test("bir dili geri çevrilen e-posta: Son gönderimler gideni gitti, gitmeyeni gitmedi diye ayrı gösterir", () =>
    kutuSabahi(async (o) => {
      const { recentNotifications } = await import("../src/server/notify/digest");
      for (const dil of ["tr", "en"]) {
        await o.kisi(`${dil}@example.test`, { locale: dil });
        await o.alici(`${dil}@example.test`);
      }
      await o.belge("Belge Bir");
      redAlici = "en@example.test";
      await o.calistir();
      const satirlar = (await recentNotifications(10)).filter((x) => x.key !== "invoices:dun").map((x) => [x.ok, x.recipients]);
      assert.deepEqual(satirlar.sort(), [[false, "en@example.test"], [true, "tr@example.test"]]);
    }));

  test("e-posta geri çevrildi ve bir kutu okunamadı: not okunamayan bölümü yine söyler", () =>
    kutuSabahi(async (o) => {
      await o.alici("muhasebe@example.test");
      await odeme("Kira");
      o.boz("staffDocs", () => true);
      redAlici = "muhasebe@example.test";
      const r = await o.calistir();
      assert.equal(r.status, "error");
      assert.match(o.digestStep(r).note ?? "", /sonrakinde söylenir: personel belgeleri/);
    }));

  test("bir grubun gidip gitmediği bilinmeyen faturası, faturayı kesin alan öbür gruba ertesi sabah yinelenmez", () =>
    kutuSabahi(async (o) => {
      await o.alici("muhasebe@example.test");
      await o.alici("marina@example.test", ["marina"]);
      const subeninFaturasi = async (ad: string) => (await fatura(ad), await db.update(s.invoices).set({ branchId: "marina" }).where(sql`supplier = ${ad}`));
      await subeninFaturasi("BİRİNCİ");
      kayipAlici = "muhasebe@example.test";
      await o.calistir();
      kayipAlici = "";
      await subeninFaturasi("İKİNCİ");
      await o.calistir();
      await birGunGecer();
      await o.calistir();
      assert.deepEqual([o.kac("marina", "BİRİNCİ"), o.kac("marina", "İKİNCİ")], [1, 1]);
      assert.ok(o.kac("muhasebe", "BİRİNCİ") >= 1 && o.kac("muhasebe", "İKİNCİ") >= 1, "belirsiz kalan kaybolmaz");
      const once = giden.length;
      await birGunGecer();
      await o.calistir();
      assert.equal(giden.length, once, "ertesi gün kimseye yinelenmez");
    }));

  test("ilk okumada düşen kutu kalanı okunurken geldiyse bölüm eksik sayılmaz", () =>
    kutuSabahi(async (o) => {
      await o.alici("muhasebe@example.test");
      await o.alici("marina@example.test", ["marina"]);
      await o.belge("Belge Bir");
      await o.hakedis(["Pluxee"]);
      const duzelt = ["staffDocs", "commission"].map((k) => o.boz(k, (c) => c.scope === "marina"));
      await o.calistir();
      duzelt.forEach((f) => f());
      await birGunGecer();
      await odeme("Kira");
      o.boz("staffDocs", (c) => c.scope === undefined && !c.gitmis?.size);
      const r = await o.calistir();
      assert.deepEqual([r.status, "eksik" in r, o.kac("muhasebe", "Belge Bir"), o.kac("marina", "Belge Bir")], ["sent", false, 1, 1]);
    }));

  /** Aynı alıcı grubunda biri Türkçe, biri İngilizce iki adres: dil başına ayrı ileti gider */
  const ikiDil = async (o: { kisi: (e: string, v: { locale: string }) => Promise<unknown>; alici: (e: string) => Promise<unknown> }, sira: readonly string[]) => {
    for (const dil of sira) {
      await o.kisi(`${dil}@example.test`, { locale: dil });
      await o.alici(`${dil}@example.test`);
      await new Promise((r) => setTimeout(r, 5)); // ekleme sırası, iletinin dil sırasıdır
    }
  };

  for (const sira of [["tr", "en"], ["en", "tr"]]) {
    test(`bir dili belirsiz kalan sabahta gelen yeni fatura, aynı gün yeniden çalışınca yinelenmez (${sira.join(", ")})`, () =>
      kutuSabahi(async (o) => {
        await ikiDil(o, sira);
        await fatura("BİRİNCİ");
        kayipAlici = "tr@example.test";
        await o.calistir();
        kayipAlici = "";
        await fatura("İKİNCİ");
        await odeme("Elektrik");
        await o.calistir();
        assert.equal((await o.calistir()).status, "skipped", "yeni bir şey yok");
        await odeme("Su");
        await o.calistir();
        assert.deepEqual([o.kac("tr", "İKİNCİ"), o.kac("en", "İKİNCİ"), o.kac("tr", "Su"), o.kac("en", "Su")], [1, 1, 1, 1]);
      }));

    test(`ulaşmış ama yanıtı gelmemiş fatura o gün ikinci kez gitmez (${sira.join(", ")})`, () =>
      kutuSabahi(async (o) => {
        await ikiDil(o, sira);
        const asil = globalThis.fetch;
        o.geriAl.push(() => void (globalThis.fetch = asil));
        let yanitsiz = true;
        globalThis.fetch = (async (i: RequestInfo | URL, n?: RequestInit) => {
          const r = await asil(i, n);
          if (yanitsiz && String(i).includes("resend") && String(n?.body).includes("tr@example.test")) throw new TypeError("fetch failed");
          return r;
        }) as typeof fetch;
        await fatura("BİRİNCİ");
        await o.calistir();
        await fatura("İKİNCİ");
        await o.calistir();
        yanitsiz = false;
        await odeme("Elektrik");
        await o.calistir();
        assert.deepEqual([o.kac("tr", "İKİNCİ"), o.kac("en", "İKİNCİ"), o.kac("tr", "Elektrik"), o.kac("en", "Elektrik")], [1, 1, 1, 1]);
      }));
  }

  test("ikinci çalışmada giden dil de Son gönderimler'de görünür (öbür grubun e-postası hâlâ geri çevrilirken)", () =>
    kutuSabahi(async (o) => {
      const { recentNotifications } = await import("../src/server/notify/digest");
      await ikiDil(o, ["tr", "en"]);
      await o.alici("marina@example.test", ["marina"]);
      await odeme("Kira", { branchId: "marina" });
      const asil = globalThis.fetch;
      o.geriAl.push(() => void (globalThis.fetch = asil));
      let red = ["en@example.test", "marina@example.test"];
      globalThis.fetch = (async (i: RequestInfo | URL, n?: RequestInit) =>
        String(i).includes("resend") && red.some((x) => String(n?.body).includes(x)) ? Response.json({ message: "Invalid `to` field." }, { status: 422 }) : asil(i, n)) as typeof fetch;
      await o.calistir();
      red = ["marina@example.test"];
      await o.calistir();
      const giden = (await recentNotifications(20)).filter((x) => x.key !== "invoices:dun" && x.ok).map((x) => x.recipients);
      assert.deepEqual(giden.sort(), ["en@example.test", "tr@example.test"]);
    }));
});
