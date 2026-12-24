import type { ParaBicimi } from "@/lib/format";

import type { TillRow } from "../cash-month";

import { posDaySchema, type PosIadeler } from "./day";
import { kurus } from "../money";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { raporMetni } from "@/lib/rapor-metni-metin";
import { gunSonuMetin } from "./gun-sonu-metin";
import { asilposKasaMetin } from "./kasa-metin";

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
export const iadelerOkunamadiText = (dil: Dil = "tr") => asilposKasaMetin(dil).iadeler.asilposOncekiGunIadeleri;
export const IADELER_OKUNAMADI_TEXT = iadelerOkunamadiText();

/**
 * Gün sonu e-postasının (yalnız yönetici) satırları: cümle ve kasanın kendi olması gerekeni (biliniyorsa; fark ondan
 * okunur)
 */
export function iadelerOkunamadiRows(expectedCash: number | null | undefined, para: ParaBicimi, dil: Dil = "tr"): [string, string][] {
  const soz = gunSonuMetin(dil).iade;
  return [
    [soz.durum, iadelerOkunamadiText(dil)],
    ...(expectedCash === null || expectedCash === undefined ? [] : ([[soz.olmasiGereken, para.money(expectedCash)]] as [string, string][])),
  ];
}

/** E-postadaki bölümün başlığı */
export const iadelerOkunamadiBasligi = (dil: Dil = "tr") => asilposKasaMetin(dil).iadeler.oncekiGunIadeleriOkunamadi;
export const IADELER_OKUNAMADI_BASLIGI = iadelerOkunamadiBasligi();

/** Neden kodunun adı (kasanın sabit listesi; AsilPOS deposu shared/iade.ts IADE_NEDEN_ADLARI ile aynı) */
export const iadeNedenAdlari = (dil: Dil = "tr"): Record<string, string> => {
  const m = asilposKasaMetin(dil);
  return {
    kusurlu: m.iadeler.kusurlu,
    beden: m.iadeler.bedenEbatYaDa,
    vazgecti: m.iadeler.musteriVazgecti,
    yanlis: m.iadeler.yanlisUrun,
    diger: m.iadeler.diger,
  };
};
export const IADE_NEDEN_ADLARI = iadeNedenAdlari();

/** Nedenin adı; tanınmayan kod olduğu gibi */
export const iadeNedenAdi = (code: string, dil: Dil = "tr"): string => iadeNedenAdlari(dil)[code] ?? code;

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
const vatLabel = (v: PosIadeler["vat"][number], dil: Dil = "tr") => {
  const m = asilposKasaMetin(dil);
  return m.iadeler.kdv(v.code ? `${v.code} ` : "", v.rate);
};

/**
 * Kasa raporu metninin "Önceki gün iadeleri" bölümü (WhatsApp ve e-posta; Z bölümünden sonra). Kasanın metniyle
 * (AsilPOS deposu shared/kasa-raporu-metni.ts `iadeBlock`) bayt bayt aynı satırlar: belge sayısı ve toplam, ödeme yolu
 * başına, KDV oran (ve kod) başına matrah ve KDV, net ciro. İade yoksa boş
 */
export function iadeTextLines(b: IadeOzeti | null | undefined, zTotal: number, para: ParaBicimi, dil: Dil = "tr"): string[] {
  if (!iadeVar(b)) return [];
  const soz = raporMetni(dil).iade;
  const out = [soz.baslik, soz.belge(b.count, para.money(b.total))];
  for (const p of b.payments) out.push(`• ${p.name}: ${para.money(p.amount)}`);
  for (const v of b.vat) out.push(soz.kdv(vatLabel(v, dil), para.money(v.base), para.money(v.vat)));
  out.push(soz.net(para.money(iadeNetCiro(zTotal, b))));
  return out;
}

/** Gün ekranının özet bölümünün başlığı (gün sonu e-postası, WhatsApp düzenindeki bölüm varken bunu yinelemez) */
export const iadeOzetBasligi = (dil: Dil = "tr") => asilposKasaMetin(dil).iadeler.oncekiGunIadeleriAsilpos;
export const IADE_OZET_BASLIGI = iadeOzetBasligi();

/** Gün ekranında satır satır yazılan en çok iade belgesi (fazlası tek satırda sayılır) */
/**
 * Kasa raporu ekranındaki "Önceki gün iadeleri" kartının açıklaması. Gelir-gider iadeyi yalnız cirosu kasadan gelen ayda
 * düşer (`engine.ts` `iadeOf`: ciro elle devralındıysa ya da kasa raporları ay ortasında başladıysa düşmez); muhasebe
 * paketinin notuyla (`IADE_PACKAGE_NOTE`) aynı koşul
 */
export const iadeKartiAciklamasi = (dil: Dil = "tr") => asilposKasaMetin(dil).iadeler.oncekiGunlerinFisindenYapilan;
export const IADE_KARTI_ACIKLAMASI = iadeKartiAciklamasi();

export const IADE_DOCS_SHOWN = 20;

/** Belgenin satırları kısaca: "Kot pantolon ×1, Tişört ×2 (hasarlı)" (en çok 4 satır, kalanı "+2") */
function docLines(lines: PosIadeler["docs"][number]["lines"], dil: Dil = "tr"): string {
  const m = asilposKasaMetin(dil);
  const shown = lines.slice(0, 4).map((l) => `${l.name} ×${l.qty}${l.restock ? "" : m.iadeler.hasarli}`);
  return lines.length > 4 ? `${shown.join(", ")} +${lines.length - 4}` : shown.join(", ");
}

/** Bir iade belgesinin gösterimi: "R-000001 · 08.12.2026 fişi (Z 41)", tutar ve ayrıntı (neden, süre dışı, satırlar) */
export interface IadeDocView {
  key: string;
  title: string;
  amount: string;
  detail: string;
}

export function iadeDocView(d: PosIadeler["docs"][number], para: ParaBicimi, i = 0, dil: Dil = "tr"): IadeDocView {
  const m = asilposKasaMetin(dil);
  const { tarih: dateTR } = ortakBicim(dil);
  const original = m.iadeler.fisi(dateTR(d.originalDate), d.originalZNo !== null ? ` (Z ${d.originalZNo})` : "");
  const detail = [iadeNedenAdi(d.reason, dil), d.late ? m.iadeler.sureDisi : null, docLines(d.lines, dil) || null].filter(Boolean).join(" · ");
  return { key: `${d.no}:${i}`, title: `${d.no} · ${original}`, amount: para.money(d.total), detail };
}

/**
 * Özet satırları (etiket, değer): belge sayısı ve toplam (ciroya girmez), ödeme yolu başına, KDV oran (ve kod) başına, net
 * ciro ve nakdin kasadan çıktığı
 */
export function iadeSummaryRows(b: PosIadeler, zTotal: number, para: ParaBicimi, dil: Dil = "tr"): [string, string][] {
  const m = asilposKasaMetin(dil);
  const rows: [string, string][] = [[m.iadeler.iadeBelgesi, m.iadeler.ciroyaGirmez(b.count, para.money(b.total))]];
  for (const p of b.payments) rows.push([m.iadeler.iade(p.name), `${p.count} · ${para.money(p.amount)}`]);
  for (const v of b.vat) rows.push([vatLabel(v, dil), m.iadeler.matrahKdv(para.money(v.base), para.money(v.vat))]);
  rows.push([m.iadeler.netCiroSatisIade, para.money(iadeNetCiro(zTotal, b))]);
  if (b.cash > 0) rows.push([m.iadeler.nakitIade, m.iadeler.kasadanCiktiOlmasiGerekenden(para.money(b.cash))]);
  return rows;
}

/** Listede yazılmayan belge sayısı (fazlası "… N iade belgesi daha"; kasanın kestiği belgeler de) */
export const iadeDocsMore = (b: PosIadeler): number => Math.max(0, b.count - Math.min(b.docs.length, IADE_DOCS_SHOWN));

/** Belgeler bölümünün başlığı */
export const iadeBelgeBasligi = (dil: Dil = "tr") => asilposKasaMetin(dil).iadeler.iadeBelgeleriAsilpos;
export const IADE_BELGE_BASLIGI = iadeBelgeBasligi();

/**
 * Gün sonu e-postasının (ve gün ayrıntısının) iki bölümü: özet (iadeSummaryRows) ve belge belge (no, asıl fişin günü ve
 * Z no'su, tutar, neden, süre dışı, satırlar). İade yoksa boş. Kasa ekranında aynı bilgi ayrı kartta
 * (src/app/panel/kasa/iade-card.tsx)
 */
export function iadeSections(b: PosIadeler | null | undefined, zTotal: number, para: ParaBicimi, dil: Dil = "tr"): { title: string; rows: [string, string][] }[] {
  const m = asilposKasaMetin(dil);
  if (!iadeVar(b)) return [];
  const docs: [string, string][] = b.docs.slice(0, IADE_DOCS_SHOWN).map((d, i) => {
    const v = iadeDocView(d, para, i, dil);
    return [v.title, [v.amount, v.detail].filter(Boolean).join(" · ")];
  });
  const more = iadeDocsMore(b);
  if (more > 0) docs.push(["…", m.iadeler.iadeBelgesiDaha(more)]);
  return [
    { title: iadeOzetBasligi(dil), rows: iadeSummaryRows(b, zTotal, para, dil) },
    ...(docs.length ? [{ title: iadeBelgeBasligi(dil), rows: docs }] : []),
  ];
}
