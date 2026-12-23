// Yabancı şubenin aylık muhasebe dosyası (KP-50, PN11), gerçek Postgres'te, ucun kendisiyle (src/app/api/muhasebe/yabanci-aylik).
// Para altınının "verili" kurulumu (tests/helpers/para-altin-db.ts: Nairobi KES perakende, d1'de 777.777 KES'lik AsilPOS günü)
// üstüne Nairobi'nin ayı kurulur: d1'e kasanın vergi dökümü ve M-Pesa'lı ödemeleri, d2'ye ikinci gün ve önceki gün iadesi
// (M-Pesa ve kart), önceki aya bir iade (bu dosyaya girmez: iade kendi ayında), stok çıkışları (uygulanmış, kasaya giden,
// deneme kipinde, iptal, ayın dışında). Beklenen:
// - dosyanın her gün satırı kasanın Z'siyle aynı (satış, nakit, kart, mobil para, Diğer'in kalanı, kod başına matrah ve vergi),
//   TOTAL'ler Z'lerin toplamı; iade iadenin gününde; stok çıkışında yalnız tamamlanmış ve deneme dışı belgeler;
// - ₺ ve TL hiçbir hücrede yok, Tuzla ve Marina'nın hiçbir rakamı yok;
// - uç: Türk lirası şubesi 409, Tümü / şubesiz / iki şube 400, bilinmeyen şube 404, bozuk ay 400, müdür 403;
// - Türkiye'nin muhasebe paketi (Tuzla, Marina, Tümü) Nairobi'nin verisi ve dosyası üretildikten sonra hücre hücre aynı.
//
// YABANCI_AYLIK_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yabanci-aylik-excel-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import ExcelJS from "exceljs";

import { ALL_BRANCHES } from "../src/lib/branches";
import { sumKurus } from "../src/lib/money";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { kitapDokumu } from "./helpers/para-altin";

const SERVER_URL = process.env.YABANCI_AYLIK_TEST_DATABASE_URL;
const DB_NAME = `laffogato_yabanci_aylik_${process.pid}`;
const B = KENYA.id;

/** d1'in kasa dökümü: Σ(matrah + KDV) = 777.777 */
const D1_VAT = [
  { rate: 16, code: "B", base: 603_448.28, vat: 96_551.72 },
  { rate: 0, code: "C", base: 77_777, vat: 0 },
];
/** d1'in ödemeleri: nakit 500.000, kart 177.777, Diğer 100.000'in 80.000'i M-Pesa */
const D1_PAY = [
  { name: "Cash", zField: "cash", channel: null, count: 40, amount: 500_000, kind: "nakit" },
  { name: "Card", zField: "card", channel: null, count: 20, amount: 177_777, kind: "kart" },
  { name: "M-Pesa", zField: "other", channel: null, count: 15, amount: 80_000, kind: "mobil" },
  { name: "Voucher", zField: "other", channel: null, count: 2, amount: 20_000, kind: "diger" },
];
/** d2: 58.000 KES, hepsi B %16; ödemeler nakit 18.000, M-Pesa 40.000 */
const D2_Z = { zNo: 778, receipts: 31, zTotal: 58_000, cash: 18_000, card: 0, mealCard: 0, online: 0, other: 40_000, offRevenue: 0, discounts: 1_200, openingCash: 5_000, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null, vat: [{ rate: 16, code: "B", base: 50_000, vat: 8_000 }] };
const D2_PAY = [
  { name: "Cash", zField: "cash", channel: null, count: 10, amount: 18_000, kind: "nakit" },
  { name: "M-Pesa", zField: "other", channel: null, count: 21, amount: 40_000, kind: "mobil" },
];
/** d2'nin önceki gün iadesi: 2 belge, 11.600 KES (M-Pesa 5.800, kart 5.800); B %16 matrah 10.000, KDV 1.600 */
const IADE = {
  count: 2,
  total: 11_600,
  cash: 0,
  payments: [
    { name: "M-Pesa", zField: "other", kind: "mobil", channel: null, count: 1, amount: 5_800 },
    { name: "Card", zField: "card", kind: "kart", channel: null, count: 1, amount: 5_800 },
  ],
  vat: [{ rate: 16, code: "B", base: 10_000, vat: 1_600 }],
  docs: [
    { no: "R-000001", at: "2026-11-23T10:15:00.000Z", originalDate: "2026-11-20", originalZNo: 770, reason: "kusurlu", late: false, total: 5_800, lines: [{ name: "Pillow", qty: 1, amount: 5_800, restock: false }] },
    { no: "R-000002", at: "2026-11-23T12:40:00.000Z", originalDate: "2026-11-21", originalZNo: 771, reason: "beden", late: false, total: 5_800, lines: [{ name: "Towel", qty: 2, amount: 5_800, restock: true }] },
  ],
};

const SPREADSHEET = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

describe("yabancı şubenin aylık muhasebe dosyası (PN11), veritabanında", { skip: !SERVER_URL && "YABANCI_AYLIK_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  const gecis = async (switchDay: string | null) => {
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, B, { switchDay }, "Aylık dosya testi"));
  };
  /** Türkiye'nin muhasebe paketi Nairobi'nin ayı kurulmadan önce */
  const paketOnce = new Map<string, string>();

  const paketler = async () => {
    const { packageFile } = await import("../src/server/muhasebe/paket");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const out = new Map<string, string>();
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    for (const kapsam of ["tuzla", "marina", ALL_BRANCHES]) {
      const f = await withBranchScope(kapsam, () => packageFile(o.ay, SIMDI, kapsam));
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(f.bytes.buffer as ArrayBuffer);
      out.set(kapsam, JSON.stringify({ ad: f.filename, kitap: kitapDokumu(wb) }));
    }
    return out;
  };

  const iste = async (q: string, kim = o.users.admin) => {
    await girisYap(o, kim, B);
    const { GET } = await import("../src/app/api/muhasebe/yabanci-aylik/route");
    return GET({ nextUrl: new URL(`http://panel.test/api/muhasebe/yabanci-aylik${q}`) } as never);
  };

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    for (const [k, v] of await paketler()) paketOnce.set(k, v);

    await gecis(`${o.seed.prevMonth}-01`);
    // Nairobi: ev ve yaşam mağazası, stok ve mobil para açık
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["stok", "mobilpara"] }).where(eq(s.branches.id, B));
    const gun = (d: string) => and(eq(s.posDayReports.date, d), eq(s.posDayReports.branchId, B));
    const [g1] = await o.db.select().from(s.posDayReports).where(gun(o.seed.d1));
    assert.ok(g1, "Nairobi'nin d1 AsilPOS günü var");
    await o.db
      .update(s.posDayReports)
      .set({ z: { ...(g1.z as object), cash: 500_000, card: 177_777, other: 100_000, vat: D1_VAT } as never, payments: D1_PAY as never })
      .where(gun(o.seed.d1));
    await o.db.insert(s.posDayReports).values({ date: o.seed.d2, branchId: B, z: D2_Z as never, payments: D2_PAY as never, ikram: [], iadeler: IADE as never, source: "asilpos" });
    // Önceki ayın son günü iadesi: kendi ayının dosyasında, bu dosyada yok
    await o.db.insert(s.posDayReports).values({ date: `${o.seed.prevMonth}-28`, branchId: B, z: { ...D2_Z, zNo: 700 } as never, payments: D2_PAY as never, ikram: [], iadeler: IADE as never, source: "asilpos" });

    // Stok çıkışları
    const [p1, p2] = await o.db
      .insert(s.perakendeUrunler)
      .values([
        { branchId: B, ad: "Pillow", sku: "PIL-1", barkod: "6001234", fiyat: 580_000 },
        { branchId: B, ad: "Towel", fiyat: 290_000 },
      ])
      .returning({ id: s.perakendeUrunler.id });
    const cikis = async (durum: string, an: string, egitim: boolean | null, satirlar: [number, number][], neden = "hasar") => {
      const [b] = await o.db
        .insert(s.magazaStokBelgeleri)
        .values({ branchId: B, tur: "cikis", durum, surum: 1, neden, egitim, onaylandiAt: new Date(an) })
        .returning({ id: s.magazaStokBelgeleri.id });
      await o.db.insert(s.magazaStokBelgeSatirlari).values(satirlar.map(([urunId, sayilan]) => ({ belgeId: b.id, urunId, sayilan })));
      return b.id;
    };
    const uygulanan = await cikis("uygulandi", `${o.ay}-10T10:00:00+03:00`, false, [
      [p1.id, 2],
      [p2.id, 3],
    ]);
    const kasaya = await cikis("onaylandi", `${o.ay}-24T23:30:00+03:00`, null, [[p2.id, 4]], "tedarikciye_iade");
    await cikis("uygulandi", `${o.ay}-11T10:00:00+03:00`, true, [[p1.id, 9]]); // deneme kipi
    await cikis("iptal", `${o.ay}-12T10:00:00+03:00`, null, [[p1.id, 8]]);
    await cikis("uygulandi", `${o.seed.prevMonth}-30T23:30:00+03:00`, false, [[p1.id, 7]]); // önceki ay (Türkiye saatiyle)
    stokBelgeleri.push(uygulanan, kasaya);
  });
  const stokBelgeleri: number[] = [];

  after(async () => {
    await o?.kapat();
  });

  test("Nairobi'nin dosyası: her gün satırı kasanın Z'si; TOTAL'ler Z'lerin toplamı; iade iadenin gününde; stok çıkışları", async () => {
    const res = await iste(`?sube=${B}&ay=${o.ay}`);
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal(res.headers.get("Content-Type"), SPREADSHEET);
    assert.equal(res.headers.get("Content-Disposition"), `attachment; filename="accounts-${o.ay}-${B}.xlsx"`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    assert.deepEqual(
      wb.worksheets.map((w) => w.name),
      ["Summary", "Daily sales", "Refunds", "Stock exits"],
    );

    // Kasanın Z'leri (veritabanından): dosyanın satırları bunlarla aynı
    const zler = await o.db.select().from(s.posDayReports).where(eq(s.posDayReports.branchId, B));
    const ay = zler.filter((g) => g.date.startsWith(o.ay)).sort((a, b) => a.date.localeCompare(b.date));
    assert.deepEqual(
      ay.map((g) => g.date),
      [o.seed.d2, o.seed.d1],
    );
    const gs = wb.getWorksheet("Daily sales")!;
    const kol = new Map<string, number>();
    gs.getRow(3).eachCell((c, i) => kol.set(String(c.value), i));
    const hucre = (r: number, k: string) => {
      assert.ok(kol.has(k), `sütun yok: ${k} (${[...kol.keys()].join(", ")})`);
      return gs.getRow(r).getCell(kol.get(k)!).value;
    };
    ay.forEach((g, i) => {
      const r = 4 + i;
      const z = g.z;
      const mobil = sumKurus(g.payments.filter((p) => p.kind === "mobil").map((p) => p.amount));
      assert.equal((hucre(r, "Date") as Date).toISOString().slice(0, 10), g.date);
      assert.equal(hucre(r, "Z no"), z.zNo);
      assert.equal(hucre(r, "Gross sales (VAT incl.)"), z.zTotal);
      assert.equal(hucre(r, "Cash"), z.cash);
      assert.equal(hucre(r, "Card"), z.card);
      assert.equal(hucre(r, "Mobile money (M-Pesa)"), mobil);
      assert.equal(hucre(r, "Other"), sumKurus([z.other, -mobil]));
      for (const v of z.vat ?? []) {
        const et = v.code === "C" ? "VAT C 0%" : `VAT ${v.code} ${v.rate}%`;
        assert.equal(hucre(r, `${et} taxable`), v.base, `${g.date} ${et}`);
        assert.equal(hucre(r, `${et} VAT`), v.vat, `${g.date} ${et}`);
      }
      assert.equal(hucre(r, "Taxable total"), sumKurus((z.vat ?? []).map((v) => v.base)));
      assert.equal(hucre(r, "VAT total"), sumKurus((z.vat ?? []).map((v) => v.vat)));
    });
    const top = 4 + ay.length;
    assert.equal(hucre(top, "Date"), "TOTAL");
    assert.equal(hucre(top, "Gross sales (VAT incl.)"), sumKurus(ay.map((g) => g.z.zTotal)));
    assert.equal(hucre(top, "Gross sales (VAT incl.)"), 835_777);
    assert.equal(hucre(top, "Cash"), 518_000);
    assert.equal(hucre(top, "Mobile money (M-Pesa)"), 120_000);
    assert.equal(hucre(top, "Other"), 20_000);
    assert.equal(hucre(top, "VAT B 16% taxable"), 653_448.28);
    assert.equal(hucre(top, "VAT B 16% VAT"), 104_551.72);
    assert.equal(hucre(top, "VAT C 0% taxable"), 77_777);
    assert.equal(gs.getColumn(kol.get("Gross sales (VAT incl.)")!).numFmt, '#,##0 "KES";[Red]-#,##0 "KES"');

    // İade: d2'nin satırında (önceki ayınki yok)
    const is = wb.getWorksheet("Refunds")!;
    const ik = new Map<string, number>();
    is.getRow(3).eachCell((c, i) => ik.set(String(c.value), i));
    assert.equal((is.getRow(4).getCell(1).value as Date).toISOString().slice(0, 10), o.seed.d2);
    assert.equal(is.getRow(4).getCell(ik.get("Refund total (VAT incl.)")!).value, 11_600);
    assert.equal(is.getRow(4).getCell(ik.get("Mobile money (M-Pesa)")!).value, 5_800);
    assert.equal(is.getRow(4).getCell(ik.get("Card")!).value, 5_800);
    assert.equal(is.getRow(4).getCell(ik.get("VAT B 16% taxable")!).value, 10_000);
    assert.equal(is.getRow(5).getCell(1).value, "TOTAL");
    assert.equal(is.getRow(5).getCell(ik.get("Refund total (VAT incl.)")!).value, 11_600);

    // Özet: net satış = 835.777 − 11.600
    const ozet: string[] = [];
    wb.getWorksheet("Summary")!.eachRow((r) => ozet.push(r.values && Array.isArray(r.values) ? r.values.slice(1).map((v) => String(v ?? "")).join(" | ") : ""));
    const satir = (bas: string) => ozet.find((l) => l.startsWith(bas)) ?? "";
    assert.match(satir("Net sales (VAT incl.)"), /^Net sales \(VAT incl\.\) \| 824177 \|/);
    assert.match(satir("VAT B 16%"), /^VAT B 16% \| 653448\.28 \| 104551\.72 \| 10000 \| 1600 \| 643448\.28 \| 102951\.72$/);
    assert.match(satir("Days with a Z report"), /^Days with a Z report \| 2( \||$)/);

    // Stok çıkışları: uygulanan (2 satır) ve kasaya giden; deneme, iptal ve önceki ay yok
    const ss: string[] = [];
    wb.getWorksheet("Stock exits")!.eachRow((r, ri) => {
      if (ri >= 4) ss.push((r.values as unknown[]).slice(1).map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? ""))).join(" | "));
    });
    assert.deepEqual(ss.slice(0, 4), [
      `${o.ay}-10 | ${stokBelgeleri[0]} | Damaged | Pillow | PIL-1 | 6001234 | 2 | Applied at the till`,
      `${o.ay}-10 | ${stokBelgeleri[0]} | Damaged | Towel |  |  | 3 | Applied at the till`,
      `${o.ay}-24 | ${stokBelgeleri[1]} | Returned to supplier | Towel |  |  | 4 | Completed, going to the till`,
      "TOTAL |  |  |  |  |  | 9",
    ]);

    // Hiçbir hücrede Türk lirası ya da Türkiye şubesi yok
    const hepsi = JSON.stringify(kitapDokumu(wb));
    assert.doesNotMatch(hepsi, /₺|\bTL\b|Tuzla|Marina/);
  });

  test("uç: Türk lirası şubesi 409; Tümü, şubesiz ve iki şube 400; bilinmeyen şube 404; bozuk ay 400; müdür 403", async () => {
    const tuzla = await iste(`?sube=tuzla&ay=${o.ay}`);
    assert.equal(tuzla.status, 409);
    assert.match(await tuzla.text(), /^Tuzla Türk lirasıyla çalışıyor: aylık muhasebe dosyası para birimi Türk lirası olmayan şube içindir/);
    assert.equal(tuzla.headers.get("Content-Disposition"), null, "dosya yok");
    for (const q of [`?ay=${o.ay}`, `?sube=${ALL_BRANCHES}&ay=${o.ay}`, `?sube=${B}&sube=tuzla&ay=${o.ay}`, `?sube=${B}&sube=${B}`, "?sube="]) {
      const r = await iste(q);
      assert.equal(r.status, 400, q);
      assert.match(await r.text(), /tek şube içindir/, q);
    }
    assert.equal((await iste(`?sube=yok-boyle&ay=${o.ay}`)).status, 404);
    assert.equal((await iste(`?sube=${B}&ay=2026-13`)).status, 400);
    const mudur = await iste(`?sube=${B}&ay=${o.ay}`, o.users.tuzlaManager);
    assert.equal(mudur.status, 403);
    // Ay verilmezse geçen ay (iş gününe göre): önceki ayın 28'indeki gün ve iadesi kendi ayının dosyasında
    const gecen = await iste(`?sube=${B}`);
    assert.equal(gecen.status, 200);
    assert.equal(gecen.headers.get("Content-Disposition"), `attachment; filename="accounts-${o.seed.prevMonth}-${B}.xlsx"`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await gecen.arrayBuffer());
    const metin = JSON.stringify(kitapDokumu(wb));
    assert.doesNotMatch(metin, /No Z reports from the till this month\.|No refunds of earlier sales this month\./);
    assert.equal(wb.getWorksheet("Refunds")!.getRow(4).getCell(3).value, 11_600, "önceki ayın iadesi kendi ayında");
    assert.equal(wb.getWorksheet("Daily sales")!.getRow(4).getCell(4).value, 58_000);
  });

  test("geçiş gününden önceki gün denemedir: satışı, vergisi ve iadesi dosyada yok, sayısı yazılı; geçiş günü boşken her gün öyle", async () => {
    const { loadYabanciAylik } = await import("../src/server/muhasebe/yabanci-aylik");
    const { yabanciAylikOzet } = await import("../src/lib/muhasebe/yabanci-aylik");
    const { listBranches } = await import("../src/server/branches");
    const sube = (await listBranches()).find((x) => x.id === B)!;
    const oku = async (switchDay: string | null) => {
      await gecis(switchDay);
      return loadYabanciAylik(sube, o.ay);
    };
    try {
      const tam = await oku(o.seed.d2);
      assert.deepEqual([tam.days.length, tam.iadeler.length, tam.deneme], [2, 1, undefined], "geçiş günü dahil");
      // d2, d1'den önceki gün
      const yari = await oku(o.seed.d1);
      assert.deepEqual([yari.days.map((g) => g.date), yari.iadeler, yari.deneme], [[o.seed.d1], [], { gun: 1, gecisGunu: o.seed.d1 }]);
      assert.equal(yabanciAylikOzet(yari).sales, 777_777);
      const bos = await oku(null);
      assert.deepEqual([bos.days, bos.iadeler, bos.mobileNames, bos.deneme], [[], [], [], { gun: 2, gecisGunu: null }]);
      const res = await iste(`?sube=${B}&ay=${o.ay}`);
      assert.equal(res.status, 200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await res.arrayBuffer());
      assert.match(JSON.stringify(kitapDokumu(wb)), /2 training day\(s\) are not in this file/);
    } finally {
      await gecis(`${o.seed.prevMonth}-01`);
    }
  });

  test("Türkiye'nin muhasebe paketi (Tuzla, Marina, Tümü) Nairobi'nin ayı ve dosyası üretildikten sonra hücre hücre aynı", async () => {
    const sonra = await paketler();
    assert.equal(sonra.size, 3);
    for (const [k, v] of sonra) {
      assert.equal(v, paketOnce.get(k), `${k}: muhasebe paketi değişti`);
      assert.doesNotMatch(v, /\bKES\b|Nairobi|M-Pesa/, `${k}: Nairobi'nin verisi yok`);
    }
  });
});
