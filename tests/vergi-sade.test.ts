// Sade Vergi bölümünün saf kuralları (şartname: vergi-spec.md; değerler ve rakam tablosu vergi haritasının §3 ve §5(f)):
// 2026 değerlerinin dosyası ve yıl etiketi, kâr vergisi (şahısta ücret dışı tarife, kurumda %25, asgari %10), geçici
// vergi ve yıllık beyanda kalan, kâr payı stopajı, KDV devreden zinciri, VUK 18'e göre takvim ve Ödemeler'deki karşılığı,
// şirket tipinin okunması (bozuk → null) ve birleştirerek yazılması, kartların rakamsız durumu ve 100 ₺ yuvarlaması;
// yurt dışı hizmetin KDV-2'si, takvim satırlarının Ödemeler şablonları, doğrulanmamış oranın çekincesi ve kart
// satırlarının dl yapısı. Veritabanındaki sınama: tests/vergi-sade-db.test.ts. Çalıştırma: npx tsx --test tests/vergi-sade.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { KartSatirlari } from "../src/app/panel/vergi/kart-satirlari";
import { mergePayrollSettings, parsePayrollSettings } from "../src/lib/bordro/settings";
import { PRESET_CARD_META, presetByKey, presetCardKeys, presetDraft, presetFirstDate, REMINDER_PRESETS, TAX_LINK_PRESETS } from "../src/lib/reminders";
import {
  asgariDurumu,
  beyandaKalan,
  geciciDonemler,
  gelirVergisi,
  ikiTaksit,
  karPayiStopaji,
  kdvZinciri,
  oranliVergi,
  yuzlukYuvarla,
} from "../src/lib/vergi/hesap";
import { donemAySayisi, karYiliOf, kdv2Aylari, kdv2Etiketi, oranMetni, SIRKET_TIPINI_SECIN, TAHMIN_NOTU, vergiEkrani, type VergiGirdisi } from "../src/lib/vergi/kartlar";
import { kaynakBekleyenler, tahminiYilNotu, VERGI_KURALLARI, vergiKurallari } from "../src/lib/vergi/kurallar";
import { KURALLAR_2026 } from "../src/lib/vergi/kurallar-2026";
import {
  BOS_SIRKET_AYARI,
  mergeSirketAyari,
  parseSirketAyari,
  sirketAyariDegisiklikleri,
  sirketAyariOf,
  sirketAyariSorunu,
  SIRKET_TIPLERI,
  type SirketAyari,
} from "../src/lib/vergi/sirket";
import {
  ayiKarsilar,
  aylikGun,
  geciciGun,
  hatirlaticiTuru,
  odemelereEkleHref,
  SABLON,
  sonBitenCeyrek,
  type TakvimTuru,
  vergiTakvimi,
  vukSonGun,
  yillikGun,
} from "../src/lib/vergi/takvim";

const K = KURALLAR_2026;
const tarife = K.gelirTarifesi.deger;

describe("kurallar-2026", () => {
  test("yıl etiketi; dosyası olmayan yıl son bilinen yılın değerleriyle ve tahmini", () => {
    assert.equal(K.yil, 2026);
    assert.deepEqual(Object.keys(VERGI_KURALLARI), ["2026"]);
    assert.equal(vergiKurallari(2026).kurallar, K);
    assert.equal(vergiKurallari(2026).tahmini, false);
    assert.equal(vergiKurallari(2027).kurallar.yil, 2026);
    assert.equal(vergiKurallari(2027).tahmini, true);
    assert.equal(vergiKurallari(2025).kurallar.yil, 2026, "bilinen ilk yıldan önce ilk yıl");
    assert.equal(tahminiYilNotu(2026), null);
    assert.equal(tahminiYilNotu(2027), "2027 vergi değerleri henüz girilmedi (2026 ile hesaplanıyor).");
  });

  test("değerler haritanın §3'ündeki gibi; her değerin kaynağı https ve doğrulama işareti var", () => {
    assert.deepEqual(
      tarife.map((b) => [b.upTo, b.rate]),
      [
        [190000, 0.15],
        [400000, 0.2],
        [1000000, 0.27],
        [5300000, 0.35],
        [null, 0.4],
      ],
    );
    assert.equal(K.kurumlarOrani.deger, 0.25);
    assert.deepEqual(K.asgariKurumlar.deger, { oran: 0.1, muafDonem: 3 });
    assert.equal(K.geciciKurum.deger, 0.25);
    assert.equal(K.geciciSahis.deger, 0.15);
    assert.equal(K.karPayiStopaji.deger, 0.15);
    assert.deepEqual(
      [K.gunler.kdv1.deger, K.gunler.kdv2.deger, K.gunler.muhtasar.deger, K.gunler.gecici.deger, K.gunler.kurumlarAyi.deger],
      [28, 25, 26, 17, 4],
    );
    assert.deepEqual(K.gunler.gelirAylari.deger, { beyan: 3, taksitler: [3, 7] });
    const hepsi: { kaynaklar: readonly { url: string }[]; dogrulama: string }[] = [
      K.gelirTarifesi,
      K.kurumlarOrani,
      K.asgariKurumlar,
      K.geciciKurum,
      K.geciciSahis,
      K.karPayiStopaji,
      ...Object.values(K.gunler),
    ];
    for (const d of hepsi) {
      assert.ok(d.kaynaklar.length > 0, "kaynaksız değer");
      for (const k of d.kaynaklar) assert.match(k.url, /^https?:\/\//, k.url);
      assert.ok(["doğrulandı", "muhtemel", "doğrulanamadı"].includes(d.dogrulama), `işaret: ${d.dogrulama}`);
    }
  });

  test("kaynak bekleyenler: şahsın geçici vergi oranı (muhtemel) ve SGK prim günü (doğrulanamadı)", () => {
    assert.deepEqual(kaynakBekleyenler(K), [
      { yol: "geciciSahis", dogrulama: "muhtemel" },
      { yol: "gunler.sgk", dogrulama: "doğrulanamadı" },
    ]);
  });
});

describe("kâr vergisi (harita §5(f) rakam tablosu)", () => {
  const tablo: [number, number, number, number][] = [
    [300_000, 50_500, 75_000, 30_000],
    [1_000_000, 232_500, 250_000, 100_000],
    [3_000_000, 932_500, 750_000, 300_000],
    [6_000_000, 2_017_500, 1_500_000, 600_000],
  ];
  for (const [kar, sahis, kurum, asgari] of tablo) {
    test(`${kar.toLocaleString("tr-TR")} ₺ kâr`, () => {
      assert.equal(gelirVergisi(kar, tarife), sahis, "şahıs, ücret dışı tarife");
      assert.equal(oranliVergi(kar, K.kurumlarOrani.deger), kurum, "limited / anonim %25");
      assert.equal(oranliVergi(kar, K.asgariKurumlar.deger.oran), asgari, "asgari %10");
      assert.ok(kurum > asgari, "bu veriyle asgari bağlamaz");
    });
  }
  test("kâr yoksa (≤ 0) vergi 0", () => {
    for (const kar of [0, -1, -250_000]) {
      assert.equal(gelirVergisi(kar, tarife), 0, `şahıs ${kar}`);
      assert.equal(oranliVergi(kar, 0.25), 0, `kurum ${kar}`);
      assert.equal(oranliVergi(kar, 0.1), 0, `asgari ${kar}`);
      assert.equal(karPayiStopaji(kar, 0.15), 0, `stopaj ${kar}`);
    }
  });

  test("asgari kurumlar vergisi muafiyeti: ilk kez kuruluş yılı dahil 3 hesap dönemi; devirde yok; yanıtsızsa bilinmiyor", () => {
    assert.deepEqual(asgariDurumu(2026, "ilk", 2026, 3), { durum: "muaf", muafSon: 2028 });
    assert.deepEqual(asgariDurumu(2028, "ilk", 2026, 3), { durum: "muaf", muafSon: 2028 });
    assert.deepEqual(asgariDurumu(2029, "ilk", 2026, 3), { durum: "uygulanir", muafSon: 2028 });
    assert.equal(asgariDurumu(2026, "devir", 2026, 3).durum, "uygulanir");
    assert.equal(asgariDurumu(2026, null, 2026, 3).durum, "bilinmiyor");
  });
});

describe("geçici vergi ve yıllık beyan (harita §5(f))", () => {
  const kumulatif = [200_000, 500_000, 800_000, 1_000_000];
  test("şahıs %15: 30.000 / 45.000 / 45.000 / 30.000; yıllık 232.500 − 150.000 = 82.500, iki taksit 41.250", () => {
    const d = geciciDonemler(kumulatif, K.geciciSahis.deger);
    assert.deepEqual(
      d.map((x) => x.odenecek),
      [30_000, 45_000, 45_000, 30_000],
    );
    assert.deepEqual(
      d.map((x) => x.onceki),
      [0, 30_000, 75_000, 120_000],
    );
    const odenen = d.reduce((s, x) => s + x.odenecek, 0);
    assert.equal(odenen, 150_000);
    const kalan = beyandaKalan(gelirVergisi(1_000_000, tarife), odenen);
    assert.equal(kalan, 82_500);
    assert.deepEqual(ikiTaksit(kalan), [41_250, 41_250]);
    assert.deepEqual(ikiTaksit(0.03), [0.02, 0.01], "tek kuruş ikinci taksitte eksik kalır");
  });

  test("limited %25: 50.000 / 75.000 / 75.000 / 50.000; Nisan'da 0; kâr payı 750.000 → 112.500", () => {
    const d = geciciDonemler(kumulatif, K.geciciKurum.deger);
    assert.deepEqual(
      d.map((x) => x.odenecek),
      [50_000, 75_000, 75_000, 50_000],
    );
    assert.equal(beyandaKalan(oranliVergi(1_000_000, 0.25), 250_000), 0);
    assert.equal(karPayiStopaji(750_000, K.karPayiStopaji.deger), 112_500);
  });

  test("kâr düşerse dönemin tahmini eksiye düşmez; sonraki dönemde önceki ödemeler düşülür", () => {
    const d = geciciDonemler([200_000, 100_000, 400_000], 0.15);
    assert.deepEqual(
      d.map((x) => x.odenecek),
      [30_000, 0, 30_000],
    );
    assert.equal(d[2].onceki, 30_000);
    assert.equal(beyandaKalan(10_000, 30_000), 0, "fazla ödenen beyanda kalanı eksiye düşürmez");
  });
});

describe("KDV devreden zinciri (harita §5(f))", () => {
  test("satış 100.000 − alış 60.000 → 40.000", () => {
    const [a] = kdvZinciri([{ month: "2026-10", satis: 100_000, alis: 60_000 }]);
    assert.deepEqual(a, { month: "2026-10", satis: 100_000, alis: 60_000, devredenOnceki: 0, odenecek: 40_000, devreden: 0 });
  });
  test("alış 130.000 → ödenecek 0, devreden 30.000; ertesi ay 100.000 − 60.000 − 30.000 → 10.000", () => {
    const z = kdvZinciri([
      { month: "2026-10", satis: 100_000, alis: 130_000 },
      { month: "2026-11", satis: 100_000, alis: 60_000 },
    ]);
    assert.deepEqual(
      z.map((x) => [x.devredenOnceki, x.odenecek, x.devreden]),
      [
        [0, 0, 30_000],
        [30_000, 10_000, 0],
      ],
    );
  });
  test("100 ₺'ye yuvarlama (eksi sıfır yok)", () => {
    assert.equal(yuzlukYuvarla(40_049.99), 40_000);
    assert.equal(yuzlukYuvarla(40_050), 40_100);
    assert.equal(yuzlukYuvarla(-20), 0);
    assert.ok(!Object.is(yuzlukYuvarla(-20), -0), "eksi sıfır");
  });
});

describe("takvim (VUK 18)", () => {
  test("harita §5(f): Kasım 2026 MPHB 26.12 Cumartesi → 28.12; KDV-1 28.12; KDV-2 25.12; 2026/4 geçici 17.02.2027", () => {
    const mphb = vukSonGun(aylikGun("2026-11", K.gunler.muhtasar.deger));
    assert.deepEqual([mphb.nominal, mphb.tarih, mphb.kaydi], ["2026-12-26", "2026-12-28", true]);
    assert.equal(mphb.neden, "26 Aralık Cumartesi");
    assert.deepEqual(vukSonGun(aylikGun("2026-11", K.gunler.kdv1.deger)), { tarih: "2026-12-28", nominal: "2026-12-28", kaydi: false, neden: null });
    assert.equal(vukSonGun(aylikGun("2026-11", K.gunler.kdv2.deger)).tarih, "2026-12-25");
    assert.equal(vukSonGun(geciciGun(2026, 4, 17)).tarih, "2027-02-17");
    assert.equal(geciciGun(2026, 3, 17), "2026-11-17");
    assert.equal(geciciGun(2026, 1, 17), "2026-05-17");
  });
  test("şahsın 2. taksidi 31.07.2027 Cumartesi → 02.08.2027; KV 30.04.2027; beyan 31.03.2027", () => {
    const t2 = vukSonGun(yillikGun(2026, 7));
    assert.deepEqual([t2.nominal, t2.tarih], ["2027-07-31", "2027-08-02"]);
    assert.deepEqual(vukSonGun(yillikGun(2026, 4)), { tarih: "2027-04-30", nominal: "2027-04-30", kaydi: false, neden: null });
    assert.equal(vukSonGun(yillikGun(2026, 3)).tarih, "2027-03-31");
  });
  test("resmî tatil ve bayram kaydırır, arife kaydırmaz; tablonun ötesinde kapsam notu", () => {
    const cumhuriyet = vukSonGun("2026-10-29");
    assert.equal(cumhuriyet.tarih, "2026-10-30");
    assert.match(cumhuriyet.neden ?? "", /Cumhuriyet Bayramı/);
    assert.equal(vukSonGun("2026-10-28").kaydi, false, "arife iş günü");
    assert.equal(vukSonGun("2026-05-27").tarih, "2026-06-01", "Kurban Bayramı ve hafta sonu");
    const yilbasi = vukSonGun("2029-01-01");
    assert.equal(yilbasi.tarih, "2029-01-02");
    assert.equal(yilbasi.neden, "tatil listesi 2028'de bitiyor");
  });
  test("son biten çeyrek: Ocak–Mart'ta geçen yılın 4. dönemi", () => {
    assert.deepEqual(sonBitenCeyrek("2026-11-25"), { yil: 2026, ceyrek: 3 });
    assert.deepEqual(sonBitenCeyrek("2027-02-10"), { yil: 2026, ceyrek: 4 });
    assert.deepEqual(sonBitenCeyrek("2026-04-01"), { yil: 2026, ceyrek: 1 });
  });

  const hat = (title: string, dueDate: string, repeat: "none" | "monthly" | "quarterly" | "yearly", active = true) => ({ kind: "vergi" as const, title, dueDate, repeat, active, muhtasarRolu: null });

  test("60 günün satırları: aylık beyannameler; şirket tipiyle geçici vergi; Ödemeler'de var ya da şablonla ekle", () => {
    const satirlar = vergiTakvimi({
      today: "2027-01-10",
      gun: 60,
      sirketTipi: "limited",
      kdv2Aylari: ["2026-12", "2027-01"],
      kurallar: K,
      hatirlaticilar: [hat("KDV beyannamesi ve ödemesi", "2027-01-28", "monthly"), hat("Geçici vergi beyanı ve ödemesi", "2026-11-17", "quarterly"), hat("Muhtasar", "2026-12-26", "monthly", false)],
      tutarlar: { "kdv1:2026-12": 40_000 },
    });
    assert.deepEqual(
      satirlar.map((r) => `${r.key} ${r.gun.tarih}`),
      ["kdv2:2026-12 2027-01-25", "muhtasar:2026-12 2027-01-26", "kdv1:2026-12 2027-01-28", "gecici:2026-4 2027-02-17", "kdv2:2027-01 2027-02-25", "muhtasar:2027-01 2027-02-26", "kdv1:2027-01 2027-03-01"],
    );
    const by = Object.fromEntries(satirlar.map((r) => [r.key, r]));
    assert.equal(by["kdv1:2026-12"].tutar, 40_000);
    assert.equal(by["muhtasar:2026-12"].tutar, null);
    assert.equal(by["kdv1:2026-12"].odemelerde, true);
    assert.equal(by["kdv1:2026-12"].href, "/panel/hatirlaticilar");
    assert.equal(by["gecici:2026-4"].odemelerde, true, "üç aylık hatırlatıcı Şubat'ı karşılar");
    assert.equal(by["muhtasar:2026-12"].odemelerde, false, "etkin olmayan hatırlatıcı sayılmaz");
    assert.equal(by["muhtasar:2026-12"].href, "/panel/hatirlaticilar?yeni=muhtasar");
    assert.equal(by["kdv2:2026-12"].odemelerde, false, "KDV hatırlatıcısı KDV-2'yi karşılamaz");
    assert.equal(by["kdv2:2026-12"].href, "/panel/hatirlaticilar?yeni=kdv2", "KDV-2 kendi şablonuyla açılır");
    assert.match(by["kdv1:2027-01"].gunMetni, /^1 Mart Pazartesi \(28 Şubat Pazar yerine\)$/);
  });

  test("şirket tipi seçilmemişken geçici ve yıllık vergi satırı yok; KDV-2 yalnız tevkifatla", () => {
    const satirlar = vergiTakvimi({ today: "2027-01-10", gun: 60, sirketTipi: null, kdv2Aylari: [], kurallar: K, hatirlaticilar: [] });
    assert.ok(satirlar.every((r) => r.tur === "kdv1" || r.tur === "muhtasar"), satirlar.map((r) => r.key).join(", "));
  });

  test("şahısta yıllık gelir vergisi satırları; kurumda kurumlar vergisi", () => {
    const sahis = vergiTakvimi({ today: "2027-03-15", gun: 60, sirketTipi: "sahis", kdv2Aylari: [], kurallar: K, hatirlaticilar: [hat("Yıllık gelir vergisi", "2027-03-31", "yearly")] });
    const gelir = sahis.find((r) => r.key === "gelir1:2026");
    assert.ok(gelir, "Mart sonu beyan ve 1. taksit satırı yok");
    assert.equal(gelir.gun.tarih, "2027-03-31");
    assert.equal(gelir.odemelerde, true);
    assert.ok(!sahis.some((r) => r.tur === "kurumlar"), "şahısta kurumlar vergisi satırı");
    const kurum = vergiTakvimi({ today: "2027-03-15", gun: 60, sirketTipi: "anonim", kdv2Aylari: [], kurallar: K, hatirlaticilar: [] });
    const kv = kurum.find((r) => r.key === "kurumlar:2026");
    assert.ok(kv, "Nisan sonu kurumlar vergisi satırı yok");
    assert.equal(kv.href, "/panel/hatirlaticilar?yeni=kv");
    assert.ok(!kurum.some((r) => r.tur === "gelir1" || r.tur === "gelir2"), "kurumda gelir vergisi satırı");
  });

  test("hatırlatıcının ayı: tekrarlamayan aynı ay, yıllık aynı ay, üç aylık aynı döngü", () => {
    assert.equal(ayiKarsilar({ dueDate: "2026-12-28", repeat: "none" }, "2026-12-28"), true);
    assert.equal(ayiKarsilar({ dueDate: "2026-12-28", repeat: "none" }, "2027-01-28"), false);
    assert.equal(ayiKarsilar({ dueDate: "2027-04-30", repeat: "yearly" }, "2028-04-30"), true);
    assert.equal(ayiKarsilar({ dueDate: "2027-04-30", repeat: "yearly" }, "2028-03-31"), false);
    assert.equal(ayiKarsilar({ dueDate: "2026-11-17", repeat: "quarterly" }, "2027-05-17"), true);
    assert.equal(ayiKarsilar({ dueDate: "2026-11-17", repeat: "quarterly" }, "2027-04-17"), false);
    assert.equal(odemelereEkleHref("gecici"), "/panel/hatirlaticilar?yeni=gecici");
  });

  test("Ödemeler'e ekle: her türün şablonu var (KDV-2 ve yıllık gelir vergisi yalnız bağlantıyla), başlığı türünü tutar", () => {
    const turler = Object.keys(SABLON) as TakvimTuru[];
    assert.deepEqual(turler, ["kdv1", "kdv2", "muhtasar", "gecici", "kurumlar", "gelir1", "gelir2"]);
    for (const tur of turler) {
      const p = presetByKey(SABLON[tur]);
      assert.ok(p, `${tur}: şablon yok, ekleme formu açılmaz`);
      assert.equal(odemelereEkleHref(tur), `/panel/hatirlaticilar?yeni=${SABLON[tur]}`, tur);
      assert.ok(hatirlaticiTuru({ ...p, muhtasarRolu: null }, tur), `${tur}: şablonun başlığı (${p.title}) türünü tutmuyor`);
    }
    // Bağlantı şablonları kartlı şablonlara karışmaz (gelir vergisi kartı şirket tipine göre çıkar, presetCardKeys);
    // anahtarlar çakışmaz
    assert.deepEqual(
      TAX_LINK_PRESETS.map((p) => p.key),
      ["kdv2", "gelir1", "gelir2"],
    );
    for (const p of TAX_LINK_PRESETS) assert.ok(!REMINDER_PRESETS.some((x) => x.key === p.key), `${p.key} kartlı şablonlarda da var`);
    assert.equal(presetByKey("ozel"), null);
    assert.equal(presetByKey("yok"), null);
    // Günler haritanın §3'ü: KDV-2 izleyen ayın 25'i; gelir vergisi Mart ve Temmuz sonu
    const ilk = (key: string) => presetDraft(presetByKey(key)!, "2026-12-13").dueDate;
    assert.deepEqual(
      [ilk("kdv2"), ilk("gelir1"), ilk("gelir2")],
      ["2026-12-25", "2027-03-31", "2027-07-31"],
    );
  });

  test("Ödemeler'in şablon kartları şirket tipine göre: şahısta gelir vergisi, kurumda kurumlar vergisi, tip yoksa bugünkü liste", () => {
    const bugunku = ["kdv", "muhtasar", "sgk", "gecici", "maas", "kira", "abonelik", "kv", "ctv1", "ctv2", "ilan"];
    // Tip seçilmemiş: panel tipi tahmin etmez, kartlar bugünkü gibi
    assert.deepEqual(presetCardKeys(null), bugunku);
    // Limited ve anonim: kurumlar vergisi var, gelir vergisi yok (liste bugünkü)
    assert.deepEqual(presetCardKeys("limited"), bugunku);
    assert.deepEqual(presetCardKeys("anonim"), bugunku);
    // Şahıs: kurumlar vergisi yok; gelir vergisinin iki taksidi geçici verginin hemen ardında
    assert.deepEqual(presetCardKeys("sahis"), ["kdv", "muhtasar", "sgk", "gecici", "gelir1", "gelir2", "maas", "kira", "abonelik", "ctv1", "ctv2", "ilan"]);
    // Her kartın şablonu ve adı var; gelir vergisi kartının adı bağlantı şablonunun adı, ilk günleri Mart ve Temmuz sonu
    for (const tip of [null, ...SIRKET_TIPLERI]) {
      for (const key of presetCardKeys(tip)) {
        assert.ok(presetByKey(key), `${tip}/${key}: şablon yok`);
        assert.ok(PRESET_CARD_META[key]?.label, `${tip}/${key}: kart adı yok`);
      }
    }
    assert.deepEqual(PRESET_CARD_META.gelir1, { label: "Gelir vergisi 1. taksit", category: "vergi" });
    assert.deepEqual(PRESET_CARD_META.gelir2, { label: "Gelir vergisi 2. taksit", category: "vergi" });
    assert.equal(PRESET_CARD_META.kv.label, "Kurumlar vergisi");
    assert.equal(presetFirstDate(presetByKey("gelir1")!, "2026-12-14"), "2027-03-31");
    assert.equal(presetFirstDate(presetByKey("gelir2")!, "2026-12-14"), "2027-07-31");
    // Liste her çağrıda yeni: süzgeç ortak sırayı bozmaz
    presetCardKeys("sahis").push("x");
    assert.deepEqual(presetCardKeys(null), bugunku);
    // `?yeni=gelir1` bağlantısı tipten bağımsız açılır (şablon anahtarı presetByKey ile çözülür, kart listesine bakmaz)
    for (const key of ["gelir1", "gelir2", "kdv2", "kv"]) assert.ok(presetByKey(key), key);
  });

  test("şablondan eklenen hatırlatıcı satırı 'Ödemeler'de var' yapar; başka türün şablonu karşılamaz", () => {
    const hatirlatici = (key: string, today: string) => {
      const d = presetDraft(presetByKey(key)!, today);
      return { kind: d.kind, title: d.title, dueDate: d.dueDate, repeat: d.repeat, active: true, muhtasarRolu: null };
    };
    const satirlar = (today: string, keys: string[]) =>
      Object.fromEntries(
        vergiTakvimi({ today, gun: 60, sirketTipi: "sahis", kdv2Aylari: ["2026-11"], kurallar: K, hatirlaticilar: keys.map((k) => hatirlatici(k, today)) }).map((r) => [r.key, r]),
      );
    const kdv2 = satirlar("2026-12-13", ["kdv2"]);
    assert.equal(kdv2["kdv2:2026-11"]?.odemelerde, true, "KDV-2 şablonu KDV-2 satırını karşılamadı");
    assert.equal(kdv2["kdv2:2026-11"]?.href, "/panel/hatirlaticilar", "karşılanan satır Ödemeler'e gider");
    assert.equal(kdv2["kdv1:2026-11"]?.odemelerde, false, "KDV-2 şablonu KDV satırını karşıladı");
    assert.equal(satirlar("2026-12-13", ["kdv"])["kdv2:2026-11"]?.odemelerde, false, "KDV şablonu KDV-2 satırını karşıladı");
    assert.equal(satirlar("2027-03-01", ["gelir1"])["gelir1:2026"]?.odemelerde, true, "1. taksit şablonu Mart satırını karşılamadı");
    assert.equal(satirlar("2027-06-15", ["gelir1"])["gelir2:2026"]?.odemelerde, false, "1. taksit şablonu Temmuz satırını karşıladı");
    assert.equal(satirlar("2027-06-15", ["gelir2"])["gelir2:2026"]?.odemelerde, true, "2. taksit şablonu Temmuz satırını karşılamadı");
  });
});

describe("şirket tipi ayarı", () => {
  test("bozuk ya da eksik alan null'a düşer; tip uydurulmaz", () => {
    for (const v of [undefined, null, "limited", 3, [], { companyType: "kooperatif", firstActivity: "evet", foundedYear: "2026" }, { companyType: null, foundedYear: 2026.5 }]) {
      assert.deepEqual(parseSirketAyari(v), BOS_SIRKET_AYARI, JSON.stringify(v) ?? "undefined");
    }
    assert.deepEqual(parseSirketAyari({ companyType: "anonim", firstActivity: "ilk", foundedYear: 2026, periodStart: "2026-06-25" }), { companyType: "anonim", firstActivity: "ilk", foundedYear: 2026 });
    assert.deepEqual(parseSirketAyari({ companyType: "sahis", firstActivity: "devir", foundedYear: 1800 }), { companyType: "sahis", firstActivity: "devir", foundedYear: null });
  });

  test("ekrandan gelen değerin sorunu", () => {
    const today = "2026-12-13";
    assert.equal(sirketAyariSorunu({ companyType: "sahis" }, today), null);
    assert.equal(sirketAyariSorunu({ companyType: null }, today), null);
    assert.equal(sirketAyariSorunu({ companyType: "limited", firstActivity: "devir" }, today), null);
    assert.equal(sirketAyariSorunu({ companyType: "limited", firstActivity: "ilk", foundedYear: 2026 }, today), null);
    assert.equal(sirketAyariSorunu({ companyType: "kooperatif" }, today), "Şirket tipi şahıs, limited ya da anonim olmalı");
    assert.equal(sirketAyariSorunu("x", today), "Şirket tipi okunamadı; sayfayı yenileyin");
    assert.equal(sirketAyariSorunu({ companyType: "anonim", firstActivity: "belki" }, today), "İlk kez kuruluş sorusu evet ya da hayır olmalı");
    assert.equal(sirketAyariSorunu({ companyType: "anonim", firstActivity: "ilk" }, today), "İlk kez kurulan şirketin kuruluş yılını yazın");
    assert.equal(sirketAyariSorunu({ companyType: "anonim", firstActivity: "ilk", foundedYear: 2027 }, today), "Kuruluş yılı 2026'den sonra olamaz");
    assert.equal(sirketAyariSorunu({ companyType: "anonim", firstActivity: "ilk", foundedYear: 1899 }, today), "Kuruluş yılı 1900'den önce olamaz");
    assert.equal(sirketAyariSorunu({ companyType: "anonim", foundedYear: "2026" }, today), "Kuruluş yılı bir yıl olmalı (ör. 2026)");
    // Kayıtlı yıl varsa "evet" yanıtı yılsız gelebilir
    assert.equal(sirketAyariSorunu({ companyType: "anonim", firstActivity: "ilk" }, today, { companyType: null, firstActivity: null, foundedYear: 2026 }), null);
  });

  test("şahısta soru ve yıl kayıtlı hâliyle kalır; kurumda verilen yazılır", () => {
    const once: SirketAyari = { companyType: "limited", firstActivity: "ilk", foundedYear: 2026 };
    assert.deepEqual(sirketAyariOf({ companyType: "sahis", firstActivity: "devir" }, once), { companyType: "sahis", firstActivity: "ilk", foundedYear: 2026 });
    assert.deepEqual(sirketAyariOf({ companyType: "anonim" }, once), { companyType: "anonim", firstActivity: "ilk", foundedYear: 2026 });
    assert.deepEqual(sirketAyariOf({ companyType: "anonim", firstActivity: "devir", foundedYear: null }, once), { companyType: "anonim", firstActivity: "devir", foundedYear: null });
  });

  test("birleştirerek yazım: bordro ve eski Vergi alanları korunur; bordronun yazımı da şirket tipini korur", () => {
    const eski = { periodStart: "2026-06-25", minWageSupport: true, overrides: { "sgk.isverenOran": { value: 0.18, note: "elle" } }, carriedLoss: { amount: 1000 }, muhtasarQuarterly: true };
    const yeni = mergeSirketAyari(eski, { companyType: "limited", firstActivity: "ilk", foundedYear: 2026 });
    assert.deepEqual(yeni, { ...eski, companyType: "limited", firstActivity: "ilk", foundedYear: 2026 });
    assert.deepEqual(parsePayrollSettings(yeni), parsePayrollSettings(eski), "bordro ayarı değişmedi");
    const bordro = mergePayrollSettings(yeni, { ...parsePayrollSettings(yeni), minWageSupport: false });
    assert.deepEqual(parseSirketAyari(bordro), { companyType: "limited", firstActivity: "ilk", foundedYear: 2026 }, "bordronun kaydı şirket tipini sildi");
    assert.deepEqual(mergeSirketAyari(null, BOS_SIRKET_AYARI), { companyType: null, firstActivity: null, foundedYear: null });
  });

  test("işlem geçmişi metinleri; değişmeyen alan yazılmaz", () => {
    assert.deepEqual(sirketAyariDegisiklikleri(BOS_SIRKET_AYARI, { companyType: "limited", firstActivity: "ilk", foundedYear: 2026 }), [
      "Şirket tipi: Seçilmedi → Limited şirket",
      "Şirket ilk kez kuruldu: yanıtsız → evet",
      "Kuruluş yılı: yok → 2026",
    ]);
    assert.deepEqual(sirketAyariDegisiklikleri({ companyType: "limited", firstActivity: "devir", foundedYear: null }, { companyType: "sahis", firstActivity: "devir", foundedYear: null }), [
      "Şirket tipi: Limited şirket → Şahıs şirketi",
    ]);
    assert.deepEqual(sirketAyariDegisiklikleri(BOS_SIRKET_AYARI, BOS_SIRKET_AYARI), []);
  });
});

describe("kartlar", () => {
  /** Ay ay kâr: 2026 Temmuz–Kasım (Kasım süren ay) */
  const karAylari = [
    { month: "2026-07", profit: 100_000 },
    { month: "2026-08", profit: 120_000 },
    { month: "2026-09", profit: 80_000 },
    { month: "2026-10", profit: 100_000 },
    { month: "2026-11", profit: 30_000 },
  ];
  const girdi = (sirket: Partial<SirketAyari> = {}, today = "2026-11-25"): VergiGirdisi => ({
    today,
    sirket: { ...BOS_SIRKET_AYARI, ...sirket },
    periodStart: "2026-06-25",
    kdvAylari: [
      { month: "2026-09", satis: 50_000, alis: 70_000, tevkifat: 0 },
      { month: "2026-10", satis: 60_049, alis: 10_000, tevkifat: 1_800 },
    ],
    karAylari,
    eksikAylar: ["2026-06"],
    maas: { gv: 10_120, dv: 1_530, sgk: 45_270, kisi: 3, stopaj: 32_000 },
    hatirlaticilar: [],
  });
  const kart = (e: ReturnType<typeof vergiEkrani>, key: string) => {
    const k = e.kartlar.find((x) => x.key === key);
    assert.ok(k, `${key} kartı yok`);
    return k;
  };

  test("şirket tipi seçilmemişken kâr ve geçici vergi rakamsız; KDV ve maaş rakamlı; ekranın notları", () => {
    const e = vergiEkrani(girdi());
    assert.deepEqual(
      e.kartlar.map((k) => k.key),
      ["kdv", "kar", "gecici", "maas"],
    );
    for (const key of ["kar", "gecici"]) {
      const k = kart(e, key);
      assert.equal(k.tutar, null, `${key}: rakam var`);
      assert.equal(k.rakamsiz, SIRKET_TIPINI_SECIN);
      assert.deepEqual(k.satirlar, []);
    }
    assert.equal(kart(e, "kdv").tutar, 30_000, "60.049 − 10.000 − 20.000 devreden = 30.049 → 30.000");
    assert.equal(kart(e, "maas").tutar, 43_700, "10.120 + 1.530 + 32.000 = 43.650 → 43.700");
    assert.equal(e.sirket.ad, "Seçilmedi");
    assert.equal(e.firmaNotu, "Firma geneli: Türk lirasıyla çalışan şubeler birlikte; yurt dışı şube dahil değil.");
    assert.equal(e.tahminNotu, TAHMIN_NOTU);
    assert.equal(e.tahminNotu, "Tahmin; kesin rakam muhasebecinizde.");
    for (const k of e.kartlar) assert.ok(k.nasil.length > 20, `${k.key}: nasıl hesaplandı boş`);
    assert.ok(e.takvim.notlar[0].startsWith("Şirket tipini seçince"), e.takvim.notlar[0]);
    assert.ok(!e.takvim.satirlar.some((r) => r.tur === "gecici"), "tip yokken geçici vergi satırı");
  });

  test("bozuk ayar null'a düşer ve kartlar rakamsız kalır", () => {
    const e = vergiEkrani({ ...girdi(), sirket: parseSirketAyari({ companyType: "Limited" }) });
    assert.equal(kart(e, "kar").tutar, null);
    assert.equal(kart(e, "gecici").rakamsiz, SIRKET_TIPINI_SECIN);
  });

  test("KDV kartı: zincir, 100 ₺ yuvarlama, KDV-2 ayrı satır ve son günü", () => {
    const k = kart(vergiEkrani(girdi()), "kdv");
    assert.equal(k.donem, "Ekim 2026");
    // Eylül: 50.000 − 70.000 → devreden 20.000; Ekim: 60.049 − 10.000 − 20.000 = 30.049 → 30.000
    assert.equal(k.tutar, 30_000);
    assert.deepEqual(
      k.satirlar.map((s) => [s.etiket, s.tutar]),
      [
        ["Satışların KDV'si", 60_000],
        ["Alışların KDV'si (fatura ve harcama)", 10_000],
        ["Önceki aydan devreden", 20_000],
        ["KDV-2 (tevkifat)", 1_800],
      ],
    );
    assert.deepEqual(
      k.sonGunler.map((s) => [s.etiket, s.tarih]),
      [
        ["KDV beyanı ve ödemesi", "2026-11-30"],
        ["KDV-2 (tevkifat)", "2026-11-25"],
      ],
    );
    assert.equal(k.sonGunler[0].metin, "30 Kasım Pazartesi (28 Kasım Cumartesi yerine)");
  });

  test("yurt dışı hizmetin KDV'si KDV-2'ye girer ve aynı ay indirilir; KDV-2 satırı, son günü ve takvim satırı", () => {
    // Her ay 10.000 ₺ Meta reklamı (doğrudan yurt dışına; kalemin KDV oranı %20): ayda 2.000 ₺
    const g: VergiGirdisi = {
      ...girdi(),
      kdvAylari: [
        { month: "2026-09", satis: 50_000, alis: 70_000, tevkifat: 0, yurtDisi: 2_000 },
        { month: "2026-10", satis: 60_049, alis: 10_000, tevkifat: 0, yurtDisi: 2_000 },
      ],
    };
    const e = vergiEkrani(g);
    const k = kart(e, "kdv");
    // Eylül: 50.000 − 72.000 → devreden 22.000; Ekim: 60.049 − 12.000 − 22.000 = 26.049 → 26.000
    assert.equal(k.tutar, 26_000);
    assert.deepEqual(
      k.satirlar.map((s) => [s.etiket, s.tutar]),
      [
        ["Satışların KDV'si", 60_000],
        ["Alışların KDV'si (fatura ve harcama)", 10_000],
        ["Yurt dışı hizmetin KDV'si", 2_000],
        ["Önceki aydan devreden", 22_000],
        ["KDV-2 (yurt dışı hizmet)", 2_000],
      ],
    );
    assert.deepEqual(
      k.sonGunler.map((s) => [s.etiket, s.tarih]),
      [
        ["KDV beyanı ve ödemesi", "2026-11-30"],
        ["KDV-2 (yurt dışı hizmet)", "2026-11-25"],
      ],
    );
    assert.match(k.nasil, /yurt dışına ödenen sabit giderin KDV'si/);
    const t = e.takvim.satirlar.find((r) => r.key === "kdv2:2026-10");
    assert.ok(t, "takvimde Ekim'in KDV-2 satırı yok");
    assert.deepEqual([t.gun.tarih, t.tutar, t.href], ["2026-11-25", 2_000, "/panel/hatirlaticilar?yeni=kdv2"]);
    // Tevkifat ve yurt dışı hizmet birlikte: tek KDV-2 satırı, toplamıyla
    const ikisi = kart(vergiEkrani({ ...g, kdvAylari: g.kdvAylari.map((a) => (a.month === "2026-10" ? { ...a, tevkifat: 1_800 } : a)) }), "kdv");
    const satir = ikisi.satirlar.find((s) => s.etiket.startsWith("KDV-2"));
    assert.deepEqual([satir?.etiket, satir?.tutar], ["KDV-2 (tevkifat ve yurt dışı hizmet)", 3_800]);
    assert.deepEqual([kdv2Etiketi(1_800, 0), kdv2Etiketi(0, 2_000)], ["KDV-2 (tevkifat)", "KDV-2 (yurt dışı hizmet)"]);
  });

  test("bu ay başlayan yurt dışı sabit gider: KDV kartında KDV-2 yok, takvimde bu ayın KDV-2 satırı var, geçen ayınki yok", () => {
    const ileri = (yurtDisi: number) => ["2026-12", "2027-01", "2027-02"].map((month) => ({ month, tevkifat: 0, yurtDisi }));
    const g: VergiGirdisi = { ...girdi({}, "2026-12-13"), kdvAylari: [{ month: "2026-11", satis: 10_000, alis: 0, tevkifat: 0 }], kdv2Ileri: ileri(2_000) };
    const e = vergiEkrani(g);
    assert.ok(!kart(e, "kdv").satirlar.some((s) => s.etiket.startsWith("KDV-2")), "geçen ay KDV-2 yoktu");
    assert.deepEqual(
      e.takvim.satirlar.filter((r) => r.tur === "kdv2").map((r) => [r.key, r.gun.tarih, r.tutar]),
      [["kdv2:2026-12", "2027-01-25", null]],
      "yalnız bu ayın KDV-2 satırı (tutarsız); Kasım'da tevkifat ve yurt dışı hizmet yoktu",
    );
    assert.ok(!vergiEkrani({ ...g, kdv2Ileri: ileri(0) }).takvim.satirlar.some((r) => r.tur === "kdv2"), "tevkifat ve yurt dışı hizmet yokken KDV-2 satırı");
  });

  test("KDV-2'si olan aylar: tevkifat ya da yurt dışı hizmet olan aylar, sıralı ve tekrarsız; kuruşun altı sayılmaz", () => {
    assert.deepEqual(
      kdv2Aylari({
        kdvAylari: [
          { month: "2026-08", satis: 0, alis: 0, tevkifat: 0, yurtDisi: 0 },
          { month: "2026-09", satis: 0, alis: 0, tevkifat: 1_800 },
          { month: "2026-10", satis: 0, alis: 0, tevkifat: 0, yurtDisi: 0.004 },
          { month: "2026-11", satis: 0, alis: 0, tevkifat: 0, yurtDisi: 2_000 },
        ],
        kdv2Ileri: [
          { month: "2027-01", tevkifat: 0, yurtDisi: 2_000 },
          { month: "2026-12", tevkifat: 900, yurtDisi: 0 },
          { month: "2027-02", tevkifat: 0, yurtDisi: 0 },
        ],
      }),
      ["2026-09", "2026-11", "2026-12", "2027-01"],
    );
    assert.deepEqual(kdv2Aylari({ kdvAylari: [] }), []);
  });

  test("takvimde KDV-2 yalnız ilgili ayda; öbür satırlar her ayda KDV-2'li takvimle bayt bayt aynı", () => {
    const hatirlaticilar = [
      { kind: "vergi" as const, title: "KDV beyannamesi ve ödemesi", dueDate: "2027-01-28", repeat: "monthly" as const, active: true, muhtasarRolu: null },
      { kind: "vergi" as const, title: "2 No.lu KDV (tevkifat)", dueDate: "2027-01-25", repeat: "monthly" as const, active: true, muhtasarRolu: null },
    ];
    for (const today of ["2026-12-13", "2026-12-31", "2027-01-10", "2027-02-26"]) {
      const takvim = (kdv2Aylari: string[]) => vergiTakvimi({ today, gun: 60, sirketTipi: "limited", kdv2Aylari, kurallar: K, hatirlaticilar, tutarlar: { "kdv1:2026-12": 40_000 } });
      const herAy = takvim(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04"]);
      const kdv2Siz = (xs: ReturnType<typeof takvim>) => JSON.stringify(xs.filter((r) => r.tur !== "kdv2"));
      for (const aylar of [[], ["2026-12"], ["2027-01"], ["2026-11", "2027-02"]]) {
        const satirlar = takvim(aylar);
        assert.equal(kdv2Siz(satirlar), kdv2Siz(herAy), `${today} ${aylar.join(",")}: KDV-2 dışındaki satırlar değişti`);
        assert.deepEqual(
          satirlar.filter((r) => r.tur === "kdv2"),
          herAy.filter((r) => r.tur === "kdv2" && aylar.includes(r.key.slice(5))),
          `${today} ${aylar.join(",")}: KDV-2 satırları`,
        );
      }
    }
    // 31 Aralık'ta ufuk 28 Şubat: Ocak'ın KDV-2'si (25 Şubat) yalnız Ocak'ta yurt dışı hizmet ya da tevkifat varsa
    const sonGun = (kdv2Ileri: VergiGirdisi["kdv2Ileri"]) =>
      vergiEkrani({ ...girdi({}, "2026-12-31"), kdvAylari: [{ month: "2026-11", satis: 10_000, alis: 0, tevkifat: 0 }], kdv2Ileri })
        .takvim.satirlar.filter((r) => r.tur === "kdv2")
        .map((r) => r.key);
    assert.deepEqual(sonGun([{ month: "2027-01", tevkifat: 0, yurtDisi: 2_000 }, { month: "2027-02", tevkifat: 0, yurtDisi: 2_000 }]), ["kdv2:2027-01"]);
    assert.deepEqual(sonGun([{ month: "2026-12", tevkifat: 500, yurtDisi: 0 }]), ["kdv2:2026-12"]);
    assert.deepEqual(sonGun([]), []);
  });

  test("tevkifat yalnız geçen ayda: geçen ayın KDV-2 satırı tutarıyla, bu ayınki yok; kartlar ay kümesinden bağımsız", () => {
    const g = girdi({ companyType: "limited", firstActivity: "ilk", foundedYear: 2026 }, "2026-11-10");
    const e = vergiEkrani(g);
    assert.deepEqual(
      e.takvim.satirlar.filter((r) => r.tur === "kdv2").map((r) => [r.key, r.tutar]),
      [["kdv2:2026-10", 1_800]],
    );
    const ileri = vergiEkrani({ ...g, kdv2Ileri: [{ month: "2026-11", tevkifat: 0, yurtDisi: 2_000 }] });
    assert.deepEqual(
      ileri.takvim.satirlar.filter((r) => r.tur === "kdv2").map((r) => [r.key, r.tutar]),
      [
        ["kdv2:2026-10", 1_800],
        ["kdv2:2026-11", null],
      ],
    );
    assert.deepEqual(ileri.kartlar, e.kartlar, "ay kümesi kartları değiştirdi");
    assert.equal(JSON.stringify(ileri.takvim.satirlar.filter((r) => r.tur !== "kdv2")), JSON.stringify(e.takvim.satirlar.filter((r) => r.tur !== "kdv2")));
  });

  test("şirket tipi seçilmemişken geçici vergi kartı doğrulanmamış %15'i kesin gibi yazmaz", () => {
    const e = vergiEkrani(girdi());
    assert.equal(kart(e, "gecici").nasil, "Şahısta %15 (doğrulanmadı; muhasebecinize teyit ettirin), limited ve anonimde %25; tip seçilince hesaplanır.");
    assert.equal(kart(e, "kar").nasil, "Şahıs şirketinde gelir vergisi tarifesi, limited ve anonimde %25 kurumlar vergisi; tip seçilince hesaplanır.");
    // Seçilmemişken de şahısta da: kartta şahsın oranı geçiyorsa çekincesi de geçer
    for (const tip of [null, "sahis"] as const) {
      const metin = JSON.stringify(kart(vergiEkrani(girdi({ companyType: tip })), "gecici"));
      assert.ok(/%15/.test(metin) && /doğrulanmadı/.test(metin), `${tip ?? "seçilmedi"}: %15 çekincesiz`);
    }
    assert.equal(oranMetni(K.geciciSahis), "%15 (doğrulanmadı; muhasebecinize teyit ettirin)");
    assert.equal(oranMetni({ ...K.geciciSahis, dogrulama: "doğrulandı" }), "%15", "doğrulanınca çekince kalkar");
  });

  test("şahıs: bugüne kadarki kârın tarifeyle vergisi, yıl sonu tahmini, ortaklık notu; son günler Mart ve Temmuz sonu", () => {
    const e = vergiEkrani(girdi({ companyType: "sahis" }));
    const k = kart(e, "kar");
    // 430.000 kâr → 28.500 + 42.000 + 30.000 × %27 = 78.600
    assert.equal(k.tutar, 78_600);
    assert.equal(k.donem, "2026 yılı");
    assert.deepEqual(k.satirlar[0], { etiket: "Bugüne kadarki kâr (Gelir-gider)", tutar: 430_000, not: "5 ay" });
    // Biten 4 ay (Temmuz–Ekim) ortalaması 100.000 × hesap dönemindeki 7 ay = 700.000 → 70.500 + 300.000 × %27 = 151.500
    assert.equal(k.satirlar[1].etiket, "Bu hızla yıl sonunda");
    assert.equal(k.satirlar[1].tutar, 151_500);
    assert.match(k.satirlar[1].not ?? "", /700\.000/);
    assert.deepEqual(
      k.sonGunler.map((s) => s.tarih),
      ["2027-03-31", "2027-08-02"],
    );
    assert.ok(k.notlar.some((n) => /tek sahip/.test(n)), "ortaklık notu yok");
    assert.ok(!k.notlar.some((n) => /stopaj/.test(n)), "şahısta kâr payı stopajı notu");
    assert.ok(k.notlar.some((n) => /^Haziran 2026: ciro girilmedi/.test(n)), k.notlar.join(" | "));
    const g = kart(e, "gecici");
    // 2026/3: Temmuz–Eylül kârı 300.000 × %15 = 45.000; önceki dönem yok
    assert.equal(g.donem, "2026/3. dönem");
    assert.equal(g.tutar, 45_000);
    assert.equal(g.sonGunler[0].tarih, "2026-11-17");
    assert.match(g.nasil, /%15/);
    assert.deepEqual(g.notlar, ["%15 oranı resmî metinden doğrulanmadı; muhasebecinize teyit ettirin."], "muhtemel oran kesin gibi yazıldı");
  });

  test("limited: %25, asgari notu (muaf / bilinmiyor / uygulanır), kâr payı stopajı; Nisan sonu", () => {
    const muaf = kart(vergiEkrani(girdi({ companyType: "limited", firstActivity: "ilk", foundedYear: 2026 })), "kar");
    assert.equal(muaf.tutar, 107_500, "430.000 × %25");
    const asgari = muaf.satirlar.find((s) => s.etiket.startsWith("Asgari kurumlar vergisi"));
    assert.ok(asgari, "asgari satırı yok");
    assert.equal(asgari.tutar, null);
    assert.equal(asgari.not, "Muaf: ilk 3 hesap dönemi (2026–2028)");
    assert.deepEqual(
      muaf.sonGunler.map((s) => s.tarih),
      ["2027-04-30"],
    );
    // Vergi sonrası 322.500 dağıtılırsa %15 → 48.375 → 48.400
    assert.ok(muaf.notlar.some((n) => n.includes("322.500") && n.includes("48.400")), muaf.notlar.join(" | "));
    const bilinmiyor = kart(vergiEkrani(girdi({ companyType: "anonim" })), "kar").satirlar.find((s) => s.etiket.startsWith("Asgari"));
    assert.equal(bilinmiyor?.tutar, 43_000);
    assert.match(bilinmiyor?.not ?? "", /^Muafiyet bilinmiyor/);
    const devir = kart(vergiEkrani(girdi({ companyType: "anonim", firstActivity: "devir" })), "kar").satirlar.find((s) => s.etiket.startsWith("Asgari"));
    assert.match(devir?.not ?? "", /^bu veriyle bağlamaz/);
    // Eski kayıttan kalan yılsız "ilk": hesap döneminin başının yılı (2026) muafiyetin başı
    const eski = kart(vergiEkrani(girdi({ companyType: "limited", firstActivity: "ilk" })), "kar").satirlar.find((s) => s.etiket.startsWith("Asgari"));
    assert.equal(eski?.not, "Muaf: ilk 3 hesap dönemi (2026–2028)");
    const kurumGecici = kart(vergiEkrani(girdi({ companyType: "limited" })), "gecici");
    assert.equal(kurumGecici.tutar, 75_000, "300.000 × %25");
    assert.deepEqual(kurumGecici.notlar, [], "doğrulanmış oranda not");
  });

  test("biten yıl (Ocak–Nisan): geçen yılın vergisi, geçicilerle ödenen ve beyanda kalan; şahısta iki taksit", () => {
    const yil = [
      { month: "2026-03", profit: 200_000 },
      { month: "2026-06", profit: 300_000 },
      { month: "2026-09", profit: 300_000 },
      { month: "2026-12", profit: 200_000 },
    ];
    const g: VergiGirdisi = { ...girdi({ companyType: "sahis" }, "2027-02-10"), periodStart: "2026-01-01", karAylari: yil };
    const k = kart(vergiEkrani(g), "kar");
    assert.equal(k.donem, "2026 yılı");
    assert.equal(k.tutar, 232_500);
    const s = Object.fromEntries(k.satirlar.map((x) => [x.etiket, x.tutar]));
    assert.equal(s["Geçici vergilerle ödenen (tahmini)"], 150_000);
    assert.equal(s["Beyanda kalan"], 82_500);
    assert.equal(s["1. taksit (Mart sonu)"], 41_300);
    assert.equal(s["2. taksit (Temmuz sonu)"], 41_200, "taksitlerin yuvarlanmışı kalanı tutar");
    assert.ok(!("Bu hızla yıl sonunda" in s), "biten yılda yıl sonu tahmini");
    const takvim = vergiEkrani(g).takvim.satirlar;
    assert.equal(takvim.find((r) => r.key === "gecici:2026-4")?.tutar, 30_000, "2026/4 geçici: 1.000.000 × %15 − 120.000");
    const kurum = kart(vergiEkrani({ ...g, sirket: { ...BOS_SIRKET_AYARI, companyType: "limited", firstActivity: "devir" } }), "kar");
    assert.equal(Object.fromEntries(kurum.satirlar.map((x) => [x.etiket, x.tutar]))["Beyanda kalan"], 0, "limited: Nisan'da 0");
  });

  test("maaş kartı: muhtasar 26'sı (VUK 18), SGK ayrı ve günü yazılmaz", () => {
    const k = kart(vergiEkrani(girdi({}, "2026-12-13")), "maas");
    assert.equal(k.donem, "Kasım 2026");
    assert.deepEqual(
      k.sonGunler.map((s) => [s.etiket, s.tarih]),
      [["Muhtasar ve prim hizmet", "2026-12-28"]],
    );
    const sgk = k.satirlar.find((s) => s.etiket.startsWith("SGK"));
    assert.equal(sgk?.tutar, 45_300);
    assert.equal(sgk?.not, "3 kişi; son günü muhasebecinize sorun");
    assert.ok(!/\d{1,2} (Ocak|Aralık)/.test(sgk?.not ?? ""), "SGK'nın doğrulanamayan günü yazıldı");
    const bos = kart(vergiEkrani({ ...girdi({}, "2026-12-13"), maas: null }), "maas");
    assert.equal(bos.tutar, 0);
    assert.deepEqual(bos.notlar, ["Geçen ay bordrolu personel ve stopajlı sabit gider yok."]);
  });

  test("kâr yılı ve hesap dönemindeki ay sayısı", () => {
    assert.equal(karYiliOf("2027-03-01", "2026-06-25"), 2026);
    assert.equal(karYiliOf("2027-04-30", "2026-06-25"), 2026);
    assert.equal(karYiliOf("2027-05-01", "2026-06-25"), 2027);
    assert.equal(karYiliOf("2026-03-01", "2026-06-25"), 2026, "geçen yıl hesap döneminde değil");
    assert.equal(donemAySayisi(2026, "2026-06-25"), 7);
    assert.equal(donemAySayisi(2027, "2026-06-25"), 12);
    assert.equal(donemAySayisi(2025, "2026-06-25"), 0);
  });
});

describe("ekran: kart satırlarının yapısı", () => {
  test("dl'nin her çocuğu tek div, div'de yalnız dt ve dd (not ikinci dd); sayfa listeyi kendisi kurmaz", () => {
    const html = renderToStaticMarkup(
      createElement(KartSatirlari, {
        satirlar: [
          { etiket: "Satışların KDV'si", tutar: 60_000 },
          { etiket: "Asgari kurumlar vergisi (%10)", tutar: null, not: "Muaf: ilk 3 hesap dönemi (2026–2028)" },
        ],
      }),
    );
    assert.match(html, /^<dl[^>]*>(<div[^>]*><dt[^>]*>[^<]+<\/dt>(<dd[^>]*>[^<]+<\/dd>)+<\/div>)+<\/dl>$/, html);
    assert.equal((html.match(/<dd/g) ?? []).length, 3, "satırın notu ikinci tanım değil");
    assert.match(html, /<dt[^>]*>Asgari kurumlar vergisi \(%10\)<\/dt><dd[^>]*>–<\/dd><dd[^>]*>Muaf: ilk 3 hesap dönemi \(2026–2028\)<\/dd>/);
    const sayfa = readFileSync(join(process.cwd(), "src/app/panel/vergi/page.tsx"), "utf8");
    assert.doesNotMatch(sayfa, /<dl|<dt|<dd/, "kart satırları sayfada değil KartSatirlari'nda kurulur");
    assert.match(sayfa, /<KartSatirlari satirlar=\{k\.satirlar\} \/>/);
  });
});
