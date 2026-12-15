// Zil, asistanın gün sonu ve gün sonu e-postaları yabancı para birimli şubede (P8b-3; docs/PARA-BICIMI.md): satırlar ve
// e-postalar şubenin para biriminde yazılır. Saf kısım: şilinli (KES) fikstürle "₺" ve kelime "TL" yok, "KES" var, kesir
// yok; Türk lirasında metin bugünkü gibi. Veritabanı isteyen kısım tests/para-zil-gun-sonu-db.test.ts'te.
//
// Çalıştırma: npx tsx --test tests/para-zil-gun-sonu.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { renderPavoMail } from "../src/lib/asilpos/bank-pos";
import { renderDayEnd, renderStaffDayEnd } from "../src/lib/asilpos/gun-sonu";
import { paymentBellRows } from "../src/lib/bell-payments";
import { cashEmailSections } from "../src/lib/cash-report";
import { correctionBell, lateBell } from "../src/lib/cash-requests";
import { paraBicimi } from "../src/lib/format";
import { ANA_PARA_BICIMI, kutukParasi } from "../src/lib/para";
import { groupNewProposals } from "../src/lib/recipe-change";
import { diffWord } from "../src/server/ai/assistant/read-tools";
import { paraOkunur } from "../src/server/asistan-ses/bicim";
import { MARINA, TUZLA } from "./helpers/gun-sonu-eposta-ornek";

const KES = paraBicimi("KES");
const NBSP = " ";
const duz = (s: string) => s.replaceAll(NBSP, " ");

/** Şilinli metin: "₺" ve kelime "TL" yok, "KES" var, şilinde kesir yok ("5.260,50 KES" yazılmaz) */
function silinli(metin: string, ad: string) {
  const m = duz(metin);
  assert.doesNotMatch(m, /₺/, `${ad}: ₺ yazılmaz`);
  assert.doesNotMatch(m, /\bTL\b/, `${ad}: TL yazılmaz`);
  assert.match(m, /\d KES\b/, `${ad}: tutar KES ile`);
  assert.doesNotMatch(m, /\d,\d+ KES\b/, `${ad}: şilinde kesir yok`);
}

// ---------------------------------------------------------------- Gün sonu e-postaları

test("gün sonu e-postası: şilinli şubede konu, HTML ve düz metin KES, kesirsiz; rapor bölümlü ve bölümsüz", () => {
  for (const s of [MARINA, TUZLA]) {
    // Fikstürün hazır yazılmış Türk lirası metinleri (değişen alanlar, fotoğraf, Faz 2 ayrıntısı) şilinli günde yok
    const meta = { ...s.cashMeta, para: KES, branchName: "Nairobi", changes: [], approval: undefined } as Parameters<typeof cashEmailSections>[1];
    const gun = { ...s.dayEnd, branchName: "Nairobi", para: KES, photo: null, detail: null };
    for (const [ad, m] of [
      ["bölümlü", renderDayEnd({ ...gun, sections: cashEmailSections(s.report, meta) })],
      ["bölümsüz", renderDayEnd({ ...gun, sections: null })],
    ] as const) {
      for (const k of ["subject", "html", "text"] as const) silinli(m[k], `${s.branch.name} ${ad} ${k}`);
      assert.match(duz(m.subject), / · \d[\d.]* KES (eksik|fazla)|kasa tutuyor/, m.subject);
    }
  }
  // Konunun kasa sonucu şilinde yuvarlanır: 0,40 şilin fark "0 KES eksik" değil, Türk lirası gibi kuruşlu da değil
  const m = renderDayEnd({ ...MARINA.dayEnd, para: KES, sections: null, photo: null, detail: null, values: null, z: { ...MARINA.dayEnd.z, cashDiff: -120.4 } });
  assert.match(duz(m.subject), /· 120 KES eksik/);
  // Türk lirası aynı fikstürle bugünkü gibi (bayt bayt: tests/para-altin.test.ts)
  assert.match(renderDayEnd({ ...MARINA.dayEnd, sections: null }).subject, /₺/);
});

test("personelin gün sonu e-postası: şilinde düz boşluklu ve kesirsiz, Türk lirasında bugünkü gibi; bilinmeyen para birimi —", () => {
  const z = MARINA.dayEnd.z;
  const kes = renderStaffDayEnd({ branchName: "Nairobi", date: "2026-12-03", kind: "alindi", z, amounts: true }, KES);
  for (const k of ["subject", "html", "text"] as const) assert.doesNotMatch(kes[k], /₺|\bTL\b/, k);
  assert.match(kes.text, /\nToplam satış: 14\.260 KES\n/);
  assert.doesNotMatch(kes.text, /\d,\d+ KES/);
  assert.ok(!kes.text.includes(NBSP), "düz boşluk");
  const tr = renderStaffDayEnd({ branchName: "Marina", date: "2026-12-03", kind: "alindi", z, amounts: true }, ANA_PARA_BICIMI);
  assert.match(tr.text, /\nToplam satış: 14\.260,00 ₺\n/);
  const yok = renderStaffDayEnd({ branchName: "X", date: "2026-12-03", kind: "alindi", z, amounts: true }, paraBicimi("XYZ"));
  assert.match(yok.text, /\nToplam satış: —\n/);
  assert.doesNotMatch(yok.text, /₺|KES/);
});

test("banka POS (Pavo) e-postası: şilinli şubede KES, kesirsiz", () => {
  const m = renderPavoMail({ branchName: "Nairobi", date: "2026-12-03", bankPos: MARINA.dayEnd.bankPos!, link: "https://ladmin.test/panel/kasa" }, KES);
  for (const k of ["subject", "html", "text"] as const) assert.doesNotMatch(m[k], /₺|\bTL\b/, k);
  silinli(m.text, "Pavo düz metin");
  silinli(m.html, "Pavo HTML");
});

// ---------------------------------------------------------------- Asistan ve sesli asistan

test("asistanın gün sonu farkı (diffWord) ve sesli okuma: şilin tam sayı ve kodla, Türk lirası bugünkü gibi", () => {
  assert.equal(diffWord(-120.4, KES), "eksik 120 KES");
  assert.equal(diffWord(80.6, KES), "fazla 81 KES");
  assert.equal(diffWord(-120.4, ANA_PARA_BICIMI), "eksik 120,4 ₺");
  assert.equal(diffWord(0.4, KES), "tuttu");
  assert.equal(diffWord(null, KES), "sayım yok (AsilPOS'ta gün sonu sayımı yapılmadı)");
  assert.equal(diffWord(-50, paraBicimi("XYZ")), "eksik —");
  assert.equal(paraOkunur(5260, KES), "5.260 Kenya şilini");
  assert.equal(paraOkunur(12450.5, ANA_PARA_BICIMI), "12.450,50 ₺");
});

// ---------------------------------------------------------------- Zil satırları

test("zil satırları: kasa düzeltme önerisi, geç rapor ve ödeme satırı satırın şubesinin para biriminde", () => {
  const change = { key: "countedCash" as const, label: "Sayılan nakit", from: KES.money(3_500), to: KES.money(3_620), sensitive: true };
  const duzeltme = correctionBell({ date: "2026-12-03", by: "Wanjiru", changes: [change], before: -120.4, after: 0 }, KES);
  assert.equal(duz(duzeltme.body), "Wanjiru · Sayılan nakit 3.500 KES → 3.620 KES · kasa farkı 120 KES eksik → tutuyor");
  const gec = lateBell({ date: "2026-12-03", by: "Wanjiru", zTotal: 14_260.5, cashDiff: 35 }, KES);
  assert.equal(duz(gec.body), "3 Aralık Perşembe · Wanjiru · Z 14.261 KES · 35 KES fazla");
  const [odeme] = paymentBellRows([{ ref: "reminder:1", title: "Kira", amount: 85_000.5, dueDate: "2026-12-05", detail: null, daysLeft: 2, status: "soon" }], KES);
  assert.equal(duz(odeme.title), "Kira · 85.001 KES");
  const [oneri] = groupNewProposals([{ id: 1, name: "Chai", size: "M", by: "Wanjiru", message: null, price: 250 }], KES);
  assert.doesNotMatch(duz(oneri.body), /₺/);
  // Satırın şubesi kütükte yoksa tutar "—" (sessizce Türk lirası değil); kütükteki şube kendi para biriminde
  const kutuk = [
    { id: "tuzla", currency: "TRY" },
    { id: "nairobi", currency: "KES" },
  ];
  assert.equal(kutukParasi(kutuk, "nairobi").kod, "KES");
  assert.equal(kutukParasi(kutuk, "tuzla"), ANA_PARA_BICIMI);
  assert.equal(kutukParasi(kutuk, "silinmis").money(100), "—");
});
