// Sürekli stok defteri: mühürlü dönemin kapısı, saf kurallar (src/lib/stok-defteri/muhur.ts; tasarım
// docs/planlar/surekli-stok.md §9.3, §10.1, §18 "Dilim 2 … şu üçü olmadan yayına çıkmaz"; ST1-6 dilim 2a).
//
// Kanıtlananlar:
// - "Mühürlü" tek tanım: tarih şubenin MÜHÜRLÜ bir döneminin ilk gününden kapanış sayımının ayının son gününe kadar (iki uç
//   dahil). Açık, durdurulmuş ya da hiç dönemi olmayan şube mühürlü sayılmaz; kapanış ayı yazılmamış mühür de.
// - Yazım ve iptal reddinin iletisi sade Türkçe: tarih, şube, dönemin aralığı ve ne yapılacağı. Çift sayıma yönlendirmez
//   (bağımsız incelemeler, 5 Aralık 2026): yeni dönemin açılışı o dönemin sayımıdır; o günkü hareket sayımda zaten vardır
//   (gelen mal sayıldı, çıkan mal sayımda yoktu), yeniden girilmez; yalnız sayımdan sonraki hareket bugünle girilir. İki yöne
//   (gelen ve çıkan) tek metin: "sayılmadıysa bugünle gir" diye okunup çıkan mal yeni döneme sahte çıkış olarak girilmesin.
//   Transferde ileti mühürlü şubeyi (ikisi de olabilir) ve öbür şubede ne girileceğini (gelen: mal girişi, çıkan: eksi
//   düzeltme) söyler. İptal edilemeyen kaydın etkisi o dönemin sayım farkındadır, yeni döneme düzeltme girilmez.
// - İletiler miktar, tutar ve sayı taşımaz (personel görebilir, K9); tarih ve dönemin aralığı dışında rakam yok.
// - Personelin sayım iletisi miktar, tutar ve sayı taşımaz (K9).
// Çalıştırma: npx tsx --test tests/stok-defteri-muhur-yazim.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { sealedPeriodOn, sealedTransferIssue, sealedWriteIssue, STAFF_SEALED_COUNT_MESSAGE } from "../src/lib/stok-defteri";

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

/** Tarihleri (GG.AA.YYYY) çıkarınca iletide rakam kalmaz: miktar, tutar, sayı yok (K9) */
const noFigures = (m: string, label: string) => {
  assert.doesNotMatch(m.replace(/\d{2}\.\d{2}\.\d{4}/g, ""), /\d|₺|TL|tutar|miktar|beklenen/i, `${label}: rakam yok`);
};

test("ret iletisi (giriş ve düzeltme, iki yön tek metin): tarih, şube, dönemin aralığı; o günkü hareket sayımda zaten var (gelen sayıldı, çıkan yoktu), yeniden girilmez; yalnız sayımdan sonraki bugünle", () => {
  const span = { startsOn: "2026-12-01", endsOn: "2026-12-31" };
  const write = sealedWriteIssue({ date: "2026-12-20", branch: "Tuzla", span, action: "yazim" });
  assert.equal(
    write,
    "20.12.2026 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): o döneme kayıt yazılmaz. O dönemin sayımı o günkü hareketi zaten içerir (gelen mal sayıldı, çıkan mal sayımda yoktu); yeniden girmeyin. Hareket sayımdan sonra olduysa bugünün tarihiyle girin.",
  );
  // Eski metin yalnız gelen mala uyuyordu ("sayımdan sonra geldiyse"): eksi düzeltmede kişi "sayılmadı, bugünle gir" okuyup
  // yeni döneme sahte çıkış girerdi, ertesi sayımda sahte kazanç çıkardı
  assert.doesNotMatch(write, /sayıldıysa|geldiyse/);
  assert.match(write, /çıkan mal sayımda yoktu/);
  noFigures(write, "yazım");
});

test("iptal iletisi aynen: 'iptal edilmez', o dönemin sayım farkı içeriyor, yeni döneme düzeltme girilmez", () => {
  const span = { startsOn: "2026-12-01", endsOn: "2026-12-31" };
  const cancel = sealedWriteIssue({ date: "2026-12-02", branch: "Marina", span, action: "iptal" });
  assert.equal(cancel, "Bu kayıt (02.12.2026) Marina şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): iptal edilmez. O dönemin sayım farkı bunu zaten içeriyor; yeni döneme düzeltme girmeyin.");
  // Eski yönlendirme ("Düzeltmeyi bugünün tarihiyle girin") yeni dönemde malı ikinci kez saydırırdı
  assert.doesNotMatch(cancel, /Düzeltmeyi bugünün tarihiyle girin/);
  noFigures(cancel, "iptal");
});

test("transfer iletisi: hangi şube mühürlü (ikisi de olabilir); mühürlü şubeye kayıt girilmez; öbür şubede aynı gün mal girişi (mal oraya geldi) ya da eksi düzeltme (mal oradan çıktı)", () => {
  const dec = { startsOn: "2026-12-01", endsOn: "2026-12-31" };
  const decJan = { startsOn: "2026-12-01", endsOn: "2027-01-31" };
  const fromSealed = sealedTransferIssue({ date: "2026-12-20", from: { branch: "Tuzla", span: dec }, to: { branch: "Marina", span: null } });
  assert.equal(
    fromSealed,
    "20.12.2026 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): bu transfer yazılmaz. Tuzla şubesinin sayımı bu hareketi zaten içerir; o şubeye kayıt girmeyin. Malı Marina şubesine aynı günün tarihiyle mal girişi olarak girin.",
  );
  const toSealed = sealedTransferIssue({ date: "2026-12-20", from: { branch: "Marina", span: null }, to: { branch: "Tuzla", span: dec } });
  assert.equal(
    toSealed,
    "20.12.2026 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): bu transfer yazılmaz. Tuzla şubesinin sayımı bu hareketi zaten içerir; o şubeye kayıt girmeyin. Çıkan malı Marina şubesinde aynı günün tarihiyle eksi düzeltme olarak girin.",
  );
  const both = sealedTransferIssue({ date: "2026-12-20", from: { branch: "Tuzla", span: decJan }, to: { branch: "Marina", span: dec } });
  assert.equal(
    both,
    "20.12.2026 günü iki şubenin de stok dönemi mühürlenmiş: Tuzla (01.12.2026 – 31.01.2027) ve Marina (01.12.2026 – 31.12.2026). Bu transfer yazılmaz; iki şubenin sayımı da bu hareketi zaten içerir, hiçbir şubeye kayıt girmeyin.",
  );
  // "Bugünün tarihiyle" yok: öbür şubeye aynı günle girilir (mühürlü şubenin sayımı hareketi içerdiği için)
  for (const [m, label] of [
    [fromSealed, "çıkan mühürlü"],
    [toSealed, "giren mühürlü"],
    [both, "ikisi mühürlü"],
  ] as const) {
    assert.doesNotMatch(m, /bugünün tarihiyle/, label);
    noFigures(m, label);
  }
  assert.throws(() => sealedTransferIssue({ date: "2026-12-20", from: { branch: "Tuzla", span: null }, to: { branch: "Marina", span: null } }), /mühürlü değil/);
});

test("personelin sayım iletisi miktar, tutar ve sayı taşımaz (K9); ne yapacağını söyler", () => {
  assert.doesNotMatch(STAFF_SEALED_COUNT_MESSAGE, /\d|₺|TL|tutar|miktar|beklenen/i);
  assert.match(STAFF_SEALED_COUNT_MESSAGE, /mühürlendi/);
  assert.match(STAFF_SEALED_COUNT_MESSAGE, /yöneticiye haber verin/);
});
