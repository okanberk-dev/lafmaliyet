// M-A3 derin bağlantı: AsilPOS'un (kasa ve Uzaktan) "Asil yönetim panelinde aç" bağlantısı panelin Ürünler sayfasını
// `?kalem=`, `?site=` ve `?sube=` ile açar (kasa deposu shared/urun-kaynagi.ts › panelUrunAdresi). Panel sorguyu doğru
// üretir (kasanın çıktısıyla aynı), doğru okur ve ürünün kartına götürür. Çalıştırma: npx tsx --test tests/urun-baglantisi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  SITE_MENUSU_YOLU,
  URUN_BAGLANTISI_YOLU,
  urunBaglantisiHedefi,
  urunBaglantisiOku,
  urunBaglantisiUret,
  urunBaglantisiVarMi,
  type BaglantiUrunu,
} from "../src/lib/urun-baglantisi";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("üretim: kasanın panelUrunAdresi çıktısıyla aynı (kalem önce, yoksa site, şube yalnız varsa)", () => {
  const kok = "https://ladmin.laffogato.net";
  // Kasa testindeki (tests/menuden-kaldirilan.test.ts) adresler
  assert.equal(urunBaglantisiUret({ kalem: "184", site: "mnu-0001", sube: "marina" }, kok), "https://ladmin.laffogato.net/panel/urunler?kalem=184&sube=marina");
  assert.equal(urunBaglantisiUret({ site: "mnu-0001", sube: "marina" }, kok), "https://ladmin.laffogato.net/panel/urunler?site=mnu-0001&sube=marina");
  assert.equal(urunBaglantisiUret({ site: "mnu-0002", sube: null }, `${kok}/`), "https://ladmin.laffogato.net/panel/urunler?site=mnu-0002");
  assert.equal(urunBaglantisiUret({ kalem: 7 }), "/panel/urunler?kalem=7");
  assert.equal(urunBaglantisiUret({}, kok), null);
  assert.equal(urunBaglantisiUret({ kalem: "abc", site: null }, kok), null);
  assert.equal(urunBaglantisiUret({ site: "mnu 1" }, kok), null, "boşluklu kimlik üretilmez");
  assert.equal(urunBaglantisiUret({ kalem: "5", sube: "Marina!" }), "/panel/urunler?kalem=5", "geçersiz şube eklenmez");
  assert.equal(URUN_BAGLANTISI_YOLU, "/panel/urunler");
  assert.equal(SITE_MENUSU_YOLU, "/panel/urunler/site");
});

test("okuma: üç sorgu da okunur; biçimi tutmayan ya da boş değer yok sayılır; birden çok değerde ilki", () => {
  assert.deepEqual(urunBaglantisiOku({ kalem: "184", sube: "marina" }), { kalem: "184", site: null, sube: "marina" });
  assert.deepEqual(urunBaglantisiOku({ site: "mnu-0001", sube: "tuzla" }), { kalem: null, site: "mnu-0001", sube: "tuzla" });
  assert.deepEqual(urunBaglantisiOku(new URLSearchParams("kalem=9&site=mnu-0003&sube=marina")), { kalem: "9", site: "mnu-0003", sube: "marina" });
  assert.deepEqual(urunBaglantisiOku({ kalem: ["12", "13"] }), { kalem: "12", site: null, sube: null });
  for (const kotu of ["0", "-1", "01", "1.5", "abc", "", " ", "99999999999", "1; drop table"]) assert.equal(urunBaglantisiOku({ kalem: kotu }).kalem, null, `kalem ${JSON.stringify(kotu)}`);
  for (const kotu of ["", "mnu 1", "../x", "<b>", "x".repeat(65)]) assert.equal(urunBaglantisiOku({ site: kotu }).site, null, `site ${JSON.stringify(kotu)}`);
  for (const kotu of ["Marina", "m", "1marina", "marina_", "x".repeat(30)]) assert.equal(urunBaglantisiOku({ sube: kotu }).sube, null, `sube ${JSON.stringify(kotu)}`);
  assert.deepEqual(urunBaglantisiOku({}), { kalem: null, site: null, sube: null });
  assert.equal(urunBaglantisiVarMi({ kalem: null, site: null, sube: "marina" }), false, "şube tek başına ürün göstermez");
  assert.equal(urunBaglantisiVarMi({ kalem: "1", site: null, sube: null }), true);
  assert.equal(urunBaglantisiVarMi({ kalem: null, site: "mnu-1", sube: null }), true);
});

test("üretilen adres okunur (gidiş dönüş)", () => {
  for (const p of [{ kalem: "184", sube: "marina" }, { site: "mnu-0001", sube: "tuzla" }, { kalem: "3" }, { site: "mnu-0009" }]) {
    const adres = urunBaglantisiUret(p, "https://ladmin.laffogato.net");
    assert.ok(adres, JSON.stringify(p));
    const b = urunBaglantisiOku(new URL(adres).searchParams);
    assert.equal(b.kalem, "kalem" in p ? p.kalem : null);
    assert.equal(b.site, "site" in p ? p.site : null);
    assert.equal(b.sube, "sube" in p ? p.sube : null);
  }
});

const urun = (id: number, saleItemId: number | null, siteMenuId: string | null = null, siteMenuSlot: "M" | "L" | null = null, size: "M" | "L" | "Tek" = "M"): BaglantiUrunu => ({ id, saleItemId, siteMenuId, siteMenuSlot, size });

test("hedef: kalem ürünün kartına gider (M boyu önce), şube kimliği taşınır", () => {
  const urunler = [urun(11, 5, "mnu-0005", "L"), urun(10, 5, "mnu-0005", "M"), urun(12, 6)];
  assert.deepEqual(urunBaglantisiHedefi({ kalem: "5", site: null, sube: "marina" }, urunler), { tur: "kart", urunId: 10, href: "/panel/urunler/10?sube=marina" });
  assert.deepEqual(urunBaglantisiHedefi({ kalem: "6", site: null, sube: null }, urunler), { tur: "kart", urunId: 12, href: "/panel/urunler/12" });
  // Slotsuz iki satırda en küçük kimlik
  assert.deepEqual(urunBaglantisiHedefi({ kalem: "8", site: null, sube: null }, [urun(21, 8), urun(20, 8)]), { tur: "kart", urunId: 20, href: "/panel/urunler/20" });
  // Siteye bağlı olmayan iki boylu kalem (slot yok): L satırı önce açılmış olsa da M boyu gelir
  assert.deepEqual(urunBaglantisiHedefi({ kalem: "9", site: null, sube: null }, [urun(40, 9, null, null, "L"), urun(41, 9, null, null, "M")]), { tur: "kart", urunId: 41, href: "/panel/urunler/41" });
  // Tek boylu satır M tarafında sayılır; iki L'de en küçük kimlik
  assert.deepEqual(urunBaglantisiHedefi({ kalem: "10", site: null, sube: null }, [urun(51, 10, null, null, "Tek")]), { tur: "kart", urunId: 51, href: "/panel/urunler/51" });
});

test("hedef: site kalemi bağlı ürünün kartına, bağlı ürün yoksa Site menüsü sayfasına gider", () => {
  const urunler = [urun(10, 5, "mnu-0005", "M"), urun(11, 5, "mnu-0005", "L"), urun(30, null, "mnu-0030", "M")];
  assert.deepEqual(urunBaglantisiHedefi({ kalem: null, site: "mnu-0005", sube: "tuzla" }, urunler), { tur: "kart", urunId: 10, href: "/panel/urunler/10?sube=tuzla" });
  assert.deepEqual(urunBaglantisiHedefi({ kalem: null, site: "mnu-0030", sube: null }, urunler), { tur: "kart", urunId: 30, href: "/panel/urunler/30" });
  assert.deepEqual(urunBaglantisiHedefi({ kalem: null, site: "mnu-0099", sube: "marina" }, urunler), { tur: "site-menusu", href: "/panel/urunler/site?sube=marina" });
  assert.deepEqual(urunBaglantisiHedefi({ kalem: null, site: "mnu-0099", sube: null }, []), { tur: "site-menusu", href: "/panel/urunler/site" });
});

test("hedef: panelde olmayan kalemde liste kalır (bulunamadı); bağlantıda ürün yoksa sayfa bugünkü gibi; kalem siteden önce gelir", () => {
  const urunler = [urun(10, 5, "mnu-0005", "M")];
  assert.deepEqual(urunBaglantisiHedefi({ kalem: "77", site: null, sube: "marina" }, urunler), { tur: "bulunamadi" });
  assert.deepEqual(urunBaglantisiHedefi({ kalem: null, site: null, sube: "marina" }, urunler), { tur: "yok" });
  assert.deepEqual(urunBaglantisiHedefi({ kalem: null, site: null, sube: null }, urunler), { tur: "yok" });
  // Kalem verilmişse site'ye bakılmaz (kasa ikisini birden göndermez; çelişirse kalem geçer)
  assert.deepEqual(urunBaglantisiHedefi({ kalem: "77", site: "mnu-0005", sube: null }, urunler), { tur: "bulunamadi" });
  // Kalem eşleşmesi tam sayı karşılaştırmasıdır: "5" ile "50" karışmaz
  assert.deepEqual(urunBaglantisiHedefi({ kalem: "5", site: null, sube: null }, [urun(40, 50)]), { tur: "bulunamadi" });
});

test("sayfa: Ürünler sayfası yönetici girişinden sonra sorguyu çözer, karta yönlendirir, bulunamazsa not gösterir; sunucu yalnız okur", () => {
  const sayfa = read("src/app/panel/urunler/page.tsx");
  assert.match(sayfa, /urunBaglantisiCoz\(sp\)/);
  assert.match(sayfa, /baglanti\.tur === "kart" \|\| baglanti\.tur === "site-menusu"/);
  assert.match(sayfa, /redirect\(baglanti\.href\)/);
  assert.match(sayfa, /baglanti\.tur === "bulunamadi"/);
  assert.ok(sayfa.indexOf("requireAdmin()") < sayfa.indexOf("urunBaglantisiCoz(sp)"), "önce yönetici girişi");
  const sunucu = read("src/server/urun-baglantisi.ts");
  assert.match(sunucu, /s\.products\.saleItemId/);
  assert.match(sunucu, /s\.products\.siteMenuId/);
  assert.doesNotMatch(sunucu, /\.(insert|update|delete)\(/, "yalnız okur");
});

test("bulunamadı notu: not gösterilirken adresteki kalem ve site sorgusu düşürülür (ay seçici sorguyu korur), şube kalır", () => {
  const sayfa = read("src/app/panel/urunler/page.tsx");
  assert.match(sayfa, /<BaglantiTemizle \/>/);
  assert.ok(sayfa.indexOf("<BaglantiTemizle />") > sayfa.indexOf('baglanti.tur === "bulunamadi" ? ('), "yalnız bulunamadı dalında");
  const temizle = read("src/app/panel/urunler/baglanti-temizle.tsx");
  assert.match(temizle, /^"use client";/);
  assert.match(temizle, /searchParams\.delete\("kalem"\)/);
  assert.match(temizle, /searchParams\.delete\("site"\)/);
  assert.doesNotMatch(temizle, /delete\("sube"\)/, "şube sorgusu kalır");
  assert.match(temizle, /history\.replaceState/, "sunucuya gitmeden (not o görünümde kalır)");
});
