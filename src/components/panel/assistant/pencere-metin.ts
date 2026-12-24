/** Panel asistanının penceresi: başlık, karşılama, düğmeler, duyurular, sohbet geçmişi, sesle soru ve öneri şeridi (docs/ASISTAN.md) */

import type { Dil } from "@/lib/dil";
import { katalog } from "@/lib/dil/katalog";
import { cogul } from "@/lib/dil/cogul";

export const pencereMetin = katalog("asistan penceresi", {
  tr: {
    ad: "Panel asistanı",
    altAd: "Panelin verisine bakar; onayınızla küçük işleri yapar",
    sesli: "Sesli asistan",
    sekmeler: "Asistan",
    kapat: "Kapat",
    konusma: "Konuşma",
    yeniSohbet: "Yeni sohbet",
    karsilama: {
      yonetici:
        "Merhaba! AsilPOS gün sonları ve günlük satışlar, kasa, vardiya, Tükendi, bekleyen işler, ciro, kâr, tedarikçi borçları, ödemeler ve panelin nasıl kullanıldığı hakkında sorabilirsiniz. Tükendi, fiyat, ödendi işareti, hatırlatıcı, vardiya gibi küçük işleri onay kartıyla hazırlarım: siz Onayla'ya basmadan hiçbir şey değişmez. Silme, toplu ve riskli işleri yapmam; onlarda ekranın bağlantısını ve adımları veririm.",
      mudur:
        "Merhaba! Şubenizde biten ve azalan malzemelere, son mal girişlerine bakarım. Vardiya, zayi / ikram ve stok sayımı işlerini onay kartıyla hazırlarım: siz Onayla'ya basmadan hiçbir şey değişmez. Maaş, maliyet, kâr ve öteki şubeler bu asistanda yok.",
      kisa: "Panelin verisine bakarım. Küçük işleri onay kartıyla hazırlarım; siz Onayla'ya basmadan hiçbir şey değişmez.",
    },
    kapi: {
      acilamadi: "Asistan şu an açılamadı.",
      kapali: "Asistan şu an kapalı.",
      sinir: (n: number) => `Bugünkü soru sınırı doldu (${n}); yarın yeniden açılır.`,
    },
    hata: {
      oturum: "Oturum kapanmış; sayfayı yenileyip yeniden giriş yapın.",
      ulasilamadi: "Asistana ulaşılamadı. Yeniden deneyin.",
      internet: "Asistana ulaşılamadı. İnterneti kontrol edip yeniden deneyin.",
      yarida: "Bağlantı yarıda kesildi. Yeniden deneyin.",
      alinamadi: "Yanıt alınamadı. Yeniden deneyin.",
    },
    duyuru: {
      yanitliyor: "Asistan yanıtlıyor",
      kartHazir: "Onay kartı hazır: kontrol edip Onayla'ya basın",
      oneriHazir: "Asistanın önerisi: onay kartı hazır. Kontrol edip Onayla'ya basın",
      durduruldu: "Durduruldu",
      kopyalandi: "Yanıt kopyalandı",
      kopyalanamadi: "Kopyalanamadı",
      fisYukleniyor: "Fiş fotoğrafı yükleniyor",
      fisEklenemedi: "Fiş fotoğrafı eklenemedi",
      fisEklendi: "Fiş fotoğrafı eklendi; gönderince asistan kartı hazırlar",
    },
    yanit: {
      kopyala: "Kopyala",
      kopyalandi: "Kopyalandı",
      yenidenSor: "Yeniden sor",
      yenidenSorNot: "Son soruyu yeniden sorar (bir soru sayılır)",
      arac: (ad: string) => `${ad} hazırlanıyor…`,
      yaziyor: "Yazıyor",
      onerilenSorular: "Önerilen sorular",
    },
    derin: {
      ad: "Derin analiz",
      not: "Derin analiz: daha ayrıntılı bakar, daha uzun sürer (en çok ~55 sn; tur sayısını çoğu zaman süre sınırlar); 2 soru sayılır",
      hakYok: "Derin analiz için en az 2 soru hakkı gerekir",
      kisa: "Daha uzun sürer · 2 soru sayılır",
    },
    fis: {
      ekli: "Eklenen fiş fotoğrafı",
      eklendi: "Fiş eklendi",
      kaldir: "Fiş fotoğrafını kaldır",
      kaldirNot: "Kaldır (fotoğraf kayda bağlanmaz)",
      ekle: "Fiş fotoğrafı ekle",
      ekleNot: "Fiş fotoğrafı ekle: okunur, asistan harcama ya da kasadan çıkan kartı hazırlar",
    },
    kutu: {
      ad: "Sorunuz",
      yer: "Sorunuzu yazın…",
      fisliYer: "Ne yapılsın? (boş bırakırsanız kartı hazırlanır)",
      durdur: "Durdur",
      gonder: "Gönder",
      gonderNot: "Gönder (Enter)",
      uzun: (enCok: string, n: string) => `Soru en çok ${enCok} karakter olabilir (${n}).`,
      kalan: (n: number) => `Bugün ${n} soru hakkı kaldı. Önemli rakamları ekranda kontrol edin.`,
      altSatir: "Claude ile çalışır; önemli rakamları ekranda kontrol edin. Shift+Enter: yeni satır.",
    },
    gecmis: {
      ad: "Sohbet geçmişi",
      son: "Son sohbetler",
      don: "Sohbete dön",
      soru: (n: number) => `${n} soru`,
      acik: "açık",
      sil: "Sil",
      silAdi: (baslik: string) => `Sil: ${baslik}`,
      bos: "Henüz kayıtlı sohbet yok.",
      not: (n: number) => `Son ${n} sohbet yalnız bu cihazda ve yalnız sizin için durur; onay kartlarının yalnız başlığı ve durumu saklanır. Çıkış yapınca silinir.`,
    },
    ses: {
      sor: "Sesle sor",
      sorNot: "Sesle sor (Türkçe)",
      durdur: "Dinlemeyi durdur",
      baslamadi: "Ses tanıma başlatılamadı.",
    },
    oneri: {
      yanitYok: "Sunucudan yanıt alınamadı. Yeniden deneyin; hiçbir şey değişmedi.",
      kapatildi: (gun: number) => `Öneri kapatıldı; ${gun} gün gelmez.`,
      onaysiz: "Kartı onaylamadıkça hiçbir şey değişmez.",
      hazirlaniyor: "Hazırlanıyor…",
      kartAsistanda: "Kart asistanda",
      kartiAc: "Kartı aç",
      kapat: "Kapat",
      kapatAdi: (gun: number) => `Öneriyi kapat (${gun} gün gelmez)`,
    },
  },
  en: {
    ad: "Panel assistant",
    altAd: "Looks at the panel’s data; does small jobs with your approval",
    sesli: "Voice assistant",
    sekmeler: "Assistant",
    kapat: "Close",
    konusma: "Conversation",
    yeniSohbet: "New chat",
    karsilama: {
      yonetici:
        "Hello! You can ask about AsilPOS end of day reports and daily sales, the till, shifts, Sold out, pending jobs, revenue, profit, supplier debts, payments and how to use the panel. I prepare small jobs such as Sold out, prices, marking as paid, reminders and shifts on an approval card: nothing changes until you press Approve. I don’t delete anything or do bulk or risky jobs; for those I give you the link to the screen and the steps.",
      mudur:
        "Hello! I look at the stock that has run out or is running low in your branch, and at recent goods in. I prepare shifts, waste / comps and stock counts on an approval card: nothing changes until you press Approve. Pay, costs, profit and other branches aren’t available in this assistant.",
      kisa: "I look at the panel’s data. I prepare small jobs on an approval card; nothing changes until you press Approve.",
    },
    kapi: {
      acilamadi: "The assistant couldn’t be opened right now.",
      kapali: "The assistant is off right now.",
      sinir: (n) => `Today’s question limit has been reached (${n}); it opens again tomorrow.`,
    },
    hata: {
      oturum: "You’ve been signed out; refresh the page and sign in again.",
      ulasilamadi: "Couldn’t reach the assistant. Try again.",
      internet: "Couldn’t reach the assistant. Check your internet connection and try again.",
      yarida: "The connection was cut off. Try again.",
      alinamadi: "Couldn’t get an answer. Try again.",
    },
    duyuru: {
      yanitliyor: "The assistant is answering",
      kartHazir: "The approval card is ready: check it and press Approve",
      oneriHazir: "Suggestion from the assistant: the approval card is ready. Check it and press Approve",
      durduruldu: "Stopped",
      kopyalandi: "Answer copied",
      kopyalanamadi: "Couldn’t copy",
      fisYukleniyor: "Uploading the receipt photo",
      fisEklenemedi: "Couldn’t add the receipt photo",
      fisEklendi: "Receipt photo added; the assistant prepares the card when you send",
    },
    yanit: {
      kopyala: "Copy",
      kopyalandi: "Copied",
      yenidenSor: "Ask again",
      yenidenSorNot: "Asks the last question again (counts as one question)",
      arac: (ad) => `${ad}: working on it…`,
      yaziyor: "Typing",
      onerilenSorular: "Suggested questions",
    },
    derin: {
      ad: "Deep analysis",
      not: "Deep analysis: looks in more detail and takes longer (up to about 55 seconds; the time usually sets the limit); counts as 2 questions",
      hakYok: "Deep analysis needs at least 2 questions left",
      kisa: "Takes longer · counts as 2 questions",
    },
    fis: {
      ekli: "Added receipt photo",
      eklendi: "Receipt added",
      kaldir: "Remove the receipt photo",
      kaldirNot: "Remove (the photo isn’t linked to a record)",
      ekle: "Add a receipt photo",
      ekleNot: "Add a receipt photo: it’s read, and the assistant prepares an expense or cash-out card",
    },
    kutu: {
      ad: "Your question",
      yer: "Type your question…",
      fisliYer: "What should be done? (leave empty to prepare the card)",
      durdur: "Stop",
      gonder: "Send",
      gonderNot: "Send (Enter)",
      uzun: (enCok, n) => `A question can be at most ${enCok} characters (${n}).`,
      kalan: (n) => `${cogul(n, "question", "questions")} left today. Check important figures on the screen.`,
      altSatir: "Runs on Claude; check important figures on the screen. Shift+Enter: new line.",
    },
    gecmis: {
      ad: "Chat history",
      son: "Recent chats",
      don: "Back to the chat",
      soru: (n) => cogul(n, "question", "questions"),
      acik: "open",
      sil: "Delete",
      silAdi: (baslik) => `Delete: ${baslik}`,
      bos: "No saved chats yet.",
      not: (n) => `The last ${cogul(n, "chat", "chats")} stay only on this device and only for you; for approval cards only the title and the status are kept. They’re deleted when you sign out.`,
    },
    ses: {
      sor: "Ask by voice",
      sorNot: "Ask by voice (English)",
      durdur: "Stop listening",
      baslamadi: "Speech recognition couldn’t start.",
    },
    oneri: {
      yanitYok: "No answer from the server. Try again; nothing has changed.",
      kapatildi: (gun) => `Suggestion closed; it won’t come back for ${cogul(gun, "day", "days")}.`,
      onaysiz: "Nothing changes until you approve the card.",
      hazirlaniyor: "Preparing…",
      kartAsistanda: "Card is in the assistant",
      kartiAc: "Open the card",
      kapat: "Close",
      kapatAdi: (gun) => `Close the suggestion (doesn’t come back for ${cogul(gun, "day", "days")})`,
    },
  },
});

/**
 * Asistanın ucundan dönen hatanın ekrandaki metni: sunucununki, yoksa `genel`. Oturum kapanınca (401) sunucu kişinin dilini
 * bilmez (giriş sayfasının dilinde yazar): pencere kendi metnini gösterir
 */
export const ucHatasi = (status: number, sunucu: string | undefined, genel: string, dil: Dil): string => (status === 401 ? pencereMetin(dil).hata.oturum : (sunucu ?? genel));
