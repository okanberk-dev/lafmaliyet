// Ürünün yeri ekranda (src/components/magaza/urun-yeri.tsx, urun-bul-ekrani.tsx; docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer),
// kanca sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucu eylemleri benzetim.
// - her yerin kendi "Düzelt"i; yeri yazmayan yer için "Yer yaz", yeri seçilir; adlı bölümü yazan depo ikisinde de yok;
// - pencere bütün rafları dolu getirir, bütün listeyi gönderir; hata pencerede kalır, yazılan silinmez; Enter kaydetmez;
// - pencere açıkken okuyucunun okuttuğu aranmaz, sesi ve titreşimi de yok; kapanınca okutma yine aranır.
// Sunucunun kuralları: tests/raf-yeri-db.test.ts. Çalıştırma: npx tsx --test tests/urun-yeri-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ComponentProps, Context, ReactElement } from "react";

import type { RafYeri } from "../src/lib/perakende/raf-yeri";
import type { StokGorunumu } from "../src/lib/perakende/urun-ekrani";

import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Oge = ReactElement<Record<string, unknown>>;
type Bul = typeof import("../src/components/magaza/urun-bul-ekrani");
type Yer = typeof import("../src/components/magaza/urun-yeri");
let ekran: Bul;
let yer: Yer;
let parca: typeof import("../src/components/magaza/urun-parcalari");

const AN = "2026-12-24T09:00:00.000Z";
const B = { dil: "en", yerel: "en-KE", saatDilimi: "Africa/Nairobi", paraBirimi: "KES" } as unknown as ComponentProps<Yer["UrunYeriPenceresi"]>["b"];
const DEPOLAR = [{ id: 5, ad: "Back room" }, { id: 6, ad: "Attic" }];
const kartOf = (id: number, raflar?: RafYeri[], stok: StokGorunumu = { durum: "gizli" } as StokGorunumu) =>
  ({ urun: { id, ad: `Duvet ${id}`, nitelikler: [], barkod: null, sku: null, vergiKodu: null, fiyat: 100, listeFiyati: null, satisBirimi: "adet", aktif: true, arsivlendi: null, grupKodu: null }, stok, ...(raflar ? { raflar } : {}), cesitler: [] }) as never;

let okuyucu: { onOkut: (x: { kod: string }) => void; onHata: (x: { kod: string }) => void; ses?: boolean; titresim?: boolean; etkin: boolean };
let sorulan: string[] = [];
let gonderilen: unknown[] = [];
let kart: unknown;
let yanit: () => Promise<unknown>;

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/magaza-urun.ts"), {
    magazaUrunBul: async (_s: string, kod: string) => (sorulan.push(kod), { ok: true, kart }),
    magazaUrunKarti: async () => ({ ok: true, kart }),
    magazaUrunAdlaBul: async () => ({ ok: false, kod: "genel", metin: "" }),
    magazaUrunYeriKaydet: async (sube: string, g: unknown) => (gonderilen.push([sube, g]), yanit()),
  });
  sahte(src("components/barkod/okutma-kutusu.tsx"), { OkutmaKutusu: () => null });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: typeof okuyucu) => void (okuyucu = o) });
  ekran = await import("../src/components/magaza/urun-bul-ekrani");
  yer = await import("../src/components/magaza/urun-yeri");
  parca = await import("../src/components/magaza/urun-parcalari");
});
beforeEach(() => {
  [sorulan, gonderilen, kart] = [[], [], null];
  yanit = async () => ({ ok: true, degisti: true, kart });
});

const otur = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 1));
};
const isaretli = <P,>(s: Sahne<P>, ad: string): Oge[] => s.bul((e) => ad in e.props);
const cagir = async (e: Oge | undefined, olay: string, ...arg: unknown[]) => {
  assert.ok(e, "öğe ekranda yok");
  assert.ok(!e.props.disabled, "öğe kapalı");
  (e.props[olay] as (...a: unknown[]) => void)(...arg);
  await otur();
};
type PencereProps = ComponentProps<Yer["UrunYeriPenceresi"]>;
const pencere = (p: Partial<PencereProps["p"]> = {}, ek: Partial<PencereProps> = {}) =>
  sahne<PencereProps>(yer.UrunYeriPenceresi, { subeId: "nairobi", b: B, p: { urunId: 1, ad: "Duvet 1", yerler: [{ depoId: null, depoAdi: null }], raflar: ["R1", "R4"], depolu: true, ...p }, onKapat: () => {}, onKaydedildi: () => {}, ...ek });
const kutular = (s: Sahne<PencereProps>) => isaretli(s, "data-yer-raf").map((e) => e.props.value);

test("pencere: bütün raflar dolu gelir, biri değişince bütün liste gider; Enter kaydetmez; hata pencerede, yazılan durur", async () => {
  let gelen: unknown = null;
  const s = pencere({}, { onKaydedildi: (k) => void (gelen = k) });
  assert.deepEqual(kutular(s), ["R1", "R4"]);
  assert.equal(yazi(isaretli(s, "data-yer-adi")[0]), "Shop floor");
  await cagir(isaretli(s, "data-yer-raf")[1], "onChange", { target: { value: "R2" } });
  let [engellendi, birakildi] = [false, false];
  await cagir(isaretli(s, "data-yer-raf")[1], "onKeyDown", { key: "Enter", nativeEvent: {}, preventDefault: () => (engellendi = true), currentTarget: { blur: () => (birakildi = true) } });
  assert.deepEqual([engellendi, birakildi, gonderilen.length], [true, true, 0]);
  await cagir(isaretli(s, "data-yer-raf-ekle")[0], "onClick");
  assert.deepEqual(kutular(s), ["R1", "R2", ""]);

  const kaydet = () => cagir(isaretli(s, "data-yer-kaydet")[0], "onClick");
  const { magazaHata } = await import("../src/lib/perakende/hata-metin");
  yanit = async () => ({ ok: false, kod: "genel", metin: magazaHata.tr.raf.cok(10) });
  await kaydet();
  assert.equal(yazi(isaretli(s, "data-yer-hatasi")[0]), magazaHata.en.raf.cok(10));
  assert.deepEqual([kutular(s), gelen], [["R1", "R2", ""], null]);
  kart = kartOf(1);
  yanit = async () => ({ ok: true, degisti: true, kart });
  await kaydet();
  assert.deepEqual(gonderilen.at(-1), ["nairobi", { urunId: 1, depoId: null, raflar: ["R1", "R2", ""] }]);
  assert.equal(gelen, kart);
});

test("yer yaz: birden çok yer varsa seçilir, önce Mağaza; en çok on kutu; deposu olmayan mağazada yer adı yazmaz", async () => {
  const s = pencere({ raflar: [], yerler: [{ depoId: null, depoAdi: null }, { depoId: 5, depoAdi: "Back room" }] });
  const secici = () => isaretli(s, "data-yer-secici")[0];
  assert.deepEqual([kutular(s), secici().props.value, yazi(secici())], [[""], "", "Shop floorBack room"]);
  await cagir(isaretli(s, "data-yer-raf")[0], "onChange", { target: { value: "R9" } });
  await cagir(secici(), "onChange", { target: { value: "5" } });
  await cagir(isaretli(s, "data-yer-kaydet")[0], "onClick");
  assert.deepEqual(gonderilen, [["nairobi", { urunId: 1, depoId: 5, raflar: ["R9"] }]]);
  await cagir(secici(), "onChange", { target: { value: "" } });
  await cagir(isaretli(s, "data-yer-kaydet")[0], "onClick");
  assert.deepEqual(gonderilen[1], ["nairobi", { urunId: 1, depoId: null, raflar: ["R9"] }]);

  const on = pencere({ raflar: Array.from({ length: 10 }, (_, i) => `R${i}`), depolu: false });
  assert.deepEqual([isaretli(on, "data-yer-raf-ekle")[0].props.disabled, isaretli(on, "data-yer-adi").length, isaretli(on, "data-yer-secici").length], [true, 0, 0]);
});

test("kart: her yerin kendi Düzelt'i, yeri yazmayan yerler için Yer yaz; adlı bölümü yazan depo seçilmez", async () => {
  const raflar: RafYeri[] = [{ depoId: null, depoAdi: null, raflar: ["Raf 3"], an: AN }, { depoId: 5, depoAdi: "Back room", raflar: ["R1", "R2", "R3", "R4"], an: AN }];
  const acilan: PencereProps["p"][] = [];
  const ciz = (k: never, depolar = DEPOLAR) => sahne(ekran.Kart, { kart: k, b: B, katalogYonet: false, kdvKodlu: false, depolar, onCesit: () => {}, onYer: (p) => void acilan.push(p) });
  const s = ciz(kartOf(1, raflar));
  const satirlar = sahne(parca.SonYer, s.tek((e) => "yerler" in e.props).props as unknown as ComponentProps<typeof parca.SonYer>);
  const dugmeler = isaretli(satirlar, "data-yer-duzelt");
  assert.deepEqual(dugmeler.map((e) => [yazi(e), e.props["aria-label"]]), [["Change", "Change: Raf 3"], ["Change", "Change: Back room: R1, R2, R3 +1"]]);
  await cagir(dugmeler[1], "onClick");
  assert.deepEqual([acilan[0].yerler.map((y) => y.depoId), acilan[0].raflar], [[5], ["R1", "R2", "R3", "R4"]], "pencerede rafların hepsi");
  await cagir(isaretli(s, "data-yer-yaz")[0], "onClick");
  assert.deepEqual([acilan[1].yerler, acilan[1].raflar], [[{ depoId: 6, depoAdi: "Attic" }], []]);

  // Yeri bilinmeyen ürün: Mağaza önce; bölümü yazan depo listede yok; bütün yerleri yazılıysa düğme yok
  const dagilim = { durum: "adet", miktar: 3, an: AN, dagilim: { magaza: 1, depolar: [{ id: 5, ad: "Back room", adet: 2, bolumler: [{ id: 9, ad: "Shelf A", adet: 2 }] }] } } as unknown as StokGorunumu;
  await cagir(isaretli(ciz(kartOf(2, undefined, dagilim)), "data-yer-yaz")[0], "onClick");
  assert.deepEqual(acilan[2].yerler.map((y) => y.depoId), [null, 6]);
  assert.equal(isaretli(ciz(kartOf(1, [raflar[0]]), []), "data-yer-yaz").length, 0);
});

test("pencere açıkken okutulan aranmaz ve ses çıkarmaz; kaydedince kart yenilenir, okutma yine çalışır", async () => {
  const yerel = globalThis as { document?: unknown };
  const eski = yerel.document;
  yerel.document = { querySelector: () => null };
  try {
    const s = sahne(ekran.UrunBulEkrani, { subeId: "nairobi", kisiId: 1, b: B, katalogYonet: false, okuyucu: true, kdvKodlu: false, depolar: DEPOLAR }, { baglam: new Map([[AppRouterContext as Context<unknown>, { push() {} }]]) });
    const kartta = () => s.bul((e) => "onYer" in e.props)[0];
    const acik = () => s.bul((e) => "onKaydedildi" in e.props)[0] as ReactElement<PencereProps> | undefined;
    kart = kartOf(1);
    okuyucu.onOkut({ kod: "8680000000013" });
    await otur();
    assert.deepEqual([sorulan, okuyucu.ses], [["8680000000013"], true]);
    (kartta().props.onYer as (p: PencereProps["p"]) => void)({ urunId: 1, ad: "Duvet 1", yerler: [{ depoId: null, depoAdi: null }], raflar: [], depolu: false });
    await otur();
    assert.ok(acik());
    kart = kartOf(2);
    okuyucu.onOkut({ kod: "8680000000020" });
    okuyucu.onHata({ kod: "8680000000021" });
    await otur();
    assert.deepEqual([sorulan.length, okuyucu.ses, okuyucu.titresim, okuyucu.etkin], [1, false, false, true], "kanca açık, sonucu yok sayılır");
    const yeni = kartOf(1, [{ depoId: null, depoAdi: null, raflar: ["R2"], an: AN }]);
    acik()!.props.onKaydedildi(yeni);
    await otur();
    assert.deepEqual([kartta().props.kart, acik()], [yeni, undefined]);
    okuyucu.onOkut({ kod: "8680000000020" });
    await otur();
    assert.equal((kartta().props.kart as { urun: { id: number } }).urun.id, 2);
  } finally {
    yerel.document = eski;
  }
});
