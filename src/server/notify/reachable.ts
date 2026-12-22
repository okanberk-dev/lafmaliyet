import "server-only";

import { and, eq, ne, notInArray, sql, type SQL } from "drizzle-orm";

import { anaAdminEmail } from "@/lib/asilpos/kurulum";
import type { Role } from "@/lib/constants";
import { RETIRED_ROLES } from "@/lib/roles";
import { anaIsletmeyiKapsar } from "@/lib/yonetici-kapsami";
import { ANA_PARA_BIRIMI, VARSAYILAN_ULKE } from "@/lib/sube-tipi";
import { getDb, schema as s, type DB } from "@/server/db";

/*
 * Bildirim alabilen hesap: TEK kural (docs/ROLLER.md › Müdür, docs/BILDIRIMLER.md › Alıcılar ve hesaplar). Etkin hesap ve
 * şubesi kapalı müdür DEĞİL. Müdür şubesine kilitlidir: şubesi pasife alınınca (ya da şubesi yoksa) oturumu yok sayılır,
 * girişi reddedilir (src/lib/roles.ts › managerWithoutBranch); hesabı ise "etkin" kalır. Alıcı sorguları yalnız
 * `users.active`'e bakarken panele giremeyen müdürün telefonuna ve e-postasına bildirim gitmeye devam ediyordu; kitle
 * kuralları da (featureAudience, countPushReaches) şubesi kapalı hesabı "şubesiz" saydığı için öbür şubelerinkiler de.
 * Personelde kural değişmez: şubesi kapanınca kilidi kalkar, hesabı kullanılır, bildirim alır. Yalnız mağaza ya da yurt
 * dışı şubesinin personeli müdür gibi (KP-56 kural c; src/lib/perakende/magaza-yetkileri.ts › personelSubesiKapali): şubesi
 * kapanınca oturumu yok, bildirim de almaz.
 *
 * Web Push'un tek kapısı (src/server/push/send.ts › sendPush) ve kişiye e-posta gönderen işler (vardiya değişikliği,
 * kontrol listesi hatırlatması, karaoke) buradan okur. Şube yeniden açılınca müdür kendiliğinden yeniden alıcı olur.
 */

/** Okuma yapan her şey: veritabanı ya da açık bir işlem */
type Reader = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

/**
 * Sorgu koşulu (`s.users` sorgudaysa): hesap etkin, rolü kaldırılmış (muhasebeci; src/lib/roles.ts › RETIRED_ROLES) değil
 * ve şubesi kapalı (ya da şubesiz) müdür değil. `managerWithoutBranch` ile aynı kural, SQL'de: müdürün şubesi kütükte ve
 * açık olmalı. Kaldırılan rol oturumla aynı kuralla düşer: göçün geri alma SQL'i hesabı yeniden etkin yapsa da bildirim
 * ve e-posta ona ulaşmaz
 */
export function reachableUser(): SQL {
  return and(
    eq(s.users.active, true),
    notInArray(s.users.role, [...RETIRED_ROLES]),
    sql`not (${s.users.role} = 'manager' and not exists (select 1 from ${s.branches} where ${s.branches.id} = ${s.users.branchId} and ${s.branches.active} = true))`,
    // `personelSubesiKapali` ile aynı kural (kimlikZorunlu: ülkesi TR değil ya da iş türü kafe değil)
    sql`not (${s.users.role} = 'staff' and exists (select 1 from ${s.branches} where ${s.branches.id} = ${s.users.branchId} and ${s.branches.active} = false and (${s.branches.country} <> ${VARSAYILAN_ULKE} or ${s.branches.businessType} <> 'kafe')))`,
    // Kapsamsız oturum (I4; src/lib/yonetici-kapsami.ts › kapsamliYoneticiSubesiz): şubelerle sınırlı yöneticinin (asıl değil)
    // açık şubesi yoksa oturumu ve girişi yok, bildirim de almaz
    sql`not (${kapsamliYonetici()} and not exists (select 1 from ${s.userBranchScopes} sc join ${s.branches} b on b.id = sc.branch_id where sc.user_id = ${s.users}.id and b.active and b.deleted_at is null))`,
  )!;
}

/** Hesap şubelerle sınırlı yönetici mi (SQL; `kapsamliHesapMi`): rol yönetici, bayrak açık, asıl yönetici değil */
export function kapsamliYonetici(): SQL {
  return sql`(${s.users.role} = 'admin' and ${s.users.branchScoped} and lower(trim(${s.users.email})) <> ${anaAdminEmail()})`;
}

/**
 * Olayın yönetici kitlesinin koşulu (docs/BILDIRIMLER.md › Şubelerle sınırlı yönetici; `yoneticiSubeyiGorur`'un SQL'i): bütün
 * şubeleri gören her yönetici; şubelerle sınırlı yönetici yalnız olayın şubesi onunsa, olay şubesizse (işletme geneli) yalnız
 * silinmemiş bütün Türk lirası şubeleri onunsa. Yönetici olmayan hesaplara bir şey söylemez
 */
export function yoneticiKitlesi(subeId: string | null): SQL {
  const onun = (sube: SQL) => sql`exists (select 1 from ${s.userBranchScopes} sc where sc.user_id = ${s.users}.id and sc.branch_id = ${sube})`;
  const ana = sql`b.currency = ${ANA_PARA_BIRIMI} and b.deleted_at is null`;
  const gorur = subeId === null ? sql`(exists (select 1 from ${s.branches} b where ${ana}) and not exists (select 1 from ${s.branches} b where ${ana} and not ${onun(sql`b.id`)}))` : onun(sql`${subeId}`);
  return sql`(not ${kapsamliYonetici()} or ${gorur})`;
}

/** Olayın bildirimini alan yöneticilerin kimlikleri: etkin ve kitlede (`yoneticiKitlesi`); `haric`: olayı yapan kişi */
export async function yoneticiAlicilari(db: Reader, subeId: string | null, haric?: number | null): Promise<number[]> {
  const rows = await db
    .select({ id: s.users.id })
    .from(s.users)
    .where(and(eq(s.users.role, "admin"), eq(s.users.active, true), yoneticiKitlesi(subeId), haric ? ne(s.users.id, haric) : undefined));
  return rows.map((r) => r.id);
}

export interface ReachableUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  branchId: string | null;
  /** Şubelerle sınırlı yöneticinin şubeleri (`S`, şube sırasıyla); kapsamsız hesapta null (src/lib/yonetici-kapsami.ts) */
  subeKapsami: string[] | null;
  /** Kapsamlı yöneticinin şubeleri bütün Türk lirası şubelerini kapsıyor mu; kapsamsızda false */
  anaIsletme: boolean;
}

/** Bildirim alabilen bütün hesaplar (kitle kuralları bu listeden seçer) */
export async function reachableUsers(db: Reader = getDb()): Promise<ReachableUser[]> {
  const rows = await db
    .select({
      id: s.users.id,
      name: s.users.name,
      email: s.users.email,
      role: s.users.role,
      branchId: s.users.branchId,
      // Kapsamlı yöneticide `S`: şubesi silinmemiş kapsam satırları, şube sırasıyla; öbür hesaplarda null
      subeKapsami: sql<string[] | null>`case when ${kapsamliYonetici()} then coalesce((select array_agg(sc.branch_id order by b.sort_order, b.name) from ${s.userBranchScopes} sc join ${s.branches} b on b.id = sc.branch_id where sc.user_id = ${s.users}.id and b.deleted_at is null), '{}'::text[]) end`,
    })
    .from(s.users)
    .where(reachableUser());
  if (!rows.some((r) => r.subeKapsami !== null)) return rows.map((r) => ({ ...r, anaIsletme: false }));
  const kutuk = await db.select({ id: s.branches.id, name: s.branches.name, sortOrder: s.branches.sortOrder, currency: s.branches.currency, deletedAt: s.branches.deletedAt }).from(s.branches);
  return rows.map((r) => ({ ...r, anaIsletme: r.subeKapsami !== null && anaIsletmeyiKapsar(r.subeKapsami, kutuk) }));
}
