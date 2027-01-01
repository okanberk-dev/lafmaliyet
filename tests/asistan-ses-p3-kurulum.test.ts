// Sesli asistanın iş araçlarının ElevenLabs tanımı ve sistem istemi (docs/ASISTAN-SES.md › Kurulum, Sesle iş yapma): araçlar panelin iş
// kataloğundan üretilir, ücret işi yoktur, süreler tarayıcınınkinden uzundur; istem onayı ajana bırakmaz.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import "./helpers/server-only-yok";

import { isOturumu, KOPRU_EN_COK_MS, ARAC_EN_COK_MS, type IsOrtami } from "../src/lib/asistan-ses/is-oturumu";
import { ISTEMCI_ARAC_ADLARI } from "../src/lib/asistan-ses/istemci-araclari";
import { DOGRUDAN_ARACLAR, KART_DURUMU_ARACI, PANEL_ASISTANI_ARACI } from "../src/lib/asistan-ses/op-araclari";
import { OP_META } from "../src/lib/assistant/op-contract";
import { istemciAracTanimlari } from "../src/server/asistan-ses/istemci-tanimi";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import { SISTEM_ISTEMI } from "../src/server/asistan-ses/kurulum";
import { kurulumTanimi } from "../src/server/asistan-ses/kurulum-tanimi";

const TANIMLAR = istemciAracTanimlari();
const bul = (ad: string) => TANIMLAR.find((t) => t.name === ad)!;

describe("iş araçlarının tanımı", () => {
  test("ekran araçları, doğrudan kartlar, köprü ve kart durumu; adlar sunucu araçlarıyla çakışmaz", () => {
    const adlar = TANIMLAR.map((t) => t.name);
    assert.deepEqual(adlar, [...ISTEMCI_ARAC_ADLARI, ...DOGRUDAN_ARACLAR, PANEL_ASISTANI_ARACI, KART_DURUMU_ARACI]);
    const sunucu = kurulumTanimi("https://panel.ornek.test").araclar("x").map((t) => t.name);
    assert.equal(new Set([...adlar, ...sunucu]).size, adlar.length + sunucu.length);
  });

  test("tanımlar kısa: açıklama bir kez yazılır, girdide tek kısa söz; aynı cümle iki yerde durmaz", () => {
    const hepsi = [...TANIMLAR.map((t) => ({ name: t.name, description: t.description, girdi: t.parameters })), ...kurulumTanimi("https://panel.ornek.test").araclar("x").map((t) => ({ name: t.name, description: t.description, girdi: t.api_schema.request_body_schema }))];
    for (const t of hepsi) {
      assert.ok(t.girdi.description.length > 0 && t.girdi.description.length <= 50, `${t.name}: ${t.girdi.description}`);
      // Zorunlu şubeyi alanın açıklaması söyler
      if (/Şube zorunlu/.test(t.description)) assert.fail(`${t.name}: şube sözü alanın açıklamasında`);
    }
    for (const ad of ["zayi_ikram_ekle", "mal_girisi_ekle", "sayim_miktari", "kasadan_cikan_ekle"]) assert.match(bul(ad).parameters.properties!.sube.description, /'Tümü' seçiliyse kullanıcıya sor/, ad);
    const boy = JSON.stringify(hepsi).length;
    assert.ok(boy < 44_000, `${boy} karakter: önbellek soğukken görüşmenin fiyatı bu uzunlukla artar (docs/ASISTAN-SES.md › Maliyet)`);
  });

  test("okuma aracı, aracı olan işi panele yollamaz", () => {
    const menu = kurulumTanimi("https://panel.ornek.test").araclar("x").find((t) => t.name === "menu_durumu")!.description;
    assert.match(menu, /Yalnız okur; Tükendi yapmak urun_tukendi_yap, satışa açmak urun_satisa_ac aracıyla\./);
    assert.doesNotMatch(menu, /panelde Menü ekranında/);
  });

  test("tarayıcı her iş aracını karşılar: ajana bağlanan araç yanıtsız kalmaz", () => {
    const o = isOturumu({ dil: "tr", simdi: () => 0 } as IsOrtami);
    assert.deepEqual(Object.keys(o.araclar).sort(), TANIMLAR.map((t) => t.name).filter((n) => !(ISTEMCI_ARAC_ADLARI as readonly string[]).includes(n)).sort());
  });

  test("ücret işi, not ve fiş alanı yok; her alanın türü ve açıklaması var", () => {
    for (const t of TANIMLAR) {
      if (t.name in OP_META) assert.notEqual(OP_META[t.name as keyof typeof OP_META].moneyPersonal, true, t.name);
      const alanlar = t.parameters.properties ?? {};
      assert.ok(!("not" in alanlar) && !("fisFotografi" in alanlar), t.name);
      for (const [k, v] of Object.entries(alanlar)) assert.ok(v.type && v.description, `${t.name}.${k}`);
    }
  });

  test("tarih ve ay alanlarının biçimi açıklamada: hizmetin şeması kalıp taşımaz", () => {
    assert.match(bul("harcama_ekle").parameters.properties!.tarih.description, /\(YYYY-AA-GG\)$/);
    assert.match(bul("hatirlaticim_kaydet").parameters.properties!.saat.description, /\(SS:DD\)$/);
    assert.match(bul("sayim_miktari").parameters.properties!.ay.description, /YYYY-AA/);
    assert.equal(bul("hatirlatici_ekle").parameters.properties!.ilkTarih.description.match(/YYYY-AA-GG/g)?.length, 1);
    assert.doesNotMatch(bul("harcama_ekle").parameters.properties!.kategori.description, /YYYY/);
  });

  test("ajanın beklediği süre tarayıcınınkinden uzun ve hizmetin sınırında", () => {
    assert.ok(bul(PANEL_ASISTANI_ARACI).response_timeout_secs * 1000 > KOPRU_EN_COK_MS);
    for (const ad of [...DOGRUDAN_ARACLAR, KART_DURUMU_ARACI]) assert.ok(bul(ad).response_timeout_secs * 1000 > ARAC_EN_COK_MS, ad);
    for (const t of TANIMLAR) assert.ok(t.expects_response && t.response_timeout_secs >= 1 && t.response_timeout_secs <= 120, t.name);
  });
});

describe("sistem istemi: iş", () => {
  const satir = (re: RegExp) => assert.match(SISTEM_ISTEMI, re);
  test("ajan işi aracıyla ister, önce kendisi onay sormaz; onayı vermez, sonucu panelin cümlesiyle söyler", () => {
    satir(/panelAsistani/);
    satir(/soyle cümlesini AYNEN söyle/);
    satir(/kartDurumu/);
    satir(/Onayı sen veremezsin/);
    satir(/onay_bekliyor ya da ikinci_onay_bekliyor: iş YAPILMADI/);
    satir(/hiçbir tutar ekleme/);
  });
  test("ekrandan seçileni ajan bilmez: aynı aracı aynı bilgilerle yeniden çağırır", () => {
    for (const dil of ["tr", "en"] as const) assert.ok(SISTEM_ISTEMI.includes(soyleMetin(dil).ekrandanSectim.replace(/\.$/, "")), dil);
    satir(/Ekrandan seçtim.*\| Son çağırdığın aracı AYNI bilgilerle yeniden çağır: seçileni panel ekler/);
  });

  test("kişiye hep siz denir; soyle geldiği dilde aynen söylenir; uzun liste baştan sona okunmaz", () => {
    satir(/Türkçede kişiye hep "siz" de/);
    satir(/soyle kişinin dilinde gelir/);
    satir(/Uzun listede sayıyı ve ilk üçünü söyle/);
  });

  test("denemede yanlış çıkan üç söz: iki ürüne aynı iş, not aldım, çeviride olmuş gibi söylemek", () => {
    satir(/birden çok iş istedi; aynı işi iki ürün için istemek de birden çok iştir \("latteyle ayran bitti"\) \|.*panelAsistani/);
    satir(/^12\. .*Hiçbir yere yazılmadı: "not aldım", "not ettim", "noted" deme; isterse hatırlatıcı kurabileceğini söyle\./m);
    satir(/onay_bekliyor ya da ikinci_onay_bekliyor: iş YAPILMADI\..*"I've set \/ marked" değil, "Ready to mark … as sold out\. Shall I do it\?"/);
  });

  test("eski 'hiçbir şeyi yazamazsın' kuralı kalktı; olmayan işler sayılı", () => {
    assert.doesNotMatch(SISTEM_ISTEMI, /Yazabildiğin TEK şey/);
    satir(/Silme, maaş, ücret ve vardiya işi sesle yapılmaz/);
  });
});
