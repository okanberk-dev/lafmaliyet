// Mağaza'nın bölümlerinin saf kuralları (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri, Bölüm adları): miktarın bölümlerin son
// sayımıyla dağılımı, sayım açarken bölümlerin sırası, sayarken yazılmış ama sunucuya ulaşmamış adlar ve metinler. Veritabanındaki
// eşleri tests/magaza-bolum-sayimi-db.test.ts, tests/yer-bolumleri-db.test.ts.

import assert from "node:assert/strict";
import { test } from "node:test";

import { bolumAdiMetinleri } from "../src/lib/perakende/bolum-adi-metin";
import { bolumSayimiMetinleri } from "../src/lib/perakende/bolum-sayimi-metin";
import { bolumSayimiMetni } from "../src/lib/perakende/magaza-bolum-sayimi-metin";
import { magazaBolumBakiyesi, magazaDagilimi } from "../src/lib/perakende/magaza-bolumleri";
import { magazaBolumleriMetinleri } from "../src/lib/perakende/magaza-bolumleri-metin";
import { bolumlerYolu, bolumSayimiYolu, depoEkraniMi, MAGAZA_BOLUMLER_YOLU } from "../src/lib/perakende/magaza-ekranlari";
import { sayilacakSira, yerAnahtari } from "../src/lib/perakende/sayim-acma";
import { olayBolumuOf, yeniAdKat, yeniAdlariCoz, yeniAdlariOku, yeniAdliMi } from "../src/lib/perakende/yeni-bolumler";

const B = [
  { id: 1, ad: "Koridor 1", arsiv: false },
  { id: 2, ad: "Koridor 2", arsiv: false },
  { id: 3, ad: "Vitrin", arsiv: true },
];
const stok = (...l: [number, number][]) => new Map(l);

test("dağılım: sayımdan sonra çıkan tek bölümdeyse oradandır, birden çok bölümde nereden olduğu bilinmez", () => {
  assert.deepEqual(magazaDagilimi(3, B, stok([1, 5])), { bolumler: [{ id: 1, ad: "Koridor 1", miktar: 3, sayimda: 5 }], acik: 0 });
  assert.deepEqual(magazaDagilimi(6, B, stok([1, 5], [2, 4])), {
    bolumler: [
      { id: 1, ad: "Koridor 1", miktar: 5 },
      { id: 2, ad: "Koridor 2", miktar: 4 },
    ],
    acik: -3,
  });
  assert.deepEqual(magazaDagilimi(12, B, stok([1, 5], [2, 4]))?.acik, 3, "artan: henüz bir bölümde sayılmayan");
  assert.deepEqual(magazaDagilimi(-2, B, stok([1, 5])), { bolumler: [{ id: 1, ad: "Koridor 1", miktar: 0, sayimda: 5 }], acik: -2 }, "bölüm sıfırın altına inmez");
  assert.deepEqual(magazaDagilimi(7, B, undefined), { bolumler: [], acik: 7 });
  assert.equal(
    magazaDagilimi(
      7,
      B.filter((b) => b.arsiv),
      stok([3, 2]),
    ),
    null,
    "etkin bölüm yok: ekran yalnız toplamı yazar",
  );
});

test("bölüm süzgeci dağılımla aynı adedi verir; bölümü bilinmeyen çıkış hiçbir süzgece eksi yazılmaz", () => {
  const S = new Map([
    [10, stok([1, 5])],
    [11, stok([1, 5], [2, 4])],
  ]);
  const d = (u: number, n: number) => magazaDagilimi(n, B, S.get(u));
  const bakiye: [number, number][] = [
    [10, 3],
    [11, 6],
    [12, 8],
    [13, 0],
  ];
  assert.deepEqual(magazaBolumBakiyesi(bakiye, 1, d), [
    [10, 3],
    [11, 5],
  ]);
  assert.deepEqual(magazaBolumBakiyesi(bakiye, 2, d), [[11, 4]]);
  assert.deepEqual(magazaBolumBakiyesi(bakiye, null, d), [[12, 8]]);
});

test("sayım açarken sıra: son kullanılanlar, hiç sayılmayanlar, en uzun süredir sayılmayan; arşivdeki listede yok", () => {
  const b = (id: number, an: number | null, arsiv?: true) => ({ id, ad: `R${id}`, an, gun: an === null ? null : "24 Ara", ...(arsiv ? { arsiv } : {}) });
  const l = [b(1, 300), b(2, null), b(3, 100), b(4, 200), b(5, null), b(6, 50, true), b(7, 400)];
  assert.deepEqual(
    sayilacakSira(l, [7, 6]).map((x) => x.id),
    [7, 2, 5, 3, 4, 1],
  );
  assert.deepEqual(
    sayilacakSira(l, []).map((x) => x.id),
    [2, 5, 3, 4, 1, 7],
  );
  assert.deepEqual([yerAnahtari(null), yerAnahtari(4)], ["magaza", "4"]);
});

test("yazılıp sunucuya ulaşmamış adlar: geçici kimlik eksi, aynı ad bir kez, bozuk kayıt boş; numarası gelen ad çözülür", () => {
  const a = yeniAdKat([], "Koridor 5");
  const b = yeniAdKat(a.liste, "Vitrin");
  const c = yeniAdKat(b.liste, " KORİDOR  5");
  assert.deepEqual([a.id, b.id, c.id], [-1, -2, -1]);
  assert.equal(c.liste, b.liste);
  assert.deepEqual(yeniAdlariOku(JSON.stringify(b.liste)), b.liste, "telefonda saklanıp okunur");
  for (const ham of [null, "{", "{}", '[{"id":3,"ad":"x"},{"id":-1,"ad":" "},{"id":-2,"ad":5},null]']) assert.deepEqual(yeniAdlariOku(ham), [], String(ham));

  const coz = yeniAdlariCoz(b.liste, [
    { id: 41, ad: "koridor 5" },
    { id: 42, ad: "Raf" },
  ]);
  assert.deepEqual([coz.kalan, [...coz.numaralar]], [[{ id: -2, ad: "Vitrin" }], [[-1, 41]]]);
  assert.equal(yeniAdlariCoz(b.liste, []).kalan, b.liste, "değişmeyen liste aynı kalır");
  // "4. bölüm" diye sorulan bölümün adı bu arada değişti: sunucunun yanıtındaki bölüm, ekrana gelince
  const yanit = new Map([["Vitrin", 43]]);
  assert.deepEqual([...yeniAdlariCoz(b.liste, [{ id: 43, ad: "Kapı yanı" }], yanit).numaralar], [[-2, 43]]);
  assert.equal(yeniAdlariCoz(b.liste, [{ id: 42, ad: "Raf" }], yanit).numaralar.size, 0, "bölüm daha ekranda yoksa bekler");

  // Sayıma katılan kayıtlı bölüm adıyla değil kimliğiyle bulunur
  const k = yeniAdKat(b.liste, "Raf 3", 42);
  assert.deepEqual([k.id, yeniAdKat(k.liste, "Raf üç", 42).id, k.liste.at(-1)], [-3, -3, { id: -3, ad: "Raf 3", kayitli: 42 }]);
  assert.deepEqual(yeniAdlariOku(JSON.stringify(k.liste)), k.liste);
  assert.deepEqual([...yeniAdlariCoz(k.liste, [{ id: 42, ad: "Dip raf" }, { id: 50, ad: "Raf 3" }]).numaralar], [[-3, 42]]);
});

test("satırdan artırma: yeni ad numarası gelince numarayla, gelmeden adıyla gider; eski raf notu bölüm adı yapılmaz", () => {
  const yeni = { bolum: "Koridor 5", bolumId: null, yeniAd: true } as const;
  assert.deepEqual(olayBolumuOf(yeni, null, null), { bolum: "Koridor 5", bolumId: null });
  assert.deepEqual(olayBolumuOf(yeni, { id: -1, ad: "Koridor 5" }, null), { bolum: "Koridor 5", bolumId: null }, "geçici kimlik gitmez");
  assert.deepEqual(olayBolumuOf(yeni, { id: 41, ad: "Koridor 5" }, null), { bolum: "Koridor 5", bolumId: 41 });
  assert.deepEqual(olayBolumuOf({ bolum: "Koridor 1", bolumId: 7 }, null, null), { bolum: "Koridor 1", bolumId: 7 });
  assert.deepEqual(olayBolumuOf({ bolum: "R-12" }, null, null), { bolum: "R-12" });
  assert.deepEqual(olayBolumuOf({ bolum: "R-12", bolumId: null }, null, null), { bolum: "R-12" }, "numarasız gönderilseydi bölüm adı sanılırdı");
  assert.deepEqual(olayBolumuOf({ bolum: "R-12", bolumId: null }, null, 7), { bolum: null, bolumId: null }, "tek bölümlü sayımda varsayılana gitmez");
  assert.deepEqual([yeniAdliMi({ bolum: "x", bolumId: null }), yeniAdliMi({ bolum: null, bolumId: null }), yeniAdliMi({ bolum: "x" }), yeniAdliMi({ bolum: "x", bolumId: 3 })], [true, false, false, false]);
});

test("adresler: Mağaza'nın bölümü seçili sayım formu; Mağaza'nın bölümler sayfası depo ekranı değil", () => {
  assert.equal(bolumSayimiYolu(null, 12), "/panel/magaza/sayim/yeni?depo=magaza&bolum=12");
  assert.equal(bolumSayimiYolu(4, 12), "/panel/magaza/sayim/yeni?depo=4&bolum=12");
  assert.deepEqual([bolumlerYolu(null), bolumlerYolu(4), bolumlerYolu(null, 7), bolumlerYolu(4, "yok")], [MAGAZA_BOLUMLER_YOLU, "/panel/magaza/bolumler?yer=4", "/panel/magaza/bolumler?bolum=7", "/panel/magaza/bolumler?yer=4&bolum=yok"]);
  assert.equal(depoEkraniMi(MAGAZA_BOLUMLER_YOLU), false, "iç depoları kapalı mağazada da açılır");
});

/** Metin ağacı: yol → cümle (işlevler 3, 2, 2… ile) */
function cumleler(v: unknown, yol = ""): [string, string][] {
  if (typeof v === "string") return [[yol, v]];
  if (typeof v === "function") return [[yol, String((v as (...a: unknown[]) => unknown)(...Array.from({ length: Math.max(1, v.length) }, (_, i) => (i ? 2 : 3))))]];
  return v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => cumleler(x, `${yol}.${k}`)) : [];
}

test("Mağaza'nın bölüm sayımı metinleri: “Bölümsüz” ve “depo” denmez, deponunkiler değişmez; iki dilde sonda nokta yok", () => {
  assert.equal(bolumSayimiMetni("tr", false), bolumSayimiMetinleri("tr"));
  for (const dil of ["tr", "en"] as const) {
    const magaza = cumleler(bolumSayimiMetni(dil, true));
    assert.deepEqual(
      magaza.map(([y]) => y),
      cumleler(bolumSayimiMetinleri(dil)).map(([y]) => y),
    );
    // Taşıma ve sayım açma formunun iç depo satırı Mağaza'da çizilmez
    const kalan = magaza.filter(([yol, x]) => /bölümsüz|depo|stockroom|no section/i.test(x) && !/^\.ac\.(transfer|tamNotu)|tasima/i.test(yol));
    assert.deepEqual(kalan, []);
    for (const [yol, x] of [...magaza, ...cumleler(magazaBolumleriMetinleri(dil)), ...cumleler(bolumAdiMetinleri(dil))]) {
      assert.doesNotMatch(x, /\.$|undefined|NaN/, `${yol}: ${x}`);
      if (dil === "en") assert.doesNotMatch(x, /[çğışöüÇĞİŞÖÜ]/, x);
    }
  }
});
