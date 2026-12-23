import { katalog } from "../dil/katalog";

/** Personelin çift sayım ve eksik bağlantı uyarıları (personnel.ts staffWarnings): Genel bakış'ın uyarıları ve Maaşlar */
export const personelUyariMetin = katalog("personel uyarıları", {
  tr: {
    yemekIkiKez: "Personel yemeği iki kez sayılabilir: yemek kartı ve sabit gider",
    yemekIkiKezNeden: (kisiler: string, kalemler: string) =>
      `${kisiler} yemek kartı işaretli (Maaşlar); bu ay "${kalemler}" sabit gideri de sayılıyor. Yemek kartıyla ödenen yemek sabit giderde de duruyorsa sabit gideri bitirin ya da tutarını düşürün. Tutarlar kendiliğinden değişmez.`,
    ekteYemekKarti: "Ek ödemede yemek kartı olabilir",
    ekteYemekKartiNeden: (kisiler: string) =>
      `${kisiler}: yemek kartı işaretli ve "Yemek / yol / prim" tutarı yemek kartı gibi duruyor. Yemek kartı artık kendi alanında; ekte de yazılıysa iki kez sayılır, ekten düşün.`,
    asilpostaYok: "Yemek kartı işaretli kişi AsilPOS'ta görünmüyor",
    asilpostaYokNeden: (kisiler: string) =>
      `${kisiler}: bu ayın AsilPOS gün sonları çalışanlarıyla geliyor ama bu kişi hiçbir günde yok. AsilPOS'ta kullanıcısı bu maaş satırına bağlı değil ya da "Devam ettir"den önceki satıra bağlı. Yemek kartı Ayarlar'daki günle sayıldı; AsilPOS'ta Personel bağlantısından doğru satıra bağlayın.`,
    partTimeIkiKez: "Part-time iki kez sayılabilir: sabit gider ve günlük ücret",
    partTimeIkiKezNeden: (kalemler: string, kisiler: string) =>
      `Bu ay "${kalemler}" sabit gideri sayılıyor ve ${kisiler} günlük part-time olarak Vardiya'daki günleriyle de sayılıyor. Günlük modele geçildiyse sabit giderin son ayını girin (Giderler › Sabit giderler). Tutarlar kendiliğinden değişmez.`,
    baglantisiz: "Part-time personelin Vardiya bağlantısı yok",
    baglantisizNeden: (kisiler: string) =>
      `${kisiler}: Vardiya kişisi bağlı değil, çağrıldığı gün bilinmiyor; günlük ücret sayılmadı (tahmin yok). Maaşlar'da Vardiya bağlantısını seçin.`,
    baskaSube: "Part-time'ın başka şubedeki günleri sayılmıyor",
    subedekiGun: (kisi: string, sube: string, gun: number) => `${kisi}: ${sube} şubesinde ${gun} gün`,
    baskaSubeNeden: (gunler: string) =>
      `${gunler}. Part-time ücreti maaş satırının şubesindeki vardiyalardan sayılır; o şubede bu kişiye bağlı bir part-time satırı yok, günler hiçbir yere girmiyor. Maaşlar'da o şube için bir part-time satırı açıp aynı hesaba bağlayın. Tutarlar kendiliğinden değişmez.`,
  },
  en: {
    yemekIkiKez: "Staff meals may be counted twice: meal card and fixed expense",
    yemekIkiKezNeden: (kisiler, kalemler) =>
      `Meal card ticked in Payroll for ${kisiler}; the fixed expense “${kalemler}” is counted this month too. If meals paid by meal card are also in the fixed expense, end it or lower its amount. Amounts don’t change by themselves.`,
    ekteYemekKarti: "Extra pay may include the meal card",
    ekteYemekKartiNeden: (kisiler) =>
      `${kisiler}: the meal card is ticked and the extra pay (meals, travel, bonus) looks like a meal card amount. The meal card now has its own field; if it is in the extra pay too, it counts twice, so take it out of the extra pay.`,
    asilpostaYok: "Someone with a meal card isn’t in AsilPOS",
    asilpostaYokNeden: (kisiler) =>
      `${kisiler}: this month’s AsilPOS end-of-day records arrive with staff, but not on any day for this name. The AsilPOS user isn’t linked to this payroll row, or is linked to the row before it was continued. The meal card was counted with the days in Settings; link the user to the right row under the staff link in AsilPOS.`,
    partTimeIkiKez: "Part-time may be counted twice: fixed expense and daily wage",
    partTimeIkiKezNeden: (kalemler, kisiler) =>
      `The fixed expense “${kalemler}” is counted this month, and the days in Shifts are counted as daily part-time for ${kisiler} too. If you have moved to daily wages, enter the last month of the fixed expense (Expenses › Fixed expenses). Amounts don’t change by themselves.`,
    baglantisiz: "Part-time staff not linked to Shifts",
    baglantisizNeden: (kisiler) => `${kisiler}: not linked to anyone in Shifts, so the days worked aren’t known; the daily wage isn’t counted (no guess is made). Choose the Shifts link in Payroll.`,
    baskaSube: "Part-time days in another branch aren’t counted",
    subedekiGun: (kisi, sube, gun) => `${kisi}: ${gun} ${gun === 1 ? "day" : "days"} in ${sube}`,
    baskaSubeNeden: (gunler) =>
      `${gunler}. Part-time pay counts the shifts in the branch of the payroll row; there is no part-time row for that branch, so the days aren’t counted anywhere. Add a part-time row for that branch in Payroll and link it to the same account. Amounts don’t change by themselves.`,
  },
});
