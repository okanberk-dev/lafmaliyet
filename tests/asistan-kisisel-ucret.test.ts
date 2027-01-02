// Asistanın (ElevenLabs ajanı) sesli kanalının DAR ilk sürümü (src/lib/kisisel-ucret.ts, src/server/asistan-ses/bicim.ts;
// docs/ASISTAN-SES.md › Kişisel ücret). Sahibin kararı (EL1 planı §12 karar 3, 4 ve 6; plan §3.6): kişi başı ücret verisi
// ElevenLabs'e ve LLM'ine gitmez; ödeme ve tedarikçi ayrıntısı Claude Panel asistanında ve ekranda kalır. Önceki dört
// turun ve bu turun bütün sızıntı örnekleri bu kanalda görünmez: Bugün'ün Ödemeler satırı yalnız sayı, kasa raporu notu,
// kapalı gün ret notu, kontrol listesi sorun metni ve kasadan çıkanların açıklaması ve tutarı yok; ortak süzgeç her araçta
// serbest metin alanlarını ve kasa çıkışı tutarlarını düşürür (araç istisnaları kilitli). Aynı girdiler Claude bağlantısı
// (MCP) ve panel asistanı yolunda main'deki gibi aynen. Saf; veritabanı ve ağ yok.
// Çalıştırma: npx tsx --test tests/asistan-kisisel-ucret.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { acikIsler, daySummary, dayTasks, splitTasks, type CashLite, type DayFacts, type DayTask } from "../src/app/panel/bugun/logic";
import { posZSchema } from "../src/lib/asilpos/day";
import { DEFAULT_BRANCHES, type BranchRow } from "../src/lib/branches";
import { paymentBellRows } from "../src/lib/bell-payments";
import { createModel, isPartTime } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import type { ChecklistLite, IssueLite } from "../src/lib/checklists";
import { KASA_CIKIS_OZETI, SES_DAR_CIKTI, SES_KASA_SAYIMI, sesAyOzeti, sesBekleyenIsler, sesGunOlgulari, sesGunSonu, sesOdemeSatiri, sesYilOzeti, YIL_OZETI_NOTU, ZIL_YOK } from "../src/lib/kisisel-ucret";
import { kisiTutarsizOlgular, kisiTutarsizSatir, kisiTutarsizZil, zilHatirlaticisi } from "../src/lib/kisiye-bagli-tutar";
import { cashReportSummary } from "../src/lib/mcp/answers/cash";
import { monthSummary, yearSummary } from "../src/lib/mcp/answers/month";
import { daysBetween, type ReminderKind, type UpcomingItem, type UpcomingStatus } from "../src/lib/reminders";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { readTools, type DayEndRead, type ReadToolDeps, type TaskRead } from "../src/server/ai/assistant/read-tools";
import { BAGLAMLI_SERBEST_METIN, KASA_CIKIS_ALANLARI, notParcasiz, SERBEST_METIN_ALANLARI, SES_METIN_ISTISNALARI, sesteDuserMi, sesVerisi } from "../src/server/asistan-ses/bicim";
import { SES_ARAC_ADLARI } from "../src/server/asistan-ses/matris";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const TODAY = "2026-10-22";
const NOON = new Date("2026-10-22T14:00:00+03:00");
const ctx = { base: "https://panel.ornek.test" };

// ---------------------------------------------------------------- Sızıntı örnekleri

let nextId = 1;
function kalem(title: string, kind: ReminderKind = "odeme", amount: number | null = 10_000, status: UpcomingStatus = "today", over: Partial<UpcomingItem> = {}): UpcomingItem {
  const dueDate = status === "overdue" ? "2026-10-20" : TODAY;
  return {
    ref: `reminder:${nextId}`,
    source: "reminder",
    sourceId: nextId++,
    kind,
    title,
    detail: null,
    amount,
    dueDate,
    daysLeft: daysBetween(TODAY, dueDate),
    status,
    remindDaysBefore: 3,
    repeat: "none",
    ...over,
  };
}

/** Önceki dört doğrulamanın sızıntı örnekleri (hatırlatıcı, fatura ve borç): Bugün'ün Ödemeler satırında adsız ve tutarsız */
const ODEMELER: UpcomingItem[] = [
  kalem("Ahmet maaş + SGK", "odeme", 41_234),
  kalem("Zeynep haftalık ücret", "odeme", 7_321),
  kalem("Part-time yevmiye Ali", "odeme", 1_987),
  kalem("Ayşe ikramiye", "odeme", 5_432, "overdue"),
  kalem("Ali prim", "diger", 2_468),
  kalem("Mehmet'e 3.000 ₺", "odeme", 3_000),
  kalem("Barista", "maas", 28_001),
  kalem("Kasiyer", "maas", 26_543, "overdue"),
  kalem("Garson haftalığı", "odeme", 6_789),
  kalem("Kıdem ödemesi (Ayşe)", "odeme", 54_321),
  kalem("SGK 12.345 ₺ Kasım", "vergi", 12_345),
  kalem("Telefon avansı Ali", "odeme", 2_229),
  kalem("Kiraz Demir", "odeme", 7_772),
  kalem("Ayşe telefon parası", "odeme", 7_776),
  kalem("Elektrik Mehmet Kaya", "fatura", 7_783),
  kalem("Elektrik", "fatura", 7_788, "today", { detail: "Selin Ak'ın evi" }),
  kalem("Telefon Ali Yıldız · Marina", "fatura", 7_789),
  kalem("Süt Çiftliği", "odeme", 4_321, "today", { source: "cari", detail: "Faturasız alım · Kasım maaşı", supplierId: 7 }),
  kalem("Ali Yıldız", "fatura", 17_171, "today", { source: "invoice", detail: "Fatura 12", supplierId: 901 }),
  kalem("Avansas", "fatura", 1_111, "today", { source: "invoice", detail: "Fatura 13", supplierId: 902 }),
  kalem("Kira", "kira", 20_000),
];
const BUGUN_SAYISI = ODEMELER.filter((i) => i.status === "today").length;
const GECIKEN_SAYISI = ODEMELER.filter((i) => i.status === "overdue").length;

/** Bu turun örnekleri: kasa raporu notu, kasa çıkışı, kapalı gün ret notu, kontrol listesi sorunu */
const KASA_NOTU = "Mehmet Kaya'ya 2.500 TL avans verildi";
const RET_NOTU = "Selin Ak'a 1.500 TL avans kasadan";
const SORUN_METNI = "Bar buzdolabı: Kiraz Demir'e 900 ₺ avans";
const SORUN_NOTU = "Ali Yıldız haftalık 7.000";
const KASA_CIKIS = "Ali Yıldız avans 2.222,00 ₺";

const ADLAR =
  /Ahmet|Zeynep|yevmiye|Ayşe|Ali prim|Mehmet|Barista|Kasiyer|Garson|Kıdem|SGK|Telefon avansı|Kiraz Demir|Elektrik Mehmet|Selin|Ali Yıldız|Süt Çiftliği|Avansas|Kira\b|avans|maaş|Kasım/;
const TUTARLAR = /41[.]?234|7[.]?321|1[.]?987|5[.]?432|2[.]?468|3[.]?000|28[.]?001|26[.]?543|6[.]?789|54[.]?321|12[.]?345|2[.]?229|77[.]?7[0-9]|77[.]?8[0-9]|4[.]?321|17[.]?171|1[.]?111|20[.]?000|2[.]?500|1[.]?500|2[.]?222|7[.]?000|900/;

const report = (date: string, o: Partial<CashLite> = {}): CashLite => ({ date, cashDiff: 0, zTotal: 12_400, cash: 3_100, card: 9_300, submittedByName: "Efe", revision: 1, note: null, ...o });
const issue = (text: string, open = true, note: string | null = SORUN_NOTU): IssueLite => ({ answerId: 42, itemId: 7, label: "Bar buzdolabı", text, note, by: "Efe", at: "2026-10-22T08:45:00+03:00", open, versions: 1, kind: "issue" });
function liste(issues: IssueLite[]): ChecklistLite {
  return {
    templateId: 1,
    name: "Açılış",
    opensAt: "08:00",
    dueAt: "11:00",
    required: 11,
    photos: 0,
    staffAllowed: true,
    run: { required: 11, done: 11, complete: true, photosLeft: 0, photos: 0, missing: [], issues, contributors: ["Efe"], firstAt: null, lastAt: null, completedAt: "2026-10-22T09:42:00+03:00" },
  } as ChecklistLite;
}

/** Yöneticinin günü: bütün sızıntılar bir arada ("Tümü"de iki kasa, dünün raporlarında not, kapalı gün reddedildi) */
function gun(o: Partial<DayFacts> = {}): DayFacts {
  return {
    role: "admin",
    now: NOON,
    cash: {
      today: null,
      yesterday: report("2026-10-21", { note: KASA_NOTU, cashDiff: -50 }),
      firstDate: "2026-10-01",
    },
    stock: { month: "2026-10", counted: 0, total: 40, prevMonth: "2026-09", prevHasData: true, prevCounted: 40, prevTotal: 40 },
    system: [],
    payments: ODEMELER,
    invoices: { review: 0, cashOuts: { count: 1, summary: KASA_CIKIS } },
    checklists: { day: TODAY, lists: [liste([issue(SORUN_METNI)])] },
    checklistsYesterday: { day: "2026-10-21", lists: [liste([issue(SORUN_METNI), issue("Bar buzdolabı: giderildi, Mehmet Kaya 500 ₺", false)])] },
    ...o,
  };
}

const taskRead = (t: DayTask): TaskRead => ({ title: t.title, status: t.status, ...(t.badge ? { badge: t.badge } : {}), detail: t.detail, href: t.href });

/** src/server/assistant-reads/index.ts › todayFor'un aynısı (kaynak bekçisi aşağıda); şube Türk lirasıyla, tipi seçilmemiş */
function bugun(f: DayFacts, ses: boolean, kisiye: ReadonlySet<number> = new Set()) {
  const facts = ses ? sesGunOlgulari(f) : kisiTutarsizOlgular(f, kisiye);
  const para = ANA_PARA_BICIMI;
  const [tip, birim] = [null, para.birim];
  const tasks = acikIsler(
    dayTasks(facts, para).map((t) => (ses ? sesOdemeSatiri(t, facts.payments) : kisiTutarsizSatir(t, f.payments, kisiye))),
    tip,
    birim,
  );
  const split = splitTasks(tasks);
  const summary = daySummary(tasks, 0);
  return { headline: summary.headline, next: split.next ? taskRead(split.next) : null, now: split.now.map(taskRead), later: split.later.map(taskRead), done: split.done.map(taskRead), cafe: [], reminders: 0 };
}

const cagrilmaz = () => {
  throw new Error("okuyucu çağrılmamalı");
};
/** Panel asistanının okuma aracı (bugun_ozeti) verilen Bugün okumasıyla; ses kanalında yanıt biçimleyiciden geçer */
async function bugunOzeti(f: DayFacts, ses: boolean, kisiye?: ReadonlySet<number>) {
  // Para kapısı (P6): bu sınamanın şubeleri Türk lirasıyla çalışır
  const deps = new Proxy({ today: async () => bugun(f, ses, kisiye), kapali: async () => null }, { get: (t, k) => (k in t ? t[k as "today"] : cagrilmaz) }) as unknown as ReadToolDeps;
  const tool = readTools(deps).find((t) => t.name === "bugun_ozeti")!;
  const out = await tool.run({} as never, { ...ctx, now: NOON, ...(ses ? { sesKanali: true as const } : {}) });
  return ses ? sesVerisi(JSON.parse(JSON.stringify(out)), ANA_PARA_BICIMI, "bugun_ozeti") : out;
}

// ---------------------------------------------------------------- Bugün

test("bugun_ozeti (ses): Ödemeler satırı yalnız sayı; kasa notu, ret notu, liste sorunu ve kasa çıkışı yok; bütün sızıntılar görünmez", async () => {
  const facts = [
    gun(),
    // "Tümü"de iki kasa: şubelerin raporlarında not
    gun({
      cash: {
        today: null,
        yesterday: null,
        firstDate: "2026-10-01",
        tills: [
          { id: "dogu", name: "Doğu", today: null, yesterday: report("2026-10-21", { note: KASA_NOTU, cashDiff: -50 }), firstDate: "2026-10-01" },
          { id: "bati", name: "Batı", today: report(TODAY, { note: KASA_NOTU }), yesterday: null, firstDate: "2026-10-01", closed: { state: "rejected", by: "Efe", requestId: 3, note: RET_NOTU } },
        ],
      },
    }),
    // Kapalı gün bildirimi reddedildi, ret notunda avans
    gun({ cash: { today: null, yesterday: null, firstDate: "2026-10-01" }, closed: { yesterday: { state: "rejected", by: "Efe", requestId: 3, note: RET_NOTU } } }),
  ];
  for (const [n, f] of facts.entries()) {
    const ses = await bugunOzeti(f, true);
    const text = JSON.stringify(ses);
    assert.doesNotMatch(text, ADLAR, `${n}: ad`);
    assert.doesNotMatch(text, TUTARLAR, `${n}: tutar`);
    assert.doesNotMatch(text, /Not:|avans|₺ ve/i, `${n}: not`);
    // Ödemeler satırı: sayı ve panel
    const o = ses as { siradakiIs: { is: string; ayrinti: string } | null; simdi: { is: string; ayrinti: string }[] };
    const odeme = [o.siradakiIs, ...o.simdi].find((t) => t?.is === "Ödemeler")!;
    assert.equal(odeme.ayrinti, `Bugün ${BUGUN_SAYISI} ödeme var, ${GECIKEN_SAYISI} ödeme gecikti; ayrıntı panelde.`);
  }
  // Kasa çıkışı özeti yerine "ayrıntı panelde"; kontrol listesinde maddenin adı ve sorun sayısı kalır
  const ses = JSON.stringify(await bugunOzeti(facts[0], true));
  assert.ok(ses.includes(`1 kasadan faturalı alım Faturalar'da yok (${KASA_CIKIS_OZETI})`), ses);
  assert.match(ses, /Bar buzdolabı: sorun bildirildi/);
  assert.match(ses, /Efe · Z 12\.400/, "kasa satırı notsuz kalır");
});

test("bugun_ozeti: panel asistanında kişiye bağlı hatırlatıcının tutarı satırda ve toplamında yok, satır bunu söyler; geri kalanı aynen", async () => {
  const kisiye = new Set(ODEMELER.filter((i) => i.source === "reminder" && /maaş|Barista|Kasiyer|avansı/.test(i.title)).map((i) => i.sourceId));
  const satir = async (f: DayFacts, k?: ReadonlySet<number>) => {
    const o = (await bugunOzeti(f, false, k)) as { siradakiIs: { is: string; ayrinti: string } | null; simdi: { is: string; ayrinti: string }[]; tamamlanan: string[] };
    return [o.siradakiIs, ...o.simdi].find((t) => t?.is === "Ödemeler")?.ayrinti.replace(/\u00a0/g, " ");
  };
  const f = gun();
  const once = JSON.stringify(f);
  // Geciken: Ayşe ikramiye 5.432 ve Kasiyer 26.543; bugünkülerin de kişiye bağlı olanı düşer
  const bugunku = ODEMELER.filter((i) => i.status === "today" && !(i.source === "reminder" && kisiye.has(i.sourceId))).reduce((a, i) => a + i.amount!, 0);
  const dusen = ODEMELER.filter((i) => i.source === "reminder" && kisiye.has(i.sourceId)).length;
  assert.equal(
    await satir(f, kisiye),
    `2 ödeme gecikti (5.432 ₺). Ödendiyse işaretleyin. Bugün: ${BUGUN_SAYISI} ödeme (${bugunku.toLocaleString("tr-TR")} ₺). Toplama ${dusen} ödemenin tutarı girmedi (kişiye bağlı; panelde).`,
  );
  assert.equal(JSON.stringify(f), once, "ekranın olguları değişmez");
  // Kişiye bağlısı yoksa satır ekrandakinin aynısı
  assert.equal(await satir(f, new Set()), await satir(f));
  assert.match((await satir(f))!, /^2 ödeme gecikti \(31\.975 ₺\)/);
  // Aynı kimlikli fatura hatırlatıcı değildir; yalnız bugünkü, hepsi kişiye bağlı: toplam yazılmaz
  const tek = gun({ payments: [kalem("Barista", "maas", 28_001)] });
  assert.equal(await satir(tek, new Set([tek.payments![0].sourceId])), "1 ödeme bugün: Barista. Tutarı kişiye bağlı; yalnız panelde.");
  const fatura = gun({ payments: [kalem("Elektrik", "fatura", 900, "today", { source: "invoice" })] });
  assert.match((await satir(fatura, new Set([fatura.payments![0].sourceId])))!, /^1 ödeme bugün \(900 ₺\): Elektrik\.?$/);
});

test("bekleyen_isler: zilin ödeme satırında kişiye bağlı hatırlatıcının tutarı yerine panelde", () => {
  const sat = (i: UpcomingItem) => paymentBellRows([i], ANA_PARA_BICIMI)[0];
  const maas = kalem("Ayşe · prim", "maas", 5_000);
  assert.equal(zilHatirlaticisi(sat(maas).id), maas.sourceId);
  assert.equal(zilHatirlaticisi(sat({ ...maas, ref: `${maas.ref}@2026-11-28`, dueDate: "2026-11-28", status: "soon" }).id), maas.sourceId);
  for (const i of [kalem("Elektrik", "fatura", 1, "today", { source: "invoice", ref: "invoice:12" }), kalem("Süt", "odeme", 1, "today", { source: "cari", ref: "cari:7" })]) assert.equal(zilHatirlaticisi(sat(i).id), null);
  assert.equal(zilHatirlaticisi("odeme-diger-reminder:4-2026-11-28"), null);
  const notlu = sat({ ...maas, detail: "5.000 elden" });
  assert.match(notlu.body, / · 5\.000 elden/);
  const govde = notlu.body.replace(" · 5.000 elden", "");
  assert.deepEqual(kisiTutarsizZil({ title: notlu.title, body: notlu.body }, { title: "Ayşe · prim", amount: 5_000, note: "5.000 elden" }), { title: "Ayşe · prim · tutarı panelde", body: govde });
  // Tutarı hiç yazılmamış: başlık aynen
  assert.deepEqual(kisiTutarsizZil({ title: "Ayşe · prim", body: govde }, { title: "Ayşe · prim", amount: null, note: null }), { title: "Ayşe · prim", body: govde });
});

test("bugun_ozeti: Claude bağlantısı ve panel asistanı yolunda (ses yok) Ödemeler, kasa notu ve kasa çıkışı main'deki gibi aynen", async () => {
  const text = JSON.stringify(await bugunOzeti(gun(), false));
  assert.ok(text.includes(`Not: ${KASA_NOTU}`), "kasa notu aynen");
  assert.ok(text.includes(KASA_CIKIS), "kasa çıkışı özeti aynen");
  assert.ok(text.includes(SORUN_METNI), "liste sorunu aynen");
  assert.match(text, /ödeme gecikti \(/, "ödeme tutarı aynen");
  // Olgular: ses dışı yol hiç değişmez; ses yolunda yalnız notlar ve metinler
  const f = gun();
  const s = sesGunOlgulari(f);
  assert.equal(f.cash!.yesterday!.note, KASA_NOTU, "girdi değişmez");
  assert.equal(s.cash!.yesterday!.note, null);
  assert.equal(s.payments, f.payments, "ödeme kalemleri olguda aynen (satır sayıyla yazılır)");
  assert.deepEqual(
    s.checklists!.lists[0].run!.issues.map((x) => [x.text, x.note]),
    [["Bar buzdolabı: sorun bildirildi", null]],
  );
  assert.deepEqual(
    s.checklistsYesterday!.lists[0].run!.issues.map((x) => x.text),
    ["Bar buzdolabı: sorun bildirildi", "Bar buzdolabı: giderildi"],
  );
  // Ödemeler satırı: liste okunamadıysa ve başka satırda aynen; yalnız gecikmede de sayı
  const t: DayTask = { key: "odeme", title: "Ödemeler", status: "later", badge: "Okunamadı", detail: "Ödeme listesi şu an okunamadı.", href: "/panel/hatirlaticilar", action: "Ödemeler" };
  assert.equal(sesOdemeSatiri(t, null), t);
  assert.equal(sesOdemeSatiri({ ...t, key: "fatura" }, ODEMELER).detail, t.detail);
  assert.equal(sesOdemeSatiri(t, []).detail, "Bugün 0 ödeme var; ayrıntı panelde.");
  assert.equal(sesOdemeSatiri(t, [{ status: "overdue" }, { status: "soon" }]).detail, "Bugün 0 ödeme var, 1 ödeme gecikti; ayrıntı panelde.");
});

// ---------------------------------------------------------------- Ortak süzgeç

/** Her aracın örnek çıktısı: adlar, serbest metin alanları, kasa çıkışı ve "Not:" parçası */
const ORNEK = {
  urun: "Latte",
  hammadde: "Süt",
  kategori: "Kahve",
  sube: "Doğu",
  tedarikci: "Avansas",
  ad: "Kaya Un Değirmeni",
  kisi: "Efe",
  not: "Bu gün için planlı çalışan yok.",
  ayrinti: "Efe · Z 12.400 ₺ · Not: Mehmet Kaya'ya 2.500 TL avans",
  kasaSayimi: { acilis: 500, acilisFarki: 0, nakitSatis: 3_100, girenNakit: 0, harcama: 2_222, teslim: 1_000, olmasiGerekenNakit: 378, sayilanNakit: 378, kasaFarki: 0, durum: "tuttu" },
  toplam: { zToplam: 12_400, gunIcindeGiren: 0, gunIcindeCikan: 2_222, teslimEdilen: 1_000 },
  basliklar: [{ baslik: "Onaylar", satirlar: [] }],
  hatirlaticilarim: [{ baslik: "Mehmet'e 3.000 ₺ avans", gun: TODAY, saat: "10:30" }],
  ic: [{ urun: "Mocha", harcama: 2_222 }],
};

test("ortak süzgeç: her araçta serbest metin alanları ve kasa çıkışı düşer; ürün, hammadde, kategori, şube, tedarikçi adları kalır", () => {
  for (const arac of SES_ARAC_ADLARI) {
    const v = sesVerisi(ORNEK, ANA_PARA_BICIMI, arac) as Record<string, unknown> & typeof ORNEK;
    const text = JSON.stringify(v);
    for (const k of ["urun", "hammadde", "kategori", "sube", "tedarikci", "ad", "kisi"] as const) assert.equal(v[k], ORNEK[k], `${arac} ${k}`);
    assert.equal(v.ic[0].urun, "Mocha", arac);
    // İç nesnede de kasa çıkışı düşer
    assert.deepEqual(Object.keys(v.ic[0]), ["urun"], `${arac} iç nesne`);
    assert.equal(v.ayrinti, "Efe · Z 12.400 ₺", `${arac}: ayrıntıdaki not`);
    // Kasa sayımından yalnız kasa farkı ve durumu (açılış zinciri de düşer); toplamda yalnız Z
    assert.deepEqual(Object.keys(v.kasaSayimi).sort(), ["durum", "kasaFarki", "kasaFarkiOkunur"], arac);
    assert.deepEqual(Object.keys(v.toplam).sort(), ["zToplam", "zToplamOkunur"], arac);
    // Hatırlatıcının başlığı düşer (sayı ve saat kalır); zilin başlığı kalır
    assert.deepEqual(v.hatirlaticilarim, [{ gun: TODAY, saat: "10:30" }], arac);
    assert.deepEqual(v.basliklar, [{ baslik: "Onaylar", satirlar: [] }], arac);
    assert.doesNotMatch(text, /2222|2\.222|378|500|1000|avans|Selin|Ali Yıldız|Mehmet/, arac);
    // `not`: yalnız istisnası olan araçta kalır (panelin kendi metni); öteki araçlarda düşer
    const istisna = SES_METIN_ISTISNALARI[arac]?.includes("not") ?? false;
    assert.equal(v.not, istisna ? ORNEK.not : undefined, `${arac} not`);
    assert.equal(sesteDuserMi("not", arac), !istisna, `${arac} not istisnası`);
  }
  // İstisna listesi kilitli: yalnız panelin kendi notunu üreten araçlar, yalnız `not`
  assert.deepEqual(SES_METIN_ISTISNALARI, {
    gun_sonu: ["not"],
    gunluk_satislar: ["not"],
    menu_durumu: ["not"],
    vardiya: ["not"],
    stok_tahmini: ["not"],
    ay_ozeti: ["not"],
    bekleyen_isler: ["not"],
  });
  for (const a of Object.keys(SES_METIN_ISTISNALARI)) assert.ok((SES_ARAC_ADLARI as readonly string[]).includes(a), a);
  for (const a of ["bugun_ozeti", "kasa_raporlari", "asilpos_durumu", "ara", "urun_karliligi", "zam_etkisi"]) assert.equal(a in SES_METIN_ISTISNALARI, false, a);
  // İstisnalı araçta panelin notu kalır
  assert.deepEqual(sesVerisi({ not: "Bu gün için planlı çalışan yok." }, ANA_PARA_BICIMI, "vardiya"), { not: "Bu gün için planlı çalışan yok." });
  assert.deepEqual(sesVerisi({ not: "Bu gün için planlı çalışan yok." }, ANA_PARA_BICIMI, "kasa_raporlari"), {});
  // Kasa çıkışı her araçta, istisnasız
  for (const k of KASA_CIKIS_ALANLARI) for (const arac of SES_ARAC_ADLARI) assert.equal(sesteDuserMi(k, arac), true, `${arac} ${k}`);
  for (const k of SERBEST_METIN_ALANLARI.filter((x) => x !== "not")) for (const arac of SES_ARAC_ADLARI) assert.equal(sesteDuserMi(k, arac), true, `${arac} ${k}`);
  // "Not:" parçası: büyük / küçük harf, ayraçlı ya da başta; "Notlar"daki sözcük değil
  assert.equal(notParcasiz("Z 12.400 ₺ · Not: avans"), "Z 12.400 ₺");
  assert.equal(notParcasiz("not: avans"), "");
  assert.equal(notParcasiz("Kasa tuttu"), "Kasa tuttu");
  assert.equal(notParcasiz("Bildirim notları panelde"), "Bildirim notları panelde");
  // Bağlamlı alan: yalnız hatırlatıcıların altında
  assert.equal(sesteDuserMi("baslik", "bekleyen_isler", "hatirlaticilarim"), true);
  assert.equal(sesteDuserMi("baslik", "bekleyen_isler", "basliklar"), false);
  assert.equal(sesteDuserMi("baslik", "bekleyen_isler"), false);
  assert.deepEqual(BAGLAMLI_SERBEST_METIN, { hatirlaticilarim: ["baslik"] });
});

test("ortak süzgeç: ölü alan adı yok; her ad panelin okuma araçlarının çıktısında geçer", () => {
  // Yalnız bu kanalın araçlarının kaynağı: ödemeler ve tedarikçi ayrıntısı (payments.ts, suppliers.ts) bu kanalda yok
  // (PANELDE_KALAN). Ay özeti bu kanalda dar (kisisel-ucret.ts › sesAyOzeti): month.ts'in tahmin notları gelmez
  const kaynak = [
    "src/server/ai/assistant/read-tools.ts",
    "src/lib/mcp/answers/cash.ts",
    "src/lib/mcp/answers/search.ts",
    "src/lib/mcp/answers/products.ts",
    "src/lib/mcp/answers/prices.ts",
    "src/lib/kisisel-ucret.ts",
  ]
    .map(read)
    .join("\n");
  const anahtarlar = new Set([...kaynak.matchAll(/(?<![\p{L}\w.])([A-Za-zçğıöşüÇĞİÖŞÜ]+)\??:\s/gu)].map((m) => m[1].toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  for (const k of [...SERBEST_METIN_ALANLARI, ...KASA_CIKIS_ALANLARI, ...Object.keys(BAGLAMLI_SERBEST_METIN), ...Object.values(BAGLAMLI_SERBEST_METIN).flat()]) assert.ok(anahtarlar.has(k), `ölü ad: ${k}`);
  // PEL-2: `notlar` ve `aciklama` çıktı (bu kanalın hiçbir aracı döndürmüyor: yalnız ödemeler, tedarikçi ayrıntısı, Paraşüt
  // bekleyenleri ve dar ay özetinin vermediği tahmin notları); gerçekten dönen hiçbir alan süzgeçten çıkmadı
  assert.deepEqual([...SERBEST_METIN_ALANLARI], ["not"]);
  assert.deepEqual([...KASA_CIKIS_ALANLARI].sort(), ["acilis", "acilisfarki", "girennakit", "gunicindecikan", "gunicindegiren", "harcama", "nakitsatis", "olmasigerekennakit", "sayilannakit", "teslim", "teslimedilen"]);
});

test("bekleyen_isler: hatırlatıcı başlığı sarmalayıcı olmadan da süzgeçte düşer (ikinci kilit)", async () => {
  const deps = { pending: async () => ({ notifications: [], reminders: [{ title: "Mehmet'e 3.000 ₺ avans", dueDate: TODAY, dueTime: "10:30" }] }), kapali: async () => null } as unknown as ReadToolDeps;
  const t = readTools(deps).find((x) => x.name === "bekleyen_isler")!;
  const ham = (await t.run({ limit: 20 } as never, { base: "", now: NOON, user: { id: 1, role: "admin" } } as never)) as Record<string, unknown>;
  assert.match(JSON.stringify(ham), /Mehmet'e 3\.000 ₺ avans/, "panel asistanında aynen");
  const v = sesVerisi(JSON.parse(JSON.stringify(ham)), ANA_PARA_BICIMI, "bekleyen_isler") as { hatirlaticilarim: Record<string, unknown>[] };
  assert.deepEqual(v.hatirlaticilarim, [{ gun: TODAY, saat: "10:30" }]);
  assert.doesNotMatch(JSON.stringify(v), /Mehmet|3\.000|avans/);
  // Sarmalayıcıyla: yalnız sayı ve saat, zil yok notu
  const dar = SES_DAR_CIKTI.bekleyen_isler(ham, NOON);
  assert.deepEqual(dar, { zil: [], hatirlaticilarim: { adet: 1, gecikmis: 0, bugun: 1, saatler: ["10:30"] }, not: ZIL_YOK });
});

test("kasa_raporlari: kasadan çıkan toplam (tek satırlı günde kişinin avansı) bu kanalda yok; MCP'de aynen", () => {
  const r = { date: "2026-11-02", zTotal: 12_400, cash: 3_100, card: 9_300, mealCard: 0, online: 0, other: 0, openingCash: 500, cashIn: 0, cashOut: 2_222, countedCash: 378, handedOver: 1_000, cashDiff: 0, revision: 1 };
  const mcp = cashReportSummary([r], { from: "2026-11-02", to: "2026-11-02", through: "2026-11-02", firstReport: "2026-11-01", before: null, base: ctx.base, para: ANA_PARA_BICIMI });
  assert.equal(mcp.toplam.gunIcindeCikan, 2_222, "MCP aynen");
  const ses = JSON.stringify(sesVerisi(JSON.parse(JSON.stringify(mcp)), ANA_PARA_BICIMI, "kasa_raporlari"));
  assert.doesNotMatch(ses, /2222|2\.222|gunIcindeCikan|gunIcindeGiren|teslimEdilen/);
  assert.match(ses, /"zToplam":12400/);
  assert.match(ses, /"kasaFarkiToplam":0/);
});

// ---------------------------------------------------------------- gun_sonu: açılış zinciri

/** Pazartesi 23 Kasım 2026 öğle: D = 21 Kasım, D+1 = 22 Kasım (ikisi de geçiş gününden sonra) */
const GS_NOW = new Date("2026-11-23T09:00:00Z");
const GS_D = "2026-11-21";
const GS_D1 = "2026-11-22";
const GS_BRANCHES: BranchRow[] = DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }));
const gsZ = (over: Record<string, unknown>) =>
  posZSchema.parse({ zNo: 41, receipts: 97, zTotal: 9_870, cash: 3_340, card: 6_530, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, cashIn: 0, ...over });
/**
 * D: açılış 1.150, nakit satış 3.340, kasadan tek çıkış (kişinin avansı) 2.765, teslim 1.000 → olması gereken ve sayılan
 * 725, fark 0. D+1: açılış 740, açılış farkı 15 (sayılan(D) = 740 − 15 = 725)
 */
const GS_GUNLER: Record<string, DayEndRead> = {
  [GS_D]: { receivedAt: "2026-11-21T22:40:00.000Z", revision: 1, z: gsZ({ openingCash: 1_150, cashOut: 2_765, handedOver: 1_000, expectedCash: 725, countedCash: 725, cashDiff: 0 }), payments: [], bankPos: null, auto: null },
  [GS_D1]: { receivedAt: "2026-11-22T22:40:00.000Z", revision: 1, z: gsZ({ zNo: 42, openingCash: 740, openingDiff: 15, cashOut: 0, handedOver: 0, expectedCash: 4_080, countedCash: 4_080, cashDiff: 0 }), payments: [], bankPos: null, auto: null },
};
const gsDeps = {
  branches: async () => ({ scope: "marina", rows: GS_BRANCHES }),
  switchDays: async () => ({ marina: "2026-11-20" }),
  dayEnd: async (d: string) => ({ end: GS_GUNLER[d] ?? null, ikram: null }),
  zTotals: async () => new Map<string, number>(),
} as unknown as ReadToolDeps;

/** Çok günlü okumadan D'nin kasadan çıkan tutarını geri hesaplamayı dener; alan yoksa null */
function harcamaTuret(out: unknown, d: string): number | null {
  const gunler = ((out as { gunSonlari?: unknown[] }).gunSonlari ?? []) as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  const bu = gunler.find((g) => g.gun === d)?.kasaSayimi;
  const ert = gunler.find((g) => g.gun > d)?.kasaSayimi;
  const nakit = bu?.nakitSatis ?? gunler.find((g) => g.gun === d)?.odemeler?.nakit;
  const sayilar = [bu?.acilis, nakit, bu?.girenNakit ?? 0, bu?.teslim, bu?.kasaFarki, ert?.acilis, ert?.acilisFarki ?? 0];
  if (sayilar.some((x) => typeof x !== "number")) return null;
  const [acilis, satis, giren, teslim, fark, ertAcilis, ertFark] = sayilar as number[];
  const sayilan = ertAcilis - ertFark;
  return Math.round((acilis + satis + giren - teslim - (sayilan - fark)) * 100) / 100;
}

test("gun_sonu (ses): çok günlü okumada kasadan çıkan tutar açılış zincirinden bulunamaz; kasa sayımı yalnız kasa farkı ve durumu", async () => {
  const t = readTools(gsDeps).find((x) => x.name === "gun_sonu")!;
  const ham = (await t.run({ baslangic: GS_D, bitis: GS_D1 } as never, { base: "", now: GS_NOW, user: { id: 1, role: "admin" } } as never)) as Record<string, unknown>;
  const mcp = JSON.parse(JSON.stringify(ham)) as Record<string, unknown>;
  // Panel asistanı yolu main'deki gibi: kasa sayımının bütün alanları, türetme çalışır
  const tamKasa = (mcp.gunSonlari as { kasaSayimi: Record<string, unknown> }[])[0].kasaSayimi;
  assert.deepEqual(Object.keys(tamKasa), ["acilis", "acilisFarki", "nakitSatis", "girenNakit", "harcama", "teslim", "olmasiGerekenNakit", "sayilanNakit", "kasaFarki", "durum"]);
  const sizinti = { ...mcp, gunSonlari: (mcp.gunSonlari as Record<string, unknown>[]).map((g) => ({ ...g, kasaSayimi: { ...(g.kasaSayimi as object), harcama: undefined, olmasiGerekenNakit: undefined, sayilanNakit: undefined } })) };
  assert.equal(harcamaTuret(sizinti, GS_D), 2_765, "harcama ve sayılan atılsa da açılış zinciri tutarı verir");

  // Asistan kanalı: dar çıktı + ortak süzgeç (uçtaki sıra)
  const ses = sesVerisi(JSON.parse(JSON.stringify(SES_DAR_CIKTI.gun_sonu(ham, GS_NOW))), ANA_PARA_BICIMI, "gun_sonu") as { gunSonlari: { gun: string; kasaSayimi: Record<string, unknown> }[] };
  assert.equal(harcamaTuret(ses, GS_D), null, "türetilemez");
  for (const g of ses.gunSonlari) assert.deepEqual(Object.keys(g.kasaSayimi).sort(), ["durum", "kasaFarki", "kasaFarkiOkunur"], g.gun);
  assert.equal(ses.gunSonlari[0].kasaSayimi.durum, "tuttu");
  const sayilarSes = sayilar(ses);
  for (const x of [2_765, 725, 1_150, 740, 1_000, 4_080]) assert.equal(sayilarSes.includes(x), false, `${x} yok`);
  assert.doesNotMatch(JSON.stringify(ses), /acilis|teslim|sayilan|olmasiGereken|harcama|girenNakit|nakitSatis|2\.765|725|1\.150/);
  // Z ve ödemeler aynen
  assert.deepEqual((ses.gunSonlari[0] as unknown as { odemeler: { nakit: number } }).odemeler.nakit, 3_340);

  // İkinci kilit: sarmalayıcı olmadan yalnız ortak süzgeç de zinciri keser
  const yalnizSuzgec = sesVerisi(mcp, ANA_PARA_BICIMI, "gun_sonu");
  assert.equal(harcamaTuret(yalnizSuzgec, GS_D), null, "süzgeç tek başına da");
  for (const g of (yalnizSuzgec as typeof ses).gunSonlari) assert.deepEqual(Object.keys(g.kasaSayimi).sort(), ["durum", "kasaFarki", "kasaFarkiOkunur"]);

  // Saf yardımcı: eski kasa satırı ve gelmeyen gün aynen, kasa sayımı alanları kilitli
  assert.deepEqual(SES_KASA_SAYIMI, ["kasaFarki", "durum"]);
  const eski = { sube: "Doğu", kasa: "Eski kasa", gunler: [GS_D], not: "x" };
  assert.deepEqual(sesGunSonu({ donem: GS_D, gunSonlari: [eski, { gun: GS_D, geldi: false }] }), { donem: GS_D, gunSonlari: [eski, { gun: GS_D, geldi: false }] });
});

// ---------------------------------------------------------------- ay_ozeti

const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };
const AY_ALANLARI = ["ay", "ayAdi", "durum", "ciroKdvHaric", "malMaliyeti", "malMaliyetiOraniYuzde", "toplamGider", "kar", "karMarjiYuzde", "not", "panelAdresi"];

/** Nesnenin bütün sayıları (iç içe) */
function sayilar(v: unknown, out: number[] = []): number[] {
  if (typeof v === "number") out.push(v);
  else if (Array.isArray(v)) for (const x of v) sayilar(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) sayilar(x, out);
  return out;
}

test("ay_ozeti: yalnız ciro, mal maliyeti, toplam gider, kâr ve marj; personel sayısından bağımsız kırılım yok; MCP aynen", () => {
  const tam = base.staff.filter((x) => !isPartTime(x));
  for (const staff of [[tam[0]], base.staff, []]) {
    const model = createModel({ ...base, staff });
    const mcp = monthSummary(model, "2026-09", ctx);
    const g = mcp.gerceklesen!;
    for (const k of ["personel", "kira", "genel", "faturalar", "komisyon"]) assert.ok(k in g, `MCP ${k} aynen`);
    assert.ok(mcp.hesap.some((h) => h.startsWith("Giderler = ")), "MCP hesap satırları aynen");
    const ses = sesAyOzeti(mcp);
    assert.deepEqual(Object.keys(ses).sort(), [...AY_ALANLARI].sort());
    assert.equal(ses.ciroKdvHaric, g.toplamCiroKdvHaric);
    assert.equal(ses.toplamGider, g.toplamGider);
    assert.equal(ses.kar, g.kar);
    assert.equal(ses.malMaliyetiOraniYuzde, Math.round((g.malMaliyeti / g.toplamCiroKdvHaric!) * 1000) / 10);
    const text = JSON.stringify(ses);
    assert.doesNotMatch(text, /personel|kira|genel|faturalar|komisyon|Giderler =|hesap/i);
    const gizliler = [g.personel, g.kira, g.genel, g.faturalar, g.komisyon].filter((x) => x > 0);
    for (const x of gizliler) assert.equal(sayilar(ses).some((y) => Math.abs(y - x) < 0.005), false, `${x} yok`);
  }
});

test("ay_ozeti süren ay: yalnız tek sayı ay sonu kâr tahmini (tahmin notları, kalan sabit gider ve tahmin edilen kalemler yok)", () => {
  const model = createModel(base);
  const mcp = monthSummary(model, "2026-10", { ...ctx, now: new Date("2026-10-20T12:00:00+03:00") });
  assert.equal(mcp.durum, "suruyor");
  const ses = sesAyOzeti(mcp);
  assert.ok("aySonuTahminiKar" in ses);
  assert.equal(ses.aySonuTahminiKar, mcp.tahmin?.aySonuKar?.orta ?? null);
  const text = JSON.stringify(ses);
  assert.doesNotMatch(text, /notlar|PERSONEL|Ayın kalan sabit gideri|Tahmin edilen kalemler|temkinli|iyimser|basaBas/);
  for (const n of mcp.tahmin?.notlar ?? []) assert.equal(text.includes(n), false, n);
  // Biten ayda tahmin alanı yok
  assert.equal("aySonuTahminiKar" in sesAyOzeti(monthSummary(model, "2026-09", ctx)), false);
});

test("ay_ozeti yıl kipi (ses): ay ay yalnız ciro, toplam gider ve kâr; hesap ve kaynak metinleri yok; MCP aynen", () => {
  const model = createModel(base);
  const mcp = yearSummary(model, 2026, ctx);
  assert.ok(mcp.hesap.length > 0 && mcp.kaynak.length > 0, "MCP hesap ve kaynak aynen");
  const ses = sesYilOzeti(mcp);
  assert.deepEqual(Object.keys(ses).sort(), ["aylar", "not", "panelAdresi", "toplam", "yil"]);
  assert.equal(ses.not, YIL_OZETI_NOTU);
  assert.equal(ses.aylar.length, mcp.aylar.length);
  for (const [i, a] of ses.aylar.entries()) {
    assert.deepEqual(Object.keys(a).sort(), ["ay", "ayAdi", "ciroKdvHaric", "kar", "toplamGider"]);
    assert.equal(a.ciroKdvHaric, mcp.aylar[i].ciroKdvHaric);
    assert.equal(a.toplamGider, mcp.aylar[i].gider);
    assert.equal(a.kar, mcp.aylar[i].kar);
  }
  assert.deepEqual(ses.toplam, { ciroKdvHaric: mcp.toplam.ciroKdvHaric, toplamGider: mcp.toplam.gider, kar: mcp.toplam.kar });
  const text = JSON.stringify(ses);
  for (const h of [...mcp.hesap, ...mcp.kaynak]) assert.equal(text.includes(h), false, h);
  assert.doesNotMatch(text, /"hesap"|"kaynak"|ciroGirildi/);
});

// ---------------------------------------------------------------- bekleyen_isler

test("bekleyen_isler: hatırlatıcılar yalnız sayı ve saat; zil yalnız başlık başlık sayı", () => {
  const out = {
    basliklar: [{ baslik: "Onaylar", satirlar: [{ baslik: "Ayşe avans istedi 3.000 ₺" }, { baslik: "Ali izin" }] }],
    hatirlaticilarim: [
      { baslik: "Mehmet'e 3.000 ₺ avans", gun: "2026-10-21", saat: null },
      { baslik: "Süt siparişi", gun: TODAY, saat: "10:30" },
      { baslik: "Barista görüşmesi", gun: TODAY, saat: "09:00" },
    ],
  };
  const ses = sesBekleyenIsler(out, TODAY);
  assert.deepEqual(ses, { zil: [{ baslik: "Onaylar", adet: 2 }], hatirlaticilarim: { adet: 3, gecikmis: 1, bugun: 2, saatler: ["09:00", "10:30"] } });
  assert.doesNotMatch(JSON.stringify(ses), /Mehmet|Ayşe|Ali|Barista|Süt|3\.000|avans/);
});

// ---------------------------------------------------------------- Kaynak bekçileri

test("kaynak: dar biçim yalnız asistan kanalında; MCP sunucusu ve panel asistanı vermez; ölü kod yok", () => {
  const tools = read("src/server/mcp/tools.ts");
  assert.match(tools, /return ctx\.sesKanali \? \{ \.\.\.sesAyOzeti\(summary\) \} : \{ \.\.\.summary \};/);
  // odemeler ve tedarikci_ozeti main'deki gibi: bu kanala özel dal yok
  assert.match(tools, /return ctx\.sesKanali \? \{ \.\.\.sesYilOzeti\(year\) \} : \{ \.\.\.year \};/);
  // Yabancı para birimli şubenin ay özeti (PN08) aynı kuralla: dar biçim yalnız bu kanalda
  assert.match(tools, /return ctx\.sesKanali \? \{ \.\.\.sesYabanciAyOzeti\(summary\) \} : \{ \.\.\.summary \};/);
  assert.match(tools, /return ctx\.sesKanali \? \{ \.\.\.sesYabanciYilOzeti\(year\) \} : \{ \.\.\.year \};/);
  assert.equal(tools.match(/sesKanali/g)?.length, 5, "yalnız bağlamın alanı ve ay_ozeti (ay ve yıl; Türkiye ve yabancı şube)");
  assert.doesNotMatch(tools, /gorunenOdemeler|sesTedarikcileri|sesNakitPlani|gizliKalem/);
  assert.doesNotMatch(read("src/lib/upcoming-scope.ts"), /unassignedItems: UpcomingItem/);
  assert.doesNotMatch(read("src/server/mcp/server.ts"), /sesKanali|kisisel-ucret/);
  const reads = read("src/server/assistant-reads/index.ts");
  assert.match(reads, /today: async \(\) => todayFor\(await yonetici\("Bugün özeti"\)\),/, "panel asistanının Bugün'ü dar değil (yalnız kişiye bağlı tutar düşer)");
  assert.match(reads, /pending: async \(\) => pendingFor\(await yonetici\("Bekleyen işler"\), loadPanelNotifications\),/, "panel asistanının bekleyen işleri (yalnız kişiye bağlı tutar düşer)");
  // Testteki Bugün okuması todayFor'un aynısı
  // Dar biçim bu kanalda ve şubelerle sınırlı yöneticide (T37); asıl yönetici ile müdürün Bugün'ü dar değil
  assert.match(reads, /const dar = opts\.ses \|\| kapsamliMi\(user\);/);
  assert.match(reads, /const olgular = kapsamliMi\(user\) \? sinirliGunOlgulari\(data\.facts\) : data\.facts;/, "ses kanalının olguları değişmez");
  assert.match(reads, /const facts = dar \? sesGunOlgulari\(olgular\) : kisiTutarsizOlgular\(olgular, kisiye\);/);
  assert.match(reads, /dayTasks\(facts, para\)\.map\(\(t\) => \(dar \? sesOdemeSatiri\(t, facts\.payments\) : kisiTutarsizSatir\(t, data\.facts\.payments, kisiye\)\)\),/);
  const ses = read("src/server/asistan-ses/varsayilan.ts");
  assert.match(ses, /sesKanali: true/);
  assert.match(ses, /todayFor\(ben, \{ ses: true \}\)/);
  assert.match(ses, /const dar = SES_DAR_CIKTI\[t\.name\];/);
  assert.match(ses, /dar\(await t\.run\(a, c\), c\.now\)/);
  assert.deepEqual(Object.keys(SES_DAR_CIKTI).sort(), ["bekleyen_isler", "gun_sonu"]);
  // gun_sonu'nun panel asistanındaki kaynağı main'deki gibi (dar biçim yalnız sarmalayıcıda)
  assert.doesNotMatch(read("src/server/ai/assistant/read-tools.ts"), /sesKanali|kisisel-ucret|sesGunSonu/);
  assert.match(read("src/server/asistan-ses/kapi.ts"), /sesVerisi\(ham, para, arac\)/, "süzgeç aracın adıyla, okunan şubenin para biriminde");
  // Önceki turların izin listesi (tam ad, Paraşüt, hatırlatıcı türü) kaldırıldı: ölü kod yok
  const mod = read("src/lib/kisisel-ucret.ts");
  assert.doesNotMatch(mod, /tamAd|sesKurali|gorunenOdemeler|sesNakitPlani|sesTedarikcileri|IZINLI_TURLER|SesIzinleri|parasutFaturalari/);
  assert.doesNotMatch(ses, /sesIzinleri|personelAdlari/);
  assert.doesNotMatch(read("src/lib/reminders.ts"), /kisisel-ucret/);
});
