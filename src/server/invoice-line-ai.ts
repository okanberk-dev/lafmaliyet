import "server-only";

import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";

import { dilli } from "@/lib/dil/hata";
import { kalemOneriHata } from "@/lib/kalem-oneri-hata-metin";
import { cheapFirst, type CheapStep } from "@/lib/photo-read/cheap-first";
import {
  LINE_AI_CHEAP_MODEL,
  LINE_AI_PROMPT_VERSION,
  LINE_AI_STRONG_EFFORT,
  LINE_AI_STRONG_MODEL,
  LINE_RETRY_STRONG,
  LineAiRaw,
  lineProblems,
  lineSuggestionView,
  lineSystemPrompt,
  lineTask,
  parseLineSuggestion,
  validateLineAnswer,
  type LineAiIngredient,
  type LineAiItem,
  type LineStoredStatus,
  type LineSuggestion,
  type LineSuggestionView,
  type StoredLineSuggestion,
} from "@/lib/invoice-line-ai";
import type { ReadingState } from "@/lib/photo-rules";
import { aiConfigured, extractLine, invoiceLineAiStatus, loadAiSettings } from "@/server/ai/claude";
import { aiErrorText, type AiClient, type AiErrorCode, type AiTimeouts } from "@/server/ai/run";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

/*
 * Fatura kalemine yapay zekâ önerisi (ST1-AI; saf yarı src/lib/invoice-line-ai.ts, docs/STOK-DEFTERI.md › Fatura kalemine
 * öneri). Yalnız düğmeyle çalışır (sayfa açılınca istek gitmez) ve HİÇBİR ŞEY BAĞLAMAZ: doğrulanmış öneri
 * invoice_line_suggestions'a yazılır, ekran gösterir; bağlantı, fiyat ve stok ancak "Uygula" ile var olan bağlama
 * eylemiyle (Paraşüt saveProductLink; fiyat onayı akışı aynen) yazılır.
 *
 * Sıra: önce Claude Haiku 5.5; şema geçersiz, ret, yarım yanıt, güven düşük ya da aday yoksa bir kez Claude Opus 5.5
 * (efor "medium"; reddedilirse sunucu tarafı yedek model, run.ts MODEL_REQUEST). Zaman aşımı ve yoğunlukta Opus'a
 * geçilmez (LINE_RETRY_STRONG). Öneriyi veren model öneriyle saklanır (servedBy; "güçlü modelle" rozeti). Kalem başına bir kez: sonuçlanan kalem
 * (öneri, ret ya da geçersiz yanıt) yeniden sorulmaz, yeniden ücretlendirilmez. Günlük sınır ve maliyet ai_calls'ta
 * (feature "kalem").
 *
 * Servise gidenler: kalemin adı, miktarı, birimi, KDV hariç birim fiyatı, tedarikçinin adı; etkin hammaddelerin kimliği,
 * adı, birimi ve paket açıklaması. Fatura no, vergi no, kişi adı, faturanın notu gitmez.
 */

/** Ucuz deneme: 20 sn, bir yeniden deneme (toplam 20 sn'yi aşamaz) */
const CHEAP_TIMEOUTS: AiTimeouts = { timeout: 20_000, maxRetries: 1, totalMs: 20_000 };
/**
 * Güçlü deneme: 30 sn; ucuzla birlikte en çok 50 sn. Eylemi çağıran iki sayfanın süresi 60 sn (maxDuration:
 * sayim/eldeki ve parasut)
 */
const STRONG_TIMEOUTS: AiTimeouts = { timeout: 30_000, maxRetries: 1, totalMs: 30_000 };
/** Düşünme + kısa JSON için pay */
const LINE_MAX_TOKENS = 8000;
/** "Soruluyor" satırı bundan eskiyse çökmüş isteğindir: yeniden alınabilir */
const RUNNING_STALE_MS = 120_000;
/** Ücretlenmiş ve yeniden sorulmayan sonuçlar: ret ve geçersiz yanıt */
const FINAL_FAIL: Partial<Record<AiErrorCode, LineStoredStatus>> = { refusal: "ret", invalid: "gecersiz", incomplete: "gecersiz" };

type Row = typeof s.invoiceLineSuggestions.$inferSelect;

function storedOf(r: Row): StoredLineSuggestion {
  return {
    productKey: r.productKey,
    status: r.status === "running" ? "gecersiz" : r.status,
    suggestion: r.status === "ok" ? parseLineSuggestion(r.result) : null,
    models: Array.isArray(r.models) ? r.models : [],
    costUsd: r.costUsd,
    at: r.createdAt.toISOString(),
  };
}

/** Etkin hammaddeler (modele giden: kimlik, ad, birim, paket açıklaması) */
export async function lineAiIngredients(db: DB = getDb()): Promise<(LineAiIngredient & { active: boolean })[]> {
  return db.select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, packageDesc: s.ingredients.packageDesc, active: s.ingredients.active }).from(s.ingredients);
}

/**
 * Kalemin modele gidecek bilgisi: ürünün en yeni faturadaki kalemi (ad, miktar, birim, KDV hariç ve iskonto sonrası
 * birim fiyat) ve tedarikçinin adı. Kalem yoksa null
 */
export async function lineItemOf(productKey: string, db: DB = getDb()): Promise<LineAiItem | null> {
  const bl = s.parasutBillLines;
  const [r] = await db
    .select({ name: bl.productName, quantity: bl.quantity, unit: bl.unit, unitPrice: bl.unitPrice, netTotal: bl.netTotal, supplier: s.invoices.supplier })
    .from(bl)
    .innerJoin(s.invoices, eq(s.invoices.id, bl.invoiceId))
    .where(eq(bl.productKey, productKey))
    .orderBy(desc(s.invoices.date), desc(bl.id))
    .limit(1);
  if (!r) return null;
  const net = r.quantity > 0 && r.netTotal > 0 ? r.netTotal / r.quantity : r.unitPrice;
  return { productKey, name: r.name, quantity: r.quantity > 0 ? r.quantity : null, unit: r.unit, unitPrice: net > 0 ? net : 0, supplier: r.supplier };
}

/** Saklı öneriler (sonuçlanmış, "Yok say" denmemiş): ürün anahtarı → öneri */
export async function loadLineSuggestions(keys: readonly string[], db: DB = getDb()): Promise<Map<string, StoredLineSuggestion>> {
  if (!keys.length) return new Map();
  const t = s.invoiceLineSuggestions;
  const rows = await db
    .select()
    .from(t)
    .where(and(inArray(t.productKey, [...new Set(keys)]), ne(t.status, "running"), isNull(t.dismissedAt)));
  return new Map(rows.map((r) => [r.productKey, storedOf(r)]));
}

/** "Yok say" denmiş kalemlerin anahtarları (sonuçlanmış öneri, kartı kaldırılmış) */
export async function dismissedLineKeys(keys: readonly string[], db: DB = getDb()): Promise<string[]> {
  if (!keys.length) return [];
  const t = s.invoiceLineSuggestions;
  const rows = await db
    .select({ productKey: t.productKey })
    .from(t)
    .where(and(inArray(t.productKey, [...new Set(keys)]), isNotNull(t.dismissedAt)));
  return rows.map((r) => r.productKey);
}

/** Ekranın bölümü: düğmenin durumu, kullanım ve saklı önerilerin kartları. Servise istek göndermez */
export interface LineAiPage {
  state: ReadingState;
  usedToday: number;
  cap: number;
  monthCalls: number;
  monthUsd: number;
  items: Record<string, LineSuggestionView>;
  /** "Yok say" denmiş kalemler: kartı da "Öner"i de yok, "Hepsini tara" sormaz */
  dismissed: string[];
}

export async function lineAiPage(keys: readonly string[], now = new Date()): Promise<LineAiPage> {
  const db = getDb();
  const [status, stored, ingredients, dismissed] = await Promise.all([
    invoiceLineAiStatus(now),
    loadLineSuggestions(keys, db),
    keys.length ? lineAiIngredients(db) : Promise.resolve([]),
    dismissedLineKeys(keys, db),
  ]);
  const items: Record<string, LineSuggestionView> = {};
  for (const [k, v] of stored) items[k] = lineSuggestionView(v, ingredients);
  return { ...status, items, dismissed };
}

export type SuggestLineResult =
  | { ok: true; cached: boolean; stored: StoredLineSuggestion; steps: string[]; dismissed: boolean }
  | { ok: false; code: AiErrorCode; message: string };

/** Kapının yanıtı (anahtar yok, kapalı, başka sekmede soruluyor); sınırın metni extractLine'dan sayısıyla gelir */
const fail = (code: AiErrorCode): SuggestLineResult => ({ ok: false, code, message: aiErrorText(code, undefined, "kalem") });

/**
 * Bir kalemi sorar (ya da saklı önerisini döndürür). Kapılar sırayla: anahtar, Ayarlar › Fotoğraftan okuma, Fatura kalemi
 * önerisi anahtarı, saklı sonuç (varsa istek gitmez), "soruluyor" (başka sekme), günlük sınır (extractLine). Bağlantı,
 * fiyat ya da stok YAZMAZ. `client` yalnız testte (sahte istemci)
 */
export async function suggestInvoiceLine(a: { productKey: string; userId: number | null; client?: AiClient; now?: Date; db?: DB }): Promise<SuggestLineResult> {
  const db = a.db ?? getDb();
  const now = a.now ?? new Date();
  if (!aiConfigured()) return fail("nokey");
  const settings = await loadAiSettings();
  if (!settings.enabled || !settings.invoiceLineAi) return fail("off");
  const t = s.invoiceLineSuggestions;

  // Kalem başına bir kez: sonuçlanmış satır varsa o (istek gitmez); "soruluyor" satırı tazeyse bekle, bayatsa devral
  const claim = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(t).where(eq(t.productKey, a.productKey)).for("update").limit(1);
    if (cur && cur.status !== "running") return { kind: "done", row: cur } as const;
    if (cur) {
      if (cur.createdAt.getTime() > now.getTime() - RUNNING_STALE_MS) return { kind: "busy" } as const;
      const [row] = await tx.update(t).set({ createdAt: now, userId: a.userId }).where(and(eq(t.id, cur.id), eq(t.status, "running"), lt(t.createdAt, new Date(now.getTime() - RUNNING_STALE_MS)))).returning();
      return row ? ({ kind: "claimed", row } as const) : ({ kind: "busy" } as const);
    }
    const [row] = await tx.insert(t).values({ productKey: a.productKey, status: "running", userId: a.userId, promptVersion: LINE_AI_PROMPT_VERSION, createdAt: now }).onConflictDoNothing().returning();
    return row ? ({ kind: "claimed", row } as const) : ({ kind: "busy" } as const);
  });
  // Yok sayılmış öneri de sonuçlanmıştır: yeniden sorulmaz, kartı da yeniden açılmaz (dismissed)
  if (claim.kind === "done") return { ok: true, cached: true, stored: storedOf(claim.row), steps: [], dismissed: claim.row.dismissedAt !== null };
  if (claim.kind === "busy") return fail("busy");
  const rowId = claim.row.id;
  const release = () => db.delete(t).where(and(eq(t.id, rowId), eq(t.status, "running")));

  try {
    const [item, all] = await Promise.all([lineItemOf(a.productKey, db), lineAiIngredients(db)]);
    if (!item) {
      await release();
      throw new UserError(dilli(kalemOneriHata, (m) => m.bulunamadi));
    }
    const ingredients = all.filter((i) => i.active);
    const system = lineSystemPrompt(ingredients);
    const task = lineTask(item);
    const callIds: number[] = [];
    const models: string[] = [];
    const step =
      (model: typeof LINE_AI_CHEAP_MODEL | typeof LINE_AI_STRONG_MODEL, effort: typeof LINE_AI_STRONG_EFFORT | undefined, timeouts: AiTimeouts) =>
      async (): Promise<CheapStep<LineSuggestion>> => {
        const r = await extractLine({ userId: a.userId, model, effort, timeouts, system, task, schema: LineAiRaw, maxTokens: LINE_MAX_TOKENS, client: a.client });
        if (r.callId !== null) {
          callIds.push(r.callId);
          models.push(model);
        }
        if (!r.ok) return { ok: false, code: r.code, message: r.message };
        const servedBy = r.fallback ? r.servedModel : model;
        return { ok: true, data: { ...validateLineAnswer(r.data, { item, ingredients }), servedBy }, model: servedBy };
      };
    const res = await cheapFirst({
      cheap: step(LINE_AI_CHEAP_MODEL, undefined, CHEAP_TIMEOUTS),
      strong: step(LINE_AI_STRONG_MODEL, LINE_AI_STRONG_EFFORT, STRONG_TIMEOUTS),
      problems: lineProblems,
      retryStrong: LINE_RETRY_STRONG,
    });
    const [cost] = callIds.length
      ? await db
          .select({ usd: sql<number>`coalesce(sum(${s.aiCalls.costUsd}), 0)`.mapWith(Number) })
          .from(s.aiCalls)
          .where(inArray(s.aiCalls.id, callIds))
      : [{ usd: 0 }];
    const finalFail = !res.result.ok ? FINAL_FAIL[res.result.code] : undefined;
    if (!res.result.ok && !(finalFail && callIds.length)) {
      // Kapı (sınır, kapalı) ya da geçici hata: saklanmaz, yeniden denenebilir
      await release();
      return { ok: false, code: res.result.code, message: res.result.message };
    }
    const [row] = await db
      .update(t)
      .set({
        status: res.result.ok ? "ok" : finalFail!,
        result: res.result.ok ? (res.result.data as unknown as object) : null,
        models,
        callIds,
        costUsd: cost?.usd ?? 0,
        promptVersion: LINE_AI_PROMPT_VERSION,
      })
      .where(eq(t.id, rowId))
      .returning();
    if (!row) throw new Error("Öneri satırı kayboldu");
    return { ok: true, cached: false, stored: storedOf(row), steps: res.steps, dismissed: false };
  } catch (e) {
    await release().catch(() => {});
    throw e;
  }
}

/** "Yok say": öneri kartı kalkar (öneri silinmez: aynı kalem yeniden sorulup ücretlenmesin) */
export async function dismissInvoiceLine(productKey: string, db: DB = getDb()): Promise<boolean> {
  const t = s.invoiceLineSuggestions;
  const rows = await db
    .update(t)
    .set({ dismissedAt: new Date() })
    .where(and(eq(t.productKey, productKey), ne(t.status, "running"), isNull(t.dismissedAt)))
    .returning({ id: t.id });
  return rows.length > 0;
}

/**
 * "Uygula"nın girdisi: saklı öneri listeden bir hammaddeye bağlıysa, hammadde hâlâ etkin ve birimi değişmediyse ve
 * çarpan belliyse bağlama eyleminin (saveProductLink) değerleri. Fiyat güncelleme seçimi ürünün var olan bağlantısından
 * (çarpan onayı bekleyen kalem), yoksa açık (Paraşüt formunun varsayılanı). Uygulanamazsa UserError
 */
export async function applicableLink(productKey: string, db: DB = getDb()): Promise<{ productKey: string; productName: string; ingredientId: number; factor: number; updatePrice: boolean }> {
  const t = s.invoiceLineSuggestions;
  const [row] = await db.select().from(t).where(and(eq(t.productKey, productKey), eq(t.status, "ok"))).limit(1);
  const sug = row ? parseLineSuggestion(row.result) : null;
  if (!sug) throw new UserError(dilli(kalemOneriHata, (m) => m.oneriYok));
  const ingredients = await lineAiIngredients(db);
  const view = lineSuggestionView(storedOf(row!), ingredients);
  if (!view.applicable || view.ingredientId === null || view.factor === null) throw new UserError(dilli(kalemOneriHata, (m) => m.uygulanamiyor));
  const [link] = await db.select({ updatePrice: s.parasutProductLinks.updatePrice }).from(s.parasutProductLinks).where(eq(s.parasutProductLinks.productKey, productKey)).limit(1);
  const item = await lineItemOf(productKey, db);
  return { productKey, productName: (item?.name ?? sug.productName).slice(0, 300) || productKey, ingredientId: view.ingredientId, factor: view.factor, updatePrice: link?.updatePrice ?? true };
}
