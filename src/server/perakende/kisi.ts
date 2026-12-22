import "server-only";

import type { Role } from "@/lib/constants";
import { isAdmin } from "@/lib/roles";
import { yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import type { CurrentUser } from "@/server/auth/dal";
import { istekTutucusu } from "@/server/auth/istek-tutucusu";

/**
 * Mağazanın kataloğuna ve stok belgesine erişen kişi: oturumun kullanıcısı (src/server/auth/dal.ts CurrentUser). Rol, şube ve
 * şube kapsamı istemciden okunmaz
 */
export interface MagazaKisisi {
  id: number;
  name: string;
  role: Role;
  /** Müdürün ve personelin şubesi (müdürde hep dolu); yöneticide boş */
  branchId?: string | null;
  /** Şubelerle sınırlı yöneticinin şubeleri (docs/ROLLER.md › Şubelerle sınırlı yönetici); öbür hesaplarda null */
  subeKapsami?: readonly string[] | null;
  anaIsletme?: boolean;
}

/** Oturumdan kişi: sunucu eylemleri, sayfalar ve telefonun ucu hep bunu kullanır (kapsam alanı unutulmasın) */
export function magazaKisisiOf(me: CurrentUser): MagazaKisisi {
  return { id: me.id, name: me.name, role: me.role, branchId: me.branchId ?? null, subeKapsami: me.subeKapsami, anaIsletme: me.anaIsletme };
}

/**
 * Kişi bu mağazayı açabilir mi: müdür ve personel yalnız kendi şubesini, yönetici hepsini, şubelerle sınırlı yönetici yalnız
 * kendi şubelerini. Kişi nesnesi kapsamı taşımasa da isteğin tutucusundaki oturum geçer (kapalı kalır)
 */
export function magazayiGorur(kisi: MagazaKisisi, subeId: string): boolean {
  // yönetici-kapsamı: sube müdür ve personel kendi şubesi, yönetici aşağıda kapsamıyla
  if (!isAdmin(kisi.role)) return kisi.branchId === subeId;
  const k = { role: kisi.role, subeKapsami: kisi.subeKapsami ?? null, anaIsletme: kisi.anaIsletme ?? false };
  return yoneticiSubeyiGorur(k, subeId) && yoneticiSubeyiGorur(istekTutucusu()?.kisi ?? k, subeId);
}
