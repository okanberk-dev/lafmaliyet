// Metin katalogları (docs/DIL.md): her katalogun iki yarısı aynı anahtarlarda, işlevlerle ve aynı `{ad}`
// yerleriyle; boş metin yok; başlıkta sonda nokta yok; İngilizcede Türkçe harf ve Türkçe harfsiz Türkçe sözcük yok.
// Kataloglar dosya taramasıyla bulunur: yeni katalog kendiliğinden denetlenir.

import assert from "node:assert/strict";
import { test } from "node:test";

import { cozHata, dilli, hataKaydet, zMetin } from "../src/lib/dil/hata";
import { katalog, katalogAdi, katalogMu } from "../src/lib/dil/katalog";
import { INGILIZCEDE_DE_VAR, KORUNAN_TERIMLER, MARKALAR, turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { asciiSozcukler, katalogDosyalari, kataloglar, metinleri } from "./helpers/dil-katalog";

/** Adı `metin.ts` ile bitmeyen katalog dosyaları: metni kuralıyla aynı dosyada duran eski modüller */
const METIN_ADSIZ = ["src/lib/perakende/magaza-bildirim.ts", "src/lib/perakende/magaza-gunu.ts", "src/lib/yonetici-kapsami.ts"];

/** Metnin tipi ve biçimi: anahtarlar, işlev olup olmadığı (parametreleri tip denetimi eşler), `{ad}` yerleri */
function iskelet(v: unknown): unknown {
  if (typeof v === "function") return "işlev";
  if (typeof v === "string") return `metin ${[...v.matchAll(/\{(\p{L}\w*)(?:\|[^}]*)?\}/gu)].length}`;
  if (Array.isArray(v)) return v.map(iskelet);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, iskelet((v as Record<string, unknown>)[k])]));
  return typeof v;
}

test("katalog: dilin yarısını verir, tanınmayan dilde Türkçe", () => {
  const k = katalog("örnek", { tr: { a: "Kaydet", b: (n: number) => `${n} kayıt` }, en: { a: "Save", b: (n) => `${n} records` } });
  assert.equal(k("en").a, "Save");
  for (const d of ["tr", "de", null, undefined]) assert.equal(k(d), k.tr);
  assert.ok(katalogMu(k) && !katalogMu({ tr: 1, en: 2 }) && !katalogMu(() => 1));
  assert.equal(katalogAdi(k), "örnek");
  // Eski `Record<dil, metinler>` okuması sürer
  assert.equal(k["en"].b(2), "2 records");
});

test("hata iletisi: Türkçesi olduğu gibi kalır, İngilizcesi kayıt defterinden bulunur", () => {
  const k = katalog("örnek hata", { tr: { kapali: (ad: string) => `${ad} kapalı`, tutar: "Örnek tutar girin" }, en: { kapali: (ad) => `${ad} is closed`, tutar: "Enter a sample amount" } });
  assert.deepEqual(dilli(k, (m) => m.kapali("X1")), { tr: "X1 kapalı", en: "X1 is closed" });
  assert.equal(zMetin(k, (m) => m.tutar), "Örnek tutar girin");
  assert.equal(cozHata("Örnek tutar girin", "en"), "Enter a sample amount");
  assert.equal(cozHata("Örnek tutar girin", "tr"), "Örnek tutar girin");
  assert.equal(cozHata("Kayıtsız ileti", "en"), "Kayıtsız ileti");
  assert.equal(hataKaydet({ tr: "Örnek tutar girin", en: "Enter a sample amount" }), "Örnek tutar girin");
  assert.throws(() => hataKaydet({ tr: "Örnek tutar girin", en: "Something else" }), /iki İngilizcesi/);
});

test("katalog dosyalarının adı metin.ts ile biter, kataloglar dışa açık", async () => {
  const dosyalar = katalogDosyalari();
  assert.ok(dosyalar.length > 10);
  assert.deepEqual(dosyalar.filter((f) => !/metin\.ts$/.test(f)).sort(), METIN_ADSIZ);
  const bulunan = new Set((await kataloglar()).map((k) => k.dosya));
  assert.deepEqual(dosyalar.filter((f) => !bulunan.has(f)), [], "dışa açılmamış katalog");
});

test("iki yarı aynı biçimde; boş metin ve başlıkta sonda nokta yok", async () => {
  for (const { dosya, ad, katalog: k } of await kataloglar()) {
    assert.deepEqual(iskelet(k.en), iskelet(k.tr), `${dosya} › ${ad}`);
    for (const yari of ["tr", "en"] as const)
      for (const { yol, metin } of metinleri(k[yari])) {
        if (!yol.includes("()")) assert.ok(metin.trim() || metin === "", `${ad}.${yari}.${yol}: boş`);
        if (/(^|\.)(baslik|title)$/.test(yol)) assert.doesNotMatch(metin, /[^.]\.$/, `${ad}.${yari}.${yol}: sonda nokta`);
      }
  }
});

test("İngilizcede Türkçe harf ve Türkçe sözcük kalmamış", async () => {
  const kalan: string[] = [];
  for (const { ad, katalog: k } of await kataloglar())
    for (const { yol, metin } of metinleri(k.en)) {
      const s = turkceKalanlar(metin, TURKCE_ASCII);
      if (s.length) kalan.push(`${ad}.${yol}: ${s.join(", ")} (${metin.slice(0, 80)})`);
    }
  assert.deepEqual([...new Set(kalan)], []);
});

test("Türkçe harfsiz sözcük listesi güncel (npx tsx scripts/turkce-ascii.ts)", async () => {
  const dus = new Set([...INGILIZCEDE_DE_VAR, ...KORUNAN_TERIMLER, ...MARKALAR].map((s) => s.toLowerCase()));
  const eksik = new Set<string>();
  for (const { katalog: k } of await kataloglar()) for (const { metin } of metinleri(k.tr)) for (const s of asciiSozcukler(metin)) if (!dus.has(s) && !TURKCE_ASCII.has(s)) eksik.add(s);
  assert.deepEqual([...eksik].sort(), []);
  for (const s of ["kaydet", "tamam", "sil", "ekle", "masa", "kasa", "adet", "tutar"]) assert.ok(TURKCE_ASCII.has(s), s);
  for (const s of ["bar", "online", "site", "transfer"]) assert.ok(!TURKCE_ASCII.has(s), s);
});
