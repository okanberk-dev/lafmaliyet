// Okutulan barkodun denk biçimleri (docs/BARKOD.md › Biçim ve sağlama hanesi), saf kural (src/lib/gs1.ts; okuyucu katmanı
// src/lib/barkod/bicim.ts'ten yeniden verir):
// - kasanın kuralıyla aynı sonuç: AsilPOS shared/urun-alanlari.ts › barkodDenkleri aşağıda birebir kopyadır; panelin
//   `gtinDenkleri`'si her girdide onunla aynı listeyi verir, panelin `barkodDenkleri`'si kasanın listesiyle başlar ve UPC-E
//   işin içinde değilse tam aynıdır. Kasanın test vakaları (tests/buyuk-katalog, panel-magaza-alanlari, stok-belgesi) birebir;
// - UPC-E ↔ 12 haneli UPC-A karşılığı ve onun 13/14 hanesi, iki yönde, kural hanesi 0–9'un her birinde; EAN-8 sağlaması da
//   tutan 8 hanede (son hanesi 5–9 olan her UPC-E) iki okunuş birden: EAN-8 olarak GTIN biçimleri ve UPC-A karşılığı;
// - bağıntı simetrik (tekillik iki yönde aynı çakışmayı görür);
// - bulma: önce tam eşitlik, yoksa denk biçimden yalnız tek kayıt; birden çoğu bulunamadı;
// - telefonun sayım sözlüğü ve Stok özeti'nin araması aynı kuralla.
// Veritabanında (12 haneyle okutulan 13 haneli kayıt, iki ürün çakışınca bulunamadı, tam eşitlik önceliği, başka şube,
// tekillik, sayım ve mal kabul olayları, dosyadan sayım) tests/barkod-denkleri-db.test.ts.
//
// Çalıştırma: npx tsx --test tests/barkod-denkleri.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import * as bicim from "../src/lib/barkod/bicim";
import { barkodDenkleri, denkBul, gs1SaglamaHanesi, gs1Tutar, GTIN_BOYLARI, gtinDenkleri, upcEDaralt, upcEGenislet, upcEKarsiligi } from "../src/lib/gs1";
import { SayimSozlugu, type SozlukSatiri } from "../src/lib/perakende/sayim-sozluk";
import type { StokOzetiSatiri } from "../src/lib/perakende/stok-ozeti";
import { stokOzetiSuz } from "../src/lib/perakende/stok-ozeti-suz";

// ---------------------------------------------------------------- Kasanın kuralı (birebir kopya)

// AsilPOS (kasa) shared/urun-alanlari.ts, origin/main (0.80.0, 21 Ara 2026): GTIN_BOYLARI ve barkodDenkleri, değiştirilmeden
const KASA_GTIN_BOYLARI = [8, 12, 13, 14] as const;
function kasaBarkodDenkleri(v: string): string[] {
  if (!/^\d+$/.test(v) || !(KASA_GTIN_BOYLARI as readonly number[]).includes(v.length)) return [v];
  const oz = v.replace(/^0+/, "");
  return KASA_GTIN_BOYLARI.filter((n) => n >= oz.length).map((n) => oz.padStart(n, "0"));
}

/** Belirleyici sözde rastgele (aynı vakalar her koşuda) */
function rastgele(tohum: number): () => number {
  let x = tohum >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}
const rakamlar = (r: () => number, n: number) => Array.from({ length: n }, () => Math.floor(r() * 10)).join("");
const saglamali = (govde: string) => govde + gs1SaglamaHanesi(govde);

/** Kasanın testlerindeki kodlar (tests/buyuk-katalog, panel-magaza-alanlari, stok-belgesi) */
const KASA_VAKALARI = ["036000291452", "0036000291452", "00036000291452", "0012345678905", "012345678905", "36000291452", "8680000000013", "08680000000013", "6001234567906", "06001234567906"];

/** Karşılaştırmanın girdileri: kasanın vakaları, her boyda sıfırla doldurulmuş tabanlar, harfli kodlar, rastgele rakamlar */
function girdiler(): string[] {
  const out = new Set<string>([...KASA_VAKALARI, "", "0", "MC-0001", "AB12", "00A0", "mc-dcs-bej-200", " 0036000291452", "0036000291452 ", "٠٠٣٦٠٠٠٢٩١٤٥٢", "6161000000019 "]);
  const tabanlar = ["1", "12", "4252614", "12345670", "36000291452", "42100005264", "12345678905", "8680000000013", "6001234567906", "99999999999999", "123456789012345"];
  for (const t of tabanlar) for (let n = 1; n <= 16; n++) if (t.length <= n) out.add(t.padStart(n, "0"));
  const r = rastgele(47);
  for (let i = 0; i < 3000; i++) {
    const n = 1 + Math.floor(r() * 16);
    const sifir = Math.floor(r() * 4);
    out.add(("0".repeat(sifir) + rakamlar(r, n)).slice(0, Math.max(n, 1)));
  }
  for (let i = 0; i < 2000; i++) out.add(saglamali((r() < 0.5 ? "0" : "1") + rakamlar(r, 6)));
  return [...out];
}

test("kasanın kuralıyla aynı: gtinDenkleri her girdide kasanın listesi; barkodDenkleri kasanın listesiyle başlar", () => {
  assert.deepEqual([...GTIN_BOYLARI], [...KASA_GTIN_BOYLARI]);
  const hepsi = girdiler();
  assert.ok(hepsi.length > 4000, `girdi sayısı ${hepsi.length}`);
  for (const v of hepsi) {
    const kasa = kasaBarkodDenkleri(v);
    assert.deepEqual(gtinDenkleri(v), kasa, JSON.stringify(v));
    const panel = barkodDenkleri(v);
    assert.deepEqual(panel.slice(0, kasa.length), kasa, `${JSON.stringify(v)}: önce kasanın listesi`);
    assert.ok(panel.includes(v), `${JSON.stringify(v)}: kendisi listede`);
    assert.equal(new Set(panel).size, panel.length, `${JSON.stringify(v)}: tekrar yok`);
    assert.ok(panel.length <= 16, `${JSON.stringify(v)}: en çok 16 değer (${panel.length})`);
    // UPC-E işin içinde değilse kasanınkiyle tam aynı
    const upcEVar = upcEKarsiligi(v) !== null || kasa.some((x) => x.length === 12 && gs1Tutar(x) && upcEDaralt(x).length > 0);
    if (!upcEVar) assert.deepEqual(panel, kasa, `${JSON.stringify(v)}: UPC-E yokken kasanınki`);
  }
});

test("kasanın vakaları birebir: EAN-13 ve GTIN-14 olarak okunan UPC-A, 12 hane okunan EAN-13, GTIN boyu olmayan kod", () => {
  // tests/buyuk-katalog.test.ts › GTIN denkleri: üç biçim aynı ürünü bulur, 11 hane bulmaz; KP-14 planı dört değerli IN
  const upc = ["036000291452", "0036000291452", "00036000291452"];
  for (const kod of upc) assert.deepEqual(barkodDenkleri(kod), upc, kod);
  assert.ok(barkodDenkleri("012345678905").includes("0012345678905"));
  assert.ok(barkodDenkleri("0012345678905").includes("012345678905"));
  assert.deepEqual(barkodDenkleri("36000291452"), ["36000291452"]);
  assert.ok(!barkodDenkleri("036000291452").includes("36000291452"));
  // tests/panel-magaza-alanlari.test.ts: GTIN-14 biçimi okutulunca ürün bulunur; aynı GTIN iki üründe olamaz
  assert.deepEqual(barkodDenkleri("08680000000013"), ["8680000000013", "08680000000013"]);
  // tests/stok-belgesi.test.ts: barkod 14 haneli GTIN biçimiyle gelse de eşlenir
  assert.ok(barkodDenkleri("06001234567906").includes("6001234567906"));
  // Stok kodu ve harfli kod yalnız kendisi (SKU araması değişmez)
  for (const kod of ["MC-DCS-BEJ-200", "AB12", "6161000000019X"]) assert.deepEqual(barkodDenkleri(kod), [kod]);
  for (const kod of KASA_VAKALARI) assert.deepEqual(barkodDenkleri(kod), kasaBarkodDenkleri(kod), kod);
});

/** UPC-E'nin UPC-A karşılığından 13 ve 14 hanesine (sayı sistemi 1 olanın 13 hanesi başına 0 eklenmiş) */
const upcABicimleri = (a: string) => [a, `0${a}`, `00${a}`];

test("UPC-E ↔ 12 haneli UPC-A karşılığı ve onun 13/14 hanesi, iki yönde; EAN-8 sağlaması da tutan 8 hanede iki okunuş birden", () => {
  // Okuyucu UPC-E'yi 8 hane gönderir (docs/BARKOD.md › DataWedge kurulumu 2. adım) ya da "Convert UPCE0 To UPCA" ile 12 hane
  assert.equal(gs1Tutar("04252614"), false, "EAN-8 sağlaması tutmaz: yalnız UPC-E");
  assert.equal(upcEKarsiligi("04252614"), "042100005264");
  assert.equal(upcEGenislet("04252614"), "042100005264");
  for (const x of upcABicimleri("042100005264")) {
    assert.ok(barkodDenkleri("04252614").includes(x), x);
    assert.ok(barkodDenkleri(x).includes("04252614"), `${x} → UPC-E`);
  }
  assert.deepEqual(upcEDaralt("042100005264"), ["04252614"]);
  // Okuyucu katmanının çözümü aynı UPC-A'yı verir (bulma bu kuralla)
  const c = bicim.barkodCoz("04252614");
  assert.ok(c.tamam && c.bicim === "upc_e" && c.upcA === "042100005264");
  assert.ok(barkodDenkleri(c.kod).includes(c.upcA!));
  // EAN-8 sağlaması da tutan UPC-E (son hanesi 5–9 olan her UPC-E'de iki sağlamanın ağırlıkları aynı düşer): okuyucunun biçim
  // adı EAN-8 olsa da UPC-A karşılığı denktir; EAN-8 olarak GTIN biçimleri de listede kalır
  assert.equal(gs1Tutar("01234558"), true);
  assert.equal(upcEKarsiligi("01234558"), "012345000058");
  assert.equal(bicim.barkodCoz("01234558").tamam && (bicim.barkodCoz("01234558") as { bicim: string }).bicim, "ean_8");
  assert.deepEqual(barkodDenkleri("01234558"), ["01234558", "000001234558", "0000001234558", "00000001234558", "012345000058", "0012345000058", "00012345000058"]);
  for (const x of upcABicimleri("012345000058")) assert.ok(barkodDenkleri(x).includes("01234558"), `${x} → UPC-E`);
  assert.deepEqual(upcEDaralt("012345000058"), ["01234558"]);
  assert.ok(barkodDenkleri("01234565").includes("012345000065") && barkodDenkleri("012345000065").includes("01234565"));
  // EAN-8 okunuşunun 12 hanesi UPC-A karşılığının denki değil (başka GTIN): 8 hane iki ürüne çıkarsa denkBul bulamaz
  assert.ok(!barkodDenkleri("000001234558").includes("012345000058"));
  assert.ok(!barkodDenkleri("012345000058").includes("000001234558"));
  // Kural hanesi 0–9'un her biri, sayı sistemi 0 ve 1: iki yönde denk; 5–9'da EAN-8 sağlaması da tutar
  for (let kural = 0; kural <= 9; kural++) {
    for (const ns of ["0", "1"]) {
      const yer = upcEGenislet(`${ns}12345${kural}0`)!;
      const a = yer.slice(0, 11) + gs1SaglamaHanesi(yer.slice(0, 11));
      const u = `${ns}12345${kural}${a[11]}`;
      assert.equal(upcEKarsiligi(u), a, u);
      if (kural >= 5) assert.equal(gs1Tutar(u), true, `${u}: kural ${kural}, EAN-8 sağlaması da tutar`);
      for (const x of upcABicimleri(a)) {
        assert.ok(barkodDenkleri(u).includes(x), `${u} → ${x}`);
        assert.ok(barkodDenkleri(x).includes(u), `${x} → ${u}`);
      }
    }
  }
  // Sıkıştırılamayan UPC-A'nın UPC-E'si yok; 0 ya da 1 ile başlamayan 12 hane UPC-E olmaz; sağlaması tutmayan UPC-A açılmaz
  assert.deepEqual(upcEDaralt("036000291452"), []);
  assert.deepEqual(upcEDaralt("242100005264"), []);
  assert.equal(upcEKarsiligi("04252615"), null);
  assert.ok(!barkodDenkleri("042100005265").includes("04252615"));
  assert.ok(!barkodDenkleri("04252615").includes("042100005265"));
  // Genişletmenin tersi: her UPC-E, UPC-A'sının yazımları arasında; her yazım aynı UPC-A'ya açılır; sağlaması tutan her UPC-E
  // (EAN-8 sağlaması da tutsa) UPC-A karşılığıyla iki yönde denk
  const r = rastgele(11);
  let upcE = 0;
  let ikiOkunus = 0;
  for (let i = 0; i < 20000; i++) {
    const u = (r() < 0.5 ? "0" : "1") + rakamlar(r, 7);
    const a = upcEGenislet(u)!;
    assert.ok(upcEDaralt(a).includes(u), `${u} → ${a}`);
    for (const w of upcEDaralt(a)) assert.equal(upcEGenislet(w), a, `${w} → ${a}`);
    if (gs1Tutar(a)) {
      upcE++;
      if (gs1Tutar(u)) ikiOkunus++;
      assert.equal(upcEKarsiligi(u), a);
      for (const x of upcABicimleri(a)) assert.ok(barkodDenkleri(u).includes(x) && barkodDenkleri(x).includes(u), `${u} ~ ${x}`);
    } else assert.equal(upcEKarsiligi(u), null);
  }
  assert.ok(upcE > 1500, `sağlaması tutan UPC-E ${upcE}`);
  assert.ok(ikiOkunus > upcE / 3, `EAN-8 sağlaması da tutan ${ikiOkunus} / ${upcE}`);
});

test("bağıntı simetrik: b, a'nın denkiyse a da b'nin denki (tekillik iki yönde aynı çakışmayı görür)", () => {
  const r = rastgele(5);
  const tohumlar = new Set<string>(girdiler().filter((v) => /^\d+$/.test(v)));
  for (let i = 0; i < 3000; i++) {
    const u = saglamali((r() < 0.5 ? "0" : "1") + rakamlar(r, 6));
    tohumlar.add(u);
    const a = upcEGenislet(u);
    if (a) tohumlar.add(a);
  }
  // Sıkıştırılabilen UPC-A'lar (UPC-E'nin dört kuralı)
  for (const a of ["042100005264", "012000000045", "012300000064", "012340000058", "012345000058", "000000000000", "100000000007"]) tohumlar.add(a);
  // İki okunuşlu 8 hane ve EAN-8 okunuşunun 12 hanesi
  for (const a of ["01234558", "01234565", "000001234558", "00000147", "000000000147"]) tohumlar.add(a);
  let cift = 0;
  for (const a of tohumlar) {
    for (const b of barkodDenkleri(a)) {
      assert.ok(barkodDenkleri(b).includes(a), `${a} ~ ${b} ama tersi yok`);
      cift++;
    }
  }
  assert.ok(cift > tohumlar.size, `${cift} çift`);
});

test("bulma: önce tam eşitlik; yoksa denk biçimden yalnız tek kayıt; birden çoğu ya da hiçbiri bulunamadı", () => {
  const kayit = (m: Record<string, string>) => (x: string) => m[x];
  // 12 haneyle okutulan 13 haneli kayıt
  assert.equal(denkBul("036000291452", kayit({ "0036000291452": "upc" })), "upc");
  assert.equal(denkBul("00036000291452", kayit({ "0036000291452": "upc" })), "upc");
  assert.equal(denkBul("04252614", kayit({ "0042100005264": "upcE" })), "upcE");
  assert.equal(denkBul("042100005264", kayit({ "04252614": "upcE" })), "upcE");
  // EAN-8 sağlaması da tutan UPC-E: 13 haneli UPC-A kaydı bulunur; EAN-8 okunuşu da bir kayıtta varsa iki ürün, bulunamadı
  assert.equal(denkBul("01234558", kayit({ "0012345000058": "upcA" })), "upcA");
  assert.equal(denkBul("01234558", kayit({ "0000001234558": "ean8" })), "ean8");
  assert.equal(denkBul("01234558", kayit({ "0012345000058": "upcA", "000001234558": "ean8" })), null);
  assert.equal(denkBul("01234558", kayit({ "01234558": "tam", "0012345000058": "upcA" })), "tam");
  // Tam eşitlik önce: denk başka kayıt olsa da tam tutan döner
  assert.equal(denkBul("036000291452", kayit({ "036000291452": "tam", "0036000291452": "denk" })), "tam");
  // İki kayıt denk çıkınca bulunamadı (yanlış ürüne yazılmaz)
  assert.equal(denkBul("00036000291452", kayit({ "036000291452": "a", "0036000291452": "b" })), null);
  // Hiçbiri: GTIN boyu olmayan kod denk aramaz
  assert.equal(denkBul("36000291452", kayit({ "036000291452": "upc" })), null);
  assert.equal(denkBul("MC-01", kayit({ "MC-010": "x" })), null);
  // Okuyucu katmanı aynı işlevleri yeniden verir (tek kopya src/lib/gs1.ts)
  assert.equal(bicim.barkodDenkleri, barkodDenkleri);
  assert.equal(bicim.denkBul, denkBul);
  assert.equal(bicim.gtinDenkleri, gtinDenkleri);
});

test("telefonun sayım sözlüğü sunucunun kuralıyla eşler: 12 hane 13 haneli ürünü, UPC-E UPC-A'yı bulur; çakışmada bilinmeyen", () => {
  const satirlar: SozlukSatiri[] = [
    [1, "0036000291452", "Imported UPC item", "adet", "", 0],
    [2, "8680000000013", "Duvet Cover Beige", "adet", "Beige", 0],
    [3, "042100005264", "Imported UPC-E item", "adet", "", 1],
    [4, "6001234567906", "Bath Towel", "adet", "", 0],
    [5, "06001234567906", "Bath Towel (old copy)", "adet", "", 0],
    [6, "0012345000058", "Imported short UPC item", "adet", "", 0],
  ];
  const s = new SayimSozlugu(satirlar);
  assert.equal(s.bul("036000291452")?.id, 1);
  assert.equal(s.bul(" 0036 000291452 ")?.id, 1);
  assert.equal(s.bul("00036000291452")?.id, 1);
  assert.equal(s.bul("08680000000013")?.id, 2);
  assert.equal(s.bul("04252614")?.id, 3);
  assert.equal(s.bul("01234558")?.id, 6, "EAN-8 sağlaması da tutan UPC-E");
  // Tam eşitlik önce (kafe döneminden kalan, iki biçimde yazılmış aynı barkod)
  assert.equal(s.bul("6001234567906")?.id, 4);
  assert.equal(s.bul("06001234567906")?.id, 5);
  assert.equal(s.bul("36000291452"), null);
  assert.equal(s.bul("MC-BTS-01"), null);
  // İki ürün denk çıkınca bilinmeyen (sunucu da ürünsüz yazar)
  const iki = new SayimSozlugu([
    [1, "036000291452", "UPC-A", "adet", "", 0],
    [2, "0036000291452", "EAN-13", "adet", "", 0],
  ]);
  assert.equal(iki.bul("036000291452")?.id, 1);
  assert.equal(iki.bul("0036000291452")?.id, 2);
  assert.equal(iki.bul("00036000291452"), null);
});

test("Stok özeti'nin araması: barkod tam ya da denk biçimi (12 hane 13 haneli satırı bulur); ad ve stok kodu değişmedi", () => {
  const satir = (id: number, ad: string, barkod: string | null, sku: string | null): StokOzetiSatiri => ({ id, ad, sku, barkod, nitelikler: [], satisBirimi: "adet", arsiv: false, miktar: 1, durum: "kalan", azEsigi: 3 });
  const satirlar = [satir(1, "Imported UPC item", "0036000291452", null), satir(2, "Towel", "8680000000013", "MC-BTS-01"), satir(3, "Pan", null, "036000291452")];
  const ids = (q: string) => stokOzetiSuz(satirlar, { arama: q }).map((x) => x.id);
  assert.deepEqual(ids("036000291452"), [1, 3]);
  assert.deepEqual(ids("0036000291452"), [1]);
  assert.deepEqual(ids("08680000000013"), [2]);
  assert.deepEqual(ids("mc-bts"), [2]);
  assert.deepEqual(ids("36000291452"), []);
});
