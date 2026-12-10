// Gün yükünde para birimi ve mobil para (KP-8'in panel payı; AsilPOS deposu docs/09-KENYA-PERAKENDE.md §5.1 P2;
// docs/ASILPOS.md › Para birimi): gövdenin isteğe bağlı `currency`'si üç büyük harfli kod biçimindeyse şemadan geçer, biçimi
// bozuksa 400 (`field: "currency"`), yoksa TRY sayılır; gün özetine (dayHash) girmez, Türkiye'nin özeti aynı kalır. Ödeme
// türünün cinsine `mobil` eklendi (mobil para, `zField: other`); `kind` özete girmez. Kabul kapısı (GUN_KABUL_PARA_BIRIMLERI)
// bugün yalnız TRY: bu test sabiti bağlar. Retler (503 currency_not_ready, 409 currency_mismatch) ve para birimi kilidi
// veritabanında: tests/asilpos-gun-para-birimi-db.test.ts ve tests/sube-tipi-db.test.ts.
// Çalıştırma: npx tsx --test tests/asilpos-gun-para-birimi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { GUN_KABUL_PARA_BIRIMLERI, isParaBirimi, parsePosDay, PAYMENT_KINDS, posDayCurrency } from "../src/lib/asilpos/day";
import { dayHash } from "../src/lib/asilpos/gun-sonu";
import { rejectionText } from "../src/lib/asilpos/status";
import { ANA_PARA_BIRIMI, PARA_BIRIMLERI, ULKELER } from "../src/lib/sube-tipi";

const root = join(__dirname, "..");
/** Ortak altın gövde (AsilPOS deposundaki kopyanın baytı; tests/asilpos-adi.test.ts sabitler): Marina, 26 Ekim 2026 */
const GOLDEN = readFileSync(join(root, "tests/fixtures/asilpos-gun.golden.json"), "utf8");
const NOW = new Date("2026-12-09T12:00:00+03:00");
/**
 * Altın gövdenin gün özeti ve okunmuş hâlinin JSON uzunluğu, bu işten ÖNCEKİ kodla ölçüldü (para-altin-testleri dalının
 * ucu, 11a87b4). Türkiye'nin kasası alanı göndermez: ikisi de değişmemeli
 */
const GOLDEN_HASH = "aa28a668";
const GOLDEN_PARSED_LENGTH = 6741;

const parse = (body: unknown) => parsePosDay(typeof body === "string" ? body : JSON.stringify(body), NOW);
const golden = () => JSON.parse(GOLDEN) as Record<string, unknown> & { payments: Record<string, unknown>[] };

test("kabul kapısı: GUN_KABUL_PARA_BIRIMLERI yalnız TRY (kod sabiti); ana para birimi ve tanınan birimlerle tutarlı", () => {
  // KES'i bu listeye para sızıntısı taramasını CI'a getiren iş ekler (plan §5.1 P12); o PR bu satırı bilerek değiştirir
  assert.deepEqual([...GUN_KABUL_PARA_BIRIMLERI], ["TRY"]);
  assert.ok(GUN_KABUL_PARA_BIRIMLERI.includes(ANA_PARA_BIRIMI), "ana para birimi kabul edilir");
  for (const b of GUN_KABUL_PARA_BIRIMLERI) assert.ok((PARA_BIRIMLERI as readonly string[]).includes(b), `${b} panelin tanıdığı bir birim`);
  assert.deepEqual([...PARA_BIRIMLERI], ["TRY", "KES"]);
  assert.equal(ULKELER.TR.paraBirimi, ANA_PARA_BIRIMI);
  assert.ok(isParaBirimi("KES") && isParaBirimi("TRY"));
  assert.ok(!isParaBirimi("USD") && !isParaBirimi("try"));
});

test("alan yok: gövde bugünkü gibi okunur (okunmuş hâli ve gün özeti bu işten öncekiyle aynı), para birimi TRY sayılır", () => {
  const p = parse(GOLDEN);
  assert.ok(p.ok, JSON.stringify(p));
  assert.ok(!("currency" in p.data), "alan uydurulmaz: saklanan gövde ve sürüm geçmişi bugünküyle aynı");
  assert.equal(JSON.stringify(p.data).length, GOLDEN_PARSED_LENGTH);
  assert.equal(dayHash(p.data), GOLDEN_HASH);
  assert.equal(posDayCurrency(p.data), "TRY");
});

test("currency: üç büyük harfli kod şemadan geçer (TRY, KES, USD); tanınıp tanınmadığına alım karar verir; özet değişmez", () => {
  for (const currency of ["TRY", "KES", "USD"]) {
    const p = parse({ ...golden(), currency });
    assert.ok(p.ok, `${currency}: ${JSON.stringify(p)}`);
    assert.equal(p.data.currency, currency);
    assert.equal(posDayCurrency(p.data), currency);
    assert.equal(dayHash(p.data), GOLDEN_HASH, `${currency}: para birimi özete girmez`);
  }
  // "TRY" göndermek alansız gövdeyle aynı veriyi üretir; tek fark alanın kendisi
  const bos = parse(GOLDEN);
  const tr = parse({ ...golden(), currency: "TRY" });
  assert.ok(bos.ok && tr.ok);
  const trsiz: Record<string, unknown> = { ...tr.data };
  delete trsiz.currency;
  assert.deepEqual(trsiz, bos.data);
});

test("currency: biçimi bozuksa 400 (alan currency): küçük harf, uzun, kısa, boş, null, sayı", () => {
  for (const currency of ["try", "TRYX", "TR", "", " TRY", "Kes", null, 949, ["TRY"]]) {
    assert.deepEqual(parse({ ...golden(), currency }), { ok: false, field: "currency" }, JSON.stringify(currency));
  }
});

test("mobil para: kind mobil kabul edilir ve saklanır (zField other); gün özeti değişmez", () => {
  assert.ok(PAYMENT_KINDS.includes("mobil"));
  assert.deepEqual(PAYMENT_KINDS.slice(0, 7), ["nakit", "kart", "yemek", "havale", "cari", "online", "diger"], "bugünkü cinsler aynı sırada");
  const body = golden();
  body.payments = [...body.payments, { name: "M-Pesa", zField: "other", channel: null, count: 2, amount: 0, kind: "mobil" }];
  const withMobil = parse(body);
  assert.ok(withMobil.ok, JSON.stringify(withMobil));
  assert.equal(withMobil.data.payments.at(-1)?.kind, "mobil");
  assert.equal(withMobil.data.payments.at(-1)?.zField, "other");
  // Cinsi olmayan aynı satır (eski kasa) ve "diğer" cinsli satır aynı özeti verir: kind özete girmez
  const noKind = golden();
  noKind.payments = [...noKind.payments, { name: "M-Pesa", zField: "other", channel: null, count: 2, amount: 0 }];
  const diger = golden();
  diger.payments = [...diger.payments, { name: "M-Pesa", zField: "other", channel: null, count: 2, amount: 0, kind: "diger" }];
  const a = parse(noKind);
  const b = parse(diger);
  assert.ok(a.ok && b.ok);
  assert.equal(dayHash(withMobil.data), dayHash(a.data));
  assert.equal(dayHash(withMobil.data), dayHash(b.data));
  // Altın gövdedeki bir satırın cinsi mobil olsa da Türkiye'nin özeti aynı
  const swapped = golden();
  swapped.payments = swapped.payments.map((p, i) => (i === 1 ? { ...p, kind: "mobil" } : p));
  const c = parse(swapped);
  assert.ok(c.ok);
  assert.equal(c.data.payments[1].kind, "mobil", "eski panel bu cinsi düşürürdü, artık saklanır");
  assert.equal(dayHash(c.data), GOLDEN_HASH);
});

test("Ayarlar › AsilPOS kartı: para birimi uyuşmazlığının metni (409 currency_mismatch)", () => {
  const e = { at: "2026-12-09T10:00:00.000Z", status: 409, error: "currency_mismatch", field: null, date: "2026-12-08", zNo: null, sentZNo: null, clearedAt: null, currency: "KES", expected: "TRY" };
  const t = rejectionText(e, "2026-12-09");
  assert.match(t, /^AsilPOS'un kasası gün sonunu KES para birimiyle gönderdi \([^)]+\), ama şubenin para birimi TRY; hiçbir şey yazılmadı\. /);
  // Eksik alanlarda da cümle kurulur (garip "başka" ya da eksik ek yok)
  assert.match(rejectionText({ ...e, expected: undefined }, "2026-12-09"), /gün sonunu KES para birimiyle gönderdi \([^)]+\), ama şubenin para birimi bu değil; hiçbir/);
  assert.match(rejectionText({ ...e, currency: undefined }, "2026-12-09"), /gün sonunu şubenin para biriminden \(TRY\) farklı bir para birimiyle gönderdi \([^)]+\); hiçbir/);
  assert.match(rejectionText({ ...e, currency: undefined, expected: undefined }, "2026-12-09"), /gün sonunu şubenin para biriminden farklı bir para birimiyle gönderdi \([^)]+\); hiçbir/);
  for (const x of [e, { ...e, currency: undefined, expected: undefined }]) assert.doesNotMatch(rejectionText(x, "2026-12-09"), /KES gönderdi|birimi başka|\bbaşka\b,/);
});
