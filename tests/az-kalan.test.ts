// Az kalan eşiği, saf (docs/MAGAZA-STOK.md › Az kalan eşiği; src/lib/perakende/az-kalan.ts):
// - tek kural: boş eşik mağazanın varsayılanı, 0 hiç az kalan değil, eşikten küçük ya da eşit az kalan; sıfır ve eksi stok değil;
// - Stok özetinin sayacı, süzgeci, satırı ve indirilen listesi aynı kuraldan; katalogda olmayan ürün varsayılanı kullanır;
// - şemalar, mağazanın ayarı, toplu işlem, içe aktarma sütunu ve iki dilde metinler;
// - kaynak: menü ucunun ortak yolu eşiği bilmez, eşiği karşılaştıran ikinci bir kural yok.
// Çalıştırma: npx tsx --test tests/az-kalan.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { KNOWLEDGE } from "../src/lib/assistant/knowledge-data";
import { STORE_LOW_STOCK_GROUP } from "../src/lib/branch-settings/groups";
import { AZ_ESIGI_HATASI, AZ_VARSAYILAN_HATASI, azEsigiOku, azKalan, gecerliAzEsigi, magazaAzEsigiGecerli, STOK_AZ_ESIGI } from "../src/lib/perakende/az-kalan";
import { basliklariTani, satirOku } from "../src/lib/perakende/ice-aktarma";
import type { HamHucre } from "../src/lib/perakende/ice-aktarma-dosya";
import { geriAlmaPlani, planKur, planOzu, type KatalogSatiri } from "../src/lib/perakende/ice-aktarma-plan";
import { urunDuzenlemeSemasi, urunOlusturmaSemasi } from "../src/lib/perakende/katalog";
import { stokOzetiHesapla, type StokKatalogSatiri } from "../src/lib/perakende/stok-ozeti";
import { stokOzetiMetinleri } from "../src/lib/perakende/stok-ozeti-metin";
import { stokOzetiSuz } from "../src/lib/perakende/stok-ozeti-suz";
import { topluIslemSemasi, topluOzetMetni, topluSonucu, type TopluIslem, type TopluUrun } from "../src/lib/perakende/urun-ekrani";
import { hataMetni, urunMetinleri } from "../src/lib/perakende/urun-metin";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const KE = { country: "KE", currency: "KES" };
const TURKCE = /[çğışöüÇĞİŞÖÜ]/;

test("kural: boş eşik varsayılan; 0 hiç az kalan değil; küçük ve eşit az kalan, üstü değil; sıfır ve eksi stok değil", () => {
  assert.deepEqual([gecerliAzEsigi(null), gecerliAzEsigi(undefined), gecerliAzEsigi(null, 10), gecerliAzEsigi(0, 10), gecerliAzEsigi(5, 10)], [STOK_AZ_ESIGI, 3, 10, 0, 5]);
  const tablo: [number, number | null, boolean][] = [
    [1, 0, false],
    [0.5, 0, false],
    [1, 1, true],
    [0.5, 1, true],
    [2, 1, false],
    [5, 5, true],
    [5.001, 5, false],
    [6, 5, false],
    [9_999, 9_999, true],
    [3, null, true],
    [4, null, false],
    [0, 5, false],
    [0, null, false],
    [-1, 5, false],
    [-1, 0, false],
  ];
  for (const [miktar, esik, beklenen] of tablo) assert.equal(azKalan(miktar, gecerliAzEsigi(esik)), beklenen, `${miktar} adet, eşik ${esik}`);
});

test("kutu ve sınırlar: boş null, yalnız rakam; ürün 0 ile 9999, mağaza 1 ile 999", () => {
  assert.deepEqual([azEsigiOku(""), azEsigiOku("  "), azEsigiOku("0"), azEsigiOku(" 12 "), azEsigiOku("007")], [null, null, 0, 12, 7]);
  for (const x of ["-1", "3,5", "3.5", "3 adet", "abc", "1e3"]) assert.ok(Number.isNaN(azEsigiOku(x)), x);
  for (const v of [null, 0, 1, 9_999]) assert.equal(urunDuzenlemeSemasi.safeParse({ azEsigi: v }).success, true, String(v));
  for (const v of [-1, 10_000, 1.5, "5", Number.NaN]) {
    const r = urunDuzenlemeSemasi.safeParse({ azEsigi: v });
    assert.equal(r.success, false, String(v));
    if (v !== "5") assert.equal(r.error!.issues[0].message, AZ_ESIGI_HATASI, String(v));
  }
  assert.equal(urunOlusturmaSemasi.parse({ ad: "Bath Towel", fiyat: 100_00 }).azEsigi ?? null, null, "yazılmayan eşik boş kalır");
  assert.equal(urunOlusturmaSemasi.parse({ ad: "Bath Towel", fiyat: 100_00, azEsigi: 0 }).azEsigi, 0);
  assert.deepEqual([0, 1, 999, 1_000, 2.5, "3", null].map(magazaAzEsigiGecerli), [false, true, true, false, false, false, false]);
});

test("mağazanın ayarı: yalnız geçerli sayı okunur, bozuk ya da boş değer varsayılana döner; aynı seçeneği yok", () => {
  const oku = (v: Record<string, unknown>) => STORE_LOW_STOCK_GROUP.read(v, {}).varsayilan;
  assert.deepEqual([oku({ varsayilan: 10 }), oku({}), oku({ varsayilan: 0 }), oku({ varsayilan: "10" }), oku({ varsayilan: 1_000 })], [10, null, null, null, null]);
  assert.equal(STORE_LOW_STOCK_GROUP.linkable, false);
});

const urun = (id: number, ad: string, azEsigi?: number | null): StokKatalogSatiri => ({ id, ad, sku: null, barkod: null, nitelikler: [], satisBirimi: "adet", arsiv: false, azEsigi });

test("Stok özeti: sayaç ve süzgeç ürüne geçen eşikle; bilinmeyen ürün varsayılanla, arşivdeki bugünkü gibi; satır eşiği taşır", () => {
  const katalog = [urun(1, "A"), urun(2, "B", 10), urun(3, "C", 0), urun(4, "D", 1), urun(5, "E", null), { ...urun(6, "F"), arsiv: true }];
  const bakiye: [number, number][] = [[1, 3], [2, 10], [3, 1], [4, 2], [5, 5], [6, 2], [99, 3], [98, 5]];
  const bak = (azEsigi?: number) => {
    const h = stokOzetiHesapla(bakiye, katalog, azEsigi === undefined ? {} : { azEsigi });
    const az = stokOzetiSuz(h.satirlar, { suzgec: "az" }).map((x) => x.id).sort((a, b) => a - b);
    assert.equal(h.sayaclar.az, az.length, "sayaç süzgecin sayısı");
    return { az, h };
  };
  assert.deepEqual(bak().az, [1, 2, 6, 99], "panelin varsayılanı 3");
  assert.deepEqual(bak(5).az, [1, 2, 5, 6, 98, 99], "mağazanın varsayılanı 5: kendi eşiği yazılmışlar değişmez");
  assert.deepEqual(bak(1).az, [2]);
  assert.deepEqual(new Map(bak(5).h.satirlar.map((x) => [x.id, x.azEsigi])), new Map(bak(5).h.satirlar.map((x) => [x.id, ({ 2: 10, 3: 0, 4: 1 } as Record<number, number>)[x.id] ?? 5])));
  assert.equal(bak(5).h.satirlar.find((x) => x.id === 2)!.durum, "kalan", "satırın durumu değişmez");
});

test("toplu işlem: eşik ver, boşalt; aynı olan değişmeyen sayılır; fiyat ve kodlara dokunmaz, özet satırı sayıyla", () => {
  const islem = (g: unknown): TopluIslem => topluIslemSemasi.parse(g);
  for (const g of [{ tur: "az_esigi", esik: -1 }, { tur: "az_esigi", esik: 10_000 }, { tur: "az_esigi", esik: 1.5 }, { tur: "az_esigi" }, { tur: "az_esigi", esik: "3" }]) assert.equal(topluIslemSemasi.safeParse(g).success, false, JSON.stringify(g));
  // Satış kuralına uymayan eski ürün (liste fiyatı satıştan küçük) eşik almaktan geri kalmaz
  const u: TopluUrun = { fiyat: 100_00, listeFiyati: 50_00, vergiKodu: null, siniflandirmaKodu: null, arsivde: false, azEsigi: 5 };
  const deger = { fiyat: 100_00, listeFiyati: 50_00, vergiKodu: null, siniflandirmaKodu: null };
  assert.deepEqual(topluSonucu(u, islem({ tur: "az_esigi", esik: 10 }), KE), { degisir: true, yeni: { ...deger, azEsigi: 10 } });
  assert.deepEqual(topluSonucu(u, islem({ tur: "az_esigi", esik: null }), KE), { degisir: true, yeni: { ...deger, azEsigi: null } });
  assert.deepEqual(topluSonucu(u, islem({ tur: "az_esigi", esik: 5 }), KE), { degisir: false, neden: "degismeyen" });
  assert.deepEqual(topluSonucu({ ...u, arsivde: true }, islem({ tur: "az_esigi", esik: 9 }), KE), { degisir: false, neden: "arsiv" });
  const tl = (v: number) => String(v);
  assert.equal(topluOzetMetni(islem({ tur: "az_esigi", esik: 10 }), 120, tl, "KE"), "Toplu az kalan eşiği: 120 ürün, 10");
  assert.equal(topluOzetMetni(islem({ tur: "az_esigi", esik: 0 }), 1, tl, "KE"), "Toplu az kalan eşiği: 1 ürün, 0");
  assert.equal(topluOzetMetni(islem({ tur: "az_esigi", esik: null }), 2, tl, "TR"), "Toplu az kalan eşiği: 2 ürün, mağazanın varsayılanı");
});

// ---------------------------------------------------------------- İçe aktarma sütunu

const satir = (o: Partial<KatalogSatiri> & { id: number }): KatalogSatiri => ({
  ad: `Product ${o.id}`,
  sku: `S-${o.id}`,
  barkod: null,
  kategoriYolu: null,
  grupKodu: null,
  nitelikler: [],
  fiyat: 100_00,
  listeFiyati: null,
  alisMaliyeti: null,
  satisBirimi: "adet",
  vergiKodu: null,
  menseUlke: null,
  ambalajBirimi: null,
  miktarBirimi: null,
  siniflandirmaKodu: null,
  aktif: true,
  azEsigi: null,
  rev: 1,
  arsivlendiAt: null,
  ...o,
});
const planla = (baslik: string, satirlar: HamHucre[][], katalog: KatalogSatiri[]) => {
  const t = basliklariTani(["SKU", baslik], { ...KE, maliyet: false });
  assert.deepEqual(t.hatalar, []);
  assert.equal(t.sutunlar[1]?.alan, "azEsigi", baslik);
  return planKur({ satirlar: satirlar.map((r, i) => satirOku([i + 2, r], t.sutunlar, KE)), katalog, geriArsivlenen: new Set(), sube: KE, maliyet: false });
};

test("içe aktarma sütunu: iki dilde başlık; dolu yazar, boş dokunmaz, - mağazanın eşiğine bırakır; yanlış metin ve büyük sayı satır hatası", () => {
  for (const b of ["Low-stock threshold", "low-stock threshold", "Az kalan eşiği", "AZ KALAN EŞİĞİ"]) assert.equal(planla(b, [["S-1", "8"]], [satir({ id: 1 })]).islemler.length, 1, b);
  const katalog = [satir({ id: 1 }), satir({ id: 2, azEsigi: 4 }), satir({ id: 3, azEsigi: 4 }), satir({ id: 4 }), satir({ id: 5 }), satir({ id: 6, azEsigi: 7 }), satir({ id: 7 }), satir({ id: 8 })];
  const p = planla("Low-stock threshold", [["S-1", "10"], ["S-2", ""], ["S-3", "-"], ["S-4", "few"], ["S-5", "10000"], ["S-6", "7"], ["S-7", "0"], ["S-8", "2.5"]], katalog);
  assert.deepEqual(
    p.islemler.map((i) => [i.satir, i.tur, i.tur === "ekle" ? null : i.once, i.sonra]),
    [
      [2, "guncelle", { azEsigi: null }, { azEsigi: 10 }],
      [4, "guncelle", { azEsigi: 4 }, { azEsigi: null }],
      [8, "guncelle", { azEsigi: null }, { azEsigi: 0 }],
    ],
  );
  const hatali = p.sorunlar.filter((x) => [5, 6, 9].includes(x.satir ?? 0));
  assert.deepEqual(hatali.map((x) => [x.satir, x.kod]), [[5, "sema"], [6, "sema"], [9, "sema"]]);
  assert.ok(hatali.every((x) => JSON.stringify(x).includes(AZ_ESIGI_HATASI)), "neden satırda yazar");
});

test("içe aktarma: önizleme özeti eski eşiği de taşır; eşik sonradan değiştiyse geri alma atlar", () => {
  const p1 = planla("Low-stock threshold", [["S-1", "10"]], [satir({ id: 1 })]);
  const p2 = planla("Low-stock threshold", [["S-1", "10"]], [satir({ id: 1, azEsigi: 5 })]);
  assert.notEqual(planOzu(p1), planOzu(p2), "rev aynı, eski eşik başka");
  assert.equal(planOzu(p1), planOzu(planla("Az kalan eşiği", [["S-1", "10"]], [satir({ id: 1 })])));
  const kayit = { urunId: 1, satirNo: 2, islem: "guncellendi" as const, once: { azEsigi: null }, sonra: { azEsigi: 10 }, revSonra: 1 };
  const karar = (azEsigi: number | null) => geriAlmaPlani([kayit], [satir({ id: 1, azEsigi })], [], new Set()).adimlar.map((a) => [a.karar, a.once]);
  assert.deepEqual(karar(10), [["geri_alindi", { azEsigi: null }]]);
  assert.deepEqual(karar(12), [["atlandi_degisti", null]]);
});

// ---------------------------------------------------------------- Metinler ve kaynak

test("metin: iki dilde alan, toplu işlem, kutu ve ret cümleleri; İngilizcede Türkçe harf yok", () => {
  const tr = urunMetinleri("tr");
  const en = urunMetinleri("en");
  assert.deepEqual([tr.azEsigi, en.azEsigi], ["Az kalan eşiği", "Low-stock threshold"]);
  assert.deepEqual([tr.topluTur.az_esigi, en.topluTur.az_esigi], ["Az kalan eşiği ver", "Set the low-stock threshold"]);
  for (const x of [en.azEsigi, en.azEsigiIpucu("3"), en.azEsigiTopluIpucu("3"), en.topluTur.az_esigi, hataMetni(AZ_ESIGI_HATASI, "en"), hataMetni(AZ_VARSAYILAN_HATASI, "en")]) assert.doesNotMatch(x, TURKCE, x);
  assert.match(hataMetni(AZ_ESIGI_HATASI, "en"), /0 to 9999/);
  assert.match(hataMetni(AZ_VARSAYILAN_HATASI, "en"), /1 to 999/);
  assert.deepEqual([stokOzetiMetinleri("tr").satirEsigi(10), stokOzetiMetinleri("en").satirEsigi(10)], ["Az kalan eşiği: 10", "Low-stock threshold: 10"]);
  assert.deepEqual([stokOzetiMetinleri("tr").satirEsigi(0), stokOzetiMetinleri("en").satirEsigi(0)], ["Az kalan sayılmaz", "Never counted as low"]);
});

test("asistanın bilgi tabanı mağazanın eşiğini anlatmaz: kafenin stok sorularının yanıtı değişmez", () => {
  assert.deepEqual(KNOWLEDGE.filter((b) => /az kalan eşiği|low-stock threshold/i.test(`${b.title} ${b.text}`)).map((b) => `${b.doc} › ${b.title}`), []);
});

function kaynaklar(dir: string): string[] {
  return readdirSync(join(__dirname, "..", dir)).flatMap((f) => {
    const p = `${dir}/${f}`;
    return statSync(join(__dirname, "..", p)).isDirectory() ? kaynaklar(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}

test("kaynak: menü ucunun ortak yolu (kafe) eşiği bilmez; az kalanı yalnız tek kural karşılaştırır", () => {
  // Eşik kasaya yalnız mağaza kaleminde gider (kasa-menu.ts); kafenin okuması onu ne sorar ne yazar
  for (const f of ["src/server/asilpos/menu.ts", "src/server/menu/sale-items.ts"]) assert.doesNotMatch(read(f), /azEsigi|az_esigi|az-kalan/, f);
  const kullanan = kaynaklar("src").filter((f) => /\bazKalan\(/.test(read(f)) && f !== "src/lib/perakende/az-kalan.ts");
  assert.deepEqual(kullanan.sort(), ["src/lib/perakende/stok-ozeti-suz.ts", "src/lib/perakende/stok-ozeti.ts"]);
  for (const f of kaynaklar("src")) assert.doesNotMatch(read(f), /(<=?|>=?)\s*(\w+\.)?(azEsigi|STOK_AZ_ESIGI)\b/, `${f}: ikinci kural`);
});
