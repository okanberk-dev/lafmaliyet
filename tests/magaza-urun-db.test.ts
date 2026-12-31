// Mağazanın Ürünler ve Ürün bul ekranları (KP-23; docs/PERAKENDE-KATALOG.md §9), gerçek Postgres'te, veri katmanı ve sunucu
// eylemleriyle (oturum çereziyle):
// - liste: arama (ad içerir, barkod tam, stok kodu öneki, grup kodu tam), durum ve kategori öneki, 50'lik sayfa, ağaç sayıları;
//   müdürün yanıtında alış maliyeti anahtarı hiç yok, yöneticininkinde var;
// - kapı: personel Ürünler'in eylemlerine giremez (yönlendirilir) ama Ürün bul'u açar; Ürün bul'un yanıtında maliyet yok;
//   başka şube, kafe, "Tümü" ve kapalı şube (yazım) reddedilir;
// - son bilinen stok kasanın gerçek özetinden, anıyla; gerçek özet hiç yoksa deneme özetinden, `deneme` işaretiyle; ikisi de
//   yoksa "bildirilmedi"; stok kapalı şubede "kapali"; kör sayım: açık tam sayımda personelin yanıtında adet yok, müdür görür; kategori sayımı kapsadığını ve kendisine
//   okutulan kapsam dışı ürünü gizler; Ürünler'in kutusunda stok kodu doğrudan açmaz, Ürün bul'da açar;
// - toplu işlem: önizleme = uygulama; değişen üründe rev + 1, değişmeyende aynı; ürün başına geçmiş ve bir özet satırı;
// - yarış: aynı önizlemeyle iki uygulama (art arda ve aynı anda) tek kez yazar; önizlemeden sonra formla değişen ürün
//   atlanır ve bildirilir; toplu işlemden sonra eski rev'le form kaydı "Ürün siz düzenlerken değişti";
// - arama: harf katlaması, eşanlamlılar (saf kuralla aynı sonuç), Türkçe sıra, aramaya uyan kategori sayaçları ve Ürün bul'un
//   ad araması (maliyet yok, kör sayımda adet yok, ilk 20);
// - ürün geçmişi: eklendi, fiyat eski → yeni, güncellendi, arşiv ve geri alma.
// Kafenin çıktısının aynı kaldığı tests/perakende-katalog-sabit-db.test.ts'te (değişmedi).
//
// MAGAZA_URUN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-urun-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MAGAZA_URUN_TEST_DATABASE_URL;
const DB_NAME = `lm_magaza_urun_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const BASE = `https://${HOST}`;
const KASA = "KASA-0001-urunekrani";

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
  delete(name: string) {
    this.values.delete(name);
  }
}

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("mağazanın ürün ekranları, veritabanında", { skip: !SERVER_URL && "MAGAZA_URUN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let k: typeof import("../src/server/perakende/katalog");
  let bul: typeof import("../src/server/perakende/urun-bul");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let eylem: typeof import("../src/server/actions/magaza-urun");
  const jar = new Jar();
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "mombasaMuduru" | "tuzlaMuduru" | "eldoretMuduru", Kisi>;
  const urun = { bej: 0, gri: 0, beyaz: 0, havlu: 0, perde: 0, eski: 0, kisumu: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "urun-ekrani-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test", host: HOST, origin: BASE }) });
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
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA, features: ["barkod", "varyant"] },
      { id: "eldoret", name: "Eldoret", sortOrder: 7, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", ASIL, "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    kisi.tuzlaMuduru = await u("Ayşe", "ayse@ornek.com", "manager", "tuzla");
    kisi.eldoretMuduru = await u("Kiprop", "kiprop@ornek.com", "manager", "eldoret");
    session = await import("../src/server/auth/session");
    k = await import("../src/server/perakende/katalog");
    bul = await import("../src/server/perakende/urun-bul");
    b = await import("../src/server/perakende/stok-belgesi");
    kasa = await import("../src/server/perakende/stok-kasa");
    eylem = await import("../src/server/actions/magaza-urun");
    const yeni = async (girdi: Parameters<typeof k.urunOlustur>[2], sube = "nairobi") => (await k.urunOlustur(kisi.ana, sube, girdi, db)).urun.id;
    urun.bej = await yeni({ ad: "Duvet Cover", barkod: "8680000000013", sku: "DC-200-BEJ", grupKodu: "DC-200", kategoriYolu: "Bedroom > Bed Linen > Duvet Covers", nitelikler: [{ name: "Colour", value: "Beige" }, { name: "Size", value: "200x220" }], fiyat: 4_990_00, alisMaliyeti: 2_100_00 });
    urun.gri = await yeni({ ad: "Duvet Cover", barkod: "8680000000020", sku: "DC-200-GRI", grupKodu: "DC-200", kategoriYolu: "Bedroom > Bed Linen > Duvet Covers", nitelikler: [{ name: "Colour", value: "Grey" }, { name: "Size", value: "200x220" }], fiyat: 4_990_00, listeFiyati: 5_990_00, alisMaliyeti: 2_100_00 });
    urun.beyaz = await yeni({ ad: "Duvet Cover", barkod: "8680000000037", sku: "DC-160-BYZ", grupKodu: "DC-200", kategoriYolu: "Bedroom > Bed Linen > Duvet Covers", nitelikler: [{ name: "Colour", value: "White" }, { name: "Size", value: "160x220" }], fiyat: 3_990_00 });
    urun.havlu = await yeni({ ad: "Bath Towel", barkod: "8680000000044", sku: "TW-70", kategoriYolu: "Bath > Towels", fiyat: 1_250_00, alisMaliyeti: 400_00 });
    urun.perde = await yeni({ ad: "Linen Curtain", sku: "CU-140", kategoriYolu: "Living > Curtains", fiyat: 6_500_00, aktif: false });
    urun.eski = await yeni({ ad: "Old Pillow", barkod: "8680000000051", kategoriYolu: "Bedroom > Pillows", fiyat: 900_00 });
    await k.urunArsivle(kisi.ana, "nairobi", urun.eski, true, db);
    urun.kisumu = await yeni({ ad: "Kisumu Towel", barkod: "8680000000068", fiyat: 1_000_00 }, "kisumu");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const oturum = async (x: Kisi | null) => {
    jar.values.clear();
    if (!x) return;
    const sv = (await db.select().from(s.users).where(eq(s.users.id, x.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(x.id), name: x.name, role: x.role, sv }));
  };
  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const yonlendirilir = async (p: Promise<unknown>) => {
    await assert.rejects(p, (e: Error & { to?: string }) => {
      assert.equal(e.message, "NEXT_REDIRECT");
      return true;
    });
  };
  const satir = async (id: number) => (await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, id)))[0];
  const ozetGonder = (bakiyeler: [number, number][], o: { egitim?: boolean; an?: Date; sube?: string } = {}) =>
    kasa.kasaOzetiYaz(o.sube ?? "nairobi", { kasa: KASA, anahtar: randomUUID(), egitim: o.egitim ?? false, an: o.an ?? new Date(), neden: "gun_sonu", gun: "2026-12-11", bakiyeler, disarida: 0 }, db);

  test("liste: arama, durum, kategori öneki ve sayfa; ağaç sayıları; maliyet yalnız yöneticinin yanıtında", async () => {
    const ara = async (arama: string, durum?: import("../src/server/perakende/katalog").KatalogDurumu) => (await k.katalogListele(kisi.mudur, "nairobi", { arama, durum }, db)).urunler.map((x) => x.id).sort((a, c) => a - c);
    assert.deepEqual(await ara("duvet"), [urun.bej, urun.gri, urun.beyaz], "ad içerir (büyük küçük harf duyarsız)");
    assert.deepEqual(await ara("8680000000044"), [urun.havlu], "barkod tam");
    assert.deepEqual(await ara("868000000004"), [], "barkodun parçası barkodla bulunmaz");
    assert.deepEqual(await ara("dc-200"), [urun.bej, urun.gri, urun.beyaz], "grup kodu tam (ve stok kodu öneki)");
    assert.deepEqual(await ara("DC-160"), [urun.beyaz], "stok kodu öneki");
    assert.deepEqual(await ara("pillow"), [], "arşiv açık listede yok");
    assert.deepEqual(await ara("pillow", "arsiv"), [urun.eski], "arşiv süzgecinde var");
    assert.deepEqual(await ara("", "satis_disi"), [urun.perde]);
    assert.equal((await k.katalogListele(kisi.mudur, "nairobi", { durum: "satista" }, db)).toplam, 4);
    assert.equal((await k.katalogListele(kisi.mudur, "nairobi", { durum: "hepsi" }, db)).toplam, 6);
    const kat = await k.katalogListele(kisi.mudur, "nairobi", { kategori: "Bedroom > Bed Linen" }, db);
    assert.deepEqual(kat.urunler.map((x) => x.id).sort((a, c) => a - c), [urun.bej, urun.gri, urun.beyaz]);
    assert.equal((await k.katalogListele(kisi.mudur, "nairobi", { kategori: "Bedroom > Bed" }, db)).toplam, 0, "önek seviyeyle");
    // Sayfa: 50'lik varsayılan; ikinci sayfa boş
    const ilk = await k.katalogListele(kisi.mudur, "nairobi", {}, db);
    assert.deepEqual([ilk.sayfaBoyu, ilk.sayfa, ilk.toplam], [50, 1, 5]);
    assert.equal((await k.katalogListele(kisi.mudur, "nairobi", { sayfa: 2 }, db)).urunler.length, 0);
    // Maliyet: müdürde anahtar yok, yöneticide var
    for (const u of ilk.urunler) assert.equal("alisMaliyeti" in u, false, `müdür: ${u.ad}`);
    assert.equal(JSON.stringify(ilk).includes("alisMaliyeti"), false);
    const yon = await k.katalogListele(kisi.ana, "nairobi", { arama: "8680000000013" }, db);
    assert.equal(yon.urunler[0].alisMaliyeti, 2_100_00);
    // Ağaç: açık ürünler; sayılar altını da sayar; arşivdeki "Pillows" açıkta yok, hepside var
    const agac = await k.katalogAgaci(kisi.mudur, "nairobi", "acik", db);
    assert.deepEqual([agac.toplam, agac.kategorisiz], [5, 0]);
    assert.deepEqual(
      agac.kokler.map((d) => [d.ad, d.sayi]),
      [
        ["Bath", 1],
        ["Bedroom", 3],
        ["Living", 1],
      ],
    );
    const hepsi = await k.katalogAgaci(kisi.mudur, "nairobi", "hepsi", db);
    assert.deepEqual(hepsi.kokler.find((d) => d.ad === "Bedroom")?.cocuklar.map((d) => [d.ad, d.sayi]), [
      ["Bed Linen", 3],
      ["Pillows", 1],
    ]);
  });

  test("kapı: personel Ürünler'e giremez ama ürünü bulur; Ürün bul'da maliyet yok; başka şube, kafe, Tümü ve kapalı şube reddedilir", async () => {
    // Veri katmanı
    await red(k.katalogListele(kisi.personel, "nairobi", {}, db), k.KATALOG_YETKI_YOK);
    await red(k.katalogAgaci(kisi.personel, "nairobi", "acik", db), k.KATALOG_YETKI_YOK);
    await red(k.topluOnizle(kisi.personel, "nairobi", { ids: [urun.bej] }, { tur: "yuzde", yuzde: 10 }, db), k.KATALOG_YETKI_YOK);
    await red(k.topluUygula(kisi.personel, "nairobi", { tur: "yuzde", yuzde: 10 }, [[urun.bej, 1]], db), k.KATALOG_YETKI_YOK);
    await red(k.urunGecmisi(kisi.personel, "nairobi", urun.bej, db), k.KATALOG_YETKI_YOK);
    await red(k.koduylaBul(kisi.personel, "nairobi", "8680000000013", db, ["katalog.yonet"]), k.KATALOG_YETKI_YOK);
    // Sunucu eylemleri: personel Ürünler'in eylemlerinde yönlendirilir (requireCan), Ürün bul'u açar
    await oturum(kisi.personel);
    await yonlendirilir(eylem.magazaUrunuKaydet("nairobi", { alanlar: { ad: "Sneaky", fiyat: 100_00 } }));
    await yonlendirilir(eylem.magazaUrunuArsivle("nairobi", urun.bej, true, 1));
    await yonlendirilir(eylem.magazaUrununuAc("nairobi", "8680000000013"));
    await yonlendirilir(eylem.magazaTopluOnizle("nairobi", { ids: [urun.bej] }, { tur: "yuzde", yuzde: 10 }));
    await yonlendirilir(eylem.magazaTopluUygula("nairobi", { tur: "yuzde", yuzde: 10 }, [[urun.bej, 1]]));
    assert.equal((await satir(urun.bej)).arsivlendiAt, null);
    const kart = await eylem.magazaUrunBul("nairobi", " 8680000000013 ");
    assert.ok(kart.ok && kart.kart, "personel ürünü bulur");
    assert.equal(kart.kart.urun.id, urun.bej);
    assert.deepEqual(kart.kart.cesitler.map((c) => c.urun.id).sort((a, c) => a - c), [urun.gri, urun.beyaz].sort((a, c) => a - c), "aynı gruptaki çeşitler");
    const json = JSON.stringify(kart);
    assert.equal(json.includes("alisMaliyeti"), false, "Ürün bul'da maliyet anahtarı yok");
    assert.equal(json.includes("210000"), false, "maliyetin değeri de yok");
    // Stok kodu ile de bulunur; bilinmeyen kod null; kimlikle kart
    const sku = await eylem.magazaUrunBul("nairobi", "tw-70");
    assert.ok(sku.ok && sku.kart?.urun.id === urun.havlu, "stok kodu");
    const yok = await eylem.magazaUrunBul("nairobi", "0000000000000");
    assert.deepEqual(yok, { ok: true, kart: null });
    const kimlik = await eylem.magazaUrunKarti("nairobi", urun.gri);
    assert.ok(kimlik.ok && kimlik.kart?.urun.id === urun.gri);
    assert.equal(JSON.stringify(kimlik).includes("alisMaliyeti"), false);
    // Yönetici de Ürün bul'da maliyet görmez
    await oturum(kisi.ana);
    const yk = await eylem.magazaUrunBul("nairobi", "8680000000013");
    assert.equal(JSON.stringify(yk).includes("alisMaliyeti"), false, "yönetici: Ürün bul maliyetsiz");
    // Arşivdeki ürün de bulunur (ekran "Arşivde" der)
    const ar = await eylem.magazaUrunBul("nairobi", "8680000000051");
    assert.ok(ar.ok && ar.kart?.urun.arsivlendi, "arşivdeki ürün");
    // Başka şube, kafe, Tümü
    await oturum(kisi.mombasaMuduru);
    const baska = await eylem.magazaUrunBul("nairobi", "8680000000013");
    assert.deepEqual(baska, { ok: false, kod: "genel", metin: "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde" });
    const baskaToplu = await eylem.magazaTopluOnizle("nairobi", { ids: [urun.bej] }, { tur: "yuzde", yuzde: 10 });
    assert.equal(baskaToplu.ok, false);
    await red(bul.urunBul(kisi.mombasaMuduru, "nairobi", "8680000000013", db), /Nairobi şubesinin/);
    await red(bul.urunBul(kisi.tuzlaMuduru, "tuzla", "8680000000013", db), k.KATALOG_PERAKENDE_DEGIL);
    await red(bul.urunBul(kisi.ana, "tuzla", "8680000000013", db), k.KATALOG_PERAKENDE_DEGIL);
    await red(bul.urunBul(kisi.ana, ALL_BRANCHES, "8680000000013", db), k.KATALOG_TUMU);
    await red(k.topluOnizle(kisi.ana, ALL_BRANCHES, { ids: [urun.bej] }, { tur: "yuzde", yuzde: 10 }, db), k.KATALOG_TUMU);
    await red(k.topluOnizle(kisi.ana, "marina", { ids: [urun.bej] }, { tur: "yuzde", yuzde: 10 }, db), k.KATALOG_PERAKENDE_DEGIL);
    // Kapalı şube: okunur, yazılmaz
    const eldoretUrun = (await k.urunOlustur(kisi.ana, "eldoret", { ad: "Rug", barkod: "8680000000075", fiyat: 3_000_00 }, db)).urun;
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "eldoret"));
    try {
      assert.equal((await bul.urunBul(kisi.eldoretMuduru, "eldoret", "8680000000075", db))?.urun.id, eldoretUrun.id, "kapalı şube okunur");
      await red(k.topluOnizle(kisi.eldoretMuduru, "eldoret", { ids: [eldoretUrun.id] }, { tur: "yuzde", yuzde: 10 }, db), k.KATALOG_SUBE_KAPALI);
      await red(k.topluUygula(kisi.ana, "eldoret", { tur: "yuzde", yuzde: 10 }, [[eldoretUrun.id, eldoretUrun.rev]], db), k.KATALOG_SUBE_KAPALI);
      await red(k.urunGuncelle(kisi.ana, "eldoret", eldoretUrun.id, { fiyat: 3_500_00 }, db, { beklenenRev: eldoretUrun.rev }), k.KATALOG_SUBE_KAPALI);
    } finally {
      await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "eldoret"));
    }
    // Müdür maliyet yazamaz (formunda alan yok; gönderirse veri katmanı reddeder)
    await oturum(kisi.mudur);
    const m = await eylem.magazaUrunuKaydet("nairobi", { id: urun.havlu, rev: (await satir(urun.havlu)).rev, alanlar: { alisMaliyeti: 1_00 } });
    assert.equal(m.ok, false);
    assert.equal((await satir(urun.havlu)).alisMaliyeti, 400_00);
  });

  test("son bilinen stok: kasanın gerçek özetinden; kör sayımda personelin yanıtında adet yok, müdür görür", async () => {
    // Özet yok: "bildirilmedi"
    let kart = await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db);
    assert.deepEqual(kart?.stok, { durum: "bildirilmedi" });
    // Stok kapalı şube: "kapali" (stok tablosuna gidilmez)
    const kis = await bul.urunBul(kisi.ana, "kisumu", "8680000000068", db);
    assert.deepEqual(kis?.stok, { durum: "kapali" });
    // Yalnız deneme özeti: sayı deneme işaretiyle, listede ve ad aramasında da; adet gibi "özette yok" da işaretli
    const denemeAni = new Date(Date.now() - 120_000);
    await ozetGonder([[urun.bej, 999]], { egitim: true, an: denemeAni });
    kart = await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db);
    const deneme = { durum: "adet", miktar: 999, an: denemeAni.toISOString(), deneme: true };
    const denemeYok = { durum: "ozette_yok", an: denemeAni.toISOString(), deneme: true };
    assert.deepEqual([kart?.stok, kart?.cesitler.find((c) => c.urun.id === urun.gri)?.stok], [deneme, denemeYok]);
    assert.deepEqual((await bul.stokGorunumleri(kisi.mudur, "nairobi", [{ id: urun.bej, kategoriYolu: null }], db)).get(urun.bej), deneme);
    assert.deepEqual((await bul.urunAdlaBul(kisi.personel, "nairobi", "duvet", db)).urunler.find((x) => x.urun.id === urun.bej)?.stok, deneme);
    // Gerçek özet ve sonradan gelen deneme özeti: deneme hiç okunmaz
    const an = new Date(Date.now() - 60_000);
    await ozetGonder([
      [urun.bej, 7],
      [urun.gri, 2.5],
      [urun.havlu, 40],
    ], { an });
    await ozetGonder([[urun.bej, 999]], { egitim: true, an: new Date() });
    kart = await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db);
    assert.deepEqual(kart?.stok, { durum: "adet", miktar: 7, an: an.toISOString() });
    const cesit = new Map(kart!.cesitler.map((c) => [c.urun.id, c.stok]));
    assert.deepEqual(cesit.get(urun.gri), { durum: "adet", miktar: 2.5, an: an.toISOString() });
    assert.deepEqual(cesit.get(urun.beyaz), { durum: "ozette_yok", an: an.toISOString() });

    // Açık tam sayım: personel adedi görmez (yanıtta sayı yok), müdür ve yönetici görür
    const sayim = await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    try {
      await oturum(kisi.personel);
      const gizli = await eylem.magazaUrunBul("nairobi", "8680000000013");
      assert.ok(gizli.ok && gizli.kart);
      assert.deepEqual(gizli.kart.stok, { durum: "gizli" });
      assert.ok(gizli.kart.cesitler.every((c) => c.stok.durum === "gizli"), "çeşitler de gizli");
      assert.equal(/"miktar"/.test(JSON.stringify(gizli)), false, "yanıtta adet yok");
      await oturum(kisi.mudur);
      const acik = await eylem.magazaUrunBul("nairobi", "8680000000013");
      assert.ok(acik.ok && acik.kart);
      assert.deepEqual(acik.kart.stok, { durum: "adet", miktar: 7, an: an.toISOString() });
      // Ürünler'in listesi de aynı kuralla (sayfanın stokGorunumleri'si): müdür görür
      const mudurList = await bul.stokGorunumleri(kisi.mudur, "nairobi", [{ id: urun.havlu, kategoriYolu: "Bath > Towels" }], db);
      assert.equal(mudurList.get(urun.havlu)?.durum, "adet");
    } finally {
      await b.belgeyiIptalEt(kisi.mudur, sayim.id, "Deneme sayımı", db);
    }
    // İptal edilince yeniden görünür
    assert.equal((await bul.urunBul(kisi.personel, "nairobi", "8680000000044", db))?.stok.durum, "adet");

    // Kategori sayımı (Bath): yalnız havlu gizli; nevresim görünür
    const bolum = await b.belgeAc(kisi.mudur, "nairobi", { tur: "sayim", kapsam: "bolum", kategoriler: ["Bath"] }, db);
    try {
      assert.deepEqual((await bul.urunBul(kisi.personel, "nairobi", "8680000000044", db))?.stok, { durum: "gizli" });
      assert.equal((await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db))?.stok.durum, "adet");
      assert.equal((await bul.urunBul(kisi.mudur, "nairobi", "8680000000044", db))?.stok.durum, "adet");
      // Bölümün dışındaki ürün bu sayıma okutulunca (kapsam dışı okutma reddedilmez, satırı onaya girebilir) onun adedi de
      // sayana gizlenir; yetkili görür. Okutulmayan kapsam dışı ürün görünür kalır
      const zaman = new Date().toISOString();
      const ok = await b.okutmalariYaz(kisi.personel, bolum.id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: zaman, olaylar: [{ id: randomUUID(), barkod: "8680000000013", adet: 1, zaman }] }, db);
      assert.equal(ok.yazilan, 1, "kapsam dışı okutma yazılır");
      assert.deepEqual((await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db))?.stok, { durum: "gizli" });
      await oturum(kisi.personel);
      const eylemle = await eylem.magazaUrunBul("nairobi", "8680000000013");
      assert.ok(eylemle.ok && eylemle.kart, "personel ürünü bulur");
      assert.deepEqual(eylemle.kart.stok, { durum: "gizli" });
      assert.equal(/"miktar"/.test(JSON.stringify(eylemle.kart.stok)), false, "yanıtta okutulan ürünün adedi yok");
      assert.equal(eylemle.kart.cesitler.find((c) => c.urun.id === urun.gri)?.stok.durum, "adet", "okutulmayan çeşit görünür");
      assert.equal((await bul.urunBul(kisi.mudur, "nairobi", "8680000000013", db))?.stok.durum, "adet");
    } finally {
      await b.belgeyiIptalEt(kisi.mudur, bolum.id, "Deneme sayımı", db);
    }
  });

  test("toplu işlem: önizleme = uygulama; değişen üründe rev + 1, değişmeyende aynı; ürün başına geçmiş ve bir özet satırı", async () => {
    const hedefIds = [urun.bej, urun.gri, urun.beyaz, urun.eski];
    const once = new Map(await Promise.all(hedefIds.map(async (id) => [id, await satir(id)] as const)));
    // Gri zaten %10 indirimden ucuza satılıyor: liste 5.990, fiyat 4.990; %10 indirim 5.391 olurdu, fiyat artmaz, ürün atlanır
    const on = await k.topluOnizle(kisi.mudur, "nairobi", { suzgec: { kategori: "Bedroom", durum: "hepsi" } }, { tur: "indirim", yuzde: 10 }, db);
    assert.equal(on.toplam, 4);
    assert.equal(on.degisecek, 2);
    assert.equal(on.atlanan.arsiv, 1, "arşivdeki atlanır");
    assert.equal(on.atlanan.daha_ucuz, 1, "indirim fiyatı artırmaz");
    const beklenen = new Map(on.satirlar.map((x) => [x.id, x.yeni]));
    assert.deepEqual(beklenen.get(urun.bej), { fiyat: 4_491_00, listeFiyati: 4_990_00, vergiKodu: null, siniflandirmaKodu: null });
    assert.equal(beklenen.has(urun.gri), false);
    // Önizleme yazmaz
    for (const id of hedefIds) assert.equal((await satir(id)).rev, once.get(id)!.rev);

    const log0 = (await db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0]?.id ?? 0;
    const uyg = await k.topluUygula(kisi.mudur, "nairobi", { tur: "indirim", yuzde: 10 }, on.hedef, db);
    assert.equal(uyg.uygulanan, on.degisecek, "önizleme = uygulama (sayı)");
    assert.deepEqual(uyg.kimlikler, [...beklenen.keys()].sort((x, y) => x - y), "etiketi basılacaklar: yalnız değişenler");
    for (const [id, yeni] of beklenen) {
      const r = await satir(id);
      assert.deepEqual({ fiyat: r.fiyat, listeFiyati: r.listeFiyati, vergiKodu: r.vergiKodu, siniflandirmaKodu: r.siniflandirmaKodu }, yeni, `önizleme = uygulama: ${id}`);
      assert.equal(r.rev, once.get(id)!.rev + 1, "rev + 1");
    }
    assert.equal((await satir(urun.eski)).rev, once.get(urun.eski)!.rev, "arşivdekinin rev'i aynı");
    const griSon = await satir(urun.gri);
    assert.deepEqual([griSon.fiyat, griSon.listeFiyati, griSon.rev], [4_990_00, 5_990_00, once.get(urun.gri)!.rev], "zaten daha ucuza satılan olduğu gibi kalır");
    // İşlem geçmişi: ürün başına satır ve bir özet
    const loglar = (await db.select().from(s.activityLog).where(eq(s.activityLog.branchId, "nairobi")).orderBy(s.activityLog.id)).filter((l) => l.id > log0);
    assert.equal(loglar.filter((l) => l.action === "Perakende fiyatı değişti").length, 2);
    assert.deepEqual(loglar.filter((l) => l.action === "Perakende toplu işlem").map((l) => l.detail), ["Toplu indirim: 2 ürün, %10 indirim"]);
    assert.ok(loglar.every((l) => l.userName === "Wanjiru"), "müdürün adıyla");
    // Ürünün kendi geçmişi: toplu, fiyat eski → yeni
    const g = await k.urunGecmisi(kisi.mudur, "nairobi", urun.bej, db);
    assert.deepEqual([g[0].tur, g[0].toplu, g[0].kisi, g[0].degisim], ["fiyat", true, "Wanjiru", { fiyat: [4_990_00, 4_491_00], liste: [null, 4_990_00] }]);

    // Aynı indirimin ikinci önizlemesi: değişen yok (rev artmaz), gri yine atlanır
    const iki = await k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.bej, urun.gri, urun.beyaz] }, { tur: "indirim", yuzde: 10 }, db);
    assert.deepEqual([iki.degisecek, iki.atlanan.degismeyen, iki.atlanan.daha_ucuz], [0, 2, 1]);
    // Liste fiyatı satıştan küçük kalırdı: %20 artış
    const art = await k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.bej, urun.havlu] }, { tur: "yuzde", yuzde: 20 }, db);
    assert.deepEqual([art.degisecek, art.atlanan.liste_kucuk], [1, 1]);
    // İndirimi kaldır: liste fiyatına döner, liste boşalır
    const kal = await k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.bej] }, { tur: "indirim_kaldir" }, db);
    await k.topluUygula(kisi.mudur, "nairobi", { tur: "indirim_kaldir" }, kal.hedef, db);
    const bej = await satir(urun.bej);
    assert.deepEqual([bej.fiyat, bej.listeFiyati], [4_990_00, null]);
    // Sınıflandırma kodu kategoriye (Bath): ağaç düğümünden
    const sn = await k.topluOnizle(kisi.mudur, "nairobi", { suzgec: { kategori: "Bath" } }, { tur: "siniflandirma", kod: "6302600000" }, db);
    const snU = await k.topluUygula(kisi.mudur, "nairobi", { tur: "siniflandirma", kod: "6302600000" }, sn.hedef, db);
    assert.equal(snU.uygulanan, 1);
    assert.equal((await satir(urun.havlu)).siniflandirmaKodu, "6302600000");
    const hg = await k.urunGecmisi(kisi.mudur, "nairobi", urun.havlu, db);
    assert.deepEqual([hg[0].tur, hg[0].degisim], ["guncellendi", { alanlar: ["siniflandirmaKodu"] }]);
    // Bozuk istek: hedef yok, tür yok, 5.000'den fazla
    await red(k.topluUygula(kisi.mudur, "nairobi", { tur: "indirim", yuzde: 10 }, [], db), "Uygulanacak ürün yok: önce önizleyin");
    await red(k.topluOnizle(kisi.mudur, "nairobi", { ids: [] }, { tur: "indirim", yuzde: 10 }, db), "Toplu işlem için ürün seçin");
    await red(k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.bej] }, { tur: "sil" }, db), "Toplu işlemin türünü seçin");
    await red(k.topluOnizle(kisi.mudur, "nairobi", { ids: Array.from({ length: 5001 }, (_, i) => i + 1) }, { tur: "indirim", yuzde: 10 }, db), k.TOPLU_COK);
    await red(k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.bej] }, { tur: "fiyat", fiyat: 1_000_50 }, db), /tam/);
  });

  test("yarış: aynı önizlemeyle iki uygulama tek kez yazar; formla değişen ürün atlanır; eski rev'le form kaydı reddedilir", async () => {
    const islem = { tur: "yuzde", yuzde: 5 } as const;
    const ids = [urun.bej, urun.gri, urun.beyaz];
    // Art arda: ikinci uygulama aynı hedefle hiçbir şey yazmaz, hepsini "degisti" bildirir
    const a = await k.topluOnizle(kisi.mudur, "nairobi", { ids }, islem, db);
    const b1 = await k.topluOnizle(kisi.ana, "nairobi", { ids }, islem, db);
    assert.deepEqual(a.hedef, b1.hedef);
    const ilk = await k.topluUygula(kisi.mudur, "nairobi", islem, a.hedef, db);
    const ikinci = await k.topluUygula(kisi.ana, "nairobi", islem, b1.hedef, db);
    assert.equal(ilk.uygulanan, 3);
    assert.deepEqual([ikinci.uygulanan, ikinci.atlanan.degisti, ikinci.degisenler.length], [0, 3, 3]);

    // Aynı anda: iki uygulamadan yalnız biri yazar (satır kilidi), toplam 3
    const c = await k.topluOnizle(kisi.mudur, "nairobi", { ids }, islem, db);
    const revOnce = await Promise.all(ids.map(async (id) => (await satir(id)).rev));
    const [x, y] = await Promise.all([k.topluUygula(kisi.mudur, "nairobi", islem, c.hedef, db), k.topluUygula(kisi.ana, "nairobi", islem, c.hedef, db)]);
    assert.equal(x.uygulanan + y.uygulanan, 3, "tek kez yazıldı");
    assert.equal(x.atlanan.degisti + y.atlanan.degisti, 3);
    assert.deepEqual(await Promise.all(ids.map(async (id) => (await satir(id)).rev)), revOnce.map((r) => r + 1), "her üründe rev bir kez arttı");

    // Form ile toplu: önizlemeden sonra form gri'nin fiyatını değiştirir → uygulamada gri atlanır ve adıyla bildirilir
    const kod = { tur: "siniflandirma", kod: "6302310000" } as const;
    const d = await k.topluOnizle(kisi.mudur, "nairobi", { ids }, kod, db);
    assert.equal(d.degisecek, 3);
    const gri = await satir(urun.gri);
    await k.urunGuncelle(kisi.mudur, "nairobi", urun.gri, { fiyat: gri.fiyat - 100_00 }, db, { beklenenRev: gri.rev });
    const z = await k.topluUygula(kisi.mudur, "nairobi", kod, d.hedef, db);
    assert.deepEqual([z.uygulanan, z.atlanan.degisti, z.degisenler], [2, 1, ["Duvet Cover"]]);
    assert.equal((await satir(urun.gri)).siniflandirmaKodu, null, "atlanan ürüne yazılmadı");
    assert.equal((await satir(urun.gri)).fiyat, gri.fiyat - 100_00, "formun yazdığı kalır");

    // Toplu işlemden sonra eski rev'le form kaydı: "Ürün siz düzenlerken değişti"
    const bejEski = await satir(urun.bej);
    const e = await k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.bej] }, islem, db);
    await k.topluUygula(kisi.mudur, "nairobi", islem, e.hedef, db);
    await red(k.urunGuncelle(kisi.mudur, "nairobi", urun.bej, { ad: "Duvet Cover Set" }, db, { beklenenRev: bejEski.rev }), k.URUN_DEGISTI);
    await red(k.urunArsivle(kisi.mudur, "nairobi", urun.bej, true, db, { beklenenRev: bejEski.rev }), k.URUN_DEGISTI);
    // Eylem aynı cümleyi "degisti" koduyla döner (ekran yeniden yükle düğmesini gösterir)
    await oturum(kisi.mudur);
    const f = await eylem.magazaUrunuKaydet("nairobi", { id: urun.bej, rev: bejEski.rev, alanlar: { ad: "Duvet Cover Set" } });
    assert.deepEqual(f, { ok: false, kod: "degisti", metin: k.URUN_DEGISTI });
    const guncel = await satir(urun.bej);
    const g = await eylem.magazaUrunuKaydet("nairobi", { id: urun.bej, rev: guncel.rev, alanlar: { ad: "Duvet Cover" } });
    assert.ok(g.ok, "güncel rev'le kayıt geçer");
  });

  test("ürün geçmişi: eklendi, fiyat eski → yeni, güncellendi, arşiv ve geri alma (en yeni önce)", async () => {
    await oturum(kisi.ana);
    const yeni = await eylem.magazaUrunuKaydet("nairobi", { alanlar: { ad: "Bath Mat", barkod: "8680000000082", kategoriYolu: "Bath > Mats", fiyat: 1_500_00, alisMaliyeti: 600_00, nitelikler: [{ name: "Colour", value: "Sand" }] } });
    assert.ok(yeni.ok, !yeni.ok ? yeni.metin : "");
    const id = yeni.id;
    assert.equal((await satir(id)).alisMaliyeti, 600_00, "yönetici maliyet yazar");
    await oturum(kisi.mudur);
    const f = await eylem.magazaUrunuKaydet("nairobi", { id, rev: yeni.rev, alanlar: { fiyat: 1_650_00 } });
    assert.ok(f.ok);
    const n = await eylem.magazaUrunuKaydet("nairobi", { id, rev: f.rev, alanlar: { nitelikler: [{ name: "Colour", value: "Grey" }] } });
    assert.ok(n.ok);
    // Değişiklik yoksa rev artmaz, geçmişe yazılmaz
    const ayni = await eylem.magazaUrunuKaydet("nairobi", { id, rev: n.rev, alanlar: { fiyat: 1_650_00 } });
    assert.ok(ayni.ok && ayni.rev === n.rev, "değişmeyen kayıt");
    const ar = await eylem.magazaUrunuArsivle("nairobi", id, true, n.rev);
    assert.ok(ar.ok && ar.arsivde);
    const geri = await eylem.magazaUrunuArsivle("nairobi", id, false, ar.rev);
    assert.ok(geri.ok && !geri.arsivde);
    const g = await k.urunGecmisi(kisi.mudur, "nairobi", id, db);
    assert.deepEqual(
      g.map((x) => [x.tur, x.kisi, x.toplu]),
      [
        ["arsivden_alindi", "Wanjiru", false],
        ["arsivlendi", "Wanjiru", false],
        ["guncellendi", "Wanjiru", false],
        ["fiyat", "Wanjiru", false],
        ["eklendi", "Asıl", false],
      ],
    );
    assert.deepEqual(g[3].degisim.fiyat, [1_500_00, 1_650_00]);
    assert.ok(g[2].degisim.alanlar?.includes("nitelikler"), JSON.stringify(g[2].degisim));
    // Geçmiş satırı maliyet değerini taşımaz
    assert.equal(JSON.stringify(g).includes("60000"), false);
    // Başka şubenin kimliğiyle geçmiş boş; kayıt tablo satırıyla şubeye bağlı
    assert.deepEqual(await k.urunGecmisi(kisi.ana, "mombasa", id, db), []);
    const rows = await db.select().from(s.perakendeUrunGecmisi).where(and(eq(s.perakendeUrunGecmisi.urunId, id), eq(s.perakendeUrunGecmisi.branchId, "nairobi")));
    assert.equal(rows.length, 5);
    // Ürünler'in okutması: barkod tam tutarsa ürünün kimliği, yoksa null (liste aranır)
    const ac = await eylem.magazaUrununuAc("nairobi", "8680000000082");
    assert.deepEqual(ac, { ok: true, id });
    assert.deepEqual(await eylem.magazaUrununuAc("nairobi", "bath"), { ok: true, id: null });
    // Stok kodu Ürünler'in kutusunda doğrudan açmaz (listede başıyla aranır: "TW-7" de "TW-70"i getirir); Ürün bul'da açar
    assert.deepEqual(await eylem.magazaUrununuAc("nairobi", "TW-70"), { ok: true, id: null });
    assert.deepEqual(await eylem.magazaUrununuAc("nairobi", "tw-70"), { ok: true, id: null });
    assert.deepEqual((await k.katalogListele(kisi.mudur, "nairobi", { arama: "TW-7" }, db)).urunler.map((x) => x.id), [urun.havlu]);
    const raf = await eylem.magazaUrunBul("nairobi", "TW-70");
    assert.ok(raf.ok && raf.kart, "Ürün bul stok koduyla bulur");
    assert.equal(raf.kart.urun.id, urun.havlu);
  });

  test("arama: harf katlaması, eşanlamlılar, Türkçe sıra ve kategori sayaçları; Ürün bul'un ad araması", async () => {
    await db.insert(s.branches).values([
      { id: "nakuru", name: "Nakuru", sortOrder: 8, ...MAGAZA },
      { id: "deneme-tr", name: "Deneme TR", sortOrder: 9, ...MAGAZA, country: "TR", currency: "TRY", locale: "tr" },
    ]);
    const personel: Kisi = { id: (await db.insert(s.users).values({ name: "Barasa", email: "barasa@ornek.com", role: "staff", branchId: "nakuru", passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name: "Barasa", role: "staff", branchId: "nakuru" };
    const URUNLER: [string, string, string | null][] = [
      ["Alvin Nevresim Takımı Çift Kişilik", "Mavi", "Bedroom > Bed Linen"],
      ["Alıcıa Nevresim Takımı Tek Kişilik", "Krem", "Bedroom > Bed Linen"],
      ["Çınar Yemek Tabağı", "Yeşil", "Tableware > Plates"],
      ["Cam Kase", "Şeffaf", "Tableware > Plates"],
      ["Deneme Kupa", "Mavi", "Tableware > Mugs"],
      ["Deneme Kupa", "Turuncu", "Tableware > Mugs"],
      ["Deneme Yüz Havlusu 50x90", "Açık Mavi", "Bath > Towels"],
      ["Plaj Çantası", "Kahverengi", null],
      ["Towel Ring", "Gümüş", "Bath > Towels"],
      ["Işık Abajur", "Gri", null],
    ];
    const kimlik = new Map<number, string>();
    for (const sube of ["nakuru", "deneme-tr"]) {
      for (const [i, [ad, renk, kategoriYolu]] of URUNLER.entries()) {
        const id = (await k.urunOlustur(kisi.ana, sube, { ad, kategoriYolu, sku: `AR-${i}${i === 0 ? "." : ""}`, nitelikler: [{ name: "Colour", value: renk }], fiyat: 1_000_00, alisMaliyeti: 333_00 }, db)).urun.id;
        kimlik.set(id, `${ad} / ${renk}`);
      }
    }
    const liste = async (arama: string, sube = "nakuru") => (await k.katalogListele(kisi.ana, sube, { arama }, db)).urunler.map((u) => kimlik.get(u.id)!);

    // Sıra Türkçe harmanlamayla: "Alıcıa" "Alvin"den önce, "Çınar" "Cam"dan sonra (bayt sırası ikisini de tersine çevirirdi)
    const sirali = await liste("");
    assert.deepEqual(sirali.slice(0, 4).map((x) => x.split(" ")[0]), ["Alıcıa", "Alvin", "Cam", "Çınar"]);
    const harman = new Intl.Collator("tr");
    assert.deepEqual(sirali.map((x) => x.split(" / ")[0]), URUNLER.map(([ad]) => ad).sort(harman.compare));

    // Harf katlaması iki dilde de; renk de aranır; adın yazımı değişmez
    for (const sube of ["nakuru", "deneme-tr"]) {
      assert.deepEqual(await liste("cift kisilik", sube), ["Alvin Nevresim Takımı Çift Kişilik / Mavi"], sube);
      assert.deepEqual(await liste("KISILIK takimi", sube), ["Alıcıa Nevresim Takımı Tek Kişilik / Krem", "Alvin Nevresim Takımı Çift Kişilik / Mavi"], sube);
      assert.deepEqual(await liste("yesil", sube), ["Çınar Yemek Tabağı / Yeşil"], sube);
      assert.deepEqual(await liste("isik", sube), ["Işık Abajur / Gri"], sube);
      assert.deepEqual(await liste("50X90", sube), ["Deneme Yüz Havlusu 50x90 / Açık Mavi"], sube);
      assert.deepEqual(await liste("ar-0", sube), ["Alvin Nevresim Takımı Çift Kişilik / Mavi"], "noktasız stok kodu başıyla bulunur");
      assert.deepEqual(await liste("%", sube), []);
      assert.deepEqual(await liste("[", sube), []);
      // Yalnız birleştirici işaret: katlanınca harf kalmaz, hata değil boş sonuç
      for (const isaret of ["\u0301\u0301", "\u0301 \u0302"]) {
        assert.deepEqual(await liste(isaret, sube), [], sube);
        assert.deepEqual(await k.adlaBul(kisi.ana, sube, isaret, db), { urunler: [], fazla: false }, sube);
      }
      // Stok kodu olamayacak kadar uzun metin yalnız adda aranır; hata vermez
      assert.deepEqual(await liste("deneme ".repeat(40), sube).then((x) => x.length), 3, sube);
    }
    // Eşanlamlılar yalnız dili Türkçe olmayan mağazada
    assert.deepEqual(await liste("blue mug"), ["Deneme Kupa / Mavi"]);
    assert.deepEqual(await liste("orange"), ["Deneme Kupa / Turuncu"]);
    assert.deepEqual(await liste("duvet covers"), ["Alıcıa Nevresim Takımı Tek Kişilik / Krem", "Alvin Nevresim Takımı Çift Kişilik / Mavi"]);
    assert.deepEqual(await liste("blue mug", "deneme-tr"), []);
    assert.deepEqual(await liste("towel", "deneme-tr"), ["Towel Ring / Gümüş"]);
    // Yazılan sözcük adında geçen önce, eşanlamlısı tutan sonra (Ürün bul ve kasadaki sıra); ada göre sıra her öbeğin içinde
    assert.deepEqual(await liste("towel"), ["Towel Ring / Gümüş", "Deneme Yüz Havlusu 50x90 / Açık Mavi"]);
    // Sözcüğün ortası sona kalır, listeden düşmez
    assert.deepEqual(await liste("bag"), ["Plaj Çantası / Kahverengi", "Çınar Yemek Tabağı / Yeşil"]);
    assert.deepEqual(await liste("bag", "deneme-tr"), ["Çınar Yemek Tabağı / Yeşil"]);

    // Veritabanı yolu saf kuralla aynı: içerir ya da eşanlamlısı tutar (src/lib/perakende/magaza-arama.ts)
    const { aramaParcalari, fold, magazaEslesir, similarTokens } = await import("../src/lib/perakende/magaza-arama");
    for (const q of ["towel", "face towel", "blue", "light blue", "blue duvet cover", "cream", "plates", "dish", "bowl", "glass", "bag", "coffee", "brown", "grey", "silver", "lamp", "double", "single", "tek", "set", "x90 towel", "mug, blue", "cup", "of the", "green plate", "clear bowl", "50", "el", "kase cam"]) {
      const beklenen = URUNLER.filter(([ad, renk]) => {
        const icerik = fold(`${ad} ${renk}`);
        return fold(q).split(" ").every((w) => icerik.includes(w)) || magazaEslesir(aramaParcalari(q), { icerik, sozcukler: similarTokens(fold(ad)), nitelikler: similarTokens(fold(renk)) });
      }).map(([ad, renk]) => `${ad} / ${renk}`);
      assert.deepEqual((await liste(q)).sort(), beklenen.sort(), q);
    }

    // Kategori sayaçları aramaya uyar; seçili kategori sıfırla da kalır; olmayan kategori eklenmez; aramasız ağaç bütünü
    const say = (a: import("../src/lib/perakende/urun-ekrani").KategoriAgaci) => [a.toplam, a.kategorisiz, a.kokler.map((d) => [d.ad, d.sayi])];
    const { tam, agac } = await k.katalogAgaclari(kisi.ana, "nakuru", { arama: "blue", kategori: "Tableware > Plates" }, db);
    assert.deepEqual(say(tam), [10, 2, [["Bath", 2], ["Bedroom", 2], ["Tableware", 4]]]);
    assert.deepEqual(say(agac), [3, 0, [["Bath", 1], ["Bedroom", 1], ["Tableware", 1]]]);
    assert.deepEqual(agac.kokler[2].cocuklar.map((d) => [d.ad, d.sayi]), [["Mugs", 1], ["Plates", 0]]);
    assert.deepEqual(say((await k.katalogAgaclari(kisi.ana, "nakuru", { arama: "blue mug", kategori: "Yok" }, db)).agac), [1, 0, [["Tableware", 1]]]);
    const aramasiz = await k.katalogAgaclari(kisi.ana, "nakuru", { arama: "  " }, db);
    assert.equal(aramasiz.agac, aramasiz.tam);
    // Toplu işlem ekrandaki aramayla aynı ürünleri alır
    const mavi = await k.topluOnizle(kisi.ana, "nakuru", { suzgec: { arama: "blue" } }, { tur: "yuzde", yuzde: 10 }, db);
    assert.deepEqual([mavi.toplam, mavi.sozcukIci], [3, 0]);
    // Yalnız bir sözcüğün içinde geçenler önizlemede başta ve sayılı: 50 satırın ardında kalmaz
    const canta = await k.topluOnizle(kisi.ana, "nakuru", { suzgec: { arama: "bag" } }, { tur: "yuzde", yuzde: 10 }, db);
    assert.deepEqual([canta.toplam, canta.sozcukIci, canta.satirlar.map((x) => x.ad)], [2, 1, ["Çınar Yemek Tabağı", "Plaj Çantası"]]);
    const secilen = await k.topluOnizle(kisi.ana, "nakuru", { ids: canta.satirlar.map((x) => x.id) }, { tur: "yuzde", yuzde: 10 }, db);
    assert.deepEqual([secilen.sozcukIci, secilen.satirlar[0].ad], [0, "Çınar Yemek Tabağı"], "elle seçilende ayrım yok");

    // Ürün bul'un ad araması: personel, maliyetsiz, önce adı böyle başlayan; arşivdeki yok
    await oturum(personel);
    const adla = async (q: string) => {
      const r = await eylem.magazaUrunAdlaBul("nakuru", q);
      assert.ok(r.ok, q);
      assert.equal(/alisMaliyeti|33300/.test(JSON.stringify(r)), false, "maliyet yok");
      return r.sonuc;
    };
    const towel = await adla("towel");
    assert.deepEqual(towel.urunler.map((x) => x.urun.ad), ["Towel Ring", "Deneme Yüz Havlusu 50x90"]);
    assert.equal(towel.fazla, false);
    assert.deepEqual(towel.urunler[0].stok, { durum: "bildirilmedi" });
    assert.deepEqual((await adla("t")).urunler, [], "en az iki harf");
    const [halka, havlu] = towel.urunler.map((x) => x.urun.id);
    await k.urunArsivle(kisi.ana, "nakuru", halka, true, db);
    assert.deepEqual((await adla("towel")).urunler.map((x) => x.urun.id), [havlu]);
    // Kör sayım: personelin yanıtında adet yok, yönetici görür
    await ozetGonder([[havlu, 12]], { sube: "nakuru" });
    assert.equal((await adla("towel")).urunler[0].stok.durum, "adet");
    const sayim = await b.belgeAc(personel, "nakuru", { tur: "sayim", kapsam: "tam" }, db);
    try {
      const gizli = await adla("towel");
      assert.deepEqual(gizli.urunler.map((x) => x.stok), [{ durum: "gizli" }]);
      assert.equal(/"miktar"/.test(JSON.stringify(gizli)), false, "yanıtta adet yok");
      assert.equal((await bul.urunAdlaBul(kisi.ana, "nakuru", "towel", db)).urunler[0].stok.durum, "adet");
    } finally {
      await b.belgeyiIptalEt(kisi.ana, sayim.id, "Deneme sayımı", db);
    }
    // En çok 20 ürün; gerisi olduğu söylenir
    for (let i = 0; i < 21; i++) await k.urunOlustur(kisi.ana, "nakuru", { ad: `Ada Mum ${i}`, fiyat: 100_00 }, db);
    const mum = await adla("candle");
    assert.deepEqual([mum.urunler.length, mum.fazla], [20, true]);
    // Kapı kartınkiyle aynı: başka şube, kafe ve "Tümü" reddedilir
    const baska = await eylem.magazaUrunAdlaBul("nairobi", "duvet");
    assert.equal(baska.ok, false);
    await red(bul.urunAdlaBul(kisi.ana, "tuzla", "duvet", db), k.KATALOG_PERAKENDE_DEGIL);
    await red(bul.urunAdlaBul(kisi.ana, ALL_BRANCHES, "duvet", db), k.KATALOG_TUMU);
    // Barkod okutma ad aramasına düşmez
    const okutma = await eylem.magazaUrunBul("nakuru", "towel");
    assert.deepEqual(okutma, { ok: true, kart: null });

    // Stok kodu ekrandaki yazımıyla (sondaki nokta gösterilmez) okutma kutusunda da bulunur; tam eşitlik önce
    const kodla = async (kod: string) => (await k.koduylaBul(personel, "nakuru", kod, db))?.ad ?? null;
    assert.equal(await kodla("ar-0"), "Alvin Nevresim Takımı Çift Kişilik");
    assert.equal(await kodla("AR-0."), "Alvin Nevresim Takımı Çift Kişilik");
    assert.equal(await kodla("AR-1."), "Alıcıa Nevresim Takımı Tek Kişilik", "fazladan nokta da");
    assert.equal(await kodla("AR-"), null, "başı yetmez");
    assert.equal(await kodla("..."), null);
    assert.equal(await k.koduylaBul(kisi.ana, "nakuru", "AR-0", db, ["katalog.yonet"], { yalnizBarkod: true }), null, "Ürünler'in kutusu stok kodunu listede arar");
    await k.urunOlustur(kisi.ana, "nakuru", { ad: "İkinci Noktalı", sku: "AR-0..", fiyat: 100_00 }, db);
    assert.equal(await kodla("AR-0"), null, "iki ürün tutarsa hiçbiri");
    assert.equal(await kodla("AR-0.."), "İkinci Noktalı");
    await k.urunOlustur(kisi.ana, "nakuru", { ad: "Noktasız", sku: "AR-0", fiyat: 100_00 }, db);
    assert.equal(await kodla("AR-0"), "Noktasız");
  });
});
