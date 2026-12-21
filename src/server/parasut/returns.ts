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
 *   tutarlı fatura girilince (±31 gün, tutar ±1 ₺; her eksi fatura tek iadeyi kapatır: enteredReturns) listeden düşer.
 */

import { sumKurus } from "@/lib/money";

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
 * (Faturalar'a eksi tutarla girilince listeden düşsün: enteredReturns)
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
 * - `relabeled`: daha önce görülmüş satış iadesinin göndereni bu çalışmada değişti (PARASUT-IADE 5): satış carisinden
 *   tedarikçiye (`toSupplier`; Paraşüt sayfasının "Tedarikçiden … iade e-faturası" uyarısına girdi) ya da tersine
 *   (`toCustomer`; uyarıdan çıktı). Örnek: gönderenin kartı Tedarikçiler'de sonradan açıldı, ya da iade içeri alınınca
 *   gider faturası yolu kişi kartının türünü gördü. Yeni sayılmaz; eşitleme özeti ayrıca söyler. "Kapat" denmiş girdi
 *   uyarıda görünmediği için sayılmaz.
 */
export function mergeReturns(
  stored: ReturnLog,
  seen: Record<keyof ReturnLog, Iterable<Omit<ReturnEntry, "seenAt">>>,
  opts: { now: string; cutoff: string; drop?: Iterable<string> },
): { log: ReturnLog; fresh: Record<keyof ReturnLog, number>; freshFromSupplier: number; relabeled: { toSupplier: number; toCustomer: number } } {
  const fresh = { sales: 0, supplier: 0 };
  let freshFromSupplier = 0;
  const relabeled = { toSupplier: 0, toCustomer: 0 };
  const drop = new Set(opts.drop ?? []);
  const log: ReturnLog = { sales: [], supplier: [] };
  for (const kind of ["sales", "supplier"] as const) {
    const out = new Map<string, ReturnEntry>();
    for (const e of stored[kind]) if (!drop.has(e.id)) out.set(e.id, e);
    // Saklanandan gelen (yeni sayılmaz) ve bu çalışmada yazılan girdilerin kimlikleri
    const known = new Set(out.keys());
    // Bilinen girdinin saklanan göndereni (tedarikçiden mi): bu çalışmada aynı belgenin yeni kimliğine de taşınır
    const wasSupplier = new Map([...out.values()].map((e) => [e.id, fromSupplier(e)] as const));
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
      if (!wasSupplier.has(e.id)) {
        const before = prior.find((p) => wasSupplier.has(p.id));
        if (before) wasSupplier.set(e.id, wasSupplier.get(before.id)!);
      }
      out.set(e.id, entry);
      thisRun.add(e.id);
    }
    for (const id of thisRun) {
      const e = out.get(id)!;
      if (known.has(id)) {
        const was = wasSupplier.get(id);
        if (kind === "sales" && was !== undefined && was !== fromSupplier(e) && !e.dismissedAt) relabeled[was ? "toCustomer" : "toSupplier"]++;
        continue;
      }
      fresh[kind]++;
      if (kind === "sales" && fromSupplier(e)) freshFromSupplier++;
    }
    log[kind] = [...out.values()]
      .filter((e) => e.date >= opts.cutoff)
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
      .slice(0, RETURN_KEEP);
  }
  return { log, fresh, freshFromSupplier, relabeled };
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

/** Faturalar'daki kayıt (eksi tutarlıysa tedarikçiye iadenin elle girilmiş karşılığı olabilir) */
export interface EnteredInvoice {
  date: string;
  supplier: string;
  payable: number;
  supplierTaxNumber: string | null;
}

/**
 * Bu eksi tutarlı fatura bu iadenin panele elle girilmiş karşılığı olabilir mi: aynı tedarikçi (vergi no ya da ad),
 * ±31 gün, tutar ±1 ₺. Döviz iadesi Türk lirası karşılığı yoksa eşleşmez (returnAmountTry)
 */
export function returnMatchesInvoice(r: Pick<ReturnEntry, "date" | "amount" | "supplier" | "taxNumber" | "currency" | "amountTry">, i: EnteredInvoice): boolean {
  const amount = returnAmountTry(r);
  if (amount === null) return false;
  return (
    i.payable < 0 &&
    Math.abs(Math.abs(i.payable) - amount) <= 1 &&
    dayDiff(i.date, r.date) <= 31 &&
    Boolean((r.taxNumber && i.supplierTaxNumber === r.taxNumber) || (r.supplier ? sameSupplier(i.supplier, r.supplier) : false))
  );
}

/**
 * Faturalar'a eksi tutarla girilmiş iadeler (Paraşüt sayfası bunları artık göstermez): tedarikçiye iade ve tedarikçiden
 * gelen iade e-faturası. Her eksi fatura tek bir iadeyi kapatır (PARASUT-IADE 3; eskiden tek eksi fatura kurala uyan
 * bütün iadeleri kapatıyordu): liste topluca eşlenir, en çok iade kapanacak biçimde, her iade önce tutarı ve tarihi en
 * yakın faturayı alır. Dönen küme eşleşen girdilerin kendisi (iki listenin kimlikleri çakışsa da karışmaz)
 */
export function enteredReturns<R extends Pick<ReturnEntry, "date" | "amount" | "supplier" | "taxNumber" | "currency" | "amountTry">>(
  returns: readonly R[],
  invoices: readonly EnteredInvoice[],
): Set<R> {
  // Her iadenin aday faturaları: tutar farkı, sonra gün farkı küçük olan önce (eşitlikte faturanın sırası)
  const cands = returns.map((r) => {
    const amount = returnAmountTry(r) ?? 0;
    return invoices
      .flatMap((inv, i) => (returnMatchesInvoice(r, inv) ? [{ i, gap: Math.abs(Math.abs(inv.payable) - amount), days: dayDiff(inv.date, r.date) }] : []))
      .sort((a, b) => a.gap - b.gap || a.days - b.days || a.i - b.i);
  });
  // En yakın adayı en yakın olan iade önce yerleşir; yer açmak için öbürü bir sonraki adayına kayar (artan yol): en çok iade
  // kapanır, hiçbir fatura iki kez sayılmaz
  const order = returns
    .map((_, ri) => ri)
    .filter((ri) => cands[ri].length > 0)
    .sort((a, b) => cands[a][0].gap - cands[b][0].gap || cands[a][0].days - cands[b][0].days || returns[a].date.localeCompare(returns[b].date) || a - b);
  const owner = new Map<number, number>();
  const place = (ri: number, seen: Set<number>): boolean => {
    for (const { i } of cands[ri]) {
      if (seen.has(i)) continue;
      seen.add(i);
      const cur = owner.get(i);
      if (cur === undefined || place(cur, seen)) {
        owner.set(i, ri);
        return true;
      }
    }
    return false;
  };
  for (const ri of order) place(ri, new Set());
  return new Set([...owner.values()].map((ri) => returns[ri]));
}

/**
 * İadelerin toplamı para birimine göre (Paraşüt sayfasının satış iadesi bilgisi): Türk lirası (para birimi yok) ve her
 * döviz ayrı, koda göre sıralı. Döviz Türk lirasına çevrilmez, Türk lirası toplamına girmez (PARASUT-IADE 4)
 */
export function returnTotals(entries: Iterable<Pick<ReturnEntry, "amount" | "currency">>): { total: number; foreign: { currency: string; total: number }[] } {
  let total = 0;
  const foreign = new Map<string, number[]>();
  for (const e of entries) {
    if (e.currency) foreign.set(e.currency, [...(foreign.get(e.currency) ?? []), e.amount]);
    else total += e.amount;
  }
  return {
    total,
    // Para yuvarlaması tek yerde (src/lib/money.ts): her döviz kendi içinde kuruşta toplanır, çevrilmez
    foreign: [...foreign].sort(([a], [b]) => a.localeCompare(b)).map(([currency, list]) => ({ currency, total: sumKurus(list) })),
  };
}
