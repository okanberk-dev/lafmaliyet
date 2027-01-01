import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { firmaCekirdegi, yalin } from "@/lib/assistant/ad-gecer";
import { cariKartMetin } from "@/lib/assistant/cari-kart-metin";
import { KartReddi, option, question, QuestionError } from "@/lib/assistant/ask";
import { redMetin } from "@/lib/assistant/red-metin";
import { debtLabel, debtRemaining, invoiceLabel } from "@/lib/cari/account";
import { EPS, methodFromCard, round2, type CariMethod } from "@/lib/cari/balance";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { DILLER } from "@/lib/dil";
import { cleanName, foldName, ToolInputError } from "@/lib/mcp/answers/common";
import { autoAllocation, type BeklenenDagitim, creditShare, readAccountItems } from "@/server/cari/entries";
import { cardResolver, paymentCredits } from "@/server/cari/settle";
import { type CardDebt, type CariIndex, KASA_AYRI_KEY, loadCardEntries } from "@/server/data/cari";
import { getDb, schema as s } from "@/server/db";
import { loadNotifySettings } from "@/server/notify/settings";

import { plainKey } from "./resolve";

/*
 * Tedarikçi hesabı kartlarının okumaları (T24 2. bölüm; docs/ASISTAN-ISLEMLER.md § 2.5). Hiçbir şey yazmaz ve kilit almaz:
 * kartın gösterdiği hesap, yazımın kilit altında kullandığı aynı işlevlerle bulunur (cari/entries.ts); aradaki değişikliği
 * `stale` ve yazımın kendi denetimi yakalar.
 */

const db = () => getDb();

// ---------------------------------------------------------------- Faturasız alım

/** Kartın gördüğü alım: onayda alan alan karşılaştırılır. Kartlar gösterdikleri kadarını saklar (`pick`) */
export const cariAlimHali = z.object({
  supplierId: z.number().int(),
  date: z.string(),
  amount: z.number(),
  description: z.string().nullable(),
  invoiceId: z.number().int().nullable(),
  dueDate: z.string().nullable(),
  remindAfter: z.string().nullable(),
  /** Borca sayılanlardan sonra kalan */
  kalan: z.number(),
});
export type CariAlimHali = z.output<typeof cariAlimHali>;

export const alimHaliOf = (d: CardDebt, kalan: number): CariAlimHali => ({
  supplierId: d.supplierId,
  date: d.date,
  amount: d.amount,
  description: d.description,
  invoiceId: d.invoiceId,
  dueDate: d.dueDate ?? null,
  remindAfter: d.remindAfter ?? null,
  kalan,
});

/** Alımın şimdiki hâli; silindiyse (ya da ödeme kaydıysa) null. `ayrilan`: "bu alımın faturası değil" denmiş faturalar */
export async function cariAlimOku(id: number): Promise<(CariAlimHali & { ayrilan: number[]; costMode: string | null }) | null> {
  const [r] = await db().select().from(s.supplierEntries).where(and(eq(s.supplierEntries.id, id), eq(s.supplierEntries.kind, "borc"))).limit(1);
  if (!r) return null;
  const [a] = await db()
    .select({ toplam: sql<number>`coalesce(sum(${s.supplierAllocations.amount}), 0)` })
    .from(s.supplierAllocations)
    .where(eq(s.supplierAllocations.debtId, id));
  return {
    supplierId: r.supplierId,
    date: r.date,
    amount: r.amount,
    description: r.description,
    invoiceId: r.invoiceId,
    dueDate: r.dueDate,
    remindAfter: r.remindAfter,
    kalan: r.invoiceId !== null ? 0 : round2(Math.max(0, r.amount - Number(a?.toplam ?? 0))),
    ayrilan: Array.isArray(r.dismissedInvoiceIds) ? r.dismissedInvoiceIds.filter((x): x is number => Number.isInteger(x)) : [],
    costMode: r.costMode,
  };
}

/** Kartın sakladığı alanlar hâlâ aynı mı; değilse kullanıcıya söylenecek neden */
export async function cariAlimBayat(id: number, before: Partial<CariAlimHali>, dil: Dil): Promise<string | null> {
  const { alim: m } = cariKartMetin(dil);
  const now = await cariAlimOku(id);
  if (!now) return m.yok;
  return (Object.keys(before) as (keyof CariAlimHali)[]).every((k) => !(k in cariAlimHali.shape) || now[k] === before[k]) ? null : m.degisti;
}

/** Tedarikçinin faturasına bağlanmamış alımları, eskiden yeniye, kalanıyla */
export async function bagsizAlimlar(cardId: number): Promise<(CardDebt & { kalan: number })[]> {
  const { debts, allocations } = await loadCardEntries([cardId]);
  return debts.filter((d) => d.invoiceId === null).map((d) => ({ ...d, kalan: debtRemaining(d, allocations) }));
}

/** Faturanın tedarikçisi bu kart mı: Tedarikçiler'deki eşleme, o tutmuyorsa şirket eki olmadan aynı ad */
export async function kartininMi() {
  const coz = await cardResolver(db());
  return (f: { supplier: string; supplierTaxNumber: string | null }, kart: { id: number; name: string }) => (coz(f.supplier, f.supplierTaxNumber) ?? (yalin(firmaCekirdegi(f.supplier)) === yalin(firmaCekirdegi(kart.name)) ? kart.id : null)) === kart.id;
}

/** Tedarikçinin, hangi şubenin olursa olsun, ödenmemiş faturası var mı */
export async function odenmemisFaturasiVar(kart: { id: number; name: string }): Promise<boolean> {
  // para-kapsamı: yalnız var mı diye bakılır, tutar okunmaz
  const [onun, rows] = await Promise.all([kartininMi(), db().select({ supplier: s.invoices.supplier, supplierTaxNumber: s.invoices.supplierTaxNumber }).from(s.invoices).where(eq(s.invoices.unpaid, true))]);
  return rows.some((f) => onun(f, kart));
}

/** Faturanın tedarikçisinin ödenmemiş faturasız alımı var mı */
export async function acikAlimiVar(fatura: { supplier: string; supplierTaxNumber: string | null }): Promise<boolean> {
  const [onun, kartlar] = await Promise.all([kartininMi(), db().select({ id: s.suppliers.id, name: s.suppliers.name }).from(s.suppliers)]);
  const alimlar = await Promise.all(kartlar.filter((k) => onun(fatura, k)).map((k) => bagsizAlimlar(k.id)));
  return alimlar.flat().some((d) => d.kalan > EPS);
}

/** Ne alındığı, kartta: yazılmamışsa "Alım" */
export const alimAdi = (d: { description: string | null }, dil: Dil, uzunluk = 60) => (d.description?.trim() ? cleanName(d.description, uzunluk) : cariKartMetin(dil).alim.adsiz);

/** Alımın seçenekli sorudaki metni: ne alındığı, günü, tutarı */
export const alimSecenegi = (d: Pick<CardDebt, "description" | "date" | "amount">, dil: Dil) => {
  const f = bicim(dil);
  return `${alimAdi(d, dil, 40)} · ${f.tarih(d.date)} · ${f.tl(d.amount, 2)}`;
};

/**
 * Tek alım: ne alındığı, günü ya da tutarı ile. Birden çok uyan alım sorulur; ne alındığı kişinin düğmelerinde yazar, modelin
 * metninde yalnız gün ve tutar vardır. Üç bilgisi de aynı olan alımları asistan ayıramaz. `yok`: havuz boşken neden
 */
export function tekAlim<D extends CardDebt>(havuz: readonly D[], bul: { alim?: string; alimGunu?: string; tutar?: number }, dil: Dil, yok: () => ToolInputError): D {
  if (!havuz.length) throw yok();
  let hits = [...havuz];
  if (bul.alim) {
    const q = foldName(bul.alim);
    const key = plainKey(bul.alim);
    const secilen = hits.filter((d) => DILLER.some((x) => plainKey(alimSecenegi(d, x)) === key));
    hits = secilen.length ? secilen : hits.filter((d) => foldName(alimAdi(d, "tr", 200)).includes(q));
  }
  if (bul.alimGunu) hits = hits.filter((d) => d.date === bul.alimGunu);
  if (bul.tutar !== undefined) hits = hits.filter((d) => Math.abs(d.amount - bul.tutar!) < 0.005);
  const { tarih, tl } = bicim("tr");
  const ozet = (list: readonly D[]) => `${list.slice(0, 6).map((d) => `${tarih(d.date)} · ${tl(d.amount, 2)}`).join("; ")}${list.length > 6 ? "; …" : ""}`;
  // dil-sabit: model okur
  if (!hits.length) throw new ToolInputError(`Verilen bilgilerle uyan alım bulunamadı. Bu tedarikçinin uygun alımları: ${ozet(havuz)}.`);
  if (hits.length === 1) return hits[0];
  // dil-sabit: model okur
  const found = `Uyan ${hits.length} alım var: ${ozet(hits)}.`;
  const texts = hits.map((d) => alimSecenegi(d, dil));
  if (new Set(texts).size === 1) throw new KartReddi(redMetin(dil).ayniAlimlar);
  throw new QuestionError(`${found} Kullanıcıya hangisi olduğunu sor (ne alındığı, günü ya da tutarı).`, question("alim", cariKartMetin(dil).alim.hangisi, texts.map((x) => option(x))));
}

// ---------------------------------------------------------------- Tedarikçinin hesabı

type Kart = Pick<typeof s.suppliers.$inferSelect, "id" | "name" | "aliases" | "paymentTermDays" | "paymentMethod">;

export async function kartOku(cardId: number): Promise<Kart | null> {
  const [c] = await db()
    .select({ id: s.suppliers.id, name: s.suppliers.name, aliases: s.suppliers.aliases, paymentTermDays: s.suppliers.paymentTermDays, paymentMethod: s.suppliers.paymentMethod })
    .from(s.suppliers)
    .where(eq(s.suppliers.id, cardId))
    .limit(1);
  return c ?? null;
}

/** Kartın vade günü; yazılı değilse Ödemeler'in genel ayarı (eylemin kuralı: actions/cari.ts termDaysOf) */
export const kartVadeGunu = async (card: Pick<Kart, "paymentTermDays">): Promise<number> => card.paymentTermDays ?? (await loadNotifySettings()).invoiceTermDays;

/** Hesapta sayılmamış duran para */
export const hesaptakiPara = async (cardId: number) => round2((await paymentCredits(db(), cardId)).reduce((a, p) => a + p.credit, 0));

/** Alım ödendi denince ne olacağı: hesaptan sayılacak pay ve kalan için açılacak ödeme (payDebtTx'in hesabı) */
export async function odemePayi(card: Kart, debtId: number, kalan: number): Promise<{ hesaptan: number; sekil: CariMethod }> {
  const [items, para] = await Promise.all([readAccountItems(db(), card.id, await kartVadeGunu(card)), hesaptakiPara(card.id)]);
  const pay = creditShare(items, para, debtId, kalan);
  return { hesaptan: pay > EPS ? pay : 0, sekil: methodFromCard(card.paymentMethod as Parameters<typeof methodFromCard>[0]) };
}

export const beklenenDagitim = z.object({
  satirlar: z.array(z.object({ tur: z.enum(["invoice", "debt"]), id: z.number().int(), tutar: z.number() })).max(2_000),
  hesapta: z.number(),
});

/** Ödemenin "en eski borçtan" kapatacağı kalemler: yazımın kendi hesabı, kilitsiz. `atlanan`: hesaptaki bir alımın faturası olabilecekler */
export async function odemeDagitimi(cardId: number, tutar: number, dil: Dil) {
  const card = await kartOku(cardId);
  const items = card ? await readAccountItems(db(), cardId, await kartVadeGunu(card), true) : [];
  const { lines, left } = autoAllocation(items, tutar);
  const byKey = new Map(items.map((i) => [`${i.kind}:${i.id}`, i]));
  const adlar = await kalemAdlari(items.map((i) => ({ tur: i.kind, id: i.id })), dil);
  return {
    beklenen: { satirlar: lines.map((l) => ({ tur: l.kind, id: l.id, tutar: l.amount })), hesapta: round2(left) } satisfies BeklenenDagitim,
    kalemler: lines.map((l) => {
      const { balance } = byKey.get(`${l.kind}:${l.id}`)!;
      return { ad: adlar.get(`${l.kind}:${l.id}`) ?? "", sayilan: l.amount, kalan: balance, kapanir: balance - l.amount <= EPS };
    }),
    atlanan: items.filter((i) => i.quiet === "link").map((i) => adlar.get(`${i.kind}:${i.id}`) ?? ""),
  };
}

/** Ödemenin gerçekten saydığı kalemler, yazıldığı sırayla */
export async function yazilanDagitim(paymentId: number, tutar: number): Promise<BeklenenDagitim> {
  const rows = await db().select().from(s.supplierAllocations).where(eq(s.supplierAllocations.paymentId, paymentId)).orderBy(asc(s.supplierAllocations.id));
  return {
    satirlar: rows.map((r) => ({ tur: r.debtId !== null ? "debt" : "invoice", id: r.debtId ?? r.invoiceId ?? 0, tutar: r.amount })),
    hesapta: round2(tutar - rows.reduce((a, r) => a + r.amount, 0)),
  };
}

/** Kalemlerin adı kartın dilinde: faturanın numarası (yoksa günü), alımda ne alındığı (yoksa günü) */
async function kalemAdlari(kalemler: readonly { tur: "invoice" | "debt"; id: number }[], dil: Dil): Promise<Map<string, string>> {
  const ids = (tur: "invoice" | "debt") => kalemler.filter((k) => k.tur === tur).map((k) => k.id);
  const [faturalar, alimlar] = await Promise.all([
    faturaKimlikleri(ids("invoice")),
    ids("debt").length ? db().select({ id: s.supplierEntries.id, description: s.supplierEntries.description, date: s.supplierEntries.date }).from(s.supplierEntries).where(inArray(s.supplierEntries.id, ids("debt"))) : [],
  ]);
  return new Map([...faturalar.map((f) => [`invoice:${f.id}`, cleanName(invoiceLabel(f, dil), 40)] as const), ...alimlar.map((d) => [`debt:${d.id}`, cleanName(debtLabel(d, dil), 40)] as const)]);
}

// ---------------------------------------------------------------- Aday fatura

export interface FaturaKimligi {
  id: number;
  invoiceNo: string | null;
  date: string;
  payable: number;
  unpaid: boolean;
}

export async function faturaKimlikleri(ids: readonly number[]): Promise<FaturaKimligi[]> {
  if (!ids.length) return [];
  // para-kapsamı: kimliğiyle fatura, toplama değil; cari işletme genelidir, Türk lirası (P3)
  return db().select({ id: s.invoices.id, invoiceNo: s.invoices.invoiceNo, date: s.invoices.date, payable: s.invoices.payable, unpaid: s.invoices.unpaid }).from(s.invoices).where(inArray(s.invoices.id, [...ids]));
}

/** Tedarikçinin alımlarına önerilen faturalar; `guclu` olan Ödemeler'de sessizdir (bağlanana ya da ayrılana kadar ödenecek görünmez) */
export const adaylar = (idx: CariIndex, cardId: number) => [...idx.strong.map((c) => ({ ...c, guclu: true })), ...idx.weak.map((c) => ({ ...c, guclu: false }))].filter((c) => c.cardId === cardId);

/** Alımın faturası gelmiş görünüyorsa o fatura (güçlü aday); yoksa null */
export const gucluAday = (idx: CariIndex, cardId: number, debtId: number): number | null => adaylar(idx, cardId).find((c) => c.guclu && c.debtIds.includes(debtId))?.invoiceId ?? null;

// ---------------------------------------------------------------- Kasa satırı

export const kasaSatiriHali = z.object({ date: z.string(), kind: z.string(), amount: z.number(), store: z.string().nullable(), branchId: z.string() });
export type KasaSatiriHali = z.output<typeof kasaSatiriHali>;

/** Tedarikçinin hesabına işlenmeyi bekleyen kasa satırları (Tedarikçiler'deki şeridin listesi), satır başına bir; adıyla uyan kartlarla */
export function bekleyenKasaSatirlari(idx: CariIndex) {
  const out = new Map<number, KasaSatiriHali & { id: number; kartlar: string[] }>();
  for (const l of idx.kasaPending) {
    const ad = idx.cards.get(l.cardId)?.name ?? "";
    const cur = out.get(l.id);
    if (cur) cur.kartlar.push(ad);
    else out.set(l.id, { id: l.id, date: l.date, kind: l.kind, amount: l.amount, store: l.store, branchId: l.branchId, kartlar: [ad] });
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}

/** Kasa satırının şimdiki kaydı; silindiyse null */
export async function kasaSatiriOku(id: number): Promise<KasaSatiriHali | null> {
  // para-kapsamı: tek kasa satırı, kimliğiyle; toplama değil
  const [r] = await db().select({ date: s.cashOuts.date, kind: s.cashOuts.kind, amount: s.cashOuts.amount, store: s.cashOuts.store, branchId: s.cashOuts.branchId }).from(s.cashOuts).where(eq(s.cashOuts.id, id)).limit(1);
  return r ?? null;
}

export const ayniKasaSatiri = (a: KasaSatiriHali, b: KasaSatiriHali) => (Object.keys(kasaSatiriHali.shape) as (keyof KasaSatiriHali)[]).every((k) => a[k] === b[k]);

/** "Ayrı tut" denmiş mi (tedarikçiye bağlanmış satır bu listede değildir) */
export async function kasaSatiriAyri(id: number): Promise<boolean> {
  const [r] = await db().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, KASA_AYRI_KEY)).limit(1);
  return Array.isArray(r?.value) && (r.value as unknown[]).includes(id);
}

/** Satırı kendine bağlamış ödeme ya da borç var mı */
export async function kasaSatiriBagli(id: number): Promise<boolean> {
  return (await db().select({ id: s.supplierEntries.id }).from(s.supplierEntries).where(eq(s.supplierEntries.cashOutId, id)).limit(1)).length > 0;
}
