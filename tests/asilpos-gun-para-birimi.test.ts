// Gün yükünde para birimi ve mobil para (KP-8'in panel payı; AsilPOS deposu docs/09-KENYA-PERAKENDE.md §5.1 P2;
// docs/ASILPOS.md › Para birimi): gövdenin isteğe bağlı `currency`'si üç büyük harfli kod biçimindeyse şemadan geçer, biçimi
// bozuksa 400 (`field: "currency"`), yoksa TRY sayılır; gün özetine (dayHash) girmez, Türkiye'nin özeti aynı kalır. Ödeme
// türünün cinsine `mobil` eklendi (mobil para, `zField: other`); `kind` özete girmez. Kabul kapısı (GUN_KABUL_PARA_BIRIMLERI)
// P12'den beri şube açılabilen para birimlerinin kendisi (SUBE_ACILABILIR_PARA_BIRIMLERI): bu test bağı sabitler. Retler
// (503 currency_not_ready, 409 currency_mismatch, kesirsiz birimde küsurat 400) ve para birimi kilidi veritabanında:
// tests/asilpos-gun-para-birimi-db.test.ts ve tests/sube-tipi-db.test.ts.
// Çalıştırma: npx tsx --test tests/asilpos-gun-para-birimi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { GUN_KABUL_PARA_BIRIMLERI, isParaBirimi, parsePosDay, PAYMENT_KINDS, posDayCurrency, posDayTutarlari } from "../src/lib/asilpos/day";
import { dayHash } from "../src/lib/asilpos/gun-sonu";
import { rejectionText } from "../src/lib/asilpos/status";
import { paraBicimi } from "../src/lib/format";
import { kesirAsar } from "../src/lib/para";
import { ANA_PARA_BIRIMI, PARA_BIRIMLERI, SUBE_ACILABILIR_PARA_BIRIMLERI, ULKELER } from "../src/lib/sube-tipi";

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

test("kabul kapısı: GUN_KABUL_PARA_BIRIMLERI şube açılabilen para birimlerinin kendisi (P12); ana para birimi ve tanınan birimlerle tutarlı", () => {
  // P12: kapı açıldı. Şube açılabilen her birimin günü kabul edilir; ayrı bir liste tutulmaz (biri eklenince öbürü unutulmasın).
  // Yeni birimin para sızıntısı fikstürü olmadan kapıdan geçmesini tests/para-sizinti-gun-db.test.ts durdurur
  assert.equal(GUN_KABUL_PARA_BIRIMLERI, SUBE_ACILABILIR_PARA_BIRIMLERI, "aynı dizi");
  assert.deepEqual([...GUN_KABUL_PARA_BIRIMLERI], ["TRY", "KES"]);
  assert.ok(GUN_KABUL_PARA_BIRIMLERI.includes(ANA_PARA_BIRIMI), "ana para birimi kabul edilir");
  for (const b of GUN_KABUL_PARA_BIRIMLERI) assert.ok(isParaBirimi(b), `${b} isParaBirimi`);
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

test("kesirsiz birimde küsurat: şirket kartı harcamaları da denetlenir (Aylık harcamalar'a yazılır; küsuratlı kayıt sonra düzenlenemezdi)", () => {
  const p = parse(GOLDEN);
  assert.ok(p.ok);
  const kart = { ...p.data, companyCardExpenses: [{ id: "kart-1", amount: 3_000.5, description: "Yakıt", at: "2026-10-26T10:00:00.000Z", categoryId: null }, { id: "kart-2", amount: 1_200, description: "Kırtasiye", at: "2026-10-26T11:00:00.000Z", categoryId: null }] };
  const yollar = posDayTutarlari(kart);
  assert.deepEqual(yollar.filter(([y]) => y.startsWith("companyCardExpenses.")), [["companyCardExpenses.0.amount", 3_000.5], ["companyCardExpenses.1.amount", 1_200]]);
  assert.deepEqual(yollar.filter(([y, v]) => y.startsWith("companyCardExpenses.") && kesirAsar(v, paraBicimi("KES"))).map(([y]) => y), ["companyCardExpenses.0.amount"]);
  assert.deepEqual(yollar.filter(([, v]) => kesirAsar(v, paraBicimi(ANA_PARA_BIRIMI))), [], "Türk lirasında kuruşlu kart harcaması serbest");
  // Türkiye'nin cihaz alanları denetlenmez (ülkesi TR olmayan şubede gelmez; kasa kesirsiz birimde tam sayıya zorlar)
  assert.ok(!yollar.some(([y]) => y.startsWith("okc") || y.startsWith("bankPos")));
});

test("kesirsiz birimde küsurat (P12): posDayTutarlari günün para alanlarını yoluyla verir, KDV dökümü hariç; altın gövdede küsuratlı satırlar bulunur", () => {
  const p = parse(GOLDEN);
  assert.ok(p.ok);
  const yollar = posDayTutarlari(p.data);
  const ad = yollar.map(([y]) => y);
  assert.ok(ad.includes("z.zTotal") && ad.includes("z.cash") && ad.includes("payments.0.amount") && ad.includes("lines.0.revenue"), ad.join(","));
  assert.ok(!ad.some((y) => y.includes("vat")), "KDV dökümü denetlenmez (vergi küsuratlı olabilir)");
  // Türk lirası iki haneli: altın gövdenin hiçbir tutarı ana birimde aşmaz
  assert.deepEqual(
    yollar.filter(([, v]) => kesirAsar(v, paraBicimi(ANA_PARA_BIRIMI))),
    [],
  );
  // Şilin kesirsiz: altın gövdenin küsuratlı satır cirosu (175,5 ve 148,5) yakalanır
  const kes = yollar.filter(([, v]) => kesirAsar(v, paraBicimi("KES"))).map(([y]) => y);
  assert.ok(kes.length >= 2 && kes.every((y) => y.startsWith("lines.") && y.endsWith(".revenue")), kes.join(","));
});

test("kesirsiz birimde küsurat: ödeme iptalleri ve önceki gün iadeleri de denetlenir, listenin sonunda; iadenin KDV dökümü ve belgeleri hariç", () => {
  // Mağaza kasasının gövdesi (KP-17a): iade toplamı 250, nakdi 112,3, yolları 112,3 ve 137,7; ödeme iptalleri 195 ve 60
  const p = parse(readFileSync(join(root, "tests/fixtures/asilpos-gun-iade.json"), "utf8"));
  assert.ok(p.ok && p.data.iadeler && p.data.refunds, JSON.stringify(p));
  const yollar = posDayTutarlari(p.data);
  // Yeni alanlar sonda: kasaya dönen `field` (ilk küsuratlı alan) öbür alanlarda bugünkü gibi
  const iadesiz = posDayTutarlari({ ...p.data, refunds: undefined, iadeler: undefined });
  assert.deepEqual(yollar.slice(0, iadesiz.length), iadesiz);
  assert.deepEqual(yollar.slice(iadesiz.length), [
    ["refunds.0.amount", 195],
    ["refunds.1.amount", 60],
    ["iadeler.total", 250],
    ["iadeler.cash", 112.3],
    ["iadeler.payments.0.amount", 112.3],
    ["iadeler.payments.1.amount", 137.7],
  ]);
  const kes = (day: Parameters<typeof posDayTutarlari>[0]) =>
    posDayTutarlari(day)
      .filter(([y, v]) => /^(refunds|iadeler)\./.test(y) && kesirAsar(v, paraBicimi("KES")))
      .map(([y]) => y);
  assert.deepEqual(kes(p.data), ["iadeler.cash", "iadeler.payments.0.amount", "iadeler.payments.1.amount"]);
  assert.deepEqual(kes({ ...p.data, iadeler: undefined, refunds: p.data.refunds.map((r, i) => (i === 0 ? { ...r, amount: 60.5 } : r)) }), ["refunds.0.amount"]);
  // Tam şilinli iadenin iki ondalıklı KDV'si (matrah 862,07) geçerli bir Kenya günüdür: hiçbir alan takılmaz
  const tam = { ...p.data.iadeler, total: 1_000, cash: 400, payments: p.data.iadeler.payments.map((y, i) => ({ ...y, amount: [400, 600][i] })), vat: [{ rate: 16, base: 862.07, vat: 137.93 }] };
  assert.deepEqual(kes({ ...p.data, iadeler: tam }), []);
  assert.deepEqual(yollar.filter(([, v]) => kesirAsar(v, paraBicimi(ANA_PARA_BIRIMI))), [], "Türk lirasında kuruşlu iade serbest");
});
