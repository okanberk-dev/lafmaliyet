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
import { yabanciKitapMetin } from "../src/app/api/export/yabanci-kitap-metin";
import { giderMetin } from "../src/app/panel/giderler/gider-metin";
import { Yukleniyor } from "../src/components/dil/yukleniyor";
import { kabukMetin } from "../src/components/panel/kabuk-metin";
import { ASILPOS_CARD_NOTE } from "../src/lib/asilpos/card-expenses";
import { staffAutoNote } from "../src/lib/asilpos/foto";
import { asilposDayDetail } from "../src/lib/asilpos/gun-ayrinti";
import { asilposOpeningNote, autoNote } from "../src/lib/asilpos/gun-sonu";
import { otomatikNotDilinde } from "../src/lib/asilpos/otomatik-not";
import { pnlSabitMetin } from "../src/lib/calc/engine/pnl-motor-metin";
import { cashEmailSections, whatsappText, type CashReportFields } from "../src/lib/cash-report";
import { monthPdfName } from "../src/lib/checklist-month";
import { maddeIpucu, PHOTO_PRIVACY_HINT } from "../src/lib/checklists";
import { CIKTI_ADI_EN } from "../src/lib/cikti-hata-metin";
import { CIKTI_PARA_SINIFI, paraKapaliMetni, yabanciKapsamKapali, type CiktiAdi } from "../src/lib/cikti-para";
import type { Dil } from "../src/lib/dil";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { harcamaKayitMetin, kayitliAciklama, kayitliNot, saklananAciklama, saklananNot } from "../src/lib/harcama-kayit-metin";
import { longDateTR } from "../src/lib/reminders";
import { FIXED_PERIODS, FIXED_SECTIONS } from "../src/lib/constants";
import { yabanciAySummary, yabanciYilSummary } from "../src/lib/mcp/answers/yabanci-ay";
import { magazaYardimMetinleri } from "../src/lib/perakende/yardim-metin";
import { staffDocFileName } from "../src/lib/staff-docs";
import { pdfFileName } from "../src/lib/vardiya";
import { kdvHaricNotu, yabanciKayitNotu } from "../src/lib/yabanci-rapor";

import { AY, BOS_AY, EKIM, kenyaModeli, SATIRLAR, tamDokum, type KenyaSecenek } from "./helpers/kenya-kitap";
import { altin } from "./helpers/para-altin";
import { KAFE_SOZU } from "./helpers/kafe-sozu";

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
function girdi(ad: string, ek: Partial<YabanciKitapGirdisi> = {}, dil: Dil = "tr"): YabanciKitapGirdisi {
  const { secenek, ay, brut = false } = DURUMLAR[ad];
  const model = kenyaModeli(secenek);
  const yer = dil === "en" ? "In the Kenya branch" : YER;
  const bolum = pnlSabitMetin(dil).bolum;
  const donem = giderMetin(dil).donem;
  return {
    sube: "Nairobi",
    para: KES,
    ay,
    ozet: yabanciAySummary(model, ay, { base: "" }, KES, yer, brut, dil),
    yil: yabanciYilSummary(model, 2026, { base: "" }, KES, yer, brut, dil),
    satis: {
      satirlar: SATIRLAR.satirlar,
      komisyon: ad === "dokumlu" ? { tutar: 35.5, kart: 1_750, oran: 0.0225 } : ad === "iadeli" ? { tutar: 35, kart: 1_750, oran: null } : null,
      not: kdvHaricNotu("satislar", yer, "KES", secenek.oran === undefined ? 0.16 : secenek.oran, false, brut && "ekranda", dil),
    },
    sabit: {
      kalemler: [
        { ad: "Shop rent", bolum: bolum.kira, donem: donem.aylik, tutar: 30_000, aylik: 30_000, baslangic: "2026-01", bitis: null, not: null },
        { ad: "Güvenlik", bolum: bolum.genel, donem: donem.haftalik, tutar: 1_000, aylik: 4_333.333, baslangic: null, bitis: "2026-12", not: "sözleşmeli" },
      ],
      yatirimlar: SATIRLAR.yatirimlar,
      not: yabanciKayitNotu("giderler", yer, "KES", dil),
    },
    harcamalar: {
      satirlar: [
        { tarih: `${ay}-03`, kategori: "Cleaning", aciklama: "bleach", odeme: yabanciKitapMetin(dil).odeme.nakit, tutar: 1_200, not: null },
        { tarih: `${ay}-04`, kategori: "Kırtasiye", aciklama: null, odeme: null, tutar: 800.5, not: "fiş" },
      ],
      not: yabanciKayitNotu("harcamalar", yer, "KES", dil),
    },
    now: new Date("2026-12-16T09:00:00.000Z"),
    ...(dil === "en" ? { dil } : {}),
    ...(brut ? { magaza: true } : {}),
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

// ---------------------------------------------------------------- P1-05: indirilen kitap ve özetleri

const TURKCE = new Set<string>(TURKCE_ASCII);
type Dokum = { ozellikler: { creator: string; title: string | null }; sekmeler: { ad: string; satir: number; genislikler: number[]; hucreler: [string, unknown, unknown, unknown, unknown][] }[] };

/** Kişinin ve kasanın yazdığı metinler: kitapta olduğu gibi durur */
function yazilanlar(g: YabanciKitapGirdisi): Set<string> {
  return new Set(
    [
      ...g.satis.satirlar.flatMap((x) => [x.ad, x.not]),
      ...g.sabit.kalemler.flatMap((x) => [x.ad, x.not]),
      ...g.sabit.yatirimlar.flatMap((x) => [x.ad, x.not]),
      ...g.harcamalar.satirlar.flatMap((x) => [x.kategori, x.aciklama, x.not]),
    ].filter((x): x is string => !!x),
  );
}

test("İngilizce kitapta Türkçe söz kalmaz; sayılar, sıra ve biçimler Türkçe kitabınkiyle aynı", () => {
  for (const ad of Object.keys(DURUMLAR))
    for (const ek of [{}, { marka: "asil" as const }]) {
      const g = girdi(ad, ek, "en");
      const tr = tamDokum(buildYabanciWorkbook(girdi(ad, ek))) as Dokum;
      const en = tamDokum(buildYabanciWorkbook(g)) as Dokum;
      const yazilan = yazilanlar(g);
      assert.deepEqual(en.sekmeler.map((x) => x.ad), ["How to read", "Summary", "Income & expenses 2026", "Sales", "Fixed expenses", "Monthly spending"]);
      assert.equal(en.ozellikler.creator, ek.marka ? "Asil admin panel" : "L'Affogato");
      for (const [i, sekme] of en.sekmeler.entries()) {
        const asil = tr.sekmeler[i];
        assert.deepEqual([sekme.satir, sekme.genislikler, sekme.hucreler.length], [asil.satir, asil.genislikler, asil.hucreler.length], `${ad} ${sekme.ad}`);
        for (const [k, [yer, deger, ...bicim]] of sekme.hucreler.entries()) {
          const [asilYer, asilDeger, ...asilBicim] = asil.hucreler[k];
          const nerede = `${ad} ${sekme.ad} ${yer}`;
          assert.deepEqual([yer, bicim], [asilYer, asilBicim], nerede);
          if (typeof deger !== "string") assert.deepEqual(deger, asilDeger, nerede);
          else if (yazilan.has(deger)) assert.equal(deger, asilDeger, nerede);
          else {
            assert.deepEqual(turkceKalanlar(deger, TURKCE), [], `${nerede}: ${deger}`);
            assert.doesNotMatch(deger, /%\d|\d₺|₺/, nerede);
            // Metindeki rakamlar da aynı: ayraçları dışında tek hane değişmez
            if (typeof asilDeger === "string") assert.deepEqual(rakamlar(deger), rakamlar(asilDeger), `${nerede}: ${deger}`);
          }
        }
      }
    }
});

test("mağazanın İngilizce kitabı mağazada doğru olanı söyler: reçete, zayi ve \"sayım yok\" cümlesi yok; kafeninki aynı", () => {
  const metinler = (g: YabanciKitapGirdisi) => (tamDokum(buildYabanciWorkbook(g)) as Dokum).sekmeler.flatMap((x) => x.hucreler.map((h) => h[1])).filter((x): x is string => typeof x === "string");
  for (const ad of ["iadeli", "cirosuz"]) {
    const en = metinler(girdi(ad, {}, "en"));
    for (const x of en) assert.deepEqual(x.match(KAFE_SOZU), null, `${ad}: ${x}`);
    const birlikte = en.join("\n");
    assert.match(birlikte, /Not in this workbook: gross margin, .*stock counts/);
    // Mağazanın stok özelliği kapalıyken de doğru: panelde durduğu kesin söylenmez
    assert.doesNotMatch(birlikte, /they are on the panel/);
    assert.match(birlikte, /what the shop keeps of these is on the panel\./);
    assert.doesNotMatch(birlikte, /Not kept for this branch: [^.]*(stock count|cost of goods)/);
    assert.match(birlikte, /aren’t shown on the lines\. Gross margin isn’t given here/);
  }
  assert.match(metinler(girdi("dokumlu", {}, "en")).join("\n"), /Not kept for this branch: cost of goods, recipes/, "kafede bugünkü gibi");
  // Oranı bilinmeyen ülke de
  assert.deepEqual(kdvHaricNotu("satislar", "In the Kenya branch", "KES", null, false, "ekranda", "en").text.match(KAFE_SOZU), null);
});

/** Metindeki sayılar, ayraçsız ve sırasız (cümle kurulurken sayının yeri değişebilir) */
const rakamlar = (s: string) => (s.match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]/g, "")).sort();

test("panelin harcamaya yazdığı kaynak notu okuyanın dilinde, kayda yine Türkçe döner; kişinin yazdığı olduğu gibi", () => {
  // Notu yazan yerler (src/server/cash-outs/write.ts, asilpos/card-expenses.ts, cari/entries.ts) ile aynı söz
  for (const gun of ["2026-10-21", "2024-02-29", "2026-12-06"]) {
    for (const [tr, en] of [
      [`Kasadan · ${longDateTR(gun)}`, `From the till · ${longDateTR(gun, "en")}`],
      [`${ASILPOS_CARD_NOTE} · ${longDateTR(gun)}`, `Company card · AsilPOS · ${longDateTR(gun, "en")}`],
      ["Cari · faturasız", "Supplier account · without invoice"],
    ]) {
      assert.equal(kayitliNot(tr, "en"), en);
      assert.equal(saklananNot(en, "en"), tr);
      assert.deepEqual([kayitliNot(tr), saklananNot(tr)], [tr, tr]);
    }
  }
  for (const x of ["", "fiş", "Kasadan · dün", "Kasadan · 32 Ekim Salı", "Şirket kartı · 21 Ekim Çarşamba", "From the till · yesterday"]) assert.deepEqual([kayitliNot(x, "en"), saklananNot(x, "en")], [x, x]);
  for (const [dosya, soz] of [["src/server/cash-outs/write.ts", "`Kasadan · ${longDateTR("], ["src/server/asilpos/card-expenses.ts", "`${ASILPOS_CARD_NOTE} · ${longDateTR("], ["src/server/cari/entries.ts", '"Cari · faturasız"']] as const)
    assert.ok(readFileSync(dosya, "utf8").includes(soz), dosya);
});

test("panelin sözüne eklenen: söz okuyanın dilinde, ekleme olduğu gibi; kutudan kayda yine Türkçe döner", () => {
  const notlar = [...["2026-10-21", "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26"].flatMap((g) => [`Kasadan · ${longDateTR(g)}`, `${ASILPOS_CARD_NOTE} · ${longDateTR(g)}`]), "Cari · faturasız"];
  const aciklamalar = [harcamaKayitMetin.tr.tahmini, harcamaKayitMetin.tr.tablodan, harcamaKayitMetin.tr.tablodanNotlu("Kasım kampanyası")];
  for (const [kayitlar, goster, sakla] of [[notlar, kayitliNot, saklananNot], [aciklamalar, kayitliAciklama, saklananAciklama]] as const)
    for (const kayit of kayitlar) {
      const en = goster(kayit, "en");
      assert.notEqual(en, kayit);
      for (const [once, sonra] of [["", ", taxi"], ["", " taxi"], ["", "taxi"], ["", "\ntaksi, $& 2. fiş"], ["", " "], ["taxi, ", ""], ["Taksi: ", " (iki kez)"]]) {
        assert.equal(goster(once + kayit + sonra, "en"), once + en + sonra);
        assert.equal(sakla(once + en + sonra, "en"), once + kayit + sonra);
        // Türkçe okuyanda ne gösterim ne kayıt değişir
        assert.deepEqual([goster(once + kayit + sonra), sakla(once + kayit + sonra)], [once + kayit + sonra, once + kayit + sonra]);
      }
      // Kutuya harf harf yazılırken gösterim yazılandan ayrılmaz
      let kutu: string = kayit;
      for (const harf of ", taxi 25") {
        const yazilan = goster(kutu, "en") + harf;
        kutu = sakla(yazilan, "en");
        assert.equal(goster(kutu, "en"), yazilan);
      }
      assert.equal(kutu, `${kayit}, taxi 25`);
    }
  // Aynı kural kontrol listesinin fotoğraf cümlesinde (src/lib/checklists.ts)
  for (const [once, sonra] of [["", " Use the flash."], ["Tezgâhın tamamı görünsün. ", " Use the flash."]]) {
    const kayit = once + PHOTO_PRIVACY_HINT + sonra;
    assert.ok(maddeIpucu(kayit, "en").startsWith(`${once}No customers`));
    assert.equal(maddeIpucu(maddeIpucu(kayit, "en"), "tr"), kayit);
  }
});

test("kapalı çıktının nedeni okuyanın dilinde; asistanın cevabı Türkçe kalır", () => {
  const nairobi = { id: "nairobi", name: "Nairobi", currency: "KES" };
  assert.equal(paraKapaliMetni("dosya:/api/export", nairobi, "en"), "Nairobi works in another currency (KES); the export isn’t available in this currency yet.");
  assert.equal(yabanciKapsamKapali("dosya:/api/muhasebe/paket", "nairobi", [nairobi], "en"), "Nairobi works in another currency (KES); the accounting package isn’t available in this currency yet.");
  assert.equal(yabanciKapsamKapali("dosya:/api/muhasebe/paket", "nairobi", [nairobi]), paraKapaliMetni("dosya:/api/muhasebe/paket", nairobi));
  for (const k of Object.keys(CIKTI_ADI_EN)) assert.ok(k in CIKTI_PARA_SINIFI, k);
  // Dili veren çağrılar: ekran ve indirme uçları; asistan ve Claude bağlantısı vermez (tests/fixtures/para-altin/dil-magaza)
  for (const [dosya, soz] of [
    ["src/app/api/export/route.ts", '"dosya:/api/export", scope, branches, dil)'],
    ["src/app/api/muhasebe/paket/route.ts", '"dosya:/api/muhasebe/paket", scope, branches, dil)'],
    ["src/app/api/muhasebe/yabanci-aylik/route.ts", '"dosya:/api/muhasebe/yabanci-aylik", branch.id, gorunur, dil)'],
    ["src/app/panel/page.tsx", '"dosya:/api/export", scope, branchRows, dil)'],
  ] as const)
    assert.ok(readFileSync(dosya, "utf8").includes(soz), dosya);
  for (const dosya of ["src/server/mcp/tools.ts", "src/server/ai/assistant/read-tools.ts", "src/server/assistant-reads/index.ts", "src/server/assistant-ops/resolve.ts"]) assert.doesNotMatch(readFileSync(dosya, "utf8"), /yabanciKapsamKapali\([^)]*, dil\)/, dosya);
});

test("dosyanın bölüm ve dönem adları ekranın kataloğundan; Türkçesi bugünkü adlar", () => {
  assert.deepEqual(pnlSabitMetin.tr.bolum, Object.fromEntries(FIXED_SECTIONS.map((x) => [x.key, x.label])));
  assert.deepEqual(giderMetin.tr.donem, Object.fromEntries(FIXED_PERIODS.map((x) => [x.key, x.label])));
});

test("kitabın dili dosyayı indirenin; özetin öbür okurları (asistan, Claude bağlantısı) dil vermez", () => {
  const uc = readFileSync("src/app/api/export/route.ts", "utf8");
  assert.match(uc, /async function yabanciExport\([^)]*\)[^{]*\{\n {2}const dil = await istekDili\(\);/);
  for (const m of uc.matchAll(/\b(subeYeri|kdvHaricNotu|yabanciKayitNotu|yabanciAySummary|yabanciYilSummary)\(.*/g)) assert.match(m[0], /, dil\)[,;]$/, m[1]);
  for (const f of ["src/server/mcp/tools.ts", "src/server/asistan-ses/ek-okuyucular.ts"])
    for (const cagri of readFileSync(f, "utf8").match(/yabanci(?:Ay|Yil)Summary\([^;\n]*/g) ?? []) assert.doesNotMatch(cagri, /\bdil\b|"en"/, f);
});

test("Yardım'ın öbür şube notu menünün o dildeki adını söyler, mağazada kafeyi anmaz", () => {
  const not = (dil: Dil, ekran: Dil) => magazaYardimMetinleri(dil, ekran).oburSubeNotu;
  assert.ok(not("en", "en").includes(kabukMetin.en.sube.tumu), not("en", "en"));
  assert.doesNotMatch(not("en", "en"), /Tümü/);
  // Yardım'ı İngilizce okuyanın ekranı Türkçeyse menüde "Tümü" yazar
  assert.match(not("en", "tr"), /Tümü/);
  for (const [dil, ekran] of [["tr", "tr"], ["en", "en"], ["en", "tr"]] as const) assert.equal(not(dil, ekran).match(KAFE_SOZU), null, not(dil, ekran));
});

test("indirilen belgelerin adı belgenin dilinde; Türkçesi bayt bayt aynı", () => {
  assert.equal(pdfFileName("tuzla", "2026-11-23"), "vardiya-tuzla-2026-11-23.pdf");
  assert.equal(pdfFileName("nairobi", "2026-11-23", "en"), "shift-plan-nairobi-2026-11-23.pdf");
  assert.equal(monthPdfName("2026-10", "marina"), "kontrol-listeleri-2026-10-marina.pdf");
  assert.equal(monthPdfName("2026-10", null), "kontrol-listeleri-2026-10.pdf");
  assert.equal(monthPdfName("2026-10", "nairobi", "en"), "checklists-2026-10-nairobi.pdf");
  assert.equal(monthPdfName("2026-10", null, "en"), "checklists-2026-10.pdf");
  const belge = { staffName: "Ada Örnek", kind: "saglik", validUntil: "2027-03-12" };
  assert.equal(staffDocFileName(belge, "application/pdf"), "Ada-Ornek_Saglik-raporu_2027-03-12.pdf");
  const en = staffDocFileName(belge, "application/pdf", "en");
  assert.match(en, /^Ada-Ornek_[A-Za-z-]+_2027-03-12\.pdf$/);
  assert.deepEqual(turkceKalanlar(en.replace("Ada-Ornek", "").replace(/[-_.]/g, " "), TURKCE_ASCII), [], en);
  assert.equal(staffDocFileName({ staffName: "", kind: "diger", label: "" }, "image/jpeg"), "personel_Diger-belge.jpg");
  assert.equal(staffDocFileName({ staffName: "", kind: "diger", label: "" }, "image/jpeg", "en"), "staff_Other-document.jpg");
  // Dili veren uçlar: PDF şubenin, belge isteyenin dilinde
  for (const [dosya, soz] of [
    ["src/app/api/vardiya/pdf/route.ts", "pdfFileName(branch.id, monday, dil)"],
    ["src/app/api/kontrol/pdf/route.ts", "monthPdfName(month, tumuMu(scope) ? null : scope, belgeDili)"],
    ["src/app/api/personel/belge/[id]/route.ts", "readStaffDocFile(getDb(), id, dil)"],
  ] as const)
    assert.ok(readFileSync(dosya, "utf8").includes(soz), dosya);
});
