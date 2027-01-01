/**
 * Çevrilmiş ekranların (Genel bakış, Bugün, Onaylar, Siparişler) çağırdığı ödeme, geri alma, hedef ve menü eylemlerinin ret
 * metinleri (docs/DIL.md › Hata iletileri). Düz metinler kayıt defterindedir: sabit olarak dolaşan eski metnin İngilizcesini
 * `cozHata` bulur
 */

import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const kararHata = katalog("karar hataları", {
  tr: {
    // Ay sonu hedefi
    subeBulunamadi: "Şube bulunamadı",
    yabanciHedefYok: "Ay sonu tahmini bu şubede henüz hesaplanmıyor; kâr hedefi yazılmaz.",
    hedefSifirdanBuyuk: "Hedef kâr sıfırdan büyük bir tutar olmalı",

    // Cari hesap
    kayitGitmis: "Kayıt bulunamadı; başka bir oturumda silinmiş olabilir. Sayfayı yenileyin.",
    tedarikciGitmis: "Tedarikçi bulunamadı; başka bir oturumda silinmiş olabilir. Sayfayı yenileyin.",
    odemeninSayilani: (tutar: string) => `Bu ödemenin ${tutar}'si faturalara sayılmış; önce 'Neye sayıldı'dan azaltın`,
    kasadanOdemeIleride: "Kasadan ödemenin günü kasanın bugünkü gününden ileri olamaz",
    kasaSatiriSecin: "Kasa satırını seçin ya da kasaya yeni satır ekleyin",
    alisverisBaglanmaz: "Alışveriş satırı ödemeye bağlanamaz; Teslim satırı seçin ya da kasaya yeni satır ekleyin.",
    kasaSatirininGunu: (gun: string) => `Kasa satırı ${gun} gününün; ödeme günü de o gün olmalı`,
    kasaSatirininTutari: (tutar: string) => `Tutar kasa satırıyla aynı olmalı (${tutar})`,
    subeYokYaDaPasif: "Şube bulunamadı ya da pasif (sayfayı yenileyin)",
    hangiKasadan: "Kasadan ödeme hangi şubenin kasasından çıktı? Şubeyi seçin",
    alimFaturali: "Faturaya bağlı alım silinemez; önce bağı kaldırın",
    alimBirFaturada: "Bu alım bir faturaya bağlı; faturayı ödendi yapın",
    alimOdenmis: "Bu alım zaten ödenmiş",
    alimHesabiDegisti: "Tedarikçinin hesabı bu arada değişti; kartı yeniden isteyin.",
    alimSilinmis: "Alım bulunamadı; silinmiş olabilir. Sayfayı yenileyin.",
    alimYok: "Alım bulunamadı; sayfayı yenileyin.",
    vadeDegisti: "Vade ya da ödeme durumu bu arada değişti; kartı yeniden isteyin.",
    vadeAlimdanOnce: "Vade alım gününden önce olamaz",
    alimIleride: "Alım günü ileri bir tarih olamaz",
    alimFaturayaBagli: "Faturaya bağlı; önce bağı kaldırın",
    alimaSayilandanAz: (tutar: string) => `Bu alıma ${tutar} ödeme sayılmış; tutar bundan az olamaz`,
    harcamaSecin: "Harcama kaydını seçin",
    harcamaGitmis: "Harcama kaydı bulunamadı; silinmiş olabilir. Sayfayı yenileyin.",
    harcamaBaskaBorcta: "Bu harcama kaydı başka bir borca bağlı",
    harcamaPesin: "Kasadan yazılan harcama peşin alımdır; borca bağlanamaz",
    harcamaKartla: "AsilPOS'ta şirket kartıyla girilen harcama ödenmiştir; borca bağlanamaz",
    harcamaUzak: "Harcama kaydı alım gününden en çok 31 gün uzakta olabilir",
    dagitimSecin: "Dağıtım seçin",
    dagitimYok: "Dağıtım bulunamadı; değişmiş olabilir. Sayfayı yenileyin.",
    kalemKapali: "Seçilen kalem bu tedarikçinin açık kalemi değil; sayfayı yenileyin.",
    kalemIkiKez: (kalem: string) => `${kalem} iki kez seçilmiş`,
    kalemeTutar: (kalem: string) => `${kalem} için tutar girin`,
    kalemKalani: (kalem: string, tutar: string) => `${kalem} kalanı ${tutar}`,
    sayilanFazla: "Sayılan tutar ödemeden fazla",
    faturaninAdi: (gun: string) => `${gun} faturası`,
    aliminAdi: (gun: string) => `${gun} alımı`,

    // Fatura
    faturayaSayilmis: (kim: string, gunler: readonly string[], tutar: string) =>
      `${kim}Bu faturaya ${gunler.length > 1 ? `${gunler.slice(0, -1).join(", ")} ve ${gunler.at(-1)} ödemelerinden` : `${gunler[0] ?? "cari"} ödemesinden`} ${tutar} sayılmış; ödenmedi yapmak için Hesap hareketleri'nde 'Ödemeden çıkar'.`,
    odemeGunuIleride: "Ödeme günü ileri bir tarih olamaz",
    faturalarGitmis: "Faturalar bulunamadı; silinmiş olabilir. Sayfayı yenileyin.",
    /** Asistanın kartı: yazarken bakılır */
    faturaSubesiDegisti: "Faturanın şubesi bu arada değişti; kartı yeniden isteyin.",
    faturalarOdenmis: "Seçilen faturalar zaten ödenmiş; değişiklik yapılmadı.",
    /** Asistanın kartındaki ileti (onizleme-metin.ts hesapDegisti): yazarken bakılır */
    hesapDegisti: "Tedarikçinin hesabından bu faturaya sayılacak ödeme bu arada değişti; kartı yeniden isteyin.",
    geriAlinacakYok: "Geri alınacak değişiklik yok",
    faturaYok: "Fatura bulunamadı",
    faturaSilinmis: "Fatura bulunamadı (silinmiş olabilir)",
    faturaOdenmisGorunuyor: "Bu fatura ödenmiş görünüyor",

    // Hatırlatıcı ve son ödenenler
    gecersizGeriAlma: "Geçersiz geri alma",
    hatirlaticiSilinmis: "Hatırlatıcı bulunamadı (silinmiş olabilir)",
    hatirlaticiOdendiktenSonra: "Hatırlatıcı ödendikten sonra değişti (yeniden ödendi, ertelendi ya da düzenlendi); tarihini düzenleyerek düzeltin",
    hatirlaticiBuArada: "Hatırlatıcı bu arada değişti; sayfa yenilendi, yeniden deneyin",
    kapaliErtelenmez: "Kapalı hatırlatıcı ertelenemez",
    siradakiDoneme: (gun: string, adim: "week" | "month") => `Sıradaki dönem ${gun} tarihinde; ${adim === "month" ? "1 ay" : "1 hafta"} ertelemek aynı ödemeyi iki kez gösterirdi. Daha kısa erteleyin ya da tarihi düzenleyin.`,
    odemeListedeYok: "Bu ödeme artık listede yok (geri alınmış ya da 30 günü geçmiş olabilir)",
    odemeSilinmis: "Ödeme bulunamadı (silinmiş olabilir)",

    // Şubede kapalı ekran ve özellik
    ekranParadaKapali: (ekran: string) => `${ekran} bu şubenin para biriminde henüz kullanılamıyor`,
    buEkran: "Bu ekran",
    ozellikKapali: (ozellik: string) => `${ozellik} bu şubede kullanılmıyor`,

    // Ürün ve satış kalemi (yeni ürün önerisinin onayı)
    ayniUrunVar: (ad: string, boy: string) => `“${ad} · ${boy}” zaten var; başka bir boy seçin ya da adı değiştirin`,
    kopyalanacakYok: "Kopyalanacak ürün bulunamadı; sayfayı yenileyip tekrar deneyin",
    urunYok: "Ürün bulunamadı; sayfayı yenileyin",
    urunMenudenKalkmis: "Bu ürün menüden kaldırılmış; sayfayı yenileyin",
    bagliUrununSubeleri:
      "Bu ürün laffogato.net menüsüne bağlı: şubeleri sitenin durumunu izler. Sitede ürünün şubesi kalıcı bilgi olunca (tasarım §8.1) buradan değiştirilecek; o güne dek değişmez.",
    subeAcikDegil: "Bu şube açık bir şube değil; sayfayı yenileyin",
    sonSube: 'Ürün başka şubede satılmıyor; tamamen kaldırmak için "Menüden kaldır"ı kullanın.',
    urununSatiriYok: "Ürünün satırı yok; sayfayı yenileyin",
    yabanciMenuSubesi: (sube: string, para: string) =>
      `${sube} şubesi ${para} ile çalışıyor; ürünün fiyatı Türk lirasıyla tutulur. Bu şubenin menüsüne ürün ve fiyat buradan yazılmaz.`,

    // Asistan kartının çağırdığı eylemler (cari ilk kayıt, hammadde ve ürün fiyatı, ay ayarları)
    tedarikciDegismis: "Tedarikçi bulunamadı; başka bir oturumda değişmiş olabilir. Sayfayı yenileyin.",
    adiOkunamayanFaturalar: "Bunlar Paraşüt'te adı okunamayan faturalar; sonraki eşitlemede gerçek tedarikçilerine geçer.",
    adiylaGelenler: (ad: string, adet: number, kartlar: readonly string[], buradaki: number, is: "kaldir" | "cari") =>
      `“${ad}” adıyla gelen ${adet} fatura daha vergi ${adet > 1 ? "nolarıyla" : "nosuyla"} ${kartlar.map((k) => `“${k}”`).join(", ")} ${kartlar.length > 1 ? "tedarikçilerinde" : "tedarikçisinde"} duruyor; ` +
      `${is === "cari" ? "bu tedarikçiye borç ya da ödeme girilse" : "bu tedarikçi listeden kaldırılsa"} ${adet > 1 ? "onlar" : "o"} da buraya geçerdi. Buradaki ${buradaki > 1 ? "faturaların" : "faturanın"} tedarikçi adını Faturalar'dan doğru firmanın adıyla değiştirin.`,
    malzemeBulunamadi: "Malzeme bulunamadı",
    malzemeDegisti: "Hammadde bu arada değişti; hiçbir şey yazılmadı. Sayfayı yenileyin.",
    malzemeVar: (ad: string) => `“${ad}” adında bir malzeme zaten var`,
    sayimBirimi: (birim: string, olanlar: readonly string[], secilen: string) => `“${birim}” birimli malzeme ${olanlar.join(" ya da ")} olarak sayılır (seçilen: ${secilen})`,
    onaylayip: "Onaylayıp yeniden kaydedin.",
    onceOnaylar: "önce Onaylar'da onaylayın ya da reddedin",

    // Onay bekleyen fiyatlar (actions/price-holds.ts, data/price-holds.ts)
    oneriGecersiz: "Bu fiyat önerisi artık geçerli değil; sayfayı yenileyin.",
    oneriYenisiVar: "Bu hammadde için yeni bir fiyat önerisi var; önce onu karara bağlayın.",
    oneriBaglanti: "Paraşüt bağlantısı değişti; bu öneri geçersiz oldu.",
    oneriKalemYok: "Faturadaki kalem artık yok (fatura kafe dışına taşınmış olabilir); bu öneri geçersiz oldu.",
    oneriYeniFatura: (tedarikci: string, gun: string) => `Bu hammaddenin daha yeni bir faturası var (${tedarikci} ${gun}); bu öneri geçersiz oldu.`,
    hammaddeYok: "Hammadde bulunamadı; sayfayı yenileyin.",
    kararGeriAlinmaz: "Bu karar artık geri alınamaz; sayfayı yenileyin.",
    kararEski: (gun: number) => `Karar ${gun} günden eski; geri alınamaz. Hammaddeler'den elle düzeltin.`,
    kararYeniFatura: (tedarikci: string, gun: string, yol: "onay" | "kapali" | "yok") =>
      `Bu karardan sonra daha yeni bir fatura geldi (${tedarikci} ${gun}); geri alınamaz.${yol === "onay" ? " Hammaddeler'den elle düzeltin." : yol === "kapali" ? " Kapatılan fiyat güncellemesini Paraşüt sayfasından açabilirsiniz." : ""}`,
    kararFiyatDegisti: "Fiyat sonradan değişti; geri alınamaz. Hammaddeler'den elle düzeltin.",
    suVeBuz: "Su ve buz maliyetsiz sayılır; fiyat yazmak için fiyat kaynağını Fatura / elle yapın",
    urunBulunamadi: "Ürün bulunamadı",
    kategoriDolu: "Bu kategoride ürün var; önce ürünleri başka kategoriye taşıyın",
    fiyatNegatif: "Fiyat negatif olamaz",
    posKomisyonu: "POS komisyonu",
    hedefMaliyetOrani: "Hedef maliyet oranı",
    fiyatBaskaYerde: (tutar: string) => `Fiyat bu arada başka bir yerde ${tutar} oldu; yazılmadı. Liste güncellendi, istersen yeniden değiştir.`,
    yuzdeOlamaz: (ad: string, deger: string) => `${ad} ${deger} olamaz; yüzde olarak yazın (ör. %10 için 10)`,

    // Faturası beklenen kasadan alım (actions/cash-out-invoices.ts)
    alimSatiriYok: "Satır bulunamadı; silinmiş olabilir. Sayfayı yenileyin.",
    alimBeklemiyor: "Bu alım artık beklemiyor: faturası geldi, Aylık harcamalar'a yazıldı ya da listeden çıkarıldı. Sayfayı yenileyin.",
    alimSatirdanFaturali:
      "Bu alımın faturası bu satırdan açıldı (Faturalar'a ekle): başka bir alımın faturası olamaz, Ayrı alım denemez. Alım iki kez sayılmasın diye gider kaydını silin.",

    // Faturasız alımı bağlı faturanın değişmeyen kategorisi ve tutarı (cari/match.ts linkedInvoiceRefusal)
    bagliAlim: {
      malAlisiOlmaz: (kategori: string) => `${kategori} faturası kafenin mal alışına girmez`,
      iadeSayilir: "Ödenecek 0 ya da eksi olursa fatura iade sayılır",
      tekFatura: (fatura: string, alimlar: readonly string[], neden: string, kalan: string) =>
        `${fatura}: ${alimlar.length === 1 ? `faturasız alım bağlı (${alimlar[0]})` : `${alimlar.length} faturasız alım bağlı`}. ` +
        `${neden}; bağlı alım gelir-giderden düşerdi. Önce Tedarikçiler'de, Hesap hareketleri'nde alımın Bağı kaldır'ına dokunun. ${kalan}`,
      /** Çok faturalı retteki bir fatura; `neden` yalnız faturaların nedeni ayrıysa */
      adi: (fatura: string, alimlar: readonly string[], neden: string | null) => `${fatura} (${alimlar.length === 1 ? alimlar[0] : `${alimlar.length} alım`}${neden ? `; ${neden}` : ""})`,
      cokFatura: (adet: number, adlar: readonly string[], neden: string | null, kalan: string) =>
        `${adet} faturaya faturasız alım bağlı: ${adlar.join("; ")}${adet > adlar.length ? ` ve ${adet - adlar.length} fatura daha` : ""}. ${neden ? `${neden}; bağlı alımlar` : "Bağlı alımlar"} gelir-giderden düşerdi. ` +
        `Önce Tedarikçiler'de, Hesap hareketleri'nde alımların Bağı kaldır'ına dokunun. ${kalan}`,
      kategoriKaldi: "Kategori değişmedi.",
      kategorilerKaldi: (bagli: number) => `Faturaların hiçbirinin kategorisi değişmedi; ${bagli === 1 ? "bağlı faturayı" : "bağlı faturaları"} ayırıp kalanları yeniden değiştirin.`,
      faturaKaldi: "Fatura kaydedilmedi.",
    },
  },
  en: {
    subeBulunamadi: "Branch not found",
    yabanciHedefYok: "The month-end estimate isn’t calculated for this branch yet, so a profit target can’t be saved.",
    hedefSifirdanBuyuk: "The profit target must be more than zero",

    kayitGitmis: "Entry not found; it may have been deleted in another session. Refresh the page.",
    tedarikciGitmis: "Supplier not found; it may have been deleted in another session. Refresh the page.",
    odemeninSayilani: (tutar) => `${tutar} of this payment is already counted towards invoices; reduce that first`,
    kasadanOdemeIleride: "A payment from the till can’t be dated after the till’s current day",
    kasaSatiriSecin: "Choose the till entry or add a new one to the till",
    alisverisBaglanmaz: "A purchase entry can’t be linked to a payment; choose a handover entry or add a new one to the till.",
    kasaSatirininGunu: (gun) => `The till entry is dated ${gun}; the payment must have the same date`,
    kasaSatirininTutari: (tutar) => `The amount must match the till entry (${tutar})`,
    subeYokYaDaPasif: "The branch wasn’t found or is inactive (refresh the page)",
    hangiKasadan: "Which branch’s till was this paid from? Choose the branch",
    alimFaturali: "A purchase linked to an invoice can’t be deleted; remove the link first",
    alimBirFaturada: "This purchase is linked to an invoice; mark the invoice as paid",
    alimOdenmis: "This purchase is already paid",
    alimHesabiDegisti: "The supplier’s account changed in the meantime; ask for the card again.",
    alimSilinmis: "Purchase not found; it may have been deleted. Refresh the page.",
    alimYok: "Purchase not found; refresh the page.",
    vadeDegisti: "The due date or the payment status changed in the meantime; ask for the card again.",
    vadeAlimdanOnce: "The due date can’t be before the purchase date",
    alimIleride: "The purchase date can’t be in the future",
    alimFaturayaBagli: "It is linked to an invoice; remove the link first",
    alimaSayilandanAz: (tutar: string) => `Payments of ${tutar} are counted against this purchase; the amount can’t be less than that`,
    harcamaSecin: "Choose the expense record",
    harcamaGitmis: "Expense record not found; it may have been deleted. Refresh the page.",
    harcamaBaskaBorcta: "This expense record is linked to another debt",
    harcamaPesin: "An expense written from the till is a cash purchase; it can’t be linked to a debt",
    harcamaKartla: "An expense entered with the company card in AsilPOS is already paid; it can’t be linked to a debt",
    harcamaUzak: "The expense record can be at most 31 days away from the purchase date",
    dagitimSecin: "Choose what to remove from the payment",
    dagitimYok: "What this payment was counted towards has changed. Refresh the page.",
    kalemKapali: "The chosen item isn’t open for this supplier; refresh the page.",
    kalemIkiKez: (kalem) => `${kalem} is chosen twice`,
    kalemeTutar: (kalem) => `Enter an amount for ${kalem}`,
    kalemKalani: (kalem, tutar) => `${kalem} has ${tutar} left to pay`,
    sayilanFazla: "The counted amount is more than the payment",
    faturaninAdi: (gun) => `Invoice of ${gun}`,
    aliminAdi: (gun) => `Purchase of ${gun}`,

    faturayaSayilmis: (kim, gunler, tutar) =>
      `${kim}${tutar} from ${gunler.length > 1 ? `the payments of ${gunler.slice(0, -1).join(", ")} and ${gunler.at(-1)}` : gunler[0] ? `the payment of ${gunler[0]}` : "a supplier payment"} is counted towards this invoice; to mark it unpaid, remove it from the payment in the supplier’s account entries.`,
    odemeGunuIleride: "The payment date can’t be in the future",
    faturalarGitmis: "Invoices not found; they may have been deleted. Refresh the page.",
    faturaSubesiDegisti: "The invoice’s branch changed in the meantime; ask for the card again.",
    faturalarOdenmis: "The chosen invoices are already paid; nothing was changed.",
    hesapDegisti: "The payment counted from the supplier’s account towards this invoice changed in the meantime; ask for the card again.",
    geriAlinacakYok: "There is nothing to undo",
    faturaYok: "Invoice not found",
    faturaSilinmis: "Invoice not found (it may have been deleted)",
    faturaOdenmisGorunuyor: "This invoice is already marked as paid",

    gecersizGeriAlma: "This can’t be undone",
    hatirlaticiSilinmis: "Reminder not found (it may have been deleted)",
    hatirlaticiOdendiktenSonra: "The reminder changed after it was paid (paid again, postponed or edited); correct it by editing its date",
    hatirlaticiBuArada: "The reminder changed in the meantime; the page was refreshed, try again",
    kapaliErtelenmez: "A reminder that is off can’t be postponed",
    siradakiDoneme: (gun, adim) => `The next one is due on ${gun}; postponing by ${adim === "month" ? "a month" : "a week"} would show the same payment twice. Postpone it for less or edit the date.`,
    odemeListedeYok: "This payment is no longer in the list (it may have been undone or be more than 30 days old)",
    odemeSilinmis: "Payment not found (it may have been deleted)",

    ekranParadaKapali: (ekran) => `${ekran} can’t be used in this branch’s currency yet`,
    buEkran: "This screen",
    ozellikKapali: (ozellik) => `${ozellik}: not used in this branch`,

    ayniUrunVar: (ad, boy) => `“${ad} · ${boy}” already exists; choose another size or change the name`,
    kopyalanacakYok: "The product to copy wasn’t found; refresh the page and try again",
    urunYok: "Product not found; refresh the page",
    urunMenudenKalkmis: "This product was removed from the menu; refresh the page",
    bagliUrununSubeleri: "This product is linked to the laffogato.net menu, so its branches follow the site and can’t be changed here yet.",
    subeAcikDegil: "This branch isn’t open; refresh the page",
    sonSube: "The product isn’t sold in any other branch; remove it from the menu instead.",
    urununSatiriYok: "The product has no sizes; refresh the page",
    yabanciMenuSubesi: (sube, para) => `Products and prices can’t be added to this branch’s menu from here: product prices are kept in Turkish lira and the currency of ${sube} is ${para}.`,

    tedarikciDegismis: "Supplier not found; it may have been changed in another session. Refresh the page.",
    adiOkunamayanFaturalar: "These are invoices whose supplier name couldn’t be read in Paraşüt; they move to their real suppliers at the next sync.",
    adiylaGelenler: (ad, adet, kartlar, buradaki, is) =>
      `${adet} more ${adet > 1 ? "invoices" : "invoice"} in the name “${ad}” ${adet > 1 ? "sit" : "sits"} under ${kartlar.map((k) => `“${k}”`).join(", ")} by tax number; ` +
      `if ${is === "cari" ? "a debt or payment were entered for this supplier" : "this supplier were removed from the list"}, ${adet > 1 ? "they" : "it"} would move here too. In Invoices, change the supplier name on the ${buradaki > 1 ? "invoices" : "invoice"} here to the right company’s name.`,
    malzemeBulunamadi: "Ingredient not found",
    malzemeDegisti: "The ingredient changed in the meantime; nothing was saved. Refresh the page.",
    malzemeVar: (ad) => `There is already an ingredient called “${ad}”`,
    sayimBirimi: (birim, olanlar, secilen) => `An ingredient in “${birim}” is counted in ${olanlar.join(" or ")} (chosen: ${secilen})`,
    onaylayip: "Confirm and save again.",
    onceOnaylar: "approve or decline it under Approvals first",

    oneriGecersiz: "This price suggestion is no longer valid; refresh the page.",
    oneriYenisiVar: "There is a new price suggestion for this ingredient; decide on that one first.",
    oneriBaglanti: "The Paraşüt link changed; this suggestion is no longer valid.",
    oneriKalemYok: "The invoice line is gone (the invoice may have been moved out of the café); this suggestion is no longer valid.",
    oneriYeniFatura: (tedarikci, gun) => `There is a newer invoice for this ingredient (${tedarikci} ${gun}); this suggestion is no longer valid.`,
    hammaddeYok: "Ingredient not found; refresh the page.",
    kararGeriAlinmaz: "This decision can no longer be undone; refresh the page.",
    kararEski: (gun) => `The decision is older than ${gun === 1 ? "1 day" : `${gun} days`} and can’t be undone. Correct it under Ingredients.`,
    kararYeniFatura: (tedarikci, gun, yol) =>
      `A newer invoice arrived after this decision (${tedarikci} ${gun}); it can’t be undone.${yol === "onay" ? " Correct it under Ingredients." : yol === "kapali" ? " You can turn price updates back on from the Paraşüt page." : ""}`,
    kararFiyatDegisti: "The price changed afterwards; it can’t be undone. Correct it under Ingredients.",
    suVeBuz: "Water and ice count as free of cost; to enter a price, set the price source to Invoice / manual",
    urunBulunamadi: "Product not found",
    kategoriDolu: "There are products in this category; move them to another category first",
    fiyatNegatif: "The price can’t be negative",
    posKomisyonu: "POS commission",
    hedefMaliyetOrani: "Target cost ratio",
    fiyatBaskaYerde: (tutar) => `The price was changed to ${tutar} somewhere else in the meantime; nothing was saved. The list is up to date now, change it again if you want to.`,
    yuzdeOlamaz: (ad, deger) => `${ad} can’t be ${deger}; enter it as a percentage (e.g. 10 for 10%)`,

    alimSatiriYok: "Line not found; it may have been deleted. Refresh the page.",
    alimBeklemiyor: "This purchase is no longer waiting: its invoice arrived, it was written to Monthly spending or it left the list. Refresh the page.",
    alimSatirdanFaturali:
      "This purchase’s invoice was added from this line, so it can’t belong to another purchase and the purchase can’t be marked as a separate one. Delete its spending entry so that the purchase isn’t counted twice.",

    bagliAlim: {
      malAlisiOlmaz: (kategori) => `An invoice in ${kategori} isn’t part of the café’s goods purchases`,
      iadeSayilir: "With an amount to pay of 0 or less, the invoice counts as a refund",
      tekFatura: (fatura, alimlar, neden, kalan) =>
        `${fatura}: ${alimlar.length === 1 ? `a purchase without an invoice is linked to it (${alimlar[0]})` : `${alimlar.length} purchases without an invoice are linked to it`}. ` +
        `${neden}, so the linked ${alimlar.length === 1 ? "purchase" : "purchases"} would drop out of income & expenses. Remove the link in the supplier’s account entries first. ${kalan}`,
      adi: (fatura, alimlar, neden) => `${fatura} (${alimlar.length === 1 ? alimlar[0] : `${alimlar.length} purchases`}${neden ? `; ${neden}` : ""})`,
      cokFatura: (adet, adlar, neden, kalan) =>
        `Purchases without an invoice are linked to ${adet} invoices: ${adlar.join("; ")}${adet > adlar.length ? ` and ${adet - adlar.length} more` : ""}. ${neden ? `${neden}, so the linked purchases` : "The linked purchases"} would drop out of income & expenses. ` +
        `Remove the links in the suppliers’ account entries first. ${kalan}`,
      kategoriKaldi: "The category wasn’t changed.",
      kategorilerKaldi: (bagli) => `None of the categories were changed; leave out the linked ${bagli === 1 ? "invoice" : "invoices"} and change the rest again.`,
      faturaKaldi: "The invoice wasn’t saved.",
    },
  },
});
hatalariKaydet(kararHata);
