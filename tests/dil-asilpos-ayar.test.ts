// AsilPOS bağlantısının metinleri ve kartları iki dilde (docs/DIL.md): bağlantının her durumu, retler, uç anahtarları, kasa
// anahtarı, Uzaktan anahtarı, Silinenler, geçiş günü; pencereler, bildirimler ve hatalar. Türkçesi ekran çevrilmeden önceki
// gibi (tests/fixtures/para-altin/dil-asilpos-ayar), İngilizcesinde Türkçe söz kalmaz.
//
// Çalıştırma: npx tsx --test tests/dil-asilpos-ayar.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, mock, test } from "node:test";

import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { asilposMetinleri, asilposOlaylari, asilposParcalari, asilposTaklitleri, sunucuCizimleri } from "./helpers/asilpos-cizimleri";
import { kafeSozleri, okunanSozler } from "./helpers/kafe-sozu";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { olaylariKur, parcalariCiz, SIMDI, type OlaySonucu } from "./helpers/sube-cizimleri";

asilposTaklitleri();
// Okunamayan kartların günlüğü beklenen
mock.method(console, "error", () => {});
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

const DILLER = ["tr", "en"] as const;

describe("AsilPOS bağlantısı, anahtarı ve geçiş günü: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  const metinler = {} as Record<Dil, Record<string, unknown>>;
  const cizimler = {} as Record<Dil, Record<string, string>>;
  const olaylar = {} as Record<Dil, Record<string, OlaySonucu>>;
  before(async () => {
    const p = await asilposParcalari();
    const parca = parcalariCiz(p);
    const sunucu = await sunucuCizimleri();
    const o = olaylariKur(p, asilposOlaylari());
    for (const dil of DILLER) {
      metinler[dil] = await asilposMetinleri(dil);
      cizimler[dil] = Object.fromEntries(Object.entries(parca).map(([ad, f]) => [ad, f(dil)]));
      for (const [ad, f] of Object.entries(sunucu)) cizimler[dil][ad] = await f(dil);
      olaylar[dil] = {};
      for (const [ad, f] of Object.entries(o)) olaylar[dil][ad] = await f(dil);
    }
  });

  test("Türkçe metinler çevrilmeden önceki gibi", () => altin("dil-asilpos-ayar/metinler", metinler.tr));

  test("Türkçe çizim ekran çevrilmeden önceki gibi", () => altin("dil-asilpos-ayar/parcalar", Object.fromEntries(Object.entries(cizimler.tr).map(([ad, html]) => [ad, turkceIz(html)]))));

  test("dokununca Türkçe bildirim, pencere, hata ve gönderilen değer çevrilmeden önceki gibi", () =>
    altin("dil-asilpos-ayar/dokunuslar", Object.fromEntries(Object.entries(olaylar.tr).map(([ad, r]) => [ad, { ...r, html: turkceIz(r.html), pencere: r.pencere && turkceIz(r.pencere) }]))));

  const kalanlar = (soz: string) => turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
  const duz = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(duz) : []);
  const bildirim = (r: OlaySonucu) => r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`).join(" ");

  test("İngilizcesinde Türkçe söz kalmaz: her durum, ret, pencere ve bildirim", () => {
    const kalan: string[] = [];
    for (const [ad, v] of Object.entries(metinler.en)) {
      // İşlem geçmişinin başlığı her dilde Türkçe
      const okunan = ad === "şimdi güncelle" ? (v as { metin: string }[]).map((x) => x.metin) : ad === "özet" ? Object.values(v as Record<string, { renk: string }>).map((x) => ({ ...x, renk: "" })) : v;
      kalan.push(...duz(okunan).flatMap((t) => kalanlar(t).map((k) => `${ad}: ${k}`)));
    }
    for (const [ad, html] of Object.entries(cizimler.en)) kalan.push(...kalanlar(okunanSozler(html)).map((k) => `${ad}: ${k}`));
    for (const [ad, r] of Object.entries(olaylar.en)) for (const soz of [okunanSozler(r.html), okunanSozler(r.pencere ?? ""), bildirim(r)]) kalan.push(...kalanlar(soz).map((k) => `dokunuş, ${ad}: ${k}`));
    assert.deepEqual([...new Set(kalan)], []);
  });

  test("İngilizcesinde ikram edilen kalem satıldı diye yazılmaz, sayfa menüdeki adıyla anılır", () => {
    const soz = (ad: string) => okunanSozler(cizimler.en[ad]);
    assert.match(soz("bağlanmayan adlar"), /\d sold · \d+ days?/);
    assert.doesNotMatch(soz("bağlanmayan ikram"), /\bsold\b/);
    assert.match(soz("bağlanmayan ikram"), /\d no-charge · \d+ days?/);
    for (const f of ["src/lib/asilpos/ayar-hata-metin.ts", "src/lib/site-menu/site-hata-metin.ts", "src/app/panel/ayarlar/asilpos-metin.ts"]) {
      assert.doesNotMatch(readFileSync(join(__dirname, "..", f), "utf8"), /\bSite menu\b/, f);
    }
  });

  test("işlem geçmişinin başlığı ve sonucun rengi, sayısı, iletisi dile bağlı değil", () => {
    const [tr, en] = DILLER.map((d) => metinler[d]["şimdi güncelle"] as { ok: boolean; baslik: string }[]);
    assert.deepEqual(en.map((x) => [x.ok, x.baslik]), tr.map((x) => [x.ok, x.baslik]));
    const [otr, oen] = DILLER.map((d) => Object.entries(metinler[d]["özet"] as Record<string, { renk: string; uyarı: number; satırlar: string[] }>).map(([ad, x]) => [ad, x.renk, x.uyarı, x.satırlar.length]));
    assert.deepEqual(oen, otr);
  });

  test("dokununca gönderilen değer, bildirimin türü ve açılan pencere iki dilde aynı", () => {
    for (const [ad, r] of Object.entries(olaylar.en)) {
      const tr = olaylar.tr[ad];
      assert.deepEqual(r.gonderilen, tr.gonderilen, ad);
      assert.deepEqual([r.bildirimler.map((b) => b.tur), r.pencere === null], [tr.bildirimler.map((b) => b.tur), tr.pencere === null], ad);
    }
    assert.ok(Object.values(olaylar.en).filter((r) => r.gonderilen.length).length > 15, "kaydeden dokunuşlar okunuyor");
  });

  test("yurt dışındaki mağazanın kasa durumunda kafenin sözü yok", () => {
    const magaza = Object.entries(cizimler.en).filter(([ad]) => ad.startsWith("kasa durumu, "));
    assert.ok(magaza.length > 20, String(magaza.length));
    for (const [ad, html] of magaza) assert.deepEqual(kafeSozleri(html.replace(/id="[^"]*"|KARAOKE_SYNC_SECRET/g, "")), [], ad);
  });
});
