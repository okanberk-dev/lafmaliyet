import { AsyncLocalStorage } from "node:async_hooks";

import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { AdresHatasi, panelAdresi } from "./adres";
import { canliTut } from "./canli-tut";
import { degersizHatalar } from "./degersiz-hata";
import { istemciKur, kapaliIsaretli } from "./kapali";
import { withConnectionRetry } from "./retry";
import * as schema from "./schema";
import { tasiniyorIsaretli } from "./tasiniyor";
import { yazimIzli } from "./yazim-izi";

export type DB = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

// Geliştirmede hot-reload sırasında bağlantı havuzunun çoğalmasını önlemek için global'de tutulur.
const globalForDb = globalThis as unknown as { __lafDb?: DB };

/** Panelin veritabanı: kararı ./adres.ts verir (yeni adres, yoksa DATABASE_URL) */
export function connectionString(): string {
  const url = panelAdresi()?.url;
  if (!url) {
    throw new AdresHatasi(
      "DATABASE_URL tanımlı değil. Yerelde .env.local dosyasına, Vercel'de proje ortam değişkenlerine ekleyin.",
    );
  }
  return url;
}

/**
 * Açılamayan sunucuda (ECONNREFUSED, CONNECT_TIMEOUT) bir sonraki bağlantıdan önce beklenen süre, saniye: postgres.js'in
 * kendi formülü, üst sınırı 20 yerine 5. Kapalı sunucuda sıradaki iş her denemede daha çok bekliyordu: 30 iş 67 sn sürüyordu,
 * şimdi 17 sn; sunucu dönünce de en çok bu kadar beklenir. 3 saniyeye kadar kesintide geçen iş sayısı aynı (daha küçük
 * sınırda azalıyor). Açık sunucuda (hata yok, n = 0) bekleyiş değişmez
 */
const yenidenBekleme = (n: number) => (0.5 + Math.random() / 2) * Math.min(3 ** n / 100, 5);

/** Bu bilgisayardaki veritabanı (TLS yok) */
const isLocal = (url: string) => /localhost|127\.0\.0\.1|\/tmp|host=\//.test(url);

/**
 * Bağlantının TLS ayarı. Yerelde ve `sslmode=disable` adreslerde yok. Öteki her adreste (Neon) sunucunun sertifikası
 * ve adı doğrulanır ("verify-full"): Neon'un sertifikası Let's Encrypt'ten (ISRG Root X1), Node'un kök sertifikaları
 * bunu tanır. Önceden "require" idi: şifreli ama sertifikası denetlenmeyen bağlantı, araya giren biri kendi
 * sertifikasıyla bütün veriyi okuyabilirdi. Canlı derleme önce havuzlu adresi, sonra migration için doğrudan adresi bu
 * ayarla açar (scripts/predeploy.ts): doğrulama tutmazsa derleme şemaya dokunmadan durur, yayındaki sürüm değişmez.
 * Acil geri dönüş: `DATABASE_SSL=require` (doğrulamasız; docs/DEPLOY.md § 4).
 */
export function sslOption(url: string, env: Record<string, string | undefined> = process.env): false | "require" | "verify-full" {
  if (isLocal(url) || url.includes("sslmode=disable")) return false;
  return env.DATABASE_SSL?.trim() === "require" ? "require" : "verify-full";
}

export function createDb(url = connectionString(), max = Number(process.env.DB_POOL_MAX ?? 5), kapatildi?: () => boolean): DB {
  // Çözülemeyen adresin hatası parolayı taşımasın (kapali.ts)
  const client = istemciKur(() =>
    postgres(url, {
      // Neon/PgBouncer havuzlu bağlantılarda hazırlanmış sorgular desteklenmez
      prepare: false,
      max,
      // Boşta kalan bağlantı 5 sn'de kapanır, hiçbir bağlantı 5 dakikadan uzun yaşamaz. Her sorgu isteğin ömründe
      // idle_timeout + pay kadar tutulduğu için (izle → canli-tut.ts; BOSTA_KAPANIS_MS bu değere bağlıdır) boştaki
      // bağlantılar işlev askıya alınmadan kapanır: uyanışta askıdan kalma soket ya da yarım el sıkışması kalmaz (son
      // sorgusu maxDuration'a çok yakın biten istek ve $client işi hariç; canli-tut.ts). Yeniden deneme (retry.ts) artık
      // yedektir; bağlantı en çok 10 sn bekler, ikinci deneme de işlevin süresine sığsın
      idle_timeout: 5,
      max_lifetime: 5 * 60,
      connect_timeout: 10,
      backoff: yenidenBekleme,
      ssl: sslOption(url),
      onnotice: () => {},
    }),
  );
  // Drizzle'ın sorguları uyuyan bağlantıda bir kez yeniden denenir; yine de kurulamayan bağlantının hatası nedenini hata
  // kodunda taşır (kapaliIsaretli), hiçbir hata sorgunun değerlerini taşımaz (degersizHatalar). Komut satırının doğrudan
  // kullandığı istemci ($client: yedek, geri yükleme, kapatma) sarılmaz
  const db = drizzle(
    withConnectionRetry(client, {
      onRetry: (code, query, sure) => {
        console.warn(`[db] bağlantı yenilendi (${code}), sorgu yeniden gönderildi: ${query.slice(0, 80)}`);
        // Süre ayrı bir bilgi satırında: uyarı satırı belgede ve testlerde birebir aranır (docs/DEPLOY.md § 3)
        if (sure) console.info(`[db] düşen deneme ${sure.denemeMs} ms sürdü; işlevin ömrü ${sure.omur ? "tutuluyordu" : "tutulmuyordu"}`);
      },
      izle: canliTut,
      kapatildi,
    }),
    { schema },
  ) as unknown as DB;
  // Yazım izi: düşen eylemin "Kaydedilmedi" diyebilmesi için (yazim-izi.ts)
  return Object.assign(yazimIzli(kapaliIsaretli(degersizHatalar(db))), { $client: client });
}

/** Süreli bir okumanın kendi bağlantıları (`ayriBaglantiyla`): ilk `getDb()`'de açılır */
interface AyriBaglanti {
  db: DB | null;
  max: number;
  durum: "suruyor" | "bitti" | "doldu";
}
const ayri = new AsyncLocalStorage<AyriBaglanti>();

/**
 * `is`'i kendi kısa ömürlü bağlantılarıyla çalıştırır (içindeki `getDb()` onları verir) ve en çok `ms` bekletir: süre dolunca
 * o bağlantılar kapatılır, süren ve sonra gelen sorgular 57014 ile düşer. Beklemeyi bırakmak (`capped`) yetmez: kilitte
 * bekleyen birkaç sorgu ortak havuzun 5 bağlantısını tutar, işin kalanı da ilerleyemezdi.
 *
 * Ortak havuzun sorgusu iptal EDİLMEZ: postgres.js'in iptali bağlantıya gider, aynı bağlantıdaki başka isteğin sorgusunu
 * keser ya da yanıtını bir sonrakine kaydırır (31 Aralık 2026'da denendi). Yalnız okuyan, sonucundan vazgeçilebilen
 * işler için. İçeride isteğe bağlı bir belleğe yazılan okuma ortak havuzunkinden ayrı tutulur (`currentBranches`): bağlantı
 * kapanınca dışarıda bekleyenin okuması düşmesin
 */
export async function ayriBaglantiyla<T>(ms: number, is: () => Promise<T>, max = 2): Promise<T> {
  const b: AyriBaglanti = { db: null, max, durum: "suruyor" };
  const kapat = (bekle: number) => void b.db?.$client.end({ timeout: bekle }).catch((e) => console.error("[db] süreli okumanın bağlantısı kapanmadı:", e));
  let zamanlayici: ReturnType<typeof setTimeout> | undefined;
  const sure = new Promise<never>((_, dus) => {
    zamanlayici = setTimeout(() => {
      b.durum = "doldu";
      dus(sureDoldu());
      kapat(0);
    }, ms);
  });
  try {
    // drizzle'ın sorgusu beklenince gönderilir: bekleme de bağlamın içinde olmalı
    return await Promise.race([ayri.run(b, async () => await is()), sure]);
  } finally {
    clearTimeout(zamanlayici);
    if (b.durum === "suruyor") {
      b.durum = "bitti";
      kapat(5);
    }
  }
}

/** Süresi dolan okumanın hatası; Postgres'in kestiği sorgununkiyle aynı kod, bağlantı hatası sayılmaz */
class OkumaSuresiDoldu extends Error {
  readonly code = "57014";
}
const sureDoldu = () => new OkumaSuresiDoldu("okumanın süresi doldu");
/** `ayriBaglantiyla`'nın süresi mi doldu (Postgres'in kendi zaman aşımı değil) */
export const okumaSuresiDoldu = (e: unknown): boolean => e instanceof OkumaSuresiDoldu;

/** Sunucu tarafında paylaşılan veritabanı bağlantısı (ilk kullanımda açılır); süreli okumada onun kendi bağlantısı. */
export function getDb(): DB {
  const b = ayri.getStore();
  if (b?.durum === "doldu") throw sureDoldu();
  if (b?.durum === "suruyor") return (b.db ??= tasiniyorIsaretli(createDb(undefined, b.max, () => b.durum === "doldu")));
  if (!globalForDb.__lafDb) globalForDb.__lafDb = tasiniyorIsaretli(createDb());
  return globalForDb.__lafDb;
}

export { schema };
