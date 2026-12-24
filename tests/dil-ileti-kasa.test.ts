// Kasa raporu, AsilPOS gün sonu, Pavo, fotoğraf ve çalışan e-postaları iki dilde (docs/BILDIRIMLER.md › Alıcının dili):
// İngilizcesinde Türkçe söz kalmaz, tutarlar aynı kalır yalnız biçimi değişir; Türkçesi verilmeyen dille aynı. Türkçenin
// bayt bayt aynılığını altın testler sınar (gun-sonu-eposta-duzeni, whatsapp-kor); gönderimi tests/dil-ileti-db.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { pavoView, renderPavoMail } from "../src/lib/asilpos/bank-pos";
import { photoCheckIn, photoCheckText, type AsilposPhotoCheck } from "../src/lib/asilpos/foto";
import { ASILPOS_AUTO_BY, bankPosAuto, dayEndSubjectMarks, dayEndSubjectNoCount, GAP_TEXT, renderDayEnd, renderPhotoMail, renderStaffDayEnd, type DayEndMail } from "../src/lib/asilpos/gun-sonu";
import { gunSonuMetin } from "../src/lib/asilpos/gun-sonu-metin";
import { asilposKasaMetin } from "../src/lib/asilpos/kasa-metin";
import { cashEmailSections, lateCorrections, revisionDataOf, whatsappText } from "../src/lib/cash-report";
import { approvalLine, lateApprovalLine } from "../src/lib/cash-requests";
import { paraBicimi } from "../src/lib/format";
import { renderCashReport } from "../src/server/notify/cash-report-template";

import { SAMPLES } from "./helpers/gun-sonu-eposta-ornek";
import { ingilizceIleti, turkceSozler } from "./helpers/ileti-ingilizce";

const KES = paraBicimi("KES");
const marina = SAMPLES.marina;

/** Kişinin yazdıkları ve kasanın kendi adları: çevrilmez */
const VERI = ["Ayşe", "Mehmet", "Okan", "Elif", "buz", "Süt", "süt", "Çay", "Nakit", "Kredi kartı", "Havale", "yoğun gün.", "Kapanış notu (AsilPOS):", marina.report.note ?? ""];
/** İki dildeki tutarlar: binlik ve kuruş işareti atılınca aynı */
const rakamlar = (t: string) => [...t.matchAll(/\d[\d.,]*(?=\s?(?:₺|KES))/g)].map((m) => m[0].replace(/[.,]/g, ""));

/** Mağazanın İngilizce adlı günü: fotoğraf ve Pavo yok */
const gun = (o: Partial<DayEndMail> = {}): DayEndMail => ({
  branchName: "Westlands", date: "2026-12-03", para: KES, marka: "asil", mobilPara: true, turkiyeCihazi: false,
  z: { ...marina.dayEnd.z, zNo: 12, receipts: 9, zTotal: 29_011, cash: 9_011, card: 15_000, other: 5_000, openingCash: 2_000, cashIn: 100, cashOut: 250, expectedCash: 10_861, countedCash: 10_811, cashDiff: -50, handedOver: 4_000 },
  payments: [{ name: "Cash", zField: "cash", channel: null, count: 5, amount: 9_011, kind: "nakit" }, { name: "M-Pesa", zField: "other", channel: null, count: 2, amount: 5_000, kind: "mobil" }] as DayEndMail["payments"],
  ikram: [], values: null, missing: [], report: "auto", corrected: false,
  yesterday: { date: "2026-12-02", zTotal: 26_000 }, lastWeek: { date: "2026-11-26", zTotal: null }, online: null, link: "https://panel.ornek.com/panel/kasa?gun=2026-12-03&sube=westlands",
  ...o,
});

test("gün sonu e-postası İngilizce: konu, ön izleme, gövde, düğme; aynı günün Türkçesiyle aynı tutarlar", () => {
  const en = renderDayEnd(gun({ dil: "en" }));
  ingilizceIleti("gün sonu", en);
  assert.equal(en.subject.replace(/\s/g, " "), "Cash report KR-20261203 · Westlands · Thursday 3 December · 50 KES short");
  assert.match(en.html, />Total sales 29,011\sKES · 50\sKES short/, "ön izleme satırı");
  assert.match(en.html, />Open in the panel</);
  assert.deepEqual(en.text.split("\n").slice(0, 3), ["Asil admin panel · AsilPOS end of day · Westlands", "Thursday 3 December · no cash report saved", "Z no.: 12 · 9 receipts"]);
  assert.match(en.text, /\nPrevious day \(Wednesday 2 December\): 26,000\sKES \(12% more\)\nLast week \(Thursday 26 November\): not known\n/);
  assert.match(en.text, / (?:M-Pesa|Mobile money)[^\n]*: 5,000\sKES\n/);
  const tr = renderDayEnd(gun());
  assert.deepEqual(rakamlar(en.text), rakamlar(tr.text));
  assert.deepEqual(renderDayEnd(gun({ dil: "tr" })), tr);
});

test("gün sonunun her hâli İngilizce: sayımsız, düzeltilmiş, sayılmış, raporu yok, iade okunamadı, cihaz boşlukları", () => {
  const eksik = ["bankPos", "okc", "okcZNo", "countedCash", "photo"];
  const haller: Record<string, Partial<DayEndMail>> = {
    sayimsiz: { report: "no-count", z: { ...gun().z, countedCash: null, cashDiff: null } },
    duzeltildi: { report: "updated", corrected: true },
    sayildi: { recount: true, corrected: true },
    elle: { report: "human", by: null },
    yok: { report: "none" },
    iade: { iadelerOkunamadi: true },
    eksik: { missing: eksik, turkiyeCihazi: true, bankPos: null, okc: null },
    pavosuz: { turkiyeCihazi: true, bankPos: { ...marina.dayEnd.bankPos!, status: "failed", errorCode: "5085", message: null } },
  };
  for (const [ad, h] of Object.entries(haller)) {
    const m = renderDayEnd(gun({ ...h, dil: "en" }));
    ingilizceIleti(ad, m);
    assert.deepEqual(rakamlar(m.text), rakamlar(renderDayEnd(gun(h)).text), `${ad}: aynı tutarlar`);
  }
  assert.match(renderDayEnd(gun({ missing: eksik, turkiyeCihazi: true, dil: "en" })).text, /Missing: Card terminal \(Pavo end of day\), Cash register \(device documents\)/);
});

test("düzeltmenin nedeni İngilizcede de cümleye oturur", () => {
  const m = renderDayEnd(gun({ corrected: true, dil: "en", detail: { sections: [], correction: "Correction: counted later" } as never }));
  assert.match(m.text, /Corrected: counted later; the figures in this email replace the earlier ones\./);
});

test("kayıttaki konu Türkçedir: İngilizce konudan işaret okunmaz, Türkçesinden okunur", () => {
  const sayimsiz = gun({ report: "no-count", z: { ...gun().z, countedCash: null, cashDiff: null } });
  assert.equal(dayEndSubjectNoCount(renderDayEnd(sayimsiz).subject), true);
  assert.deepEqual(dayEndSubjectMarks(renderDayEnd(gun({ recount: true })).subject), { recount: true, corrected: false });
  assert.deepEqual(dayEndSubjectMarks(renderDayEnd(gun({ corrected: true })).subject), { recount: false, corrected: true });
  // Cihaz boşlukları raporun notuna Türkçe yazılır; e-postada alıcının dilinde
  assert.equal(bankPosAuto(null).gap, GAP_TEXT.bankMissing);
  assert.equal(GAP_TEXT, gunSonuMetin.tr.bosluk);
  assert.deepEqual(turkceSozler(bankPosAuto(null, null, "en").gap!), []);
});

test("kasa raporu e-postası İngilizce; onay satırları iki dilde", () => {
  for (const [ad, x] of Object.entries(SAMPLES)) {
    const para = ad === "marina" ? x.cashMeta.para : KES;
    const f = { ...x.report, note: "Quiet day", cashOutNote: "ice" };
    const meta = { ...x.cashMeta, para, integrity: undefined, photoDiffs: null, cashOuts: [], waste: null, countChanged: null, countChange: null, attention: null, approval: approvalLine("Grace", "Jane", "en") };
    const en = renderCashReport(f, { ...meta, dil: "en" });
    const kalan = turkceSozler(en.text, VERI);
    assert.deepEqual(kalan.filter((w) => !turkceSozler(renderCashReport(f, meta).text.split("\n").filter((l) => /Sayım|Sayılan nakit/.test(l)).join("\n")).includes(w)), [], `${ad}\n${en.text}`);
    assert.match(en.subject, /^Cash report KR-/);
    assert.match(en.text, /Grace/);
    assert.deepEqual(rakamlar(en.subject), rakamlar(renderCashReport(f, meta).subject));
  }
  assert.deepEqual(turkceSozler(lateApprovalLine({ requester: "Grace", requestedAt: new Date("2026-12-03T18:00:00Z"), approver: "Jane", corrected: true }, "en")), []);
});

test("WhatsApp metni ve e-postanın bölümleri: dil verilmezse Türkçe", () => {
  const meta = { ...marina.cashMeta, branchName: "Marina" };
  assert.equal(whatsappText(marina.report, meta, { dil: "tr" }), whatsappText(marina.report, meta));
  assert.deepEqual(cashEmailSections(marina.report, meta, "tr"), cashEmailSections(marina.report, meta));
});

test("Pavo, fotoğraf ve çalışan e-postaları İngilizce", () => {
  const bankPos = marina.dayEnd.bankPos!;
  const pavo = renderPavoMail({ branchName: "Marina", date: "2026-12-03", bankPos, link: "https://panel.ornek.com", dil: "en" }, marina.dayEnd.para);
  ingilizceIleti("Pavo", pavo);
  // Batch'in nasıl alındığı da alıcının dilinde; Türkçesi AsilPOS'un gönderdiği söz
  const batches = (["otomatik", "elle"] as const).map((trigger, i) => ({ batchNo: `000${i + 1}`, at: "2026-12-03T20:00:00.000Z", total: 10, trigger, dayClosed: i === 1 }));
  const batchAdlari = (dil: "tr" | "en") => pavoView({ ...bankPos, batches }, marina.dayEnd.para, dil).batches.map((x) => x[0]);
  assert.deepEqual(batchAdlari("tr"), ["Batch 0001 · otomatik", "Batch 0002 · elle · kapanış"]);
  assert.deepEqual(batchAdlari("en"), ["Batch 0001 · automatic", "Batch 0002 · by hand · closed"]);
  assert.match(pavo.subject, /^Cash report KR-20261203 · Marina · Thursday 3 December · Pavo comparison/);
  const check = (state: AsilposPhotoCheck["state"]): AsilposPhotoCheck => ({ at: "2026-12-03T20:00:00Z", photos: 1, state, source: null, model: null, rows: [], issues: [], readBankPos: null });
  for (const state of ["uyumlu", "fark", "okunamadi", "okunmadi", "belirsiz"] as const)
    for (const attachments of [0, 1, 2]) {
      const m = renderPhotoMail({ branchName: "Marina", date: "2026-12-03", check: check(state), link: "https://panel.ornek.com", by: attachments ? "Grace" : null, attachments, reads: attachments ? [[["Total", "10"]], [["Total", "12"]]] : [], dil: "en" });
      ingilizceIleti(`fotoğraf ${state}`, m);
    }
  for (const kind of ["alindi", "sayim-yok"] as const) {
    const m = renderStaffDayEnd({ branchName: "Westlands", date: "2026-12-03", kind, z: { ...gun().z, mealCard: 5, other: 6 }, amounts: true, marka: "asil", dil: "en" }, KES);
    ingilizceIleti(`çalışanlar ${kind}`, m);
    if (kind === "alindi") assert.match(m.text, /Total sales: 29,011\sKES/);
  }
});

test("saklanan fotoğraf karşılaştırması İngilizcede İngilizce biçimle: tutar ve oran; tarih, Z no ve batch no olduğu gibi", () => {
  const tr = asilposKasaMetin.tr.foto;
  const satir = (label: string, photo: string, asilpos: string) => ({ label, photo, asilpos, ok: false });
  const rows = [
    satir(tr.yazarkasaToplami, "5.380 ₺", "5.330,50 ₺"),
    satir(tr.yazarkasaKdv, "%10 1.490 ₺ · %1 5,25 ₺ / %10 490 ₺", "%10 1.480 ₺"),
    satir(tr.bankaDokumu, "1.200 ₺ + 12.345,60 ₺", tr.okunamadi),
    satir(tr.fisinGunu, "03.12.2026", "04.12.2026"),
    satir(tr.yazarkasaZNo, tr.fotograftanOkundu("1.234 / 0041"), tr.gonderilmediRaporda("0042")),
    satir("Batch 0007", "1.000 KES", "1.001 KES"),
  ];
  const kayit: AsilposPhotoCheck = { at: "2026-12-03T20:00:00Z", photos: 1, state: "fark", source: null, model: null, rows, issues: rows.map((r) => tr.fotograftaAsilpos(r.label, r.photo, r.asilpos)), readBankPos: null };
  assert.equal(photoCheckIn(kayit, "tr"), kayit, "Türkçede kayıt olduğu gibi");
  const en = asilposKasaMetin.en.foto;
  const out = photoCheckIn(kayit, "en");
  assert.deepEqual(out.rows.map((r) => [r.photo, r.asilpos].map((x) => x.replaceAll("\u00a0", " "))), [
    ["5,380 ₺", "5,330.50 ₺"],
    ["10% 1,490 ₺ · 1% 5.25 ₺ / 10% 490 ₺", "10% 1,480 ₺"],
    ["1,200 ₺ + 12,345.60 ₺", en.okunamadi],
    ["03.12.2026", "04.12.2026"],
    [en.fotograftanOkundu("1.234 / 0041"), en.gonderilmediRaporda("0042")],
    ["1,000 KES", "1,001 KES"],
  ]);
  const need = { count: 1, slip: true, z: false } as Parameters<typeof photoCheckText>[1];
  for (const metin of [out.issues.join("; "), photoCheckText(kayit, need, 1, "en")]) {
    assert.deepEqual(turkceSozler(metin), []);
    assert.doesNotMatch(metin, /%\d|\d\.\d{3}\s(?:₺|KES)|,\d{2}\s₺/);
  }
});

test("otomatik raporun göndereni ertesi gün değişen raporun uyarısında alıcının dilinde", () => {
  const rapor = { ...marina.report, date: "2026-10-22", handedOver: 2_040, revision: 2, cashDiff: -120, countedByName: null, submittedBy: null, submittedByName: ASILPOS_AUTO_BY, createdAt: "2026-10-22T18:00:00.000Z", updatedAt: "2026-10-23T07:05:00.000Z" };
  const surumler = [{ revision: 1, data: revisionDataOf({ ...rapor, handedOver: 2_400 }), submittedBy: 2, submittedByName: "Ann", submittedAt: "2026-10-22T18:00:00.000Z" }];
  const kim = (dil: "tr" | "en", oneren?: string) => lateCorrections(rapor, surumler, 99, KES, oneren ? new Map([[2, oneren]]) : undefined, dil)?.by;
  assert.deepEqual(kim("tr"), ["AsilPOS (otomatik)"]);
  assert.deepEqual(kim("en"), ["AsilPOS (automatic)"]);
  assert.deepEqual(kim("en", "Mehmet"), ["Mehmet proposed · AsilPOS (automatic) approved"]);
});
