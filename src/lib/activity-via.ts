/**
 * İşlem geçmişindeki "aracı" değerinin görünüşü (saf; sunucu ve ekran ortak; docs/ASISTAN-ISLEMLER.md › İşlem geçmişi,
 * docs/ASISTAN-SES.md › İşlem geçmişi). `activity_log.via` metin sütunudur (göç yok):
 *
 * - boş: kişi ekrandan kendisi yaptı.
 * - "asistan": panel asistanının onay kartında Onayla'ya basıldı; "… (asistan aracılığıyla)" (eski değer, aynen).
 * - "asistan-sesli" / "asistan-yazili": ElevenLabs asistanının araç çağrısı kişi adına yapıldı; "Asistan (adına:
 *   <kişi>) (sesli)" ya da "(yazılı)".
 *
 * Tanınmayan değer gösterilmez (kayıt kişinin kendi işi gibi görünür).
 */

export const ACTIVITY_VIA_VALUES = ["asistan", "asistan-sesli", "asistan-yazili"] as const;
export type ActivityVia = (typeof ACTIVITY_VIA_VALUES)[number];

export function isActivityVia(v: unknown): v is ActivityVia {
  return typeof v === "string" && (ACTIVITY_VIA_VALUES as readonly string[]).includes(v);
}

export interface ActivityViaView {
  /** Asistanla mı yapıldı (eski "asistan" dahil) */
  assistant: true;
  /** Kişi adına asistan (sesli / yazılı): ad "Asistan (adına: <kişi>)" diye yazılır */
  onBehalf: boolean;
  /** Parantez içindeki metin: "asistan aracılığıyla", "sesli", "yazılı" */
  text: string;
}

/** Aracının görünüşü; boş ya da tanınmayan değerde null */
export function activityViaView(via: string | null | undefined): ActivityViaView | null {
  switch (via) {
    case "asistan":
      return { assistant: true, onBehalf: false, text: "asistan aracılığıyla" };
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
  return v.onBehalf ? `Asistan (adına: ${person}) (${v.text})` : `${person} (${v.text})`;
}
