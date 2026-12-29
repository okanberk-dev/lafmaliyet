// Veritabanı taşınırken derlemenin payı (docs/planlar/coolify-tasima.md). Üç iş:
// - Taşıma görevine iki satır: panelin açık anahtarı ve göreve mühürlü eski adres (tasimaSatirlari).
// - Yeni veritabanının kapısı: taşıma eksiksiz bitmediyse derleme durur, yarım veritabanına yayın yapılmaz (yeniVeritabaniKapisi).
// - Kullanım işareti: panelin yeni veritabanına geçtiği an. O andan sonra taşıma görevi oraya bir daha yazmaz.

import postgres from "postgres";

import { muhurle, MuhurHatasi, panelAnahtari } from "../src/lib/muhurlu-kutu";
import { sslOption } from "../src/server/db";
import { eskiHavuzsuzAdres, type Ortam } from "../src/server/db/adres";
import { istemciKur } from "../src/server/db/kapali";

import { baglantiNedeni } from "./baglanti-hatasi";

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

/** Tek bağlantı; çözülemeyen adresin hatası parolayı taşımaz (kapali.ts › istemciKur) */
const baglan = (url: string) => istemciKur(() => postgres(url, { prepare: false, max: 1, connect_timeout: 10, ssl: sslOption(url), onnotice: () => {} }));

async function tekIslem<T>(url: string, is: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  const sql = baglan(url);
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
 * İlk geçişte eskisi hâlâ salt okunur olmalı: kopyadan sonra yeniden yazmaya açılmışsa oradaki yeni kayıtlar kopyada yoktur, geçen
 * panel onları kimse fark etmeden kaybederdi. Bakılamıyorsa da geçilmez; eskisi temelli kapandıysa `TASIMA_ESKI_KAPALI=evet` yazılır.
 */
async function eskisiDonukOlmali(ortam: Ortam): Promise<void> {
  if (ortam.TASIMA_ESKI_KAPALI?.trim() === "evet") return;
  const url = eskiHavuzsuzAdres(ortam);
  if (!url) throw new GecisReddi("Eski veritabanının hâlâ salt okunur olduğu görülemedi: DATABASE_URL_UNPOOLED tanımlı değil");
  const sql = baglan(url);
  let donuk: string;
  try {
    [{ donuk }] = await sql<{ donuk: string }[]>`select current_setting('transaction_read_only') as donuk`;
  } catch (e) {
    console.error("Eski veritabanına bağlanılamadı:", baglantiNedeni(e) ?? (e as Error).message);
    throw new GecisReddi("Eski veritabanının hâlâ salt okunur olduğu görülemedi: ona bağlanılamadı. Yeniden deneyin; temelli kapandıysa TASIMA_ESKI_KAPALI=evet ile geçilir");
  } finally {
    await sql.end({ timeout: 2 });
  }
  if (donuk !== "on") {
    throw new GecisReddi("Eski veritabanı salt okunur değil: kopyadan sonra yeniden yazmaya açılmış, yenisinde olmayan kayıtlar taşıyor olabilir. Görevin \"geri\" ve \"son\" adımları yinelenmeli");
  }
}

/**
 * Yeni veritabanının kapısı: panel oraya yalnız taşıma eksiksiz bittiyse (`tasima.kayit`'ta sonucu "tamam" olan `son` koşusu)
 * ya da zaten oradaysa (`tasima.kullanim` dolu) geçer. Boş, yarım taşınmış ya da boş bir veritabanından kopyalanmış bir
 * veritabanı böylece canlıya çıkamaz. İlk geçiş işaretlenir (`basladi`), yalnız canlı derlemede: yerel bir derleme paneli geçmiş
 * saydırmasın, görevin geri dönüş yolu kapanmasın. Hepsi tek kilit altında: görev arada işareti kaldırıp eskisini açamaz.
 */
export async function yeniVeritabaniKapisi(url: string, ortam: Ortam): Promise<"basladi" | "suruyor"> {
  return tekIslem(url, async (tx) => {
    const [var_] = await tx<{ kayit: boolean; kullanim: boolean }[]>`
      select to_regclass('tasima.kayit') is not null as kayit, to_regclass('tasima.kullanim') is not null as kullanim`;
    if (!var_.kullanim) throw new GecisReddi("Yeni veritabanı hazır değil: taşıma görevi orada hiç çalışmamış");
    await tx.unsafe(KILIT_SQL);
    const kullanim = await tx`select 1 from tasima.kullanim`;
    if (kullanim.length) return "suruyor";
    const biten = var_.kayit ? await tx`select satir from tasima.kayit where kip = 'son' and bitti is not null and sonuc = 'tamam'` : [];
    if (!biten.length) throw new GecisReddi("Yeni veritabanında bitmiş bir taşıma yok: önce taşıma görevinin \"son\" adımı eksiksiz bitmeli");
    const [{ tablo }] = await tx<{ tablo: boolean }[]>`select to_regclass('public.users') is not null as tablo`;
    const dolu = tablo && biten.some((k) => Number(k.satir) > 0) && (await tx`select 1 from public.users limit 1`).length > 0;
    if (!dolu) throw new GecisReddi("Yeni veritabanındaki kopya boş: içinde kullanıcı yok. Görev yanlış bir veritabanını kopyalamış olabilir");
    if (ortam.VERCEL_ENV !== "production") throw new GecisReddi("Yeni veritabanına ilk geçiş yalnız canlı derlemeyle yapılır");
    await eskisiDonukOlmali(ortam);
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
