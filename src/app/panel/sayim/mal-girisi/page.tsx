import type { Metadata } from "next";
import { Suspense } from "react";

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
import { entryUnits, STOCK_ENTRY_LABEL, STOCK_ENTRY_PATH } from "@/lib/stok-defteri/mal-girisi";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentPhysicalBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { and, eq, gte } from "drizzle-orm";
import { addDays } from "@/lib/reminders";
import { loadRecentEntries } from "@/server/data/stok-girisleri";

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
 */
export default function StockEntryPage() {
  return (
    <Suspense
      fallback={
        <>
          <Header role="staff" />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <StockEntryContent />
    </Suspense>
  );
}

async function StockEntryContent() {
  const user = adminActor(await requireCan("kayit.yaz"));
  const admin = user.role === "admin";
  const [branch, branches, scope] = await Promise.all([currentPhysicalBranch(), listBranches(), currentBranchScope()]);
  const tills = tillBranches(branches);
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
  const [rows, recent, invoiced] = await Promise.all([
    db
      .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit, category: s.ingredients.category, active: s.ingredients.active })
      .from(s.ingredients),
    loadRecentEntries(branch.id, { withAmount: admin, limit: 40 }),
    // Şubeye fatura geliyor mu (son 62 gün): faturalı malı burada yeniden yazmak iki kez sayar (§8.4; bağlama ST1-4b)
    db
      .select({ id: s.invoices.id })
      .from(s.invoices)
      .where(and(eq(s.invoices.branchId, branch.id), gte(s.invoices.date, addDays(today, -62))))
      .limit(1)
      .then((r) => r.length > 0),
  ]);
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
                text="Faturası gelen malı burada yeniden yazmayın: fatura stoğa zaten girer, ikisi birden iki kez sayılır. Burası faturasız gelen mal içindir."
              />
            ) : null}
            <StockEntryForm branchId={branch.id} branchName={branch.name} today={today} admin={admin} ingredients={ingredients} />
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
                        {r.kind === "duzeltme" ? <Badge tone="gray">{STOCK_ENTRY_LABEL.duzeltme}</Badge> : null} {r.voided ? <Badge tone="gray">iptal</Badge> : null}
                      </p>
                      <p className="text-xs text-ink-mute">
                        {dateTR(r.date)}
                        {r.supplier ? ` · ${r.supplier}` : ""}
                        {r.note ? ` · ${r.note}` : ""}
                        {r.createdByName ? ` · ${r.createdByName}` : ""}
                        {r.voided ? ` · iptal: ${r.voided.reason ?? ""}` : ""}
                      </p>
                    </div>
                    {admin && !r.voided ? <VoidEntryButton id={r.id} label={`${r.ingredientName} ${num(r.enteredQty)} ${r.enteredUnit} (${dateTR(r.date)})`} /> : null}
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
