import { desc, sql } from "drizzle-orm";
import { ChevronRight, ExternalLink, FileSpreadsheet, Globe, HardDriveDownload, Users } from "lucide-react";
import type { Metadata } from "next";
import { after } from "next/server";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { KapaliDosya } from "@/components/panel/kapali-dosya";
import { PageHeader } from "@/components/panel/page-header";
import { EkranBasligi, EkranKapisi } from "@/components/panel/tip-kapisi";
import { Badge } from "@/components/ui/badge";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { InfoTip, Skeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { ALL_BRANCHES, BRANCH_PARAM, tumuMu, type BranchRow, type BranchScope } from "@/lib/branches";
import { AUTO_BACKUP_KEEP, AUTO_BACKUP_KEEP_WEEKS, storedBackupLabel } from "@/lib/backup/auto";
import { backupCardSummary, backupDue, lastBackupText, sizeText } from "@/lib/backup/format";
import { pendingRulesNotices, rulesFor } from "@/lib/bordro/rules";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { payrollEffectText, sgkEmployerOverride, sgkEmployerRule } from "@/lib/bordro/settings";
import { asilposCardView } from "@/lib/pos-cards";
import { todayTR } from "@/lib/reminders";
import { currentMonthTR, shiftMonth, type Model } from "@/lib/calc/engine";
import { dateTimeTR } from "@/lib/format";
import { missedPingShown } from "@/lib/site-orders/follow";
import { dayLabeler, logBranchLabeler, logEntryOf } from "@/lib/islem-gecmisi";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import { formatPanelVersion, PANEL_VERSION, panelCommit } from "@/lib/version";
import { kapsamliMi, SUBELERIMIN_HEPSI } from "@/lib/yonetici-kapsami";
import { requireAdmin, type CurrentUser } from "@/server/auth/dal";
import { appUrl } from "@/server/auth/tokens";
import { areaScope, branchWhereWithShared, currentBranchScope, selectedBranchRow } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadAutoBackupInfo, type AutoBackupInfo } from "@/server/backup/auto";
import { loadBackupInfo } from "@/server/backup/state";
import { loadPayrollSettings } from "@/server/data/bordro";
import { islemHesaplari, islemKosulu } from "@/server/data/islem-gecmisi";
import { loadSirketAyari } from "@/server/data/vergi";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";
import { kapsamliKisiOf, satirGorunur } from "@/server/kapsam-kosulu";
import { CALC_VERSION_KEY, versionsOf } from "@/lib/month-settings";
import { loadEffectiveMonths, monthChangeRows, monthValuesOf } from "@/server/month-settings-view";
import { readSyncState, syncKaraoke } from "@/server/karaoke/sync";
import { siteLinkSecret, siteUrl } from "@/server/site-link";
import { readMenuSyncState, syncSiteMenu } from "@/server/site-menu/sync";
import { readOrdersState, syncSiteOrders } from "@/server/site-orders/sync";
import { readSalesState, syncSiteSales } from "@/server/site-sales/sync";

import { AppearanceCard } from "./appearance-card";
import { AsistanCard } from "./asistan-card";
import { CalcVersionCard } from "./calc-version-card";
import { BackupDownload, StoredBackupList } from "./backup-client";
import { BackfillCard } from "./backfill-card";
import { BranchSettingsLinkCard } from "./branch-settings-card";
import { DatabaseCard } from "./database-card";
import { ErrorLogCard } from "./errors-card";
import { sgkSettledMonths } from "../giderler/history-text";
import { impactData } from "./impact";
import { IngredientListCards } from "./ingredient-lists-card";
import { InvoiceCategoriesCard } from "./invoice-categories-card";
import { JobsCard } from "./jobs-card";
import { AsilposCard } from "./asilpos-card";
import { PackageCard } from "./package-card";
import { PayrollSettingsCard } from "./payroll-settings-card";
import { SirketTipiCard } from "./sirket-tipi-card";
import { ClosedPeriodCard } from "./period-card";
import { PhotoReadingCard } from "./photo-card";
import { SectionCard } from "./section-card";
import { SettingsNav } from "./section-nav";
import { SiteLinksTest } from "./site-links-test";
import { ISLETME_BOLUMLERI, SETTINGS_SECTIONS, SINIRLIYA_KAPALI_BOLUMLER } from "./sections";
import { MonthChangesCard } from "./month-history";
import { GecisGunuYolu } from "./gecis-gunu-yolu";
import { ActivityLog, CategoriesEditor, SettingsForm } from "./settings-client";
import { StockValuationCard, type ValuationRow } from "./stock-valuation";

export const metadata: Metadata = { title: "Ayarlar" };
// Sayfanın sunucu eylemleri (site eşitlemeleri, yedek) 60 sn'ye kadar bekleyebilir
export const maxDuration = 60;

export default function SettingsPage() {
  const baslik = (
    <PageHeader
      title="Ayarlar"
      path="/panel/ayarlar"
      description="Oranlar, ölçüler ve bağlantılar; değiştirince etkisi hemen altta görünür."
      more="Kaydet'e basınca bütün hesaplar güncellenir."
    />
  );
  return (
    <>
      <Suspense fallback={baslik}>
        <EkranBasligi path="/panel/ayarlar">{baslik}</EkranBasligi>
      </Suspense>
      <Suspense fallback={<SettingsSkeleton />}>
        <EkranKapisi path="/panel/ayarlar" ek={<GecisGunuYolu />}>
          <SettingsContent />
        </EkranKapisi>
      </Suspense>
    </>
  );
}

/**
 * Geniş ekranda solda bölüm gezinmesi, sağda kartlar; tablette gezinme üstte şerit olur; telefonda şerit yok,
 * bölümler akordeon (section-card.tsx).
 * Kaydedilmemiş değişiklik varken (form `data-dirty`) alttaki yüzen kaydet çubuğu son kartı örtmesin diye boşluk bırakılır.
 */
function SettingsLayout({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  return (
    <div className="xl:grid xl:grid-cols-[13.5rem_minmax(0,1fr)] xl:gap-8">
      {nav}
      <div className="@container min-w-0 space-y-4 has-[[data-dirty]]:pb-28 lg:space-y-6">{children}</div>
    </div>
  );
}

/** Kendi okumasını bekleyen kart(lar)ın yükleme sınırı: yerinde kart yüksekliğinde iskelet */
function CardSlot({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Skeleton className="h-40 rounded-card max-sm:h-20" aria-hidden="true" />}>{children}</Suspense>;
}

function SettingsSkeleton() {
  return (
    <SettingsLayout
      nav={
        <>
          <div className="mb-4 flex gap-1 overflow-hidden max-sm:hidden xl:hidden">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-28 shrink-0 rounded-full" />
            ))}
          </div>
          <div className="hidden space-y-2 rounded-card bg-panel p-3 xl:block" aria-hidden="true">
            {SETTINGS_SECTIONS.map((sec) => (
              <div key={sec.id} className="h-11 animate-pulse rounded-lg bg-surface/70" />
            ))}
          </div>
        </>
      }
    >
      {/* Telefonda bölümler kapalı akordeon satırları olarak gelir: iskelet de o yükseklikte */}
      <div className="space-y-4 lg:space-y-6" aria-busy="true" aria-label="Yükleniyor">
        <Skeleton className="h-28 rounded-card max-sm:h-20" />
        {["h-64", "h-72", "h-56", "h-72"].map((h, i) => (
          <Skeleton key={i} className={`${h} rounded-card max-sm:h-20`} />
        ))}
      </div>
    </SettingsLayout>
  );
}

/**
 * Kullanıcı yönetimi ayrı sayfada; Ayarlar'da en üstte görünür bir giriş kartı (sahibi orada arıyor). Telefonda
 * öteki bölümlerle aynı satır, dokununca doğrudan Kullanıcılar ekranı açılır.
 */
function UsersLinkCard() {
  return (
    <SectionCard
      id="kullanicilar"
      href="/panel/kullanicilar"
      icon={<Users />}
      title="Kullanıcılar & roller"
      summary="Kullanıcı ekle, parola, iki adımlı doğrulama"
      description="Kullanıcı ekle, parola, iki adımlı doğrulama."
      actions={
        <ButtonLink href="/panel/kullanicilar" variant="dark">
          Kullanıcıları yönet <ChevronRight size={16} />
        </ButtonLink>
      }
    />
  );
}

/**
 * Okunabilir dışa aktarımın bağlantıları (.xlsx; /api/export): şube seçiliyken o şubenin dosyası, yanında bütün şubelerinki
 * (`butunAdi`; null: yok). Yedek kartında ve şubelerle sınırlı yöneticinin Dışa aktar kartında
 */
function ExportLinks({ exportBranch, exportKapali, butunAdi }: { exportBranch: { id: string; name: string } | null; exportKapali: string | null; butunAdi: string | null }) {
  return exportBranch ? (
    <>
      {/* Başka para birimli şubede o şubenin dosyası kapalı (P6): `download` bağlantısı ucun açıklamasını göstermez */}
      {exportKapali ? (
        <KapaliDosya metin={exportKapali} />
      ) : (
        <a href={`/api/export?${BRANCH_PARAM}=${encodeURIComponent(exportBranch.id)}`} download className={buttonClass("secondary", "md", "max-sm:w-full")}>
          <FileSpreadsheet size={16} aria-hidden="true" /> Dışa aktar · {exportBranch.name} (.xlsx)
        </a>
      )}
      {butunAdi ? (
        <a href="/api/export" download className={buttonClass("ghost", "md", "max-sm:w-full")}>
          {butunAdi} (.xlsx)
        </a>
      ) : null}
    </>
  ) : (
    <a href="/api/export" download className={buttonClass("secondary", "md", "max-sm:w-full")}>
      <FileSpreadsheet size={16} aria-hidden="true" /> Dışa aktar (.xlsx)
    </a>
  );
}

/**
 * Şubelerle sınırlı yöneticinin (docs/ROLLER.md) Yedek yerine kartı: yalnız kendi şubelerinin okunabilir dosyası. Geri yüklenebilir
 * yedek bütün veritabanıdır, ona kapalıdır
 */
async function ExportCard({ butunAdi }: { butunAdi: string | null }) {
  const exportBranch = await selectedBranchRow();
  const exportKapali = exportBranch ? yabanciKapsamKapali("dosya:/api/export", exportBranch.id, [exportBranch]) : null;
  return (
    <SectionCard
      id="yedek"
      icon={<FileSpreadsheet />}
      title="Dışa aktar"
      summary="Şubelerinizin kayıtları (.xlsx)"
      description="Şubelerinizin kayıtları tek çalışma kitabında, okumak için. Dosyada ciro ve maaş var, kimseyle paylaşmayın."
      actionsClassName="max-sm:w-full"
      actions={<ExportLinks exportBranch={exportBranch} exportKapali={exportKapali} butunAdi={butunAdi} />}
    />
  );
}

/**
 * Yedek: paneldeki bütün verinin geri yüklenebilir tek dosyası (parolayla; /api/yedek, docs/YEDEK.md) ve okunabilir
 * dışa aktarım (.xlsx çalışma kitabı, /api/export; geri yüklenmez). Son yedek 30 günden eskiyse rozet çıkar, canlıda zil de hatırlatır
 * (src/lib/job-health.ts › systemAlerts). Geri yükleme panelde yok: bilgisayardan bir komutla yapılır.
 */
async function BackupCard() {
  // Dışa aktarım şube seçiliyken o şubenin dosyası (şube ayrımı parça 6; sekmeler alanlarının kipiyle), yanında bütün
  // şubelerin dosyası. Geri yüklenebilir tam yedek her zaman bütün veritabanı (yedek.tam)
  const exportBranch = await selectedBranchRow();
  // Dışa aktarım dosyasının kapısı (P6; src/lib/cikti-para.ts): başka para birimli şubede o şubenin bağlantısı yerine metin
  const exportKapali = exportBranch ? yabanciKapsamKapali("dosya:/api/export", exportBranch.id, [exportBranch]) : null;
  const [info, auto] = await Promise.all([
    loadBackupInfo().catch((e) => {
      console.error("Yedek bilgisi okunamadı", e);
      return null;
    }),
    loadAutoBackupInfo().catch((e) => {
      console.error("Otomatik yedekler okunamadı", e);
      return null;
    }),
  ]);
  const now = new Date();
  const last = info?.last ?? null;
  // Telefonda kapalı satır: otomatik yedek alınamıyorsa o söylenir (kırmızı), yoksa elle alınan son yedek
  const autoFailed = auto?.status.tone === "bad";
  return (
    <SectionCard
      id="yedek"
      icon={<HardDriveDownload />}
      title="Yedek"
      summary={autoFailed ? "Otomatik yedek alınamadı" : info ? backupCardSummary(last, now) : "Durum okunamadı"}
      summaryTone={autoFailed || !info ? "bad" : !last || backupDue(last.at, now) ? "warn" : undefined}
      description={
        <>
          Bütün veri tek dosyada iner. Ayda bir indirip saklayın; panel her sabah da yedek alır, son {AUTO_BACKUP_KEEP} yedeği ve son{" "}
          {AUTO_BACKUP_KEEP_WEEKS} haftanın birer yedeğini tutar. Dosyada ciro, maaş ve
          IBAN&apos;lar var, kimseyle paylaşmayın.{" "}
          <InfoTip text="Otomatik yedekler sizde kalan kopyanın yerini tutmaz. Geri yükleme panelden yapılmaz, geliştirici yapar. Çalışma kitabı (.xlsx) okumak içindir, geri yüklenmez." />
        </>
      }
      actionsClassName="max-sm:w-full"
      actions={
        <>
          <BackupDownload uploads={info?.uploads ?? { count: 0, bytes: 0 }} last={last ? { dataBytes: last.dataBytes } : null} />
          {/* Dosya indiren rota: düz bağlantı (istemci yönlendirmesi önce sayfa isteği yapıp ikinci kez indirmesin) */}
          <ExportLinks exportBranch={exportBranch} exportKapali={exportKapali} butunAdi="Bütün şubeler" />
        </>
      }
    >
      <CardContent>
        {info ? (
          <div className="space-y-1 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {last ? (
                <>
                  <span className="text-ink">
                    <span className="text-ink-mute">Son yedek:</span> {lastBackupText(last)}
                  </span>
                  {backupDue(last.at, now) ? (
                    <Badge tone="amber" dot>
                      30 günü geçti
                    </Badge>
                  ) : null}
                </>
              ) : (
                <>
                  <span className="text-ink">Henüz yedek indirilmedi.</span>
                  <Badge tone="amber" dot>
                    Yedek yok
                  </Badge>
                </>
              )}
            </p>
            {info.uploads.count > 0 ? (
              <p className="text-[13px] text-ink-mute">
                Yüklenen fatura belgeleri: {info.uploads.count} dosya · {sizeText(info.uploads.bytes)}
              </p>
            ) : null}
          </div>
        ) : (
          <Notice tone="bad" size="sm" title="Son yedeğin bilgisi okunamadı; sayfayı yenileyin" text="İndirme yine çalışır." />
        )}
        <AutoBackups auto={auto} />
      </CardContent>
    </SectionCard>
  );
}

const AUTO_TONE = { ok: "green", warn: "amber", bad: "red", off: "gray" } as const;

/**
 * Otomatik günlük yedek (docs/YEDEK.md › Otomatik günlük yedek): durum satırı (son yedek, alınamadı, gecikti, depo
 * yok) ve depodaki dosyalar; her birinin İndir'i parola ister (StoredBackupList).
 */
function AutoBackups({ auto }: { auto: AutoBackupInfo | null }) {
  if (!auto) return <Notice tone="bad" size="sm" className="mt-3" title="Otomatik yedeklerin listesi okunamadı; sayfayı yenileyin" />;
  const { status, items } = auto;
  return (
    <section aria-labelledby="oto-yedek-baslik" className="mt-3 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 id="oto-yedek-baslik" className="font-medium text-ink">
          Otomatik günlük yedek
        </h3>
        <Badge tone={AUTO_TONE[status.tone]} dot>
          {status.badge}
        </Badge>
      </div>
      <p className="mt-1 text-[13px] text-pretty text-ink-mute">{status.text}</p>
      {items.length ? <StoredBackupList items={items.map((b) => ({ name: b.name, label: storedBackupLabel(b), size: sizeText(b.bytes) }))} /> : null}
    </section>
  );
}

/** Bir bağlantının son çekme durumu: son deneme hatalıysa "Hata", başarılı çekme varsa "Bağlı" */
function linkHealth(configured: boolean, okAt: string | null, tryAt: string | null, error: string | null) {
  if (!configured) return { tone: "gray" as const, text: "Kurulmadı" };
  if (error && (!okAt || Date.parse(tryAt ?? "") >= Date.parse(okAt))) return { tone: "red" as const, text: "Hata" };
  if (okAt) return { tone: "green" as const, text: "Bağlı" };
  return { tone: "amber" as const, text: "Henüz çekilmedi" };
}

/**
 * laffogato.net bağlantılarının tek yerden durumu (karaoke, menü, uygulama siparişleri, online satışlar): son başarılı
 * çekme, son ping, hata ve her birinin ekranı; sitenin yönetim paneline bağlantı. Dört bağlantı aynı anahtarı
 * (KARAOKE_SYNC_SECRET) ve imzayı kullanır (docs/KARAOKE.md, SITE-MENU.md, SITE-SIPARIS.md, SITE-SATIS.md).
 */
async function SiteLinksCard() {
  const configured = Boolean(siteLinkSecret());
  const [karaoke, menu, orders, sales] = await Promise.all([readSyncState(), readMenuSyncState(), readOrdersState(), readSalesState()]);
  const rows = [
    {
      key: "karaoke",
      title: "Karaoke rezervasyonları",
      href: "/panel/karaoke",
      health: linkHealth(configured, karaoke.lastOkAt, karaoke.lastTryAt, karaoke.lastError),
      okAt: karaoke.lastOkAt,
      tryAt: karaoke.lastTryAt,
      pingAt: karaoke.lastPingAt,
      error: karaoke.lastError,
      missedPingAt: null,
    },
    {
      key: "menu",
      title: "Menü: fiyat ve Satışta / Tükendi",
      href: "/panel/urunler/site",
      health: linkHealth(configured, menu.lastOkAt, menu.lastPullAt, menu.lastError),
      okAt: menu.lastOkAt,
      tryAt: menu.lastPullAt,
      pingAt: menu.lastPingAt,
      error: menu.lastError,
      missedPingAt: null,
    },
    {
      key: "orders",
      title: "Uygulama siparişleri ve masa çağrıları",
      href: "/panel/siparisler",
      health: linkHealth(configured, orders.lastOkAt, orders.lastPullAt, orders.lastError),
      okAt: orders.lastOkAt,
      tryAt: orders.lastPullAt,
      pingAt: orders.lastPingAt,
      error: orders.lastError,
      // Pingle olmayan bir çekme, pingi hiç gelmemiş ödenmiş bir sipariş buldu (src/lib/site-orders/follow.ts); son yedi
      // günde değilse gösterilmez (missedPingShown)
      missedPingAt: orders.missedPingAt,
    },
    {
      key: "sales",
      title: "Online satışlar (gelir-gider, tutarlılık, kasa)",
      href: "/panel/gelir-gider",
      health: linkHealth(configured, sales.lastOkAt, sales.lastPullAt, sales.lastError),
      okAt: sales.lastOkAt,
      tryAt: sales.lastPullAt,
      pingAt: null,
      error: sales.lastError,
      missedPingAt: null,
    },
  ];
  const errors = rows.filter((r) => r.health.tone === "red").length;
  // Eski bir hata (son deneme yarım saatten eski) kendiliğinden yeniden denenir: sayfa beklemez, bir sonraki açılışta
  // kart yeni durumu gösterir. Hata gerçekse yeni zamanıyla geri gelir; "Bağlantıları sına" hepsini hemen dener.
  const nowMs = new Date().getTime();
  // Şubelerle sınırlı yöneticinin açışında kendiliğinden deneme yok (firma geneli eşitleme; düğme açık)
  const staleRed = configured && !kapsamliKisiOf()
    ? rows.filter((r) => r.health.tone === "red" && (!r.tryAt || nowMs - Date.parse(r.tryAt) > 30 * 60_000)).map((r) => r.key)
    : [];
  if (staleRed.length) {
    after(async () => {
      const run: Record<string, () => Promise<unknown>> = {
        karaoke: () => syncKaraoke("manual"),
        menu: () => syncSiteMenu("manual"),
        orders: () => syncSiteOrders("manual"),
        sales: () => syncSiteSales(),
      };
      for (const key of staleRed) {
        try {
          await run[key]?.();
        } catch (e) {
          console.error("[ayarlar] bağlantı yeniden denemesi", key, e instanceof Error ? e.message : e);
        }
      }
    });
  }
  return (
    <SectionCard
      id="site"
      icon={<Globe />}
      title="laffogato.net"
      summary={!configured ? "Bağlantı kurulmadı" : errors ? `${errors} bağlantıda hata` : "Karaoke, menü, siparişler, online satışlar"}
      description={
        configured
          ? "Değişiklikler kendiliğinden eşitlenir; panelde değişen menü fiyatı siteye yazılır."
          : "Bağlantı kurulmadı: Vercel'de iki projeye de (laffogato.net ve bu panel) aynı değerle KARAOKE_SYNC_SECRET ekleyin (en az 32 karakter), ikisini yeniden yayınlayın."
      }
      actionsClassName="max-sm:w-full"
      actions={
        <>
          {configured ? <SiteLinksTest /> : null}
          <a href={`${siteUrl()}/admin`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "md", "max-sm:w-full")}>
            laffogato.net paneli <ExternalLink size={15} aria-hidden="true" />
          </a>
        </>
      }
    >
      <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                <Link href={r.href} className="font-medium text-ink underline decoration-transparent underline-offset-2 hover:decoration-ink">
                  {r.title}
                </Link>
                <Badge tone={r.health.tone} dot>
                  {r.health.text}
                </Badge>
              </p>
              {configured ? (
                <p className="mt-0.5 text-[13px] text-ink-mute">
                  Son çekme {r.okAt ? dateTimeTR(r.okAt) : "—"}
                  {r.key !== "sales" ? ` · sitenin son pingi ${r.pingAt ? dateTimeTR(r.pingAt) : "—"}` : " · her sabah ve Siteden yenile"}
                </p>
              ) : null}
              {configured && r.missedPingAt && missedPingShown(r.missedPingAt, nowMs) ? (
                <p className="mt-0.5 text-[13px] text-warn">
                  Ping kaçtı {dateTimeTR(r.missedPingAt)}: ödenmiş bir sipariş sitenin pingiyle değil ekranın kontrolüyle geldi.
                  Panel yayındayken tek tük olur. Tarih sık sık yenileniyorsa sitedeki PANEL_URL&apos;yi kontrol edin ve sitenin
                  günlüğündeki &quot;[panel-orders] ping not delivered&quot; satırlarını panelin yayın saatleriyle karşılaştırın.
                </p>
              ) : null}
              {r.health.tone === "red" && r.error ? (
                <Notice tone="bad" size="sm" className="mt-1" title={`${r.tryAt ? `${dateTimeTR(r.tryAt)}: ` : ""}${r.error}`} />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

/**
 * Değerleme önizlemesinin satırları: sayımı olan her ay için ay sonu fiyatıyla tutar ve o aya kadarki her başlangıç
 * seçeneğiyle FIFO tutarı (başlangıçtan önceki sayım ay sonu fiyatıyla taşındığı için FIFO tutarı başlangıca bağlı)
 */
function valuationRows(model: Model, options: string[]): ValuationRow[] {
  return model.countedMonths.map((m) => {
    const fifo: ValuationRow["fifo"] = {};
    for (const from of options.filter((o) => o <= m)) {
      const p = model.valuationPreview(m, from);
      fifo[from] = { value: p.fifo, covered: p.covered };
    }
    return { month: m, old: model.valuationPreview(m).old, fifo, overridden: model.closingStock(m).overridden };
  });
}

/** FIFO başlangıç ayı seçenekleri: ilk sayımdan (yoksa bu aydan) bu aya, kayıtlı başlangıç dahil */
function fifoMonthOptions(counted: string[], start: string | null, current: string): string[] {
  const out: string[] = [];
  let m = [counted[0], start, current].filter((x): x is string => !!x).sort()[0];
  while (m <= current) {
    out.push(m);
    m = shiftMonth(m, 1);
  }
  if (start && !out.includes(start)) out.push(start);
  return out.sort();
}

/** Kartın son kayıtları */
const SON_KAYIT = 60;

/** İşlem geçmişi kartı: son 60 kayıt, kişinin gördüğü şubelerin (islemKosulu) */
async function ActivityCard({ me, scope, branches }: { me: CurrentUser; scope: BranchScope; branches: BranchRow[] }) {
  const db = getDb();
  const [log, accounts, [noBranchLogs]] = await Promise.all([
    db.select().from(s.activityLog).where(islemKosulu(scope, me)).orderBy(desc(s.activityLog.at), desc(s.activityLog.id)).limit(SON_KAYIT),
    // Kaydın hesabı: ad tek başına yanıltabiliyorsa (sonradan değişti ya da başka hesap aynı adı taşıyor) e-postası da
    islemHesaplari(db, scope, me),
    // Şubesiz kayıtların sayısı ("N kayıt Tümü'de"); şubelerle sınırlı yönetici onları "Tümü"de de görmez
    db
      .select({ n: sql<number>`count(*) filter (where ${s.activityLog.branchId} is null)`.mapWith(Number) })
      .from(s.activityLog)
      .where(tumuMu(scope) || kapsamliMi(me) ? sql`false` : branchWhereWithShared(s.activityLog.branchId, scope)),
  ]);
  // Birden çok şube açıkken kaydın şubesi satırda ("Tümü"de şube adı; şube seçiliyken yalnız işletme geneli kayıtlarda)
  const logBranch = logBranchLabeler(branches, scope);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const dayLabel = dayLabeler(new Date());
  return (
    <div className="space-y-2">
      <ActivityLog entries={log.map((l) => logEntryOf(l, { accounts, accountById, dayLabel, branch: logBranch }))} />
      {noBranchLogs?.n ? <p className="px-1 text-xs text-ink-mute">{noBranchLogs.n} şubesiz kayıt · Tümü&apos;de; bu şubenin geçmişinde değil.</p> : null}
    </div>
  );
}

/**
 * İşletme geneli onun olmayan, şubelerle sınırlı yöneticinin Ayarlar'ı (docs/ROLLER.md › Şubelerle sınırlı yönetici): yalnız kendi
 * şubelerinin kartları. Oranlar, ölçüler, kategoriler ve site bütün Türk lirası şubelerinin, yedek ve sistem bölümleri bütün
 * panelin ayarıdır: ne okunur ne çizilir
 */
async function SubeAyarlari({ me }: { me: CurrentUser }) {
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  // Şubelerinin hiçbirinin kasası AsilPOS değilse kartı da bölüm bağlantısı da yok
  const kasaYok = asilposCardView(scope, branches, true).kind === "none";
  return (
    <SettingsLayout nav={<SettingsNav hide={[...SINIRLIYA_KAPALI_BOLUMLER, ...ISLETME_BOLUMLERI, ...(kasaYok ? (["asilpos"] as const) : [])]} adlar={DISA_AKTAR_ADI} />}>
      <UsersLinkCard />
      <BranchSettingsLinkCard />
      <AppearanceCard />
      <PackageCard />
      <ActivityCard me={me} scope={scope} branches={branches} />
      <AsilposCard anaAdmin={false} products={[]} scope={scope} branches={branches} />
      <ExportCard butunAdi={me.subeKapsami!.length > 1 ? SUBELERIMIN_HEPSI : null} />
      <PanelSurumu />
    </SettingsLayout>
  );
}

/** Şubelerle sınırlı yöneticide Yedek bölümünün adı */
const DISA_AKTAR_ADI = { yedek: "Dışa aktar" } as const;

async function SettingsContent() {
  const me = await requireAdmin("sube");
  // Şubelerle sınırlı yönetici: işletme geneli bölümler yalnız bütün Türk lirası şubeleri onunsa; sistem bölümleri hiç
  const sinirli = kapsamliMi(me);
  if (sinirli && !me.anaIsletme) return <SubeAyarlari me={me} />;
  // İşlem geçmişi şube seçiliyken yalnız o şubenin kayıtları; şubesiz (işletme geneli, 0101'den önceki) kayıtlar şubenin
  // listesinde değil, Tümü'de ("N kayıt Tümü'de" notu; şube ayrımı 3, 2 Aralık 2026)
  const scope = await currentBranchScope();
  const [model, branches, payrollSettings, sirketAyari] = await Promise.all([
    loadModel(),
    listBranches(),
    // Bordronun saklı ayarları (işletme geneli; Personel bordrosu kartı): asgari ücret desteği modelde yok, kayıttan okunur
    loadPayrollSettings(),
    // Şirket tipi (aynı kayıt; Şirket tipi kartı)
    loadSirketAyari(),
  ]);
  const branchNames = new Map(branches.map((b) => [b.id, b.name]));
  // yönetici-kapsamı: isletme şubesiz sürüm Türk lirası işletmesinin; şubenin kendi oranı yalnız kişinin şubesininse
  const gorunenSurumler = model.ds.settingVersions?.filter((v) => !v.branchId || satirGorunur(v.branchId));
  const productCount = new Map<number, number>();
  for (const p of model.ds.products) productCount.set(p.categoryId, (productCount.get(p.categoryId) ?? 0) + 1);
  // Stok değerleme işletme geneli bir ayar (settings.stokFifoBaslangic): Tümü'nün kâr-zararını değiştirir. Önizleme Stok
  // değeri alanının kipiyle (şube ayrımı parça 5): firma kipinde (ve "Tümü"de) "Tümü"nün sayımları ve elle girilmiş
  // devirleriyle (denetim 21 Kasım #32), şube kipinde şubenin sayımları ve şubenin ve işletme genelinin faturalarıyla
  // (sayım ekranının tutarı; ayar yine firmanın)
  // şube-ayrımı: alan.stok_degeri
  const valuationScope = model.ds.branchView ? await areaScope("stok_degeri") : ALL_BRANCHES;
  // Firmanın modeli (şube kipinde, alan firmanınsa) ve ay listesi birbirini beklemez (G1-3)
  const [company, effectiveMonths] = await Promise.all([
    model.ds.branchView && tumuMu(valuationScope) ? loadModel({ scope: valuationScope }) : model,
    loadEffectiveMonths(model.firstDataMonth ?? null),
  ]);
  const valuationBranch = tumuMu(valuationScope) ? null : (model.ds.branchView?.name ?? null);
  // Ay bazlı ayarların seçicisi ve bordro kurallarının uyarısı (docs/AYARLAR.md, src/lib/bordro/rules.ts)
  const nowMonth = model.ds.currentMonth ?? currentMonthTR();
  const legalSgk = rulesFor(Number(nowMonth.slice(0, 4))).rules.sgk.isverenOran;
  // Personel bordrosu kartı: kural tablosunun SGK işveren payı ve "nereden itibaren etkili" (sürüm 3'teki ilk açık ay,
  // kapanmış sürüm 3 ayları; motorun yasalBordroAt'ı)
  const sgkRule = sgkEmployerRule();
  const closedSet = new Set(effectiveMonths.closed);
  const openLegalFrom = effectiveMonths.months.find((m) => !closedSet.has(m) && model.yasalBordroAt(m)) ?? null;
  const closedLegal = effectiveMonths.closed.filter((m) => model.yasalBordroAt(m));
  const fifoOptions = fifoMonthOptions(company.countedMonths, company.fifoStart, company.ds.currentMonth ?? currentMonthTR());

  return (
    <SettingsLayout nav={sinirli ? <SettingsNav hide={SINIRLIYA_KAPALI_BOLUMLER} adlar={DISA_AKTAR_ADI} /> : <SettingsNav />}>
      <UsersLinkCard />
      <BranchSettingsLinkCard />
      <BackfillCard />
      <AppearanceCard />
      <SettingsForm
        settings={model.settings}
        data={impactData(model)}
        menuUrls={{ panel: `${appUrl()}/menu`, site: `${siteUrl()}/menu` }}
        effectiveMonths={effectiveMonths}
        monthValues={monthValuesOf(model.settingsAt, effectiveMonths.months)}
        payroll={{
          notices: pendingRulesNotices([nowMonth, shiftMonth(nowMonth, 2)]),
          year: Number(nowMonth.slice(0, 4)),
          legalEmployer: legalSgk.value,
          fullEmployer: legalSgk.overrideMax ?? legalSgk.value,
          // Maaşlar'ın "kapalı aylar" listesiyle aynı kural (SGK uyarısı ekranlar arası tutarlı olsun)
          settledMonths: sgkSettledMonths(model.ds, nowMonth),
          // Hesap kuralı sürümü 3 ayları (Maaşlar'la aynı kaynak: motorun yasalBordroAt'ı); SGK uyarısı onları saymaz
          legalMonths: Object.fromEntries(effectiveMonths.months.map((m) => [m, model.yasalBordroAt(m)])),
          nowLegal: model.yasalBordroAt(nowMonth),
        }}
      />
      <SirketTipiCard saved={sirketAyari} today={todayTR()} />
      <PayrollSettingsCard
        saved={{ periodStart: payrollSettings.periodStart, minWageSupport: payrollSettings.minWageSupport, sgkEmployer: sgkEmployerOverride(payrollSettings) }}
        tableRate={typeof sgkRule?.value === "number" ? sgkRule.value : legalSgk.value}
        maxRate={sgkRule?.overrideMax ?? legalSgk.overrideMax ?? legalSgk.value}
        today={todayTR()}
        effect={payrollEffectText(openLegalFrom, closedLegal)}
      />
      <MonthChangesCard
        rows={monthChangeRows(gorunenSurumler, model.ds.settingsBase ?? model.settings, branchNames, effectiveMonths.closed)}
        current={effectiveMonths.current}
        branchOnly={
          // Yalnız fiziksel şube seçiliyken ve başka fiziksel şube varken: online kanalın POS oranı yok
          model.ds.branchView?.kind === "fiziksel" && branches.filter((b) => b.active && b.kind === "fiziksel").length > 1 ? model.ds.branchView.name : null
        }
      />
      {/* Hesap kuralı sürümü (EX1 PR 8): yalnız yönetici (sayfa requireAdmin), "şu aydan itibaren"; sürüm 2 = tek kuruş politikası (EX1 PR 9) */}
      <CalcVersionCard
        months={effectiveMonths}
        versions={versionsOf(model.ds.settingVersions, CALC_VERSION_KEY).map((v) => ({ key: v.key, branchId: "", fromMonth: v.fromMonth, value: v.value }))}
        base={(model.ds.settingsBase ?? model.settings).hesapSurumu}
      />
      <StockValuationCard
        start={company.fifoStart}
        rows={valuationRows(company, fifoOptions)}
        months={fifoOptions}
        openingOverrides={company.ds.pnlEntries.filter((e) => e.rowKey === "stock:opening").map((e) => e.month)}
        branch={valuationBranch}
      />
      {/* Dönem kapanışı ayı bütün şubeler için kilitler: şubelerle sınırlı yöneticiye kapalı */}
      {sinirli ? null : <ClosedPeriodCard />}
      <PackageCard />
      <InvoiceCategoriesCard />
      <IngredientListCards />
      <div className="grid gap-4 lg:gap-6 @5xl:grid-cols-2">
        <CategoriesEditor categories={model.categories.map((c) => ({ id: c.id, name: c.name, count: productCount.get(c.id) ?? 0 }))} />
        <ActivityCard me={me} scope={scope} branches={branches} />
      </div>
      {/* Alttaki kartlar kendi yükleme sınırında (G1-3): sayfa onların okumasını (günlük işler, hata kaydı, veritabanı
          boyutu, Blob'daki otomatik yedeklerin listesi) beklemeden açılır */}
      {sinirli ? null : (
        <CardSlot>
          <JobsCard />
          <ErrorLogCard />
        </CardSlot>
      )}
      <SiteLinksCard />
      <AsilposCard
        // Geçiş günü burada salt okunur, Yönetim konsolunda değişir: asıl yöneticiye konsola bağlantı (saveAsilposSwitchDay
        // yalnız konsol oturumunu kabul eder)
        anaAdmin={isAnaAdmin(me)}
        products={model.products.map((p) => ({
          id: p.product.id,
          name: p.product.name,
          size: p.product.size,
          category: p.category?.name ?? "",
          cost: p.cost,
          price: p.price,
          active: p.product.active,
        }))}
        scope={scope}
        branches={branches}
      />
      {sinirli ? (
        <ExportCard butunAdi={SUBELERIMIN_HEPSI} />
      ) : (
        <>
          <PhotoReadingCard />
          <AsistanCard />
          <CardSlot>
            <DatabaseCard />
            <BackupCard />
          </CardSlot>
        </>
      )}
      <PanelSurumu />
    </SettingsLayout>
  );
}

/** Sayfanın altındaki sürüm satırı (package.json, SURUM-NOTLARI.md): yalnız bu yönetici ekranında, hiçbir kasa ya da site yanıtında değil */
function PanelSurumu() {
  return (
    <p data-testid="panel-surumu" className="text-center text-xs text-ink-mute">
      {formatPanelVersion(PANEL_VERSION, panelCommit())}
    </p>
  );
}
