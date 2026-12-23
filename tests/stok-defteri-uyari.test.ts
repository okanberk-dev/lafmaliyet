// Sürekli stok ST1-5b (docs/STOK-DEFTERI.md › Asgari seviye ve azalan stok; tasarım docs/planlar/surekli-stok.md §11.3, §9.1,
// §11.6): asgari seviyeyle durum, faturasız şubenin kuralı, sıralama; personele miktar gitmez (K9). Kaynak: Bugün'ün kartı
// personelde miktarsız, Eldeki stok'un personel görünümü yalnız ad ve durum.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { LEDGER_ALERT_LABEL, ledgerAlerts, ledgerAlertStatus, ledgerAlertText, type LedgerAlert } from "../src/lib/stok-defteri/uyari";
import type { LedgerMove } from "../src/lib/stok-defteri";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

type Line = Parameters<typeof ledgerAlerts>[0][number];
const fatura: LedgerMove = { date: "2026-12-02", kind: "fatura", qty: 1000, unitCost: 0.5, value: 500, shortQty: 0 };
const line = (o: Partial<Line> & Pick<Line, "ingredientId" | "name" | "qty">): Line => ({ factor: 1000, countUnit: "KG", moves: [], recount: false, openingCountQty: 2, ...o });

test("durum: sıfır ya da eksi bitti, asgariye eşit ve altı azaldı, asgari yoksa yeterli", () => {
  assert.equal(ledgerAlertStatus(0, null), "bitti");
  assert.equal(ledgerAlertStatus(-5, 100), "bitti");
  assert.equal(ledgerAlertStatus(500, 500), "azaldi");
  assert.equal(ledgerAlertStatus(499, 500), "azaldi");
  assert.equal(ledgerAlertStatus(501, 500), "yeterli");
  assert.equal(ledgerAlertStatus(10, null), "yeterli");
  assert.equal(ledgerAlertStatus(10, 0), "yeterli", "asgari sıfır uyarı vermez");
});

test("liste: önce bitenler, sonra asgariye oranı küçük olan; yeniden sayılacak ve asgarisiz sıfır sayılmış kalem gürültü yapmaz", () => {
  const thresholds = new Map([
    [1, 2000],
    [2, 1000],
    [3, 500],
  ]);
  const out = ledgerAlerts(
    [
      line({ ingredientId: 1, name: "Süt", qty: 1500, moves: [fatura] }),
      line({ ingredientId: 2, name: "Kahve", qty: 200, moves: [fatura] }),
      line({ ingredientId: 3, name: "Kakao", qty: 0, moves: [fatura] }),
      line({ ingredientId: 4, name: "Bardak", qty: 0, openingCountQty: 0 }),
      line({ ingredientId: 5, name: "Şurup", qty: 0, recount: true }),
    ],
    thresholds,
    "faturali",
  );
  assert.deepEqual(
    out.map((a) => [a.name, a.status]),
    [
      ["Kakao", "bitti"],
      ["Kahve", "azaldi"],
      ["Süt", "azaldi"],
    ],
  );
  assert.equal(out[1].qtyText, "0,2 KG");
  assert.equal(out[1].thresholdText, "1 KG");
});

test("faturasız şube: girişi kaydedilmemiş ve başlangıcı zaten asgarinin altındaki kalem uyarı vermez", () => {
  const thresholds = new Map([
    [1, 3000],
    [2, 1000],
  ]);
  const lines = [
    line({ ingredientId: 1, name: "Süt", qty: 1500, openingCountQty: 2 }),
    line({ ingredientId: 2, name: "Kahve", qty: 500, openingCountQty: 2 }),
  ];
  assert.deepEqual(
    ledgerAlerts(lines, thresholds, "faturasiz").map((a) => a.name),
    ["Kahve"],
    "Kahve başlangıçta asgarinin üstündeydi, düştü; Süt hiç asgarinin üstünde olmadı",
  );
  assert.deepEqual(
    ledgerAlerts(lines, thresholds, "faturali").map((a) => a.name),
    ["Kahve", "Süt"],
  );
});

test("metin: yöneticiye miktar ve asgari, personele yalnız durum (K9)", () => {
  const a: LedgerAlert = { ingredientId: 1, name: "Süt", status: "azaldi", qtyText: "1,5 KG", thresholdText: "2 KG" };
  assert.equal(ledgerAlertText(a, true), "Azaldı · 1,5 KG · asgari 2 KG");
  assert.equal(ledgerAlertText(a, false), LEDGER_ALERT_LABEL.azaldi);
  assert.equal(ledgerAlertText({ ...a, status: "bitti" }, false), "Bitti");
});

test("kaynak: Bugün'ün kartı personelde miktarsız; Eldeki stok'un personel görünümü yalnız ad ve durum", () => {
  assert.match(read("src/app/panel/bugun/page.tsx"), /loadStockAlert\(\{ amounts: user\.role === "admin", dil \}\)/);
  // Personelin satırları tek yerde (ST1-7: asistanın stok_durumu aracı da aynı işlevi kullanır)
  const page = read("src/app/panel/sayim/eldeki/page.tsx");
  assert.match(page, /staffAlertRows\(view\)/);
  const rule = read("src/lib/stok-defteri/gorunum.ts");
  assert.match(rule, /return view\.alerts\.map\(\(a\) => \(\{ name: a\.name, status: a\.status \}\)\);/);
  assert.match(rule, /export interface StaffAlertRow \{\n  name: string;\n  status: LedgerAlert\["status"\];\n\}/);
});
