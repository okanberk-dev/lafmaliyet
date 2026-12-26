// Yöneticinin şube kapsamı: hesaplar, personel ve şubeler (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te. Her
// şubede aynı kayıtlar "IZ-<şube>" adıyla durur:
// - Kullanıcılar: yalnız kişinin şubelerinin müdür ve personeli; yönetici hesabı hiç görünmez, şubesiz personel yalnız bütün Türk
//   lirası şubeleri onunsa; hesap eylemleri ve giriş bağlantısı kimlikle de öbür hesaba uygulanmaz, hesap değişmez;
// - Maaşlar, Avanslar, Personel belgeleri: kişinin şubesi onun değilse kayıt açılmaz, yazılmaz, dosyası verilmez;
// - Şubeler ve Şube ayarları: kimlik onun şubesi olmalı; "Diğer şubeyle aynı" yalnız kendi şubeleri arasında; metinler öbür
//   şubenin adını söylemez.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-hesap-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { inspect } from "node:util";

import { asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { currentMonthTR } from "../src/lib/calc/engine";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_hesap_${process.pid}`;
const ASIL = "asil@ornek.com";
const SECRET = randomBytes(32).toString("hex");
const PAROLA = randomBytes(12).toString("hex");
const { KAYIT, YAZIM, HESAP } = KAPSAM_METINLERI.tr;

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

const SUBELER = ["tuzla", "marina", "nairobi", "mombasa"] as const;
type Sube = (typeof SUBELER)[number];
type Yonetici = "n" | "t" | "l";
type Key = "ana" | "genel" | Yonetici | "subesiz" | `m-${Sube}` | `p-${Sube}`;
const YONETICILER: Record<"ana" | "genel" | Yonetici, { name: string; email: string; branchScoped: boolean }> = {
  ana: { name: "IZ-yonetici Asıl", email: ASIL, branchScoped: false },
  genel: { name: "IZ-yonetici Genel", email: "genel@ornek.com", branchScoped: false },
  n: { name: "IZ-yonetici Nehir", email: "n@ornek.com", branchScoped: true },
  t: { name: "IZ-yonetici Tek", email: "t@ornek.com", branchScoped: true },
  l: { name: "IZ-yonetici Lale", email: "l@ornek.com", branchScoped: true },
};
/** n: bütün Türk lirası şubeleri (işletme geneli de onun); t: tek kafe; l: tek yurt dışı mağazası */
const GORUR: Record<Yonetici, readonly Sube[]> = { n: ["tuzla", "marina"], t: ["tuzla"], l: ["nairobi"] };
const DISARIDA = [["n", "nairobi"], ["t", "marina"], ["l", "mombasa"]] as const;
const AD: Record<Sube, RegExp> = { tuzla: /Tuzla/, marina: /Marina/, nairobi: /Nairobi/, mombasa: /Mombasa/ };

describe("Yöneticinin şube kapsamı: hesaplar, personel, şubeler", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let hesap: typeof import("../src/server/actions/settings");
  let davet: typeof import("../src/server/actions/invites");
  let maas: typeof import("../src/server/actions/costs");
  let belge: typeof import("../src/server/actions/staff-docs");
  let ayar: typeof import("../src/server/actions/branch-settings");
  let sube: typeof import("../src/server/actions/branches");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;
  const kisi = {} as Record<Sube, { staff: number; surum: number; avans: number; belge: number }>;
  const ay = currentMonthTR();

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    for (const [id, name, sortOrder] of [["nairobi", "Nairobi", 4], ["mombasa", "Mombasa", 5]] as const)
      await db.insert(s.branches).values({ id, name, kind: "fiziksel", posSource: "asilpos", sortOrder, currency: "KES", country: "KE", businessType: "perakende", active: true, email: `${id}@ornek.com` });
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PAROLA);
    const ekle = async (k: Key, v: Omit<typeof s.users.$inferInsert, "passwordHash">) => {
      ids[k] = (await db.insert(s.users).values({ ...v, passwordHash: hash }).returning({ id: s.users.id }))[0].id;
    };
    for (const [k, v] of Object.entries(YONETICILER)) await ekle(k as Key, { ...v, role: "admin" });
    await ekle("subesiz", { name: "IZ-subesiz personel", email: "subesiz@ornek.com", role: "staff" });
    await db.insert(s.userBranchScopes).values([...["online", "tuzla", "marina"].map((branchId) => ({ userId: ids.n, branchId })), { userId: ids.t, branchId: "tuzla" }, { userId: ids.l, branchId: "nairobi" }]);
    for (const b of SUBELER) {
      const iz = `IZ-${b}`;
      await ekle(`m-${b}`, { name: `${iz} müdür`, email: `m-${b}@ornek.com`, role: "manager", branchId: b });
      await ekle(`p-${b}`, { name: `${iz} personel`, email: `p-${b}@ornek.com`, role: "staff", branchId: b, lockedUntil: new Date(Date.now() + 3_600_000), totpEnabled: true });
      const [staff] = await db.insert(s.staff).values({ name: iz, netSalary: 100, extras: 0, sortOrder: 1, startMonth: ay, branchId: b }).returning({ id: s.staff.id });
      const [surum] = await db.insert(s.staffVersions).values({ staffId: staff.id, fromMonth: ay, netSalary: 110, extras: 0, mealCard: false, dailyWage: 0 }).returning({ id: s.staffVersions.id });
      const [avans] = await db.insert(s.staffAdvances).values({ staffId: staff.id, kind: "avans", amount: 10, date: `${ay}-01`, note: iz, createdByName: iz }).returning({ id: s.staffAdvances.id });
      const [doc] = await db.insert(s.staffDocuments).values({ staffId: staff.id, kind: "diger", label: iz, note: iz, storageKey: `deneme/${b}`, contentType: "application/pdf", sizeBytes: 5, fileName: `${iz}.pdf`, createdByName: iz }).returning({ id: s.staffDocuments.id });
      kisi[b] = { staff: staff.id, surum: surum.id, avans: avans.id, belge: doc.id };
      await db.insert(s.shifts).values({ date: `${ay}-02`, branchId: b, personRef: `n:${iz} ad`, personName: `${iz} ad`, kind: "work", startMin: 600, endMin: 900 });
    }
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
    hesap = await import("../src/server/actions/settings");
    davet = await import("../src/server/actions/invites");
    maas = await import("../src/server/actions/costs");
    belge = await import("../src/server/actions/staff-docs");
    ayar = await import("../src/server/actions/branch-settings");
    sube = await import("../src/server/actions/branches");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const signIn = async (k: Key, cerez: string | null = null) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
    if (cerez !== null) jar.set(BRANCH_COOKIE, cerez);
    reqHeaders = new Headers({ "next-action": "test" });
  };
  /** Sayfa ya da rota gibi: tutucu kurulmuş, kapı geçilmiş */
  const olarak = async <T>(k: Key, cerez: string | null, fn: (me: import("../src/server/auth/dal").CurrentUser) => Promise<T>): Promise<T> => {
    await signIn(k, cerez);
    return tutucu.kisiDeposu.run({}, async () => fn(await dal.requireUser("sube")));
  };
  type Sonuc = { ok: true; data: unknown } | { ok: false; error: string };
  const izsiz = (metin: string, ne: string) => assert.doesNotMatch(metin, /IZ-|nairobi|mombasa|marina|@ornek/i, `${ne}: metin öbür şubeyi söylemez`);
  const ret = async (p: Promise<unknown>, beklenen: string | RegExp | null, ne: string) => {
    const r = (await p) as Sonuc;
    assert.equal(r.ok, false, ne);
    if (r.ok) return;
    if (typeof beklenen === "string") assert.equal(r.error, beklenen, ne);
    else if (beklenen) assert.match(r.error, beklenen, ne);
    izsiz(r.error, ne);
  };
  const gecer = async <T = unknown>(p: Promise<unknown>, ne: string) => {
    const r = (await p) as Sonuc;
    assert.ok(r.ok, `${ne}: ${r.ok ? "" : r.error}`);
    return r.data as T;
  };
  /** Ekranı kapalı eylem: kapsam dışı sayfasına yönlenir */
  const kapali = (p: Promise<unknown>, ne: string) => assert.rejects(p, (e: Error & { to?: string }) => e.message === "NEXT_REDIRECT" && e.to === "/panel/kapsam-disi", ne);

  // ---------------------------------------------------------------- Hesaplar

  test("Kullanıcılar: yalnız kişinin şubelerinin hesapları; yönetici satırı yok; şubesiz personel yalnız işletme geneliyle", async () => {
    const { loadUserRows } = await import("../src/server/data/users");
    const { currentBranchScope } = await import("../src/server/branch-scope");
    const liste = (k: Key, cerez: string | null) => olarak(k, cerez, async () => loadUserRows(await currentBranchScope()));
    const adlar = async (k: Key, cerez: string | null) => (await liste(k, cerez)).rows.map((r) => r.email.split("@")[0]).sort();
    assert.deepEqual(await adlar("n", null), ["m-marina", "m-tuzla", "p-marina", "p-tuzla", "subesiz"]);
    assert.deepEqual(await adlar("t", null), ["m-tuzla", "p-tuzla"]);
    for (const cerez of [null, ALL_BRANCHES, "mombasa", "tuzla"]) assert.deepEqual(await adlar("l", cerez), ["m-nairobi", "p-nairobi"], `l ${cerez}`);
    const n = await liste("n", "tuzla");
    assert.deepEqual(n.rows.map((r) => r.email.split("@")[0]).sort(), ["m-tuzla", "p-tuzla", "subesiz"]);
    assert.equal(n.elsewhere, 2, "yalnız kendi öbür şubelerinin sayısı");
    assert.equal((await liste("t", null)).elsewhere, 0);
    // Argümanla "Tümü" gelse de
    assert.equal((await olarak("l", null, () => loadUserRows(ALL_BRANCHES))).rows.length, 2);
    // Bütün şubeleri gören yönetici: bugünkü gibi herkes
    assert.equal((await liste("genel", ALL_BRANCHES)).rows.length, Object.keys(ids).length);
    assert.equal((await liste("genel", "nairobi")).elsewhere, 6);
  });

  test("kişi seçicileri: hatırlatıcı ve maaş bağlantısı listelerinde öbür işletmenin hesabı ve vardiya adı yok", async () => {
    const { assignablePeople } = await import("../src/server/data/user-reminders");
    const { loadStaffLinkOptions } = await import("../src/server/data/staff-links");
    const { saveUserReminder } = await import("../src/server/actions/user-reminders");
    for (const k of ["n", "t", "l"] as const)
      for (const cerez of [null, ALL_BRANCHES, "nairobi"]) {
        const metin = JSON.stringify([await olarak(k, cerez, (me) => assignablePeople(me.id)), await olarak(k, cerez, () => loadStaffLinkOptions())]);
        for (const b of SUBELER) if (!GORUR[k].includes(b)) assert.doesNotMatch(metin, new RegExp(`IZ-${b}`), `${k} (${cerez}) ${b}`);
        for (const y of ["Asıl", "Genel", ...["Nehir", "Tek", "Lale"].filter((x) => x !== YONETICILER[k].name.split(" ")[1])])
          if (!(k === "t" && y === "Nehir") && !(k === "n" && y === "Tek")) assert.doesNotMatch(metin, new RegExp(y), `${k} (${cerez}) yönetici ${y}`);
        assert.match(metin, new RegExp(`IZ-${GORUR[k][0]}`), `${k} kendi şubesi`);
      }
    const not = (forUserId: number | null) => ({ id: null, title: "Deneme", note: null, dueDate: `${ay}-28`, dueTime: null, repeat: "none" as const, forUserId });
    for (const [k, dis] of DISARIDA) {
      await signIn(k);
      await ret(saveUserReminder(not(ids[`p-${dis}`])), "Kişi bulunamadı", `${k} öbür kişiye hatırlatıcı`);
      await ret(saveUserReminder(not(ids.genel)), "Kişi bulunamadı", `${k} yöneticiye hatırlatıcı`);
      await gecer(saveUserReminder(not(ids[`p-${GORUR[k][0]}`])), `${k} kendi personeline`);
      await gecer(saveUserReminder(not(null)), `${k} kendine`);
    }
    assert.equal((await db.select().from(s.userReminders)).length, 6);
    await db.delete(s.userReminders);
  });

  test("hesap eylemleri kimlikle: öbür şubenin hesabı, yönetici ve (işletme geneli onun değilse) şubesiz personel reddedilir, hiçbir şey değişmez", async () => {
    const satirlar = () => db.select().from(s.users).orderBy(asc(s.users.id));
    const once = await satirlar();
    process.env.RESEND_API_KEY = "re_deneme";
    try {
      for (const [k, dis] of DISARIDA) {
        await signIn(k);
        const hedefler: Key[] = [`m-${dis}`, `p-${dis}`, "genel", "ana", ...(k === "n" ? [] : ["subesiz" as const])];
        for (const h of hedefler) {
          const id = ids[h];
          const u = once.find((x) => x.id === id)!;
          const seen = { name: u.name, email: u.email, role: u.role, active: u.active, branchId: u.branchId };
          const ne = `${k} → ${h}`;
          await ret(hesap.saveUser({ id, name: "Yeni", email: u.email, role: "staff", active: true, branchId: GORUR[k][0], seen } as never), HESAP, `${ne} düzenle`);
          await ret(hesap.saveUser({ id, name: "Yeni", email: u.email, role: u.role, active: u.active, branchId: u.branchId, seen } as never), HESAP, `${ne} ad`);
          await ret(hesap.setUserActive(id, false), HESAP, `${ne} pasif`);
          await ret(hesap.deleteUser(id), HESAP, `${ne} sil`);
          await ret(hesap.resetUserTwoFactor(id), HESAP, `${ne} iki adımlı`);
          await ret(hesap.unlockUser(id), HESAP, `${ne} kilit`);
          await ret(hesap.signOutUserEverywhere(id), HESAP, `${ne} oturumlar`);
          await ret(davet.createAccessLink(id), HESAP, `${ne} giriş bağlantısı`);
          await ret(davet.emailAccess({ userId: id, kind: "reset", secret: "x" }), HESAP, `${ne} e-posta`);
        }
      }
    } finally {
      delete process.env.RESEND_API_KEY;
    }
    assert.deepEqual(await satirlar(), once);
    assert.equal((await db.select().from(s.userTokens)).length, 0);
  });

  test("yeni hesap: kendi şubesine müdür ve personel; öbür şubeye, yönetici rolüyle ve (işletme geneli onun değilse) şubesiz açılmaz", async () => {
    const yeni = (email: string, role: string, branchId: string | null) => hesap.createUser({ mode: "invite", name: "Yeni Kişi", email, role, active: true, branchId } as never);
    for (const [k, dis] of DISARIDA) {
      await signIn(k);
      const kendi = GORUR[k][0];
      await ret(yeni(`y1-${k}@ornek.com`, "staff", dis), YAZIM, `${k} öbür şubeye personel`);
      await ret(yeni(`y1-${k}@ornek.com`, "manager", dis), YAZIM, `${k} öbür şubeye müdür`);
      await ret(yeni(`y1-${k}@ornek.com`, "manager", null), /Müdürün şubesini seçin/, `${k} şubesiz müdür`);
      await assert.rejects(async () => {
        const r = (await yeni(`y1-${k}@ornek.com`, "admin", null)) as Sonuc;
        if (!r.ok) throw new Error(r.error);
      }, `${k} yönetici açamaz`);
      await gecer(yeni(`y2-${k}@ornek.com`, "staff", kendi), `${k} personel`);
      await gecer(yeni(`y3-${k}@ornek.com`, "manager", kendi), `${k} müdür`);
      if (k === "n") await gecer(yeni("y4-n@ornek.com", "staff", null), "n şubesiz personel");
      else await ret(yeni(`y4-${k}@ornek.com`, "staff", null), /Personelin şubesini seçin/, `${k} şubesiz personel`);
    }
    const yeniler = (await db.select().from(s.users)).filter((u) => /^y\d/.test(u.email));
    assert.deepEqual(yeniler.map((u) => `${u.email.split("@")[0]}:${u.branchId}`).sort(), ["y2-l:nairobi", "y2-n:tuzla", "y2-t:tuzla", "y3-l:nairobi", "y3-n:tuzla", "y3-t:tuzla", "y4-n:null"]);
    for (const u of yeniler) await db.delete(s.users).where(eq(s.users.id, u.id));
  });

  test("kendi şubesinin hesabını yönetir; başka şubeye taşıyamaz", async () => {
    const kaydet = async (h: Key, branchId: string | null, role = "staff") => {
      const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[h]));
      return hesap.saveUser({ id: u.id, name: u.name, email: u.email, role, active: true, branchId, seen: { name: u.name, email: u.email, role: u.role, active: u.active, branchId: u.branchId } } as never);
    };
    await signIn("t");
    await ret(kaydet("p-tuzla", "marina"), YAZIM, "t personeli taşır");
    await ret(kaydet("m-tuzla", "nairobi", "manager"), YAZIM, "t müdürü taşır");
    await ret(kaydet("p-tuzla", null), /Personelin şubesini seçin/, "t şubesiz yapar");
    await signIn("n");
    await ret(kaydet("p-tuzla", "nairobi"), YAZIM, "n taşır");
    await gecer(kaydet("p-tuzla", "marina"), "n kendi şubeleri arasında taşır");
    await gecer(kaydet("p-tuzla", "tuzla"), "n geri taşır");
    await signIn("l");
    await gecer(hesap.unlockUser(ids["p-nairobi"]), "kilit");
    await gecer(hesap.resetUserTwoFactor(ids["p-nairobi"]), "iki adımlı");
    await gecer(hesap.signOutUserEverywhere(ids["p-nairobi"]), "oturumlar");
    const b = await gecer<{ kind: string }>(davet.createAccessLink(ids["m-nairobi"]), "giriş bağlantısı");
    assert.equal(b.kind, "reset");
    await gecer(hesap.setUserActive(ids["m-nairobi"], false), "pasif");
    await gecer(hesap.setUserActive(ids["m-nairobi"], true), "aktif");
    await db.delete(s.userTokens);
  });

  test("hesap bildirimi: adresin başka şubenin ya da firmanın listesinde olduğu sınırlı yöneticiye söylenmez; kendi şubesinin listesi ve genel yönetici bugünkü gibi", async () => {
    const [p] = await db.select().from(s.users).where(eq(s.users.id, ids["p-tuzla"]));
    const pasif = async (k: Key) => {
      await signIn(k);
      const r = await gecer<{ notice: string | null }>(hesap.setUserActive(p.id, false), `${k} pasif`);
      await gecer(hesap.setUserActive(p.id, true), `${k} aktif`);
      return r.notice;
    };
    const kasaListesi = (branchId: string) => db.insert(s.branchSettings).values({ branchId, grp: "kasa.rapor", value: { emailEnabled: true, recipients: [p.email] }, updatedBy: "x" });
    try {
      await db.insert(s.notificationRecipients).values({ email: p.email, branchIds: [] });
      await kasaListesi("nairobi");
      assert.equal(await pasif("t"), null, "firmanın adresi ve başka şubenin kasa listesi");
      assert.match((await pasif("genel")) ?? "", /kasa raporu alıcıları ve sabah e-postasının bildirim adresleri/, "genel yönetici bugünkü gibi");
      await db.update(s.notificationRecipients).set({ branchIds: ["tuzla", "marina"] });
      assert.equal(await pasif("t"), null, "başka şubeye de bağlı adres");
      await db.update(s.notificationRecipients).set({ branchIds: ["tuzla"] });
      assert.match((await pasif("t")) ?? "", /sabah e-postasının bildirim adresleri arasında/, "kendi şubesinin adresi");
      await db.delete(s.notificationRecipients);
      await kasaListesi("tuzla");
      assert.match((await pasif("t")) ?? "", /kasa raporu alıcıları arasında/, "kendi kasasının listesi");
    } finally {
      await db.delete(s.notificationRecipients);
      await db.delete(s.branchSettings);
    }
  });

  // ---------------------------------------------------------------- Personel

  test("Maaşlar: öbür şubenin kişisi kimlikle açılmaz, değişmez, silinmez; kendi kişisi değişir; bağlantı öbür hesaba kurulmaz", async () => {
    const satirlar = async () => [await db.select().from(s.staff).orderBy(asc(s.staff.id)), await db.select().from(s.staffVersions).orderBy(asc(s.staffVersions.id))];
    const once = await satirlar();
    const satir = (id: number | null, x: Record<string, unknown> = {}) => ({ id, name: "Yeni ad", netSalary: 120, extras: 0, ...x });
    const cizelge = { base: { netSalary: 100, extras: 0, mealCard: false, dailyWage: 0 }, versions: [{ fromMonth: ay, netSalary: 110, extras: 0, mealCard: false, dailyWage: 0 }] };
    for (const [k, dis] of [["n", "nairobi"], ["t", "marina"]] as const) {
      await signIn(k);
      const o = kisi[dis];
      await ret(maas.saveStaff([satir(o.staff)] as never), KAYIT, `${k} düzenle`);
      await ret(maas.saveStaff([], [o.staff]), KAYIT, `${k} sil`);
      await ret(maas.saveStaff([satir(null, { branchId: dis })] as never), YAZIM, `${k} öbür şubeye ekle`);
      await ret(maas.saveStaff([satir(kisi.tuzla.staff, { branchId: dis })] as never), YAZIM, `${k} öbür şubeye taşı`);
      await ret(maas.saveStaff([satir(kisi.tuzla.staff, { userId: ids[`p-${dis}`] })] as never), /panel hesabı bulunamadı/, `${k} öbür hesaba bağla`);
      await ret(maas.saveStaff([satir(kisi.tuzla.staff, { userId: ids.genel })] as never), /panel hesabı bulunamadı/, `${k} yöneticiye bağla`);
      await ret(maas.endStaff(o.staff, ay), KAYIT, `${k} bitiş ayı`);
      await ret(maas.hireStaff({ name: "Yeni", kind: "full_time", netSalary: 1, extras: 0, mealCard: false, dailyWage: 0, startMonth: ay, branchId: dis }), YAZIM, `${k} işe giriş`);
      await ret(maas.setStaffPay({ id: o.staff, month: ay, onlyMonth: false, netSalary: 5, seen: cizelge }), KAYIT, `${k} ücret`);
      await ret(maas.restoreStaffPay({ id: o.staff, expected: cizelge, restore: cizelge }), KAYIT, `${k} ücreti geri al`);
      await ret(maas.deleteStaffVersion(o.surum), KAYIT, `${k} sürüm sil`);
      const engeller = await gecer<Record<number, string>>(maas.staffDeleteBlockers(SUBELER.map((b) => kisi[b].staff)), `${k} silme engeli`);
      assert.deepEqual(Object.keys(engeller).map(Number).sort(), GORUR[k].map((b) => kisi[b].staff).sort(), `${k} yalnız kendi kişileri`);
    }
    assert.deepEqual(await satirlar(), once);
    await signIn("t");
    await gecer(maas.saveStaff([satir(kisi.tuzla.staff, { name: "IZ-tuzla", netSalary: 130, userId: ids["p-tuzla"] })] as never), "t kendi kişisi");
    assert.equal((await db.select().from(s.staff).where(eq(s.staff.id, kisi.tuzla.staff)))[0].userId, ids["p-tuzla"]);
    // Oranlar ve bordro ayarı bütün Türk lirası şubelerinin: yalnız hepsi onunsa
    const oran = { isciSgk: 0.14, isciIssizlik: 0.01, isverenSgk: 0.2175, isverenIssizlik: 0.02 };
    const { savePayrollSettings } = await import("../src/server/actions/payroll-settings");
    for (const k of ["t", "l"] as const) {
      await signIn(k);
      await kapali(maas.saveStaffRates(oran), `${k} SGK oranları`);
      await kapali(savePayrollSettings({} as never), `${k} bordro ayarı`);
    }
    await signIn("n");
    await gecer(maas.saveStaffRates(oran), "n SGK oranları");
  });

  test("Avanslar ve Personel belgeleri: liste, yazım ve dosya yalnız kendi şubesinin kişileri", async () => {
    const { listAdvances } = await import("../src/server/staff-advances");
    const { listScopeStaff, listStaffDocs, loadDocAlerts } = await import("../src/server/staff-docs");
    const { currentBranchScope } = await import("../src/server/branch-scope");
    for (const k of ["n", "t", "l"] as const)
      for (const cerez of [null, ALL_BRANCHES, "mombasa"]) {
        const metin = JSON.stringify(
          await olarak(k, cerez, async () => {
            const sc = await currentBranchScope();
            return [await listScopeStaff(db, sc), await listStaffDocs(db, sc), await listAdvances(db, sc), await listScopeStaff(db), await listStaffDocs(db), await listAdvances(db), await loadDocAlerts(db, `${ay}-01`)];
          }),
        );
        for (const b of SUBELER) if (!GORUR[k].includes(b)) assert.doesNotMatch(metin, new RegExp(`IZ-${b}`), `${k} (${cerez}) ${b}`);
        assert.match(metin, new RegExp(`IZ-${GORUR[k][0]}`));
      }
    const uc = await import("../src/app/api/personel/belge/[id]/route");
    const { NextRequest } = await import("next/server");
    const dosya = async (k: Key, id: number) => {
      await signIn(k);
      const r = await uc.GET(new NextRequest(`http://localhost/api/personel/belge/${id}`), { params: Promise.resolve({ id: String(id) }) });
      return [r.status, await r.text()] as const;
    };
    const form = (staffId: number) => {
      const f = new FormData();
      f.set("kisi", String(staffId));
      f.set("tur", "diger");
      f.set("ad", "Deneme");
      return f;
    };
    const duzelt = { kind: "diger", label: "Düzeltildi", issuedOn: null, validUntil: null, note: null };
    for (const [k, dis] of DISARIDA) {
      const [kod, govde] = await dosya(k, kisi[dis].belge);
      assert.equal(kod, 404, `${k} öbür belge`);
      izsiz(govde, `${k} belge yanıtı`);
      const [kendi, kendiGovde] = await dosya(k, kisi[GORUR[k][0]].belge);
      assert.ok(kendi !== 403 && !/şubeleri dışında/.test(kendiGovde), `${k} kendi belgesi kapıdan geçer (${kendi})`);
      await signIn(k);
      await ret(belge.addStaffDocument(form(kisi[dis].staff)), KAYIT, `${k} belge ekle`);
      await ret(belge.updateStaffDocument(kisi[dis].belge, duzelt), KAYIT, `${k} belge düzelt`);
      await ret(belge.deleteStaffDocument(kisi[dis].belge), KAYIT, `${k} belge sil`);
      await ret(belge.addStaffAdvance({ staffId: kisi[dis].staff, kind: "avans", amount: 5, date: `${ay}-01`, note: null }), KAYIT, `${k} avans`);
      await ret(belge.deleteStaffAdvance(kisi[dis].avans), KAYIT, `${k} avans sil`);
      const { id } = await gecer<{ id: number }>(belge.addStaffDocument(form(kisi[GORUR[k][0]].staff)), `${k} kendi belgesi`);
      await gecer(belge.updateStaffDocument(id, duzelt), `${k} kendi belgesini düzeltir`);
      await gecer(belge.deleteStaffDocument(id), `${k} kendi belgesini siler`);
    }
    assert.equal((await db.select().from(s.staffDocuments)).length, SUBELER.length);
    assert.equal((await db.select().from(s.staffAdvances)).length, SUBELER.length);
    await signIn("t");
    const a = await gecer<{ id: number }>(belge.addStaffAdvance({ staffId: kisi.tuzla.staff, kind: "avans", amount: 5, date: `${ay}-01`, note: null }), "t avans");
    await gecer(belge.deleteStaffAdvance(a.id), "t avans sil");
  });

  // ---------------------------------------------------------------- Şubeler ve Şube ayarları

  test("Şube ayarları: öbür şubenin hiçbir ayarı kimlikle yazılmaz; kendi şubesinde yazılır", async () => {
    const saat = await import("../src/server/actions/branch-hours");
    const menu = await import("../src/server/actions/menu-kaynagi");
    const paket = await import("../src/server/actions/paket-servis");
    const komisyon = await import("../src/server/actions/commission");
    const kasa = await import("../src/server/actions/asilpos");
    await db.insert(s.posDayReports).values({ date: `${ay}-01`, branchId: "mombasa", z: { no: 1 } } as never).catch(() => {});
    const once = async () => [await db.select().from(s.branchSettings), await db.select().from(s.branches).orderBy(asc(s.branches.id))];
    const bas = await once();
    for (const [k, dis] of DISARIDA) {
      await signIn(k);
      const b = { branchId: dis };
      const isler: [string, Promise<unknown>][] = [
        ["ad", sube.updateBranch({ id: dis, name: "Yeni" })],
        ["özellik", ayar.setBranchFeature({ ...b, feature: "yemek_karti", on: true } as never)],
        ["aynı", ayar.setBranchSettingLink({ ...b, group: "isletme.takvim", sameAs: null })],
        ["takvim", ayar.saveBranchCalendar({ ...b, openDays: 20, eveningHour: 22 })],
        ["cihaz", ayar.saveTillDevice({ ...b, device: null, registerNo: null, bank: "X" })],
        ["kimlik", ayar.saveBranchIdentity({ ...b, isletme: "X", adres: null, telefon: null, fisUst: null, fisAlt: null })],
        ["kör sayım", ayar.saveBlindCount({ ...b, enabled: true })],
        ["özet tabanı", ayar.saveOzetTabani({ ...b, madde: 5 })],
        ["fatura stoğu", ayar.saveInvoiceToStock({ ...b, on: false })],
        ["stok kipi", ayar.saveStockLedgerKip({ ...b, kip: null })],
        ["hazır vardiya", ayar.saveShiftPresets({ ...b, morning: { start: "09:00", end: "18:00" }, evening: null })],
        ["açılış saatleri", saat.saveBranchHours({ ...b, weeklyHours: null })],
        ["menü kaynağı", menu.setMenuKaynagi({ ...b, kaynak: "site" } as never)],
        ["paket servis", paket.savePaketServisBaglantisi({ ...b, platform: "trendyol", values: {} } as never)],
        ["paket servis sil", paket.deletePaketServisBaglantisi({ ...b, platform: "trendyol" } as never)],
        ["paket servis otomatik", paket.savePaketServisOtomatik({ ...b, otomatik: true })],
        ["paket servis kimliği", paket.uretYemeksepetiKimligiAction({ ...b })],
        ["kasa günü", kasa.deleteAsilposDay({ ...b, date: `${ay}-01`, zNo: 1 })],
      ];
      for (const [ne, p] of isler) await ret(p, KAYIT, `${k} ${ne}`);
      if (k === "n") await ret(komisyon.saveCommissionSettings({ ...b, channels: {} } as never), null, "n komisyon");
      else await kapali(komisyon.saveCommissionSettings({ ...b, channels: {} } as never), `${k} komisyon işletme genelinin`);
      await kapali(kasa.testAsilposKeys(), `${k} bütün kasaların anahtar sınaması`);
    }
    assert.deepEqual(await once(), bas);
    for (const k of ["t", "l"] as const) {
      await signIn(k);
      const b = { branchId: GORUR[k][0] };
      if (k === "l") await gecer(ayar.saveBranchCalendar({ ...b, openDays: 27, eveningHour: 20 }), "l takvim");
      await gecer(ayar.saveBlindCount({ ...b, enabled: true }), `${k} kör sayım`);
      await gecer(ayar.saveBranchIdentity({ ...b, isletme: "Deneme", adres: null, telefon: null, fisUst: null, fisAlt: null }), `${k} kimlik`);
      await gecer(ayar.saveShiftPresets({ ...b, morning: { start: "09:00", end: "18:00" }, evening: null }), `${k} hazır vardiya`);
      await gecer(sube.updateBranch({ id: b.branchId, posRate: 0.03 }), `${k} POS oranı`);
    }
  });

  test("öbür şubenin adı hiçbir ayar metninde yok: ad çakışması, karaoke, başka şubeye bağlı ayar", async () => {
    await signIn("t");
    await ret(sube.updateBranch({ id: "tuzla", name: "Nairobi" }), /Bu ad kullanılamıyor/, "t ad çakışması");
    // Karaoke tek şubede: öbür şube onu tutuyor
    await db.update(s.branches).set({ features: ["karaoke"] }).where(eq(s.branches.id, "marina"));
    await db.update(s.branches).set({ features: [] }).where(eq(s.branches.id, "tuzla"));
    await ret(ayar.setBranchFeature({ branchId: "tuzla", feature: "karaoke", on: true } as never), /başka bir şubede/, "t karaoke");
    // Marina'nın takvimi Tuzla'nınkine bağlı (bugünkü örtük bağ) ve Mombasa'nınki Nairobi'ninkine
    await db.insert(s.branchSettings).values({ branchId: "mombasa", grp: "isletme.takvim", value: {}, sameAs: "nairobi", updatedBy: "x" });
    await signIn("l");
    await ret(ayar.setBranchSettingLink({ branchId: "nairobi", group: "isletme.takvim", sameAs: "mombasa" }), YAZIM, "l dışarıya bağlayamaz");
    const { branchSettingView } = await import("../src/server/branch-settings-view");
    const { CALENDAR_GROUP } = await import("../src/lib/branch-settings/groups");
    const nairobi = JSON.stringify(await olarak("l", null, () => branchSettingView(CALENDAR_GROUP, "nairobi")));
    assert.doesNotMatch(nairobi, /ombasa|uzla|arina/);
    // Bağlı şubenin yöneticisi: değer hedeften okunur, hedefin adı ve kimliği söylenmez
    await db.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, ids.l));
    await db.insert(s.userBranchScopes).values({ userId: ids.l, branchId: "mombasa" });
    const bagli = await olarak("l", null, () => branchSettingView(CALENDAR_GROUP, "mombasa"));
    assert.equal(bagli.value.openDays, 27, "kullanılan değer hedef şubeninki");
    assert.equal(bagli.link?.toName, "başka bir şube");
    assert.doesNotMatch(JSON.stringify(bagli), /airobi/);
    await signIn("l");
    await ret(ayar.saveBranchCalendar({ branchId: "mombasa", openDays: 20, eveningHour: 22 }), /başka bir şube/, "bağlıyken yazılmaz");
    await gecer(ayar.setBranchSettingLink({ branchId: "mombasa", group: "isletme.takvim", sameAs: null }), "kendi ayarına döner");
    await db.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, ids.l));
    await db.insert(s.userBranchScopes).values({ userId: ids.l, branchId: "nairobi" });
    // Paraşüt hesabı işletme genelinindir
    await signIn("t");
    await ret(ayar.setBranchSettingLink({ branchId: "tuzla", group: "parasut", sameAs: null }), KAYIT, "t Paraşüt bağı");
  });

  test("Şubeler ve Şube ayarları sayfaları: liste yalnız kendi şubeleri; öbür şubenin sayfası bulunamadı", async () => {
    const { subelerVerisi } = await import("../src/app/panel/subeler/veri");
    const liste = (k: Key) => olarak(k, null, () => subelerVerisi());
    assert.deepEqual((await liste("n")).rows.map((b) => b.id), ["tuzla", "marina", "online"].filter((x) => DEFAULT_BRANCHES.some((d) => d.id === x)).sort((a, b) => DEFAULT_BRANCHES.findIndex((d) => d.id === a) - DEFAULT_BRANCHES.findIndex((d) => d.id === b)));
    const l = await liste("l");
    assert.deepEqual(l.rows.map((b) => b.id), ["nairobi"]);
    assert.deepEqual(Object.keys(l.emails), ["nairobi"]);
    assert.doesNotMatch(JSON.stringify(await liste("t")), AD.marina);
    assert.equal((await liste("genel")).rows.length, DEFAULT_BRANCHES.length + 2);
    const sayfa = await import("../src/app/panel/subeler/[id]/page");
    const cizer = async (k: Key, id: string) => {
      // Sayfa dil kökünün içinde (docs/DIL.md): Suspense › DilKoku › DilliSayfa; onun çizdiği Suspense'in içinde sayfanın içeriği
      type Oge = { type: (p: unknown) => Promise<unknown>; props: { children: Oge } };
      const dilli = (sayfa.default({ params: Promise.resolve({ id }) } as never) as unknown as Oge).props.children.props.children;
      return olarak(k, null, async () => {
        const icerik = ((await dilli.type(dilli.props)) as Oge).props.children;
        return icerik.type(icerik.props);
      });
    };
    for (const [k, dis] of DISARIDA) await assert.rejects(cizer(k, dis), /NEXT_NOT_FOUND/, `${k} ${dis}`);
    assert.ok(await cizer("l", "nairobi"));
    assert.ok(await cizer("t", "tuzla"));
  });

  test("ekranların çizdiği veri: Kullanıcılar, Maaşlar, Avanslar, Belgeler, Hatırlatıcılarım, Şubeler ve Şube ayarları öbür şubenin izini ve adını taşımaz", async () => {
    type El = { type?: { name?: string } | string; props?: { children?: unknown } & Record<string, unknown> };
    /** Sayfanın "…Content" sunucu bileşenini bulur (istemci bileşenleri çağrılmaz, propları yazılır) */
    const icerik = async (el: unknown): Promise<El | null> => {
      if (Array.isArray(el)) {
        for (const x of el) {
          const c = await icerik(x);
          if (c) return c;
        }
        return null;
      }
      const e = el as El | null;
      if (!e || typeof e !== "object") return null;
      // Çevrilmiş sayfanın gövdesi dil bağlamının içindeki sunucu bileşenindedir (docs/DIL.md)
      if (typeof e.type === "function" && (e.type as { name: string }).name === "DilliSayfa") return icerik(await (e.type as unknown as (p: unknown) => unknown)(e.props));
      if (typeof e.type === "function" && /Content$/.test((e.type as { name: string }).name)) return e;
      return icerik(e.props?.children);
    };
    const ekranlar = ["kullanicilar", "personel", "personel/avans", "personel/belgeler", "hatirlaticilarim", "subeler", "subeler/[id]"];
    for (const ekran of ekranlar) {
      const mod = (await import(`../src/app/panel/${ekran}/page`)) as { default: (p: unknown) => unknown };
      const ciz = async (k: Key, cerez: string | null, id: string) =>
        olarak(k, cerez, async () => {
          const c = (await icerik(mod.default({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) })))!;
          return inspect(await (c.type as unknown as (p: unknown) => Promise<unknown>)(c.props), { depth: 14, maxArrayLength: null, maxStringLength: null, breakLength: Infinity });
        });
      for (const k of ["n", "t", "l"] as const)
        for (const cerez of [null, ALL_BRANCHES, "mombasa"]) {
          const metin = await ciz(k, cerez, GORUR[k][0]);
          for (const b of SUBELER)
            if (!GORUR[k].includes(b)) {
              assert.doesNotMatch(metin, new RegExp(`IZ-${b}|'${b}'|m-${b}@|p-${b}@`), `${ekran}: ${k} (${cerez}) ${b} izi`);
              assert.doesNotMatch(metin, AD[b], `${ekran}: ${k} (${cerez}) ${b} adı`);
            }
          assert.doesNotMatch(metin, /IZ-yonetici (?:Asıl|Genel)/, `${ekran}: ${k} başka yöneticinin adı`);
        }
      assert.match(await ciz("genel", ALL_BRANCHES, "tuzla"), /IZ-tuzla|Tuzla/, `${ekran}: genel yönetici görür`);
    }
  });
});
