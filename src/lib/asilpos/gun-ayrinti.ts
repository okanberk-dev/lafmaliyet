import type { ParaBicimi } from "@/lib/format";

import { acilisDuzeltmesiDilinde, type MetinYeri } from "./acilis-duzeltmesi";
import { cardLineStateText, type CardExpenseLine } from "./card-expenses";
import { asilposRecipient } from "./cash-moves";
import type { PosDayPush, PosIadeler, PosRefund } from "./day";
import { iadeSections } from "./iadeler";
import { kayitliKategori } from "../harcama-kayit-metin";
import { kurus } from "../money";
import { handedToText } from "../teslim";
import { dilYereli, type Dil } from "@/lib/dil";
import { asilposKasaMetin } from "./kasa-metin";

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
export function correctionText(c: NonNullable<PosDayPush["correction"]>, dil: Dil = "tr"): string {
  const soz = asilposKasaMetin(dil);
  const what = c.kind === "reopen" ? soz.gunAyrinti.gunYenidenAcildi : soz.gunAyrinti.kapandiktanSonraKasaSayimi;
  return c.reason ? `${what} (${c.reason})` : what;
}

/**
 * Oranın etiketi: "KDV %10"; vergi kodlu satırda kod orandan önce ("KDV C %0", "KDV E %0": aynı orandaki iki satır ayırt
 * edilir; PN04). Önceki gün iadelerinin (iadeler.ts vatLabel) ve muhasebe paketinin sırasıyla aynı. Kodsuz satır (Türkiye)
 * bugünkü gibi
 */
const rateLabel = (rate: number, code?: string, dil: Dil = "tr") => {
  const soz = asilposKasaMetin(dil);
  return soz.gunAyrinti.kdv(code ? `${code} ` : "", Number.isInteger(rate) ? rate : rate.toLocaleString(dilYereli(dil)));
};

/** İşaretli tutar: "+100 ₺", "−20,50 ₺", "0 ₺" */
const signedMoney = (v: number, para: ParaBicimi) => (v > 0 ? `+${para.money(v)}` : v < 0 ? `−${para.money(-v)}` : para.money(0));

/**
 * Yöneticinin gün görünümündeki "Ayrıntı" katının özetine giren hassas işlemler (kat bunlardan biri varken açık gelir;
 * Pavo uyumlu olsa da): AsilPOS günü düzeltti (yeniden açma, gönderim sonrası değişiklik), ödeme iptalleri ve tahsilat
 * iptalleri (ayrı sayılır)
 */
export function dayDetailNotes(detail: Pick<AsilposDayDetail, "correction" | "refunds" | "collectionVoids"> | null, dil: Dil = "tr"): string[] {
  const soz = asilposKasaMetin(dil);
  if (!detail) return [];
  const out: string[] = [];
  if (detail.correction) out.push(soz.gunAyrinti.asilposDuzeltti);
  if (detail.refunds.length) out.push(soz.gunAyrinti.odemeIptali(detail.refunds.length));
  if (detail.collectionVoids?.length) out.push(soz.gunAyrinti.tahsilatIptali(detail.collectionVoids.length));
  return out;
}

/** Tahsilatın satır adı ödeme alanına göre */
const COLLECTION_LABEL = (soz: typeof asilposKasaMetin.tr): Record<string, string> => ({
  cash: soz.gunAyrinti.nakitTahsilatCari,
  card: soz.gunAyrinti.kartlaTahsilatCari,
  meal_card: soz.gunAyrinti.yemekKartiylaTahsilatCari,
  online: soz.gunAyrinti.onlineTahsilatCari,
  other: soz.gunAyrinti.digerTahsilatCari,
});

/** Tahsilat iptallerinin bölümü (gün görünümü ve e-posta) */
export const tahsilatIptalBasligi = (dil: Dil = "tr") => asilposKasaMetin(dil).gunAyrinti.iptalEdilenTahsilatlarAsilpos;
export const TAHSILAT_IPTAL_BASLIGI = tahsilatIptalBasligi();
/** Tahsilat iptalleri bölümünde satır satır yazılan en çok iptal (fazlası tek satırda sayılır) */
export const COLLECTION_VOID_LINES_MAX = 20;

/** Şirket kartı bölümünde satır satır yazılan en çok harcama (fazlası tek satırda sayılır) */
export const CARD_LINES_MAX = 20;

/**
 * Şirket kartı bölümü: toplam (kasadan nakit düşmez), yazılamayanların toplamı ve satırlar. Kart harcaması olmayan günde
 * bölüm yok
 */
export function companyCardSection(lines: readonly CardExpenseLine[], para: ParaBicimi, dil: Dil = "tr"): AsilposDayDetail["sections"][number] | null {
  const soz = asilposKasaMetin(dil);
  if (!lines.length) return null;
  const notWritten = lines.filter((l) => l.state !== "yazildi");
  const rows: [string, string][] = [[soz.gunAyrinti.sirketKartiylaOdenen, soz.gunAyrinti.kasadanNakitDusmez(lines.length, para.money(sum(lines.map((l) => l.amount))))]];
  if (notWritten.length) rows.push([soz.gunAyrinti.aylikHarcamalarYazilamayan, `${notWritten.length} · ${para.money(sum(notWritten.map((l) => l.amount)))}`]);
  for (const l of lines.slice(0, CARD_LINES_MAX)) rows.push([`${l.description || soz.gunAyrinti.harcama} · ${l.category !== null ? kayitliKategori(l.category, dil) : soz.gunAyrinti.kategorisiz}`, `${para.money(l.amount)} · ${cardLineStateText(l, dil)}`]);
  if (lines.length > CARD_LINES_MAX) rows.push(["…", soz.gunAyrinti.harcamaDahaAylikHarcamalar(lines.length - CARD_LINES_MAX)]);
  return { title: soz.gunAyrinti.sirketKartiAsilpos, rows };
}

export function asilposDayDetail(
  d: Pick<PosDayPush, "z" | "offDevice" | "refunds" | "iptal" | "revision" | "correction" | "cashMoves"> &
    Partial<Pick<PosDayPush, "okc" | "collections" | "shiftCounts" | "discountLines">> & {
      /** Şirket kartı satırları (sunucu kayıtlarla birleştirir: src/server/asilpos/card-expenses.ts loadCardExpenseLines) */
      companyCard?: readonly CardExpenseLine[];
      /** Önceki gün iadeleri (gövdenin `iadeler`'i; saklı sütundan yeniden okunur). Yoksa bölüm yok */
      iadeler?: PosIadeler;
      /**
       * Şubede Türkiye'nin cihazları beklenir mi (`turkiyeCihaziOf`; P12). false iken yazarkasa satırları (yazarkasadan
       * geçmeyen, yazarkasa Z no, cihaz belgesi) yok ve vergi dökümünün başlığı yalnız "KDV". Verilmezse true (bugünkü ayrıntı)
       */
      turkiyeCihazi?: boolean;
    },
  para: ParaBicimi,
  dil: Dil = "tr",
  yer: MetinYeri = "ekran",
): AsilposDayDetail {
  const soz = asilposKasaMetin(dil);
  const sections: AsilposDayDetail["sections"] = [...iadeSections(d.iadeler, d.z.zTotal, para, dil)];
  const pay: [string, string][] = [];
  const cihazli = d.turkiyeCihazi !== false;
  if (cihazli && d.offDevice) {
    pay.push([soz.gunAyrinti.yazarkasadanGecmeyenKart, para.money(d.offDevice.card)], [soz.gunAyrinti.yazarkasadanGecmeyenNakit, para.money(d.offDevice.cash)]);
  }
  // Tahsilat iptali (`kind: "tahsilat"`) ödeme iptallerinden ayrı; türsüz satır ödeme iptalidir (kasa satış
  // ödemesinin iptaline alan yazmaz)
  const refunds: PosRefund[] = (d.refunds ?? []).filter((x) => x.kind !== "tahsilat");
  const voids: PosRefund[] = (d.refunds ?? []).filter((x) => x.kind === "tahsilat");
  if (d.refunds) pay.push([soz.gunAyrinti.odemeIptalleri, refunds.length ? `${refunds.length} · ${para.money(sum(refunds.map((x) => x.amount)))}` : soz.gunAyrinti.yok]);
  if (voids.length) pay.push([soz.gunAyrinti.tahsilatIptalleri, `${voids.length} · ${para.money(sum(voids.map((x) => x.amount)))}`]);
  if (pay.length) sections.push({ title: soz.gunAyrinti.odemelerAsilpos, rows: pay });
  if (voids.length) {
    const rows = voids.slice(0, COLLECTION_VOID_LINES_MAX).map((x): [string, string] => [x.reason ? `${x.name} · ${x.reason}` : x.name, para.money(x.amount)]);
    if (voids.length > COLLECTION_VOID_LINES_MAX) rows.push(["…", soz.gunAyrinti.tahsilatIptaliDaha(voids.length - COLLECTION_VOID_LINES_MAX)]);
    sections.push({ title: tahsilatIptalBasligi(dil), rows });
  }
  if (d.iptal) {
    const prepared = d.iptal.filter((l) => l.prepared);
    // Kapanmış adisyondan iade (`refund`, hazırlanmamış): hazırlanmamış iptalle karışmaz, ayrı satırda (son denetim, 24
    // Kasım 2026). Hazırlanmış iade zayi tüketimidir (iptalWasteLines), orada kalır
    const refunded = d.iptal.filter((l) => !l.prepared && l.refund);
    const rest = d.iptal.filter((l) => !l.prepared && !l.refund);
    const rows: [string, string][] = [];
    rows.push([soz.gunAyrinti.iptalHazirlanmistiZayi, prepared.length ? soz.gunAyrinti.kalem(prepared.length, para.money(sum(prepared.map((l) => l.listValue)))) : soz.gunAyrinti.yok]);
    rows.push([soz.gunAyrinti.iptalHazirlanmamisti, rest.length ? soz.gunAyrinti.kalemTuketimDegil(rest.length, para.money(sum(rest.map((l) => l.listValue)))) : soz.gunAyrinti.yok]);
    if (refunded.length) rows.push([soz.gunAyrinti.iadeKapanmisAdisyondan, soz.gunAyrinti.kalem(refunded.length, para.money(sum(refunded.map((l) => l.listValue))))]);
    sections.push({ title: soz.gunAyrinti.iptalEdilenKalemler, rows });
  }
  const fiscal: [string, string][] = [];
  if (cihazli && d.z.okcZNo !== undefined) fiscal.push([soz.gunAyrinti.yazarkasaZNo, d.z.okcZNo ?? soz.gunAyrinti.yok]);
  // Gün sonu tam: yazarkasanın cihaz belgeleri (kasa raporunun yazarkasa alanları bunlardan)
  if (cihazli && d.okc) {
    fiscal.push([soz.gunAyrinti.cihazBelgesi, soz.gunAyrinti.belge(d.okc.docs, para.money(d.okc.total))]);
    if (d.okc.voided.count) fiscal.push([soz.gunAyrinti.cihazdaIptal, `${d.okc.voided.count} · ${para.money(sum([d.okc.voided.cash, d.okc.voided.card]))}`]);
  }
  for (const v of d.z.vat ?? []) fiscal.push([rateLabel(v.rate, v.code, dil), soz.gunAyrinti.matrahKdv(para.money(v.base), para.money(v.vat))]);
  if (fiscal.length) sections.push({ title: cihazli ? soz.gunAyrinti.yazarkasaVeKdv : soz.gunAyrinti.kdvDokumu, rows: fiscal });
  // Kasa zinciri (Faz 3): beklenen bilinmiyorsa (önceki gerçek gün yok) yalnız o satır
  const duzeltme = (metin: string) => (yer === "ekran" ? acilisDuzeltmesiDilinde(metin, dil) : metin);
  if (d.z.expectedOpening !== undefined) {
    const opening: [string, string][] = [[soz.gunAyrinti.beklenenAcilis, d.z.expectedOpening === null ? soz.gunAyrinti.bilinmiyor : para.money(d.z.expectedOpening)]];
    if (d.z.expectedOpening !== null && d.z.openingDiff != null) opening.push([soz.gunAyrinti.acilisFarki, signedMoney(d.z.openingDiff, para)]);
    if (d.z.openingReason) opening.push([soz.gunAyrinti.farkinNedeni, d.z.openingReason]);
    if (d.z.openingCorrection) opening.push([soz.gunAyrinti.acilisDuzeltmesi, duzeltme(d.z.openingCorrection)]);
    sections.push({ title: soz.gunAyrinti.kasaAcilisiAsilpos, rows: opening });
  } else if (d.z.openingCorrection) {
    // Açılış nakdi düzeltmesi (kasa KASA-24S): beklenen açılışı göndermeyen kasada da satırı yazılır
    sections.push({ title: soz.gunAyrinti.kasaAcilisiAsilpos, rows: [[soz.gunAyrinti.acilisDuzeltmesi, duzeltme(d.z.openingCorrection)]] });
  }
  if (d.cashMoves) {
    const of = (kind: string) => {
      const ms = d.cashMoves!.filter((m) => m.kind === kind);
      return ms.length ? `${ms.length} · ${para.money(sum(ms.map((m) => m.amount)))}` : soz.gunAyrinti.yok;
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
          .map(([to, total, n]) => [soz.gunAyrinti.teslim(to ? handedToText(to, dil) : soz.gunAyrinti.kimeYazilmamis), `${n} · ${para.money(total)}`])
      : [];
    sections.push({
      title: soz.gunAyrinti.kasaHareketleriAsilpos,
      rows: [[soz.gunAyrinti.harcama, of("harcama")], [soz.gunAyrinti.teslim2, of("teslim")], ...toRows, [soz.gunAyrinti.kasayaGirenGiris, of("giris")]],
    });
  }
  // Şirket kartı: kasa hareketlerinden ayrı (kasanın nakdine girmez)
  const card = companyCardSection(d.companyCard ?? [], para, dil);
  if (card) sections.push(card);
  // Gün sonu tam: kasaya giren nakdin parçaları (z.cashIn = giriş + nakit tahsilat + nakit bahşiş) ve kartla tahsilat
  if (d.z.cashTips !== undefined || d.collections) {
    const rows: [string, string][] = [];
    if (d.z.cashTips) rows.push([soz.gunAyrinti.nakitBahsis, para.money(d.z.cashTips)]);
    for (const field of ["cash", "card", "meal_card", "online", "other"] as const) {
      const cs = (d.collections ?? []).filter((c) => c.zField === field);
      if (cs.length) rows.push([COLLECTION_LABEL(soz)[field], `${cs.reduce((a, c) => a + c.count, 0)} · ${para.money(sum(cs.map((c) => c.amount)))}`]);
    }
    if (rows.length) sections.push({ title: soz.gunAyrinti.kasayaGirenVeTahsilat, rows });
  }
  // Kapanış: AsilPOS'un notu, föyde ödeme türü başına sayılan (bilgi; Banka POS'u doldurmaz) ve vardiya devri sayımları
  const close: [string, string][] = [];
  if (d.z.closeNote) close.push([soz.gunAyrinti.kapanisNotu, d.z.closeNote]);
  for (const m of d.z.methodCounts ?? []) close.push([soz.gunAyrinti.foydeSayilan(m.name), para.money(m.counted)]);
  (d.shiftCounts ?? []).forEach((c, k) => close.push([soz.gunAyrinti.vardiyaDevri(k + 1), soz.gunAyrinti.sayilanFark(para.money(c.counted), signedMoney(c.diff, para), c.confirmed ? "" : soz.gunAyrinti.onaylanmadi)]));
  if (close.length) sections.push({ title: soz.gunAyrinti.kapanisAsilpos, rows: close });
  if (d.discountLines?.length) {
    const withReason = d.discountLines.filter((l) => l.reason);
    sections.push({
      title: soz.gunAyrinti.indirimlerAsilpos,
      rows: [
        [soz.gunAyrinti.indirimSatiri, `${d.discountLines.length} · ${para.money(sum(d.discountLines.map((l) => l.amount)))}`],
        ...withReason.slice(0, 10).map((l, k): [string, string] => [`${k + 1}. ${l.reason}`, para.money(l.amount)]),
      ],
    });
  }
  if (d.revision !== undefined) sections.push({ title: soz.gunAyrinti.gonderim, rows: [[soz.gunAyrinti.gonderim, soz.gunAyrinti.gonderim2(d.revision)]] });
  return {
    sections,
    refunds: refunds.map((x) => ({ name: x.name, amount: para.money(x.amount), reason: x.reason })),
    // Yalnız tahsilat iptali varken: alanı yollamayan kasanın günü bugünkü ayrıntıyla birebir (anahtar da yok)
    ...(voids.length ? { collectionVoids: voids.map((x) => ({ name: x.name, amount: para.money(x.amount), reason: x.reason })) } : {}),
    correction: d.correction ? soz.gunAyrinti.duzeltme(correctionText(d.correction, dil)) : null,
  };
}
