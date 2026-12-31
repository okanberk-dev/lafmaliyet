/** Gelir-gider'in kuralları ve şube kırılımı: kilitli hücre, reddedilen tutar, ay bilgisinin şubesi (docs/DIL.md) */

import { katalog } from "./dil/katalog";

export const gelirGiderKural = katalog("gelir-gider kuralları", {
  tr: {
    // branches.ts
    ayToplamiKilitli: "Tümü'de şubelerin toplamı görünür: ciro ve açık günü yazmak için şube seçiciden şubeyi seçin.",
    kanalKilitli: (ad: string) => `${ad} kanalının kasa satışı yok: ciro, açık gün ve ay notu şubelerde yazılır; şube seçiciden şubeyi seçin.`,
    tumuNotu: "Tümü seçili: aylık ciro, açık gün ve ay notu şubelerin toplamıdır, burada yazılmaz; yazmak için şube seçiciden şubeyi seçin.",
    // fixed-expense-rules.ts
    kalemSilinmis: "Bu sabit gider silinmiş: yeni tutar yazılmaz. Bu ayın gideri başka bir kalemse Sabit giderler'e ya da Aylık harcamalar'a ekleyin.",
    kalemBitti: (ad: string, bitis: string, ay: string) =>
      `${ad} ${bitis} sonunda bitti: ${ay} için yeni tutar yazılmaz. Gider sürüyorsa Sabit giderler'de bitişini kaldırın; bu ay tek seferlik bir ödemeyse Aylık harcamalar'a yazın.`,
    kilitliHucre: "Kalem bu ayda geçerli değil (Sabit giderler'deki başlangıç / bitiş ayı ya da kalem silinmiş): yeni tutar yazılmaz.",
    // yabanci-rapor.ts
    yabanciHucre:
      "Gelir-gider bu şubede salt okunur: elle yazılan tutarlar Türk lirasıyla, işletme geneli tutulur. Yazmak için şube seçiciden Türkiye şubesini ya da Tümü'yü seçin.",
    yabanciSabitHucre:
      "Bu sabit gider Türk lirası dışında bir para biriminde tutuluyor; Gelir-gider'de elle tutar yazılmaz. Tutarı Sabit giderler'de, şube seçiciden giderin şubesini seçerek düzeltin.",
    iadeNetAlt: "Aylık ciro − önceki günlerin fişinden yapılan iadeler (iadenin yapıldığı ayda)",
    // branch-breakdown.ts
    digerKanallar: "Diğer kanallar",
    isletmeGeneli: "İşletme geneli",
    tumu: "Tümü",
    // actions/pnl.ts, actions/site-sales.ts
    gecersizSatir: "Geçersiz satır",
    notUzun: (enCok: number) => `Not en fazla ${enCok} karakter`,
    toplamSatiri: "Bu satır işletmenin toplamıdır: yazmak için şube seçiciden Tümü'yü seçin",
    hucreDegisti: "Gelir-gider'in bu hücresi bu arada değişti; hiçbir şey yazılmadı",
    ayNotuDegisti: "Ayın notu bu arada değişti; hiçbir şey yazılmadı",
    acikGunNegatif: "Açık gün negatif olamaz",
    enFazlaGun: (gun: number, ay: string) => `En fazla ${gun} gün (${ay} ${gun} gün çeker)`,
    ileriAySatisi: "İleri bir ayın satışı çekilemez",
    onlineSatisOncesi: (ay: string) => `${ay} öncesinde sitede online satış yok`,
  },
  en: {
    ayToplamiKilitli: "All branches shows their total: to enter revenue and open days, choose the branch in the branch selector.",
    kanalKilitli: (ad) => `${ad} is a channel without till sales: revenue, open days and the month note are entered for the branches; choose the branch in the branch selector.`,
    tumuNotu: "All branches is selected: monthly revenue, open days and the month note are totals of the branches and can’t be entered here; to enter them, choose the branch in the branch selector.",
    kalemSilinmis: "This fixed expense was deleted: no new amount can be entered. If this month’s expense is a different item, add it to Fixed expenses or Monthly spending.",
    kalemBitti: (ad, bitis, ay) =>
      `${ad} ended at the end of ${bitis}: no new amount can be entered for ${ay}. If the expense continues, remove its end month in Fixed expenses; if it is a one-off payment this month, enter it in Monthly spending.`,
    kilitliHucre: "The item doesn’t apply in this month (its start / end month in Fixed expenses, or the item was deleted): no new amount can be entered.",
    yabanciHucre:
      "Income & expenses is read-only in this branch: amounts entered by hand are kept in Turkish lira for the whole business. To enter them, choose a branch in Turkey or All branches in the branch selector.",
    yabanciSabitHucre:
      "This fixed expense is kept in a currency other than Turkish lira; no amount can be entered by hand in Income & expenses. Correct the amount in Fixed expenses, with the expense’s branch chosen in the branch selector.",
    iadeNetAlt: "Monthly revenue − refunds made on receipts of earlier days (in the month of the refund)",
    digerKanallar: "Other channels",
    isletmeGeneli: "Business-wide",
    tumu: "All",
    gecersizSatir: "Invalid row",
    notUzun: (enCok) => `The note can be at most ${enCok} characters`,
    toplamSatiri: "This row is the total for the whole business: to enter it, choose All branches in the branch selector",
    hucreDegisti: "This Income & expenses cell changed in the meantime; nothing was written",
    ayNotuDegisti: "The month’s note changed in the meantime; nothing was written",
    acikGunNegatif: "Open days can’t be negative",
    enFazlaGun: (gun, ay) => `${gun} days at most (${ay} has ${gun} days)`,
    ileriAySatisi: "The sales of a future month can’t be imported",
    onlineSatisOncesi: (ay) => `The website has no online sales before ${ay}`,
  },
});
