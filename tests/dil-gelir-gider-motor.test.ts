/**
 * Gelir-gider motorunun sözleri İngilizce okuyana (docs/DIL.md; src/lib/calc/engine/pnl-motor-ceviri.ts): motor dilden
 * bağımsızdır, kurduğu her satır adı, ipucu, açıklama ve uyarı tanınır ve rakamları aynen taşır.
 * Çalıştırma: npx tsx --test tests/dil-gelir-gider-motor.test.ts
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { MONTH_TOTALS_LOCKED_TEXT } from "../src/lib/branches";
import { createModel, partTimeCountText, partTimeText, partTimeUnlinkedCountText, partTimeUnlinkedText, sharedInfoText, type PnlCell, type PnlRowDef } from "../src/lib/calc/engine";
import { bankShareText, legalEstimatedText, legalStartAssumedText, mealCardText, personnelExtraText, posCommissionText } from "../src/lib/calc/engine/model-tanimlari";
import { pnlHucresi, pnlSatirAdiEN, pnlSatirAlti, pnlSatirIpucu } from "../src/lib/calc/engine/pnl-motor-ceviri";
import { pnlMotorMetin, pnlSabitMetin } from "../src/lib/calc/engine/pnl-motor-metin";
import { rentStopajTwinText } from "../src/lib/calc/engine/sabit-giderler";
import { duplicateCellWarn } from "../src/lib/calc/duplicate-expense";
import type { Dataset } from "../src/lib/calc/types";
import type { SiteSalesMonth } from "../src/lib/site-sales/schema";
import { FIXED_SECTIONS, MANUAL_PNL_ROWS } from "../src/lib/constants";
import { baslangicVeriKumesi } from "./fixtures/baslangic";
import { eksikDegerler } from "./helpers/dil-deger";

const GENEL = pnlSabitMetin.en.taninmayanUyari;
const hucre = (x: Partial<PnlCell>): PnlCell => ({ value: 1, computed: 1, overridden: false, ...x });
const aciklama = (info: string) => pnlHucresi(hucre({ info }), "en").info;
const uyari = (warn: string) => pnlHucresi(hucre({ warn }), "en").warn;
/** Türkçe tutarın rakamları, ayraçsız: iki dilde aynı sırada */
const rakamlar = (s: string) => (s.match(/\d+/g) ?? []).join("");
const TURKCE = /[ğşıİçöüĞŞÇÖÜ]/;

test("katalog: iki dil aynı değerleri yazar, sabitler motorunkiyle aynı", () => {
  assert.deepEqual(eksikDegerler(pnlMotorMetin), []);
  assert.deepEqual(Object.fromEntries(FIXED_SECTIONS.map((s) => [s.key, s.label])), pnlSabitMetin.tr.bolum);
  assert.deepEqual(
    MANUAL_PNL_ROWS.flatMap((r) => (r.hint ? [r.hint] : [])),
    [pnlSabitMetin.tr.digerMalIpucu, pnlSabitMetin.tr.suIpucu],
  );
});

test("hücre açıklamaları: her cümle tanınır, tutarlar aynen", () => {
  const kisi = (id: number, name: string, x: object) => ({ staff: { id, name, dailyWage: 1_500, extras: 0, ...x }, mealCard: 8_580, mealDays: 26, asilposDays: null, calledDays: 4, ...x }) as never;
  const st = { mealCardDaily: 330 } as never;
  const kesinti = { deductions: 12_345.6, employerSgk: 5_000, employerUnemployment: 500, extras: 0 };
  const cumleler: [string, string][] = [
    [personnelExtraText(kesinti, 1, 31, 31), "This month: employees’ SGK + unemployment deductions 12,346 ₺, employer SGK + unemployment 5,500 ₺, meal / travel / bonus 0 ₺."],
    [personnelExtraText(kesinti, 0.5, 15, 30, true), "This month (15 / 30 days): employees’ SGK, unemployment, income tax and stamp duty deductions 6,173 ₺"],
    [pnlMotorMetin.tr.herKisiKendiSubesinin(personnelExtraText(kesinti, 1, 31, 31, true)), "Each person is prorated"],
    [mealCardText([kisi(1, "Ali", {}), kisi(2, "Veli", {})], st, 0.5, 15, 30), "Meal cards 2 people × 330 ₺ × 26 days = 17,160 ₺ × 15 / 30 days; not grossed up."],
    [mealCardText([kisi(1, "Ali", {}), kisi(2, "Veli Can", { mealDays: 10 })], st, 1, 30, 30), "Meal cards 2 people, 330 ₺ a day: 17,160 ₺"],
    [partTimeText([kisi(1, "Ayşe Nur", {}), kisi(2, "Ece", { calledDays: 1, staff: { name: "Ece", dailyWage: 1_250, extras: 500 } })]), "Ayşe Nur: 4 days × 1,500 ₺ · Ece: 1 day × 1,250 ₺ + extra 500 ₺. Days worked"],
    [partTimeText([]), "No part-time staff linked to Shifts."],
    [partTimeCountText([]), "No part-time staff linked to Shifts."],
    [pnlMotorMetin.tr.partTimeSayisi(1), "1 part-time person: daily wage"],
    [pnlMotorMetin.tr.stopajHesabi("125.000 ₺", " (net 100.000 ₺ ÷ 0,8)", "20", pnlMotorMetin.tr.gunPayi(15, 30)), "Official gross rent 125,000 ₺ (net 100,000 ₺ ÷ 0.8) × 20% withholding tax × 15/30 days. Paid"],
    [posCommissionText({ amount: 0, parts: [{ branchId: "a", card: 24_774.25, rate: 0.02, amount: 495.49 }, { branchId: "b", card: null, rate: 0.015, amount: 10 }] }, (id) => (id === "a" ? "Merkez Şube" : "Sahil")), "Merkez Şube cards 24,774.25 ₺ × 2% = 495.49 ₺; Sahil revenue × 1.5% × bank card share = 10"],
    [bankShareText({ rate: 0.403, source: "kasa", split: true, meal: 0.05 }), "Card share 40.3%: cards ÷ Z total in the cash reports (meal cards 5.0% excluded)."],
    [bankShareText({ rate: 0.403, source: "manual", split: true, meal: 0.05 }), "was deducted from the card share entered by hand"],
    [bankShareText({ rate: 0.4, source: "manual", split: false, meal: null }), "entered by hand; no cash report"],
    [bankShareText({ rate: 0.4, source: "ayar", split: false, meal: null }), "Settings; no cash report this month"],
    [sharedInfoText([]), "No business-wide expenses this month."],
    [
      sharedInfoText([
        { label: "Reklam, tabela", amount: 30_000 },
        { label: "SU GİDERİ", amount: 2_000 },
        { label: "Kira stopajı", amount: 1_500 },
        { label: "Pluxee komisyonu", amount: 1_000 },
        { label: "Silinmiş gider (#9)", amount: 700 },
        { label: "x", amount: 1 },
      ]),
      "Business-wide: Reklam, tabela 30,000 ₺, Water 2,000 ₺, Kira withholding tax 1,500 ₺, Pluxee commission 1,000 ₺, Deleted expense (#9) 700 ₺ and 1 more.",
    ],
    [pnlMotorMetin.tr.iadeHesabi("10.000 ₺", "1.250,50 ₺", 1, "8.749,50 ₺"), "Monthly revenue 10,000 ₺ − refunds of earlier days 1,250.50 ₺ (1 refund receipt) = 8,749.50 ₺"],
  ];
  for (const [tr, en] of cumleler) {
    const v = aciklama(tr);
    assert.ok(v?.replace(/\u00a0/g, " ").includes(en), `${tr}\n→ ${v}\n≠ ${en}`);
    assert.equal(pnlHucresi(hucre({ info: tr }), "tr").info, tr);
  }
});

test("hücre uyarıları: her uyarı tanınır; tanınmayan yine uyarıdır", () => {
  const ikiz = duplicateCellWarn({
    fixedId: 1,
    fixedName: "Muhasebe",
    matches: [
      { kind: "harcama", label: "Muhasebe", amount: 1 },
      { kind: "fatura", label: "Yıldız Muhasebe (Ltd.), Şube", amount: 1 },
      { kind: "elle", label: "Diğer", amount: 1 },
    ],
  });
  assert.equal(
    uyari(ikiz),
    "This month also entered as an expense (Muhasebe), also has an invoice (Yıldız Muhasebe (Ltd.), Şube), also typed into Income & expenses (Diğer): may be counted twice. If both are the same payment, delete one or enter 0 in this cell.",
  );
  assert.match(uyari(rentStopajTwinText("Kira stopajı"))!, /^The fixed expense “Kira stopajı” is counted too/);
  assert.match(uyari(legalEstimatedText("2027-01"))!, /^The payroll values for 2027 haven’t been announced/);
  assert.match(uyari(legalStartAssumedText([{ name: "Ali" }, { name: "Ayşe" }]))!, /^Ali, Ayşe: start month empty; the running total/);
  assert.match(uyari(legalStartAssumedText([{ name: "Ali" }], false))!, /^start month empty for 1 person; /);
  const ikisi = uyari(`${legalEstimatedText("2027-01")} ${legalStartAssumedText([{ name: "Ali" }])}`)!;
  assert.match(ikisi, /^The payroll values for 2027 .*\(estimate\)\. Ali: start month empty/);
  assert.match(uyari(partTimeUnlinkedCountText(2))!, /^2 part-time people aren’t linked/);
  assert.match(uyari(partTimeUnlinkedText([{ name: "Ece" }]))!, /^Ece: not linked to anyone in Shifts/);
  assert.match(uyari(pnlMotorMetin.tr.kanalsizKomisyonFaturasi("Banka A.Ş."))!, /couldn’t be found \(Banka A\.Ş\.\)/);
  assert.equal(uyari("Yeni bir uyarı"), GENEL);
  assert.equal(aciklama("Yeni bir açıklama"), undefined);
  assert.equal(pnlHucresi(hucre({ tag: "tahmini" }), "en").tag, "estimate");
  assert.equal(pnlHucresi(hucre({ tag: "sayım" }), "en").tag, "counted");
});

test("satır adları: kalıp satır İngilizce, kullanıcının yazdığı ad ekrana kalır; kilitli ayın ipucu", () => {
  const ad = (key: string, label: string, gider?: string) => pnlSatirAdiEN({ key, label }, gider);
  assert.equal(ad("purchase:Sütaş", "SÜTAŞ"), null);
  assert.equal(ad("expense:3", "KİRA"), null);
  assert.equal(ad("fixed:3", "KİRA"), null);
  assert.equal(ad("fixed:9", pnlMotorMetin.tr.silinmisGider(9)), "Deleted expense (#9)");
  assert.equal(ad("commission:Pluxee", "PLUXEE KOMİSYONU"), "Pluxee commission");
  assert.equal(ad("stopaj:3", pnlMotorMetin.tr.kiraStopaji), "Rent withholding tax");
  assert.equal(ad("stopaj:3", "DEPO KİRASI STOPAJI", "Depo kirası"), "Depo kirası withholding tax");
  assert.equal(ad("commission:pos", "BANKA POS KOMİSYONU (%1,5)"), "Bank POS commission (1.5%)");
  const ipucu = (kilit: string) => pnlSatirIpucu({ key: "revenue", hint: pnlMotorMetin.tr.aylikCiroIpucu(kilit) }, "en")!;
  assert.match(ipucu(` ${MONTH_TOTALS_LOCKED_TEXT}`), /All branches shows their total/);
  assert.equal(pnlSatirIpucu({ key: "fixed:1", hint: "Sözleşme mayısta biter" }, "en"), "Sözleşme mayısta biter", "sabit giderin notu kullanıcınındır");
});

/** Sitenin bir ayı: online satış satırları yalnız siteden çekilmiş ay varsa kurulur */
function siteAyi(month: string): SiteSalesMonth {
  const tutar = { orders: 2, grossMinor: 120_000, discountMinor: 0, deliveryMinor: 0, refundedMinor: 10_000, netMinor: 110_000, kdvMinor: 5_000, unknownKdvNetMinor: 55_000 };
  return {
    month, pulledAt: `${month}-28T09:00:00.000Z`, now: `${month}-28T09:00:00.000Z`, from: `${month}-01`, to: `${month}-28`, closed: true, cafe: { ...tutar, lines: [] }, shop: tutar,
    karaoke: { bookings: 1, collectedMinor: 60_000, refundedMinor: 0, netMinor: 60_000, refundPendingMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 60_000 },
    manual: { orders: 0, grossMinor: 0, netMinor: 0 },
  };
}

test("başlangıç verisinin bütün yılı: motorun her sözü İngilizcede tanınır, rakamı aynı", () => {
  const ds: Dataset = baslangicVeriKumesi();
  const yillar = [...new Set(ds.months.map((m) => m.month.slice(0, 4)))];
  const yil0 = yillar.at(-1)!;
  // Geçiş günü boş, yılın başında, ortasında, sonrasında; KDV oranı yıl içinde değişmiş ya da aynı
  const gecisler = [null, `${yil0}-01-01`, `${yil0}-10-15`, `${Number(yil0) + 1}-02-01`];
  const online = gecisler.flatMap((asilposGecisGunu) =>
    [undefined, ["kdv", "kdvHizmet"].map((key) => ({ key, branchId: "", fromMonth: `${yil0}-10`, value: 0.125 }))].map(
      (settingVersions) => ({ ...ds, settings: { ...ds.settings, asilposGecisGunu }, settingVersions, siteSales: [siteAyi(`${yil0}-09`), siteAyi(`${yil0}-10`)] }) as Dataset,
    ),
  );
  const kurulan = new Set<string>();
  for (const gorunum of [ds, { ...ds, branchView: { id: "tuzla", name: "Merkez", kind: "fiziksel" } } as Dataset, ...online]) {
    const model = createModel(gorunum);
    for (const yil of yillar) {
      const months = Array.from({ length: 12 }, (_, i) => `${yil}-${String(i + 1).padStart(2, "0")}`);
      const defs: PnlRowDef[] = model.pnlRowDefs(months);
      for (const def of defs) {
        const adi = pnlSatirAdiEN(def, "Kira");
        if (!/^(purchase|expense|fixed):/.test(def.key)) assert.ok(adi && !TURKCE.test(adi), `${def.key} ${def.label} → ${adi}`);
        if (def.hint && !def.key.startsWith("fixed:")) {
          const h = pnlSatirIpucu(def, "en");
          assert.ok(h, `ipucu tanınmadı: ${def.key} ${def.hint}`);
          assert.equal(TURKCE.test(h.replaceAll("SGK", "")), false, `${def.key}: ${h}`);
          if (def.key.startsWith("site:")) {
            kurulan.add(h);
            assert.match(h, /VAT of (?:orders|bookings) with an unknown rate\..*Refresh from the website\)\.$/);
          }
        }
        assert.equal(pnlSatirIpucu(def, "tr"), def.hint);
        assert.equal(pnlSatirAlti(def.sub, "tr"), def.sub);
        for (const m of months) {
          const c = model.pnlValue(model.pnlMonth(m), def.key);
          const e = pnlHucresi(c, "en");
          assert.equal(pnlHucresi(c, "tr"), c);
          assert.deepEqual([e.value, e.computed, e.overridden, e.note], [c.value, c.computed, c.overridden, c.note]);
          if (c.info) {
            assert.ok(e.info, `açıklama tanınmadı: ${def.key} ${m} ${c.info}`);
            assert.equal(rakamlar(e.info.replace(/\b(19|20)\d\d\b/g, "")).length, rakamlar(c.info.replace(/\b(19|20)\d\d\b/g, "")).length, `${c.info}\n${e.info}`);
          }
          if (c.warn) assert.notEqual(e.warn, GENEL, `uyarı tanınmadı: ${c.warn}`);
          if (c.tag) assert.ok(e.tag && !TURKCE.test(e.tag), c.tag);
        }
      }
    }
  }
  assert.ok(kurulan.size >= 9, `online satışın üç satırı, geçişe ve orana göre ayrı ipuçlarıyla (${kurulan.size})`);
  assert.ok([...kurulan].some((h) => /month by month/.test(h)), "yıl içinde değişen oran");
});
