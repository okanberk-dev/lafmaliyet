/**
 * Nakit planının kitaplık metinleri (src/lib/cash-plan.ts, cash-plan-branch.ts): plan satırlarının başlığı ve açıklaması,
 * "Tahmine katılanlar" ve "Nasıl hesaplandı" notları. Sayı ve tarihler çağıranın dilinde yazılmış gelir; yüzdenin
 * işaretini metin koyar (docs/DIL.md)
 */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";
import { num } from "@/lib/format";

export const nakitOrtakMetin = katalog("nakit planı ortak", {
  tr: {
    hafta: (i: number) => (i === 0 ? "Bu hafta" : i === 1 ? "Gelecek hafta" : `${i + 1}. hafta`),
    tahmini: "tahmini",
    firmaVergiNotu: "Vergi ve SGK ödemeleri firma geneli: Tümü'de görünür",
    stopajli: (ad: string, brut: string, oran: string, odenen: string) => `${ad} ${brut} brüt · stopaj %${oran} ödemeden kesildi · ödenen ${odenen}`,
    cariTuru: { fatura: "fatura bekleniyor", devir: "eski borç", alim: "faturasız alım" },
    // Satırın açıklaması
    giderBitti: (ay: string, tutar: string) => `Sabit gider ${ay} ayında bitti; plan hatırlatıcıdaki ${tutar} tutarını sayar, ödeme bittiyse Ödemeler'de kapatın`,
    gideriIzler: (ay: string) => `Sabit giderdeki ${ay} tutarı (KDV dahil); hatırlatıcı gideri izler`,
    giderFarkli: (ay: string, sabit: string, tutar: string) => `Sabit giderde ${ay} tutarı ${sabit} (KDV dahil); plan hatırlatıcıdaki ${tutar} tutarını sayar, Ödemeler'de güncelleyin`,
    harcamaTutari: "Aylık harcamalar'daki tutar",
    sabitTutar: (cevrildi: boolean, kdv: string | null, stopaj: string | null) =>
      `Sabit giderdeki tutar${cevrildi ? ", hatırlatıcının dönemine çevrildi" : ""}${kdv ? ` + %${kdv} KDV` : ""}${stopaj ? `; ${stopaj}` : ""}`,
    kiraStopaji: (kira: string, tutar: string) => `Kira stopajı (${kira}) Ödemeler'de ayrı satırda; burada düşüldü (hatırlatıcıdaki tutar ${tutar}).`,
    sabitYayildi: (kdv: boolean, kalemler: string, stopaj: string) => `Ay içine yayıldı${kdv ? " (faturadaki KDV dahil)" : ""}: ${kalemler}${stopaj ? `; ${stopaj}` : ""}`,
    harcamaYayildi: (kalemler: string) => `Her ay girilenler, ay içine yayıldı: ${kalemler}`,
    // Satırın başlığı
    maaslar: "Maaşlar",
    sgkPrimi: "SGK primi",
    sabitGiderler: "Sabit giderler",
    aylikHarcamalar: "Aylık harcamalar",
    malAlimiYeni: "Mal alımı (yeni faturalar)",
    satislar: "Satışlar",
    online: "laffogato.net online",
    // Tahmine katılanlar
    kasaRaporlarindan: "son 28 günün kasa raporlarından",
    posCirosundan: (ay: string) => `${ay} POS cirosundan`,
    satisVerisiYok: "satış verisi yok",
    satisindan: (ay: string) => `${ay} satışından`,
    tutarliHatirlatici: "Ödemeler'de tutarlı hatırlatıcısı var",
    maasGununde: "Maaş hatırlatıcısının gününde",
    ayinBirinde: "her ayın 1'inde",
    sgkPrimleri: "SGK primleri",
    sgkGununde: "SGK hatırlatıcısının gününde",
    ayinSonGunu: "takip eden ayın son günü",
    malFaturalarindan: (gun: string) => `son ${gun} günün mal faturalarından, tedarikçinin vadesinde`,
    enAzIkiHafta: "en az 2 haftalık fatura gerekir",
    yillik: "Yıllık: gününü bilmek için Ödemeler'e ekleyin",
    hatirlaticisiVar: "Ödemeler'de hatırlatıcısı var",
    ayIcineYayilir: "ay içine yayılır",
    kdvDahil: (oran: string) => ` · %${oran} KDV dahil`,
    brutStopaj: (brut: string, oran: string) => ` · ${brut} brüt, stopaj %${oran} ödemeden kesildi`,
    harcamaAyi: (ay: string, bagli: boolean) => `Aylık harcamalar'daki ${ay} tutarı${bagli ? " (bağlı faturalar KDV dahil)" : ""} · ay içine yayılır`,
    // Nasıl hesaplandı
    subeGunleri: (subeler: { ad: string; gun: string }[]) => ` (${subeler.map((b) => `${b.ad} ${b.gun} gün`).join(", ")}; şube ortalamalarının toplamı)`,
    gunToplami: (gun: string) => ` (${gun} gün, şubelerin toplamı)`,
    komisyon: (pay: string, oran: string, gun: string) => `Kartla ödenen ${pay} için ${oran} komisyon düşüldü; ayda ${gun} açık gün (Ayarlar).`,
    kasaKomisyonu: (banka: string, yemek: { enCok: string; tutar: string } | null, pay: string, gun: string) =>
      `Banka kartının POS komisyonu şubenin oranıyla (Gelir-gider'deki gibi, ${banka})${yemek ? ` ve yemek kartının hakediş kesintisi (en çok ${yemek.enCok}, ${yemek.tutar})` : ""} düşüldü: cironun %${pay}; ayda ${gun} açık gün (Ayarlar).`,
    yarindan: "Tahmin yarından başlar: bugünkü satış elinizdeki paraya dahil sayılır.",
    satisKapali: "Satışlar tahmine katılmıyor (Tahmine katılanlar'dan açın).",
    satisKasadan: (rapor: string, gunler: string, gunluk: string, platform: string | null) =>
      `Son 28 günün ${rapor} kasa raporuna${gunler} göre günde ortalama ${gunluk} (Z toplamı, ödenmez / ikram hariç${platform ? `; Z'deki online platform ödemeleri (Yemeksepeti, Getir…) ${platform}, aynı gün ve kesintisiz sayıldı` : ""}).`,
    satisPosla: (ay: string, gunluk: string, gun: string) => `Son 28 günde yeterli kasa raporu yok; ${ay} POS cirosuna göre günde ${gunluk} (${gun} açık gün).`,
    satisYok: "Satış verisi yok: gelen para sayılmadı. Kasa raporu girildikçe tahmin oluşur.",
    kapaliGunler: "Kapalı günler",
    kapaliGunMetni: (sayi: number, gunler: string) => `Kafe kapalı işaretli ${num(sayi)} günde (${gunler}) satış ve online girişi yazılmadı (Özel günler).`,
    onlineKapali: "laffogato.net online satışları tahmine katılmıyor.",
    onlineMetni: (ay: string, gunluk: string) =>
      `laffogato.net ${ay} online satışına göre günde ${gunluk} (iadeler düşülmüş). Kasadan geçmez, Z raporundaki online platformlardan ayrıdır. Ödeme kuruluşunun kesintisi ve aktarım günü düşülmedi.`,
    faturalar: "Faturalar",
    faturalarMetni: (vade: string, gecikmis: number, cari: number) =>
      `Ödenmemiş faturaların kalan borcu, vade gününde. Vadesi yazılmamışsa tedarikçinin vadesi, yoksa ${vade} gün.${gecikmis ? ` Gecikmiş ${num(gecikmis)} fatura bugüne yazıldı.` : ""}${cari ? ` Tedarikçilere faturasız borçlar (${num(cari)}) da kesin kalem, aynı kuralla.` : ""}`,
    hesaptakiOdeme: "Hesaptaki ödeme",
    hesaptakiMetni: "Tedarikçinin hesabındaki sayılmamış ödeme borcundan düşüldü (en eski vadeden başlayarak).",
    hatirlaticilar: "Hatırlatıcılar",
    hatirlaticilarMetni: "Ödemeler'deki hatırlatıcılar, her tekrarıyla.",
    maasKapali: "Maaşlar tahmine katılmıyor (Tahmine katılanlar'dan açın).",
    maasHatirlatici: "Maaş hatırlatıcısına yazdığınız tutar, onun gününde; ayrıca tahmin yapılmadı.",
    maasMetni: (kisi: number, tutar: string, gun: string) =>
      `${num(kisi)} kişinin net maaşı ve ek ödemeleri (ayda ${tutar}), ${gun}. Ödemeler'e tutarlı bir Maaş hatırlatıcısı eklerseniz onun günü ve tutarı geçerli olur.`,
    sgk: "SGK",
    sgkKapali: "SGK primleri tahmine katılmıyor (Tahmine katılanlar'dan açın).",
    sgkHatirlatici: "SGK hatırlatıcısına yazdığınız tutar, onun gününde; ayrıca tahmin yapılmadı.",
    sgkMetni: (tutar: string, gun: string, dayanak: string) => `İşçi ve işveren SGK + işsizlik payları (ayda ${tutar}), ${gun}. ${dayanak}`,
    sgkVergisiz: "Gelir ve damga vergisi dahil değil.",
    sgkDayanagi: (yil: number, isveren: string, issizlik: string) =>
      `Brüt, gelir ve damga vergisiyle; ${yil} yasal oranlarıyla (işveren %${isveren} + %${issizlik}) hesaplanır; gelir ve damga vergisi (muhtasar) bu planda yok.`,
    sabitMetni: (sayi: number, tutar: string, kdv: boolean, stopaj: boolean) =>
      `Hatırlatıcısı olmayan ${num(sayi)} sabit gider (ayda ${tutar}${kdv ? ", faturadaki KDV dahil" : ""}) ay içine eşit yayıldı. Giderler'de KDV hariç girilen tutara kalemin KDV'si eklenir (kira, faturalar ve genel giderler varsayılan %20, personel KDV'siz; kalemde değiştirilir).${
        stopaj
          ? " Stopajlı kalemde (şahsa kira, serbest meslek) ödemeden kesilen stopaj düşüldü: stopajı muhasebeciniz muhtasarla öder, plan vergi tahmini yapmaz (tutarını Ödemeler'e yazarsanız planda görünür)."
          : ""
      } Gününü bilmek için Ödemeler'e ekleyin.`,
    harcamaMetni: (sayi: number, tutar: string) =>
      `Aylık harcamalar'da her ay girilen ${num(sayi)} kategori (ayda ${tutar}): o ay girilen tutar, daha azsa geçen ayınki; bağlı faturalar KDV dahil. Bu ay girilen kadarı ve bu ayın bağlı faturaları ödenmiş sayılır (sabit gideri çevirmenin tahmini kaydı sayılmaz), kalanı ayın kalan günlerine eşit yayılır. Gününü bilmek için Ödemeler'e aynı adla ekleyin.`,
    malAlimi: "Mal alımı",
    malKapali: "Yeni mal faturaları tahmine katılmıyor (Tahmine katılanlar'dan açın).",
    malMetni: (gun: string, haftalik: string, dusen: { ad: string; tutar: string }[]) =>
      `Son ${gun} günün mal faturalarına göre haftada ${haftalik}. Yeni faturalar tedarikçinin vadesinde ödenir, peşin çalışılanlar hemen.${
        dusen.length ? ` ${dusen.map((r) => `${r.ad} tahmini, faturası beklenen ${r.tutar} kadar düşürüldü`).join("; ")}.` : ""
      }`,
    malYok: "Mal alımı tahmini için en az 2 haftalık fatura gerekir.",
    vergiVeSgk: "Vergi ve SGK",
    ciftSayim: "Çift sayım",
    ciftMetni: (cari: boolean) =>
      `Aynı ödeme hem hatırlatıcı hem fatura olarak duruyorsa iki kez sayılır (Ödemeler'deki gibi). Faturası ayrıca gelen sabit gideri “Tahmine katılanlar”dan çıkarın.${
        cari ? " Faturasız borçlar kesin kalemde; faturası beklenenler kadar mal tahmini düşürüldü, faturası gelmiş olabilecek fatura bağlanana kadar plana girmez." : ""
      }`,
    dahilDegil: "Dahil değil",
    dahilDegilMetni: (firmaVergisi: boolean, yillik: string) =>
      `${firmaVergisi ? "Vergi ve SGK ödemeleri (firma geneli)" : "Vergiler (KDV, muhtasar, geçici ve kurumlar vergisi, damga; muhasebeciniz yürütür, tutarını Ödemeler'e yazarsanız planda görünür)"}, Aylık harcamalar'da her ay girilmeyen (tek seferlik) ödemeler (cari borçların gider kayıtları dahil), yıllık giderler${yillik ? ` (${yillik})` : ""}, yatırım ve kredi.`,
    // Şubenin akışı
    subeAkisi: (ad: string) => `Şubenin nakit akışı · ${ad}`,
    subeAkisiGizli: (vergi: string) =>
      `Şubenin satış tahmini ve kasa devri ile şubenin ödemeleri, faturaları, maaşları ve sabit giderleri. İşletme geneli ödemeler, faturalar ve faturasız borçlar Tümü'de (tutar ve ad yazılmaz; Hesabım › Şube görünümü'nde “Tutarla göster”e alınabilir). ${vergi}. Bakiye firmanındır: elinizdeki parayla kalan Tümü'de ya da Firma geneli görünümde.`,
    subeAkisiMetni: (vergi: string) =>
      `Şubenin satış tahmini ve kasa devri ile şubenin ödemeleri, faturaları, maaşları ve sabit giderleri. İşletme geneli ödemeler ve faturasız borçlar her haftanın “İşletme geneli” satırında; şubenin akışına girmez. ${vergi}. Bakiye firmanındır: elinizdeki parayla kalan Tümü'de ya da Firma geneli görünümde.`,
  },
  en: {
    hafta: (i) => (i === 0 ? "This week" : i === 1 ? "Next week" : `Week ${i + 1}`),
    tahmini: "estimated",
    firmaVergiNotu: "Tax and social security (SGK) payments are for the whole company: see them under All branches",
    stopajli: (ad, brut, oran, odenen) => `${ad} ${brut} gross · ${oran}% withholding tax taken off the payment · paid ${odenen}`,
    cariTuru: { fatura: "waiting for the invoice", devir: "old debt", alim: "purchase without an invoice" },
    giderBitti: (ay, tutar) => `The fixed expense ended in ${ay}; the plan counts the ${tutar} on the reminder. If the payment has ended, turn it off in Payments`,
    gideriIzler: (ay) => `The ${ay} amount of the fixed expense (incl. VAT); the reminder follows the expense`,
    giderFarkli: (ay, sabit, tutar) => `The fixed expense is ${sabit} (incl. VAT) in ${ay}; the plan counts the ${tutar} on the reminder. Update it in Payments`,
    harcamaTutari: "The amount in Monthly spending",
    sabitTutar: (cevrildi, kdv, stopaj) => `The amount of the fixed expense${cevrildi ? ", converted to the reminder’s period" : ""}${kdv ? ` + ${kdv}% VAT` : ""}${stopaj ? `; ${stopaj}` : ""}`,
    kiraStopaji: (kira, tutar) => `Rent withholding tax (${kira}) has its own line in Payments; it is taken off here (the reminder says ${tutar}).`,
    sabitYayildi: (kdv, kalemler, stopaj) => `Spread over the month${kdv ? " (incl. the VAT on the invoice)" : ""}: ${kalemler}${stopaj ? `; ${stopaj}` : ""}`,
    harcamaYayildi: (kalemler) => `Entered every month, spread over the month: ${kalemler}`,
    maaslar: "Salaries",
    sgkPrimi: "SGK social security premium",
    sabitGiderler: "Fixed expenses",
    aylikHarcamalar: "Monthly spending",
    malAlimiYeni: "Goods (new invoices)",
    satislar: "Sales",
    online: "laffogato.net online",
    kasaRaporlarindan: "from the cash reports of the last 28 days",
    posCirosundan: (ay) => `from the till revenue of ${ay}`,
    satisVerisiYok: "no sales data",
    satisindan: (ay) => `from the sales of ${ay}`,
    tutarliHatirlatici: "Has a reminder with an amount in Payments",
    maasGununde: "On the day of the salary reminder",
    ayinBirinde: "on the 1st of every month",
    sgkPrimleri: "SGK social security premiums",
    sgkGununde: "On the day of the SGK reminder",
    ayinSonGunu: "last day of the following month",
    malFaturalarindan: (gun) => `from the goods invoices of the last ${cogul(gun, "day", "days")}, on the supplier’s due date`,
    enAzIkiHafta: "needs at least 2 weeks of invoices",
    yillik: "Yearly: add it to Payments to set its day",
    hatirlaticisiVar: "Has a reminder in Payments",
    ayIcineYayilir: "spread over the month",
    kdvDahil: (oran) => ` · incl. ${oran}% VAT`,
    brutStopaj: (brut, oran) => ` · ${brut} gross, ${oran}% withholding tax taken off the payment`,
    harcamaAyi: (ay, bagli) => `The ${ay} amount in Monthly spending${bagli ? " (linked invoices incl. VAT)" : ""} · spread over the month`,
    subeGunleri: (subeler) => ` (${subeler.map((b) => `${b.ad} ${b.gun} ${b.gun === "1" ? "day" : "days"}`).join(", ")}; the sum of the branch averages)`,
    gunToplami: (gun) => ` (${gun} ${gun === "1" ? "day" : "days"}, the branches added up)`,
    komisyon: (pay, oran, gun) => `${oran} commission was taken off the ${pay} paid by card; ${cogul(gun, "open day", "open days")} a month (Settings).`,
    kasaKomisyonu: (banka, yemek, pay, gun) =>
      `The card commission at the branch’s rate (as in Income & expenses, ${banka})${yemek ? ` and the cut on meal cards (at most ${yemek.enCok}, ${yemek.tutar})` : ""} was taken off: ${pay}% of revenue; ${cogul(gun, "open day", "open days")} a month (Settings).`,
    yarindan: "The estimate starts tomorrow: today’s sales count as part of the money you have.",
    satisKapali: "Sales aren’t in the estimate (turn them on under Included in the estimate).",
    satisKasadan: (rapor, gunler, gunluk, platform) =>
      `On average ${gunluk} a day, from the ${rapor === "1" ? "1 cash report" : `${rapor} cash reports`} of the last 28 days${gunler} (Z total, excluding no charge / comp${platform ? `; online platform payments in the Z report (Yemeksepeti, Getir…) are ${platform}, counted on the same day without deductions` : ""}).`,
    satisPosla: (ay, gunluk, gun) => `Not enough cash reports in the last 28 days; ${gunluk} a day from the till revenue of ${ay} (${cogul(gun, "open day", "open days")}).`,
    satisYok: "No sales data: no incoming money was counted. The estimate appears as cash reports are entered.",
    kapaliGunler: "Closed days",
    kapaliGunMetni: (sayi, gunler) => `No sales or online income on the ${sayi === 1 ? "1 day" : `${sayi} days`} marked as closed (${gunler}) (Closed days).`,
    onlineKapali: "laffogato.net online sales aren’t in the estimate.",
    onlineMetni: (ay, gunluk) =>
      `${gunluk} a day from the laffogato.net online sales of ${ay} (refunds taken off). They don’t go through the till and are separate from the online platforms in the Z report. The payment provider’s deduction and transfer day aren’t taken into account.`,
    faturalar: "Invoices",
    faturalarMetni: (vade, gecikmis, cari) =>
      `What is left to pay on unpaid invoices, on the due date. Without a due date, the supplier’s payment days count, otherwise ${cogul(vade, "day", "days")}.${gecikmis ? ` ${gecikmis === 1 ? "1 overdue invoice is" : `${gecikmis} overdue invoices are`} written on today.` : ""}${cari ? ` Debts to suppliers without an invoice (${cari}) are definite too, by the same rule.` : ""}`,
    hesaptakiOdeme: "Money in the account",
    hesaptakiMetni: "A payment in the supplier’s account that wasn’t counted yet was taken off the debt (starting with the earliest due date).",
    hatirlaticilar: "Reminders",
    hatirlaticilarMetni: "The reminders in Payments, with every repeat.",
    maasKapali: "Salaries aren’t in the estimate (turn them on under Included in the estimate).",
    maasHatirlatici: "The amount you wrote on the salary reminder, on its day; no separate estimate was made.",
    maasMetni: (kisi, tutar, gun) =>
      `Net salary and extra payments of ${kisi === 1 ? "1 person" : `${kisi} people`} (${tutar} a month), ${gun.charAt(0).toLowerCase()}${gun.slice(1)}. If you add a salary reminder with an amount to Payments, its day and amount are used.`,
    sgk: "Social security (SGK)",
    sgkKapali: "SGK premiums aren’t in the estimate (turn them on under Included in the estimate).",
    sgkHatirlatici: "The amount you wrote on the SGK reminder, on its day; no separate estimate was made.",
    sgkMetni: (tutar, gun, dayanak) => `Employee and employer SGK and unemployment shares (${tutar} a month), ${gun.charAt(0).toLowerCase()}${gun.slice(1)}. ${dayanak}`,
    sgkVergisiz: "Income tax and stamp duty aren’t included.",
    sgkDayanagi: (yil, isveren, issizlik) =>
      `Worked out on the gross pay with the legal rates of ${yil} (employer ${isveren}% + ${issizlik}%); income tax and stamp duty (withholding return) aren’t in this plan.`,
    sabitMetni: (sayi, tutar, kdv, stopaj) =>
      `${sayi === 1 ? "1 fixed expense" : `${sayi} fixed expenses`} without a reminder (${tutar} a month${kdv ? ", incl. the VAT on the invoice" : ""}) spread evenly over the month. The item’s VAT is added to the amount entered without VAT in Expenses (20% by default for rent, bills and general expenses, none for staff; change it on the item).${
        stopaj
          ? " For items with withholding tax (rent paid to a person, freelance work) the tax taken off the payment isn’t counted: your accountant pays it with the withholding return, and the plan makes no tax estimate (write the amount in Payments to see it in the plan)."
          : ""
      } Add them to Payments to set their day.`,
    harcamaMetni: (sayi, tutar) =>
      `${sayi === 1 ? "1 category" : `${sayi} categories`} entered every month in Monthly spending (${tutar} a month): the amount entered that month, or last month’s when that is higher; linked invoices incl. VAT. What was entered this month and this month’s linked invoices count as paid (the estimate made when a fixed expense was converted doesn’t count); the rest is spread evenly over the remaining days of the month. Add it to Payments with the same name to set its day.`,
    malAlimi: "Goods",
    malKapali: "New goods invoices aren’t in the estimate (turn them on under Included in the estimate).",
    malMetni: (gun, haftalik, dusen) =>
      `${haftalik} a week, from the goods invoices of the last ${cogul(gun, "day", "days")}. New invoices are paid on the supplier’s due date, those paid on delivery at once.${
        dusen.length ? ` ${dusen.map((r) => `The estimate for ${r.ad} was lowered by the ${r.tutar} whose invoice is awaited`).join("; ")}.` : ""
      }`,
    malYok: "The goods estimate needs at least 2 weeks of invoices.",
    vergiVeSgk: "Tax and social security (SGK)",
    ciftSayim: "Counted twice",
    ciftMetni: (cari) =>
      `If the same payment is both a reminder and an invoice, it is counted twice (as in Payments). Turn off a fixed expense whose invoice arrives separately under “Included in the estimate”.${
        cari ? " Debts without an invoice are definite items; the goods estimate was lowered by the ones whose invoice is awaited, and a debt whose invoice may have arrived isn’t in the plan until the invoice is matched." : ""
      }`,
    dahilDegil: "Not included",
    dahilDegilMetni: (firmaVergisi, yillik) =>
      `${firmaVergisi ? "Tax and SGK payments (whole company)" : "Taxes (VAT, withholding return, provisional and corporate tax, stamp duty; your accountant handles them, write the amount in Payments to see it in the plan)"}, payments in Monthly spending that aren’t entered every month (including the expense entries of supplier debts), yearly expenses${yillik ? ` (${yillik})` : ""}, investments and loans.`,
    subeAkisi: (ad) => `The branch’s cash flow · ${ad}`,
    subeAkisiGizli: (vergi) =>
      `The branch’s sales estimate and till carry-over with the branch’s own payments, invoices, salaries and fixed expenses. Whole-business payments, invoices and debts without an invoice are under All branches (no amount or name is shown; you can switch to “Show with amounts” under My account › Branch view). ${vergi}. The balance is the company’s: see what is left with the money you have under All branches or in the Whole company view.`,
    subeAkisiMetni: (vergi) =>
      `The branch’s sales estimate and till carry-over with the branch’s own payments, invoices, salaries and fixed expenses. Whole-business payments and debts without an invoice are in the “Whole business” line of each week; they aren’t part of the branch’s flow. ${vergi}. The balance is the company’s: see what is left with the money you have under All branches or in the Whole company view.`,
  },
});
