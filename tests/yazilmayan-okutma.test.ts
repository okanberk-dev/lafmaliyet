// Kapanmış belgeye gelip yazılmayan okutmaların kaydı, saf kural (src/lib/perakende/yazilmayan-okutma.ts;
// docs/MAGAZA-STOK.md › Yazılmayan okutmalar): cihaz başına her barkod bir kez ve toplam adediyle; aynı gönderim yeniden
// gelince artmaz; barkod düşmez; iz sınırlı. Geri alma ve düzeltme bir kez sayılır, asıl okutmanın satırından düşer; sonradan
// belgeye giren okutma kayıttan çıkar.

import assert from "node:assert/strict";
import { test } from "node:test";

import { YAZILMAYAN_IZ_EN_COK, yazilmayanBul, yazilmayanCikar, yazilmayanEkle, yazilmayanVar, type BelgedekiAsil, type YazilmayanOkutma } from "../src/lib/perakende/yazilmayan-okutma";

const AN = "2026-12-20T09:00:00.000Z";
const SONRA = "2026-12-20T10:00:00.000Z";
const okutma = (iz: string, barkod: string | null, adet = 1, urunId: number | null = null): YazilmayanOkutma => ({ iz, barkod, urunId, adet });
const gonder = (okutmalar: YazilmayanOkutma[], cihaz = "telefon-1", an = AN) => ({ cihaz, cihazAdi: "Zebra 1", an, okutmalar });

test("her barkod bir kez, adedi toplam; başka cihaz ayrı; geri alma düşer", () => {
  const a = yazilmayanEkle(undefined, gonder([okutma("1", "111", 1, 7), okutma("2", "222", 5), okutma("3", "111", 2, 7), okutma("4", null, 3, 9)]));
  assert.deepEqual(a, [{ cihaz: "telefon-1", cihazAdi: "Zebra 1", an: AN, satirlar: [["111", 7, 3], ["222", null, 5], [null, 9, 3]], izler: [["1", 0, 1], ["2", 1, 5], ["3", 0, 2], ["4", 2, 3]] }]);
  const b = yazilmayanEkle(a!, gonder([okutma("5", "111", -1, 7), okutma("6", "222", 1, 8)], "telefon-1", SONRA));
  assert.deepEqual(b![0].satirlar, [["111", 7, 2], ["222", 8, 6], [null, 9, 3]], "sonradan tanınan barkodun ürünü yazılır");
  assert.equal(b![0].an, SONRA);
  const c = yazilmayanEkle(b!, gonder([okutma("7", "111")], "telefon-2"));
  assert.deepEqual(c!.map((x) => [x.cihaz, x.satirlar.length]), [["telefon-1", 3], ["telefon-2", 1]]);
  assert.deepEqual(a![0].satirlar[0], ["111", 7, 3], "önceki kayıt değiştirilmez");
});

test("yeniden gelen gönderim iki kez sayılmaz; yarısı yeni gönderimin yalnız yenisi eklenir", () => {
  const g = gonder([okutma("1", "111"), okutma("2", "222")]);
  const a = yazilmayanEkle(undefined, g)!;
  assert.equal(yazilmayanEkle(a, g), null);
  assert.deepEqual(yazilmayanEkle(a, gonder([okutma("2", "222"), okutma("3", "222")]))![0].satirlar, [["111", null, 1], ["222", null, 2]]);
  assert.equal(yazilmayanEkle(a, gonder([])), null);
});

test("kayıt gönderimle büyümez, barkod düşmez: 30.000 okutmada iz sınırda, 6.000 barkodun hepsi ve adedi duruyor", () => {
  let k = yazilmayanEkle(undefined, gonder([okutma("ilk", "ilk")]));
  for (let i = 0; i < 150; i++) k = yazilmayanEkle(k!, gonder(Array.from({ length: 200 }, (_, j) => okutma(`${i}-${j}`, `kod-${(i * 200 + j) % 6000}`))));
  assert.equal(k!.length, 1);
  assert.equal(k![0].izler.length, YAZILMAYAN_IZ_EN_COK);
  assert.equal(k![0].satirlar.length, 6001);
  assert.equal(k![0].satirlar.reduce((t, x) => t + x[2], 0), 30_001);
  assert.deepEqual(k![0].satirlar[0], ["ilk", null, 1]);
});

const geri = (iz: string, asil: string, adet: number, belgede: BelgedekiAsil = "yok", barkod = "111"): YazilmayanOkutma => ({ iz, barkod, urunId: null, adet, asil: { iz: asil, belgede } });

test("geri alma: kayıttaki okutma bir kez geri alınır, başka cihazdan gelse de onun satırından düşer; adedi tutmayan ve asılı olmayan sayılmaz", () => {
  const a = yazilmayanEkle(undefined, gonder([okutma("1", "111", 4), okutma("2", "111", 4)]))!;
  const b = yazilmayanEkle(a, gonder([geri("g1", "1", -4)], "telefon-2"))!;
  assert.deepEqual(b.map((c) => [c.cihaz, c.satirlar]), [["telefon-1", [["111", null, 4]]]]);
  for (const x of [geri("g2", "1", -4), geri("g3", "2", -3), geri("g4", "yok", -4), geri("g5", "g1", 4), geri("g6", "belge", -4, "uymaz")]) assert.equal(yazilmayanEkle(b, gonder([x])), null, x.iz);
  assert.deepEqual(yazilmayanEkle(b, gonder([geri("g7", "belge", -9, "uygun", "222")]))![0].satirlar, [["111", null, 4], ["222", null, -9]]);
});

test("düzeltme: geri alması sayılmazsa yeni adedi de sayılmaz; asılı hiçbir yerde yoksa yalnız yeni adet", () => {
  const a = yazilmayanEkle(undefined, gonder([okutma("1", "111")]))!;
  const duzelt = (k: typeof a, g: string, asil: string, n: string, adet: number, belgede: BelgedekiAsil = "yok") => yazilmayanEkle(k, { ...gonder([geri(g, asil, -1, belgede), okutma(n, "111", adet)]), duzeltme: true });
  const b = duzelt(a, "g1", "1", "n1", 50)!;
  assert.deepEqual(b[0].satirlar, [["111", null, 50]]);
  assert.equal(duzelt(b, "g1", "1", "n1", 50), null, "aynı düzeltme");
  assert.equal(duzelt(b, "g2", "1", "n2", 9), null, "aynı okutmanın ikinci düzeltmesi");
  assert.equal(duzelt(b, "g3", "belge", "n3", 9, "uymaz"), null);
  assert.deepEqual(duzelt(b, "g4", "yok", "n4", 9)![0].satirlar, [["111", null, 59]]);
  assert.deepEqual([yazilmayanBul(b, "n1"), yazilmayanBul(b, "yok"), yazilmayanBul(undefined, "1")], [{ barkod: "111", urunId: null, adet: 50 }, null, null]);
});

test("belgeye giren okutma kayıttan çıkar: boşalan satır ve cihaz kalkar, kalan izler satırını bulur", () => {
  const a = yazilmayanEkle(undefined, gonder([okutma("1", "111", 4), okutma("2", "222", 5), okutma("3", "222", 1)]))!;
  assert.equal(yazilmayanCikar(a, new Set(["yok"])), null);
  assert.equal(yazilmayanCikar(undefined, new Set(["1"])), null);
  const b = yazilmayanCikar(a, new Set(["1", "2"]))!;
  assert.deepEqual([b[0].satirlar, b[0].izler], [[["222", null, 1]], [["3", 0, 1]]]);
  assert.deepEqual(yazilmayanEkle(b, gonder([geri("g", "3", -1)]))![0].satirlar, [["222", null, 0]]);
  assert.deepEqual(yazilmayanCikar(b, new Set(["3"])), []);
  assert.deepEqual([yazilmayanVar(b), yazilmayanVar([]), yazilmayanVar(yazilmayanEkle(b, gonder([geri("g", "3", -1)]))!)], [true, false, false]);
});

test("rastgele geçmiş: belgede ve kayıtta duranların toplamı, belge hiç kapanmasaydı yazılacak toplama eşittir", () => {
  let tohum = 7;
  const rast = (n: number) => (tohum = (tohum * 48271) % 2147483647) % n;
  for (let tur = 0; tur < 300; tur++) {
    const belge = new Map<string, { adet: number; asil?: string }>();
    const gercek = new Map<string, { adet: number; asil?: string }>();
    let kayit: ReturnType<typeof yazilmayanEkle> = [];
    const gonderilen: { id: string; adet: number; asil?: string }[] = [];
    const geriAlinmis = (m: typeof belge, id: string) => [...m.values()].some((x) => x.asil === id);
    const yaz = (m: typeof belge, o: (typeof gonderilen)[number]) => {
      if (m.has(o.id)) return false;
      if (o.asil && (!m.has(o.asil) || m.get(o.asil)!.asil || geriAlinmis(m, o.asil) || m.get(o.asil)!.adet !== -o.adet)) return false;
      m.set(o.id, { adet: o.adet, asil: o.asil });
      return true;
    };
    for (let i = 0; i < 25; i++) {
      const asillar = gonderilen.filter((x) => !x.asil);
      const zar = rast(4);
      // Yeni okutma, bir okutmanın geri alması ya da yanıtı kaybolan son gönderimin tekrarı
      const o = zar === 0 && gonderilen.length ? gonderilen[gonderilen.length - 1] : zar === 1 && asillar.length ? ((a) => ({ id: `g${i}`, adet: -a.adet, asil: a.id }))(asillar[rast(asillar.length)]) : { id: `o${i}`, adet: 1 + rast(9) };
      if (!gonderilen.includes(o)) gonderilen.push(o);
      yaz(gercek, o);
      if (rast(2)) {
        if (yaz(belge, o)) kayit = yazilmayanCikar(kayit!, new Set([o.id]), new Set(o.asil ? [o.asil] : [])) ?? kayit;
        else if (o.asil && !belge.has(o.asil)) kayit = yazilmayanEkle(kayit!, gonder([geri(o.id, o.asil, o.adet)])) ?? kayit;
      } else if (!belge.has(o.id)) {
        const a = o.asil ? belge.get(o.asil) : undefined;
        const durum: BelgedekiAsil = !a ? "yok" : geriAlinmis(belge, o.asil!) || a.adet !== -o.adet ? "uymaz" : "uygun";
        kayit = yazilmayanEkle(kayit!, gonder([o.asil ? geri(o.id, o.asil, o.adet, durum) : okutma(o.id, "111", o.adet)])) ?? kayit;
      }
    }
    const topla = (m: typeof belge) => [...m.values()].reduce((t, x) => t + x.adet, 0);
    const kayittaki = kayit!.reduce((t, c) => t + c.satirlar.reduce((n, x) => n + x[2], 0), 0);
    assert.equal(topla(belge) + kayittaki, topla(gercek), `geçmiş ${tur}`);
  }
});
