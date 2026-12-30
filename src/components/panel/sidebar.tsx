"use client";

import { ChevronDown, Menu, Store, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { SPRING_PANEL } from "@/components/akmanos/lib/motion-ease";
import { AsilPosTile } from "@/components/brand";
import { useDil } from "@/components/dil/dil-saglayici";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import { actionFailure } from "@/components/ui/action-error";
import { PencereKapaninca } from "@/components/ui/pencere-kapandi";
import { BRANCH_FEATURE_IDS, featureInScope, kapsaminIsYeri, kapsamParaBirimi, kapsamSubeTipi } from "@/lib/branch-features";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { ALERTS_REFRESH_EVENT } from "@/lib/live-poll";
import { markaCereziMetni } from "@/lib/marka-cerez";
import { markaMetin } from "@/lib/marka-metin";
import { menuOzellikleri } from "@/lib/perakende/magaza-yetkileri";
import { homeFor } from "@/lib/roles";
import { uyariBaglami } from "@/lib/uyari/baglam";
import { canOpenFor, type KapsamKisisi } from "@/lib/yonetici-kapsami";
import { cn } from "@/lib/utils";
import { loadPanelNotifications, type PanelNotification } from "@/server/actions/notifications";
import { BRANCH_VIEW_HREF } from "@/lib/branch-view";
import { topBarBranchLabel, tumuMu, type BranchRow, type BranchScope } from "@/lib/branches";
import type { SearchEntry } from "@/server/data/search";

import { BottomNav, BottomNavSkeleton } from "./bottom-nav";
import { BranchPicker } from "./branch-picker";
import { IsYeriSaglayici } from "./is-yeri";
import { AlertCenter } from "./live/alert-center";
import { PanelSearch, SearchTrigger } from "./command-palette";
import { isSamePage, kapsamAgaci, mobileTitleFor, navAdi, navTreeFor, overdueCount, paletDilde, paletSayfalari, paraAgaci, screenFeatureOn, type NavItem } from "./nav";
import { NotificationMenu } from "./notifications";
import { PanelProfileMenu, type PanelUser } from "./profile-menu";
import { SidebarNav } from "./sidebar-nav";

type User = PanelUser;

const iconButton =
  "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-sunken text-foreground outline-none transition-colors hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50";

/** Zil listesi en çok bu kadar sürede bir, sekme yeniden görünür olunca tazelenir (PWA arka plandan dönünce) */
const ALERTS_STALE_MS = 60_000;

/**
 * Kitin uygulama kabuğu (DESIGN.md §4.2): gri sayfada 272px yüzen beyaz kenar çubuğu (20px köşe, kenarlardan 12px);
 * üstte logo ve zil, geniş ⌘K araması (hap), şube seçici, hap menü (etkin sayfa koyu hap), altta profil menüsü.
 * Yöneticide masaüstünde arama ve profil kenar çubuğunda değil, içeriğin sağ üstünde (top-actions.tsx); çekmecede
 * (telefon) ikisi de yerinde. İçerik sağda gri zeminde, kartlar beyaz.
 * Telefon ve tablette (lg altı): üstte 56px yapışkan çubuk (logo, sayfa başlığı, arama, zil), altta alt menü
 * (bottom-nav.tsx) ve "Tümü"yle açılan yaylı çekmece. Arama paleti tek örnektir; kenar çubuğu, çekmece ve üst çubuk
 * aynı paleti açar.
 */
interface BranchPick {
  scope: BranchScope;
  branches: readonly BranchRow[];
  /** Şubesi belirlenmiş personel: seçici kilitli */
  locked?: boolean;
  /**
   * Mağaza ekranlarında şubesiz kişi (yönetici değil, hesabında şube yok; KP-56, src/lib/perakende/magaza-yetkileri.ts ›
   * magazadaSubesiz): kenar çubuğunda, çekmecede, palette ve alt menüde mağaza öğesi yok. Kafenin öğeleri aynı
   */
  subesiz?: boolean;
  /** Şube seçiliyken firma kipindeki ekranların işareti ("3 ekran firma geneli · Hesabım"); yoksa null (src/lib/branch-view.ts) */
  companyWide?: string | null;
  /** Şubelerle sınırlı yönetici: "Tümü"nün altındaki satır ("Şubelerinizin toplamı"); öbür hesaplarda null */
  kapsamIpucu?: string | null;
}

/**
 * `assistant`: alt menüde panel asistanının sekmesi (yönetici ya da müdür ve asistan açıkken; panel düzeni sunucuda verir,
 * docs/ASISTAN.md; müdür AS1-6)
 */
export function Sidebar({
  user,
  kapsam = null,
  index = [],
  branch,
  assistant = false,
  marka = null,
}: {
  user: User;
  /** Şubelerle sınırlı yöneticinin şubeleri: menü, palet ve alt menü yalnız ona açık ekranlar (`canOpenFor`); kapsamsızda null */
  kapsam?: { subeKapsami: readonly string[] | null; anaIsletme: boolean } | null;
  index?: SearchEntry[];
  branch?: BranchPick;
  assistant?: boolean;
  /**
   * Mağazaya ya da yurt dışı şubesine bağlı hesap (src/lib/eposta-marka.ts › hesapMarkasiOf): başlıkta kafenin adı yerine
   * şubenin adı ve panelin kendi adı. `ad` null: hesabın birden çok şubesi var, yalnız panelin adı. Öbür hesaplarda null
   */
  marka?: { ad: string | null } | null;
}) {
  const dil = useDil();
  const metin = kabukMetin(dil);
  const markali = marka ? markaMetin(dil) : null;
  const anaSayfa = markali ? markali.anaSayfa(marka?.ad ?? markali.panelAdi) : metin.anaSayfa;
  const pathname = usePathname();
  const reduce = useReducedMotion();
  // Çekmece hangi sayfada açıldıysa yalnızca orada açık kalır; sayfa değişince kendiliğinden kapanır ve kapalı kalır:
  // adres değişince açıldığı yol da unutulur (denetim UI-04). Unutulmasaydı o sayfaya Geri tuşuyla ya da alt menüden
  // dönünce çekmece kendiliğinden yeniden açılırdı
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (openFor !== null && openFor !== pathname) setOpenFor(null);
  const mobileOpen = openFor === pathname;
  const [searchOpen, setSearchOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const navMenuRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  // Çekmeceyi açan düğme (alt menüdeki "Tümü" ya da personelin üst çubuktaki düğmesi): kapanınca odak ona döner
  const openerRef = useRef<HTMLElement | null>(null);

  // Kök hata sayfası (global-error.tsx) kabuğun yerine çizilir ve hesabı bilmez: markayı <html>'den okur. Çerez aynası önceden
  // çizilen "Sayfa bulunamadı" ekranı için (src/lib/marka-cerez.ts); başka hesabın bıraktığı kalmaz
  const markaVar = marka !== null;
  useEffect(() => {
    const cerez = markaCereziMetni(document.cookie ?? "", markaVar, globalThis.location?.protocol === "https:");
    if (cerez) document.cookie = cerez;
    if (!markaVar) return;
    document.documentElement.dataset.marka = "asil";
    return () => {
      delete document.documentElement.dataset.marka;
    };
  }, [markaVar]);

  // Uyarının "Kopyala" metnindeki rol ve şube satırı (src/lib/uyari/baglam.ts); şubenin adı yalnız tek şube seçiliyken
  const uyariSubesi = branch?.branches.find((b) => b.id === branch.scope)?.name ?? null;
  useEffect(() => uyariBaglami(user.role, uyariSubesi), [user.role, uyariSubesi]);

  // yönetici-kapsamı: sube menü kapsamAgaci ve canOpenFor ile süzülür
  const isAdmin = user.role === "admin";
  // Personelin ana sayfası girişteki açılış sayfasıyla aynı (src/lib/roles.ts)
  const home = homeFor(user.role);

  // Uyarılar kabuk açılınca yüklenir, zil her açıldığında arka planda tazelenir; masaüstü ve mobil zil aynı listeyi gösterir.
  // Okuma düşerse (ağ, sunucu, panel güncellendi) liste boş sayılmaz: zil "okunamadı" der, önceki liste kalır (E-49)
  const [alerts, setAlerts] = useState<PanelNotification[] | null>(null);
  const [alertsFailure, setAlertsFailure] = useState<"stale" | "failed" | null>(null);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const fetchedAt = useRef(0);
  // Okumaların sırası: şube değişince gelen yeni okuma, ondan önce başlamış eski okumanın yanıtıyla ezilmesin
  const alertsSeq = useRef(0);
  const refreshAlerts = useCallback(() => {
    const seq = ++alertsSeq.current;
    fetchedAt.current = Date.now();
    setAlertsLoading(true);
    loadPanelNotifications()
      .then((n) => {
        if (seq !== alertsSeq.current) return;
        setAlerts(n);
        setAlertsFailure(null);
      })
      .catch((e: unknown) => seq === alertsSeq.current && setAlertsFailure(actionFailure(e)))
      .finally(() => seq === alertsSeq.current && setAlertsLoading(false));
  }, []);
  useEffect(() => {
    let alive = true;
    const seq = ++alertsSeq.current;
    const current = () => alive && seq === alertsSeq.current;
    fetchedAt.current = Date.now();
    loadPanelNotifications()
      .then((n) => current() && setAlerts(n))
      .catch((e: unknown) => current() && setAlertsFailure(actionFailure(e)))
      .finally(() => current() && setAlertsLoading(false));
    // Telefonda panel çoğunlukla arka plandan geri açılır: görünür olunca (en çok dakikada bir) tazelenir
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - fetchedAt.current > ALERTS_STALE_MS) refreshAlerts();
    };
    document.addEventListener("visibilitychange", onVisible);
    // Onay bildirimi öndeki sekmeye geldi (sistem bildirimi çıkmadı): zil hemen tazelenir (alert-center.tsx)
    window.addEventListener(ALERTS_REFRESH_EVENT, refreshAlerts);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(ALERTS_REFRESH_EVENT, refreshAlerts);
    };
  }, [refreshAlerts]);

  // Şube değişince (seçici ya da ?sube= bağlantısı) zil ve alt menünün Ödemeler rozeti yeni kapsamı göstersin: sunucu
  // ödemeleri, komisyonu, kasayı ve kontrol listelerini seçili şubeye göre süzer (bulgu 89). İlk okuma yukarıda
  const branchScope = branch?.scope;
  const prevScope = useRef(branchScope);
  useEffect(() => {
    if (prevScope.current === branchScope) return;
    prevScope.current = branchScope;
    refreshAlerts();
  }, [branchScope, refreshAlerts]);

  // Ödemeler ekranında (ya da Bugün'ün ödeme kartında) ödenen kayıtlar alt menüdeki rozete yansısın: o ekrandan çıkınca
  // liste tazelenir
  const prevPath = useRef(pathname);
  useEffect(() => {
    const prev = prevPath.current;
    prevPath.current = pathname;
    if (
      prev !== pathname &&
      (prev.startsWith("/panel/hatirlaticilar") || prev.startsWith("/panel/onaylar") || prev.startsWith("/panel/receteler") || prev.startsWith("/panel/bugun"))
    )
      refreshAlerts();
  }, [pathname, refreshAlerts]);
  const overdue = overdueCount(alerts);

  // Seçili kapsamda açık şube özellikleri (karaoke, uygulama siparişi, garson çağır, yemek kartı; docs/SUBE.md › Şube
  // özellikleri): kapalı özelliğin ekranı kenar çubuğunda, çekmecede, alt menüde ve paletde yok. Mağaza ekranlarında
  // şubesiz kişide stok da yok sayılır: mağaza öğeleri hiçbir kapsamda görünmez (KP-56, menuOzellikleri). Şubelerle sınırlı
  // yöneticinin "Tümü"sünde de: mağaza ekranları tek mağaza seçilince açılır
  const features = branch ? menuOzellikleri(BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, branch.scope, branch.branches)), (branch.subesiz ?? false) || (!!kapsam && tumuMu(branch.scope))) : undefined;
  // Tek şube seçiliyken o şubenin tipi (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): perakende şubede kafeye, yabancı
  // şubede Türkiye'ye özel ekranlar yok. "Tümü"de ve kafe Türkiye şubesinde null ya da süzmeyen tip: ağaç bugünkü gibi. Şubelerle sınırlı
  // yöneticinin "Tümü"sünde ve online kanalında kendi şubelerinin tipi: kafesi yoksa kafe ekranları yok (sayfanın kapısıyla aynı)
  const tip = branch ? kapsamSubeTipi(branch.scope, branch.branches, !!kapsam) : null;
  // Aramanın ve uyarıların sözü (docs/DIL.md › Mağazanın sözü): mağazada kafeye özgü söz yok
  const isYeri = branch ? kapsaminIsYeri(branch.scope, branch.branches, !!kapsam) : "kafe";
  // Tek şube seçiliyken o şubenin para birimi (P3; src/lib/ekran-para.ts): Türk lirası olmayan şubede biçimleyiciye
  // geçmemiş para ekranları yok; tip de verilir: mağazada Bugün parasız, açık (KP-56). "Tümü"de ve Tuzla, Marina'da null ya
  // da TRY: ağaç, palet ve alt menü bugünkü gibi
  const para = branch ? kapsamParaBirimi(branch.scope, branch.branches, !!kapsam) : null;
  // Şubelerle sınırlı yönetici: ağaç, palet ve alt menü yalnız ona açık ekranlar (canOpenFor); kapsamsızda ağaç bugünkü gibi
  const kisi: KapsamKisisi | null = kapsam ? { role: user.role, ...kapsam } : null;
  const tree = kapsamAgaci(navTreeFor(user.role, features, tip), kisi);
  const agac = paraAgaci(tree, para, tip);
  const title = navAdi(mobileTitleFor(pathname, markali?.panelAdi), dil);
  // Telefonun üst çubuğunda görülen şube (tek şube açıkken yok)
  const barBranch = branch ? topBarBranchLabel(branch.scope, branch.branches) : null;
  const barAdi = barBranch === null || barBranch === kabukMetin.tr.sube.tumu ? metin.sube.tumu : barBranch;
  const allowed = (i: Pick<NavItem, "href" | "roles">) =>
    i.roles.includes(user.role) && screenFeatureOn(i.href, features, tip) && ekranParadaAcik(i.href, para, tip) && (!kisi || canOpenFor(kisi, i.href));
  // Zilin altındaki kısayollar da menünün ve paletin kuralıyla
  const ekranAcik = (href: string) => allowed({ href, roles: [user.role] });
  // Mağaza ekranları (KP-49) ayrı listeden aynı kapıyla: kafede ve "Tümü"de palet bugünkü gibi
  const pages = paletDilde(paletSayfalari(allowed), dil);
  // Paletin kayıt araması da (KP-10): tipte kapalı ekrana götüren kayıt (perakende şubede hammadde) yok. "Tümü"de ve kafe
  // Türkiye şubesinde süzmeyen tip: liste bugünkü gibi
  const records = tip ? index.filter((e) => screenFeatureOn(e.href, features, tip)) : index;

  const openDrawer = () => {
    openerRef.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    setOpenFor(pathname);
  };

  const closeDrawer = useCallback(() => {
    setOpenFor(null);
    const back = openerRef.current?.isConnected ? openerRef.current : (navMenuRef.current ?? menuButtonRef.current);
    back?.focus({ preventScroll: true });
  }, []);

  const openSearch = () => {
    // Çekmeceden açılırsa çekmece kapanır; palet sayfanın üstünde tek başına durur
    setOpenFor(null);
    setSearchOpen(true);
  };

  /** Kenar çubuğunun içeriği: masaüstünde sabit, mobilde çekmecenin içinde */
  const panel = (drawer: boolean) => (
    <aside
      data-component="sidebar"
      className={cn(
        "flex h-full min-h-0 w-full flex-col gap-5 bg-sidebar p-4 lg:rounded-[20px] lg:ring-1 lg:ring-card-line lg:ring-inset",
        drawer && "pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]",
      )}
    >
      <header className="flex shrink-0 items-center gap-2.5 px-1">
        <Link href={home} className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/50" aria-label={anaSayfa}>
          <AsilPosTile />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-base font-semibold tracking-tight text-foreground">{markali ? (marka?.ad ?? markali.panelAdi) : <>L&apos;Affogato</>}</span>
            {markali && !marka?.ad ? null : <span className="block truncate text-[11px] text-chart-muted">{markali ? markali.panelAdi : metin.yonetimPaneli}</span>}
          </span>
        </Link>
        {drawer ? (
          // Mobilde zil üst çubukta; çekmecede onun yerinde kapatma düğmesi durur
          <button
            ref={closeButtonRef}
            type="button"
            onClick={closeDrawer}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-sunken text-foreground outline-none transition-colors hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50"
            aria-label={metin.menuyuKapat}
          >
            <X className="size-[18px]" strokeWidth={1.75} aria-hidden />
          </button>
        ) : (
          <NotificationMenu items={alerts} failure={alertsFailure} loading={alertsLoading} onOpen={refreshAlerts} align="left" role={user.role} acik={ekranAcik} />
        )}
      </header>

      {/* Yöneticide masaüstünde arama sağ üstte (top-actions.tsx) */}
      {isAdmin && drawer ? (
        <div className="relative z-20 w-full shrink-0">
          <SearchTrigger onClick={openSearch} magaza={isYeri === "magaza"} />
        </div>
      ) : null}

      {branch ? <BranchPicker scope={branch.scope} branches={branch.branches} locked={branch.locked} companyWide={branch.companyWide ?? null} kapsamIpucu={branch.kapsamIpucu ?? null} /> : null}

      <SidebarNav items={agac} pathname={pathname} />

      {/* Profil menüsü: yöneticide masaüstünde sağ üstte (top-actions.tsx), çekmecede burada */}
      {!isAdmin || drawer ? (
        <footer className="relative z-20 shrink-0 border-t border-border pt-4">
          <PanelProfileMenu user={user} placement="top" align="start" className="w-full max-w-none" kafesiz={marka !== null} />
        </footer>
      ) : null}
    </aside>
  );

  // Çekmece açıkken: Esc kapatır (içinde açık profil menüsü varsa önce o kapanır), odak kapatma düğmesine gider;
  // Tab odağı çekmecenin içinde döndürür (arkadaki sayfaya kaçmaz)
  useEffect(() => {
    if (!mobileOpen) return;
    closeButtonRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const drawer = drawerRef.current;
      if (e.key === "Tab" && drawer) {
        const focusables = [...drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter(
          (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (!drawer.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (e.key !== "Escape") return;
      if (drawer?.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')) return;
      closeDrawer();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen, closeDrawer]);

  return (
    <>
      {/* Telefon ve tablet üst çubuğu: logo (ana sayfa), sayfa başlığı, arama ve zil (personelde menü düğmesi). Karaoke
          şeridi varken onun altında yapışır (--alarm-h, globals.css). Zil açıkken sayfanın yüzen düğmelerinin (z-30)
          üstüne çıkar: listenin alt bağlantıları "Yeni" düğmesinin altında kalmaz; çekmece (z-40/50) yine üstte */}
      {/* data-mobile-top: telefonda asistanın tam ekran sayfası açıkken etkisiz (inert) yapılır (panel-assistant.tsx) */}
      <header className="no-print sticky top-(--alarm-h) z-30 flex h-14 items-center gap-1.5 border-b border-line bg-sidebar/90 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(0.625rem,env(safe-area-inset-left))] backdrop-blur-md has-[[data-component=notification-dropdown][data-open]]:z-[35] lg:hidden" data-mobile-top>
        <Link
          href={home}
          className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          aria-label={anaSayfa}
        >
          <AsilPosTile className="size-8 rounded-[7px]" />
        </Link>
        {/* Sayfa başlığı ve altında görülen şube (birden çok şube açıkken; docs/SUBE.md › Telefonda üst çubuk). Seçici
            çekmecede: şubeye dokununca çekmece açılır; şubesi kilitli personelde yalnız ad */}
        <div className="flex min-w-0 flex-1 flex-col justify-center pl-0.5">
          <p className="truncate text-[15px] leading-5 font-semibold tracking-tight text-foreground">{title}</p>
          {barBranch ? (
            branch?.locked ? (
              <p className="flex min-w-0 items-center gap-1 text-xs leading-4 text-ink-mute" data-top-branch>
                <Store className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="sr-only">{metin.sube.etiket} </span>
                <span className="truncate">{barAdi}</span>
              </p>
            ) : (
              <button
                type="button"
                onClick={openDrawer}
                data-top-branch
                className="-my-1 flex min-w-0 cursor-pointer items-center gap-1 self-start rounded-md py-1 text-xs leading-4 text-ink-mute outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50"
                aria-label={metin.sube.degistir(barAdi)}
                aria-haspopup="dialog"
              >
                <Store className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="truncate">{barAdi}</span>
                <ChevronDown className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
              </button>
            )
          ) : null}
          {/* Şube seçiliyken firma geneline alınmış ekranlar: tercih hesaba kalıcı yazıldığı için görünür işaret (Hesabım) */}
          {barBranch && branch?.companyWide ? (
            <Link href={BRANCH_VIEW_HREF} className="truncate text-xs leading-4 text-ink-mute underline-offset-2 outline-none hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-accent/50" data-top-company-wide>
              {branch.companyWide}
            </Link>
          ) : null}
        </div>
        {isAdmin ? (
          <>
            <SearchTrigger compact onClick={openSearch} />
            <NotificationMenu items={alerts} failure={alertsFailure} loading={alertsLoading} onOpen={refreshAlerts} align="right" variant="bar" role={user.role} acik={ekranAcik} />
          </>
        ) : (
          <>
            <NotificationMenu items={alerts} failure={alertsFailure} loading={alertsLoading} onOpen={refreshAlerts} align="right" variant="bar" role={user.role} acik={ekranAcik} />
            <button
              ref={menuButtonRef}
              type="button"
              onClick={openDrawer}
              className={iconButton}
              aria-label={metin.menuyuAc}
              aria-expanded={mobileOpen}
              aria-haspopup="dialog"
            >
              <Menu className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
          </>
        )}
      </header>

      {/* Masaüstü kenar çubuğu: sayfanın 12px içinde yüzen 272px kap (kit). Zil açıkken karaoke şeridinin (z-70)
          üstüne çıkar: açılan pencere kenar çubuğundan sağa taşar, "Tümünü okundu say" şeridin altında kalmasın */}
      <div className="no-print fixed top-[calc(var(--alarm-h)+0.75rem)] bottom-3 left-3 z-30 hidden w-[272px] has-[[data-component=notification-dropdown][data-open]]:z-[75] lg:block">
        {panel(false)}
      </div>

      {/* Mobil çekmece. Kapanırken (perde solarken, çekmece kayarken) dokunuş almaz: arkadaki sayfaya ve alt menüye
          ilk dokunuş perdeye gidip boşa gitmesin. Kapanırken yeniden açılırsa dokunuşlar geri gelir. */}
      <AnimatePresence>
        {mobileOpen ? (
          <>
            <motion.button
              type="button"
              aria-label={metin.menuyuKapat}
              tabIndex={-1}
              data-scroll-lock
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1, pointerEvents: "auto" }}
              exit={reduce ? undefined : { opacity: 0, pointerEvents: "none" }}
              transition={reduce ? { duration: 0 } : SPRING_PANEL}
              className="fixed inset-0 z-40 bg-foreground/20 lg:hidden dark:bg-black/60"
              onClick={closeDrawer}
            />
            <motion.div
              ref={drawerRef}
              // Başka bir ekranın bağlantısı: çekmece geçiş bitene dek açık kalır (dokunulan satırda bekleme halkası),
              // adres değişince kendiliğinden kapanır (mobileOpen); kapanma gezinmeyi kesmez. Bulunulan ekranın
              // bağlantısında adres değişmeyeceği için hemen kapanır.
              onClickCapture={(e) => {
                const link = (e.target as Element).closest("a[href]");
                if (link && !link.getAttribute("target") && isSamePage(link.getAttribute("href"), pathname)) setOpenFor(null);
              }}
              initial={reduce ? false : { x: "-100%" }}
              animate={{ x: 0, pointerEvents: "auto" }}
              exit={reduce ? undefined : { x: "-100%", pointerEvents: "none" }}
              transition={reduce ? { duration: 0 } : SPRING_PANEL}
              className="fixed top-(--alarm-h) bottom-0 left-0 z-50 flex w-[min(calc(100%-3rem),20rem)] shadow-[0_12px_40px_rgba(0,0,0,0.18)] lg:hidden"
              role="dialog"
              aria-modal="true"
              aria-label={metin.menu}
            >
              <PencereKapaninca />
              {panel(true)}
            </motion.div>
          </>
        ) : null}
      </AnimatePresence>

      <BottomNav
        role={user.role}
        kapsam={kisi}
        pathname={pathname}
        overdue={overdue}
        menuOpen={mobileOpen}
        onMenu={openDrawer}
        menuButtonRef={navMenuRef}
        assistant={(isAdmin || user.role === "manager") && assistant}
        features={features}
        tip={tip}
        para={para}
      />

      <IsYeriSaglayici deger={isYeri}>
        <AlertCenter role={user.role} userId={user.id} branchScope={branch?.scope ?? null} />
      </IsYeriSaglayici>

      {isAdmin ? <PanelSearch pages={pages} index={records} open={searchOpen} onOpenChange={setSearchOpen} hideTrigger magaza={isYeri === "magaza"} /> : null}
    </>
  );
}

export function SidebarSkeleton() {
  return (
    <>
      <header className="sticky top-0 z-30 h-14 border-b border-line bg-sidebar lg:hidden" />
      <aside className="fixed top-3 bottom-3 left-3 z-30 hidden w-[272px] rounded-[20px] bg-sidebar lg:block" />
      <BottomNavSkeleton />
    </>
  );
}
