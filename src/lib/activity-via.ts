/**
 * İşlem geçmişindeki "aracı" değerinin görünüşü (saf; sunucu ve ekran ortak; docs/ASISTAN-ISLEMLER.md › İşlem geçmişi,
 * docs/ASISTAN-SES.md › İşlem geçmişi). `activity_log.via` metin sütunudur (göç yok):
 *
 * - boş: kişi ekrandan kendisi yaptı.
 * - "asistan": panel asistanının kartı; "… (asistan aracılığıyla)" (Geri al ve eski kayıtlar).
 * - "asistan:sormadan" / "asistan:bir-onay" / "asistan:iki-onay": aynı kart, kişiye kaç kez sorulduğuyla; "… (asistan
 *   aracılığıyla, iki onayla)".
 * - "asistan-sesli" / "asistan-yazili": ElevenLabs asistanının araç çağrısı kişi adına yapıldı; "Asistan (adına:
 *   <kişi>) (sesli)" ya da "(yazılı)".
 * - "asistan:izin:<izin>": asistan kalıcı izinle sabah işinde yaptı (docs/ASISTAN-ISLEMLER.md § 1.24); "Ayşe (asistan
 *   aracılığıyla) · kalıcı izin #4". Kayıt izni verenin adına düşer.
 *
 * Tanınmayan değer gösterilmez (kayıt kişinin kendi işi gibi görünür).
 */

export const ACTIVITY_VIA_VALUES = ["asistan", "asistan:sormadan", "asistan:bir-onay", "asistan:iki-onay", "asistan-sesli", "asistan-yazili"] as const;
/** Panel asistanının kartı nasıl uygulandı */
export const ONAY_BICIMI = { sormadan: "sorulmadan", "bir-onay": "bir onayla", "iki-onay": "iki onayla" } as const;
export type OnayBicimi = keyof typeof ONAY_BICIMI;
/**
 * Çok adımlı planın adımı (AS1-4, docs/ASISTAN-ISLEMLER.md § 1.17): "asistan:plan:<planın kısa kimliği>:<adım>/<adım sayısı>",
 * ör. "asistan:plan:3f2a9c1b:2/3", sonunda kaç kez sorulduğuyla ":bir-onay". Görünüşü "Ali (asistan aracılığıyla, bir onayla) ·
 * plan #3f2a9c1b · adım 2/3"
 */
export type AssistantPlanVia = `asistan:plan:${string}`;
/** Kalıcı iznin işi: "asistan:izin:<iznin kimliği>" */
export type AssistantStandingVia = `asistan:izin:${number}`;
export type ActivityVia = (typeof ACTIVITY_VIA_VALUES)[number] | AssistantPlanVia | AssistantStandingVia;

const PLAN_VIA = /^asistan:plan:([0-9a-f]{8}):([1-9])\/([1-9])(?::(sormadan|bir-onay|iki-onay))?$/;
const KART_VIA = /^asistan(?::(sormadan|bir-onay|iki-onay))?$/;
const STANDING_VIA = /^asistan:izin:([1-9][0-9]{0,9})$/;

/** Kalıcı iznin aracısı (izin satırının kimliğiyle) */
export const assistantStandingVia = (standingId: number): AssistantStandingVia => `asistan:izin:${standingId}`;

/** Planın k. adımının aracısı (k 1'den; kısa kimlik planın kimliğinin ilk 8 onaltılık hanesi) */
export function assistantPlanVia(planShortId: string, step: number, total: number, onay?: OnayBicimi): AssistantPlanVia {
  return `asistan:plan:${planShortId}:${step}/${total}${onay ? `:${onay}` : ""}`;
}

export function isActivityVia(v: unknown): v is ActivityVia {
  return typeof v === "string" && ((ACTIVITY_VIA_VALUES as readonly string[]).includes(v) || PLAN_VIA.test(v) || STANDING_VIA.test(v));
}

/** Panel asistanının onay kartından mı (tek kart, planın adımı ya da kalıcı izin; sesli asistan değil) */
export const isPanelAssistantVia = (v: unknown): boolean => typeof v === "string" && (KART_VIA.test(v) || PLAN_VIA.test(v) || STANDING_VIA.test(v));

export interface ActivityViaView {
  /** Asistanla mı yapıldı (eski "asistan" dahil) */
  assistant: true;
  /** Kişi adına asistan (sesli / yazılı): ad "Asistan (adına: <kişi>)" diye yazılır */
  onBehalf: boolean;
  /** Parantez içindeki metin: "asistan aracılığıyla", "asistan aracılığıyla, iki onayla", "sesli", "yazılı" */
  text: string;
  /** Çok adımlı planın adımıysa parantezin ardından: "plan #3f2a9c1b · adım 2/3"; kalıcı izinde "kalıcı izin #4" */
  step?: string;
}

/** Aracının görünüşü; boş ya da tanınmayan değerde null */
export function activityViaView(via: string | null | undefined): ActivityViaView | null {
  const plan = typeof via === "string" ? PLAN_VIA.exec(via) : null;
  const text = (onay: string | undefined) => `asistan aracılığıyla${onay ? `, ${ONAY_BICIMI[onay as OnayBicimi]}` : ""}`;
  if (plan) return { assistant: true, onBehalf: false, text: text(plan[4]), step: `plan #${plan[1]} · adım ${plan[2]}/${plan[3]}` };
  const kart = typeof via === "string" ? KART_VIA.exec(via) : null;
  if (kart) return { assistant: true, onBehalf: false, text: text(kart[1]) };
  const izin = typeof via === "string" ? STANDING_VIA.exec(via) : null;
  if (izin) return { assistant: true, onBehalf: false, text: text(undefined), step: `kalıcı izin #${izin[1]}` };
  switch (via) {
    case "asistan-sesli":
      return { assistant: true, onBehalf: true, text: "sesli" };
    case "asistan-yazili":
      return { assistant: true, onBehalf: true, text: "yazılı" };
    default:
      return null;
  }
}

/** Düz metin (arama, dışa aktarım): "Ayşe (asistan aracılığıyla)", "Asistan (adına: Ayşe) (sesli)" */
export function activityViaLine(via: string | null | undefined, person: string): string {
  const v = activityViaView(via);
  if (!v) return person;
  return v.onBehalf ? `Asistan (adına: ${person}) (${v.text})` : `${person} (${v.text})${v.step ? ` · ${v.step}` : ""}`;
}
