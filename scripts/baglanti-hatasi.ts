// Veritabanına bağlanamayan betiğin (canlı derlemenin hazırlığı predeploy.ts, db:migrate) günlüğe yazdığı tek satır: nedeni
// (sınıf ve kod; src/server/db/kapali.ts), yayındaki sürümün değişmediği ve yapılacak iş. Sunucunun iletisi, adresi,
// kullanıcısı ve veritabanı adı yazılmaz. Belge: docs/DEPLOY.md § 7. Test: tests/veritabani-kapali-sunucu.test.ts.

import { DrizzleQueryError } from "drizzle-orm";

import type { KapaliSinifi } from "../src/lib/veritabani-kapali";
import { baglantiHatasi } from "../src/server/db/kapali";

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

/** Düşen sorgunun ilk satırı (DrizzleQueryError.query; parametresiz): işin ortasında kopan bağlantıda nerede kaldığı görünsün */
export function dusenSorgu(e: unknown): string {
  const q = (e as { query?: unknown } | null)?.query;
  if (typeof q !== "string") return "?";
  const satir = q.trim().split("\n")[0].replace(/\s+/g, " ");
  return satir.length > 100 ? `${satir.slice(0, 100)}…` : satir;
}

/** Betiğin son satırı (başına ne yapılamadığı yazılır); hata bağlantıdan değilse null (o zaman hatanın tamamı yazılır) */
export function baglantiHatasiSatiri(e: unknown): string | null {
  const h = baglantiHatasi(e);
  if (!h) return null;
  const { neden, yapilacak } = SATIRLAR[h.sinif];
  const kod = h.sinif === "ayar" ? "" : `; kod ${h.kod}`;
  // Kota ve adres gibi nedenlerde ilk sorgu düşer, yeri bir şey söylemez
  const yeri = (h.sinif === "yanit_yok" || h.sinif === "baska") && e instanceof DrizzleQueryError ? `; düşen sorgu: ${dusenSorgu(e)}` : "";
  return `veritabanına ulaşılamadı (${h.sinif}: ${neden}${kod}${yeri}); yayındaki sürüm değişmedi. ${yapilacak}`;
}
