// Asistan 2'nin sözleşme çekirdeği (docs/planlar/asistan-2.md § 4.1–4.6, AS1-1), veritabanısız: işlem sözleşmesinin tek
// kaynaklı üst bilgisi belgeyle ve uygulayıcıyla eşleşir; yeni sunucu eylemi asistan için sınıflandırılmadan eklenemez
// (katalog testi); tek Geri al çekirdeği (telafi ve ters sırayla geri alma); para etkisinin yazımı.
// Çalıştırma: npx tsx --test tests/asistan-sozlesme.test.ts

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { moneyLines, OP_META, signedTL } from "../src/lib/assistant/op-contract";
import { OP_NAMES, type OpName } from "../src/lib/assistant/op-specs";
import { checkPlan, PLAN_MAX_RECORDS, PLAN_MAX_STEPS, runPlan, undoPlan, type StepRunner } from "../src/lib/assistant/plan-steps";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const ROOT = join(__dirname, "..");
const read = turkceKaynak;
const DOC = read("docs/ASISTAN-ISLEMLER.md");

/** § 2'deki "var" satırları: araç → Eylem sütunu */
function docTools(): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of DOC.matchAll(/^\| `(\w+)` \(\*\*var\*\*\) \| ([\w-]+\.ts:\w+) \|/gm)) out.set(m[1], m[2]);
  return out;
}

/** Dosyanın ilk deyimi "use server" mı (baştaki yorumlar ve boşluk atlanır; düz döngü, geri izlemeli düzenli ifade yok) */
function isServerFile(src: string): boolean {
  let i = 0;
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (src.startsWith("//", i)) {
      const nl = src.indexOf("\n", i);
      if (nl < 0) return false;
      i = nl + 1;
    } else if (src.startsWith("/*", i)) {
      const close = src.indexOf("*/", i + 2);
      if (close < 0) return false;
      i = close + 2;
    } else break;
  }
  return src.startsWith('"use server"', i) || src.startsWith("'use server'", i);
}

/**
 * Bütün `src`'teki "use server" dosyalarının dışa açık eylemleri: src/server/actions altındakiler `dosya.ts:işlev`,
 * başka yerdekiler (sayfanın yanındaki actions.ts) `src/...:işlev`. Ad Türkçe harfli de olabilir
 */
function serverActions(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) {
        const src = read(p);
        if (!isServerFile(src)) continue;
        const label = dir === "src/server/actions" ? e.name : p;
        for (const m of src.matchAll(/^export\s+(?:async\s+)?function\s+([\p{L}\p{N}_$]+)/gmu)) out.push(`${label}:${m[1]}`);
        for (const m of src.matchAll(/^export\s+const\s+([\p{L}\p{N}_$]+)\s*=\s*async\b/gmu)) out.push(`${label}:${m[1]}`);
      }
    }
  };
  walk("src");
  return out;
}


/** Önizlemelerin kaynağı: preview.ts ve ailesinin kendi dosyası (nakit planı, ay kaydı, gider; stok ve tutarlılık; günlük işler; şube görünümü ve site satışları) */
const onizleme = () => ["preview.ts", "gider-onizleme.ts", "stok-onizleme.ts", "gunluk-onizleme.ts", "gorunum-onizleme.ts"].map((f) => read(`src/server/assistant-ops/${f}`)).join("\n");

/** Müdüre açık işlemler (AS1-6, docs/ASISTAN-ISLEMLER.md § 1.19): tek tek seçildi; liste değişirse bu test de değişmeli */
const MANAGER_OPS: readonly OpName[] = [
  "zayi_ikram_ekle",
  "vardiya_hucre_yaz",
  "vardiya_hafta_yaz",
  "vardiya_hafta_kopyala",
  "vardiya_gun_bosalt",
  "sayim_miktari",
  // T25, § 2.8
  "kontrol_maddesi_yanitla",
  "karaoke_sayaci_baslat",
  "karaoke_uzat",
  "karaoke_bitir",
  "hatirlaticim_kaydet",
  "hatirlaticim_tamamla",
  "hatirlaticim_ertele",
];

test("katalog: tarama 'use server' dosyasını yorumlu başta, sayfanın yanında ve Türkçe adla da bulur", () => {
  assert.equal(isServerFile('// not\n/* blok */\n"use server";\nexport async function a() {}'), true);
  assert.equal(isServerFile("'use server';"), true);
  assert.equal(isServerFile('import x from "y";\n"use server";'), false);
  const all = serverActions();
  assert.ok(all.includes("src/app/panel/sayim/actions.ts:addCountItem"), "sayfanın yanındaki eylem");
  assert.ok(all.includes("menu-status.ts:setSoldOut"));
  assert.ok(all.length > 300, String(all.length));
});

test("sözleşme: her işlemin üst bilgisi var; belgedeki 'var' satırları ve Eylem sütunu sözleşmeyle aynı", () => {
  assert.deepEqual(Object.keys(OP_META).sort(), [...OP_NAMES].sort());
  const doc = docTools();
  assert.deepEqual([...doc.keys()].sort(), [...OP_NAMES].sort(), "docs/ASISTAN-ISLEMLER.md § 2'deki (**var**) satırları");
  const actions = new Set(serverActions());
  for (const n of OP_NAMES) {
    const meta = OP_META[n];
    assert.equal(meta.action, doc.get(n), `${n}: Eylem sütunu`);
    assert.ok(actions.has(meta.action), `${n}: ${meta.action} bir sunucu eylemi değil`);
    // Yönetici her işlemde; müdür yalnız tek tek seçilmiş işlemlerde (AS1-6; rol genişletmek bilinçli bir değişiklik olmalı)
    assert.deepEqual(meta.roles, MANAGER_OPS.includes(n) ? ["admin", "manager"] : ["admin"], n);
  }
  // Müdürün işlemleri şubeye özgü, tutar yazmayan ve rolünün ekranda yaptığı işler (vardiya.yaz, kayit.yaz)
  for (const n of MANAGER_OPS) {
    assert.equal(OP_META[n].scope, "sube", n);
    assert.notEqual(OP_META[n].risk, "yuksek", n);
    assert.ok(!OP_META[n].money || OP_META[n].moneyPersonal, `${n}: müdürün kartında tutar yalnız kişiye bağlı (ve müdürde hiç hesaplanmaz)`);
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
  const preview = onizleme();
  assert.equal((preview.match(/undoable: false/g) ?? []).length, OP_NAMES.filter((n) => OP_META[n].undo === "ekran").length);
});

test("sözleşme: her işlemin doğrulaması var (AS1-3); doğrulama yalnız okur, yazım bittikten sonra çalışır", () => {
  const src = read("src/server/assistant-ops/verify.ts");
  const table = src.slice(src.indexOf("export const VERIFIERS"));
  const used = new Map([...table.matchAll(/^ {2}(\w+): (\w+),$/gm)].map((m) => [m[1], m[2]]));
  assert.deepEqual([...used.keys()].sort(), [...OP_NAMES].sort(), "doğrulaması olmayan işlem (src/server/assistant-ops/verify.ts › VERIFIERS)");
  for (const [n, v] of used) {
    const start = src.indexOf(`const ${v}: OpVerifier`);
    assert.ok(start >= 0, `${n}: ${v} tanımı`);
    const next = src.indexOf("\n};", start);
    const body = src.slice(start, next);
    // Gerçekten yeniden okur: kayıttan okumayan (hep "tuttu" diyen) doğrulama sözleşmeyi doldurmaz
    assert.match(body, /await /, `${n}: ${v} hiçbir şey okumuyor`);
    assert.match(body, /\b(diff|same|text|day|cellDiffs|missing)\(/, `${n}: ${v} hiçbir şey karşılaştırmıyor`);
  }
  // Sözleşmenin zorunlu alanı (tip de zorlar); yalnız onay yolundan çağrılır
  const contract = read("src/server/assistant-ops/contract.ts");
  assert.match(contract, /^ {2}verify: OpVerifier<A, B>;$/m);
  assert.match(contract, /verify: VERIFIERS\[name\]/);
  // Salt okur: eylem, uygulama ve yazım yok
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const bad of [/@\/server\/actions/, /from "\.\/(apply|confirm|contract|store)"/, /\.(insert|update|delete|transaction|execute)\(/]) assert.doesNotMatch(code, bad);
  // Önce "yapıldı" yazılır, sonra okunur: okunamayan doğrulama yazımı düşmüş göstermez
  const confirm = read("src/server/assistant-ops/confirm.ts");
  // Doğrulama "okunamadı, sürüyor" ile başlar: yarıda kesilirse düz "yapıldı" görünmez
  const done = confirm.indexOf('await finishPlan(id, "done", { message: r.message, verify: { state: "unread", running: true } }, undo);');
  assert.ok(done > 0 && confirm.indexOf("await verifyDone(row, parts, r, undo !== null)", done) > done);
  const body = confirm.slice(confirm.indexOf("async function verifyDone"), confirm.indexOf("/** Plan zaten işlenmiş"));
  assert.doesNotMatch(body, /finishPlan|throw /);
});

test("katalog: yeni sunucu eylemi asistan için sınıflandırılmadan eklenemez (belgeye uygula, rehber ya da hariç)", () => {
  const base = JSON.parse(read("tests/fixtures/asistan-siniflanmamis.json")) as { eylemler: string[] };
  const known = new Set(base.eylemler);
  const all = serverActions();
  // Adın belgede geçmesi (harf sınırı Türkçe harfleri de sayar)
  const unclassified = all.filter((a) => !new RegExp(`(?<![\\p{L}\\p{N}_$])${a.slice(a.lastIndexOf(":") + 1)}(?![\\p{L}\\p{N}_$])`, "u").test(DOC));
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
  // Sohbet ucu önizlemeyi doğrudan alır; rol sözleşmeden (opAllowed: OP_META[name].roles; AS1-6)
  const plan = read("src/server/assistant-ops/plan.ts");
  assert.match(plan, /opAllowed\(name, me\.role\)/);
  assert.match(plan, /opAllowed\(a\.islem, me\.role\)/);
  assert.match(read("src/lib/assistant/op-contract.ts"), /export const opAllowed = \(name: OpName, role: string\): boolean => \(OP_META\[name\]\.roles as readonly string\[\]\)\.includes\(role\);/);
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
  const preview = onizleme();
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
  assert.deepEqual(back, { status: "undone", messages: ["c geri alındı", "b geri alındı", "a geri alındı"], manual: [] });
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
  assert.deepEqual(back, { status: "partial", error: "b geri alınamadı", stillApplied: [0, 1], messages: ["c geri alındı"], manual: [] });
});

test("çekirdek: sondaki geri alması olmayan adım atlanır ('ekrandan'), öncekiler yine geri alınır", async () => {
  const log: string[] = [];
  const steps: Step[] = [{ id: "a" }, { id: "b" }, { id: "c", noUndo: true }];
  assert.equal(checkPlan(steps, runner([])), null);
  const run = await runPlan(steps, runner(log));
  assert.equal(run.status, "done");
  if (run.status !== "done") return;
  const back = await undoPlan(steps, run.applied, runner(log));
  assert.deepEqual(back, { status: "undone", messages: ["b geri alındı", "a geri alındı"], manual: [2] });
  assert.deepEqual(log, ["+a", "+b", "+c", "-b", "-a"]);
  // Biçim dışı plan (ortada geri alması olmayan adım): telafi onu atlar, sonuç belirsiz ve adım hâlâ uygulanmış
  const log2: string[] = [];
  const bad = await runPlan<Step>([{ id: "a" }, { id: "x", noUndo: true }, { id: "z", fail: "ok-false" }], runner(log2));
  assert.deepEqual(bad, { status: "unknown", failedAt: 2, error: "z reddedildi", stillApplied: [1] });
});
