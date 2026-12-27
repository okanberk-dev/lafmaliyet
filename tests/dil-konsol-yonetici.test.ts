// Yönetim konsolu › Yöneticiler ve Yönetici ekle sihirbazı iki dilde (docs/DIL.md): liste, pencereler, parola onayları,
// asıl yöneticinin kartları, e-posta gönderimi, gördüğü şubeler. Türkçesi çevrilmeden önceki çizimle aynı
// (tests/fixtures/para-altin/dil-konsol-yonetici), İngilizcesinde Türkçe söz kalmaz; gönderilen değerler dile bağlı değil.
//
// Çalıştırma: npx tsx --test tests/dil-konsol-yonetici.test.ts

import assert from "node:assert/strict";
import { before, test } from "node:test";

import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { okunanSozler } from "./helpers/kafe-sozu";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { yoneticiEylemleriniTaklitEt, yoneticiMetinleri, yoneticiOlaylari, yoneticiSayfalari, type Sonuc } from "./helpers/yonetici-cizimleri";

yoneticiEylemleriniTaklitEt();

const sonuclar = { tr: {} as Record<string, Sonuc>, en: {} as Record<string, Sonuc> };
let sayfalar: Awaited<ReturnType<typeof yoneticiSayfalari>>;
before(async () => {
  for (const [ad, f] of Object.entries(await yoneticiOlaylari())) for (const dil of ["tr", "en"] as const) sonuclar[dil][ad] = await f(dil);
  sayfalar = await yoneticiSayfalari();
});

/** Metindeki Türkçe sözler, çevresiyle. Gönderenin adresi veridir */
const kalan = (ad: string, metin: string, soz = metin.replaceAll("bildirim@laffogato.net", "Data")) => turkceKalanlar(soz, TURKCE_ASCII).map((t) => `${ad}: "${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);

test("Türkçe çizim, bildirim ve gönderilen değer çevrilmeden önceki gibi", async () => {
  altin("dil-konsol-yonetici/parcalar", Object.fromEntries(Object.entries(sonuclar.tr).map(([ad, { html, ...ek }]) => [ad, { ...turkceIz(html), ...ek }])));
  const { html, baslik } = await sayfalar["Yöneticiler"]("tr");
  const ekle = await sayfalar["Yönetici ekle"]("tr");
  altin("dil-konsol-yonetici/sayfalar", { yoneticiler: { baslik, ...turkceIz(html) }, ekle: { baslik: ekle.baslik, ...turkceIz(ekle.html) } });
  altin("dil-konsol-yonetici/metinler", await yoneticiMetinleri("tr"));
});

/** "Giriş bilgileri" penceresinde kişiye gidecek mesaj */
const MESAJ = /<pre [^>]*>[^<]*<\/pre>/;
/** Sonuçta okunan her söz: çizim, bildirimler, pencerede kalan hata */
const sozu = (r: Sonuc) => [okunanSozler(r.html), ...r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`), r.hata ?? ""].join(" | ");
const en = (ad: string) => {
  assert.ok(sonuclar.en[ad], `böyle bir sahne yok: ${ad}`);
  return sozu(sonuclar.en[ad]);
};

test("İngilizce çizimde, bildirimde ve hatada Türkçe söz kalmaz", () => {
  assert.deepEqual(Object.entries(sonuclar.en).flatMap(([ad, r]) => kalan(ad, sozu({ ...r, html: r.html.replace(MESAJ, "") }))), []);
  // Yeni yöneticiye giden mesaj okuyanın değil onun dilinde (dili seçilmediyse Türkçe)
  const mesajli = Object.entries(sonuclar.en).filter(([, r]) => MESAJ.test(r.html));
  assert.ok(mesajli.length >= 4, `${mesajli.length} sahne`);
  for (const [ad, r] of mesajli) assert.equal(r.html.match(MESAJ)?.[0], sonuclar.tr[ad].html.match(MESAJ)?.[0], ad);
});

test("gönderilen değer ve yazılan veri dile bağlı değil", () => {
  for (const [ad, r] of Object.entries(sonuclar.en)) assert.deepEqual(r.gonderilen, sonuclar.tr[ad].gonderilen, ad);
  // Kişinin ve şubenin adı, e-postası iki dilde aynı sayıda geçer
  const veri = (r: Sonuc) => [...new Set(sozu(r).match(/Person \d+(?! Step)|person\d+@ornek\.com|\b(?:North|South|West|Abroad|Overseas)\b/g) ?? [])].sort();
  for (const [ad, r] of Object.entries(sonuclar.en)) assert.deepEqual(veri(r), veri(sonuclar.tr[ad]), ad);
});

test("sayfa: başlık ve içerik kişinin dilinde, önceden çizilen kabukta söz yok", async () => {
  for (const [ad, baslik] of [["Yöneticiler", "Admins"], ["Yönetici ekle", "Add an admin"]] as const) {
    const s = await sayfalar[ad]("en");
    assert.deepEqual(s.baslik, { absolute: `${baslik} · Management console` });
    assert.deepEqual(kalan(ad, okunanSozler(s.html)), []);
    assert.match(s.html, new RegExp(`<h1[^>]*>${baslik}</h1>`));
    // İskeletin adını ("Yükleniyor") kökteki betik çevirir (docs/DIL.md)
    for (const dil of ["tr", "en"] as const) assert.equal(okunanSozler((await sayfalar[ad](dil)).kabuk).replaceAll("Yükleniyor", "").trim(), "", `${ad} kabuğu (${dil})`);
  }
});

test("liste ve pencereler: İngilizce sözler", () => {
  assert.match(en("liste"), /Admin accounts/);
  for (const s of ["Add an admin", "Make someone an admin", "Primary admin", "The primary admin sees every branch and can’t be limited.", "All branches", "Last sign-in: never", "Invitation expired", "Locked on one device", "2-step on", "2-step off", "Your own account: Asil admin panel › My account"])
    assert.ok(en("liste").includes(s), s);
  assert.match(en("liste, boş"), /No admins/);
  assert.match(en("pencere 4"), /There is a valid reset link \(until 26\.11\.2026 14:30\); a new one cancels it\./);
  assert.match(en("pencere 3"), /There is a valid invitation link \(until 28\.11\.2026 14:30\); a new one cancels it\./);
  assert.match(en("pencere, yeni rol manager"), /The manager sees and runs only this branch\. Required\./);
  assert.match(en("pencere, müdürün şubesi yok"), /Choose the manager’s branch/);
  assert.match(en("pencere, hatalı yk-ad"), /Name is required/);
  assert.match(en("pencere, hatalı yk-eposta"), /Enter a valid email/);
  assert.match(en("pencere, asıl yönetici"), /The primary admin’s email can’t be changed here/);
  assert.match(en("şubeleri değiştir"), /Person 2: branch access/);
  assert.match(en("ekle, eksik alanlar, kısa parola"), /The password must be at least 8 characters/);
  assert.match(en("ver, müdür"), /Person 21 · Manager/);
  assert.match(en("ver, pasif"), /Person 23 · Manager · inactive/);
});

test("parola penceresi ve bildirimler: İngilizce sözler", () => {
  const p = (ad: string) => JSON.parse(sonuclar.en[`soru, ${ad}`].html) as { title: string; description: string; confirmLabel: string };
  for (const ad of ["kilit", "çıkış", "al, müdür", "ver, üç şube", "ekle, davet, tek şube", "şubeler, dar"]) assert.match(p(ad).description, / Enter your own password to confirm\.$/, ad);
  assert.equal(p("kilit").title, "Unlock Person 2’s account?");
  assert.equal(p("al, müdür").title, "Remove Person 2’s admin role?");
  assert.match(p("al, müdür").description, /their role becomes Manager/);
  assert.match(p("ver, üç şube").description, /will become an admin and see only the North, South and West branches/);
  assert.match(p("ekle, davet, tek şube").description, /sees only the North branch/);
  assert.equal(p("şubeler, hepsi").title, "Give access to all branches?");
  assert.match(p("şubeler, dar").description, /Person 2 will see only the South branch\./);
  assert.match(en("soru, ver, bütün şubeler, onaylandı"), /Person 21 is now an admin/);
  assert.match(en("soru, al, müdür, onaylandı"), /Person 2’s role is now Manager/);
  assert.match(en("soru, al, personel, onaylandı"), /Person 2’s role is now Staff/);
  assert.match(en("soru, şubeler, dar, onaylandı"), /Branches saved; Person 2 will need to sign in again\./);
  // Parola hatası İngilizcede de pencerede kalır, pencere kapanmaz
  assert.equal(sonuclar.en["soru, parola hatalı"].hata, "Wrong password");
  assert.equal(sonuclar.en["soru, parola boş"].hata, "Enter your own password for this action");
  for (const ad of ["soru, parola hatalı", "soru, parola boş"]) assert.deepEqual([sonuclar.en[ad].bildirimler, sonuclar.en[ad].html], [[], sonuclar.tr[ad].html], ad);
});

test("saf metinler: İngilizcesi eksiksiz, tekil ve çoğul doğru", async () => {
  const m = await yoneticiMetinleri("en");
  assert.deepEqual(Object.entries(m).flatMap(([ad, v]) => kalan(ad, typeof v === "string" ? v : Object.values(v ?? {}).join(" "))), []);
  assert.equal(m["seçimin adı, üç"], "North, South and West");
  assert.equal(m["seçimin adı, yok"], "no branches");
  assert.equal(m["yalnız şubeleri, bir"], "only the North branch");
  assert.equal(m["yalnız şubeleri, iki"], "only the North and South branches");
  assert.equal(m["yalnız şubeleri, hepsi"], "all branches");
  assert.equal(m["kapanan bağlantı 0"], "");
  assert.match(m["kapanan bağlantı 1"] as string, /1 invitation or password link .* stops working/);
  assert.match(m["kapanan bağlantı 3"] as string, /3 invitation or password links .* stop working/);
  assert.equal(m["kapanan şube 0"], null);
  assert.match(m["kapanan şube 1"] as string, /the only open branch of the admin Person 2:.*they can’t sign in/);
  assert.match(m["kapanan şube 2"] as string, /the only open branch of the admins Person 2 and Person 4:/);
  assert.match(m["parola kodları"] as string, /^Asil admin panel: password recovery codes\nAccount: person1@ornek\.com\n/);
  // Yazılan ad olduğu gibi: Türkçe harfli şube ve kişi adı çevrilmez
  const { kapsamSecimiAdi, sinirlamaGovdesi } = await import("../src/lib/yonetici-kapsami");
  const kutuk = [{ id: "x", name: "Çarşı", active: true, sortOrder: 1, currency: "TRY", deletedAt: null }, { id: "y", name: "İskele", active: true, sortOrder: 2, currency: "TRY", deletedAt: null }] as unknown as Parameters<typeof kapsamSecimiAdi>[1];
  assert.equal(kapsamSecimiAdi({ tur: "secili", subeler: ["y", "x"] }, kutuk, "en"), "Çarşı and İskele");
  assert.match(sinirlamaGovdesi("Şule", "Çarşı", 0, "en"), /^Şule can see all branches now\. If you confirm, they will see only the Çarşı branch;/);
});

test("eylemlerin iletileri: konsolun yöneticilerle ilgili her reddinin İngilizcesi kayıtlı", async () => {
  const { SUBENIN_YONETICILERI, KAPSAM_ALANI, KONSOL_METINLERI } = await import("../src/lib/yonetici-kapsami");
  const { ASIL_ADRES_ALINAMAZ, ASIL_EPOSTA_SABIT, ASIL_YONETICI_ISLERI, yalnizAsilYonetici } = await import("../src/lib/asil-yonetici");
  const { hataIngilizcesi } = await import("../src/lib/dil/hata");
  await import("../src/lib/kullanici-hata-metin");
  const iletiler = [
    ...Object.values(KONSOL_METINLERI),
    KAPSAM_ALANI.SECIN,
    ...(["ZATEN_GORUYOR", "ZATEN_SINIRLI", "KAPALI", "YABANCI"] as const).map((k) => SUBENIN_YONETICILERI[k]),
    ASIL_ADRES_ALINAMAZ,
    ASIL_EPOSTA_SABIT,
    ...(Object.keys(ASIL_YONETICI_ISLERI) as (keyof typeof ASIL_YONETICI_ISLERI)[]).map(yalnizAsilYonetici),
    "Kullanıcı bulunamadı",
    "Geçerli bir e-posta girin",
    "Parola kurtarma kodunu girin",
    "İki parola aynı değil",
  ];
  assert.deepEqual(iletiler.filter((i) => hataIngilizcesi(i) === null), []);
});
