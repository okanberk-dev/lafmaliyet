// Asistan 2'nin sözleşme çekirdeği (docs/planlar/asistan-2.md § 4.1–4.6, AS1-1), veritabanısız: işlem sözleşmesinin tek
// kaynaklı üst bilgisi belgeyle ve uygulayıcıyla eşleşir; yeni sunucu eylemi asistan için sınıflandırılmadan eklenemez
// (katalog testi); tek Geri al çekirdeği (telafi ve ters sırayla geri alma); para etkisinin yazımı.
// Çalıştırma: npx tsx --test tests/asistan-sozlesme.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { moneyLines, OP_META, signedTL } from "../src/lib/assistant/op-contract";
import { OP_NAMES } from "../src/lib/assistant/op-specs";
import { checkPlan, PLAN_MAX_RECORDS, PLAN_MAX_STEPS, runPlan, undoPlan, type StepRunner } from "../src/lib/assistant/plan-steps";

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const DOC = read("docs/ASISTAN-ISLEMLER.md");

/** § 2'deki "var" satırları: araç → Eylem sütunu */
function docTools(): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of DOC.matchAll(/^\| `(\w+)` \(\*\*var\*\*\) \| ([\w-]+\.ts:\w+) \|/gm)) out.set(m[1], m[2]);
  return out;
}

/** "use server" dosyalarındaki dışa açık eylemler: `dosya.ts:işlev` */
function serverActions(): string[] {
  const out: string[] = [];
  for (const f of readdirSync(join(ROOT, "src/server/actions")).sort()) {
    const src = read(`src/server/actions/${f}`);
    if (!src.startsWith('"use server"')) continue;
    for (const m of src.matchAll(/^export async function (\w+)/gm)) out.push(`${f}:${m[1]}`);
  }
  return out;
}

test("sözleşme: her işlemin üst bilgisi var; belgedeki 'var' satırları ve Eylem sütunu sözleşmeyle aynı", () => {
  assert.deepEqual(Object.keys(OP_META).sort(), [...OP_NAMES].sort());
  const doc = docTools();
  assert.deepEqual([...doc.keys()].sort(), [...OP_NAMES].sort(), "docs/ASISTAN-ISLEMLER.md § 2'deki (**var**) satırları");
  const actions = new Set(serverActions());
  for (const n of OP_NAMES) {
    const meta = OP_META[n];
    assert.equal(meta.action, doc.get(n), `${n}: Eylem sütunu`);
    assert.ok(actions.has(meta.action), `${n}: ${meta.action} bir sunucu eylemi değil`);
    // Bugün yalnız yönetici (müdür sonraki dalgada; rol genişletmek bilinçli bir değişiklik olmalı)
    assert.deepEqual(meta.roles, ["admin"], n);
  }
  // Para hareketi yüksek risk (ileride çift onay); işaret ve hatırlatma düşük
  assert.equal(OP_META.tedarikci_odemesi_ekle.risk, "yuksek");
  assert.equal(OP_META.fatura_odendi.risk, "yuksek");
  assert.equal(OP_META.urun_tukendi_yap.risk, "dusuk");
});

test("sözleşme: kartla geri alma yalnız uygulayıcının geri alması olan işlemde; uygulayıcı sözleşmenin eylemini çağırır", () => {
  const apply = read("src/server/assistant-ops/apply.ts");
  const table = apply.slice(apply.indexOf("export const APPLIERS"));
  for (const n of OP_NAMES) {
    const v = new RegExp(`\\b${n}: (\\w+) as OpApplier`).exec(table)?.[1];
    assert.ok(v, `${n}: APPLIERS'ta yok`);
    const start = apply.indexOf(`const ${v}: OpApplier`);
    assert.ok(start >= 0, `${n}: ${v} tanımı`);
    const next = apply.indexOf("\nconst ", start + 1);
    const body = apply.slice(start, next === -1 ? undefined : next);
    assert.equal(/async undo\(/.test(body), OP_META[n].undo === "kart", `${n}: geri alma ${OP_META[n].undo}`);
    const fn = OP_META[n].action.split(":")[1];
    // Eylem uygulayıcıda çağrılır (yardımcı işlevden de olabilir: vardiya)
    assert.match(apply, new RegExp(`\\b${fn}\\(`), `${n}: ${fn} çağrılmıyor`);
  }
  // Önizlemenin geri alma metni sözleşmeyle uyumlu: ekrandan geri alınan işlem kartta Geri al göstermez
  const preview = read("src/server/assistant-ops/preview.ts");
  assert.equal((preview.match(/undoable: false/g) ?? []).length, OP_NAMES.filter((n) => OP_META[n].undo === "ekran").length);
});

test("katalog: yeni sunucu eylemi asistan için sınıflandırılmadan eklenemez (belgeye uygula, rehber ya da hariç)", () => {
  const base = JSON.parse(read("tests/fixtures/asistan-siniflanmamis.json")) as { eylemler: string[] };
  const known = new Set(base.eylemler);
  const all = serverActions();
  const unclassified = all.filter((a) => !new RegExp(`\\b${a.split(":")[1]}\\b`).test(DOC));
  const fresh = unclassified.filter((a) => !known.has(a));
  assert.deepEqual(fresh, [], "Yeni eylem(ler) docs/ASISTAN-ISLEMLER.md'de yok: § 2 (uygula), § 3 (rehber) ya da § 4 (hariç) altına yazın");
  // Liste yalnız kısalır: sınıflandırılan ya da kaldırılan eylem listeden de çıkar
  const now = new Set(unclassified);
  assert.deepEqual(base.eylemler.filter((a) => !now.has(a)), [], "tests/fixtures/asistan-siniflanmamis.json'dan çıkarın (artık belgede ya da eylem yok)");
});

test("kaynak: sözleşme kaydı (uygulamayı da içerir) yalnız onay tarafında; sohbet ucu ona uzanmaz", () => {
  const users: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && /assistant-ops\/contract"|from "\.\/contract"/.test(read(p))) users.push(p);
    }
  };
  walk("src");
  assert.deepEqual(users, ["src/server/assistant-ops/confirm.ts"]);
  // Sohbet ucu önizlemeyi doğrudan alır; rol sözleşmeden
  const plan = read("src/server/assistant-ops/plan.ts");
  assert.match(plan, /OP_META\[name\]\.roles/);
  assert.doesNotMatch(plan, /from "\.\/(apply|confirm|contract)"/);
});

// ---------------------------------------------------------------- Para etkisi

test("para etkisi: işaretli tutar ve bozuk kartta boş liste", () => {
  assert.equal(signedTL(1250), "+1.250,00 ₺");
  assert.equal(signedTL(-80), "−80,00 ₺");
  assert.equal(signedTL(0), "0,00 ₺");
  assert.equal(signedTL(-0.004), "0,00 ₺");
  assert.deepEqual(moneyLines(undefined), []);
  assert.deepEqual(moneyLines("x"), []);
  assert.deepEqual(moneyLines([{ label: "Kasım gideri", delta: 10 }, { label: 3, delta: 1 }, { label: "NaN", delta: Number.NaN }, null]), [{ label: "Kasım gideri", delta: 10 }]);
  // Para etkisi gösteren her işlemin önizlemesi kartına money yazar
  const preview = read("src/server/assistant-ops/preview.ts");
  assert.equal((preview.match(/^ {8}money[,:]/gm) ?? []).length, OP_NAMES.filter((n) => OP_META[n].money).length);
});

// ---------------------------------------------------------------- Tek Geri al çekirdeği

type Step = { id: string; fail?: "ok-false" | "throw"; undoFail?: boolean; noUndo?: boolean };

function runner(log: string[]): StepRunner<Step> {
  return {
    undoable: (s) => !s.noUndo,
    async apply(s) {
      if (s.fail === "throw") throw new Error(`${s.id} patladı`);
      if (s.fail === "ok-false") return { ok: false, error: `${s.id} reddedildi` };
      log.push(`+${s.id}`);
      return { ok: true, message: `${s.id} yapıldı`, undo: s.noUndo ? null : { was: s.id } };
    },
    async undo(s, data) {
      assert.deepEqual(data, { was: s.id });
      if (s.undoFail) return { ok: false, error: `${s.id} geri alınamadı` };
      log.push(`-${s.id}`);
      return { ok: true, message: `${s.id} geri alındı` };
    },
  };
}

test("çekirdek: plan biçimi (adım ve kayıt sınırı, geri alması olmayan adım yalnız sonda)", () => {
  const r = runner([]);
  assert.match(String(checkPlan([], r)), /adım yok/);
  assert.equal(checkPlan([{ id: "a" }, { id: "b", noUndo: true }], r), null);
  assert.match(String(checkPlan([{ id: "a", noUndo: true }, { id: "b" }], r)), /1\. adımın geri alması yok/);
  assert.match(String(checkPlan(Array.from({ length: PLAN_MAX_STEPS + 1 }, (_, i) => ({ id: String(i) })), r)), /en çok 8 adım/);
  assert.match(String(checkPlan([{ id: "a" }], r, PLAN_MAX_RECORDS + 1)), /en çok 50 kayıt/);
});

test("çekirdek: bütün adımlar sırayla; tek Geri al ters sırayla", async () => {
  const log: string[] = [];
  const steps: Step[] = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const run = await runPlan(steps, runner(log));
  assert.equal(run.status, "done");
  assert.deepEqual(log, ["+a", "+b", "+c"]);
  if (run.status !== "done") return;
  const back = await undoPlan(steps, run.applied, runner(log));
  assert.deepEqual(back, { status: "undone", messages: ["c geri alındı", "b geri alındı", "a geri alındı"] });
  assert.deepEqual(log, ["+a", "+b", "+c", "-c", "-b", "-a"]);
});

test("çekirdek: adım reddederse öncekiler ters sırayla geri alınır (telafi), sonrakiler hiç çalışmaz", async () => {
  const log: string[] = [];
  const run = await runPlan<Step>([{ id: "a" }, { id: "b" }, { id: "c", fail: "ok-false" }, { id: "d" }], runner(log));
  assert.deepEqual(run, { status: "failed", failedAt: 2, error: "c reddedildi", stillApplied: [] });
  assert.deepEqual(log, ["+a", "+b", "-b", "-a"]);
});

test("çekirdek: beklenmeyen hata sonucu belirsiz yapar; telafi düşerse hâlâ uygulanmış adımlar söylenir", async () => {
  const log: string[] = [];
  const thrown = await runPlan<Step>([{ id: "a" }, { id: "b", fail: "throw" }], runner(log));
  assert.deepEqual(thrown, { status: "unknown", failedAt: 1, error: "b patladı", stillApplied: [] });
  assert.deepEqual(log, ["+a", "-a"]);

  const log2: string[] = [];
  const steps: Step[] = [{ id: "a" }, { id: "b", undoFail: true }, { id: "c", fail: "ok-false" }];
  const stuck = await runPlan(steps, runner(log2));
  assert.equal(stuck.status, "unknown");
  if (stuck.status !== "unknown") return;
  assert.deepEqual(stuck.stillApplied, [0, 1]);
  assert.match(stuck.error, /c reddedildi \(geri alma da tamamlanamadı: b geri alınamadı\)/);
  // a geri alınmadı: b'ye dayanıyor olabilir
  assert.deepEqual(log2, ["+a", "+b"]);
});

test("çekirdek: Geri al ortada düşerse durur ve kalanları söyler", async () => {
  const log: string[] = [];
  const steps: Step[] = [{ id: "a" }, { id: "b", undoFail: true }, { id: "c" }];
  const run = await runPlan(steps, runner(log));
  assert.equal(run.status, "done");
  if (run.status !== "done") return;
  const back = await undoPlan(steps, run.applied, runner(log));
  assert.deepEqual(back, { status: "partial", error: "b geri alınamadı", stillApplied: [0, 1], messages: ["c geri alındı"] });
});
