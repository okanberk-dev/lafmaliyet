import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { SayfaParasi } from "@/components/panel/para-sayfasi";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { PageSkeleton } from "@/components/ui/misc";
import { ALL_BRANCHES, BRANCH_PARAM } from "@/lib/branches";
import { sharedRecordsNote } from "@/lib/branch-view";
import { bugunMetin } from "@/lib/bugun-metin";
import { businessDate } from "@/lib/cash-report";
import { checklistBoundaries } from "@/lib/checklists";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { longDateTR, todayTR } from "@/lib/reminders";
import { todayShiftText, VARDIYA_PATH } from "@/lib/vardiya";
import { can } from "@/lib/roles";
import { acikAdres, kapaliAdresler, kapsamliMi } from "@/lib/yonetici-kapsami";
import { requireCan } from "@/server/auth/dal";
import { areaScope } from "@/server/branch-scope";
import { loadBranchDay } from "@/server/data/branch-day";
import { loadIcgoruler } from "@/server/data/icgoruler";
import { loadStockAlert } from "@/server/data/stock-estimate";
import { loadToday } from "@/server/data/today";
import { safe } from "@/server/data/today-safe";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { todayShifts } from "@/server/vardiya/store";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";
import { seciliPara } from "@/server/para";

import { DashboardPayments } from "../dashboard-payments";
import { IcgoruKarti } from "../icgoruler-card";
import { StockAlertCard } from "../stock-alert-card";
import { acikIsler, bugunKartlari, cafeLines, dayTasks, daySummary, eveningHours, nextRefreshAt, type CafeLine } from "./logic";
import { soldOutLine } from "./rows-ops";
import { TodayBranches } from "./today-branches";
import { TodayCafe } from "./today-cafe";
import { loadMagazaKarti, TodayStore } from "./today-magaza";
import { TodayRefresh } from "./today-refresh";
import { TodayReminders } from "./today-reminders";
import { TodayTasks } from "./today-tasks";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => bugunMetin(dil).bugun);

/**
 * Bugün: günün işleri ve durumu tek ekranda (docs/BUGUN.md). İki rol de açar; yöneticiye ait olgular personel için hiç
 * yüklenmez (src/server/data/today.ts). Yeni yazma eylemi yok: hatırlatıcıyı tamamlamak ve ödemeyi "Ödendi" yapmak var
 * olan eylemlerle. Personel girişte burada açılır (src/lib/roles.ts STAFF_HOME). Mağaza şubesinde (KP-56) "Bugün kafede"nin
 * yerinde mağaza kartı; yabancı para birimli mağazada Bugün parasız açılır (para biçimleyen kart çizilmez: bugunKartlari).
 * Yabancı para birimli kafede (P8) tutarlar şubenin para biriminde (docs/PARA-BICIMI.md); ödemeler kartı ve işletme geneli
 * satırlar orada yok.
 */
export default function TodayPage() {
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
  const m = bugunMetin(dil);
  return (
    <SayfaParasi>
      <Suspense
        fallback={
          <>
            <PageHeader path="/panel/bugun" role="staff" title={m.bugun} description={m.yukleniyor} dil={dil} />
            <PageSkeleton rows={6} />
          </>
        }
      >
        <EkranKapisi path="/panel/bugun" baslik={<PageHeader path="/panel/bugun" title={m.bugun} dil={dil} />}>
          <TodayContent />
        </EkranKapisi>
      </Suspense>
    </SayfaParasi>
  );
}

/** "23 Ekim Cuma"; gece yarısından 05:00'e kadar iş gününün adıyla: "23 Ekim Cuma gecesi" */
function dayTitle(now: Date, dil: Dil): string {
  const day = businessDate(now);
  return day === todayTR(now) ? longDateTR(day, dil) : bugunMetin(dil).gecesi(longDateTR(day, dil));
}

async function TodayContent() {
  const user = await requireCan("kayit.yaz", "sube");
  const dil = await istekDili();
  const m = bugunMetin(dil);
  // Şubelerin günü yönetici ve müdürde (tutar, ödeme şekli, kasa farkı; müdürde yalnız kendi şubesi, rapor.sube);
  // okunamazsa kart çizilmez, sayfa açılır
  // Kıyas (dün / geçen hafta / geçen ay) da yalnız yöneticide, seçili şubeyle
  // Kritik stok (Marina, tahmini; docs/STOK-TAHMINI.md): iki rolde, yalnız Marina ya da "Tümü" seçiliyken okunur
  // Bugünün vardiyası (docs/VARDIYA.md): iki rolde, seçili şubenin planı; plan yoksa ya da okunamazsa satır yok
  // İçgörülerin kısa hâli (AI1-a, docs/ICGORULER.md) yalnız yöneticide (tutar taşır) ve yalnız kasa satırlarından çıkanlarla
  // (hesap motoru yüklenmez: Bugün hızlı açılsın); öteki içgörüler Genel bakış'ta
  // Mağaza kartı (KP-56): yalnız tek mağaza seçiliyken ve stok açıkken; kafede ve "Tümü"de mağaza tablolarına sorgu yok
  const [data, branchDay, stockAlert, shifts, icgoruler, tip, para, magaza, bicim, subeBicimi] = await Promise.all([
    loadToday(user, dil),
    can(user.role, "rapor.sube") ? safe(loadBranchDay()) : Promise.resolve(null),
    // Sürekli stoktan gelen satırda personele miktar yok (K9; ST1-5b)
    // yönetici-kapsamı: sube görünüm düzeyi; okuma isteğin kapsamıyla
    safe(loadStockAlert({ amounts: user.role === "admin", dil })),
    safe(todayShifts()),
    // yönetici-kapsamı: sube içgörüler isteğin kapsamıyla
    user.role === "admin" ? safe(loadIcgoruler({ dil })) : Promise.resolve(null),
    // Seçili şubenin tipi (KP-10): perakende ya da yabancı şubede kapalı ekrana giden satır (sayım, Paraşüt, hammadde) yok
    seciliSubeTipi(),
    // Para birimi (P3, KP-56): Bugün Türk lirası olmayan şubede yalnız mağazada açık ve orada parasız
    seciliParaBirimi(),
    loadMagazaKarti(user),
    // Tutarların biçimi seçili şubenin para biriminde (P8; "Tümü"de ve Türkiye şubesinde Türk lirası, bugünkü gibi)
    seciliPara(),
    // Şubelerin günü karşılaştırma alanının kapsamıyla okunur (loadBranchDay): biçim de aynı kapsamdan
    // şube-ayrımı: alan.karsilastirma
    can(user.role, "rapor.sube") ? areaScope("karsilastirma").then((k) => seciliPara(k)) : null,
  ]);
  const now = data.facts.now;
  const kart = bugunKartlari(tip, para);
  // Aynı para biriminin kişinin dilindeki yazımı (İngilizcede "1,250.50 ₺")
  const dilde = ortakBicim(dil).paraBicimi;
  // Satırların tutarı seçili şubenin para biriminde (P8a: Kenya'da açık kalan kasa satırı KES); Tümü ve Türkiye'de bugünkü gibi
  // Şubelerle sınırlı yönetici: hesabına kapalı ekrana giden iş gösterilmez (öbür hesaplarda her ekran zaten rolün)
  const acik = <T extends { href?: string | null }>(xs: T[]) => (kapsamliMi(user) ? xs.filter((x) => !x.href || acikAdres(user, x.href) !== null) : xs);
  const tasks = acik(acikIsler(dayTasks(data.facts, dilde(bicim.birim), dil), tip, para));
  const summary = daySummary(tasks, data.reminders?.length ?? 0, dil);
  // Tükenen ürünler sonda (satış tahmini 4 Kasım 2026'da kaldırıldı)
  const soldOut = soldOutLine(data.facts, dil);
  const shiftText = todayShiftText(shifts ?? [], dil);
  const shiftLine: CafeLine | null = shiftText ? { key: "vardiya", text: shiftText, tone: "info", href: VARDIYA_PATH } : null;
  const cafe = acik(cafeLines(data.cafe, now.getTime(), [shiftLine, soldOut].filter((l): l is CafeLine => l !== null), dil));
  const changeAt = data.cafe.karaoke?.changeAt;
  return (
    <>
      {/* Gece 05:00'e kadar iş günü dündür (kasa, kontrol listeleri, işler ona bakar): başlık da o günü söyler */}
      <PageHeader path="/panel/bugun" role={user.role} title={m.bugun} dil={dil} description={`${dayTitle(now, dil)} · ${summary.headline}`} />
      {/* Saat sınırları: karaoke oturumu ve kontrol listelerinin açılış / son saati (satır 08:00'de "Yapılacak" olsun) */}
      <TodayRefresh at={nextRefreshAt(now, [...(changeAt ? [changeAt] : []), ...checklistBoundaries(data.facts.checklists)], eveningHours(data.facts))} renderedAt={data.renderedAt} />
      {/* Geniş ekranda solda Yapılacaklar, sağda kartlar (Kasa sayfasının düzeni); telefonda tek sütun, bu sırayla.
          Yöneticide sağ sütunun başında şubelerin günü (Design Lab: şube günlük ciro özeti) */}
      <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        {/* "Ayın işleri Genel bakış'ta" bağlantısı yalnız Genel bakış ayın işlerini gösterirken (yabancı para birimli şubede yok) */}
        {/* // yönetici-kapsamı: sube görünüm düzeyi */}
        <TodayTasks tasks={tasks} admin={user.role === "admin" && kart.genelBakis} dil={dil} />
        <div className="min-w-0 space-y-4 lg:space-y-6">
          {/* Mağazada (KP-56) günün işi mağaza kartında: sağ sütunun başında */}
          {magaza ? <TodayStore kart={magaza} vardiya={todayShiftText(shifts ?? [], magaza.dil)} /> : null}
          {/* Para biçimleyen kartlar şubenin para biriminde (yabancı para birimli mağazada Bugün parasız; bugunKartlari) */}
          {kart.para && branchDay && subeBicimi ? <TodayBranches data={branchDay} para={dilde(subeBicimi.birim)} dil={dil} /> : null}
          {kart.para && icgoruler ? <IcgoruKarti items={icgoruler.items} veri={icgoruler.veri} birim={bicim.birim} kapaliAdresler={kapaliAdresler(user, icgoruler.items)} kisa /> : null}
          {kart.para && stockAlert ? <StockAlertCard data={stockAlert} dil={dil} /> : null}
          <TodayReminders items={data.reminders} renderedAt={data.renderedAt} />
          {kart.odemeler && data.payments ? (
            // para-ağacı: ödemeler işletme geneli Türk lirası; kart yabancı şubede çizilmez
            <DashboardPayments
              items={data.payments}
              {...(data.paymentsSharedHidden > 0 ? { note: sharedRecordsNote(data.paymentsSharedHidden, dil), noteHref: `/panel/hatirlaticilar?${BRANCH_PARAM}=${ALL_BRANCHES}` } : {})}
            />
          ) : null}
          {kart.kafe && cafe.length ? <TodayCafe lines={cafe} barHref={data.cafe.karaokeHere ? "/panel/karaoke" : "/panel/siparisler"} dil={dil} /> : null}
        </div>
      </div>
    </>
  );
}
