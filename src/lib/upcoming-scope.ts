/**
 * Ödemeler ve faturalar alanının şube kipi (şube ayrımı D parça 4, 27 Kasım 2026; docs/SUBE.md › Şube ayrımı). Saf:
 * `loadUpcoming` (src/server/notify/digest.ts) listeyi bütün faturalar ve cari hesapla kurar (tedarikçinin hesabındaki
 * para firmanındır, mahsup firmanın hesabıyla yapılır), tek şube kipinde sonuç buradan süzülür:
 *
 * - hatırlatıcı: şubenin hatırlatıcısı listede; işletme geneli (şubesiz) hatırlatıcı yalnız İşletme geneli kayıtlar alanı
 *   "Tutarla göster" kipindeyse listede (`opts.shared`), "Yalnız not" kipinde (varsayılan) listede değil, sayıda (`hidden`);
 * - fatura: şubenin faturası listede (`invoiceInScope`); işletme geneli fatura hatırlatıcı gibi kipe göre; şubesi
 *   seçilmemiş fatura listede değil, "N faturanın şubesi seçilmemiş" sayısında (`unassigned`); öbür şubenin faturası hiç;
 * - faturasız borç (cari): firmanın; "Tutarla göster" kipinde "İşletme geneli" bölümünde (`shared`), "Yalnız not" kipinde
 *   yalnız sayıda (`hidden`); şubenin listesinde hiçbir kipte değil.
 *
 * "Tümü"de liste olduğu gibi (`shared` boş, `unassigned` ve `hidden` sıfır). Şube ayrımı 2 (2 Aralık 2026): "Yalnız not"
 * önceden yoktu, işletme geneli hatırlatıcı ve fatura her şubenin listesinde şubeninmiş gibi görünüyordu.
 */

import { ALL_BRANCHES, type BranchScope, isKume, kapsamIcerir } from "./branches";
import type { Dil } from "./dil";
import { gorunumCipEkMetin } from "./gorunum-cip-ek-metin";
import { invoiceInScope, isCompanyWide, isUnassigned } from "./invoice-branch";
import type { UpcomingItem } from "./reminders";

/** Faturanın şube sütunları (invoices.branch_id, company_wide) */
export interface InvoiceBranchRef {
  branchId: string | null;
  companyWide: boolean;
}

export interface UpcomingLists {
  items: UpcomingItem[];
  later: UpcomingItem[];
  covered: UpcomingItem[];
}

export interface ScopedUpcoming extends UpcomingLists {
  /** Firmanın faturasız borçları (cari), "Tutarla göster" kipinde "İşletme geneli" bölümünde; "Tümü"de ve "Yalnız not"ta boş */
  shared: UpcomingItem[];
  /** "Yalnız not" kipinde şubenin listesine girmeyen işletme geneli kalemlerin sayısı (hatırlatıcı, fatura, faturasız borç) */
  hidden: number;
  /** `hidden`in zamanı gelmiş olanı (durumu "sonra" olmayanlar: vadesi uzak kalemler hariç; zilin tek satırı bunu sayar) */
  hiddenDue: number;
  /** `hiddenDue`nun gecikmiş olanı (zil satırı kırmızı olur) */
  hiddenOverdue: number;
  /** Şubesi seçilmemiş ödenmemiş faturalar (listede ve takvimde olmayanlar); "Tümü"de sıfır */
  unassigned: { count: number; total: number };
}

const NONE: ScopedUpcoming["unassigned"] = { count: 0, total: 0 };

/** Şube kipinin işletme geneli kuralı: kalem kipine göre listede ya da notta */
export interface UpcomingScopeOpts {
  /** İşletme geneli kayıtlar görünür mü (`sharedShownFor`); verilmezse görünür (eski çağrılar) */
  shared?: boolean;
  /** Hatırlatıcının şubesi (kimlikten); verilmezse hatırlatıcı şubenin sayılır (yükleyici veritabanında süzmüştür) */
  reminderBranch?: (id: number) => string | null;
}

/**
 * Kalem şube kipinde nereye düşer: listede, işletme geneli bölümünde ("Tutarla göster"), notta ("Yalnız not": yalnız sayı),
 * şubesi seçilmemiş sayısında ya da hiç
 */
export function upcomingPlace(
  item: Pick<UpcomingItem, "source" | "sourceId">,
  scope: BranchScope,
  invoiceOf: (id: number) => InvoiceBranchRef | undefined,
  opts: UpcomingScopeOpts = {},
): "liste" | "isletme" | "not" | "secilmemis" | "yok" {
  // yönetici-kapsamı: isletme genel "Tümü"; kapsamlı yöneticinin kümesi aşağıda
  if (scope === ALL_BRANCHES) return "liste";
  if (isKume(scope)) {
    // Kümenin toplamı: şubesiz kalem (işletme geneli, faturasız borç, şubesi seçilmemiş fatura) yalnız ortak kümede listede;
    // kümenin dışındaki kalem sayıya ve nota da girmez
    if (item.source === "reminder" && !opts.reminderBranch) return "liste";
    return kapsamIcerir(scope, digestItemBranch(item, opts.reminderBranch ?? (() => null), invoiceOf)) ? "liste" : "yok";
  }
  const shared = opts.shared ?? true;
  switch (item.source) {
    case "reminder": {
      if (!opts.reminderBranch) return "liste";
      const branch = opts.reminderBranch(item.sourceId);
      if (branch === null) return shared ? "liste" : "not";
      return branch === scope ? "liste" : "yok";
    }
    case "cari":
      return shared ? "isletme" : "not";
    case "invoice": {
      const ref = invoiceOf(item.sourceId);
      // Okunamayan fatura (liste kurulduktan sonra silindi) şubesi seçilmemiş gibi: sessizce kaybolmaz
      if (!ref || isUnassigned(ref)) return "secilmemis";
      if (isCompanyWide(ref)) return shared ? "liste" : "not";
      return invoiceInScope(ref, scope) ? "liste" : "yok";
    }
  }
}

/** Listeyi alanın kapsamına süzer (yukarıdaki kural); "Tümü"de olduğu gibi */
export function scopeUpcoming(up: UpcomingLists, scope: BranchScope, invoiceOf: (id: number) => InvoiceBranchRef | undefined, opts: UpcomingScopeOpts = {}): ScopedUpcoming {
  // yönetici-kapsamı: isletme genel "Tümü" süzülmez; küme aşağıda kalem kalem süzülür (upcomingPlace)
  if (scope === ALL_BRANCHES) return { ...up, shared: [], hidden: 0, hiddenDue: 0, hiddenOverdue: 0, unassigned: NONE };
  const place = (i: UpcomingItem) => upcomingPlace(i, scope, invoiceOf, opts);
  const unassignedItems = [...up.items, ...up.later].filter((i) => place(i) === "secilmemis");
  const noted = [...up.items, ...up.later].filter((i) => place(i) === "not");
  return {
    items: up.items.filter((i) => place(i) === "liste"),
    later: up.later.filter((i) => place(i) === "liste"),
    // Hesaptaki parayla tamamen karşılananlar: yalnız şubenin listesine giren faturalar (cari firmanın)
    covered: up.covered.filter((i) => place(i) === "liste"),
    shared: [...up.items, ...up.later].filter((i) => place(i) === "isletme"),
    hidden: noted.length,
    hiddenDue: noted.filter((i) => i.status !== "later").length,
    hiddenOverdue: noted.filter((i) => i.status === "overdue").length,
    unassigned: { count: unassignedItems.length, total: Math.round(unassignedItems.reduce((a, i) => a + (i.amount ?? 0), 0) * 100) / 100 },
  };
}

/**
 * Sabah e-postasında kalemin şubesi (şubeye bağlı alıcı grubu yalnız kendi şubesinin kalemini alır; `digestItemInGroup`):
 * hatırlatıcının şubesi; faturanın şubesi (işletme geneli ve şubesi seçilmemiş fatura null); faturasız borç null (firmanın).
 * Şubesi boş kalem firmaya giden e-postada (alıcısı şubeye bağlı olmayan grup); şubenin grubuna girmez (şube ayrımı 3,
 * 2 Aralık 2026; önceden her şube grubuna giderdi)
 */
export function digestItemBranch(item: Pick<UpcomingItem, "source" | "sourceId">, reminderBranch: (id: number) => string | null, invoiceOf: (id: number) => InvoiceBranchRef | undefined): string | null {
  switch (item.source) {
    case "reminder":
      return reminderBranch(item.sourceId);
    case "invoice": {
      const ref = invoiceOf(item.sourceId);
      return ref && ref.branchId && !ref.companyWide ? ref.branchId : null;
    }
    case "cari":
      return null;
  }
}

/** "3 faturanın şubesi seçilmemiş" (Ödemeler'in şube kipi; Faturalar'da şubesi seçilince listeye girer) */
export function unassignedText(n: number, dil: Dil = "tr"): string {
  return gorunumCipEkMetin(dil).subesiSecilmemis(n);
}
