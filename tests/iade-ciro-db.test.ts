// Önceki gün iadelerinin ciroya ve KDV'ye etkisi (PN05; docs/PARA-BICIMI.md › Önceki gün iadeleri), gerçek Postgres'te,
// ekranların sunucu çizimiyle. Para altınının "verili" kurulumu (tests/helpers/para-altin-db.ts: Nairobi KES perakende,
// işaretli 777.777 KES verisi) üstüne P11'in ikinci hâli kurulur (tests/yabanci-kdv-db.test.ts: Nairobi'nin geçiş günü
// ayın başı, d1'in AsilPOS günü KDV dökümlü, ay bilgisinin cirosu ve açık günü boş: ciro kasadan, d1 ve d2'nin raporları
// 777.777'şer). KDV hariç ciro iadesizken 1.351.722,69; kâr = o − aylık harcama 777.777 = 573.945,69.
// Sonra d1'in AsilPOS gününe önceki gün iadesi yazılır (2 belge, 11.600 KES; B %16: matrah 10.000, KDV 1.600). Gün
// raporludur: iade AsilPOS gününden raporun satırına geçer (cash-reports.ts tillRows). Beklenen:
// - POS cirosu (KDV dahil) değişmez: 1.555.554 (satışın cirosu);
// - Gelir-gider'de "Net ciro (KDV dahil – önceki gün iadeleri düşülmüş)" = 1.555.554 − 11.600 = 1.543.954;
// - KDV hariç ciro (Genel bakış'ın net satışı ve Gelir-gider'in satırı) = 1.351.722,69 − 10.000 = 1.341.722,69;
// - kâr = 1.341.722,69 − 777.777 = 563.945,69 (iki ekranda aynı); notlar iadenin cirodan düştüğünü söyler;
// - ₺ ya da TL yok; Tuzla ve "Tümü"nün Genel bakış ve Gelir-gider çizimi baştan sona bayt bayt aynı.
// Son olarak Türkiye'de de aynı kural (sahibin 16 Aralık yetkisiyle seçilen öneri): Marina'nın AsilPOS gününe iade yazılınca
// Marina'nın modelinde KDV hariç ciro iadenin matrahı kadar düşer, ciro (Z) aynı kalır.
//
// IADE_CIRO_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/iade-ciro-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { kurus } from "../src/lib/money";
import { IADE_CIRO_NOTU } from "../src/lib/yabanci-rapor";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.IADE_CIRO_TEST_DATABASE_URL;
const DB_NAME = `laffogato_iade_ciro_${process.pid}`;

/** d1'in kasa dökümü (tests/yabanci-kdv-db.test.ts ile aynı); Σ(matrah + KDV) = 777.777 */
const DOKUM = [
  { rate: 16, code: "B", base: 603_448.28, vat: 96_551.72 },
  { rate: 0, code: "C", base: 77_777, vat: 0 },
];

/** Nairobi'nin önceki gün iadesi: 2 belge, kartla 11.600 KES; B %16 matrah 10.000, KDV 1.600 */
const IADE = {
  count: 2,
  total: 11_600,
  cash: 0,
  payments: [{ name: "Card", zField: "card", kind: "kart", channel: null, count: 2, amount: 11_600 }],
  vat: [{ rate: 16, code: "B", base: 10_000, vat: 1_600 }],
  docs: [
    { no: "R-000001", at: "2026-11-24T10:15:00.000Z", originalDate: "2026-11-20", originalZNo: 770, reason: "kusurlu", late: false, total: 5_800, lines: [{ name: "Pillow", qty: 1, amount: 5_800, restock: false }] },
    { no: "R-000002", at: "2026-11-24T12:40:00.000Z", originalDate: "2026-11-21", originalZNo: 771, reason: "beden", late: false, total: 5_800, lines: [{ name: "Towel", qty: 2, amount: 5_800, restock: true }] },
  ],
};

/** Marina'nın iadesi: kasanın fikstürü (3 belge, 250 ₺; %10 ve %20 dökümlü) */
const MARINA_IADE = (JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/asilpos-gun-iade.json"), "utf8")) as { iadeler: unknown }).iadeler;

/** Etiketten sonraki ilk şilin tutarı */
const sonrakiTutar = (yazi: string, etiket: string): string | null => {
  const i = yazi.indexOf(etiket);
  if (i < 0) return null;
  return /(-?[\d.]+)\s+KES/.exec(yazi.slice(i + etiket.length))?.[1] ?? null;
};

describe("önceki gün iadelerinin ciroya ve KDV'ye etkisi (PN05), veritabanında", { skip: !SERVER_URL && "IADE_CIRO_TEST_DATABASE_URL yok" }, () => {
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

  const sayfa = async (ad: keyof typeof sayfalar, sp: Record<string, string> = {}) => {
    const dis = sayfalar[ad]({ searchParams: Promise.resolve(sp) }) as ReactElement<{ children: ReactNode }>;
    return ciz(dis.props.children);
  };
  const yil = () => ({ yil: o.ay.slice(0, 4) });
  const turkiye = async () => {
    const out = new Map<string, string>();
    for (const kapsam of ["tuzla", ALL_BRANCHES]) {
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
  const gun = (b: string) => and(eq(s.posDayReports.date, o.seed.d1), eq(s.posDayReports.branchId, b));

  test("iadesiz: P11'in kasadan cirosu; net ciro satırı ve iade cümlesi yok", async () => {
    for (const [k, v] of await turkiye()) once.set(k, v);
    const b = KENYA.id;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: `${o.ay}-01` }, "PN05 testi"));
    const [g] = await o.db.select().from(s.posDayReports).where(gun(b));
    await o.db
      .update(s.posDayReports)
      .set({ z: { ...(g.z as object), vat: DOKUM } as never })
      .where(gun(b));
    await o.db.update(s.months).set({ posRevenue: null, openDays: null }).where(and(eq(s.months.month, o.ay), eq(s.months.branchId, b)));

    const { genel, gg } = await nairobi();
    assert.equal(sonrakiTutar(genel, "POS cirosu (KDV dahil)"), "1.555.554");
    assert.equal(sonrakiTutar(genel, "Net satış (KDV hariç)"), "1.351.723");
    assert.equal(sonrakiTutar(gg, "Aylık ciro (KDV hariç)"), "1.351.723");
    assert.equal(sonrakiTutar(gg, "Kâr / zarar (kayıtlı giderlerle)"), "573.946");
    assert.doesNotMatch(`${genel} ${gg}`, /önceki gün iade|Net ciro/i);
  });

  test("iadeli: POS cirosu aynı; net ciro Z − iade; KDV hariç ciro ve kâr iadenin matrahı kadar düşük; iki ekran aynı sayı", async () => {
    await o.db.update(s.posDayReports).set({ iadeler: IADE as never }).where(gun(KENYA.id));

    const { genel, gg } = await nairobi();
    // Satışın cirosu (Z) değişmez
    assert.equal(sonrakiTutar(genel, "POS cirosu (KDV dahil)"), "1.555.554");
    assert.equal(sonrakiTutar(gg, "Aylık ciro (KDV dahil – POS)"), "1.555.554");
    // Net ciro (KDV dahil): 1.555.554 − 11.600
    assert.equal(sonrakiTutar(gg, "Net ciro (KDV dahil – önceki gün iadeleri düşülmüş)"), "1.543.954");
    assert.match(genel, /1\.543\.954\s+KES\s+KDV dahil, iade düşülmüş/, "net satış kartının alt yazısı net ciro");
    // KDV hariç ciro: 1.351.722,69 − 10.000
    assert.equal(sonrakiTutar(genel, "Net satış (KDV hariç)"), "1.341.723");
    assert.equal(sonrakiTutar(gg, "Aylık ciro (KDV hariç)"), "1.341.723");
    // Kâr: 1.341.722,69 − 777.777
    assert.equal(sonrakiTutar(genel, "Kâr / zarar (kayıtlı giderlerle)"), "563.946");
    assert.equal(sonrakiTutar(gg, "Kâr / zarar (kayıtlı giderlerle)"), "563.946");
    // Notlar iadenin cirodan düştüğünü söyler
    assert.ok(genel.includes(IADE_CIRO_NOTU), "Genel bakış notu");
    assert.ok(gg.includes(IADE_CIRO_NOTU), "Gelir-gider notu");

    // Model: ayın iadesi ve KDV'si (iadenin KDV'si düşülmüş)
    const { loadModel } = await import("../src/server/data/dataset");
    const model = await loadModel({ scope: KENYA.id });
    const pm = model.pnlMonth(o.ay);
    assert.deepEqual(pm.iade, { count: 2, total: 11_600, base: 10_000, vat: 1_600 });
    assert.equal(pm.revenue, 1_555_554);
    assert.equal(pm.revenueNet, 1_341_722.69);
    assert.equal(model.posNet(o.ay)?.vat, kurus(1_555_554 - 11_600 - 1_341_722.69));
  });

  test("Tuzla ve Tümü: Nairobi'nin iadesi yazılınca Genel bakış ve Gelir-gider bayt bayt aynı", async () => {
    const sonra = await turkiye();
    assert.equal(sonra.size, 4);
    for (const [k, html] of sonra) {
      assert.equal(html, once.get(k), `${k}: çizim değişti`);
      assert.doesNotMatch(metin(html), /\bKES\b|önceki gün iadeleri düşülmüş/, `${k}: şilin ya da Nairobi'nin iadesi yok`);
    }
  });

  test("Türkiye şubesinde de aynı kural: Marina'nın iadesi KDV hariç cirodan matrahıyla düşer, ciro (Z) aynı; elle ciroda düşmez", async () => {
    const { loadModel } = await import("../src/server/data/dataset");
    const [g] = await o.db.select().from(s.posDayReports).where(gun("marina"));
    assert.ok(g, "Marina'nın d1 AsilPOS günü var");
    const ayi = and(eq(s.months.month, o.ay), eq(s.months.branchId, "marina"));
    const [ay] = await o.db.select().from(s.months).where(ayi);
    // Kurulumda Marina'nın ay bilgisinin cirosu elle yazılı: iade düşülmez (elle yazılan geçerlidir)
    await o.db.update(s.posDayReports).set({ iadeler: MARINA_IADE as never }).where(gun("marina"));
    if (ay?.posRevenue !== null && ay?.posRevenue !== undefined) {
      const elle = (await loadModel({ scope: "marina" })).pnlMonth(o.ay);
      assert.equal("iade" in elle, false, "elle ciroda iade düşülmez");
    }
    await o.db.update(s.posDayReports).set({ iadeler: null }).where(gun("marina"));
    // Ciro kasadan (ay bilgisinin cirosu ve açık günü boş): önce iadesiz, sonra iadeli
    if (ay) await o.db.update(s.months).set({ posRevenue: null, openDays: null }).where(ayi);
    const oncesi = (await loadModel({ scope: "marina" })).pnlMonth(o.ay);
    assert.equal("iade" in oncesi, false, "iadesiz ayda alan yok");
    assert.ok(oncesi.revenue !== null && oncesi.revenueNet !== null, "Marina'nın ayı kasadan");
    await o.db.update(s.posDayReports).set({ iadeler: MARINA_IADE as never }).where(gun("marina"));
    try {
      const model = await loadModel({ scope: "marina" });
      const pm = model.pnlMonth(o.ay);
      // Matrah 102,09 + 114,75 = 216,84; KDV 10,21 + 22,95 = 33,16
      assert.deepEqual(pm.iade, { count: 3, total: 250, base: 216.84, vat: 33.16 });
      assert.equal(pm.revenue, oncesi.revenue, "AYLIK CİRO (KDV dahil – POS) satışın cirosu");
      assert.equal(pm.revenueNet, kurus(oncesi.revenueNet! - 216.84));
      assert.ok(model.pnlRowDefs([o.ay]).some((d) => d.key === "revenue:iade"), "Gelir-gider'de net ciro satırı");
    } finally {
      await o.db.update(s.posDayReports).set({ iadeler: null }).where(gun("marina"));
      if (ay) await o.db.update(s.months).set({ posRevenue: ay.posRevenue, openDays: ay.openDays }).where(ayi);
    }
    // İade silinince Marina'nın ayı yine iadesiz
    assert.equal("iade" in (await loadModel({ scope: "marina" })).pnlMonth(o.ay), false);
  });
});
