// Mağaza içe aktarması: önizlemenin satır grupları ve barkod uyarıları (docs/PERAKENDE-KATALOG.md §10.16)
//
// barkod     Harf taşıyan, uzunluğu tutmayan ve sağlaması tutmayan kod: satır atlanmaz, nedeni ve ne yapılacağı yazılır.
// işaretler  Tekrar eden, geçersiz barkod, fiyatsız ve kategorisiz: satır birden çoğunu taşır, sonucu tektir.
// denklik    Sonuçların toplamı okunan satır, birleşenlerle birlikte dosyanın satır sayısıdır (rastgele dosyalarla).
//
// Kodlar, barkodlar ve adlar uydurmadır.

import assert from "node:assert/strict";
import { test } from "node:test";

import ExcelJS from "exceljs";

import {
  basliklariTani,
  birlesenSatir,
  dosyaBarkoduSorunu,
  girdiKur,
  girdiOku,
  girdiSutunlari,
  gruplariKur,
  SATIR_ISARETLERI,
  type IceGirdi,
  type IceRapor,
  type IsaretliSatir,
  type SatirDurumu,
  type SatirIsareti,
} from "../src/lib/perakende/ice-aktarma";
import { dokumGirdisi } from "../src/lib/perakende/ice-aktarma-dokum";
import type { HamHucre } from "../src/lib/perakende/ice-aktarma-dosya";
import { kitapBaytlari, raporKitabi } from "../src/lib/perakende/ice-aktarma-kitap";
import { iceAktarmaMetinleri, iceSorunMetni, onaySayilari } from "../src/lib/perakende/ice-aktarma-metin";
import { degisiklikSatirlari, planKur, planla, type KatalogSatiri, type PlanVeIsaretler } from "../src/lib/perakende/ice-aktarma-plan";
import { gs1SaglamaHanesi } from "../src/lib/perakende/katalog";

const KE = { country: "KE", currency: "KES" } as const;
const ean = (govde: string) => govde + gs1SaglamaHanesi(govde);
const B = ["SKU", "Barcode", "Name", "Price", "Category"];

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
    azEsigi: null,
    aktif: true,
    ...o,
  };
}

function girdisi(basliklar: string[], satirlar: HamHucre[][]): IceGirdi {
  const g = girdiKur({ basliklar, satirlar: satirlar.map((r, i) => [i + 2, r]), notlar: [] }, basliklariTani(basliklar, { ...KE, maliyet: true }));
  assert.ok("girdi" in g, "girdi kurulur");
  return g.girdi;
}

const girdiPlani = (girdi: IceGirdi, katalog: KatalogSatiri[]) => ({
  satirlar: girdiOku(girdi, girdiSutunlari(girdi.sutunlar, KE.country), { ...KE }),
  katalog,
  geriArsivlenen: new Set<number>(),
  sube: { ...KE, vergiVarsayilani: null },
  maliyet: true,
});

const isaretleri = (r: PlanVeIsaretler) => r.isaretliler.map((x) => [x.satir, x.durum, x.isaretler] as [number, SatirDurumu, SatirIsareti[]]);

// ---------------------------------------------------------------- Barkod uyarıları

test("barkod: harfli kod, uzunluğu ve sağlaması tutmayan numara uyarı alır; satır atlanmaz, kod olduğu gibi yazılır", () => {
  const gecerli = ean("400000000101");
  const saglamasiz = gecerli.slice(0, 12) + String((Number(gecerli[12]) + 1) % 10);
  const p = planKur(
    girdiPlani(
      girdisi(B, [
        ["9XTST1", "K0012345678", "Harfli", "100", "Banyo"],
        ["9XTST2", "12345", "Kısa", "100", "Banyo"],
        ["9XTST3", saglamasiz, "Sağlamasız", "100", "Banyo"],
        ["9XTST4", gecerli, "Geçerli", "100", "Banyo"],
      ]),
      [],
    ),
  );
  assert.deepEqual([p.sayilar.yeni, p.sayilar.hatali, p.sayilar.uyarili], [4, 0, 3], "hiçbir satır atlanmaz");
  assert.deepEqual(
    p.sorunlar.map((x) => [x.satir, x.kod, x.seviye, x.sutun, x.deger]),
    [
      [2, "barkod_rakam_degil", "uyari", "barkod", "K0012345678"],
      [3, "barkod_hane", "uyari", "barkod", "12345"],
      [4, "barkod_saglama", "uyari", "barkod", saglamasiz],
    ],
  );
  assert.deepEqual(
    p.islemler.map((i) => (i.tur === "ekle" ? i.sonra.barkod : null)),
    ["K0012345678", "12345", saglamasiz, gecerli],
  );
  const metin = (n: number, dil: "tr" | "en") => iceSorunMetni(p.sorunlar[n], dil, "KE");
  assert.match(metin(0, "tr"), /Barkod numarası değil.*Satır bu yüzden atlanmaz.*Etikette rakamlı barkod varsa/);
  assert.match(metin(0, "en"), /Not a barcode number.*not skipped.*numeric barcode/);
  assert.match(metin(1, "tr"), /^5 haneli: barkod numarası 8, 12, 13 ya da 14 hanelidir/);
  assert.match(metin(1, "en"), /^5 digits long: a barcode number has 8, 12, 13 or 14 digits/);
  assert.match(metin(2, "tr"), /son hanesi.*etiketle karşılaştırın/);
});

test("barkod: EAN-8, UPC-A, EAN-13 ve koli kodu (14 hane) uyarı almaz; koli kodunun da son hanesi denetlenir", () => {
  const satirlar = [ean("4000001"), ean("40000000001"), ean("400000000102"), ean("1400000000101")].map((b, i) => [`9XTST${i}`, b, `Ürün ${i}`, "100", "Banyo"]);
  assert.equal(satirlar[3][1], "14000000001017");
  assert.deepEqual(planKur(girdiPlani(girdisi(B, satirlar), [])).sorunlar, []);
  // On son haneden yalnız biri tutar
  const sonuclar = Array.from({ length: 10 }, (_, i) => dosyaBarkoduSorunu(`1400000000101${i}`));
  assert.deepEqual(sonuclar.map((x) => x?.kod ?? null), Array.from({ length: 10 }, (_, i) => (i === 7 ? null : "barkod_saglama")));
  assert.deepEqual(sonuclar[0]?.param, { bicim: "ITF-14" });
});

test("barkod: bilimsel gösterim satırı uygulatmaz; rakamların kaybolduğu ve ne yapılacağı yazılır", () => {
  const r = planla(girdiPlani(girdisi(B, [["9XTST1", "8.68E+12", "Bozuk", "100", "Banyo"]]), []));
  assert.equal(r.plan.sayilar.hatali, 1);
  assert.equal(r.plan.islemler.length, 0);
  const x = r.plan.sorunlar.find((s) => s.kod === "bilimsel_gosterim")!;
  assert.match(iceSorunMetni(x, "tr", "KE"), /8\.68E\+12.*rakam.*Metin/);
  assert.match(iceSorunMetni(x, "en", "KE"), /8\.68E\+12.*digits.*Text/);
  assert.deepEqual(isaretleri(r), [[2, "uygulanmayan", ["barkod"]]]);
  assert.equal(r.isaretliler[0].barkod, "8.68E+12", "dosyada yazan gösterilir");
});

test("barkod: cümle satırın sonucuna uyar: yazılan, zaten kayıtlı olan ve uygulanmayan satır ayrı söylenir", () => {
  const katalog = [urun({ id: 1, sku: "9XTSTA", barkod: "K0012345678", kategoriYolu: "Banyo" }), urun({ id: 2, sku: "9XTSTB", barkod: "12345", kategoriYolu: "Banyo" })];
  const saglamasiz = ean("400000000101").replace(/.$/, (h) => String((Number(h) + 1) % 10));
  const r = planla(
    girdiPlani(
      girdisi(B, [
        ["9XTSTA", "K0012345678", null, null, null], // değişmeyen
        ["9XTSTB", "12345", null, "900", null], // fiyatı değişiyor, barkodu aynı
        ["9XTSTC", "K0012345679", "Yeni", "100", "Banyo"],
        ["9XTSTD", "K0012345670", "Fiyatsız", null, "Banyo"], // yeni ürün, fiyatı yok: uygulanmaz
        ["9XTSTE", "123456", "Kısa", null, "Banyo"],
        ["9XTSTF", saglamasiz, "Sağlamasız", null, "Banyo"],
        ["9XTSTG", saglamasiz.replace(/^./, "5"), "Sağlamasız 2", "100", "Banyo"],
      ]),
      katalog,
    ),
  );
  const cumle = (satir: number, dil: "tr" | "en") => {
    const x = r.isaretliler.find((s) => s.satir === satir)!.nedenler.find((n) => n.kod.startsWith("barkod_"))!;
    return iceSorunMetni(x, dil, "KE");
  };
  assert.deepEqual(isaretleri(r).map(([satir, durum]) => [satir, durum]), [[2, "degismeyen"], [3, "degisen"], [4, "yeni"], [5, "uygulanmayan"], [6, "uygulanmayan"], [7, "uygulanmayan"], [8, "yeni"]]);
  for (const n of [2, 3]) {
    assert.match(cumle(n, "tr"), /kayıtlı barkodu da bu/, `${n}`);
    assert.match(cumle(n, "en"), /already the saved barcode/, `${n}`);
  }
  for (const n of [2, 3, 5, 6, 7]) {
    assert.doesNotMatch(cumle(n, "tr"), /yazılır|atlanmaz/, `${n}: yazılmayan koda yazılır denmez`);
    assert.doesNotMatch(cumle(n, "en"), /is saved as|not skipped/, `${n}`);
    assert.match(cumle(n, "tr"), /etiket/i, `${n}: ne yapılacağı yine yazar`);
    assert.doesNotMatch(cumle(n, "tr") + cumle(n, "en"), /[{}]| $|undefined/, `${n}`);
  }
  assert.match(cumle(4, "tr"), /atlanmaz, kod olduğu gibi barkod olarak yazılır/);
  assert.match(cumle(4, "en"), /not skipped for this and the code is saved as the barcode/);
  assert.match(cumle(8, "tr"), /Satır bu yüzden atlanmaz/);
  // Uyarı listesi yalnız yazılacak kodu taşır: cümlesi değişmez
  assert.match(iceSorunMetni(r.plan.sorunlar.find((x) => x.satir === 4)!, "tr", "KE"), /yazılır/);
});

test("barkod: geçersiz kod ürünün kayıtlı geçerli barkodunun yerine geçiyorsa cümle bunu söyler, grupta eski ve yeni barkod da yazar", () => {
  const [eski, eski2, eski3] = [ean("400000000301"), ean("400000000302"), ean("400000000303")];
  const saglamasiz = ean("400000000401").replace(/.$/, (h) => String((Number(h) + 1) % 10));
  const katalog = [
    urun({ id: 1, sku: "9XTSTA", barkod: eski, kategoriYolu: "Banyo" }),
    urun({ id: 2, sku: "9XTSTB", barkod: eski2, kategoriYolu: "Banyo" }),
    urun({ id: 3, sku: "9XTSTC", barkod: eski3, kategoriYolu: "Banyo" }),
    urun({ id: 4, sku: "9XTSTD", barkod: "K0012345600", kategoriYolu: "Banyo" }),
    urun({ id: 5, sku: "9XTSTE", barkod: ean("400000000305"), kategoriYolu: "Banyo" }),
    urun({ id: 6, sku: "9XTSTF", kategoriYolu: "Banyo" }),
  ];
  const r = planla(
    girdiPlani(
      girdisi(B, [
        ["9XTSTA", "K0012345678", null, null, null],
        ["9XTSTB", "12345", null, null, null],
        ["9XTSTC", saglamasiz, null, null, null],
        ["9XTSTD", "K0012345679", null, null, null], // kayıtlı kod da barkod numarası değil
        ["9XTSTE", "K0012345670", null, "olmaz", null], // uygulanmaz
        ["9XTSTF", "K0012345671", null, null, null], // ilk barkodu
      ]),
      katalog,
    ),
  );
  const satir = (n: number) => r.isaretliler.find((s) => s.satir === n)!;
  const kodlari = (n: number) => satir(n).nedenler.map((x) => x.kod);
  assert.deepEqual([2, 3, 4, 5, 6, 7].map(kodlari), [
    ["barkod_korundu"], // harfli kod kayıtlı geçerli barkodun üstüne yazılmaz (aşağıdaki deneme)
    ["barkod_hane", "barkod_degisti"],
    ["barkod_saglama", "barkod_degisti"],
    ["barkod_rakam_degil", "barkod_degisti"],
    ["barkod_rakam_degil"],
    ["barkod_rakam_degil"],
  ]);
  const cumle = (n: number, dil: "tr" | "en") => satir(n).nedenler.map((x) => iceSorunMetni(x, dil, "KE")).join("\n");
  for (const [n, once, sonra] of [[3, eski2, "12345"], [4, eski3, saglamasiz]] as const) {
    assert.match(cumle(n, "tr"), /ürünün kayıtlı geçerli barkodunun yerine geçer: eski barkod okutulunca ürün artık bulunmaz/, `${n}`);
    assert.match(cumle(n, "tr"), /Kayıtlı barkod kalsın istiyorsanız hücreyi boşaltın/, `${n}`);
    assert.match(cumle(n, "en"), /replaces the valid barcode saved on the product: scanning the old barcode no longer finds it/, `${n}`);
    assert.match(cumle(n, "en"), /To keep the saved barcode, empty the cell/, `${n}`);
    assert.ok(cumle(n, "tr").includes(`${once} → ${sonra}`) && cumle(n, "en").includes(`${once} → ${sonra}`), `${n}`);
    assert.doesNotMatch(cumle(n, "en"), /[çğıöşüÇĞİÖŞÜ{}]/, `${n}`);
  }
  for (const n of [2, 5, 6, 7]) assert.doesNotMatch(cumle(n, "tr") + cumle(n, "en"), /yerine geçer|replaces the valid/, `${n}`);
  // Uyarı listesinin cümlesi grubunkiyle aynı
  assert.match(iceSorunMetni(r.plan.sorunlar.find((x) => x.satir === 3 && x.kod === "barkod_hane")!, "tr", "KE"), /yerine geçer/);
  assert.match(iceSorunMetni(r.plan.sorunlar.find((x) => x.satir === 7 && x.kod === "barkod_rakam_degil")!, "tr", "KE"), /barkod olarak yazılır/);
});

test("eski içe aktarmanın saklanan raporu: harfli kodun geçerli barkodun yerine geçtiği yazmayı sürdürür", () => {
  // 0.195.1'den önce uygulanan dosyada kod barkodun üstüne yazıldı: rapor ne olduğunu söyler
  const sorun = { satir: 2, kod: "barkod_rakam_degil", sutun: "barkod", deger: "K0012345678", param: { sonuc: "degistirir" } } as unknown as Parameters<typeof iceSorunMetni>[0];
  assert.match(iceSorunMetni(sorun, "tr", "KE"), /kayıtlı geçerli barkodunun yerine geçer: eski barkod okutulunca ürün artık bulunmaz/);
  assert.match(iceSorunMetni(sorun, "en", "KE"), /replaces the valid barcode saved on the product: scanning the old barcode no longer finds it/);
});

test("barkod yerine kod: ürünün kayıtlı geçerli barkodu korunur, satırın öbür hücreleri uygulanır ve önizleme söyler", () => {
  const [eski, eski2, eski3] = [ean("400000000301"), ean("400000000302"), ean("400000000303")];
  const katalog = [
    urun({ id: 1, sku: "9XTSTA", barkod: eski, kategoriYolu: "Banyo" }),
    urun({ id: 2, sku: "9XTSTB", barkod: eski2, kategoriYolu: "Banyo", arsivlendiAt: new Date("2026-01-01T00:00:00Z") }),
    urun({ id: 3, sku: "9XTSTC", barkod: eski3, kategoriYolu: "Banyo" }),
    urun({ id: 4, sku: "9XTSTD", barkod: "K0012345674", kategoriYolu: "Banyo" }),
  ];
  const satirlar: HamHucre[][] = [
    ["9XTSTA", "K0012345671", null, "900", null],
    ["9XTSTB", "K0012345672", null, null, null], // arşivden dönen
    ["9XTSTC", "K0012345673", null, null, null], // başka değişiklik yok
  ];
  const g = girdiPlani(girdisi(B, satirlar), katalog);
  g.geriArsivlenen.add(2);
  const r = planla(g);
  assert.deepEqual(
    r.plan.islemler.map((i) => [i.satir, i.tur, i.sonra]),
    [
      [2, "guncelle", { fiyat: 900_00 }],
      [3, "arsivden_al", {}],
    ],
    "kod hiçbir satırda yazılmaz",
  );
  assert.deepEqual([r.plan.sayilar.guncel, r.plan.sayilar.arsivden, r.plan.sayilar.degismeyen, r.plan.sayilar.hatali, r.plan.sayilar.uyarili], [1, 1, 1, 0, 3]);
  assert.deepEqual(r.plan.sayilar.uyariKodlari, { barkod_korundu: 3 });
  assert.equal(onaySayilari(r.plan.sayilar, String).supheli, "0", "onay penceresi yazılmayan koda 'olduğu gibi yazılacak' demez");
  assert.deepEqual(r.plan.sorunlar.map((x) => [x.satir, x.kod, x.seviye, x.sutun, x.deger]), [2, 3, 4].map((n) => [n, "barkod_korundu", "uyari", "barkod", `K001234567${n - 1}`]));
  for (const [n, barkod] of [[2, eski], [3, eski2], [4, eski3]] as const) {
    const x = r.isaretliler.find((i) => i.satir === n)!;
    assert.deepEqual([x.isaretler, x.nedenler.map((y) => y.kod)], [["barkod"], ["barkod_korundu"]], `${n}: grupta da`);
    const [tr, en] = [iceSorunMetni(x.nedenler[0], "tr", "KE"), iceSorunMetni(x.nedenler[0], "en", "KE")];
    assert.match(tr, new RegExp(`yazılmaz, ürünün kayıtlı geçerli barkodu ${barkod} yerinde kalır`));
    assert.match(tr, /öbür hücreleri uygulanır.*ürün sayfasından/);
    assert.match(en, new RegExp(`not saved, and the product keeps its valid saved barcode ${barkod}`));
    assert.match(en, /other cells of the row still apply.*product page/);
    assert.doesNotMatch(en, /[çğıöşüÇĞİÖŞÜ{}]/);
  }
  // Kod başka ürünün barkoduysa satır bugünkü gibi durur
  const baska = planla(girdiPlani(girdisi(["Panel no", ...B], [["1", null, "K0012345674", null, "250", null]]), katalog));
  assert.deepEqual([baska.plan.islemler.length, baska.plan.sorunlar.map((x) => x.kod)], [0, ["anahtar_baska_urunde"]]);
  // Uygulanmayan satır korumadan söz etmez
  const olmaz = planla(girdiPlani(girdisi(B, [["9XTSTA", "K0012345671", null, "olmaz", null]]), katalog));
  assert.deepEqual(olmaz.isaretliler[0].nedenler.map((x) => [x.kod, x.param?.sonuc]), [["barkod_rakam_degil", "uygulanmaz"]]);
});

test("onay: pencere geçersiz görünen barkodların sayısını da söyler; yoksa cümle yok", () => {
  const p = planKur(
    girdiPlani(
      girdisi(B, [
        ["9XTST1", "K0012345678", "Harfli", "100", "Banyo"],
        ["9XTST2", "12345", "Kısa", "100", "Banyo"],
        ["9XTST3", "14000000001010", "Sağlamasız koli", "100", "Banyo"],
        ["9XTST4", ean("400000000101"), "Geçerli", "0", "Banyo"],
        ["9XTST5", "K0012345679", "Uygulanmaz", null, "Banyo"],
      ]),
      [],
    ),
  );
  const sayilar = onaySayilari(p.sayilar, String);
  assert.deepEqual(sayilar, { yeni: "4", guncel: "0", arsivden: "0", h: "1", sifir: "1", sicrama: "0", barkod: "0", ilkBarkod: "0", supheli: "3" });
  const [tr, en] = [iceAktarmaMetinleri("tr"), iceAktarmaMetinleri("en")];
  assert.equal(
    tr.onay(sayilar),
    "4 ürün eklenecek, 0 ürün değişecek, 1 satır atlanacak. 1 ürünün fiyatı 0, 0 fiyat yarıdan fazla değişiyor, 0 ürünün kayıtlı barkodu değişiyor. 3 barkod geçersiz görünüyor, olduğu gibi yazılacak. Devam edilsin mi?",
  );
  assert.equal(
    en.onay(sayilar),
    "This adds 4 products, changes 0 and skips 1 row. 1 product costs 0, 0 prices change by more than half, 0 saved barcodes are replaced. 3 barcodes look invalid and are saved as they are. Continue?",
  );
  assert.match(en.onay({ ...sayilar, supheli: "1" }), / 1 barcode looks invalid and is saved as it is\. Continue\?$/);
  assert.doesNotMatch(tr.onay({ ...sayilar, supheli: "0" }) + en.onay({ ...sayilar, supheli: "0" }), /geçersiz|invalid/);
});

test("dosyada olmayan ürün sayısı: dosyadaki satırı uygulanmayan ürün dosyada sayılır; yalnız sayı, hiçbir şey yazılmaz", () => {
  const [b1, b2] = [ean("400000000211"), ean("400000000212")];
  const katalog = [urun({ id: 1, sku: "9XTSTA" }), urun({ id: 2, sku: "9XTSTB", barkod: b1 }), urun({ id: 3, sku: "9XTSTC.", barkod: b2 }), urun({ id: 4, sku: "9XTSTC" }), urun({ id: 5, sku: "9XTSTYOK" })];
  const K = ["Panel no", "SKU", "Barcode", "Name", "Price"];
  const olmayan = (...satirlar: HamHucre[][]) => {
    const p = planKur(girdiPlani(girdisi(K, satirlar), katalog));
    return [p.sayilar.dosyadaOlmayan, p.islemler.length];
  };
  assert.deepEqual(olmayan([null, "9XTSTA", null, null, null]), [4, 0]);
  // Okunamayan barkod: ürün stok kodundan ya da Panel no'dan bellidir
  assert.deepEqual(olmayan([null, "9XTSTA", "4.1E+12", null, "900"]), [4, 0]);
  assert.deepEqual(olmayan(["1", null, "4.1E+12", null, "900"]), [4, 0]);
  // Okunamayan stok kodu, okunan barkod
  assert.deepEqual(olmayan([null, "4.1E+12", b1, null, "900"]), [4, 0]);
  // İki ayrı ürünü gösteren satır: ikisi de dosyada
  assert.deepEqual(olmayan([null, "9XTSTA", b1, null, "900"]), [3, 0]);
  // Stok kodunun iki yazımı iki üründe: ikisi de
  assert.deepEqual(olmayan([null, "9XTSTC", null, null, "900"]), [3, 0]);
  // Panel no'su olmayan satırın barkodu
  assert.deepEqual(olmayan(["99", null, b1, null, "900"]), [4, 0]);
  assert.deepEqual(olmayan([null, "9XTSTHIC", "4.1E+12", null, "900"]), [5, 0], "hiçbir ürünü göstermeyen satır");
  assert.deepEqual(olmayan([null, "9XTSTA", "4.1E+12", null, "900"], [null, "9XTSTA", null, null, "900"]), [4, 0], "ürün bir kez");
});

test("onay: ilk barkodunu alan ürünler ayrı sayılır, kayıtlı barkodu değişenlerle karışmaz", () => {
  const katalog = [urun({ id: 1, sku: "9XTSTA" }), urun({ id: 2, sku: "9XTSTB" }), urun({ id: 3, sku: "9XTSTC", barkod: ean("400000000301") })];
  const p = planKur(
    girdiPlani(
      girdisi(B, [
        ["9XTSTA", ean("400000000311"), null, null, null],
        ["9XTSTB", ean("400000000312"), null, null, null],
        ["9XTSTC", ean("400000000313"), null, null, null],
        ["9XTSTD", ean("400000000314"), "Yeni", "100", "Banyo"], // yeni ürün "eklenecek"te sayılır
      ]),
      katalog,
    ),
  );
  assert.equal(p.sayilar.alanlar.barkod, 3, "Değişen alanlar: Barkod 3");
  const sayilar = onaySayilari(p.sayilar, String);
  assert.deepEqual([sayilar.barkod, sayilar.ilkBarkod], ["1", "2"]);
  const [tr, en] = [iceAktarmaMetinleri("tr"), iceAktarmaMetinleri("en")];
  assert.match(tr.onay(sayilar), /1 ürünün kayıtlı barkodu değişiyor, 2 ürüne ilk kez barkod yazılıyor\. Devam/);
  assert.match(en.onay(sayilar), /1 saved barcode is replaced, 2 products get their first barcode\. Continue/);
  assert.match(en.onay({ ...sayilar, barkod: "0", ilkBarkod: "1" }), /0 saved barcodes are replaced, 1 product gets its first barcode\. Continue/);
  assert.doesNotMatch(tr.onay({ ...sayilar, ilkBarkod: "0" }) + en.onay({ ...sayilar, ilkBarkod: "0" }), /ilk kez|first barcode/);
});

// ---------------------------------------------------------------- İşaretler

test("işaretler: ürünü belirlenemeyen ve uygulanmayan satır fiyatsız ve kategorisiz sayılmaz (kayıtlı ürün olduğu gibi kalır)", () => {
  const katalog = [
    urun({ id: 1, sku: "9XTSTA", kategoriYolu: "Banyo", fiyat: 500_00 }),
    urun({ id: 2, sku: "9XTSTB", barkod: ean("400000000211"), kategoriYolu: "Banyo", fiyat: 500_00 }),
    urun({ id: 3, sku: "9XTSTC", kategoriYolu: null, fiyat: 0 }),
  ];
  const isaret = (basliklar: string[], satirlar: HamHucre[][]) => {
    const r = planla(girdiPlani(girdisi(basliklar, satirlar), katalog));
    return Object.fromEntries(SATIR_ISARETLERI.map((i) => [i, r.isaretliler.filter((x) => x.isaretler.includes(i)).length]));
  };
  const K = ["Panel no", "SKU", "Barcode", "Name"];
  const bos = { tekrar: 0, barkod: 0, fiyatsiz: 0, kategorisiz: 0 };
  // Aynı dosya barkodsuz ve bozuk barkodla: fiyatsız ve kategorisiz aynı
  for (const ilk of [["1", null], [null, "9XTSTA"]]) {
    assert.deepEqual(isaret(K, [[...ilk, null, "Ad"]]), bos);
    assert.deepEqual(isaret(K, [[...ilk, "4.00E+12", "Ad"]]), { ...bos, barkod: 1 });
  }
  // İki ayrı ürün, olmayan Panel no, okunamayan stok kodu: ürün belli değil
  assert.deepEqual(isaret(K, [[null, "9XTSTA", ean("400000000211"), "Ad"]]), bos, "iki_urun");
  assert.deepEqual(isaret(K, [["99", null, null, "Ad"]]), bos, "panel_no_yok");
  assert.deepEqual(isaret(K, [[null, "4.00E+12", ean("400000000211"), "Ad"]]), bos, "okunamayan stok kodu");
  // Başka hücresi yüzünden uygulanmayan satır: kayıtlı fiyat ve kategori kalır, dosyadaki 0 ve "-" yazılmaz
  const U = ["SKU", "Name", "Price", "Category", "Unit"];
  assert.deepEqual(isaret(U, [["9XTSTA", null, "0", "-", "kutucuk"]]), bos);
  assert.deepEqual(isaret(U, [["9XTSTA", null, "0", "-", null]]), { ...bos, fiyatsiz: 1, kategorisiz: 1 }, "uygulanan satırda dosyadaki geçer");
  assert.deepEqual(isaret(U, [["9XTSTC", null, "900", "Banyo", "kutucuk"]]), { ...bos, fiyatsiz: 1, kategorisiz: 1 }, "kayıtlı ürün fiyatsız kalıyor");
});

test("işaretler: her grup kendi satırını bulur; satır birden çok işaret taşır, sonucu tektir", () => {
  const katalog = [
    urun({ id: 1, sku: "9XTSTA", barkod: ean("400000000201"), kategoriYolu: "Banyo" }),
    urun({ id: 2, sku: "9XTSTB", kategoriYolu: null }),
    urun({ id: 3, sku: "9XTSTC", kategoriYolu: "Banyo", fiyat: 0 }),
  ];
  const cift = ean("400000000202");
  const r = planla(
    girdiPlani(
      girdisi(B, [
        ["9XTSTA", null, null, null, null], // değişmeyen; boş fiyat ve kategori kayıtlı değeri korur: işaretsiz
        ["9XTSTB", null, null, "900", null], // değişen; kategorisi yok
        ["9XTSTC", null, "Yeni ad", null, null], // değişen; kayıtlı fiyat 0
        ["9XTSTD", cift, "Çift 1", "100", "Banyo"], // aynı barkod iki ayrı kodda
        ["9XTSTE", cift, "Çift 2", "100", "Banyo"],
        ["9XTSTF", "K0012345678", "Fiyatsız", null, null], // üç işaret birden
        ["9XTSTG", null, "Tam", "100", "Banyo"], // yeni, işaretsiz
        ["9XTSTH", null, "Sıfır", "0", "Banyo"], // yeni, fiyat 0: uygulanır ama fiyatsız
      ]),
      katalog,
    ),
  );
  assert.deepEqual(isaretleri(r), [
    [3, "degisen", ["kategorisiz"]],
    [4, "degisen", ["fiyatsiz"]],
    [5, "uygulanmayan", ["tekrar"]],
    [6, "uygulanmayan", ["tekrar"]],
    [7, "uygulanmayan", ["barkod", "fiyatsiz", "kategorisiz"]],
    [9, "yeni", ["fiyatsiz"]],
  ]);
  const s = r.plan.sayilar;
  assert.deepEqual([s.satir, s.yeni, s.guncel, s.arsivden, s.degismeyen, s.hatali], [8, 2, 2, 0, 1, 3]);
  assert.deepEqual(r.isaretliler[4].nedenler.map((x) => x.kod), ["barkod_rakam_degil", "yeni_urun_eksik"]);
});

test("işaretler: baştaki sıfırı düşmüş barkod kayıtlı barkodla eşleşir, geçersiz sayılmaz", () => {
  const sifirli = ean("0000001"); // EAN-8, tablo programı sıfırları siler
  const r = planla(girdiPlani(girdisi(B, [[null, String(Number(sifirli)), null, "900", null]]), [urun({ id: 1, barkod: sifirli, kategoriYolu: "Banyo" })]));
  assert.deepEqual(r.plan.sorunlar.map((x) => x.kod), ["sifir_farki"]);
  assert.deepEqual(r.isaretliler, []);
});

test("işaretler: planla'nın planı planKur'unkiyle aynıdır (karma ve eski taslaklar değişmez)", () => {
  const g = girdiPlani(girdisi(B, [["9XTSTA", "12345", "A", null, null]]), []);
  assert.deepEqual(planla(g).plan, planKur(g));
  assert.deepEqual(Object.keys(planKur(g)).sort(), ["hedef", "islemler", "sayilar", "sorunlar"]);
});

// ---------------------------------------------------------------- Denklik

/** Yinelenebilir sözde rastgele (mulberry32) */
function rastgele(tohum: number) {
  let t = tohum;
  return (n: number) => {
    t = (t + 0x6d2b79f5) | 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) % n;
  };
}

test("denklik: her satır tam bir sonuçtadır, sayılar ve gruplar tutar (300 rastgele dosya)", () => {
  for (let tohum = 1; tohum <= 300; tohum++) {
    const z = rastgele(tohum);
    const sec = <T,>(liste: readonly T[]) => liste[z(liste.length)];
    const kodlar = ["9XTST01", "9XTST01.", "9XTST02", "9XTST02.", "00456", "456.", "9XTST03", null];
    const barkodlar = [ean("400000000301"), ean("400000000302"), "K0012345678", "12345", "8.68E+12", null, null];
    const fiyatlar = ["100", "0", null, "abc", "250"];
    const kategoriler = ["Banyo", null, "-"];
    const katalog: KatalogSatiri[] = [];
    const [skular, brk] = [new Set<string>(), new Set<string>()];
    for (let id = 1; id <= z(6); id++) {
      const sku = sec(kodlar);
      const barkod = sec([ean("400000000301"), ean("400000000302"), null]);
      katalog.push(
        urun({
          id,
          sku: sku && !skular.has(sku) ? sku : null,
          barkod: barkod && !brk.has(barkod) ? barkod : null,
          fiyat: sec([0, 1_000_00]),
          kategoriYolu: sec(["Banyo", null]),
          arsivlendiAt: z(6) === 0 ? new Date("2026-01-01T00:00:00Z") : null,
        }),
      );
      if (sku) skular.add(sku);
      if (barkod) brk.add(barkod);
    }
    const satirlar = Array.from({ length: 1 + z(12) }, () => [sec(kodlar), sec(barkodlar), sec(["Ürün", null]), sec(fiyatlar), sec(kategoriler)] as HamHucre[]).filter((r) => r.some((h) => h !== null));
    if (!satirlar.length) continue;
    const g = girdiPlani(girdisi(B, satirlar), katalog);
    if (katalog[0]?.arsivlendiAt) g.geriArsivlenen.add(1);
    const { plan, isaretliler } = planla(g);
    const s = plan.sayilar;
    const ad = `tohum ${tohum}`;
    assert.equal(s.satir, satirlar.length, `${ad}: okunan satır`);
    assert.equal(s.yeni + s.guncel + s.arsivden + s.degismeyen + s.hatali, s.satir, `${ad}: sonuçların toplamı`);
    const hatali = new Set(plan.sorunlar.filter((x) => x.seviye === "hata" && x.satir != null).map((x) => x.satir!));
    const islem = new Map(plan.islemler.map((i) => [i.satir, i.tur]));
    const beklenen = (n: number): SatirDurumu => {
      if (hatali.has(n)) return "uygulanmayan";
      const t = islem.get(n);
      return t === "ekle" ? "yeni" : t === "arsivden_al" ? "arsivden" : t === "guncelle" ? "degisen" : "degismeyen";
    };
    for (const x of isaretliler) assert.equal(x.durum, beklenen(x.satir), `${ad}: satır ${x.satir}`);
    assert.equal(new Set(isaretliler.map((x) => x.satir)).size, isaretliler.length, `${ad}: satır bir kez`);
    // Yazılan hiçbir ürün iki yazımla çift açılmaz ve sonuçta fiyatsız ürün işaretsiz kalmaz
    const isaret = (i: SatirIsareti) => new Set(isaretliler.filter((x) => x.isaretler.includes(i)).map((x) => x.satir));
    for (const i of plan.islemler) if (i.tur === "ekle") assert.equal(isaret("fiyatsiz").has(i.satir), i.sonra.fiyat === 0, `${ad}: fiyat ${i.satir}`);
    for (const i of plan.islemler) if (i.tur === "ekle") assert.equal(isaret("kategorisiz").has(i.satir), !i.sonra.kategoriYolu, `${ad}: kategori ${i.satir}`);
    const gr = gruplariKur({ isaretliler, degisiklikler: degisiklikSatirlari(plan, katalog, true) }, 3)!;
    for (const i of SATIR_ISARETLERI) {
      assert.equal(gr.isaret[i], isaret(i).size, `${ad}: ${i} sayısı`);
      assert.equal(gr.isaretli[i].length, Math.min(3, gr.isaret[i]), `${ad}: ${i} ilk satırlar`);
    }
  }
});

test("denklik: tedarikçi dökümünde birleşen satırlar ayrı sayılır, kalan satır tekrar edendir ve numaralarını yazar; toplam dosyanın satır sayısıdır", () => {
  const D = ["Fatura Tarihi", "Madde Kodu", "Madde Açıklaması", "Renk Açıklaması", "Beden", "SKU", "BARKOD", "ETİKET", "KASA"];
  const satir = (tarih: string, kod: string, govde: string, kasa: number): HamHucre[] => [tarih, kod.slice(0, 9), `Deneme ${kod}`, "Mavi", ".", `${kod}.`, ean(govde), { n: 2000 }, { n: kasa }];
  const satirlar = [
    satir("01.03.2026", "9XTST0007106", "400000000401", 500),
    satir("01.04.2026", "9XTST0007106", "400000000401", 500), // birebir aynı: birleşir
    satir("01.03.2026", "9XTST0007107", "400000000402", 500),
    satir("01.05.2026", "9XTST0007107", "400000000402", 700), // daha yeni fatura: yalnız fiyat farkı, birleşir
    satir("01.05.2026", "9XTST0007108", "400000000403", 300),
    satir("02.05.2026", "9XTST0007106", "400000000401", 500), // birebir aynı: birleşir
    satir("02.03.2026", "9XTST0007107", "400000000402", 500), // eski faturanın aynısı: o da kalan satırda yazar
  ];
  const d = dokumGirdisi({ basliklar: D, satirlar: satirlar.map((r, i) => [i + 2, r]), notlar: [] }, { dil: "en", currency: "KES" });
  assert.ok(d && !("hata" in d), "döküm tanınır");
  const { plan, isaretliler } = planla(girdiPlani(d.girdi, []));
  const s = plan.sayilar;
  assert.equal(birlesenSatir(d.girdi), 4);
  assert.equal(s.yeni + s.guncel + s.arsivden + s.degismeyen + s.hatali + birlesenSatir(d.girdi), satirlar.length, "dosyanın bütün satırları");
  const tekrar = isaretliler.filter((x) => x.isaretler.includes("tekrar"));
  assert.deepEqual(tekrar.map((x) => [x.satir, x.durum, x.nedenler.map((n) => n.kod)]), [
    [2, "yeni", ["dokum_birlesen"]],
    [5, "yeni", ["dokum_eski_fatura", "dokum_birlesen"]],
  ]);
  const metin = (n: number, i: number, dil: "tr" | "en") => iceSorunMetni(tekrar[n].nedenler[i], dil, "KE");
  assert.equal(metin(0, 0, "tr"), "Aynı ürünün 2 satırı daha var, bununla birleştirildi: 3, 7");
  assert.equal(metin(0, 0, "en"), "2 more rows of the same product were merged into this one: 3, 7");
  assert.equal(metin(1, 1, "tr"), "Aynı ürünün 1 satırı daha var, bununla birleştirildi: 8", "eski faturanın 4. satırı kendi cümlesinde");
  assert.equal(metin(1, 1, "en"), "1 more row of the same product was merged into this one: 8");
  // Birleşme uyarı değildir: uyarı listesi ve sayacı yalnız fiyatı seçilen satırı taşır
  assert.deepEqual([plan.sayilar.uyarili, plan.sorunlar.map((x) => x.kod)], [1, ["dokum_eski_fatura"]]);
});

test("tekrar: çok faturada geçen ürünün satır numaraları kısalır, sayısı tamdır; açıklama birleşmeyi ve faturayı doğru anlatır", () => {
  const D = ["Fatura Tarihi", "Madde Kodu", "Madde Açıklaması", "Renk Açıklaması", "Beden", "SKU", "BARKOD", "ETİKET", "KASA"];
  const s: HamHucre[] = ["01.03.2026", "9XTST0007", "Deneme", "Mavi", ".", "9XTST0007106.", ean("400000000401"), { n: 2000 }, { n: 500 }];
  const d = dokumGirdisi({ basliklar: D, satirlar: Array.from({ length: 1200 }, (_, i) => [i + 2, s]), notlar: [] }, { dil: "tr", currency: "KES" });
  assert.ok(d && !("hata" in d));
  const x = planla(girdiPlani(d.girdi, [])).isaretliler.find((y) => y.isaretler.includes("tekrar"))!;
  assert.match(iceSorunMetni(x.nedenler[0], "tr", "KE"), /^Aynı ürünün 1\.199 satırı daha var, bununla birleştirildi: 3, 4, 5, .*, 22, …$/);
  // Fatura seçimi yalnız dökümde ve tarihler farklıysa (§10.16)
  assert.match(iceAktarmaMetinleri("tr").isaretAciklama.tekrar, /Tedarikçi dökümünde .*birleşir.*fatura tarihleri farklıysa en yeni faturanın fiyatı alınır/);
  assert.match(iceAktarmaMetinleri("en").isaretAciklama.tekrar, /In a supplier list, .*merged.*invoice dates differ, the newest invoice is used/);
});

// ---------------------------------------------------------------- Rapor

test("gruplar: işaretleri tutmayan eski raporda yok; değişiklikler tür başına ilk satırlarıyla", () => {
  assert.equal(gruplariKur({ degisiklikler: [] }, 50), null);
  const satirlar = [...Array.from({ length: 4 }, (_, i) => [`9XTST${i}`, null, `Yeni ${i}`, "100", "Banyo"]), ["9XTSTZ", null, null, "900", null]] as HamHucre[][];
  const katalog = [urun({ id: 1, sku: "9XTSTZ", kategoriYolu: "Banyo" })];
  const { plan, isaretliler } = planla(girdiPlani(girdisi(B, satirlar), katalog));
  const g = gruplariKur({ isaretliler, degisiklikler: degisiklikSatirlari(plan, katalog, true) }, 2)!;
  assert.deepEqual([g.degisiklik.ekle.length, g.degisiklik.guncelle.length, g.degisiklik.arsivden_al.length, g.birlesen], [2, 1, 0, 0]);
});

test("rapor: işaretli satırlar ayrı sayfada, işaret başına bir sütun; sayılar özette; eski raporda sayfa yok", async () => {
  const { plan, isaretliler } = planla(girdiPlani(girdisi(B, [["9XTST0001.", "K0012345678", "Deneme", null, null]]), []));
  const rapor: IceRapor = { sayfa: null, sutunlar: [], basliklar: [], dosyaNotlari: [], sorunlar: plan.sorunlar, hataliSatirlar: [], degisiklikler: [], isaretliler, birlesen: 3 };
  const oku = async (r: IceRapor, dil: "tr" | "en") => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await kitapBaytlari(raporKitabi(r, plan.sayilar, { dil, country: "KE", maliyet: true, currency: "KES", dosyaAdi: "x.xlsx" }))) as unknown as ArrayBuffer);
    return wb;
  };
  const en = await oku(rapor, "en");
  assert.deepEqual(en.worksheets.map((w) => w.name), ["Summary", "Changes", "Not applied", "Warnings", "Groups"]);
  const ws = en.getWorksheet("Groups")!;
  assert.deepEqual((ws.getRow(1).values as unknown[]).slice(1), ["Row", "Result", "SKU", "Barcode", "Name", "Repeated", "Invalid barcode", "No price", "No category", "Reason"]);
  const r2 = ws.getRow(2);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => r2.getCell(n).value), [2, "Not applied", "9XTST0001", "K0012345678", "Deneme", null, "Yes", "Yes", "Yes"]);
  assert.match(String(r2.getCell(10).value), /Not a barcode number.*needs Name and Price/);
  const oz: string[] = [];
  en.getWorksheet("Summary")!.eachRow((r) => void oz.push((r.values as unknown[]).slice(1).join("|")));
  assert.ok(oz.includes("No price|1") && oz.includes("Repeated|0") && oz.some((x) => x.startsWith("Merged into another row") && x.endsWith("|3")), oz.join(" / "));
  assert.ok((await oku(rapor, "tr")).getWorksheet("Gruplar"));
  const { isaretliler: _i, birlesen: _b, ...eski } = rapor;
  assert.equal((await oku(eski as IceRapor, "en")).getWorksheet("Groups"), undefined);
  void (_i as IsaretliSatir[] | undefined);
  void _b;
});
