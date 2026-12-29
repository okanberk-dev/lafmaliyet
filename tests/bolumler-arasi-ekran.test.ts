// Bölümler arası taşıma ekranının davranışı (src/components/magaza/bolumler-arasi.tsx; docs/MAGAZA-STOK.md › Bölümler arası taşıma),
// kanca sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucu eylemleri bir stok benzetimi.
// - taşınınca biten kategorinin süzgeci kalkar, kalan ürünler listelenir;
// - eksi Bölümsüz'ün düzeltmesi: eksik adet sunucudan okunur; iki bölümden parça parça düzelir, bitince hiçbir ürün kendiliğinden
//   seçilmez; yanıtı gelmeyen düzeltme yeniden denenince ve eski bağlantı yeniden açılınca ikinci kez sorulmaz;
// - düzeltme, kapattığı eksik adedi sunucuya bildirir: başkası düzelttiyse reddedilir, seçim kalan eksiğe iner;
// - geri alma aynı listeyi ters yönde gönderir, yalnız düzeltmede yok; arşivdeki depoda Bölümsüz'den başlanmaz;
// - bağlantıyla her gelişte ekran baştan kurulur, tarayıcının geri düğmesiyle dönünce liste ve eksik adet yeniden okunur;
// - deponun bölüm sayfası: arşivdeki deponun Bölümsüz satırında "Taşı" yok.
// Sunucunun kuralları: tests/depo-bolumu-tasima-db.test.ts. Çalıştırma: npx tsx --test tests/bolumler-arasi-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import { AppRouterContext, LayoutRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createContext, createElement, type ComponentProps, type Context, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BolumTasimaGirdisi, TasimaAdresi } from "../src/lib/perakende/depo-bolumu";
import { bolumDuzeltmeAz, bolumDuzeltmeBitti } from "../src/lib/perakende/depo-bolumu";
import type { Bolumdekiler, UrununBolumleri } from "../src/server/perakende/depo-bolumu";

import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Ekran = typeof import("../src/components/magaza/bolumler-arasi").BolumlerArasi;
type Props = ComponentProps<Ekran>;
type Oge = ReactElement<Record<string, unknown>>;
let BolumlerArasi: Ekran;
let HerGeliste: typeof import("../src/components/panel/her-geliste").HerGeliste;
let DepoBolumleri: typeof import("../src/components/magaza/depo-bolumleri").DepoBolumleri;

// ---- Sunucunun benzetimi: ürün → yer (0 Bölümsüz) → adet
const ADLAR: Record<number, string> = { 1: "Shelf A1", 2: "Shelf A2" };
let stok: Record<number, Record<number, number>> = {};
let kategori: Record<number, string> = {};
let gonderilen: BolumTasimaGirdisi[] = [];
/** Sıradaki taşımanın yanıtı: yazılıp gelmez, yazılmadan gelmez */
let ag: "yazildi" | "yazilmadi" | null = null;
/** Listenin okunması başarısız */
let listeYok = false;
/** Kasa depo dağılımını gerçek özetiyle bildirdi mi */
let dagilim = true;
/** Okutma ve Ürün bul'a sorulan kodlar */
let okuyucu: (x: { kod: string }) => void = () => {};
let sorulan: string[] = [];
/** Eşanlamlılar için sunucuya sorulan metinler ve bulunan ürünler */
const aranan: string[] = [];
const esanlamli: number[] = [];
const cihaz = new Map<string, string>();

const urunOf = (id: number): UrununBolumleri => ({
  id,
  ad: `Product ${id}`,
  bolumler: [1, 2].filter((b) => (stok[id][b] ?? 0) > 0).map((b) => ({ id: b, ad: ADLAR[b], adet: stok[id][b] })),
  eksik: Math.max(0, -(stok[id][0] ?? 0)),
});
const listeOf = (yer: number | null): Bolumdekiler => ({
  urunler: Object.keys(stok)
    .map(Number)
    .filter((u) => (stok[u][yer ?? 0] ?? 0) > 0)
    .map((id) => ({ id, ad: `Product ${id}`, nitelikler: [], sku: null, barkod: null, kategoriYolu: kategori[id] ?? null, adet: stok[id][yer ?? 0] })),
  gizli: false,
  sayimda: false,
  sayim: null,
  bekleyen: 0,
  dagilim,
  an: "2026-12-27T09:00:00.000Z",
});
const tasi = async (_sube: string, g: BolumTasimaGirdisi) => {
  const durum = ag;
  ag = null;
  if (durum !== "yazilmadi" && !gonderilen.some((x) => x.islemId === g.islemId)) {
    const eksik = g.duzeltme ? urunOf(g.duzeltme.urunId).eksik! : 0;
    if (g.duzeltme && eksik < g.duzeltme.adet) return { ok: false, kesin: true, error: eksik ? bolumDuzeltmeAz(`Product ${g.duzeltme.urunId}`, eksik) : bolumDuzeltmeBitti(`Product ${g.duzeltme.urunId}`) };
    gonderilen.push(g);
    for (const { urunId, adet } of g.satirlar)
      for (const [yer, n] of [[g.kaynakBolumId, -adet], [g.hedefBolumId, adet]] as const) stok[urunId][yer ?? 0] = (stok[urunId][yer ?? 0] ?? 0) + n;
  }
  if (durum) throw new TypeError("Failed to fetch");
  return { ok: true, data: { urun: g.satirlar.length, adet: g.satirlar.reduce((t, x) => t + x.adet, 0), tekrar: false } };
};

const eskiDepolama = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/magaza-depo-bolumu.ts"), {
    magazaBolumdekiler: async (_s: string, _d: number, yer: number | null, urunId?: number) => listeYok ? Promise.reject(new TypeError("Failed to fetch")) : ({ ok: true, data: { ...listeOf(yer), ...(urunId === undefined ? {} : { urun: urunOf(urunId) }) } }),
    magazaBolumTasi: tasi,
    magazaTasimadaAra: async (_s: string, arama: string) => (aranan.push(arama), { ok: true, data: esanlamli }),
    magazaBolumTasimalari: async () => ({ ok: true, data: { tasimalar: [], gizli: false, sonraki: null } }),
    magazaBolumTasimasininUrunleri: async () => ({ ok: true, data: { urunler: [] } }),
  });
  sahte(src("server/actions/magaza-urun.ts"), { magazaUrunBul: async (_s: string, kod: string) => (sorulan.push(kod), { ok: true, kart: null }) });
  sahte(src("components/barkod/okutma-kutusu.tsx"), { OkutmaKutusu: () => null, OkunamayanKod: createContext(null) });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: { onOkut: (x: { kod: string }) => void }) => void (okuyucu = o.onOkut) });
  sahte(src("components/magaza/sayim-bitir.tsx"), { Uyari: () => null });
  ({ HerGeliste } = await import("../src/components/panel/her-geliste"));
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k: string) => cihaz.get(k) ?? null, setItem: (k: string, v: string) => void cihaz.set(k, v), removeItem: (k: string) => void cihaz.delete(k) },
  });
  ({ BolumlerArasi } = await import("../src/components/magaza/bolumler-arasi"));
  ({ DepoBolumleri } = await import("../src/components/magaza/depo-bolumleri"));
  // Ekran odaktaki öğeye bakar; react-dom yüklenirken belge görmesin diye içe aktarmalardan sonra
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: null, activeElement: null } });
});
after(() => {
  Reflect.deleteProperty(globalThis, "document");
  if (eskiDepolama) Object.defineProperty(globalThis, "localStorage", eskiDepolama);
  else Reflect.deleteProperty(globalThis, "localStorage");
});
beforeEach(() => {
  [stok, kategori, gonderilen, ag] = [{}, {}, [], null];
  listeYok = false;
  dagilim = true;
  sorulan = [];
  cihaz.clear();
});

const otur = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 1));
};
/** Sayfanın ilk çizimi: sunucu listeyi ve ürünü o anki stoktan okur */
const ac = async (adres: TasimaAdresi, arsiv = false) => {
  const bolumler = [1, 2].map((id) => ({ id, ad: ADLAR[id], arsiv: false }));
  const s = sahne<Props>(BolumlerArasi, {
    sube: "nairobi",
    kisiId: 1,
    dil: "en",
    yerel: "en-GB",
    okuyucu: false,
    depolar: [{ id: 1, ad: "Back room", arsiv: false, bolumler }, ...(arsiv ? [{ id: 3, ad: "Attic", arsiv: true, bolumler: [{ id: 1, ad: "Shelf A1", arsiv: false }] }] : [])],
    depo: 1,
    adres,
    ilk: adres.kaynak === undefined ? null : listeOf(adres.kaynak),
    urun: adres.urun === undefined ? null : urunOf(adres.urun),
  });
  await otur();
  return s;
};
const isaretli = (s: Sahne<Props>, ad: string): Oge[] => s.bul((e) => ad in e.props);
const metin = (s: Sahne<Props>, ad: string) => isaretli(s, ad).map((e) => yazi(e)).join("|");
const cagir = async (e: Oge | undefined, olay: string, ...arg: unknown[]) => {
  assert.ok(e, "öğe ekranda yok");
  assert.ok(!e.props.disabled, "öğe kapalı");
  (e.props[olay] as (...a: unknown[]) => void)(...arg);
  await otur();
};
const bas = (s: Sahne<Props>, ad: string, deger?: unknown) => cagir(isaretli(s, ad).find((e) => deger === undefined || e.props[ad] === deger), "onClick");
const yerSec = (s: Sahne<Props>, id: "nereden" | "nereye", yer: number | null | undefined) => cagir(s.tek((e) => e.props.id === id && "onSec" in e.props), "onSec", yer);
const suzgec = (s: Sahne<Props>, ad: string) => s.tek((e) => ad in e.props && "onSec" in e.props);
/** Süzgeçte seçim ("" hepsi) */
const sec = (s: Sahne<Props>, ad: string, deger: string) => cagir(suzgec(s, ad), "onSec", deger);
/** Listedeki ürünler ve seçili adetleri */
const secili = (s: Sahne<Props>) => Object.fromEntries(s.bul((e) => "onAdet" in e.props).map((e) => [(e.props.x as { id: number }).id, e.props.secili]));

test("biten kategorinin süzgeci kalkar: kutu Bütün kategoriler yazarken kalan ürünler listelenir; geri alma ters yönde", async () => {
  stok = { 1: { 0: 5 }, 2: { 0: 3 }, 3: { 0: 4 } };
  kategori = { 1: "Kitchen", 2: "Bath", 3: "Bath" };
  const s = await ac({ kaynak: null, hedef: 1 });
  await bas(s, "data-suz");
  await sec(s, "data-tasima-kategori", "Kitchen");
  assert.deepEqual(secili(s), { 1: 0 });
  await bas(s, "data-hepsini-sec");
  await bas(s, "data-tasi");
  assert.deepEqual([metin(s, "data-tasima-bilgisi"), metin(s, "data-tasima-ozeti")], ["5 moved", "No section → Shelf A1: 1 product, 5 pieces"]);
  assert.deepEqual(secili(s), { 2: 0, 3: 0 });
  assert.equal(suzgec(s, "data-tasima-kategori").props.deger, "");

  await bas(s, "data-tasimayi-geri-al");
  assert.deepEqual(stok[1], { 0: 5, 1: 0 });
  assert.equal(metin(s, "data-tasima-ozeti"), "Shelf A1 → No section: 1 product, 5 pieces");
  const [ilk, geri] = gonderilen;
  assert.notEqual(geri.islemId, ilk.islemId);
  assert.deepEqual({ ...geri, islemId: ilk.islemId }, { ...ilk, kaynakBolumId: 1, hedefBolumId: null });
});

test("kasa gerçek dağılımı bildirmeden okutma Ürün bul'a sorulmaz: deneme stoğu bu ekrana ulaşmaz", async () => {
  stok = { 1: { 0: 5 } };
  for (const biliniyor of [true, false]) {
    dagilim = biliniyor;
    const s = await ac({ kaynak: null, hedef: 1 });
    okuyucu({ kod: "8680000000099" });
    await otur();
    assert.deepEqual(sorulan, ["8680000000099"], `dağılım ${biliniyor ? "varken sorulur" : "yokken sorulmaz"}`);
    void s;
  }
});

test("eksik iki bölüme yayılmışsa kalan adet yeniden sorulur, fazlası seçilmez; bitince hiçbir ürün kendiliğinden seçilmez", async () => {
  stok = { 7: { 0: -3, 1: 1, 2: 4 }, 8: { 2: 2 } };
  const s = await ac({ depo: 1, hedef: null, urun: 7, adet: 3 });
  assert.match(metin(s, "data-onarim"), /show 3 more/);
  await bas(s, "data-onarim-bolumu", 1);
  assert.deepEqual(secili(s), { 7: 1 });
  await bas(s, "data-tasi");
  assert.equal(metin(s, "data-tasima-bilgisi"), "1 moved");
  assert.match(metin(s, "data-onarim"), /show 2 more/);
  assert.equal(metin(s, "data-onarim-bolumu"), "Shelf A2 · 4");
  await bas(s, "data-onarim-bolumu", 2);
  assert.deepEqual(secili(s), { 7: 2 });
  await bas(s, "data-tasi");
  assert.deepEqual(stok[7], { 0: 0, 1: 0, 2: 2 });
  assert.equal(isaretli(s, "data-onarim").length, 0);
  assert.equal(isaretli(s, "data-tasimayi-geri-al").length, 0, "düzeltme geri alınmaz: Bölümsüz'de mal kalmadı");
  await yerSec(s, "nereden", 1);
  await yerSec(s, "nereden", 2);
  assert.deepEqual(secili(s), { 7: 0, 8: 0 });
});

for (const durum of ["yazildi", "yazilmadi"] as const)
  test(`yanıtı gelmeyen düzeltme (${durum}), sayfa yenilenip yeniden denenince bir kez yazılır ve yeniden sorulmaz`, async () => {
    stok = { 7: { 0: -2, 1: 5, 2: 5 } };
    const adres = { depo: 1, hedef: null, urun: 7, adet: 2 };
    let s = await ac(adres);
    await bas(s, "data-onarim-bolumu", 1);
    ag = durum;
    await bas(s, "data-tasi");
    assert.equal(isaretli(s, "data-bekleyen-tasima").length, 1);
    s.kaldir();
    s = await ac(adres);
    await bas(s, "data-tasimayi-yinele");
    assert.equal(metin(s, "data-tasima-bilgisi"), "2 moved");
    assert.deepEqual([stok[7], gonderilen.length, isaretli(s, "data-onarim-bolumu").length], [{ 0: 0, 1: 3, 2: 5 }, 1, 0]);
    s.kaldir();
    // Eski bağlantı yeniden açılınca düzeltilecek adet kalmadığı yazar
    s = await ac(adres);
    assert.equal(isaretli(s, "data-onarim-bolumu").length, 0);
    assert.match(metin(s, "data-onarim"), /nothing to fix/);
  });

test("sayfa açıkken başkası düzelttiyse bölüm seçilince eksik adet yeniden okunur: ürün seçili gelmez", async () => {
  stok = { 7: { 0: -2, 1: 5, 2: 5 } };
  const s = await ac({ depo: 1, hedef: null, urun: 7, adet: 2 });
  stok = { 7: { 0: 0, 1: 3, 2: 5 } };
  await bas(s, "data-onarim-bolumu", 1);
  assert.deepEqual(secili(s), { 7: 0 });
  assert.match(metin(s, "data-onarim"), /nothing to fix/);
});

test("bölüm seçildikten sonra başkası düzelttiyse taşıma reddedilir: aynı eksik ikinci bölümden düşmez, seçim kalan eksiğe iner", async () => {
  for (const [kalan, cumle, secim] of [
    [0, "Product 7: there is nothing left to fix", { 7: 0 }],
    [1, "Product 7: only 1 left to fix", { 7: 1 }],
  ] as const) {
    stok = { 7: { 0: -2, 1: 5, 2: 4 } };
    const s = await ac({ depo: 1, hedef: null, urun: 7, adet: 2 });
    await bas(s, "data-onarim-bolumu", 1);
    assert.deepEqual(secili(s), { 7: 2 });
    stok = { 7: { 0: -kalan, 1: 5, 2: 2 + kalan } };
    await bas(s, "data-tasi");
    assert.deepEqual([metin(s, "data-tasima-hatasi"), stok[7][1], gonderilen.length], [cumle, 5, 0]);
    assert.deepEqual(secili(s), secim, "ret sonrası ikinci basış da eksikten çoğunu taşımaz");
    s.kaldir();
  }
});

test("retten sonra liste okunamazsa yeniden denenince seçim yine kalan eksiğe iner", async () => {
  stok = { 7: { 0: -2, 1: 5, 2: 4 } };
  const s = await ac({ depo: 1, hedef: null, urun: 7, adet: 2 });
  await bas(s, "data-onarim-bolumu", 1);
  stok = { 7: { 0: 0, 1: 5, 2: 2 } };
  listeYok = true;
  await bas(s, "data-tasi");
  assert.equal(isaretli(s, "data-liste-hatasi").length, 1);
  listeYok = false;
  await cagir(s.bul((e) => yazi(e) === "Try again" && "onClick" in e.props)[0], "onClick");
  assert.deepEqual([secili(s), stok[7][1]], [{ 7: 0 }, 5]);
});

test("düzeltme bağlantısından açılan ekranda geri alma: yalnız düzeltilen eksikte yok; eksik kapandıktan sonraki taşımada ve başka üründe var", async () => {
  stok = { 7: { 0: -2, 1: 5 }, 8: { 2: 9 } };
  const s = await ac({ depo: 1, hedef: null, urun: 7, adet: 2 });
  await bas(s, "data-onarim-bolumu", 1);
  await bas(s, "data-tasi");
  assert.deepEqual([gonderilen[0].duzeltme, isaretli(s, "data-tasimayi-geri-al").length], [{ urunId: 7, adet: 2 }, 0]);

  await yerSec(s, "nereden", 2);
  await bas(s, "data-hepsini-sec");
  await bas(s, "data-tasi");
  assert.deepEqual([stok[8], gonderilen[1].duzeltme], [{ 0: 9, 2: 0 }, undefined]);
  await bas(s, "data-tasimayi-geri-al");
  assert.deepEqual(stok[8], { 0: 0, 2: 9 });

  await yerSec(s, "nereden", 1);
  await yerSec(s, "nereye", null);
  await bas(s, "data-hepsini-sec");
  await bas(s, "data-tasi");
  await bas(s, "data-tasimayi-geri-al");
  assert.deepEqual(stok[7], { 0: 0, 1: 3 });
});

test("eksikten çoğu taşınırsa eksik kadarı düzeltmedir; bölümden bölüme taşıma düzeltme sayılmaz", async () => {
  stok = { 7: { 0: -2, 1: 5 } };
  const s = await ac({ depo: 1, hedef: null, urun: 7, adet: 2 });
  await bas(s, "data-onarim-bolumu", 1);
  await yerSec(s, "nereye", 2);
  await bas(s, "data-tasi");
  assert.equal(gonderilen[0].duzeltme, undefined);
  await yerSec(s, "nereye", null);
  await bas(s, "data-hepsini-sec");
  await bas(s, "data-tasi");
  assert.deepEqual([gonderilen[1].satirlar, gonderilen[1].duzeltme], [[{ urunId: 7, adet: 3 }], { urunId: 7, adet: 2 }]);
});

test("bağlantıyla her gelişte ekran baştan kurulur; geri düğmesinde aynı kalır", () => {
  const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
  const anahtar = (bfcacheId: number) => {
    const baglam = new Map<Context<unknown>, unknown>([[AppRouterContext, router], [LayoutRouterContext, { parentRenderTree: { data: { bfcacheId } } }]] as unknown as [Context<unknown>, unknown][]);
    return (sahne(HerGeliste, { children: "x" }, { baglam }).agac as ReactElement).key;
  };
  assert.ok(anahtar(3));
  assert.equal(anahtar(3), anahtar(3));
  assert.notEqual(anahtar(3), anahtar(4));
});

test("geri düğmesiyle dönünce liste ve eksik adet yeniden okunur: yeni eksik sorulur, yarım seçim kalır", async () => {
  stok = { 7: { 0: -2, 1: 6 } };
  let s = await ac({ depo: 1, hedef: null, urun: 7, adet: 2 });
  await bas(s, "data-onarim-bolumu", 1);
  await bas(s, "data-tasi");
  assert.equal(isaretli(s, "data-onarim").length, 0);
  stok = { 7: { 0: -2, 1: 4 } };
  s.geriDon();
  await otur();
  assert.match(metin(s, "data-onarim"), /show 2 more/);
  assert.equal(metin(s, "data-onarim-bolumu"), "Shelf A1 · 4");
  s.kaldir();

  stok = { 1: { 0: 5 }, 2: { 0: 3 } };
  s = await ac({ kaynak: null, hedef: 1 });
  await cagir(isaretli(s, "data-hepsini-sec")[0], "onClick");
  stok = { 1: { 0: 5 }, 2: { 0: 2 }, 3: { 0: 20 } };
  s.geriDon();
  await otur();
  assert.deepEqual(secili(s), { 1: 5, 2: 2, 3: 0 });
});

test("uzun ürün ve bölüm adı düğmeyi genişletmez: yazı düğmenin içinde alt satıra iner", async () => {
  stok = { 7: { 0: -2, 1: 5 } };
  const s = await ac({ depo: 1, hedef: null, urun: 7, adet: 2 });
  const sinif = (ad: string) => String(isaretli(s, ad)[0].props.className);
  assert.match(sinif("data-onarim-bolumu"), /max-w-full.*whitespace-normal/);
  await bas(s, "data-onarim-bolumu", 1);
  assert.match(sinif("data-yalniz-urun"), /max-w-full.*whitespace-normal/);
});

test("arşivdeki depo seçilince Bölümsüz'den başlanmaz: kaynağı kişi seçer", async () => {
  stok = { 1: { 0: 5 } };
  const s = await ac({ kaynak: null }, true);
  await cagir(isaretli(s, "data-tasima-deposu")[0], "onChange", { target: { value: "3" } });
  assert.equal(s.tek((e) => e.props.id === "nereden").props.deger, undefined);
  await cagir(isaretli(s, "data-tasima-deposu")[0], "onChange", { target: { value: "1" } });
  assert.equal(s.tek((e) => e.props.id === "nereden").props.deger, null);
});

test("deponun bölüm sayfası: arşivdeki deponun Bölümsüz satırında Taşı yok, stoğu kalan bölümünde var", () => {
  const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as NonNullable<ComponentProps<typeof AppRouterContext.Provider>["value"]>;
  const tasiyan = (arsiv: boolean) => {
    const veri = { depo: { id: 3, arsiv }, bolumler: [{ id: 6, ad: "Shelf A1", arsiv: false, urun: 1, adet: 2 }], bolumsuz: { urun: 2, adet: 5, eksi: 1 } };
    const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, createElement(DepoBolumleri, { sube: "nairobi", dil: "en", okuyucu: false, veri })));
    return [...html.matchAll(/data-bolumden-tasi="([^"]+)"/g)].map((m) => m[1]);
  };
  assert.deepEqual([tasiyan(false), tasiyan(true)], [["6", "yok"], ["6"]]);
});
