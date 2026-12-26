"use client";

import { openPanelSearch, SearchTrigger } from "./command-palette";
import { PanelProfileMenu, type PanelUser } from "./profile-menu";

/**
 * Yöneticinin masaüstündeki sağ üst köşesi: arama (⌘K paletini açar; palet kenar çubuğunda tek örnek) ve profil menüsü.
 * İçeriğin sağ kenarıyla hizalı, sayfayla kayar. Telefonda ve personelde çizilmez: telefonda arama üst çubukta, profil
 * çekmecede; personelin kabuğu aynı kalır (K19).
 */
export function TopActions({ user, magaza = false }: { user: PanelUser; /** Mağaza seçili: arama yalnız ekranları anar */ magaza?: boolean }) {
  // yönetici-kapsamı: kendi arama ve profil menüsü
  if (user.role !== "admin") return null;
  return (
    <div data-component="top-actions" className="no-print relative z-30 mb-6 hidden items-center justify-end gap-2 lg:flex">
      <SearchTrigger onClick={openPanelSearch} magaza={magaza} className="w-80" />
      <PanelProfileMenu user={user} placement="bottom" align="end" />
    </div>
  );
}
