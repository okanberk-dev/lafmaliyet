/**
 * Defterin girişleri (tasarım docs/planlar/surekli-stok.md §8, ST1-3): faturanın malzemeye eşlenmiş kalemi o şubenin
 * stoğuna FIFO partisi olarak girer; iade faturası çıkış olur; girmeyen ama stokla ilgili her şey "Bekleyenler"de
 * nedeniyle durur. Saf: kaynak satırlar okuyucudan gelir (src/server/data/stok-defteri-giris.ts), hareketler her
 * okunuşta baştan türetilir (K2); mühür ST1-6.
 *
 * Satırlar stok değerlemesinin partileriyle AYNI süzgeçten ve AYNI sorgudan gelir (queryLotRows,
 * src/server/data/purchase-lots-query.ts); burada onlara `buildLots` (src/lib/calc/fifo.ts) ile aynı kural uygulanır:
 * fatura + malzeme başına birleşir (aynı faturadaki bedava satır birim maliyeti düşürür), miktarı eksi kalan fatura iadedir,
 * miktarı sıfır kalan ya da tutarı eksi satır girmez. Fark yalnız iadenin nereden düşeceğidir: defterin FIFO yürüyüşü
 * (fifo.ts) iadeyi tarihinde ya da öncesinde girmiş en yeni katmandan düşer, açılış katmanları dahil.
 */
import type { LotSourceRow } from "@/lib/calc/fifo";
import { dayMonthTR } from "@/lib/reminders";

import type { LedgerMoveInput } from "./turler";

const EPS = 1e-9;

/** Faturadan gelen hareketin kaynağı ("fatura:12") */
export function invoiceRef(invoiceId: number): string {
  return `fatura:${invoiceId}`;
}

/** Kaynağın fatura kimliği ("fatura:12" → 12); fatura kaynağı değilse null */
export function invoiceIdOfRef(ref: string | null | undefined): number | null {
  const m = /^fatura:(\d+)$/.exec(ref ?? "");
  return m ? Number(m[1]) : null;
}

export interface InvoiceMoves {
  /** Malzeme başına giriş (+) ve iade (−) hareketleri; tarih, sonra fatura kimliği sırasıyla */
  moves: Map<number, LedgerMoveInput[]>;
  /** Deftere giren fatura sayısı */
  invoices: number;
  /** Giriş hareketi sayısı (fatura + malzeme) ve iade hareketi sayısı */
  entries: number;
  refunds: number;
  /** Girmeyen satır (tutarı eksi, miktar ya da tutar sayı değil): sessizce atılmaz, ekran sayar */
  dropped: number;
}

/**
 * Faturaların kalemlerinden defter hareketleri. `rows` stok partilerinin ham satırlarıdır (fatura + malzeme başına,
 * miktar bağlantı çarpanıyla malzemenin kendi biriminde, KDV hariç net tutar). Giriş: birim maliyet = net tutar ÷ miktar
 * (`fatura` hareketi, tarihi fatura tarihi); iade: miktarı eksi kalan fatura (`iade` hareketi; değeri FIFO yürüyüşünde
 * katmanlardan çıkar).
 */
export function invoiceMoves(rows: readonly LotSourceRow[]): InvoiceMoves {
  const merged = new Map<string, { ingredientId: number; invoiceId: number; date: string; qty: number; cost: number }>();
  let dropped = 0;
  for (const r of rows) {
    if (!Number.isFinite(r.quantity) || !Number.isFinite(r.factor) || !Number.isFinite(r.netTotal)) {
      dropped++;
      continue;
    }
    const key = `${r.invoiceId}:${r.ingredientId}`;
    const cur = merged.get(key) ?? { ingredientId: r.ingredientId, invoiceId: r.invoiceId, date: r.date, qty: 0, cost: 0 };
    cur.qty += r.quantity * r.factor;
    cur.cost += r.netTotal;
    merged.set(key, cur);
  }
  const moves = new Map<number, LedgerMoveInput[]>();
  const invoices = new Set<number>();
  let entries = 0;
  let refunds = 0;
  const sorted = [...merged.values()].sort((a, b) => (a.date === b.date ? a.invoiceId - b.invoiceId || a.ingredientId - b.ingredientId : a.date < b.date ? -1 : 1));
  for (const l of sorted) {
    let move: LedgerMoveInput;
    if (l.qty > EPS && l.cost >= -EPS) {
      move = { date: l.date, kind: "fatura", qty: l.qty, unitCost: Math.max(0, l.cost) / l.qty, ref: invoiceRef(l.invoiceId) };
      entries++;
    } else if (l.qty < -EPS) {
      move = { date: l.date, kind: "iade", qty: l.qty, ref: invoiceRef(l.invoiceId) };
      refunds++;
    } else {
      // Miktarı sıfır kalan satır (aynı faturada alış ve iade) girmez ve dropped sayılmaz; tutarı eksi satır sayılır
      if (Math.abs(l.qty) > EPS) dropped++;
      continue;
    }
    invoices.add(l.invoiceId);
    const list = moves.get(l.ingredientId);
    if (list) list.push(move);
    else moves.set(l.ingredientId, [move]);
  }
  return { moves, invoices: invoices.size, entries, refunds, dropped };
}

/** İki hareket kümesini malzeme başına birleştirir (yürüyüş tarihe göre sıralar; aynı gün girişler önce, verilen sıra korunur) */
export function mergeMoves(...parts: readonly ReadonlyMap<number, readonly LedgerMoveInput[]>[]): Map<number, LedgerMoveInput[]> {
  const out = new Map<number, LedgerMoveInput[]>();
  for (const part of parts)
    for (const [id, list] of part) {
      const cur = out.get(id);
      if (cur) cur.push(...list);
      else out.set(id, [...list]);
    }
  return out;
}

// ---------------------------------------------------------------- Elle girilmiş giriş ile fatura kalemi: çift sayım (§8.4)

/** Bir faturaya bağlanmış elle giriş (mal girişi; ST1-4'te `stock_entries.invoice_id`) */
export interface InvoiceLinkedEntry {
  id: number;
  invoiceId: number;
}

/**
 * Çift sayım koruması (§8.4): bir faturanın kalemleri deftere girdiyse (Paraşüt'ten geldi) o faturaya bağlı elle girişler
 * yok sayılır ("faturanın kalemleri geldi"); kalemler esastır. Bağlı olmayan elle giriş ile aynı malın faturası ayrı ayrı
 * girerse çift sayılır: bunu Mal girişi formunun uyarısı önler (ST1-4). ST1-3'te elle giriş tablosu yok; kural saf işlev
 * olarak burada hazırdır ve testlidir, okuyucu ST1-4'te besler.
 */
export function supersedeManual<T extends InvoiceLinkedEntry>(manual: readonly T[], lineInvoiceIds: ReadonlySet<number>): { kept: T[]; superseded: T[] } {
  const kept: T[] = [];
  const superseded: T[] = [];
  for (const e of manual) (lineInvoiceIds.has(e.invoiceId) ? superseded : kept).push(e);
  return { kept, superseded };
}

// ---------------------------------------------------------------- Bekleyen girişler (§8.2, §8.3)

/**
 * Deftere giremeyen ama stokla ilgili kalem ve fatura türleri (tasarım §8.2; geç fatura §8.3 bilgi satırıdır):
 * `eslesmedi` kalem hammaddeye bağlı değil; `sube-yok` kalemi bağlı faturanın şubesi seçilmemiş ya da "İşletme geneli";
 * `carpan` bağlantının çarpanı onay bekliyor ya da fiyatı reddedildi; `okunmadi` e-faturanın kalemleri henüz okunmadı;
 * `elle` elle girilmiş mal alışı faturasının kalemi yok; `birim` miktar malzemenin birimine çevrilemiyor (çarpan geçersiz
 * ya da malzemenin birimi sayımdan sonra başka aileye çevrildi); `gec` başlangıçtan önceki tarihli fatura başlangıçtan
 * sonra geldi (bilgi: mal o sayımda zaten sayıldı); `kabul` şubenin "Faturayla stok girişi" ayarı o günde kapalıydı: fatura
 * "Stoğa ekle bekliyor" (yönetici kabul edince girer; src/lib/stok-defteri/kabul.ts)
 */
export const PENDING_ENTRY_KINDS = ["kabul", "eslesmedi", "sube-yok", "carpan", "okunmadi", "elle", "birim", "gec"] as const;
export type PendingEntryKind = (typeof PENDING_ENTRY_KINDS)[number];

/** Türün ekrandaki adı */
export const PENDING_ENTRY_LABEL: Record<PendingEntryKind, string> = {
  kabul: "Stoğa ekle bekliyor",
  eslesmedi: "Hammaddeye bağlı değil",
  "sube-yok": "Faturanın şubesi seçilmedi",
  carpan: "Çarpan onayı bekliyor",
  okunmadi: "Kalemler okunmadı",
  elle: "Elle girilmiş fatura",
  birim: "Birimi çevrilemedi",
  gec: "Geç gelen fatura",
};

/**
 * Türün çözüm bağlantısı: var olan ekran (eşleme Paraşüt'te, fatura şubesi Faturalar'da) ve düğme adı. Elle girilmiş kalemsiz
 * fatura "kontrol bekleyen" değildir (o süzgeç yalnız kategorisi tahminle yazılanları tutar): süzgeçsiz listeye gider
 */
export const PENDING_ENTRY_ACTION: Record<PendingEntryKind, { href: string; label: string } | null> = {
  // Kabul düğmesi ekranda (satır satır ve toplu "Stoğa ekle"), başka ekrana gitmez
  kabul: null,
  eslesmedi: { href: "/panel/parasut", label: "Paraşüt › hammaddeye bağla" },
  "sube-yok": { href: "/panel/faturalar?sube=hepsi#subesiz", label: "Faturanın şubesini seç" },
  carpan: { href: "/panel/parasut", label: "Paraşüt › fiyat onayı" },
  okunmadi: { href: "/panel/parasut", label: "Paraşüt › kalemleri oku" },
  // Kalemleri mal girişiyle girilir, giriş faturaya bağlanır (ST1-4c, §8.4; ekran `?fatura=<kimlik>` ile faturayı seçili açar)
  elle: { href: "/panel/sayim/mal-girisi", label: "Mal girişiyle kalemlerini gir" },
  birim: { href: "/panel/parasut", label: "Paraşüt › bağlantılar" },
  gec: null,
};

/** Bekleyen kaleme ya da faturaya ait ham satır (okuyucu SQL'den çıkarır) */
export interface PendingRawLine {
  /** Ürün anahtarı (kalem türleri) ya da fatura kimliği */
  key: string;
  /** Ürünün adı ya da faturanın tedarikçisi */
  name: string;
  /** Bağlı malzemenin adı (carpan, birim); yoksa boş */
  ingredient?: string | null;
  /** Fatura sayısı ve (kalem türlerinde) kalem sayısı */
  invoices: number;
  lines: number;
  /** Faturaların tarih aralığı */
  first: string;
  last: string;
  /** Fatura türlerinde (tek fatura): numara ve işletme geneli mi */
  invoiceNo?: string | null;
  companyWide?: boolean;
  /** carpan: onay bekliyor mu, reddedildi mi */
  held?: "pending" | "rejected";
  /** birim: neden */
  unit?: "carpan" | "aile";
}

export type PendingRaw = Record<PendingEntryKind, PendingRawLine[]>;

export const emptyPendingRaw = (): PendingRaw => ({ kabul: [], eslesmedi: [], "sube-yok": [], carpan: [], okunmadi: [], elle: [], birim: [], gec: [] });

/** Ekranda bekleyen satır */
export interface PendingEntry {
  kind: PendingEntryKind;
  /** Satırın anahtarı (ham satırınki): `kabul` türünde fatura kimliği (kabul düğmesi bununla çağırır) */
  key: string;
  /** Satır başlığı: ürün adı ya da fatura ("Kavurucu · 12 Aralık") */
  title: string;
  /** Ne olduğu ve ne yapılacağı (tek cümle) */
  reason: string;
  invoices: number;
  lines: number;
  first: string;
  last: string;
  /** Bilgi satırı: bir şey beklemez (geç fatura) */
  info: boolean;
}

const days = (first: string, last: string) => (first === last ? dayMonthTR(first) : `${dayMonthTR(first)} – ${dayMonthTR(last)}`);

/**
 * Ham satırlardan ekranın listesi: türe göre sıralı (iş bekleyenler önce, bilgi satırı sona), tür içinde fatura sayısı
 * çoktan aza, sonra ad. Nedeni her satırın kendisi söyler; çözüm bağlantısı türe göre (PENDING_ENTRY_ACTION)
 */
export function buildPendingEntries(raw: PendingRaw): PendingEntry[] {
  const out: PendingEntry[] = [];
  const add = (kind: PendingEntryKind, l: PendingRawLine, title: string, reason: string) =>
    out.push({ kind, key: l.key, title, reason, invoices: l.invoices, lines: l.lines, first: l.first, last: l.last, info: kind === "gec" });
  for (const l of raw.kabul)
    add(
      "kabul",
      l,
      invoiceTitle(l),
      "Faturayla stok girişi o gün kapalıydı: kalemleri stoğa girmedi. “Stoğa ekle” deyince bugünden girer; eklemezseniz stok olduğundan düşük görünür.",
    );
  for (const l of raw.eslesmedi)
    add("eslesmedi", l, l.name, "Paraşüt ürünü bir hammaddeye bağlı değil: kalemi stoğa girmedi. Bağlanınca kendi gününe girer.");
  for (const l of raw["sube-yok"])
    add(
      "sube-yok",
      l,
      invoiceTitle(l),
      l.companyWide
        ? "Fatura işletme geneli işaretli: hiçbir şubenin stoğuna girmedi. Hangi şubeye girdiyse onu seçin."
        : "Faturanın şubesi seçilmedi: hiçbir şubenin stoğuna girmedi. Şubesini seçince o şubenin stoğuna girer.",
    );
  for (const l of raw.carpan)
    add(
      "carpan",
      l,
      l.ingredient ? `${l.name} → ${l.ingredient}` : l.name,
      l.held === "rejected"
        ? "Bu çarpanla gelen fiyat reddedildi: kalem stoğa girmedi. Bağlantının çarpanını düzeltince girer."
        : "Bağlantının çarpanı fiyat onayı bekliyor: kalem stoğa girmedi. Onaylanınca (ya da çarpan düzelince) girer.",
    );
  for (const l of raw.okunmadi) add("okunmadi", l, invoiceTitle(l), "E-faturanın kalemleri henüz okunmadı. Okununca eşlenmiş kalemleri stoğa girer.");
  for (const l of raw.elle)
    add("elle", l, invoiceTitle(l), "Elle girilmiş mal alışı faturasının kalemi yok: stoğa girmedi. Faturanın Paraşüt kalemleri gelince girer; mal girişi sonraki adımda.");
  for (const l of raw.birim)
    add(
      "birim",
      l,
      l.ingredient ? `${l.name} → ${l.ingredient}` : l.name,
      l.unit === "aile"
        ? "Malzemenin birimi sayımdan sonra başka aileye çevrildi (gr ↔ adet): fatura girişi bakiyeye katılmadı. Yeniden sayılınca başlar."
        : "Bağlantının çarpanı geçersiz (sıfır ya da eksi): miktar malzemenin birimine çevrilemedi, kalem girmedi. Çarpanı düzeltin.",
    );
  for (const l of raw.gec)
    add(
      "gec",
      l,
      invoiceTitle(l),
      "Başlangıç sayımından önceki tarihli fatura sonradan geldi: mal o sayımda zaten sayıldı, deftere girmez (bilgi).",
    );
  const order = new Map(PENDING_ENTRY_KINDS.map((k, i) => [k, i]));
  return out.sort(
    (a, b) => Number(a.info) - Number(b.info) || (order.get(a.kind) ?? 0) - (order.get(b.kind) ?? 0) || b.invoices - a.invoices || a.title.localeCompare(b.title, "tr"),
  );
}

function invoiceTitle(l: PendingRawLine): string {
  return `${l.name}${l.invoiceNo ? ` · ${l.invoiceNo}` : ""} · ${days(l.first, l.last)}`;
}

/** Bekleyenlerin sayısı: bilgi satırları sayılmaz (iş beklemez) */
export function pendingEntryCount(entries: readonly Pick<PendingEntry, "info">[]): number {
  return entries.filter((e) => !e.info).length;
}
