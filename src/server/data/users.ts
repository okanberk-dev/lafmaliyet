import "server-only";

import { and, asc, count, eq, isNotNull, isNull, ne, or } from "drizzle-orm";

import { ALL_BRANCHES, type BranchScope, tumuMu } from "@/lib/branches";
import { branchWhere, branchWhereWithShared } from "@/server/branch-scope";
import { getDb, schema as s } from "@/server/db";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { kapsamKimlikleri } from "@/server/yonetici-kapsami";

/** Kullanıcılar & roller'in satırı (parola özeti yalnız davetin durumunu okumak için; istemciye gitmez) */
export interface UserListRow {
  id: number;
  name: string;
  email: string;
  role: (typeof s.users.$inferSelect)["role"];
  branchId: string | null;
  active: boolean;
  lastLoginAt: Date | null;
  totpEnabled: boolean;
  lockedUntil: Date | null;
  passwordHash: string;
  /** Şubelerle sınırlı yönetici mi (docs/ROLLER.md › Şubelerle sınırlı yönetici) ve şubeleri; sınırsızda null */
  branchScoped: boolean;
  subeKimlikleri: string[] | null;
  /** Kişinin seçtiği dil (docs/DIL.md); boş: seçim yok */
  locale: (typeof s.users.$inferSelect)["locale"];
}

/**
 * Kullanıcılar & roller'in hesap listesi (şube ayrımı doğrulaması, 27 Kasım 2026; docs/SUBE.md › Şube ayrımı): "Tümü"de
 * bütün hesaplar; tek şube seçiliyken o şubenin hesapları ve şubesiz hesaplar (yönetici, muhasebeci, şubesi seçilmemiş
 * personel: her şubede görünür, `assignablePeople` gibi). Öbür şubelerin hesapları listede yok, sayısı `elsewhere`'de
 * ("Öbür şubelerin N hesabı Tümü'de"). Önceden Marina seçiliyken Tuzla'nın müdürü ve personeli de listeleniyordu.
 * Hesabın yazımı (saveUser, rol, şube) seçimden bağımsız: eylemler hesabın kimliğiyle çalışır.
 *
 * Şubelerle sınırlı yönetici (K14; docs/ROLLER.md): yalnız kendi şubelerinin müdür ve personeli, şubesiz personel yalnız bütün
 * Türk lirası şubeleri onunsa. Yönetici hesabı hiç dönmez (kendisi Hesabım'da); `elsewhere` yalnız kendi öbür şubeleri
 */
export async function loadUserRows(scope: BranchScope): Promise<{ rows: UserListRow[]; elsewhere: number }> {
  const u = s.users;
  const db = getDb();
  const kapsamli = kapsamliKisiOf() !== null;
  const [rows, [other]] = await Promise.all([
    db
      .select({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        branchId: u.branchId,
        active: u.active,
        lastLoginAt: u.lastLoginAt,
        totpEnabled: u.totpEnabled,
        lockedUntil: u.lockedUntil,
        passwordHash: u.passwordHash,
        branchScoped: u.branchScoped,
        subeKimlikleri: kapsamKimlikleri(),
        locale: u.locale,
      })
      .from(u)
      // yönetici-kapsamı: sube şubelerle sınırlı yönetici ayrı koşulla (kıskaçlı kapsam, yönetici satırı yok)
      .where(kapsamli ? and(ne(u.role, "admin"), branchWhereWithShared(u.branchId, scope)) : scope === ALL_BRANCHES ? undefined : or(isNull(u.branchId), eq(u.branchId, scope)))
      .orderBy(asc(u.id)),
    // "Tümü"de öbür şube yok (kapsamlı yöneticinin "Tümü"sü kümesidir)
    tumuMu(scope)
      ? Promise.resolve([{ n: 0 }])
      : db
          .select({ n: count() })
          .from(u)
          .where(kapsamli ? and(ne(u.role, "admin"), branchWhere(u.branchId, ALL_BRANCHES), ne(u.branchId, scope)) : and(isNotNull(u.branchId), ne(u.branchId, scope))),
  ]);
  return { rows, elsewhere: other?.n ?? 0 };
}
