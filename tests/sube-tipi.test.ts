// Şube tipi (KP-2, KP-43; src/lib/sube-tipi.ts): ülke tablosu, iş türü ve sektör kaydı, özellik kataloğu ve özellik
// düzeninin tipe bağlanması (src/lib/branch-features.ts). Kafe şubelerinin (Tuzla, Marina) kayıtlı dizisi, Özellikler
// kartının listesi, kapalı özellik çipleri ve özellik kuralı PR öncesiyle aynı; perakende kimlikleri kafede, kafe
// kimlikleri perakendede görünmez ve yazılamaz.
//
// Çalıştırma: npx tsx --test tests/sube-tipi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  BRANCH_FEATURE_IDS,
  BRANCH_FEATURES,
  branchFeatures,
  featureChangeError,
  featureLabel,
  featureListFor,
  NEW_BRANCH_FEATURES,
  offFeatureLabels,
  parseFeatures,
  withFeature,
} from "../src/lib/branch-features";
import { type BranchRow, DEFAULT_BRANCHES } from "../src/lib/branches";
import {
  acikSektorler,
  ANA_PARA_BIRIMI,
  IS_TURLERI,
  KAFE_OZELLIK_IDS,
  kimlikZorunlu,
  OZELLIK_GRUPLARI,
  OZELLIK_KATALOGU,
  ozellikBilgisi,
  ozellikGrubu,
  ozellikGruplari,
  ozellikSecimiHatasi,
  paraBirimiOf,
  PERAKENDE_OZELLIK_IDS,
  SEKTOR_BILGISI,
  sektorHatasi,
  siraliOzellikler,
  SUBE_ACILABILIR_PARA_BIRIMLERI,
  subeAcilabilir,
  subeAcilamazMetni,
  subeninKatalogu,
  tipKatalogu,
  ulkeCevrilemezMetni,
  ULKE_YAKINDA_NEDENI,
  ULKELER,
  varsayilanProfilde,
  yeniSubeOzellikleri,
} from "../src/lib/sube-tipi";
import { kapiKapaliyken } from "./helpers/para-kapisi";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const BRANCHES: BranchRow[] = DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }));
const ids = (list: readonly { id: string }[]) => list.map((x) => x.id);

const perakende = (id: string, country = "KE", features: string[] = yeniSubeOzellikleri("perakende", "ev_yasam", country)): BranchRow => ({
  id,
  name: id === "nairobi" ? "Nairobi" : id,
  kind: "fiziksel",
  posSource: "asilpos",
  active: true,
  openedOn: null,
  sortOrder: 9,
  features,
  country,
  currency: paraBirimiOf(country),
  businessType: "perakende",
  sector: "ev_yasam",
  locale: "en",
});

test("ülke tablosu: TR TRY tr-TR kesir 2 dil tr, vergi yok; KE KES en-KE kesir 0 dil en, vergi B %16, C %0, A muaf, varsayılan B", () => {
  assert.deepEqual({ ...ULKELER.TR }, { kod: "TR", ad: { tr: "Türkiye", en: "Turkey" }, paraBirimi: "TRY", yerel: "tr-TR", kesir: 2, varsayilanDil: "tr" });
  const ke = ULKELER.KE;
  assert.equal(ke.paraBirimi, "KES");
  assert.equal(ke.yerel, "en-KE");
  assert.equal(ke.kesir, 0);
  assert.equal(ke.varsayilanDil, "en");
  assert.deepEqual(ke.vergi, { varsayilan: "B", kodlar: [{ kod: "B", oran: 16 }, { kod: "C", oran: 0 }, { kod: "A", oran: 0, muaf: true }] });
  // Para birimi ülkeden; tanınmayan ya da boş ülke TR (bugünkü şubeler)
  assert.equal(paraBirimiOf("TR"), "TRY");
  assert.equal(paraBirimiOf("KE"), "KES");
  assert.equal(paraBirimiOf(null), "TRY");
  assert.equal(paraBirimiOf("XX"), "TRY");
});

test("para birimi kapısı: şube Türkiye'de (TRY) ve Kenya'da (KES) açılır; listede olmayan para birimli ülke yakında", () => {
  // KES P9'da girdi: "Tümü" ayrımı (P4), ekran dışı çıktılar (P6) ve Kasa raporu, Bugün, zil, gün sonu (P8) yabancı
  // para birimli şubeyi taşıyor. Ana para birimi değişmedi
  assert.equal(ANA_PARA_BIRIMI, "TRY");
  assert.deepEqual([...SUBE_ACILABILIR_PARA_BIRIMLERI], ["TRY", "KES"]);
  assert.equal(subeAcilabilir("TR"), true);
  assert.equal(subeAcilabilir("KE"), true);
  assert.equal(subeAcilabilir("XX"), false, "tanınmayan ülke açılmaz");
  assert.equal(subeAcilabilir(null), false);
  assert.equal(ULKELER.KE.paraBirimi, "KES");
  assert.ok(yeniSubeOzellikleri("perakende", "ev_yasam", "KE").includes("mobilpara"), "Kenya kataloğunda M-Pesa");
  // Mekanizma ileride eklenecek para birimi için durur: listede olmayan para birimli ülke açılmaz (kapı daraltılarak;
  // tests/helpers/para-kapisi.ts). Ret metni ülke adı ve para birimiyle tek cümle; "iki para birimi" demez
  return kapiKapaliyken(() => {
    assert.deepEqual([...SUBE_ACILABILIR_PARA_BIRIMLERI], ["TRY"]);
    assert.equal(subeAcilabilir("KE"), false);
    assert.equal(subeAcilabilir("TR"), true);
    assert.equal(subeAcilamazMetni("KE"), "Kenya şubesi henüz açılamıyor: panel bu ülkenin para birimine (KES) hazır olunca açılacak.");
    assert.equal(ulkeCevrilemezMetni("KE"), "Şubenin ülkesi henüz Kenya yapılamıyor: panel bu ülkenin para birimine (KES) hazır olunca yapılabilecek.");
    assert.equal(ULKE_YAKINDA_NEDENI, "Panel bu ülkenin para birimine hazır olunca açılır.");
  }).then(() => assert.deepEqual([...SUBE_ACILABILIR_PARA_BIRIMLERI], ["TRY", "KES"], "kapı eski hâline döndü"));
});

test("iş türü ve sektör: kafe ve perakende; perakendede yalnız ev ve yaşam seçilebilir, market ve giyim yakında", () => {
  assert.deepEqual([...IS_TURLERI], ["kafe", "perakende"]);
  assert.deepEqual(acikSektorler("perakende"), ["ev_yasam"]);
  assert.deepEqual(acikSektorler("kafe"), []);
  assert.equal(SEKTOR_BILGISI.market.acik, false);
  assert.equal(SEKTOR_BILGISI.giyim.acik, false);
  assert.equal(sektorHatasi("kafe", null), null);
  assert.equal(sektorHatasi("kafe", "ev_yasam"), "Kafede sektör seçilmez");
  assert.equal(sektorHatasi("perakende", "ev_yasam"), null);
  assert.equal(sektorHatasi("perakende", null), "Sektör seçin");
  assert.equal(sektorHatasi("perakende", "uydurma"), "Sektör tanınmadı");
  assert.match(sektorHatasi("perakende", "market") ?? "", /henüz açılmadı/);
  assert.match(sektorHatasi("perakende", "giyim") ?? "", /henüz açılmadı/);
});

test("katalog: kafe bugünkü beş kimlikten ibaret; perakende ev ve yaşam yirmi dört kimlik; her kimlik bir kez, iki dilli ad ve tek cümle açıklama", () => {
  assert.deepEqual([...KAFE_OZELLIK_IDS], ["karaoke", "siparis", "garson", "yemek_karti", "site"]);
  assert.deepEqual(ids(tipKatalogu("kafe", null, "TR")), ["karaoke", "siparis", "garson", "yemek_karti", "site"], "kafeye yeni kimlik eklenmez");
  // Yemek kartı ve platformlar Türkiye'ye özel (KP-10): ülkesi TR olmayan kafede katalogda yok
  assert.deepEqual(ids(tipKatalogu("kafe", null, "KE")), KAFE_OZELLIK_IDS.filter((i) => i !== "yemek_karti"));
  assert.equal(PERAKENDE_OZELLIK_IDS.length, 24);
  // İç depolar sona eklenir (kayıtlı dizinin sırası); şubeler arası aktarım ayrı kimlik olarak sırada kalır
  assert.equal(PERAKENDE_OZELLIK_IDS.at(-1), "icdepo");
  assert.equal(ozellikBilgisi("transfer")?.durum, "sirada");
  assert.deepEqual(ids(tipKatalogu("perakende", "ev_yasam", "KE")), [...PERAKENDE_OZELLIK_IDS]);
  // M-Pesa yalnız Kenya'da
  assert.deepEqual(ids(tipKatalogu("perakende", "ev_yasam", "TR")), PERAKENDE_OZELLIK_IDS.filter((i) => i !== "mobilpara"));
  // Kafe ile perakende kimlikleri ayrı; sektörsüz ya da kapalı sektörlü perakendenin kataloğu boş
  assert.ok(!KAFE_OZELLIK_IDS.some((i) => (PERAKENDE_OZELLIK_IDS as readonly string[]).includes(i)));
  assert.deepEqual(tipKatalogu("perakende", null, "KE"), []);
  assert.deepEqual(tipKatalogu("perakende", "market", "KE"), []);
  assert.equal(new Set(ids(OZELLIK_KATALOGU)).size, OZELLIK_KATALOGU.length);
  for (const o of OZELLIK_KATALOGU) {
    assert.ok(o.ad.tr && o.ad.en, o.id);
    assert.ok(o.aciklama.endsWith(".") && o.aciklama.length <= 160, o.id);
    assert.ok(o.durum === "var" || o.durum === "sirada", o.id);
    assert.ok(Object.keys(o.tipler).length > 0, o.id);
  }
  // Kafe satırlarının adı ve açıklaması bugünkü Özellikler kartınınki
  for (const f of BRANCH_FEATURES) {
    const o = OZELLIK_KATALOGU.find((x) => x.id === f.id)!;
    assert.equal(o.ad.tr, f.label);
    assert.equal(o.aciklama, f.description);
  }
  // Var olanlar: kafenin beşi ve mağaza kasasında çalışanlar (barkod KP-15a, renk ve ebat: ürünün grup kodu ve kasada öbür çeşitler, stok KP-16a, mal kabul KP-49, sayım KP-48,
  // iade KP-17a, M-Pesa işlem koduyla elle, başka POS'tan kart KP-41, müşteri kaydı, hediye fişi KP-36) ile panelin bastığı etiket (KP-52); öbürleri sırada (K-07)
  assert.deepEqual(OZELLIK_KATALOGU.filter((o) => o.durum === "var").map((o) => o.id), [
    ...KAFE_OZELLIK_IDS,
    "barkod",
    "varyant",
    "stok",
    "malkabul",
    "sayim",
    "iade",
    "mobilpara",
    "haricikart",
    "musteri",
    "hediyefisi",
    "etiket",
    "icdepo",
  ]);
  // Mağaza kredisi sırada; iade yalnız iadeyi söyler (değişim ve kredi sahibin kararı, S-04)
  assert.equal(ozellikBilgisi("magazakredisi")?.durum, "sirada");
  assert.doesNotMatch(`${ozellikBilgisi("iade")?.ad.tr} ${ozellikBilgisi("iade")?.aciklama}`, /değiş/);
  assert.match(ozellikBilgisi("mobilpara")?.aciklama ?? "", /elle/);
});

test("yeni şubenin özellikleri: kafede bugünkü gibi yalnız yemek kartı; perakende ev ve yaşamda plan §3.4'ün + sütunu; M-Pesa yalnız Kenya", () => {
  assert.deepEqual(yeniSubeOzellikleri("kafe", null, "TR"), [...NEW_BRANCH_FEATURES]);
  assert.deepEqual(yeniSubeOzellikleri("kafe", null, "KE"), [], "yemek kartı Türkiye'ye özel: yabancı kafe yemek kartısız doğar");
  const ke = [
    "barkod",
    "varyant",
    "stok",
    "malkabul",
    "sayim",
    "iade",
    "magazakredisi",
    "mobilpara",
    "haricikart",
    "musteri",
    "kurumsal",
    "siparis_telefon",
    "kampanya",
    "kupon",
    "set",
    "hediyefisi",
    "etiket",
  ];
  assert.deepEqual(yeniSubeOzellikleri("perakende", "ev_yasam", "KE"), ke);
  assert.deepEqual(yeniSubeOzellikleri("perakende", "ev_yasam", "TR"), ke.filter((i) => i !== "mobilpara"));
  // Kenya açılışında pazaryeri, hediye kartı ve sadakat kapalı başlar (plan §3.4); kurye, mağazadan teslim, aktarım isteğe bağlı
  for (const kapali of ["pazaryeri", "hediyekarti", "sadakat", "kurye", "onlineteslim", "transfer", "icdepo"]) assert.ok(!ke.includes(kapali), kapali);
  assert.deepEqual(yeniSubeOzellikleri("perakende", null, "KE"), []);
});

test("seçim kuralı: tipin kataloğunda olmayan ve kilitli kimlik reddedilir; sıra kataloğun sırası", () => {
  const kafe = { businessType: "kafe", country: "TR" };
  const ev = { businessType: "perakende", sector: "ev_yasam", country: "KE" };
  assert.equal(ozellikSecimiHatasi(kafe, ["yemek_karti", "karaoke"]), null);
  assert.match(ozellikSecimiHatasi(kafe, ["barkod"]) ?? "", /Barkodla satış bu şube tipinde yok/);
  assert.match(ozellikSecimiHatasi(kafe, ["site"]) ?? "", /panelden açılamaz/);
  assert.match(ozellikSecimiHatasi(ev, ["yemek_karti"]) ?? "", /bu şube tipinde yok/);
  assert.match(ozellikSecimiHatasi({ ...ev, country: "TR" }, ["mobilpara"]) ?? "", /bu şube tipinde yok/);
  assert.equal(ozellikSecimiHatasi(ev, ["mobilpara", "barkod"]), null);
  assert.deepEqual(siraliOzellikler(ev, ["stok", "barkod", "stok", "yemek_karti"]), ["barkod", "stok"]);
  assert.deepEqual(ids(subeninKatalogu({})), [...KAFE_OZELLIK_IDS], "tipi okunmamış satır kafe");
});

test("varsayılan profil ve kimlik zorunluluğu: TR/TRY/kafe/tr varsayılan; ülkesi TR olmayan ya da perakende şube kimliksiz açılmaz", () => {
  assert.equal(varsayilanProfilde({}), true, "okunmamış alanlar varsayılan");
  assert.equal(varsayilanProfilde({ country: "TR", currency: "TRY", businessType: "kafe", locale: "tr" }), true);
  assert.equal(varsayilanProfilde({ country: "TR", currency: "TRY", businessType: "kafe", locale: "en" }), false);
  assert.equal(varsayilanProfilde({ country: "KE", currency: "KES", businessType: "kafe", locale: "tr" }), false);
  assert.equal(varsayilanProfilde({ country: "TR", currency: "TRY", businessType: "perakende", sector: "ev_yasam", locale: "tr" }), false);
  assert.equal(kimlikZorunlu({}), false);
  assert.equal(kimlikZorunlu({ country: "TR", businessType: "kafe" }), false);
  assert.equal(kimlikZorunlu({ country: "KE", businessType: "kafe" }), true);
  assert.equal(kimlikZorunlu({ country: "TR", businessType: "perakende" }), true);
});

test("özellik düzeni: yeni kimlikler listenin sonunda; kafe şubelerinin dizisi, kartı, çipleri ve kuralı PR öncesiyle aynı", () => {
  assert.deepEqual(BRANCH_FEATURE_IDS.slice(0, 5), ["karaoke", "siparis", "garson", "yemek_karti", "site"]);
  assert.deepEqual(BRANCH_FEATURE_IDS.slice(5), [...PERAKENDE_OZELLIK_IDS]);
  // Tuzla ve Marina: kayıtlı dizi aynı okunur, kartın listesi bugünkü nesne (dört özellik), çip yok
  assert.deepEqual(branchFeatures(BRANCHES[0]), ["karaoke", "siparis", "garson", "yemek_karti", "site"]);
  assert.deepEqual(branchFeatures(BRANCHES[1]), ["siparis", "garson", "yemek_karti", "site"]);
  for (const b of BRANCHES) {
    assert.equal(featureListFor(b), BRANCH_FEATURES, b.id);
    assert.equal(featureListFor({ ...b, businessType: "kafe", country: "TR" }), BRANCH_FEATURES, b.id);
  }
  assert.deepEqual(ids(BRANCH_FEATURES), ["karaoke", "siparis", "garson", "yemek_karti"]);
  assert.deepEqual(offFeatureLabels(BRANCHES[0]), []);
  assert.deepEqual(offFeatureLabels({ ...BRANCHES[1], features: ["siparis"] }), ["Garson çağır", "Yemek kartı ve platformlar"]);
  assert.deepEqual(parseFeatures(["garson", "uydurma", "karaoke"]), ["karaoke", "garson"]);
  assert.deepEqual(withFeature(BRANCHES[1].features, "karaoke", true), ["karaoke", "siparis", "garson", "yemek_karti", "site"]);
  // Kafe şubesinde perakende kimliği yazılamaz (açma da kapatma da); kafe kimliğinin kuralı aynı
  const marina = { ...BRANCHES[1], name: "Marina" };
  const others = BRANCHES.map((b) => ({ ...b }));
  for (const f of PERAKENDE_OZELLIK_IDS) {
    assert.equal(featureChangeError(marina, f, true, others), "Bu özellik bu şube türünde yok", f);
    assert.equal(featureChangeError(marina, f, false, others), "Bu özellik bu şube türünde yok", f);
  }
  assert.match(featureChangeError(marina, "karaoke", true, others) ?? "", /Karaoke Tuzla şubesinde açık; önce oradan kapatın/);
  assert.equal(featureChangeError(marina, "garson", false, others), null);
  assert.equal(featureChangeError(marina, "site", true, others), "Bu özellik panelden değiştirilemez");
  assert.match(featureChangeError(BRANCHES[2], "barkod", true, others) ?? "", /Online kanalın/);
  // Kafe adları bugünkü gibi (site listede yok: kimliği); perakende kimlikleri kataloğun adıyla
  assert.equal(featureLabel("yemek_karti"), "Yemek kartı ve platformlar");
  assert.equal(featureLabel("site"), "site");
  assert.equal(featureLabel("mobilpara"), "Mobil para (M-Pesa)");
});

test("perakende şube: kartın listesi tipin kataloğu (kafe kimliği yok, M-Pesa yalnız Kenya'da); kafe kimliği yazılamaz", () => {
  const ke = perakende("nairobi");
  const list = featureListFor(ke);
  assert.deepEqual(ids(list), [...PERAKENDE_OZELLIK_IDS]);
  assert.ok(!list.some((f) => (KAFE_OZELLIK_IDS as readonly string[]).includes(f.id)));
  assert.deepEqual(ids(featureListFor(perakende("izmir", "TR"))), PERAKENDE_OZELLIK_IDS.filter((i) => i !== "mobilpara"));
  // Kayıtlı dizi aynen okunur (listenin sonundaki kimlikler); kafe varsayılanı (yemek kartı) yok
  assert.deepEqual(branchFeatures(ke), yeniSubeOzellikleri("perakende", "ev_yasam", "KE"));
  const others = [...BRANCHES, ke];
  for (const f of ["karaoke", "siparis", "garson", "yemek_karti"] as const) {
    assert.equal(featureChangeError({ ...ke, name: "Nairobi" }, f, true, others), "Bu özellik bu şube türünde yok", f);
  }
  assert.equal(featureChangeError({ ...ke, name: "Nairobi" }, "pazaryeri", true, others), null);
  assert.equal(featureChangeError({ ...ke, name: "Nairobi" }, "barkod", false, others), null);
  assert.equal(featureChangeError({ ...perakende("izmir", "TR"), name: "İzmir" }, "mobilpara", true, others), "Bu özellik bu şube türünde yok");
  // Kapalı özellik çipleri tipin listesinden (kafe adları görünmez)
  const off = offFeatureLabels(ke);
  assert.ok(off.includes("Pazaryeri") && !off.includes("Garson çağır") && !off.includes("Barkodla satış"), off.join(", "));
});

test("kart ve sunucu tipin listesini kullanır: sayfa featureListFor'u verir, kural tipi okur", () => {
  const card = read("src/app/panel/subeler/[id]/features-card.tsx");
  assert.doesNotMatch(card, /list = /, "liste hep sayfadan, tipiyle ve okuyanın dilinde gelir");
  // Kafe şubesinde grup yok: kart bugünkü düz listeyi aynı kapta, aynı satırla çizer; perakende şubede konu grupları
  assert.match(card, /const gruplar = ozellikGruplari\(list\);/);
  assert.match(card, /<div className="space-y-2 px-5 pb-5">\{list\.map\(satir\)\}<\/div>/);
  assert.match(card, /title=\{gruplar \? <OzellikAdi .* \/> : f\.label\}/);
  assert.equal(ozellikGruplari(featureListFor(BRANCHES[0])), null);
  assert.equal(ozellikGruplari(BRANCH_FEATURES), null);
  assert.match(read("src/app/panel/subeler/[id]/page.tsx"), /heldBy=\{heldBy\} list=\{featureListFor\(branch, dil\)\} \/>/);
  // Sunucu kuralı şubenin tipiyle denetler (setBranchFeatureTx kütüğü tipiyle okur)
  const server = read("src/server/branch-features.ts");
  assert.match(server, /businessType: s\.branches\.businessType,\s*sector: s\.branches\.sector,\s*country: s\.branches\.country,/);
});

test("perakende özellikleri konu gruplarında: her kimlik tam bir grupta; kafe gruplanmaz; liste grupların sırasıyla bölünür", () => {
  const hepsi = OZELLIK_GRUPLARI.flatMap((g) => g.ozellikler);
  assert.deepEqual([...hepsi].sort(), [...PERAKENDE_OZELLIK_IDS].sort(), "her perakende kimliği bir grupta");
  assert.equal(new Set(hepsi).size, hepsi.length, "kimlik iki grupta değil");
  assert.deepEqual(
    OZELLIK_GRUPLARI.map((g) => [g.ad.tr, g.ozellikler.length]),
    [
      ["Satış ve ödeme", 5],
      ["Stok", 6],
      ["İade ve müşteri", 6],
      ["Kampanya", 3],
      ["Sipariş ve teslimat", 4],
    ],
  );
  for (const id of KAFE_OZELLIK_IDS) assert.equal(ozellikGrubu(id), undefined, id);
  assert.equal(ozellikGrubu("musteri")?.id, "iade");
  // Kenya: 24 özellik beş grupta; Türkiye: M-Pesa satırı düşer, Satış ve ödeme grubu kalır
  const ke = ozellikGruplari(featureListFor(perakende("nairobi")))!;
  assert.deepEqual(ke.map((g) => g.grup.id), ["satis", "stok", "iade", "kampanya", "siparis"]);
  assert.deepEqual(ke[0].ozellikler.map((f) => f.id), ["barkod", "varyant", "haricikart", "mobilpara", "hediyefisi"]);
  assert.equal(ke.reduce((n, g) => n + g.ozellikler.length, 0), PERAKENDE_OZELLIK_IDS.length);
  const tr = ozellikGruplari(featureListFor(perakende("izmir", "TR")))!;
  assert.deepEqual(tr[0].ozellikler.map((f) => f.id), ["barkod", "varyant", "haricikart", "hediyefisi"]);
  assert.equal(tr.length, 5);
  // Kafe listesi ve boş liste gruplanmaz (çağıran bugünkü düz listeyi çizer)
  assert.equal(ozellikGruplari([]), null);
  assert.equal(ozellikGruplari([{ id: "barkod" }, { id: "garson" }]), null);
});
