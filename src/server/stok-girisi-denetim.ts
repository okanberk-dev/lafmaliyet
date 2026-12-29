import "server-only";

import { and, eq, gte } from "drizzle-orm";

import { hataKaydet, ikiDilde } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { stokHata } from "@/lib/stok-hata-metin";
import { STOCK_LEDGER_GROUP } from "@/lib/branch-settings/groups";
import { businessDate } from "@/lib/cash-report";
import { addDays } from "@/lib/reminders";
import { invoiceLineKey, STOCK_ENTRY_BACK_DAYS } from "@/lib/stok-defteri/mal-girisi";
import { resolveBranchSetting } from "@/server/branch-settings";
import { loadLedgerInflows } from "@/server/data/stok-defteri-giris";
import { schema as s, type DB } from "@/server/db";
import { sealedWriteCheck } from "@/server/stok-defteri-muhurlu";

/**
 * Elle stok hareketinin SALT OKUR denetimleri (ST1-4, ST1-7): yazım çekirdeği (src/server/stok-girisi.ts) yazımdan önce ve
 * kilidin içinde bunları sorar; asistanın mal girişi kartının önizlemesi (src/server/assistant-ops/preview.ts) kartı açmadan
 * önce aynılarını sorar. Burada yazım yok (yalnız select).
 */

/**
 * Şubelerin dönem denetimi, sırayla: önce mühürlü dönem, sonra açık dönemin başı. İkisi de `donem`: gün sayılmıştır, sayım o
 * günkü hareketi zaten içerir, bugünün tarihiyle yeniden girilmez (kasa bunu `donem`de söyler; `gun`da "panelden girin" der).
 * İhlal ya da null; dönemi açık, durdurulmuş ya da hiç dönemi olmayan şubede yalnız ikincisi. `transfer`: şubeler [çıkan,
 * giren] (yalnız ret iletisinin metni için)
 */
export async function periodsIssue(
  db: Pick<DB, "select">,
  date: string,
  branches: readonly { id: string; label?: string }[],
  opts: { transfer?: boolean } = {},
): Promise<{ field: "donem"; message: string } | null> {
  const sealed = await sealedWriteCheck(
    db,
    branches.map((b) => ({ branchId: b.id, date })),
    "yazim",
    opts,
  );
  if (sealed) return { field: "donem", message: sealed };
  for (const b of branches) {
    const early = await periodIssue(db, b.id, date, b.label);
    if (early) return { field: "donem", message: early };
  }
  return null;
}

/** Şubenin açık stok döneminin başından önceye yazılmaz; ihlal iletisi ya da null */
async function periodIssue(db: Pick<DB, "select">, branchId: string, date: string, label?: string): Promise<string | null> {
  const [open] = await db
    .select({ startsOn: s.stockLedgerPeriods.startsOn })
    .from(s.stockLedgerPeriods)
    .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "acik")))
    .limit(1);
  return open && date < open.startsOn ? hataKaydet(ikiDilde((dil) => stokHata(dil).donemOncesi(label, ortakBicim(dil).tarih(open.startsOn)))) : null;
}

/**
 * Mal girişi formunun (panel ve kasa) "faturalı mal burada yeniden girilmez" uyarısı gösterilsin mi: şubenin stok kipi
 * seçildiyse ondan (faturalı: evet, faturasız: hayır; ST1-4c, §9.1), seçilmediyse şubeye son 62 günde fatura geldiyse
 */
export async function entryInvoiceWarning(db: DB, branchId: string, now: Date = new Date()): Promise<boolean> {
  const { value } = await resolveBranchSetting(STOCK_LEDGER_GROUP, branchId, db);
  if (value.kip) return value.kip === "faturali";
  const [inv] = await db
    .select({ id: s.invoices.id })
    .from(s.invoices)
    .where(and(eq(s.invoices.branchId, branchId), gte(s.invoices.date, addDays(businessDate(now), -62))))
    .limit(1);
  return !!inv;
}

/**
 * Mal girişi formunun aynı gün uyarısı için (ST1-4c (6), §8.4): şubenin `from`–`to` günlerinde deftere girmiş fatura
 * kalemlerinin gün + malzeme anahtarları (`invoiceLineKey`, sıralı). Defterin fatura girişiyle AYNI okuma
 * (`loadLedgerInflows`: queryLotRows + stockLotLineWhere, şubenin kendi faturaları, "Faturayla stok girişi" ayarı): kafe
 * dışı fatura, çarpanı şüpheli kalem, şubesi seçilmemiş ya da kabul bekleyen fatura girmez; iade (eksi kalem) mal getirmez,
 * girmez. Anahtarın günü kalemin deftere girdiği gündür: kabul edilen fatura kabul gününde girer (`splitInvoiceEntries`),
 * tarihi daha eski olabilir. Bu yüzden faturalar defter gibi açık dönemin başından okunur (dönem yoksa `from`'dan) ve
 * anahtarlar `from`–`to`'ya süzülür. Salt okur.
 */
export async function invoiceLineDays(db: Pick<DB, "select">, branchId: string, from: string, to: string): Promise<string[]> {
  const [open] = await db
    .select({ startsOn: s.stockLedgerPeriods.startsOn })
    .from(s.stockLedgerPeriods)
    .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "acik")))
    .limit(1);
  const { moves } = await loadLedgerInflows({ branchId, startsOn: open?.startsOn ?? from, to, open: false, db });
  const keys = new Set<string>();
  for (const [ingredientId, list] of moves) for (const m of list) if (m.kind === "fatura" && m.date >= from && m.date <= to) keys.add(invoiceLineKey(m.date, ingredientId));
  return [...keys].sort();
}

/**
 * Aynı gün fatura kalemi uyarısının TEK okuması: panelin mal girişi formu, asistanın mal girişi kartı ve kasanın malzeme
 * listesi ucu (docs/STOK-DEFTERI.md §10b, docs/ASILPOS.md › Kasadan mal girişi) anahtarları buradan alır, hiçbiri pencereyi
 * kendi kurmaz. Pencere yazılabilen en eski günden (yöneticinin `STOCK_ENTRY_BACK_DAYS` günü) bugüne; yalnız bugüne ya da
 * düne yazan da bunu okur ve kendi gününü süzer: sürekli stok dönemi yokken bugün kabul edilen eski tarihli fatura dar
 * pencerede görünmezdi. Pencerenin bugüne dek uzaması eski bir günün sonucunu değiştirmez: kabul edilen kalem kabul günü ile
 * fatura tarihinin geç olanında girer, daha önce değil (`splitInvoiceEntries`). Salt okur.
 */
export function entryInvoiceLineDays(db: Pick<DB, "select">, branchId: string, now: Date = new Date()): Promise<string[]> {
  const today = businessDate(now);
  return invoiceLineDays(db, branchId, addDays(today, -STOCK_ENTRY_BACK_DAYS), today);
}
