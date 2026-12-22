import "server-only";

import { asc, eq } from "drizzle-orm";

import { ASILPOS_VERSION } from "@/lib/asilpos/day";
import { checkAsilposRequest, wrongBranchBody } from "@/lib/asilpos/request";
import { parsePosStokGiris, posDayAccepted, POS_STOK_GIRIS_MAX_BYTES, POS_STOK_GIRIS_RATE, POS_STOK_GIRIS_RETRY_AFTER_S } from "@/lib/asilpos/stok-girisi";
import { businessDate } from "@/lib/cash-report";
import { addDays } from "@/lib/reminders";
import { isTuruOf } from "@/lib/sube-tipi";
import { entryUnits, STOCK_ENTRY_LABEL } from "@/lib/stok-defteri/mal-girisi";
import { logActivity } from "@/server/actions/log";
import { createLimiter } from "@/server/auth/rate-limit";
import { getDb, schema as s, type DB } from "@/server/db";
import { ingredientCategoryName } from "@/server/ingredient-lists";
import { entryInvoiceWarning, entryLogText, stockEntryRepeated, writeStockEntries } from "@/server/stok-girisi";

import type { EndpointResult } from "./ingest";

/**
 * Kasadan mal girişinin uçları (ST1-4b; docs/ASILPOS.md › Kasadan mal girişi). İkisi de yalnız AsilPOS'un imzasıyla
 * (şubenin kasa anahtarı), oturumla açılmaz, önbelleğe alınmaz. Sözleşme saf: src/lib/asilpos/stok-girisi.ts.
 */

export const stokGirisLimiter = createLimiter(POS_STOK_GIRIS_RATE);

/**
 * "Mağaza şubesinde hammadde mal girişi yok: stok belgesi kullanılır" (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md › Uçlar).
 * İki uç da perakende şubenin imzasıyla, şube denetiminden hemen sonra 409 `{ error: "perakende_sube" }` döner (kararlı kod;
 * kasa kendi metnini gösterir). Kafe şubesinde yanıt ve davranış bugünkü gibi (tests/stok-kasa-sabit-db.test.ts). Karar
 * şubenin iş türünden (`branches` satırı; mağaza stok tablosu okunmaz)
 */
async function perakendeSube(db: DB, branchId: string): Promise<boolean> {
  const [b] = await db.select({ businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  return isTuruOf(b?.businessType) === "perakende";
}

/**
 * GET /api/panel/pos/stok/malzemeler: şubenin seçebileceği etkin malzemeler `{ version, now, items: [{ id, name, category,
 * units: [{ unit, factor }] }], faturali }` (fiyat ve tutar yok; `faturali`: şubeye son 62 günde fatura geldi). Anahtar yok 503, imza 401, şube anahtarınki değilse 409,
 * mağaza (perakende) şubesinde 409 `perakende_sube`
 */
export async function servePosStockIngredients(
  db: DB,
  input: { secret: string | null; branchId: string | null; url: URL; timestamp: string | null; signature: string | null; now?: Date },
): Promise<EndpointResult> {
  const now = input.now ?? new Date();
  const check = checkAsilposRequest({ ...input, method: "GET", body: "", maxBytes: 0, now: now.getTime() });
  if (!check.ok) return { status: check.status, body: { error: check.error } };
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return { status: 401, body: { error: "unauthorized" } };
  const wrong = wrongBranchBody(input.url, input.branchId);
  if (wrong) return { status: 409, body: wrong };
  if (await perakendeSube(db, input.branchId)) return { status: 409, body: { error: "perakende_sube" } };
  // Kategori kasanın listesinde başlıktır: Ayarlar'daki adıyla gider
  const rows = await db
    .select({ id: s.ingredients.id, name: s.ingredients.name, category: ingredientCategoryName, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit })
    .from(s.ingredients)
    .where(eq(s.ingredients.active, true))
    .orderBy(asc(s.ingredients.name));
  const items = rows.map((r) => ({ id: r.id, name: r.name, category: r.category ?? "", units: entryUnits(r) }));
  // Şube faturalıysa kasa, panelin formu gibi "faturalı mal burada yeniden girilmez" uyarısını gösterir: stok kipi seçildiyse
  // ondan (ST1-4c), seçilmediyse şubeye son 62 günde fatura geldiyse. Alanın adı ve türü değişmedi (eski kasa da okur)
  const faturali = await entryInvoiceWarning(db, input.branchId, now);
  return { status: 200, body: { version: ASILPOS_VERSION, now: now.toISOString(), faturali, items } };
}

export interface StokGirisResult extends EndpointResult {
  headers: Record<string, string>;
  branchId: string | null;
}

/**
 * POST /api/panel/pos/stok/giris: denetim sırası anahtar yok 503, gövde 16 KB'tan büyük 413, imza 401, sorgudaki şube
 * anahtarınki değilse 409, mağaza (perakende) şubesinde 409 `perakende_sube`, şube başına dakikada 12'den çok 429 + Retry-After, gövde sözleşmeye uymazsa 400 `{ error:
 * "invalid", field }`, gövdedeki şube anahtarınki değilse 409, gün iş günü ya da dünkü değilse 400 `field: "gun"`, açık
 * dönemden önce / bilinmeyen malzeme / birim tutmuyorsa 400 (alanıyla). Kabul: 200 `{ ok: true, kayit, tekrar }`; aynı
 * `anahtar`ın tekrarı `tekrar: true` ve ikinci kayıt yok. İşlem geçmişine "Mal girişi" satırı (kasa · kişi)
 *
 * Mühürlü dönem (ST1-6 dilim 2a): gün şubenin mühürlenmiş stok dönemindeyse (dünkü gün, yönetici dönemi bugün mühürlediyse)
 * yeni kayıt 400 `{ error: "invalid", field: "donem" }` alır. `gun` değil: kasa `gun`'a "giriş günü geçti, panelden girin" der,
 * mühürlü dönemde ise mal o dönemin sayımında sayıldıysa yeniden girilmemelidir (sayım onu zaten içerir; plan §8.3). Kasa
 * deposunun server/sync/stok-girisi.ts stokYaniti'si her 400'ü kalıcı ret sayar, kendiliğinden yeniden denemez; tanımadığı
 * alana "girişi kabul etmedi (alan: donem)" der. Mühürden ÖNCE kabul edilmiş kaydın yeniden gönderimi tekrar denetimiyle her
 * şeyden önce yanıtlanır: 200 `tekrar: true` (hata değil)
 */
export async function receivePosStockEntry(
  input: { secret: string | null; branchId: string | null; url: URL; body: string; timestamp: string | null; signature: string | null; now?: Date },
  deps: { db?: DB; limiter?: { hit(key: string, now?: number): boolean } } = {},
): Promise<StokGirisResult> {
  const now = input.now ?? new Date();
  const fail = (status: number, body: Record<string, unknown>, branchId: string | null = null, headers: Record<string, string> = {}): StokGirisResult => ({ status, body, headers, branchId });
  const check = checkAsilposRequest({ ...input, method: "POST", maxBytes: POS_STOK_GIRIS_MAX_BYTES, now: now.getTime() });
  if (!check.ok) return fail(check.status, { error: check.error });
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return fail(401, { error: "unauthorized" });
  const branchId = input.branchId;
  const wrong = wrongBranchBody(input.url, branchId);
  if (wrong) return fail(409, wrong, branchId);
  const db = deps.db ?? getDb();
  if (await perakendeSube(db, branchId)) return fail(409, { error: "perakende_sube" }, branchId);
  if (!(deps.limiter ?? stokGirisLimiter).hit(branchId, now.getTime())) return fail(429, { error: "rate_limited" }, branchId, { "Retry-After": String(POS_STOK_GIRIS_RETRY_AFTER_S) });
  const parsed = parsePosStokGiris(input.body, branchId);
  if (!parsed.ok) {
    if ("wrongBranch" in parsed) return fail(409, { error: "wrong_branch", sube: parsed.sube, expected: branchId }, branchId);
    return fail(400, { error: "invalid", field: parsed.field }, branchId);
  }
  const d = parsed.data;
  const clientKey = `kasa:${branchId}:${d.anahtar}`;
  // Tekrar her denetimden önce: dünkü isteğin bugünkü yeniden denemesi de "tekrar" alır, gün kuralına takılmaz
  if (await stockEntryRepeated(db, clientKey)) return { status: 200, body: { ok: true, kayit: d.kalemler.length, tekrar: true }, headers: {}, branchId };
  const today = businessDate(now);
  if (!posDayAccepted(d.gun, today, addDays(today, -1))) return fail(400, { error: "invalid", field: "gun" }, branchId);
  const who = d.kisi ? `Kasa · ${d.kisi}` : "Kasa";
  const out = await writeStockEntries({
    branchId,
    date: d.gun,
    kind: "giris",
    lines: d.kalemler.map((k) => ({ ingredientId: k.malzeme, qty: k.miktar, unit: k.birim, factor: k.carpan, amount: null })),
    supplier: d.tedarikci ?? null,
    note: d.not ?? null,
    clientKey,
    source: "kasa",
    createdBy: null,
    createdByName: who,
    db,
  });
  if (!out.ok) return fail(400, { error: "invalid", field: out.field }, branchId);
  if (!out.repeated) await logActivity({ name: who }, STOCK_ENTRY_LABEL.giris, entryLogText(d.gun, out.names, d.not ?? null), { branchId });
  return { status: 200, body: { ok: true, kayit: out.count, tekrar: out.repeated }, headers: {}, branchId };
}
