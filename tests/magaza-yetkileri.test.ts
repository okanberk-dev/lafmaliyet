// Mağaza şubesinde kim ne görür, ne yapar (KP-56; src/lib/perakende/magaza-yetkileri.ts), veritabanısız:
// - tablonun her hücresi: kararların beklenen tablosu, hücrenin `can`/`canOpen`'la bağı (yetenek eşlemesi tek kaynak);
// - kaynak taraması: her mağaza sayfasının kapı argümanı, her mağaza sunucu eyleminin `requireCan`'ı ve tablodaki yeri, veri
//   katmanının kapıları (şubesiz, eylemin yetkisi, beklenen, maliyet);
// - menü, alt menü ve palet: TRY ve KES mağazasında öğenin rolü tablonun ekran satırıyla aynı; şubesiz kişide mağaza öğesi yok,
//   kafede menü aynı;
// - şubesiz kuralı a–d (kayıt, seçici, pasif şube, şube kurulumu) saf işlevleriyle ve çağrıldıkları yerle.
// Veri katmanındaki karşılığı tests/magaza-yetkileri-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/magaza-yetkileri.test.ts

import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

import { BOTTOM_NAV, bottomNavFor, MAGAZA_PALETI, NAV_TREE, navTreeFor, paletSayfalari, screenFeatureOn, type NavItem } from "../src/components/panel/nav";
import { BRANCH_FEATURE_IDS, branchFeatures, featureInScope, kapsamParaBirimi, kapsamSubeTipi } from "../src/lib/branch-features";
import { ALL_BRANCHES, type BranchRow, defaultTill, tillBranches, toplamaSubeleri, topBarBranchLabel } from "../src/lib/branches";
import { ekranParadaAcik } from "../src/lib/ekran-para";
import { depoEkraniMi, MAGAZA_ETIKET_YOLU, magazaEkraniMi } from "../src/lib/perakende/magaza-ekranlari";
import {
  altMenuTablosuMarkdown,
  BUGUN_YOLU,
  gorunmeyenSubeler,
  magazaKilidi,
  gorunmeyenSubeninKaydiMetni,
  gorunmeyenSubeyeYazilmazMetni,
  hucreMetni,
  izinli,
  kurulumHesabiBaglanir,
  MAGAZA_ALT_MENUSU,
  MAGAZA_KISI_ADI,
  MAGAZA_KISI_ORNEGI,
  MAGAZA_KISILERI,
  MAGAZA_YETKI_TABLOSU,
  menuOzellikleri,
  magazadaSubesiz,
  PERSONEL_SUBESI_KAPALI,
  personelSubesiKapali,
  kabukSubeleri,
  seciciSubeleri,
  SUBESIZ_YENI_HESAP,
  subesizHesapRet,
  subesizKalamaz,
  subesizKalamazMetni,
  yetkiTablosuMarkdown,
  type MagazaKisisi,
  type YetkiSatiri,
} from "../src/lib/perakende/magaza-yetkileri";
import { eylemYetkisi } from "../src/lib/perakende/stok-belgesi";
import { sayimMetinleri } from "../src/lib/perakende/sayim-metin";
import { urunMetinleri } from "../src/lib/perakende/urun-metin";
import { can, canOpen, CAPABILITIES, isAdmin, managerWithoutBranch, type Capability } from "../src/lib/roles";
import { turkceKaynak } from "./helpers/turkce-kaynak";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const root = join(__dirname, "..");
const read = (p: string) => yalinKaynak(p);
const ROLLER = ["admin", "manager", "staff"] as const;
const satirOf = (id: string): YetkiSatiri => {
  const x = MAGAZA_YETKI_TABLOSU.find((s) => s.id === id);
  assert.ok(x, `tabloda satır yok: ${id}`);
  return x;
};

// ---------------------------------------------------------------- Tablo

/**
 * Kararların tablosu (docs/MAGAZA-STOK.md; KP-56 şartnamesi): yönetici, müdür, personel, şubesiz personel. Yetenek eşlemesi
 * değişirse (ör. S13'te `katalog.yonet` yalnız yönetici) burası bilerek güncellenir
 */
const BEKLENEN: Record<string, readonly [string, string, string, string]> = {
  sayim: ["✓", "✓", "✓ kör sayım", "✗"],
  "sayim-dosya": ["✓", "✓", "✗", "✗"],
  "mal-kabul": ["✓", "✓", "✓", "✗"],
  "stok-cikisi": ["✓", "✓", "✓ tamamlayamaz", "✗"],
  // İç depolar: transfer sayanın (toplam değişmez), Depolar yetkilinin
  "depo-transferi": ["✓", "✓", "✓", "✗"],
  depolar: ["✓", "✓", "✗", "✗"],
  // Depo bölümleri: düzenlemek yetkilinin, okuturken seçmek sayanın
  "sayim-topla": ["✓", "✓", "✗", "✗"],
  "depo-bolumleri": ["✓", "✓", "✗", "✗"],
  "magaza-bolumleri": ["✓", "✓", "✗", "✗"],
  "bolumler-arasi": ["✓", "✓", "✓ açık sayımın kapsamındaki üründe gizli", "✗"],
  urunler: ["✓ alış maliyetiyle", "✓ alış maliyetsiz", "✗", "✗"],
  "ice-aktar": ["✓", "✓ alış maliyeti sütunu yazılmaz", "✗", "✗"],
  "urun-bul": ["✓", "✓", "✓", "✗"],
  etiketler: ["✓", "✓", "✗", "✗"],
  // KP-24a: Stok özeti stok.onay; para değeri yalnız yöneticide (KP-56 S5)
  stok: ["✓ değerle", "✓ değersiz", "✗", "✗"],
  bugun: ["✓ onay bekleyenlerle", "✓ onay bekleyenlerle", "✓ yalnız kendi işleri (kör)", "✗ kart yok"],
  "sayim-say": ["✓", "✓", "✓", "✗"],
  // Yanlış okutulan barkodu düzeltme: elle adet düzeltmesinin yetkisi
  "barkod-duzelt": ["✓", "✓", "✓", "✗"],
  acilis: ["✓", "✓", "✗", "✗"],
  "acilis-isareti": ["✓", "✗", "✗", "✗"],
  beklenen: ["✓", "✓", "✗", "✗"],
  onay: ["✓", "✓", "✗", "✗"],
  "sayim-sil": ["✓ yalnız asıl yönetici", "✗", "✗", "✗"],
  "dosyadan-acilis": ["✓", "✓", "✗", "✗"],
  "mal-kabul-yaz": ["✓", "✓", "✓", "✗"],
  "cikis-yaz": ["✓", "✓", "✓", "✗"],
  "cikis-tamamla": ["✓", "✓", "✗", "✗"],
  "transfer-yaz": ["✓", "✓", "✓ kaynak uyarısını görmez", "✗"],
  "yer-sec": ["✓", "✓", "✓", "✗"],
  "depo-yonet": ["✓", "✓", "✗", "✗"],
  "bolum-sec": ["✓", "✓", "✓ bölümde kaç adet olduğunu görmez", "✗"],
  "bolum-tasi": ["✓", "✓", "✓ açık sayımın kapsamındaki ürünü taşıyamaz", "✗"],
  "bolum-sayimi": ["✓", "✓", "✓ kayıtlı adedi görmez", "✗"],
  "bolum-sayimi-onay": ["✓", "✓", "✗", "✗"],
  "bolum-yonet": ["✓", "✓", "✗", "✗"],
  "bolum-adi-ekle": ["✓", "✓", "✓ adını değiştiremez, arşivleyemez", "✗"],
  "urun-yaz": ["✓", "✓ kendi mağazasının", "✗", "✗"],
  fiyat: ["✓", "✓ kendi mağazasının (kafede fiyat yalnız yöneticinin)", "✗", "✗"],
  etiket: ["✓", "✓", "✗", "✗"],
  "ice-aktarma": ["✓", "✓ alış maliyeti sütunu yazılmaz", "✗", "✗"],
  maliyet: ["✓", "✗", "✗", "✗"],
  "stok-adedi": ["✓", "✓", "✓ açık sayımın kapsamındaki üründe gizli", "✗"],
  "depo-dagilimi": ["✓", "✓", "✓ açık sayımın kapsamındaki üründe gizli", "✗"],
  "son-yer": ["✓", "✓", "✓ kör sayımda da görünür, miktar yok", "✗"],
  "raf-notu-toplu": ["✓", "✓", "✗", "✗"],
  "yer-duzelt": ["✓", "✓", "✓ sayım sürerken de; stok değişmez", "✗"],
  deger: ["✓ alış maliyetiyle; stoğunki Stok özeti'nde, farkınki sayım onayında", "✗", "✗", "✗"],
  kasiyer: ["kasa (AsilPOS rolleri)", "kasa (AsilPOS rolleri)", "kasa (AsilPOS rolleri)", "kasa (AsilPOS rolleri)"],
  "subesiz-hesap": ["✗ eylem reddeder", "✗", "✗", "✗"],
};

test("tablo: kimlikler tekil, her satırın beklenen dört hücresi var; ekran satırı mağaza yolunda (ya da Bugün), kasa satırı dışında yetenek var", () => {
  const ids = MAGAZA_YETKI_TABLOSU.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, "kimlikler tekil");
  assert.deepEqual([...ids].sort(), Object.keys(BEKLENEN).sort(), "beklenen tablo ile kod tablosu aynı satırlar");
  // Mağaza yolunda olmayan tek ekran satırı Bugün'ün mağaza kartı (Karar 5)
  assert.deepEqual(MAGAZA_YETKI_TABLOSU.filter((x) => x.tur === "ekran" && !magazaEkraniMi(x.yol ?? "")).map((x) => [x.id, x.yol]), [["bugun", BUGUN_YOLU]]);
  for (const x of MAGAZA_YETKI_TABLOSU) {
    if (x.tur === "ekran") assert.ok(x.yol && (magazaEkraniMi(x.yol) || x.yol === BUGUN_YOLU), `${x.id}: ekran satırı mağaza yolunda ya da Bugün`);
    else assert.equal(x.yol, undefined, `${x.id}: yalnız ekran satırının yolu var`);
    if (x.tur === "kasa") assert.equal(x.yetenek, undefined, `${x.id}: kasanın satırı panel yeteneği taşımaz`);
    else if (!x.kimse) assert.ok(x.yetenek?.length, `${x.id}: yetenek var`);
    for (const y of x.yetenek ?? []) assert.ok(Object.hasOwn(CAPABILITIES, y), `${x.id}: bilinen yetenek ${y}`);
  }
});

test("tablo: her hücre kararların tablosuyla aynı", () => {
  for (const x of MAGAZA_YETKI_TABLOSU) {
    const hucreler = MAGAZA_KISILERI.map((k) => hucreMetni(x, k));
    assert.deepEqual(hucreler, [...BEKLENEN[x.id]], x.id);
  }
});

test("tablo: hücreler yetenek eşlemesinden (can, canOpen) türer; şubesiz kişide hiçbir mağaza hücresi açık değil", () => {
  for (const x of MAGAZA_YETKI_TABLOSU) {
    for (const k of MAGAZA_KISILERI) {
      const { role, branchId } = MAGAZA_KISI_ORNEGI[k];
      const sub = !isAdmin(role) && !branchId;
      const bagimsiz =
        x.tur !== "kasa" &&
        !x.kimse &&
        !sub &&
        (!x.yalnizYonetici || role === "admin") &&
        (!x.yol || canOpen(role, x.yol)) &&
        (x.yetenek ?? []).some((y) => can(role, y));
      assert.equal(izinli(x, k), bagimsiz, `${x.id} · ${k}`);
      if (k === "subesiz") assert.equal(izinli(x, k), false, `${x.id}: şubesiz kapalı`);
    }
  }
  // Müdür ve personel sütunu kendi rolünün yetenekleriyle aynı (yetenek eşlemesi değişince tablo da değişir)
  const sutun = (k: MagazaKisisi) => MAGAZA_YETKI_TABLOSU.filter((x) => izinli(x, k)).map((x) => x.id);
  assert.ok(sutun("yonetici").length > sutun("mudur").length && sutun("mudur").length > sutun("personel").length, "yönetici ⊃ müdür ⊃ personel");
  for (const id of sutun("personel")) assert.ok(sutun("mudur").includes(id), `müdür personelin her satırını yapar: ${id}`);
  for (const id of sutun("mudur")) assert.ok(sutun("yonetici").includes(id), `yönetici müdürün her satırını yapar: ${id}`);
});

test("tablo: S13 tek satırlık değişiklik: katalog.yonet yalnız yöneticide olsa müdürün ürün ve fiyat satırları kapanır", () => {
  const eski = CAPABILITIES["katalog.yonet"];
  try {
    (CAPABILITIES as Record<string, readonly string[]>)["katalog.yonet"] = ["admin"];
    for (const id of ["urunler", "ice-aktar", "urun-yaz", "fiyat", "ice-aktarma"]) assert.equal(izinli(satirOf(id), "mudur"), false, id);
    // Stok satırları değişmez
    for (const id of ["sayim", "urun-bul", "stok-adedi", "onay", "cikis-tamamla"]) assert.equal(izinli(satirOf(id), "mudur"), true, id);
  } finally {
    (CAPABILITIES as Record<string, readonly string[]>)["katalog.yonet"] = eski;
  }
  assert.equal(izinli(satirOf("fiyat"), "mudur"), true, "eşleme geri geldi");
});

test("tablo: belgedeki hâli (markdown) başlık, ayraç ve her satır için bir satır; hücreler kodla aynı", () => {
  const md = yetkiTablosuMarkdown().split("\n");
  assert.equal(md.length, MAGAZA_YETKI_TABLOSU.length + 2);
  assert.equal(md[0], "| Satır | Yönetici | Müdür (kendi şubesi) | Personel (kendi şubesi) | Şubesiz personel | Not |");
  assert.match(md[1], /^\| --- \| --- \| --- \| --- \| --- \| --- \|$/);
  for (const [i, x] of MAGAZA_YETKI_TABLOSU.entries()) {
    const hucre = md[i + 2].split(" | ");
    assert.ok(hucre[0].endsWith(x.ad), `${x.id}: ad`);
    assert.deepEqual(hucre.slice(1, 5), [...BEKLENEN[x.id]], `${x.id}: hücreler`);
  }
  assert.match(yetkiTablosuMarkdown(), /S13: müdür fiyat yazsın mı/, "sahibin sorusu notta");
  // KP-24b geldi: farkın para değeri sayım onayında (satırın notu kalktı)
  assert.doesNotMatch(yetkiTablosuMarkdown(), /KP-24b/);
});

test("belge: docs/MAGAZA-STOK.md'nin bölümü iki tabloyu kodun ürettiği gibi taşır; ROLLER.md'de geçici ibaresi yok, bölüme işaret var", () => {
  const belge = read("docs/MAGAZA-STOK.md");
  const bolum = belge.slice(belge.indexOf("## 14. Kim ne görür, ne yapar (KP-56)"));
  assert.ok(bolum.length > 0 && belge.includes("## 14. Kim ne görür, ne yapar (KP-56)"), "bölüm başlığı");
  // Tablolar birebir: kod değişince yetkiTablosuMarkdown() ve altMenuTablosuMarkdown() çıktısı belgeye kopyalanır
  assert.ok(bolum.includes(`\n${yetkiTablosuMarkdown()}\n`), "yetki tablosu kodla aynı değil: yetkiTablosuMarkdown() çıktısını docs/MAGAZA-STOK.md §14'e kopyalayın");
  assert.ok(bolum.includes(`\n${altMenuTablosuMarkdown()}\n`), "alt menü tablosu kodla aynı değil: altMenuTablosuMarkdown() çıktısını docs/MAGAZA-STOK.md §14'e kopyalayın");
  // Belgede başka yerde eski kopya yok (tablonun başlığı tek)
  assert.equal(belge.split("| Satır | Yönetici | Müdür (kendi şubesi) |").length - 1, 1, "yetki tablosu tek");
  assert.equal(belge.split("| Kişi | Türk lirası mağaza |").length - 1, 1, "alt menü tablosu tek");
  // ROLLER.md: mağaza satırlarında "Geçici: kesin tablo KP-56'da" kalmadı, yorum bloğu bölüme işaret eder. Gönderme yalnız
  // yorum bloğunda (asistanın bilgisine girmez; KP-56 incelemesi: tablo satırındaki bağlantı bilgide kesik cümle bırakıyordu)
  const roller = read("docs/ROLLER.md");
  assert.doesNotMatch(roller, /Geçici: kesin tablo KP-56/, "ROLLER.md'de geçici ibaresi");
  assert.doesNotMatch(roller, /KP-56 gelince/, "ROLLER.md'de eski söz");
  const yorum = roller.slice(roller.indexOf("<!-- Mağaza stok belgesinin yetenekleri"), roller.indexOf("-->", roller.indexOf("<!-- Mağaza stok belgesinin yetenekleri")));
  assert.ok(yorum.includes("MAGAZA-STOK.md › Kim ne görür, ne yapar"), "ROLLER.md'nin yorum bloğu bölüme işaret eder");
  assert.equal(roller.replace(yorum, "").includes("MAGAZA-STOK.md#14"), false, "yorum bloğu dışında bölüme bağlantı yok");
  assert.doesNotMatch(read("src/lib/roles.ts"), /Geçici tablo|kesin tablo KP-56/, "roles.ts yorumunda geçici ibaresi");
  // Mağaza belgesi asistanın bilgisinde değil (tasarım notu); tablonun kullanıcıya dönük kuralı SUBE.md ve BUGUN.md'de
  assert.match(read("src/lib/assistant/knowledge-build.ts"), /"MAGAZA-STOK\.md",/);
  assert.match(read("docs/SUBE.md"), /\*\*Mağaza ve yurt dışı şubesinin personeli şubesiz kalmaz\*\*/);
  assert.match(read("docs/BUGUN.md"), /^## Mağaza şubesinde$/m);
});

// ---------------------------------------------------------------- Kaynak taraması

/** Dizin altındaki dosyalar (göreli yol, "/" ile) */
function dosyalar(dizin: string): string[] {
  const out: string[] = [];
  for (const ad of readdirSync(join(root, dizin))) {
    const yol = join(root, dizin, ad);
    if (statSync(yol).isDirectory()) out.push(...dosyalar(relative(root, yol)));
    else out.push(relative(root, yol).split("\\").join("/"));
  }
  return out;
}

/** Sayfanın (ya da içe aktardığı _fis dosyasının) mağaza kapısı ve yeteneği */
function sayfaKapisi(dosya: string): Capability {
  let kaynak = read(dosya);
  // Ortak sayfa gövdeleri (_fis/ortak.ts sayfa değil: ondan yalnız yardımcı alan sayfanın kapısı kendinde)
  const fis = /from "(?:\.\.\/)+_fis\/(belge|liste|yeni)"/.exec(kaynak);
  if (fis) kaynak = read(`src/app/panel/magaza/_fis/${fis[1]}.tsx`);
  const m = /\b(magazaKapisi|urunKapisi)\(("[\w.]+")?\)/.exec(kaynak);
  assert.ok(m, `${dosya}: mağaza kapısı yok`);
  return (m[2] ? JSON.parse(m[2]) : "stok.say") as Capability;
}

test("kaynak: her mağaza sayfası tablodaki ekran satırının yeteneğiyle kapılı; tablosuz mağaza sayfası yok", () => {
  const sayfalar = dosyalar("src/app/panel/magaza").filter((f) => f.endsWith("/page.tsx"));
  assert.ok(sayfalar.length >= 14, `mağaza sayfaları bulundu: ${sayfalar.length}`);
  const ekranlar = MAGAZA_YETKI_TABLOSU.filter((x) => x.tur === "ekran");
  for (const f of sayfalar) {
    const yol = `/${f.replace(/^src\/app\//, "").replace(/\/page\.tsx$/, "")}`;
    // En uzun yol öneki (Ürünler › İçe aktar, Sayım › dosya)
    const satir = ekranlar.filter((x) => yol === x.yol || yol.startsWith(`${x.yol}/`)).sort((a, b) => b.yol!.length - a.yol!.length)[0];
    assert.ok(satir, `${yol}: tabloda ekran satırı yok`);
    const kapi = sayfaKapisi(f);
    assert.ok(satir.yetenek?.includes(kapi), `${yol}: kapı ${kapi}, tablo ${satir.yetenek?.join(",")}`);
    for (const r of ROLLER) assert.equal(can(r, kapi) && canOpen(r, yol), izinli(satir, MAGAZA_KISILERI[ROLLER.indexOf(r)]), `${yol} · ${r}`);
  }
});

const EYLEM_DOSYALARI = ["stok-belgesi", "magaza-barkod-duzeltme", "magaza-sayim", "magaza-sayim-dosya", "magaza-mal-kabul-dosya", "magaza-urun", "magaza-ice-aktarma", "magaza-depo", "magaza-depo-bolumu", "bolum-sayimi", "magaza-sayim-topla"].map((d) => `src/server/actions/${d}.ts`);

/** Sunucu eylemleri ve kapılarının yeteneği */
function eylemKapilari(): Map<string, Capability> {
  const out = new Map<string, Capability>();
  for (const f of EYLEM_DOSYALARI) {
    const kaynak = read(f);
    assert.match(kaynak, /^"use server";/m, `${f}: sunucu eylemi dosyası`);
    for (const m of kaynak.matchAll(/export async function (\w+)\([^]*?\{\n\s+return tutucuyla\(async \(\) => \{\n\s+const me = await requireCan\("([\w.]+)", "sube"\);/g)) out.set(m[1], m[2] as Capability);
    const ihrac = [...kaynak.matchAll(/^export async function (\w+)/gm)].map((m) => m[1]);
    for (const ad of ihrac) assert.ok(out.has(ad), `${f} › ${ad}: ilk satırı requireCan değil`);
  }
  return out;
}

test("kaynak: her mağaza sunucu eylemi tabloda; requireCan satırın yeteneğinden sıkı değil, gevşekse veri katmanı sıkılaştırır", () => {
  const kapilar = eylemKapilari();
  assert.ok(kapilar.size >= 30, `eylemler bulundu: ${kapilar.size}`);
  const tabloda = new Set(MAGAZA_YETKI_TABLOSU.flatMap((x) => x.eylemler ?? []));
  for (const ad of kapilar.keys()) assert.ok(tabloda.has(ad), `${ad}: tabloda satırı yok`);
  for (const ad of tabloda) assert.ok(kapilar.has(ad), `${ad}: tablodaki eylem kaynakta yok`);
  // Satırın izinli her kişisi eylemin kapısından geçer (kapı satırdan sıkı olamaz)
  for (const x of MAGAZA_YETKI_TABLOSU)
    for (const ad of x.eylemler ?? [])
      for (const r of ROLLER) if (izinli(x, MAGAZA_KISILERI[ROLLER.indexOf(r)])) assert.ok(can(r, kapilar.get(ad)!), `${x.id} › ${ad} · ${r}`);
  // Eylemin kapısı satırdan gevşek olan satırlar: kural veri katmanında (eylemYetkisi, beklenenGorur, alış maliyeti)
  const gevsek = MAGAZA_YETKI_TABLOSU.filter((x) => (x.eylemler ?? []).some((ad) => !x.yetenek?.includes(kapilar.get(ad)!)) || x.yalnizYonetici).map((x) => x.id);
  // "deger" (para değeri) yalnız yöneticinin ve sunucu eylemi yok: Stok özeti (KP-24a) ve sayım ekranı (KP-24b) sayfası veri
  // katmanını doğrudan okur, değeri yalnız yöneticide hesaplar (maliyetGorur; tests/magaza-stok-ozeti-db.test.ts,
  // tests/magaza-sayim-onay-db.test.ts)
  assert.deepEqual(gevsek.sort(), ["acilis", "acilis-isareti", "beklenen", "cikis-tamamla", "deger", "maliyet", "sayim-sil"].sort());
  assert.equal(satirOf("deger").eylemler, undefined, "para değerinin sunucu eylemi yok (KP-24a: sayfa okur)");
  assert.match(read("src/server/perakende/stok-ozeti.ts"), /const deger = maliyetGorur\(kisi\.role\);/, "stoğun değeri maliyeti görenle (yönetici)");
  assert.match(read("src/server/perakende/stok-belgesi.ts"), /const deger = maliyetGorur\(kisi\.role\);/, "farkın değeri maliyeti görenle (yönetici)");
  assert.equal(satirOf("stok").yetenek?.[0], "stok.onay");
  assert.equal(eylemYetkisi("tamamla", "cikis"), satirOf("cikis-tamamla").yetenek?.[0], "çıkışı tamamlamak veri katmanında stok.onay");
  assert.equal(eylemYetkisi("tamamla", "mal_kabul"), satirOf("mal-kabul-yaz").yetenek?.[0], "mal kabulü tamamlamak stok.say");
  assert.equal(eylemYetkisi("tamamla", "transfer"), satirOf("transfer-yaz").yetenek?.[0], "depo transferini tamamlamak stok.say (toplam değişmez)");
  for (const e of ["iptal", "geri_cek"] as const) assert.equal(eylemYetkisi(e, "transfer"), satirOf("onay").yetenek?.[0], `transfer ${e}`);
  for (const e of ["onayla", "devam", "iptal", "geri_cek"] as const) assert.equal(eylemYetkisi(e, "sayim"), satirOf("onay").yetenek?.[0], e);
  assert.equal(eylemYetkisi("bitir", "sayim"), satirOf("sayim-say").yetenek?.[0]);
  const veri = read("src/server/perakende/stok-belgesi.ts");
  assert.match(veri, /export function beklenenGorur\(role: Role \| null \| undefined\): boolean \{\n\s+return can\(role, "stok\.onay"\);/, "beklenen ve fark stok.onay");
  assert.equal(satirOf("beklenen").yetenek?.[0], "stok.onay");
  assert.match(veri, /if \(d\.tur === "sayim" && d\.acilis && !beklenenGorur\(kisi\.role\)\) throw new UserError\(ACILIS_YETKI_YOK\);/, "açılış sayımı stok.onay");
  assert.equal(satirOf("acilis").yetenek?.[0], "stok.onay");
  assert.match(read("src/server/perakende/katalog.ts"), /export function maliyetGorur\(role: Role \| null \| undefined\): boolean \{\n\s+(?:\/\/[^\n]*\n\s+)?return isAdmin\(role\);/, "alış maliyeti yalnız yönetici");
  assert.equal(satirOf("maliyet").yalnizYonetici, true);
});

test("kaynak: veri katmanı ve sayfa kapıları şubesiz kişiyi şubeyi okumadan reddeder", () => {
  const veri = read("src/server/perakende/stok-belgesi.ts");
  assert.match(veri, /if \(!isAdmin\(kisi\.role\) && !kisi\.branchId\) throw new UserError\(STOK_SUBESIZ\);/, "stok belgesi: magazadaSubesiz ile aynı kural");
  const katalog = read("src/server/perakende/katalog.ts");
  const kapi = katalog.slice(katalog.indexOf("export async function kapi("));
  assert.ok(kapi.indexOf("if (magazadaSubesiz(kisi)) throw new UserError(KATALOG_SUBESIZ);") > 0, "katalog kapısı şubesizi reddeder");
  assert.ok(kapi.indexOf("magazadaSubesiz(kisi)") < kapi.indexOf("subeOku(db, subeId)"), "katalog: şube okunmadan");
  const sayfa = read("src/app/panel/magaza/sayim/kapi.tsx");
  assert.match(sayfa, /if \(magazadaSubesiz\(me\)\) return \{ acik: false, me, dil, neden: "subesiz" \};/);
  assert.ok(sayfa.indexOf("magazadaSubesiz(me)") < sayfa.indexOf("isTuruOf(sube.businessType)"), "sayfa kapısı: şubenin türüne bakılmadan");
  assert.match(read("src/app/panel/magaza/urunler/ortak.tsx"), /const k = await magazaKapisi\(yetenek\);\n\s+if \(!k\.acik\) return k;/, "Ürünler ve Ürün bul aynı kapıdan");
  // Boş durumun iki dilli metni
  for (const dil of ["tr", "en"] as const) {
    assert.ok(sayimMetinleri(dil).subesiz.length > 20 && urunMetinleri(dil).subesiz.length > 20, dil);
    assert.notEqual(sayimMetinleri(dil).subesiz, sayimMetinleri(dil).tumuSecili);
  }
  assert.match(sayimMetinleri("en").subesiz, /^Your account has no branch/);
  assert.match(sayimMetinleri("tr").subesiz, /^Hesabınızda şube yok/);
  assert.match(read("src/app/panel/magaza/sayim/kapi.tsx"), /neden === "subesiz" \? m\.subesiz/);
  assert.match(read("src/app/panel/magaza/urunler/ortak.tsx"), /neden === "subesiz" \? m\.subesiz/);
});

test("magazadaSubesiz: yönetici değil ve şubesi yok", () => {
  assert.equal(magazadaSubesiz({ role: "staff", branchId: null }), true);
  assert.equal(magazadaSubesiz({ role: "staff" }), true);
  assert.equal(magazadaSubesiz({ role: "staff", branchId: "" }), true);
  assert.equal(magazadaSubesiz({ role: "staff", branchId: "nairobi" }), false);
  assert.equal(magazadaSubesiz({ role: "manager", branchId: "nairobi" }), false);
  assert.equal(magazadaSubesiz({ role: "manager", branchId: null }), true, "şubesiz müdürün oturumu zaten yok");
  assert.equal(magazadaSubesiz({ role: "admin", branchId: null }), false);
});

// ---------------------------------------------------------------- Menü

const tuzla: BranchRow = { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"], country: "TR", currency: "TRY", businessType: "kafe", locale: "tr" };
const marina: BranchRow = { ...tuzla, id: "marina", name: "Marina", sortOrder: 1, features: ["siparis", "garson", "yemek_karti", "site"] };
const nairobi: BranchRow = { ...tuzla, id: "nairobi", name: "Nairobi", sortOrder: 4, features: ["barkod", "varyant", "stok", "iade", "mobilpara"], country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" };
// İzmir'de İç depolar açık (Depolar ve Depo transferi menüde), Nairobi'de kapalı (ikisi yok)
const izmir: BranchRow = { ...tuzla, id: "izmir", name: "İzmir Mağaza", sortOrder: 5, features: ["barkod", "stok", "icdepo", "etiket"], businessType: "perakende", sector: "ev_yasam" };
const mombasaKafe: BranchRow = { ...tuzla, id: "mombasa", name: "Mombasa Kafe", sortOrder: 6, features: ["yemek_karti"], country: "KE", currency: "KES", locale: "en" };
const KUTUK = [tuzla, marina, nairobi, izmir, mombasaKafe];

/** Kenar çubuğunun yaptığı (sidebar.tsx): ağaç, alt menü, palet; `subesiz` layout'tan, menünün özellikleri ondan süzülür */
function menuOf(scope: string, role: (typeof ROLLER)[number], subesiz = false) {
  const features = menuOzellikleri(BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, KUTUK)), subesiz);
  const tip = kapsamSubeTipi(scope, KUTUK);
  const para = kapsamParaBirimi(scope, KUTUK);
  const agac = navTreeFor(role, features, tip).flatMap((n) => [n.href, ...(n.children?.map((c) => c.href) ?? [])]).filter((h): h is string => !!h);
  const alt = [false, true].flatMap((assistant) => bottomNavFor(role, { assistant, features, tip, para }).map((i) => i.href ?? ""));
  const allowed = (i: NavItem) => i.roles.includes(role) && screenFeatureOn(i.href, features, tip) && ekranParadaAcik(i.href, para);
  const palet = paletSayfalari(allowed).map((i) => i.href);
  return { agac, alt, palet };
}

test("menü: TRY ve KES mağazasında mağaza öğesinin rolü tablonun ekran satırıyla aynı (ağaç ve palet)", () => {
  const magazaOgeleri = [...NAV_TREE.flatMap((n) => [...(n.href ? [n] : []), ...(n.children ?? [])]), ...MAGAZA_PALETI].filter((i) => i.href && magazaEkraniMi(i.href)) as { href: string; roles: readonly string[] }[];
  assert.ok(magazaOgeleri.length >= 10, "ağaçta ve palette mağaza öğeleri");
  for (const o of magazaOgeleri) {
    const satir = MAGAZA_YETKI_TABLOSU.find((x) => x.tur === "ekran" && x.yol === o.href);
    assert.ok(satir, `${o.href}: tabloda ekran satırı`);
    for (const [i, r] of ROLLER.entries()) assert.equal(o.roles.includes(r), izinli(satir, MAGAZA_KISILERI[i]), `${o.href} · ${r}`);
  }
  for (const scope of ["nairobi", "izmir"]) {
    for (const [i, r] of ROLLER.entries()) {
      const m = menuOf(scope, r);
      for (const satir of MAGAZA_YETKI_TABLOSU.filter((x) => x.tur === "ekran" && magazaOgeleri.some((o) => o.href === x.yol))) {
        const acik = izinli(satir, MAGAZA_KISILERI[i]) && ((!depoEkraniMi(satir.yol!) && satir.yol !== MAGAZA_ETIKET_YOLU) || scope === "izmir");
        assert.equal(m.agac.includes(satir.yol!) || m.palet.includes(satir.yol!), acik, `${scope} · ${r} · ${satir.id}`);
      }
      assert.equal(m.alt[0], "/panel/magaza/sayim", `${scope} · ${r}: alt menünün ilk hücresi Sayım`);
    }
  }
});

test("menü: şubesiz kişide mağaza öğesi yok (ağaç, alt menü, palet); kafede ve Tümü'de menü aynı", () => {
  for (const scope of ["nairobi", "izmir"]) {
    for (const r of ["staff", "manager"] as const) {
      const m = menuOf(scope, r, true);
      for (const href of [...m.agac, ...m.alt, ...m.palet]) assert.equal(magazaEkraniMi(href), false, `${scope} · ${r}: ${href}`);
      // Kafenin ve günün öğeleri yerinde (yalnız mağaza öğeleri düşer)
      const tam = menuOf(scope, r);
      assert.deepEqual(m.agac, tam.agac.filter((h) => !magazaEkraniMi(h)), `${scope} · ${r}: ağaç`);
      assert.deepEqual(m.palet, tam.palet.filter((h) => !magazaEkraniMi(h)), `${scope} · ${r}: palet`);
    }
  }
  for (const scope of ["tuzla", "marina", "mombasa", ALL_BRANCHES])
    for (const r of ROLLER) assert.deepEqual(menuOf(scope, r, true), menuOf(scope, r), `${scope} · ${r}: kafede ve Tümü'de şubesizlik menüyü değiştirmez`);
  // Menünün özellikleri: şubesizde yalnız stok düşer (mağaza ekranlarının kapısı), şubelide liste aynı dizi
  const ozellik = ["barkod", "stok", "iade"] as const;
  assert.deepEqual(menuOzellikleri(ozellik, true), ["barkod", "iade"]);
  assert.equal(menuOzellikleri(ozellik, false), ozellik);
  assert.equal(screenFeatureOn("/panel/magaza/sayim", menuOzellikleri(["stok"], false), nairobi), true);
  assert.equal(screenFeatureOn("/panel/magaza/sayim", menuOzellikleri(["stok"], true), nairobi), false);
  // Stok özelliğine bağlı tek öğe mağaza ekranları: başka hiçbir ekran stoğu istemez
  for (const n of [...NAV_TREE.flatMap((x) => [...(x.href ? [x] : []), ...(x.children ?? [])]), ...MAGAZA_PALETI].filter((i) => i.href && !magazaEkraniMi(i.href)) as { href: string }[])
    assert.equal(screenFeatureOn(n.href, ["stok"], nairobi), screenFeatureOn(n.href, [], nairobi), `${n.href}: stok özelliğine bağlı değil`);
});

test("alt menü (Karar 7): tablonun hücreleri bottomNavFor'la aynı; mağazada boş hücre yok, şubesizde mağaza hücresi yok", () => {
  /** Kenar çubuğunun alt menüsü (sidebar.tsx › BottomNav): etiketler */
  const alt = (scope: string, role: Parameters<typeof bottomNavFor>[0], subesiz: boolean, assistant: boolean) => {
    const features = menuOzellikleri(BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, KUTUK)), subesiz);
    return bottomNavFor(role, { assistant, features, tip: kapsamSubeTipi(scope, KUTUK), para: kapsamParaBirimi(scope, KUTUK) });
  };
  for (const [scope, alan] of [
    ["izmir", "try"],
    ["nairobi", "kes"],
  ] as const) {
    for (const k of ["yonetici", "mudur", "personel"] as const) {
      const { role } = MAGAZA_KISI_ORNEGI[k];
      const ad = (assistant: boolean) =>
        alt(scope, role, false, assistant)
          .map((i) => i.label)
          .join(", ");
      assert.equal(MAGAZA_ALT_MENUSU[k][alan], role === "admin" ? `${ad(false)} (asistanla: ${ad(true)})` : ad(false), `${scope} · ${k}`);
      for (const assistant of [false, true]) {
        const items = alt(scope, role, false, assistant);
        // Boş hücre yok: hücre sayısı rolün hücre sayısı (ızgara öğe sayısı kadar), her hücrenin adı ve işi var; Sayım ilk hücrede
        assert.equal(items.length, BOTTOM_NAV[role].length, `${scope} · ${k} · asistan ${assistant}: hücre sayısı`);
        for (const i of items) assert.ok(i.label && (i.href || i.action || i.id === "menu"), `${scope} · ${k}: ${i.id} boş`);
        assert.equal(items[0].href, "/panel/magaza/sayim", `${scope} · ${k}: Sayım ilk hücrede`);
        assert.equal(new Set(items.map((i) => i.id)).size, items.length, `${scope} · ${k}: aynı hücre iki kez yok`);
      }
    }
    // Bugün iki para biriminde de mağazanın alt menüsünde (Karar 5: KES'te parasız)
    for (const r of ROLLER) assert.ok(alt(scope, r, false, false).some((i) => i.href === "/panel/bugun"), `${scope} · ${r}: Bugün alt menüde`);
    // Şubesiz kişi (seçicide mağaza yok; seçmiş olsa da): mağaza hücresi yok, kalan hücreler boş değil
    for (const r of ["staff", "manager"] as const) {
      const items = alt(scope, r, true, false);
      assert.ok(items.length > 0, `${scope} · ${r}: şubesizde alt menü var`);
      for (const i of items) assert.equal(!!i.href && magazaEkraniMi(i.href), false, `${scope} · ${r}: şubesizde mağaza hücresi ${i.href}`);
    }
    assert.match(MAGAZA_ALT_MENUSU.subesiz[alan], /^mağaza hücresi yok/);
  }
  // Belgedeki hâli: başlık, ayraç, dört kişi
  const md = altMenuTablosuMarkdown().split("\n");
  assert.equal(md.length, 2 + MAGAZA_KISILERI.length);
  assert.equal(md[0], "| Kişi | Türk lirası mağaza | Yabancı para birimli mağaza (KES) |");
  for (const [i, k] of MAGAZA_KISILERI.entries()) assert.equal(md[i + 2], `| ${MAGAZA_KISI_ADI[k]} | ${MAGAZA_ALT_MENUSU[k].try} | ${MAGAZA_ALT_MENUSU[k].kes} |`);
});

test("menü: layout şubesizliği ve seçicinin şubelerini kenar çubuğuna verir", () => {
  const layout = read("src/app/panel/layout.tsx");
  assert.match(layout, /const subesiz = magazadaSubesiz\(user\);/);
  assert.match(layout, /const branches = kabukSubeleri\(branch\.branches, user, branch\.locked \? branch\.scope : null\);/);
  assert.match(layout, /branch=\{\{ scope: istemciSecimi\(branch\.scope\), branches, locked: branch\.locked, companyWide, subesiz, kapsamIpucu: [^\n]* \}\}/);
  const sidebar = read("src/components/panel/sidebar.tsx");
  assert.match(sidebar, /const features = branch \? menuOzellikleri\(BRANCH_FEATURE_IDS\.filter\(\(f\) => featureInScope\(f, branch\.scope, branch\.branches\)\), \(branch\.subesiz \?\? false\) \|\| \(!!kapsam && tumuMu\(branch\.scope\)\)\) : undefined;/);
  // Ağaç, palet, kayıt araması ve alt menü aynı `features`'ı kullanır (başka özellik listesi yok)
  assert.equal((sidebar.match(/BRANCH_FEATURE_IDS\.filter/g) ?? []).length, 1, "kenar çubuğunda tek özellik listesi");
  assert.match(sidebar, /features=\{features\}/, "alt menü aynı listeyi alır");
});

// ---------------------------------------------------------------- Şubesiz kuralı (a–d)

test("kural a: mağaza ya da yurt dışı şubesinin hesabı şubesiz kalamaz; kafe personeli bugünkü gibi", () => {
  assert.equal(subesizKalamaz(nairobi), true);
  assert.equal(subesizKalamaz(izmir), true, "TR perakende");
  assert.equal(subesizKalamaz(mombasaKafe), true, "yurt dışı kafe");
  assert.equal(subesizKalamaz(tuzla), false);
  assert.equal(subesizKalamaz({}), false, "profilsiz: kafe, TR");
  const subeler = KUTUK;
  // Düzenleme
  assert.equal(subesizHesapRet({ role: "staff", branchId: null, onceki: nairobi, subeler }), subesizKalamazMetni("Nairobi"));
  assert.equal(subesizHesapRet({ role: "staff", branchId: null, onceki: izmir, subeler }), subesizKalamazMetni("İzmir Mağaza"));
  const nairobiPasif: BranchRow = { ...nairobi, active: false };
  assert.equal(subesizHesapRet({ role: "staff", branchId: null, onceki: nairobiPasif, subeler }), subesizKalamazMetni("Nairobi"), "pasif şube de");
  assert.equal(subesizHesapRet({ role: "staff", branchId: null, onceki: tuzla, subeler }), null, "kafe personeli şubesiz yapılır");
  assert.equal(subesizHesapRet({ role: "staff", branchId: null, onceki: null, subeler }), null, "zaten şubesiz");
  assert.equal(subesizHesapRet({ role: "staff", branchId: "tuzla", onceki: nairobi, subeler }), null, "başka şubeye taşınır");
  assert.equal(subesizHesapRet({ role: "admin", branchId: null, onceki: nairobi, subeler }), null, "yönetici şubesiz");
  // Yeni hesap
  assert.equal(subesizHesapRet({ role: "staff", branchId: null, subeler }), null, "kafe şubesi varken şubesiz personel açılır");
  assert.equal(subesizHesapRet({ role: "staff", branchId: null, subeler: [nairobi, izmir, { ...tuzla, active: false }] }), SUBESIZ_YENI_HESAP);
  assert.equal(subesizHesapRet({ role: "staff", branchId: "nairobi", subeler: [nairobi] }), null);
  assert.match(subesizKalamazMetni("Nairobi"), /^Nairobi mağaza ya da yurt dışı şubesi: hesabı şubesiz kalamaz/);
  // Eylemde: userBranch kuralı çağırır (yeni hesapta önceki yok, düzenlemede kişinin şimdiki şubesi)
  const ayar = read("src/server/actions/settings.ts");
  assert.match(ayar, /const ret = subesizHesapRet\(\{ role, branchId: null, onceki, subeler: branches \}\);\n\s+if \(ret\) throw new UserError\(ret\);/);
  assert.match(ayar, /const branch = await userBranch\(me, data\.role, data\.branchId, before\.branchId\);/);
  assert.match(ayar, /const branch = await userBranch\(me, data\.role, data\.branchId \?\? null\);/);
  // Ekranda ipucu yalnız mağaza ya da yurt dışı şubesi varken (kafede alan aynı)
  const ekran = turkceKaynak("src/app/panel/kullanicilar/users-client.tsx");
  assert.match(ekran, /: magaza \? "[^"]*Bütün şubeler: kişi şubeyi kendisi seçer\. Mağaza ve yurt dışı şubeleri Bütün şubeler'e girmez/);
  assert.match(read("src/app/panel/kullanicilar/page.tsx"), /\.\.\.\(subesizKalamaz\(b\) \? \{ subesizKalamaz: true as const \} : \{\}\)/);
});

test("kabuk: kafeye kilitli hesabın sayfa verisinde mağaza ve yurt dışı şubesi yok; üst çubuğundaki ad aynı; öbürlerinde seçicinin listesi", () => {
  for (const role of ["manager", "staff"] as const) {
    const liste = kabukSubeleri(KUTUK, { role }, "tuzla");
    assert.deepEqual(liste.map((b) => b.id), ["tuzla", "marina"], role);
    assert.equal(topBarBranchLabel("tuzla", liste), topBarBranchLabel("tuzla", KUTUK));
    assert.deepEqual(kabukSubeleri(KUTUK, { role }, "nairobi").map((b) => b.id), ["nairobi"]);
  }
  assert.equal(kabukSubeleri(KUTUK, { role: "admin" }, null), KUTUK);
  assert.deepEqual(kabukSubeleri(KUTUK, { role: "staff" }, null), seciciSubeleri(KUTUK, { role: "staff" }, null));
});

test("kural b: kilitsiz personelin seçicisi mağaza ve yurt dışı şubesini göstermez; mağazaya kilitli hesap yalnız kendi şubesini görür; yönetici ve kafeye kilitli hesap aynı", () => {
  const kafe = seciciSubeleri(KUTUK, { role: "staff" }, null).map((b) => b.id);
  assert.deepEqual(kafe, ["tuzla", "marina"]);
  for (const [kisi, kilit] of [
    [{ role: "admin" as const }, null],
    [{ role: "manager" as const }, "marina"],
    [{ role: "staff" as const }, "tuzla"],
    [null, null],
  ] as const)
    assert.equal(seciciSubeleri(KUTUK, kisi, kilit), KUTUK, `${kisi?.role ?? "oturumsuz"} · ${kilit}`);
  // Mağaza ve yurt dışı şubesi (Türkiye'nin mağazası dahil): kafelerin ve öbür mağazanın adı ve kimliği yok
  for (const [role, kilit] of [["manager", "nairobi"], ["staff", "nairobi"], ["manager", "izmir"], ["staff", "mombasa"]] as const)
    assert.deepEqual(seciciSubeleri(KUTUK, { role }, kilit).map((b) => b.id), [kilit], `${role} · ${kilit}`);
  assert.equal(magazaKilidi(KUTUK, "nairobi"), true);
  for (const kilit of ["tuzla", "marina", "yok", null]) assert.equal(magazaKilidi(KUTUK, kilit), false, String(kilit));
  const kapsam = read("src/server/branch-scope.ts");
  assert.equal((kapsam.match(/parseBranchScope\([^;]*await secilebilirSubeler\(branches, locked\)\)/g) ?? []).length, 2, "çerez ve adres seçimi");
  assert.match(read("src/server/actions/branches.ts"), /const secim = parseBranchScope\(scope, seciciSubeleri\(await listBranches\(\), me, kilit\)\);/);
});

test("kural b, \"Tümü\" ve yazım: kilitsiz personelin göremediği şubeler; yazım ve kayıt kapısı o şubeleri reddeder (KP-56 incelemesi)", () => {
  // Göremediği şubeler seçicinin süzdükleri: kilitsiz personelde mağaza ve yurt dışı şubesi (yurt dışı kafe dahil)
  assert.deepEqual(gorunmeyenSubeler(KUTUK, { role: "staff" }, null), ["nairobi", "izmir", "mombasa"]);
  for (const [kisi, kilit] of [
    [{ role: "admin" as const }, null],
    [{ role: "manager" as const }, "marina"],
    [{ role: "staff" as const }, "tuzla"],
    [null, null],
  ] as const)
    assert.deepEqual(gorunmeyenSubeler(KUTUK, kisi, kilit), [], `${kisi?.role ?? "oturumsuz"} · ${kilit}`);
  // Mağazaya kilitli hesapta öbür şubelerin hepsi gizli
  assert.deepEqual(gorunmeyenSubeler(KUTUK, { role: "manager" }, "nairobi"), KUTUK.map((b) => b.id).filter((id) => id !== "nairobi"));
  assert.equal(gorunmeyenSubeyeYazilmazMetni("İzmir Mağaza"), "İzmir Mağaza mağaza ya da yurt dışı şubesi; hesabınız bu şubeye bağlı değil, yazamazsınız");
  assert.equal(gorunmeyenSubeninKaydiMetni("Nairobi"), "Bu kayıt Nairobi şubesinin; hesabınız bu şubeye bağlı değil");
  // Sunucu: tek yardımcı (gorunurSubeler) kütüğü, görünür şubeleri, gizlileri ve kilidi aynı okumadan verir
  const kapsam = read("src/server/branch-scope.ts");
  assert.match(kapsam, /return \{ kutuk, subeler: seciciSubeleri\(kutuk, kisi, kilit\), gizli: gorunmeyenSubeler\(kutuk, kisi, kilit\), kilit \};/);
  // Formun şubesi: göremediği şube önce reddedilir, formun kuralı görebildiği şubelerle çalışır
  const form = kapsam.slice(kapsam.indexOf("export async function formBranch(raw: string | null | undefined, kind: FormBranchKind"));
  assert.match(form, /if \(gorunmeyenSubeRet\(g, raw, "yazim"\)\) throw new UserError\([^\n]+\);\n\s+const \{ subeler: known, kilit: lock \} = g;/);
  // Kimlikle açılan kayıt: göremediği şube (mağazanın hesabına şubenin adı söylenmez), sonra kilitli personelin kuralı
  assert.match(kapsam, /const ret = \(dil: Dil\) => gorunmeyenSubeRet\(g, branchId, "kayit", dil\) \?\? otherBranchError\(branchId, g\.kutuk, g\.kilit, dil\);/);
});

test("kural b, şube sorusu: kasa, vardiya ve stok sayfalarının \"Hangi şubenin …?\" sorusu kişinin görebildiği şubelerle (KP-56 artığı)", () => {
  // Sayfaların kurduğu liste: görünen kütük (seciciSubeleri) → kasalar (kasa: toplamaSubeleri; vardiya ve sayım: tillBranches)
  const sorulan = (rows: readonly BranchRow[], kisi: { role: "admin" | "manager" | "staff" } | null, kilit: string | null, liste = tillBranches) => liste(seciciSubeleri(rows, kisi, kilit)).map((b) => b.id);
  const sorulur = (ids: readonly string[], scope: string) => ids.length > 1 && !ids.includes(scope);
  // Şubesiz personel: iki kafe ve mağazalar varken yalnız kafelerin düğmesi; tek kafe ve Türk lirası mağaza varken soru yok
  assert.deepEqual(sorulan(KUTUK, { role: "staff" }, null), ["tuzla", "marina"]);
  assert.deepEqual(sorulan(KUTUK, { role: "staff" }, null, toplamaSubeleri), ["tuzla", "marina"]);
  const tekKafe = [tuzla, izmir];
  assert.deepEqual(sorulan(tekKafe, { role: "staff" }, null), ["tuzla"]);
  assert.equal(sorulur(sorulan(tekKafe, { role: "staff" }, null), ALL_BRANCHES), false, "tek kafe + TRY mağaza: soru yok, sayfa kafeyle açılır");
  assert.equal(sorulur(sorulan(tekKafe, { role: "staff" }, null, toplamaSubeleri), ALL_BRANCHES), false, "kasa da");
  assert.equal(defaultTill(ALL_BRANCHES, [...seciciSubeleri(tekKafe, { role: "staff" }, null)]), "tuzla", "Tahmini stok: tek görünen kasa açılır");
  // Yönetici ile kafeye kilitli müdür ve personel bugünkü gibi (liste kütüğün kendisi)
  assert.deepEqual(sorulan(tekKafe, { role: "admin" }, null), ["tuzla", "izmir"]);
  assert.equal(sorulur(sorulan(tekKafe, { role: "admin" }, null), ALL_BRANCHES), true, "yönetici: mağazanın düğmesi bugünkü gibi");
  assert.equal(defaultTill(ALL_BRANCHES, [...seciciSubeleri(tekKafe, { role: "admin" }, null)]), null, "yönetici: Tahmini stok bugünkü gibi sorar");
  assert.deepEqual(sorulan(KUTUK, { role: "manager" }, "marina"), sorulan(KUTUK, { role: "admin" }, null));
  // Mağazaya kilitli müdür ve personel: yalnız kendi şubesi (soru yok)
  assert.deepEqual(sorulan(KUTUK, { role: "manager" }, "izmir"), ["izmir"]);
  assert.deepEqual(sorulan(KUTUK, { role: "staff" }, "tuzla"), sorulan(KUTUK, { role: "admin" }, null));
  // Kafe (Tuzla ve Marina) bugünkü gibi: mağaza yokken herkesin listesi aynı
  for (const kisi of [{ role: "admin" as const }, { role: "staff" as const }, null]) assert.deepEqual(sorulan([tuzla, marina], kisi, null), ["tuzla", "marina"]);
  // Kaynak: sayfalar listeyi gorunurSubeler'in görünen kütüğünden kurar, şube sorusu ve "birden çok kasa" o listeyle
  const kasa = read("src/app/panel/kasa/page.tsx");
  const icerik = kasa.slice(kasa.indexOf("async function CashContent("));
  assert.match(icerik, /const \[scope, g\] = await Promise\.all\(\[currentBranchScope\(\), gorunurSubeler\(\)\]\);\n\s+const branches = g\.kutuk;\n(?:\s+\/\/.*\n)+\s+const tills = toplamaSubeleri\(g\.subeler\);\n\s+const many = tills\.length > 1;/);
  const vardiya = read("src/app/panel/vardiya/page.tsx");
  assert.match(vardiya, /const \[scope, g\] = await Promise\.all\(\[currentBranchScope\(\), gorunurSubeler\(\)\]\);\n\s+const lock = g\.kilit;\n\s+const physical = shiftBranches\(g\.subeler\);/);
  for (const [yol, ekran] of [
    ["src/app/panel/sayim/page.tsx", '"/panel/sayim"'],
    ["src/app/panel/sayim/eldeki/page.tsx", "STOCK_LEDGER_PATH"],
    ["src/app/panel/sayim/gecmis-donem/page.tsx", "STOCK_PERIOD_PATH"],
    ["src/app/panel/sayim/mal-girisi/page.tsx", "STOCK_ENTRY_PATH"],
  ]) {
    const sayfa = read(yol);
    assert.match(sayfa, /gorunurSubeler\(\)/, yol);
    // Sorulan şubeler: görünen kütükte ekranın açık olduğu şubeler (sayfanın kapısıyla aynı kural)
    assert.ok(sayfa.includes(`const tills = ekranAcikSubeler(${ekran}, g.subeler);`), `${yol}: soru ekranın açık olduğu şubelerle`);
    assert.doesNotMatch(sayfa, /tillBranches\(branches\)/, `${yol}: kütüğün tamamıyla soru yok`);
  }
  // Stok sayımı'nın şube adı ve stok değerinin kipi görünen kasaların sayısıyla (bugünkü gibi; yalnız soru süzülür)
  assert.match(read("src/app/panel/sayim/page.tsx"), /const gorunen = tillBranches\(g\.subeler\);\n\s+const branchLabel = gorunen\.length > 1 \? branch\.name : null;/);
  assert.match(read("src/app/panel/sayim/mal-girisi/page.tsx"), /const transferTargets = admin \? tillBranches\(g\.subeler\)\.filter\(/);
  assert.match(read("src/app/panel/sayim/tahmini/page.tsx"), /const pick = await pickStockBranch\(undefined, \{ ekran: STOCK_ESTIMATE_PATH \}\);/);
  assert.match(read("src/server/data/stock-estimate.ts"), /const sorulan = opts\.ekran && !tillBranches\(branches\)\.some\(\(b\) => b\.id === scope\) \? ekranAcikSubeler\(opts\.ekran, branches\) : branches;\n\s+const id = defaultTill\(scope, sorulan\);/);
  // Kafe ekranı olan stok sayfalarında mağaza kimsenin sorusunda yok (yönetici dahil), kafeler hep var (kapının kuralı)
  const sayimAcik = (rows: readonly BranchRow[]) => tillBranches(rows).filter((b) => screenFeatureOn("/panel/sayim", branchFeatures(b), b, b.currency)).map((b) => b.id);
  assert.deepEqual(sayimAcik([tuzla, marina, nairobi, izmir]), ["tuzla", "marina"]);
  assert.deepEqual(sayimAcik([tuzla, izmir]), ["tuzla"], "tek kafe + TRY mağaza: yöneticide de soru yok");
  for (const yol of ["/panel/sayim/eldeki", "/panel/sayim/gecmis-donem", "/panel/sayim/mal-girisi", "/panel/sayim/tahmini"])
    assert.equal(screenFeatureOn(yol, branchFeatures(izmir), izmir, izmir.currency), false, `${yol} mağazada kapalı`);
  assert.match(read("src/server/data/stock-estimate.ts"), /const \[scope, kutuk\] = await Promise\.all\(\[currentBranchScope\(\), listBranches\(db\)\]\);\n\s+const branches = await gorunurKutuk\(kutuk\);\n/);
  assert.match(read("src/server/branch-scope.ts"), /export async function gorunurKutuk\(branches: readonly BranchRow\[\]\): Promise<readonly BranchRow\[\]> \{\n\s+return seciciSubeleri\(branches, \(await kapsamliKisi\(\)\) \?\? \(await requestUser\(\)\), await lockedBranch\(branches\)\);/);
  // Seçici bileşenine dokunulmaz: listeyi sayfa verir
  assert.doesNotMatch(read("src/components/panel/branch-chooser.tsx"), /seciciSubeleri|gorunurSubeler/);
});

test("kural c: pasif mağaza ya da yurt dışı şubesinin personeli oturumsuz (müdürün emsali); kafe personeli bugünkü gibi", () => {
  const p = (branchActive: boolean | null, b: { country?: string; businessType?: string }, role = "staff", branchId: string | null = "x") => ({
    role,
    branchId,
    branchActive,
    branchCountry: b.country ?? null,
    branchBusinessType: b.businessType ?? null,
  });
  assert.equal(personelSubesiKapali(p(false, { country: "KE", businessType: "perakende" })), true);
  assert.equal(personelSubesiKapali(p(false, { country: "TR", businessType: "perakende" })), true);
  assert.equal(personelSubesiKapali(p(false, { country: "KE", businessType: "kafe" })), true);
  assert.equal(personelSubesiKapali(p(false, { country: "TR", businessType: "kafe" })), false, "kafe: kilit kalkar");
  assert.equal(personelSubesiKapali(p(true, { country: "KE", businessType: "perakende" })), false, "açık şube");
  assert.equal(personelSubesiKapali(p(null, {})), false, "şube satırı yok");
  assert.equal(personelSubesiKapali(p(false, { country: "KE", businessType: "perakende" }, "staff", null)), false, "şubesiz");
  assert.equal(personelSubesiKapali(p(false, { country: "KE", businessType: "perakende" }, "manager")), false, "müdür kendi kuralında");
  assert.equal(managerWithoutBranch({ role: "manager", branchId: "x", branchActive: false }), true, "emsal");
  assert.match(read("src/server/auth/dal.ts"), /if \(managerWithoutBranch\(u\)\) return null;\n(?:\s+\/\/.*\n)+\s+if \(personelSubesiKapali\(u\)\) return null;/);
  assert.match(read("src/server/actions/auth.ts"), /if \(personelSubesiKapali\(hesap\)\) \{\n\s+await refund\(user\.id, deviceId\);\n\s+return fail\(PERSONEL_SUBESI_KAPALI\);/);
  assert.match(PERSONEL_SUBESI_KAPALI, /^Hesabınızın şubesi kapalı/);
  assert.match(read("src/server/notify/reachable.ts"), /'staff' and exists \(select 1 from \$\{s\.branches\} where \$\{s\.branches\.id\} = \$\{s\.users\.branchId\} and \$\{s\.branches\.active\} = false and \(\$\{s\.branches\.country\} <> \$\{VARSAYILAN_ULKE\} or \$\{s\.branches\.businessType\} <> 'kafe'\)\)/);
});

test("kural d: şube kurulumu şubesiz personel hesabını mağaza ve yurt dışı şubesine bağlar; kafede dokunmaz", () => {
  assert.equal(kurulumHesabiBaglanir({ role: "staff", branchId: null }, nairobi), true);
  assert.equal(kurulumHesabiBaglanir({ role: "staff", branchId: null }, izmir), true);
  assert.equal(kurulumHesabiBaglanir({ role: "staff", branchId: null }, tuzla), false, "kafe: bugünkü gibi");
  assert.equal(kurulumHesabiBaglanir({ role: "staff", branchId: "nairobi" }, nairobi), false, "zaten bağlı");
  assert.equal(kurulumHesabiBaglanir({ role: "admin", branchId: null }, nairobi), false);
  assert.equal(kurulumHesabiBaglanir(null, nairobi), false);
  assert.match(read("src/server/actions/branches.ts"), /if \(kurulumHesabiBaglanir\(existing, tip\)\) \{/);
});
