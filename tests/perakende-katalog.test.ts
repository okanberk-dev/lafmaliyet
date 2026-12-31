// Perakende kataloğu (KP-20; docs/PERAKENDE-KATALOG.md), veritabanısız:
// - saf kurallar (src/lib/perakende/katalog.ts): normalleştirme kasanınkiyle aynı, barkodun sağlama hanesi (tutmayan sayısal
//   8, 12, 13 hane uyarı, reddedilmez), kategori yolu, fiyat ve vergi kodu kuralları, oluşturma ve düzenleme şeması
//   (düzenlemede gönderilmeyen alan çıktıda yok: varsayılan uygulanmaz);
// - yetki: `katalog.yonet` yönetici ve müdür, alış maliyeti yalnız yönetici;
// - sızıntı kapısı (kabul ölçütü "kafe ekranlarında tek perakende kalemi görünmez"): tabloyu ve veri katmanını yalnız izinli
//   dosyalar içe aktarır; kafenin ürün okuyucuları (Ürünler, Fiyatlar, Satışlar, menü ucu, bağlantı ucu, MCP, asistan, dışa
//   aktarım, muhasebe paketi) okumaz;
// - göç yalnız ekleme ve yalnız branches ile users'a yabancı anahtar; yedek tabloyu alır (kural yok, tam yedeğe girer).

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";

import { EXCLUDED_DOCS } from "../src/lib/assistant/knowledge-build";
import { KNOWLEDGE } from "../src/lib/assistant/knowledge-data";
import { TABLE_RULES } from "../src/lib/backup/format";
import * as barkodBicimModulu from "../src/lib/barkod/bicim";
import * as gs1Modulu from "../src/lib/gs1";
import { can } from "../src/lib/roles";
import {
  ALT_BIRIM,
  aramaMetni,
  barkodBicimi,
  barkodUyarisi,
  barkodYaz,
  denetimKarakteriVar,
  gs1SaglamaHanesi,
  kategoriOnekiTutar,
  kategoriYoluCoz,
  kategoriYoluHatasi,
  kategoriYoluYaz,
  kodKarakterHatasi,
  KRA_YALNIZ_KENYA,
  kraAlanHatasi,
  NITELIK_ADI_EN_COK,
  NITELIK_DEGERI_EN_COK,
  NITELIK_EN_COK,
  SATIS_BIRIMLERI,
  semaHatasi,
  urunDuzenlemeSemasi,
  urunKoduYaz,
  urunKuraliHatasi,
  URUN_KODU_EN_COK,
  urunOlusturmaSemasi,
} from "../src/lib/perakende/katalog";
import * as katalogModulu from "../src/lib/perakende/katalog";
import { hataMetni } from "../src/lib/perakende/urun-metin";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = (p: string) => readFileSync(p, "utf8");

/** Kaynak dosyalar (ts, tsx; node_modules ve .next hariç) */
function kaynaklar(dir: string): string[] {
  const out: string[] = [];
  for (const ad of readdirSync(dir)) {
    const p = join(dir, ad);
    if (statSync(p).isDirectory()) out.push(...kaynaklar(p));
    else if (/\.(ts|tsx|mts|mjs)$/.test(ad)) out.push(p);
  }
  return out;
}

test("normalleştirme kasanınkiyle aynı: barkod boşluksuz ve büyük harf, kodlar tek boşluklu ve büyük harf", () => {
  assert.equal(barkodYaz(" 6 001234 567890 "), "6001234567890");
  assert.equal(barkodYaz("abc-12"), "ABC-12");
  assert.equal(barkodYaz("   "), null);
  assert.equal(urunKoduYaz(" nv-bej   200 "), "NV-BEJ 200");
  assert.equal(urunKoduYaz(""), null);
  // Kasanın sınırları (AsilPOS deposu shared/urun-alanlari.ts): KP-22 kalemi bunlarla gönderir
  assert.deepEqual([URUN_KODU_EN_COK, NITELIK_EN_COK, NITELIK_ADI_EN_COK, NITELIK_DEGERI_EN_COK], [40, 8, 30, 60]);
  assert.deepEqual([...SATIS_BIRIMLERI], ["adet", "cift", "takim", "paket", "metre", "kg"]);
  assert.equal(ALT_BIRIM, 100);
});

test("barkod: EAN-13, UPC-A ve EAN-8'in sağlaması; tutmayan sayısal kod uyarı alır, başka biçim uyarısız", () => {
  assert.equal(gs1SaglamaHanesi("400638133393"), 1);
  assert.deepEqual(barkodBicimi("4006381333931"), { bicim: "ean_13", saglama: true });
  assert.deepEqual(barkodBicimi("036000291452"), { bicim: "upc_a", saglama: true });
  assert.deepEqual(barkodBicimi("96385074"), { bicim: "ean_8", saglama: true });
  // UPC-E (8 hane, sayı sistemi 0): EAN-8 olarak tutmasa da UPC-E olarak tutar
  assert.equal(barkodBicimi("01234565").saglama, true);
  assert.equal(barkodUyarisi("4006381333931"), null);
  assert.match(barkodUyarisi("4006381333932")!, /sağlama hanesi tutmuyor \(EAN-13\)/);
  assert.match(barkodUyarisi("036000291453")!, /UPC-A/);
  assert.match(barkodUyarisi("96385075")!, /EAN-8/);
  for (const kod of ["MC-0001", "1234567890", "12345", null]) assert.equal(barkodUyarisi(kod), null, String(kod));
});

test("barkod: GS1 sağlama hanesi tek kopya (src/lib/gs1.ts); katalog, içe aktarma ve okuyucunun biçim tanıması onu kullanır", () => {
  assert.equal(katalogModulu.gs1SaglamaHanesi, gs1Modulu.gs1SaglamaHanesi);
  assert.equal(katalogModulu.gs1Tutar, gs1Modulu.gs1Tutar);
  assert.equal(barkodBicimModulu.gs1SaglamaHanesi, gs1Modulu.gs1SaglamaHanesi);
  assert.equal(barkodBicimModulu.gs1Tutar, gs1Modulu.gs1Tutar);
  assert.equal(barkodBicimModulu.upcEGenislet, gs1Modulu.upcEGenislet);
  for (const f of ["src/lib/perakende/katalog.ts", "src/lib/barkod/bicim.ts"]) {
    assert.doesNotMatch(read(f), /function gs1SaglamaHanesi|function gs1Tutar|function upcEGenislet/, `${f}: kendi kopyası yok`);
  }
  // Sağlama hanesini hesaplayan başka kopya yok: 3 ve 1 ağırlıklı toplam yalnız gs1.ts'te
  const kopyalar = kaynaklar("src").filter((f) => /\(i % 2 === 0 \? 3 : 1\)/.test(read(f)));
  assert.deepEqual(kopyalar.map((f) => f.split("\\").join("/")), ["src/lib/gs1.ts"]);
});

test("kategori yolu: seviyeler ' > ' ile, boşluklar düzelir; en çok 6 seviye, her biri en çok 80; önek tam seviyeyle tutar", () => {
  assert.deepEqual(kategoriYoluCoz(" Bedroom >Bed  Linen> Duvet Covers "), ["Bedroom", "Bed Linen", "Duvet Covers"]);
  assert.deepEqual(kategoriYoluCoz(["Bathroom", " Towels "]), ["Bathroom", "Towels"]);
  assert.deepEqual(kategoriYoluCoz(""), []);
  assert.equal(kategoriYoluYaz(["Bedroom", "Bed Linen"]), "Bedroom > Bed Linen");
  assert.equal(kategoriYoluYaz([]), null);
  assert.equal(kategoriYoluHatasi(kategoriYoluCoz("Bedroom > > Sheets")), "Kategori yolunda boş seviye var");
  assert.equal(kategoriYoluHatasi(["a", "b", "c", "d", "e", "f", "g"]), "Kategori yolu en çok 6 seviye olur");
  assert.equal(kategoriYoluHatasi(["x".repeat(81)]), "Kategori adı en çok 80 karakter");
  assert.equal(kategoriYoluHatasi(["a", "b", "c", "d", "e", "f"]), null);
  assert.equal(kategoriOnekiTutar("Bedroom > Sheets", "Bedroom"), true);
  assert.equal(kategoriOnekiTutar("Bedroom", "Bedroom"), true);
  assert.equal(kategoriOnekiTutar("Bedrooms > Sheets", "Bedroom"), false);
  assert.equal(kategoriOnekiTutar(null, "Bedroom"), false);
});

test("oluşturma şeması: ad ve fiyat zorunlu, alanlar normalleşir, nitelik ve kod sınırları doğal cümleyle", () => {
  const d = urunOlusturmaSemasi.parse({
    ad: "  Duvet  Cover ",
    fiyat: 199_000,
    barkod: " 868 0000 000017 ",
    sku: "mc-dc-bej",
    grupKodu: " mc dc ",
    nitelikler: [
      { name: " Colour ", value: "Beige" },
      { name: "Size", value: " 200x220 " },
    ],
    kategoriYolu: "Bedroom>Bed Linen",
    vergiKodu: " b ",
    menseUlke: "tr",
    ambalajBirimi: "bx",
    siniflandirmaKodu: "5021",
  });
  assert.deepEqual(d, {
    ad: "Duvet Cover",
    fiyat: 199_000,
    barkod: "8680000000017",
    sku: "MC-DC-BEJ",
    grupKodu: "MC DC",
    nitelikler: [
      { name: "Colour", value: "Beige" },
      { name: "Size", value: "200x220" },
    ],
    kategoriYolu: "Bedroom > Bed Linen",
    vergiKodu: "B",
    menseUlke: "TR",
    ambalajBirimi: "BX",
    siniflandirmaKodu: "5021",
  });
  const hata = (g: unknown) => {
    const r = urunOlusturmaSemasi.safeParse(g);
    assert.equal(r.success, false, JSON.stringify(g));
    return semaHatasi(r.error!);
  };
  assert.equal(hata({ fiyat: 100 }), "Ürünün adını yazın");
  assert.equal(hata({ ad: "   ", fiyat: 100 }), "Ürünün adını yazın");
  assert.equal(hata({ ad: "x".repeat(201), fiyat: 100 }), "Ürün adı en çok 200 karakter");
  assert.equal(hata({ ad: "Havlu" }), "Fiyat sayı olmalı");
  assert.equal(hata({ ad: "Havlu", fiyat: -1 }), "Fiyat eksi olamaz");
  assert.equal(hata({ ad: "Havlu", fiyat: 1.5 }), "Fiyat alt birimde tam sayı olmalı");
  assert.equal(hata({ ad: "Havlu", fiyat: 100, barkod: "1".repeat(41) }), "Barkod en çok 40 karakter");
  assert.equal(hata({ ad: "Havlu", fiyat: 100, satisBirimi: "kutu" }), "Satış birimi adet, cift, takim, paket, metre, kg kodlarından biri olmalı");
  assert.equal(hata({ ad: "Havlu", fiyat: 100, nitelikler: [{ name: "Size", value: "L" }, { name: "SIZE", value: "M" }] }), '"SIZE" niteliği iki kez yazılmış');
  assert.equal(hata({ ad: "Havlu", fiyat: 100, nitelikler: Array.from({ length: 9 }, (_, i) => ({ name: `n${i}`, value: "v" })) }), "Bir üründe en çok 8 nitelik olur");
  assert.equal(hata({ ad: "Havlu", fiyat: 100, nitelikler: [{ name: "Size", value: " " }] }), '"Size" niteliğinin değerini yazın');
  assert.equal(hata({ ad: "Havlu", fiyat: 100, vergiKodu: "B16%" }), "Vergi kodu en çok 4 harf ya da rakam olur (ör. B)");
  assert.equal(hata({ ad: "Havlu", fiyat: 100, menseUlke: "TUR" }), "Menşe ülke iki harfli ülke kodu olmalı (ör. TR)");
  assert.equal(hata({ ad: "Havlu", fiyat: 100, miktarBirimi: "PIECES" }), "Miktar birimi kodu en çok 5 harf ya da rakam olur");
  assert.equal(hata({ ad: "Havlu", fiyat: 100, kategoriYolu: "A > > B" }), "Kategori yolunda boş seviye var");
  assert.equal(hata({ ad: "Havlu", fiyat: 100, renk: "Beige" }), "Tanınmayan alan: renk");
});

test("düzenleme şeması: yalnız gönderilen alan çıktıda (varsayılan uygulanmaz); boş yama ve null ad geçmez", () => {
  const d = urunDuzenlemeSemasi.parse({ fiyat: 179_000 });
  assert.deepEqual(Object.keys(d), ["fiyat"]);
  assert.deepEqual(urunDuzenlemeSemasi.parse({ barkod: null, nitelikler: null, kategoriYolu: "" }), { barkod: null, nitelikler: [], kategoriYolu: null });
  assert.equal(semaHatasi(urunDuzenlemeSemasi.safeParse({}).error!), "Değiştirilecek bir alan yok");
  assert.equal(urunDuzenlemeSemasi.safeParse({ ad: null }).success, false);
  assert.equal(urunDuzenlemeSemasi.safeParse({ fiyat: null }).success, false);
});

test("kodlarda görünmeyen karakter ve tam genişlikli harf ya da rakam reddedilir (aynı görünen iki barkod olmasın); saklanan hal kasanınki", () => {
  const ilk = (x: unknown) => semaHatasi(urunOlusturmaSemasi.safeParse({ ad: "Towel", fiyat: 100_00, ...(x as object) }).error!);
  const gorunmez = "Barkodda görünmeyen bir karakter var (kopyalanan metinde olur): kodu yeniden yazın";
  // Sıfır genişlikli boşluk (sonda ve başta), birleştirmeyen, kelime birleştirici, yumuşak tire, sağdan sola işaret, NUL
  for (const c of ["\u200b", "\u200c", "\u2060", "\u00ad", "\u200f", "\u0000", "\u0007"]) {
    assert.equal(ilk({ barkod: `8680000000013${c}` }), gorunmez, JSON.stringify(c));
    assert.equal(ilk({ barkod: `${c}8680000000013` }), gorunmez, JSON.stringify(c));
  }
  assert.equal(ilk({ barkod: "８６８００００００００１３" }), "Barkodda tam genişlikli ya da Latin olmayan karakter var: kodu Latin harf ve rakamla yazın");
  assert.equal(ilk({ barkod: "٨٦٨٠٠٠٠٠٠٠٠١٣" }), "Barkodda tam genişlikli ya da Latin olmayan karakter var: kodu Latin harf ve rakamla yazın");
  assert.equal(ilk({ sku: "MC-A-01\u200b" }), "Stok kodunda (SKU) görünmeyen bir karakter var (kopyalanan metinde olur): kodu yeniden yazın");
  assert.equal(ilk({ sku: "ＭＣ-A-01" }), "Stok kodunda (SKU) tam genişlikli ya da Latin olmayan karakter var: kodu Latin harf ve rakamla yazın");
  assert.equal(ilk({ grupKodu: "MC\u00adDCS" }), "Grup kodunda görünmeyen bir karakter var (kopyalanan metinde olur): kodu yeniden yazın");
  // Göz ardı edilebilir karakterler (varyasyon seçici, CGJ, Hangul dolgu harfi), braille boşluğu, birleştirici işaret ve eşi
  // olmayan vekil karakter de görünmez sayılır: aynı görünen iki barkod ya da stok kodu açılmaz
  for (const c of ["\ufe0f", "\u034f", "\u3164", "\u2800", "\u0301", "\ud800"]) {
    assert.equal(ilk({ barkod: `8680000000013${c}` }), gorunmez, JSON.stringify(c));
    assert.equal(ilk({ sku: `MC-DCS-BEJ-200${c}` }), "Stok kodunda (SKU) görünmeyen bir karakter var (kopyalanan metinde olur): kodu yeniden yazın", JSON.stringify(c));
  }
  // Ayrık yazılmış Türkçe harf (C + birleştirici çengel) de reddedilir; klavyeden yazılan tek karakterli hali geçer
  assert.equal(ilk({ sku: "C\u0327ARS\u0327AF" }), "Stok kodunda (SKU) görünmeyen bir karakter var (kopyalanan metinde olur): kodu yeniden yazın");
  // Latin olmayan harf (Kiril О, Yunan Ο) Latin O ile aynı görünür
  assert.equal(ilk({ sku: "MC-\u041e-01" }), "Stok kodunda (SKU) tam genişlikli ya da Latin olmayan karakter var: kodu Latin harf ve rakamla yazın");
  assert.equal(ilk({ grupKodu: "MC-\u039f" }), "Grup kodunda tam genişlikli ya da Latin olmayan karakter var: kodu Latin harf ve rakamla yazın");
  // Barkod yalnız yazdırılabilir ASCII: Türkçe harf ve simge okutulamaz (stok kodunda serbest)
  assert.equal(ilk({ barkod: "ÇARŞAF1" }), "Barkodda okutulamayan bir karakter var: barkod Türkçe harf ve simge almaz");
  assert.equal(ilk({ barkod: "MC\u2212001" }), "Barkodda okutulamayan bir karakter var: barkod Türkçe harf ve simge almaz");
  assert.equal(urunOlusturmaSemasi.parse({ ad: "Towel", fiyat: 100_00, barkod: "mc-001/a+b" }).barkod, "MC-001/A+B");
  // Boşluk türleri (sekme, bölünmez boşluk, BOM) bugünkü gibi atılır: kasanın barkodYaz'ı da atar
  for (const c of ["\t", "\u00a0", "\ufeff", " "]) assert.equal(urunOlusturmaSemasi.parse({ ad: "Towel", fiyat: 100_00, barkod: `868000${c}0000013` }).barkod, "8680000000013");
  // Kodda Türkçe harf ve işaret geçer (mağazanın kendi kodu)
  assert.equal(urunOlusturmaSemasi.parse({ ad: "Towel", fiyat: 100_00, sku: "çarşaf-1/ş" }).sku, "ÇARŞAF-1/Ş");
  // Serbest metinde denetim karakteri (NUL) reddedilir; birleştirici (emoji) serbest
  assert.equal(ilk({ ad: "Tow\u0000el" }), "Ürün adında yazdırılamayan karakter var");
  assert.equal(urunOlusturmaSemasi.parse({ ad: "Towel 👩\u200d👩", fiyat: 100_00 }).ad, "Towel 👩\u200d👩");
  assert.equal(ilk({ nitelikler: [{ name: "Colour", value: "Be\u0000ige" }] }), "Nitelikte yazdırılamayan karakter var");
  assert.equal(ilk({ nitelikler: [{ name: "Col\u0000our", value: "Beige" }] }), "Nitelikte yazdırılamayan karakter var");
  assert.equal(ilk({ kategoriYolu: "Bedroom > Be\u0000d" }), "Kategori adında yazdırılamayan karakter var");
  // Eşi olmayan vekil karakter serbest metinde de reddedilir (jsonb almaz); eşli vekil (emoji) ve varyasyon seçici serbest
  assert.equal(ilk({ nitelikler: [{ name: "Colour", value: "Be\ud800" }] }), "Nitelikte yazdırılamayan karakter var");
  assert.equal(ilk({ ad: "Towel \udc00" }), "Ürün adında yazdırılamayan karakter var");
  assert.equal(urunOlusturmaSemasi.parse({ ad: "Towel ❤\ufe0f", fiyat: 100_00 }).ad, "Towel ❤\ufe0f");
  // Arama ve okutma metni görünmeyen karakterlerden ayıklanır (kopyalanan barkod da bulunur)
  assert.equal(aramaMetni(" 8680000000013\u200b\u0000 "), "8680000000013");
  assert.equal(aramaMetni("du\u00advet  cover"), "duvet cover");
  assert.equal(kodKarakterHatasi("8680000000013", "barkod"), null);
  assert.equal(denetimKarakteriVar("a\u0001"), true);
  assert.equal(denetimKarakteriVar("a b"), false);
});

test("ürünün kuralları: liste fiyatı satış fiyatından küçük olamaz, KES'te tam şilin, vergi kodu (Türkiye'de KDV oranı) şubenin ülkesinden", () => {
  const ke = { country: "KE", currency: "KES" };
  const tr = { country: "TR", currency: "TRY" };
  assert.equal(urunKuraliHatasi({ fiyat: 199_000, listeFiyati: 284_350, vergiKodu: null }, ke), "Liste fiyatı tam KES olmalı (bu para biriminde kuruş yok)");
  assert.equal(urunKuraliHatasi({ fiyat: 199_000, listeFiyati: 284_000, vergiKodu: "B" }, ke), null);
  assert.equal(urunKuraliHatasi({ fiyat: 199_000, listeFiyati: 199_000, vergiKodu: null }, ke), null, "eşitse indirim yok, geçer");
  assert.equal(urunKuraliHatasi({ fiyat: 199_000, listeFiyati: 189_000, vergiKodu: null }, ke), "Liste fiyatı satış fiyatından küçük olamaz");
  assert.equal(urunKuraliHatasi({ fiyat: 199_050, listeFiyati: null, vergiKodu: null }, ke), "Fiyat tam KES olmalı (bu para biriminde kuruş yok)");
  assert.equal(urunKuraliHatasi({ fiyat: 199_000, listeFiyati: null, vergiKodu: "D" }, ke), "Vergi kodu B, C, A kodlarından biri olmalı (boşsa şubenin varsayılanı B)");
  assert.equal(urunKuraliHatasi({ fiyat: 199_050, listeFiyati: null, vergiKodu: null }, tr), null, "Türk lirasında kuruş olur");
  // Türkiye'de vergi kodu KDV oranıdır (sahibin kararı, 14 Aralık 2026; src/lib/perakende/vergi.ts): "20", "10", "1", "0"
  const trKdv = "KDV oranı %20, %10, %1 ya da %0 olmalı";
  for (const kod of ["20", "10", "1", "0"]) assert.equal(urunKuraliHatasi({ fiyat: 100, listeFiyati: null, vergiKodu: kod }, tr), null, kod);
  for (const kod of ["B", "18", "8", "%20", "20%", "5"]) assert.equal(urunKuraliHatasi({ fiyat: 100, listeFiyati: null, vergiKodu: kod }, tr), trKdv, kod);
  assert.equal(urunKuraliHatasi({ fiyat: 100, listeFiyati: null, vergiKodu: "B" }, { ...tr, vergiVarsayilani: "20" }), trKdv, "mağazanın oranı metni değiştirmez");
  // Kenya'da metin mağazanın geçerli varsayılanını söyler; seçilmemiş ya da bozuksa B
  assert.equal(urunKuraliHatasi({ fiyat: 199_000, listeFiyati: null, vergiKodu: "D" }, { ...ke, vergiVarsayilani: "C" }), "Vergi kodu B, C, A kodlarından biri olmalı (boşsa şubenin varsayılanı C)");
  assert.equal(urunKuraliHatasi({ fiyat: 199_000, listeFiyati: null, vergiKodu: "D" }, { ...ke, vergiVarsayilani: "20" }), "Vergi kodu B, C, A kodlarından biri olmalı (boşsa şubenin varsayılanı B)");
  assert.equal(urunKuraliHatasi({ fiyat: 199_000, listeFiyati: null, vergiKodu: "20" }, ke), "Vergi kodu B, C, A kodlarından biri olmalı (boşsa şubenin varsayılanı B)", "Türkiye oranı Kenya'da geçmez");
});

test("KRA alanları (sahibin kararı, 15 Aralık 2026: Türkiye ve Kenya ayrı): Türkiye'de yalnız yeni değer yazımı reddedilir; boşaltmak ve göndermemek geçer; Kenya'da hepsi geçer", () => {
  // Türkiye: dolu yeni değer (oluşturma ya da değişen alan) reddedilir
  for (const alan of ["menseUlke", "ambalajBirimi", "miktarBirimi", "siniflandirmaKodu"] as const) {
    assert.equal(kraAlanHatasi({ [alan]: "X" }, "TR"), KRA_YALNIZ_KENYA, alan);
    assert.equal(kraAlanHatasi({ [alan]: "X" }, null), KRA_YALNIZ_KENYA, `${alan}: ülkesi boş şube Türkiye sayılır`);
    // Boşaltmak (null: eski değeri silmek) ve göndermemek (undefined: kayıtlı değer yerinde) veri kaybı değil, geçer
    assert.equal(kraAlanHatasi({ [alan]: null }, "TR"), null, `${alan}: null`);
    assert.equal(kraAlanHatasi({ [alan]: undefined }, "TR"), null, `${alan}: undefined`);
    assert.equal(kraAlanHatasi({ [alan]: "X" }, "KE"), null, `${alan}: Kenya`);
  }
  // KRA dışı alan (vergi kodu, ad) bu kurala girmez: KDV oranı Türkiye'de yazılır
  assert.equal(kraAlanHatasi({ vergiKodu: "20", ad: "Havlu" } as Record<string, unknown>, "TR"), null);
  assert.equal(kraAlanHatasi({}, "TR"), null);
  assert.equal(hataMetni(KRA_YALNIZ_KENYA, "en"), "The tax authority (KRA) fields are used only in a Kenya store");
  // Veri katmanı kuralı yalnız oluşturmada ve DEĞİŞEN alanlarda uygular (birleşmiş satırda değil): eski KRA değerli ürün
  // Türkiye'de başka alanı değişerek kaydedilir
  const src = read("src/server/perakende/katalog.ts");
  assert.match(src, /const kra = kraAlanHatasi\(degisen, guncel\.country\);/, "düzenlemede yalnız değişenler");
  assert.doesNotMatch(src, /kraAlanHatasi\(sonra/, "birleşmiş satır denetlenmez");
  assert.equal((src.match(/kraAlanHatasi\(/g) ?? []).length, 3, "oluşturmada kilit öncesi ve kilit altında, düzenlemede bir kez");
});

test("yetki: katalog.yonet yönetici ve müdür; personel yok; alış maliyeti yalnız yöneticide", async () => {
  assert.equal(can("admin", "katalog.yonet"), true);
  assert.equal(can("manager", "katalog.yonet"), true);
  assert.equal(can("staff", "katalog.yonet"), false);
  assert.equal(can("accountant", "katalog.yonet"), false);
  const src = read("src/server/perakende/katalog.ts");
  assert.match(src, /export function maliyetGorur\(role: Role \| null \| undefined\): boolean \{\n {2}(?:\/\/[^\n]*\n {2})?return isAdmin\(role\);\n\}/);
  assert.match(src, /if \(maliyet\) out\.alisMaliyeti = r\.alisMaliyeti;/);
  assert.match(read("docs/ROLLER.md"), /\| `katalog\.yonet` \|/);
  // Müdür mağazanın satış ve liste fiyatını yazar (kafede fiyat yöneticinin): fark belgede ve KP-56'nın sorusunda yazılı
  assert.match(read("docs/ROLLER.md"), /Müdür kendi mağazasının satış ve liste fiyatını da yazar \(kafede fiyat değiştirme yalnız yöneticide/);
  assert.match(read("docs/PERAKENDE-KATALOG.md"), /müdür kendi mağazasının satış ve liste fiyatını yazar/i);
});

test("tasarım notu asistanın bilgi tabanında yok (geliştirici belgesi); kullanıcıya dönük paragraf SUBE.md'de", () => {
  assert.ok((EXCLUDED_DOCS as readonly string[]).includes("PERAKENDE-KATALOG.md"));
  assert.deepEqual(KNOWLEDGE.filter((x) => x.doc === "PERAKENDE-KATALOG.md").map((x) => x.title), []);
  assert.ok(KNOWLEDGE.some((x) => x.doc === "SUBE.md" && x.title.includes("Perakende kataloğu")));
});

/** Dosyanın içe aktardığı modül yolları (import ... from, export ... from, yan etkili import, import(), require) */
function iceAktarmalar(kaynak: string): string[] {
  const out: string[] = [];
  const kalip = /\b(?:import|export)\s[^;'"`]*?\bfrom\s*["'`]([^"'`]+)["'`]|\bimport\s*["'`]([^"'`]+)["'`]|\b(?:import|require)\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
  for (const m of kaynak.matchAll(kalip)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** İçe aktarmanın depo içindeki yolu: "@/" src/'ye, göreli yol dosyanın dizinine göre çözülür; paket adı null */
function yolCoz(dosya: string, yol: string): string | null {
  if (yol.startsWith("@/")) return posix.join("src", yol.slice(2));
  if (yol.startsWith("./") || yol.startsWith("../")) return posix.join(dirname(dosya).split("\\").join("/"), yol);
  return null;
}

/** Tabloya ya da veri katmanına dokunuyor mu: tablonun adı geçer ya da src/server/perakende/ altından bir modül içe aktarılır */
function katalogaDokunur(dosya: string, kaynak: string): boolean {
  if (/perakendeUrunler|perakende_urunler|perakendeIceAktarma|perakende_ice_aktarma/.test(kaynak)) return true;
  return iceAktarmalar(kaynak).some((y) => {
    const c = yolCoz(dosya, y);
    return c !== null && (c === "src/server/perakende" || c.startsWith("src/server/perakende/"));
  });
}

test("sızıntı kapısının bulucusu: takma adlı, göreli ve dinamik içe aktarmayı yakalar; saf kurallar serbest", () => {
  const evet: [string, string][] = [
    ["src/server/menu/sale-items.ts", 'import { katalogListele } from "../perakende/katalog";'],
    ["src/server/branch-scope.ts", 'import { katalogListele } from "./perakende/katalog";'],
    ["src/server/menu/sale-items.ts", 'export { katalogListele } from "../perakende/katalog";'],
    ["src/app/api/panel/pos/menu/route.ts", 'const k = await import("../../../../../server/perakende/katalog");'],
    ["src/server/menu/sale-items.ts", "const k = await import(`../perakende/katalog`);"],
    ["src/app/api/panel/pos/menu/route.ts", 'import {\n  katalogListele,\n} from "@/server/perakende/katalog";'],
    ["src/app/panel/urunler/page.tsx", 'import * as k from "@/server/perakende";'],
    ["scripts/x.ts", 'const k = require("../src/server/perakende/katalog");'],
    ["src/server/data/dataset.ts", "await db.select().from(s.perakendeUrunler);"],
    ["src/server/data/dataset.ts", "sql`select * from perakende_urunler`"],
    // İçe aktarmanın tabloları (KP-21) da kataloğun parçası
    ["src/server/menu/x.ts", "sql`select * from perakende_ice_aktarmalar`"],
    ["src/server/menu/x.ts", "await db.select().from(s.perakendeIceAktarmaUrunleri);"],
  ];
  for (const [f, k] of evet) assert.equal(katalogaDokunur(f, k), true, `${f}: ${k}`);
  const hayir: [string, string][] = [
    ["src/server/menu/sale-items.ts", 'import { barkodYaz } from "../../lib/perakende/katalog";'],
    ["src/app/panel/urunler/page.tsx", 'import { barkodYaz } from "@/lib/perakende/katalog";'],
    ["src/server/menu/sale-items.ts", 'import { x } from "../perakendeci";'],
    ["src/server/menu/sale-items.ts", "// veri katmanı src/server/perakende/katalog.ts'te"],
  ];
  for (const [f, k] of hayir) assert.equal(katalogaDokunur(f, k), false, `${f}: ${k}`);
});

test("sızıntı kapısı: tabloyu ve veri katmanını yalnız izinli dosyalar içe aktarır", () => {
  const IZINLI = new Set([
    // Şema ve göç (tablonun tanımı)
    "src/server/db/schema.ts",
    "src/server/db/schema/perakende.ts",
    // Kafe satışının perakende ürününe bağı (pos_daily_sales): yalnız yabancı anahtar
    "src/server/db/schema/asilpos-vergi-vardiya.ts",
    // Veri katmanı (tek yazan ve okuyan)
    "src/server/perakende/katalog.ts",
    // Şube profili kilidi (yalnız "satır var mı")
    "src/server/actions/branches.ts",
    // Şube silme engeli (yalnız sayı)
    "src/server/branches.ts",
    // Şubenin kayıtlarını dışa aktarma (yalnız tablo adı; satırları asıl yönetici indirir, docs/SUBE.md › Dışa aktarma)
    "src/lib/sube-disa-aktarma.ts",
    // Kalıcı silme (yalnız Silinenler'deki şubenin satırları; kurallar tablo adıyla, docs/SUBE.md › Kalıcı silme)
    "src/server/sube-kalici-silme.ts",
    // Mağaza stok belgesi (KP-46a): okutmayı ürünle eşleyen veri katmanı ve onun sunucu eylemleri
    // (tests/stok-belgesi.test.ts kendi sızıntı kapısıyla denetler)
    "src/server/perakende/stok-belgesi.ts",
    // Sayılmayan ürünün satırı ve unutulan okutma: ürünün adını, niteliğini ve barkodunu okur (docs/MAGAZA-STOK.md § 11)
    "src/server/perakende/sayilmayan-satir.ts",
    // Onaylamadan önce bakılacaklar: Bitir penceresinin örneklerinde yalnız ürünün adı, yalnız onaylayana (docs/MAGAZA-STOK.md § 11)
    "src/server/perakende/onay-noktalari.ts",
    // Sayımdan sonra tamamlanan belgenin sorusu: yalnız ürünün adı, yalnız onaylayana (docs/MAGAZA-STOK.md § 11)
    "src/server/perakende/sayim-belgeleri.ts",
    "src/server/actions/stok-belgesi.ts",
    // Mağazanın iç depoları: stok belgesinin kapısını ve işlem geçmişini kullanır; ürün ve katalog okumaz (yalnız depo adı,
    // kodu ve özetin depo dağılımının sayısı); Depolar sayfası ve eylemleri yalnız bu veri katmanını çağırır
    "src/server/perakende/ic-depo.ts",
    "src/server/actions/magaza-depo.ts",
    "src/app/panel/magaza/depolar/page.tsx",
    // Deponun bölümleri: stok belgesinin kapısı ve işlem geçmişi; üründen kimlik, ad, nitelik, kod, kategori ve bölüm başına sayı
    // (fiyat ve maliyet yok). Sayfaları, bölümler arası taşımanın ekranı ve eylemleri yalnız bu veri katmanını çağırır
    "src/server/perakende/depo-bolumu.ts",
    "src/server/actions/magaza-depo-bolumu.ts",
    "src/app/panel/magaza/depolar/[id]/page.tsx",
    "src/app/panel/magaza/bolumler-arasi/page.tsx",
    "src/components/magaza/bolumler-arasi.tsx",
    "src/components/magaza/bolum-gecmisi.tsx",
    // Bölüm sayımı: stok belgesinin kapısı ve işlem geçmişi; üründen kimlik, ad, nitelik, kod ve birim (fiyat ve maliyet yok).
    // Eylemleri yalnız bu veri katmanını çağırır; onay ekranı yalnız türlerini okur, yalnız stok.onay'a çizilir
    "src/server/perakende/bolum-sayimi.ts",
    "src/server/actions/bolum-sayimi.ts",
    // Yanlış okutulan barkodu düzeltme (docs/MAGAZA-STOK.md › Barkodu düzeltme): stok belgesinin kapısı, kilidi ve işlem geçmişi;
    // üründen kimlik, ad, nitelik, barkod, stok kodu ve birim (fiyat, maliyet ve stok yok), kataloğa yazmaz
    // (tests/barkod-duzeltme-db.test.ts). Penceresi, listesi ve okutma ekranı yalnız türlerini okur
    "src/server/perakende/barkod-duzeltme.ts",
    "src/server/actions/magaza-barkod-duzeltme.ts",
    "src/components/magaza/barkod-duzelt-penceresi.tsx",
    "src/components/magaza/duzeltilen-barkodlar.tsx",
    "src/components/magaza/sayim-ekrani.tsx",
    // Mağaza'nın bölümleri ve bölüm adları (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri): bölüm adları, son sayım günü ve bölüm
    // başına adet (fiyat ve maliyet yok); hepsi kişi ve şube kapısından geçer (tests/magaza-bolumu-db.test.ts, magaza-yetkileri-db)
    "src/server/perakende/yer.ts",
    "src/server/perakende/yer-toplami.ts",
    "src/server/perakende/yer-bolumleri.ts",
    "src/app/panel/magaza/bolumler/page.tsx",
    // Önceki sayımları toplama: üründen kimlik, ad, nitelik, barkod, birim ve ortak kodlu öbür kalem (fiyat ve maliyet yok);
    // kapı stok.onay (tests/sayim-topla-db.test.ts). Eylemi ve sayfası yalnız bu veri katmanını çağırır
    "src/server/perakende/sayim-topla.ts",
    // Biten sayımı silme ve geri alma: toplamaya girip girmediğini okur
    "src/server/perakende/sayim-silme.ts",
    "src/server/actions/magaza-sayim-topla.ts",
    "src/app/panel/magaza/sayim/topla/page.tsx",
    // Ekranı ve belgenin kartı yalnız türlerini okur, yalnız stok.onay'a çizilir
    "src/components/magaza/sayim-topla.tsx",
    "src/components/magaza/toplama-belgesi.tsx",
    // Tam depo sayımında hareketi okutmalara karışan ürün: yalnız stok-belgesi.ts ve kacak.ts çağırır; belge, satır ve okutmanın
    // adedi, anı ve bölümü; üründen yalnız ortak kodlu kimlikler, bolum-sayimi.ts üzerinden (tests/tam-sayim-db.test.ts)
    "src/server/perakende/tam-sayim.ts",
    "src/components/magaza/bolum-onay-paneli.tsx",
    "src/components/magaza/cok-yerli-urun.tsx",
    // Mağaza stok belgesinin kasa uçları (KP-46b): listedeki satırın barkodu ve stok kodu katalogdan; uçların denetimi veri
    // katmanını çağırır; bağlantı sorusu `stok` alanını yalnız perakende ve stoğu açık şubede okur (kafe dalında magaza_stok_
    // ve perakende_ tablolarına sorgu yok: tests/stok-kasa-sabit-db.test.ts sorgu günlüğüyle); "Kasayı serbest bırak" belgenin kasa sahipliğini bırakır (yalnız mağaza)
    "src/server/perakende/stok-kasa.ts",
    // Denemenin devri: düzeltilen ürünün şubenin olduğu ve arşiv satırının barkodu katalogdan
    "src/server/perakende/stok-devir.ts",
    // Deneme sürerken uyarı: kasanın bildirimlerinin deneme işareti ve anı; ürün ve katalog okumaz, yalnız mağaza (kafede sorgu yok)
    "src/server/perakende/deneme-uyarisi.ts",
    // Belgenin kasaya giden biçimi: satırın barkodu ve stok kodu katalogdan (liste yazar; bitir, tamamla ve onay boyunu
    // denetler; yalnız mağaza belgesi için çağrılır)
    "src/server/perakende/stok-kasa-cikti.ts",
    "src/server/asilpos/stok-belgesi.ts",
    "src/app/api/panel/pos/baglanti/route.ts",
    "src/server/asilpos/acilis.ts",
    // Telefonun sayımı (KP-48a): sayım sözlüğü katalogdan (barkod, ad, birim); oturumlu üç uç, kapıları, sayım açma eylemi
    // ve mağaza sayım sayfaları (tests/stok-belgesi.test.ts kendi kapısıyla, tests/magaza-sayim-db.test.ts kafe dalını)
    "src/server/perakende/sayim-telefon.ts",
    "src/server/actions/magaza-sayim.ts",
    "src/app/api/magaza/sayim/olaylar/route.ts",
    "src/app/api/magaza/sayim/belge/route.ts",
    "src/app/api/magaza/sayim/sozluk/route.ts",
    "src/app/panel/magaza/sayim/page.tsx",
    // Sayfa kapısı: veri katmanının kişisi (yalnız src/server/perakende/kisi.ts; tablo okumaz)
    "src/app/panel/magaza/sayim/kapi.tsx",
    "src/app/panel/magaza/sayim/yeni/page.tsx",
    "src/app/panel/magaza/sayim/[id]/page.tsx",
    // Mağaza sayımının tarayıcı denemesi (npm test'te değil; elle koşulur): kendi şubesinin deneme ürünlerini, belgelerini ve
    // stok özetini kendi yerel veritabanında yazar, okur ve siler (yalnız localhost; canlıya hiç bağlanmaz)
    "scripts/magaza-sayim-e2e.ts",
    // Bitiş ve onay (KP-48b): fark listesi veri katmanının satır türünü okur (yalnız tür; satırın adı ve barkodu katalogdan,
    // yalnız stok.onay'a ve yalnız mağaza sayım sayfasında); tarayıcı denemesi aynı kurallarla deneme ürünlerini yazar
    "src/components/magaza/fark-listesi.tsx",
    // Kapanmış belgeye yazılmayan okutmalar (yetkilinin kartı; yalnız türler)
    "src/components/magaza/yazilmayan-okutmalar.tsx",
    "scripts/magaza-sayim-onay-e2e.ts",
    // Mal kabul ve stok çıkışı (KP-49): listesi ve belge ekranı veri katmanını okur (okutulan ürünün adı ve niteliği
    // katalogdan; stok, beklenen ve kasa bakiyesi yok); tarayıcı denemesi kendi deneme ürünlerini yazar (npm test'te değil)
    "src/app/panel/magaza/_fis/liste.tsx",
    "src/app/panel/magaza/_fis/belge.tsx",
    // Açma sayfası yalnız kasanın son bildirdiği stok seviyesini okur ("Numune" seviye 2'den, S-14); ürün ve katalog okumaz
    "src/app/panel/magaza/_fis/yeni.tsx",
    "scripts/magaza-mal-kabul-e2e.ts",
    // Mal kabule dosyadan eklemenin tarayıcı denemesi
    "scripts/magaza-mal-kabul-dosya-e2e.ts",
    // Ürünler ve Ürün bul (KP-23): mağazanın ürün ekranları, eylemleri ve ürün bulmanın veri katmanı (yalnız tek perakende
    // şubesinde, stok açıkken; kafede ve "Tümü"de sayfa boş durum çizer, menüde yok). Alış maliyeti yalnız yöneticinin formunda ve yanıtında.
    "src/server/perakende/urun-bul.ts",
    "src/server/actions/magaza-urun.ts",
    // Ürünün son bilinen yerini yazma: ürünün yalnız şubesine ve adına bakar, kataloğa yazmaz
    "src/server/perakende/raf-kaydi.ts",
    "src/server/perakende/raf-notlari.ts",
    "src/components/magaza/raf-notu-listesi.tsx",
    "src/components/magaza/sayim-raf-notu.tsx",
    // Etiket (KP-52): veri katmanı, PDF ucu ve penceresi; kapısı ürün ekranınınki (katalog.yonet, perakende şubesi, özellik)
    "src/server/perakende/etiket.ts",
    "src/app/api/magaza/etiket/route.ts",
    "src/components/magaza/etiket-penceresi.tsx",
    "src/components/magaza/etiket-listesi.tsx",
    "src/app/panel/magaza/urunler/ortak.tsx",
    "src/app/panel/magaza/urunler/page.tsx",
    "src/app/panel/magaza/urunler/yeni/page.tsx",
    "src/app/panel/magaza/urunler/[id]/page.tsx",
    "src/components/magaza/toplu-islem.tsx",
    "src/components/magaza/urun-bul-ekrani.tsx",
    // Ürün bul'un yer penceresi ve sayfası: ürünün kartının tipi, yer yazılabilecek depoların adı (kapı ve şube urunKapisi'nde)
    "src/components/magaza/urun-yeri.tsx",
    "src/app/panel/magaza/urun-bul/page.tsx",
    "src/components/magaza/urun-formu.tsx",
    "src/components/magaza/urun-listesi.tsx",
    // Toplu içe aktarma (KP-21): veri katmanı (taslak, uygulama, geri alma; kataloğu ve iki tablosunu tek yazan) ve onun
    // sunucu eylemleri (yalnız katalog.yonet; kafe şubesinde kapı veri katmanında durur)
    "src/server/perakende/ice-aktarma.ts",
    // Geri alınan içe aktarmanın arşivlediği ürünler (yalnız kimlik): stok belgesi ve sayım onları tanımaz
    "src/server/perakende/geri-arsivlenen.ts",
    "src/server/actions/magaza-ice-aktarma.ts",
    // Dosyadan açılış sayımı (KP-48c): dosyanın barkodu ve stok kodu katalogdan eşlenir (yalnız stok.onay, yalnız açılış
    // sayımı; kafe şubesinde kapı veri katmanında durur: tests/magaza-sayim-dosya-db.test.ts sorgu günlüğüyle) ve eylemleri
    "src/server/perakende/sayim-dosya.ts",
    "src/server/actions/magaza-sayim-dosya.ts",
    // Mal kabule dosyadan ekleme: aynı veri katmanı ve gövde (yalnız açık mal kabul; kafe şubesinde kapı belgeye inmez:
    // tests/magaza-mal-kabul-db.test.ts), eylemlerin ortak yanıtı, eylemleri ve sayfası
    "src/server/perakende/dosya-eylemi.ts",
    "src/server/actions/magaza-mal-kabul-dosya.ts",
    "src/app/panel/magaza/mal-kabul/[id]/dosya/page.tsx",
    // Dosyadan sayım sayfası: belgenin başlığı ve yüklenmiş dosyalar veri katmanından (yalnız stok.onay; kafe şubesinde ve
    // "Tümü"de mağaza kapısı veri katmanına inmez); ekran bileşeni yalnız eylemleri çağırır
    "src/app/panel/magaza/sayim/[id]/dosya/page.tsx",
    // Dosyadan sayımın tarayıcı denemesi (npm test'te değil; elle koşulur): kendi şubesinin deneme ürünlerini kendi yerel
    // veritabanında yazar ve siler (yalnız localhost)
    "scripts/magaza-sayim-dosya-e2e.ts",
    // İçe aktarma sayfası (geçmiş ve `?aktarma=` sonucu veri katmanından; ekran bileşeni yalnız eylemleri çağırır)
    "src/app/panel/magaza/urunler/ice-aktar/page.tsx",
    // Ürün ekranlarının ölçümü (kendi geçici veritabanında 3.500 ürün) ve tarayıcı denemesi
    "scripts/perakende-urun-olcum.ts",
    "scripts/magaza-urun-e2e.ts",
    // Tedarikçi dökümünün ölçümü (KP-21b; npm test'te değil, elle koşulur): kendi geçici veritabanında dökümü içe aktarır,
    // geri alır ve kasaya giden listenin boyunu ölçer; yalnız sayı yazar (ürün adı ve fiyat yazmaz)
    "scripts/perakende-dokum-olcum.ts",
    // Mağazanın Bugün kartı (KP-56): stok belgesinin veri katmanından yalnız süren sayım ve taslak belge sayıları (magazaGunu;
    // ürün, fiyat ve katalog okunmaz); kafede, "Tümü"de ve şubesiz kişide veri katmanına inmez (tests/magaza-yetkileri-db.test.ts)
    "src/app/panel/bugun/today-magaza.tsx",
    // Geçiş günü penceresinin stok uyarısı (docs/ASILPOS.md › Geçiş günü ve mağazanın stoğu): kasanın son özeti, onay bekleyen sayımın
    // kimliği ve denemenin sürüp sürmediği; ürün ve katalog okumaz. Kafede kapı tabloya inmez (tests/gecis-stok-db.test.ts sorgu günlüğüyle)
    "src/server/perakende/gecis-stok.ts",
    // Mağaza'da eksiye düşen ürünün uyarısı (Bugün'ün mağaza kartı ve Stok özeti), kasayı bekleyen belgeleriyle: ürünün kimliği ve adedi,
    // adı ve fiyatı yok; çağıranlar stoğu açık mağazada okur (tests/gecis-stok-db.test.ts)
    "src/server/perakende/magaza-eksi.ts",
    "src/server/sube-islemleri.ts",
    // Zilin mağaza satırları: yalnız "belgede geri alınmamış okutma var" koşulu (okutmasiVar; Bugün'ün kartıyla aynı); ürün
    // okumaz, kapsamda mağaza yoksa mağaza tablosuna sorgu gitmez (tests/magaza-bildirim-db.test.ts)
    "src/server/bell/magaza.ts",
    // Mağaza yetkilerinin tarayıcı denemesi (KP-56; npm test'te değil): deneme belgelerini stok belgesinin veri katmanıyla açar
    // (ürün yazmaz; yalnız localhost)
    "scripts/magaza-yetkileri-e2e.ts",
    // Mağazanın KDV'sinin tarayıcı denemesi (14 Aralık 2026; npm test'te değil): kendi deneme şubelerinin ürünlerini kendi
    // yerel veritabanında yazar, okur ve siler (yalnız localhost; canlıya hiç bağlanmaz)
    "scripts/magaza-kdv-e2e.ts",
    // Türkiye ve Kenya ayrımının tarayıcı denemesi (15 Aralık 2026; npm test'te değil, elle koşulur): kendi deneme
    // şubelerinin ürünlerini ve önceki koşunun izlerini kendi yerel veritabanında yazar, okur ve siler (yalnız localhost)
    "scripts/magaza-tr-ke-e2e.ts",
    // Kamerayla okutmanın tarayıcı denemesi (KP-47b; npm test'te değil): kendi deneme şubesinin üç ürününü ve sayımını
    // yazar ve siler, sayımı stok belgesinin veri katmanıyla açar (yalnız localhost)
    "scripts/barkod-kamera-e2e.ts",
    // Depo bölümlerinin tarayıcı denemesi: kendi mağazaları
    "scripts/magaza-depo-bolumu-e2e.ts",
    "scripts/magaza-barkod-duzeltme-e2e.ts",
    "scripts/magaza-okutma-kabugu-e2e.ts",
    "scripts/magaza-bolum-ayirma-e2e.ts",
    "scripts/magaza-bolum-sayimi-e2e.ts",
    "scripts/magaza-bolumleri-e2e.ts",
    "scripts/magaza-sayim-topla-e2e.ts",
    // Kişinin dili denemeleri: kendi deneme mağazalarının ürünlerini yazar (yerel veritabanı)
    "scripts/dil-e2e-ortak.ts",
    "scripts/dil-magaza-e2e.ts",
    // Açılış adımlarının tarayıcı denemesi: kendi deneme mağazasına stok kodlu ürün yazar (yerel veritabanı)
    "scripts/magaza-acilis-e2e.ts",
    // Menü ucunda mağaza kalemi (KP-22): kataloğun kasaya giden okuması (alış maliyeti ve KRA alanları seçilmez) ve menü
    // ucunun çekirdeği. Çekirdek okumayı yalnız iş türü perakende olan şubede çağırır; kafe dalında perakende_ tablolarına
    // sorgu yok (tests/perakende-kasa-menu-db.test.ts sorgu günlüğüyle) ve Tuzla ile Marina'nın menü yanıtı aynı dosyalarla
    // aynı (tests/perakende-katalog-sabit-db.test.ts)
    "src/server/perakende/kasa-menu.ts",
    "src/server/asilpos/menu.ts",
    // Stok özeti (KP-24a): kasanın özetindeki ürünlerin adı, kodları ve (yalnız yöneticide) alış maliyeti katalogdan; sayfa
    // veri katmanını çağırır (yalnız stok.onay; kafede, "Tümü"de ve şubesiz kişide mağaza kapısı veri katmanına inmez)
    "src/server/perakende/stok-ozeti.ts",
    "src/app/panel/magaza/stok/page.tsx",
    // Stok özetini indirme (Listeyi indir): eylem aynı veri katmanının stokOzetiDosyasi'sını çağırır (yalnız okur; kapı stok.onay,
    // kafede, "Tümü"de ve stok özelliği kapalı şubede inmez; alış maliyeti ve değer yalnız yöneticinin dosyasında, müdürün
    // sorgusu maliyeti okumaz: tests/magaza-stok-ozeti-db.test.ts)
    "src/server/actions/magaza-stok-ozeti.ts",
    // Az kalan eşiği: saf kural ve mağazanın varsayılanı (şube ayarı; katalogdan yalnız kapıyı ve şube kilidini alır, ürün
    // tablosunu okumaz). Kafede kapı reddeder
    "src/lib/perakende/az-kalan.ts",
    "src/server/perakende/az-kalan.ts",
    // Gün alımında mağaza satırı (KP-20b): kasanın gönderdiği perakende kimliklerinden şubenin kendi kataloğunda olanlar
    // (yalnız kimlik okunur) ve gün alımının çekirdeği. Çekirdek okumayı yalnız iş türü perakende olan şubede ve kimlikli satır
    // gelince çağırır; kafe günü katalog ve iş türü okumaz, sorguları bugünkü gibi (tests/asilpos-perakende-kimligi-db.test.ts
    // sorgu günlüğüyle)
    "src/server/perakende/gun-satiri.ts",
    "src/server/asilpos/ingest.ts",
    // Yabancı şubenin aylık muhasebe dosyası (KP-50, PN11): stok çıkışlarının ürün adı ve kodları stok belgesinin veri
    // katmanından (ayinStokCikislari; tabloyu kendisi okumaz). Yalnız tek, para birimi Türk lirası olmayan perakende şubede
    // çağrılır: Türk lirası şubesi ve "Tümü" veriye inmeden reddedilir, kafe şubesinde sorgu yok
    "src/server/muhasebe/yabanci-aylik.ts",
    // Yabancı mağazanın brüt marjı (PN12): satış satırının bağlı olduğu katalog ürünlerinin alış maliyeti ve KDV kodu. İki
    // ekranın yalnız yabancı para birimli perakende şubede, alış maliyetini gören rolde çağırdığı okuma: Türk lirası şubesi ve
    // "Tümü" inmez, kafede ve öbür rolde tablo okunmaz (tests/yabanci-brut-marj-db.test.ts sorgu günlüğüyle)
    "src/server/perakende/brut-marj.ts",
    "src/app/panel/page.tsx",
    "src/app/panel/gelir-gider/page.tsx",
    // Kaçak raporu mağazada (PN13): sayılan ürünlerin adı, stok kodu ve alış maliyeti şubenin kendi kataloğundan; sayfanın
    // mağaza bileşeni veri katmanını yalnız seçili perakende şubede çağırır (yönetici; kafede, "Tümü"de ve online kanalda
    // raporun kafe yolu bugünkü gibi, katalog okunmaz: tests/kacak-magaza-db.test.ts)
    "src/server/perakende/kacak.ts",
    "src/app/panel/raporlar/kacak/magaza.tsx",
    // Aynı raporun dışa aktarılan dosyası (docs/RAPORLAR.md › Dışa aktarma): aynı yükleyici, yalnız seçili perakende şubede
    "src/app/api/export/rapor/route.ts",
    // Sesli asistanın kaçak okuması mağazada (20 Aralık 2026): aynı raporu (magazaKacakOku) yalnız tek perakende şube seçiliyken
    // çağırır; araç yönetime açık, tutarlar yalnız yöneticiye okunur (müdüre miktar). Kafede, "Tümü"de ve online kanalda kafenin
    // kaçak yolu bugünkü gibi, katalog okunmaz (tests/kacak-magaza-db.test.ts, tests/asistan-yabanci-para.test.ts)
    "src/server/asistan-ses/ek-okuyucular.ts",
    // Yurt dışı mağazasının Satışlar'ı: ay satırlarının bağlı olduğu ürünün adı, stok kodu ve nitelikleri (yalnız perakende
    // şubede çizilen görünüm; Satışlar'ın sayfası kataloğa dokunmaz)
    "src/server/perakende/satis-urunleri.ts",
    "src/app/panel/satislar/magaza-satislari.tsx",
    // Belgenin kasada olmayan ürünleri: belgedeki ürünün adı ve kasaya neden gitmediği (satış durumu, fiyatı ve vergisi yazılı mı);
    // yalnız okur, tutar ve miktar dönmez. Yalnız stok belgesinin veri katmanı kapıdan sonra çağırır (tests/kasada-yok-db.test.ts)
    "src/server/perakende/kasada-yok.ts",
    // Azalan ürün haberi: kasanın son özetinde az kalan ürünlerin sayısı ve adları (fiyat ve maliyet yok); zil, sabah e-postası ve
    // asistanın stok yanıtı yalnız bu veri katmanını çağırır. Stoğu açık mağaza dışında sorgu yok (tests/az-kalan-haberi-db.test.ts)
    "src/server/perakende/az-kalan-haberi.ts",
    "src/server/bell/az-kalan.ts",
    "src/server/notify/az-kalan-digest.ts",
    "src/server/assistant-reads/index.ts",
    // Özelliğin yazımı: mağazada stok ya da iç depolar açılıp kapanınca kasaya giden son bilinen yerler için menü işareti
    // (rafOzelligiIsareti; kataloğu okumaz, kafede ek sorgu ve yazım yok: tests/raf-yeri-db.test.ts)
    "src/server/branch-features.ts",
    // Veritabanı taşımasının provası: bu bilgisayardaki deneme veritabanının boş tablolarına uydurma satır yazar; panel, derleme ve CI
    // çalıştırmaz (scripts/tasima/deneme.mjs dışında çağıran yok)
    "scripts/tasima/deneme/doldur.mjs",
    // Kayıtlı stok kodlarının noktasını temizleme (docs/PERAKENDE-KATALOG.md §10.17): üründen kimlik, ad, kodlar ve sürüm; kaçının
    // kasaya gittiğini kasanın menü okumasından sayar (maliyet yok). Yalnız stok kodunu yazar. Yalnız elle çalışan betik çağırır
    // (tests/stok-kodu-duzeltme.test.ts); kafe şubesi katalog okunmadan reddedilir (tests/stok-kodu-duzeltme-db.test.ts)
    "src/server/perakende/stok-kodu-duzeltme.ts",
    "scripts/stok-kodu-noktasi.ts",
  ]);
  const dokunur = (f: string) => katalogaDokunur(f.split("\\").join("/"), read(f));
  const bulunan = [...kaynaklar("src"), ...kaynaklar("scripts")].map((f) => f.split("\\").join("/")).filter(dokunur);
  assert.deepEqual(bulunan.filter((f) => !IZINLI.has(f)).sort(), [], "izinli olmayan dosya perakende kataloğunu okuyor");
  assert.deepEqual([...IZINLI].filter((f) => !bulunan.includes(f)), [], "izinli liste eskidi");
  // Kafenin ürün okuyucuları açıkça: hiçbiri kataloğa ya da veri katmanına dokunmaz
  const KAFE_OKUYUCULARI = [
    "src/app/panel/urunler/page.tsx",
    "src/app/panel/urunler/fiyatlar/page.tsx",
    "src/app/panel/satislar/page.tsx",
    "src/app/api/panel/pos/menu/route.ts",
    "src/app/api/panel/pos/urunler/route.ts",
    "src/app/api/panel/pos/stok/giris/route.ts",
    "src/app/api/panel/pos/stok/malzemeler/route.ts",
    "src/server/asilpos/stok-girisi.ts",
    "src/app/api/export/route.ts",
    // Menü ucunun çekirdeği (src/server/asilpos/menu.ts) KP-22'den beri izinli listede: kafe dalının koruması sorgu günlüğüdür
    "src/server/menu/sale-items.ts",
    "src/server/data/dataset.ts",
    "src/server/muhasebe/paket.ts",
  ];
  for (const f of KAFE_OKUYUCULARI) assert.equal(dokunur(f), false, f);
  const ASISTAN_OKUMALARI = "src/server/assistant-reads/index.ts";
  for (const dir of ["src/server/mcp", "src/lib/mcp", "src/server/assistant-reads", "src/server/assistant-ops", "src/lib/assistant", "src/server/data", "src/server/menu", "src/server/prices"]) {
    for (const f of kaynaklar(dir)) if (f !== ASISTAN_OKUMALARI) assert.equal(dokunur(f), false, f);
  }
  // Asistanın okumaları perakendeden yalnız az kalan listesini alır; tabloyu ve kataloğu okumaz
  const asistan = read(ASISTAN_OKUMALARI);
  assert.deepEqual(iceAktarmalar(asistan).filter((y) => y.includes("server/perakende")), ["@/server/perakende/az-kalan-haberi"]);
  assert.doesNotMatch(asistan, /perakendeUrunler|perakende_urunler|perakendeIceAktarma|perakende_ice_aktarma/);
  // Saf kurallar istemciye de gider: sunucuya, veritabanına ve tabloya bağlı değil
  const lib = read("src/lib/perakende/katalog.ts");
  assert.doesNotMatch(lib, /server-only|@\/server\/|drizzle-orm/);
});

test("göç yalnız ekleme: yeni tablo, dizinler ve yalnız branches ile users'a yabancı anahtar; kafe tablolarına dokunmaz", () => {
  const dosya = readdirSync("drizzle").find((f) => /^\d{4}_perakende_katalogu\.sql$/.test(f));
  assert.ok(dosya, "göç yok");
  assert.ok(Number(dosya.slice(0, 4)) > 128, "göç numarası main'in son göçünden (0128) sonra");
  const sql = read(join("drizzle", dosya));
  const ifadeler = sql
    .split("--> statement-breakpoint")
    .map((x) => x.trim())
    .filter(Boolean);
  for (const x of ifadeler) assert.match(x, /^(CREATE TABLE "perakende_urunler"|ALTER TABLE "perakende_urunler" ADD CONSTRAINT|CREATE (UNIQUE )?INDEX "perakende_urunler_)/, x.slice(0, 80));
  const hedefler = [...sql.matchAll(/REFERENCES "public"\."(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(hedefler, ["branches", "users", "users"]);
  assert.match(sql, /FOREIGN KEY \("branch_id"\) REFERENCES "public"\."branches"\("id"\) ON DELETE restrict/);
  // Barkod ve stok kodu şubede tekil (arşivlenmiş dahil: koşulda arşiv yok)
  assert.match(sql, /CREATE UNIQUE INDEX "perakende_urunler_barkod_uq" ON "perakende_urunler" USING btree \("branch_id","barkod"\) WHERE barkod is not null;/);
  assert.match(sql, /CREATE UNIQUE INDEX "perakende_urunler_sku_uq" ON "perakende_urunler" USING btree \("branch_id","sku"\) WHERE sku is not null;/);
});

test("yedek: tablo tam yedeğe girer (kural yok: satırlar ve sütunlar olduğu gibi)", () => {
  assert.equal(TABLE_RULES.perakende_urunler, undefined);
});

test("şube profili kilidi kataloğu öbür kilitlerden sonra sorar (kataloğu olmayan şubenin yanıtı ve sorguları aynı)", () => {
  const src = read("src/server/actions/branches.ts");
  const para = src.indexOf("if (paraDegisir && (await paraKaydiVar(mevcut.id, db))) throw new UserError(PARA_KAYDI_KILIDI);");
  const katalog = src.indexOf("if (katalogKilidi && (await katalogSatiriVar(mevcut.id, db))) throw new UserError(KATALOG_KILIDI);");
  assert.ok(para > 0 && katalog > para, "katalog kilidi para kaydı kilidinden sonra");
  assert.match(turkceKaynak("src/server/actions/branches.ts"), /const KATALOG_KILIDI = "Şubenin perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez";/);
});

test("kategori yazımı: var olan seviyenin yazımı alınır; Türkiye'de Türkçe harf kuralı; çift yazımda birebir ya da çok ürünlü", async () => {
  const { KategoriYazimi } = await import("../src/lib/perakende/katalog");
  const ke = new KategoriYazimi([{ yol: "Bedroom > Bed Linen", n: 5 }, { yol: "bathroom", n: 1 }, { yol: "Bathroom", n: 3 }, { yol: null, n: 9 }], "KE");
  assert.equal(ke.uydur("BEDROOM >  bed linen > Sheets"), "Bedroom > Bed Linen > Sheets");
  assert.equal(ke.uydur("BATHROOM > Mats"), "Bathroom > Mats", "ürünü çok olan");
  assert.equal(ke.uydur("bathroom"), "bathroom", "birebir yazım kalır");
  assert.equal(ke.uydur("Kitchen > Bed linen"), "Kitchen > Bed linen", "başka kategorinin altı karışmaz");
  assert.equal(ke.uydur("KITCHEN"), "KITCHEN");
  assert.equal(ke.uydur(null), null);
  const tr = new KategoriYazimi([{ yol: "Işık > İç Giyim" }], "TR");
  assert.equal(tr.uydur("IŞIK > iç giyim"), "Işık > İç Giyim");
  assert.equal(tr.uydur("İşik"), "İşik", "ı ile i ayrı harf");
});
