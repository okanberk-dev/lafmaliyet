import { asilposDurumMetin } from "@/lib/asilpos/durum-metin";
import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

const TR = asilposDurumMetin.tr;
const EN = asilposDurumMetin.en;

/**
 * AsilPOS kasasının kartı okuyanın dilinde (docs/DIL.md): Ayarlar › AsilPOS (kasa) ve şubenin sayfasındaki kasa durumu.
 * Bağlantının durumunun ve retlerin cümleleri src/lib/asilpos/durum-metin.ts'te. Sayı, gün ve saat biçimlenmiş metin gelir
 */
export const asilposKartMetin = katalog("AsilPOS kartı", {
  tr: {
    baslik: "AsilPOS (kasa)",
    okunamadiOzet: "Durum okunamadı",
    okunamadi: "AsilPOS bağlantısının durumu okunamadı; sayfayı yenileyin",
    kasaOkunamadi: "Kasanın durumu okunamadı; sayfayı yenileyin",
    aciklama: "Kafenin kasası AsilPOS her iş gününü kapanışta buraya gönderir.",
    denemeAciklama: `Geçiş günü seçilene kadar gelen günler deneme sayılır: ürün satışları sayılmaz, Kasa raporu yazılmaz. ${TR.raporKalir}`,
    ve: "ve",
    kaynak: {
      panel: "Anahtar panelde saklı (şifreli).",
      ortam: "Anahtar sunucunun ayarında.",
      yok: "Anahtar yok.",
      git: "Şube ayarları › AsilPOS bağlantısı",
    },
    uclar: {
      baslik: "Uzaktan ve site anahtarı",
      uyguladi: (kasalar: string) => `${kasalar} güncel değerleri uyguladı`,
      uygulayacak: (kasalar: string) => `${kasalar} gün kapanınca uygulayacak`,
      sonSinama: (an: string) => `Son sınama ${an}.`,
      degisti: "Değerler son sınamadan sonra değişti; kasa sorunca ya da düğmeyle yeniden sınanır.",
      sinanmadi: "Henüz sınanmadı.",
      kasalar: (durum: string) => `Kasalar: ${durum}.`,
      soranYok: (gun: number) => `Son ${gun} günde bağlantıyı soran kasa yok.`,
      neYapilmali: "Ne yapılmalı",
      sina: "Anahtarları sına",
      sinaniyor: "Sınanıyor…",
      uyumlu: "Anahtarlar uyumlu",
      eski: "Panelin anahtarı eski",
      uyusmuyor: "Anahtar uyuşmuyor",
    },
    gecis: {
      etiket: "AsilPOS'a geçiş günü:",
      yok: "yok (gelen günler deneme)",
      degistirmek: "Geçiş gününü değiştirmek",
    },
    ret: {
      bekleniyor: (gun: string) => `AsilPOS'tan Gönder bekleniyor · ${gun}`,
      reddedildi: (gun: string, an: string, kod: number) => `${gun} reddedildi · ${an} · ${kod}`,
      sonRet: (an: string, kod: number) => `Son gönderim reddedildi · ${an} · ${kod}`,
      oncekiRet: (an: string, kod: number) => `Önceki ret · ${an} · ${kod}`,
      gunuSil: "Bu günün AsilPOS kaydını sil",
      sonraGeldi: "O günden beri gün sonları geliyor.",
    },
    gunler: {
      baslik: "Gelen günler",
      sinirli: (n: number, toplam: string) => `Gelen günler (son ${n}; toplam ${toplam})`,
      sayiliyor: "Sayılıyor",
      deneme: "Deneme",
      denemeIpucu: "Geçiş gününden önce: ürün satışları sayılmaz, yazılmış Kasa raporu sayılır",
      fis: (n: string) => `${n} fiş`,
      satir: (n: string) => `${n} satır`,
      alindi: (an: string) => `alındı ${an}`,
    },
    sil: {
      baslik: (gun: string) => `${gun} AsilPOS kaydını sil`,
      aciklama: (z: number, satir: number) => `Günün özeti (Z ${z}) ve ${satir} satış satırı silinir; geri alınamaz. ${TR.gonderIpucu}`,
      onay: "Sil",
      silindi: (gun: string, z: number, satir: number) => `${gun} silindi (Z ${z}, ${satir} satır)`,
    },
    adlar: {
      yabanci: (ulke: string) => `Bu şubenin satırları ürüne bağlanmaz (${ulke} kataloğu ayrı).`,
      baslik: (n: string) => `Ürüne bağlanamayan POS adları: ${n}`,
      sinirli: (n: string) => `Ürüne bağlanamayan POS adları: ${n}. Bağlamak bütün Türk lirası şubelerini etkiler; o şubelerin hepsini gören yönetici yapar.`,
      ipucu: (gecisVar: boolean) =>
        `${gecisVar ? "Geçiş gününden önceki günlerde hiçbir hesaba girmez; sonrasında" : "Geçiş günü seçilene kadar hiçbir hesaba girmez; sonra"} ciroya girer, maliyeti ortalama maliyet oranıyla tahmin edilir, stoğa ve Tutarlılık'a girmez. Adı buradan bir ürüne bağlayın ya da ürünü Ürünler › Site menüsü'nde sitenin kalemine bağlayın; kayıtlı günler de güncellenir.`,
      ikramBaslik: (n: string) => `İkramda ürüne bağlanamayan POS adları: ${n}`,
      ikramIpucu:
        "İkram, zayi ya da hazırlandıktan sonra iptal edilen ama ürüne bağlanamayan kalem Tutarlılık'a girmez. Adı buradan bir ürüne bağlayın ya da ürünü Ürünler › Site menüsü'nde sitenin kalemine bağlayın; geçmiş günlerin ikramı da o ürünle sayılır.",
      miktar: (adet: string, gun: string) => `${adet} adet · ${gun} gün`,
      ikramMiktar: (adet: string, gun: string) => `${adet} adet · ${gun} gün`,
      bagla: "Bağla",
      dahasi: (n: string, ikram: boolean) => `ve ${n} ad daha (en çok ${ikram ? "ikram edilen" : "satılan"} 10 ad gösteriliyor)`,
      pencere: (ad: string, adet: string) => `${ad} (${adet} adet, AsilPOS)`,
      hizmet: "HİZMET olarak işaretlendi",
      baglandi: "Bağlandı",
      ikramBaglandi: (ad: string) => `“${ad}”: AsilPOS'un ikramı bu ürünle sayılıyor (geçmiş günler de); sonraki gün sonlarında otomatik tanınacak.`,
      satirBaglandi: (ad: string, n: string) => `“${ad}”: ${n} AsilPOS satırı bağlandı; sonraki gün sonlarında otomatik tanınacak.`,
    },
  },
  en: {
    baslik: "AsilPOS (till)",
    okunamadiOzet: "Status couldn’t be read",
    okunamadi: "The status of the AsilPOS connection couldn’t be read; refresh the page",
    kasaOkunamadi: "The till’s status couldn’t be read; refresh the page",
    aciklama: "The AsilPOS till sends each business day here when the day is closed.",
    denemeAciklama: `Until a switch-over day is set, the days that arrive count as a trial: product sales aren’t counted and no Cash report is written. ${EN.raporKalir}`,
    ve: "and",
    kaynak: {
      panel: "The key is kept in the panel (encrypted).",
      ortam: "The key is in the server’s settings.",
      yok: "No key.",
      git: "Branch settings › AsilPOS connection",
    },
    uclar: {
      baslik: "Remote console and site key",
      uyguladi: (kasalar) => `current values applied: ${kasalar}`,
      uygulayacak: (kasalar) => `applied when the day is closed: ${kasalar}`,
      sonSinama: (an) => `Last tested ${an}.`,
      degisti: "The values changed after the last test; they are tested again when a till asks or with the button.",
      sinanmadi: "Not tested yet.",
      kasalar: (durum) => `Tills: ${durum}.`,
      soranYok: (gun) => `No till has asked about the connection in the last ${cogul(gun, "day", "days")}.`,
      neYapilmali: "What to do",
      sina: "Test the keys",
      sinaniyor: "Testing…",
      uyumlu: "The keys match",
      eski: "The panel’s key is out of date",
      uyusmuyor: "The keys don’t match",
    },
    gecis: {
      etiket: "Switch-over day to AsilPOS:",
      yok: "none (days that arrive are a trial)",
      degistirmek: "To change the switch-over day",
    },
    ret: {
      bekleniyor: (gun) => `Waiting for Send in AsilPOS · ${gun}`,
      reddedildi: (gun, an, kod) => `${gun} was rejected · ${an} · ${kod}`,
      sonRet: (an, kod) => `The last end of day was rejected · ${an} · ${kod}`,
      oncekiRet: (an, kod) => `Earlier rejection · ${an} · ${kod}`,
      gunuSil: "Delete this day’s AsilPOS record",
      sonraGeldi: "Ends of day have arrived since then.",
    },
    gunler: {
      baslik: "Days received",
      sinirli: (n, toplam) => `Days received (last ${n}; ${toplam} in all)`,
      sayiliyor: "Counted",
      deneme: "Trial",
      denemeIpucu: "Before the switch-over day: product sales aren’t counted, a Cash report already saved is",
      fis: (n) => cogul(n, "receipt", "receipts"),
      satir: (n) => cogul(n, "line", "lines"),
      alindi: (an) => `received ${an}`,
    },
    sil: {
      baslik: (gun) => `Delete the AsilPOS record for ${gun}`,
      aciklama: (z, satir) => `The day’s summary (Z ${z}) and ${cogul(satir, "sales line", "sales lines")} will be deleted; this can’t be undone. ${EN.gonderIpucu}`,
      onay: "Delete",
      silindi: (gun, z, satir) => `${gun} deleted (Z ${z}, ${cogul(satir, "line", "lines")})`,
    },
    adlar: {
      yabanci: (ulke) => `This branch’s lines aren’t linked to products (the ${ulke} catalogue is separate).`,
      baslik: (n) => `POS names not linked to a product: ${n}`,
      sinirli: (n) => `POS names not linked to a product: ${n}. Linking affects every Turkish lira branch; an admin who sees all of those branches does it.`,
      ipucu: (gecisVar) =>
        `${gecisVar ? "On days before the switch-over day they aren’t counted anywhere; after it" : "Until a switch-over day is set they aren’t counted anywhere; after that"} they count in sales, their cost is estimated from the average cost ratio, and they aren’t in stock or Consistency. Link the name to a product here, or link the product to the website’s item under Products › Website menu; saved days are updated too.`,
      ikramBaslik: (n) => `No-charge POS names not linked to a product: ${n}`,
      ikramIpucu:
        "An item given at no charge, wasted, or cancelled after it was made isn’t in Consistency until it is linked to a product. Link the name to a product here, or link the product to the website’s item under Products › Website menu; no-charge items on past days are counted with that product too.",
      miktar: (adet, gun) => `${adet} sold · ${cogul(gun, "day", "days")}`,
      ikramMiktar: (adet, gun) => `${adet} no-charge · ${cogul(gun, "day", "days")}`,
      bagla: "Link",
      dahasi: (n, ikram) => `and ${cogul(n, "more name", "more names")} (showing up to 10 ${ikram ? "no-charge" : "sold"} names)`,
      pencere: (ad, adet) => `${ad} (${adet}, AsilPOS)`,
      hizmet: "Marked as a service",
      baglandi: "Linked",
      ikramBaglandi: (ad) => `“${ad}”: no-charge items from AsilPOS now count with this product (past days too); later ends of day recognise it automatically.`,
      satirBaglandi: (ad, n) => `“${ad}”: ${cogul(n, "AsilPOS line", "AsilPOS lines")} linked; later ends of day recognise it automatically.`,
    },
  },
});

/** Ayarlar'ın açılıp kapanan bölümü (section-card.tsx): dil sağlayıcısı olmayan bölümlerde Türkçe */
export const bolumKartiMetin = katalog("Ayarlar bölümü", {
  tr: { degisti: "değişti" },
  en: { degisti: "changed" },
});
