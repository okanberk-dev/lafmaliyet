// Mal girişi formunun aynı gün uyarısı (ST1-4c (6); docs/STOK-DEFTERI.md § 10b) saf eşlemesi: seçili gün ve satırın malzemesi
// için deftere girmiş fatura kalemi varsa yalnız mal girişinde uyarı; düzeltmede, transferde, malzeme seçilmemişken ve fatura
// kalemi yokken uyarı yok (form bugünkü gibi). Uyarı engel değil: formun gönderimi bu işleve bakmaz. Okuma:
// tests/stok-girisi-fatura-uyarisi-db.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { invoiceLineKey, SAME_DAY_INVOICE_TEXT, SAME_DAY_INVOICE_TITLE, SAME_DAY_INVOICE_WARNING, sameDayInvoiceLine } from "../src/lib/stok-defteri/mal-girisi";

const keys = new Set([invoiceLineKey("2026-12-05", 12), invoiceLineKey("2026-12-07", 3)]);

test("anahtar: gün | malzeme kimliği (formun satırındaki metin kimlik de aynı anahtarı verir)", () => {
  assert.equal(invoiceLineKey("2026-12-05", 12), "2026-12-05|12");
  assert.equal(invoiceLineKey("2026-12-05", "12"), invoiceLineKey("2026-12-05", 12));
});

test("mal girişinde aynı gün + aynı malzeme: uyarı; başka gün ya da başka malzeme: yok", () => {
  assert.equal(sameDayInvoiceLine(keys, "giris", "2026-12-05", "12"), true);
  assert.equal(sameDayInvoiceLine(keys, "giris", "2026-12-05", 12), true);
  assert.equal(sameDayInvoiceLine(keys, "giris", "2026-12-06", "12"), false, "başka gün");
  assert.equal(sameDayInvoiceLine(keys, "giris", "2026-12-05", "3"), false, "o gün o malzemenin kalemi yok");
  assert.equal(sameDayInvoiceLine(keys, "giris", "2026-12-07", "3"), true);
});

test("düzeltme ve transfer faturaya bakmaz; malzeme seçilmemiş satırda uyarı yok", () => {
  assert.equal(sameDayInvoiceLine(keys, "duzeltme", "2026-12-05", "12"), false);
  assert.equal(sameDayInvoiceLine(keys, "transfer", "2026-12-05", "12"), false);
  for (const empty of ["", null, undefined]) assert.equal(sameDayInvoiceLine(keys, "giris", "2026-12-05", empty), false);
});

test("fatura kalemi yoksa (faturasız şube, Marina) hiçbir satırda uyarı yok: form bugünkü gibi", () => {
  const none = new Set<string>();
  for (const kind of ["giris", "duzeltme", "transfer"] as const) for (const id of ["", "12", "3"]) assert.equal(sameDayInvoiceLine(none, kind, "2026-12-05", id), false);
});

test("metin sade Türkçe ve engel değil; form uyarıyı yalnız gösterir, gönderimde sormaz", () => {
  // Başlık sonucu söyler (TASARIM.md §4: ≤ 10 sözcük, sonda nokta yok), ikinci satır ne yapılacağını
  assert.equal(SAME_DAY_INVOICE_TITLE, "Bu gün bu malzemenin fatura kalemi deftere girdi");
  assert.ok(SAME_DAY_INVOICE_TITLE.split(" ").length <= 10 && !/[.!?]$/.test(SAME_DAY_INVOICE_TITLE));
  assert.equal(SAME_DAY_INVOICE_TEXT, "Faturalı malı yeniden girmeyin, iki kez sayılır.");
  assert.equal(SAME_DAY_INVOICE_WARNING, "Bu gün bu malzemenin fatura kalemi deftere girdi. Faturalı malı yeniden girmeyin, iki kez sayılır.");
  const form = readFileSync(new URL("../src/app/panel/sayim/mal-girisi/entry-form.tsx", import.meta.url), "utf8");
  const submit = form.slice(form.indexOf("const submit = () => {"), form.indexOf("return (", form.indexOf("const submit = () => {")));
  assert.ok(submit.length > 100, "gönderim işlevi bulundu");
  assert.doesNotMatch(submit, /sameDayInvoiceLine|invoiceKeys/, "gönderim uyarıya bakmaz: kayıt engellenmez");
  assert.match(form, /sameDayInvoiceLine\(invoiceKeys, kind, date, l\.ingredientId\)/, "satırın altında, seçili gün ve türle");
  assert.match(form, /tone="warn" risk="veri" size="sm" className="mt-2" title=\{SAME_DAY_INVOICE_TITLE\} text=\{SAME_DAY_INVOICE_TEXT\}/, "başlık ve metin ayrı, çift sayım riski");
});
