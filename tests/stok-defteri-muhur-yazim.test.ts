// Sürekli stok defteri: mühürlü dönemin kapısı, saf kurallar (src/lib/stok-defteri/muhur.ts; tasarım
// docs/planlar/surekli-stok.md §9.3, §10.1, §18 "Dilim 2 … şu üçü olmadan yayına çıkmaz"; ST1-6 dilim 2a).
//
// Kanıtlananlar:
// - "Mühürlü" tek tanım: tarih şubenin MÜHÜRLÜ bir döneminin ilk gününden kapanış sayımının ayının son gününe kadar (iki uç
//   dahil). Açık, durdurulmuş ya da hiç dönemi olmayan şube mühürlü sayılmaz; kapanış ayı yazılmamış mühür de.
// - Yazım ve iptal reddinin iletisi sade Türkçe: tarih, şube, dönemin aralığı ve ne yapılacağı. Çift sayıma yönlendirmez
//   (bağımsız inceleme, 5 Aralık 2026): yeni dönemin açılışı o dönemin sayımıdır; sayımda sayılan mal yeniden girilmez,
//   iptal edilemeyen kaydın etkisi o dönemin sayım farkındadır, yeni döneme düzeltme girilmez.
// - Personelin sayım iletisi miktar, tutar ve sayı taşımaz (K9).
// Çalıştırma: npx tsx --test tests/stok-defteri-muhur-yazim.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { sealedPeriodOn, sealedWriteIssue, STAFF_SEALED_COUNT_MESSAGE } from "../src/lib/stok-defteri";

const sealedDec = { status: "muhurlu" as const, startsOn: "2026-12-01", closingCountMonth: "2026-12" };
const openJan = { status: "acik" as const, startsOn: "2027-01-01", closingCountMonth: null };

test("mühürlü dönem: ilk günden kapanış ayının son gününe kadar, iki uç dahil; yeni dönem ve öncesi değil", () => {
  const periods = [openJan, sealedDec];
  assert.equal(sealedPeriodOn(periods, "2026-11-30"), null, "dönemden önce");
  assert.deepEqual(sealedPeriodOn(periods, "2026-12-01"), { startsOn: "2026-12-01", endsOn: "2026-12-31" }, "ilk gün");
  assert.deepEqual(sealedPeriodOn(periods, "2026-12-31"), { startsOn: "2026-12-01", endsOn: "2026-12-31" }, "son gün");
  assert.equal(sealedPeriodOn(periods, "2027-01-01"), null, "açık dönemin ilk günü");
  // Birden çok ay süren dönem (Kasım sayımından Ocak sayımına; Aralık sayımı eksikti)
  const long = [{ status: "muhurlu" as const, startsOn: "2026-12-01", closingCountMonth: "2027-01" }];
  assert.deepEqual(sealedPeriodOn(long, "2027-01-15"), { startsOn: "2026-12-01", endsOn: "2027-01-31" });
});

test("açık, durdurulmuş ya da hiç dönemi olmayan şube mühürlü değil (bugünkü gibi davranır); kapanış ayı yazılmamış mühür de", () => {
  assert.equal(sealedPeriodOn([], "2026-12-15"), null, "dönem yok");
  assert.equal(sealedPeriodOn([{ status: "acik", startsOn: "2026-12-01", closingCountMonth: null }], "2026-12-15"), null, "açık");
  assert.equal(sealedPeriodOn([{ status: "durduruldu", startsOn: "2026-12-01", closingCountMonth: null }], "2026-12-15"), null, "durduruldu");
  // Durdurulmuş dönemin kapanış ayı yazılmış olsa da (olmaz ama) yalnız `muhurlu` sayılır
  assert.equal(sealedPeriodOn([{ status: "durduruldu", startsOn: "2026-12-01", closingCountMonth: "2026-12" }], "2026-12-15"), null);
  assert.equal(sealedPeriodOn([{ status: "muhurlu", startsOn: "2026-12-01", closingCountMonth: null }], "2026-12-15"), null, "kapanış ayı yok");
});

test("ret iletisi: tarih, şube, dönemin aralığı; sayımda sayılan mal yeniden girilmez (çift sayım); iptalde 'iptal edilmez', yeni döneme düzeltme girilmez", () => {
  const span = { startsOn: "2026-12-01", endsOn: "2026-12-31" };
  const write = sealedWriteIssue({ date: "2026-12-20", branch: "Tuzla", span, action: "yazim" });
  assert.equal(write, "20.12.2026 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): o döneme kayıt yazılmaz. Mal o dönemin sayımında sayıldıysa yeniden girmeyin (sayım onu zaten içerir); sayımdan sonra geldiyse bugünün tarihiyle girin.");
  const cancel = sealedWriteIssue({ date: "2026-12-02", branch: "Marina", span, action: "iptal" });
  assert.equal(cancel, "Bu kayıt (02.12.2026) Marina şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): iptal edilmez. O dönemin sayım farkı bunu zaten içeriyor; yeni döneme düzeltme girmeyin.");
  // Eski yönlendirme ("Düzeltmeyi bugünün tarihiyle girin") yeni dönemde malı ikinci kez saydırırdı
  for (const m of [write, cancel]) assert.doesNotMatch(m, /Düzeltmeyi bugünün tarihiyle girin/);
});

test("personelin sayım iletisi miktar, tutar ve sayı taşımaz (K9); ne yapacağını söyler", () => {
  assert.doesNotMatch(STAFF_SEALED_COUNT_MESSAGE, /\d|₺|TL|tutar|miktar|beklenen/i);
  assert.match(STAFF_SEALED_COUNT_MESSAGE, /mühürlendi/);
  assert.match(STAFF_SEALED_COUNT_MESSAGE, /yöneticiye haber verin/);
});
