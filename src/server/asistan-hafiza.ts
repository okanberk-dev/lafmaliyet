import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";

import { cleanMemoryText, HAFIZA_MAX, HAFIZA_VALUE_MAX, memoryBlock, memoryKey, type MemoryItem } from "@/lib/assistant/hafiza";
import { getDb, schema as s } from "@/server/db";

/*
 * Asistanın hafızasının kaydı (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21). Kurallar src/lib/assistant/hafiza.ts'te.
 * Yalnız `assistant_prefs` okunur ve yazılır; kişi yalnız kendi kayıtlarını görür, yazar ve siler.
 */

export interface MemoryRow extends MemoryItem {
  id: number;
  updatedAt: string;
}

/** Kişinin kayıtları (anahtara göre) */
export async function listMemory(userId: number): Promise<MemoryRow[]> {
  const rows = await getDb()
    .select({ id: s.assistantPrefs.id, key: s.assistantPrefs.key, value: s.assistantPrefs.value, updatedAt: s.assistantPrefs.updatedAt })
    .from(s.assistantPrefs)
    .where(eq(s.assistantPrefs.userId, userId))
    .orderBy(asc(s.assistantPrefs.key))
    .limit(HAFIZA_MAX);
  return rows.map((r) => ({ id: r.id, key: r.key, value: r.value, updatedAt: r.updatedAt.toISOString() }));
}

/** Sistem isteminin hafıza bloğu (kayıt yoksa null; okunamazsa da null: soru hafızasız yanıtlanır) */
export async function memoryBlockFor(userId: number): Promise<string | null> {
  try {
    return memoryBlock(await listMemory(userId));
  } catch (e) {
    console.error("[asistan] hafıza okunamadı", e instanceof Error ? e.name : typeof e);
    return null;
  }
}

/**
 * Kaydı yazar (aynı anahtar varsa değeri değişir). Kişi başına en çok HAFIZA_MAX kayıt: doluysa yeni anahtar yazılmaz.
 * Dönen metin modele gider (kullanıcıya ne yapıldığını söyler)
 */
export async function rememberMemory(userId: number, rawKey: string, rawValue: string, now: Date = new Date()): Promise<{ ok: true; text: string } | { ok: false; text: string }> {
  const key = memoryKey(rawKey);
  const value = cleanMemoryText(rawValue, HAFIZA_VALUE_MAX);
  if (!key || !value) return { ok: false, text: "Hatırlanacak şey boş; hiçbir şey yazılmadı." };
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`asistan-hafiza:${userId}`}))`);
    const [existing] = await tx
      .select({ id: s.assistantPrefs.id })
      .from(s.assistantPrefs)
      .where(and(eq(s.assistantPrefs.userId, userId), eq(s.assistantPrefs.key, key)))
      .limit(1);
    if (existing) {
      await tx.update(s.assistantPrefs).set({ value, updatedAt: now }).where(eq(s.assistantPrefs.id, existing.id));
      return { ok: true as const, text: `Hafızadaki “${key}” güncellendi: ${value}. Ayarlar › Asistan: izinler ve hafıza'dan silinebilir.` };
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(s.assistantPrefs).where(eq(s.assistantPrefs.userId, userId));
    if (n >= HAFIZA_MAX) return { ok: false as const, text: `Hafıza dolu (en çok ${HAFIZA_MAX} kayıt); hiçbir şey yazılmadı. Ayarlar › Asistan: izinler ve hafıza'dan eskisini silin.` };
    await tx.insert(s.assistantPrefs).values({ userId, key, value, createdAt: now, updatedAt: now });
    return { ok: true as const, text: `Hafızaya yazıldı: ${key}: ${value}. Ayarlar › Asistan: izinler ve hafıza'dan silinebilir.` };
  });
}

/** Kişinin kendi kaydını siler; silindiyse true */
export async function forgetMemory(userId: number, id: number): Promise<boolean> {
  const rows = await getDb()
    .delete(s.assistantPrefs)
    .where(and(eq(s.assistantPrefs.id, id), eq(s.assistantPrefs.userId, userId)))
    .returning({ id: s.assistantPrefs.id });
  return rows.length > 0;
}
