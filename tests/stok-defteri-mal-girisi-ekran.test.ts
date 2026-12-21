// Mal girişi formunun taslak yokken çıktısı (docs/STOK-DEFTERI.md › Mal girişi › Yarım kalan mal girişi): sunucuda (ve
// hidrasyonda) taslak okunmaz, bant ve çıkış penceresi çizilmez; formu dolduranın kimliği çıktıya girmez. Taslağın saf
// kuralları: tests/stok-defteri-mal-girisi.test.ts.
// Çalıştırma: npx tsx --test tests/stok-defteri-mal-girisi-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
const ok = async () => ({ ok: true, data: { count: 0, repeated: false } });
stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }) });
stub("../src/server/actions/stok-girisi", { addStockEntries: ok, addStockTransfer: ok, voidStockEntry: ok });

let StockEntryForm: typeof import("../src/app/panel/sayim/mal-girisi/entry-form").StockEntryForm;
before(async () => {
  ({ StockEntryForm } = await import("../src/app/panel/sayim/mal-girisi/entry-form"));
});

type Props = ComponentProps<typeof StockEntryForm>;
const ingredients: Props["ingredients"] = [
  { id: 12, name: "Süt", unit: "ml", category: "Süt", units: [{ unit: "LT", factor: 1000 }, { unit: "ml", factor: 1 }] },
  { id: 15, name: "Kahve", unit: "gr", category: "Kahve", units: [{ unit: "KG", factor: 1000 }, { unit: "gr", factor: 1 }] },
];
const STAFF: Props = { branchId: "marina", branchName: "Marina", today: "2026-12-21", userId: 7, admin: false, ingredients };
const ADMIN: Props = { ...STAFF, branchId: "tuzla", branchName: "Tuzla", admin: true, invoices: [{ id: 4, label: "19.12.2026 · Toptancı" }], transferTargets: [{ id: "marina", name: "Marina" }] };
/** Satırın kimliği modül düzeyindeki sayaçtan (her çizimde artar): karşılaştırmada sayı yerine N */
const html = (p: Props) => renderToStaticMarkup(createElement(StockEntryForm, p)).replace(/giris-(miktar|birim|tutar)-\d+"/g, 'giris-$1-N"');

test("taslak yokken: bant ve çıkış penceresi yok; personelde ve yöneticide form tabandaki gibi", () => {
  for (const p of [STAFF, ADMIN]) {
    const out = html(p);
    assert.match(out, /Kaydet/);
    assert.doesNotMatch(out, /Yarım kalan|Geri yükle|Kaydedilmemiş|laf:mal-girisi-taslak/, `${p.branchName}: sunucu çıktısında taslak yok`);
  }
  // Personelde tutar alanı yok (taslak da tutmaz)
  assert.doesNotMatch(html(STAFF), /giris-tutar/);
  assert.match(html(ADMIN), /giris-tutar-N/);
});

test("formu dolduranın kimliği çıktıya girmez: iki kişide aynı", () => {
  assert.equal(html({ ...STAFF, userId: 8 }), html(STAFF));
  assert.equal(html({ ...ADMIN, userId: 1 }), html(ADMIN));
});
