// CI ve kod sağlığı (L6; KALANLAR §4.7): CI'ın "Şema ve göç tutarlılığı" adımı schema.ts ile drizzle/ günlüğünün aynı
// olduğunu denetler; asistan bilgisinin docs/ ile güncelliği tests/panel-asistani.test.ts'te (derlemeden önce düşer).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { schemaUpToDate } from "../scripts/ci-yerel";
import { dbTestFiles, parcaSec } from "../scripts/test-db";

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

test("CI: personel sızıntı taraması derlemeden sonra, geçici veritabanıyla; betik yalnız yerel Postgres'i siler", () => {
  const ci = read(".github/workflows/ci.yml");
  const job = ci.slice(ci.indexOf("name: Tip · Lint · Test · Derleme"), ci.indexOf("name: iz denetimi"));
  const at = job.indexOf("- name: Personel sızıntı taraması");
  assert.ok(at > job.indexOf("- name: Derleme (next build)") && job.indexOf("- name: Derleme (next build)") > 0, "adım derlemeden sonra");
  const step = job.slice(at);
  assert.match(step, /run: npx tsx scripts\/ci\/personel-sizinti-ci\.ts/);
  assert.match(step, /SIZINTI_DATABASE_URL: postgres:\/\/ci:ci@localhost:5432\/sizinti/);
  const script = read("scripts/ci/personel-sizinti-ci.ts");
  // Tarama tek kaynaktan (elle çalıştırılan betikle aynı), yerel olmayan adres reddedilir, sunucu üretim kipinde
  assert.match(script, /import \{ scanStaffLeaks \} from "\.\.\/personel-sizinti";/);
  assert.match(script, /if \(!isLocalDbUrl\(url\)\)/);
  assert.match(script, /\[nextBin, "start", "-p", String\(PORT\)\]/);
  assert.match(script, /if \(failures\.length\) \{[\s\S]*?return 1;/);
});

test("CI: veritabanı testleri dört parça; parçalar birlikte bütün dosyalar, hiçbiri iki kez, bozuk parça reddedilir", () => {
  const ci = read(".github/workflows/ci.yml");
  const job = ci.slice(ci.indexOf("\n  veritabani:"), ci.indexOf("name: iz denetimi"));
  const parcalar = [...(/parca: \[(.*)\]/.exec(job)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.match(job, /run: npm run test:db -- --parca=\$\{\{ matrix\.parca \}\}/);
  assert.match(job, /fail-fast: false/);
  const n = parcalar.length;
  assert.ok(n > 1, "birden çok parça");
  assert.deepEqual(parcalar, parcalar.map((_, i) => `${i + 1}/${n}`));
  const hepsi = dbTestFiles().map((x) => x.file);
  const kosan = parcalar.flatMap((p) => parcaSec(hepsi, p) ?? []);
  assert.equal(kosan.length, hepsi.length);
  assert.deepEqual([...kosan].sort(), [...hepsi].sort());
  for (const bozuk of ["", "0/4", "5/4", "1/0", "1-4", "a/b"]) assert.equal(parcaSec(hepsi, bozuk), null, bozuk);
});

test("asistan bilgisi: docs/ ile güncelliği bir testte (npm test, derlemeden önce)", () => {
  assert.match(read("tests/panel-asistani.test.ts"), /assert\.deepEqual\(compileKnowledge\(docs\), KNOWLEDGE, "docs\/ değişmiş: npm run asistan:bilgi"\)/);
});
