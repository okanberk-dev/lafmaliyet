// Şube tipine göre ekranlar ve örtük Tuzla bağı (KP-10), gerçek Postgres'te:
// - örtük bağ: yeni TR kafe şubesi (Bodrum) çalışma takvimini, komisyon sürelerini ve eski kasa ay yedeğini bugünkü gibi
//   Tuzla'dan okur; Kenya perakende (Nairobi), Kenya kafe (Mombasa) ve Türkiye perakende (İzmir) şubesi kendi boş
//   değeriyle (varsayılanlar) başlar; elle "Tuzla ile aynı" seçilince Tuzla'dan okur, ayrılınca o anki değer kopyalanır;
// - Paraşüt: yabancı şube hesap açmaz (hesap listesinde yok, eşitlenmez); perakende TR şube kendi (bağlanmamış) hesabıyla;
//   Tuzla'nın hesabını Tuzla, Marina ve Bodrum kullanır;
// - sayım hatırlatmaları (inceleme bulgusu 1): perakende şube sayılacak şube değil; ay sonu bildirimi, sabah e-postası ve
//   zil (seçiliyken ve "Tümü"de) onu saymaz, Tuzla, Marina ve öbür kafe şubeleri bugünkü gibi;
// - hakediş süresi (inceleme bulgusu 2): yabancı kafe şubesinin varsayılan süresi Tuzla'nın uzun platform süresini kısaltmaz;
// - eylemler: seçili şube (çerez) perakendeyse hammadde, yabancıysa maaş ve Paraşüt eylemi "… bu şubede kullanılmıyor"
//   der; Tuzla, Marina ve "Tümü" seçiliyken kapı geçilir (eylemin kendi doğrulaması sürer). Formun şubesini alan eylem
//   (komisyon süreleri) o şubenin tipine bakar.
//
// IS_TURU_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/is-turu-ekranlari-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { CALENDAR_GROUP, COMMISSION_GROUP, MODPOS_GROUP } from "../src/lib/branch-settings/groups";
import { BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { CASH_EVENING_HOUR } from "../src/lib/cash-report";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.IS_TURU_TEST_DATABASE_URL;
const DB_NAME = `lm_is_turu_${process.pid}`;
const SECRET = "is-turu-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const PASSWORD = "Is-Turu-Testi-4821";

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

/** Yeni şubeler: profil sütunları açıkça (sihirbazın yazdığı gibi) */
const YENI = [
  { id: "bodrum", name: "Bodrum", sortOrder: 4, features: ["yemek_karti"], country: "TR", currency: "TRY", businessType: "kafe", sector: null, locale: "tr" },
  { id: "nairobi", name: "Nairobi", sortOrder: 5, features: ["barkod", "stok", "iade", "mobilpara"], country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" },
  { id: "mombasa", name: "Mombasa", sortOrder: 6, features: ["yemek_karti"], country: "KE", currency: "KES", businessType: "kafe", sector: null, locale: "en" },
  { id: "izmir", name: "İzmir", sortOrder: 7, features: ["barkod", "stok"], country: "TR", currency: "TRY", businessType: "perakende", sector: "ev_yasam", locale: "tr" },
] as const;

describe("şube tipine göre ekranlar ve örtük bağ, veritabanında", { skip: !SERVER_URL && "IS_TURU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let settingsDb: typeof import("../src/server/branch-settings");
  let ingredients: typeof import("../src/server/actions/ingredients");
  let costs: typeof import("../src/server/actions/costs");
  let parasut: typeof import("../src/server/actions/parasut");
  let commission: typeof import("../src/server/actions/commission");
  let accounts: typeof import("../src/server/parasut/accounts");
  let ekran: typeof import("../src/server/ekran-tipi");
  let jar = new Jar();
  let adminId = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1" });
    delete process.env.RESEND_API_KEY;
    for (const k of Object.keys(process.env)) if (k.startsWith("PARASUT_")) delete process.env[k];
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
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    for (const b of YENI) await db.insert(s.branches).values({ ...b, features: [...b.features], kind: "fiziksel", posSource: "asilpos", active: true });
    const { hashPassword } = await import("../src/server/auth/password");
    const [a] = await db.insert(s.users).values({ name: "Yönetici", email: "yonetici@ornek.com", role: "admin", passwordHash: await hashPassword(PASSWORD) }).returning({ id: s.users.id });
    adminId = a.id;
    dal = await import("../src/server/auth/dal");
    settingsDb = await import("../src/server/branch-settings");
    ingredients = await import("../src/server/actions/ingredients");
    costs = await import("../src/server/actions/costs");
    parasut = await import("../src/server/actions/parasut");
    commission = await import("../src/server/actions/commission");
    accounts = await import("../src/server/parasut/accounts");
    ekran = await import("../src/server/ekran-tipi");
    // Tuzla'nın değerleri (öbür şubelerin örtük bağı bunları okur)
    await db.transaction(async (tx) => {
      await settingsDb.putBranchSetting(tx, CALENDAR_GROUP, "tuzla", { openDays: 26, eveningHour: 22 }, "test");
      await settingsDb.putBranchSetting(tx, COMMISSION_GROUP, "tuzla", { channels: { pluxee: { payDays: 25 } } }, "test");
      await settingsDb.putBranchSetting(tx, MODPOS_GROUP, "tuzla", { monthFallback: true }, "test");
    });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const oturum = async (sube: string | null) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, adminId));
    await dal.startSession(u);
    if (sube) jar.set(BRANCH_COOKIE, sube);
  };

  test("örtük bağ: TR kafe şubesi Tuzla'dan okur; KE ve perakende şube kendi boş değeriyle", async () => {
    for (const id of ["marina", "bodrum"]) {
      const takvim = await settingsDb.resolveBranchSetting(CALENDAR_GROUP, id, db);
      assert.deepEqual(takvim.mode, { kind: "linked", to: "tuzla", implicit: true }, `${id}: takvim örtük bağlı`);
      assert.equal(takvim.value.openDays, 26, `${id}: Tuzla'nın açık günü`);
      assert.equal((await settingsDb.resolveBranchSetting(COMMISSION_GROUP, id, db)).value.channels.pluxee?.payDays, 25, `${id}: Tuzla'nın süresi`);
      assert.equal((await settingsDb.resolveBranchSetting(MODPOS_GROUP, id, db)).value.monthFallback, true, `${id}: Tuzla'nın ay yedeği`);
    }
    for (const id of ["nairobi", "mombasa", "izmir"]) {
      const takvim = await settingsDb.resolveBranchSetting(CALENDAR_GROUP, id, db);
      assert.deepEqual(takvim.mode, { kind: "own" }, `${id}: takvim kendi`);
      assert.equal(takvim.value.openDays, DEFAULT_SETTINGS.acikGun, `${id}: varsayılan açık gün`);
      assert.equal(takvim.value.eveningHour, CASH_EVENING_HOUR, `${id}: varsayılan rapor saati`);
      const kom = await settingsDb.resolveBranchSetting(COMMISSION_GROUP, id, db);
      assert.deepEqual(kom.mode, { kind: "own" }, `${id}: komisyon kendi`);
      assert.equal(kom.value.channels.pluxee, undefined, `${id}: süre girilmemiş (varsayılan)`);
      assert.equal((await settingsDb.resolveBranchSetting(MODPOS_GROUP, id, db)).value.monthFallback, false, `${id}: ay yedeği kapalı`);
    }
    // Tuzla'nın ayarını kullananlar: Marina ve Bodrum (Şube ayarları'ndaki "Bu ayarı kullananlar")
    const view = await import("../src/server/branch-settings-view");
    assert.deepEqual((await view.branchSettingView(CALENDAR_GROUP, "tuzla")).link?.sharedWith, ["Marina", "Bodrum"]);
  });

  test("örtük bağ: yabancı şube elle Tuzla'ya bağlanır ve ayrılır", async () => {
    await db.transaction((tx) => settingsDb.linkBranchSetting(tx, CALENDAR_GROUP, "nairobi", "tuzla", "test"));
    const bagli = await settingsDb.resolveBranchSetting(CALENDAR_GROUP, "nairobi", db);
    assert.deepEqual(bagli.mode, { kind: "linked", to: "tuzla", implicit: false });
    assert.equal(bagli.value.openDays, 26);
    await db.transaction((tx) => settingsDb.unlinkBranchSetting(tx, CALENDAR_GROUP, "nairobi", "test"));
    const ayri = await settingsDb.resolveBranchSetting(CALENDAR_GROUP, "nairobi", db);
    assert.deepEqual(ayri.mode, { kind: "own" });
    assert.equal(ayri.value.openDays, 26, "ayrılınca o anki değer kopyalandı");
    // Satırı olan şube "kendi ayarı var" der: ayrılmış şube bir daha ayrılamaz
    await assert.rejects(db.transaction((tx) => settingsDb.unlinkBranchSetting(tx, CALENDAR_GROUP, "mombasa", "test")), /zaten kendi ayarı var/);
  });

  test("Paraşüt: yabancı şube hesap açmaz; perakende TR kendi hesabıyla, bağlanmadan eşitlenmez", async () => {
    const list = await accounts.loadParasutAccounts(db);
    assert.deepEqual(
      list.map((a) => [a.id, a.users]),
      [
        ["tuzla", ["tuzla", "marina", "bodrum"]],
        ["izmir", ["izmir"]],
      ],
    );
    assert.equal(await accounts.parasutAccountOf("bodrum", db), "tuzla");
    assert.equal(await accounts.parasutAccountOf("izmir", db), "izmir");
    // Ayarsız hesap eşitlenmez (cron ve "Şimdi eşitle"): yalnız ayarları tamam olanlar
    assert.ok(!(await accounts.configuredParasutAccounts(db)).some((a) => a.id === "izmir" || a.id === "nairobi"), "ayarsız ve yabancı hesap eşitlenmez");
    // Faturayla stok girişinin kaynağı: yabancı şubede bağlı değil (kart ve düğme görünmez)
    assert.equal((await accounts.invoiceSourceOf("nairobi", db)).linked, false);
  });

  test("eylemler: perakende ve yabancı şube seçiliyken ekranın eylemi reddedilir; Tuzla, Marina ve Tümü'de kapı geçilir", async () => {
    const hata = (r: { ok: boolean; error?: string }) => (r.ok ? null : (r.error ?? ""));
    const KAPALI = /bu şubede kullanılmıyor$/;
    const malzeme = { id: null, name: "", category: "", packagePrice: 1, packageSize: 1, unit: "gr", vatRate: 0.1, isEstimate: false, priceSource: "manual", countUnit: null } as never;

    for (const sube of ["tuzla", "marina", null, "mombasa"]) {
      await oturum(sube);
      const e = hata(await ingredients.saveIngredient(malzeme));
      assert.ok(e && !KAPALI.test(e), `${sube ?? "Tümü"}: hammadde kapısı geçildi (${e})`);
    }
    for (const sube of ["nairobi", "izmir"]) {
      await oturum(sube);
      assert.equal(hata(await ingredients.saveIngredient(malzeme)), "Hammaddeler bu şubede kullanılmıyor", sube);
      assert.equal(await ekran.ekranKapaliHatasi("/panel/sayim"), "Stok sayımı bu şubede kullanılmıyor", sube);
    }

    for (const sube of ["tuzla", "marina", null, "izmir"]) {
      await oturum(sube);
      const e = hata(await costs.saveStaff({} as never));
      assert.ok(e && !KAPALI.test(e), `${sube ?? "Tümü"}: maaş kapısı geçildi (${e})`);
    }
    for (const sube of ["nairobi", "mombasa"]) {
      await oturum(sube);
      assert.equal(hata(await costs.saveStaff({} as never)), "Maaşlar bu şubede kullanılmıyor", sube);
      assert.equal(hata(await parasut.runParasutSync(null)), "Paraşüt bu şubede kullanılmıyor", sube);
    }

    // Formun şubesi verilen eylem o şubeye bakar: Tuzla seçiliyken Nairobi'nin komisyon süresi yazılmaz, Nairobi
    // seçiliyken Tuzla'nınki yazılır
    await oturum("tuzla");
    assert.equal(hata(await commission.saveCommissionSettings({ branchId: "nairobi", channels: { pluxee: { payDays: 20 } } })), "Komisyon & hakediş bu şubede kullanılmıyor");
    await oturum("nairobi");
    assert.equal(hata(await commission.saveCommissionSettings({ branchId: "tuzla", channels: { pluxee: { payDays: 28 } } })), null);
    assert.equal((await settingsDb.resolveBranchSetting(COMMISSION_GROUP, "tuzla", db)).value.channels.pluxee?.payDays, 28);
  });

  test("sayım hatırlatmaları perakende şubeyi saymaz: ay sonu bildirimi, sabah e-postası ve zil", async () => {
    const { countProgressByBranch } = await import("../src/server/data/count-progress");
    const { opsBell, pastCountDigestLines } = await import("../src/server/bell/ops");
    const { monthEndCountPushes } = await import("../src/app/panel/sayim/logic");
    await db.insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "ml", packagePrice: 40, packageSize: 1000, priceSource: "manual", countUnit: "LT", countGroup: "SÜT" });

    // Sayılacak şubeler: kafe şubeleri; Nairobi ve İzmir (perakende) yok. "Tümü"nün listesi ana para birimindeki kasalar (P4:
    // yabancı Mombasa yok, kendi satırı seçiliyken). Şube başına teslim (`yabanci`: ay sonu bildirimi, şubenin alıcısı) bütün
    // kasalarla: Mombasa da; alıcı eşlemesi (`open`) bütün açık şubeler, perakende şubenin personeli şubesiz sayılıp
    // Tuzla'nın bildirimini almaz
    const p = await countProgressByBranch("2026-11");
    assert.deepEqual(
      p.counts.map((c) => [c.id, c.progress]),
      ["tuzla", "marina", "bodrum"].map((id) => [id, { counted: 0, total: 1 }]),
    );
    assert.deepEqual(p.open, ["tuzla", "marina", "bodrum", "izmir"]);
    assert.equal(p.named, true);
    const teslim = await countProgressByBranch("2026-11", { yabanci: true });
    assert.deepEqual(
      teslim.counts.map((c) => [c.id, c.progress]),
      ["tuzla", "marina", "bodrum", "mombasa"].map((id) => [id, { counted: 0, total: 1 }]),
    );
    assert.deepEqual(teslim.open, ["tuzla", "marina", "bodrum", "nairobi", "mombasa", "izmir"]);
    assert.deepEqual(
      monthEndCountPushes("2026-11-30", teslim.counts, teslim.named).map((x) => x.branchId),
      ["tuzla", "marina", "bodrum", "mombasa"],
      "ay sonu bildirimi perakende şubeye gitmez",
    );

    // Sabah e-postası: "Tümü"de ana para birimindeki kafe şubelerinin satırları; Mombasa'ya bağlı alıcıya kendi satırı;
    // perakende şubeye bağlı alıcıya satır yok
    const now = new Date("2026-12-03T09:00:00Z");
    const all = await pastCountDigestLines(now);
    assert.deepEqual(
      all.lines.map((l) => l.text.split(":")[0]),
      ["Tuzla", "Marina", "Bodrum"],
    );
    assert.equal((await pastCountDigestLines(now, "mombasa")).lines.length, 1, "Mombasa'nın alıcısı kendi satırını alır");
    assert.deepEqual(await pastCountDigestLines(now, "nairobi"), { lines: [], href: null });
    assert.deepEqual(await pastCountDigestLines(now, "izmir"), { lines: [], href: null });
    assert.equal((await pastCountDigestLines(now, "marina")).lines.length, 1, "Marina bugünkü gibi");

    // Zil: perakende şube seçiliyken satır yok; Tuzla seçiliyken bugünkü tek satır; "Tümü"de kafe şubeleri
    const zil = async (sube: string | null) => {
      await oturum(sube);
      const user = await dal.getCurrentUser();
      assert.ok(user);
      mock.timers.enable({ apis: ["Date"], now });
      try {
        return (await opsBell(user, () => {})).filter((n) => n.id.startsWith("sayim-gecen")).map((n) => n.title);
      } finally {
        mock.timers.reset();
      }
    };
    assert.deepEqual(await zil("nairobi"), []);
    assert.deepEqual(await zil("izmir"), []);
    assert.deepEqual(await zil("tuzla"), ["Kasım 2026 sayımı girilmedi"]);
    assert.deepEqual(await zil("mombasa"), ["Kasım 2026 sayımı girilmedi"]);
    assert.deepEqual(
      (await zil(null)).map((t) => t.split(":")[0]),
      ["Tuzla", "Marina", "Bodrum"],
    );
  });

  test("hakediş süresi: yabancı kafe şubesi Tuzla'nın uzun platform süresini kısaltmaz; TR kafe şubesi bugünkü gibi sayılır", async () => {
    const { loadBusinessPayDays } = await import("../src/server/data/commission");
    await db.transaction((tx) => settingsDb.putBranchSetting(tx, COMMISSION_GROUP, "tuzla", { channels: { trendyol: { payDays: 45 }, pluxee: { payDays: 25 } } }, "test"));
    // Mombasa (kafe, KE, yemek kartı açık) kendi varsayılanıyla (30 gün) başlar ama hesaba girmez: Tuzla'nın 45 günü kalır
    assert.deepEqual((await settingsDb.resolveBranchSetting(COMMISSION_GROUP, "mombasa", db)).mode, { kind: "own" });
    const once = await loadBusinessPayDays(db);
    assert.equal(once.trendyol.payDays, 45);
    assert.equal(once.pluxee.payDays, 25);
    // Bodrum (kafe, TR, yemek kartı açık) kendi süresini girerse bugünkü gibi en kısası geçer
    await db.transaction((tx) => settingsDb.unlinkBranchSetting(tx, COMMISSION_GROUP, "bodrum", "test"));
    await db.transaction((tx) => settingsDb.putBranchSetting(tx, COMMISSION_GROUP, "bodrum", { channels: { trendyol: { payDays: 40 }, pluxee: { payDays: 25 } } }, "test"));
    assert.equal((await loadBusinessPayDays(db)).trendyol.payDays, 40);
  });
});
