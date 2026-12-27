import { bugunOrtakMetin } from "@/lib/bugun-ortak-metin";
import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

/**
 * Yedek kartının sözleri (src/lib/backup/format.ts, auto.ts; docs/DIL.md): son yedek, belge sınırı ve otomatik yedeğin durumu.
 * Yedeğin içine ve işlem geçmişine yazılan metin burada değil, Türkçe kalır. Boyut, gün ve sayı biçimlenmiş gelir
 */
export const yedekDurumuMetin = katalog("yedeğin durumu", {
  tr: {
    yok: bugunOrtakMetin.tr.isler.yedekYok,
    gunOnce: (gun: number) => `Son yedek ${gun} gün önce`,
    son: (gun: string, boyut: string) => `Son yedek ${gun} · ${boyut}`,
    belgeli: (n: string) => `${n} belge dahil`,
    belgesiz: "belgeler hariç",
    /** İndirme bağlantısının yanıtı (src/app/api/yedek) */
    indirme: {
      yonetici: "Bu işlem için yönetici girişi gerekli",
      sureDoldu: "İndirme bağlantısının süresi doldu. Ayarlar › Yedek'ten yeniden indirin.",
      hazirlanamadi: "Yedek hazırlanamadı; biraz sonra yeniden deneyin.",
      okunamadi: "Yedek depodan okunamadı; biraz sonra yeniden deneyin.",
      bulunamadi: "Yedek bulunamadı; saklama süresi dolmuş olabilir.",
    },
    belgeSigmaz: (boyut: string, enCok: string) => `Belgelerle yedek yaklaşık ${boyut} olur, panelden en çok ${enCok} iner`,
    oto: {
      depoYok: { rozet: "Depo yok", metin: "Otomatik yedek kapalı: bu ortamda özel dosya deposu (Vercel Blob) bağlı değil." },
      alinamadi: { rozet: "Alınamadı", metin: (gun: string, hata: string) => `Son deneme (${gun}) başarısız: ${hata}. Sabah işi yarın yeniden dener.` },
      bekliyor: { rozet: "Bekliyor", metin: "Henüz otomatik yedek yok; ilk yedek bir sonraki sabah işinde alınır." },
      gecikti: { rozet: "Gecikti", metin: (n: number, gun: string) => `Son otomatik yedek ${n} gün önce alındı (${gun}). Ayarlar › Günlük işler'e bakın.` },
      calisiyor: {
        rozet: "Çalışıyor",
        metin: (gun: string, boyut: string, dosya: number, hafta: number) => `Son otomatik yedek ${gun} · ${boyut}. Her sabah alınır; son ${dosya} yedek ve son ${hafta} haftanın birer yedeği saklanır.`,
      },
      /** Durum kaydındaki bilinen nedenler (src/server/backup/auto.ts); ötekiler servisin yanıtı, olduğu gibi */
      neden: { sure: "süre yetmedi", yarim: "yedek tamamlanmadı", bilinmeyen: "bilinmeyen hata" },
    },
  },
  en: {
    yok: bugunOrtakMetin.en.isler.yedekYok,
    gunOnce: (gun) => `Last backup ${cogul(gun, "day", "days")} ago`,
    son: (gun, boyut) => `Last backup ${gun} · ${boyut}`,
    belgeli: (n) => `with ${cogul(n, "document", "documents")}`,
    belgesiz: "without documents",
    indirme: {
      yonetici: "You need to sign in as an admin for this",
      sureDoldu: "The download link has expired. Download it again from Settings › Backup.",
      hazirlanamadi: "The backup couldn’t be prepared; try again shortly.",
      okunamadi: "The backup couldn’t be read from storage; try again shortly.",
      bulunamadi: "The backup wasn’t found; it may have passed its keeping time.",
    },
    belgeSigmaz: (boyut, enCok) => `A backup with documents would be about ${boyut}; at most ${enCok} can be downloaded from the panel`,
    oto: {
      depoYok: { rozet: "No storage", metin: "Automatic backup is off: no private file storage (Vercel Blob) is connected here." },
      alinamadi: { rozet: "Failed", metin: (gun, hata) => `The last try (${gun}) failed: ${hata}. The morning job tries again tomorrow.` },
      bekliyor: { rozet: "Waiting", metin: "No automatic backup yet; the first one is made by the next morning job." },
      gecikti: { rozet: "Late", metin: (n, gun) => `The last automatic backup was ${cogul(n, "day", "days")} ago (${gun}). See Settings › Daily jobs.` },
      calisiyor: {
        rozet: "Working",
        metin: (gun, boyut, dosya, hafta) => `Last automatic backup ${gun} · ${boyut}. It is made every morning; the last ${cogul(dosya, "backup", "backups")} and one backup for each of the last ${cogul(hafta, "week", "weeks")} are kept.`,
      },
      neden: { sure: "there wasn’t enough time", yarim: "the backup wasn’t completed", bilinmeyen: "unknown error" },
    },
  },
});
