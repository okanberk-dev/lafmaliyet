import { ArrowLeft, ChevronDown, Gift, HandCoins, ReceiptText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { BranchChooser } from "@/components/panel/branch-chooser";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { ToplamdaYok } from "@/components/panel/toplamda-yok";
import { SayfaParasi } from "@/components/panel/para-sayfasi";
import { SayfaIsYeri } from "@/components/panel/sayfa-is-yeri";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { InfoTip } from "@/components/ui/info-tip";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { Terim } from "@/components/ui/terim";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { turkiyeCihaziOf } from "@/lib/branch-settings/groups";
import { bolumTipteAcik, isTuruOf, kimlikZorunlu } from "@/lib/sube-tipi";
import { mobilParaAcik } from "@/lib/branch-features";
import { pavoView } from "@/lib/asilpos/bank-pos";
import { dayDetailNotes } from "@/lib/asilpos/gun-ayrinti";
import { kasaMonthLine, resolveMonth, tillMonths, tillOpenedOn } from "@/lib/cash-month";
import {
  businessDate,
  carryCheck,
  carryChecks,
  computeCash,
  diffKind,
  diffText,
  integrityOf,
  staffCanReport,
  staffDayEditable,
  staffLateDay,
  whatsappLink,
  whatsappText,
  type CarryCheck,
  type CashRevisionRow,
} from "@/lib/cash-report";
import { sheetCashOutsByDate, staffCashOutRow } from "@/lib/cash-outs";
import type { ParaBicimi } from "@/lib/format";
import { shortDayTR } from "@/lib/cash-requests";
import type { KasaName, MonthKasa } from "@/lib/asilpos/kasa";
import { kasaAdi, kasaHal } from "@/lib/asilpos/kasa-adi";
import { odemeAlanlari, type OdemeAlanlari } from "@/lib/kasa-alanlari";
import { MAGAZA_STOK_CIKISI_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { GECIS_GUNU_METNI, magazaSatisMetinleri } from "@/lib/perakende/satislar-metin";
import { beklenenGunler, importedDayView, importedMonthLine, kasaMonthOptions, kasaPrevMonth, monthDays, monthTotals, shownImportedDays } from "@/lib/kasa-gunden-gune";
import { genitive } from "@/lib/recipe-change";
import { cumulativeRejectedText, okcCumulativeToStore, okcHasFigures, okcMonth, type OkcPrev } from "@/lib/okc-z";
import { photoDiffs, savedFields, suspiciousDiffs, type CashReading } from "@/lib/photo-read/kasa";
import { okcReadFigures } from "@/lib/photo-read/okc";
import {
  staffBeforeDayEndTextOf,
  asilposPhotoLabel,
  staffAutoNote,
  staffBeforeAsilposDayEnd,
  staffAsilposAutoOf,
  staffAsilposDescriptionOf,
  staffPhotoDiffs,
  asilposStaffBeforeDayEndDescription,
  asilposStaffNoCount,
} from "@/lib/asilpos/foto";
import { yazarDilinde } from "@/lib/asilpos/otomatik-not";
import { staffAsilposEntryClosed, asilposStaffEntryLine } from "@/lib/asilpos/cash-moves";
import { countAttention, countLines, lockOf } from "@/lib/kor-sayim";
import { blindAsilposDay, blindReport, staffBlindDay, staffBlindView, blindText } from "@/lib/asilpos/kor-kasa";
import { formAsilposDay } from "@/lib/asilpos/prefill";
import { LEGACY_POS_BRANCH_ID, posTillIds } from "@/lib/pos/tills";
import { addDays, dayLocativeTR, isCalendarDate, longDateTR, monthTitleTR, shiftMonth, todayTR } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { anaParaSubesi, branchScopeLabel, kapsamKasalari, toplamaSubeleri, tumuMu } from "@/lib/branches";
import { closedEvidenceText } from "@/lib/closed-days";
import { modposDayView, type ModposDayView } from "@/lib/cash-modpos";
import { aiStatus } from "@/server/ai/claude";
import { can, cashAudience, isAdmin } from "@/lib/roles";
import { siteDayTitle } from "@/lib/site-sales/calc";
import { isletmeDuzeyi, kapsamliMi } from "@/lib/yonetici-kapsami";
import { requireUser, type CurrentUser } from "@/server/auth/dal";
import { currentBranchScope, currentTillBranch, gorunurSubeler, withBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { seciliPara } from "@/server/para";
import { chainNeighbours } from "@/server/cash/late-chain";
import { blindCountState } from "@/server/cash/blind-count";
import { cashEmailRecipients } from "@/server/cash/report-store";
import { cashSettingsCardData } from "@/server/cash/settings-card";
import { kasaRaporBaslangici } from "@/server/cash/rapor-baslangici";
import { closedDayEvidence, isClosedDay, ownClosedRequests, staffClosedState } from "@/server/closed-days";
import { loadKasaCariHints, loadLinkedCashOuts, loadSupplierNames } from "@/server/data/cari";
import { lateRequestFor, lateRequestsByReport, pendingLateByDay, staffLateDays } from "@/server/data/cash-late";
import { photoRemovalStates, staffCashOutRequests, staffOldCashOutDays } from "@/server/data/cash-out-requests";
import { cashOutCategories, cashOutsBetween, cashOutsOn, cashOutsShownTo, type CashOutView } from "@/server/data/cash-outs";
import { cashReportPhotoInfo, extrasFrom } from "@/server/data/cash-photos";
import { myCashRequests, pendingCashForDay, pendingCashForDayAdmin, proposedByForReports } from "@/server/data/cash-requests";
import {
  blindForStaff,
  cashCounters,
  cashReportsBetween,
  cashRevisionsFor,
  firstCashReportDate,
  firstModposTillDay,
  firstOkcReportDate,
  getCashReport,
  handoverAdmins,
  asilposTillRows,
  loadCashSettings,
  loadMonthEntry,
  modposTillRows,
  nextReportAfter,
  okcRows,
  previousCarryOver,
  previousOkc,
  type CashReportDTO,
} from "@/server/data/cash-reports";
import { loadKasaAsilpos, loadKasaAsilposDays, loadAsilposBankPos, loadAsilposDayDetail, loadCihazsizGunAyrintisi } from "@/server/data/asilpos-day";
import { loadBranchSwitchDay, staffBlindOn } from "@/server/asilpos/branch";
import { loadKasaFirstDay, loadKasaImportedDays } from "@/server/asilpos/modpos-gunler";
import { loadPosTillIds } from "@/server/pos/tills";
import { asilposAutoReport, asilposIsBeko, asilposPhotoBadges, asilposPhotoState, type AsilposPhotoState } from "@/server/asilpos/foto";
import { loadKasaModpos, loadKasaModposDays, NO_MODPOS } from "@/server/data/modpos-day";
import { dayWaste } from "@/server/data/waste";
import { getDb } from "@/server/db";
import { isEmailConfigured } from "@/server/notify/resend";
import { staffLateDayOpen } from "@/server/photo-read/rules";
import { fetchTillOnlineRow } from "@/server/site-sales/sync";
import { loadClosedDaysAhead, SPECIAL_MAX_AHEAD_DAYS, SPECIAL_MAX_SPAN_DAYS } from "@/server/special-days";
import { photoStorage } from "@/server/storage/photos";

import { CashForm } from "./cash-form";
import { ClosedAheadCard } from "./closed-ahead";
import { ClosedDayBar } from "./closed-day";
import { ClosedRequestsCard } from "./closed-requests";
import { CashHistory, type CashHistoryPhotos } from "./cash-history";
import { CashOutsCard } from "./cash-outs";
import { MyCashRequests } from "./cash-requests";
import { LateDaysCard, LateReport } from "./late-report";
import { CashSettingsCard } from "./cash-settings";
import { CashBreakdown, DIFF_TONE, type OkcAdminView } from "./cash-summary";
import { ModposSections } from "./modpos-sheet";
import { AsilposDayCard } from "./asilpos-day-card";
import { IadeCard } from "./iade-card";
import { AsilposPhotoCard } from "./asilpos-photo";
import { PavoCard } from "./pavo-card";
import { subeDili, type Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { kasaMetin } from "./metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kasaMetin(dil).sayfa.kasaRaporu);

/**
 * Gönderilen raporun e-postasının gideceği adres sayısı: e-posta kapalıysa, gönderim kurulmamışsa (RESEND_API_KEY) ya da
 * adreslerin hepsi personel / pasif hesabınsa 0 (report-email.ts emailReport'un kuralı; denetim UI-05)
 */
async function cashMailTo(settings: Awaited<ReturnType<typeof loadCashSettings>>, till: string): Promise<number> {
  if (!settings.emailEnabled || !isEmailConfigured()) return 0;
  return (await cashEmailRecipients(getDb(), settings.recipients, till)).length;
}

/**
 * Yöneticinin "Nasıl çalışır?"u (AsilPOS; eski kasanın yönergesi kalktı); e-posta kapalıysa e-posta cümlesi yok. Türkiye'nin
 * cihazları olmayan şubede (P12; `turkiyeCihaziOf`) fotoğraf istenmez, Pavo cümlesi yok
 */
function more(email: boolean, cihazsiz = false, dil: Dil = "tr") {
  const soz = kasaMetin(dil);
  if (cihazsiz)
    return soz.sayfa.kapanistaAsilposGunuKapat(email ? soz.sayfa.gunSonuEPostasi : "");
  return soz.sayfa.kapanistaAsilposGunuKapat2(email ? soz.sayfa.gunSonuEPostasi : "");
}

/**
 * Başlık iki rolün açtığı sayfada içerikten önce çizilir: rol okunana kadar personelin cümlesi (en dar olan). AsilPOS'un
 * otomatik gününde (gün sonu tam) personel rakam girmez: alt başlık yalnız fotoğrafı ister
 */
async function CashDescription({ searchParams }: { searchParams: PageProps<"/panel/kasa">["searchParams"] }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  const user = await requireUser("sube");
  if (!can(user.role, "kasa.rakam")) return (await staffAsilposDescription(searchParams, dil)) ?? soz.sayfa.kapanistaZRaporunuAlin;
  // Açıklamanın kasası: tek şubede o şube; "Tümü"de birden çok kasa açıkken herhangi birinin e-postası gidiyorsa "e-posta
  // gider" (her şubenin kartı kendi alıcılarını ayrıca söyler; yalnız Tuzla'nınkine bakılmaz)
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  // "Tümü"nün kasaları ana para birimindekiler (P4)
  const tills = toplamaSubeleri(branches);
  const read = tumuMu(scope) && tills.length > 1 ? tills.map((b) => b.id) : [await currentTillBranch()];
  const mailTo = Math.max(0, ...(await Promise.all(read.map(async (id) => cashMailTo(await loadCashSettings(id), id)))));
  // Tek şubede o şubenin cihazları ("Tümü"nün kasaları Türkiye'nin: bugünkü metin)
  const tek = tumuMu(scope) ? undefined : branches.find((b) => b.id === read[0]);
  const cihazsiz = tek !== undefined && !turkiyeCihaziOf(tek.country);
  return (
    <>
      {soz.sayfa.personelinAksamRaporlariEksik} <InfoTip text={more(mailTo > 0, cihazsiz, dil)} label={soz.sayfa.nasilCalisir} />
    </>
  );
}

export default function CashPage({ searchParams }: PageProps<"/panel/kasa">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <DilKoku>
        <DilliSayfa searchParams={searchParams} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: { searchParams: PageProps<"/panel/kasa">["searchParams"] }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  return (
    <>
      <PageHeader
        dil={dil}
        title={soz.sayfa.kasaRaporu}
        path="/panel/kasa"
        description={
          <Suspense fallback={soz.sayfa.kapanistaZRaporunuAlin}>
            <CashDescription searchParams={searchParams} />
          </Suspense>
        }
        toplam={
          <Suspense fallback={null}>
            <ToplamdaYok path="/panel/kasa" dil={dil} />
          </Suspense>
        }
      />
      <Suspense fallback={<PageSkeleton rows={8} />}>
        <EkranKapisi path="/panel/kasa">
          <CashContent searchParams={searchParams} />
        </EkranKapisi>
      </Suspense>
    </>
  );
}

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Personelin açtığı gün AsilPOS'un otomatik raporlu günüyse "Rakamlar AsilPOS'tan geldi", sayım bekleyen günüyse "Kasa raporu
 * AsilPOS'tan gelecek" (staffAsilposDescriptionOf); değilse null
 * (ModPOS günü, elle girilen rapor: eski metin). Gün seçimi cashContentFor'unki gibi (bugün, dün ya da son 14 günün biri)
 */
async function staffAsilposDescription(searchParams: PageProps<"/panel/kasa">["searchParams"], dil: Dil): Promise<string | null> {
  const gun = pick((await searchParams).gun);
  const today = businessDate();
  const date = isDay(gun) && gun <= today && (staffCanReport(gun) || staffLateDay(gun)) ? gun : today;
  const till = await currentTillBranch();
  const state = await asilposPhotoState(getDb(), date, till, "staff").catch(() => null);
  if (state) return staffAsilposDescriptionOf(state, dil);
  // Gün sonundan önce: rapor AsilPOS'tan gelecek (formun yerindeki bilgiyle aynı kural)
  // kasa.asilpos: günün kasanın kendi şubesinin AsilPOS günü olup olmadığı (çok şube; loadKasaAsilpos şubenin geçiş günüyle)
  const [kasa, report] = await Promise.all([loadKasaAsilpos(date, getDb(), till, dil).catch(() => NO_ASILPOS), getCashReport(date, "staff", till).then(Boolean).catch(() => true)]);
  if (staffBeforeAsilposDayEnd({ admin: false, asilposDay: kasa.asilpos, dayEnd: kasa.day !== null, hasReport: report })) return asilposStaffBeforeDayEndDescription(dil);
  // Raporu elle girilmiş kör gün (yönetici gün sonundan önce girdi): "kasadaki nakdi sayın ve buraya girin" denmez
  return report && staffBlindDay({ admin: false, asilposDay: kasa.asilpos }) ? blindText(dil).description : null;
}
/**
 * Gün sonu fotoğrafı istenmiyor ve eklenmemiş (P12; ülkesi TR olmayan şube, Pavo ve yazarkasa yok): Kasa sayfası fotoğraf
 * kartını çizmez. Türkiye şubesinde hep false
 */
const fotografIstenmez = (p: Pick<AsilposPhotoState, "need" | "attached">): boolean => p.need.istenmez === true && p.attached === 0;
/** AsilPOS günü değil (geçiş günü boş ya da gün ondan önce): form ModPOS'a göre */
const NO_ASILPOS = { asilpos: false, day: null } as const;
/** Takvimde olan gün (KP-09: ?gun=2026-02-30 formu açmaz, ?gun=2026-00-10 sayfayı çökertmez; bugüne düşer) */
const isDay = (v: string | undefined): v is string => v !== undefined && isCalendarDate(v);

/** Sayfanın gösterdiği kasa (docs/SUBE.md › Kasa raporu) */
interface KasaView {
  /**
   * Formların kasası (kasa raporu, geç rapor, istekler, kasadan çıkan): forma konur, yazım bu şubeye iner
   * (formTillBranch). Gönderim anındaki seçime göre yazılsaydı başka sekmede seçici değişince bu sayfanın Tuzla formu
   * Marina'ya yazardı (çerez sekmeler arasında ortak)
   */
  till: string;
  /** Birden çok şube açıkken kasanın şubesi (başlıkta adı, bağlantılarda `?sube=`); tek şubede null */
  branch: { id: string; name: string } | null;
  /** Kasanın iş türü: kapalı gün metinleri kafede "kafe", mağazada "mağaza" der (src/lib/sube-tipi.ts isYeriMetni) */
  isTuru?: string;
  /** Şubenin ülkesine bağlı ödeme alanları (src/lib/kasa-alanlari.ts); verilmezse Türkiye'nin formu */
  odemeler?: OdemeAlanlari;
  /**
   * Kasa raporunun WhatsApp metni ("WhatsApp ile gönder", "Metni kopyala") bu kasada var mı (KP-10; src/lib/sube-tipi.ts
   * TIPLI_BOLUMLER): ülkesi TR olmayan şubede yok. Verilmezse var (bugünkü gibi)
   */
  whatsappHere?: boolean;
  /** WhatsApp metninin dili: şubenin dili (okuyanın değil). Verilmezse Türkçe ("Tümü"nün kasaları Türk lirası şubeleridir) */
  metinDili?: Dil;
  /**
   * Formda mobil para (M-Pesa) alanı var mı (src/lib/branch-features.ts mobilParaAcik; yalnız Kenya, docs/KASA-RAPORU.md ›
   * Mobil para). Verilmezse yok ("Tümü"nün şube bölümleri Türk lirası kasalarıdır)
   */
  mobilPara?: boolean;
  /** Şubede Türkiye'nin cihazları beklenir mi (`turkiyeCihaziOf`): beklenmiyorsa formda yazarkasa ve fiş fotoğrafı yok. Verilmezse evet */
  turkiyeCihazi?: boolean;
  /**
   * Ana para biriminde olmayan şubenin AsilPOS'a geçiş günü girilmemiş: gelen günler deneme sayılır, rapor beklenmez.
   * Sayfanın başında tek satır, günden güne "Rapor girilmedi" günleri yok. Verilmezse hayır (Türk lirası kasaları)
   */
  gecisGunuYok?: boolean;
  /** Geç raporda teslim alanın adı elle yazılır mı: mağazanın ve yurt dışı şubesinin kasası (`kimlikZorunlu`). Verilmezse hayır */
  elleTeslim?: boolean;
  /** Seçili kapsamın adı kasanın şubesi değilse ("Tümü", "laffogato.net"): form hangi şubeye yazdığını söyler */
  scopeLabel: string | null;
  /**
   * Kasa raporu ayarları kartının çapası: ayarlar şube başına (docs/SUBE.md › Şube başına ayarlar), "Tümü"de her şube
   * bölümünde kendi kartı. Zilin bağlantısı (#rapor-alicilari) ilk bölüme iner
   */
  settings: string;
}

/**
 * Kasa raporu şube başınadır: günün raporu, devir zinciri, yazarkasa Z sırası, ModPOS föyü ve ay satırı şubenin kendi
 * kasasınındır. Sayfa bu yüzden hep TEK kasanın kapsamında okunur (`withBranchScope`):
 * - "Tümü"de yöneticinin günden güne görünümü her açık şubeyi kendi bölümünde gösterir. Tek listede aynı günün iki
 *   raporundan biri düşüyor, toplamlar tek şubeyi sayıyor ve devir şubeler arasında karşılaştırılıyordu.
 * - Form (personel, yöneticinin günü) raporun yazılacağı şubenin kasasıdır: seçili fiziksel şube, "Tümü" ya da online
 *   kanalda Tuzla (`currentTillBranch`). Form kasanın kimliğini gönderir, kaydetme oraya yazar (`formTillBranch`;
 *   başka sekmede seçici değişse de). Önceden form "Tümü"de koşulsuz okuyup Marina'nın raporunu gösterirken kayıt
 *   Tuzla'ya iniyordu.
 */
async function CashContent({ searchParams }: { searchParams: PageProps<"/panel/kasa">["searchParams"] }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  const user = await requireUser("sube");
  const sp = await searchParams;
  // Şube sorusu ve "birden çok kasa" kişinin görebildiği şubelerle (KP-56 kural b, `gorunurSubeler`): şubesiz personele mağaza
  // ve yurt dışı şubesinin düğmesi çıkmaz; görebildiği tek kasa kalınca soru hiç sorulmaz. Yönetici, müdür ve kilitli
  // personelde liste kütüğün kendisi (bugünkü gibi)
  const [scope, g] = await Promise.all([currentBranchScope(), gorunurSubeler()]);
  const branches = g.kutuk;
  // "Tümü"nün şube şube görünümü ana para birimindeki kasalarla (P4: yabancı para birimli şubenin kasası Tümü'de çizilmez)
  const tills = toplamaSubeleri(g.subeler);
  const many = tills.length > 1;
  // "Tümü"de şube şube görünüm: bütün şubeleri gören ve rakam gören rol (yönetici); müdür şubesine kilitli
  // yönetici-kapsamı: sube `tills` kişinin görebildiği kasalar (gorunurSubeler)
  if (can(user.role, "sube.tumu") && can(user.role, "kasa.rakam") && tumuMu(scope) && many && !isDay(pick(sp.gun))) {
    const parts = await Promise.all(
      tills.map((b, i) => withBranchScope(b.id, () => cashContentFor(user, sp, { till: b.id, branch: { id: b.id, name: b.name }, isTuru: b.businessType, metinDili: subeDili(b.locale), scopeLabel: null, settings: i === 0 ? "rapor-alicilari" : `rapor-alicilari-${b.id}` }, dil))),
    );
    return (
      <div className="space-y-8">
        <nav className="flex flex-wrap items-center gap-2" aria-label={soz.sayfa.subelerinKasalari}>
          <span className="text-sm text-ink-mute">{soz.sayfa.tumuHerSubeninKasasi}</span>
          {tills.map((b) => (
            <ButtonLink key={b.id} href={`#kasa-${b.id}`} variant="secondary" size="sm">
              {b.name}
            </ButtonLink>
          ))}
        </nav>
        {parts.map((part, i) => (
          <section key={tills[i].id} id={`kasa-${tills[i].id}`} aria-label={soz.sayfa.kasasi(tills[i].name)} className="scroll-mt-20">
            <SayfaParasi kapsam={tills[i].id}>
              <SayfaIsYeri kapsam={tills[i].id}>{part}</SayfaIsYeri>
            </SayfaParasi>
          </section>
        ))}
      </div>
    );
  }
  // "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa (personel ya da yöneticinin günü) form çizilmeden önce
  // şube sorulur: önceden form sessizce Tuzla'nın kasasını açıyordu (şube kapsamı C P1-5). Şubesine kilitli personelin
  // seçimi zaten kendi şubesidir. Seçili yabancı para birimli şube de kendi kasasıdır (P12; kapsamKasalari): "Tümü"nün
  // listesinde yok (P4) ama seçildiğinde soru sorulmaz, sayfa o kasayla açılır (gün sonu e-postasının bağlantısı ona gider)
  if (many && !kapsamKasalari(scope, g.subeler).some((b) => b.id === scope)) {
    return (
      <BranchChooser
        title={soz.sayfa.hangiSubeninKasasi}
        description={soz.sayfa.kasaRaporuSubeBasina}
        path="/panel/kasa"
        params={{ gun: pick(sp.gun) }}
        branches={tills}
      />
    );
  }
  const till = await currentTillBranch();
  const own = branches.find((b) => b.id === till);
  const view: KasaView = {
    till,
    branch: many && own ? { id: own.id, name: own.name } : null,
    isTuru: own?.businessType,
    odemeler: own ? odemeAlanlari(own) : undefined,
    whatsappHere: own ? bolumTipteAcik("kasaWhatsapp", own) : true,
    metinDili: subeDili(own?.locale),
    mobilPara: own ? mobilParaAcik(own) : false,
    // Yalnız yabancı para birimli şubede okunur: Türk lirası kasalarında ek sorgu yok
    gecisGunuYok: own !== undefined && !anaParaSubesi(own) && (await loadBranchSwitchDay(own.id).catch(() => "")) === null,
    turkiyeCihazi: own ? turkiyeCihaziOf(own.country) : true,
    elleTeslim: own ? kimlikZorunlu(own) : false,
    scopeLabel: many && scope !== till ? branchScopeLabel(scope, branches, dil) : null,
    settings: "rapor-alicilari",
  };
  // Para birimi kasanın şubesinin (docs/PARA-BICIMI.md): sayfa verisiyle aynı kapsam
  return (
    <SayfaParasi kapsam={till}>
      <SayfaIsYeri kapsam={till}>{await withBranchScope(till, () => cashContentFor(user, sp, view, dil))}</SayfaIsYeri>
    </SayfaParasi>
  );
}

/** Tek kasanın sayfası; çağıran `withBranchScope` içinde çağırır (bütün okumalar o şubenin) */
async function cashContentFor(user: CurrentUser, sp: Awaited<PageProps<"/panel/kasa">["searchParams"]>, view: KasaView, dil: Dil) {
  const soz = kasaMetin(dil);
  // Rakam gören rol yöneticinin görünümünü alır (docs/ROLLER.md): müdür şubesinde düzeltir.
  // Yalnız yöneticinin kalanlar (kasanın rapor ayarları, tedarikçi önerileri) `owner` ile
  const audience = cashAudience(user.role);
  const admin = audience === "admin";
  // yönetici-kapsamı: sube kasanın kendisi zaten kişinin şubesi (`view.till`)
  const owner = user.role === "admin";
  // Tedarikçinin adı, ödeme bağı ve önerileri işletme geneli: sınırlı yöneticide işletme geneli onun değilse müdürdeki gibi kilitli
  const cari = isletmeDuzeyi(user) === "admin";
  // Kasadan çıkanın bütün kategorileri (maaş, kira, reklam): yönetici. Müdür personelin kategorilerini seçer,
  // öbür satırların kategori adını görmez (kişisel ücret; docs/ROLLER.md › Kararlar)
  const allCategories = can(user.role, "kategori.tum");
  const today = businessDate();
  const gun = pick(sp.gun);
  // Personel bugünü ve dünü girer; yönetici herhangi bir geçmiş günü açar. Dünden eski, raporu girilmemiş son 14 gün
  // personele geç rapor olarak açılır (yöneticinin onayıyla; docs/KASA-RAPORU.md › Geç rapor)
  // İşlev olarak çağrılır (bileşen olarak değil): okumaları bu kasanın kapsamında kalsın
  // AsilPOS gününün gün sonu geldiyse (gün sonu tam, 24 Kasım 2026) personelin 14 güne kadar tek işi gün sonu fotoğrafı:
  // geç rapor ve onay yok, rakamlar AsilPOS'tan
  if (!admin && isDay(gun) && staffLateDay(gun)) {
    const asilposPhoto = await asilposPhotoState(getDb(), gun, view.till, "staff").catch(() => null);
    if (asilposPhoto) return StaffAsilposDay({ date: gun, view, photo: asilposPhoto });
  }
  // Kasanın şubesinin para biçimi (Kenya'da KES, Türkiye'de bugünkü Türk lirası işlevleri)
  // WhatsApp metni şubenin dilindedir (docs/DIL.md): biçimi `metinParasi`, ekranınki kişinin dilinde
  const metinParasi = await seciliPara(view.till);
  const para = ortakBicim(dil).paraBicimi(metinParasi.birim);
  const { money } = para;
  if (!admin && isDay(gun) && staffLateDay(gun) && (await staffLateDayOpen(gun))) return StaffLateDay({ date: gun, user, view });
  let date = isDay(gun) && gun <= today ? gun : today;
  if (!admin && !staffCanReport(date)) date = today;
  const showForm = !admin || isDay(gun);

  const settings = await loadCashSettings(view.till);
  // E-postanın gittiği adres sayısı: personel hesabına ait adres gönderimde düşer, gönderim kurulmamışsa hiç gitmez
  // (report-email.ts); formun Sonuç kartı buna göre "e-posta gider" ya da "WhatsApp ile paylaşın" der (UI-05)
  const mailTo = showForm ? await cashMailTo(settings, view.till) : 0;
  const storage = photoStorage();
  const [report, carry, recent, waste, ai, outs, categories, next, counters, prevOkc, asilposRead, asilposBranch] = await Promise.all([
    // Sunucu sütunları (yazarkasa kümülatifi, yazarkasa dışı tahsilat) yalnız yöneticinin DTO'sunda; e-postanın ham hatası
    // yalnız gerçek yöneticiye (müdür sabit metni alır; bulgu 9)
    showForm ? getCashReport(date, audience, undefined, user.role) : Promise.resolve(null),
    showForm ? previousCarryOver(date) : Promise.resolve(null),
    // Kör kasa (bulgu 0): AsilPOS günlerinin sayımı personelin listesine gelmez
    admin ? Promise.resolve([]) : cashReportsBetween(addDays(today, -6), today).then((r) => blindForStaff(r, "staff")),
    showForm ? dayWaste(date, undefined, dil) : Promise.resolve(null),
    aiStatus(),
    showForm ? cashOutsOn(date) : Promise.resolve([]),
    showForm ? cashOutCategories(allCategories ? "admin" : "staff") : Promise.resolve([]),
    // Sonraki günün raporu: açılışı bu raporun devriyle karşılaştırılır; varsa personel bu raporu düzeltemez
    showForm ? nextReportAfter(date) : Promise.resolve(null),
    // Kasayı sayan: bu kasayı sayabilecekler (şube kapsamı C P2-3)
    showForm ? cashCounters(view.till) : Promise.resolve([]),
    // Önceki yazarkasa Z'si: forma yalnız gün ve numara gider (Z no denetimi); kümülatif yalnız yöneticinin satırında
    showForm ? previousOkc(date) : Promise.resolve<OkcPrev>({ z: null, cum: null }),
    // Günün kasası ve AsilPOS'un bu günün sonu ("AsilPOS'tan doldur", docs/ASILPOS.md): yalnız geçiş gününden sonraki
    // günlerde; okunamazsa (null) form ModPOS'a göre açılır, bant görünmez; kör kasa kapalı kalır (staffBlindView)
    showForm ? loadKasaAsilpos(date, undefined, undefined, dil).catch(() => null) : Promise.resolve(NO_ASILPOS),
    // AsilPOS kasaları (kütükten; okunamazsa null: eski kurulumun şubesi kasa sayılır, kör kasa kapalı kalır)
    loadPosTillIds()
      .then((t) => t.ids)
      .catch(() => null),
  ]);
  const [revisions, proposedMap, dayRequests, adminRequests, myRequests, lateDays, outRequests, oldDays, closedMine] = await Promise.all([
    report && report.revision > 1 ? cashRevisionsFor([report.id]) : Promise.resolve([]),
    report && report.revision > 1 ? proposedByForReports([report.id]) : Promise.resolve(new Map<number, Map<number, string>>()),
    // Personel: bu raporun bekleyen istekleri (kendisininki tam, başkalarınınki yalnız adı); yönetici: formdaki bant
    !admin && report ? pendingCashForDay(date, user, dil) : Promise.resolve(null),
    admin && showForm ? pendingCashForDayAdmin(date) : Promise.resolve([]),
    admin ? Promise.resolve([]) : myCashRequests(user.id),
    // Personel: dünden eski, raporu girilmemiş son 14 gün (geç rapor)
    admin ? Promise.resolve([]) : staffLateDays(user),
    // Personel: bu günün kasadan çıkan istekleri (kendisininki satırın kendisi, başkalarınınki yalnız ad) ve eski günler
    admin ? Promise.resolve(null) : staffCashOutRequests(date, user),
    admin ? Promise.resolve([]) : staffOldCashOutDays(),
    // Personel: "Kapalı gün bildirimlerim" (son 30 gün; Özel günler bölümü 4 Aralık 2026'da kaldırıldı, liste buraya geldi)
    admin ? Promise.resolve([]) : ownClosedRequests(user),
  ]);
  const proposedBy = report ? Object.fromEntries(proposedMap.get(report.id) ?? []) : undefined;
  // Kör kasa (bulgu 0; src/lib/asilpos/kor-kasa.ts): AsilPOS'un şubesinin AsilPOS gününde personel sayımı görmez. Rapor
  // açılış, sayılan, teslim ve farkı sıfırlanmış gider (blindReport); önceki devir, ertesi günün açılışı, sürümler,
  // istekler ve AsilPOS'un açılış / sayım alanları hiç gitmez; WhatsApp metni sayımsız (aşağıda); rapor salt okunur.
  // AsilPOS okuması düşerse kapalı kalır: AsilPOS'un şubesinin kasasında personele kör (staffBlindView)
  const asilposState = asilposRead ?? NO_ASILPOS;
  const blind = staffBlindView({ admin, till: tillIdsOf(asilposBranch, view.till), asilposDay: asilposRead ? asilposRead.asilpos : null });
  const shownReport = report && blind ? blindReport(report) : report;
  // Kör sayım (Tuzla; docs/KASA-RAPORU.md › Kör sayım): personel kilidi alır (sayım kilitlenmeden fark çizilmez), yönetici
  // sayım geçmişini ve uyarıyı görür. AsilPOS'un kör gününde yok (sayım AsilPOS'ta). "Kime" seçicisinin yöneticileri
  const [countState, kimeAdmins] = showForm && !blind ? await Promise.all([blindCountState(date, view.till), handoverAdmins(view.till)]) : [null, []];
  // AsilPOS gününün gün sonu fotoğrafı (gün sonu tam): gün sonu geldiyse ve rapor elle girilmediyse; personelin tek işi
  const asilposPhoto = showForm && asilposState.asilpos ? await asilposPhotoState(getDb(), date, view.till, audience).catch(() => null) : null;
  // Fotoğraf istenmeyen şubede (P12; Türkiye'nin cihazları yok, AsilposPhotoNeed.istenmez) kart yok
  const photoCard = asilposPhoto && !fotografIstenmez(asilposPhoto) ? (
    <AsilposPhotoCard
      date={date}
      branchId={view.till}
      state={asilposPhoto}
      storage={storage.available}
      reading={ai.state}
      // yönetici-kapsamı: sube kasa kişinin şubesi (view.till)
      admin={admin ? { check: asilposPhoto.check, bankPos: report?.bankPos ?? null, canWrite: isAdmin(user.role) } : null}
    />
  ) : null;
  // Personel bugünü ve dünü düzenler; ertesi günün raporu girildiyse o gün kapanır (kasadan çıkanlar ve fotoğraflar da)
  const staffOpen = staffDayEditable(date, { hasReport: Boolean(report), laterReport: next !== null });
  const canEdit = admin || staffOpen;
  // Personel yalnız kendi seçebildiği kategorilerin adını görür (yöneticinin maaş, kira gibi seçimi adıyla görünmez)
  const staffCats = new Set(categories.map((c) => c.id));
  // Tedarikçi ödemesine bağlı satırlar (docs/TEDARIKCILER.md "Hesap hareketleri"): yönetici satırda tedarikçiyi ve
  // önerileri görür, personel yalnız kilidi; personelin satır verisi beyaz listeyle kurulur (ödeme bağı gitmez)
  const ids = outs.map((o) => o.id);
  // Tedarikçi kartları kafelerindir: mağazanın ve yurt dışı şubesinin kasasında adları önerilmez
  const kasaSubesi = (await gorunurSubeler()).kutuk.find((b) => b.id === view.till);
  const tedarikciOnerisi = !kasaSubesi || !kimlikZorunlu(kasaSubesi);
  const [linked, supplierNames, cariHints] = showForm
    ? await Promise.all([cari ? Promise.resolve(new Set<number>()) : loadLinkedCashOuts(ids), tedarikciOnerisi ? loadSupplierNames() : Promise.resolve([]), cari && ekranParadaAcik("/panel/tedarikciler", para.birim) ? loadKasaCariHints(ids, today) : Promise.resolve({})])
    : [new Set<number>(), [], {}];
  const adminCategoryRow = (o: (typeof outs)[number]) => o.categoryId !== null && !staffCats.has(o.categoryId);
  const hideName = (o: (typeof outs)[number]) => (adminCategoryRow(o) ? { ...o, categoryName: null } : o);
  // Müdür (ownerRowAmountOnly): yöneticinin kategorisindeki (maaş, kira, avans) satır yalnız türü ve tutarıyla; yeri,
  // açıklaması, fişi ve fotoğrafı da gitmez (kişinin adı ve ücreti serbest metinde). Satırlar, formun özeti ve WhatsApp
  // metni bundan kurulur (docs/ROLLER.md › Kararlar). Öbür rollerde olduğu gibi
  const shownOuts = await cashOutsShownTo(user.role, outs);
  // Tedarikçi ödemesine bağlı satır yöneticiden başkasına kilitli görünür (cari yalnız yöneticinin; sunucu da reddeder:
  // persist › lockCashOutLink, deleteCashOut › assertCashOutDeletable gerçek role bakar). Müdüre yöneticinin
  // kategorisindeki (maaş, kira) satır da kilitli: düzeltmesi ve silinmesi yöneticinin (writeCashOut, assertOwnerRowOpen)
  const lockRow = (o: (typeof outs)[number]) => (cari ? o : { ...o, locked: linked.has(o.id) || (!allCategories && adminCategoryRow(o)) });
  const dayOuts: CashOutView[] = admin
    ? allCategories
      ? outs.map(lockRow)
      : shownOuts.map((o) => lockRow(hideName(o)))
    : outs.map((o) => staffCashOutRow(hideName(o), linked.has(o.id)));
  // Raporun fotoğraf bilgisi: WhatsApp metninin "📷 … fotoğrafı panelde" ve "Fotoğraftan farklı yazılan" satırları
  // e-postadakiyle aynı olsun diye personelin girebildiği her günde (cashReportWhatsapp'ın kuralı). Fotoğrafların
  // kendisini (küçük resim, büyütme) yalnız görebilen görür: yönetici ya da personelin hâlâ düzenleyebildiği gün
  // (/api/foto'nun kuralı, staffDayOpen); kapanan günde personel küçük resim yerine fiş simgesini görür (403 olmasın)
  const photoInfo = report && (admin || staffCanReport(date)) ? (await cashReportPhotoInfo([report], audience)).get(report.id) : undefined;
  const showPhotos = canEdit;
  // Personel: rapora bağlı Z / POS fotoğrafının kaldırılmasını isteyebilir mi (fotoğraf başına; tek Z ya da okuma farkı varsa hayır)
  const removal = !admin && report && showPhotos && photoInfo?.photos.length ? await photoRemovalStates(report, photoInfo.photos) : undefined;
  // AsilPOS'un otomatik gününde personel fotoğraf ↔ rapor farkını ve notun yönetici yönergesini görmez (metinde de).
  // Kapalı kalır: fotoğraf durumu okunamadıysa (ya da AsilPOS'un günü okunamadıysa) raporun kendi kaydı karar verir, o da
  // okunamazsa gizli (staffAsilposAutoOf)
  const staffAsilposAuto = staffAsilposAutoOf({
    admin,
    hasReport: Boolean(report),
    photoAuto: asilposPhoto ? asilposPhoto.auto : null,
    reportAuto: !admin && report && !asilposPhoto?.auto ? await asilposAutoReport(getDb(), report.id).catch(() => "error" as const) : false,
  });
  // Kör kasa (bulgu 0; sahibin isteği, 28 Kasım 2026): personelin AsilPOS gününde metin sayımsızdır (whatsappText blind):
  // açılış, sayılan, teslim, olması gereken, fark ve devir yok; açılış ↔ devir ve "Değişen" yok, yalnız sayan. Sayımsız
  // raporla ve AsilPOS'un sayımsız günüyle kurulur (AsilPOS'tan farklı yazılanlar personelin kartındaki gibi); notu metin
  // kendisi süzer. Yönetici ve ModPOS günü eskisi gibi
  // Yabancı şubede WhatsApp metni yok (KP-10; view.whatsappHere). Metin şubenin dilinde: okuyanın dili onu değiştirmez
  const metinDili = view.metinDili ?? "tr";
  const metinZayisi = report && metinDili !== dil ? await dayWaste(date, report.branchId, metinDili) : waste;
  const whatsapp = report && view.whatsappHere !== false
    ? (() => {
        if (blind) {
          const uncounted = blindReport(report);
          const extras = extrasFrom(photoInfo, shownOuts, uncounted, { asilpos: asilposState.asilpos, day: asilposState.day ? blindAsilposDay(asilposState.day) : null }, metinDili);
          const text = whatsappText(
            uncounted,
            {
              by: report.submittedByName,
              revision: report.revision,
              waste: metinZayisi,
              branchName: view.branch?.name ?? null,
              ...extras,
              photoDiffs: staffPhotoDiffs(extras.photoDiffs ?? null, { admin, asilposAuto: staffAsilposAuto }),
              countedBy: report.countedByName,
              para: metinParasi,
            },
            { blind: true, dil: metinDili },
          );
          return { text, link: whatsappLink(text, settings.whatsapp) };
        }
        const extras = extrasFrom(photoInfo, shownOuts, report, asilposState, metinDili);
        const shown = staffAsilposAuto ? { ...report, note: staffAutoNote(report.note, report, metinDili, "gonderi") } : report;
        const text = whatsappText(shown, {
          by: report.submittedByName,
          revision: report.revision,
          waste: metinZayisi,
          // Birden çok kasa açıkken başlıkta kasanın şubesi (e-postadaki gibi)
          branchName: view.branch?.name ?? null,
          ...extras,
          photoDiffs: staffPhotoDiffs(extras.photoDiffs ?? null, { admin, asilposAuto: staffAsilposAuto }),
          ...integrityOf(report, carry, next, revisions, metinParasi, metinDili),
          para: metinParasi,
        }, { dil: metinDili });
        return { text, link: whatsappLink(text, settings.whatsapp) };
      })()
    : null;
  // Kasayı sayan: etkin kullanıcılar; raporda kayıtlı sayan artık pasifse "(pasif)" ekiyle seçili kalır
  const counterId = report ? (report.countedBy ?? report.submittedBy) : user.id;
  const counterOptions =
    report && counterId !== null && !counters.some((c) => c.id === counterId)
      ? [...counters, { id: counterId, name: soz.sayfa.pasif(report.countedByName ?? report.submittedByName) }]
      : counters;
  const photoUi = { storage: storage.available, reading: ai.state, admin, me: user.name };
  // AsilPOS gününde personel Kasa sayfasından kasadan çıkan ve zayi / ikram eklemez (sahibin kararı, 24 Kasım 2026): harcama
  // AsilPOS'un kasa hareketlerinden, ikram / zayi / iptal gün sonundan gelir. Yönetici ekler; sunucu personelin eklemesini reddeder
  const entryClosed = staffAsilposEntryClosed({ admin, asilposDay: asilposState.asilpos });
  // Günün zayi ve ikramı: kasa raporuyla birlikte gider (ModPOS'ta ödenmez görünen ikramla karşılaştırılır). Tek satır,
  // personelde formdan ÖNCE: metni "kasa raporundan önce girin" derken kart Gönder'in altında duruyordu (inceleme).
  // AsilPOS gününde personelin satırı yok (Kasadan çıkanlar kartı söyler), yalnız gelenler
  const wasteItems = waste ? [waste.ikram ? { label: soz.sayfa.ikram, text: waste.ikram } : null, waste.zayi ? { label: soz.sayfa.zayi, text: waste.zayi } : null].filter((x) => x !== null) : [];
  // Mağazada kırılan ve atılan ürün Stok çıkışı'na okutulur (Zayi & ikram kafenin ekranı, mağazada kapalı). Kart çıkış
  // belgelerini okumaz: "girilmedi" ya da "yok" demez (belge tamamlanmış olabilir), yönergesi ve düğmesi herkese her gün durur
  const magaza = isTuruOf(view.isTuru) === "perakende";
  const wasteCard = waste ? (
    <Card>
      <div className="space-y-2 px-5 py-4 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sunken text-ink" aria-hidden="true">
            <Gift size={18} strokeWidth={1.75} />
          </span>
          <p className="min-w-0 flex-1">
            <span className="font-semibold text-ink">{magaza ? soz.sayfa.ikramVeHasar : soz.sayfa.zayiIkram}</span>
            {wasteItems.length || magaza ? null : <span className="text-ink-mute"> · {entryClosed || waste.asilpos?.received ? soz.sayfa.yok : soz.sayfa.girilmedi}</span>}
          </p>
          {magaza ? (
            <ButtonLink href={MAGAZA_STOK_CIKISI_YOLU} variant="secondary" size="sm">
              {soz.sayfa.stokCikisi}
            </ButtonLink>
          ) : entryClosed ? null : (
            <ButtonLink href={`/panel/zayi?gun=${date}`} variant="secondary" size="sm">
              <Gift size={14} />{" "}{soz.sayfa.ekle}
            </ButtonLink>
          )}
        </div>
        {wasteItems.map((w) => (
          <p key={w.label} className="break-words">
            <span className="font-medium text-ink">{w.label}:</span> <span className="text-ink-soft">{w.text}</span>
          </p>
        ))}
        {magaza || (!wasteItems.length && !entryClosed) ? (
          <p className="text-[13px] leading-5 text-ink-mute">
            {magaza ? soz.sayfa.magazadaAtilan : waste.asilpos ? soz.sayfa.atilanYaDaHammadde : soz.sayfa.odenmedenVerilenYaDa}
          </p>
        ) : null}
        {/* AsilPOS gününde (geçiş gününden itibaren) ürün ikramı AsilPOS'tan; panele girilen ürün ikramı sayılmaz */}
        {waste.asilpos?.received && waste.asilpos.notCounted ? (
          <p className="text-[13px] leading-5 text-warn">{soz.sayfa.paneleGirilenUrunIkrami(waste.asilpos.notCounted)}</p>
        ) : null}
      </div>
    </Card>
  ) : null;
  // Önceki gün iadeleri (KP-17a, mağaza kasası): AsilPOS gününde ve iade varken ayrı kart; kafede yok
  const iadeCard =
    asilposState.asilpos && asilposState.day?.iadeler ? <IadeCard iadeler={asilposState.day.iadeler} zTotal={Number(asilposState.day.prefill.values.zTotal?.value ?? 0)} para={para} dil={dil} /> : null;
  // laffogato.net'in o günkü online satışı: bilgi satırı, sayfayı bekletmez (site gelene kadar boş, gelmezse yok)
  const siteRow = showForm ? (
    <Suspense fallback={null}>
      <SiteDayRow date={date} till={view.till} karaoke={can(user.role, "karaoke.tutar")} kasa={asilposState.asilpos ? "AsilPOS" : "Eski kasa"} /> {/* dil-sabit: kasanın kodu, sözü kasaHal yazar */}
    </Suspense>
  ) : null;
  const form = showForm ? (
    <CashForm
      // Kasa da anahtarda: seçici değişince yarım kalan form öbür kasanın formu olarak kalmasın
      key={`${view.till}:${date}:${report?.revision ?? 0}`}
      date={date}
      branchId={view.till}
      report={shownReport}
      carry={blind ? null : carry}
      whatsapp={whatsapp}
      recipients={mailTo}
      canEdit={canEdit && !blind}
      photoUi={photoUi}
      saved={report ? { photos: showPhotos ? (photoInfo?.photos ?? []) : [], readings: photoInfo?.readings ?? [] } : null}
      cashOuts={dayOuts}
      next={blind ? null : next}
      counters={counterOptions}
      me={{ id: user.id, name: user.name }}
      revisions={blind ? [] : revisions}
      locked={!admin && Boolean(report) && !staffOpen && next !== null}
      requests={blind ? null : dayRequests}
      proposedBy={blind ? undefined : proposedBy}
      photoRemoval={removal}
      // yönetici-kapsamı: sube fotoğraf kasanın raporunun; eylem yine denetler
      canDeletePhoto={isAdmin(user.role)}
      prevOkcZ={prevOkc.z}
      // Kartla bahşiş ve cari tahsilatı personelde de düşer: form, kayıtlı görünüm ve WhatsApp aynı kuralla (G11)
      // Önceki gün iadelerinin bloğu tarayıcıya gitmez (formAsilposDay): form yalnız till.iade'yi kullanır, kart sunucuda
      asilpos={formAsilposDay(blind && asilposState.day ? blindAsilposDay(asilposState.day) : asilposState.day)}
      asilposMode={asilposState.asilpos}
      asilposAuto={admin ? (asilposPhoto?.auto ?? false) : staffAsilposAuto}
      // AsilPOS gününün gün sonu fotoğrafının adı ("Banka POS Z" yerine "Pavo gün sonu fişi")
      asilposPhotoLabel={asilposPhoto ? asilposPhotoLabel(asilposPhoto.need, dil) : undefined}
      // Gün sonu geldiyse yazarkasanın fişi "Gün sonu fotoğrafı" kartından (formda ikinci seçici yok)
      dayPhotoCard={photoCard !== null}
      odemeler={view.odemeler}
      blindCount={!admin && countState?.on ? { lock: lockOf(countState.rows) } : null}
      handoverAdmins={kimeAdmins}
      mobilPara={view.mobilPara === true}
      turkiyeCihazi={view.turkiyeCihazi !== false}
      elleTeslim={view.elleTeslim === true}
      // Kümülatif ve yazarkasa dışı tahsilat yalnız yöneticiye: personelin yükünde anahtarı da yok
      // yönetici-kapsamı: sube kasa kişinin şubesi (view.till)
      {...(admin && report ? { okcAdmin: okcAdminView(report, photoInfo?.readings ?? [], prevOkc.cum ?? null, isAdmin(user.role), para, dil) } : {})}
    />
  ) : null;
  // Yönetici: bu gün için personelin bekleyen istekleri (Onaylar'daki karta götürür; yöneticinin düzeltmesi isteği kapatmaz)
  const adminBand = adminRequests.length ? (
    <Notice
      tone="warn"
      title={soz.sayfa.buGunIcinPersonel(adminRequests.length)}
      text={adminRequests.map((r) => (
        <span key={r.id} className="flex flex-wrap items-center gap-x-2">
          <span className="min-w-0">
            {r.kind === "kasa-silme"
              ? soz.sayfa.raporunSilinmesiniIstedi(r.requestedByName)
              : r.kind === "kasa-gec"
                ? soz.sayfa.buGununRaporunuOnaya(r.requestedByName, dayLocativeTR(todayTR(new Date(r.createdAt)), dil))
                : soz.sayfa.duzeltmeOnerisiBekliyor(genitive(r.requestedByName, dil))}
          </span>
          <NoticeLink href={`/panel/onaylar#istek-${r.id}`}>{soz.sayfa.onaylarBakin}</NoticeLink>
        </span>
      ))}
    />
  ) : null;
  // Gün içinde kasadan çıkanlar: gün boyunca kullanılan kart (akşam formu boşken de)
  const outsCard = showForm ? (
    <CashOutsCard
      isTuru={view.isTuru}
      date={date}
      branchId={view.till}
      today={date === today}
      lines={dayOuts}
      categories={categories}
      canEdit={canEdit}
      showPhotos={showPhotos}
      admin={admin}
      me={user.name}
      storage={storage.available}
      reading={ai.state}
      reported={report ? { amount: report.cashOut, note: report.cashOutNote, noteAuto: report.cashOutNoteAuto } : null}
      locked={!admin && !staffOpen}
      requests={outRequests}
      oldDays={oldDays}
      supplierNames={supplierNames}
      hints={cariHints}
      asilposEntryClosed={entryClosed}
    />
  ) : null;
  // Yöneticinin kör sayım satırları: sayım geçmişi, kilitlendikten sonra değiştiyse ya da raporla tutmuyorsa turuncu
  const countWarn = admin && countState?.rows.length ? countAttention(countState.rows, report?.countedCash ?? null, para, dil) : null;
  const countCard =
    admin && countState?.rows.length ? (
      <Notice
        tone={countWarn ? "warn" : "neutral"}
        size="sm"
        title={countWarn ?? /* dil-sabit: sözlük anahtarı */ <Terim ad="kör sayım">{soz.sayfa.korSayim}</Terim>}
        text={countLines(countState.rows, para, dil).map((l, i) => (
          <span key={i} className="block">
            {l}
          </span>
        ))}
      />
    ) : null;
  const yesterday = addDays(today, -1);
  // Raporsuz geçmiş gün: "Kafe kapalıydı" (personel yalnız dün için, yöneticinin onayıyla; yönetici doğrudan)
  const closedBar = showForm && !report && date < today ? await closedBarFor(date, admin, user, yesterday, view, dil) : null;
  const dayChips = (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={soz.sayfa.raporGunu}>
      {admin && isDay(gun) ? (
        <ButtonLink href="/panel/kasa" variant="ghost" size="sm">
          <ArrowLeft size={14} />{" "}{soz.sayfa.gundenGune}
        </ButtonLink>
      ) : null}
      {[today, yesterday].map((d) => (
        <ButtonLink key={d} href={`/panel/kasa?gun=${d}`} variant={d === date ? "primary" : "secondary"} size="sm" aria-current={d === date ? "page" : undefined}>
          {d === today ? soz.sayfa.bugun : soz.sayfa.dun} · {longDateTR(d, dil).split(" ").slice(0, 2).join(" ")}
        </ButtonLink>
      ))}
      {admin && isDay(gun) && date !== today && date !== yesterday ? <Badge tone="blue">{longDateTR(date, dil)}</Badge> : null}
      <TillBadge view={view} />
    </div>
  );

  // AsilPOS'un gün sonu geldi ama rapor yok (AsilPOS'ta sayım yok): personele form değil, yalnız fotoğraf (rapor AsilPOS'tan gelir)
  const waitingAsilpos = asilposPhoto !== null && !report;
  // AsilPOS gününde gün sonu henüz gelmedi (son denetim, 24 Kasım 2026): personel rakam girmez, rapor AsilPOS'tan gelir.
  // Yönetici formu görür (AsilPOS göndermezse yedek); sunucu da personelin yazımını reddeder (saveCashReport)
  const beforeDayEnd = staffBeforeAsilposDayEnd({ admin, asilposDay: asilposState.asilpos, dayEnd: asilposState.day !== null, hasReport: Boolean(report) });
  // Gün sonundan önceki metin cihaza göre (Tuzla'nın Beko'sunda Pavo anılmaz); yalnız o notice için okunur
  // Türkiye'nin cihazı olmayan şubede (P12) fotoğraf istenmez, metin AsilPOS'ta biter
  const beforeDayEndBeko = view.turkiyeCihazi === false ? "cihazsiz" : !admin && beforeDayEnd ? await asilposIsBeko(getDb(), view.till).catch(() => false) : false;
  if (!admin) {
    return (
      <div className="space-y-4">
        <ScopeNote view={view} />
        {dayChips}
        {closedBar}
        {/* AsilPOS günü: personelin tek işi gün sonu fotoğrafı, en üstte; rakamlar AsilPOS'tan (alt başlık söyler) */}
        {asilposState.asilpos ? (
          <>
            {photoCard}
            {waitingAsilpos ? (
              <Notice tone="warn" title={asilposStaffNoCount(dil).title} text={asilposStaffNoCount(dil).text} />
            ) : beforeDayEnd ? (
              <Notice tone="neutral" title={soz.sayfa.kasaRaporuAsilposGelecek} text={staffBeforeDayEndTextOf(beforeDayEndBeko, dil)} />
            ) : (
              form
            )}
            {iadeCard}
            {outsCard}
            {wasteCard}
          </>
        ) : (
          // ModPOS günü: yeni raporda gün içinde kasadan çıkanlar ve zayi / ikram formdan önce (raporla birlikte giderler);
          // gönderilmiş raporun özeti en üstte
          <>
            {report ? form : null}
            {outsCard}
            {wasteCard}
            {report ? null : form}
          </>
        )}
        {siteRow}
        <LateDaysCard days={lateDays} storage={storage.available || view.turkiyeCihazi === false} isTuru={view.isTuru} turkiyeCihazi={view.turkiyeCihazi !== false} />
        <Card>
          <CardHeader icon={<ReceiptText />} title={soz.sayfa.son7Gun} description={soz.sayfa.gonderilenRaporlar} />
          <ul className="divide-y divide-line border-t border-line">
            {recent.length ? (
              recent.map((r) => (
                // Telefonda iki satır: üstte gün ve fark, altta gönderen ve Z (dar sütunda 4 satıra kırılıyordu)
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-5 py-2.5 text-sm sm:grid-cols-[9rem_minmax(0,1fr)_auto]">
                  <span className="font-medium text-ink">{shortDayTR(r.date, dil)}</span>
                  <span className="col-span-2 row-start-2 min-w-0 truncate text-ink-mute sm:col-span-1 sm:row-start-1">
                    {yazarDilinde(r.submittedByName, dil)} · Z {money(r.zTotal)}
                  </span>
                  {r.blind ? (
                    // Kör kasa: AsilPOS gününün farkı personele gösterilmez
                    <Badge tone="gray" className="col-start-2 row-start-1 justify-self-end sm:col-start-3">
                      {blindText(dil).badge}
                    </Badge>
                  ) : (
                    <Badge tone={DIFF_TONE[diffKind(r.cashDiff)]} dot className="col-start-2 row-start-1 justify-self-end sm:col-start-3">
                      {diffText(r.cashDiff, para, dil)}
                    </Badge>
                  )}
                </li>
              ))
            ) : (
              <li className="px-5 py-4 text-sm text-ink-mute">{soz.sayfa.henuzRaporYok}</li>
            )}
          </ul>
        </Card>
        <MyCashRequests requests={myRequests} />
        {/* Kapalı gün bildirimlerim: yalnız bildirim varken (boş kart günlük ekranı kalabalıklaştırmasın). Bildirim yokken de
            çapa yerinde: eski Özel günler adresi, yardım ve asistan /panel/kasa#kapali-gunler'e gönderir */}
        {closedMine.length ? <ClosedRequestsCard closed={closedMine} isTuru={view.isTuru} dil={dil} /> : <span id="kapali-gunler" aria-hidden className="block scroll-mt-24" />}
      </div>
    );
  }

  const ay = pick(sp.ay);
  const month = ay && /^\d{4}-(0[1-9]|1[0-2])$/.test(ay) && ay <= today.slice(0, 7) ? ay : today.slice(0, 7);
  const monthEnd = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const [monthReports, monthOuts, before, after, firstEver, entry, monthOkc, okcFirst, okcBefore, asilposOf, monthAsilpos] = await Promise.all([
    // Pencereye giden DTO'lar: e-postanın ham hatası yalnız gerçek yöneticiye (bulgu 9)
    cashReportsBetween(`${month}-01`, monthEnd, "admin", user.role),
    cashOutsBetween(`${month}-01`, monthEnd),
    // Açılış ↔ devir zinciri: ayın ilk raporu önceki ayın son raporuyla, son raporu sonraki ayın ilkiyle karşılaştırılır
    previousCarryOver(`${month}-01`),
    nextReportAfter(monthEnd),
    firstCashReportDate(),
    loadMonthEntry(month),
    // Yazarkasa (mali) Z'leri: ay kartının satırı, "Yazarkasa Z yok" rozetinin başlangıcı ve kümülatif zinciri (ayın
    // satırları; zincirin başı, önceki ayın son saklanan kümülatifi, previousOkc'tan okcMonthLine'a satır olarak eklenir)
    okcRows(`${month}-01`, monthEnd),
    firstOkcReportDate(),
    previousOkc(`${month}-01`),
    // Ayın AsilPOS günleri (yalnız geçiş gününden sonra): "AsilPOS'tan farklı" rozeti ve ayrıntısı (E-09)
    loadKasaAsilposDays(`${month}-01`, monthEnd).catch(() => () => NO_ASILPOS),
    // Raporsuz AsilPOS günlerinin yedek ay satırları (G6; yalnız geçiş gününden sonra): Gelir-gider'deki ay rakamıyla aynı
    asilposTillRows(getDb(), `${month}-01`, monthEnd),
  ]);
  // Kasanın rapor ayarları kartı (yalnız yönetici; düşen adresler E-53 kartta söylenir, "aynı" durumu şube başına)
  const settingsCard = owner ? await cashSettingsCardData(view.till) : null;
  const revised = monthReports.filter((r) => r.revision > 1).map((r) => r.id);
  const [monthRevisions, monthProposed, lateApproved, latePending, modposDay, modposOf, bankPos, asilposDetail] = await Promise.all([
    cashRevisionsFor(revised),
    proposedByForReports(revised),
    // Geç raporlar: onaylananlar (rapora göre) ve onay bekleyenler (güne göre)
    lateRequestsByReport(monthReports.map((r) => r.id), dil),
    pendingLateByDay(`${month}-01`, monthEnd),
    // ModPOS kasa föyü (docs/arsiv/MODPOS-API.md › Nerede görünür), yalnız yöneticiye: saklanan föy okunur, ModPOS'a istek
    // gitmez; okunamazsa kart, rozet ve satır görünmez, sayfa bozulmaz. Personel dalı bunları hiç okumaz
    // Föy ekrandaki raporun şubesinin (şube, gün); rapor yoksa seçili şubenin ("Tümü"de Tuzla): başka şubenin föyü bu
    // raporla karşılaştırılmaz (docs/arsiv/MODPOS-API.md › Şubeler)
    showForm ? loadKasaModpos(date, undefined, report?.branchId).catch(() => null) : Promise.resolve(null),
    loadKasaModposDays(`${month}-01`, monthEnd).catch(() => () => NO_MODPOS),
    // AsilPOS gününün Pavo – AsilPOS kart karşılaştırması (yalnız yöneticiye; okunamazsa kart görünmez)
    showForm && asilposState.asilpos ? loadAsilposBankPos(date, undefined, view.till).catch(() => null) : Promise.resolve(null),
    // AsilPOS gününün Faz 2 ayrıntısı (yazarkasadan geçmeyen, iptaller, yazarkasa Z no, KDV, düzeltme; yalnız yöneticiye)
    showForm && asilposState.asilpos ? (view.turkiyeCihazi === false ? loadCihazsizGunAyrintisi(date, view.till, dil) : loadAsilposDayDetail(date, undefined, view.till, dil)).catch(() => null) : Promise.resolve(null),
  ]);
  const checks = carryChecks(monthReports, before);
  const lastReport = monthReports[0];
  const afterCheck = after && lastReport ? carryCheck(after.date, after.openingCash, { date: lastReport.date, amount: computeCash(lastReport).carryOver }) : null;
  const carryByDate: Record<string, CarryCheck> = Object.fromEntries([...checks, ...(afterCheck ? [[after!.date, afterCheck] as const] : [])]);
  const revisionsById: Record<number, CashRevisionRow[]> = {};
  for (const r of monthRevisions) (revisionsById[r.reportId] ??= []).push(r);
  // Ayın açık günü ve cirosu nereden (Satışlar'daki ay bilgisi): tek satır, Satışlar'a bağlantı. Ay rakamına yedek açıksa
  // raporsuz günün kapanmış ModPOS föyü de (docs/arsiv/MODPOS-API.md › Ay rakamına yedek; kapalıyken föy okunmaz): Gelir-gider'deki
  // ay rakamıyla aynı. Ay ortasında başlayan ilk ay ilk satırla (rapor ya da föy), eksik gün ilk kasa raporundan.
  // Sonradan açılan şubenin açılış ayı yarım sayılmaz (tillOpenedOn; Gelir-gider'deki şube görünümüyle aynı)
  // İleri tarihli kapalı günler (L5, 4 Aralık 2026; eskiden Özel günler'de): kapalı günü işaretleyen rol (yönetici, müdür
  // şubesinde), günden güne görünümünde
  const closedAhead = !showForm && can(user.role, "isletme.yonet");
  const [monthModpos, firstModpos, tillScope, branchList, monthImported, firstDay, aheadRows] = await Promise.all([
    modposTillRows(getDb(), `${month}-01`, monthEnd),
    firstModposTillDay(getDb()),
    currentBranchScope(),
    listBranches(),
    // ModPOS'tan içe aktarılan günler (Ayarlar › ModPOS geçmişi), kasanın şubesinin: raporu ve kapanmış föyü olmayan gün,
    // Kasa raporu'nun sırasıyla (MODPOS_KASA_SIRASI: kasa raporu > kapanmış föy > içe aktarılan; kasaya giden uçta MP5'ten
    // beri içe aktarılan esastır, MODPOS_UC_SIRASI). Salt okunur bilgi satırı; ay özetine (totals), ay
    // rakamına (monthLine) ve tillRows'a girmez. Okunamazsa satır yok, sayfa bozulmaz. Gün açıkken liste çizilmez: okunmaz
    showForm ? Promise.resolve([]) : loadKasaImportedDays(getDb(), view.till, `${month}-01`, monthEnd).catch(() => []),
    // Ay seçicinin başı: şubenin en eski verisi (kasa raporu, föy, içe aktarılan gün). Okunamazsa undefined (veri yok
    // demek değil): seçici gizlenir, önceki ay oku eskisi gibi sınırsız kalır (kasaPrevMonth)
    showForm ? Promise.resolve(null) : loadKasaFirstDay(getDb(), view.till).catch(() => undefined),
    closedAhead ? loadClosedDaysAhead(view.till, today) : Promise.resolve([]),
  ]);
  // Raporun beklendiği ilk günden önceki günler "Rapor girilmedi" olmaz ve sayılmaz (docs/KASA-RAPORU.md › Raporun
  // beklendiği ilk gün); kaydı olan gün kalır. Gün açıkken liste çizilmez: okunmaz
  // Geçiş günü yokken hiçbir gün beklenmez (yarın: yalnız kaydı olan günler listelenir)
  const baslangic = showForm ? null : view.gecisGunuYok ? addDays(today, 1) : await kasaRaporBaslangici(view.till, firstDay).catch(() => null);
  const days = beklenenGunler(monthDays(month, today, monthReports), baslangic, new Set([...Object.keys(latePending), ...monthAsilpos.map((x) => x.date), ...monthModpos.map((x) => x.date), ...monthImported.map((x) => x.date)]));
  const firstRow = firstModpos !== null && (firstEver === null || firstModpos < firstEver) ? firstModpos : firstEver;
  const opened = tillOpenedOn(branchList.find((b) => b.id === tillScope));
  const monthLine = kasaMonthLine(
    resolveMonth(
      month,
      entry ?? undefined,
      tillMonths([...monthReports, ...monthAsilpos, ...monthModpos], addDays(today, -1), firstRow, undefined, undefined, firstEver ?? undefined, firstModpos, opened, { froms: null, tills: posTillIds(branchList) })[0],
    ),
    para,
   dil);
  const todays = monthReports.find((r) => r.date === today) ?? (month === today.slice(0, 7) ? null : await getCashReport(today, "admin", undefined, user.role));
  // Günden güne: fotoğraflı raporlar, fotoğraftan farklı yazılanlar ve günlerin kasadan çıkanları
  const [infos, photoBadges] = await Promise.all([cashReportPhotoInfo(monthReports, "admin"), asilposPhotoBadges(getDb(), monthReports.map((r) => r.id)).catch(() => new Map())]);
  // Tarayıcıya giden pencere satırı sheetCashOutsByDate'ten (kategori adı gitmez), günün WhatsApp metni extrasFrom'dan;
  // ikisi de müdürde yöneticinin kategorisindeki satırın yalnız tutarıyla (cashOutsShownTo; docs/ROLLER.md › Kararlar)
  const shownMonthOuts = await cashOutsShownTo(user.role, monthOuts);
  const outsByDate: Record<string, typeof monthOuts> = {};
  for (const o of shownMonthOuts) (outsByDate[o.date] ??= []).push(o);
  // Yöneticinin kayıtlı rapordaki kümülatif satırı: zincir ayın içinde eskiden yeniye son saklanan kümülatife bağlanır
  const okcAdmin: Record<number, OkcAdminView> = {};
  let lastCum = okcBefore.cum ?? null;
  for (const r of [...monthReports].reverse()) {
    // yönetici-kapsamı: sube görünüm düzeyi; kasa kişinin şubesi
    const view = okcAdminView(r, infos.get(r.id)?.readings ?? [], lastCum, isAdmin(user.role), para, dil);
    if (view) okcAdmin[r.id] = view;
    if (r.okcCumTotal != null && r.okcZNo) lastCum = { date: r.date, zNo: r.okcZNo, cumTotal: r.okcCumTotal, cumVat: r.okcCumVat ?? null };
  }
  const historyPhotos: CashHistoryPhotos = Object.fromEntries(
    monthReports.map((r) => {
      const info = infos.get(r.id);
      const saved = savedFields(r);
      return [
        r.id,
        {
          photos: info?.photos ?? [],
          diffs: info ? photoDiffs(info.readings, saved, dil) : [],
          suspicious: info ? suspiciousDiffs(info.readings, saved, dil) : [],
          extras: extrasFrom(info, outsByDate[r.date] ?? [], r, asilposOf(r.date), dil),
          asilposPhoto: photoBadges.get(r.id) ?? null,
        },
      ];
    }),
  );
  // Gün görünümünün ladmin bölümü (ModPOS bölümünün yanında, panelde yazılan raporun ayrıntısı): günün kasadan
  // çıkanları, fotoğraf sayısı, sürümler, devir zinciri (önceki raporun devri, sonraki raporun açılışı) ve panelde
  // girilen zayi / ikram (ModPOS'un ödenmez / ikram dökümünün karşılığı)
  const ladmin = { outs: dayOuts, photos: photoInfo?.photos.length ?? 0, revisions, prev: carry, next, waste: waste ? { ikram: waste.ikram, zayi: waste.zayi } : null };
  // Günden güne listesinin ModPOS günleri (tarihe göre; extras'a girmez: o WhatsApp'a ve personele de gider)
  const modposDays: Record<string, ModposDayView> = {};
  for (const d of days) {
    const m = modposOf(d.date, d.report?.branchId);
    // para-ağacı: ModPOS yalnız Türkiye şubelerinin eski kasası
    if (m.z) modposDays[d.date] = modposDayView(d.report, m.z, dil);
  }
  // Listenin içe aktarılan günleri (raporu ve onay bekleyen geç raporu olmayan günde; aynı gün iki kez çizilmez) ve ay
  // başlığının ayrı satırı (aynı günler: sayı listedeki etiketli satırlarla tutar)
  const importedDays = shownImportedDays(days, latePending, monthImported);
  const firstDayUnknown = firstDay === undefined;
  const months = firstDayUnknown ? [] : kasaMonthOptions(firstDay, month, today);
  const prevMonth = kasaPrevMonth(months, month, firstDayUnknown);
  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Geçiş gününü yalnız asıl yönetici girer (yönetim konsolu): ona nereden, öbür herkese (sınırlı yönetici de) kimden isteyeceği */}
      {view.gecisGunuYok ? (
        <p className="text-sm text-ink-mute">{isAnaAdmin(user) ? `${magazaSatisMetinleri(dil).gecisYok}. ${GECIS_GUNU_METNI(dil).konsolda}` : GECIS_GUNU_METNI(dil).istenir}</p>
      ) : null}
      {showForm ? (
        <>
          <ScopeNote view={view} />
          {dayChips}
          {adminBand}
          {closedBar}
          {outsCard}
          {/* Gün sonu fotoğrafı formdan önce (personeldeki gibi): Yazarkasa kartı fotoğrafın bu karttan eklendiğini söyler */}
          {photoCard}
          {countCard}
          {form}
          {modposDay?.modpos ? <ModposSections date={date} sheet={modposDay.sheet} z={modposDay.z} report={report} ladmin={ladmin} now={new Date()} dil={dil} /> : null}
          {wasteCard}
          {siteRow}
          {iadeCard}
          {bankPos || asilposDetail ? (
            <DayDetails pavo={bankPos ? pavoView(bankPos, para, dil).state : null} asilpos={asilposDetail !== null} notes={dayDetailNotes(asilposDetail, dil)}>
              {bankPos ? <PavoCard bankPos={bankPos} para={para} dil={dil} /> : null}
              {asilposDetail ? <AsilposDayCard detail={asilposDetail} dil={dil} turkiyeCihazi={view.turkiyeCihazi !== false} /> : null}
            </DayDetails>
          ) : null}
        </>
      ) : (
      // Gün açıkken ayın listesi ve ayarlar yok ("Günden güne" düğmesiyle dönülür): tek günün ekranı 12 ekrana çıkıyordu
      <div className="grid gap-4 lg:gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <CashHistory
            monthLabel={monthTitleTR(month, dil)}
            prevHref={prevMonth ? `/panel/kasa?ay=${prevMonth}` : null}
            nextHref={month < today.slice(0, 7) ? `/panel/kasa?ay=${shiftMonth(month, 1)}` : null}
            days={days}
            totals={monthTotals(days)}
            month={month}
            months={months}
            imported={Object.fromEntries(importedDays.map((d) => [d.date, importedDayView(d, para, dil)]))}
            importedLine={importedMonthLine(importedDays, para, dil)}
            photos={historyPhotos}
            // Pencereye yalnız satırın adı, tutarı ve fişi (beyaz liste): müdüre maaş, kira gibi kategorideki satırın yalnız tutarı
            cashOuts={sheetCashOutsByDate(shownMonthOuts)}
            carry={carryByDate}
            revisions={revisionsById}
            proposedBy={Object.fromEntries([...monthProposed].map(([id, m]) => [id, Object.fromEntries(m)]))}
            lateApproved={Object.fromEntries(lateApproved)}
            latePending={latePending}
            okcAdmin={okcAdmin}
            // yönetici-kapsamı: sube fotoğraf kasanın raporunun; eylem yine denetler
            canDeletePhoto={isAdmin(user.role)}
            modposDays={modposDays}
            okcFirst={okcFirst}
            branch={view.branch}
            whatsappHere={view.whatsappHere !== false}
            okcLine={okcMonthLine(
              okcBefore.cum ? [{ date: okcBefore.cum.date, zTotal: 0, okcZNo: okcBefore.cum.zNo, okcCumTotal: okcBefore.cum.cumTotal, okcCumVat: okcBefore.cum.cumVat }, ...monthOkc] : monthOkc,
              month,
              // Ayın kasası (E-39): ayın 1'i AsilPOS günüyse AsilPOS, yalnız sonu AsilPOS ise geçiş ayı ("Kasa")
              asilposOf(`${month}-01`).asilpos ? "AsilPOS" : asilposOf(monthEnd).asilpos ? "Kasa" : "Eski kasa", /* dil-sabit: kasanın kodu, sözü kasaHal yazar */
              para,
             dil)}
            monthLine={
              monthLine && !owner ? (
                <span className="font-medium text-ink">{monthLine}</span>
              ) : monthLine ? (
                <Link href={`/panel/satislar?ay=${month}#m-days`} className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:inline-block pointer-coarse:py-2.5">
                  {soz.sayfa.satislar(monthLine)}
                </Link>
              ) : null
            }
          />
        </div>
        <div className="space-y-4 lg:space-y-6">
          {!showForm ? (
            <Card>
              <CardHeader icon={<ReceiptText />} title={view.branch ? soz.sayfa.bugununRaporu(view.branch.name) : soz.sayfa.bugununRaporu2} description={longDateTR(today, dil)} />
              <div className="space-y-3 px-5 pb-5">
                {todays ? (
                  <p className={cn("text-2xl font-semibold tracking-tight", diffKind(todays.cashDiff) === "short" ? "text-bad" : diffKind(todays.cashDiff) === "over" ? "text-warn" : "text-good")}>
                    {diffText(todays.cashDiff, para, dil)}
                    <span className="block text-sm font-normal text-ink-mute">
                      {yazarDilinde(todays.submittedByName, dil)} · Z {money(todays.zTotal)}
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-ink-mute">{soz.sayfa.bugununRaporuHenuzGirilmedi}</p>
                )}
                <ButtonLink href={`/panel/kasa?gun=${today}${view.branch ? `&sube=${encodeURIComponent(view.branch.id)}` : ""}`} variant={todays ? "secondary" : "primary"} className="w-full">
                  {todays ? soz.sayfa.raporuAc : soz.sayfa.raporuGir}
                </ButtonLink>
              </div>
            </Card>
          ) : null}
          {/* Teslim defteri (docs/KASA-RAPORU.md › Teslim defteri): "Tümü"de yalnız ilk şubenin bölümünde (defter seçiciye göre süzer) */}
          {view.settings === "rapor-alicilari" && can(user.role, "isletme.yonet") ? (
            <Card>
              <CardHeader icon={<HandCoins />} title={soz.sayfa.teslimDefteri} description={soz.sayfa.ayinTeslimleriVeKimin} />
              <div className="px-5 pb-5">
                <ButtonLink href={`/panel/kasa/teslim?ay=${month}`} variant="secondary" className="w-full">
                  {soz.sayfa.teslimDefteriniAc}
                </ButtonLink>
              </div>
            </Card>
          ) : null}
          {closedAhead ? (
            <ClosedAheadCard
              // /panel/ozel-gunler buraya yönlenir; "Tümü"de ilk şubenin kartı (çapa benzersiz)
              anchor={view.settings === "rapor-alicilari" ? "kapali-gunler" : `kapali-gunler-${view.till}`}
              till={{ id: view.till, name: view.branch?.name ?? null }}
              rows={aheadRows}
              minDate={addDays(today, 1)}
              maxDate={addDays(today, SPECIAL_MAX_AHEAD_DAYS)}
              maxSpan={SPECIAL_MAX_SPAN_DAYS}
              canDeleteShared={owner && !kapsamliMi(user)}
              isTuru={view.isTuru}
            />
          ) : null}
          {settingsCard ? <CashSettingsCard {...settingsCard} anchor={view.settings} emailConfigured={isEmailConfigured()} /> : null}
        </div>
      </div>
      )}
    </div>
  );
}

/**
 * Yöneticinin gün görünümünde AsilPOS gününün ayrıntı kartları (Pavo kart karşılaştırması, AsilPOS gün sonu dökümü) katlı:
 * özet ve form üstte, döküm istenince. Pavo farkı varsa, karşılaştırılamadıysa ya da AsilPOS'un dökümünde hassas işlem
 * varsa (`notes`: günü düzeltti, ödeme iptali) açık gelir ve özet söyler (para riski ve hassas işlem gizlenmez)
 */
async function DayDetails({ pavo, asilpos, notes, children }: { pavo: "uyumlu" | "fark" | "yok" | null; asilpos: boolean; notes: string[]; children: ReactNode }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  const parts = [pavo ? soz.sayfa.pavoKart(pavo === "uyumlu" ? soz.sayfa.uyumlu : pavo === "fark" ? soz.sayfa.farkVar : soz.sayfa.karsilastirilamadi) : null, asilpos ? soz.sayfa.asilposGunSonuDokumu : null].filter(Boolean).join(" · ");
  return (
    <details open={(pavo !== null && pavo !== "uyumlu") || notes.length > 0} className="group/d space-y-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-card bg-panel px-5 py-3 text-sm text-ink-soft select-none [&::-webkit-details-marker]:hidden">
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 motion-safe:transition-transform group-open/d:rotate-180" />
        <span className="min-w-0 flex-1">
          <span className="font-medium text-ink">{soz.sayfa.ayrinti}</span> · <span className={pavo === "fark" ? "font-semibold text-bad-ink" : undefined}>{parts}</span>
          {notes.length ? <span className="font-medium text-warn"> · {notes.join(" · ")}</span> : null}
        </span>
      </summary>
      <div className="space-y-4">{children}</div>
    </details>
  );
}

/** Şubenin kasası AsilPOS mu (kör kasanın okuma düşünce kararı); kasalar okunamadıysa eski kurulumun şubesi */
function tillIdsOf(ids: readonly string[] | null, branchId: string): boolean {
  return ids ? ids.includes(branchId) : branchId === LEGACY_POS_BRANCH_ID;
}

/**
 * Personelin geç kasa raporu (`/panel/kasa?gun=D`, dünden eski, raporu girilmemiş son 14 gün; docs/KASA-RAPORU.md ›
 * Geç rapor): kendi isteği ya da formu, açılış önerisi zincirin önceki halkasından (rapor ya da bekleyen geç rapor).
 * AsilPOS gününde form AsilPOS'un gün sonuyla açılır (yalnız geçiş gününden sonra; G8).
 * Kasadan çıkanlar, e-posta, WhatsApp ve karaoke yok; zayi / ikram için Zayi sayfasının istek yolu.
 */
async function StaffLateDay({ date, user, view }: { date: string; user: { id: number; name: string }; view: KasaView }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  const today = businessDate();
  const [request, chain, counters, ai, myRequests, prevOkc, asilposState, asilposBranch] = await Promise.all([
    lateRequestFor(date, user),
    chainNeighbours(getDb(), date, { prefer: user.id, branchId: view.till }),
    cashCounters(view.till),
    aiStatus(),
    myCashRequests(user.id),
    previousOkc(date),
    // AsilPOS gününde Z AsilPOS'un gün sonundan dolar, fotoğraf gerekmez; gelmediyse yazarkasa Z'si (G8)
    loadKasaAsilpos(date, undefined, undefined, dil).catch(() => NO_ASILPOS),
    loadPosTillIds()
      .then((t) => t.ids)
      .catch(() => null),
  ]);
  // Kör kasa (bulgu 0): önceki halka AsilPOS'un kör günüyse devri (sayılan − teslim) personele gitmez; açılışı kendisi
  // yazar, yönetici onayda devirle karşılaştırır. Okunamazsa AsilPOS'un şubesinde gizli (kapalı)
  const prevBlind = chain.prev ? await staffBlindOn(chain.prev.date, view.till).catch(() => staffBlindView({ admin: false, till: tillIdsOf(asilposBranch, view.till), asilposDay: null })) : false;
  const storage = photoStorage();
  const yesterday = addDays(today, -1);
  return (
    <div className="space-y-4">
      <ScopeNote view={view} />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={soz.sayfa.raporGunu}>
        {[today, yesterday].map((d) => (
          <ButtonLink key={d} href={`/panel/kasa?gun=${d}`} variant="secondary" size="sm">
            {d === today ? soz.sayfa.bugun : soz.sayfa.dun} · {longDateTR(d, dil).split(" ").slice(0, 2).join(" ")}
          </ButtonLink>
        ))}
        <ButtonLink href={`/panel/kasa?gun=${date}`} variant="primary" size="sm" aria-current="page">
          {shortDayTR(date, dil)}
        </ButtonLink>
        <TillBadge view={view} />
      </div>
      <LateReport
        date={date}
        branchId={view.till}
        own={request.own}
        odemeler={view.odemeler}
        closedCount={request.closedCount}
        others={request.others}
        carry={chain.prev && !prevBlind ? { date: chain.prev.date, amount: chain.prev.carry } : null}
        counters={counters}
        elleTeslim={view.elleTeslim === true}
        mobilPara={view.mobilPara === true}
        turkiyeCihazi={view.turkiyeCihazi !== false}
        photoUi={{ storage: storage.available, reading: ai.state, admin: false, me: user.name }}
        prevOkcZ={prevOkc.z}
        asilpos={formAsilposDay(asilposState.day)}
        asilposMode={asilposState.asilpos}
      />
      <Card>
        <CardHeader icon={<Gift />} title={isTuruOf(view.isTuru) === "perakende" ? soz.sayfa.ikramVeHasar : soz.sayfa.gununZayiIkrami} description={soz.sayfa.gecRaporaEklenmez} />
        <div className="space-y-2 px-5 pb-5 text-sm">
          {/* Mağazada her günde Stok çıkışı. Kafede AsilPOS gününde ikram / zayi gün sonundan gelir (staffAsilposEntryClosed) */}
          {isTuruOf(view.isTuru) === "perakende" ? (
            <>
              <p className="text-ink-mute">{soz.sayfa.magazadaAtilan}</p>
              <ButtonLink href={MAGAZA_STOK_CIKISI_YOLU} variant="secondary" size="sm">
                {soz.sayfa.stokCikisi}
              </ButtonLink>
            </>
          ) : staffAsilposEntryClosed({ admin: false, asilposDay: asilposState.asilpos }) ? (
            <p className="text-[13px] text-ink-mute">{asilposStaffEntryLine(dil)}</p>
          ) : (
            <>
              <p className="text-ink-mute">{soz.sayfa.buGununZayiIkrami}</p>
              <ButtonLink href={`/panel/zayi?gun=${date}`} variant="secondary" size="sm">
                <Gift size={14} />{" "}{soz.sayfa.zayiIkram}
              </ButtonLink>
            </>
          )}
        </div>
      </Card>
      <MyCashRequests requests={myRequests} />
    </div>
  );
}

/**
 * Personelin eski AsilPOS günü (dünden eski, son 14 gün; gün sonu tam, 24 Kasım 2026): AsilPOS'un gün sonu geldiyse geç rapor
 * yok; rakamlar AsilPOS'tan, personelin tek işi gün sonu fotoğrafı
 */
async function StaffAsilposDay({ date, view, photo }: { date: string; view: KasaView; photo: AsilposPhotoState }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  const today = businessDate();
  // Kör kasa (bulgu 0): eski AsilPOS gününde de sayım personele gelmez
  const [ai, report] = await Promise.all([aiStatus(), getCashReport(date, "staff").then(async (r) => (r ? (await blindForStaff([r], "staff"))[0] : null))]);
  const storage = photoStorage();
  const yesterday = addDays(today, -1);
  return (
    <div className="space-y-4">
      <ScopeNote view={view} />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={soz.sayfa.raporGunu}>
        {[today, yesterday].map((d) => (
          <ButtonLink key={d} href={`/panel/kasa?gun=${d}`} variant="secondary" size="sm">
            {d === today ? soz.sayfa.bugun : soz.sayfa.dun} · {longDateTR(d, dil).split(" ").slice(0, 2).join(" ")}
          </ButtonLink>
        ))}
        <ButtonLink href={`/panel/kasa?gun=${date}`} variant="primary" size="sm" aria-current="page">
          {shortDayTR(date, dil)}
        </ButtonLink>
        <TillBadge view={view} />
      </div>
      {fotografIstenmez(photo) ? null : <AsilposPhotoCard date={date} branchId={view.till} state={photo} storage={storage.available} reading={ai.state} />}
      {report ? (
        <Card>
          <CardHeader icon={<ReceiptText />} title={soz.sayfa.kasaRaporu2(longDateTR(date, dil))} description={soz.sayfa.asilposGunSonundan} />
          <div className="px-5 pb-5">
            <CashBreakdown report={{ ...report, note: staffAutoNote(report.note, report, dil) }} audience="staff" kasa="AsilPOS" blind={report.blind === true} />
          </div>
        </Card>
      ) : (
        <Notice tone="warn" title={asilposStaffNoCount(dil).title} text={asilposStaffNoCount(dil).text} />
      )}
    </div>
  );
}

/** Birden çok şube açıkken formun kasası: hangi şubenin raporu */
async function TillBadge({ view }: { view: KasaView }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  return view.branch ? (
    <Badge tone="blue" dot>
      {soz.sayfa.kasasi(view.branch.name)}
    </Badge>
  ) : null;
}

/**
 * Seçili kapsam bir şubenin kasası değilken ("Tümü", online kanal): form raporun yazılacağı şubenin kasasıdır ve bunu
 * söyler (docs/SUBE.md › Yazarken hangi şube)
 */
async function ScopeNote({ view }: { view: KasaView }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  if (!view.branch || !view.scopeLabel) return null;
  return (
    <Notice tone="neutral" title={soz.sayfa.seciliBuSayfaKasasi(view.scopeLabel, genitive(view.branch.name, dil))}>
      {soz.sayfa.kasaRaporuSubeBasina2(genitive(view.branch.name, dil))}
    </Notice>
  );
}

/**
 * laffogato.net'in o günkü online satışı (docs/SITE-SATIS.md): uygulama ve web siparişleri ve karaoke ön ödemesi,
 * kasadan geçmez. Bilgi satırıdır: kasa farkına, Z raporuna ve hiçbir kasa rakamına girmez. Sayfa açılınca sorulur;
 * bağlantı kapalıysa, site ulaşılamazsa ya da 8 saniyede yanıt vermezse satır görünmez (rapor beklemez). Online toplamı
 * herkese; karaoke ön ödemesi yalnız `karaoke.tutar` yeteneğinde (yönetici): müdüre ve personele tutar
 * gösterilmez ve tarayıcıya da gitmez (docs/ROLLER.md › Müdür; kasa e-postası da onlara gitmez).
 */
async function SiteDayRow({ date, till, karaoke, kasa }: { date: string; till: string; karaoke: boolean; kasa: KasaName }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  // Kasanın şubesinin online satışı (Marina'nın masa siparişi Tuzla'nın satırına yazılmaz; docs/SITE-SATIS.md)
  const row = await fetchTillOnlineRow(date, till);
  if (!row) return null;
  return (
    <Notice tone="neutral" title={siteDayTitle(row, longDateTR(date, dil), karaoke, dil)}>
      {soz.sayfa.kasaFarkinaVeZ(kasaHal(kasa, "un", undefined, dil))}
    </Notice>
  );
}

/**
 * Raporsuz geçmiş günün "Kafe kapalıydı" çubuğu: gün kapalı işaretliyse yalnız bilgi; personelde yalnız dün için
 * (bekleyen ya da reddedilen bildirim, düğme), yöneticide pencerede o günün izleri uyarı olarak
 */
async function closedBarFor(date: string, admin: boolean, user: { id: number }, yesterday: string, view: KasaView, dil: Dil) {
  if (!admin && date !== yesterday) return null;
  // Kapalı gün kasanın şubesinin (docs/SUBE.md › Kapalı gün): işaret, kanıt ve bildirim o şubenin; düğme kasayı gönderir
  const till = { id: view.till, name: view.branch?.name ?? null };
  const marked = await isClosedDay(date, getDb(), view.till);
  if (admin) {
    const evidence = marked ? null : await closedDayEvidence(getDb(), date, view.till, dil);
    const lines = evidence ? closedEvidenceText(evidence, dil) : { red: [], warn: [], info: [] };
    return <ClosedDayBar role="admin" isTuru={view.isTuru} date={date} till={till} marked={marked} warnings={[...lines.red, ...lines.warn]} />;
  }
  const state = await staffClosedState(date, user);
  return <ClosedDayBar role="staff" isTuru={view.isTuru} date={date} till={till} marked={marked} pending={state.pending} rejected={state.rejected} ended={state.ended} canAsk={state.canAsk} />;
}

/**
 * Yöneticinin kayıtlı rapordaki yazarkasa satırı (docs/planlar/okc-z.md §3.7): saklanan kümülatif ve yazarkasa dışı
 * tahsilat; kümülatif saklı değilse ama okunduysa nedeni (önceki saklanan kümülatifle tutmadı ya da yönetici temizledi).
 * Yalnız rakam gören rolün dalında çağrılır (personelin DTO'sunda sunucu sütunları yok). `canClear`: "Kümülatifi temizle",
 * yalnız yönetici (`isAdmin`, sunucunun `requireAdmin`iyle aynı kural)
 */
function okcAdminView(r: CashReportDTO, readings: CashReading[], prevCum: OkcPrev["cum"], canClear: boolean, para: ParaBicimi, dil: Dil): OkcAdminView | null {
  const soz = kasaMetin(dil);
  if (!okcHasFigures(r)) return null;
  const { money } = para;
  let note: string | null = null;
  const read = r.okcCumTotal == null ? okcReadFigures(readings) : null;
  if (read && read.cumTotal !== null) {
    const res = okcCumulativeToStore({
      savedZNo: r.okcZNo,
      savedTotal: r.okcTotal,
      readZNo: read.zNo,
      readTotal: read.total,
      readVatTotal: read.vatTotal,
      cumTotal: read.cumTotal,
      cumVat: read.cumVat,
      outside: read.outside,
      prevCum,
    });
    if (res.rejected !== null) note = cumulativeRejectedText(res.rejected, para, dil);
    // Temizlenmiş de olabilir, yazıldığı an önceki bir kümülatifle tutmamış da: hangisi olduğu kayıtlı değil
    else if (res.cumTotal !== null) note = soz.sayfa.kumulatifSakliDegilOkunan(money(res.cumTotal));
  }
  return { reportId: r.id, cumTotal: r.okcCumTotal ?? null, cumVat: r.okcCumVat ?? null, outside: r.okcOutside ?? null, note, canClear };
}

/**
 * Yönetici ay kartının yazarkasa satırı (plan §8, §9): ayın mali toplamı, kapsamı, ModPOS'la oranı ve KDV dökümü.
 * Yalnız bilgi; hiçbir hesaba girmez. Yazarkasa Z'si girilmemiş ayda yok. `kasa` ayın kasası (geçiş gününden
 * itibaren AsilPOS, geçiş ayında "Kasa"; denetim E-39)
 */
function okcMonthLine(rows: Awaited<ReturnType<typeof okcRows>>, month: string, kasa: MonthKasa["short"], { money }: ParaBicimi, dil: Dil): string[] | null {
  const soz = kasaMetin(dil);
  const m = okcMonth(rows, month);
  if (!m.days) return null;
  const modpos = rows.filter((r) => r.date.slice(0, 7) === month && r.okcTotal != null).reduce((a, r) => a + r.zTotal, 0);
  const share = modpos > 0 ? Math.round(((modpos - m.total) / modpos) * 100) : null;
  const ad = kasaAdi(kasa, dil);
  const vs = share === null ? "" : share === 0 ? soz.sayfa.toplamiylaAyni(ad) : soz.sayfa.toplamindan(ad, Math.abs(share), share > 0 ? soz.sayfa.az : soz.sayfa.fazla);
  const out = [soz.sayfa.yazarkasaMaliToplamiGun(money(m.total), m.days, m.reportDays, vs)];
  if (m.byRate.length) out.push(soz.sayfa.kdv(m.byRate.map((g) => soz.sayfa.kdvOrani(g.rate, money(g.vat))).join(" · "), m.vatMissing.length ? soz.sayfa.yazarkasaKdvDokumuEksik(m.vatMissing.length) : ""));
  else if (m.vatMissing.length) out.push(soz.sayfa.yazarkasaKdvDokumuEksik2(m.vatMissing.length));
  return out;
}
