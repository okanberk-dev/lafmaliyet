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
import { iceSorunMetni } from "../src/lib/perakende/ice-aktarma-metin";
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

test("barkod: EAN-8, UPC-A, EAN-13 ve koli kodu (14 hane) uyarı almaz", () => {
  const satirlar = [ean("4000001"), ean("40000000001"), ean("400000000102"), "14000000001010"].map((b, i) => [`9XTST${i}`, b, `Ürün ${i}`, "100", "Banyo"]);
  assert.deepEqual(planKur(girdiPlani(girdisi(B, satirlar), [])).sorunlar, []);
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

// ---------------------------------------------------------------- İşaretler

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

test("denklik: tedarikçi dökümünde birleşen satırlar ayrı sayılır; toplam dosyanın satır sayısıdır", () => {
  const D = ["Fatura Tarihi", "Madde Kodu", "Madde Açıklaması", "Renk Açıklaması", "Beden", "SKU", "BARKOD", "ETİKET", "KASA"];
  const satir = (tarih: string, kod: string, govde: string, kasa: number): HamHucre[] => [tarih, kod.slice(0, 9), `Deneme ${kod}`, "Mavi", ".", `${kod}.`, ean(govde), { n: 2000 }, { n: kasa }];
  const satirlar = [
    satir("01.03.2026", "9XTST0007106", "400000000401", 500),
    satir("01.04.2026", "9XTST0007106", "400000000401", 500), // birebir aynı: birleşir
    satir("01.03.2026", "9XTST0007107", "400000000402", 500),
    satir("01.05.2026", "9XTST0007107", "400000000402", 700), // daha yeni fatura: yalnız fiyat farkı, birleşir
    satir("01.05.2026", "9XTST0007108", "400000000403", 300),
  ];
  const d = dokumGirdisi({ basliklar: D, satirlar: satirlar.map((r, i) => [i + 2, r]), notlar: [] }, { dil: "en", currency: "KES" });
  assert.ok(d && !("hata" in d), "döküm tanınır");
  const { plan, isaretliler } = planla(girdiPlani(d.girdi, []));
  const s = plan.sayilar;
  assert.equal(birlesenSatir(d.girdi), 2);
  assert.equal(s.yeni + s.guncel + s.arsivden + s.degismeyen + s.hatali + birlesenSatir(d.girdi), satirlar.length, "dosyanın bütün satırları");
  assert.deepEqual(isaretliler.filter((x) => x.isaretler.includes("tekrar")).map((x) => [x.durum, x.nedenler[0].kod]), [["yeni", "dokum_eski_fatura"]]);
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
