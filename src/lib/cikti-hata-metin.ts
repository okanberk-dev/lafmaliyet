/**
 * İndirilen dosyaların uçlarının (src/app/api/export, src/app/api/muhasebe) düz metin iletileri ve kapalı çıktının metni
 * (src/lib/cikti-para.ts), isteğin dilinde. Asistanın ve Claude bağlantısının cevabı Türkçe yarıyı kullanır
 */

import { katalog } from "@/lib/dil/katalog";

export const ciktiHata = katalog("indirilen dosya hataları", {
  tr: {
    yoneticiGerekli: "Bu işlem için yönetici girişi gerekli",
    kapali: (sube: string, kod: string | null, cikti: string, fiil: string) => `${sube} başka para birimiyle (${kod ?? "bilinmeyen"}) çalışıyor; ${cikti} henüz bu para biriminde ${fiil}.`,
    disaParaTaninmiyor: (sube: string, kod: string | null) => `${sube} şubesinin para birimi (${kod ?? "bilinmeyen"}) tanınmıyor; dışa aktarım dosyası hazırlanamadı.`,
    disaHazirlanamadi: "Dışa aktarım dosyası (.xlsx) hazırlanamadı. Sayfayı yenileyip tekrar deneyin; sorun sürerse hata kaydına bakın.",
    paketHazirlanamadi: "Muhasebe paketi (.xlsx) hazırlanamadı. Sayfayı yenileyip tekrar deneyin; sorun sürerse hata kaydına bakın.",
    aylikTekSube: "Aylık muhasebe dosyası tek şube içindir: şubeyi seçin. Birden çok şube ya da Tümü tek dosyada birleşmez (her şubenin para birimi ayrı).",
    ayBicimi: "Ay YYYY-AA biçiminde olmalı (ör. 2026-11).",
    subeYok: "Şube bulunamadı.",
    raporYok: "Rapor bulunamadı.",
    raporBos: "Bu seçimde rapor yok: ayı ve şubeyi Raporlar ekranında seçip tekrar indirin.",
    raporHazirlanamadi: "Rapor dosyası (.xlsx) hazırlanamadı. Sayfayı yenileyip tekrar deneyin; sorun sürerse hata kaydına bakın.",
    aylikTurkLirasi: (sube: string) =>
      `${sube} Türk lirasıyla çalışıyor: aylık muhasebe dosyası para birimi Türk lirası olmayan şube içindir. Bu şubenin dosyası Ayarlar › Muhasebe paketi'nde.`,
    aylikParaTaninmiyor: (sube: string, kod: string | null) => `${sube} şubesinin para birimi (${kod}) panelde tanınmıyor: dosya verilemez.`,
    aylikHazirlanamadi: "Aylık muhasebe dosyası (.xlsx) hazırlanamadı. Sayfayı yenileyip tekrar deneyin; sorun sürerse hata kaydına bakın.",
  },
  en: {
    yoneticiGerekli: "You need to sign in as an admin for this",
    kapali: (sube, kod, cikti, fiil) => `${sube} works in another currency (${kod ?? "unknown"}); ${cikti} ${fiil} in this currency yet.`,
    disaParaTaninmiyor: (sube, kod) => `The currency of ${sube} (${kod ?? "unknown"}) isn’t recognised; the export couldn’t be prepared.`,
    disaHazirlanamadi: "The export (.xlsx) couldn’t be prepared. Refresh the page and try again; if it keeps happening, check the error log.",
    paketHazirlanamadi: "The accounting package (.xlsx) couldn’t be prepared. Refresh the page and try again; if it keeps happening, check the error log.",
    aylikTekSube: "The monthly accounting file is for one branch: choose the branch. Several branches or All branches can’t go into one file (each branch has its own currency).",
    ayBicimi: "The month must look like YYYY-MM (e.g. 2026-11).",
    subeYok: "Branch not found.",
    raporYok: "Report not found.",
    raporBos: "There is no report for this selection: choose the month and the branch on the Reports screen and download it again.",
    raporHazirlanamadi: "The report file (.xlsx) couldn’t be prepared. Refresh the page and try again; if it keeps happening, check the error log.",
    aylikTurkLirasi: (sube) =>
      `${sube} works in Turkish lira: the monthly accounting file is for branches in another currency. This branch’s file is in Settings › Accounting package.`,
    aylikParaTaninmiyor: (sube, kod) => `The currency of ${sube} (${kod ?? "unknown"}) isn’t recognised in the panel: the file can’t be prepared.`,
    aylikHazirlanamadi: "The monthly accounting file (.xlsx) couldn’t be prepared. Refresh the page and try again; if it keeps happening, check the error log.",
  },
});

/** Kapalı çıktının İngilizce adı: ekranda ya da indirme ucunda söylenenler. Öbürleri (asistanın araçları, kartları) Türkçe cevapta geçer */
export const CIKTI_ADI_EN: Readonly<Record<string, string>> = {
  "islem:harcama_ekle": "the spending card",
  "islem:kasadan_cikan_ekle": "the cash-out card",
  "dosya:/api/export": "the export",
  "dosya:/api/export/rapor": "the report file",
  "dosya:/api/muhasebe/paket": "the accounting package",
  "dosya:/api/muhasebe/yabanci-aylik": "the monthly accounting file",
};
