/*
 * Asistan 2'nin tek "Geri al" çekirdeği (docs/planlar/asistan-2.md § 4.3 ve § 4.6, AS1-1). Saf: adımları uygulayan ve geri
 * alan işlevler dışarıdan verilir (sunucuda sözleşmenin apply/undo'su), burada yalnız sıra ve telafi kuralı var; testi
 * tests/asistan-sozlesme.test.ts.
 *
 * - Her sunucu eylemi kendi veritabanı işlemiyle yazar; planın bütünü tek işlem değildir. Bütünlük TELAFİ ile sağlanır:
 *   adımlar sırayla uygulanır, biri düşerse uygulanmış adımlar ters sırayla geri alınır.
 * - Geri alması olmayan adım yalnız planın sonunda olabilir (ondan sonra düşen adım onu geri alamaz); `checkPlan` bunu
 *   kartı açmadan önce denetler.
 * - Adım beklenmeyen hatayla düşerse yazmış olabilir: telafi yine yapılır ama planın sonucu `unknown`'dur ve kart düşen
 *   adımı söyler.
 * - Planın tek Geri al'ı (`undoPlan`) uygulanmış adımları ters sırayla geri alır; sondaki geri alması olmayan adımı atlar
 *   ve "ekrandan geri alın" diye döndürür (`manual`); biri geri alınamazsa durur ve hâlâ uygulanmış duran adımları söyler
 *   (daha öncekileri geri almak sonrakine dayanan veriyi bozabilir).
 */

import type { Dil } from "@/lib/dil";

import { kartMetin } from "./kart-metin";

/** Bir planda en çok adım ve kayıt (toplu işin sınırı, tasarım § 4.3) */
export const PLAN_MAX_STEPS = 8;
export const PLAN_MAX_RECORDS = 50;

export type StepApply = { ok: true; message: string; undo: unknown } | { ok: false; error: string };
export type StepUndo = { ok: true; message: string } | { ok: false; error: string };

export interface StepRunner<S> {
  apply(step: S, index: number): Promise<StepApply>;
  /** Geri alması olan adımda; `undo` uygulamanın döndürdüğü veridir */
  undo?(step: S, undo: unknown, index: number): Promise<StepUndo>;
  /** Adımın geri alması var mı (sözleşmenin `undo`'su ve uygulamanın veri döndürmesi) */
  undoable(step: S): boolean;
}

export interface AppliedStep {
  index: number;
  message: string;
  undo: unknown;
}

export type PlanRun =
  | { status: "done"; applied: AppliedStep[] }
  /** Adım `ok:false` döndü (hiçbir şey yazmadı); öncekiler geri alındı */
  | { status: "failed"; failedAt: number; error: string; stillApplied: number[] }
  /** Adım beklenmeyen hatayla düştü (yazmış olabilir) ya da telafi tamamlanamadı */
  | { status: "unknown"; failedAt: number; error: string; stillApplied: number[] };

/**
 * `manual`: planın sonundaki geri alması olmayan adımlar (yalnız ekrandan geri alınır; kart bunu söyler). Öteki adımlar
 * yine geri alınır
 */
export type PlanUndo = { status: "undone"; messages: string[]; manual: number[] } | { status: "partial"; error: string; stillApplied: number[]; messages: string[]; manual: number[] };

/** Planın biçimi: adım sayısı, kayıt sınırı ve geri alması olmayan adımın yalnız sonda durması. Uygunsa null. dil-sabit-blok: model okur */
export function checkPlan<S>(steps: readonly S[], runner: Pick<StepRunner<S>, "undoable">, records = steps.length): string | null {
  if (!steps.length) return "Planda adım yok.";
  if (steps.length > PLAN_MAX_STEPS) return `Bir planda en çok ${PLAN_MAX_STEPS} adım olur; isteği bölün.`;
  if (records > PLAN_MAX_RECORDS) return `Bir planda en çok ${PLAN_MAX_RECORDS} kayıt değişir; isteği bölün.`;
  const last = steps.length - 1;
  const bad = steps.findIndex((s, i) => i < last && !runner.undoable(s));
  return bad === -1 ? null : `${bad + 1}. adımın geri alması yok; böyle bir adım yalnız planın sonunda olabilir.`;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Uygulanmış adımları ters sırayla geri alır; ilk düşende durur. Sondaki geri alması olmayan adımlar (checkPlan yalnız
 * sonda izin verir) atlanır ve `manual`'da döner; ortada geri alması olmayan adım (biçim dışı plan) geri almayı durdurur
 */
async function unwind<S>(steps: readonly S[], applied: readonly AppliedStep[], runner: StepRunner<S>, dil: Dil): Promise<PlanUndo> {
  const messages: string[] = [];
  const manual: number[] = [];
  for (let k = applied.length - 1; k >= 0; k--) {
    const a = applied[k];
    const step = steps[a.index];
    const still = applied.slice(0, k + 1).map((x) => x.index);
    if (!runner.undo || a.undo === null || a.undo === undefined) {
      if (!messages.length) {
        manual.unshift(a.index);
        continue;
      }
      return { status: "partial", error: kartMetin(dil).plan.geriAlmasiYok(a.index + 1), stillApplied: still, messages, manual };
    }
    let r: StepUndo;
    try {
      r = await runner.undo(step, a.undo, a.index);
    } catch (e) {
      return { status: "partial", error: errText(e), stillApplied: still, messages, manual };
    }
    if (!r.ok) return { status: "partial", error: r.error, stillApplied: still, messages, manual };
    messages.push(r.message);
  }
  return { status: "undone", messages, manual };
}

/** Planı sırayla uygular; adım düşerse öncekileri ters sırayla geri alır (telafi). `dil`: yalnız iletinin dili */
export async function runPlan<S>(steps: readonly S[], runner: StepRunner<S>, dil: Dil = "tr"): Promise<PlanRun> {
  const applied: AppliedStep[] = [];
  for (let i = 0; i < steps.length; i++) {
    let r: StepApply;
    let thrown = false;
    try {
      r = await runner.apply(steps[i], i);
    } catch (e) {
      thrown = true;
      r = { ok: false, error: errText(e) };
    }
    if (r.ok) {
      applied.push({ index: i, message: r.message, undo: r.undo });
      continue;
    }
    const back = await unwind(steps, applied, runner, dil);
    // Biçim dışı planda (checkPlan'dan geçmemiş) geri alması olmayan adım telafide atlanmış olabilir: o da hâlâ uygulanmış
    const stillApplied = [...(back.status === "undone" ? [] : back.stillApplied), ...back.manual].sort((a, b) => a - b);
    // Beklenmeyen hata: adımın kendisi yazmış olabilir; telafi tamamlanamadıysa da sonuç belirsiz
    if (thrown || back.status === "partial" || back.manual.length) return { status: "unknown", failedAt: i, error: back.status === "partial" ? kartMetin(dil).plan.telafiYarim(r.error, back.error) : r.error, stillApplied };
    return { status: "failed", failedAt: i, error: r.error, stillApplied };
  }
  return { status: "done", applied };
}

/** Planın tek Geri al'ı: bütün adımlar ters sırayla */
export function undoPlan<S>(steps: readonly S[], applied: readonly AppliedStep[], runner: StepRunner<S>, dil: Dil = "tr"): Promise<PlanUndo> {
  return unwind(steps, applied, runner, dil);
}
