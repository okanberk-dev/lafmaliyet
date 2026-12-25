// Fark listesinde sayılmayan ürünün satırı (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı): saf kurallar, metinler ve çizim.
// Uçtan uca, veritabanında: tests/sayilmayan-satir-db.test.ts. Çalıştırma: npx tsx --test tests/sayilmayan-satir.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FarkListesi } from "../src/components/magaza/fark-listesi";
import { satirdakiFark } from "../src/lib/perakende/sayilmayan-satir";
import type { FarkListesi as Liste, FarkSatiri } from "../src/server/perakende/stok-belgesi";

const YOL = "/panel/magaza/sayim/7";
const satir = (ek: Partial<FarkSatiri> = {}): FarkSatiri => ({
  urunId: 1, ad: "Tea Towel", barkod: "8680000000013", sku: null, nitelik: "", sayilan: 0, beklenen: -1, fark: 1, sayilmadi: true, kasadaYok: false, hareketGordu: null, kapsamDisi: false, ikiKez: false, uygulanmadi: null, karar: null, ...ek,
});
const liste = (belge: Partial<Liste["belge"]>, satirlar: FarkSatiri[]): Liste => ({
  belge: { id: 7, durum: "incelemede", surum: 3, kapsam: "tam", egitim: false, sayilmayanlar: null, sonucVar: true, ...belge },
  ozet: { farkOlan: 0, eksik: 0, fazla: 0, sayilmayan: 1, sayilmayanBeklenen: 0, kasadaYok: 0, degisecek: 0, sifirlanacak: 0, ikiKez: 0, bilinmeyen: 0, uygulanmadi: 0, satir: satirlar.length },
  sayilar: { hepsi: satirlar.length, fark: 0, sayilmayan: 1, iki_kez: 0, bilinmeyen: 0, kasada_yok: 0, uygulanmadi: 0 },
  suzgec: "hepsi", ara: "", sayfa: 1, boy: 50, toplam: satirlar.length, satirlar, bilinmeyenler: [],
});
const ciz = (l: Liste, dil: "tr" | "en" = "en", ek: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(FarkListesi, { liste: l, dil, yol: YOL, ...ek }));

test("satırdaki fark: sayılmayan üründe yalnız uygulanan fark, sayılanda kasanın farkı", () => {
  const x = satir();
  const f = (durum: string, sayilmayanlar: string | null, ek: Partial<FarkSatiri> = {}) => satirdakiFark({ durum, sayilmayanlar }, { ...x, ...ek });
  for (const d of ["incelemede", "iptal"]) assert.equal(f(d, null), null, d);
  for (const d of ["onaylandi", "uygulandi", "geri_cekildi"]) assert.equal(f(d, "degistirme"), null, `Değiştirme, ${d}`);
  for (const d of ["onaylandi", "uygulandi"]) assert.equal(f(d, "sifirla"), 1, `Sıfırla, ${d}`);
  assert.equal(f("geri_cekildi", "sifirla"), null, "geri çekilen belge uygulanmadı");
  assert.equal(f("uygulandi", "sifirla", { karar: "ret" }), null, "reddedilen satır sıfırlanmaz");
  assert.equal(f("uygulandi", "sifirla", { uygulanmadi: "urun_yok" }), null, "kasanın uygulamadığı satır");
  for (const [d, k] of [["incelemede", null], ["uygulandi", "degistirme"], ["uygulandi", "sifirla"]] as const) assert.equal(f(d, k, { sayilmadi: false, sayilan: 3, beklenen: 5, fark: -2 }), -2, `sayılan, ${d}`);
});

test("çizim: karar beklerken ve Değiştirme'de fark '—'; Sıfırla ile onaylanınca uygulanan fark, kartta ve tabloda", () => {
  const farklar = (l: Liste) => {
    const html = ciz(l);
    const tablo = [.../<tr data-fark-satiri="1">([\s\S]*?)<\/tr>/.exec(html)![1].matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
    const kart = [.../<li[^>]*data-fark-satiri="1"[^>]*>([\s\S]*?)<\/li>/.exec(html)![1].matchAll(/tabular-nums[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(kart, tablo, "kart ve tablo aynı");
    return tablo;
  };
  assert.deepEqual(farklar(liste({}, [satir()])), ["—", "-1", "—"]);
  assert.deepEqual(farklar(liste({ durum: "uygulandi", sayilmayanlar: "degistirme" }, [satir()])), ["—", "-1", "—"]);
  assert.deepEqual(farklar(liste({ durum: "uygulandi", sayilmayanlar: "sifirla" }, [satir({ beklenen: 6, fark: -6 })])), ["—", "6", "−6"]);
});
