import { katalog } from "@/lib/dil/katalog";

/** Ayarlar › Hesap kuralı sürümü (calc-version-card.tsx). Cümlenin ortasındaki terimler açıklama balonludur (src/lib/terimler.ts) */
export const hesapKuraliMetin = katalog("hesap kuralı sürümü bölümü", {
  tr: {
    baslik: "Hesap kuralı sürümü",
    ozet: (surum: number) => `Bu ay: sürüm ${surum}`,
    aciklama: {
      yontem: "Rakamlar ay ay bir hesap yöntemiyle hesaplanır; yöntemin numarası ",
      surumTerimi: "hesap kuralı sürümüdür",
      surum1: ". Sürüm 1 bugünkü kurallardır ve bütün aylar bu sürümdedir. Sürüm 2 ",
      tekKurusTerimi: "tek kuruş politikasıdır",
      surum2:
        ": Gelir-gider'de her tutar kuruşa yuvarlanır, satırların toplamı toplamla hep tutar; ay kârı birkaç kuruş değişir. Muhasebe paketi ve çalışma kitabı da Gelir-gider'in bu yuvarlanmış tutarlarını kullanır. Sürüm 3, sürüm 2'nin kurallarına ek olarak personel giderini ",
      yasalBordroTerimi: "yasal bordrodan",
      surum3:
        " hesaplar (gelir ve damga vergisi, yılın SGK oranları; Maaşlar'daki SGK oranları kullanılmaz); asgari ücretin üstündeki maaşlarda personel gideri yükselir. Yeni sürüm yalnız seçilen aydan itibaren geçer, kapanmış aylar değişmez. Yeni bir sürümü yalnız size duyurulduğunda ve ne zaman girileceği söylendiğinde girin.",
    },
    gecmisNotu:
      "Geçmiş açık aylar dahil: sürüm 2 ve üstünde bu aylardaki tutarlar kuruş düzeyinde yeniden hesaplanır, sürüm 3'te personel gideri de yasal bordroyla; sürüm 1 bugünkü hesaptır.",
    alan: "Sürüm",
    ipucu: (surum: number) => `Seçilen ayda geçerli: sürüm ${surum}. Yalnız "şu aydan itibaren" girilir ve sürüm geriye dönmez; kapalı aya girilemez. Yanlış girilen sürüm Ay bazlı değişiklikler'den kaldırılır.`,
    secenek: (surum: number) => `Sürüm ${surum}`,
    surumAdi: { 1: "bugünkü hesap", 2: "tek kuruş", 3: "tek kuruş ve yasal bordro" } as Record<number, string>,
    olur: (ay: string, surum: number) => `${ay} itibaren sürüm ${surum} olur, sonraki kayıtlı değişikliğe kadar.`,
    onizleme: {
      bugunku: "Rakamlar bugünkü hesaba döner.",
      kurus: "Açık aylarda tutarlar kuruş düzeyinde değişir; kapanmış aylar değişmez.",
      yasal: "Açık aylarda personel gideri yasal bordroya göre değişir: kişi başı aylık yüzlerce lira, asgari ücretin üstündeki maaşlarda daha fazla olabilir ve fark yıl içinde büyür.",
      yasalSurum1den: "Öteki tutarlar kuruş düzeyinde değişir; kapanmış aylar değişmez.",
      yasalSurum2den: "Öteki tutarlar değişmez; kapanmış aylar değişmez.",
    },
    kaydedildi: {
      bugunku: "Sürüm 1: bugünkü hesap, rakamlar bugünkü hâline döndü.",
      kurus: "Seçilen aydan itibaren Gelir-gider tutarları kuruşa yuvarlanır; açık aylarda rakamlar kuruş düzeyinde değişti.",
      yasal: "Seçilen aydan itibaren personel gideri yasal bordrodan hesaplanır ve Gelir-gider tutarları kuruşa yuvarlanır; açık aylarda rakamlar değişti.",
    },
    degisiklikYok: "Değişiklik yok",
    vazgec: "Vazgeç",
    kaydet: "Kaydet",
    kaydediliyor: "Kaydediliyor…",
  },
  en: {
    baslik: "Calculation rule version",
    ozet: (surum) => `This month: version ${surum}`,
    aciklama: {
      yontem: "The figures of each month are worked out with a calculation method; the number of that method is the ",
      surumTerimi: "calculation rule version",
      surum1: ". Version 1 is today’s rules, and all months are on it. Version 2 is the ",
      tekKurusTerimi: "single rounding policy",
      surum2:
        ": in Income & expenses every amount is rounded to two decimals and the lines always add up to the total; the month’s profit changes by a few cents. The accounting package and the workbook use these rounded amounts too. Version 3 keeps the rules of version 2 and also works out staff costs from the ",
      yasalBordroTerimi: "statutory payroll",
      surum3:
        " (income tax, stamp duty and the year’s social security (SGK) rates; the social security rates in Payroll aren’t used), so staff costs go up for pay above the minimum wage. A new version only applies from the month you choose; closed months don’t change. Set a new version only when you are told about it and given its start month.",
    },
    gecmisNotu:
      "Past open months are included: with version 2 and above, the amounts in these months are recalculated to two decimals, and with version 3 staff costs are also worked out from the statutory payroll; version 1 is today’s calculation.",
    alan: "Version",
    ipucu: (surum) => `In the month you chose: version ${surum}. A version can only be set “from this month” and can’t go back to an older one; it can’t be set for a closed month. If you set a wrong version, remove it in Monthly changes.`,
    secenek: (surum) => `Version ${surum}`,
    surumAdi: { 1: "today’s calculation", 2: "single rounding", 3: "single rounding and statutory payroll" },
    olur: (ay, surum) => `From ${ay}, version ${surum} will be used until the next saved change.`,
    onizleme: {
      bugunku: "The figures go back to today’s calculation.",
      kurus: "In open months, amounts change by a few cents; closed months don’t change.",
      yasal: "In open months, staff costs change to match the statutory payroll: by hundreds of lira a month per person, possibly more for pay above the minimum wage, and the difference grows during the year.",
      yasalSurum1den: "The other amounts change by a few cents; closed months don’t change.",
      yasalSurum2den: "The other amounts don’t change; closed months don’t change either.",
    },
    kaydedildi: {
      bugunku: "Version 1: today’s calculation, the figures went back to what they were.",
      kurus: "From the month you chose, Income & expenses amounts are rounded to two decimals; the figures of open months changed by a few cents.",
      yasal: "From the month you chose, staff costs are worked out from the statutory payroll and Income & expenses amounts are rounded to two decimals; the figures of open months changed.",
    },
    degisiklikYok: "No changes",
    vazgec: "Cancel",
    kaydet: "Save",
    kaydediliyor: "Saving…",
  },
});
