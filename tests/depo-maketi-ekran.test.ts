// Üç boyutlu depo görünümünün (src/components/magaza/depo-maketi.tsx) ve seçilen bölümün kartının davranışı (depo-bolumleri.tsx;
// docs/MAGAZA-STOK.md › Depo görünümü). Hesap tests/depo-maketi.test.ts'te.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ComponentProps, Context } from "react";
import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Genel = Sahne<Record<string, unknown>>;
type MaketProps = ComponentProps<typeof import("../src/components/magaza/depo-maketi").DepoMaketi>;
type EkranProps = ComponentProps<typeof import("../src/components/magaza/depo-bolumleri").DepoBolumleri>;
let Maket: typeof import("../src/components/magaza/depo-maketi").DepoMaketi;
let Ekran: typeof import("../src/components/magaza/depo-bolumleri").DepoBolumleri;
const adresler: string[] = [];
const eski = { window: (globalThis as { window?: unknown }).window, raf: globalThis.requestAnimationFrame, iptal: globalThis.cancelAnimationFrame };

before(async () => {
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  const eylem = async () => ({ ok: true, data: { ad: "Raf A" } });
  sahte(join(__dirname, "../src/server/actions/magaza-depo-bolumu.ts"), { magazaDepoBolumuArsivle: eylem, magazaDepoBolumuGeriAl: eylem, magazaDepoBolumuKaydet: eylem, magazaDepoBolumleriniEkle: eylem });
  sahte(join(__dirname, "../src/components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: () => {} });
  Object.assign(globalThis, {
    // Hareketi azalt açık: geçiş beklenmez
    window: { matchMedia: () => ({ matches: true }), history: { replaceState: (_a: unknown, _b: string, u: string) => void adresler.push(u) }, innerHeight: 800 },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  });
  ({ DepoMaketi: Maket } = await import("../src/components/magaza/depo-maketi"));
  ({ DepoBolumleri: Ekran } = await import("../src/components/magaza/depo-bolumleri"));
});
after(() => Object.assign(globalThis, { window: eski.window, requestAnimationFrame: eski.raf, cancelAnimationFrame: eski.iptal }));
beforeEach(() => void (adresler.length = 0));

const B = ["Raf A", "Raf B", "Raf C", "Raf D"].map((ad, i) => ({ id: i + 1, ad, urun: i, adet: i * 40 }));
const maket = (p: Partial<MaketProps> = {}) => {
  const secilen: unknown[] = [];
  const s = sahne(Maket, { dil: "tr", yer: "Mağaza", bolumler: B, secili: null, onSec: (id) => void secilen.push(id), ...p }) as unknown as Genel;
  return { s, secilen };
};
const raflar = (s: Genel) => s.bul((e) => "data-maket-rafi" in e.props);
const raf = (s: Genel, id: unknown) => raflar(s).find((e) => e.props["data-maket-rafi"] === id)!;
const cagir = (e: { props: Record<string, unknown> }, ad: string, olay: unknown = {}) => (e.props[ad] as (o: unknown) => void)(olay);
const olay = (x: Record<string, unknown> = {}) => ({ button: 0, buttons: 1, clientX: 100, clientY: 100, pointerId: 1, preventDefault() {}, stopPropagation() {}, currentTarget: { setPointerCapture() {} }, ...x });

test("her bölüm bir düğmedir: adını, ürününü ve adedini söyler; Tab görünüme bir kez girer; seçili olan basılı görünür", () => {
  const { s } = maket({ secili: 3 });
  assert.deepEqual(raflar(s).map((e) => e.props["aria-label"]).sort(), ["Raf A: stok yok", "Raf B: 1 ürün, 40 adet", "Raf C: 2 ürün, 80 adet", "Raf D: 3 ürün, 120 adet"]);
  assert.ok(raflar(s).every((e) => e.props.role === "button"));
  assert.deepEqual(raflar(s).filter((e) => e.props.tabIndex === 0).map((e) => e.props["data-maket-rafi"]), [3]);
  assert.deepEqual(raflar(s).filter((e) => e.props["aria-pressed"]).map((e) => e.props["data-maket-rafi"]), [3]);
  assert.equal(s.tek((e) => e.props.role === "group").props["aria-label"], "Mağaza, üç boyutlu görünüm: 4 bölüm");
});

test("dokununca, adına dokununca, Enter ve boşlukla seçilir", () => {
  const { s, secilen } = maket();
  cagir(raf(s, 2), "onClick");
  const ad = s.bul((e) => typeof e.props.className === "string" && e.props.className.split(" ")[0] === "etiket");
  assert.ok(ad.length >= 1);
  cagir(ad.find((e) => yazi(e) === "Raf D")!, "onClick");
  cagir(raf(s, 1), "onKeyDown", { key: "Enter", preventDefault() {} });
  cagir(raf(s, 3), "onKeyDown", { key: " ", preventDefault() {} });
  assert.deepEqual(secilen, [2, 4, 1, 3]);
});

test("sürükleyince görünüm döner ama bölüm seçilmez; az oynayan parmak dokunmadır", () => {
  const { s, secilen } = maket();
  const svg = () => s.tek((e) => e.props.role === "group");
  const zemin = () => s.bul((e) => e.props.className === "zemin")[0].props.d;
  const once = zemin();
  cagir(svg(), "onPointerDown", olay());
  cagir(svg(), "onPointerMove", olay({ clientX: 104 }));
  assert.equal(zemin(), once, "4 piksel sürükleme değildir");
  let durdu = false;
  cagir(svg(), "onClickCapture", { stopPropagation: () => (durdu = true) });
  assert.equal(durdu, false);
  cagir(svg(), "onPointerDown", olay());
  cagir(svg(), "onPointerMove", olay({ clientX: 180 }));
  assert.notEqual(zemin(), once, "döndü");
  cagir(svg(), "onClickCapture", { stopPropagation: () => (durdu = true) });
  assert.equal(durdu, true, "bırakınca gelen tıklama seçim sayılmaz");
  cagir(svg(), "onPointerMove", olay({ clientX: 300, buttons: 0 }));
  assert.deepEqual(secilen, []);
});

test("düğmeler: çevir, yakınlaş, uzaklaş, başa al; en uzakta uzaklaşılmaz", () => {
  const { s } = maket({ secili: 1 });
  const dugme = (ad: string) => s.tek((e) => e.props.ad === ad && "ikon" in e.props);
  const zemin = () => s.bul((e) => e.props.className === "zemin")[0].props.d;
  const once = zemin();
  assert.equal(dugme("Uzaklaş").props.kapali, true);
  cagir(dugme("Sola çevir"), "onClick");
  assert.notEqual(zemin(), once);
  cagir(dugme("Yakınlaş"), "onClick");
  assert.equal(dugme("Uzaklaş").props.kapali, false);
  cagir(dugme("Görünümü başa al"), "onClick");
  assert.equal(zemin(), once);
});

const EKRAN_VERISI = {
  depo: { id: 4, arsiv: false },
  bolumler: [...B, { id: 9, ad: "Eski raf", urun: 0, adet: 0 }].map((b) => ({ ...b, arsiv: b.id === 9 })),
  bolumsuz: { urun: 2, adet: 15, eksi: 0 },
};
const ekran = (p: Partial<EkranProps> = {}) =>
  sahne(Ekran, { sube: "nairobi", dil: "tr", okuyucu: false, yer: "Arka depo", veri: EKRAN_VERISI, ...p } as EkranProps, { baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { refresh: () => {} }]]) }) as unknown as Genel;
const var_ = (s: Genel, ad: string) => s.bul((e) => ad in e.props).map((e) => e.props[ad]);
const gorunum = (s: Genel) => s.tek((e) => "onSec" in e.props && "bolumler" in e.props && "yer" in e.props).props as unknown as MaketProps;

test("görünümde seçilen bölüm karta geçer: işleri ve içindekiler orada, listede yeri işaretli; ikinci dokunuş ve X seçimi kaldırır", () => {
  const s = ekran();
  assert.deepEqual([var_(s, "data-secili-bolum"), var_(s, "data-bolum-secilmedi").length], [[], 1]);
  assert.deepEqual(gorunum(s).bolumler.map((b) => b.id), [1, 2, 3, 4, "yok"], "arşivdeki bölüm görünümde yok, Bölümsüz palettir");
  gorunum(s).onSec(3);
  assert.deepEqual([var_(s, "data-secili-bolum"), var_(s, "data-secili-yeri"), gorunum(s).secili], [[3], [3], 3]);
  assert.equal(var_(s, "data-depo-bolumu").filter((x) => x === 3).length, 1, "bölümün satırı bir kez çizilir");
  const kart = s.tek((e) => "data-secili-bolum" in e.props);
  assert.match(yazi(kart), /Raf C/);
  assert.equal(s.tek((e) => "data-icindekiler" in e.props).props.href, "/panel/magaza/stok?yer=4&bolum=3");
  assert.equal(adresler.at(-1), "/panel/magaza/bolumler?yer=4&bolum=3");
  gorunum(s).onSec(3);
  assert.deepEqual([var_(s, "data-secili-bolum"), adresler.at(-1)], [[], "/panel/magaza/bolumler?yer=4"]);
  gorunum(s).onSec("yok");
  assert.match(yazi(s.tek((e) => "data-secili-bolum" in e.props)), /Bölümsüz/);
  assert.equal(var_(s, "data-bolumsuz").length, 1, "Bölümsüz satırı da bir kez çizilir");
  cagir(s.tek((e) => "data-secimi-kaldir" in e.props), "onClick");
  assert.deepEqual(var_(s, "data-secili-bolum"), []);
});

test("listede ada dokununca da seçilir; adresle seçili açılır; arşivdeki ya da olmayan bölüm seçili açılmaz", () => {
  const s = ekran();
  cagir(s.bul((e) => "data-bolum-sec" in e.props)[1], "onClick");
  assert.deepEqual(var_(s, "data-secili-bolum"), [2]);
  assert.deepEqual(var_(ekran({ secim: 4 }), "data-secili-bolum"), [4]);
  for (const secim of [9, 77]) assert.deepEqual(var_(ekran({ secim }), "data-secili-bolum"), [], String(secim));
});

test("Mağaza: henüz bir bölümde sayılmayan mal palettir; eksi ya da sıfır Bölümsüz palet çizmez; bölüm yokken görünüm yok", () => {
  const magaza = { depo: { id: null, arsiv: false }, bolumsuz: null, bolumler: B.map((b) => ({ ...b, arsiv: false, gun: null })), acik: { bilinmeyen: { urun: 1, adet: 3 }, sayilmayan: { urun: 2, adet: 8 } } };
  const s = ekran({ veri: magaza, secim: "yok" });
  assert.deepEqual(gorunum(s).bolumler.at(-1), { id: "yok", ad: "Sayılmayan", urun: 2, adet: 8 });
  assert.deepEqual(var_(s, "data-magaza-acigi").sort(), ["bilinmeyen", "sayilmayan"], "seçilen satır karttadır, listede yinelenmez");
  const eksi = ekran({ veri: { ...EKRAN_VERISI, bolumsuz: { urun: 1, adet: -5, eksi: 1 } } });
  assert.equal(gorunum(eksi).bolumler.length, 4);
  assert.equal(ekran({ veri: { ...EKRAN_VERISI, bolumler: [] } }).bul((e) => "onSec" in e.props).length, 0);
});
