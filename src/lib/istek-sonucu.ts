/**
 * Personelin isteğinin sonucu telefonuna (docs/ONAYLAR.md › Bildirimler › İsteğin sonucu): yönetici ya da müdür isteği
 * onaylayınca ya da reddedince isteyen kişinin bildirimi açık cihazlarına kısa bildirim. Saf: gönderim
 * src/server/staff-requests/push.ts › pushDecision. Testler: tests/onay-bildirimi.test.ts.
 *
 * - Başlık zilin "İsteklerim" satırının başlığıyla aynı kaynaktan (staffResultBell, staffWasteResult, staffKaraokeResult):
 *   "22 Ekim kasa düzeltmeniz onaylandı", "Geç kayıt reddedildi: 2× Latte M (15 Eki)".
 * - Gövde kısa, sabit bir cümle: onayda ve notsuz rette zilin notsuz gövdesi ("Rapor güncellendi", "Rapor kaydedilmedi"),
 *   notlu retde "Nedeni panelde". Yöneticinin notu, tutar ve personelin yazdığı neden yazılmaz: bildirim kilit ekranında
 *   görünür, notu yönetici serbest yazar (tutar ya da kişi adı içerebilir).
 * - Kapalı gün reddedildi ve gün personele kapandıysa gövde zildeki gibi raporun yolu (CLOSED_FOLLOW_UP_TEXT).
 * - Adres zilin satırının gittiği yer (staffResultHref, staffWasteHref, STAFF_KARAOKE_HREF); etiket `istek-<id>-sonuc`
 *   (yöneticiye giden `istek-<id>` bildiriminden ayrı; aynı isteğin sonucu telefonda tek kalır).
 * - Yalnız onay ve ret: kapanan (superseded), süresi dolan, kaldırılan (revoked) ve geri çekilen istek bildirmez.
 */

import type { Dil } from "./dil";
import { istekSonucuMetin } from "./istek-sonucu-metin";
import { closedFollowUp, closedFollowUpText, staffResultBell, staffResultHref, type CashRequestKind } from "./cash-requests";
import { STAFF_KARAOKE_HREF, staffKaraokeResult } from "./karaoke/timer-requests";
import type { RequestPush, StaffRequestKind } from "./staff-requests";
import { staffWasteHref, staffWasteResult, wasteItemText } from "./waste-requests";

/** Sonucu bildirilen durumlar */
export const DECISION_PUSH_STATUSES = ["approved", "rejected"] as const;
export type DecisionPushStatus = (typeof DECISION_PUSH_STATUSES)[number];

export const DECISION_PUSH_TEXT = {
  /** Notlu ret: not panelde (İsteklerim, zil) okunur */
  reason: istekSonucuMetin.tr.nedeniPanelde,
} as const;

const CASH_KINDS: readonly StaffRequestKind[] = ["kasa-duzeltme", "kasa-silme", "kasa-gec", "kasa-cikan", "foto-kaldir", "kapali-gun"] satisfies readonly CashRequestKind[];

/** Kararın bildirime giren bilgisi (yükten yalnız beyaz liste; not yalnız var mı diye) */
export interface DecisionFacts {
  id: number;
  kind: StaffRequestKind;
  status: string;
  /** İsteğin tutarsız başlığı (kasadan çıkan ve fotoğraf kaldırmada başlık bundan) */
  title: string;
  day: string | null;
  /** Yönetici not yazdı mı (notun kendisi bildirime girmez) */
  noted: boolean;
  /** Zayi isteğinin kalemi (ad, miktar, birim) */
  item?: { name: string; qty: number; unit: string } | null;
  /** Karaoke sayacının zamanı ("24 Eki 21:00–23:00") */
  when?: string | null;
  /** Kapalı gün: o güne isteğin şubesinde rapor girilmiş mi (rette raporun yolu) */
  reported?: boolean;
}

export const isDecisionPushStatus = (status: string): status is DecisionPushStatus => (DECISION_PUSH_STATUSES as readonly string[]).includes(status);

/**
 * Bildirimin içeriği; gönderilmeyecekse null (onay ya da ret değil, kaldırılan tür, zilin satırı da kurulamıyor: gün,
 * kalem ya da sayacın zamanı okunamadı)
 */
export function decisionPushText(r: DecisionFacts, now: Date, dil: Dil = "tr"): RequestPush | null {
  const status = r.status;
  if (!isDecisionPushStatus(status)) return null;
  const tag = `istek-${r.id}-sonuc`;
  const body = (plain: string) => (status === "rejected" && r.noted ? istekSonucuMetin(dil).nedeniPanelde : plain);
  if ((CASH_KINDS as readonly string[]).includes(r.kind)) {
    if (!r.day) return null;
    const kind = r.kind as CashRequestKind;
    const t = staffResultBell({ kind, status, day: r.day, note: null, title: r.title }, dil);
    const follow = kind === "kapali-gun" && status !== "approved" ? closedFollowUp(r.day, now, r.reported ?? false) : "staff";
    return { title: t.title, body: follow === "staff" ? body(t.body) : closedFollowUpText(follow, dil), url: staffResultHref(r.day, now, follow), tag };
  }
  if (r.kind === "zayi-gec" || r.kind === "zayi-sil") {
    if (!r.item || !r.day) return null;
    const t = staffWasteResult({ kind: r.kind, status, item: wasteItemText(r.item, dil), day: r.day, note: null }, dil);
    return { title: t.title, body: body(t.body), url: staffWasteHref(r.day, now), tag };
  }
  if (r.kind === "karaoke-sil") {
    if (!r.when) return null;
    const t = staffKaraokeResult({ status, when: r.when, note: null }, dil);
    return { title: t.title, body: body(t.body), url: STAFF_KARAOKE_HREF, tag };
  }
  return null;
}
