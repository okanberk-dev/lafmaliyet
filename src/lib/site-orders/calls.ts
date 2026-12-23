import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { zMetin } from "@/lib/dil/hata";

import { yerAdi } from "./feed";
import type { CallReason, SiteCall } from "./schema";
import { siparisMetin } from "./siparis-metin";
import { isStageSetupFailure, type StageFailure } from "./stage";

/**
 * Masa çağrıları ("Garson çağır"; laffogato.net'in sipariş listesine 6 Kas 2026'da eklenen `calls`): kartın metinleri,
 * açık çağrılar, zil kuralı, bildirim metni ve "Gördüm" düğmesinin sonucu (saf, zod'suz: ekranın paketine girer;
 * sunucu ve testler de paylaşır). Sözleşme sitenin docs/PANEL-ORDERS.md'si, panel tarafı docs/SITE-SIPARIS.md.
 *
 * KVKK: çağrıda müşteriye dair hiçbir şey yok (masa, sebep, an). "Gördüm" siteye yalnız çağrının kimliğini ve panel
 * kullanıcısının adını gönderir (`{"id","actor"}`).
 */

/** Sitenin "Gördüm" ucu (imzalı, aşama ucuyla aynı kural) */
export const CALL_ACK_PATH = "/api/panel/calls/ack";

/** Site yalnız bundan yeni açık çağrıları gönderir; panel de eski kopyadaki daha eski çağrıyı göstermez ve çalmaz */
export const CALL_OPEN_MS = 15 * 60_000;

/** Kartın sebep satırı; bilinmeyen sebep genel "Çağırıyor" */
const sebepler = (m: typeof siparisMetin.tr): Record<CallReason, string> => ({
  waiter: m.garsonCagiriyor,
  water: m.suIstiyor,
  napkin: m.peceteIstiyor,
  other: m.cagiriyor,
});
export const CALL_REASON_TEXT = sebepler(siparisMetin.tr);

export function callReasonText(reason: CallReason | string | null | undefined, dil: Dil = "tr"): string {
  const s = sebepler(siparisMetin(dil));
  return s[reason as CallReason] ?? s.other;
}

/**
 * Hâlâ açık sayılan çağrılar: son 15 dakikada açılmış (sitenin süresi dolan çağrısı pingsiz kalkar; son listenin
 * kopyası bir sonraki çekmeye kadar eski kalabilir). En eski önde: en uzun bekleyen masa önce.
 */
export function openCalls<T extends Pick<SiteCall, "createdAt">>(calls: readonly T[] | null | undefined, nowMs: number): T[] {
  return (calls ?? [])
    .filter((c) => {
      const at = Date.parse(c.createdAt);
      return Number.isFinite(at) && nowMs - at < CALL_OPEN_MS;
    })
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/** "az önce", "3 dk önce" */
export function callAgeLabel(createdAt: string, nowMs: number, dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  const at = Date.parse(createdAt);
  const min = Number.isFinite(at) ? Math.max(0, Math.floor((nowMs - at) / 60_000)) : 0;
  return min < 1 ? m.azOnce : m.dkOnce(min);
}

/** Ekranda görünen her şeyin özeti: aynıysa çağrılar değişmemiştir (sürüm artmaz) */
export function callsFingerprint(calls: readonly SiteCall[]): string {
  return JSON.stringify(calls.map((c) => [c.id, c.tableCode, c.label, c.reason, c.createdAt]));
}

/**
 * Önceki listede olmayan çağrılar (sunucunun bildirimi için). Önceki liste hiç yoksa (panelin ilk çekmesi ya da
 * çağrılardan önce yazılmış kopya) hiçbiri yeni sayılmaz.
 */
export function newCallIds(prev: readonly Pick<SiteCall, "id">[] | null, next: readonly Pick<SiteCall, "id">[]): string[] {
  if (!prev) return [];
  const known = new Set(prev.map((c) => c.id));
  return next.filter((c) => !known.has(c.id)).map((c) => c.id);
}

/**
 * Bu ekranın çalacağı çağrılar: bu cihazın görmediği her açık çağrı bir kez. İlk yüklemede (`first`) iki dakikadan
 * eski çağrılar sessizce görülmüş sayılır (kartı zaten ekranda). Süresi dolmuş çağrı çalmaz.
 */
export function callsToRing<T extends Pick<SiteCall, "id" | "createdAt">>(
  calls: readonly T[] | null | undefined,
  seen: ReadonlySet<string>,
  opts: { first: boolean; nowMs: number; freshMs?: number },
): { ring: T[]; markSeen: string[] } {
  const fresh = opts.freshMs ?? 120_000;
  const unseen = (calls ?? []).filter((c) => !seen.has(c.id));
  const ring = openCalls(unseen, opts.nowMs).filter((c) => !opts.first || opts.nowMs - Date.parse(c.createdAt) <= fresh);
  return { ring, markSeen: unseen.map((c) => c.id) };
}

/** Zil ve bildirim metni: "Masa 4 · Su istiyor"; birden çoksa "2 masa çağrısı" ve masalar */
export function callRingMessage(calls: readonly Pick<SiteCall, "label" | "reason">[], dil: Dil = "tr"): { title: string; body: string } {
  const m = siparisMetin(dil);
  if (!calls.length) return { title: "", body: "" };
  const line = (c: Pick<SiteCall, "label" | "reason">) => `${yerAdi(c.label, dil)} · ${callReasonText(c.reason, dil)}`;
  if (calls.length === 1) return { title: line(calls[0]), body: m.masaCagrisi };
  return { title: m.masaCagrisi2(calls.length), body: calls.map(line).join(", ") };
}

/** "Gördüm" başarılı: "Masa 4 · görüldü" */
export function callAckDoneMessage(label: string | null | undefined, dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  return m.goruldu(label ? yerAdi(label, dil) : m.masa);
}

/** Çağrı sitede artık açık değil (başka cihaz gördü ya da süresi doldu): ekran yenilendi */
export function callGoneMessage(label: string | null | undefined, dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  return m.cagriZatenKapanmis(label ? yerAdi(label, dil) : m.masa);
}

/** 2xx ama yanıt okunamadı: çağrı büyük olasılıkla görüldü, liste yeniden çekildi */
export const CALL_UNREADABLE_MESSAGE = zMetin(siparisMetin, (m) => m.siteninYanitiOkunamadiEkranYenilendi);

/** Personelin "Gördüm"de gördüğü kurulum hatası: anahtar adı, imza ve sitenin sürümü yalnız yöneticiye (E-64) */
export const CALL_STAFF_ERROR = siparisMetin.tr.siteSorunu(siparisMetin.tr.cagriIsaretlenmedi);

/**
 * "Gördüm" olmayınca gösterilen metin. Personel kurulum hatasında sabit metni görür; yönetici ayrıntıyı. Hata türleri
 * aşama ucuyla aynı (`StageFailure`). Aynı çağrıyı yeniden işaretlemek güvenli: site aynı yanıtı verir.
 */
export function callAckFailureMessage(failure: StageFailure, role: Role = "admin", dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  // yönetici-kapsamı: muaf yalnız metin
  if (role !== "admin" && isStageSetupFailure(failure)) return m.siteSorunu(m.cagriIsaretlenmedi);
  if (failure.kind === "off") return m.laffogatoNetBaglantisiKurulmamisKaraoke;
  if (failure.kind === "timeout") return m.site8SaniyedeYanitVermedi;
  if (failure.kind === "network") return m.siteyeUlasilamadiTekrarDeneyin;
  switch (failure.status) {
    case 400:
      return m.siteIstegiKabulEtmediPanel;
    case 401:
      return m.imzaReddedildiIkiProjedeki;
    case 404:
      // Uç varsa site JSON ve `error` döner (bulunamadı: eylem onu "zaten kapanmış" sayar); yoksa Next'in 404 sayfası
      return failure.error ? m.cagriSitedeBulunamadiEkran : m.sitedeMasaCagrisiUcu;
    case 413:
      return m.siteIstegiCokBuyukBuldu;
    case 503:
      return failure.error === "not_configured"
        ? m.sitedeKaraokeSyncSecretTanimli
        : m.siteninVeritabaniSuAnOkunamiyor;
    default:
      return m.siteYanitVermediHttpTekrar(failure.status);
  }
}
