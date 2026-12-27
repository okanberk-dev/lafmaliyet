import { bir, cogul } from "./dil/cogul";
import { katalog } from "./dil/katalog";

/** "Ayı kapat" penceresinin sözleri: kapanış öncesi denetim ve pencerenin düğmesi (src/lib/kapanis-oncesi.ts) */
export const kapanisOncesiMetin = katalog("ayı kapat penceresi", {
  tr: {
    aciklama:
      "Bu ayın faturaları ve harcamaları düzeltilemez, silinemez. Bu aya tarihli yeni fatura ya da harcama gelirse hesaplara girmez, burada kararınızı bekler. Gerekirse ayı yeniden açabilirsiniz. Ay kapanınca o ayın stok sayımı da kesinleşir: sürekli stok açık şubelerde ertesi sabah stok defterinin açılışı donar ya da dönemi mühürlenir ve bu, ay yeniden açılsa da geri alınmaz.",
    isletmeGeneli: "İşletme geneli",
    isletmeFaturalari: "İşletme geneli faturalar",
    kontrolBekliyor: (n: string) => `${n} fatura kontrol bekliyor (şubesi seçilmemiş ya da işletme geneli); doğruysa tek dokunuşla onaylayın.`,
    subesiz: (n: string) => `${n} faturanın şubesi seçilmemiş: şube seçiliyken hiçbir şubede görünmüyor. Şubesini seçin.`,
    faturalar: "Faturalar",
    kontrolEt: "Kontrol et",
    subesiniSec: "Şubesini seç",
    ayiKapat: "Ayı kapat",
    yineDeKapat: "Yine de kapat",
    kontrolEdiliyor: "Kontrol ediliyor: bu ayın açık işleri okunuyor…",
    kapatmadanOnce: "Kapatmadan önce",
    acikIs: (n: number) => `${n} açık iş`,
    acikIsMetni: "Ay kapanınca bu ayın kayıtları ve sayımı düzeltilemez; eksikleri bağlantılardan tamamlayıp sonra kapatın.",
    okunamadi: "Açık işler okunamadı",
    okunamadiMetni: "Ayı yine kapatabilirsiniz; ayın işlerine Genel bakış'tan bakın.",
  },
  en: {
    aciklama:
      "This month’s invoices and expenses can’t be corrected or deleted. If a new invoice or expense dated in this month arrives, it doesn’t go into the accounts and waits here for your decision. You can reopen the month if you need to. Closing the month also makes its stock count final: at branches with continuous stock on, the next morning the opening of the stock ledger is frozen or its period is locked. That isn’t undone, even if you reopen the month.",
    isletmeGeneli: "Whole business",
    isletmeFaturalari: "Invoices for the whole business",
    kontrolBekliyor: (n) => `${cogul(n, "invoice is", "invoices are")} waiting for review (no branch chosen, or for the whole business); if correct, approve with one tap.`,
    subesiz: (n) => `${cogul(n, "invoice has", "invoices have")} no branch: when a branch is selected, ${bir(n) ? "it doesn’t" : "they don’t"} appear. Choose the branch.`,
    faturalar: "Invoices",
    kontrolEt: "Review",
    subesiniSec: "Choose the branch",
    ayiKapat: "Close month",
    yineDeKapat: "Close anyway",
    kontrolEdiliyor: "Checking: reading this month’s open tasks…",
    kapatmadanOnce: "Before closing",
    acikIs: (n) => cogul(n, "open task", "open tasks"),
    acikIsMetni: "Once the month is closed, its records and stock count can’t be corrected. Use the links to finish what’s missing, then close the month.",
    okunamadi: "Open tasks couldn’t be read",
    okunamadiMetni: "You can still close the month; see the month’s tasks in Overview.",
  },
});
