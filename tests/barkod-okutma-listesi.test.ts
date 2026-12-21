// Telefonla okutma (docs/BARKOD.md › Kamerayla okutma): kamera penceresinin listesi ve adedin değiştirilmesi. Art arda aynı
// ürünün (aynı bölümde) okutmaları bir satırdır; adet artı, eksi ya da tuş takımıyla değişir. Olaylar yalnız eklenir:
// artış yeni bir olay, azalış geri alma (geri alınanın tam eksisi). Plan sunucunun dört geri alma reddine düşmez, çıplak
// eksi olay üretmez; kuyrukta tek partide gider ve ekrandaki bekleyen etkisi hedefle tutar.
//
// Çalıştırma: npx tsx --test tests/barkod-okutma-listesi.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { ARALIK_UST_MS, KOPMA_MS } from "../src/lib/barkod/algilayici";
import { adetPlani, adetTusu, klavyeTusu, okutmaTurlari, satiraYerlestir, type AdetPlani, type KlavyeDizisi, type ListeOlayi, type OkutmaTuru } from "../src/lib/barkod/okutma-listesi";
import { bekleyenEtkisi, bosKuyruk, kuyrugaEkle, siradakiParti, type KuyrukOgesi } from "../src/lib/perakende/sayim-kuyruk";
import { OLAY_ADET_EN_COK } from "../src/lib/perakende/stok-belgesi";
import type { SayimOlayi } from "../src/lib/perakende/sayim-ucu";

const A = "u1\u0000";
const B = "u2\u0000";

const olay = (id: string, anahtar: string, adet = 1, d: Partial<ListeOlayi> = {}): ListeOlayi => ({ id, anahtar, adet, geriAlindi: false, reddedildi: false, ...d });
const ozet = (t: readonly OkutmaTuru[]) => t.map((x) => ({ anahtar: x.anahtar, adet: x.adet, olaylar: x.olaylar.map((o) => o.id) }));

test("satırlar: art arda aynı anahtarın okutmaları bir satır; başka ürün ya da başka bölüm yeni satır", () => {
  assert.deepEqual(ozet(okutmaTurlari([olay("a3", A), olay("a2", A), olay("a1", A)])), [{ anahtar: "a1", adet: 3, olaylar: ["a3", "a2", "a1"] }]);
  assert.deepEqual(ozet(okutmaTurlari([olay("b1", B), olay("a2", A, 4), olay("a1", A)])), [
    { anahtar: "b1", adet: 1, olaylar: ["b1"] },
    { anahtar: "a1", adet: 5, olaylar: ["a2", "a1"] },
  ]);
  // Bölüm anahtarın parçası: aynı ürün başka rafta yeni satır
  assert.deepEqual(ozet(okutmaTurlari([olay("r2", "u1\u0000Raf 2"), olay("r1", "u1\u0000Raf 1")])).map((x) => x.anahtar), ["r2", "r1"]);
  // A, B, A: üç satır (art arda olmayan okutmalar birleşmez)
  assert.deepEqual(ozet(okutmaTurlari([olay("a2", A), olay("b1", B), olay("a1", A)])).map((x) => x.anahtar), ["a2", "b1", "a1"]);
  assert.deepEqual(okutmaTurlari([]), []);
});

test("satırlar: reddedilen okutma sayılmaz ve satırı bölmez; geri alınan satırda adedi 0 olarak kalır", () => {
  // Reddedilen B iki A'nın arasında: A'lar tek satır; reddedilen A satırın üyesi ama sayılmaz
  assert.deepEqual(ozet(okutmaTurlari([olay("a3", A), olay("x", B, 1, { reddedildi: true }), olay("a2", A, 1, { reddedildi: true }), olay("a1", A)])), [
    { anahtar: "a1", adet: 2, olaylar: ["a3", "a2", "a1"] },
  ]);
  // Satırı olmayan reddedilen okutma satır açmaz
  assert.deepEqual(okutmaTurlari([olay("x", B, 1, { reddedildi: true })]), []);
  assert.deepEqual(ozet(okutmaTurlari([olay("x", B, 1, { reddedildi: true }), olay("a1", A)])).map((x) => x.anahtar), ["a1"]);
  // Geri alınan: satır kalır, adedi 0 ("Geri alındı"); başka ürünün geri alınan okutması satırları böler
  assert.deepEqual(ozet(okutmaTurlari([olay("a1", A, 1, { geriAlindi: true })])), [{ anahtar: "a1", adet: 0, olaylar: ["a1"] }]);
  assert.deepEqual(ozet(okutmaTurlari([olay("a2", A), olay("b1", B, 1, { geriAlindi: true }), olay("a1", A)])).map((x) => [x.anahtar, x.adet]), [
    ["a2", 1],
    ["b1", 0],
    ["a1", 1],
  ]);
});

test("satırın anahtarı en eski üyesinin kimliği: yeni okutma ve sonradan gelen ret anahtarı değiştirmez", () => {
  const once = okutmaTurlari([olay("a2", A), olay("a1", A)]);
  const sonra = okutmaTurlari([olay("a3", A), olay("a2", A), olay("a1", A)]);
  assert.equal(once[0].anahtar, "a1");
  assert.equal(sonra[0].anahtar, "a1", "satır büyürken seçim korunur");
  // En yeni ya da en eski üye sonradan reddedildi: anahtar aynı
  assert.equal(okutmaTurlari([olay("a2", A, 1, { reddedildi: true }), olay("a1", A)])[0].anahtar, "a1");
  assert.equal(okutmaTurlari([olay("a2", A), olay("a1", A, 1, { reddedildi: true })])[0].anahtar, "a1");
  // enCok: en yeni satırlar
  const cok = Array.from({ length: 30 }, (_, i) => olay(`o${30 - i}`, i % 2 ? A : B));
  assert.deepEqual(okutmaTurlari(cok, 3).map((x) => x.anahtar), ["o30", "o29", "o28"]);
  assert.equal(okutmaTurlari(cok).length, 30);
});

test("adet planı: artış yeni olay, azalış en yeniden geri alma; hedef 0 hepsini geri alır", () => {
  const tur = (...o: ListeOlayi[]) => okutmaTurlari(o)[0];
  const plan = (t: OkutmaTuru, hedef: number) => adetPlani(t, hedef, OLAY_ADET_EN_COK);
  const bos: AdetPlani = { geriAl: [], ekle: 0 };
  // + : ikinci okutmanın aynısı
  assert.deepEqual(plan(tur(olay("a1", A)), 2), { geriAl: [], ekle: 1 });
  // − : en yeni canlı olay 1 ise bugünkü "Son okutmayı geri al"
  assert.deepEqual(plan(tur(olay("a2", A), olay("a1", A)), 1), { geriAl: ["a2"], ekle: 0 });
  // − : en yeni canlı olay 12 ise onun geri alması ve 11'lik yeni olay
  assert.deepEqual(plan(tur(olay("a2", A, 12), olay("a1", A)), 12), { geriAl: ["a2"], ekle: 11 });
  // Tuş takımı: 3 iken 24 → tek olay 21; 1+1+1 iken 2 → tek geri alma
  const uc = tur(olay("a3", A), olay("a2", A), olay("a1", A));
  assert.deepEqual(plan(uc, 24), { geriAl: [], ekle: 21 });
  assert.deepEqual(plan(uc, 2), { geriAl: ["a3"], ekle: 0 });
  // Geri al ya da 0: bütün canlı üyeler, en yeniden; geri alınmış ve reddedilmiş üyeye dokunulmaz
  assert.deepEqual(plan(uc, 0), { geriAl: ["a3", "a2", "a1"], ekle: 0 });
  const karisik = tur(olay("a4", A, 2), olay("a3", A, 1, { geriAlindi: true }), olay("a2", A, 1, { reddedildi: true }), olay("a1", A, 5));
  assert.equal(karisik.adet, 7);
  assert.deepEqual(plan(karisik, 0), { geriAl: ["a4", "a1"], ekle: 0 });
  assert.deepEqual(plan(karisik, 3), { geriAl: ["a4", "a1"], ekle: 3 });
  assert.deepEqual(plan(karisik, 5), { geriAl: ["a4"], ekle: 0 });
  // Aynı adet: hiçbir şey; geri alınmış satır 0'da
  assert.deepEqual(plan(uc, 3), bos);
  assert.deepEqual(plan(tur(olay("a1", A, 1, { geriAlindi: true })), 0), bos);
  assert.deepEqual(plan(tur(olay("a1", A, 1, { geriAlindi: true })), 1), { geriAl: [], ekle: 1 }, "+ geri alınan satırı yeniden ekler");
});

test("adet planı: tam sayı olmayan, eksi ve sınırı aşan hedef null", () => {
  const t = okutmaTurlari([olay("a1", A)])[0];
  for (const h of [1.5, -1, OLAY_ADET_EN_COK + 1, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(adetPlani(t, h, OLAY_ADET_EN_COK), null, String(h));
  assert.equal(adetPlani(t, 13, 12), null, "enCok");
  assert.deepEqual(adetPlani(t, OLAY_ADET_EN_COK, OLAY_ADET_EN_COK), { geriAl: [], ekle: OLAY_ADET_EN_COK - 1 });
});

test("eski satıra eklenen okutma o satırda kalır: en eski üyesinin hemen önüne yerleşir, satırın anahtarı değişmez", () => {
  const C = "u3\u0000";
  // A, B, A: en alttaki A satırına (anahtarı a1) artı; yeni olay listenin başına düştü
  const liste = [olay("y", A), olay("a3", A), olay("b1", B), olay("a2", A), olay("a1", A)];
  const bag = new Map([["y", "a1"]]);
  assert.deepEqual(satiraYerlestir(liste, bag).map((o) => o.id), ["a3", "b1", "a2", "y", "a1"]);
  assert.deepEqual(ozet(okutmaTurlari(satiraYerlestir(liste, bag))).map((x) => [x.anahtar, x.adet]), [
    ["a3", 1],
    ["b1", 1],
    ["a1", 3],
  ]);
  // Bağsız liste olduğu gibi (kopya)
  const bagsiz = satiraYerlestir(liste, new Map());
  assert.deepEqual(bagsiz, liste);
  assert.notEqual(bagsiz, liste);
  // Aynı satıra iki ekleme: sıraları korunur (en yeni önde)
  const iki = [olay("y2", A), olay("y1", A), olay("b1", B), olay("a1", A)];
  assert.deepEqual(
    satiraYerlestir(iki, new Map([["y1", "a1"], ["y2", "a1"]])).map((o) => o.id),
    ["b1", "y2", "y1", "a1"],
  );
  // Satır listeden çıktıysa (40 okutmalık pencere) ya da kendine bağlıysa olay yerinde kalır
  assert.deepEqual(satiraYerlestir([olay("y", A), olay("b1", B)], new Map([["y", "a1"]])).map((o) => o.id), ["y", "b1"]);
  assert.deepEqual(satiraYerlestir([olay("y", A), olay("b1", B)], new Map([["y", "y"]])).map((o) => o.id), ["y", "b1"]);
  // Bağ zinciri: hedefi kendisi taşınan olaysa yerinde kalır (döngü yok)
  assert.deepEqual(
    satiraYerlestir([olay("z", C), olay("y", A), olay("b1", B), olay("a1", A)], new Map([["y", "a1"], ["z", "y"]])).map((o) => o.id),
    ["z", "b1", "y", "a1"],
  );
  // Reddedilen eklemenin de yeri satırda (sayılmaz)
  assert.deepEqual(okutmaTurlari(satiraYerlestir([olay("y", A, 1, { reddedildi: true }), olay("b1", B), olay("a1", A)], bag)).map((x) => [x.anahtar, x.adet]), [
    ["b1", 1],
    ["a1", 1],
  ]);
});

test("tuş takımı: ilk rakam gösterilen adedin yerine geçer; baştaki sıfır düşer; sınırı aşan rakam yazılmaz", () => {
  const S = OLAY_ADET_EN_COK;
  assert.deepEqual(adetTusu("3", "1", S, true), { deger: "1", cok: false }, "açılınca gösterilen adet, ilk rakamla değişir");
  assert.deepEqual(adetTusu("1", "2", S), { deger: "12", cok: false });
  assert.deepEqual(adetTusu("0", "5", S), { deger: "5", cok: false }, "baştaki sıfır");
  assert.deepEqual(adetTusu("0", "0", S), { deger: "0", cok: false });
  assert.deepEqual(adetTusu("", "0", S), { deger: "0", cok: false }, "0: okutma geri alınır");
  assert.deepEqual(adetTusu("12", "sil", S), { deger: "1", cok: false });
  assert.deepEqual(adetTusu("12", "sil", S, true), { deger: "1", cok: false }, "Sil ilk tuş da olsa son rakamı siler");
  assert.deepEqual(adetTusu("", "sil", S), { deger: "", cok: false });
  assert.deepEqual(adetTusu("10000", "0", S), { deger: "100000", cok: false }, "sınırın kendisi yazılır");
  assert.deepEqual(adetTusu("10000", "1", S), { deger: "10000", cok: true }, "sınırı aşan rakam yazılmaz, uyarı");
  assert.deepEqual(adetTusu("100000", "0", S, true), { deger: "0", cok: false });
  assert.deepEqual(adetTusu("12", "x", S), { deger: "12", cok: false }, "bilinmeyen tuş");
  assert.deepEqual(adetTusu("9", "9", 50), { deger: "9", cok: true });
});

/** Tuş takımının klavyesi, kamera-tuslari.tsx'in yaptığı gibi: önce okuyucu süzgeci (klavyeTusu), sonra adetTusu */
function klavyeyleYaz(baslangic: string, tuslar: readonly (readonly [string, number])[]): { deger: string; tamam: string[] } {
  let hal = { deger: baslangic, ilk: true, cok: false };
  let once = hal;
  let dizi: KlavyeDizisi | null = null;
  const tamam: string[] = [];
  for (const [tus, zaman] of tuslar) {
    const r = klavyeTusu(dizi, tus, zaman);
    if (r.karar === "yeni") once = hal;
    dizi = r.dizi;
    if (r.karar === "geri") hal = once;
    if (r.karar === "geri" || r.karar === "atla") continue;
    if (tus === "tamam") tamam.push(hal.deger);
    else {
      const a = adetTusu(hal.deger, tus, OLAY_ADET_EN_COK, hal.ilk);
      hal = { deger: a.deger, ilk: false, cok: a.cok };
    }
  }
  return { deger: hal.deger, tamam };
}
const patlama = (kod: string, bas: number, ara: number) => [...kod].map((c, i) => [c, bas + i * ara] as const);

test("tuş takımı açıkken okuyucuyla okutma: rakamları adede yazılmaz, tuş takımı eski hâlinde; insan yazımı yazılır", () => {
  assert.ok(ARALIK_UST_MS < 40 && KOPMA_MS >= 100, "hızlı daktilo (40-60 ms) okuyucu sanılmaz");
  // El terminali: sayfanın kancası patlamayı üçüncü karakterde tanıyıp yutar, ilk iki rakam tuş takımına düşer
  assert.deepEqual(klavyeyleYaz("3", patlama("86", 1_000, 10)), { deger: "3", tamam: [] }, "gösterilen adet değişmez");
  // Kanca tanımasa da (takılmalı okuyucu) bütün kod ve Enter son eki gelir: yazılmaz, Tamam'a basılmaz
  assert.deepEqual(klavyeyleYaz("3", [...patlama("8690000000016", 1_000, 8), ["tamam", 1_110]]), { deger: "3", tamam: [] });
  // Okutmadan sonra insan yazımı: yeni dizi, ilk rakam gösterilen adedin yerine geçer
  assert.deepEqual(klavyeyleYaz("3", [...patlama("86", 1_000, 10), ["5", 1_400], ["tamam", 1_700]]), { deger: "5", tamam: ["5"] });
  // İnsan yazımı: yavaş ve hızlı daktilo, Sil ve Enter
  assert.deepEqual(klavyeyleYaz("3", [["1", 0], ["2", 150], ["tamam", 400]]), { deger: "12", tamam: ["12"] });
  assert.deepEqual(klavyeyleYaz("3", [["1", 0], ["2", 45], ["4", 90], ["sil", 140], ["tamam", 190]]), { deger: "12", tamam: ["12"] });
  // Elle yazılan rakamın hemen ardından okutma: dizi okuyucunun sayılır, tuş takımı dizinin başındaki hâline döner
  assert.deepEqual(klavyeyleYaz("3", [["1", 0], ...patlama("86", 60, 10)]), { deger: "3", tamam: [] });
  // Okuyucu dizisinin ardından KOPMA_MS'den uzun ara: yeni dizi
  assert.equal(klavyeTusu({ zaman: 0, okuyucu: true }, "7", KOPMA_MS + 1).karar, "yeni");
  assert.equal(klavyeTusu({ zaman: 0, okuyucu: true }, "7", KOPMA_MS).karar, "atla");
  assert.equal(klavyeTusu({ zaman: 0, okuyucu: false }, "7", ARALIK_UST_MS).karar, "geri");
  assert.equal(klavyeTusu({ zaman: 0, okuyucu: false }, "7", ARALIK_UST_MS + 1).karar, "yaz");
  assert.deepEqual(klavyeTusu(null, "sil", 0), { dizi: null, karar: "yaz" }, "rakam dışı tuş diziyi başlatmaz");
  assert.equal(klavyeTusu({ zaman: 100, okuyucu: false }, "3", 50).karar, "yeni", "saat geri gittiyse yeni dizi");
});

// ── Sözleşme: sunucunun olay kuralları (src/server/perakende/stok-belgesi.ts, src/lib/perakende/sayim-ucu.ts) ────────

interface ModelOlayi {
  id: string;
  adet: number;
  geriAlinan: string | null;
}

/** Sunucunun okutma kurallarının küçük modeli: çıplak eksi yok, geri alma canlı hedefin tam eksisi, her hedef bir kez */
class Belge {
  olaylar = new Map<string, ModelOlayi>();
  geriAlinmis = new Set<string>();
  yaz(o: ModelOlayi): string | null {
    if (!Number.isInteger(o.adet) || o.adet === 0 || Math.abs(o.adet) > OLAY_ADET_EN_COK || (o.adet < 0 && !o.geriAlinan)) return "adet_gecersiz";
    if (o.geriAlinan) {
      const asil = this.olaylar.get(o.geriAlinan);
      if (!asil) return "geri_alinan_yok";
      if (asil.geriAlinan) return "geri_alma_geri_alinmaz";
      if (this.geriAlinmis.has(asil.id)) return "zaten_geri_alindi";
      if (o.adet !== -asil.adet) return "geri_alinan_tutmuyor";
      this.geriAlinmis.add(asil.id);
    }
    this.olaylar.set(o.id, o);
    return null;
  }
  toplam(): number {
    let t = 0;
    for (const o of this.olaylar.values()) t += o.adet;
    return t;
  }
}

/** Tekrarlanabilir rastgele (mulberry32) */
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

test("sözleşme: 2 000 rastgele satırda her plan sunucunun kurallarından geçer ve toplam hedefe eşit olur", () => {
  const r = rastgele(47);
  const tam = (n: number) => Math.floor(r() * n);
  let no = 0;
  const kimlik = () => `o${++no}`;
  let denenen = 0;
  for (let deneme = 0; deneme < 2_000; deneme++) {
    const belge = new Belge();
    // Ekranın listesi (en yeni önde): okutmalar, birkaçı geri alınmış, birkaçı sunucuda reddedilmiş (yazılmamış)
    let liste: ListeOlayi[] = [];
    for (let i = 1 + tam(8); i > 0; i--) {
      const adet = r() < 0.7 ? 1 : 1 + tam(r() < 0.9 ? 20 : OLAY_ADET_EN_COK);
      const id = kimlik();
      if (r() < 0.1) {
        liste = [olay(id, A, adet, { reddedildi: true }), ...liste];
        continue;
      }
      assert.equal(belge.yaz({ id, adet, geriAlinan: null }), null);
      let geriAlindi = false;
      if (r() < 0.2) {
        assert.equal(belge.yaz({ id: kimlik(), adet: -adet, geriAlinan: id }), null);
        geriAlindi = true;
      }
      liste = [olay(id, A, adet, { geriAlindi }), ...liste];
    }
    // Aynı satırda art arda üç hedef (ekran her plandan sonra listeyi bugünkü gibi günceller)
    for (let adim = 0; adim < 3; adim++) {
      const tur = okutmaTurlari(liste)[0];
      if (!tur) break;
      assert.equal(tur.adet, belge.toplam(), "satırın adedi belgenin toplamı");
      const hedef = r() < 0.1 ? OLAY_ADET_EN_COK - tam(3) : tam(r() < 0.5 ? 4 : 60);
      const plan = adetPlani(tur, hedef, OLAY_ADET_EN_COK);
      assert.ok(plan, `hedef ${hedef}`);
      const hedefler = new Map(tur.olaylar.map((o) => [o.id, o]));
      for (const id of plan.geriAl) {
        const asil = hedefler.get(id)!;
        assert.equal(belge.yaz({ id: kimlik(), adet: -asil.adet, geriAlinan: id }), null, `geri alma ${id}`);
      }
      const yeni = plan.ekle > 0 ? kimlik() : null;
      if (yeni) assert.equal(belge.yaz({ id: yeni, adet: plan.ekle, geriAlinan: null }), null, `ekle ${plan.ekle}`);
      assert.equal(belge.toplam(), hedef);
      const geri = new Set(plan.geriAl);
      liste = [...(yeni ? [olay(yeni, A, plan.ekle)] : []), ...liste.map((o) => (geri.has(o.id) ? { ...o, geriAlindi: true } : o))];
      denenen++;
    }
  }
  assert.ok(denenen > 5_000, String(denenen));
});

test("sözleşme: herhangi bir satırda (ilk olmayanda da) değişiklik o satırı hedefe getirir, öteki satırlar değişmez", () => {
  const r = rastgele(4_791);
  const tam = (n: number) => Math.floor(r() * n);
  const anahtarlar = [A, B, "u3\u0000"];
  let no = 0;
  const kimlik = () => `o${++no}`;
  let ilkOlmayan = 0;
  for (let deneme = 0; deneme < 1_000; deneme++) {
    const belge = new Belge();
    let liste: ListeOlayi[] = [];
    for (let i = 1 + tam(10); i > 0; i--) {
      const id = kimlik();
      const adet = r() < 0.7 ? 1 : 1 + tam(20);
      const anahtar = anahtarlar[tam(anahtarlar.length)];
      if (r() < 0.1) {
        liste = [olay(id, anahtar, adet, { reddedildi: true }), ...liste];
        continue;
      }
      assert.equal(belge.yaz({ id, adet, geriAlinan: null }), null);
      liste = [olay(id, anahtar, adet), ...liste];
    }
    // Ekranın tuttuğu bağlar (eski satıra eklenen olay → satırın anahtarı)
    const bag = new Map<string, string>();
    for (let adim = 0; adim < 4; adim++) {
      const turlar = okutmaTurlari(satiraYerlestir(liste, bag));
      if (!turlar.length) break;
      const sira = tam(turlar.length);
      const tur = turlar[sira];
      const hedef = tam(r() < 0.5 ? 5 : 40);
      const plan = adetPlani(tur, hedef, OLAY_ADET_EN_COK)!;
      const hedefler = new Map(tur.olaylar.map((o) => [o.id, o]));
      for (const id of plan.geriAl) assert.equal(belge.yaz({ id: kimlik(), adet: -hedefler.get(id)!.adet, geriAlinan: id }), null);
      const yeni = plan.ekle > 0 ? kimlik() : null;
      if (yeni) {
        assert.equal(belge.yaz({ id: yeni, adet: plan.ekle, geriAlinan: null }), null);
        // Ekran: yalnız ilk olmayan satıra eklenen olay bağlanır (ilk satıra kendiliğinden katılır)
        if (sira > 0) {
          bag.set(yeni, tur.anahtar);
          ilkOlmayan++;
        }
      }
      const geri = new Set(plan.geriAl);
      const anahtar = tur.olaylar[0].anahtar;
      liste = [...(yeni ? [olay(yeni, anahtar, plan.ekle)] : []), ...liste.map((o) => (geri.has(o.id) ? { ...o, geriAlindi: true } : o))];
      const sonra = okutmaTurlari(satiraYerlestir(liste, bag));
      assert.deepEqual(
        sonra.map((x) => x.anahtar),
        turlar.map((x) => x.anahtar),
        "satırlar ve sıraları aynı (yeni satır açılmadı)",
      );
      for (const [i, x] of sonra.entries()) assert.equal(x.adet, i === sira ? hedef : turlar[i].adet, `satır ${i}`);
    }
  }
  assert.ok(ilkOlmayan > 500, String(ilkOlmayan));
});

test("kuyruk: iki geri alma ve bir ekleme sırayla tek okutma partisinde gider; bekleyen etkisi hedef eksi adet", () => {
  const barkod = "4006381333931";
  const sunucuda = [olay("a3", A, 1), olay("a2", A, 5), olay("a1", A, 1)];
  const tur = okutmaTurlari(sunucuda)[0];
  assert.equal(tur.adet, 7);
  const plan = adetPlani(tur, 2, OLAY_ADET_EN_COK)!;
  assert.deepEqual(plan, { geriAl: ["a3", "a2"], ekle: 1 });
  const zaman = "2026-12-21T10:00:00+03:00";
  const oge = (o: SayimOlayi): KuyrukOgesi => ({ tur: "okutma", olay: o, eklendi: 1 });
  const adetOf = new Map(sunucuda.map((o) => [o.id, o.adet]));
  const ogeler: KuyrukOgesi[] = [
    ...plan.geriAl.map((id) => oge({ id: `g-${id}`, barkod, adet: -adetOf.get(id)!, geriAlinan: id, bolum: null, zaman })),
    oge({ id: "yeni", barkod, adet: plan.ekle, geriAlinan: null, bolum: null, zaman }),
  ];
  const anahtar = (b: string | null) => `b${b}`;
  // Üyeler sunucuda: kuyrukta yalnız plan
  const k = ogeler.reduce(kuyrugaEkle, bosKuyruk(7, 42));
  assert.deepEqual(
    k.bekleyen.map((o) => (o.tur === "okutma" ? [o.olay.id, o.olay.adet] : null)),
    [
      ["g-a3", -1],
      ["g-a2", -5],
      ["yeni", 1],
    ],
    "önce geri almalar, sonra ekleme",
  );
  const parti = siradakiParti(k);
  assert.ok(parti?.tur === "okutma");
  assert.deepEqual(
    parti.olaylar.map((o) => o.id),
    ["g-a3", "g-a2", "yeni"],
  );
  assert.equal(bekleyenEtkisi(k.bekleyen, anahtar).get(`b${barkod}`), 2 - 7);
  // Üyeler de henüz telefonda: geri alınan hedef aynı partide önden gider (uç aynı istekte yazılanı bulur)
  const once = sunucuda
    .slice()
    .reverse()
    .map((o) => oge({ id: o.id, barkod, adet: o.adet, geriAlinan: null, bolum: null, zaman }));
  const k2 = [...once, ...ogeler].reduce(kuyrugaEkle, bosKuyruk(7, 42));
  const parti2 = siradakiParti(k2);
  assert.ok(parti2?.tur === "okutma");
  assert.deepEqual(
    parti2.olaylar.map((o) => o.id),
    ["a1", "a2", "a3", "g-a3", "g-a2", "yeni"],
  );
  assert.equal(bekleyenEtkisi(k2.bekleyen, anahtar).get(`b${barkod}`), 2);
});
