import { and, eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import { Suspense } from "react";

import { requestPayer } from "@/app/panel/tedarikciler/logic";
import { PRODUCT_NAME } from "@/components/akmanos/lib/brand";
import { DilKoku } from "@/components/dil/dil-koku";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { PageSkeleton } from "@/components/ui/misc";
import { costBranchFormDefault, silinenAdi, tillBranches, toplamaSubeleri, yabanciKasalar, tumuMu } from "@/lib/branches";
import { currentMonthTR, shiftMonth } from "@/lib/calc/engine";
import { ayniOdeme, fixedReminderDrifts, reminderDriftText } from "@/lib/cash-plan";
import { branchesClosed, emailKey, foreignBranchNote } from "@/lib/notify-recipients";
import { liveRecentPaid } from "@/lib/recent-paid";
import { fixedReminderAt } from "@/lib/reminders";
import { BOS_SIRKET_AYARI } from "@/lib/vergi/sirket";
import { kapsamliMi, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { loadFixedForReminders } from "@/server/data/fixed-reminders";
import { loadPaymentListData } from "@/server/data/payment-list";
import { loadRecentPaid } from "@/server/data/recent-paid";
import { loadSirketAyari } from "@/server/data/vergi";
import { areaScope, branchScope, sharedShownFor } from "@/server/branch-scope";
import { listBranches, listBranchesTam } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { loadUpcoming, recentNotifications } from "@/server/notify/digest";
import { kisininKapsamTipi } from "@/server/ekran-tipi";
import { invoiceScopeWhere } from "@/server/invoice-scope";
import { adresHedefi, blockedAccounts, loadRecipientsInScope } from "@/server/notify/recipients";
import { DEFAULT_FROM, isEmailConfigured, resolveFrom } from "@/server/notify/resend";
import { loadWeeklyPanel } from "@/server/weekly/send";

import { PaymentsBranchArea } from "./branch-area";
import { odemelerMetin } from "./odemeler-metin";
import { RemindersClient } from "./reminders-client";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => odemelerMetin(dil).odemeler);
// Haftalık özet önizlemesi ve örnek gönderimi en çok ~16 sn sürer: varsayılan 300 sn yeter. `maxDuration` bilerek yok
// (panel/vardiya/page.tsx): kendi süresi olan sayfa seyrek açılınca hep soğuk başlar

export default function RemindersPage() {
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
  const m = odemelerMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/hatirlaticilar" dil={dil} title={m.odemeler} description={m.kiraVergiSgkMaas} tabs={<SectionTabs section="odeme" current="/panel/hatirlaticilar" role="admin" dil={dil} />} />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <EkranKapisi path="/panel/hatirlaticilar" baslik={<PageHeader path="/panel/hatirlaticilar" dil={dil} title={m.odemeler} description={m.kiraVergiSgkMaas} />}>
        <RemindersContent />
      </EkranKapisi>
    </Suspense>
  );
}

async function RemindersContent() {
  const dil = await istekDili();
  const m = odemelerMetin(dil);
  const me = await requireAdmin("sube");
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): işletme geneli ödeme yalnız bütün Türk lirası şubeleri onunsa yazılır
  const ortak = yoneticiSubeyiGorur(me, null);
  const sinirli = kapsamliMi(me);
  const db = getDb();
  const now = new Date();
  // Şube seçiliyken o şubenin ve işletme genelinin ödemeleri ve faturaları (docs/SUBE.md › Ödemeler); kişinin şube
  // görünümü "Firma geneli" ise bütün şubelerin (şube ayrımı parça 4). Hatırlatıcı formu ve sabit gider adayları seçimle
  // şube seçili; ekranın çipi alanı değiştirir
  // şube-ayrımı: alan.odemeler
  const [scope, allBranches, area] = await Promise.all([branchScope(), listBranches(db), areaScope("odemeler")]);
  const [{ today, settings, reminders, items, laterInvoices, covered, shared, sharedHidden, unassigned }, recipients, log, fixedData, unpaid, recentPaid, weekly, sirket] = await Promise.all([
    loadUpcoming(undefined, { branch: area, dil }),
    // Bildirim adresleri: şube kipinde o şubeye bağlı ve bütün şubelerin adresleri (`branchIds` boş); öbür şubeninki yok
    loadRecipientsInScope(db, area),
    // Son gönderimler: şubenin ve işletme genelinin (şube ayrımı, notification_log.branch_id)
    recentNotifications(10, area),
    // Bitiş ayına göre (saklı `active` bayatlayabilir; E-62): biten kalem "Sabit giderlerden ekle"de önerilmez
    // Şube seçiliyken adaylar o şubenin ve işletme genelinin kalemleri (şube kapsamı C P1-3)
    loadFixedForReminders(db, currentMonthTR(now), scope.scope, undefined, allBranches),
    // Kaynak etiketi için ("Paraşüt faturası"): yalnız ödenmemiş faturaların kimliği ve kaynağı; şube kipinde şubenin ve
    // işletme genelinin. Günü ve numarası ödeme listesinin satırları için
    sharedShownFor(area).then((sharedOn) =>
      db
        .select({ id: s.invoices.id, source: s.invoices.source, date: s.invoices.date, invoiceNo: s.invoices.invoiceNo })
        .from(s.invoices)
        .where(and(eq(s.invoices.unpaid, true), invoiceScopeWhere(area, sharedOn))),
    ),
    // Son ödenenler: şube kipinde öbür şubenin ve şubesi seçilmemiş faturası ve faturasız borcun (cari) ödemesi yok
    loadRecentPaid(area),
    // Haftalık özetin satırı; okunamazsa satır gösterilmez, sayfa açılır
    loadWeeklyPanel(now, dil).catch((e) => {
      console.error("[haftalik] Ödemeler satırı", e);
      return null;
    }),
    // Şirket tipi (firma geneli): Yeni hatırlatıcı'nın vergi şablon kartlarını süzer; okunamazsa seçilmemiş sayılır
    // (kartlar bugünkü gibi), sayfa açılır
    loadSirketAyari().catch((e) => {
      console.error("[odemeler] şirket tipi", e);
      return BOS_SIRKET_AYARI;
    }),
  ]);
  // Ödeme listesi (Liste › Ödeme listesi; yalnız bu yönetici sayfasına): listedeki kalemlerin tedarikçi kartlarının IBAN
  // ve banka alanı, kartsız tedarikçinin sayfası ve satır alanları. Okunamazsa düğme çıkmaz, sayfa açılır
  // Tedarikçi kartları (IBAN) işletme genelinin: şubelerle sınırlı yöneticide yalnız bütün Türk lirası şubeleri onunsa
  const paymentListP = ortak
    ? loadPaymentListData(items, unpaid).catch((e) => {
        console.error("[odemeler] ödeme listesi", e);
        return null;
      })
    : null;
  // Son ödenenler: geri alınamayanlar (silinmiş ya da ödendikten sonra değişmiş hatırlatıcı, yeniden ödenmemiş fatura,
  // silinmiş ya da düzenlenmiş cari ödeme) gösterilmez; kayıt durur, ertelemenin geri alınmasıyla yeniden geçerli olabilir
  const paymentIds = recentPaid.filter((e) => e.kind === "cari").map((e) => e.id);
  const payments = paymentIds.length
    ? await db.select({ id: s.supplierEntries.id, updatedAt: s.supplierEntries.updatedAt }).from(s.supplierEntries).where(inArray(s.supplierEntries.id, paymentIds))
    : [];
  // Personel ya da pasif hesabın adresi (E-53): listede durur ama e-posta almaz; satırında söylenir
  // (şubelerle sınırlı yöneticinin adresinde: adresin şubelerinin hepsi onun değilse)
  const adresSubeleri = new Map(recipients.map((r) => [emailKey(r.email), r.branchIds]));
  // yönetici-kapsamı: tam-kutuk adresin e-postasının grubu bütün kasalardan kurulur; ad gösterilmez
  const tamKutuk = sinirli ? await listBranchesTam(db) : allBranches;
  const blocked = await blockedAccounts(db, recipients.map((r) => r.email), (e) => adresHedefi(adresSubeleri.get(emailKey(e)) ?? [], tamKutuk));
  const undoable = liveRecentPaid(
    recentPaid,
    reminders,
    unpaid.map((i) => i.id),
    new Map(payments.map((p) => [p.id, p.updatedAt.toISOString()])),
  );
  // "Sabit giderlerden ekle": kalem, sürümleri ve gelecek ayın (varsayılan ilk ödeme) dönemi; sayfa seçilen günün
  // ayındaki tutarı fixedReminderAt ile kendisi hesaplar (eylemin yazacağıyla aynı)
  const firstMonth = shiftMonth(today.slice(0, 7), 1);
  const paymentList = await paymentListP;
  // Ödeme listesinin ödeyeni: işletme, şube seçiliyken şubenin adıyla ("L'Affogato · Marina"; ödeme talebiyle aynı)
  const payer = requestPayer(PRODUCT_NAME, tumuMu(area) ? null : (allBranches.find((b) => b.id === area)?.name ?? null));
  const versions = fixedData.versions;
  const fixed = fixedData.candidates.map((f) => {
    const own = versions.filter((v) => v.fixedExpenseId === f.id).map((v) => ({ fromMonth: v.fromMonth, period: v.period, amount: v.amount }));
    // "Tümü"de birden çok kasa açıkken kalemin şubesi adıyla ("Marina", "İşletme geneli"); hatırlatıcı kalemin şubesini alır
    const branchName = tumuMu(scope.scope) && tillBranches(allBranches).length > 1 ? (f.branchId ? (allBranches.find((b) => b.id === f.branchId)?.name ?? f.branchId) : m.isletmeGeneli) : null;
    return { listede: reminders.some((r) => ayniOdeme({ ad: r.title, branchId: r.branchId }, { ad: f.name, branchId: f.branchId })), id: f.id, name: f.name, amount: f.amount, basePeriod: f.period, period: fixedReminderAt(f, own, firstMonth).period, section: f.section, vatRate: f.vatRate, withholdingRate: f.withholdingRate, versions: own, endMonth: f.endMonth, branchName };
  });

  return (
    <RemindersClient
      tip={kisininKapsamTipi(scope.scope, scope.branches)}
      scopeBanner={<PaymentsBranchArea chip={<BranchViewChip area="odemeler" className="mb-3" dil={dil} />} shared={shared} unassigned={unassigned} hidden={sharedHidden} dil={dil} />}
      branches={{
        options: allBranches.filter((b) => b.kind === "fiziksel" && (b.active || reminders.some((r) => r.branchId === b.id))).map((b) => ({ id: b.id, name: silinenAdi(b, dil) })),
        // Yeni ödeme seçili fiziksel şubenin; "Tümü" ya da online kanalda tek etkin fiziksel şube varsa o, birden çoksa
        // şube sorulur ("" ), işletme geneli yalnız açıkça seçilince (şube ayrımı 1)
        defaultId: costBranchFormDefault(scope.scope, allBranches.filter((b) => b.kind === "fiziksel")),
        ...(ortak ? {} : { noShared: true as const }),
        // Adresin "Türk lirası şubeleri" seçeneği yalnız yurt dışı şubesi varken; şubelerle sınırlı yöneticide "Şubelerimin hepsi"
        ...(sinirli || yabanciKasalar(allBranches).length ? { anaIds: (sinirli ? tillBranches(allBranches) : toplamaSubeleri(allBranches)).map((b) => b.id) } : {}),
      }}
      today={today}
      items={items}
      laterInvoices={laterInvoices}
      covered={covered}
      reminders={reminders.map((r) => ({ ...r, lastDoneAt: r.lastDoneAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }))}
      recipients={recipients.map((r) => ({ id: r.id, email: r.email, name: r.name, active: r.active, blocked: blocked.get(emailKey(r.email)) ?? null, branchIds: r.branchIds, ...(ortak && r.branchOnly ? { yalnizSube: true } : {}), branchClosed: branchesClosed(r.branchIds, tillBranches(allBranches)),
        // Başka para birimli şubeye bağlı adres (P6): o şubenin payı henüz gitmez, bildirim günlüğüne yazılır
        foreignNote: foreignBranchNote(r.branchIds, toplamaSubeleri(allBranches), yabanciKasalar(allBranches), dil),
      }))}
      log={log.map((l) => ({ id: l.id, key: l.key, subject: l.subject, recipients: l.recipients, ok: l.ok, error: l.error, sentAt: l.sentAt.toISOString() }))}
      fixedExpenses={fixed}
      // Sabit gidere bağlı tutarlı hatırlatıcının tutarı Giderler'deki sürümden farklı (E-46): nakit planı eski tutarı öderdi
      drifts={fixedReminderDrifts(reminders, fixedData.all, versions, today, undefined, fixedData.monthlyExpenseNames).map((d) => ({ ...d, text: reminderDriftText(d, dil) }))}
      invoiceSource={Object.fromEntries(unpaid.map((i) => [i.id, i.source]))}
      recentPaid={undoable.map(({ conversion, ...e }) => (conversion ? { ...e, converted: true } : e))}
      email={{
        configured: isEmailConfigured(),
        cron: Boolean(process.env.CRON_SECRET),
        from: resolveFrom(settings.from),
        defaultFrom: process.env.EMAIL_FROM?.trim() || DEFAULT_FROM,
      }}
      settings={settings}
      // Yöneticilerin adları şubelerle sınırlı yöneticiye gitmez
      weekly={weekly && sinirli ? { ...weekly, recipients: [] } : weekly}
      sinirli={sinirli ? { isletme: ortak, onizleme: ortak || !tumuMu(scope.scope) || toplamaSubeleri(allBranches).length > 0 } : null}
      sirketTipi={sirket.companyType}
      paymentList={paymentList ? { ...paymentList, payer } : null}
    />
  );
}
