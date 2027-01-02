// Menü ucunda mağaza kalemi (KP-22; docs/ASILPOS.md › Kasanın menü ucu › Mağaza kalemi), veritabanısız:
// - saf eşleme (src/lib/perakende/kasa-menu.ts): kimlik `r<n>`, KDV ve vergi kodu (Kenya B 16, C 0, A muaf; boşsa mağazanın
//   varsayılanı, o da yoksa B; Türkiye'de ürünün oranı ya da mağazanın seçtiği oran (sahibin kararı, 14 Aralık 2026), ikisi
//   de yoksa tahmin edilmez, ürün `kdv_yok` ile gönderilmez; Türkiye kalemi `taxCode` taşımaz), kategori anahtarı ve adı, kategorisiz
//   ürün, `onMenu` (satışta ve arşivde değil), fiyatı 0 olan ürün gitmez, mağaza alanları yalnız doluyken, maliyet ve KRA
//   alanları hiç;
// - sorgu: `after` rakam ve `r<n>`; bozuk biçimler 400; sayfalama `r` kimlikleriyle ve `nextAfter` rakamla;
// - kaynak: katalog ve içe aktarmanın her yazım yolu ve mağazanın KDV seçimi aynı işlemde menü işaretini oynatır; okuma
//   maliyet sütununu seçmez;
//   çekirdek mağaza dalını yalnız iş türü perakende olan şubede açar.
// Veritabanında uçtan uca: tests/perakende-kasa-menu-db.test.ts.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { kalemNumarasi, parsePosMenuQuery, posMenuPage, type PosMenuItem } from "../src/lib/menu/pos-menu";
import {
  KATEGORISIZ_ANAHTAR,
  kategorisizAdi,
  perakendeKalemKimligi,
  perakendeKategoriAdi,
  perakendeKategoriAnahtari,
  perakendeKdv,
  perakendeMenuIcerigi,
  type PerakendeKasaSatiri,
} from "../src/lib/perakende/kasa-menu";

const read = (p: string) => readFileSync(p, "utf8");

/** Kaynak dosyalar (ts, tsx), depo köküne göre "/" ayraçlı */
function kaynaklar(dir: string): string[] {
  const out: string[] = [];
  for (const ad of readdirSync(dir)) {
    const p = join(dir, ad);
    if (statSync(p).isDirectory()) out.push(...kaynaklar(p));
    else if (/\.(ts|tsx)$/.test(ad)) out.push(p.split("\\").join("/"));
  }
  return out;
}

const satir = (o: Partial<PerakendeKasaSatiri> & { id: number }): PerakendeKasaSatiri => ({
  ad: `Ürün ${o.id}`,
  barkod: null,
  sku: null,
  grupKodu: null,
  nitelikler: [],
  kategoriYolu: null,
  satisBirimi: "adet",
  fiyat: 1_000_00,
  listeFiyati: null,
  vergiKodu: null,
  aktif: true,
  arsivde: false,
  rev: 1,
  updatedAt: "2026-12-14T09:00:00.000Z",
  ...o,
});

const KENYA = { country: "KE", locale: "en" };
const TURKIYE = { country: "TR", locale: "tr" };

test("KDV: Kenya'da ürünün vergi kodunun oranı (boşsa mağazanın varsayılanı, o da yoksa B); tanınmayan kod gitmez", () => {
  assert.deepEqual(perakendeKdv("B", "KE"), { ok: true, kdv: 16, taxCode: "B" });
  assert.deepEqual(perakendeKdv("C", "KE"), { ok: true, kdv: 0, taxCode: "C" });
  assert.deepEqual(perakendeKdv("A", "KE"), { ok: true, kdv: 0, taxCode: "A" }, "muaf: oran 0, kod ayrı");
  assert.deepEqual(perakendeKdv(null, "KE"), { ok: true, kdv: 16, taxCode: "B" }, "boşsa ülkenin varsayılanı");
  assert.deepEqual(perakendeKdv("Z", "KE"), { ok: false, neden: "vergi_kodu" });
  // Mağaza başka varsayılan seçti (sahibin kararı, 14 Aralık 2026): kodsuz ürün onunla, kodlu ürün kendi koduyla
  assert.deepEqual(perakendeKdv(null, "KE", "C"), { ok: true, kdv: 0, taxCode: "C" }, "mağazanın varsayılanı");
  assert.deepEqual(perakendeKdv("B", "KE", "C"), { ok: true, kdv: 16, taxCode: "B" }, "ürünün kodu önce");
  assert.deepEqual(perakendeKdv(null, "KE", "A"), { ok: true, kdv: 0, taxCode: "A" });
  // Kayıtlı varsayılan ülkenin tablosunda değilse (eski ya da bozuk kayıt) yok sayılır: ülkenin varsayılanı
  assert.deepEqual(perakendeKdv(null, "KE", "E"), { ok: true, kdv: 16, taxCode: "B" }, "E sunulmaz: B");
  assert.deepEqual(perakendeKdv(null, "KE", "20"), { ok: true, kdv: 16, taxCode: "B" });
});

test("KDV: Türkiye'de ürünün oranı ya da mağazanın oranı; ikisi de yoksa tahmin edilmez (kdv_yok); taxCode hiç gitmez", () => {
  // Mağaza oran seçmemiş: kendi oranı olmayan ürün gönderilmez; ürünün kendi oranı varsa gider
  assert.deepEqual(perakendeKdv(null, "TR"), { ok: false, neden: "kdv_yok" });
  assert.deepEqual(perakendeKdv(null, null), { ok: false, neden: "kdv_yok" }, "ülkesi boş şube Türkiye sayılır");
  assert.deepEqual(perakendeKdv("20", "TR"), { ok: true, kdv: 20 });
  assert.deepEqual(perakendeKdv("10", "TR"), { ok: true, kdv: 10 });
  assert.deepEqual(perakendeKdv("1", "TR"), { ok: true, kdv: 1 });
  assert.deepEqual(perakendeKdv("0", "TR"), { ok: true, kdv: 0 }, "istisna: oran 0");
  // Mağazanın oranı: kodsuz ürün onunla; ürünün oranı önce
  assert.deepEqual(perakendeKdv(null, "TR", "20"), { ok: true, kdv: 20 });
  assert.deepEqual(perakendeKdv("10", "TR", "20"), { ok: true, kdv: 10 }, "ürünün oranı önce");
  assert.deepEqual(perakendeKdv("1", "TR", "20"), { ok: true, kdv: 1 });
  assert.deepEqual(perakendeKdv(null, null, "0"), { ok: true, kdv: 0 });
  // Türkiye'de tabloda olmayan kod (Kenya'nın harfi, eski oranlar %18 ve %8) gitmez; mağazanın oranı onu örtmez
  for (const kod of ["B", "C", "A", "18", "8", "20%", "%20"]) {
    assert.deepEqual(perakendeKdv(kod, "TR"), { ok: false, neden: "vergi_kodu" }, kod);
    assert.deepEqual(perakendeKdv(kod, "TR", "20"), { ok: false, neden: "vergi_kodu" }, `${kod} (mağaza %20)`);
  }
  // Kayıtlı varsayılan tabloda yoksa yok sayılır: kendi oranı olmayan ürün yine gönderilmez
  assert.deepEqual(perakendeKdv(null, "TR", "B"), { ok: false, neden: "kdv_yok" });
  assert.deepEqual(perakendeKdv(null, "TR", "18"), { ok: false, neden: "kdv_yok" });
  // Hiçbir Türkiye sonucunda taxCode anahtarı yok
  for (const k of ["20", "10", "1", "0"]) assert.ok(!("taxCode" in perakendeKdv(k, "TR")), k);
});

test("kategori: yolun kararlı özeti kasanın anahtar kuralına uyar; ad yol, 60 harfi aşanın başı kısalır; kategorisiz Diğer / Other", () => {
  const KASA_ANAHTARI = /^[a-z0-9][a-z0-9_-]{0,39}$/;
  const a = perakendeKategoriAnahtari("Bedroom > Bed Linen > Duvet Covers");
  assert.match(a, /^rk-[0-9a-f]{16}$/);
  assert.match(a, KASA_ANAHTARI);
  assert.equal(perakendeKategoriAnahtari("Bedroom > Bed Linen > Duvet Covers"), a, "aynı yol aynı anahtar");
  assert.notEqual(perakendeKategoriAnahtari("Bedroom > Bed Linen"), a);
  assert.equal(perakendeKategoriAnahtari(null), KATEGORISIZ_ANAHTAR);
  assert.match(KATEGORISIZ_ANAHTAR, KASA_ANAHTARI);
  assert.equal(perakendeKategoriAdi("Bedroom > Bed Linen > Duvet Covers"), "Bedroom > Bed Linen > Duvet Covers");
  const uzun = "Home Textiles and Furnishings > Bedroom Collection > Bed Linen > Duvet Covers and Sets";
  const ad = perakendeKategoriAdi(uzun);
  assert.ok(ad.length <= 60, ad);
  assert.equal(ad, "… > Bedroom Collection > Bed Linen > Duvet Covers and Sets", "baştaki seviye düşer, sığanlar kalır");
  const tek = perakendeKategoriAdi("X".repeat(80));
  assert.equal(tek.length, 60);
  assert.ok(tek.endsWith("…"));
  assert.deepEqual([kategorisizAdi("en"), kategorisizAdi("tr"), kategorisizAdi(null)], ["Other", "Diğer", "Diğer"]);
});

test("eşleme: kimlik sırası ve r öneki; fiyat, onMenu, mağaza alanları yalnız doluyken; maliyet ve KRA alanı yok", () => {
  const { content, atlanan } = perakendeMenuIcerigi(
    [
      satir({ id: 12, ad: "  Bath Towel ", kategoriYolu: "Bathroom > Towels", fiyat: 890_00, rev: 4, aktif: false }),
      satir({
        id: 3,
        ad: "Duvet Cover Set",
        barkod: "8680000000013",
        sku: "MC-DCS-BEJ-200",
        grupKodu: "MC-DCS",
        nitelikler: [
          { name: "Colour", value: "Beige" },
          { name: "Size", value: "200x220" },
        ],
        kategoriYolu: "Bedroom > Bed Linen > Duvet Covers",
        satisBirimi: "takim",
        fiyat: 1_990_00,
        listeFiyati: 2_840_00,
        vergiKodu: "C",
        rev: 7,
      }),
      satir({ id: 5, ad: "Arşivdeki", kategoriYolu: "Bedroom > Bed Linen > Duvet Covers", arsivde: true }),
      satir({ id: 8, ad: "Kategorisiz" }),
      satir({ id: 9, ad: "Fiyatsız", fiyat: 0 }),
      satir({ id: 10, ad: "Bozuk kod", vergiKodu: "Z" }),
    ],
    KENYA,
  );
  assert.deepEqual(
    content.items.map((i) => i.id),
    ["r3", "r5", "r8", "r12"],
  );
  assert.deepEqual(atlanan, [
    { id: 9, neden: "fiyat_sifir" },
    { id: 10, neden: "vergi_kodu" },
  ]);
  const dcs = perakendeKategoriAnahtari("Bedroom > Bed Linen > Duvet Covers");
  assert.deepEqual(content.items[0], {
    id: "r3",
    rev: 7,
    name: "Duvet Cover Set",
    category: dcs,
    kdv: 0,
    priceMinor: 1_990_00,
    priceMinorL: 0,
    onMenu: true,
    sort: 0,
    image: null,
    siteMenuId: null,
    updatedAt: "2026-12-14T09:00:00.000Z",
    barcode: "8680000000013",
    sku: "MC-DCS-BEJ-200",
    grup: "MC-DCS",
    nitelikler: [
      { name: "Colour", value: "Beige" },
      { name: "Size", value: "200x220" },
    ],
    birim: "takim",
    taxCode: "C",
    listPriceMinor: 2_840_00,
  });
  // Boş mağaza alanı anahtar olarak da yok; vergi kodu boşsa varsayılan B (%16)
  const kategorisiz = content.items.find((i) => i.id === "r8")!;
  assert.deepEqual(Object.keys(kategorisiz), ["id", "rev", "name", "category", "kdv", "priceMinor", "priceMinorL", "onMenu", "sort", "image", "siteMenuId", "updatedAt", "birim", "taxCode"]);
  assert.deepEqual([kategorisiz.kdv, kategorisiz.taxCode, kategorisiz.category], [16, "B", KATEGORISIZ_ANAHTAR]);
  // Arşivdeki ve satış dışı ürün onMenu false ile iner; ad kırpılır
  assert.equal(content.items.find((i) => i.id === "r5")!.onMenu, false);
  const havlu = content.items.find((i) => i.id === "r12")!;
  assert.deepEqual([havlu.name, havlu.onMenu, havlu.rev], ["Bath Towel", false, 4]);
  // Kategoriler: yol sırasıyla, kategorisiz en sonda; yalnız gönderilen kalemlerinkiler
  assert.deepEqual(content.categories, [
    { key: perakendeKategoriAnahtari("Bathroom > Towels"), name: "Bathroom > Towels", sort: 1 },
    { key: dcs, name: "Bedroom > Bed Linen > Duvet Covers", sort: 2 },
    { key: KATEGORISIZ_ANAHTAR, name: "Other", sort: 9999 },
  ]);
  // Maliyet, KRA ve kâr hiçbir yerde
  const metin = JSON.stringify(content);
  assert.doesNotMatch(metin, /maliyet|cost|alis|mense|ambalaj|miktar|siniflandirma|kra/i);
  // Her kategori kullanılıyor, her kalemin kategorisi listede
  for (const i of content.items) assert.ok(content.categories.some((c) => c.key === i.category), i.id);
});

test("eşleme: Türkiye mağazası oran seçmemişken KDV tahmin edilmez (kdv_yok); fiyatsız ürünün nedeni önce; kalem adı 120 harfte kesilir", () => {
  const { content, atlanan } = perakendeMenuIcerigi(
    [satir({ id: 1, ad: "Nevresim", kategoriYolu: "Ev" }), satir({ id: 2, ad: "Havlu", vergiKodu: "B" }), satir({ id: 3, fiyat: 0 })],
    TURKIYE,
  );
  assert.deepEqual(content, { categories: [], items: [] }, "oran uydurulmaz: kasaya ürün de kategori de gitmez");
  assert.deepEqual(atlanan, [
    { id: 1, neden: "kdv_yok" },
    { id: 2, neden: "vergi_kodu" },
    { id: 3, neden: "fiyat_sifir" },
  ]);
  // Kalem adı kasanın sınırında kesilir (Kenya'da)
  const [i] = perakendeMenuIcerigi([satir({ id: 1, ad: "A".repeat(200), kategoriYolu: "Home" })], KENYA).content.items;
  assert.deepEqual([i.kdv, i.taxCode, i.name.length], [16, "B", 120]);
  // Boş katalog: boş içerik
  assert.deepEqual(perakendeMenuIcerigi([], TURKIYE).content, { categories: [], items: [] });
});

test("eşleme: Türkiye mağazası %20 seçince kodsuz ürün %20, ürünün oranı önce; kalemde taxCode yok, Kenya kalemi değişmedi", () => {
  const satirlar = [
    satir({ id: 1, ad: "Nevresim", kategoriYolu: "Ev" }),
    satir({ id: 2, ad: "Ekmek tabağı", vergiKodu: "10", kategoriYolu: "Ev" }),
    satir({ id: 3, ad: "Kitap ayracı", vergiKodu: "0" }),
    satir({ id: 4, ad: "Havlu", vergiKodu: "B" }),
    satir({ id: 5, ad: "Peçete", vergiKodu: "1" }),
  ];
  const { content, atlanan } = perakendeMenuIcerigi(satirlar, { ...TURKIYE, vergiVarsayilani: "20" });
  assert.deepEqual(
    content.items.map((i) => [i.id, i.kdv]),
    [
      ["r1", 20],
      ["r2", 10],
      ["r3", 0],
      ["r5", 1],
    ],
  );
  for (const i of content.items) assert.ok(!("taxCode" in i), `${i.id}: Türkiye kaleminde taxCode yok`);
  assert.deepEqual(atlanan, [{ id: 4, neden: "vergi_kodu" }], "Kenya'nın harfi Türkiye'de gitmez");
  // Seçim yokken aynı katalog: yalnız kendi oranı olanlar
  const secimsiz = perakendeMenuIcerigi(satirlar, TURKIYE);
  assert.deepEqual(
    secimsiz.content.items.map((i) => [i.id, i.kdv]),
    [
      ["r2", 10],
      ["r3", 0],
      ["r5", 1],
    ],
  );
  assert.deepEqual(secimsiz.atlanan, [
    { id: 1, neden: "kdv_yok" },
    { id: 4, neden: "vergi_kodu" },
  ]);
  // Bozuk kayıtlı varsayılan yok sayılır
  assert.deepEqual(perakendeMenuIcerigi(satirlar, { ...TURKIYE, vergiVarsayilani: "18" }), secimsiz);
  // Kenya: varsayılan verilmeyince ve B verilince bayt bayt aynı; C seçilince kodsuz ürün C
  const ke = [satir({ id: 1, kategoriYolu: "Home" }), satir({ id: 2, vergiKodu: "A" })];
  const keBugun = JSON.stringify(perakendeMenuIcerigi(ke, KENYA));
  assert.equal(JSON.stringify(perakendeMenuIcerigi(ke, { ...KENYA, vergiVarsayilani: "B" })), keBugun);
  assert.equal(JSON.stringify(perakendeMenuIcerigi(ke, { ...KENYA, vergiVarsayilani: null })), keBugun);
  const keC = perakendeMenuIcerigi(ke, { ...KENYA, vergiVarsayilani: "C" }).content.items;
  assert.deepEqual(
    keC.map((i) => [i.id, i.kdv, i.taxCode]),
    [
      ["r1", 0, "C"],
      ["r2", 0, "A"],
    ],
  );
  // Kalemin anahtar sırası bugünkü gibi (taxCode birimden sonra, liste fiyatından önce); Türkiye kaleminde yalnız taxCode eksik
  const ortak = ["id", "rev", "name", "category", "kdv", "priceMinor", "priceMinorL", "onMenu", "sort", "image", "siteMenuId", "updatedAt", "birim"];
  const [k1] = perakendeMenuIcerigi([satir({ id: 1, listeFiyati: 1_200_00 })], KENYA).content.items;
  assert.deepEqual(Object.keys(k1), [...ortak, "taxCode", "listPriceMinor"]);
  const [t1] = perakendeMenuIcerigi([satir({ id: 1, listeFiyati: 1_200_00 })], { ...TURKIYE, vergiVarsayilani: "20" }).content.items;
  assert.deepEqual(Object.keys(t1), [...ortak, "listPriceMinor"]);
});

test("sorgu: after rakam ya da r<n>; kafe biçimi aynı; bozuk biçimler 400", () => {
  const q = (s: string) => parsePosMenuQuery(new URL(`https://ladmin.ornek.invalid/api/panel/pos/menu${s}`));
  assert.deepEqual(q("?after=184"), { ok: true, after: 184, uygulanan: null, kip: null });
  assert.deepEqual(q("?after=r184"), { ok: true, after: "r184", uygulanan: null, kip: null });
  assert.deepEqual(q("?after=r2147483647"), { ok: true, after: "r2147483647", uygulanan: null, kip: null });
  for (const bad of ["r", "r0", "r007", "R184", "rr1", "r-3", "r1.5", "r2147483648", "x184", "184r", "pc-1", "r 1"]) {
    assert.deepEqual(q(`?after=${encodeURIComponent(bad)}`), { ok: false, field: "after" }, bad);
  }
  assert.equal(perakendeKalemKimligi(184), "r184");
  assert.deepEqual([kalemNumarasi("r184"), kalemNumarasi("184")], [184, 184]);
});

test("sayfalama: r kimlikleri sayı sırasıyla; nextAfter rakam (kurulu kasa yalnız rakamı izler); after r<n> ve rakam aynı", () => {
  const items = [2, 9, 10, 100, 1000].map((id) => ({ id: `r${id}` }) as PosMenuItem);
  const ilk = posMenuPage(items, null, 2);
  assert.deepEqual([ilk.items.map((i) => i.id), ilk.complete, ilk.nextAfter], [["r2", "r9"], false, "9"]);
  const orta = posMenuPage(items, 9, 2);
  assert.deepEqual([orta.items.map((i) => i.id), orta.complete, orta.nextAfter], [["r10", "r100"], false, "100"]);
  assert.deepEqual(posMenuPage(items, "r9", 2), orta, "r biçimi de aynı yerden sürdürür");
  const son = posMenuPage(items, 100, 2);
  assert.deepEqual([son.items.map((i) => i.id), son.complete, son.nextAfter], [["r1000"], true, null]);
  // Kafe kalemi bugünkü gibi: nextAfter kimliğin kendisi
  const kafe = posMenuPage([{ id: "3" }, { id: "5" }, { id: "8" }] as PosMenuItem[], null, 2);
  assert.deepEqual([kafe.nextAfter, kafe.complete], ["5", false]);
  // 3.500 ürünlü mağaza iki sayfada eksiksiz
  const buyuk = Array.from({ length: 3500 }, (_, k) => ({ id: `r${k + 1}` }) as PosMenuItem);
  const s1 = posMenuPage(buyuk, null);
  const s2 = posMenuPage(buyuk, Number(s1.nextAfter));
  assert.deepEqual([s1.items.length, s1.complete, s1.nextAfter, s2.items.length, s2.complete], [2000, false, "2000", 1500, true]);
  assert.equal(new Set([...s1.items, ...s2.items].map((i) => i.id)).size, 3500);
});

test("az kalan eşiği kalemde: ürününki (0 da), yoksa mağazanın seçtiği; ikisi de yoksa alan yok; başka hiçbir alan değişmez", () => {
  const satirlar = [satir({ id: 1 }), satir({ id: 2, azEsigi: null }), satir({ id: 3, azEsigi: 0 }), satir({ id: 4, azEsigi: 12 })];
  const kur = (azVarsayilan?: number | null) => perakendeMenuIcerigi(satirlar, { country: "KE", locale: "en", ...(azVarsayilan === undefined ? {} : { azVarsayilan }) }).content.items;
  assert.deepEqual(kur().map((i) => ("azEsigi" in i ? i.azEsigi : "yok")), ["yok", "yok", 0, 12]);
  assert.deepEqual(kur(null), kur());
  assert.deepEqual(kur(7).map((i) => i.azEsigi), [7, 7, 0, 12]);
  const esiksiz = (l: PosMenuItem[]) => l.map((i) => ({ ...i, azEsigi: undefined }));
  assert.deepEqual(esiksiz(kur(7)), esiksiz(kur()));
});

test("son bilinen yer kalemde: metin geldiği gibi, bilinmiyorsa alan yok; başka hiçbir alan değişmez", () => {
  const kur = (raf?: string | null) => perakendeMenuIcerigi([satir({ id: 1, ...(raf === undefined ? {} : { raf }) })], { country: "KE", locale: "en" }).content.items[0];
  for (const yok of [undefined, null, ""]) assert.equal("raf" in kur(yok), false, String(yok));
  assert.deepEqual(kur("Raf 3 · Arka depo: R1, R4"), { ...kur(), raf: "Raf 3 · Arka depo: R1, R4" });
});

test("kaynak: katalog ve içe aktarmanın her yazım yolu menü işaretini aynı işlemde oynatır; okuma maliyeti seçmez", () => {
  const katalog = read("src/server/perakende/katalog.ts");
  const parca = (bas: string, son: string) => katalog.slice(katalog.indexOf(bas), katalog.indexOf(son));
  // Oluşturma, düzenleme (yalnız yazımda), arşiv ve geri alma (yalnız durum değişince), toplu işlem (yalnız yazımda)
  const olustur = parca("export async function urunOlustur", "function uyarilar(");
  assert.ok(olustur.indexOf("tx.insert(s.perakendeUrunler)") < olustur.indexOf("await touchBranchMenu(tx, [sube.id]);"), "oluşturma");
  const guncelle = parca("export async function urunGuncelle", "export async function urunArsivle");
  const degismedi = guncelle.indexOf("if (!Object.keys(degisen).length) return { satir: eski, yazildi: false, eslesme: null };");
  assert.ok(degismedi > 0 && degismedi < guncelle.indexOf("await touchBranchMenu(tx, [sube.id]);"), "düzenleme: değişiklik yoksa işaret yok");
  assert.match(guncelle, /await touchBranchMenu\(tx, \[sube\.id\]\);\s*const eslesme = [^\n]+\n\s*return \{ satir: r, yazildi: true, eslesme \};/);
  const arsiv = parca("export async function urunArsivle", "export async function katalogSatiriVar");
  assert.ok(arsiv.indexOf("if (!!eski.arsivlendiAt === arsiv) return eski;") < arsiv.indexOf("await touchBranchMenu(tx, [sube.id]);"), "arşiv: zaten öyleyse işaret yok");
  const toplu = katalog.slice(katalog.indexOf("export async function topluUygula"));
  assert.ok(toplu.indexOf("if (!yazilacak.length) return") < toplu.indexOf("await touchBranchMenu(tx, [sube.id], simdi);"), "toplu: yazım yoksa işaret yok");
  // Mağazanın KDV seçimi (sahibin kararı, 14 Aralık 2026): yalnız değer değişince, ayarla aynı işlemde
  const kdv = parca("export async function magazaKdvYaz", "export function magazaKdvGorunumu");
  assert.ok(kdv.indexOf("if (once === yeni) return { degisti: false, varsayilan: yeni };") < kdv.indexOf("await putBranchSetting(tx, STORE_VAT_GROUP, b.id"), "KDV: aynı seçim yazılmaz");
  assert.ok(kdv.indexOf("await putBranchSetting(tx, STORE_VAT_GROUP, b.id") < kdv.indexOf("await touchBranchMenu(tx, [b.id]);"), "KDV: ayarla aynı işlemde");
  assert.match(kdv, /return db\.transaction\(async \(tx\) => \{/);
  assert.equal([...katalog.matchAll(/await touchBranchMenu\(/g)].length, 5);
  const ice = read("src/server/perakende/ice-aktarma.ts");
  const uygula = ice.slice(ice.indexOf("export async function iceAktarmaUygula"), ice.indexOf("async function planiYaz"));
  assert.ok(uygula.indexOf("await planiYaz(") < uygula.indexOf("await touchBranchMenu(tx, [guncel.id], at);"), "içe aktarma uygulaması");
  const geri = ice.slice(ice.indexOf("export async function iceAktarmaGeriAl("), ice.indexOf("// ---------------------------------------------------------------- Okumalar"));
  // Yazımı olmayan geri almada oynamaz; az kalan eşiği de kalemde gittiğinden yalnız eşik dönse de oynar
  assert.match(geri, /if \(yazilan\.length\) await touchBranchMenu\(tx, \[guncel\.id\], at\);/, "geri alma: yazım varsa");
  assert.equal([...ice.matchAll(/await touchBranchMenu\(/g)].length, 2);
  // Perakende ürün tablosuna başka yazan dosya yok (yeni yazım yolu işareti de oynatmalı)
  const yazanlar = kaynaklar("src").filter((f) => {
    const k = read(f);
    return /\.(insert|update|delete)\((s\.perakendeUrunler|U)\)/.test(k) || /\b(insert into|update|delete from)\s+"?perakende_urunler\b/i.test(k);
  });
  assert.deepEqual(yazanlar.sort(), ["src/server/perakende/ice-aktarma.ts", "src/server/perakende/katalog.ts", "src/server/perakende/stok-kodu-duzeltme.ts"]);
  // Stok kodunun noktasını temizleyen komut (docs/PERAKENDE-KATALOG.md §10.17): kod ve işaret aynı işlemde; yazım yoksa işaret yok
  const nokta = read("src/server/perakende/stok-kodu-duzeltme.ts");
  const kodlar = nokta.slice(nokta.indexOf("async function kodlariYaz("));
  assert.ok(kodlar.indexOf("update perakende_urunler p") > 0 && kodlar.indexOf("update perakende_urunler p") < kodlar.indexOf("await touchBranchMenu(tx, [subeId], at);"), "kod temizliği");
  assert.equal([...nokta.matchAll(/await touchBranchMenu\(/g)].length, 1);
  assert.match(nokta, /if \(!plan\.duzeltilecek\.length\) throw new UserError\(DUZELTME_YOK\);\s*await kodlariYaz\(/);
  assert.match(nokta, /if \(yazilacak\.length\) await kodlariYaz\(/);
  // Okuma: alış maliyeti ve KRA alanları seçilmez
  const okuma = read("src/server/perakende/kasa-menu.ts");
  assert.doesNotMatch(okuma, /alisMaliyeti|menseUlke|ambalajBirimi|miktarBirimi|siniflandirmaKodu|\.select\(\)/);
  assert.doesNotMatch(read("src/lib/perakende/kasa-menu.ts"), /alisMaliyeti|server-only|@\/server\/|drizzle-orm/);
  // Çekirdek: mağaza dalı yalnız iş türü perakende olan şubede; kafe dalı bugünkü okuma
  const core = read("src/server/asilpos/menu.ts");
  const load = core.slice(core.indexOf("export async function loadPosMenuContent"), core.indexOf("export function posMenuDigest"));
  assert.match(load, /if \(sube && isTuruOf\(sube\.businessType\) === "perakende"\) return \{ content: await perakendeKasaMenusu\(db, /);
  assert.ok(load.indexOf("perakendeKasaMenusu(") < load.indexOf("loadBranchMenu("), "mağaza dalı kafe okumasından önce döner");
  // r biçimli after mağaza olmayan şubede 400; şube ve hız denetiminden önce (hız hakkı tüketilmez, içerik okunmaz)
  const serve = core.slice(core.indexOf("export async function servePosMenu"), core.indexOf("export async function noteMenuRaporu"));
  const rDenetimi = 'if (typeof q.after === "string" && !(await magazaSubesiMi(deps.db ?? getDb(), branchId))) return fail(400, { error: "invalid", field: "after" });';
  assert.ok(serve.includes(rDenetimi), "r biçimli after denetimi");
  for (const sonra of ["wrongBranchBody(", ".hit(branchId", "readMenuDurumu(", "loadPosMenuContent)("]) {
    assert.ok(serve.indexOf(rDenetimi) < serve.indexOf(sonra), `r biçimli after denetimi ${sonra}'dan önce`);
  }
  assert.ok(serve.indexOf("parsePosMenuQuery(") < serve.indexOf(rDenetimi));
});
