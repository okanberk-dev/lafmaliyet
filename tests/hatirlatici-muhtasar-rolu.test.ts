// Hatırlatıcının muhtasar rolü (göç 0145, `reminders.muhtasar_rolu`): seçilmemişken (null) tanıma başlıktan, bugünkü
// kuralla; seçilince başlığın yerine geçer. Nakit planının rol testi tests/nakit-plani.test.ts'te, kayıt ve işlem geçmişi
// tests/hatirlatici-muhtasar-rolu-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/hatirlatici-muhtasar-rolu.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { isTaxPlanReminder } from "../src/lib/cash-plan-branch";
import {
  isMuhtasarReminder,
  isMuhtasarTotalReminder,
  isRentWithholdingReminder,
  MUHTASAR_ROLLERI,
  muhtasarRoluGuess,
  muhtasarRoluLog,
  muhtasarRoluOf,
  muhtasarRoluShown,
  REMINDER_PRESETS,
  taxAmountTravels,
  travelingAmountKind,
  type MuhtasarRolu,
  type ReminderKind,
} from "../src/lib/reminders";
import { hatirlaticiTuru, odemelerdeVar } from "../src/lib/vergi/takvim";

const r = (title: string, kind: ReminderKind = "vergi", muhtasarRolu: MuhtasarRolu | null = null) => ({ title, kind, muhtasarRolu });

/** Başlıklar: şablonlar ve bugünkü testlerin başlıkları (muhtasar, stopaj, KDV, SGK, damga, kira) */
const BASLIKLAR: [string, ReminderKind][] = [
  ...REMINDER_PRESETS.map((p): [string, ReminderKind] => [p.title, p.kind]),
  ["Muhtasar ve prim hizmet beyannamesi", "vergi"],
  ["Muhtasar (kira stopajı dahil)", "vergi"],
  ["Muhtasar", "odeme"],
  ["Kira stopajı", "kira"],
  ["Kira stopajı", "vergi"],
  ["İşyeri kirası stopaj", "vergi"],
  ["Serbest meslek stopajı", "vergi"],
  ["Stopaj", "odeme"],
  ["Muhtasar damga vergisi", "vergi"],
  ["KDV beyannamesi ve ödemesi", "vergi"],
  ["2 No.lu KDV (tevkifat)", "vergi"],
  ["SGK prim ödemesi", "vergi"],
  ["Geçici vergi beyanı ve ödemesi", "vergi"],
  ["Kira", "kira"],
  ["Elektrik", "fatura"],
];

test("rol boşken (null) tanıma bugünkü başlık kuralı; başlıktan bulunan rol seçilse de sonuç aynı", () => {
  for (const [title, kind] of BASLIKLAR) {
    const bos = r(title, kind);
    const guess = muhtasarRoluGuess(bos);
    assert.equal(muhtasarRoluOf(bos), guess, title);
    if (guess === null) continue;
    const secili = r(title, kind, guess);
    for (const f of [isMuhtasarReminder, isRentWithholdingReminder, isMuhtasarTotalReminder, isTaxPlanReminder]) {
      assert.equal(f(secili), f(bos), `${title} (${kind}): ${f.name}`);
    }
    for (const tur of ["kdv1", "kdv2", "muhtasar", "gecici", "kurumlar", "gelir1", "gelir2"] as const) {
      assert.equal(hatirlaticiTuru(secili, tur), hatirlaticiTuru(bos, tur), `${title}: ${tur}`);
    }
    for (const repeat of ["none", "monthly"] as const) {
      const a = { ...bos, amount: 8_000, repeat };
      assert.equal(taxAmountTravels({ ...a, muhtasarRolu: guess }), taxAmountTravels(a), `${title}: taxAmountTravels`);
      assert.equal(travelingAmountKind({ ...a, muhtasarRolu: guess }), travelingAmountKind(a), `${title}: travelingAmountKind`);
    }
  }
});

test("başlıktan bulunan rol: kira stopajı, muhtasarın tamamı, muhtasar değil; ikisi de olmayan stopaj null", () => {
  assert.equal(muhtasarRoluGuess(r("Muhtasar ve prim hizmet beyannamesi")), "muhtasar");
  assert.equal(muhtasarRoluGuess(r("Muhtasar (kira stopajı dahil)")), "muhtasar");
  assert.equal(muhtasarRoluGuess(r("Kira stopajı", "kira")), "kira_stopaji");
  assert.equal(muhtasarRoluGuess(r("İşyeri kirası stopaj")), "kira_stopaji");
  assert.equal(muhtasarRoluGuess(r("Serbest meslek stopajı")), null);
  assert.equal(muhtasarRoluGuess(r("Muhtasar damga vergisi")), "degil");
  assert.equal(muhtasarRoluGuess(r("KDV beyannamesi ve ödemesi")), "degil");
  assert.equal(muhtasarRoluGuess(r("SGK prim ödemesi")), "degil");
  assert.equal(muhtasarRoluGuess(r("Elektrik", "fatura")), "degil");
});

test("seçilen rol başlığın yerine geçer", () => {
  // Başlığı muhtasarı anlatmayan hatırlatıcı
  const stopaj = r("Stopaj beyannamesi ödemesi", "vergi", "muhtasar");
  assert.equal(isMuhtasarReminder(r("Beyanname ödemesi")), false);
  assert.equal(isMuhtasarReminder(r("Beyanname ödemesi", "vergi", "muhtasar")), true);
  assert.equal(isMuhtasarTotalReminder(stopaj), true);
  assert.equal(isMuhtasarTotalReminder({ ...stopaj, muhtasarRolu: null }), false);
  assert.equal(isRentWithholdingReminder(stopaj), false);
  const kira = r("İşyeri kirası ödemesi", "kira", "kira_stopaji");
  assert.equal(isRentWithholdingReminder({ ...kira, muhtasarRolu: null }), false);
  assert.equal(isRentWithholdingReminder(kira), true);
  assert.equal(isMuhtasarReminder(kira), true);
  assert.equal(isMuhtasarTotalReminder(kira), false);
  // Başlığı "Muhtasar" olsa da "Hiçbiri"
  const degil = r("Muhtasar ve prim hizmet beyannamesi", "vergi", "degil");
  assert.equal(isMuhtasarReminder(degil), false);
  assert.equal(isMuhtasarTotalReminder(degil), false);
  assert.equal(isRentWithholdingReminder(degil), false);
  // Şubenin akışının dışı: muhtasar rolü ödeme türündeki hatırlatıcıyı vergiye alır; "Hiçbiri" vergi türünü vergiden çıkarmaz
  assert.equal(isTaxPlanReminder(r("Ofis ödemesi", "odeme")), false);
  assert.equal(isTaxPlanReminder(r("Ofis ödemesi", "odeme", "kira_stopaji")), true);
  assert.equal(isTaxPlanReminder(degil), true);
  // Tutarı tek döneme ait: muhtasarın tamamı; kira stopajı ve "Hiçbiri" değil
  const a = { amount: 8_000, repeat: "monthly" as const };
  assert.equal(taxAmountTravels({ ...stopaj, ...a }), true);
  assert.equal(travelingAmountKind({ ...stopaj, ...a }), "muhtasar");
  assert.equal(taxAmountTravels({ ...r("Muhtasar ve prim hizmet beyannamesi", "vergi", "kira_stopaji"), ...a }), false);
  assert.equal(taxAmountTravels({ ...degil, ...a }), false);
  // KDV ve geçici vergi rolden bağımsız
  assert.equal(taxAmountTravels({ ...r("KDV beyannamesi ve ödemesi", "vergi", "degil"), ...a }), true);
  assert.equal(taxAmountTravels({ ...r("Geçici vergi beyanı ve ödemesi", "vergi", "degil"), ...a, repeat: "quarterly" }), true);
});

test("vergi takvimi: Ödemeler'de var işareti seçilen rolle", () => {
  const hat = (title: string, muhtasarRolu: MuhtasarRolu | null) => ({ kind: "vergi" as const, title, dueDate: "2027-01-26", repeat: "monthly" as const, active: true, muhtasarRolu });
  // Kira stopajı muhtasarın satırını karşılamaz; muhtasar seçilince karşılar
  assert.equal(odemelerdeVar("muhtasar", "2027-01-26", [hat("Kira stopajı", null)]), false);
  assert.equal(odemelerdeVar("muhtasar", "2027-01-26", [hat("Kira stopajı", "muhtasar")]), true);
  assert.equal(odemelerdeVar("muhtasar", "2027-01-26", [hat("Beyanname", null)]), false);
  assert.equal(odemelerdeVar("muhtasar", "2027-01-26", [hat("Beyanname", "muhtasar")]), true);
  assert.equal(odemelerdeVar("muhtasar", "2027-01-26", [hat("Muhtasar ve prim hizmet beyannamesi", null)]), true);
  assert.equal(odemelerdeVar("muhtasar", "2027-01-26", [hat("Muhtasar ve prim hizmet beyannamesi", "degil")]), false);
  // Başka türlere dokunmaz
  assert.equal(hatirlaticiTuru(hat("KDV beyannamesi ve ödemesi", "degil"), "kdv1"), true);
});

test("işlem geçmişi yalnız değişen seçimi yazar", () => {
  assert.equal(muhtasarRoluLog(null, undefined), "");
  assert.equal(muhtasarRoluLog("muhtasar", undefined), "");
  assert.equal(muhtasarRoluLog("muhtasar", "muhtasar"), "");
  assert.equal(muhtasarRoluLog(null, null), "");
  assert.equal(muhtasarRoluLog(null, "muhtasar"), " · muhtasar rolü: Muhtasar");
  assert.equal(muhtasarRoluLog("muhtasar", "kira_stopaji"), " · muhtasar rolü: Kira stopajı");
  assert.equal(muhtasarRoluLog(null, "degil"), " · muhtasar değil");
  assert.equal(muhtasarRoluLog("kira_stopaji", null), " · muhtasar rolü başlıktan");
});

test("pencere: vergi türünde ya da başlıktan muhtasar bulunanda sorulur; boşken başlıktan bulunan önerilir", () => {
  assert.deepEqual(
    MUHTASAR_ROLLERI.map((m) => m.label),
    ["Muhtasar", "Kira stopajı", "Hiçbiri"],
  );
  const shown = (title: string, kind: ReminderKind, rolu: MuhtasarRolu | null = null, saved: MuhtasarRolu | null = null) =>
    muhtasarRoluShown({ kind, rolu, guess: muhtasarRoluGuess({ kind, title }), saved });
  // Elektrik faturası: sorulmaz
  assert.equal(shown("Elektrik", "fatura").asked, false);
  // Vergi türü: KDV de sorulur (başlıktan "Hiçbiri" önerilir)
  assert.deepEqual(
    { ...shown("KDV beyannamesi ve ödemesi", "vergi"), text: undefined },
    { asked: true, value: "degil", suggested: true, text: undefined },
  );
  // Kira türündeki "Kira stopajı": başlıktan sorulur ve önerilir
  const kira = shown("Kira stopajı", "kira");
  assert.equal(kira.asked, true);
  assert.equal(kira.value, "kira_stopaji");
  assert.equal(kira.suggested, true);
  assert.match(kira.text, /^Başlıktan bulundu; seçerseniz saklanır\. Muhtasarın içindeki kira stopajı/);
  // Seçilmiş: başlık değişse de kalır
  const secili = shown("Kira", "kira", "muhtasar", "muhtasar");
  assert.equal(secili.asked, true);
  assert.equal(secili.value, "muhtasar");
  assert.equal(secili.suggested, false);
  assert.match(secili.text, /^Seçildi; başlık değişse de kalır\. Muhtasarın tamamı/);
  // Kayıtta seçim varken pencerede kaldırıldı: soru yerinde kalır (başlığa dönüş görünsün)
  assert.equal(shown("Kira", "kira", null, "kira_stopaji").asked, true);
  // Başlıktan muhtasar ama toplam ya da kira stopajı değil: seçili gösterilmez
  const sm = shown("Serbest meslek stopajı", "vergi");
  assert.equal(sm.value, null);
  assert.match(sm.text, /Seçmezseniz böyle sayılır/);
});

test("pencere ve eylem: rol yalnız seçilince gönderilir; verilmezse kayıt değişmez, ertelenen kopya rolü taşır", () => {
  const sheet = readFileSync(join(process.cwd(), "src/app/panel/hatirlaticilar/reminder-sheet.tsx"), "utf8");
  assert.match(sheet, /\.\.\.\(roluTouched \? \{ muhtasarRolu: rolu \} : \{\}\)/);
  // Dokunmatik hedef 44 px: seçenekler h-11, "Seçimi kaldır" min-h-11
  assert.match(sheet, /"h-11 cursor-pointer rounded-full px-2 text-\[13px\] font-medium ring-1 transition-colors ring-inset focus-visible:ring-2 focus-visible:ring-accent\/50 focus-visible:outline-none",\n\s+on \? \(roluShown/);
  assert.match(sheet, /min-h-11 cursor-pointer self-start[^"]*"\s*>\s*\{soz\.secimiKaldirBasliktanBulunsun\}/);
  const action = readFileSync(join(process.cwd(), "src/server/actions/reminders.ts"), "utf8");
  assert.match(action, /muhtasarRolu: z\.enum\(\["muhtasar", "kira_stopaji", "degil"\]\)\.nullable\(\)\.optional\(\)/);
  assert.match(action, /const rolu = muhtasarRolu === undefined \? \{\} : \{ muhtasarRolu \};/);
  assert.match(action, /muhtasarRolu: r\.muhtasarRolu,/);
  // Göç yalnız ekler, doldurmaz
  const sql = readFileSync(join(process.cwd(), "drizzle/0145_hatirlatici_muhtasar_rolu.sql"), "utf8");
  assert.deepEqual(
    sql.split("\n").filter((l) => l.trim() && !l.startsWith("--")),
    ['ALTER TABLE "reminders" ADD COLUMN "muhtasar_rolu" text;'],
  );
});
