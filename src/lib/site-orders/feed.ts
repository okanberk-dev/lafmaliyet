import type { Dil } from "@/lib/dil";
import { dayLabel, trClock } from "@/lib/karaoke/session";

import type { OrderStage, SiteOrder, SiteOrderLine } from "./schema";
import { siparisMetin } from "./siparis-metin";

/**
 * Bar ekranının sipariş kuralları (saf; sunucu, ekran ve testler paylaşır): sitenin listesinde ilk kez görülen yeni
 * sipariş, listenin değişip değişmediği, kartın metinleri, sıralama ve "Sitede aç" adresi. Ayrıntı: docs/SITE-SIPARIS.md.
 */

export const STAGE_LABEL: Record<OrderStage, string> = { new: siparisMetin.tr.yeni2, preparing: siparisMetin.tr.hazirlaniyor, ready: siparisMetin.tr.teslimeHazir };

/** Aşamanın adı kişinin dilinde */
export function stageLabel(stage: OrderStage, dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  return stage === "new" ? m.yeni2 : stage === "preparing" ? m.hazirlaniyor : m.teslimeHazir;
}

/** Siparişin ve çağrının yeri: site "Masa 4", "Gel-al", "Kurye" yazar; İngilizce gören kişide karşılığı, bilinmeyen ad olduğu gibi */
export function yerAdi(label: string, dil: Dil = "tr"): string {
  if (dil === "tr") return label;
  const m = siparisMetin(dil);
  const masa = /^Masa(?: (.+))?$/.exec(label);
  if (masa) return masa[1] ? `${m.masa} ${masa[1]}` : m.masa;
  return label === "Gel-al" ? m.gelAl : label === "Kurye" ? m.kurye : label;
}

/**
 * Sitenin listesinde ilk kez görülen yeni (`new`) siparişler: önceki listede kimliği olmayanlar. Önceki liste hiç
 * yoksa (ilk çekme) hiçbiri yeni sayılmaz: panel ilk kez bağlanınca o an açık olan siparişler için bildirim gitmez.
 */
export function newOrderIds(prev: readonly Pick<SiteOrder, "id">[] | null, next: readonly Pick<SiteOrder, "id" | "stage">[]): string[] {
  if (!prev) return [];
  const known = new Set(prev.map((o) => o.id));
  return next.filter((o) => o.stage === "new" && !known.has(o.id)).map((o) => o.id);
}

/** Ekranda görünen her şeyin özeti: aynıysa liste değişmemiştir (sürüm artmaz, açık sekmeler veri indirmez) */
export function ordersFingerprint(orders: readonly SiteOrder[]): string {
  return JSON.stringify(
    orders.map((o) => [
      o.id,
      o.orderNo,
      o.stage,
      o.fulfillment,
      o.label,
      o.firstName,
      o.scheduledFor,
      o.paidAt,
      o.path,
      o.note ?? "",
      o.lines.map((l) => [l.menuItemId, l.name, l.size, l.detail, l.qty, l.note ?? ""]),
    ]),
  );
}

/** "Latte · M · yulaf · +1 shot": ad ve seçenekler (sitenin yazdığı gibi) */
export function lineLabel(line: Pick<SiteOrderLine, "name" | "detail">): string {
  return `${line.name}${line.detail ? ` · ${line.detail}` : ""}`;
}

/** "2× Latte · M · yulaf · +1 shot" */
export function lineText(line: Pick<SiteOrderLine, "qty" | "name" | "detail">): string {
  return `${line.qty}× ${lineLabel(line)}`;
}

/** Bugünse "14:30 için", değilse "Yarın 09:00 için" (Türkiye saati); planlı değilse null */
export function scheduleLabel(scheduledFor: string, nowMs: number, dil: Dil = "tr"): string | null {
  const m = siparisMetin(dil);
  const at = Date.parse(scheduledFor);
  if (!scheduledFor || !Number.isFinite(at)) return null;
  const c = trClock(at);
  const day = c.date === trClock(nowMs).date ? "" : `${dayLabel(c.date, nowMs, dil)} `;
  return m.icin(`${day}${c.time}`);
}

/** Ödemeden bu yana geçen dakika (saat farkıyla eksiye düşmez) */
export function minutesSince(iso: string, nowMs: number): number {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? Math.max(0, Math.floor((nowMs - at) / 60_000)) : 0;
}

/** "az önce", "7 dk", "1 sa 5 dk" */
export function waitLabel(minutes: number, dil: Dil = "tr"): string {
  const m = siparisMetin(dil);
  if (minutes < 1) return m.azOnce;
  if (minutes < 60) return m.dk(minutes);
  const h = Math.floor(minutes / 60);
  const kalan = minutes % 60;
  return kalan ? m.saDk(h, kalan) : m.sa(h);
}

/** Vakti: planlı saat, yoksa ödeme anı (sitenin sıralamasıyla aynı) */
export function dueAt(o: Pick<SiteOrder, "scheduledFor" | "paidAt">): number {
  const s = Date.parse(o.scheduledFor);
  if (o.scheduledFor && Number.isFinite(s)) return s;
  const p = Date.parse(o.paidAt);
  return Number.isFinite(p) ? p : 0;
}

/**
 * Ekranın sırası: önce hazırlanacaklar (yeni ve hazırlanan), masa siparişi en önde, sonra vakti en yakın olan, sonra
 * sipariş numarası; en sonda tezgâhta bekleyen gel-al'lar (teslime hazır).
 */
export function sortForScreen<T extends Pick<SiteOrder, "stage" | "fulfillment" | "scheduledFor" | "paidAt" | "orderNo">>(orders: readonly T[]): T[] {
  const group = (o: T) => (o.stage === "ready" ? 1 : 0);
  const table = (o: T) => (o.fulfillment === "table" ? 0 : 1);
  return [...orders].sort((a, b) => group(a) - group(b) || table(a) - table(b) || dueAt(a) - dueAt(b) || a.orderNo - b.orderNo);
}

/**
 * Siparişin sitenin panelindeki adresi: sitenin kökü + yol. Yol güvenli değilse ya da adres sitenin kökünden çıkıyorsa
 * null (bağlantı gösterilmez).
 */
export function siteOrderUrl(siteBase: string, path: string): string | null {
  if (!path || !path.startsWith("/admin/")) return null;
  try {
    const base = new URL(siteBase);
    const url = new URL(path, base);
    return url.origin === base.origin ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Bu ekranın çalacağı siparişler: `new` aşamasında ve bu cihazın daha önce görmediği. Masa siparişi önce. İlk yüklemede
 * (`first`) son `freshMs` içinde ödenmemiş eski yeniler sessizce görülmüş sayılır: uzun süre kapalı kalıp açılan sayfa
 * bekleyen her sipariş için çalmasın (kartları zaten vurgulu). Cihazın gördüğü sipariş (`seen`) hiç yeniden çalmaz.
 */
export function ordersToRing<T extends Pick<SiteOrder, "id" | "stage" | "fulfillment" | "paidAt" | "scheduledFor" | "orderNo">>(
  orders: readonly T[],
  seen: ReadonlySet<string>,
  opts: { first: boolean; nowMs: number; freshMs?: number },
): { ring: T[]; markSeen: string[] } {
  const fresh = opts.freshMs ?? 120_000;
  const unseen = orders.filter((o) => o.stage === "new" && !seen.has(o.id));
  const ring = unseen.filter((o) => !opts.first || opts.nowMs - Date.parse(o.paidAt) <= fresh);
  return { ring: sortForScreen(ring), markSeen: unseen.map((o) => o.id) };
}

/**
 * Kartın bekleme satırı. Planlı sipariş (`scheduledFor`) ödemeden değil vaktinden sayılır: vakti gelmeden sakin
 * ("45 dk kaldı"), geçince "7 dk gecikti" (hâlâ yeniyse vurgulu). Akşam ödenen yarın sabahki gel-al, sabah bar açılınca
 * "9 sa önce ödendi" diye gecikmiş görünmüyordu artık. Planlı değilse ödemeden bu yana ("Ödendi · 12 dk önce"); yeni
 * sipariş 10 dakikayı geçince vurgulu.
 */
export function waitInfo(o: Pick<SiteOrder, "scheduledFor" | "paidAt" | "stage">, nowMs: number, dil: Dil = "tr"): { text: string; late: boolean } {
  const m = siparisMetin(dil);
  const due = Date.parse(o.scheduledFor);
  if (o.scheduledFor && Number.isFinite(due)) {
    if (due > nowMs) return { text: m.kaldi(waitLabel(Math.ceil((due - nowMs) / 60_000), dil)), late: false };
    const late = Math.floor((nowMs - due) / 60_000);
    return { text: late < 1 ? m.vaktiGeldi : m.gecikti(waitLabel(late, dil)), late: o.stage === "new" && late >= 1 };
  }
  const waited = minutesSince(o.paidAt, nowMs);
  return { text: m.odendi(waited >= 1 ? m.once(waitLabel(waited, dil)) : waitLabel(waited, dil)), late: o.stage === "new" && waited >= 10 };
}

/** Planlı siparişin hazırlanma zili vaktinden bu kadar önce çalar */
export const DUE_SOON_MS = 15 * 60_000;
/** Ekran sonradan açılırsa vakti bundan çok geçmiş planlı siparişin zili çalmaz (kartı zaten "gecikti" der) */
const DUE_RING_LATE_MS = 15 * 60_000;
/** Bu kadar yeni ödenmiş siparişin hazırlanma zili çalmaz: geliş zili (ordersToRing) az önce çaldı */
const ARRIVAL_COVERS_MS = 120_000;

/**
 * Planlı siparişin hazırlanma zili: yeni (`new`) ve planlı bir sipariş vaktine 15 dakika kala bir kez çalar (cihaz
 * başına; `rung`: bu cihazda çalmış ya da sessizce geçilmiş planlı siparişler). Ekran sonradan açılırsa da (bar sabah
 * açılınca) vakti yaklaşmış ya da en çok 15 dakika geçmiş sipariş için çalar; daha geç olanınki çalmaz. Az önce
 * ödenmiş sipariş için çalmaz (geliş zili çaldı). `nextAt`: sıradaki planlı siparişin zil anı (ekran o ana zamanlayıcı
 * kurar); yoksa null.
 */
export function dueSoonToRing<T extends Pick<SiteOrder, "id" | "stage" | "fulfillment" | "paidAt" | "scheduledFor" | "orderNo">>(
  orders: readonly T[],
  rung: ReadonlySet<string>,
  nowMs: number,
): { ring: T[]; markRung: string[]; nextAt: number | null } {
  const ring: T[] = [];
  const markRung: string[] = [];
  let nextAt: number | null = null;
  for (const o of orders) {
    const due = Date.parse(o.scheduledFor);
    if (o.stage !== "new" || !o.scheduledFor || !Number.isFinite(due) || rung.has(o.id)) continue;
    const ringAt = due - DUE_SOON_MS;
    if (nowMs < ringAt) {
      nextAt = nextAt === null ? ringAt : Math.min(nextAt, ringAt);
      continue;
    }
    markRung.push(o.id);
    if (nowMs - due <= DUE_RING_LATE_MS && nowMs - Date.parse(o.paidAt) > ARRIVAL_COVERS_MS) ring.push(o);
  }
  return { ring: sortForScreen(ring), markRung, nextAt };
}

/** Hazırlanma zilinin metni: "Planlı sipariş · Gel-al" ve "09:00 için · 2× Latte, 1× Su"; adı geçmez (kilit ekranı) */
export function dueRingMessage(orders: readonly Pick<SiteOrder, "label" | "lines" | "scheduledFor">[], nowMs: number, dil: Dil = "tr"): { title: string; body: string } {
  const m = siparisMetin(dil);
  if (!orders.length) return { title: "", body: "" };
  if (orders.length === 1) {
    const o = orders[0];
    const items = o.lines.map((l) => `${l.qty}× ${l.name}`);
    const list = items.length > 3 ? `${items.slice(0, 3).join(", ")} +${items.length - 3}` : items.join(", ");
    return { title: m.planliSiparis(yerAdi(o.label, dil)), body: [scheduleLabel(o.scheduledFor, nowMs, dil), list].filter(Boolean).join(" · ") };
  }
  return { title: m.planliSiparisinVaktiYaklasti(orders.length), body: orders.map((o) => `${yerAdi(o.label, dil)} (${scheduleLabel(o.scheduledFor, nowMs, dil) ?? ""})`).join(" · ") };
}

/** Zil ve bildirim metni: "Yeni sipariş · Masa 4" ve satırlar ("2× Latte, 1× Su"); adı geçmez (kilit ekranı) */
export function ringMessage(orders: readonly Pick<SiteOrder, "label" | "lines">[], dil: Dil = "tr"): { title: string; body: string } {
  const m = siparisMetin(dil);
  if (!orders.length) return { title: "", body: "" };
  if (orders.length === 1) {
    const o = orders[0];
    const items = o.lines.map((l) => `${l.qty}× ${l.name}`);
    return { title: m.yeniSiparis(yerAdi(o.label, dil)), body: items.length > 3 ? `${items.slice(0, 3).join(", ")} +${items.length - 3}` : items.join(", ") };
  }
  return { title: m.yeniSiparis2(orders.length), body: orders.map((o) => yerAdi(o.label, dil)).join(" · ") };
}
