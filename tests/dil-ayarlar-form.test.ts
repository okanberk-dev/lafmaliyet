// Ayarlar sayfası, ayar formu, kategoriler, işlem geçmişi, bordro, şirket tipi, görünüm ve bölüm gezinmesi iki dilde
// (docs/DIL.md). Türkçesi ekran çevrilmeden önceki gibi (tests/fixtures/para-altin/dil-ayarlar-form), İngilizcesinde Türkçe
// söz kalmaz; işlem geçmişine giden metin hep Türkçe.
//
// Çalıştırma: npx tsx --test tests/dil-ayarlar-form.test.ts

import assert from "node:assert/strict";
import { before, describe, mock, test } from "node:test";

import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { terimMetni } from "../src/lib/terimler";

import { ayarlarMetinleri, ayarlarOlaylari, ayarlarParcalari, ayarlarTaklitleri, gecmisSuzgeci, kartProplari, sayfaCizimi, SAYFALAR } from "./helpers/ayarlar-form-cizimleri";
import { okunanSozler } from "./helpers/kafe-sozu";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { olaylariKur, parcalariCiz, SIMDI, TAMAM, type Olay, type OlaySonucu } from "./helpers/sube-cizimleri";
import { balonlariAc } from "./helpers/sunucu-cizimi";

balonlariAc();
ayarlarTaklitleri();
// Okunamayan yedeğin günlüğü beklenen
mock.method(console, "error", () => {});
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

const DILLER = ["tr", "en"] as const;
/** Çizilen HTML'de terimin balonu */
const okunur = (t: { ad: string; aciklama: string }) => `${t.ad}: ${t.aciklama}`.replaceAll("'", "&#x27;");

describe("Ayarlar: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  const metinler = {} as Record<Dil, Record<string, unknown>>;
  const cizimler = {} as Record<Dil, Record<string, string>>;
  const olaylar = {} as Record<Dil, Record<string, OlaySonucu>>;
  const sayfalar = {} as Record<Dil, Record<string, Awaited<ReturnType<typeof sayfaCizimi>>>>;
  before(async () => {
    const p = await ayarlarParcalari();
    const parca = parcalariCiz(p);
    for (const dil of DILLER) {
      metinler[dil] = await ayarlarMetinleri(dil);
      cizimler[dil] = Object.fromEntries(Object.entries(parca).map(([ad, f]) => [ad, f(dil)]));
      cizimler[dil]["geçmiş, süzgeçli"] = await gecmisSuzgeci(dil, "tur=ayar");
      cizimler[dil]["geçmiş, eşleşen yok"] = await gecmisSuzgeci(dil, "ara=zzz");
      olaylar[dil] = {};
      for (const [ad, f] of Object.entries(olaylariKur(p, ayarlarOlaylari(dil)))) olaylar[dil][ad] = await f(dil);
      sayfalar[dil] = {};
      for (const ad of Object.keys(SAYFALAR)) sayfalar[dil][ad] = await sayfaCizimi(ad, dil);
    }
  });

  test("Türkçe metinler çevrilmeden önceki gibi", () => altin("dil-ayarlar-form/metinler", metinler.tr));

  test("Türkçe çizim ekran çevrilmeden önceki gibi", () => altin("dil-ayarlar-form/parcalar", Object.fromEntries(Object.entries(cizimler.tr).map(([ad, html]) => [ad, turkceIz(html)]))));

  test("dokununca Türkçe bildirim, pencere, hata ve gönderilen değer çevrilmeden önceki gibi", () =>
    altin("dil-ayarlar-form/dokunuslar", Object.fromEntries(Object.entries(olaylar.tr).map(([ad, r]) => [ad, { ...r, html: turkceIz(r.html), pencere: r.pencere && turkceIz(r.pencere) }]))));

  test("Türkçe sayfa ve sekme başlığı çevrilmeden önceki gibi", () =>
    altin("dil-ayarlar-form/sayfalar", Object.fromEntries(Object.entries(sayfalar.tr).map(([ad, x]) => [ad, { baslik: x.baslik, ...turkceIz(x.html) }]))));

  /**
   * İngilizce ekranda Türkçe kalan veri düşer: `lang="tr"` ile işaretli kayıt metni, reçete formülündeki ad (ShotTek, Pompa);
   * terimin balonu iki dilde yazılır, İngilizcesi kalır
   */
  const ekranSozu = (html: string) => okunanSozler(html.replace(/<(\w+)(?: [^>]*)? lang="tr"[^>]*>[^<]*<\/\1>/g, "").replace(/use it as (\w+); when you change it, every recipe with \1/g, "").replaceAll(okunur(terimMetni("asistan aracılığıyla", "tr")!), ""));
  /** İngilizcede kalan Türkçe sözler, çevresiyle */
  const kalan = (soz: string) => turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}": ${soz.slice(Math.max(0, soz.indexOf(t) - 60), soz.indexOf(t) + 60)}`);
  const bildirimSozu = (r: OlaySonucu) => (r.bildirimler as (OlaySonucu["bildirimler"][number] & { dugme?: string })[]).map((b) => [b.metin, b.aciklama, b.dugme].filter(Boolean).join(" ")).join(" ");

  test("İngilizcede Türkçe söz yok: metinler, parçalar, dokunuşlar, sayfa", () => {
    const kusur: string[] = [];
    const bak = (ad: string, soz: string) => kalan(soz).forEach((k) => kusur.push(`${ad}: ${k}`));
    for (const [ad, x] of Object.entries(metinler.en)) bak(ad, JSON.stringify(x));
    for (const [ad, html] of Object.entries(cizimler.en)) bak(ad, ekranSozu(html));
    for (const [ad, r] of Object.entries(olaylar.en)) bak(ad, [ekranSozu(r.html), r.pencere && ekranSozu(r.pencere), bildirimSozu(r)].join(" "));
    for (const [ad, x] of Object.entries(sayfalar.en)) bak(ad, `${x.baslik} ${ekranSozu(x.html)}`);
    assert.deepEqual(kusur, []);
  });

  test("sayfa dili çevresine verir: öbür kartların sunucu bileşenleri dili alır, istemci kartları DilKoku'nun altında", () => {
    const dilAlan = ["AsistanCard", "BackfillCard", "ClosedPeriodCard", "DatabaseCard", "ErrorLogCard", "IngredientListCards", "InvoiceCategoriesCard", "JobsCard", "PackageCard", "PhotoReadingCard"];
    for (const dil of DILLER) for (const ad of dilAlan) assert.equal(sayfalar[dil]["bütün şubeler"].proplar[ad]?.dil, dil, `${ad}, ${dil}`);
  });

  test("giden değer dilden bağımsız: İngilizce yazımla girilen sayı Türkçesiyle aynı kaydedilir", () => {
    assert.ok(Object.values(olaylar.tr).filter((r) => r.gonderilen.length).length > 10);
    for (const [ad, r] of Object.entries(olaylar.en)) assert.deepEqual(r.gonderilen, olaylar.tr[ad].gonderilen, ad);
  });

  test("bölüm kimlikleri iki dilde aynı, her bölümün adı var", async () => {
    const { SETTINGS_SECTIONS } = await import("../src/app/panel/ayarlar/sections");
    const { ayarBolumuMetin } = await import("../src/app/panel/ayarlar/sayfa-metin");
    const kimlikler = (html: string) => [...html.matchAll(/\s(?:id|href)="([^"]+)"/g)].map((m) => m[1]);
    for (const ad of Object.keys(SAYFALAR)) assert.deepEqual(kimlikler(sayfalar.en[ad].html), kimlikler(sayfalar.tr[ad].html), ad);
    const idler = SETTINGS_SECTIONS.map((x) => x.id).sort();
    for (const dil of DILLER) {
      const adlar = ayarBolumuMetin(dil) as Record<string, string>;
      assert.deepEqual(Object.keys(adlar).sort(), idler, dil);
      assert.equal(new Set(Object.values(adlar)).size, idler.length, "iki bölüm aynı adı taşımaz");
    }
  });

  test("İngilizcenin ana sözleri", () => {
    const soz = (html: string) => okunanSozler(html).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
    const sayfa = sayfalar.en["bütün şubeler"];
    assert.equal(sayfa.baslik, "Settings");
    for (const x of [
      "Rates, units and connections; the effect shows right below when you change something.", "Manage users", "Open branches", "Light or dark theme.",
      "Changes sync by themselves; a menu price changed in the panel is written to the website.", "Karaoke bookings Connected", "Last backup: 12 November 2026 09:15 · Person Two · 1.2 MB · without documents", "Asil admin panel",
    ]) assert.ok(soz(sayfa.html).includes(x), x);
    const form = soz(olaylar.en["form, etkisi açık"].html);
    for (const x of ["Effect before you save", "Products with a new status", "Gross profit, ", "Daily break-even in a normal month", "Not saved · 26 products change status", "Hide effect", "Discard", "Save"]) assert.ok(form.includes(x), x);
    for (const x of ["VAT rate on sales", "Target cost ratio (food cost)", "Wastage allowance", "Meal card days per month", "Publish the menu", "Enter percentages as numbers: 10 for 10%."]) assert.ok(soz(cizimler.en.form).includes(x), x);
    assert.ok(soz(sayfalar.en["şube seçili"].html).includes("2 connections have an error"));
    assert.ok(soz(sayfalar.en["yabancı kafe seçili"].html).includes("1 connection has an error"));
    assert.ok(soz(sayfalar.en["şube seçili"].html).includes("25.11.2026 09:20: The website didn’t answer within 8 seconds"), "sitenin saklanan hatası okuyanın dilinde");
    assert.ok(soz(sayfalar.en["sınırlı yönetici, ana işletme"].html).includes("Export · South (.xlsx)") && soz(sayfalar.en["sınırlı yönetici, ana işletme"].html).includes("All my branches (.xlsx)"));
    assert.deepEqual(olaylar.en["form, oran kaydedildi, geri alındı"].bildirimler.map((b) => b.metin), ["Settings saved; all figures updated", "The previous values are back"]);
    assert.deepEqual(olaylar.en["kategori iki kez"].bildirimler.map((b) => b.metin), ["“COFFEE” is there twice"]);
  });

  test("işlem geçmişinde eşleşen yoksa kayıtların Türkçe olduğu söylenir", async () => {
    const { islemGecmisiKartiMetin } = await import("../src/app/panel/ayarlar/form-metin");
    assert.match(islemGecmisiKartiMetin("en").eslesenYokNe, /Entries are kept in Turkish, so search with Turkish words\.$/);
  });

  test("işlem geçmişi: adreste aralığın iki ucu varsa 'Daha eski kayıtlar' o arama ve aralıkla açılır (içgörünün bağlantısı); şube seçimi adresten düşene dek bekler", async () => {
    const ac = async (adres: string) => {
      delete kartProplari.OlderActivity;
      const html = await gecmisSuzgeci("tr", adres);
      assert.equal(html.includes('data-kart="OlderActivity"'), Boolean(kartProplari.OlderActivity), adres);
      return kartProplari.OlderActivity?.initial ?? null;
    };
    const baglanti = "ara=T%C3%BCkendi%20Tiramisu&bas=2026-10-29&bit=2026-11-25";
    assert.deepEqual(await ac(baglanti), { ara: "Tükendi Tiramisu", tur: "", bas: "2026-10-29", bit: "2026-11-25" });
    // Kayıtlar çerezdeki şubeyle okunur: seçici ?sube='yi benimseyip adresten düşürmeden istenirse önceki şubenin kayıtları gelirdi
    assert.equal(await ac(`${baglanti}&sube=north`), null);
    for (const adres of ["", "ara=latte", "ara=latte&bas=2026-10-29", "bit=2026-11-25"]) assert.equal(await ac(adres), null, adres);
  });

  test("veri yazıldığı gibi: kategori, kişi, şube adı ve kayıttaki işlem metni iki dilde aynı", () => {
    for (const dil of DILLER) {
      const gecmis = okunanSozler(cizimler[dil].geçmiş);
      for (const x of ["Satış KDV: %10 → %20", "Otomatik yedek alındı", "Fatura eklendi", "Person Two"]) assert.ok(gecmis.includes(x), `${dil}: ${x}`);
      for (const x of ["Coffee", "Cakes", "Tea"]) assert.ok(okunanSozler(cizimler[dil].kategoriler).includes(x), `${dil}: ${x}`);
      assert.ok(okunanSozler(sayfalar[dil]["şube seçili"].html).includes("North"), dil);
    }
    // Kayıt metninin dili İngilizce ekranda işaretli, Türkçe ekranda gereksiz işaret yok
    assert.match(cizimler.en.geçmiş, /lang="tr"[^>]*>Otomatik yedek alındı</);
    assert.doesNotMatch(cizimler.tr.geçmiş, /lang="tr"/);
  });

  test("dil form açıkken değişince kutular yeni dilde yazılır, sayı aynı kalır; okunamayan yazım olduğu gibi, iki türlü okunan boşalır", async () => {
    const { ALL_FIELDS, parseField, textsOf, yazimiCevir, yazimlariCevir } = await import("../src/app/panel/ayarlar/fields");
    const { ayarlar } = await import("./helpers/ayarlar-form-cizimleri");
    const st = ayarlar({ komisyon: 0.025, kartOrani: 0.8565, potMl: 1800, mealCardDaily: 330.5 });
    // El değmemiş form: kayıtlı değerin yeni dildeki yazımı
    for (const [a, b] of [["tr", "en"], ["en", "tr"]] as const) assert.deepEqual(yazimlariCevir(textsOf(st, a), st, a, b), textsOf(st, b));
    const yazilan = { ...textsOf(st, "tr"), kdv: "12,5", potMl: "2.000", shotTek: "abc", pompa: "" };
    const en = yazimlariCevir(yazilan, st, "tr", "en");
    assert.deepEqual([en.kdv, en.shotTek, en.pompa], ["12.5", "abc", ""]);
    for (const f of ALL_FIELDS) assert.equal(parseField(en[f.key], f.kind, "en"), parseField(yazilan[f.key], f.kind, "tr"), f.key);
    // Üç ondalıklı sayı yeni dilde de tek türlü okunur
    for (const [metin, a, b] of [["1,125", "tr", "en"], ["1,250.125", "en", "tr"], ["12,375", "tr", "en"]] as const)
      assert.equal(parseField(yazimiCevir(metin, "num", a, b), "num", b), parseField(metin, "num", a), metin);
    // İngilizcede "1.250" iki türlü okunur; Türkçede sorulmadan bin iki yüz elli olurdu: kutu boşalır, alan yeniden sorar
    assert.equal(yazimiCevir("1.250", "num", "en", "tr"), "");
    // Virgülle yazılan ondalığın Türkçesi tek türlü okunur: kutu boşalmaz
    assert.equal(parseField(yazimiCevir("330,5", "num", "en", "tr"), "num", "tr"), 330.5);
    assert.equal(parseField(yazimiCevir("20,5", "pct", "en", "tr"), "pct", "tr"), 0.205);
  });

  test("Maaş kartı: dil değişince elle girilen SGK oranı silinmez (boş kutu kural tablosu demek)", async () => {
    const p = await ayarlarParcalari();
    const kos = async (yazi: string) => {
      const yap = (d: Parameters<Olay[1]>[0]) => (d.yaz("s-bordro-sgk", yazi), d.dilDegis("tr"), d.bas(1), d.s.bekle());
      const r = await olaylariKur(p, { x: ["bordro, elle değerli, destekli", yap, TAMAM({ changes: [] })] }).x("en");
      return { html: r.html, oran: r.gonderilen.map((g) => (g.arg[0] as { sgkEmployer: number | null }).sgkEmployer) };
    };
    const r = await kos("20,5");
    assert.deepEqual(r.oran, [0.205]);
    assert.ok(/<input[^>]*id="s-bordro-sgk"[^>]*>/.exec(r.html)?.[0].includes('value="20,5"'), r.html);
    // Bilerek boşaltılan kutu boş kalır: kural tablosuna döner
    assert.deepEqual((await kos("")).oran, [null]);
  });
});
