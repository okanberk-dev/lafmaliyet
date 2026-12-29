// Mağaza'nın bölümleri ve bölüm adı kuralı, veri katmanı (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri, Bölüm adları), gerçek
// Postgres'te.
// - iç depo kullanmayan mağazada bölüm eklenir, adı değişir, arşivlenir, geri alınır; depo işlemleri orada kapalı kalır;
// - aynı ad tek bölümdür: iki eş zamanlı ekleme, büyük-küçük harf, fazla boşluk, arşivdeki ad;
// - stoğu olan bölümün arşivi: kaydı kapanır, stok değişmez; sayımdaki bölüm arşivlenmez;
// - başka şubenin ve deponun bölümü Mağaza'nın değildir; yetki sunucuda.
//
// MAGAZA_BOLUMU_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-bolumu-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { BOLUM_ACIK_BELGE, BOLUM_AD_AYRILMIS, BOLUM_AD_BARKOD, BOLUM_AD_VAR_MAGAZA, BOLUM_ARSIVDE, BOLUM_COK_MAGAZA, BOLUM_SAYISI_EN_COK, BOLUM_YETKI_YOK, BOLUM_YOK } from "../src/lib/perakende/depo-bolumu";
import { adAnahtari, DEPO_KAPALI, DEPO_YOK } from "../src/lib/perakende/ic-depo";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MAGAZA_BOLUMU_TEST_DATABASE_URL;
const DB_NAME = `lm_magaza_bolumu_${process.pid}`;
const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("Mağaza'nın bölümleri, veritabanında", { skip: !SERVER_URL && "MAGAZA_BOLUMU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let depo: number;
  const kisi = {} as Record<"yonetici" | "mudur" | "personel" | "obur", Kisi>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "magaza-bolumu-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "kisumu", name: "Kisumu", sortOrder: 5, ...MAGAZA, features: [...STOKLU, "icdepo"] },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId });
    kisi.yonetici = await u("Akinyi", "akinyi@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.obur = await u("Atieno", "atieno@ornek.com", "manager", "kisumu");
    depo = (await db.insert(s.magazaDepolari).values({ branchId: "kisumu", ad: "Arka depo" }).returning({ id: s.magazaDepolari.id }))[0].id;
    y = await import("../src/server/perakende/depo-bolumu");
    b = await import("../src/server/perakende/stok-belgesi");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const red = (p: Promise<unknown>, cumle: string) =>
    assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.stack);
      assert.equal(e.message, cumle);
      return true;
    });
  const gecmis = async () => (await db.select({ action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
  const bolumler = (sube = "nairobi") => y.depolarinBolumleri(db, sube, [null]);
  const ekle = (ad: string, sube = "nairobi", kim = kisi.mudur) => y.bolumKaydet(kim, sube, null, { ad }, db);
  /** Aynı işlemde bulan ya da ekleyen iç yol (sayım ekranı, okutmayla gelen ad) */
  const bulYaDaEkle = (ad: string, sube = "nairobi", yer: number | null = null) => db.transaction((tx) => y.bolumBulYaDaEkle(tx, kisi.personel, sube, yer, ad));

  test("iç depo kullanmayan mağazada bölüm eklenir ve adı değişir; depo işlemi orada kapalı", async () => {
    const k1 = await ekle("Koridor 1");
    assert.deepEqual(await gecmis(), { action: "Bölüm eklendi", detail: "Mağaza › Koridor 1" });
    await red(y.bolumKaydet(kisi.mudur, "nairobi", 1, { ad: "Raf A" }, db), DEPO_KAPALI);
    await red(ekle("KORİDOR 1"), BOLUM_AD_VAR_MAGAZA);
    await red(ekle("Bölümsüz"), BOLUM_AD_AYRILMIS);
    const r = await y.bolumKaydet(kisi.mudur, "nairobi", null, { id: k1.id, ad: "Koridor Bir" }, db);
    assert.deepEqual(r, { id: k1.id, ad: "Koridor Bir", arsiv: false });
    assert.deepEqual(await gecmis(), { action: "Bölümün adı değişti", detail: "Mağaza › Koridor Bir (önceki adı Koridor 1)" });
    assert.deepEqual(await bolumler(), [{ id: k1.id, depoId: null, ad: "Koridor Bir", arsiv: false }]);
    await y.bolumKaydet(kisi.mudur, "nairobi", null, { id: k1.id, ad: "Koridor 1" }, db);
  });

  // Ad karşılaştırması veritabanının dizininden ince olursa okutma paketi tekil dizine takılır. Dizin `lower(ad)`'dir, sonucu
  // veritabanının diline bağlıdır (C, C.UTF-8, ICU, Türkçe): hepsinde küçülen harf aynı anahtara düşer
  test("ad karşılaştırması veritabanının küçük harfinden ince değildir, veritabanının dili ne olursa olsun", async () => {
    const diller = (await admin`select quote_ident(collname) ad from pg_collation where collencoding in (-1, pg_char_to_encoding('UTF8')) and collisdeterministic
      and collname in ('C', 'POSIX', 'ucs_basic', 'C.utf8', 'C.UTF-8', 'pg_c_utf8', 'pg_unicode_fast', 'en_US.utf8', 'tr_TR.utf8', 'und-x-icu', 'en-x-icu', 'tr-x-icu', 'az-x-icu', 'lt-x-icu', 'el-x-icu', 'de-x-icu')`).map((r) => r.ad as string);
    assert.ok(diller.length > 1, diller.join());
    const harfler: string[] = [];
    for (let n = 0x21; n <= 0x1ffff; n++) if ((n < 0xd800 || n > 0xf8ff) && /\p{L}|\p{M}|\p{N}|\p{S}/u.test(String.fromCodePoint(n))) harfler.push(String.fromCodePoint(n).normalize("NFC"));
    const adlar = [...harfler.map((h) => `a${h}`), ...harfler.map((h) => `${h}a`), "ΟΔΟΣ", "KAPI İÇİ", "I\u0307ç", "Ì", "Į\u0301", "J\u0301"];
    for (const dil of [null, ...diller]) {
      const kucuk = await db.$client.unsafe(`select lower(x${dil ? ` collate ${dil}` : ""}) k from unnest($1::text[]) with ordinality t(x, n) order by n`, [adlar]);
      const farkli = adlar.filter((ad, i) => adAnahtari(ad) !== adAnahtari(kucuk[i].k));
      assert.deepEqual(farkli.slice(0, 5), [], `${dil ?? "veritabanının dili"}: ${farkli.length} ad`);
    }
  });

  test("okutulan kod hiçbir yoldan ada karışmaz: ekleme, ad değiştirme, toplu ekleme, sayarken; kodlu eski ad olduğu gibi kalır", async () => {
    const kodlu = "Koridor 8690000000017";
    const [k1] = await bolumler();
    await red(ekle(kodlu), BOLUM_AD_BARKOD);
    await red(ekle("8690000000017"), BOLUM_AD_BARKOD);
    await red(y.bolumKaydet(kisi.mudur, "nairobi", null, { id: k1.id, ad: kodlu }, db), BOLUM_AD_BARKOD);
    await red(y.bolumleriEkle(kisi.mudur, "nairobi", null, { adlar: ["Raf 9", kodlu] }, db), BOLUM_AD_BARKOD);
    await red(bulYaDaEkle(kodlu), BOLUM_AD_BARKOD);
    assert.deepEqual((await bolumler()).map((x) => x.ad), ["Koridor 1"]);
    const [eski] = await db.insert(s.magazaDepoBolumleri).values({ branchId: "nairobi", ad: kodlu }).returning();
    assert.equal((await y.bolumKaydet(kisi.mudur, "nairobi", null, { id: eski.id, ad: kodlu }, db)).ad, kodlu);
    assert.equal((await bulYaDaEkle(kodlu)).id, eski.id);
    assert.deepEqual((await y.bolumleriEkle(kisi.mudur, "nairobi", null, { adlar: [kodlu] }, db)).var, [{ ad: kodlu, arsiv: false }]);
    await db.delete(s.magazaDepoBolumleri).where(eq(s.magazaDepoBolumleri.id, eski.id));
  });

  test("yetki: personel düzenlemez; başka mağazanın müdürü ve başka yerin kimliği görmez", async () => {
    await red(ekle("Vitrin", "nairobi", kisi.personel), BOLUM_YETKI_YOK);
    await assert.rejects(ekle("Vitrin", "nairobi", kisi.obur));
    const [k1] = await bolumler();
    await red(y.bolumKaydet(kisi.obur, "kisumu", null, { id: k1.id, ad: "Çalıntı" }, db), BOLUM_YOK);
    await red(y.bolumArsivle(kisi.obur, "kisumu", null, k1.id, db), BOLUM_YOK);
    await red(y.bolumKaydet(kisi.obur, "kisumu", depo, { id: k1.id, ad: "Çalıntı" }, db), BOLUM_YOK);
    await red(y.bolumKaydet(kisi.obur, "kisumu", undefined, { ad: "Yersiz" }, db), DEPO_YOK);
    assert.deepEqual(await bolumler("kisumu"), []);
  });

  test("aynı ad iki kez aynı anda eklenirse tek bölüm kalır; depoda ve Mağaza'da aynı ad ayrı iki bölümdür", async () => {
    const l = await Promise.all(Array.from({ length: 6 }, (_, i) => bulYaDaEkle(["Kasa arkası", "KASA ARKASI", " kasa  arkası "][i % 3])));
    assert.equal(new Set(l.map((x) => x.id)).size, 1);
    assert.equal(l.filter((x) => x.durum === "eklendi").length, 1);
    assert.ok(l.every((x) => x.ad === l.find((q) => q.durum === "eklendi")!.ad));
    const iki = await Promise.allSettled([ekle("Vitrin"), ekle("VİTRİN")]);
    assert.deepEqual(iki.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((iki.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message, BOLUM_AD_VAR_MAGAZA);
    const magazada = await ekle("Raf A", "kisumu", kisi.obur);
    const depoda = await y.bolumKaydet(kisi.obur, "kisumu", depo, { ad: "Raf A" }, db);
    assert.notEqual(magazada.id, depoda.id);
    assert.equal((await gecmis()).action, "Depo bölümü eklendi", "deponun geçmişi eskisi gibi");
    assert.equal((await bulYaDaEkle("raf a", "kisumu", depo)).id, depoda.id);
    assert.equal((await bulYaDaEkle("raf a", "kisumu")).id, magazada.id);
  });

  test("kilidi almayan bir yazım aynı adı önce eklediyse o bölüm kullanılır, hata çıkmaz", async () => {
    const t = s.magazaDepoBolumleri;
    let birak = () => {};
    const bekle = new Promise<void>((r) => (birak = r));
    const once = db.transaction(async (tx) => {
      await tx.insert(t).values({ branchId: "nairobi", depoId: null, ad: "Tente altı" });
      await bekle;
    });
    await new Promise((r) => setTimeout(r, 150));
    const iki = bulYaDaEkle("tente altı");
    await new Promise((r) => setTimeout(r, 300));
    birak();
    await once;
    const [kayitli] = await db.select({ id: t.id }).from(t).where(eq(t.ad, "Tente altı"));
    assert.deepEqual(await iki, { id: kayitli.id, ad: "Tente altı", durum: "var" });
  });

  test("ad kuralı: arşivdeki aynı ad geri alınır, barkoda benzeyen ad bölüm olmaz, 200'den fazlası açılmaz", async () => {
    const v = (await bolumler()).find((x) => /vitrin/i.test(x.ad.toLocaleLowerCase("tr")))!;
    await y.bolumArsivle(kisi.mudur, "nairobi", null, v.id, db);
    assert.deepEqual(await gecmis(), { action: "Bölüm arşivlendi", detail: `Mağaza › ${v.ad}` });
    assert.deepEqual(await bulYaDaEkle("vitrin"), { id: v.id, ad: v.ad, durum: "geri_alindi" });
    assert.deepEqual(await gecmis(), { action: "Bölüm arşivden geri alındı", detail: `Mağaza › ${v.ad}` });
    assert.equal((await bolumler()).find((x) => x.id === v.id)!.arsiv, false);
    await red(bulYaDaEkle("8690000000017"), BOLUM_AD_BARKOD);
    await red(bulYaDaEkle("  "), "Bölüm adını yazın");
    const var_ = (await bolumler("kisumu")).length;
    await y.bolumleriEkle(kisi.obur, "kisumu", null, { adlar: Array.from({ length: BOLUM_SAYISI_EN_COK - var_ }, (_, i) => `Göz ${i + 1}`) }, db);
    await red(ekle("Fazla", "kisumu", kisi.obur), BOLUM_COK_MAGAZA);
    await red(bulYaDaEkle("Fazla", "kisumu"), BOLUM_COK_MAGAZA);
    assert.equal((await bulYaDaEkle("göz 7", "kisumu")).durum, "var", "sınırdayken de var olan ad bulunur");
  });

  test("stoğu olan bölüm arşivlenir: kaydı kapanır, sayıları silinmez; sayımdaki bölüm arşivlenmez", async () => {
    const x = await ekle("Orta ada");
    const [urun] = await db.insert(s.perakendeUrunler).values({ branchId: "nairobi", ad: "Pamuklu havlu", barkod: "8690000000024", fiyat: 1_000_00 }).returning({ id: s.perakendeUrunler.id });
    const h = s.magazaStokBolumHareketleri;
    await db.insert(h).values({ branchId: "nairobi", bolumId: x.id, urunId: urun.id, miktar: 7, islemId: randomUUID(), an: new Date(Date.now() - 60_000) });
    const { id } = await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "bolum", bolumler: [x.id] }, db);
    await red(y.bolumArsivle(kisi.mudur, "nairobi", null, x.id, db), BOLUM_ACIK_BELGE);
    await b.belgeyiIptalEt(kisi.mudur, id, "Sınama bitti", db);
    await y.bolumArsivle(kisi.mudur, "nairobi", null, x.id, db);
    assert.match((await gecmis()).detail!, /^Mağaza › Orta ada \(kayıtlı 7 adet/);
    const satirlar = await db.select({ miktar: h.miktar }).from(h).where(eq(h.bolumId, x.id)).orderBy(h.id);
    assert.deepEqual(satirlar.map((r) => r.miktar), [7, -7], "eski kayıt durur, karşılığı yazılır");
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "bolum", bolumler: [x.id] }, db), BOLUM_ARSIVDE);
  });

  test("birden çok bölüm tek seferde; yeniden adlandırılan bölüm ürünün son bilinen yerinde de yeni adıyla", async () => {
    const r = await y.bolumleriEkle(kisi.mudur, "nairobi", null, { adlar: ["Raf 1", "Raf 2", "koridor 1"] }, db);
    assert.deepEqual([r.eklenen.map((x) => x.ad), r.var], [["Raf 1", "Raf 2"], [{ ad: "Koridor 1", arsiv: false }]]);
    assert.equal((await gecmis()).action, "Bölümler eklendi");
    const raf1 = (await bolumler()).find((x) => x.ad === "Raf 1")!;
    const [{ id: urunId }] = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "nairobi")).limit(1);
    await db.insert(s.magazaStokRafKayitlari).values({ branchId: "nairobi", urunId, depoId: null, raflar: ["Raf 1", "Üst"], kaynak: "bolum", an: new Date() });
    await y.bolumKaydet(kisi.mudur, "nairobi", null, { id: raf1.id, ad: "Havlu rafı" }, db);
    const [k] = await db.select({ raflar: s.magazaStokRafKayitlari.raflar }).from(s.magazaStokRafKayitlari).where(sql`${s.magazaStokRafKayitlari.depoId} is null and ${s.magazaStokRafKayitlari.urunId} = ${urunId}`);
    assert.deepEqual(k.raflar, ["Havlu rafı", "Üst"]);
  });
});
