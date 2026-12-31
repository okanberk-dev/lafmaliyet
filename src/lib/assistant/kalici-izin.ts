/*
 * Asistanın kalıcı izni (docs/ASISTAN-ISLEMLER.md § 1.24; tasarım docs/planlar/asistan-2.md § 4.9). Saf: koşucu
 * (src/server/kalici-izin.ts), Ayarlar'ın eylemleri (src/server/actions/asistan-izinleri.ts), zil ve testler
 * (tests/asistan-kalici-izin.test.ts) aynı kuralı buradan okur. Metinleri kalici-izin-metin.ts'te.
 *
 * Varsayılan olarak hiç izin YOKTUR: yalnız asıl yöneticinin Ayarlar'da açıkça verdiği izin çalışır. İzin tek bir işe
 * (op-specs.ts sözleşmesi) ve onun bir GİRDİ KALIBINA bağlıdır; serbest girdi yoktur, kalıp çalışma günü sözleşmenin
 * girdisine çevrilir (`standingInput`). İzne açık işler burada elle sayılır (STANDING_TOOLS) ve üç tanedir. Para hareketi,
 * fiyat, ücret, stok ve sayım kaydı, silme ve yüksek riskli hiçbir iş listede olamaz: listede olmayan iş izin verilirken
 * (`checkStandingDraft`), tabloda (CHECK), kart açılırken (plan.ts), onaylanırken (confirm.ts) ve sabah işinde ayrı ayrı
 * reddedilir.
 *
 * Sınırlar: en çok 90 gün, kişi başına en çok 10 açık izin, çalıştırma başına değişecek kayıt (en çok 50) ve para etkisinin
 * mutlak toplamı (Türk lirası). Sınırı aşan ya da etkisi hesaplanamayan çalıştırma yazmaz, onay bekleyen kart bırakır.
 */

import { z } from "zod";

import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { kurus } from "@/lib/money";
import { anaParaBicimi } from "@/lib/para";
import { addDays } from "@/lib/reminders";
import { SITE_MENU_ID } from "@/lib/site-menu/schema";

import { izinMetin } from "./kalici-izin-metin";
import { OP_META, type OpMoney } from "./op-contract";
import { isOpName, type OpName } from "./op-specs";
import { PLAN_MAX_RECORDS } from "./plan-steps";

/** İznin en uzun geçerliliği (gün) */
export const STANDING_MAX_DAYS = 90;
/** Ayarlar'daki geçerlilik seçenekleri (gün) */
export const STANDING_DAY_CHOICES = [7, 30, 60, 90] as const;
/** Kişinin aynı anda en çok bu kadar açık izni */
export const STANDING_MAX_ACTIVE = 10;
/** Kalıcı iznin kartının süresi ve Geri al'ı: sabah açılan kart gün içinde görülür (24 saat) */
export const STANDING_CARD_MS = 24 * 60 * 60_000;
/** Kayıt sınırının üstü (çok adımlı planınkiyle aynı) */
export const STANDING_MAX_RECORDS = PLAN_MAX_RECORDS;
/** Para sınırının üstü (akıl sınırı) */
export const STANDING_MAX_MONEY = 1_000_000_000;

const DAY_MS = 86_400_000;
/** Retlerin Türkçesi fırlatılır ve döner; ekranın diline eylem çevirir (cozHata) */
const RET = izinMetin.tr.ret;

/** Günün haftadaki sırası (1 pazartesi … 7 pazar); YYYY-MM-DD, saat diliminden bağımsız */
export function isoWeekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}

// ---------------------------------------------------------------- İzne açık işler ve kalıpları

/** Kalıcı izne açık işler; tablodaki CHECK de bu listedir (assistant_standing_tool_ck). Eklemek bilerek alınan bir karardır */
export const STANDING_TOOLS = ["vardiya_hafta_kopyala", "urun_tukendi_yap", "urun_satisa_ac"] as const satisfies readonly OpName[];
export type StandingTool = (typeof STANDING_TOOLS)[number];

export const isStandingTool = (v: unknown): v is StandingTool => typeof v === "string" && (STANDING_TOOLS as readonly string[]).includes(v);

const zHafta = z.object({ hedef: z.enum(["bu_hafta", "gelecek_hafta"]) }).strict();
/** Ürün site menüsündeki kalemiyle bağlıdır (`kalem`): adı sonradan başka ürüne geçse de izin o ürüne dokunmaz */
const zUrun = z.object({ kalem: z.string().regex(SITE_MENU_ID, RET.urun), urun: z.string().trim().min(1, RET.urun).max(120, RET.urun) }).strict();

export type HaftaKalibi = z.output<typeof zHafta>;
export type UrunKalibi = z.output<typeof zUrun>;

interface TemplateSpec<T> {
  /** Şubeye bağlı iş: izin bir şube için verilir (menü ortak: şube yok) */
  branch: boolean;
  schema: z.ZodType<T>;
  /** İznin bir cümlelik okunuşu */
  describe(t: T, dil: Dil): string;
  /** Çalışma günü (YYYY-MM-DD, takvim günü) sözleşmenin girdisi; şube kapsamdan gelir */
  input(t: T, day: string): Record<string, unknown>;
}
const spec = <T>(s: TemplateSpec<T>): TemplateSpec<T> => s;

export const STANDING_TEMPLATES = {
  vardiya_hafta_kopyala: spec<HaftaKalibi>({
    branch: true,
    schema: zHafta,
    describe: (t, dil) => (t.hedef === "bu_hafta" ? izinMetin(dil).tanim.buHafta : izinMetin(dil).tanim.gelecekHafta),
    input: (t, day) => (t.hedef === "bu_hafta" ? { kaynakHafta: addDays(day, -7), hedefHafta: day } : { kaynakHafta: day, hedefHafta: addDays(day, 7) }),
  }),
  urun_tukendi_yap: spec<UrunKalibi>({ branch: false, schema: zUrun, describe: (t, dil) => izinMetin(dil).tanim.tukendi(t.urun), input: (t) => ({ urun: t.urun }) }),
  urun_satisa_ac: spec<UrunKalibi>({ branch: false, schema: zUrun, describe: (t, dil) => izinMetin(dil).tanim.satis(t.urun), input: (t) => ({ urun: t.urun }) }),
} satisfies Record<StandingTool, unknown>;

const templateOf = (tool: StandingTool) => STANDING_TEMPLATES[tool] as unknown as TemplateSpec<unknown>;

/** Kalıbı menü kalemine bağlı iş (ürünün adı ve kalemi sunucuda çözülür) */
export const isProductTool = (tool: string): boolean => tool === "urun_tukendi_yap" || tool === "urun_satisa_ac";
export const standingNeedsBranch = (tool: StandingTool): boolean => templateOf(tool).branch;

/**
 * Bu işe kalıcı izin verilebilir mi: ret metni ya da null. Liste tek başına yeter; sözleşmenin riski ve geri alması ayrıca
 * sorulur ki listedeki bir işin sınıfı sonradan yükselirse izni de kendiliğinden çalışmaz olsun
 */
export function standingToolRefusal(tool: unknown): string | null {
  if (typeof tool !== "string" || !isOpName(tool)) return RET.islemYok;
  const meta = OP_META[tool];
  if (meta.risk === "yuksek") return RET.yuksek;
  if (!isStandingTool(tool)) return RET.kapali;
  if (meta.undo !== "kart") return RET.geriAlinmaz;
  if (!(meta.roles as readonly string[]).includes("admin")) return RET.kapali;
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
  /** Şubeye bağlı işte şube kimliği (kütükte açık olduğu sunucuda denetlenir); menü işinde null */
  branch: string | null;
  weekdays: number[];
  maxRecords: number;
  /** Türk lirası; para etkisi olmayan işte 0 */
  maxMoney: number;
  days: number;
}

/** Formun taslağını denetler; geçerliyse izin, değilse kullanıcının okuyacağı ret (Türkçesi) */
export function checkStandingDraft(d: StandingDraft): { ok: true; grant: StandingGrant } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  const refusal = standingToolRefusal(d.tool);
  if (refusal) return no(refusal);
  const tool = d.tool as StandingTool;
  const t = templateOf(tool);
  const parsed = t.schema.safeParse(d.template);
  if (!parsed.success) return no(isProductTool(tool) ? RET.urun : RET.ayrinti);
  let branch: string | null = null;
  if (t.branch) {
    if (typeof d.branch !== "string" || !/^[a-z0-9-]{1,40}$/.test(d.branch)) return no(RET.sube);
    branch = d.branch;
  }
  const days = Array.isArray(d.weekdays) ? d.weekdays : [];
  if (!days.length || days.some((w) => !Number.isInteger(w) || w < 1 || w > 7)) return no(RET.gun);
  const weekdays = [...new Set(days as number[])].sort((a, b) => a - b);
  const maxRecords = d.maxRecords;
  if (typeof maxRecords !== "number" || !Number.isInteger(maxRecords) || maxRecords < 1 || maxRecords > STANDING_MAX_RECORDS) return no(RET.kayit(String(STANDING_MAX_RECORDS)));
  let maxMoney = 0;
  if (OP_META[tool].money) {
    if (typeof d.maxMoney !== "number" || !Number.isFinite(d.maxMoney) || d.maxMoney < 0 || d.maxMoney > STANDING_MAX_MONEY) return no(RET.para);
    maxMoney = kurus(d.maxMoney);
  }
  const span = d.days;
  if (typeof span !== "number" || !Number.isInteger(span) || span < 1 || span > STANDING_MAX_DAYS) return no(RET.sure(String(STANDING_MAX_DAYS)));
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
  return new Date(Math.min(row.expiresAt.getTime(), row.createdAt.getTime() + STANDING_MAX_DAYS * DAY_MS));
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

/** İşin adı; listede olmayan (elle yazılmış) satırda aracın adı ekrana düşmez */
export const standingLabel = (tool: string, dil: Dil = "tr"): string => (isStandingTool(tool) ? izinMetin(dil).is[tool] : "–");

/** İznin bir cümlelik okunuşu (Ayarlar, işlem geçmişi); kalıp bozuksa işin adı */
export function describeStanding(tool: string, template: unknown, dil: Dil = "tr"): string {
  const t = standingTemplateOf(tool, template);
  return t.ok ? templateOf(tool as StandingTool).describe(t.value, dil) : standingLabel(tool, dil);
}

/** Bugün çalışacak mı: açık, haftanın günü seçili ve bugün çalışmamış */
export function standingDue(row: { active: boolean; weekdays: readonly number[]; lastRunDay: string | null }, day: string): boolean {
  return row.active && row.weekdays.includes(isoWeekday(day)) && row.lastRunDay !== day;
}

/** Para etkisinin mutlak toplamı (kuruşa yuvarlı) */
export function moneyTotal(money: readonly OpMoney[]): number {
  return kurus(money.reduce((n, m) => n + Math.abs(m.delta), 0));
}

/** Son çalıştırmanın durumu (`assistant_standing.last_run`) */
export const STANDING_RUN_STATUSES = ["yapildi", "kart", "degisiklik-yok", "yapilamadi", "belirsiz", "kapandi"] as const;
export type StandingRunStatus = (typeof STANDING_RUN_STATUSES)[number];

/** İznin kapanış nedeni (`assistant_standing.close_reason`): kod saklanır, okuyanın dilinde yazılır */
export const STANDING_CLOSE_REASONS = ["kullanici", "sure", "hesap", "rol", "asil", "kalip", "sube"] as const;
export type StandingCloseReason = (typeof STANDING_CLOSE_REASONS)[number];

/** Sayı taşımayan nedenler */
const YALIN_NEDENLER = [
  "kayitOkunamadi",
  "paraBilinmiyor",
  "elleKapali",
  "bugunTukendi",
  "degisiklikYok",
  "soru",
  "acilamadi",
  "yarida",
  "sure",
  "ikiAdim",
  "yetki",
  "hata",
  "durduruldu",
  "kalip",
  "urunYok",
] as const;

const zNeden = z.union([
  z.object({ kod: z.enum(["kayit", "para"]), deger: z.number(), sinir: z.number() }),
  z.object({ kod: z.literal("kapandi"), kapanis: z.enum(STANDING_CLOSE_REASONS) }),
  z.object({ kod: z.enum(YALIN_NEDENLER) }),
]);
export type StandingReason = z.output<typeof zNeden>;

const zRun = z.object({
  /** Takvim günü (YYYY-MM-DD) */
  day: z.string(),
  /** Çalıştığı an (ISO) */
  at: z.string(),
  status: z.enum(STANDING_RUN_STATUSES),
  /** Sonucun nedeni: kod, okuyanın dilinde yazılır */
  neden: zNeden.optional(),
  /** İşlemin kendi iletisi, izni verenin dilinde (kart gibi hazırlandığı dilde kalır) */
  message: z.string().optional(),
  /** Kartın ya da yapılan işin planı (`assistant_ops.id`) */
  opId: z.string().optional(),
});
export type StandingRun = z.output<typeof zRun>;

/** Saklanan sonucu okur (bozuksa null) */
export function standingRunOf(v: unknown): StandingRun | null {
  const r = zRun.safeParse(v);
  return r.success ? r.data : null;
}

/** Sonucun kişinin okuyacağı metni: işlemin iletisi, yoksa nedenin sözü, o da yoksa durumun adı */
export function standingRunText(run: StandingRun, dil: Dil): string {
  if (run.message) return run.message;
  const m = izinMetin(dil);
  const n = run.neden;
  if (!n) return m.durum[run.status];
  if (n.kod === "kapandi") return `${m.kapanis[n.kapanis]}.`;
  if (n.kod === "kayit") return m.neden.kayit(ortakBicim(dil).num(n.deger), ortakBicim(dil).num(n.sinir));
  if (n.kod === "para") return m.neden.para(anaParaBicimi(dil).money(n.deger), anaParaBicimi(dil).money(n.sinir));
  return m.neden[n.kod];
}

/** Kapanış nedeninin sözü (bilinmeyen kodda "Kapatıldı") */
export const standingCloseText = (reason: string | null, dil: Dil): string => {
  const m = izinMetin(dil).kapanis;
  return Object.hasOwn(m, reason ?? "") ? m[reason as StandingCloseReason] : m.kullanici;
};

/**
 * Kuru çalıştırma iznin sınırında mı: değilse nedeni (yalnız kart bırakılır), sınır içindeyse null (uygulanır). Önce kayıt
 * sayısı, sonra para etkisi. Okunamayan sayı ve hesaplanamayan ya da başka para birimindeki etki (`moneyKnown` false,
 * `birim` dolu satır) sınırı aşmış sayılır: bilinmeyen etki sessizce geçmez
 */
export function standingBreach(limits: { maxRecords: number; maxMoney: number }, records: number | null, money: readonly OpMoney[], moneyKnown = true): StandingReason | null {
  if (records === null || !Number.isFinite(records)) return { kod: "kayitOkunamadi" };
  if (records > Math.min(limits.maxRecords, STANDING_MAX_RECORDS)) return { kod: "kayit", deger: records, sinir: Math.min(limits.maxRecords, STANDING_MAX_RECORDS) };
  if (!moneyKnown || money.some((m) => m.birim !== undefined || !Number.isFinite(m.delta))) return { kod: "paraBilinmiyor" };
  const total = moneyTotal(money);
  if (total > kurus(limits.maxMoney)) return { kod: "para", deger: total, sinir: kurus(limits.maxMoney) };
  return null;
}
