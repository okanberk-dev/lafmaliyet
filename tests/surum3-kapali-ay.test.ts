// Hesap kuralı sürümü 3'te kapanmış ayın personel koruması (EX1 PR 10-b; src/lib/calc/legal-lock.ts, sunucu
// src/server/staff-legal-lock.ts, eylemler src/server/actions/costs.ts). Sürüm 3 ayında kişinin yasal bordrosu yıl içi
// birikimli matrahla hesaplanır: işe başlama ayı, şube, net maaş, bitiş ayı ya da çalışma türü değişince kapanmış ayın
// personel rakamı kayabilir. Kişinin kayıttan önceki ve sonraki hâlinin anahtarı motorun o ayın maliyetine soktuğu
// girdilerdir: anahtar aynıysa motor aynı tutarı bulur, değişen anahtar gerçek bir rakam değişikliğidir (motorla sınanır).
// Kaba anahtar (motorsuz ön eleme) kesin anahtarın her değişikliğini yakalar. Veritabanında uçtan uca:
// tests/surum3-kapali-ay-db.test.ts. Ayrıca Ayarlar kartının önizlemesi ve Maaşlar'ın sürüm 3 metinleri.
// Çalıştırma: npx tsx --test tests/surum3-kapali-ay.test.ts

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { ayarFormuMetin } from "../src/app/panel/ayarlar/form-metin";
import { firstChangedMonth, legalLockMessage, legalMonthKey, type LegalBasis, type StaffState } from "../src/lib/calc/legal-lock";
import { legalCumPrev, legalPayslip } from "../src/lib/bordro/payroll";
import { createModel, legalStartAssumedText, type Model } from "../src/lib/calc/engine";
import type { Dataset, Month, Staff, StaffVersion } from "../src/lib/calc/types";
import { BASE_MONTH, CALC_VERSION_KEY, settingsAt, type SettingVersion } from "../src/lib/month-settings";
import { baseDs } from "./helpers/tek-kurus-fikstur";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const root = join(__dirname, "..");
const read = turkceKaynak;

/** Kapanmış sürüm 3 ayı. Net 80.000: matrahın başı bir ay kayınca Kasım'ın vergi dilimi, dolayısıyla brütü değişir */
const KASIM = "2026-11";
const PERIOD = "2026-06-25";

const tamAy = (month: string, posRevenue = 100_000): Month => ({
  month,
  openDays: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate(),
  posRevenue,
  discounts: 0,
  offRevenue: 0,
  note: null,
});
const AYLAR = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"];

const kisi = (extra: Partial<Staff> = {}): Staff => ({
  id: 1,
  name: "Kişi 1",
  netSalary: 80_000,
  extras: 0,
  active: true,
  startMonth: "2026-07",
  endMonth: null,
  branchId: "tuzla",
  kind: "full_time",
  ...extra,
});
const surum = (id: number, fromMonth: string, netSalary: number): StaffVersion => ({ id, staffId: 1, fromMonth, netSalary, extras: 0, mealCard: false, dailyWage: 0 });
const hal = (extra: Partial<Staff> = {}, versions: StaffVersion[] = []): StaffState => ({ row: kisi(extra), versions });

/** Bütün yıl sürüm 3 (ya da verilen sürüm), şubenin ilk satış ayı Ağustos 2026, hesap dönemi Haziran 2026 */
function modelOf(state: StaffState | null, version = 3): Model {
  const v: SettingVersion[] = [
    { key: CALC_VERSION_KEY, branchId: "", fromMonth: BASE_MONTH, value: 1 },
    { key: CALC_VERSION_KEY, branchId: "", fromMonth: "2026-01", value: version },
  ];
  const ds: Dataset = {
    ...baseDs(),
    currentMonth: "2027-03",
    months: AYLAR.map((m) => tamAy(m)),
    staff: state ? [state.row] : [],
    staffVersions: state ? state.versions : [],
    payrollSettings: { periodStart: PERIOD, overrides: {} },
  };
  return createModel({ ...ds, settings: settingsAt(ds.settings, v, ds.currentMonth!), settingsBase: ds.settings, settingVersions: v });
}
const basisOf = (m: Model): LegalBasis => ({ periodMonth: PERIOD.slice(0, 7), firstSalesMonthOf: m.firstSalesMonthOf, overrides: {} });
/** Kişinin ayın Gelir-gider'indeki maliyeti ve şubesi (yoksa 0) */
const maliyet = (state: StaffState | null, ay: string) => {
  const r = modelOf(state).personnelFor(ay).rows.find((x) => x.staff.id === 1);
  return r ? `${r.staff.branchId}:${r.total}` : "0";
};

/** Kesin anahtarla ilk değişen kapalı ay; kaba anahtar da onu yakalamalı (ön eleme kesinin üst kümesi) */
function degisen(before: StaffState | null, after: StaffState | null, months = [KASIM]): string | null {
  const m = modelOf(before ?? after);
  const exact = firstChangedMonth(before, after, months, basisOf(m));
  if (exact) assert.notEqual(firstChangedMonth(before, after, months, null), null, "kaba ön eleme kesin değişikliği kaçırdı");
  return exact;
}

test("motorla aynı: kişinin anahtarı aynıysa kapanmış ayın maliyeti aynı, değişen alan gerçekten rakamı değiştirir", () => {
  const once = hal();
  const durumlar: [string, StaffState | null, boolean][] = [
    // Kapalı ayın matrahını ya da kendisini değiştirenler
    ["işe başlama ayı Temmuz → Eylül", hal({ startMonth: "2026-09" }), true],
    ["işe başlama ayı Kasım'dan sonraya", hal({ startMonth: "2026-12" }), true],
    ["net maaş bütün aylar", hal({ netSalary: 90_000 }), true],
    ["maaş sürümü kapalı aydan önce (Eylül)", hal({}, [surum(1, "2026-09", 90_000)]), true],
    ["maaş sürümü kapalı ayın kendisinden", hal({}, [surum(1, "2026-11", 90_000)]), true],
    ["bitiş ayı Ekim", hal({ endMonth: "2026-10" }), true],
    ["yarı zamana geçiş", hal({ kind: "part_time", dailyWage: 1_000 }), true],
    ["ek ödeme", hal({ extras: 2_000 }), true],
    ["kişi silindi", null, true],
    // Kapalı ayı değiştirmeyenler (bugünkü gibi kaydedilir)
    ["maaş sürümü kapalı aydan sonra (Aralık)", hal({}, [surum(1, "2026-12", 90_000)]), false],
    ["bitiş ayı Aralık", hal({ endMonth: "2026-12" }), false],
    ["ad değişti", hal({ name: "Yeni ad" }), false],
  ];
  for (const [ad, sonra, beklenen] of durumlar) {
    const m = degisen(once, sonra);
    assert.equal(m !== null, beklenen, `${ad}: anahtar ${m ? "değişti" : "aynı"}`);
    assert.equal(maliyet(once, KASIM) !== maliyet(sonra, KASIM), beklenen, `${ad}: motorun Kasım rakamı ${beklenen ? "değişmeli" : "aynı kalmalı"}`);
    if (beklenen) assert.equal(m, KASIM);
  }
});

test("asgari ücretli kişi: istisna gelir vergisini sıfırladıkça işe başlama ayı değişse de kapanmış ayın maliyeti aynı, kayıt geçer", () => {
  const ARALIK = "2026-12";
  const asgari = 28_075.5;
  const once = hal({ netSalary: asgari, startMonth: "2026-06" });
  const sonra = hal({ netSalary: asgari, startMonth: "2026-09" });
  // Matrah değişir: istisnadan önceki gelir vergisi (gvHesap) farklı, ama istisnadan sonra vergi 0 ve brüt aynı
  const slip = (from: string) =>
    legalPayslip(asgari, ARALIK, legalCumPrev(AYLAR.concat("2026-06", "2026-07").filter((m) => m >= from && m < ARALIK).map((m) => ({ month: m, net: asgari })), ARALIK), {});
  assert.notEqual(slip("2026-06").gvHesap, slip("2026-09").gvHesap, "fikstür: matrah dilimi değişmeli");
  assert.equal(slip("2026-06").gross, slip("2026-09").gross);
  assert.equal(maliyet(once, ARALIK), maliyet(sonra, ARALIK), "motorun Aralık rakamı aynı");
  assert.equal(degisen(once, sonra, [ARALIK]), null, "gereksiz ret");
  // Net değişirse yine reddedilir
  assert.equal(degisen(once, hal({ netSalary: 30_000, startMonth: "2026-06" }), [ARALIK]), ARALIK);
});

test("hesap döneminin başından (Haziran) önceki iki başlangıç ayı arasında değişiklik matrahı etkilemez: kesin anahtar aynı, kaba ön eleme şüpheli sayar", () => {
  const once = hal({ startMonth: "2026-01" });
  const sonra = hal({ startMonth: "2026-03" });
  assert.equal(degisen(once, sonra), null);
  assert.equal(maliyet(once, KASIM), maliyet(sonra, KASIM));
  assert.equal(firstChangedMonth(once, sonra, [KASIM], null), KASIM);
  // Haziran'ı içine alan başlangıç ise matrahı uzatır
  assert.equal(degisen(hal(), once), KASIM);
  assert.notEqual(maliyet(hal(), KASIM), maliyet(once, KASIM));
});

test("şube değişince kapanmış ayın gideri öbür şubeye geçer: reddedilir", () => {
  const once = hal();
  const sonra = hal({ branchId: "marina" });
  assert.equal(degisen(once, sonra), KASIM);
  assert.notEqual(maliyet(once, KASIM), maliyet(sonra, KASIM));
});

test("işe başlama ayı boş kişi: matrah şubenin ilk satış ayından (Ağustos); aynı ay yazılırsa rakam değişmez, başka ay yazılırsa reddedilir", () => {
  const bos = hal({ startMonth: null });
  // Ağustos = şubenin ilk satış ayı: motor aynı tutarı bulur
  assert.equal(degisen(bos, hal({ startMonth: "2026-08" })), null);
  assert.equal(maliyet(bos, KASIM), maliyet(hal({ startMonth: "2026-08" }), KASIM));
  // Kaba ön eleme bunu şüpheli sayar (motor yüklenir), kesin karar geçirir
  assert.equal(firstChangedMonth(bos, hal({ startMonth: "2026-08" }), [KASIM], null), KASIM);
  // Eylül: matrah bir ay kısalır
  assert.equal(degisen(bos, hal({ startMonth: "2026-09" })), KASIM);
  assert.notEqual(maliyet(bos, KASIM), maliyet(hal({ startMonth: "2026-09" }), KASIM));
});

test("yılbaşında matrah sıfırlanır: Ocak kapalıyken önceki yılın değişikliği reddedilmez", () => {
  const once = hal();
  for (const sonra of [hal({ startMonth: "2026-09" }), hal({}, [surum(1, "2026-09", 90_000), surum(2, "2026-10", 80_000)])]) {
    assert.equal(degisen(once, sonra, ["2027-01"]), null);
    assert.equal(maliyet(once, "2027-01"), maliyet(sonra, "2027-01"));
  }
});

test("birden çok kapalı ay: ilk değişen ay söylenir; değişmeyen kişi her ayda aynı anahtarı verir", () => {
  const once = hal();
  assert.equal(degisen(once, hal({}, [surum(1, "2026-10", 90_000)]), ["2026-09", "2026-10", "2026-11"]), "2026-10");
  const m = modelOf(once);
  for (const ay of AYLAR) assert.equal(legalMonthKey(once, ay, basisOf(m)), legalMonthKey(hal(), ay, basisOf(m)));
  // Kapsam dışı ayda kişi yok: "-"
  assert.equal(legalMonthKey(hal({ startMonth: "2026-12" }), KASIM, basisOf(m)), "-");
});

test("Gelir-gider'in işe başlama ayı varsayımı uyarısı korumayla çelişmez: kapanmış sürüm 3 ayı değişecekse önce dönemin açılmasını söyler", () => {
  const text = legalStartAssumedText([{ name: "Ayşe" }]);
  assert.match(text, /^Ayşe: işe başlama ayı boş/);
  assert.match(text, /Maaşlar'da işe başlama ayını girin; aynı yılın kapanmış bir hesap kuralı sürümü 3 ayının personel rakamını değiştirecekse önce dönemi açın \(Ayarlar › Dönem kapanışı\)\.$/);
  assert.doesNotMatch(text, /değişebilir/);
});

test("ret metni: kişi, kapalı ay, neden ve ne yapmalı; eski adlar geçmez", () => {
  const text = legalLockMessage("Ayşe", KASIM, ["2026-10", KASIM]);
  assert.match(text, /^Ayşe: Kasım 2026 kapalı/);
  assert.match(text, /yasal bordrodan \(hesap kuralı sürümü 3/);
  assert.match(text, /Maaş değişikliğini Aralık 2026 ya da sonrasından itibaren girin/);
  assert.match(text, /önce dönemi açın \(Ayarlar › Dönem kapanışı\)/);
  assert.doesNotMatch(text, /lafmaliyet|ladmin/i);
});

test("bağlantı pini: Maaşlar'ın yazan üç eylemi kişinin hâlini işlem başında alır, yazdıktan sonra aynı işlemde denetler", () => {
  const src = read("src/server/actions/costs.ts");
  const body = (name: string) => src.slice(src.indexOf(`export async function ${name}(`), src.indexOf("\nexport async function", src.indexOf(`export async function ${name}(`) + 10));
  for (const name of ["saveStaff", "endStaff", "deleteStaffVersion"]) {
    const b = body(name);
    const before = b.indexOf("await legalLockBefore(tx,");
    const after = b.indexOf("await assertLegalClosedKept(tx, lock,");
    assert.ok(before > 0 && after > before, `${name}: koruma yok ya da sırası yanlış`);
  }
  // saveStaff yeni eklenen kişiyi de denetler (geçmiş kapalı aya giren yeni kişi)
  assert.match(body("saveStaff"), /touched\.push\(created\.id\)/);
  // Sunucu sürüm kuralını motordan alır (sürüm numarasına kendisi bakmaz)
  const server = read("src/server/staff-legal-lock.ts");
  assert.match(server, /model\.yasalBordroAt\(m\)/);
  assert.match(server, /firstSalesMonthOf: model\.firstSalesMonthOf/);
  assert.match(server, /if \(!closed\.length\) return null;/, "kapalı ay yoksa hiçbir şey okunmaz");
});

test("Ayarlar › Hesap kuralı sürümü: önizleme sürüm 3'te personel giderini, sürüm 2'de kuruşu söyler", () => {
  const card = read("src/app/panel/ayarlar/calc-version-card.tsx");
  const preview = /const LEGAL_PREVIEW =\s*"([^"]+)"/.exec(card)?.[1] ?? "";
  assert.match(preview, /personel gideri yasal bordroya göre değişir/);
  assert.match(preview, /kişi başı aylık yüzlerce lira/);
  // Önizlemenin sonu kayıtlı sürüme göre: sürüm 1'den geçişte öteki tutarlar kuruş düzeyinde, sürüm 2'den geçişte değişmez
  assert.match(card, /fromV1: "Öteki tutarlar kuruş düzeyinde değişir; kapanmış aylar değişmez\."/);
  assert.match(card, /fromV2: "Öteki tutarlar değişmez; kapanmış aylar değişmez\."/);
  assert.match(card, /value >= 3\s*\?\s*`\$\{LEGAL_PREVIEW\} \$\{here >= 2 \? LEGAL_PREVIEW_REST\.fromV2 : LEGAL_PREVIEW_REST\.fromV1\}`\s*:\s*value >= 2\s*\?\s*"Açık aylarda tutarlar kuruş düzeyinde değişir; kapanmış aylar değişmez\."/);
  assert.doesNotMatch(card, /lafmaliyet|ladmin/i);
});

test("Maaşlar: sürüm 3 ayında kesinti notu ve SGK oranı cümleleri bordro kuralını söyler, sürüm 1/2'de bugünkü metin", () => {
  const editor = read("src/app/panel/personel/staff-editor.tsx");
  assert.match(editor, /const nowLegal = legalNew !== null;/);
  assert.match(editor, /note: nowLegal \? "SGK, işsizlik, gelir ve damga vergisi" : anyLegal \? "SGK, işsizlik; sürüm 3'te gelir ve damga vergisi de" : "SGK \+ işsizlik, brütten"/);
  assert.match(editor, /ratesLegal && fd\.key === "isverenSgk"/);
  assert.match(editor, /Bu ay kullanılmaz: bordro kuralından/);
  assert.match(editor, /İşveren SGK bu ay bordro kuralından/);
  // Sürüm 1/2'nin cümlesi aynı kaldı
  assert.match(editor, /İşveren SGK bu ay \{pct\(rates\.isverenSgk, 2\)\}; Gelir-gider ve Maaşlar her ayı kendi oranıyla hesaplar/);
  // SGK oranı yönlendirmesi sürüm 3 aylarını saymaz (o aylarda oran kullanılmaz, alanlar salt okunur)
  assert.match(editor, /sgkOffLegal\(\s*[^;]*sgkRateMonths\(effectiveMonths\.months, legalMonths\)/);
  // Kişi penceresinde sürüm 3 ayının kesintisi
  assert.match(editor, /\{legal \? <span className="block text-xs font-normal text-ink-mute">SGK, işsizlik, gelir ve damga vergisi<\/span> : null\}/);
});

test("Ayarlar › Personel yemek kartı: SGK cümlesi sürüm 3 ayında bordro kuralını söyler, uyarı Maaşlar'ın kuralıyla sürüm 3 aylarını saymaz", () => {
  const form = read("src/app/panel/ayarlar/settings-client.tsx");
  // Uyarı Maaşlar'la aynı yardımcıdan (sgkRateMonths), ay listesi sayfadan
  assert.match(form, /sgkOffLegal\(\s*[^;]*sgkRateMonths\(effectiveMonths\.months, payroll\.legalMonths\)/);
  // Eski cümle ("o oranla hesaplar") kalmadı; sürüm 3 ayında bordro kuralı, sürüm 1/2'de her ay kendi oranı
  const sgk = ayarFormuMetin.tr.sgk;
  for (const s of [form, sgk.surum3, sgk.kendiOrani("", "%21,75")]) assert.doesNotMatch(s, /Gelir-gider ve Maaşlar o oranla hesaplar/);
  assert.match(form, /payroll\.nowLegal \? m\.sgk\.surum3 : m\.sgk\.kendiOrani\(/);
  assert.match(sgk.surum3, /^Bu ay hesap kuralı sürümü 3'te: Gelir-gider ve Maaşlar tam zamanlı personeli bu oranlarla değil, yılın bordro kuralıyla hesaplar/);
  assert.match(sgk.kendiOrani("", "%21,75"), /^Gelir-gider ve Maaşlar her ayı kendi oranıyla hesaplar\. /);
  // Sayfa sürüm 3 aylarını motordan alır (Maaşlar sayfasıyla aynı kaynak)
  const page = read("src/app/panel/ayarlar/page.tsx");
  assert.match(page, /legalMonths: Object\.fromEntries\(effectiveMonths\.months\.map\(\(m\) => \[m, model\.yasalBordroAt\(m\)\]\)\)/);
  assert.match(page, /nowLegal: model\.yasalBordroAt\(nowMonth\)/);
});
