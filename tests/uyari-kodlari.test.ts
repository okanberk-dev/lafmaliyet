// Uyarı kodları (docs/UYARILAR.md; src/lib/uyari/uyari-metin.ts): kodun biçimi, iki dilde başlığı ve ne yapılacağı, yasak
// sözler; verilmiş kod silinmez ve başka anlama verilmez (tests/fixtures/uyari-kodlari.json); belge güncel; listedeki her
// kod kaynakta geçer, kaynaktaki her kod listededir.
// Çalıştırma: npx tsx --test tests/uyari-kodlari.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { uyariKaynaklari, uyarilarBelgesi } from "../scripts/uyari-belgesi";
import { EMEKLI_KODLAR, KODLAR, uyariMetin, type UyariKodu } from "../src/lib/uyari/uyari-metin";

import { metinleri, tsDosyalari } from "./helpers/dil-katalog";
import { metindekiKodlar } from "./helpers/uyari-tarama";

const KOK = join(__dirname, "..");
const oku = (f: string) => readFileSync(join(KOK, f), "utf8");
const KODLARIN = Object.keys(KODLAR) as UyariKodu[];

/** Uyarıda yazılmayanlar: nedeni söylemeyen ya da kişiyi suçlayan sözler */
const YASAK = /ters gitti|beklenmeyen|beklenmedik|lütfen|\bhata!|something went wrong|unexpected|\bplease\b|\boops\b/i;
/** Adres, ortam değişkeni ve anahtar adı: liste tarayıcıya da gider */
const GIZLI = /https?:|:\/\/|\b[A-Z]{3,}_[A-Z_]{2,}\b|\b\d{1,3}(?:\.\d{1,3}){3}\b|@[\w-]+\.\w|neon\.tech|[Ll]affogato|[Vv]ercel/;
/** Şifreleme eğrisinin adı (src/server/push/webpush.ts): bizim kodumuz değil, uyarıya da verilmez */
const EGRI = "P-256";

test("liste: kodun biçimi, iki dilde başlık ve ne yapılacağı", () => {
  assert.ok(KODLARIN.length >= 20);
  assert.equal(new Set(KODLARIN).size, KODLARIN.length);
  for (const dil of ["tr", "en"] as const) {
    const basliklar = new Set<string>();
    assert.deepEqual(Object.keys(uyariMetin[dil].kod).sort(), [...KODLARIN].sort(), dil);
    for (const kod of KODLARIN) {
      assert.match(kod, /^P-\d{3}$/);
      const m = uyariMetin[dil].kod[kod];
      assert.ok(m.baslik.length >= 10 && m.baslik.length <= 60, `${dil} ${kod}: başlık ${m.baslik.length} harf`);
      assert.doesNotMatch(m.baslik, /\.$/, kod);
      for (const [ad, cumle] of [["neden", m.neden], ["yap", m.yap]] as const) assert.match(cumle, /^\p{Lu}.{15,}\.$/u, `${dil} ${kod} ${ad}`);
      assert.ok(!basliklar.has(m.baslik), `${dil} ${kod}: başlık iki kodda aynı`);
      basliklar.add(m.baslik);
    }
  }
  for (const kod of KODLARIN) {
    const { duzey, kim, teknik, kayda } = KODLAR[kod];
    assert.ok(["bilgi", "uyari", "hata", "dur"].includes(duzey) && ["kisi", "yonetici", "sahip", "gelistirici"].includes(kim), kod);
    assert.ok(["evet", "denenir", "hayir"].includes(kayda), kod);
    assert.ok(teknik.length > 10 && !/\n/.test(teknik), kod);
  }
});

test("liste ve cümleler: yasak söz, adres ve anahtar adı yok", () => {
  for (const dil of ["tr", "en"] as const)
    for (const { yol, metin } of metinleri(uyariMetin[dil], dil)) {
      assert.doesNotMatch(metin, YASAK, yol);
      assert.doesNotMatch(metin, GIZLI, yol);
    }
  for (const kod of KODLARIN) assert.doesNotMatch(KODLAR[kod].teknik, GIZLI, kod);
});

test("bildirimin cümlesi kod hariç 160 harfi, iki cümleyi geçmez; kod en sonda ayraç içinde", () => {
  for (const dil of ["tr", "en"] as const)
    for (const { yol, metin } of metinleri(uyariMetin[dil].cumle, dil)) {
      assert.ok(metin.length <= 160, `${yol}: ${metin.length} harf`);
      assert.ok((metin.match(/[.](?= |$)/g) ?? []).length <= 2, `${yol}: ${metin}`);
      assert.doesNotMatch(metin, /\bP-\d{3}/, `${yol}: kodu ekleyen kodlu() işlevi`);
    }
});

/** Verilmiş kodun kaydı: iki dilde başlığı, Türkçe anlamı ve ne yapılacağı */
interface KodKaydi {
  tr: string;
  en: string;
  neden: string;
  yap: string;
}
const bugunku = (): Record<string, KodKaydi> =>
  Object.fromEntries(KODLARIN.map((k) => [k, { tr: uyariMetin.tr.kod[k].baslik, en: uyariMetin.en.kod[k].baslik, neden: uyariMetin.tr.kod[k].neden, yap: uyariMetin.tr.kod[k].yap }]));

/** Kayıtla bugünkü liste arasındaki izin verilmeyen farklar; emekli kodun yalnız Türkçe başlığı kalır */
function kodFarklari(kayit: Record<string, KodKaydi>, simdi: Record<string, KodKaydi>, emekli: Record<string, string>): string[] {
  const sorun: string[] = [];
  for (const [kod, eski] of Object.entries(kayit)) {
    if (kod in emekli) {
      if (emekli[kod] !== eski.tr) sorun.push(`${kod}: emekli kodun başlığı değişmiş`);
      if (kod in simdi) sorun.push(`${kod} hem listede hem emekli`);
      continue;
    }
    const yeni = simdi[kod];
    if (!yeni) {
      sorun.push(`${kod} listeden silinmiş: silmeyin, EMEKLI_KODLAR'a taşıyın`);
      continue;
    }
    for (const alan of ["tr", "en", "neden", "yap"] as const)
      if (yeni[alan] !== eski[alan]) sorun.push(`${kod} ${alan} değişmiş: kod başka anlama verilmez, yeni anlam için yeni kod açın. Yalnız sözü düzelttiyseniz tests/fixtures/uyari-kodlari.json'daki kaydını da düzeltin`);
  }
  for (const kod of [...Object.keys(simdi), ...Object.keys(emekli)]) if (!(kod in kayit)) sorun.push(`yeni kod ${kod}: tests/fixtures/uyari-kodlari.json'a başlığı ve anlamıyla ekleyin`);
  return sorun;
}

test("verilmiş kod silinmez, başka anlama verilmez: iki dilde başlığı ve anlamı kayıtlı (yeni kod kayda eklenir, kullanılmayan emekli olur)", () => {
  const kayit = JSON.parse(oku("tests/fixtures/uyari-kodlari.json")) as Record<string, KodKaydi>;
  assert.deepEqual(kodFarklari(kayit, bugunku(), EMEKLI_KODLAR), []);
  // Kaydın kendisi sınanır: anlamı, ne yapılacağı ya da yalnız İngilizce başlığı değişen, silinen ve eklenen kod yakalanır
  const degisen = (alanlar: Partial<KodKaydi>) => ({ ...bugunku(), "P-109": { ...bugunku()["P-109"], ...alanlar } });
  for (const alanlar of [{ neden: "Yazıcıda kâğıt bitti." }, { yap: "Kâğıt takın." }, { en: "The printer is out of paper" }, { tr: "Yazıcıda kâğıt bitti" }]) assert.equal(kodFarklari(kayit, degisen(alanlar), {}).length, 1, JSON.stringify(alanlar));
  const eksik = bugunku();
  delete eksik["P-109"];
  assert.equal(kodFarklari(kayit, eksik, {}).length, 1);
  assert.deepEqual(kodFarklari(kayit, eksik, { "P-109": kayit["P-109"].tr }), []);
  assert.equal(kodFarklari(kayit, { ...bugunku(), "P-199": kayit["P-109"] }, {}).length, 1);
});

test("belge: docs/UYARILAR.md listeden üretilmiş ve güncel (npm run asistan:bilgi)", () => {
  const doc = oku("docs/UYARILAR.md");
  assert.equal(doc, uyarilarBelgesi(uyariKaynaklari(KOK)), "docs/UYARILAR.md eski: npm run asistan:bilgi");
  for (const kod of KODLARIN) assert.ok(doc.includes(kod) && doc.includes(uyariMetin.tr.kod[kod].baslik) && doc.includes(uyariMetin.en.kod[kod].baslik), kod);
  assert.doesNotMatch(doc, /\.tsx?:\d+/, "satır numarası yazılmaz");
});

test("listedeki her kod kaynakta geçer, kaynaktaki her kod listededir", () => {
  const gecen = new Map<string, string[]>();
  for (const f of tsDosyalari("src")) {
    if (f === "src/lib/uyari/uyari-metin.ts" || f.endsWith("knowledge-data.ts")) continue;
    // Yorumdaki örnek kod sayılmaz
    for (const m of oku(f).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").matchAll(/["'`]([PKU]-\d{3})\b/g)) gecen.set(m[1], [...(gecen.get(m[1]) ?? []), f]);
  }
  assert.ok(!(EGRI in KODLAR) && gecen.delete(EGRI));
  for (const kod of KODLARIN) assert.ok(gecen.has(kod), `${kod} hiçbir yerde kullanılmıyor`);
  for (const [kod, f] of gecen) assert.ok(kod in KODLAR, `${kod} listede yok: ${f[0]}`);
});

test("cümlenin ortasında ya da sonunda elle yazılmış kod da listededir", () => {
  assert.deepEqual(metindekiKodlar("x.tsx", 'const a = "Olmadı (P-555)"; const b = `${x} (P-556, kayıt ${n})`; const c = <p>Bakın: P-557</p>; const d = "SKU-P-1234"; // P-558\n/* P-559 */'), ["P-555", "P-556", "P-557"]);
  for (const f of tsDosyalari("src")) {
    if (f.endsWith("knowledge-data.ts")) continue;
    const kaynak = oku(f);
    if (!/\b[PKU]-\d{3}\b/.test(kaynak)) continue;
    // Kasanın ve Uzaktan'ın kodları kendi listelerindedir
    for (const kod of metindekiKodlar(f, kaynak)) if (kod !== EGRI && kod.startsWith("P-")) assert.ok(kod in KODLAR, `${kod} listede yok: ${f}`);
  }
});
