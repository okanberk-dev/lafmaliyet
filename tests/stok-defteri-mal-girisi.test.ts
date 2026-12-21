// Sürekli stok: mal girişi ve düzeltme (ST1-4; docs/STOK-DEFTERI.md › Mal girişi; tasarım docs/planlar/surekli-stok.md §9.2,
// §9.4) saf kuralları: satırın denetimi, malzemenin kendi birimine çeviri, deftere giren hareketler, tutarsız girişin son
// alış fiyatı ve FIFO yürüyüşündeki etkisi; formun bu cihazdaki taslağı (yarım kalan mal girişi). Veritabanlı:
// tests/stok-defteri-mal-girisi-db.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { moveSourceText, onHand, type LedgerOpening } from "../src/lib/stok-defteri";
import type { StockSheet } from "../src/lib/calc/engine";
import { buildPeriodReport } from "../src/lib/stok-defteri";
import { baseQtyOf, entryLineIssue, entryMoves, entryRef, entryUnits, stockEntryLineSchema, withEntryCosts, type StockEntryRow } from "../src/lib/stok-defteri/mal-girisi";
import {
  droppedEntryLinesText,
  entryDraftJson,
  entryDraftKey,
  entryDraftOf,
  entryDraftTitle,
  entryLeaveText,
  parseEntryDraft,
  REPEATED_ENTRY_TEXT,
  restoreEntryDraft,
  staleEntryDraftKeys,
  type EntryDraft,
} from "../src/lib/stok-defteri/mal-girisi-taslak";

const row = (o: Partial<StockEntryRow> & Pick<StockEntryRow, "id" | "qty">): StockEntryRow => ({ date: "2026-12-03", kind: "giris", ingredientId: 1, amount: null, voidedAt: null, ...o });

test("satır: girilen birimden kendi birimine; mal girişinde eksi yok; düzeltmede tutar yok", () => {
  assert.equal(baseQtyOf({ qty: 2, factor: 1000 }), 2000);
  assert.equal(baseQtyOf({ qty: 3, factor: 1 }), 3);
  assert.equal(entryLineIssue("giris", { qty: -1 }), "Mal girişinde miktar sıfırdan büyük olmalı");
  assert.equal(entryLineIssue("giris", { qty: 2, amount: 100 }), null);
  assert.equal(entryLineIssue("duzeltme", { qty: -2 }), null);
  assert.match(entryLineIssue("duzeltme", { qty: 2, amount: 10 }) ?? "", /Düzeltmeye tutar yazılmaz/);
  assert.equal(stockEntryLineSchema.safeParse({ ingredientId: 1, qty: 0, unit: "KG", factor: 1000 }).success, false, "sıfır miktar");
  assert.equal(stockEntryLineSchema.safeParse({ ingredientId: 1, qty: 1, unit: "KG", factor: 1000, amount: -5 }).success, false, "eksi tutar");
});

test("hareketler: tutarlı giriş birim maliyetle, tutarsız giriş ve artı düzeltme tahmini, eksi düzeltme çıkış; iptal ve aralık dışı girmez", () => {
  const m = entryMoves(
    [
      row({ id: 1, qty: 2000, amount: 600 }),
      row({ id: 2, qty: 1000 }),
      row({ id: 3, kind: "duzeltme", qty: -500 }),
      row({ id: 4, kind: "duzeltme", qty: 250 }),
      row({ id: 5, qty: 999, voidedAt: new Date() }),
      row({ id: 6, qty: 999, date: "2026-11-30" }),
      row({ id: 7, qty: 999, date: "2026-12-09" }),
      row({ id: 8, ingredientId: 2, qty: 24, amount: 120 }),
    ],
    "2026-12-01",
    "2026-12-08",
  );
  assert.deepEqual(m.get(1), [
    { date: "2026-12-03", kind: "giris", qty: 2000, unitCost: 0.3, ref: entryRef(1) },
    { date: "2026-12-03", kind: "giris", qty: 1000, ref: entryRef(2), estimated: true },
    { date: "2026-12-03", kind: "duzeltme", qty: -500, ref: entryRef(3) },
    { date: "2026-12-03", kind: "duzeltme", qty: 250, ref: entryRef(4), estimated: true },
  ]);
  assert.deepEqual(m.get(2), [{ date: "2026-12-03", kind: "giris", qty: 24, unitCost: 5, ref: entryRef(8) }]);
  assert.equal(moveSourceText(entryRef(7)), "Mal girişi / düzeltme #7");
});

test("son alış fiyatı: önceki en yeni girişin birim maliyeti; yoksa ay sonu fiyatı; FIFO bakiyesi ve değeri", () => {
  const filled = withEntryCosts(
    [
      { date: "2026-12-01", kind: "baslangic", qty: 1000, unitCost: 0.4 },
      { date: "2026-12-02", kind: "giris", qty: 500, estimated: true, ref: "giris:1" },
      { date: "2026-12-03", kind: "fatura", qty: 1000, unitCost: 0.3 },
      { date: "2026-12-04", kind: "duzeltme", qty: 100, estimated: true, ref: "giris:2" },
      { date: "2026-12-05", kind: "satis", qty: -300 },
    ],
    0.5,
  );
  assert.equal(filled[1].unitCost, 0.4, "başlangıç katmanının fiyatı");
  assert.equal(filled[3].unitCost, 0.3, "faturanın fiyatı");
  assert.equal(filled[4].unitCost, undefined, "çıkışa fiyat yazılmaz");
  assert.equal(withEntryCosts([{ date: "2026-12-02", kind: "giris", qty: 5, estimated: true }], 0.7)[0].unitCost, 0.7, "hiç giriş yoksa ay sonu fiyatı");

  // Eldeki stok: 2 KG başlangıç (0,4) + 1 KG tutarsız giriş (son alış 0,4) − 0,5 KG düzeltme
  const opening: LedgerOpening = {
    startsOn: "2026-12-01",
    value: 800,
    extras: [],
    lines: [{ ingredientId: 1, name: "Kahve", group: "KAHVE", unit: "gr", factor: 1000, countUnit: "KG", qty: 2000, value: 800, fallbackUnit: 0.5, layers: [{ qty: 2000, unitCost: 0.4, date: "2026-12-01", kind: "baslangic", ref: null, estimated: false }] }],
  } as unknown as LedgerOpening;
  const moves = entryMoves([row({ id: 1, qty: 1000 }), row({ id: 2, kind: "duzeltme", qty: -500, date: "2026-12-04" })], "2026-12-01", "2026-12-08");
  const [l] = onHand(opening, moves);
  assert.equal(l.qty, 2500);
  assert.ok(Math.abs(l.value - 1000) < 1e-9, `değer ${l.value}`);
  assert.equal(l.inCountQty, 1);
  assert.equal(l.outCountQty, 0.5);
});

test("birimler: sayım birimi önce, kendi birimi çarpan 1 ile; sayım birimi çarpanı 1 ise tek seçenek", () => {
  assert.deepEqual(entryUnits({ unit: "gr", countUnit: "KG" }), [{ unit: "KG", factor: 1000 }, { unit: "gr", factor: 1 }]);
  assert.deepEqual(entryUnits({ unit: "ml", countUnit: null }), [{ unit: "LT", factor: 1000 }, { unit: "ml", factor: 1 }]);
  assert.equal(entryUnits({ unit: "adet", countUnit: "ADET" }).length, 1);
});

test("geçmiş dönem raporu: düzeltme ayrı sütunda, işaretli; beklenen = açılış + giren − düşen ± düzeltme", () => {
  const opening = {
    startsOn: "2026-12-01",
    value: 1000,
    extras: [],
    lines: [{ ingredientId: 1, name: "Kahve", group: "KAHVE", unit: "gr", factor: 1000, countUnit: "KG", qty: 2000, value: 1000, fallbackUnit: 0.5, layers: [{ qty: 2000, unitCost: 0.5, date: "2026-12-01", kind: "baslangic", ref: null, estimated: false }] }],
  } as unknown as LedgerOpening;
  const after = { groups: [{ lines: [{ ingredient: { id: 1 }, qty: 1.5, factor: 1000, amount: 750 }] }] } as unknown as StockSheet;
  const moves = entryMoves([row({ id: 1, kind: "duzeltme", qty: -500, date: "2026-12-05" })], "2026-12-01", "2026-12-31");
  const r = buildPeriodReport({ opening, after, moves, to: "2026-12-31" });
  const [l] = r.lines;
  assert.equal(l.opening, 2);
  assert.equal(l.inflow, 0);
  assert.equal(l.adjusted, -0.5);
  assert.equal(l.expected, 1.5);
  assert.equal(l.opening + l.inflow - l.sold - l.wasted + l.adjusted, l.expected, "sütunlar beklenene toplanır");
  assert.equal(l.diff, 0);
});

// ---------------------------------------------------------------- Formun bu cihazdaki taslağı (yarım kalan mal girişi)
// docs/STOK-DEFTERI.md › Mal girişi › Yarım kalan mal girişi; src/lib/stok-defteri/mal-girisi-taslak.ts

const who = { userId: 7, branch: "marina", day: "2026-12-21" };
const form = {
  kind: "giris",
  ...who,
  date: "2026-12-21",
  lines: [
    { ingredientId: "12", qty: "2", unit: "KG", amount: "740,50" },
    { ingredientId: "", qty: "", unit: "", amount: "" },
    { ingredientId: "15", qty: "", unit: "", amount: "" },
    { ingredientId: "", qty: "3", unit: "", amount: "" },
  ],
  supplier: "Toptancı Ali",
  note: "Kapıda teslim",
  invoiceId: "",
  clientKey: "0b6c7c3e-1d2a-4f7a-9a1e-5f1c2d3e4f50",
};
const AT = "2026-12-21T09:14:00.000Z";

test("taslak: anahtar kişi + şube + iş günü; başka kişi, şube ya da gün başka anahtar", () => {
  assert.equal(entryDraftKey(who), "laf:mal-girisi-taslak:7:marina:2026-12-21");
  assert.notEqual(entryDraftKey(who), entryDraftKey({ ...who, userId: 8 }), "ortak telefonda başka kişi");
  assert.notEqual(entryDraftKey(who), entryDraftKey({ ...who, branch: "tuzla" }), "başka şube");
  assert.notEqual(entryDraftKey(who), entryDraftKey({ ...who, day: "2026-12-20" }), "dünkü iş günü");
});

test("taslak: yaz-oku; yalnız dolu satırlar, tedarikçi, not, gün ve gönderim anahtarı geri gelir", () => {
  const d = entryDraftOf(form);
  assert.ok(d, "yazılacak taslak var");
  const back = parseEntryDraft(entryDraftJson({ ...d, at: AT }), who);
  assert.ok(back, "taslak okunur");
  assert.deepEqual(back.lines, [
    { ingredientId: "12", qty: "2", unit: "KG" },
    { ingredientId: "15", qty: "", unit: "" },
    { ingredientId: "", qty: "3", unit: "" },
  ]);
  assert.deepEqual([back.supplier, back.note, back.date, back.invoiceId, back.at], ["Toptancı Ali", "Kapıda teslim", "2026-12-21", null, AT]);
  assert.equal(back.clientKey, form.clientKey, "gönderim anahtarı korunur: yanıtı gelmeyen kayıt ikinci kez yazılmaz");
});

test("taslak: tutar taslağa hiç yazılmaz (satırda dursa da); boş form ve düzeltme / transfer taslak tutmaz", () => {
  const d = entryDraftOf(form);
  assert.ok(d);
  // Satıra tutar eklenmiş gelse de (yapısal tür fazlasını kabul eder) metne geçmez
  const json = entryDraftJson({ ...d, lines: d.lines.map((l) => ({ ...l, amount: "740,50" })), at: AT } as EntryDraft);
  assert.doesNotMatch(json, /740|amount|tutar/i, "alış tutarı ortak cihazın deposunda kalmaz");
  assert.deepEqual(Object.keys(JSON.parse(json) as object).sort(), ["d", "f", "g", "k", "l", "not", "s", "t", "ted", "u"]);
  assert.equal(entryDraftOf({ ...form, kind: "duzeltme" }), null, "düzeltme taslak tutmaz");
  assert.equal(entryDraftOf({ ...form, kind: "transfer" }), null, "transfer taslak tutmaz");
  const amountOnly = [{ ingredientId: "", qty: " ", unit: "", amount: "50" }];
  assert.equal(entryDraftOf({ ...form, lines: amountOnly, supplier: " ", note: "" }), null, "yalnız tutar yazılmış satır taslak açmaz");
  assert.equal(entryDraftOf({ ...form, lines: [], supplier: "", note: "", invoiceId: "4" }), null, "fatura seçimi tek başına taslak açmaz");
  assert.equal(entryDraftOf({ ...form, invoiceId: "4" })?.invoiceId, 4, "bağlı fatura seçimi taslakta");
});

test("taslak: başka kişinin, şubenin ya da iş gününün taslağı okunmaz; bozuk ve boş kayıt da", () => {
  const d = entryDraftOf(form);
  assert.ok(d);
  const json = entryDraftJson({ ...d, at: AT });
  assert.equal(parseEntryDraft(json, { ...who, userId: 8 }), null, "başka kişi (ortak telefon)");
  assert.equal(parseEntryDraft(json, { ...who, branch: "tuzla" }), null, "başka şube");
  assert.equal(parseEntryDraft(json, { ...who, day: "2026-12-22" }), null, "bayat gün: iş günü değişti");
  assert.equal(parseEntryDraft("{bozuk", who), null);
  assert.equal(parseEntryDraft("[]", who), null);
  assert.equal(parseEntryDraft("null", who), null);
  assert.equal(parseEntryDraft(null, who), null);
  assert.equal(parseEntryDraft(JSON.stringify({ u: "7", s: "marina", g: "2026-12-21", l: [{ i: "12", q: "2", b: "KG" }] }), who), null, "kimlik metin: başka kişi sayılır");
  assert.equal(parseEntryDraft(entryDraftJson({ ...d, lines: [], supplier: "", note: " ", at: AT }), who), null, "boş taslak bant çıkarmaz");
  // Bozuk satır ve alan atılır, öteki yazılanlar kalır
  const odd = JSON.parse(json) as Record<string, unknown>;
  odd.l = [null, "x", [1], { i: 12, q: "1" }, { i: "abc", q: "" }, { i: "12", q: 5, b: "KG" }, { i: "15", q: "1,5", b: "KG", tutar: 99 }];
  odd.f = "4";
  odd.k = "kisa";
  odd.d = "dün";
  const back = parseEntryDraft(JSON.stringify(odd), who);
  assert.ok(back);
  assert.deepEqual(back.lines, [
    { ingredientId: "", qty: "1", unit: "" },
    { ingredientId: "12", qty: "", unit: "KG" },
    { ingredientId: "15", qty: "1,5", unit: "KG" },
  ]);
  assert.deepEqual([back.invoiceId, back.clientKey, back.date], [null, null, "2026-12-21"]);
  // Bir kaydın satır sınırından fazlası okunmaz
  const many = entryDraftJson({ ...d, lines: Array.from({ length: 60 }, (_, i) => ({ ingredientId: String(i + 1), qty: "1", unit: "" })), at: AT });
  assert.equal(parseEntryDraft(many, who)?.lines.length, 40);
});

test("taslak: bayat temizlik iş günü bugünden eski ve bozuk anahtarları siler; bugünkülere ve öbür anahtarlara dokunmaz", () => {
  const keys = [
    entryDraftKey(who),
    entryDraftKey({ ...who, userId: 9, branch: "tuzla" }),
    entryDraftKey({ ...who, day: "2026-12-20" }),
    entryDraftKey({ userId: 3, branch: "nairobi", day: "2026-11-30" }),
    "laf:mal-girisi-taslak:bozuk",
    "laf:mal-girisi-taslak:x:marina:2026-12-21",
    "laf:kasa-taslak:marina:2026-12-01",
    "laf:sayim-taslak:marina:2026-11",
    "tema",
  ];
  assert.deepEqual(staleEntryDraftKeys(keys, "2026-12-21"), [
    entryDraftKey({ ...who, day: "2026-12-20" }),
    entryDraftKey({ userId: 3, branch: "nairobi", day: "2026-11-30" }),
    "laf:mal-girisi-taslak:bozuk",
    "laf:mal-girisi-taslak:x:marina:2026-12-21",
  ]);
});

test("taslak: geri yüklemede listede olmayan malzemenin satırı düşer ve sayılır; birim yoksa boş; fatura ve gün yalnız yöneticide", () => {
  const ingredients = new Map([
    ["12", { units: [{ unit: "KG" }, { unit: "gr" }] }],
    ["15", { units: [{ unit: "ADET" }] }],
  ]);
  const draft: EntryDraft = {
    ...who,
    date: "2026-12-19",
    lines: [
      { ingredientId: "12", qty: "2", unit: "KG" },
      { ingredientId: "99", qty: "4", unit: "KG" },
      { ingredientId: "15", qty: "6", unit: "KG" },
      { ingredientId: "", qty: "3", unit: "" },
    ],
    supplier: "Toptancı Ali",
    note: "",
    invoiceId: 4,
    clientKey: form.clientKey,
    at: AT,
  };
  const admin = restoreEntryDraft(draft, { ingredients, invoices: [4, 5], admin: true, today: "2026-12-21" });
  assert.ok(admin);
  assert.deepEqual(admin.lines, [
    { ingredientId: "12", qty: "2", unit: "KG" },
    { ingredientId: "15", qty: "6", unit: "" },
    { ingredientId: "", qty: "3", unit: "" },
  ]);
  assert.equal(admin.dropped, 1, "silinen malzemenin satırı");
  assert.equal(droppedEntryLinesText(admin.dropped), "Malzemesi artık listede olmayan 1 satır geri yüklenmez.");
  assert.deepEqual([admin.invoiceId, admin.date, admin.clientKey], [4, "2026-12-19", form.clientKey]);
  // Fatura artık seçilemiyor (kalemleri geldi, başkası bağladı) ya da gün yazılamıyor: formunki kalır
  const gone = restoreEntryDraft({ ...draft, date: "2026-09-01" }, { ingredients, invoices: [5], admin: true, today: "2026-12-21" });
  assert.deepEqual([gone?.invoiceId, gone?.date], [null, null]);
  // Personel (ya da yetkisi düşen kişi): fatura seçimi ve geçmiş gün gelmez
  const staff = restoreEntryDraft(draft, { ingredients, invoices: [], admin: false, today: "2026-12-21" });
  assert.deepEqual([staff?.invoiceId, staff?.date, staff?.clientKey], [null, null, form.clientKey]);
  // Geri yüklenecek bir şey kalmadıysa bant yok
  assert.equal(restoreEntryDraft({ ...draft, lines: [{ ingredientId: "99", qty: "1", unit: "" }], supplier: "" }, { ingredients, invoices: [], admin: false, today: "2026-12-21" }), null);
  assert.equal(entryDraftTitle(3), "Yarım kalan mal girişi: 3 kalem");
  assert.equal(entryDraftTitle(0), "Yarım kalan mal girişi");
});

test("taslak: çıkış penceresi taslak duruyorsa kalır der, durmuyorsa (düzeltme, transfer, gizli pencere) kaybolur der", () => {
  assert.deepEqual(entryLeaveText(true).tone, "primary");
  assert.match(entryLeaveText(true).description, /Bu cihazda kalır/);
  assert.deepEqual([entryLeaveText(false).tone, entryLeaveText(false).confirmLabel], ["danger", "Kaydetmeden çık"]);
  assert.match(entryLeaveText(false).description, /kaybolur/);
  assert.doesNotMatch(entryLeaveText(true).description, /Tutar/);
  assert.match(entryLeaveText(true, true).description, /Tutarlar taslakta tutulmaz/, "yöneticinin yazdığı tutar kalmaz, söylenir");
});

test("taslak: form kişi, şube ve iş günüyle kurulu; kayıtta ve Sil'de silinir, gönderim gövdesine dokunulmaz", () => {
  const src = readFileSync(new URL("../src/app/panel/sayim/mal-girisi/entry-form.tsx", import.meta.url), "utf8");
  assert.match(src, /const draftKey = entryDraftKey\(\{ userId, branch: branchId, day: today \}\);/);
  assert.match(src, /const \[leaveHref, setLeaveHref\] = useLeaveGuard\(dirty, BRANCH_LEAVE\);/);
  // Başarılı kayıt taslağı siler (formu sıfırlamadan önce); "Sil" de
  assert.match(src, /if \(!r\.ok\) return void setError\(r\.error\);\n\s*forgetDraft\(\);/);
  assert.match(src, /onClick=\{forgetDraft\}>\s*Sil/);
  // Geri yükleme gönderim anahtarını taslaktakiyle değiştirir
  assert.match(src, /if \(back\.clientKey\) setClientKey\(back\.clientKey\);/);
  // Gönderim gövdesi taslaktan önceki hâliyle aynı
  const submit = src.slice(src.indexOf("const submit = () => {"), src.indexOf("run(async () => {", src.indexOf("const submit = () => {")));
  assert.doesNotMatch(submit, /draft|Draft/, "doğrulama taslağa bakmaz");
  assert.match(src, /addStockEntries\(\{ kind, date, lines: parsed, supplier: supplier\.trim\(\) \|\| null, note: why \|\| null, clientKey, branchId, invoiceId: kind === "giris" && invoiceId \? Number\(invoiceId\) : null \}\)/);
  const page = readFileSync(new URL("../src/app/panel/sayim/mal-girisi/page.tsx", import.meta.url), "utf8");
  assert.match(page, /key=\{`\$\{branch\.id\}:\$\{today\}`\}/, "şube ya da gün değişince form baştan kurulur");
  assert.match(page, /userId=\{user\.id\}/);
});

test("taslak: aynı gönderimin ikinci kez gelişi kullanıcıya sonradan eklenen satırların yazılmadığını açıkça söyler", () => {
  assert.match(REPEATED_ENTRY_TEXT, /ikinci kez yazmamak/);
  assert.match(REPEATED_ENTRY_TEXT, /eklediyseniz ya da değiştirdiyseniz onlar kaydedilmedi/);
  assert.match(REPEATED_ENTRY_TEXT, /Son kayıtlar/);
  const form = readFileSync("src/app/panel/sayim/mal-girisi/entry-form.tsx", "utf8");
  assert.match(form, /toast\.warning\("Bu kayıt zaten yazılmıştı", \{ description: REPEATED_ENTRY_TEXT/);
});
