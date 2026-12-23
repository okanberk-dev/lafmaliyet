// Kasa raporu › Günden güne: ModPOS'tan içe aktarılan günler ve ay seçici (docs/KASA-RAPORU.md › Yönetici; docs/ASILPOS.md
// › ModPOS geçmişini içe aktarma). Sahibin isteği (30 Kasım 2026): Tuzla'nın içe aktarılan ModPOS günleri (9 Temmuz – 28
// Kasım) Asil yönetim panelinde gün gün, ayrıntılı görünsün; önceki aylar seçilebilsin; ay rakamı değişmesin.
// Veritabanında: tests/kasa-modpos-gunleri-db.test.ts.

import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { importedOnly, kasaImportedDays, kasaImportWindow, modposDay, modposDays, modposFoyInput, modposKdvVarsayim, type ModposDay, type ModposDayInput, type ModposSheetInput } from "../src/lib/asilpos/modpos-gunler";
import { money } from "../src/lib/format";
import { IMPORTED_LABEL, importedDayView, importedMonthLine, kasaMonthOptions, kasaPrevMonth, monthDays, monthTotals, shownImportedDays } from "../src/lib/kasa-gunden-gune";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const ROOT = join(__dirname, "..");
const read = (p: string) => yalinKaynak(p);
function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

const input = (kaynak: ModposDayInput["kaynak"], date: string, card: number, o: Partial<ModposDayInput> = {}): ModposDayInput => ({
  kaynak,
  date,
  zNo: `Z-${date.slice(8)}`,
  receipts: 7,
  cash: 100,
  card,
  mealCard: 50,
  online: 20,
  other: 5,
  discounts: 12.5,
  offRevenue: 30,
  vat: null,
  ...o,
});

test("pencere: ay ile eski kasa günlerinin kesişimi; geçiş günü ve sonrası AsilPOS'un", () => {
  assert.deepEqual(kasaImportWindow("2026-07-01", "2026-07-31", null), { from: "2026-07-01", to: "2026-07-31" }, "geçiş günü yok: her gün eski kasa günü");
  assert.deepEqual(kasaImportWindow("2026-07-01", "2026-07-31", "2026-11-29"), { from: "2026-07-01", to: "2026-07-31" });
  assert.deepEqual(kasaImportWindow("2026-11-01", "2026-11-30", "2026-11-29"), { from: "2026-11-01", to: "2026-11-28" });
  assert.equal(kasaImportWindow("2026-12-01", "2026-12-31", "2026-11-29"), null);
  assert.equal(kasaImportWindow("2026-11-01", "2026-11-30", "2026-11-01"), null, "geçiş günü ayın 1'i");
});

test("Kasa raporu'nun önceliği (MP5'te değişmedi; uç içe aktarılanı öne alır): kasa raporu (boş da) > kapanmış föy > içe aktarılan; açık föyün günü içe aktarılanla; gün bir kez", () => {
  const window = { from: "2026-07-01", to: "2026-07-31" };
  const open: ModposSheetInput = { day: "2026-07-14", state: "ACIK", final: false, foy: {} as ModposSheetInput["foy"] };
  assert.equal(modposFoyInput(open), null, "açık föy kaynak sayılmaz");
  const days = modposDays(
    [
      input("kasa_raporu", "2026-07-10", 0, { cash: 0, mealCard: 0, online: 0, other: 0, receipts: 0, discounts: null, offRevenue: 0 }),
      input("kasa_raporu", "2026-07-11", 600),
      input("foy", "2026-07-12", 700, { discounts: null }),
      ...["2026-07-09", "2026-07-10", "2026-07-11", "2026-07-12", "2026-07-13", "2026-07-14", "2026-07-13"].map((d, i) => input("ice_aktarim", d, 1_000 + i)),
    ],
    window,
  );
  const shown = importedOnly(days);
  assert.deepEqual(
    shown.map((d) => [d.date, d.kart]),
    [
      ["2026-07-09", 1_000],
      ["2026-07-13", 1_004],
      ["2026-07-14", 1_005],
    ],
    "10 Temmuz'un boş raporu, 11'in raporu ve 12'nin föyü kazanır; 13 Temmuz bir kez",
  );
  assert.equal(new Set(shown.map((d) => d.date)).size, shown.length);
});

test("satır: ciro, nakit, kart, yemek kartı, online, diğer, indirim, ödenmez / ikram, fiş, Z no, KDV dökümü; etiket", () => {
  assert.equal(IMPORTED_LABEL, "Eski kasadan içe aktarıldı");
  const d = modposDay(input("ice_aktarim", "2026-07-09", 1_000, { vat: [{ rate: 10, total: 1_175, vat: 106.82 }] }))!;
  const v = importedDayView(d, ANA_PARA_BICIMI);
  assert.equal(v.date, "2026-07-09");
  assert.equal(v.ciro, money(1_175));
  assert.equal(v.payments, `nakit ${money(100)} · kart ${money(1_000)}`);
  assert.equal(v.others, `yemek kartı ${money(50)} · online ${money(20)} · diğer ${money(5)}`);
  assert.equal(v.figures, `indirim ${money(12.5)} · ödenmez / ikram ${money(30)} · 7 fiş · Z no Z-09`);
  assert.equal(v.kdv, `KDV: %10 matrah ${money(1_068.18)} · KDV ${money(106.82)}`);
  // Bilinmeyen indirim "bilinmiyor" (0 değil); Z no yoksa "yok"; dökümsüz gün %10
  const bare = importedDayView(modposDay(input("ice_aktarim", "2026-07-10", 1_000, { discounts: null, zNo: null }))!, ANA_PARA_BICIMI);
  assert.match(bare.figures, /^indirim bilinmiyor · .* · Z no yok$/);
  assert.match(bare.kdv ?? "", /^KDV: %10 matrah /);
  // İkram ayrı gelirse ayrı yazılır
  const split: ModposDay = { ...d, odenmez: 20, ikram: 10 };
  assert.match(importedDayView(split, ANA_PARA_BICIMI).figures, new RegExp(`ödenmez ${money(20)} · ikram ${money(10)}`));
});

test("ay başlığı: içe aktarılanlar ayrı tek satır; yoksa satır yok", () => {
  assert.equal(importedMonthLine([], ANA_PARA_BICIMI), null);
  assert.equal(importedMonthLine([{ ciro: 1_175.1 }, { ciro: 2_000.2 }], ANA_PARA_BICIMI), `Eski kasadan içe aktarılan: 2 gün, ${money(3_175.3)} (ay rakamına ayrıca girmez; ay rakamı Satışlar'dan)`);
});

test("çift sayım yok: ayın özeti yalnız kasa raporlarından; içe aktarılan gün günlerin listesine rapor olarak girmez", () => {
  const reports = [
    { date: "2026-07-11", zTotal: 1_000, cash: 400, card: 600, other: 0, cashDiff: -50 },
    { date: "2026-07-20", zTotal: 2_000, cash: 900, card: 1_100, other: 0, cashDiff: 25 },
  ];
  const days = monthDays("2026-07", "2026-11-30", reports);
  assert.equal(days.length, 31);
  assert.equal(days[0].date, "2026-07-31", "en yeni önce");
  const totals = monthTotals(days);
  assert.deepEqual(totals, { zTotal: 3_000, cash: 1_300, card: 1_700, short: 50, over: 25, reported: 2, days: 31 });
  // Sayfa içe aktarılanları ayrı verir: özet aynı günlerden, içe aktarılanların hiçbiri rapor sayılmaz
  const page = read("src/app/panel/kasa/page.tsx");
  assert.match(page, /totals=\{monthTotals\(days\)\}/);
  assert.match(page, /const days = beklenenGunler\(monthDays\(month, today, monthReports\), baslangic, /);
  assert.match(page, /imported=\{Object\.fromEntries\(importedDays\.map\(\(d\) => \[d\.date, importedDayView\(d, para\)\]\)\)\}/);
  assert.match(page, /importedLine=\{importedMonthLine\(importedDays, para\)\}/);
  assert.doesNotMatch(page, /monthImported[^\n]*(monthReports|tillMonths|resolveMonth)/);
  // Ay rakamı (tillMonths) içe aktarılanı bilmez
  const month = page.slice(page.indexOf("const monthLine = kasaMonthLine("), page.indexOf("const todays ="));
  assert.doesNotMatch(month, /monthImported|importedDays/);
});

test("ay rakamı ve öbür ekranlar içe aktarılan günü okumaz: yalnız eski kasa dönemi ucu, Kasa'nın listesi, içe aktarma, şube silme ve para birimi kilidi", () => {
  const readers = walk("src").filter((f) => /\bs\.modposImportDays\b|\bloadImportedDays\(|\bloadKasaImportedDays\(/.test(read(f)));
  assert.deepEqual(readers.sort(), ["src/app/panel/kasa/page.tsx", "src/server/actions/branches.ts", "src/server/asilpos/modpos-gecmis.ts", "src/server/asilpos/modpos-gunler.ts", "src/server/branches.ts"]);
  // Para birimi kilidi (KP-8) yalnız varlığa bakar (exists), rakam okumaz
  const kilit = read("src/server/actions/branches.ts");
  assert.deepEqual(kilit.match(/[^\n]*\bs\.modposImportDays\b[^\n]*/g), ["    varMi(s.modposImportDays),"]);
  assert.match(kilit.slice(kilit.indexOf("async function paraKaydiVar")), /sql`exists \(select 1 from \$\{t\} where/);
  for (const f of ["src/server/data/cash-reports.ts", "src/lib/cash-month.ts"]) assert.doesNotMatch(read(f), /modposImportDays|modpos_import_days|loadKasaImportedDays/, f);
});

test("tek kaynak: Kasa'nın yükleyicisi ucun girdilerini kullanır (sırası Kasa raporu'nunki: rapor > föy > içe aktarılan); şube verilen kasanın", () => {
  const serve = read("src/server/asilpos/modpos-gunler.ts");
  const kasa = serve.slice(serve.indexOf("export async function loadKasaImportedDays"), serve.indexOf("export async function loadKasaFirstDay"));
  assert.match(kasa, /kasaImportedDays\(await loadModposDayInputs\(db, sube, window\), window\)/);
  assert.match(serve.slice(serve.indexOf("export async function loadModposDays")), /loadModposDayInputs\(db, sube, window\)/);
  const page = read("src/app/panel/kasa/page.tsx");
  assert.match(page, /loadKasaImportedDays\(getDb\(\), view\.till, `\$\{month\}-01`, monthEnd\)\.catch\(\(\) => \[\]\)/);
  assert.match(page, /loadKasaFirstDay\(getDb\(\), view\.till\)\.catch\(\(\) => undefined\)/);
  // Yalnız yöneticinin görünümünde (personelin dalı bunları hiç okumaz)
  assert.ok(page.indexOf("loadKasaImportedDays(") > page.indexOf("if (!admin) {"), "personel dalından sonra");
  // Aynı gün iki kez çizilmez: yalnız raporu ve onay bekleyen geç raporu olmayan günler
  assert.match(page, /const importedDays = shownImportedDays\(days, latePending, monthImported\);/);
});

test("salt okunur satır: düzenleme, Gir ve tıklama yok; bekleyen geç rapor satırı önce gelir", () => {
  const ui = read("src/app/panel/kasa/cash-history.tsx");
  const row = ui.slice(ui.indexOf("if (!report && !latePending[date]?.[0] && imported[date])"), ui.indexOf("const waiting = latePending[date]?.[0];"));
  assert.ok(row.length > 100, "satır bulundu");
  assert.match(row, /\{IMPORTED_LABEL\}/);
  assert.doesNotMatch(row, /ButtonLink|onClick|<button|href=/);
  for (const field of ["d.ciro", "d.payments", "d.others", "d.figures", "d.kdv"]) assert.ok(row.includes(field), field);
  assert.match(ui, /\{importedLine \? <p className="-mt-2 px-5 pb-4 text-\[13px\] leading-5 text-ink-mute">\{importedLine\}<\/p> : null\}/);
});

test("ay seçici: şubenin en eski verisinden bu aya; veri yoksa bu ay; eski bağlantının ayı da listede", () => {
  assert.deepEqual(kasaMonthOptions("2026-07-09", "2026-11", "2026-11-30"), ["2026-11", "2026-10", "2026-09", "2026-08", "2026-07"]);
  assert.deepEqual(kasaMonthOptions(null, "2026-11", "2026-11-30"), ["2026-11"]);
  assert.deepEqual(kasaMonthOptions("2026-11-03", "2026-11", "2026-11-30"), ["2026-11"]);
  assert.deepEqual(kasaMonthOptions("2026-10-20", "2026-08", "2026-11-30"), ["2026-11", "2026-10", "2026-09", "2026-08"]);
  assert.deepEqual(kasaMonthOptions("2025-12-31", "2026-02", "2026-02-10"), ["2026-02", "2026-01", "2025-12"], "yıl geçişi");
  // Önceki ay oku listenin başında durur; şubenin en eski günü okunamadıysa sınırsız (önceki aylara yine gidilir)
  const months = kasaMonthOptions("2026-07-09", "2026-11", "2026-11-30");
  assert.equal(kasaPrevMonth(months, "2026-11", false), "2026-10");
  assert.equal(kasaPrevMonth(months, "2026-07", false), null);
  assert.equal(kasaPrevMonth([], "2026-11", true), "2026-10", "okunamadı: ok kaybolmaz");
  assert.equal(kasaPrevMonth([], "2026-07", true), "2026-06");
  const page = read("src/app/panel/kasa/page.tsx");
  assert.match(page, /const firstDayUnknown = firstDay === undefined;/);
  assert.match(page, /const months = firstDayUnknown \? \[\] : kasaMonthOptions\(firstDay, month, today\);/);
  assert.match(page, /const prevMonth = kasaPrevMonth\(months, month, firstDayUnknown\);/);
  assert.match(page, /prevHref=\{prevMonth \? `\/panel\/kasa\?ay=\$\{prevMonth\}` : null\}/);
});

test("ay seçici telefon kurallarına uyar: panelin ortak seçicisi (16px yazı, dokunmatikte 44px), kendi <select>'i yok", () => {
  const ui = read("src/app/panel/kasa/cash-history.tsx");
  assert.match(ui, /import \{ MonthPicker \} from "@\/components\/panel\/month-picker";/);
  // Seçicinin listesi eskiden yeniye (oklar sırayla gider); kartın ayları en yeni önce
  assert.match(ui, /<MonthPicker months=\{\[\.\.\.months\]\.reverse\(\)\} value=\{month\} \/>/);
  assert.doesNotMatch(ui, /<select/);
  const picker = read("src/components/panel/month-picker.tsx");
  assert.match(picker, /text-base[^"]*sm:text-sm/, "telefonda 16px (iOS yakınlaştırmasın)");
  assert.match(picker, /pointer-coarse:h-11/, "dokunmatikte 44px");
});

test("başlıktaki sayı listedeki etiketli satırlarla tutar: onay bekleyen geç raporu olan gün sayılmaz", () => {
  const days = [
    { date: "2026-07-12", report: null },
    { date: "2026-07-11", report: { id: 1 } },
    { date: "2026-07-10", report: null },
    { date: "2026-07-09", report: null },
  ];
  const imported = ["2026-07-09", "2026-07-10", "2026-07-11", "2026-07-12", "2026-08-01"].map((date) => ({ date, ciro: 100 }));
  const shown = shownImportedDays(days, { "2026-07-10": [{ id: 5, requestedByName: "Ayşe" }], "2026-07-12": [] }, imported);
  assert.deepEqual(
    shown.map((d) => d.date),
    ["2026-07-09", "2026-07-12"],
    "10 Temmuz bekleyen geç rapor ('Onay bekliyor' satırı), 11 Temmuz rapor; 1 Ağustos ayın listesinde yok",
  );
  assert.equal(importedMonthLine(shown, ANA_PARA_BICIMI), `Eski kasadan içe aktarılan: 2 gün, ${money(200)} (ay rakamına ayrıca girmez; ay rakamı Satışlar'dan)`);
  // Satırın koşulu da aynı: bekleyen geç rapor satırı önce gelir
  assert.match(read("src/app/panel/kasa/cash-history.tsx"), /if \(!report && !latePending\[date\]\?\.\[0\] && imported\[date\]\)/);
});

test("KDV: saklanan döküm yoksa ya da ciroyu tutmuyorsa satır %10 varsayımını söyler (eski kasanın dökümü sanılmasın)", () => {
  const window = { from: "2026-07-01", to: "2026-07-31" };
  // Ciro 1.175 TL: 100 + 1.000 + 50 + 20 + 5
  const days = kasaImportedDays(
    [
      input("ice_aktarim", "2026-07-09", 1_000, { vat: [{ rate: 10, total: 975, vat: 88.64 }, { rate: 20, total: 200, vat: 33.33 }] }),
      input("ice_aktarim", "2026-07-10", 1_000, { vat: null }),
      input("ice_aktarim", "2026-07-11", 1_000, { vat: [{ rate: 10, total: 975, vat: 88.64 }, { rate: 20, total: 200.01, vat: 33.34 }] }),
      input("kasa_raporu", "2026-07-12", 1_000),
      input("ice_aktarim", "2026-07-12", 1_000, { vat: null }),
      input("ice_aktarim", "2026-07-13", 0, { cash: 0, mealCard: 0, online: 0, other: 0, vat: null }),
    ],
    window,
  );
  assert.deepEqual(
    days.map((d) => [d.date, d.kdvVarsayim]),
    [
      ["2026-07-09", null],
      ["2026-07-10", "yok"],
      ["2026-07-11", "tutmuyor"],
      ["2026-07-13", null],
    ],
    "12 Temmuz'un raporu kazanır; cirosuz günde KDV satırı yok",
  );
  const [ok, none, off, zero] = days.map((d) => importedDayView(d, ANA_PARA_BICIMI));
  assert.equal(ok.kdv, `KDV: %10 matrah ${money(886.36)} · KDV ${money(88.64)} · %20 matrah ${money(166.67)} · KDV ${money(33.33)}`);
  assert.equal(none.kdv, `KDV dökümü yok (%10 sayıldı): matrah ${money(1_068.18)} · KDV ${money(106.82)}`);
  assert.equal(off.kdv, `KDV dökümü ciroyu tutmuyor (%10 sayıldı): matrah ${money(1_068.18)} · KDV ${money(106.82)}`);
  assert.equal(zero.kdv, null);
  // Ucun günü değişmez: kdvVarsayim yalnız Kasa'nın satırına eklenir
  const endpoint = modposDays([input("ice_aktarim", "2026-07-10", 1_000, { vat: null })], window);
  const { kdvVarsayim, ...rest } = days[1];
  assert.equal(kdvVarsayim, "yok");
  assert.deepEqual(rest, endpoint[0]);
  assert.equal(modposKdvVarsayim(0, null), null);
});

test("görünen metin: 'lafmaliyet' ve 'ladmin' yok", () => {
  const lib = read("src/lib/kasa-gunden-gune.ts");
  const strings = [...lib.matchAll(/(["`])((?:(?!\1).)*)\1/g)].map((m) => m[2]);
  assert.ok(strings.some((x) => x.includes("içe aktar")), "metinler bulundu");
  for (const x of strings) assert.doesNotMatch(x, /lafmaliyet|ladmin/i, x);
  const ui = read("src/app/panel/kasa/cash-history.tsx");
  const row = ui.slice(ui.indexOf("if (!report && !latePending[date]?.[0] && imported[date])"), ui.indexOf("const waiting = latePending[date]?.[0];"));
  assert.doesNotMatch(row, /lafmaliyet|ladmin/i);
});
