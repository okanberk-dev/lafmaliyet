import { sql } from "drizzle-orm";
import { connection, type NextRequest } from "next/server";

import { createTtlCache } from "@/lib/ttl-cache";
import { KAPALI_YOKLAMA } from "@/lib/veritabani-kapali";
import { getDb } from "@/server/db";
import { veritabaniYeri } from "@/server/db/adres";
import { baglantiSinifi } from "@/server/db/kapali";

/** Veritabanı yanıt verdiyse bu kadar süre yeniden sorulmaz (işlev örneği başına) */
const DB_CHECK_TTL_MS = 5 * 60_000;
/** Günlük işlerin durumu günde iki kez değişir (07:30 ve 08:00 işleri): bu kadar süre aynı yanıt */
const JOBS_CHECK_TTL_MS = 10 * 60_000;

/** `ms`: ikinci (ısınmış) sorgunun süresi; `ilkMs`: ilk sorgu (bağlantı kurma ve uyuyan Neon'un uyanması dahil); `at`: ölçüm anı */
const dbCheck = createTtlCache<{ ms: number; ilkMs: number; at: number }>(DB_CHECK_TTL_MS);
const jobsCheck = createTtlCache<{ status: number; body: Record<string, unknown> }>(JOBS_CHECK_TTL_MS);

/**
 * Vercel / izleme için basit sağlık kontrolü. `yer`: panelin hangi veritabanında çalıştığı, "eski" ya da "yeni"
 * (docs/planlar/coolify-tasima.md; adres yok); ulaşılamadığında da yazar, hangisinin kapalı olduğu görünsün.
 * `?isler=1`: günlük işlerin durumu da (yalnız durum adları, mesaj yok); ciddi bir sorun varsa (iş çalışmadı, hata
 * verdi, CRON_SECRET yok) 503. İki iş birden durursa e-posta uyarısı da
 * gidemez; dışarıdan bir izleme servisi bu adresi yoklayarak haber verir (docs/BILDIRIMLER.md).
 *
 * Yanıt veren veritabanı 5 dakika, işlerin durumu 10 dakika yeniden sorulmaz (`cached: true`): adres giriş istemez,
 * sık yoklayan biri (ya da sık ayarlanmış bir izleme) veritabanını hiç uyutmayıp aylık kullanım hakkını yemesin.
 * Veritabanına ulaşılamazsa önbellek kullanılmaz, her yoklama yeniden dener; yanıttaki `neden` hatanın sınıfıdır (kota,
 * kimlik, adres…; src/lib/veritabani-kapali.ts). Yalnız sınıf: adres giriş istemez, sunucunun iletisi, adresi ve
 * kullanıcısı yazılmaz. Panelin hata ekranı da veritabanının açıldığını buradan anlar (kapali-yoklama.ts); `?taze=1` ile
 * sorar: 20 saniyeden (KAPALI_YOKLAMA.tazeMs) eski "açık" yanıtı ona verilmez, yoksa ekran 5 dakika boyunca açılmamış
 * veritabanını açık sanıp sayfayı yeniden isterdi.
 *
 * A13 (4 Aralık 2026; docs/planlar/HIZ-OLCUMU.md › Sağlık ucu): soğuk yoklama 1,9 sn ve önbellekte `ms: 1532` gösteriyordu.
 * Isınmış ucun yanıtı 0,2–0,4 sn, `select 1` 30 ms civarı; 1,5 sn yeni işlev örneğinin ilk bağlantısı ve beş dakika boşta
 * uyuyan Neon'un uyanmasıdır (bilerek uyanık tutulmaz: kota). Bu yüzden `ms` artık ikinci sorgunun süresi (veritabanının
 * gecikmesi), `ilkMs` ilk sorgununki (bağlantı ve uyanma dahil); önbellekten dönen yanıt ölçümün yaşını da söyler
 * (`yasSn`), eski ölçüm şimdiki gecikme sanılmasın. Günlük işlerin modülü (`loadJobsOverview`, e-posta ve bildirim
 * zinciri) yalnız `?isler=1`'de yüklenir: düz yoklamanın soğuk başlangıcı onu beklemez.
 */
export async function GET(request: NextRequest) {
  await connection();
  const isler = request.nextUrl.searchParams.get("isler") === "1";
  const hit = isler ? jobsCheck.get() : null;
  if (hit) return Response.json({ ...hit.body, cached: true }, { status: hit.status });
  const seen = dbCheck.get();
  const eski = seen !== null && request.nextUrl.searchParams.get("taze") === "1" && Date.now() - seen.at >= KAPALI_YOKLAMA.tazeMs;
  if (!isler && seen !== null && !eski) return Response.json({ ok: true, db: "up", yer: veritabaniYeri(), ms: seen.ms, ilkMs: seen.ilkMs, cached: true, yasSn: Math.round((Date.now() - seen.at) / 1000) });

  let ilkMs: number;
  let took: number;
  try {
    const t0 = Date.now();
    await getDb().execute(sql`select 1`);
    const t1 = Date.now();
    await getDb().execute(sql`select 1`);
    ilkMs = t1 - t0;
    took = Date.now() - t1;
  } catch (e) {
    dbCheck.clear();
    return Response.json({ ok: false, db: "down", yer: veritabaniYeri(), neden: baglantiSinifi(e) ?? "baska" }, { status: 503 });
  }
  dbCheck.set({ ms: took, ilkMs, at: Date.now() });
  if (!isler) return Response.json({ ok: true, db: "up", yer: veritabaniYeri(), ms: took, ilkMs });
  try {
    const { loadJobsOverview } = await import("@/server/jobs/alerts");
    const o = await loadJobsOverview();
    const danger = o.alerts.some((a) => a.level === "danger");
    const body = { ok: !danger, db: "up", yer: veritabaniYeri(), ms: took, isler: { cronSecret: o.cronSecret, gunluk: o.health.gunluk.state, parasut: o.health.parasut.state } };
    const status = danger ? 503 : 200;
    jobsCheck.set({ status, body });
    return Response.json(body, { status });
  } catch {
    return Response.json({ ok: false, db: "up", yer: veritabaniYeri(), ms: took, isler: null }, { status: 503 });
  }
}
