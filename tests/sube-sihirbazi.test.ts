// Şube açma sihirbazının saf mantığı (KP-42; src/lib/sube-sihirbazi.ts): adımların doğrulaması, tipe ve ülkeye göre
// varsayılan özellikler, geri gidince seçimlerin kalması, perakendede "Kasiyer", ve Türkiye'de kafe şubesinde sihirbazın
// createBranch girdisinin kısa formunkiyle ("Hızlı ekle") aynı olması (iki yol aynı kaydı üretir; veritabanında
// tests/sube-tipi-db.test.ts), ve para birimi kapısı: Kenya (KES) P9'dan beri seçilir; listede olmayan para birimli ülke
// "Yakında" kalır, ülke adımı geçmez (mekanizma kapı daraltılarak sınanır: tests/helpers/para-kapisi.ts).
// Çalıştırma: npx tsx --test tests/sube-sihirbazi.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { NEW_BRANCH_FEATURES } from "../src/lib/branch-features";
import { DEFAULT_BRANCHES, epostaGecerli, type BranchRow } from "../src/lib/branches";
import {
  adimHatalari,
  BOS_TASLAK,
  ilkHata,
  kimlikGerekli,
  ozellikDegis,
  ozellikSirada,
  PARA_BIRIMI_ADI,
  personelEtiketi,
  SIHIRBAZ_ADIMLARI,
  sihirbazGirdisi,
  subeGirdisi,
  sunucuHatasiAlani,
  TIP_KARTLARI,
  tipKatalogIds,
  tipSec,
  ulkeSec,
  varsayilanOzellikler,
  zorunluSayac,
  type Taslak,
} from "../src/lib/sube-sihirbazi";
import { SUBE_ACILABILIR_PARA_BIRIMLERI, ulkeOf, yeniSubeOzellikleri } from "../src/lib/sube-tipi";
import { kapiKapaliyken } from "./helpers/para-kapisi";

const ROWS: BranchRow[] = DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }));

/** Türkiye'de kafe şubesi: tip, ad, kimlik; geri kalan her şey varsayılan */
const kafe = (): Taslak => ({ ...tipSec(BOS_TASLAK, "kafe"), name: "Bodrum", id: "bodrum" });

test("yedi adım bu sırayla; tip kartları: kafe ve ev ve yaşam seçilir, market ve giyim yakında", () => {
  assert.deepEqual(
    SIHIRBAZ_ADIMLARI.map((a) => a.id),
    ["tip", "ulke", "kimlik", "ozellik", "sahiplik", "kasa", "ozet"],
  );
  assert.deepEqual(
    TIP_KARTLARI.map((k) => [k.id, k.acik]),
    [
      ["kafe", true],
      ["ev_yasam", true],
      ["market", false],
      ["giyim", false],
    ],
  );
  for (const k of TIP_KARTLARI) {
    assert.ok(k.oneCikanlar.length >= 3 && k.oneCikanlar.length <= 4, k.id);
    assert.doesNotMatch(k.aciklama, /[–—]/, k.id);
  }
  // Yakında tip seçilmez; tipsiz ilk adım geçmez
  assert.equal(tipSec(BOS_TASLAK, "market"), BOS_TASLAK);
  assert.deepEqual(adimHatalari("tip", BOS_TASLAK, ROWS), { tip: "Şubenin tipini seçin" });
  assert.deepEqual(adimHatalari("tip", kafe(), ROWS), {});
});

test("varsayılan özellikler tipten: kafede bugünkü gibi yalnız yemek kartı; ev ve yaşamda tipin önerilenleri, M-Pesa yalnız Kenya", () => {
  assert.deepEqual(kafe().ozellikler, [...NEW_BRANCH_FEATURES]);
  assert.deepEqual(tipKatalogIds(kafe()), ["karaoke", "siparis", "garson", "yemek_karti"], "kafede bugünkü dört özellik; site yok");
  const ev = tipSec(BOS_TASLAK, "ev_yasam");
  assert.deepEqual(ev.ozellikler, yeniSubeOzellikleri("perakende", "ev_yasam", "TR"));
  assert.ok(!ev.ozellikler.includes("yemek_karti") && !ev.ozellikler.includes("mobilpara"));
  assert.ok(ev.ozellikler.includes("barkod") && ev.ozellikler.includes("iade"));
  // Kenya'ya geçince M-Pesa eklenir, dil İngilizce olur; Türkiye'ye dönünce M-Pesa düşer, dil Türkçe
  const ke = ulkeSec(ev, "KE");
  assert.ok(ke.ozellikler.includes("mobilpara"));
  assert.equal(ke.dil, "en");
  assert.deepEqual(ke.ozellikler, varsayilanOzellikler("ev_yasam", "KE"));
  const tr = ulkeSec(ke, "TR");
  assert.ok(!tr.ozellikler.includes("mobilpara"));
  assert.equal(tr.dil, "tr");
  // Kafede seçilemeyen kimlik ve perakendede kafe kimliği adımı geçmez
  assert.match(adimHatalari("ozellik", { ...kafe(), ozellikler: ["barkod"] }, ROWS).ozellik ?? "", /bu şube tipinde yok/);
  assert.match(adimHatalari("ozellik", { ...ev, ozellikler: ["yemek_karti"] }, ROWS).ozellik ?? "", /bu şube tipinde yok/);
  // Karaoke tek şubede: Tuzla'da açıkken yeni şubede açılamaz
  assert.match(adimHatalari("ozellik", ozellikDegis(kafe(), "karaoke", true), ROWS).ozellik ?? "", /Tuzla şubesinde açık/);
  // "Sırada" olan özellik seçilir (notuyla); bugün çalışan değil
  assert.equal(ozellikSirada("kampanya"), true);
  assert.equal(ozellikSirada("barkod"), false, "mağaza kasasında çalışıyor (K-07)");
  for (const id of ["etiket", "hediyefisi"]) assert.equal(ozellikSirada(id), false, `${id}: çalışıyor`);
  assert.equal(ozellikSirada("yemek_karti"), false);
});

test("geri gidince girilenler kaybolmaz: aynı tip ya da ülke yeniden seçilince taslak değişmez; özellik seçimi kalır", () => {
  let t = ozellikDegis(tipSec(BOS_TASLAK, "ev_yasam"), "kurye", true);
  t = { ...t, name: "Nairobi", isletme: "Madame Coco" };
  assert.equal(tipSec(t, "ev_yasam"), t);
  assert.equal(ulkeSec(t, "TR"), t);
  const ke = ulkeSec(t, "KE");
  assert.ok(ke.ozellikler.includes("kurye"), "elle açılan özellik ülke değişince kalır");
  assert.equal(ke.name, "Nairobi");
  // Tip değişince özellikler yeni tipin önerilenlerine döner (başka tipin kimliği taşınmaz)
  // Kenya'da kafe yemek kartısız (Türkiye'ye özel); Türkiye'de bugünkü gibi yemek kartıyla
  assert.deepEqual(tipSec(ke, "kafe").ozellikler, []);
  assert.deepEqual(tipSec(ulkeSec(t, "TR"), "kafe").ozellikler, ["yemek_karti"]);
});

test("kimlik adımı: ad ve kimlik bugünkü kurallarla, tekil; ülkesi TR olmayan ya da perakende şubede işletme adı ve fiş başlığı zorunlu", () => {
  assert.deepEqual(adimHatalari("kimlik", kafe(), ROWS), {}, "Türkiye'de kafe: fiş isteğe bağlı");
  assert.deepEqual(adimHatalari("kimlik", { ...kafe(), name: "", id: "" }, ROWS), { ad: "Şube adı gerekli", kimlik: "Şube kimliği gerekli" });
  assert.equal(adimHatalari("kimlik", { ...kafe(), id: "Bodrum!" }, ROWS).kimlik, "Şube kimliği harfle başlamalı; yalnız küçük harf, rakam ve tire içerebilir");
  assert.equal(adimHatalari("kimlik", { ...kafe(), id: "tuzla" }, ROWS).kimlik, "Bu kimlikte bir şube zaten var");
  assert.equal(adimHatalari("kimlik", { ...kafe(), name: "TUZLA" }, ROWS).ad, "Bu adda bir şube zaten var");
  // "yeni" geçerli bir kimlik (sihirbazın adresi bu yüzden /yonetim/yeni-sube)
  assert.deepEqual(adimHatalari("kimlik", { ...kafe(), id: "yeni" }, ROWS), {});
  const ev = { ...tipSec(BOS_TASLAK, "ev_yasam"), name: "Kadıköy", id: "kadikoy" };
  assert.equal(kimlikGerekli(ev), true);
  assert.equal(kimlikGerekli(ulkeSec(kafe(), "KE")), true, "Kenya'da kafe de");
  assert.equal(kimlikGerekli(kafe()), false);
  assert.deepEqual(adimHatalari("kimlik", ev, ROWS), { isletme: "Bu şubede işletme adı gerekli", fisUst: "Bu şubede fiş başlığı gerekli" });
  assert.deepEqual(adimHatalari("kimlik", { ...ev, isletme: "Madame Coco", fisUst: "Madame Coco\nKadıköy" }, ROWS), {});
});

test("sahiplik ve kasa adımları: franchise'ta sahibin adı; POS oranı, e-posta ve ilk personel bugünkü kurallarla", () => {
  assert.deepEqual(adimHatalari("sahiplik", { ...kafe(), sahiplik: "franchise" }, ROWS), { sahipAdi: "Franchise sahibinin adını yazın" });
  assert.deepEqual(adimHatalari("sahiplik", { ...kafe(), sahiplik: "franchise", sahipAdi: "Ayşe", sahipEposta: "ayse@" }, ROWS), { sahipEposta: "E-posta adresi geçersiz" });
  assert.deepEqual(adimHatalari("kasa", kafe(), ROWS), {}, "boş e-posta ve boş ilk personel geçer");
  assert.equal(adimHatalari("kasa", { ...kafe(), posRate: "20" }, ROWS).oran, "POS oranı en çok %10 olabilir");
  assert.equal(adimHatalari("kasa", { ...kafe(), email: "sube@" }, ROWS).eposta, "E-posta adresi geçersiz");
  const yarim = { ...kafe(), personel: kafe().personel.map((p) => (p.rol === "kasiyer" ? { ...p, ad: "Can" } : p)) };
  assert.match(adimHatalari("kasa", yarim, ROWS).personel!, /^Barista: /, "kafede Barista");
  const evYarim = { ...yarim, ...tipSec(BOS_TASLAK, "ev_yasam"), personel: yarim.personel };
  assert.match(adimHatalari("kasa", evYarim, ROWS).personel!, /^Kasiyer: /, "perakendede Kasiyer");
  assert.equal(personelEtiketi("kafe", "kasiyer"), "Barista");
  assert.equal(personelEtiketi("ev_yasam", "kasiyer"), "Kasiyer");
  assert.equal(personelEtiketi("ev_yasam", "patron"), "Patron");
});

test("e-posta: sihirbaz sunucunun doğrulayıcısını kullanır; sunucunun reddi doğru alana gider", () => {
  // Eski istemci denetiminin (boşluksuz @ ve nokta) geçirip sunucunun (z.email) reddettiği adresler istemcide de geçersiz
  for (const kotu of ["ayse@site.c", "ayşe@site.com", "ayse@site..com", ".ayse@site.com", "ayse@", "a".repeat(195) + "@x.com"]) {
    assert.equal(epostaGecerli(kotu), false, kotu);
    const fr = { ...kafe(), sahiplik: "franchise" as const, sahipAdi: "Ayşe", sahipEposta: kotu };
    assert.deepEqual(adimHatalari("sahiplik", fr, ROWS), { sahipEposta: "E-posta adresi geçersiz" }, kotu);
    assert.equal(adimHatalari("kasa", { ...kafe(), email: kotu }, ROWS).eposta, "E-posta adresi geçersiz", kotu);
  }
  // Sunucu gibi kırpar ve küçük harfe çevirir
  for (const iyi of ["ayse@site.com", "  Ayse.Kaya+sube@Site.COM.TR  ", "sube_1@ornek-alan.net"]) {
    assert.equal(epostaGecerli(iyi), true, iyi);
    assert.deepEqual(adimHatalari("sahiplik", { ...kafe(), sahiplik: "franchise", sahipAdi: "Ayşe", sahipEposta: iyi }, ROWS), {}, iyi);
  }
  // Sunucunun reddi: sahibin e-postası sahibin e-postasına, sahibin adı sahibin adına, şubenin e-postası kasa adımına
  assert.equal(sunucuHatasiAlani("Sahibin e-posta adresi geçersiz"), "sahipEposta");
  assert.equal(sunucuHatasiAlani("Franchise sahibinin adını yazın"), "sahipAdi");
  assert.equal(sunucuHatasiAlani("Sahibin adı en çok 120 karakter"), "sahipAdi");
  assert.equal(sunucuHatasiAlani("E-posta adresi geçersiz"), "eposta");
  assert.equal(sunucuHatasiAlani("Bu e-posta başka bir hesapta kayıtlı; şube için ayrı bir adres yazın"), "eposta");
  assert.equal(sunucuHatasiAlani("Bu adda bir şube zaten var"), "ad");
  assert.equal(sunucuHatasiAlani("Bu kimlikte bir şube zaten var"), "kimlik");
  assert.equal(sunucuHatasiAlani("Sunucu yanıt vermedi"), null);
});

test("bitirmede ilk hata kendi adımında; özetin sayacı zorunlu alanları sayar", () => {
  assert.deepEqual(ilkHata(BOS_TASLAK, ROWS), { adim: "tip", alan: "tip", metin: "Şubenin tipini seçin" });
  assert.deepEqual(ilkHata({ ...kafe(), posRate: "abc" }, ROWS), { adim: "kasa", alan: "oran", metin: "POS oranını yüzde olarak yazın (ör. 2)" });
  assert.equal(ilkHata(kafe(), ROWS), null);
  assert.deepEqual(zorunluSayac(BOS_TASLAK), { dolu: 0, toplam: 3 });
  assert.deepEqual(zorunluSayac(kafe()), { dolu: 3, toplam: 3 });
  assert.deepEqual(zorunluSayac({ ...tipSec(BOS_TASLAK, "ev_yasam"), sahiplik: "franchise" }), { dolu: 1, toplam: 6 });
});

test("Türkiye'de kafe şubesi: sihirbazın girdisi kısa formunkiyle aynı (profil alanı gitmez)", () => {
  const t: Taslak = {
    ...kafe(),
    openedOn: "2027-01-15",
    email: "bodrum@ornek.com",
    personel: kafe().personel.map((p) => (p.rol === "patron" ? { ...p, ad: "Okan", pin: "4821" } : p)),
  };
  const kisa = subeGirdisi({ id: "bodrum", name: "Bodrum", kind: "fiziksel", posSource: "asilpos", openedOn: "2027-01-15", posRate: "2", email: "bodrum@ornek.com", personel: t.personel });
  assert.deepEqual(sihirbazGirdisi(t), kisa);
  assert.deepEqual(kisa, {
    id: "bodrum",
    name: "Bodrum",
    kind: "fiziksel",
    posSource: "asilpos",
    openedOn: "2027-01-15",
    posRate: 0.02,
    email: "bodrum@ornek.com",
    personel: [{ rol: "patron", ad: "Okan", pin: "4821" }],
  });
  // En kısa hâli: yalnız ad ve kimlik
  assert.deepEqual(sihirbazGirdisi(kafe()), subeGirdisi({ id: "bodrum", name: "Bodrum", kind: "fiziksel", posSource: "asilpos", openedOn: "", posRate: "2", email: "", personel: [] }));
  // Varsayılan dışı seçim gider: özellik, dil, franchise, fiş
  assert.deepEqual(sihirbazGirdisi(ozellikDegis(kafe(), "garson", true)).ozellikler, ["garson", "yemek_karti"]);
  assert.equal(sihirbazGirdisi({ ...kafe(), dil: "en" }).dil, "en");
  assert.deepEqual(
    (({ sahiplik, sahipAdi, sahipEposta }) => ({ sahiplik, sahipAdi, sahipEposta }))(sihirbazGirdisi({ ...kafe(), sahiplik: "franchise", sahipAdi: " Ayşe ", sahipEposta: "" })),
    { sahiplik: "franchise", sahipAdi: "Ayşe", sahipEposta: undefined },
  );
  assert.deepEqual(sihirbazGirdisi({ ...kafe(), fisUst: "Bodrum" }).kimlik, { isletme: null, fisUst: "Bodrum", adres: null });
  // Yazılıp silinen sahip bilgisi kendi şubemizde gitmez
  assert.equal("sahipAdi" in sihirbazGirdisi({ ...kafe(), sahipAdi: "Ayşe" }), false);
});

test("Kenya perakende şubesi: ülke, iş türü, sektör ve kimlik gider; dil ve özellikler varsayılansa sunucu ülkeden ve tipten kurar", () => {
  const t: Taslak = {
    ...ulkeSec(tipSec(BOS_TASLAK, "ev_yasam"), "KE"),
    name: "Nairobi",
    id: "nairobi",
    isletme: "Madame Coco Kenya",
    fisUst: "Madame Coco\nNairobi",
  };
  assert.equal(ilkHata(t, ROWS), null);
  const g = sihirbazGirdisi(t);
  assert.equal(g.ulke, "KE");
  assert.equal(g.isTuru, "perakende");
  assert.equal(g.sektor, "ev_yasam");
  assert.equal(g.dil, undefined, "Kenya'nın varsayılan dili (en) gönderilmez");
  assert.equal(g.ozellikler, undefined, "tipin önerilen özellikleri sunucuda da aynı");
  assert.deepEqual(g.kimlik, { isletme: "Madame Coco Kenya", fisUst: "Madame Coco\nNairobi", adres: null });
  assert.equal(g.kind, "fiziksel");
  assert.equal(g.posSource, "asilpos");
  // M-Pesa kapatılınca seçim açıkça gider
  assert.ok(!sihirbazGirdisi(ozellikDegis(t, "mobilpara", false)).ozellikler?.includes("mobilpara"));
});

test("para birimi kapısı: Kenya (KES) seçilir; ülkenin varsayılanları gelir (dil, para birimi, M-Pesa), ülke adımı ve bitirme geçer", () => {
  // KES P9'da açıldı: kapı açmadan Kenya seçilir
  assert.deepEqual([...SUBE_ACILABILIR_PARA_BIRIMLERI], ["TRY", "KES"]);
  const ev: Taslak = { ...tipSec(BOS_TASLAK, "ev_yasam"), name: "Nairobi", id: "nairobi", isletme: "Madame Coco Kenya", fisUst: "Madame Coco\nNairobi" };
  const ke = ulkeSec(ev, "KE");
  assert.equal(ke.ulke, "KE");
  assert.equal(ke.dil, "en", "Kenya'nın dili İngilizce");
  assert.equal(ulkeOf(ke.ulke).paraBirimi, "KES", "para birimi ülkeden (ekranda salt okunur)");
  assert.equal(PARA_BIRIMI_ADI[ulkeOf(ke.ulke).paraBirimi], "Kenya şilini (KES)");
  assert.deepEqual(ke.ozellikler, varsayilanOzellikler("ev_yasam", "KE"));
  assert.ok(ke.ozellikler.includes("mobilpara"), "M-Pesa önerilir");
  assert.ok(tipKatalogIds(ke).includes("mobilpara"));
  assert.equal([ke.tip, ke.name, ke.isletme].join("|"), "ev_yasam|Nairobi|Madame Coco Kenya", "öteki seçimler kalır");
  assert.deepEqual(adimHatalari("ulke", ke, ROWS), {});
  assert.equal(ilkHata(ke, ROWS), null);
  // Kenya'da kafe de seçilir (yemek kartısız, kimlik zorunlu); Türkiye seçilebilir kalır
  const kafeKe = ulkeSec(kafe(), "KE");
  assert.deepEqual([kafeKe.ulke, kafeKe.dil, kafeKe.ozellikler], ["KE", "en", []]);
  assert.equal(kimlikGerekli(kafeKe), true);
  assert.deepEqual(adimHatalari("ulke", ev, ROWS), {});
  assert.equal(ilkHata(ev, ROWS), null, "Türkiye'de ev ve yaşam açılır");
});

test("para birimi kapısı (mekanizma): listede olmayan para birimli ülke seçilmez, taslak başka yoldan o ülkeyle gelse de ülke adımı ve bitirme geçmez; sunucunun reddi ülke adımına", () =>
  // İleride eklenecek para birimi: kapı daraltılarak sınanır (tests/helpers/para-kapisi.ts)
  kapiKapaliyken(() => {
    assert.deepEqual([...SUBE_ACILABILIR_PARA_BIRIMLERI], ["TRY"]);
    const ev: Taslak = { ...tipSec(BOS_TASLAK, "ev_yasam"), name: "Nairobi", id: "nairobi", isletme: "Madame Coco Kenya", fisUst: "Madame Coco\nNairobi" };
    assert.equal(ulkeSec(ev, "KE"), ev, "kapalı ülke seçilmez: taslak değişmez");
    assert.equal(ulkeSec(kafe(), "KE").ulke, "TR");
    // Türkiye seçilebilir kalır; ülke adımı geçer
    assert.deepEqual(adimHatalari("ulke", ev, ROWS), {});
    assert.equal(ilkHata(ev, ROWS), null, "Türkiye'de ev ve yaşam açılır");
    // Adres ya da form oynanarak kapalı ülkeyle gelen taslak: ülke adımı ve bitirme geçmez, hata ülke adımında
    const ke: Taslak = { ...ev, ulke: "KE", dil: "en" };
    const metin = "Kenya şubesi henüz açılamıyor: panel bu ülkenin para birimine (KES) hazır olunca açılacak.";
    assert.deepEqual(adimHatalari("ulke", ke, ROWS), { ulke: metin });
    assert.deepEqual(ilkHata(ke, ROWS), { adim: "ulke", alan: "ulke", metin });
    // Sunucunun iki reddi de (açma ve ülkeyi çevirme) ülke alanına gider
    assert.equal(sunucuHatasiAlani(metin), "ulke");
    assert.equal(sunucuHatasiAlani("Şubenin ülkesi henüz Kenya yapılamıyor: panel bu ülkenin para birimine (KES) hazır olunca yapılabilecek."), "ulke");
    assert.equal(sunucuHatasiAlani("Market sektörü henüz açılmadı"), null, "sektörün reddi ülkeye gitmez");
  }).then(() => {
    // Kapı eski hâline döner: Kenya yine seçilir
    assert.deepEqual([...SUBE_ACILABILIR_PARA_BIRIMLERI], ["TRY", "KES"]);
    assert.equal(ulkeSec(tipSec(BOS_TASLAK, "ev_yasam"), "KE").ulke, "KE");
  }));
