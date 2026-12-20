import type { ParaBicimi } from "@/lib/format";

import { cardLineStateText, type CardExpenseLine } from "./card-expenses";
import { asilposRecipient } from "./cash-moves";
import type { PosDayPush, PosIadeler, PosRefund } from "./day";
import { iadeSections } from "./iadeler";
import { kurus } from "../money";

/**
 * AsilPOS gün sonunun Faz 2 ayrıntısı (23 Kasım 2026; docs/ASILPOS.md › Faz 2 alanları): yöneticinin Kasa gün görünümü
 * (src/app/panel/kasa/asilpos-day-card.tsx) ve gün sonu e-postası (gun-sonu.ts dayEndSections) aynı satırları buradan
 * okur. Saf. Eski AsilPOS'un gününde alanlar yoktur: satır da yoktur (uydurulmaz).
 *
 * - Yazarkasadan geçmeyen: mali fişi yazarkasada kesilmeyen satış ödemeleri (başka POS, "Başka yoldan aldım"); banka
 *   POS'unun (Pavo) batch'inde ve yazarkasanın Z'sinde yoktur
 * - Ödeme iptalleri: günün iptal edilen ödemeleri (ödeme türünün adıyla; kişi değil)
 * - Tahsilat iptalleri: aynı gün iptal edilen açık hesap (cari) tahsilatları (kasa KS33; `refunds[]` satırı `kind:
 *   "tahsilat"`). Ödeme iptallerinin sayısına ve toplamına karışmaz: kendi satırı ve tek tek bölümü (tutar ve neden). Alanı
 *   yollamayan kasada (bugünkü) her satır ödeme iptalidir, görünüm değişmez. Yalnız gösterim, hesaba girmez
 * - İptal edilen kalemler: hazırlanmış olan zayi tüketimidir (src/lib/asilpos/ikram.ts iptalWasteLines), hazırlanmamış
 *   yalnız bilgi; kapanmış adisyondan iade (`refund`) ayrı satırda
 * - Yazarkasa Z no (okcZNo): AsilPOS'un Z no'sundan ayrı, kasa raporunun "Yazarkasa Z no"suna otomatik yazılır
 * - Kasa açılışı (Faz 3, kasa zinciri): AsilPOS'un açılışta beklediği (önceki günün devri), fark ve kasiyerin yazdığı neden
 * - Kasa hareketleri (Faz 3): harcama, teslim ve giriş, türüne göre sayı ve toplam; harcama ve teslim "Kasadan
 *   çıkanlar"a satır satır gelir (src/server/asilpos/cash-moves.ts), giriş yalnız burada görünür
 * - Şirket kartı (AsilPOS 0.35.0; #420 incelemesinin kalanı, 7 Aralık 2026): kartla ödenen harcamalar kasa
 *   hareketlerinden ayrı bölümde, toplamı ve satır satır durumu (Aylık harcamalar'da, yazılamadı, pasif kategori, olası
 *   çift kayıt); kasadan nakit düşmez (src/lib/asilpos/card-expenses.ts cardExpenseLines)
 * - Gün sonu tam (24 Kasım 2026): kasaya giren nakdin parçaları (giriş, nakit bahşiş, cari tahsilatı), yazarkasanın cihaz
 *   belgeleri (belge sayısı, tutar, cihazda iptal), AsilPOS'un kapanış notu, föyde sayılan, vardiya devri sayımları ve
 *   indirim satırları
 * - Önceki gün iadeleri (KP-17a, mağaza kasası; AsilPOS 0.54.0): iade belgeleri özeti (sayı, toplam, yol başına, KDV, net
 *   ciro) ve belge belge; Z bölümünden sonra (src/lib/asilpos/iadeler.ts iadeSections). Kafede blok yok: bölüm de yok
 */

export interface AsilposDayDetail {
  /** Başlık ve satırlar (etiket, değer); boş bölüm yazılmaz */
  sections: { title: string; rows: [string, string][] }[];
  /** Ödeme iptalleri tek tek (ad ödeme türünün adı); tahsilat iptali burada yok */
  refunds: { name: string; amount: string; reason: string | null }[];
  /**
   * Tahsilat iptalleri tek tek (`refunds[].kind: "tahsilat"`); bölümü `sections`'ta, sayısı özette. Yalnız tahsilat iptali
   * varken yazılır; yoksa tahsilat iptali yok
   */
  collectionVoids?: { name: string; amount: string; reason: string | null }[];
  /** "Düzeltme: gün yeniden açıldı (Geç gelen masa)"; düzeltilmemiş günde null */
  correction: string | null;
}

const sum = (xs: readonly number[]) => kurus(xs.reduce((a, v) => a + v, 0));

/** Düzeltmenin metni (yeniden açılış ya da kapandıktan sonra sayım) */
export function correctionText(c: NonNullable<PosDayPush["correction"]>): string {
  const what = c.kind === "reopen" ? "gün yeniden açıldı" : "kapandıktan sonra kasa sayımı değişti";
  return c.reason ? `${what} (${c.reason})` : what;
}

/**
 * Oranın etiketi: "KDV %10"; vergi kodlu satırda kod orandan önce ("KDV C %0", "KDV E %0": aynı orandaki iki satır ayırt
 * edilir; PN04). Önceki gün iadelerinin (iadeler.ts vatLabel) ve muhasebe paketinin sırasıyla aynı. Kodsuz satır (Türkiye)
 * bugünkü gibi
 */
const rateLabel = (rate: number, code?: string) => `KDV ${code ? `${code} ` : ""}%${Number.isInteger(rate) ? rate : rate.toLocaleString("tr-TR")}`;

/** İşaretli tutar: "+100 ₺", "−20,50 ₺", "0 ₺" */
const signedMoney = (v: number, para: ParaBicimi) => (v > 0 ? `+${para.money(v)}` : v < 0 ? `−${para.money(-v)}` : para.money(0));

/**
 * Yöneticinin gün görünümündeki "Ayrıntı" katının özetine giren hassas işlemler (kat bunlardan biri varken açık gelir;
 * Pavo uyumlu olsa da): AsilPOS günü düzeltti (yeniden açma, gönderim sonrası değişiklik), ödeme iptalleri ve tahsilat
 * iptalleri (ayrı sayılır)
 */
export function dayDetailNotes(detail: Pick<AsilposDayDetail, "correction" | "refunds" | "collectionVoids"> | null): string[] {
  if (!detail) return [];
  const out: string[] = [];
  if (detail.correction) out.push("AsilPOS düzeltti");
  if (detail.refunds.length) out.push(`${detail.refunds.length} ödeme iptali`);
  if (detail.collectionVoids?.length) out.push(`${detail.collectionVoids.length} tahsilat iptali`);
  return out;
}

/** Tahsilatın satır adı ödeme alanına göre */
const COLLECTION_LABEL: Record<string, string> = {
  cash: "Nakit tahsilat (cari)",
  card: "Kartla tahsilat (cari)",
  meal_card: "Yemek kartıyla tahsilat (cari)",
  online: "Online tahsilat (cari)",
  other: "Diğer tahsilat (cari)",
};

/** Tahsilat iptallerinin bölümü (gün görünümü ve e-posta) */
export const TAHSILAT_IPTAL_BASLIGI = "İptal edilen tahsilatlar (AsilPOS)";
/** Tahsilat iptalleri bölümünde satır satır yazılan en çok iptal (fazlası tek satırda sayılır) */
export const COLLECTION_VOID_LINES_MAX = 20;

/** Şirket kartı bölümünde satır satır yazılan en çok harcama (fazlası tek satırda sayılır) */
export const CARD_LINES_MAX = 20;

/**
 * Şirket kartı bölümü: toplam (kasadan nakit düşmez), yazılamayanların toplamı ve satırlar. Kart harcaması olmayan günde
 * bölüm yok
 */
export function companyCardSection(lines: readonly CardExpenseLine[], para: ParaBicimi): AsilposDayDetail["sections"][number] | null {
  if (!lines.length) return null;
  const notWritten = lines.filter((l) => l.state !== "yazildi");
  const rows: [string, string][] = [["Şirket kartıyla ödenen", `${lines.length} · ${para.money(sum(lines.map((l) => l.amount)))} · kasadan nakit düşmez`]];
  if (notWritten.length) rows.push(["Aylık harcamalar'a yazılamayan", `${notWritten.length} · ${para.money(sum(notWritten.map((l) => l.amount)))}`]);
  for (const l of lines.slice(0, CARD_LINES_MAX)) rows.push([`${l.description || "Harcama"} · ${l.category ?? "kategorisiz"}`, `${para.money(l.amount)} · ${cardLineStateText(l)}`]);
  if (lines.length > CARD_LINES_MAX) rows.push(["…", `${lines.length - CARD_LINES_MAX} harcama daha (Aylık harcamalar'da)`]);
  return { title: "Şirket kartı (AsilPOS)", rows };
}

export function asilposDayDetail(
  d: Pick<PosDayPush, "z" | "offDevice" | "refunds" | "iptal" | "revision" | "correction" | "cashMoves"> &
    Partial<Pick<PosDayPush, "okc" | "collections" | "shiftCounts" | "discountLines">> & {
      /** Şirket kartı satırları (sunucu kayıtlarla birleştirir: src/server/asilpos/card-expenses.ts loadCardExpenseLines) */
      companyCard?: readonly CardExpenseLine[];
      /** Önceki gün iadeleri (gövdenin `iadeler`'i; saklı sütundan yeniden okunur). Yoksa bölüm yok */
      iadeler?: PosIadeler;
    },
  para: ParaBicimi,
): AsilposDayDetail {
  const sections: AsilposDayDetail["sections"] = [...iadeSections(d.iadeler, d.z.zTotal, para)];
  const pay: [string, string][] = [];
  if (d.offDevice) {
    pay.push(["Yazarkasadan geçmeyen kart", para.money(d.offDevice.card)], ["Yazarkasadan geçmeyen nakit", para.money(d.offDevice.cash)]);
  }
  // Tahsilat iptali (`kind: "tahsilat"`) ödeme iptallerinden ayrı; türsüz satır ödeme iptalidir (kasa satış
  // ödemesinin iptaline alan yazmaz)
  const refunds: PosRefund[] = (d.refunds ?? []).filter((x) => x.kind !== "tahsilat");
  const voids: PosRefund[] = (d.refunds ?? []).filter((x) => x.kind === "tahsilat");
  if (d.refunds) pay.push(["Ödeme iptalleri", refunds.length ? `${refunds.length} · ${para.money(sum(refunds.map((x) => x.amount)))}` : "yok"]);
  if (voids.length) pay.push(["Tahsilat iptalleri", `${voids.length} · ${para.money(sum(voids.map((x) => x.amount)))}`]);
  if (pay.length) sections.push({ title: "Ödemeler (AsilPOS)", rows: pay });
  if (voids.length) {
    const rows = voids.slice(0, COLLECTION_VOID_LINES_MAX).map((x): [string, string] => [x.reason ? `${x.name} · ${x.reason}` : x.name, para.money(x.amount)]);
    if (voids.length > COLLECTION_VOID_LINES_MAX) rows.push(["…", `${voids.length - COLLECTION_VOID_LINES_MAX} tahsilat iptali daha`]);
    sections.push({ title: TAHSILAT_IPTAL_BASLIGI, rows });
  }
  if (d.iptal) {
    const prepared = d.iptal.filter((l) => l.prepared);
    // Kapanmış adisyondan iade (`refund`, hazırlanmamış): hazırlanmamış iptalle karışmaz, ayrı satırda (son denetim, 24
    // Kasım 2026). Hazırlanmış iade zayi tüketimidir (iptalWasteLines), orada kalır
    const refunded = d.iptal.filter((l) => !l.prepared && l.refund);
    const rest = d.iptal.filter((l) => !l.prepared && !l.refund);
    const rows: [string, string][] = [];
    rows.push(["İptal, hazırlanmıştı (zayi)", prepared.length ? `${prepared.length} kalem · ${para.money(sum(prepared.map((l) => l.listValue)))}` : "yok"]);
    rows.push(["İptal, hazırlanmamıştı", rest.length ? `${rest.length} kalem · ${para.money(sum(rest.map((l) => l.listValue)))} · tüketim değil` : "yok"]);
    if (refunded.length) rows.push(["İade (kapanmış adisyondan)", `${refunded.length} kalem · ${para.money(sum(refunded.map((l) => l.listValue)))}`]);
    sections.push({ title: "İptal edilen kalemler", rows });
  }
  const fiscal: [string, string][] = [];
  if (d.z.okcZNo !== undefined) fiscal.push(["Yazarkasa Z no", d.z.okcZNo ?? "yok"]);
  // Gün sonu tam: yazarkasanın cihaz belgeleri (kasa raporunun yazarkasa alanları bunlardan)
  if (d.okc) {
    fiscal.push(["Cihaz belgesi", `${d.okc.docs} belge · ${para.money(d.okc.total)}`]);
    if (d.okc.voided.count) fiscal.push(["Cihazda iptal", `${d.okc.voided.count} · ${para.money(sum([d.okc.voided.cash, d.okc.voided.card]))}`]);
  }
  for (const v of d.z.vat ?? []) fiscal.push([rateLabel(v.rate, v.code), `matrah ${para.money(v.base)} · KDV ${para.money(v.vat)}`]);
  if (fiscal.length) sections.push({ title: "Yazarkasa ve KDV", rows: fiscal });
  // Kasa zinciri (Faz 3): beklenen bilinmiyorsa (önceki gerçek gün yok) yalnız o satır
  if (d.z.expectedOpening !== undefined) {
    const opening: [string, string][] = [["Beklenen açılış", d.z.expectedOpening === null ? "bilinmiyor" : para.money(d.z.expectedOpening)]];
    if (d.z.expectedOpening !== null && d.z.openingDiff != null) opening.push(["Açılış farkı", signedMoney(d.z.openingDiff, para)]);
    if (d.z.openingReason) opening.push(["Farkın nedeni", d.z.openingReason]);
    if (d.z.openingCorrection) opening.push(["Açılış düzeltmesi", d.z.openingCorrection]);
    sections.push({ title: "Kasa açılışı (AsilPOS)", rows: opening });
  } else if (d.z.openingCorrection) {
    // Açılış nakdi düzeltmesi (kasa KASA-24S): beklenen açılışı göndermeyen kasada da satırı yazılır
    sections.push({ title: "Kasa açılışı (AsilPOS)", rows: [["Açılış düzeltmesi", d.z.openingCorrection]] });
  }
  if (d.cashMoves) {
    const of = (kind: string) => {
      const ms = d.cashMoves!.filter((m) => m.kind === kind);
      return ms.length ? `${ms.length} · ${para.money(sum(ms.map((m) => m.amount)))}` : "yok";
    };
    // Teslim kime gitti (AsilPOS 25 Kasım 2026, `recipient`): alıcı başına toplam, tutara göre; alıcısız eski teslim
    // "Kime yazılmamış". Yalnız en az bir alıcı geldiyse (eski AsilPOS'un gününde satır eklenmez)
    const handed = d.cashMoves.filter((m) => m.kind === "teslim");
    const byRecipient = new Map<string, number[]>();
    for (const m of handed) {
      const to = asilposRecipient(m) ?? "";
      byRecipient.set(to, [...(byRecipient.get(to) ?? []), m.amount]);
    }
    const toRows: [string, string][] = handed.some((m) => asilposRecipient(m))
      ? [...byRecipient]
          .map(([to, amounts]): [string, number, number] => [to, sum(amounts), amounts.length])
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr"))
          .map(([to, total, n]) => [`Teslim · ${to || "Kime yazılmamış"}`, `${n} · ${para.money(total)}`])
      : [];
    sections.push({
      title: "Kasa hareketleri (AsilPOS)",
      rows: [["Harcama", of("harcama")], ["Teslim", of("teslim")], ...toRows, ["Kasaya giren (giriş)", of("giris")]],
    });
  }
  // Şirket kartı: kasa hareketlerinden ayrı (kasanın nakdine girmez)
  const card = companyCardSection(d.companyCard ?? [], para);
  if (card) sections.push(card);
  // Gün sonu tam: kasaya giren nakdin parçaları (z.cashIn = giriş + nakit tahsilat + nakit bahşiş) ve kartla tahsilat
  if (d.z.cashTips !== undefined || d.collections) {
    const rows: [string, string][] = [];
    if (d.z.cashTips) rows.push(["Nakit bahşiş", para.money(d.z.cashTips)]);
    for (const field of ["cash", "card", "meal_card", "online", "other"] as const) {
      const cs = (d.collections ?? []).filter((c) => c.zField === field);
      if (cs.length) rows.push([COLLECTION_LABEL[field], `${cs.reduce((a, c) => a + c.count, 0)} · ${para.money(sum(cs.map((c) => c.amount)))}`]);
    }
    if (rows.length) sections.push({ title: "Kasaya giren ve tahsilat (AsilPOS)", rows });
  }
  // Kapanış: AsilPOS'un notu, föyde ödeme türü başına sayılan (bilgi; Banka POS'u doldurmaz) ve vardiya devri sayımları
  const close: [string, string][] = [];
  if (d.z.closeNote) close.push(["Kapanış notu", d.z.closeNote]);
  for (const m of d.z.methodCounts ?? []) close.push([`Föyde sayılan · ${m.name}`, para.money(m.counted)]);
  (d.shiftCounts ?? []).forEach((c, k) => close.push([`Vardiya devri ${k + 1}`, `sayılan ${para.money(c.counted)} · fark ${signedMoney(c.diff, para)}${c.confirmed ? "" : " · onaylanmadı"}`]));
  if (close.length) sections.push({ title: "Kapanış (AsilPOS)", rows: close });
  if (d.discountLines?.length) {
    const withReason = d.discountLines.filter((l) => l.reason);
    sections.push({
      title: "İndirimler (AsilPOS)",
      rows: [
        ["İndirim satırı", `${d.discountLines.length} · ${para.money(sum(d.discountLines.map((l) => l.amount)))}`],
        ...withReason.slice(0, 10).map((l, k): [string, string] => [`${k + 1}. ${l.reason}`, para.money(l.amount)]),
      ],
    });
  }
  if (d.revision !== undefined) sections.push({ title: "Gönderim", rows: [["Gönderim", `${d.revision}. gönderim`]] });
  return {
    sections,
    refunds: refunds.map((x) => ({ name: x.name, amount: para.money(x.amount), reason: x.reason })),
    // Yalnız tahsilat iptali varken: alanı yollamayan kasanın günü bugünkü ayrıntıyla birebir (anahtar da yok)
    ...(voids.length ? { collectionVoids: voids.map((x) => ({ name: x.name, amount: para.money(x.amount), reason: x.reason })) } : {}),
    correction: d.correction ? `Düzeltme: ${correctionText(d.correction)}` : null,
  };
}
