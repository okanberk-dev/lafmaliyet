import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { canliTut } from "./canli-tut";
import { adresHatasi, istemciKur, kapaliIsaretli } from "./kapali";
import { withConnectionRetry } from "./retry";
import * as schema from "./schema";
import { tazeIstemci } from "./taze-istemci";

export type DB = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

// Geliştirmede hot-reload sırasında bağlantı havuzunun çoğalmasını önlemek için global'de tutulur.
const globalForDb = globalThis as unknown as { __lafDb?: DB };

export function connectionString(): string {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) {
    throw adresHatasi(
      "DATABASE_URL tanımlı değil. Yerelde .env.local dosyasına, Vercel'de proje ortam değişkenlerine ekleyin.",
    );
  }
  return url;
}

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

export function createDb(url = connectionString(), max = Number(process.env.DB_POOL_MAX ?? 5)): DB {
  // Çözülemeyen adresin hatası parolayı taşımasın (kapali.ts)
  const kur = () =>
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
      ssl: sslOption(url),
      onnotice: () => {},
    });
  // İşin ortasında kapanan veritabanında istemci takılı kalmasın (taze-istemci.ts)
  const client = istemciKur(() => tazeIstemci(kur));
  // Drizzle'ın sorguları uyuyan bağlantıda bir kez yeniden denenir; yine de kurulamayan bağlantının hatası nedenini hata
  // kodunda taşır (kapaliIsaretli). Komut satırının doğrudan kullandığı istemci ($client: yedek, geri yükleme, kapatma)
  // sarılmaz
  const db = drizzle(
    withConnectionRetry(client.sql, {
      onRetry: (code, query, sure) => {
        console.warn(`[db] bağlantı yenilendi (${code}), sorgu yeniden gönderildi: ${query.slice(0, 80)}`);
        // Süre ayrı bir bilgi satırında: uyarı satırı belgede ve testlerde birebir aranır (docs/DEPLOY.md § 3)
        if (sure) console.info(`[db] düşen deneme ${sure.denemeMs} ms sürdü; işlevin ömrü ${sure.omur ? "tutuluyordu" : "tutulmuyordu"}`);
      },
      izle: canliTut,
    }),
    { schema },
  ) as unknown as DB;
  return Object.defineProperty(kapaliIsaretli(db), "$client", { get: client.simdiki, configurable: true, enumerable: true });
}

/** Sunucu tarafında paylaşılan veritabanı bağlantısı (ilk kullanımda açılır). */
export function getDb(): DB {
  if (!globalForDb.__lafDb) globalForDb.__lafDb = createDb();
  return globalForDb.__lafDb;
}

export { schema };
