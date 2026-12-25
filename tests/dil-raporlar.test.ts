// Raporlar'ın dili (docs/DIL.md): Şube karşılaştırma, Kaçak raporu (kafe) ve Kayıp önleme kişinin dilinde. Satırların sırası,
// biçimi, iyi yönü ve rakamı dilden bağımsız; Türkçesi eskisiyle aynı.
// Çalıştırma: npx tsx --test tests/dil-raporlar.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { kayipMetin } from "../src/app/panel/raporlar/kayip/kayip-metin";
import { raporlarMetin } from "../src/app/panel/raporlar/raporlar-metin";
import { DILLER } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { kayipOlcusu, type LossMetric } from "../src/lib/kayip-onleme";
import { raporSatirMetin } from "../src/lib/rapor-satir-metin";
import { COMPARE_ROWS, karsilastirmaSatiri } from "../src/lib/sube-karsilastirma";
import { eksikDegerler } from "./helpers/dil-deger";
import { yalinKaynak } from "./helpers/yalin-kaynak";

test("karşılaştırmanın satırları: tanımdaki ad Türkçe kalır, ekranın adı kişinin dilinde; her satırın iki dilde adı ve açıklaması var", () => {
  assert.deepEqual(
    COMPARE_ROWS.map((r) => r.label),
    [
      "Ciro (KDV dahil)", "Açık gün", "Açık gün başına ciro", "Fiş sayısı", "Ortalama sepet", "Kasa farkı", "Ödenmez / ikram (Z)", "Ödenmez / ciro", "İndirim (Z)",
      "Zayi (malzeme maliyeti)", "İkram (malzeme maliyeti)", "Ciro (KDV hariç)", "Mal maliyeti", "Mal maliyeti / ciro", "İşçilik", "İşçilik / ciro", "Giderler (mal dahil)",
      "Kâr / zarar", "Kâr / ciro",
    ],
  );
  for (const r of COMPARE_ROWS) {
    assert.deepEqual(karsilastirmaSatiri(r.key, "tr"), { ad: r.label, ipucu: r.hint }, r.key);
    const en = karsilastirmaSatiri(r.key, "en");
    assert.deepEqual(turkceKalanlar(`${en.ad} ${en.ipucu}`, TURKCE_ASCII), [], r.key);
  }
  assert.deepEqual(Object.keys(raporSatirMetin.tr.satir), COMPARE_ROWS.map((r) => r.key), "satırı olmayan ad yok");
  // KDV'li ve KDV'siz ciro İngilizcede de ayrı adlı
  assert.equal(new Set(COMPARE_ROWS.map((r) => karsilastirmaSatiri(r.key, "en").ad)).size, COMPARE_ROWS.length);
});

test("kayıp önlemenin ölçüleri: başlıkta ve cümle içinde", () => {
  const hepsi: LossMetric[] = ["cashDiff", "iptal", "ikram", "discount"];
  assert.deepEqual(hepsi.map((m) => kayipOlcusu(m, "tr")), ["Kasa farkı", "İptal", "İkram / ödenmez", "İndirim"]);
  // Cümle içindeki yazım eskiden bu dönüşümle bulunuyordu
  for (const m of hepsi) assert.equal(kayipOlcusu(m, "tr", true), kayipOlcusu(m, "tr").toLocaleLowerCase("tr-TR"));
  assert.deepEqual(hepsi.map((m) => kayipOlcusu(m, "en")), ["Cash difference", "Cancellations", "Comp / no charge", "Discounts"]);
});

test("cümledeki her değer iki dilde de yazılır; sayısı 1 olan ad tekil, sayımı olmayan şubenin adı ekli", () => {
  assert.deepEqual(eksikDegerler(raporlarMetin), []);
  assert.deepEqual(eksikDegerler(kayipMetin), []);
  assert.equal(raporlarMetin("tr").sayimiYok("Örnek", "Kasım 2026"), "Örnek'te Kasım 2026 sayımı yok");
  assert.equal(raporlarMetin("en").sayimiYok("Örnek", "November 2026"), "No count at Örnek in November 2026");
  assert.equal(raporlarMetin("en").kalem("1"), "1 item");
  assert.equal(raporlarMetin("en").kalem("12"), "12 items");
  for (const n of [1, "1"]) assert.equal(raporlarMetin("en").tahminiOlanMalzemeSonunda(n, "November 2026"), "1 ingredient with an estimate wasn’t counted at the end of November 2026: not in the report.");
  assert.equal(raporlarMetin("en").tahminiOlanMalzemeSonunda("12", "November 2026"), "12 ingredients with an estimate weren’t counted at the end of November 2026: not in the report.");
  assert.equal(kayipMetin("en").kaydedeniBilinmeyenKayit("1"), "1 record with an unknown person.");
});

test("sayfalar dili istekten okur: başlık, sayı, tutar ve ay aynı dilde; sonuç dille saklanmaz", () => {
  assert.deepEqual([...DILLER], ["tr", "en"]);
  for (const f of ["page.tsx", "kayip/page.tsx", "kacak/page.tsx"]) {
    const s = yalinKaynak(`src/app/panel/raporlar/${f}`);
    assert.match(s, /<DilKoku>/, f);
    assert.match(s, /sayfaBasligi\(/, f);
    assert.doesNotMatch(s, /["']use cache|unstable_cache|cacheLife/, `${f}: kişinin diliyle çizilen sayfa saklanmaz`);
  }
});

test("telefonda sabit ilk sütunun açıklama satırı kırılır: rakamların sütunları kaydırınca görünür", () => {
  // Kaydırınca yerinde kalan hücrede ikinci satır (alış, satış, zayi dökümü) kırılmazsa hücre ekrandan geniş olur ve
  // bütün rakamları örter; genişliği tarayıcıda scripts/dil-raporlar-e2e.ts ölçer
  const kok = join(__dirname, "..", "src/app/panel");
  const ikiSatirli = readdirSync(kok, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx"))
    .flatMap((f) => [...readFileSync(join(kok, f), "utf8").matchAll(/<TD\s+sticky((?:(?!<\/TD>)[\s\S])*)<\/TD>/g)].map((m) => ({ f, hucre: m[1] })))
    .filter((x) => /<span className="block /.test(x.hucre));
  for (const f of ["raporlar/kacak/page.tsx", "raporlar/kacak/magaza.tsx"]) assert.equal(ikiSatirli.filter((x) => x.f === f).length, 1, f);
  for (const { f, hucre } of ikiSatirli) assert.doesNotMatch(hucre.split("\n")[0], /["' ]whitespace-nowrap/, `${f}: açıklama satırı telefonda kırılmıyor`);
});
