// CI ve kod sağlığı (L6; KALANLAR §4.7): CI'ın "Şema ve göç tutarlılığı" adımı schema.ts ile drizzle/ günlüğünün aynı
// olduğunu denetler; asistan bilgisinin docs/ ile güncelliği tests/panel-asistani.test.ts'te (derlemeden önce düşer).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { schemaUpToDate } from "../scripts/ci-yerel";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("CI: şema ve göç tutarlılığı adımı testlerden önce, drizzle-kit generate 'No schema changes' demezse düşer", () => {
  const ci = read(".github/workflows/ci.yml");
  const job = ci.slice(ci.indexOf("name: Tip · Lint · Test · Derleme"), ci.indexOf("name: iz denetimi"));
  const step = job.slice(job.indexOf("- name: Şema ve göç tutarlılığı"), job.indexOf("- name: Testler"));
  assert.ok(step.length > 0 && job.indexOf("- name: Şema ve göç tutarlılığı") < job.indexOf("- name: Testler"), "adım testlerden önce");
  assert.match(step, /npx drizzle-kit generate --name ci-denetim/);
  assert.match(step, /grep -q "No schema changes"/);
  assert.match(step, /exit 1/);
  // Yereldeki denetimle aynı ölçüt
  assert.equal(schemaUpToDate("No schema changes, nothing to migrate 😴"), true);
  assert.equal(schemaUpToDate("[✓] Your SQL migration file ➜ drizzle/0119_x.sql"), false);
});

test("asistan bilgisi: docs/ ile güncelliği bir testte (npm test, derlemeden önce)", () => {
  assert.match(read("tests/panel-asistani.test.ts"), /assert\.deepEqual\(compileKnowledge\(docs\), KNOWLEDGE, "docs\/ değişmiş: npm run asistan:bilgi"\)/);
});
