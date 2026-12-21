/**
 * Panele gider olarak girmeyen iadeler (docs/PARASUT.md §2a). Saf modül: eşitleme (sync.ts) listeyi yazar, Paraşüt
 * sayfası gösterir; tests/parasut-iade.test.ts.
 *
 * - **Satış iadesi:** kafenin (ya da sitenin, laffogato.net e-Arşiv / e-Fatura) sattığı malın iadesi. Paraşüt satış
 *   faturasına karşı kesilen iadeyi Giderler'e yazar, şirket müşterisinin iadesi gelen iade e-faturası olarak gelir.
 *   Gider ve indirilecek KDV sayılmaz; panel tutarı ciroya da yazmaz. Site satışında ciro ve satış KDV'si sitenin satış
 *   dökümünden gelir ve sitede iade edilen siparişi zaten düşer (panel ayrıca düşerse iki kez düşerdi): siparişin sitede
 *   iade edildiği elle kontrol edilir. Kafe (kasa) satışının iadesini panel ciroda kendiliğinden düşmez: muhasebeciyle
 *   kontrol edilir. Müşterinin adı saklanmaz (site panele yalnız ilk adı verir; KVKK).
 * - **Tedarikçiden gelen iade e-faturası** (EA-9.4; `sender: "supplier"`): göndereni Tedarikçiler'de bir kart ya da
 *   panelde faturası olan bir firma. Kayıt satış iadesiyle aynı (gider sayılmaz) ama elle incelensin diye ayrı uyarıdır:
 *   gönderenin adı ve vergi nosu saklanır. Listeden iki yolla düşer: mal gerçekten tedarikçiye geri verildiyse
 *   Faturalar'a eksi tutarla girilince (tedarikçiye iadeyle aynı kural), yapılacak bir şey yoksa yönetici "Kapat" ile
 *   (`dismissedAt`; girdide saklanır, sonraki eşitlemelerde de kalır). Reddedilen ve içeri alınmadan arşivlenen iade
 *   e-faturası hiç listelenmez (eşitleme `drop` ile çıkarır).
 * - **Tedarikçiye iade:** kafenin tedarikçiye iadesi (giden iade e-faturası). Paraşüt bunu satış faturası olarak tutar,
 *   panel satış faturalarını okumaz: tutar panele girmez. Paraşüt sayfası listeler; Faturalar'a aynı tedarikçiye eksi
 *   tutarlı fatura girilince (±31 gün, tutar ±1 ₺) listeden düşer.
 */

import { sameSupplier, type ReturnSender } from "./mapping";

export interface ReturnEntry {
  /** Gider faturası ya da e-fatura kimliği ("ei:<kimlik>") */
  id: string;
  date: string;
  /** KDV dahil, artı; döviz iadesinde kendi para biriminde (`currency`) */
  amount: number;
  /**
   * Döviz iadesi: Paraşüt'teki para birimi ("USD"); Türk lirasında yok (eski kayıtta da: tutar Türk lirası sayılır).
   * Tutar Türk lirasına çevrilmez (PARASUT-IADE 4)
   */
  currency?: string;
  /**
   * Döviz iadesinin Paraşüt'ün kendi kuruyla Türk lirası karşılığı (artı): yalnız gider faturası yolunda ve kur okunduysa
   * (`exchange_rate`). E-fatura listesi kur vermez: orada yok. Panel kendisi çevirmez
   */
  amountTry?: number;
  invoiceNo: string | null;
  /** Yalnız tedarikçiye iadede ve tedarikçiden gelen satış iadesinde: tedarikçinin adı ve vergi nosu */
  supplier?: string;
  taxNumber?: string | null;
  /**
   * Yalnız satış iadesinde: kim kesti (salesReturnSender). Eski kayıtta yok: satış carisi sayılır (o günkü davranış)
   */
  sender?: ReturnSender;
  /**
   * Göndereni hangi yol belirledi: gider faturası ("bill": kişi kartının türünü ve sitenin ürününü görür) e-fatura
   * listesinden ("einvoice") önce gelir, sonraki çalışmalarda da (preferBillSender). Eski kayıtta yok
   */
  senderBy?: "bill" | "einvoice";
  /**
   * Bağlı gelen e-faturanın kimliği: içeri alınmadan "ei:<kimlik>" ile yazılan girdi, içeri alınınca gider faturasının
   * kimliğiyle gelen girdiye katılır (aynı belge iki kez sayılmasın; mergeReturns). Eski kayıtta yok
   */
  eInvoiceId?: string;
  /**
   * Yalnız tedarikçiden gelen satış iadesinde: yönetici "Bu iade için bir şey yapılmayacak" dedi (ISO an ve adı;
   * dismissReturn). Paraşüt sayfasının uyarısında görünmez; eşitleme alanı korur (mergeReturns)
   */
  dismissedAt?: string;
  dismissedBy?: string;
  /** İlk görüldüğü an (ISO) */
  seenAt: string;
}

export interface ReturnLog {
  sales: ReturnEntry[];
  supplier: ReturnEntry[];
}

/** integration_state anahtarı (hesap başına: parasutKey; src/server/parasut/keys.ts) */
export { RETURNS_KEY } from "./keys";
/** Bundan eski iade listeden düşer */
export const RETURN_KEEP_DAYS = 120;
/** Türüne göre en çok bu kadar iade saklanır */
export const RETURN_KEEP = 60;

const isEntry = (e: unknown): e is ReturnEntry => {
  const x = e as Partial<ReturnEntry> | null;
  return Boolean(x) && typeof x!.id === "string" && typeof x!.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x!.date) && typeof x!.amount === "number" && Number.isFinite(x!.amount);
};

/** Saklanan liste; bozuk kayıt atlanır */
export function parseReturnLog(v: unknown): ReturnLog {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof ReturnLog, unknown>>;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter(isEntry) : []);
  return { sales: list(o.sales), supplier: list(o.supplier) };
}

/**
 * Satış iadesinin kaydı. Müşterinin adı yazılmaz (KVKK); yalnız tedarikçiden gelende gönderenin adı ve vergi nosu
 * (Faturalar'a eksi tutarla girilince listeden düşsün: supplierReturnEntered)
 */
export function salesReturnEntry(
  base: Pick<ReturnEntry, "id" | "date" | "amount" | "invoiceNo"> & Partial<Pick<ReturnEntry, "senderBy" | "eInvoiceId" | "currency" | "amountTry">>,
  sender: ReturnSender,
  who?: { supplier: string; taxNumber: string | null },
): Omit<ReturnEntry, "seenAt"> {
  const e: Omit<ReturnEntry, "seenAt"> = { id: base.id, date: base.date, amount: base.amount, invoiceNo: base.invoiceNo, sender };
  if (base.currency) e.currency = base.currency;
  if (base.currency && base.amountTry !== undefined) e.amountTry = base.amountTry;
  if (base.senderBy) e.senderBy = base.senderBy;
  if (base.eInvoiceId) e.eInvoiceId = base.eInvoiceId;
  if (sender === "supplier" && who) {
    e.supplier = who.supplier;
    e.taxNumber = who.taxNumber;
  }
  return e;
}

/**
 * Aynı satış iadesi iki yoldan görülür (içeri alınmış gelen iade e-faturası: gider faturası ve e-fatura listesi), aynı
 * çalışmada ya da farklı çalışmalarda (yarım kalan tur, farklı pencereler). Gider faturası yolu daha çok bilgi taşır
 * (kişi kartının türü, sitenin ürünü): onun göndereni kalır, e-fatura yolu onu ezmez. Öbür alanlar yeni görülenden
 */
export function preferBillSender(prev: Omit<ReturnEntry, "seenAt"> | undefined, next: Omit<ReturnEntry, "seenAt">): Omit<ReturnEntry, "seenAt"> {
  const eInvoiceId = next.eInvoiceId ?? prev?.eInvoiceId;
  // Döviz iadesinin Paraşüt kuruyla Türk lirası karşılığı yalnız gider faturası yolundan gelir: e-fatura yolu (kur yok)
  // onu silmez, aynı para birimi ve tutarda kalır
  const amountTry = next.amountTry ?? (next.currency && prev?.currency === next.currency && prev.amount === next.amount ? prev.amountTry : undefined);
  const withId = (x: Omit<ReturnEntry, "seenAt">) => {
    const e = eInvoiceId && x.eInvoiceId !== eInvoiceId ? { ...x, eInvoiceId } : x;
    return amountTry !== undefined && e.amountTry === undefined ? { ...e, amountTry } : e;
  };
  if (!prev?.sender || prev.senderBy !== "bill" || next.senderBy === "bill") return withId(next);
  const who = prev.supplier ? { supplier: prev.supplier, taxNumber: prev.taxNumber ?? null } : undefined;
  return withId(salesReturnEntry({ ...next, senderBy: "bill" }, prev.sender, who));
}

/** Satış iadesi tedarikçiden mi geldi (EA-9.4); eski kayıtta gönderen yok: satış carisi */
export const fromSupplier = (e: Pick<ReturnEntry, "sender">) => e.sender === "supplier";

/** Belge numarası karşılaştırma biçimi: ayraçsız, büyük harf */
const docNo = (s: string | null) => (s ? s.replace(/[^A-Za-z0-9]/g, "").toUpperCase() : "");

/**
 * Aynı iadenin kimlikleri (mergeReturns): bağlı e-fatura ("ei:<kimlik>"; eski sürümün "ei:" girdisinde kimliğin
 * kendisi) ve tam e-fatura numarası + tarih + tutar. Paraşüt'te silinip yeniden içeri alınan gider faturası yeni bir
 * kimlikle gelir; e-faturası ya da numarası aynıdır. GİB portalının numarası (GIB…) mükellefler arasında çakışır:
 * kimlik sayılmaz. Gönderen kimlikte yok: satış carisinin adı ve vergi nosu saklanmaz
 */
export function returnKeys(e: Pick<ReturnEntry, "id" | "eInvoiceId" | "invoiceNo" | "date" | "amount">): string[] {
  const keys: string[] = [];
  const ei = e.eInvoiceId ? `ei:${e.eInvoiceId}` : e.id.startsWith("ei:") ? e.id : null;
  if (ei) keys.push(ei);
  const no = docNo(e.invoiceNo);
  if (/^[A-Z0-9]{3}\d{13}$/.test(no) && !no.startsWith("GIB")) keys.push(`no:${no}|${e.date}|${Math.round(e.amount * 100)}`);
  return keys;
}

/**
 * Bu çalışmada görülen iadeler saklanan listeye katılır: ilk görülme anı korunur, `cutoff`tan (YYYY-MM-DD) eskiler ve
 * fazlası düşer, en yeni önce. `fresh`: ilk kez görülenlerin sayısı (eşitleme özeti yalnız yenileri söyler).
 * - Aynı belge başka kimlikle gelirse (returnKeys: içeri alınınca gider faturasının kimliği, Paraşüt'te yeniden içeri
 *   alınınca yeni gider faturası kimliği) yeni girdi eskisinin yerini alır: ilk görülme anını ve "Kapat"ı alır, yeni
 *   sayılmaz, sayfa iki satır ve iki kat tutar göstermez. Aynı çalışmada gider faturasının kimliğiyle yazılmış belgenin
 *   "ei:" girdisi ona katılır.
 * - Satış iadesinde gider faturası yolunun göndereni kalır (preferBillSender).
 * - `drop`: bu çalışmada reddedildiği ya da içeri alınmadan arşivlendiği görülen iade e-faturaları ("ei:<kimlik>"):
 *   saklanandan da çıkar.
 */
export function mergeReturns(
  stored: ReturnLog,
  seen: Record<keyof ReturnLog, Iterable<Omit<ReturnEntry, "seenAt">>>,
  opts: { now: string; cutoff: string; drop?: Iterable<string> },
): { log: ReturnLog; fresh: Record<keyof ReturnLog, number>; freshFromSupplier: number } {
  const fresh = { sales: 0, supplier: 0 };
  let freshFromSupplier = 0;
  const drop = new Set(opts.drop ?? []);
  const log: ReturnLog = { sales: [], supplier: [] };
  for (const kind of ["sales", "supplier"] as const) {
    const out = new Map<string, ReturnEntry>();
    for (const e of stored[kind]) if (!drop.has(e.id)) out.set(e.id, e);
    // Saklanandan gelen (yeni sayılmaz) ve bu çalışmada yazılan girdilerin kimlikleri
    const known = new Set(out.keys());
    const thisRun = new Set<string>();
    for (const e of seen[kind]) {
      if (drop.has(e.id)) continue;
      const keys = returnKeys(e);
      const twins = [...out.values()].filter((x) => x.id !== e.id && returnKeys(x).some((k) => keys.includes(k)));
      // Aynı çalışmada aynı belge gider faturasının kimliğiyle yazıldıysa e-fatura yolunun "ei:" girdisi ona katılır
      if (e.id.startsWith("ei:") && twins.some((t) => thisRun.has(t.id) && !t.id.startsWith("ei:"))) continue;
      const old = out.get(e.id);
      const prior = [...(old ? [old] : []), ...twins];
      for (const t of twins) {
        out.delete(t.id);
        thisRun.delete(t.id);
      }
      const prev = prior.find((p) => p.senderBy === "bill") ?? prior[0];
      const merged = kind === "sales" ? preferBillSender(prev, e) : e;
      const dismissed = prior.find((p) => p.dismissedAt);
      const seenAt = prior.map((p) => p.seenAt).sort()[0] ?? opts.now;
      const entry: ReturnEntry = { ...merged, seenAt };
      if (dismissed && !entry.dismissedAt) Object.assign(entry, { dismissedAt: dismissed.dismissedAt, dismissedBy: dismissed.dismissedBy });
      if (prior.some((p) => known.has(p.id))) known.add(e.id);
      out.set(e.id, entry);
      thisRun.add(e.id);
    }
    for (const id of thisRun) {
      if (known.has(id)) continue;
      fresh[kind]++;
      if (kind === "sales" && fromSupplier(out.get(id)!)) freshFromSupplier++;
    }
    log[kind] = [...out.values()]
      .filter((e) => e.date >= opts.cutoff)
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
      .slice(0, RETURN_KEEP);
  }
  return { log, fresh, freshFromSupplier };
}

/**
 * Tedarikçiden gelen iade e-faturası için "Bu iade için bir şey yapılmayacak" (Kapat) ya da geri alma (`by: null`).
 * Yalnız tedarikçiden gelen satış iadesi; girdi yoksa (eşitleme listeyi yenilemiş, süresi dolmuş) null
 */
export function dismissReturn(log: ReturnLog, id: string, by: { name: string; at: string } | null): { log: ReturnLog; entry: ReturnEntry } | null {
  const cur = log.sales.find((e) => e.id === id && fromSupplier(e));
  if (!cur) return null;
  const entry: ReturnEntry = { ...cur };
  delete entry.dismissedAt;
  delete entry.dismissedBy;
  if (by) Object.assign(entry, { dismissedAt: by.at, dismissedBy: by.name });
  return { log: { ...log, sales: log.sales.map((e) => (e === cur ? entry : e)) }, entry };
}

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/**
 * İadenin Türk lirası tutarı (Faturalar'daki eksi faturayla karşılaştırmak için): Türk lirası iadede tutarın kendisi,
 * döviz iadesinde yalnız Paraşüt'ün kuruyla gelen karşılık; yoksa null (panel çevirmez, tutarla eşleşmez)
 */
export const returnAmountTry = (r: Pick<ReturnEntry, "amount" | "currency" | "amountTry">): number | null => (r.currency ? (r.amountTry ?? null) : r.amount);

/**
 * Tedarikçiye iade panele elle girilmiş mi: aynı tedarikçinin (ad ya da vergi no) eksi tutarlı faturası, ±31 gün,
 * tutar ±1 ₺. Girilmişse Paraşüt sayfası onu artık göstermez. Döviz iadesi Türk lirası karşılığı yoksa eşleşmez
 * (returnAmountTry).
 */
export function supplierReturnEntered(
  r: Pick<ReturnEntry, "date" | "amount" | "supplier" | "taxNumber" | "currency" | "amountTry">,
  invoices: readonly { date: string; supplier: string; payable: number; supplierTaxNumber: string | null }[],
): boolean {
  const amount = returnAmountTry(r);
  if (amount === null) return false;
  return invoices.some(
    (i) =>
      i.payable < 0 &&
      Math.abs(Math.abs(i.payable) - amount) <= 1 &&
      dayDiff(i.date, r.date) <= 31 &&
      ((r.taxNumber && i.supplierTaxNumber === r.taxNumber) || (r.supplier ? sameSupplier(i.supplier, r.supplier) : false)),
  );
}

/**
 * İadelerin toplamı para birimine göre (Paraşüt sayfasının satış iadesi bilgisi): Türk lirası (para birimi yok) ve her
 * döviz ayrı, koda göre sıralı. Döviz Türk lirasına çevrilmez, Türk lirası toplamına girmez (PARASUT-IADE 4)
 */
export function returnTotals(entries: Iterable<Pick<ReturnEntry, "amount" | "currency">>): { total: number; foreign: { currency: string; total: number }[] } {
  let total = 0;
  const foreign = new Map<string, number>();
  for (const e of entries) {
    if (e.currency) foreign.set(e.currency, (foreign.get(e.currency) ?? 0) + e.amount);
    else total += e.amount;
  }
  return {
    total,
    foreign: [...foreign].sort(([a], [b]) => a.localeCompare(b)).map(([currency, t]) => ({ currency, total: Math.round(t * 100) / 100 })),
  };
}
