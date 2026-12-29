// Mağazanın iç depoları ve depo transferi, veri katmanı (docs/MAGAZA-STOK.md › İç depolar ve depo transferi), gerçek
// Postgres'te:
// - kapı: depoları yalnız yönetici ve müdür düzenler ve tam listeyi görür; İç depolar kapalıysa yazım durur, seçenekler boş;
//   kasa seviye 3'ü bildirmediyse seçenekler boş ve depolu belge açılmaz; kafe, "Tümü" ve başka şube reddedilir;
// - ekleme ve düzenleme: ad büyük-küçük harf ayrımsız tekil (arşiv dahil), kod tekil, "Mağaza" ayrılmış, en çok 50 depo;
//   işlem geçmişi; iki depo aynı anda yalnız harf büyüklüğüyle ayrılan adlara çevrilirse ikincisi durur;
// - belge açma: depolu mal kabul, çıkış ve sayım; transfer (Mağaza → depo, depo → depo); başka şubenin deposu ve arşivdeki
//   depo reddedilir; Mağaza'daki belge bugünkü gibi (kasa seviyesi ve özellik sorulmaz, işlem geçmişi aynı);
// - transfer: sayan tamamlar; işlem geçmişi yönüyle; Tamamla penceresinde kaynakta bilinenden fazlası yalnız yetkilide
//   (personelin yanıtında anahtar yok); İç depolar kapatılınca depolu belge tamamlanmaz, iptal edilir;
// - arşiv: açık belgesi olan ya da stoğu olan depo arşivlenmez; arşivdeki depo seçilmez; arşivden çıkarılır; arşiv ile
//   belge açma ya da Tamamla yarışında ya belge arşivi görür ya arşiv açık belgeyi (arşivdeki depoda açık belge kalmaz);
// - başlıklar: belgenin yeri ve transferin hedefi adıyla; Mağaza'daki belgede boş.
//
// IC_DEPO_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/ic-depo-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import {
  DEPO_ACIK_BELGE,
  DEPO_AD_AYRILMIS,
  DEPO_AD_VAR,
  DEPO_ARSIVDE,
  DEPO_COK,
  DEPO_DOLU,
  DEPO_EN_COK,
  DEPO_KAPALI,
  DEPO_KOD_VAR,
  DEPO_YETKI_YOK,
  DEPO_YOK,
  TRANSFER_AYNI_YER,
} from "../src/lib/perakende/ic-depo";
import { DEPO_KASA_ESKI } from "../src/lib/perakende/stok-kasa";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.IC_DEPO_TEST_DATABASE_URL;
const DB_NAME = `lm_ic_depo_${process.pid}`;

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("mağazanın iç depoları, veritabanında", { skip: !SERVER_URL && "IC_DEPO_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let d: typeof import("../src/server/perakende/ic-depo");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "mombasaMuduru", Kisi>;
  const urun = { bej: 0, gri: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "ic-depo-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar" });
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
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA, features: [...STOKLU, "icdepo"] },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA, features: [...STOKLU, "icdepo"] },
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA, features: STOKLU },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    k = await import("../src/server/perakende/katalog");
    const yeni = async (ad: string, barkod: string) => (await k.urunOlustur(kisi.ana, "nairobi", { ad, barkod, kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 })).urun.id;
    urun.bej = await yeni("Duvet Cover Beige", "8680000000013");
    urun.gri = await yeni("Duvet Cover Grey", "8680000000020");
    d = await import("../src/server/perakende/ic-depo");
    b = await import("../src/server/perakende/stok-belgesi");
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
  /** Kasanın son bildirdiği sözleşme seviyesi (bağlantı sorusunun kaydı) */
  const seviye = async (sube: string, v: number) =>
    db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${sube}`}, ${JSON.stringify({ seviye: v, at: new Date().toISOString() })}::jsonb)
      on conflict (key) do update set value = excluded.value`);
  const ozellik = async (sube: string, features: string[]) => db.update(s.branches).set({ features }).where(eq(s.branches.id, sube));
  const gecmis = async (action: string) => (await db.select().from(s.activityLog).where(eq(s.activityLog.action, action)).orderBy(desc(s.activityLog.id)))[0]?.detail ?? null;
  const simdi = () => new Date().toISOString();
  const okut = (kim: Kisi, belgeId: number, urunId: number, adet = 1) =>
    b.okutmalariYaz(kim, belgeId, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: simdi(), olaylar: Array.from({ length: adet }, () => ({ id: randomUUID(), zaman: simdi(), adet: 1, urunId })) }, db);
  const ozet = async (sube: string, bakiyeler: [number, number][], depoBakiyeleri: [number, number, number][] | null) => {
    await db
      .insert(s.magazaStokOzetleri)
      .values({ branchId: sube, egitim: false, an: new Date("2026-12-20T09:00:00Z"), neden: "belge", bakiyeler, depoBakiyeleri, kasaKimligi: "kasa_depo_01", anahtar: randomUUID() })
      .onConflictDoUpdate({ target: [s.magazaStokOzetleri.branchId, s.magazaStokOzetleri.egitim], set: { bakiyeler, depoBakiyeleri } });
  };

  let arka = 0;
  let raf = 0;

  test("kapı: personel depoları düzenlemez ve listeyi görmez; kafe, Tümü ve başka şube reddedilir; İç depolar kapalıyken yazım durur", async () => {
    await red(d.depoKaydet(kisi.personel, "nairobi", { ad: "Arka depo" }, db), DEPO_YETKI_YOK);
    await red(d.depolariListele(kisi.personel, "nairobi", db), DEPO_YETKI_YOK);
    await red(d.depoKaydet(kisi.ana, "tuzla", { ad: "Arka depo" }, db), /perakende şubesi değil/);
    await red(d.depolariListele(kisi.ana, ALL_BRANCHES, db), /tek mağazada/);
    await red(d.depoKaydet(kisi.mombasaMuduru, "nairobi", { ad: "Arka depo" }, db), /kendi şubenizde/);
    await red(d.depoKaydet(kisi.ana, "kisumu", { ad: "Arka depo" }, db), DEPO_KAPALI);
    // Okuma kapısı açık (liste boş); seçenekler özellik kapalıyken boş
    assert.deepEqual(await d.depolariListele(kisi.ana, "kisumu", db), []);
    assert.deepEqual(await d.depoSecenekleri(kisi.ana, "kisumu", db), []);
  });

  test("ekleme ve düzenleme: ad tekil (büyük-küçük harf ayrımsız), kod tekil, Mağaza ayrılmış; işlem geçmişi", async () => {
    const a = await d.depoKaydet(kisi.mudur, "nairobi", { ad: " Arka  depo ", kod: "wh-1" }, db);
    assert.deepEqual({ ad: a.ad, kod: a.kod, not: a.not, arsiv: a.arsiv }, { ad: "Arka depo", kod: "WH-1", not: null, arsiv: false });
    arka = a.id;
    assert.equal(await gecmis("Depo eklendi"), "Arka depo (WH-1)");
    raf = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Üst raf", not: "Kat 2" }, db)).id;
    await red(d.depoKaydet(kisi.mudur, "nairobi", { ad: "ARKA DEPO" }, db), DEPO_AD_VAR);
    await red(d.depoKaydet(kisi.mudur, "nairobi", { ad: "Yan depo", kod: "WH-1" }, db), DEPO_KOD_VAR);
    await red(d.depoKaydet(kisi.mudur, "nairobi", { ad: "Mağaza" }, db), DEPO_AD_AYRILMIS);
    await red(d.depoKaydet(kisi.mudur, "nairobi", { ad: "shop floor" }, db), DEPO_AD_AYRILMIS);
    // Başka şube aynı adı ve kodu alır; başka şubenin deposu kimliğiyle düzenlenmez
    const m = await d.depoKaydet(kisi.mombasaMuduru, "mombasa", { ad: "Arka depo", kod: "WH-1" }, db);
    await red(d.depoKaydet(kisi.mudur, "nairobi", { id: m.id, ad: "Başka" }, db), DEPO_YOK);
    // Düzenleme: adı değişir, kendi adıyla çakışmaz; değişmeyen kayıt işlem geçmişine yazılmaz
    const g = await d.depoKaydet(kisi.mudur, "nairobi", { id: raf, ad: "Üst Raf", not: "Kat 2" }, db);
    assert.equal(g.ad, "Üst Raf");
    assert.equal(await gecmis("Depo güncellendi"), "Üst Raf: ad (önceki adı Üst raf)");
    await red(d.depoKaydet(kisi.mudur, "nairobi", { id: raf, ad: "arka depo" }, db), DEPO_AD_VAR);
    const liste = await d.depolariListele(kisi.mudur, "nairobi", db);
    assert.deepEqual(
      liste.map((x) => [x.ad, x.kod, x.arsiv, x.urun, x.adet]),
      [
        ["Arka depo", "WH-1", false, null, null],
        ["Üst Raf", null, false, null, null],
      ],
    );
  });

  test("en çok 50 depo (arşiv dahil) bir mağazada", async () => {
    await ozellik("kisumu", [...STOKLU, "icdepo"]);
    for (let i = 0; i < DEPO_EN_COK; i++) await db.insert(s.magazaDepolari).values({ branchId: "kisumu", ad: `Depo ${i}` });
    await red(d.depoKaydet(kisi.ana, "kisumu", { ad: "Bir fazla" }, db), DEPO_COK);
    await ozellik("kisumu", STOKLU);
  });

  test("seviye kapısı: kasa seviye 3'ü bildirmediyse seçenekler boş, depolu belge ve transfer açılmaz; Mağaza'daki belge bugünkü gibi", async () => {
    await seviye("nairobi", 2);
    assert.deepEqual(await d.depoSecenekleri(kisi.personel, "nairobi", db), []);
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: arka }, db), DEPO_KASA_ESKI);
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", hedefDepo: arka }, db), DEPO_KASA_ESKI);
    // Mağaza'daki belge: seviye ve özellik sorulmaz, işlem geçmişi bugünkü metinle
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" }, db);
    assert.equal(await gecmis("Mal kabul açıldı"), `Mal kabul #${mk.id}: kaynak duzeltme`);
    await b.belgeyiIptalEt(kisi.mudur, mk.id, "Yanlış açıldı", db);
    // İç depolar kapalı mağazada depolu belge açılmaz (seviyeden önce)
    await seviye("kisumu", 3);
    await red(b.belgeAc(kisi.ana, "kisumu", { tur: "cikis", neden: "hasar", depo: 1 }, db), DEPO_KAPALI);
    await red(b.belgeAc(kisi.ana, "kisumu", { tur: "transfer", hedefDepo: 1 }, db), DEPO_KAPALI);
  });

  test("belge açma: depolu mal kabul ve sayım, transfer; başka şubenin deposu ve aynı yer reddedilir; başlıkta yer adıyla", async () => {
    await seviye("nairobi", 3);
    assert.deepEqual(
      (await d.depoSecenekleri(kisi.personel, "nairobi", db)).map((x) => x.ad),
      ["Arka depo", "Üst Raf"],
    );
    const mombasaDeposu = (await d.depolariListele(kisi.ana, "mombasa", db))[0].id;
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "cikis", neden: "hasar", depo: mombasaDeposu }, db), DEPO_YOK);
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", depo: arka, hedefDepo: arka }, db), TRANSFER_AYNI_YER);
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: arka }, db);
    assert.equal(await gecmis("Mal kabul açıldı"), `Mal kabul #${mk.id}: kaynak duzeltme; yer Arka depo`);
    const sy = await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam", depo: raf }, db);
    assert.equal(await gecmis("Sayım açıldı"), `Sayım #${sy.id}: tam sayım; yer Üst Raf`);
    const tr = await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", hedefDepo: arka }, db);
    assert.deepEqual({ tur: tr.tur, durum: tr.durum }, { tur: "transfer", durum: "taslak" });
    assert.equal(await gecmis("Depo transferi açıldı"), `Depo transferi #${tr.id}: Mağaza → Arka depo`);
    // Başlık: yer ve hedef adıyla (her role); Mağaza'daki belgede boş
    const baslik = (await b.belgeGetir(kisi.personel, tr.id, db)).belge;
    assert.deepEqual([baslik.depo, baslik.hedefDepo], [null, { id: arka, ad: "Arka depo" }]);
    const liste = await b.belgeleriListele(kisi.personel, "nairobi", { tur: "transfer" }, db);
    assert.deepEqual(liste.belgeler.map((x) => [x.id, x.depo, x.hedefDepo]), [[tr.id, null, { id: arka, ad: "Arka depo" }]]);
    const mkBaslik = await b.fisBasligi(kisi.personel, mk.id, "nairobi", "mal_kabul", db);
    assert.deepEqual([mkBaslik.depo, mkBaslik.hedefDepo], [{ id: arka, ad: "Arka depo" }, null]);
    // Mal kabul adresi transferi açmaz
    await red(b.fisBasligi(kisi.personel, tr.id, "nairobi", "mal_kabul", db), "Belge bulunamadı");
    await b.belgeyiIptalEt(kisi.mudur, mk.id, "Yanlış açıldı", db);
    await b.belgeyiIptalEt(kisi.mudur, sy.id, "Yanlış açıldı", db);
    await b.belgeyiIptalEt(kisi.mudur, tr.id, "Yanlış açıldı", db);
  });

  test("transfer: sayan tamamlar; kaynakta bilinenden fazlası yalnız yetkilinin penceresinde; işlem geçmişi yönüyle", async () => {
    const tr = await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", hedefDepo: arka }, db);
    await okut(kisi.personel, tr.id, urun.bej, 3);
    await okut(kisi.personel, tr.id, urun.gri, 1);
    // Özet yokken uyarı yok; personelin yanıtında anahtar hiç yok
    const pOnce = await b.tamamlamaOnizlemesi(kisi.personel, tr.id, "nairobi", db);
    assert.equal(pOnce.tur, "transfer");
    assert.ok(!("kaynakUyarisi" in pOnce));
    assert.equal((await b.tamamlamaOnizlemesi(kisi.mudur, tr.id, "nairobi", db)).kaynakUyarisi, null);
    // Kasanın özeti: bej toplam 5, ikisi arka depoda → Mağaza'da 3 (aşılmaz); gri toplam 2, ikisi arka depoda → Mağaza'da 0
    await ozet("nairobi", [[urun.bej, 5], [urun.gri, 2]], [[arka, urun.bej, 2], [arka, urun.gri, 2]]);
    const uyari = (await b.tamamlamaOnizlemesi(kisi.mudur, tr.id, "nairobi", db)).kaynakUyarisi;
    assert.deepEqual(uyari, { satirlar: [{ ad: "Duvet Cover Grey", aktarilan: 1, bilinen: 0 }], toplam: 1, an: "2026-12-20T09:00:00.000Z" });
    assert.ok(!("kaynakUyarisi" in (await b.tamamlamaOnizlemesi(kisi.personel, tr.id, "nairobi", db))));
    // Kaynak depoyken kasa dağılımı bildirmediyse hesaplanmaz
    const geri = await b.belgeAc(kisi.mudur, "nairobi", { tur: "transfer", depo: raf }, db);
    await okut(kisi.mudur, geri.id, urun.bej, 1);
    await ozet("nairobi", [[urun.bej, 5]], null);
    assert.equal((await b.tamamlamaOnizlemesi(kisi.mudur, geri.id, "nairobi", db)).kaynakUyarisi, null);
    // Uyarı engel değildir: personel tamamlar
    const t = await b.belgeyiTamamla(kisi.personel, tr.id, db);
    assert.equal(t.durum, "onaylandi");
    assert.equal(await gecmis("Depo transferi tamamlandı"), `Depo transferi #${tr.id}: Mağaza → Arka depo; 2 kalem, 4 adet`);
    await b.belgeyiIptalEt(kisi.mudur, geri.id, "Yanlış açıldı", db);
    // Taslakken iptal edilen transferin okutmaları durur (salt okunur)
    const iptal = await b.belgeGetir(kisi.personel, geri.id, db);
    assert.deepEqual([iptal.belge.durum, iptal.okutma, iptal.satirlar.map((x) => [x.urunId, x.sayilan])], ["iptal", 1, [[urun.bej, 1]]]);
  });

  test("transferin kaynağı: tamamlanmış, kasanın uygulamasını bekleyen belge çıktığı yerden düşer, girdiği yere eklenir; sayım ve geri çekilen belge sayılmaz", async () => {
    await db.insert(s.branches).values({ id: "thika", name: "Thika", sortOrder: 7, ...MAGAZA, features: [...STOKLU, "icdepo"] });
    await seviye("thika", 3);
    const [p] = await db.insert(s.users).values({ name: "Mumbi", email: "mumbi@ornek.com", role: "staff", branchId: "thika", passwordHash: "x" }).returning({ id: s.users.id });
    const sayan: Kisi = { id: p.id, name: "Mumbi", role: "staff", branchId: "thika" };
    const yeni = async (ad: string, barkod: string) => (await k.urunOlustur(kisi.ana, "thika", { ad, barkod, fiyat: 1_000_00 }, db)).urun.id;
    const [havlu, tepsi] = [await yeni("Deneme Havlu", "8680000000013"), await yeni("Deneme Tepsi", "8680000000020")];
    const [on, ust] = [(await d.depoKaydet(kisi.ana, "thika", { ad: "Arka oda" }, db)).id, (await d.depoKaydet(kisi.ana, "thika", { ad: "Üst kat" }, db)).id];
    // Mağaza'da 8 havlu ve 5 tepsi; arka odada 2 havlu
    await ozet("thika", [[havlu, 10], [tepsi, 5]], [[on, havlu, 2]]);
    const ac = async (girdi: Parameters<typeof b.belgeAc>[2], ...satirlar: [number, number][]) => {
      const { id } = await b.belgeAc(kisi.ana, "thika", girdi, db);
      for (const [u, n] of satirlar) await okut(kisi.ana, id, u, n);
      return id;
    };
    const uyari = async (id: number) => (await b.tamamlamaOnizlemesi(kisi.ana, id, "thika", db)).kaynakUyarisi;
    const an = "2026-12-20T09:00:00.000Z";

    const yeniTransfer = await ac({ tur: "transfer", hedefDepo: ust }, [havlu, 6], [tepsi, 5]);
    assert.equal(await uyari(yeniTransfer), null, "bekleyen belge yok: Mağaza'da 8 ve 5 var");
    const ilk = await ac({ tur: "transfer", hedefDepo: on }, [havlu, 3]);
    assert.equal(await uyari(yeniTransfer), null, "taslak belge malı ayırmaz");
    await b.belgeyiTamamla(kisi.ana, ilk, db);
    assert.deepEqual(await uyari(yeniTransfer), { satirlar: [{ ad: "Deneme Havlu", aktarilan: 6, bilinen: 5 }], toplam: 1, an, bekleyen: true });
    const personelin = async () => b.tamamlamaOnizlemesi(sayan, yeniTransfer, "thika", db);
    assert.equal((await personelin()).kaynagaBak, true);
    assert.ok(!("kaynakUyarisi" in (await personelin())), "personele sayı gitmez");
    // Arka odaya girecek 3 havlu oradan alınabilir: 2 + 3
    const arkadan = await ac({ tur: "transfer", depo: on, hedefDepo: ust }, [havlu, 5]);
    assert.equal(await uyari(arkadan), null);

    // Stok çıkışı da çıktığı yerden düşer, mal kabul girdiği yere eklenir; başka yerin belgesi karışmaz
    const cikis = await ac({ tur: "cikis", neden: "hasar", not: "Kırık" }, [tepsi, 1]);
    await b.belgeyiTamamla(kisi.ana, cikis, db);
    assert.deepEqual((await uyari(yeniTransfer))?.satirlar, [{ ad: "Deneme Havlu", aktarilan: 6, bilinen: 5 }, { ad: "Deneme Tepsi", aktarilan: 5, bilinen: 4 }]);
    const depoya = await ac({ tur: "mal_kabul", kaynakTur: "duzeltme", not: "Deneme", depo: on }, [havlu, 9]);
    await b.belgeyiTamamla(kisi.ana, depoya, db);
    assert.equal((await uyari(yeniTransfer))?.toplam, 2);
    const magazaya = await ac({ tur: "mal_kabul", kaynakTur: "duzeltme", not: "Deneme" }, [havlu, 1]);
    await b.belgeyiTamamla(kisi.ana, magazaya, db);
    assert.deepEqual((await uyari(yeniTransfer))?.satirlar, [{ ad: "Deneme Tepsi", aktarilan: 5, bilinen: 4 }]);

    // Geri çekilen belge artık beklemez; kasanın uyguladığı belge özettedir, bir daha düşmez
    await b.belgeyiGeriCek(kisi.ana, cikis, "Yanlış ürün", db);
    assert.equal(await uyari(yeniTransfer), null);
    await db.update(s.magazaStokBelgeleri).set({ durum: "uygulandi" }).where(inArray(s.magazaStokBelgeleri.id, [ilk, magazaya]));
    await okut(kisi.ana, yeniTransfer, havlu, 3);
    const son = await uyari(yeniTransfer);
    assert.deepEqual(son, { satirlar: [{ ad: "Deneme Havlu", aktarilan: 9, bilinen: 8 }], toplam: 1, an }, "yalnız özet: bekleyen denmez");
  });

  test("İç depolar kapatılınca depolu belge tamamlanmaz (iptal edilir); Mağaza'daki belge etkilenmez", async () => {
    const tr = await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", depo: arka, hedefDepo: raf }, db);
    await okut(kisi.personel, tr.id, urun.bej, 1);
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" }, db);
    await okut(kisi.personel, mk.id, urun.bej, 1);
    await ozellik("nairobi", STOKLU);
    try {
      await red(b.belgeyiTamamla(kisi.personel, tr.id, db), DEPO_KAPALI);
      assert.deepEqual(await d.depoSecenekleri(kisi.personel, "nairobi", db), []);
      await red(d.depoArsivle(kisi.mudur, "nairobi", raf, db), DEPO_KAPALI);
      assert.equal((await b.belgeyiTamamla(kisi.personel, mk.id, db)).durum, "onaylandi");
      assert.equal((await b.belgeyiIptalEt(kisi.mudur, tr.id, "Özellik kapandı", db)).durum, "iptal");
    } finally {
      await ozellik("nairobi", [...STOKLU, "icdepo"]);
    }
  });

  test("arşiv: açık belgesi ya da stoğu olan depo arşivlenmez; arşivdeki depo seçilmez; arşivden çıkar", async () => {
    // Açık transfer hedefi
    const tr = await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", hedefDepo: raf }, db);
    await red(d.depoArsivle(kisi.mudur, "nairobi", raf, db), DEPO_ACIK_BELGE);
    await red(d.depoArsivle(kisi.personel, "nairobi", raf, db), DEPO_YETKI_YOK);
    await b.belgeyiIptalEt(kisi.mudur, tr.id, "Yanlış açıldı", db);
    // Kasanın son gerçek özetinde stok var
    await ozet("nairobi", [[urun.bej, 5]], [[raf, urun.bej, 1]]);
    await red(d.depoArsivle(kisi.mudur, "nairobi", raf, db), DEPO_DOLU);
    assert.deepEqual(
      (await d.depolariListele(kisi.mudur, "nairobi", db)).map((x) => [x.ad, x.urun, x.adet]),
      [
        ["Arka depo", 0, 0],
        ["Üst Raf", 1, 1],
      ],
    );
    // Sıfır miktar stok sayılmaz
    await ozet("nairobi", [[urun.bej, 5]], [[raf, urun.bej, 0]]);
    const a = await d.depoArsivle(kisi.mudur, "nairobi", raf, db);
    assert.equal(a.arsiv, true);
    assert.equal(await gecmis("Depo arşivlendi"), "Üst Raf");
    // Arşivdeki depo: seçenekte yok, belgede seçilmez; adı yine tekil
    assert.deepEqual((await d.depoSecenekleri(kisi.personel, "nairobi", db)).map((x) => x.ad), ["Arka depo"]);
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", depo: raf }, db), DEPO_ARSIVDE);
    await red(d.depoKaydet(kisi.mudur, "nairobi", { ad: "üst raf" }, db), DEPO_AD_VAR);
    // Geçmiş belgede adı görünür
    const iptal = (await db.select().from(s.magazaStokBelgeleri).where(and(eq(s.magazaStokBelgeleri.id, tr.id))))[0];
    assert.deepEqual((await b.belgeGetir(kisi.mudur, iptal.id, db)).belge.hedefDepo, { id: raf, ad: "Üst Raf" });
    // Arşivden çıkar
    const g = await d.depoGeriAl(kisi.mudur, "nairobi", raf, db);
    assert.equal(g.arsiv, false);
    assert.equal(await gecmis("Depo arşivden çıkarıldı"), "Üst Raf");
    assert.deepEqual((await d.depoSecenekleri(kisi.personel, "nairobi", db)).map((x) => x.ad), ["Arka depo", "Üst Raf"]);
  });

  // ---------------------------------------------------------------- Yarışlar

  /**
   * İki yazımı belirli bir sırayla yarıştırır: ayrı bir bağlantı işlem geçmişi tablosunu SHARE kipinde tutar (her yazım son
   * adımında oraya yazar ve orada bekler). `ilk` başlar ve kilit beklemeye düşer, sonra `ikinci` başlar ve o da bekler
   * (ilkinin satır ya da danışma kilidinde ya da işlem geçmişinde); kilit bırakılınca ikisi biter. Bekleyen sayısı
   * pg_stat_activity'den; `sira` iki beklemenin de kurulduğunu söyler (yarış gerçekten oldu)
   */
  const sirayla = async (ilk: () => Promise<unknown>, ikinci: () => Promise<unknown>) => {
    const tutan = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const gozcu = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const bekleyen = async (n: number) => {
      for (let i = 0; i < 500; i++) {
        const [{ sayi }] = await gozcu<{ sayi: number }[]>`select count(*)::int as sayi from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
        if (sayi >= n) return true;
        await new Promise((r) => setTimeout(r, 10));
      }
      return false;
    };
    let birak!: () => void;
    const birakildi = new Promise<void>((r) => (birak = r));
    let tutuldu!: () => void;
    const kilitli = new Promise<void>((r) => (tutuldu = r));
    const islem = tutan.begin(async (t) => {
      await t`lock table activity_log in share mode`;
      tutuldu();
      await birakildi;
    });
    try {
      await Promise.race([kilitli, islem]);
      const x = Promise.allSettled([ilk()]);
      const birinci = await bekleyen(1);
      const y = Promise.allSettled([ikinci()]);
      const ikisi = await bekleyen(2);
      birak();
      await islem;
      const [[a], [b2]] = await Promise.all([x, y]);
      return { ilk: a, ikinci: b2, sira: birinci && ikisi };
    } finally {
      birak();
      await islem.catch(() => {});
      await Promise.all([tutan.end(), gozcu.end()]);
    }
  };
  const mesaj = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? "ok" : (r.reason as Error).message);
  const yeniDepo = async (ad: string) => (await d.depoKaydet(kisi.mudur, "nairobi", { ad }, db)).id;
  /** Depo arşivde ve onu kaynak ya da hedef olarak kullanan açık belge var mı (olmamalı) */
  const arsivdeAcikBelge = async (depo: number) => {
    const t = s.magazaStokBelgeleri;
    const [r] = await db.select({ arsiv: s.magazaDepolari.arsivlendiAt }).from(s.magazaDepolari).where(eq(s.magazaDepolari.id, depo));
    const acik = await db
      .select({ id: t.id })
      .from(t)
      .where(and(or(eq(t.depoId, depo), eq(t.hedefDepoId, depo)), inArray(t.durum, ["sayiliyor", "kasada", "incelemede", "taslak", "onaylandi"])));
    return r.arsiv !== null && acik.length > 0;
  };

  test("yarış: iki depo aynı anda yalnız büyük-küçük harfle ayrılan adlara çevrilirse ikincisi durur", async () => {
    // Veritabanının lower(ad) dizini Türkçe I/ı'yı hiçbir yerel ayarda eşlemez: yalnız uygulamanın sıralı denetimi durdurur
    const x = await yeniDepo("Ad yarışı 1");
    const y = await yeniDepo("Ad yarışı 2");
    const r = await sirayla(
      () => d.depoKaydet(kisi.mudur, "nairobi", { id: x, ad: "KIRMIZI RAF" }, db),
      () => d.depoKaydet(kisi.ana, "nairobi", { id: y, ad: "kırmızı raf" }, db),
    );
    assert.ok(r.sira, "iki yazım da kilit bekledi");
    assert.deepEqual([mesaj(r.ilk), mesaj(r.ikinci)], ["ok", DEPO_AD_VAR]);
    const adlar = new Map((await d.depolariListele(kisi.mudur, "nairobi", db)).map((z) => [z.id, z.ad]));
    assert.deepEqual([adlar.get(x), adlar.get(y)], ["KIRMIZI RAF", "Ad yarışı 2"]);
    // Adını değiştirmeden kaydetmek (yalnız not) ikisinde de geçer: ikiz ad kalmadı
    assert.equal((await d.depoKaydet(kisi.mudur, "nairobi", { id: x, ad: "KIRMIZI RAF", not: "Kat 3" }, db)).not, "Kat 3");
    assert.equal((await d.depoKaydet(kisi.mudur, "nairobi", { id: y, ad: "Ad yarışı 2", not: "Kat 3" }, db)).not, "Kat 3");
  });

  test("yarış: arşiv ile depolu belge açma aynı anda; ya belge arşivi görür ya arşiv açık belgeyi, arşivdeki depoda açık belge kalmaz", async () => {
    await seviye("nairobi", 3);
    // Arşiv önce: belge depo satırında bekler, sonra arşivi görür
    const once = await yeniDepo("Yarış deposu 1");
    const r1 = await sirayla(
      () => d.depoArsivle(kisi.mudur, "nairobi", once, db),
      () => b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", hedefDepo: once }, db),
    );
    assert.ok(r1.sira, "iki yazım da kilit bekledi");
    assert.deepEqual([mesaj(r1.ilk), mesaj(r1.ikinci)], ["ok", DEPO_ARSIVDE]);
    assert.equal(await arsivdeAcikBelge(once), false);
    // Belge önce (depo kaynak): arşiv depo satırında bekler, sonra açık belgeyi görür
    const sonra = await yeniDepo("Yarış deposu 2");
    const r2 = await sirayla(
      () => b.belgeAc(kisi.mudur, "nairobi", { tur: "transfer", depo: sonra }, db),
      () => d.depoArsivle(kisi.mudur, "nairobi", sonra, db),
    );
    assert.ok(r2.sira, "iki yazım da kilit bekledi");
    assert.deepEqual([mesaj(r2.ilk), mesaj(r2.ikinci)], ["ok", DEPO_ACIK_BELGE]);
    assert.equal(await arsivdeAcikBelge(sonra), false);
    // Belge iptal edilince arşivlenir
    const acilan = (r2.ilk as PromiseFulfilledResult<{ id: number }>).value.id;
    await b.belgeyiIptalEt(kisi.mudur, acilan, "Yanlış açıldı", db);
    assert.equal((await d.depoArsivle(kisi.mudur, "nairobi", sonra, db)).arsiv, true);
  });

  test("yarış: Tamamla ile arşiv aynı anda; belge tamamlanır, arşiv açık belgeyi görür", async () => {
    const depo = await yeniDepo("Yarış deposu 3");
    const tr = await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", hedefDepo: depo }, db);
    await okut(kisi.personel, tr.id, urun.bej, 1);
    const r = await sirayla(
      () => b.belgeyiTamamla(kisi.personel, tr.id, db),
      () => d.depoArsivle(kisi.mudur, "nairobi", depo, db),
    );
    assert.ok(r.sira, "iki yazım da kilit bekledi");
    assert.deepEqual([mesaj(r.ilk), mesaj(r.ikinci)], ["ok", DEPO_ACIK_BELGE]);
    assert.equal((await b.belgeGetir(kisi.mudur, tr.id, db)).belge.durum, "onaylandi");
    assert.equal(await arsivdeAcikBelge(depo), false);
  });
});
