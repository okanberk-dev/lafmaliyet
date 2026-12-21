// Haftalık özetin tabanı şube ayarından (PN09-taban; docs/HAFTALIK-OZET.md › Başka para birimli şube, docs/PARA-BICIMI.md ›
// PN09). Saf kurallar:
//
// (a) Şube ayarı `ozet.taban`: iki alan (madde, stok), şubenin parasıyla tam sayı; bozuk ya da sınır dışı kayıt girilmemiş
//     sayılır. Girilmemiş taban bugünkü sayı (100 ve 500): ülke ya da para birimi tablosunda taban yok.
// (b) Kartın girdisi: boş → bugünkü sayı, "1.000" ve "1000" aynı, kesirli ve sıfır reddedilir.
// (c) Kart yalnız yabancı para birimli şubede (Türk lirası özeti işletme geneli); stok farkı alanı yalnız stok kaynağı o
//     şubenin özetinde açıkken (bugün kapalı).
// (d) Madde kurucuları ve seçim: taban verilmezse bugünkü sayı (Türk lirası özeti ve tabanı girilmemiş şube bugünkü gibi,
//     aynı nesne); şubenin tabanı verilince eksik maddesi ve stok farkı onunla, seçim de onunla. Para dönüşümü yok: tutar ve
//     başlık aynı, yalnız eşik değişir.
//
// Veritabanındaki sınama (ayarın yazımı, şubenin özeti, sayfa): tests/ozet-tabani-db.test.ts.
// Çalıştırma: npx tsx --test tests/ozet-tabani.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { BRANCH_SETTING_GROUPS, branchSettingGroup, OZET_TABANI_GROUP, OZET_TABANI_MAX, ozetTabaniGirdisi } from "../src/lib/branch-settings/groups";
import { ozetTabaniKartiAcik, stokTabaniAcik } from "../src/lib/ozet-para";
import { ANA_PARA_BICIMI, subeParasi } from "../src/lib/para";
import { ozetTabaniOf, selectItems, VARSAYILAN_OZET_TABANI, WEEKLY_MIN_TL, WEEKLY_STOCK_MIN_TL, weekInfo, type WeeklyItem } from "../src/lib/weekly/core";
import { kasaItem, kasaItemPara, stockItem } from "../src/lib/weekly/items";

const NAIROBI = { id: "nairobi", name: "Nairobi", currency: "KES", country: "KE", businessType: "perakende", sector: "ev_yasam" };
const NAIROBI_KAFE = { ...NAIROBI, businessType: "kafe", sector: null };
const TUZLA = { id: "tuzla", name: "Tuzla", currency: "TRY", country: "TR", businessType: "kafe", sector: null };
const bosluksuz = (v: string) => v.replace(/[\u00a0\u202f]/g, " ");

test("(a) şube ayarı ozet.taban: iki alan, şubenin parasıyla tam sayı; girilmemişse bugünkü sayılar", () => {
  assert.ok((BRANCH_SETTING_GROUPS as readonly unknown[]).includes(OZET_TABANI_GROUP));
  assert.equal(branchSettingGroup("ozet.taban"), OZET_TABANI_GROUP);
  assert.deepEqual([OZET_TABANI_GROUP.linkable, OZET_TABANI_GROUP.legacyKey, OZET_TABANI_GROUP.secretFields], [false, null, []]);
  assert.deepEqual(OZET_TABANI_GROUP.read({}, {}), { madde: null, stok: null });
  assert.deepEqual(OZET_TABANI_GROUP.read({ madde: 1_000, stok: 25_000 }, {}), { madde: 1_000, stok: 25_000 });
  // Bozuk ya da sınır dışı kayıt girilmemiş sayılır (bugünkü sayı geçer)
  for (const bozuk of [0, -5, 12.5, "1000", null, Number.NaN, OZET_TABANI_MAX + 1]) assert.deepEqual(OZET_TABANI_GROUP.read({ madde: bozuk, stok: bozuk }, {}), { madde: null, stok: null }, String(bozuk));
  assert.equal(OZET_TABANI_GROUP.summary({ madde: null, stok: null }), "varsayılan");
  assert.equal(OZET_TABANI_GROUP.summary({ madde: 1_000, stok: null }), "madde 1000");
  // Girilmemiş taban bugünkü sayı: Türk lirası özetinin tabanıyla aynı nesne değerleri
  assert.deepEqual(VARSAYILAN_OZET_TABANI, { madde: 100, stok: 500 });
  assert.deepEqual(ozetTabaniOf({ madde: null, stok: null }), VARSAYILAN_OZET_TABANI);
  assert.deepEqual(ozetTabaniOf({ madde: 1_000, stok: null }), { madde: 1_000, stok: 500 });
});

test("(b) kartın girdisi: boş bugünkü sayı, binlik ayırıcı serbest, kesirli ve sıfır reddedilir", () => {
  assert.deepEqual(ozetTabaniGirdisi(""), { value: null });
  assert.deepEqual(ozetTabaniGirdisi("  "), { value: null });
  assert.deepEqual(ozetTabaniGirdisi("1000"), { value: 1_000 });
  assert.deepEqual(ozetTabaniGirdisi("1.000"), { value: 1_000 });
  assert.deepEqual(ozetTabaniGirdisi("2.500.000"), { value: 2_500_000 });
  assert.deepEqual(ozetTabaniGirdisi("12,5"), { error: "Tam sayı yazın" });
  assert.deepEqual(ozetTabaniGirdisi("abc"), { error: "Tam sayı yazın" });
  // Yalnız rakam ve binlik nokta: başka yazım sessizce başka sayıya dönmez (genel okuyucu "1,000"ı 1, "500%"ü 5 okurdu)
  for (const v of ["1,000", "500%", "₺250", "250 KES", "1.00", "1..000", "1e3"]) assert.deepEqual(ozetTabaniGirdisi(v), { error: "Tam sayı yazın" }, v);
  assert.deepEqual(ozetTabaniGirdisi(" 1 000 "), { value: 1_000 });
  assert.deepEqual(ozetTabaniGirdisi("0"), { error: "En az 1" });
  assert.deepEqual(ozetTabaniGirdisi("-100"), { error: "En az 1" });
  assert.deepEqual(ozetTabaniGirdisi(String(OZET_TABANI_MAX + 1)), { error: "Çok büyük" });
});

test("(c) kart yalnız yabancı para birimli şubede; stok farkı alanı stok kaynağı açıkken (bugün kapalı)", () => {
  assert.equal(ozetTabaniKartiAcik(NAIROBI), true);
  assert.equal(ozetTabaniKartiAcik(NAIROBI_KAFE), true);
  // Sabit yok: başka bir yabancı para birimi aynı kuralla; Türk lirası ve para birimi okunmamış şube kartsız
  assert.equal(ozetTabaniKartiAcik({ currency: "USD" }), true);
  assert.equal(ozetTabaniKartiAcik(TUZLA), false);
  assert.equal(ozetTabaniKartiAcik({}), false);
  for (const sube of [NAIROBI, NAIROBI_KAFE]) assert.equal(stokTabaniAcik(sube), false, sube.businessType);
});

const W = weekInfo("2026-11-30");
const rapor = (eksik: number) => [{ date: W.lastFrom, zTotal: 70_000, cashDiff: -eksik }];
const kasaGirdisi = (eksik: number, para = subeParasi(NAIROBI)) => ({ para, week: W, reports: rapor(eksik), carryMismatch: null, lateEdits: null, photoDiffs: null });

test("(d) kasa eksiği: taban verilmezse bugünkü sayı (100), şubenin tabanı verilince onunla; tutar çevrilmez", () => {
  const para = subeParasi(NAIROBI);
  // Bugünkü kural: 100 KES altı madde değil, 100 KES madde
  assert.equal(kasaItemPara(kasaGirdisi(99)), null);
  assert.equal(kasaItemPara(kasaGirdisi(100))?.tl, 100);
  // Taban girilmemiş şube (bugünkü sayı açıkça verilir) bugünkü çıktıyla aynı
  for (const eksik of [99, 100, 1_500]) assert.deepEqual(kasaItemPara({ ...kasaGirdisi(eksik), taban: VARSAYILAN_OZET_TABANI.madde }), kasaItemPara(kasaGirdisi(eksik)), String(eksik));
  // Şubenin tabanı 1.000 KES: 999 KES eksik madde değil, 1.000 KES madde; başlık ve tutar aynı biçimle
  assert.equal(kasaItemPara({ ...kasaGirdisi(999), taban: 1_000 }), null);
  const k = kasaItemPara({ ...kasaGirdisi(1_000), taban: 1_000 });
  assert.ok(k, "1.000 KES eksik madde olmalı");
  assert.equal(k.tl, 1_000);
  assert.equal(bosluksuz(k.title), bosluksuz(`23 Kasım Pazartesi kasası ${para.tl(1_000)} eksik`));
  assert.equal(bosluksuz(k.title), "23 Kasım Pazartesi kasası 1.000 KES eksik");
  // Taban altı eksikte bütünlük işareti varsa değersiz madde (Türk lirasındaki 100 ₺ altı kuralı)
  const isaretli = kasaItemPara({ ...kasaGirdisi(999), taban: 1_000, lateEdits: 1 });
  assert.equal(isaretli?.tl, null);
  assert.equal(isaretli?.title, "Geçen hafta kasa: 1 rapor ertesi gün düzeltildi");
});

test("(d) Türk lirası kasa maddesi değişmez: kasaItem tabanı hiç almaz, bugünkü 100 ₺", () => {
  const tr = (eksik: number) => kasaItem({ week: W, reports: rapor(eksik), carryMismatch: null, lateEdits: null, photoDiffs: null });
  assert.equal(tr(99), null);
  assert.equal(tr(100)?.tl, 100);
  assert.deepEqual(tr(640), kasaItemPara({ ...kasaGirdisi(640, ANA_PARA_BICIMI), taban: WEEKLY_MIN_TL }));
});

test("(d) stok farkı: taban verilmezse bugünkü sayı (500), verilince onunla", () => {
  const stok = (unexplained: number, taban?: number) => stockItem({ month: "2026-10", comparable: true, unexplained, top: null, ...(taban !== undefined ? { taban } : {}) });
  assert.equal(stok(499), null);
  assert.equal(stok(500)?.tl, 500);
  assert.deepEqual(stok(500, WEEKLY_STOCK_MIN_TL), stok(500));
  assert.equal(stok(4_999, 5_000), null);
  assert.equal(stok(5_000, 5_000)?.tl, 5_000);
});

test("(d) seçim: taban verilmezse bugünkü sayılar; şubenin tabanı verilince taban altı lira değerli madde düşer", () => {
  const madde = (source: WeeklyItem["source"], tl: number | null): WeeklyItem => ({ key: `${source}:${tl}`, source, title: `${source} ${tl}`, detail: null, tl, href: "/panel", action: "Bak" });
  const adaylar = [madde("kasa", 150), madde("stok", 600), madde("kontrol", null), madde("komisyon", 90)];
  const bos = { sentToday: new Set<string>(), seenBefore: new Set<string>(), lastWeek: new Set<string>() };
  const bugun = selectItems(adaylar, bos);
  assert.deepEqual(
    bugun.map((i) => i.key),
    ["stok:600", "kasa:150", "kontrol:null"],
  );
  assert.deepEqual(selectItems(adaylar, { ...bos, taban: VARSAYILAN_OZET_TABANI }), bugun);
  assert.deepEqual(
    selectItems(adaylar, { ...bos, taban: { madde: 1_000, stok: 5_000 } }).map((i) => i.key),
    ["kontrol:null"],
  );
  assert.deepEqual(
    selectItems(adaylar, { ...bos, taban: { madde: 150, stok: 601 } }).map((i) => i.key),
    ["kasa:150", "kontrol:null"],
  );
});
