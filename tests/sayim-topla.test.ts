// Önceki sayımların toplanması (docs/MAGAZA-STOK.md › Önceki sayımları toplama; src/lib/perakende/sayim-topla.ts), saf: hangi sayım
// seçilir, adlar, sorular, ürünün eski satırlarından toplam, yazılacak satır, önizleme. Adedin kuralı tests/yer-toplami.test.ts'te,
// gerçek belgelerle veritabanı eşi tests/sayim-topla-db.test.ts'te.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { bolumSonucu } from "../src/lib/perakende/bolum-sayimi";
import {
  adlariCoz,
  arsivdenCikar,
  ayniYerler,
  ayniYer,
  ayniYerleriBirlestir,
  bastaIsaretli,
  belgeSatiri,
  bolumleriTazele,
  bolumSec,
  bolumSecenekleri,
  cevaplarinGirdisi,
  ekranGirdisi,
  ilkSecim,
  onizlemeRakamlari,
  onizlemeSayilari,
  sayimSecilir,
  secilmeyenTutar,
  sigdir,
  supheGrubu,
  toplamaDegistirir,
  toplamaOzu,
  toplamaSemasi,
  urunuTopla,
  varsayilanAdlar,
  yanitla,
  yeniSorulanlar,
  type AdaySayim,
  type EkranSecimi,
  type ToplamaMali,
  type ToplamaSatiri,
  type ToplamaSayimi,
  type ToplananUrun,
} from "../src/lib/perakende/sayim-topla";

const HAVLU = 7;
const ad = (n: number) => `${n}. bölüm`;

describe("hangi sayım seçilir", () => {
  const S: AdaySayim = { id: 4, durum: "uygulandi", kapsam: "tam", egitim: false, yanit: true, bolumSayimi: false, toplama: false, bolumlu: false };
  const tablo: [string, Partial<AdaySayim>, string][] = [
    ["uygulanan tam sayım", {}, "seçilir"],
    ["kategori sayımı", { kapsam: "bolum" }, "seçilir, kategori"],
    ["kasa yanıtladıktan sonra iptal", { durum: "iptal" }, "seçilir, stoksuz"],
    ["geri çekilen", { durum: "geri_cekildi" }, "seçilir, stoksuz"],
    ["kasa yanıtlamadan iptal", { durum: "iptal", yanit: false, egitim: null }, "yanitsiz"],
    ["deneme kipinde", { egitim: true }, "deneme"],
    ["bölüm sayımı", { kapsam: "bolum", bolumSayimi: true }, "bolum"],
    ["önceki toplama", { kapsam: "bolum", bolumSayimi: true, toplama: true }, "toplama"],
    ["okutmaları bölümlü tam sayım", { bolumlu: true }, "bolumlu"],
    ["sayılıyor", { durum: "sayiliyor", yanit: false }, "sayiliyor"],
    ["kasada", { durum: "kasada", yanit: false }, "kasada"],
    ["onay bekliyor", { durum: "incelemede" }, "incelemede"],
    ["onaylandı, kasada uygulanmadı", { durum: "onaylandi" }, "onaylandi"],
  ];
  for (const [baslik, x, bekle] of tablo) {
    test(baslik, () => {
      const r = sayimSecilir({ ...S, ...x });
      assert.equal(r.secilir ? `seçilir${r.kategori ? ", kategori" : ""}${r.stoksuz ? ", stoksuz" : ""}` : r.neden, bekle);
    });
  }
  test("başta işaretli: son altmış günün uygulanmış tam sayımları", () => {
    const gun = 86_400_000;
    assert.equal(bastaIsaretli(S, 0, 60 * gun), true);
    assert.equal(bastaIsaretli(S, 0, 61 * gun), false);
    assert.equal(bastaIsaretli({ ...S, kapsam: "bolum" }, 0, gun), false, "kategori");
    assert.equal(bastaIsaretli({ ...S, durum: "iptal" }, 0, gun), false, "iptal");
    assert.equal(bastaIsaretli({ ...S, egitim: true }, 0, gun), false, "deneme");
  });
});

describe("adlar", () => {
  test("başlangıç adı satırın sırasıdır; kullanılan ad ve önceki toplamanın adı atlanır", () => {
    assert.deepEqual([...varsayilanAdlar([4, 5, 6], { once: new Map(), dolu: [], ad })], [[4, "1. bölüm"], [5, "2. bölüm"], [6, "3. bölüm"]]);
    assert.deepEqual([...varsayilanAdlar([4, 5, 6], { once: new Map([[5, "Kasa arkası"]]), dolu: ["1. BÖLÜM", "Kasa arkası"], ad })], [[4, "2. bölüm"], [5, "Kasa arkası"], [6, "3. bölüm"]]);
  });
  test("aynı ad tek bölümdür; kayıtlı bölüm kimliğiyle, arşivdeki geri alınarak, yenisi eksi sırayla", () => {
    const r = adlariCoz([{ belge: 1, ad: "KORİDOR 1" }, { belge: 2, ad: " Vitrin " }, { belge: 3, ad: "vitrin" }, { belge: 4, ad: "Eski raf" }, { belge: 5, ad: "" }, { belge: 6, ad: "8690000000012" }, { belge: 7, ad: "Bölümsüz" }], [{ id: 10, ad: "Koridor 1" }, { id: 11, ad: "Eski raf", arsiv: true }]);
    assert.deepEqual([...r.bolumler], [[1, 10], [2, -1], [3, -1], [4, 11]]);
    assert.deepEqual(r.yeni, [{ id: -1, ad: "Vitrin" }]);
    assert.deepEqual([...r.hatalar], [[5, "bos"], [6, "barkod"], [7, "ayrilmis"]]);
  });
  test("eskiden ayrı açılmış \"Alti\" ve \"Altı\": tam yazılan ad o bölümdür, arşivde de olsa; ikisi de değilse etkin olan", () => {
    const kayitli = [{ id: 10, ad: "Alti", arsiv: true }, { id: 11, ad: "Altı" }];
    assert.deepEqual([...adlariCoz([{ belge: 1, ad: "Alti" }, { belge: 2, ad: "Altı" }, { belge: 3, ad: "ALTI" }], kayitli).bolumler], [[1, 10], [2, 11], [3, 11]]);
    const e = { sayimlar: [{ id: 1, ad: "Alti", isaretli: true }, { id: 2, ad: "Altı", isaretli: true }], adlar: kayitli, baslangic: { ayni: [], fisler: [], secilmeyen: [] } };
    assert.deepEqual(ilkSecim(e, "tr").bolumler, { 1: 10, 2: 11 });
  });
  test("numara, adı değişse de o bölümdür: iki dilde, arşivdeyken de; listeden seçilen kimliğiyle gelir", () => {
    const L = [{ id: 10, ad: "Kasa yanı", eskiNumaralar: [1] }, { id: 11, ad: "Eski raf", arsiv: true, eskiNumaralar: [2, 4] }, { id: 12, ad: "Section 3" }];
    const r = adlariCoz([{ belge: 1, ad: "1. bölüm" }, { belge: 2, ad: "section 1" }, { belge: 3, ad: "4. bölüm" }, { belge: 4, ad: "3. bölüm" }, { belge: 5, bolum: 11 }, { belge: 6, ad: "5. bölüm" }, { belge: 7, ad: "Section 5" }], L);
    assert.deepEqual([...r.bolumler], [[1, 10], [2, 10], [3, 11], [4, 12], [5, 11], [6, -1], [7, -1]]);
    assert.deepEqual(r.yeni, [{ id: -1, ad: "5. bölüm" }]);
    assert.equal(r.hatalar.size, 0);
  });
});

describe("aynı yer iki kez mi sayıldı", () => {
  /** `n` ürün, `bas`'tan başlayarak; adetleri sayımdan sayıma değişir (`adet`) */
  const urunler = (bas: number, n: number, adet = 1) => new Map(Array.from({ length: n }, (_, i) => [bas + i, adet + ((bas + i) % 5)]));
  test("küçüğünün en az %60'ı ve en az 10 ortak ürün; aynı adlılara sorulmaz", () => {
    assert.deepEqual(ayniYerler([{ id: 3, bolum: -1, urunler: urunler(0, 20) }, { id: 5, bolum: -2, urunler: urunler(8, 100, 2) }]), [{ eski: 3, yeni: 5, ortak: 12 }]);
    assert.deepEqual(ayniYerler([{ id: 3, bolum: -1, urunler: urunler(0, 20) }, { id: 5, bolum: -2, urunler: urunler(9, 100, 2) }]), [], "%55, adetler ayrı");
    assert.deepEqual(ayniYerler([{ id: 3, bolum: -1, urunler: urunler(0, 20) }, { id: 5, bolum: -1, urunler: urunler(0, 20) }]), [], "aynı ad");
  });
  test("küçük sayımlar: neredeyse hepsi öbüründe ya da adetleri aynı olan sorulur; tek ortak ürün sorulmaz", () => {
    const sor = (a: [number, number][], b: [number, number][]) => ayniYerler([{ id: 3, bolum: -1, urunler: new Map(a) }, { id: 5, bolum: -2, urunler: new Map(b) }]).map((x) => x.ortak);
    assert.deepEqual(sor([[1, 5]], [[1, 4]]), [], "havlu 5, sonra 4");
    assert.deepEqual(sor([[1, 5]], [[1, 5], [2, 3]]), [], "tek ortak ürün, adedi aynı olsa da");
    assert.deepEqual(sor([[1, 4], [2, 2]], [[1, 4], [2, 2]]), [2], "aynı iki ürün");
    assert.deepEqual(sor([[1, 4], [2, 2]], [[1, 9], [2, 7], [3, 1]]), [2], "küçüğün hepsi büyüğünde");
    assert.deepEqual(sor([[1, 4], [2, 2], [3, 1], [4, 1]], [[1, 9], [2, 7], [3, 5], [8, 1], [9, 1]]), [3], "dörtte üçü");
    assert.deepEqual(sor([[1, 4], [2, 2], [3, 1], [4, 1]], [[1, 9], [2, 7], [7, 5], [8, 1], [9, 1]]), [], "yarısı, adetler ayrı");
    assert.deepEqual(sor([[1, 4], [2, 2], [3, 1], [4, 1]], [[1, 4], [2, 2], [7, 5], [8, 1], [9, 1]]), [2], "yarısı, ortakların adetleri aynı");
    assert.deepEqual(sor([[1, 4], [2, 2], [3, 1], [4, 1], [5, 1]], [[1, 4], [2, 2], [7, 5], [8, 1], [9, 1]]), [], "yarıdan azı");
  });
  test("aynı yerin tekrarı, başka bir sayıma daha çok benzese de sorulur", () => {
    // "Giriş" 12 ürün, "Vitrin" aynı 12 ürün, sonra Giriş bir ürünü bitmişken yeniden ("3. bölüm" adıyla)
    const l = [{ id: 1, bolum: -1, urunler: urunler(0, 12, 5) }, { id: 2, bolum: -2, urunler: urunler(0, 12) }, { id: 3, bolum: -3, urunler: urunler(1, 11, 5) }];
    assert.deepEqual(ayniYerler(l).map((x) => [x.eski, x.yeni]), [[1, 2], [1, 3], [2, 3]]);
    assert.deepEqual([...ayniYerleriBirlestir(new Map(l.map((x) => [x.id, x.bolum])), ayniYerler(l), [[1, 2, "ayri"], [1, 3, "ayni"], [2, 3, "ayri"]])], [[1, -3], [2, -2], [3, -3]]);
  });
  test("aynı adlı sayımlar zaten aynı yerdir: biri başka bir sayımla aynı yerse öbürü de öyledir", () => {
    const bolumler = new Map([[1, -1], [2, -1], [3, -2], [4, -3]]);
    assert.deepEqual([...ayniYerleriBirlestir(bolumler, [{ eski: 1, yeni: 3, ortak: 9 }], [[1, 3, "ayni"]])], [[1, -2], [2, -2], [3, -2], [4, -3]]);
    const s = { secilen: [1, 2, 3, 4], bolumler: { 1: "Raf", 2: "RAF", 3: 7, 4: 8 }, ayni: [[1, 3, "ayni"]] as [number, number, "ayni"][], fisler: [], secilmeyen: [] };
    const uc = { sayimlar: [1, 2, 3], gecerli: 3 };
    assert.deepEqual([1, 2, 3, 4].map((x) => ayniYer(s, x, [])), [{ ...uc, kilitli: true }, { ...uc, kilitli: true }, { ...uc, kilitli: false }, null]);
  });
  test("iki sayıma aynı bölümü seçmek aynı yerin iki kez sayılmasıdır: yenisi geçerli, eskisinin seçimi açık kalır", () => {
    const s = { secilen: [5, 4, 6], bolumler: { 4: 7, 5: "2. bölüm", 6: 7 }, ayni: [], fisler: [], secilmeyen: [] };
    const ikisi = { sayimlar: [4, 6], gecerli: 6, kilitli: false };
    assert.deepEqual([4, 5, 6].map((x) => ayniYer(s, x, [])), [ikisi, null, ikisi]);
    assert.equal(ayniYer({ ...s, secilen: [4, 5] }, 4, []), null, "işareti kalkan sayım sayılmaz");
  });
  test("benzeyen her çift sorulur; birbirine bağlananların hepsi en yenisinin bölümünü alır", () => {
    const l = [{ id: 1, bolum: -1, urunler: urunler(0, 20) }, { id: 2, bolum: -2, urunler: urunler(2, 20) }, { id: 3, bolum: -3, urunler: urunler(1, 22) }];
    const sorular = ayniYerler(l);
    assert.deepEqual(sorular.map((x) => [x.eski, x.yeni]), [[1, 3], [1, 2], [2, 3]]);
    // 1 hem 2 hem 3 ile aynı yer: 2 ile 3 de öyledir
    const c = [{ id: 1, bolum: -1, urunler: new Map() }, { id: 2, bolum: -2, urunler: new Map() }, { id: 3, bolum: -3, urunler: new Map() }];
    assert.deepEqual([...ayniYerleriBirlestir(new Map(c.map((x) => [x.id, x.bolum])), [{ eski: 1, yeni: 2, ortak: 9 }, { eski: 1, yeni: 3, ortak: 9 }], [[1, 2, "ayni"], [1, 3, "ayni"]])], [[1, -3], [2, -3], [3, -3]]);
    const adlar = new Map(l.map((x) => [x.id, x.bolum]));
    assert.deepEqual([...ayniYerleriBirlestir(adlar, sorular, [[1, 3, "ayni"], [2, 3, "ayri"]])], [[1, -3], [2, -2], [3, -3]]);
    assert.deepEqual([...ayniYerleriBirlestir(adlar, [{ eski: 1, yeni: 2, ortak: 9 }, { eski: 2, yeni: 3, ortak: 9 }], [[1, 2, "ayni"], [2, 3, "ayni"]])], [[1, -3], [2, -3], [3, -3]]);
    assert.deepEqual([...ayniYerleriBirlestir(adlar, sorular, [])], [...adlar], "yanıtsız soru bir şey değiştirmez");
  });
});

// ---------------------------------------------------------------- Ürünün hesabı

/** Sayım: ilk okutması `an`, bitişi 5 sonra, kasanın yanıtı 6, uygulaması 8 sonra */
const sayim = (id: number, an: number, x: Partial<ToplamaSayimi> = {}): ToplamaSayimi => ({ id, tur: "duz", kapsam: "tam", sifirla: false, uygulandi: an + 8, yanit: an + 6, bas: an, bitti: an + 5, ...x });
const okutulan = (an: number, beklenen: number, sayilan: number, x: Partial<ToplamaSatiri> = {}): ToplamaSatiri => ({ sayilan, ilk: an, sayilmadi: false, kasadaYok: false, ret: false, uygulanmadi: null, beklenen, fark: sayilan - beklenen, hareket: false, ...x });
const okutulmayan = (beklenen: number, x: Partial<ToplamaSatiri> = {}): ToplamaSatiri => ({ ...okutulan(0, beklenen, 0), ilk: null, sayilmadi: true, fark: -beklenen, ...x });
const fis = (an: number, n: number, x: Partial<ToplamaMali> = {}): ToplamaMali => ({ belge: 90, an, uygulandi: an + 1, n, duzeltme: false, ...x });
const topla = (l: [ToplamaSayimi, ToplamaSatiri?][], o: { mallar?: ToplamaMali[]; yerine?: number[]; yoksay?: number[]; ilk?: number; arsivler?: [bolum: number, an: number][] } = {}) =>
  urunuTopla(HAVLU, { sayimlar: l.map((x) => x[0]), satirlar: new Map(l.flatMap(([s, r]) => (r ? [[s.id, r] as const] : []))), mallar: o.mallar ?? [], yerine: new Set(o.yerine), yoksay: new Set(o.yoksay), ilk: o.ilk ?? l.find((x) => x[0].secilen !== undefined)?.[0].id ?? 0, arsivler: o.arsivler });
/** "+5 (en çok +6: satis); 1:5 2:4" */
function yazi(r: ReturnType<typeof topla>): string {
  if (!r) return "yok";
  if ("neden" in r) return `toplanmaz: ${r.neden}${r.belge ? ` #${r.belge}` : ""}`;
  const n = (x: number) => (x > 0 ? `+${x}` : String(x));
  return `${n(r.fark)}${r.emin ? "" : ` (en çok ${n(r.enCok)}: ${r.nedenler.join(", ")})`}; ${r.durum.bolumler.map((x) => `${x[0]}:${x[1]}`).join(" ") || "bölüm yok"}`;
}
const ILK = sayim(4, 100, { secilen: 1 });
const IKINCI = sayim(5, 200, { secilen: 2 });

describe("bir ürünün eski sayımlardan toplamı", () => {
  const tablo: [string, ReturnType<typeof topla>, string][] = [
    ["havlu: ilk sayımda 5, ikincide 4", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)]]), "+5; 1:5 2:4"],
    ["arada bir satış: hangi bölümden olduğu bilinmez, az olan yazılır", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 4, 4)]]), "+4 (en çok +5: satis); 1:5 2:4"],
    ["yalnız ilk sayımda; ikincisinde satırı yok: kasanın beklediği 0'dı, hepsi satılmış", topla([[ILK, okutulan(100, 0, 7)], [IKINCI]]), "0 (en çok +7: satis); 1:7"],
    ["yalnız ilk sayımda; ikincisinde okutulmadı, değiştirme", topla([[ILK, okutulan(100, 0, 7)], [IKINCI, okutulmayan(7)]]), "0; 1:7"],
    ["aynısı, arada bir satış", topla([[ILK, okutulan(100, 0, 7)], [IKINCI, okutulmayan(6)]]), "0 (en çok +1: satis); 1:7"],
    ["aynısı, ikincisinde Sıfırla denmiş", topla([[ILK, okutulan(100, 0, 7)], [{ ...IKINCI, sifirla: true }, okutulmayan(7)]]), "+7; 1:7"],
    ["Sıfırla denmiş ama sayım hiç uygulanmamış: stok sıfırlanmadı", topla([[ILK, okutulan(100, 0, 7)], [{ ...IKINCI, sifirla: true, uygulandi: null }, okutulmayan(7)]]), "0; 1:7"],
    ["iptal edilen sayım da bölüm olur, stoğa yazılmamıştı", topla([[ILK, okutulan(100, 0, 5)], [{ ...IKINCI, uygulandi: null }, okutulan(200, 5, 4)]]), "+4; 1:5 2:4"],
    ["hiçbirinde bulunmadı", topla([[ILK, okutulmayan(3)], [IKINCI, okutulmayan(3)]]), "yok"],
    ["seçilen sayımların hiçbirinde yok, seçilmeyende var", topla([[sayim(3, 50), okutulan(50, 0, 9)], [ILK, okutulmayan(9)]]), "yok"],
    ["kategori sayımının kapsamında değil: o sayım bu ürün için susar", topla([[ILK, okutulan(100, 0, 5)], [{ ...IKINCI, kapsam: "kategori", kapsamUrunler: new Set([99]) }]]), "0; 1:5"],
    ["kategori sayımının kapsamında, satırı yok: orada bulunmadı", topla([[ILK, okutulan(100, 0, 5)], [{ ...IKINCI, kapsam: "kategori", kapsamUrunler: new Set([HAVLU]) }]]), "0 (en çok +5: satis); 1:5"],
    ["aynı ad iki kez: yenisi geçerli", topla([[ILK, okutulan(100, 0, 5)], [{ ...IKINCI, secilen: 1 }, okutulan(200, 5, 4)]]), "0; 1:4"],
    ["aynı ad iki kez, yenisinde yok: eskisi kalır ve söylenir", topla([[ILK, okutulan(100, 0, 7)], [{ ...IKINCI, secilen: 1 }, okutulmayan(7)]]), "0 (en çok 0: ayni_yer); 1:7"],
    ["aynı ad iki kez, yenisinde Sıfırla: bölüm boş", topla([[ILK, okutulan(100, 0, 7)], [{ ...IKINCI, secilen: 1, sifirla: true }, okutulmayan(7)]]), "0; bölüm yok"],
    ["üçüncü kez bulundu: arada kalan eski adet geçmez", topla([[ILK, okutulan(100, 0, 7)], [{ ...IKINCI, secilen: 1 }, okutulmayan(7)], [sayim(6, 300, { secilen: 1 }), okutulan(300, 7, 6)]]), "0; 1:6"],
    ["seçilmeyen, sonra uygulanan sayım geçerli kalır: ürün toplanmaz", topla([[ILK, okutulan(100, 0, 5)], [sayim(5, 200), okutulan(200, 5, 9)], [sayim(6, 300, { secilen: 2 }), okutulan(300, 9, 4)]]), "toplanmaz: gecerli #5"],
    ["seçilmeyen sayımın sıfırladığı ürün de", topla([[ILK, okutulan(100, 0, 5)], [sayim(5, 200, { sifirla: true }), okutulmayan(5)]]), "toplanmaz: gecerli #5"],
    ["seçilmeyen sayım yanlıştı: yazdığı fark geri alınır", topla([[ILK, okutulan(100, 0, 5)], [sayim(5, 200), okutulan(200, 5, 9)], [sayim(6, 300, { secilen: 2 }), okutulan(300, 9, 4)]], { yoksay: [5] }), "+5; 1:5 2:4"],
    ["ilk seçilenden önceki, seçilmeyen sayım sorulmaz", topla([[sayim(3, 50), okutulan(50, 0, 30)], [ILK, okutulan(100, 30, 5)], [IKINCI, okutulan(200, 5, 4)]]), "+5; 1:5 2:4"],
    ["seçilmeyen ama uygulanmamış sayım yoktur", topla([[ILK, okutulan(100, 0, 5)], [sayim(5, 200, { uygulandi: null }), okutulan(200, 5, 9)], [sayim(6, 300, { secilen: 2 }), okutulan(300, 5, 4)]]), "+5; 1:5 2:4"],
    ["önceki toplama yalnız kasanın rakamıdır: ikinci kez 0", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)], [sayim(6, 300, { tur: "toplama" }), okutulan(300, 4, 9)]]), "0; 1:5 2:4"],
    ["okutmaları bölümlü tam sayım: bölümler ondan sonra odur", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)], [sayim(6, 300, { tur: "bolumlu" }), okutulan(300, 4, 8, { adli: [[1, 6], [2, 2]] })]]), "0; 1:6 2:2"],
    ["o sayımda bölümsüz okutulan ürünün toplamı odur", topla([[ILK, okutulan(100, 0, 5)], [sayim(6, 300, { tur: "bolumlu" }), okutulan(300, 5, 8)]]), "toplanmaz: gecerli #6"],
    ["sayımların sırası belgelerinkiyle tutmuyor", topla([[ILK, okutulan(100, 0, 5)], [{ ...IKINCI, bas: 90 }, okutulan(90, 5, 4)]]), "toplanmaz: sira"],
    ["kasada karşılığı hiç olmadı", topla([[ILK, okutulan(100, 0, 5, { kasadaYok: true, beklenen: null, fark: null })]]), "toplanmaz: kasada_yok"],
    ["ilk sayımda kasada yoktu, sonra geldi: o günkü stoğu 0'dı", topla([[ILK, okutulan(100, 0, 5, { kasadaYok: true, beklenen: null, fark: null })], [IKINCI, okutulan(200, 0, 4)]]), "+5; 1:5 2:4"],
    ["kasaya stoğuyla geldiyse eski sayımla bağı bilinmez", topla([[ILK, okutulan(100, 0, 5, { kasadaYok: true, beklenen: null, fark: null })], [IKINCI, okutulan(200, 12, 4)]]), "toplanmaz: kasada_yok"],
    ["kasa önceki toplamada ürünü tanımadı: yeniden önerilmez", topla([[ILK, okutulan(100, 0, 5, { kasadaYok: true, beklenen: null, fark: null })], [IKINCI], [sayim(6, 300, { tur: "toplama" }), okutulan(300, 0, 5, { kasadaYok: true, beklenen: null, fark: null })]]), "toplanmaz: kasada_yok"],
    ["sonra kasaya geldi ve sayıldı: toplanır", topla([[ILK, okutulan(100, 0, 5, { kasadaYok: true, beklenen: null, fark: null })], [sayim(5, 200, { tur: "toplama" }), okutulan(200, 0, 5, { kasadaYok: true, beklenen: null, fark: null })], [sayim(6, 300, { secilen: 2 }), okutulan(300, 0, 4)]]), "+5; 1:5 2:4"],
    ["kasada hizmet ürünü", topla([[ILK, okutulan(100, 0, 5, { uygulanmadi: "hizmet" })]]), "toplanmaz: kasada_yok"],
    ["sayılırken kasada satıldı", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4, { hareket: true })]]), "+5 (en çok +5: sayarken); 1:5 2:4"],
    ["sayım sürerken mal belgesi", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)]], { mallar: [fis(203, 6)] }), "+5 (en çok +5: sayimda_mal); 1:5 2:4"],
    ["sayımdan önce tamamlanan mal belgesi kasada sayımdan sonra uygulandı", topla([[ILK, okutulan(100, 0, 5)], [{ ...IKINCI, uygulandi: null }, okutulan(200, 5, 4)]], { mallar: [fis(190, 6, { uygulandi: 240 })] }), "0 (en çok 0: sayimda_mal, satis, mal); 1:5 2:4"],
    ["ilk sayım sürerken mal geldi, sonra satıldı: olabilecek en çoğu bilinmez, aralık yazılmaz", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 6, 4)]], { mallar: [fis(103, 3)] }), "+3 (en çok +3: sayimda_mal, satis, mal); 1:5 2:4"],
    ["arada mal kabul", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 8, 4)]], { mallar: [fis(150, 3)] }), "+5 (en çok +8: mal); 1:5 2:4"],
    ["arada başka yere transfer", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 3, 4)]], { mallar: [fis(150, -2)] }), "+3 (en çok +5: cikis); 1:5 2:4"],
    ["sonradan elle girilen 5, sayımın yerine", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)]], { mallar: [fis(300, 5, { duzeltme: true })], yerine: [90] }), "0; 1:5 2:4"],
    ["aynısı, gelen maldı", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)]], { mallar: [fis(300, 5, { duzeltme: true })] }), "+5; 1:5 2:4"],
    ["fiş iki sayımın arasında, sayımın yerine: satış ya da giriş sayılmaz", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 7, 4)]], { mallar: [fis(150, 2, { duzeltme: true })], yerine: [90] }), "+5; 1:5 2:4"],
    // Bölüm 1'in artışı sonradan belgelenen 3'ün kendisi olabilir: aradaki 1 o zaman başka raftadır (raf 5, kasa 5)
    ["aynı bölüm yeniden sayıldı, artışı sayılanın içindeki maldan olabilir: kesin değil", topla([[ILK, okutulan(100, 1, 1)], [sayim(5, 200, { secilen: 1, uygulandi: null }), okutulan(200, 2, 4)]], { mallar: [fis(150, 1, { belge: 91 }), fis(300, 3)], yerine: [90] }), "-1 (en çok 0: mal); 1:4"],
    // Bölüm 1'deki tek adet satıldı, yerine sonradan belgelenen 4 kondu: artış net 3 görünür. Raf 4 + 3, kasa 7
    ["aynı bölümün artışı sayılanın içindeki maldansa aradaki satış o bölümden olabilir: kesin değil", topla([[sayim(4, 100, { secilen: 1, uygulandi: null }), okutulan(100, 4, 1)], [sayim(5, 200, { secilen: 2, uygulandi: null }), okutulan(200, 4, 3)], [sayim(6, 300, { secilen: 1, uygulandi: null }), okutulan(300, 3, 4)]], { mallar: [fis(400, 4)], yerine: [90] }), "-1 (en çok 0: satis); 1:4 2:3"],
    // 1. bölümün üçü arşivlenince 2'ye taşındı; ondan sonra belgelenen 1 de orada olabilir
    ["arşivlenen bölümün malıyla artan bölüm: kesin değilse nedeni yazar", topla([[sayim(4, 100, { secilen: 1, uygulandi: null }), okutulan(100, 5, 3)], [sayim(5, 200, { secilen: 2, uygulandi: null }), okutulan(200, 5, 2)], [sayim(6, 300, { secilen: 2, uygulandi: null }), okutulan(300, 5, 5)]], { mallar: [fis(400, 1)], yerine: [90], arsivler: [[1, 250]] }), "-1 (en çok 0: mal); 2:5"],
    ["iki düzeltme fişi: biri sayımın yerine, öbürü gelen mal", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)]], { mallar: [fis(300, 5, { duzeltme: true }), fis(310, 2, { belge: 91, duzeltme: true })], yerine: [90] }), "0; 1:5 2:4"],
    ["sayım sürerken giren mal yüzünden sayımın dışında bırakılan satır", topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 9, 4, { fark: null })]]), "toplanmaz: karisti"],
    ["seçilen satır sayımdan çıkarılmıştı", topla([[ILK, okutulan(100, 0, 5, { ret: true })]]), "toplanmaz: kasada_yok"],
  ];
  for (const [baslik, r, bekle] of tablo) test(baslik, () => assert.equal(yazi(r), bekle));

  test("seçilmeyen sayım yalnız ürünün toplamını yazdıysa sorulur", () => {
    const x = sayim(5, 200);
    const s = { ...x, sifirla: true };
    const B = sayim(5, 200, { tur: "bolumlu", sifirla: true });
    const tablo: [string, ToplamaSayimi, ToplamaSatiri, boolean][] = [
      ["okutuldu, yazıldı", x, okutulan(200, 5, 9), true],
      ["kasada uygulanmadı", x, okutulan(200, 5, 9, { uygulanmadi: "urun_yok" }), false],
      ["okutulmadı, değiştirme", x, okutulmayan(5), false],
      ["okutulmadı, sıfırlandı", s, okutulmayan(5), true],
      ["bölümlü okutmalar: bölümleri kendi söyler", B, okutulan(200, 5, 8, { adli: [[1, 8]] }), false],
      ["o sayımın bölümsüz okutması", B, okutulan(200, 5, 8), true],
      ["o sayımın sıfırladığı: bölümleri de boşalttı", B, okutulmayan(5), false],
      ["bölüm sayımı", { ...x, tur: "bolum" }, okutulan(200, 5, 9), false],
      ["önceki toplama", { ...x, tur: "toplama" }, okutulan(200, 5, 9), false],
      ["uygulanmamış", { ...x, uygulandi: null }, okutulan(200, 5, 9), false],
    ];
    for (const [ad, sayimi, satir, bekle] of tablo) assert.equal(secilmeyenTutar(sayimi, satir), bekle, ad);
  });

  test("sonradan sayılan bölüm kendi adediyle girer; o sayımda bulunmayan ürün söylenir", () => {
    const hesap = { an: 300, beklenen: 4, adli: 0, adsiz: false, adsizBastan: false, belgeToplami: 0, bolumler: [{ id: 1, sayilan: 6, ilk: 300, kayitli: 0, mal: 6 }], oteki: [] as [number, number][], yer: { durum: { kitap: 4, bolumler: [], acik: [[200, 4]] as [number, number][] }, giris: 0, cikis: 0 }, cevap: {} };
    const bolumSayimi = sayim(6, 300, { tur: "bolum", giren: [1] });
    assert.equal(yazi(topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)], [bolumSayimi, okutulan(300, 4, 6, { hesap })]])), "+4; 1:6 2:4");
    assert.equal(yazi(topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 5, 4)], [bolumSayimi]])), "+5 (en çok +5: ayni_yer); 1:5 2:4");
  });
});

describe("yazılan satır", () => {
  const u = topla([[ILK, okutulan(100, 0, 5)], [IKINCI, okutulan(200, 4, 4)]]) as ToplananUrun;
  test("kasanın T'de beklediği ne olursa olsun fark aynıdır; bölümler eski sayımlarınki, olabilecek en çoğu saklanır", () => {
    const r = belgeSatiri({ ...u, durum: { ...u.durum, bolumler: [[-1, 5, 100], [2, 4, 200]] } }, { an: 900, kayitli: new Map([[2, 3], [8, 6]]), giris: 0, cikis: 0, kimlik: new Map([[-1, 31]]) });
    assert.equal(r.sayilan, 9);
    assert.deepEqual(r.hesap.bolumler.map((x) => [x.id, x.sayilan, x.kayitli, x.mal]), [[2, 4, 3, 4], [8, null, 6, 0], [31, 5, 0, 5]]);
    assert.equal(r.hesap.yer?.toplama?.enCok, 5);
    for (const beklenen of [4, 1, 30]) {
      const s = bolumSonucu({ ...r.hesap, beklenen });
      assert.deepEqual([s.durum, s.fark, s.toplam, s.gonderilir], ["tamam", 4, beklenen + 4, true]);
      assert.deepEqual(s.sonra, [[2, 4], [8, 0], [31, 5]]);
    }
  });
  test("toplam eksiye düşerse satır yazılmaz", () => {
    const { hesap } = belgeSatiri(u, { an: 900, kayitli: new Map(), giris: 0, cikis: 0, kimlik: new Map() });
    assert.equal(bolumSonucu({ ...hesap, beklenen: -5 }).durum, "yeniden");
  });
  test("bu arada arşivlenen bölümün malı henüz bir bölümde sayılmamış olur, toplam değişmez", () => {
    const x = arsivdenCikar(u, new Set([2]), 900);
    const { hesap, sayilan } = belgeSatiri(x, { an: 900, kayitli: new Map(), giris: 0, cikis: 0, kimlik: new Map() });
    assert.equal(sayilan, 5);
    const s = bolumSonucu({ ...hesap, beklenen: 4 });
    assert.deepEqual([s.fark, s.sonra], [4, [[1, 5]]]);
    assert.equal(arsivdenCikar(u, new Set([3]), 900), u, "arşivlenen yoksa olduğu gibi");
    assert.equal(toplamaDegistirir({ ...x, fark: 0 }, new Map([[1, 5], [2, 0]])), false, "ikinci kez toplanınca yazılacak bir şey yok");
  });
  test("stoğu da bölümleri de değişmeyen ürün yazılmaz", () => {
    assert.equal(toplamaDegistirir(u, new Map([[1, 5], [2, 4]])), true, "fark var");
    assert.equal(toplamaDegistirir({ ...u, fark: 0 }, new Map([[1, 5], [2, 4]])), false);
    assert.equal(toplamaDegistirir({ ...u, fark: 0 }, new Map([[1, 5]])), true, "bölümü yeni");
    assert.equal(toplamaDegistirir({ ...u, fark: 0 }, new Map([[1, 5], [2, 4], [3, 1]])), true, "artık durmadığı bölüm");
  });
  test("sınıra sığmayanda önce stoğu değişenler", () => {
    const l = [1, 2, 3, 4].map((urunId) => ({ urunId, fark: urunId % 2 ? 0 : 1 }));
    assert.deepEqual(sigdir(l, 3), { giren: [l[1], l[3], l[0]], kalan: 1 });
    assert.equal(sigdir(l).kalan, 0);
  });
});

describe("önizleme", () => {
  const u = (x: Partial<ToplananUrun> = {}): ToplananUrun => ({ urunId: 1, durum: { kitap: 4, bolumler: [[1, 5, 100], [2, 4, 200]], acik: [] }, fark: 5, enCok: 5, emin: true, nedenler: [], son: 200, kaynak: [], ...x });
  test("satır toplanır: 5 · 4 · −1 · 8 · 3 · +5", () => {
    assert.deepEqual(onizlemeRakamlari(u(), 3), { bolumde: 9, sonra: -1, toplam: 8, enCok: 8 });
    assert.deepEqual(onizlemeRakamlari(u(), null), { bolumde: 9, sonra: null, toplam: null, enCok: null });
  });
  test("sayılar ve gruplar", () => {
    assert.deepEqual(onizlemeSayilari([u(), u({ fark: 2 }), u({ fark: -3 }), u({ fark: 0 })]), { urun: 4, artan: 2, artanAdet: 7, azalan: 1, azalanAdet: 3, ayni: 1 });
    assert.equal(supheGrubu(u()), null);
    assert.equal(supheGrubu(u({ emin: false, enCok: 7 })), "cok");
    assert.equal(supheGrubu(u({ emin: false })), "sayarken", "aralığı yok: en az ve en çok aynı rakam, yalnız sayılırken hareketi var");
    assert.equal(supheGrubu(u({ emin: false, enCok: 7, durum: { kitap: 4, bolumler: [[1, 5, 100]], acik: [] } })), "tek");
    assert.equal(supheGrubu(u({ emin: false, ayniYer: { yeni: 5, eski: 4 } })), "ayni_yer");
  });
  test("özet seçime, yanıta, sürüme ve rakama bağlıdır; sıraya ve yeni bölümün harflerine değil", () => {
    const p = { yer: null, secilen: [[4, -1], [5, 9]] as [number, number][], yeni: [{ id: -1, ad: "Vitrin" }], cevaplar: {}, surumler: [[4, 40], [5, 50]] as [number, number][], urunler: [u(), u({ urunId: 2 })] };
    const oz = toplamaOzu(p);
    assert.equal(toplamaOzu({ ...p, secilen: [...p.secilen].reverse(), urunler: [...p.urunler].reverse(), yeni: [{ id: -1, ad: "VİTRİN" }] }), oz);
    for (const [ne, x] of Object.entries({
      yer: { yer: 3 },
      ad: { yeni: [{ id: -1, ad: "Vitrin 2" }] },
      yanit: { cevaplar: { yoksay: [6] } },
      istisna: { cevaplar: { ...p.cevaplar, istisna: [[90, 1]] as [number, number][] } },
      surum: { surumler: [[4, 41], [5, 50]] as [number, number][] },
      fark: { urunler: [u({ fark: 6 }), u({ urunId: 2 })] },
      bolum: { urunler: [u({ durum: { kitap: 4, bolumler: [[1, 5, 100]], acik: [] } }), u({ urunId: 2 })] },
    }))
      assert.notEqual(toplamaOzu({ ...p, ...x }), oz, ne);
  });
  test("girdinin şeması: fazla alan ve bilinmeyen yanıt geçmez", () => {
    assert.ok(toplamaSemasi.safeParse({ secilen: [{ belge: 4, ad: "1. bölüm" }, { belge: 5, bolum: 3 }] }).success);
    for (const x of [{ secilen: [{ belge: 0, ad: "a" }] }, { secilen: [], fisler: [[90, "belki"]] }, { secilen: [], fisler: [[90, "yerine", [0]]] }, { secilen: [], fisler: [[90, "yerine", [], [-1]]] }, { secilen: [], fazla: 1 }, { secilen: [{ belge: 4, ad: "a", bolum: 3 }] }, { secilen: [{ belge: 4 }] }, { secilen: [{ belge: 4, bolum: -1 }] }]) assert.equal(toplamaSemasi.safeParse(x).success, false, JSON.stringify(x));
  });
});

describe("ekranın seçimi", () => {
  const EKRAN = {
    sayimlar: [{ id: 6, isaretli: false, ad: "3. bölüm" }, { id: 5, isaretli: true, ad: "2. bölüm" }, { id: 4, isaretli: true, ad: "1. bölüm" }],
    adlar: [] as { id: number; ad: string; arsiv?: boolean; eskiNumaralar?: number[]; sonSayim?: number }[],
    baslangic: { ayni: [], fisler: [], secilmeyen: [] },
  };
  const ilk = ilkSecim(EKRAN, "tr");
  const sec = (s: EkranSecimi, belge: number, bolum: number | string): EkranSecimi => ({ ...s, bolumler: { ...s.bolumler, [belge]: bolum } });
  const liste = (s: EkranSecimi, e: Omit<typeof EKRAN, "baslangic"> = EKRAN, dil = "tr") => {
    const l = bolumSecenekleri(s, e, dil);
    return [...l.bolumler.map((x) => `${x.id > 0 ? `${x.id} ` : ""}${x.ad}${x.sayimlar.length ? ` #${x.sayimlar}` : ""}`), `+ ${l.yeni}`];
  };
  test("girdi sayımların sırasıyladır; işareti olmayan gitmez", () => {
    assert.deepEqual(ekranGirdisi(ilk).secilen, [{ belge: 4, ad: "1. bölüm" }, { belge: 5, ad: "2. bölüm" }]);
  });
  /** 4 numaralı sayımda beşer tane bulunan ürünler */
  const sorulanlar = (...l: number[]) => l.map((urunId) => ({ urunId, sayilan: 5, sayimlar: [4] }));
  const kayit = (...l: number[]) => l.map((x) => [x, 5, 4]);
  test("yanıt değişince eskisi kalmaz, öbür sorununki durur", () => {
    let s = yanitla(ilk, { soru: "ayni", eski: 4, yeni: 5, yanit: "ayni" });
    s = yanitla(s, { soru: "ayni", eski: 4, yeni: 6, yanit: "ayri" });
    s = yanitla(s, { soru: "ayni", eski: 4, yeni: 5, yanit: "ayri" });
    assert.deepEqual(s.ayni, [[4, 6, "ayri"], [4, 5, "ayri"]]);
    s = yanitla(yanitla(s, { soru: "fis", belge: 90, yanit: "yerine", urunler: sorulanlar(1) }), { soru: "fis", belge: 90, yanit: "gelen", urunler: sorulanlar(1) });
    s = yanitla(yanitla(s, { soru: "secilmeyen", belge: 6, yanit: "gecerli" }), { soru: "secilmeyen", belge: 6, yanit: "yoksay" });
    assert.deepEqual([s.fisler, s.secilmeyen], [[[90, "gelen", [], [[1, 5, 4]]]], [[6, "yoksay"]]]);
    assert.ok(toplamaSemasi.safeParse(ekranGirdisi(s)).success);
  });
  test("belgenin yanıtından ayrılan ürünler işaretlenir, geri alınır; belgenin yanıtı değişince silinir", () => {
    const isaretle = (s: EkranSecimi, urun: number) => yanitla(s, { soru: "fisUrunu", belge: 90, urun });
    assert.deepEqual(isaretle(ilk, 7).fisler, [], "yanıtsız belgede işaret olmaz");
    const fis = (yanit: "yerine" | "gelen", urunler: number[], belge = 90) => ({ soru: "fis" as const, belge, yanit, urunler: sorulanlar(...urunler) });
    let s = yanitla(yanitla(ilk, fis("gelen", [3], 91)), fis("yerine", [9, 8, 7]));
    s = isaretle(isaretle(s, 8), 7);
    assert.deepEqual(s.fisler, [[91, "gelen", [], kayit(3)], [90, "yerine", [7, 8], kayit(7, 8, 9)]]);
    assert.ok(toplamaSemasi.safeParse(ekranGirdisi(s)).success);
    assert.deepEqual(isaretle(isaretle(s, 7), 8).fisler, [[91, "gelen", [], kayit(3)], [90, "yerine", [], kayit(7, 8, 9)]]);
    assert.deepEqual(yanitla(s, fis("gelen", [7, 8])).fisler, [[91, "gelen", [], kayit(3)], [90, "gelen", [], kayit(7, 8)]]);
  });
  test("belgenin listesine sonradan ürün girerse yanıt onu kapsamaz; aynı yanıt yeniden verilince kapsar, işaretler durur", () => {
    let s = yanitla(ilk, { soru: "fis", belge: 90, yanit: "yerine", urunler: sorulanlar(7, 8) });
    s = yanitla(s, { soru: "fisUrunu", belge: 90, urun: 8 });
    const yeni = (l: ReturnType<typeof sorulanlar>) => yeniSorulanlar(s.fisler[0], l).map((x) => x.urunId);
    assert.deepEqual([yeni(sorulanlar(7, 8)), yeni(sorulanlar(8)), yeni(sorulanlar(7, 9, 8))], [[], [], [9]]);
    assert.deepEqual(yeniSorulanlar([90, "yerine"], sorulanlar(7)), [], "listesiz yanıt bütün belgenindir");
    assert.deepEqual(yeniSorulanlar(undefined, sorulanlar(7)), []);
    s = yanitla(s, { soru: "fis", belge: 90, yanit: "yerine", urunler: sorulanlar(7, 9) });
    assert.deepEqual(s.fisler, [[90, "yerine", [8], kayit(7, 8, 9)]], "listeden şimdilik çıkan ürünün işareti ve yanıtı durur");
  });
  test("ürünün bulunduğu sayımlar değişirse eski yanıt onu kapsamaz, işareti yeniden yanıtlanınca kalkar", () => {
    let s = yanitla(ilk, { soru: "fis", belge: 90, yanit: "yerine", urunler: sorulanlar(7, 8) });
    s = yanitla(yanitla(s, { soru: "fisUrunu", belge: 90, urun: 8 }), { soru: "fisUrunu", belge: 90, urun: 7 });
    const [yedi] = sorulanlar(7);
    // Adet aynı kalsa da başka sayımda bulunan mal başka maldır
    for (const x of [{ ...yedi, sayimlar: [5] }, { ...yedi, sayimlar: [4, 5] }, { ...yedi, sayilan: 9 }]) {
      assert.deepEqual(yeniSorulanlar(s.fisler[0], [x, ...sorulanlar(8)]), [x]);
      const { fisler } = yanitla(s, { soru: "fis", belge: 90, yanit: "yerine", urunler: [x, ...sorulanlar(8)] });
      assert.deepEqual(fisler, [[90, "yerine", [8], [[7, x.sayilan, ...x.sayimlar], [8, 5, 4]]]]);
      assert.deepEqual(yeniSorulanlar(fisler[0], [x]), []);
    }
  });
  test("belgedeki yanıtlar sonraki toplamanın girdisi olur; hangi ürünlere verildiği bilinmeyen eski yanıt yeniden sorulur", () => {
    assert.deepEqual(cevaplarinGirdisi({ ayri: [[4, 5]], yerine: [90, 92], gelen: [91], istisna: [[90, 8], [91, 3]], sorulan: [[90, ...kayit(7, 8)], [91, ...kayit(3)]], yoksay: [6] }), {
      ayni: [[4, 5, "ayri"]],
      fisler: [[90, "yerine", [8], kayit(7, 8)], [92, "yerine", [], []], [91, "gelen", [3], kayit(3)]],
      secilmeyen: [[6, "yoksay"]],
    });
    assert.deepEqual(yeniSorulanlar([92, "yerine", [], []], sorulanlar(7)), sorulanlar(7));
    assert.deepEqual(cevaplarinGirdisi(), { ayni: [], fisler: [], secilmeyen: [] });
  });
  test("aynı yer denen eski sayımın adı en yenisininkidir; yenisinin işareti kalkınca kendi adı geri gelir", () => {
    let s = yanitla({ ...ilk, secilen: [4, 5, 6] }, { soru: "ayni", eski: 4, yeni: 5, yanit: "ayni" });
    assert.deepEqual([ayniYer(s, 4, []), ayniYer(s, 5, [])], [{ sayimlar: [4, 5], gecerli: 5, kilitli: true }, { sayimlar: [4, 5], gecerli: 5, kilitli: false }]);
    s = yanitla(s, { soru: "ayni", eski: 5, yeni: 6, yanit: "ayni" });
    assert.equal(ayniYer(s, 4, [])?.gecerli, 6);
    assert.equal(ayniYer({ ...s, ayni: [[4, 5, "ayni"], [4, 6, "ayni"]] }, 5, [])?.gecerli, 6, "4 ikisiyle de aynı yer: 5 de 6'nın bölümünü alır");
    assert.equal(ayniYer({ ...s, secilen: [4, 5] }, 4, [])?.gecerli, 5);
    assert.equal(ayniYer({ ...s, secilen: [4, 6] }, 4, []), null);
    assert.equal(s.bolumler[4], "1. bölüm");
  });
  test("aynı yer denen eski sayım listede yenisinin bölümünün altında yazar", () => {
    const s = yanitla(ilk, { soru: "ayni", eski: 4, yeni: 5, yanit: "ayni" });
    assert.deepEqual(liste(s), ["1. bölüm", "2. bölüm #4,5", "+ 4. bölüm"]);
  });
  test("bölüm sayımında sayılmış bölümü eski sayıma seçmek de aynı yerdir: yeni olan geçerli", () => {
    const e = { ...EKRAN, adlar: [{ id: 7, ad: "Vitrin", sonSayim: 9 }, { id: 8, ad: "Kasa yanı", sonSayim: 3 }, { id: 9, ad: "Üst raf" }] };
    const s = sec(sec(ilkSecim(e, "tr"), 4, 7), 5, 8);
    assert.deepEqual(liste(s, e), ["1. bölüm", "2. bölüm", "8 Kasa yanı #3,5", "9 Üst raf", "7 Vitrin #4,9", "+ 4. bölüm"]);
    assert.deepEqual([ayniYer(s, 4, e.adlar), ayniYer(s, 5, e.adlar)], [{ sayimlar: [4, 9], gecerli: 9, kilitli: false }, { sayimlar: [3, 5], gecerli: 5, kilitli: false }]);
    assert.equal(ayniYer(sec(s, 4, 9), 4, e.adlar), null);
    const bagli = yanitla(s, { soru: "ayni", eski: 4, yeni: 5, yanit: "ayni" });
    assert.deepEqual(ayniYer(bagli, 4, e.adlar), { sayimlar: [3, 4, 5], gecerli: 5, kilitli: true }, "yenisinin bölümüyle");
  });
  test("bölümü elle değiştirilen sayım eski \"aynı yer\" yanıtıyla geri dönmez", () => {
    const ayni = yanitla(ilk, { soru: "ayni", eski: 4, yeni: 5, yanit: "ayni" });
    const izler = bolumSec(ayni, 5, "4. bölüm");
    assert.deepEqual([izler.ayni, izler.bolumler[5]], [[[4, 5, "ayni"]], "4. bölüm"], "yenisinin bölümü değişince eskisi onu izler");
    const birlesik = bolumSec(ayni, 5, "1. bölüm");
    assert.equal(ayniYer(birlesik, 4, [])!.kilitli, false);
    for (const [belge, b] of [[4, "4. bölüm"], [5, "4. bölüm"]] as const) {
      const s = bolumSec(birlesik, belge, b);
      assert.deepEqual([s.ayni, ayniYer(s, 4, []), s.bolumler[belge]], [[], null, b], `#${belge}`);
    }
    const ayri = yanitla(ilk, { soru: "ayni", eski: 4, yeni: 5, yanit: "ayri" });
    assert.deepEqual(bolumSec(ayri, 4, "4. bölüm").ayni, ayri.ayni);
  });

  test("kayıtlı bölümü olan sayım kimliğiyle gider, yenisi adıyla", () => {
    const s = ilkSecim({ ...EKRAN, adlar: [{ id: 7, ad: "1. bölüm" }, { id: 8, ad: "Vitrin", arsiv: true, eskiNumaralar: [2] }] }, "tr");
    assert.deepEqual(ekranGirdisi({ ...s, secilen: [6, 5, 4] }).secilen, [{ belge: 4, bolum: 7 }, { belge: 5, bolum: 8 }, { belge: 6, ad: "3. bölüm" }]);
  });
  test("liste: kayıtlı bölümler, işaretli sayımların hazır gelen ve seçilen bölümleri, sıradaki numarayla tek yeni bölüm", () => {
    assert.deepEqual(liste(ilk), ["1. bölüm #4", "2. bölüm #5", "+ 4. bölüm"], "3. bölüm işaretsiz sayımınkidir");
    assert.deepEqual(liste(sec(ilk, 5, "1. bölüm")), ["1. bölüm #4,5", "2. bölüm", "+ 4. bölüm"], "bırakılan numara listede kalır");
    assert.deepEqual(liste(sec(ilk, 5, "4. bölüm")), ["1. bölüm #4", "2. bölüm", "4. bölüm #5", "+ 5. bölüm"], "eklenen bölüm öbür sayıma da seçilir");
    assert.deepEqual(liste({ ...ilk, secilen: [6] }), ["3. bölüm #6", "+ 4. bölüm"]);
  });
  test("listede arşivdeki bölüm yalnız seçiliyse ya da hazır geldiyse durur; verilmiş numara, adı değişse de yeniden önerilmez", () => {
    const e = { ...EKRAN, sayimlar: [{ id: 4, isaretli: true, ad: "Vitrin" }, { id: 5, isaretli: true, ad: "2. bölüm" }], adlar: [{ id: 7, ad: "Kasa yanı", eskiNumaralar: [1] }, { id: 8, ad: "Vitrin", arsiv: true }, { id: 9, ad: "3. bölüm", arsiv: true }, { id: 10, ad: "Raf 10" }, { id: 11, ad: "Raf 2" }] };
    assert.deepEqual(liste(ilkSecim(e, "tr"), e), ["2. bölüm #5", "7 Kasa yanı", "11 Raf 2", "10 Raf 10", "8 Vitrin #4", "+ 4. bölüm"]);
    assert.deepEqual(liste(sec(ilkSecim(e, "tr"), 4, 7), e), ["2. bölüm #5", "7 Kasa yanı #4", "11 Raf 2", "10 Raf 10", "8 Vitrin", "+ 4. bölüm"]);
    const en = { ...EKRAN, sayimlar: [{ id: 4, isaretli: true, ad: "Section 1" }, { id: 5, isaretli: true, ad: "Section 2" }] };
    assert.deepEqual(liste(ilkSecim(en, "en"), en, "en"), ["Section 1 #4", "Section 2 #5", "+ Section 3"]);
  });
  test("elle seçilen bölüm üçüncü bir sayımın yanıtıyla da geri dönmez: kapalı satırın saklı bölümü kimseyi bağlamaz", () => {
    const uc: EkranSecimi = { ...ilk, secilen: [4, 5, 6] };
    const ayni = (s: EkranSecimi, eski: number, yeni: number) => yanitla(s, { soru: "ayni", eski, yeni, yanit: "ayni" });
    // 4 ile 6 aynı yer: 4 kapalı, listede "1. bölüm" boşta görünür
    const a = bolumSec(ayni(uc, 4, 6), 5, "1. bölüm");
    assert.deepEqual(liste(a), ["1. bölüm #5", "2. bölüm", "3. bölüm #4,6", "+ 4. bölüm"]);
    assert.deepEqual([ayniYer(a, 5, []), ayniYer(a, 4, [])], [null, { sayimlar: [4, 6], gecerli: 6, kilitli: false }]);
    // Üç çift de aynı yer; 6 5'in bölümünü alır, sonra 5 ayrılır
    const b = bolumSec(bolumSec(ayni(ayni(ayni(uc, 4, 5), 4, 6), 5, 6), 6, "2. bölüm"), 5, "4. bölüm");
    assert.deepEqual(liste(b), ["1. bölüm", "2. bölüm #4,6", "3. bölüm", "4. bölüm #5", "+ 5. bölüm"]);
  });
  test("rastgele seçim ve yanıtlarda: seçilen bölüm hep satırda yazandır, ilgisiz sayımın bölümü değişmez, sunucunun hesabı ekrandakidir", () => {
    let t = 7;
    const r = (n: number) => (t = (t * 48271) % 2147483647) % n;
    const sayimlar = [1, 2, 3, 4, 5].map((id) => ({ id, isaretli: true, ad: `${id}. bölüm` }));
    const e = { sayimlar, adlar: [{ id: 20, ad: "Vitrin" }, { id: 21, ad: "Kasa yanı" }], baslangic: EKRAN.baslangic };
    const satirda = (s: EkranSecimi, id: number) => bolumSecenekleri(s, e, "tr").bolumler.find((x) => x.sayimlar.includes(id))!;
    for (let tur = 0; tur < 400; tur++) {
      let s = ilkSecim(e, "tr");
      for (let i = 0; i < 12; i++) {
        const [x, y] = [1 + r(5), 1 + r(5)];
        if (r(3) === 0 && x !== y) s = yanitla(s, { soru: "ayni", eski: Math.min(x, y), yeni: Math.max(x, y), yanit: r(3) ? "ayni" : "ayri" });
        else if (r(4) === 0) s = { ...s, secilen: s.secilen.includes(x) ? s.secilen.filter((z) => z !== x) : [...s.secilen, x] };
        else if (s.secilen.includes(x) && !ayniYer(s, x, [])?.kilitli) {
          const { bolumler, yeni } = bolumSecenekleri(s, e, "tr");
          const b = r(4) === 0 ? { id: -99, ad: yeni, sayimlar: [] } : bolumler[r(bolumler.length)];
          const once = s;
          s = bolumSec(s, x, b.id > 0 ? b.id : b.ad);
          assert.equal(satirda(s, x).ad, b.ad, JSON.stringify([once, x, b]));
          const ilgili = new Set([...(ayniYer(once, x, [])?.sayimlar ?? [x]), ...b.sayimlar]);
          for (const z of s.secilen) if (!ilgili.has(z)) assert.equal(satirda(s, z).ad, satirda(once, z).ad, JSON.stringify([once, x, b, z]));
        }
        const g = ekranGirdisi(s);
        const c = adlariCoz(g.secilen, e.adlar);
        const sunucu = ayniYerleriBirlestir(c.bolumler, s.ayni.filter((z) => s.secilen.includes(z[0])).map(([eski, yeni]) => ({ eski, yeni, ortak: 9 })), s.ayni);
        const adOf = new Map([...e.adlar, ...c.yeni].map((z) => [z.id, z.ad]));
        for (const z of s.secilen) assert.equal(adOf.get(sunucu.get(z)!), satirda(s, z).ad);
      }
    }
  });
  test("sayfa yenilenince: yeni bölümün numarası bu arada başka yer için açıldıysa sıradakini alır, o yerin adediyle karışmaz", () => {
    const e = { ...EKRAN, sayimlar: [...EKRAN.sayimlar, { id: 9, isaretli: false, ad: "" }], adlar: [{ id: 30, ad: "4. bölüm" }] };
    assert.deepEqual(bolumleriTazele(sec(ilk, 5, "4. bölüm"), e, "tr").bolumler, { 4: "1. bölüm", 5: "5. bölüm", 6: "3. bölüm" });
    assert.deepEqual(bolumleriTazele(sec(sec(ilk, 5, "4. bölüm"), 4, "4. bölüm"), e, "tr").bolumler, { 4: "5. bölüm", 5: "5. bölüm", 6: "3. bölüm" }, "aynı yer denen iki sayım birlikte kalır");
    const adiDegisen = { ...e, adlar: [{ id: 30, ad: "Vitrin", eskiNumaralar: [4] }, { id: 31, ad: "5. bölüm" }] };
    assert.deepEqual(bolumleriTazele(sec(sec(ilk, 5, "4. bölüm"), 4, "5. bölüm"), adiDegisen, "tr").bolumler, { 4: "6. bölüm", 5: "7. bölüm", 6: "3. bölüm" }, "iki ayrı yer ayrı kalır");
    const toplanan = { ...e, sayimlar: [{ id: 5, isaretli: true, ad: "4. bölüm" }, { id: 4, isaretli: true, ad: "1. bölüm" }] };
    assert.deepEqual(bolumleriTazele(sec(ilk, 5, "4. bölüm"), toplanan, "tr").bolumler, { 4: "1. bölüm", 5: 30, 6: "3. bölüm" }, "aynı sayımlar başka ekrandan toplandıysa kendi bölümüdür");
    const caprazAdlar = [{ id: 30, ad: "1. bölüm" }, { id: 31, ad: "2. bölüm" }];
    const capraz = { ...EKRAN, sayimlar: [{ id: 5, isaretli: true, ad: "1. bölüm" }, { id: 4, isaretli: true, ad: "2. bölüm" }], adlar: caprazAdlar };
    assert.deepEqual(bolumleriTazele({ ...ilk, bolumler: { 4: "1. bölüm", 5: "2. bölüm" } }, capraz, "tr").bolumler, { 4: 31, 5: 30 }, "öbür ekran bölümleri çapraz verdiyse onunkiler: ikinci takım açılmaz");
  });
  test("sayfa yenilenince: bu arada kaydedilen bölüm kimliğini alır, adı değişen odur; yeni gelen sayım kimsenin bölümünü almaz", () => {
    const s = sec(sec(ilk, 5, "4. bölüm"), 6, 9);
    const e = { sayimlar: [...EKRAN.sayimlar, { id: 7, isaretli: true, ad: "4. bölüm" }, { id: 8, isaretli: false, ad: "" }], adlar: [{ id: 3, ad: "Kasa yanı", eskiNumaralar: [1] }, { id: 9, ad: "Giriş" }] };
    assert.deepEqual(bolumleriTazele(s, e, "tr").bolumler, { 4: 3, 5: "4. bölüm", 6: 9, 7: "5. bölüm" });
    assert.deepEqual(bolumleriTazele(s, e, "tr").secilen, s.secilen);
  });
});
