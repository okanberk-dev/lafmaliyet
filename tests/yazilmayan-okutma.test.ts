// Kapanmış belgeye gelip yazılmayan okutmaların kaydı, saf kural (src/lib/perakende/yazilmayan-okutma.ts;
// docs/MAGAZA-STOK.md › Yazılmayan okutmalar): cihaz başına her barkod bir kez ve toplam adediyle; aynı gönderim yeniden
// gelince artmaz; barkod düşmez; iz sınırlı. Geri alma ve düzeltme bir kez sayılır, asıl okutmanın satırından düşer; sonradan
// belgeye giren okutma kayıttan çıkar.

import assert from "node:assert/strict";
import { test } from "node:test";

import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { YAZILMAYAN_IZ_EN_COK, yazilmayanBul, yazilmayanCikar, yazilmayanEkle, yazilmayanVar, yazilmayanYolu, type BelgedekiAsil, type YazilmayanOkutma } from "../src/lib/perakende/yazilmayan-okutma";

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

test("yazılmayan düzeltmenin asılı belgede geri alınınca düzeltme bütünüyle kalkar: yeni adedi, onun düzeltmesi ve geri alması da", () => {
  const duzelt = (k: ReturnType<typeof yazilmayanEkle>, g: string, asil: string, eski: number, n: string, adet: number, belgede: BelgedekiAsil = "yok", cihaz = "telefon-1") =>
    yazilmayanEkle(k!, { ...gonder([geri(g, asil, -eski, belgede), okutma(n, "111", adet)], cihaz), duzeltme: true });
  const cik = (k: ReturnType<typeof yazilmayanEkle>, girenler: string[], geriAlinanlar: string[]) => yazilmayanCikar(k!, new Set(girenler), new Set(geriAlinanlar));
  // Belgedeki 1'in 50 yapılması yazılmadı; sonra aynı düzeltme yeni kimlikle ya da düz geri alma belgeye girdi
  const a = duzelt([], "g1", "belge", 1, "n1", 50, "uygun")!;
  assert.deepEqual(a[0].satirlar, [["111", null, 49]]);
  assert.deepEqual(cik(a, ["g9", "n9"], ["belge"]), []);
  // Zincir: 50 sonra 12 yapıldı (başka telefondan), 12 de geri alındı; ilgisiz okutma kalır
  const b = yazilmayanEkle(duzelt(a, "g2", "n1", 50, "n2", 12, "yok", "telefon-2")!, gonder([okutma("baska", "111", 3)]))!;
  assert.equal(b.reduce((t, c) => t + c.satirlar.reduce((n, x) => n + x[2], 0), 0), 14);
  assert.deepEqual(cik(b, ["g9"], ["belge"])!.map((c) => [c.cihaz, c.satirlar]), [["telefon-1", [["111", null, 3]]]]);
  const c = yazilmayanEkle(b, gonder([geri("g3", "n2", -12)]))!;
  assert.deepEqual(cik(c, ["g9"], ["belge"])!.map((x) => [x.cihaz, x.satirlar]), [["telefon-1", [["111", null, 3]]]]);
  // Düzeltmenin kendisi (aynı kimlikle) belgeye girdiyse sonraki düzeltmesi kayıtta kalır: belgede 50, kartta -38, gerçek 12
  const d = cik(duzelt(a, "g2", "n1", 50, "n2", 12)!, ["g1", "n1"], ["belge"])!;
  assert.deepEqual(d[0].satirlar, [["111", null, -38]]);
  // Yeni adet geri alma değildir: yeniden düzeltilir ama bir kez
  assert.equal(duzelt(duzelt(a, "g2", "n1", 50, "n2", 12)!, "g4", "n1", 50, "n4", 7), null);
});

test("kartın yol göstermesi: eksi satırın adımı belgenin türüne ve durumuna göre; açık sayımda şimdi okutulur, iptal belgede eksi için iş yok", () => {
  const yol = (dil: "tr" | "en", tur: Parameters<typeof yazilmayanYolu>[1], durum: Parameters<typeof yazilmayanYolu>[2], adetler: number[]) => yazilmayanYolu(onayMetinleri(dil).yazilmayan, tur, durum, adetler).join(" ");
  const eksiTr = { mal_kabul: /yeni stok çıkışıyla/, cikis: /mal kabulle/, transfer: /ters yönde/, sayim: /yeni sayımla/ };
  const eksiEn = { mal_kabul: /new stock removal/, cikis: /goods receipt of type Correction/, transfer: /opposite direction/, sayim: /new count/ };
  const artiEn = { mal_kabul: /new goods receipt/, cikis: /new stock removal/, transfer: /same direction/, sayim: /new count/ };
  for (const tur of ["mal_kabul", "cikis", "transfer", "sayim"] as const) {
    assert.match(yol("tr", tur, "onaylandi", [-5]), eksiTr[tur]);
    assert.match(yol("en", tur, "uygulandi", [-5]), eksiEn[tur]);
    assert.match(yol("en", tur, "uygulandi", [3]), artiEn[tur]);
    assert.doesNotMatch(yol("en", tur, "uygulandi", [3]), /minus/i);
    assert.equal(yazilmayanYolu(onayMetinleri("en").yazilmayan, tur, "onaylandi", [3, -5]).length, 2);
    // Stoğa girmemiş belge: fazlası da yok
    for (const durum of ["iptal", "geri_cekildi"] as const) {
      assert.match(yol("tr", tur, durum, [-5]), /bir şey yapmayın/);
      assert.match(yol("en", tur, durum, [-5]), /nothing to do/);
    }
  }
  assert.doesNotMatch(yol("en", "mal_kabul", "onaylandi", [-5]), /goods receipt/, "yalnız eksi varken mal kabul önerilmez");
  assert.match(yol("en", "sayim", "sayiliyor", [7]), /open again.*scan/);
  assert.match(yol("tr", "sayim", "sayiliyor", [7, -2]), /yeniden açık.*okutun.*geri alın/);
  for (const durum of ["kasada", "incelemede"] as const) assert.match(yol("en", "sayim", durum, [7]), new RegExp(onayMetinleri("en").saymayaDevam));
  assert.match(yol("tr", "sayim", "kasada", [-7]), new RegExp(onayMetinleri("tr").saymayaDevam));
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

test("rastgele geçmiş, adet düzeltmesiyle: aynı okutmanın belgeye giren son işlemi, yazılmamış öncekinin ve ona bağlı olanların yerine geçer", () => {
  let tohum = 11;
  const rast = (n: number) => (tohum = (tohum * 48271) % 2147483647) % n;
  type O = { id: string; adet: number; asil?: string; yerine?: string };
  let gecersiz = 0;
  for (let tur = 0; tur < 400; tur++) {
    const belge = new Map<string, O>();
    // Belgeye girsin girmesin geçerli sayılan bütün işlemler
    const gercek = new Map<string, O>();
    let kayit: ReturnType<typeof yazilmayanEkle> = [];
    const okutulan: O[] = [];
    const geriAlan = (m: Map<string, O>, id: string) => [...m.values()].find((x) => x.asil === id);
    const kaldir = (id: string) => {
      for (const x of [...gercek.values()]) {
        if (!gercek.has(x.id) || belge.has(x.id) || (x.asil !== id && x.yerine !== id)) continue;
        gercek.delete(x.id);
        kaldir(x.id);
      }
    };
    for (let i = 0; i < 25; i++) {
      const acik = rast(2) === 1;
      const zar = rast(5);
      const asil = okutulan.length ? okutulan[rast(okutulan.length)] : undefined;
      if (zar < 2 || !asil) {
        const o: O = { id: `o${i}`, adet: 1 + rast(9) };
        okutulan.push(o);
        gercek.set(o.id, o);
        if (acik) belge.set(o.id, o);
        else kayit = yazilmayanEkle(kayit!, gonder([okutma(o.id, "111", o.adet)], `tel-${rast(2)}`)) ?? kayit;
        continue;
      }
      if (zar === 2 && !belge.has(asil.id) && gercek.has(asil.id) && acik && !asil.yerine) {
        // Yanıtı kaybolan okutma yeniden geldi, belgeye girdi
        belge.set(asil.id, asil);
        kayit = yazilmayanCikar(kayit!, new Set([asil.id])) ?? kayit;
        continue;
      }
      // Düz geri alma ya da düzeltme
      const g: O = { id: `g${i}`, adet: -asil.adet, asil: asil.id };
      const yeni: O | null = zar === 3 ? null : { id: `n${i}`, adet: 1 + rast(9), yerine: asil.id };
      const belgede = belge.has(asil.id);
      const uygun = belgede && !geriAlan(belge, asil.id);
      if (acik && belgede) {
        if (!uygun) continue;
        if (geriAlan(gercek, asil.id)) gecersiz++;
        kaldir(asil.id);
        for (const x of yeni ? [g, yeni] : [g]) {
          belge.set(x.id, x);
          gercek.set(x.id, x);
        }
        kayit = yazilmayanCikar(kayit!, new Set([g.id, ...(yeni ? [yeni.id] : [])]), new Set([asil.id])) ?? kayit;
      } else {
        if (gercek.has(asil.id) && !geriAlan(gercek, asil.id)) for (const x of [g, yeni]) if (x) gercek.set(x.id, x);
        const durum: BelgedekiAsil = !belgede ? "yok" : uygun ? "uygun" : "uymaz";
        if (yeni && !belgede && !yazilmayanBul(kayit!, asil.id)) continue;
        kayit = yazilmayanEkle(kayit!, { ...gonder([geri(g.id, asil.id, g.adet, durum), ...(yeni ? [okutma(yeni.id, "111", yeni.adet)] : [])], `tel-${rast(2)}`), duzeltme: !!yeni }) ?? kayit;
      }
      if (yeni && gercek.has(yeni.id)) okutulan.push(yeni);
    }
    const topla = (m: Map<string, O>) => [...m.values()].reduce((t, x) => t + x.adet, 0);
    const kayittaki = kayit!.reduce((t, c) => t + c.satirlar.reduce((n, x) => n + x[2], 0), 0);
    assert.equal(topla(belge) + kayittaki, topla(gercek), `geçmiş ${tur}`);
  }
  assert.ok(gecersiz > 50, `yerine geçen işlem denendi (${gecersiz})`);
});
