/*
 * Kişiye bağlı hatırlatıcının (maaş, avans…; src/server/data/kisiye-bagli-hatirlatici.ts) tutarı panel asistanının Bugün
 * özetinde ve bekleyen işlerinde: sahibin kararıyla kişi başı ücret modele gitmez, ekranda ve zilde değişen bir şey yoktur
 * (docs/ASISTAN-ISLEMLER.md § 2.4). Saf; tests/asistan-kisisel-ucret.test.ts
 */

import type { DayFacts, DayTask } from "../app/panel/bugun/logic";

import { num } from "./format";
import type { UpcomingItem } from "./reminders";

type Kalem = Pick<UpcomingItem, "source" | "sourceId" | "amount" | "status">;
const gizli = (i: Kalem, kisiye: ReadonlySet<number>): boolean => i.source === "reminder" && i.amount !== null && kisiye.has(i.sourceId);

/** Bugün'ün olguları, kişiye bağlı hatırlatıcılar (`kisiye`) tutarsız: satırın toplamından da çıkar, yoksa farktan bulunurdu */
export function kisiTutarsizOlgular(f: DayFacts, kisiye: ReadonlySet<number>): DayFacts {
  return f.payments?.some((i) => gizli(i, kisiye)) ? { ...f, payments: f.payments.map((i) => (gizli(i, kisiye) ? { ...i, amount: null } : i)) } : f;
}

/** Bugün'ün Ödemeler satırı toplama girmeyeni söyler. `items`: tutarı düşmemiş kalemler */
export function kisiTutarsizSatir(t: DayTask, items: readonly Kalem[] | null | undefined, kisiye: ReadonlySet<number>): DayTask {
  if (t.key !== "odeme" || !items) return t;
  // Satırın andığı kalemler: gecikme varsa bugünküyle birlikte, yoksa bugünkü, o da yoksa yaklaşan
  const varMi = (s: Kalem["status"]) => items.some((i) => i.status === s);
  const anilan: readonly Kalem["status"][] = varMi("overdue") ? ["overdue", "today"] : varMi("today") ? ["today"] : ["soon"];
  const satirdaki = items.filter((i) => anilan.includes(i.status));
  const n = satirdaki.filter((i) => gizli(i, kisiye)).length;
  if (!n) return t;
  const not = n === satirdaki.length ? (n === 1 ? "Tutarı kişiye bağlı; yalnız panelde." : "Tutarları kişiye bağlı; yalnız panelde.") : `Toplama ${num(n)} ödemenin tutarı girmedi (kişiye bağlı; panelde).`;
  return { ...t, detail: `${/[.…]$/.test(t.detail) ? t.detail : `${t.detail}.`} ${not}` };
}

/** Zilin ödeme satırının hatırlatıcısı (src/lib/bell-payments.ts kimliği: "odeme-reminder:4-2026-11-28"); değilse null */
export function zilHatirlaticisi(id: string): number | null {
  const m = /^odeme-reminder:(\d+)(?:@\d{4}-\d{2}-\d{2})?-\d{4}-\d{2}-\d{2}$/.exec(id);
  return m ? Number(m[1]) : null;
}

/** Zil satırı tutarsız: "Ayşe maaşı · tutarı panelde"; kişinin notu da düşer (tutar yazmış olabilir) */
export const kisiTutarsizZil = <T extends { title: string; body: string }>(satir: T, h: { title: string; amount: number | null; note: string | null }): T => ({
  ...satir,
  title: h.amount === null ? satir.title : `${h.title} · tutarı panelde`,
  body: h.note ? satir.body.replace(` · ${h.note}`, "") : satir.body,
});
