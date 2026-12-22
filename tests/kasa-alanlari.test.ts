// Mağazanın Kasa raporu sayfası (docs/KASA-RAPORU.md › Ülkeye bağlı alanlar): yurt dışı şubesinin formunda "Yemek kartı"
// sorulmaz, "Online" yalnız online satış kanalı açıksa ve platform adı yazılmadan; tutarı olan alan her zaman çizilir ve
// kaydedilir. Kapalı gün metinleri iş türünün sözcüğüyle (kafe, mağaza). Türkiye'deki kafenin formu ve metinleri aynı.
// Çalıştırma: npx tsx --test tests/kasa-alanlari.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { dayTasks, type DayFacts } from "../src/app/panel/bugun/logic";
import type { CashReportFields } from "../src/lib/cash-report";
import type { FeatureBranch } from "../src/lib/branch-features";
import { CLOSED_AHEAD_TEXT, CLOSED_TEXT, closedDialogText } from "../src/lib/closed-days";
import { gizliOdemeler, odemeAlanlari, onlineEtiketi, TUM_ODEME_ALANLARI, tutarliOdemeler, tutarYazili, zKatiOzeti } from "../src/lib/kasa-alanlari";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { isYeriMetni } from "../src/lib/sube-tipi";

const sube = (o: Partial<FeatureBranch> = {}): FeatureBranch => ({ id: "ornek", kind: "fiziksel", active: true, features: [], ...o });
const TUZLA = sube({ id: "tuzla", businessType: "kafe", country: "TR", currency: "TRY", features: ["siparis", "yemek_karti"] });
const MARINA = sube({ id: "marina", businessType: "kafe", country: "TR", currency: "TRY", features: ["yemek_karti"] });
const NAIROBI = sube({ id: "nairobi", businessType: "perakende", sector: "ev_yasam", country: "KE", currency: "KES", features: ["mobilpara"] });
const plain = (s: string) => s.replace(/ /g, " ");

test("alanlar: Türkiye'deki her şube bugünkü gibi; yurt dışında yemek kartı yok, online yalnız kanal açıkken ve adsız", () => {
  for (const b of [TUZLA, MARINA, sube(), sube({ businessType: "perakende", sector: "ev_yasam", country: "TR" })]) assert.deepEqual(odemeAlanlari(b), TUM_ODEME_ALANLARI, b.id);
  assert.deepEqual(odemeAlanlari(NAIROBI), { yemekKarti: false, online: null });
  for (const kanal of ["pazaryeri", "onlineteslim"]) assert.deepEqual(odemeAlanlari({ ...NAIROBI, features: [kanal] }), { yemekKarti: false, online: "adsiz" }, kanal);
  // Kafenin özelliği mağazada sayılmaz (kataloğunda yok); yurt dışındaki kafede sayılır
  assert.equal(odemeAlanlari({ ...NAIROBI, features: ["siparis"] }).online, null);
  assert.deepEqual(odemeAlanlari(sube({ country: "KE", features: ["siparis"] })), { yemekKarti: false, online: "adsiz" });
  assert.equal(onlineEtiketi(odemeAlanlari(TUZLA)), "Online (Yemeksepeti, Getir…)");
  assert.equal(onlineEtiketi(odemeAlanlari(NAIROBI)), "Online");
});

test("gizli alan: tutarı olan alan kuraldan bağımsız çizilir; sıfır ve boş tutar değildir", () => {
  const kural = odemeAlanlari(NAIROBI);
  assert.deepEqual(gizliOdemeler(kural, []), ["mealCard", "online", "okcMealCard"]);
  assert.deepEqual(gizliOdemeler(TUM_ODEME_ALANLARI, []), []);
  assert.deepEqual(gizliOdemeler(kural, tutarliOdemeler({ mealCard: 0, online: 250, okcMealCard: null })), ["mealCard", "okcMealCard"]);
  assert.deepEqual(gizliOdemeler(kural, tutarliOdemeler(null, undefined, { mealCard: "1.250,5", online: "0", okcMealCard: "" })), ["online", "okcMealCard"]);
  for (const v of [null, undefined, "", " ", "0", "0,00", 0]) assert.equal(tutarYazili(v), false, String(v));
  // Okunamayan metin de yazılıdır: gizlenirse hatası görünmezdi
  for (const v of ["5", "abc", -3]) assert.equal(tutarYazili(v), true, String(v));
});

test("katlı bölümün özeti yalnız çizilen alanları sayar; Türkiye'nin iki metni bugünkü gibi", () => {
  assert.equal(zKatiOzeti([], false), "yemek kartı, online, indirim, fiş sayısı");
  assert.equal(zKatiOzeti([], true), "yemek kartı, online, mobil para, indirim, fiş sayısı");
  assert.equal(zKatiOzeti(["mealCard", "online", "okcMealCard"], true), "mobil para, indirim, fiş sayısı");
  assert.equal(zKatiOzeti(["mealCard", "okcMealCard"], false), "online, indirim, fiş sayısı");
});

// ---------------------------------------------------------------- Formun kendisi (HTML)

let CashForm: ComponentType<Record<string, unknown>>;
let kart: typeof import("../src/app/panel/kasa/closed-ahead");
let gunler: typeof import("../src/app/panel/kasa/late-report");
let bildirim: typeof import("../src/app/panel/kasa/closed-requests");
let cubuk: typeof import("../src/app/panel/kasa/closed-day");

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/navigation", { useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/panel/kasa", useSearchParams: () => new URLSearchParams() });
  CashForm = (await import("../src/app/panel/kasa/cash-form")).CashForm as unknown as typeof CashForm;
  kart = await import("../src/app/panel/kasa/closed-ahead");
  gunler = await import("../src/app/panel/kasa/late-report");
  bildirim = await import("../src/app/panel/kasa/closed-requests");
  cubuk = await import("../src/app/panel/kasa/closed-day");
});

const RAPOR: CashReportFields = {
  date: "2026-12-20",
  zNo: null,
  receipts: null,
  zTotal: 1_000,
  cash: 600,
  card: 400,
  mealCard: 0,
  online: 0,
  other: 0,
  openingCash: 100,
  cashIn: 0,
  cashOut: 0,
  cashOutNote: null,
  countedCash: 700,
  handedOver: 0,
  bankPos: null,
  offRevenue: null,
  discounts: null,
  note: null,
};
const form = (o: Record<string, unknown> = {}) =>
  plain(
    renderToStaticMarkup(
      createElement(CashForm, {
        date: "2026-12-20",
        report: null,
        carry: null,
        whatsapp: null,
        recipients: 0,
        canEdit: true,
        photoUi: { storage: false, reading: "off", admin: true, me: "Örnek" },
        saved: null,
        cashOuts: [],
        ...o,
      }),
    ),
  );

test("form: kural verilmeyen form Türkiye'ninkiyle aynı; yurt dışı mağazasında yemek kartı, online ve platform adı yok", () => {
  const tr = form();
  assert.equal(form({ odemeler: odemeAlanlari(TUZLA) }), tr);
  assert.equal(form({ odemeler: odemeAlanlari(MARINA) }), tr);
  assert.match(tr, />Yemek kartı</);
  assert.match(tr, /Online \(Yemeksepeti, Getir…\)/);
  assert.match(tr, /yemek kartı, online, indirim, fiş sayısı/);
  assert.match(tr, /KDV, fiş sayısı, yemek kartı, banka gün sonu \(isteğe bağlı\)/);
  const ke = form({ odemeler: odemeAlanlari(NAIROBI), mobilPara: true });
  assert.doesNotMatch(ke, /yemek kartı|Yemeksepeti|Getir…|Online/i);
  assert.match(ke, /mobil para, indirim, fiş sayısı/);
  assert.match(ke, /KDV, fiş sayısı, banka gün sonu \(isteğe bağlı\)/);
  const kanalli = form({ odemeler: odemeAlanlari({ ...NAIROBI, features: ["pazaryeri"] }) });
  assert.match(kanalli, />Online</);
  assert.doesNotMatch(kanalli, /Yemeksepeti|yemek kartı/i);
});

test("form: gizli alanın kayıtlı tutarı görünür kalır; öteki gizli alan yine çizilmez", () => {
  const ke = form({ odemeler: odemeAlanlari(NAIROBI), mode: "review", initial: { ...RAPOR, mealCard: 350 } });
  assert.match(ke, />Yemek kartı<(?:(?!<label)[\s\S])*value="350"/);
  assert.doesNotMatch(ke, /Online|Yemeksepeti/);
  const online = form({ odemeler: odemeAlanlari(NAIROBI), mode: "review", initial: { ...RAPOR, online: 75 } });
  assert.match(online, />Online<(?:(?!<label)[\s\S])*value="75"/);
  assert.doesNotMatch(online, /yemek kartı/i);
});

test("form kaynağı: alan çizilmese de değeri gönderilir; bir kez çizilen alan silinirken kaybolmaz; sayfa ve geç rapor kuralı verir", () => {
  const src = readFileSync(join(__dirname, "../src/app/panel/kasa/cash-form.tsx"), "utf8");
  // Gönderilen tutarlar formun değerlerinden: gizlilik yalnız çizimi etkiler
  assert.doesNotMatch(src.slice(src.indexOf("function readValues"), src.indexOf("export function CashForm")), /odemeler|gizli/);
  assert.match(src, /tutarliOdemeler\(report, initial, values\)/);
  assert.match(src, /gizliOdemeler\(odemeler, \[\.\.\.acilanOdemeler, \.\.\.tutarli\]\)/);
  const page = readFileSync(join(__dirname, "../src/app/panel/kasa/page.tsx"), "utf8");
  assert.equal(page.match(/odemeler=\{view\.odemeler\}/g)?.length, 2, "form ve geç rapor");
  assert.match(page, /odemeler: own \? odemeAlanlari\(own\) : undefined,/);
});

// ---------------------------------------------------------------- İş türünün sözcüğü

test("sözcük: kafede metin aynen; mağazada kafe ve ekleri mağaza olur, başka kelimeye dokunulmaz", () => {
  const m = (t: string) => isYeriMetni(t, "perakende");
  assert.equal(m("Kafenin kapalı olacağı günler"), "Mağazanın kapalı olacağı günler");
  assert.equal(m("Kafe açıktıysa raporu girin"), "Mağaza açıktıysa raporu girin");
  assert.equal(m("o günü açıp Kafe kapalıydı'ya basın"), "o günü açıp Mağaza kapalıydı'ya basın");
  assert.equal(m("kafede, kafeden, kafeyi, kafeye, kafenin"), "mağazada, mağazadan, mağazayı, mağazaya, mağazanın");
  assert.equal(m("kafein, kafeterya, nakafe"), "kafein, kafeterya, nakafe");
  for (const tur of ["kafe", null, undefined, "bilinmeyen"]) assert.equal(isYeriMetni("Kafenin günü, kafe", tur), "Kafenin günü, kafe", String(tur));
  for (const t of [CLOSED_TEXT.refusal, CLOSED_AHEAD_TEXT.notFuture, CLOSED_TEXT.onlyYesterday, closedDialogText("2026-12-20")]) assert.doesNotMatch(m(t), /kafe/i);
});

test("ekran: kapalı gün kartları mağazada 'mağaza', kafede bugünkü metin; kişinin notu değişmez", () => {
  const ahead = (isTuru?: string) =>
    renderToStaticMarkup(
      createElement(kart.ClosedAheadCard, {
        anchor: "kapali-gunler",
        till: { id: "x", name: null },
        rows: [
          { id: 1, title: "Kafe kapalı", dateFrom: "2026-12-30", dateTo: "2026-12-30", branchId: "x", ahead: true, ended: false },
          { id: 2, title: "Yan kafe tadilatta", dateFrom: "2026-12-31", dateTo: "2026-12-31", branchId: "x", ahead: true, ended: false },
        ] as never,
        minDate: "2026-12-23",
        maxDate: "2027-12-22",
        maxSpan: 14,
        canDeleteShared: true,
        isTuru,
      }),
    );
  assert.match(ahead("perakende"), /Mağazanın kapalı olacağı günler/);
  assert.match(ahead("perakende"), />Mağaza kapalı</);
  assert.match(ahead("perakende"), />Yan kafe tadilatta</);
  assert.equal(ahead("kafe"), ahead());
  assert.match(ahead(), /Kafenin kapalı olacağı günler: eksik rapor ve kontrol listesi uyarılarına girmez\./);

  const late = (isTuru?: string) => renderToStaticMarkup(createElement(gunler.LateDaysCard, { days: [{ date: "2026-12-18", state: "missing" }], storage: true, isTuru }));
  assert.match(late(), /Kafe açıktıysa Z raporunun fotoğrafıyla girin/);
  assert.match(late("perakende"), /Mağaza açıktıysa Z raporunun fotoğrafıyla girin/);
  assert.equal(late("kafe"), late());

  const mine = (isTuru?: string) => renderToStaticMarkup(createElement(bildirim.ClosedRequestsCard, { closed: [], isTuru }));
  assert.match(plain(mine()), /Dün kafe kapalıysa yukarıdan Dün&#x27;ü açıp Kafe kapalıydı&#x27;ya basın\./);
  assert.doesNotMatch(mine("perakende"), /kafe/i);

  const bar = (isTuru?: string) => renderToStaticMarkup(createElement(cubuk.ClosedDayBar, { role: "admin", date: "2026-12-20", till: { id: "x", name: null }, marked: false, warnings: [], isTuru }));
  assert.match(bar(), /Bu gün kafe kapalı mıydı\?/);
  assert.match(bar("perakende"), /Bu gün mağaza kapalı mıydı\?[\s\S]*Mağaza kapalıydı/);
  assert.doesNotMatch(bar("perakende"), /kafe/i);
});

test("Bugün: dünkü eksik raporun satırı mağazada 'mağaza' der; kafede bugünkü metin", () => {
  const facts = (isTuru?: string): DayFacts =>
    ({ role: "staff", now: new Date("2026-12-22T12:00:00+03:00"), cash: { today: null, yesterday: null, firstDate: "2026-12-01", ...(isTuru ? { isTuru } : {}) }, stock: null }) as DayFacts;
  const satir = (isTuru?: string) => dayTasks(facts(isTuru), ANA_PARA_BICIMI).find((t) => t.key === "kasa-dun")?.detail ?? "";
  assert.match(satir(), /Kafe açıktıysa bugün girin; kapalıysa raporun sayfasında “Kafe kapalıydı” deyin\./);
  assert.match(satir("perakende"), /Mağaza açıktıysa bugün girin; kapalıysa raporun sayfasında “Mağaza kapalıydı” deyin\./);
});
