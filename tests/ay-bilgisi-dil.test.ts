// Satışlar'ın ay bilgisi formu iki dilde (src/app/panel/satislar/ay-bilgisi-metin.ts): mağazada mağaza ekranlarının dili,
// dil kökü olmayan kafede Türkçe. Yazı ile sayı kutuları aynı dilden okunur; retler ve kasa raporlarının durumu da çevrilir.
// Çalıştırma: npx tsx --test tests/ay-bilgisi-dil.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ayBilgisiMetin, listeGunleriEN } from "../src/app/panel/satislar/ay-bilgisi-metin";
import { effectiveValue, fieldPayload, fieldText, fieldValue, kasaHint, monthSavedToast, openDaysHint, openDaysProblem } from "../src/app/panel/satislar/sales-logic";
import { missingSentence, partialSentence } from "../src/lib/cash-month";
import { lockRefusal } from "../src/lib/closed-period";
import { cozHata } from "../src/lib/dil/hata";
import { ORTAK_EN } from "../src/lib/dil/ortak-bicim";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { KESIRSIZ_TUTAR } from "../src/lib/para";

const KES = ORTAK_EN.paraBicimi("KES");
const sade = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
const ingilizce = (s: string) => assert.deepEqual(turkceKalanlar(s, TURKCE_ASCII), [], s);

test("sayı kutuları gösterimle aynı dilden: İngilizcede 1,500 bin beş yüz, 1,5 sorulur; Türkçesi değişmedi", () => {
  assert.deepEqual(["1,500", "1.5", "1,250.50", "1,5"].map((x) => fieldValue("posRevenue", x, "en")), [1500, 1.5, 1250.5, null]);
  assert.deepEqual(["1.500", "1,5", "1.250,50"].map((x) => fieldValue("posRevenue", x)), [1500, 1.5, 1250.5]);
  assert.equal(fieldText("posRevenue", 245_300.5, "en"), "245,300.5");
  assert.equal(fieldText("posRevenue", 245_300.5), "245.300,5");
  // Kasanın değerine dokunup değiştirmeden bırakmak iki dilde de elle yazmak değildir
  for (const dil of ["tr", "en"] as const) {
    const o = { mode: "elle", text: fieldText("posRevenue", 245_300.5, dil), kasa: 245_300.5 } as const;
    assert.equal(fieldPayload("posRevenue", { ...o, manualBefore: false }, dil), null, dil);
    assert.equal(fieldPayload("posRevenue", { ...o, manualBefore: true }, dil), 245_300.5, dil);
    assert.equal(effectiveValue("posRevenue", { ...o, payload: null }, dil), 245_300.5, dil);
  }
});

test("açık gün, kasa açıklaması, bildirim ve durum satırı İngilizce", () => {
  assert.equal(openDaysProblem("31", "2026-11", "en"), "30 days at most (November 2026 has 30 days)");
  assert.equal(openDaysProblem("x", "2026-11", "en"), "Enter a whole number");
  assert.equal(openDaysHint("16", "2026-10", "2026-10", "en"), "Month in progress: 16/31 days (used for the forecast)");
  assert.equal(openDaysHint("23", "2026-07", "2026-10", "en"), "23/31 days · share of fixed costs 74.2%");
  const till = { month: "2026-11", reported: 18, discountDays: 12, offDays: 1, lastDate: "2026-11-18", missing: [], partialFrom: null, asilpos: ["2026-11-19"] } as never;
  const kasa = { values: { openDays: 19, posRevenue: 180_000, discounts: 1_200, offRevenue: 750, cardShare: null }, till };
  assert.equal(kasaHint("posRevenue", kasa, "kasa", "", KES, "en"), "From the cash reports (18 days + 1 day from AsilPOS). Tap to change.");
  assert.equal(kasaHint("discounts", kasa, "kasa", "", KES, "en"), "From the cash reports (entered on 12 of 19 days). Tap to change.");
  assert.equal(sade(kasaHint("posRevenue", kasa, "elle", "1", KES, "en")), "Typed in · the till has 180,000 KES");
  assert.deepEqual(monthSavedToast({ removed: true, kasa: false }, "November 2026", "en"), { title: "Month details cleared", description: "No details are saved for November 2026." });
  const eksik = { missing: ["2026-11-05", "2026-11-12"], pending: ["2026-11-12"], closed: ["2026-11-03"], asilpos: ["2026-11-05"], partialFrom: null };
  assert.equal(
    missingSentence(eksik, "en"),
    "No report for 2 days: 5, 12 (waiting for approval) November. Sales for 1 day come from AsilPOS’s end of day; if you were open on the others, sales and open days will be too low. 1 day marked closed: 3 November.",
  );
  assert.match(partialSentence({ partialFrom: "2026-11-20" }, "en"), /^Cash reports started on 20\sNovember;/);
  assert.equal(listeGunleriEN("2026-11-01", "2026-11-15"), "1–15 November");
});

test("retlerin İngilizcesi: ay adı da çevrilir; Türkçe istekte cümle aynı", () => {
  const kapali = lockRefusal(["2026-02-01"], { months: { "2026-02": { at: "2026-03-05T00:00:00Z" } } } as never)!;
  assert.match(kapali, /Şubat 2026 dönemi kapalı/);
  assert.match(cozHata(kapali, "en"), /^February 2026 is closed;/);
  assert.equal(cozHata("En fazla 30 gün (Eylül 2026 30 gün çeker)", "en"), "30 days at most (September 2026 has 30 days)");
  for (const x of [kapali, KESIRSIZ_TUTAR, "Açık gün negatif olamaz", "En fazla 30 gün (Eylül 2026 30 gün çeker)"]) {
    assert.equal(cozHata(x, "tr"), x);
    ingilizce(cozHata(x, "en"));
  }
});

test("mağazanın Satışlar'ında form Türkçe bölge olarak işaretlenmez; kafenin yazıları aynı", () => {
  const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
  assert.doesNotMatch(read("src/app/panel/satislar/magaza-satislari.tsx"), /lang="tr"/);
  const m = ayBilgisiMetin.tr;
  assert.equal(m.raporlar("18", "2", "19 Kasım"), "Kasa raporları: 18 gün raporlu, 2 gün eski kasa kaydından (son: 19 Kasım). Boş bıraktığınız alanlar her raporla kendiliğinden dolar.");
  assert.equal(
    `${m.kontrolEdin}${m.fark({ donem: "1–15 Kasım", liste: "10 ₺", indirim: "1 ₺", net: "9 ₺", fark: "2 ₺" })}`,
    "Kontrol edin: ürün listesi (1–15 Kasım) 10 ₺ − indirim 1 ₺ = 9 ₺ · 1–15 Kasım POS cirosu ile fark 2 ₺",
  );
  assert.equal(`${m.tutarli}${m.fark({ donem: null, liste: "10 ₺", indirim: "1 ₺", net: "9 ₺", fark: "0 ₺" })}`, "Tutarlı: ürün listesi 10 ₺ − indirim 1 ₺ = 9 ₺ · POS cirosu ile fark 0 ₺");
});
