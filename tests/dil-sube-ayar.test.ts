// Şubeler'in ve bir şubenin ayar kartlarının bütün parçaları iki dilde (docs/DIL.md): kartlar her durumuyla, pencereler,
// bildirimler ve formun hataları. Türkçesi ekran çevrilmeden önceki çizimle aynı (tests/fixtures/para-altin/dil-sube-ayar),
// İngilizcesinde Türkçe söz kalmaz; formun gönderdiği değer dile bağlı değil, yurt dışındaki mağazada kafenin sözü yok.
//
// Çalıştırma: npx tsx --test tests/dil-sube-ayar.test.ts

import assert from "node:assert/strict";
import { before, describe, mock, test } from "node:test";

import { ozetTabaniGirdisi } from "../src/lib/branch-settings/groups";
import type { Dil } from "../src/lib/dil";
import { cozHata } from "../src/lib/dil/hata";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { BRANCH_FEATURE_IDS, BRANCH_FEATURES, LOCKED_FEATURES } from "../src/lib/branch-features";
import { OZELLIK_ACIKLAMA_EN, ozellikRet } from "../src/lib/ozellik-metin";
import { siteSaatHata } from "../src/lib/site-saat-metin";
import { subeKuralHata } from "../src/lib/sube-liste-metin";
import { menuKaynagiRet } from "../src/lib/menu/menu-kaynagi-metin";

import { kafeSozleri, okunanSozler } from "./helpers/kafe-sozu";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { SIMDI, subeCizimleri, subeEylemleriniTaklitEt, subeOlaylari, type OlaySonucu } from "./helpers/sube-cizimleri";

subeEylemleriniTaklitEt();
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

describe("Şubeler ve şube ayarları: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  let cizimler: Record<string, (dil: Dil) => string>;
  const olaylar = {} as Record<Dil, Record<string, OlaySonucu>>;
  before(async () => {
    cizimler = await subeCizimleri();
    const o = await subeOlaylari();
    for (const dil of ["tr", "en"] as const) {
      olaylar[dil] = {};
      for (const [ad, f] of Object.entries(o)) olaylar[dil][ad] = await f(dil);
    }
  });

  test("Türkçe çizim ekran çevrilmeden önceki gibi", () => {
    altin("dil-sube-ayar/parcalar", Object.fromEntries(Object.entries(cizimler).map(([ad, f]) => [ad, turkceIz(f("tr"))])));
  });

  test("dokununca Türkçe bildirim, pencere, hata ve gönderilen değer çevrilmeden önceki gibi", () => {
    altin("dil-sube-ayar/dokunuslar", Object.fromEntries(Object.entries(olaylar.tr).map(([ad, r]) => [ad, { ...r, html: turkceIz(r.html), pencere: r.pencere && turkceIz(r.pencere) }])));
  });

  /** İngilizce çizimde kalan Türkçe sözler, yeriyle. Kasanın rapora yazdığı metin (`lang="tr"`) veridir */
  const kalanlar = (html: string) => {
    const soz = okunanSozler(html.replace(/<(li|span)[^>]* lang="tr"[^>]*>[^<]*<\/\1>/g, ""));
    return turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
  };

  test("İngilizce çizimde Türkçe söz kalmaz; eylemin ve kasanın verdiği dışında bildirimde, pencerede ve hatada da", () => {
    const kalan = Object.entries(cizimler).flatMap(([ad, f]) => kalanlar(f("en")).map((k) => `${ad}: ${k}`));
    for (const [ad, r] of Object.entries(olaylar.en)) for (const k of [...kalanlar(r.html), ...kalanlar(r.pencere ?? ""), ...kalanlar(r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`).join(" "))]) kalan.push(`dokunuş, ${ad}: ${k}`);
    assert.deepEqual(kalan, []);
  });

  test("formun değeri dile bağlı değil: seçenekler, kutular ve dokununca gönderilen aynı", () => {
    const degerler = (html: string) => [...html.matchAll(/<(?:option|input)[^>]*>/g)].map((m) => m[0].replace(/ (?:aria-label|class|title|placeholder)="[^"]*"/g, ""));
    for (const [ad, ciz] of Object.entries(cizimler)) assert.deepEqual(degerler(ciz("en")), degerler(ciz("tr")), ad);
    for (const [ad, r] of Object.entries(olaylar.en)) {
      assert.deepEqual(r.gonderilen, olaylar.tr[ad].gonderilen, ad);
      assert.deepEqual([r.bildirimler.length, r.pencere === null], [olaylar.tr[ad].bildirimler.length, olaylar.tr[ad].pencere === null], ad);
    }
    assert.ok(Object.values(olaylar.en).filter((r) => r.gonderilen.length).length > 25, "kaydeden dokunuşlar okunuyor");
  });

  test("yurt dışındaki mağazanın kartlarında kafenin sözü yok", () => {
    const magaza = Object.entries(cizimler).filter(([ad]) => /^(özellikler, mağaza|KDV, Kenya|muhasebe, Kenya|fiş|cihaz, yazarkasasız|stok kipi|fatura stok|özet tabanı|vardiya, hiç yok|menü, sitesiz)/.test(ad));
    assert.ok(magaza.length > 25);
    // "Faturayla stok girişi"nin Türkçe açıklaması iki iş türünde de aynı cümle ("hammaddeye bağlı kalemleri"); Türkçesi değişmedi
    for (const dil of ["tr", "en"] as const) for (const [ad, f] of magaza.filter(([ad]) => dil === "en" || !ad.startsWith("fatura stok"))) assert.deepEqual(kafeSozleri(f(dil).replace(/id="[^"]*"/g, "")), [], `${ad} (${dil})`);
  });

  test("her özelliğin İngilizce açıklaması var; ret metinleri kayıtlı", () => {
    assert.deepEqual(Object.keys(OZELLIK_ACIKLAMA_EN).sort(), BRANCH_FEATURE_IDS.filter((id) => !LOCKED_FEATURES.includes(id)).sort());
    for (const k of [siteSaatHata, menuKaynagiRet] as { tr: object; en: object }[])
      for (const [ad, tr] of Object.entries(k.tr)) if (typeof tr === "string") assert.equal(cozHata(tr, "en"), (k.en as Record<string, unknown>)[ad], ad);
    assert.equal(cozHata(menuKaynagiRet.tr.engelli(3), "en"), menuKaynagiRet.en.engelli(3));
    // Türkçesinde özelliğin ve şubenin adı yan yana: şubenin adı birden çok sözcükken de doğru ayrılır
    for (const f of BRANCH_FEATURES.filter((x) => x.single))
      for (const sube of ["Tuzla", "Tuzla Sahil"])
        assert.equal(cozHata(ozellikRet.tr.subede(f.label, sube), "en"), `${f.label} is on in ${sube}; turn it off there first (only one branch can have it)`);
    // Kart oranı İngilizcede noktayla yazılır; örnek bunu gösterir
    assert.match(subeKuralHata.en.oranYazin, /dot for decimals \(e\.g\. 2\.5\)/);
  });

  test("özetin tabanı iki dilde aynı sayıyı okur", () => {
    for (const [tr, en] of [["1.500", "1,500"], ["1500", "1500"], ["", ""]] as const) assert.deepEqual(ozetTabaniGirdisi(en, "en"), ozetTabaniGirdisi(tr, "tr"), tr);
    assert.ok("error" in ozetTabaniGirdisi("abc", "en"));
  });
});
