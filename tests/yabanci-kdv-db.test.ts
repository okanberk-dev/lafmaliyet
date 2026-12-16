// Kenya şubesinin KDV hariç cirosu ve kayıtlı giderlerle kârı (P11; docs/PARA-BICIMI.md › P11, src/lib/yabanci-rapor.ts),
// gerçek Postgres'te, ekranların sunucu çizimiyle. Para altınının kurulumu ("verili": Nairobi KES perakende, işaretli
// 777.777 KES verisi; tests/helpers/para-altin-db.ts) iki hâlde okunur:
// 1. Fikstür olduğu gibi: Nairobi'nin cirosu ay bilgisinden (elle 777.777): KDV hariç ciro ayın tamamı ÷ 1,16 =
//    670.497,41; kâr = 670.497,41 − aylık harcama 777.777 = −107.279,59.
// 2. Kasanın gün dökümü: Nairobi'nin AsilPOS geçiş günü ayın başı, d1'in AsilPOS günü KDV dökümlü (B %16: 700.000 KDV dahil
//    → matrah 603.448,28, KDV 96.551,72; C %0: 77.777), ay bilgisinin cirosu ve açık günü boşaltılır (ciro kasadan: d1 ve d2,
//    ikisi de 777.777), günlük 2.000 KES'lik bir sabit gider eklenir. KDV hariç ciro = d1 dökümden 681.225,28 + d2 oranla
//    777.777 ÷ 1,16 = 670.497,41 → 1.351.722,69 (ayın toplamından 1.341.003,45 olurdu); sabit gider 2.000 × 2 açık gün =
//    4.000; kâr = 1.351.722,69 − 777.777 − 4.000 = 569.945,69.
// Her iki hâlde Genel bakış'ın kartı ve Gelir-gider'in satırı aynı sayıyı şilinle yazar, "₺" ya da " TL" yazmaz. Tuzla ve
// "Tümü"nün Genel bakış ve Gelir-gider çizimi Nairobi'nin verisi değişince bayt bayt aynı kalır (ana daldan farkı yok:
// P10b'nin karşılaştırma betiği).
//
// YABANCI_KDV_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yabanci-kdv-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, KENYA_TUTAR, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.YABANCI_KDV_TEST_DATABASE_URL;
const DB_NAME = `laffogato_yabanci_kdv_${process.pid}`;

/** d1'in kasa dökümü: Kenya biçimi (oran ve kod başına satır; KDV iki ondalık); Σ(matrah + KDV) = 777.777 */
const DOKUM = [
  { rate: 16, code: "B", base: 603_448.28, vat: 96_551.72 },
  { rate: 0, code: "C", base: 77_777, vat: 0 },
];

/** Tutarın şilin yazısı (kuruşsuz; binlik nokta); \s NBSP'yi de tutar */
const kes = (yazi: string) => new RegExp(`(?<![\\d.])${yazi.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+KES`);
/** Etiketten sonraki ilk şilin tutarı */
const sonrakiTutar = (yazi: string, etiket: string): string | null => {
  const i = yazi.indexOf(etiket);
  if (i < 0) return null;
  return /(-?[\d.]+)\s+KES/.exec(yazi.slice(i + etiket.length))?.[1] ?? null;
};

describe("Kenya şubesinin KDV hariç cirosu ve kayıtlı giderlerle kârı (P11), veritabanında", { skip: !SERVER_URL && "YABANCI_KDV_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
  const sayfalar: Record<"genel" | "gelirGider", Sayfa> = {} as never;
  /** Tuzla ve Tümü'nün çizimi Nairobi'nin verisi değişmeden önce */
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

  /** Sayfanın sunucu çizimi: Suspense'in içindeki içerik (yükleniyor görünümü değil) */
  const sayfa = async (ad: keyof typeof sayfalar, sp: Record<string, string> = {}) => {
    const dis = sayfalar[ad]({ searchParams: Promise.resolve(sp) }) as ReactElement<{ children: ReactNode }>;
    return ciz(dis.props.children);
  };
  const yil = () => ({ yil: o.ay.slice(0, 4) });
  /** Tuzla ve Tümü'nün iki ekranı */
  const turkiye = async () => {
    const out = new Map<string, string>();
    for (const kapsam of ["tuzla", ALL_BRANCHES]) {
      await girisYap(o, o.users.admin, kapsam);
      out.set(`${kapsam} genel`, await sayfa("genel"));
      out.set(`${kapsam} gelir-gider`, await sayfa("gelirGider", yil()));
    }
    return out;
  };
  /** Nairobi'nin iki ekranının metni; şilin dışı para işareti yok */
  const nairobi = async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const genel = metin(await sayfa("genel"));
    const gg = metin(await sayfa("gelirGider", yil()));
    for (const [ad, yazi] of [["Genel bakış", genel], ["Gelir-gider", gg]] as const) assert.doesNotMatch(yazi, /₺|\bTL\b/, `${ad}: Türk lirası işareti yok`);
    return { genel, gg };
  };

  test("ay bilgisinden ciro: KDV hariç ciro ayın tamamı ÷ 1,16; kâr = KDV hariç ciro − aylık harcama; iki ekran aynı sayı", async () => {
    for (const [k, v] of await turkiye()) once.set(k, v);
    const { genel, gg } = await nairobi();
    assert.equal(KENYA_TUTAR, 777_777);
    // Genel bakış: POS cirosu (KDV dahil) 777.777, Net satış (KDV hariç) 670.497, kâr −107.280
    assert.match(genel, /Kenya şubesinde kâr kayıtlı giderlerle hesaplanır/);
    assert.equal(sonrakiTutar(genel, "Net satış (KDV hariç)"), "670.497");
    assert.equal(sonrakiTutar(genel, "Kâr / zarar (kayıtlı giderlerle)"), "-107.280");
    assert.match(genel, /777\.777\s+KES\s+KDV dahil/, "net satış kartının alt yazısı KDV dahil ciro");
    // Gelir-gider: KDV hariç ciro satırı ve kâr satırı aynı sayılar
    assert.equal(sonrakiTutar(gg, "Aylık ciro (KDV hariç)"), "670.497");
    assert.equal(sonrakiTutar(gg, "Kâr / zarar (kayıtlı giderlerle)"), "-107.280");
    assert.match(gg, /Mal stoğunun değişimi ve bordro dahil değil/);
    // Türkiye'nin oranıyla (Ayarlar %10) olsaydı 707.070; yazılmaz
    assert.doesNotMatch(`${genel} ${gg}`, kes("707.070"));
  });

  test("kasanın gün dökümü: dökümlü gün matrahı dökümden, dökümsüz gün ÷ 1,16, ay günlerin toplamı; sabit gider kâra girer", async () => {
    const b = KENYA.id;
    // Nairobi'nin kasası AsilPOS'a ayın başında geçmiş; d1'in AsilPOS günü Kenya biçiminde KDV dökümlü
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: `${o.ay}-01` }, "P11 testi"));
    const [gun] = await o.db.select().from(s.posDayReports).where(and(eq(s.posDayReports.date, o.seed.d1), eq(s.posDayReports.branchId, b)));
    await o.db
      .update(s.posDayReports)
      .set({ z: { ...(gun.z as object), vat: DOKUM } as never })
      .where(and(eq(s.posDayReports.date, o.seed.d1), eq(s.posDayReports.branchId, b)));
    // Ay bilgisinin cirosu ve açık günü boş: ikisi de kasadan (d1 ve d2)
    await o.db.update(s.months).set({ posRevenue: null, openDays: null }).where(and(eq(s.months.month, o.ay), eq(s.months.branchId, b)));
    // Şubenin günlük sabit gideri: açık gün başına 2.000 KES
    await o.db.insert(s.fixedExpenses).values({ name: "Nairobi güvenlik", section: "genel", period: "gunluk", amount: 2_000, branchId: b });

    const { genel, gg } = await nairobi();
    // POS cirosu iki günün toplamı (KDV dahil)
    assert.equal(sonrakiTutar(genel, "POS cirosu (KDV dahil)"), "1.555.554");
    // Net satış: 603.448,28 + 77.777 + 670.497,41 = 1.351.722,69 (ayın toplamından 1.341.003,45 olurdu)
    assert.equal(sonrakiTutar(genel, "Net satış (KDV hariç)"), "1.351.723");
    assert.equal(sonrakiTutar(gg, "Aylık ciro (KDV hariç)"), "1.351.723");
    assert.doesNotMatch(`${genel} ${gg}`, kes("1.341.003"));
    // Sabit gider Gelir-gider'de kendi satırı: 2.000 × 2 açık gün
    assert.equal(sonrakiTutar(gg, "Nairobi güvenlik"), "4.000");
    // Kâr: 1.351.722,69 − 777.777 − 4.000 = 569.945,69; iki ekran aynı
    assert.equal(sonrakiTutar(genel, "Kâr / zarar (kayıtlı giderlerle)"), "569.946");
    assert.equal(sonrakiTutar(gg, "Kâr / zarar (kayıtlı giderlerle)"), "569.946");
  });

  test("Tuzla ve Tümü: Nairobi'nin verisi değişince Genel bakış ve Gelir-gider bayt bayt aynı; Türk lirasıyla, şilin yok", async () => {
    const sonra = await turkiye();
    assert.equal(sonra.size, 4);
    for (const [k, html] of sonra) {
      assert.equal(html, once.get(k), `${k}: çizim değişti`);
      const yazi = metin(html);
      assert.match(yazi, /₺/, `${k}: Türk lirası`);
      assert.doesNotMatch(yazi, /\bKES\b|kayıtlı giderlerle/, `${k}: şilin ya da yabancı şubenin kârı yok`);
    }
  });
});
