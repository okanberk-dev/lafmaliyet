// Gün ayrıntısının KDV satırında vergi kodu (PN04 K-14; hesap sözleşmesi §6): vergi kodlu şubede kasa `z.vat[]`'ı oran ve
// kod başına gönderir; aynı orandaki iki satır (sıfır oranlı "C" ve muaf "E", ikisi de %0) yöneticinin gün görünümünde ve
// gün sonu e-postasında (ikisi de asilposDayDetail) yalnız oranla yazılınca ayırt edilemezdi. Etiket artık kodu orandan
// önce taşır ("KDV C %0"; önceki gün iadeleri bölümü ve muhasebe paketiyle aynı sıra); kodsuz satır (Türkiye'nin kasası alanı
// göndermez) bugünkü gibi "KDV %10". Ayrıştırıcı kodu saklar (bozuk kod yok sayılır, satır kalır, yolu günlüğe yazılır);
// Türkiye'nin altın gövdesinin okunmuş dökümü ve gün özeti aynı.
// Çalıştırma: npx tsx --test tests/gun-ayrinti-vergi-kodu.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";

import { parsePosDay } from "../src/lib/asilpos/day";
import { asilposDayDetail } from "../src/lib/asilpos/gun-ayrinti";
import { iadeSummaryRows } from "../src/lib/asilpos/iadeler";
import { dayHash } from "../src/lib/asilpos/gun-sonu";
import { paraBicimi } from "../src/lib/format";
import { ANA_PARA_BICIMI } from "../src/lib/para";

const root = join(__dirname, "..");
/** Ortak altın gövde (Marina, 26 Ekim 2026; zTotal 3544) */
const GOLDEN = readFileSync(join(root, "tests/fixtures/asilpos-gun.golden.json"), "utf8");
const NOW = new Date("2026-12-09T12:00:00+03:00");
/** Altın gövdenin gün özeti (tests/asilpos-gun-vergi-kodu.test.ts ile aynı sabit) */
const GOLDEN_HASH = "aa28a668";
/** Kodlu döküm: %16 (A), sıfır oranlı (C) ve muaf (E); Σ(matrah + vergi) = altın gövdenin zTotal'ı */
const KODLU = [
  { rate: 16, code: "A", base: 2000, vat: 320 },
  { rate: 0, code: "C", base: 724, vat: 0 },
  { rate: 0, code: "E", base: 500, vat: 0 },
];

const parse = (body: unknown) => parsePosDay(typeof body === "string" ? body : JSON.stringify(body), NOW);
const golden = () => JSON.parse(GOLDEN) as Record<string, unknown> & { z: Record<string, unknown> };
const kodlu = (vat: unknown = KODLU) => {
  const b = golden();
  b.z = { ...b.z, vat };
  return { ...b, currency: "KES" };
};
const kdvSatirlari = (rows: [string, string][]) => rows.filter(([k]) => k.startsWith("KDV "));
const yazarkasa = (d: ReturnType<typeof asilposDayDetail>) => d.sections.find((s) => s.title === "Yazarkasa ve KDV")?.rows ?? [];

test("ayrıştırıcı kodu saklar: üç satır, her biri kendi koduyla", () => {
  const p = parse(kodlu());
  assert.ok(p.ok, JSON.stringify(p));
  assert.deepEqual(p.data.z.vat, KODLU);
});

test("gün ayrıntısı: kodlu satırın etiketi kodu taşır, aynı orandaki iki satır ayırt edilir", () => {
  const p = parse(kodlu());
  assert.ok(p.ok, JSON.stringify(p));
  const rows = kdvSatirlari(yazarkasa(asilposDayDetail(p.data, paraBicimi("KES"))));
  assert.deepEqual(
    rows.map(([k]) => k),
    ["KDV A %16", "KDV C %0", "KDV E %0"],
  );
  assert.equal(new Set(rows.map(([k]) => k)).size, 3, "etiketler ayrı");
});

test("bozuk kod yok sayılır: satır okunur, etiketi yalnız oran; anahtar saklanmaz", () => {
  const p = parse(kodlu(KODLU.map((v, i) => (i === 2 ? { ...v, code: 42 } : i === 1 ? { ...v, code: "" } : v))));
  assert.ok(p.ok && p.data.z.vat?.length === 3, JSON.stringify(p));
  assert.deepEqual(p.data.z.vat, [KODLU[0], { rate: 0, base: 724, vat: 0 }, { rate: 0, base: 500, vat: 0 }]);
  assert.deepEqual(
    kdvSatirlari(yazarkasa(asilposDayDetail(p.data, paraBicimi("KES")))).map(([k]) => k),
    ["KDV A %16", "KDV %0", "KDV %0"],
  );
});

test("bozuk kodun yolu günlüğe yazılır (öteki satır alanları gibi); geçerli kodlu ve kodsuz satır yazılmaz", () => {
  const warn = mock.method(console, "warn", () => {});
  try {
    const p = parse(kodlu(KODLU.map((v, i) => (i === 2 ? { ...v, code: 42 } : i === 1 ? { ...v, code: "" } : v))));
    assert.ok(p.ok, JSON.stringify(p));
    const lines = warn.mock.calls.map((c) => c.arguments.map(String).join(" "));
    const dropped = lines.find((l) => l.includes("okunamayan alanlar yazılmadı"));
    assert.ok(dropped, "uyarı yazıldı");
    assert.match(dropped!, /z\.vat\.1\.code, z\.vat\.2\.code$/);
    warn.mock.resetCalls();
    assert.ok(parse(kodlu()).ok && parse(GOLDEN).ok);
    assert.equal(
      warn.mock.calls.filter((c) => c.arguments.map(String).join(" ").includes("z.vat")).length,
      0,
      "geçerli kodda ve kodsuz Türkiye gövdesinde z.vat uyarısı yok",
    );
  } finally {
    warn.mock.restore();
  }
});

test("aynı sıra: gün satırının etiketi önceki gün iadeleri bölümünün kodlu KDV etiketiyle aynı", () => {
  const p = parse(kodlu());
  assert.ok(p.ok, JSON.stringify(p));
  const gun = kdvSatirlari(yazarkasa(asilposDayDetail(p.data, paraBicimi("KES")))).map(([k]) => k);
  const iade = iadeSummaryRows({ count: 1, total: 100, cash: 0, payments: [], vat: KODLU, docs: [] }, p.data.z.zTotal, paraBicimi("KES"))
    .map(([k]) => k)
    .filter((k) => k.startsWith("KDV "));
  assert.deepEqual(iade, gun);
});

test("Türkiye: kodsuz döküm, etiket ve değer bugünkü gibi; okunmuş dökümde kod anahtarı yok, gün özeti aynı", () => {
  const p = parse(GOLDEN);
  assert.ok(p.ok, JSON.stringify(p));
  assert.deepEqual(p.data.z.vat, [
    { rate: 10, base: 2312.74, vat: 231.26 },
    { rate: 20, base: 833.33, vat: 166.67 },
  ]);
  assert.ok(!p.data.z.vat!.some((v) => "code" in v), "kodsuz satırda anahtar eklenmez");
  assert.equal(dayHash(p.data), GOLDEN_HASH);
  const rows = kdvSatirlari(yazarkasa(asilposDayDetail(p.data, ANA_PARA_BICIMI)));
  assert.deepEqual(rows, [
    ["KDV %10", `matrah ${ANA_PARA_BICIMI.money(2312.74)} · KDV ${ANA_PARA_BICIMI.money(231.26)}`],
    ["KDV %20", `matrah ${ANA_PARA_BICIMI.money(833.33)} · KDV ${ANA_PARA_BICIMI.money(166.67)}`],
  ]);
});

test("kodlu gövdenin gün özeti kodsuz hâliyle aynı (KDV dökümü özete girmez: kod eklenince gün yeniden işlenmez)", () => {
  const a = parse(kodlu());
  const b = parse(kodlu(KODLU.map((v) => ({ rate: v.rate, base: v.base, vat: v.vat }))));
  assert.ok(a.ok && b.ok);
  assert.equal(dayHash(a.data), dayHash(b.data));
});
