// Şube tipi ve profili (KP-2, KP-3, KP-43, KP-44), gerçek Postgres'te:
// - göç 0127: var olan şubeler TR / TRY / kafe / tr / kendi; check kısıtları tanınmayan değeri reddeder;
// - Türkiye'de kafe şubesi sihirbazla (Yeni şube) ve kısa formla (Hızlı ekle) aynı kaydı üretir;
// - createBranch: alanları verilmeyen kafe şubesi bugünkü kayıtla aynı (yalnız yemek kartı, profil sütunları varsayılan);
//   Kenya perakende şubesi ülke, para birimi (ülkeden, istemciden alınmaz), iş türü, sektör, dil, özellikler (açıkça,
//   yemek kartı yok), sahiplik ve kimlikle (sube.kimlik, aynı işlemde) yazılır; kimliksiz, sektörsüz, tipte olmayan
//   özellikli, franchise'ı adsız şube açılmaz;
// - Özellikler: perakende şubede kafe kimliği, kafe şubesinde perakende kimliği yazılamaz;
// - profil: kurulum kodu ve bağlantı sorusu yanıtında yalnız varsayılan dışı şubede (Tuzla'da alan yok); kimlik kurulum
//   yanıtında da gider. Konsol hesabıyla bağlama (acilisBagla) tests/kasa-acilis-db.test.ts'te;
// - kilit: kasa kullanımdayken ülke ve iş türü değişmez; sektör, dil ve sahiplik değişir; başka yönetici profil
//   değiştiremez;
// - düzenleme: varsayılan dışı profilli (Kenya, perakende, franchise) şube online kanal olamaz; kapatma ile iş türü aynı
//   çağrıda gelirse özellikler yeni tipin dizisinden;
// - konsol: franchise şubenin sahibi Şube tipi kartında, şube listesinde değil;
// - profilin damgası (profile_changed_at): şube açılırken yazılmaz; dili İngilizce yapılıp Türkçeye dönen şubede kurulum
//   ve bağlantı yanıtı profili açık varsayılan değerlerle taşır (bağlama: tests/kasa-acilis-db.test.ts); hiç düzenlenmemiş
//   şubede alan yok; aynı değerle düzenleme ve Tuzla'nın özellik aç-kapası damga yazmaz;
// - para birimi kapısı (src/lib/sube-tipi.ts SUBE_ACILABILIR_PARA_BIRIMLERI; P9'dan beri TRY ve KES): Kenya şubesi
//   kapı açılmadan eylemle açılır. Mekanizma ileride eklenecek para birimi için sınanır: kapı daraltılınca (yalnız TRY;
//   tests/helpers/para-kapisi.ts, üretim kodunda kanca yok) Kenya şubesi açılmaz ve Türkiye şubesinin ülkesi Kenya
//   yapılmaz, hiçbir şey yazılmaz; var olan Kenya şubesinin ülkeye dokunmayan düzenlemesi geçer;
// - para birimi kilidi (KP-8): şubede para kaydı (kasa raporu, Kasadan çıkanlar, kira, elle aylık ciro, maaş, yatırım,
//   kasa sayımı, sürüm geçmişi, tutarlı mal girişi, P10c'den beri tutarlı ödeme hatırlatıcısı ve ömrü dolmamış içe
//   aktarma taslağı…) varken ülke ve para birimi değişmez; ülkeye dokunmayan düzenleme,
//   kaydı olmayan şube ve tutar taşımayan satırı olan şube bugünkü gibi;
// - ülke kilidi (P9): Tuzla'nın ve Marina'nın ülkesi Kenya yapılmaz (siteye bağlı; site bağı olmasa da para kaydı ve
//   kullanımdaki kasa kilitler), kasası kurulu Türkiye şubesininki de (kasa serbest bırakılınca çevrilir); kaydı ve
//   kasası olmayan Türkiye şubesi Kenya'ya çevrilir ve geri döner.
//
// SUBE_TIPI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sube-tipi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { yalnizAsilYonetici } from "../src/lib/asil-yonetici";
import { ASILPOS_GROUP, BRANCH_IDENTITY_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import { STOK_SOZLESME_SEVIYESI } from "../src/lib/perakende/stok-kasa";
import { SUBE_ACILABILIR_PARA_BIRIMLERI, yeniSubeOzellikleri } from "../src/lib/sube-tipi";
import * as s from "../src/server/db/schema";
import { kapiyiKapat } from "./helpers/para-kapisi";

const SERVER_URL = process.env.SUBE_TIPI_TEST_DATABASE_URL;
const DB_NAME = `lm_sube_tipi_${process.pid}`;
const SECRET = "sube-tipi-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const ASIL = "asil@ornek.com";
const PASSWORD = "Sube-Tipi-Testi-4821";
// Uydurma anahtarlar; gerçek değil
const KEY_T = "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh";
const KEY_N = "nairobi-kasasi-uydurma-anahtar-0123456789-abcde";
const KEY_U = "urla-kasasi-uydurma-anahtar-0123456789-abcdefghij";
const BASE = "https://ladmin.ornek.invalid";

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

const NAIROBI = {
  id: "nairobi",
  name: "Nairobi",
  kind: "fiziksel" as const,
  posSource: "asilpos" as const,
  ulke: "KE" as const,
  isTuru: "perakende" as const,
  sektor: "ev_yasam",
  kimlik: { isletme: "Madame Coco Kenya", fisUst: "Madame Coco\nNairobi", adres: "Westlands, Nairobi" },
};

describe("şube tipi ve profili, veritabanında", { skip: !SERVER_URL && "SUBE_TIPI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let branches: typeof import("../src/server/actions/branches");
  let sihirbaz: typeof import("../src/lib/sube-sihirbazi");
  let branchSettings: typeof import("../src/server/actions/branch-settings");
  let kurulum: typeof import("../src/server/asilpos/kurulum");
  let route: typeof import("../src/app/api/panel/pos/baglanti/route");
  let settingsDb: typeof import("../src/server/branch-settings");
  let keys: typeof import("../src/server/asilpos/branch");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = { ana: 0, ali: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL, APP_URL: BASE });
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
    // Göçten önce var olan şubeler: 0126'ya kadar uygulanır, şubeler yazılır, sonra 0127 (yalnız ekleme, varsayılanlı)
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PASSWORD);
    const [a] = await db.insert(s.users).values({ name: "Asıl", email: ASIL, role: "admin", passwordHash: hash }).returning({ id: s.users.id });
    const [b] = await db.insert(s.users).values({ name: "Ali", email: "ali@ornek.com", role: "admin", passwordHash: hash }).returning({ id: s.users.id });
    ids.ana = a.id;
    ids.ali = b.id;
    dal = await import("../src/server/auth/dal");
    branches = await import("../src/server/actions/branches");
    sihirbaz = await import("../src/lib/sube-sihirbazi");
    branchSettings = await import("../src/server/actions/branch-settings");
    kurulum = await import("../src/server/asilpos/kurulum");
    route = await import("../src/app/api/panel/pos/baglanti/route");
    settingsDb = await import("../src/server/branch-settings");
    keys = await import("../src/server/asilpos/branch");
    await db.transaction((tx) => settingsDb.putBranchSetting(tx, ASILPOS_GROUP, "tuzla", { secret: KEY_T }, "test"));
    keys.forgetPosKeys();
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
  const konsol = async () => {
    jar = new Jar();
    await dal.startYonetimSession(await userRow(ids.ana));
  };
  const panel = async (k: "ana" | "ali" = "ali") => {
    jar = new Jar();
    await dal.startSession(await userRow(ids[k]));
  };
  const profilSutunlari = (r: typeof s.branches.$inferSelect) => [r.country, r.currency, r.businessType, r.sector, r.locale, r.ownership, r.ownerName, r.ownerEmail];
  const ask = async (key: string, sube: string) => {
    const u = new URL(`${BASE}/api/panel/pos/baglanti`);
    u.searchParams.set("sube", sube);
    const saved = console.info;
    console.info = () => {};
    try {
      const res = await route.GET(new Request(u.href, { headers: signedHeaders(key, "GET", u, "", Date.now()) }) as unknown as NextRequest);
      const text = await res.text();
      return { status: res.status, text, body: JSON.parse(text) as Record<string, unknown> };
    } finally {
      console.info = saved;
    }
  };
  const redeem = async (branchId: string) => {
    const { raw } = await kurulum.issueInstallCode(db, { branchId, email: `${branchId}@ornek.com`, by: null });
    const r = await kurulum.redeemInstallCode(raw, db);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body as unknown as Record<string, unknown>;
  };

  test("göç: var olan şubeler TR / TRY / kafe / tr / kendi; check kısıtları tanınmayan değeri reddeder", async () => {
    for (const id of ["tuzla", "marina", "online"]) assert.deepEqual(profilSutunlari(await branchRow(id)), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null], id);
    assert.deepEqual([...(await branchRow("tuzla")).features].sort(), ["garson", "karaoke", "siparis", "site", "yemek_karti"], "Tuzla'nın özellikleri aynı");
    for (const [col, v] of [["business_type", "market"], ["locale", "de"], ["ownership", "ortak"]] as const) {
      await assert.rejects(
        db.execute(`update branches set ${col} = '${v}' where id = 'marina'`),
        (e: Error & { cause?: { constraint_name?: string } }) => e.cause?.constraint_name === `branches_${col}_ck`,
        col,
      );
    }
  });

  test("kafe şubesi alanlar verilmeden: bugünkü kayıt (yalnız yemek kartı, profil sütunları varsayılan, kimlik yazılmaz)", async () => {
    await konsol();
    const r = await branches.createBranch({ id: "bodrum", name: "Bodrum", kind: "fiziksel", posSource: "asilpos" });
    assert.equal(r.ok, true, JSON.stringify(r));
    const row = await branchRow("bodrum");
    assert.deepEqual(row.features, ["yemek_karti"]);
    assert.deepEqual(profilSutunlari(row), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null]);
    assert.equal((await settingsDb.resolveBranchSetting(BRANCH_IDENTITY_GROUP, "bodrum", db)).value.isletme, null, "kimlik yazılmadı");
    const log = (await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Şube eklendi"))).at(-1);
    assert.equal(log?.detail, "Bodrum (bodrum)", "işlem geçmişi bugünkü satır");
    // Online kanal yalnız varsayılan profille
    assert.deepEqual(await branches.createBranch({ id: "magaza-web", name: "Web", kind: "online", posSource: "yok", isTuru: "perakende", sektor: "ev_yasam" }), {
      ok: false,
      error: "Ülke, iş türü, dil, özellik ve sahiplik yalnız fiziksel şubede",
    });
  });

  test("Türkiye'de kafe şubesi: sihirbaz (Yeni şube) ve kısa form (Hızlı ekle) aynı kaydı üretir", async () => {
    await konsol();
    // Kapı bugünkü hâliyle (TRY ve KES açık): Türkiye yolu KES'in açılmasıyla değişmedi
    assert.deepEqual(SUBE_ACILABILIR_PARA_BIRIMLERI, ["TRY", "KES"]);
    // Sihirbazın taslağı: tip kafe, ülke Türkiye, kendi şubemiz, önerilen özellikler; kısa formun aynı alanları
    const taslak = { ...sihirbaz.tipSec(sihirbaz.BOS_TASLAK, "kafe"), name: "Datça", id: "datca", openedOn: "2027-02-01", posRate: "1,5" };
    const kisa = sihirbaz.subeGirdisi({ id: "fethiye", name: "Fethiye", kind: "fiziksel", posSource: "asilpos", openedOn: "2027-02-01", posRate: "1,5", email: "", personel: [] });
    for (const g of [sihirbaz.sihirbazGirdisi(taslak), kisa]) {
      const r = await branches.createBranch(g);
      assert.equal(r.ok, true, JSON.stringify(r));
    }
    // Profil alanları açıkça verilse de (TR, kafe, tr, kendi, yemek kartı) kayıt aynı
    const acik = await branches.createBranch({ ...kisa, id: "ayvalik", name: "Ayvalık", ulke: "TR", isTuru: "kafe", dil: "tr", sahiplik: "kendi", ozellikler: ["yemek_karti"] });
    assert.equal(acik.ok, true, JSON.stringify(acik));
    const kayit = async (id: string) => {
      const { id: _i, name: _n, sortOrder: _s, createdAt: _c, updatedAt: _u, ...rest } = (await branchRow(id)) as Record<string, unknown>;
      void [_i, _n, _s, _c, _u];
      return rest;
    };
    const fethiye = await kayit("fethiye");
    assert.deepEqual(await kayit("datca"), fethiye);
    assert.deepEqual(await kayit("ayvalik"), fethiye);
    assert.deepEqual(fethiye.features, ["yemek_karti"]);
    for (const id of ["datca", "fethiye", "ayvalik"]) {
      assert.equal((await settingsDb.resolveBranchSetting(BRANCH_IDENTITY_GROUP, id, db)).value.isletme, null, `${id}: kimlik yazılmadı`);
    }
    const loglar = (await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Şube eklendi"))).slice(-3).map((l) => l.detail);
    assert.deepEqual(loglar, ["Datça (datca)", "Fethiye (fethiye)", "Ayvalık (ayvalik)"], "işlem geçmişi bugünkü satır");
  });

  // Kenya şubesini eylemle açan ve kurallarını sınayan testler: para birimi kapısı P9'dan beri KES'e açık, testler kapıya
  // dokunmaz
  describe("Kenya şubesi", () => {
    test("Kenya perakende şubesi kapı açılmadan açılır: kimlik zorunlu; para birimi ülkeden; özellikler açıkça ve tipin kataloğundan; kimlik aynı işlemde", async () => {
      await konsol();
      assert.deepEqual(SUBE_ACILABILIR_PARA_BIRIMLERI, ["TRY", "KES"], "kapı açılmadan");
      // Kimliksiz açılmaz; şube yazılmaz
      const { kimlik: _k, ...kimliksiz } = NAIROBI;
      void _k;
      assert.deepEqual(await branches.createBranch(kimliksiz), { ok: false, error: "Bu şube işletme adı ve fiş başlığı girilmeden açılamaz" });
      assert.deepEqual(await branches.createBranch({ ...NAIROBI, kimlik: { isletme: "Madame Coco", fisUst: "  " } }), { ok: false, error: "Bu şube işletme adı ve fiş başlığı girilmeden açılamaz" });
      assert.deepEqual(await branches.createBranch({ ...NAIROBI, sektor: null }), { ok: false, error: "Sektör seçin" });
      const market = await branches.createBranch({ ...NAIROBI, sektor: "market" });
      assert.ok(!market.ok && /henüz açılmadı/.test(market.error), JSON.stringify(market));
      assert.deepEqual(await branches.createBranch({ ...NAIROBI, ozellikler: ["barkod", "yemek_karti"] }), { ok: false, error: "Bu özellik bu şube türünde yok" });
      assert.deepEqual(await branches.createBranch({ ...NAIROBI, ozellikler: ["site"] }), { ok: false, error: "Bu özellik panelden değiştirilemez" });
      assert.deepEqual(await branches.createBranch({ ...NAIROBI, sahiplik: "franchise" }), { ok: false, error: "Franchise sahibinin adını yazın" });
      assert.deepEqual(await branches.createBranch({ ...NAIROBI, sahipAdi: "Biri" }), { ok: false, error: "Sahip bilgisi yalnız franchise şubede" });
      assert.equal(await branchRow("nairobi"), undefined, "reddedilen denemeler şube yazmadı");
      // Kafe Türkiye'de perakende kimliği seçemez
      assert.deepEqual(await branches.createBranch({ id: "kas", name: "Kaş", kind: "fiziksel", posSource: "asilpos", ozellikler: ["barkod"] }), { ok: false, error: "Bu özellik bu şube türünde yok" });
      // Karaoke tek şubede: Tuzla'da açıkken yeni kafede seçilemez
      assert.match(JSON.stringify(await branches.createBranch({ id: "kas", name: "Kaş", kind: "fiziksel", posSource: "asilpos", ozellikler: ["karaoke"] })), /Karaoke Tuzla şubesinde açık/);

      const r = await branches.createBranch({ ...NAIROBI, sahiplik: "franchise", sahipAdi: "Coco Ltd", sahipEposta: "Sahip@Ornek.com" });
      assert.equal(r.ok, true, JSON.stringify(r));
      const row = await branchRow("nairobi");
      assert.deepEqual(profilSutunlari(row), ["KE", "KES", "perakende", "ev_yasam", "en", "franchise", "Coco Ltd", "sahip@ornek.com"]);
      assert.deepEqual(row.features, yeniSubeOzellikleri("perakende", "ev_yasam", "KE"));
      assert.ok(!row.features.includes("yemek_karti"), "sütunun varsayılanı (yemek kartı) yazılmadı");
      const kimlik = (await settingsDb.resolveBranchSetting(BRANCH_IDENTITY_GROUP, "nairobi", db)).value;
      assert.deepEqual([kimlik.isletme, kimlik.fisUst, kimlik.adres], ["Madame Coco Kenya", "Madame Coco\nNairobi", "Westlands, Nairobi"]);
      // Seçilen özellikler kataloğun sırasıyla
      await konsol();
      assert.equal((await branches.createBranch({ id: "mombasa", name: "Mombasa", kind: "fiziksel", posSource: "asilpos", ulke: "KE", isTuru: "perakende", sektor: "ev_yasam", dil: "tr", ozellikler: ["mobilpara", "barkod", "barkod"], kimlik: NAIROBI.kimlik })).ok, true);
      const m = await branchRow("mombasa");
      assert.deepEqual([m.features, m.locale, m.currency], [["barkod", "mobilpara"], "tr", "KES"]);
    });

    test("özellikler: perakende şubede kafe kimliği, kafe şubesinde perakende kimliği yazılamaz; tipinkiler yazılır", async () => {
      // Şube ayarları › Özellikler panelin yönetici oturumuyla
      await panel("ana");
      const marinaOnce = (await branchRow("marina")).features;
      assert.deepEqual(await branchSettings.setBranchFeature({ branchId: "nairobi", feature: "yemek_karti", on: true }), { ok: false, error: "Bu özellik bu şube türünde yok" });
      assert.deepEqual(await branchSettings.setBranchFeature({ branchId: "marina", feature: "barkod", on: true }), { ok: false, error: "Bu özellik bu şube türünde yok" });
      assert.deepEqual(await branchSettings.setBranchFeature({ branchId: "tuzla", feature: "stok", on: false }), { ok: false, error: "Bu özellik bu şube türünde yok" });
      const on = await branchSettings.setBranchFeature({ branchId: "nairobi", feature: "pazaryeri", on: true });
      assert.ok(on.ok && on.data.features.includes("pazaryeri"), JSON.stringify(on));
      const off = await branchSettings.setBranchFeature({ branchId: "nairobi", feature: "pazaryeri", on: false });
      assert.ok(off.ok && !off.data.features.includes("pazaryeri"), JSON.stringify(off));
      assert.deepEqual((await branchRow("marina")).features, marinaOnce, "Marina'nın dizisi aynı");
    });

    test("profil: kurulum yanıtında ve bağlantı sorusunda yalnız varsayılan dışı şubede; kimlik kurulum yanıtında da", async () => {
      // Tuzla: alan yok (yanıtın anahtarları bugünkü gibi)
      const t = await redeem("tuzla");
      assert.ok(!("profil" in t), `Tuzla'da profil yok: ${Object.keys(t)}`);
      const tb = await ask(KEY_T, "tuzla");
      assert.equal(tb.status, 200);
      assert.ok(!tb.text.includes("profil"), "Tuzla'nın bağlantı yanıtında profil yok");
      const bodrum = await redeem("bodrum");
      assert.ok(!("profil" in bodrum) && !("kimlik" in bodrum), "varsayılan kafe şube: ne profil ne kimlik");

      const n = await redeem("nairobi");
      assert.deepEqual(n.profil, {
        v: 1,
        ulke: "KE",
        isTuru: "perakende",
        sektor: "ev_yasam",
        paraBirimi: "KES",
        yerel: "en-KE",
        kesir: 0,
        dil: "en",
        vergi: { varsayilan: "B", kodlar: [{ kod: "B", oran: 16 }, { kod: "C", oran: 0 }, { kod: "A", oran: 0, muaf: true }] },
        ozellikler: yeniSubeOzellikleri("perakende", "ev_yasam", "KE"),
      });
      assert.deepEqual(n.kimlik, { isletme: "Madame Coco Kenya", adres: "Westlands, Nairobi", fisUst: "Madame Coco\nNairobi" });
      assert.ok(!JSON.stringify(n).includes("Coco Ltd") && !JSON.stringify(n).includes("franchise"), "sahiplik kasaya gitmez");
      // Bağlantı sorusu: aynı profil, en sonda (mağaza stoğu açık şubede ardından yalnız `stok`, KP-46b)
      await db.transaction((tx) => settingsDb.putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { secret: KEY_N }, "test"));
      keys.forgetPosKeys();
      const nb = await ask(KEY_N, "nairobi");
      assert.equal(nb.status, 200, nb.text);
      assert.deepEqual(nb.body.profil, n.profil);
      assert.deepEqual(Object.keys(nb.body).slice(-2), ["profil", "stok"]);
      assert.deepEqual(nb.body.stok, { isaret: "0", v: STOK_SOZLESME_SEVIYESI });
      assert.deepEqual(nb.body.ozellikler, { garson: false }, "bugünkü ozellikler nesnesi aynen");
    });

    test("kilit: kasa kullanımdayken ülke ve iş türü değişmez; sektör, dil, sahiplik değişir; başka yönetici profil değiştiremez", async () => {
      await konsol();
      // Henüz kullanımda değil: ülke Türkiye'ye çekilebilir (para birimi ondan), M-Pesa düşer; geri Kenya
      const tr = await branches.updateBranch({ id: "mombasa", ulke: "TR" });
      assert.equal(tr.ok, true, JSON.stringify(tr));
      let m = await branchRow("mombasa");
      assert.deepEqual([m.country, m.currency, m.features], ["TR", "TRY", ["barkod"]]);
      assert.equal((await branches.updateBranch({ id: "mombasa", ulke: "KE" })).ok, true);
      // Kasa kullanımda (kayıtlı AsilPOS günü): ülke ve iş türü reddedilir
      const z = { zNo: 1, receipts: 1, zTotal: 100, cash: 100, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
      await db.insert(s.posDayReports).values({ date: "2026-12-07", branchId: "mombasa", z, payments: [], ikram: [], source: "asilpos", receivedAt: new Date() });
      const kilit = { ok: false, error: "Şubenin kasası kullanımda: ülke, para birimi ve iş türü değişmez" };
      assert.deepEqual(await branches.updateBranch({ id: "mombasa", ulke: "TR" }), kilit);
      assert.deepEqual(await branches.updateBranch({ id: "mombasa", isTuru: "kafe" }), kilit);
      m = await branchRow("mombasa");
      assert.deepEqual([m.country, m.currency, m.businessType], ["KE", "KES", "perakende"]);
      // Dil ve sahiplik değişir
      assert.equal((await branches.updateBranch({ id: "mombasa", dil: "en", sahiplik: "franchise", sahipAdi: "Coco Ltd" })).ok, true);
      m = await branchRow("mombasa");
      assert.deepEqual([m.locale, m.ownership, m.ownerName], ["en", "franchise", "Coco Ltd"]);
      assert.equal((await branches.updateBranch({ id: "mombasa", sahiplik: "kendi" })).ok, true);
      assert.deepEqual([(await branchRow("mombasa")).ownership, (await branchRow("mombasa")).ownerName], ["kendi", null]);
      // Siteye bağlı Tuzla'nın ülkesi ve iş türü değişmez; kimliksiz şube varsayılan dışına çıkamaz. Bodrum'un kasası
      // kurulu (yukarıda kurulum kodu kullanıldı, gün gelmedi): ülkesi kurulu kasa kilidiyle değişmez (P9)
      assert.deepEqual(await branches.updateBranch({ id: "tuzla", isTuru: "perakende", sektor: "ev_yasam" }), { ok: false, error: "Siteye bağlı şubenin ülkesi ve iş türü değişmez" });
      assert.match(JSON.stringify(await branches.updateBranch({ id: "bodrum", isTuru: "perakende", sektor: "ev_yasam" })), /Önce şubenin işletme adını ve fiş başlığını yazın/);
      assert.deepEqual(await branches.updateBranch({ id: "bodrum", ulke: "KE" }), { ok: false, error: "Şubede kurulu kasa var: ülke ve para birimi değişmez (önce kasayı serbest bırakın)" });
      assert.deepEqual(profilSutunlari(await branchRow("bodrum")), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null]);
      // Başka yönetici (panel oturumu) profili değiştiremez; profil alanı göndermeyen düzenleme bugünkü gibi
      await panel();
      assert.deepEqual(await branches.updateBranch({ id: "mombasa", dil: "tr" }), { ok: false, error: yalnizAsilYonetici("subeProfili") });
      assert.equal((await branches.updateBranch({ id: "mombasa", name: "Mombasa Mağaza" })).ok, true);
      assert.equal((await branchRow("mombasa")).locale, "en");
      // Tuzla ve Marina'nın profili hiçbir adımda değişmedi
      for (const id of ["tuzla", "marina"]) assert.deepEqual(profilSutunlari(await branchRow(id)), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null], id);
    });

    test("düzenleme: varsayılan dışı profilli şube online kanal olamaz; kapatmayla gelen iş türü yeni tipin özellikleriyle", async () => {
      await konsol();
      const yalnizFiziksel = { ok: false, error: "Ülke, iş türü, dil ve sahiplik yalnız fiziksel şubede" };
      // Kenya perakende şubesi Şube işlemleri'nde Online yapılamaz (createBranch'in kuralı düzenlemede de); kayıt aynı kalır
      assert.equal((await branches.createBranch({ ...NAIROBI, id: "kisumu", name: "Kisumu" })).ok, true);
      assert.deepEqual(await branches.updateBranch({ id: "kisumu", kind: "online", posSource: "yok" }), yalnizFiziksel);
      const k = await branchRow("kisumu");
      assert.deepEqual([k.kind, k.posSource, k.country, k.businessType], ["fiziksel", "asilpos", "KE", "perakende"]);
      // Türkiye'de kafe ama franchise: o da online olamaz
      assert.equal((await branches.createBranch({ id: "kalkan", name: "Kalkan", kind: "fiziksel", posSource: "asilpos", sahiplik: "franchise", sahipAdi: "Kalkan Ltd" })).ok, true);
      assert.deepEqual(await branches.updateBranch({ id: "kalkan", kind: "online", posSource: "yok" }), yalnizFiziksel);
      // Varsayılan profilli kafe şubesi bugünkü gibi online olur; online kanalın profili sonradan değişmez
      assert.equal((await branches.updateBranch({ id: "kalkan", sahiplik: "kendi" })).ok, true);
      const online = await branches.updateBranch({ id: "kalkan", kind: "online", posSource: "yok" });
      assert.equal(online.ok, true, JSON.stringify(online));
      assert.equal((await branchRow("kalkan")).kind, "online");
      assert.deepEqual(await branches.updateBranch({ id: "kalkan", sahiplik: "franchise", sahipAdi: "Kalkan Ltd" }), yalnizFiziksel);
      assert.deepEqual(profilSutunlari(await branchRow("kalkan")), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null]);

      // Kapatma ile iş türü aynı çağrıda: özellikler yeni tipin dizisinden (eski kafe özellikleri perakendeye kalmaz)
      const kemer = await branches.createBranch({ id: "kemer", name: "Kemer", kind: "fiziksel", posSource: "asilpos", ozellikler: ["yemek_karti", "garson"], kimlik: NAIROBI.kimlik });
      assert.equal(kemer.ok, true, JSON.stringify(kemer));
      const isaret = async () => Number(((await db.select({ v: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, "pos_menu:kemer")))[0]?.v as { n?: number } | undefined)?.n ?? 0);
      const once = await isaret();
      assert.equal((await branches.updateBranch({ id: "kemer", name: "Kemer Kafe" })).ok, true);
      assert.equal(await isaret(), once, "kafenin düzenlenmesi menü işaretini oynatmaz");
      const r = await branches.updateBranch({ id: "kemer", active: false, isTuru: "perakende", sektor: "ev_yasam" });
      assert.equal(r.ok, true, JSON.stringify(r));
      // Mağazada stok açılınca kasaya giden son bilinen yerler de değişir: işaret aynı işlemde bir kez
      assert.equal(await isaret(), once + 1);
      const row = await branchRow("kemer");
      assert.deepEqual([row.active, row.businessType, row.sector], [false, "perakende", "ev_yasam"]);
      assert.deepEqual(row.features, yeniSubeOzellikleri("perakende", "ev_yasam", "TR"));
      assert.ok(!row.features.some((f) => ["yemek_karti", "garson"].includes(f)), "kafe özellikleri kalmadı");
    });

    test("konsolun Şube tipi kartı: franchise şubede sahibin adı ve e-postası; şube listesinde yok", async () => {
      await konsol();
      const islem = await import("../src/server/sube-islemleri");
      const r = await branches.createBranch({ id: "kas", name: "Kaş", kind: "fiziksel", posSource: "asilpos", sahiplik: "franchise", sahipAdi: "Fethiye Kahve Ltd", sahipEposta: "Sahip@Fethiye.com" });
      assert.equal(r.ok, true, JSON.stringify(r));
      const v = await islem.subeIslemVerisi("kas", db);
      assert.deepEqual(v?.sahip, { ad: "Fethiye Kahve Ltd", eposta: "sahip@fethiye.com" });
      // Kendi şubemizde ve online kanalda sahip yok
      assert.equal((await islem.subeIslemVerisi("tuzla", db))?.sahip, null);
      assert.equal((await islem.subeIslemVerisi("online", db))?.sahip, null);
      // İstemciye de giden şube listesi sahibin iletişimini taşımaz
      const liste = v!.rows.find((b) => b.id === "kas")!;
      assert.ok(!("ownerName" in liste) && !("ownerEmail" in liste), JSON.stringify(liste));
      assert.ok(!JSON.stringify(v!.rows).includes("sahip@fethiye.com"));
      assert.ok(!JSON.stringify(v!.branch).includes("Fethiye Kahve"));
    });

    test("damga: dili İngilizce yapılıp Türkçeye dönen şube profili açık varsayılanla gönderir; hiç düzenlenmemişte alan yok; aynı değer damga yazmaz", async () => {
      await konsol();
      const damga = async (id: string) => (await branchRow(id)).profileChangedAt;
      const VARSAYILAN = { v: 1, ulke: "TR", isTuru: "kafe", paraBirimi: "TRY", yerel: "tr-TR", kesir: 2, dil: "tr", ozellikler: ["yemek_karti"] };
      // Şube açılırken damga yazılmaz (varsayılan kafe da, Kenya perakende de; reddedilen düzenleme de yazmaz)
      assert.equal((await branches.createBranch({ id: "urla", name: "Urla", kind: "fiziksel", posSource: "asilpos" })).ok, true);
      for (const id of ["urla", "bodrum", "kisumu", "tuzla", "marina"]) assert.equal(await damga(id), null, id);
      await db.transaction((tx) => settingsDb.putBranchSetting(tx, ASILPOS_GROUP, "urla", { secret: KEY_U }, "test"));
      keys.forgetPosKeys();
      // Hiç düzenlenmemiş: iki yanıtta da alan yok
      assert.ok(!("profil" in (await redeem("urla"))));
      const once = await ask(KEY_U, "urla");
      assert.equal(once.status, 200, once.text);
      assert.ok(!("profil" in once.body), once.text);
      // Aynı değerle "düzenleme" (dil zaten Türkçe) damga yazmaz
      assert.equal((await branches.updateBranch({ id: "urla", dil: "tr" })).ok, true);
      assert.equal((await branches.updateBranch({ id: "bodrum", dil: "tr", ulke: "TR", isTuru: "kafe" })).ok, true);
      assert.equal(await damga("urla"), null);
      assert.equal(await damga("bodrum"), null);
      // Dil İngilizce: damga yazılır, profil İngilizce
      assert.equal((await branches.updateBranch({ id: "urla", dil: "en" })).ok, true);
      const ilk = await damga("urla");
      assert.ok(ilk instanceof Date, "dil değişince damga yazıldı");
      assert.deepEqual((await redeem("urla")).profil, { ...VARSAYILAN, dil: "en" });
      // Aynı değer (yine İngilizce) damgayı ilerletmez
      assert.equal((await branches.updateBranch({ id: "urla", dil: "en" })).ok, true);
      assert.equal((await damga("urla"))?.getTime(), ilk!.getTime());
      // Türkçeye dönüş: profil varsayılanda ama damga dolu; üç yanıtın ikisi açık varsayılan değerleri taşır, en sonda
      assert.equal((await branches.updateBranch({ id: "urla", dil: "tr" })).ok, true);
      const donus = await damga("urla");
      assert.ok(donus instanceof Date && donus.getTime() >= ilk!.getTime());
      const k = await redeem("urla");
      assert.deepEqual(k.profil, VARSAYILAN);
      assert.equal(Object.keys(k).at(-1), "profil");
      const b = await ask(KEY_U, "urla");
      assert.equal(b.status, 200, b.text);
      assert.deepEqual(b.body.profil, VARSAYILAN);
      assert.equal(Object.keys(b.body).at(-1), "profil");
      assert.ok(!("sektor" in (b.body.profil as object)) && !("vergi" in (b.body.profil as object)), "sektör ve vergi yok");
      // Damga doluyken özellik aç-kapası profile yansır
      await panel("ana");
      assert.equal((await branchSettings.setBranchFeature({ branchId: "urla", feature: "garson", on: true })).ok, true);
      assert.deepEqual((await ask(KEY_U, "urla")).body.profil, { ...VARSAYILAN, ozellikler: ["garson", "yemek_karti"] });

      // Tuzla: özellik aç-kapa damga yazmaz, bağlantı yanıtı bayt bayt aynı (yalnız zamanı değişebilecek alan yok)
      const tOnce = (await ask(KEY_T, "tuzla")).text;
      for (const on of [false, true]) {
        const r = await branchSettings.setBranchFeature({ branchId: "tuzla", feature: "garson", on });
        assert.equal(r.ok, true, JSON.stringify(r));
      }
      assert.equal(await damga("tuzla"), null);
      assert.equal((await ask(KEY_T, "tuzla")).text, tOnce);
      // Varsayılan dışı şubede profile giren özellik damga yazar (yanıt zaten profil taşıyordu)
      assert.equal((await branchSettings.setBranchFeature({ branchId: "kisumu", feature: "kurye", on: true })).ok, true);
      assert.ok((await damga("kisumu")) instanceof Date, "Kisumu'nun profiline giren özellik damga yazdı");
    });
  });

  test("para birimi kapısı daraltılınca (ileride eklenecek para birimi): Kenya şubesi açılmaz, Türkiye şubesinin ülkesi Kenya yapılmaz, hiçbir şey yazılmaz; var olan Kenya şubesinin ülkeye dokunmayan düzenlemesi geçer", async () => {
    await konsol();
    // Mekanizma: listede olmayan para birimi (bugün hiçbiri; KES geçici çıkarılır, sonda geri konur)
    const ac = kapiyiKapat("KES");
    try {
      assert.deepEqual(SUBE_ACILABILIR_PARA_BIRIMLERI, ["TRY"], "kapı daraltıldı");
      const subeler = async () => (await db.select().from(s.branches)).length;
      const gecmis = async () => (await db.select().from(s.activityLog)).length;
      const [subeOnce, gecmisOnce] = [await subeler(), await gecmis()];
      const acilamaz = { ok: false, error: "Kenya şubesi henüz açılamıyor: panel bu ülkenin para birimine (KES) hazır olunca açılacak." };
      const cevrilemez = { ok: false, error: "Şubenin ülkesi henüz Kenya yapılamıyor: panel bu ülkenin para birimine (KES) hazır olunca yapılabilecek." };
      // Açma: kimlikli, e-postalı ve ilk personelli tam girdi de reddedilir; şube, hesap, kimlik, kurulum kodu yazılmaz
      assert.deepEqual(await branches.createBranch({ ...NAIROBI, id: "eldoret", name: "Eldoret" }), acilamaz);
      const personel = [{ rol: "patron" as const, ad: "Coco", pin: "640273" }];
      assert.deepEqual(await branches.createBranch({ ...NAIROBI, id: "nakuru", name: "Nakuru", email: "nakuru@ornek.com", personel }), acilamaz);
      assert.deepEqual(await branches.createBranch({ id: "thika", name: "Thika", kind: "fiziksel", posSource: "asilpos", ulke: "KE", kimlik: NAIROBI.kimlik }), acilamaz, "Kenya'da kafe de");
      for (const id of ["eldoret", "nakuru", "thika"]) {
        assert.equal(await branchRow(id), undefined, `${id} yazılmadı`);
        assert.equal((await settingsDb.resolveBranchSetting(BRANCH_IDENTITY_GROUP, id, db)).value.isletme, null, `${id}: kimlik yazılmadı`);
      }
      assert.equal(await subeler(), subeOnce);
      assert.equal((await db.select().from(s.users).where(eq(s.users.email, "nakuru@ornek.com"))).length, 0, "şube hesabı açılmadı");
      // Çevirme: Türkiye şubesinin ülkesi Kenya yapılmaz; aynı çağrıdaki ad değişikliği de yazılmaz, satır bayt bayt aynı
      const datca = await branchRow("datca");
      assert.deepEqual(await branches.updateBranch({ id: "datca", ulke: "KE" }), cevrilemez);
      assert.deepEqual(await branches.updateBranch({ id: "datca", name: "Datça Nairobi", ulke: "KE", isTuru: "perakende", sektor: "ev_yasam" }), cevrilemez);
      assert.deepEqual(await branchRow("datca"), datca);
      for (const id of ["tuzla", "marina"]) assert.deepEqual(profilSutunlari(await branchRow(id)), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null], id);
      assert.equal(await gecmis(), gecmisOnce, "reddedilen denemeler işlem geçmişine yazılmadı");

      // Zaten Kenya'da olan şube (kapı açıkken açıldı): ülkeye dokunmayan düzenleme geçer, aynı ülkeyi göndermek de
      assert.equal((await branches.updateBranch({ id: "kisumu", dil: "tr" })).ok, true);
      assert.equal((await branches.updateBranch({ id: "kisumu", ulke: "KE", dil: "en", name: "Kisumu Mağaza" })).ok, true);
      const k = await branchRow("kisumu");
      assert.deepEqual([k.name, k.country, k.currency, k.locale], ["Kisumu Mağaza", "KE", "KES", "en"]);
      // Türkiye'ye çekilebilir (ana para birimi); geri Kenya yapılamaz
      assert.equal((await branches.updateBranch({ id: "kisumu", ulke: "TR" })).ok, true);
      assert.deepEqual([(await branchRow("kisumu")).country, (await branchRow("kisumu")).currency], ["TR", "TRY"]);
      assert.deepEqual(await branches.updateBranch({ id: "kisumu", ulke: "KE" }), cevrilemez);
      assert.equal((await branchRow("kisumu")).country, "TR");
    } finally {
      ac();
    }
    assert.deepEqual(SUBE_ACILABILIR_PARA_BIRIMLERI, ["TRY", "KES"], "kapı eski hâline döndü");
    // Kapı açıkken Kisumu yeniden Kenya'ya çevrilir (kaydı ve kurulu kasası yok)
    assert.equal((await branches.updateBranch({ id: "kisumu", ulke: "KE" })).ok, true);
    assert.deepEqual([(await branchRow("kisumu")).country, (await branchRow("kisumu")).currency], ["KE", "KES"]);
    // Türkiye'de ev ve yaşam şubesi açılır
    const kadikoy = await branches.createBranch({ id: "kadikoy", name: "Kadıköy", kind: "fiziksel", posSource: "asilpos", isTuru: "perakende", sektor: "ev_yasam", kimlik: NAIROBI.kimlik });
    assert.equal(kadikoy.ok, true, JSON.stringify(kadikoy));
    assert.deepEqual([(await branchRow("kadikoy")).country, (await branchRow("kadikoy")).currency], ["TR", "TRY"]);
  });

  test("para birimi kilidi (KP-8): para kaydı olan şubenin ülkesi ve para birimi değişmez; öteki alanlar ve kaydı olmayan şube bugünkü gibi", async () => {
    await konsol();
    const kilit = { ok: false, error: "Şubede para kaydı var: ülke ve para birimi değişmez" };
    const gecmis = async () => (await db.select().from(s.activityLog)).length;
    // Kenya şubeleri satır olarak doğrudan yazılır (eylemle açılan Kenya şubesinin profil sütunları); kasa kurulu ve kullanımda değil
    const kenya = (id: string): typeof s.branches.$inferInsert => ({ id, name: id, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" });
    await db.insert(s.branches).values([kenya("garissa"), kenya("lamu"), kenya("malindi")]);
    await db.insert(s.cashReports).values({ date: "2026-12-01", branchId: "garissa", zTotal: 5260, submittedByName: "Coco" });
    await db.insert(s.cashOuts).values({ date: "2026-12-01", branchId: "malindi", amount: 300, kind: "harcama", store: "Market", description: "süt", docType: "fis", receiptNo: "M-1", createdByName: "Kasa" });
    const once = await gecmis();
    for (const id of ["garissa", "malindi"]) {
      const row = await branchRow(id);
      assert.deepEqual(await branches.updateBranch({ id, ulke: "TR" }), kilit, id);
      assert.deepEqual(await branches.updateBranch({ id, ulke: "TR", name: `${id} yeni`, dil: "tr" }), kilit, `${id}: aynı çağrıdaki öteki alanlar da yazılmaz`);
      assert.deepEqual(await branchRow(id), row, `${id} satırı bayt bayt aynı`);
    }
    assert.equal(await gecmis(), once, "reddedilen denemeler işlem geçmişine yazılmadı");
    // Ülkeye dokunmayan düzenleme ve aynı ülkeyi göndermek geçer
    assert.equal((await branches.updateBranch({ id: "garissa", dil: "tr", name: "Garissa Mağaza" })).ok, true);
    assert.equal((await branches.updateBranch({ id: "garissa", ulke: "KE", dil: "en" })).ok, true);
    assert.deepEqual([(await branchRow("garissa")).name, (await branchRow("garissa")).country, (await branchRow("garissa")).currency, (await branchRow("garissa")).locale], ["Garissa Mağaza", "KE", "KES", "en"]);
    // Kaydı olmayan Kenya şubesi bugünkü gibi Türkiye'ye çekilir
    assert.equal((await branches.updateBranch({ id: "lamu", ulke: "TR" })).ok, true);
    assert.deepEqual([(await branchRow("lamu")).country, (await branchRow("lamu")).currency], ["TR", "TRY"]);
    // Kasa dışındaki para kayıtları da kilitler (bağımsız inceleme: kira, elle aylık ciro, maaş, yatırım, kasa sayımı,
    // silinmiş günün sürüm geçmişi, tutarlı mal girişi; her şubede yalnız biri)
    const [malzeme] = await db.insert(s.ingredients).values({ name: "Kenya testi süt", category: "Süt", unit: "ml" }).returning({ id: s.ingredients.id });
    /** Perakende içe aktarmanın satırı (ham hücreler taslakta; özetler biçim kısıtına uyar) */
    const aktarma = (branchId: string) => ({ branchId, dosyaAdi: "katalog.csv", bicim: "csv", dosyaOzeti: "a".repeat(64), planOzeti: "b".repeat(64), satirSayisi: 1, olusturanAdi: "Coco" });
    const yalnizBir: [string, () => Promise<unknown>][] = [
      ["kira", () => db.insert(s.fixedExpenses).values({ branchId: "kira", name: "Kira", section: "kira", amount: 150000 })],
      ["ciro", () => db.insert(s.months).values({ branchId: "ciro", month: "2026-11", posRevenue: 520000 })],
      ["maas", () => db.insert(s.staff).values({ branchId: "maas", name: "Wanjiru", netSalary: 30000 })],
      ["yatirim", () => db.insert(s.investments).values({ branchId: "yatirim", name: "Raf", amount: 90000 })],
      ["sayim", () => db.insert(s.cashCounts).values({ branchId: "sayim", date: "2026-12-01", amount: 5260, userName: "Coco" })],
      ["gecmis", () => db.insert(s.posDayRevisions).values({ branchId: "gecmis", date: "2026-12-01", zNo: 1, body: {} as never })],
      ["giris", () => db.insert(s.stockEntries).values({ branchId: "giris", date: "2026-12-01", kind: "giris", ingredientId: malzeme!.id, qty: 1000, enteredQty: 1, enteredUnit: "LT", amount: 250 })],
      // P10c: tutarlı ödeme hatırlatıcısı ve perakende içe aktarmanın bekleyen taslağı (dosyanın fiyatları)
      ["hatirlatici", () => db.insert(s.reminders).values({ branchId: "hatirlatici", title: "Kira", amount: 150000, dueDate: "2026-12-05", anchorDate: "2026-12-05" })],
      ["taslak", () => db.insert(s.perakendeIceAktarmalar).values({ ...aktarma("taslak"), durum: "taslak", girdi: { basliklar: [], satirlar: [] } as never })],
      // Ömrünün sonundaki taslak (23 saat önce önizlenmiş) hâlâ uygulanabilir: kilitler
      ["eskitaslak", () => db.insert(s.perakendeIceAktarmalar).values({ ...aktarma("eskitaslak"), durum: "taslak", girdi: { basliklar: [], satirlar: [] } as never, onizlendiAt: new Date(Date.now() - 23 * 3_600_000) })],
    ];
    await db.insert(s.branches).values([...yalnizBir.map(([id]) => kenya(id)), kenya("bosay"), kenya("tutarsiz"), kenya("hatirsiz"), kenya("uygulanmis"), kenya("bayat")]);
    for (const [, yaz] of yalnizBir) await yaz();
    // Tutar taşımayan satırlar para kaydı değildir: yalnız açık gün sayılı ay satırı, tutarsız mal girişi, tutarsız
    // hatırlatıcı, geri alınmış içe aktarma (yazdığı ürünleri katalog kilidi tutar), ömrü dolmuş taslak (24 saatten eski:
    // uygulanamaz, yeniden önizlenemez, atılacak yolu da yok; kilitleseydi kayıtsız şubenin ülkesi hiç düzeltilemezdi)
    await db.insert(s.months).values({ branchId: "bosay", month: "2026-11", openDays: 26 });
    await db.insert(s.stockEntries).values({ branchId: "tutarsiz", date: "2026-12-01", kind: "giris", ingredientId: malzeme!.id, qty: 1000, enteredQty: 1, enteredUnit: "LT" });
    await db.insert(s.reminders).values({ branchId: "hatirsiz", title: "Sayaç okuma", dueDate: "2026-12-05", anchorDate: "2026-12-05" });
    await db.insert(s.perakendeIceAktarmalar).values({ ...aktarma("uygulanmis"), durum: "geri_alindi", uygulandiAt: new Date("2026-12-01T10:00:00Z"), geriAlindiAt: new Date("2026-12-01T11:00:00Z") });
    await db.insert(s.perakendeIceAktarmalar).values({ ...aktarma("bayat"), durum: "taslak", girdi: { basliklar: [], satirlar: [] } as never, onizlendiAt: new Date(Date.now() - 25 * 3_600_000) });
    for (const [id] of yalnizBir) {
      assert.deepEqual(await branches.updateBranch({ id, ulke: "TR" }), kilit, id);
      assert.deepEqual([(await branchRow(id)).country, (await branchRow(id)).currency], ["KE", "KES"], id);
    }
    for (const id of ["bosay", "tutarsiz", "hatirsiz", "uygulanmis", "bayat"]) assert.equal((await branches.updateBranch({ id, ulke: "TR" })).ok, true, `${id}: tutar taşımayan satır kilitlemez`);
    // Türkiye şubesi: kayıt yokken de varken de ülkeye dokunmayan düzenleme bugünkü gibi. Kapı P9'dan beri KES'e açık:
    // para kaydı olan Türkiye şubesinin ülkesini Kenya yapmayı kilit reddeder (aynı çağrıdaki öteki alanlar da yazılmaz);
    // kayıtsız şube de kimliği (işletme adı, fiş başlığı) yazılmadan Kenya'ya geçmez
    assert.equal((await branches.updateBranch({ id: "datca", name: "Datça Kafe" })).ok, true);
    assert.match(JSON.stringify(await branches.updateBranch({ id: "datca", ulke: "KE" })), /Önce şubenin işletme adını ve fiş başlığını yazın/, "kayıtsız, kimliksiz Türkiye şubesi");
    await db.insert(s.cashReports).values({ date: "2026-12-01", branchId: "datca", zTotal: 1000, submittedByName: "Ayşe" });
    assert.equal((await branches.updateBranch({ id: "datca", name: "Datça", ulke: "TR", sahiplik: "kendi" })).ok, true, "aynı ülke ve öteki alanlar geçer");
    assert.deepEqual(await branches.updateBranch({ id: "datca", ulke: "KE" }), kilit, "para kaydı olan Türkiye şubesi");
    assert.deepEqual(await branches.updateBranch({ id: "datca", name: "Datça Nairobi", ulke: "KE", isTuru: "perakende", sektor: "ev_yasam" }), kilit);
    assert.deepEqual([(await branchRow("datca")).name, (await branchRow("datca")).country, (await branchRow("datca")).currency], ["Datça", "TR", "TRY"]);
    for (const id of ["tuzla", "marina"]) assert.deepEqual(profilSutunlari(await branchRow(id)), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null], id);
  });

  test("ülke kilidi (P9): Tuzla'nın ve Marina'nın ülkesi Kenya yapılmaz; kasası kurulu Türkiye şubesininki de; kaydı ve kasası olmayan Türkiye şubesi çevrilir", async () => {
    await konsol();
    assert.deepEqual(SUBE_ACILABILIR_PARA_BIRIMLERI, ["TRY", "KES"], "kapı açık: ret kilitlerden");
    const gecmis = async () => (await db.select().from(s.activityLog)).length;
    const site = { ok: false, error: "Siteye bağlı şubenin ülkesi ve iş türü değişmez" };
    const once = await gecmis();
    const satirlar = { tuzla: await branchRow("tuzla"), marina: await branchRow("marina") };
    // Kimlik yazılı olsa da (varsayılan dışına çıkmanın koşulu) ülke değişmez: her deneme, aynı çağrıda ad ve iş türüyle de
    for (const id of ["tuzla", "marina"] as const) {
      await db.transaction((tx) => settingsDb.putBranchSetting(tx, BRANCH_IDENTITY_GROUP, id, { isletme: "L'Affogato", fisUst: "L'AFFOGATO" }, "test"));
      assert.deepEqual(await branches.updateBranch({ id, ulke: "KE" }), site, id);
      assert.deepEqual(await branches.updateBranch({ id, ulke: "KE", dil: "en", name: `${id} Nairobi` }), site, id);
      assert.deepEqual(await branches.updateBranch({ id, ulke: "KE", isTuru: "perakende", sektor: "ev_yasam" }), site, id);
      assert.deepEqual(await branchRow(id), satirlar[id], `${id} satırı bayt bayt aynı`);
    }
    // Site bağı olmasaydı da (yalnız bu testte geçici kaldırılır) kayıtlı veri kilitler: Tuzla'nın kasa raporu (para kaydı),
    // Marina'nın AsilPOS günü (kasa kullanımda). Tuzla'nın kasası da kurulu (yukarıda kurulum kodu kullanıldı)
    const z = { zNo: 1, receipts: 1, zTotal: 100, cash: 100, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    await db.insert(s.cashReports).values({ date: "2026-12-02", branchId: "tuzla", zTotal: 1000, submittedByName: "Ayşe" });
    await db.insert(s.posDayReports).values({ date: "2026-12-02", branchId: "marina", z, payments: [], ikram: [], source: "asilpos", receivedAt: new Date() });
    try {
      for (const id of ["tuzla", "marina"] as const) {
        await db.update(s.branches).set({ features: satirlar[id].features.filter((f) => f !== "site") }).where(eq(s.branches.id, id));
      }
      assert.deepEqual(await branches.updateBranch({ id: "tuzla", ulke: "KE" }), { ok: false, error: "Şubede para kaydı var: ülke ve para birimi değişmez" });
      assert.deepEqual(await branches.updateBranch({ id: "marina", ulke: "KE" }), { ok: false, error: "Şubenin kasası kullanımda: ülke, para birimi ve iş türü değişmez" });
    } finally {
      for (const id of ["tuzla", "marina"] as const) await db.update(s.branches).set({ features: satirlar[id].features }).where(eq(s.branches.id, id));
    }
    for (const id of ["tuzla", "marina"]) {
      assert.deepEqual(profilSutunlari(await branchRow(id)), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null], id);
      assert.equal((await branchRow(id)).profileChangedAt, null, `${id}: profil damgası yazılmadı`);
    }
    assert.deepEqual((await branchRow("tuzla")).features, satirlar.tuzla.features);
    assert.equal(await gecmis(), once, "reddedilen denemeler işlem geçmişine yazılmadı");

    // Kasası kurulu, kaydı olmayan Türkiye şubesi: kasa gün göndermemiş olsa da ülke değişmez; kasa serbest bırakılınca çevrilir
    const kimlik = { isletme: "Çeşme Kafe Ltd", fisUst: "ÇEŞME" };
    assert.equal((await branches.createBranch({ id: "cesme", name: "Çeşme", kind: "fiziksel", posSource: "asilpos", kimlik })).ok, true);
    await redeem("cesme");
    assert.equal((await keys.asilposInUse("cesme", db)), false, "kasa kurulu ama kullanımda değil");
    const kurulu = { ok: false, error: "Şubede kurulu kasa var: ülke ve para birimi değişmez (önce kasayı serbest bırakın)" };
    assert.deepEqual(await branches.updateBranch({ id: "cesme", ulke: "KE" }), kurulu);
    assert.deepEqual(profilSutunlari(await branchRow("cesme")), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null]);
    // İş türü de değişmez (K-04): kasa iş türünü kurulumda alır; kurulu ama gün göndermemiş kasada da önce kasa serbest
    // bırakılır. Kimlikli şube, perakendeye geçiş öbür kurallara takılmaz; reddedilen deneme profili ve geçmişi değiştirmez
    const gecmisOnce = await gecmis();
    assert.deepEqual(await branches.updateBranch({ id: "cesme", isTuru: "perakende", sektor: "ev_yasam" }), {
      ok: false,
      error: "Şubede kurulu kasa var: iş türü değişmez (önce kasayı serbest bırakın)",
    });
    assert.deepEqual(profilSutunlari(await branchRow("cesme")), ["TR", "TRY", "kafe", null, "tr", "kendi", null, null]);
    assert.equal(await gecmis(), gecmisOnce);
    // Kurulu kasada da ülkeye dokunmayan profil düzenlemesi ve aynı ülke geçer
    assert.equal((await branches.updateBranch({ id: "cesme", ulke: "TR", dil: "en" })).ok, true);
    assert.equal((await branches.updateBranch({ id: "cesme", dil: "tr" })).ok, true);
    const { releaseTill } = await import("../src/server/asilpos/acilis");
    await releaseTill(db, { branchId: "cesme", by: "test" });
    const r = await branches.updateBranch({ id: "cesme", ulke: "KE" });
    assert.equal(r.ok, true, JSON.stringify(r));
    // Serbest bırakılan şubenin iş türü de değişir
    const tip = await branches.updateBranch({ id: "cesme", isTuru: "perakende", sektor: "ev_yasam" });
    assert.equal(tip.ok, true, JSON.stringify(tip));
    assert.equal((await branchRow("cesme")).businessType, "perakende");
    assert.deepEqual([(await branchRow("cesme")).country, (await branchRow("cesme")).currency], ["KE", "KES"]);

    // Kaydı ve kasası olmayan Türkiye şubesi (kimlikli) Kenya'ya çevrilir: para birimi ülkeden, yemek kartı düşer; geri döner
    assert.equal((await branches.createBranch({ id: "foca", name: "Foça", kind: "fiziksel", posSource: "asilpos", kimlik })).ok, true);
    assert.equal((await branches.updateBranch({ id: "foca", ulke: "KE" })).ok, true);
    let f = await branchRow("foca");
    assert.deepEqual([f.country, f.currency, f.features], ["KE", "KES", []]);
    assert.equal((await branches.updateBranch({ id: "foca", ulke: "TR" })).ok, true);
    f = await branchRow("foca");
    assert.deepEqual([f.country, f.currency], ["TR", "TRY"]);
  });
});
