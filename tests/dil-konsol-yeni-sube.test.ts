// Yönetim konsolu › Yeni şube sihirbazı iki dilde (docs/DIL.md): sayfa, yedi adım, özet, hatalar, bildirimler ve sunucunun
// retleri. Türkçesi ekran çevrilmeden önceki çizimle aynı (tests/fixtures/para-altin/dil-konsol-yeni-sube), İngilizcesinde
// Türkçe söz kalmaz; yazılan veri olduğu gibi. Gönderilen girdi ve hatada gidilen alan dile bağlı değildir: yeni şubenin
// varsayılanları açanın dilini izlemez (veritabanında tests/dil-konsol-yeni-sube-db.test.ts).
//
// Çalıştırma: npx tsx --test tests/dil-konsol-yeni-sube.test.ts

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { ilkPersonelHatasi } from "../src/lib/asilpos/kasa-acilis";
import { featureLabel, isBranchFeature } from "../src/lib/branch-features";
import { BRANCH_ID_MAX, branchIdError } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { cozHata } from "../src/lib/dil/hata";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { SILINENLERDE_CAKISMA } from "../src/lib/sube-silme";
import * as sihirbaz from "../src/lib/sube-sihirbazi";
import * as tipi from "../src/lib/sube-tipi";
import { okunanSozler } from "./helpers/kafe-sozu";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { dokun, SUNUCU_RETLERI, yeniSubeDurumlari, yeniSubeSayfasi, yeniSubeTaklitleri, type Durum, type Sihirbaz } from "./helpers/yeni-sube-cizimleri";

yeniSubeTaklitleri();

/** Kırmızı hata satırları */
const hatalar = (html: string) => [...html.matchAll(/text-bad[^>]*>([^<]+)</g)].map((m) => m[1].replace(/&#x27;/g, "'"));
/** Metniyle saklanan durumlar; öbürlerinin özeti ve hataları */
const METINLI = ["başlangıç", "mağaza", "hepsi dolu, franchise", "Kenya kapalı"];

describe("Yeni şube sihirbazı: Türkçesi aynı", () => {
  let tr: Record<string, Durum>;
  before(async () => {
    tr = await yeniSubeDurumlari("tr");
  });

  test("Türkçe çizim, bildirimler, gönderilen girdi ve gidilen alan ekran çevrilmeden önceki gibi", () => {
    altin(
      "dil-konsol-yeni-sube/sihirbaz",
      Object.fromEntries(
        Object.entries(tr).map(([ad, { html, ...kalan }]) => {
          const { ozet, metin } = turkceIz(html);
          return [ad, { ozet, hatalar: hatalar(html), ...kalan, ...(METINLI.includes(ad) ? { metin } : {}) }];
        }),
      ),
    );
  });

  test("Türkçe sayfa: başlık, açıklama ve sekmenin adı ekran çevrilmeden önceki gibi", async () => {
    const { html, baslik } = await yeniSubeSayfasi("tr");
    altin("dil-konsol-yeni-sube/sayfa", { baslik, ...turkceIz(html) });
  });
});

const { ALAN } = sihirbaz;
const turkce = (metin: string) => turkceKalanlar(metin, TURKCE_ASCII);
/** Okunan sözler, HTML kaçışları çözülmüş */
const okunan = (html: string) => okunanSozler(html).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
/** Bir adımın paneli: işaretinden sonraki adımın işaretine dek */
const adim = (html: string, id: string) => {
  const i = html.indexOf(`data-wizard-step="${id}"`);
  assert.ok(i >= 0, id);
  const j = html.indexOf("data-wizard-step=", i + 20);
  return okunan(html.slice(html.lastIndexOf("<", i), j < 0 ? undefined : html.lastIndexOf("<", j)));
};
const icerir = (metin: string, sozler: readonly string[]) => assert.deepEqual(sozler.filter((s) => !metin.includes(s)), [], metin);

describe("Yeni şube sihirbazı: İngilizcesi", () => {
  let tr: Record<string, Durum>;
  let en: Record<string, Durum>;
  before(async () => {
    tr = await yeniSubeDurumlari("tr");
    en = await yeniSubeDurumlari("en");
  });

  test("hiçbir adımda, hatada ve bildirimde Türkçe söz kalmaz", () => {
    // "hepsi": yazılan kimlik (veri)
    const kalan = Object.entries(en).flatMap(([ad, d]) => [okunan(d.html).replaceAll(" hepsi ", " "), ...d.bildirimler.map((b) => b.metin)].flatMap((s) => turkce(s).map((t) => `${ad}: "${t}" … ${s.slice(Math.max(0, s.indexOf(t) - 40), s.indexOf(t) + 40)}`)));
    assert.deepEqual([...new Set(kalan)], []);
  });

  test("gönderilen girdi, gidilen alan ve hata sayısı dile bağlı değil", () => {
    for (const ad of Object.keys(tr)) {
      assert.deepEqual(en[ad].gonderilen, tr[ad].gonderilen, ad);
      assert.deepEqual(en[ad].gidilen, tr[ad].gidilen, ad);
      assert.equal(hatalar(en[ad].html).length, hatalar(tr[ad].html).length, ad);
      assert.deepEqual(en[ad].bildirimler.map((b) => b.tur), tr[ad].bildirimler.map((b) => b.tur), ad);
    }
  });

  test("adımların İngilizcesi", () => {
    const kafe = en.kafe.html;
    const magaza = en["mağaza"].html;
    const dolu = en["hepsi dolu, franchise"].html;
    icerir(adim(kafe, "tip"), ["What kind of branch are you opening?", "Branch type", "Café", "Table service, bills, bar and kitchen; like today’s branches.", "Retail", "Home and living", "Grocery", "Fashion", "Soon"]);
    icerir(adim(kafe, "ulke"), ["Which country is the branch in?", "Turkey", "Turkish lira (TRY). Prices include VAT (KDV); decimals are shown.", "Kenya", "Kenyan shilling (KES). Prices include VAT; decimals aren’t shown.", "Branch language", "Default from the country: Turkish."]);
    icerir(adim(magaza, "ulke"), ["Default from the country: English."]);
    icerir(adim(kafe, "kimlik"), ["The branch’s name and receipt", "Branch name", "Lower-case letters, digits and hyphens.", "Opening day", "Receipt (optional)", "Business name", "Receipt header", "Harbour"]);
    icerir(adim(magaza, "kimlik"), ["This branch needs a business name and a receipt header: the till prints them on the receipt."]);
    assert.doesNotMatch(adim(magaza, "kimlik"), /\(optional\)/);
    icerir(adim(kafe, "ozellik"), ["What should be on in this branch?", "Features for this branch type (Café); the recommended ones are already on.", "1 feature on", "Back to recommended", "Table calls", "Meal cards and delivery platforms", "On", "Off"]);
    icerir(adim(magaza, "ozellik"), ["Features for this branch type (Home and living);", "features on", "Turns on once the till has it:", "Works today", "Sales and payment", "Mobile money (M-Pesa)", "Store credit (turns on once the till has it)"]);
    icerir(adim(dolu, "sahiplik"), ["Who runs the branch?", "Company-owned", "You run the branch.", "Franchise", "Owner’s name", "Owner’s email", "No invitation is sent to the owner", "Robin", "robin@ornek.com"]);
    icerir(adim(kafe, "kasa"), ["Till and first staff", "Till software", "AsilPOS", "Card terminal rate (%)", "Branch email", "First staff (optional)", "Owner: name", "Manager: PIN", "Barista: name", "Barista: language"]);
    icerir(adim(magaza, "kasa"), ["Cashier: name", "Cashier: PIN", "Cashier: language"]);
    assert.doesNotMatch(adim(magaza, "kasa"), /Barista/);
    icerir(adim(dolu, "ozet"), [
      "Is everything right?", "Retail › Home and living", "Kenyan shilling (KES)", "Turkish", "Harbour Home Pier 4", "2027-02-01", "Franchise", "Robin", "2%", "harbour@ornek.com", "Owner: Alex, Cashier: Sam",
      "The till is set up with this branch’s profile", "Admins who see all branches see the new branch right away", "‘Admins of this branch’",
    ]);
    assert.doesNotMatch(adim(dolu, "ozet"), /Turkish lira branches/, "yabancı para birimli şubede lira cümlesi yok");
    icerir(adim(kafe, "ozet"), ["could see all Turkish lira branches", "Empty: the setup link is sent later", "The till asks for the PINs itself", "Meal cards and delivery platforms"]);
    icerir(adim(en["mağaza, özelliksiz"].html, "ozet"), ["None"]);
    icerir(adim(en["başlangıç"].html, "ozet"), ["Not chosen", "Not entered"]);
    icerir(adim(en["oran boş"].html, "ozet"), ["?%"]);
    icerir(adim(en["Kenya kapalı"].html, "ulke"), ["Soon", "Opens once the panel is ready for this country’s currency."]);
  });

  test("düğmeler, özet ve bildirimler", () => {
    icerir(okunan(en["başlangıç"].html), ["Type", "Country and language", "Identity", "Features", "Ownership", "Till and staff", "Review", "Cancel", "Next", "The till asks", "Summary"]);
    icerir(okunan(en["mağaza, adım 2"].html), ["Back", "Next"]);
    icerir(okunan(en["mağaza, adım 7"].html), ["Open branch", "Type and country: edit"]);
    icerir(okunan(en["hepsi dolu, franchise"].html), ["Open branch and send setup", "2 people"]);
    icerir(okunan(en["açılıyor"].html), ["Opening…"]);
    assert.deepEqual(en["açıldı"].bildirimler, [{ tur: "success", metin: "Harbour opened" }]);
  });

  test("hatalar İngilizce, alanında ve rolün adıyla", () => {
    const hata = (ad: string) => hatalar(en[ad].html);
    assert.deepEqual(hata("tip seçilmedi"), ["Choose the branch type"]);
    assert.deepEqual(hata("kimlik: hepsi boş"), ["Branch name is required", "Branch ID is required", "This branch needs a business name", "This branch needs a receipt header"]);
    assert.deepEqual(hata("kimlik: aynı ad ve kimlik"), ["A branch with this name already exists", "A branch with this ID already exists"]);
    assert.deepEqual(hata("kimlik: Silinenler'deki ad ve kimlik"), ["A branch in Deleted branches has this name: restore it or delete it for good first", "A branch in Deleted branches has this ID: restore it or delete it for good first"]);
    assert.deepEqual(hata("kimlik: uzun"), ["The branch name can have at most 60 characters", "The branch ID can have at most 24 characters", "The business name can have at most 60 characters", "The address can have at most 200 characters", "The receipt header can have at most 300 characters"]);
    assert.deepEqual(hata("özellik: başka şubede"), ["Karaoke is on in North; turn it off there first (only one branch can have it)"]);
    assert.deepEqual(hata("sahiplik: ad yok"), ["Enter the franchise owner’s name", "The email address isn’t valid"]);
    assert.deepEqual(hata("kasa: oran çok"), ["The card terminal rate can be at most 10%"]);
    assert.deepEqual(hata("personel, kafe: ad yok"), ["Barista: enter a name"]);
    assert.deepEqual(hata("personel, mağaza: ad yok"), ["Cashier: enter a name"]);
    assert.deepEqual(hata("personel: patron ve müdür"), ["Owner: the PIN must be 4 to 6 digits"]);
    assert.deepEqual(hata("personel, kafe: PIN aynı"), ["The three PINs must all be different"]);
  });

  test("sayfa: başlık, açıklama, dönüş düğmesi ve sekmenin adı", async () => {
    const { html, baslik } = await yeniSubeSayfasi("en");
    const metin = okunan(html);
    assert.deepEqual(baslik, { absolute: "New branch · Management console" });
    icerir(metin, ["Branches and tills", "New branch", "Open the branch in seven short steps", "What kind of branch are you opening?"]);
    assert.deepEqual(turkce(metin), []);
  });
});

describe("Yeni şube sihirbazı: dil form açıkken değişir", () => {
  const kutu = (html: string, id: string) => /value="([^"]*)"/.exec(/<input[^>]*>/.exec(html.slice(html.lastIndexOf("<", html.indexOf(` id="${id}"`))))![0])?.[1];
  const ac = (w: Sihirbaz) => (w.git(6), w.bitir());

  test("yazılan POS oranı aynı sayı kalır, yeni dilin yazımıyla görünür", async () => {
    for (const [ilk, sonra, yazilan, gorunen] of [["tr", "en", "1,5", "1.5"], ["en", "tr", "1.5", "1,5"]] as const) {
      const d = await dokun(ilk, (w) => (w.tip("kafe"), w.yaz(ALAN.ad, "Harbour"), w.yaz(ALAN.oran, yazilan), w.dilDegis(sonra), ac(w)));
      assert.equal(kutu(d.html, ALAN.oran), gorunen, ilk);
      assert.deepEqual(d.gonderilen.map((g) => g.posRate), [0.015], ilk);
    }
    // Okunamayan yazım olduğu gibi kalır
    assert.equal(kutu((await dokun("tr", (w) => (w.tip("kafe"), w.yaz(ALAN.oran, "abc"), w.dilDegis("en")))).html, ALAN.oran), "abc");
  });

  test("aynı oran iki dilde aynı kaydedilir; İngilizcede virgüllü yazım sorulur", async () => {
    const gonder = async (dil: Dil, oran: string) => dokun(dil, (w) => (w.tip("kafe"), w.yaz(ALAN.ad, "Harbour"), w.yaz(ALAN.oran, oran), ac(w)));
    assert.deepEqual((await gonder("tr", "2,75")).gonderilen, (await gonder("en", "2.75")).gonderilen);
    // Türkçe okunsa binlik ayraçlı 2750 olurdu
    assert.deepEqual((await gonder("en", "2.750")).gonderilen.map((g) => g.posRate), [0.0275]);
    const virgul = await gonder("en", "1,5");
    assert.deepEqual([virgul.gonderilen, hatalar(virgul.html)], [[], ["Write the card terminal rate as a percentage, with a dot for decimals (e.g. 2.5)"]]);
  });

  test("ekrandaki hata ve sunucunun reddi yeni dilde yazılır", async () => {
    const eksik = (w: Sihirbaz) => (w.tip("kafe"), w.git(2), w.ileri());
    assert.deepEqual(hatalar((await dokun("tr", (w) => (eksik(w), w.dilDegis("en")))).html), ["Branch name is required", "Branch ID is required"]);
    assert.deepEqual(hatalar((await dokun("en", (w) => (eksik(w), w.dilDegis("tr")))).html), ["Şube adı gerekli", "Şube kimliği gerekli"]);
  });
});

describe("Yeni şube sihirbazı: kuralların cümleleri", () => {
  test("sunucunun reddi İngilizce gelince de aynı alana gider ve Türkçesine döner", () => {
    for (const ret of SUNUCU_RETLERI) {
      const en = cozHata(ret, "en");
      assert.notEqual(en, ret, ret);
      assert.deepEqual(turkce(en), [], en);
      assert.equal(sihirbaz.retTurkcesi(en), ret, en);
      assert.equal(sihirbaz.sunucuHatasiAlani(en), sihirbaz.sunucuHatasiAlani(ret), en);
    }
    assert.equal(sihirbaz.retTurkcesi("Some other sentence"), "Some other sentence");
    assert.equal(sihirbaz.sunucuHatasiAlani("Some other sentence"), null);
  });

  test("paylaşılan kuralların her reddinin İngilizcesi var", () => {
    const personel = [
      [],
      [{ rol: "garson", ad: "A", pin: "4821" }],
      ...["patron", "mudur", "kasiyer"].flatMap((rol) => [
        [{ rol, ad: "", pin: "4821" }],
        [{ rol, ad: "A".repeat(41), pin: "4821" }],
        ...["12", "2468", "5555"].map((pin) => [{ rol, ad: "Sam", pin }]),
        [{ rol, ad: "Sam", pin: "4821" }, { rol, ad: "Alex", pin: "7395" }],
      ]),
      [{ rol: "patron", ad: "Sam", pin: "4821" }, { rol: "mudur", ad: "Alex", pin: "4821" }],
    ].map((l) => ilkPersonelHatasi(l));
    const kimlik = ["", "a".repeat(BRANCH_ID_MAX + 1), "9a", "hepsi"].map((id) => branchIdError(id));
    const tip = [
      ...tipi.ULKE_KODLARI.flatMap((u) => [tipi.subeAcilamazMetni(u), tipi.ulkeCevrilemezMetni(u)]),
      tipi.sektorHatasi("kafe", "market"),
      ...[null, "yok", "market", "giyim"].map((s) => tipi.sektorHatasi("perakende", s)),
      ...tipi.OZELLIK_KATALOGU.map((o) => tipi.ozellikSecimiHatasi({ businessType: o.tipler.kafe ? "perakende" : "kafe", sector: o.tipler.kafe ? "ev_yasam" : null }, [o.id])),
      tipi.ozellikSecimiHatasi({}, ["site"]),
    ];
    for (const ret of [...personel, ...kimlik, ...tip, SILINENLERDE_CAKISMA("ad"), SILINENLERDE_CAKISMA("kimlik")]) {
      assert.ok(ret, "her örnek bir ret");
      const en = cozHata(ret, "en");
      assert.notEqual(en, ret, ret);
      assert.deepEqual(turkce(en), [], en);
    }
  });

  test("dil verilen işlevler: Türkçesi varsayılan, İngilizcesi kayıttakiyle aynı", () => {
    for (const u of tipi.ULKE_KODLARI) {
      assert.equal(tipi.subeAcilamazMetni(u, "tr"), tipi.subeAcilamazMetni(u));
      assert.equal(tipi.subeAcilamazMetni(u, "en"), cozHata(tipi.subeAcilamazMetni(u), "en"));
      assert.equal(tipi.ulkeCevrilemezMetni(u, "en"), cozHata(tipi.ulkeCevrilemezMetni(u), "en"));
    }
    assert.equal(tipi.sektorHatasi("perakende", "market", "en"), "The Grocery sector isn’t open yet");
    assert.deepEqual(["tr", "en"].map((d) => sihirbaz.personelEtiketi("ev_yasam", "kasiyer", d as Dil)), ["Kasiyer", "Cashier"]);
    assert.deepEqual(["tr", "en"].map((d) => sihirbaz.personelEtiketi("kafe", "kasiyer", d as Dil)), ["Barista", "Barista"]);
    assert.deepEqual(["tr", "en"].map((d) => sihirbaz.paraBirimiAdi("KES", d as Dil)), ["Kenya şilini (KES)", "Kenyan shilling (KES)"]);
    assert.deepEqual([sihirbaz.oranMetni(0.015), sihirbaz.oranMetni(0.015, "en"), sihirbaz.oranOf("1,5"), sihirbaz.oranOf("1.5", "en"), sihirbaz.oranOf("%2")], ["1,5", "1.5", 0.015, 0.015, 0.02]);
  });

  test("ad her yerde aynı: tip kartı ile sektör, özelliğin kartı ile kataloğu, adımlar iki dilde aynı sırada", () => {
    for (const dil of ["tr", "en"] as const) {
      for (const k of sihirbaz.tipKartlari(dil)) assert.equal(k.ad, k.sektor ? tipi.SEKTOR_BILGISI[k.sektor].ad[dil] : tipi.IS_TURU_BILGISI.kafe.ad[dil]);
      for (const o of tipi.OZELLIK_KATALOGU) if (!o.kilitli && isBranchFeature(o.id)) assert.equal(o.ad[dil], featureLabel(o.id, dil));
      assert.deepEqual(sihirbaz.sihirbazAdimlari(dil).map((a) => a.id), sihirbaz.SIHIRBAZ_ADIMLARI.map((a) => a.id));
    }
    assert.equal(sihirbaz.sihirbazAdimlari("tr"), sihirbaz.SIHIRBAZ_ADIMLARI);
    assert.equal(sihirbaz.sihirbazAdimlari("en"), sihirbaz.sihirbazAdimlari("en"), "her çizimde aynı dizi");
    assert.deepEqual(sihirbaz.tipKartlari("tr"), sihirbaz.TIP_KARTLARI);
  });

  test("taslağın varsayılanları dile bağlı değil", () => {
    assert.equal(sihirbaz.BOS_TASLAK.posRate, sihirbaz.oranMetni(0.02, "en"));
    for (const tip of ["kafe", "ev_yasam"] as const)
      for (const ulke of tipi.ULKE_KODLARI) {
        const t = sihirbaz.ulkeSec(sihirbaz.tipSec(sihirbaz.BOS_TASLAK, tip), ulke);
        assert.deepEqual(sihirbaz.sihirbazGirdisi(t, "en"), sihirbaz.sihirbazGirdisi(t, "tr"));
      }
  });
});
