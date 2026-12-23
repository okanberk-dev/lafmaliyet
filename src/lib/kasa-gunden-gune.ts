import type { ModposDay, ModposKdvVarsayim } from "@/lib/asilpos/modpos-gunler";
import { CASH_TOLERANCE, gosterilenMobil } from "@/lib/cash-report";
import type { ParaBicimi } from "@/lib/format";
import { addDays, shiftMonth } from "@/lib/reminders";
import { kimlikZorunlu } from "@/lib/sube-tipi";
import { kurus } from "./money";
import type { Dil } from "./dil";
import { kasaRaporuMetin } from "./kasa-raporu-metin";

/**
 * Yöneticinin Kasa raporu › Günden güne kartının ay kuralları (saf; docs/KASA-RAPORU.md › Yönetici;
 * tests/kasa-modpos-gunleri.test.ts): ayın günleri, ay özeti, ay seçicinin ayları ve ModPOS'tan içe aktarılan günlerin
 * metinleri.
 *
 * İçe aktarılmış ModPOS günü (Ayarlar › ModPOS geçmişi ekranı MK4-c'de kalktı, veri durur; docs/ASILPOS.md › Eski kasa geçmişini içe aktarma) yalnız kasa raporu
 * ve kapanmış föyü olmayan günde, salt okunur bilgi satırı olarak çizilir. Ay özetine (Z toplamı, kasa farkı, eksik /
 * fazla, rapor girilen gün) ve ay rakamına GİRMEZ: özet yalnız ayın kasa raporlarından (monthTotals), ay rakamı
 * Satışlar'dan (tillRows; ModPOS'un ay rakamı). İçe aktarılanlar ay başlığında ayrı tek satırdır (importedMonthLine).
 */

/** Günden güne satırının etiketi */
export const importedLabel = (dil: Dil = "tr") => kasaRaporuMetin(dil).kasaGundenGune.eskiKasadanIceAktarildi;
export const IMPORTED_LABEL = importedLabel();

/** Ay özetinin rakamları (yalnız kasa raporlarından) */
export interface CashMonthTotals {
  zTotal: number;
  cash: number;
  card: number;
  /** Diğer'in içindeki mobil para (Kenya'da M-Pesa), gün gün Diğer'i aşmadan; yalnız varsa (Türkiye'de anahtar yok) */
  mobileMoney?: number;
  /** Eksiklerin toplamı (pozitif) ve fazlaların toplamı */
  short: number;
  over: number;
  reported: number;
  days: number;
}

/** Özetin okuduğu rapor alanları */
type TotalsFields = { zTotal: number; cash: number; card: number; other: number; cashDiff: number; mobileMoney?: number | null };

/**
 * Kasa raporunun beklendiği ilk gün (docs/KASA-RAPORU.md › Raporun beklendiği ilk gün); ondan önceki gün "Rapor girilmedi"
 * sayılmaz. Şubenin açılış günü (kütük); AsilPOS kasasında geçiş günü daha sonraysa o. İkisi de boşsa null (sınır yok).
 *
 * `ilkKayit`: kafenin ilk kasa kaydının günü (hiç yoksa null, bilinmiyorsa undefined). Geçiş gününden önce raporu ya da
 * eski kasa kaydı olan (ya da kasası AsilPOS olmayan) kafe eski kasayla çalıştı: sınır yok, açılış günü yazılı olsa da
 * bütün günleri aranır (Tuzla, Marina). Mağazanın ve yurt dışı şubesinin eski kasası olmadı: geçişten önceki kaydı
 * denemedir, sınırı oynatmaz
 */
export function raporBaslangici(
  sube: { openedOn: string | null; country?: string | null; businessType?: string | null } | null | undefined,
  gecisGunu: string | null,
  ilkKayit?: string | null,
): string | null {
  if (!sube) return null;
  const eskiKasa = !kimlikZorunlu(sube) && (ilkKayit === undefined || (ilkKayit !== null && (gecisGunu === null || ilkKayit < gecisGunu)));
  if (eskiKasa) return null;
  if (sube.openedOn === null || gecisGunu === null) return sube.openedOn ?? gecisGunu;
  return sube.openedOn > gecisGunu ? sube.openedOn : gecisGunu;
}

/**
 * Günlerin rapor beklenenleri: başlangıçtan önceki gün yalnız kaydı varsa kalır (raporu, onay bekleyen geç raporu, AsilPOS
 * gün sonu ya da eski kasa kaydı: `kayitli`; ay satırının ve ay bilgisinin saydığı gün listede de olur), eksik gün olarak listelenmez ve sayılmaz. Başlangıç yoksa liste aynen
 */
export function beklenenGunler<D extends { date: string; report: unknown }>(days: readonly D[], baslangic: string | null, kayitli: ReadonlySet<string> = new Set()): D[] {
  return baslangic === null ? [...days] : days.filter((d) => d.date >= baslangic || Boolean(d.report) || kayitli.has(d.date));
}

/** Ayın günleri (en yeni önce): bugünün raporu yoksa bugün listede yok (akşam girilecek) */
export function monthDays<R extends { date: string }>(month: string, today: string, reports: readonly R[]): { date: string; report: R | null }[] {
  const byDate = new Map(reports.map((r) => [r.date, r]));
  const start = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const end = last < today ? last : byDate.has(today) ? today : addDays(today, -1);
  const days: { date: string; report: R | null }[] = [];
  for (let d = end; d >= start; d = addDays(d, -1)) days.push({ date: d, report: byDate.get(d) ?? null });
  return days;
}

/** Ay özeti: yalnız günlerin kasa raporları (içe aktarılan ModPOS günü buraya hiç gelmez) */
export function monthTotals(days: readonly { report: TotalsFields | null }[]): CashMonthTotals {
  const reports = days.flatMap((d) => (d.report ? [d.report] : []));
  const sum = (f: (r: TotalsFields) => number) => kurus(reports.reduce((a, r) => a + f(r), 0));
  const mobil = sum(gosterilenMobil);
  return {
    zTotal: sum((r) => r.zTotal),
    cash: sum((r) => r.cash),
    card: sum((r) => r.card),
    ...(mobil > 0 ? { mobileMoney: mobil } : {}),
    short: sum((r) => (r.cashDiff <= -CASH_TOLERANCE ? -r.cashDiff : 0)),
    over: sum((r) => (r.cashDiff >= CASH_TOLERANCE ? r.cashDiff : 0)),
    reported: reports.length,
    days: days.length,
  };
}

/**
 * Ay seçicinin ayları, en yeni önce: bu aydan şubenin en eski verisinin ayına (kasa raporu, föy ya da içe aktarılan gün;
 * Tuzla'da Temmuz 2026). Veri yoksa yalnız bu ay; açık ay listenin dışındaysa (eski bağlantı) o da eklenir
 */
export function kasaMonthOptions(firstDay: string | null, month: string, today: string): string[] {
  const current = today.slice(0, 7);
  const firstMonth = firstDay && firstDay.slice(0, 7) < current ? firstDay.slice(0, 7) : current;
  const oldest = month < firstMonth ? month : firstMonth;
  const out: string[] = [];
  for (let m = current; m >= oldest; m = shiftMonth(m, -1)) out.push(m);
  return out;
}

/**
 * Ay seçici okunamadığında (şubenin en eski günü okunamadı: `firstDayUnknown`) önceki ay oku sınırsız kalır (seçici
 * gizlenir; önceki aylara yine gidilir). Okunduysa ok listenin başında durur. Önceki ayın YYYY-MM'i ya da null
 */
export function kasaPrevMonth(months: readonly string[], month: string, firstDayUnknown: boolean): string | null {
  const prev = shiftMonth(month, -1);
  return firstDayUnknown || months.includes(prev) ? prev : null;
}

/**
 * Listede içe aktarılan satırı çizilen günler: raporu ve onay bekleyen geç raporu olmayan gün (o gün "Onay bekliyor"
 * satırı çizilir). Ay başlığının satırı (importedMonthLine) da yalnız bunları sayar: sayı listedeki etiketli satırlarla
 * tutar. Aynı gün iki kez çizilmez
 */
export function shownImportedDays<D extends { date: string }>(
  days: readonly { date: string; report: unknown }[],
  latePending: Readonly<Record<string, readonly unknown[] | undefined>>,
  imported: readonly D[],
): D[] {
  const listed = new Set(days.flatMap((d) => (d.report || latePending[d.date]?.length ? [] : [d.date])));
  return imported.filter((d) => listed.has(d.date));
}

/** Ay başlığının ayrı satırı; içe aktarılan gün yoksa null */
export function importedMonthLine(days: readonly Pick<ModposDay, "ciro">[], para: ParaBicimi, dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  if (!days.length) return null;
  const ciro = Math.round(days.reduce((a, d) => a + Math.round(d.ciro * 100), 0)) / 100;
  return soz.kasaGundenGune.eskiKasadanIceAktarilan(days.length, para.money(ciro));
}

/** İçe aktarılan günün satırı: ciro, ödeme türleri, indirim, ödenmez / ikram, fiş, Z no ve KDV dökümü */
export interface ImportedDayView {
  date: string;
  ciro: string;
  /** "nakit … · kart …" */
  payments: string;
  /** Yemek kartı, online, diğer (sıfır olanlar da: döküm eksiksiz) */
  others: string;
  /** İndirim, ödenmez / ikram, fiş, Z no */
  figures: string;
  /**
   * KDV dökümü, oran oran ("KDV: %10 matrah … · KDV …"); ciro yoksa null. Saklanan döküm yoksa ya da ciroyu
   * tutmuyorsa satır varsayımı söyler ("KDV dökümü yok (%10 sayıldı): matrah … · KDV …"): ModPOS'un dökümü sanılmasın
   */
  kdv: string | null;
}

/** Varsayılan KDV satırının başı */
const KDV_VARSAYIM = (soz: typeof kasaRaporuMetin.tr): Record<Exclude<ModposKdvVarsayim, null>, string> => ({
  yok: soz.kasaGundenGune.kdvDokumuYok,
  tutmuyor: soz.kasaGundenGune.kdvDokumuCiroyuTutmuyor,
});

export function importedDayView(d: ModposDay & { kdvVarsayim?: ModposKdvVarsayim }, para: ParaBicimi, dil: Dil = "tr"): ImportedDayView {
  const soz = kasaRaporuMetin(dil);
  // Panel ödenmezle ikramı tek tutar tutar (ucun kuralı: hepsi `odenmez`'e, `ikram` 0)
  const off = d.ikram > 0 ? soz.kasaGundenGune.odenmezIkram(para.money(d.odenmez), para.money(d.ikram)) : soz.kasaGundenGune.odenmezIkram2(para.money(d.odenmez));
  return {
    date: d.date,
    ciro: para.money(d.ciro),
    payments: soz.kasaGundenGune.nakitKart(para.money(d.nakit), para.money(d.kart)),
    others: soz.kasaGundenGune.yemekKartiOnlineDiger(para.money(d.yemek), para.money(d.online), para.money(d.diger)),
    figures: [soz.kasaGundenGune.indirim(d.indirim === null ? soz.kasaGundenGune.bilinmiyor : para.money(d.indirim)), off, soz.kasaGundenGune.fis(d.fis), soz.kasaGundenGune.zNo(d.zNo ?? soz.kasaGundenGune.yok)].join(" · "),
    kdv: !d.kdv.length
      ? null
      : d.kdvVarsayim
        ? soz.kasaGundenGune.sayildi(KDV_VARSAYIM(soz)[d.kdvVarsayim], d.kdv.map((k) => `%${k.rate}`).join(", "), d.kdv.map((k) => soz.kasaGundenGune.matrahKdv(para.money(k.base), para.money(k.vat))).join(" · "))
        : soz.kasaGundenGune.kdv(d.kdv.map((k) => soz.kasaGundenGune.matrahKdv2(k.rate, para.money(k.base), para.money(k.vat))).join(" · ")),
  };
}
