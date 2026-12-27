// Ad eşlemesinin şube ayrımı (P7; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P7; docs/SUBE.md › Ad eşlemesi ve
// yabancı şube): saf kurallar (src/lib/ad-esleme.ts, src/lib/asilpos/day.ts yabanciPosLine) ve kaynak taraması:
//
// (a) Kaynakta `para-kapsamı: P7` işareti kalmadı (P7 bitti; eski kasa satırının bağlanması para yardımcısıyla).
// (b) Satış satırına (sales_lines, pos_daily_sales) ürün yazan her sunucu dosyası P7 kapısından geçer (yabancı şubenin
//     satırını dışarıda bırakan koşul, eylemin reddi ya da şubenin para birimine göre çözüm); liste bilinçlidir: yeni bir
//     yazan dosya ya kapıyı kullanır ya da bu listeye gerekçesiyle eklenir.
// (c) Satırı okuma anında ürüne bağlayan her sunucu dosyası (resolvePosLine) şubenin para birimine bakar.
// (d) "Eski ürün" işaretini (pos_mappings.legacy) okuyan her sunucu dosyası da.
//
// Veritabanındaki sınama: tests/ad-esleme-yabanci-db.test.ts (Kenya şubesi var) ve tests/ad-esleme-db.test.ts (Tuzla ve
// Marina'nın bugünkü davranışı). Çalıştırma: npx tsx --test tests/ad-esleme.test.ts

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { urunBaglanir, yabanciSatirMetni } from "../src/lib/ad-esleme";
import { resolvePosLine, yabanciPosLine } from "../src/lib/asilpos/day";

const ROOT = process.cwd();
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
function walk(dir: string): string[] {
  if (!existsSync(join(ROOT, dir))) return [];
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}
const isComment = (line: string) => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line);

// ---------------------------------------------------------------- Saf kurallar

test("urunBaglanir: Türk lirası ve para birimi boş şube bağlanır, Kenya şilini bağlanmaz", () => {
  assert.equal(urunBaglanir({ currency: "TRY" }), true);
  assert.equal(urunBaglanir({ currency: undefined }), true);
  assert.equal(urunBaglanir({ currency: null }), true, "para birimi boş şube Türk lirası sayılır (bugünkü kural)");
  assert.equal(urunBaglanir({}), true);
  assert.equal(urunBaglanir(null), true, "kütükte olmayan şube bugünkü gibi");
  assert.equal(urunBaglanir({ currency: "KES" }), false);
  assert.equal(urunBaglanir({ currency: "EUR" }), false);
});

test("yabanciPosLine: hiçbir adım ürüne bağlamaz; kasanın hizmet işareti kalır", () => {
  assert.deepEqual(yabanciPosLine({ isService: false }), { productId: null, isService: false, via: null });
  assert.deepEqual(yabanciPosLine({ isService: true }), { productId: null, isService: true, via: "hizmet" });
  // Aynı satır Türkiye'de üç adımdan biriyle bağlanırdı: kural yalnız yabancı şubenin satırına uygulanır
  const espresso = { posName: "Espresso", siteMenuId: "mnu-0700", slot: "M" as const, isService: false };
  const bySite = new Map([["mnu-0700|M", 7]]);
  assert.deepEqual(resolvePosLine(espresso, bySite, () => ({ productId: 3, isService: false })), { productId: 7, isService: false, via: "site" });
  assert.deepEqual(yabanciPosLine(espresso), { productId: null, isService: false, via: null });
});

test("ret metni: şubenin adı ve para birimi, doğal Türkçe, tutar yok", () => {
  const m = yabanciSatirMetni({ name: "Nairobi", currency: "KES" });
  assert.equal(m, "Nairobi başka para birimiyle (KES) çalışıyor; satışları paneldeki ürünlere bağlanmaz, kasanın gönderdiği kimlikle şubenin kataloğuna bağlanır.");
  assert.doesNotMatch(m, /\d|₺|\bTL\b/);
});

// ---------------------------------------------------------------- (a) işaret

test("(a) P7 bitti: kaynakta 'para-kapsamı: P7' işareti kalmadı", () => {
  const bad: string[] = [];
  for (const file of walk("src")) {
    read(file)
      .split("\n")
      .forEach((l, i) => {
        if (/para-kapsamı:\s*P7\b/.test(l)) bad.push(`${file}:${i + 1}`);
      });
  }
  assert.deepEqual(bad, []);
});

// ---------------------------------------------------------------- (b) ürün yazan dosyalar

/** P7 kapısı: yabancı şubeyi dışarıda bırakan koşul, eylemin reddi, şubenin para birimine göre çözüm ya da para yardımcısı */
const KAPI = /\b(yabanciHaric|yabanciSatirReddi|yabanciOlan|urunBaglanir|yabanciPosLine)\(/;

/** Satış satırı tabloları ve dosyadaki takma adları (`const t = s.posDailySales;`) */
const SATIR_TABLOLARI = ["salesLines", "posDailySales"];
function satirAdlari(text: string): string[] {
  const out = SATIR_TABLOLARI.map((t) => `s\\.${t}`);
  for (const m of text.matchAll(/\bconst\s+(\w+)\s*=\s*s\.(\w+)\s*;/g)) if (SATIR_TABLOLARI.includes(m[2])) out.push(`\\b${m[1]}`);
  return out;
}

/**
 * Satış satırına ürün (productId) yazabilen ifadeler: dosya → satırlar. Her `.insert(T)` (yeni satırın ürünü değerlerle
 * gelir, değerler başka yerde kurulabilir) ve ifadesinde (`;`'ye dek, en çok 12 satır) productId geçen `.update(T)`
 */
export function urunYazanlar(files: readonly string[] = walk("src/server")): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const file of files) {
    const text = read(file);
    const ad = `(?:${satirAdlari(text).join("|")})`;
    const ekle = new RegExp(`\\.insert\\(\\s*${ad}\\s*\\)`);
    const guncelle = new RegExp(`\\.update\\(\\s*${ad}\\s*\\)`);
    const lines = text.split("\n");
    lines.forEach((l, i) => {
      if (isComment(l)) return;
      let end = i;
      while (end < lines.length - 1 && end - i < 12 && !lines[end].includes(";")) end++;
      const ifade = lines.slice(i, end + 1).join("\n");
      if (ekle.test(l) || (guncelle.test(l) && /\bproductId\b/.test(ifade))) out.set(file, [...(out.get(file) ?? []), i + 1]);
    });
  }
  return out;
}

/** Ürün yazan dosyalar (bilinçli liste): hepsi P7 kapısından geçer */
const URUN_YAZAN_DOSYALAR = ["src/server/actions/sales.ts", "src/server/asilpos/ingest.ts", "src/server/asilpos/rematch.ts"];

test("(b) satış satırına ürün yazan dosyalar bilinen listede ve hepsi P7 kapısından geçer", () => {
  const found = urunYazanlar();
  assert.deepEqual([...found.keys()].sort(), [...URUN_YAZAN_DOSYALAR].sort(), `ürün yazan dosyalar: ${JSON.stringify([...found])}`);
  for (const f of URUN_YAZAN_DOSYALAR) assert.match(read(f), KAPI, `${f}: P7 kapısı yok`);
  // sales.ts'te her yazım yolu: eylemlerin ortak çekirdekleri kapıyı çağırır
  const sales = read("src/server/actions/sales.ts");
  for (const fn of ["writeMatch", "matchAsilposRows", "assertOpenRow", "applyAsilposMatches", "openSiteProductForSalesLine", "saveLine"]) {
    const body = sales.slice(sales.indexOf(`function ${fn}(`));
    const end = body.indexOf("\n}\n");
    assert.match(body.slice(0, end), KAPI, `${fn}: P7 kapısı yok`);
  }
  // Ad hafızasıyla öbür şubenin satırını bağlayan yazımlar da (Kasada var)
  assert.match(read("src/server/asilpos/yerel-urunler.ts"), KAPI);
});

test("(b) tarama sağlam: takma adla ve birkaç satıra bölünmüş yazım bulunur", () => {
  const found = urunYazanlar(["src/server/actions/sales.ts"]);
  // writeMatch (iki), matchAsilposRows, applyAsilposMatches, openSiteProductForSalesLine, saveLine (düzeltme ve ekleme)
  assert.ok((found.get("src/server/actions/sales.ts") ?? []).length >= 7, JSON.stringify([...found]));
});

// ---------------------------------------------------------------- (c) okuma anında bağlayanlar

test("(c) satırı okuma anında ürüne bağlayan her sunucu dosyası şubenin para birimine bakar", () => {
  const files = walk("src/server").filter((f) => read(f).split("\n").some((l) => !isComment(l) && /\bresolvePosLine\(/.test(l)));
  assert.deepEqual(files.sort(), ["src/server/asilpos/ingest.ts", "src/server/data/asilpos-ikram.ts", "src/server/data/stok-defteri.ts"]);
  for (const f of files) assert.match(read(f), /\burunBaglanir\(/, `${f}: şubenin para birimine bakmıyor`);
});

// ---------------------------------------------------------------- (d) "eski ürün" işaretini okuyanlar

test("(d) 'eski ürün' işaretini okuyan her sunucu dosyası şubenin para birimine bakar", () => {
  const files = walk("src/server").filter((f) => read(f).split("\n").some((l) => !isComment(l) && /\b(?:posMappings|m)\.legacy\b/.test(l)));
  assert.deepEqual(files.sort(), ["src/server/data/daily-sales.ts", "src/server/data/dataset.ts", "src/server/data/stok-defteri.ts"]);
  for (const f of files) assert.match(read(f), /\b(?:urunBaglanir|yabanciParaKapsami)\(/, `${f}: şubenin para birimine bakmıyor`);
});
