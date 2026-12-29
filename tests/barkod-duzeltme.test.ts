// Yanlış okutulan barkodu düzeltmenin saf kuralları ve ekranın kapıları (docs/MAGAZA-STOK.md › Barkodu düzeltme). Veritabanındaki
// davranış: tests/barkod-duzeltme-db.test.ts; gerçek tarayıcı: scripts/magaza-barkod-duzeltme-e2e.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { barkodDuzeltmeMetinleri } from "../src/lib/perakende/barkod-duzeltme-metin";
import { DUZELTME_KAMERASI, konununYeri, yerinKonusu, type DuzeltmeKonusu } from "../src/lib/perakende/duzeltme-konusu";
import { magazaHata, magazaIngilizcesi } from "../src/lib/perakende/hata-metin";
import { bekleyenEtkisi, bosKuyruk, kuyrugaEkle, siradakiParti, type KuyrukOgesi } from "../src/lib/perakende/sayim-kuyruk";
import { KOR_SAYIM_YASAK_ANAHTARLAR } from "../src/lib/perakende/sayim-ucu";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const zaman = "2026-12-29T09:00:00.000Z";

test("telefonda bekleyen geri alma ve yeni adet, düzeltilmiş okutmada ürünün toplamına işler; gönderilen istekte ürün kimliği yok", () => {
  const geri: KuyrukOgesi = { tur: "okutma", olay: { id: "g", barkod: "KOLI-0001", adet: -4, geriAlinan: "a", bolum: null, zaman }, eklendi: 1, urunId: 7 };
  const adet: KuyrukOgesi = { tur: "duzeltme", duzeltme: { olayId: "b", yeniAdet: 8, geriAlmaId: "g2", yeniOlayId: "y", zaman }, yerel: { barkod: "KOLI-0001", eskiAdet: 5, urunId: 7 }, eklendi: 1 };
  const yeni: KuyrukOgesi = { tur: "okutma", olay: { id: "c", barkod: "KOLI-0001", adet: 1, geriAlinan: null, bolum: null, zaman }, eklendi: 1 };
  const anahtar = (barkod: string | null, urunId?: number) => (urunId === undefined ? `b${barkod}` : `u${urunId}`);
  const k = [geri, yeni, adet].reduce(kuyrugaEkle, bosKuyruk(1, 2));
  assert.deepEqual([...bekleyenEtkisi(k.bekleyen, anahtar)], [["u7", -4 + 3], ["bKOLI-0001", 1]], "aynı kodla yeni okutma ürüne değil bilinmeyene");
  const parti = siradakiParti(k);
  assert.ok(parti?.tur === "okutma", "okutmalar önce gider");
  assert.ok(!JSON.stringify(parti.olaylar).includes("urunId"), "telefonun ucunun sözleşmesi aynı");
});

test("iki dil: önizleme adedi ve sonucu söyler; her ret cümlesinin İngilizcesi var", () => {
  assert.equal(barkodDuzeltmeMetinleri("tr").sonuc(7, 3, 10), "7 adet bu ürüne geçer: 3 yerine 10");
  assert.equal(barkodDuzeltmeMetinleri("en").sonuc(7, 3, 10), "7 units will move to this product: 10 instead of 3");
  assert.equal(barkodDuzeltmeMetinleri("en").sonuc(1, 0, 1), "1 unit will move to this product: 1 instead of 0");
  const m = magazaHata.tr.belge.duzeltme;
  for (const c of [m.gecersiz, m.beklemiyor, m.baskasiDuzeltti("Örnek", "Örnek ürün"), m.okutmaDegisti(1200), m.arsivde, m.birim, m.urunYok, m.cok(1_000_000), m.bastanSayiliyor, m.duzeltmeYok, m.zatenGeriAlindi("Örnek"), m.cokDuzeltme(200),
    m.ayniUrun, m.urunBeklemiyor, m.urunuBaskasiDuzeltti("Örnek", "Örnek ürün"), m.urunOkutmasiDegisti(1200), m.urundeAz(10), m.hepsiDuzeltilmis, m.duzeltilmisVar(3), m.bolumSec, m.bolumdeAz(4), m.bolumdeYetmiyor, m.urunBastanSayiliyor, m.kaynakBastanSayiliyor("Örnek ürün"), magazaHata.tr.belge.red.bolundu]) {
    assert.ok(magazaIngilizcesi(c), c);
  }
});

test("iki dil: yanlış ürünün önizlemesi iki ürünün de adedini söyler", () => {
  assert.equal(barkodDuzeltmeMetinleri("tr").urun.sonuc(4, { once: 10, sonra: 6 }, { once: 3, sonra: 7 }), "4 adet geçer: bu üründe 10 yerine 6, öbüründe 3 yerine 7");
  assert.equal(barkodDuzeltmeMetinleri("en").urun.sonuc(4, { once: 10, sonra: 6 }, { once: 3, sonra: 7 }), "4 units will move: this product goes from 10 to 6, the other from 3 to 7");
  assert.equal(barkodDuzeltmeMetinleri("en").urun.sonuc(1, { once: 1, sonra: 0 }, { once: 0, sonra: 1 }), "1 unit will move: this product goes from 1 to 0, the other from 0 to 1");
});

test("kamera sayfayı yenileyince pencere aynı konuyla geri gelir: kod ya da ürün, adedi ve bölümüyle", () => {
  const konular: DuzeltmeKonusu[] = [{ kod: "KOLI-0001" }, { kod: "12:4:7" }, { urunId: 12 }, { urunId: 12, adet: 4 }, { urunId: 12, adet: 4, bolumId: 7 }, { urunId: 12, bolumId: null }];
  for (const k of konular) assert.deepEqual(yerinKonusu(konununYeri(k)), k, konununYeri(k));
  assert.equal(new Set(konular.map(konununYeri)).size, konular.length);
  assert.equal(konununYeri({ kod: "A1" }), `${DUZELTME_KAMERASI}A1`);
  for (const yer of ["", "baska:A1", "urun-duzelt:", "urun-duzelt:x::", "urun-duzelt:0::", "urun-duzelt:1:-4:"]) assert.equal(yerinKonusu(yer), null, yer);
});

test("kör sayım: önizleme, ürün araması ve düzeltme listesi yalnız belgede sayılanı taşır", () => {
  const kaynak = read("src/server/perakende/barkod-duzeltme.ts");
  for (const tip of ["DuzeltmeUrunu", "DuzeltmeAramasi", "DuzeltmeOnizlemesi", "DuzeltmeSatiri", "DuzeltmeSonucu", "DuzeltmeKaynagi"]) {
    const govde = new RegExp(`export interface ${tip} \\{([\\s\\S]*?)\\n\\}`).exec(kaynak)?.[1];
    assert.ok(govde, tip);
    for (const yasak of KOR_SAYIM_YASAK_ANAHTARLAR) assert.ok(!new RegExp(`^\\s*${yasak}\\??:`, "m").test(govde), `${tip}.${yasak}`);
  }
});

test("yetki elle adet düzeltmesininki; pencere açıkken ekranın okuyucusu kapalı, pencereninki açık", () => {
  const eylem = read("src/server/actions/magaza-barkod-duzeltme.ts");
  const yetkiler = [...eylem.matchAll(/requireCan\("([^"]+)", "(\w+)"\)/g)].map((x) => `${x[1]} ${x[2]}`);
  assert.deepEqual(yetkiler, Array(5).fill("stok.say sube"));
  const adet = /export async function stokAdetDuzelt[\s\S]*?requireCan\("([^"]+)", "(\w+)"\)/.exec(read("src/server/actions/stok-belgesi.ts"));
  assert.equal(`${adet?.[1]} ${adet?.[2]}`, yetkiler[0]);
  assert.match(read("src/components/magaza/sayim-ekrani.tsx"), /useBarkodOkuyucu\(\{ etkin: okuyucu && acik && !duzeltmeAcik,/);
  assert.match(read("src/components/magaza/barkod-duzelt-penceresi.tsx"), /useBarkodOkuyucu\(\{ etkin: okuyucu, onOkut: \(o\) => void ara\(o\.kod\)/);
});
