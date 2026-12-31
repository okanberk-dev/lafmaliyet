// Kabuğun dili (docs/DIL.md): menünün adları, arama paleti, roller, görünüm ve konsolun bölümleri. Türkçe adlar bugünkü
// değerlerdir (bileşenlerin ve ağacın dışa verdiği değerler değişmez); İngilizcesi eksik kalan ad yok.

import assert from "node:assert/strict";
import { test } from "node:test";

import { bulunamadiSekmesi } from "../src/app/bulunamadi";
import { MAGAZA_PALETI, NAV_GROUPS, NAV_TREE, SECTION_TABS, mobileTitleFor, navAdi, navDilde, paletDilde, paletSayfalari } from "../src/components/panel/nav";
import { NAV_ARAMA_EN, navMetin } from "../src/components/panel/nav-metin";
import { ROLES } from "../src/lib/constants";
import { etiketMetinleri } from "../src/lib/perakende/etiket-metin";
import { icDepoMetinleri } from "../src/lib/perakende/ic-depo-metin";
import { kacakMetin } from "../src/lib/perakende/kacak-metin";
import {
  MAGAZA_DEPO_TRANSFERI_YOLU,
  MAGAZA_BOLUMLER_YOLU, MAGAZA_DEPOLAR_YOLU, MAGAZA_ETIKET_YOLU,
  MAGAZA_MAL_KABUL_YOLU,
  MAGAZA_SAYIM_YOLU,
  MAGAZA_STOK_CIKISI_YOLU,
  MAGAZA_STOK_YOLU,
  MAGAZA_URUN_BUL_YOLU,
  MAGAZA_URUNLER_YOLU,
} from "../src/lib/perakende/magaza-ekranlari";
import { fisSayfaBasligi } from "../src/lib/perakende/mal-kabul-metin";
import { magazaSatisMetinleri } from "../src/lib/perakende/satislar-metin";
import { sayimSayfaBasligi } from "../src/lib/perakende/sayim-metin";
import { depoMaketiMetinleri } from "../src/lib/perakende/depo-maketi-metin";
import { stokOzetiSayfaBasligi } from "../src/lib/perakende/stok-ozeti-metin";
import { urunSayfaBasligi } from "../src/lib/perakende/urun-metin";
import { magazaYardimMetinleri } from "../src/lib/perakende/yardim-metin";
import { rolMetin } from "../src/lib/rol-metin";
import { TIPLI_EKRANLAR } from "../src/lib/sube-tipi";
import { temaAdi, temaMetin } from "../src/lib/tema-metin";
import { THEME_OPTIONS } from "../src/lib/theme";
import { KONSOL_SEKMELERI } from "../src/lib/yonetim-host";
import { konsolMetin } from "../src/lib/yonetim-metin";

test("menü: her ad katalogda, İngilizcesi var; Türkçede ağacın kendisi döner", () => {
  const adlar = new Set<string>([
    ...NAV_GROUPS.flatMap((g) => [g.title, ...g.items.map((i) => i.label)]),
    ...NAV_TREE.flatMap((n) => [n.label, ...(n.children ?? []).map((c) => c.label)]),
    ...Object.values(SECTION_TABS).flatMap((s) => s.map((t) => t.label)),
    ...paletSayfalari(() => true).map((p) => p.label),
  ]);
  const katalogda = new Set<string>(Object.values(navMetin.tr));
  assert.deepEqual([...adlar].filter((a) => !katalogda.has(a)), []);
  assert.equal(katalogda.size, Object.keys(navMetin.tr).length, "ad tekil: Türkçesi aynı iki anahtar aynı ada çevrilirdi");
  assert.equal(navDilde(NAV_TREE, "tr"), NAV_TREE);
  const en = navDilde(NAV_TREE, "en");
  assert.deepEqual(en.map((n) => n.id), NAV_TREE.map((n) => n.id));
  assert.equal(en.find((n) => n.id === "bugun")?.label ?? navAdi("Bugün", "en"), "Today");
  assert.equal(navAdi(mobileTitleFor("/panel/kasa"), "en"), "Cash report");
  assert.equal(navAdi("Listede olmayan ad", "en"), "Listede olmayan ad");
});

test("menü adları kapalı ekran kartlarındaki İngilizce adlarla aynı", () => {
  const agac = new Map(paletSayfalari(() => true).map((p) => [p.href, p.label]));
  // Türkçe adı da ağaçtakiyle aynı olanlar (Paraşüt'ün kartı kısa adı yazar)
  const ayrilan = TIPLI_EKRANLAR.filter((e) => agac.get(e.href) === e.ad && navAdi(e.ad, "en") !== e.en).map((e) => `${e.href}: ${navAdi(e.ad, "en")} / ${e.en}`);
  assert.deepEqual(ayrilan, []);
});

test("mağaza ekranının adı tek: menü, sayfanın başlığı ve Yardım iki dilde aynı adı yazar", () => {
  const basliklar = (dil: "tr" | "en"): Record<string, string> => {
    const sube = { locale: dil };
    return {
      [MAGAZA_SAYIM_YOLU]: sayimSayfaBasligi(sube, "liste"),
      [MAGAZA_MAL_KABUL_YOLU]: fisSayfaBasligi(sube, "mal_kabul", "liste"),
      [MAGAZA_STOK_CIKISI_YOLU]: fisSayfaBasligi(sube, "cikis", "liste"),
      [MAGAZA_DEPO_TRANSFERI_YOLU]: fisSayfaBasligi(sube, "transfer", "liste"),
      [MAGAZA_DEPOLAR_YOLU]: icDepoMetinleri(dil).baslik,
      [MAGAZA_BOLUMLER_YOLU]: depoMaketiMetinleri(dil).sayfa,
      [MAGAZA_URUNLER_YOLU]: urunSayfaBasligi(sube, "liste"),
      [MAGAZA_URUN_BUL_YOLU]: urunSayfaBasligi(sube, "bul"),
      [MAGAZA_ETIKET_YOLU]: etiketMetinleri(dil).sayfa.baslik,
      [MAGAZA_STOK_YOLU]: stokOzetiSayfaBasligi(sube),
      "/panel/satislar": magazaSatisMetinleri(dil).baslik,
      "/panel/raporlar/kacak": kacakMetin(dil).baslik,
    };
  };
  const agac = new Map(paletSayfalari(() => true).map((p) => [p.href, p.label]));
  assert.deepEqual(MAGAZA_PALETI.map((p) => p.href).filter((h) => !(h in basliklar("en"))), [], "menüdeki her mağaza ekranı denetlenir");
  for (const dil of ["tr", "en"] as const) {
    const ayrilan = Object.entries(basliklar(dil)).filter(([href, ad]) => navAdi(agac.get(href)!, dil) !== ad).map(([href, ad]) => `${href}: ${navAdi(agac.get(href)!, dil)} / ${ad}`);
    assert.deepEqual(ayrilan, [], dil);
  }
  // Yardım'ın ekran adları: Türkçesi menüdekiyle aynı olanın İngilizcesi de aynı
  const [tr, en] = [magazaYardimMetinleri("tr").ekranAdi, magazaYardimMetinleri("en").ekranAdi] as Record<string, string>[];
  const yardimda = Object.keys(tr).filter((h) => agac.get(h) === tr[h]);
  assert.ok(yardimda.length > 12, String(yardimda.length));
  assert.deepEqual(yardimda.filter((h) => navAdi(tr[h], "en") !== en[h]).map((h) => `${h}: ${navAdi(tr[h], "en")} / ${en[h]}`), []);
});

test("Yardım'ın Kaçak raporu cevabı raporu menüdeki adıyla anar, ikinci bir İngilizce ad yok", () => {
  const { soru } = magazaYardimMetinleri("en");
  assert.match(soru.kacak.c, /^The leakage report \(\{yol:\/panel\/raporlar\/kacak\} in the menu\)/);
  assert.deepEqual(Object.entries(soru).filter(([, v]) => /shrinkage/i.test(`${v.s} ${v.c}`)).map(([id]) => id), []);
});

test("palet: öteki dilin sözcükleri de bulunur, kişinin dilindekiler ayrı alanda", () => {
  const sayfalar = paletSayfalari(() => true);
  for (const p of sayfalar) if (p.keywords) assert.ok(Object.entries(navMetin.tr).some(([k, v]) => v === p.label && NAV_ARAMA_EN[k as keyof typeof NAV_ARAMA_EN]), `${p.label}: İngilizce arama sözcüğü yok`);
  const tr = paletDilde(sayfalar, "tr").find((p) => p.href === "/panel/giderler")!;
  const en = paletDilde(sayfalar, "en").find((p) => p.href === "/panel/giderler")!;
  const asil = sayfalar.find((p) => p.href === "/panel/giderler")!;
  assert.deepEqual([tr.label, tr.keywords], [asil.label, asil.keywords], "Türkçede ad ve sözcükler bugünkü");
  assert.match(tr.ote!, /\brent\b/);
  assert.match(en.keywords!, /\brent\b/);
  assert.match(en.ote!, /kira/);
});

test("roller, görünüm ve konsol bölümleri: Türkçesi bugünkü adlar", () => {
  assert.equal(rolMetin.tr, ROLES);
  for (const o of THEME_OPTIONS) assert.equal(temaAdi(o.value, temaMetin.tr), o.label);
  assert.deepEqual(KONSOL_SEKMELERI.map((s) => [s.label, s.kisa]), Object.values(konsolMetin.tr.sekme).map((s) => [s.ad, s.kisa]));
});

test("bulunamayan adresin sekmesi sayfanın dilinde; Türkçede kök düzenin adına dokunulmaz", () => {
  assert.equal(bulunamadiSekmesi("en"), "Page not found · Asil admin panel");
  assert.equal(bulunamadiSekmesi("tr"), null);
});
