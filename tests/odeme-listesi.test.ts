// Ödemeler'in ödeme listesi (src/lib/payment-list.ts paymentListText; docs/BILDIRIMLER.md › Ödeme listesi): görünen
// kalemlerden tedarikçi başına IBAN'lı tek metin. Gruplama (kart, kartsız ad), iade düşümü, IBAN'sız tedarikçi, sessiz
// kalemin dışarıda kalması, genel toplamın görünen kalemlerin toplamına eşitliği ve yabancı para birimli biçim. Ödeme
// talebinin metni (paymentRequestText) bölümü paylaşır: çıktısı bayt bayt aynı kalır (son test).
// Çalıştırma: npx tsx --test tests/odeme-listesi.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { paymentRequestText } from "../src/app/panel/tedarikciler/logic";
import { money, paraBicimi } from "../src/lib/format";
import { sumKurus } from "../src/lib/money";
import { paymentListText, type PaymentListData } from "../src/lib/payment-list";
import type { UpcomingItem } from "../src/lib/reminders";

const nbsp = (s: string) => s.replace(/\u00a0/g, " ");
const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");

const base = { kind: "fatura", detail: null, daysLeft: 0, status: "soon", remindDaysBefore: 3, repeat: "none" } as const;
const inv = (id: number, title: string, amount: number, dueDate: string, extra: Partial<UpcomingItem> = {}): UpcomingItem => ({
  ...base,
  ref: `invoice:${id}`,
  source: "invoice",
  sourceId: id,
  title,
  amount,
  dueDate,
  ...extra,
});
const debt = (id: number, title: string, amount: number, dueDate: string, supplierId: number): UpcomingItem => ({
  ...base,
  kind: "odeme",
  ref: `cari:${id}`,
  source: "cari",
  sourceId: id,
  title,
  amount,
  dueDate,
  supplierId,
});
const rem = (id: number, title: string, amount: number | null, dueDate: string): UpcomingItem => ({
  ...base,
  kind: "kira",
  ref: `reminder:${id}`,
  source: "reminder",
  sourceId: id,
  title,
  amount,
  dueDate,
  repeat: "monthly",
});

const SUTAS = { id: 1, name: "Sütaş", legalName: "SÜTAŞ SÜT A.Ş.", iban: "TR070006200006298765432101", bankName: null, accountHolder: null, href: "/panel/tedarikciler/sutas" };
const KALDI = { id: 2, name: "Kaldi", legalName: null, iban: null, bankName: null, accountHolder: null, href: "/panel/tedarikciler/kaldi" };

const DATA: PaymentListData = {
  cards: [SUTAS, KALDI],
  nameHrefs: { "Metro Toptan": "/panel/tedarikciler/metro-toptan" },
  refs: {
    "invoice:11": { date: "2026-11-20", invoiceNo: "SUT2026000098" },
    "invoice:12": { date: "2026-11-25", invoiceNo: "SUT2026000123" },
    "invoice:13": { date: "2026-12-01", invoiceNo: "IADE01" },
    "invoice:21": { date: "2026-12-02", invoiceNo: null },
    "invoice:22": { date: "2026-12-03", invoiceNo: "M-7" },
    "cari:31": { date: "2026-12-05", description: "kahve" },
  },
};

const ITEMS: UpcomingItem[] = [
  inv(11, "Sütaş", 4000, "2026-12-20", { supplierId: 1 }),
  rem(41, "Kira", 45000, "2026-12-21"),
  // Hesaptaki ödemesi düşülmüş kalem: tutarı ekrandaki gibi (8.450,50 değil 8.350,50)
  inv(12, "SÜTAŞ", 8350.5, "2026-12-22", { supplierId: 1, credited: 100 }),
  inv(13, "Sütaş", -500, "2026-12-23", { supplierId: 1 }),
  inv(21, "Metro Toptan", 1200, "2026-12-23"),
  inv(22, "METRO  toptan", 300.25, "2026-12-24"),
  debt(31, "Kaldi", 1250, "2026-12-26", 2),
  rem(42, "SGK primi", null, "2026-12-31"),
];

const OPTS = { payer: "L'Affogato · Marina", scope: "Bu hafta", today: "2026-12-21", money };

test("metin: tedarikçi başına bölüm (kart ve kartsız ad), hatırlatıcılar ayrı, sonda genel toplam", () => {
  const r = paymentListText(ITEMS, DATA, OPTS);
  assert.equal(
    nbsp(r.text),
    [
      "Ödeme listesi · L'Affogato · Marina",
      "21.12.2026 · Bu hafta",
      "",
      "1. Sütaş",
      "Alıcı: SÜTAŞ SÜT A.Ş.",
      "IBAN: TR07 0006 2000 0629 8765 4321 01",
      "Banka: Garanti BBVA",
      "Tutar: 11.850,50 ₺ (faturalar 12.350,50 ₺ − iade 500 ₺)",
      "Açıklama: SUT2026000098, SUT2026000123 nolu faturalar",
      "",
      "Faturalar (2):",
      "• 20.11.2026 · SUT2026000098 · 4.000 ₺ · vade 20.12.2026",
      "• 25.11.2026 · SUT2026000123 · 8.350,50 ₺ · vade 22.12.2026",
      "",
      "Düşülen iadeler (1):",
      "• 01.12.2026 · IADE01 · −500 ₺",
      "",
      "2. Metro Toptan",
      "Alıcı: Metro Toptan",
      "IBAN: (girilmemiş)",
      "Tutar: 1.500,25 ₺",
      "Açıklama: 02.12.2026 tarihli, M-7 faturalar",
      "",
      "Faturalar (2):",
      "• 02.12.2026 · 1.200 ₺ · vade 23.12.2026",
      "• 03.12.2026 · M-7 · 300,25 ₺ · vade 24.12.2026",
      "",
      "3. Kaldi",
      "Alıcı: Kaldi",
      "IBAN: (girilmemiş)",
      "Tutar: 1.250 ₺",
      "Açıklama: 1 faturasız alım",
      "",
      "Faturasız alımlar (1):",
      "• 05.12.2026 · Faturasız alım (kahve) · 1.250 ₺",
      "",
      "Diğer ödemeler (2):",
      "• Kira · 45.000 ₺ · son gün 21.12.2026",
      "• SGK primi · tutarı girilmemiş · son gün 31.12.2026",
      "",
      "Genel toplam: 59.600,75 ₺ (8 ödeme)",
    ].join("\n"),
  );
  assert.equal(r.count, 8);
  assert.equal(r.suppliers, 3);
  assert.equal(r.quiet, 0);
});

test("genel toplam: görünen kalemlerin ekrandaki tutarlarının toplamı; bölüm toplamları ve hatırlatıcılarla aynı", () => {
  const r = paymentListText(ITEMS, DATA, OPTS);
  assert.equal(r.total, sumKurus(ITEMS.map((i) => i.amount ?? 0)));
  const groupTotals = [...nbsp(r.text).matchAll(/^Tutar: ([\d.,]+) ₺/gm)].map((m) => Number(m[1].replace(/\./g, "").replace(",", ".")));
  const reminders = ITEMS.filter((i) => i.source === "reminder").map((i) => i.amount ?? 0);
  assert.equal(sumKurus([...groupTotals, ...reminders]), r.total);
  assert.match(nbsp(r.text), /Genel toplam: 59\.600,75 ₺/);
});

test("IBAN'sız tedarikçi: metinde (girilmemiş), ekranda sayfasının bağlantısıyla; panel adresi metne yazılmaz", () => {
  const r = paymentListText(ITEMS, DATA, OPTS);
  assert.deepEqual(r.missingIban, [
    { key: "ad:metro toptan", name: "Metro Toptan", href: "/panel/tedarikciler/metro-toptan" },
    { key: "kart:2", name: "Kaldi", href: "/panel/tedarikciler/kaldi" },
  ]);
  assert.doesNotMatch(r.text, /\/panel|ladmin|https?:/);
  // Kartı okunamayan (veride olmayan) kartlı kalem de IBAN'sız sayılır, bağlantısız
  const lost = paymentListText([inv(11, "Sütaş", 4000, "2026-12-20", { supplierId: 9 })], DATA, OPTS);
  assert.deepEqual(lost.missingIban, [{ key: "kart:9", name: "Sütaş", href: null }]);
  assert.match(lost.text, /IBAN: \(girilmemiş\)/);
});

test("sessiz kalem (faturasız alımın faturası olabilir, kasadan ödenmiş olabilir) metne ve toplama girmez, sayılır", () => {
  const items = [...ITEMS, inv(23, "Metro Toptan", 999, "2026-12-24", { quiet: "link" }), inv(14, "Sütaş", 777, "2026-12-24", { supplierId: 1, quiet: "kasa" })];
  const r = paymentListText(items, DATA, OPTS);
  assert.equal(r.quiet, 2);
  assert.equal(r.count, 8);
  assert.equal(r.text, paymentListText(ITEMS, DATA, OPTS).text);
  assert.doesNotMatch(nbsp(r.text), /999|777/);
});

test("süzgeç: yalnız verilen (ekranda görünen) kalemler; boş listede yalnız başlık ve 0 toplam", () => {
  const onlyRem = paymentListText(ITEMS.filter((i) => i.source === "reminder"), DATA, { ...OPTS, scope: "Bu hafta · Hatırlatıcı" });
  assert.equal(onlyRem.suppliers, 0);
  assert.deepEqual(onlyRem.missingIban, []);
  assert.equal(onlyRem.total, 45000);
  assert.match(onlyRem.text, /^Ödeme listesi · L'Affogato · Marina\n21\.12\.2026 · Bu hafta · Hatırlatıcı\n\nDiğer ödemeler \(2\):/);
  const empty = paymentListText([], DATA, OPTS);
  assert.equal(empty.count, 0);
  assert.equal(nbsp(empty.text), "Ödeme listesi · L'Affogato · Marina\n21.12.2026 · Bu hafta\n\nGenel toplam: 0 ₺ (0 ödeme)");
});

test("yabancı para birimli şubede biçim: tutarlar verilen biçimleyiciyle, ₺ yok, dönüşüm yok", () => {
  const kes = paraBicimi("KES");
  const items = [rem(51, "Rent", 120000, "2026-12-28"), rem(52, "Internet", 4999, "2026-12-30")];
  const r = paymentListText(items, { cards: [], nameHrefs: {}, refs: {} }, { ...OPTS, payer: "L'Affogato · Nairobi", money: kes.money });
  assert.doesNotMatch(r.text, /₺|TL/);
  assert.equal(r.total, 124999);
  assert.match(nbsp(r.text), /• Rent · 120\.000 KES · son gün 28\.12\.2026/);
  assert.match(nbsp(r.text), /Genel toplam: 124\.999 KES \(2 ödeme\)/);
});

test("ekran: düğme görünen listeyle (filtered) çizilir, yükleyici yalnız Ödemeler sayfasında, hiçbir şey yazmaz", () => {
  const client = read("src/app/panel/hatirlaticilar/reminders-client.tsx");
  assert.match(client, /<PaymentListShare\s+items=\{filtered\}/);
  const page = read("src/app/panel/hatirlaticilar/page.tsx");
  assert.match(page, /loadPaymentListData\(items, unpaid\)/);
  assert.match(page, /await requireAdmin\("sube"\);/);
  // Tedarikçi kartları (IBAN) işletme genelinin: bütün Türk lirası şubeleri onun olmayan yöneticide yükleyici çağrılmaz
  assert.match(page, /ortak\s*\?\s*loadPaymentListData\(/);
  const sheet = read("src/app/panel/hatirlaticilar/payment-list-sheet.tsx");
  assert.match(sheet, /Listeyi kopyala/);
  assert.match(sheet, /WhatsApp ile paylaş/);
  // Kayıt değiştiren eylem yok (talep edildi / ödendi işaretlenmez)
  assert.doesNotMatch(sheet, /@\/server\/actions/);
  const loader = read("src/server/data/payment-list.ts");
  assert.doesNotMatch(loader, /\.(insert|update|delete)\(/);
  // IBAN'lar yalnız yöneticinin Ödemeler sayfasına iner (yükleyicinin tek çağıranı)
  const walk = (dir: string): string[] =>
    readdirSync(join(__dirname, "..", dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
  const users = walk("src").filter((f) => /\bloadPaymentListData\(/.test(read(f)));
  assert.deepEqual(users.sort(), ["src/app/panel/hatirlaticilar/page.tsx", "src/server/data/payment-list.ts"]);
});

test("ödeme talebinin metni değişmedi (bölüm ödeme listesiyle ortak)", () => {
  const card = { legalName: "SÜTAŞ SÜT A.Ş.", iban: "TR070006200006298765432101", bankName: null, accountHolder: null, taxNumber: "7810030530" };
  const text = paymentRequestText({
    payer: "L'Affogato · Tuzla",
    name: "Sütaş",
    card,
    lines: [
      { date: "2026-10-01", invoiceNo: "A1", amount: 1000.5, dueDate: "2026-10-31" },
      { date: "2026-09-01", invoiceNo: null, amount: 250, dueDate: null },
      { date: "2026-10-05", invoiceNo: "I1", amount: -200.25, dueDate: null },
    ],
    purchases: [{ date: "2026-10-02", description: "süt", amount: 99.9 }],
    accountCredit: 50,
    note: " Cuma'ya kadar ",
  });
  assert.equal(
    nbsp(text),
    [
      "Ödeme talebi · L'Affogato · Tuzla",
      "Alıcı: SÜTAŞ SÜT A.Ş.",
      "IBAN: TR07 0006 2000 0629 8765 4321 01",
      "Banka: Garanti BBVA",
      "Vergi no: 7810030530",
      "Tutar: 1.100,15 ₺",
      "Açıklama: A1, 01.09.2026 tarihli faturalar",
      "",
      "Faturalar (2):",
      "• 01.09.2026 · 250 ₺",
      "• 01.10.2026 · A1 · 1.000,50 ₺ · vade 31.10.2026",
      "",
      "Faturasız alımlar (1):",
      "• 02.10.2026 · Faturasız alım (süt) · 99,90 ₺",
      "",
      "Düşülen iadeler (1):",
      "• 05.10.2026 · I1 · −200,25 ₺",
      "",
      "Hesaptaki ödeme: −50 ₺",
      "",
      "Cuma'ya kadar",
    ].join("\n"),
  );
});

/** Ödeme talebinin rastgele (tohumlu, her koşuda aynı) girdileri: kartlı/kartsız, iadeli, faturasız alımlı, hesaptaki ödemeli, notlu */
function requestInputs(count: number): Parameters<typeof paymentRequestText>[0][] {
  let seed = 20261221;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
  const day = () => `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`;
  const amount = () => pick([0, 1, 99.9, 250, 1000.5, 12345.67, 8450.5, 0.01, 100000, 3.333]);
  return Array.from({ length: count }, () => ({
    payer: pick([undefined, "L'Affogato", "L'Affogato · Tuzla", "L'Affogato · Marina"]),
    name: pick(["Sütaş", "Metro Toptan"]),
    card:
      rnd() < 0.2
        ? null
        : {
            legalName: pick([null, "SÜTAŞ SÜT A.Ş.", " "]),
            iban: pick([null, "TR070006200006298765432101", "TR330006100519786457841326"]),
            bankName: pick([null, "Ziraat", " "]),
            accountHolder: pick([null, "Ahmet Yılmaz", ""]),
            taxNumber: pick([null, "7810030530", "12345678901"]),
          },
    taxNumber: pick([undefined, null, "1234567890"]),
    lines: Array.from({ length: Math.floor(rnd() * 6) }, () => ({
      date: day(),
      invoiceNo: pick([null, "A1", "SUT2026000123", " ", "IADE-1"]),
      amount: pick([1, 1, 1, -1]) * amount(),
      dueDate: pick([null, day()]),
    })),
    purchases: rnd() < 0.5 ? undefined : Array.from({ length: Math.floor(rnd() * 3) }, () => ({ date: day(), description: pick([null, "süt", ""]), amount: amount() })),
    accountCredit: pick([undefined, 0, 50, -3, 0.004, 1000]),
    note: pick([undefined, null, "", " Cuma'ya kadar "]),
  }));
}

test("ödeme talebinin metni bayt bayt aynı: 3.000 tohumlu girdinin SHA-256'sı tabandaki (bölüm ayrılmadan önceki) koddan", () => {
  // Özet, paymentBlock ayrılmadan önceki paymentRequestText'le (taban origin/zincir-ucu 3dd14ed8) aynı girdilerden alındı
  const outs = requestInputs(3000).map((o) => paymentRequestText(o));
  assert.equal(new Set(outs).size, 2911, "girdiler çeşitli");
  assert.equal(createHash("sha256").update(outs.join("\u0000")).digest("hex"), "9169cd64604bee22dc7136cc724cc00724215a4d45971d6b0a4b691c860c32ba");
});
