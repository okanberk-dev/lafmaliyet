"use server";

import { CONFIRM_AMOUNTS_MAX, type OpOutcome } from "@/lib/assistant/ops";
import { requireAdmin } from "@/server/auth/dal";
import { cancelOp, confirmOp, readOp, undoOp } from "@/server/assistant-ops/confirm";

/*
 * Panel asistanının onay kartı düğmeleri (docs/ASISTAN-ISLEMLER.md). Yazım YALNIZ burada olur: kullanıcı karttaki
 * Onayla'ya basınca. Asistan kendi kartını onaylayamaz: bu bir Server Action'dır (Next'in köken denetimi), sohbet ucu
 * bunu çağırmaz. Oturum burada okunur; yönetici değilse hiçbir şey yapılmaz (kurallar confirm.ts'te). Asıl eylemler
 * kendi `requireAdmin`'lerini ve refresh()'lerini çalıştırır: ekran onaydan sonra yenilenir.
 */

/**
 * Kartın Onayla'sı: planı tek kullanımlık tüketir, yeniden doğrular, asıl eylemi çağırır. `typed`: yüksek riskli kartta
 * kullanıcının Onayla'dan sonra yeniden yazdığı tutarlar (çift onay, AS1-5); sunucu saklı kartla karşılaştırır
 */
export async function confirmAssistantOp(opId: string, typed: readonly string[] = []): Promise<OpOutcome> {
  const me = await requireAdmin();
  return confirmOp({ id: me.id, name: me.name, role: "admin" as const }, opId, new Date(), Array.isArray(typed) ? typed.slice(0, CONFIRM_AMOUNTS_MAX) : []);
}

/** Kartın Vazgeç'i: bekleyen plan kapanır, hiçbir şey değişmez */
export async function cancelAssistantOp(opId: string): Promise<OpOutcome> {
  const me = await requireAdmin();
  return cancelOp({ id: me.id, name: me.name, role: "admin" as const }, opId);
}

/** Kartın durumu (salt okur): sayfa işlem sürerken yenilendiyse kart sonucu buradan okur */
export async function readAssistantOp(opId: string): Promise<OpOutcome> {
  const me = await requireAdmin();
  return readOp({ id: me.id, name: me.name, role: "admin" as const }, opId);
}

/**
 * Sonuç kartının Geri al'ı (yalnız katalogda geri alması tanımlı işlemlerde, 1 saat). `diffSeen`: kart tutmayan doğrulamanın
 * farkını gösteriyor; göstermiyorsa fark varken geri alınmaz, fark döner
 */
export async function undoAssistantOp(opId: string, diffSeen: boolean): Promise<OpOutcome> {
  const me = await requireAdmin();
  return undoOp({ id: me.id, name: me.name, role: "admin" as const }, opId, new Date(), diffSeen === true);
}
