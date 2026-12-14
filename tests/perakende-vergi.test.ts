// Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026: "KDV'yi şubeler kendi belirleyebilsinler. ve ülkeye göre de sen en
// güncel olanını çekebilirsin"; docs/PERAKENDE-KATALOG.md §7.1), veritabanısız:
// - oran tablosu (src/lib/perakende/vergi.ts): Türkiye 20, 10, 1, 0 (önerilen %20 ilk); Kenya B, C, A (E ve D yok); tablo
//   yalnız panelin, kasanın profilini besleyen ULKELER değişmedi; tarihli kaynak notu;
// - kural: ürünün kodu, boşsa mağazanın geçerli varsayılanı, o da yoksa ülkenin (Kenya B; Türkiye'de yok); bozuk kayıt yok sayılır;
// - ekran görünümü (kdvGorunumu), şube ayarı grubunun okuması, vergi kodu hatasının metni ve İngilizcesi;
// - ekran metinleri iki dilde; İngilizcede Türkçe harf yok.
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
  kdvSecenekAdi,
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
  });
  assert.deepEqual([kdvGorunumu("TR", "tr", "10").secili, kdvGorunumu("TR", "tr", "10").varsayilan], ["10", "10"]);
  const bozuk = kdvGorunumu("TR", "tr", "18");
  assert.deepEqual([bozuk.secili, bozuk.gecersiz, bozuk.varsayilan], [null, "18", null]);
  const en = kdvGorunumu("TR", "en", "20");
  assert.equal(en.aciklama, "20%, 10%, 1%, 0%");
  assert.equal(kdvAdi(en, "20"), "20% standard rate");
  assert.equal(kdvAdi(en, "18"), "%18", "tabloda olmayan kod olduğu gibi (yüzdeyle)");
  const ke = kdvGorunumu("KE", "en", null);
  assert.deepEqual([ke.kodlu, ke.aciklama, ke.secili, ke.varsayilan, ke.ulkeVarsayilani], [true, "B 16%, C 0%, A exempt", null, "B", "B"]);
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
  assert.equal(en.secilmediUyari(1, "20% standard rate"), "No VAT rate chosen: 1 product without its own rate is not sent to the till. Home and living products usually use 20% standard rate.");
  assert.match(tr.okc, /ÖKC/);
  assert.match(tr.okc, /%1/);
  assert.equal(tr.urunVarsayilan(null), "Mağazanın oranı (seçilmedi: ürün kasaya gitmez)");
  assert.equal(tr.urunVarsayilan("%20 genel oran"), "Mağazanın oranı (%20 genel oran)");
  assert.equal(tr.kasadaAcilan("B"), "Kasada doğrudan açılan ürünler yine kasanın varsayılanıyla (B) başlar; onların oranını kasada seçin.");
});
