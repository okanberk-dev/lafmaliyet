// Bölümler arası taşıma ekranında hızlı ayırma (src/components/magaza/bolumler-arasi.tsx; docs/MAGAZA-STOK.md › Hızlı ayırma), kanca
// sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucu eylemleri bir stok benzetimi.
// - "Her okutma": hepsi ya da bir adet, son seçim cihazda; ikinci okutma seçili adedi ve elle yazılanı değiştirmez;
// - seçim varken Nereye ya da Nereden değişince sorulur; seçim eski yere taşınır ya da silinir, yeni yere gitmez;
// - gönderilmemiş seçim yeniden açılınca önerilir, o anki stoğa kısılır; karar verilmeden okutulan ürün seçilmez;
// - başka bölümdeki ürünü buraya alma ve birden çok yere yerleştirme seçime dokunmaz, her biri kendi kimliğiyle;
// - yazılamayan okutma (taşıma gönderilirken, liste yenilenirken, soru ya da yarım kalan seçim yanıt beklerken) hata sesi verir ve
//   nedenini yazar; kabul edilip sonra düşmez; taşıma ve liste bitince okutma kutusu odağı geri alır;
// - bölüm sayımının kapattığı ya da bu arada saydığı yerin seçimi silinir; sayım bitince ekran "Yenile" ile açılır;
// - raf notu ve sayım süzgeci sayılanı seçer, kişinin seçimini değiştirmez; eşanlamlı arama.
// Sunucunun kuralları: tests/bolum-yerlesim-db.test.ts. Çalıştırma: npx tsx --test tests/bolum-ayirma-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import { createContext, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { BarkodOkuyucuSecenekleri } from "../src/components/barkod/use-barkod-okuyucu";
import type { OkutmaYaniti } from "../src/lib/barkod/yanit";
import type { UrunYerlesimi } from "../src/lib/perakende/bolum-yerlesim";
import { BOLUM_SAYILDI, BOLUM_SAYIMDA_BOLUM, type BolumTasimaGirdisi, type TasimaAdresi } from "../src/lib/perakende/depo-bolumu";
import { depoBolumuMetinleri } from "../src/lib/perakende/depo-bolumu-metin";
import type { Bolumdekiler } from "../src/server/perakende/depo-bolumu";

import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Props = ComponentProps<typeof import("../src/components/magaza/bolumler-arasi").BolumlerArasi>;
type Oge = ReactElement<Record<string, unknown>>;
let Ekran: typeof import("../src/components/magaza/bolumler-arasi").BolumlerArasi;
let sonucuBildir: typeof import("../src/components/barkod/geri-bildirim").sonucuBildir;
let CokYerliUrun: typeof import("../src/components/magaza/cok-yerli-urun").CokYerliUrun;
let TopluEkle: typeof import("../src/components/magaza/bolum-toplu-ekle").BolumTopluEkle;

const ADLAR: Record<number, string> = { 1: "Shelf A1", 2: "Shelf A2" };
/** ürün → yer (0 Bölümsüz) → adet */
let stok: Record<number, Record<number, number>> = {};
let yerlesim: Record<number, UrunYerlesimi> = {};
let gonderilen: BolumTasimaGirdisi[] = [];
let ag: "yazildi" | "yazilmadi" | "ret" | null = null;
let okut: (kod: string) => Promise<OkutmaYaniti> = async () => ({ tur: "ret", metin: "" });
let aranan: string[] = [];
let toplu: { adlar: string[] }[] = [];
let topluAg = false;
let gizli = false;
/** Sayfanın okuyucu dinleyicisi (USB, DataWedge), çalan sesler; taşımanın ve listenin yanıtını bekleten kapılar */
let okuyucu: BarkodOkuyucuSecenekleri | null = null;
let sesler: string[] = [];
let tasimaKapisi: Promise<void> | null = null;
let listeKapisi: Promise<void> | null = null;
let sayim: Bolumdekiler["sayim"] = null;
let bekleyenBelge = 0;
/** Düzeltme sayfasının ürünü: listeyle birlikte yeniden okunur */
let duzeltilen: Props["urun"] = null;
/** Tarayıcıda odaktaki öğe */
let odaktaki: object | null = null;
const GOVDE = { ad: "body" };
/** Ürün aramasının yanıtını bekleten kapı */
let bulKapisi: Promise<void> | null = null;
/** Listenin okunduğu an: her okumada bir dakika ilerler */
let dakika = 0;
const saat = (n: number) => new Date(Date.UTC(2026, 11, 27, 9, n)).toISOString();
/** Taşımanın reddi */
let retMetni = "Bu depoda açık sayım var";
const cihaz = new Map<string, string>();

const liste = (yer: number | null): Bolumdekiler => {
  const urunler = gizli ? [] : Object.keys(stok).map(Number).filter((u) => (stok[u][yer ?? 0] ?? 0) > 0);
  const yerli = yer === null && urunler.some((u) => yerlesim[u]);
  return {
    urunler: urunler.map((id) => ({ id, ad: `Product ${id}`, nitelikler: [], sku: null, barkod: `kod-${id}`, kategoriYolu: null, adet: stok[id][yer ?? 0], ...(yerli && yerlesim[id] ? { yerlesim: yerlesim[id] } : {}) })),
    gizli,
    sayimda: sayim !== null,
    sayim,
    bekleyen: bekleyenBelge,
    dagilim: true,
    an: saat(++dakika),
    ...(yerli ? { yerler: [{ yer: "n:a1", ad: "A1" }, { yer: "n:a2", ad: "A2" }, { yer: "s:12", ad: null }], sayimlar: [{ id: 12, an: "2026-12-24T09:00:00.000Z", kisi: "Njeri" }] } : {}),
  };
};
const tasi = async (_s: string, g: BolumTasimaGirdisi) => {
  await tasimaKapisi;
  const durum = ag;
  ag = null;
  if (durum === "ret") return { ok: false, kesin: true, error: retMetni };
  if (durum !== "yazilmadi" && !gonderilen.some((x) => x.islemId === g.islemId)) {
    gonderilen.push(g);
    for (const { urunId, adet } of g.satirlar) for (const [yer, n] of [[g.kaynakBolumId, -adet], [g.hedefBolumId, adet]] as const) stok[urunId][yer ?? 0] = (stok[urunId][yer ?? 0] ?? 0) + n;
  }
  if (durum) throw new TypeError("Failed to fetch");
  return { ok: true, data: { urun: g.satirlar.length, adet: g.satirlar.reduce((t, x) => t + x.adet, 0), tekrar: false } };
};

const eski = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(require.resolve("next/navigation"), { useRouter: () => ({ refresh: () => {}, push: () => {} }), unstable_rethrow: () => {} });
  sahte(src("server/actions/magaza-depo-bolumu.ts"), {
    magazaBolumdekiler: async (_s: string, _d: number, yer: number | null, u?: number) => (await listeKapisi, { ok: true, data: { ...liste(yer), ...(u && duzeltilen ? { urun: duzeltilen } : {}) } }),
    magazaBolumTasi: tasi,
    magazaTasimadaAra: async (_s: string, a: string) => (aranan.push(a), { ok: true, data: [2] }),
    magazaBolumTasimalari: async () => ({ ok: true, data: { tasimalar: [], gizli: false, sonraki: null } }),
    magazaDepoBolumleriniEkle: async (_s: string, _d: number, g: { adlar: string[] }) => {
      toplu.push(g);
      if (topluAg) throw new TypeError("Failed to fetch");
      return { ok: true, data: { eklenen: g.adlar.map((ad, i) => ({ id: 70 + i, ad, arsiv: false })), var: [] } };
    },
  });
  sahte(src("server/actions/magaza-urun.ts"), {
    magazaUrunBul: async (_s: string, kod: string) => {
      await bulKapisi;
      const id = Number(kod.slice(4));
      if (!stok[id]) return { ok: true, kart: null };
      const bolumler = [...[1, 2].map((b) => ({ id: b as number | null, ad: ADLAR[b], arsiv: false, miktar: stok[id][b] ?? 0 })), { id: null, ad: "", arsiv: false, miktar: stok[id][0] ?? 0 }].filter((x) => x.miktar !== 0);
      const miktar = bolumler.reduce((t, x) => t + x.miktar, 0);
      return { ok: true, kart: { urun: { id, ad: `Product ${id}`, nitelikler: [] }, stok: { durum: "adet", miktar, an: "", dagilim: { magaza: 0, depolar: [{ id: 1, ad: "Back room", miktar, bolumler }] } }, cesitler: [] } };
    },
  });
  sahte(src("components/panel/live/sounds.ts"), { audioState: () => "ready", play: (ad: string) => void sesler.push(ad), unlockAudio: async () => true });
  sahte(src("components/barkod/okutma-kutusu.tsx"), { OkutmaKutusu: () => null, OkunamayanKod: createContext(null) });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: BarkodOkuyucuSecenekleri) => void (okuyucu = o) });
  sahte(src("components/magaza/sayim-bitir.tsx"), { Uyari: () => null });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cihaz.get(k) ?? null, setItem: (k: string, v: string) => void cihaz.set(k, v), removeItem: (k: string) => void cihaz.delete(k) } });
  ({ BolumlerArasi: Ekran } = await import("../src/components/magaza/bolumler-arasi"));
  ({ sonucuBildir } = await import("../src/components/barkod/geri-bildirim"));
  ({ CokYerliUrun } = await import("../src/components/magaza/cok-yerli-urun"));
  ({ BolumTopluEkle: TopluEkle } = await import("../src/components/magaza/bolum-toplu-ekle"));
  // Modüller yüklendikten sonra: bildirim bileşeni sahte sayfaya stil yazmaya kalkmasın
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: GOVDE, get activeElement() { return odaktaki; } } });
});
after(() => {
  Reflect.deleteProperty(globalThis, "document");
  if (eski) Object.defineProperty(globalThis, "localStorage", eski);
  else Reflect.deleteProperty(globalThis, "localStorage");
});
beforeEach(() => {
  [stok, yerlesim, gonderilen, ag, aranan, toplu, topluAg] = [{ 1: { 0: 10 }, 2: { 0: 4 }, 3: { 0: 6 } }, {}, [], null, [], [], false];
  cihaz.clear();
  gizli = false;
  [okuyucu, sesler, tasimaKapisi, listeKapisi] = [null, [], null, null];
  [sayim, retMetni] = [null, "Bu depoda açık sayım var"];
  [bekleyenBelge, bulKapisi, dakika, duzeltilen, odaktaki] = [0, null, 0, null, null];
});

const otur = async (ms = 1) => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, ms));
};
const ac = async (adres: TasimaAdresi, ek: Partial<Props> = {}) => {
  const s = sahne<Props>(Ekran, {
    sube: "nairobi",
    kisiId: 1,
    dil: "en",
    yerel: "en-GB",
    okuyucu: true,
    depolar: [{ id: 1, ad: "Back room", arsiv: false, bolumler: [1, 2].map((id) => ({ id, ad: ADLAR[id], arsiv: false })) }],
    depo: 1,
    adres,
    ilk: adres.kaynak === undefined ? null : liste(adres.kaynak),
    urun: null,
    ...ek,
  });
  await otur();
  okut = async (kod) => {
    const kutu = s.tek((e) => "kameraGorunumu" in e.props);
    const y = await (kutu.props.onOkut as (o: { kod: string; kaynak: string }) => Promise<OkutmaYaniti>)({ kod, kaynak: "kamera" });
    await otur();
    return y;
  };
  return s;
};
type S = Pick<Sahne<Props>, "bul">;
const isaretli = (s: S, ad: string): Oge[] => s.bul((e) => ad in e.props);
const metin = (s: S, ad: string) => isaretli(s, ad).map((e) => yazi(e)).join("|");
const cagir = async (e: Oge | undefined, olay: string, ...arg: unknown[]) => {
  assert.ok(e, "öğe ekranda yok");
  assert.ok(!e.props.disabled, "öğe kapalı");
  (e.props[olay] as (...a: unknown[]) => void)(...arg);
  await otur();
};
const bas = (s: S, ad: string, deger?: unknown) => cagir(isaretli(s, ad).find((e) => deger === undefined || e.props[ad] === deger), "onClick");
const yerSec = (s: Sahne<Props>, id: "nereden" | "nereye", yer: number | null | undefined) => cagir(s.tek((e) => e.props.id === id && "onSec" in e.props), "onSec", yer);
const yerDegeri = (s: Sahne<Props>, id: "nereden" | "nereye") => s.tek((e) => e.props.id === id && "onSec" in e.props).props.deger;
const suzgecSec = (s: S, ad: string, deger: string) => cagir(s.bul((e) => ad in e.props && "onSec" in e.props)[0], "onSec", deger);
const secili = (s: S) => Object.fromEntries(s.bul((e) => "onAdet" in e.props && (e.props.secili as number) > 0).map((e) => [(e.props.x as { id: number }).id, e.props.secili]));
/** Okutma kutusunun odak sayacı: değişince kutu odağı geri alır (OkutmaKutusu `odakAni`) */
const odakAni = (s: Sahne<Props>) => s.tek((e) => "kameraGorunumu" in e.props).props.odakAni as number;
/** Kutuya geçen okuyucu yolu: dize biçiminde ve elle okutmada sesi bu belirler */
const kutuAlmaz = (s: S) => (s.bul((e) => typeof (e.props.value as { almaz?: unknown } | null)?.almaz === "function")[0].props.value as { almaz: () => boolean }).almaz();
const giden = () => gonderilen.map((g) => [g.kaynakBolumId, g.hedefBolumId, g.satirlar.map((x) => [x.urunId, x.adet])]);

test("Bölümsüz'den ilk okutma ürünün hepsini seçer; ikinci okutma nötr, elle yazılan adet de okutmayla değişmez", async () => {
  const s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  assert.deepEqual(await okut("kod-1"), { tur: "kabul", ad: "Product 1", ayrinti: "To move: 10" });
  assert.deepEqual(await okut("kod-1"), { tur: "kabul", ad: "Product 1", ayrinti: "Product 1: already selected" });
  await cagir(s.bul((e) => "onAdet" in e.props)[1], "onAdet", 3);
  await okut("kod-2");
  assert.deepEqual(secili(s), { 1: 10, 2: 3 });
  assert.equal(isaretli(s, "data-tasima-hatasi").length, 0);
});

test("1 adet: her okutma bir artar, biterse söyler; seçim cihazda kalır; bölümden başlayınca varsayılan bir adet", async () => {
  stok[3] = { 1: 6 };
  let s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  await bas(s, "data-kip-sec", "bir");
  for (let i = 0; i < 4; i++) await okut("kod-2");
  assert.equal((await okut("kod-2")).tur, "ret");
  assert.deepEqual(secili(s), { 2: 4 });
  s.kaldir();
  cihaz.delete("asilpos.bolum-secim:nairobi:1");
  s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  assert.equal(isaretli(s, "data-okutma-kipi")[0].props["data-okutma-kipi"], "bir");
  s.kaldir();
  cihaz.clear();
  s = await ac({ depo: 1, kaynak: 1, hedef: 2 });
  await okut("kod-3");
  assert.deepEqual(secili(s), { 3: 1 });
});

test("seçim varken Nereye değişince sorulur: taşı ve geç eski hedefe gönderir, sil seçimi boşaltır, vazgeç ve okutma bir şey değiştirmez", async () => {
  const s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  await okut("kod-1");
  await yerSec(s, "nereye", 2);
  assert.match(metin(s, "data-gecis-sorusu"), /Move the 1 product you selected\? No section → Shelf A1/);
  assert.equal(yerDegeri(s, "nereye"), 1);
  assert.equal((await okut("kod-2")).tur, "ret");
  await bas(s, "data-gecisten-vazgec");
  assert.deepEqual([secili(s), yerDegeri(s, "nereye"), gonderilen.length], [{ 1: 10 }, 1, 0]);
  await yerSec(s, "nereye", 2);
  await bas(s, "data-tasi-ve-gec");
  assert.deepEqual([giden(), yerDegeri(s, "nereye"), secili(s)], [[[null, 1, [[1, 10]]]], 2, {}]);
  assert.deepEqual(metin(s, "data-tasima-ozeti"), "No section → Shelf A1: 1 product, 10 pieces");
  assert.ok(!s.bul((e) => "onAdet" in e.props).some((e) => (e.props.x as { id: number }).id === 1), "taşınan ürün listeden kalktı");
  await okut("kod-2");
  await yerSec(s, "nereye", 1);
  await bas(s, "data-secimi-sil");
  assert.deepEqual([secili(s), yerDegeri(s, "nereye"), gonderilen.length], [{}, 1, 1]);
});

test("taşı ve geç: yanıt gelmezse yeniden denenince bir kez yazılır, sonra geçilir; reddedilirse yer ve seçim kalır", async () => {
  const s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  await okut("kod-1");
  await yerSec(s, "nereye", 2);
  ag = "yazildi";
  await bas(s, "data-tasi-ve-gec");
  assert.equal(isaretli(s, "data-bekleyen-tasima").length, 1);
  await bas(s, "data-tasimayi-yinele");
  assert.deepEqual([giden().length, stok[1], yerDegeri(s, "nereye")], [1, { 0: 0, 1: 10 }, 2]);
  await okut("kod-2");
  await yerSec(s, "nereden", 1);
  ag = "ret";
  await bas(s, "data-tasi-ve-gec");
  assert.deepEqual([yerDegeri(s, "nereden"), yerDegeri(s, "nereye"), secili(s), gonderilen.length], [null, 2, { 2: 4 }, 1]);
  await yerSec(s, "nereden", 1);
  await bas(s, "data-tasi-ve-gec");
  assert.deepEqual([yerDegeri(s, "nereden"), yerDegeri(s, "nereye"), secili(s)], [1, 2, {}]);
  assert.deepEqual(s.bul((e) => "onAdet" in e.props).map((e) => (e.props.x as { id: number }).id), [1]);
});

/** El terminali ya da USB okuyucu: dinleyicinin yolu, çalan sesle */
const oku = async (kod: string) => {
  sesler = [];
  assert.ok(okuyucu?.etkin, "okuyucu dinlenmiyor");
  sonucuBildir({ tur: "okundu", okutma: { kod, bicim: "diger", kaynak: "okuyucu", zaman: 0 } }, okuyucu);
  await otur();
  return sesler.join("|");
};
const kapi = () => {
  let ac = () => {};
  const soz = new Promise<void>((r) => (ac = r));
  return { soz, ac };
};
const ALINMADI = "Not added: scan the product again";

test("taşıma gönderilirken ve liste yenilenirken okutulan ürün hata sesi verir, nedeni yazar; geri alma satırı kalır, sonra okutulunca eklenir", async () => {
  const s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  assert.equal(await oku("kod-1"), "okut");
  await yerSec(s, "nereye", 2);
  assert.equal(await oku("kod-2"), "okut_hata", "seçim sorusu yanıt bekliyor");
  const [t, l] = [kapi(), kapi()];
  [tasimaKapisi, listeKapisi] = [t.soz, l.soz];
  await bas(s, "data-tasi-ve-gec");
  assert.equal(await oku("kod-2"), "okut_hata", "gönderiliyor");
  assert.equal(metin(s, "data-tasima-hatasi"), ALINMADI);
  t.ac();
  await otur();
  assert.match(metin(s, "data-tasima-bilgisi"), /10/);
  for (const kod of ["kod-1", "kod-2"]) {
    assert.equal(await oku(kod), "okut_hata", `liste yenileniyor: ${kod}`);
    assert.equal(metin(s, "data-tasima-hatasi"), ALINMADI);
    assert.deepEqual(secili(s), {});
  }
  assert.equal(isaretli(s, "data-tasimayi-geri-al").length, 1, "geri alma okutmayla kaybolmaz");
  l.ac();
  await otur();
  assert.equal(metin(s, "data-tasima-hatasi"), ALINMADI, "liste gelince de yazar: ürün yeniden okutulacak");
  assert.equal(await oku("kod-2"), "okut");
  assert.deepEqual(secili(s), { 2: 4 });
  assert.equal(metin(s, "data-tasima-hatasi"), "");
  // Taşınan ürün artık kaynakta yok: nerede olduğu yazar, buraya alınabilir
  await oku("kod-1");
  assert.equal(isaretli(s, "data-burada-yok").length, 1);
});

test("taşıma giderken okutulan ürünün yazısı taşıma bitip yer değişince de durur, sonraki okutmada kalkar", async () => {
  for (const [yon, yer] of [["nereye", 2], ["nereden", 2]] as const) {
    stok = { 1: { 0: 10 }, 2: { 0: 4, 2: 3 }, 3: { 0: 6 } };
    const s = await ac({ depo: 1, kaynak: null, hedef: 1 });
    await oku("kod-1");
    await yerSec(s, yon, yer);
    const t = kapi();
    tasimaKapisi = t.soz;
    await bas(s, "data-tasi-ve-gec");
    assert.equal(await oku("kod-2"), "okut_hata", yon);
    t.ac();
    await otur();
    assert.deepEqual([yerDegeri(s, yon), secili(s), metin(s, "data-tasima-hatasi")], [yer, {}, ALINMADI], yon);
    assert.match(metin(s, "data-tasima-bilgisi"), /10/);
    assert.equal(await oku("kod-2"), "okut");
    assert.equal(metin(s, "data-tasima-hatasi"), "");
    s.kaldir();
    cihaz.clear();
  }
});

test("sırayla giden taşımalar sürerken okutulan ürünün yazısı hepsi bitince de durur; yanıtı gelmeyenin tekrarı bitince de yazar, bir sonrakinde yazmaz", async () => {
  yerlesim = { 3: { tur: "cok", yerler: [{ yer: "n:a1", adet: 4 }, { yer: "n:a2", adet: 2 }], sayimlar: [12], sec: 0 } };
  const s = await ac({ depo: 1, kaynak: null, hedef: 1, not: "A1" });
  const t = kapi();
  tasimaKapisi = t.soz;
  await cagir(s.bul((e) => "onYerlestir" in e.props)[0], "onYerlestir", [{ bolumId: 1, adet: 4 }, { bolumId: 2, adet: 2 }]);
  assert.equal(await oku("kod-2"), "okut_hata");
  t.ac();
  await otur();
  assert.deepEqual([metin(s, "data-tasima-bilgisi"), metin(s, "data-tasima-hatasi")], ["6 moved", ALINMADI]);
  const y = kapi();
  tasimaKapisi = y.soz;
  await oku("kod-1");
  ag = "yazildi";
  await bas(s, "data-tasi");
  await oku("kod-2");
  y.ac();
  await otur();
  await bas(s, "data-tasimayi-yinele");
  assert.deepEqual([isaretli(s, "data-tasima-bilgisi").length, metin(s, "data-tasima-hatasi")], [1, ALINMADI]);
  assert.equal(await oku("kod-2"), "okut");
  await bas(s, "data-tasi");
  assert.deepEqual([isaretli(s, "data-tasima-bilgisi").length, metin(s, "data-tasima-hatasi")], [1, ""]);
});

test("taşıma giderken okutulan ürünün yazısı taşıma reddedilince retle birlikte yazar", async () => {
  const s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  await oku("kod-1");
  const t = kapi();
  [tasimaKapisi, ag, retMetni] = [t.soz, "ret", "Kasa depo dağılımını henüz bildirmedi"];
  await bas(s, "data-tasi");
  assert.deepEqual([await oku("kod-2"), kutuAlmaz(s)], ["okut_hata", true], "kutuya yazılan okutma da hata sesi verir");
  t.ac();
  await otur();
  assert.deepEqual([metin(s, "data-tasima-hatasi"), secili(s), kutuAlmaz(s)], [`The till hasn't reported stock per stockroom yet. ${ALINMADI}`, { 1: 10 }, false]);
});

test("sunucuda aranan ürün taşıma başladıktan sonra bulunursa seçime girmez, hata sesi verir; kamerada ses yanıttan gelir", async () => {
  for (const yol of ["okuyucu", "kamera"] as const) {
    stok = { 1: { 0: 10 }, 2: { 0: 4 } };
    const s = await ac({ depo: 1, kaynak: null, hedef: 1 });
    await oku("kod-1");
    const [b, t] = [kapi(), kapi()];
    [bulKapisi, tasimaKapisi] = [b.soz, t.soz];
    // Listedeki barkodun denk yazılışı: ekranda bulunmaz, sunucuya sorulur
    const y = yol === "kamera" ? okut("kod-02") : (assert.equal(await oku("kod-02"), "", "ses yanıtı bekler"), null);
    await otur();
    await bas(s, "data-tasi");
    sesler = [];
    b.ac();
    await otur();
    assert.deepEqual([sesler, metin(s, "data-tasima-hatasi")], [yol === "kamera" ? [] : ["okut_hata"], ALINMADI], yol);
    if (y) assert.deepEqual(await y, { tur: "ret", metin: ALINMADI });
    t.ac();
    await otur();
    assert.deepEqual([giden().at(-1), secili(s), metin(s, "data-tasima-hatasi")], [[null, 1, [[1, 10]]], {}, ALINMADI], yol);
    s.kaldir();
    cihaz.clear();
    [bulKapisi, tasimaKapisi] = [null, null];
  }
});

test("Nereden değişince, taşıma bitince ve reddedilince okutma kutusu odağı geri ister", async () => {
  stok[3] = { 1: 6 };
  const s = await ac({ depo: 1, kaynak: null, hedef: 2 });
  let once = odakAni(s);
  const artti = (ad: string) => {
    assert.ok(odakAni(s) > once, ad);
    once = odakAni(s);
  };
  const l = kapi();
  listeKapisi = l.soz;
  await yerSec(s, "nereden", 1);
  artti("seçilince, liste gelmeden");
  odaktaki = { ad: "kutu" };
  l.ac();
  await otur();
  assert.equal(odakAni(s), once, "odak yerindeyse liste gelince yeniden istemez");
  await cagir(s.bul((e) => "onAdet" in e.props)[0], "onAdet", 2);
  assert.equal(odakAni(s), once, "adet yazılırken istemez");
  await bas(s, "data-tasi");
  artti("taşıma bitti");
  await cagir(s.bul((e) => "onAdet" in e.props)[0], "onAdet", 2);
  ag = "ret";
  await bas(s, "data-tasi");
  artti("taşıma reddedildi");
});

test("liste gelince kutu odağı yalnız odak boşluktaysa ister: bu arada açılan seçici kapanmaz", async () => {
  stok[3] = { 1: 6 };
  const s = await ac({ depo: 1, kaynak: null, hedef: 2 });
  for (const [ad, sonda, ister] of [["Nereden'i yeniden açtı", { ad: "nereden" }, false], ["bastığı düğme kalktı", GOVDE, true], ["odak yok", null, true]] as const) {
    const l = kapi();
    listeKapisi = l.soz;
    odaktaki = { ad: "nereden" };
    await yerSec(s, "nereden", yerDegeri(s, "nereden") === 1 ? null : 1);
    const once = odakAni(s);
    odaktaki = sonda;
    l.ac();
    await otur();
    assert.equal(odakAni(s) > once, ister, ad);
  }
});

test("Nereden değişip listesi gelirken okutulan ürün eklenmiş görünmez, hata sesi verir", async () => {
  stok = { 1: { 0: 10 }, 2: { 1: 3 } };
  const s = await ac({ depo: 1, kaynak: null, hedef: 2 });
  const l = kapi();
  listeKapisi = l.soz;
  await yerSec(s, "nereden", 1);
  assert.equal(await oku("kod-2"), "okut_hata");
  assert.equal(metin(s, "data-tasima-hatasi"), ALINMADI);
  l.ac();
  await otur();
  assert.deepEqual(secili(s), {});
  assert.equal(await oku("kod-2"), "okut");
  assert.deepEqual(secili(s), { 2: 1 });
});

test("yanıtı gelmeyen taşıma ve yarım kalan seçim ekrandayken okutulan ürün hata sesi verir, sessizce kaybolmaz", async () => {
  const s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  await oku("kod-1");
  ag = "yazilmadi";
  await bas(s, "data-tasi");
  assert.equal(isaretli(s, "data-bekleyen-tasima").length, 1);
  assert.equal(await oku("kod-2"), "okut_hata");
  await bas(s, "data-tasimayi-yinele");
  await oku("kod-2");
  await otur(300);
  s.kaldir();
  const y = await ac({ depo: 1, kaynak: null, hedef: undefined });
  assert.equal(isaretli(y, "data-secim-taslagi").length, 1);
  assert.equal(await oku("kod-3"), "okut_hata");
  assert.match(metin(y, "data-tasima-hatasi"), /unfinished selection/);
  await bas(y, "data-taslagi-surdur");
  assert.deepEqual(secili(y), { 2: 4 });
});

test("60 okutmadan sonra sayfa yenilenince seçim kaynağı ve hedefiyle önerilir, artık burada olmayan ürün çıkar; önce karar verilir", async () => {
  stok = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i + 1, { 0: 5 }]));
  let s = await ac({ depo: 1, kaynak: null, hedef: 2 });
  for (let i = 1; i <= 60; i++) await okut(`kod-${i}`);
  s.kaldir();
  // Bu arada başkası birini taşıdı, birinin adedi azaldı
  stok[1] = { 0: 0, 1: 5 };
  stok[2] = { 0: 2, 1: 3 };
  s = await ac({});
  assert.match(metin(s, "data-secim-taslagi"), /No section → Shelf A2: 60 products/);
  assert.equal(isaretli(s, "data-tasima-listesi").length + isaretli(s, "data-tasi").length, 0, "karar verilmeden başka seçim yapılmaz");
  await bas(s, "data-taslagi-surdur");
  assert.deepEqual([yerDegeri(s, "nereden"), yerDegeri(s, "nereye"), Object.keys(secili(s)).length, secili(s)[2]], [null, 2, 59, 2]);
  assert.equal(metin(s, "data-tasima-bilgisi"), "1 product no longer here, left out of the selection");
  await bas(s, "data-tasi");
  assert.deepEqual([gonderilen.length, gonderilen[0].satirlar.length, cihaz.has("asilpos.bolum-secim:nairobi:1")], [1, 59, false]);
  s.kaldir();
  s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  assert.equal(isaretli(s, "data-secim-taslagi").length, 0, "taşınan seçim yeniden önerilmez");
});

test("yarım kalan seçim silinince kalkar ve bir daha önerilmez; hiçbir şey seçmeyen ekran başka sekmenin seçimini silmez", async () => {
  let s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  const bos = await ac({ depo: 1, kaynak: null, hedef: 2 });
  await cagir(s.bul((e) => "onAdet" in e.props)[0], "onAdet", 2);
  await yerSec(bos, "nereye", 1);
  s.kaldir();
  s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  await bas(s, "data-taslagi-sil");
  assert.deepEqual([secili(s), cihaz.has("asilpos.bolum-secim:nairobi:1")], [{}, false]);
});

test("yarım kalan seçim kör sayım ürünleri gizlerken sürdürülürse kaybolmaz: sayım bitince yeniden önerilir", async () => {
  let s = await ac({ depo: 1, kaynak: null, hedef: 2 });
  await okut("kod-1");
  await okut("kod-2");
  s.kaldir();
  gizli = true;
  s = await ac({});
  await bas(s, "data-taslagi-surdur");
  await otur();
  assert.deepEqual(secili(s), {});
  s.kaldir();
  gizli = false;
  s = await ac({});
  assert.match(metin(s, "data-secim-taslagi"), /No section → Shelf A2: 2 products/);
  await bas(s, "data-taslagi-surdur");
  assert.deepEqual(secili(s), { 1: 10, 2: 4 });
});

test("başka bölümdeki ürün okutulunca buraya alınır: hedef seçilince, yazılan adetle; ekrandaki seçim durur, geri alınır", async () => {
  stok[3] = { 1: 6 };
  const s = await ac({ depo: 1, kaynak: null });
  await okut("kod-1");
  await okut("kod-3");
  assert.match(metin(s, "data-burada-yok"), /Product 3/);
  const al = () => s.bul((e) => "onAl" in e.props);
  assert.deepEqual(al().map((e) => [e.props.bolum, e.props.enCok, e.props.ilkAdet, e.props.hedefsiz]), [["Shelf A1", 6, 6, true]]);
  await yerSec(s, "nereye", 2);
  await cagir(al()[0], "onAl", 4);
  assert.deepEqual([giden(), secili(s), stok[3]], [[[1, 2, [[3, 4]]]], { 1: 10 }, { 1: 2, 2: 4 }]);
  await bas(s, "data-tasimayi-geri-al");
  assert.deepEqual([stok[3], secili(s)], [{ 1: 6, 2: 0 }, { 1: 10 }]);
  // Zaten hedefte duran ürün için öneri yok
  await yerSec(s, "nereye", 1);
  await bas(s, "data-secimi-sil");
  await okut("kod-3");
  assert.equal(al().length, 0);
});

test("raf notu: sayılanlar seçili gelir, süzgeç değişince değişir; kişinin seçimi değişmez, sayılanlar düğmeyle eklenir", async () => {
  yerlesim = {
    1: { tur: "tek", yerler: [{ yer: "n:a1", adet: 7 }], sayimlar: [12], sec: 7 },
    2: { tur: "tek", yerler: [{ yer: "s:12", adet: 4 }], sayimlar: [12], sec: 4 },
    3: { tur: "cok", yerler: [{ yer: "n:a1", adet: 4 }, { yer: "n:a2", adet: 2 }], sayimlar: [12], sec: 0 },
  };
  const s = await ac({ depo: 1, kaynak: null, hedef: 1, not: "a-1" });
  assert.deepEqual([secili(s), metin(s, "data-yer-pulu")], [{ 1: 7 }, ""]);
  assert.equal(isaretli(s, "data-yer-pulu")[0].props.ad, "A1");
  assert.equal(isaretli(s, "data-cok-yerli-urunler").length, 1);
  assert.equal(cihaz.has("asilpos.bolum-secim:nairobi:1"), false, "kendiliğinden seçilen saklanmaz");
  await bas(s, "data-suz");
  assert.deepEqual((s.bul((e) => "data-sayim-suzgeci" in e.props)[0].props.secenekler as { ad: string }[]).map((x) => x.ad), ["24 December · Njeri · 3 products (Count #12)"]);
  await suzgecSec(s, "data-sayim-suzgeci", "12");
  assert.deepEqual(secili(s), { 2: 4 });
  await cagir(isaretli(s, "data-yer-pulu")[0], "onKaldir");
  assert.deepEqual([secili(s), s.bul((e) => "onAdet" in e.props).length], [{}, 3]);
  await cagir(s.bul((e) => "onAdet" in e.props)[1], "onAdet", 1);
  await suzgecSec(s, "data-raf-suzgeci", "n:a1");
  await bas(s, "data-sayilani-sec", 1);
  await suzgecSec(s, "data-raf-suzgeci", "");
  assert.deepEqual(secili(s), { 1: 7, 2: 1 });
});

test("birden çok yere yerleştirme: bölüm başına bir taşıma, biri reddedilirse sonrakiler gitmez; seçim durur, hepsi birden geri alınır", async () => {
  yerlesim = { 3: { tur: "cok", yerler: [{ yer: "n:a1", adet: 4 }, { yer: "n:a2", adet: 2 }], sayimlar: [12], sec: 0 } };
  const s = await ac({ depo: 1, kaynak: null, hedef: 1, not: "A1" });
  const yerlestir = (l: { bolumId: number; adet: number }[]) => cagir(s.bul((e) => "onYerlestir" in e.props)[0], "onYerlestir", l);
  ag = "ret";
  await yerlestir([{ bolumId: 1, adet: 4 }, { bolumId: 2, adet: 2 }]);
  assert.equal(gonderilen.length, 0);
  ag = "yazildi";
  await yerlestir([{ bolumId: 1, adet: 4 }, { bolumId: 2, adet: 2 }]);
  await bas(s, "data-tasimayi-yinele");
  assert.deepEqual([giden(), new Set(gonderilen.map((g) => g.islemId)).size], [[[null, 1, [[3, 4]]], [null, 2, [[3, 2]]]], 2]);
  assert.equal(metin(s, "data-tasima-bilgisi"), "6 moved");
  await bas(s, "data-tasimayi-geri-al");
  assert.deepEqual(stok[3], { 0: 6, 1: 0, 2: 0 });
});

test("birden çok yere yerleştirme: yanıt gelmeden sayfa yenilenirse yeniden denenince kalan yerler de gider, her biri bir kez", async () => {
  yerlesim = { 3: { tur: "cok", yerler: [{ yer: "n:a1", adet: 4 }, { yer: "n:a2", adet: 2 }], sayimlar: [12], sec: 0 } };
  let s = await ac({ depo: 1, kaynak: null, hedef: 1, not: "A1" });
  ag = "yazildi";
  await cagir(s.bul((e) => "onYerlestir" in e.props)[0], "onYerlestir", [{ bolumId: 1, adet: 4 }, { bolumId: 2, adet: 2 }]);
  s.kaldir();
  s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  await bas(s, "data-tasimayi-yinele");
  await otur();
  assert.deepEqual([giden(), stok[3], metin(s, "data-tasima-bilgisi")], [[[null, 1, [[3, 4]]], [null, 2, [[3, 2]]]], { 0: 0, 1: 4, 2: 2 }, "6 moved"]);
  assert.equal([...cihaz.keys()].filter((k) => /tasima/.test(k)).length, 0, "bekleyen kayıt kalmaz");
});

test("birden çok yerli ürün: sayılanlar ve aynı adlı bölümler dolu gelir; toplamı bölümsüzü geçerse taşıma önerilmez", async () => {
  const urun = (adet: number) => ({ id: 3, ad: "Product 3", nitelikler: [], sku: null, barkod: null, kategoriYolu: null, adet, yerlesim: { tur: "cok" as const, yerler: [{ yer: "n:shelf a1", adet: 6 }, { yer: "n:b7", adet: 4 }], sayimlar: [1], sec: 0 } });
  const giden2: unknown[] = [];
  const ciz = (adet: number) => sahne(CokYerliUrun, { x: urun(adet), yerAdi: (y: string) => y.slice(2), bolumler: [{ id: 1, ad: "Shelf A1", arsiv: false }, { id: 2, ad: "Shelf A2", arsiv: false }], kapali: false, dil: "en", onYerlestir: (l: unknown) => void giden2.push(l) });
  const s = ciz(10);
  const dugme = () => isaretli(s, "data-yerlestir")[0];
  assert.deepEqual([dugme().props["data-yerlestir"], dugme().props.disabled, isaretli(s, "data-yer-bolumu").map((e) => e.props.value)], [10, true, ["1", ""]]);
  await cagir(isaretli(s, "data-yer-bolumu")[1], "onChange", { target: { value: "2" } });
  await cagir(dugme(), "onClick");
  await cagir(isaretli(s, "data-yer-bolumu")[1], "onChange", { target: { value: "1" } });
  await cagir(dugme(), "onClick");
  assert.deepEqual(giden2, [[{ bolumId: 1, adet: 6 }, { bolumId: 2, adet: 4 }], [{ bolumId: 1, adet: 10 }]]);
  await cagir(isaretli(s, "data-yer-adedi")[0], "onChange", { target: { value: "7" } });
  assert.equal(dugme().props.disabled, true, "toplam 11, burada 10");
  await cagir(isaretli(s, "data-yer-adedi")[0], "onChange", { target: { value: "8680000000013" } });
  assert.equal(isaretli(s, "data-yer-adedi")[0].props.value, 7, "kutuya düşen barkod adet sayılmaz");
  const az = ciz(4);
  assert.equal(isaretli(az, "data-yerlestir").length + isaretli(az, "data-yer-adedi").length, 0);
  assert.match(metin(az, "data-cok-yerli-sigmaz"), /4 on record, 10 counted/);
});

test("arama eşanlamlıları sunucuya sorar, yalnız kaynaktaki ürünü ekler; Türkçe mağazada sorulmaz", async () => {
  const yaz = async (s: S, v: string) => {
    await cagir(isaretli(s, "data-tasima-ara")[0], "onChange", { target: { value: v } });
    await otur(90);
  };
  const gorunen = (s: S) => s.bul((e) => "onAdet" in e.props).map((e) => (e.props.x as { id: number }).id);
  let s = await ac({ depo: 1, kaynak: null, hedef: 1 }, { esanlamli: true });
  await yaz(s, "towel");
  assert.deepEqual([aranan, gorunen(s)], [["towel"], [2]]);
  await yaz(s, "Product 3");
  assert.deepEqual(gorunen(s), [2, 3]);
  s.kaldir();
  s = await ac({ depo: 1, kaynak: null, hedef: 1 });
  await yaz(s, "towel");
  assert.deepEqual([aranan.length, gorunen(s)], [2, []]);
});

test("birden çok bölüm: numaralı adlar listeye eklenir, var olan atlanır; yanıt gelmezse yazılanlar kalır", async () => {
  const s = sahne(TopluEkle, { sube: "nairobi", depo: 1, dil: "en", mevcut: [{ ad: "Shelf A2" }], okutma: null });
  await bas(s, "data-toplu-ac");
  const yaz = (ad: string, v: string) => cagir(isaretli(s, "data-numara").find((e) => e.props["data-numara"] === ad), "onChange", { target: { value: v } });
  assert.equal(isaretli(s, "data-toplu-kaydet")[0].props.disabled, true);
  const sayiKutusu = (ad: string) => isaretli(s, "data-numara").find((e) => e.props["data-numara"] === ad);
  await yaz("bas", "Shelf A");
  await yaz("ilk", "1");
  await yaz("son", "10");
  assert.equal(sayiKutusu("son")?.props.value, "10");
  await bas(s, "data-numarali-ekle", 10);
  assert.equal(isaretli(s, "data-toplu-kaydet")[0].props["data-toplu-kaydet"], 9);
  topluAg = true;
  const form = () => s.bul((e) => e.type === "form")[0];
  await cagir(form(), "onSubmit", { preventDefault() {} });
  assert.equal(isaretli(s, "data-toplu-hatasi").length, 1);
  topluAg = false;
  await cagir(form(), "onSubmit", { preventDefault() {} });
  assert.deepEqual([toplu.length, toplu[1].adlar.length, isaretli(s, "data-toplu-acilan")[0].props["data-toplu-acilan"], isaretli(s, "data-toplu-adlar")[0].props.value], [2, 9, 9, ""]);
});

const DORT = [1, 2, 3, 4].map((id) => ({ id, ad: `Shelf A${id}`, arsiv: false }));
const depoda = (bolumler = DORT) => ({ depolar: [{ id: 1, ad: "Back room", arsiv: false, bolumler }] });
/** Yer seçiminin seçilemeyen seçenekleri */
const kapaliYerler = (s: Sahne<Props>, id: "nereden" | "nereye") => [...renderToStaticMarkup(s.tek((e) => e.props.id === id && "onSec" in e.props)).matchAll(/<option([^>]*)>([^<]*)</g)].filter((x) => x[1].includes("disabled")).map((x) => x[2]);
const okutmaKapali = (s: Sahne<Props>) => s.tek((e) => "kameraGorunumu" in e.props).props.disabled;
const seritler = (s: S) => s.bul((e) => e.props.ton === "warn").map((e) => String(e.props.children));

test("bölüm sayımı sürerken yetkili: sayılan bölümler ve Bölümsüz seçilemez ve kapalıdır, öteki bölümler arasında taşınır; şerit sayıma bağlar", async () => {
  stok = { 1: { 0: 10, 1: 5, 3: 4 }, 3: { 1: 6, 2: 2, 4: 1 } };
  sayim = { id: 41, bolumler: [1, 2] };
  const s = await ac({ depo: 1, kaynak: null }, depoda());
  const en = depoBolumuMetinleri("en");
  assert.deepEqual([kapaliYerler(s, "nereden"), kapaliYerler(s, "nereye")], [["No section", "Shelf A1 (in the count)", "Shelf A2 (in the count)"], ["No section", "Shelf A1 (in the count)", "Shelf A2 (in the count)"]]);
  assert.deepEqual([seritler(s), isaretli(s, "data-acik-sayima-git").map((e) => e.props.href)], [[en.hata.bolum_sayimda], ["/panel/magaza/sayim/41"]]);
  assert.deepEqual([isaretli(s, "data-tasi")[0].props.disabled, okutmaKapali(s)], [true, false]);
  assert.deepEqual(await okut("kod-1"), { tur: "ret", metin: en.hata.bolum_sayimda });
  await yerSec(s, "nereden", 3);
  await yerSec(s, "nereye", 4);
  await okut("kod-1");
  assert.deepEqual(secili(s), { 1: 1 });
  // Sayılan bölümde duran ürün oradan alınmaz: öteki paylar önerilmez
  await okut("kod-3");
  assert.equal(s.bul((e) => "onAl" in e.props).length, 0);
  await bas(s, "data-tasi");
  assert.deepEqual(giden(), [[3, 4, [[1, 1]]]]);
  // Bu arada sayıma eklenen bölüm: sunucu reddeder, liste yeniden okununca yer kapanır, seçim ve cihazdaki kaydı silinir
  await okut("kod-1");
  sayim = { id: 41, bolumler: [1, 2, 4] };
  [ag, retMetni] = ["ret", BOLUM_SAYIMDA_BOLUM];
  await bas(s, "data-tasi");
  assert.deepEqual([isaretli(s, "data-tasi")[0].props.disabled, kapaliYerler(s, "nereye").length, secili(s)], [true, 5, {}]);
  assert.equal(metin(s, "data-tasima-hatasi"), `${en.hata.bolum_sayimda}. ${en.tasima.secimSilindi}`);
  await otur(300);
  assert.deepEqual([...cihaz.keys()].filter((k) => k.startsWith("asilpos.bolum-secim")), []);
  // Sayım bitti: eski seçim geri gelmez
  sayim = null;
  s.kaldir();
  const y = await ac({ depo: 1, kaynak: 3, hedef: 4 }, depoda());
  assert.deepEqual([isaretli(y, "data-secim-taslagi").length, secili(y)], [0, {}]);
});

test("başka nedenle reddedilen taşımada seçim ve cihazdaki kaydı durur", async () => {
  stok = { 1: { 3: 4 } };
  sayim = { id: 41, bolumler: [1] };
  const s = await ac({ depo: 1, kaynak: 3, hedef: 4 }, depoda());
  await okut("kod-1");
  [ag, retMetni] = ["ret", "Kasa depo dağılımını henüz bildirmedi"];
  await bas(s, "data-tasi");
  await otur(300);
  assert.deepEqual([secili(s), metin(s, "data-tasima-hatasi"), cihaz.has("asilpos.bolum-secim:nairobi:1")], [{ 1: 1 }, "The till hasn't reported stock per stockroom yet", true]);
});

test("yarım kalan seçimin yeri bu arada sayıma girdiyse sürdürünce silinir ve söylenir; sayımda değilse sürer", async () => {
  stok = { 1: { 3: 4 } };
  const en = depoBolumuMetinleri("en");
  for (const [bolumler, beklenen, hata] of [[[1, 4], {}, en.tasima.secimSilindi], [[1, 2], { 1: 1 }, ""]] as const) {
    sayim = null;
    cihaz.clear();
    let s = await ac({ depo: 1, kaynak: 3, hedef: 4 }, depoda());
    await okut("kod-1");
    await otur(300);
    s.kaldir();
    sayim = { id: 41, bolumler };
    s = await ac({ depo: 1, kaynak: null }, depoda());
    await bas(s, "data-taslagi-surdur");
    assert.deepEqual([secili(s), metin(s, "data-tasima-hatasi"), isaretli(s, "data-tasima-bilgisi").length], [beklenen, hata, 0]);
    await otur(300);
    assert.equal(cihaz.has("asilpos.bolum-secim:nairobi:1"), hata === "");
    s.kaldir();
  }
});

test("tam sayımda ve sayan kişide deponun tamamı kapalı: bugünkü cümle, yerlerden hangisinin sayıldığı ayrıca yazmaz; bağlantı durur", async () => {
  sayim = { id: 42, bolumler: null };
  gizli = true;
  for (const kaynak of [null, 1, 3]) {
    const s = await ac({ depo: 1, kaynak, hedef: 4 }, depoda());
    assert.deepEqual([seritler(s), kapaliYerler(s, "nereden"), isaretli(s, "data-tasi").length, isaretli(s, "data-acik-sayima-git").length, okutmaKapali(s)], [["A count is open: move stock after the count"], [], 0, 1, true]);
    s.kaldir();
  }
});

const SAYILDI = () => {
  const en = depoBolumuMetinleri("en");
  return `${en.hata.bolum_sayildi}. ${en.tasima.secimSayildi}`;
};

test("seçim, ilk ürünü seçilirken görünen listenin anını taşır: liste yenilense, sayfa kapanıp sürdürülse de değişmez; silinince yenisi", async () => {
  stok = { 1: { 3: 4 }, 2: { 3: 5 } };
  let s = await ac({ depo: 1, kaynak: 3, hedef: 4 }, depoda());
  await okut("kod-1");
  ag = "ret";
  await bas(s, "data-tasi");
  assert.ok(dakika > 1, "liste yeniden okundu");
  await okut("kod-2");
  await otur(300);
  s.kaldir();
  s = await ac({ depo: 1, kaynak: null }, depoda());
  await bas(s, "data-taslagi-surdur");
  await bas(s, "data-tasi");
  assert.deepEqual([giden(), gonderilen[0].okundu], [[[3, 4, [[1, 1], [2, 1]]]], saat(1)]);
  await bas(s, "data-tasimayi-geri-al");
  assert.deepEqual([giden()[1].slice(0, 2), gonderilen[1].okundu], [[4, 3], saat(1)], "geri alma taşımanın anını taşır");
  const simdiki = saat(dakika);
  await okut("kod-1");
  await bas(s, "data-tasi");
  assert.equal(gonderilen[2].okundu, simdiki, "yeni seçim yeni an");
  s.kaldir();
  // Seçimden ayrı taşıma o an ekrandaki listenin anıyla gider
  stok[3] = { 1: 6 };
  s = await ac({ depo: 1, kaynak: 3, hedef: 4 }, depoda());
  await okut("kod-3");
  const ek = saat(dakika);
  await cagir(s.bul((e) => "onAl" in e.props)[0], "onAl", 4);
  assert.equal(gonderilen[3].okundu, ek);
});

test("seçilen bölüm bu arada sayılıp uygulandıysa taşıma reddedilir: seçim ve cihazdaki kaydı silinir, mal eski yerindeyse yeniden okutulur", async () => {
  stok = { 1: { 3: 4 } };
  const s = await ac({ depo: 1, kaynak: 3, hedef: 4 }, depoda());
  await okut("kod-1");
  [ag, retMetni] = ["ret", BOLUM_SAYILDI];
  await bas(s, "data-tasi");
  assert.deepEqual([secili(s), metin(s, "data-tasima-hatasi")], [{}, SAYILDI()]);
  await otur(300);
  assert.equal(cihaz.has("asilpos.bolum-secim:nairobi:1"), false);
  assert.equal(isaretli(s, "data-secim-taslagi").length, 0);
});

test("reddedilen geri alma seçimden söz etmez; reddedilen buraya alma ekrandaki seçimi silmez", async () => {
  const en = depoBolumuMetinleri("en");
  for (const [ret, kod] of [[BOLUM_SAYIMDA_BOLUM, "bolum_sayimda"], [BOLUM_SAYILDI, "bolum_sayildi"]] as const) {
    stok = { 1: { 3: 4 }, 3: { 1: 6 } };
    const s = await ac({ depo: 1, kaynak: 3, hedef: 4 }, depoda());
    await okut("kod-1");
    await bas(s, "data-tasi");
    [ag, retMetni] = ["ret", ret];
    await bas(s, "data-tasimayi-geri-al");
    assert.equal(metin(s, "data-tasima-hatasi"), `${en.hata[kod]}. ${en.tasima.geriAlinmadi}`);
    await okut("kod-1");
    await okut("kod-3");
    [ag, retMetni] = ["ret", ret];
    await cagir(s.bul((e) => "onAl" in e.props)[0], "onAl", 4);
    assert.deepEqual([secili(s), metin(s, "data-tasima-hatasi")], [{ 1: 1 }, en.hata[kod]]);
    s.kaldir();
    cihaz.clear();
  }
});

test("bütün bölümler sayımdayken sayım bitince açık ekran Yenile ile açılır; Nereden boşken de; kasayı bekleyen belge şeridi durur", async () => {
  stok = { 1: { 3: 4 } };
  [sayim, bekleyenBelge] = [{ id: 41, bolumler: [1, 2, 3, 4] }, 2];
  for (const kaynak of [3, undefined]) {
    sayim = { id: 41, bolumler: [1, 2, 3, 4] };
    const s = await ac({ depo: 1, kaynak: 3, hedef: 4 }, depoda());
    assert.equal(isaretli(s, "data-kasayi-bekleyen").length, 1);
    if (kaynak === undefined) await yerSec(s, "nereden", undefined);
    assert.equal(kapaliYerler(s, "nereden").length, 5);
    await okut("kod-1").catch(() => null);
    sayim = null;
    await bas(s, "data-sayimi-yenile");
    assert.deepEqual([kapaliYerler(s, "nereden"), isaretli(s, "data-acik-sayim").length, metin(s, "data-tasima-hatasi"), yerDegeri(s, "nereden")], [[], 0, "", kaynak]);
    s.kaldir();
  }
});

test("düzeltmenin kendi seçimi sayımın reddiyle silinmez, Yenile'den sonra da durur; eksiğin üstüne çıkarılan adet silinir", async () => {
  const en = depoBolumuMetinleri("en");
  stok = { 1: { 1: 2, 3: 14 } };
  duzeltilen = { id: 1, ad: "Product 1", eksik: 2, bolumler: [{ id: 3, ad: "Shelf A3", adet: 14 }] };
  const s = await ac({ depo: 1, kaynak: 3, hedef: null, urun: 1, adet: 2 }, { ...depoda(), urun: duzeltilen });
  sayim = { id: 41, bolumler: [2] };
  [ag, retMetni] = ["ret", BOLUM_SAYIMDA_BOLUM];
  await bas(s, "data-tasi");
  assert.deepEqual([secili(s), metin(s, "data-tasima-hatasi")], [{ 1: 2 }, en.hata.bolum_sayimda]);
  sayim = null;
  await bas(s, "data-sayimi-yenile");
  assert.deepEqual(secili(s), { 1: 2 });
  // Eksik 2 iken 10 yazıldı: fazlası düzeltme değil, sayılan bölümden ikinci kez çıkardı
  await cagir(s.bul((e) => "onAdet" in e.props)[0], "onAdet", 10);
  sayim = { id: 42, bolumler: [3] };
  [ag, retMetni] = ["ret", BOLUM_SAYIMDA_BOLUM];
  await bas(s, "data-tasi");
  assert.deepEqual([secili(s), metin(s, "data-tasima-hatasi")], [{}, `${en.hata.bolum_sayimda}. ${en.tasima.secimSilindi}`]);
});

test("düzeltmede eksiğin üstüne çıkarılan adet, liste sayımla yeniden okununca da silinir", async () => {
  stok = { 1: { 1: 2, 3: 14 } };
  duzeltilen = { id: 1, ad: "Product 1", eksik: 2, bolumler: [{ id: 3, ad: "Shelf A3", adet: 14 }] };
  const s = await ac({ depo: 1, kaynak: 3, hedef: null, urun: 1, adet: 2 }, { ...depoda(), urun: duzeltilen });
  await cagir(s.bul((e) => "onAdet" in e.props)[0], "onAdet", 10);
  sayim = { id: 42, bolumler: [3] };
  ag = "ret";
  await bas(s, "data-tasi");
  assert.deepEqual([secili(s), metin(s, "data-tasima-hatasi")], [{}, depoBolumuMetinleri("en").tasima.secimSilindi]);
});

test("cihazda anı yazılmamış eski seçim: sürdürülünce kaydedildiği an gider, yeni okunan listeninki değil", async () => {
  stok = { 1: { 3: 4 } };
  const an = Date.now() - 3_600_000;
  cihaz.set("asilpos.bolum-secim:nairobi:1", JSON.stringify({ depoId: 1, kaynak: 3, hedef: 4, secim: [[1, 2]], an }));
  const s = await ac({ depo: 1, kaynak: null }, depoda());
  await bas(s, "data-taslagi-surdur");
  await bas(s, "data-tasi");
  assert.equal(gonderilen[0].okundu, new Date(an).toISOString());
});

test("düzeltme sayfasında başka ürün seçiliyse sayıma giren yer onu da düşürür; düzeltilen ürünün kendi seçimi durur", async () => {
  stok = { 1: { 1: 2, 3: 4 }, 2: { 3: 5 } };
  const urun = { id: 1, ad: "Product 1", eksik: 2, bolumler: [{ id: 3, ad: "Shelf A3", adet: 4 }] };
  const s = await ac({ depo: 1, kaynak: 3, hedef: null, urun: 1, adet: 2 }, { ...depoda(), urun });
  assert.deepEqual(secili(s), { 1: 2 });
  sayim = { id: 41, bolumler: [2] };
  ag = "ret";
  await bas(s, "data-tasi");
  assert.deepEqual(secili(s), { 1: 2 }, "Bölümsüz'ü kapatan sayım düzeltmenin seçimini düşürmez");
  sayim = null;
  await bas(s, "data-sayimi-yenile");
  await cagir(s.bul((e) => "onAdet" in e.props)[0], "onAdet", 0);
  await yerSec(s, "nereye", 4);
  await okut("kod-2");
  assert.deepEqual(secili(s), { 2: 1 });
  sayim = { id: 41, bolumler: [1, 4] };
  ag = "ret";
  await bas(s, "data-tasi");
  assert.deepEqual([secili(s), metin(s, "data-tasima-hatasi")], [{}, depoBolumuMetinleri("en").tasima.secimSilindi]);
});
