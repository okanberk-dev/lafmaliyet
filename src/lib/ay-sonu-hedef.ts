import { z } from "zod";

import { ALL_BRANCHES } from "@/lib/branches";
import { tl } from "@/lib/format";

/**
 * Ay sonu tahmininin hedef kârı (docs/planlar/ay-sonu-tahmini.md §9, kullanıcı belgesi docs/AY-SONU-TAHMINI.md): saf
 * kurallar. Değer `settings` tablosunda tek anahtarda durur, kapsam → tutar (`{ "hepsi": 60000, "marina": 40000 }`);
 * genel ayar yükleyicisi (`settingsFromRows`) bu anahtarı tanımaz ve yok sayar, Ayarlar'ın kaydı ona dokunmaz. Göç yok.
 * Tutar Gelir-gider'in kârı gibi KDV hariçtir ve her ay için aynıdır; "Tümü"nün hedefi şubelerin toplamı değildir.
 */
export const PROFIT_TARGET_KEY = "aySonuHedef";

/** Bir kapsamın hedefi en çok bu kadar olabilir (yanlış yazılan sıfırları yakalar) */
export const PROFIT_TARGET_MAX = 100_000_000;

export const PROFIT_TARGET_ERROR = "Hedef kâr sıfırdan büyük bir tutar olmalı";

const amountSchema = z.number().finite().gt(0).max(PROFIT_TARGET_MAX);

/** Kayıtlı değer: bozuk ya da eksikse boş (hedef yok); tek bozuk kapsam ötekileri düşürmez */
export function parseProfitTargets(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [scope, amount] of Object.entries(value as Record<string, unknown>)) {
    const ok = amountSchema.safeParse(amount);
    if (ok.success && scope) out[scope] = ok.data;
  }
  return out;
}

/** Kapsamın hedefi: yoksa null */
export function profitTargetOf(value: unknown, scope: string): number | null {
  return parseProfitTargets(value)[scope] ?? null;
}

/** Yeni değer: tutar null ise kapsamın hedefi kalkar; öteki kapsamlar olduğu gibi kalır */
export function withProfitTarget(value: unknown, scope: string, amount: number | null): Record<string, number> {
  const next = parseProfitTargets(value);
  if (amount === null) delete next[scope];
  else next[scope] = amount;
  return next;
}

/** Kapsamın ekrandaki adı: "Tümü" ya da şubenin adı */
export function profitTargetScopeName(scope: string, branches: readonly { id: string; name: string }[]): string {
  if (scope === ALL_BRANCHES) return "Tümü";
  return branches.find((b) => b.id === scope)?.name ?? scope;
}

/** İşlem geçmişinin satırı: "Tümü: 50.000 ₺ → 60.000 ₺" (kaldırınca "→ yok") */
export function profitTargetLog(scopeName: string, before: number | null, after: number | null): string {
  const text = (v: number | null) => (v === null ? "yok" : tl(v));
  return `${scopeName}: ${text(before)} → ${text(after)}`;
}
