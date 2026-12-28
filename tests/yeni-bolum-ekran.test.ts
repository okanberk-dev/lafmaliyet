// Bölüm listesi (src/components/magaza/bolum-secici.tsx) ve Mağaza'nın bölümler sayfası (depo-bolumleri.tsx; docs/MAGAZA-STOK.md ›
// Bölüm adları), kanca sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı yok. Sıradaki numara tests/bolum-numarasi.test.ts,
// sayım ekranındaki akış tests/bolum-sayimi-okutma-ekrani.test.ts.
// - listede ad yazılmaz ve düzeltilmez: bölümü olmayan yerde hazır bölümler, varsa sıradaki numarayla tek düğme;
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
type DepoBolumleri = typeof import("../src/components/magaza/depo-bolumleri").DepoBolumleri;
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
  secici = await import("../src/components/magaza/bolum-secici");
  ({ DepoBolumleri: Bolumler } = await import("../src/components/magaza/depo-bolumleri"));
});
beforeEach(() => void (giden.length = 0));

const HEPSI = [
  { id: 1, ad: "Aisle 1" },
  { id: 2, ad: "Kasa arkası" },
];
const bas = (s: Sahne<never> | Sahne<Record<string, unknown>>, ad: string, deger?: unknown) => {
  const e = (s as Sahne<Record<string, unknown>>).bul((x) => ad in x.props && (deger === undefined || x.props[ad] === deger))[0];
  assert.ok(e, `${ad} yok`);
  assert.ok(!e.props.disabled, `${ad} kapalı`);
  (e.props.onClick as () => void)();
};
type Genel = Sahne<Record<string, unknown>>;

type ListeProps = ComponentProps<typeof secici.BolumListesi>;
const listeHtml = (p: Partial<ListeProps>) => renderToStaticMarkup(createElement(secici.BolumListesi, { dil: "tr", bolumler: HEPSI, onSec: () => {}, ...p }));
const liste = (p: Partial<ListeProps>) => sahne(secici.BolumListesi, { dil: "tr", bolumler: HEPSI, onSec: () => {}, ...p } as ListeProps) as unknown as Genel;
const secenekler = (s: Genel) => s.bul((e) => "data-bolum-secenegi" in e.props || "data-yeni-bolum" in e.props).map((e) => yazi(e));

test("bölümü olan yerde liste: kayıtlılar, sonda sıradaki numarayla tek düğme; ad kutusu ve kalem yok", () => {
  const secilen: string[] = [];
  const s = liste({ bolumsuzYok: true, eklenebilir: [{ id: 8, ad: "Depo önü" }], yeni: { adlar: ["4. bölüm"], onSec: (ad) => void secilen.push(ad) } });
  assert.deepEqual(secenekler(s), ["Aisle 1", "Kasa arkası", "Depo önü", "Yeni bölüm ekle: 4. bölüm"]);
  bas(s, "data-yeni-bolum", "4. bölüm");
  assert.deepEqual(secilen, ["4. bölüm"]);
  for (const koyu of [false, true]) {
    const html = listeHtml({ koyu, yeni: { adlar: ["4. bölüm"], onSec: () => {} } });
    assert.doesNotMatch(html, /<input|<textarea|data-bolum-kalemi/);
    assert.match(html, /data-barkod-yok/, "listede yazı yazılmaz: el terminalinin okutması listeye düşmez");
  }
  assert.match(listeHtml({ dil: "en", yeni: { adlar: ["Section 4"], onSec: () => {} } }), /Add new section: Section 4/);
  assert.doesNotMatch(listeHtml({}), /data-yeni-bolum/, "yeni bölüm açılmayan yerde (taşıma) düğme yok");
});

test("bölümü olmayan yerde ilk üç bölüm öbürleri gibi düğmedir, nedeni üstünde; Bölümsüz seçilebiliyorsa o da durur", () => {
  const secilen: string[] = [];
  const yeni = { adlar: ["1. bölüm", "2. bölüm", "3. bölüm"], onSec: (ad: string) => void secilen.push(ad) };
  const s = liste({ bolumler: [], bolumsuzYok: true, yeni });
  assert.deepEqual(secenekler(s), yeni.adlar);
  assert.match(yazi(s.agac), /Burada henüz bölüm yok/);
  bas(s, "data-yeni-bolum", "2. bölüm");
  assert.deepEqual(secilen, ["2. bölüm"]);
  assert.deepEqual(secenekler(liste({ bolumler: [], yeni })), [...yeni.adlar, "Bölümsüz"]);
});

test("arama yeni bölüm düğmesini gizlemez", () => {
  const s = liste({ bolumler: Array.from({ length: 14 }, (_, i) => ({ id: i + 1, ad: `Raf ${i + 1}` })), yeni: { adlar: ["15. bölüm"], onSec: () => {} } });
  (s.tek((e) => e.props.type === "search").props.onChange as (e: unknown) => void)({ target: { value: "raf 14" } });
  assert.deepEqual(secenekler(s), ["Raf 14", "Yeni bölüm ekle: 15. bölüm"]);
});

test("seçici listenin açık olduğunu ekrana bildirir, ekranın uyarısını listenin üstünde yazar; sayfadan kalkınca açık sayılmaz", () => {
  const acik: boolean[] = [];
  const ilk = { dil: "tr", bolumler: HEPSI, sonlar: [], secili: 1, ad: "Aisle 1", uyari: null, onAcik: (a: boolean) => void acik.push(a), onSec: () => {} };
  const s = sahne(secici.BolumSecici, ilk as ComponentProps<typeof secici.BolumSecici>) as unknown as Genel;
  assert.equal(acik.includes(true), false);
  bas(s, "data-bolum-secici");
  assert.equal(acik.at(-1), true);
  const uyari = () => s.tek((e) => "uyari" in e.props && "onSec" in e.props).props.uyari;
  assert.equal(uyari(), null);
  s.ciz({ uyari: "Yazılmadı" });
  assert.equal(uyari(), "Yazılmadı");
  (s.tek((e) => "closeLabel" in e.props).props.onClose as () => void)();
  assert.equal(acik.at(-1), false);
  bas(s, "data-bolum-secici");
  s.kaldir();
  assert.equal(acik.at(-1), false);
});

test("pencerede tek başına duran liste (Bölüm ekle, kamera) görünürken açıktır, uyarıyı kendi üstünde yazar", () => {
  const acik: boolean[] = [];
  const s = liste({ bolumler: HEPSI, uyari: "Yazılmadı", onAcik: (a: boolean) => void acik.push(a) } as never);
  assert.deepEqual([acik.at(-1), s.bul((e) => "data-liste-uyarisi" in e.props).map((e) => [e.props.role, yazi(e)])], [true, [["alert", "Yazılmadı"]]]);
  s.kaldir();
  assert.equal(acik.at(-1), false);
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
