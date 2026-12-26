// Raf notlarının toplu işleri ekranda (src/components/magaza/raf-notu-listesi.tsx; docs/MAGAZA-STOK.md › Raf notları), kanca
// sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucu eylemleri benzetim.
// - transferde: çıktığı yerde stoğu kalan ürün işaretsiz gelir, gönderilen yalnız işaretlilerdir, hata pencerede kalır;
// - uzun listede ilk yüz satır çizilir, seçim listenin tamamınındır;
// - uygulanmış sayımda: raf seçilince o raftaki ürünler hepsi işaretli gelir, Enter kaydetmez, okutulan barkod yazılmaz;
// - sayım ekranında: uzun aradan sonra kutu boş, eski raf ilk düğme; düğmeye dokununca hemen gelen okutma o rafa yazılır.
// Sunucunun kuralları: tests/raf-yeri-db.test.ts. Çalıştırma: npx tsx --test tests/raf-notu-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createContext, type ComponentProps, type Context, type ReactElement } from "react";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import type { TasinacakNot } from "../src/server/perakende/raf-notlari";

import { sahne, sahteOrtam, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Oge = ReactElement<Record<string, unknown>>;
type Modul = typeof import("../src/components/magaza/raf-notu-listesi");
let modul: Modul;
let sayim: typeof import("../src/components/magaza/sayim-raf-notu");
let ekran: typeof import("../src/components/magaza/sayim-ekrani");

let liste: TasinacakNot[] = [];
let yanit: () => Promise<unknown>;
let gonderilen: unknown[] = [];
let yenilendi = 0;
let okuyucu: { onOkut: (x: { kod: string }) => unknown; etkin: boolean; ses?: boolean; titresim?: boolean };
/** Telefonun deposu: sayımın kuyruğu */
const depo = new Map<string, unknown>();
/** Telefonun kuyruğu bu söz tutulunca açılır (yavaş telefon) */
let depoAcilisi: Promise<void> = Promise.resolve();
const DEPO = {
  oku: async (k: string) => depo.get(k),
  yaz: async (k: string, v: unknown) => void depo.set(k, v),
  degistir: async (k: string, fn: (v: unknown) => unknown) => (depo.set(k, fn(depo.get(k))), depo.get(k)),
};
const yerel = new Map<string, string>();

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/magaza-urun.ts"), {
    magazaRafNotlari: async () => ({ ok: true, urunler: liste }),
    magazaRafNotlariniTasi: async (...a: unknown[]) => (gonderilen.push(a), yanit()),
    magazaSayimRafNotlari: async () => ({ ok: true, raflar: ["R1", "R 4"], urunler: [not(1, { raflar: ["r1", "R4"] }), not(2), not(3, { raflar: ["R4"] })] }),
    magazaSayimRafNotunuDegistir: async (...a: unknown[]) => (gonderilen.push(a), yanit()),
  });
  sahte(src("server/actions/magaza-depo-bolumu.ts"), {});
  sahte(src("server/actions/stok-belgesi.ts"), {});
  sahte(src("components/barkod/okutma-kutusu.tsx"), { OkutmaKutusu: () => null, OkunamayanKod: createContext(null) });
  sahte(src("components/barkod/use-barkod-okuyucu.ts"), { useBarkodOkuyucu: (o: typeof okuyucu) => void (okuyucu = o) });
  sahte(src("components/magaza/sayim-depo.ts"), { cihazKimligi: () => "tel-0123456789abcdef0001", depoAc: async () => (await depoAcilisi, DEPO) });
  sahte(src("components/magaza/sayim-gonder.ts"), { sayimIstegi: async () => ({ ok: false, status: 503, headers: new Headers() }) });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => yerel.get(k) ?? null, setItem: (k: string, v: string) => void yerel.set(k, v) } });
  modul = await import("../src/components/magaza/raf-notu-listesi");
  sayim = await import("../src/components/magaza/sayim-raf-notu");
  ekran = await import("../src/components/magaza/sayim-ekrani");
});
beforeEach(() => {
  [gonderilen, yenilendi, liste] = [[], 0, []];
  yanit = async () => ({ ok: true, urun: 1 });
  yerel.clear();
  depo.clear();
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
const not = (urunId: number, ek: Partial<TasinacakNot> = {}): TasinacakNot => ({ urunId, ad: `Duvet ${urunId}`, nitelik: "Beige", raflar: ["R1"], ...ek });
const baglam = () => ({ baglam: new Map<Context<unknown>, unknown>([[AppRouterContext as Context<unknown>, { refresh: () => void yenilendi++ }]]) });
type Liste = ComponentProps<Modul["RafNotuListesi"]>;
/** Penceredeki listenin kendi sahnesi: pencerenin o anki verisiyle */
const listesi = <P,>(s: Sahne<P>) => sahne<Liste>(modul.RafNotuListesi, s.tek((e) => "secili" in e.props && "urunler" in e.props).props as unknown as Liste);

test("transfer: stoğu kalan ürün işaretsiz gelir ve nedeni yazar; yalnız işaretliler gider; hata pencerede, sonuç sayfada", async () => {
  liste = [not(1), not(2, { kaynaktaStok: true }), not(3, { fazla: true, nitelik: "" })];
  const s = sahne(modul.RafNotlariniTasi, { belgeId: 12, n: 3, dil: "en" as const }, baglam());
  const dugme = isaretli(s, "data-raf-notlarini-tasi")[0];
  assert.equal(yazi(dugme), "Move the shelf notes too (3 products)");
  await cagir(dugme, "onClick");
  const l = () => listesi(s);
  assert.deepEqual(isaretli(l(), "data-raf-notu").map((e) => [e.props["data-raf-notu"], e.props.checked]), [[1, true], [2, false], [3, true]]);
  const metin = yazi(isaretli(l(), "data-raf-notlari")[0]);
  assert.match(metin, /Still in stock at the source/);
  assert.match(metin, /Up to 10 shelves are kept/);
  assert.equal(yazi(isaretli(l(), "data-secili")[0]), "2 selected");

  await cagir(isaretli(l(), "data-raf-notu")[0], "onChange");
  yanit = async () => ({ ok: false, kod: "genel", metin: magazaHata.tr.raf.transferUygulanmadi });
  await cagir(isaretli(s, "data-raf-notu-onay")[0], "onClick");
  assert.equal(yazi(isaretli(s, "data-raf-notu-hatasi")[0]), magazaHata.en.raf.transferUygulanmadi);
  assert.equal(yenilendi, 0);
  yanit = async () => ({ ok: true, urun: 1 });
  await cagir(isaretli(s, "data-raf-notu-onay")[0], "onClick");
  assert.deepEqual(gonderilen, [[12, [3]], [12, [3]]]);
  assert.equal(yazi(isaretli(s, "data-raf-notu-bilgisi")[0]), "Shelf notes moved for 1 product");
  assert.deepEqual([yenilendi, isaretli(s, "data-raf-notu-onay").length], [1, 0]);
});

test("transfer: taşınacak not yoksa düğme yok; hiçbiri seçili değilken Taşı kapalı", async () => {
  assert.equal(isaretli(sahne(modul.RafNotlariniTasi, { belgeId: 12, n: 0, dil: "tr" as const }, baglam()), "data-raf-notlarini-tasi").length, 0);
  liste = [not(1, { kaynaktaStok: true })];
  const s = sahne(modul.RafNotlariniTasi, { belgeId: 12, n: 1, dil: "tr" as const }, baglam());
  assert.equal(yazi(isaretli(s, "data-raf-notlarini-tasi")[0]), "Raf notlarını da taşı (1 ürün)");
  await cagir(isaretli(s, "data-raf-notlarini-tasi")[0], "onClick");
  assert.equal(isaretli(s, "data-raf-notu-onay")[0].props.disabled, true);
});

test("uzun liste: ilk yüz satır, istedikçe yüz daha; Hepsini seç çizilmeyenleri de kapsar", async () => {
  const urunler = Array.from({ length: 230 }, (_, i) => not(i + 1));
  let secili: ReadonlySet<number> = new Set();
  const s = sahne<Liste>(modul.RafNotuListesi, { urunler, secili, onSecim: (x) => void (secili = x), dil: "en" });
  assert.equal(isaretli(s, "data-raf-notu").length, 100);
  await cagir(isaretli(s, "data-hepsini-sec")[0], "onChange");
  assert.equal(secili.size, 230);
  await cagir(isaretli(s, "data-daha-goster")[0], "onClick");
  assert.equal(yazi(isaretli(s, "data-daha-goster")[0]), "Show 30 more");
  await cagir(isaretli(s, "data-daha-goster")[0], "onClick");
  assert.deepEqual([isaretli(s, "data-raf-notu").length, isaretli(s, "data-daha-goster").length], [230, 0]);
});

test("sayım: raf seçilince ürünleri işaretli gelir, doğru raf yazılmadan Değiştir kapalı; Enter kaydetmez, okutulan yazılmaz", async () => {
  const s = sahne(sayim.SayimRafNotu, { belgeId: 7, dil: "en" as const, okuyucu: true }, baglam());
  assert.equal(okuyucu.etkin, false);
  await cagir(isaretli(s, "data-raf-notunu-degistir")[0], "onClick");
  assert.deepEqual([okuyucu.etkin, okuyucu.ses, okuyucu.titresim, okuyucu.onOkut({ kod: "8680000000013" })], [true, false, false, undefined]);
  const secici = () => isaretli(s, "data-raf-notu-eski")[0];
  assert.equal(yazi(secici()), "Choose the shelfR1 (2 products)R 4 (2 products)");
  assert.equal(s.bul((e) => "secili" in e.props && "urunler" in e.props).length, 0);
  await cagir(secici(), "onChange", { target: { value: "R1" } });
  assert.deepEqual(isaretli(listesi(s), "data-raf-notu").map((e) => [e.props["data-raf-notu"], e.props.checked]), [[1, true], [2, true]]);
  await cagir(isaretli(listesi(s), "data-raf-notu")[1], "onChange");
  const kutu = () => isaretli(s, "data-raf-notu-yeni")[0];
  assert.equal(isaretli(s, "data-raf-notu-onay")[0].props.disabled, true);
  await cagir(kutu(), "onChange", { target: { value: "R2" } });
  let engellendi = false;
  await cagir(kutu(), "onKeyDown", { key: "Enter", nativeEvent: {}, preventDefault: () => (engellendi = true), currentTarget: { blur() {} } });
  assert.deepEqual([engellendi, gonderilen], [true, []]);
  await cagir(isaretli(s, "data-raf-notu-onay")[0], "onClick");
  assert.deepEqual([gonderilen, yenilendi], [[[7, { eski: "R1", yeni: "R2", urunIds: [1] }]], 1]);
  assert.equal(yazi(isaretli(s, "data-raf-notu-bilgisi")[0]), "Shelf note changed for 1 product");
});

/** Çevrimdışı telefonda açılmış sayım ekranı */
const sayimEkrani = async (raflar: string[] = []) => {
  const ortam = sahteOrtam({ navigator: { onLine: false, userAgent: "Deneme" } });
  const belge = { id: 31, durum: "sayiliyor", surum: 1, kapsam: "tam", kategoriler: [], acilis: false, okutmayaAcik: true } as never;
  const s = sahne(ekran.SayimEkrani, { sube: "nairobi", kisiId: 1, belge, dil: "en" as const, okuyucu: true, raflar }, baglam());
  await otur();
  const kutu = () => isaretli(s, "data-bolum")[0]?.props.value;
  const dugmeler = () => isaretli(s, "data-raf-dugmesi").map((e) => [yazi(e), e.props["aria-pressed"]]);
  const bekleyen = () => (depo.get([...depo.keys()].find((k) => k.includes("31"))!) as { bekleyen: { olay: { bolum: string | null } }[] }).bekleyen.map((x) => x.olay.bolum);
  const kapat = () => (s.kaldir(), ortam.kaldir());
  return { s, kutu, dugmeler, bekleyen, kapat };
};
const SON_OKUTMA = "asilpos.sayim.son-okutma:31";
const BOLUM = "asilpos.sayim.bolum:31";

test("sayım ekranı: 31 dakika sonra kutu boş, eski raf ilk düğme; dokununca hemen gelen okutma o rafa yazılır; Sil'den sonra notsuz", async () => {
  yerel.set(BOLUM, "R1");
  yerel.set(SON_OKUTMA, String(Date.now() - 31 * 60_000));
  yerel.set("asilpos.sayim.son-raflar:nairobi", JSON.stringify(["R1", "R7"]));
  const { s, kutu, dugmeler, bekleyen, kapat } = await sayimEkrani(["R2", "r 1", "R3", "R4"]);
  assert.deepEqual([kutu(), dugmeler()], ["", [["R1", false], ["R7", false], ["R2", false], ["R3", false]]]);

  // Dokunuştan hemen sonra, yeni çizim beklenmeden okutma
  (isaretli(s, "data-raf-dugmesi")[2].props.onClick as () => void)();
  okuyucu.onOkut({ kod: "8680000000013" });
  await otur();
  assert.deepEqual([kutu(), bekleyen()], ["R2", ["R2"]]);
  assert.deepEqual(dugmeler().map((x) => x[0]), ["R1", "R7", "R2", "R3"], "düğmelerin yeri değişmez");
  assert.equal(yerel.get("asilpos.sayim.son-raflar:nairobi"), JSON.stringify(["R2", "R1", "R7"]));
  assert.ok(Date.now() - Number(yerel.get(SON_OKUTMA)) < 5_000);

  await cagir(isaretli(s, "data-raf-sil")[0], "onClick");
  assert.deepEqual([kutu(), isaretli(s, "data-raf-sil").length, yerel.get(BOLUM)], ["", 0, ""]);
  okuyucu.onOkut({ kod: "8680000000013" });
  await otur();
  assert.deepEqual(bekleyen(), ["R2", null]);
  kapat();
});

test("sayım ekranı: 29 dakikada ve okutma anı bilinmezken kutu dolu; boş açılan kutuyla notsuz okutunca eski not geri gelmez", async () => {
  for (const an of [String(Date.now() - 29 * 60_000), null]) {
    yerel.set(BOLUM, "R1");
    if (an) yerel.set(SON_OKUTMA, an);
    const e = await sayimEkrani();
    assert.equal(e.kutu(), "R1", String(an));
    assert.equal(e.dugmeler().length, 0);
    e.kapat();
    yerel.clear();
  }
  yerel.set(BOLUM, "R1");
  yerel.set(SON_OKUTMA, String(Date.now() - 31 * 60_000));
  const ilk = await sayimEkrani();
  okuyucu.onOkut({ kod: "8680000000013" });
  await otur();
  assert.deepEqual(ilk.bekleyen(), [null]);
  ilk.kapat();
  const yine = await sayimEkrani();
  assert.equal(yine.kutu(), "");
  yine.kapat();
});

test("sayım ekranı: kuyruk okunmadan gelen okutma da kutudaki rafa yazılır, saklanan not silinmez", async () => {
  yerel.set(BOLUM, "R1");
  yerel.set(SON_OKUTMA, String(Date.now() - 5 * 60_000));
  let ac = () => {};
  depoAcilisi = new Promise((r) => (ac = r));
  const e = await sayimEkrani();
  okuyucu.onOkut({ kod: "8680000000013" });
  await otur();
  assert.deepEqual([e.kutu(), yerel.get(BOLUM)], ["R1", "R1"]);
  ac();
  depoAcilisi = Promise.resolve();
  await otur();
  // Açılmadan okutulan, "Son okutmalar"da kalır: "Son okutmayı geri al" onu hedefler
  assert.equal(isaretli(e.s, "data-okutma-satiri").length, 1);
  okuyucu.onOkut({ kod: "8680000000013" });
  await otur();
  assert.deepEqual([e.kutu(), e.bekleyen()], ["R1", ["R1", "R1"]]);
  assert.equal(isaretli(e.s, "data-okutma-satiri").length, 2);
  e.kapat();
});

test("sayım ekranı: uzun aradan sonra yazılan raf, okutmadan yenilenince kutuda kalır", async () => {
  yerel.set(BOLUM, "R1");
  yerel.set(SON_OKUTMA, String(Date.now() - 31 * 60_000));
  const ilk = await sayimEkrani();
  await cagir(isaretli(ilk.s, "data-bolum")[0], "onChange", { target: { value: "R2" } });
  assert.equal(ilk.kutu(), "R2");
  ilk.kapat();
  const yine = await sayimEkrani();
  assert.equal(yine.kutu(), "R2");
  yine.kapat();
});
