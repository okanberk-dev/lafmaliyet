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
import { depoKaydetSemasi } from "../src/lib/perakende/ic-depo";
import { depoHataKodu } from "../src/lib/perakende/ic-depo-metin";
import { semaHatasi, urunDuzenlemeSemasi, urunOlusturmaSemasi } from "../src/lib/perakende/katalog";
import { fisAcmaHatasi, fisEylemHatasi } from "../src/lib/perakende/mal-kabul";
import { sayimEylemHatasi } from "../src/lib/perakende/sayim-onay";
import { BELGE_DURUMLARI, BELGE_TURLERI, belgeAcmaSemasi, gecis, GECISLER, nedenSemasi, okutmaGonderimiSemasi, type BelgeEylemi } from "../src/lib/perakende/stok-belgesi";
import { topluIslemSemasi } from "../src/lib/perakende/urun-ekrani";
import { hataGoster, hataMetni, urunMetinleri } from "../src/lib/perakende/urun-metin";
import { ayBilgisiHata } from "../src/app/panel/satislar/ay-bilgisi-metin";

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

/** Alana denenen değerler: sınırın iki yanı, kesir, yanlış tür, boş ve çok uzun metin */
const DENENEN: unknown[] = [undefined, null, "", -1, 0, -100, 600, 100, 1.5, 1.234, 1e12, NaN, Infinity, true, {}, [], [1], [{}], "x".repeat(5000), "\u0001", "ş", "yok"];
const OLAY = { id: "11111111-1111-4111-8111-111111111111", barkod: "8690000000012", urunId: null, adet: 1, geriAlinan: null, bolum: null, not: null, zaman: "2026-12-01T10:00:00Z" };
const GONDERIM = { cihaz: "deneme-telefon", cihazAdi: null, gonderim: "2026-12-01T10:00:00Z", olaylar: [OLAY] };

test("şemalar: hangi alana ne yazılırsa yazılsın ret cümlesi kataloğun kendisi (zod'un teknik cümlesi ekrana gitmez)", () => {
  type Sema = { safeParse: (g: unknown) => ReturnType<typeof topluIslemSemasi.safeParse> };
  const tablo: [string, unknown, Record<string, unknown>, string[]][] = [
    ["yeni ürün", urunOlusturmaSemasi, { ad: "Ada Havlu", fiyat: 100 }, Object.keys(urunOlusturmaSemasi.shape)],
    ["ürün düzenleme", urunDuzenlemeSemasi, { ad: "Ada Havlu" }, Object.keys(urunDuzenlemeSemasi.shape)],
    ["toplu fiyat", topluIslemSemasi, { tur: "fiyat", fiyat: 100 }, ["tur", "fiyat"]],
    ["toplu yüzde", topluIslemSemasi, { tur: "yuzde", yuzde: 5 }, ["yuzde"]],
    ["toplu indirim", topluIslemSemasi, { tur: "indirim", yuzde: 5 }, ["yuzde"]],
    ["toplu vergi", topluIslemSemasi, { tur: "vergi", kod: "B" }, ["kod"]],
    ["toplu sınıflandırma", topluIslemSemasi, { tur: "siniflandirma", kod: "63026000" }, ["kod"]],
    ["toplu eşik", topluIslemSemasi, { tur: "az_esigi", esik: 3 }, ["esik"]],
    ["sayım", belgeAcmaSemasi, { tur: "sayim", kapsam: "tam" }, ["tur", "kapsam", "kategoriler", "acilis", "depo", "not"]],
    ["mal kabul", belgeAcmaSemasi, { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "1" }, ["kaynakTur", "kaynakNo", "tedarikciAdi", "depo", "not"]],
    ["stok çıkışı", belgeAcmaSemasi, { tur: "cikis", neden: "hasar" }, ["neden", "depo", "not"]],
    ["transfer", belgeAcmaSemasi, { tur: "transfer", hedefDepo: 1 }, ["depo", "hedefDepo", "not"]],
    ["depo", depoKaydetSemasi, { ad: "Üst raf" }, ["id", "ad", "kod", "not"]],
    ["gönderim", okutmaGonderimiSemasi, GONDERIM, ["cihaz", "cihazAdi", "gonderim", "olaylar"]],
  ];
  const kacan = new Set<string>();
  let red = 0;
  const dene = (ad: string, sema: unknown, g: unknown, v: unknown) => {
    const r = (sema as Sema).safeParse(g);
    if (r.success) return;
    red++;
    const metin = semaHatasi(r.error);
    if (magazaHataTablosu.en(metin) === null) kacan.add(`${ad} ← ${String(JSON.stringify(v)).slice(0, 20)}: ${metin}`);
  };
  for (const [ad, sema, taban, alanlar] of tablo) {
    assert.ok((sema as Sema).safeParse(taban).success, `${ad}: taban geçerli`);
    for (const a of alanlar) for (const v of DENENEN) dene(`${ad}.${a}`, sema, { ...taban, [a]: v }, v);
    dene(`${ad}.fazla`, sema, { ...taban, fazla: 1 }, 1);
    for (const v of DENENEN) dene(ad, sema, v, v);
  }
  for (const a of Object.keys(OLAY)) for (const v of DENENEN) dene(`okutma.${a}`, okutmaGonderimiSemasi, { ...GONDERIM, olaylar: [{ ...OLAY, [a]: v }] }, v);
  for (const v of DENENEN) dene("neden", nedenSemasi, v, v);
  assert.ok(red > 400, String(red));
  assert.deepEqual([...kacan], []);
});

test("toplu işlem: sınırın dışındaki yüzde ve fiyat sınırı söyler, iki dilde", () => {
  const soyle = (g: unknown) => {
    const r = topluIslemSemasi.safeParse(g);
    assert.ok(!r.success, JSON.stringify(g));
    const tr = semaHatasi(r.error);
    // Eylem isteğin dilinde döndürür, ekran mağazanın dilinde gösterir: dört yolda da aynı cümle
    assert.equal(hataGoster(cozHata(tr, "en"), "en", "en"), hataGoster(tr, "en", "tr"));
    assert.equal(hataGoster(tr, "tr", "tr"), tr);
    return [tr, hataGoster(tr, "en", "tr")];
  };
  const yuzde = ["Fiyat en çok %90 düşürülür, en çok %500 artırılır", "You can lower prices by at most 90% and raise them by at most 500%"];
  const indirim = ["İndirim %0'dan büyük, %100'den küçük olmalı", "The discount must be more than 0% and less than 100%"];
  for (const y of [-100, -90.5, 600]) assert.deepEqual(soyle({ tur: "yuzde", yuzde: y }), yuzde);
  for (const y of [-10, 0, 100, 250]) assert.deepEqual(soyle({ tur: "indirim", yuzde: y }), indirim);
  assert.deepEqual(soyle({ tur: "fiyat", fiyat: 2_147_483_648 }), [magazaHata.tr.katalog.tutar.fiyat.buyuk, magazaHata.en.katalog.tutar.fiyat.buyuk]);
  for (const y of [-90, 500]) assert.ok(topluIslemSemasi.safeParse({ tur: "yuzde", yuzde: y }).success);
});

test("ekranın son denetimi: İngilizce istekte yalnız kataloglardaki cümle olduğu gibi geçer, tanınmayan genel cümle olur", () => {
  const genel = urunMetinleri("en").hataGenel;
  for (const m of metinler()) assert.equal(hataGoster(m.en, "en", "en"), m.en, m.yol);
  for (const x of ["Too small: expected number to be >=-90", "Invalid input", "Bilinmeyen bir cumle"]) assert.equal(hataGoster(x, "en", "en"), genel, x);
  // Mağazanın Satışlar'ındaki ay bilgisi formunun retleri de kayıtlı
  assert.equal(hataGoster(ayBilgisiHata.en.gunNegatif, "en", "en"), ayBilgisiHata.en.gunNegatif);
  for (const x of ["En fazla 30 gün (Eylül 2026 30 gün çeker)", "Şubat 2026 dönemi kapalı; kayıt değiştirilemez."]) {
    const en = cozHata(x, "en");
    assert.notEqual(en, x);
    assert.equal(hataGoster(en, "en", "en"), en);
  }
  assert.equal(hataGoster("Bilinmeyen", "tr", "tr"), "Bilinmeyen");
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
    ...["katalog", "stok-belgesi", "barkod-duzeltme", "ic-depo", "depo-bolumu", "ice-aktarma", "sayim-topla", "sayim-dosya", "sayim-telefon", "stok-ozeti", "etiket", "az-kalan", "kacak"].map((x) => `src/server/perakende/${x}.ts`),
    ...["katalog", "stok-belgesi", "ic-depo", "depo-bolumu", "mal-kabul", "stok-kasa", "urun-ekrani", "az-kalan"].map((x) => `src/lib/perakende/${x}.ts`),
    ...["magaza-barkod-duzeltme", "magaza-depo", "magaza-depo-bolumu", "magaza-ice-aktarma", "magaza-sayim", "magaza-sayim-topla", "magaza-stok-ozeti", "magaza-urun", "stok-belgesi"].map((x) => `src/server/actions/${x}.ts`),
  ];
  for (const f of dosyalar) {
    const src = read(f);
    for (const m of src.matchAll(/(?:new UserError\(|message: |\bmetin: |\bhata: )(["`])([A-ZÇĞİÖŞÜ"$](?:(?!\1).)*)\1/g)) assert.fail(`${f}: "${m[2]}" src/lib/perakende/hata-metin.ts'ye yazılmalı`);
  }
});
