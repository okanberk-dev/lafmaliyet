// Deponun üç boyutlu maketinin hesabı (src/lib/perakende/depo-maketi.ts; docs/MAGAZA-STOK.md › Depo görünümü): yerleşim, kamera, çizim
// sırası, etiketler, klavye. Ekranın davranışı tests/depo-maketi-ekran.test.ts'te.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ayrintiOf,
  bakisiSinirla,
  cizimSirasi,
  DUVAR_BOYU,
  etiketYazisi,
  etiketYerleri,
  ETIKET_BOYU,
  GOZ,
  KAMERA,
  KOLI_EN_COK,
  koliSayisi,
  komsuRaf,
  kutuYuzleri,
  maketKamerasi,
  maketYerlesimi,
  odaCizimi,
  paletCizimi,
  rafCizimi,
  RAF,
  type Kutu,
  type Nokta,
} from "../src/lib/perakende/depo-maketi";

const BAKIS = { don: KAMERA.don, egim: KAMERA.egim, yakin: 1 };
const ACILAR = [-180, -150, -90, -45, -30, 0, 17, 45, 90, 135, 179];

test("yerleşim: her bölümün kendi gözü var, gözler çakışmaz ve odanın içindedir", () => {
  for (const n of [0, 1, 2, 3, 7, 12, 40, 200])
    for (const oran of [0.9, 1.6, 2.4]) {
      const y = maketYerlesimi(n, oran);
      assert.equal(y.gozler.length, n);
      assert.equal(new Set(y.gozler.map((g) => `${g.x}/${g.z}`)).size, n);
      for (const g of y.gozler) assert.ok(Math.abs(g.x) + GOZ.en / 2 <= y.x && Math.abs(g.z) + GOZ.derin / 2 <= y.z, `${n} bölüm`);
      assert.ok(y.sutun * y.satir >= n && y.sutun * (y.satir - 1) < Math.max(1, n), "boş sıra yok");
    }
  assert.ok(maketYerlesimi(12, 2.4).sutun > maketYerlesimi(12, 0.9).sutun, "geniş ekranda oda enine büyür");
});

test("koli: en dolu bölüm tam raf, malı olan bölüm hiç boş görünmez, stoksuz ve eksi bölüm boştur", () => {
  assert.deepEqual([koliSayisi(900, 900), koliSayisi(450, 900), koliSayisi(1, 9000), koliSayisi(0, 9), koliSayisi(-4, 9), koliSayisi(0, 0)], [KOLI_EN_COK, KOLI_EN_COK / 2, 1, 0, 0, 0]);
});

test("kamera: oda her açıda ekranın içindedir, yukarı yukarıdadır ve yakınlaşınca seçili raf ortaya gelir", () => {
  const ekran = { en: 360, boy: 340 };
  for (const n of [1, 9, 60]) {
    const y = maketYerlesimi(n, ekran.en / ekran.boy);
    for (const don of ACILAR)
      for (const egim of [KAMERA.egimEnAz, 36, KAMERA.egimEnCok]) {
        const k = maketKamerasi({ don, egim, yakin: 1 }, y, ekran);
        for (const x of [-y.x, y.x])
          for (const z of [-y.z, y.z])
            for (const h of [0, DUVAR_BOYU]) {
              const p = k.yansit({ x, y: h, z });
              assert.ok(p.x >= 0 && p.x <= ekran.en && p.y >= 0 && p.y <= ekran.boy, `${n} bölüm, ${don}°/${egim}°: ${p.x},${p.y}`);
            }
        assert.ok(k.yansit({ x: 0, y: 1, z: 0 }).y < k.yansit({ x: 0, y: 0, z: 0 }).y);
        assert.ok(k.yer.y > RAF.boy, "kamera rafların üstünde");
      }
    const odak = { ...y.gozler[n - 1], y: 0.9 };
    const p = maketKamerasi({ don: 40, egim: 36, yakin: 2 }, y, ekran, odak).yansit(odak);
    assert.ok(Math.abs(p.x - ekran.en / 2) < 0.2 && Math.abs(p.y - ekran.boy / 2) < 0.2, "seçili raf ortada");
  }
  const onden = maketKamerasi({ don: 0, egim: 36, yakin: 1 }, maketYerlesimi(4, 1.6), ekran);
  assert.ok(onden.yansit({ x: 1, y: 0, z: 0 }).x > onden.yansit({ x: -1, y: 0, z: 0 }).x, "sağ sağda");
  assert.ok(onden.yansit({ x: 0, y: 0, z: 1 }).y > onden.yansit({ x: 0, y: 0, z: -1 }).y, "öndeki aşağıda");
});

/** p'yi gören ışın kutuya p'den önce giriyor mu */
function oluyorMu(yer: Nokta, p: Nokta, b: Kutu): boolean {
  let [t0, t1] = [0, 1];
  for (const [o, d, a, c] of [[yer.x, p.x - yer.x, b.x0, b.x1], [yer.y, p.y - yer.y, b.y0, b.y1], [yer.z, p.z - yer.z, b.z0, b.z1]]) {
    if (Math.abs(d) < 1e-12) {
      if (o < a || o > c) return false;
      continue;
    }
    const [u, v] = [(a - o) / d, (c - o) / d];
    [t0, t1] = [Math.max(t0, Math.min(u, v)), Math.min(t1, Math.max(u, v))];
  }
  return t0 < t1 - 1e-9 && t0 < 1 - 1e-6;
}

test("çizim sırası: önce çizilen raf sonra çizileni hiçbir açıda örtmez", () => {
  for (const n of [2, 6, 15]) {
    const y = maketYerlesimi(n, 1.5);
    const kutu = (i: number): Kutu => ({ x0: y.gozler[i].x - RAF.en / 2, x1: y.gozler[i].x + RAF.en / 2, y0: 0, y1: RAF.boy, z0: y.gozler[i].z - RAF.derin / 2, z1: y.gozler[i].z + RAF.derin / 2 });
    for (const don of ACILAR)
      for (const egim of [KAMERA.egimEnAz, 50]) {
        const { yer } = maketKamerasi({ don, egim, yakin: 1 }, y, { en: 900, boy: 500 });
        const sira = cizimSirasi(y.gozler, yer);
        assert.deepEqual([...sira].sort((a, b) => a - b), y.gozler.map((_, i) => i));
        sira.forEach((once, i) => {
          for (const sonra of sira.slice(i + 1)) {
            const b = kutu(sonra);
            for (const p of [0.1, 0.5, 0.9].flatMap((u) => [0.1, 0.5, 0.9].flatMap((v) => [0.1, 0.9].map((w) => ({ x: b.x0 + u * RAF.en, y: v * RAF.boy, z: b.z0 + w * RAF.derin })))))
              assert.equal(oluyorMu(yer, p, kutu(once)), false, `${don}°: ${once} → ${sonra}`);
          }
        });
      }
  }
});

test("raf: yalnız görünen yüzler, dört direk, koli sayısı kadar koli; kalabalık depoda çizim sadeleşir", () => {
  const y = maketYerlesimi(3, 1.5);
  const k = maketKamerasi(BAKIS, y, { en: 900, boy: 500 });
  const c = rafCizimi(k, y.gozler[1], 7, 12, "tam");
  assert.equal((c.arkaDirek + c.onDirek).split("M").length - 1, 4);
  assert.ok(c.arkaDirek && c.onDirek, "eğik bakışta hem arkada hem önde direk var");
  const say = (l: { tur: string; yuz: string }[], tur: string) => l.filter((p) => p.tur === tur && p.yuz === "ust").length;
  assert.deepEqual([say(c.parcalar, "kat"), say(c.parcalar, "koli")], [3, 7]);
  assert.equal(say(rafCizimi(k, y.gozler[1], 7, 12, "sade").parcalar, "koli"), 2);
  assert.equal(say(rafCizimi(k, y.gozler[1], 0, 12, "tam").parcalar, "koli"), 0);
  const kaba = rafCizimi(k, y.gozler[1], 7, 12, "kaba").parcalar;
  assert.deepEqual([kaba.length, say(kaba, "koli")], [3, 1]);
  assert.deepEqual([12, 60, 200].map(ayrintiOf), ["tam", "sade", "kaba"]);
  assert.equal(say(paletCizimi(k, y.gozler[1], 7), "koli"), 7);
  assert.deepEqual(rafCizimi(k, y.gozler[1], 7, 12, "tam"), c, "aynı bölüm hep aynı görünür");
  assert.ok(c.parcalar.every((p) => !/NaN|undefined|Infinity/.test(p.d)));
  assert.deepEqual(kutuYuzleri({ ...k, yer: { x: 0, y: 9, z: 9 } }, { x0: -1, x1: 1, y0: 0, y1: 1, z0: -1, z1: 1 }).map((f) => f.yuz), ["on", "ust"], "karşıdan bakınca yan yüz görünmez");
});

test("oda: kameranın önüne giren duvar çizilmez, en az iki duvar durur", () => {
  const y = maketYerlesimi(6, 1.5);
  for (const don of ACILAR) {
    const { duvarlar, kalinlik } = odaCizimi(maketKamerasi({ don, egim: 36, yakin: 1 }, y, { en: 900, boy: 500 }), y);
    assert.ok(duvarlar.length >= 2 && duvarlar.length <= 3, `${don}°: ${duvarlar.length}`);
    assert.ok(kalinlik.length >= 1);
  }
});

test("bakış sınırları: yukarıdan aşağı inilmez, dönüş tam turda başa döner", () => {
  assert.deepEqual(bakisiSinirla({ don: 190, egim: 5, yakin: 9 }), { don: -170, egim: KAMERA.egimEnAz, yakin: KAMERA.yakinEnCok });
  assert.deepEqual(bakisiSinirla({ don: -540, egim: 89, yakin: 0.2 }), { don: -180, egim: KAMERA.egimEnCok, yakin: 1 });
});

test("etiketler üst üste binmez, seçilininki hep yazılır, uzun ad kısalır, kenardan taşmaz", () => {
  const ekran = { en: 300, boy: 200 };
  const adaylar = Array.from({ length: 30 }, (_, i) => ({ sira: i, ad: i === 4 ? "Arka deponun en uzun rafı" : `Raf ${i + 1}`, tepe: { x: (i % 10) * 33, y: 40 + Math.floor(i / 10) * 30 } }));
  const l = etiketYerleri(adaylar, [17, ...adaylar.map((a) => a.sira).filter((x) => x !== 17)], ekran);
  assert.equal(l[0].sira, 17);
  assert.ok(l.length >= 9, `${l.length} etiket`);
  for (const a of l) {
    assert.ok(a.x - a.en / 2 >= 0 && a.x + a.en / 2 <= ekran.en);
    for (const b of l) if (a !== b) assert.ok(Math.abs(a.x - b.x) >= (a.en + b.en) / 2 || Math.abs(a.y - b.y) >= ETIKET_BOYU, `${a.yazi} / ${b.yazi}`);
  }
  assert.equal(etiketYazisi("Arka deponun en uzun rafı"), "Arka deponun en…");
  assert.equal(etiketYazisi("Raf A1"), "Raf A1");
  // Geniş harfli ad kutusundan taşmaz (Geist 12 px ölçüsüyle ~106 px)
  const genis = etiketYerleri([{ sira: 0, ad: "MAMMOTH MOMS", tepe: { x: 200, y: 200 } }], [0], ekran)[0];
  assert.ok(genis.en >= 118, `${genis.en}`);
  // Az rafta üst üste düşen ad yukarı kaldırılır: hepsi yazılır; kalabalıkta yalnız sığanlar
  const ust = (n: number) => etiketYerleri(Array.from({ length: n }, (_, sira) => ({ sira, ad: `Raf ${sira}`, tepe: { x: 200, y: 200 } })), Array.from({ length: n }, (_, i) => i), ekran);
  assert.deepEqual(ust(4).map((e) => [e.sira, 200 - e.y]), [[0, 11], [1, 36], [2, 61], [3, 86]]);
  assert.equal(ust(30).length, 1);
  assert.deepEqual(etiketYerleri([{ sira: 0, ad: "Raf", tepe: { x: -40, y: 20 } }], [0], ekran), [], "ekranın dışında kalan raf");
});

test("ok tuşları ekrandaki yönde gider: maket arkadan bakılınca da sağ sağdır; kenarda yerinde kalır", () => {
  const y = maketYerlesimi(9, 1);
  for (const don of [0, 180]) {
    const k = maketKamerasi({ don, egim: 40, yakin: 1 }, y, { en: 600, boy: 600 });
    const m = y.gozler.map((g) => k.yansit({ ...g, y: 0.9 }));
    const orta = 4;
    assert.ok(m[komsuRaf(m, orta, "sag")].x > m[orta].x + 20, `${don}°`);
    assert.ok(m[komsuRaf(m, orta, "yukari")].y < m[orta].y - 20);
    let i = orta;
    for (let n = 0; n < 5; n++) i = komsuRaf(m, i, "sol");
    assert.equal(komsuRaf(m, i, "sol"), i);
  }
  assert.equal(komsuRaf([], 0, "sag"), -1);
});
