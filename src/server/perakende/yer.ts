import "server-only";

import { isNull, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { can } from "@/lib/roles";
import { BOLUM_YETKI_YOK } from "@/lib/perakende/depo-bolumu";
import type { DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { depoKilitle, subeyiKilitle, yazimKapisi } from "./ic-depo";
import { kisiKapisi, subeKapisi, subeKilitle, type StokKisisi, type Tx } from "./stok-belgesi";

/**
 * Bölümlerin yeri (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri): iç depo ya da `null`, Mağaza. Sütunda da boş değer Mağaza'dır;
 * `=` ve `in` onu bulmaz, karşılaştırma buradan geçer.
 *
 * Depoların işleri İç depolar özelliğini ister, Mağaza'nınki yalnız stoğu: bölüm adları iç depo kullanmayan mağazada da vardır.
 * Yerin kilidi depoda satırıdır, Mağaza'da şubenin danışma kilidi; kilit sırasında ikisinin yeri aynıdır (belge → yer → ad → raf)
 */
export type Yer = number | null;

export const MAGAZA = "Mağaza";

/** Sütun bu yeri söylüyor */
export const yerde = (sutun: AnyPgColumn | SQL, yer: Yer): SQL => (yer === null ? isNull(sutun) : sql`${sutun} = ${yer}`);

/** Sütun bu yerlerden birini söylüyor; liste boşsa hiçbirini */
export function yerlerde(sutun: AnyPgColumn | SQL, yerler: readonly Yer[]): SQL {
  const depolar = yerler.filter((x): x is number => x !== null);
  const depoda = sql`${sutun} = any(${`{${depolar.join(",")}}`}::int[])`;
  return yerler.includes(null) ? (depolar.length ? or(depoda, isNull(sutun))! : isNull(sutun)) : depoda;
}

/** Mağaza'nın bölümlerinin kilidi; `share`: aynı anda başka okuyanlar da (sayıma bölüm ekleyenler), yazan bekler */
export async function magazaKilidi(tx: Tx, subeId: string, kilit: "share" | "update" = "update"): Promise<void> {
  await tx.execute(kilit === "share" ? sql`select pg_advisory_xact_lock_shared(4604, hashtext(${subeId}))` : sql`select pg_advisory_xact_lock(4604, hashtext(${subeId}))`);
}

/** Yeri yazım için kilitler; depo şubenin değilse `DEPO_YOK` */
export async function yeriKilitle(tx: Tx, subeId: string, yer: unknown): Promise<{ id: Yer; ad: string; arsivlendiAt: Date | null }> {
  if (yer !== null) return depoKilitle(tx, subeId, yer);
  await magazaKilidi(tx, subeId);
  return { id: null, ad: MAGAZA, arsivlendiAt: null };
}

/** Bölüm düzenlemenin kapısı (`stok.onay`, şube yazılabilir); depoda ayrıca İç depolar açık */
export async function yerYazimKapisi(db: DB, kisi: StokKisisi, subeId: string, yer: unknown) {
  if (!can(kisi.role, "stok.onay")) throw new UserError(BOLUM_YETKI_YOK);
  if (yer !== null) return yazimKapisi(db, kisi, subeId);
  kisiKapisi(kisi, "stok.onay");
  return subeKapisi(db, kisi, subeId, true);
}

/** İşlemin içinde şubenin kuralları yeniden */
export async function yerSubesiniKilitle(tx: Tx, subeId: string, yer: unknown): Promise<void> {
  if (yer !== null) await subeyiKilitle(tx, subeId);
  else await subeKilitle(tx, subeId);
}
