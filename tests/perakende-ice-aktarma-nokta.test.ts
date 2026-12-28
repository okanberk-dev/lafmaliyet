// İçe aktarmada stok kodunun sonundaki nokta (docs/PERAKENDE-KATALOG.md §10.15), veritabanısız.
//
// Tedarikçi stok kodunu "madde kodu + renk kodu + beden" diye birleştirir; bedensiz üründe beden "." olduğu için kod nokta
// ile biter. Liste, arama ve okutma noktayı yok sayar; içe aktarma da öyle olmalı: noktalı ve noktasız yazım aynı koddur.
//
// eşleme     Katalogda noktalı, dosyada noktasız ve tersi aynı ürün; değişiklik sayılmaz, yeni ürün açılmaz.
// dosya      Biri noktalı biri noktasız iki satır aynı koddur (çift); dökümde birebir aynı satır sayılır.
// yazım      Yeni ürün noktasız yazılır; iç nokta, öbür noktalama, grup kodu ve yalnız noktadan oluşan kod aynen kalır.
// çakışma    Katalogda iki yazım iki ayrı üründeyse sessizce seçilmez: barkod ya da Panel no hangisi olduğunu söylemiyorsa hata.
// gidiş-dönüş Noktalı kodlu katalog indirilip yüklenince 0 işlem.
//
// Kodlar, barkodlar ve adlar uydurmadır.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  basliklariTani,
  girdiKur,
  girdiOku,
  girdiSutunlari,
  hucreOku,
  kayitliKodlarOf,
  type IceGirdi,
  type IceSorunKodu,
} from "../src/lib/perakende/ice-aktarma";
import { dokumGirdisi } from "../src/lib/perakende/ice-aktarma-dokum";
import type { HamHucre } from "../src/lib/perakende/ice-aktarma-dosya";
import { katalogKitabi, kitapBaytlari } from "../src/lib/perakende/ice-aktarma-kitap";
import { iceSorunMetni } from "../src/lib/perakende/ice-aktarma-metin";
import { planla, type KatalogSatiri, type Plan } from "../src/lib/perakende/ice-aktarma-plan";
import { gs1SaglamaHanesi } from "../src/lib/perakende/katalog";
import { xlsxOku } from "../src/server/tablo/xlsx-oku";

const KE = { country: "KE", currency: "KES" } as const;
const ean = (govde: string) => govde + gs1SaglamaHanesi(govde);

function urun(o: Partial<KatalogSatiri> & { id: number }): KatalogSatiri {
  return {
    rev: 1,
    arsivlendiAt: null,
    ad: `Deneme ${o.id}`,
    barkod: null,
    sku: null,
    grupKodu: null,
    nitelikler: [],
    kategoriYolu: null,
    satisBirimi: "adet",
    fiyat: 1_000_00,
    listeFiyati: null,
    vergiKodu: null,
    alisMaliyeti: null,
    menseUlke: null,
    ambalajBirimi: null,
    miktarBirimi: null,
    siniflandirmaKodu: null,
    aktif: true,
    ...o,
  };
}

const isaretliPlan = (girdi: IceGirdi, katalog: KatalogSatiri[]) =>
  planla({
    satirlar: girdiOku(girdi, girdiSutunlari(girdi.sutunlar, KE.country), { ...KE }),
    katalog,
    geriArsivlenen: new Set(),
    sube: { ...KE, vergiVarsayilani: null },
    maliyet: true,
  });
const planOf = (girdi: IceGirdi, katalog: KatalogSatiri[]): Plan => isaretliPlan(girdi, katalog).plan;

/** Şablon biçimli dosyanın girdisi (ilk veri satırı 2) */
function girdisi(basliklar: string[], satirlar: HamHucre[][]): IceGirdi {
  const t = basliklariTani(basliklar, { ...KE, maliyet: true });
  assert.deepEqual(t.hatalar, [], "başlıkta dosya hatası yok");
  const g = girdiKur({ basliklar, satirlar: satirlar.map((r, i) => [i + 2, r]), notlar: [] }, t);
  assert.ok("girdi" in g, "girdi kurulur");
  return g.girdi;
}
const plan = (basliklar: string[], satirlar: HamHucre[][], katalog: KatalogSatiri[]) => planOf(girdisi(basliklar, satirlar), katalog);

const B = ["SKU", "Barcode", "Name", "Price", "Group code"];
const kodlar = (p: Plan, satir?: number): IceSorunKodu[] => p.sorunlar.filter((s) => satir === undefined || s.satir === satir).map((s) => s.kod);
const islemOf = (p: Plan, satir: number) => p.islemler.find((i) => i.satir === satir);

test("eşleme: katalogdaki kod noktalı, dosyadaki noktasız: aynı ürün; yeni ürün açılmaz, stok kodu değişikliği sayılmaz", () => {
  const katalog = [urun({ id: 1, sku: "9XTST0001015.", ad: "Deneme Havlu", fiyat: 500_00 })];
  const ayni = plan(B, [["9XTST0001015", null, "Deneme Havlu", "500", null]], katalog);
  assert.deepEqual([ayni.sayilar.yeni, ayni.sayilar.guncel, ayni.sayilar.degismeyen], [0, 0, 1], "aynı ürün, değişen yok");
  const fiyat = plan(B, [["9xtst0001015 ", null, "Deneme Havlu", "600", null]], katalog);
  assert.deepEqual(islemOf(fiyat, 2), { tur: "guncelle", satir: 2, id: 1, rev: 1, once: { fiyat: 500_00 }, sonra: { fiyat: 600_00 } }, "yalnız fiyat değişir");
});

test("eşleme: katalogdaki kod noktasız, dosyadaki noktalı: aynı ürün", () => {
  const katalog = [urun({ id: 1, sku: "9XTST0001015", ad: "Deneme Havlu", fiyat: 500_00 })];
  const p = plan(B, [["9XTST0001015.", null, "Deneme Havlu", "500", null]], katalog);
  assert.deepEqual([p.sayilar.yeni, p.sayilar.guncel, p.sayilar.degismeyen], [0, 0, 1]);
});

test("eşleme: barkodu tutan üründe yalnız noktası farklı kod değişiklik sayılmaz; gerçekten başka kod sayılır", () => {
  const b = ean("400000000001");
  const katalog = [urun({ id: 1, sku: "9XTST0002106.", barkod: b })];
  const ayni = plan(B, [["9XTST0002106", b, null, null, null]], katalog);
  assert.equal(ayni.sayilar.degismeyen, 1);
  assert.deepEqual(ayni.islemler, []);
  const baska = plan(B, [["9XTST0002107.", b, null, null, null]], katalog);
  assert.deepEqual(islemOf(baska, 2), { tur: "guncelle", satir: 2, id: 1, rev: 1, once: { sku: "9XTST0002106." }, sonra: { sku: "9XTST0002107" } });
});

test("dosya: biri noktalı biri noktasız iki satır aynı koddur", () => {
  const p = plan(
    B,
    [
      ["9XTST0003001.", ean("400000000011"), "Deneme A", "100", null],
      ["9XTST0003001", ean("400000000012"), "Deneme B", "100", null],
    ],
    [],
  );
  assert.deepEqual(kodlar(p, 2), ["dosyada_cift"]);
  assert.deepEqual(kodlar(p, 3), ["dosyada_cift"]);
  assert.equal(p.sayilar.yeni, 0, "iki ayrı ürün açılmaz");
});

test("dosya: baştaki sıfır ve sondaki nokta birlikte de aynı koddur", () => {
  const p = plan(B, [["00456.", null, null, "2000", null]], [urun({ id: 3, sku: "456" })]);
  assert.equal(islemOf(p, 2)?.tur, "guncelle", "00456. ile 456 aynı ürün");
  const q = plan(B, [["456", null, null, "2000", null]], [urun({ id: 3, sku: "00456." })]);
  assert.equal(islemOf(q, 2)?.tur, "guncelle", "456 ile 00456. aynı ürün");
  assert.ok(!("sku" in (islemOf(q, 2)!.sonra as object)), "saklı kod değişmez");
});

test("yazım: yeni ürün noktasız yazılır; iç nokta, öbür noktalama, grup kodu ve yalnız nokta aynen kalır", () => {
  const p = plan(
    B,
    [
      ["9XTST0004015.", null, "Bir", "100", "9XTST0004."],
      ["9xtst0004016 . ", null, "İki", "100", null],
      ["NV.BEJ.200", null, "Üç", "100", null],
      ["TKM-", null, "Dört", "100", null],
      ["TKM/2,", null, "Beş", "100", null],
      [".", null, "Altı", "100", null],
    ],
    [],
  );
  const yeni = (satir: number) => {
    const i = islemOf(p, satir);
    assert.ok(i && i.tur === "ekle", `${satir}. satır yeni ürün`);
    return i.sonra;
  };
  assert.equal(yeni(2).sku, "9XTST0004015");
  assert.equal(yeni(2).grupKodu, "9XTST0004.", "grup koduna dokunulmaz");
  assert.equal(yeni(3).sku, "9XTST0004016", "boşluklu nokta da");
  assert.equal(yeni(4).sku, "NV.BEJ.200");
  assert.equal(yeni(5).sku, "TKM-");
  assert.equal(yeni(6).sku, "TKM/2,");
  assert.equal(yeni(7).sku, ".", "boş koda dönmez");
});

test("çakışma: katalogda iki yazım iki ayrı üründeyse sessizce birine yazılmaz; iki ürünü adıyla söyler", () => {
  const katalog = [urun({ id: 1, ad: "Noktalı Ürün", sku: "9XTST0005001." }), urun({ id: 2, ad: "Noktasız Ürün", sku: "9XTST0005001" })];
  for (const yazim of ["9XTST0005001", "9XTST0005001."]) {
    const p = plan(B, [[yazim, null, null, "2000", null]], katalog);
    assert.equal(p.islemler.length, 0, `${yazim}: hiçbir ürüne yazılmaz`);
    assert.equal(p.sayilar.hatali, 1);
    for (const dil of ["tr", "en"]) {
      const metin = iceSorunMetni(p.sorunlar[0], dil, "KE");
      assert.ok(metin.includes("Noktalı Ürün") && metin.includes("Noktasız Ürün"), `${dil}: iki ürün de adıyla: ${metin}`);
    }
  }
});

test("çakışma: barkod ya da Panel no ürünü söylüyorsa satır o ürüne yazılır, saklı kod değişmez", () => {
  const b1 = ean("400000000021");
  const katalog = [urun({ id: 1, sku: "9XTST0005001.", barkod: b1 }), urun({ id: 2, sku: "9XTST0005001", barkod: ean("400000000022") }), urun({ id: 3, sku: "BASKA", barkod: ean("400000000023") })];
  const barkodla = plan(B, [["9XTST0005001", b1, null, "2000", null]], katalog);
  assert.deepEqual(islemOf(barkodla, 2), { tur: "guncelle", satir: 2, id: 1, rev: 1, once: { fiyat: 1_000_00 }, sonra: { fiyat: 2_000_00 } });
  const panelle = plan(["Panel ID", ...B], [["2", "9XTST0005001.", null, null, "2000", null]], katalog);
  assert.deepEqual(islemOf(panelle, 2), { tur: "guncelle", satir: 2, id: 2, rev: 1, once: { fiyat: 1_000_00 }, sonra: { fiyat: 2_000_00 } });
  // Barkodu ikisinden de başka bir ürünü gösteriyorsa bugünkü kural: iki farklı ürün
  const ucuncu = plan(B, [["9XTST0005001", ean("400000000023"), null, "2000", null]], katalog);
  assert.deepEqual(kodlar(ucuncu), ["iki_urun"]);
  // Üçüncü ürüne bu kod verilemez
  const verme = plan(["Panel ID", ...B], [["3", "9XTST0005001", null, null, null, null]], katalog);
  assert.deepEqual(kodlar(verme), ["anahtar_baska_urunde"]);
});

test("gidiş-dönüş: noktalı kodlu katalog indirilip yüklenince 0 işlem (iki yazım birlikte de)", async () => {
  const katalog = [
    urun({ id: 1, sku: "9XTST0006001.", barkod: ean("400000000031") }),
    urun({ id: 2, sku: "9XTST0006001" }),
    urun({ id: 3, sku: "9XTST0006002." }),
    urun({ id: 4, sku: "9XTST0006003" }),
  ];
  const wb = katalogKitabi(katalog, { dil: "en", ...KE, kesir: 0, maliyet: true, vergiAciklama: null });
  const x = await xlsxOku(await kitapBaytlari(wb));
  assert.ok(!("hata" in x), "kitap okunur");
  const t = basliklariTani(x.basliklar, { ...KE, maliyet: true });
  const g = girdiKur(x, t);
  assert.ok("girdi" in g, "girdi kurulur");
  const p = planOf(g.girdi, katalog);
  assert.deepEqual([p.sayilar.satir, p.sayilar.degismeyen, p.sayilar.hatali, p.islemler.length], [4, 4, 0, 0]);
});

test("gidiş-dönüş: noktası atılınca bilimsel gösterime benzeyen kayıtlı kod durdurulmaz; kayıtlı olmayanı durur", () => {
  const katalog = [urun({ id: 1, sku: "9E0001015", grupKodu: "9E0001" }), urun({ id: 2, sku: "9E0001016." })];
  const kayitliKodlar = kayitliKodlarOf(katalog);
  const oku = (alan: "sku" | "grupKodu" | "barkod", kod: string) => {
    const r = hucreOku(alan, kod, { ...KE, kayitliKodlar });
    return "deger" in r ? r.deger : "hata" in r ? r.hata.kod : r;
  };
  assert.equal(oku("sku", "9E0001015"), "9E0001015");
  assert.equal(oku("sku", "9e0001016 "), "9E0001016", "kayıtlı kod noktalı olsa da");
  assert.equal(oku("grupKodu", "9E0001"), "9E0001", "grup kodu da indirilen dosyada");
  assert.equal(oku("sku", "9E0001017"), "bilimsel_gosterim", "katalogda olmayan kod kısaltılmış olabilir");
  assert.equal(oku("grupKodu", "9E0002"), "bilimsel_gosterim");
  assert.equal(oku("barkod", "9E0001015"), "bilimsel_gosterim", "barkod hiç kabul edilmez");
  assert.ok("hata" in hucreOku("sku", "9E0001015", { ...KE }), "katalog verilmezse bugünkü kural");
});

test("not: \"kayıtlı kod değişmez\" yalnız kodu dosyadakiyle aynı ürünü sayar; kodu bu dosyayla değişen ürün sayılmaz", () => {
  const katalog = [urun({ id: 1, sku: "9XTST0001.", barkod: ean("400000000101") }), urun({ id: 2, sku: "9XTST0002.", barkod: ean("400000000102") }), urun({ id: 3, sku: "9XTST0003." })];
  const say = (basliklar: string[], satirlar: HamHucre[][]) => {
    const r = isaretliPlan(girdisi(basliklar, satirlar), katalog);
    return [r.noktaliKayit, r.plan.islemler.filter((i) => "sku" in i.sonra).length];
  };
  assert.deepEqual(say(["Barcode", "SKU", "Price"], [[ean("400000000101"), "9XTST0001", "900"], [ean("400000000102"), "9XTSTYENI", "900"]]), [1, 1], "ikincinin kodu değişiyor");
  assert.deepEqual(say(["Panel no", "SKU"], [["2", "9XTSTYENI"]]), [0, 1]);
  assert.deepEqual(say(["SKU", "Price"], [["9XTST0003.", "1000"], ["9XTST0001", "900"]]), [2, 0], "değişmeyen satır da sayılır");
  // Aynı ürün iki satırda: not ürün sayar, satır değil
  assert.deepEqual(say(["SKU", "Price"], [["9XTST0001", "900"], ["9XTST0001.", "800"]]), [1, 0], "tekrar eden satırların ürünü bir kez");
});

test("gidiş-dönüş: iki yazımın satırları yalnız her satır kendi ürününü söylüyorsa tekrar sayılmaz", () => {
  const katalog = [urun({ id: 1, sku: "9XTST0006001.", barkod: ean("400000000031") }), urun({ id: 2, sku: "9XTST0006001", barkod: ean("400000000032") })];
  // Panel no yok, barkod var: ikisi de kendi ürününe gider
  const barkodlu = plan(
    ["SKU", "Barcode", "Price"],
    [
      ["9XTST0006001", ean("400000000031"), "1200"],
      ["9XTST0006001", ean("400000000032"), "1300"],
    ],
    katalog,
  );
  assert.deepEqual(
    barkodlu.islemler.map((i) => (i.tur === "guncelle" ? [i.id, i.sonra] : i.tur)),
    [
      [1, { fiyat: 1_200_00 }],
      [2, { fiyat: 1_300_00 }],
    ],
  );
  // Biri ürününü söylemiyorsa hangi satırın doğru olduğu bilinmez: ikisi de uygulanmaz
  const eksik = plan(
    ["SKU", "Barcode", "Price"],
    [
      ["9XTST0006001", ean("400000000031"), "1200"],
      ["9XTST0006001.", null, "1300"],
    ],
    katalog,
  );
  assert.equal(eksik.islemler.length, 0);
  assert.deepEqual([...new Set(eksik.sorunlar.filter((x) => x.seviye === "hata").map((x) => x.kod))].sort(), ["dosyada_cift", "stok_kodu_iki_urunde"]);
});

const DOKUM = ["Fatura Tarihi", "Madde Kodu", "Madde Açıklaması", "Renk Açıklaması", "Beden", "SKU", "BARKOD", "ETİKET", "KASA"];

test("döküm: SKU'sunun yalnız sondaki noktası farklı birebir aynı satırlar tek satıra iner; yeni ürün noktasız yazılır", () => {
  const b = ean("400000000041");
  const d = dokumGirdisi(
    {
      basliklar: DOKUM,
      satirlar: [
        [2, ["01.03.2026", "9XTST0007", "Deneme Kupa", "Mavi", ".", "9XTST0007106.", b, 1000, 500].map((v) => (typeof v === "number" ? { n: v } : v))],
        [3, ["01.04.2026", "9XTST0007", "Deneme Kupa", "Mavi", ".", "9XTST0007106", b, 1000, 500].map((v) => (typeof v === "number" ? { n: v } : v))],
      ],
      notlar: [],
    },
    { dil: "en", currency: "KES" },
  );
  assert.ok(d && !("hata" in d), "döküm tanınır");
  assert.equal(d.girdi.satirlar.length, 1, "tek satır");
  assert.deepEqual(d.girdi.notlar.find((n) => n.kod === "dokum_yinelenen")?.param, { sayi: 1 });
  const p = planOf(d.girdi, []);
  const i = islemOf(p, 2);
  assert.ok(i && i.tur === "ekle", "yeni ürün");
  assert.equal(i.sonra.sku, "9XTST0007106");
});
