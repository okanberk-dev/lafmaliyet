// AsilPOS'un otomatik raporu ve sunucunun metinleri okuyanın dilinde (docs/DIL.md). Kayıt, WhatsApp ve e-posta Türkçe kalır.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { kasaGunMetin } from "../src/app/panel/kasa/gun-metin";
import { eldekiMetin } from "../src/app/panel/sayim/eldeki/metin";
import { staffAutoNote } from "../src/lib/asilpos/foto";
import { asilposOpeningNote, autoNote, GAP_TEXT } from "../src/lib/asilpos/gun-sonu";
import { IADELER_OKUNAMADI_TEXT, iadelerOkunamadiText } from "../src/lib/asilpos/iadeler";
import { autoMobileOf } from "../src/lib/asilpos/prefill";
import { carryDiffText } from "../src/lib/cash-report";
import { cozHata } from "../src/lib/dil/hata";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { OKC_PHOTOS_TEXT, okcPhotosText } from "../src/lib/photo-rules";
import { BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI } from "../src/lib/yabanci-rapor";
import { BRANCH_REQUIRED, SCOPE_CHANGED } from "../src/lib/branches";

const kaynak = (p: string) => readFileSync(join(import.meta.dirname, "..", p), "utf8");
const para = ANA_PARA_BICIMI;
const dolu = { bankPos: 1, okcTotal: 1 };

test("otomatik not İngilizcede: sistemin her cümlesi çevrilir, kasada yazılan metin kalır; Türkçesi birebir", () => {
  const mobil = autoMobileOf([{ amount: 1_250.5, kind: "mobil" }], 100, para).note!;
  const not = autoNote({
    gaps: [GAP_TEXT.bankMissing, GAP_TEXT.okcMissing],
    carry: `Açılış önceki raporun devrinden ${carryDiffText({ diff: -1_250.5 }, para)}; AsilPOS'taki açılış yazıldı.`,
    opening: asilposOpeningNote({ expectedOpening: 2_000, openingDiff: 500, openingReason: "bozuk kondu", openingCorrection: null }, true, para),
    closeNote: "2 bardak kırıldı",
    iadeOkunamadi: true,
    mobil,
  });
  const tr = staffAutoNote(not, { bankPos: null, okcTotal: null })!;
  assert.equal(tr, `${not.slice(0, not.lastIndexOf(" Eksik: "))} Banka POS henüz gelmedi; yönetici ilgileniyor. Yazarkasa belgeleri henüz gelmedi; yönetici ilgileniyor.`);
  const en = staffAutoNote(not, { bankPos: null, okcTotal: null }, "en")!;
  assert.equal(
    en.replace(/\u00a0/g, " "),
    [
      "Written automatically from the AsilPOS end of day.",
      "The opening cash is 1,250.50 ₺ less than the previous report’s carry-over; the opening in AsilPOS was used.",
      "Reason (AsilPOS): bozuk kondu.",
      "Closing note (AsilPOS): 2 bardak kırıldı.",
      iadelerOkunamadiText("en"),
      "Mobile money wasn’t filled in: mobile money payments in AsilPOS (1,250.50 ₺) are more than Other (100 ₺).",
      "The card terminal total hasn’t arrived yet; an admin is looking into it.",
      "The cash register documents haven’t arrived yet; an admin is looking into it.",
    ].join(" "),
  );
  assert.ok(not.includes(IADELER_OKUNAMADI_TEXT));
});

test("otomatik not: beklenen açılış, eksiksiz not ve elle yazılmış not", () => {
  const acilis = autoNote({ gaps: [], carry: null, opening: asilposOpeningNote({ expectedOpening: 2_000, openingDiff: -500, openingReason: "eksik çıktı", openingCorrection: null }, false, para) });
  assert.equal(staffAutoNote(acilis, dolu), acilis);
  assert.equal(staffAutoNote(acilis, dolu, "en")!.replace(/\u00a0/g, " "), "Written automatically from the AsilPOS end of day. The opening cash is 500 ₺ less than AsilPOS expected (expected 2,000 ₺); reason: eksik çıktı.");
  assert.equal(staffAutoNote("AsilPOS gün sonundan otomatik yazıldı.", dolu, "en"), "Written automatically from the AsilPOS end of day.");
  assert.equal(staffAutoNote("Kapanış notu (AsilPOS): elle", dolu, "en"), "Kapanış notu (AsilPOS): elle", "elle yazılmış not çevrilmez");
  assert.equal(staffAutoNote(null, dolu, "en"), null);
});

test("notun ekran çağrıları okuyanın dilini, WhatsApp metni şubenin dilini verir", () => {
  const sayfa = kaynak("src/app/panel/kasa/page.tsx");
  assert.match(sayfa, /<CashBreakdown report=\{\{ \.\.\.report, note: staffAutoNote\(report\.note, report, dil\)/);
  assert.match(kaynak("src/app/panel/kasa/cash-form.tsx"), /staffAutoNote\(report\.note, report, dil\)/);
  assert.match(kaynak("src/server/cash/whatsapp.ts"), /dil = subeDili\([\s\S]*staffAutoNote\(r\.note, r, dil\)/);
  assert.match(sayfa, /loadAsilposDayDetail\(date, undefined, view\.till, dil\)/);
  assert.match(sayfa, /lateRequestsByReport\(monthReports\.map\(\(r\) => r\.id\), dil\)/);
  assert.equal(sayfa.match(/loadKasaAsilpos\(date, undefined, undefined, dil\)/g)?.length, 2, "formun bilgi satırları");
  const kart = kaynak("src/app/panel/kasa/asilpos-day-card.tsx");
  assert.match(kart, /iadeOzetBasligi\(dil\), iadeBelgeBasligi\(dil\)/);
});

test("sunucunun düz attığı metinler okuyanın dilinde çözülür", () => {
  assert.equal(cozHata(OKC_PHOTOS_TEXT, "en"), okcPhotosText("en"));
  assert.equal(OKC_PHOTOS_TEXT, okcPhotosText("tr"));
  for (const t of [BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI, BRANCH_REQUIRED, SCOPE_CHANGED]) {
    assert.notEqual(cozHata(t, "en"), t);
    assert.equal(cozHata(t, "tr"), t);
  }
});

test("İngilizce sayım sözleri: bir fiş, bir adisyon tekil; fatura çekme düğmesi fotoğraf demez", () => {
  const dosyalar = ["src/app/panel/kasa/gun-metin.ts", "src/app/panel/kasa/form-metin.ts", "src/lib/kasa-raporu-metin.ts"].map(kaynak).join("\n");
  assert.doesNotMatch(dosyalar, /\$\{\w+\} (?:receipts|bills)`/);
  const m = kasaGunMetin.en;
  assert.deepEqual([m.reportSheet.fis("1"), m.reportSheet.fis("2"), m.reportSheet.fis(1)], ["1 receipt", "2 receipts", "1 receipt"]);
  assert.equal(eldekiMetin.en.eylem.cekiliyor, "Importing…");
});

test("terimler tek adla: end of day, running total, pack price, Website menu", () => {
  const dosyalar = ["src/lib/kasa-hata-metin.ts", "src/lib/sayim-metin.ts", "src/lib/kasa-raporu-metin.ts", "src/app/panel/kasa/gun-metin.ts", "src/app/panel/kasa/form-metin.ts", "src/app/panel/sayim/tahmini/metin.ts", "src/app/panel/sayim/metin.ts", "src/app/panel/sayim/form-metin.ts", "src/app/panel/sayim/eldeki/metin.ts"];
  for (const f of dosyalar) assert.doesNotMatch(kaynak(f), /day-end|cumulative total|package price|Products › Site menu/, f);
});
