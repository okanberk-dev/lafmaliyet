// Kenya mağazasında brüt marj (PN12, K-12a; docs/PARA-BICIMI.md › PN12, src/lib/yabanci-brut-marj.ts), gerçek Postgres'te,
// ekranların sunucu çizimiyle. Para altınının kurulumu ("verili": Nairobi KES perakende; tests/helpers/para-altin-db.ts)
// üstüne Nairobi'nin kasası ayın başında AsilPOS'a geçer, fikstürün Nairobi satış satırları silinir ve kataloğu ile katalog
// bağlı gün satırları yazılır (KP-20b'nin bağı, PN07):
//
// | Satır (POS adı) | Gün | Bağ | Adet | Ciro (KDV dahil) | Alış fiyatı | KDV | KDV hariç | Maliyet |
// | Duvet Cover     | d1  | A   | 3    | 3.480            | 400         | B   | 3.000     | 1.200   |
// | Duvet Cover     | d2  | A   | 2    | 2.320            | 400         | B   | 2.000     | 800     |
// | Rice Bag        | d1  | C   | 10   | 1.500            | 100         | C   | 1.500     | 1.000   |
// | Pillow          | d1  | B   | 4    | 2.000            | girilmemiş  | B   | bilinmez  |         |
// | Pillow          | d2  | yok (reddedilen kimlik) | 1 | 500 |          |     | bilinmez  |         |
//
// Maliyeti bilinen satış KDV hariç 6.500, mal maliyeti 3.000, brüt kâr 3.500 KES, marj %53,8; maliyeti bilinmeyen satış
// 2.500 KES (cironun 9.800'ünde %25,5; 1 kalem) brüt kâra girmez. Genel bakış'ın kartı ve Gelir-gider'in tablosu aynı
// sayıları şilinle yazar; not brüt marjın yerini söyler. Tuzla, Marina ve "Tümü"nün Genel bakış ve Gelir-gider çizimi
// Nairobi'nin verisi değişince bayt bayt aynı kalır; ürün bilgisi yalnız alış maliyetini gören rolde okunur, kafe ve
// bağsız görünümde okuma yok.
//
// YABANCI_BRUT_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yabanci-brut-marj-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { YABANCI_BRUT_YERI } from "../src/lib/yabanci-rapor";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.YABANCI_BRUT_TEST_DATABASE_URL;
const DB_NAME = `laffogato_yabanci_brut_${process.pid}`;

/** Metnin `bas` başlığından sonraki kısmı (kartın ya da tablonun içi); başlık yoksa boş */
const sonrasi = (yazi: string, bas: string) => {
  const i = yazi.indexOf(bas);
  return i < 0 ? "" : yazi.slice(i + bas.length);
};
/** Etiketten sonraki ilk şilin tutarı */
const sonrakiTutar = (yazi: string, etiket: string): string | null => {
  const i = yazi.indexOf(etiket);
  if (i < 0) return null;
  return /(-?[\d.]+)\s+KES/.exec(yazi.slice(i + etiket.length))?.[1] ?? null;
};
/** Etiketten sonraki ilk yüzde */
const sonrakiYuzde = (yazi: string, etiket: string): string | null => {
  const i = yazi.indexOf(etiket);
  if (i < 0) return null;
  return /%[\d,]+/.exec(yazi.slice(i + etiket.length))?.[0] ?? null;
};

describe("Kenya mağazasında brüt marj (PN12), veritabanında", { skip: !SERVER_URL && "YABANCI_BRUT_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
  const sayfalar: Record<"genel" | "gelirGider", Sayfa> = {} as never;
  /** Tuzla, Marina ve Tümü'nün çizimi Nairobi'nin verisi değişmeden önce */
  const once = new Map<string, string>();

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    istemciKancalari("/panel");
    sayfalar.genel = (await import("../src/app/panel/page")).default as never;
    sayfalar.gelirGider = (await import("../src/app/panel/gelir-gider/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  const sayfa = async (ad: keyof typeof sayfalar, sp: Record<string, string> = {}) => {
    const dis = sayfalar[ad]({ searchParams: Promise.resolve(sp) }) as ReactElement<{ children: ReactNode }>;
    return ciz(dis.props.children);
  };
  const yil = () => ({ yil: o.ay.slice(0, 4) });
  const turkiye = async () => {
    const out = new Map<string, string>();
    for (const kapsam of ["tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, kapsam);
      out.set(`${kapsam} genel`, await sayfa("genel"));
      out.set(`${kapsam} gelir-gider`, await sayfa("gelirGider", yil()));
    }
    return out;
  };
  const nairobi = async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const genel = metin(await sayfa("genel"));
    const gg = metin(await sayfa("gelirGider", yil()));
    for (const [ad, yazi] of [["Genel bakış", genel], ["Gelir-gider", gg]] as const) assert.doesNotMatch(yazi, /₺|\bTL\b/, `${ad}: Türk lirası işareti yok`);
    return { genel, gg };
  };

  test("katalog bağı yokken: fikstürün satırı maliyeti bilinmeyen satış (%100), brüt kâr yok; Türkiye çizimi alınır", async () => {
    for (const [k, v] of await turkiye()) once.set(k, v);
    const { genel, gg } = await nairobi();
    const kart = sonrasi(genel, "Brüt kâr (alış fiyatıyla) ·");
    assert.ok(kart, "Genel bakış'ta brüt marj kartı");
    assert.equal(sonrakiTutar(kart, "Maliyeti bilinmeyen satış (KDV dahil)"), "777.777");
    assert.match(kart, /Maliyeti bilinmeyen satış 777\.777\s+KES \(KDV dahil, cirodaki payı %100,0; 1 kalem\)/);
    assert.match(kart, /Brüt marj\s+–/);
    assert.ok(sonrasi(gg, `Brüt kâr (alış fiyatıyla) · ${o.ay.slice(0, 4)}`), "Gelir-gider'de brüt marj tablosu");
    assert.ok(genel.includes(YABANCI_BRUT_YERI), "not brüt marjın yerini söyler");
    assert.doesNotMatch(genel, /Brüt marj, başabaş/);
  });

  test("katalog bağıyla: brüt kâr = KDV hariç satış − alış fiyatı × adet; bilinmeyen ayrı; iki ekran aynı sayı, şilinle", async () => {
    const b = KENYA.id;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: `${o.ay}-01` }, "PN12 testi"));
    // Fikstürün Nairobi satırları (ModPOS listesi ve AsilPOS günü; Türkiye ürününe bağlı) yerine katalog bağlı satırlar
    await o.db.delete(s.salesLines).where(eq(s.salesLines.branchId, b));
    await o.db.delete(s.posDailySales).where(eq(s.posDailySales.branchId, b));
    const [a, yok, c] = await o.db
      .insert(s.perakendeUrunler)
      .values([
        // Vergi kodu boş: ülkenin varsayılanı (B, %16); alış 400 KES (alt birimde)
        { branchId: b, ad: "Duvet Cover", fiyat: 116_000, alisMaliyeti: 40_000 },
        { branchId: b, ad: "Pillow", fiyat: 50_000 },
        { branchId: b, ad: "Rice Bag", fiyat: 15_000, alisMaliyeti: 10_000, vergiKodu: "C" },
      ])
      .returning({ id: s.perakendeUrunler.id });
    const { d1, d2 } = o.seed;
    await o.db.insert(s.posDailySales).values([
      { date: d1, branchId: b, posName: "Duvet Cover", qty: 3, revenue: 3_480, perakendeKimligi: a.id, perakendeUrunId: a.id },
      { date: d2, branchId: b, posName: "Duvet Cover", qty: 2, revenue: 2_320, perakendeKimligi: a.id, perakendeUrunId: a.id },
      { date: d1, branchId: b, posName: "Rice Bag", qty: 10, revenue: 1_500, perakendeKimligi: c.id, perakendeUrunId: c.id },
      { date: d1, branchId: b, posName: "Pillow", qty: 4, revenue: 2_000, perakendeKimligi: yok.id, perakendeUrunId: yok.id },
      // Reddedilen kimlik (başka şubenin ya da olmayan ürün): katalog bağı yok
      { date: d2, branchId: b, posName: "Pillow", qty: 1, revenue: 500, perakendeKimligi: 999_999 },
    ]);
    // d2'nin gün sonu (AsilPOS günü; fikstürde yalnız d1'in var)
    const [gun] = await o.db.select().from(s.posDayReports).where(eq(s.posDayReports.branchId, b));
    await o.db.insert(s.posDayReports).values({ ...gun, date: d2 });

    const { genel, gg } = await nairobi();
    const kart = sonrasi(genel, "Brüt kâr (alış fiyatıyla) ·");
    assert.equal(sonrakiTutar(kart, "Satış (KDV hariç; alış fiyatı bilinen)"), "6.500");
    assert.equal(sonrakiTutar(kart, "Mal maliyeti (alış fiyatı × satılan adet)"), "3.000");
    assert.match(kart, /Brüt kâr \(alış fiyatıyla\)\s+3\.500\s+KES/);
    assert.equal(sonrakiYuzde(kart, "Brüt marj"), "%53,8");
    assert.equal(sonrakiTutar(kart, "Maliyeti bilinmeyen satış (KDV dahil)"), "2.500");
    assert.match(kart, /Maliyeti bilinmeyen satış 2\.500\s+KES \(KDV dahil, cirodaki payı %25,5; 1 kalem\)/);

    // Gelir-gider: ayın sütunu ve yıl sütunu (yalnız bu ayda satış var) aynı sayılar
    const tablo = sonrasi(gg, `Brüt kâr (alış fiyatıyla) · ${o.ay.slice(0, 4)}`);
    const satir = (etiket: string) => [...sonrasi(tablo, etiket).matchAll(/(-?[\d.]+)\s+KES|–|%[\d,]+/g)].slice(0, 2).map((x) => x[1] ?? x[0]);
    assert.deepEqual(satir("Satış (KDV hariç; alış fiyatı bilinen)"), ["6.500", "6.500"]);
    assert.deepEqual(satir("Mal maliyeti (alış fiyatı × satılan adet)"), ["3.000", "3.000"]);
    assert.deepEqual(satir("Brüt kâr (alış fiyatıyla)"), ["3.500", "3.500"]);
    assert.deepEqual(satir("Brüt marj"), ["%53,8", "%53,8"]);
    assert.deepEqual(satir("Maliyeti bilinmeyen satış (KDV dahil)"), ["2.500", "2.500"]);
    assert.deepEqual(satir("Maliyeti bilinmeyen payı"), ["%25,5", "%25,5"]);
    // Kayıtlı giderlerle kâr brüt kârdan etkilenmez: KDV hariç ciro − aylık harcama (fikstürün 777.777'si)
    assert.match(gg, /Kâr \/ zarar \(kayıtlı giderlerle\)/);
  });

  test("ürün bilgisi: yalnız alış maliyetini gören rol okur; bağ yoksa ve kafe ya da oranı bilinmeyen görünümde okuma yok", async () => {
    const { brutMarjUrunleri, yabanciBrutMarjlari } = await import("../src/server/perakende/brut-marj");
    const { loadModel } = await import("../src/server/data/dataset");
    await girisYap(o, o.users.admin, KENYA.id);
    const model = await loadModel();
    const satirlar = model.ds.salesLines.filter((l) => l.month === o.ay);
    assert.deepEqual(
      satirlar.map((l) => [l.posName, l.qty, l.revenue, l.perakendeBaglari?.map((x) => [x.qty, x.revenue]) ?? null]).sort(),
      [
        ["Duvet Cover", 5, 5_800, [[5, 5_800]]],
        ["Pillow", 5, 2_500, [[4, 2_000]]],
        ["Rice Bag", 10, 1_500, [[10, 1_500]]],
      ],
    );
    const sube = { id: KENYA.id, country: KENYA.country };
    for (const rol of ["manager", "staff"] as const) assert.equal(await brutMarjUrunleri(o.db, rol, sube, satirlar), null, `${rol}: alış maliyeti okunmaz`);
    const urunler = await brutMarjUrunleri(o.db, "admin", sube, satirlar);
    assert.deepEqual(
      [...(urunler?.values() ?? [])].map((u) => [u.alis, u.kdv]).sort((x, y) => (x[0] ?? -1) - (y[0] ?? -1)),
      [
        [null, 0.16],
        [10_000, 0],
        [40_000, 0.16],
      ],
    );
    // Başka şubenin kataloğu okunmaz: Nairobi'nin kimlikleri Tuzla adına sorulunca boş
    assert.equal((await brutMarjUrunleri(o.db, "admin", { id: "tuzla", country: "TR" }, satirlar))?.size, 0);
    assert.equal((await brutMarjUrunleri(o.db, "admin", sube, [{}]))?.size, 0, "bağ yoksa boş");
    // Kafe (aynı ülke ve para birimi) ve oranı bilinmeyen görünüm: çizilmez
    const kafe = [{ ...KENYA, businessType: "kafe" as const }];
    assert.equal(await yabanciBrutMarjlari("admin", KENYA.id, kafe, model.ds, [o.ay]), null);
    assert.equal(await yabanciBrutMarjlari("admin", KENYA.id, [KENYA], { ...model.ds, yabanciKdv: { oran: null } }, [o.ay]), null);
    assert.equal(await yabanciBrutMarjlari("admin", KENYA.id, [KENYA], model.ds, ["2000-01"]), null, "satırsız ay");
    assert.equal(await yabanciBrutMarjlari("manager", KENYA.id, [KENYA], model.ds, [o.ay]), null);
    assert.equal((await yabanciBrutMarjlari("admin", KENYA.id, [KENYA], model.ds, [o.ay]))?.get(o.ay)?.brut, 3_500);
  });

  test("Tuzla, Marina ve Tümü: Nairobi'nin verisi değişince Genel bakış ve Gelir-gider bayt bayt aynı; brüt marj kartı yok, satırda bağ yok", async () => {
    const sonra = await turkiye();
    assert.equal(sonra.size, 6);
    for (const [k, html] of sonra) {
      assert.equal(html, once.get(k), `${k}: çizim değişti`);
      const yazi = metin(html);
      assert.match(yazi, /₺/, `${k}: Türk lirası`);
      assert.doesNotMatch(yazi, /\bKES\b|alış fiyatıyla|Maliyeti bilinmeyen/, `${k}: şilin ya da brüt marj kartı yok`);
    }
    const { loadModel } = await import("../src/server/data/dataset");
    for (const kapsam of ["tuzla", "marina", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, kapsam);
      const model = await loadModel();
      assert.ok(model.ds.salesLines.length > 0, `${kapsam}: satış satırı var`);
      assert.ok(
        model.ds.salesLines.every((l) => !("perakendeBaglari" in l)),
        `${kapsam}: kafe satırında alan yok`,
      );
    }
  });
});
