// Bölüm sayımının onay işaretleri (docs/MAGAZA-STOK.md › Bölüm sayımı › Onay; src/lib/perakende/bolum-onayi.ts), saf: işaret
// baktığınız ürünlere ve adetlerine bağlıdır, yanıt değişince başka ürüne geçmez; hesaba girmeyen okutulmuş ürün de işaret ister.
// Sunucunun aynı kuralı tests/bolum-sayimi-db.test.ts'te.

import assert from "node:assert/strict";
import { test } from "node:test";

import { bolumOnayBulgulari, onayiHesapla, type BolumOnayCevaplari, type OnaylanacakSatir } from "../src/lib/perakende/bolum-onayi";
import type { BolumHesabi, HesapDisi } from "../src/lib/perakende/bolum-sayimi";
import { isaretlerTamam, type OncekiKayit } from "../src/lib/perakende/onay-noktalari";

const A = 1;
const B = 2;
/** A bölümünde kayıtlı ama bulunmayan (`bulunamayan`) ya da sayılan ürün; B'de `oteki` kayıtlı */
function satir(urunId: number, x: { kayitli: number; sayilan: number | null; oteki?: number; disarida?: HesapDisi }, ek: Partial<OnaylanacakSatir> = {}): OnaylanacakSatir {
  const adli = x.kayitli + (x.oteki ?? 0);
  const hesap: BolumHesabi = {
    an: 1,
    beklenen: x.disarida ? null : adli,
    adli,
    adsiz: false,
    adsizBastan: false,
    belgeToplami: 0,
    bolumler: [{ id: A, sayilan: x.sayilan, ilk: 1, kayitli: x.kayitli, mal: x.sayilan ?? 0 }],
    oteki: x.oteki ? [[B, x.oteki]] : [],
    ...(x.disarida ? { disarida: x.disarida } : {}),
  };
  return { urunId, hesap, sayilan: x.sayilan ?? 0, cikarildi: false, kasadaYok: false, ...ek };
}
const once = (id: number): [number, OncekiKayit] => [id, { id: 3, tur: "sayim", adet: 5, an: "2026-12-20T10:00:00.000Z" }];
const isaretler = (l: OnaylanacakSatir[], g: BolumOnayCevaplari = {}) =>
  bolumOnayBulgulari(onayiHesapla(l, g, false), { onceki: new Map(l.map((x) => once(x.urunId))), bilinmeyenler: [], telefonlar: [], yolda: { sayi: 0, belgeler: [] } }).isaretler;

test("azalan işareti baktığınız üründür: yanıt değişip aynı sayıda ve adette başka ürün azalınca yeniden istenir", () => {
  const l = [satir(10, { kayitli: 4, sayilan: null }), satir(20, { kayitli: 4, sayilan: null })];
  const cevap = (sifirlanan: number): BolumOnayCevaplari => ({ bulunamayan: "bolumsuz", urunler: [[sifirlanan, "sifirla"]] });
  const ilk = isaretler(l, cevap(10));
  const ikinci = isaretler(l, cevap(20));
  assert.deepEqual([ilk.length, ikinci.length], [1, 1]);
  assert.match(ilk[0], /^azalan:1:4:/);
  assert.match(ikinci[0], /^azalan:1:4:/);
  assert.equal(isaretlerTamam(ikinci, ilk), false, "10'a bakıldı, 20'ye bakılmadı");
  assert.deepEqual(isaretler(l, cevap(10)), ilk, "aynı yanıta dönülünce bakılmış olan geçer");
  assert.deepEqual(isaretler([...l].reverse(), cevap(10)), ilk, "satırların sırası işareti değiştirmez");
});

test("başka bölümde de kayıtlı işareti ürünlere ve artan adetlere bağlı", () => {
  const artan = (n10: number, n20: number) => isaretler([satir(10, { kayitli: 1, sayilan: 1 + n10, oteki: 3 }), satir(20, { kayitli: 1, sayilan: 1 + n20, oteki: 3 })]);
  const [x, y, z] = [artan(2, 0), artan(0, 2), artan(1, 1)];
  for (const i of [x, y]) assert.match(i[0], /^baska:1:2:/);
  assert.match(z[0], /^baska:2:2:/);
  assert.equal(new Set([x[0], y[0], z[0], artan(3, 1)[0], artan(1, 3)[0]]).size, 5);
});

test("okutulan ama hesaba girmeyen ürün işaret ister; okutulmamışı, sayımdan çıkarılanı ve kasada olmayanı bu kutuya girmez", () => {
  const ortak = satir(10, { kayitli: 5, sayilan: 13, disarida: "kasada_ortak" });
  const metre = satir(20, { kayitli: 5, sayilan: 2, disarida: "adetsiz" });
  const [i, ...baska] = isaretler([ortak, metre, satir(30, { kayitli: 5, sayilan: 5 })]);
  assert.match(i, /^disarida:2:15:/);
  assert.deepEqual(baska, []);
  assert.deepEqual(isaretler([satir(10, { kayitli: 5, sayilan: null, disarida: "kasada_ortak" })]), []);
  assert.deepEqual(isaretler([{ ...ortak, cikarildi: true }]), []);
  assert.deepEqual(isaretler([{ ...ortak, kasadaYok: true }]), ["kasada_yok:1"]);
});
