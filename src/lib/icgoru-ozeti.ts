import { createHash } from "node:crypto";

import { z } from "zod";

import type { Icgoru } from "@/lib/calc/icgoruler";

/**
 * İçgörülerin günlük yapay zekâ özeti (AI1 Katman 2; docs/ICGORULER.md › Günlük özet): saf kurallar. Özet yalnız kurallı
 * içgörülerin metninden (başlık, rakam, neden, önem) yazılır; kişi adı, maaş, ham kasa satırı ya da başka veri modele
 * gitmez. Gün ve kapsam başına bir kez yazılır ve saklanır; içgörüler gün içinde değişse de yeniden yazılmaz (maliyet
 * tahmin edilebilir kalsın). Model en küçük yeterli olan (Claude Haiku 5.5; src/server/ai/run.ts › AI_INVOICE_MODEL),
 * aylık tutar sınırı `INSIGHT_SUMMARY_MONTHLY_USD`. ElevenLabs kullanılmaz.
 */

/** Saklandığı integration_state anahtarı: kapsam → son özet */
export const INSIGHT_SUMMARY_KEY = "icgoru.ozet";

/** Aylık en çok harcama (ABD doları); dolunca o ay özet yazılmaz, kurallı içgörüler sürer. Haiku 5.5'te çağrı başı ≈ 0,001 $ */
export const INSIGHT_SUMMARY_MONTHLY_USD = 1;

/** Günde kapsam başına bir çağrı; "Tümü", Tuzla, Marina ve hatalı denemeler için pay */
export const INSIGHT_SUMMARY_DAILY_CAP = 8;

/** Modele en çok bu kadar içgörü gider (önem sırasıyla) */
export const INSIGHT_SUMMARY_MAX_ITEMS = 8;

/** Özetin üst sınırı (karakter) */
export const INSIGHT_SUMMARY_MAX_CHARS = 600;

/** Kapsam başına günde en çok bu kadar deneme: bozuk yanıt her açılışta yeniden denenmez, öbür kapsamların payını yemez */
export const INSIGHT_SUMMARY_SCOPE_TRIES = 2;

/** Denemelerin sayıldığı integration_state anahtarı: kapsam → { gün, sayı } */
export const INSIGHT_SUMMARY_TRIES_KEY = "icgoru.ozet.deneme";

/** Uzun özet reddedilmez, son tam cümlede kesilir (cümle yoksa sınırda) */
export function clipSummary(text: string, max = INSIGHT_SUMMARY_MAX_CHARS): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end >= 20 ? cut.slice(0, end + 1) : cut.trimEnd();
}

/** Modelin yanıt şeması (yapılandırılmış çıktıya gider: dönüşüm yok); uzun metin kaydedilirken `clipSummary` ile kesilir */
export const insightSummarySchema = z.object({
  ozet: z.string().trim().min(20).max(4000),
});

/** Kapsamın bugünkü deneme sayısı (kayıt başka günse 0) */
export function triesFor(value: unknown, scope: string, day: string): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  const x = (value as Record<string, { day?: unknown; n?: unknown } | null>)[scope];
  return x && x.day === day && typeof x.n === "number" && x.n > 0 ? x.n : 0;
}

/** Saklanan kayıt */
export interface StoredSummary {
  /** İş günü (YYYY-MM-DD) */
  day: string;
  text: string;
  /** Girdinin parmak izi (aynı gün aynı içgörülerle yazıldı mı; bilgi) */
  hash: string;
  at: string;
}

/** Kayıtlı değer: kapsam → özet; bozuk kapsam düşer */
export function parseStoredSummaries(value: unknown): Record<string, StoredSummary> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, StoredSummary> = {};
  for (const [scope, v] of Object.entries(value as Record<string, unknown>)) {
    const x = v as Partial<StoredSummary> | null;
    if (!x || typeof x !== "object") continue;
    if (typeof x.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.day) || typeof x.text !== "string" || !x.text.trim()) continue;
    out[scope] = { day: x.day, text: x.text.slice(0, INSIGHT_SUMMARY_MAX_CHARS), hash: typeof x.hash === "string" ? x.hash : "", at: typeof x.at === "string" ? x.at : "" };
  }
  return out;
}

/** Bugünün özeti (kapsamın kaydı bugünse); yoksa null */
export function summaryFor(value: unknown, scope: string, day: string): StoredSummary | null {
  const s = parseStoredSummaries(value)[scope];
  return s && s.day === day ? s : null;
}

const ONEM_ADI: Record<Icgoru["onem"], string> = { yuksek: "yüksek", orta: "orta", dusuk: "düşük" };

/** Modele giden satırlar: yalnız başlık, rakam, neden ve önem (bağlantı, kimlik ve şiddet gitmez) */
export function summaryLines(items: readonly Pick<Icgoru, "baslik" | "rakam" | "neden" | "onem">[]): string[] {
  return items.slice(0, INSIGHT_SUMMARY_MAX_ITEMS).map((x, i) => `${i + 1}. [${ONEM_ADI[x.onem]}] ${x.baslik} — ${x.rakam}. ${x.neden}`);
}

/** Girdinin parmak izi */
export function summaryHash(lines: readonly string[]): string {
  return createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);
}

/** Sistem istemi: sabit (önbelleğe uygun), Türkçe, kısa */
export const INSIGHT_SUMMARY_SYSTEM = [
  "Bir kafe işletmesinin yönetim panelinde sabah özeti yazıyorsun. Sana kurallarla hesaplanmış kısa notlar verilecek.",
  "Görev: işletme sahibine 3-4 cümlelik, sade Türkçe bir sabah özeti yaz. Önce en önemli konu, sonra ne yapılması gerektiği.",
  "Kurallar: yalnız verilen notlardaki rakamları kullan, yeni rakam ya da tahmin üretme; notlarda olmayan bir şeyi iddia etme;",
  "teknik terim, İngilizce sözcük, madde imi ve başlık kullanma; şube adlarını notlardaki gibi yaz.",
  `Yanıtı yalnız JSON olarak ver: {"ozet": "..."} (en çok ${INSIGHT_SUMMARY_MAX_CHARS} karakter).`,
].join(" ");

/** Görev metni: kapsam ve notlar */
export function summaryTask(scopeName: string, lines: readonly string[]): string {
  return `Kapsam: ${scopeName}.\nNotlar:\n${lines.join("\n")}`;
}
