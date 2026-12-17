/*
 * Yönetim konsolu › Yöneticiler › E-posta gönderimi kartının metni (sayfa src/app/yonetim/(konsol)/yoneticiler).
 * Saf: yalnız iki "var / yok" bilgisi alır (RESEND_API_KEY ve EMAIL_FROM tanımlı mı; değerleri hiçbir yere yazılmaz).
 * Aynı adımlar docs/DEPLOY.md › E-posta gönderimini açmak'ta (tests/parola-kurtarma.test.ts ikisini karşılaştırır).
 */

/**
 * E-posta gönderimi kapalıyken çalışmayanlar (koddan doğrulandı: hepsi src/server/notify/resend.ts › sendEmail'e bağlı;
 * isEmailConfigured() false iken gönderilmez). Kopyala ve WhatsApp düğmeleri, zil ve telefon bildirimleri e-postasız çalışır
 */
export const EPOSTA_KAPALIYKEN: readonly string[] = [
  "\"Parolamı unuttum\" ile e-postayla parola sıfırlama bağlantısı",
  "Giriş bilgilerini, davet ve sıfırlama bağlantısını e-postayla gönderme (kopyala ve WhatsApp çalışır)",
  "Yeni cihazdan giriş, hesap kilidi ve parola kurtarma kodu kullanıldı uyarıları",
  "Sabah e-postası ve haftalık özet",
  "Kasa raporu ve gün sonu e-postaları",
  "Ödeme, kontrol listesi ve karaoke hatırlatma e-postaları",
  "Kasa kurulum bağlantısını e-postayla gönderme",
  "Vardiya, kasa açılışı ve Claude bağlantısı e-posta bildirimleri",
];

/** Açma adımları: sahibin anlayacağı dille, sırayla */
export const EPOSTA_ACMA_ADIMLARI: readonly string[] = [
  "Resend hesabına girin (resend.com; laffogato.net sitesinin kullandığı hesap varsa o, yoksa yeni hesap açın).",
  "Resend › Domains: laffogato.net \"Verified\" değilse Add Domain ile ekleyin; verilen DNS kayıtlarını alan adının DNS yönetimine girin ve doğrulanmasını bekleyin.",
  "Resend › API Keys › Create API Key: yalnız gönderme izniyle bir anahtar oluşturun ve kopyalayın (bir kez gösterilir).",
  "Vercel › proje › Settings › Environment Variables: Production için RESEND_API_KEY (anahtar) ve EMAIL_FROM (ör. L'Affogato Panel <bildirim@laffogato.net>) ekleyin.",
  "Vercel › Deployments › son Production yayını › ⋯ › Redeploy: değişkenler yeniden yayından sonra geçerli olur.",
  "Yönetim konsolu › Yöneticiler › E-posta gönderimi \"Açık\" der; giriş sayfasındaki \"Parolamı unuttum\" ile kendinize bir sıfırlama e-postası göndererek deneyin.",
];

export interface EpostaDurumu {
  acik: boolean;
  /** Rozetin metni */
  etiket: string;
  /** Kartın tek cümlelik açıklaması */
  ozet: string;
  /** Gönderen satırı: EMAIL_FROM tanımlı mı (değeri yazılmaz) */
  gonderen: string;
}

export function epostaDurumu(o: { anahtar: boolean; gonderen: boolean }): EpostaDurumu {
  const gonderen = o.gonderen
    ? "Gönderen adresi ortamda tanımlı (EMAIL_FROM)."
    : "Gönderen adresi ortamda tanımlı değil (EMAIL_FROM): Ödemeler & hatırlatıcılar › Gönderim ayarları'ndaki adres, o da yoksa bildirim@laffogato.net kullanılır.";
  return o.anahtar
    ? { acik: true, etiket: "Açık", ozet: "Panel e-posta gönderebiliyor: parola sıfırlama, güvenlik uyarıları, sabah e-postası ve raporlar gidiyor.", gonderen }
    : { acik: false, etiket: "Kapalı", ozet: "Panel e-posta gönderemiyor (RESEND_API_KEY tanımlı değil). Şunlar çalışmaz:", gonderen };
}
