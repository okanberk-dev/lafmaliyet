import { eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

import { ALL_BRANCHES, type BranchScope, isKume, kumeIdleri, kumeOrtak } from "@/lib/branches";
import { kapsamKiskaci, kapsamliMi } from "@/lib/yonetici-kapsami";

import { istekTutucusu } from "./auth/istek-tutucusu";

/*
 * Kapsamın SQL koşulu, kıskacıyla (docs/ROLLER.md › Şubelerle sınırlı yönetici). Koşul kurucuları (src/server/branch-scope.ts
 * branchWhere ve eşleri) ile betiklerin ve testlerin doğrudan yüklediği çekirdekler (kontrol listeleri, fatura koşulu) bunu
 * kullanır: bu dosya, `branch-scope`'un tersine, "server-only" değildir ve Next'in isteğini okumaz.
 */

/**
 * Kıskaç (K20): kapsamlı yöneticinin isteğinde her koşul kurucusu, verilen kapsamı kişinin kümesiyle kesiştirir. Kapsam
 * argümanla "hepsi" gelse de kümenin dışındaki satır okunmaz. Kişi isteğin tutucusundan eşzamanlı okunur; öbür hesaplarda ve
 * istek dışında kapsamın kendisi
 */
export function kiskac(scope: BranchScope): BranchScope {
  return kapsamKiskaci(scope, istekTutucusu()?.kisi);
}

/** Kapsamlı yöneticinin isteğinde şubesiz (işletme geneli) satır görünmez, bütün Türk lirası şubeleri onun değilse */
export function ortakGorunur(): boolean {
  const kisi = istekTutucusu()?.kisi;
  return !kisi || !kapsamliMi(kisi) || kisi.anaIsletme;
}

/** Kümenin koşulu: kimlik listesi; boş kümede hiçbir satır. `ortak`: şubesiz satır da (kümenin izni varsa) */
export function kumeKosulu(col: PgColumn, kume: BranchScope, ortak: boolean): SQL {
  const ids = kumeIdleri(kume);
  if (!ids.length) return sql`false`;
  return ortak && !col.notNull && kumeOrtak(kume) ? or(inArray(col, ids), isNull(col))! : inArray(col, ids);
}

/** `branchWhere`'in kendisi: "Tümü"de koşul yok, tek şubede eşitlik, kapsamlı yöneticide yalnız kümenin şubeleri */
export function kapsamKosulu(col: PgColumn, scope: BranchScope): SQL | undefined {
  const k = kiskac(scope);
  if (isKume(k)) return kumeKosulu(col, k, false);
  // yönetici-kapsamı: sube kıskaçtan geçmiş kapsam
  return k === ALL_BRANCHES ? undefined : eq(col, k);
}
