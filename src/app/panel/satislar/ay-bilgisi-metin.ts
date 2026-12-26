/**
 * Satışlar'ın ay bilgisi formunun metinleri (sales-client.tsx › MonthInfoForm, sales-logic.ts), iki dilde. Form kafeyle
 * ortaktır: yalnız mağazanın Satışlar'ı dil kökü içinde çizer (magaza-satislari.tsx), kafede Türkçe kalır. İngilizcesi
 * mağazanın satış metinleriyle aynı sözleri kullanır (src/lib/perakende/satislar-metin.ts: revenue, typed in)
 */

import type { TillMonth } from "@/lib/calc/types";
import { MONTH_NAMES } from "@/lib/constants";
import { hataKalibiKaydet, hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";
import { ORTAK_EN } from "@/lib/dil/ortak-bicim";

const gunEN = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export const ayBilgisiMetin = katalog("ay bilgisi formu", {
  tr: {
    baslik: (ay: string) => `${ay} bilgileri`,
    aciklama: "Kasa raporlarından kendiliğinden dolar; Gelir-gider bu ciroyu kullanır.",
    kasaRaporunaGit: "Kasa raporuna git",
    raporlar: (gun: string, foy: string | null, son: string) =>
      `Kasa raporları: ${gun} gün raporlu${foy ? `, ${foy} gün eski kasa kaydından` : ""} (son: ${son}). Boş bıraktığınız alanlar her raporla kendiliğinden dolar.`,
    ciro: (simge: string) => `POS ciro, KDV dahil (${simge})`,
    ciroIpucu: "İndirimler düşülmüş, ödenmezler hariç",
    acikGun: "Açık gün sayısı",
    acikGunIpucu:
      "Sabit giderler açık gün ÷ ayın gün sayısıyla bölünür; süren ayda ay sonu tahmini de bu sayıyla yapılır. Boşsa kasa raporu olan gün sayılır; o aylarda kapalı bir gün kirayı ve maaşı düşürmez.",
    tumAy: (gun: number) => `Tüm ay (${gun})`,
    buguneKadar: "bugüne kadar",
    ornek: (gun: number) => `ör. ${gun}`,
    indirim: (simge: string) => `Yönetici indirimleri (${simge})`,
    kdvDahil: "KDV dahil",
    odenmez: (simge: string) => `Ödenmez / ikram (${simge})`,
    odenmezIpucu: "Ciro dışı: malzemesi harcanan, geliri olmayan satışlar",
    odenmezIpucuMagaza: "Ciro dışı: geliri olmayan satışlar",
    not: "Not",
    elle: "Elle",
    kasadan: "Kasadan",
    kasadakiniKullan: "Kasadakini kullan",
    kasaKutusu: "Kasa raporlarından; değiştirmek için dokunun",
    sayiGirin: "Sayı girin",
    tutarlariKontrol: "Tutarları kontrol edin (ör. 429.698 ya da 11.997,50)",
    tutarli: "Tutarlı",
    kontrolEdin: "Kontrol edin",
    fark: (o: { donem: string | null; liste: string; indirim: string; net: string; fark: string }) =>
      `: ürün listesi${o.donem ? ` (${o.donem})` : ""} ${o.liste} − indirim ${o.indirim} = ${o.net} · ${o.donem ? `${o.donem} POS cirosu` : "POS cirosu"} ile fark ${o.fark}`,
    kaydedilmemis: "Kaydedilmemiş değişiklik var",
    kaydet: "Kaydet",
    kaydediliyor: "Kaydediliyor…",
    // Açık gün (sales-logic.ts)
    tamSayi: "Tam sayı girin",
    enFazla: (gun: number, ay: string) => `En fazla ${gun} gün (${ay} ${gun} gün çeker)`,
    devamEden: (gun: number) => `Devam eden ay: bugüne kadar açık olunan gün (ay ${gun} gün)`,
    ceker: (ay: string, gun: number) => `${ay} ${gun} gün çeker`,
    tumAyAcik: (gun: number) => `Tüm ay açık (${gun}/${gun} gün)`,
    suruyor: (n: number, gun: number) => `Ay sürüyor: ${n}/${gun} gün (tahmin bu sayıyla)`,
    gider: (n: number, gun: number, oran: string) => `${n}/${gun} gün · sabit gider oranı ${oran}`,
    // Kaydedildi bildirimi
    kaydedildi: "Ay bilgileri kaydedildi",
    elleKalmadi: "Elle yazılan kalmadı; boş alanlar kasa raporlarından gelir.",
    bosaltildi: "Ay bilgileri boşaltıldı",
    kayitKalmadi: (ay: string) => `${ay} için kayıtlı bilgi kalmadı.`,
    // Kasanın açıklaması
    gun: (n: string) => `${n} gün`,
    girildi: (n: number, toplam: number) => `${n} / ${toplam} günde girildi`,
    kaynakGun: (rapor: number, asilpos: number, foy: number) => `${rapor} gün${asilpos ? ` + AsilPOS'tan ${asilpos} gün` : ""}${foy ? ` + eski kasa kaydından ${foy} gün` : ""}`,
    foyGun: (n: number) => `${n} gün`,
    dusuldu: (tutar: string) => ` Ödenmez / ikram ${tutar} Z toplamından düşüldü.`,
    kaynak: (foy: boolean, gunler: string, dusulen: string) => `${foy ? "Eski kasa kaydından" : "Kasa raporlarından"} (${gunler}).${dusulen} Değiştirmek için dokunun.`,
    elleGirildi: (deger: string) => `Elle girildi · kasada ${deger}`,
    bosBirak: (deger: string) => `Boş bırakırsanız kasadaki kullanılır (${deger})`,
  },
  en: {
    baslik: (ay) => `${ay} details`,
    aciklama: "Filled in from the cash reports; Income and expenses uses this revenue.",
    kasaRaporunaGit: "Go to the cash report",
    raporlar: (gun, foy, son) =>
      `Cash reports: ${gun === "1" ? "1 day" : `${gun} days`} reported${foy ? `, ${foy === "1" ? "1 day" : `${foy} days`} from the old till record` : ""} (last: ${son}). Fields you leave empty are filled in by each report.`,
    ciro: (simge) => `Till revenue, incl. VAT (${simge})`,
    ciroIpucu: "After discounts, not counting no charge / comp",
    acikGun: "Open days",
    acikGunIpucu:
      "Fixed costs are shared out by open days ÷ days in the month; in the current month the month-end forecast uses this number too. If it is empty, the days with a cash report are counted; in those months a closed day does not lower the rent or salaries.",
    tumAy: (gun) => `Whole month (${gun})`,
    buguneKadar: "up to today",
    ornek: (gun) => `e.g. ${gun}`,
    indirim: (simge) => `Admin discounts (${simge})`,
    kdvDahil: "Incl. VAT",
    odenmez: (simge) => `No charge / comp (${simge})`,
    odenmezIpucu: "Not in revenue: items given out that brought in no money",
    odenmezIpucuMagaza: "Not in revenue: items given out that brought in no money",
    not: "Note",
    elle: "Typed in",
    kasadan: "From the till",
    kasadakiniKullan: "Use the till’s figure",
    kasaKutusu: "From the cash reports; tap to change",
    sayiGirin: "Enter a number, with a dot for decimals (e.g. 1250.50)",
    tutarlariKontrol: "Check the amounts (e.g. 412,350 or 1,250.50)",
    tutarli: "Adds up",
    kontrolEdin: "Please check",
    fark: (o) =>
      `: product list${o.donem ? ` (${o.donem})` : ""} ${o.liste} − discounts ${o.indirim} = ${o.net} · difference from the ${o.donem ? `${o.donem} till revenue` : "till revenue"} ${o.fark}`,
    kaydedilmemis: "You have unsaved changes",
    kaydet: "Save",
    kaydediliyor: "Saving…",
    tamSayi: "Enter a whole number",
    enFazla: (gun, ay) => `${gun} days at most (${ay} has ${gun} days)`,
    devamEden: (gun) => `Current month: days open up to today (the month has ${gun} days)`,
    ceker: (ay, gun) => `${ay} has ${gun} days`,
    tumAyAcik: (gun) => `Open all month (${gun}/${gun} days)`,
    suruyor: (n, gun) => `Month in progress: ${n}/${gun} days (used for the forecast)`,
    gider: (n, gun, oran) => `${n}/${gun} days · share of fixed costs ${oran}`,
    kaydedildi: "Month details saved",
    elleKalmadi: "Nothing typed in is left; empty fields come from the cash reports.",
    bosaltildi: "Month details cleared",
    kayitKalmadi: (ay) => `No details are saved for ${ay}.`,
    gun: (n) => (n === "1" ? "1 day" : `${n} days`),
    girildi: (n, toplam) => `entered on ${n} of ${gunEN(toplam)}`,
    kaynakGun: (rapor, asilpos, foy) => `${gunEN(rapor)}${asilpos ? ` + ${gunEN(asilpos)} from AsilPOS` : ""}${foy ? ` + ${gunEN(foy)} from the old till record` : ""}`,
    foyGun: gunEN,
    dusuldu: (tutar) => ` No charge / comp of ${tutar} was taken off the Z total.`,
    kaynak: (foy, gunler, dusulen) => `${foy ? "From the old till record" : "From the cash reports"} (${gunler}).${dusulen} Tap to change.`,
    elleGirildi: (deger) => `Typed in · the till has ${deger}`,
    bosBirak: (deger) => `Leave it empty to use the till’s figure (${deger})`,
  },
});

/** Süren ayda listenin günleri: "1–15 November" (Türkçesi listDaysText) */
export const listeGunleriEN = (from: string, through: string) => `${Number(from.slice(8, 10))}–${ORTAK_EN.uzunTarih(through).replace(/ \d{4}$/, "")}`;

const gunlerEN = (gunler: readonly string[], bekleyen: readonly string[] = []) =>
  gunler
    .slice(0, 5)
    .map((g) => `${ORTAK_EN.uzunTarih(g).replace(/ \d{4}$/, "")}${bekleyen.includes(g) ? " (waiting for approval)" : ""}`)
    .join(", ") + (gunler.length > 5 ? ` and ${gunler.length - 5} more` : "");

/** Ayın kasa raporlarının durum satırı, İngilizcesi; Türkçesi kasa raporunun cümleleridir (cash-month.ts › missingSentence, partialSentence) */
export function ayDurumuEN(t: Pick<TillMonth, "missing" | "pending" | "closed" | "asilpos" | "modpos" | "partialFrom">): string {
  if (t.partialFrom) return `Cash reports started on ${ORTAK_EN.uzunTarih(t.partialFrom)}; for this month type in the revenue, open days, discounts and no charge / comp.`;
  const cumleler: string[] = [];
  if (t.missing.length) {
    const sayilan = t.missing.filter((g) => t.asilpos?.includes(g) || t.modpos?.includes(g)).length;
    cumleler.push(
      `No report for ${gunEN(t.missing.length)}: ${gunlerEN(t.missing, t.pending)}.`,
      ...(sayilan ? [`Revenue for ${gunEN(sayilan)} was counted from the till’s end of day.`] : []),
      ...(sayilan < t.missing.length ? [`If the store was open on ${sayilan ? "the others" : "those days"}, revenue and open days are too low.`] : []),
    );
  }
  if (t.closed?.length) cumleler.push(`${gunEN(t.closed.length)} marked closed: ${gunlerEN(t.closed)}.`);
  return cumleler.join(" ");
}

/** Kaydın retleri (src/server/actions/sales.ts › saveMonthInfo) */
export const ayBilgisiHata = katalog("ay bilgisi hataları", {
  tr: {
    gunTamSayi: "Açık gün tam sayı olmalı",
    gunNegatif: "Açık gün negatif olamaz",
    ciroNegatif: "Ciro negatif olamaz",
    indirimNegatif: "İndirim negatif olamaz",
    odenmezNegatif: "Ödenmez tutarı negatif olamaz",
    kurussuz: "Bu şubenin para biriminde küsurat yok: tutarı tam yazın",
  },
  en: {
    gunTamSayi: "Open days must be a whole number",
    gunNegatif: "Open days can’t be negative",
    ciroNegatif: "Revenue can’t be negative",
    indirimNegatif: "Discounts can’t be negative",
    odenmezNegatif: "No charge / comp can’t be negative",
    kurussuz: "This branch’s currency has no decimals: enter a whole amount",
  },
});
hatalariKaydet(ayBilgisiHata);

const AY = `(${MONTH_NAMES.join("|")}) (\\d{4})`;
const ayEN = (ad: string, yil: string) => ORTAK_EN.monthLabel(`${yil}-${String((MONTH_NAMES as readonly string[]).indexOf(ad) + 1).padStart(2, "0")}`);
// Türkçeleri: src/lib/closed-period.ts › lockRefusal, src/server/actions/sales.ts
const KAPALI = new RegExp(`^${AY} dönemi kapalı;`);
const FAZLA = new RegExp(`^En fazla (\\d+) gün \\(${AY} `);

/** İçinde ay adı geçen iki ret: ayın adı da çevrilir */
hataKalibiKaydet({
  en: (metin) => {
    const k = KAPALI.exec(metin);
    if (k) return `${ayEN(k[1], k[2])} is closed; its records can’t be changed. To change them, reopen the period in Settings › Period closing.`;
    const f = FAZLA.exec(metin);
    return f ? ayBilgisiMetin.en.enFazla(Number(f[1]), ayEN(f[2], f[3])) : null;
  },
  ingilizceMi: (metin) => /^[A-Z][a-z]+ \d{4} is closed; its records /.test(metin) || /^\d+ days at most \([A-Z][a-z]+ \d{4} /.test(metin),
});
