import type { Dil } from "./dil";
import { katalog } from "./dil/katalog";

/**
 * Ödemeler'in ortak sözleri (src/lib/reminders.ts, src/lib/cari/upcoming.ts): türler, tekrarlar, zaman grupları, şablon
 * kartlarının adları, muhtasar seçimi ve kalemlerin ayrıntı satırı. Şablonun BAŞLIĞI ve notu burada yok: onlar kaydın
 * içine yazılır, vergi hatırlatıcısı başlığından tanınır, iki dilde de Türkçe kalır (docs/DIL.md, 'Veri kalan').
 */
export const odemelerOrtakMetin = katalog("ödemeler (ortak)", {
  tr: {
    tur: { odeme: "Ödeme", vergi: "Vergi / SGK", kira: "Kira", maas: "Maaş", fatura: "Fatura", diger: "Diğer" },
    rol: { muhtasar: "Muhtasar", kira_stopaji: "Kira stopajı", degil: "Hiçbiri" },
    tekrar: { none: "Bir kez", weekly: "Her hafta", monthly: "Her ay", quarterly: "Üç ayda bir", yearly: "Her yıl" },
    grup: { overdue: "Gecikti", today: "Bugün", week: "Bu hafta", month: "Bu ay", later: "Daha sonra" },
    sablon: {
      kdv: "KDV",
      kdv2: "KDV-2",
      muhtasar: "Muhtasar",
      sgk: "SGK",
      gecici: "Geçici vergi",
      gelir1: "Gelir vergisi 1. taksit",
      gelir2: "Gelir vergisi 2. taksit",
      maas: "Maaş",
      kira: "Kira",
      abonelik: "Abonelik",
      kv: "Kurumlar vergisi",
      ctv1: "ÇTV 1. taksit",
      ctv2: "ÇTV 2. taksit",
      ilan: "İlan-reklam",
    },
    faturaNo: (no: string) => `Fatura ${no}`,
    odenmemisFatura: "Ödenmemiş fatura",
    vadeTahmini: (gun: number) => `vade tahmini (${gun} gün)`,
    faturaBekleniyor: "Fatura bekleniyor",
    eskiBorc: "Eski borç",
    faturasizAlim: "Faturasız alım",
    alim: "alım",
    faturasiOlabilir: (alimlar: string) => `Faturasız alımın faturası olabilir${alimlar ? ` (${alimlar})` : ""}`,
    kasadanOdenmis: (gun: string, teslim: boolean, yer: string, tutar: string) => `Kasadan ödenmiş olabilir: ${gun} ${teslim ? "Teslim" : "Alışveriş"} · ${yer} ${tutar}`,
    ozet: {
      hatirlatma: (n: number) => `${n} hatırlatma`,
      yeniFatura: (n: number) => `${n} yeni fatura`,
      fiyatOnayi: (n: number) => `${n} fiyat onayı`,
      zam: (n: number) => `${n} zam`,
      esitleme: "Paraşüt eşitleme hatası",
      sistem: (n: number) => `${n} sistem uyarısı`,
      digerBolumler: (n: number) => `${n} bölüm daha`,
    },
    donem: { aylik: "aylık", haftalik: "haftalık", yillik: "yıllık", gunluk: "günlük" },
    kdvDahil: (oran: number) => ` (%${oran} KDV dahil)`,
    stopajDusuldu: (oran: number) => ` (stopaj %${oran} düşüldü, muhtasarda)`,
    donemiDegisiyor: (ay: string) => `${ay} itibarıyla dönemi değişiyor: tutar yazılmaz, nakit planı Giderler'deki tutarı izler`,
    tutarYazilmaz: "Tutar yazılmaz",
    tutariDegisiyor: (ay: string) => `${ay} itibarıyla değişiyor: hatırlatıcı yeni tutarı izler`,
    rolAnlami: {
      muhtasar: "Muhtasarın tamamı: muhasebecinin tahakkuk fişindeki toplam, kira stopajı dahil.",
      kira_stopaji: "Muhtasarın içindeki kira stopajı: aynı ay tutarlı muhtasar da varsa nakit planı onu muhtasardan düşer.",
      degil: "Muhtasar sayılmaz.",
    },
    rolBaslikBaska: "Başlıktan: muhtasarla ödenen başka bir stopaj (toplam ya da kira stopajı değil). Seçmezseniz böyle sayılır.",
    rolSecildi: "Seçildi; başlık değişse de kalır.",
    rolBasliktan: "Başlıktan bulundu; seçerseniz saklanır.",
    sabitGiderlerden: "Sabit giderlerden",
    ertelendi: (gun: string) => `Ertelendi · asıl tarih ${gun}`,
    sabitGiderBitti: (ad: string, bitis: string, donem: string, tutar: string) => `${ad}: sabit gider ${bitis} ayında bitti; hatırlatıcı ${donem} döneminde hâlâ ${tutar}`,
    sabitGiderFarkli: (ad: string, donem: string, sabit: string, tutar: string) => `${ad}: ${donem} döneminde sabit giderde ${sabit} (KDV dahil); hatırlatıcıda ${tutar}`,
  },
  en: {
    tur: { odeme: "Payment", vergi: "Tax / SGK", kira: "Rent", maas: "Salary", fatura: "Invoice", diger: "Other" },
    rol: { muhtasar: "Withholding return", kira_stopaji: "Rent withholding tax", degil: "Neither" },
    tekrar: { none: "Once", weekly: "Every week", monthly: "Every month", quarterly: "Every three months", yearly: "Every year" },
    grup: { overdue: "Overdue", today: "Today", week: "This week", month: "This month", later: "Later" },
    sablon: {
      kdv: "VAT (KDV)",
      kdv2: "VAT 2 (KDV-2)",
      muhtasar: "Withholding return",
      sgk: "SGK",
      gecici: "Provisional tax",
      gelir1: "Income tax, 1st instalment",
      gelir2: "Income tax, 2nd instalment",
      maas: "Salary",
      kira: "Rent",
      abonelik: "Subscription",
      kv: "Corporate tax",
      ctv1: "Environmental tax, 1st instalment",
      ctv2: "Environmental tax, 2nd instalment",
      ilan: "Signage tax",
    },
    faturaNo: (no) => `Invoice ${no}`,
    odenmemisFatura: "Unpaid invoice",
    vadeTahmini: (gun) => `estimated due date (${gun} ${gun === 1 ? "day" : "days"})`,
    faturaBekleniyor: "Waiting for the invoice",
    eskiBorc: "Old debt",
    faturasizAlim: "Purchase without an invoice",
    alim: "purchase",
    faturasiOlabilir: (alimlar) => `May be the invoice of a purchase entered without one${alimlar ? ` (${alimlar})` : ""}`,
    kasadanOdenmis: (gun, teslim, yer, tutar) => `May have been paid from the till: ${gun} ${teslim ? "Handover" : "Purchase"} · ${yer} ${tutar}`,
    ozet: {
      hatirlatma: (n) => `${n} ${n === 1 ? "reminder" : "reminders"}`,
      yeniFatura: (n) => `${n} new ${n === 1 ? "invoice" : "invoices"}`,
      fiyatOnayi: (n) => `${n} ${n === 1 ? "price approval" : "price approvals"}`,
      zam: (n) => `${n} ${n === 1 ? "price rise" : "price rises"}`,
      esitleme: "Paraşüt sync error",
      sistem: (n) => `${n} ${n === 1 ? "system alert" : "system alerts"}`,
      digerBolumler: (n) => `${n} other ${n === 1 ? "section" : "sections"}`,
    },
    donem: { aylik: "monthly", haftalik: "weekly", yillik: "yearly", gunluk: "daily" },
    kdvDahil: (oran) => ` (incl. ${oran}% VAT)`,
    stopajDusuldu: (oran) => ` (${oran}% withholding tax taken off, paid with the withholding return)`,
    donemiDegisiyor: (ay) => `its period changes from ${ay}: no amount is written, the cash plan follows the amount in Expenses`,
    tutarYazilmaz: "No amount is written",
    tutariDegisiyor: (ay) => `it changes from ${ay}: the reminder follows the new amount`,
    rolAnlami: {
      muhtasar: "The whole withholding return: the total on the accountant’s assessment slip, rent withholding tax included.",
      kira_stopaji: "The rent withholding tax inside the withholding return: if a return with an amount exists in the same month, the cash plan takes this off it.",
      degil: "Not counted as the withholding return.",
    },
    rolBaslikBaska: "From the title: another withholding tax paid with the return (neither the total nor the rent part). It is counted this way unless you choose.",
    rolSecildi: "Chosen; it stays even if the title changes.",
    rolBasliktan: "Found from the title; it is saved if you choose it.",
    sabitGiderlerden: "From fixed expenses",
    ertelendi: (gun) => `Postponed · original date ${gun}`,
    sabitGiderBitti: (ad, bitis, donem, tutar) => `${ad}: the fixed expense ended in ${bitis}; the reminder still has ${tutar} for ${donem}`,
    sabitGiderFarkli: (ad, donem, sabit, tutar) => `${ad}: the fixed expense is ${sabit} (incl. VAT) for ${donem}; the reminder has ${tutar}`,
  },
});

const ERTELENDI = /^Ertelendi · asıl tarih (\d{2}\.\d{2}\.\d{4})/;

/**
 * Panelin kendi yazdığı notlar (sabit giderden açılan, ertelenen) kayıtta Türkçe durur ve kurallar onlardan tanır; ekranda
 * kişinin diliyle gösterilir. Kişinin yazdığı not olduğu gibi kalır.
 */
export function kayitliNot(not: string, dil: Dil = "tr"): string {
  if (dil !== "en") return not;
  const m = odemelerOrtakMetin(dil);
  const tr = odemelerOrtakMetin.tr;
  const ertelenen = ERTELENDI.exec(not);
  if (ertelenen) {
    const kalan = not.slice(ertelenen[0].length);
    return m.ertelendi(ertelenen[1]) + (kalan.startsWith(" · ") ? ` · ${kayitliNot(kalan.slice(3), dil)}` : kalan);
  }
  return not.startsWith(tr.sabitGiderlerden) ? m.sabitGiderlerden + not.slice(tr.sabitGiderlerden.length) : not;
}
