// Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026: "KDV'yi şubeler kendi belirleyebilsinler. ve ülkeye göre de sen en
// güncel olanını çekebilirsin"; docs/PERAKENDE-KATALOG.md §7.1), veritabanısız:
// - oran tablosu (src/lib/perakende/vergi.ts): Türkiye 20, 10, 1, 0 (önerilen %20 ilk); Kenya B, C, A (E ve D yok); tablo
//   yalnız panelin, kasanın profilini besleyen ULKELER değişmedi; tarihli kaynak notu;
// - kural: ürünün kodu, boşsa mağazanın geçerli varsayılanı, o da yoksa ülkenin (Kenya B; Türkiye'de yok); bozuk kayıt yok sayılır;
// - ekran görünümü (kdvGorunumu), şube ayarı grubunun okuması, vergi kodu hatasının metni ve İngilizcesi;
// - ekran metinleri iki dilde; İngilizcede Türkçe harf yok;
// - kasanın notu: seçim kasanın kendi varsayılanından (Türkiye %10, Kenya B) farklıysa iki ekranda da (kasaNotu).
// Veritabanında: tests/perakende-kasa-menu-db.test.ts (işaret, kafe baytları, yetki).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { STORE_VAT_GROUP } from "../src/lib/branch-settings/groups";
import { vergiKoduHatasi } from "../src/lib/perakende/katalog";
import { hataMetni, urunMetinleri } from "../src/lib/perakende/urun-metin";
import {
  gecerliKdvKodu,
  kdvAdi,
  kdvGorunumu,
  kdvKisaAdi,
  kdvKodlariMetni,
  kdvKoduGecerli,
  kdvKoduGosterimi,
  kdvOrani,
  kasaNotu,
  kdvSecenekAdi,
  KRA_ALANLARI,
  kraAlanlariVar,
  magazaVergisi,
  subeKdvVarsayilani,
} from "../src/lib/perakende/vergi";
import { ULKELER } from "../src/lib/sube-tipi";

const read = (p: string) => readFileSync(p, "utf8");

test("tablo: Türkiye 20, 10, 1, 0 (önerilen %20 ilk, varsayılan yok, kod gitmez); Kenya B, C, A (B varsayılan, kod gider)", () => {
  const tr = magazaVergisi("TR");
  assert.deepEqual(
    tr.oranlar.map((o) => [o.kod, o.oran, !!o.muaf]),
    [
      ["20", 20, false],
      ["10", 10, false],
      ["1", 1, false],
      ["0", 0, true],
    ],
  );
  assert.deepEqual([tr.ulkeVarsayilani, tr.oneri, tr.kodGider], [null, "20", false]);
  // Kasanın kendi ürün formu (AsilPOS deposu shared/vergi.ts): Türkiye'de yeni ürün %10 ile başlar, liste 0, 10, 20 (%1 yok)
  assert.deepEqual([tr.kasaVarsayilani, tr.kasaFormundaYok], ["10", ["1"]]);
  assert.equal(tr.oranlar[0].kod, tr.oneri, "önerilen oran ilk sırada");
  const ke = magazaVergisi("KE");
  assert.deepEqual(
    ke.oranlar.map((o) => [o.kod, o.oran, !!o.muaf]),
    [
      ["B", 16, false],
      ["C", 0, false],
      ["A", 0, true],
    ],
  );
  assert.deepEqual([ke.ulkeVarsayilani, ke.oneri, ke.kodGider], ["B", "B", true]);
  assert.deepEqual([ke.kasaVarsayilani, ke.kasaFormundaYok], ["B", []]);
  for (const kod of ["E", "D"]) assert.equal(kdvKoduGecerli(kod, "KE"), false, `${kod} sunulmaz`);
  // Ülkesi boş ya da tanınmayan şube Türkiye sayılır (ulkeOf)
  assert.equal(magazaVergisi(null), tr);
  assert.equal(magazaVergisi("ZZ"), tr);
  // Tablo yalnız panelin: kasanın profilini besleyen ülke tablosu bugünkü gibi (Türkiye'de kodlu vergi yok, Kenya B C A)
  assert.equal(ULKELER.TR.vergi, undefined);
  assert.deepEqual(ULKELER.KE.vergi, {
    kodlar: [
      { kod: "B", oran: 16 },
      { kod: "C", oran: 0 },
      { kod: "A", oran: 0, muaf: true },
    ],
    varsayilan: "B",
  });
});

test("kaynak notu: tarihli (14 Aralık 2026), karar numaraları ve adresleriyle; elle güncellenir", () => {
  const src = read("src/lib/perakende/vergi.ts");
  assert.match(src, /14 Aralık 2026 itibarıyla/);
  for (const parca of ["7346", "32241", "9126", "32722", "2007/13033", "26742", "7166", "resmigazete.gov.tr", "kra.go.ke", "elle"]) {
    assert.ok(src.includes(parca), `kaynak notunda ${parca}`);
  }
  assert.doesNotMatch(src, /server-only|@\/server\/|drizzle-orm/, "saf modül");
});

test("kural: ürünün kodu, boşsa mağazanın geçerli varsayılanı, o da yoksa ülkeninki; bozuk kayıt yok sayılır", () => {
  // Türkiye
  assert.equal(gecerliKdvKodu(null, "TR", null), null, "seçilmemiş: oran yok");
  assert.equal(gecerliKdvKodu("", "TR", null), null);
  assert.equal(gecerliKdvKodu(null, "TR", "20"), "20");
  assert.equal(gecerliKdvKodu("10", "TR", "20"), "10", "ürünün oranı önce");
  assert.equal(gecerliKdvKodu(null, "TR", "18"), null, "eski oran tabloda yok: yok sayılır");
  assert.equal(gecerliKdvKodu(null, "TR", "B"), null);
  assert.equal(gecerliKdvKodu("B", "TR", "20"), "B", "ürünün kodu olduğu gibi döner; geçerliliğine okuyan bakar");
  // Kenya
  assert.equal(gecerliKdvKodu(null, "KE", null), "B");
  assert.equal(gecerliKdvKodu(null, "KE", "C"), "C");
  assert.equal(gecerliKdvKodu("A", "KE", "C"), "A");
  assert.equal(gecerliKdvKodu(null, "KE", "E"), "B", "E sunulmaz: ülkenin varsayılanı");
  assert.equal(gecerliKdvKodu(null, "KE", "20"), "B");
  // Kayıtlı değerin durumu
  assert.deepEqual(subeKdvVarsayilani(null, "TR"), { kod: null, gecersiz: false });
  assert.deepEqual(subeKdvVarsayilani("", "TR"), { kod: null, gecersiz: false });
  assert.deepEqual(subeKdvVarsayilani("1", "TR"), { kod: "1", gecersiz: false });
  assert.deepEqual(subeKdvVarsayilani("18", "TR"), { kod: null, gecersiz: true });
  assert.deepEqual(subeKdvVarsayilani("B", "KE"), { kod: "B", gecersiz: false });
  assert.deepEqual(subeKdvVarsayilani("20", "KE"), { kod: null, gecersiz: true });
  // Oranın kendisi
  assert.equal(kdvOrani("1", "TR")?.oran, 1);
  assert.equal(kdvOrani("0", "TR")?.muaf, true);
  assert.equal(kdvOrani(null, "TR"), undefined);
  assert.equal(kdvOrani("B", "TR"), undefined);
  assert.equal(kdvOrani("C", "KE")?.oran, 0);
});

test("metinler: kısa ad, kod listesi, gösterim", () => {
  assert.equal(kdvKisaAdi("20", "TR"), "%20");
  assert.equal(kdvKisaAdi("B", "KE"), "B");
  assert.equal(kdvKodlariMetni("TR"), "%20, %10, %1 ya da %0");
  assert.equal(kdvKodlariMetni("KE"), "B, C, A");
  assert.equal(kdvKoduGosterimi("10", false), "%10");
  assert.equal(kdvKoduGosterimi("10", false, "en"), "10%");
  assert.equal(kdvKoduGosterimi("C", true), "C");
  assert.equal(kdvKoduGosterimi("C", true, "en"), "C");
});

test("görünüm: Türkiye seçilmemiş, seçili ve bozuk kayıt; Kenya seçilmemiş ve C; seçenek adları şubenin dilinde", () => {
  const bos = kdvGorunumu("TR", "tr", null);
  assert.deepEqual(bos, {
    kodlu: false,
    kra: false,
    oranlar: [
      { kod: "20", ad: "%20 genel oran" },
      { kod: "10", ad: "%10 indirimli oran" },
      { kod: "1", ad: "%1 indirimli oran" },
      { kod: "0", ad: "%0 istisna" },
    ],
    aciklama: "%20, %10, %1, %0",
    secili: null,
    gecersiz: null,
    varsayilan: null,
    ulkeVarsayilani: null,
    oneri: "20",
    kasaVarsayilani: "10",
    kasaFormundaYok: ["1"],
  });
  assert.deepEqual([kdvGorunumu("TR", "tr", "10").secili, kdvGorunumu("TR", "tr", "10").varsayilan], ["10", "10"]);
  const bozuk = kdvGorunumu("TR", "tr", "18");
  assert.deepEqual([bozuk.secili, bozuk.gecersiz, bozuk.varsayilan], [null, "18", null]);
  const en = kdvGorunumu("TR", "en", "20");
  assert.equal(en.aciklama, "20%, 10%, 1%, 0%");
  assert.equal(kdvAdi(en, "20"), "20% standard rate");
  assert.equal(kdvAdi(en, "18"), "%18", "tabloda olmayan kod olduğu gibi (yüzdeyle)");
  const ke = kdvGorunumu("KE", "en", null);
  assert.equal(ke.kra, true, "KRA alanları yalnız Kenya'da");
  assert.deepEqual([ke.kodlu, ke.aciklama, ke.secili, ke.varsayilan, ke.ulkeVarsayilani, ke.kasaVarsayilani, ke.kasaFormundaYok], [true, "B 16%, C 0%, A exempt", null, "B", "B", "B", []]);
  assert.deepEqual(
    ke.oranlar.map((o) => o.ad),
    ["B · 16% standard rate", "C · 0% zero-rated", "A · exempt"],
  );
  assert.equal(kdvGorunumu("KE", "tr", null).aciklama, "B %16, C %0, A muaf");
  const keC = kdvGorunumu("KE", "en", "C");
  assert.deepEqual([keC.secili, keC.varsayilan, keC.ulkeVarsayilani], ["C", "C", "B"]);
  // Önerilen oranın yanında not yalnız Türkiye'de
  assert.equal(kdvSecenekAdi(bos, "20", "genellikle bu"), "%20 genel oran (genellikle bu)");
  assert.equal(kdvSecenekAdi(bos, "10", "genellikle bu"), "%10 indirimli oran");
  assert.equal(kdvSecenekAdi(ke, "B", "usual"), "B · 16% standard rate");
});

test("şube ayarı grubu: biçimi tutan kod okunur, gerisi seçilmedi; özet", () => {
  const oku = (raw: Record<string, unknown>) => STORE_VAT_GROUP.read(raw, {}).varsayilan;
  assert.equal(oku({ varsayilan: "20" }), "20");
  assert.equal(oku({ varsayilan: "B" }), "B");
  assert.equal(oku({ varsayilan: "1" }), "1");
  assert.equal(oku({}), null);
  assert.equal(oku({ varsayilan: null }), null);
  for (const bozuk of [20, "", "b", "%20", "20%", "12345", " 20", ["20"], { kod: "20" }, true]) assert.equal(oku({ varsayilan: bozuk }), null, JSON.stringify(bozuk));
  // Biçimi tutan ama tabloda olmayan kod saklanmış olabilir: okuyan (vergi.ts) yok sayar
  assert.equal(oku({ varsayilan: "18" }), "18");
  assert.deepEqual([STORE_VAT_GROUP.id, STORE_VAT_GROUP.linkable, STORE_VAT_GROUP.legacyKey, STORE_VAT_GROUP.secretFields], ["magaza.kdv", false, null, []]);
  assert.equal(STORE_VAT_GROUP.summary({ varsayilan: "20" }), "varsayılan 20");
  assert.equal(STORE_VAT_GROUP.summary({ varsayilan: null }), "seçilmedi");
});

test("hata: Türkiye'de KDV oranının metni, Kenya'da bugünkü metin mağazanın varsayılanıyla; İngilizcesi", () => {
  assert.equal(vergiKoduHatasi({ country: "TR" }), "KDV oranı %20, %10, %1 ya da %0 olmalı");
  assert.equal(vergiKoduHatasi({ country: "TR", vergiVarsayilani: "10" }), "KDV oranı %20, %10, %1 ya da %0 olmalı");
  assert.equal(vergiKoduHatasi({ country: "KE" }), "Vergi kodu B, C, A kodlarından biri olmalı (boşsa şubenin varsayılanı B)");
  assert.equal(vergiKoduHatasi({ country: "KE", vergiVarsayilani: "A" }), "Vergi kodu B, C, A kodlarından biri olmalı (boşsa şubenin varsayılanı A)");
  assert.equal(hataMetni(vergiKoduHatasi({ country: "TR" }), "en"), "The VAT rate must be 20%, 10%, 1% or 0%");
  assert.equal(hataMetni(vergiKoduHatasi({ country: "KE", vergiVarsayilani: "C" }), "en"), "The tax code must be one of B, C, A (empty means the branch default C)");
  assert.equal(hataMetni("Bu oran mağazanın ülkesinin KDV oranlarından biri değil: listeden seçin", "en"), "This rate is not one of the store country's VAT rates: choose from the list");
  assert.equal(hataMetni("KDV oranı %20, %10, %1 ya da %0 olmalı", "tr"), "KDV oranı %20, %10, %1 ya da %0 olmalı");
});

test("ekran metinleri: iki dilde aynı anahtarlar; İngilizcede Türkçe harf yok; uyarı sayıyla ve önerilen oranla", () => {
  const tr = urunMetinleri("tr").kdv;
  const en = urunMetinleri("en").kdv;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  const metinler = (m: typeof en) =>
    Object.values(m).map((v) =>
      typeof v === "function" ? (v as (...a: unknown[]) => string)(3, "%20 genel oran") + (v as (...a: unknown[]) => string)(1, "x") + (v as (...a: unknown[]) => string)(0, "x") + (v as (...a: unknown[]) => string)(null) : v,
    );
  for (const x of metinler(en)) assert.doesNotMatch(String(x), /[çğıöşüÇĞİÖŞÜ]/, String(x));
  assert.equal(tr.secilmediUyari(12, "%20 genel oran"), "KDV oranı seçilmedi: kendi oranı olmayan 12 ürün kasaya gönderilmiyor. Ev ve yaşam ürünlerinde genellikle %20 genel oran kullanılır.");
  assert.equal(tr.secilmediUyari(0, "%20 genel oran"), "KDV oranı seçilmedi: kendi oranı olmayan ürünler kasaya gönderilmiyor. Ev ve yaşam ürünlerinde genellikle %20 genel oran kullanılır.");
  assert.equal(en.secilmediUyari(1, "20% standard rate"), "No VAT rate chosen: 1 product without its own rate is not sent to the till. Home and living products usually use the 20% standard rate.");
  assert.match(tr.okc, /ÖKC/);
  assert.match(tr.okc, /%1/);
  // Boş seçeneğin yazısı kısa (PN16: 320 px'te kutuya sığar; tests/kdv-bos-secenek.test.ts); oranın adı seçeneklerde,
  // "kasaya gitmez" alanın altındaki uyarıdadır
  assert.equal(tr.urunVarsayilan(null), "Mağaza oranı (seçilmedi)");
  assert.equal(tr.urunVarsayilan("%20"), "Mağaza oranı (%20)");
  assert.equal(en.urunVarsayilan(null), "Store rate (not chosen)");
  assert.equal(en.urunVarsayilan("20%"), "Store rate (20%)");
  assert.equal(tr.alanIpucu, "Boş bırakırsanız mağazanın oranı geçer");
  assert.equal(tr.secilmediAlan, "Mağazanın KDV oranı seçilmedi: KDV oranı boş kalan ürün kasaya gitmez.");
  assert.equal(en.secilmediAlan, "The store has no VAT rate chosen: a product with no VAT rate is not sent to the till.");
  assert.equal(tr.kasadaAcilan("B", null), "Kasada doğrudan açılan ürünler yine kasanın varsayılanıyla (B) başlar; onların oranını kasada seçin.");
  assert.equal(tr.kasadaAcilan("%10", null), "Kasada doğrudan açılan ürünler yine kasanın varsayılanıyla (%10) başlar; onların oranını kasada seçin.");
  assert.equal(
    tr.kasadaAcilan("%10", "%1"),
    "Kasada doğrudan açılan ürünler yine kasanın varsayılanıyla (%10) başlar; onların oranını kasada seçin. Kasanın ürün formunda %1 seçeneği yok: bu orandaki ürünleri panelde açın.",
  );
  assert.equal(en.kasadaAcilan("10%", "1%"), "Products created directly on the till still start with the till default (10%); set their rate on the till. The till's product form has no 1% option: add products at this rate here in the panel.");
  // Seçimi kaldırmak KDV'yi kaldırmaz: Kenya'da kasanın varsayılanı (B) geçer
  assert.equal(tr.kaldirildi("B"), "Mağazanın KDV seçimi kaldırıldı; kasanın varsayılanı (B) geçer");
  assert.equal(tr.kaldirildi(null), "Mağazanın KDV seçimi kaldırıldı");
  assert.equal(en.kaldirildi("B"), "Store VAT choice cleared; the till default (B) applies");
  assert.equal(en.kaldirildi(null), "Store VAT choice cleared");
  for (const x of [tr.kaldirildi("B"), tr.kaldirildi(null), en.kaldirildi("B"), en.kaldirildi(null)]) assert.doesNotMatch(x, /KDV'si kaldırıldı|VAT removed/, "KDV kaldırılmış gibi söylemez");
  // Şube ayarları kartının alanı: kısaltma küçülmez
  assert.equal(tr.subeAlani("Nairobi"), "Nairobi: varsayılan KDV oranı");
  assert.equal(en.subeAlani("Nairobi"), "Nairobi: default VAT rate");
});

test("kasanın notu: seçim kasanın kendi varsayılanından (Türkiye %10, Kenya B) farklıysa; Türkiye'de %1 kasanın formunda yok", () => {
  const not = (ulke: string, kayitli: string | null) => kasaNotu(kdvGorunumu(ulke, "tr", kayitli));
  assert.equal(not("TR", null), null, "seçilmemiş: not yok (ürün kasaya gitmiyor uyarısı var)");
  assert.equal(not("TR", "10"), null, "kasanınkiyle aynı");
  assert.deepEqual(not("TR", "20"), { kasaVarsayilani: "10", formdaYok: null }, "ekranın önerdiği %20: kasada açılan ürün %10 ile başlar");
  assert.deepEqual(not("TR", "0"), { kasaVarsayilani: "10", formdaYok: null });
  assert.deepEqual(not("TR", "1"), { kasaVarsayilani: "10", formdaYok: "1" });
  assert.equal(not("TR", "18"), null, "tabloda olmayan kayıt seçim sayılmaz");
  assert.equal(not("KE", null), null);
  assert.equal(not("KE", "B"), null);
  assert.deepEqual(not("KE", "C"), { kasaVarsayilani: "B", formdaYok: null });
  assert.deepEqual(not("KE", "A"), { kasaVarsayilani: "B", formdaYok: null });
  // İki ekran da notu aynı kuraldan çizer (Kenya'ya bağlı değil); kart alanı kısaltmayı küçültmez
  for (const f of ["src/components/magaza/magaza-kdv.tsx", "src/app/panel/subeler/[id]/magaza-kdv-card.tsx"]) {
    const src = read(f);
    assert.match(src, /kasaNotu\(vergi\)/, f);
    assert.doesNotMatch(src, /vergi\.kodlu && vergi\.ulkeVarsayilani && vergi\.secili/, `${f}: not yalnız Kenya'da değil`);
    assert.match(src, /m\.kaldirildi\(vergi\.ulkeVarsayilani\)/, f);
  }
  const kart = read("src/app/panel/subeler/[id]/magaza-kdv-card.tsx");
  assert.match(kart, /m\.subeAlani\(branchName\)/);
  assert.doesNotMatch(kart, /toLocaleLowerCase/);
});

test("ekranlar: kayıt sürerken seçim seçilen oranı gösterir; mağaza oran seçmediyse form ve toplu işlem uyarır; toplu işlemin değer alanı Türkiye'de \"KDV oranı\"", () => {
  // İki seçim de kayıtlı değere doğrudan bağlı değil: geçiş içinde iyimser değer (hata olursa geçiş bitince kayıtlıya döner)
  for (const [f, setter, deger] of [
    ["src/components/magaza/magaza-kdv.tsx", "setSecili(deger)", 'id="magaza-kdv-secim" value={secili}'],
    ["src/app/panel/subeler/[id]/magaza-kdv-card.tsx", "setSecili(value)", 'id="magaza-kdv-ayar" value={secili}'],
  ] as const) {
    const src = read(f);
    assert.match(src, /const \[secili, setSecili\] = useOptimistic\(vergi\.secili \?\? ""\)/, f);
    assert.ok(src.includes(deger), `${f}: seçim iyimser değeri gösterir`);
    assert.doesNotMatch(src, /value=\{vergi\.secili/, `${f}: seçim kayıtlı değere doğrudan bağlı değil`);
    const govde = src.slice(src.indexOf("async () => {"), src.indexOf("magazaKdvKaydet(", src.indexOf("async () => {")));
    assert.ok(govde.includes(setter), `${f}: iyimser değer kayıttan önce, geçişin içinde yazılır`);
  }
  // Ürün formu: oran yokken ipucu "mağazanın oranı geçer" demez, uyarı çıkar
  const form = read("src/components/magaza/urun-formu.tsx");
  assert.match(form, /vergi\.varsayilan === null \? \(\s*<Uyari ton="warn">\s*<span data-kdv-alan-secilmedi="">\{m\.kdv\.secilmediAlan\}<\/span>\s*<\/Uyari>\s*\) : \(\s*m\.kdv\.alanIpucu\s*\)/);
  // Toplu işlem: Türkiye'de değer alanı "KDV oranı" (Kenya "Kod"), oran yokken aynı uyarı
  const toplu = read("src/components/magaza/toplu-islem.tsx");
  assert.ok(toplu.includes('tur === "vergi" && !vergi.kodlu ? m.kdv.alan : tur === "az_esigi" ? m.azEsigi : m.kod'), "toplu işlemin değer alanının etiketi");
  assert.ok(toplu.includes("{m.kdv.secilmediAlan}"), "toplu işlemde oran yokken uyarı");
});

test("KRA alanları (sahibin kararı, 15 Aralık 2026: Türkiye ve Kenya ayrı): yalnız Kenya şubesinde; koşul şubenin ülkesinden, dilden değil", () => {
  assert.equal(kraAlanlariVar("KE"), true);
  assert.equal(kraAlanlariVar("TR"), false);
  assert.equal(kraAlanlariVar(null), false, "ülkesi boş şube Türkiye sayılır (ulkeOf)");
  assert.equal(kraAlanlariVar(undefined), false);
  assert.equal(kraAlanlariVar("XX"), false, "tanınmayan ülke Türkiye sayılır");
  assert.deepEqual([...KRA_ALANLARI], ["menseUlke", "ambalajBirimi", "miktarBirimi", "siniflandirmaKodu"]);
  // Görünüm: İngilizce dilli Türkiye mağazasında da KRA yok, Türkçe dilli Kenya mağazasında var
  assert.equal(kdvGorunumu("TR", "en", null).kra, false);
  assert.equal(kdvGorunumu("KE", "tr", null).kra, true);
  // Ekranlar aynı koşulu kullanır: ürün formu KRA alanlarını yalnız vergi.kra iken çizer ve gönderir; liste ve toplu işlem
  // sınıflandırma kodunu yalnız vergi.kra iken sunar
  const form = read("src/components/magaza/urun-formu.tsx");
  assert.match(form, /\{vergi\.kra \|\| vergi\.kodlu \? \(/, "KRA bölümü Türkiye'de yok");
  assert.match(form, /if \(vergi\.kra\) \{\s*alanlar\.menseUlke = /, "Türkiye'de KRA anahtarı gönderilmez");
  assert.doesNotMatch(form, /^\s*menseUlke: mense/m, "KRA alanı koşulsuz gönderilmez");
  assert.ok(read("src/components/magaza/urun-listesi.tsx").includes("{kategori && vergi.kra ? ("), "listenin sınıflandırma düğmesi");
  assert.ok(read("src/components/magaza/toplu-islem.tsx").includes("const turler = topluTurleri(vergi.kra);"), "toplu işlemin türleri");
});
