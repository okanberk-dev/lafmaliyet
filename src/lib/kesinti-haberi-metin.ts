/**
 * Panel veritabanına ulaşamayınca sahibe giden e-postanın metni (src/server/notify/kesinti-haberi.ts). Nedeni uyarı kodlarından
 * gelir (uyari-metin.ts P-101…P-108); burada yalnız sahibin yapacağı. E-posta bugün hep Türkçe gider: alıcının dili de veritabanında
 */

import { katalog } from "./dil/katalog";

export const kesintiHaberiMetin = katalog("veritabanı kesinti e-postası", {
  tr: {
    ustSatir: "Sistem uyarısı",
    kasalar: "Kasalar satışı sürdürüyor. Gün sonları ve stok kayıtları kasada bekliyor; panel açılınca kendiliğinden gelir.",
    neden: {
      yanit_yok: "Veritabanının sunucusuna bağlanılıyor ama yanıt gelmiyor.",
      baska: "Veritabanı yeniden başlıyor ya da kısa süre bağlantı almıyor.",
    },
    neYapilir: "Ne yapılır",
    yap: {
      kota: "Veritabanı hizmetinin planını yükseltin (Vercel › Storage › Settings) ya da yeni dönemi bekleyin. Kayıtlar silinmez.",
      dolu: "Çoğu zaman birkaç dakikada geçer. Sürerse veritabanının sunucusunda açık bağlantılara baktırın.",
      kimlik: "Panelin veritabanı ayarındaki kullanıcı adı, parola ya da veritabanı adı değişmiş; ayar düzeltilip panel yeniden yayınlanmalı.",
      adres: "Veritabanının sunucusu çalışıyor mu bakın. Taşındıysa ya da silindiyse panelin ayarındaki adres düzeltilmeli.",
      sertifika: "Veritabanının güvenlik sertifikası ya da panelin bağlantı ayarı düzeltilmeli.",
      ayar: "Panelin ayarında veritabanının adresi eksik ya da okunamıyor; girilip panel yeniden yayınlanmalı.",
      yanit_yok: "Çoğu zaman kendiliğinden geçer. Sürerse veritabanı hizmetinin durum sayfasına bakın.",
      baska: "Çoğu zaman birkaç dakikada geçer. Sürerse veritabanı hizmetinin durum sayfasına bakın.",
    },
    dugme: "Şimdiki durumu gör",
    dugmeNotu: (yazi: string) => `Açılan sayfada ${yazi} yazıyorsa panel düzelmiştir.`,
    altNot: "Bu haber panel kapalı kaldıkça günde en çok bir kez gider.",
  },
  en: {
    ustSatir: "System warning",
    kasalar: "The tills keep selling. Day ends and stock records wait at the till and arrive on their own once the panel is back.",
    neden: {
      yanit_yok: "The panel reaches the database server but gets no answer.",
      baska: "The database is restarting or isn’t accepting connections for a short time.",
    },
    neYapilir: "What to do",
    yap: {
      kota: "Upgrade the database plan (Vercel › Storage › Settings) or wait for the new period. No records are deleted.",
      dolu: "This usually passes in a few minutes. If it goes on, have the open connections on the database server checked.",
      kimlik: "The user name, password or database name in the panel’s settings has changed; fix the setting and redeploy the panel.",
      adres: "Check that the database server is running. If it was moved or deleted, the address in the panel’s settings needs fixing.",
      sertifika: "The database’s security certificate or the panel’s connection setting needs fixing.",
      ayar: "The database address is missing from the panel’s settings or can’t be read; enter it and redeploy the panel.",
      yanit_yok: "This usually passes on its own. If it goes on, look at the status page of the database service.",
      baska: "This usually passes in a few minutes. If it goes on, look at the status page of the database service.",
    },
    dugme: "See the current state",
    dugmeNotu: (yazi) => `If the page says ${yazi}, the panel is back.`,
    altNot: "This message is sent at most once a day while the panel is down.",
  },
});
