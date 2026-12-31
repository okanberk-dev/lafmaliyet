import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { hataKaydet } from "../src/lib/dil/hata";
import { zodIletisi } from "../src/lib/dil/zod-iletisi";

const ilk = (sema: z.ZodType, girdi: unknown) => {
  const r = sema.safeParse(girdi);
  assert.equal(r.success, false);
  return r.error!.issues[0];
};
const ikisi = (sema: z.ZodType, girdi: unknown) => [zodIletisi(ilk(sema, girdi), "tr"), zodIletisi(ilk(sema, girdi), "en")];

test("kendi iletisi olmayan kural alanın adıyla ve sınırıyla iki dilde yazılır", () => {
  assert.deepEqual(ikisi(z.object({ note: z.string().trim().max(5).nullish() }), { note: "123456" }), ["Not: en çok 5 karakter olabilir.", "Note: at most 5 characters."]);
  assert.deepEqual(ikisi(z.object({ name: z.string().trim().min(1) }), { name: " " }), ["Ad: boş bırakılamaz.", "Name: can’t be empty."]);
  assert.deepEqual(ikisi(z.object({ name: z.string().min(3) }), { name: "a" }), ["Ad: en az 3 karakter olmalı.", "Name: at least 3 characters."]);
  assert.deepEqual(ikisi(z.object({ amount: z.number().max(100_000_000) }), { amount: 2e8 }), ["Tutar: en çok 100.000.000 olabilir.", "Amount: can be at most 100,000,000."]);
  assert.deepEqual(ikisi(z.object({ qty: z.number().positive() }), { qty: 0 }), ["Miktar: 0 değerinden büyük olmalı.", "Quantity: must be more than 0."]);
  assert.deepEqual(ikisi(z.object({ amount: z.number() }), { amount: "x" }), ["Tutar: sayı yazılmalı.", "Amount: enter a number."]);
  assert.deepEqual(ikisi(z.object({ amount: z.number().finite() }), { amount: NaN }), ["Tutar: sayı yazılmalı.", "Amount: enter a number."]);
  assert.deepEqual(ikisi(z.object({ email: z.email() }), { email: "x" }), ["E-posta: yazılışı doğru değil.", "Email: isn’t written correctly."]);
  assert.deepEqual(ikisi(z.object({ unit: z.enum(["kg", "lt"]) }), { unit: "x" }), ["Birim: geçerli değil.", "Unit: isn’t valid."]);
});

test("satırın içindeki alan da adıyla yazılır; adı bilinmeyen alanda uzunluk yine söylenir", () => {
  const satirlar = z.object({ lines: z.array(z.object({ note: z.string().max(3) })).max(2) });
  assert.equal(zodIletisi(ilk(satirlar, { lines: [{ note: "uzun" }] }), "tr"), "Not: en çok 3 karakter olabilir.");
  assert.equal(zodIletisi(ilk(satirlar, { lines: [{ note: "a" }, { note: "a" }, { note: "a" }] }), "tr"), "Bir alan: en çok 2 satır olabilir.");
});

test("kişinin görmediği alanda sayfayı yenilemesi söylenir; zod'un İngilizcesi ve girilen değer hiç çıkmaz", () => {
  const sema = z.object({ id: z.number().int().positive(), branchId: z.string(), tur: z.enum(["a", "b"]), k: z.uuid() });
  for (const girdi of [{ id: "Gizli Ad", branchId: 1, tur: "c", k: "05321234567" }]) {
    for (const issue of sema.safeParse(girdi).error!.issues) {
      assert.equal(zodIletisi(issue, "tr"), "Sayfadaki bilgiler eksik ya da eskimiş. Sayfayı yenileyip yeniden deneyin.");
      assert.match(zodIletisi(issue, "en"), /^The information on this page/);
    }
  }
});

test("şemada yazılı ileti değişmez; İngilizcesi kayıt defterinden gelir", () => {
  const ileti = hataKaydet({ tr: "Deneme alanı gerekli", en: "Test field is required" });
  assert.deepEqual(ikisi(z.object({ note: z.string().min(1, ileti) }), { note: "" }), [ileti, "Test field is required"]);
});
