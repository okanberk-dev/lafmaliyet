// Veritabanına bağlanamayan betiğin (canlı derlemenin hazırlığı predeploy.ts, db:migrate) günlüğe yazdığı tek satır: nedeni
// (sınıf ve kod; src/server/db/kapali.ts), yayındaki sürümün değişmediği ve yapılacak iş. Sunucunun iletisi, adresi,
// kullanıcısı ve veritabanı adı yazılmaz. Yapılacak iş, bağlanılan veritabanına göredir: yeni sunucudakinde Neon'un
// değişkenleri okunmaz, onları düzeltmek hiçbir şeyi değiştirmez (src/server/db/adres.ts). Belge: docs/DEPLOY.md § 7.
// Test: tests/veritabani-kapali-sunucu.test.ts.

import { DrizzleQueryError } from "drizzle-orm";

import type { KapaliSinifi } from "../src/lib/veritabani-kapali";
import { AdresHatasi, type VeritabaniYeri } from "../src/server/db/adres";
import { baglantiHatasi, baglantiSinifi } from "../src/server/db/kapali";

const YENIDEN = "yeniden yayınlayın (Vercel › Deployments › son Production yayını › ⋯ › Redeploy)";
const ADRESLER = "DATABASE_URL ve DATABASE_URL_UNPOOLED (Vercel › Settings › Environment Variables)";

const SATIRLAR: Record<KapaliSinifi, { neden: string; yapilacak: string }> = {
  kota: {
    neden: "aylık kullanım hakkı doldu",
    yapilacak: `Planı yükseltin (Vercel › Storage › Settings › Change Configuration) ya da yeni dönemi bekleyin; veritabanı açılınca ${YENIDEN}.`,
  },
  dolu: { neden: "çok fazla bağlantı açık", yapilacak: `Birkaç dakika sonra ${YENIDEN}.` },
  kimlik: {
    neden: "kullanıcı, parola ya da veritabanı adı kabul edilmedi",
    yapilacak: `${ADRESLER} veritabanının bugünkü bağlantı adresi olmalı; düzeltip ${YENIDEN}.`,
  },
  adres: {
    neden: "sunucu adı bulunamadı ya da orada yanıt veren yok",
    yapilacak: `Veritabanı silinmiş, taşınmış ya da kapatılmış olabilir; ${ADRESLER} doğru mu bakın, sonra ${YENIDEN}.`,
  },
  sertifika: { neden: "güvenli bağlantı kurulamadı", yapilacak: `docs/DEPLOY.md § 4'teki DATABASE_SSL satırına bakın, sonra ${YENIDEN}.` },
  ayar: { neden: "veritabanının adresi tanımlı değil ya da okunamadı", yapilacak: `${ADRESLER} değerini girip ${YENIDEN}.` },
  yanit_yok: { neden: "zamanında yanıt gelmedi ya da bağlantı koptu", yapilacak: `Birkaç dakika sonra ${YENIDEN}.` },
  baska: { neden: "bağlantı kabul edilmedi", yapilacak: `Birkaç dakika sonra ${YENIDEN}; sürerse veritabanı sağlayıcısının durum sayfasına bakın.` },
};

const YENI_ADRES = "PANEL_DATABASE_URL_SIFRELI (Vercel › Settings › Environment Variables)";
/** Kendi sunucumuzdaki veritabanında yapılacaklar (docs/planlar/coolify-tasima.md); olmayan sınıfta yukarıdaki geçerli */
const YENIDE: Partial<Record<KapaliSinifi, string>> = {
  kimlik: `${YENI_ADRES} yeni veritabanının bugünkü adresi ve parolası olmalı (docs/YEDEK.md § 15); düzeltip ${YENIDEN}.`,
  adres: `Coolify'da veritabanı ve önündeki kapı çalışıyor mu bakın; çalışıyorsa ${YENI_ADRES} eski kalmış olabilir (docs/YEDEK.md § 15). Sonra ${YENIDEN}.`,
  sertifika: `Coolify'da veritabanının önündeki kapının sertifikasına bakın; yenilenince ${YENIDEN}.`,
  yanit_yok: `Birkaç dakika sonra ${YENIDEN}; sürerse Coolify'da veritabanı ve önündeki kapı çalışıyor mu bakın.`,
  baska: `Birkaç dakika sonra ${YENIDEN}; sürerse Coolify'da veritabanının ve kapının günlüğüne bakın.`,
};

/** Düşen sorgunun ilk satırı (DrizzleQueryError.query; parametresiz): işin ortasında kopan bağlantıda nerede kaldığı görünsün */
export function dusenSorgu(e: unknown): string {
  const q = (e as { query?: unknown } | null)?.query;
  if (typeof q !== "string") return "?";
  const satir = q.trim().split("\n")[0].replace(/\s+/g, " ");
  return satir.length > 100 ? `${satir.slice(0, 100)}…` : satir;
}

/** Bağlantı hatasının nedeni, ör. "kimlik: kullanıcı, … kabul edilmedi; kod 28P01"; hata bağlantıdan değilse null */
export function baglantiNedeni(e: unknown): string | null {
  const h = baglantiHatasi(e);
  if (!h) return null;
  const kod = h.sinif === "ayar" ? "" : `; kod ${h.kod}`;
  // Kota ve adres gibi nedenlerde ilk sorgu düşer, yeri bir şey söylemez
  const yeri = (h.sinif === "yanit_yok" || h.sinif === "baska") && e instanceof DrizzleQueryError ? `; düşen sorgu: ${dusenSorgu(e)}` : "";
  return `${h.sinif}: ${SATIRLAR[h.sinif].neden}${kod}${yeri}`;
}

/**
 * Betiğin son satırı (başına ne yapılamadığı yazılır); hata bağlantıdan değilse null (o zaman hatanın tamamı yazılır).
 * `yer`: bağlanılan veritabanı (adres.ts › islemYeri)
 */
export function baglantiHatasiSatiri(e: unknown, yer: VeritabaniYeri = "eski"): string | null {
  const sinif = baglantiSinifi(e);
  if (!sinif) return null;
  let { yapilacak } = SATIRLAR[sinif];
  // Yeni adresin kendi hatası hangi değişkenin neden kullanılamadığını söyler
  if (yer === "yeni") yapilacak = e instanceof AdresHatasi ? `${e.message} Düzeltip ${YENIDEN}.` : (YENIDE[sinif] ?? yapilacak);
  return `veritabanına ulaşılamadı (${baglantiNedeni(e)}); yayındaki sürüm değişmedi. ${yapilacak}`;
}
