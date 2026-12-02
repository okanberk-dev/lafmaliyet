/**
 * Panele gider olarak girmeyen iadeler (docs/PARASUT.md §2a). Saf modül: eşitleme (sync.ts) listeyi yazar, Paraşüt
 * sayfası gösterir; tests/parasut-iade.test.ts.
 *
 * - **Satış iadesi:** kafenin (ya da sitenin, laffogato.net e-Arşiv / e-Fatura) sattığı malın iadesi. Paraşüt satış
 *   faturasına karşı kesilen iadeyi Giderler'e yazar, şirket müşterisinin iadesi gelen iade e-faturası olarak gelir.
 *   Gider ve indirilecek KDV sayılmaz. Ciro ve satış KDV'si sitenin satış dökümünden gelir ve sitede iade edilen siparişi
 *   zaten düşer: panel tutarı ayrıca düşmez (iki kez düşerdi), siparişin sitede iade edildiği elle kontrol edilir.
 *   Müşterinin adı saklanmaz (site panele yalnız ilk adı verir; KVKK).
 * - **Tedarikçiden gelen iade e-faturası** (EA-9.4; `sender: "supplier"`): göndereni Tedarikçiler'de bir kart ya da
 *   panelde faturası olan bir firma. Kayıt satış iadesiyle aynı (gider sayılmaz) ama elle incelensin diye ayrı uyarıdır:
 *   gönderenin adı ve vergi nosu saklanır, Faturalar'a eksi tutarla girilince (tedarikçiye iadeyle aynı kural) listeden
 *   düşer.
 * - **Tedarikçiye iade:** kafenin tedarikçiye iadesi (giden iade e-faturası). Paraşüt bunu satış faturası olarak tutar,
 *   panel satış faturalarını okumaz: tutar panele girmez. Paraşüt sayfası listeler; Faturalar'a aynı tedarikçiye eksi
 *   tutarlı fatura girilince (±31 gün, tutar ±1 ₺) listeden düşer.
 */

import { sameSupplier, type ReturnSender } from "./mapping";

export interface ReturnEntry {
  /** Gider faturası ya da e-fatura kimliği ("ei:<kimlik>") */
  id: string;
  date: string;
  /** KDV dahil, artı */
  amount: number;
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
  base: Pick<ReturnEntry, "id" | "date" | "amount" | "invoiceNo"> & Partial<Pick<ReturnEntry, "senderBy" | "eInvoiceId">>,
  sender: ReturnSender,
  who?: { supplier: string; taxNumber: string | null },
): Omit<ReturnEntry, "seenAt"> {
  const e: Omit<ReturnEntry, "seenAt"> = { id: base.id, date: base.date, amount: base.amount, invoiceNo: base.invoiceNo, sender };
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
  const withId = (e: Omit<ReturnEntry, "seenAt">) => (eInvoiceId && e.eInvoiceId !== eInvoiceId ? { ...e, eInvoiceId } : e);
  if (!prev?.sender || prev.senderBy !== "bill" || next.senderBy === "bill") return withId(next);
  const who = prev.supplier ? { supplier: prev.supplier, taxNumber: prev.taxNumber ?? null } : undefined;
  return withId(salesReturnEntry({ ...next, senderBy: "bill" }, prev.sender, who));
}

/** Satış iadesi tedarikçiden mi geldi (EA-9.4); eski kayıtta gönderen yok: satış carisi */
export const fromSupplier = (e: Pick<ReturnEntry, "sender">) => e.sender === "supplier";

/**
 * Bu çalışmada görülen iadeler saklanan listeye katılır: ilk görülme anı korunur, `cutoff`tan (YYYY-MM-DD) eskiler ve
 * fazlası düşer, en yeni önce. `fresh`: ilk kez görülenlerin sayısı (eşitleme özeti yalnız yenileri söyler).
 * Satış iadesinde gider faturası yolunun göndereni kalır (preferBillSender). İçeri alınınca gider faturasının
 * kimliğiyle gelen girdi aynı e-faturanın "ei:<kimlik>" girdisinin yerini alır: ilk görülme anını alır, yeni sayılmaz
 */
export function mergeReturns(
  stored: ReturnLog,
  seen: Record<keyof ReturnLog, Iterable<Omit<ReturnEntry, "seenAt">>>,
  opts: { now: string; cutoff: string },
): { log: ReturnLog; fresh: Record<keyof ReturnLog, number>; freshFromSupplier: number } {
  const fresh = { sales: 0, supplier: 0 };
  let freshFromSupplier = 0;
  const log: ReturnLog = { sales: [], supplier: [] };
  const eiKey = (e: Pick<ReturnEntry, "id" | "eInvoiceId">) => (e.eInvoiceId && e.id !== `ei:${e.eInvoiceId}` ? `ei:${e.eInvoiceId}` : null);
  for (const kind of ["sales", "supplier"] as const) {
    const byId = new Map(stored[kind].map((e) => [e.id, e]));
    const seenList = [...seen[kind]];
    // Gider faturasının kimliğiyle gelen girdi aynı e-faturanın "ei:" girdisinin yerini alır (saklanan ya da bu çalışmada)
    const superseded = new Map<string, ReturnEntry | Omit<ReturnEntry, "seenAt">>();
    for (const e of [...stored[kind], ...seenList]) {
      const k = eiKey(e);
      const twin = k ? (byId.get(k) ?? seenList.find((x) => x.id === k)) : undefined;
      if (k && twin) superseded.set(k, twin);
    }
    for (const k of superseded.keys()) byId.delete(k);
    for (const e of seenList) {
      if (superseded.has(e.id)) continue;
      const old = byId.get(e.id);
      const twinKey = eiKey(e);
      const twin = twinKey ? superseded.get(twinKey) : undefined;
      const storedTwin = twin ? stored[kind].find((x) => x.id === twinKey) : undefined;
      const isNew = !old && !storedTwin;
      if (isNew) fresh[kind]++;
      const merged = kind === "sales" ? preferBillSender(old ?? twin, e) : e;
      if (isNew && kind === "sales" && fromSupplier(merged)) freshFromSupplier++;
      byId.set(e.id, { ...merged, seenAt: old?.seenAt ?? storedTwin?.seenAt ?? opts.now });
    }
    log[kind] = [...byId.values()]
      .filter((e) => e.date >= opts.cutoff)
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
      .slice(0, RETURN_KEEP);
  }
  return { log, fresh, freshFromSupplier };
}

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/**
 * Tedarikçiye iade panele elle girilmiş mi: aynı tedarikçinin (ad ya da vergi no) eksi tutarlı faturası, ±31 gün,
 * tutar ±1 ₺. Girilmişse Paraşüt sayfası onu artık göstermez.
 */
export function supplierReturnEntered(
  r: Pick<ReturnEntry, "date" | "amount" | "supplier" | "taxNumber">,
  invoices: readonly { date: string; supplier: string; payable: number; supplierTaxNumber: string | null }[],
): boolean {
  return invoices.some(
    (i) =>
      i.payable < 0 &&
      Math.abs(Math.abs(i.payable) - r.amount) <= 1 &&
      dayDiff(i.date, r.date) <= 31 &&
      ((r.taxNumber && i.supplierTaxNumber === r.taxNumber) || (r.supplier ? sameSupplier(i.supplier, r.supplier) : false)),
  );
}
