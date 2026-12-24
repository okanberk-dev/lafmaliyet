// TK1 (30 Kasım 2026, keşif KT2): Tuzla'nın kasası gün sonunda yazarkasayı `provider: "tokenkablo"` ve `zReport: true` ile
// gönderir (Beko: Token altyapılı, kablolu; Z ve gün sonu komutu yok, personel Z'yi elle alır). Panel yalnız pavo ve
// tokenx'i kabul ediyordu ve `soft()` hatalı alanı sessizce düştüğü için yazarkasa alanının tamamı kayboluyordu.
// Bu dosya saf kuralları sınar; veritabanıyla uçtan uca tests/asilpos-gun-sonu-tam-db.test.ts › Tuzla'nın Beko'su.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { dayTasks, eveningCashText, type CashLite, type DayFacts } from "../src/app/panel/bugun/logic";
import { isBekoOkc, OKC_PROVIDERS, okcPrintsOwnZ, okcSchema, parsePosDay, type BankPos, type PosDayZ, type PosOkc } from "../src/lib/asilpos/day";
import { ASILPOS_PHOTO_TEXT, ASILPOS_STAFF_BEFORE_DAY_END_TEXT, ASILPOS_STAFF_BEFORE_DAY_END_TEXT_BEKO, asilposPhotoLabel, asilposPhotoNeed, photoCheckText, staffAsilposDescriptionOf, staffAutoNote, staffBeforeDayEndTextOf, staffPhotoLine } from "../src/lib/asilpos/foto";
import { autoGaps, autoMissing, autoNote, bankPosAuto, GAP_TEXT, missingLabelOf, MISSING_LABEL } from "../src/lib/asilpos/gun-sonu";
import { OKC_SOFTWARE_Z_ASILPOS_TEXT, OKC_SOFTWARE_Z_BEKO_TEXT, OKC_SOFTWARE_Z_PAVO_TEXT, okcReadingOnAsilposDay } from "../src/lib/photo-read/okc";
import type { CashReading } from "../src/lib/photo-read/kasa";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { zilMetin } from "../src/lib/zil-metin";

const DAY = "2026-11-24";
const NOW = new Date("2026-11-25T00:30:00+03:00");

const Z: PosDayZ = {
  zNo: 3,
  receipts: 11,
  zTotal: 3_098,
  cash: 1_315,
  card: 1_088,
  mealCard: 195,
  online: 0,
  other: 500,
  offRevenue: 530,
  discounts: 32,
  openingCash: 1_120,
  cashOut: 800,
  countedCash: 1_535,
  handedOver: 500,
  cashDiff: -5,
  cashIn: 405,
  expectedCash: 1_540,
  cardTips: 20,
  cardCollections: 195,
  okcZNo: null,
};

/** Kasanın Tuzla için yolladığı yazarkasa (AsilPOS deposu, gün sonu gövdesinin okc bölümü) */
const BEKO_WIRE = {
  provider: "tokenkablo",
  zReport: true,
  docs: 12,
  cash: 640,
  card: 1_430,
  mealCard: 0,
  other: 0,
  total: 2_070,
  voided: { count: 0, cash: 0, card: 0 },
  vat: [{ rate: 10, total: 2_070, vat: 188.18 }],
};
const BEKO: PosOkc = { ...BEKO_WIRE, provider: "tokenkablo" };
const PAVO: PosOkc = { ...BEKO_WIRE, provider: "pavo", zReport: false };
const TOKENX: PosOkc = { ...BEKO_WIRE, provider: "tokenx", zReport: true };

const body = (okc: unknown) => ({
  version: 1,
  source: "asilpos",
  sube: "tuzla",
  date: DAY,
  z: Z,
  lines: [{ posName: "LATTE M", siteMenuId: null, slot: null, qty: 2, revenue: 390, isService: false }],
  ikram: [],
  payments: [{ name: "Nakit", zField: "cash", channel: null, count: 6, amount: 1_315, kind: "nakit" }],
  okc,
});

/** console.warn satırlarını toplar */
function captureWarn<T>(fn: () => T): { out: T; lines: string[] } {
  const real = console.warn;
  const lines: string[] = [];
  console.warn = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    return { out: fn(), lines };
  } finally {
    console.warn = real;
  }
}

test("tokenkablo gövdesi kabul edilir: yazarkasa alanı düşmez, zReport saklanır", () => {
  const { out, lines } = captureWarn(() => parsePosDay(JSON.stringify(body(BEKO_WIRE)), NOW));
  assert.ok(out.ok, "gün kabul edilir");
  assert.deepEqual(out.data.okc, BEKO, "okc aynen okunur (sağlayıcı, zReport ve rakamlar)");
  assert.equal(out.data.okc?.zReport, true);
  assert.equal(out.data.okc?.providerRaw, undefined, "bilinen sağlayıcıda ham ad yok");
  assert.deepEqual(lines, [], "sessiz düşme de uyarı da yok");
  // Saklanan jsonb aynı şemayla yeniden okunur (okcOf, asilposDayDevice, asilposOkcDeviceOf): yuvarlak gider
  assert.deepEqual(okcSchema.parse(out.data.okc), BEKO);
});

test("pavo ve tokenx gövdeleri aynen kabul edilir (değişmedi)", () => {
  for (const [wire, want] of [
    [{ ...BEKO_WIRE, provider: "pavo", zReport: false }, PAVO],
    [{ ...BEKO_WIRE, provider: "tokenx" }, TOKENX],
  ] as const) {
    const { out, lines } = captureWarn(() => parsePosDay(JSON.stringify(body(wire)), NOW));
    assert.ok(out.ok);
    assert.deepEqual(out.data.okc, want);
    assert.deepEqual(lines, []);
  }
  assert.deepEqual([...OKC_PROVIDERS], ["pavo", "tokenx", "tokenkablo"]);
});

test("Bilinmeyen sağlayıcı: günün okc'si düşmez, diger sayılır, ham ad saklanır ve uyarı satırı yazılır", () => {
  const { out, lines } = captureWarn(() => parsePosDay(JSON.stringify(body({ ...BEKO_WIRE, provider: "yenicihaz-2" })), NOW));
  assert.ok(out.ok, "gün reddedilmez");
  assert.equal(out.data.okc?.provider, "diger");
  assert.equal(out.data.okc?.providerRaw, "yenicihaz-2", "ham ad saklanır (sürüm geçmişine de bu hâliyle girer)");
  assert.equal(out.data.okc?.total, 2_070, "rakamlar düşmez");
  assert.equal(out.data.okc?.zReport, true);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /okc\.provider tanınmıyor/);
  assert.doesNotMatch(lines[0], /yenicihaz-2/, "değer günlüğe yazılmaz");
  // Saklanmış hâli aynı şemayla yeniden okununca ham ad kaybolmaz
  assert.deepEqual(okcSchema.parse(out.data.okc), out.data.okc);
  // Ayrı mali Z basan bilinmeyen cihazda Z fotoğrafı istenir (güvenli taraf); Beko metni değil
  assert.deepEqual(asilposPhotoNeed({ bankPos: null, okc: out.data.okc }), { slip: false, z: true, count: 1 });
});

test("Bilinmeyen sağlayıcı: serbest metin (boşluk, uzun, sembol) ham ad olarak saklanmaz, okc yine düşmez", () => {
  for (const provider of ["Beko Token (kablolu)", "x".repeat(40), "a;b", "ç"]) {
    const { out } = captureWarn(() => parsePosDay(JSON.stringify(body({ ...BEKO_WIRE, provider })), NOW));
    assert.ok(out.ok);
    assert.equal(out.data.okc?.provider, "diger", provider);
    // 40 karakterlik düz ad geçerli ham addır; boşluklu ve sembollü metin saklanmaz
    assert.equal(out.data.okc?.providerRaw, provider === "x".repeat(40) ? provider : undefined, provider);
  }
  // Dışarıdan gelen `providerRaw` yalnız sağlayıcı "diger" iken okunur; bilinen sağlayıcıyı değiştirmez
  const { out } = captureWarn(() => parsePosDay(JSON.stringify(body({ ...BEKO_WIRE, providerRaw: "sahte" })), NOW));
  assert.ok(out.ok);
  assert.equal(out.data.okc?.providerRaw, undefined);
});

test("okc gerçekten bozuksa gün düşmez ama okc düşer ve uyarı satırı alan adını ve nedenini söyler (değeri değil)", () => {
  // Sağlayıcı metin değil
  const a = captureWarn(() => parsePosDay(JSON.stringify(body({ ...BEKO_WIRE, provider: 7 })), NOW));
  assert.ok(a.out.ok, "gün yine yazılır");
  assert.equal(a.out.data.okc, undefined);
  assert.equal(a.lines.length, 1);
  assert.match(a.lines[0], /okunamayan alanlar yazılmadı: 2026-11-24 okc \(provider: invalid_type\)/);
  // Rakam bozuk (negatif tutar): neden yolu ve kodu, değer yok
  const b = captureWarn(() => parsePosDay(JSON.stringify(body({ ...BEKO_WIRE, total: -123456.78 })), NOW));
  assert.ok(b.out.ok);
  assert.equal(b.out.data.okc, undefined);
  assert.match(b.lines[0], /okc \(total: too_small\)/);
  assert.doesNotMatch(b.lines.join("\n"), /123456|Beko|tokenkablo/, "değer günlüğe girmez");
  // Öbür düşen alanlar eskisi gibi adıyla
  const c = captureWarn(() => parsePosDay(JSON.stringify({ ...body(BEKO_WIRE), collections: "x" }), NOW));
  assert.ok(c.out.ok);
  assert.match(c.lines[0], /okunamayan alanlar yazılmadı: 2026-11-24 collections$/);
});

test("Eski gövde (okc yok) sessiz kalır", () => {
  const { out, lines } = captureWarn(() => parsePosDay(JSON.stringify(body(undefined)), NOW));
  assert.ok(out.ok);
  assert.equal(out.data.okc, undefined);
  assert.deepEqual(lines, []);
});

test("Cihaz kuralları: ayrı mali Z basan Beko ve TokenX; Pavo basmaz", () => {
  assert.deepEqual([BEKO, TOKENX, PAVO].map(okcPrintsOwnZ), [true, true, false]);
  assert.equal(okcPrintsOwnZ({ ...PAVO, zReport: true }), false, "Pavo için zReport ölçü değil (eski kural)");
  assert.equal(okcPrintsOwnZ({ ...TOKENX, zReport: false }), false);
  assert.equal(okcPrintsOwnZ(null), false);
  assert.deepEqual([BEKO, TOKENX, PAVO].map(isBekoOkc), [true, false, false]);
});

test("Z fotoğrafı: Beko'da Pavo'suz tek istek ve Beko'nun adıyla; Pavo ve TokenX değişmez", () => {
  const need = asilposPhotoNeed({ bankPos: null, okc: BEKO });
  assert.deepEqual(need, { slip: false, z: true, count: 1, beko: true });
  assert.equal(staffPhotoLine(need, 0, null), "Beko yazarkasadan alınan Z raporunun fotoğrafını ekleyin");
  assert.equal(staffPhotoLine(need, 1, null), ASILPOS_PHOTO_TEXT.done);
  assert.equal(staffPhotoLine(need, 1, { state: "okunamadi" }), ASILPOS_PHOTO_TEXT.retry);
  assert.equal(asilposPhotoLabel(need), "Beko yazarkasa Z raporu");
  assert.equal(photoCheckText(null, need, 0), "bekleniyor (Beko yazarkasadan alınan Z raporu)");
  assert.equal(photoCheckText(null, need, 1), "alındı");
  assert.match(staffAsilposDescriptionOf({ auto: true, need }) ?? "", /^Rakamlar AsilPOS'tan geldi; Beko yazarkasadan alınan Z raporunun fotoğrafını ekleyin\.$/);
  assert.match(staffAsilposDescriptionOf({ auto: false, need }) ?? "", /^Kasa raporu AsilPOS'tan gelecek; Beko yazarkasadan alınan Z raporunun fotoğrafını ekleyin\.$/);
  // Pavo: aynen eski (anahtar bile eklenmez)
  const bank = { status: "ok" } as BankPos;
  const pavo = asilposPhotoNeed({ bankPos: bank, okc: PAVO });
  assert.deepEqual(pavo, { slip: true, z: false, count: 1 });
  assert.equal(staffPhotoLine(pavo, 0, null), ASILPOS_PHOTO_TEXT.slip);
  assert.equal(asilposPhotoLabel(pavo), "Pavo gün sonu fişi");
  assert.match(staffAsilposDescriptionOf({ auto: true, need: pavo }) ?? "", /Pavo'dan gün sonu fişini/);
  assert.match(staffAsilposDescriptionOf({ auto: true }) ?? "", /Pavo'dan gün sonu fişini/);
  // TokenX: fiş + Z, eski metinler
  const tokenx = asilposPhotoNeed({ bankPos: bank, okc: TOKENX });
  assert.deepEqual(tokenx, { slip: true, z: true, count: 2 });
  assert.equal(staffPhotoLine(tokenx, 0, null), `${ASILPOS_PHOTO_TEXT.slip}. ${ASILPOS_PHOTO_TEXT.z}`);
  assert.equal(asilposPhotoLabel(tokenx), "Yazarkasa Z");
  assert.equal(photoCheckText(null, tokenx, 0), "bekleniyor (Pavo gün sonu fişi, yazarkasa Z)");
  // Cihaz hiç bilinmiyorsa (okc yok): eski bekleme metni
  assert.deepEqual(asilposPhotoNeed({ bankPos: null, okc: null }), { slip: false, z: false, count: 0 });
  assert.equal(staffPhotoLine({ slip: false, z: false, count: 0 }, 0, null), ASILPOS_PHOTO_TEXT.waiting);
});

test("Gün sonu notları: Beko'da Banka POS ve Z no eksiği Pavo demez; Pavo ve cihazsız gün aynen", () => {
  const gaps = autoGaps({ countedCash: Z.countedCash, okcZNo: null }, { okc: BEKO });
  assert.deepEqual(gaps.map((g) => g.key), ["bankPos", "okcZNo"]);
  assert.equal(gaps[0].text, GAP_TEXT.bankMissingBeko);
  assert.equal(gaps[1].text, GAP_TEXT.okcZNoBeko);
  for (const g of gaps) assert.doesNotMatch(g.text, /Pavo/, g.text);
  assert.match(gaps[0].text, /Beko yazarkasadan alınan Z raporunun fotoğrafına bakılır/);
  // Not ve personelin kısa satırı için Banka POS / Yazarkasa kalıpları korunur (staffAutoNote bunlara bakar)
  assert.match(GAP_TEXT.bankMissingBeko, /^Banka POS/);
  assert.match(GAP_TEXT.okcZNoBeko, /^Yazarkasa/);
  assert.match(autoNote({ gaps: gaps.map((g) => g.text), carry: null }), /^AsilPOS gün sonundan otomatik yazıldı\. Eksik: Banka POS: Beko yazarkasada/);
  // Pavo gününde Banka POS gelmediyse eski cümle; TokenX'te Z no eksiği eski cümle
  assert.equal(bankPosAuto(null, "pavo").gap, "Banka POS: AsilPOS'tan Pavo gün sonu gelmedi");
  assert.equal(bankPosAuto(null).gap, "Banka POS: AsilPOS'tan Pavo gün sonu gelmedi");
  assert.equal(bankPosAuto(null, "tokenkablo").gap, GAP_TEXT.bankMissingBeko);
  assert.deepEqual(autoGaps({ countedCash: 1, okcZNo: null }, { okc: TOKENX }).map((g) => g.text), [GAP_TEXT.bankMissing, GAP_TEXT.okcZNo]);
  assert.deepEqual(autoGaps({ countedCash: 1, okcZNo: null }, { okc: null }).map((g) => g.text), [GAP_TEXT.bankMissing, GAP_TEXT.okcMissing]);
  // Eksiğin kısa adı (e-posta): yalnız Beko'da banka satırı Pavo'yu anmaz
  assert.equal(missingLabelOf("bankPos", BEKO), "Banka POS (Beko: AsilPOS'a gelmez)");
  assert.equal(missingLabelOf("bankPos", PAVO), MISSING_LABEL.bankPos);
  assert.equal(missingLabelOf("bankPos", null), MISSING_LABEL.bankPos);
  assert.equal(missingLabelOf("okc", BEKO), MISSING_LABEL.okc);
  assert.equal(missingLabelOf("bilinmeyen-anahtar", BEKO), "bilinmeyen-anahtar");
});

test("Eksikler: Beko gününde fotoğraf eklenene kadar 'photo' bekler (okc artık düşmediği için 'okc' eksiği yok)", () => {
  assert.deepEqual(autoMissing(Z, { bankPos: null, okc: BEKO }, { attached: 0 }), ["bankPos", "okcZNo", "photo"]);
  assert.deepEqual(autoMissing(Z, { bankPos: null, okc: BEKO }, { attached: 1 }), ["bankPos", "okcZNo"]);
  // Düşen okc'nin eski hâli (karşılaştırma için): "okc" eksiği, fotoğraf Pavo'nun bekleme metniyle ("waiting") istenirdi
  assert.deepEqual(autoMissing(Z, { bankPos: null, okc: null }, { attached: 0 }), ["bankPos", "okc", "photo"]);
});

test("Fotoğrafın yazılım Z'si sayılması: Beko'ya özel uyarı; Pavo ve TokenX uyarıları aynı", () => {
  const sw = { kind: "kasa-okc", ok: false, error: "x", switchTo: "kasa-z", checks: [] } as unknown as CashReading;
  const err = (device?: Parameters<typeof okcReadingOnAsilposDay>[1]) => (okcReadingOnAsilposDay(sw, device) as { error: string }).error;
  assert.equal(err({ provider: "tokenkablo", zReport: true }), OKC_SOFTWARE_Z_BEKO_TEXT);
  assert.match(OKC_SOFTWARE_Z_BEKO_TEXT, /Beko yazarkasadan alınan Z raporunun fotoğrafını çekin/);
  assert.equal(err({ provider: "pavo", zReport: false }), OKC_SOFTWARE_Z_PAVO_TEXT);
  assert.equal(err({ provider: "tokenx", zReport: true }), OKC_SOFTWARE_Z_ASILPOS_TEXT);
  assert.equal(err(null), OKC_SOFTWARE_Z_ASILPOS_TEXT);
  assert.equal(err({ provider: "diger", zReport: true }), OKC_SOFTWARE_Z_ASILPOS_TEXT);
});

test("Bugün satırı: bekleyen fotoğrafın metni Beko günlerinde Beko'dan alınan Z raporu, öbür günde eski Pavo metni", () => {
  const tr = (local: string) => new Date(`${local}:00+03:00`);
  const r = (o: Partial<CashLite> = {}): CashLite => ({ date: "2026-11-24", cashDiff: -5, zTotal: 3_098, cash: 1_315, card: 1_088, submittedByName: "AsilPOS (otomatik)", revision: 1, note: null, ...o });
  const facts = (today: CashLite | null, yesterday: CashLite | null = null, now = tr("2026-11-24T23:30")): DayFacts => ({
    role: "staff",
    now,
    cash: { today, yesterday, firstDate: "2026-11-01" },
    waste: { count: 0, zayi: null, ikram: null },
    asilposSwitch: "2026-11-23",
    stock: { month: "2026-11", counted: 40, total: 40, prevMonth: "2026-10", prevHasData: true, prevCounted: 40, prevTotal: 40 },
  });
  const beko = staffPhotoLine(asilposPhotoNeed({ bankPos: null, okc: BEKO }), 0, null);
  const today = dayTasks(facts(r({ asilposPhoto: "pending", asilposPhotoText: beko })), ANA_PARA_BICIMI).find((t) => t.key === "kasa")!;
  assert.deepEqual([today.title, today.status, today.detail], ["Gün sonu fotoğrafı", "todo", "Beko yazarkasadan alınan Z raporunun fotoğrafını ekleyin"]);
  const yesterday = dayTasks(facts(null, r({ asilposPhoto: "pending", asilposPhotoText: beko }), tr("2026-11-25T11:00")), ANA_PARA_BICIMI).find((t) => t.key === "kasa-dun");
  assert.equal(yesterday?.detail, "Beko yazarkasadan alınan Z raporunun fotoğrafını ekleyin");
  // Metin yoksa (Marina ve öteki cihazlar) eski Pavo metni aynen
  const pavo = dayTasks(facts(r({ asilposPhoto: "pending" })), ANA_PARA_BICIMI).find((t) => t.key === "kasa")!;
  assert.equal(pavo.detail, ASILPOS_PHOTO_TEXT.slip);
});

test("Gün sonundan önceki personel metni: Beko'lu şubede Pavo anılmaz, öbür şubede eski metin aynen (Bugün, Kasa sayfası, zil)", () => {
  assert.equal(staffBeforeDayEndTextOf(true), ASILPOS_STAFF_BEFORE_DAY_END_TEXT_BEKO);
  assert.equal(staffBeforeDayEndTextOf(false), ASILPOS_STAFF_BEFORE_DAY_END_TEXT);
  assert.equal(staffBeforeDayEndTextOf(undefined), ASILPOS_STAFF_BEFORE_DAY_END_TEXT);
  assert.doesNotMatch(ASILPOS_STAFF_BEFORE_DAY_END_TEXT_BEKO, /Pavo/);
  assert.match(ASILPOS_STAFF_BEFORE_DAY_END_TEXT_BEKO, /Beko yazarkasadan alınan Z raporunun fotoğrafını eklersiniz/);
  assert.equal(eveningCashText("AsilPOS", true), ASILPOS_STAFF_BEFORE_DAY_END_TEXT_BEKO);
  assert.equal(eveningCashText("AsilPOS"), ASILPOS_STAFF_BEFORE_DAY_END_TEXT);
  assert.equal(eveningCashText("Eski kasa", true), "Kapanışta eski kasadan Z raporunu alın, kasadaki nakdi sayıp girin.", "Eski kasa Beko'dan etkilenmez");
  // Bugün'ün akşam satırı: kasanın beko olgusu (CashTill / cash.beko) metni seçer
  const evening = new Date("2026-11-24T21:00:00+03:00");
  const base = { role: "staff", now: evening, waste: { count: 0, zayi: null, ikram: null }, asilposSwitch: "2026-11-23", stock: { month: "2026-11", counted: 40, total: 40, prevMonth: "2026-10", prevHasData: true, prevCounted: 40, prevTotal: 40 } } as const;
  const detail = (beko: boolean | undefined) => dayTasks({ ...base, cash: { today: null, yesterday: null, firstDate: "2026-11-01", ...(beko ? { beko } : {}) } } as DayFacts, ANA_PARA_BICIMI).find((t) => t.key === "kasa")!.detail;
  assert.match(detail(true), /Beko yazarkasadan alınan Z raporunun fotoğrafını eklersiniz/);
  assert.doesNotMatch(detail(true), /Pavo/);
  assert.match(detail(false), /Pavo'nun gün sonu fişinin/);
});

test("Zil: akşam gövdesi cihazı önce kasanın okc'sinden (asilposIsBeko), şube ayarı yalnız yedek; Pavo ve TokenX metni aynen", () => {
  const bell = readFileSync(new URL("../src/server/bell/kasa.ts", import.meta.url), "utf8");
  assert.match(bell, /const beko = asilpos && \(await asilposIsBeko\(getDb\(\), till\)/);
  const { kasa } = zilMetin.tr;
  assert.match(bell, /return beko \? m\.aksamBeko : m\.aksamAsilpos\(/);
  assert.equal(kasa.aksamBeko, "Kapanışta AsilPOS'ta Günü kapat'a basın; rapor AsilPOS'tan gelir, sonra Beko yazarkasadan alınan Z raporunun fotoğrafını ekleyin");
  for (const [d, ad] of [["pavo", "Pavo'nun"], ["tokenx", "TokenX'in"]] as const) assert.ok(kasa.aksamAsilpos(kasa.cihaz[d]).endsWith(`sonra ${ad} gün sonu fişinin fotoğrafını ekleyin`), d);
});

test("Personelin raporundaki kısa satır: Beko'da banka POS hiç gelmeyeceği için 'henüz gelmedi' denmez; Pavo'da denir", () => {
  const beko = autoNote({ gaps: [GAP_TEXT.bankMissingBeko], carry: null });
  assert.equal(staffAutoNote(beko, { bankPos: null, okcTotal: 1_190 }), "AsilPOS gün sonundan otomatik yazıldı.");
  const pavo = autoNote({ gaps: [GAP_TEXT.bankMissing], carry: null });
  assert.match(staffAutoNote(pavo, { bankPos: null, okcTotal: 1_190 }) ?? "", /Banka POS henüz gelmedi; yönetici ilgileniyor\./);
  // Beko'da yazarkasa alanları boşsa o satır yine söylenir
  assert.match(staffAutoNote(autoNote({ gaps: [GAP_TEXT.bankMissingBeko, "Yazarkasa: x"], carry: null }), { bankPos: null, okcTotal: null }) ?? "", /Yazarkasa belgeleri henüz gelmedi/);
});

test("Asistan: Beko gününde eksik adı 'Banka POS (Beko: AsilPOS'a gelmez)', Pavo'da eski ad (okc günün gövdesinden)", () => {
  const src = readFileSync(new URL("../src/server/ai/assistant/read-tools.ts", import.meta.url), "utf8");
  assert.match(src, /end\.auto\.missing\.map\(\(m\) => missingLabelOf\(m, end\.okc\)\)/);
  assert.equal(missingLabelOf("bankPos", { provider: "tokenkablo" }), "Banka POS (Beko: AsilPOS'a gelmez)");
  assert.equal(missingLabelOf("bankPos", { provider: "pavo" }), MISSING_LABEL.bankPos);
  assert.equal(missingLabelOf("bankPos", null), MISSING_LABEL.bankPos);
});
