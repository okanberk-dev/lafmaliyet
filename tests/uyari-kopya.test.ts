// "Kopyala"nın metni (docs/UYARILAR.md; src/lib/uyari/kopya.ts, baglam.ts, src/lib/pano.ts): altın metin; alanların hiçbirinden ad,
// tutar, telefon, adres, IP ya da anahtar geçmez; kimlik taşıyan her yol gizlenir; panoya iki yoldan da alınamayınca false.
// Çalıştırma: npx tsx --test tests/uyari-kopya.test.ts

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { afterEach, test } from "node:test";

import { panoyaKopyala } from "../src/lib/pano";
import { buUyarininMetni, uyariBaglami } from "../src/lib/uyari/baglam";
import { cihazAdi, ekranYolu, KIMLIKLI_YOLLAR, kopyaMetni, type KopyaAlanlari } from "../src/lib/uyari/kopya";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1";
const AN = new Date("2026-12-28T11:32:10Z");
const TAM: KopyaAlanlari = { kod: "P-101", kayit: "2871234567", ekran: "/panel/kasa", an: AN, surum: "0.188.0", commit: "a1b2c3d", sube: "Merkez", tarayici: IPHONE, rol: "admin" };

const asil = { window: Object.getOwnPropertyDescriptor(globalThis, "window"), navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"), document: Object.getOwnPropertyDescriptor(globalThis, "document") };
const tak = (ad: keyof typeof asil, value: unknown) => Object.defineProperty(globalThis, ad, { value, configurable: true, writable: true });
afterEach(() => {
  for (const [ad, d] of Object.entries(asil)) {
    if (d) Object.defineProperty(globalThis, ad, d);
    else delete (globalThis as Record<string, unknown>)[ad];
  }
});

test("altın metin: dokuz satır, sözleşmedeki sırayla", () => {
  assert.equal(
    kopyaMetni(TAM),
    ["Asil yönetim paneli uyarısı", "P-101 · Panel veritabanına ulaşamıyor: aylık kullanım hakkı doldu", "Kayıt no: 2871234567", "Ekran: /panel/kasa", "Saat: 28.12.2026 14:32", "Sürüm: 0.188.0 (a1b2c3d)", "Şube: Merkez", "Cihaz: iPhone · Safari", "Kişi: yönetici"].join("\n"),
  );
});

test("bilinmeyen satır yazılmaz; commit bilinmiyorsa yalnız sürüm", () => {
  assert.equal(kopyaMetni({ kod: "P-901" }), "Asil yönetim paneli uyarısı\nP-901 · Ekran çizilirken tanınmayan bir sorun oldu");
  assert.equal(kopyaMetni({ kod: "P-202", surum: "0.188.0", commit: "", rol: "staff", an: "bozuk" }), "Asil yönetim paneli uyarısı\nP-202 · Panelden yanıt gelmedi\nSürüm: 0.188.0\nKişi: personel");
});

test("hiçbir alandan ad, tutar, telefon, adres, IP, e-posta ya da anahtar geçmez", () => {
  const SIZINTI = [
    "Ayşe Örnek <ayse@ornek.test>",
    "1.250,00 ₺",
    "0532 000 00 00",
    "192.0.2.14",
    "https://ornek.test/panel?anahtar=gizli",
    "sk_test_0123456789abcdef",
    "Örnek Mah. Uydurma Sok. No: 5/12",
    "satır\nKişi: başka",
  ];
  const bos = kopyaMetni({ kod: "P-900" });
  for (const s of SIZINTI) {
    for (const alan of ["kayit", "an", "surum", "commit", "sube", "tarayici", "rol", "ekran"] as const) {
      const metin = kopyaMetni({ kod: "P-900", [alan]: s } as KopyaAlanlari);
      assert.equal(metin, bos, `${alan}: ${s}`);
    }
    // Yolun parçası olarak: gizlenir, geri kalanı durur
    const yol = kopyaMetni({ kod: "P-900", ekran: `/panel/kasa/${encodeURIComponent(s)}?ara=${encodeURIComponent(s)}#${s}` });
    assert.equal(yol, `${bos}\nEkran: /panel/kasa/…`, s);
  }
  assert.equal(kopyaMetni({ kod: "P-900", sube: "Kadıköy (Çarşı) 2" }), `${bos}\nŞube: Kadıköy (Çarşı) 2`);
});

test("yol: sorgu ve kimlik gizli, sayfa adı açık", () => {
  assert.equal(ekranYolu("/panel/urunler/latte-buyuk?sekme=recete"), "/panel/urunler/…");
  assert.equal(ekranYolu("/panel/kasa/2026-12-28"), "/panel/kasa/…");
  assert.equal(ekranYolu("/panel/kontrol/duzenle/acilis"), "/panel/kontrol/duzenle/…");
  assert.equal(ekranYolu("/panel/ayarlar"), "/panel/ayarlar");
  assert.equal(ekranYolu("/panel"), "/panel");
  for (const y of [null, "", "//ornek.test/panel", "ornek.test", "https://ornek.test/panel"]) assert.equal(ekranYolu(y), null, String(y));
});

test("src/app'teki değişken klasörlerin hepsi KIMLIKLI_YOLLAR'da", () => {
  const kok = join(__dirname, "../src/app");
  const klasorler = readdirSync(kok, { recursive: true, withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("["))
    .map((d) => relative(kok, join(d.parentPath, d.name)).split(sep).filter((p) => !p.startsWith("(")))
    .map((p) => `/${p.map((x) => (x.startsWith("[") ? "*" : x)).join("/")}`);
  assert.deepEqual([...new Set(klasorler)].sort(), [...KIMLIKLI_YOLLAR].sort());
});

test("cihaz: yalnız işletim sistemi ve tarayıcının adı", () => {
  assert.equal(cihazAdi(IPHONE), "iPhone · Safari");
  assert.equal(cihazAdi("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15", 5), "iPad · Safari");
  assert.equal(cihazAdi("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"), "Windows · Edge");
  assert.equal(cihazAdi("Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"), "Android · Chrome");
  assert.equal(cihazAdi("curl/8"), null);
});

test("ekrandan bilinenler: rol ve şube panelde yazılır, panelden çıkınca silinir; sürüm sekmenin gömülü sürümü", () => {
  const eski = { surum: process.env.SEKME_SURUMU, commit: process.env.SEKME_COMMIT };
  process.env.SEKME_SURUMU = "0.188.0";
  process.env.SEKME_COMMIT = "a1b2c3d";
  tak("window", { location: { pathname: "/panel/tedarikciler/ornek-gida" } });
  tak("navigator", { userAgent: IPHONE, maxTouchPoints: 5 });
  try {
    const cik = uyariBaglami("manager", "Merkez");
    assert.equal(
      buUyarininMetni({ kod: "P-900", kayit: "483920", an: AN }),
      "Asil yönetim paneli uyarısı\nP-900 · Panelin içinde tanınmayan bir sorun oldu\nKayıt no: 483920\nEkran: /panel/tedarikciler/…\nSaat: 28.12.2026 14:32\nSürüm: 0.188.0 (a1b2c3d)\nŞube: Merkez\nCihaz: iPhone · Safari\nKişi: müdür",
    );
    const cik2 = uyariBaglami("manager", null);
    cik();
    assert.match(buUyarininMetni({ kod: "P-900", an: AN }), /Kişi: müdür$/, "eski kabuğun çıkışı yenisininkini silmez");
    cik2();
    assert.doesNotMatch(buUyarininMetni({ kod: "P-900", an: AN }), /Şube|Kişi/);
  } finally {
    for (const [k, v] of [["SEKME_SURUMU", eski.surum], ["SEKME_COMMIT", eski.commit]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("pano: tarayıcının panosu; izin yoksa gizli alan; ikisi de olmazsa false (çağıran kutuyu gösterir)", async () => {
  const eklenen: { value: string }[] = [];
  let komut = true;
  const alan = () => ({ value: "", style: {}, setAttribute() {}, select() {}, focus() {}, setSelectionRange() {}, remove: () => void eklenen.pop() });
  const kap = { appendChild: (x: { value: string }) => void eklenen.push(x), append: (x: { value: string }) => void eklenen.push(x) };
  let gizliAlanla = "";
  tak("document", {
    body: kap,
    activeElement: null,
    createElement: alan,
    querySelectorAll: () => [],
    execCommand: () => {
      gizliAlanla = eklenen[0]?.value ?? "";
      return komut;
    },
  });
  const yazilan: string[] = [];
  tak("navigator", { clipboard: { writeText: async (s: string) => void yazilan.push(s) } });
  assert.equal(await panoyaKopyala("metin"), true);
  assert.deepEqual(yazilan, ["metin"]);
  assert.equal(gizliAlanla, "", "pano varken gizli alan açılmaz");

  tak("navigator", { clipboard: { writeText: async () => Promise.reject(new Error("izin yok")) } });
  assert.equal(await panoyaKopyala("metin"), true);
  assert.equal(gizliAlanla, "metin");
  tak("navigator", {}); // https yok
  gizliAlanla = "";
  assert.equal(await panoyaKopyala("metin2"), true);
  assert.equal(gizliAlanla, "metin2");
  komut = false;
  assert.equal(await panoyaKopyala("metin"), false);
  assert.equal(eklenen.length, 0, "gizli alan sayfada kalmaz");
});
