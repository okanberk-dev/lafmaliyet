// Yabancı para birimli şubenin dört küçük gösterim açığı (PN04: K-14, K-15, K-16, K-06), gerçek Postgres'te. Para altınının
// "verili" kurulumuna (tests/helpers/para-altin-db.ts: Nairobi KES perakende, işaretli 777.777 KES verisi ve maaşı Kasım'dan
// başlayan bir Nairobi personeli) şunlar eklenir: Nairobi'nin AsilPOS gününe oran ve vergi kodlu KDV dökümü, Marina'nın
// gününe kodsuz döküm; iki kasaya ürüne bağlanmamış birer satış adı; Ağustos'tan başlayan ikinci bir Nairobi personeli
// (bugün açılamaz, kapı eski kayda bakar: tests/ekran-para-db.test.ts "Fikstürle var olan KES personeli") ve Nairobi'nin
// Eylül ay satırı (Ekim'de yalnız o personelin maaşı kalır). Denetimler:
// - K-14 gün ayrıntısı: kodlu satırın etiketi kodu taşır ("KDV C %0"), Marina'nın kodsuz satırı bugünkü gibi ("KDV %10");
// - K-15 Ayarlar › AsilPOS kartı: "Tümü"de Marina'nın bağlanmamış adı listelenir, Nairobi'ninki listelenmez (yerinde tek
//   satır); Nairobi seçiliyken de listelenmez (P12'nin (E) maddesi; bu dilimde kod gerekmedi, test kanıttır);
// - K-16 Gelir-gider (Nairobi): satırı çizilmeyen personel gideri ay sütunu açmaz (Ekim'de değersiz sütun yok; taban
//   dalda da böyle, kod gerekmedi, test kanıttır); Sabit giderler'in özetinde boş "Personel" parçası yok (P10c (6); kanıt);
// - K-06 Şube ayarları: ülkesi TR olmayan şubede Paraşüt kartının yerinde "Fatura ve muhasebe bağlantısı: bağlı değil,
//   isteğe bağlı" bilgi kartı; Tuzla ve Marina'da Paraşüt kartı yerinde, bilgi kartı yok;
// - Türkiye: Tuzla ve "Tümü"nün Gelir-gider'i, Tuzla ve Marina'nın Şube ayarları, Marina'nın gün ayrıntısı ve "Tümü"nün
//   AsilPOS kartı bugünkü içeriği çizer (ekleri yok).
//
// KENYA_GOSTERIM_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kenya-gosterim-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { ULKELER, type Ulke } from "../src/lib/sube-tipi";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.KENYA_GOSTERIM_TEST_DATABASE_URL;
const DB_NAME = `laffogato_kenya_gosterim_${process.pid}`;

/** Nairobi'nin kodlu dökümü (hesap sözleşmesi §6): %16 (B), sıfır oranlı (C) ve muaf (E) */
const KODLU = [
  { rate: 16, code: "B", base: 603_448.28, vat: 96_551.72 },
  { rate: 0, code: "C", base: 77_777, vat: 0 },
  { rate: 0, code: "E", base: 551, vat: 0 },
];
const NAIROBI_ADSIZ = "NAIROBI BAGLANMAMIS";
const MARINA_ADSIZ = "MARINA BAGLANMAMIS";
const KART_BASLIGI = "Fatura ve muhasebe bağlantısı";

describe("Yabancı şubenin gösterim açıkları (PN04), veritabanında", { skip: !SERVER_URL && "KENYA_GOSTERIM_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { searchParams: Promise<Record<string, string>>; params: Promise<Record<string, string>> }) => unknown;
  const sayfalar: Record<"gelirGider" | "giderler" | "sube", Sayfa> = {} as never;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    const d1 = o.seed.d1;
    const z = async (branchId: string) => (await o.db.select({ z: s.posDayReports.z }).from(s.posDayReports).where(and(eq(s.posDayReports.date, d1), eq(s.posDayReports.branchId, branchId))))[0].z;
    const nz = await z(KENYA.id);
    await o.db
      .update(s.posDayReports)
      .set({ z: { ...nz, vat: KODLU } } as never)
      .where(and(eq(s.posDayReports.date, d1), eq(s.posDayReports.branchId, KENYA.id)));
    const mz = await z("marina");
    await o.db
      .update(s.posDayReports)
      .set({ z: { ...mz, vat: [{ rate: 10, base: 1_909.09, vat: 190.91 }] } } as never)
      .where(and(eq(s.posDayReports.date, d1), eq(s.posDayReports.branchId, "marina")));
    await o.db.insert(s.posDailySales).values([
      { date: d1, branchId: KENYA.id, posName: NAIROBI_ADSIZ, productId: null, qty: 7, revenue: 700 },
      { date: d1, branchId: "marina", posName: MARINA_ADSIZ, productId: null, qty: 3, revenue: 300 },
    ]);
    await o.db.insert(s.staff).values({ name: "Nairobi Eski Kayıt", netSalary: 50_000, branchId: KENYA.id, startMonth: "2026-08" });
    // Eylül'de ciro var (verinin ilk ayı); Ekim'de yalnız o personelin maaşı (satırı çizilmez)
    await o.db.insert(s.months).values({ month: "2026-09", branchId: KENYA.id, openDays: 20, posRevenue: 52_600 });
    istemciKancalari("/panel");
    sayfalar.gelirGider = (await import("../src/app/panel/gelir-gider/page")).default as never;
    sayfalar.giderler = (await import("../src/app/panel/giderler/page")).default as never;
    sayfalar.sube = (await import("../src/app/panel/subeler/[id]/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  /** Sayfanın sunucu çizimi: Suspense'in içindeki içerik (yükleniyor görünümü değil) */
  const sayfa = async (ad: keyof typeof sayfalar, sp: Record<string, string> = {}, params: Record<string, string> = {}) => {
    const dis = sayfalar[ad]({ searchParams: Promise.resolve(sp), params: Promise.resolve(params) }) as ReactElement<{ children: ReactNode }>;
    return ciz(dis.props.children);
  };
  /** Tablonun başlığındaki ay sütunları ("Ağu", "Kas", "Yıl") */
  const sutunlar = (html: string) => {
    const bas = html.indexOf("<thead");
    assert.ok(bas >= 0, "tablo var");
    return metin(html.slice(bas, html.indexOf("</thead>", bas)))
      .split(/\s+/)
      .filter(Boolean);
  };

  test("K-14 gün ayrıntısı: Nairobi'nin kodlu KDV satırı kodu taşır; Marina'nın kodsuz satırı bugünkü gibi", async () => {
    const { loadAsilposDayDetail, loadCihazsizGunAyrintisi } = await import("../src/server/data/asilpos-day");
    const kdv = async (sube: string) =>
      ((await loadAsilposDayDetail(o.seed.d1, o.db, sube))?.sections.find((x) => x.title === "Yazarkasa ve KDV")?.rows ?? []).filter(([k]) => k.startsWith("KDV "));
    assert.deepEqual(
      (await kdv(KENYA.id)).map(([k]) => k),
      ["KDV B %16", "KDV C %0", "KDV E %0"],
    );
    // İngilizce ekranda bölümlerin adı ve satırları da o dilde (Türkçesi yukarıdaki)
    const en = (await loadAsilposDayDetail(o.seed.d1, o.db, KENYA.id, "en"))!;
    assert.deepEqual(en.sections.map((x) => x.title).filter((t) => /Yazarkasa|KDV|iptal|Ödeme|[ğışİ]/.test(t)), []);
    assert.ok(en.sections.flatMap((x) => x.rows).some(([k]) => k === "VAT B 16%"), JSON.stringify(en.sections));
    // Kasa sayfası yurt dışı şubesinde yazarkasa satırı ve başlığı istemez: aynı satırlar "KDV" başlığında
    const ekran = (await loadCihazsizGunAyrintisi(o.seed.d1, KENYA.id, "tr", o.db))!;
    assert.doesNotMatch(JSON.stringify(ekran.sections), /Yazarkasa|yazarkasa/);
    assert.ok(ekran.sections.find((x) => x.title === "KDV")?.rows.some(([k]) => k === "KDV B %16"));
    assert.deepEqual(await kdv("marina"), [["KDV %10", `matrah ${ANA_PARA_BICIMI.money(1_909.09)} · KDV ${ANA_PARA_BICIMI.money(190.91)}`]]);
  });

  test("K-15 Ayarlar › AsilPOS kartı: Tümü'de yalnız Marina'nın bağlanmamış adı; Nairobi seçiliyken de Nairobi'nin adı yok", async () => {
    istemciKancalari("/panel/ayarlar");
    const { AsilposCard } = await import("../src/app/panel/ayarlar/asilpos-card");
    const { listBranches } = await import("../src/server/branches");
    const tek = `Bu şubenin satırları ürüne bağlanmaz (${ULKELER[KENYA.country as Ulke].ad.tr} kataloğu ayrı).`;
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const branches = await listBranches();
    const tumu = metin(await ciz(await AsilposCard({ products: [], scope: ALL_BRANCHES, branches })));
    assert.ok(tumu.includes(MARINA_ADSIZ), "Marina'nın adı listede");
    assert.ok(!tumu.includes(NAIROBI_ADSIZ), "Nairobi'nin adı Tümü'de listelenmez");
    assert.ok(tumu.includes(tek), "Nairobi'nin bölümünde tek satır");
    assert.equal(tumu.match(/Ürüne bağlanamayan POS adları/g)?.length, 1, "liste yalnız Marina'nın bölümünde");
    await girisYap(o, o.users.admin, KENYA.id);
    const ke = metin(await ciz(await AsilposCard({ products: [], scope: KENYA.id, branches })));
    assert.ok(!ke.includes(NAIROBI_ADSIZ) && !ke.includes(MARINA_ADSIZ), "Nairobi seçiliyken ad listesi yok");
    assert.ok(ke.includes(tek));
  });

  test("K-16 Gelir-gider (Nairobi): satırı çizilmeyen personel gideri sütun açmaz; Sabit giderler'de Personel parçası yok", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("gelirGider", { yil: o.ay.slice(0, 4) });
    assert.deepEqual(sutunlar(html), ["Satır", "Eyl", "Kas", "Yıl"], "yalnız verisi olan aylar (Ekim'in yalnız personel gideri var)");
    assert.ok(!metin(html).includes("Personel"), "personel satırı yok");
    const giderler = metin(await sayfa("giderler"));
    // Özet kartı: sayfanın başından listenin kartına ("Aylık sabit giderler") dek. Bölüm süzgecinin "Personel" seçeneği
    // kalır (şubenin personel bölümüne kendi kalemi yazılabilir)
    const ozet = giderler.slice(giderler.indexOf("Aylık sabit gider ·"), giderler.indexOf("Aylık sabit giderler"));
    assert.ok(ozet.length > 0, "özet kartı var");
    assert.ok(!ozet.includes("Personel"), `özette Personel parçası yok: ${ozet}`);
    assert.ok(!giderler.includes("maaş + SGK"), "Maaşlar satırı yok");
  });

  test("K-16 Türkiye: Tuzla ve Tümü'nün Gelir-gider'i personel satırıyla, Tuzla'nın Sabit giderler'i Personel parçasıyla", async () => {
    for (const secim of ["tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, secim);
      const yazi = metin(await sayfa("gelirGider", { yil: o.ay.slice(0, 4) }));
      assert.match(yazi, /Personel giderleri/, `${secim}: personel satırı`);
      assert.doesNotMatch(yazi, /\bKES\b|kayıtlı giderlerle/, `${secim}: Türkiye görünümü`);
    }
    await girisYap(o, o.users.admin, "tuzla");
    assert.match(metin(await sayfa("giderler")), /maaş \+ SGK/);
  });

  test("K-06 Şube ayarları: Nairobi'de Paraşüt kartı yerine 'bağlı değil, isteğe bağlı' bilgi kartı; Tuzla ve Marina'da Paraşüt kartı", async () => {
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const ke = metin(await sayfa("sube", {}, { id: KENYA.id }));
    assert.ok(ke.includes(KART_BASLIGI), "bilgi kartı var");
    assert.match(ke, /Bağlı değil\s+İsteğe bağlı\./);
    assert.equal(ke.match(/Bağlı değil/g)?.length, 1, "durum bir kez");
    assert.ok(ke.includes(ULKELER[KENYA.country as Ulke].ad.tr), "ülkenin adı tablodan");
    assert.match(ke, /\bKES\b/, "para birimi şubenin profilinden");
    assert.ok(!ke.includes("Paraşüt hesabı"), "Paraşüt kartı yok");
    for (const id of ["tuzla", "marina"]) {
      const tr = metin(await sayfa("sube", {}, { id }));
      assert.ok(tr.includes("Paraşüt hesabı"), `${id}: Paraşüt kartı`);
      assert.ok(!tr.includes(KART_BASLIGI), `${id}: bilgi kartı yok`);
    }
  });
});
