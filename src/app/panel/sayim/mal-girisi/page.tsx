import type { Metadata } from "next";
import { Suspense } from "react";

import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { tillBranches } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { adminActor } from "@/lib/roles";
import { adjustNoteText, entryUnits, invoiceLineKeysOn, STOCK_ENTRY_PATH, stockEntryLabel } from "@/lib/stok-defteri/mal-girisi";
import { stockLedgerAudience } from "@/lib/stok-defteri/gorunum";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentPhysicalBranch, gorunurSubeler } from "@/server/branch-scope";
import { getDb, schema as s } from "@/server/db";
import { addDays } from "@/lib/reminders";
import { loadLinkableInvoices, loadRecentEntries } from "@/server/data/stok-girisleri";
import { ekranAcikSubeler } from "@/server/ekran-tipi";
import { ingredientCategoryName } from "@/server/ingredient-lists";
import { gorunenSubeAdi, satirGorunur } from "@/server/kapsam-kosulu";
import { entryInvoiceLineDays, entryInvoiceWarning } from "@/server/stok-girisi";

import { StockEntryForm, VoidEntryButton, type EntryIngredient } from "./entry-form";
import { bicim } from "@/lib/dil/bicim";
import { birimAdi, miktarBirimi } from "@/lib/dil/birim";
import { DilKoku } from "@/components/dil/dil-koku";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { malGirisiMetin } from "./metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => malGirisiMetin(dil).sayfa.malGirisi);


async function Header({ role }: { role: "admin" | "staff" }) {
  const dil = await istekDili();
  const m = malGirisiMetin(dil);
  return <PageHeader dil={dil} path={STOCK_ENTRY_PATH} role={role} title={m.sayfa.malGirisi} description={m.sayfa.faturasizGelenMaliStoga} tabs={<SectionTabs dil={dil} section="stok" current="/panel/sayim" role={role} />} />;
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
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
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
      </DilKoku>
    </Suspense>
  );
}

async function StockEntryContent({ searchParams }: { searchParams: PageProps<"/panel/sayim/mal-girisi">["searchParams"] }) {
  const dil = await istekDili();
  const m = malGirisiMetin(dil);
  const { tarih: dateTR, num, tl } = bicim(dil);
  const sp = await searchParams;
  const rawInvoice = Array.isArray(sp.fatura) ? sp.fatura[0] : sp.fatura;
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi("/panel/sayim/mal-girisi", { admin: user.role === "admin" });
  if (kapali) {
    return <KapaliEkran path="/panel/sayim/mal-girisi" baslik={<PageHeader dil={dil} path={STOCK_ENTRY_PATH} role={user.role} title={m.sayfa.malGirisi} />} kart={kapali} />;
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
        <BranchChooser title={m.sayfa.hangiSubeyeMalGeldi} description={m.sayfa.stokSubeBasinaTutulur} path={STOCK_ENTRY_PATH} branches={tills} />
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
    // Deftere girmiş fatura kalemleri, gün + malzeme: aynı gün aynı malzemenin girişine satırda uyarı (ST1-4c (6), engel
    // değil). Asistanın kartı ve kasanın formuyla aynı okuma; forma yalnız kişinin yazabildiği günler gider
    entryInvoiceLineDays(db, branch.id),
  ]);
  const presetInvoice = rawInvoice && /^\d+$/.test(rawInvoice) && linkable.some((i) => i.id === Number(rawInvoice)) ? Number(rawInvoice) : null;
  // Öbür ucu şubelerle sınırlı yöneticinin olmayan transfer: "başka bir şube"; iptali iki ucu da ister, düğmesi çizilmez
  const branchName = (id: string) => gorunenSubeAdi(id, branches, dil);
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
          <CardHeader title={m.sayfa.yeniKayit(branch.name)} description={admin ? m.sayfa.tutarIstegeBagliKdv : m.sayfa.bugunTeslimAlinanMali} />
          <CardContent>
            {invoiced ? (
              <Notice
                tone="warn"
                size="sm"
                className="mb-4"
                title={m.sayfa.faturalariPaneleGeliyor(branch.name)}
                text={m.sayfa.faturasiGelenMaliBurada(admin ? m.sayfa.elleGirilmisKalemiOlmayan : "")}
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
              invoices={linkable.map((i) => ({ id: i.id, label: `${dateTR(i.date)} · ${i.supplier}${i.invoiceNo ? ` · ${i.invoiceNo}` : ""}${i.linked ? m.sayfa.kalemGirildi(i.linked) : ""}` }))}
              presetInvoice={presetInvoice}
              transferTargets={transferTargets}
              invoiceLines={admin ? invoiceLines : invoiceLineKeysOn(invoiceLines, today)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={m.sayfa.sonKayitlar} description={m.sayfa.iptalEdilenSatirListede} />
          <CardContent>
            {recent.length ? (
              <ul className="divide-y divide-line">
                {recent.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm text-ink">
                        {r.ingredientName} · <span className="tabular">{num(r.enteredQty)}</span> {birimAdi(r.enteredUnit, dil, num(r.enteredQty))}
                        {r.amount !== null ? <span className="text-ink-mute"> · {tl(r.amount, 2)}</span> : null}{" "}
                        {r.kind === "duzeltme" ? <Badge tone="gray">{stockEntryLabel(dil).duzeltme}</Badge> : null}
                        {r.transfer ? <Badge tone="gray">{r.transfer.dir === "cikis" ? m.sayfa.transfer(branchName(r.transfer.otherBranchId)) : m.sayfa.transfer2(branchName(r.transfer.otherBranchId))}</Badge> : null}{" "}
                        {r.voided ? <Badge tone="gray">{m.sayfa.iptal}</Badge> : null}
                      </p>
                      <p className="text-xs text-ink-mute">
                        {dateTR(r.date)}
                        {r.supplier ? ` · ${r.supplier}` : ""}
                        {r.invoice ? m.sayfa.fatura(r.invoice.supplier, dateTR(r.invoice.date)) : ""}
                        {r.note ? ` · ${r.kind === "duzeltme" ? adjustNoteText(r.note, dil) : r.note}` : ""}
                        {r.createdByName ? ` · ${r.createdByName}` : ""}
                        {r.voided ? m.sayfa.iptal2(r.voided.reason ?? "") : ""}
                      </p>
                    </div>
                    {admin && !r.voided && (!r.transfer || satirGorunur(r.transfer.otherBranchId)) ? (
                      <VoidEntryButton id={r.id} label={`${r.ingredientName} ${miktarBirimi(num(r.enteredQty), r.enteredUnit, dil)} (${dateTR(r.date)})${r.transfer ? m.sayfa.transferinIkiSubedekiSatiri : ""}`} />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Notice tone="neutral" size="sm" title={m.sayfa.henuzKayitYok} />
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
