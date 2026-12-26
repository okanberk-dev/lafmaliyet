// Raf notlarının toplu işleri ekranda (src/components/magaza/raf-notu-listesi.tsx; docs/MAGAZA-STOK.md › Raf notları), kanca
// sahnesinde (tests/helpers/kanca-sahnesi.ts): tarayıcı ve veritabanı yok, sunucu eylemleri benzetim.
// - transferde: çıktığı yerde stoğu kalan ürün işaretsiz gelir, gönderilen yalnız işaretlilerdir, hata pencerede kalır;
// - uzun listede ilk yüz satır çizilir, seçim listenin tamamınındır.
// Sunucunun kuralları: tests/raf-yeri-db.test.ts. Çalıştırma: npx tsx --test tests/raf-notu-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ComponentProps, Context, ReactElement } from "react";

import type { TasinacakNot } from "../src/server/perakende/raf-notlari";

import { sahne, yazi, type Sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
type Oge = ReactElement<Record<string, unknown>>;
type Modul = typeof import("../src/components/magaza/raf-notu-listesi");
let modul: Modul;

let liste: TasinacakNot[] = [];
let yanit: () => Promise<unknown>;
let gonderilen: unknown[] = [];
let yenilendi = 0;

before(async () => {
  const src = (p: string) => join(__dirname, "..", "src", p);
  const sahte = (yol: string, exports: unknown) => void (require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module);
  sahte(require.resolve("server-only"), {});
  sahte(src("server/actions/magaza-urun.ts"), {
    magazaRafNotlari: async () => ({ ok: true, urunler: liste }),
    magazaRafNotlariniTasi: async (...a: unknown[]) => (gonderilen.push(a), yanit()),
  });
  modul = await import("../src/components/magaza/raf-notu-listesi");
});
beforeEach(() => {
  [gonderilen, yenilendi, liste] = [[], 0, []];
  yanit = async () => ({ ok: true, urun: 1 });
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
  yanit = async () => ({ ok: false, kod: "genel", metin: (await import("../src/lib/perakende/hata-metin")).magazaHata.tr.raf.transferUygulanmadi });
  await cagir(isaretli(s, "data-raf-notu-onay")[0], "onClick");
  assert.equal(yazi(isaretli(s, "data-raf-notu-hatasi")[0]), (await import("../src/lib/perakende/hata-metin")).magazaHata.en.raf.transferUygulanmadi);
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
