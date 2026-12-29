// Perakende kataloğu (KP-20; docs/PERAKENDE-KATALOG.md), gerçek Postgres'te, veri katmanının kendisiyle
// (src/server/perakende/katalog.ts):
// - Kenya şubesine üç ürün (iki çeşit aynı grup koduyla, biri barkodsuz); işlem geçmişi ve rev;
// - kapı: Tuzla'ya (kafe) ve "Tümü"ye okuma ve yazma reddedilir; personel hiç erişemez; müdür başka şubenin kataloğunu
//   hiçbir yoldan okuyamaz ve yazamaz; alış maliyeti yalnız yöneticinin yanıtında;
// - tekillik: aynı barkod ve stok kodu şubede ikinci üründe reddedilir (arşivdeki dahil), başka mağazada kabul edilir;
//   eşzamanlı iki oluşturmada tek başarı, öbürü aynı doğal cümle;
// - kurallar: liste fiyatı satış fiyatından küçük olamaz (oluşturma ve yamada), KES'te tam şilin, vergi kodu ülkenin;
// - düzenleme yama: gönderilmeyen alan değişmez, değişiklik yoksa rev artmaz; arşiv ve geri alma;
// - liste: arama (ad, barkod, stok kodu, grup), kategori öneki, durum, sayfa;
// - şube: kataloğu olan şubenin ülkesi, para birimi ve iş türü değişmez, şube silinmez (kataloğu olmayan mağaza değişir);
// - yarış: şube profilinin düzenlemesi ile kataloğun ilk ürünü aynı anda yazılınca biri öbürünü görür; kataloğu olan ama iş
//   türü kafe kalmış şube perakendeye dönebilir;
// - bozuk girdi: görünmeyen ve tam genişlikli karakterli kod, NUL, sonsuz sayfa, geçersiz kimlik doğal yanıt alır;
// - yedek: tablo satırlarıyla yedeğe girer.
// Kafenin çıktısının (Tuzla, Marina) katalog doluyken aynı kaldığı tests/perakende-katalog-sabit-db.test.ts'te.
//
// PERAKENDE_KATALOG_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/perakende-katalog-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq, like } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";
import { kayitKullaniliyor } from "./helpers/kayit-kullaniliyor";

const SERVER_URL = process.env.PERAKENDE_KATALOG_TEST_DATABASE_URL;
const DB_NAME = `lm_perakende_katalog_${process.pid}`;
const ASIL = "asil@ornek.com";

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

/** Kenya mağazaları (açılış kapısı eylemi reddeder: satırlar doğrudan yazılır) */
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: [] as string[] };

describe("perakende kataloğu, veritabanında", { skip: !SERVER_URL && "PERAKENDE_KATALOG_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let k: typeof import("../src/server/perakende/katalog");
  let jar = new Jar();
  const kisi = {} as Record<"ana" | "nairobiMuduru" | "nairobiPersoneli" | "tuzlaMuduru", import("../src/server/perakende/katalog").KatalogKisisi>;
  const urun = { nevresimBej: 0, nevresimGri: 0, havlu: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "perakende-katalog-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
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
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA },
      { id: "eldoret", name: "Eldoret", sortOrder: 7, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: "admin" | "manager" | "staff", branchId: string | null) =>
      (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    kisi.ana = { id: await u("Asıl", ASIL, "admin", null), name: "Asıl", role: "admin", branchId: null };
    kisi.nairobiMuduru = { id: await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi"), name: "Wanjiru", role: "manager", branchId: "nairobi" };
    kisi.nairobiPersoneli = { id: await u("Otieno", "otieno@ornek.com", "staff", "nairobi"), name: "Otieno", role: "staff", branchId: "nairobi" };
    kisi.tuzlaMuduru = { id: await u("Tuzla Müdür", "tzmudur@ornek.com", "manager", "tuzla"), name: "Tuzla Müdür", role: "manager", branchId: "tuzla" };
    k = await import("../src/server/perakende/katalog");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const gecmis = (action: string) => db.select().from(s.activityLog).where(eq(s.activityLog.action, action)).orderBy(desc(s.activityLog.id));

  test("Kenya şubesine üç ürün: iki çeşit aynı grup koduyla, biri barkodsuz; rev 1, işlem geçmişi şubenin", async () => {
    const bej = await k.urunOlustur(kisi.ana, "nairobi", {
      ad: "Duvet Cover Set",
      barkod: "8680000000013",
      sku: "mc-dcs-bej-200",
      grupKodu: "mc-dcs",
      nitelikler: [
        { name: "Colour", value: "Beige" },
        { name: "Size", value: "200x220" },
      ],
      kategoriYolu: "Bedroom > Bed Linen > Duvet Covers",
      fiyat: 1_990_00,
      listeFiyati: 2_840_00,
      vergiKodu: "B",
      alisMaliyeti: 820_00,
      menseUlke: "TR",
      ambalajBirimi: "BX",
      miktarBirimi: "U",
      siniflandirmaKodu: "5021151600",
    });
    assert.deepEqual(bej.uyarilar, []);
    const gri = await k.urunOlustur(kisi.ana, "nairobi", {
      ad: "Duvet Cover Set",
      barkod: "8680000000020",
      sku: "MC-DCS-GRI-200",
      grupKodu: "MC-DCS",
      nitelikler: [
        { name: "Colour", value: "Grey" },
        { name: "Size", value: "200x220" },
      ],
      kategoriYolu: "Bedroom > Bed Linen > Duvet Covers",
      fiyat: 1_990_00,
      listeFiyati: 2_840_00,
    });
    // Barkodsuz ürün; mağazanın kendi stok koduyla, satış birimi takım
    const havlu = await k.urunOlustur(kisi.nairobiMuduru, "nairobi", { ad: "Bath Towel Set", sku: "mc-bts-01", kategoriYolu: "Bathroom > Towels", satisBirimi: "takim", fiyat: 890_00 });
    urun.nevresimBej = bej.urun.id;
    urun.nevresimGri = gri.urun.id;
    urun.havlu = havlu.urun.id;
    assert.deepEqual(
      [bej.urun, gri.urun, havlu.urun].map((x) => [x.subeId, x.barkod, x.sku, x.grupKodu, x.satisBirimi, x.fiyat, x.listeFiyati, x.vergiKodu, x.aktif, x.arsivlendi, x.rev]),
      [
        ["nairobi", "8680000000013", "MC-DCS-BEJ-200", "MC-DCS", "adet", 199_000, 284_000, "B", true, null, 1],
        ["nairobi", "8680000000020", "MC-DCS-GRI-200", "MC-DCS", "adet", 199_000, 284_000, null, true, null, 1],
        ["nairobi", null, "MC-BTS-01", null, "takim", 89_000, null, null, true, null, 1],
      ],
    );
    assert.deepEqual(bej.urun.nitelikler, [
      { name: "Colour", value: "Beige" },
      { name: "Size", value: "200x220" },
    ]);
    assert.deepEqual([bej.urun.menseUlke, bej.urun.ambalajBirimi, bej.urun.miktarBirimi, bej.urun.siniflandirmaKodu], ["TR", "BX", "U", "5021151600"]);
    const [satir] = await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, havlu.urun.id));
    assert.deepEqual([satir.olusturanId, satir.guncelleyenId], [kisi.nairobiMuduru.id, kisi.nairobiMuduru.id]);
    const eklendi = await gecmis("Perakende ürünü eklendi");
    assert.equal(eklendi.length, 3);
    assert.ok(eklendi.every((r) => r.branchId === "nairobi"));
    assert.deepEqual(
      eklendi.map((r) => [r.userName, r.detail]).reverse(),
      [
        ["Asıl", "Duvet Cover Set (8680000000013): fiyat 1.990 KES, liste fiyatı 2.840 KES"],
        ["Asıl", "Duvet Cover Set (8680000000020): fiyat 1.990 KES, liste fiyatı 2.840 KES"],
        ["Wanjiru", "Bath Towel Set (MC-BTS-01): fiyat 890 KES"],
      ],
    );
  });

  test("kapı: Tuzla (kafe) ve Tümü reddedilir; personel hiç erişemez; bilinmeyen şube", async () => {
    await red(k.urunOlustur(kisi.ana, "tuzla", { ad: "Latte", fiyat: 10_000 }), k.KATALOG_PERAKENDE_DEGIL);
    await red(k.katalogListele(kisi.ana, "tuzla"), k.KATALOG_PERAKENDE_DEGIL);
    await red(k.katalogListele(kisi.ana, "marina"), k.KATALOG_PERAKENDE_DEGIL);
    await red(k.urunOlustur(kisi.ana, "hepsi", { ad: "Towel", fiyat: 10_000 }), k.KATALOG_TUMU);
    await red(k.katalogListele(kisi.ana, "hepsi"), k.KATALOG_TUMU);
    await red(k.katalogListele(kisi.ana, ""), k.KATALOG_TUMU);
    await red(k.katalogListele(kisi.ana, "lamu"), "Şube bulunamadı");
    const p = kisi.nairobiPersoneli;
    await red(k.katalogListele(p, "nairobi"), k.KATALOG_YETKI_YOK);
    await red(k.barkodlaBul(p, "nairobi", "8680000000013"), k.KATALOG_YETKI_YOK);
    await red(k.urunGetir(p, "nairobi", urun.havlu), k.KATALOG_YETKI_YOK);
    await red(k.urunOlustur(p, "nairobi", { ad: "Towel", fiyat: 10_000 }), k.KATALOG_YETKI_YOK);
    await red(k.urunGuncelle(p, "nairobi", urun.havlu, { fiyat: 1 }), k.KATALOG_YETKI_YOK);
    await red(k.urunArsivle(p, "nairobi", urun.havlu, true), k.KATALOG_YETKI_YOK);
    // Tuzla'nın kafe tablolarına hiçbir şey yazılmadı
    assert.equal((await db.select().from(s.products)).length, 0);
    assert.equal((await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "tuzla"))).length, 0);
  });

  test("müdür başka şubenin kataloğunu hiçbir yoldan okuyamaz ve yazamaz; kendi şubesinde okur ve yazar", async () => {
    const yabanci = await k.urunOlustur(kisi.ana, "mombasa", { ad: "Pillow", barkod: "8680000000037", fiyat: 450_00, alisMaliyeti: 200_00 });
    const m = kisi.nairobiMuduru;
    const cumle = "Bu katalog Mombasa şubesinin; hesabınız Nairobi şubesinde";
    await red(k.katalogListele(m, "mombasa"), cumle);
    await red(k.barkodlaBul(m, "mombasa", "8680000000037"), cumle);
    await red(k.urunGetir(m, "mombasa", yabanci.urun.id), cumle);
    await red(k.urunOlustur(m, "mombasa", { ad: "Towel", fiyat: 10_000 }), cumle);
    await red(k.urunGuncelle(m, "mombasa", yabanci.urun.id, { fiyat: 1_00 }), cumle);
    await red(k.urunArsivle(m, "mombasa", yabanci.urun.id, true), cumle);
    // Kendi şubesinin adresiyle başka şubenin ürünü de okunmaz (kimlik şubeyle birlikte aranır)
    assert.equal(await k.urunGetir(m, "nairobi", yabanci.urun.id), null);
    await red(k.urunGuncelle(m, "nairobi", yabanci.urun.id, { fiyat: 1_00 }), "Ürün bu şubenin kataloğunda yok");
    await red(k.urunArsivle(m, "nairobi", yabanci.urun.id, true), "Ürün bu şubenin kataloğunda yok");
    assert.equal(await k.barkodlaBul(m, "nairobi", "8680000000037"), null);
    // Kafe müdürü mağazanın kataloğunu açamaz
    await red(k.katalogListele(kisi.tuzlaMuduru, "nairobi"), "Bu katalog Nairobi şubesinin; hesabınız Tuzla şubesinde");
    const [r] = await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, yabanci.urun.id));
    assert.deepEqual([r.fiyat, r.rev, r.arsivlendiAt], [450_00, 1, null], "yabancı ürün değişmedi");
    // Kendi şubesi
    assert.equal((await k.katalogListele(m, "nairobi")).toplam, 3);
  });

  test("alış maliyeti yalnız yöneticinin yanıtında; müdür yazamaz, yanıtında anahtar yok", async () => {
    const yonetici = await k.urunGetir(kisi.ana, "nairobi", urun.nevresimBej);
    assert.equal(yonetici?.alisMaliyeti, 820_00);
    const mudur = await k.urunGetir(kisi.nairobiMuduru, "nairobi", urun.nevresimBej);
    assert.ok(mudur, "müdür kendi ürününü okur");
    assert.equal("alisMaliyeti" in mudur, false);
    assert.equal(JSON.stringify(mudur).includes("82000"), false);
    for (const x of (await k.katalogListele(kisi.nairobiMuduru, "nairobi")).urunler) assert.equal("alisMaliyeti" in x, false);
    assert.equal("alisMaliyeti" in (await k.barkodlaBul(kisi.nairobiMuduru, "nairobi", "8680000000013"))!, false);
    await red(k.urunGuncelle(kisi.nairobiMuduru, "nairobi", urun.nevresimBej, { alisMaliyeti: 1 }), "Alış maliyetini yalnız yönetici yazar");
    await red(k.urunOlustur(kisi.nairobiMuduru, "nairobi", { ad: "Towel", fiyat: 100_00, alisMaliyeti: 1 }), "Alış maliyetini yalnız yönetici yazar");
    const yaz = await k.urunGuncelle(kisi.nairobiMuduru, "nairobi", urun.nevresimBej, { ad: "Duvet Cover Set" });
    assert.equal("alisMaliyeti" in yaz.urun, false);
    assert.equal(yaz.urun.rev, 1, "değişiklik yok: yazım yok");
  });

  test("tekillik: aynı barkod ve stok kodu şubede ikinci üründe reddedilir, başka mağazada kabul edilir", async () => {
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Duvet Cover Copy", barkod: " 868 0000 000013 ", fiyat: 100_00 }), "Bu barkod bu şubede başka bir üründe: Duvet Cover Set");
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel Copy", sku: "MC-BTS-01 ", fiyat: 100_00 }), "Bu stok kodu (SKU) bu şubede başka bir üründe: Bath Towel Set");
    await red(k.urunGuncelle(kisi.ana, "nairobi", urun.havlu, { barkod: "8680000000020" }), "Bu barkod bu şubede başka bir üründe: Duvet Cover Set");
    const baska = await k.urunOlustur(kisi.ana, "mombasa", { ad: "Duvet Cover Set", barkod: "8680000000013", sku: "MC-DCS-BEJ-200", fiyat: 2_100_00 });
    assert.equal(baska.urun.subeId, "mombasa");
    // Veritabanının kendi kısıtı da (uygulama atlanırsa)
    await assert.rejects(
      db.insert(s.perakendeUrunler).values({ branchId: "nairobi", ad: "Doğrudan", barkod: "8680000000013", fiyat: 1 }),
      (e: Error & { cause?: { constraint_name?: string } }) => e.cause?.constraint_name === "perakende_urunler_barkod_uq",
    );
    // Kendi barkodunu yeniden göndermek çakışma değil
    const ayni = await k.urunGuncelle(kisi.ana, "nairobi", urun.nevresimBej, { barkod: "8680000000013", fiyat: 1_990_00 });
    assert.equal(ayni.urun.rev, 1);
  });

  test("eşzamanlı iki oluşturma (aynı barkod): tek başarı, öbürü aynı doğal cümle", async () => {
    for (let tur = 0; tur < 5; tur++) {
      const barkod = `86800000010${tur}`;
      const sonuc = await Promise.allSettled([
        k.urunOlustur(kisi.ana, "nairobi", { ad: `Yarış A${tur}`, barkod, fiyat: 100_00 }),
        k.urunOlustur(kisi.ana, "nairobi", { ad: `Yarış B${tur}`, barkod, fiyat: 100_00 }),
      ]);
      const basari = sonuc.filter((x) => x.status === "fulfilled") as PromiseFulfilledResult<{ urun: { ad: string } }>[];
      const ret = sonuc.filter((x) => x.status === "rejected") as PromiseRejectedResult[];
      assert.equal(basari.length, 1, `tur ${tur}`);
      assert.equal(ret[0].reason.constructor.name, "UserError", ret[0].reason.message);
      assert.equal(ret[0].reason.message, `Bu barkod bu şubede başka bir üründe: ${basari[0].value.urun.ad}`);
      assert.equal((await db.select().from(s.perakendeUrunler).where(and(eq(s.perakendeUrunler.branchId, "nairobi"), eq(s.perakendeUrunler.barkod, barkod)))).length, 1);
    }
  });

  test("kurallar: liste fiyatı satış fiyatından küçük olamaz (oluşturma ve yama), KES'te tam şilin, vergi kodu ülkenin", async () => {
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", fiyat: 500_00, listeFiyati: 400_00 }), "Liste fiyatı satış fiyatından küçük olamaz");
    await red(k.urunGuncelle(kisi.ana, "nairobi", urun.nevresimBej, { fiyat: 3_000_00 }), "Liste fiyatı satış fiyatından küçük olamaz");
    await red(k.urunGuncelle(kisi.ana, "nairobi", urun.nevresimBej, { listeFiyati: 1_000_00 }), "Liste fiyatı satış fiyatından küçük olamaz");
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", fiyat: 500_50 }), "Fiyat tam KES olmalı (bu para biriminde kuruş yok)");
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", fiyat: 500_00, vergiKodu: "D" }), "Vergi kodu B, C, A kodlarından biri olmalı (boşsa şubenin varsayılanı B)");
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", fiyat: 500_00, satisBirimi: "kutu" as never }), /^Satış birimi adet, cift/);
    const c = await k.urunOlustur(kisi.ana, "nairobi", { ad: "Baby Blanket", fiyat: 650_00, vergiKodu: "c", barkod: "4006381333932" });
    assert.equal(c.urun.vergiKodu, "C");
    // Sağlaması tutmayan barkod reddedilmez, uyarı döner
    assert.deepEqual(c.uyarilar, ["4006381333932 barkodunun sağlama hanesi tutmuyor (EAN-13): yanlış yazılmış olabilir, etiketiyle karşılaştırın"]);
    // Liste fiyatını kaldırıp fiyatı yükseltmek tek yamada geçer
    const tek = await k.urunGuncelle(kisi.ana, "nairobi", c.urun.id, { fiyat: 700_00, listeFiyati: null });
    assert.deepEqual([tek.urun.fiyat, tek.urun.listeFiyati, tek.urun.rev], [700_00, null, 2]);
    // Veritabanının kısıtı da liste fiyatını denetler
    await assert.rejects(
      db.insert(s.perakendeUrunler).values({ branchId: "nairobi", ad: "Doğrudan", fiyat: 100, listeFiyati: 50 }),
      (e: Error & { cause?: { constraint_name?: string } }) => e.cause?.constraint_name === "perakende_urunler_fiyat_ck",
    );
  });

  test("yama: gönderilmeyen alan değişmez; fiyat değişince rev artar ve işlem geçmişine eski → yeni yazılır", async () => {
    const once = (await k.urunGetir(kisi.ana, "nairobi", urun.nevresimGri))!;
    const r = await k.urunGuncelle(kisi.nairobiMuduru, "nairobi", urun.nevresimGri, { fiyat: 1_790_00 });
    assert.equal(r.urun.rev, once.rev + 1);
    assert.equal(r.urun.fiyat, 1_790_00);
    // Müdürün yanıtı: alış maliyeti yok; fiyat, rev ve güncelleme anı dışında her alan aynen
    const obur = (u: Record<string, unknown>) => Object.fromEntries(Object.entries(u).filter(([a]) => !["fiyat", "rev", "guncellendi", "alisMaliyeti"].includes(a)));
    assert.deepEqual(obur({ ...r.urun }), obur({ ...once }), "öbür alanlar aynen");
    const [satir] = await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, urun.nevresimGri));
    assert.deepEqual([satir.guncelleyenId, satir.olusturanId], [kisi.nairobiMuduru.id, kisi.ana.id]);
    const [fiyatKaydi] = await gecmis("Perakende fiyatı değişti");
    assert.deepEqual([fiyatKaydi.userName, fiyatKaydi.branchId, fiyatKaydi.detail], ["Wanjiru", "nairobi", "Duvet Cover Set (8680000000020): fiyat 1.990 KES → 1.790 KES"]);
    // Öbür alanlar ayrı satırda, alan adlarıyla
    const n = await k.urunGuncelle(kisi.ana, "nairobi", urun.nevresimGri, { kategoriYolu: ["Bedroom", "Bed Linen", "Duvet Sets"], aktif: false });
    assert.equal(n.urun.rev, once.rev + 2);
    const [guncel] = await gecmis("Perakende ürünü güncellendi");
    assert.equal(guncel.detail, "Duvet Cover Set (8680000000020): kategori, satış durumu");
    // Aynı değerlerle yama yazmaz
    const ayni = await k.urunGuncelle(kisi.ana, "nairobi", urun.nevresimGri, { kategoriYolu: "Bedroom > Bed Linen > Duvet Sets", aktif: false });
    assert.equal(ayni.urun.rev, once.rev + 2);
    assert.equal((await gecmis("Perakende ürünü güncellendi")).length, 1);
  });

  test("arşiv ve geri alma: liste dışı kalır, barkodu tutar (yeni ürün alamaz), geri alınınca çakışmaz; rev ve işlem geçmişi", async () => {
    const a = await k.urunArsivle(kisi.ana, "nairobi", urun.havlu, true);
    assert.ok(a.arsivlendi, "arşiv anı");
    assert.equal(a.rev, 2);
    const acik = await k.katalogListele(kisi.ana, "nairobi");
    assert.equal(acik.urunler.some((x) => x.id === urun.havlu), false);
    assert.deepEqual((await k.katalogListele(kisi.ana, "nairobi", { durum: "arsiv" })).urunler.map((x) => x.id), [urun.havlu]);
    assert.equal((await k.urunGetir(kisi.ana, "nairobi", urun.havlu))?.arsivlendi, a.arsivlendi);
    // Arşivdeki ürünün stok kodu tekilliğe girer
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel New", sku: "MC-BTS-01", fiyat: 100_00 }), "Bu stok kodu (SKU) bu şubede başka bir üründe: Bath Towel Set");
    await red(k.urunGuncelle(kisi.ana, "nairobi", urun.havlu, { fiyat: 900_00 }), "Ürün arşivde: önce arşivden geri alın");
    // İkinci arşiv yazmaz
    assert.equal((await k.urunArsivle(kisi.ana, "nairobi", urun.havlu, true)).rev, 2);
    const g = await k.urunArsivle(kisi.nairobiMuduru, "nairobi", urun.havlu, false);
    assert.deepEqual([g.arsivlendi, g.rev], [null, 3]);
    assert.deepEqual(
      (await db.select().from(s.activityLog).where(like(s.activityLog.action, "Perakende ürünü arşiv%")).orderBy(s.activityLog.id)).map((r) => [r.action, r.userName, r.detail]),
      [
        ["Perakende ürünü arşivlendi", "Asıl", "Bath Towel Set (MC-BTS-01)"],
        ["Perakende ürünü arşivden alındı", "Wanjiru", "Bath Towel Set (MC-BTS-01)"],
      ],
    );
  });

  test("liste: arama (ad, barkod, stok kodu başı, grup), kategori öneki, durum ve sayfa; ada göre sıralı", async () => {
    const ad = (x: { urunler: { ad: string; id: number }[] }) => x.urunler.map((u) => u.id);
    const L = (o: Parameters<typeof k.katalogListele>[2]) => k.katalogListele(kisi.ana, "nairobi", o);
    assert.deepEqual(ad(await L({ arama: "duvet" })), [urun.nevresimBej, urun.nevresimGri]);
    assert.deepEqual(ad(await L({ arama: "868 0000 000020" })), [urun.nevresimGri]);
    assert.deepEqual(ad(await L({ arama: "mc-dcs-g" })), [urun.nevresimGri]);
    assert.deepEqual(ad(await L({ arama: "MC-DCS" })), [urun.nevresimBej, urun.nevresimGri]);
    assert.deepEqual(ad(await L({ arama: "%" })), [], "joker karakter kaçar");
    assert.deepEqual(ad(await L({ kategori: "Bedroom" })), [urun.nevresimBej, urun.nevresimGri]);
    assert.deepEqual(ad(await L({ kategori: "Bedroom > Bed Linen > Duvet Sets" })), [urun.nevresimGri]);
    assert.deepEqual(ad(await L({ kategori: "Bed" })), [], "önek tam seviyeyle");
    assert.deepEqual(ad(await L({ durum: "satis_disi" })), [urun.nevresimGri]);
    assert.ok(!ad(await L({ durum: "satista" })).includes(urun.nevresimGri));
    const tum = await L({ durum: "hepsi", sayfaBoyu: 2 });
    const ikinci = await L({ durum: "hepsi", sayfaBoyu: 2, sayfa: 2 });
    assert.equal(tum.urunler.length, 2);
    assert.equal(tum.toplam, ikinci.toplam);
    assert.equal(new Set([...ad(tum), ...ad(ikinci)]).size, 4);
    const sirali = (await L({ durum: "hepsi", sayfaBoyu: 200 })).urunler.map((u) => u.ad);
    assert.deepEqual(sirali, [...sirali].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
    await red(L({ durum: "silinmis" as never }), "Bilinmeyen durum süzgeci");
    // Barkodla bulma okutulan metni kasanın kuralıyla çevirir
    assert.equal((await k.barkodlaBul(kisi.ana, "nairobi", " 8680000000013 "))?.id, urun.nevresimBej);
    assert.equal(await k.barkodlaBul(kisi.ana, "nairobi", "0000000000000"), null);
  });

  test("şube: kataloğu olan şubenin ülkesi, para birimi ve iş türü değişmez ve şube silinmez; kataloğu olmayan mağaza değişir", async () => {
    const dal = await import("../src/server/auth/dal");
    const branches = await import("../src/server/actions/branches");
    const [ana] = await db.select().from(s.users).where(eq(s.users.id, kisi.ana.id));
    jar = new Jar();
    await dal.startYonetimSession(ana);
    const kilit = { ok: false, error: "Şubenin perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez" };
    assert.deepEqual(await branches.updateBranch({ id: "nairobi", isTuru: "kafe" }), kilit);
    assert.deepEqual(await branches.updateBranch({ id: "mombasa", isTuru: "kafe" }), kilit);
    // Ülkeye ve iş türüne dokunmayan düzenleme geçer
    assert.equal((await branches.updateBranch({ id: "nairobi", dil: "tr" })).ok, true);
    assert.equal((await branches.updateBranch({ id: "nairobi", dil: "en" })).ok, true);
    // Kataloğu olmayan mağaza (Kisumu) kafeye döner
    assert.equal((await branches.updateBranch({ id: "kisumu", isTuru: "kafe" })).ok, true);
    const [n] = await db.select().from(s.branches).where(eq(s.branches.id, "nairobi"));
    assert.deepEqual([n.country, n.currency, n.businessType], ["KE", "KES", "perakende"]);
    // Yalnız kataloğu olan şube (Eldoret: başka kaydı yok) silinmez; arşivlenmiş ürün de sayılır
    const e = await k.urunOlustur(kisi.ana, "eldoret", { ad: "Cushion", fiyat: 300_00 });
    await k.urunArsivle(kisi.ana, "eldoret", e.urun.id, true);
    // Kaydı olan şube hemen silinmez: Silinenler'e taşıma gerekir (docs/SUBE.md › Şube işlemleri › Silme). Kayıt sayısı
    // artık ürünün geçmiş satırlarını da sayar (branchUsageCount perakende_urun_gecmisi): 1 ürün + 2 geçmiş satırı
    assert.deepEqual(await branches.deleteBranch({ id: "eldoret" }), { ok: true, data: { id: "eldoret", silindi: false, tasimaGerekir: true, kayit: 3 } });
    assert.equal((await db.select().from(s.branches).where(eq(s.branches.id, "eldoret"))).length, 1);
    // Veritabanı da durdurur
    await assert.rejects(db.delete(s.branches).where(eq(s.branches.id, "eldoret")), kayitKullaniliyor);
    // Kapalı mağazanın kataloğu okunur, yazılmaz
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "eldoret"));
    assert.equal((await k.katalogListele(kisi.ana, "eldoret", { durum: "hepsi" })).toplam, 1);
    await red(k.urunOlustur(kisi.ana, "eldoret", { ad: "Cushion 2", fiyat: 300_00 }), k.KATALOG_SUBE_KAPALI);
  });

  test("tekillik: aynı barkodun görünmeyen karakterli ya da tam genişlikli yazımı yeni ürün açamaz", async () => {
    const gorunmez = "Barkodda görünmeyen bir karakter var (kopyalanan metinde olur): kodu yeniden yazın";
    for (const c of ["\u200b", "\u200c", "\u2060", "\u00ad", "\u200f"]) {
      await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Kopya", barkod: `8680000000013${c}`, fiyat: 100_00 }), gorunmez);
      await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Kopya", barkod: `${c}8680000000013`, fiyat: 100_00 }), gorunmez);
    }
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Kopya", barkod: "８６８００００００００１３", fiyat: 100_00 }), /^Barkodda tam genişlikli/);
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Kopya", sku: "MC-DCS-BEJ-200\u200b", fiyat: 100_00 }), /^Stok kodunda \(SKU\) görünmeyen/);
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Kopya", sku: "ＭＣ-DCS-BEJ-200", fiyat: 100_00 }), /^Stok kodunda \(SKU\) tam genişlikli/);
    await red(k.urunGuncelle(kisi.ana, "nairobi", urun.havlu, { barkod: "8680000000013\u00ad" }), gorunmez);
    assert.equal((await db.select().from(s.perakendeUrunler).where(like(s.perakendeUrunler.ad, "Kopya%"))).length, 0);
    // Okutulan ya da kopyalanan barkod görünmeyen karakteriyle de bulunur
    assert.equal((await k.barkodlaBul(kisi.ana, "nairobi", "\u200b8680000000013\u00ad"))?.id, urun.nevresimBej);
  });

  test("kategori tek yazımla: yeni ürün ve düzenleme mağazadaki yazımı alır; başka mağazanınki karışmaz; tek ürünün yazımı düzeltilir", async () => {
    await db.insert(s.branches).values({ id: "kitale", name: "Kitale", sortOrder: 41, ...MAGAZA });
    const yeni = async (ad: string, kategoriYolu: string | null) => (await k.urunOlustur(kisi.ana, "kitale", { ad, fiyat: 100_00, kategoriYolu }, db)).urun;
    const ilk = await yeni("Sheet", "Dining > Table Linen");
    const iki = await yeni("Runner", "dining > TABLE LINEN > Runners");
    assert.equal(iki.kategoriYolu, "Dining > Table Linen > Runners");
    const uc = await yeni("Napkin", null);
    const d = await k.urunGuncelle(kisi.ana, "kitale", uc.id, { kategoriYolu: "DINING" }, db);
    assert.equal(d.urun.kategoriYolu, "Dining");
    const tek = await yeni("Lamp", "lighting");
    assert.equal((await k.urunGuncelle(kisi.ana, "kitale", tek.id, { kategoriYolu: "Lighting" }, db)).urun.kategoriYolu, "Lighting", "kendi yazımı sayılmaz");
    assert.equal((await k.urunGuncelle(kisi.ana, "kitale", ilk.id, { kategoriYolu: "Dining > table linen" }, db)).urun.kategoriYolu, "Dining > Table Linen");
  });

  test("bozuk girdi ham veritabanı hatasına düşmez: NUL, sonsuz sayfa, geçersiz kimlik", async () => {
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Tow\u0000el", fiyat: 100_00 }), "Ürün adında yazdırılamayan karakter var");
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", sku: "MC\u0000X", fiyat: 100_00 }), /^Stok kodunda \(SKU\) görünmeyen/);
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", grupKodu: "MC\u0000X", fiyat: 100_00 }), /^Grup kodunda görünmeyen/);
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", kategoriYolu: "Bath > T\u0000", fiyat: 100_00 }), "Kategori adında yazdırılamayan karakter var");
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", nitelikler: [{ name: "Colour", value: "Wh\u0000ite" }], fiyat: 100_00 }), "Nitelikte yazdırılamayan karakter var");
    // Eşi olmayan vekil karakter jsonb'ye ham hata olarak düşmez, doğal cümle alır
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Towel", nitelikler: [{ name: "Colour", value: "Be\ud800" }], fiyat: 100_00 }), "Nitelikte yazdırılamayan karakter var");
    await red(k.urunGuncelle(kisi.ana, "nairobi", urun.havlu, { ad: "Bath\u0000" }), "Ürün adında yazdırılamayan karakter var");
    await red(k.katalogListele(kisi.ana, "nairobi", { kategori: "Bedroom\u0000" }), "Kategori adında yazdırılamayan karakter var");
    // Arama ve barkodla bulma NUL'u atar
    assert.deepEqual((await k.katalogListele(kisi.ana, "nairobi", { arama: "duv\u0000et" })).urunler.map((u) => u.id), [urun.nevresimBej, urun.nevresimGri]);
    assert.equal((await k.barkodlaBul(kisi.ana, "nairobi", "8680000000013\u0000"))?.id, urun.nevresimBej);
    assert.equal(await k.barkodlaBul(kisi.ana, "nairobi", "\u0000"), null);
    // Sayfa: sonsuz ve sayı olmayan varsayılana, çok büyük sınıra iner
    for (const sayfa of [Infinity, -Infinity, NaN]) assert.equal((await k.katalogListele(kisi.ana, "nairobi", { sayfa })).sayfa, 1, String(sayfa));
    assert.equal((await k.katalogListele(kisi.ana, "nairobi", { sayfaBoyu: Infinity })).sayfaBoyu, k.SAYFA_BOYU);
    const uzak = await k.katalogListele(kisi.ana, "nairobi", { sayfa: 1e300 });
    assert.deepEqual([uzak.sayfa, uzak.urunler.length], [k.SAYFA_EN_COK, 0]);
    // Şube kimliğinde NUL: şube yoktur (ham veritabanı hatası değil)
    await red(k.katalogListele(kisi.ana, "nairobi\u0000"), "Şube bulunamadı");
    await red(k.urunOlustur(kisi.ana, "\u0000", { ad: "Towel", fiyat: 100_00 }), "Şube bulunamadı");
    // Kimlik: kesirli, sonsuz, NaN ya da integer sütuna sığmayan ürün yoktur
    for (const id of [NaN, Infinity, 1.5, 0, -3, 2 ** 40]) {
      assert.equal(await k.urunGetir(kisi.ana, "nairobi", id), null, String(id));
      await red(k.urunGuncelle(kisi.ana, "nairobi", id, { fiyat: 100_00 }), "Ürün bu şubenin kataloğunda yok");
      await red(k.urunArsivle(kisi.ana, "nairobi", id, true), "Ürün bu şubenin kataloğunda yok");
    }
  });

  test("yarış: iş türü kafeye dönerken kataloğa ilk ürün yazılamaz; ilk ürün önce yazılırsa iş türü değişmez", async () => {
    const branches = await import("../src/server/actions/branches");
    await db.insert(s.branches).values([
      { id: "garissa", name: "Garissa", sortOrder: 8, ...MAGAZA },
      { id: "nakuru", name: "Nakuru", sortOrder: 9, ...MAGAZA },
    ]);
    const dis = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    /** Test veritabanında satır kilidi bekleyen bir bağlantı olana dek bekler */
    const bekleyen = async () => {
      for (let i = 0; i < 200; i++) {
        const [r] = await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`;
        if (r.n > 0) return;
        await new Promise((ok) => setTimeout(ok, 25));
      }
      assert.fail("kilit bekleyen bağlantı yok");
    };
    try {
      // 1) Şube düzenlemesi şube satırını tuttu (iş türü kafeye dönüyor); katalog yazımı kapıyı geçmişken bekler, sonra
      // şubenin güncel hâlini görür ve reddedilir
      let yazim: Promise<unknown> = Promise.resolve();
      await dis.begin(async (tx) => {
        await tx`select id from branches where id = 'garissa' for update`;
        yazim = k.urunOlustur(kisi.ana, "garissa", { ad: "Yarış", barkod: "8680000000501", fiyat: 100_00 });
        yazim.catch(() => {});
        await bekleyen();
        await tx`update branches set business_type = 'kafe', sector = null where id = 'garissa'`;
      });
      await red(yazim, k.KATALOG_PERAKENDE_DEGIL);
      assert.equal((await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "garissa"))).length, 0);
      // 2) Katalog yazımı şube satırını tuttu (ilk ürün yazılıyor); şube düzenlemesi denetimi geçmişken bekler, sonra ilk
      // ürünü görür ve iş türü değişmez
      let duzenleme: Promise<unknown> = Promise.resolve();
      await dis.begin(async (tx) => {
        await tx`select id from branches where id = 'nakuru' for share`;
        duzenleme = branches.updateBranch({ id: "nakuru", isTuru: "kafe" });
        await bekleyen();
        await tx`insert into perakende_urunler (branch_id, ad, fiyat) values ('nakuru', 'Yarış', 10000)`;
      });
      assert.deepEqual(await duzenleme, { ok: false, error: "Şubenin perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez" });
      const [n] = await db.select().from(s.branches).where(eq(s.branches.id, "nakuru"));
      assert.deepEqual([n.businessType, n.country, n.currency], ["perakende", "KE", "KES"]);
    } finally {
      await dis.end();
    }
  });

  test("şube: kataloğu olan ama iş türü kafe kalmış şube perakendeye döner (çıkış yolu); geri kafeye dönemez", async () => {
    const branches = await import("../src/server/actions/branches");
    await db.insert(s.branches).values({ id: "malindi", name: "Malindi", sortOrder: 10, ...MAGAZA, businessType: "kafe", sector: null });
    await db.insert(s.perakendeUrunler).values({ branchId: "malindi", ad: "Eski", fiyat: 100_00 });
    const kilit = { ok: false, error: "Şubenin perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez" };
    assert.deepEqual(await branches.updateBranch({ id: "malindi", ulke: "TR" }), kilit);
    assert.deepEqual(await branches.updateBranch({ id: "malindi", isTuru: "perakende", sektor: "ev_yasam" }), { ok: true, data: { id: "malindi" } });
    assert.equal((await k.katalogListele(kisi.ana, "malindi")).toplam, 1, "katalog yeniden açılır");
    assert.deepEqual(await branches.updateBranch({ id: "malindi", isTuru: "kafe" }), kilit);
  });

  test("yedek: tablo satırlarıyla tam yedeğe girer (alış maliyeti dahil)", async () => {
    const { backupLines } = await import("../src/server/backup/core");
    const it = backupLines(db.$client, { documents: false, createdBy: "test", app: "test" });
    let tablo = false;
    let satir = 0;
    let maliyet = false;
    let simdiki = "";
    for (;;) {
      const r = await it.next();
      if (r.done) {
        assert.equal(r.value.tables.perakende_urunler, satir);
        break;
      }
      const x = JSON.parse(r.value) as { table?: string; columns?: string[]; r?: Record<string, unknown> };
      if (x.table) {
        simdiki = x.table;
        if (x.table === "perakende_urunler") {
          tablo = true;
          assert.ok(x.columns?.includes("alis_maliyeti") && x.columns.includes("nitelikler") && x.columns.includes("barkod"));
        }
      } else if (x.r && simdiki === "perakende_urunler") {
        satir++;
        if (x.r.alis_maliyeti === 82_000) maliyet = true;
      }
    }
    assert.ok(tablo, "tablo yedekte yok");
    assert.equal(satir, (await db.select().from(s.perakendeUrunler)).length);
    assert.ok(maliyet, "alış maliyeti yedekte");
  });
});
