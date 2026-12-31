// Etiket yazıcısının rulosu (docs/PERAKENDE-KATALOG.md › Etiket): hazır boylar ve mağazanın yazdığı ölçü, etiketin düzeni her
// ölçüde (yazılar etiketin içinde, birbirine ve çubuklara binmez), barkodun 203 nokta/inç yazıcının çözünürlüğünde okunması,
// PDF sayfasının etiketin ölçüsünde olması, Etiketler sayfasının listesi. A4'ün kuralları: tests/magaza-etiket.test.ts.
// Çalıştırma: npx tsx --test tests/etiket-rulo.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { PDFDocument } from "pdf-lib";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

import {
  cizilmemeNedeni,
  etiketBoyuOku,
  etiketinYeri,
  etiketIstegiOku,
  etiketKisalir,
  etiketYerlesimi,
  KALEM_EN_COK,
  KOPYA_EN_COK,
  mm,
  RULO_BOYLARI,
  RULO_SINIRI,
  ruloOlcusu,
  ruloYazimi,
  sayfadaEtiket,
  sayfaOlcusu,
  sayfaSayisi,
  type Cizgi,
  type Etiket,
  type RuloBoyu,
} from "../src/lib/perakende/etiket";
import { etiketListesiOku, listeyeEkle, type EtiketSatiri } from "../src/lib/perakende/etiket-listesi";
import { yaziEni } from "../src/lib/perakende/etiket-yazi";
import { etiketPdf } from "../src/server/perakende/etiket-pdf";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const etiket = (x: Partial<Etiket> = {}): Etiket => ({ ad: "Örnek Ürün", nitelik: "Beige · 200x220", fiyat: "1,250 KES", birim: "", barkod: "4006381333931", ...x });
const boyOf = (en: number, boy: number) => `${en}x${boy}` as RuloBoyu;
/** Hazır boylar, sınırlar ve aradan ölçüler */
const OLCULER: RuloBoyu[] = [...RULO_BOYLARI];
for (const en of [30, 35, 45, 57, 70, 85, 104]) for (const boy of [25, 30, 40, 55, 75, 100]) OLCULER.push(boyOf(en, boy));

test("boy: hazır dört rulo ve sınırların içindeki tam sayılar; ötesi ve A4 adları ayrı", () => {
  assert.deepEqual(RULO_BOYLARI.map(ruloOlcusu), [{ en: 40, boy: 30 }, { en: 50, boy: 30 }, { en: 58, boy: 40 }, { en: 60, boy: 40 }]);
  const { enEnAz, enEnCok, boyEnAz, boyEnCok } = RULO_SINIRI;
  for (const [en, boy] of [[enEnAz, boyEnAz], [enEnCok, boyEnCok]]) assert.deepEqual(ruloOlcusu(boyOf(en, boy)), { en, boy });
  for (const x of [boyOf(enEnAz - 1, 50), boyOf(enEnCok + 1, 50), boyOf(50, boyEnAz - 1), boyOf(50, boyEnCok + 1), "50.5x30", "050x30", "50x30 ", "50X30", "orta", "", null, 50, {}]) assert.equal(ruloOlcusu(x), null, String(x));
  assert.equal(etiketBoyuOku("orta"), "orta");
  assert.equal(etiketBoyuOku("70x50"), "70x50");
  for (const x of ["dev", "10x10", undefined, 3]) assert.equal(etiketBoyuOku(x), null, String(x));
  assert.deepEqual(ruloYazimi({ en: " 70 ", boy: "50" }), { boy: "70x50", hatali: { en: false, boy: false } });
  assert.deepEqual(ruloYazimi({ en: "200", boy: "50" }), { boy: null, hatali: { en: true, boy: false } });
  assert.deepEqual(ruloYazimi({ en: "", boy: "a" }), { boy: null, hatali: { en: true, boy: true } });
});

test("sayfa: ruloda her etiket kendi sayfası, ölçüsü etiketin ölçüsü; A4 değişmez", () => {
  assert.equal(sayfadaEtiket("50x30"), 1);
  assert.equal(sayfaSayisi(12, "50x30"), 12);
  assert.deepEqual(etiketinYeri(3, "50x30"), { sayfa: 3, x: 0, y: 0 });
  assert.deepEqual(sayfaOlcusu("50x30"), { en: 50, boy: 30 });
  assert.deepEqual(sayfaOlcusu("raf"), { en: 210, boy: 297 });
});

test("düzen: her ölçüde yazılar etiketin içinde, birbirine ve çubuklara binmez, satış fiyatı eskisinden küçük kalmaz", () => {
  const kutu = (x: Cizgi) => (x.tur === "yazi" ? { sol: x.x, sag: x.x + yaziEni(x.metin, x.kalin, x.boy), ust: x.y - x.boy * 0.73, alt: x.y + x.boy * 0.21 } : { sol: x.x, sag: x.x + x.en, ust: x.y, alt: x.y + x.boy });
  const ornekler: Partial<Etiket>[] = [{}, { nitelik: "" }, { fiyat: "124,500 KES", birim: "/ metre" }, { fiyat: "12,500 KES", eskiFiyat: "14,900 KES", yuzde: 16 }, { fiyat: "12.500,00 ₺", eskiFiyat: "114.900,00 ₺", yuzde: 89 }, { fiyat: "12,500 KES", birim: "/ metre", eskiFiyat: "14,900 KES", yuzde: 16 }, { barkod: "MC-0123" }];
  for (const boy of OLCULER) {
    const o = ruloOlcusu(boy)!;
    for (const x of ornekler) {
      for (const n of [1, 3, 6, 14]) {
        const e = etiket({ ad: "Örgü Yastık ".repeat(n).trim(), nitelik: "Kırık Beyaz Çizgili · 200x220 cm", ...x });
        const c = etiketYerlesimi(e, boy, yaziEni);
        const ne = `${boy} ${JSON.stringify(x)} ${n}`;
        const [satis, eski] = [e.fiyat, e.eskiFiyat].map((f) => c.find((p) => p.tur === "yazi" && p.metin === f) as Extract<Cizgi, { tur: "yazi" }> | undefined);
        assert.ok(satis, `${ne}: satış fiyatı hep yazar`);
        if (eski) assert.ok(eski.boy < satis.boy && eski.boy >= 6 - 1e-9, `${ne}: eski ${eski.boy}, satış ${satis.boy}`);
        for (const p of c) {
          const a = kutu(p);
          assert.ok(a.sol >= 0 && a.sag <= mm(o.en) + 0.01 && a.ust >= 0 && a.alt <= mm(o.boy) + 0.01, `${ne}: etiketin içinde ${JSON.stringify(p)}`);
          if (p.tur !== "yazi") continue;
          if (p.metin === e.ad || p.metin === e.nitelik) assert.ok(p.boy >= 6, `${ne}: okunur yazı`);
          // Yüzdenin zemini ve eski fiyatın çizgisi kendi yazısının üstündedir; EAN'ın kılavuz çubukları hanelerin arasına iner, değmez
          for (const q of c) {
            if (q === p || q.tur === "cizgi") continue;
            const b = kutu(q);
            assert.ok(a.sag <= b.sol + 0.05 || b.sag <= a.sol + 0.05 || a.alt <= b.ust + 0.05 || b.alt <= a.ust + 0.05, `${ne}: "${p.metin}" ile ${q.tur === "yazi" ? `"${q.metin}"` : "çubuk"}`);
          }
        }
      }
    }
  }
});

test("fiyat büyük okunur: hazır boylarda satış fiyatı etiketin en büyük yazısı, sığmayan ad söylenir", () => {
  for (const boy of RULO_BOYLARI) {
    const yazilar = etiketYerlesimi(etiket({ ad: "Çift Kişilik Nevresim Takımı" }), boy, yaziEni).filter((x) => x.tur === "yazi");
    const fiyat = yazilar.find((x) => x.metin === "1,250 KES")!;
    assert.ok(yazilar.every((x) => x === fiyat || x.boy < fiyat.boy), boy);
    assert.equal(etiketKisalir(etiket({ ad: "Çift Kişilik Nevresim Takımı" }), boy, yaziEni), false, `${boy}: olağan ad kısalmaz`);
    assert.equal(etiketKisalir(etiket({ ad: "Örgü Yastık ".repeat(14).trim() }), boy, yaziEni), true, `${boy}: çok uzun ad kısalır ve söylenir`);
  }
});

/** Etiketi yazıcının noktalarına (203 nokta/inç: milimetrede 8) çizer ve kameranın okuyucusuyla okur; okuyucu için her nokta 3 kat */
async function oku(e: Etiket, boy: RuloBoyu, noktaMm: number) {
  const o = ruloOlcusu(boy)!;
  const KAT = 3;
  const px = (v: number) => Math.round((v * 25.4 * noktaMm) / 72);
  const [w, h] = [Math.round(o.en * noktaMm), Math.round(o.boy * noktaMm)];
  const data = new Uint8ClampedArray(w * h * 4 * KAT * KAT).fill(255);
  for (const c of etiketYerlesimi(e, boy, yaziEni)) {
    if (c.tur !== "cubuk") continue;
    for (let y = px(c.y) * KAT; y < px(c.y + c.boy) * KAT; y++) for (let x = px(c.x) * KAT; x < px(c.x + c.en) * KAT; x++) data.fill(0, (y * w * KAT + x) * 4, (y * w * KAT + x) * 4 + 3);
  }
  return readBarcodes({ data, width: w * KAT, height: h * KAT, colorSpace: "srgb" } as ImageData, { tryHarder: true });
}

test("barkod: her ölçüde EAN-13 çizilir; 203 ve 300 nokta/inç yazıcının noktalarıyla okunur, çizgiler tam nokta", async () => {
  const wasm = readFileSync(join(root, "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm"));
  prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer } });
  for (const boy of OLCULER) {
    for (const kod of ["4006381333931", "2000000000015", "036000291452", "96385074", "MC-0123"]) {
      if (cizilmemeNedeni(kod, boy)) {
        assert.ok(!/^\d+$/.test(kod), `${boy}: ${kod} çizilmeli`);
        continue;
      }
      for (const x of etiketYerlesimi(etiket({ barkod: kod }), boy, yaziEni)) {
        if (x.tur !== "cubuk") continue;
        for (const v of [x.x, x.en]) assert.ok(Math.abs(v / mm(0.125) - Math.round(v / mm(0.125))) < 1e-6, `${boy} ${kod}: tam nokta`);
      }
    }
  }
  for (const boy of [...RULO_BOYLARI, "30x25", "104x100"] as RuloBoyu[]) {
    for (const nokta of [8, 11.8]) {
      const r = await oku(etiket(), boy, nokta);
      assert.deepEqual(r.map((x) => x.text), ["4006381333931"], `${boy} ${nokta}`);
    }
  }
});

test("PDF: sayfa etiketin ölçüsünde, kopya kadar sayfa; yazdırma penceresi kâğıdı sayfadan seçer, ölçeklemez", async () => {
  const pdf = await etiketPdf({ baslik: "Örnek Mağaza", dil: "en", boy: "58x40", baslangic: 1, etiketler: [{ etiket: etiket(), kopya: 3 }, { etiket: etiket({ ad: "Kupa" }), kopya: 1 }], an: new Date("2026-12-31T09:00:00Z") });
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 4);
  for (const p of doc.getPages()) {
    const { width, height } = p.getSize();
    assert.ok(Math.abs(width - mm(58)) < 0.01 && Math.abs(height - mm(40)) < 0.01, `${width} × ${height}`);
  }
  const tercih = doc.catalog.getViewerPreferences();
  assert.equal(tercih?.getPrintScaling(), "None");
  assert.equal(tercih?.getPickTrayByPDFSize(), true);
});

test("istek: rulo boyu ve Etiketler sayfasının listesi; listede kopya ürünün yanında, tekrar eden ürün ve sınırın üstü reddedilir", () => {
  const ok = { hedef: { ids: [3] }, boy: "70x50", kopya: 2, baslangic: 1 };
  assert.deepEqual(etiketIstegiOku(ok), ok);
  const liste = { hedef: { kalemler: [{ id: 3, kopya: 2 }, { id: 5, kopya: 1 }] }, boy: "50x30", kopya: "adet", baslangic: 1 };
  assert.deepEqual(etiketIstegiOku(liste), liste);
  for (const x of [
    { ...ok, boy: "20x20" },
    { ...ok, baslangic: 2 },
    { ...liste, kopya: 2 },
    { ...liste, hedef: { kalemler: [] } },
    { ...liste, hedef: { kalemler: "x" } },
    { ...liste, hedef: { kalemler: [null] } },
    { ...liste, hedef: { kalemler: [{ id: 3, kopya: 0 }] } },
    { ...liste, hedef: { kalemler: [{ id: 3, kopya: 1 }, { id: 3, kopya: 1 }] } },
    { ...liste, hedef: { kalemler: Array.from({ length: KALEM_EN_COK + 1 }, (_, i) => ({ id: i + 1, kopya: 1 })) } },
  ])
    assert.equal(etiketIstegiOku(x), null, JSON.stringify(x).slice(0, 120));
});

test("Etiketler sayfasının listesi: yeniden okutulan bir artar ve başa gelir, sınırda değişmez; bozuk kayıt atılır", () => {
  const u = (id: number) => ({ id, ad: `Ürün ${id}`, nitelik: "", kod: "" });
  let l: EtiketSatiri[] = [];
  for (const [id, kopya] of [[1, 1], [2, 1], [1, 2]] as const) {
    const r = listeyeEkle(l, u(id));
    assert.ok(typeof r === "object");
    assert.equal(r.kopya, kopya);
    l = r.liste;
  }
  assert.deepEqual(l.map((x) => [x.id, x.kopya]), [[1, 2], [2, 1]]);
  assert.equal(listeyeEkle([{ ...u(1), kopya: KOPYA_EN_COK }], u(1)), "cokKopya");
  const dolu = Array.from({ length: KALEM_EN_COK }, (_, i) => ({ ...u(i + 1), kopya: 1 }));
  assert.equal(listeyeEkle(dolu, u(9999)), "cokUrun");
  assert.ok(typeof listeyeEkle(dolu, u(5)) === "object", "listedeki ürün dolu listede de artar");
  // Kutu yazılırken boşsa okutma birden başlar
  assert.deepEqual(listeyeEkle([{ ...u(1), kopya: null }], u(1)), { liste: [{ ...u(1), kopya: 1 }], kopya: 1 });
  assert.deepEqual(etiketListesiOku([{ ...u(1), kopya: 3 }, { ...u(1), kopya: 9 }, null, { id: "x", ad: "a" }, { id: 4 }, { id: 5, ad: "Beş", kopya: 1000 }]), [{ ...u(1), kopya: 3 }, { id: 5, ad: "Beş", nitelik: "", kod: "", kopya: 1 }]);
  assert.deepEqual([etiketListesiOku(null), etiketListesiOku({}), etiketListesiOku([...dolu, { ...u(999), kopya: 1 }]).length], [[], [], KALEM_EN_COK]);
});
