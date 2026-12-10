// Para altın testlerinin ortamı: çıktıya giren ortam değişkenleri sabit (yerel .env ya da geliştirme ortamı çıktıyı
// değiştirmesin). Üretim kodundan ÖNCE yüklenmeli: APP_URL modül yüklenirken okunur (src/server/notify/digest-template.ts
// APP_URL, src/server/auth/tokens.ts). Saf testte ilk import bu dosyadır; veritabanı kurulumu (para-altin-db.ts kurIc)
// dinamik importlardan önce aynısını yapar.

/** Altın dosyalardaki panel adresi (üretimin varsayılanı) */
export const ALTIN_APP_URL = "https://ladmin.laffogato.net";

export function ortamiSabitle(): void {
  process.env.APP_URL = ALTIN_APP_URL;
  delete process.env.EMAIL_FROM;
  delete process.env.LAFFOGATO_URL;
  delete process.env.SITE_SALES_URL;
}

ortamiSabitle();
