// `npm run build` öncesinde çalışır (Vercel dahil):
// veritabanı tanımlıysa şemayı günceller; veritabanı boşsa başlangıç verisini yalnız yerelde yükler (aşağıda).
// DATABASE_URL yoksa sessizce geçer; böylece veritabanı olmadan da derleme yapılabilir.
//
// Önizleme (preview) dağıtımlarında atlanır: önizlemeler canlıyla aynı veritabanını kullanıyor, birleşmemiş bir dalın
// migration'ı canlıya uygulanırdı (21 Eki 2026'da bir önizleme menü bağlantısının migration'ını PR birleşmeden önce
// canlıya uyguladı). Migration artık yalnız canlı dağıtımda, kod yayına çıkarken çalışır. Önizlemelere kendi Neon dalı
// verilirse (Vercel › Storage › Neon › önizleme dalları) önizleme ortamına `MIGRATE_ON_PREVIEW=1` eklenir.
//
// Migration'dan sonra her migration'ın gerçekten uygulandığı doğrulanır (scripts/migrate.ts › verifyMigrations):
// sıra bozulup atlanan varsa derleme durur, canlıda eski sürüm yayında kalır.
//
// Aynı anda iki canlı derleme migration'a girerse ikincisi kilidi bekler, öteki bitince "güncel" der; her tablo
// kilidi sınırlı beklenir, takılırsa derleme tutan işlemi yazarak durur (scripts/migrate.ts; 26 Kas 2026'da #152'nin
// derlemesi #151'inkiyle üst üste binip "column already exists" ile düşmüştü).
//
// Production derlemesi yalnız main dalından (predeploy-guard.ts › productionBranchRefusal): bir dal önizlemesi
// Production'a terfi ya da redeploy edilirse derleme her şeyden önce durur; dalın migration'ı canlıya gitmez, dalın kodu
// canlı sırlarıyla yayına çıkmaz (26 Eki 2026, denetim E-10). Bilerek yapılan dağıtım ALLOW_BRANCH_PRODUCTION=1 ister.
//
// Canlıda boş veritabanına başlangıç verisi kendiliğinden yüklenmez (predeploy-guard.ts › emptySeedSkipReason; 26 Kas
// 2026): yanlış ya da yeni açılmış bir veritabanının adresi verilirse maaş ve kira oraya yazılmasın. Boş veritabanında
// migration'lar, ilk yönetici, şube kütüğü ve hazır kontrol listeleri yine yazılır, derleme uyarıyla sürer; veri yedekten
// (npm run db:restore) gelir. Bilerek yüklemek için o derlemeye SEED_ON_EMPTY=1. Yerelde (bu bilgisayardaki Postgres)
// boş veritabanı bugünkü gibi dolar.
//
// Hangi veritabanı: karar src/server/db/adres.ts'te. Yeni veritabanına (PANEL_DATABASE_URL…) yalnız taşıma eksiksiz bittiyse
// yayın yapılır, taşıma görevine iki satır yazılır (predeploy-tasima.ts). Günlüğe veritabanının yeri "yeni" ya da "eski" diye
// girer; adres, kullanıcı ve parola hiçbir satırda görünmez (gunluk-suzgeci.ts).
//
// Veritabanı sürücüsü düzeltilmemişse (scripts/surucu-yamasi.mjs; kurulum betikleri çalışmamış) derleme en başta durur.
//
// Veritabanına ulaşılamıyorsa (kota doldu, parola değişti, adres yanlış) derleme durur, yayındaki sürüm değişmez; son
// satır nedeni ve yapılacağı söyler (baglanti-hatasi.ts).

import { loadEnvConfig } from "@next/env";
import { sql } from "drizzle-orm";

import { databaseTarget } from "../src/lib/backup/format";
import { createDb } from "../src/server/db";
import { gizliDegerler, islemAdresi, islemYeri, panelAdresi } from "../src/server/db/adres";
import { tasiniyorMu } from "../src/server/db/tasiniyor";
import { markErrorsSince } from "../src/server/errors/store";
import { restartWatchOnDeploy } from "../src/server/jobs/watch";

import { baglantiHatasiSatiri } from "./baglanti-hatasi";
import { gunluguSuz } from "./gunluk-suzgeci";
import { runMigrations } from "./migrate";
import { emptySeedOverride, emptySeedSkipReason, predeploySkipReason, productionBranchOverride, productionBranchRefusal } from "./predeploy-guard";
import { SALT_OKUNUR_SATIRI, tasimaSatirlari, yeniVeritabaniKapisi } from "./predeploy-tasima";
import { runSeed } from "./seed";
import { surucuHatasi } from "./surucu-yamasi.mjs";

/**
 * Günlük işlerin izlenmesi canlıya ilk çıkışta başlar (src/server/jobs/watch.ts): işler bu andan sonra hiç çalışmazsa
 * (CRON_SECRET doğru ama Vercel Cron tetiklemiyor) panel ertesi sabah "çalışmadı" der. İşler bir günden uzun süredir
 * kayıt yazmıyorsa (önceki derleme bozuldu ya da eski sürüme dönüldü, kayıt yazmayan kod çalıştı) izleme bu yayından
 * yeniden başlar. Hata kaydının başlangıcı da (yoksa) yazılır. Yazılamazsa derleme durmaz.
 */
async function markJobsWatched(url: string | undefined) {
  if (!url) return;
  const db = createDb(url, 1);
  try {
    if (await restartWatchOnDeploy(db)) console.log("✓ Günlük işlerin izlenmesi bu yayından başlıyor");
    // Hata kaydının başlangıcı (CSP kararı "en az 7 gündür kayıt var mı" diye bakar; docs/HATA-KAYDI.md): yalnız yoksa
    await markErrorsSince(db);
  } catch (e) {
    console.warn("! Günlük işlerin izleme başlangıcı yazılamadı:", (e as Error).message);
  } finally {
    await db.$client.end();
  }
}

/**
 * Çalışma zamanının bağlantısı da açılıyor mu: migration doğrudan adresle (DATABASE_URL_UNPOOLED) yapılır, sayfalar
 * havuzlu adresi (DATABASE_URL) kullanır. İkisi de sunucu sertifikasını doğrular (src/server/db/index.ts › sslOption).
 * Migration'dan önce bakılır: havuzlu adres açılmazsa derleme şemaya dokunmadan durur, yayındaki sürüm de veritabanı
 * da değişmez (yeni sürüm hiç bağlanamadan yayına çıkmasın; geriye uyumsuz bir migration da eski sürümü bozmasın).
 * Boş veritabanında da çalışır ("select 1").
 */
async function checkRuntimeConnection(migrated: string | undefined) {
  const url = panelAdresi(process.env)?.url;
  if (!url || url === migrated) return;
  const db = createDb(url, 1);
  try {
    await db.execute(sql`select 1`);
    console.log("✓ Havuzlu veritabanı bağlantısı açılıyor");
  } finally {
    await db.$client.end();
  }
}

// Hedef db:migrate'teki gibi: kabukta verilen adres .env.local'dakinden önce, boş değer verilmemiş sayılır (denetim
// AL-02, AL-03; src/server/db/adres.ts › islemAdresi). Vercel'de .env.local yok, sonuç değişmez
const shell = { ...process.env };

async function main() {
  // Her şeyden önce derlenecek sürücü: düzeltilmemişse kopan bağlantıda istek asılı kalırdı (önizleme de derlenmez)
  const surucu = surucuHatasi();
  if (surucu) {
    console.error(`✗ ${surucu}`);
    process.exit(1);
  }
  loadEnvConfig(process.cwd());
  // Önce dal: reddedilen derleme veritabanına hiç bağlanmaz (ne migration ne seed ne izleme kaydı)
  const refusal = productionBranchRefusal(process.env);
  if (refusal) {
    console.error(`✗ ${refusal}`);
    process.exit(1);
  }
  const override = productionBranchOverride(process.env);
  if (override) console.warn(`! ${override}`);
  // Veritabanına hiç bağlanmadan (eskisi kapalı olabilir) ve süzgeçten önce: kutu tek harfi değişse açılmaz
  for (const satir of tasimaSatirlari(process.env)) console.log(satir);
  gunluguSuz(gizliDegerler(shell, process.env));
  const skip = predeploySkipReason(process.env);
  if (skip) {
    console.log(`! ${skip}: migration ve seed atlandı`);
    return;
  }
  const { url, yer } = islemAdresi(shell, process.env) ?? {};
  console.log(`Veritabanı: ${yer}`);
  // Taşımayı yürüten kişi "son"dan önce bu satırı arar: havuzdan bağlanan panel dondurmayı atlayabilirdi (adres.ts › panelAdresi)
  if (yer === "eski" && process.env.TASIMA_ALICI?.trim() && panelAdresi(process.env)?.url === url) console.log("✓ Taşıma günü: panel de havuzsuz adresle bağlanıyor, dondurma onu da durdurur");
  const gecis = url && yer === "yeni" ? await yeniVeritabaniKapisi(url, process.env) : null;
  if (gecis === "basladi") console.log("✓ Panel bu yayınla yeni veritabanına geçiyor");
  await checkRuntimeConnection(url);
  await runMigrations(url, { hedef: yer });
  // Boş veritabanına başlangıç verisi yalnız yerelde; canlıda ve uzak veritabanında yalnız SEED_ON_EMPTY=1 ile
  const target = databaseTarget(url ?? "");
  const seedOverride = emptySeedOverride(process.env, target);
  if (seedOverride) console.warn(`! ${seedOverride}`);
  await runSeed({ url, hedef: yer, emptySkip: emptySeedSkipReason(process.env, target) });
  // Geçiş derlemesi yeni veritabanına kendisi bir şey yazmaz: yazsaydı derlemenin kalanı düşünce ya da hemen dönülmek istenince
  // görevin "geri" adımı "orada bir şeyler değişti" deyip dururdu. İzlemenin başlangıcı eskisinden zaten kopyalandı
  if (process.env.VERCEL_ENV === "production" && gecis !== "basladi") await markJobsWatched(url);
}

main().catch((e) => {
  if (tasiniyorMu(e)) console.error(`✗ ${SALT_OKUNUR_SATIRI}`);
  console.error("Veritabanı hazırlığı başarısız:", baglantiHatasiSatiri(e, islemYeri(shell, process.env)) ?? e);
  process.exit(1);
});
