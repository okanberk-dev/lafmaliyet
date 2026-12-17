import { dateTR, type ParaBicimi } from "@/lib/format";

import type { TillRow } from "../cash-month";

import { posDaySchema, type PosIadeler } from "./day";
import { kurus } from "../money";

/**
 * Önceki gün iadeleri (KP-17a, mağaza kasası; AsilPOS deposu docs/kenya/iade-tasarim.md §4): mağaza kasasının o gün önceki
 * iş günlerinin fişinden yaptığı iadelerin panelde okunuşu. Saf. Ciroya girmez: satış alanları değişmez, net ciro
 * (satış − iade) ayrı satırdır. Nakdi "Gün içinde çıkan"ın bir satırıdır (src/lib/asilpos/prefill.ts IADE_NAKIT_ETIKETI).
 * Kafede blok hiç gelmez: buradaki satırların hiçbiri yazılmaz.
 */

/**
 * Saklı `iadeler` sütunu (pos_day_reports.iadeler, göç 0135): gövdenin şemasıyla yeniden okunur (tutarlılık dahil); yoksa
 * (kafe, iadesiz gün) ya da okunamıyorsa null
 */
export function iadelerOf(raw: unknown): PosIadeler | null {
  if (raw === null || raw === undefined) return null;
  return posDaySchema.shape.iadeler.parse(raw) ?? null;
}

/**
 * Saklı `iadeler` sütunundan ay bilgisinin iade alanı (PN05; TillRow.iade; src/server/data/cash-reports.ts
 * asilposTillRows): sayı, toplam ve oran başına döküm. Sütun belge listesi çıkarılmış okunur; gövdenin şeması (iadelerOf) boş listeyi "kesilmiş liste" sayar ve öteki
 * denklemleri (Σ yol = toplam, nakit) yine denetler. Okunamayan işaret ({ okunamadi }), bozuk ya da sayılmayan (sıfır) blok
 * alan vermez: o günün iadesi düşülmez (gün sonu e-postası ve otomatik rapor okunamayan bloğu zaten söyler)
 */
export function iadeAlani(raw: unknown): Pick<TillRow, "iade"> {
  if (!raw || typeof raw !== "object" || "okunamadi" in raw) return {};
  const b = iadelerOf({ ...raw, docs: [] });
  if (!iadeVar(b)) return {};
  return { iade: { count: b.count, total: b.total, vat: b.vat.map((v) => ({ rate: v.rate, base: v.base, vat: v.vat })) } };
}

/**
 * Saklı sütun "gönderildi ama okunamadı" işaretini mi taşıyor (IadelerOkunamadi; storePosDay): nedeni ("payments: custom"),
 * değilse null. Blok (ya da boş sütun) null döner
 */
export function iadelerOkunamadiOf(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || !("okunamadi" in raw)) return null;
  const why = (raw as { okunamadi: unknown }).okunamadi;
  return typeof why === "string" ? why || "iadeler" : null;
}

/** Okunamayan bloğun cümlesi (otomatik raporun notu: personele de gider, kör kasada rakam yok) */
export const IADELER_OKUNAMADI_TEXT = "AsilPOS'un önceki gün iadeleri okunamadı: nakit iade olması gerekenden düşülmedi, kasa farkı iade kadar yanlış olabilir.";

/**
 * Gün sonu e-postasının (yalnız yönetici) satırları: cümle ve kasanın kendi olması gerekeni (biliniyorsa; fark ondan
 * okunur)
 */
export function iadelerOkunamadiRows(expectedCash: number | null | undefined, para: ParaBicimi): [string, string][] {
  return [
    ["Durum", IADELER_OKUNAMADI_TEXT],
    ...(expectedCash === null || expectedCash === undefined ? [] : ([["AsilPOS'ta olması gereken", para.money(expectedCash)]] as [string, string][])),
  ];
}

/** E-postadaki bölümün başlığı */
export const IADELER_OKUNAMADI_BASLIGI = "Önceki gün iadeleri okunamadı";

/** Neden kodunun adı (kasanın sabit listesi; AsilPOS deposu shared/iade.ts IADE_NEDEN_ADLARI ile aynı) */
export const IADE_NEDEN_ADLARI: Record<string, string> = {
  kusurlu: "Kusurlu",
  beden: "Beden, ebat ya da renk uymadı",
  vazgecti: "Müşteri vazgeçti",
  yanlis: "Yanlış ürün",
  diger: "Diğer",
};

/** Nedenin adı; tanınmayan kod olduğu gibi */
export const iadeNedenAdi = (code: string): string => IADE_NEDEN_ADLARI[code] ?? code;

/** Net ciro: Z toplamı − iade toplamı (hesap sözleşmesi §5) */
export const iadeNetCiro = (zTotal: number, b: Pick<PosIadeler, "total">): number => kurus(zTotal - b.total);

/** Bloğun sayılır bir iadesi var mı (sayı ve toplam sıfırdan büyük; kasanın metniyle aynı koşul) */
export const iadeVar = <T extends Pick<PosIadeler, "count" | "total">>(b: T | null | undefined): b is T => Boolean(b?.count && b.total);

/**
 * Bloğun belgesiz özeti: Kasa raporu metninin "Önceki gün iadeleri" bölümüne yeten (sayı, toplam, nakit, yol başına, KDV).
 * Raporun ekleri (CashReportExtras) tarayıcıya da gider (ay görünümü, WhatsApp metni): belgeler ve ürün adları gitmez
 */
export type IadeOzeti = Omit<PosIadeler, "docs">;

export const iadeOzetiOf = (b: PosIadeler): IadeOzeti => ({ count: b.count, total: b.total, cash: b.cash, payments: b.payments, vat: b.vat });

/** KDV satırının adı: "KDV %16", vergi kodluda "KDV A %16" */
const vatLabel = (v: PosIadeler["vat"][number]) => `KDV ${v.code ? `${v.code} ` : ""}%${v.rate}`;

/**
 * Kasa raporu metninin "Önceki gün iadeleri" bölümü (WhatsApp ve e-posta; Z bölümünden sonra). Kasanın metniyle
 * (AsilPOS deposu shared/kasa-raporu-metni.ts `iadeBlock`) bayt bayt aynı satırlar: belge sayısı ve toplam, ödeme yolu
 * başına, KDV oran (ve kod) başına matrah ve KDV, net ciro. İade yoksa boş
 */
export function iadeTextLines(b: IadeOzeti | null | undefined, zTotal: number, para: ParaBicimi): string[] {
  if (!iadeVar(b)) return [];
  const out = ["*Önceki gün iadeleri*", `${b.count} iade belgesi: ${para.money(b.total)} (ciroya girmez)`];
  for (const p of b.payments) out.push(`• ${p.name}: ${para.money(p.amount)}`);
  for (const v of b.vat) out.push(`• ${vatLabel(v)}: matrah ${para.money(v.base)} · KDV ${para.money(v.vat)}`);
  out.push(`Net ciro (satış − iade): ${para.money(iadeNetCiro(zTotal, b))}`);
  return out;
}

/** Gün ekranının özet bölümünün başlığı (gün sonu e-postası, WhatsApp düzenindeki bölüm varken bunu yinelemez) */
export const IADE_OZET_BASLIGI = "Önceki gün iadeleri (AsilPOS)";

/** Gün ekranında satır satır yazılan en çok iade belgesi (fazlası tek satırda sayılır) */
/**
 * Kasa raporu ekranındaki "Önceki gün iadeleri" kartının açıklaması. Gelir-gider iadeyi yalnız cirosu kasadan gelen ayda
 * düşer (`engine.ts` `iadeOf`: ciro elle devralındıysa ya da kasa raporları ay ortasında başladıysa düşmez); muhasebe
 * paketinin notuyla (`IADE_PACKAGE_NOTE`) aynı koşul
 */
export const IADE_KARTI_ACIKLAMASI =
  "Önceki günlerin fişinden yapılan iadeler; günün Z'sine girmez. Gelir-gider'de iadenin ayının cirosundan ve KDV'sinden düşülür (cirosu kasadan gelen ayda; ciro elle yazıldıysa düşülmez); nakdi Gün içinde çıkan'da";

export const IADE_DOCS_SHOWN = 20;

/** Belgenin satırları kısaca: "Kot pantolon ×1, Tişört ×2 (hasarlı)" (en çok 4 satır, kalanı "+2") */
function docLines(lines: PosIadeler["docs"][number]["lines"]): string {
  const shown = lines.slice(0, 4).map((l) => `${l.name} ×${l.qty}${l.restock ? "" : " (hasarlı)"}`);
  return lines.length > 4 ? `${shown.join(", ")} +${lines.length - 4}` : shown.join(", ");
}

/** Bir iade belgesinin gösterimi: "R-000001 · 08.12.2026 fişi (Z 41)", tutar ve ayrıntı (neden, süre dışı, satırlar) */
export interface IadeDocView {
  key: string;
  title: string;
  amount: string;
  detail: string;
}

export function iadeDocView(d: PosIadeler["docs"][number], para: ParaBicimi, i = 0): IadeDocView {
  const original = `${dateTR(d.originalDate)} fişi${d.originalZNo !== null ? ` (Z ${d.originalZNo})` : ""}`;
  const detail = [iadeNedenAdi(d.reason), d.late ? "süre dışı" : null, docLines(d.lines) || null].filter(Boolean).join(" · ");
  return { key: `${d.no}:${i}`, title: `${d.no} · ${original}`, amount: para.money(d.total), detail };
}

/**
 * Özet satırları (etiket, değer): belge sayısı ve toplam (ciroya girmez), ödeme yolu başına, KDV oran (ve kod) başına, net
 * ciro ve nakdin kasadan çıktığı
 */
export function iadeSummaryRows(b: PosIadeler, zTotal: number, para: ParaBicimi): [string, string][] {
  const rows: [string, string][] = [["İade belgesi", `${b.count} · ${para.money(b.total)} · ciroya girmez`]];
  for (const p of b.payments) rows.push([`İade · ${p.name}`, `${p.count} · ${para.money(p.amount)}`]);
  for (const v of b.vat) rows.push([vatLabel(v), `matrah ${para.money(v.base)} · KDV ${para.money(v.vat)}`]);
  rows.push(["Net ciro (satış − iade)", para.money(iadeNetCiro(zTotal, b))]);
  if (b.cash > 0) rows.push(["Nakit iade", `${para.money(b.cash)} · kasadan çıktı, olması gerekenden düşüldü`]);
  return rows;
}

/** Listede yazılmayan belge sayısı (fazlası "… N iade belgesi daha"; kasanın kestiği belgeler de) */
export const iadeDocsMore = (b: PosIadeler): number => Math.max(0, b.count - Math.min(b.docs.length, IADE_DOCS_SHOWN));

/** Belgeler bölümünün başlığı */
export const IADE_BELGE_BASLIGI = "İade belgeleri (AsilPOS)";

/**
 * Gün sonu e-postasının (ve gün ayrıntısının) iki bölümü: özet (iadeSummaryRows) ve belge belge (no, asıl fişin günü ve
 * Z no'su, tutar, neden, süre dışı, satırlar). İade yoksa boş. Kasa ekranında aynı bilgi ayrı kartta
 * (src/app/panel/kasa/iade-card.tsx)
 */
export function iadeSections(b: PosIadeler | null | undefined, zTotal: number, para: ParaBicimi): { title: string; rows: [string, string][] }[] {
  if (!iadeVar(b)) return [];
  const docs: [string, string][] = b.docs.slice(0, IADE_DOCS_SHOWN).map((d, i) => {
    const v = iadeDocView(d, para, i);
    return [v.title, [v.amount, v.detail].filter(Boolean).join(" · ")];
  });
  const more = iadeDocsMore(b);
  if (more > 0) docs.push(["…", `${more} iade belgesi daha`]);
  return [
    { title: IADE_OZET_BASLIGI, rows: iadeSummaryRows(b, zTotal, para) },
    ...(docs.length ? [{ title: IADE_BELGE_BASLIGI, rows: docs }] : []),
  ];
}
