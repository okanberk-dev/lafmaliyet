import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { assistantPlanVia, assistantStandingVia, type ActivityVia, type OnayBicimi } from "@/lib/activity-via";

import { kaliciIzinBaglami } from "./kalici-izin-baglami";

/**
 * İşlem geçmişinin "aracı" (docs/ASISTAN-ISLEMLER.md › İşlem geçmişi; görünüşü src/lib/activity-via.ts). Panel
 * asistanının onay kartında Onayla'ya basılınca asıl eylem `runViaAssistant` içinde çalışır; bu bağlam açıkken
 * `activity_log`'a yazan her yer (`logActivity`, karaoke sayacı, kapalı gün, kasa raporu) `via = 'asistan'` yazar; onayda
 * kaç kez sorulduğu da eklenir ("asistan:bir-onay").
 * Eylemlerin imzası değişmez; kayıt yine oturumdaki kişinin adına düşer, İşlem geçmişi "… (asistan aracılığıyla)" diye
 * gösterir. ElevenLabs asistanının araç çağrıları (docs/ASISTAN-SES.md) `runViaAsistanSes` ile "asistan-sesli" ya da
 * "asistan-yazili" yazar: "Asistan (adına: <kişi>)".
 */
export type { ActivityVia } from "@/lib/activity-via";

const viaStore = new AsyncLocalStorage<ActivityVia>();

/**
 * `fn` içindeki bütün işlem geçmişi kayıtları "asistan aracılığıyla" yazılır. `onay`: kişiye kaç kez soruldu (Geri al'da yok).
 * Kalıcı iznin sabah işinde soru yoktur: "· kalıcı izin #…" yazılır
 */
export function runViaAssistant<T>(fn: () => Promise<T>, onay?: OnayBicimi): Promise<T> {
  const izin = kaliciIzinBaglami();
  if (izin) return viaStore.run(assistantStandingVia(izin.standingId), fn);
  return viaStore.run(onay ? `asistan:${onay}` : "asistan", fn);
}

/**
 * Çok adımlı planın adımı (AS1-4): `fn` içindeki kayıtlar "asistan aracılığıyla · plan #… · adım k/n" yazılır (src/lib/activity-via.ts)
 */
export function runViaAssistantPlan<T>(planShortId: string, step: number, total: number, fn: () => Promise<T>, onay?: OnayBicimi): Promise<T> {
  return viaStore.run(assistantPlanVia(planShortId, step, total, onay), fn);
}

/** `fn` içindeki kayıtlar ElevenLabs asistanının (sesli ya da yazılı) kişi adına yaptığı iş olarak yazılır */
export function runViaAsistanSes<T>(kanal: "sesli" | "yazili", fn: () => Promise<T>): Promise<T> {
  return viaStore.run(kanal === "sesli" ? "asistan-sesli" : "asistan-yazili", fn);
}

/** Şu anki kaydın aracı (yoksa null: kişi ekrandan kendisi yaptı) */
export function currentVia(): ActivityVia | null {
  return viaStore.getStore() ?? null;
}
