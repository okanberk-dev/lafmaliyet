// Açık hesap tahsilatı iptali gün kartında ve e-postasında ödeme iptallerinden ayrı (kasa KS33; sözleşme AsilPOS deposunda
// docs/03-ENTEGRASYON.md › `refunds[]`, panelde docs/ASILPOS.md). Kasa aynı gün iptal edilen tahsilatı `refunds[]`'ta ödeme
// iptaliyle aynı biçimde yollar; ileride satıra isteğe bağlı `kind` ekler: `"tahsilat"` açık hesap tahsilatının iptali,
// `"odeme"` (ya da alan yok, eski kasa) satış ödemesinin iptali. Panel alanı önceden okur: tahsilat iptali "Ödeme
// iptalleri" sayısına ve toplamına karışmaz, kendi satırında ("Tahsilat iptalleri") ve tek tek (tutar ve neden) görünür.
// Alansız gövdede görünüm değişmez. `refunds` yine hesaba katılmaz (yalnız gösterim).
// Çalıştırma: npx tsx --test tests/tahsilat-iptali.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AsilposDayCard } from "../src/app/panel/kasa/asilpos-day-card";
import { parsePosDay, type PosDayPush } from "../src/lib/asilpos/day";
import { asilposDayDetail, dayDetailNotes } from "../src/lib/asilpos/gun-ayrinti";
import { dayHash, renderDayEnd, type DayEndMail } from "../src/lib/asilpos/gun-sonu";
import { ANA_PARA_BICIMI } from "../src/lib/para";

const NOW = new Date("2026-11-23T12:00:00+03:00");
const GOLDEN = readFileSync(join(process.cwd(), "tests/fixtures/asilpos-gun.golden.json"), "utf8");
/** Altın gövdenin iki ödeme iptali (195 kart, 60 nakit) ve sırayla eklenen tahsilat iptali */
const TAHSILAT = { amount: 500, zField: "cash", name: "Nakit", channel: null, reason: "Yanlış müşteriye yazıldı" };

const body = (refunds?: unknown[]) => {
  const b = JSON.parse(GOLDEN) as Record<string, unknown> & { refunds: Record<string, unknown>[] };
  if (refunds) b.refunds = refunds as Record<string, unknown>[];
  return JSON.stringify(b);
};
const parse = (s: string): PosDayPush => {
  const r = parsePosDay(s, NOW);
  assert.ok(r.ok, r.ok ? "" : r.field);
  return r.data;
};
const plain = (s: string) => s.replace(/\u00a0/g, " ");
const golden = () => JSON.parse(GOLDEN) as { refunds: Record<string, unknown>[] };

/** Gün kartı (HTML), e-posta (konu, HTML, metin) ve ayrıntı katının özeti: alansız gövdenin bugünkü çıktısı */
function views(d: PosDayPush) {
  const detail = asilposDayDetail(d, ANA_PARA_BICIMI);
  const mail: DayEndMail = {
    branchName: "Marina",
    date: d.date,
    para: ANA_PARA_BICIMI,
    z: d.z,
    payments: d.payments,
    ikram: d.ikram,
    values: null,
    missing: [],
    report: "auto",
    corrected: true,
    yesterday: { date: "2026-10-25", zTotal: null },
    lastWeek: { date: "2026-10-19", zTotal: null },
    online: null,
    link: "https://example.test/panel/kasa",
    detail,
  };
  return { detail, notes: dayDetailNotes(detail), card: renderToStaticMarkup(createElement(AsilposDayCard, { detail: { ...detail, sends: 2 } })), mail: renderDayEnd(mail) };
}
const rows = (d: ReturnType<typeof asilposDayDetail>) => d.sections.flatMap((s) => s.rows.map(([l, v]) => `${s.title} › ${l}: ${plain(v)}`));

test("ayrıştırıcı: `kind` isteğe bağlı; tahsilat ve ödeme okunur, alansız satırda anahtar yok (saklanan eski gün aynı)", () => {
  const d = parse(body([...golden().refunds.map((x, i) => (i === 0 ? { ...x, kind: "odeme" } : x)), { ...TAHSILAT, kind: "tahsilat" }]));
  assert.deepEqual(
    d.refunds?.map((x) => x.kind),
    ["odeme", undefined, "tahsilat"],
  );
  assert.ok(!("kind" in d.refunds![1]), "alansız satırda anahtar yazılmaz");
  // Eski gövde: satırlar bugünkü gibi (anahtarsız), saklanan jsonb aynı şemayla yeniden okunur
  const old = parse(GOLDEN);
  for (const r of old.refunds ?? []) assert.ok(!("kind" in r), JSON.stringify(r));
  assert.deepEqual(old.refunds, [
    { amount: 195, zField: "card", name: "Kredi kartı", channel: null, reason: "İade: Soğuk geldi" },
    { amount: 60, zField: "cash", name: "Nakit", channel: null, reason: "Kartla ödeyecek" },
  ]);
});

test("ayrıştırıcı: tanınmayan `kind` yalnız alanı düşürür (satır ödeme iptali kalır, gün reddedilmez), yolu günlüğe yazılır", () => {
  const warn = mock.method(console, "warn", () => {});
  try {
    const d = parse(body([...golden().refunds, { ...TAHSILAT, kind: "baska" }]));
    assert.equal(d.refunds?.length, 3);
    assert.equal(d.refunds?.[2].kind, undefined);
    assert.equal(d.refunds?.[2].amount, 500);
    const line = warn.mock.calls.map((c) => c.arguments.map(String).join(" ")).find((l) => l.includes("okunamayan alanlar yazılmadı"));
    assert.ok(line, "uyarı yazıldı");
    assert.match(line!, /refunds\.2\.kind$/);
  } finally {
    warn.mock.restore();
  }
});

test("alansız gövde (eski kasa): gün kartı, e-posta ve özet, `kind: \"odeme\"` yazılmış gövdeyle bayt bayt aynı", () => {
  const old = views(parse(GOLDEN));
  const marked = views(parse(body(golden().refunds.map((x) => ({ ...x, kind: "odeme" })))));
  assert.equal(marked.card, old.card);
  assert.equal(marked.mail.html, old.mail.html);
  assert.equal(marked.mail.text, old.mail.text);
  assert.equal(marked.mail.subject, old.mail.subject);
  assert.deepEqual(marked.notes, old.notes);
  assert.equal(JSON.stringify(marked.detail), JSON.stringify(old.detail), "ayrıntı nesnesi de aynı (tahsilat anahtarı yok)");
  assert.ok(!("collectionVoids" in old.detail));
  // Bugünkü çıktı: iki ödeme iptali, tahsilat satırı ve bölümü yok
  assert.deepEqual(old.notes, ["AsilPOS düzeltti", "2 ödeme iptali"]);
  assert.ok(rows(old.detail).includes("Ödemeler (AsilPOS) › Ödeme iptalleri: 2 · 255 ₺"));
  assert.ok(!/[Tt]ahsilat iptal/.test(old.card + old.mail.html + old.mail.text));
});

test("yalnız tahsilat iptali: ödeme iptalleri \"yok\", tahsilat kendi satırında ve tek tek (tutar, neden); özet ayrı sayar", () => {
  const v = views(parse(body([{ ...TAHSILAT, kind: "tahsilat" }])));
  const r = rows(v.detail);
  assert.ok(r.includes("Ödemeler (AsilPOS) › Ödeme iptalleri: yok"), r.join("\n"));
  assert.ok(r.includes("Ödemeler (AsilPOS) › Tahsilat iptalleri: 1 · 500 ₺"), r.join("\n"));
  assert.ok(r.includes("İptal edilen tahsilatlar (AsilPOS) › Nakit · Yanlış müşteriye yazıldı: 500 ₺"), r.join("\n"));
  assert.deepEqual(v.detail.refunds, []);
  assert.deepEqual(v.notes, ["AsilPOS düzeltti", "1 tahsilat iptali"]);
  // Kart: ödeme iptallerinin listesi yok, tahsilat bölümü var
  assert.ok(!v.card.includes("İptal edilen ödemeler"));
  assert.ok(v.card.includes("İptal edilen tahsilatlar (AsilPOS)"));
  assert.ok(plain(v.card).includes("Yanlış müşteriye yazıldı"));
  // E-posta: HTML ve düz metin ayrı satırı ve nedeni taşır
  for (const s of [v.mail.html, v.mail.text]) {
    assert.ok(plain(s).includes("Tahsilat iptalleri"), "satır");
    assert.ok(plain(s).includes("1 · 500 ₺"), "sayı ve toplam");
    assert.ok(plain(s).includes("Yanlış müşteriye yazıldı"), "neden");
  }
});

test("karışık gün: iki ödeme iptali (255) ve iki tahsilat iptali (750) ayrı sayılır; kartın ödeme listesinde yalnız ödemeler", () => {
  const d = parse(body([...golden().refunds, { ...TAHSILAT, kind: "tahsilat" }, { amount: 250, zField: "card", name: "Kredi kartı", channel: null, reason: null, kind: "tahsilat" }]));
  const v = views(d);
  const r = rows(v.detail);
  assert.ok(r.includes("Ödemeler (AsilPOS) › Ödeme iptalleri: 2 · 255 ₺"), r.join("\n"));
  assert.ok(r.includes("Ödemeler (AsilPOS) › Tahsilat iptalleri: 2 · 750 ₺"), r.join("\n"));
  assert.deepEqual(
    r.filter((x) => x.startsWith("İptal edilen tahsilatlar")),
    ["İptal edilen tahsilatlar (AsilPOS) › Nakit · Yanlış müşteriye yazıldı: 500 ₺", "İptal edilen tahsilatlar (AsilPOS) › Kredi kartı: 250 ₺"],
  );
  assert.deepEqual(
    v.detail.refunds.map((x) => [x.name, plain(x.amount)]),
    [
      ["Kredi kartı", "195 ₺"],
      ["Nakit", "60 ₺"],
    ],
  );
  assert.deepEqual(v.notes, ["AsilPOS düzeltti", "2 ödeme iptali", "2 tahsilat iptali"]);
  // Para hesabına girmez: günün özeti (kasa e-postası tekrarı) tahsilat iptaliyle değişmez
  const base = parse(GOLDEN);
  assert.equal(dayHash(d), dayHash(base));
  // E-postada sıra: önce ödeme iptalleri, sonra tahsilat iptalleri
  const text = plain(v.mail.text);
  assert.ok(text.indexOf("Ödeme iptalleri") < text.indexOf("Tahsilat iptalleri"), text);
});
