// Kenya'nın kabul edilen günü ve para sızıntısı taraması (P12; docs/PARA-BICIMI.md › P12, docs/ASILPOS.md › Para birimi),
// gerçek Postgres'te. Para altınının "verili" kurulumuna (tests/helpers/para-altin-db.ts: Nairobi KES perakende, işaretli
// 777.777 KES verisi) Nairobi'nin AsilPOS geçiş günü (ayın başı), mobil parası (ev ve yaşam, `mobilpara`) ve anahtarı yazılır;
// d1'in elle girilmiş kasa raporu silinir ve kasanın gerçek imzalı KES günü alınır (receivePosDay; Z 777.777, nakit, kart ve
// M-Pesa, B %16 ve C %0 kodlu KDV, ikram, iptal, kasa hareketleri, şirket kartı harcaması, önceki gün iadeleri), sonra gün
// sonu işi koşar (runAsilposDayEnd: otomatik kasa raporu ve gün sonu e-postası). Denetimler:
// 1. Türkiye'nin çıktısı aynı: Kenya denetimi (tests/helpers/para-altin-kenya.ts) aynı beklentiyle ve aynı fikstürlerle
//    koşar (altınlar yeniden üretilmez): Tuzla, Marina ve "Tümü" Türkiye altınıyla bayt bayt aynı.
// 2. Kabul edilen günün yazdıkları: kasa raporunun notu ve "neye çıktı"sı, günün eksikleri, işlem geçmişi, gün sonu e-postası
//    "₺" ya da " TL" yazmaz; e-postada Pavo ve yazarkasa boşluğu yok; mobil para AsilPOS'un mobil ödemelerinin toplamı;
//    tutarlar şilinle ("777.777 KES").
// 3. Nairobi seçiliyken kataloğun seçiciye bağlı her çıktısı (kapsamdaCalistir; zil, asistan, MCP dahil) ve ekranlar (Kasa
//    raporu, Satışlar, Genel bakış, Gelir-gider; sunucu çizimi) "₺" ya da " TL" yazmaz. Tuzla ya da Marina'yı adıyla soran
//    alt çıktı (önizlemenin "…Tuzla" kartı) taranmaz: o şubenin parasıyla yazar. Ham sunucu verisinde kullanıcıya ulaşmayan
//    iki bilinen metin gerekçeli izin listesinde (IZINLI; kullanılmayan girdi testi düşürür). Kasa raporu Nairobi seçiliyken
//    şube sormadan Nairobi'nin kasasıyla açılır (gün sonu e-postasının bağlantısı).
// 4. Satışlar'da AsilPOS'un ay satırları salt okunur (Düzenle ve Sil yok, "AsilPOS · N gün").
// 5. Ayarlar › AsilPOS kartı: "Tümü"de Nairobi'nin Z tutarı yok; Nairobi seçiliyken bağlanmayan adlar yerine tek satır.
// 5b. Sesli asistanın PN08'de açılan dört aracı (gelir_gider, kacak_kayip, zayi, hatirlaticilar; kataloğun dışında, kendi
//     okuyucularıyla): Nairobi seçiliyken ve "Tümü"den adıyla, ham çıktıda ve kapının süzdüğü sesli veride "₺" ya da " TL"
//     yok (izin listesi yok). Katalog değişmez: Türkiye altını yeniden üretilmez.
// 6. Genellik bekçisi (veritabanısız, her koşuda): günü kabul edilen, ana para birimi olmayan her para biriminin burada
//    fikstürü olmalı; fikstürsüz yeni birim testi düşürür.
//
// PARA_SIZINTI_GUN_TEST_DATABASE_URL verilmezse veritabanı kısmı atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/para-sizinti-gun-db.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { and, eq, inArray } from "drizzle-orm";
import type { ReactElement } from "react";

import { GUN_KABUL_PARA_BIRIMLERI } from "../src/lib/asilpos/day";
import { GAP_TEXT, MISSING_LABEL } from "../src/lib/asilpos/gun-sonu";
import { ALL_BRANCHES } from "../src/lib/branches";
import { magazaSatisMetinleri } from "../src/lib/perakende/satislar-metin";
import { ANA_PARA_BIRIMI, ULKELER, type ParaBirimi, type Ulke } from "../src/lib/sube-tipi";
import * as s from "../src/server/db/schema";

import { girisYap, kapsamdaCalistir, KENYA, KENYA_IZ, KENYA_TUTAR, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { kenyaDenetle } from "./helpers/para-altin-kenya";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.PARA_SIZINTI_GUN_TEST_DATABASE_URL;
const DB_NAME = `laffogato_para_sizinti_gun_${process.pid}`;
// Uydurma anahtar; gerçek değil
const KEY = "nairobi-kasasi-uydurma-anahtar-0123456789-abcde";
const GUN = new URL("https://ladmin.ornek.invalid/api/pos/gun");
/** Türk lirası izi: sembol, kısaltma, adı ya da kodu (inceleme, 16 Aralık 2026: "lira" ve "TRY" de aranır) */
const TL_IZI = /₺|\bTL\b|\b[Ll]ira\b|\bTRY\b/;
/**
 * Türkiye cihazlarının boşluğu ya da bölümü: eksiklerin kısa adları, boşlukların tam metinleri, "Cihazlar ve fotoğraf"
 * bölümü. Yabancı şubede gelmeyen Pavo ve yazarkasa bunların hiçbirini yazdırmaz. KDV dökümünün "Yazarkasa ve KDV" başlığı
 * boşluk değildir (ÖKC'siz şubede başlığın adı P12'nin bilerek kalanı: docs/PARA-BICIMI.md › Kasanın günü)
 */
const kacis = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CIHAZ_BOSLUGU = new RegExp(
  [...Object.values(GAP_TEXT), MISSING_LABEL.bankPos, MISSING_LABEL.okc, MISSING_LABEL.okcZNo, MISSING_LABEL.photo, "Cihazlar ve fotoğraf", "Banka POS", "Pavo"].map(kacis).join("|"),
);
/** AsilPOS'un mobil para ödemeleri (M-Pesa): raporun mobil parası */
const MOBIL = 77_777;

/**
 * Ana para birimi dışında günü kabul edilen her para biriminin sızıntı fikstürü (genellik bekçisi): ülke ve kurulumun şube
 * satırı. Yeni para birimi şube açılış kapısına (ve böylece gün kabulüne) girince buraya fikstürüyle eklenir
 */
const FIKSTURLER: Partial<Record<ParaBirimi, { ulke: Ulke; sube: { country: string; currency: string } }>> = {
  KES: { ulke: "KE", sube: KENYA },
};

test("genellik bekçisi: günü kabul edilen, ana para birimi olmayan her para biriminin para sızıntısı fikstürü var", () => {
  const yabanci = GUN_KABUL_PARA_BIRIMLERI.filter((b) => b !== ANA_PARA_BIRIMI);
  assert.ok(yabanci.length > 0, "kapı açık: en az bir yabancı para birimi");
  for (const b of yabanci) {
    const f = FIKSTURLER[b];
    assert.ok(f, `${b}: günü kabul ediliyor ama para sızıntısı fikstürü yok (FIKSTURLER)`);
    assert.equal(ULKELER[f.ulke].paraBirimi, b, `${b}: fikstürün ülkesinin parası`);
    assert.deepEqual([f.sube.country, f.sube.currency], [f.ulke, b], `${b}: kurulumun şube satırı`);
  }
});

/** Kasanın gövdesi: Nairobi, d1, KES; bütün tutarlar şilin (kesirsiz), KDV iki ondalık */
function kenyaGunu(date: string): Record<string, unknown> {
  const T = KENYA_TUTAR;
  return {
    version: 1,
    source: "asilpos",
    revision: 1,
    sube: KENYA.id,
    currency: "KES",
    date,
    z: {
      zNo: 777,
      receipts: 77,
      zTotal: T,
      cash: 500_000,
      card: 177_777,
      mealCard: 0,
      online: 0,
      other: 100_000,
      offRevenue: 1_500,
      discounts: 0,
      openingCash: 7_777,
      cashOut: 2_000,
      countedCash: 505_377,
      handedOver: 0,
      cashDiff: 0,
      cashIn: 0,
      expectedCash: 505_377,
      ikramTotal: 1_500,
      vat: [
        { rate: 16, code: "B", base: 603_448.28, vat: 96_551.72 },
        { rate: 0, code: "C", base: 77_777, vat: 0 },
      ],
      openedAt: `${date}T05:00:00.000Z`,
      closedAt: `${date}T18:00:00.000Z`,
    },
    lines: [
      { posName: "Sufuria 24cm", siteMenuId: null, slot: null, qty: 7, revenue: 700_000, gross: 700_000, isService: false, isAddon: false },
      { posName: "Jiko", siteMenuId: null, slot: null, qty: 1, revenue: 77_777, gross: 77_777, isService: false, isAddon: false },
    ],
    ikram: [{ posName: "Mug", siteMenuId: null, slot: null, qty: 1, menuValue: 1_500, reason: "Customer", kind: "ikram", personKind: null }],
    payments: [
      { name: "Cash", zField: "cash", channel: null, count: 50, amount: 500_000, kind: "nakit" },
      { name: "Card", zField: "card", channel: null, count: 20, amount: 177_777, kind: "kart" },
      { name: "M-Pesa", zField: "other", channel: null, count: 7, amount: MOBIL, kind: "mobil" },
      { name: "Bank transfer", zField: "other", channel: null, count: 1, amount: 22_223, kind: "havale" },
    ],
    iptal: [{ posName: "Jiko", siteMenuId: null, slot: null, qty: 1, listValue: 77_777, prepared: false, reason: "Changed mind", refund: false }],
    cashMoves: [{ id: "01M5WDWP40S3V9J8M2N4P6Q8K1", kind: "harcama", amount: 2_000, description: "Water", at: `${date}T09:00:00.000Z`, categoryId: null }],
    companyCardExpenses: [{ id: "01M5WDWP40S3V9J8M2N4P6Q8K2", amount: 3_000, description: "Fuel", at: `${date}T10:00:00.000Z`, categoryId: null }],
    iadeler: {
      count: 2,
      total: 1_000,
      cash: 400,
      payments: [
        { name: "Cash", zField: "cash", kind: "nakit", channel: null, count: 1, amount: 400 },
        { name: "Card", zField: "card", kind: "kart", channel: null, count: 1, amount: 600 },
      ],
      vat: [{ rate: 16, code: "B", base: 862.07, vat: 137.93 }],
      docs: [
        { no: "R-000001", at: `${date}T11:00:00.000Z`, originalDate: "2026-11-20", originalZNo: 773, reason: "kusurlu", late: false, total: 400, lines: [{ name: "Mug", qty: 2, amount: 400, restock: false }] },
        { no: "R-000002", at: `${date}T12:00:00.000Z`, originalDate: "2026-11-21", originalZNo: 774, reason: "beden", late: false, total: 600, lines: [{ name: "Sufuria 24cm", qty: 1, amount: 600, restock: true }] },
      ],
    },
    collections: [],
    shiftCounts: [],
    discountLines: [],
  };
}

/** Kabul edilen günün gün sonu işi (hazirla) ve yakalanan e-postaları */
const kabul: { sonuc?: unknown; epostalar: Ortam["giden"] } = { epostalar: [] };

/** Türk lirası izi bulunan yer: çıktının içindeki yol ve metin */
interface TlYeri {
  yol: string;
  metin: string;
}

/** Metindeki Türk lirası izlerinin yerleri (en çok 40); Tuzla ya da Marina'yı adıyla soran anahtarın altı taranmaz */
function tlYerleri(v: unknown, yol: string, out: TlYeri[] = []): TlYeri[] {
  if (out.length >= 40) return out;
  if (typeof v === "string") {
    if (TL_IZI.test(v)) out.push({ yol, metin: v });
  } else if (Array.isArray(v)) v.forEach((x, i) => tlYerleri(x, `${yol}.${i}`, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (!/tuzla|marina/i.test(k)) tlYerleri(x, `${yol} › ${k}`, out);
  return out;
}

const yerMetni = ({ yol, metin }: TlYeri) => {
  const m = TL_IZI.exec(metin);
  return `${yol}: …${m ? metin.slice(Math.max(0, m.index - 70), m.index + 30) : metin.slice(0, 100)}…`;
};

/**
 * İzin listesi: Nairobi seçiliyken okunan ham sunucu verisinde (ekran ya da yanıt değil) bilinen ve kullanıcıya ulaşmayan
 * Türk lirası metinleri. Her girdi gerekçeli ve dar (çıktı, yol ve metin); kullanılmayan girdi testi düşürür (bayat izin
 * kalmaz). Kullanıcıya ulaşan yollar (ekranlar, asistan, zil, MCP, e-posta) izinsiz taranır
 */
const IZINLI: readonly { yol: RegExp; metin: RegExp; gerekce: string }[] = [
  {
    yol: /^motor-gelir-gider › nairobi\.\d+ › hucreler\.\d+\.1 › info$/,
    metin: /^Bu ay( \(\d+ \/ \d+ gün\))?: çalışanların SGK/,
    gerekce:
      "Motorun personel hücresinin notu (src/lib/calc/engine.ts personnelExtraText): Türkiye bordrosu. Yabancı şubenin " +
      "Gelir-gider'i personel hücresini çizmez (P10b, P11); bu dosyanın ekran taraması Nairobi'nin Gelir-gider'ini tarar",
  },
  {
    yol: /^bugun › nairobi › facts › invoices › cashOuts › summary$/,
    metin: /₺/,
    gerekce:
      "Kasadan faturalı alımların özeti: Faturalar işletme geneli, Türk lirası; satır yabancı şubede acikIsler ile düşer " +
      "(src/server/data/today.ts). Bugün'ü çizen asistan (bugun_ozeti) ve zil aynı taramada temiz",
  },
];

kenyaDenetle(
  "verili",
  SERVER_URL,
  DB_NAME,
  {
    // Kenya denetimiyle aynı beklenti (tests/para-altin-kenya-verili-db.test.ts): kabul edilen gün "Tümü"ye karışmaz
    degisen: {},
    parasiz: {
      "asistan-araclari": [["hepsi", "vardiya {}", "subeler"]],
    },
  },
  {
    envAdi: "PARA_SIZINTI_GUN_TEST_DATABASE_URL",
    baslik: "para sızıntısı, Kenya'nın kabul edilen günü (P12)",
    hazirla: async (o) => {
      const { putBranchSetting } = await import("../src/server/branch-settings");
      const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
      const { forgetPosKeys } = await import("../src/server/asilpos/branch");
      const { signedHeaders } = await import("../src/lib/karaoke/signature");
      const { receivePosDay } = await import("../src/server/asilpos/ingest");
      const { runAsilposDayEnd } = await import("../src/server/asilpos/gun-sonu");
      // Nairobi: ev ve yaşam, mobil para açık; geçiş günü ayın başı, kasanın anahtarı
      await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["mobilpara"] }).where(eq(s.branches.id, KENYA.id));
      await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, KENYA.id, { secret: KEY, switchDay: `${o.ay}-01` }, "P12 testi"));
      forgetPosKeys();
      // d1'in elle girilmiş raporu yerine AsilPOS'un otomatik raporu yazılsın
      await o.db.delete(s.cashReports).where(and(eq(s.cashReports.date, o.seed.d1), eq(s.cashReports.branchId, KENYA.id)));
      const raw = JSON.stringify(kenyaGunu(o.seed.d1));
      const h = signedHeaders(KEY, "POST", GUN, raw, SIMDI.getTime());
      const r = await receivePosDay(o.db, { branchId: KENYA.id, secret: KEY, url: GUN, body: raw, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"] }, SIMDI);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const bas = o.giden.length;
      kabul.sonuc = await runAsilposDayEnd(o.db, o.seed.d1, KENYA.id, SIMDI, { noPavoWait: true });
      kabul.epostalar = o.giden.slice(bas);
    },
    ek: (ortam) => {
      test("kabul edilen gün: otomatik kasa raporu, gün sonu e-postası gitti", () => {
        const r = kabul.sonuc as { report: string; email: string };
        assert.equal(r.report, "written", JSON.stringify(r));
        assert.equal(r.email, "sent", JSON.stringify(r));
        assert.ok(kabul.epostalar.length >= 1, "e-posta yakalandı");
      });

      test("kasa raporu: not ve neye çıktı şilinle (₺ ve TL yok), mobil para mobil ödemelerin toplamı; eksik yok", async () => {
        const o = ortam();
        const [rep] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.date, o.seed.d1), eq(s.cashReports.branchId, KENYA.id)));
        assert.ok(rep, "otomatik rapor yazıldı");
        assert.equal(rep.submittedByName, "AsilPOS (otomatik)");
        assert.equal(rep.zTotal, KENYA_TUTAR);
        assert.equal(rep.mobileMoney, MOBIL);
        for (const t of [rep.note, rep.cashOutNote]) assert.doesNotMatch(String(t ?? ""), TL_IZI);
        assert.doesNotMatch(String(rep.note), CIHAZ_BOSLUGU, "Pavo ve yazarkasa boşluk değil");
        assert.doesNotMatch(String(rep.note), /Pavo|Yazarkasa/, "notta Türkiye cihazı hiç geçmez");
        const [st] = await o.db.select().from(s.asilposDayEnds).where(and(eq(s.asilposDayEnds.date, o.seed.d1), eq(s.asilposDayEnds.branchId, KENYA.id)));
        assert.deepEqual(st.missing, [], "Banka POS, yazarkasa ve fotoğraf eksik sayılmaz");
        assert.equal((st.autoValues as { mobileMoney?: number }).mobileMoney, MOBIL);
        const log = await o.db.select({ action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.branchId, KENYA.id));
        assert.ok(log.length > 0, "işlem geçmişi yazıldı");
        for (const l of log) assert.doesNotMatch(`${l.action} ${l.detail ?? ""}`, TL_IZI, l.action);
      });

      test("kart harcaması: işletme geneli (Türk lirası) gider Kenya harcamasının eşi sayılmaz; şubenin kendi elle kaydı sayılır", async () => {
        // İnceleme (16 Aralık 2026): eş adayları şubenin ve işletme geneli kayıtlardı; 1.500 KES'lik kart harcaması aynı gün
        // aynı kategorideki 1.500 ₺'lik işletme geneli giderin "elle girilmiş eşi" sayılıyordu
        const o = ortam();
        const { loadCardExpenseLines } = await import("../src/server/asilpos/card-expenses");
        const [kat] = await o.db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).limit(1);
        assert.ok(kat, "bir gider kategorisi var");
        const kimlik = "01M5WDWP40S3V9J8M2N4P6EESZ";
        const hareket = { id: kimlik, amount: 1_500, description: "Fuel", at: `${o.seed.d1}T10:00:00.000Z`, categoryId: kat.id };
        const yazilan = await o.db
          .insert(s.expenseEntries)
          .values([
            { branchId: KENYA.id, date: o.seed.d1, categoryId: kat.id, amount: 1_500, description: "Fuel", paymentMethod: "kart", asilposId: kimlik },
            { branchId: null, date: o.seed.d1, categoryId: kat.id, amount: 1_500, description: "İşletme geneli", paymentMethod: "kart" },
          ])
          .returning({ id: s.expenseEntries.id });
        const ids = yazilan.map((r) => r.id);
        try {
          const satirlar = await loadCardExpenseLines(o.db, o.seed.d1, KENYA.id, [hareket]);
          assert.deepEqual(satirlar.map((l) => [l.id, l.twin]), [[kimlik, false]], "işletme geneli lira kaydı eş değil");
          const [kendi] = await o.db.insert(s.expenseEntries).values({ branchId: KENYA.id, date: o.seed.d1, categoryId: kat.id, amount: 1_500, description: "Elle", paymentMethod: "kart" }).returning({ id: s.expenseEntries.id });
          ids.push(kendi.id);
          const ikinci = await loadCardExpenseLines(o.db, o.seed.d1, KENYA.id, [hareket]);
          assert.deepEqual(ikinci.map((l) => [l.id, l.twin]), [[kimlik, true]], "şubenin kendi elle kaydı eş");
        } finally {
          await o.db.delete(s.expenseEntries).where(inArray(s.expenseEntries.id, ids));
        }
      });

      test("gün sonu e-postası: şilinle (mağazanın dilinde 777,777 KES), ₺ ve TL yok; Pavo ve yazarkasa boşluğu yok", () => {
        for (const e of kabul.epostalar) {
          const t = `${e.subject}\n${e.text}\n${e.html}`;
          assert.doesNotMatch(t, TL_IZI, e.subject);
          assert.doesNotMatch(t, CIHAZ_BOSLUGU, e.subject);
        }
        const gunSonu = kabul.epostalar.find((e) => /Nairobi/.test(e.subject));
        assert.ok(gunSonu, "Nairobi'nin gün sonu e-postası");
        assert.match(gunSonu.text.replace(/[\u00a0\u202f]/g, " "), /777,777 KES/);
      });

      test("Nairobi seçiliyken kataloğun seçiciye bağlı çıktıları (zil, asistan, MCP dahil) ₺ ve TL yazmaz", async () => {
        const o = ortam();
        const cikti = await kapsamdaCalistir(o, KENYA.id);
        assert.ok(cikti.size > 10, "çıktılar okundu");
        const yerler = [...cikti].flatMap(([ad, v]) => tlYerleri(v, ad));
        const izinli = (y: TlYeri) => IZINLI.findIndex((i) => i.yol.test(y.yol) && i.metin.test(y.metin));
        assert.deepEqual(yerler.filter((y) => izinli(y) < 0).map(yerMetni), [], "Nairobi seçiliyken Türk lirası izi");
        const kullanilan = new Set(yerler.map(izinli));
        assert.deepEqual(IZINLI.filter((_, i) => !kullanilan.has(i)).map((i) => i.gerekce), [], "bayat izin (artık bulunmuyor: listeden çıkarın)");
      });

      test("Nairobi seçiliyken ekranlar (Kasa raporu d1, Satışlar, Genel bakış, Gelir-gider, Onaylar, Teslim defteri) ₺ ve TL yazmaz; Satışlar'ın AsilPOS satırı salt okunur", async () => {
        const o = ortam();
        istemciKancalari("/panel");
        type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
        const yukle = async (yol: string) => (await import(`../src/app/panel/${yol}`)).default as Sayfa;
        await girisYap(o, o.users.admin, KENYA.id);
        const ekranlar: [string, Sayfa, Record<string, string>][] = [
          ["Kasa raporu", await yukle("kasa/page"), { gun: o.seed.d1 }],
          ["Satışlar", await yukle("satislar/page"), { ay: o.ay }],
          ["Genel bakış", await yukle("page"), {}],
          ["Gelir-gider", await yukle("gelir-gider/page"), { yil: o.ay.slice(0, 4) }],
          ["Onaylar", await yukle("onaylar/page"), {}],
          ["Teslim defteri", await yukle("kasa/teslim/page"), { ay: o.seed.d1.slice(0, 7) }],
        ];
        const html = new Map<string, string>();
        for (const [ad, sayfa, sp] of ekranlar) {
          const h = await ciz(sayfa({ searchParams: Promise.resolve(sp) }) as ReactElement);
          html.set(ad, h);
          const yazi = metin(h);
          const m = TL_IZI.exec(yazi);
          assert.equal(m, null, `${ad}: …${m ? yazi.slice(Math.max(0, m.index - 80), m.index + 30) : ""}…`);
        }
        const satis = html.get("Satışlar")!;
        // Mağazanın Satışlar'ı şubenin dilinde (magaza-satislari.tsx): AsilPOS'un ay toplamı tabloda, satırda düğme yok
        const satisYazi = metin(satis).replace(/[\u00a0\u202f]/g, " ");
        assert.ok(satisYazi.includes(magazaSatisMetinleri("en").tabloAciklama), "AsilPOS'un ay satırları mağazanın tablosunda");
        assert.match(satisYazi, /Month total\s+8\s+777,777 KES/, "ay toplamı şilinle");
        assert.doesNotMatch(satis, /aria-label="(Düzenle|Sil|Edit|Delete)\b/, "AsilPOS satırında Düzenle ve Sil yok");
        const kasa = metin(html.get("Kasa raporu")!).replace(/[\u00a0\u202f]/g, " ");
        assert.doesNotMatch(kasa, /Hangi şubenin kasası\?/, "Nairobi seçiliyken şube sorulmaz: sayfa Nairobi'nin kasasıyla açılır");
        assert.match(kasa, /Toplam satış\s+777\.777 KES/, "Kasa raporu şilinle");
        assert.match(kasa, /Mobil para\s+77\.777 KES/, "mobil para AsilPOS'tan");
      });

      test("sesli asistanın dört aracı (gelir_gider, kacak_kayip, zayi, hatirlaticilar): Nairobi seçiliyken ve adıyla ₺ ve TL yazmaz", async () => {
        const o = ortam();
        const { ekOkuyucular } = await import("../src/server/asistan-ses/ek-okuyucular");
        const { ekAraclar } = await import("../src/server/asistan-ses/ek-araclar");
        const { CIKTI_EN_UZUN, sesParasi } = await import("../src/server/asistan-ses/kapi");
        const { sesVerisi } = await import("../src/server/asistan-ses/bicim");
        const { fitOutput } = await import("../src/lib/mcp/answers/common");
        const { withBranchScope } = await import("../src/server/branch-scope");
        const { listBranches } = await import("../src/server/branches");
        const k = { id: o.users.admin, name: "Yönetici", role: "admin", active: true, sessionVersion: 1, branchId: null, branchActive: null, sinirli: false } as const;
        const araclar = ekAraclar(ekOkuyucular(k, "yazili"));
        const yerler: TlYeri[] = [];
        let okunan = 0;
        for (const [kapsam, sube] of [
          [KENYA.id, undefined],
          [ALL_BRANCHES, KENYA.name],
        ] as const) {
          await girisYap(o, o.users.admin, kapsam);
          const branches = await listBranches();
          const ek = sube ? { sube } : {};
          for (const [arac, args] of [
            ["gelir_gider", { baslangic: o.ay, bitis: o.ay, ...ek }],
            ["kacak_kayip", { ay: o.ay, ...ek }],
            ["zayi", { baslangic: o.seed.d2, bitis: o.seed.d1, ...ek }],
            ["hatirlaticilar", ek],
          ] as const) {
            const t = araclar.find((x) => x.name === arac)!;
            const ham = await withBranchScope(kapsam, () => (t.run as (a: unknown, c: unknown) => Promise<unknown>)(t.inputSchema.parse(args), { base: "", now: SIMDI, sesKanali: true }));
            const ad = `${arac} (${sube ? `Tümü / ${sube}` : KENYA.name})`;
            assert.doesNotMatch(JSON.stringify(ham), /"kapali"/, `${ad}: Nairobi'de açık`);
            // Kapının yaptığı gibi: sığdırılmış ham çıktı, okunan şubenin para biriminde sesli veriye
            const veri = sesVerisi(JSON.parse(fitOutput(ham as Record<string, unknown>, CIKTI_EN_UZUN)), sesParasi(kapsam, sube, branches), arac);
            yerler.push(...tlYerleri(ham, `${ad} ham`), ...tlYerleri(veri, `${ad} ses`));
            okunan++;
          }
        }
        assert.equal(okunan, 8, "dört araç iki yoldan okundu");
        assert.deepEqual(yerler.map(yerMetni), [], "sesli asistanın araçlarında Türk lirası izi");
      });

      test("Ayarlar › AsilPOS kartı: Tümü'de Nairobi'nin Z tutarı yok; Nairobi seçiliyken bağlanmayan adlar yerine tek satır", async () => {
        const o = ortam();
        istemciKancalari("/panel/ayarlar");
        const { AsilposCard } = await import("../src/app/panel/ayarlar/asilpos-card");
        const { listBranches } = await import("../src/server/branches");
        await girisYap(o, o.users.admin, ALL_BRANCHES);
        const branches = await listBranches();
        const tumu = await ciz(await AsilposCard({ products: [], scope: ALL_BRANCHES, branches }));
        assert.doesNotMatch(metin(tumu), KENYA_IZ, "Tümü'de Nairobi'nin tutarı");
        assert.match(metin(tumu), /Nairobi/, "Nairobi'nin kasası bölüm olarak var");
        await girisYap(o, o.users.admin, KENYA.id);
        const ke = metin(await ciz(await AsilposCard({ products: [], scope: KENYA.id, branches })));
        assert.doesNotMatch(ke, TL_IZI);
        assert.doesNotMatch(ke, KENYA_IZ, "gün satırında Z tutarı yazılmaz");
        // Ülkenin adı tablodan (sabit yazılmaz)
        assert.ok(ke.includes(`Bu şubenin satırları ürüne bağlanmaz (${ULKELER[KENYA.country as Ulke].ad.tr} kataloğu ayrı).`), ke.slice(0, 2000));
        assert.doesNotMatch(ke, /Ürüne bağlanamayan POS adları/);
      });
    },
  },
);
