"use client";

import { ArrowRightLeft, Camera, Megaphone, Pencil, Plus, ReceiptText, Tags, Trash2, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { ExpenseBranchField, expenseBranchName, type ExpenseBranchChoice } from "@/components/panel/expense-branch-field";
import { useIsYeri } from "@/components/panel/is-yeri";
import { useParaBicimi } from "@/components/panel/para-kapsami";
import { PhotoThumb } from "@/components/panel/photo-picker";
import { PhotoViewer } from "@/components/panel/photo-viewer";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, NumberInput, Select, Textarea } from "@/components/ui/form";
import { EmptyState, InfoTip, Stat } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { ParaStatBreakdown } from "@/components/ui/stat-breakdown";
import { Switch } from "@/components/ui/switch";
import { unwrittenCardReasonText, type UnwrittenCardReason } from "@/lib/asilpos/card-expenses";
import { SHARED_COSTS_NOTE } from "@/lib/branch-view";
import { BRANCH_REQUIRED, EXPENSE_SHARED } from "@/lib/branches";
import { PANEL_FIXED_GROUPS } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { belirsizMi, ortakBicim } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { giderGrubuMetin } from "@/lib/gider-grubu-metin";
import { kayitliAciklama, kayitliKategori, kayitliNot, saklananAciklama, saklananKategori, saklananNot } from "@/lib/harcama-kayit-metin";
import { KESIRSIZ_TUTAR, kesirAsar } from "@/lib/para";
import { genitive } from "@/lib/recipe-change";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { cn } from "@/lib/utils";
import {
  convertFixedToMonthly,
  deleteExpenseCategory,
  deleteExpenseEntry,
  restoreExpenseEntry,
  saveExpenseCategory,
  saveExpenseEntry,
} from "@/server/actions/expenses";

import { harcamaMetin } from "./harcama-metin";
import { expenseBreakdowns, missingCategories } from "./summary";

type Section = "mal" | "personel" | "faturalar" | "kira" | "genel";
type Group = "kira" | "personel" | "reklam" | "diger";
type Method = "nakit" | "kart" | "havale" | "diger";

export interface CategoryRow {
  id: number;
  name: string;
  section: Section;
  panelGroup: Group;
  /** Bağlı fatura kategorisinin anahtarı (kayıtlarda duran değer) ve ekrandaki adı */
  invoiceCategory: string | null;
  invoiceCategoryName?: string | null;
  monthly: boolean;
  active: boolean;
  /** Bu ay girilmesi bekleniyor mu ("her ay" ve ilk kaydından sonraki aylar) */
  expected: boolean;
  /** Bütün aylardaki kayıt sayısı (silinebilir mi) */
  entryCount: number;
  monthEntries: number;
  monthInvoices: number;
  /** Ayın toplamı: "Tümü"de girilenler + bağlı faturalar; şube seçiliyken yalnız şubenin kendi kayıtları (`expenseSplit`) */
  monthTotal: number;
  prevTotal: number;
  /** Şube seçiliyken işletme geneli kısım (şubesi boş kayıtlar ve bağlı faturalar; toplama girmez); "Tümü"de 0 */
  sharedTotal: number;
  /**
   * İşletme geneli giderler "Yalnız not" kipinde (şube ayrımı parça 6) bu ay işletme geneli kayıt ya da fatura var: tutarı
   * yazılmaz (`sharedTotal` 0), "girilmedi" uyarısı çıkmaz
   */
  sharedNote?: boolean;
}
export interface EntryRow {
  id: number;
  date: string;
  categoryId: number;
  description: string | null;
  amount: number;
  paymentMethod: Method | null;
  note: string | null;
  /** Fişin fotoğrafı (kasadan çıkan bir fişten yazıldıysa) */
  photoId?: number | null;
  /** Fişteki KDV (bilgi) */
  vat?: number | null;
  /** Bağlı kasadan çıkan satırı ve kasa günü: tutar ve tarih orada düzeltilir */
  cashOutId?: number | null;
  cashOutDate?: string | null;
  /** Sahibi bir cari borç (faturasız alımın gideri): tedarikçi ve sayfası; tutar, gün ve kategori orada düzeltilir */
  cari?: { name: string; href: string | null } | null;
  /** Giderin şubesi; null = işletme geneli */
  branchId?: string | null;
  /** Şube seçiliyken işletme geneli kayıt (şubesi boş): satırda rozet, şubenin toplamına girmez */
  shared?: boolean;
  /** AsilPOS'ta şirket kartıyla girilen kayıt (tutar, gün ve şube kasanın) */
  companyCard?: boolean;
  /** Şirket kartı kaydı pasif kategoride (kasa listeyi aldıktan sonra pasif yapıldı): kategoriyi düzeltin */
  passiveCategory?: boolean;
  /** Olası çift kayıt: aynı gün, aynı tutar ve kategoride şirket kartı kaydı ile elle girilmiş kayıt */
  twin?: boolean;
}

/**
 * Aylık harcamalar'a yazılamamış şirket kartı harcaması (AsilPOS; kategorisiz ya da kategorisi panelde yok): yalnız
 * uyarıda, hiçbir toplama girmez (src/lib/asilpos/card-expenses.ts unwrittenCardExpenses)
 */
export interface CardMissingRow {
  /** Hareketin kimliği */
  id: string;
  date: string;
  /** "Tümü"de harcamanın şubesi; şube seçiliyken null */
  branchName: string | null;
  amount: number;
  description: string;
  reason: UnwrittenCardReason;
  /** O günün kasa görünümü (açamayan rolde null) */
  href: string | null;
}

export interface InvoiceItem {
  id: number;
  date: string;
  supplier: string;
  net: number;
  categoryId: number;
  /** Faturanın kategorisinin adı */
  invoiceCategory: string;
}
export interface FixedCandidate {
  id: number;
  name: string;
  section: string;
  group: Group;
  amount: number;
}

const SECTION_LABEL = (soz: typeof harcamaMetin.tr): Record<Section, string> => ({
  mal: soz.malMaliyetiNakitMarket,
  personel: soz.personelGiderleri,
  faturalar: soz.faturaGiderleriElektrikSu,
  kira: soz.kiraGiderleri,
  genel: soz.isletmeGenelGiderleri,
});
const SECTION_SHORT = (soz: typeof harcamaMetin.tr): Record<Section, string> => ({ mal: soz.malMaliyeti, personel: soz.personel, faturalar: soz.faturalar, kira: soz.kira, genel: soz.genelGider });
const METHODS = (soz: typeof harcamaMetin.tr): { value: Method; label: string }[] => [
  { value: "nakit", label: soz.nakit },
  { value: "kart", label: soz.kart },
  { value: "havale", label: soz.havaleEft },
  { value: "diger", label: soz.diger },
];
const METHOD_LABEL = (soz: typeof harcamaMetin.tr) => Object.fromEntries(METHODS(soz).map((m) => [m.value, m.label])) as Record<Method, string>;

/** Yerel saatle bugün (YYYY-AA-GG) */
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const moneyText = (v: number, dil: Dil = "tr") => (v ? ortakBicim(dil).num(v, 2).replace(/[.,]00$/, "") : "");

type EntryDraft = {
  id: number | null;
  date: string;
  categoryId: string;
  description: string;
  amount: string;
  paymentMethod: Method | null;
  note: string;
  /** Kasadan çıkan fişten: fotoğrafı ve kasa günü (tutar ve tarih orada düzeltilir) */
  photoId?: number | null;
  cashOutDate?: string | null;
  /** Cari borcun gideri: tutar, tarih ve kategori Tedarikçiler'de düzeltilir */
  cari?: { name: string; href: string | null } | null;
  /** Şube kimliği ya da "isletme" (işletme geneli) */
  branchId: string;
};

/**
 * Aylık harcamalar: hızlı ekleme, ayın harcamaları (kategori kategori; bağlı faturalar dahil), kategoriler ve
 * her ay aynı sayılan sabit giderleri aylık girişe çevirme.
 */
export function MonthlyExpenses({
  month,
  isCurrent,
  categories,
  entries,
  invoices,
  fixed,
  invoiceCategories,
  branches,
  branchName: viewBranch = null,
  sharedHidden = false,
  cardMissing = [],
  kategoriNotu = null,
}: {
  /** Kategoriler değiştirilemiyorsa nedeni (şubelerle sınırlı yönetici): düğmeler çizilmez, not yazılır */
  kategoriNotu?: string | null;
  month: string;
  isCurrent: boolean;
  /** Seçili şube (şube görünümü); "Tümü"de null. Toplam şubenin kendi kayıtları, işletme geneli ayrı (expenseSplit) */
  branchName?: string | null;
  /** İşletme geneli giderler "Yalnız not" kipinde (şube ayrımı parça 6): işletme geneli kayıt listede ve tutarda yok */
  sharedHidden?: boolean;
  /** Ayın Aylık harcamalar'a yazılamamış şirket kartı harcamaları (uyarı; toplama girmez) */
  cardMissing?: CardMissingRow[];
  categories: CategoryRow[];
  entries: EntryRow[];
  invoices: InvoiceItem[];
  fixed: FixedCandidate[];
  invoiceCategories: { key: string; name: string }[];
  branches: ExpenseBranchChoice;
}) {
  const dil = useDil();
  const soz = useMetin(harcamaMetin);
  // Örnekler mağazada kafeye özgü sözle yazılmaz (docs/DIL.md › Mağazanın sözü)
  const kafe = useIsYeri() === "kafe";
  const { monthLabel, num, tutarOku, tarih } = ortakBicim(dil);
  const [pending, start] = useActionTransition();
  // Tutarlar sayfanın para biriminde (P10b; SayfaParasi). Yabancı para birimli şubede fatura (Türk lirası, işletme geneli)
  // yok: "Fatura dışı" ve "Faturadan" kartları, fatura cümleleri ve Faturalar bağlantıları çizilmez
  const para = useParaBicimi();
  const { tl } = para;
  const yabanci = yabanciParada(para.birim);
  const defaultDate = isCurrent ? localToday() : `${month}-01`;
  const active = categories.filter((c) => c.active);
  const blank = (categoryId = ""): EntryDraft => ({
    id: null,
    date: defaultDate,
    categoryId,
    description: "",
    amount: "",
    paymentMethod: null,
    note: "",
    branchId: branches.defaultId,
  });
  const branchName = (id: string) => expenseBranchName(branches, id, dil);
  const [draft, setDraft] = useState<EntryDraft>(() => blank(active[0] ? String(active[0].id) : ""));
  const [editing, setEditing] = useState<EntryDraft | null>(null);
  useYazimDili(dil, (yazildigi) => {
    setDraft((d) => ({ ...d, amount: taslakSayisi(d.amount, yazildigi, dil) }));
    setEditing((d) => d && { ...d, amount: taslakSayisi(d.amount, yazildigi, dil) });
  });
  const [catEdit, setCatEdit] = useState<CategoryRow | "new" | null>(null);
  const [converting, setConverting] = useState<FixedCandidate | null>(null);
  const [showAllFixed, setShowAllFixed] = useState(false);

  const total = categories.reduce((a, c) => a + c.monthTotal, 0);
  const prevTotal = categories.reduce((a, c) => a + c.prevTotal, 0);
  const ads = categories.filter((c) => c.panelGroup === "reklam").reduce((a, c) => a + c.monthTotal, 0);
  const offInvoice = categories.reduce((a, c) => a + c.monthEntries, 0);
  const fromInvoices = categories.reduce((a, c) => a + c.monthInvoices, 0);
  const shared = categories.reduce((a, c) => a + c.sharedTotal, 0);
  const sharedNote = sharedHidden && categories.some((c) => c.sharedNote);
  const missing = missingCategories(categories);
  const shownFixed = showAllFixed ? fixed : fixed.filter((f) => f.group === "reklam");
  const breakdown = expenseBreakdowns(month, categories, entries, invoices, viewBranch !== null, dil);

  const save = (d: EntryDraft, done: () => void) => {
    const amount = tutarOku(d.amount);
    if (!d.categoryId) return void toast.error(soz.kategoriSecin); // uyari-kodsuz: form
    if (belirsizMi(amount)) return void toast.error(belirsizSozu(d.amount, dil)); // uyari-kodsuz: form
    if (amount === null || !amount) return void toast.error(soz.tutariYazinOr12); // uyari-kodsuz: form
    // Kuruşsuz para biriminde (KES) küsurat yazılmaz (eylem de reddeder); Türk lirasında hep false
    if (kesirAsar(amount, para)) return void toast.error(cozHata(KESIRSIZ_TUTAR, dil)); // uyari-kodsuz: form
    if (!d.date) return void toast.error(soz.tarihSecin); // uyari-kodsuz: form
    // yönetici-kapsamı: muaf form denetimi (sunucu kapsamı denetler)
    if (branches.ask && !d.branchId) return void toast.error(cozHata(BRANCH_REQUIRED, dil)); // uyari-kodsuz: form
    if (!d.date.startsWith(month) && !d.id) toast.message(soz.tarihAyindaOAyin(monthLabel(d.date.slice(0, 7))));
    start(async () => {
      const r = await saveExpenseEntry({
        id: d.id,
        date: d.date,
        categoryId: Number(d.categoryId),
        description: d.description,
        amount,
        paymentMethod: d.paymentMethod,
        note: d.note,
        branchId: d.branchId,
      });
      if (!r.ok) return void toast.error(r.error);
      const cat = categories.find((c) => c.id === Number(d.categoryId));
      toast.success(`${d.id ? soz.duzeltildi : soz.eklendi}: ${cat ? kayitliKategori(cat.name, dil) : soz.harcama2} · ${tl(amount, 2)}${branches.ask ? ` · ${branchName(d.branchId)}` : ""}`);
      done();
    });
  };
  const remove = (e: EntryRow) =>
    start(async () => {
      const r = await deleteExpenseEntry(e.id);
      if (!r.ok) return void toast.error(r.error);
      setEditing(null);
      toast.success(soz.silindi(tl(e.amount, 2), e.cashOutId ? soz.kasaSatiriKalir : ""), {
        action: {
          label: soz.geriAl,
          onClick: () =>
            start(async () => {
              const x = await restoreExpenseEntry(r.data);
              if (!x.ok) return void toast.error(x.error);
              toast.success(soz.geriAlindi(tl(e.amount, 2)));
            }),
        },
      });
    });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    save(draft, () => setDraft((d) => ({ ...blank(d.categoryId), date: d.date, paymentMethod: d.paymentMethod, branchId: d.branchId })));
  };

  return (
    <>
      {/* Kartlara dokununca rakamın dökümü açılır (kategori ya da kayıt kayıt) */}
      <div className={yabanci ? "mb-6 grid grid-cols-2 gap-3 lg:grid-cols-2 lg:gap-6" : "mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6"}>
        <ParaStatBreakdown
          birim={para.birim}
          title={soz.harcamalari(monthLabel(month))}
          description={yabanci ? soz.kategoriKategoriGirilenHarcamalar : soz.kategoriKategoriGirilenHarcamalarOdenen}
          groups={breakdown.total}
          total={total}
          exact
          empty={soz.buAyHarcamaYok}
        >
          <Stat
            compact
            icon={<Wallet />}
            label={soz.toplami(monthLabel(month))}
            value={tl(total)}
            sub={shared ? soz.isletmeGeneliAyri(tl(shared)) : prevTotal ? soz.gecenAy(tl(prevTotal)) : soz.gecenAyKayitYok}
            info={
              yabanci
                ? soz.buSayfadakiButunKategoriler
                : soz.buSayfadakiButunKategorilerGirilen
            }
          />
        </ParaStatBreakdown>
        <ParaStatBreakdown
          birim={para.birim}
          title={soz.reklamInfluencer(monthLabel(month))}
          description={yabanci ? soz.reklamGrubundakiKategorilerKayit : soz.reklamGrubundakiKategorilerKayitKayit}
          groups={breakdown.ads}
          total={ads}
          exact
          empty={soz.buAyReklamHarcamasi}
        >
          {/* Yabancı para birimli şubenin Genel bakış'ında "Para nereye gitti?" çizilmez (P10a): orayı göstermez */}
          <Stat compact icon={<Megaphone />} label={soz.reklamInfluencer2} value={tl(ads)} sub={yabanci ? soz.reklamGrubundakiKategoriler : soz.paraNereyeGittiDe} />
        </ParaStatBreakdown>
        {yabanci ? null : (
          <>
            <ParaStatBreakdown
              birim={para.birim}
              title={soz.faturaDisi(monthLabel(month))}
              description={soz.buSayfadaGirilenHarcamalar}
              groups={breakdown.offInvoice}
              total={offInvoice}
              exact
              empty={soz.buAyGirilmisHarcama}
            >
              <Stat compact icon={<ReceiptText />} label={soz.faturaDisi2} value={tl(offInvoice)} sub={soz.buSayfadaGirilenlerKdv} />
            </ParaStatBreakdown>
            <ParaStatBreakdown
              birim={para.birim}
              title={soz.faturadan(monthLabel(month))}
              description={soz.kategorilereBagliFaturaKategorilerinden}
              groups={breakdown.fromInvoices}
              total={fromInvoices}
              exact
              empty={soz.buAyBagliKategorilerden}
            >
              <Stat
                compact
                icon={<Tags />}
                label={soz.faturadan2}
                value={tl(fromInvoices)}
                sub={fromInvoices ? (viewBranch ? (sharedHidden ? soz.subesineSecilmisFaturalar(viewBranch) : soz.isletmeGeneliSubeninToplamina) : soz.bagliFaturaKategorilerinden) : soz.bagliFaturaYok}
              />
            </ParaStatBreakdown>
          </>
        )}
      </div>

      {viewBranch && sharedNote ? (
        <Notice
          tone="neutral"
          size="sm"
          className="mb-4"
          title={soz.seciliYalnizHarcamalari(viewBranch, genitive(viewBranch, dil))}
          text={soz.subesiSecilmemisHarcamalarVe(cozHata(SHARED_COSTS_NOTE, dil))}
        />
      ) : null}
      {viewBranch && shared ? (
        <Notice
          tone="neutral"
          size="sm"
          className="mb-4"
          title={soz.seciliToplamYalnizHarcamalari(viewBranch, genitive(viewBranch, dil))}
          text={soz.subesiSecilmemisHarcamalarVeKategoriye(tl(shared))}
        />
      ) : null}
      {cardMissing.length ? (
        <Notice
          tone="warn"
          risk="para"
          className="mb-4"
          defaultOpen={cardMissing.length <= 5}
          detailsLabel={soz.harcamalar}
          title={soz.sirketKartiylaOdenenHarcama(cardMissing.length, tl(cardMissing.reduce((a, x) => a + x.amount, 0), 2))}
          text={
            cardMissing.every((x) => x.reason === "yazilmadi")
              ? soz.buTutarGelirGider
              : soz.kategorisiOlmadigiIcinGelir
          }
        >
          <ul className="divide-y divide-ink/[0.06]">
            {cardMissing.map((x) => (
              <li key={x.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                <span className="min-w-0">
                  <span className="text-ink">{x.description || soz.aciklamasiz}</span>
                  <span className="ml-1.5 text-xs text-ink-mute">
                    {tarih(x.date)}
                    {x.branchName ? ` · ${x.branchName}` : ""} · {unwrittenCardReasonText(x.reason, dil)}
                  </span>
                </span>
                <span className="flex items-baseline gap-3">
                  <span className="font-medium text-ink tabular">{tl(x.amount, 2)}</span>
                  {x.href ? <NoticeLink href={x.href}>{soz.kasadaAc}</NoticeLink> : null}
                </span>
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {missing.length ? (
        <Notice
          tone="warn"
          risk="para"
          live="polite"
          className="mb-4"
          title={soz.icinGirilmedi(missing.map((c) => kayitliKategori(c.name, dil)).join(", "), monthLabel(month))}
          text={soz.girilmezseAyinGideriEksik}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader
            icon={<Plus />}
            title={soz.harcamaEkle}
            description={yabanci ? soz.reklamInfluencerOdemesiNakit : soz.reklamInfluencerOdemesiNakitAlim}
          />
          <CardContent>
            {active.length ? (
              <form className="grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
                <Field label={soz.kategori} htmlFor="x-cat" className="sm:col-span-2">
                  <Select
                    id="x-cat"
                    value={draft.categoryId}
                    onChange={(e) => (e.target.value === "__new" ? setCatEdit("new") : setDraft((d) => ({ ...d, categoryId: e.target.value })))}
                  >
                    {active.map((c) => (
                      <option key={c.id} value={c.id}>
                        {kayitliKategori(c.name, dil)}
                      </option>
                    ))}
                    <option value="__new">{soz.yeniKategori}</option>
                  </Select>
                </Field>
                <Field label={soz.tutar(para.simge)} htmlFor="x-amt" tip={soz.odenenTutarKdvAyrilmaz}>
                  <NumberInput id="x-amt" inputMode="text" value={draft.amount} onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))} placeholder="0" enterKeyHint="done" />
                </Field>
                <Field label={soz.tarih} htmlFor="x-date">
                  <Input id="x-date" type="date" value={draft.date} onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))} />
                </Field>
                <Field label={soz.aciklama} htmlFor="x-desc" className="sm:col-span-2">
                  <Input
                    id="x-desc"
                    value={draft.description}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                    placeholder={kafe ? soz.orKahveseverStoryInstagram : soz.orMagazaHarcamasi}
                    autoComplete="off"
                  />
                </Field>
                <Field label={soz.odeme} className="sm:col-span-2">
                  <Segmented<Method | "">
                    label={soz.odemeSekli}
                    stretch
                    value={draft.paymentMethod ?? ""}
                    onChange={(v) => setDraft((d) => ({ ...d, paymentMethod: v === d.paymentMethod ? null : (v as Method) || null }))}
                    options={METHODS(soz)}
                  />
                </Field>
                {branches.ask ? (
                  <ExpenseBranchField
                    id="x-branch"
                    className="sm:col-span-2"
                    choice={branches}
                    value={draft.branchId}
                    onChange={(v) => setDraft((d) => ({ ...d, branchId: v }))}
                  />
                ) : null}
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={pending} className="w-full sm:w-auto">
                    <Plus size={16} /> {pending ? soz.kaydediliyor : soz.ekle}
                  </Button>
                </div>
              </form>
            ) : (
              <EmptyState
                title={soz.onceBirKategoriEkleyin}
                description={soz.orReklamInfluencerNakit}
                action={
                  kategoriNotu ? undefined : (
                    <Button onClick={() => setCatEdit("new")}>
                      <Plus size={16} /> {soz.kategoriEkle}
                    </Button>
                  )
                }
              />
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader
            icon={<ReceiptText />}
            title={soz.harcamalari(monthLabel(month))}
            description={yabanci ? soz.kategoriKategoriKaleminUstune : soz.kategoriKategoriFaturadanGelenler}
            meta={<span className="font-semibold text-ink tabular">{tl(total)}</span>}
          />
          <CardContent className="space-y-3">
            {categories.filter((c) => c.monthTotal || c.sharedTotal || c.sharedNote || c.expected).length === 0 ? (
              <EmptyState title={soz.buAyHarcamaYok2} description={soz.soldanEkledikceBuradaKategori} />
            ) : (
              categories
                .filter((c) => c.monthTotal || c.sharedTotal || c.sharedNote || c.expected)
                .map((c) => {
                  const rows = entries.filter((e) => e.categoryId === c.id);
                  const invs = invoices.filter((i) => i.categoryId === c.id);
                  return (
                    <section key={c.id} className="rounded-card bg-surface px-3 py-2.5" aria-label={kayitliKategori(c.name, dil)}>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <h3 className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                          {kayitliKategori(c.name, dil)}
                          <Badge tone={c.panelGroup === "reklam" ? "violet" : c.section === "mal" ? "green" : "gray"}>
                            {c.panelGroup === "reklam" ? soz.reklam : SECTION_SHORT(soz)[c.section]}
                          </Badge>
                          {c.monthly ? <Badge tone="gray">{soz.herAy}</Badge> : null}
                        </h3>
                        <p className="text-sm text-ink tabular">
                          <span className="font-semibold">{tl(c.monthTotal)}</span>
                          {c.sharedTotal ? <span className="ml-1.5 text-xs text-ink-mute">{soz.isletmeGeneli(tl(c.sharedTotal))}</span> : null}
                          {c.sharedNote ? <span className="ml-1.5 text-xs text-ink-mute">{soz.isletmeGeneliTumuDe}</span> : null}
                          {c.prevTotal ? <span className="ml-1.5 text-xs text-ink-mute">{soz.gecenAy2(tl(c.prevTotal))}</span> : null}
                        </p>
                      </div>
                      <ul className="mt-1.5 divide-y divide-ink/[0.06]">
                        {rows.map((e) => (
                          <li key={e.id}>
                            <button
                              type="button"
                              onClick={() =>
                                setEditing({
                                  id: e.id,
                                  date: e.date,
                                  categoryId: String(e.categoryId),
                                  description: e.description ?? "",
                                  amount: moneyText(e.amount, dil),
                                  paymentMethod: e.paymentMethod,
                                  note: e.note ?? "",
                                  photoId: e.photoId ?? null,
                                  cashOutDate: e.cashOutId ? (e.cashOutDate ?? e.date) : null,
                                  cari: e.cari ?? null,
                                  branchId: e.branchId ?? EXPENSE_SHARED,
                                })
                              }
                              className="flex w-full cursor-pointer items-start justify-between gap-3 py-2 text-left hover:bg-ink/[0.02] pointer-coarse:min-h-11"
                            >
                              <span className="min-w-0">
                                <span className="flex flex-wrap items-center gap-1.5 text-sm break-words text-ink">
                                  {e.description ? kayitliAciklama(e.description, dil) : soz.harcama}
                                  {e.photoId ? <Camera size={13} className="shrink-0 text-ink-mute" aria-label={soz.fisli2} role="img" /> : null}
                                  {e.cashOutId ? <Badge tone="gray">{soz.kasadan}</Badge> : null}
                                  {e.cari ? <Badge tone="amber">{soz.cari(e.cari.name)}</Badge> : null}
                                  {e.shared ? <Badge tone="gray">{soz.isletmeGeneli2}</Badge> : null}
                                  {e.companyCard ? <Badge tone="gray">{soz.sirketKarti}</Badge> : null}
                                  {e.passiveCategory ? (
                                    <Badge tone="amber" title={soz.kategoriPasifKasaHarcamayi}>
                                      {soz.pasifKategori}
                                    </Badge>
                                  ) : null}
                                  {e.twin ? (
                                    <Badge tone="amber" title={soz.ayniGunAyniTutar}>
                                      {soz.ciftOlabilir}
                                    </Badge>
                                  ) : null}
                                </span>
                                <span className="block text-xs text-ink-mute">
                                  {tarih(e.date)}
                                  {branches.ask ? ` · ${branchName(e.branchId ?? EXPENSE_SHARED)}` : ""}
                                  {e.paymentMethod ? ` · ${METHOD_LABEL(soz)[e.paymentMethod]}` : ""}
                                  {e.note ? ` · ${kayitliNot(e.note, dil)}` : ""}
                                </span>
                              </span>
                              <span className="shrink-0 text-sm text-ink tabular">{tl(e.amount, 2)}</span>
                            </button>
                          </li>
                        ))}
                        {invs.map((i) => (
                          <li key={`inv-${i.id}`} className="flex items-start justify-between gap-3 py-2">
                            <span className="min-w-0">
                              <Link
                                href={`/panel/faturalar?ay=${month}&ara=${encodeURIComponent(i.supplier)}#fatura-listesi`}
                                className="block text-sm break-words text-ink hover:underline pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                              >
                                {i.supplier}
                              </Link>
                              <span className="block text-xs text-ink-mute">
                                {soz.faturadanKdvHaric2(tarih(i.date), i.invoiceCategory, viewBranch ? soz.isletmeGeneli3 : "")}
                              </span>
                            </span>
                            <span className="shrink-0 text-sm text-ink-soft tabular">{tl(i.net, 2)}</span>
                          </li>
                        ))}
                        {!rows.length && !invs.length ? <li className="py-2 text-xs text-warn">{soz.buAyGirilmedi}</li> : null}
                      </ul>
                    </section>
                  );
                })
            )}
          </CardContent>
        </Card>
      </div>

      {shownFixed.length || fixed.length ? (
        <Card className="mt-4">
          <CardHeader
            icon={<ArrowRightLeft />}
            title={soz.herAyAyniTutarla}
            description={soz.sabitGiderlerdekiBuKalemler}
          />
          <CardContent>
            <ul className="divide-y divide-ink/[0.06] rounded-2xl bg-surface px-3">
              {shownFixed.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium break-words text-ink">{f.name}</span>
                    <span className="block text-xs text-ink-mute">
                      {soz.ayda(giderGrubuMetin(dil)[f.group].ad, tl(f.amount))}
                    </span>
                  </span>
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => setConverting(f)}>
                    <ArrowRightLeft size={14} /> {soz.aylikGiriseCevir}
                  </Button>
                </li>
              ))}
              {!shownFixed.length ? <li className="py-2.5 text-sm text-ink-mute">{soz.reklamGrubundaSabitGider}</li> : null}
            </ul>
            {fixed.length > fixed.filter((f) => f.group === "reklam").length ? (
              <button type="button" onClick={() => setShowAllFixed((v) => !v)} className="mt-2 cursor-pointer text-xs font-medium text-ink-soft hover:text-ink pointer-coarse:min-h-11">
                {showAllFixed ? soz.yalnizReklamGiderleriniGoster : soz.digerSabitGiderleriDe(num(fixed.length - fixed.filter((f) => f.group === "reklam").length))}
              </button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card className="mt-4">
        <CardHeader
          icon={<Tags />}
          title={soz.kategoriler}
          description={
            yabanci
              ? soz.herKategoriGelirGider
              : soz.herKategoriGelirGiderDe
          }
          meta={
            kategoriNotu ? undefined : (
              <Button size="sm" variant="secondary" onClick={() => setCatEdit("new")}>
                <Plus size={14} /> {soz.kategoriEkle}
              </Button>
            )
          }
        />
        <CardContent>
          {kategoriNotu ? <Notice tone="neutral" size="sm" className="mb-3" title={soz.kategorilerOrtak} text={kategoriNotu} /> : null}
          <ul className="divide-y divide-ink/[0.06] rounded-card bg-surface px-3">
            {categories.map((c) => (
              <li key={c.id} className={cn("flex flex-wrap items-center justify-between gap-2 py-2.5", !c.active && "opacity-60")}>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-ink">
                    {kayitliKategori(c.name, dil)}
                    {c.monthly ? <Badge tone="gray">{soz.herAy}</Badge> : null}
                    {!c.active ? <Badge tone="gray">{soz.pasif}</Badge> : null}
                  </span>
                  <span className="block text-xs text-ink-mute">
                    {SECTION_LABEL(soz)[c.section]} · {giderGrubuMetin(dil)[c.panelGroup].ad}
                    {c.invoiceCategory && !yabanci ? soz.faturalari2(c.invoiceCategoryName ?? c.invoiceCategory) : ""}
                  </span>
                </span>
                {kategoriNotu ? null : (
                  <IconButton label={soz.kategorisiniDuzenle(kayitliKategori(c.name, dil))} onClick={() => setCatEdit(c)}>
                    <Pencil size={15} />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {editing ? (
        <EntryDialog
          draft={editing}
          categories={categories}
          branches={branches}
          pending={pending}
          onChange={setEditing}
          onClose={() => setEditing(null)}
          onSave={() => save(editing, () => setEditing(null))}
          onDelete={() => {
            const e = entries.find((x) => x.id === editing.id);
            if (e) remove(e);
          }}
        />
      ) : null}
      {catEdit ? (
        <CategoryDialog
          category={catEdit === "new" ? null : catEdit}
          invoiceCategories={invoiceCategories}
          usedInvoiceCategories={categories.filter((c) => c.invoiceCategory && (catEdit === "new" || c.id !== catEdit.id)).map((c) => c.invoiceCategory!)}
          // Yabancı para birimli şubede fatura bağlantısı sorulmaz (faturalar Türk lirası); kategorinin kayıtlı bağı değişmez
          invoicesShown={!yabanci}
          onClose={() => setCatEdit(null)}
          onSaved={(id) => {
            setCatEdit(null);
            if (id) setDraft((d) => ({ ...d, categoryId: String(id) }));
          }}
        />
      ) : null}
      <ConfirmDialog
        open={converting !== null}
        onClose={() => setConverting(null)}
        tone="primary"
        confirmLabel={soz.aylikGiriseCevir}
        title={converting ? soz.aylikGirilsinMi(converting.name) : ""}
        description={
          converting
            ? yabanci
              ? soz.danItibarenSabitGiderlerde(monthLabel(month), converting.name, monthLabel(month), tl(converting.amount))
              : soz.danItibarenSabitGiderlerdeSayilmaz(monthLabel(month), converting.name, monthLabel(month), tl(converting.amount))
            : undefined
        }
        pending={pending}
        onConfirm={() => {
          const f = converting;
          if (!f) return;
          start(async () => {
            const r = await convertFixedToMonthly(f.id, month);
            if (!r.ok) return void toast.error(r.error);
            setConverting(null);
            toast.success(
              yabanci
                ? soz.artikAylikGiriliyor(f.name, r.data.estimated ? soz.buAyIcinTahmini : "")
                : soz.artikAylikGiriliyorBasabas(f.name, r.data.moved ? soz.ayinTutariTasindi(r.data.moved) : "", r.data.estimated ? soz.buAyIcinTahminiTutar : ""),
            );
          });
        }}
      />
    </>
  );
}

function EntryDialog({
  draft,
  categories,
  branches,
  pending,
  onChange,
  onClose,
  onSave,
  onDelete,
}: {
  draft: EntryDraft;
  categories: CategoryRow[];
  branches: ExpenseBranchChoice;
  pending: boolean;
  onChange: (d: EntryDraft) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const soz = useMetin(harcamaMetin);
  const dil = useDil();
  const { tarih } = ortakBicim(dil);
  const set = (p: Partial<EntryDraft>) => onChange({ ...draft, ...p });
  const router = useRouter();
  // Tutar etiketinde sayfanın para birimi (P10b; SayfaParasi)
  const para = useParaBicimi();
  const [viewer, setViewer] = useState<{ id: number; caption: string } | null>(null);
  const cari = draft.cari ?? null;
  const linked = Boolean(draft.cashOutDate) || Boolean(cari);
  return (
    <Dialog
      open
      onClose={onClose}
      title={soz.harcamayiDuzenle}
      footerStart={
        <Button variant="ghost" className="text-bad" disabled={pending} onClick={onDelete}>
          <Trash2 size={15} /> {soz.sil}
        </Button>
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {soz.vazgec}
          </Button>
          <Button onClick={onSave} disabled={pending}>
            {pending ? soz.kaydediliyor : soz.kaydet}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {draft.photoId ? (
          <PhotoThumb id={draft.photoId} caption={soz.fisinFotografi} onOpen={() => setViewer({ id: draft.photoId!, caption: soz.fisinFotografi })} className="sm:col-span-2" />
        ) : null}
        {cari ? (
          <Notice
            tone="warn"
            size="sm"
            className="sm:col-span-2"
            title={soz.buHarcamaTedarikcisininFaturasiz(cari.name)}
            action={
              cari.href ? (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    onClose();
                    router.push(cari.href!);
                  }}
                >
                  {soz.tedarikciyeGit}
                </Button>
              ) : undefined
            }
          />
        ) : draft.cashOutDate ? (
          <Notice
            tone="neutral"
            size="sm"
            className="sm:col-span-2"
            title={soz.kasaRaporundakiBirFisten(tarih(draft.cashOutDate!))}
            action={
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  // Önce pencere kapanır, sonra sayfa değişir (açık pencereyle gezinme olmaz)
                  onClose();
                  router.push(`/panel/kasa?gun=${draft.cashOutDate}`);
                }}
              >
                {soz.kasaRaporunaGit}
              </Button>
            }
          />
        ) : null}
        <fieldset className="grid min-w-0 gap-3 sm:col-span-2 sm:grid-cols-2">
          <legend className="sr-only">{soz.harcamaninBilgileri}</legend>
          <Field label={soz.kategori} htmlFor="e-cat" className="sm:col-span-2">
            <Select id="e-cat" value={draft.categoryId} onChange={(e) => set({ categoryId: e.target.value })} disabled={Boolean(cari)}>
              {categories
                .filter((c) => c.active || String(c.id) === draft.categoryId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {kayitliKategori(c.name, dil)}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={soz.tutar(para.simge)} htmlFor="e-amt" tip={soz.odenenTutarKdvAyrilmaz}>
            <NumberInput id="e-amt" inputMode="text" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} readOnly={linked} disabled={linked} />
          </Field>
          <Field label={soz.tarih} htmlFor="e-date">
            <Input id="e-date" type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} readOnly={linked} disabled={linked} />
          </Field>
          <Field label={soz.aciklama} htmlFor="e-desc" className="sm:col-span-2">
            <Input id="e-desc" value={kayitliAciklama(draft.description, dil)} onChange={(e) => set({ description: saklananAciklama(e.target.value, dil) })} autoComplete="off" />
          </Field>
          <Field label={soz.odeme} className="sm:col-span-2">
            <Segmented<Method | "">
              label={soz.odemeSekli}
              stretch
              value={draft.paymentMethod ?? ""}
              onChange={(v) => set({ paymentMethod: v === draft.paymentMethod ? null : (v as Method) || null })}
              options={METHODS(soz)}
            />
          </Field>
          {branches.ask ? (
            <ExpenseBranchField
              id="e-branch"
              className="sm:col-span-2"
              choice={branches}
              value={draft.branchId}
              onChange={(v) => set({ branchId: v })}
              // Kaynağa bağlı kaydın şubesi kaynağın: kasadan çıkanınki o kasanın, cari giderinki Tedarikçiler'de
              locked={cari ? soz.subesiTedarikcilerDekiFaturasiz : draft.cashOutDate ? soz.subesiFisinCiktigiKasanin : null}
            />
          ) : null}
          <Field label={soz.not} htmlFor="e-note" className="sm:col-span-2">
            <Textarea id="e-note" rows={2} value={kayitliNot(draft.note, dil)} onChange={(e) => set({ note: saklananNot(e.target.value, dil) })} />
          </Field>
        </fieldset>
      </div>
      <PhotoViewer photo={viewer} onClose={() => setViewer(null)} />
    </Dialog>
  );
}

function CategoryDialog({
  category,
  invoiceCategories,
  usedInvoiceCategories,
  invoicesShown,
  onClose,
  onSaved,
}: {
  category: CategoryRow | null;
  invoiceCategories: { key: string; name: string }[];
  usedInvoiceCategories: string[];
  /** "Faturalar'dan da say" sorulur mu (yabancı para birimli şubede hayır: faturalar Türk lirası; kayıtlı bağ korunur) */
  invoicesShown: boolean;
  onClose: () => void;
  onSaved: (id: number | null) => void;
}) {
  const soz = useMetin(harcamaMetin);
  const dil = useDil();
  const { num } = ortakBicim(dil);
  const [pending, start] = useActionTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Panelin açtığı kategorinin adı okuyanın dilinde; değiştirilmeden kaydedilirse kayıttaki ad kalır (saklananKategori)
  const ad = category ? kayitliKategori(category.name, dil) : "";
  const [f, setF] = useState({
    name: ad,
    section: category?.section ?? ("genel" as Section),
    panelGroup: category?.panelGroup ?? ("diger" as Group),
    invoiceCategory: category?.invoiceCategory ?? "",
    monthly: category?.monthly ?? false,
    active: category?.active ?? true,
  });
  const submit = () =>
    start(async () => {
      const r = await saveExpenseCategory({ id: category?.id ?? null, ...f, name: saklananKategori(f.name, category?.name, dil), invoiceCategory: f.invoiceCategory || null });
      if (!r.ok) return void toast.error(r.error);
      toast.success(category ? soz.kaydedildi(f.name) : soz.eklendi2(f.name));
      onSaved(category ? null : r.data.id);
    });
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title={category ? soz.kategoriyiDuzenle : soz.yeniHarcamaKategorisi}
        footerStart={
          category ? (
            <Button variant="ghost" className="text-bad" disabled={pending} onClick={() => setConfirmDelete(true)}>
              <Trash2 size={15} /> {soz.sil}
            </Button>
          ) : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              {soz.vazgec}
            </Button>
            <Button onClick={submit} disabled={pending || !f.name.trim()}>
              {pending ? soz.kaydediliyor : soz.kaydet}
            </Button>
          </>
        }
      >
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label={soz.ad} htmlFor="c-name">
            <Input id="c-name" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} placeholder={soz.orInfluencerGoogleReklami} data-autofocus />
          </Field>
          <Field label={soz.gelirGiderDeNerede} htmlFor="c-sec" tip={soz.malMaliyetiSecilirseAyin}>
            <Select id="c-sec" value={f.section} onChange={(e) => setF((x) => ({ ...x, section: e.target.value as Section }))}>
              {(Object.keys(SECTION_LABEL(soz)) as Section[]).map((k) => (
                <option key={k} value={k}>
                  {SECTION_LABEL(soz)[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={soz.genelBakisGrubu} htmlFor="c-grp" tip={soz.paraNereyeGittiBolumunde}>
            <Select id="c-grp" value={f.panelGroup} onChange={(e) => setF((x) => ({ ...x, panelGroup: e.target.value as Group }))}>
              {PANEL_FIXED_GROUPS.map((g) => (
                <option key={g.key} value={g.key}>
                  {giderGrubuMetin(dil)[g.key].ad}
                </option>
              ))}
            </Select>
          </Field>
          {invoicesShown ? (
            <Field
              label={soz.faturalarDanDaSay}
              htmlFor="c-inv"
              tip={soz.secilenKategoridekiFaturalarParasut}
              hint={f.invoiceCategory ? soz.faturalariBuKategoriyeEklenir(invoiceCategories.find((c) => c.key === f.invoiceCategory)?.name ?? f.invoiceCategory) : soz.yalnizBuSayfadaGirilenler}
            >
              <Select id="c-inv" value={f.invoiceCategory} onChange={(e) => setF((x) => ({ ...x, invoiceCategory: e.target.value }))}>
                <option value="">{soz.hayir}</option>
                {invoiceCategories.map((c) => (
                  <option key={c.key} value={c.key} disabled={usedInvoiceCategories.includes(c.key)}>
                    {c.name}
                    {usedInvoiceCategories.includes(c.key) ? soz.baskaKategoride : ""}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Switch checked={f.monthly} onChange={(v) => setF((x) => ({ ...x, monthly: v }))} label={soz.herAyGirilsin} showText onText={soz.herAyGirilir} offText={soz.aradaBir} />
            <InfoTip text={soz.herAyGirilecekKategori} />
            {category ? <Switch checked={f.active} onChange={(v) => setF((x) => ({ ...x, active: v }))} label={soz.kategoriEtkin} showText onText={soz.etkin} offText={soz.pasif2} /> : null}
          </div>
          <button type="submit" hidden />
        </form>
      </Dialog>
      {/* Harcaması olan kategori silinemez: onay penceresi silmek yerine pasif yapmayı sunar (sunucu da reddeder) */}
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={category?.entryCount ? soz.silinemiyor(ad) : soz.silinsinMi(ad)}
        description={
          category?.entryCount
            ? soz.buKategorideHarcamaVar(num(category.entryCount), category.active ? soz.bununYerinePasifYapabilirsiniz : soz.kategoriZatenPasifGecmis)
            : soz.kategoriSilinirHarcamasiYok
        }
        tone={category?.entryCount ? "primary" : "danger"}
        confirmLabel={category?.entryCount ? (category.active ? soz.pasifYap : soz.tamam) : soz.sil}
        pending={pending}
        onConfirm={() =>
          start(async () => {
            if (!category) return;
            if (category.entryCount) {
              if (!category.active) return void setConfirmDelete(false);
              // Formda kaydedilmemiş değişiklikler yazılmaz: kategori kayıtlı haliyle pasif olur
              const { id, name, section, panelGroup, invoiceCategory, monthly } = category;
              const p = await saveExpenseCategory({ id, name, section, panelGroup, invoiceCategory, monthly, active: false });
              if (!p.ok) return void toast.error(p.error);
              toast.success(soz.pasifYapildi(ad));
              setConfirmDelete(false);
              return void onSaved(null);
            }
            const r = await deleteExpenseCategory(category.id);
            if (!r.ok) return void toast.error(r.error);
            toast.success(soz.silindi2(ad));
            setConfirmDelete(false);
            onSaved(null);
          })
        }
      />
    </>
  );
}
