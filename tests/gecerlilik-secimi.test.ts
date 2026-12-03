// Şube fiyatı formlarının "Geçerlilik" seçimi (P7-b; src/lib/prices/branch.ts › resolveEffective, nextDayStartLabel):
// Hemen kayıt anı, Yarın 05:00 sonraki iş günü başı (gece 05:00'ten önce "Bugün"), Başka an saat alanından sınırlarıyla.

import assert from "node:assert/strict";
import { test } from "node:test";

import { effectiveChoiceText, nextDayStartLabel, resolveEffective } from "../src/lib/prices/branch";

test("Yarın 05:00 etiketi: gece 01:50'de Bugün (aynı sabah), gündüz Yarın, ay ve yıl dönümü", () => {
  assert.equal(nextDayStartLabel(new Date("2026-12-03T01:50:00+03:00")), "Bugün 05:00 (3 Ara)");
  assert.equal(nextDayStartLabel(new Date("2026-12-03T05:00:00+03:00")), "Yarın 05:00 (4 Ara)");
  assert.equal(nextDayStartLabel(new Date("2026-12-03T23:59:00+03:00")), "Yarın 05:00 (4 Ara)");
  assert.equal(nextDayStartLabel(new Date("2026-12-31T12:00:00+03:00")), "Yarın 05:00 (1 Oca)");
});

test("seçimin anı: Hemen şimdi (saniyeye yuvarlı), Yarın 05:00 varsayılanla aynı, Başka an sınırlarıyla", () => {
  const now = new Date("2026-12-03T14:30:12.900+03:00");
  assert.deepEqual(resolveEffective("hemen", "", now), { ok: true, iso: "2026-12-03T11:30:12.000Z", hemen: true });
  assert.deepEqual(resolveEffective("yarin", "", now), { ok: true, iso: "2026-12-04T05:00:00+03:00", hemen: false });
  assert.deepEqual(resolveEffective("baska", "2026-12-05T10:00", now), { ok: true, iso: "2026-12-05T10:00:00+03:00", hemen: false });
  assert.equal(resolveEffective("baska", "2026-12-03T09:00", now).ok, false, "geçmiş an");
  assert.equal(resolveEffective("baska", "", now).ok, false, "boş saat alanı");
  assert.equal(resolveEffective("baska", "2027-04-01T05:00", now).ok, false, "90 günden ileri");
  // Hemen'in değeri formun sunucu doğrulamasının biçimine uyar (saat dilimli ISO)
  const h = resolveEffective("hemen", "", now);
  assert.ok(h.ok && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(h.iso), "ISO");
});

test("bildirim metni: hemen ya da ablatifli an", () => {
  assert.equal(effectiveChoiceText({ iso: "2026-12-03T11:30:12.000Z", hemen: true }), "hemen");
  assert.match(effectiveChoiceText({ iso: "2026-12-04T05:00:00+03:00", hemen: false }), /^4\sAralık 05:00'ten$/u);
});
