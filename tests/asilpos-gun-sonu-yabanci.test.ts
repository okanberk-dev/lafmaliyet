// Ana para birimi olmayan şubenin AsilPOS gün sonu (P12; docs/ASILPOS.md › Para birimi, docs/KASA-RAPORU.md › Mobil para):
// otomatik raporun notu şubenin para biriminde, Türkiye'nin cihazları (Pavo banka gün sonu, ÖKC yazarkasa) olmayan şubede
// gelmeyen cihaz eksik sayılmaz ve fotoğraf istenmez, mobil paralı şubede raporun mobil parası AsilPOS'un mobil ödemelerinden
// dolar. Türkiye'nin günü (cihaz bayrağı ve mobil para verilmeden) bugünkü değerleri ve nesneleri üretir: anahtar eklenmez.
// Ayrım şubenin ülkesinden ve özelliklerinden; Kenya sabiti yok. Veritabanıyla uçtan uca: tests/para-sizinti-gun-db.test.ts.
// Çalıştırma: npx tsx --test tests/asilpos-gun-sonu-yabanci.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import type { PosDayZ, PosPayment } from "../src/lib/asilpos/day";
import { asilposPhotoDone, asilposPhotoNeed, photoCheckText, staffAsilposDescriptionOf, staffPhotoLine, ASILPOS_PHOTO_TEXT } from "../src/lib/asilpos/foto";
import { AUTO_FIELDS, autoGaps, autoMissing, autoMobileOf, autoValuesOf, mergeAuto, renderDayEnd, type AutoValues, type DayEndMail } from "../src/lib/asilpos/gun-sonu";
import { turkiyeCihaziOf } from "../src/lib/branch-settings/groups";
import { paraBicimi } from "../src/lib/format";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { ULKELER, VARSAYILAN_ULKE } from "../src/lib/sube-tipi";

const plain = (v: string) => v.replace(/[  ]/g, " ");
/** Türk lirası izi: sembol ya da kısaltma */
const TL_IZI = /₺|\bTL\b/;

const Z: PosDayZ = {
  zNo: 14,
  receipts: 63,
  zTotal: 20_000,
  cash: 12_000,
  card: 5_000,
  mealCard: 0,
  online: 0,
  other: 3_000,
  offRevenue: 250,
  discounts: 100,
  openingCash: 1_500,
  cashOut: 450,
  countedCash: 9_350,
  handedOver: 5_000,
  cashDiff: 0,
  cashIn: 1_300,
  expectedCash: 9_350,
};
const NO_OUTS = { count: 0, total: 0, note: null };
/** Önceki raporun devri açılıştan farklı: not açılış farkını tutarıyla yazar */
const CARRY = { date: "2026-11-21", amount: 1_000 };
const KES = paraBicimi("KES");
const PAYMENTS: PosPayment[] = [
  { name: "Nakit", zField: "cash", channel: null, count: 30, amount: 12_000, kind: "nakit" },
  { name: "Kart", zField: "card", channel: null, count: 20, amount: 5_000, kind: "kart" },
  { name: "M-Pesa", zField: "other", channel: null, count: 9, amount: 2_500, kind: "mobil" },
  { name: "Havale", zField: "other", channel: null, count: 1, amount: 500, kind: "havale" },
];
/** Ülkesi TR olmayan her şube (bugün Kenya); tablodan, sabit yazılmadan */
const YABANCI_ULKELER = Object.values(ULKELER).filter((u) => u.kod !== VARSAYILAN_ULKE);

test("cihaz ayrımı ülkeden: TR ve profili okunmamış şube Türkiye'nin cihazlarını bekler, öbür ülkeler beklemez", () => {
  assert.equal(turkiyeCihaziOf("TR"), true);
  assert.equal(turkiyeCihaziOf(null), true, "şube okunamadıysa bugünkü davranış");
  assert.equal(turkiyeCihaziOf(undefined), true);
  assert.ok(YABANCI_ULKELER.length > 0);
  for (const u of YABANCI_ULKELER) assert.equal(turkiyeCihaziOf(u.kod), false, u.kod);
});

test("Türkiye: cihaz bayrağı ve mobil para verilmeden değerler bugünkü gibi (true ile aynı; mobileMoney anahtarı yok)", () => {
  const base = autoValuesOf("2026-11-22", Z, NO_OUTS, CARRY, ANA_PARA_BICIMI);
  const acik = autoValuesOf("2026-11-22", Z, NO_OUTS, CARRY, ANA_PARA_BICIMI, { turkiyeCihazi: true }, 0, false, null);
  assert.equal(JSON.stringify(acik), JSON.stringify(base), "aynı anahtarlar, aynı sıra, aynı değerler");
  assert.ok(!("mobileMoney" in base));
  assert.deepEqual(Object.keys(base).sort(), [...AUTO_FIELDS].sort(), "anahtarlar yalnız AUTO_FIELDS");
  assert.match(String(base.note), /Banka POS: AsilPOS'tan Pavo gün sonu gelmedi/);
  assert.match(String(base.note), /Yazarkasa: AsilPOS'ta cihaz belgesi yok/);
  assert.match(plain(String(base.note)), /₺/, "Türkiye'nin notu Türk lirasıyla");
  assert.deepEqual(autoMissing(Z, {}, { attached: 0 }), ["bankPos", "okc", "photo"]);
  assert.deepEqual(autoMissing(Z, { turkiyeCihazi: true }, { attached: 0 }), ["bankPos", "okc", "photo"]);
});

test("Türkiye: birleştirme mobil parasız bugünkü gibi (alan listesi AUTO_FIELDS, nesnelerde anahtar yok)", () => {
  const last = autoValuesOf("2026-11-22", Z, NO_OUTS, null, ANA_PARA_BICIMI);
  const next = autoValuesOf("2026-11-22", { ...Z, zTotal: 21_000, cash: 13_000 }, NO_OUTS, null, ANA_PARA_BICIMI);
  const current: AutoValues = { ...last, note: "elle" };
  const m = mergeAuto(current, last, next);
  assert.deepEqual(m.changed, ["zTotal", "cash"]);
  assert.deepEqual(m.kept, ["note"]);
  assert.ok(!("mobileMoney" in m.values) && !("mobileMoney" in m.auto));
  assert.equal(JSON.stringify(Object.keys(m.values)), JSON.stringify(Object.keys(current)), "değerlerin anahtar sırası değişmez");
});

test("yabancı şube: not şubenin para biriminde, Pavo ve yazarkasa boşluğu yok; eksik yok, fotoğraf istenmez", () => {
  const device = { turkiyeCihazi: false };
  const v = autoValuesOf("2026-11-22", Z, NO_OUTS, CARRY, KES, device);
  const note = plain(String(v.note));
  assert.doesNotMatch(note, TL_IZI);
  assert.doesNotMatch(note, /Pavo|Yazarkasa/);
  assert.match(note, /500 KES/, "açılış farkı şilinle");
  assert.deepEqual(autoGaps(Z, device), []);
  assert.deepEqual(autoMissing(Z, device), []);
  assert.deepEqual(autoMissing(Z, device, { attached: 0 }), [], "fotoğraf istenmez: fotoğrafsız gün tamam");
  assert.deepEqual(autoMissing({ ...Z, countedCash: null }, device), ["countedCash"], "sayım yine eksik");
  assert.equal(v.bankPos, null);
  assert.equal(v.okcTotal, null);
});

test("yabancı şube: cihaz gelirse bugünkü kural işler (boşluk ve fotoğraf)", () => {
  const okc = { provider: "pavo" as const, docs: 4, total: 1_190, zReport: false };
  const device = { turkiyeCihazi: false, okc: okc as never };
  const need = asilposPhotoNeed({ bankPos: { ok: true, total: 995 } as never, okc: null, turkiyeCihazi: false });
  assert.equal(need.count, 1);
  assert.ok(!("istenmez" in need), "cihaz belgesi gelince fotoğraf istenir");
  assert.deepEqual(autoGaps(Z, device), [], "gelen yazarkasanın Z no'su istenmiyorsa boşluk yok");
});

test("fotoğraf: Türkiye'nin istenen-0 hâli 'bekleniyor' (tamam değil), yabancı şubenin istenmez hâli tamam", () => {
  const tr = asilposPhotoNeed({ bankPos: null, okc: null });
  assert.deepEqual(tr, { slip: false, z: false, count: 0 }, "Türkiye'nin nesnesi bugünkü gibi");
  assert.deepEqual(asilposPhotoNeed({ bankPos: null, okc: null, turkiyeCihazi: true }), tr);
  assert.equal(asilposPhotoDone(tr, 0, null), false);
  assert.equal(staffPhotoLine(tr, 0, null), ASILPOS_PHOTO_TEXT.waiting);
  const ke = asilposPhotoNeed({ bankPos: null, okc: null, turkiyeCihazi: false });
  assert.deepEqual(ke, { slip: false, z: false, count: 0, istenmez: true });
  assert.equal(asilposPhotoDone(ke, 0, null), true);
  assert.equal(staffPhotoLine(ke, 0, null), ASILPOS_PHOTO_TEXT.istenmez);
  assert.doesNotMatch(photoCheckText(null, ke, 0), /Pavo/);
  assert.doesNotMatch(String(staffAsilposDescriptionOf({ auto: true, need: ke })), /Pavo|yazarkasa/i);
  assert.doesNotMatch(String(staffAsilposDescriptionOf({ auto: false, need: ke })), /Pavo|yazarkasa/i);
});

test("mobil para: AsilPOS'un mobil ödemelerinin toplamı; Diğer'i aşarsa yazılmaz, not nedenini şubenin parasıyla söyler", () => {
  assert.deepEqual(autoMobileOf(PAYMENTS, 3_000, KES), { value: 2_500, note: null });
  assert.deepEqual(autoMobileOf(PAYMENTS.filter((p) => p.kind !== "mobil"), 3_000, KES), { value: 0, note: null }, "mobil ödeme yoksa 0");
  const asan = autoMobileOf(PAYMENTS, 2_000, KES);
  assert.equal(asan.value, null);
  assert.match(plain(String(asan.note)), /2\.500 KES/);
  assert.doesNotMatch(String(asan.note), TL_IZI);
  const v = autoValuesOf("2026-11-22", Z, NO_OUTS, null, KES, { turkiyeCihazi: false }, 0, false, PAYMENTS);
  assert.equal(v.mobileMoney, 2_500);
  const w = autoValuesOf("2026-11-22", { ...Z, other: 2_000 }, NO_OUTS, null, KES, { turkiyeCihazi: false }, 0, false, PAYMENTS);
  assert.equal(w.mobileMoney, null);
  assert.match(plain(String(w.note)), /Mobil para yazılmadı/);
});

test("mobil para birleştirmede: boş kayıtlı değer 0 sayılır, otomatik değer güncellenir; elle düzeltilen korunur", () => {
  const last = autoValuesOf("2026-11-22", Z, NO_OUTS, null, KES, { turkiyeCihazi: false }, 0, false, []);
  assert.equal(last.mobileMoney, 0);
  const next = autoValuesOf("2026-11-22", Z, NO_OUTS, null, KES, { turkiyeCihazi: false }, 0, false, PAYMENTS);
  // Eski otomatik değerde anahtar yok (P12'den önce yazılmış gün), rapor boş (mobileMoneyOf 0)
  const { mobileMoney: _drop, ...eski } = last;
  void _drop;
  const a = mergeAuto({ ...eski, mobileMoney: 0 }, eski as AutoValues, next);
  assert.deepEqual(a.changed, ["mobileMoney"]);
  assert.equal(a.values.mobileMoney, 2_500);
  assert.equal(a.auto.mobileMoney, 2_500);
  // Yönetici 1.000 yazdı: sonraki otomatik değer ezmez
  const b = mergeAuto({ ...last, mobileMoney: 1_000 }, last, next);
  assert.deepEqual(b.kept, ["mobileMoney"]);
  assert.equal(b.values.mobileMoney, 1_000);
  // Aşan gün (null): kayıtlı değere dokunulmaz
  const asan = autoValuesOf("2026-11-22", { ...Z, other: 2_000 }, NO_OUTS, null, KES, { turkiyeCihazi: false }, 0, false, PAYMENTS);
  const c = mergeAuto({ ...next, mobileMoney: 2_500 }, next, asan);
  assert.ok(!c.changed.includes("mobileMoney") && !c.kept.includes("mobileMoney"));
  assert.equal(c.values.mobileMoney, 2_500);
});

test("gün sonu e-postası: yabancı şubede cihaz bölümü yok (Pavo ve yazarkasa boşluk değil), tutarlar şubenin parasıyla", () => {
  const m: DayEndMail = {
    branchName: "Şube",
    date: "2026-11-22",
    para: KES,
    z: Z,
    payments: PAYMENTS,
    ikram: [],
    values: null,
    missing: [],
    report: "auto",
    corrected: false,
    yesterday: { date: "2026-11-21", zTotal: null },
    lastWeek: { date: "2026-11-15", zTotal: null },
    online: null,
    link: "https://ladmin.test/panel/kasa?gun=2026-11-22",
    bankPos: null,
    okc: null,
    turkiyeCihazi: false,
    photo: { need: asilposPhotoNeed({ bankPos: null, okc: null, turkiyeCihazi: false }), attached: 0, check: null },
  };
  const e = renderDayEnd(m);
  for (const t of [e.subject, plain(e.text), e.html]) {
    assert.doesNotMatch(t, TL_IZI);
    assert.doesNotMatch(t, /Pavo|Yazarkasa|Cihazlar ve fotoğraf/);
  }
  assert.match(plain(e.text), /20\.000 KES/);
  // Türkiye: aynı e-posta bayraksız bugünkü cihaz bölümünü yazar
  const tr = plain(renderDayEnd({ ...m, para: ANA_PARA_BICIMI, turkiyeCihazi: undefined, photo: { need: asilposPhotoNeed({ bankPos: null, okc: null }), attached: 0, check: null } }).text);
  assert.match(tr, /Banka POS: boş · Banka POS: AsilPOS'tan Pavo gün sonu gelmedi/);
  assert.match(tr, /Yazarkasa: AsilPOS'ta cihaz belgesi yok/);
  assert.match(tr, /Fotoğraf: bekleniyor \(Pavo gün sonu henüz gelmedi\)/);
});

test("mobil para birleşmiş raporun Diğer'ini aşmaz: Diğer elle düşürülmüşken yeni mobil para yazılmaz, korunan sayılır", () => {
  // İnceleme (16 Aralık 2026): ilk otomatik rapor Diğer 3.000, mobil 1.000; yönetici Diğer'i 1.500'e düşürdü; kasa günü
  // mobil 2.500 ile yeniden gönderdi. Yazılsaydı rapor 0 ≤ mobil ≤ Diğer kuralını bozar, sonraki her elle kayıt reddedilirdi
  const device = { turkiyeCihazi: false };
  const odeme = (mobil: number, havale: number): PosPayment[] => [
    { name: "M-Pesa", zField: "other", channel: null, count: 1, amount: mobil, kind: "mobil" } as PosPayment,
    { name: "Havale", zField: "other", channel: null, count: 1, amount: havale, kind: "havale" } as PosPayment,
  ];
  const ilk = autoValuesOf("2026-12-10", Z, NO_OUTS, null, KES, device, 0, false, odeme(1_000, 2_000));
  assert.equal(ilk.mobileMoney, 1_000);
  const current: AutoValues = { ...ilk, other: 1_500 };
  const yeni = autoValuesOf("2026-12-10", Z, NO_OUTS, null, KES, device, 0, false, odeme(2_500, 500));
  const m = mergeAuto(current, ilk, yeni);
  assert.equal(m.values.other, 1_500, "elle düşürülen Diğer korunur");
  assert.equal(m.values.mobileMoney, 1_000, "mobil para kayıtlı değerde kalır");
  assert.deepEqual(m.kept.sort(), ["mobileMoney", "other"]);
  assert.ok(!m.changed.includes("mobileMoney"));
  assert.equal(m.auto.mobileMoney, 1_000, "sonraki karşılaştırma eski otomatik değerle (yeniden gelirse yine denenir)");
  // Diğer elle düşürülmemişse yeni mobil para yazılır (bugünkü yol)
  const n = mergeAuto(ilk, ilk, yeni);
  assert.equal(n.values.mobileMoney, 2_500);
  assert.ok(n.changed.includes("mobileMoney"));
});
