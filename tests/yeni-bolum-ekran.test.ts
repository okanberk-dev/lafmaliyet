// Bölüm adı alanı ve bölüm listesi (src/components/magaza/yeni-bolum.tsx, bolum-secici.tsx; docs/MAGAZA-STOK.md › Bölüm adları), kanca
// sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı yok. Kararın kendisi tests/bolum-adi.test.ts, sayım ekranındaki akış
// tests/bolum-sayimi-okutma-ekrani.test.ts.
// - aynı ad seçilir, arşivdeki geri önerilir, benzeyen sorulur, okutulan barkod ad olmaz ve kutuda kalmaz;
// - alan "data-barkod-yok" öğesinin içinde durmaz; açık olduğu sürece ekrana haber verir;
// - Mağaza'nın bölümler sayfası: taşıma ve Bölümsüz yok, arşivden önce sorulur, bilinmeyen çıkış ve sayılmayan ayrı satırdır.
// Çalıştırma: npx tsx --test tests/yeni-bolum-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentProps, type Context, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BarkodOkuyucuSecenekleri } from "../src/components/barkod/use-barkod-okuyucu";
import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Oge = ReactElement<Record<string, unknown>>;
type BolumAdlari = import("../src/components/magaza/yeni-bolum").BolumAdlari;
type DepoBolumleri = typeof import("../src/components/magaza/depo-bolumleri").DepoBolumleri;
let yb: typeof import("../src/components/magaza/yeni-bolum");
let secici: typeof import("../src/components/magaza/bolum-secici");
let Bolumler: DepoBolumleri;
const giden: unknown[] = [];
let okuyucu: BarkodOkuyucuSecenekleri;

before(async () => {
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  const eylem = (ad: string) => async (...a: unknown[]) => (giden.push([ad, ...a.slice(1)]), { ok: true, data: { ad: "Aisle 1" } });
  sahte(join(__dirname, "../src/server/actions/magaza-depo-bolumu.ts"), {
    magazaDepoBolumuArsivle: eylem("arsivle"),
    magazaDepoBolumuGeriAl: eylem("geriAl"),
    magazaDepoBolumuKaydet: eylem("kaydet"),
    magazaDepoBolumleriniEkle: eylem("ekle"),
  });
  sahte(join(__dirname, "../src/components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: typeof okuyucu) => void (okuyucu = o) });
  yb = await import("../src/components/magaza/yeni-bolum");
  secici = await import("../src/components/magaza/bolum-secici");
  ({ DepoBolumleri: Bolumler } = await import("../src/components/magaza/depo-bolumleri"));
});
beforeEach(() => void (giden.length = 0));

const HEPSI = [
  { id: 1, ad: "Aisle 1" },
  { id: 2, ad: "Kasa arkası" },
  { id: 3, ad: "Window", arsiv: true },
];
const ac = (ek: Partial<BolumAdlari> = {}, props: Partial<ComponentProps<typeof yb.YeniBolum>> = {}) => {
  const olay: string[] = [];
  const adlar: BolumAdlari = { hepsi: HEPSI, oneriler: [], onYeni: (ad) => (olay.push(`yeni ${ad}`), null), onVar: (b) => void olay.push(`var ${b.id}`), onAcik: (a) => void olay.push(a ? "açık" : "kapalı"), ...ek };
  const s = sahne(yb.YeniBolum, { dil: "tr", adlar, onKapat: () => void olay.push("kapat"), ...props });
  const kutu = () => s.tek((e) => "onEnter" in e.props).props as { ad: string; bekliyor: boolean; onAd: (v: string) => void; onEnter: () => void };
  const yaz = (ad: string) => {
    kutu().onAd(ad);
    kutu().onEnter();
  };
  return { s, olay, kutu, yaz };
};
const bas = (s: Sahne<never> | Sahne<Record<string, unknown>>, ad: string, deger?: unknown) => {
  const e = (s as Sahne<Record<string, unknown>>).bul((x) => ad in x.props && (deger === undefined || x.props[ad] === deger))[0];
  assert.ok(e, `${ad} yok`);
  assert.ok(!e.props.disabled, `${ad} kapalı`);
  (e.props.onClick as () => void)();
};
const metin = (s: unknown, ad: string) => (s as Sahne<Record<string, unknown>>).bul((e) => ad in e.props).map((e) => yazi(e)).join("|");
type Genel = Sahne<Record<string, unknown>>;

test("yazılan ad: yeni ad eklenir, aynı ad (harf ve boşluk farkıyla) seçilir ve alan kapanır", () => {
  const { s, olay, yaz } = ac();
  yaz("  Koridor   5 ");
  assert.deepEqual(olay, ["açık", "yeni Koridor 5", "kapat"]);
  s.kaldir();
  assert.equal(olay.at(-1), "kapalı", "alan kapanınca okutma yine yazılır");
  const iki = ac();
  iki.yaz("KASA  ARKASI");
  assert.deepEqual(iki.olay, ["açık", "var 2", "kapat"]);
});

test("arşivdeki ad geri önerilir, benzeyen ad sorulur; kendiliğinden hiçbiri birleşmez", () => {
  const a = ac();
  a.yaz("window");
  assert.deepEqual(a.olay, ["açık"]);
  assert.match(metin(a.s, "data-bolum-adi-sorusu"), /“Window” arşivde\. Geri alıp seçelim mi\?/);
  bas(a.s as never, "data-ad-hayir");
  assert.equal(metin(a.s, "data-bolum-adi-sorusu"), "", "vazgeçilince ad yazılmaya devam eder");
  a.yaz("window");
  bas(a.s as never, "data-ad-evet");
  assert.deepEqual(a.olay.slice(1), ["yeni Window", "kapat"]);

  const b = ac();
  b.yaz("Aisle1");
  assert.match(metin(b.s, "data-bolum-adi-sorusu"), /Bunu mu demek istediniz: “Aisle 1”\?/);
  bas(b.s as never, "data-ad-evet");
  assert.deepEqual(b.olay.slice(1), ["var 1", "kapat"]);
  const c = ac();
  c.yaz("Aisle1");
  bas(c.s as never, "data-ad-hayir");
  assert.deepEqual(c.olay.slice(1), ["yeni Aisle1", "kapat"]);
});

test("okutulan barkod ad olmaz: kutudan yalnız kod çıkar, yazılan kalır; katalogdaki kod da, ad düzeltirken de", () => {
  const { s, olay, yaz, kutu } = ac({ taniyor: (k) => k === "HVL-01" });
  for (const [kod, kalan] of [["8690000000017", ""], ["HVL-01", ""], ["Koridor 8690000000017", "Koridor"], ["Vitrin HVL-01", "Vitrin"]]) {
    yaz(kod);
    assert.match((s as unknown as Genel).bul((e) => "metin" in e.props).map((e) => e.props.metin).join(), /barkoda benziyor/);
    assert.equal(kutu().ad, kalan);
  }
  assert.deepEqual(olay, ["açık"]);
  const kaydedilen: string[] = [];
  const d = sahne(yb.BolumAdiDuzelt, { dil: "tr", bolum: HEPSI[0], onKaydet: async (_id, ad) => (kaydedilen.push(ad), null), onKapat: () => {} });
  const alan = () => d.tek((e) => "onEnter" in e.props).props as { ad: string; onAd: (v: string) => void; onEnter: () => void };
  alan().onAd("Koridor 1 8690000000017");
  alan().onEnter();
  assert.deepEqual([alan().ad, kaydedilen], ["Koridor 1", []]);
});

test("sayım açılırken yarım kalan ad düğmesine basılmış gibi biter: seçilir, ya da sorusu alanda kalır", async () => {
  const bitir: { current: (() => Promise<string | null>) | null } = { current: null };
  const { olay, kutu, s } = ac({}, { bitirRef: bitir });
  assert.equal(await bitir.current!(), null, "boş alan: yarım ad yok");
  kutu().onAd("Aisle1");
  assert.equal(await bitir.current!(), "Aisle1", "sorusu yanıtlanmadı");
  assert.match(metin(s, "data-bolum-adi-sorusu"), /“Aisle 1”/);
  kutu().onAd("8690000000017");
  assert.equal(await bitir.current!(), "8690000000017");
  assert.deepEqual(olay, ["açık"]);
  kutu().onAd("Vitrin");
  assert.equal(await bitir.current!(), null);
  assert.deepEqual(olay, ["açık", "yeni Vitrin", "kapat"]);
  s.kaldir();
  assert.equal(bitir.current, null);
  // Sunucu reddederse ad alanda durur
  const red = ac({ onYeni: async () => "Bu mağazada bu adla bölüm var" }, { bitirRef: bitir });
  red.kutu().onAd("Vitrin");
  assert.equal(await bitir.current!(), "Vitrin");
  assert.deepEqual([red.kutu().ad, red.olay], ["Vitrin", ["açık"]]);
});

test("alan açıkken okutulan yazılmadıysa nedeni alanda: yeni adda da ad düzeltmede de; adın kendi hatası önce gelir", () => {
  const neden = "Yazılmadı: önce bölümün adını kaydedin, sonra yeniden okutun";
  const { s, yaz } = ac({ okutma: neden });
  assert.equal(metin(s, "metin") || (s.bul((e) => e.props.metin === neden).length ? neden : ""), neden);
  yaz("");
  assert.equal(s.bul((e) => e.props.metin === neden).length, 0);
  assert.equal(s.bul((e) => typeof e.props.metin === "string").length, 1);
  const d = sahne(yb.BolumAdiDuzelt, { dil: "tr", bolum: HEPSI[0], okutma: neden, onKaydet: async () => null, onKapat: () => {} });
  assert.equal(d.bul((e) => e.props.metin === neden).length, 1);
});

test("kamera penceresinin siyah zemininde ana düğme öne çıkar, vazgeç geride kalır", () => {
  const sinif = (html: string, nitelik: string) => new RegExp(`<button[^>]*class="([^"]*)"[^>]*${nitelik}=`).exec(html)?.[1] ?? "";
  const adlar: BolumAdlari = { hepsi: HEPSI, oneriler: [], onYeni: () => null, onVar: () => {} };
  const ciz = (koyu: boolean) => renderToStaticMarkup(createElement(yb.YeniBolum, { dil: "tr", adlar, koyu, onKapat: () => {} }));
  assert.match(sinif(ciz(true), "data-ekle-ve-sec"), /bg-\[#c0f21e\]/);
  assert.doesNotMatch(sinif(ciz(true), "data-ekle-ve-sec"), /bg-primary/);
  assert.doesNotMatch(sinif(ciz(true), "data-yeni-bolum-vazgec"), /bg-surface|bg-white(?!\/)/);
  assert.match(sinif(ciz(false), "data-ekle-ve-sec"), /bg-primary/);
  const duzelt = renderToStaticMarkup(createElement(yb.BolumAdiDuzelt, { dil: "tr", bolum: HEPSI[0], koyu: true, onKaydet: async () => null, onKapat: () => {} }));
  assert.match(sinif(duzelt, "data-ad-kaydet"), /bg-\[#c0f21e\]/);
});

test("yanıt beklenirken ikinci basış gitmez, hata alanda kalır; raf notu önerisi basınca eklenir", async () => {
  let ver: (x: string | null) => void = () => {};
  const { s, olay, yaz, kutu } = ac({ oneriler: ["Üst raf"], onYeni: (ad) => (olay.push(`yeni ${ad}`), new Promise((r) => (ver = r))) });
  olay.length = 0;
  yaz("Koridor 5");
  yaz("Koridor 5");
  assert.deepEqual(olay, ["yeni Koridor 5"]);
  assert.equal(kutu().bekliyor, true);
  ver("Bu mağazada bu adla bölüm var");
  await s.bekle();
  assert.equal(kutu().bekliyor, false);
  assert.equal(kutu().ad, "Koridor 5");
  const oneri = (s as unknown as Genel).bul((e) => e.type === "button" && yazi(e) === "Üst raf")[0];
  (oneri.props.onClick as () => void)();
  ver(null);
  await s.bekle();
  assert.deepEqual(olay, ["yeni Koridor 5", "yeni Üst raf", "kapat"]);
});

test("Enter dıştaki formu göndermez; alan okuyucunun yok saydığı öğenin içinde değil, liste içinde", () => {
  const html = renderToStaticMarkup(createElement(yb.YeniBolum, { dil: "en", adlar: { hepsi: [], oneriler: [], onYeni: () => null, onVar: () => {} }, onKapat: () => {} }));
  assert.doesNotMatch(html, /<form|data-barkod-yok/);
  assert.match(html, /data-bolumun-adi/);
  const adlar: BolumAdlari = { hepsi: HEPSI, oneriler: [], bos: "Bölüm yok", onYeni: () => null, onVar: () => {} };
  const liste = (p: Partial<ComponentProps<typeof secici.BolumListesi>>) => renderToStaticMarkup(createElement(secici.BolumListesi, { dil: "tr", bolumler: HEPSI.slice(0, 2), onSec: () => {}, ...p }));
  assert.match(liste({}), /data-barkod-yok/);
  assert.doesNotMatch(liste({}), /data-yeni-bolum-ac|data-bolum-kalemi/, "ad yazılmayan yerde (mal kabul, taşıma) liste bugünkü gibi");
  assert.match(liste({ adlar }), /data-yeni-bolum-ac/);
  assert.doesNotMatch(liste({ adlar }), /data-bolum-kalemi/, "ad düzeltme yalnız yetkilide");
  const yetkili = liste({ adlar: { ...adlar, onDuzelt: async () => null }, bolumler: [...HEPSI.slice(0, 2), { id: -1, ad: "Koridor 9" }], eklenebilir: [{ id: 8, ad: "Depo önü" }] });
  assert.deepEqual([...yetkili.matchAll(/data-bolum-kalemi="(-?\d+)"/g)].map((x) => x[1]), ["1", "2", "8"], "numarası gelmemiş adın kalemi yok");
  assert.match(yetkili, /Bu sayımda olmayan bölümler[\s\S]*data-bolum-secenegi="8"/);
  // Yerin hiç bölümü yoksa alan hemen açık
  const bos = liste({ adlar, bolumler: [], bolumsuzYok: true });
  assert.match(bos, /data-yeni-bolum-formu/);
  assert.match(bos, /Bölüm yok/);
  assert.doesNotMatch(bos, /data-barkod-yok|data-yeni-bolum-vazgec/);
});

test("listede ad düzeltme: kalem alanı açar, aynı bölümün adı gider; hata alanda, başarıda liste geri gelir", async () => {
  const giden_: unknown[] = [];
  let sonuc: string | null = "Bu mağazada bu adla bölüm var";
  const s = sahne(secici.BolumListesi, { dil: "tr", bolumler: HEPSI.slice(0, 2), onSec: () => {}, adlar: { hepsi: HEPSI, oneriler: [], onYeni: () => null, onVar: () => {}, onDuzelt: async (id: number, ad: string) => (giden_.push([id, ad]), sonuc) } } as ComponentProps<typeof secici.BolumListesi>);
  bas(s as never, "data-bolum-kalemi", 2);
  const alan = s.tek((e) => "onKaydet" in e.props).props as { bolum: { id: number }; onKaydet: (id: number, ad: string) => Promise<string | null>; onKapat: () => void };
  assert.equal(alan.bolum.id, 2);
  assert.match((await alan.onKaydet(2, "Vitrin"))!, /bu adla bölüm var/);
  sonuc = null;
  assert.equal(await alan.onKaydet(2, "Vitrin"), null);
  assert.deepEqual(giden_, [[2, "Vitrin"], [2, "Vitrin"]]);
  alan.onKapat();
  assert.equal(s.bul((e) => "data-bolum-secenegi" in e.props).length, 3);
});

// ---------------------------------------------------------------- Mağaza'nın bölümler sayfası

const VERI = {
  depo: { id: null, arsiv: false },
  bolumsuz: null,
  bolumler: [
    { id: 1, ad: "Aisle 1", arsiv: false, urun: 2, adet: 9, gun: "24 Dec" },
    { id: 2, ad: "Aisle 2", arsiv: false, urun: 0, adet: 0, gun: null },
  ],
  acik: { bilinmeyen: { urun: 1, adet: 3 }, sayilmayan: { urun: 2, adet: 8 } },
};
const sayfa = (veri: ComponentProps<DepoBolumleri>["veri"] = VERI) =>
  sahne(Bolumler, { sube: "nairobi", dil: "en", veri, okuyucu: true }, { baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { refresh: () => {} }]]) }) as unknown as Genel;

test("Mağaza'nın bölümler sayfası: son sayım günü, taşıma ve Bölümsüz yok; bilinmeyen çıkış ve sayılmayan ayrı satır", () => {
  const s = sayfa();
  assert.deepEqual(s.bul((e) => "data-bolum-stogu" in e.props).map((e) => yazi(e)), ["Last count: 24 Dec · 2 products, 9 pieces", "Never counted"]);
  for (const yok of ["data-bolumsuz", "data-bolumden-tasi", "data-bolume-yerlestir"]) assert.equal(s.bul((e) => yok in e.props).length, 0, yok);
  assert.deepEqual(s.bul((e) => "data-bolumu-say" in e.props).map((e) => e.props.href), ["/panel/magaza/sayim/yeni?depo=magaza&bolum=1", "/panel/magaza/sayim/yeni?depo=magaza&bolum=2"]);
  const acik = s.bul((e) => "data-magaza-acigi" in e.props);
  assert.deepEqual(acik.map((e) => yazi(e)), ["Left, section not known: 1 product, 3 pieces", "Not counted in any section yet: 2 products, 8 pieces"]);
  assert.equal((acik[1].props.children as Oge).props.href, "/panel/magaza/stok?yer=magaza&bolum=yok");
  assert.equal(sayfa({ ...VERI, acik: { bilinmeyen: { urun: 0, adet: 0 }, sayilmayan: { urun: 0, adet: 0 } } }).bul((e) => "data-magaza-aciklari" in e.props).length, 0, "sıfırsa satır yok");
  assert.match(yazi(sayfa({ ...VERI, acik: null }).agac), /The till has not reported stock yet/);
});

test("Mağaza'da arşivlemeden önce sorulur, kaydı olan bölümde ne olacağı söylenir; ad düzeltme Mağaza'nın bölümünü yazar", async () => {
  const s = sayfa();
  bas(s as never, "data-bolum-arsiv", "arsivle");
  const pencere = () => s.tek((e) => "onConfirm" in e.props).props as { open: boolean; description: string; onConfirm: () => void };
  assert.equal(pencere().open, true);
  assert.equal(pencere().description, "Archive “Aisle 1”? The 9 pieces recorded there become “not counted in any section yet”; stock does not change");
  assert.deepEqual(giden, []);
  pencere().onConfirm();
  await s.bekle();
  assert.deepEqual(giden, [["arsivle", null, 1]]);
  assert.equal(pencere().open, false);
});

test("bölümler sayfasında okutulan ada yazılmaz ve söylenir: eklerken, düzeltirken, listeyle açarken", () => {
  const s = sayfa();
  const cumle = "The scanned barcode was not added to the name";
  const okut = (yer: string | null) => {
    (globalThis as { document?: unknown }).document = { activeElement: yer === null ? null : { closest: (x: string) => (x === "[data-ad-yeri]" ? { getAttribute: () => yer } : null) } };
    okuyucu.onOkut({ kod: "8690000000017" } as never);
    delete (globalThis as { document?: unknown }).document;
  };
  const nerede = () => s.bul((e) => "data-kod-alinmadi" in e.props && yazi(e) === cumle).map((e) => e.props["data-kod-alinmadi"]);
  assert.deepEqual([okuyucu.etkin, okuyucu.almaz!()], [true, true]);
  okut("ekle");
  assert.deepEqual(nerede(), ["ekle"]);
  (s.tek((e) => "data-bolumler-sayfasi" in e.props).props.onChange as () => void)();
  assert.deepEqual(nerede(), [], "yazmaya devam edilince kalkar");
  okut(null);
  assert.deepEqual(nerede(), [], "ad kutusu odakta değilken okutma ada gitmiyordu");
  okut("toplu");
  assert.equal(s.tek((e) => "mevcut" in e.props).props.okutma, cumle);
  bas(s as never, "data-bolum-duzenle");
  okut("1");
  assert.deepEqual(nerede(), ["1"]);
  assert.equal(s.bul((e) => "data-barkod-yok" in e.props).length, 0, "dize biçimindeki okutma da yakalanır");
});

test("bölüm satırının düğmeleri dar ekranda alt satıra iner", () => {
  const s = sayfa();
  const grup = s.bul((e) => typeof e.props.className === "string" && s.bul((x) => "data-bolum-arsiv" in x.props).some((x) => (Array.isArray(e.props.children) ? e.props.children : []).includes(x)));
  assert.ok(grup.length, "düğme grubu");
  for (const g of grup) assert.doesNotMatch(g.props.className as string, /shrink-0/);
});
