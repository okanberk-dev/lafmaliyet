// Veritabanı taşınırken derlemenin payı (docs/planlar/coolify-tasima.md). Üç iş:
// - Taşıma görevine iki satır: panelin açık anahtarı ve göreve mühürlü eski adres (tasimaSatirlari).
// - Yeni veritabanının kapısı: taşıma eksiksiz bitmediyse derleme durur, yarım veritabanına yayın yapılmaz (yeniVeritabaniKapisi).
// - Kullanım işareti: panelin yeni veritabanına geçtiği an. O andan sonra taşıma görevi oraya bir daha yazmaz.

import postgres from "postgres";

import { muhurle, MuhurHatasi, panelAnahtari } from "../src/lib/muhurlu-kutu";
import { sslOption } from "../src/server/db";
import { eskiHavuzsuzAdres, type Ortam } from "../src/server/db/adres";

/** Taşımayı yürüten kişi bu iki satırı günlükten alır */
export const TASIMA_SATIRI = { anahtar: "TAŞIMA panelin açık anahtarı: ", kutu: "TAŞIMA mühürlü eski adres: " } as const;

/** Taşıma sırasında (ve sonrasında) eski veritabanı salt okunurdur: ona yayın yapılamaz, derlemenin nedeni düz yazıyla */
export const SALT_OKUNUR_SATIRI =
  "Veritabanı salt okunur: panel yeni veritabanına taşınıyor ya da taşındı. Derleme durdu, yayındaki sürüm ve veritabanı değişmedi (docs/planlar/coolify-tasima.md)";

const dene = (olmadi: string, is: () => string): string => {
  try {
    return is();
  } catch (e) {
    // MuhurHatasi'nın iletisi gizli taşımaz; başka hata taşıyabilir, yalnız adı yazılır
    return `! TAŞIMA: ${olmadi} (${e instanceof MuhurHatasi ? e.message : (e as Error).name})`;
  }
};

/**
 * `TASIMA_ALICI` (görevin açık anahtarı) verilmiş canlı derlemenin göreve yazdığı satırlar; yoksa boş. Veritabanına
 * bağlanmaz: eski veritabanı kapalıyken de yazılır. Günlükte yalnız görevin açabildiği kutu görünür. Mühürlenemeyen adres
 * derlemeyi durdurmaz, nedeni yazılır.
 */
export function tasimaSatirlari(ortam: Ortam): string[] {
  const alici = ortam.TASIMA_ALICI?.trim();
  if (ortam.VERCEL_ENV !== "production" || !alici) return [];
  return [
    dene("panelin açık anahtarı yazılamadı", () => TASIMA_SATIRI.anahtar + panelAnahtari(ortam.AUTH_SECRET).acik),
    dene("eski adres mühürlenemedi", () => {
      const eski = eskiHavuzsuzAdres(ortam);
      // Havuzlu adrese dönülmez: döküm PgBouncer'dan geçen bağlantıda alınamaz
      if (!eski) throw new MuhurHatasi("DATABASE_URL_UNPOOLED tanımlı değil");
      return TASIMA_SATIRI.kutu + muhurle(alici, "eski-adres", eski);
    }),
  ];
}

/** Panelin yeni veritabanını kullanmaya başladığı an, tek satır. Şemayı ve tabloyu taşıma görevi kurar; aynısı oradadır */
const KULLANIM_SQL = `
  create schema if not exists tasima;
  create table if not exists tasima.kullanim (
    no smallint primary key default 1 check (no = 1), basladi timestamptz not null default now(), surum text)`;

/** Görevin ve panelin aynı anda karar vermesini önler: ikisi de işaretleri bu kilidin altında okur ve yazar */
const KILIT_SQL = "lock table tasima.kullanim in exclusive mode";
const KILIT_BEKLEME_MS = 20_000;

/** Yeni veritabanına geçiş reddedildi; ileti nedeni ve yapılacağı söyler, adres taşımaz */
export class GecisReddi extends Error {
  constructor(neden: string) {
    super(`${neden}. Derleme durdu: yayındaki sürüm değişmedi, iki veritabanına da yazılmadı (docs/planlar/coolify-tasima.md)`);
    this.name = "GecisReddi";
  }
}

async function tekIslem<T>(url: string, is: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { prepare: false, max: 1, connect_timeout: 10, ssl: sslOption(url), onnotice: () => {} });
  try {
    return (await sql.begin(async (tx) => {
      await tx.unsafe(`set local lock_timeout = ${KILIT_BEKLEME_MS}`);
      return is(tx);
    })) as T;
  } finally {
    await sql.end();
  }
}

/**
 * Yeni veritabanının kapısı: panel oraya yalnız taşıma eksiksiz bittiyse (`tasima.kayit`'ta sonucu "tamam" olan `son` koşusu)
 * ya da zaten oradaysa (`tasima.kullanim` dolu) geçer. Boş ya da yarım taşınmış bir veritabanı böylece canlıya çıkamaz.
 * İlk geçiş işaretlenir (`basladi`), yalnız canlı derlemede: yerel bir derleme paneli geçmiş saydırmasın, görevin geri dönüş
 * yolu kapanmasın.
 */
export async function yeniVeritabaniKapisi(url: string, ortam: Ortam): Promise<"basladi" | "suruyor"> {
  return tekIslem(url, async (tx) => {
    const [var_] = await tx<{ kayit: boolean; kullanim: boolean }[]>`
      select to_regclass('tasima.kayit') is not null as kayit, to_regclass('tasima.kullanim') is not null as kullanim`;
    if (!var_.kullanim) throw new GecisReddi("Yeni veritabanı hazır değil: taşıma görevi orada hiç çalışmamış");
    await tx.unsafe(KILIT_SQL);
    const kullanim = await tx`select 1 from tasima.kullanim`;
    if (kullanim.length) return "suruyor";
    const biten = var_.kayit ? await tx`select 1 from tasima.kayit where kip = 'son' and bitti is not null and sonuc = 'tamam'` : [];
    if (!biten.length) throw new GecisReddi("Yeni veritabanında bitmiş bir taşıma yok: önce taşıma görevinin \"son\" adımı eksiksiz bitmeli");
    if (ortam.VERCEL_ENV !== "production") throw new GecisReddi("Yeni veritabanına ilk geçiş yalnız canlı derlemeyle yapılır");
    await tx`insert into tasima.kullanim (surum) values (${ortam.VERCEL_GIT_COMMIT_SHA?.trim() || null})`;
    return "basladi";
  });
}

/**
 * Yedekten yüklenen yeni veritabanı da panelindir: panelin yedeği `tasima` şemasını taşımaz, işaretsiz kalan veritabanına
 * bir daha yayın yapılamazdı (scripts/restore.ts). İşaret zaten varsa dokunulmaz.
 */
export async function kullanimiIsaretle(url: string, surum: string): Promise<void> {
  await tekIslem(url, async (tx) => {
    await tx.unsafe(KULLANIM_SQL);
    await tx.unsafe(KILIT_SQL);
    await tx`insert into tasima.kullanim (surum) values (${surum}) on conflict do nothing`;
  });
}
