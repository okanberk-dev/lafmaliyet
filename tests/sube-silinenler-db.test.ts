// Şubeyi Silinenler'e taşıma, geri alma ve dışa aktarma, gerçek Postgres'te (docs/SUBE.md › Şube işlemleri; src/server/actions/
// branches.ts deleteBranch, moveBranchToTrash, restoreBranch; src/app/yonetim/sube-kayitlari/route.ts). Konsol oturumu
// gerçek src/server/auth/dal.ts'le; çerezler ve istek başlıkları taklit edilir.
// - Kaydı olan şube hemen silinmez: deleteBranch "Silinenler'e taşıma gerekir" döner. Açık şube, yanlış ad ve sabit kayıt
//   taşınmaz; kapalı şube adı yazılınca taşınır (bekleyen kurulum kodu iptal, işlem geçmişi).
// - Silinen şubenin kasa anahtarı hiçbir istekte geçmez (kapalı şubeninki geçer); konsolun listelerinde yok, Silinenler'de var.
// - "Tümü"nün para okuması silinen şubeyi dışarıda bırakır; Tuzla ve Marina'nın sayıları değişmez; silinen yokken koşul yok.
// - Geri alma: aynı adda şube varken reddedilir; geri alınan şube kapalıdır. Silinenler'deki şube düzenlenmez, kimliği ve
//   adı yeni şubeye verilmez.
// - Silinenler'deki şubenin bekleyen personel istekleri Onaylar'ın kuyruklarında, zilde, Bugün'ün sayısında, sabah özetinde ve
//   telefon bildiriminde yok, onay ve ret reddedilir; geri alınınca döner; Tuzla ve Marina'nın kartları aynı. Karar şube
//   satırını kilitler: taşıma ile sıralanır.
// - Dışa aktarma: şubenin satırları gelir, sırlar (kasa anahtarı, parola özeti) yok; uç yalnız konsol oturumuyla, başka
//   siteden istek reddedilir. Kapsam: şubeye yabancı anahtar ya da şube sütunu taşıyan her tablo dosyada.
//
// SUBE_SILINENLER_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen
// kullanıcı): test kendi geçici veritabanını açar, göçleri uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sube-silinenler-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, count, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { NextRequest } from "next/server";
import postgres from "postgres";

import { ESKI_ENV_ONEKI } from "../src/lib/asilpos/eski-adlar";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { SIGNATURE_HEADER, signedHeaders, TIMESTAMP_HEADER } from "../src/lib/karaoke/signature";
import { DISA_AKTARMA_TABLOLARI } from "../src/lib/sube-disa-aktarma";
import { AD_TUTMUYOR, FATURA_ENGELI, KAPALI_AY_ENGELI, ONCE_KAPATIN, SILINENLERDE_CAKISMA } from "../src/lib/sube-silme";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SUBE_SILINENLER_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sube_silinenler_${process.pid}`;
const SECRET = "sube-silinenler-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const ASIL = "asil@ornek.com";
const PASSWORD = "Sube-Silinenler-Testi-4821";
const BODRUM_KEY = "bodrum-panel-anahtari-0123456789-abcdefghijkl";
const MARINA_KEY = "marina-panel-anahtari-0123456789-abcdefghijkl";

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

describe("Silinenler: veritabanında", { skip: !SERVER_URL && "SUBE_SILINENLER_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let ss: typeof import("../src/server/auth/session");
  let branches: typeof import("../src/server/actions/branches");
  let kutuk: typeof import("../src/server/branches");
  let scope: typeof import("../src/server/branch-scope");
  let keys: typeof import("../src/server/asilpos/branch");
  let ekleme: typeof import("../src/server/sube-ekleme");
  let aktar: typeof import("../src/server/sube-disa-aktarma");
  let uc: typeof import("../src/app/yonetim/sube-kayitlari/route");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = { ana: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.ASILPOS_SYNC_SECRET;
    delete process.env[`${ESKI_ENV_ONEKI}SYNC_SECRET`];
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
    const { hashPassword } = await import("../src/server/auth/password");
    const [a] = await db.insert(s.users).values({ name: "Asıl", email: ASIL, role: "admin", passwordHash: await hashPassword(PASSWORD) }).returning({ id: s.users.id });
    ids.ana = a.id;
    dal = await import("../src/server/auth/dal");
    ss = await import("../src/server/auth/session");
    branches = await import("../src/server/actions/branches");
    kutuk = await import("../src/server/branches");
    scope = await import("../src/server/branch-scope");
    keys = await import("../src/server/asilpos/branch");
    ekleme = await import("../src/server/sube-ekleme");
    aktar = await import("../src/server/sube-disa-aktarma");
    uc = await import("../src/app/yonetim/sube-kayitlari/route");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(() => {
    reqHeaders = new Headers({ "next-action": "test" });
  });

  const userRow = async (id: number) => (await db.select().from(s.users).where(eq(s.users.id, id)))[0];
  const branchRow = async (id: string) => (await db.select().from(s.branches).where(eq(s.branches.id, id)))[0];
  const lastLog = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
  const konsol = async () => {
    jar = new Jar();
    await dal.startYonetimSession(await userRow(ids.ana));
    assert.ok(jar.get(ss.YONETIM_COOKIE), "konsol çerezi");
  };
  const storeKey = (id: string, secret: string | null) =>
    db.transaction(async (tx) => (await import("../src/server/branch-settings")).putBranchSetting(tx, ASILPOS_GROUP, id, { secret }, "test"));
  const kasaIstegi = (key: string) => {
    const url = new URL("https://ladmin.laffogato.net/api/panel/pos/urunler");
    const h = signedHeaders(key, "GET", url, "");
    return { method: "GET", url, body: "", timestamp: h[TIMESTAMP_HEADER], signature: h[SIGNATURE_HEADER] };
  };
  const kasaSubesi = async (key: string) => {
    keys.forgetPosBranches();
    return (await keys.resolvePosCaller(kasaIstegi(key), db)).branchId;
  };
  /** Şube başına kasa raporu sayısı, "Tümü"nün para koşuluyla (kütük o anki) */
  const tumuKasaRaporlari = async () => {
    const w = scope.paraBranchWhere(s.cashReports.branchId, ALL_BRANCHES, await kutuk.listBranches(db));
    const rows = await db.select({ b: s.cashReports.branchId, n: count() }).from(s.cashReports).where(w).groupBy(s.cashReports.branchId);
    return Object.fromEntries(rows.map((r) => [r.b, Number(r.n)]));
  };
  const rapor = (branchId: string, date: string) => db.insert(s.cashReports).values({ date, branchId, submittedByName: "Kasa" });
  const bodrum = { id: "bodrum", name: "Bodrum", kind: "fiziksel" as const, posSource: "asilpos" as const, openedOn: "2026-11-01" };

  test("taşıma, kasa anahtarı, gizleme, 'Tümü', geri alma ve dışa aktarma: baştan sona", async () => {
    await konsol();
    assert.equal((await branches.createBranch(bodrum)).ok, true);
    await rapor("tuzla", "2026-12-01");
    await rapor("marina", "2026-12-01");
    await rapor("bodrum", "2026-12-01");
    await rapor("bodrum", "2026-12-02");
    await storeKey("bodrum", BODRUM_KEY);
    await storeKey("marina", MARINA_KEY);
    await db.insert(s.users).values({ name: "Bodrum kasa", email: "bodrum@ornek.com", role: "staff", passwordHash: "gizli-parola-ozeti", branchId: "bodrum" });

    // Silinen yokken "Tümü"nün para okumasına koşul eklenmez (bugünkü SQL)
    assert.equal(scope.paraBranchWhere(s.cashReports.branchId, ALL_BRANCHES, await kutuk.listBranches(db)), undefined);
    const tumuOnce = await tumuKasaRaporlari();
    assert.deepEqual(tumuOnce, { tuzla: 1, marina: 1, bodrum: 2 });

    // Kaydı olan şube hemen silinmez: taşıma gerekir
    const sil = await branches.deleteBranch({ id: "bodrum" });
    assert.ok(sil.ok && !sil.data.silindi && sil.data.tasimaGerekir && sil.data.kayit >= 3, JSON.stringify(sil));
    assert.ok(await branchRow("bodrum"), "şube duruyor");

    // Açık şube taşınmaz; sabit kayıt taşınmaz
    assert.deepEqual(await branches.moveBranchToTrash({ id: "bodrum", confirmName: "Bodrum" }), { ok: false, error: ONCE_KAPATIN });
    assert.deepEqual(await branches.moveBranchToTrash({ id: "tuzla", confirmName: "Tuzla" }), { ok: false, error: "Tuzla silinemez" });
    assert.equal((await branches.updateBranch({ id: "bodrum", active: false })).ok, true);
    // Kapalı şubenin kurulu kasası gün göndermeyi sürdürür (bugünkü kural)
    assert.equal(await kasaSubesi(BODRUM_KEY), "bodrum");
    // Bekleyen kurulum kodu (kapatmadan sonra başka yoldan kalmış) taşımada iptal olur
    await db.insert(s.asilposInstalls).values({ branchId: "bodrum", email: "bodrum@ornek.com", tokenHash: "bekleyen-kod-ozeti", tokenSealed: "muhurlu-kod", expiresAt: new Date(Date.now() + 86_400_000) });
    assert.deepEqual(await branches.moveBranchToTrash({ id: "bodrum", confirmName: "Bodrumm" }), { ok: false, error: AD_TUTMUYOR });
    assert.equal((await branchRow("bodrum")).deletedAt, null, "yanlış adda hiçbir şey yazılmadı");

    const tasi = await branches.moveBranchToTrash({ id: "bodrum", confirmName: "  bODRUM " });
    assert.equal(tasi.ok, true, JSON.stringify(tasi));
    const row = await branchRow("bodrum");
    assert.ok(row.deletedAt instanceof Date, "silinme anı yazıldı");
    assert.deepEqual([row.active, row.deletedBy], [false, "Asıl"]);
    const [bekleyen] = await db.select({ n: count() }).from(s.asilposInstalls).where(and(eq(s.asilposInstalls.branchId, "bodrum"), isNull(s.asilposInstalls.revokedAt)));
    assert.equal(Number(bekleyen.n), 0, "bekleyen kurulum kodu iptal");
    const log = await lastLog();
    assert.deepEqual([log.userId, log.action, log.branchId], [ids.ana, "Şube Silinenler'e taşındı", null]);
    assert.match(log.detail ?? "", /^Bodrum \(bodrum\) · 1 bekleyen kurulum bağlantısı iptal edildi$/);
    assert.deepEqual(await branches.moveBranchToTrash({ id: "bodrum", confirmName: "Bodrum" }), { ok: false, error: "Bodrum zaten Silinenler'de" });

    // Kasa: silinen şubenin anahtarı hiçbir istekte geçmez; Marina'nınki geçer
    assert.equal(await kasaSubesi(BODRUM_KEY), null);
    assert.equal(await kasaSubesi(MARINA_KEY), "marina");
    assert.equal((await keys.posKeyState("bodrum", db)).secret, null);

    // Gizleme: kütükte (kapalı + silindi), konsolun listelerinde yok, Silinenler'de var
    const k = await kutuk.listBranches(db);
    assert.ok(k.find((b) => b.id === "bodrum")?.deletedAt instanceof Date, "kütük silineni taşır");
    assert.equal(k.find((b) => b.id === "tuzla")?.deletedAt, undefined, "silinmemiş satırda alan yok");
    assert.ok(!(await ekleme.subeEklemeVerisi(db)).rows.some((b) => b.id === "bodrum"), "Şubeler ve kasalar listesinde yok");
    assert.deepEqual((await ekleme.subeSilinenler(db)).map((b) => [b.id, b.deletedBy]), [["bodrum", "Asıl"]]);

    // "Tümü": silinen şubenin parası düşer; Tuzla ve Marina'nın sayısı aynı
    const tumuSonra = await tumuKasaRaporlari();
    assert.deepEqual(tumuSonra, { tuzla: tumuOnce.tuzla, marina: tumuOnce.marina });
    // Tek şube seçiliyken silinen şubenin kendi okuması tek eşitlik (kayıtlar durur)
    const [kendi] = await db.select({ n: count() }).from(s.cashReports).where(scope.paraBranchWhere(s.cashReports.branchId, "bodrum", []));
    assert.equal(Number(kendi.n), 2, "kayıtları duruyor");

    // Silinenler'deki şube düzenlenmez; kimliği ve adı yeni şubeye verilmez
    assert.deepEqual(await branches.updateBranch({ id: "bodrum", active: true }), { ok: false, error: "Bodrum Silinenler'de: önce geri alın" });
    assert.deepEqual(await branches.createBranch({ ...bodrum, name: "Başka" }), { ok: false, error: SILINENLERDE_CAKISMA("kimlik") });
    assert.deepEqual(await branches.createBranch({ ...bodrum, id: "bodrum-yeni", name: "bodrum" }), { ok: false, error: SILINENLERDE_CAKISMA("ad") });
    assert.deepEqual(await branches.deleteBranch({ id: "bodrum" }), { ok: false, error: "Bodrum zaten Silinenler'de" });

    // Dışa aktarma: satırlar gelir, sırlar yok. Kişisel hatırlatıcının asistan kaydı (notuyla) ve onu taşıyan plan da
    // girmez: kişinindir, şubenin değil
    const isle = { userId: ids.ana, branch: "bodrum", status: "done" as const, expiresAt: new Date(Date.now() + 86_400_000) };
    const kart = (yazi: string) => ({ input: { not: yazi }, preview: { card: { title: yazi }, args: {}, before: { note: yazi } } });
    const planYaz = async (tool: string, yazi: string, planId?: string) => (await db.insert(s.assistantOps).values({ ...isle, tool, planId, ...kart(yazi) }).returning({ id: s.assistantOps.id }))[0].id;
    await planYaz("zayi_ikram_ekle", "bardak kırıldı");
    await planYaz("hatirlaticim_ertele", "kisisel-not-1");
    await planYaz("hatirlaticim_kaydet", "kisisel-not-3", await planYaz("cok_adimli_plan", "kisisel-not-2"));
    await planYaz("zayi_ikram_ekle", "süt döküldü", await planYaz("cok_adimli_plan", "iki zayi"));
    let metin = "";
    for await (const parca of aktar.subeKayitlariParcalari(db, "bodrum")) metin += parca;
    const dosya = JSON.parse(metin);
    assert.equal(dosya.surum, 1);
    assert.equal(dosya.sube.id, "bodrum");
    assert.equal(dosya.tablolar.cash_reports.length, 2);
    assert.equal(dosya.tablolar.users.length, 1);
    assert.equal(dosya.tablolar.users[0].password_hash, undefined);
    assert.equal(dosya.tablolar.asilpos_installs[0].token_hash, undefined);
    assert.ok(dosya.tablolar.branch_settings.length >= 1 && dosya.tablolar.branch_settings.every((r: Record<string, unknown>) => !("secrets" in r)));
    assert.equal(dosya.tablolar.branches, undefined, "şube satırı 'sube' alanında");
    assert.deepEqual(dosya.tablolar.assistant_ops.map((r: { input: { not: string } }) => r.input.not).sort(), ["bardak kırıldı", "iki zayi", "süt döküldü"]);
    assert.equal(dosya.satirSayilari.assistant_ops, 3);
    assert.doesNotMatch(metin, /kisisel-not/);
    for (const sir of [BODRUM_KEY, "gizli-parola-ozeti", "bekleyen-kod-ozeti", "muhurlu-kod"]) assert.ok(!metin.includes(sir), `dosyada sır: ${sir}`);
    assert.ok(dosya.tablolar.cash_reports.every((r: { branch_id: string }) => r.branch_id === "bodrum"), "başka şubenin raporu yok");

    // Geri alma: aynı adda şube varken reddedilir; geri alınan şube kapalı
    await db.insert(s.branches).values({ id: "bodrum2", name: "BODRUM", kind: "fiziksel", posSource: "asilpos", sortOrder: 9 });
    assert.deepEqual(await branches.restoreBranch({ id: "bodrum" }), { ok: false, error: "“BODRUM” adında başka bir şube var: önce onu yeniden adlandırın" });
    await db.delete(s.branches).where(eq(s.branches.id, "bodrum2"));
    assert.equal((await branches.restoreBranch({ id: "bodrum" })).ok, true);
    const geri = await branchRow("bodrum");
    assert.deepEqual([geri.deletedAt, geri.deletedBy, geri.active], [null, null, false]);
    assert.equal((await lastLog()).action, "Şube Silinenler'den geri alındı");
    assert.deepEqual(await branches.restoreBranch({ id: "bodrum" }), { ok: false, error: "Bodrum Silinenler'de değil" });
    // Geri alınınca "Tümü" bugünkü gibi (koşul yok) ve kapalı şubenin kasası yine geçer
    assert.equal(scope.paraBranchWhere(s.cashReports.branchId, ALL_BRANCHES, await kutuk.listBranches(db)), undefined);
    assert.deepEqual(await tumuKasaRaporlari(), tumuOnce);
    assert.equal(await kasaSubesi(BODRUM_KEY), "bodrum");
    // Veritabanının denetimi: Silinenler'deki şube açık olamaz
    await assert.rejects(db.update(s.branches).set({ deletedAt: new Date(), active: true }).where(eq(s.branches.id, "bodrum")));
  });

  /** Yeni şube açar (kasa sayımıyla kaydı olur) ve kapatır: Silinenler'e taşınmaya hazır */
  const kapaliSube = async (id: string, name: string) => {
    const c = await branches.createBranch({ id, name, kind: "fiziksel", posSource: "asilpos", openedOn: "2026-09-01" });
    assert.ok(c.ok, JSON.stringify(c));
    assert.equal((await branches.updateBranch({ id, active: false })).ok, true);
  };
  const tek = async <T>(q: SQL) => ((await db.execute(q)) as unknown as T[])[0];

  test("kapanmış ayda para kaydı olan şube Silinenler'e taşınmaz ve geri alınmaz; sağlama değişmez", async () => {
    const donem = await import("../src/server/closed-period");
    const kapat = async (...aylar: string[]) => {
      const months: Record<string, { at: string; by: string; check: Awaited<ReturnType<typeof donem.periodCheckOf>> }> = {};
      for (const ay of aylar) months[ay] = { at: new Date().toISOString(), by: "Asıl", check: await donem.periodCheckOf(db, ay, { months: {} }) };
      await donem.saveClosedPeriods(db, { months });
      return months;
    };
    await konsol();
    await kapaliSube("ayvalik", "Ayvalık");
    const { id: kat } = await tek<{ id: number }>(sql`insert into expense_categories (name) values ('Kapalı ay testi') returning id`);
    await db.execute(sql`insert into expense_entries (date, category_id, amount, branch_id) values ('2026-10-05', ${kat}, 100, 'ayvalik'), ('2026-10-06', ${kat}, 50, 'tuzla'), ('2026-11-03', ${kat}, 30, 'ayvalik')`);
    const muhur = await kapat("2026-10");
    assert.equal(muhur["2026-10"].check.expenseTotal, 150);
    const ret = { ok: false, error: KAPALI_AY_ENGELI(["2026-10"]) };
    assert.match(ret.error, /Ekim 2026/);
    // Ekran daha ilk adımda söyler (indirmeden ve adı yazmadan önce); taşıma da reddeder, hiçbir şey yazılmaz
    assert.deepEqual(await branches.deleteBranch({ id: "ayvalik" }), ret);
    assert.deepEqual(await branches.moveBranchToTrash({ id: "ayvalik", confirmName: "Ayvalık" }), ret);
    assert.equal((await branchRow("ayvalik")).deletedAt, null);
    assert.deepEqual(await donem.periodCheckOf(db, "2026-10", await donem.loadClosedPeriods(db)), muhur["2026-10"].check, "sağlama kapanıştaki gibi");
    // İki ay da kapalıysa ikisi de yazılır
    await kapat("2026-10", "2026-11");
    assert.deepEqual(await branches.moveBranchToTrash({ id: "ayvalik", confirmName: "Ayvalık" }), { ok: false, error: KAPALI_AY_ENGELI(["2026-10", "2026-11"]) });
    // Aylar açılınca taşınır; şube Silinenler'deyken kapanan ay onsuz mühürlenir, geri alma o ayı bozmaz
    await donem.saveClosedPeriods(db, { months: {} });
    assert.equal((await branches.moveBranchToTrash({ id: "ayvalik", confirmName: "Ayvalık" })).ok, true);
    const silinmisken = await kapat("2026-10");
    assert.equal(silinmisken["2026-10"].check.expenseTotal, 50);
    assert.deepEqual(await branches.restoreBranch({ id: "ayvalik" }), { ok: false, error: KAPALI_AY_ENGELI(["2026-10"], "geri-alma") });
    assert.ok((await branchRow("ayvalik")).deletedAt);
    await donem.saveClosedPeriods(db, { months: {} });
    assert.equal((await branches.restoreBranch({ id: "ayvalik" })).ok, true);
    assert.deepEqual(await branches.updateBranch({ id: "ayvalik", active: true }).then((r) => r.ok), true);
  });

  test("kapalı ay taraması: her para tablosu, süren sabit gider ve maaş; para olmayan kayıt sayılmaz", async () => {
    const kapali = await import("../src/server/sube-kapali-ay");
    await konsol();
    await kapaliSube("ayas", "Ayaş");
    const aylar = ["2026-09", "2026-10"];
    const oku = () => kapali.subeninKapaliAylari(db, "ayas", aylar);
    // Listedeki her tablo ve sütun veritabanında (sorgu koşar); boş şube ve kapalı ay yokken boş
    assert.deepEqual(await oku(), []);
    assert.deepEqual(await kapali.subeninKapaliAylari(db, "tuzla", []), []);
    const { id: kat } = await tek<{ id: number }>(sql`insert into expense_categories (name) values ('Ayaş testi') returning id`);
    const durumlar: { ad: string; kur: SQL; tablo: string; beklenen: string[] }[] = [
      { ad: "kasa raporu", tablo: "cash_reports", kur: sql`insert into cash_reports (date, branch_id, submitted_by_name) values ('2026-10-31', 'ayas', 'Kasa')`, beklenen: ["2026-10"] },
      { ad: "ay satırı", tablo: "months", kur: sql`insert into months (month, branch_id) values ('2026-09', 'ayas')`, beklenen: ["2026-09"] },
      { ad: "açık aydaki rapor", tablo: "cash_reports", kur: sql`insert into cash_reports (date, branch_id, submitted_by_name) values ('2026-11-01', 'ayas', 'Kasa')`, beklenen: [] },
      { ad: "kapalı aya alınan harcama", tablo: "expense_entries", kur: sql`insert into expense_entries (date, category_id, amount, branch_id, period_date) values ('2026-11-02', ${kat}, 5, 'ayas', '2026-10-31')`, beklenen: ["2026-10"] },
      { ad: "süren maaş", tablo: "staff", kur: sql`insert into staff (name, branch_id, net_salary, start_month) values ('Ayaş barista', 'ayas', 30000, '2026-10')`, beklenen: ["2026-10"] },
      { ad: "biten maaş", tablo: "staff", kur: sql`insert into staff (name, branch_id, net_salary, start_month, end_month) values ('Ayaş barista', 'ayas', 30000, '2026-06', '2026-08')`, beklenen: [] },
      { ad: "ücretsiz kart", tablo: "staff", kur: sql`insert into staff (name, branch_id, start_month) values ('Ayaş barista', 'ayas', '2026-06')`, beklenen: [] },
      { ad: "süren sabit gider", tablo: "fixed_expenses", kur: sql`insert into fixed_expenses (name, section, branch_id, amount) values ('Ayaş kira', 'kira', 'ayas', 900)`, beklenen: ["2026-09", "2026-10"] },
      { ad: "özel gün", tablo: "special_days", kur: sql`insert into special_days (date_from, date_to, kind, title, created_by_name, branch_id) values ('2026-10-01', '2026-10-01', 'kampanya', 'K', 'Asıl', 'ayas')`, beklenen: [] },
    ];
    for (const d of durumlar) {
      await db.execute(d.kur);
      assert.deepEqual(await oku(), d.beklenen, d.ad);
      await db.execute(sql`delete from ${sql.identifier(d.tablo)} where branch_id = 'ayas'`);
    }
    // Kilit: şube ve gün/ay sütunu taşıyan her tablo ya taranır ya da gerekçesiyle dışarıda
    const gunlu = (await db.execute(sql`
      select distinct a.table_name as tablo from information_schema.columns a join information_schema.columns b using (table_schema, table_name)
      join information_schema.tables t using (table_schema, table_name)
      where a.table_schema = 'public' and t.table_type = 'BASE TABLE' and a.column_name = 'branch_id' and b.column_name in ('date', 'day', 'month', 'from_month', 'start_month', 'date_from', 'due_date')`)) as unknown as { tablo: string }[];
    const bilinen = new Set([...kapali.KAPALI_AY_TABLOLARI.map((x) => x.tablo), ...kapali.KAPALI_AY_SUREN.map((x) => x.tablo), ...Object.keys(kapali.KAPALI_AY_DISI)]);
    assert.deepEqual(gunlu.map((x) => x.tablo).filter((x) => !bilinen.has(x)).sort(), [], "gün taşıyan şube tablosu kapalı ay taramasında sınıflanmamış (src/server/sube-kapali-ay.ts)");
  });

  test("kapalı ay taraması: elle yazılmış gider hücresi, kira stopajı, yemek kartı; tutar o ay geçerli sürümden", async () => {
    const kapali = await import("../src/server/sube-kapali-ay");
    await konsol();
    await kapaliSube("assos", "Assos");
    const oku = () => kapali.subeninKapaliAylari(db, "assos", ["2026-09", "2026-10"]);
    const kalem = async (ek: { tutar?: number; resmi?: number; evSahibi?: string; bolum?: string } = {}) =>
      (await tek<{ id: number }>(sql`insert into fixed_expenses (name, section, branch_id, amount, official_amount, landlord_type) values ('Assos kalemi', ${ek.bolum ?? "faturalar"}, 'assos', ${ek.tutar ?? 0}, ${ek.resmi ?? null}, ${ek.evSahibi ?? null}) returning id`)).id;
    const temizle = () => db.execute(sql`with a as (delete from fixed_expenses where branch_id = 'assos') delete from staff where branch_id = 'assos'`);
    // Tutarı 0 olan kalemin elle yazılmış hücresi o ayın gideri (pnl_entries şube taşımaz, kaleme adıyla bağlı)
    const bos = await kalem();
    assert.deepEqual(await oku(), []);
    await db.execute(sql`insert into pnl_entries (month, row_key, amount) values ('2026-10', ${`fixed:${bos}`}, 12000), ('2026-09', ${`stopaj:${bos}`}, 900), ('2026-09', 'manual:su', 50)`);
    assert.deepEqual(await oku(), ["2026-09", "2026-10"]);
    await db.execute(sql`delete from pnl_entries where row_key = ${`stopaj:${bos}`}`);
    assert.deepEqual(await oku(), ["2026-10"]);
    await db.execute(sql`delete from pnl_entries where row_key in (${`fixed:${bos}`}, 'manual:su')`);
    await temizle();
    // Yalnız resmi kirası yazılı kalemin stopajı; ev sahibi şirketse stopaj yok
    await kalem({ resmi: 10000, bolum: "kira" });
    assert.deepEqual(await oku(), ["2026-09", "2026-10"]);
    await temizle();
    await kalem({ resmi: 10000, evSahibi: "sirket", bolum: "kira" });
    assert.deepEqual(await oku(), []);
    await temizle();
    // Maaşı yazılmamış kişinin yemek kartı da maliyet
    await db.execute(sql`insert into staff (name, branch_id, meal_card, start_month) values ('Assos barista', 'assos', true, '2026-10')`);
    assert.deepEqual(await oku(), ["2026-10"]);
    await temizle();
    // O ay geçerli tutar sayılır: eski sürümü dolu, Ekim'de 0'a inen kalem yalnız Eylül'de; tabanı dolu ama baştan 0 sürümlü kalem hiç
    const inen = await kalem();
    await db.execute(sql`insert into fixed_expense_versions (fixed_expense_id, from_month, amount) values (${inen}, '2026-01', 700), (${inen}, '2026-10', 0)`);
    assert.deepEqual(await oku(), ["2026-09"]);
    await temizle();
    const sifir = await kalem({ tutar: 700 });
    await db.execute(sql`insert into fixed_expense_versions (fixed_expense_id, from_month, amount) values (${sifir}, '2026-01', 0)`);
    assert.deepEqual(await oku(), []);
    await temizle();
  });
  test("yabancı para birimli şube zaten 'Tümü'nün dışında: kapanmış ayda kaydı olsa da taşınır ve geri alınır", async () => {
    const donem = await import("../src/server/closed-period");
    await konsol();
    await kapaliSube("nairobi", "Nairobi");
    await db.execute(sql`update branches set currency = 'KES' where id = 'nairobi'`);
    const { id: kat } = await tek<{ id: number }>(sql`insert into expense_categories (name) values ('Nairobi testi') returning id`);
    await db.execute(sql`insert into expense_entries (date, category_id, amount, branch_id) values ('2026-10-07', ${kat}, 5000, 'nairobi')`);
    await scope.kutukDegisti();
    const once = await donem.periodCheckOf(db, "2026-10", { months: {} });
    await donem.saveClosedPeriods(db, { months: { "2026-10": { at: new Date().toISOString(), by: "Asıl", check: once } } });
    assert.deepEqual(await branches.deleteBranch({ id: "nairobi" }).then((r) => r.ok && r.data.silindi), false);
    assert.deepEqual(await branches.moveBranchToTrash({ id: "nairobi", confirmName: "Nairobi" }).then((r) => r.ok), true);
    assert.deepEqual(await donem.periodCheckOf(db, "2026-10", { months: {} }), once, "kapanmış ayın sağlaması aynı");
    assert.equal((await branches.restoreBranch({ id: "nairobi" })).ok, true);
    assert.deepEqual(await donem.periodCheckOf(db, "2026-10", { months: {} }), once);
    await donem.saveClosedPeriods(db, { months: {} });
  });
  /** Bir işlem kilitte bekleyene dek (en çok 5 sn) durur; bekleyen görüldü mü */
  const kilitteBekler = async () => {
    for (let i = 0; i < 100; i++) {
      const [r] = await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`;
      if (r.n) return true;
      await new Promise((x) => setTimeout(x, 50));
    }
    return false;
  };
  // Başka bağlantı şubeye kayıt yazıyor (şube satırını paylaşımlı tutar) ve eylem başladıktan sonra bitiriyor
  const araya = async <T>(yaz: (tx: postgres.TransactionSql) => Promise<unknown>, eylem: () => Promise<T>): Promise<T> => {
    const yan = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    let is!: Promise<T>;
    await yan.begin(async (tx) => {
      await yaz(tx);
      is = eylem();
      await kilitteBekler();
    });
    await yan.end();
    return is;
  };
  test("silme ve taşıma kilidin altında yeniden sorar: arada gelen kayıt ve ayar bağı", async () => {
    await konsol();
    await kapaliSube("arada", "Arada");
    const sil = await araya((tx) => tx`insert into cash_counts (date, branch_id, amount, user_name) values ('2026-12-10', 'arada', 10, 'Araya giren')`, () => branches.deleteBranch({ id: "arada" }));
    assert.deepEqual(sil, { ok: true, data: { id: "arada", silindi: false, tasimaGerekir: true, kayit: 1 } });
    assert.ok(await branchRow("arada"), "kaydı olan şube silinmedi");
    const tasi = await araya((tx) => tx`insert into branch_settings (branch_id, grp, same_as) values ('marina', 'calisma-saatleri', 'arada') on conflict (branch_id, grp) do update set same_as = 'arada'`, () => branches.moveBranchToTrash({ id: "arada", confirmName: "Arada" }));
    assert.equal(tasi.ok, false, "başka şubenin kullandığı şube taşınmaz");
    assert.match(tasi.ok ? "" : tasi.error, /Arada/);
    assert.equal((await branchRow("arada")).deletedAt, null);
    await db.execute(sql`delete from branch_settings where same_as = 'arada'`);
  });
  test("para kaydıyla yarış (paraKaydiKilidi): önce yazan kaydı taşıma görür; taşıma beklerken dönem kilidini tutmaz, ay kapanışı onu beklemez", async () => {
    const { paraKaydiKilidi } = await import("../src/server/para");
    const donem = await import("../src/server/closed-period");
    await konsol();
    await kapaliSube("yaris", "Yarış");
    // Yazan işlem şube satırını para kaydının kilidiyle tutar, dönemi sonra ister; taşıma beklerken ay kapanışı araya girer
    let tasima!: ReturnType<typeof branches.moveBranchToTrash>;
    await db.transaction(async (tx) => {
      await paraKaydiKilidi(tx, "TRY", "yaris");
      tasima = branches.moveBranchToTrash({ id: "yaris", confirmName: "Yarış" });
      assert.ok(await kilitteBekler(), "taşıma şube satırında bekler");
      const [{ n: donemKilidi }] = await admin`
        select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database where d.datname = ${DB_NAME} and l.locktype = 'advisory'`;
      assert.equal(donemKilidi, 0, "satırı beklerken dönem kilidi tutulmaz (önce şube satırı, sonra dönem)");
      await db.transaction(async (k) => donem.lockClosedPeriodsForChange(k));
      await donem.assertMonthOpen(tx, "2026-12");
      await tx.execute(sql`insert into invoices (date, supplier, category, branch_id) values ('2026-12-11', 'Yarış Toptan', 'Hammadde', 'yaris')`);
    });
    assert.deepEqual(await tasima, { ok: false, error: FATURA_ENGELI.sube(1) }, "taşıma az önce yazılan faturayı gördü");
    assert.equal((await branchRow("yaris")).deletedAt, null);
    // Taşıma önce bitmişse bekleyen kayıt Silinenler'deki şubeye yazılır: kaybolmaz, "Tümü"ye girmez
    await db.execute(sql`delete from invoices where branch_id = 'yaris'`);
    const { id: kat } = await tek<{ id: number }>(sql`insert into expense_categories (name) values ('Yarış testi') returning id`);
    let kayit!: Promise<unknown>;
    await db.transaction(async (tx) => {
      await tx.execute(sql`select id from branches where id = 'yaris' for update`);
      kayit = db.transaction(async (k) => {
        await paraKaydiKilidi(k, "TRY", "yaris");
        await k.execute(sql`insert into expense_entries (date, category_id, amount, branch_id) values ('2026-12-11', ${kat}, 40, 'yaris')`);
      });
      assert.ok(await kilitteBekler(), "kayıt şube satırında bekler");
      await tx.execute(sql`update branches set deleted_at = now() where id = 'yaris'`);
    });
    await kayit;
    await scope.kutukDegisti();
    const w = scope.paraBranchWhere(s.expenseEntries.branchId, ALL_BRANCHES, await kutuk.listBranches(db));
    assert.equal((await db.select({ id: s.expenseEntries.id }).from(s.expenseEntries).where(and(eq(s.expenseEntries.categoryId, kat), w))).length, 0, "'Tümü'de yok");
    assert.equal((await db.select({ id: s.expenseEntries.id }).from(s.expenseEntries).where(eq(s.expenseEntries.categoryId, kat))).length, 1, "kayıt duruyor");
  });
  test("faturası olan şube Silinenler'e taşınmaz (kendi faturası ya da Paraşüt hesabından gelen)", async () => {
    await konsol();
    await kapaliSube("urla", "Urla");
    await db.execute(sql`insert into cash_counts (date, branch_id, amount, user_name) values ('2026-12-01', 'urla', 10, 'Kasa')`);
    await db.execute(sql`insert into invoices (date, supplier, category, branch_id) values ('2026-12-01', 'Urla Toptan', 'Hammadde', 'urla'), ('2026-12-01', 'Tuzla Toptan', 'Hammadde', 'tuzla')`);
    const kendi = { ok: false, error: FATURA_ENGELI.sube(1) };
    assert.deepEqual(await branches.deleteBranch({ id: "urla" }), kendi);
    assert.deepEqual(await branches.moveBranchToTrash({ id: "urla", confirmName: "Urla" }), kendi);
    await db.execute(sql`update invoices set branch_id = 'tuzla', parasut_account = 'urla' where branch_id = 'urla'`);
    assert.deepEqual(await branches.moveBranchToTrash({ id: "urla", confirmName: "Urla" }), { ok: false, error: FATURA_ENGELI.parasut(1) });
    assert.equal((await branchRow("urla")).deletedAt, null);
    await db.execute(sql`update invoices set parasut_account = null where parasut_account = 'urla'`);
    assert.equal((await branches.moveBranchToTrash({ id: "urla", confirmName: "Urla" })).ok, true);
    await db.execute(sql`delete from invoices where supplier in ('Urla Toptan', 'Tuzla Toptan')`);
  });

  test("Silinenler'deki şubenin ödemeleri 'Tümü'nün listesinde (zil, sabah özeti, ödemeler) yok; öbürleri aynı", async () => {
    const ozet = await import("../src/server/notify/digest");
    await konsol();
    await kapaliSube("foca", "Foça");
    await db.execute(sql`insert into reminders (title, due_date, anchor_date, branch_id, amount) values ('Foça kira', '2026-12-18', '2026-12-18', 'foca', 10), ('Tuzla kira', '2026-12-18', '2026-12-18', 'tuzla', 20), ('Muhasebe', '2026-12-18', '2026-12-18', null, 30)`);
    const oku = async () => {
      const u = await ozet.loadUpcoming("2026-12-17");
      return { liste: u.items.map((i) => i.title).sort(), kayit: u.reminders.map((r) => r.title).sort() };
    };
    const once = await oku();
    assert.deepEqual(once, { liste: ["Foça kira · Foça", "Muhasebe", "Tuzla kira · Tuzla"], kayit: ["Foça kira", "Muhasebe", "Tuzla kira"] });
    assert.equal((await branches.moveBranchToTrash({ id: "foca", confirmName: "Foça" })).ok, true);
    assert.deepEqual(await oku(), { liste: ["Muhasebe", "Tuzla kira · Tuzla"], kayit: ["Muhasebe", "Tuzla kira"] });
    assert.equal((await branches.restoreBranch({ id: "foca" })).ok, true);
    assert.deepEqual(await oku(), once);
  });

  test("Silinenler'deki şubenin bekleyen personel istekleri Onaylar'da, zilde, sabah özetinde ve telefon bildiriminde yok, karara bağlanmaz; geri alınınca döner; Tuzla ve Marina'nınki aynı", async () => {
    const cr = await import("../src/server/data/cash-requests");
    const cd = await import("../src/server/closed-days");
    const co = await import("../src/server/data/cash-out-requests");
    const wr = await import("../src/server/data/waste-requests");
    const br = await import("../src/server/staff-requests/branch");
    const dg = await import("../src/server/staff-requests/digest");
    const push = await import("../src/server/staff-requests/push");
    const cdr = await import("../src/server/closed-day-requests");
    const wc = await import("../src/server/waste/core");
    const kr = await import("../src/server/cash/requests");
    const kc = await import("../src/server/cash-outs/requests");
    const { createModel } = await import("../src/lib/calc/engine");
    const dataset = await import("../src/server/data/dataset");
    await konsol();
    await kapaliSube("gokceada", "Gökçeada");
    const now = new Date("2026-12-18T09:00:00Z");
    // Fotoğraf kaldırma isteğinin şubesi raporundan okunur
    const { id: gRapor } = await tek<{ id: number }>(sql`insert into cash_reports (date, branch_id, submitted_by_name) values ('2026-12-16', 'gokceada', 'Kasa') returning id`);
    const istek = async (kind: string, subject: string, day: string, title: string, payload: Record<string, unknown>) =>
      (await tek<{ id: number }>(sql`insert into staff_requests (kind, subject, day, title, payload, requested_by_name) values (${kind}, ${subject}, ${day}, ${title}, ${JSON.stringify(payload)}::jsonb, 'Personel') returning id`)).id;
    const kapali = (b: string, ad: string) => istek("kapali-gun", `gun:2026-12-16:${b}`, "2026-12-16", `${ad} 16 Aralık kapalı`, { date: "2026-12-16", reason: null, branchId: b });
    const zayi = (b: string, ad: string) =>
      istek("zayi-gec", `zayi-yeni:${b}`, "2026-12-16", `${ad} geç zayi`, { date: "2026-12-16", kind: "zayi", productId: null, ingredientId: null, name: "Süt", unit: "lt", factor: 1, qty: 1, reason: null, note: null, branchId: b });
    const cikan = (b: string, ad: string) => istek("kasa-cikan", `cikan-yeni:${b}`, "2026-12-16", `${ad} kasadan çıkan`, { op: "ekle", cashOutId: null, branchId: b });
    const silme = (b: string, ad: string, reportId: number) => istek("kasa-silme", `gun:2026-12-16:${b}`, "2026-12-16", `${ad} 16 Aralık raporu silinsin`, { date: "2026-12-16", reportId });
    const ist = {
      tuzla: [await kapali("tuzla", "Tuzla"), await zayi("tuzla", "Tuzla"), await cikan("tuzla", "Tuzla"), await silme("tuzla", "Tuzla", 999_001)],
      marina: [await kapali("marina", "Marina"), await zayi("marina", "Marina"), await cikan("marina", "Marina"), await silme("marina", "Marina", 999_002)],
      gokceada: [
        await kapali("gokceada", "Gökçeada"),
        await zayi("gokceada", "Gökçeada"),
        await cikan("gokceada", "Gökçeada"),
        await silme("gokceada", "Gökçeada", gRapor),
        await istek("foto-kaldir", `foto:${gRapor}`, "2026-12-16", "Gökçeada fotoğraf kaldırma", { photoId: 1, photoKind: "kasa-z", reportId: gRapor, day: "2026-12-16" }),
      ],
    };
    const [kapaliA, zayiA, cikanA, silmeA, fotoA] = ist.gokceada;
    // Kuyruklar: kartlar (kimlik ve içerik), zil satırları, Bugün'ün sayısı, öbür şubelerdeki istek, sabah özeti
    const oku = async () => {
      const kartlar = (await cr.loadCashRequestQueue(now)).filter((c) => c.kind === "kapali-gun");
      const zil = await cd.pendingClosedRows();
      const cikanZil = await co.cashOutBellRow(now);
      const zayiZil = await wr.pendingWasteSummary();
      const tur = Object.fromEntries((await br.pendingByKindInScope(db, ALL_BRANCHES, now)).map((x) => [x.kind, x.count]));
      const ozet = JSON.stringify(await dg.loadApprovalsDigest(now.toISOString().slice(0, 10), now));
      // Kasa zilinin satırları (düzeltme, silme, geç rapor) ve Zayi ve ikram kuyruğunun kartları
      const kasaZil = await cr.pendingCashBellRows();
      const zayiKartlar = await wr.loadWasteRequestQueue(async (b) => createModel(await dataset.loadDataset({ scope: b })), now);
      return { kartlar, zil, cikanZil, zayiZil, tur, disarida: await br.pendingOutOfScope(db, "tuzla", now), ozet, kasaZil, zayiKartlar };
    };
    const once = await oku();
    assert.deepEqual(once.kartlar.map((c) => c.id).sort(), [ist.tuzla[0], ist.marina[0], kapaliA].sort());
    assert.deepEqual(once.tur, { "kapali-gun": 3, "zayi-gec": 3, "kasa-cikan": 3, "kasa-silme": 3, "foto-kaldir": 1 });
    assert.equal(once.cikanZil?.count, 4, "kasadan çıkan ve fotoğraf kaldırma");
    assert.equal(once.zayiZil.count, 3);
    assert.equal(once.disarida, 9, "Marina ve Gökçeada");
    assert.deepEqual(once.kasaZil.map((r) => r.id).sort(), [ist.tuzla[3], ist.marina[3], silmeA].sort());
    assert.deepEqual(once.zayiKartlar.map((c) => c.id).sort(), [ist.tuzla[1], ist.marina[1], zayiA].sort());
    assert.match(once.ozet, /Gökçeada 16 Aralık kapalı/);
    assert.notEqual(await push.sendRequestPush(db, kapaliA), null, "bildirim gider");
    // Silinen yokken küme boş ve satırlar aynen döner (Tuzla ve Marina'nın kuyrukları bugünküyle aynı)
    assert.equal((await br.silinenSubeIstekleri(db)).size, 0);

    assert.equal((await branches.moveBranchToTrash({ id: "gokceada", confirmName: "Gökçeada" })).ok, true);
    assert.deepEqual([...(await br.silinenSubeIstekleri(db))].sort(), [...ist.gokceada].sort());
    const sonra = await oku();
    const tuzlaMarina = <T extends { id: number }>(xs: T[]) => xs.filter((x) => !ist.gokceada.includes(x.id));
    assert.deepEqual(sonra.kartlar, tuzlaMarina(once.kartlar), "Tuzla ve Marina'nın kartları bayt bayt aynı, Gökçeada'ınki yok");
    assert.deepEqual(sonra.zil, tuzlaMarina(once.zil));
    assert.equal(sonra.cikanZil?.count, 2);
    assert.ok(!sonra.cikanZil?.text.includes("Gökçeada"));
    assert.equal(sonra.zayiZil.count, 2);
    assert.deepEqual(sonra.tur, { "kapali-gun": 2, "zayi-gec": 2, "kasa-cikan": 2, "kasa-silme": 2 });
    assert.equal(sonra.disarida, 4, "yalnız Marina");
    assert.deepEqual(sonra.kasaZil, tuzlaMarina(once.kasaZil), "kasa zilinde Tuzla ve Marina'nın satırları aynı, Gökçeada'nınki yok");
    assert.deepEqual(sonra.zayiKartlar, tuzlaMarina(once.zayiKartlar), "Zayi ve ikram'da Tuzla ve Marina'nın kartları aynı, Gökçeada'nınki yok");
    assert.doesNotMatch(sonra.ozet, /Gökçeada/);
    assert.match(sonra.ozet, /Tuzla 16 Aralık kapalı/);
    assert.equal(await push.sendRequestPush(db, kapaliA), null, "Silinenler'deki şubenin isteği bildirilmez");
    // Karar sunucuda reddedilir: onay da ret de; istek bekler
    const yonetici = { id: ids.ana, name: "Asıl", role: "admin" as const };
    await assert.rejects(cdr.reviewClosedDayCore(db, yonetici, { id: kapaliA, seenVersion: 1, decision: "reject", note: null }, now), { message: br.SILINEN_SUBE_ISTEGI });
    await assert.rejects(cdr.reviewClosedDayCore(db, yonetici, { id: kapaliA, seenVersion: 1, decision: "approve", note: null }, now), { message: br.SILINEN_SUBE_ISTEGI });
    await assert.rejects(wc.reviewWasteRequestCore(db, yonetici, { id: zayiA, seenVersion: 1, decision: "reject", note: null }, now), { message: br.SILINEN_SUBE_ISTEGI });
    await assert.rejects(wc.reviewWasteRequestCore(db, yonetici, { id: zayiA, seenVersion: 1, decision: "approve", note: null }, now), { message: br.SILINEN_SUBE_ISTEGI });
    for (const decision of ["approve", "reject"] as const) {
      await assert.rejects(kc.reviewCashOutRequestCore(db, yonetici, { id: cikanA, seenVersion: 1, decision, note: null }, now), { message: br.SILINEN_SUBE_ISTEGI }, `kasadan çıkan: ${decision}`);
      await assert.rejects(kr.reviewCashRequestCore(db, yonetici, { id: silmeA, seenVersion: 1, seenRevision: 1, decision, note: null }, now), { message: br.SILINEN_SUBE_ISTEGI }, `kasa silme: ${decision}`);
      await assert.rejects(kc.reviewPhotoRemovalCore(db, yonetici, { id: fotoA, seenVersion: 1, decision, note: null }, now), { message: br.SILINEN_SUBE_ISTEGI }, `fotoğraf kaldırma: ${decision}`);
    }
    const durum = async (id: number) => (await db.select({ st: s.staffRequests.status }).from(s.staffRequests).where(eq(s.staffRequests.id, id)))[0].st;
    assert.deepEqual(await Promise.all(ist.gokceada.map(durum)), ["pending", "pending", "pending", "pending", "pending"]);
    assert.equal(await tek<{ n: number }>(sql`select count(*)::int as n from cash_outs where branch_id = 'gokceada'`).then((r) => r.n), 0, "silinen şubeye kasadan çıkan yazılmaz");
    assert.equal(await tek<{ n: number }>(sql`select count(*)::int as n from cash_reports where branch_id = 'gokceada'`).then((r) => r.n), 1, "raporu silinmez");
    // Tuzla'nın isteği karara bağlanır (kilit yalnız isteğin şubesinde)
    assert.equal((await wc.reviewWasteRequestCore(db, yonetici, { id: ist.tuzla[1], seenVersion: 1, decision: "reject", note: null }, now)).status, "rejected");

    // Geri alınınca Gökçeada'ın istekleri döner ve karara bağlanır
    assert.equal((await branches.restoreBranch({ id: "gokceada" })).ok, true);
    const geri = await oku();
    assert.deepEqual(geri.kartlar.map((c) => c.id).sort(), once.kartlar.map((c) => c.id).sort());
    assert.equal(geri.zayiZil.count, 2, "Tuzla'nınki karara bağlandı, Gökçeada'ınki döndü");
    assert.match(geri.ozet, /Gökçeada 16 Aralık kapalı/);
    assert.equal((await cdr.reviewClosedDayCore(db, yonetici, { id: kapaliA, seenVersion: 1, decision: "reject", note: null }, now)).status, "rejected");
    await db.execute(sql`delete from staff_requests where id in (${sql.join([...ist.tuzla, ...ist.marina, ...ist.gokceada].map((x) => sql`${x}`), sql`, `)})`);
    await db.execute(sql`delete from cash_reports where id = ${gRapor}`);
  });

  test("karar şube satırını kilitler (önce şube, sonra dönem): taşıma kararı bekler, karar taşımayı bekler ve silinmeyi görür", async () => {
    const br = await import("../src/server/staff-requests/branch");
    const wc = await import("../src/server/waste/core");
    await konsol();
    await kapaliSube("datca", "Datça");
    const { id } = await tek<{ id: number }>(
      sql`insert into staff_requests (kind, subject, day, title, payload, requested_by_name) values ('zayi-gec', 'zayi-yeni:datca', '2026-12-16', 'Datça geç zayi', ${JSON.stringify({ date: "2026-12-16", kind: "zayi", productId: null, ingredientId: null, name: "Süt", unit: "lt", factor: 1, qty: 1, reason: null, note: null, branchId: "datca" })}::jsonb, 'Personel') returning id`,
    );
    const yonetici = { id: ids.ana, name: "Asıl", role: "admin" as const };
    // Taşıma şube satırını tutarken karar bekler, sonra silinmeyi görür
    let karar!: Promise<unknown>;
    await db.transaction(async (tx) => {
      await tx.execute(sql`select id from branches where id = 'datca' for update`);
      karar = wc.reviewWasteRequestCore(db, yonetici, { id, seenVersion: 1, decision: "reject", note: null }).then(
        () => "karar verildi",
        (e: Error) => e.message,
      );
      assert.ok(await kilitteBekler(), "karar şube satırında bekler");
      await tx.execute(sql`update branches set deleted_at = now() where id = 'datca'`);
    });
    assert.equal(await karar, br.SILINEN_SUBE_ISTEGI);
    await db.execute(sql`update branches set deleted_at = null where id = 'datca'`);
    // Karar şube satırını tutarken taşıma bekler
    let tasima!: ReturnType<typeof branches.moveBranchToTrash>;
    await db.transaction(async (tx) => {
      await br.silinenSubeKarari(tx, id);
      tasima = branches.moveBranchToTrash({ id: "datca", confirmName: "Datça" });
      assert.ok(await kilitteBekler(), "taşıma kararın şube kilidinde bekler");
    });
    assert.equal((await tasima).ok, true);
    await db.execute(sql`delete from staff_requests where id = ${id}`);
  });

  test("dışa aktarma tek anlık görüntü: araya giren satır dosyada yok; sayılar sonda; belge yerine boyutu; kayıt dosya bitince", async () => {
    await konsol();
    const { id: fatura } = await tek<{ id: number }>(sql`insert into invoices (date, supplier, category, branch_id) values ('2026-12-01', 'Marina Toptan', 'Hammadde', 'marina') returning id`);
    await db.execute(sql`insert into invoice_documents (invoice_id, source, file_name, mime, size, data) values (${fatura}, 'upload', 'fatura.pdf', 'application/pdf', 5, '\\x0102030405'::bytea)`);
    await db.execute(sql`insert into stock_ledger_periods (branch_id, opening_count_month, starts_on, sealed_at, sealed_by) values ('marina', '2026-10', '2026-11-01', now(), 'Asıl')`);
    // Şubenin sabit giderine elle yazılmış Gelir-gider hücresi (şube sütunu yok, kaleme adıyla bağlı)
    const { id: kira } = await tek<{ id: number }>(sql`insert into fixed_expenses (name, section, branch_id, amount) values ('Marina kirası', 'kira', 'marina', 100) returning id`);
    await db.execute(sql`insert into pnl_entries (month, row_key, amount) values ('2026-12', ${`fixed:${kira}`}, 45000), ('2026-12', ${`stopaj:${kira}`}, 900), ('2026-12', 'manual:su', 5), ('2026-12', 'fixed:999999', 1)`);
    const [{ n: once }] = await db.select({ n: count() }).from(s.cashCounts).where(eq(s.cashCounts.branchId, "marina"));
    let bitti = 0;
    const okuyucu = aktar.subeKayitlariAkisi(db, "marina", new Date(), async () => void bitti++).getReader();
    const coz = new TextDecoder();
    let metin = coz.decode((await okuyucu.read()).value);
    assert.ok(metin.startsWith('{"surum":1'), metin.slice(0, 40));
    // İndirme sürerken kasa bir satır daha yazar: dosya başladığı andaki gibi
    await db.execute(sql`insert into cash_counts (date, branch_id, amount, user_name) values ('2026-12-09', 'marina', 10, 'Araya giren')`);
    assert.equal(bitti, 0, "dosya bitmeden kayıt yok");
    for (let r = await okuyucu.read(); !r.done; r = await okuyucu.read()) metin += coz.decode(r.value);
    assert.equal(bitti, 1);
    const dosya = JSON.parse(metin);
    assert.equal(dosya.tablolar.cash_counts.length, Number(once), "araya giren satır dosyada yok");
    assert.equal(dosya.tamam, true);
    for (const [tablo, satirlar] of Object.entries(dosya.tablolar as Record<string, unknown[]>)) assert.equal(dosya.satirSayilari[tablo], satirlar.length, tablo);
    const [belge] = dosya.tablolar.invoice_documents;
    assert.deepEqual([belge.data, belge.data_boyut], [undefined, 5], "belgenin dosyası değil boyutu");
    assert.equal(dosya.tablolar.stock_ledger_periods[0].sealed_by, "Asıl");
    assert.deepEqual(dosya.tablolar.pnl_entries.map((r: { row_key: string; amount: number }) => [r.row_key, r.amount]).sort(), [[`fixed:${kira}`, 45000], [`stopaj:${kira}`, 900]], "yalnız şubenin kaleminin hücreleri");
    assert.ok(dosya.tablolar.stock_ledger_periods[0].sealed_at);
    // Yarıda kesilen indirme: kayıt yazılmaz, bağlantı geri döner
    const yarim = aktar.subeKayitlariAkisi(db, "marina", new Date(), async () => void bitti++).getReader();
    await yarim.read();
    await yarim.cancel();
    await db.execute(sql`select 1`);
    assert.equal(bitti, 1, "yarıda kalan indirme kaydedilmez");
    await db.execute(sql`delete from invoices where id = ${fatura}`);
  });

  test("hiç kaydı olmayan şube bugünkü gibi hemen silinir", async () => {
    await konsol();
    assert.equal((await branches.createBranch({ id: "kas", name: "Kaş", kind: "fiziksel", posSource: "asilpos", openedOn: null })).ok, true);
    assert.deepEqual(await branches.deleteBranch({ id: "kas" }), { ok: true, data: { id: "kas", silindi: true } });
    assert.equal(await branchRow("kas"), undefined);
    assert.equal((await lastLog()).action, "Şube silindi");
  });

  test("dışa aktarma ucu: konsol oturumuyla dosya; oturumsuz ve başka siteden ret; işlem geçmişi", async () => {
    await konsol();
    const istek = (h: Record<string, string> = {}) => new NextRequest("https://yonetim.laffogato.net/yonetim/sube-kayitlari?id=marina", { headers: h });
    reqHeaders = new Headers();
    const res = await uc.GET(istek({ "sec-fetch-site": "same-origin" }));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-disposition") ?? "", /^attachment; filename="sube-marina-\d{4}-\d{2}-\d{2}\.json"$/);
    const dosya = JSON.parse(await res.text());
    assert.equal(dosya.sube.id, "marina");
    assert.ok(dosya.tablolar.cash_reports.every((r: { branch_id: string }) => r.branch_id === "marina"));
    assert.ok(!JSON.stringify(dosya).includes(MARINA_KEY), "kasa anahtarı dosyada yok");
    const log = await lastLog();
    assert.deepEqual([log.action, log.detail], ["Şube kayıtları indirildi", "Marina (marina)"]);
    assert.equal((await uc.GET(istek({ "sec-fetch-site": "cross-site" }))).status, 403);
    assert.equal((await uc.GET(new NextRequest("https://yonetim.laffogato.net/yonetim/sube-kayitlari?id=yok-boyle"))).status, 404);
    jar = new Jar();
    assert.equal((await uc.GET(istek())).status, 403, "oturumsuz");
  });

  test("dışa aktarmanın kapsamı: şubeye yabancı anahtar ya da şube sütunu taşıyan her tablo dosyada", async () => {
    const rows = await db.execute<{ tablo: string }>(sql`
      select distinct c.relname as tablo
      from pg_constraint k join pg_class c on c.oid = k.conrelid
      where k.contype = 'f' and k.confrelid = 'public.branches'::regclass
      union
      select distinct table_name from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and (c.column_name in ('branch_id', 'branch_ids', 'default_branch_id') )`);
    const dosyada = new Set(DISA_AKTARMA_TABLOLARI.map((t) => t.tablo));
    const eksik = rows.map((r) => r.tablo).filter((t) => !dosyada.has(t));
    assert.deepEqual(eksik, [], "dışa aktarmada olmayan şube tablosu (src/lib/sube-disa-aktarma.ts DISA_AKTARMA_TABLOLARI)");
  });
});
