import type { Metadata } from "next";
import { Suspense } from "react";

// Arc UI belirteçleri yalnız `.arc` kabının içinde (src/components/arc/README.md)
import "@/components/arc/foundation.css";
import { AppMode } from "@/components/panel/app-mode";
import { ParaKapsami } from "@/components/panel/para-kapsami";
import { PanelAssistantGate } from "@/components/panel/assistant/assistant-gate";
import { Sidebar, SidebarSkeleton } from "@/components/panel/sidebar";
import { TopActions } from "@/components/panel/top-actions";
import { SPLASH_IMAGES } from "@/lib/app-splash";
import { assistantEnabled } from "@/lib/assistant/protocol";
import { kapsamParaBirimi } from "@/lib/branch-features";
import { yabanciParaKapsami } from "@/lib/branches";
import { anaParaBiriminde, ekranParadaAcik } from "@/lib/ekran-para";
import { requireUser } from "@/server/auth/dal";
import { companyWideMarkText, companyWideScreens } from "@/lib/branch-view";
import { branchScope, userBranchView } from "@/server/branch-scope";
import { loadSearchIndex } from "@/server/data/search";
import { seciliParaDurumu } from "@/server/para";

export const metadata: Metadata = {
  title: { default: "Asil yönetim paneli", template: "%s · Asil yönetim paneli" },
  robots: { index: false, follow: false },
  // Kökteki ayarlar (src/app/layout.tsx) ve iPhone / iPad açılış ekranları (src/lib/app-splash.ts): ana ekrandan
  // açılınca beyaz boş kare yerine AsilPOS karosu. Next alt düzende appleWebApp'i bütün olarak değiştirir: üçü tekrar
  appleWebApp: { capable: true, title: "Asil panel", statusBarStyle: "default", startupImage: SPLASH_IMAGES },
};

async function SidebarWithUser() {
  const user = await requireUser();
  const [records, branch, prefs] = await Promise.all([
    user.role === "admin" ? loadSearchIndex() : Promise.resolve([]),
    branchScope(),
    userBranchView(),
  ]);
  // Paletin kayıt araması şubenin para biriminde kapalı ekrana götürmez (P3; src/lib/ekran-para.ts: Türk lirası olmayan
  // şubede ürün kartı ve cari yok); "Tümü"de ve Tuzla, Marina'da liste olduğu gibi (aynı dizi). Tipe göre süzme kenar
  // çubuğunda (KP-10)
  const para = kapsamParaBirimi(branch.scope, branch.branches);
  const index = anaParaBiriminde(para) ? records : records.filter((e) => ekranParadaAcik(e.href, para));
  // Şube seçiliyken firma kipine alınmış alanların ekranları: seçicinin altında işaret (şube ayrımı 3, 2 Aralık 2026);
  // çipteki düğme tercihi hesaba kalıcı yazıyor, işaret bunun görünür izi. Şubenin para biriminde kapalı ekran sayılmaz (P3):
  // Türk lirası olmayan şubede firma kipindeki ekranların hepsi kapalı, işaret çıkmaz
  const companyWide = companyWideMarkText(
    companyWideScreens({
      scope: branch.scope,
      activeBranches: branch.branches.filter((b) => b.active).length,
      role: user.role,
      locked: branch.locked || user.role === "manager",
      prefs,
      yabanci: yabanciParaKapsami(branch.scope, branch.branches),
    }).filter((p) =>
      ekranParadaAcik(p, para),
    ).length,
  );
  return (
    <Sidebar
      user={{ id: user.id, name: user.name, email: user.email, role: user.role }}
      index={index}
      branch={{ scope: branch.scope, branches: branch.branches, locked: branch.locked, companyWide }}
      // Telefonda alt menünün "Asistan" sekmesi: asistanın kapısıyla aynı koşul (yönetici, ASISTAN_KAPALI değil)
      assistant={user.role === "admin" && assistantEnabled()}
    />
  );
}

/** Yöneticinin masaüstündeki sağ üst köşesi (arama ve profil; top-actions.tsx). Personelde boş */
async function TopActionsWithUser() {
  const user = await requireUser();
  return <TopActions user={{ id: user.id, name: user.name, email: user.email, role: user.role }} />;
}

/**
 * Kitin uygulama kabuğu (DESIGN.md §4): gri sayfa, solda 272px yüzen beyaz kenar çubuğu (kenarlardan 12px), sağda
 * içerik 32px kenar boşluğuyla, kartlar beyaz. Telefon ve tablette (lg altı) üstte yapışkan çubuk, altta alt menü;
 * içeriğin altında alt menü kadar boşluk bırakılır (globals.css, --mobile-nav-space).
 */
export default function PanelLayout({ children }: LayoutProps<"/panel">) {
  // Seçili şubenin para birimi (P5; docs/PARA-BICIMI.md): beklemeden başlatılır, söz bütün kabuğa (kenar çubuğu, zil,
  // sayfa, asistan) tek sağlayıcıyla verilir. Kabuk ve sayfanın durağan kabuğu şube okumasını beklemez; değeri okuyan
  // istemci bileşeni (useParaBicimi) kendi Suspense'inde çözer
  const para = seciliParaDurumu();
  return (
    <ParaKapsami para={para}>
      <div data-component="app-shell" className="min-h-dvh bg-background text-foreground lg:pl-[284px]">
        {/* Klavyeyle gezinenler için: menüyü atlayıp doğrudan sayfa içeriğine. Karaoke şeridi varken onun altında
            görünür (--alarm-h, globals.css). Telefonda asistanın sayfası açıkken yok (içerik etkisiz; panel-assistant.tsx) */}
        <a
          href="#icerik"
          className="no-print sr-only in-data-[assistant=sheet]:hidden focus:not-sr-only focus:fixed focus:top-[calc(var(--alarm-h)+0.75rem)] focus:left-3 focus:z-[70] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-on-solid"
        >
          İçeriğe geç
        </a>
        <Suspense fallback={<SidebarSkeleton />}>
          <SidebarWithUser />
        </Suspense>
        <main id="icerik" tabIndex={-1} className="min-w-0 outline-none">
          {/* Kitin ızgarası (1440 px): kenar çubuğu 12 + 272, 20 px ara, içerik 1104 px (12 × 70 + 11 × 24), sağda 32 px */}
          <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:pt-8 lg:pr-8 lg:pb-8 lg:pl-5">
            {/* Yöneticide masaüstünde arama ve profil (sağ üstte) */}
            <Suspense fallback={null}>
              <TopActionsWithUser />
            </Suspense>
            {/* Ses yuvası: ses kilitliyken AlertCenter "Sesli uyarılar kapalı" satırını buraya çizer (sayfayla kayar,
                içeriği örtmez; docs/planlar/ux-sade.md §4.6). Boşken yer kaplamaz. */}
            <div id="ses-yuvasi" />
            {children}
          </div>
        </main>
        {/* Panel asistanı (yalnız yönetici; docs/ASISTAN.md): masaüstünde sağ altta düğme (yeri globals.css
            --assistant-bottom), telefonda alt menünün "Asistan" sekmesi */}
        <Suspense fallback={null}>
          <PanelAssistantGate />
        </Suspense>
        {/* Uygulama kabuğu (iki rol): yükleme isteğini yakalar, ana ekrandan açıkken aşağı çekip yenileme; tarayıcıda
            hiçbir şey çizmez, göstergede metin yok (K19) */}
        <AppMode />
      </div>
    </ParaKapsami>
  );
}
