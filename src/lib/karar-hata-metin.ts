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
    alimSilinmis: "Alım bulunamadı; silinmiş olabilir. Sayfayı yenileyin.",
    alimYok: "Alım bulunamadı; sayfayı yenileyin.",
    vadeAlimdanOnce: "Vade alım gününden önce olamaz",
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
    suVeBuz: "Su ve buz maliyetsiz sayılır; fiyat yazmak için fiyat kaynağını Fatura / elle yapın",
    urunBulunamadi: "Ürün bulunamadı",
    kategoriDolu: "Bu kategoride ürün var; önce ürünleri başka kategoriye taşıyın",
    fiyatNegatif: "Fiyat negatif olamaz",
    posKomisyonu: "POS komisyonu",
    hedefMaliyetOrani: "Hedef maliyet oranı",
    fiyatBaskaYerde: (tutar: string) => `Fiyat bu arada başka bir yerde ${tutar} oldu; yazılmadı. Liste güncellendi, istersen yeniden değiştir.`,
    yuzdeOlamaz: (ad: string, deger: string) => `${ad} ${deger} olamaz; yüzde olarak yazın (ör. %10 için 10)`,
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
    alimSilinmis: "Purchase not found; it may have been deleted. Refresh the page.",
    alimYok: "Purchase not found; refresh the page.",
    vadeAlimdanOnce: "The due date can’t be before the purchase date",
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
    suVeBuz: "Water and ice count as free of cost; to enter a price, set the price source to Invoice / manual",
    urunBulunamadi: "Product not found",
    kategoriDolu: "There are products in this category; move them to another category first",
    fiyatNegatif: "The price can’t be negative",
    posKomisyonu: "POS commission",
    hedefMaliyetOrani: "Target cost ratio",
    fiyatBaskaYerde: (tutar) => `The price was changed to ${tutar} somewhere else in the meantime; nothing was saved. The list is up to date now, change it again if you want to.`,
    yuzdeOlamaz: (ad, deger) => `${ad} can’t be ${deger}; enter it as a percentage (e.g. 10 for 10%)`,
  },
});
hatalariKaydet(kararHata);
