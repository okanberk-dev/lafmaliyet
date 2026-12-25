// Mağazanın açılışında ekranın doğru söylemesi (saf): Satışlar'ın ay kutusu AsilPOS'un indirimini bir kez sayar; kasa
// raporundaki sistemin kendi sözleri (gönderen adı, not, "Banka") okuyanın dilinde, kişinin yazdığı olduğu gibi; kafenin
// işlerini anlatan metinler mağazada mağazanınkiyle. Kafenin metinleri değişmez.
// Gerçek Postgres'teki eşi: tests/magaza-acilis-metinleri-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { kasaCikanMetin } from "../src/app/panel/kasa/cikan-metin";
import { kasaMetin } from "../src/app/panel/kasa/metin";
import { dayTasks, eveningCashText, type DayFacts } from "../src/app/panel/bugun/logic";
import { listVsPos } from "../src/app/panel/satislar/sales-logic";
import { baglamSatiri, contextLineOf } from "../src/components/panel/nav";
import { ASILPOS_AUTO_BY, dayEndSubject, dayEndSubjectMarks } from "../src/lib/asilpos/gun-sonu";
import { OTOMATIK_YAZAR } from "../src/lib/asilpos/eski-adlar";
import { yazarDilinde } from "../src/lib/asilpos/otomatik-not";
import { ASILPOS_STAFF_BEFORE_DAY_END_TEXT, ASILPOS_STAFF_BEFORE_DAY_END_TEXT_BEKO, staffBeforeDayEndTextOf } from "../src/lib/asilpos/foto";
import { ASILPOS_SWITCH_EFFECTS, SWITCH_REMOVE_TEXT, switchEffects } from "../src/lib/asilpos/switch";
import { asilposStaffEntryLine } from "../src/lib/asilpos/cash-moves";
import { asilposListPart } from "../src/lib/cash-month";
import { lineChanges, lineText } from "../src/lib/cash-out-requests";
import { ladminOuts } from "../src/lib/cash-ladmin";
import { cashOutLabel, cashOutNoteOf, cashOutNoteText, cashOutShortLabel, type CashOutLine } from "../src/lib/cash-outs";
import { revisionChanges } from "../src/lib/cash-report";
import { fieldValue } from "../src/lib/cash-requests";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";

const read = (p: string) => readFileSync(p, "utf8");
const kes = ortakBicim("en").paraBicimi("KES");

test("Satışlar'ın ay kutusu: AsilPOS'un indirimden sonraki satırlarından ayın indirimi ikinci kez düşülmez; gerçekten farklı liste yine uyarır", () => {
  const ay = (inLines: number) => ({ month: "2026-12", kasa: { till: { asilposDiscounts: inLines } } }) as never;
  // Bütün ay AsilPOS'ta ve ay ortasında açılan mağaza
  for (const [ilkGun, inLines] of [["2026-12-01", 0], ["2026-12-10", 1_925]] as const) {
    const asilpos = asilposListPart(ay(inLines), ilkGun);
    assert.deepEqual(listVsPos({ list: 29_011, discount: 1_925, pos: 29_011, asilpos }), { discount: 0, diff: 0 }, ilkGun);
    assert.equal(listVsPos({ list: 25_000, discount: 1_925, pos: 29_011, asilpos }).diff, -4_011, "farklı liste");
  }
  assert.equal(listVsPos({ list: 29_011, discount: 1_925, pos: 29_011, asilpos: null }).diff, -1_925);
  // Sayfanın iki formu da aynı payı alır
  assert.equal(read("src/app/panel/satislar/page.tsx").match(/asilposListPart\(formInfo, /g)?.length, 2);
});

test("otomatik raporun göndereni okuyanın dilinde; kişi adı ve Türkçe ekran aynı", () => {
  for (const ad of [ASILPOS_AUTO_BY, OTOMATIK_YAZAR]) {
    assert.equal(yazarDilinde(ad, "en"), "AsilPOS (automatic)");
    assert.equal(yazarDilinde(ad, "tr"), ad);
  }
  for (const ad of ["AsilPOS", "Ayşe", "AsilPOS (otomatik) Ayşe", ""]) assert.equal(yazarDilinde(ad, "en"), ad);
  const degisen = (dil: "tr" | "en") => revisionChanges({ countedByName: ASILPOS_AUTO_BY }, { countedByName: "Ayşe" }, kes, dil)[0];
  assert.deepEqual([degisen("en").from, degisen("en").to], ["AsilPOS (automatic)", "Ayşe"]);
  assert.equal(degisen("tr").from, ASILPOS_AUTO_BY);
});

test("kasadan çıkanlar: yalnız sistemin 'Banka' ve 'teslim' sözü çevrilir, kişinin yazdığı ad ve kayıt aynı", () => {
  const teslim = (store: string | null) => ({ kind: "teslim" as const, amount: 5_000, store, description: null });
  assert.equal(cashOutLabel(teslim("Banka"), "en"), "Handover · Bank");
  assert.equal(cashOutShortLabel(teslim("Banka"), "en"), "Handover · Bank");
  assert.equal(cashOutLabel(teslim("Banka")), "Teslim · Banka");
  assert.equal(cashOutLabel(teslim("Banka Müdürü"), "en"), "Handover · Banka Müdürü");
  // Harcamanın yeri kişinin yazdığıdır
  assert.equal(cashOutLabel({ kind: "harcama", amount: 1, store: "Banka", description: null }, "en"), "Banka");
  const not = cashOutNoteOf([teslim("Banka"), teslim("Grace"), teslim(null), { kind: "harcama", amount: 1, store: "Banka", description: null }])!;
  assert.equal(not, "teslim (Banka), teslim (Grace), teslim, Banka", "kayıt Türkçe");
  const otomatik = { otomatik: true };
  assert.equal(cashOutNoteText(not, "en", otomatik), "handover (Bank), handover (Grace), handover, Banka");
  assert.equal(cashOutNoteText(not, "tr", otomatik), not);
  assert.equal(cashOutNoteText("banka teslim makbuzu", "en", otomatik), "banka teslim makbuzu");
  // Raporu gönderen AsilPOS olsa da yalnız AsilPOS'un yazdığı not çevrilir (kişinin notu düzeltmede kalır)
  assert.equal(fieldValue("cashOutNote", { cashOutNote: "teslim (Banka)", countedByName: "Ayşe" }, kes, "en", "teslim (Banka)"), "handover (Bank)");
  for (const oto of [null, "teslim (Banka), Önceki gün nakit iadesi"])
    assert.equal(fieldValue("cashOutNote", { cashOutNote: "teslim (Banka)", countedByName: ASILPOS_AUTO_BY }, kes, "en", oto), "teslim (Banka)");
  assert.equal(ladminOuts([{ ...teslim("Banka"), categoryName: null, createdByName: null }], "en")[0].label, "Bank");
  assert.equal(fieldValue("note", { note: "AsilPOS gün sonundan otomatik yazıldı." }, kes, "en"), "Written automatically from the AsilPOS end of day.");
  assert.equal(fieldValue("countedByName", { countedByName: ASILPOS_AUTO_BY }, kes, "en"), "AsilPOS (automatic)");
  const satir = { ...teslim("Banka"), categoryId: null, receiptDate: null, vat: null, docType: "yok" as const, photoId: null } as never;
  assert.match(lineText(satir, kes, "en"), /^Handover · Bank · /);
  assert.ok(lineChanges(satir, { ...(satir as object), store: "Grace" } as never, kes, "en").some((x) => x.endsWith(": Bank → Grace")));
});

test("'Neye çıktı' notu: yalnız sistemin yazdığı not çevrilir; kişinin sözü, virgüllü ad ve önceki gün iadesi", () => {
  const satir = (kind: CashOutLine["kind"], store: string | null, description: string | null = null): CashOutLine => ({ kind, amount: 1, store, description });
  const otomatik = { otomatik: true };
  // Kişinin yazdığı not: sistemin sözüyle aynı kelime geçse de olduğu gibi
  for (const not of ["buz, teslim, süt", "teslim", "teslim (Banka)", "su, Önceki gün nakit iadesi"])
    for (const o of [{}, { otomatik: false }, { lines: [satir("harcama", "Migros")] }]) assert.equal(cashOutNoteText(not, "en", o), not, `${not} ${JSON.stringify(o)}`);
  // Notu AsilPOS yazdı: adın içindeki virgül ve parantez bölmez, iade satırı da sistemindir
  assert.equal(cashOutNoteText("teslim (Ali, Veli)", "en", otomatik), "handover (Ali, Veli)");
  assert.equal(cashOutNoteText("Buz, teslim (Ali (müdür), Veli), teslim (Banka), Önceki gün nakit iadesi", "en", otomatik), "Buz, handover (Ali (müdür), Veli), handover (Bank), Cash refunds for earlier days");
  assert.equal(cashOutNoteText("Önceki gün nakit iadesi makbuzu", "en", otomatik), "Önceki gün nakit iadesi makbuzu");
  // Yönetici başka bir alanı düzeltince gönderen kişi olur; satırsız günün iade notu yine sistemindir
  assert.equal(cashOutNoteText("Önceki gün nakit iadesi", "en", {}), "Cash refunds for earlier days");
  // Kişinin gönderdiği raporda satırlardan kendiliğinden yazılan not: satırlardan yeniden kurulur, satırdaki söz kişinindir
  const lines = [satir("harcama", null, "teslim"), satir("teslim", "Ali, Veli"), satir("teslim", "Banka"), satir("harcama", null)];
  assert.equal(cashOutNoteOf(lines), "teslim, teslim (Ali, Veli), teslim (Banka), harcama", "kayıt Türkçe");
  assert.equal(cashOutNoteText(cashOutNoteOf(lines)!, "en", { lines }), "teslim, handover (Ali, Veli), handover (Bank), expense");
  assert.equal(cashOutNoteText(`${cashOutNoteOf(lines.slice(1, 3))}, Önceki gün nakit iadesi`, "en", { lines: lines.slice(1, 3) }), "handover (Ali, Veli), handover (Bank), Cash refunds for earlier days");
});

test("geçiş günü onayı: mağazada kısa liste, kafenin sözleri yok, yazılmış raporun sayıldığını söyler; kafenin listesi aynı", () => {
  const o = { branchName: "Nairobi", modposNames: ["Tuzla"], stockEstimate: true };
  const tr = switchEffects({ ...o, isTuru: "perakende" });
  assert.equal(tr.length, 5);
  for (const e of [...tr, SWITCH_REMOVE_TEXT]) assert.doesNotMatch(e, /kafe|yemek kart|hammadde|eski kasa|tahmini|Komisyon|site|Tuzla|hiçbir (?:toplama|hesaba)/i);
  assert.match(tr[0], /Satışlar ve Kasa raporu bu günden itibaren/);
  assert.match(tr[1], /deneme sayılır: ürün satışları sayılmaz, Kasa raporu yazılmaz/);
  assert.match(tr[2], /mağazanın kataloğundan/);
  assert.match(tr[3], /geriye alınırsa aradaki günler toplamlara girer/);
  for (const e of [tr[4], SWITCH_REMOVE_TEXT]) assert.match(e, /Kasa raporları kalır ve sayılır/);
  const marina = { branchName: "Marina", modposNames: ["Tuzla"], stockEstimate: true };
  for (const isTuru of [undefined, null, "kafe"]) assert.deepEqual(switchEffects({ ...marina, isTuru }), ASILPOS_SWITCH_EFFECTS);
  // Kafede de yazılmış rapor kayıttır, silinene kadar sayılır
  assert.equal(
    ASILPOS_SWITCH_EFFECTS[6],
    "AsilPOS'tan gelen bu günden önceki günler deneme sayılır: Ayarlar'da görünür, ürün satışları sayılmaz, Kasa raporu yazılmaz. Yazılmış Kasa raporları kalır ve sayılır; denemeyse silin.",
  );
});

test("gün sonundan önce personel: Türkiye'nin cihazı olmayan şubede fotoğraf istenmez; kafelerin metni aynı", () => {
  assert.equal(staffBeforeDayEndTextOf("cihazsiz"), "Kapanışta AsilPOS'ta Günü kapat'a basın; rapor AsilPOS'tan gelir.");
  assert.equal(staffBeforeDayEndTextOf("cihazsiz", "en"), "At closing, press Close the day in AsilPOS; the report comes from AsilPOS.");
  assert.equal(staffBeforeDayEndTextOf(false), ASILPOS_STAFF_BEFORE_DAY_END_TEXT);
  assert.equal(staffBeforeDayEndTextOf(true), ASILPOS_STAFF_BEFORE_DAY_END_TEXT_BEKO);
  assert.equal(eveningCashText("AsilPOS", "cihazsiz", "en"), staffBeforeDayEndTextOf("cihazsiz", "en"));
  const aksam = (cash: object) =>
    dayTasks(
      { role: "staff", now: new Date("2026-11-24T21:00:00+03:00"), waste: null, asilposSwitch: "2026-11-01", stock: null, cash: { today: null, yesterday: null, firstDate: "2026-11-01", ...cash } } as unknown as DayFacts,
      kes,
    ).find((t) => t.key === "kasa")!.detail;
  assert.doesNotMatch(aksam({ cihazsiz: true }), /Pavo|fotoğraf/);
  assert.match(aksam({}), /Pavo'nun gün sonu fişinin/);
});

test("bağlam satırı mağazada menünün adıyla: 'Mağaza' / 'Store'; kafede ve Tümü'de 'Kafe'", () => {
  const yol = "/panel/kontrol";
  assert.equal(baglamSatiri("tr", "perakende")(yol, "admin", "Kontrol listeleri"), "Mağaza");
  assert.equal(baglamSatiri("en", "perakende")(yol, "admin", "Checklists"), "Store");
  for (const isTuru of [undefined, null, "kafe"]) assert.equal(baglamSatiri("tr", isTuru)(yol, "admin", "Kontrol listeleri"), contextLineOf(yol, "admin", "Kontrol listeleri"));
  assert.equal(baglamSatiri("tr")(yol, "admin", "Kontrol listeleri"), "Kafe");
  for (const f of ["page", "[id]/page", "gecmis/page", "duzenle/page", "duzenle/[id]/page"]) {
    const src = read(`src/app/panel/kontrol/${f}.tsx`);
    assert.equal(src.match(/isTuru=\{isTuru\}/g)?.length, src.match(/<PageHeader\b/g)?.length, f);
  }
});

test("kasa raporunun yardım satırları mağazada mağazanın işleriyle, kafede aynı", () => {
  for (const dil of ["tr", "en"] as const) {
    const c = kasaCikanMetin(dil).cashOuts;
    // Personelin satırı mağazada zayiyi AsilPOS'a yollamaz (Stok çıkışı'na okutulur); kafede aynı
    assert.doesNotMatch(asilposStaffEntryLine(dil, "perakende"), /zayi|waste/i);
    for (const isTuru of [undefined, null, "kafe"]) assert.match(asilposStaffEntryLine(dil, isTuru), /zayi|waste/);
    for (const x of [c.magazaFisin, c.magazaKasadan, kasaMetin(dil).sayfa.magazadaAtilan]) assert.doesNotMatch(x, /market|buz|hammadde|groceries|\bice\b|ingredient/i);
  }
  const en = kasaCikanMetin("en").cashOuts;
  assert.equal(en.marketBuzTamirKasadan, "Groceries, ice, repairs… add what was paid from the till");
  assert.equal(kasaCikanMetin("tr").cashOuts.marketBuzTamirKasadan, "Market, buz, tamir… kasadan ödenenleri ekleyin");
});

test("gün sonu e-postasının konusundaki işaret okunur (deneme e-postası gidenle aynı olsun)", () => {
  const konu = (o: object) => dayEndSubject("Nairobi", "2026-12-23", { result: "kasa tutuyor", ...o });
  assert.deepEqual(dayEndSubjectMarks(konu({})), { recount: false, corrected: false });
  assert.deepEqual(dayEndSubjectMarks(`${konu({ corrected: true })} · Pavo FARK VAR`), { recount: false, corrected: true });
  assert.deepEqual(dayEndSubjectMarks(konu({ recount: true })), { recount: true, corrected: false });
});
