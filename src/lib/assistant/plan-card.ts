/*
 * Çok adımlı planın kartı ve sonuç iletileri (saf; AS1-4, docs/ASISTAN-ISLEMLER.md § 1.17; tasarım
 * docs/planlar/asistan-2.md § 4.3 ve § 4.6; testi tests/asistan-plan.test.ts). Sıra ve telafi kuralı plan-steps.ts'te;
 * burada yalnız:
 *
 * - Planın tek kartı: adımların kendi kartlarının (her biri tek kartın önizlemesinin yazdığı) birleşimi. Fark ve para
 *   etkisi adım adım kalır: para etkisi her adımın kendi önizlemesinin motorla hesapladığıdır, burada toplanmaz ya da
 *   yeniden hesaplanmaz (bir adımın gideri ötekinin kasasıyla toplanmaz).
 * - Adımın kaç kayıt değiştirdiği (planın 50 kayıt sınırı) ve iki adımın aynı kayda dokunup dokunmadığı (dokunursa ikinci
 *   adımın önizlemesi birincinin yazımını görmez; onayda bayat düşerdi: plan hiç açılmaz). Paylaşılan kayıt da sayılır:
 *   aynı tedarikçinin hesabındaki sayılmamış ödemeye dayanan iki "fatura ödendi" adımı (ikincinin kartı birincinin
 *   harcayacağı parayı yeniden sayardı; bayatlık yalnız faturanın kendi durumuna bakar, yakalamazdı).
 * - Bir adımın kartının hesabına giren kaydı plandaki başka adım değiştiriyorsa (ürünün fiyatı ve reçetesindeki
 *   hammaddenin fiyatı) plan açılır, o adımın kartı uyarır: maliyet ve marj şimdiki fiyatla hesaplandı (planReads).
 * - Sonuç ve geri alma iletileri.
 */

import type { OpMoney } from "./op-contract";
import type { OpName } from "./op-specs";
import { CONFIRM_AMOUNTS_MAX, confirmAmountsOf, type OpCard, type OpEffect, type OpPlanStepCard, type OpVerify } from "./ops";
import type { PlanRun, PlanUndo } from "./plan-steps";

/** Planın kartının sunucunun yazdığı kısmı (kimlik, süre, araç ve not sonra eklenir) */
export type PlanCardBody = Omit<OpCard, "id" | "expiresAt" | "note" | "tool">;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const uniq = <T>(xs: readonly T[]) => [...new Set(xs)];

/** "1., 2. ve 4. adım" */
export function stepList(indexes: readonly number[]): string {
  const ks = [...indexes].sort((a, b) => a - b).map((i) => `${i + 1}.`);
  if (!ks.length) return "";
  return `${ks.length === 1 ? ks[0] : `${ks.slice(0, -1).join(", ")} ve ${ks[ks.length - 1]}`} adım`;
}

/** Planın kısa kimliği (kartta ve işlem geçmişinde "plan #…") */
export const planShortId = (id: string) => id.replace(/-/g, "").slice(0, 8);

/**
 * Planın tek kartı. Üstte: kaç adım, adımların başlıkları, şubeler, günler, bütün dış etkiler, planın geri alma yolu ve
 * planın uyarısı. Adımların kendi satırları, para etkisi ve uyarıları `steps`'te (kart adım adım çizer)
 */
export function planCardBody(steps: readonly OpPlanStepCard[]): PlanCardBody {
  const n = steps.length;
  const last = steps[n - 1];
  const manual = !last.undoable;
  const undo = manual
    ? `Sonuç kartındaki tek Geri al ${n === 2 ? "1. adımı" : `1–${n - 1}. adımları ters sırayla`} geri alır (1 saat, bu arada değişmediyse). ${n}. adım (${clip(last.title, 80)}) kartla geri alınmaz: ${last.undo}`
    : "Sonuç kartındaki tek Geri al bütün adımları ters sırayla geri alır (1 saat, bu arada değişmediyse).";
  const photo = steps.find((s) => typeof s.photoId === "number" && s.photoId > 0)?.photoId ?? null;
  const amounts = steps.flatMap((s, i) => confirmAmountsOf(s).map((a) => ({ label: `${i + 1}. adım: ${a.label}`, amount: a.amount }))).slice(0, CONFIRM_AMOUNTS_MAX);
  return {
    title: clip(`${n} adımlı plan: ${steps.map((s) => s.title).join("; ")}`, 300),
    subject: `${n} adım`,
    branch: clip(uniq(steps.map((s) => s.branch).filter(Boolean)).join(", "), 120),
    day: clip(uniq(steps.map((s) => s.day).filter(Boolean)).join(", "), 160),
    lines: [],
    effects: uniq(steps.flatMap((s) => s.effects)) as OpEffect[],
    undo,
    undoable: steps.some((s) => s.undoable),
    warnings: [
      "Tek Onayla adımları sırayla uygular. Bir adım yapılamazsa yapılmış adımlar ters sırayla geri alınır ve hiçbir şey değişmez; geri alma da yapılamazsa kart hangi adımların uygulanmış kaldığını yazar.",
    ],
    ...(photo ? { photoId: photo } : {}),
    steps: steps.map((s) => ({ ...s })),
    // Yüksek riskli adımların yeniden yazılacak tutarları, adımın sırasıyla (AS1-5, § 4.7); yoksa alan hiç yazılmaz
    ...(amounts.length ? { confirmAmounts: amounts } : {}),
  };
}

/** Bir adımın para etkisi satırları (kartta adımın altında; tek kartınkiyle aynı) */
export const stepMoney = (s: Pick<OpPlanStepCard, "money">): OpMoney[] => (Array.isArray(s.money) ? s.money : []);

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Adımın değiştirdiği kayıt sayısı (planın sınırı PLAN_MAX_RECORDS): toplu vardiyada değişen hücreler, tek kişinin
 * vardiyasında yazılan günler, ötekilerde bir kayıt
 */
export function stepRecords(name: OpName, args: unknown, before: unknown): number {
  const a = rec(args);
  if (name === "vardiya_hucre_yaz") return Math.max(1, arr(a.changes).length);
  if (name === "vardiya_hafta_yaz" || name === "vardiya_hafta_kopyala" || name === "vardiya_gun_bosalt") {
    const old = new Map(arr(rec(before).rows).map((r) => [String(rec(r).ref), arr(rec(r).cells)]));
    let n = 0;
    for (const r of arr(a.rows)) {
      const cells = arr(rec(r).cells);
      const was = old.get(String(rec(r).ref)) ?? [];
      n += cells.filter((c, i) => c !== (was[i] ?? "")).length;
    }
    return Math.max(1, n);
  }
  return 1;
}

/**
 * Adımın dokunduğu kayıtlar (aynı planda iki adım aynı kayda dokunamaz). Yeni kayıt açan işlemlerde (hatırlatıcı, gider,
 * kasadan çıkan, zayi, mal girişi, tedarikçi ödemesi) boş: iki ayrı yeni kayıt birbirini bozmaz. Vardiyada şubenin haftası
 * tek kayıttır (aynı haftayı iki adım yazarsa ikincinin farkı birincinin yazımını görmez)
 */
export function stepKeys(name: OpName, args: unknown): string[] {
  const a = rec(args);
  switch (name) {
    case "urun_tukendi_yap":
    case "urun_satisa_ac":
      return [`menu:${String(a.siteMenuId)}`];
    case "parasut_urun_bagla":
      return [`parasut:${String(a.productKey)}`, ...(a.updatePrice === true ? [`hammadde:${String(a.ingredientId)}`] : [])];
    case "hatirlatici_odendi":
      return [`hatirlatici:${String(a.reminderId)}`];
    case "fatura_odendi":
      return [`fatura:${String(a.invoiceId)}`];
    case "hammadde_fiyati_degistir":
      return [`hammadde:${String(a.ingredientId)}`];
    case "urun_fiyati_degistir":
      return [`urun:${String(a.productId)}`];
    case "vardiya_hucre_yaz":
    case "vardiya_hafta_yaz":
    case "vardiya_hafta_kopyala":
    case "vardiya_gun_bosalt":
      return [`vardiya:${String(a.branchId)}:${String(a.monday)}`];
    // Kişinin maaş satırı tek kayıttır: aynı kişinin ücreti ve son ayı iki adımda değişmez (ikincinin bordro farkı birincinin yazımını görmezdi)
    case "personel_bitis_ayi":
    case "personel_ucret_degistir":
      return [`personel:${String(a.id)}`];
    // Bir ürünün bekleyen önerisi tek kayıttır: ikinci öneri birincinin yerine geçerdi
    case "recete_degisikligi_oner":
      return [`recete-oneri:${String(a.productId)}`];
    // Şubenin o ayki tek kaleminin sayımı (AS1-6): ikinci adımın bayatlığı birincinin yazımını görmezdi
    case "sayim_miktari":
      return [`sayim:${String(a.branchId)}:${String(a.month)}:${String(a.ingredientId)}`];
    // Ay bazlı ayarın sürümleri tek kayıttır (AS1-6): iki adım aynı ayarı değiştirmez
    case "aylik_ayar_degistir":
      return [`ayar:${String(a.key)}`];
    default:
      return [];
  }
}

/** Planın adımı: işlem, çözülmüş bağımsız değişkenler ve önizlemenin verdiği paylaşılan kayıtlar (types.ts › Plan) */
export type PlanStepKeys = { name: OpName; args: unknown; keys?: readonly string[]; reads?: readonly string[] };

/** Adımın değiştirdiği bütün kayıtlar: args'tan çıkanlar ve önizlemenin verdikleri (tedarikçinin hesabı) */
const writesOf = (s: PlanStepKeys) => [...new Set([...stepKeys(s.name, s.args), ...(s.keys ?? [])])];

/** Aynı kayda dokunan ilk iki adım (sıra numarası 0'dan) ve kayıt; yoksa null */
export function planClash(steps: readonly PlanStepKeys[]): { at: [number, number]; key: string } | null {
  const seen = new Map<string, number>();
  for (const [i, s] of steps.entries()) {
    for (const k of writesOf(s)) {
      const j = seen.get(k);
      if (j !== undefined && j !== i) return { at: [j, i], key: k };
      seen.set(k, i);
    }
  }
  return null;
}

/** Çakışmanın modele dönen metni (plan açılmaz) */
export function clashMessage(c: { at: [number, number]; key: string }): string {
  const [a, b] = c.at.map((i) => i + 1);
  if (c.key.startsWith("cari:"))
    return `${a}. ve ${b}. adım aynı tedarikçinin hesabındaki sayılmamış ödemeden sayılacak; ${b}. adımın kartı ${a}. adımın harcayacağı parayı yeniden sayardı. Plan kartı açılmadı: önce birini tek kartla hazırla, onaylanınca ötekini; ya da kullanıcı biri ayrıca ödendi dediyse onu ayricaOdendi ile iste.`;
  return `${a}. ve ${b}. adım aynı kaydı değiştiriyor; ikisini tek adımda birleştir (aynı haftanın vardiyası tek vardiya_hafta_yaz). Plan kartı açılmadı.`;
}

/**
 * Her adım için kartının hesabına giren kaydı değiştiren öteki adımlar (sıra numarası 0'dan; yoksa boş): önce ya da sonra
 * gelmesi fark etmez, planın sonunda o kayıt kartın hesapladığı değerde olmaz
 */
export function planReads(steps: readonly PlanStepKeys[]): number[][] {
  const writes = steps.map(writesOf);
  return steps.map((s, i) => {
    const reads = new Set(s.reads ?? []);
    return reads.size ? writes.flatMap((w, j) => (j !== i && w.some((k) => reads.has(k)) ? [j] : [])) : [];
  });
}

/** Kartın hesabına giren kaydı başka adım değiştiriyor: adımın kartının en üstteki uyarısı */
export function readsWarning(name: OpName, others: readonly number[]): string {
  if (name === "recete_degisikligi_oner")
    return `Birim maliyet ve kâr farkı hammaddelerin şimdiki fiyatıyla hesaplandı; bu plandaki ${stepList(others)} önerinin reçetesindeki bir hammaddenin fiyatını değiştiriyor: plandan sonra fark buradakinden farklı olur.`;
  if (name === "urun_fiyati_degistir")
    return `Birim maliyet ve marj hammaddelerin şimdiki fiyatıyla hesaplandı; bu plandaki ${stepList(others)} bu ürünün reçetesindeki bir hammaddenin fiyatını değiştiriyor: plandan sonra maliyet ve marj buradakinden farklı olur.`;
  return `Bu adımın kartı şimdiki değerlerle hesaplandı; bu plandaki ${stepList(others)} onun hesabına giren bir kaydı değiştiriyor: plandan sonra sonuç buradakinden farklı olabilir.`;
}

// ---------------------------------------------------------------- Sonuç iletileri

/** Planın bütün adımları yapıldı */
export const planDoneMessage = (n: number) => `${n} adımın hepsi yapıldı.`;

/** Plan uygulanamadı ya da sonucu belirsiz: hangi adım, neden, neyin uygulanmış kaldığı */
export function planRunMessage(run: Exclude<PlanRun, { status: "done" }>, appliedBefore: number): string {
  const k = run.failedAt + 1;
  if (run.status === "failed") {
    const back = appliedBefore ? ` Önceki ${appliedBefore === 1 ? "adım" : "adımlar"} geri alındı; hiçbir şey değişmedi.` : " Hiçbir şey değişmedi.";
    return `${k}. adım yapılamadı: ${run.error}${/[.!?]$/.test(run.error) ? "" : "."}${back}`;
  }
  const still = run.stillApplied.length ? ` Hâlâ uygulanmış: ${stepList(run.stillApplied)}.` : "";
  return `${k}. adımda sorun çıktı: ${run.error}${/[.!?]$/.test(run.error) ? "" : "."}${still} ${k}. adım da yazmış olabilir. Sonucu ilgili ekranlarda denetleyin; kart yeniden onaylanamaz.`;
}

/** Planın Geri al'ının sonucu: geri alınanlar, kartla geri alınmayan son adım, durduğu yer */
export function planUndoMessage(r: PlanUndo, steps: readonly Pick<OpPlanStepCard, "title" | "undo">[]): string {
  const manual = r.manual.length ? ` ${stepList(r.manual)} kartla geri alınmaz: ${r.manual.map((i) => steps[i]?.undo ?? "").join(" ")}`.trimEnd() : "";
  if (r.status === "undone") return `Plan geri alındı (${r.messages.length} adım).${manual}`;
  const stopped = r.stillApplied[r.stillApplied.length - 1];
  const done = r.messages.length ? ` ${r.messages.length} adım geri alındı.` : "";
  return `${stopped + 1}. adım geri alınamadı: ${r.error}${/[.!?]$/.test(r.error) ? "" : "."}${done} Hâlâ uygulanmış: ${stepList(r.stillApplied)}.${manual}`;
}

/**
 * Adımların doğrulamaları → planınki: biri tutmadıysa tutmayanlar (farklar "2. adım: …" önekiyle), biri okunamadıysa
 * okunamadı, hepsi tuttuysa tuttu
 */
export function planVerify(steps: readonly (OpVerify | null)[]): OpVerify {
  const diffs = steps.flatMap((v, i) => (v?.state === "mismatch" ? v.diffs.map((d) => `${i + 1}. adım: ${d}`) : []));
  if (diffs.length) return { state: "mismatch", diffs };
  if (steps.some((v) => v?.state === "unread" || v?.state === "checking")) return { state: "unread" };
  return { state: "match" };
}
