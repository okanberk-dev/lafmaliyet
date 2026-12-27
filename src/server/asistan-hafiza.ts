import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";

import { cleanMemoryText, HAFIZA_KEY_MAX, HAFIZA_MAX, HAFIZA_VALUE_MAX, memoryBlock, memoryKey, type MemoryItem } from "@/lib/assistant/hafiza";
import type { RememberResult } from "@/server/ai/assistant/hafiza-tool";
import { getDb, schema as s } from "@/server/db";

/*
 * Panel asistanının hafızasının kaydı (docs/ASISTAN-ISLEMLER.md § 1.21). Kurallar src/lib/assistant/hafiza.ts'te. Yalnız
 * `assistant_prefs` okunur ve yazılır; her sorgu kişinin kimliğiyle: kişi yalnız kendi kayıtlarını görür, yazar ve siler.
 * İşlem geçmişine yazılmaz (kişisel tercih, işletme kaydı değil; kişisel hatırlatıcılar gibi).
 */

export interface MemoryRow extends MemoryItem {
  id: number;
}

/** Kişinin kayıtları (anahtara göre) */
export async function listMemory(userId: number): Promise<MemoryRow[]> {
  return getDb()
    .select({ id: s.assistantPrefs.id, key: s.assistantPrefs.key, value: s.assistantPrefs.value })
    .from(s.assistantPrefs)
    .where(eq(s.assistantPrefs.userId, userId))
    .orderBy(asc(s.assistantPrefs.key))
    .limit(HAFIZA_MAX);
}

/** İsteğin hafıza bloğu (kayıt yoksa null; okunamazsa da null: soru hafızasız yanıtlanır) */
export async function memoryBlockFor(userId: number): Promise<string | null> {
  try {
    return memoryBlock(await listMemory(userId));
  } catch (e) {
    console.error("[asistan] hafıza okunamadı", e instanceof Error ? e.name : typeof e);
    return null;
  }
}

/**
 * Kaydı yazar; aynı ad (memoryKey: büyük küçük harf ve aksan ayırmaz) varsa yalnız sözü değişir, adı ilk yazıldığı gibi kalır.
 * Aynı söz duruyorsa yazılmaz, duran kayıt döner. Kişi başına en çok HAFIZA_MAX kayıt: doluysa yeni ad yazılmaz. `yeni` false ise
 * yalnız duran kayıt değişir. Okuma, sayım ve yazma kişi başına danışma kilidiyle tek işlemde: aynı anda gelen yazımlar sınırı
 * aşamaz, aynı adı iki kez açamaz
 */
export async function rememberMemory(userId: number, rawKey: string, rawValue: string, { yeni = true, now = new Date() }: { yeni?: boolean; now?: Date } = {}): Promise<RememberResult> {
  const key = cleanMemoryText(rawKey, HAFIZA_KEY_MAX);
  const value = cleanMemoryText(rawValue, HAFIZA_VALUE_MAX);
  if (!key || !value) return { ok: false, reason: "empty" };
  return getDb().transaction(async (tx): Promise<RememberResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assistant_prefs:${userId}`}))`);
    const rows = await tx.select({ id: s.assistantPrefs.id, key: s.assistantPrefs.key, value: s.assistantPrefs.value }).from(s.assistantPrefs).where(eq(s.assistantPrefs.userId, userId));
    // Sondaki nokta ayrı söz yapmaz
    const yalin = (v: string) => memoryKey(v, HAFIZA_VALUE_MAX).replace(/[\s.!;]+$/, "");
    const ayni = rows.find((r) => yalin(r.value) === yalin(value));
    if (ayni) return { ok: true, key: ayni.key, value: ayni.value, ayni: true };
    const eski = rows.find((r) => memoryKey(r.key) === memoryKey(key));
    if (eski) {
      const degisen = await tx
        .update(s.assistantPrefs)
        .set({ value, updatedAt: now })
        .where(and(eq(s.assistantPrefs.userId, userId), eq(s.assistantPrefs.id, eski.id)))
        .returning({ id: s.assistantPrefs.id });
      if (degisen.length) return { ok: true, key: eski.key, value, onceki: eski.value };
      // Satır o anda Ayarlar'dan silindi (silme kilidi beklemez): yerine yenisi eklenir
    } else if (!yeni) return { ok: false, reason: "key" };
    else if (rows.length >= HAFIZA_MAX) return { ok: false, reason: "full" };
    await tx.insert(s.assistantPrefs).values({ userId, key, value, createdAt: now, updatedAt: now });
    return { ok: true, key, value };
  });
}

/** Kişinin kendi kaydını siler; silinen satır sayısı (başkasının kaydında 0) */
export async function forgetMemory(userId: number, id: number): Promise<number> {
  const rows = await getDb()
    .delete(s.assistantPrefs)
    .where(and(eq(s.assistantPrefs.userId, userId), eq(s.assistantPrefs.id, id)))
    .returning({ id: s.assistantPrefs.id });
  return rows.length;
}

/** Kişinin bütün kayıtlarını siler; silinen satır sayısı */
export async function clearMemory(userId: number): Promise<number> {
  const rows = await getDb().delete(s.assistantPrefs).where(eq(s.assistantPrefs.userId, userId)).returning({ id: s.assistantPrefs.id });
  return rows.length;
}
