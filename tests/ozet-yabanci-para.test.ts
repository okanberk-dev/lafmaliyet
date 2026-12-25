// Sabah ve haftalık özet yabancı para birimli şubede şubenin parasıyla (PN09; docs/PARA-BICIMI.md › PN09). Saf kurallar:
//
// (a) Bölüm kuralı: yabancı şubenin özetinde yalnız o para biriminde açık ekranların bölümleri (Kasa raporu, kontrol
//     listeleri, onay bekleyenler, personel belgeleri); Ödemeler, Faturalar, Hammaddeler, Ürünler, Ayarlar, Komisyon kapalı. Türk
//     lirası şubesinde her bölüm açık. Ülke ya da para sabiti yok: başka bir yabancı para birimi aynı kuralla.
// (b) Alıcı grupları: yabancı kasaya açıkça bağlı adres o şubenin ayrı e-postasını alır; "bütün şubeler" adresi almaz.
// (c) Şablonlar biçimi açıkça alır: sabah özeti ve haftalık özetin kasa maddesi, kasa cirosu satırı şubenin parasıyla
//     ("KES"), "₺" ve "TL" yok; konu şubenin adıyla başlar. Türk lirasında bayt bayt aynılık: tests/ozet-turkiye-ayni.test.ts.
// (d) Çıktı kaydı: sabah ve haftalık özet "hazir"; ek kutu kaynaklarının her biri ekranını söyler.
// (e) Para ağacı: yabancı şubenin e-postasını çizen kök işlevler (sabah özeti şablonu ve çizicisi, haftalık şablon, kasa
//     maddesi, kasa cirosu satırı) tl ailesini, "₺" / " TL"yi ve ana para biçimini almaz (tests/helpers/para-agaci.ts).
//     Kaynakların okuyucuları (COLLECTORS, DIGEST_EXTRA_SOURCES) çalışırken süzülür; o süzgeç (a) ve (d)'de.
//
// Veritabanındaki sınama: tests/para-cikti-db.test.ts (a). Çalıştırma: npx tsx --test tests/ozet-yabanci-para.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { CIKTI_PARA_SINIFI } from "../src/lib/cikti-para";
import { bulguMetni, hazirEkranBulgulari } from "./helpers/para-agaci";
import { ANA_PARA_BICIMI, subeParasi } from "../src/lib/para";
import { HAFTALIK_KAYNAK_EKRANI, haftalikKaynakAcik, ozetBolumuAcik, SABAH_OZETI_EKRANLARI, yabanciOzetGruplari, yabanciOzetNotu } from "../src/lib/ozet-para";
import type { UpcomingItem } from "../src/lib/reminders";
import { WEEKLY_MIN_TL, weekInfo, type WeeklySource } from "../src/lib/weekly/core";
import { kasaItemPara, salesLinePara } from "../src/lib/weekly/items";
import { DIGEST_EXTRA_EKRANI, DIGEST_EXTRA_KEYS, renderDigestPara, type DigestBox } from "../src/server/notify/digest-template";
import { renderWeekly } from "../src/server/notify/weekly-template";

const NAIROBI = { id: "nairobi", name: "Nairobi", currency: "KES", country: "KE", businessType: "perakende", sector: "ev_yasam" };
const NAIROBI_KAFE = { ...NAIROBI, businessType: "kafe", sector: null };
const TUZLA = { id: "tuzla", name: "Tuzla", currency: "TRY", country: "TR", businessType: "kafe", sector: null };
const TL_IZI = /₺|\bTL\b/;
const bosluksuz = (v: string) => v.replace(/[  ]/g, " ");

test("(a) bölüm kuralı: yabancı şubede yalnız o para biriminde açık ekranların bölümleri; Türk lirası şubesinde hepsi", () => {
  for (const sube of [NAIROBI, NAIROBI_KAFE]) {
    for (const [ad, ekran] of Object.entries(SABAH_OZETI_EKRANLARI)) assert.equal(ozetBolumuAcik(ekran, sube), false, `${sube.businessType} ${ad}`);
    for (const ekran of ["/panel/kontrol/gecmis", "/panel/personel/belgeler", "/panel/kasa", "/panel/onaylar"]) assert.equal(ozetBolumuAcik(ekran, sube), true, ekran);
    for (const ekran of ["/panel/komisyonlar", "/panel/sayim"]) assert.equal(ozetBolumuAcik(ekran, sube), false, ekran);
    assert.deepEqual(
      (Object.keys(HAFTALIK_KAYNAK_EKRANI) as WeeklySource[]).filter((k) => haftalikKaynakAcik(k, sube)),
      ["kasa", "kontrol"],
    );
  }
  for (const ekran of [...Object.values(SABAH_OZETI_EKRANLARI), "/panel/komisyonlar", "/panel/onaylar"]) assert.equal(ozetBolumuAcik(ekran, TUZLA), true, ekran);
  // Genel: başka bir yabancı para birimi (sabit yok) aynı kuralla
  assert.equal(ozetBolumuAcik(SABAH_OZETI_EKRANLARI.odemeler, { currency: "USD" }), false);
  assert.equal(ozetBolumuAcik("/panel/kasa", { currency: "USD" }), true);
});

test("(b) alıcı grupları: yabancı kasaya açıkça bağlı adresler; bütün şubeler ve Türk lirası şubelerinin adresleri girmez", () => {
  const rows = [
    { email: "isletme@ornek.com", branchIds: [] },
    { email: "iki-sube@ornek.com", branchIds: ["tuzla", "marina"] },
    { email: "tuzla-nairobi@ornek.com", branchIds: ["tuzla", "nairobi"] },
    { email: "yalniz-nairobi@ornek.com", branchIds: ["nairobi"] },
  ];
  assert.deepEqual(yabanciOzetGruplari(rows, [NAIROBI, { id: "mombasa" }]), [{ sube: NAIROBI, emails: ["tuzla-nairobi@ornek.com", "yalniz-nairobi@ornek.com"] }]);
  assert.deepEqual(yabanciOzetGruplari(rows, []), []);
  const not = yabanciOzetNotu(NAIROBI);
  assert.match(not, /^Yalnız Nairobi, şubenin parasıyla \(KES\)\./);
  assert.doesNotMatch(not, TL_IZI);
});

const kalem = (id: number, amount: number, stage: "overdue" | "due" | "before"): { item: UpcomingItem; stage: typeof stage } => ({
  item: { ref: `reminder:${id}`, source: "reminder", sourceId: id, kind: "odeme", title: `Ödeme ${id}`, detail: null, amount, dueDate: "2026-12-02", daysLeft: 2, status: "soon", remindDaysBefore: 3, repeat: "none" },
  stage,
});
const KONTROL: DigestBox = { title: "Dünkü kontrol listeleri", lines: [{ text: "Kapanış listesi eksik" }], href: "/panel/kontrol/gecmis?gun=2026-11-29", link: "Kontrol geçmişinde aç", subjectPart: "dünkü kapanış listesi eksik", headline: null };

test("(c) sabah özeti şablonu biçimi açıkça alır: tutarlar şubenin parasıyla, ₺ ve TL yok; Türk lirasında aynı işlevler", () => {
  const para = subeParasi(NAIROBI);
  const e = renderDigestPara({ para, rows: [kalem(1, 52_600, "due"), kalem(2, 1_250, "before")], today: "2026-11-30", extras: { kontrol: KONTROL }, branch: "Nairobi", note: yabanciOzetNotu(NAIROBI) });
  for (const t of [e.subject, e.html, e.text]) assert.doesNotMatch(t, TL_IZI);
  assert.match(e.subject, /^Nairobi: Ödeme hatırlatması: /);
  assert.match(bosluksuz(e.text), /Toplam 53\.850 KES/);
  assert.match(bosluksuz(e.html), /52\.600 KES/);
  assert.ok(e.text.includes(yabanciOzetNotu(NAIROBI)), "kapsam notu şubenin");
  assert.doesNotMatch(e.text, /işletme geneli: ödemeler/, "Türk lirası şubesinin notu yok");
  // Yalnız kutu (yabancı şubenin bugünkü içeriği): tutar yok, konu kutunun parçası
  const kutu = renderDigestPara({ para, rows: [], today: "2026-11-30", extras: { kontrol: KONTROL }, branch: "Nairobi", note: yabanciOzetNotu(NAIROBI) });
  assert.equal(kutu.subject, "Nairobi: Sabah özeti: dünkü kapanış listesi eksik");
  for (const t of [kutu.html, kutu.text]) assert.doesNotMatch(t, TL_IZI);
  // Türk lirasında biçim ana para biriminin kendisi (bayt bayt aynılık tests/ozet-turkiye-ayni.test.ts'te)
  assert.equal(subeParasi(TUZLA).money, ANA_PARA_BICIMI.money);
});

test("(c) haftalık özet: kasa maddesi ve kasa cirosu satırı şubenin parasıyla; konu ve başlık şubenin adıyla", () => {
  const W = weekInfo("2026-11-30");
  const para = subeParasi(NAIROBI);
  const kasa = kasaItemPara({ para, week: W, reports: [{ date: W.lastFrom, zTotal: 70_000, cashDiff: -1_500 }, { date: W.lastTo, zTotal: 70_000, cashDiff: -320 }], carryMismatch: 1, lateEdits: 1, photoDiffs: null });
  assert.ok(kasa);
  assert.equal(bosluksuz(kasa.title), "Kasa geçen hafta 2 gün eksik: toplam 1.820 KES");
  assert.match(String(kasa.detail), /1 rapor ertesi gün düzeltildi/);
  const rows = Array.from({ length: 7 }, (_, d) => ({ date: new Date(Date.parse(`${W.lastFrom}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10), branchId: "nairobi", zTotal: 70_000, card: 0, mealCard: 0, discounts: 0, offRevenue: 0, payments: 70_000 }));
  const ciro = salesLinePara({ para, week: W, rows, branches: [{ id: "nairobi", name: "Nairobi", openedOn: null }], switchDays: {} });
  assert.match(bosluksuz(String(ciro)), /^Geçen hafta kasa cirosu 490\.000 KES/);
  const e = renderWeekly({ week: W, items: [kasa], lines: [ciro!], failed: [] }, { today: W.day, sube: "Nairobi" });
  assert.match(e.subject, /^Nairobi: Haftalık özet: Kasa geçen hafta 2 gün eksik/);
  for (const t of [e.subject, e.html, e.text]) assert.doesNotMatch(t, TL_IZI);
  assert.match(e.html, /Nairobi/);
});

test("(c) haftalık taban: girilmemişken yabancı şubede şubenin parasıyla aynı sayı, 100 birim (para dönüşümü yok; PARA-BICIMI › PN09)", () => {
  // Karar (17 Aralık 2026, KALANLAR): taban para birimine göre çevrilmez; tabanı girilmemiş Nairobi'de 100 KES altı kasa
  // eksiği madde olmaz, 100 KES ve üstü olur. Şubenin kendi tabanı şube ayarıdır (PN09-taban, `ozet.taban`; Şube
  // ayarları › Haftalık özetin tabanı): tests/ozet-tabani.test.ts ve tests/ozet-tabani-db.test.ts
  assert.equal(WEEKLY_MIN_TL, 100);
  const W = weekInfo("2026-11-30");
  const para = subeParasi(NAIROBI);
  const kasa = (eksik: number) => kasaItemPara({ para, week: W, reports: [{ date: W.lastFrom, zTotal: 70_000, cashDiff: -eksik }], carryMismatch: null, lateEdits: null, photoDiffs: null });
  assert.equal(kasa(99), null);
  const k = kasa(100);
  assert.ok(k);
  assert.equal(k.tl, 100);
  assert.match(bosluksuz(k.title), /kasası 100 KES eksik$/);
});

test("(d) çıktı kaydı: sabah ve haftalık özet hazır; ek kutu kaynaklarının her biri ekranını söyler", () => {
  assert.equal(CIKTI_PARA_SINIFI["eposta:sabah-ozeti"].sinif, "hazir");
  assert.equal(CIKTI_PARA_SINIFI["eposta:haftalik-ozet"].sinif, "hazir");
  assert.deepEqual(DIGEST_EXTRA_EKRANI, { commission: "/panel/komisyonlar", kontrol: "/panel/kontrol/gecmis", approvals: "/panel/onaylar", staffDocs: "/panel/personel/belgeler", azKalan: "/panel/magaza/stok" });
  assert.deepEqual(Object.keys(DIGEST_EXTRA_EKRANI).sort(), [...DIGEST_EXTRA_KEYS].sort());
  assert.deepEqual(
    (Object.entries(DIGEST_EXTRA_EKRANI) as [string, string][]).filter(([, ekran]) => ozetBolumuAcik(ekran, NAIROBI)).map(([k]) => k),
    ["kontrol", "approvals", "staffDocs", "azKalan"],
  );
});

test("(e) para ağacı: yabancı şubenin e-postasını çizen kök işlevler Türk lirasına sabitlenmez", () => {
  const kokler: [string, string][] = [
    ["src/server/notify/digest-template.ts", "renderDigestPara"],
    ["src/server/notify/digest.ts", "renderForeignDigest"],
    ["src/server/notify/weekly-template.ts", "renderWeekly"],
    ["src/lib/weekly/items.ts", "kasaItemPara"],
    ["src/lib/weekly/items.ts", "salesLinePara"],
    ["src/lib/ozet-para.ts", "yabanciOzetNotu"],
  ];
  for (const [kok, kokAd] of kokler) assert.deepEqual(hazirEkranBulgulari(kok, { kokAd }).map(bulguMetni), [], `${kok}#${kokAd}`);
  // Tarama sağlam: Türk lirası sarmalayıcısı (renderDigest) ana para biçimini verir, bulunur
  assert.ok(hazirEkranBulgulari("src/server/notify/digest-template.ts", { kokAd: "renderDigest" }).some((b) => b.metin === "ANA_PARA_BICIMI"));
});
