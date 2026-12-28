// Kaçak raporu mağazada (PN13, K-13; docs/RAPORLAR.md › Kaçak raporu › Mağazada), veritabanısız:
// - hesap (src/lib/perakende/kacak.ts): onaya giren satırların farkı ürün başına, bugünkü alış maliyetiyle (sayım ekranının
//   kuralı), rapora girmeyenler sayılır, hareketler yalnız bilgi;
// - ekranın sınıfı: kafede "para", mağazada "hazır"; tipe bağlı değil; sekmeler mağazanın tipini görür;
// - mağaza bileşeni tl ailesine ulaşmaz, ₺ ya da TL yazmaz; sayfa mağazada kafe yükleyicisine inmez.
// Veritabanlı yarısı tests/kacak-magaza-db.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { magazaKacakDosyasi } from "../src/app/api/export/rapor/tablolar";
import { magazaKacakGizlenen, magazaKacakNotlari, magazaKacakOzeti } from "../src/app/panel/raporlar/kacak/magaza-notlari";
import { sectionTabsFor } from "../src/components/panel/nav";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { ekranParadaAcik, EKRAN_PARA_SINIFI } from "../src/lib/ekran-para";
import { paraBicimi } from "../src/lib/format";
import { magazaKacakRaporu, type MagazaSayimSatiri } from "../src/lib/perakende/kacak";
import { kacakMetin } from "../src/lib/perakende/kacak-metin";
import { farkDegeri, farkSatirDegeri, sifirlamaDahilNet } from "../src/lib/perakende/sayim-onay";
import { ekranTipteAcik, tipliEkran } from "../src/lib/sube-tipi";
import { bulguMetni, hazirEkranBulgulari } from "./helpers/para-agaci";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const NAIROBI = { businessType: "perakende", country: "KE" } as const;
const MOMBASA = { businessType: "kafe", country: "KE" } as const;
const IZMIR = { businessType: "perakende", country: "TR" } as const;

const satir = (x: Partial<MagazaSayimSatiri> & Pick<MagazaSayimSatiri, "belgeId" | "urunId" | "sayilan">): MagazaSayimSatiri => ({
  sayilmadi: false,
  kasadaYok: false,
  karar: null,
  fark: 0,
  beklenen: x.sayilan - (x.fark ?? 0),
  ...x,
});

const URUNLER = [
  { id: 1, ad: "Towel", sku: "TW-1", maliyet: 120_000 },
  { id: 2, ad: "Bedsheet", sku: "BS-2", maliyet: 250_000 },
  { id: 3, ad: "Pillow", sku: null, maliyet: null },
  { id: 4, ad: "Mug", sku: "MG-4", maliyet: 0 },
  { id: 5, ad: "Lamp", sku: "LP-5", maliyet: 99_950 },
];

test("hesap: onaya giren satırların farkı ürün başına, bugünkü alış maliyetiyle; iki sayımda geçen ürün toplanır", () => {
  const r = magazaKacakRaporu(
    "2026-12",
    [
      satir({ belgeId: 10, urunId: 1, sayilan: 7, fark: -3 }),
      satir({ belgeId: 11, urunId: 1, sayilan: 4, fark: -1 }),
      satir({ belgeId: 10, urunId: 2, sayilan: 12, fark: 2 }),
      satir({ belgeId: 10, urunId: 3, sayilan: 1, fark: -2 }),
      satir({ belgeId: 10, urunId: 4, sayilan: 5, fark: -5 }),
      satir({ belgeId: 11, urunId: 5, sayilan: 3, fark: 0 }),
      // Rapora girmeyenler
      satir({ belgeId: 10, urunId: 6, sayilan: 0, fark: null, sayilmadi: true, beklenen: 4 }),
      satir({ belgeId: 10, urunId: 7, sayilan: 2, fark: 2, kasadaYok: true, beklenen: null }),
      satir({ belgeId: 11, urunId: 8, sayilan: 1, fark: -9, karar: "ret" }),
      satir({ belgeId: 11, urunId: 9, sayilan: 1, fark: null, beklenen: null }),
    ],
    URUNLER,
    new Map([[1, { malKabul: 20, satis: 14, cikis: 1 }]]),
    { satir: 7, adlar: ["A", "B", "C", "D", "E", "F"] },
  );
  assert.equal(r.sayimSayisi, 2);
  const of = (id: number) => r.satirlar.find((l) => l.urunId === id);
  // Towel: iki sayımda −3 ve −1; beklenen 10 + 5, sayılan 7 + 4; değer 4 × 1.200 = 4.800 (alt birimde 480.000)
  assert.deepEqual(of(1), { urunId: 1, ad: "Towel", sku: "TW-1", sayim: 2, beklenen: 15, sayilan: 11, fark: -4, maliyet: 120_000, deger: -480_000, oran: 4 / 15, hareket: { malKabul: 20, satis: 14, cikis: 1 } });
  assert.equal(of(2)?.deger, 500_000);
  assert.deepEqual(of(2)?.hareket, { malKabul: 0, satis: 0, cikis: 0 }, "hareketi olmayan ürün sıfır");
  assert.equal(of(3)?.deger, null, "maliyeti girilmemiş: değer yok");
  assert.equal(of(4)?.deger, 0, "0 girilmiş maliyettir");
  assert.equal(of(5)?.deger, 0, "farkı 0: maliyet gerekmez");
  // Değer sayım ekranının kuralıyla aynı (KP-24b farkSatirDegeri)
  for (const [urunId, fark, maliyet] of [[1, -3, 120_000], [2, 2, 250_000], [5, -1, 99_950]] as const) {
    const tek = magazaKacakRaporu("2026-12", [satir({ belgeId: 1, urunId, sayilan: 5, fark })], URUNLER, new Map());
    const d = farkSatirDegeri({ sayilmadi: false, kasadaYok: false, karar: null, fark, beklenen: 5 - fark }, maliyet);
    assert.deepEqual({ tur: "tutar", tutar: tek.satirlar[0].deger }, d, `ürün ${urunId}`);
  }
  assert.equal(r.kacakToplam, -480_000);
  assert.equal(r.fazlaToplam, 500_000);
  assert.equal(r.net, 20_000);
  assert.deepEqual(r.kacaklar.map((l) => l.urunId), [1, 4, 3], "maliyeti 0 olan ve maliyeti girilmemiş ürün de eksiktir");
  assert.deepEqual(r.fazlalar.map((l) => l.urunId), [2]);
  // Sıra: değeri en eksi önce, değersiz (null) 0 sayılır, eşitlikte farkı en eksi, sonra ad
  assert.deepEqual(r.satirlar.map((l) => l.ad), ["Towel", "Mug", "Pillow", "Lamp", "Bedsheet"]);
  assert.deepEqual(r.maliyetsiz, ["Pillow"]);
  assert.deepEqual([r.sayilmayan, r.kasadaYok, r.reddedilen, r.farkBilinmiyor], [1, 1, 1, 1]);
  assert.deepEqual(r.bagsizSatis, { satir: 7, adlar: ["A", "B", "C", "D", "E"] });
});

test("hesap: alış maliyeti girilmemiş ürün listelerden düşmez; adedi yazılır, değeri uydurulmaz (yalnız fazla, yalnız maliyetsiz)", () => {
  // Hiçbir ürünün maliyeti yok: sayımda 1.000 + 27 adet fazla, 4 adet eksik
  const maliyetsizler = [
    { id: 11, ad: "Rug", sku: null, maliyet: null },
    { id: 12, ad: "Vase", sku: null, maliyet: null },
    { id: 13, ad: "Tray", sku: null, maliyet: null },
  ];
  const r = magazaKacakRaporu(
    "2026-12",
    [satir({ belgeId: 1, urunId: 11, sayilan: 27, fark: 27 }), satir({ belgeId: 1, urunId: 12, sayilan: 1_000, fark: 1_000 }), satir({ belgeId: 1, urunId: 13, sayilan: 2, fark: -4 })],
    maliyetsizler,
    new Map(),
  );
  assert.deepEqual(r.fazlalar.map((l) => [l.ad, l.fark, l.deger]), [["Vase", 1_000, null], ["Rug", 27, null]], "adedi en çok olan önce");
  assert.deepEqual(r.kacaklar.map((l) => [l.ad, l.fark, l.deger]), [["Tray", -4, null]]);
  assert.deepEqual(r.fazlaYon, { urun: 2, adet: 1_027, maliyetsizUrun: 2, maliyetsizAdet: 1_027 });
  assert.deepEqual(r.eksikYon, { urun: 1, adet: 4, maliyetsizUrun: 1, maliyetsizAdet: 4 });
  for (const dil of ["tr", "en"] as const) {
    const m = kacakMetin(dil);
    const b = ortakBicim(dil);
    const oz = magazaKacakOzeti(r, m, b);
    // Değer bilinmiyor: 0 yazılmaz, adet yazılır, hesaplanamadığı söylenir
    assert.deepEqual([oz.kacak.deger, oz.fazla.deger, oz.net.deger], [null, null, null], dil);
    assert.deepEqual([oz.kacak.adet, oz.fazla.adet, oz.net.adet], [4, 1_027, 1_023], dil);
    const soz = dil === "tr" ? /hesaplanamadı/ : /can't be worked out/;
    for (const x of [oz.kacak, oz.fazla, oz.net]) assert.match(x.alt, soz, `${dil}: ${x.alt}`);
    // Bu ürünler raporda: "Rapora girmeyenler" başlığının altında değil, kendi başlığında (başka not da yok)
    const notlar = magazaKacakNotlari(r, m, b);
    assert.deepEqual(notlar.map((x) => x.baslik), [dil === "tr" ? "Alış maliyeti girilmemiş ürünler" : "Products with no purchase cost"]);
    assert.match(notlar[0].metin, dil === "tr" ? /3 ürünün farkı \(4 adet eksik, 1\.027 adet fazla\)/ : /3 products with no purchase cost \(4 units short, 1,027 units over\)/);
  }
  // Fark yoksa değer 0'dır, "hesaplanamadı" değil
  const yok = magazaKacakOzeti(magazaKacakRaporu("2026-12", [satir({ belgeId: 1, urunId: 11, sayilan: 5, fark: 0 })], maliyetsizler, new Map()), kacakMetin.tr, ortakBicim("tr"));
  assert.deepEqual([yok.kacak.deger, yok.fazla.deger, yok.net.deger], [0, 0, 0]);
  assert.doesNotMatch([yok.kacak.alt, yok.fazla.alt, yok.net.alt].join(" "), /hesaplanamadı|maliyet/);
});

test("hesap: maliyetli ve maliyetsiz ürün birlikteyken bilinen değer ve dışında kalan ürün ve adet ayrı yazılır; maliyetsiz ürün listenin sonunda", () => {
  const r = magazaKacakRaporu(
    "2026-12",
    [
      satir({ belgeId: 1, urunId: 1, sayilan: 2, fark: -3 }), // 3 × 1.200
      satir({ belgeId: 1, urunId: 3, sayilan: 1, fark: -50 }), // maliyetsiz
      satir({ belgeId: 1, urunId: 4, sayilan: 1, fark: -5 }), // maliyeti 0 girilmiş
      satir({ belgeId: 1, urunId: 2, sayilan: 9, fark: 2 }), // 2 × 2.500
    ],
    URUNLER,
    new Map(),
  );
  assert.deepEqual(r.kacaklar.map((l) => l.ad), ["Towel", "Mug", "Pillow"], "değeri en yüksek önce, maliyetsiz sonda; maliyeti 0 olan da eksiktir");
  assert.deepEqual(r.eksikYon, { urun: 3, adet: 58, maliyetsizUrun: 1, maliyetsizAdet: 50 });
  const m = kacakMetin.tr;
  const oz = magazaKacakOzeti(r, m, ortakBicim("tr"));
  assert.equal(oz.kacak.deger, 360_000);
  assert.match(oz.kacak.alt, /^3 ürün, 58 adet\. 1 ürünün \(50 adet\) alış maliyeti yok, değeri eklenmedi$/);
  assert.equal(oz.fazla.deger, 500_000);
  assert.doesNotMatch(oz.fazla.alt, /maliyet/);
  assert.equal(oz.net.deger, 140_000);
  assert.match(oz.net.alt, /alış maliyeti olmayan 1 ürün \(50 adet\) hariç/);
  // Dosyanın özetinde değer boş kalır, açıklama adedi de söyler
  const dosya = magazaKacakDosyasi(magazaKacakRaporu("2026-12", [satir({ belgeId: 1, urunId: 3, sayilan: 60, fark: 59 })], URUNLER, new Map()), "Örnek Mağaza", "tr");
  const ozet = dosya.sayfalar[0].tablolar[0].satirlar.map((x) => x.hucreler);
  assert.deepEqual(ozet[0], [m.kacak, 0, "0 ürün"]);
  assert.equal(ozet[1][1], null, "bilinmeyen tutar 0 yazılmaz");
  assert.match(String(ozet[1][2]), /^59 adet: 1 ürün, .*hesaplanamadı$/);
  assert.equal(ozet[2][1], null);
});

test("hesap: sayılmayan ürün Sıfırla ile onaylandıysa kaçaktır (onay penceresinin değeriyle aynı); Değiştirme'de, reddedilende ve beklenen artı değilse değil", () => {
  // Kasanın yazdığı satır: sayılan 0, beklenen N, fark −N, sayılmadı
  const kayip = (urunId: number, beklenen: number, o: Partial<MagazaSayimSatiri> = {}) => satir({ belgeId: 1, urunId, sayilan: 0, beklenen, fark: -beklenen, sayilmadi: true, sifirla: true, ...o });
  const satirlar = [kayip(1, 5), satir({ belgeId: 1, urunId: 2, sayilan: 9, fark: -1, sifirla: true }), kayip(3, 2), kayip(4, 3, { karar: "ret" }), kayip(5, -2)];
  const r = magazaKacakRaporu("2026-12", satirlar, URUNLER, new Map());
  const of = (id: number) => r.satirlar.find((l) => l.urunId === id);
  assert.deepEqual(of(1), { urunId: 1, ad: "Towel", sku: "TW-1", sayim: 1, beklenen: 5, sayilan: 0, fark: -5, maliyet: 120_000, deger: -600_000, oran: 1, hareket: { malKabul: 0, satis: 0, cikis: 0 }, sifirlandi: true });
  assert.ok(!("sifirlandi" in of(2)!), "sayılan üründe işaret yok");
  assert.equal(r.kacakToplam, -850_000);
  // Maliyeti girilmemiş ürünün kaybı adetle; reddedilen ve beklenen eksi olan girmez, sayısı yazılır
  assert.deepEqual([of(3)?.fark, of(3)?.deger, r.maliyetsiz], [-2, null, ["Pillow"]]);
  assert.deepEqual([of(4), of(5), r.sayilmayan], [undefined, undefined, 2]);
  const maliyetli = satirlar.map((x) => ({ ...x, maliyet: URUNLER.find((u) => u.id === x.urunId)?.maliyet }));
  assert.equal(r.net, sifirlamaDahilNet(farkDegeri(maliyetli)), "onay penceresinin sıfırlama dahil net değeri");
  // Değiştirme (ya da karar yok): stok olduğu gibi kalır, kayıp değil
  const d = magazaKacakRaporu("2026-12", satirlar.map((x) => ({ ...x, sifirla: false })), URUNLER, new Map());
  assert.deepEqual([d.kacakToplam, d.sayilmayan, d.satirlar.map((l) => l.urunId)], [-250_000, 4, [2]]);
});

test("hesap: kasanın beklenen göndermediği satırda beklenen sayılan − fark; katalogda olmayan ürün kimliğiyle; en çok on", () => {
  const r = magazaKacakRaporu("2026-11", [satir({ belgeId: 1, urunId: 99, sayilan: 3, fark: -2, beklenen: null })], [], new Map());
  assert.equal(r.satirlar[0].beklenen, 5);
  assert.equal(r.satirlar[0].ad, "#99");
  assert.equal(r.satirlar[0].deger, null);
  const cok = magazaKacakRaporu(
    "2026-11",
    Array.from({ length: 12 }, (_, i) => satir({ belgeId: 1, urunId: i + 1, sayilan: 1, fark: -(i + 1) })),
    Array.from({ length: 12 }, (_, i) => ({ id: i + 1, ad: `U${String(i + 1).padStart(2, "0")}`, sku: null, maliyet: 100 })),
    new Map(),
  );
  assert.equal(cok.kacaklar.length, 10);
  assert.equal(cok.kacaklar[0].urunId, 12, "en çok kaçan önce");
  assert.equal(cok.satirlar.length, 12);
});

test("hesap: listeler kesilince alış maliyeti olmayan ürün maliyetlilerin arkasında kaybolmaz; iki pay da onar, gösterilmeyen sayılır", () => {
  // İki yönde de 10 maliyetli ürün (eksikte maliyet 0 girilmiş) ve çok adetli bir maliyetsiz
  const on = Array.from({ length: 10 }, (_, i) => i + 1);
  const urunler = [
    ...on.map((i) => ({ id: i, ad: `Pin ${i}`, sku: null, maliyet: 100 })),
    ...on.map((i) => ({ id: 20 + i, ad: `Hook ${i}`, sku: null, maliyet: 0 })),
    { id: 40, ad: "Curtain", sku: null, maliyet: null },
    { id: 41, ad: "Rug", sku: null, maliyet: null },
  ];
  const satirlar = [
    ...on.map((i) => satir({ belgeId: 1, urunId: i, sayilan: 2, fark: 1 })),
    ...on.map((i) => satir({ belgeId: 1, urunId: 20 + i, sayilan: 1, fark: -1 })),
    satir({ belgeId: 1, urunId: 40, sayilan: 900, fark: 900 }),
    satir({ belgeId: 1, urunId: 41, sayilan: 0, fark: -500 }),
  ];
  const r = magazaKacakRaporu("2026-12", satirlar, urunler, new Map());
  assert.equal(r.fazlalar.length, 11);
  assert.equal(r.fazlalar.at(-1)?.ad, "Curtain", "maliyetsiz ürün değerlilerin ardından");
  assert.equal(r.kacaklar.length, 11);
  assert.equal(r.kacaklar.at(-1)?.ad, "Rug", "maliyeti 0 girilmiş on ürün maliyetsizi düşürmez");
  for (const dil of ["tr", "en"] as const) assert.deepEqual(magazaKacakGizlenen(r, kacakMetin(dil), ortakBicim(dil)), { kacak: null, fazla: null }, `${dil}: hepsi listede`);

  // İki pay da 10'dan çoksa ayrı ayrı kesilir; gösterilmeyen ürün sayısı ve tam tablonun adı yazılır
  const cok = Array.from({ length: 13 }, (_, i) => i + 1);
  const k = magazaKacakRaporu(
    "2026-12",
    [...cok.map((i) => satir({ belgeId: 1, urunId: i, sayilan: 20, fark: i })), ...cok.slice(0, 12).map((i) => satir({ belgeId: 1, urunId: 50 + i, sayilan: 60, fark: 20 + i })), satir({ belgeId: 1, urunId: 90, sayilan: 1, fark: -1 })],
    [...cok.map((i) => ({ id: i, ad: `Priced ${i}`, sku: null, maliyet: 100 })), ...cok.map((i) => ({ id: 50 + i, ad: `Unpriced ${i}`, sku: null, maliyet: null }))],
    new Map(),
  );
  assert.deepEqual(k.fazlalar.map((l) => l.fark), [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 32, 31, 30, 29, 28, 27, 26, 25, 24, 23], "önce en değerli on, ardından maliyetsizlerden adedi en çok on");
  assert.deepEqual(magazaKacakGizlenen(k, kacakMetin.tr, ortakBicim("tr")), { kacak: null, fazla: "5 ürün daha var; hepsi alttaki “Bütün ürünler (26)” tablosunda." });
  assert.deepEqual(magazaKacakGizlenen(k, kacakMetin.en, ortakBicim("en")), { kacak: null, fazla: "5 more products are not shown; they are all in the “All products (26)” table below." });
  // Dosya listeleri değil bütün ürünleri yazar: kesinti yok
  assert.equal(magazaKacakDosyasi(k, "Örnek Mağaza", "tr").sayfalar[1].tablolar[0].satirlar.length, 26);
});

test("not: maliyeti girilmemiş ürün raporda olduğu için kendi başlığında; rapora girmeyenler ayrı, ekranda ve dosyada", () => {
  const r = magazaKacakRaporu(
    "2026-12",
    [satir({ belgeId: 1, urunId: 3, sayilan: 60, fark: 59 }), satir({ belgeId: 1, urunId: 6, sayilan: 0, fark: null, sayilmadi: true, beklenen: 4 })],
    URUNLER,
    new Map(),
  );
  for (const [dil, maliyetsiz, girmeyen] of [["tr", "Alış maliyeti girilmemiş ürünler", "Rapora girmeyenler"], ["en", "Products with no purchase cost", "Not in the report"]] as const) {
    const notlar = magazaKacakNotlari(r, kacakMetin(dil), ortakBicim(dil));
    assert.deepEqual(notlar.map((x) => x.baslik), [maliyetsiz, girmeyen], dil);
    assert.match(notlar[0].metin, /Pillow/);
    assert.doesNotMatch(notlar[1].metin, /Pillow|59/, `${dil}: rapordaki ürün rapora girmeyenlerde sayılmaz`);
    const ust = magazaKacakDosyasi(r, "Örnek Mağaza", dil).ustSatirlar;
    assert.ok(ust.some((x) => x.startsWith(`${maliyetsiz}: `) && x.includes("Pillow")), `${dil}: ${ust.join(" | ")}`);
    assert.ok(ust.some((x) => x.startsWith(`${girmeyen}: `) && !x.includes("Pillow")), `${dil}: ${ust.join(" | ")}`);
  }
  assert.deepEqual(magazaKacakNotlari(magazaKacakRaporu("2026-12", [satir({ belgeId: 1, urunId: 1, sayilan: 5, fark: 0 })], URUNLER, new Map()), kacakMetin.tr, ortakBicim("tr")), []);
});

test("ekran: kafede para, mağazada hazır; tipe bağlı değil; sekmeler mağazanın tipini görür, Türkiye'de dört sekme", () => {
  assert.deepEqual(EKRAN_PARA_SINIFI["/panel/raporlar/kacak"], { ad: "Kaçak raporu", sinif: "para", perakende: "hazir" });
  assert.equal(tipliEkran("/panel/raporlar/kacak"), undefined);
  for (const tip of [NAIROBI, MOMBASA, IZMIR, null]) assert.equal(ekranTipteAcik("/panel/raporlar/kacak", tip), true, JSON.stringify(tip));
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak", "KES", NAIROBI), true);
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak", "KES", MOMBASA), false, "Kenya kafesinde Türk lirası reçetesiyle: kapalı");
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak", "TRY", IZMIR), true);
  const ad = (tip: typeof NAIROBI | typeof MOMBASA | null, para: string | null) => sectionTabsFor("raporlar", "admin", tip as never, para).map((t) => t.href);
  assert.deepEqual(ad(NAIROBI, "KES"), ["/panel/raporlar/kacak", "/panel/raporlar/kayip"]);
  assert.deepEqual(ad(MOMBASA, "KES"), [], "Kenya kafesinde Kayıp önleme tek: sekme yok");
  assert.deepEqual(ad(null, "TRY"), ["/panel/raporlar", "/panel/raporlar/iscilik", "/panel/raporlar/kacak", "/panel/raporlar/kayip"]);
  assert.deepEqual(ad(null, null), ad(null, "TRY"), "Tümü");
});

test("tarama: mağaza bileşeni tl ailesine ulaşmaz, ₺ ya da TL yazmaz, Türk lirasına sabitlenmez; şilin tam yazılır", () => {
  assert.deepEqual(hazirEkranBulgulari("src/app/panel/raporlar/kacak/magaza.tsx").map(bulguMetni), []);
  // Tutar alt birimden şubenin biçimine (KES kuruşsuz)
  const kes = paraBicimi("KES");
  assert.equal(kes.tl(-480_000 / 100), kes.tl(-4_800));
  assert.match(kes.tl(4_800), /^4\.800\s*KES$/);
  assert.doesNotMatch(kes.tl2(999.5), /₺|TL/);
});

test("sayfa: mağazada kafe yükleyicisine inmeden mağaza bileşenine döner; kafe yolu (Tuzla, Marina, Tümü) bugünkü gibi", () => {
  const src = read("src/app/panel/raporlar/kacak/page.tsx");
  const kapi = src.indexOf('tipKapisi("/panel/raporlar/kacak"');
  const magaza = src.indexOf("<MagazaKacak");
  const kafe = src.indexOf("await loadLeakReport(");
  assert.ok(kapi > 0 && magaza > kapi && kafe > magaza, "kapı → mağaza → kafe sırası");
  assert.match(src, /if \(tip && isTuruOf\(tip\.businessType\) === "perakende"\) return <MagazaKacak/);
  // Mağaza bileşeni seçili şubenin para biçimiyle ve sekmeleri tip ve para birimiyle çizer
  const m = read("src/app/panel/raporlar/kacak/magaza.tsx");
  assert.match(m, /seciliPara\(\)/);
  assert.match(m, /tip=\{tip\} para=\{para\.birim\}/);
});
