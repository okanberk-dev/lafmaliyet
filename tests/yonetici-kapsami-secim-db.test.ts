// Yöneticinin şube kapsamı, seçim ve okuma çekirdeği (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te:
// - şube kütüğü kapsamlı yöneticinin isteğinde yalnız onun şubeleri (kapıdan önce okunsa da);
// - Z5: çerez, `?sube=` ve seçici kümenin dışındaki şubeyi seçemez; tek şubeli kapsam müdür gibi kilitli;
// - kıskaç: argümanla "hepsi" gelse de merkezi koşullar (gider, fatura, bildirim adresi) kümeyle kesişir; şubesiz satır
//   yalnız bütün Türk lirası şubeleri onunsa;
// - kimlikle açılan kayıt ve formun şubesi kümenin dışında reddedilir, metin şube adı taşımaz;
// - Z10: kütük ya da ikinci oturum okuması hata verirse kapsam "hepsi"ye düşmez.
// Aynı çağrılar genel yöneticide ve müdürde bugünkü değerleri verir.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-secim-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { asc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES, kumeIdleri, kumeKapsami } from "../src/lib/branches";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_secim_${process.pid}`;
const ASIL = "asil@ornek.com";
const SECRET = randomBytes(32).toString("hex");
const PAROLA = randomBytes(12).toString("hex");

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

type Key = "ana" | "genel" | "n" | "iki" | "l" | "mudur";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager"; branchId: string | null; branchScoped: boolean }> = {
  ana: { name: "Asıl", email: ASIL, role: "admin", branchId: null, branchScoped: false },
  genel: { name: "Genel", email: "genel@ornek.com", role: "admin", branchId: null, branchScoped: false },
  // Bütün Türk lirası şubeleri (işletme geneli de onun)
  n: { name: "Nehir", email: "n@ornek.com", role: "admin", branchId: null, branchScoped: true },
  // İki şube, işletme geneli değil
  iki: { name: "İki", email: "iki@ornek.com", role: "admin", branchId: null, branchScoped: true },
  // Tek yabancı şube
  l: { name: "Lale", email: "l@ornek.com", role: "admin", branchId: null, branchScoped: true },
  mudur: { name: "Mert", email: "mert@ornek.com", role: "manager", branchId: "tuzla", branchScoped: false },
};

describe("Yöneticinin şube kapsamı: seçim ve okuma çekirdeği", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let secim: typeof import("../src/server/branch-scope");
  let kutuk: typeof import("../src/server/branches");
  let subeEylemi: typeof import("../src/server/actions/branches");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;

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
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", sortOrder: 4, currency: "KES", country: "KE", businessType: "perakende", active: true });
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PAROLA);
    for (const k of Object.keys(BASE) as Key[]) {
      const [row] = await db.insert(s.users).values({ ...BASE[k], passwordHash: hash }).returning({ id: s.users.id });
      ids[k] = row.id;
    }
    const kapsam = (k: Key, subeler: string[]) => db.insert(s.userBranchScopes).values(subeler.map((branchId) => ({ userId: ids[k], branchId })));
    await kapsam("n", ["online", "tuzla", "marina"]);
    await kapsam("iki", ["marina", "tuzla"]);
    await kapsam("l", ["nairobi"]);
    const [tur] = await db.insert(s.expenseCategories).values({ name: "Deneme gideri" }).returning({ id: s.expenseCategories.id });
    await db.insert(s.expenseEntries).values(([["tuzla", 1], ["marina", 2], ["online", 4], ["nairobi", 8], [null, 16]] as const).map(([branchId, amount]) => ({ branchId, amount, date: "2026-12-01", categoryId: tur.id })));
    await db.insert(s.invoices).values(
      ([["tuzla", false, 1], ["marina", false, 2], ["nairobi", false, 8], [null, true, 16], [null, false, 32]] as const).map(([branchId, companyWide, amount]) => ({ branchId, companyWide, amount, date: "2026-12-01", supplier: "Deneme", category: "gida" })),
    );
    await db.insert(s.notificationRecipients).values([
      { email: "firma@ornek.com", branchIds: [] },
      { email: "tuzla@ornek.com", branchIds: ["tuzla"] },
      { email: "kenya@ornek.com", branchIds: ["nairobi"] },
      { email: "karisik@ornek.com", branchIds: ["tuzla", "nairobi"] },
    ]);
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
    secim = await import("../src/server/branch-scope");
    kutuk = await import("../src/server/branches");
    subeEylemi = await import("../src/server/actions/branches");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Bu tarayıcıda (yeni çerez kutusu) oturum; sunucu eylemi isteği */
  const signIn = async (k: Key) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
    reqHeaders = new Headers({ "next-action": "test" });
  };
  /** Eylem ya da rota gibi: tutucusu kurulmuş bağlamda */
  const istekte = <T>(fn: () => Promise<T>) => tutucu.kisiDeposu.run({}, fn);
  /** Oturum açık, çerezdeki seçim verilmiş istek; kapı (oturum okuması) işin başında çalışır */
  const olarak = async <T>(k: Key, cerez: string | null, fn: () => Promise<T>): Promise<T> => {
    await signIn(k);
    if (cerez !== null) jar.set(BRANCH_COOKIE, cerez);
    return istekte(async () => {
      await dal.requireUser("sube");
      return fn();
    });
  };
  const tutarlar = async (kosul: import("drizzle-orm").SQL | undefined) => (await db.select({ n: sql<number>`coalesce(sum(${s.expenseEntries.amount}), 0)`.mapWith(Number) }).from(s.expenseEntries).where(kosul))[0].n;
  const metin = (beklenen: string) => (e: Error) => {
    assert.equal(e.message, beklenen);
    assert.doesNotMatch(e.message, /nairobi/i, "başka şubenin adı ya da kimliği yazılmaz");
    return true;
  };

  test("şube kütüğü: kapsamlı yöneticinin isteğinde yalnız onun şubeleri; kapıdan önce okunsa da; öbür hesaplarda ve istek dışında tamamı", async () => {
    const hepsi = (await kutuk.listBranches()).map((b) => b.id);
    assert.ok(hepsi.includes("nairobi") && hepsi.length === 4, "istek dışında süzülmez");
    for (const [k, bekle] of [["n", ["tuzla", "marina", "online"]], ["iki", ["tuzla", "marina"]], ["l", ["nairobi"]], ["genel", hepsi], ["ana", hepsi], ["mudur", hepsi]] as const) {
      assert.deepEqual(await olarak(k, null, async () => (await kutuk.listBranches()).map((b) => b.id)), bekle, k);
      // Sayfa kütüğü kapıdan önce okuyabilir: süzgeç oturumu kendisi sorar
      await signIn(k);
      assert.deepEqual(await istekte(async () => (await secim.currentBranches()).map((b) => b.id)), bekle, `${k}: kapıdan önce`);
    }
    // Tam kütük yalnız adıyla çağrılır
    assert.equal(await olarak("l", null, async () => (await kutuk.listBranchesTam()).length), 4);
  });

  test("Z5: çerez ve ?sube= kümenin dışındaki şubeyi seçemez; tek şubeli kapsam kilitli; öbür hesaplar bugünkü gibi", async () => {
    const N = kumeKapsami(["tuzla", "marina", "online"], true);
    const IKI = kumeKapsami(["tuzla", "marina"], false);
    const oku = (k: Key, cerez: string | null, adres?: string) => olarak(k, cerez, async () => [(await secim.branchScope(adres)).scope, await secim.currentBranchScope()]);
    for (const c of [null, ALL_BRANCHES, "nairobi", "yok", IKI]) assert.deepEqual(await oku("n", c), [N, N], `n · ${c}`);
    assert.deepEqual(await oku("n", "marina"), ["marina", "marina"]);
    assert.equal((await oku("n", "marina", "nairobi"))[0], N, "?sube= kümenin dışında: küme");
    assert.deepEqual(await oku("iki", null), [IKI, IKI]);
    for (const c of [null, ALL_BRANCHES, "tuzla", "nairobi"]) assert.deepEqual(await oku("l", c), ["nairobi", "nairobi"], `l · ${c}`);
    assert.deepEqual(await oku("genel", "nairobi"), ["nairobi", "nairobi"]);
    assert.deepEqual(await oku("genel", IKI), [ALL_BRANCHES, ALL_BRANCHES], "belirteç istemciden kabul edilmez");
    assert.deepEqual(await oku("mudur", "marina"), ["tuzla", "tuzla"]);
    // Durum: etiket, kilit, yazım şubesi
    const durum = (k: Key) => olarak(k, null, async () => {
      const d = await secim.branchScope();
      return [d.label, d.locked, d.writeId, await secim.currentWriteBranch(), (await secim.currentPhysicalBranch()).id];
    });
    assert.deepEqual(await durum("n"), ["Tümü", false, "tuzla", "tuzla", "tuzla"]);
    assert.deepEqual(await durum("l"), ["Nairobi", true, "nairobi", "nairobi", "nairobi"]);
    assert.deepEqual(await durum("genel"), ["Tümü", false, "tuzla", "tuzla", "tuzla"]);
  });

  test("Z5: seçiciden kümenin dışındaki şube reddedilir ve çerez değişmez; \"Tümü\" ve kendi şubesi yazılır", async () => {
    const sec = (k: Key, scope: string) => {
      const once = jar.get(BRANCH_COOKIE)?.value;
      return subeEylemi.chooseBranchScope({ scope }).then((r) => ({ r, once, sonra: jar.get(BRANCH_COOKIE)?.value, k }));
    };
    await signIn("n");
    for (const s_ of ["nairobi", "yok", "kume:nairobi"]) {
      const { r, once, sonra } = await sec("n", s_);
      assert.deepEqual(r, { ok: false, error: KAPSAM_METINLERI.tr.SECIM }, s_);
      assert.equal(sonra, once);
    }
    assert.equal((await sec("n", "marina")).sonra, "marina");
    assert.equal((await sec("n", ALL_BRANCHES)).sonra, ALL_BRANCHES);
    await signIn("l");
    assert.deepEqual((await sec("l", "tuzla")).r.ok, false);
    assert.equal((await sec("l", "nairobi")).sonra, "nairobi");
    await signIn("genel");
    assert.equal((await sec("genel", "nairobi")).sonra, "nairobi");
  });

  test("kıskaç: argümanla \"hepsi\" ya da kümenin dışındaki şube gelse de koşul kümeyle kesişir; şubesiz satır yalnız işletme geneli onunsa", async () => {
    const c = s.expenseEntries.branchId;
    const oku = (k: Key, scope: string) => olarak(k, null, async () => {
      const rows = await kutuk.listBranches();
      return [await tutarlar(secim.branchWhere(c, scope)), await tutarlar(secim.branchWhereWithShared(c, scope)), await tutarlar(secim.paraBranchWhere(c, scope, rows)), await tutarlar(secim.paraBranchWhereWithShared(c, scope, rows))];
    });
    assert.deepEqual(await oku("n", ALL_BRANCHES), [7, 23, 23, 23]);
    assert.deepEqual(await oku("n", "tuzla"), [1, 17, 1, 17]);
    assert.deepEqual(await oku("n", "nairobi"), [0, 0, 0, 0]);
    assert.deepEqual(await oku("iki", ALL_BRANCHES), [3, 3, 3, 3]);
    assert.deepEqual(await oku("iki", "tuzla"), [1, 1, 1, 1], "işletme geneli onun değil: tek şubede de görünmez");
    assert.deepEqual(await oku("l", ALL_BRANCHES), [8, 8, 8, 8]);
    assert.deepEqual(await oku("l", "tuzla"), [0, 0, 0, 0]);
    // Kapsamsız: bugünkü değerler
    assert.deepEqual(await oku("genel", ALL_BRANCHES), [31, 31, 23, 23]);
    assert.deepEqual(await oku("genel", "tuzla"), [1, 17, 1, 17]);
    assert.deepEqual(await oku("genel", "nairobi"), [8, 24, 8, 8]);
  });

  test("kıskaç: fatura ve bildirim adresi koşulları", async () => {
    const { invoiceScopeWhere } = await import("../src/server/invoice-scope");
    const { loadRecipientsInScope } = await import("../src/server/notify/recipients");
    const fatura = (k: Key, scope: string) => olarak(k, null, async () => (await db.select({ a: s.invoices.amount }).from(s.invoices).where(invoiceScopeWhere(scope)).orderBy(asc(s.invoices.amount))).map((r) => r.a));
    assert.deepEqual(await fatura("n", ALL_BRANCHES), [1, 2, 16, 32]);
    assert.deepEqual(await fatura("iki", ALL_BRANCHES), [1, 2]);
    assert.deepEqual(await fatura("iki", "tuzla"), [1]);
    assert.deepEqual(await fatura("l", ALL_BRANCHES), [8]);
    assert.deepEqual(await fatura("genel", ALL_BRANCHES), [1, 2, 8, 16, 32]);
    assert.deepEqual(await fatura("genel", "tuzla"), [1, 16]);
    const adres = (k: Key, scope: string) => olarak(k, null, async () => (await loadRecipientsInScope(db, scope)).map((r) => r.email.split("@")[0]).sort());
    assert.deepEqual(await adres("n", ALL_BRANCHES), ["tuzla"], "firmaya giden ve başka şubeye de bağlı adres görünmez");
    assert.deepEqual(await adres("l", ALL_BRANCHES), ["kenya"]);
    assert.deepEqual(await adres("genel", "tuzla"), ["firma", "karisik", "tuzla"]);
    assert.equal((await adres("genel", ALL_BRANCHES)).length, 4);
  });

  test("withBranchScope ve alan kipi: \"hepsi\" kümeye, kümenin dışındaki şube boş kümeye iner; firma kipi kümedir", async () => {
    const ver = (k: Key, scope: string) => olarak(k, null, () => secim.withBranchScope(scope, () => secim.currentBranchScope()));
    assert.deepEqual(kumeIdleri(await ver("n", ALL_BRANCHES)), ["tuzla", "marina", "online"]);
    assert.deepEqual(kumeIdleri(await ver("n", "nairobi")), []);
    assert.equal(await ver("l", ALL_BRANCHES), "nairobi");
    assert.equal(await ver("genel", ALL_BRANCHES), ALL_BRANCHES);
    assert.equal(await ver("mudur", ALL_BRANCHES), "tuzla");
    const alan = (k: Key, cerez: string | null) => olarak(k, cerez, () => secim.withBranchView({ odemeler: "firma" }, () => secim.areaScope("odemeler")));
    assert.deepEqual(kumeIdleri(await alan("iki", "tuzla")), ["tuzla", "marina"]);
    assert.equal(await alan("l", null), "nairobi");
    assert.equal(await alan("genel", "tuzla"), ALL_BRANCHES);
    const ortak = (k: Key, scope: string) => olarak(k, null, () => secim.sharedShownFor(scope));
    assert.deepEqual([await ortak("n", ALL_BRANCHES), await ortak("iki", ALL_BRANCHES), await ortak("l", "nairobi"), await ortak("genel", ALL_BRANCHES)], [true, false, false, true]);
  });

  test("kimlikle açılan kayıt ve formun şubesi: kümenin dışında ret, metin şube adı taşımaz", async () => {
    const { YAZIM, KAYIT } = KAPSAM_METINLERI.tr;
    await olarak("n", null, async () => {
      const g = await secim.gorunurSubeler();
      assert.deepEqual([g.subeler.map((b) => b.id), g.gizli, g.kilit], [["tuzla", "marina", "online"], ["nairobi"], null], "gizli: izin listesinin tümleyeni");
      assert.equal(await secim.staffBranchRefusal({ role: "admin" }, "nairobi"), KAYIT);
      assert.equal(await secim.staffBranchRefusal({ role: "admin" }, "yok"), KAYIT);
      for (const id of ["tuzla", null]) assert.equal(await secim.staffBranchRefusal({ role: "admin" }, id), null);
      for (const raw of ["nairobi", "yok"]) await assert.rejects(secim.formBranch(raw, "expense"), metin(YAZIM));
      assert.equal(await secim.formBranch("isletme", "expense"), null);
      assert.equal(await secim.formBranch("marina", "till"), "marina");
      return null;
    });
    await olarak("iki", null, async () => {
      assert.equal(await secim.staffBranchRefusal({ role: "admin" }, null), KAYIT, "şubesiz kayıt işletme genelinin");
      await assert.rejects(secim.formBranch("isletme", "expense"), metin(YAZIM));
      return null;
    });
    const en = await olarak("l", null, async () => [await secim.staffBranchRefusal({ role: "admin" }, "tuzla"), await secim.formBranch(null, "count"), await secim.currentExpenseBranch()]);
    assert.deepEqual(en, [KAYIT, "nairobi", "nairobi"]);
    await olarak("genel", null, async () => {
      assert.equal(await secim.staffBranchRefusal({ role: "admin" }, "nairobi"), null);
      assert.deepEqual((await secim.gorunurSubeler()).gizli, []);
      assert.equal(await secim.formBranch("nairobi", "till"), "nairobi");
      return null;
    });
  });

  test("şubesi gelmeyen kasa ve sayım yazımı: birden çok kasa görülürken \"Tümü\"de ve kanalda ret; seçili, kilitli ve tek kasada o şube", async () => {
    const SOR = "Hangi şubeye yazılsın? Şubeyi seçin";
    const uyari = mock.method(console, "warn", () => {});
    try {
      for (const kapi of ["formTillBranch", "formCountBranch"] as const) {
        const yaz = (k: Key, cerez: string | null, raw: string | null | undefined = null) => olarak(k, cerez, () => secim[kapi](raw));
        const ret = async (k: Key, cerez: string | null) => {
          uyari.mock.resetCalls();
          await assert.rejects(yaz(k, cerez), metin(SOR), `${kapi} · ${k} · ${cerez}`);
          assert.equal(uyari.mock.callCount(), 1, "ret günlüğe yazılır");
          assert.match(String(uyari.mock.calls[0].arguments[0]), /şube göndermeyen yazım reddedildi/);
        };
        for (const cerez of [null, ALL_BRANCHES, "online"]) await ret("genel", cerez);
        // Birden çok şubeli sınırlı yönetici: kümesinin ilk şubesine sessizce inmez
        for (const k of ["n", "iki"] as const) await ret(k, null);
        uyari.mock.resetCalls();
        assert.equal(await yaz("genel", "marina"), "marina", "seçili fiziksel şube");
        assert.equal(await yaz("iki", "marina"), "marina");
        assert.equal(await yaz("mudur", ALL_BRANCHES), "tuzla", "kilitli hesap kendi şubesi");
        assert.equal(await yaz("l", ALL_BRANCHES), "nairobi", "tek şubeli sınırlı yönetici");
        assert.equal(await yaz("genel", ALL_BRANCHES, "marina"), "marina", "form şubeyi gönderdi");
        await db.update(s.branches).set({ active: false }).where(inArray(s.branches.id, ["marina", "nairobi"]));
        try {
          for (const cerez of [null, "online"]) assert.equal(await yaz("genel", cerez), "tuzla", "tek kasa açık");
        } finally {
          await db.update(s.branches).set({ active: true }).where(inArray(s.branches.id, ["marina", "nairobi"]));
        }
        assert.equal(uyari.mock.callCount(), 0, "yazılan kayıt günlüğe düşmez");
      }
      // Var olan satırın düzeltmesi ve silinmesi: şube satırdan gelir, sorulmaz
      assert.equal(await olarak("genel", ALL_BRANCHES, () => secim.formTillBranch(null, { satirVar: true })), "tuzla");
      assert.equal(await olarak("iki", null, () => secim.formTillBranch(null, { satirVar: true })), "tuzla");
      // Bozuk şube kimliği "şube gelmedi" değildir: kendi iletisi, günlük yok
      uyari.mock.resetCalls();
      await assert.rejects(olarak("genel", ALL_BRANCHES, () => secim.formTillBranch("online")), /kasası olmaz/);
      // Gider kendi sorusunu sorar; günlüğü bu uyarı değil
      await assert.rejects(olarak("genel", ALL_BRANCHES, () => secim.formBranch(null, "expense")), metin(SOR));
      assert.equal(uyari.mock.callCount(), 0);
    } finally {
      uyari.mock.restore();
    }
  });

  test("Z10: kütük ya da ikinci oturum okuması hata verirse kapsam kümenin dışına çıkmaz", async () => {
    const bozuk = async <T>(tablo: string, fn: () => Promise<T>): Promise<T> => {
      await db.execute(sql.raw(`alter table ${tablo} rename to ${tablo}_yok`));
      try {
        return await fn();
      } finally {
        await db.execute(sql.raw(`alter table ${tablo}_yok rename to ${tablo}`));
      }
    };
    // Kütük okunamadı: kapsamlıda seçim kümesinde kalır, kütük süzülmemiş dönmez
    const N = kumeKapsami(["tuzla", "marina", "online"], true);
    assert.equal(await olarak("n", "marina", () => bozuk("branches", () => secim.currentBranchScope())), N);
    assert.equal(await olarak("genel", "tuzla", () => bozuk("branches", () => secim.currentBranchScope())), ALL_BRANCHES, "öbür hesapta bugünkü gibi");
    await olarak("n", null, () => bozuk("branches", () => assert.rejects(kutuk.listBranches())));
    // İkinci oturum okuması hata verdi: kütük de kimlik kapısı da kapıda bilinen kişiyle (tutucu) çalışır, öbür şubeye izin yok
    await olarak("n", null, () =>
      bozuk("users", async () => {
        assert.deepEqual((await kutuk.listBranches()).map((b) => b.id), ["tuzla", "marina", "online"]);
        assert.equal(await secim.staffBranchRefusal({ role: "admin" }, "nairobi"), KAPSAM_METINLERI.tr.KAYIT);
        assert.equal(await secim.staffBranchRefusal({ role: "admin" }, "marina"), null);
        assert.equal(await secim.withBranchScope(ALL_BRANCHES, () => secim.currentBranchScope()), N);
        assert.deepEqual(kumeIdleri(await secim.withBranchScope("nairobi", () => secim.currentBranchScope())), []);
        assert.equal(await tutarlar(secim.branchWhere(s.expenseEntries.branchId, ALL_BRANCHES)), 7);
      }),
    );
    // Oturum hiç okunamadan istendi: süzülmemiş liste ya da geniş kapsam yerine hata
    await signIn("n");
    await istekte(() => bozuk("users", () => assert.rejects(kutuk.listBranches())));
    await istekte(() => bozuk("users", () => assert.rejects(secim.staffBranchRefusal({ role: "admin" }, "nairobi"))));
    await istekte(() => bozuk("users", () => assert.rejects(secim.withBranchScope(ALL_BRANCHES, () => secim.currentBranchScope()))));
  });

  test("dosya uçlarının kapsamı (adresKapsami): şube verilmediyse kümenin toplamı", async () => {
    const oku = (k: Key, raw: string | null) => olarak(k, null, async () => secim.adresKapsami(raw, raw ? await kutuk.listBranches() : []));
    const IKI = kumeKapsami(["tuzla", "marina"], false);
    assert.deepEqual([await oku("iki", null), await oku("iki", "nairobi"), await oku("iki", "marina")], [IKI, IKI, "marina"]);
    assert.deepEqual([await oku("l", null), await oku("l", "tuzla")], ["nairobi", "nairobi"]);
    assert.deepEqual([await oku("genel", null), await oku("genel", "nairobi")], [ALL_BRANCHES, "nairobi"]);
  });
});
