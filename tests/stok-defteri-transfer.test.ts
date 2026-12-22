// Sürekli stok ST1-4c (docs/STOK-DEFTERI.md › Transfer, Faturaya bağlama, Stok kipi; tasarım docs/planlar/surekli-stok.md §8.4,
// §9.1, §9.3) saf kuralları: transfer satırlarının defter hareketleri ve gelen transferin çıkan şubenin FIFO maliyeti, kalemleri
// gelmiş faturaya bağlı mal girişinin düşmesi, stok kipi. Veritabanlı: tests/stok-defteri-transfer-db.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { walkFifo } from "../src/lib/stok-defteri";
import {
  effectiveKip,
  entryLineIssue,
  entryMoves,
  entryRef,
  negativeBalanceBadge,
  STOCK_ENTRY_LABEL,
  transferCostsFrom,
  transferIssue,
  withEntryCosts,
  type StockEntryRow,
} from "../src/lib/stok-defteri/mal-girisi";
import { STOCK_LEDGER_GROUP } from "../src/lib/branch-settings/groups";
import { MOTOR_DOSYALARI } from "./helpers/bolunmus-kaynak";

const row = (o: Partial<StockEntryRow> & Pick<StockEntryRow, "id" | "qty">): StockEntryRow => ({ date: "2026-12-03", kind: "giris", ingredientId: 1, amount: null, voidedAt: null, ...o });
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("transfer satırı: artı miktar, tutar yok, iki ayrı şube", () => {
  assert.equal(STOCK_ENTRY_LABEL.transfer, "Transfer");
  assert.equal(entryLineIssue("transfer", { qty: 2 }), null);
  assert.match(entryLineIssue("transfer", { qty: -2 }) ?? "", /sıfırdan büyük/);
  assert.match(entryLineIssue("transfer", { qty: 2, amount: 50 }) ?? "", /Transfere tutar yazılmaz/);
  assert.match(transferIssue("tuzla", "tuzla") ?? "", /aynı olamaz/);
  assert.equal(transferIssue("tuzla", "marina"), null);
});

test("hareketler: çıkan satır transfer_cikis (FIFO), gelen satır verilen maliyetle ya da tahmini transfer_giris; iptal girmez", () => {
  const m = entryMoves(
    [
      row({ id: 10, kind: "transfer", qty: -1000 }),
      row({ id: 11, kind: "transfer", qty: 500 }),
      row({ id: 12, kind: "transfer", qty: 300 }),
      row({ id: 13, kind: "transfer", qty: 200, voidedAt: new Date() }),
    ],
    "2026-12-01",
    "2026-12-31",
    { transferCosts: new Map([[11, 0.25]]) },
  );
  assert.deepEqual(m.get(1), [
    { date: "2026-12-03", kind: "transfer_cikis", qty: -1000, ref: entryRef(10) },
    { date: "2026-12-03", kind: "transfer_giris", qty: 500, unitCost: 0.25, ref: entryRef(11) },
    { date: "2026-12-03", kind: "transfer_giris", qty: 300, ref: entryRef(12), estimated: true },
  ]);
});

test("gelen transferin maliyeti: çıkan şubenin yürüyüşündeki eş çıkışın FIFO değeri ÷ miktarı; eşi yoksa listede yok", () => {
  // Çıkan şube: 1000 gr 0,10 ₺'den, sonra 1000 gr 0,20 ₺'den; 1500 gr transfer → 1000×0,10 + 500×0,20 = 200 ₺ → 0,1333 ₺/gr
  const walk = walkFifo(
    [
      { date: "2026-12-01", kind: "baslangic", qty: 1000, unitCost: 0.1, ref: null },
      { date: "2026-12-02", kind: "fatura", qty: 1000, unitCost: 0.2, ref: "fatura:5" },
      { date: "2026-12-03", kind: "transfer_cikis", qty: -1500, ref: entryRef(20) },
    ],
    0.1,
  );
  const costs = transferCostsFrom(
    new Map([
      [21, 20],
      [31, 30],
    ]),
    walk.moves,
  );
  assert.ok(Math.abs((costs.get(21) ?? 0) - 200 / 1500) < 1e-9, String(costs.get(21)));
  assert.equal(costs.has(31), false, "eşi bulunamayan gelen satır son alış fiyatıyla girer");
  // Gelen şubede bu maliyetle katman açılır; tahmini olmayan
  const inMoves = entryMoves([row({ id: 21, kind: "transfer", qty: 1500 })], "2026-12-01", "2026-12-31", { transferCosts: costs }).get(1)!;
  const filled = withEntryCosts(inMoves, 9);
  assert.ok(Math.abs((filled[0].unitCost ?? 0) - 200 / 1500) < 1e-9);
  assert.notEqual(filled[0].estimated, true);
});

test("faturaya bağlı mal girişi: faturanın kalemleri deftere girdiyse düşer; bağlı değilse ya da kalem yoksa girer", () => {
  const rows = [row({ id: 1, qty: 1000, amount: 100, invoiceId: 7 }), row({ id: 2, qty: 500, invoiceId: 8 }), row({ id: 3, qty: 200 })];
  const m = entryMoves(rows, "2026-12-01", "2026-12-31", { lineInvoices: new Set([7]) }).get(1)!;
  assert.deepEqual(
    m.map((x) => x.ref),
    [entryRef(2), entryRef(3)],
  );
  assert.equal(entryMoves(rows, "2026-12-01", "2026-12-31").get(1)!.length, 3, "kalemler gelmeden hepsi girer");
});

test("stok kipi: seçilmediyse fatura bağlantısından; eksi bakiye faturalıda kırmızı, faturasızda gri; ayar okunur", () => {
  assert.equal(effectiveKip(null, true), "faturali");
  assert.equal(effectiveKip(null, false), "faturasiz");
  assert.equal(effectiveKip("faturasiz", true), "faturasiz");
  assert.equal(negativeBalanceBadge("faturali").tone, "red");
  assert.match(negativeBalanceBadge("faturali").title, /Faturası gelmemiş olabilir/);
  assert.equal(negativeBalanceBadge("faturasiz").tone, "gray");
  assert.match(negativeBalanceBadge("faturasiz").title, /Giriş kaydı yok/);
  assert.deepEqual(STOCK_LEDGER_GROUP.read({}, {}), { invoiceToStock: [], kip: null });
  assert.equal(STOCK_LEDGER_GROUP.read({ kip: "faturasiz" }, {}).kip, "faturasiz");
  assert.equal(STOCK_LEDGER_GROUP.read({ kip: "baska" }, {}).kip, null, "tanınmayan değer seçilmemiş sayılır");
});

test("kaynak: transfer yalnız yönetici, iptal eşini de kapatır; kasa uçlarının alanları değişmedi; Gelir-gider okumaz", () => {
  const actions = read("src/server/actions/stok-girisi.ts");
  assert.match(actions.slice(actions.indexOf("export async function addStockTransfer")), /const me = await requireAdmin\((?:"\w+")?\);/);
  assert.match(actions, /cur\?\.transferKey \? \(await tx\.select\(\{ id: s\.stockEntries\.id \}\)\.from\(s\.stockEntries\)\.where\(eq\(s\.stockEntries\.transferKey, cur\.transferKey\)\)\)/);
  assert.match(actions, /if \(d\.invoiceId && !admin\) throw new UserError\("Faturaya bağlamayı yalnız yönetici yapar"\);/);
  const kasa = read("src/server/asilpos/stok-girisi.ts");
  assert.match(kasa, /body: \{ version: ASILPOS_VERSION, now: now\.toISOString\(\), faturali, items \}/);
  assert.match(kasa, /kind: "giris",/);
  // Gelir-gider mal maliyeti stock_entries'i okumaz (yalnız stok defteri ve ekranları)
  for (const f of [...MOTOR_DOSYALARI, "src/server/data/dataset.ts"]) assert.doesNotMatch(read(f), /stockEntries|stock_entries/, f);
});
