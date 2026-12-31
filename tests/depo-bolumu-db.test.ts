// Deponun bölümleri, veri katmanı (docs/MAGAZA-STOK.md › Depo bölümleri), gerçek Postgres'te. Kasa bir benzetimdir: uygulanan
// belgeyi (depo, ürün) miktarlarına işler ve bildirir. Her belgeden sonra: bölümler + Bölümsüz = deponun miktarı (Ürün bul, stok
// özeti ve bölüm listesinde), hiçbir bölüm eksi değil.
// - bölüm düzenleme: yetki, tekil ad (iki eş zamanlı ekleme dahil), ayrılmış ad, 200 sınırı, başka deponun ve şubenin bölümü;
// - okutmanın bölümü: seçilen, söylenmemiş (belgenin varsayılanı), null, tanınmayan; geri alma ve elle düzeltme bölümü taşır;
//   Mağaza'daki belgede ve bölümsüz depoda yanıt aynı;
// - mal kabul, çıkış, transfer (üç yönü), sayım; tekrarlanan bildirim, deneme kipi, bildirimin tanınmayan ürünü;
// - bölümlere yazım hata verse de belgenin durumu ve deponun toplamı yazılır;
// - belgede bölüm değiştirme, Tamamla'nın sorusu, bitişte okutulmayan bölümler, onayda sıfırlanacaklar; kör sayımda miktar yok;
// - arşiv; miktarı sıfır olan ürünün bölümünde kalan stok görünür; kalıcı silmenin sayacı.
//
// DEPO_BOLUMU_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/depo-bolumu-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import ExcelJS from "exceljs";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import {
  BOLUM_ACIK_BELGE,
  BOLUM_AD_AYRILMIS,
  BOLUM_AD_VAR,
  BOLUM_ARSIVDE,
  BOLUM_COK,
  BOLUM_DOLU,
  BOLUM_SAYISI_EN_COK,
  BOLUM_YETKI_YOK,
  BOLUM_YOK,
  belgeBolumHareketleri,
  type BolumSuzgeci,
} from "../src/lib/perakende/depo-bolumu";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { DEPO_ARSIVDE, DEPO_KAPALI, DEPO_YOK } from "../src/lib/perakende/ic-depo";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

const SERVER_URL = process.env.DEPO_BOLUMU_TEST_DATABASE_URL;
const DB_NAME = `lm_depo_bolumu_${process.pid}`;
const KASA = "KASA-nairobi-B1";
const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: [...STOKLU, "icdepo"] };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("deponun bölümleri, veritabanında", { skip: !SERVER_URL && "DEPO_BOLUMU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let d: typeof import("../src/server/perakende/ic-depo");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let ub: typeof import("../src/server/perakende/urun-bul");
  let oz: typeof import("../src/server/perakende/stok-ozeti");
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "mombasaMuduru", Kisi>;
  const urun = { bej: 0, gri: 0, havlu: 0, mombasa: 0 };
  const depo = { arka: 0, ust: 0, bos: 0, ilk: 0, gec: 0, mombasa: 0 };
  const bolum = { a1: 0, a2: 0, a10: 0, ust: 0, mombasa: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "depo-bolumu-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    const k = await import("../src/server/perakende/katalog");
    const yeni = async (sube: string, ad: string, barkod: string, kategoriYolu: string) => (await k.urunOlustur(kisi.ana, sube, { ad, barkod, kategoriYolu, fiyat: 1_990_00 })).urun.id;
    urun.bej = await yeni("nairobi", "Duvet Cover Beige", "8680000000013", "Bedroom > Bed Linen");
    urun.gri = await yeni("nairobi", "Duvet Cover Grey", "8680000000020", "Bedroom > Bed Linen");
    urun.havlu = await yeni("nairobi", "Towel White", "8680000000037", "Bath");
    urun.mombasa = await yeni("mombasa", "Duvet Cover Beige", "8680000000013", "Bedroom");
    d = await import("../src/server/perakende/ic-depo");
    b = await import("../src/server/perakende/stok-belgesi");
    y = await import("../src/server/perakende/depo-bolumu");
    ub = await import("../src/server/perakende/urun-bul");
    oz = await import("../src/server/perakende/stok-ozeti");
    for (const sube of ["nairobi", "mombasa"])
      await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${sube}`}, ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)`);
    depo.arka = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Arka depo" }, db)).id;
    depo.ust = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Üst kat" }, db)).id;
    depo.bos = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Yan depo" }, db)).id;
    depo.ilk = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Zemin depo" }, db)).id;
    depo.mombasa = (await d.depoKaydet(kisi.ana, "mombasa", { ad: "Arka depo" }, db)).id;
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
  const gecmis = async (action: string) => (await db.select().from(s.activityLog).where(eq(s.activityLog.action, action)).orderBy(desc(s.activityLog.id)))[0]?.detail ?? null;
  const CIHAZ = "telefon-otieno-1";
  /** Okutma: `bolumId` verilmezse alan hiç gitmez (kasa, dosya, eski sayfa) */
  const okut = async (kim: Kisi, belgeId: number, urunId: number, adet: number, bolumId?: number | null, cihaz = CIHAZ) => {
    const id = randomUUID();
    const an = new Date().toISOString();
    const r = await b.okutmalariYaz(kim, belgeId, { cihaz, cihazAdi: "Zebra 1", gonderim: an, olaylar: [{ id, zaman: an, adet, urunId, ...(bolumId === undefined ? {} : { bolumId }) }] }, db);
    assert.equal(r.yazilan, 1, JSON.stringify(r));
    return id;
  };
  const okutmaOku = async (id: string) => (await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.id, id)))[0];
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];

  // ---- Kasanın benzetimi: "yer:ürün" → miktar (yer 0: Mağaza)
  const kasada = new Map<string, number>();
  const miktar = (yer: number, urunId: number) => kasada.get(`${yer}:${urunId}`) ?? 0;
  const ekle = (yer: number, urunId: number, n: number) => kasada.set(`${yer}:${urunId}`, miktar(yer, urunId) + n);
  const depolar = () => [depo.arka, depo.ust, depo.bos, depo.ilk, depo.gec].filter(Boolean);
  const toplam = (urunId: number) => [0, ...depolar()].reduce((t, x) => t + miktar(x, urunId), 0);
  const ozetYaz = async () => {
    const ids = [urun.bej, urun.gri, urun.havlu];
    const bakiyeler = ids.map((u) => [u, toplam(u)] as [number, number]).filter(([, q]) => q !== 0);
    const depoBakiyeleri = depolar().flatMap((x) => ids.map((u) => [x, u, miktar(x, u)] as [number, number, number])).filter(([, , q]) => q !== 0);
    await db
      .insert(s.magazaStokOzetleri)
      .values({ branchId: "nairobi", egitim: false, an: new Date("2026-12-20T09:00:00Z"), neden: "belge", bakiyeler, depoBakiyeleri, kasaKimligi: KASA, anahtar: randomUUID() })
      .onConflictDoUpdate({ target: [s.magazaStokOzetleri.branchId, s.magazaStokOzetleri.egitim], set: { bakiyeler, depoBakiyeleri } });
  };
  /** Onaylı belgeyi kasa uygular: miktarları işler, dokunduğu çiftlerin yeni miktarını bildirir (`yolda`: bildirim henüz gelmedi) */
  const uygula = async (id: number, ek: { yolda?: boolean; egitim?: boolean; uygulanmayan?: [number, string][]; fazladan?: [number, number][]; sonra?: number } = {}) => {
    const x = await belgeOku(id);
    const sr = s.magazaStokBelgeSatirlari;
    const satirlar = await db.select().from(sr).where(eq(sr.belgeId, id)).orderBy(asc(sr.urunId));
    const haric = new Set((ek.uygulanmayan ?? []).map(([u]) => u));
    const uygulanan: [number, number][] = [];
    const cift = new Map<string, [number, number]>();
    const isle = (yer: number | null, urunId: number, n: number) => {
      if (!ek.egitim) ekle(yer ?? 0, urunId, n);
      if (yer !== null) cift.set(`${yer}:${urunId}`, [yer, urunId]);
    };
    for (const r of satirlar) {
      if (haric.has(r.urunId) || r.karar === "ret") continue;
      if (x.tur === "sayim") {
        if (r.sayilmadi && x.sayilmayanlar !== "sifirla") continue;
        const hedef = r.sayilmadi ? 0 : r.sayilan;
        // `sonra`: ürünün ilk okutmasından sonraki hareketi; kasa onu korur
        isle(x.depoId, r.urunId, hedef + (ek.sonra ?? 0) - miktar(x.depoId ?? 0, r.urunId));
        uygulanan.push([r.urunId, hedef]);
        continue;
      }
      if (x.tur === "mal_kabul") isle(x.depoId, r.urunId, r.sayilan);
      else isle(x.depoId, r.urunId, -r.sayilan);
      if (x.tur === "transfer") isle(x.hedefDepoId, r.urunId, r.sayilan);
      uygulanan.push([r.urunId, r.sayilan]);
    }
    const urunler = [...new Set(uygulanan.map(([u]) => u))];
    const bildirim = {
      belge: id,
      surum: x.surum,
      kasa: KASA,
      egitim: ek.egitim ?? false,
      an: new Date(),
      uygulanan: [...uygulanan, ...(ek.fazladan ?? [])],
      uygulanmayan: ek.uygulanmayan ?? [],
      bakiyeler: urunler.map((u) => [u, toplam(u)] as [number, number]),
      depoBakiyeleri: [...cift.values()].map(([yer, u]) => [yer, u, miktar(yer, u)] as [number, number, number]),
      anahtar: randomUUID(),
    };
    if (!ek.yolda) await b.kasaUygulandiYaz("nairobi", bildirim, db);
    return bildirim;
  };
  /** Bölümlerin stoğu: { bölüm: miktar }, "yok" Bölümsüz; Ürün bul'un, stok özetinin ve bölüm listesinin aynı sayıyı verdiği denetlenir */
  const dagilim = async (yer: number, urunId: number): Promise<Record<string, number>> => {
    const g = (await ub.stokGorunumleri(kisi.ana, "nairobi", [{ id: urunId, kategoriYolu: null }], db, { dagilim: true })).get(urunId);
    const paylar = g?.durum === "adet" ? (g.dagilim?.depolar.find((x) => x.id === yer)?.bolumler ?? []) : [];
    const kayitli = (await y.bolumBakiyeleri(db, "nairobi", { depoIds: [yer], urunIds: [urunId] })).get(yer)?.get(urunId) ?? new Map<number, number>();
    if (paylar.length || kayitli.size) assert.equal(paylar.reduce((t, p) => t + p.miktar, 0), miktar(yer, urunId), "bölümler + Bölümsüz = deponun miktarı");
    for (const p of paylar) assert.ok(p.id === null || p.miktar > 0, `bölüm eksi olmaz: ${JSON.stringify(p)}`);
    const ekran = await oz.stokOzetiEkrani(kisi.ana, "nairobi", { yer }, db);
    const satir = ekran.satirlar.find((x) => x.id === urunId);
    assert.deepEqual(satir?.bolumler ?? [], paylar, "stok özetinin satırı Ürün bul ile aynı");
    if (kayitli.size) assert.equal(satir?.miktar, miktar(yer, urunId));
    return Object.fromEntries(paylar.map((p) => [p.ad || "yok", p.miktar]));
  };
  const mallar = () => [urun.bej, urun.gri, urun.havlu];
  const hepsiTutar = async () => {
    for (const yer of depolar()) for (const u of mallar()) await dagilim(yer, u);
  };
  const malKabul = async (yer: number, varsayilan: number | null = null) =>
    (await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: yer, bolum: varsayilan }, db)).id;
  const cikis = async (yer: number) => (await b.belgeAc(kisi.mudur, "nairobi", { tur: "cikis", neden: "hasar", depo: yer }, db)).id;
  const transfer = async (kaynak: number | null, hedef: number | null) => (await b.belgeAc(kisi.personel, "nairobi", { tur: "transfer", depo: kaynak, hedefDepo: hedef }, db)).id;
  const tamamlaUygula = async (id: number, ek?: Parameters<typeof uygula>[1]) => {
    // Bölümü sorulan ürünlere pencerede "Bilmiyorum" denmiş gibi
    const sorular = (await b.tamamlamaOnizlemesi(kisi.mudur, id, "nairobi", db)).bolumSorulari ?? [];
    await b.belgeyiTamamla(kisi.mudur, id, db, null, null, sorular.map((x) => x.urunId));
    return uygula(id, ek);
  };
  /** Sayımı bitirir, kasa farkı bildirir (kapsamda sayılmayanlar dahil) */
  const sayimiGonder = async (id: number) => {
    const { surum } = await b.sayimiBitir(kisi.personel, id, db);
    const x = await belgeOku(id);
    const sr = s.magazaStokBelgeSatirlari;
    const satirlar = await db.select().from(sr).where(eq(sr.belgeId, id));
    const kapsam = x.kapsam === "bolum" ? new Set(x.kapsamUrunler ?? []) : null;
    const sayilmayan = mallar().filter((u) => !satirlar.some((r) => r.urunId === u) && miktar(x.depoId ?? 0, u) !== 0 && (!kapsam || kapsam.has(u)));
    await b.kasaSonucuYaz(
      "nairobi",
      {
        belge: id,
        surum,
        kasa: KASA,
        egitim: false,
        satirlar: satirlar.map((r) => [r.urunId, miktar(x.depoId ?? 0, r.urunId), r.sayilan - miktar(x.depoId ?? 0, r.urunId), 0]),
        sayilmayanlar: sayilmayan.map((u) => [u, miktar(x.depoId ?? 0, u)]),
        kasadaYok: [],
        disarida: 0,
      },
      db,
    );
  };
  const onaylaUygula = async (id: number, sayilmayanlar: "degistirme" | "sifirla" = "degistirme", ek?: Parameters<typeof uygula>[1]) => {
    await b.sayimiOnayla(kisi.mudur, id, await bakilmisOnay(b, kisi.mudur, id, sayilmayanlar, db), db);
    return uygula(id, ek);
  };

  // ---------------------------------------------------------------- Bölüm düzenleme

  test("bölümler: yalnız yönetici ve müdür düzenler; ad depoda tekil, ayrılmış ad, 200 sınırı; başka depo ve şube; ada göre sıra", async () => {
    await red(y.bolumKaydet(kisi.personel, "nairobi", depo.arka, { ad: "Raf A1" }, db), BOLUM_YETKI_YOK);
    await red(y.depoBolumleriniListele(kisi.personel, "nairobi", depo.arka, db), BOLUM_YETKI_YOK);
    await red(y.bolumSayilari(kisi.personel, "nairobi", db), BOLUM_YETKI_YOK);
    await red(y.bolumKaydet(kisi.mombasaMuduru, "nairobi", depo.arka, { ad: "Raf A1" }, db), /kendi şubenizde/);
    await red(y.bolumKaydet(kisi.mudur, "nairobi", depo.mombasa, { ad: "Raf A1" }, db), DEPO_YOK);
    const a10 = await y.bolumKaydet(kisi.mudur, "nairobi", depo.arka, { ad: " Raf  A10 " }, db);
    assert.deepEqual(a10, { id: a10.id, ad: "Raf A10", arsiv: false });
    assert.equal(await gecmis("Depo bölümü eklendi"), "Arka depo › Raf A10");
    bolum.a10 = a10.id;
    bolum.a2 = (await y.bolumKaydet(kisi.mudur, "nairobi", depo.arka, { ad: "raf a2" }, db)).id;
    bolum.a1 = (await y.bolumKaydet(kisi.ana, "nairobi", depo.arka, { ad: "Raf A1" }, db)).id;
    bolum.ust = (await y.bolumKaydet(kisi.ana, "nairobi", depo.ust, { ad: "Raf A1" }, db)).id;
    bolum.mombasa = (await y.bolumKaydet(kisi.ana, "mombasa", depo.mombasa, { ad: "Raf A1" }, db)).id;
    await red(y.bolumKaydet(kisi.mudur, "nairobi", depo.arka, { ad: "RAF A1" }, db), BOLUM_AD_VAR);
    await red(y.bolumKaydet(kisi.mudur, "nairobi", depo.arka, { ad: "no SECTION" }, db), BOLUM_AD_AYRILMIS);
    await red(y.bolumKaydet(kisi.mudur, "nairobi", depo.arka, { id: bolum.ust, ad: "Başka" }, db), BOLUM_YOK);
    await y.bolumKaydet(kisi.mudur, "nairobi", depo.arka, { id: bolum.a2, ad: "Raf A2" }, db);
    assert.equal(await gecmis("Depo bölümünün adı değişti"), "Arka depo › Raf A2 (önceki adı raf a2)");
    const l = await y.depoBolumleriniListele(kisi.mudur, "nairobi", depo.arka, db);
    assert.deepEqual([l.depo.ad, l.bolumler.map((x) => [x.ad, x.urun, x.adet]), l.bolumsuz], ["Arka depo", [["Raf A1", 0, 0], ["Raf A2", 0, 0], ["Raf A10", 0, 0]], null]);
    assert.deepEqual(await y.bolumSayilari(kisi.mudur, "nairobi", db), { [depo.arka]: 3, [depo.ust]: 1 });
    // Personel yalnız adları alır (belge açarken varsayılan bölüm)
    assert.deepEqual(await y.bolumSecenekleri(kisi.personel, "nairobi", [depo.arka, depo.bos], db), {
      [depo.arka]: [{ id: bolum.a1, ad: "Raf A1" }, { id: bolum.a2, ad: "Raf A2" }, { id: bolum.a10, ad: "Raf A10" }],
    });
    // Aynı ad iki eş zamanlı istekle bir kez eklenir
    const iki = await Promise.allSettled([1, 2].map(() => y.bolumKaydet(kisi.ana, "mombasa", depo.mombasa, { ad: "Raf B1" }, db)));
    assert.deepEqual(iki.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((iki.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message, BOLUM_AD_VAR);
    // Sınır arşivdekilerle birlikte
    await db.insert(s.magazaDepoBolumleri).values(Array.from({ length: BOLUM_SAYISI_EN_COK - 2 }, (_, i) => ({ branchId: "mombasa", depoId: depo.mombasa, ad: `Dolap ${i}`, arsivlendiAt: i % 2 ? new Date() : null })));
    await red(y.bolumKaydet(kisi.ana, "mombasa", depo.mombasa, { ad: "Bir fazla" }, db), BOLUM_COK);
    // Özellik kapalıyken yazım durur
    await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, "mombasa"));
    await red(y.bolumKaydet(kisi.ana, "mombasa", depo.mombasa, { id: bolum.mombasa, ad: "Raf C" }, db), DEPO_KAPALI);
    assert.deepEqual(await y.bolumSecenekleri(kisi.ana, "mombasa", [depo.mombasa], db), {});
    await db.update(s.branches).set({ features: MAGAZA.features }).where(eq(s.branches.id, "mombasa"));
  });

  test("Bölümler ekranının yerleri: Mağaza her zaman ilk, depolar ada göre; sayı arşivdeki bölümü saymaz; İç depolar kapalıyken yalnız Mağaza", async () => {
    const yb = await import("../src/server/perakende/yer-bolumleri");
    const yerler = async (kim: Kisi, sube: string) => (await yb.bolumYerleri(kim, sube, db)).map((x) => [x.id, x.ad, x.arsiv, x.bolum]);
    const nairobi = [[null, null, false, 0], [depo.arka, "Arka depo", false, 3], [depo.ust, "Üst kat", false, 1], [depo.bos, "Yan depo", false, 0], [depo.ilk, "Zemin depo", false, 0]];
    const sirali = (l: unknown[][]) => [l[0], ...l.slice(1).sort((x, y2) => Number(x[0]) - Number(y2[0]))];
    assert.deepEqual(sirali(await yerler(kisi.mudur, "nairobi")), sirali(nairobi));
    await red(yb.bolumYerleri(kisi.personel, "nairobi", db), /yetki|yalnız/i);
    await red(yb.bolumYerleri(kisi.mombasaMuduru, "nairobi", db), /kendi şubenizde/);
    // Mombasa'da eklenen dolapların yarısı arşivde
    const etkin = (await y.depoBolumleriniListele(kisi.ana, "mombasa", depo.mombasa, db)).bolumler.filter((x) => !x.arsiv).length;
    assert.deepEqual(await yerler(kisi.ana, "mombasa"), [[null, null, false, 0], [depo.mombasa, "Arka depo", false, etkin]]);
    await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, "mombasa"));
    assert.deepEqual(await yerler(kisi.ana, "mombasa"), [[null, null, false, 0]]);
    await db.update(s.branches).set({ features: MAGAZA.features }).where(eq(s.branches.id, "mombasa"));
    // Arşivdeki depo işaretiyle gelir: ekran onu yalnız kendisi açıkken gösterir
    await db.update(s.magazaDepolari).set({ arsivlendiAt: new Date() }).where(eq(s.magazaDepolari.id, depo.mombasa));
    assert.equal((await yb.bolumYerleri(kisi.ana, "mombasa", db))[1].arsiv, true);
    await db.update(s.magazaDepolari).set({ arsivlendiAt: null }).where(eq(s.magazaDepolari.id, depo.mombasa));
  });

  // ---------------------------------------------------------------- Okutmanın bölümü

  test("okutmanın bölümü: seçilen, söylenmemiş, null, tanınmayan; geri alma ve elle düzeltme bölümü taşır; yanıtta ad ve bu belgenin adedi", async () => {
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: depo.arka, bolum: bolum.ust }, db), BOLUM_YOK);
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", bolum: bolum.a1 }, db), BOLUM_YOK);
    const id = await malKabul(depo.arka, bolum.a1);
    assert.equal(await gecmis("Mal kabul açıldı"), `Mal kabul #${id}: kaynak duzeltme; yer Arka depo; bölüm Raf A1`);
    const varsayilan = await okut(kisi.personel, id, urun.bej, 5);
    const secilen = await okut(kisi.personel, id, urun.bej, 3, bolum.a2);
    const bolumsuz = await okut(kisi.personel, id, urun.gri, 2, null);
    const baska = await okut(kisi.personel, id, urun.gri, 1, bolum.ust);
    const bozuk = await okut(kisi.personel, id, urun.gri, 1, 2_000_000_000);
    const oku = async (x: string) => {
      const r = await okutmaOku(x);
      return [r.bolumId, r.bolum];
    };
    assert.deepEqual(await Promise.all([varsayilan, secilen, bolumsuz, baska, bozuk].map(oku)), [[bolum.a1, "Raf A1"], [bolum.a2, "Raf A2"], [null, null], [null, null], [null, null]]);
    // Geri alma asılınkini, elle düzeltmenin yeni olayı düzelttiğininkini taşır
    const an = new Date().toISOString();
    const geri = { geriAlmaId: randomUUID(), yeniOlayId: randomUUID() };
    await b.adetDuzelt(kisi.personel, id, { olayId: secilen, yeniAdet: 4, ...geri, cihaz: CIHAZ, zaman: an, gonderim: an }, db);
    assert.deepEqual(await Promise.all([geri.geriAlmaId, geri.yeniOlayId].map(oku)), [[bolum.a2, "Raf A2"], [bolum.a2, "Raf A2"]]);
    const durum = await b.sayimDurumu(kisi.personel, id, "nairobi", { cihaz: CIHAZ, son: 40, turler: ["mal_kabul"] }, db);
    assert.deepEqual(durum.bolumler, [
      { id: bolum.a1, ad: "Raf A1", arsiv: false, urun: 1, adet: 5 },
      { id: bolum.a2, ad: "Raf A2", arsiv: false, urun: 1, adet: 4 },
      { id: bolum.a10, ad: "Raf A10", arsiv: false, urun: 0, adet: 0 },
    ]);
    assert.deepEqual([durum.bolumsuz, durum.varsayilanBolum], [{ urun: 1, adet: 4 }, bolum.a1]);
    assert.ok(durum.son.every((r) => "bolumId" in r));
    // Mağaza'daki ve bölümü olmayan depodaki belgenin yanıtında bölüm anahtarı yok
    for (const yer of [null, depo.bos]) {
      const x = (await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: yer }, db)).id;
      const o = await okut(kisi.personel, x, urun.bej, 1, bolum.a1);
      assert.deepEqual(await oku(o), [null, null]);
      const r = await b.sayimDurumu(kisi.personel, x, "nairobi", { cihaz: CIHAZ, son: 40, turler: ["mal_kabul"] }, db);
      assert.ok(!("bolumler" in r) && !("bolumsuz" in r) && !("varsayilanBolum" in r) && r.son.every((z) => !("bolumId" in z)));
      await b.belgeyiIptalEt(kisi.mudur, x, "Yanlış açıldı", db);
    }
    await ozetYaz();
    const bildirim = await tamamlaUygula(id, { fazladan: [[urun.havlu, 9], [urun.mombasa, 2], [999_999, 1]] });
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 5, "Raf A2": 4 });
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { yok: 4 }, "hiçbir bölümde olmayan ürün Bölümsüz yazılır");
    assert.equal((await db.select().from(s.magazaStokBolumHareketleri)).length, 2, "belgenin satırı olmayan ürün hiçbir satır yazmaz");
    // Tekrarlanan bildirim
    assert.deepEqual(await b.kasaUygulandiYaz("nairobi", bildirim, db), { tekrar: true });
    assert.deepEqual(await b.kasaUygulandiYaz("nairobi", { ...bildirim, anahtar: randomUUID() }, db), { tekrar: true });
    assert.equal((await db.select().from(s.magazaStokBolumHareketleri)).length, 2);
  });

  test("stok özeti ve indirme: bölüm süzgeci, Bölümsüz, tanınmayan bölüm; bölüm listesinin ürün ve adedi", async () => {
    const mk = await malKabul(depo.arka);
    await okut(kisi.personel, mk, urun.bej, 3);
    await tamamlaUygula(mk);
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 5, "Raf A2": 4, yok: 3 });
    const oku = async (bolumSecimi?: BolumSuzgeci, q?: string) => {
      const r = await oz.stokOzetiEkrani(kisi.mudur, "nairobi", { yer: depo.arka, bolum: bolumSecimi, ...(q ? { arama: q } : {}) }, db);
      return { secili: r.bolum?.secili, satirlar: r.satirlar.map((x) => [x.ad, x.miktar, x.bolumler?.length ?? 0]) };
    };
    assert.deepEqual(await oku(), { secili: "tumu", satirlar: [["Duvet Cover Beige", 12, 3], ["Duvet Cover Grey", 4, 1]] });
    assert.deepEqual(await oku(bolum.a2), { secili: bolum.a2, satirlar: [["Duvet Cover Beige", 4, 0]] });
    assert.deepEqual(await oku(null, "duvet"), { secili: null, satirlar: [["Duvet Cover Beige", 3, 0], ["Duvet Cover Grey", 4, 0]] });
    assert.equal((await oku(bolum.ust)).secili, "tumu");
    // Bölümü olmayan depoda, Mağaza'da ve bütün yerlerde anahtar yok
    for (const yer of ["tumu", null, depo.bos] as const) assert.ok(!("bolum" in (await oz.stokOzetiEkrani(kisi.mudur, "nairobi", { yer, bolum: bolum.a1 }, db))));
    const ilkSatir = async (bolumSecimi?: BolumSuzgeci) => {
      const w = new ExcelJS.Workbook();
      await w.xlsx.load((await oz.stokOzetiDosyasi(kisi.mudur, "nairobi", { yer: depo.arka, bolum: bolumSecimi }, db)).bayt as unknown as ArrayBuffer);
      return JSON.stringify(w.worksheets[0].getSheetValues());
    };
    assert.match(await ilkSatir(), /Arka depo/);
    assert.doesNotMatch(await ilkSatir(), /Raf A2/);
    assert.match(await ilkSatir(bolum.a2), /Arka depo, Raf A2/);
    assert.match(await ilkSatir(null), /Arka depo, No section/);
    const l = await y.depoBolumleriniListele(kisi.mudur, "nairobi", depo.arka, db);
    assert.deepEqual([l.bolumler.map((x) => [x.ad, x.urun, x.adet]), l.bolumsuz], [[["Raf A1", 1, 5], ["Raf A2", 1, 4], ["Raf A10", 0, 0]], { urun: 2, adet: 7, eksi: 0 }]);
  });

  // ---------------------------------------------------------------- Çıkış ve transfer

  test("çıkış: adlı bölümden var olan kadar, fazlası ve bölümsüzü Bölümsüz'den; bölümsüz yetmezse tek bölümden; birden çok bölümdeyse eksi görünür", async () => {
    // A2'de 4 varken 6 alındı: 4'ü A2'den, 2'si Bölümsüz'den
    let c = await cikis(depo.arka);
    await okut(kisi.mudur, c, urun.bej, 6, bolum.a2);
    await tamamlaUygula(c);
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 5, yok: 1 });
    // Bölümsüz'de 1 varken bölümsüz 3 alındı ve ürün tek bölümde: kalan 2 oradan
    c = await cikis(depo.arka);
    await okut(kisi.mudur, c, urun.bej, 3, null);
    await tamamlaUygula(c);
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 3 });
    // İki bölümdeyken bölümsüz çıkış: tahmin yok, Bölümsüz eksi görünür
    const mk = await malKabul(depo.arka, bolum.a10);
    await okut(kisi.personel, mk, urun.bej, 4);
    await tamamlaUygula(mk);
    c = await cikis(depo.arka);
    await okut(kisi.mudur, c, urun.bej, 2, null);
    const soru = (await b.tamamlamaOnizlemesi(kisi.mudur, c, "nairobi", db)).bolumSorulari;
    assert.deepEqual(soru, [{ urunId: urun.bej, ad: "Duvet Cover Beige", adet: 2, bolumler: [{ id: bolum.a1, ad: "Raf A1" }, { id: bolum.a10, ad: "Raf A10" }] }]);
    // Yanıtsız soruyla tamamlanmaz: eski sekme (yanıt göndermez), başka ürüne verilen yanıt; belge değişmez
    const taslak = await belgeOku(c);
    for (const yanit of [undefined, null, [], [urun.gri]]) await red(b.belgeyiTamamla(kisi.mudur, c, db, null, null, yanit), magazaHata.tr.belge.tamamla.bolumYanitsiz);
    assert.deepEqual(await belgeOku(c), taslak);
    // "Bilmiyorum" geçerli yanıttır, işlem geçmişine düşer
    await tamamlaUygula(c);
    assert.match((await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Stok çıkışı tamamlandı")).orderBy(desc(s.activityLog.id)))[0].detail!, /; 1 kalem, 2 adet; 1 ürünün bölümü bilinmiyor$/);
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 3, "Raf A10": 4, yok: -2 });
    // Bölüm listesi: bir ürünün eksisini başka ürünün yerleştirilmemiş stoğu örtmez
    assert.deepEqual((await y.depoBolumleriniListele(kisi.mudur, "nairobi", depo.arka, db)).bolumsuz, { urun: 2, adet: 2, eksi: 1 });
    // Soruya yanıt: bölümsüz okutmalar o bölüme alınır, soru kalkar
    c = await cikis(depo.arka);
    await okut(kisi.mudur, c, urun.bej, 1, null);
    // Yanlış yanıt düzeltilir: yalnız yanıtın değiştirdiği okutmalar taşınır, bölümü okuturken seçilen yerinde kalır
    const secilmis = await okut(kisi.mudur, c, urun.bej, 1, bolum.a1);
    const yanit = await b.okutmaBolumuDegistir(kisi.mudur, c, { kaynakBolumId: null, urunId: urun.bej }, bolum.a1, db);
    assert.equal(yanit.okutma, 1);
    assert.deepEqual(await b.okutmaBolumuDegistir(kisi.mudur, c, { okutmaIds: yanit.okutmaIds }, bolum.a10, db), yanit);
    assert.deepEqual([(await okutmaOku(yanit.okutmaIds[0])).bolumId, (await okutmaOku(secilmis)).bolumId], [bolum.a10, bolum.a1]);
    const baskaBelge = await cikis(depo.arka);
    assert.deepEqual(await b.okutmaBolumuDegistir(kisi.mudur, baskaBelge, { okutmaIds: yanit.okutmaIds }, bolum.a1, db), { okutma: 0, okutmaIds: [] }, "başka belgenin okutması değişmez");
    await b.belgeyiIptalEt(kisi.mudur, baskaBelge, "Yanlış açıldı", db);
    const geriAn = new Date().toISOString();
    await b.adetDuzelt(kisi.mudur, c, { olayId: secilmis, yeniAdet: 0, geriAlmaId: randomUUID(), cihaz: CIHAZ, zaman: geriAn, gonderim: geriAn }, db);
    assert.ok(!("bolumSorulari" in (await b.tamamlamaOnizlemesi(kisi.mudur, c, "nairobi", db))));
    // Bölümü seçilince soru kalmaz: yanıt listesi olmadan (eski sekmeden de) tamamlanır; yinelenen istek ikinci kez yazmaz
    await b.belgeyiTamamla(kisi.mudur, c, db);
    await red(b.belgeyiTamamla(kisi.mudur, c, db), /zaten tamamlandı/);
    await uygula(c);
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 3, "Raf A10": 3, yok: -2 });
    // Kasanın uygulamadığı satır bölümlere yazılmaz
    const m2 = await malKabul(depo.arka, bolum.a1);
    await okut(kisi.personel, m2, urun.bej, 7);
    await okut(kisi.personel, m2, urun.havlu, 2);
    await tamamlaUygula(m2, { uygulanmayan: [[urun.bej, "urun_yok"]] });
    assert.deepEqual([await dagilim(depo.arka, urun.bej), await dagilim(depo.arka, urun.havlu)], [{ "Raf A1": 3, "Raf A10": 3, yok: -2 }, { "Raf A1": 2 }]);
  });

  test("transfer: Mağaza'dan depoya hedefin bölümü, depodan Mağaza'ya kaynağın bölümü, depodan depoya hedefin bölümü ve kaynaktan bölümsüz", async () => {
    let t = await transfer(null, depo.ust);
    await okut(kisi.personel, t, urun.gri, 5, bolum.ust);
    await okut(kisi.personel, t, urun.gri, 1, bolum.a1);
    await tamamlaUygula(t);
    assert.deepEqual(await dagilim(depo.ust, urun.gri), { "Raf A1": 5, yok: 1 }, "başka deponun bölümü bölümsüz yazılır");
    t = await transfer(depo.ust, null);
    await okut(kisi.personel, t, urun.gri, 2, bolum.ust);
    await tamamlaUygula(t);
    assert.deepEqual(await dagilim(depo.ust, urun.gri), { "Raf A1": 3, yok: 1 });
    // Depodan depoya: okutma hedefin bölümünü anlatır, kaynaktan önce Bölümsüz, yetmezse tek bölüm
    t = await transfer(depo.ust, depo.arka);
    await okut(kisi.personel, t, urun.gri, 3, bolum.a2);
    assert.ok(!("bolumSorulari" in (await b.tamamlamaOnizlemesi(kisi.mudur, t, "nairobi", db))));
    await tamamlaUygula(t);
    assert.deepEqual(await dagilim(depo.ust, urun.gri), { "Raf A1": 1 });
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A2": 3, yok: 4 });
    await hepsiTutar();
  });

  // ---------------------------------------------------------------- Sayım

  test("sayım: bölüm adıyla sayılan ürünün bölümleri sayılanla değişir; bitişte okutulmayan bölümler yalnız adıyla; onayda sıfırlanacaklar", async () => {
    const x = (await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.arka }, db)).id;
    await okut(kisi.personel, x, urun.bej, 6, bolum.a1);
    await okut(kisi.personel, x, urun.bej, 1, null);
    await okut(kisi.personel, x, urun.gri, 6, null);
    const cihazlar = await b.sayimCihazlari(kisi.personel, x, "nairobi", db);
    assert.deepEqual(cihazlar.okutulmayanBolumler, ["Raf A2", "Raf A10"]);
    await sayimiGonder(x);
    const fark = await b.farkListesi(kisi.mudur, x, "nairobi", {}, db);
    assert.deepEqual(fark.bosalacakBolumler, [{ ad: "Raf A10", urun: 1, adet: 3 }]);
    await onaylaUygula(x);
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 6, yok: 1 });
    // Bölümsüz sayılan ürünün bölümü kalır: eksik çıkan (7 → 6) Bölümsüz'den
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A2": 3, yok: 3 });
    // Sayılmayan ürün "değiştirme" kararıyla olduğu gibi
    assert.deepEqual(await dagilim(depo.arka, urun.havlu), { "Raf A1": 2 });
  });

  test("sayım: sayılmayanları sıfırla kararı bölümleri de sıfırlar; kategori sayımı kapsam dışına dokunmaz; ilk okutmadan sonraki hareket korunur", async () => {
    // Kategori sayımı: yalnız yatak odası kapsamda, gri sayılmadı
    const kategori = (await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "bolum", kategoriler: ["Bedroom"], depo: depo.arka }, db)).id;
    await okut(kisi.personel, kategori, urun.bej, 5, bolum.a2);
    // Sayım sürerken depoya mal girer: kasa ilk okutmadan sonraki hareketi toplamda korur, bölüm de korur
    const mk = await malKabul(depo.arka, bolum.a1);
    await okut(kisi.personel, mk, urun.bej, 2);
    await tamamlaUygula(mk);
    await sayimiGonder(kategori);
    await b.sayimiOnayla(kisi.mudur, kategori, await bakilmisOnay(b, kisi.mudur, kategori, "sifirla", db), db);
    kasada.set(`${depo.arka}:${urun.bej}`, 5);
    const bildirim = await uygula(kategori);
    assert.ok(bildirim.uygulanan.length >= 1);
    // Kasanın toplamı: sayılan 5 + sonradan giren 2
    kasada.set(`${depo.arka}:${urun.bej}`, 7);
    await ozetYaz();
    assert.deepEqual(await dagilim(depo.arka, urun.bej), { "Raf A1": 2, "Raf A2": 5 });
    assert.deepEqual(await dagilim(depo.arka, urun.gri), {}, "kapsamda sayılmayan sıfırlandı");
    assert.equal(miktar(depo.arka, urun.gri), 0);
    assert.deepEqual(await dagilim(depo.arka, urun.havlu), { "Raf A1": 2 }, "kapsam dışındaki ürüne dokunulmaz");
  });

  test("sıfırla: bitişte malın durduğu bölüm, sonraki hareketlerin sırasından bulunur; sonra girip çıkan mal sayılmaz", async () => {
    const t0 = new Date("2025-03-01T10:00:00Z");
    // Bitişten sonra a2'ye 2 geldi, a1'den 1, a2'den 2 çıktı: bitişte kalan 1 adet a1'deydi
    const satir = (bolumId: number, miktar: number, dk: number) => ({ branchId: "nairobi", bolumId, urunId: urun.mombasa, miktar, islemId: randomUUID(), an: new Date(t0.getTime() + dk * 60_000) });
    await assert.rejects(
      db.transaction(async (tx) => {
        await tx.insert(s.magazaStokBolumHareketleri).values([satir(bolum.a2, -2, 30), satir(bolum.a2, 3, -10), satir(bolum.a1, 1, -10), satir(bolum.a2, 2, 10), satir(bolum.a1, -1, 20)]);
        const stok = (await y.bolumStoklari(tx, [bolum.a1, bolum.a2], new Map([[urun.mombasa, t0]]))).sort((p) => (p.bolumId === bolum.a1 ? -1 : 1));
        assert.deepEqual(stok.map((x) => [x.bolumId === bolum.a1 ? "a1" : "a2", x.simdi, x.oAn, x.kalan]), [["a1", 0, 1, 1], ["a2", 3, 3, 0]]);
        for (const l of [stok, [...stok].reverse()]) {
          const h = belgeBolumHareketleri({ yon: "sayim", sayilan: [], sifirlanan: [{ urunId: urun.mombasa, t: t0, kalan: 1 }], okutmalar: [], stok: l });
          assert.deepEqual(h.map((x) => [x.bolumId, x.miktar]), [[bolum.a2, -3]]);
        }
        throw new Error("geri al");
      }),
      /geri al/,
    );
  });

  test("deneme kipi: bölümlere hiçbir satır yazılmaz; deneme özetinde bölüm seçilmez", async () => {
    const once = (await db.select().from(s.magazaStokBolumHareketleri)).length;
    const mk = await malKabul(depo.arka, bolum.a1);
    await okut(kisi.personel, mk, urun.havlu, 9);
    await tamamlaUygula(mk, { egitim: true });
    assert.equal((await belgeOku(mk)).durum, "uygulandi");
    assert.equal((await db.select().from(s.magazaStokBolumHareketleri)).length, once);
    await db.insert(s.magazaStokOzetleri).values({ branchId: "nairobi", egitim: true, an: new Date("2026-12-20T10:00:00Z"), neden: "belge", bakiyeler: [[urun.havlu, 9]], depoBakiyeleri: [[depo.arka, urun.havlu, 9]], kasaKimligi: KASA, anahtar: randomUUID() });
    const r = await oz.stokOzetiEkrani(kisi.mudur, "nairobi", { yer: depo.arka, deneme: true, bolum: bolum.a1 }, db);
    assert.deepEqual([r.ozet?.deneme, r.bolum, r.satirlar.map((x) => [x.miktar, "bolumler" in x])], [true, { secili: "tumu", bolumler: [], deneme: true }, [[9, false]]]);
    await db.delete(s.magazaStokOzetleri).where(and(eq(s.magazaStokOzetleri.branchId, "nairobi"), eq(s.magazaStokOzetleri.egitim, true)));
  });

  test("bölümlere yazım hata verse de belge uygulanır ve deponun toplamı yazılır; stok Bölümsüz'de görünür, geçmişe satır düşer", async () => {
    await db.execute(sql`create function bolum_yazimi_hata() returns trigger language plpgsql as $$ begin raise exception 'deneme hatası'; end $$`);
    await db.execute(sql`create trigger bolum_yazimi_hata before insert on magaza_stok_bolum_hareketleri for each row execute function bolum_yazimi_hata()`);
    const mk = await malKabul(depo.arka, bolum.a1);
    await okut(kisi.personel, mk, urun.havlu, 4);
    const hata = console.error;
    console.error = () => {};
    try {
      await tamamlaUygula(mk);
    } finally {
      console.error = hata;
      await db.execute(sql`drop trigger bolum_yazimi_hata on magaza_stok_bolum_hareketleri`);
    }
    assert.equal((await belgeOku(mk)).durum, "uygulandi");
    assert.match((await gecmis("Belge bölümlere ayrılamadı")) ?? "", new RegExp(`^Mal kabul #${mk}`));
    assert.deepEqual(await dagilim(depo.arka, urun.havlu), { "Raf A1": 2, yok: 4 });
  });

  // ---------------------------------------------------------------- Belgede bölüm değiştirme

  test("okutmaların bölümü: bütün cihazlar, tek okutma, geri alınan dışarıda; yalnız etkin bölüm ve açık belge; adet ve sürüm aynı", async () => {
    const id = await malKabul(depo.arka, bolum.a1);
    const ilk = await okut(kisi.personel, id, urun.bej, 2);
    await okut(kisi.mudur, id, urun.gri, 3, undefined, "telefon-wanjiru-1");
    const geri = await okut(kisi.personel, id, urun.bej, 1);
    const an = new Date().toISOString();
    await b.adetDuzelt(kisi.personel, id, { olayId: geri, yeniAdet: 0, geriAlmaId: randomUUID(), cihaz: CIHAZ, zaman: an, gonderim: an }, db);
    const once = await belgeOku(id);
    await red(b.okutmaBolumuDegistir(kisi.personel, id, { kaynakBolumId: bolum.a1 }, bolum.ust, db), BOLUM_YOK);
    await red(b.okutmaBolumuDegistir(kisi.mombasaMuduru, id, { kaynakBolumId: bolum.a1 }, bolum.a2, db), "Belge bulunamadı");
    assert.equal((await b.okutmaBolumuDegistir(kisi.personel, id, { kaynakBolumId: bolum.a1 }, bolum.a2, db)).okutma, 2);
    assert.equal(await gecmis("Okutmaların bölümü değişti"), `Mal kabul #${id}: 2 okutma (Raf A1 bölümünden) → Raf A2`);
    assert.deepEqual(await b.okutmaBolumuDegistir(kisi.personel, id, { okutmaId: ilk }, null, db), { okutma: 1, okutmaIds: [ilk] });
    assert.equal((await okutmaOku(geri)).bolumId, bolum.a1, "geri alınan okutma değişmez");
    const durum = await b.sayimDurumu(kisi.personel, id, "nairobi", { cihaz: CIHAZ, son: 40, turler: ["mal_kabul"] }, db);
    assert.deepEqual([durum.bolumler?.map((x) => [x.ad, x.adet]), durum.bolumsuz], [[["Raf A1", 0], ["Raf A2", 3], ["Raf A10", 0]], { urun: 1, adet: 2 }]);
    assert.equal((await belgeOku(id)).surum, once.surum);
    await tamamlaUygula(id);
    await red(b.okutmaBolumuDegistir(kisi.personel, id, { kaynakBolumId: bolum.a2 }, bolum.a1, db), /kapan|okut/i);
    assert.deepEqual(await dagilim(depo.arka, urun.gri), { "Raf A2": 3 });
    await hepsiTutar();
  });

  test("kör sayım: personelin Tamamla penceresi gizli ürünü sormaz; bitiş penceresinde bölümün miktarı yok", async () => {
    const x = (await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "bolum", kategoriler: ["Bedroom"], depo: depo.arka }, db)).id;
    await okut(kisi.personel, x, urun.gri, 1, bolum.a1);
    const t = await transfer(depo.arka, null);
    await okut(kisi.personel, t, urun.bej, 1, null);
    assert.equal((await b.tamamlamaOnizlemesi(kisi.mudur, t, "nairobi", db)).bolumSorulari?.length, 1);
    const p = await b.tamamlamaOnizlemesi(kisi.personel, t, "nairobi", db);
    assert.ok(!("bolumSorulari" in p), JSON.stringify(p));
    assert.ok((await b.sayimCihazlari(kisi.personel, x, "nairobi", db)).okutulmayanBolumler?.every((z) => typeof z === "string"));
    // Personele sorulmayan soru onu durdurmaz; yetkili aynı belgede yanıtlar
    await red(b.belgeyiTamamla(kisi.mudur, t, db), magazaHata.tr.belge.tamamla.bolumYanitsiz);
    assert.equal((await b.belgeyiTamamla(kisi.personel, t, db)).durum, "onaylandi");
    await b.belgeyiGeriCek(kisi.mudur, t, "Yanlış açıldı", db);
    await b.belgeyiIptalEt(kisi.mudur, x, "Yanlış açıldı", db);
  });

  // ---------------------------------------------------------------- Arşiv ve eksik özet

  test("arşiv: stoğu olan ya da açık belgede kullanılan bölüm arşivlenmez; arşivdeki seçilmez ama çevrimdışı telefonun okutması kaybolmaz", async () => {
    await red(y.bolumArsivle(kisi.personel, "nairobi", depo.arka, bolum.a10, db), BOLUM_YETKI_YOK);
    await red(y.bolumArsivle(kisi.mudur, "nairobi", depo.arka, bolum.a2, db), BOLUM_DOLU);
    const varsayilan = await malKabul(depo.arka, bolum.a10);
    await red(y.bolumArsivle(kisi.mudur, "nairobi", depo.arka, bolum.a10, db), BOLUM_ACIK_BELGE);
    await b.belgeyiIptalEt(kisi.mudur, varsayilan, "Yanlış açıldı", db);
    const id = await malKabul(depo.arka);
    await okut(kisi.personel, id, urun.havlu, 1, bolum.a10);
    await red(y.bolumArsivle(kisi.mudur, "nairobi", depo.arka, bolum.a10, db), BOLUM_ACIK_BELGE);
    await b.okutmaBolumuDegistir(kisi.personel, id, { kaynakBolumId: bolum.a10 }, null, db);
    assert.equal((await y.bolumArsivle(kisi.mudur, "nairobi", depo.arka, bolum.a10, db)).arsiv, true);
    assert.equal(await gecmis("Depo bölümü arşivlendi"), "Arka depo › Raf A10");
    await red(y.bolumKaydet(kisi.mudur, "nairobi", depo.arka, { ad: "raf a10" }, db), BOLUM_AD_VAR);
    await red(b.okutmaBolumuDegistir(kisi.personel, id, { kaynakBolumId: null }, bolum.a10, db), BOLUM_ARSIVDE);
    await red(b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf", depo: depo.arka, bolum: bolum.a10 }, db), BOLUM_ARSIVDE);
    const gec = await okut(kisi.personel, id, urun.havlu, 2, bolum.a10);
    assert.equal((await okutmaOku(gec)).bolumId, bolum.a10);
    await tamamlaUygula(id);
    assert.deepEqual(await dagilim(depo.arka, urun.havlu), { "Raf A1": 2, "Raf A10": 2, yok: 5 });
    const ekran = await oz.stokOzetiEkrani(kisi.mudur, "nairobi", { yer: depo.arka }, db);
    assert.deepEqual(ekran.bolum?.bolumler.map((x) => [x.ad, x.arsiv]), [["Raf A1", false], ["Raf A2", false], ["Raf A10", true]]);
    assert.equal((await y.bolumGeriAl(kisi.mudur, "nairobi", depo.arka, bolum.a10, db)).arsiv, false);
    // Arşivdeki depoya bölüm eklenmez
    await d.depoArsivle(kisi.mudur, "nairobi", depo.bos, db);
    await red(y.bolumKaydet(kisi.mudur, "nairobi", depo.bos, { ad: "Raf" }, db), DEPO_ARSIVDE);
  });

  test("deponun miktarı sıfırken bölümlerinde kalan stok her ekranda görünür (özet sıfırı saklamaz); boşalan ve arşivlenen depoda da", async () => {
    for (const u of mallar()) for (const yer of [0, depo.arka, depo.ust]) kasada.set(`${yer}:${u}`, 0);
    await ozetYaz();
    const g = (await ub.stokGorunumleri(kisi.ana, "nairobi", [{ id: urun.havlu, kategoriYolu: null }], db, { dagilim: true })).get(urun.havlu);
    assert.ok(g?.durum === "adet" && g.miktar === 0, JSON.stringify(g));
    assert.deepEqual(await dagilim(depo.arka, urun.havlu), { "Raf A1": 2, "Raf A10": 2, yok: -4 });
    const l = await y.depoBolumleriniListele(kisi.mudur, "nairobi", depo.arka, db);
    const bakiye = l.bolumler.reduce((t, x) => t + x.adet, 0) + (l.bolumsuz?.adet ?? 0);
    assert.equal(bakiye, 0);
    await d.depoArsivle(kisi.mudur, "nairobi", depo.ust, db);
    assert.ok((await oz.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db)).yerler.some((x) => x.id === depo.ust && x.arsiv));
  });

  // ---------------------------------------------------------------- Sayım sürerken değişenler (bölümleri yeni yazılan depo)

  test("sayım sürerken: giren mal sıfırlanacak görünmez, çıkan mal tek bölümden düşer; bölümün adı değişse de iki kez sayım bulunur", async () => {
    const yeniBolum = async (ad: string) => (await y.bolumKaydet(kisi.mudur, "nairobi", depo.ilk, { ad }, db)).id;
    const [r1, r2] = [await yeniBolum("Raf 1"), await yeniBolum("Raf 2")];
    const mk = await malKabul(depo.ilk);
    for (const [u, n] of [[urun.bej, 5], [urun.gri, 5], [urun.havlu, 6]]) await okut(kisi.personel, mk, u, n, u === urun.havlu ? r1 : null);
    await tamamlaUygula(mk);
    assert.deepEqual([await dagilim(depo.ilk, urun.bej), await dagilim(depo.ilk, urun.havlu)], [{ yok: 5 }, { "Raf 1": 6 }]);

    // İlk yerleştirme: bej Raf 2'de, gri Raf 1'de sayılır; havlu Raf 2'de (Raf 1'deki 6 kayıtlı)
    let x = (await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.ilk }, db)).id;
    await okut(kisi.personel, x, urun.bej, 5, r2);
    await okut(kisi.personel, x, urun.gri, 5, r1);
    await okut(kisi.personel, x, urun.havlu, 6, r2);
    // Sayım sürerken Raf 1'e 2 bej ve 1 havlu girer
    const giren = await malKabul(depo.ilk, r1);
    await okut(kisi.personel, giren, urun.bej, 2);
    await okut(kisi.personel, giren, urun.havlu, 1);
    await tamamlaUygula(giren);
    await sayimiGonder(x);
    const fark = await b.farkListesi(kisi.mudur, x, "nairobi", {}, db);
    assert.deepEqual(fark.bosalacakBolumler, [{ ad: "Raf 1", urun: 1, adet: 6 }], "yalnız ilk okutmadan önceki stok");
    await b.belgeyiIptalEt(kisi.mudur, x, "Yeniden sayılacak", db);

    // Çıkan mal: 3 gri sayım sürerken Raf 1'den Mağaza'ya, 1 gri de bölümü söylenmeden
    x = (await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.ilk }, db)).id;
    await okut(kisi.personel, x, urun.gri, 5, r1);
    for (const [n, bolumId] of [[3, r1], [1, null]] as const) {
      const t = await transfer(depo.ilk, null);
      await okut(kisi.personel, t, urun.gri, n, bolumId);
      await tamamlaUygula(t);
    }
    assert.deepEqual(await dagilim(depo.ilk, urun.gri), { yok: 1 });
    await sayimiGonder(x);
    await onaylaUygula(x, "degistirme", { sonra: -4 });
    assert.deepEqual(await dagilim(depo.ilk, urun.gri), { "Raf 1": 1 });

    // İki telefon aynı bölümü sayar, arada bölümün adı değişir; boşalan adı alan yeni bölüm başka bölümdür
    x = (await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.ilk }, db)).id;
    await okut(kisi.personel, x, urun.bej, 5, r2);
    await okut(kisi.personel, x, urun.gri, 5, r1);
    await y.bolumKaydet(kisi.mudur, "nairobi", depo.ilk, { id: r2, ad: "Dolap 2" }, db);
    await y.bolumKaydet(kisi.mudur, "nairobi", depo.ilk, { id: r1, ad: "Dolap 1" }, db);
    const yeniRaf1 = await yeniBolum("Raf 1");
    await okut(kisi.mudur, x, urun.bej, 5, r2, "telefon-wanjiru-1");
    await okut(kisi.mudur, x, urun.gri, 2, yeniRaf1, "telefon-wanjiru-1");
    // Bölümleri bilmeyen eski sayfa yalnız adı yazar: o üründe tek bölümün adıysa aynı bölümdür
    await okut(kisi.personel, x, urun.havlu, 7, r1);
    const an = new Date().toISOString();
    await b.okutmalariYaz(kisi.mudur, x, { cihaz: "telefon-eski-1", cihazAdi: "Zebra 2", gonderim: an, olaylar: [{ id: randomUUID(), zaman: an, adet: 7, urunId: urun.havlu, bolum: "dolap 1" }] }, db);
    await sayimiGonder(x);
    const iki = await b.farkListesi(kisi.mudur, x, "nairobi", {}, db);
    assert.deepEqual(new Map(iki.satirlar.filter((z) => !z.sayilmadi).map((z) => [z.urunId, z.ikiKez])), new Map([[urun.bej, true], [urun.gri, false], [urun.havlu, true]]));
    await b.belgeyiIptalEt(kisi.mudur, x, "Yeniden sayılacak", db);
  });

  test("sayım sürerken çıkan mal: çıkışın bildirimi sayımınkinden sonra gelirse bölümden bir kez düşer", async () => {
    depo.gec = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Geç depo" }, db)).id;
    const r1 = (await y.bolumKaydet(kisi.mudur, "nairobi", depo.gec, { ad: "Raf 1" }, db)).id;
    const mk = await malKabul(depo.gec);
    for (const u of [urun.bej, urun.gri]) await okut(kisi.personel, mk, u, 5, u === urun.bej ? r1 : null);
    await tamamlaUygula(mk);
    const say = (await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam", depo: depo.gec }, db)).id;
    for (const u of mallar().slice(0, 2)) await okut(kisi.personel, say, u, 5, r1);
    // Bej'in çıkışı ile gri'nin ikinci çıkışının bildirimi yolda; gri'nin ilk çıkışınınki sayımdan önce gelir
    const cik = async (u: number, n: number, yolda: boolean) => {
      const id = await cikis(depo.gec);
      await okut(kisi.mudur, id, u, n, r1);
      return tamamlaUygula(id, { yolda });
    };
    const bejGec = await cik(urun.bej, 3, true);
    await cik(urun.gri, 1, false);
    const griGec = await cik(urun.gri, 2, true);
    await sayimiGonder(say);
    await onaylaUygula(say, "degistirme", { sonra: -3 });
    assert.deepEqual([await dagilim(depo.gec, urun.bej), await dagilim(depo.gec, urun.gri)], [{ "Raf 1": 5, yok: -3 }, { "Raf 1": 4, yok: -2 }], "yolda olan çıkış kadarı henüz düşmedi");
    for (const g of [bejGec, griGec]) await b.kasaUygulandiYaz("nairobi", g, db);
    assert.deepEqual([await dagilim(depo.gec, urun.bej), await dagilim(depo.gec, urun.gri)], [{ "Raf 1": 2 }, { "Raf 1": 2 }]);
  });

  test("bölümü olan mağaza kalıcı silinmez sayılır", async () => {
    const { branchUsageCount } = await import("../src/server/branches");
    assert.ok((await branchUsageCount(db, "mombasa")) >= BOLUM_SAYISI_EN_COK);
  });
});
