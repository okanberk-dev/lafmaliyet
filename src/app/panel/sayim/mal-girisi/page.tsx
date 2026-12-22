import type { Metadata } from "next";
import { Suspense } from "react";

import { tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { tillBranches } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { dateTR, num, tl } from "@/lib/format";
import { adminActor } from "@/lib/roles";
import { entryUnits, STOCK_ENTRY_BACK_DAYS, STOCK_ENTRY_LABEL, STOCK_ENTRY_PATH } from "@/lib/stok-defteri/mal-girisi";
import { stockLedgerAudience } from "@/lib/stok-defteri/gorunum";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentPhysicalBranch, gorunurSubeler } from "@/server/branch-scope";
import { getDb, schema as s } from "@/server/db";
import { addDays } from "@/lib/reminders";
import { loadLinkableInvoices, loadRecentEntries } from "@/server/data/stok-girisleri";
import { ekranAcikSubeler } from "@/server/ekran-tipi";
import { ingredientCategoryName } from "@/server/ingredient-lists";
import { gorunenSubeAdi, satirGorunur } from "@/server/kapsam-kosulu";
import { entryInvoiceWarning, invoiceLineDays } from "@/server/stok-girisi";

import { StockEntryForm, VoidEntryButton, type EntryIngredient } from "./entry-form";

export const metadata: Metadata = { title: "Mal girişi" };

const DESCRIPTION = "Faturasız gelen malı stoğa yazın; sürekli stok bu girişle yürür. Gelir-gider değişmez.";

function Header({ role }: { role: "admin" | "staff" }) {
  return <PageHeader path={STOCK_ENTRY_PATH} role={role} title="Mal girişi" description={DESCRIPTION} tabs={<SectionTabs section="stok" current="/panel/sayim" role={role} />} />;
}

/**
 * Mal girişi (ST1-4; docs/STOK-DEFTERI.md › Mal girişi; tasarım docs/planlar/surekli-stok.md §9.2, §9.4): faturasız şubenin
 * (Marina) teslim aldığı mal ve yöneticinin düzeltmesi. Personel ve müdür bugüne mal girişi yazar, tutarı görmez; yönetici
 * geçmiş güne yazar, tutar girer, düzeltir ve iptal eder. Kayıt şubenin stok defterine girer (Eldeki stok, Geçmiş dönem).
 * ST1-4c: yönetici mal girişini elle girilmiş kalemsiz faturaya bağlar (`?fatura=<kimlik>` Bekleyen girişler'den seçili açar)
 * ve şubeler arası transfer yazar.
 */
export default function StockEntryPage({ searchParams }: PageProps<"/panel/sayim/mal-girisi">) {
  return (
    <Suspense
      fallback={
        <>
          <Header role="staff" />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <StockEntryContent searchParams={searchParams} />
    </Suspense>
  );
}

async function StockEntryContent({ searchParams }: { searchParams: PageProps<"/panel/sayim/mal-girisi">["searchParams"] }) {
  const sp = await searchParams;
  const rawInvoice = Array.isArray(sp.fatura) ? sp.fatura[0] : sp.fatura;
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi("/panel/sayim/mal-girisi", { admin: user.role === "admin" });
  if (kapali) {
    return (
      <>
        <PageHeader path={STOCK_ENTRY_PATH} role={user.role} title="Mal girişi" />
        {kapali}
      </>
    );
  }
  // Tutar yalnız yöneticiye (src/lib/stok-defteri/gorunum.ts; asistanın stok_hareketleri aracıyla aynı kural)
  const admin = stockLedgerAudience(user.realRole) === "admin";
  // Şube sorusu kişinin görebildiği şubelerle (KP-56 kural b, `gorunurSubeler`): şubesiz personele mağaza ve yurt dışı
  // şubesinin düğmesi çıkmaz; görebildiği tek şube kalınca soru hiç sorulmaz. Yönetici, müdür ve kilitli personelde bugünkü gibi
  const [branch, g, scope] = await Promise.all([currentPhysicalBranch(), gorunurSubeler(), currentBranchScope()]);
  const branches = g.kutuk;
  // Sorulan şubeler ekranın açık olduğu şubeler (`ekranAcikSubeler`, sayfanın kapısıyla aynı kural): kafe ekranı olan stok
  // sayfası mağazanın düğmesini kimseye (yönetici dahil) göstermez; düğme "bu şubede kullanılmıyor" kartına götürüyordu
  const tills = ekranAcikSubeler(STOCK_ENTRY_PATH, g.subeler);
  if (tills.length > 1 && !tills.some((b) => b.id === scope)) {
    return (
      <>
        <Header role={user.role} />
        <BranchChooser title="Hangi şubeye mal geldi?" description="Stok şube başına tutulur. Şubeyi seçin." path={STOCK_ENTRY_PATH} branches={tills} />
      </>
    );
  }
  const db = getDb();
  const today = businessDate();
  const [rows, recent, invoiced, linkable, invoiceLines] = await Promise.all([
    db
      .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit, category: ingredientCategoryName, active: s.ingredients.active })
      .from(s.ingredients),
    loadRecentEntries(branch.id, { withAmount: admin, limit: 40 }),
    // Şube faturalı mı (stok kipi; seçilmediyse son 62 günde fatura geldi mi): faturalı malı burada yeniden yazmak iki kez sayar (§8.4)
    entryInvoiceWarning(db, branch.id),
    // Yönetici: mal girişinin bağlanabileceği elle girilmiş kalemsiz faturalar (§8.4)
    admin ? loadLinkableInvoices(branch.id, addDays(today, -62)) : Promise.resolve([]),
    // Formun yazılabildiği günlerde (personel yalnız bugün) deftere girmiş fatura kalemleri, gün + malzeme: aynı gün aynı
    // malzemenin girişine satırda uyarı (ST1-4c (6), engel değil)
    invoiceLineDays(db, branch.id, admin ? addDays(today, -STOCK_ENTRY_BACK_DAYS) : today, today),
  ]);
  const presetInvoice = rawInvoice && /^\d+$/.test(rawInvoice) && linkable.some((i) => i.id === Number(rawInvoice)) ? Number(rawInvoice) : null;
  // Öbür ucu şubelerle sınırlı yöneticinin olmayan transfer: "başka bir şube"; iptali iki ucu da ister, düğmesi çizilmez
  const branchName = (id: string) => gorunenSubeAdi(id, branches);
  const transferTargets = admin ? tillBranches(g.subeler).filter((b) => b.id !== branch.id).map((b) => ({ id: b.id, name: b.name })) : [];
  const ingredients: EntryIngredient[] = rows
    .filter((r) => r.active)
    .sort((a, b) => a.name.localeCompare(b.name, "tr"))
    .map((r) => {
      return { id: r.id, name: r.name, unit: r.unit, category: r.category ?? "", units: entryUnits(r) };
    });
  return (
    <>
      <Header role={user.role} />
      <div className="space-y-4">
        <Card>
          <CardHeader title={`${branch.name}: yeni kayıt`} description={admin ? "Tutar isteğe bağlı (KDV hariç); boşsa son alış fiyatıyla tahmini." : "Bugün teslim alınan malı yazın."} />
          <CardContent>
            {invoiced ? (
              <Notice
                tone="warn"
                size="sm"
                className="mb-4"
                title={`${branch.name}'nın faturaları panele geliyor`}
                text={`Faturası gelen malı burada yazmayın: fatura stoğa zaten girer, iki kez sayılır. Burası faturasız mal için.${admin ? " Elle girilmiş, kalemi olmayan faturanın malını yazıyorsanız formda o faturaya bağlayın: kalemleri sonradan gelirse bu giriş kendiliğinden düşer." : ""}`}
              />
            ) : null}
            {/* Şube ya da iş günü değişince form baştan kurulur: bir şubenin yazılanları öbürüne geçmez, taslağı kendi anahtarıyla
                okunur (src/lib/stok-defteri/mal-girisi-taslak.ts) */}
            <StockEntryForm
              key={`${branch.id}:${today}`}
              branchId={branch.id}
              branchName={branch.name}
              today={today}
              userId={user.id}
              admin={admin}
              ingredients={ingredients}
              invoices={linkable.map((i) => ({ id: i.id, label: `${dateTR(i.date)} · ${i.supplier}${i.invoiceNo ? ` · ${i.invoiceNo}` : ""}${i.linked ? ` · ${i.linked} kalem girildi` : ""}` }))}
              presetInvoice={presetInvoice}
              transferTargets={transferTargets}
              invoiceLines={invoiceLines}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Son kayıtlar" description="İptal edilen satır listede kalır, stoğa girmez." />
          <CardContent>
            {recent.length ? (
              <ul className="divide-y divide-line">
                {recent.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm text-ink">
                        {r.ingredientName} · <span className="tabular">{num(r.enteredQty)}</span> {r.enteredUnit}
                        {r.amount !== null ? <span className="text-ink-mute"> · {tl(r.amount, 2)}</span> : null}{" "}
                        {r.kind === "duzeltme" ? <Badge tone="gray">{STOCK_ENTRY_LABEL.duzeltme}</Badge> : null}
                        {r.transfer ? <Badge tone="gray">{r.transfer.dir === "cikis" ? `Transfer → ${branchName(r.transfer.otherBranchId)}` : `Transfer ← ${branchName(r.transfer.otherBranchId)}`}</Badge> : null}{" "}
                        {r.voided ? <Badge tone="gray">iptal</Badge> : null}
                      </p>
                      <p className="text-xs text-ink-mute">
                        {dateTR(r.date)}
                        {r.supplier ? ` · ${r.supplier}` : ""}
                        {r.invoice ? ` · fatura: ${r.invoice.supplier} (${dateTR(r.invoice.date)})` : ""}
                        {r.note ? ` · ${r.note}` : ""}
                        {r.createdByName ? ` · ${r.createdByName}` : ""}
                        {r.voided ? ` · iptal: ${r.voided.reason ?? ""}` : ""}
                      </p>
                    </div>
                    {admin && !r.voided && (!r.transfer || satirGorunur(r.transfer.otherBranchId)) ? (
                      <VoidEntryButton id={r.id} label={`${r.ingredientName} ${num(r.enteredQty)} ${r.enteredUnit} (${dateTR(r.date)})${r.transfer ? " · transferin iki şubedeki satırı birlikte iptal edilir" : ""}`} />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Notice tone="neutral" size="sm" title="Henüz kayıt yok" />
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
