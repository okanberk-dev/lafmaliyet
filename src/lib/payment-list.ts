/**
 * Ödemeler'in ödeme listesi (Liste görünümü › Ödeme listesi: Listeyi kopyala, WhatsApp ile paylaş; docs/BILDIRIMLER.md ›
 * Ödeme listesi): ekranda o an görünen kalemlerden (aralık, kaynak ve şube süzgeci) ödemeyi yapacak kişiye tek metin.
 * Fatura ve faturasız borç kalemleri tedarikçinin kartına göre, kartsız olanlar başlığına (faturadaki ad; büyük/küçük
 * harf ve boşluk sayılmaz) göre gruplanır; her grup ödeme talebinin bölümüyle yazılır (paymentBlock: alıcı, IBAN, banka,
 * tutar, havale açıklaması, satırlar). Hatırlatıcı kalemleri (kira, vergi, maaş …) ad ve tutarla ayrı bölümdedir; sonda
 * genel toplam.
 *
 * Yeni hesap yok: satırın tutarı kalemin ekrandaki `amount`'udur (iadesi ve hesaptaki ödemesi düşülmüş), genel toplam
 * metne giren kalemlerin toplamıdır. Ekranın sessiz saydığı kalemler (faturasız alımın faturası olabilecek fatura, kasadan
 * ödenmiş olabilecek kalem; `quiet`) metne girmez, sayıları ayrıca döner. Para birimi burada seçilmez: tutarlar çağıranın
 * ekranda kullandığı biçimleyiciyle yazılır. Hiçbir kayıt değişmez (talep edildi, ödendi işaretlenmez).
 * tests/odeme-listesi.test.ts ile sınanır.
 */
import { supplierMatchKey } from "../app/panel/faturalar/rules";
import { paymentBlock, type RequestLine, type RequestPurchaseLine } from "../app/panel/tedarikciler/logic";
import { dateTR } from "./format";
import { sumKurus } from "./money";
import type { UpcomingItem } from "./reminders";
import { unreachable } from "./unreachable";

/** Ödeme listesinin alıcısı: tedarikçi kartının ödeme alanları ve tedarikçi sayfası */
export interface PayeeCard {
  id: number;
  name: string;
  legalName: string | null;
  iban: string | null;
  bankName: string | null;
  accountHolder: string | null;
  /** Tedarikçi sayfası (IBAN'ı eksikse ekrandaki bağlantı; paylaşılan metne yazılmaz) */
  href: string | null;
}

/** Kalemin satırı için ödeme kaleminde olmayan alanlar: faturanın günü ve numarası, faturasız borcun alım günü ve ne alındığı */
export interface PayLineRef {
  date: string;
  invoiceNo?: string | null;
  description?: string | null;
}

/** Sayfanın yüklediği (yalnız yöneticinin Ödemeler sayfası; src/server/data/payment-list.ts) */
export interface PaymentListData {
  cards: PayeeCard[];
  /** Kartsız tedarikçinin (faturadaki ad) sayfası */
  nameHrefs: Record<string, string>;
  /** Kalemin (`ref`: "invoice:12", "cari:7") satır alanları */
  refs: Record<string, PayLineRef>;
}

export interface PaymentList {
  text: string;
  /** Metne giren kalem sayısı */
  count: number;
  /** Genel toplam: metne giren kalemlerin `amount` toplamı (tutarsız hatırlatıcı 0) */
  total: number;
  /** Tedarikçi bölümü sayısı */
  suppliers: number;
  /** IBAN'ı girilmemiş tedarikçiler (metinde "IBAN: (girilmemiş)"), ekrandaki uyarının bağlantısıyla */
  missingIban: { key: string; name: string; href: string | null }[];
  /** Ekranın sessiz saydığı, metne girmeyen kalem sayısı */
  quiet: number;
}

interface Group {
  key: string;
  name: string;
  card: PayeeCard | null;
  href: string | null;
  lines: RequestLine[];
  purchases: RequestPurchaseLine[];
}

export function paymentListText(
  items: readonly UpcomingItem[],
  data: PaymentListData,
  opts: {
    /** Ödeyen işletme (ve şube): "L'Affogato · Marina" */
    payer: string;
    /** Görünen süzgeç: "Bu hafta", "Gecikenler ve önümüzdeki 45 gün · Fatura" */
    scope: string;
    today: string;
    /** Ekranın tutar biçimleyicisi */
    money: (v: number) => string;
  },
): PaymentList {
  const cards = new Map(data.cards.map((c) => [c.id, c]));
  const groups = new Map<string, Group>();
  const others: UpcomingItem[] = [];
  const included: UpcomingItem[] = [];
  let quiet = 0;
  const groupOf = (item: UpcomingItem): Group => {
    const card = item.supplierId !== undefined ? (cards.get(item.supplierId) ?? null) : null;
    const key = item.supplierId !== undefined ? `kart:${item.supplierId}` : `ad:${supplierMatchKey(item.title)}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, name: card?.name ?? item.title, card, href: card ? card.href : (data.nameHrefs[item.title] ?? null), lines: [], purchases: [] };
      groups.set(key, g);
    }
    return g;
  };
  for (const item of items) {
    if (item.quiet) {
      quiet++;
      continue;
    }
    included.push(item);
    const ref = data.refs[item.ref];
    switch (item.source) {
      case "reminder":
        others.push(item);
        break;
      case "invoice":
        groupOf(item).lines.push({ date: ref?.date ?? item.dueDate, invoiceNo: ref?.invoiceNo ?? null, amount: item.amount ?? 0, dueDate: item.dueDate });
        break;
      case "cari":
        groupOf(item).purchases.push({ date: ref?.date ?? item.dueDate, description: ref?.description ?? null, amount: item.amount ?? 0 });
        break;
      default:
        unreachable(item.source);
    }
  }
  const fmt = opts.money;
  const total = sumKurus(included.map((i) => i.amount ?? 0));
  const out = [`Ödeme listesi · ${opts.payer}`, `${dateTR(opts.today)} · ${opts.scope}`];
  [...groups.values()].forEach((g, i) => {
    out.push("", `${i + 1}. ${g.name}`, ...paymentBlock({ name: g.name, card: g.card, lines: g.lines, purchases: g.purchases, money: fmt }));
  });
  if (others.length) {
    out.push("", `Diğer ödemeler (${others.length}):`);
    for (const r of others) out.push(`• ${r.title} · ${r.amount === null ? "tutarı girilmemiş" : fmt(r.amount)} · son gün ${dateTR(r.dueDate)}`);
  }
  out.push("", `Genel toplam: ${fmt(total)} (${included.length} ödeme)`);
  return {
    text: out.join("\n"),
    count: included.length,
    total,
    suppliers: groups.size,
    missingIban: [...groups.values()].filter((g) => !g.card?.iban).map((g) => ({ key: g.key, name: g.name, href: g.href })),
    quiet,
  };
}
