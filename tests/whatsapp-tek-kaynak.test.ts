// WhatsApp metni tek kaynak (TUT-1 PR-1; docs/KASA-RAPORU.md › WhatsApp metni): kayıtlı raporun metni sunucuda tek
// işlevden (src/server/cash/whatsapp.ts › cashWhatsapp); Kasa sayfası aynı saf işlevi (whatsappText) sayfanın verisiyle
// çağırır. İstemcide (Günden güne) ya da başka bir yerde metin kurulmaz: Günden güne'de "Zayi & ikram"ın eksik kalması
// gibi üçüncü bir kopya yeniden doğmasın. Bayat bilgi: asistan Tuzla'yı "eski kasada" demez.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });

test("whatsappText yalnız izinli yerlerde: saf modül, sunucunun tek işlevi, Kasa sayfası", () => {
  const allowed = new Set(["src/lib/cash-report.ts", "src/server/cash/whatsapp.ts", "src/app/panel/kasa/page.tsx"]);
  const callers = walk("src")
    .filter((f) => /\bwhatsappText\(/.test(readFileSync(f, "utf8")))
    .map((f) => f.replace(/\\/g, "/"))
    .sort();
  assert.deepEqual(
    callers.filter((f) => !allowed.has(f)),
    [],
    "WhatsApp metni başka yerde kuruluyor: src/server/cash/whatsapp.ts'teki cashWhatsapp'ı kullanın",
  );
});

test("Günden güne'nin WhatsApp düğmesi sunucudaki metni kullanır", () => {
  const src = readFileSync("src/app/panel/kasa/cash-history.tsx", "utf8");
  assert.match(src, /cashReportWhatsapp\(/);
  assert.doesNotMatch(src, /whatsappText|whatsappLink/);
  const action = readFileSync("src/server/actions/cash-report.ts", "utf8");
  assert.equal((action.match(/cashWhatsapp\(/g) ?? []).length, 2, "kayıt yanıtı ve kayıtlı raporun metni aynı işlevden");
});

test("asistan Tuzla'nın kasasını eski kasa saymaz", () => {
  const prompt = readFileSync("src/server/ai/assistant/prompt.ts", "utf8");
  assert.doesNotMatch(prompt, /Tuzla eski kasada|eski kasadaki \(Tuzla\)|eski kasada kalan şubenin \(Tuzla\)|\(Marina'da\)\. Ürün/);
  assert.match(prompt, /Tuzla 29 Kasım 2026/);
});
