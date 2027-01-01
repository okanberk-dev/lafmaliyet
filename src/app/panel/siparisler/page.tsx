import { and, eq, isNotNull } from "drizzle-orm";
import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { FeatureOff } from "@/components/panel/feature-off";
import { DeviceAlerts } from "@/components/panel/live/device-alerts";
import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { buttonClass } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { featureBranches, featureInScope, siparisSubeleri, siteScopeVisible, siteSubeleri } from "@/lib/branch-features";
import { siteWideBadge } from "@/lib/branch-view";
import { tillBranches } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { adminActor, realRoleOf } from "@/lib/roles";
import { siparisMetin } from "@/lib/site-orders/siparis-metin";
import { acikAdres, isletmeDuzeyi, kapsamliMi } from "@/lib/yonetici-kapsami";
import { requireCan } from "@/server/auth/dal";
import { branchScope } from "@/server/branch-scope";
import { listBranchesTam } from "@/server/branches";
import { loadSoldOut } from "@/server/data/menu-status";
import { getDb, schema as s } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { siteLinkSecret, siteUrl } from "@/server/site-link";

import { OrdersBoard, OrdersRefreshButton } from "./orders-board";
import { SoldOutCard } from "./sold-out-card";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => siparisMetin(dil).siparisler);
// Siparişin aşama düğmesi, masa çağrısının "Gördüm"ü ve Tükenenler'in düğmeleri bu sayfanın sunucu eylemleriyle siteye
// gider (en çok 8 saniye), ardından listeyi siteden yeniden çeker (en çok 8 saniye daha): varsayılan 300 sn yeter. `maxDuration`
// bilerek yok (panel/vardiya/page.tsx): kendi süresi olan sayfa seyrek açılınca hep soğuk başlar

/** Sitenin kendi sipariş paneli (iade, iptal ve geçmiş orada) */
const siteOrdersUrl = () => `${siteUrl()}/admin/siparisler`;

/**
 * Başlık iki rolde: bağlam satırı rolün ağacından (yöneticide "Kafe"; personelde üst düzey ekran, satır yok). Eylemler:
 * sitenin sipariş panelini yeni sekmede açan "laffogato.net'te aç" ve siteyi hemen yeniden çektiren "Yenile"
 */
function SiparislerHeader({ role, refresh, site = true, dil = "tr" }: { role: "admin" | "staff"; refresh?: ReactNode; site?: boolean; dil?: Dil }) {
  const m = siparisMetin(dil);
  // Sitesiz şube seçiliyken (Ş-E9, DS-1) açıklamada site sözü ve sitenin paneline düğme yok
  if (!site) return <PageHeader title={m.siparisler} path="/panel/siparisler" role={role} dil={dil} description={m.kafeSiparisleriVeMasa} />;
  return (
    <PageHeader
      title={m.siparisler}
      path="/panel/siparisler"
      role={role}
      dil={dil}
      description={m.laffogatoNetTenUygulama}
      actions={
        <>
          <a href={siteOrdersUrl()} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")} title={m.siteninSiparisPaneliniYeni}>
            {m.laffogatoNetTeAc} <ExternalLink size={13} aria-hidden="true" />
          </a>
          {refresh}
        </>
      }
    />
  );
}

export default function SiparislerPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  const m = siparisMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <SiparislerHeader role="staff" dil={dil} />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <EkranKapisi path="/panel/siparisler" baslik={<PageHeader title={m.siparisler} path="/panel/siparisler" dil={dil} description={m.laffogatoNetTenUygulama} />}>
        <SiparislerContent />
      </EkranKapisi>
    </Suspense>
  );
}

async function SiparislerContent() {
  const dil = await istekDili();
  const m = siparisMetin(dil);
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Ş-E9 (DS-1): sitesiz şube seçiliyken siparişler, masa çağrıları ve Tükenenler (hepsi sitenin) yok; site sözü geçmeden
  // "bu şubede kullanılmıyor" ve özelliğin açık olduğu şubeler. Siteye hiç istek gitmez. Tuzla, Marina ve "Tümü" bugünkü gibi
  const scoped = await branchScope();
  if (!siteScopeVisible(scoped.scope, scoped.branches)) {
    // Açık olduğu şubeler: yalnız siteye bağlı olanlar (sitesiz şubede garson ya da sipariş açılmış olsa da çalışmaz)
    const acik = siparisSubeleri(scoped.branches);
    return (
      <>
        <SiparislerHeader role={user.role} site={false} dil={dil} />
        {/* // yönetici-kapsamı: sube görünüm düzeyi */}
        <FeatureOff dil={dil} title={m.siparislerBuSubedeKullanilmiyor} path="/panel/siparisler" on={acik} locked={scoped.locked} admin={user.role === "admin"} />
      </>
    );
  }
  const configured = Boolean(siteLinkSecret());
  const now = new Date().getTime();
  // Sipariş satırının reçetesi: laffogato.net menüsüne bağlı ürünler (kalem + yuva → ürün adı; reçete defterinde aranır)
  const [linked, soldOut] = await Promise.all([
    getDb()
      .select({ name: s.products.name, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot })
      .from(s.products)
      .where(and(isNotNull(s.products.siteMenuId), eq(s.products.active, true))),
    // Tükenenler kartı (dalga 10 §2.1; 22 Kasım 2026'da Karaoke ekranından buraya taşındı): site bağlantısı yoksa kart
    // yok; okunamazsa kart çizilmez, ekran açılır
    loadSoldOut().catch((e: unknown) => {
      console.error("[tukendi] kart", e);
      return null;
    }),
  ]);
  // Tükendi bütün şubelerde kapanır (sitede şube başına durum yok): birden çok şube açıkken pencere söyler, şubesine
  // kilitli personel onaylar (şube kapsamı C P1-7)
  const view = scoped;
  const branchNames = tillBranches(siteSubeleri(view.branches)).map((b) => b.name);
  // Şubelerle sınırlı yönetici: görmediği, siteye bağlı açık şubelerin yalnız sayısı sorulur; adları sayfaya gitmez
  // yönetici-kapsamı: tam-kutuk site şubeyi göndermez, Tükendi görmediği şubede de kapatır; yalnız sayı
  const gizliSube = kapsamliMi(user) ? siteSubeleri(await listBranchesTam()).filter((b) => !view.branches.some((x) => x.id === b.id)).length : 0;
  const baskaSube = gizliSube > 0;
  const locked = baskaSube || (view.locked && branchNames.length > 1);
  // Şube özellikleri (docs/SUBE.md › Şube özellikleri; şube kapsamı C P1-8): uygulama siparişi ve garson çağır seçili
  // şubede kullanılmıyorsa liste gelmez (canlı uç süzer); ikisi de kapalıysa bar ekranı yerine "Bu şubede kullanılmıyor".
  // Tükenenler kartı kalır: Tükendi sitenin menüsünde, bütün şubelerde
  const ordersHere = featureInScope("siparis", view.scope, view.branches);
  const callsHere = featureInScope("garson", view.scope, view.branches);
  const on = [...featureBranches(view.branches, "siparis"), ...featureBranches(view.branches, "garson")].filter((b, i, all) => all.findIndex((x) => x.id === b.id) === i);
  // Site siparişin, çağrının ve Tükendi'nin şubesini göndermiyor (şube ayrımı parça 6; sözleşme): tek şube seçiliyken
  // kartlar "Bütün şubeler" rozetiyle (site değişene kadar)
  const siteWide = siteWideBadge(view.scope, view.branches.filter((b) => b.active).length + gizliSube, dil, baskaSube);
  // Reçete defteri şubelerle sınırlı yöneticiye kapalıysa satırlarda reçete bağlantısı da yok (öbür hesaplarda bugünkü gibi)
  const receteAcik = !kapsamliMi(user) || acikAdres(user, "/panel/receteler") !== null;
  const recipes = Object.fromEntries((receteAcik ? linked : []).filter((p) => p.siteMenuId && p.siteMenuSlot).map((p) => [`${p.siteMenuId}|${p.siteMenuSlot}`, p.name]));
  return (
    <>
      <SiparislerHeader role={user.role} refresh={<OrdersRefreshButton role={user.role} configured={configured} />} dil={dil} />
      <div className="space-y-6">
        {/* Bağlantı sunucunun ayarı, sayfayla gelir: canlı bölge değil. Kurulum talimatı yalnız yöneticide */}
        {!configured ? (
          // yönetici-kapsamı: sube görünüm düzeyi
          user.role === "admin" ? (
            <Notice
              tone="neutral"
              title={m.siteBaglantisiKurulmadiUygulama}
              action={<NoticeLink href="/panel/ayarlar">{m.ayarlar}</NoticeLink>}
              tech={m.ikiProjeyeLaffogatoNet}
            />
          ) : (
            <Notice tone="neutral" title={m.siteBagliDegilSiparis} text={m.yoneticiyeHaberVerin} />
          )
        ) : null}
        {ordersHere || callsHere ? (
          <OrdersBoard role={user.role} siteBase={siteUrl()} recipes={recipes} serverNow={now} ordersOff={ordersHere ? null : m.uygulamaSiparisleriBuSubede} siteWide={siteWide} />
        ) : (
          // yönetici-kapsamı: sube görünüm düzeyi
          <FeatureOff dil={dil} title={m.siparislerBuSubedeKullanilmiyor} path="/panel/siparisler" on={on} locked={view.locked} admin={user.role === "admin"} />
        )}
        {soldOut?.configured ? <SoldOutCard role={isletmeDuzeyi(user)} entries={soldOut.entries} serverNow={now} branches={branchNames} baskaSube={baskaSube} lockedStaff={locked} siteWide={siteWide} /> : null}
        <div className="max-w-xl">
          {/* Karaoke alarmlarının satırları yalnız karaoke bu kapsamda açıkken (şube özelliği). Rol gerçeği: müdür "Onay
              bildirimleri"ni görsün (sayfanın düzeyinde "staff" sayılır) */}
          <DeviceAlerts role={realRoleOf(user)} karaoke={featureInScope("karaoke", view.scope, view.branches)} />
        </div>
      </div>
    </>
  );
}
