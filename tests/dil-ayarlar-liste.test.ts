// Ayarlar'ın Asistan, Fotoğraftan okuma, Muhasebe paketi, Fatura kategorileri, Hammadde kategorileri, Sayım grupları ve site
// bağlantısı sınaması ile Asistan görüşmeleri sayfası iki dilde (docs/DIL.md). Türkçesi ekran çevrilmeden önceki gibi
// (tests/fixtures/para-altin/dil-ayarlar-liste), İngilizcesinde Türkçe söz kalmaz; kişinin yazdığı adlar olduğu gibi.
//
// Çalıştırma: npx tsx --test tests/dil-ayarlar-liste.test.ts

import assert from "node:assert/strict";
import { before, describe, mock, test } from "node:test";

import type { ComponentProps } from "react";

import { izinKartMetin } from "../src/app/panel/ayarlar/asistan-izinleri-metin";
import { sesMetin } from "../src/lib/asistan-ses/ses-metin";
import { izinMetin } from "../src/lib/assistant/kalici-izin-metin";
import type { Dil } from "../src/lib/dil";
import { cozHata } from "../src/lib/dil/hata";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { ayarCumleleri, ayarKartlari, ayarListeTaklitleri, ayarOlaylari, ayarParcalari, dilBaglami, gorusmeKabugu, gorusmeSayfalari, YAZILAN } from "./helpers/ayar-liste-cizimleri";
import { okunanSozler } from "./helpers/kafe-sozu";
import { sahne } from "./helpers/kanca-sahnesi";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { adi, olaylariKur, parcalariCiz, SIMDI, type Olay, type OlaySonucu } from "./helpers/sube-cizimleri";
import { istemciKancalari } from "./helpers/sunucu-cizimi";

istemciKancalari("/panel/ayarlar");
ayarListeTaklitleri();
// Ağacı çözen yardımcı (coz) çocukları dizi yapar: React'in anahtar uyarısı ekranın değil testin
mock.method(console, "error", () => {});
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

const DILLER = ["tr", "en"] as const;

describe("Ayarlar'ın listeleri ve asistan, fotoğraf, paket kartları: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  type Sayfa = { html: string; baslik: string; okumalar: string[] };
  const kart = {} as Record<Dil, Record<string, string>>;
  const cizim = {} as Record<Dil, Record<string, string>>;
  const olay = {} as Record<Dil, Record<string, OlaySonucu>>;
  const sayfa = {} as Record<Dil, Record<string, Sayfa>>;
  const cumle = {} as Record<Dil, Record<string, unknown>>;
  before(async () => {
    const kartlar = ayarKartlari();
    const p = await ayarParcalari();
    const parca = parcalariCiz(p);
    const o = olaylariKur(p, ayarOlaylari());
    const s = gorusmeSayfalari();
    for (const dil of DILLER) {
      kart[dil] = {};
      for (const [ad, f] of Object.entries(kartlar)) kart[dil][ad] = await f(dil);
      cizim[dil] = Object.fromEntries(Object.entries(parca).map(([ad, f]) => [ad, f(dil)]));
      olay[dil] = {};
      for (const [ad, f] of Object.entries(o)) olay[dil][ad] = await f(dil);
      sayfa[dil] = {};
      for (const [ad, f] of Object.entries(s)) sayfa[dil][ad] = await f(dil);
      cumle[dil] = await ayarCumleleri(dil);
    }
  });
  // İskeletin ortak kabı (Yukleniyor) aynı üç özniteliği başka sırayla yazar; kayıt eski sırayla
  const eskiSira = (html: string) => html.replace(/<div aria-busy="true" aria-label="Yükleniyor" class="([^"]*)">/g, '<div class="$1" aria-busy="true" aria-label="Yükleniyor">');
  const izler = (x: Record<string, string>) => Object.fromEntries(Object.entries(x).map(([ad, html]) => [ad, turkceIz(eskiSira(html))]));

  test("Türkçe kartlar çevrilmeden önceki gibi", () => altin("dil-ayarlar-liste/kartlar", izler(kart.tr)));

  test("Türkçe formlar ve listeler çevrilmeden önceki gibi", () => altin("dil-ayarlar-liste/parcalar", izler(cizim.tr)));

  test("Türkçe Asistan görüşmeleri sayfası ve sekme başlığı çevrilmeden önceki gibi", () =>
    altin("dil-ayarlar-liste/sayfalar", Object.fromEntries(Object.entries(sayfa.tr).map(([ad, x]) => [ad, { baslik: x.baslik, ...turkceIz(eskiSira(x.html)) }]))));

  test("dokununca Türkçe bildirim, pencere ve gönderilen değer çevrilmeden önceki gibi", () =>
    altin("dil-ayarlar-liste/dokunuslar", Object.fromEntries(Object.entries(olay.tr).map(([ad, r]) => [ad, { ...r, html: turkceIz(r.html), pencere: r.pencere && turkceIz(r.pencere) }]))));

  test("Türkçe saf cümleler çevrilmeden önceki gibi", () => altin("dil-ayarlar-liste/cumleler", cumle.tr));

  const kalanlar = (soz: string) => turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
  const bildirim = (r: OlaySonucu) => r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`).join(" ");
  const soz = (html: string) => okunanSozler(html).replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&").replace(/\s+([:;,.)])/g, "$1").replace(/\( /g, "(");
  /** Veri: kişinin yazdığı adlar ve veritabanındaki varsayılan satır adları; "TL" ve "Paraşüt" gibi korunan sözler değil */
  const VARSAYILAN = ["AMBALAJ & SARF", "DİĞER GIDA ÜRÜNLERİ", "Hammadde & İçecek", "Reklam & Tabela", "Ambalaj", "Komisyon", "Diğer", "diğer", "Kahve", "Şurup", "ŞURUP", "Püre", "Süt", "Sarf"];
  const adsiz = (metin: string) => [...Object.values(YAZILAN), ...VARSAYILAN].reduce((m, ad) => m.replaceAll(ad, "X"), metin);
  /** Ortam değişkeni, dosya ve araç adları */
  const teknik = (metin: string) => metin.replace(/docs\/[A-Z-]+\.md|\bgun_sonu\b/g, "X");
  /** Kodun ayırdığı iki ad ("DİĞER", "mal"): iletide yazıldığı gibi geçer */
  const ayrilmis = (metin: string) => metin.replace(/DİĞER|(?<!\p{L})mal(?!\p{L})/gu, "X");
  const temiz = (metin: string) => ayrilmis(teknik(adsiz(metin)));

  test("İngilizcesinde Türkçe söz kalmaz: her kart, form, liste, pencere, bildirim, sayfa ve cümle", () => {
    const kalan: string[] = [];
    for (const [ad, html] of [...Object.entries(kart.en), ...Object.entries(cizim.en)]) kalan.push(...kalanlar(temiz(soz(html))).map((k) => `${ad}: ${k}`));
    for (const [ad, r] of Object.entries(olay.en)) for (const m of [soz(r.html), soz(r.pencere ?? ""), bildirim(r)]) kalan.push(...kalanlar(temiz(m)).map((k) => `dokunuş, ${ad}: ${k}`));
    for (const [ad, x] of Object.entries(sayfa.en)) kalan.push(...kalanlar(temiz(`${x.baslik} ${soz(x.html)}`)).map((k) => `${ad}: ${k}`));
    for (const [ad, v] of Object.entries(cumle.en)) kalan.push(...kalanlar(temiz(String(v ?? ""))).map((k) => `cümle, ${ad}: ${k}`));
    assert.deepEqual([...new Set(kalan)], []);
  });

  test("gönderilen değer, bildirimin türü ve simgeler iki dilde aynı", () => {
    for (const [ad, r] of Object.entries(olay.en)) {
      const tr = olay.tr[ad];
      assert.deepEqual(r.gonderilen, tr.gonderilen, ad);
      assert.deepEqual([r.bildirimler.map((b) => [b.tur, !!b.aciklama]), r.pencere === null], [tr.bildirimler.map((b) => [b.tur, !!b.aciklama]), tr.pencere === null], ad);
    }
    const simgeler = (html: string) => [...html.matchAll(/lucide-[a-z0-9-]+/g)].map((m) => m[0]);
    for (const [ad, html] of [...Object.entries(kart.en), ...Object.entries(cizim.en)]) assert.deepEqual(simgeler(html), simgeler(kart.tr[ad] ?? cizim.tr[ad]), ad);
  });

  test("kimlikler ve bağlantılar dille değişmez", () => {
    const adresler = (html: string) => [...html.matchAll(/ (?:id|href|for|name)="([^"]*)"/g)].map((m) => m[1]).filter((x) => !/^_|^radix|«|^:r/.test(x));
    for (const [ad, html] of [...Object.entries(kart.en), ...Object.entries(cizim.en)]) assert.deepEqual(adresler(html), adresler(kart.tr[ad] ?? cizim.tr[ad]), ad);
    for (const [ad, x] of Object.entries(sayfa.en)) assert.deepEqual(adresler(x.html), adresler(sayfa.tr[ad].html), ad);
  });

  test("kişinin yazdığı adlar ve kayıtlı satır adları iki dilde yazıldığı gibi", () => {
    for (const dil of DILLER) {
      const icinde = (html: string, ...adlar: string[]) => adlar.forEach((ad) => assert.ok(soz(html).includes(ad), `${dil}: ${ad}`));
      icinde(kart[dil]["hammadde listeleri"], YAZILAN.tur, YAZILAN.raf, YAZILAN.raf2, "Milk products", "DİĞER GIDA ÜRÜNLERİ", "AMBALAJ & SARF", "Diğer");
      icinde(kart[dil]["fatura kategorileri"], YAZILAN.kategori, YAZILAN.harcama, "Hammadde & İçecek", "Reklam & Tabela", "Komisyon");
      icinde(kart[dil]["asistan, deneme, yazılan ad"], YAZILAN.sube, YAZILAN.kisi);
      icinde(sayfa[dil]["seçili, dökümlü"].html, YAZILAN.kisi, YAZILAN.soru, YAZILAN.arac, "gun_sonu", "12,400 ₺");
      icinde(sayfa[dil]["seçili, hatalı"].html, "agent timeout");
      icinde(cizim[dil]["paket indirme, şubeli"], YAZILAN.sube);
    }
  });

  test("Asistan kartı sade İngilizceyle: özet, maliyet, eşik, kırılım ve ortam", () => {
    const k = (ad: string) => soz(kart.en[`asistan, ${ad}`]);
    assert.match(k("kapalı, okunamadı"), /Assistant \(voice and text\) .*Off/);
    assert.match(k("kapalı, okunamadı"), /This month: couldn’t be read/);
    assert.match(k("kapalı, okunamadı"), /The environment isn’t ready: the assistant won’t start here/);
    assert.match(k("deneme"), /On · trial: North/);
    assert.match(k("deneme, yazılan ad"), /On · trial: Kadıköy Şubesi/);
    assert.match(k("bir görüşme"), /1 conversation · 1 credit /);
    assert.match(k("açık, uzak"), /12 conversations · 3,450 credits · estimated /);
    assert.match(k("eşiğe yakın"), /This month’s assistant cost is getting close to the \d+ \$ limit/);
    assert.match(k("eşik aşıldı"), /This month’s assistant cost has passed the \d+ \$ limit/);
    assert.match(k("hizmetin bildirdiği"), /reported by the voice service/);
    assert.match(k("deneme"), /Voice.*Text.*Unknown/);
    assert.match(k("deneme"), /1 cr\..*3,449 cr\./);
    assert.match(k("deneme"), /Assistant conversations/);
  });

  test("kalıcı izin satırı: kapanış nedeni bir kez; oturumu değişmiş açık izinde şimdiden, günsüz ve \"ilk kez çalışır\" demeden", () => {
    for (const dil of DILLER) {
      const m = izinMetin(dil).kapanis;
      const html = soz(kart[dil]["asistan, izinli"]);
      const say = (parca: string) => html.split(parca).length - 1;
      assert.equal(say(m.sure), 1, `${dil}: süresi dolan`);
      assert.equal(say(m.oturum), 1, `${dil}: oturumu değişen`);
      assert.doesNotMatch(html.slice(html.indexOf(m.oturum) + m.oturum.length, html.indexOf(m.oturum) + m.oturum.length + 4), /·/);
      assert.equal(say(izinKartMetin(dil).satir.calismadi), 1, `${dil}: yalnız çalışmamış açık izin`);
    }
  });

  test("aydınlatma metni iki dilde: İngilizcesi okuma yardımı, Türkçesi kayıttaki metin", () => {
    for (const dil of DILLER) {
      const m = sesMetin(dil).kvkk;
      for (const parca of [m.baslik, ...m.maddeler]) assert.ok(soz(kart[dil]["asistan, deneme"]).includes(soz(parca).trim()), `${dil}: ${parca}`);
    }
  });

  test("Fotoğraftan okuma kartı: tekil ve çoğul, boyut, kapalı ortam", () => {
    const k = (ad: string) => soz(kart.en[`foto, ${ad}`]);
    assert.match(k("bir okuma"), /This month: 1 reading · less than 0\.01 \$ Today: 1 \/ 40/);
    assert.match(k("bir okuma"), /Today 1 \/ 80 · 1 call this month/);
    assert.match(k("bir okuma"), /1 photo · 512 B · till photos are kept for \d+ months, receipts for \d+ months · Local folder/);
    assert.match(k("açık"), /1,250 readings · 12\.40? \$/);
    assert.match(k("açık"), /1,250 photos · 1\.5 MB · .*Vercel Blob \(private\)/);
    assert.match(k("kurulu değil"), /Reading from photos is off in this environment/);
    assert.match(k("kurulu değil"), /Photo storage isn’t set up \(BLOB_READ_WRITE_TOKEN\)/);
    assert.match(k("kapalı, depo dolu"), /Photo storage is getting close to its 1 GB limit/);
  });

  test("Muhasebe paketi: şubeye göre kapsam cümlesi ve düğmeler", () => {
    const k = (ad: string) => soz(kart.en[`paket, ${ad}`]);
    assert.match(k("bütün şubeler"), /in one workbook \(\.xlsx\), for all branches\. It isn’t emailed to anyone\..*October 2026.*Download package \(\.xlsx\)/);
    assert.match(k("şube seçili"), /While Kadıköy Şubesi is selected, you get the package of the Kadıköy Şubesi branch/);
    assert.match(k("şube seçili"), /Download · Kadıköy Şubesi \(\.xlsx\).*All branches \(\.xlsx\)/);
    assert.match(k("sınırlı yönetici"), /for all your branches\./);
    assert.match(k("sınırlı yönetici, şube seçili"), /All my branches \(\.xlsx\)/);
    assert.match(k("tek şubeli yönetici"), /, for the North branch\./);
  });

  test("listeler: kullanım, nedenler, notlar ve kategorinin yeri sade İngilizceyle", () => {
    const h = soz(kart.en["hammadde listeleri"]);
    for (const s of [
      "Ingredient categories", "Count groups", "6 categories · 1 inactive", "5 groups · 1 inactive",
      "13 ingredients · in the count: FRONT COUNTER, BACK ROOM and 2 more groups",
      "Packaging is kept apart from wastage and counts as packaging in recipes; it can’t be deleted, make it inactive if you don’t use it",
      "Old category still on ingredients but not on this list: Sarf.", "Old group that can’t be added to the list in this spelling: =x.",
      "in past stock periods", "not used",
    ])
      assert.ok(h.includes(s), `${s}\n${h}`);
    const f = soz(kart.en["fatura kategorileri"]);
    for (const s of ["Goods purchase", "Outside the café", "Partner account", "1,250 invoices", `1 invoice · Monthly spending: ${YAZILAN.harcama} · 1 Paraşüt rule`, "12 Paraşüt rules", "Built-in category, it can’t be deleted"]) assert.ok(f.includes(s), `${s}\n${f}`);
  });

  test("eski kategori ve grup notu tekil ve çoğul", async () => {
    const { ayarListeleriMetin } = await import("../src/app/panel/ayarlar/liste-metin");
    const e = ayarListeleriMetin("en").listesiz.eklenir;
    assert.match(e.kategori("A", 1), /^Old category .* shows it under this name, at the end;/);
    assert.match(e.kategori("A, B", 2), /^Old categories .* shows them under these names, at the end;/);
    assert.match(e["sayim-grubu"]("A", 1), /^Old group .* shows it under this name, in the order of its ingredients;/);
    assert.match(e["sayim-grubu"]("A, B", 2), /^Old groups .* shows them under these names, in the order of their ingredients;/);
  });

  test("silme penceresi ve bildirimler ne yapılacağını söyler", () => {
    const pencere = (ad: string) => soz(olay.en[ad].pencere!);
    assert.match(pencere("kategori: sil"), /Delete the category “Baharat çeşitleri”\? .*The category is deleted from the list\..*Delete category/);
    assert.match(pencere("sayim-grubu: sil"), /Delete the group “EMPTY SHELF”\? .*Delete group/);
    assert.match(pencere("fatura kategorileri: sil"), /Delete the category “Kırtasiye gideri”\? .*Delete category/);
    const b = (ad: string) => bildirim(olay.en[ad]).trim();
    assert.equal(b("kategori: sil"), "“Baharat çeşitleri” deleted");
    assert.equal(b("kategori: kaydet"), "Ingredient categories saved Your ingredients haven’t changed; the screens use the new names and order.");
    assert.equal(b("bir bağlantı hatalı"), "Error in 1 connection Menu: Failed A");
    assert.equal(b("bağlantılar çalışıyor"), "All four connections work");
    assert.equal(b("okumayı aç"), "Reading from photos is on At most 1 reading a day");
    assert.equal(b("asistanı kapat"), "The assistant is off At most 1 conversation a day");
    assert.equal(b("asistan, rol yok"), "Choose at least one role");
  });

  test("Asistan görüşmeleri: dil sayfanın kendi kökünden, sekme başlığı ve rol adları", () => {
    assert.deepEqual([...new Set(Object.values(sayfa.en).map((x) => x.baslik))], ["Assistant conversations"]);
    const s = (ad: string) => soz(sayfa.en[ad].html);
    assert.match(s("boş"), /Voice and text conversations with the assistant; kept for 90 days\./);
    assert.match(s("boş"), /No conversations yet\./);
    assert.match(s("liste"), /3 min 12 sec/);
    assert.match(s("liste"), /42 sec/);
    assert.match(s("tek görüşme"), /Last 1 conversation /);
    assert.match(s("seçili, dökümlü"), /Manager/);
    assert.match(s("seçili, hatalı"), /Error: agent timeout/);
    assert.match(s("seçili, hatalı"), /Accountant/);
    assert.match(s("seçili, dökümsüz"), /Unknown person/);
    assert.match(s("seçili, dökümsüz"), /No transcript\./);
  });

  test("Asistan görüşmeleri: istekten önce çizilen kabukta dile bağlı metin yok; oturum veriden önce okunur", async () => {
    assert.equal(soz(await gorusmeKabugu()).replaceAll("Yükleniyor", "").trim(), "");
    for (const [ad, x] of Object.entries(sayfa.en)) {
      assert.equal(x.okumalar[0], "oturum", ad);
      assert.deepEqual(x.okumalar, sayfa.tr[ad].okumalar, ad);
    }
  });
});

test("kredi oranı kutusu: kayıtlı oran okuyanın yazımıyla, yazılan oran o dilin kuralıyla okunur; iki anlamlı yazım sorulur", async () => {
  const p = await ayarParcalari();
  const { AsistanSettingsForm } = await import("../src/app/panel/ayarlar/asistan-settings");
  type P = ComponentProps<typeof AsistanSettingsForm>;
  const kutu = (dil: Dil, ad: string) => {
    const s = sahne(AsistanSettingsForm, p[ad].props(dil) as unknown as P, { baglam: dilBaglami(dil) });
    const { value, placeholder } = s.tek((e) => e.props.id === "asistan-kur" && typeof e.props.onChange === "function").props;
    s.kaldir();
    return { value, placeholder };
  };
  const iki = (ad: string, ne: "value" | "placeholder") => DILLER.map((dil) => kutu(dil, ad)[ne]);
  assert.deepEqual(iki("asistan formu, açık", "value"), ["1.250,5", "1250.5"]);
  assert.deepEqual(iki("asistan formu, küçük oran", "value"), ["0,2215", "0.2215"]);
  assert.deepEqual(iki("asistan formu", "placeholder"), ["ör. 0,22", "e.g. 0.22"]);
  // Fiyat sesin aylık sınırını dolaylı belirler: kutusu asıl yönetici olmayana kilitli, nedeni altında
  for (const dil of DILLER)
    for (const degisir of [true, false]) {
      const props = p["asistan formu, küçük oran"].props(dil) as unknown as P;
      const s = sahne(AsistanSettingsForm, { ...props, tavan: { ...props.tavan, degisir } } as P, { baglam: dilBaglami(dil) });
      for (const id of ["asistan-kur", "asistan-tavan"]) assert.equal(s.tek((e) => e.props.id === id && typeof e.props.onChange === "function").props.disabled, !degisir, `${id} ${degisir}`);
      s.kaldir();
    }
  const olay = olaylariKur(p, {
    nokta: ["asistan formu, küçük oran", (d) => (d.yaz("asistan-kur", "0.25"), d.bas(0))],
    virgul: ["asistan formu, küçük oran", (d) => (d.yaz("asistan-kur", "1,5"), d.bas(0))],
    binlik: ["asistan formu, küçük oran", (d) => (d.yaz("asistan-kur", "1,250.5"), d.bas(0))],
  });
  // Kayıtlı oran tam üç ondalıklıyken kutuya dokunmayan kişi de kaydedebilir: açılıştaki yazım tek türlü okunur
  const { ortakBicim, sayiYa } = await import("../src/lib/dil/ortak-bicim");
  for (const oran of [1.125, 2.375, 999.999, 0.125, 18.0555, 1250])
    for (const dil of DILLER) {
      const s = sahne(AsistanSettingsForm, { ...(p["asistan formu, açık"].props(dil) as unknown as P), initial: { ...(p["asistan formu, açık"].props(dil) as unknown as P).initial, binKrediUsd: oran } } as P, { baglam: dilBaglami(dil) });
      const { value } = s.tek((e) => e.props.id === "asistan-kur" && typeof e.props.onChange === "function").props;
      s.kaldir();
      assert.equal(sayiYa(ortakBicim(dil).tutarOku(value as string)), oran, `${dil}: ${value}`);
    }
  const oran = async (ad: string, dil: Dil) => {
    const r = await olay[ad](dil);
    return r.gonderilen.length ? (r.gonderilen[0].arg[0] as { binKrediUsd: number }).binKrediUsd : r.bildirimler.map((b) => b.metin).join();
  };
  assert.equal(await oran("nokta", "en"), 0.25);
  assert.match(String(await oran("virgul", "en")), /^Credit rate: .*two ways/);
  assert.equal(await oran("virgul", "tr"), 1.5);
  assert.equal(await oran("binlik", "en"), 1250.5);
});

test("kayıttan dönen, sayfada henüz olmayan satırın silinmeme nedeni de okuyanın dilinde", async () => {
  const { IngredientListEditor } = await import("../src/app/panel/ayarlar/ingredient-lists-editor");
  type P = ComponentProps<typeof IngredientListEditor>;
  type Form = { savedForm: (f: { items: []; rows: [] }, gonderilen: [], liste: { key: string; name: string; active: boolean }[]) => { items: { reason: string | null }[] } };
  const neden = (dil: Dil) => {
    const agac = sahne(IngredientListEditor, { kind: "kategori", items: [], note: null } as P, { baglam: dilBaglami(dil) }).agac as unknown as { props: { form: Form } };
    return agac.props.form.savedForm({ items: [], rows: [] }, [], [{ key: "Diğer", name: "Other", active: true }]).items[0].reason;
  };
  assert.deepEqual(DILLER.map(neden), ["Kategorisi belli olmayan malzeme buraya yazılır", "Ingredients with no known category go here"]);
});

test("kaydın retleri okuyanın dilinde; işlem geçmişine yazılan yer Türkçe", async () => {
  const { ayarListesiMetin: k } = await import("../src/lib/ayar-listesi-metin");
  const { INVOICE_CATEGORY_ROLE_LABEL, invoiceCategoryRoleLabel } = await import("../src/lib/invoice-categories");
  assert.deepEqual([INVOICE_CATEGORY_ROLE_LABEL.kafe_disi, invoiceCategoryRoleLabel("kafe_disi"), invoiceCategoryRoleLabel("kafe_disi", "en")], ["Kafe dışı", "Kafe dışı", "Outside the café"]);
  assert.equal(k.tr.kullaniliyor.kategori("Tea", 1), "“Tea” kategorisinde 1 hammadde var; silmek yerine pasif yapın");
  assert.equal(k.en.kullaniliyor.kategori("Tea", 1), "The category “Tea” has 1 ingredient; make it inactive instead of deleting it");
  // Sabit iletiler kayıtlı: eylemin Türkçesi ekrana kişinin dilinde gider
  for (const [tr, en] of [
    [k.tr.yerSecin, k.en.yerSecin],
    [k.tr.bayat.sayfa, k.en.bayat.sayfa],
    [k.tr.yok.grup, k.en.yok.grup],
  ])
    assert.equal(cozHata(tr, "en"), en);
});

test("fatura kategorisinin beslediği aylık harcama kendi ekranındaki adıyla: panelin açtığı ad çevrilir, kişinin yazdığı olduğu gibi", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { DilSaglayici } = await import("../src/components/dil/dil-saglayici");
  const { InvoiceCategoriesEditor } = await import("../src/app/panel/ayarlar/invoice-categories-editor");
  const satir = (key: string, expenseName: string) => ({ key, name: key, role: "gider", active: true, invoices: 0, rules: 0, expenseName, builtIn: true, alwaysActive: false }) as never;
  const html = (dil: Dil) => okunanSozler(renderToStaticMarkup(createElement(DilSaglayici, { dil, children: createElement(InvoiceCategoriesEditor, { categories: [satir("Temizlik & Sarf", "Temizlik & sarf malzemesi"), satir("Other", YAZILAN.harcama)] }) }))).replaceAll("&amp;", "&");
  assert.ok(html("tr").includes("Aylık harcamalar: Temizlik & sarf malzemesi"), html("tr"));
  assert.ok(html("en").includes("Monthly spending: Cleaning & consumables"), html("en"));
  assert.ok(!html("en").includes("Temizlik & sarf malzemesi"));
  assert.ok(html("en").includes(`Monthly spending: ${YAZILAN.harcama}`));
});

test("asistanın kredi fiyatı: dil değişince iki türlü okunan yazım başka sayı olmaz, kayıtlı fiyat silinmez", async () => {
  const p = await ayarParcalari();
  const kos = async (yazi: string) => {
    const yap = (d: Parameters<Olay[1]>[0]) => (d.yaz("asistan-kur", yazi), d.dilDegis("tr"), (d.s.bul((e) => adi(e) === "Button").at(-1)!.props.onClick as () => void)(), d.s.bekle());
    return (await olaylariKur(p, { x: ["asistan formu, küçük oran", yap] }).x("en")).gonderilen.map((g) => (g.arg[0] as { binKrediUsd: number | null }).binKrediUsd);
  };
  // "1.000" İngilizcede bir ya da bin: Türkçede sorulmadan bin okunurdu. Kutu kayıtlı fiyata döner
  assert.deepEqual(await kos("1.000"), [0.2215]);
  assert.deepEqual(await kos("0.35"), [0.35]);
  // Virgülle yazılan ondalığın Türkçesi tek türlü okunur: yazılan fiyat gider
  assert.deepEqual(await kos("0,35"), [0.35]);
  assert.deepEqual(await kos("1,5"), [1.5]);
  // Bilerek boşaltılan kutu boş kalır: fiyat yok
  assert.deepEqual(await kos(""), [null]);
});

test("günlük sınır yalnız rakamla yazılır: \"1.000\" bir diye kaydedilmez", async () => {
  const p = await ayarParcalari();
  const kos = async (parca: string, alan: string, yazi: string) => {
    const yap = (d: Parameters<Olay[1]>[0]) => (d.yaz(alan, yazi), (d.s.bul((e) => adi(e) === "Button").at(-1)!.props.onClick as () => void)(), d.s.bekle());
    const r = await olaylariKur(p, { x: [parca, yap] }).x("tr");
    return [r.gonderilen.length, r.bildirimler.map((b) => b.tur)];
  };
  for (const [parca, alan] of [["okuma formu", "foto-cap"], ["asistan formu", "asistan-sinir"]] as const) {
    for (const yazi of ["1.000", "2.0", "1e2"]) assert.deepEqual(await kos(parca, alan, yazi), [0, ["error"]], `${alan} ${yazi}`);
    assert.deepEqual(await kos(parca, alan, " 25 "), [1, ["success"]], alan);
  }
});
