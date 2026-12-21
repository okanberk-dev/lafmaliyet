/*
 * Asistanın kalıcı izni (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21; tasarım docs/planlar/asistan-2.md § 4.9). Saf:
 * sunucu (src/server/kalici-izin.ts koşucu, src/server/actions/asistan-izinleri.ts Ayarlar'ın eylemleri), Ayarlar kartı ve
 * testler (tests/asistan-kalici-izin.test.ts) aynı kuralı buradan okur.
 *
 * Kalıcı izin varsayılan olarak HİÇ yoktur: yalnız yöneticinin Ayarlar'da açıkça verdiği izin çalışır. Bir izin tek bir
 * işlem sözleşmesine (op-specs.ts) ve onun bir GİRDİ KALIBINA bağlıdır; serbest girdi yoktur, kalıp çalışma günü
 * sözleşmenin girdisine çevrilir (`standingInput`). Kalıcı izne açık sözleşmeler burada elle sayılır
 * (STANDING_TEMPLATES): düşük ya da orta riskli, kartla geri alınan, yöneticinin açabildiği ve girdisi tarihten kalıba
 * dökülebilen işler. Yüksek riskli sözleşmeye (para hareketi, ücret yazımı) izin verilmez; stok defterine yazan işler
 * (sayım, mal girişi) de kalıcı izne kapalıdır.
 *
 * Sınırlar: en çok 90 gün geçerlilik, değişecek kayıt sayısı (en çok `maxRecords`, en büyüğü planınki: 50) ve para
 * etkisinin mutlak toplamı (en çok `maxMoney`, şubenin para biriminde). Sabah işi izni önce kuru çalıştırır (önizleme,
 * kart); sınırı aşan çalıştırma yazmaz, yalnız onay bekleyen kart bırakır.
 */

import { z } from "zod";

import { kurus } from "@/lib/money";
import { addDays } from "@/lib/reminders";

import { OP_META, type OpMoney } from "./op-contract";
import { isOpName, type OpName } from "./op-specs";
import type { OpCardState } from "./ops";
import { PLAN_MAX_RECORDS } from "./plan-steps";
import type { ChatMessage } from "./protocol";

/** İznin en uzun geçerliliği (gün) */
export const STANDING_MAX_DAYS = 90;
/** Ayarlar'daki geçerlilik seçenekleri (gün) */
export const STANDING_DAY_CHOICES = [7, 30, 60, 90] as const;
/** Bir yöneticinin aynı anda en çok bu kadar açık izni */
export const STANDING_MAX_ACTIVE = 10;
/** Kalıcı iznin bıraktığı ya da uyguladığı kartın süresi ve Geri al'ı: sabah açılan kart gün içinde görülür (24 saat) */
export const STANDING_CARD_MS = 24 * 60 * 60_000;
/** Kayıt sınırının üstü (çok adımlı planınkiyle aynı) */
export const STANDING_MAX_RECORDS = PLAN_MAX_RECORDS;
/** Para sınırının üstü (akıl sınırı; şubenin para biriminde) */
export const STANDING_MAX_MONEY = 1_000_000_000;

const DAY_MS = 86_400_000;

/** Haftanın günleri, 1 pazartesi … 7 pazar */
export const WEEKDAY_NAMES = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"] as const;
export const WEEKDAY_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

/** Günün haftadaki sırası (1 pazartesi … 7 pazar); YYYY-MM-DD, saat diliminden bağımsız */
export function isoWeekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}

// ---------------------------------------------------------------- Kalıplar

const zUrun = z.string().trim().min(2, "Ürünün adı en az 2 harf").max(80, "Ürünün adı en çok 80 harf");

interface TemplateSpec<T> {
  /** Ayarlar'daki adı */
  label: string;
  /** Şubeye bağlı iş: izin bir şube için verilir (menü işinde şube yok) */
  branch: boolean;
  schema: z.ZodType<T>;
  /** İznin bir cümlelik okunuşu ("Bu haftanın boş vardiya hücreleri geçen haftadan doldurulur …") */
  describe(t: T): string;
  /** Çalışma günü (YYYY-MM-DD, iş günü) sözleşmenin girdisi; şube kapsamdan gelir, girdide yok */
  input(t: T, day: string): Record<string, unknown>;
}

const spec = <T>(s: TemplateSpec<T>): TemplateSpec<T> => s;

/**
 * Kalıcı izne açık sözleşmeler ve kalıpları. Yeni sözleşme eklemek bilerek yapılan bir karardır: sözleşmesi düşük ya da orta
 * riskli ve kartla geri alınan olmalı (tests/asistan-kalici-izin.test.ts tutar)
 */
export const STANDING_TEMPLATES = {
  vardiya_hafta_kopyala: spec<{ hedef: "bu_hafta" | "gelecek_hafta" }>({
    label: "Haftanın vardiyasını önceki haftadan kopyala",
    branch: true,
    schema: z.object({ hedef: z.enum(["bu_hafta", "gelecek_hafta"]) }).strict(),
    describe: (t) =>
      t.hedef === "bu_hafta"
        ? "Bu haftanın boş vardiya hücreleri geçen haftadan doldurulur (yazılmış hücreye dokunulmaz; geçen hafta boş olan günler olduğu gibi kalır)"
        : "Gelecek haftanın boş vardiya hücreleri bu haftadan doldurulur (yazılmış hücreye dokunulmaz; bu hafta boş olan günler olduğu gibi kalır)",
    input: (t, day) => (t.hedef === "bu_hafta" ? { kaynakHafta: addDays(day, -7), hedefHafta: day } : { kaynakHafta: day, hedefHafta: addDays(day, 7) }),
  }),
  urun_tukendi_yap: spec<{ urun: string }>({
    label: "Ürünü Tükendi yap",
    branch: false,
    schema: z.object({ urun: zUrun }).strict(),
    describe: (t) => `${t.urun} sitede, uygulamada ve QR menüde Tükendi yapılır`,
    input: (t) => ({ urun: t.urun }),
  }),
  urun_satisa_ac: spec<{ urun: string }>({
    label: "Ürünü satışa aç",
    branch: false,
    schema: z.object({ urun: zUrun }).strict(),
    describe: (t) => `${t.urun} yeniden satışa açılır`,
    input: (t) => ({ urun: t.urun }),
  }),
} satisfies Partial<Record<OpName, { label: string; branch: boolean }>>;

export type StandingTool = keyof typeof STANDING_TEMPLATES;
export const STANDING_TOOLS = Object.keys(STANDING_TEMPLATES) as StandingTool[];

export const isStandingTool = (v: unknown): v is StandingTool => typeof v === "string" && Object.hasOwn(STANDING_TEMPLATES, v);

const templateOf = (tool: StandingTool) => STANDING_TEMPLATES[tool] as unknown as TemplateSpec<unknown>;

export const HIGH_RISK_REFUSAL = "Yüksek riskli işleme (para hareketi, ücret) kalıcı izin verilmez; onu her seferinde kartla onaylayın.";

/**
 * Bu sözleşmeye kalıcı izin verilebilir mi: ret metni ya da null. Sıra bilerek: tanınmayan, yüksek risk (kalıp olsa da
 * reddedilir), kartla geri alınamayan, yöneticinin açamadığı, kalıbı tanımlı olmayan
 */
export function standingToolRefusal(tool: unknown): string | null {
  if (typeof tool !== "string" || !isOpName(tool)) return "Böyle bir işlem yok.";
  const meta = OP_META[tool];
  if (meta.risk === "yuksek") return HIGH_RISK_REFUSAL;
  if (meta.undo !== "kart") return "Kartla geri alınamayan işleme kalıcı izin verilmez.";
  if (!(meta.roles as readonly string[]).includes("admin")) return "Bu işleme kalıcı izin verilemez.";
  if (!isStandingTool(tool)) return "Bu işlem için kalıcı izin yok; kartla isteyin.";
  return null;
}

// ---------------------------------------------------------------- İznin taslağı (Ayarlar'ın formu)

export interface StandingDraft {
  tool: unknown;
  template: unknown;
  branch: unknown;
  weekdays: unknown;
  maxRecords: unknown;
  maxMoney: unknown;
  days: unknown;
}

export interface StandingGrant {
  tool: StandingTool;
  template: unknown;
  /** Şubeye bağlı işte şube kimliği (kütükte etkin olduğu sunucuda denetlenir); menü işinde null */
  branch: string | null;
  weekdays: number[];
  maxRecords: number;
  maxMoney: number;
  days: number;
}

/** Formun taslağını denetler; geçerliyse izin, değilse kullanıcının okuyacağı ret */
export function checkStandingDraft(d: StandingDraft): { ok: true; grant: StandingGrant } | { ok: false; error: string } {
  const refusal = standingToolRefusal(d.tool);
  if (refusal) return { ok: false, error: refusal };
  const tool = d.tool as StandingTool;
  const t = templateOf(tool);
  const parsed = t.schema.safeParse(d.template);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "İznin ayrıntısı geçersiz." };
  let branch: string | null = null;
  if (t.branch) {
    if (typeof d.branch !== "string" || !/^[a-z0-9-]{1,40}$/.test(d.branch)) return { ok: false, error: "Şube seçin." };
    branch = d.branch;
  }
  const days = Array.isArray(d.weekdays) ? d.weekdays : [];
  if (!days.length || days.some((w) => !Number.isInteger(w) || w < 1 || w > 7)) return { ok: false, error: "En az bir gün seçin." };
  const weekdays = [...new Set(days as number[])].sort((a, b) => a - b);
  const maxRecords = d.maxRecords;
  if (typeof maxRecords !== "number" || !Number.isInteger(maxRecords) || maxRecords < 1 || maxRecords > STANDING_MAX_RECORDS)
    return { ok: false, error: `Kayıt sınırı 1 ile ${STANDING_MAX_RECORDS} arasında olmalı.` };
  let maxMoney = 0;
  if (OP_META[tool].money) {
    if (typeof d.maxMoney !== "number" || !Number.isFinite(d.maxMoney) || d.maxMoney < 0 || d.maxMoney > STANDING_MAX_MONEY) return { ok: false, error: "Para sınırı sıfır ya da daha büyük olmalı." };
    maxMoney = kurus(d.maxMoney);
  }
  const span = d.days;
  if (typeof span !== "number" || !Number.isInteger(span) || span < 1 || span > STANDING_MAX_DAYS) return { ok: false, error: `Kalıcı izin en çok ${STANDING_MAX_DAYS} gün geçerli olur.` };
  return { ok: true, grant: { tool, template: parsed.data, branch, weekdays, maxRecords, maxMoney, days: span } };
}

/** Verilişinden `days` gün sonra (en çok 90) */
export function standingExpiresAt(createdAt: Date, days: number): Date {
  return new Date(createdAt.getTime() + Math.min(Math.max(1, Math.trunc(days)), STANDING_MAX_DAYS) * DAY_MS);
}

/**
 * İznin gerçek son geçerliliği: satırın `expires_at`'i ile verilişinden 90 gün sonrasının erkeni. Satır elle ya da bozuk
 * yazılmış olsa da izin 90 günden uzun çalışmaz
 */
export function standingEnd(row: { createdAt: Date; expiresAt: Date }): Date {
  const cap = row.createdAt.getTime() + STANDING_MAX_DAYS * DAY_MS;
  return new Date(Math.min(row.expiresAt.getTime(), cap));
}

// ---------------------------------------------------------------- Çalıştırma

/** Satırın kalıbı geçerli mi; geçerliyse ayrıştırılmış hâli */
export function standingTemplateOf(tool: string, template: unknown): { ok: true; value: unknown } | { ok: false } {
  if (standingToolRefusal(tool)) return { ok: false };
  const r = templateOf(tool as StandingTool).schema.safeParse(template);
  return r.success ? { ok: true, value: r.data } : { ok: false };
}

/** Kalıbın çalışma günündeki girdisi (sözleşmenin zod şeması sunucuda yeniden ayrıştırır) */
export function standingInput(tool: StandingTool, template: unknown, day: string): Record<string, unknown> {
  return templateOf(tool).input(template, day);
}

/** İznin bir cümlelik okunuşu (Ayarlar, zil); kalıp bozuksa sözleşmenin adı */
export function describeStanding(tool: string, template: unknown): string {
  const t = standingTemplateOf(tool, template);
  return t.ok ? templateOf(tool as StandingTool).describe(t.value) : tool;
}

export const standingLabel = (tool: string): string => (isStandingTool(tool) ? STANDING_TEMPLATES[tool].label : tool);

/** Bugün çalışacak mı: etkin, haftanın günü seçili ve bugün çalışmamış */
export function standingDue(row: { active: boolean; weekdays: readonly number[]; lastRunDay: string | null }, day: string): boolean {
  return row.active && row.weekdays.includes(isoWeekday(day)) && row.lastRunDay !== day;
}

/** "Pzt, Çar, Cum" (her gün: "Her gün") */
export function weekdaysText(weekdays: readonly number[]): string {
  const set = [...new Set(weekdays)].filter((w) => w >= 1 && w <= 7).sort((a, b) => a - b);
  if (set.length === 7) return "Her gün";
  return set.map((w) => WEEKDAY_SHORT[w - 1]).join(", ");
}

/** Para etkisinin mutlak toplamı (kuruşa yuvarlı) */
export function moneyTotal(money: readonly OpMoney[]): number {
  return kurus(money.reduce((n, m) => n + Math.abs(m.delta), 0));
}

export type StandingBreach = { kind: "kayit"; value: number; limit: number } | { kind: "para"; value: number; limit: number };

/**
 * Kuru çalıştırmanın sınırı aşıp aşmadığı: önce kayıt sayısı, sonra para etkisi. Sınır içindeyse null (uygulanır), değilse
 * hangisi aştı (yalnız kart bırakılır)
 */
export function standingBreach(limits: { maxRecords: number; maxMoney: number }, records: number, money: readonly OpMoney[]): StandingBreach | null {
  if (!Number.isFinite(records) || records > limits.maxRecords) return { kind: "kayit", value: records, limit: limits.maxRecords };
  const total = moneyTotal(money);
  if (total > kurus(limits.maxMoney)) return { kind: "para", value: total, limit: limits.maxMoney };
  return null;
}

/** Son çalıştırmanın sonucu (`assistant_standing.last_run`) */
export type StandingRunStatus = "yapildi" | "kart" | "degisiklik-yok" | "yapilamadi" | "belirsiz" | "kapandi";

export interface StandingRun {
  /** İş günü (YYYY-MM-DD) */
  day: string;
  /** Çalıştığı an (ISO) */
  at: string;
  status: StandingRunStatus;
  /** Kullanıcının okuyacağı metin */
  message: string;
  /** Kartın ya da yapılan işin planı (`assistant_ops.id`) */
  opId?: string;
}

const RUN_STATUSES: readonly StandingRunStatus[] = ["yapildi", "kart", "degisiklik-yok", "yapilamadi", "belirsiz", "kapandi"];

/** Saklanan sonucu okur (bozuksa null) */
export function standingRunOf(v: unknown): StandingRun | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Partial<StandingRun>;
  if (typeof r.day !== "string" || typeof r.at !== "string" || typeof r.message !== "string" || !RUN_STATUSES.includes(r.status as StandingRunStatus)) return null;
  return { day: r.day, at: r.at, status: r.status as StandingRunStatus, message: r.message, ...(typeof r.opId === "string" ? { opId: r.opId } : {}) };
}

export const STANDING_RUN_LABEL: Record<StandingRunStatus, string> = {
  yapildi: "Yapıldı",
  kart: "Onayınızı bekliyor",
  "degisiklik-yok": "Yapılacak bir şey yoktu",
  yapilamadi: "Yapılamadı",
  belirsiz: "Sonucu belirsiz",
  kapandi: "İzin kapandı",
};

/**
 * Ayarlar'daki "Kartı aç": iznin kartı sohbete iki mesajla düşer (AS1-7'nin önerisi gibi; model çağrılmaz, kartı sunucu
 * yazdı). Bekleyen kartta Onayla / Vazgeç, yapılmışta Geri al (24 saat) kartın kendi düğmeleridir
 */
export function izinMesajlari(label: string, state: OpCardState): ChatMessage[] {
  const tail =
    state.status === "pending"
      ? "Sınırı aştığı için uygulanmadı; kartı kontrol edin, Onayla'ya basmadıkça hiçbir şey değişmez."
      : state.status === "done"
        ? "Kalıcı izninizle bu sabah yapıldı; gerekirse kartın Geri al'ıyla geri alın."
        : "Kartın son durumu aşağıda.";
  return [
    { role: "user", text: `Kalıcı iznin kartını aç: ${label}` },
    { role: "assistant", text: `Kalıcı izin: ${label}. ${tail}`, cards: [state] },
  ];
}
