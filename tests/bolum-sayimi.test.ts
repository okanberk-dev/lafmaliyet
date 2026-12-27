// Bölüm sayımının hesabı (docs/MAGAZA-STOK.md › Bölüm sayımı; src/lib/perakende/bolum-sayimi.ts), saf: tarifin örnek tablosunun
// her satırı (docs/planlar/kalan/bolum-sayimi.md §4.4), onaylayanın yanıtları, dört toplam, işaret isteyen ürünler ve binlerce
// tohumlu senaryonun raflarda gerçekten duran malla karşılaştırılması. Veritabanındaki eşi tests/bolum-sayimi-db.test.ts.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { bolumSonucu, bolumToplamlari, type BulunamayanCevabi } from "../src/lib/perakende/bolum-sayimi";
import { A, B, ORNEKLER, rastgele, SafDepo, type MalOlayi, type Okutma, type OrnekBelge } from "./helpers/bolum-dunyasi";

const saat = (h: number) => h * 3_600_000;

/** Bir belge: say, sonucu ver, istenirse uygula */
function say(d: SafDepo, x: OrnekBelge) {
  const bolumler = x.bolumler ?? [...new Set([...x.okutma.map((o) => o[0]), ...(x.gezildi ?? []).map((g) => g[0])])];
  const okutmalar: Okutma[] = x.okutma.map(([bolum, adet, s]) => ({ bolum, adet, an: saat(s ?? 10) }));
  const gezildi = new Map<number, number>((x.gezildi ?? []).map(([b, s]) => [b, saat(s)]));
  for (const o of okutmalar) gezildi.set(o.bolum, Math.min(gezildi.get(o.bolum) ?? Infinity, o.an));
  const h = d.say({ bolumler, gezildi, okutmalar: okutmalar.filter((o) => o.adet > 0), bitti: saat(x.bitti ?? 20) }, bolumler.length === d.bolumler.length);
  return h && { h, r: bolumSonucu(h, { bulunamayan: x.cevap, kalan: x.kalan }) };
}
function depo(a: number, b: number, bolumsuz: number, bolumler = [A, B]) {
  const d = new SafDepo(bolumler);
  d.baslangic(
    new Map([
      [A, a],
      [B, b],
    ]),
    bolumsuz,
  );
  return d;
}
/** Sayar, onaylar, uygular; D ve gönderilen toplam */
function isle(d: SafDepo, x: OrnekBelge, gun = 0) {
  const kaydir = <T extends (number | undefined)[]>(l: T[] | undefined, yer: number) => l?.map((o) => o.map((n, i) => (i === yer ? (n ?? 10) + 24 * gun : n)) as T);
  if (gun) x = { ...x, okutma: x.okutma.map(([b, n, s]) => [b, n, (s ?? 10) + 24 * gun]), gezildi: kaydir(x.gezildi, 1), bitti: (x.bitti ?? 20) + 24 * gun };
  const s = say(d, x)!;
  assert.equal(s.r.durum, "tamam");
  d.sayimiUygula(s.h, { bulunamayan: x.cevap, kalan: x.kalan });
  return s.r;
}
const bekle = (d: SafDepo, a: number, b: number, bolumsuz: number, ad: string) => assert.deepEqual(d.durum(), { bolumler: [a, b], bolumsuz, toplam: a + b + bolumsuz }, ad);

describe("örnek tablosu", () => {
  for (const [no, once, belgeler, farklar, toplamlar, sonra, isaretler] of ORNEKLER) {
    test(`örnek ${no}`, () => {
      const d = depo(...once);
      belgeler.forEach((x, i) => {
        const r = isle(d, x, i);
        assert.equal(r.fark, farklar[i], `D (${i + 1}. belge)`);
        assert.equal(r.toplam, toplamlar[i], `gönderilen (${i + 1}. belge)`);
        assert.equal(r.baskaYerde.length > 0, isaretler?.[i] ?? false, `işaret (${i + 1}. belge)`);
      });
      bekle(d, ...sonra, `örnek ${no}`);
    });
  }
  test("örnek 9a: kayıtlı ama bulunmayan ürün olduğu gibi bırakılır, kasaya gönderilmez", () => {
    const d = depo(5, 4, 0);
    const r = isle(d, { okutma: [], gezildi: [[A, 10]], cevap: "birak" });
    assert.equal(r.gonderilir, false);
    bekle(d, 5, 4, 0, "9a");
  });
  test("bulunmayan ürünün yanıtı verilmeden sonuç yok", () => {
    assert.equal(say(depo(5, 4, 0), { okutma: [], gezildi: [[A, 10]] })!.r.durum, "yanit");
  });
});

describe("örnek tablosu, hareketlerle", () => {
  const hareket = (d: SafDepo, x: MalOlayi, uygula = true) => {
    const id = d.belge(x);
    if (uygula) d.uygula(id);
    return id;
  };
  for (const [ad, onceUygulandi] of [
    ["belge sayımdan önce uygulandı", true],
    ["belge sayımdan sonra uygulandı", false],
  ] as const) {
    test(`14, 15 ve 23: okutmadan sonraki hareket korunur (${ad})`, () => {
      const d14 = depo(5, 4, 0);
      const s14 = say(d14, { okutma: [[A, 3]], bitti: 10.5 })!;
      const m14 = hareket(d14, { an: saat(12), adet: 5, bolum: A }, onceUygulandi);
      assert.equal(s14.r.fark, -2);
      assert.equal(s14.r.toplam, 7);
      d14.sayimiUygula(s14.h, {});
      d14.uygula(m14);
      bekle(d14, 8, 4, 0, "14");

      const d15 = depo(5, 4, 0);
      const s15 = say(d15, { okutma: [[A, 3]], bitti: 10.5 })!;
      const m15 = hareket(d15, { an: saat(11), adet: -2, bolum: A }, onceUygulandi);
      assert.deepEqual([s15.r.fark, s15.r.toplam], [-2, 7]);
      d15.sayimiUygula(s15.h, {});
      d15.uygula(m15);
      bekle(d15, 1, 4, 0, "15");

      const d23 = depo(0, 0, 10);
      const s23 = say(d23, { okutma: [[A, 10]], bitti: 10.5 })!;
      const m23 = hareket(d23, { an: saat(11), adet: -4, bolum: A }, onceUygulandi);
      assert.deepEqual([s23.r.fark, s23.r.toplam], [0, 10]);
      d23.sayimiUygula(s23.h, {});
      d23.uygula(m23);
      bekle(d23, 6, 0, 0, "23");
    });
    test(`bölümü yazılmamış çıkış: ürün tek bölümdeyse oradan, iki bölümdeyse Bölümsüz eksi (${ad})`, () => {
      const tek = depo(0, 0, 5);
      const s1 = say(tek, { okutma: [[A, 5]], bitti: 10.5 })!;
      const m1 = hareket(tek, { an: saat(11), adet: -2, bolum: null }, onceUygulandi);
      tek.sayimiUygula(s1.h, {});
      tek.uygula(m1);
      bekle(tek, 3, 0, 0, "tek bölüm");
      const iki = depo(0, 0, 9);
      const s2 = say(iki, { okutma: [[A, 5], [B, 4]], bitti: 10.5 })!;
      const m2 = hareket(iki, { an: saat(11), adet: -2, bolum: null }, onceUygulandi);
      iki.sayimiUygula(s2.h, {});
      iki.uygula(m2);
      bekle(iki, 5, 4, -2, "iki bölüm");
    });
  }
  test("16: sayım sürerken sayılan bölüme giren mal iki kez sayılmaz", () => {
    const d = depo(3, 4, 0);
    hareket(d, { an: saat(12), adet: 5, bolum: B });
    const r = isle(d, { okutma: [[A, 3, 10], [B, 9, 15]] });
    assert.deepEqual([r.fark, r.toplam], [0, 12]);
    bekle(d, 3, 9, 0, "16");
  });
  test("17: giren malın bölümü yazılmadıysa rakam yok; baştan sayılınca doğru", () => {
    const d = depo(3, 4, 0);
    hareket(d, { an: saat(12), adet: 5, bolum: null });
    const s = say(d, { okutma: [[A, 3, 10], [B, 9, 15]] })!;
    assert.equal(s.r.durum, "yeniden");
    const r = isle(d, { okutma: [[A, 3, 21], [B, 9, 22]], bitti: 23 });
    assert.deepEqual([r.fark, r.toplam], [0, 12]);
    bekle(d, 3, 9, 0, "17");
  });
  test("19: yeni mal henüz rafta değil", () => {
    const d = depo(3, 4, 0);
    hareket(d, { an: saat(12), adet: 5, bolum: null });
    const s = say(d, { okutma: [[A, 3, 10], [B, 4, 15]] })!;
    assert.deepEqual([s.r.fark, s.r.toplam], [0, 12]);
    assert.equal(s.r.eksikSorulur, false, "bölümsüz giren malın kalanı eksik sayılamaz");
    d.sayimiUygula(s.h, { kalan: "eksik" });
    bekle(d, 3, 4, 5, "19");
  });
  test("22 ve 24: defteri boş bölümden adıyla çıkan mal", () => {
    const d = depo(0, 0, 10);
    hareket(d, { an: saat(11), adet: -2, bolum: A });
    const r = isle(d, { okutma: [[A, 6, 10], [B, 4, 12]] });
    assert.deepEqual([r.fark, r.toplam], [0, 8]);
    bekle(d, 4, 4, 0, "22");

    const d24 = depo(0, 0, 10);
    const ilk = say(d24, { okutma: [[A, 6, 10]], bitti: 10.5 })!;
    hareket(d24, { an: saat(11), adet: -2, bolum: A });
    assert.deepEqual([ilk.r.fark, ilk.r.toplam], [0, 10]);
    d24.sayimiUygula(ilk.h, {});
    bekle(d24, 4, 0, 4, "24, ilk belge");
    const iki = isle(d24, { okutma: [[B, 4, 12]] });
    assert.deepEqual([iki.fark, iki.toplam], [0, 8]);
    bekle(d24, 4, 4, 0, "24");
  });
  test("25: birbirini götüren iki bölümsüz hareket gizlenmez", () => {
    const d = depo(6, 4, 0);
    hareket(d, { an: saat(11), adet: 5, bolum: null });
    hareket(d, { an: saat(11.5), adet: -5, bolum: null });
    assert.equal(say(d, { okutma: [[A, 6, 10], [B, 9, 15]] })!.r.durum, "yeniden");
  });
  test("26: gezildikten sonra gelen mal sıfırlanmaz", () => {
    const d = depo(5, 0, 0);
    hareket(d, { an: saat(11), adet: 5, bolum: B });
    const s = say(d, { okutma: [[A, 5, 10]], gezildi: [[B, 9]], cevap: "sifirla" })!;
    assert.equal(s.r.bulunamayan, 0, "B için bulunamayan yok");
    assert.deepEqual([s.r.fark, s.r.toplam], [0, 10]);
    d.sayimiUygula(s.h, { bulunamayan: "sifirla" });
    bekle(d, 5, 5, 0, "26");
  });
  test("son okutma ile bitiş arasında bölümü yazılmadan çıkan mal: bulunmayan bölüm sıfırlanamaz", () => {
    const d = depo(5, 4, 0);
    hareket(d, { an: saat(11), adet: -2, bolum: null });
    const g = { okutma: [[A, 5, 10]] as [number, number, number][], gezildi: [[B, 9]] as [number, number][], bitti: 12 };
    assert.equal(say(d, { ...g, cevap: "sifirla" })!.r.durum, "yeniden");
    assert.equal(say(d, { ...g, cevap: "bolumsuz" })!.r.fark, 0);
  });
  test("bölüm gezilirken, ürün daha okutulmadan adıyla çıkan mal ikinci kez düşülmez", () => {
    // B 10'da sayıldı; A 11'de başka ürünle gezilmeye başlandı, 12'de A'daki 4 adıyla çıktı, sonra bitirildi
    for (const [a, bolumsuz] of [[4, 0], [0, 4]])
      for (const cevap of ["sifirla", "birak", "bolumsuz"] as const) {
        const d = depo(a, 3, bolumsuz);
        hareket(d, { an: saat(12), adet: -4, bolum: A });
        const c = { bulunamayan: cevap, kalan: "eksik" } as const;
        const s = say(d, { okutma: [[B, 3, 10]], gezildi: [[A, 11]], bitti: 13, cevap, kalan: "eksik" })!;
        assert.deepEqual([s.r.durum, s.r.bulunamayan, s.r.fark, s.r.toplam], ["tamam", 0, 0, 3], `${a} ${cevap}`);
        d.sayimiUygula(s.h, c);
        bekle(d, 0, 3, 0, cevap);
      }
  });
  test("bölüm gezilirken bölümü yazılmadan çıkan mal: Bölümsüz'de kalan eksik mi diye sorulmaz, ürün boşuna baştan saydırılmaz", () => {
    const d = depo(0, 3, 4);
    hareket(d, { an: saat(12), adet: -4, bolum: null });
    const s = say(d, { okutma: [[B, 3, 10]], gezildi: [[A, 11]], bitti: 13 })!;
    assert.deepEqual([s.r.durum, s.r.fark, s.r.eksikSorulur], ["tamam", 0, false]);
    d.sayimiUygula(s.h, { kalan: "eksik" });
    bekle(d, 0, 3, 0, "bölümsüz çıkış");
  });
  test("eksi kalacak toplam kasaya gitmez", () => {
    const d = depo(0, 0, -3);
    hareket(d, { an: saat(11), adet: 1, bolum: null });
    hareket(d, { an: saat(11.5), adet: -1, bolum: null });
    // d = 0 ve bölümsüz hareket var: fark sıfır kalır, toplam eksi
    const s = say(d, { okutma: [], gezildi: [[A, 10], [B, 10]], bitti: 12 });
    assert.equal(s!.r.durum, "tamam");
    assert.equal(s!.r.gonderilir, false);
  });
});

test("dört toplam: Bölümsüz'den yerleşen, fazla, eksik ve Bölümsüz'de kalan", () => {
  const satir = (a: number, b: number, n: number, x: OrnekBelge) => say(depo(a, b, n), x)!.r;
  const l = [satir(0, 0, 10, { okutma: [[A, 6]] }), satir(6, 0, 4, { okutma: [[B, 5]] }), satir(5, 4, 0, { okutma: [[A, 3]] }), satir(2, 5, -3, { okutma: [[A, 2]] }), satir(5, 4, 0, { okutma: [[A, 3]], gezildi: [[B, 11]], cevap: "bolumsuz" })];
  assert.deepEqual(bolumToplamlari(l), {
    yerlesen: { urun: 2, adet: 10 },
    fazla: { urun: 1, adet: 1 },
    eksik: { urun: 2, adet: 4 },
    kalan: { urun: 3, adet: 4 + 4 - 3, eksi: 1 },
  });
});

// ---------------------------------------------------------------- Gerçek mala karşı

/** Tohumlu senaryo: raflardaki gerçek mal, belgeler ve bir ya da daha çok sayım belgesi */
function senaryo(tohum: number, o: { bolumsuzHareket: number; yanlisKayit: boolean; ayriAyri: boolean; cevap: BulunamayanCevabi }) {
  const r = rastgele(tohum);
  const bolumler = [1, 2, 3];
  const gercek = new Map<number, number>(bolumler.map((b) => [b, r.olur(0.3) ? 0 : r.tam(8)]));
  /** Henüz rafa konmamış mal */
  let yerde = 0;
  const d = new SafDepo(bolumler);
  if (o.yanlisKayit) d.baslangic(new Map(bolumler.map((b): [number, number] => [b, r.olur(0.4) ? 0 : r.tam(8)])), r.tam(9) - 4);
  else d.baslangic(new Map(), [...gercek.values()].reduce((a, b) => a + b, 0));
  let t = 1;
  const olay = () => {
    t += 1 + r.tam(5);
    const adsiz = r.olur(o.bolumsuzHareket);
    if (r.olur(0.5)) {
      const adet = 1 + r.tam(6);
      const raf = r.sec(bolumler);
      if (adsiz && r.olur(0.4)) yerde += adet;
      else gercek.set(raf, gercek.get(raf)! + adet);
      return d.belge({ an: t, adet, bolum: adsiz ? null : raf });
    }
    const dolu = bolumler.filter((b) => gercek.get(b)! > 0);
    if (!dolu.length) return null;
    const raf = r.sec(dolu);
    const adet = 1 + r.tam(gercek.get(raf)!);
    gercek.set(raf, gercek.get(raf)! - adet);
    return d.belge({ an: t, adet: -adet, bolum: adsiz ? null : raf });
  };
  for (let i = r.tam(3); i > 0; i--) olay();
  d.hepsiniUygula();
  const sira = [...bolumler].sort(() => r.sayi() - 0.5);
  const belgeler = o.ayriAyri ? sira.map((b) => [b]) : [sira];
  const sonuclar: { isaret: boolean; yeniden: boolean; kalan: number }[] = [];
  for (const kapsam of belgeler) {
    const okutmalar: Okutma[] = [];
    const gezildi = new Map<number, number>();
    const say = (b: number) => {
      t += 1;
      gezildi.set(b, t);
      if (gercek.get(b)!) okutmalar.push({ bolum: b, adet: gercek.get(b)!, an: t });
    };
    for (const b of kapsam) {
      say(b);
      if (r.olur(0.4)) olay();
    }
    d.hepsiniUygula();
    t += 1;
    const bitti = t;
    const h = d.say({ bolumler: kapsam, gezildi, okutmalar, bitti }, kapsam.length === bolumler.length);
    // Onaydan önce ve sonra uygulanan belge: iki sıra da aynı sonuca varmalı
    const sonra = r.olur(0.5) ? olay() : null;
    const once = r.olur(0.5);
    if (sonra !== null && once) d.uygula(sonra);
    if (h) {
      const c = { bulunamayan: o.cevap, kalan: o.ayriAyri || yerde ? undefined : ("eksik" as const) };
      const s = bolumSonucu(h, c);
      if (s.durum === "yeniden") {
        sonuclar.push({ isaret: false, yeniden: true, kalan: 0 });
        d.hepsiniUygula();
        break;
      }
      d.sayimiUygula(h, c);
      sonuclar.push({ isaret: s.baskaYerde.length > 0, yeniden: false, kalan: s.bolumsuzSonra });
    }
    d.hepsiniUygula();
  }
  const toplam = [...gercek.values()].reduce((a, b) => a + b, yerde);
  return { d, gercek: bolumler.map((b) => gercek.get(b)!), yerde, toplam, sonuclar };
}

describe("raflarda gerçekten duran mala karşı", () => {
  test("bütün bölümler tek belgede, bölümler yazılı: toplam ve her bölüm doğru", () => {
    for (let i = 1; i <= 20_000; i++) {
      const s = senaryo(i, { bolumsuzHareket: 0, yanlisKayit: true, ayriAyri: false, cevap: i % 2 ? "sifirla" : "bolumsuz" });
      assert.deepEqual(s.d.durum(), { bolumler: s.gercek, bolumsuz: 0, toplam: s.toplam }, `tohum ${i}`);
      assert.ok(!s.sonuclar.some((x) => x.yeniden), `tohum ${i}: gereksiz "baştan say"`);
    }
  });
  test("bütün bölümler tek belgede, hareketlerin üçte biri bölümsüz: toplam doğru, baştan say ya da Bölümsüz'de görünür", () => {
    let yeniden = 0;
    let dogru = 0;
    const sessiz: number[] = [];
    for (let i = 1; i <= 20_000; i++) {
      const s = senaryo(i, { bolumsuzHareket: 0.33, yanlisKayit: true, ayriAyri: false, cevap: "sifirla" });
      if (s.sonuclar.some((x) => x.yeniden)) {
        yeniden++;
        continue;
      }
      const x = s.d.durum();
      if (x.toplam === s.toplam) dogru++;
      // Rafa konmamış malı ve hiçbir yerde okutulmamış, kaydı da olmayan ürünü hiçbir sayım göremez
      else if (!s.yerde && s.sonuclar.length && x.bolumsuz === 0 && !s.sonuclar.some((y) => y.kalan !== 0)) sessiz.push(i);
    }
    // Sınır: bölümü yazılmadan çıkan mal, Bölümsüz'de kaydı olup gerçekte olmayan malı karşılamış görünebilir; bölümler
    // kayıtlısıyla aynı sayıldığı için sayım toplamı değiştirmez
    assert.ok(sessiz.length <= 4, `sessiz yanlış: ${sessiz}`);
    assert.ok(yeniden > 0 && yeniden < 8_000, `${yeniden} baştan say`);
    assert.ok(dogru > 0.9 * (20_000 - yeniden), `${dogru} doğru, ${yeniden} baştan say`);
  });
  test("bölüm bölüm ayrı belgelerde, yerleşmemiş depodan: toplam ve her bölüm doğru", () => {
    for (let i = 1; i <= 20_000; i++) {
      const s = senaryo(i, { bolumsuzHareket: 0, yanlisKayit: false, ayriAyri: true, cevap: "bolumsuz" });
      assert.deepEqual(s.d.durum(), { bolumler: s.gercek, bolumsuz: 0, toplam: s.toplam }, `tohum ${i}`);
    }
  });
  test("bölüm bölüm ayrı belgelerde, kayıtlar baştan yanlış: yanlış toplam işaretlenir ya da görünür", () => {
    let sessiz = 0;
    for (let i = 1; i <= 20_000; i++) {
      const s = senaryo(i, { bolumsuzHareket: 0, yanlisKayit: true, ayriAyri: true, cevap: "bolumsuz" });
      const x = s.d.durum();
      if (x.toplam !== s.toplam && x.bolumsuz === 0 && !s.sonuclar.some((y) => y.isaret)) sessiz++;
    }
    // Sınır (tarif §4.11): kaydı eksik bölümden, ürün tek bölümde kayıtlıyken adıyla mal çıkarsa eksik oradan düşer. Her deponun
    // kaydı baştan rastgele yanlışken bile yüzde birin altında kalmalı
    assert.ok(sessiz < 250, `${sessiz} sessiz yanlış`);
  });
});

/** Kayıpsız dünya: her mal hareketi belgelidir, kasanın toplamı hep gerçektir; yalnız bölümlerin kaydı eksik olabilir. Bölüm başka ürünle gezilmeye başlanır, o sırada da mal girip çıkar */
function kayipsiz(tohum: number, o: { kayit: "yok" | "dogru" | "yarim"; bolumsuzHareket: number; cevap: BulunamayanCevabi }) {
  const r = rastgele(tohum);
  const bolumler = [1, 2, 3];
  const gercek = new Map<number, number>(bolumler.map((b) => [b, r.olur(0.3) ? 0 : r.tam(8)]));
  const d = new SafDepo(bolumler);
  const kayit = new Map(bolumler.map((b): [number, number] => [b, o.kayit === "dogru" || (o.kayit === "yarim" && r.olur(0.5)) ? gercek.get(b)! : 0]));
  const topla = (l: Iterable<number>) => [...l].reduce((a, b) => a + b, 0);
  d.baslangic(kayit, topla(gercek.values()) - topla(kayit.values()));
  let t = 1;
  const olay = () => {
    t += 1 + r.tam(3);
    const dolu = bolumler.filter((b) => gercek.get(b)! > 0);
    const giris = !dolu.length || r.olur(0.5);
    const raf = r.sec(giris ? bolumler : dolu);
    const adet = giris ? 1 + r.tam(6) : -(1 + r.tam(gercek.get(raf)!));
    gercek.set(raf, gercek.get(raf)! + adet);
    return d.belge({ an: t, adet, bolum: r.olur(o.bolumsuzHareket) ? null : raf });
  };
  const sonuc = { farklar: [] as number[], yanlisBolum: [] as string[], sirayaBagli: [] as string[], yeniden: 0 };
  for (let k = 0; k < 3; k++) {
    for (let i = r.tam(3); i > 0; i--) olay();
    d.hepsiniUygula();
    const kapsam = bolumler.filter(() => r.olur(0.6)).sort(() => r.sayi() - 0.5);
    if (!kapsam.length) kapsam.push(r.sec(bolumler));
    const okutmalar: Okutma[] = [];
    const gezildi = new Map<number, number>();
    for (const b of kapsam) {
      gezildi.set(b, ++t);
      if (r.olur(0.4)) {
        if (r.olur(0.5)) olay();
        t++;
      }
      if (gercek.get(b)!) okutmalar.push({ bolum: b, adet: gercek.get(b)!, an: t });
      if (r.olur(0.5)) olay();
    }
    d.hepsiniUygula();
    const h = d.say({ bolumler: kapsam, gezildi, okutmalar, bitti: ++t }, kapsam.length === bolumler.length);
    const sonra = Array.from({ length: r.tam(3) }, olay);
    if (h) {
      const c = { bulunamayan: o.cevap, kalan: "birak" } as const;
      const s = bolumSonucu(h, c);
      if (s.durum === "yeniden") sonuc.yeniden++;
      else {
        sonuc.farklar.push(s.fark);
        // Sayımın bildirimi sonraki belgelerin arasına hangi sırada düşerse düşsün
        const durumlar = Array.from({ length: sonra.length + 1 }, (_, n) => {
          const x = d.kopya();
          for (const m of sonra.slice(0, n)) x.uygula(m);
          x.sayimiUygula(h, c);
          for (const m of sonra.slice(n)) x.uygula(m);
          const son = x.durum();
          // Olduğu gibi bırakılan bölüm sayılmış değildir; ürünün ne kaydı ne malı çıkan bölüm sayılmıştır
          return JSON.stringify([son.toplam, kapsam.filter((b) => !h.bolumler.some((y) => y.id === b) || s.sonra.some(([y]) => y === b)).map((b) => [b, son.bolumler[b - 1]])]);
        });
        if (new Set(durumlar).size > 1) sonuc.sirayaBagli.push(`tohum ${tohum}: ${durumlar.join(" | ")}`);
        const n = r.tam(sonra.length + 1);
        for (const m of sonra.slice(0, n)) d.uygula(m);
        d.sayimiUygula(h, c);
        d.hepsiniUygula();
        for (const b of kapsam) if (d.durum().bolumler[b - 1] !== gercek.get(b)) sonuc.yanlisBolum.push(`tohum ${tohum}: ${b}`);
      }
    }
    d.hepsiniUygula();
  }
  return sonuc;
}

/** Geri çekilen ama kasanın uyguladığı eski sayımın bildirimi, bölümlerin bir kısmını yeniden sayan yeni sayımdan sonra gelir */
function gecBildirim(tohum: number): string | null {
  const r = rastgele(tohum);
  const bolumler = [1, 2, 3];
  const gercek = new Map(bolumler.map((b): [number, number] => [b, r.tam(7)]));
  const d = new SafDepo(bolumler);
  d.baslangic(new Map(), [...gercek.values()].reduce((a, b) => a + b, 0));
  let t = 1;
  const say = (kapsam: number[], hata: number) => {
    const gezildi = new Map<number, number>();
    const okutmalar: Okutma[] = [];
    for (const bolum of kapsam) {
      gezildi.set(bolum, ++t);
      const adet = Math.max(0, gercek.get(bolum)! + (r.olur(hata) ? r.tam(5) - 2 : 0));
      if (adet) okutmalar.push({ bolum, adet, an: ++t });
    }
    const g = { bolumler: kapsam, gezildi, okutmalar, bitti: ++t };
    return { g, h: d.say(g, kapsam.length === bolumler.length) };
  };
  const secim = () => {
    const l = bolumler.filter(() => r.olur(0.6));
    return l.length ? l : [r.sec(bolumler)];
  };
  const c = { bulunamayan: "bolumsuz", kalan: "birak" } as const;
  const eski = say(secim(), 0.6).h;
  if (!eski || bolumSonucu(eski, c).durum !== "tamam") return null;
  const bildir = d.kasadaUygula(eski, c);
  const kapsam = secim();
  const yeni = say(kapsam, 0);
  if (!yeni.h) d.satirsizUygula(yeni.g);
  else if (bolumSonucu(yeni.h, c).durum === "tamam") d.sayimiUygula(yeni.h, c);
  else return null;
  bildir();
  const yanlis = kapsam.filter((b) => d.durum().bolumler[b - 1] !== gercek.get(b));
  return yanlis.length ? `tohum ${tohum}: ${yanlis.join()}` : "";
}

test("geç gelen eski bildirim: yeni sayımın saydığı bölümler, boş çıkanlar da, bulunduğu gibi kalır", () => {
  const l = Array.from({ length: 20_000 }, (_, i) => gecBildirim(i + 1)).filter((x) => x !== null);
  assert.ok(l.length > 15_000, `${l.length} dünya`);
  assert.deepEqual(l.filter(Boolean).slice(0, 5), []);
});

test("sayımda boş çıkan bölüme sonra gelen mal ve öbür bölümden çıkış: bildirimlerin sırası sonucu değiştirmez", () => {
  const kur = () => {
    const d = new SafDepo([A, B]);
    d.baslangic(new Map(), 1);
    const h = d.say({ bolumler: [A, B], gezildi: new Map([[A, 10], [B, 11]]), okutmalar: [{ bolum: B, adet: 7, an: 11 }], bitti: 12 }, true)!;
    return { d, is: [() => void d.sayimiUygula(h, {}), ...[{ an: 13, adet: 5, bolum: A }, { an: 14, adet: -6, bolum: B }].map((x) => d.belge(x)).map((id) => () => d.uygula(id))] };
  };
  for (const sira of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const { d, is } = kur();
    for (const i of sira) is[i]();
    assert.deepEqual(d.durum(), { bolumler: [5, 1], bolumsuz: 0, toplam: 6 }, sira.join());
  }
});

test("geç gelen eski sayım: yeni sayımın boş bulduğu bölüm, sonraki bölümsüz çıkışın payını örtmez", () => {
  const d = new SafDepo([A, B]);
  d.baslangic(new Map(), 8);
  const eski = d.say({ bolumler: [A, B], gezildi: new Map([[A, 1], [B, 2]]), okutmalar: [{ bolum: A, adet: 5, an: 1 }, { bolum: B, adet: 3, an: 2 }], bitti: 3 }, true)!;
  const bildir = d.kasadaUygula(eski, {});
  d.satirsizUygula({ bolumler: [A], gezildi: new Map([[A, 4]]), okutmalar: [], bitti: 5 });
  d.uygula(d.belge({ an: 6, adet: -6, bolum: null }));
  bildir();
  assert.deepEqual(d.durum(), { bolumler: [0, 2], bolumsuz: 0, toplam: 2 });
});

describe("kayıpsız dünya: mal eksilmediyse sayım da eksiltmez", () => {
  const CEVAPLAR = ["sifirla", "birak", "bolumsuz"] as const;
  test("bölümü yazılan hareketlerde her yanıtla fark sıfır, sayılan bölümler gerçek", () => {
    for (const kayit of ["yok", "dogru", "yarim"] as const)
      for (const cevap of CEVAPLAR)
        for (let i = 1; i <= 4_000; i++) {
          const s = kayipsiz(i, { kayit, bolumsuzHareket: 0, cevap });
          assert.deepEqual([s.farklar.filter((n) => n), s.yanlisBolum, s.yeniden], [[], [], 0], `${kayit} ${cevap} tohum ${i}`);
        }
  });
  test("sayılan bölümler ve toplam, kasanın bildirimleri hangi sırada gelirse gelsin aynı", () => {
    for (const bolumsuzHareket of [0, 0.3])
      for (const cevap of CEVAPLAR) for (let i = 1; i <= 4_000; i++) assert.deepEqual(kayipsiz(i, { kayit: "yarim", bolumsuzHareket, cevap }).sirayaBagli, [], `${bolumsuzHareket} ${cevap}`);
  });
});

test("geç gelen eski sayım: sonraki sayımın saydığı bölüme yazmaz", () => {
  // İlk sayım A'da 6 buldu ve kasada uygulandı, bildirimi yolda. Sonraki sayım A'da 8, B'de 2 buldu ve işlendi
  const d = depo(0, 0, 10);
  const ilk = say(d, { okutma: [[A, 6, 10]], bitti: 10.5 })!;
  const iki = say(d, { okutma: [[A, 8, 11], [B, 2, 11]], bitti: 11.5 })!;
  d.sayimiUygula(iki.h, {});
  bekle(d, 8, 2, 0, "sonraki sayım");
  d.sayimiUygula(ilk.h, {});
  bekle(d, 8, 2, 0, "geç gelen ilk sayım");
});
