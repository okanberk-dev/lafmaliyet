// Mağazanın Bugün'ü (KP-56 Karar 5; src/lib/perakende/magaza-gunu.ts, src/app/panel/bugun/today-magaza.tsx,
// src/app/panel/bugun/logic.ts › bugunKartlari, acikIsler), veritabanısız:
// - mağaza kartının satırları: sıra, bağlantı (tek belgeye ya da listeye), sayanın ve yetkilinin satırları, boş durum; iki dil
// - kartın çizimi: para, beklenen ve fark yok; şubenin dilinde (İngilizcede Türkçe harf yok); vardiya satırı şubenin dilinde
// - Bugün'ün kartları: mağazada "Bugün kafede" ve Bar ekranı yok, yabancı para birimli mağazada para biçimleyen kart ve para
//   ekranına götüren iş satırı yok; kafede ve "Tümü"de ekran bugünkü gibi
// - kaynak: sayfanın kart kuralları ve mağaza kartının kapısı (sayan kişi, şubesiz değil, tek mağaza, stok açık)
// Para birimi kaydı ve menü tests/ekran-para.test.ts'te, veri katmanı tests/magaza-yetkileri-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/magaza-gunu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { acikIsler, bugunKartlari, type DayTask } from "../src/app/panel/bugun/logic";
import { magazaGunuMetinleri, magazaGunuSatirlari, MAGAZA_GUNU_METINLERI, type MagazaGunu } from "../src/lib/perakende/magaza-gunu";
import type { SubeTipi } from "../src/lib/sube-tipi";
import { todayShiftText } from "../src/lib/vardiya";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});
stub("next/navigation", {
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
  usePathname: () => "/panel/bugun",
  useSearchParams: () => new URLSearchParams(""),
  redirect: () => {
    throw new Error("redirect");
  },
});

function html<P extends object>(component: FunctionComponent<P>, props: P): string {
  return renderToStaticMarkup(createElement(component, props)).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

let TodayStore: typeof import("../src/app/panel/bugun/today-magaza").TodayStore;
before(async () => {
  ({ TodayStore } = await import("../src/app/panel/bugun/today-magaza"));
});

const TURKCE = /[çğışöüÇĞİŞÖÜ]/;
/** Para ya da beklenen/fark izi: para simgesi, para birimi kodu, "beklenen", "fark", "expected", "difference" */
const PARA_IZI = /₺|\bTL\b|\bKES\b|KSh|beklenen|fark|expected|difference|variance/i;

const sayan: MagazaGunu = { sayim: { id: 12, bolum: false, acilis: false }, malKabul: { sayi: 2, id: null }, onay: null, cikis: null };
const yetkili: MagazaGunu = { sayim: null, malKabul: { sayi: 1, id: 31 }, onay: { id: 12 }, cikis: { sayi: 3, id: null } };
const bos: MagazaGunu = { sayim: null, malKabul: { sayi: 0, id: null }, onay: null, cikis: { sayi: 0, id: null } };

test("satırlar: sayanın işi (süren sayım, taslak mal kabul); tek belge doğrudan, birden çoğu listeye götürür", () => {
  const tr = magazaGunuSatirlari(sayan, "tr");
  assert.deepEqual(
    tr.map((s) => [s.key, s.metin, s.href, s.ton]),
    [
      ["sayim", "Sayım sürüyor", "/panel/magaza/sayim/12", "is"],
      ["mal-kabul", "2 mal kabul taslakta", "/panel/magaza/mal-kabul", "is"],
    ],
  );
  const en = magazaGunuSatirlari(sayan, "en");
  assert.deepEqual(
    en.map((s) => s.metin),
    ["Count in progress", "2 goods receipts in draft"],
  );
  // Bölüm ve açılış sayımı kendi adıyla
  assert.equal(magazaGunuSatirlari({ ...sayan, sayim: { id: 3, bolum: true, acilis: false } }, "tr")[0].metin, "Kategori sayımı sürüyor");
  assert.equal(magazaGunuSatirlari({ ...sayan, sayim: { id: 3, bolum: false, acilis: true } }, "en")[0].metin, "Opening count in progress");
  // Tek taslak doğrudan belgeye
  assert.equal(magazaGunuSatirlari({ ...sayan, malKabul: { sayi: 1, id: 44 } }, "tr")[1].href, "/panel/magaza/mal-kabul/44");
  assert.equal(magazaGunuSatirlari({ ...sayan, malKabul: { sayi: 1, id: 44 } }, "en")[1].metin, "1 goods receipt in draft");
});

test("satırlar: az kalan ürünler tek satır, kasanın özetinin anıyla; Stok özeti'nin az kalan süzgecine; yoksa satır yok", () => {
  const az: MagazaGunu = { ...bos, azKalan: { sayi: 4, an: "2026-12-14T18:05:00.000Z" } };
  assert.deepEqual(magazaGunuSatirlari(az, "tr", () => "14 Ara 21:05"), [{ key: "az-kalan", metin: "4 ürün az kaldı (kasanın 14 Ara 21:05 özetine göre)", href: "/panel/magaza/stok?durum=az", ton: "is" }]);
  assert.equal(magazaGunuSatirlari({ ...az, azKalan: { sayi: 1, an: "x" } }, "en", () => "14 Dec, 21:05")[0].metin, "1 item is running low (as of the till’s summary of 14 Dec, 21:05)");
  assert.deepEqual(magazaGunuSatirlari({ ...yetkili, azKalan: az.azKalan }, "tr").map((s) => s.key), ["onay", "mal-kabul", "cikis", "az-kalan"]);
  assert.equal(JSON.stringify([yetkili, bos, sayan].flatMap((g) => magazaGunuSatirlari(g, "tr"))).includes("az-kalan"), false);
  // Kartta an, mağazanın saatiyle (Nairobi UTC+3)
  assert.match(html(TodayStore, { kart: { gun: az, dil: "en", ulke: "KE" }, vardiya: null }), /4 items are running low \(as of the till’s summary of 14 Dec, 21:05\)/);
});

test("satırlar: yetkilinin bekleyenleri (onay bekleyen sayım, tamamlanmayı bekleyen stok çıkışı); boşta tek satır", () => {
  assert.deepEqual(
    magazaGunuSatirlari(yetkili, "tr").map((s) => [s.key, s.metin, s.href, s.ton]),
    [
      ["onay", "Sayım onayınızı bekliyor", "/panel/magaza/sayim/12", "onay"],
      ["mal-kabul", "1 mal kabul taslakta", "/panel/magaza/mal-kabul/31", "is"],
      ["cikis", "3 stok çıkışı tamamlanmayı bekliyor", "/panel/magaza/stok-cikisi", "onay"],
    ],
  );
  // Her yerin sayımı ayrı: birinin onayı beklerken öbürü sayılıyor olabilir, ikisi de görünür
  assert.deepEqual(
    magazaGunuSatirlari({ ...yetkili, sayim: { id: 14, bolum: false, acilis: false } }, "tr").map((s) => [s.key, s.href]).slice(0, 2),
    [
      ["onay", "/panel/magaza/sayim/12"],
      ["sayim", "/panel/magaza/sayim/14"],
    ],
  );
  // Birkaç yer birden sayılırken kimse yanlış yerin sayımına gitmez: sayıları yazar, listeye götürür
  assert.deepEqual(
    magazaGunuSatirlari({ ...yetkili, onay: { id: 12, sayi: 2 }, sayim: { id: 14, bolum: true, acilis: false, sayi: 3 } }, "tr").map((s) => [s.metin, s.href]).slice(0, 2),
    [
      ["2 sayım onayınızı bekliyor", "/panel/magaza/sayim"],
      ["3 sayım sürüyor", "/panel/magaza/sayim"],
    ],
  );
  assert.equal(magazaGunuSatirlari({ ...yetkili, cikis: { sayi: 1, id: 7 } }, "en")[2].metin, "1 stock removal waiting to be completed");
  assert.equal(magazaGunuSatirlari({ ...yetkili, cikis: { sayi: 1, id: 7 } }, "en")[2].href, "/panel/magaza/stok-cikisi/7");
  // Sayanın yanıtında yetkilinin alanları null: satırı da yok
  assert.equal(
    magazaGunuSatirlari(sayan, "tr").some((s) => s.ton === "onay"),
    false,
  );
  assert.deepEqual(
    magazaGunuSatirlari(bos, "tr").map((s) => [s.key, s.metin, s.href]),
    [["bos", "Süren sayım ya da taslak belge yok", "/panel/magaza/sayim"]],
  );
  assert.equal(magazaGunuSatirlari(bos, "en")[0].metin, "No count in progress and no drafts");
  // Bilinmeyen dil Türkçe
  assert.equal(magazaGunuMetinleri("sw"), MAGAZA_GUNU_METINLERI.tr);
});

test("metinler: iki dilde aynı anahtarlar; İngilizcede Türkçe harf yok; hiçbirinde para, beklenen ya da fark yok", () => {
  assert.deepEqual(Object.keys(MAGAZA_GUNU_METINLERI.en).sort(), Object.keys(MAGAZA_GUNU_METINLERI.tr).sort());
  for (const dil of ["tr", "en"] as const) {
    const m = MAGAZA_GUNU_METINLERI[dil];
    const hepsi = [
      m.baslik,
      m.sayimDugmesi,
      m.onay(1),
      m.onay(2),
      m.sayim({ bolum: false, acilis: false, sayi: 2 }),
      m.bos,
      m.onemli,
      ...[true, false].flatMap((bolum) => [true, false].map((acilis) => m.sayim({ bolum, acilis }))),
      ...[1, 2, 1500].flatMap((n) => [m.malKabul(n), m.cikis(n)]),
    ];
    for (const x of hepsi) {
      assert.doesNotMatch(x, PARA_IZI, `${dil}: ${x}`);
      if (dil === "en") assert.doesNotMatch(x, TURKCE, `en: ${x}`);
    }
  }
  assert.equal(MAGAZA_GUNU_METINLERI.tr.malKabul(1500), "1.500 mal kabul taslakta");
  assert.equal(MAGAZA_GUNU_METINLERI.en.cikis(1500), "1,500 stock removals waiting to be completed");
});

test("kart: başlık, Sayım düğmesi, satırlar ve vardiya şubenin dilinde; para ve beklenen yok", () => {
  const vardiya = [{ name: "Otieno Ouma", startMin: 540, endMin: 1020 }];
  const en = html(TodayStore, { kart: { gun: yetkili, dil: "en" }, vardiya: todayShiftText(vardiya, "en") });
  assert.match(en, /<section[^>]* lang="en"[^>]* data-bugun-magaza="true"/);
  assert.match(en, /Today in the store/);
  assert.match(en, /href="\/panel\/magaza\/sayim"[^>]*>Stock count</);
  assert.match(en, /A count is waiting for your approval/);
  assert.match(en, /href="\/panel\/vardiya"/);
  assert.match(en, /On shift: Otieno 09:00–17:00/);
  const gorunen = en.replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(gorunen, TURKCE, "İngilizce kartta Türkçe harf yok");
  assert.doesNotMatch(gorunen, PARA_IZI, "kartta para ve beklenen yok");
  // Öznitelikler de şubenin dilinde (KP-56 incelemesi): yetkilinin bekleyen satırının noktası ekran okuyucuya "Important" der
  assert.match(en, /role="img" aria-label="Important"/, "onay bekleyen satırın noktası İngilizce");
  assert.doesNotMatch(en, TURKCE, "İngilizce kartın ham HTML'inde (aria-label dahil) Türkçe harf yok");
  assert.doesNotMatch(en, /aria-label="Önemli"/, "Türkçe etiket kalmadı");
  const tr = html(TodayStore, { kart: { gun: sayan, dil: "tr" }, vardiya: null });
  assert.match(tr, /lang="tr"/);
  assert.match(tr, /Bugün mağazada/);
  assert.match(tr, /href="\/panel\/magaza\/sayim\/12"/);
  assert.doesNotMatch(tr, /vardiya/, "vardiya yoksa satır yok");
  assert.doesNotMatch(tr.replace(/<[^>]+>/g, " "), PARA_IZI);
  assert.match(html(TodayStore, { kart: { gun: yetkili, dil: "tr" }, vardiya: null }), /role="img" aria-label="Önemli"/, "Türkçe kartta etiket bugünkü gibi");
  // Vardiya satırı: Türkçe bugünkü gibi, İngilizce "On shift … and N more"
  const cok = ["Ayşe", "Can", "Ece", "Deniz", "Efe"].map((name, i) => ({ name, startMin: 600 + i * 60, endMin: 1200 }));
  assert.equal(todayShiftText(cok), "Vardiyada: Ayşe 10:00–20:00 · Can 11:00–20:00 · Ece 12:00–20:00 · ve 2 kişi");
  assert.equal(todayShiftText(cok, "en"), "On shift: Ayşe 10:00–20:00 · Can 11:00–20:00 · Ece 12:00–20:00 · and 2 more");
});

const tuzla: SubeTipi = { businessType: "kafe", sector: null, country: "TR" };
const izmir: SubeTipi = { businessType: "perakende", sector: "ev_yasam", country: "TR" };
const nairobi: SubeTipi = { businessType: "perakende", sector: "ev_yasam", country: "KE" };
const mombasa: SubeTipi = { businessType: "kafe", sector: null, country: "KE" };

test("Bugün'ün kartları: mağazada kafe kartı yok; yabancı para birimli mağazada para kartı yok; yabancı kafede ödemeler ve Genel bakış yok; kafe ve Tümü aynı", () => {
  const hepsi = { kafe: true, para: true, odemeler: true, genelBakis: true };
  assert.deepEqual(bugunKartlari(null, null), hepsi, "Tümü");
  assert.deepEqual(bugunKartlari(tuzla, "TRY"), hepsi, "kafe");
  assert.deepEqual(bugunKartlari(izmir, "TRY"), { ...hepsi, kafe: false }, "Türk lirası mağaza");
  assert.deepEqual(bugunKartlari(nairobi, "KES"), { kafe: false, para: false, odemeler: false, genelBakis: false }, "KES mağaza");
  // P8: Bugün kafede hazır; ödemeler işletme geneli Türk lirası. Genel bakış P10a'dan beri açık ama ayın işleri (Türkiye'nin
  // aylık işleri) orada çizilmez: "Ayın işleri Genel bakış'ta" bağlantısı yok
  assert.deepEqual(bugunKartlari(mombasa, "KES"), { kafe: true, para: true, odemeler: false, genelBakis: false }, "KES kafe");
});

test("Bugün'ün işleri: yabancı para birimli mağazada parasız ve hazır ekrana götürenler (Kasa raporu, Onaylar); Türk lirası mağazada tipin süzgeci; kafede aynı", () => {
  const is = (key: string, href: string): DayTask => ({ key: key as DayTask["key"], title: key, status: "todo", detail: "", href, action: "Aç" });
  const isler = [
    is("kasa", "/panel/kasa?gun=2026-12-14"),
    is("liste-1", "/panel/kontrol/1"),
    is("liste-dun", "/panel/kontrol/gecmis?gun=2026-12-13"),
    is("onay", "/panel/onaylar#istek-4"),
    is("odeme", "/panel/hatirlaticilar"),
    is("sayim-son", "/panel/sayim?ay=2026-12"),
    is("isler", "/panel/ayarlar#isler"),
  ];
  const anahtar = (l: DayTask[]) => l.map((t) => t.key);
  assert.deepEqual(anahtar(acikIsler(isler, nairobi, "KES")), ["kasa", "liste-1", "liste-dun", "onay"]);
  // Kenya kafesi (P8): para birimince kapalı ekrana götüren iş düşer; Kasa raporu hazır (P8a), kasa ve Onaylar satırı kalır
  assert.deepEqual(anahtar(acikIsler(isler, mombasa, "KES")), ["kasa", "liste-1", "liste-dun", "onay"]);
  assert.deepEqual(anahtar(acikIsler(isler, izmir, "TRY")), ["kasa", "liste-1", "liste-dun", "onay", "odeme", "isler"]);
  assert.deepEqual(acikIsler(isler, tuzla, "TRY"), isler);
  assert.deepEqual(acikIsler(isler, null, null), isler);
});

test("kaynak: sayfa mağaza kartını çizer, para kartlarını ve kafe kartını kurala bağlar; kartın kapısı veriye inmeden süzer", () => {
  const sayfa = read("src/app/panel/bugun/page.tsx");
  assert.match(sayfa, /const kart = bugunKartlari\(tip, para\);/);
  assert.match(sayfa, /\{magaza \? <TodayStore kart=\{magaza\} vardiya=\{todayShiftText\(shifts \?\? \[\], magaza\.dil\)\} \/> : null\}/);
  for (const kartAdi of ["TodayBranches", "IcgoruKarti", "StockAlertCard"]) assert.match(sayfa, new RegExp(`\\{kart\\.para && \\w+(?: && \\w+)* \\? <${kartAdi} `), `${kartAdi} para kartı`);
  // Ödemeler işletme geneli Türk lirası: kart yalnız ana para biriminde (yabancı kafede de yok)
  assert.match(sayfa, /\{kart\.odemeler && data\.payments \? \(\n\s+\/\/ para-ağacı: [^\n]{12,}\n\s+<DashboardPayments/, "ödemeler kartı");
  assert.match(sayfa, /\{kart\.kafe && cafe\.length \? <TodayCafe /, "kafe kartı yalnız kafede");
  assert.match(sayfa, /<TodayTasks tasks=\{tasks\} admin=\{user\.role === "admin" && kart\.genelBakis\} \/>/, "Genel bakış bağlantısı yalnız Genel bakış açıkken");
  // Kartlar bu kadar: yenisi eklenirse para sınıfı bilerek verilir
  assert.deepEqual([...sayfa.matchAll(/<(Today\w+|IcgoruKarti|StockAlertCard|DashboardPayments)\b/g)].map((m) => m[1]).sort(), [
    "DashboardPayments",
    "IcgoruKarti",
    "StockAlertCard",
    "TodayBranches",
    "TodayCafe",
    "TodayContent",
    "TodayRefresh",
    "TodayReminders",
    "TodayStore",
    "TodayTasks",
  ]);
  const kart = read("src/app/panel/bugun/today-magaza.tsx");
  const yukle = kart.slice(kart.indexOf("export async function loadMagazaKarti"));
  assert.match(yukle, /if \(!can\(user\.role, "stok\.say"\) \|\| magazadaSubesiz\(user\)\) return null;/);
  assert.match(yukle, /if \(!sube \|\| !magazaEkraniAcik\(branchFeatures\(sube\), sube\)\) return null;/);
  assert.ok(yukle.indexOf("magazadaSubesiz(user)") < yukle.indexOf("selectedBranchRow()"), "şubesiz kişide şube bile okunmaz");
  assert.ok(yukle.indexOf("magazaEkraniAcik(") < yukle.indexOf("magazaGunu("), "kafede ve Tümü'de mağaza tablosuna inilmez");
  // Veri katmanı: sayanın yanıtında yetkilinin alanları yok (sorgusu da yok), para ve beklenen sütunu okunmaz
  const veri = read("src/server/perakende/stok-belgesi.ts");
  const gun = veri.slice(veri.indexOf("export async function magazaGunu("), veri.indexOf("export async function korSayimKapsamlari("));
  assert.match(gun, /kisiKapisi\(kisi, "stok\.say"\);\n\s+const sube = await subeKapisi\(db, kisi, subeId, false\);/);
  assert.match(gun, /onay: yetkili && onay \? \{ id: onay\.id, \.\.\.\(onaylar\.length > 1 \? \{ sayi: onaylar\.length \} : \{\}\) \} : null,/);
  assert.match(gun, /cikis: yetkili \? fis\("cikis"\) : null,/);
  assert.doesNotMatch(gun, /magazaStokOkutmalari|magazaStokBelgeSatirlari|fiyat|maliyet|beklenen:/, "okutma, satır, fiyat ve beklenen okunmaz");
});
