// Mağaza ekranlarında ve indirilen kitapta kalan Türkçe sözler kişinin dilinde (docs/DIL.md). Altınlar
// (tests/fixtures/para-altin/dil-magaza/) değişiklikten ÖNCEKİ kodla yazıldı ve yeniden üretilmez: Türkçe kitap, asistanın ve
// MCP'nin özetleri, WhatsApp ve e-posta metinleri bayt bayt aynı kalır.
//
// Çalıştırma: npx tsx --test tests/dil-magaza-kalan.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { buildYabanciWorkbook, type YabanciKitapGirdisi } from "../src/app/api/export/yabanci-kitap";
import { Yukleniyor } from "../src/components/dil/yukleniyor";
import { staffAutoNote } from "../src/lib/asilpos/foto";
import { asilposDayDetail } from "../src/lib/asilpos/gun-ayrinti";
import { asilposOpeningNote, autoNote } from "../src/lib/asilpos/gun-sonu";
import { otomatikNotDilinde } from "../src/lib/asilpos/otomatik-not";
import { cashEmailSections, whatsappText, type CashReportFields } from "../src/lib/cash-report";
import { CIKTI_PARA_SINIFI, paraKapaliMetni, type CiktiAdi } from "../src/lib/cikti-para";
import type { Dil } from "../src/lib/dil";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { yabanciAySummary, yabanciYilSummary } from "../src/lib/mcp/answers/yabanci-ay";
import { kdvHaricNotu, yabanciKayitNotu } from "../src/lib/yabanci-rapor";

import { AY, BOS_AY, EKIM, kenyaModeli, SATIRLAR, tamDokum, type KenyaSecenek } from "./helpers/kenya-kitap";
import { altin } from "./helpers/para-altin";

const KES = ortakBicim("tr").paraBicimi("KES");
const CTX = { base: "https://panel.test" };
const YER = "Kenya şubesinde";

// ---------------------------------------------------------------- Türkçesi değişmez (altınlar)

/** Özetlerin sınandığı durumlar: iadeli, oransız, cirosuz giderli, elle yazılmış, boş ay */
const DURUMLAR: Record<string, { secenek: KenyaSecenek; ay: string; brut?: boolean }> = {
  dokumlu: { secenek: {}, ay: AY },
  iadeli: { secenek: { iadeli: true }, ay: AY, brut: true },
  oransiz: { secenek: { oran: null }, ay: AY },
  cirosuz: { secenek: { ekimHarcamasi: true }, ay: EKIM, brut: true },
  gunsuz: { secenek: { gunsuz: true }, ay: AY },
  elle: { secenek: { elle: true }, ay: AY },
  bos: { secenek: { bos: true }, ay: BOS_AY },
};

/** Kitabın girdisi (src/app/api/export/route.ts'in kurduğu gibi) */
function girdi(ad: string, ek: Partial<YabanciKitapGirdisi> = {}): YabanciKitapGirdisi {
  const { secenek, ay, brut = false } = DURUMLAR[ad];
  const model = kenyaModeli(secenek);
  return {
    sube: "Nairobi",
    para: KES,
    ay,
    ozet: yabanciAySummary(model, ay, { base: "" }, KES, YER, brut),
    yil: yabanciYilSummary(model, 2026, { base: "" }, KES, YER, brut),
    satis: {
      satirlar: SATIRLAR.satirlar,
      komisyon: ad === "dokumlu" ? { tutar: 35.5, kart: 1_750, oran: 0.0225 } : ad === "iadeli" ? { tutar: 35, kart: 1_750, oran: null } : null,
      not: kdvHaricNotu("satislar", YER, "KES", secenek.oran === undefined ? 0.16 : secenek.oran, false, brut && "ekranda"),
    },
    sabit: {
      kalemler: [
        { ad: "Shop rent", bolum: "Kira", donem: "Aylık", tutar: 30_000, aylik: 30_000, baslangic: "2026-01", bitis: null, not: null },
        { ad: "Güvenlik", bolum: "İşletme genel giderleri", donem: "Haftalık", tutar: 1_000, aylik: 4_333.333, baslangic: null, bitis: "2026-12", not: "sözleşmeli" },
      ],
      yatirimlar: SATIRLAR.yatirimlar,
      not: yabanciKayitNotu("giderler", YER, "KES"),
    },
    harcamalar: {
      satirlar: [
        { tarih: `${ay}-03`, kategori: "Cleaning", aciklama: "bleach", odeme: "Nakit", tutar: 1_200, not: null },
        { tarih: `${ay}-04`, kategori: "Kırtasiye", aciklama: null, odeme: null, tutar: 800.5, not: "fiş" },
      ],
      not: yabanciKayitNotu("harcamalar", YER, "KES"),
    },
    now: new Date("2026-12-16T09:00:00.000Z"),
    ...ek,
  };
}

test("altın: asistanın ve MCP'nin ay ve yıl özetleri değişmedi", () => {
  const dokum = Object.fromEntries(
    Object.entries(DURUMLAR).map(([ad, { secenek, ay, brut }]) => {
      const model = kenyaModeli(secenek);
      return [ad, { ay: yabanciAySummary(model, ay, CTX, KES, YER, brut), yil: yabanciYilSummary(model, 2026, CTX, KES, YER, brut) }];
    }),
  );
  altin("dil-magaza/ozetler", dokum);
});

test("altın: yabancı şubenin Türkçe kitabı hücre hücre, biçimleri ve genişlikleriyle değişmedi", () => {
  const dokum: Record<string, unknown> = Object.fromEntries(Object.keys(DURUMLAR).map((ad) => [ad, tamDokum(buildYabanciWorkbook(girdi(ad)))]));
  dokum.asil = tamDokum(buildYabanciWorkbook(girdi("iadeli", { marka: "asil" })));
  altin("dil-magaza/kitap", dokum);
});

test("altın: Satışlar'ın yabancı notu ve kapalı çıktı metinleri değişmedi", () => {
  const notlar = [0.16, 0.165, null].flatMap((oran) => ([false, true, "ekranda"] as const).map((brut) => [String(oran), String(brut), kdvHaricNotu("satislar", YER, "KES", oran, false, brut)]));
  const kapali = Object.fromEntries((Object.keys(CIKTI_PARA_SINIFI) as CiktiAdi[]).map((k) => [k, paraKapaliMetni(k, { name: "Nairobi", currency: "KES" })]));
  altin("dil-magaza/notlar", { notlar, kapali, bilinmeyen: paraKapaliMetni("dosya:/api/export", { name: "Nairobi", currency: undefined }) });
});

/** Kasanın açılış düzeltmesi cümlesi: liranın yazımı ("₺1.500,00"), başka para biriminin yazımı ("KES 1,500") */
const DUZELTME = { TRY: "Açılış ₺1.500,00 yazılmıştı, ₺150,50 olarak düzeltildi", KES: "Açılış KES\u00a01,500 yazılmıştı, KES\u00a0150 olarak düzeltildi" } as const;
type Birim = keyof typeof DUZELTME;

const notu = (birim: Birim) =>
  autoNote({
    gaps: [],
    carry: null,
    opening: asilposOpeningNote({ expectedOpening: 1_199, openingDiff: 35, openingReason: "loose change", openingCorrection: DUZELTME[birim] }, false, ortakBicim("tr").paraBicimi(birim)),
    closeNote: "sakin geçti",
  });

const rapor = (birim: Birim): CashReportFields & { cashDiff: number; handedToName: string | null } => ({
  date: "2026-11-27",
  zNo: "42",
  receipts: 57,
  zTotal: 9_870,
  cash: 6_010,
  card: 3_860,
  mealCard: 0,
  online: 0,
  other: 0,
  openingCash: 1_234,
  cashIn: 55,
  cashOut: 0,
  cashOutNote: null,
  countedCash: 5_678,
  handedOver: 4_321,
  handedToName: "Ali",
  bankPos: null,
  offRevenue: null,
  discounts: null,
  note: notu(birim),
  cashDiff: 0,
});

const gunu = (birim: Birim) => ({
  z: { zTotal: 9_870, expectedOpening: 1_199, openingDiff: 35, openingReason: "loose change", openingCorrection: DUZELTME[birim] },
});

test("altın: açılışı düzeltilmiş günün WhatsApp, e-posta ve Türkçe ekran metinleri değişmedi", () => {
  const dokum: Record<string, unknown> = {};
  for (const birim of ["TRY", "KES"] as const) {
    const para = ortakBicim("tr").paraBicimi(birim);
    const meta = { by: "Ali", para };
    for (const dil of ["tr", "en"] as const satisfies readonly Dil[]) {
      dokum[`${birim} ${dil} whatsapp`] = whatsappText(rapor(birim), meta, { dil });
      dokum[`${birim} ${dil} kör whatsapp`] = whatsappText(rapor(birim), meta, { blind: true, dil });
      dokum[`${birim} ${dil} e-posta`] = cashEmailSections(rapor(birim), meta, dil);
      dokum[`${birim} ${dil} gün ayrıntısı`] = asilposDayDetail(gunu(birim) as never, ortakBicim(dil).paraBicimi(birim), dil, "gonderi");
    }
  }
  altin("dil-magaza/acilis-duzeltmesi", dokum);
});

const nbsp = (s: string) => s.replaceAll(" ₺", "\u00a0₺").replaceAll(" KES", "\u00a0KES");
const duzeltmeSatiri = (metin: string, dil: Dil, beklenen?: number) =>
  asilposDayDetail({ z: { zTotal: 1, ...(beklenen === undefined ? {} : { expectedOpening: beklenen }), openingCorrection: metin } } as never, ortakBicim(dil).paraBicimi("KES"), dil)
    .sections.flatMap((b) => b.rows)
    .find(([ad]) => ad === (dil === "en" ? "Opening correction" : "Açılış düzeltmesi"))?.[1];

/** Kasanın yazmadığı ya da çözülemeyen cümleler: kayıttaki gibi, yarım çevrilmez */
const TANINMAYAN = [
  "Açılış sonradan değişti",
  "Açılış KES\u00a01,500 yazılmıştı",
  "Açılış ₺1.500,00 yazılmıştı, KES\u00a0150 olarak düzeltildi",
  "Açılış ₺1,500.00 yazılmıştı, ₺150,00 olarak düzeltildi",
  "Açılış ₺1500 yazılmıştı, ₺150,00 olarak düzeltildi",
  "Açılış KES\u00a01.500 yazılmıştı, KES\u00a0150 olarak düzeltildi",
  "Açılış KES\u00a01,500.50 yazılmıştı, KES\u00a0150 olarak düzeltildi",
  "Açılış KES\u00a01,500 yazılmıştı, KES\u00a0150 olarak düzeltildi (vardiya)",
  "Açılış XYZ\u00a01,500 yazılmıştı, XYZ\u00a0150 olarak düzeltildi",
];

test("kasanın açılış düzeltmesi gün ayrıntısında okuyanın dilinde, tutarlar şubenin biçiminde; tanınmayan söz kayıttaki gibi", () => {
  for (const beklenen of [undefined, 1_199]) {
    assert.equal(duzeltmeSatiri(DUZELTME.TRY, "en", beklenen), nbsp("The opening was entered as 1,500 ₺ and corrected to 150.50 ₺"));
    assert.equal(duzeltmeSatiri(DUZELTME.KES, "en", beklenen), nbsp("The opening was entered as 1,500 KES and corrected to 150 KES"));
    for (const metin of [...Object.values(DUZELTME), ...TANINMAYAN]) assert.equal(duzeltmeSatiri(metin, "tr", beklenen), metin);
    for (const metin of TANINMAYAN) assert.equal(duzeltmeSatiri(metin, "en", beklenen), metin);
  }
});

test("aynı cümle otomatik raporun notunda da çevrilir; neden, kapanış notu ve tanınmayan söz yazıldığı gibi", () => {
  for (const [birim, cumle] of [["TRY", "The opening was entered as 1,500 ₺ and corrected to 150.50 ₺"], ["KES", "The opening was entered as 1,500 KES and corrected to 150 KES"]] as const) {
    const not = notu(birim)!;
    assert.equal(otomatikNotDilinde(not, "tr"), not);
    const en = otomatikNotDilinde(not, "en");
    assert.ok(en.includes(`; reason: loose change. Correction (AsilPOS): ${nbsp(cumle)}. Closing note (AsilPOS): sakin geçti.`), en);
    assert.equal(staffAutoNote(not, { bankPos: null }, "en"), en);
    // Gönderilen metin (WhatsApp, e-posta) kasanın yazdığını taşır
    assert.ok(otomatikNotDilinde(not, "en", "gonderi").includes(`Correction (AsilPOS): ${DUZELTME[birim]}.`));
    assert.equal(staffAutoNote(not, { bankPos: null }, "en", "gonderi"), otomatikNotDilinde(not, "en", "gonderi"));
  }
  const BAS = "AsilPOS gün sonundan otomatik yazıldı.";
  for (const metin of TANINMAYAN) assert.equal(otomatikNotDilinde(`${BAS} Düzeltme (AsilPOS): ${metin}.`, "en"), `Written automatically from the AsilPOS end of day. Correction (AsilPOS): ${metin}.`);
  // Kapanış notunda geçen aynı söz kişinindir; elle yazılmış not değişmez
  const kisi = `${BAS} Kapanış notu (AsilPOS): ${DUZELTME.KES}.`;
  assert.ok(otomatikNotDilinde(kisi, "en").endsWith(`Closing note (AsilPOS): ${DUZELTME.KES}.`));
  assert.equal(otomatikNotDilinde(`Düzeltme (AsilPOS): ${DUZELTME.KES}.`, "en"), `Düzeltme (AsilPOS): ${DUZELTME.KES}.`);
});

// ---------------------------------------------------------------- P1-01: yükleme iskeletinin adı

/** Sonraki parçaların ekranları (kullanıcılar, şubenin sayfası, ayarlar, konsolun genel durumu): iskeletleri onlarla çevrilir */
const SONRAKI_ISKELETLER = ["src/app/panel/ayarlar/older-activity.tsx", "src/app/panel/ayarlar/page.tsx", "src/app/panel/kullanicilar/page.tsx", "src/app/yonetim/(konsol)/genel-durum.tsx"];

test("yükleme iskeletinin adı kaynakta gömülü değil; Türkçe iskelet bugünkü gibi", () => {
  const dosyalar = ["src/app", "src/components"].flatMap((d) => (readdirSync(d, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).map((f) => join(d, f)));
  const gomulu = dosyalar.filter((f) => /aria-label="Yükleniyor"/.test(readFileSync(f, "utf8"))).sort();
  assert.deepEqual(gomulu, SONRAKI_ISKELETLER);
  assert.equal(
    renderToStaticMarkup(createElement(Yukleniyor, { className: "h-4" }, createElement("i"))),
    '<div aria-busy="true" aria-label="Yükleniyor" class="h-4"><i></i></div>',
    "önceden çizilen kopya",
  );
  assert.match(readFileSync("src/components/dil/yukleniyor.tsx", "utf8"), /useSayfaDili\(\)/, "sayfa içi geçişte sayfanın dili");
});
