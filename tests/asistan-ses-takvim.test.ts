// Asistanın takvimi (src/lib/asistan-ses/takvim.ts; docs/ASISTAN-SES.md › Takvim): bugün, dün, yarın, 7 gün ileri ve geri,
// 13 ay; panelin iş günüyle (05.00), iki dilde.

import assert from "node:assert/strict";
import { test } from "node:test";

import { gorusmeTakvimi } from "../src/lib/asistan-ses/takvim";

const an = (s: string) => new Date(`${s}+03:00`);

test("takvim: 1 Ocak 2027 öğlen, Türkçe (ay ve yıl dönümü)", () => {
  assert.equal(
    gorusmeTakvimi(an("2027-01-01T12:00:00"), "tr"),
    "bugün = Cuma 2027-01-01; dün = Perşembe 2026-12-31; önceki gün = Çarşamba 2026-12-30; yarın = Cumartesi 2027-01-02; öbür gün = Pazar 2027-01-03. " +
      "Önümüzdeki günler: Cumartesi 2027-01-02, Pazar 2027-01-03, Pazartesi 2027-01-04, Salı 2027-01-05, Çarşamba 2027-01-06, Perşembe 2027-01-07, Cuma 2027-01-08. " +
      "Geçen günler: Perşembe 2026-12-31, Çarşamba 2026-12-30, Salı 2026-12-29, Pazartesi 2026-12-28, Pazar 2026-12-27, Cumartesi 2026-12-26, Cuma 2026-12-25. " +
      "Bu ay = Ocak 2027 (2027-01); geçen ay = Aralık 2026 (2026-12). " +
      "Aylar: Ocak 2027 = 2027-01, Aralık 2026 = 2026-12, Kasım 2026 = 2026-11, Ekim 2026 = 2026-10, Eylül 2026 = 2026-09, Ağustos 2026 = 2026-08, Temmuz 2026 = 2026-07, Haziran 2026 = 2026-06, Mayıs 2026 = 2026-05, Nisan 2026 = 2026-04, Mart 2026 = 2026-03, Şubat 2026 = 2026-02, Ocak 2026 = 2026-01.",
  );
});

test("takvim: İngilizce arayüzde bütünüyle İngilizce, tarihler aynı", () => {
  const en = gorusmeTakvimi(an("2027-01-01T12:00:00"), "en");
  assert.match(en, /^today = Friday 2027-01-01; yesterday = Thursday 2026-12-31;/);
  assert.match(en, /December 2026 = 2026-12/);
  assert.doesNotMatch(en, /[çğıöşüÇĞİÖŞÜ]|bugün|Aralık|Ocak/);
  const tarihler = (s: string) => s.match(/\d{4}-\d{2}(-\d{2})?/g);
  assert.deepEqual(tarihler(en), tarihler(gorusmeTakvimi(an("2027-01-01T12:00:00"), "tr")));
});

test("takvim: gece 00.00–05.00 arası hâlâ önceki iş günü (araçlarla aynı gün); takvim günü ayrıca söylenir", () => {
  const bugun = (s: string, dil: "tr" | "en" = "tr") => /(?:bugün|today) = \S+ (\S+);/.exec(gorusmeTakvimi(an(s), dil))![1];
  assert.equal(bugun("2026-12-31T23:59:59"), "2026-12-31");
  assert.equal(bugun("2027-01-01T00:00:00"), "2026-12-31");
  assert.equal(bugun("2027-01-01T04:59:59"), "2026-12-31");
  assert.equal(bugun("2027-01-01T05:00:00"), "2027-01-01");
  // Ay da iş gününden
  const gece = gorusmeTakvimi(an("2027-01-01T02:00:00"), "tr");
  assert.match(gece, /Bu ay = Aralık 2026 \(2026-12\); geçen ay = Kasım 2026 \(2026-11\)/);
  assert.match(gece, /05\.00/);
  assert.match(gece, /2027-01-01/);
  // Gün ve ay, iki takvimde de adıyla: araç boş ay verilirse takvim ayını okuyabilir
  assert.match(gece, /iş günü hâlâ 31 Aralık 2026 \(ay 2026-12\); takvimde 1 Ocak 2027 Cuma \(2027-01-01, ay 2027-01\)/);
  const geceEn = gorusmeTakvimi(an("2027-01-01T02:00:00"), "en");
  assert.match(geceEn, /05:00/);
  assert.match(geceEn, /business day is still 31 December 2026 \(month 2026-12\); on the calendar it is Friday 1 January 2027 \(2027-01-01, month 2027-01\)/);
  assert.doesNotMatch(gorusmeTakvimi(an("2026-12-31T23:59:59"), "tr"), /05\.00/);
});

test("takvim: artık yıl ve ay uzunlukları (29 Şubat, 31 → 30)", () => {
  assert.match(gorusmeTakvimi(an("2028-03-01T12:00:00"), "tr"), /dün = Salı 2028-02-29;/);
  const sonGun = gorusmeTakvimi(an("2027-03-31T12:00:00"), "tr");
  assert.match(sonGun, /geçen ay = Şubat 2027 \(2027-02\)/);
  assert.equal(new Set(sonGun.slice(sonGun.indexOf("Aylar:")).match(/= \d{4}-\d{2}/g)).size, 13);
});
