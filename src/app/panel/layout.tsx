import type { Metadata } from "next";
import { Suspense } from "react";

// Arc UI belirteçleri yalnız `.arc` kabının içinde (src/components/arc/README.md)
import "@/components/arc/foundation.css";
import { DilKoku } from "@/components/dil/dil-koku";
import { DilSorusu } from "@/components/dil/dil-sorusu-sunucu";
import { AppMode } from "@/components/panel/app-mode";
import { PanelAssistantGate } from "@/components/panel/assistant/assistant-gate";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import { Sidebar, SidebarSkeleton } from "@/components/panel/sidebar";
import { TopActions } from "@/components/panel/top-actions";
import { SPLASH_IMAGES } from "@/lib/app-splash";
import { assistantEnabled } from "@/lib/assistant/protocol";
import { kapsamParaBirimi } from "@/lib/branch-features";
import { istemciSecimi, yabanciParaKapsami } from "@/lib/branches";
import { anaParaBiriminde, ekranParadaAcik } from "@/lib/ekran-para";
import { hesapMarkasiOf } from "@/lib/eposta-marka";
import { kabukSubeleri, magazadaSubesiz } from "@/lib/perakende/magaza-yetkileri";
import { canOpenFor, KAPSAM_METINLERI, kapsamliMi, yuzeyAcik } from "@/lib/yonetici-kapsami";
import type { PanelUser } from "@/components/panel/profile-menu";
import { kanalAcik } from "@/server/ai/asistan-kanali";
import { requireUser, type CurrentUser } from "@/server/auth/dal";
import { companyWideScreens } from "@/lib/branch-view";
import { branchScope, userBranchView } from "@/server/branch-scope";
import { loadSearchIndex } from "@/server/data/search";
import { istekDili } from "@/server/dil";
import { sayfaIsYeri } from "@/server/ekran-tipi";

export const metadata: Metadata = {
  // Türkçe sayfaların kalıbı; çevrilmiş sayfa başlığını kendi dilinde tam verir (sayfaBasligi, src/server/dil.ts)
  // dil-sabit: Türkçe kalıp; çevrilmiş sayfa bunu kullanmaz
  title: { default: "Asil yönetim paneli", template: "%s · Asil yönetim paneli" },
  robots: { index: false, follow: false },
  // Kökteki ayarlar (src/app/layout.tsx) ve iPhone / iPad açılış ekranları (src/lib/app-splash.ts): ana ekrandan
  // açılınca beyaz boş kare yerine AsilPOS karosu. Next alt düzende appleWebApp'i bütün olarak değiştirir: üçü tekrar
  // dil-sabit: ana ekrandaki uygulamanın adı
  appleWebApp: { capable: true, title: "Asil panel", statusBarStyle: "default", startupImage: SPLASH_IMAGES },
};

async function SidebarWithUser() {
  // Kabuk her sayfanın parçası (kapsam dışı sayfası dahil): şubelerle sınırlı yönetici için "kendi" sınıfında
  const user = await requireUser("kendi");
  const kapsamli = kapsamliMi(user);
  const dil = await istekDili();
  const [records, branch, prefs] = await Promise.all([
    // Komut paletinin kayıt dizini işletme genelidir (ürünler, tedarikçiler): kapsamlı yöneticide yalnız `anaIsletme` ile
    // yönetici-kapsamı: isletme kayıt dizini
    user.role === "admin" && yuzeyAcik(user, "isletme") ? loadSearchIndex() : Promise.resolve([]),
    branchScope(),
    userBranchView(),
  ]);
  // Paletin kayıt araması şubenin para biriminde kapalı ekrana götürmez (P3; src/lib/ekran-para.ts: Türk lirası olmayan
  // şubede ürün kartı ve cari yok); "Tümü"de ve Tuzla, Marina'da liste olduğu gibi (aynı dizi). Tipe göre süzme kenar
  // çubuğunda (KP-10)
  const para = kapsamParaBirimi(branch.scope, branch.branches, kapsamli);
  const index = anaParaBiriminde(para) ? records : records.filter((e) => ekranParadaAcik(e.href, para));
  // Şube seçiliyken firma kipine alınmış alanların ekranları: seçicinin altında işaret (şube ayrımı 3, 2 Aralık 2026);
  // çipteki düğme tercihi hesaba kalıcı yazıyor, işaret bunun görünür izi. Şubenin para biriminde kapalı ekran sayılmaz (P3):
  // Türk lirası olmayan şubede firma kipindeki ekranların hepsi kapalı, işaret çıkmaz
  const firmaGeneli = companyWideScreens({
      scope: branch.scope,
      activeBranches: branch.branches.filter((b) => b.active).length,
      role: user.role,
      locked: branch.locked || user.role === "manager",
      prefs,
      yabanci: yabanciParaKapsami(branch.scope, branch.branches),
    }).filter((p) => ekranParadaAcik(p, para) && canOpenFor(user, p)).length;
  const companyWide = firmaGeneli ? kabukMetin(dil).sube.firmaGeneli(firmaGeneli) : null;
  // Mağaza ekranlarında şubesiz kişi (KP-56): menüde mağaza öğesi yok; kilitsiz personelin seçicisi mağaza ve yurt dışı
  // şubesini göstermez (seçim de onları kabul etmez: src/server/branch-scope.ts). Kafe şubesine kilitli müdür ve personelin
  // sayfa verisinde de o şubeler yok; yöneticide liste aynı
  const subesiz = magazadaSubesiz(user);
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): seçici yalnız kendi şubeleri; "Tümü" şubelerinin toplamıdır (ipucu), tek
  // şubeli kapsamda seçici yerine şubenin adı. İstemciye küme belirteci değil "hepsi" gider
  const branches = kabukSubeleri(branch.branches, user, branch.locked ? branch.scope : null);
  // Hesabın markası (src/lib/eposta-marka.ts; e-postayla aynı kural): seçime değil hesabın bağlı olduğu şubeye bakar
  const kendi = user.branchId ?? (user.subeKapsami?.length === 1 ? user.subeKapsami[0] : null);
  const marka = hesapMarkasiOf(branch.branches, user) === "asil" ? { ad: branch.branches.find((b) => b.id === kendi)?.name ?? null } : null;
  return (
    <Sidebar
      marka={marka}
      user={{ id: user.id, name: user.name, email: user.email, role: user.role, ...kabukIsareti(user) }}
      kapsam={kapsamli ? { subeKapsami: user.subeKapsami, anaIsletme: user.anaIsletme } : null}
      index={index}
      branch={{ scope: istemciSecimi(branch.scope), branches, locked: branch.locked, companyWide, subesiz, kapsamIpucu: kapsamli ? KAPSAM_METINLERI(dil).TUMU_IPUCU : null }}
      // Telefonda alt menünün "Asistan" sekmesi: asistanın kapısıyla aynı koşul (yönetici ya da müdür, ASISTAN_KAPALI değil,
      // şubelerle sınırlı yöneticide yazılı kanal açık: kanalAcik)
      // yönetici-kapsamı: sube asistan sekmesi
      assistant={(user.role === "admin" || user.role === "manager") && assistantEnabled() && (await kanalAcik("yazili", user))}
    />
  );
}

/** Kabuğun önceden çizilen bölümünde dile bağlı metin durmaz (docs/DIL.md › Çizim kuralları): istek anında, aynı yerde */
async function IcerigeGec() {
  return (
    <a
      href="#icerik"
      className="no-print sr-only in-data-[assistant=sheet]:hidden focus:not-sr-only focus:fixed focus:top-[calc(var(--alarm-h)+0.75rem)] focus:left-3 focus:z-[70] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-on-solid"
    >
      {kabukMetin(await istekDili()).icerigeGec}
    </a>
  );
}

/** Yöneticinin masaüstündeki sağ üst köşesi (arama ve profil; top-actions.tsx). Personelde boş */
async function TopActionsWithUser() {
  const user = await requireUser("kendi");
  return (
    <DilKoku>
      <TopActions user={{ id: user.id, name: user.name, email: user.email, role: user.role, ...kabukIsareti(user) }} magaza={(await sayfaIsYeri()) === "magaza"} />
    </DilKoku>
  );
}

/** Giriş sayfasında dil düğmesini kullanan kişiye bir kez (docs/DIL.md) */
async function KisininDilSorusu() {
  return <DilSorusu kisi={await requireUser("kendi")} />;
}

/** İşletme geneli onun olmayan, şubelerle sınırlı yöneticinin işareti (profil menüsü); öbür herkeste alan yok */
function kabukIsareti(user: CurrentUser): Pick<PanelUser, "isletme"> {
  return yuzeyAcik(user, "isletme") ? {} : { isletme: false };
}

/**
 * Kitin uygulama kabuğu (DESIGN.md §4): gri sayfa, solda 272px yüzen beyaz kenar çubuğu (kenarlardan 12px), sağda
 * içerik 32px kenar boşluğuyla, kartlar beyaz. Telefon ve tablette (lg altı) üstte yapışkan çubuk, altta alt menü;
 * içeriğin altında alt menü kadar boşluk bırakılır (globals.css, --mobile-nav-space).
 */
export default function PanelLayout({ children }: LayoutProps<"/panel">) {
  // Para birimi sağlayıcısı kabukta YOK (P5; docs/PARA-BICIMI.md): Next gezinmede düzeni yeniden çizmez, kabuktaki değer
  // eski şubede kalırdı. Para birimine hazır sayfa kendi içeriğini SayfaParasi ile sarar; zil ve asistan tutarı kendi
  // eylemlerinde seciliPara() ile üretir
  return (
    <div data-component="app-shell" className="min-h-dvh bg-background text-foreground lg:pl-[284px]">
      {/* Klavyeyle gezinenler için: menüyü atlayıp doğrudan sayfa içeriğine. Karaoke şeridi varken onun altında
          görünür (--alarm-h, globals.css). Telefonda asistanın sayfası açıkken yok (içerik etkisiz; panel-assistant.tsx) */}
      <Suspense fallback={null}>
        <IcerigeGec />
      </Suspense>
      <Suspense fallback={<SidebarSkeleton />}>
        <DilKoku kok="oturum">
          <SidebarWithUser />
        </DilKoku>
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
          <Suspense fallback={null}>
            <KisininDilSorusu />
          </Suspense>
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
  );
}
