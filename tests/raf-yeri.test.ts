// Ürünün son bilinen yeri, saf kural (src/lib/perakende/raf-yeri.ts; docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer): rafın
// anahtarı ve yazımı, yer başına en son sayım, karttaki yerler ve kasaya giden metin. Veritabanındaki hali
// tests/raf-yeri-db.test.ts'te.

import assert from "node:assert/strict";
import { test } from "node:test";

import { rafDugmeleri, rafDugmesiEkle, rafKutusuAcilisi } from "../src/lib/perakende/raf-notu";
import {
  KASA_RAF_EN_COK,
  kartRaflari,
  kartYerleri,
  kasaRafMetni,
  RAF_EN_COK,
  RAF_KAYNAKLARI,
  rafAnahtari,
  rafDurumlari,
  raflarAyni,
  raflariSinirla,
  rafTarihi,
  rafYeriSec,
  sayimdaTasimaSozu,
  tasinanSoz,
  type RafKaydi,
  type RafSozu,
  type RafYeri,
} from "../src/lib/perakende/raf-yeri";
import type { StokGorunumu } from "../src/lib/perakende/urun-ekrani";
import { urunMetinleri } from "../src/lib/perakende/urun-metin";
import { sayimMetinleri } from "../src/lib/perakende/sayim-metin";

const GUN = 86_400_000;
const T0 = Date.UTC(2026, 11, 20, 9);
/** Mağaza'da bir raf notu; `gun` sayımın gününden kaç gün sonra okutulduğu */
const kayit = (raf: string | null, o: Partial<RafKaydi> = {}): RafKaydi => ({ urunId: 1, depoId: null, depoAdi: null, belgeId: 10, raf, arsiv: false, an: T0, ...o });
const sec = (l: RafKaydi[], dil = "tr") => rafYeriSec(l, dil).get(1) ?? [];
const raflar = (l: RafKaydi[], dil?: string) => sec(l, dil).map((y) => y.raflar);

test("anahtar: büyük-küçük harf, boşluk, Türkçe I ve harfle sayı arasındaki ayraç ayırmaz; başka raf ayrı kalır", () => {
  for (const x of ["R1", " r1", "R 1", "R-1", "r.1", "R - 1", "R–1"]) assert.equal(rafAnahtari(x), rafAnahtari("R1"), x);
  assert.equal(rafAnahtari("İç raf"), rafAnahtari("iç raf"));
  assert.equal(rafAnahtari("IÇ RAF"), rafAnahtari("iç raf"));
  assert.equal(rafAnahtari("Raf 1"), rafAnahtari("Raf1"));
  assert.equal(rafAnahtari("3 A"), rafAnahtari("3A"));
  const ayri = ["R1", "Raf 1", "R11", "R1-1", "R1-2", "R 12", "Üst raf", "Üstraf", "A-B 1", "AB 1"].map(rafAnahtari);
  assert.equal(new Set(ayri).size, ayri.length, "iki ayrı raf tek sayılmaz");
  for (const x of [null, undefined, "", "   ", "\t"]) assert.equal(rafAnahtari(x), null);
});

test("bir sayımda iki raf: ikisi de yazılır; aynı rafın yazımları birleşir, en son yazılan görünür; R2, R10'dan önce", () => {
  assert.deepEqual(raflar([kayit("R4"), kayit("R1")]), [["R1", "R4"]]);
  assert.deepEqual(raflar([kayit("R1", { an: T0 }), kayit(" r1", { an: T0 + 1 }), kayit("R 1", { an: T0 + 3 }), kayit("R-1", { an: T0 + 2 })]), [["R 1"]]);
  assert.deepEqual(raflar([kayit("İç raf", { an: T0 + 5 }), kayit("iç raf")]), [["İç raf"]]);
  assert.deepEqual(raflar([kayit("Raf 1"), kayit("R1")]), [["R1", "Raf 1"]]);
  assert.deepEqual(raflar([kayit("R10"), kayit("R2"), kayit("R1")]), [["R1", "R2", "R10"]]);
  // Sıra girdinin sırasına bağlı değil (menünün özeti her okumada aynı kalsın)
  const l = [kayit("r1"), kayit("R1"), kayit("Raf 02"), kayit("Raf 2"), kayit("B")];
  assert.deepEqual(raflar(l), raflar([...l].reverse()));
});

test("kartta yer başına en çok üç raf, gerisi sayısıyla", () => {
  assert.deepEqual(kartRaflari(["R1", "R2", "R3"]), { gorunen: ["R1", "R2", "R3"], fazla: 0 });
  assert.deepEqual(kartRaflari(["R1", "R2", "R3", "R4"]), { gorunen: ["R1", "R2", "R3"], fazla: 1 });
});

test("en son sayım yalnız kendi yerini değiştirir; Mağaza'nın notunda yer adı yok; tarih sayımın son notlu okutması", () => {
  const arka = { depoId: 7, depoAdi: "Arka depo" };
  const eski = [kayit("R1", { belgeId: 10 }), kayit("R4", { ...arka, belgeId: 11 }), kayit("R5", { ...arka, belgeId: 11, an: T0 + 60_000 })];
  const yeni = [kayit("Raf 3", { belgeId: 12, an: T0 + 3 * GUN })];
  assert.deepEqual(sec([...eski, ...yeni]), [
    { depoId: null, depoAdi: null, raflar: ["Raf 3"], an: new Date(T0 + 3 * GUN).toISOString() },
    { depoId: 7, depoAdi: "Arka depo", raflar: ["R4", "R5"], an: new Date(T0 + 60_000).toISOString() },
  ] satisfies RafYeri[]);
  // Notsuz sayımın kaydı yoktur: eski not eski tarihiyle kalır. Aynı anda biten iki sayımda kimliği büyük olan
  assert.deepEqual(raflar(eski), [["R1"], ["R4", "R5"]]);
  assert.deepEqual(raflar([kayit("R1", { belgeId: 10 }), kayit("R2", { belgeId: 9 })]), [["R1"]]);
  // Depolar ada göre, Mağaza her zaman önce
  assert.deepEqual(sec([kayit("x", { depoId: 3, depoAdi: "Üst kat" }), kayit("y", arka), kayit("z")]).map((y) => y.depoAdi), [null, "Arka depo", "Üst kat"]);
});

test("sonradan yazılan söz: en yeni tarih geçer, aynı anda kayıt sayımı geçer, sonra kimliği büyük olan; boş söz yeri gizler", () => {
  const soz = (raflar: string[], o: Partial<RafSozu> = {}): RafSozu => ({ id: 1, urunId: 1, depoId: null, depoAdi: null, kaynak: "elle", belgeId: null, raflar, an: T0, ...o });
  const son = (l: RafKaydi[], s: RafSozu[]) => (rafYeriSec(l, "tr", s).get(1) ?? []).map((y) => `${y.depoAdi ?? ""}:${y.raflar.join(",")}`);
  assert.deepEqual(son([kayit("R1")], [soz(["R2"], { an: T0 + 1 })]), [":R2"]);
  assert.deepEqual(son([kayit("R1", { an: T0 + 2 })], [soz(["R2"], { an: T0 + 1 })]), [":R1"], "sonra uygulanan daha yeni sayım");
  assert.deepEqual(son([kayit("R1", { belgeId: 99 })], [soz(["R2"], { id: 1 })]), [":R2"], "aynı anda kayıt geçer");
  assert.deepEqual(son([], [soz(["R3"], { id: 8 }), soz(["R2"], { id: 9 }), soz(["R4"], { id: 7 })]), [":R2"]);
  assert.deepEqual(son([kayit("R1")], [soz([], { an: T0 + 1 })]), [], "boş söz: yer yazılmaz, eski not dönmez");
  // Yerler birbirine dokunmaz; bir sözdeki yazım farkları birleşir, rafların sırası ada göre
  const arka = { depoId: 7, depoAdi: "Arka depo" };
  assert.deepEqual(son([kayit("R1"), kayit("R4", { ...arka, belgeId: 11 })], [soz(["R10", "r2", "R2"], { ...arka, an: T0 + 1 })]), [":R1", "Arka depo:R2,R10"]);
  // Boş söz durumlarda görünür (taşınmış not), son bilinen yerlerde yoktur
  assert.deepEqual(rafDurumlari([kayit("R1")], [soz([], { kaynak: "transfer", belgeId: 5, an: T0 })], "tr").get(1), [{ depoId: null, depoAdi: null, kaynak: "transfer", belgeId: 5, raflar: [], an: T0 }]);
});

test("rastgele sözler: her yerde (an, kayıt mı, kimlik) sırasının sonuncusu; girdinin sırası sonucu değiştirmez", () => {
  let tohum = 7;
  const r = (n: number) => (tohum = (tohum * 48_271) % 2_147_483_647) % n;
  for (let tur = 0; tur < 300; tur++) {
    const kayitlar: RafKaydi[] = [];
    const sozler: RafSozu[] = [];
    /** Sade model: yer → [an, kayıt mı, kimlik, raflar] */
    const model = new Map<number, [number, number, number, string[]]>();
    const ekle = (yer: number, x: [number, number, number, string[]]) => {
      const m = model.get(yer);
      if (!m || x[0] > m[0] || (x[0] === m[0] && (x[1] > m[1] || (x[1] === m[1] && x[2] > m[2])))) model.set(yer, x);
    };
    const yerAdi = (yer: number) => ({ depoId: yer || null, depoAdi: yer ? `Depo ${yer}` : null });
    for (let i = 1; i <= 1 + r(6); i++) {
      const yer = r(3);
      const an = T0 + r(4);
      const l = [...new Set(["R1", "R2", "R3"].slice(r(3)))];
      if (r(2)) {
        kayitlar.push(...l.map((raf, j) => kayit(raf, { ...yerAdi(yer), belgeId: i, an: an - j })));
        ekle(yer, [an, 0, i, l]);
      } else {
        const raflar = r(3) ? l : [];
        sozler.push({ id: i, urunId: 1, ...yerAdi(yer), kaynak: RAF_KAYNAKLARI[r(4)], belgeId: null, raflar, an });
        ekle(yer, [an, 1, i, raflar]);
      }
    }
    const beklenen = [...model].filter(([, m]) => m[3].length).sort((a, b) => a[0] - b[0]).map(([yer, m]) => [yer || null, m[3], new Date(m[0]).toISOString()]);
    const cikan = (a: RafKaydi[], b: RafSozu[]) => (rafYeriSec(a, "tr", b).get(1) ?? []).map((y) => [y.depoId, y.raflar, y.an]);
    assert.deepEqual(cikan(kayitlar, sozler), beklenen, `tur ${tur}`);
    assert.deepEqual(cikan([...kayitlar].reverse(), [...sozler].reverse()), beklenen, `tur ${tur}, ters sıra`);
  }
});

test("taşınan not: raflar eklenir, tarih ikisinin yenisi; hedefte sonra söylenen söz kalır; en yeni on raf durur", () => {
  const s = (an: number, ...l: string[]) => ({ an, raflar: l.map((ad) => ({ ad, an })) });
  assert.deepEqual(tasinanSoz(s(5, "R1"), undefined, false), { raflar: ["R1"], dusen: 0, an: 5 });
  assert.deepEqual(tasinanSoz(s(9, "R5"), s(5, "R1"), false), { raflar: ["R5", "R1"], dusen: 0, an: 9 });
  assert.deepEqual(tasinanSoz(s(5, "R1"), s(9, "R5"), false), { raflar: ["R5", "R1"], dusen: 0, an: 9 }, "sıra değişse de aynı raflar");
  assert.deepEqual(tasinanSoz(s(5, "R1"), s(3), false), { raflar: ["R1"], dusen: 0, an: 5 }, "hedefin yeri bilinmiyordu");
  assert.equal(tasinanSoz(s(5, "R1"), s(9, "R7"), true), null, "transferden sonra söylenen söz kalır");
  assert.equal(tasinanSoz(s(5, "R 1"), s(9, "R1"), false), null, "aynı raf zaten yazılı");
  const on = Array.from({ length: 11 }, (_, i) => ({ ad: `R${i + 1}`, an: i }));
  assert.deepEqual(raflariSinirla(on), { raflar: ["R11", "R10", "R9", "R8", "R7", "R6", "R5", "R4", "R3", "R2"], dusen: 1 });
  assert.equal(RAF_EN_COK, 10);
  const t = tasinanSoz({ an: 20, raflar: [{ ad: "Y1", an: 20 }, { ad: "Y2", an: 1 }] }, { an: 10, raflar: on }, false)!;
  assert.deepEqual([t.raflar.length, t.dusen, t.raflar.includes("Y1"), t.raflar.includes("R1"), t.an], [10, 3, true, false, 20]);
  assert.ok(raflarAyni(["a", "b"], ["b", "a"]) && !raflarAyni(["a"], ["A"]) && !raflarAyni(["a", "b"], ["a"]) && raflarAyni([], []), "sıra önemsiz, yazım önemli");
});

test("arşivdeki bölüm yazılmaz ve daha eski not onun yerine geri gelmez", () => {
  const depo = { depoId: 7, depoAdi: "Arka depo" };
  const l = [kayit("R1", { ...depo, belgeId: 10 }), kayit("Raf A", { ...depo, belgeId: 12, an: T0 + GUN, arsiv: true })];
  assert.deepEqual(sec(l), []);
  assert.equal(rafYeriSec(l, "tr").has(1), false, "yeri kalmayan ürün hiç yok");
  assert.deepEqual(raflar([...l, kayit("Raf B", { ...depo, belgeId: 12, an: T0 + GUN })]), [["Raf B"]]);
});

test("kart: deponun adlı bölümü zaten yazıyorsa o deponun yeri yazılmaz; Bölümsüz, deneme ve gizli stok yeri kaldırmaz", () => {
  const yerler: RafYeri[] = [
    { depoId: null, depoAdi: null, raflar: ["Raf 3"], an: new Date(T0).toISOString() },
    { depoId: 7, depoAdi: "Arka depo", raflar: ["R1"], an: new Date(T0).toISOString() },
  ];
  const adet = (bolumler?: { id: number | null; ad: string; arsiv: boolean; miktar: number }[]): StokGorunumu => ({ durum: "adet", miktar: 9, an: "", dagilim: { magaza: 1, depolar: [{ id: 7, ad: "Arka depo", miktar: 8, ...(bolumler ? { bolumler } : {}) }] } });
  const adli = { id: 4, ad: "Raf A", arsiv: false, miktar: 5 };
  const bolumsuz = { id: null, ad: "", arsiv: false, miktar: 3 };
  assert.deepEqual(kartYerleri(yerler, adet([adli, bolumsuz])), [yerler[0]]);
  assert.deepEqual(kartYerleri(yerler, adet([bolumsuz])), yerler);
  assert.deepEqual(kartYerleri(yerler, adet()), yerler);
  for (const durum of ["gizli", "bildirilmedi", "kapali"] as const) assert.deepEqual(kartYerleri(yerler, { durum }), yerler, durum);
  assert.deepEqual(kartYerleri(undefined, adet()), []);
});

test("kasanın metni: yer adı yalnız depoda; en çok 120 karakter, her zaman en az bir raf", () => {
  const yer = (depoAdi: string | null, ...r: string[]): RafYeri => ({ depoId: depoAdi === null ? null : 7, depoAdi, raflar: r, an: "" });
  const uzun = (h: string, n: number) => h.repeat(n);
  assert.equal(kasaRafMetni([]), null);
  assert.equal(kasaRafMetni([yer(null)]), null);
  assert.equal(kasaRafMetni([yer(null, "Raf 3"), yer("Arka depo", "R1", "R4")]), "Raf 3 · Arka depo: R1, R4");
  assert.equal(KASA_RAF_EN_COK, 120);

  const [a, b, c] = ["A", "B", "C"].map((h) => uzun(h, 40));
  // 40 harflik üç raf: 124 harf, sondaki düşer
  assert.equal(kasaRafMetni([yer(null, a, b, c)]), `${a}, ${b} …`);
  // 60 harflik depo adı ve üç raf: yalnız ilk raf sığar
  const depo = uzun("D", 60);
  assert.equal(kasaRafMetni([yer(depo, a, b, c)]), `${depo}: ${a} …`);
  // İki yer: önce son yerin rafları, sonra o yer düşer
  assert.equal(kasaRafMetni([yer(null, a), yer("Depo", b, c)]), `${a} · Depo: ${b} …`);
  assert.equal(kasaRafMetni([yer(null, a, b), yer("Depo", c)]), `${a}, ${b} …`);
  // Depo adı ve tek raf sığmıyorsa ad kısalır, raf tam kalır
  const dar = kasaRafMetni([yer(uzun("D", 100), a)])!;
  assert.equal(dar.length, 120);
  assert.ok(dar.endsWith(`…: ${a}`), dar);

  // Rastgele uzunluklarda sınır ve raf; yarım vekil karakter kalmaz
  for (let i = 0; i < 400; i++) {
    const n = (k: number) => 1 + ((i * 7919 + k * 104_729) % 97);
    const l = [yer(i % 3 ? null : `${uzun("😀", n(1))}${uzun("d", n(2))}`, uzun("r", (n(3) % 40) + 1), uzun("s", (n(4) % 40) + 1)), yer(uzun("e", n(5)), uzun("t", (n(6) % 40) + 1), "u")];
    const m = kasaRafMetni(l)!;
    assert.ok(m.length <= 120, `${i}: ${m.length}`);
    assert.ok(m.includes(l[0].raflar[0]), `${i}: ilk raf yok`);
    assert.ok(m.isWellFormed(), `${i}: yarım karakter`);
  }
});

test("tarih şubenin saatinde gün ve ay; başka yılınkinde yıl da", () => {
  const simdi = new Date("2026-12-26T10:00:00Z");
  assert.equal(rafTarihi("2026-12-24T22:30:00.000Z", "tr-TR", "Europe/Istanbul", simdi), "25 Ara");
  assert.equal(rafTarihi("2025-12-24T10:00:00.000Z", "tr-TR", "Europe/Istanbul", simdi), "24 Ara 2025");
  assert.equal(rafTarihi("bozuk", "tr-TR", "Europe/Istanbul", simdi), "");
});

test("raf notu kutusu: son okutmadan 31 dakika sonra boş açılır, eski raf ayrı gelir; 29 dakikada, okutma anı bilinmezken ve saat geri alınmışken metin durur", () => {
  const simdi = 1_800_000_000_000;
  const ac = (dakika: number | null, metin = " Raf  3 ") => rafKutusuAcilisi({ metin, sonOkutma: dakika === null ? null : simdi - dakika * 60_000, simdi });
  assert.deepEqual(ac(31), { kutu: "", eski: "Raf 3" });
  for (const d of [29, 30, null, -5]) assert.deepEqual(ac(d), { kutu: " Raf  3 ", eski: null }, String(d));
  assert.deepEqual(ac(31, "  "), { kutu: "  ", eski: null });
});

test("raf düğmeleri: en çok dört, aynı raf bir kez; okutulan raf düğmedeyse sıra değişmez, değilse başa gelir", () => {
  assert.deepEqual(rafDugmeleri([null, "R1", " r 1", "", "R2", "R 10", "Raf 4", "R5"]), ["R1", "R2", "R 10", "Raf 4"]);
  assert.deepEqual(rafDugmesiEkle(["R1", "R2"], "r2"), ["R1", "R2"]);
  assert.deepEqual(rafDugmesiEkle(["R1", "R2", "R3", "R4"], "R5"), ["R5", "R1", "R2", "R3"]);
  assert.deepEqual(rafDugmesiEkle([], "R5"), ["R5"]);
});

test("sayım sürerken taşıma: yalnız iki bölümün adı değişir, öbür adlar ve elle yazılan yer durur", () => {
  const soz = (...adlar: string[]) => adlar.map((ad, an) => ({ ad, an }));
  const iki = (kalan: boolean) => [{ ad: "Raf C", dolu: kalan }, { ad: "Raf D", dolu: true }];
  assert.deepEqual(sayimdaTasimaSozu(soz("Raf A", "Raf C"), iki(false)).sort(), ["Raf A", "Raf D"]);
  assert.deepEqual(sayimdaTasimaSozu(soz("Raf A", "raf c", "R7"), iki(true)).sort(), ["R7", "Raf A", "Raf C", "Raf D"]);
  assert.deepEqual(sayimdaTasimaSozu([], iki(false)), ["Raf D"]);
  // Hedef arşive girmişse yazılmaz; sınırda taşımanın iki bölümü kalır
  assert.deepEqual(sayimdaTasimaSozu(soz("Raf C"), [{ ad: "Raf C", dolu: false }]), []);
  const on = sayimdaTasimaSozu(soz(...Array.from({ length: 10 }, (_, i) => `N${i}`)), iki(true));
  assert.deepEqual([on.length, on.includes("Raf C"), on.includes("Raf D")], [10, true, true]);
});

test("metinler iki dilde", () => {
  const [tr, en] = [urunMetinleri("tr"), urunMetinleri("en")];
  assert.deepEqual([tr.sonYer, tr.sonBilgi("24 Ara"), tr.denemeStogu], ["Son bilinen yeri", "son bilgi: 24 Ara", "Deneme stoğu"]);
  assert.deepEqual([en.sonYer, en.sonBilgi("24 Dec"), en.denemeStogu], ["Last known location", "last noted: 24 Dec", "Training stock"]);
  assert.equal(sayimMetinleri("tr").bolumIpucu, "Sayım onaylanıp kasada uygulanınca ürünün yeri olarak görünür. Başka rafa geçince değiştirin");
  assert.equal(sayimMetinleri("en").bolumIpucu, "Shown as the product's location once the count is approved and applied. Change it when you move to another shelf");
});
