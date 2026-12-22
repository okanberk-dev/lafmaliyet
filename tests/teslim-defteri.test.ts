// Teslim defteri (Dalga 2, 25 Kasım 2026; docs/KASA-RAPORU.md › Teslim defteri): kasa raporunun "Sayımdan sonra
// teslim"inin "Kime"si (yönetici, banka ya da elle yazılan ad) ve iki şubenin teslimlerinin tek listesi (Marina'nın
// AsilPOS'tan gelen alıcıları dahil). Saf kurallar burada; yazım ve defterin okunuşu tests/kor-sayim-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/teslim-defteri.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { mobileTitleFor, NAV_GROUPS } from "../src/components/panel/nav";
import { cashReportText, type CashTextFields } from "../src/lib/cash-report";
import { canOpen } from "../src/lib/roles";
import {
  HANDED_TO_BANK,
  handedOverLine,
  handedToChoiceOf,
  handedToInputOf,
  handedToMissing,
  handedToName,
  ledgerByCurrency,
  ledgerByRecipient,
  ledgerTotal,
  sortLedger,
  type HandoverRow,
} from "../src/lib/teslim";
import { paraBicimi } from "../src/lib/format";
import { ANA_PARA_BICIMI } from "../src/lib/para";

const plain = (t: string) => t.replace(/ /g, " ");
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

test("Kime: seçici ↔ kayıt (yönetici hesabı, banka, elle yazılan ad)", () => {
  assert.deepEqual(handedToChoiceOf({ name: "Okan", userId: 3 }), { choice: "user:3", name: "" });
  assert.deepEqual(handedToChoiceOf({ name: HANDED_TO_BANK, userId: null }), { choice: "banka", name: "" });
  assert.deepEqual(handedToChoiceOf({ name: "Patron", userId: null }), { choice: "ad", name: "Patron" });
  assert.deepEqual(handedToChoiceOf({ name: null, userId: null }), { choice: "", name: "" });
  assert.deepEqual(handedToInputOf("user:3", ""), { kind: "user", id: 3 });
  assert.deepEqual(handedToInputOf("banka", "x"), { kind: "banka" });
  assert.deepEqual(handedToInputOf("ad", "  Okan   Bey "), { kind: "ad", name: "Okan Bey" });
  assert.equal(handedToInputOf("ad", "   "), null, "boş ad seçilmemiş sayılır");
  assert.equal(handedToInputOf("", ""), null);
  // Elle yazılan ad: boşluklar teke iner, en çok 60 karakter (AsilPOS'un alıcısıyla aynı sınır)
  assert.equal(handedToName("a".repeat(80))?.length, 60);
  assert.equal(handedToName(" \n "), null);
});

test("Kime zorunlu: yeni raporda ve teslim tutarı değişince; eski raporun boş Kime'si yeniden sorulmaz", () => {
  assert.equal(handedToMissing({ handedOver: 0, to: null, prev: null }), false, "teslim yok");
  assert.equal(handedToMissing({ handedOver: 2_000, to: null, prev: null }), true, "yeni rapor");
  assert.equal(handedToMissing({ handedOver: 2_000, to: "Okan", prev: null }), false);
  assert.equal(handedToMissing({ handedOver: 2_000, to: null, prev: { handedOver: 2_000, handedTo: null } }), false, "alan gelmeden önceki rapor");
  assert.equal(handedToMissing({ handedOver: 2_500, to: null, prev: { handedOver: 2_000, handedTo: null } }), true, "tutar değişti");
  assert.equal(handedToMissing({ handedOver: 2_000, to: null, prev: { handedOver: 2_000, handedTo: "Okan" } }), true, "yazılı Kime silinemez");
});

const row = (o: Partial<HandoverRow> & Pick<HandoverRow, "date" | "amount">): HandoverRow => ({
  branchId: "tuzla",
  to: null,
  by: "Ayşe",
  kind: "sayim",
  asilpos: false,
  ref: { report: 1 },
  ...o,
});

test("defter: yeni gün üstte; alıcıya göre toplam (harf farkı aynı kişi), Kime'siz en sonda", () => {
  const rows = [
    row({ date: "2031-03-02", amount: 2_000, to: "Okan" }),
    row({ date: "2031-03-04", amount: 1_500, to: "patron ", branchId: "marina", kind: "gun-ici", asilpos: true, by: "AsilPOS", ref: { cashOut: 9 } }),
    row({ date: "2031-03-04", amount: 3_000, to: null }),
    row({ date: "2031-03-04", amount: 500, to: "Patron", branchId: "marina", kind: "sayim", ref: { report: 7 } }),
    row({ date: "2031-03-03", amount: 4_000, to: "Banka" }),
  ];
  const sorted = sortLedger(rows);
  assert.deepEqual(
    sorted.map((r) => [r.date, r.branchId, r.kind, r.amount]),
    [
      ["2031-03-04", "marina", "gun-ici", 1_500],
      ["2031-03-04", "marina", "sayim", 500],
      ["2031-03-04", "tuzla", "sayim", 3_000],
      ["2031-03-03", "tuzla", "sayim", 4_000],
      ["2031-03-02", "tuzla", "sayim", 2_000],
    ],
  );
  assert.equal(ledgerTotal(rows), 11_000);
  assert.deepEqual(
    ledgerByRecipient(rows).map((r) => [r.to, r.amount, r.count]),
    [
      ["Banka", 4_000, 1],
      ["Okan", 2_000, 1],
      ["patron ", 2_000, 2],
      [null, 3_000, 1],
    ],
  );
});

test("defter: para birimleri toplanmaz; aynı kişinin lirası ile şilini ayrı, tek para biriminde bugünkü sayılar", () => {
  const birim: Record<string, string> = { tuzla: "TRY", marina: "TRY", nairobi: "KES", mombasa: "KES" };
  const birimOf = (id: string) => birim[id] ?? null;
  const tr = [row({ date: "2031-03-04", amount: 2_000, to: "Banka" }), row({ date: "2031-03-04", amount: 1_500, to: "Banka", branchId: "marina", ref: { report: 2 } })];
  const ke = [
    row({ date: "2031-03-05", amount: 45_000, to: "banka", branchId: "nairobi", kind: "gun-ici", asilpos: true, by: "AsilPOS", ref: { cashOut: 3 } }),
    row({ date: "2031-03-03", amount: 5_000, to: "Banka", branchId: "mombasa", ref: { report: 4 } }),
  ];
  const g = ledgerByCurrency([...ke, ...tr, row({ date: "2031-03-01", amount: 7, branchId: "yok", ref: { report: 5 } })], birimOf);
  assert.deepEqual(
    g.map((x) => [x.birim, x.subeler, x.count, x.total]),
    [
      ["TRY", ["tuzla", "marina"], 2, 3_500],
      ["KES", ["nairobi", "mombasa"], 2, 50_000],
      [null, ["yok"], 1, 7],
    ],
    "önce ana para birimi, bilinmeyen en sonda",
  );
  assert.deepEqual(g[1].byRecipient.map((r) => [r.to, r.amount, r.count]), [["banka", 50_000, 2]], "alıcı yalnız kendi para biriminde toplanır");
  assert.deepEqual(g[0].byRecipient, ledgerByRecipient(tr));
  const tek = ledgerByCurrency(tr, birimOf);
  assert.equal(tek.length, 1);
  assert.equal(tek[0].total, ledgerTotal(tr));
  assert.deepEqual(ledgerByCurrency([], birimOf), []);
  // KES tam şilin
  assert.equal(plain(handedOverLine(45_000, "Banka", paraBicimi("KES"))), "45.000 KES · Kime: Banka");
});

test("kayıtlı raporun metni teslimin yanında Kime'yi yazar", () => {
  assert.equal(plain(handedOverLine(2_000, "Okan", ANA_PARA_BICIMI)), "2.000 ₺ · Kime: Okan");
  assert.equal(plain(handedOverLine(2_000, null, ANA_PARA_BICIMI)), "2.000 ₺");
  const f: CashTextFields = {
    date: "2031-03-04",
    zNo: null,
    receipts: null,
    zTotal: 10_000,
    cash: 3_000,
    card: 7_000,
    mealCard: 0,
    online: 0,
    other: 0,
    openingCash: 500,
    cashIn: 0,
    cashOut: 0,
    cashOutNote: null,
    countedCash: 3_500,
    handedOver: 2_000,
    bankPos: null,
    offRevenue: null,
    note: null,
    handedToName: "Okan",
  };
  assert.match(plain(cashReportText(f, { by: "Ayşe", para: ANA_PARA_BICIMI }, "admin")), /Teslim edilen: 2\.000 ₺ · Kime: Okan · Ertesi güne devir: 1\.500 ₺/);
});

test("ekran: Teslim defteri yöneticinin ve müdürün (şubesinin); ⌘K'da ve telefon başlığında adıyla", () => {
  assert.equal(canOpen("staff", "/panel/kasa/teslim"), false);
  assert.equal(canOpen("accountant", "/panel/kasa/teslim"), false);
  assert.equal(canOpen("admin", "/panel/kasa/teslim"), true);
  assert.equal(canOpen("manager", "/panel/kasa/teslim"), true);
  const item = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.href === "/panel/kasa/teslim");
  assert.ok(item, "⌘K'da Teslim defteri");
  assert.deepEqual(item.roles, ["admin", "manager"]);
  assert.equal(mobileTitleFor("/panel/kasa/teslim"), "Teslim defteri");
  const page = read("src/app/panel/kasa/teslim/page.tsx");
  assert.match(page, /await requireCan\("isletme\.yonet"(?:, "\w+")?\)/);
  // Kaynaklar: kasa raporunun teslimi ve Kasadan çıkanlar'ın teslim satırları (AsilPOS'unkiler dahil), şube seçiciye göre
  const data = read("src/server/data/handover-ledger.ts");
  assert.match(data, /gt\(s\.cashReports\.handedOver, 0\)/);
  assert.match(data, /eq\(s\.cashOuts\.kind, "teslim"\)/);
  assert.match(data, /paraBranchWhere\(s\.cashReports\.branchId, scope, silinenler\)/);
  assert.match(data, /paraBranchWhere\(s\.cashOuts\.branchId, scope, silinenler\)/);
  // Yabancı şube "Tümü"den düşmez; toplam para birimine göre ayrılır
  assert.match(page, /ledgerByCurrency\(rows, birimOf\)/);
  assert.doesNotMatch(page, /ledgerTotal/);
});

test("geç raporun Teslim alan'ı: mağazanın kasasında Başka biri ve adı, kafede yalnız liste ve banka", async () => {
  // Formun dosyası sunucu eylemlerini ve yönlendiriciyi içe aktarır ("server-only" Next dışında hata fırlatır)
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ refresh() {}, push() {}, replace() {} }) });
  const { CashForm } = await import("../src/app/panel/kasa/cash-form");
  const initial = { date: "2031-03-04", zNo: "12", receipts: null, zTotal: 10_000, cash: 3_000, card: 7_000, mealCard: 0, online: 0, other: 0, openingCash: 500, cashIn: 0, cashOut: 0, cashOutNote: null, countedCash: 3_500, handedOver: 2_000, bankPos: null, offRevenue: null, note: null };
  const ciz = (handedTo: unknown, elleTeslim?: boolean) =>
    renderToStaticMarkup(
      createElement(CashForm, {
        date: "2031-03-04",
        report: null,
        carry: null,
        whatsapp: null,
        recipients: 0,
        canEdit: true,
        photoUi: { storage: true, reading: "on", admin: false, me: "Ayşe" },
        saved: null,
        cashOuts: [],
        counters: [{ id: 3, name: "Derya" }],
        mode: "late",
        initial,
        late: { version: 1, reason: "Akşam sistem kapalıydı", handedTo, kept: [], updating: true },
        elleTeslim,
      } as never),
    );
  const secenekler = (html: string) => [...(/<select[^>]*handedTo[^>]*>([\s\S]*?)<\/select>/.exec(html)?.[1] ?? "").matchAll(/<option[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(secenekler(ciz(null)), ["Seçin", "Derya", "Banka"], "kafe bugünkü gibi");
  assert.deepEqual(secenekler(ciz(null, true)), ["Seçin", "Derya", "Banka", "Başka biri (adını yazın)"]);
  assert.doesNotMatch(ciz(null, true), /Teslim alanın adı/);
  const adli = ciz({ kind: "ad", name: "Okan Bey" }, true);
  assert.match(adli, /Teslim alanın adı/);
  assert.match(adli, /value="Okan Bey"/, "bekleyen isteğin adı formda");
  // Sayfa bilgiyi kasanın şubesinden verir, form seçimi sunucuya aynı kuralla yollar
  assert.match(read("src/app/panel/kasa/page.tsx"), /elleTeslim: own \? kimlikZorunlu\(own\) : false/);
  assert.match(read("src/app/panel/kasa/late-report.tsx"), /elleTeslim=\{elleTeslim\}/);
  assert.match(read("src/server/actions/cash-requests.ts"), /z\.object\(\{ kind: z\.literal\("ad"\), name: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(HANDED_TO_MAX\) \}\)/);
});
