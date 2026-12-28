// Mağaza'nın bölüm sayımı ve önceki sayımların toplanması (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri; src/lib/perakende/
// yer-toplami.ts), saf: örneklerin her satırı, sonraki sayımın girdisi ve tohumlu küçük mağazaların raflarda gerçekten duran
// malla karşılaştırılması. Veritabanındaki eşi tests/magaza-bolum-sayimi-db.test.ts.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { bolumSonucu, type BolumHesabi, type HesapCevabi } from "../src/lib/perakende/bolum-sayimi";
import { toplamaHesabi, yerSonrasi, yerToplami, type AcikHareket, type SayimOlayi, type YerDurumu, type YerGirdisi } from "../src/lib/perakende/yer-toplami";
import { rastgele, type Rastgele } from "./helpers/bolum-dunyasi";

const topla = (l: readonly number[]) => l.reduce((a, n) => a + n, 0);
const isaretli = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const say = (n: number) => (n < 0 ? `−${-n}` : `${n}`);
type Satir = BolumHesabi & { yer: YerGirdisi };

// ---------------------------------------------------------------- Bir sayım

interface OrnekSayim {
  /** Bölümlerin önceki sayımdan kalan adetleri */
  once?: Record<number, number>;
  acik?: AcikHareket[];
  kitap?: number;
  /** Kasanın beklediği */
  E: number;
  giris?: number;
  cikis?: number;
  /** Bölümde bulunan; null: kayıtlıydı, bulunmadı */
  sayilan: Record<number, number | null>;
  ek?: Pick<YerGirdisi, "hareket" | "gezildi" | "eski">;
  adsiz?: true;
  cevap?: HesapCevabi;
}
function satir(x: OrnekSayim): { h: Satir; once: [number, number][] } {
  const once = Object.entries(x.once ?? {}).map(([id, n]): [number, number] => [Number(id), n]);
  const sayilan = Object.entries(x.sayilan).map(([id, n]): [number, number | null] => [Number(id), n]);
  const acik = x.acik ?? [];
  const adli = topla(once.map((y) => y[1]));
  return {
    once,
    h: {
      an: 100,
      beklenen: x.E,
      adli,
      adsiz: x.adsiz ?? false,
      adsizBastan: false,
      belgeToplami: 0,
      bolumler: sayilan.map(([id, n]) => ({ id, sayilan: n, ilk: 100, kayitli: once.find((y) => y[0] === id)?.[1] ?? 0, mal: n ?? 0 })).filter((y) => y.sayilan !== null || y.kayitli > 0),
      oteki: once.filter(([id]) => !sayilan.some((y) => y[0] === id)),
      yer: {
        durum: { kitap: x.kitap ?? (once.length ? adli + topla(acik.map((y) => y[1])) : null), bolumler: once.map(([id, n]) => [id, n, 0]), acik },
        giris: x.giris ?? 0,
        cikis: x.cikis ?? 0,
        ...x.ek,
      },
    },
  };
}
/** "+4 → 9; bölümler 5+4, açık −2" */
function yazi(x: OrnekSayim): string {
  const { h, once } = satir(x);
  const r = bolumSonucu(h, x.cevap);
  if (r.durum === "yanit") return `soru: ${r.bulunamayan} bulunamadı`;
  if (r.durum !== "tamam") return r.durum;
  const sonra = [...new Map([...once, ...r.sonra]).values()].filter(Boolean);
  return `${isaretli(r.fark)} → ${say(r.toplam)}; bölümler ${sonra.join("+") || "0"}${r.bolumsuzSonra ? `, açık ${say(r.bolumsuzSonra)}` : ""}${r.eksikSorulur ? ", kalan sorulur" : ""}`;
}

const HAREKETLI = { ek: { hareket: true as const } };
const IKI = { once: { 1: 5, 2: 4 } };
/** 5 + 4; arada 1 satıldı, 3 geldi, sonra bölümsüz tam sayım 11 buldu: satışla gelen birbirine karışmış, açık +2 */
const TAMDAN_SONRA = { ...IKI, acik: [[50, 2]] as AcikHareket[], E: 11, ek: { eski: [1, 2] } };
const SAYIMLAR: [ad: string, OrnekSayim, bekle: string][] = [
  ["A1 ilk bölüm, kasada 0", { E: 0, sayilan: { 1: 5 } }, "+5 → 5; bölümler 5"],
  ["A2 ikinci bölüm toplama eklenir", { once: { 1: 5 }, E: 5, sayilan: { 2: 4 } }, "+4 → 9; bölümler 5+4"],
  ["A3 aynı bölüm yeniden sayılınca yalnız o değişir", { ...IKI, E: 9, sayilan: { 1: 6 } }, "+1 → 10; bölümler 6+4"],
  ["A4 2 satıldı, sayılan bölümden", { ...IKI, E: 7, sayilan: { 1: 3 } }, "0 → 7; bölümler 3+4"],
  ["A5 2 satıldı, öbür bölümden", { ...IKI, E: 7, sayilan: { 1: 5 } }, "0 → 7; bölümler 5+4, açık −2"],
  ["A6 2 satıldı, 1 kayıp", { ...IKI, E: 7, sayilan: { 1: 2 } }, "−1 → 6; bölümler 2+4"],
  ["A7 A5'ten sonra öbür bölüm de sayıldı", { ...IKI, acik: [[50, -2]], E: 7, sayilan: { 2: 2 } }, "0 → 7; bölümler 5+2"],
  ["A8 1 iade geldi", { ...IKI, E: 10, sayilan: { 1: 6 } }, "0 → 10; bölümler 6+4"],
  ["A9 10 mal kabul, sayılan bölüme kondu", { ...IKI, E: 19, giris: 10, sayilan: { 2: 14 } }, "0 → 19; bölümler 5+14"],
  ["A10 10 mal kabul, sayılan bölümde değil", { ...IKI, E: 19, giris: 10, sayilan: { 2: 4 } }, "0 → 19; bölümler 5+4, açık 10"],
  ["A11 10 geldi, 4 satıldı", { ...IKI, E: 15, giris: 10, sayilan: { 1: 14 } }, "0 → 15; bölümler 14+4, açık −3"],
  ["A12 3'ü depoya gitti", { ...IKI, E: 6, cikis: 3, sayilan: { 1: 5 } }, "0 → 6; bölümler 5+4, açık −3"],
  ["A13 2 satıldı, yeni bölüm", { ...IKI, E: 7, sayilan: { 3: 3 } }, "+3 → 10; bölümler 5+4+3, açık −2"],
  ["A14 hepsi satıldı", { once: { 1: 5 }, E: 0, sayilan: { 1: null } }, "0 → 0; bölümler 0"],
  ["A15 2 satıldı, bölümde hiç yok", { once: { 1: 5 }, E: 3, sayilan: { 1: null } }, "soru: 3 bulunamadı"],
  ["A15b eksik say", { once: { 1: 5 }, E: 3, sayilan: { 1: null }, cevap: { bulunamayan: "sifirla" } }, "−3 → 0; bölümler 0"],
  ["A15c başka yerde olabilir, toplam değişmesin", { once: { 1: 5 }, E: 3, sayilan: { 1: null }, cevap: { bulunamayan: "bolumsuz" } }, "0 → 3; bölümler 0, açık 3"],
  ["A15d bölümün eski adedi kalsın", { once: { 1: 5 }, E: 3, sayilan: { 1: null }, cevap: { bulunamayan: "birak" } }, "0 → 3; bölümler 5, açık −2"],
  ["A16 tek sayımda iki bölüm", { E: 0, sayilan: { 1: 5, 2: 4 } }, "+9 → 9; bölümler 5+4"],
  ["A17 sayarken satıldı, sayılmış bölümden", { ...IKI, ...HAREKETLI, E: 9, sayilan: { 1: 5, 2: 4 } }, "0 → 9; bölümler 5+4"],
  ["A18 sayarken satıldı, sayılacak bölümden", { ...IKI, ...HAREKETLI, E: 9, sayilan: { 1: 5, 2: 3 } }, "0 → 9; bölümler 5+3, açık 1"],
  ["A19 aynısı, satış olmasaydı", { ...IKI, E: 9, sayilan: { 1: 5, 2: 3 } }, "−1 → 8; bölümler 5+3"],
  ["A20 eksi stok", { E: -2, sayilan: { 1: 4 } }, "+6 → 4; bölümler 4"],
  ["A21 kasada 100, ilk bölüm 30", { E: 100, sayilan: { 1: 30 } }, "0 → 100; bölümler 30, açık 70"],
  ["A22 sonra 60; bütün bölümler gezildi", { once: { 1: 30 }, acik: [[50, 70]], E: 100, ek: { gezildi: 60 }, sayilan: { 2: 60 } }, "0 → 100; bölümler 30+60, açık 10, kalan sorulur"],
  ["A22b eksik say", { once: { 1: 30 }, acik: [[50, 70]], E: 100, ek: { gezildi: 60 }, sayilan: { 2: 60 }, cevap: { kalan: "eksik" } }, "−10 → 90; bölümler 30+60, kalan sorulur"],
  ["A22c bütün bölümler tek sayımda", { E: 12, ek: { gezildi: 100 }, sayilan: { 1: 5, 2: 4 } }, "0 → 12; bölümler 5+4, açık 3, kalan sorulur"],
  ["A22d eksik say", { E: 12, ek: { gezildi: 100 }, sayilan: { 1: 5, 2: 4 }, cevap: { kalan: "eksik" } }, "−3 → 9; bölümler 5+4, kalan sorulur"],
  ["A22e bütün bölümler sayıldı, ürün hiçbirinde yok", { E: 12, ek: { gezildi: 100 }, sayilan: {} }, "0 → 12; bölümler 0, açık 12, kalan sorulur"],
  ["A22f eksik say", { E: 12, ek: { gezildi: 100 }, sayilan: {}, cevap: { kalan: "eksik" } }, "−12 → 0; bölümler 0, kalan sorulur"],
  ["A22g aynısı, kasada eksi", { E: -2, ek: { gezildi: 100 }, sayilan: {} }, "+2 → 0; bölümler 0"],
  ["A23 iki bölüm sayılırken mal kabul", { ...IKI, E: 9, adsiz: true, sayilan: { 1: 5, 2: 10 } }, "yeniden"],
  ["A24 bölümsüz eski tam sayımdan sonra", { kitap: 4, acik: [[50, 4]], E: 4, sayilan: { 1: 5 } }, "+1 → 5; bölümler 5"],
  ["A25 bölümü bölümsüz tam sayımdan eski, 1 eksik bulundu", { ...TAMDAN_SONRA, sayilan: { 1: 4 } }, "soru: 1 bulunamadı"],
  ["A25b başka yerde olabilir, toplam değişmesin", { ...TAMDAN_SONRA, sayilan: { 1: 4 }, cevap: { bulunamayan: "bolumsuz" } }, "0 → 11; bölümler 4+4, açık 3"],
  ["A25c eski adet kalsın: okutulan bölümün adedi yine okutulandır", { ...TAMDAN_SONRA, sayilan: { 1: 4 }, cevap: { bulunamayan: "birak" } }, "0 → 11; bölümler 4+4, açık 3"],
  ["A25d eksik say", { ...TAMDAN_SONRA, sayilan: { 1: 4 }, cevap: { bulunamayan: "sifirla" } }, "−1 → 10; bölümler 4+4, açık 2"],
  ["A25e tam sayımdan sonraki satış açıklar", { ...TAMDAN_SONRA, E: 10, sayilan: { 1: 4 } }, "0 → 10; bölümler 4+4, açık 2"],
  ["A25f fazla bulundu", { ...TAMDAN_SONRA, sayilan: { 1: 7 } }, "0 → 11; bölümler 7+4"],
  ["A25g sayılan bölüm tam sayımdan yeni", { ...TAMDAN_SONRA, ek: { eski: [2] }, sayilan: { 1: 4 } }, "−1 → 10; bölümler 4+4, açık 2"],
  ["A25h biri okutuldu, biri hiç bulunmadı", { ...TAMDAN_SONRA, sayilan: { 1: 4, 2: null }, cevap: { bulunamayan: "birak" } }, "0 → 11; bölümler 4+4, açık 3"],
];

// ---------------------------------------------------------------- Önceki sayımların toplamı

/** `b`: kasanın beklediği, `c`: okutulan (yok: yalnız kasanın rakamı), `s`: bölüm, `f`: yazılan düzeltme */
interface Olay extends Partial<Pick<SayimOlayi, "giris" | "cikis" | "duzeltme" | "secili" | "supheli" | "yerlesim">> {
  b: number;
  c?: number;
  s?: number;
  f?: number;
}
const olaylar = (l: readonly Olay[]): SayimOlayi[] =>
  l.map(({ b, c, s, f, ...x }, i) => ({ an: 10 * (i + 1), beklenen: b, fark: f ?? (c ?? b) - b, giris: 0, cikis: 0, duzeltme: 0, bulunan: c === undefined ? null : { sayilan: [[s ?? i + 1, c]] }, secili: c !== undefined, ...x }));

const K1: Olay = { b: 0, c: 5 };
const K2: Olay = { b: 5, c: 4 };
/** Ad, olaylar, bugünkü stok, beklenen yazı, son sayımdan sonraki elle düzeltme */
const TOPLAMALAR: [ad: string, Olay[], bugun: number, bekle: string, son?: number][] = [
  ["B1 satış yok", [K1, K2], 4, "+5 → 9; 5+4"],
  ["B2 ilk sayımdan önce satış", [{ b: -2, c: 5 }, K2], 4, "+5 → 9; 5+4"],
  ["B3 iki sayım arasında 1 satış", [K1, { b: 4, c: 4 }], 4, "+4 → 8, en çok 9; 5+4"],
  ["B4 son sayımdan sonra 1 satış", [K1, K2], 3, "+5 → 8; 5+4"],
  ["B5 önce, arada ve sonra satış", [{ b: -1, c: 5 }, { b: 4, c: 4 }], 2, "+4 → 6, en çok 7; 5+4"],
  ["B6 arada 1 iade", [K1, { b: 6, c: 4 }], 4, "+5 → 9, en çok 10; 5+4"],
  ["B7 sonra 1 iade", [K1, K2], 5, "+5 → 10; 5+4"],
  ["B8 arada 3 mal kabul", [K1, { b: 8, c: 4, giris: 3 }], 4, "+5 → 9, en çok 12; 5+4"],
  ["B9 arada 100 geldi, ikinci bölümde 104", [K1, { b: 105, c: 104, giris: 100 }], 104, "+5 → 109, en çok 209; 5+104"],
  ["B10 arada 100 geldi, ikinci bölümde 4", [K1, { b: 105, c: 4, giris: 100 }], 4, "+101 → 105, en çok 109; 5+4"],
  ["B11 arada 3 geldi, 2 satıldı", [K1, { b: 6, c: 4, giris: 3 }], 4, "+3 → 7, en çok 12; 5+4"],
  ["B12 arada depoya 2 gitti", [K1, { b: 3, c: 4, cikis: 2 }], 4, "+3 → 7, en çok 9; 5+4"],
  ["B13 arada depodan 6 geldi", [K1, { b: 11, c: 4, giris: 6 }], 4, "+7 → 11, en çok 15; 5+4"],
  ["B14 sonra depoya 2 gitti", [K1, K2], 2, "+5 → 7; 5+4"],
  ["B15 aynı yer iki kez, aynı ad", [{ ...K1, s: 1 }, { ...K2, s: 1 }], 4, "0 → 4; 4"],
  ["B16 aynı yer iki kez, ayrı adlar", [K1, { b: 5, c: 5 }], 5, "+5 → 10; 5+5"],
  ["B17 ürün yalnız ilk sayımda, sonra 1 satış", [{ b: 0, c: 7 }], 6, "0 → 6; 7"],
  ["B18 ikinci sayımda yok, Sıfırla denmiş", [{ b: 0, c: 7 }, { b: 7, c: 0 }], 0, "+7 → 7; 7"],
  ["B19 B18'den sonra 2 satış", [{ b: 0, c: 7 }, { b: 7, c: 0 }], -2, "+7 → 5; 7"],
  ["B20 üçüncü sayım kasa yanıtladıktan sonra iptal", [K1, K2, { b: 4, c: 3, f: 0 }], 4, "+8 → 12; 5+4+3"],
  ["B21 üçüncü sayım uygulandı", [K1, K2, { b: 4, c: 3 }], 3, "+9 → 12; 5+4+3"],
  ["B22 sonra 5 elle düzeltme, sayımın yerine", [K1, K2], 9, "0 → 9; 5+4", 5],
  ["B23 aynısı, gelen maldı", [K1, K2], 9, "+5 → 14; 5+4"],
  ["B24 bugünkü stok −2", [K1, K2], -2, "+5 → 3; 5+4"],
  ["B25 sonra 12 satış", [K1, K2], -8, "toplanmaz (−3)"],
  ["B26 ikinci kez, aynı sayımlar", [K1, K2, { b: 4, f: 5 }], 9, "0 → 9; 5+4"],
  ["B27 unutulan sayım da seçildi", [{ b: 0, c: 3 }, { b: 3, c: 5 }, K2, { b: 4, f: 5 }], 9, "+3 → 12; 3+5+4"],
  ["B28 ilk sayım çıkarıldı", [{ b: 0, f: 5 }, { ...K2, s: 2 }, { b: 4, f: 5 }], 9, "−5 → 4; 4"],
  ["B29 ilk bölüm satıştan sonra yeniden sayıldı", [{ ...K1, s: 1 }, { b: 4, c: 4, s: 2 }, { b: 4, c: 5, s: 1 }], 5, "+4 → 9; 5+4"],
  ["B30 5, 4, satış, ilk bölüm yeniden 4", [{ ...K1, s: 1 }, { ...K2, s: 2 }, { b: 3, c: 4, s: 1 }], 4, "+4 → 8; 4+4"],
  ["B31 aradaki sayım yok sayıldı", [{ ...K1, s: 1 }, { b: 5, f: 4 }, { b: 9, c: 4, s: 2 }], 4, "+5 → 9; 5+4"],
  ["B32 toplamadan önce bir bölüm sayılmış", [{ ...K1, s: 1 }, { ...K2, s: 2 }, { b: 4, c: 5, f: 1, s: 1, secili: false }], 5, "+4 → 9; 5+4"],
  ["B33 beş sayım, arada birer satış", [K1, { b: 4, c: 4 }, { b: 3, c: 3 }, { b: 2, c: 2 }, { b: 1, c: 6 }], 5, "+10 → 15, en çok 19; 5+4+3+2+6"],
  ["B34 arada 12 satış", [K1, { b: -7, c: 4 }], 4, "0 → 4, en çok 9; 5+4"],
  ["B35 sonra bölümlü tam sayım", [K1, K2, { b: 4, f: 4, yerlesim: [[1, 6], [2, 2]] }], 8, "0 → 8; 6+2"],
  ["B36 tek sayım", [{ ...K1, s: 1 }], 5, "0 → 5; 5"],
  ["B37 ikinci yerde bulunmadı, satış yok", [{ b: 0, c: 7 }, { b: 7, c: 0, f: 0 }], 7, "0 → 7; 7"],
  ["B38 aynısı, arada 1 satış", [{ b: 0, c: 7 }, { b: 6, c: 0, f: 0 }], 6, "0 → 6, en çok 7; 7"],
  ["B39 ilk yerde bulunmadı, arada 1 satış", [{ b: 5, c: 0, f: 0 }, { b: 4, c: 4 }], 4, "0 → 4; 4"],
  ["B40 B38, ikincisinde Sıfırla denmiş", [{ b: 0, c: 7 }, { b: 6, c: 0 }], 0, "+6 → 6, en çok 7; 7"],
  ["B41 ikinci sayım sürerken satıldı", [K1, { ...K2, supheli: true }], 4, "+5 → 9, emin değil; 5+4"],
  ["B42 üç yer, ikincisinde yok, arada 1 satış", [K1, { b: 5, c: 0, f: 0 }, { b: 4, c: 4 }], 4, "+4 → 8, en çok 9; 5+4"],
  ["B43 aynı ada iki sayım, yenisinde bulunmadı", [{ b: 0, c: 7, s: 1 }, { b: 7, f: 0, supheli: true }], 7, "0 → 7, emin değil; 7"],
];

describe("Mağaza'nın bölüm sayımı: tek sayım", () => {
  for (const [ad, x, bekle] of SAYIMLAR) test(ad, () => assert.equal(yazi(x), bekle));

  test("yanıtlar ve durum kapıları: hesap dışı ürün, sonucu gelmeyen satır ve eksiye düşen toplam", () => {
    const { h } = satir({ ...IKI, E: 9, sayilan: { 1: 6 } });
    assert.equal(bolumSonucu({ ...h, disarida: "adetsiz" }).durum, "disarida");
    assert.equal(bolumSonucu({ ...h, beklenen: null }).durum, "kasa");
    assert.equal(yazi({ once: { 1: 5 }, E: -4, sayilan: { 1: null } }), "+4 → 0; bölümler 0", "bölümde hiç yok: toplam eksi kalmaz");
    assert.deepEqual(bolumSonucu(h).baskaYerde, [{ id: 2, kayitli: 4, sayimda: false }], "artan ürünün öbür bölümleri söylenir");
  });

  test("sıradaki sayımın girdisi: toplam değişmez, bölümün son sayımı ve açık hareketin anı taşınır", () => {
    const { h } = satir({ ...IKI, E: 7, sayilan: { 1: 5 } });
    const d = yerSonrasi(h, 7);
    assert.deepEqual(d, { kitap: 7, bolumler: [[1, 5, 100], [2, 4, 0]], acik: [[100, -2]] });
    assert.equal(yerToplami(d), 7);
  });
});

describe("önceki sayımların toplanması", () => {
  for (const [ad, l, bugun, bekle, son] of TOPLAMALAR)
    test(ad, () => {
      const o = olaylar(l);
      const h = toplamaHesabi(o, son ?? 0)!;
      const yeni = bugun + h.fark;
      const yaz = yeni < 0 ? `toplanmaz (${say(yeni)})` : `${isaretli(h.fark)} → ${yeni}${h.enCok > h.fark ? `, en çok ${bugun + h.enCok}` : h.emin ? "" : ", emin değil"}; ${h.durum.bolumler.map((x) => x[1]).join("+")}`;
      assert.equal(yaz, bekle);
      // Toplama uygulandıktan sonra aynı sayımlar bir daha seçilirse yazılacak bir şey kalmaz
      const iki = toplamaHesabi([...o, { an: 1_000, beklenen: bugun, fark: h.fark, giris: 0, cikis: 0, duzeltme: son ?? 0, bulunan: null }])!;
      assert.equal(iki.fark, 0);
    });

  test("arşivlenen bölüm o andan sonra boştur, malı toplamda durur; sonra sayılan başka bölüm onu bulabilir", () => {
    const o = olaylar([{ ...K1, s: 1 }, { ...K2, s: 2 }, { b: 4, f: 5 }]);
    const h = (l: SayimOlayi[], arsivler: [number, number][]) => {
      const r = toplamaHesabi(l, 0, arsivler)!;
      return [r.fark, r.durum.bolumler.map((x) => [x[0], x[1]]), r.durum.acik.map((x) => x[1])];
    };
    assert.deepEqual(h(o, [[1, 35]]), [0, [[2, 4]], [5]], "toplamadan sonra arşivlendi");
    // 5'i ikinci bölüme taşıdılar, sonra orası sayıldı: 9
    const sonra: SayimOlayi = { an: 40, beklenen: 9, fark: 0, giris: 0, cikis: 0, duzeltme: 0, bulunan: { sayilan: [[2, 9]] } };
    assert.deepEqual(h([...o, sonra], [[1, 35]]), [0, [[2, 9]], []]);
    assert.deepEqual(h([...o, sonra], []), [5, [[1, 5], [2, 9]], []], "arşiv bilinmeseydi 5 iki kez sayılırdı");
    assert.deepEqual(h(o, [[1, 5]]), [0, [[1, 5], [2, 4]], []], "sayımdan önceki arşiv sayımı silmez");
  });

  test("hiçbir seçilen sayımda bulunmayan ürün toplanmaz", () => {
    assert.equal(toplamaHesabi(olaylar([{ b: 3, c: 0, f: 0 }, { b: 3, c: 0, f: 0 }])), null);
    assert.equal(toplamaHesabi(olaylar([{ b: 3 }])), null);
  });
});

// ---------------------------------------------------------------- Küçük mağazalar

/** Tek ürünlü mağaza: raflar, kasanın defteri (etkin anıyla) ve panelin bildiği belgeler */
class Magaza {
  kasa: { an: number; adet: number }[] = [];
  mallar: { an: number; adet: number }[] = [];
  satislar: number[] = [];
  constructor(
    readonly g: Rastgele,
    readonly raf: number[],
    kasada: number,
  ) {
    this.kasa.push({ an: -1, adet: kasada });
  }
  toplam = (t = Infinity) => topla(this.kasa.filter((x) => x.an <= t).map((x) => x.adet));
  gercek = () => topla(this.raf);
  hareket(an: number, mal: boolean) {
    const dolu = this.raf.flatMap((n, i) => (n > 0 ? [i] : []));
    if (mal && this.g.olur(0.25)) {
      const n = 1 + this.g.tam(6);
      this.raf[this.g.tam(this.raf.length)] += n;
      this.kasa.push({ an, adet: n });
      this.mallar.push({ an, adet: n });
    } else if (dolu.length) {
      const i = this.g.sec(dolu);
      const cikis = mal && this.g.olur(0.15);
      this.raf[i]--;
      this.kasa.push({ an, adet: -1 });
      if (cikis) this.mallar.push({ an, adet: -1 });
      else this.satislar.push(an);
    }
  }
  belgeler(bas: number, son: number) {
    const l = this.mallar.filter((x) => x.an > bas && x.an <= son).map((x) => x.adet);
    return { giris: topla(l.filter((n) => n > 0)), cikis: -topla(l.filter((n) => n < 0)) };
  }
}

describe("tohumlu küçük mağazalar, raflardaki gerçek malla", () => {
  test("bölüm bölüm sayım: toplam hep bölümler ve açık; doğru stok bozulmaz; bütün bölümlerin tek sayımı stoğu raftakine getirir", () => {
    let sayim = 0;
    for (let tohum = 1; tohum <= 600; tohum++) {
      const g = rastgele(tohum);
      const n = 2 + g.tam(3);
      const raf = Array.from({ length: n }, () => (g.olur(0.3) ? 0 : g.tam(8)));
      const m = new Magaza(g, raf, g.olur(0.5) ? topla(raf) : g.tam(12) - 2);
      let durum: YerDurumu = { kitap: null, bolumler: [], acik: [] };
      let onceki = -Infinity;
      const gezilme = new Map<number, number>();
      let an = 0;
      const sayilacak = (tur: number) => (tur < 6 ? [...new Set([g.tam(n), g.tam(n)])] : raf.map((_, i) => i));
      for (let tur = 0; tur <= 6; tur++) {
        const sakin = tur === 6;
        for (let i = sakin ? 0 : g.tam(4); i > 0; i--) m.hareket(++an, true);
        const once = m.gercek() - m.toplam();
        const okutma: { bolum: number; an: number; adet: number }[] = [];
        for (const bolum of sayilacak(tur)) {
          okutma.push({ bolum, an: ++an, adet: m.raf[bolum] });
          // Sayım sürerken yalnız satış: arada mal gelirse ürün baştan sayılır (A23)
          if (!sakin && g.olur(0.3)) m.hareket(++an, false);
        }
        const bitti = ++an;
        const bulunan = okutma.filter((x) => x.adet > 0);
        const T = bulunan.length ? Math.min(...bulunan.map((x) => x.an)) : bitti;
        const eski = new Map(durum.bolumler.map((x) => [x[0], x[1]]));
        const bolumler = okutma.map((x) => ({ id: x.bolum, sayilan: x.adet || null, ilk: x.an, kayitli: eski.get(x.bolum) ?? 0, mal: x.adet })).filter((x) => x.sayilan || x.kayitli);
        const disi = m.raf.flatMap((_, i) => (okutma.some((x) => x.bolum === i) ? [] : [gezilme.get(i)]));
        for (const x of okutma) gezilme.set(x.bolum, okutma[0].an);
        if (!bolumler.length && disi.length) continue;
        const gezildi = disi.includes(undefined) ? undefined : Math.min(T, ...(disi as number[]));
        // Ürünün bulunmadığı bölüm bitişe dek aranmıştır: oradan arada satılan parça "bulunamadı" ya da "kalan" görünür
        const son = okutma.some((x) => !x.adet && (gezildi !== undefined || eski.get(x.bolum))) ? bitti : Math.max(T, ...bulunan.map((x) => x.an));
        const h: Satir = {
          an: T,
          beklenen: m.toplam(T),
          adli: topla([...eski.values()]),
          adsiz: false,
          adsizBastan: false,
          belgeToplami: 0,
          bolumler,
          oteki: [...eski].filter(([id]) => !okutma.some((x) => x.bolum === id)),
          yer: { durum, ...(onceki === -Infinity ? { giris: 0, cikis: 0 } : m.belgeler(onceki, T)), ...(gezildi === undefined ? {} : { gezildi }), ...(okutma.length > 1 && m.satislar.some((x) => x > T && x <= son) ? { hareket: true as const } : {}) },
        };
        const cevap: HesapCevabi = { bulunamayan: "sifirla", kalan: "eksik" };
        const r = bolumSonucu(h, cevap);
        assert.equal(r.durum, "tamam", `tohum ${tohum}`);
        if (r.fark) m.kasa.push({ an: T, adet: r.fark });
        durum = yerSonrasi({ ...h, cevap }, h.beklenen! + r.fark);
        onceki = T;
        sayim++;
        assert.equal(yerToplami(durum), h.beklenen! + r.fark, `tohum ${tohum}: toplam = bölümler + açık`);
        assert.ok(durum.bolumler.every((x) => x[1] > 0));
        for (const x of r.sonra) assert.equal(durum.bolumler.find((y) => y[0] === x[0])?.[1] ?? 0, x[1]);
        if (once === 0) assert.equal(m.gercek(), m.toplam(), `tohum ${tohum}, tur ${tur}: doğru stok bozuldu`);
      }
      assert.equal(m.toplam(), m.gercek(), `tohum ${tohum}: bütün bölümler sayıldıktan sonra`);
    }
    assert.ok(sayim > 3_000, String(sayim));
  });

  test("toplama: emin denen ürünün stoğu raftakidir, emin olunmayan aralığın dışına çıkmaz; bugünkü stoktan bağımsızdır", () => {
    let emin = 0;
    let listeli = 0;
    for (let tohum = 1; tohum <= 3_000; tohum++) {
      const g = rastgele(tohum);
      const n = 2 + g.tam(3);
      const raf = Array.from({ length: n }, () => (g.olur(0.4) ? 0 : g.tam(8)));
      const m = new Magaza(g, raf, g.tam(12) - 3);
      const mal = g.olur(0.5);
      let an = 0;
      let onceki = -Infinity;
      const l: SayimOlayi[] = [];
      for (let bolum = 0; bolum < n; bolum++) {
        for (let i = g.olur(0.5) ? 0 : 1 + g.tam(3); i > 0; i--) m.hareket(++an, mal);
        const T = ++an;
        const beklenen = m.toplam(T);
        // Eskiden her bölüm ayrı tam sayımdı: okutulan toplamın yerine geçti; okutulmayan ya sıfırlandı ya değişmedi
        const fark = raf[bolum] || g.olur(0.4) ? raf[bolum] - beklenen : 0;
        l.push({ an: T, beklenen, fark, ...(onceki === -Infinity ? { giris: 0, cikis: 0 } : m.belgeler(onceki, T)), duzeltme: 0, bulunan: { sayilan: [[bolum + 1, raf[bolum]]] }, secili: true });
        if (fark) m.kasa.push({ an: T, adet: fark });
        onceki = T;
      }
      const h = toplamaHesabi(l);
      if (!h) continue;
      const bas = toplamaHesabi(l)!.fark;
      for (let i = g.tam(4); i > 0; i--) m.hareket(++an, mal);
      assert.equal(h.fark, bas, "sonraki satış farkı değiştirmez");
      const eksik = m.gercek() - m.toplam();
      assert.ok(h.enCok >= h.fark, `tohum ${tohum}`);
      if (h.emin) {
        emin++;
        assert.equal(h.fark, eksik, `tohum ${tohum}: emin denen yanlış`);
      } else {
        listeli++;
        assert.ok(eksik >= h.fark && eksik <= h.enCok, `tohum ${tohum}: ${eksik}, aralık ${h.fark}..${h.enCok}`);
      }
    }
    assert.ok(emin > 800 && listeli > 800, `${emin}/${listeli}`);
  });
});
