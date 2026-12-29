import "server-only";

import { and, asc, eq, gt, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";

import { ASILPOS_VERSION } from "@/lib/asilpos/day";
import { checkAsilposRequest, kasaCevapSeviyesi, wrongBranchBody } from "@/lib/asilpos/request";
import { gecGirisSozu, parsePosStokGiris, posDayAccepted, posFaturaKalemleri, posGecGun, POS_STOK_GIRIS_GERI_GUN, POS_STOK_GIRIS_MAX_BYTES, POS_STOK_GIRIS_RATE, POS_STOK_GIRIS_RETRY_AFTER_S, type PosStokGiris } from "@/lib/asilpos/stok-girisi";
import { businessDate } from "@/lib/cash-report";
import { describeError, redactText } from "@/lib/error-log";
import { addDays, isCalendarDate } from "@/lib/reminders";
import { isTuruOf } from "@/lib/sube-tipi";
import { baseQtyOf, entryUnits, STOCK_ENTRY_LABEL } from "@/lib/stok-defteri/mal-girisi";
import { logActivity } from "@/server/actions/log";
import { createLimiter } from "@/server/auth/rate-limit";
import { getDb, schema as s, type DB } from "@/server/db";
import { ingredientCategoryName } from "@/server/ingredient-lists";
import { capped } from "@/server/jobs/capped";
import { entryInvoiceLineDays, entryInvoiceWarning, entryLogText, stockEntryRepeated, writeStockEntries } from "@/server/stok-girisi";
import { periodsIssue } from "@/server/stok-girisi-denetim";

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

/** Malzeme listesi fatura kalemlerini en çok bu kadar bekler; kasa yanıtın tamamını 10 sn bekler */
export const POS_FATURA_OKUMA_SINIRI_MS = 4_000;

/**
 * Uyarının tek okuması (`entryInvoiceLineDays`), süresini veritabanının da bildiği kısa bir işlemde: listenin beklemeyi
 * bırakması okumayı durdurmaz, kilitte bekleyen okuma havuzun 5 bağlantısından birini tutardı ve birkaç istek sonra o
 * sunucudaki her istek (eski kasanınki de) bağlantı beklerdi. `statement_timeout` sorgu başınadır ve işlemle biter (`set
 * local`; havuzlu adreste de geçerli). Boş bağlantı beklerken geçen süre sınırdan düşer
 */
function sureliFaturaGunleri(db: DB, branchId: string, now: Date, sinirMs: number): Promise<string[]> {
  const basla = performance.now();
  return db.transaction(async (tx) => {
    const kalan = Math.max(1, Math.floor(sinirMs - (performance.now() - basla)));
    await tx.execute(sql.raw(`set local statement_timeout = '${kalan}ms'`));
    return entryInvoiceLineDays(tx, branchId, now);
  });
}

/**
 * Fatura kalemlerinin okuması malzeme listesini düşürmez ve bekletmez: hata olursa ya da süre dolarsa null (yanıtta alan
 * olmaz, kasa uyarı göstermez) ve günlüğe tek satır (yalnız asıl neden: sorgunun değerleri, şube ve malzeme yazılmaz).
 * Süresi dolan okuma arkada biterse sonucu, düşerse (veritabanı durdurunca) hatası sessizce atılır (`capped`in yarışı sözü
 * zaten dinliyor)
 */
async function sinirliOku(oku: () => Promise<string[]>, sinirMs: number): Promise<string[] | null> {
  try {
    const anahtarlar = await capped<string[] | null>(oku(), sinirMs, null);
    if (anahtarlar === null) console.error(`[asilpos stok] fatura kalemleri ${sinirMs} ms içinde okunamadı`);
    return anahtarlar;
  } catch (e) {
    console.error("[asilpos stok] fatura kalemleri okunamadı:", redactText(describeError(e).message).split("\n", 1)[0].slice(0, 300));
    return null;
  }
}

/**
 * GET /api/panel/pos/stok/malzemeler: şubenin seçebileceği etkin malzemeler `{ version, now, items: [{ id, name, category,
 * units: [{ unit, factor }] }], faturali }` (fiyat ve tutar yok; `faturali`: şubenin stok kipi, seçilmediyse son 62 günde
 * fatura geldi). Anahtar yok 503, imza 401, şube anahtarınki değilse 409, mağaza (perakende) şubesinde 409 `perakende_sube`.
 *
 * Sorguda `v=2` söyleyen kasaya (kasaCevapSeviyesi) ayrıca `faturaKalemleri` gider: kasanın yazabildiği iki günde deftere
 * fatura kalemi girmiş malzemeler (posFaturaKalemleri), panelin formuyla aynı okumadan (`entryInvoiceLineDays`). Alan yoksa
 * "bilinmiyor", boş dizi "yok" demektir. Söylemeyen kasada yanıt bayt bayt eskisi ve faturalar okunmaz
 */
export async function servePosStockIngredients(
  db: DB,
  input: { secret: string | null; branchId: string | null; url: URL; timestamp: string | null; signature: string | null; now?: Date },
  { faturaGunleri = sureliFaturaGunleri, sinirMs = POS_FATURA_OKUMA_SINIRI_MS }: { faturaGunleri?: typeof sureliFaturaGunleri; sinirMs?: number } = {},
): Promise<EndpointResult> {
  const now = input.now ?? new Date();
  const check = checkAsilposRequest({ ...input, method: "GET", body: "", maxBytes: 0, now: now.getTime() });
  if (!check.ok) return { status: check.status, body: { error: check.error } };
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return { status: 401, body: { error: "unauthorized" } };
  const wrong = wrongBranchBody(input.url, input.branchId);
  if (wrong) return { status: 409, body: wrong };
  const branchId = input.branchId;
  if (await perakendeSube(db, branchId)) return { status: 409, body: { error: "perakende_sube" } };
  const [rows, faturali, faturaKalemleri] = await Promise.all([
    // Kategori kasanın listesinde başlıktır: Ayarlar'daki adıyla gider
    db
      .select({ id: s.ingredients.id, name: s.ingredients.name, category: ingredientCategoryName, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit })
      .from(s.ingredients)
      .where(eq(s.ingredients.active, true))
      .orderBy(asc(s.ingredients.name)),
    // Şube faturalıysa kasa, panelin formu gibi "faturalı mal burada yeniden girilmez" uyarısını gösterir: stok kipi seçildiyse
    // ondan (ST1-4c), seçilmediyse şubeye son 62 günde fatura geldiyse. Alanın adı ve türü değişmedi (eski kasa da okur)
    entryInvoiceWarning(db, branchId, now),
    kasaCevapSeviyesi(input.url) >= 2 ? sinirliOku(() => faturaGunleri(db, branchId, now, sinirMs), sinirMs) : null,
  ]);
  const items = rows.map((r) => ({ id: r.id, name: r.name, category: r.category ?? "", units: entryUnits(r) }));
  const yanit = { status: 200, body: { version: ASILPOS_VERSION, now: now.toISOString(), faturali, items } };
  // Yeni alan en sonda: öncesi eski kasanın gövdesiyle aynı
  return faturaKalemleri ? { ...yanit, body: { ...yanit.body, faturaKalemleri: posFaturaKalemleri(faturaKalemleri, businessDate(now), items) } } : yanit;
}

export interface StokGirisResult extends EndpointResult {
  headers: Record<string, string>;
  branchId: string | null;
}

/**
 * Geç gelen girişin panelden de yazılmış görünen kalemleri (sıra numaraları): girişin gününden bugüne aynı şubede, aynı
 * malzemenin iptal edilmemiş, kasadan gelmemiş mal girişi ya da artı düzeltmesi (açık böyle de kapatılır) ve malzemenin kendi
 * biriminde aynı miktar. Bugüne dek bakılır: personel kaçan girişi panele yalnız bugünün tarihiyle yazabilir.
 *
 * Panelin bir kaydı bir kez eşleşir: önceki geç girişler (sonradan iptal edilenler de) geliş sırasıyla kendi eşlerini alır,
 * bu girişe kalanlar bakılır. Yoksa tek panel kaydı aynı miktarlı her geç girişi "iki kez" gösterirdi
 */
async function paneldeAyni(db: DB, branchId: string, d: Pick<PosStokGiris, "gun" | "kalemler">, today: string): Promise<Set<number>> {
  const e = s.stockEntries;
  const rows = await db
    .select({ id: e.id, date: e.date, kind: e.kind, source: e.source, ingredientId: e.ingredientId, qty: e.qty, voided: isNotNull(e.voidedAt), createdAt: e.createdAt })
    .from(e)
    .where(and(eq(e.branchId, branchId), gte(e.date, addDays(d.gun, -POS_STOK_GIRIS_GERI_GUN)), lte(e.date, today), inArray(e.kind, ["giris", "duzeltme"]), gt(e.qty, 0), inArray(e.ingredientId, d.kalemler.map((k) => k.malzeme))))
    .orderBy(asc(e.date), asc(e.id));
  const panel = rows.filter((r) => r.source !== "kasa" && !r.voided);
  /** Girişin panelde kalan ilk eşi alınır; `once` verilirse yalnız o andan önce yazılmış kayıt */
  const esiniAl = (malzeme: number, qty: number, gun: string, son: string, once?: Date): boolean => {
    const i = panel.findIndex((p) => p.ingredientId === malzeme && Math.abs(p.qty - qty) < 1e-6 && p.date >= gun && p.date <= son && (!once || p.createdAt < once));
    if (i >= 0) panel.splice(i, 1);
    return i >= 0;
  };
  const oncekiler = rows.filter((r) => r.source === "kasa" && r.kind === "giris").sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);
  for (const r of oncekiler) {
    const geldi = businessDate(r.createdAt);
    if (posGecGun(r.date, geldi)) esiniAl(r.ingredientId, r.qty, r.date, geldi, r.createdAt);
  }
  return new Set(d.kalemler.flatMap((k, i) => (esiniAl(k.malzeme, baseQtyOf({ qty: k.miktar, factor: k.carpan }), d.gun, today) ? [i] : [])));
}

/**
 * POST /api/panel/pos/stok/giris: denetim sırası anahtar yok 503, gövde 16 KB'tan büyük 413, imza 401, sorgudaki şube
 * anahtarınki değilse 409, mağaza (perakende) şubesinde 409 `perakende_sube`, şube başına dakikada 12'den çok 429 + Retry-After, gövde sözleşmeye uymazsa 400 `{ error:
 * "invalid", field }`, gövdedeki şube anahtarınki değilse 409, gün ileri günse ya da 14 günden eskiyse 400 `field: "gun"`, gün
 * sayılmışsa 400 `field: "donem"` (aşağıda), bilinmeyen malzeme / birim tutmuyorsa 400 (alanıyla). Kabul: 200 `{ ok: true, kayit, tekrar }`; aynı
 * `anahtar`ın tekrarı `tekrar: true` ve ikinci kayıt yok. İşlem geçmişine "Mal girişi" satırı (kasa · kişi)
 *
 * Geç gelen giriş (28 Aralık 2026): panel kapalıyken kasada bekleyen giriş ait olduğu güne yazılır, en çok 14 gün geriye
 * (posDayAccepted). Stoğa etkisi yöneticinin panelden aynı günle yazdığı girişinki gibidir: aynı yazım çekirdeği, aynı dönem
 * denetimi; sayılmış güne yazılmaz. Aynı mal bu arada panelden de yazılmış görünüyorsa giriş yine yazılır (iki ayrı teslim
 * olabilir, mal kaybolmasın), işlem geçmişinin satırı söyler (paneldeAyni); yönetici fazlasını iptal eder.
 *
 * Sayılmış gün (ST1-6 dilim 2a; açık dönemin başından öncesi 28 Aralık 2026): gün şubenin mühürlenmiş stok dönemindeyse
 * (dünkü gün, yönetici dönemi bugün mühürlediyse) ya da açık dönemin başından önceyse, 14 günden eski olsa da, yeni kayıt 400
 * `{ error: "invalid", field: "donem" }` alır. `gun` değil: kasa `gun`'a "giriş günü geçti, panelden girin" der, sayılmış
 * günün malı ise yeniden girilmemelidir (sayım onu zaten içerir; plan §8.3). Kasa deposunun server/sync/stok-girisi.ts stokYaniti'si her 400'ü kalıcı ret sayar, kendiliğinden yeniden denemez; bu alana
 * kendi metnini gösterir (shared/stok-girisi.ts STOK_METIN.donem). Mühürden ÖNCE kabul edilmiş kaydın yeniden gönderimi
 * tekrar denetimiyle her şeyden önce yanıtlanır: 200 `tekrar: true` (hata değil)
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
  if (!posDayAccepted(d.gun, today)) {
    // Çok eski gün sayılmışsa da `donem`: kasa `gun`da malı panelden girdirir, sayılmış mal iki kez sayılırdı
    const sayilmis = isCalendarDate(d.gun) && d.gun < today && (await periodsIssue(db, d.gun, [{ id: branchId }]));
    return fail(400, { error: "invalid", field: sayilmis ? "donem" : "gun" }, branchId);
  }
  // Yalnız geç gelen girişte ve yazımdan önce okunur: okuma düşerse kasa yeniden dener, yarım iş kalmaz
  const gecGun = posGecGun(d.gun, today);
  const ayni = gecGun ? await paneldeAyni(db, branchId, d, today) : new Set<number>();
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
  if (!out.repeated) await logActivity({ name: who }, STOCK_ENTRY_LABEL.giris, entryLogText(d.gun, out.names, null) + gecGirisSozu(gecGun, out.names.filter((_, i) => ayni.has(i))) + (d.not ? ` · ${d.not}` : ""), { branchId }); // not sonda: uzun satır kesilince uyarı değil not kısalır
  return { status: 200, body: { ok: true, kayit: out.count, tekrar: out.repeated }, headers: {}, branchId };
}
