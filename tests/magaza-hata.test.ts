// Mağazanın ret cümleleri (docs/DIL.md › Hatalar, src/lib/perakende/hata-metin.ts):
//  - Tablo katalogdan üretilir: her cümlenin çevirisi İngilizce yarının kendisidir (değişkenli cümlede değişkenler de taşınır).
//  - Eylemin iletisi (cozHata) ve ekranın çevirisi (hataMetni) aynı tabloyu okur; İngilizce ekrana Türkçe cümle gitmez.
//  - Cümleyi koda çeviren eşlemeler iki dilde aynı kodu verir (eylem cümleyi isteğin dilinde döndürür).
//  - Mağazanın kaynağında katalog dışında ret cümlesi yok.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { cozHata } from "../src/lib/dil/hata";
import { hataTablosu } from "../src/lib/dil/hata-kalip";
import { katalog } from "../src/lib/dil/katalog";
import { magazaHata, magazaHataTablosu, turkceHata } from "../src/lib/perakende/hata-metin";
import { depoHataKodu } from "../src/lib/perakende/ic-depo-metin";
import { fisAcmaHatasi, fisEylemHatasi } from "../src/lib/perakende/mal-kabul";
import { sayimEylemHatasi } from "../src/lib/perakende/sayim-onay";
import { BELGE_DURUMLARI, BELGE_TURLERI, gecis, GECISLER, type BelgeEylemi } from "../src/lib/perakende/stok-belgesi";
import { hataMetni, urunMetinleri } from "../src/lib/perakende/urun-metin";

const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;
const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");

/** Değişkenlerin örnekleri: ad, büyük ve küçük sayı, tekil */
const ORNEKLER: unknown[][] = [
  ["Ada Havlu (B-12)", "Örnek Mağaza", "x"],
  [12_000, 3, 7],
  [1, 1, 1],
  [250, 9_999, 40],
];

function metinler(): { yol: string; tr: string; en: string }[] {
  const out: { yol: string; tr: string; en: string }[] = [];
  for (const g of magazaHataTablosu.girdiler) {
    if (typeof g.tr === "string") out.push({ yol: g.yol, tr: g.tr, en: g.en as string });
    else {
      const f = g.tr;
      // "%20, %10 ya da %0" metin alan tek cümle sayıyla denenmez
      const ornekler = g.yol === "katalog.kdvOrani" ? [["%20, %10, %1 ya da %0"]] : ORNEKLER;
      for (const a of ornekler) out.push({ yol: g.yol, tr: f(...a), en: (g.en as typeof f)(...a) });
    }
  }
  return out;
}

test("tablo: katalogdaki her cümle, değişkenleriyle, kendi İngilizcesine çevrilir (ekran ve eylem aynı)", () => {
  const hepsi = metinler();
  assert.ok(hepsi.length > 250, String(hepsi.length));
  const genel = urunMetinleri("en").hataGenel;
  for (const m of hepsi) {
    assert.equal(hataMetni(m.tr, "en"), m.en, m.yol);
    assert.equal(cozHata(m.tr, "en"), m.en, m.yol);
    assert.notEqual(m.en, genel, m.yol);
    // Türkçe ekranda ve Türkçe istekte cümle harfi harfine aynı
    assert.equal(hataMetni(m.tr, "tr"), m.tr, m.yol);
    assert.equal(cozHata(m.tr, "tr"), m.tr, m.yol);
    assert.doesNotMatch(m.en.replace("Örnek Mağaza", ""), TURKCE, m.yol);
    assert.doesNotMatch(m.en, /\.$/, `${m.yol}: sonda nokta yok`);
  }
});

test("bilinmeyen cümle: İngilizce ekranda genel cümle, eylemde olduğu gibi", () => {
  assert.equal(hataMetni("Bilinmeyen bir cümle", "en"), urunMetinleri("en").hataGenel);
  assert.equal(cozHata("Bilinmeyen bir cümle", "en"), "Bilinmeyen bir cümle");
  assert.equal(turkceHata("Unknown sentence"), "Unknown sentence");
  assert.equal(turkceHata(null), "");
});

test("eşlemeler: iki dildeki cümle aynı koda düşer", () => {
  for (const m of metinler().filter((x) => /^(belge|depo|kasa|ortak)\./.test(x.yol))) {
    assert.deepEqual(sayimEylemHatasi(m.en), sayimEylemHatasi(m.tr), m.yol);
    assert.deepEqual(fisEylemHatasi(m.en), fisEylemHatasi(m.tr), m.yol);
    assert.equal(fisAcmaHatasi(m.en), fisAcmaHatasi(m.tr), m.yol);
    assert.equal(depoHataKodu(m.en), depoHataKodu(m.tr), m.yol);
  }
  assert.deepEqual(fisEylemHatasi(magazaHata.en.belge.tamamla.bilinmeyen(3)), { kod: "bilinmeyen", sayi: 3 });
  assert.deepEqual(fisEylemHatasi(magazaHata.en.belge.tamamla.arsiv("Ada Havlu")), { kod: "arsiv", ad: "Ada Havlu" });
  assert.equal(fisAcmaHatasi(magazaHata.en.belge.ithalatNo), "ithalat_no");
  assert.equal(depoHataKodu(magazaHata.en.depo.adVar), "ad_var");
});

test("geçişler: her eylem, tür ve durumun reddi İngilizcede kendi cümlesiyle", () => {
  let sayi = 0;
  for (const e of Object.keys(GECISLER) as BelgeEylemi[])
    for (const t of BELGE_TURLERI)
      for (const d of BELGE_DURUMLARI) {
        const g = gecis(e, t, d);
        if (g.ok) continue;
        sayi++;
        const en = hataMetni(g.hata, "en");
        assert.notEqual(en, urunMetinleri("en").hataGenel, g.hata);
        assert.doesNotMatch(en, TURKCE, en);
      }
  assert.ok(sayi > 100, String(sayi));
});

test("kalıp: değişken adın içindeki sayı ve iki nokta bozulmaz; daha uzun kalıp önce", () => {
  const k = katalog("kalıp denemesi", {
    tr: { kisa: (a: string) => `Kalıp: ${a}`, uzun: (a: string) => `Kalıp: ${a} (iki)`, sayi: (n: number) => `Kalıp ${n.toLocaleString("tr-TR")} satır`, cift: (a: string, n: number) => `${a} ${n} ${a}` },
    en: { kisa: (a: string) => `Pattern: ${a}`, uzun: (a: string) => `Pattern: ${a} (two)`, sayi: (n: number) => (n === 1 ? "One line" : `${n.toLocaleString("en-GB")} lines`), cift: (a: string, n: number) => `${n} of ${a}` },
  });
  const t = hataTablosu(k);
  assert.equal(t.en("Kalıp: a: b (iki)"), "Pattern: a: b (two)");
  assert.equal(t.en("Kalıp: 1.000"), "Pattern: 1.000", "ada benzeyen sayı ad kalır");
  assert.equal(t.en("Kalıp 12.000 satır"), "12,000 lines");
  assert.equal(t.en("Kalıp 1 satır"), "One line");
  assert.equal(t.tr("One line"), "Kalıp 1 satır");
  assert.equal(t.tr("12,000 lines"), "Kalıp 12.000 satır");
  assert.equal(t.en("x 3 x"), "3 of x");
  assert.equal(t.en("x 3 y"), null);
});

test("kaynak: mağazanın veri katmanında ve eylemlerinde ret cümlesi elle yazılmaz, katalogdan gelir", () => {
  const dosyalar = [
    ...["katalog", "stok-belgesi", "ic-depo", "ice-aktarma", "sayim-dosya", "sayim-telefon", "stok-ozeti", "etiket", "az-kalan", "kacak"].map((x) => `src/server/perakende/${x}.ts`),
    ...["katalog", "stok-belgesi", "ic-depo", "mal-kabul", "stok-kasa", "urun-ekrani", "az-kalan"].map((x) => `src/lib/perakende/${x}.ts`),
    ...["magaza-depo", "magaza-ice-aktarma", "magaza-sayim", "magaza-stok-ozeti", "magaza-urun", "stok-belgesi"].map((x) => `src/server/actions/${x}.ts`),
  ];
  for (const f of dosyalar) {
    const src = read(f);
    for (const m of src.matchAll(/(?:new UserError\(|message: |\bmetin: |\bhata: )(["`])([A-ZÇĞİÖŞÜ"$](?:(?!\1).)*)\1/g)) assert.fail(`${f}: "${m[2]}" src/lib/perakende/hata-metin.ts'ye yazılmalı`);
  }
});
