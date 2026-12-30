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

export function createDb(url = connectionString(), max = Number(process.env.DB_POOL_MAX ?? 5)): DB {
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
    }),
    { schema },
  ) as unknown as DB;
  // Yazım izi: düşen eylemin "Kaydedilmedi" diyebilmesi için (yazim-izi.ts)
  return Object.assign(yazimIzli(kapaliIsaretli(degersizHatalar(db))), { $client: client });
}

/** Sunucu tarafında paylaşılan veritabanı bağlantısı (ilk kullanımda açılır). */
export function getDb(): DB {
  if (!globalForDb.__lafDb) globalForDb.__lafDb = tasiniyorIsaretli(createDb());
  return globalForDb.__lafDb;
}

export { schema };
