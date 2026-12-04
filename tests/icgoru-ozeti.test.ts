// İçgörülerin günlük yapay zekâ özeti (AI1 Katman 2; docs/ICGORULER.md › Günlük özet): saf kurallar ve bağlantılar.
// Veritabanlı akış: tests/icgoru-ozeti-db.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { Icgoru } from "../src/lib/calc/icgoruler";
import {
  clipSummary,
  INSIGHT_SUMMARY_MAX_ITEMS,
  INSIGHT_SUMMARY_SYSTEM,
  insightSummarySchema,
  parseStoredSummaries,
  summaryFor,
  summaryHash,
  summaryLines,
  summaryTask,
  triesFor,
} from "../src/lib/icgoru-ozeti";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const item = (i: number, o: Partial<Icgoru> = {}): Icgoru => ({
  id: `ciro-hafta:tuzla-${i}`,
  tur: "ciro-hafta",
  sube: null,
  baslik: `Tuzla: ciro geçen haftadan %${10 + i} düşük`,
  konu: "ciro",
  rakam: `Bu hafta ${100 + i}.000 ₺`,
  neden: "Son 7 gün ile önceki 7 gün.",
  href: "/panel/kasa?gizli=1",
  bak: "Kasa raporu",
  onem: "yuksek",
  ton: "kotu",
  siddet: 1,
  ...o,
});

test("modele giden satırlar: yalnız başlık, rakam, neden ve önem; en çok 8; bağlantı ve kimlik gitmez", () => {
  const lines = summaryLines(Array.from({ length: 12 }, (_, i) => item(i)));
  assert.equal(lines.length, INSIGHT_SUMMARY_MAX_ITEMS);
  assert.equal(lines[0], "1. [yüksek] Tuzla: ciro geçen haftadan %10 düşük — Bu hafta 100.000 ₺. Son 7 gün ile önceki 7 gün.");
  const task = summaryTask("Tuzla", lines);
  for (const leak of ["/panel/", "gizli", "ciro-hafta:", "siddet"]) assert.ok(!task.includes(leak), leak);
  assert.match(task, /^Kapsam: Tuzla\.\nNotlar:\n1\. /);
  assert.equal(summaryHash(lines), summaryHash([...lines]), "parmak izi kararlı");
  assert.notEqual(summaryHash(lines), summaryHash(lines.slice(1)));
});

test("istem: sabit, Türkçe, yalnız verilen rakamlar, JSON yanıt; şema en az 20 karakter, uzunu 600'de kesilir", () => {
  assert.match(INSIGHT_SUMMARY_SYSTEM, /3-4 cümlelik/);
  assert.match(INSIGHT_SUMMARY_SYSTEM, /yalnız verilen notlardaki rakamları kullan/);
  assert.match(INSIGHT_SUMMARY_SYSTEM, /\{"ozet": "\.\.\."\}/);
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(INSIGHT_SUMMARY_SYSTEM), "istemde tarih yok (önbellek)");
  assert.equal(insightSummarySchema.safeParse({ ozet: "kısa" }).success, false);
  // Uzun yanıt reddedilmez (her açılışta yeniden denenmesin): son tam cümlede 600'e kesilir
  assert.equal(insightSummarySchema.safeParse({ ozet: "x".repeat(601) }).success, true, "uzun yanıt kabul");
  const long = clipSummary("Tuzla'da ciro düşük. ".repeat(40));
  assert.ok(long.length <= 600 && long.endsWith("."), long);
  assert.equal(clipSummary("x".repeat(700)).length, 600, "cümle yoksa sınırda");
  assert.equal(insightSummarySchema.safeParse({ ozet: "Tuzla'da ciro geçen haftadan düşük; kasa raporlarına bakın." }).success, true);
});

test("saklanan değer: kapsam başına; bozuk kapsam düşer; yalnız bugünün kaydı geçer", () => {
  const v = { hepsi: { day: "2026-12-04", text: "Özet", hash: "a", at: "x" }, tuzla: { day: "2026-12-03", text: "Dün", hash: "b", at: "y" }, bozuk: { day: "dün", text: "" }, dizi: [] };
  assert.deepEqual(Object.keys(parseStoredSummaries(v)).sort(), ["hepsi", "tuzla"]);
  assert.equal(summaryFor(v, "hepsi", "2026-12-04")?.text, "Özet");
  assert.equal(summaryFor(v, "tuzla", "2026-12-04"), null, "dünün özeti bugün gösterilmez");
  assert.equal(summaryFor(null, "hepsi", "2026-12-04"), null);
});

test("bağlantılar: en küçük yeterli model (Haiku 5.5), kendi günlük sınırı, aylık tutar sınırı, sayfa göndikten sonra, Ayarlar anahtarı", () => {
  const claude = read("src/server/ai/claude.ts");
  assert.match(claude, /export async function extractSummary<T>[\s\S]*?feature: SUMMARY_FEATURE, photoId: null, model: AI_INVOICE_MODEL/);
  assert.match(claude, /OWN_CAP\[SUMMARY_FEATURE\] = INSIGHT_SUMMARY_DAILY_CAP;\nconst OWN_CAP_FEATURES = Object\.keys\(OWN_CAP\);/);
  assert.match(read("src/server/ai/run.ts"), /export const AI_INVOICE_MODEL = "claude-haiku-5-5";/);
  const server = read("src/server/icgoru-ozeti.ts");
  assert.match(server, /if \(\(await summaryUsdThisMonth\(\)\) >= INSIGHT_SUMMARY_MONTHLY_USD\) return "sinir";/);
  assert.match(server, /if \(!settings\.enabled \|\| !settings\.insightSummary\) return "kapali";/);
  const page = read("src/app/panel/page.tsx");
  assert.match(page, /after\(\(\) =>\s+ensureInsightSummary\(/);
  assert.match(read("src/app/panel/ayarlar/photo-card.tsx"), /<InsightSummaryToggle enabled=\{settings\.insightSummary\}/);
  // ElevenLabs bu işte yok
  assert.doesNotMatch(server + read("src/lib/icgoru-ozeti.ts").replace("ElevenLabs kullanılmaz", ""), /elevenlabs/i);
});

test("deneme sayısı: yalnız bugünün kaydı, kapsam başına", () => {
  const v = { tuzla: { day: "2026-12-04", n: 2 }, marina: { day: "2026-12-03", n: 2 } };
  assert.equal(triesFor(v, "tuzla", "2026-12-04"), 2);
  assert.equal(triesFor(v, "marina", "2026-12-04"), 0, "dünkü sayılmaz");
  assert.equal(triesFor(null, "tuzla", "2026-12-04"), 0);
});
