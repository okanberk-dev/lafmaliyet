// Para kaydının şube kilidi (K-05; src/server/para.ts paraKaydiKilidi), gerçek Postgres'te:
// - yardımcı: şube satırını `for key share` ile kilitler ve para birimini kilitli satırdan okur; birim tutmazsa reddeder,
//   `null` birimde yalnız kilitler; boş, işletme geneli ve "Tümü" şube atlanır;
// - yarış, kayıt önce: şubenin ilk para kaydını yazan işlem şube satırını tutarken para birimi değişikliği (updateBranch)
//   bekler, kaydı görür ve reddedilir;
// - yarış, düzenleme önce: para birimi değişikliği şube satırını `for update` ile tutarken ilk kaydı yazan gerçek yazıcı
//   (tutarlı mal girişi) bekler, yeni para birimini görür ve reddedilir; şube kayıtsız kalır; AsilPOS'un günü aynı yarışta
//   uçtan 409 currency_mismatch alır (500 değil), gün yazılmaz;
// - kilidin türü: şube satırının sıradan düzenlemesi (ad; `for no key update`) ve perakende yazıcılarının `for share`'i
//   para kaydını bekletmez;
// - gerçek eşzamanlılık: para birimi değişikliği ile ilk kayıt birlikte koşunca ölü kilit yok, tam biri geçer, şube ya
//   kayıtsız yeni para biriminde ya da kayıtlı eski para biriminde kalır;
// - bekleyen tutarlı istek (geç rapor, kasadan çıkan ekleme) para kaydı gibi kilitler; karardan sonra kilit kalkar;
// - Tuzla ve Marina: tutarlı mal girişi bugünkü gibi yazılır, satırları değişmez.
//
// PARA_KAYDI_KILIDI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/para-kaydi-kilidi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { BRANCH_IDENTITY_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.PARA_KAYDI_KILIDI_TEST_DATABASE_URL;
const DB_NAME = `lm_para_kilidi_${process.pid}`;
const SECRET = "para-kaydi-kilidi-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const ASIL = "asil@ornek.com";
const PASSWORD = "Para-Kilidi-Testi-4821";
const KILIT = { ok: false, error: "Şubede para kaydı var: ülke ve para birimi değişmez" };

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

describe("para kaydının şube kilidi, veritabanında", { skip: !SERVER_URL && "PARA_KAYDI_KILIDI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let branches: typeof import("../src/server/actions/branches");
  let para: typeof import("../src/server/para");
  let girisi: typeof import("../src/server/stok-girisi");
  let settingsDb: typeof import("../src/server/branch-settings");
  let jar = new Jar();
  let reqHeaders = new Headers();
  let asilId = 0;
  let malzeme = 0;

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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const { hashPassword } = await import("../src/server/auth/password");
    const [a] = await db.insert(s.users).values({ name: "Asıl", email: ASIL, role: "admin", passwordHash: await hashPassword(PASSWORD) }).returning({ id: s.users.id });
    asilId = a.id;
    [{ id: malzeme }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 500, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    dal = await import("../src/server/auth/dal");
    branches = await import("../src/server/actions/branches");
    para = await import("../src/server/para");
    girisi = await import("../src/server/stok-girisi");
    settingsDb = await import("../src/server/branch-settings");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    reqHeaders = new Headers({ "next-action": "test" });
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, asilId));
    await dal.startYonetimSession(u);
  });

  const branchRow = async (id: string) => (await db.select().from(s.branches).where(eq(s.branches.id, id)))[0];
  /** Kaydı ve kasası olmayan, kimliği yazılı Türkiye şubesi (Kenya'ya çevrilebilir) */
  const yeniSube = async (id: string) => {
    await db.insert(s.branches).values({ id, name: id, kind: "fiziksel", posSource: "asilpos", active: true });
    await db.transaction((tx) => settingsDb.putBranchSetting(tx, BRANCH_IDENTITY_GROUP, id, { isletme: `${id} Ltd`, fisUst: id.toUpperCase() }, "test"));
  };
  /** Şubenin ilk para kaydı: tutarlı mal girişi (gerçek yazıcı; Mal girişi yalnız Türk lirası şubede açık) */
  const malGirisi = (branchId: string) =>
    girisi.writeStockEntries({
      branchId,
      date: "2026-12-10",
      kind: "giris",
      lines: [{ ingredientId: malzeme, qty: 1, unit: "KG", factor: 1000, amount: 500 }],
      supplier: null,
      note: null,
      clientKey: null,
      source: "panel",
      createdBy: null,
      createdByName: "Yönetici",
    });
  const girisSayisi = async (branchId: string) => (await db.select({ id: s.stockEntries.id }).from(s.stockEntries).where(eq(s.stockEntries.branchId, branchId))).length;
  /** Test veritabanında satır kilidi bekleyen bir bağlantı olana dek bekler */
  const bekleyen = async () => {
    for (let i = 0; i < 200; i++) {
      const [r] = await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`;
      if (r.n > 0) return;
      await new Promise((ok) => setTimeout(ok, 25));
    }
    assert.fail("kilit bekleyen bağlantı yok");
  };
  /** Söz `ms` içinde bitmezse "bekledi" */
  const beklemeden = <T>(p: Promise<T>, ms = 3000) => Promise.race([p, new Promise<"bekledi">((ok) => setTimeout(() => ok("bekledi"), ms))]);

  test("yardımcı: kilitli satırın para birimiyle denetler; null birim yalnız kilitler; boş, işletme geneli ve Tümü atlanır", async () => {
    await yeniSube("bodrum");
    await db.insert(s.branches).values({ id: "lamu", name: "Lamu", kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" });
    await db.transaction(async (tx) => {
      await para.paraKaydiKilidi(tx, "TRY", "bodrum", null, undefined, "", ALL_BRANCHES);
      await para.paraKaydiKilidi(tx, "KES", "lamu");
      await para.paraKaydiKilidi(tx, null, "bodrum", "lamu");
      await para.paraKaydiKilidi(tx, "TRY");
    });
    await assert.rejects(
      db.transaction((tx) => para.paraKaydiKilidi(tx, "TRY", "bodrum", "lamu")),
      (e: Error) => e.message === para.PARA_BIRIMI_DEGISTI,
      "iki şubeden biri başka para biriminde",
    );
    await assert.rejects(
      db.transaction((tx) => para.paraKaydiKilidi(tx, "KES", "bodrum")),
      (e: Error) => e.message === para.PARA_BIRIMI_DEGISTI,
    );
    // Kilidin türü: işlem açıkken başka bağlantının `for update`'i bekler, `for share`'i ve adın güncellenmesi beklemez
    const dis = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    let tut: () => void = () => {};
    try {
      const birak = new Promise<void>((ok) => (tut = ok));
      let kilitlendi!: () => void;
      const kilitli = new Promise<void>((ok) => (kilitlendi = ok));
      const islem = db.transaction(async (tx) => {
        await para.paraKaydiKilidi(tx, "TRY", "bodrum");
        kilitlendi();
        await birak;
      });
      // Kilit alınmadan ilerlenmez; işlem hata verirse (kilitlendi çağrılmaz) bekleme işlemin hatasıyla biter
      await Promise.race([kilitli, islem]);
      assert.notEqual(await beklemeden(dis.begin((tx) => tx`select id from branches where id = 'bodrum' for share`)), "bekledi", "for share beklemez");
      assert.notEqual(await beklemeden(dis.begin((tx) => tx`update branches set name = 'Bodrum' where id = 'bodrum'`)), "bekledi", "adın güncellenmesi beklemez");
      const guncelleme = dis.begin((tx) => tx`select id from branches where id = 'bodrum' for update`);
      assert.equal(await beklemeden(guncelleme, 500), "bekledi", "for update bekler");
      tut();
      await islem;
      await guncelleme;
    } finally {
      tut();
      await dis.end();
    }
  });

  test("yarış, kayıt önce: ilk para kaydı şube satırını tutarken para birimi değişikliği bekler, kaydı görür ve reddedilir", async () => {
    await yeniSube("kas");
    let duzenleme: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await para.paraKaydiKilidi(tx, "TRY", "kas");
      await tx.insert(s.stockEntries).values({ branchId: "kas", date: "2026-12-10", kind: "giris", ingredientId: malzeme, qty: 1000, enteredQty: 1, enteredUnit: "KG", factor: 1000, amount: 500 });
      // Denetimi (işlem dışı paraKaydiVar) geçmiş düzenleme işlemin içinde şube satırını bekler
      duzenleme = branches.updateBranch({ id: "kas", ulke: "KE" });
      await bekleyen();
    });
    assert.deepEqual(await duzenleme, KILIT);
    const r = await branchRow("kas");
    assert.deepEqual([r.country, r.currency], ["TR", "TRY"]);
    assert.equal(await girisSayisi("kas"), 1);
  });

  test("yarış, düzenleme önce: para birimi değişirken ilk kaydı yazan yazıcı bekler, yeni para birimini görür ve reddedilir", async () => {
    await yeniSube("datca");
    const dis = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    let tut: () => void = () => {};
    try {
      let yazim: Promise<unknown> = Promise.resolve();
      // updateBranch'in işlemi: şube satırı for update, para kaydı yok, para birimi yazılır
      await dis.begin(async (tx) => {
        await tx`select id from branches where id = 'datca' for update`;
        yazim = malGirisi("datca");
        yazim.catch(() => {});
        await bekleyen();
        await tx`update branches set country = 'KE', currency = 'KES' where id = 'datca'`;
      });
      await assert.rejects(yazim, (e: Error) => e.message === para.PARA_BIRIMI_DEGISTI);
      assert.equal(await girisSayisi("datca"), 0, "Türk lirası tutar şilinli şubeye yazılmadı");
      // Düzenleme yalnız adı değiştirirken (para birimi aynı) yazıcı beklemez
      await yeniSube("foca");
      const birak = new Promise<void>((ok) => (tut = ok));
      let guncellendi!: () => void;
      const guncel = new Promise<void>((ok) => (guncellendi = ok));
      const ad = dis.begin(async (tx) => {
        await tx`update branches set name = 'Foça Kafe' where id = 'foca'`;
        guncellendi();
        await birak;
      });
      // Ad güncellemesi satırı tutmadan ilerlenmez (yoksa sınama boşa geçerdi)
      await Promise.race([guncel, ad]);
      const sonuc = await beklemeden(malGirisi("foca"));
      tut();
      await ad;
      assert.notEqual(sonuc, "bekledi", "adın düzenlemesi para kaydını bekletmez");
      assert.equal(await girisSayisi("foca"), 1);
    } finally {
      tut();
      await dis.end();
    }
  });

  test("yarış, düzenleme önce: AsilPOS'un günü gelirken şubenin para birimi değişirse uç 500 değil 409 currency_mismatch döner, gün yazılmaz; para birimi aynıysa yazılır", async () => {
    await yeniSube("assos");
    const { receivePosDay } = await import("../src/server/asilpos/ingest");
    const { signedHeaders } = await import("../src/lib/karaoke/signature");
    const { gunGovdesi } = await import("./helpers/ad-esleme-db");
    const GUN = new URL("https://panel.ornek/api/panel/pos/gun");
    const anahtar = "para-kilidi-gun-anahtari-en-az-otuz-iki-karakter";
    const gonder = () => {
      const now = new Date("2026-12-10T20:00:00Z");
      const body = JSON.stringify(gunGovdesi("2026-12-05", [{ posName: "ESPRESSO" }]));
      const h = signedHeaders(anahtar, "POST", GUN, body, now.getTime());
      return receivePosDay(db, { branchId: "assos", secret: anahtar, url: GUN, body, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"] }, now);
    };
    const gunSayisi = async () => (await db.select({ date: s.posDayReports.date }).from(s.posDayReports).where(eq(s.posDayReports.branchId, "assos"))).length;
    const dis = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      let gun: ReturnType<typeof gonder> | undefined;
      await dis.begin(async (tx) => {
        await tx`select id from branches where id = 'assos' for update`;
        gun = gonder();
        gun.catch(() => {});
        await bekleyen();
        await tx`update branches set country = 'KE', currency = 'KES' where id = 'assos'`;
      });
      assert.deepEqual(await gun, { status: 409, body: { error: "currency_mismatch", currency: "TRY", expected: "KES" } });
      assert.equal(await gunSayisi(), 0, "Türk lirası gün şilinli şubeye yazılmadı");
      await dis`update branches set country = 'TR', currency = 'TRY' where id = 'assos'`;
      assert.equal((await gonder()).status, 200);
      assert.equal(await gunSayisi(), 1);
    } finally {
      await dis.end();
    }
  });

  test("eşzamanlı: para birimi değişikliği ile ilk kayıt birlikte koşunca ölü kilit yok, tam biri geçer, şube tutarlı kalır", async () => {
    for (let i = 0; i < 6; i++) {
      const id = `es${i}`;
      await yeniSube(id);
      const [duzenleme, yazim] = await Promise.allSettled([branches.updateBranch({ id, ulke: "KE" }), malGirisi(id)]);
      assert.equal(duzenleme.status, "fulfilled", `${id}: düzenleme hata atmadı (ölü kilit yok)`);
      const duzenlendi = duzenleme.status === "fulfilled" && (duzenleme.value as { ok: boolean }).ok;
      const yazildi = yazim.status === "fulfilled";
      if (yazim.status === "rejected") assert.equal((yazim.reason as Error).message, para.PARA_BIRIMI_DEGISTI, `${id}: yazıcının reddi`);
      if (!duzenlendi) assert.deepEqual(duzenleme.status === "fulfilled" && duzenleme.value, KILIT, `${id}: düzenlemenin reddi`);
      assert.equal(Number(duzenlendi) + Number(yazildi), 1, `${id}: tam biri geçer`);
      const r = await branchRow(id);
      assert.deepEqual([r.currency, await girisSayisi(id)], duzenlendi ? ["KES", 0] : ["TRY", 1], id);
    }
  });

  test("bekleyen tutarlı istek de para kaydıdır: karara bağlanana ya da süresi dolana kadar şubenin ülkesi değişmez", async () => {
    const istek = (kind: "kasa-gec" | "kasa-cikan" | "zayi-gec", branchId: string, ek: Record<string, unknown> = {}, expiresAt: Date | null = null) =>
      db.insert(s.staffRequests).values({ kind, subject: `${kind}:${branchId}`, title: "Örnek istek", payload: { branchId, ...ek } as never, requestedByName: "Örnek", message: "", expiresAt }).returning({ id: s.staffRequests.id });
    for (const [id, kind, ek] of [["ist1", "kasa-cikan", { op: "ekle" }], ["ist2", "kasa-gec", {}]] as const) {
      await yeniSube(id);
      const [r] = await istek(kind, id, ek);
      assert.deepEqual(await branches.updateBranch({ id, ulke: "KE" }), KILIT, kind);
      assert.equal((await branchRow(id)).currency, "TRY");
      await db.update(s.staffRequests).set({ status: "rejected" }).where(eq(s.staffRequests.id, r.id));
      const sonra = await branches.updateBranch({ id, ulke: "KE" });
      assert.equal(sonra.ok, true, JSON.stringify(sonra));
    }
    // Başka şubenin, süresi dolmuş ve tutarsız istek kilitlemez
    await yeniSube("ist3");
    await istek("kasa-cikan", "ist4", { op: "ekle" });
    await istek("kasa-cikan", "ist3", { op: "ekle" }, new Date(Date.now() - 1_000));
    await istek("zayi-gec", "ist3");
    const serbest = await branches.updateBranch({ id: "ist3", ulke: "KE" });
    assert.equal(serbest.ok, true, JSON.stringify(serbest));
  });

  test("bekleyen tutarlı isteğin şubesi Onaylar'ınkiyle aynı kuralla: yükte şube yoksa varsayılan şubenin", async () => {
    const istekler = await import("../src/server/staff-requests/branch");
    await db.delete(s.staffRequests);
    const tutan = async (id: string) => (await db.select({ id: s.staffRequests.id }).from(s.staffRequests).where(istekler.bekleyenTutarliIstek(id))).map((x) => x.id);
    for (const [i, payload] of [{}, { branchId: "" }, { branchId: "marina" }].entries()) {
      const [r] = await db
        .insert(s.staffRequests)
        .values({ kind: "kasa-gec", subject: `kasa-gec:sube-${i}`, title: "Örnek istek", payload: payload as never, requestedByName: "Örnek", message: "" })
        .returning();
      const sube = (await istekler.requestBranches(db, [r])).get(r.id);
      for (const id of ["tuzla", "marina"]) assert.deepEqual(await tutan(id), id === sube ? [r.id] : [], `${JSON.stringify(payload)} ${id}`);
      await db.delete(s.staffRequests).where(eq(s.staffRequests.id, r.id));
    }
  });

  test("Tuzla ve Marina: tutarlı mal girişi bugünkü gibi yazılır, şube satırları değişmez", async () => {
    const once = { tuzla: await branchRow("tuzla"), marina: await branchRow("marina") };
    for (const id of ["tuzla", "marina"] as const) {
      const r = await malGirisi(id);
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.deepEqual(await branchRow(id), once[id], `${id} satırı bayt bayt aynı`);
    }
  });
});
