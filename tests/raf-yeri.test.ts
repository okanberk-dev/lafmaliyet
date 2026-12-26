// Ürünün son bilinen yeri, saf kural (src/lib/perakende/raf-yeri.ts; docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer): rafın
// anahtarı ve yazımı, yer başına en son sayım, karttaki yerler ve kasaya giden metin. Veritabanındaki hali
// tests/raf-yeri-db.test.ts'te.

import assert from "node:assert/strict";
import { test } from "node:test";

import { KASA_RAF_EN_COK, kartRaflari, kartYerleri, kasaRafMetni, rafAnahtari, rafTarihi, rafYeriSec, type RafKaydi, type RafYeri } from "../src/lib/perakende/raf-yeri";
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

test("metinler iki dilde", () => {
  const [tr, en] = [urunMetinleri("tr"), urunMetinleri("en")];
  assert.deepEqual([tr.sonYer, tr.sonBilgi("24 Ara"), tr.denemeStogu], ["Son bilinen yeri", "son bilgi: 24 Ara", "Deneme stoğu"]);
  assert.deepEqual([en.sonYer, en.sonBilgi("24 Dec"), en.denemeStogu], ["Last known location", "last noted: 24 Dec", "Training stock"]);
  assert.equal(sayimMetinleri("tr").bolumIpucu, "Sayım onaylanıp kasada uygulanınca ürünün yeri olarak görünür. Başka rafa geçince değiştirin");
  assert.equal(sayimMetinleri("en").bolumIpucu, "Shown as the product's location once the count is approved and applied. Change it when you move to another shelf");
});
