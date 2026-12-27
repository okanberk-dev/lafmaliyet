// Tam depo sayımında ürün başına tek an (src/lib/perakende/tam-sayim.ts): kasa ürünün bütün okutmalarını ilk okutmanın anındaki stokla
// karşılaştırır. Sayım sürerken bir bölüme gelen ya da bölümden çıkan mal sonraki bölümün okutmasında görünürse iki kez sayılırdı.
// - rakamı sayım sırasındaki hareketle açıklanan ürün kasaya gitmez, stoğu belgelerin yazdığı gibi kalır ("tutuyor");
// - açıklanmayan ya da bölümü yazılmamış hareket yüzünden bilinemeyen ürün sayımın dışında kalır, onaylayan görür;
// - hareket görmeyen ürün, bölümsüz sayım ve hareketi hiçbir bölümün okutmasına karışmayan ürün bugünkü gibi kalır.
import assert from "node:assert/strict";
import { test } from "node:test";

import { sayilanFark, tamSayimKarari, type TamSayimYeri } from "../src/lib/perakende/tam-sayim";
import { rastgele } from "./helpers/bolum-dunyasi";

const [A, B, C] = [1, 2, 3];
/** an (saat), adet, bölüm (yazılmadıysa null) */
type Mal = [an: number, adet: number, bolum: number | null];
type Okutma = [bolum: number | null, adet: number, an: number];
interface Ornek {
  /** A, B, (C) kayıtlı ve Bölümsüz */
  once: number[];
  okutma: Okutma[];
  mal?: Mal[];
  /** Ürün okutulmayan bölümün gezilmeye başlandığı an */
  gezildi?: [number, number][];
  bitti?: number;
}

function hesapla({ once, okutma, mal = [], gezildi = [], bitti = 20 }: Ornek) {
  const yerler: TamSayimYeri[] = [];
  for (const [id, adet, an] of okutma) {
    const y = yerler.find((x) => x.id === id);
    if (y) Object.assign(y, { adet: y.adet + adet, ilk: Math.min(y.ilk, an), son: Math.max(y.son, an) });
    else yerler.push({ id, adet, ilk: an, son: an });
  }
  const t0 = Math.min(...yerler.map((x) => x.ilk));
  const stok = (an: number) => once.reduce((a, n) => a + n, 0) + mal.reduce((a, [t, n]) => (t <= an ? a + n : a), 0);
  const sayilan = yerler.reduce((a, x) => a + x.adet, 0);
  const beklenen = stok(t0);
  const gez = new Map(gezildi);
  for (const y of yerler) if (y.id !== null) gez.set(y.id, Math.min(gez.get(y.id) ?? Infinity, y.ilk));
  const karar = tamSayimKarari({
    beklenen,
    bitti,
    yerler,
    gezildi: gez,
    hareketler: mal.map(([an, adet, bolum]) => ({ an, toplam: adet, bolumler: bolum === null ? [] : [[bolum, adet]] })),
  });
  // Bugün: kasa farkı ilk okutmanın anına yazar, sonraki belgeler üstüne gelir
  const bugun = stok(Infinity) + sayilan - beklenen;
  const son = karar ? stok(Infinity) : bugun;
  return { tur: karar === null ? "bugünkü" : karar.beklenen === sayilan ? "tutuyor" : "dışarıda", bugun, son, sayilan, ...karar };
}
const ozet = (o: Ornek) => {
  const { tur, bugun, son } = hesapla(o);
  return [bugun, tur, son];
};

const YANLIS_OLAN: [ad: string, o: Ornek, bugun: number, tur: string, son: number][] = [
  ["16: A sayıldıktan sonra B'ye mal geldi, B onunla sayıldı", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[12, 5, B]] }, 17, "tutuyor", 12],
  ["16'nın aynası: B sayılmadan önce B'den mal çıktı", { once: [5, 4, 0], okutma: [[A, 5, 10], [B, 2, 15]], mal: [[12, -2, B]] }, 5, "tutuyor", 7],
  ["A'dan sayıldıktan sonra çıktı, B'ye sayılmadan önce geldi", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[11, -2, A], [12, 5, B]] }, 15, "tutuyor", 10],
  ["bölümü yazılmamış mal rafa konmamış, adıyla gelen sayılmış", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[11, 2, null], [12, 5, B]] }, 19, "tutuyor", 14],
  ["B boşken gezildi, sonra mal geldi, sonra A sayıldı", { once: [5, 0, 0], okutma: [[A, 5, 10]], mal: [[9.5, 5, B]], gezildi: [[B, 9]] }, 5, "tutuyor", 10],
  ["B'nin hepsi gezilmeden önce adıyla çıktı", { once: [3, 4, 0], okutma: [[A, 3, 10]], mal: [[12, -4, B]], gezildi: [[B, 14]] }, -1, "tutuyor", 3],
  ["B hiç gezilmedi, hepsi adıyla çıktı", { once: [3, 4, 0], okutma: [[A, 3, 10]], mal: [[12, -4, B]] }, -1, "tutuyor", 3],
  ["B gezilirken, ürüne gelinmeden hepsi adıyla çıktı", { once: [3, 4, 0], okutma: [[A, 3, 10]], mal: [[12, -4, B]], gezildi: [[B, 11]] }, -1, "tutuyor", 3],
  ["aynısı, çıkışın bölümü yazılmamış", { once: [3, 4, 0], okutma: [[A, 3, 10]], mal: [[12, -4, null]], gezildi: [[B, 14]] }, -1, "dışarıda", 3],
  ["aynısı, B gezilirken", { once: [3, 4, 0], okutma: [[A, 3, 10]], mal: [[12, -4, null]], gezildi: [[B, 11]] }, -1, "dışarıda", 3],
  ["aynısı, mal Bölümsüz'de kayıtlı", { once: [3, 0, 4], okutma: [[A, 3, 10]], mal: [[12, -4, null]] }, -1, "dışarıda", 3],
  ["17: gelen malın bölümü yazılmamış", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[12, 5, null]] }, 17, "dışarıda", 12],
  ["25: bölümü yazılmamış giriş ve çıkış birbirini götürür", { once: [6, 4, 0], okutma: [[A, 6, 10], [B, 9, 15]], mal: [[11, 5, null], [11.5, -5, null]] }, 15, "dışarıda", 10],
  ["16, B'de bir adet eksik", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 8, 15]], mal: [[12, 5, B]] }, 16, "dışarıda", 12],
  ["50 yazılan mal 45 çıktı", { once: [2, 0, 0], okutma: [[A, 2, 10], [B, 45, 15]], mal: [[12, 50, B]] }, 97, "dışarıda", 52],
  ["adıyla gelen mal henüz rafta değil", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]], mal: [[12, 5, B]] }, 12, "dışarıda", 12],
  ["tek bölümün iki okutması arasında mal geldi", { once: [4, 0, 0], okutma: [[A, 4, 10], [A, 5, 13]], mal: [[12, 5, A]] }, 14, "dışarıda", 9],
  ["B'nin iki okutması arasında mal geldi", { once: [3, 4, 0], okutma: [[B, 4, 10], [A, 3, 11], [B, 5, 13]], mal: [[12, 5, B]] }, 17, "dışarıda", 12],
  ["okutmaların bir kısmı bölümsüz", { once: [3, 4, 0], okutma: [[A, 3, 10], [null, 9, 15]], mal: [[12, 5, B]] }, 17, "dışarıda", 12],
  ["bölümsüz okutmaların arasında mal geldi", { once: [3, 0, 4], okutma: [[null, 4, 10], [A, 3, 10.5], [null, 5, 13]], mal: [[12, 5, null]] }, 17, "dışarıda", 12],
  ["gezilen boş bölümden sonra gelen malın bölümü yazılmamış", { once: [5, 0, 0], okutma: [[A, 5, 10]], mal: [[9.5, 5, null]], gezildi: [[B, 9]] }, 5, "dışarıda", 10],
];
test("sayım sırasındaki hareketin iki kez sayılacağı ürün: açıklanıyorsa tutuyor, açıklanmıyorsa sayımın dışında", () => {
  for (const [ad, o, bugun, tur, son] of YANLIS_OLAN) assert.deepEqual(ozet(o), [bugun, tur, son], ad);
});

const BUGUNKU: [ad: string, o: Ornek, son: number][] = [
  ["14: mal sayılmış bölüme geldi", { once: [5, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]], mal: [[12, 5, A]] }, 12],
  ["15: sayılmış bölümden çıktı", { once: [5, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]], mal: [[11, -2, A]] }, 5],
  ["19: bölümü yazılmamış mal rafa konmadı", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]], mal: [[12, 5, null]] }, 12],
  ["22: Bölümsüz'deki mal sayılırken A'dan çıktı", { once: [0, 0, 10], okutma: [[A, 6, 10], [B, 4, 12]], mal: [[11, -2, A]] }, 8],
  ["23", { once: [0, 0, 10], okutma: [[A, 10, 10]], mal: [[11, -4, A]] }, 6],
  ["26: gezilmiş boş bölüme sonradan geldi", { once: [5, 0, 0], okutma: [[A, 5, 10]], mal: [[11, 5, B]], gezildi: [[B, 9]] }, 10],
  ["hareket yok", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]] }, 7],
  ["hareket yok, bir adet eksik", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 3, 15]] }, 6],
  ["hareket yok, başka bölümün malı bulunamadı", { once: [3, 4, 0], okutma: [[A, 3, 10]], gezildi: [[B, 15]] }, 3],
  ["hiç gezilmeyen bölüme gelen mal, A'da eksik", { once: [3, 0, 0], okutma: [[A, 2, 10]], mal: [[12, 5, B]] }, 7],
  ["boşken gezilen bölüme gelen mal sayım sürerken yine çıktı", { once: [3, 0, 0], okutma: [[A, 3, 10]], mal: [[12, 5, B], [13, -5, B]], gezildi: [[B, 11]] }, 3],
  ["hiç gezilmeyen bölüme gelen mal yine çıktı", { once: [3, 0, 0], okutma: [[A, 3, 10]], mal: [[12, 5, B], [13, -5, B]] }, 3],
  ["bölümü yazılmamış çıkış, sayan hepsini bulmuş", { once: [3, 0, 4], okutma: [[A, 3, 10], [B, 4, 11]], mal: [[12, -4, null]] }, 3],
  ["hareket sayım bittikten sonra", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 4, 15]], mal: [[21, 5, B]] }, 12],
  ["hareket bütün okutmalardan önce", { once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[8, 5, B]], gezildi: [[A, 7], [B, 7.5]] }, 12],
  ["iki okutma arasında hareket var ama rakam tutuyor", { once: [4, 0, 0], okutma: [[A, 3, 10], [A, 1, 13]], mal: [[12, 5, null]] }, 9],
];
test("hareketi okutmaya karışmayan ürün bugünkü gibi yazılır", () => {
  for (const [ad, o, son] of BUGUNKU) assert.deepEqual(ozet(o), [son, "bugünkü", son], ad);
});

test("hiçbir okutmasının bölümü yazılmamış ürüne dokunulmaz", () => {
  assert.deepEqual(ozet({ once: [0, 0, 7], okutma: [[null, 3, 10], [null, 9, 15]], mal: [[12, 5, null]] }), [17, "bugünkü", 17]);
});

test("satırın beklenen adedi, sayanın gördüğü hareketle: tutan üründe sayılanla aynı, dışarıda kalanda değil", () => {
  assert.deepEqual(hesapla({ once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[12, 5, B]] }).beklenen, 12);
  assert.deepEqual(hesapla({ once: [3, 4, 0], okutma: [[A, 3, 10], [B, 8, 15]], mal: [[12, 5, B]] }).beklenen, 12);
  assert.deepEqual(hesapla({ once: [5, 0, 0], okutma: [[A, 5, 10]], mal: [[9.5, 5, B]], gezildi: [[B, 9]] }).beklenen, 5);
  assert.deepEqual(hesapla({ once: [3, 4, 0], okutma: [[A, 3, 10], [B, 9, 15]], mal: [[12, 5, null]] }).beklenen, 7);
});

test("satırın farkı: kasanın farkı; tutan üründe 0, dışarıda kalan ve kasanın hesaplamadığı üründe yok", () => {
  assert.deepEqual(
    [
      { sayilan: 5, beklenen: 7, fark: -2 },
      { sayilan: 12, beklenen: 12, fark: null },
      { sayilan: 11, beklenen: 12, fark: null },
      { sayilan: 5, beklenen: null, fark: null },
    ].map(sayilanFark),
    [-2, 0, null, null],
  );
});

/**
 * Rastgele dükkân: gerçek raflar, belgeler ve sayanın turu. Mal yalnız belgeyle ve yazıldığı anda oynar, sayan gördüğünü okutur.
 * Kayıt doğruysa sayımın sonu da rafların toplamı olmalı
 */
function dukkan(tohum: number, o: { bolumsuzBelge: number; bolumsuzOkutma: number; yanlisKayit: boolean }): { ornek: Ornek; gercek: number } | null {
  const r = rastgele(tohum);
  const bol = [A, B, C];
  const raf = new Map(bol.map((b): [number, number] => [b, r.olur(0.3) ? 0 : 1 + r.tam(8)]));
  const toplam = () => [...raf.values()].reduce((a, n) => a + n, 0);
  const kayitli = bol.map((b) => (r.olur(0.5) ? raf.get(b)! : 0));
  const once = [...kayitli, toplam() - kayitli.reduce((a, n) => a + n, 0) + (o.yanlisKayit ? r.tam(7) - 3 : 0)];
  const mal: Mal[] = [];
  const okutma: Okutma[] = [];
  const gezildi: [number, number][] = [];
  let t = 1;
  const olay = () => {
    const dolu = bol.filter((b) => raf.get(b)! > 0);
    const giris = !dolu.length || r.olur(0.5);
    const b = r.sec(giris ? bol : dolu);
    const adet = giris ? 1 + r.tam(6) : -(1 + r.tam(raf.get(b)!));
    raf.set(b, raf.get(b)! + adet);
    mal.push([++t, adet, r.olur(o.bolumsuzBelge) ? null : b]);
  };
  const sira = bol.map((b) => [r.sayi(), b] as const).sort((x, y) => x[0] - y[0]);
  for (const [, b] of sira) {
    gezildi.push([b, ++t]);
    if (r.olur(0.2)) olay();
    t++;
    if (raf.get(b)) okutma.push([r.olur(o.bolumsuzOkutma) ? null : b, raf.get(b)!, t]);
    if (r.olur(0.35)) olay();
  }
  return okutma.length ? { ornek: { once, okutma, mal, gezildi, bitti: ++t }, gercek: toplam() } : null;
}
function kos(o: Parameters<typeof dukkan>[1], n = 4000) {
  const s = { bugunYanlis: 0, yanlis: 0, bozulan: 0, disarida: 0, disaridaYanlis: 0, tutuyor: 0, bolumsuzYanlis: 0 };
  for (let tohum = 1; tohum <= n; tohum++) {
    const d = dukkan(tohum, o);
    if (!d) continue;
    const x = hesapla(d.ornek);
    if (x.bugun !== d.gercek) s.bugunYanlis++;
    if (x.tur === "dışarıda") {
      s.disarida++;
      if (x.son !== d.gercek) s.disaridaYanlis++;
      continue;
    }
    if (x.tur === "tutuyor") s.tutuyor++;
    if (x.son !== d.gercek) s.yanlis++;
    if (x.son !== d.gercek && d.ornek.okutma.every(([b]) => b === null)) s.bolumsuzYanlis++;
    if (x.son !== d.gercek && x.bugun === d.gercek) s.bozulan++;
  }
  return s;
}

test("rastgele dükkân: bölümler yazılıyken sessiz yanlış kalmaz; kayıt doğruysa dışarıda kalan ürünün stoğu da doğrudur", () => {
  const dogru = kos({ bolumsuzBelge: 0, bolumsuzOkutma: 0, yanlisKayit: false });
  assert.ok(dogru.bugunYanlis > 500, `deneme zayıf: ${JSON.stringify(dogru)}`);
  assert.deepEqual([dogru.yanlis, dogru.disarida], [0, 0], JSON.stringify(dogru));
  const yanlis = kos({ bolumsuzBelge: 0, bolumsuzOkutma: 0, yanlisKayit: true });
  assert.deepEqual([yanlis.yanlis, yanlis.bozulan], [0, 0], JSON.stringify(yanlis));
});

test("rastgele dükkân: bölümü yazılmayan belge ve okutmada da kayıt doğruysa sessiz yanlış yalnız hiç bölümüyle okutulmamış üründe kalır", () => {
  for (const o of [
    { bolumsuzBelge: 0.33, bolumsuzOkutma: 0, yanlisKayit: false },
    { bolumsuzBelge: 0, bolumsuzOkutma: 0.3, yanlisKayit: false },
    { bolumsuzBelge: 0.33, bolumsuzOkutma: 0.3, yanlisKayit: false },
  ]) {
    const x = kos(o);
    assert.deepEqual([x.bozulan, x.disaridaYanlis], [0, 0], `${JSON.stringify(o)} ${JSON.stringify(x)}`);
    // Kalan yanlışlar yalnız hiçbir okutmasının bölümü yazılmamış üründe (bugünkü kural)
    assert.equal(x.yanlis, x.bolumsuzYanlis, `${JSON.stringify(o)} ${JSON.stringify(x)}`);
    assert.ok(x.bugunYanlis > 500, JSON.stringify(x));
  }
});
