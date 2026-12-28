/**
 * Sabah işinin gün içindeki telafisi (saf; tests/gunluk-telafi.test.ts): veritabanı kapalıyken çalışamayan ya da bir adımı bu
 * yüzden düşen sabah işi, veritabanı açılınca kendiliğinden yeniden çalışır. Kendi zamanlayıcısı yoktur: zaten gelen bir istek
 * (kasaların 10 dakikalık bağlantı sorusu, açık panel sekmesi, kontrol listesi işi) yanıttan sonra bakar
 * (src/server/jobs/telafi.ts; docs/BILDIRIMLER.md › Sabah işi yarım kaldıysa). Paraşüt eşitlemesinin ayrı telafisi yok: sabah
 * işi o gün eşitlenmemiş hesabı zaten kendisi eşitler.
 */
import { GRACE_MIN, jobHealth, JOBS, trClock, type JobRunLite } from "@/lib/job-health";

/** Çalışmanın adımlarındaki gizli işaret (job_runs.steps; Ayarlar › Günlük işler göstermez): bir adım düştü ve bu sırada veritabanı kesikti */
export const KESINTI_ADIMI = "veritabani";
export const KESINTI_KODU = "kesildi";

/** Bu saatten sonra telafi yok (İstanbul): akşam geç vakitte "sabah özeti" gitmesin, telefon çalmasın. Kalanı ertesi sabahın işi yapar */
const SON_DAKIKA = 21 * 60;
/** Aynı gün en çok bu kadar deneme, denemeler arası en az bu kadar süre */
export const TELAFI_GUNDE = 3;
export const TELAFI_ARASI_DK = 30;

/** Telafinin saati mi: "çalışmadı" uyarısının verildiği andan (pencere sonu + bekleme) akşama kadar */
export function telafiZamani(now: Date): boolean {
  const { minutes } = trClock(now);
  return minutes >= JOBS.gunluk.endMin + GRACE_MIN && minutes < SON_DAKIKA;
}

/**
 * Bugünkü sabah işi telafi istiyor mu: hiç çalışmadı, yarıda kaldı ya da veritabanı kesikken bir adımı düştü. Kesintisiz hata
 * (e-posta servisi, Paraşüt) yeniden çalıştırmaz: bugünkü gibi yalnız uyarı. "bekle": şu anda sürüyor. İzlemenin
 * başlangıcına bakılmaz: uzun kesintiden sonraki yayın onu yeniler, "çalışmadı" uyarısı bir gün susar, telafi susmaz
 */
export function telafiDurumu(runs: JobRunLite[], now: Date): "gerek" | "bekle" | "tamam" {
  const { state, run } = jobHealth("gunluk", runs, now, { watchSince: new Date(0).toISOString(), day: trClock(now).day });
  if (state === "running") return "bekle";
  if (state === "late" || state === "stuck") return "gerek";
  return (state === "failed" || state === "partial") && run?.steps?.[KESINTI_ADIMI] === KESINTI_KODU ? "gerek" : "tamam";
}
