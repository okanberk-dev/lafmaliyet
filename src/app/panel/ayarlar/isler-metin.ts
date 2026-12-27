import { katalog } from "@/lib/dil/katalog";

/**
 * Ayarlar › Günlük işler (docs/DIL.md). İşlerin ve adımların adı src/lib/job-health-metin.ts'te; işin kayda Türkçe yazdığı
 * iletinin bilineni src/lib/calisma-iletisi.ts'ten okuyanın dilinde, tanınmayanı yazıldığı gibi gösterilir
 */
export const islerMetin = katalog("Günlük işler kartı", {
  tr: {
    baslik: "Günlük işler",
    aciklama: "Her sabah 07:00–08:00 Paraşüt eşitlemesi, 08:00–09:00 sabah işi çalışır. Çalışmazsa ya da hata verirse zil, Genel bakış ve e-posta haber verir.",
    rozet: {
      ok: "Çalıştı",
      skipped: "Atlandı",
      running: "Sürüyor",
      waiting: "Bekleniyor",
      late: "Çalışmadı",
      failed: "Hata",
      stuck: "Yarıda kesildi",
      partial: "Kısmen",
    },
    /** Personel e-postalarının rozeti */
    epostaRozeti: { ok: "Gitti", skipped: "Gönderilecek yok", running: "Sürüyor", partial: "Kısmen", error: "Hata" },
    bugun: "bugün",
    dun: "dün",
    saniye: (sn: number) => ` (${sn} sn)`,
    dakika: (dk: number, sn: number) => ` (${dk} dk ${sn} sn)`,
    suruyor: " (sürüyor)",
    herSabah: (saat: string, son: string) => `Her sabah ${saat} · ${son}`,
    sonCalisma: (an: string) => `son çalışma ${an}`,
    henuzCalismadi: "henüz çalışmadı",
    personelEpostalari: "Personel e-postaları",
    kontrolVeKaraoke: (saatler: string, son: string) => `Kontrol listesi ve karaoke · ${saatler} · ${son}`,
    kayitYok: "son 8 günde kayıt yok",
    anahtarYok: "Günlük işler çalışmıyor: zamanlayıcı anahtarı yok",
    anahtarYokTeknik: "CRON_SECRET tanımlı değil; Vercel › Settings › Environment Variables'a ekleyip yeniden yayınlayın (docs/DEPLOY.md § 4).",
    yalnizCanli: "Günlük işler yalnız canlı sitede çalışır",
    yalnizCanliTeknik: "Vercel Cron; yerelde uyarı verilmez.",
    okunamadi: "İşlerin durumu okunamadı; sayfayı yenileyin",
    /** Yalnız İngilizce ekranda, tanınmayan ileti gösterilirken */
    iletiTurkce: "İşin kendi iletisi Türkçe tutulur",
    /** Bağlantılar araya girer: Paraşüt entegrasyonu, Ödemeler */
    elle: {
      bas: "Elle çalıştırmak için: Vercel › Asil yönetim panelinin projesi › Settings › Cron Jobs › Run; uyarıyı bu kaldırır. Paraşüt'ü",
      parasut: "Paraşüt entegrasyonu",
      orta: "› Şimdi eşitle, sabah e-postasını",
      odemeler: "Ödemeler",
      son: "› Bugünküleri şimdi gönder ile de yapabilirsiniz; bunlar kayda geçmez, uyarıyı kaldırmaz (sabah işinin hatası ertesi sabah e-postayla da gelir).",
    },
  },
  en: {
    baslik: "Daily jobs",
    aciklama: "Every morning the Paraşüt sync runs between 07:00 and 08:00 and the morning job between 08:00 and 09:00. If one doesn’t run or fails, the bell, the Overview and an email tell you.",
    rozet: {
      ok: "Ran",
      skipped: "Skipped",
      running: "Running",
      waiting: "Waiting",
      late: "Didn’t run",
      failed: "Error",
      stuck: "Stopped halfway",
      partial: "Partly",
    },
    epostaRozeti: { ok: "Sent", skipped: "Nothing to send", running: "Running", partial: "Partly", error: "Error" },
    bugun: "today",
    dun: "yesterday",
    saniye: (sn) => ` (${sn} sec)`,
    dakika: (dk, sn) => ` (${dk} min ${sn} sec)`,
    suruyor: " (running)",
    herSabah: (saat, son) => `Every morning ${saat} · ${son}`,
    sonCalisma: (an) => `last run ${an}`,
    henuzCalismadi: "hasn’t run yet",
    personelEpostalari: "Staff emails",
    kontrolVeKaraoke: (saatler, son) => `Checklists and karaoke · ${saatler} · ${son}`,
    kayitYok: "no entries in the last 8 days",
    anahtarYok: "Daily jobs aren’t running: the scheduler key is missing",
    anahtarYokTeknik: "CRON_SECRET isn’t set; add it under Vercel › Settings › Environment Variables and redeploy (docs/DEPLOY.md § 4).",
    yalnizCanli: "Daily jobs run only on the live site",
    yalnizCanliTeknik: "Vercel Cron; there are no warnings on a local copy.",
    okunamadi: "The status of the jobs couldn’t be read; refresh the page",
    iletiTurkce: "A job’s own message is kept in Turkish",
    elle: {
      bas: "To run a job yourself: Vercel › the Asil admin panel’s project › Settings › Cron Jobs › Run; this clears the warning. You can also sync Paraşüt with",
      parasut: "Paraşüt integration",
      orta: "› Sync now and send the morning email with",
      odemeler: "Payments",
      son: "› Send today’s now; these aren’t recorded and don’t clear the warning (if the morning job failed, you also get an email the next morning).",
    },
  },
});
