import type { BreakdownGroup, BreakdownRow } from "@/lib/breakdown";
import { monthOfDate, normalizeSupplier } from "@/lib/calc/engine";
import { openBalance } from "@/lib/calc/insights";
import { COMMISSION_CATEGORY } from "@/lib/constants";
import { num } from "@/lib/format";
import { categoryName, goodsCategoryKeys, isGoodsCategory, isKnownCategory, isSeparateCategory, type InvoiceCategories } from "@/lib/invoice-categories";
import { goodsPart } from "@/lib/invoice-split";

import type { InvoiceRow } from "./rules";

/** Listeye inen bağlantı (süzgeçler adreste) */
export type ListHref = (filters: { kategori?: string; ay?: string; durum?: string; ara?: string }) => string;

/** Faturalar'daki özet kartlarının dökümü: kategori kategori, kategoride tedarikçi tedarikçi */
export interface InvoiceBreakdowns {
  /** Bütün faturalar (Toplam fatura kartı): kafe kategorileri, kafe dışı ayrı */
  all: BreakdownGroup[];
  /** Ay ay mal alımı: mal kategorisi altında tedarikçiler */
  goods: Record<string, BreakdownGroup[]>;
  /** Ay ay komisyon: tedarikçiler (platformlar) */
  commission: Record<string, BreakdownGroup[]>;
  /** Ödenmemişlerin kalan borcu (KDV dahil): kategori altında tedarikçiler */
  unpaid: BreakdownGroup[];
}

const net = (i: InvoiceRow) => i.amount - i.discount;
const count = (n: number) => `${num(n)} fatura`;

/** Tedarikçi tedarikçi toplar; adın sonundaki parantezli not ("Kaldi (ödenmedi)") ayrı tedarikçi sayılmaz */
function bySupplier(invs: InvoiceRow[], amount: (i: InvoiceRow) => number, href: (supplier: string) => string): BreakdownRow[] {
  const map = new Map<string, { amount: number; n: number }>();
  for (const i of invs) {
    const s = normalizeSupplier(i.supplier);
    const x = map.get(s) ?? { amount: 0, n: 0 };
    map.set(s, { amount: x.amount + amount(i), n: x.n + 1 });
  }
  return [...map].map(([s, x]) => ({ key: s, label: s, sub: count(x.n), amount: x.amount, href: href(s) }));
}

/** Kategoriler: Ayarlar'daki sırayla, listede olmayan (eski) kategoriler sonda */
function categoriesOf(list: InvoiceCategories, invoices: InvoiceRow[]): string[] {
  const seen = new Set(invoices.map((i) => i.category));
  return [...list.map((c) => c.key).filter((c) => seen.has(c)), ...[...seen].filter((c) => !isKnownCategory(list, c)).sort((a, b) => a.localeCompare(b, "tr"))];
}

/** `list`: fatura kategorileri (adı, sırası ve gelir-giderdeki yeri); satırların anahtarı ve bağlantısı kategorinin anahtarı */
export function invoiceBreakdowns(list: InvoiceCategories, invoices: InvoiceRow[], months: string[], href: ListHref): InvoiceBreakdowns {
  const cats = categoriesOf(list, invoices);
  const nameOf = (c: string) => categoryName(list, c);
  const goodsOf = (i: InvoiceRow) => goodsPart(list, i);
  const categoryRow = (c: string): BreakdownRow => {
    const xs = invoices.filter((i) => i.category === c);
    return { key: c, label: nameOf(c), sub: count(xs.length), amount: xs.reduce((a, i) => a + net(i), 0), href: href({ kategori: c }) };
  };
  const inMonth = (m: string, c: string) => invoices.filter((i) => i.category === c && monthOfDate(i.date) === m);
  const open = invoices.filter((i) => i.unpaid);
  return {
    all: [
      { key: "kafe", rows: cats.filter((c) => !isSeparateCategory(list, c)).map(categoryRow) },
      { key: "kafe-disi", label: "Kafe dışı", apart: true, rows: cats.filter((c) => isSeparateCategory(list, c)).map(categoryRow) },
    ],
    // Kalem kalem (src/lib/invoice-split.ts): mal faturasının mal payı, öbür kategorilerin hammaddeye bağlı kalemleri
    // ayrı grupta; döküm kartın rakamını (Gelir-gider'in mal alışı) tutar
    goods: Object.fromEntries(
      months.map((m) => {
        const mixed = invoices.filter((i) => !isGoodsCategory(list, i.category) && monthOfDate(i.date) === m && goodsOf(i) !== 0);
        return [
          m,
          [
            ...goodsCategoryKeys(list).map((c) => ({ key: c, label: nameOf(c), rows: bySupplier(inMonth(m, c), goodsOf, (s) => href({ kategori: c, ay: m, ara: s })) })),
            ...(mixed.length ? [{ key: "kalem", label: "Öbür faturaların hammadde kalemleri", rows: bySupplier(mixed, goodsOf, (s) => href({ ay: m, ara: s })) }] : []),
          ],
        ];
      }),
    ),
    commission: Object.fromEntries(
      months.map((m) => [m, [{ key: "komisyon", rows: bySupplier(inMonth(m, COMMISSION_CATEGORY), net, (s) => href({ kategori: COMMISSION_CATEGORY, ay: m, ara: s })) }]]),
    ),
    // Kafe dışı ödenmemişler de kartın sayısında: toplama girer, adında belirtilir
    unpaid: categoriesOf(list, open).map((c) => ({
      key: c,
      label: isSeparateCategory(list, c) ? `${nameOf(c)} (kafe dışı)` : nameOf(c),
      rows: bySupplier(
        open.filter((i) => i.category === c),
        openBalance,
        (s) => href({ durum: "odenmedi", ara: s }),
      ),
    })),
  };
}
