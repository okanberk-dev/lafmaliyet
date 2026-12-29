// Mağaza'da eksiye düşen ürünler (docs/MAGAZA-STOK.md › Mağaza'da eksiye düşen ürün): satış hep Mağaza'dan düşer, iç depodaki
// ürün satılınca Mağaza eksiye iner. Sayı, Bugün'ün satırı ve Stok özeti'nin uyarısı. Bütün veriler uydurma.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement } from "react";

import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { bekleyenCumlesi, bekleyenYolu, type BekleyenBelge, type BekleyenGiris } from "../src/lib/perakende/bekleyen-belge";
import { magazaEksi, type MagazaEksi } from "../src/lib/perakende/magaza-eksi";
import { MAGAZA_EKSI_YOLU, MAGAZA_STOK_YOLU } from "../src/lib/perakende/magaza-ekranlari";
import { magazaGunuSatirlari, type MagazaGunu } from "../src/lib/perakende/magaza-gunu";
import { stokOzetiAdresi, type StokOzetiEkranVerisi } from "../src/lib/perakende/stok-ozeti";

import { dildeCiz } from "./helpers/kullanici-cizimleri";

const require = createRequire(import.meta.url);
const sunucu = require.resolve("server-only");
require.cache[sunucu] = { id: sunucu, filename: sunucu, loaded: true, exports: {} } as unknown as NodeJS.Module;
const TURKCE = new Set<string>(TURKCE_ASCII);

test("sayı: Mağaza = toplam − depolar; eksiye düşen ürünler ve depoda adedi olanlar; hiç yoksa null", () => {
  assert.deepEqual(magazaEksi([[1, 17], [2, -2], [3, 0], [4, 5]], [[7, 1, 18], [7, 3, 0], [7, 4, 5]]), { urun: 2, depoda: 1 });
  // Toplamı olmayan ama depoda kaydı olan ürün de (toplam 0, depo 3): Mağaza −3
  assert.deepEqual(magazaEksi([], [[7, 1, 3]]), { urun: 1, depoda: 1 });
  // Bir depoda eksi, ötekinde artı: depoların toplamı
  assert.deepEqual(magazaEksi([[1, -1]], [[7, 1, 2], [8, 1, -2]]), { urun: 1, depoda: 0 });
  // Depo dağılımı bilinmiyor: toplam Mağaza'nındır
  assert.deepEqual(magazaEksi([[1, -1], [2, 4]], null), { urun: 1, depoda: 0 });
  assert.equal(magazaEksi([[1, 4], [2, 0]], [[7, 1, 4]]), null);
});

const T12: BekleyenGiris = { id: 12, tur: "transfer", girenler: [[1, 18]] };

test("kasanın uygulamasını bekleyen belge: karşıladığı ürüne yeniden transfer istenmez, karşılamadığı sayılmaya devam eder", () => {
  // Mağaza −1, iç depoda 18; 18 adetlik transfer tamamlandı ama kasa henüz uygulamadı. Sayı listeninki kalır
  assert.deepEqual(magazaEksi([[1, 17]], [[7, 1, 18]], [T12]), { urun: 1, depoda: 0, bekleyen: { belgeler: [{ id: 12, tur: "transfer" }], duzelen: 1 } });
  // Adedi yetmiyor: Mağaza −5, yoldaki 3, iç depoda ondan sonra 15 kalır
  assert.deepEqual(magazaEksi([[1, 13]], [[7, 1, 18]], [{ ...T12, girenler: [[1, 3]] }]), { urun: 1, depoda: 1, bekleyen: { belgeler: [{ id: 12, tur: "transfer" }], duzelen: 0 } });
  // Yetmiyor ve iç depoda da kalmıyor: transfer önerilmez
  assert.deepEqual(magazaEksi([[1, -2]], [[7, 1, 3]], [{ ...T12, girenler: [[1, 3]] }]), { urun: 1, depoda: 0, bekleyen: { belgeler: [{ id: 12, tur: "transfer" }], duzelen: 0 } });
  // İki üründen yalnız biri transferde
  assert.deepEqual(magazaEksi([[1, 17], [2, 4]], [[7, 1, 18], [7, 2, 6]], [T12]), { urun: 2, depoda: 1, bekleyen: { belgeler: [{ id: 12, tur: "transfer" }], duzelen: 1 } });
  // Başka ürünün transferi haber değildir
  assert.deepEqual(magazaEksi([[1, 17]], [[7, 1, 18]], [{ ...T12, girenler: [[9, 18]] }]), { urun: 1, depoda: 1 });
  // Mal kabul ve onaylı sayım da Mağaza'ya ekler ama iç depodan almaz; farkı henüz hesaplanmamış sayımın ne ekleyeceği bilinmez
  assert.deepEqual(magazaEksi([[1, -4]], null, [{ id: 13, tur: "mal_kabul", girenler: [[1, 3]] }, { id: 14, tur: "sayim", girenler: [[1, 1]] }]), {
    urun: 1,
    depoda: 0,
    bekleyen: { belgeler: [{ id: 13, tur: "mal_kabul" }, { id: 14, tur: "sayim" }], duzelen: 1 },
  });
  assert.deepEqual(magazaEksi([[1, 13]], [[7, 1, 18]], [{ id: 13, tur: "mal_kabul", girenler: [[1, 3]] }]), { urun: 1, depoda: 1, bekleyen: { belgeler: [{ id: 13, tur: "mal_kabul" }], duzelen: 0 } });
  assert.deepEqual(magazaEksi([[1, -1]], null, [{ id: 15, tur: "sayim", hesapta: true, girenler: [] }]), { urun: 1, depoda: 0 });
  // Stoğu azaltan fark ürünü düzeltmez
  assert.deepEqual(magazaEksi([[1, -1]], null, [{ id: 14, tur: "sayim", girenler: [[1, -2]] }]), { urun: 1, depoda: 0 });
  assert.equal(magazaEksi([[1, 5]], null, [T12]), null, "eksi yoksa bekleyen belge haber değildir");
});

const D13: BekleyenGiris = { id: 13, tur: "mal_kabul", depo: "Arka depo", girenler: [[1, 50]] };

test("iç depoya giren bekleyen belge: Mağaza'yı düzeltmez, adedi iç depoya sayılır; ürün için yeniden mal kabul istenmez", () => {
  const belge = { id: 13, tur: "mal_kabul" as const, depo: "Arka depo" };
  // Mağaza −3, iç depo boş, iç depoya 50 geliyor: şimdi transfer edilecek mal yok (depoda 0)
  assert.deepEqual(magazaEksi([[1, -3]], [], [D13]), { urun: 1, depoda: 0, bekleyen: { belgeler: [belge], duzelen: 0, depoyaGelen: 1 } });
  // İki eksi üründen biri belgede
  assert.deepEqual(magazaEksi([[1, -3], [2, -1]], [], [D13]), { urun: 2, depoda: 0, bekleyen: { belgeler: [belge], duzelen: 0, depoyaGelen: 1 } });
  // İç depodan 10 çıkacak, 30 girecek; Mağaza ondan sonra da −4
  assert.deepEqual(magazaEksi([[1, -14]], [], [{ ...T12, girenler: [[1, 10]] }, { ...D13, girenler: [[1, 30]] }]), {
    urun: 1,
    depoda: 0,
    bekleyen: { belgeler: [{ id: 12, tur: "transfer" }, belge], duzelen: 0, depoyaGelen: 1 },
  });
  // Bekleyen transfer Mağaza'yı düzeltiyorsa iç depoya giren haber değildir
  assert.deepEqual(magazaEksi([[1, 17]], [[7, 1, 18]], [T12, D13]), { urun: 1, depoda: 0, bekleyen: { belgeler: [{ id: 12, tur: "transfer" }], duzelen: 1 } });
  // İç depoda şimdi de varsa çaresi bugünkü transferdir
  assert.deepEqual(magazaEksi([[1, 1]], [[7, 1, 4]], [D13]), { urun: 1, depoda: 1 });
  // İç deponun onaylı sayımı: fazlası girer; malın orada olmadığını söylüyorsa transfer önerilmez
  assert.deepEqual(magazaEksi([[1, -3]], [], [{ id: 14, tur: "sayim", depo: "Arka depo", girenler: [[1, 40]] }]), {
    urun: 1,
    depoda: 0,
    bekleyen: { belgeler: [{ id: 14, tur: "sayim", depo: "Arka depo" }], duzelen: 0, depoyaGelen: 1 },
  });
  assert.deepEqual(magazaEksi([[1, 1]], [[7, 1, 4]], [{ id: 14, tur: "sayim", depo: "Arka depo", girenler: [[1, -4]] }]), { urun: 1, depoda: 0 });
  assert.deepEqual(magazaEksi([[1, -3]], [], [{ id: 15, tur: "sayim", depo: "Arka depo", hesapta: true, girenler: [] }]), { urun: 1, depoda: 0 }, "adedi bilinmeyen sayım ürünle eşleşmez");
});

test("bekleyen belgenin cümlesi: iç deponun adıyla", () => {
  assert.equal(bekleyenCumlesi([D13], "tr"), "Mal kabul #13 (Arka depo) tamamlandı, kasanın uygulaması bekleniyor");
  assert.equal(bekleyenCumlesi([D13, { id: 16, tur: "mal_kabul" }], "tr"), "Mal kabul #13 (Arka depo), #16 tamamlandı, kasanın uygulaması bekleniyor");
  assert.equal(bekleyenCumlesi([{ id: 15, tur: "sayim", depo: "Arka depo", hesapta: true }], "tr"), "Sayım #15 (Arka depo) bitirildi: kasa farkı hesaplayınca onay ister");
  assert.equal(bekleyenCumlesi([D13], "en"), "Goods receipt #13 (Arka depo) is complete, waiting for the till to apply it");
  assert.equal(bekleyenYolu([D13]), "/panel/magaza/mal-kabul/13");
});

test("bekleyen belgenin cümlesi ve adresi: numarasıyla; çok belge sayıyla, listesine", () => {
  const cumle = (b: Parameters<typeof bekleyenCumlesi>[0], dil = "tr") => bekleyenCumlesi(b, dil);
  assert.equal(cumle([T12]), "Transfer #12 tamamlandı, kasanın uygulaması bekleniyor");
  assert.equal(cumle([T12, { id: 14, tur: "transfer" }]), "Transfer #12, #14 tamamlandı, kasanın uygulaması bekleniyor");
  assert.equal(cumle([{ id: 13, tur: "mal_kabul" }, T12]), "Transfer #12 tamamlandı, mal kabul #13 tamamlandı, kasanın uygulaması bekleniyor");
  assert.equal(cumle([{ id: 14, tur: "sayim" }]), "Sayım #14 onaylandı, kasanın uygulaması bekleniyor");
  assert.equal(cumle([{ id: 15, tur: "sayim", hesapta: true }]), "Sayım #15 bitirildi: kasa farkı hesaplayınca onay ister");
  assert.equal(cumle([T12, { id: 15, tur: "sayim", hesapta: true }]), "Transfer #12 tamamlandı, kasanın uygulaması bekleniyor; sayım #15 bitirildi: kasa farkı hesaplayınca onay ister");
  assert.equal(cumle([1, 2, 3, 4].map((id) => ({ id, tur: "transfer" }))), "4 transfer tamamlandı, kasanın uygulaması bekleniyor");
  assert.equal(cumle([T12], "en"), "Stock transfer #12 is complete, waiting for the till to apply it");
  assert.equal(cumle([T12, { id: 14, tur: "transfer" }], "en"), "Stock transfers #12, #14 are complete, waiting for the till to apply them");
  assert.equal(cumle([{ id: 13, tur: "mal_kabul" }, { id: 14, tur: "sayim" }], "en"), "Goods receipt #13 is complete, count #14 is approved, waiting for the till to apply them");
  assert.equal(cumle([{ id: 15, tur: "sayim", hesapta: true }], "en"), "Count #15 is finished: it needs approval once the till works out the difference");
  assert.equal(cumle([1, 2, 3, 4].map((id) => ({ id, tur: "mal_kabul" })), "en"), "4 goods receipts are complete, waiting for the till to apply them");

  assert.equal(bekleyenYolu([T12]), "/panel/magaza/depo-transferi/12");
  assert.equal(bekleyenYolu([{ id: 13, tur: "mal_kabul" }]), "/panel/magaza/mal-kabul/13");
  assert.equal(bekleyenYolu([{ id: 14, tur: "sayim" }]), "/panel/magaza/sayim/14");
  assert.equal(bekleyenYolu([{ id: 13, tur: "mal_kabul" }, T12, { id: 14, tur: "transfer" }]), "/panel/magaza/depo-transferi");
});

test("adres: Stok özeti'nin Mağaza ve eksi süzgeci", () => {
  assert.equal(MAGAZA_EKSI_YOLU, stokOzetiAdresi(MAGAZA_STOK_YOLU, { yer: null, suzgec: "eksi" }));
});

const bos: MagazaGunu = { sayim: null, malKabul: { sayi: 0, id: null }, onay: null, cikis: { sayi: 0, id: null } };
const satirOf = (eksi: MagazaEksi, dil: "tr" | "en") => magazaGunuSatirlari({ ...bos, eksi: { ...eksi, an: "x" } }, dil, () => "24 Ara 21:05")[0];
const satir = (urun: number, depoda: number, dil: "tr" | "en") => satirOf({ urun, depoda }, dil);
const bekleyen = (duzelen: number, ...idler: number[]) => ({ belgeler: idler.map((id) => ({ id, tur: "transfer" as const })), duzelen });

test("Bugün'ün satırı: kaç ürün, kaçı iç depoda, çaresi; az kalandan önce, önemli", () => {
  assert.deepEqual(satir(3, 2, "tr"), {
    key: "eksi",
    metin: "Mağaza'da 3 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); 2 ürün iç depoda var: depo transferiyle taşıyın; kalan 1 ürün için mal kabulü tamamlayın ya da sayın",
    href: MAGAZA_EKSI_YOLU,
    ton: "onay",
  });
  assert.equal(satir(3, 3, "tr").metin, "Mağaza'da 3 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); hepsi iç depoda var: depo transferiyle taşıyın");
  assert.equal(satir(1, 1, "tr").metin, "Mağaza'da 1 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); iç depoda var: depo transferiyle taşıyın");
  assert.equal(satir(3, 0, "tr").metin, "Mağaza'da 3 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); mal kabulü tamamlayın ya da sayın", "hiçbiri iç depoda değil");
  assert.match(satir(1, 1, "en").metin, /^1 item is below zero on the Shop floor .*; it is in the stockroom: move it with a stock transfer$/);
  assert.match(satir(3, 2, "en").metin, /^3 items are below zero .*; 2 of them are in the stockroom: move them with a stock transfer; for the other one, complete the goods receipt or count it$/);
  assert.match(satir(3, 1, "en").metin, /; 1 of them is in the stockroom: move it with a stock transfer; for the other 2, complete the goods receipt or count them$/);
  assert.match(satir(1, 0, "en").metin, /24 Ara 21:05\); complete the goods receipt or count it$/);
  assert.match(satir(3, 0, "en").metin, /24 Ara 21:05\); complete the goods receipt or count them$/);
  const hepsi = magazaGunuSatirlari({ ...bos, onay: { id: 1 }, eksi: { urun: 1, depoda: 0, an: "x" }, azKalan: { sayi: 2, an: "x" } }, "tr");
  assert.deepEqual(hepsi.map((x) => x.key), ["onay", "eksi", "az-kalan"]);
  assert.equal(magazaGunuSatirlari(bos, "tr").some((x) => x.key === "eksi"), false);
});

test("Bugün'ün satırı: bekleyen transfer karşılıyorsa transfer istenmez, belgeye götürür; karşılamadığını yine söyler", () => {
  assert.deepEqual(satirOf({ urun: 1, depoda: 0, bekleyen: bekleyen(1, 12) }, "tr"), {
    key: "eksi",
    metin: "Mağaza'da 1 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); transfer #12 tamamlandı, kasanın uygulaması bekleniyor",
    href: "/panel/magaza/depo-transferi/12",
    ton: "onay",
  });
  assert.equal(satirOf({ urun: 2, depoda: 0, bekleyen: bekleyen(2, 12, 14) }, "tr").href, "/panel/magaza/depo-transferi");
  const kalan = satirOf({ urun: 3, depoda: 1, bekleyen: bekleyen(1, 12) }, "tr");
  assert.equal(
    kalan.metin,
    "Mağaza'da 3 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); transfer #12 tamamlandı, kasanın uygulaması bekleniyor; ondan sonra da eksi kalan 1 ürün iç depoda var: depo transferiyle taşıyın; kalan 1 ürün için mal kabulü tamamlayın ya da sayın",
  );
  assert.equal(kalan.href, MAGAZA_EKSI_YOLU, "kalan ürün varken liste");
  const depodaYok = satirOf({ urun: 3, depoda: 0, bekleyen: bekleyen(1, 12) }, "tr");
  assert.equal(depodaYok.href, MAGAZA_EKSI_YOLU);
  assert.match(depodaYok.metin, /bekleniyor; ondan sonra da eksi kalan 2 ürün için mal kabulü tamamlayın ya da sayın$/);
  assert.match(satirOf({ urun: 3, depoda: 0, bekleyen: bekleyen(1, 12) }, "en").metin, /apply it; 2 items stay below zero after that: complete the goods receipt or count them$/);
  assert.match(satirOf({ urun: 2, depoda: 0, bekleyen: bekleyen(1, 12) }, "en").metin, /apply it; 1 item stays below zero after that: complete the goods receipt or count it$/);
  assert.match(satirOf({ urun: 1, depoda: 0, bekleyen: bekleyen(1, 12) }, "en").metin, /^1 item is below zero .*; stock transfer #12 is complete, waiting for the till to apply it$/);
  assert.match(satirOf({ urun: 3, depoda: 2, bekleyen: bekleyen(1, 12) }, "en").metin, /apply it; 2 items stay below zero after that and are in the stockroom: move them with a stock transfer$/);
  assert.match(satirOf({ urun: 3, depoda: 1, bekleyen: bekleyen(1, 12) }, "en").metin, /apply it; 1 item stays below zero after that and is in the stockroom: move it with a stock transfer; for the other one, complete the goods receipt or count it$/);
});

const depoya = (depoyaGelen: number, duzelen = 0, ...once: BekleyenBelge[]) => ({ belgeler: [...once, { id: 13, tur: "mal_kabul" as const, depo: "Back room" }], duzelen, depoyaGelen });

test("Bugün'ün satırı: iç depoya giren belge bekliyorsa transfer kasadan sonra; bağlantı eksi listesi", () => {
  const hepsi = satirOf({ urun: 1, depoda: 0, bekleyen: depoya(1) }, "tr");
  assert.equal(
    hepsi.metin,
    "Mağaza'da 1 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); mal kabul #13 (Back room) tamamlandı, kasanın uygulaması bekleniyor; kasa uygulayınca depo transferiyle taşıyın",
  );
  assert.equal(hepsi.href, MAGAZA_EKSI_YOLU, "belge uygulanınca da eksi kalır");
  assert.match(satirOf({ urun: 3, depoda: 0, bekleyen: depoya(1) }, "tr").metin, /bekleniyor; kasa uygulayınca iç depoya girecek 1 ürünü depo transferiyle taşıyın; kalan 2 ürün için mal kabulü tamamlayın ya da sayın$/);
  assert.match(satirOf({ urun: 1, depoda: 0, bekleyen: depoya(1) }, "en").metin, /; goods receipt #13 \(Back room\) is complete, waiting for the till to apply it; after that, move it with a stock transfer$/);
  assert.match(satirOf({ urun: 3, depoda: 0, bekleyen: depoya(2) }, "en").metin, /; after that, 2 items will be in the stockroom: move them with a stock transfer; for the other one, complete the goods receipt or count it$/);
  assert.match(satirOf({ urun: 3, depoda: 0, bekleyen: depoya(1) }, "en").metin, /; after that, 1 item will be in the stockroom: move it with a stock transfer; for the other 2, complete the goods receipt or count them$/);
});

const veri = (x: Partial<StokOzetiEkranVerisi> = {}): StokOzetiEkranVerisi => ({
  sube: { id: "ornek", name: "Örnek", country: "KE", currency: "KES" },
  ozet: { deneme: false, an: "2026-12-24T18:05:00.000Z", neden: "gun_sonu", gun: null, disarida: 0 },
  gercekVar: true,
  denemeVar: false,
  sayaclar: { urun: 1, kalan: 1, az: 0, tukenen: 0, eksi: 0, bilinmeyen: 0, arsiv: 0 },
  azVarsayilani: { esik: 3, secildi: false },
  ozetteOlmayan: 0,
  toplam: 0,
  sayfa: 1,
  sayfaSayisi: 1,
  satirlar: [],
  sonSayim: null,
  acilisYapildi: true,
  yer: "tumu",
  yerler: [{ id: null, ad: "Mağaza", arsiv: false }, { id: 7, ad: "Back room", arsiv: false }],
  ...x,
});

test("Stok özeti: uyarı ‘Tümü’ görünümünde de çıkar; listeye ve depo transferine götürür; listenin kendisinde yalnız transfer", async () => {
  const { StokOzetiEkrani } = await import("../src/components/magaza/stok-ozeti-ekrani");
  const ciz = (v: StokOzetiEkranVerisi, dil: "tr" | "en" = "tr", suzgec: "tumu" | "eksi" = "tumu", deneme = false) => {
    const b = { dil, yerel: dil === "en" ? "en-GB" : "tr-TR", saatDilimi: "Africa/Nairobi", currency: "KES" } as never;
    const html = dildeCiz(dil, createElement(StokOzetiEkrani, { veri: v, b, q: "", suzgec, deneme, azYazar: false })).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
    return /<div[^>]*data-eksi-uyarisi="[\s\S]*?<\/div><\/div>/.exec(html)?.[0] ?? "";
  };
  const metin = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  assert.equal(ciz(veri()), "", "eksi yoksa uyarı yok");
  const tr = ciz(veri({ eksi: { urun: 3, depoda: 2 } }));
  assert.match(metin(tr), /Mağaza'da 3 ürün eksiye düştü; 2 ürün iç depoda var.*depo transferiyle Mağaza'ya taşıyın\. Kalan 1 ürün için gelen malın mal kabulünü tamamlayın ya da ürünleri sayın\./);
  assert.match(metin(ciz(veri({ eksi: { urun: 3, depoda: 2 } }), "en")), /with a stock transfer\. For the other product, complete the goods receipt for what arrived, or count the product\./);
  assert.match(metin(ciz(veri({ eksi: { urun: 1, depoda: 0 } }), "en")), /complete the goods receipt for what arrived, or count the product\./);
  assert.match(metin(ciz(veri({ eksi: { urun: 3, depoda: 1 } }), "en")), /with a stock transfer\. For the other 2 products, complete the goods receipt for what arrived, or count them\./);
  assert.doesNotMatch(metin(ciz(veri({ eksi: { urun: 3, depoda: 3 } }))), /mal kabul/, "hepsi iç depodaysa mal kabul istenmez");
  assert.match(tr, /href="\/panel\/magaza\/stok\?durum=eksi&yer=magaza"/);
  assert.match(tr, /href="\/panel\/magaza\/depo-transferi"/);
  const depoda = ciz(veri({ eksi: { urun: 1, depoda: 0 }, yerler: [] }));
  assert.doesNotMatch(depoda, /depo-transferi/, "depoda yoksa transfer önerilmez");
  assert.match(metin(depoda), /mal kabul/);
  const listede = ciz(veri({ eksi: { urun: 3, depoda: 2 }, yer: null }), "tr", "eksi");
  assert.doesNotMatch(listede, /durum=eksi/);
  assert.match(listede, /depo-transferi/);
  assert.match(ciz(veri({ eksi: { urun: 1, depoda: 1 } }), "tr", "tumu", true), /ozet=deneme/, "deneme sekmesi kendi listesine götürür");
  // Bekleyen transfer karşılıyor: belgesine götürür, yeni transfer istemez
  const yolda = ciz(veri({ eksi: { urun: 1, depoda: 0, bekleyen: bekleyen(1, 12) } }));
  assert.match(metin(yolda), /Mağaza'da 1 ürün eksiye düştü\. Transfer #12 tamamlandı, kasanın uygulaması bekleniyor\./);
  assert.match(yolda, /href="\/panel\/magaza\/depo-transferi\/12"/);
  assert.doesNotMatch(yolda, /href="\/panel\/magaza\/depo-transferi"/);
  assert.doesNotMatch(metin(yolda), /taşıyın|mal kabul/);
  // Karşılamadığı ürünler: iç depodakine transfer, orada olmayana mal kabul
  const ikiCare = { urun: 4, depoda: 2, bekleyen: bekleyen(1, 12) };
  assert.match(metin(ciz(veri({ eksi: ikiCare }))), /2 ürün iç depoda var: depo transferiyle Mağaza'ya taşıyın\. Kalan 1 ürün için gelen malın mal kabulünü tamamlayın ya da ürünleri sayın\./);
  assert.match(metin(ciz(veri({ eksi: ikiCare }), "en")), /move them to the Shop floor with a stock transfer\. For the other product, complete the goods receipt for what arrived, or count the product\./);
  const kalan = ciz(veri({ eksi: { urun: 3, depoda: 2, bekleyen: bekleyen(1, 12) } }));
  assert.match(metin(kalan), /bekleniyor\. Ondan sonra da eksi kalan 2 ürün iç depoda var: depo transferiyle Mağaza'ya taşıyın\./);
  assert.doesNotMatch(metin(kalan), /mal kabul/);
  assert.match(kalan, /href="\/panel\/magaza\/depo-transferi\/12"[\s\S]*href="\/panel\/magaza\/depo-transferi"/);
  assert.match(metin(ciz(veri({ eksi: { urun: 3, depoda: 0, bekleyen: bekleyen(1, 12) } }))), /Ondan sonra da eksi kalan 2 ürün için gelen malın mal kabulünü tamamlayın ya da ürünleri sayın\./);

  // Mal iç depoya giriyor: yeniden mal kabul istenmez; transfer düğmesi yok, mal henüz iç depoda değil
  const depoyaGiren = ciz(veri({ eksi: { urun: 1, depoda: 0, bekleyen: depoya(1) } }));
  assert.match(metin(depoyaGiren), /eksiye düştü\. Mal kabul #13 \(Back room\) tamamlandı, kasanın uygulaması bekleniyor\. Kasa uygulayınca depo transferiyle Mağaza'ya taşıyın\./);
  assert.doesNotMatch(metin(depoyaGiren), /tamamlayın|sayın/);
  assert.match(depoyaGiren, /href="\/panel\/magaza\/mal-kabul\/13"/);
  assert.doesNotMatch(depoyaGiren, /href="\/panel\/magaza\/depo-transferi"/);
  // Belgede olmayan ürüne çare yine yazılır
  assert.match(metin(ciz(veri({ eksi: { urun: 2, depoda: 0, bekleyen: depoya(1) } }))), /Kasa uygulayınca iç depoya girecek 1 ürünü depo transferiyle Mağaza'ya taşıyın\. Kalan 1 ürün için gelen malın mal kabulünü tamamlayın ya da ürünleri sayın\./);

  for (const x of [
    { urun: 1, depoda: 0, bekleyen: depoya(1) },
    { urun: 3, depoda: 0, bekleyen: depoya(1) },
    { urun: 4, depoda: 0, bekleyen: depoya(2, 1, { id: 12, tur: "transfer" }) },
    { urun: 3, depoda: 1, bekleyen: depoya(2) },
    ikiCare,
    { urun: 1, depoda: 1 },
    { urun: 3, depoda: 2 },
    { urun: 3, depoda: 3 },
    { urun: 1, depoda: 0 },
    { urun: 1, depoda: 0, bekleyen: bekleyen(1, 12) },
    { urun: 3, depoda: 1, bekleyen: bekleyen(1, 12, 14) },
    { urun: 3, depoda: 0, bekleyen: bekleyen(1, 12) },
    { urun: 2, depoda: 0, bekleyen: { belgeler: [{ id: 13, tur: "mal_kabul" as const }, { id: 14, tur: "sayim" as const }], duzelen: 1 } },
  ]) {
    const en = metin(ciz(veri({ eksi: x }), "en"));
    assert.ok(en.length > 40);
    assert.deepEqual(turkceKalanlar(en, TURKCE), [], en);
  }
});
