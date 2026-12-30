// Geri alınan içe aktarmanın arşivde bıraktığı kopya (docs/PERAKENDE-KATALOG.md §10.15), veritabanısız.
//
// Eski sürüm noktasız kodu yeni ürün sayardı: "X." satıştayken "X" ikinci ürün olarak açıldı, aktarma geri alınınca barkoduyla
// arşive kalktı. Aynı dosya yeniden yüklenince barkod o kopyayı, stok kodu satıştaki ürünü gösterir.
//
// devir      Barkod satıştaki ürüne geçer, arşivdeki kopya barkodunu bırakır; geri alma ikisini de eski haline döndürür.
// ret        Satıştaki ürünün kendi barkodu varsa ya da hangi ürün olduğu belli değilse satır uygulanmaz, ne yapılacağı yazılır.
// arşiv      Aynı stok kodlu ürün satıştayken arşivdeki kopya geri gelmez; iki ürünlü cümleler arşivdekini söyler.
//
// Kodlar, barkodlar ve adlar uydurmadır.

import assert from "node:assert/strict";
import { test } from "node:test";

import { basliklariTani, girdiKur, girdiOku, girdiSutunlari, type IceSorunKodu } from "../src/lib/perakende/ice-aktarma";
import type { HamHucre } from "../src/lib/perakende/ice-aktarma-dosya";
import { iceSorunMetni } from "../src/lib/perakende/ice-aktarma-metin";
import { degisiklikSatirlari, geriAlmaOzu, geriAlmaPlani, planKur, planOzu, type AktarmaKaydi, type KatalogSatiri, type Plan } from "../src/lib/perakende/ice-aktarma-plan";
import { gs1SaglamaHanesi } from "../src/lib/perakende/katalog";

const KE = { country: "KE", currency: "KES" } as const;
const ean = (govde: string) => govde + gs1SaglamaHanesi(govde);
const ARSIV = "2026-12-01T09:00:00.000Z";
const KOD = "9XTST0001015";
const BARKOD = ean("400000000901");
const BASKA = ean("400000000902");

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

const asil = (o: Partial<KatalogSatiri> = {}) => urun({ id: 1, ad: "Deneme Havlu", sku: `${KOD}.`, ...o });
const kopya = (o: Partial<KatalogSatiri> = {}) => urun({ id: 2, rev: 2, ad: "Deneme Havlu", sku: KOD, barkod: BARKOD, arsivlendiAt: ARSIV, ...o });

const B = ["Panel ID", "SKU", "Barcode", "Name", "Price"];
/** Şablon biçimli dosyanın planı (ilk veri satırı 2); `geri`: geri almayla arşivlenmiş ürünler */
function plan(satirlar: HamHucre[][], katalog: KatalogSatiri[], geri: number[] = [2]): Plan {
  const g = girdiKur({ basliklar: B, satirlar: satirlar.map((r, i) => [i + 2, r]), notlar: [] }, basliklariTani(B, { ...KE, maliyet: true }));
  assert.ok("girdi" in g, "girdi kurulur");
  return planKur({
    satirlar: girdiOku(g.girdi, girdiSutunlari(g.girdi.sutunlar, KE.country), { ...KE }),
    katalog,
    geriArsivlenen: new Set(geri),
    sube: { ...KE, vergiVarsayilani: null },
    maliyet: true,
  });
}
const kodlar = (p: Plan): IceSorunKodu[] => p.sorunlar.map((x) => x.kod);
const metin = (p: Plan, dil: "tr" | "en") => p.sorunlar.map((x) => iceSorunMetni(x, dil, "KE")).join("\n");

test("devir: stok kodu satıştaki ürünü, barkod geri alınan aktarmanın kopyasını gösteriyor: barkod satıştaki ürüne geçer", () => {
  const p = plan([[null, KOD, BARKOD, "Deneme Havlu", "1200"]], [asil(), kopya()]);
  assert.deepEqual(p.islemler, [
    { tur: "guncelle", satir: 2, id: 1, rev: 1, once: { barkod: null, fiyat: 1_000_00 }, sonra: { barkod: BARKOD, fiyat: 1_200_00 }, veren: { id: 2, rev: 2, barkod: BARKOD } },
  ]);
  assert.deepEqual([p.sayilar.guncel, p.sayilar.arsivden, p.sayilar.yeni, p.sayilar.hatali], [1, 0, 0, 0], "kopya ayrıca sayılmaz");
  assert.deepEqual(p.hedef, [1, 2], "iki ürün de kilitlenir");
  assert.deepEqual(kodlar(p), ["barkod_devralindi"]);
  assert.match(metin(p, "tr"), /arşiv/);
  assert.match(metin(p, "en"), /archive/);
  assert.deepEqual(degisiklikSatirlari(p, [asil(), kopya()], true)[0].alanlar.barkod, [null, BARKOD], "önizleme barkodun geldiğini gösterir");
});

test("devir: yalnız barkodu olan satır ve Panel no'yla gelen satır da satıştaki ürüne gider", () => {
  for (const satir of [
    [null, null, BARKOD, null, "1200"],
    ["1", null, BARKOD, null, "1200"],
    ["1", `${KOD}.`, BARKOD, null, "1200"],
  ]) {
    const p = plan([satir], [asil(), kopya()]);
    assert.deepEqual(
      p.islemler.map((i) => (i.tur === "ekle" ? null : [i.tur, i.id, i.sonra.barkod, i.veren?.id])),
      [["guncelle", 1, BARKOD, 2]],
      JSON.stringify(satir),
    );
  }
});

test("devir: aktarmadan sonra aynı dosya 0 işlem; kopya barkodsuz kalınca satır yine satıştaki ürünü bulur", () => {
  const p = plan([[null, KOD, BARKOD, "Deneme Havlu", "1200"]], [asil({ rev: 2, barkod: BARKOD, fiyat: 1_200_00 }), kopya({ rev: 3, barkod: null })]);
  assert.deepEqual([p.islemler.length, p.sayilar.degismeyen, p.sayilar.hatali], [0, 1, 0]);
});

test("devir: karma veren ürünü de taşır (kopya önizlemeden sonra değişirse uygulama durur); devri olmayan planın karması aynı kalır", () => {
  const satir: HamHucre[][] = [[null, KOD, BARKOD, null, null]];
  const bir = planOzu(plan(satir, [asil(), kopya()]));
  const iki = planOzu(plan(satir, [asil(), kopya({ rev: 3 })]));
  assert.notEqual(bir, iki);
  assert.equal(planOzu(plan([[null, KOD, null, null, "1200"]], [asil()], [])), `[["guncelle",2,1,1,{"fiyat":120000}]]`);
});

test("devir: aynı kopyaya giden iki satır birbirini durdurur", () => {
  const p = plan(
    [
      [null, KOD, BARKOD, null, "1200"],
      ["2", "9XTSTBASKA", null, null, null],
    ],
    [asil(), kopya()],
  );
  assert.equal(p.islemler.length, 0);
  assert.deepEqual([...new Set(kodlar(p))], ["ayni_urun"]);
});

test("ret: satıştaki ürünün kendi barkodu varsa barkod taşınmaz; cümle arşivdeki kopyayı ve yapılacak işi söyler", () => {
  for (const satir of [
    [null, KOD, BARKOD, null, "1200"],
    [null, null, BARKOD, null, "1200"],
    ["1", KOD, BARKOD, null, "1200"],
  ]) {
    const p = plan([satir], [asil({ barkod: BASKA }), kopya()]);
    assert.equal(p.islemler.length, 0, JSON.stringify(satir));
    assert.deepEqual(kodlar(p), ["arsiv_kopyasinda"], JSON.stringify(satir));
    const tr = metin(p, "tr");
    const en = metin(p, "en");
    assert.ok(tr.includes("arşivde") && tr.includes(BASKA) && /hücreye onu yazın/.test(tr), tr);
    assert.ok(en.includes("archived") && en.includes(BASKA) && /type it in the cell/.test(en), en);
    // İşleyen yol: barkod satıştaki üründen silinir, dosya yeniden yüklenir. Kopyayı arşivden aldırmaz: bekleyen okutmalar ona bağlanır,
    // bitmiş sayımda da orada kalırdı
    assert.match(tr, /Dosyadaki doğruysa Deneme Havlu \(\S+\) ürününün barkodunu ürün sayfasından silin, sonra aynı dosyayı yeniden yükleyin/);
    assert.match(en, /If the one in the file is right, remove the barcode of Deneme Havlu \(\S+\) on its page, then upload the same file again/);
    assert.ok(!/arşivden alın/.test(tr) && !/restore/.test(en), tr + en);
    assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(en), en);
  }
});

test("ret: aynı stok kodu satışta iki üründeyse hangisi olduğu sorulur; Panel no'su yazılan satır devri yapar", () => {
  const ikinci = urun({ id: 3, ad: "Deneme Havlu İki", sku: `${KOD}`, barkod: null });
  const arsivdeki = kopya({ sku: `${KOD}..` });
  const p = plan([[null, KOD, BARKOD, null, "1200"]], [asil(), arsivdeki, ikinci]);
  assert.deepEqual([p.islemler.length, kodlar(p)], [0, ["arsivde_ikiz"]]);
  assert.match(metin(p, "tr"), /Panel no/);
  const q = plan([["3", KOD, BARKOD, null, "1200"]], [asil(), arsivdeki, ikinci]);
  assert.deepEqual(q.islemler.map((i) => (i.tur === "ekle" ? null : [i.id, i.veren?.id])), [[3, 2]]);
});

test("arşiv: aynı stok kodlu ürün satıştayken kopya arşivden geri gelmez; değilse bugünkü gibi döner", () => {
  // Satır kopyayı Panel no'suyla gösteriyor
  const p = plan([["2", KOD, null, null, "1200"]], [asil(), kopya()]);
  assert.deepEqual([p.islemler.length, p.sayilar.arsivden, kodlar(p)], [0, 0, ["arsivde_ikiz"]]);
  assert.match(metin(p, "tr"), /arşivde/);
  // Satıştaki ikiz yok: geri alınmış aktarmanın ürünü arşivden döner
  const q = plan([[null, KOD, BARKOD, null, "1200"]], [kopya()]);
  assert.deepEqual(q.islemler.map((i) => i.tur), ["arsivden_al"]);
  // Satır kopyaya kimsede olmayan yeni bir kod veriyor: iki ürün aynı kodda kalmaz, döner
  const r = plan([[null, "9XTSTYENI", BARKOD, null, "1200"]], [asil(), kopya()]);
  assert.deepEqual(r.islemler.map((i) => (i.tur === "ekle" ? null : [i.tur, i.id, i.sonra.sku])), [["arsivden_al", 2, "9XTSTYENI"]]);
});

test("arşiv: aynı dosya iki yazımı da arşivden alırsa ikisi de döner ama satırlar uyarı alır; öbür satırı hatalıysa ya da kodu değişiyorsa uyarı yok", () => {
  const ikisi = [asil({ rev: 2, ad: "Deneme Bir", barkod: BASKA, arsivlendiAt: ARSIV }), kopya({ ad: "Deneme İki" })];
  const p = plan([[null, null, BASKA, null, "1200"], [null, null, BARKOD, null, "1200"]], ikisi, [1, 2]);
  assert.deepEqual([p.sayilar.arsivden, p.sayilar.hatali, p.sayilar.uyarili, p.sayilar.uyariKodlari], [2, 0, 2, { arsivden_ikiz: 2 }]);
  const uyari = (dil: "tr" | "en") => p.sorunlar.map((x) => [x.satir, x.seviye, iceSorunMetni(x, dil, "KE")]);
  assert.deepEqual(uyari("tr"), [
    [2, "uyari", `Aynı stok kodlu başka bir ürün de bu dosyayla satışa dönüyor: Deneme İki (${KOD}). İki kod yalnız sondaki noktayla ayrılıyor; biri fazlaysa aktarmadan sonra onu ürün sayfasından arşivleyin`],
    [3, "uyari", `Aynı stok kodlu başka bir ürün de bu dosyayla satışa dönüyor: Deneme Bir (${KOD}.). İki kod yalnız sondaki noktayla ayrılıyor; biri fazlaysa aktarmadan sonra onu ürün sayfasından arşivleyin`],
  ]);
  assert.equal(uyari("en")[1][2], `Another product with the same SKU also goes back on sale with this file: Deneme Bir (${KOD}.). The two SKUs differ only by a dot at the end; if one of them is extra, archive it on its page after the import`);
  assert.ok(!/arşivden alınmaz/.test(metin(p, "tr")), "iki ürün de döner");
  // Satırlardan biri uygulanmıyorsa satışa yalnız biri döner
  const q = plan([[null, null, BASKA, null, "olmaz"], [null, null, BARKOD, null, "1200"]], ikisi, [1, 2]);
  assert.deepEqual([q.sayilar.arsivden, q.sayilar.uyariKodlari], [1, {}]);
  // Biri dosyada yeni kod alıyor
  const r = plan([[null, "9XTSTYENI", BASKA, null, null], [null, null, BARKOD, null, "1200"]], ikisi, [1, 2]);
  assert.deepEqual([r.sayilar.arsivden, r.sayilar.uyariKodlari], [2, {}]);
  // Panel no'lu satır ile barkodlu satır
  const t = plan([["1", null, null, null, "1200"], [null, null, BARKOD, null, "1200"]], ikisi, [1, 2]);
  assert.deepEqual([t.sayilar.arsivden, t.sayilar.uyariKodlari], [2, { arsivden_ikiz: 2 }]);
});

test("arşiv: elle arşivlenen ürünün barkodu taşınmaz; iki ürünlü cümleler arşivdekini söyler", () => {
  const p = plan([[null, KOD, BARKOD, null, "1200"]], [asil(), kopya()], []);
  assert.deepEqual([p.islemler.length, kodlar(p)], [0, ["iki_urun"]]);
  assert.equal(metin(p, "tr"), `Barkod Deneme Havlu (${BARKOD}, arşivde) ürününün, SKU Deneme Havlu (${KOD}.) ürününün`);
  assert.equal(metin(p, "en"), `The barcode belongs to Deneme Havlu (${BARKOD}, archived), the SKU to Deneme Havlu (${KOD}.)`);
  // İki yazım da arşivde
  const q = plan([[null, KOD, null, null, "1200"]], [asil({ arsivlendiAt: ARSIV }), kopya({ barkod: null })], []);
  assert.deepEqual(kodlar(q), ["stok_kodu_iki_urunde"]);
  assert.ok(metin(q, "tr").includes(`Deneme Havlu (${KOD}., arşivde) / Deneme Havlu (${KOD}, arşivde)`), metin(q, "tr"));
  // Panel no başka ürünü gösteriyor, barkod arşivdekinde
  const r = plan([["3", null, BARKOD, null, null]], [urun({ id: 3, sku: "9XTSTUC" }), kopya()], []);
  assert.deepEqual(kodlar(r), ["anahtar_baska_urunde"]);
  assert.ok(metin(r, "tr").includes(`(${BARKOD}, arşivde)`), metin(r, "tr"));
});

// ---------------------------------------------------------------- Geri alma

const kayitlar: AktarmaKaydi[] = [
  { urunId: 1, satirNo: 2, islem: "guncellendi", once: { barkod: null, fiyat: 1_000_00 }, sonra: { barkod: BARKOD, fiyat: 1_200_00 }, revSonra: 2 },
  { urunId: 2, satirNo: 2, islem: "guncellendi", once: { barkod: BARKOD }, sonra: { barkod: null }, revSonra: 3 },
];
const sonrasi = (o: { asil?: Partial<KatalogSatiri>; kopya?: Partial<KatalogSatiri> } = {}) => [
  asil({ rev: 2, barkod: BARKOD, fiyat: 1_200_00, ...o.asil }),
  kopya({ rev: 3, barkod: null, ...o.kopya }),
];
const geri = (guncel: KatalogSatiri[]) => geriAlmaPlani(kayitlar, guncel, guncel, new Set());

test("geri alma: barkod arşivdeki kopyaya döner; kopya arşivde kalır, sayılarda satıştaki ürün bir kez geçer", () => {
  const g = geri(sonrasi());
  assert.deepEqual(
    g.adimlar.map((a) => [a.urunId, a.karar, a.once, a.arsivle, a.veren === true]),
    [
      [1, "geri_alindi", { barkod: null, fiyat: 1_000_00 }, false, false],
      [2, "geri_alindi", { barkod: BARKOD }, false, true],
    ],
  );
  assert.deepEqual([g.geriDonen, g.arsivlenen, g.atlanan], [1, 0, { degisti: 0, cakisma: 0, stok: 0 }]);
});

test("geri alma: ikisinden biri sonradan değiştiyse ikisi de olduğu gibi kalır", () => {
  for (const guncel of [sonrasi({ asil: { rev: 9 } }), sonrasi({ kopya: { rev: 9 } })]) {
    const g = geri(guncel);
    assert.deepEqual(g.adimlar.map((a) => a.karar), ["atlandi_degisti", "atlandi_degisti"]);
    assert.deepEqual([g.geriDonen, g.atlanan.degisti], [0, 1], "bir ürün gibi sayılır");
  }
  // Satıştaki ürünün eski kodu başka üründe: kopya da barkodunu geri istemez
  const kodlu: AktarmaKaydi[] = [{ ...kayitlar[0], once: { barkod: null, sku: "9XTSTESKI" }, sonra: { barkod: BARKOD, sku: `${KOD}.` } }, kayitlar[1]];
  const guncel = [...sonrasi(), urun({ id: 3, sku: "9XTSTESKI" })];
  const c = geriAlmaPlani(kodlu, guncel, guncel, new Set());
  assert.deepEqual([c.adimlar.map((a) => a.karar), c.atlanan.cakisma], [["atlandi_cakisma", "atlandi_cakisma"], 1]);
  assert.notEqual(geriAlmaOzu(geri(sonrasi())), geriAlmaOzu(geri(sonrasi({ kopya: { rev: 9 } }))));
});

/** 1 numaralı ürünün `alan`ı içe aktarmada değişti (eski → yeni); `obur` aynı katalogdaki öbür ürün. Kararı ve sayıları döner */
function geriKarari(alan: "sku" | "barkod", eski: string, yeni: string, obur: Partial<KatalogSatiri>, o: { islem?: AktarmaKaydi["islem"]; onceden?: boolean } = {}) {
  const k: AktarmaKaydi[] = [{ urunId: 1, satirNo: 2, islem: o.islem ?? "guncellendi", once: { [alan]: eski }, sonra: { [alan]: yeni }, revSonra: 2 }];
  const guncel = [asil({ rev: 2, [alan]: yeni }), urun({ id: 5, ...obur })];
  const onceden = { sku: new Set<number>(), barkod: new Set<number>(), ...(o.onceden ? { [alan]: new Set([5]) } : {}) };
  const g = geriAlmaPlani(k, guncel, guncel, new Set(), true, onceden);
  return g.adimlar[0].karar;
}

test("geri alma: eski stok kodunun öbür yazımı satıştaki başka ürüne verildiyse çakışmadır, iki yazım satışta iki üründe kalmaz", () => {
  assert.equal(geriKarari("sku", "9XTSTF.", "9XTSTG", { sku: "9XTSTF" }), "atlandi_cakisma");
  assert.equal(geriKarari("sku", "9XTSTF", "9XTSTG", { sku: "9XTSTF." }), "atlandi_cakisma");
  // Kod yalnız kendisindeyse döner
  assert.equal(geriKarari("sku", "9XTSTF.", "9XTSTG", { sku: "9XTSTBASKA" }), "geri_alindi");
});

test("geri alma: öbür yazım arşivdeki üründeyse ya da ikiz aktarmadan önce de satıştaysa çakışma değildir; aynen eşit kod her zaman çakışmadır", () => {
  assert.equal(geriKarari("sku", "9XTSTF.", "9XTSTG", { sku: "9XTSTF", arsivlendiAt: ARSIV }), "geri_alindi");
  assert.equal(geriKarari("sku", "9XTSTF.", "9XTSTG", { sku: "9XTSTF" }, { onceden: true }), "geri_alindi", "iki yazım zaten iki üründeydi");
  // Stok kodu şubede tekildir (arşiv dahil): aynen eşit kod yazılamaz
  for (const o of [{}, { onceden: true }]) assert.equal(geriKarari("sku", "9XTSTF.", "9XTSTG", { sku: "9XTSTF.", arsivlendiAt: ARSIV }, o), "atlandi_cakisma");
  // Arşivden alınan ürün geri almada arşive döner: satışta yine tek ürün kalır
  assert.equal(geriKarari("sku", "9XTSTF.", "9XTSTG", { sku: "9XTSTF" }, { islem: "arsivden_alindi" }), "arsivlendi");
  assert.equal(geriKarari("sku", "9XTSTF.", "9XTSTG", { sku: "9XTSTF." }, { islem: "arsivden_alindi" }), "atlandi_cakisma");
});

test("geri alma: eski barkodun denk yazımı (12, 13 ve 14 hane) satıştaki başka üründeyse çakışmadır, arşivdekinde değildir", () => {
  const upc = "036000291452";
  for (const denk of [`0${upc}`, `00${upc}`]) {
    assert.equal(geriKarari("barkod", upc, BASKA, { barkod: denk }), "atlandi_cakisma", denk);
    assert.equal(geriKarari("barkod", denk, BASKA, { barkod: upc }), "atlandi_cakisma", denk);
    assert.equal(geriKarari("barkod", upc, BASKA, { barkod: denk, arsivlendiAt: ARSIV }), "geri_alindi", denk);
    assert.equal(geriKarari("barkod", upc, BASKA, { barkod: denk }, { onceden: true }), "geri_alindi", denk);
  }
  assert.equal(geriKarari("barkod", upc, BASKA, { barkod: upc, arsivlendiAt: ARSIV }), "atlandi_cakisma", "aynen eşit barkod arşivde de olsa tekildir");
  assert.equal(geriKarari("barkod", upc, BASKA, { barkod: ean("400000000905") }), "geri_alindi");
});

test("geri alma: denk barkodlu öbür ürünü bu geri alma arşive kaldırıyorsa çakışma değildir; arşive kalkmıyorsa çakışmadır", () => {
  const upc = "036000291452";
  // İçe aktarma 1'in barkodunu değiştirdi ve denk barkodlu 5'i arşivden aldı: önce satışta yalnız 1 vardı, geri almadan sonra da öyle
  const kayitlar: AktarmaKaydi[] = [
    { urunId: 1, satirNo: 2, islem: "guncellendi", once: { barkod: upc }, sonra: { barkod: BASKA }, revSonra: 2 },
    { urunId: 5, satirNo: 3, islem: "arsivden_alindi", once: {}, sonra: {}, revSonra: 4 },
  ];
  const kararlar = (o: { rev?: number; stokta?: boolean } = {}) => {
    const guncel = [asil({ rev: 2, barkod: BASKA }), urun({ id: 5, rev: o.rev ?? 4, barkod: `0${upc}` })];
    return geriAlmaPlani(kayitlar, guncel, guncel, new Set(o.stokta ? [5] : []), true, { sku: new Set(), barkod: new Set() }).adimlar.map((a) => a.karar);
  };
  assert.deepEqual(kararlar(), ["geri_alindi", "arsivlendi"]);
  // 5 satışta kalıyor (stoğa girdi ya da sonradan değişti): iki denk barkod satışta iki üründe kalırdı
  assert.deepEqual(kararlar({ stokta: true }), ["atlandi_cakisma", "atlandi_stok"]);
  assert.deepEqual(kararlar({ rev: 5 }), ["atlandi_cakisma", "atlandi_degisti"]);
});

test("geri alma: barkodu devralan ürün çakışma sayılmaz, kopya barkodunu geri alır", () => {
  assert.deepEqual(geri(sonrasi()).adimlar.map((a) => a.karar), ["geri_alindi", "geri_alindi"]);
});
