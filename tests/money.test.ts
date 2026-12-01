// Para yuvarlamasının tek yeri (EX1 PR 7): src/lib/money.ts. Kural: kuruş; yarım kuruş sıfırdan uzağa; tolerans
// max(1e-6, |v| × 100 × 1e-14); −0 → 0.
//
// İki kanıt: (1) kural kendi başına doğru (yarım kuruş sınırları, her büyüklükte, pozitif ve negatif); (2) taşınan
// kopyalarla uyum: bordronun eski r2'si 1 milyon TL'nin altında BİREBİR aynı (bit düzeyinde), motorun eski kuruş'u
// pozitif değerlerde yalnız ×100'ü yarım kuruşun 1e-6 ile 1e-7 altında kalan dar aralıkta ayrılır (gerçek tutarlarda bu
// aralığa düşen değer yoktur: 2 ondalıklı tutar × en çok 4 ondalıklı oran).
// Çalıştırma: npx tsx --test tests/money.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { r2 as bordroR2 } from "../src/lib/bordro/rules";
import { ayniTutar, dagit, fromKurus, kurus, kurusToleransi, KURUS_ESIGI, sumKurus, toKurus } from "../src/lib/money";

/** Tekrarlanabilir sahte rastgele sayı (mulberry32) */
function rastgele(tohum: number): () => number {
  let a = tohum >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Eski kopyalar, karşılaştırma için olduğu gibi (üretim kodunda artık yoktur)
const eskiBordroR2 = (x: number): number => {
  const r = Math.round(x * 100 + 1e-6 * Math.sign(x)) / 100;
  return r === 0 ? 0 : r;
};
const eskiMotorKurus = (v: number) => Math.round(v * 100 + 1e-7) / 100;

test("kuruş: yarım kuruş sıfırdan uzağa (bilinen örnekler)", () => {
  assert.equal(kurus(1.005), 1.01);
  assert.equal(kurus(0.285), 0.29);
  assert.equal(kurus(2.675), 2.68);
  assert.equal(kurus(1.255), 1.26);
  assert.equal(kurus(4211.325), 4211.33);
  assert.equal(kurus(495.485), 495.49);
  assert.equal(kurus(-0.125), -0.13);
  assert.equal(kurus(-1.005), -1.01);
  assert.equal(kurus(-2.675), -2.68);
  assert.equal(kurus(12.344), 12.34);
  assert.equal(kurus(12.346), 12.35);
  assert.equal(kurus(-12.344), -12.34);
  assert.equal(kurus(-12.346), -12.35);
  assert.equal(kurus(0.004), 0);
  assert.equal(kurus(0.005), 0.01);
  assert.equal(kurus(-0.005), -0.01);
});

test("−0 her zaman 0: Object.is ile de", () => {
  for (const v of [0, -0, 0.0001, -0.0001, 0.00499, -0.00499, 1e-12, -1e-12]) {
    assert.ok(Object.is(kurus(v), 0), `kurus(${v}) = ${kurus(v)}`);
    assert.ok(Object.is(toKurus(v), 0), `toKurus(${v}) = ${toKurus(v)}`);
  }
  assert.ok(Object.is(fromKurus(-0), 0));
  assert.ok(Object.is(fromKurus(0), 0));
  assert.ok(Object.is(sumKurus([]), 0));
  assert.ok(Object.is(sumKurus([0.001, -0.001]), 0));
});

test("toKurus ve fromKurus: tamsayı kuruş gidiş dönüş", () => {
  assert.equal(toKurus(12.35), 1235);
  assert.equal(toKurus(-0.13), -13);
  assert.equal(toKurus(1.005), 101);
  assert.equal(fromKurus(1235), 12.35);
  assert.equal(fromKurus(-13), -0.13);
  const r = rastgele(7);
  for (let i = 0; i < 5000; i++) {
    const n = Math.round((r() - 0.5) * 2e10);
    assert.equal(toKurus(fromKurus(n)), n, `n=${n}`);
    assert.equal(kurus(fromKurus(n)), fromKurus(n));
  }
});

test("tolerans: 1 milyon TL'ye dek 1e-6 kuruş, ötesinde göreli", () => {
  assert.equal(kurusToleransi(0), 1e-6);
  assert.equal(kurusToleransi(1234.56), 1e-6);
  assert.equal(kurusToleransi(-999_999.99), 1e-6);
  assert.ok(kurusToleransi(1e7) > 1e-6);
  assert.ok(Math.abs(kurusToleransi(1e8) - 1e10 * 1e-14) < 1e-18);
  assert.equal(kurusToleransi(-1e8), kurusToleransi(1e8));
});

/** "<tam>.<kuruş>5" biçiminde, yarım kuruşa tam oturan ondalık değer; beklenen tamsayı kuruş: sıfırdan uzağa */
function yarimKurus(tam: number, kk: number, negatif: boolean): { v: number; beklenen: number } {
  const metin = `${tam}.${String(kk).padStart(2, "0")}5`;
  const v = Number(negatif ? `-${metin}` : metin);
  const kurusDegeri = tam * 100 + kk + 1;
  return { v, beklenen: negatif ? -kurusDegeri : kurusDegeri };
}

test("özellik: ±0,005 çevresi, 1e3 / 1e5 / 1e7 / 1e8 TL büyüklüklerinde, pozitif ve negatif", () => {
  const r = rastgele(20261201);
  for (const buyukluk of [1e3, 1e5, 1e7, 1e8]) {
    for (const negatif of [false, true]) {
      for (let i = 0; i < 400; i++) {
        const tam = Math.floor(r() * buyukluk);
        const kk = Math.floor(r() * 100);
        const { v, beklenen } = yarimKurus(tam, kk, negatif);
        // Tam yarım kuruş: sıfırdan uzağa
        assert.equal(toKurus(v), beklenen, `yarım: ${v}`);
        // Yarım kuruşun biraz altı ve üstü (0,0001 kuruş cinsinden 0,01'den uzak): en yakına
        const alt = Number(`${negatif ? "-" : ""}${tam}.${String(kk).padStart(2, "0")}4`);
        const ust = Number(`${negatif ? "-" : ""}${tam}.${String(kk).padStart(2, "0")}6`);
        const tabanKurus = (negatif ? -1 : 1) * (tam * 100 + kk);
        const yukariKurus = (negatif ? -1 : 1) * (tam * 100 + kk + 1);
        assert.equal(toKurus(alt), tabanKurus, `alt: ${alt}`);
        assert.equal(toKurus(ust), yukariKurus, `üst: ${ust}`);
      }
    }
  }
});

test("özellik: tam tutarlar (2 ondalıklı) olduğu gibi kalır, her büyüklükte", () => {
  const r = rastgele(99);
  for (const buyukluk of [1e3, 1e5, 1e7, 1e8]) {
    for (let i = 0; i < 1000; i++) {
      const n = Math.floor(r() * buyukluk * 100) * (r() < 0.5 ? -1 : 1);
      const v = n / 100;
      assert.equal(kurus(v), v === 0 ? 0 : v, `v=${v}`);
      assert.equal(toKurus(v), n === 0 ? 0 : n);
    }
  }
});

test("özellik: toplanırken biriken kayan nokta artığı yarım kuruşu bozmaz", () => {
  // 0,1 bin kez toplanınca 99,9999999999986: yine 100,00
  let t = 0;
  for (let i = 0; i < 1000; i++) t += 0.1;
  assert.equal(kurus(t), 100);
  let u = 0;
  for (let i = 0; i < 100; i++) u += 0.01;
  assert.equal(kurus(u), 1);
});

test("bordro: eski r2 ile yeni kurus 1 milyon TL'nin altında BİREBİR aynı (bit düzeyinde)", () => {
  const r = rastgele(4242);
  const degerler: number[] = [0, -0, 0.005, -0.005, 4211.325, -4211.325, 999_999.995, -999_999.995, 1e-9, -1e-9];
  for (let i = 0; i < 60_000; i++) {
    const buyukluk = [1, 1e2, 1e4, 9.9e5][i % 4];
    // Rastgele, yarım kuruş eşitliği ve yarım kuruşa çok yakın değerler
    const ham = (r() - 0.5) * 2 * buyukluk;
    degerler.push(ham);
    const tam = Math.floor(r() * buyukluk);
    const kk = Math.floor(r() * 100);
    degerler.push(yarimKurus(tam, kk, false).v, yarimKurus(tam, kk, true).v);
    degerler.push(tam + (kk + 0.5 - 1e-7 * r()) / 100, -(tam + (kk + 0.5 - 1e-7 * r()) / 100));
  }
  for (const v of degerler) {
    assert.ok(Object.is(kurus(v), eskiBordroR2(v)), `v=${v}: yeni ${kurus(v)} eski ${eskiBordroR2(v)}`);
    // bordro kodunun dışa verdiği r2 de aynı fonksiyon
    assert.ok(Object.is(bordroR2(v), eskiBordroR2(v)), `r2(${v})`);
  }
});

test("motor: eski kuruş ile yeni kurus pozitif değerlerde yalnız yarım kuruşun 1e-6..1e-7 altında ayrılır", () => {
  const r = rastgele(31337);
  let ayrilan = 0;
  for (let i = 0; i < 200_000; i++) {
    const v = r() * [10, 1e3, 1e5, 9e5][i % 4];
    const eski = eskiMotorKurus(v);
    const yeni = kurus(v);
    if (Object.is(eski, yeni)) continue;
    ayrilan++;
    const kesir = v * 100 - Math.floor(v * 100);
    assert.ok(kesir >= 0.5 - 1e-6 - 1e-9 && kesir < 0.5 - 1e-7 + 1e-9, `v=${v} kesir=${kesir}: ${eski} ≠ ${yeni}`);
    assert.ok(Math.abs(yeni - eski - 0.01) < 1e-9);
  }
  // Bilinen tek ayrışma, açıkça: ×100 = 12345,4999995 (yarım kuruşun 5e-7 altı). Eski +1e-7 aşağı, yeni +1e-6 yukarı yuvarlar.
  // Gerçek tutarda (2 ondalıklı × en çok 4 ondalıklı oran) bu değere rastlanmaz; sonraki test bunu tarar.
  const dar = 12345.4999995 / 100;
  assert.equal(eskiMotorKurus(dar), 123.45);
  assert.equal(kurus(dar), 123.46);
  // Rastgele sürekli değerlerde bu aralık 1e-6'dan küçük olasılıklıdır: 200 bin örnekte en çok birkaç değer
  assert.ok(ayrilan < 20, `ayrılan: ${ayrilan}`);
});

test("motor: POS komisyonu girdileri (2 ondalıklı kart tutarı × en çok 4 ondalıklı oran) eski ve yeni aynı", () => {
  const r = rastgele(1905);
  for (let i = 0; i < 100_000; i++) {
    const kart = Math.floor(r() * 5_000_000) / 100; // 0 – 50.000 TL, 2 ondalık
    const oran = Math.floor(r() * 400) / 10_000; // %0 – %4, 4 ondalık
    const v = kart * oran;
    assert.ok(Object.is(kurus(v), eskiMotorKurus(v)), `kart=${kart} oran=${oran}: ${kurus(v)} ≠ ${eskiMotorKurus(v)}`);
  }
  // Ay toplamı: şube parçaları tek tek yuvarlanıp toplanır
  const parca = [kart(1234.56, 0.0199), kart(987.65, 0.0199), kart(55555.55, 0.0175)];
  assert.equal(kurus(parca.reduce((a, p) => a + p, 0)), sumKurus(parca));
  function kart(card: number, rate: number) {
    return kurus(card * rate);
  }
});

test("sumKurus: tamsayı kuruşta toplar, sonuç tam çıkar", () => {
  assert.equal(sumKurus([0.1, 0.2]), 0.3);
  assert.notEqual(0.1 + 0.2, 0.3);
  assert.equal(sumKurus(Array.from({ length: 1000 }, () => 0.01)), 10);
  assert.equal(sumKurus([]), 0);
  assert.equal(sumKurus([10.5, -0.5, -10]), 0);
  assert.equal(sumKurus(new Set([1.1, 2.2, 3.3])), 6.6);
  assert.equal(sumKurus([1.005, 1.005]), 2.02); // her tutar önce kuruşa: 1,01 + 1,01
  const r = rastgele(5);
  for (let i = 0; i < 2000; i++) {
    const liste = Array.from({ length: 1 + Math.floor(r() * 40) }, () => Math.floor((r() - 0.3) * 1e6) / 100);
    const beklenen = liste.reduce((a, v) => a + Math.round(v * 100), 0);
    assert.equal(toKurus(sumKurus(liste)), beklenen === 0 ? 0 : beklenen);
  }
});

test("ayniTutar: fark yarım kuruştan azsa aynı", () => {
  assert.equal(KURUS_ESIGI, 0.005);
  assert.ok(ayniTutar(1, 1));
  assert.ok(ayniTutar(10.0, 10.004));
  assert.ok(ayniTutar(-3.2, -3.204));
  assert.ok(!ayniTutar(10, 10.005));
  assert.ok(!ayniTutar(10, 10.01));
  assert.ok(!ayniTutar(-1, 1));
  assert.ok(ayniTutar(0.1 + 0.2, 0.3));
});

test("dagit: en büyük kalan; paylar kuruş, toplam her zaman toplama eşit", () => {
  assert.deepEqual(dagit(100, [1, 1, 1]), [33.34, 33.33, 33.33]);
  assert.deepEqual(dagit(0.05, [1, 1]), [0.03, 0.02]);
  assert.deepEqual(dagit(10, [1, 2, 3, 4]), [1, 2, 3, 4]);
  assert.deepEqual(dagit(100, [50, 30, 20]), [50, 30, 20]);
  // Kalanı en büyük olan artığı alır: 10,00 × [0,34, 0,33, 0,33]
  assert.deepEqual(dagit(0.1, [34, 33, 33]), [0.04, 0.03, 0.03]);
  assert.deepEqual(dagit(-100, [1, 1, 1]), [-33.34, -33.33, -33.33]);
  assert.deepEqual(dagit(100, [0, 0]), [50, 50]);
  assert.deepEqual(dagit(100, [0, 1]), [0, 100]);
  assert.deepEqual(dagit(0, [1, 2]), [0, 0]);
  assert.deepEqual(dagit(5, []), []);
  assert.deepEqual(dagit(7.777, [1]), [7.78]);
  assert.throws(() => dagit(10, [1, -1]), RangeError);
  assert.throws(() => dagit(Number.NaN, [1]), RangeError);
  assert.throws(() => dagit(10, [Number.POSITIVE_INFINITY]), RangeError);
});

test("özellik: dagit payları her zaman toplama eşit, ağırlığa orantılı, en çok 1 kuruş sapar", () => {
  const r = rastgele(777);
  for (let i = 0; i < 20_000; i++) {
    const n = 1 + Math.floor(r() * 12);
    const toplam = Math.floor((r() - 0.2) * 1e8) / 100;
    const agirlik = Array.from({ length: n }, () => (r() < 0.15 ? 0 : Math.floor(r() * 1e6) / 100));
    const paylar = dagit(toplam, agirlik);
    assert.equal(paylar.length, n);
    assert.equal(sumKurus(paylar), kurus(toplam), `toplam=${toplam} ağırlık=${agirlik}`);
    for (const p of paylar) assert.equal(kurus(p), p === 0 ? 0 : p, "pay kuruş");
    const w = agirlik.reduce((a, x) => a + x, 0);
    if (w > 0) {
      agirlik.forEach((x, k) => {
        const tam = (Math.abs(toKurus(toplam)) * x) / w;
        assert.ok(Math.abs(Math.abs(toKurus(paylar[k])) - tam) < 1 + 1e-6, `pay ${k}: ${paylar[k]} ≠ ~${tam / 100}`);
      });
    }
  }
});
