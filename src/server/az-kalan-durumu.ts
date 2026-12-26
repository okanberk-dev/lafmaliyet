import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { azKalanKey, haberDurumuOku, type AzHaberDurumu } from "@/lib/az-kalan-haberi";
import { schema as s, type DB } from "@/server/db";

/**
 * Azalan ürün haberinin kaydı (src/lib/az-kalan-haberi.ts): integration_state'te şube başına bir satır, yeni tablo ve göç yok.
 * Ürünün haber numarası durur; kafede söylenen haberin üç adı ve anı da. Miktar ve eşik yok.
 *
 * Numarayı söyleyen (zil, giden e-posta, kasanın özeti) yazar; kilit yerine karşılaştırıp yazma: okunan kayıt arada değiştiyse
 * yazılmaz, çağıran baştan okur. Böylece aynı anda söyleyenler aynı numarayı söyler ve düşen numara bir daha verilmez.
 */

type Exec = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Arada kayıt değişince baştan deneme sayısı */
const DENEME = 3;

const t = s.integrationState;
const metin = (v: unknown) => JSON.stringify(v);

/** Kaydı, okunan ham hâli (`ham`; satır yoksa null) hâlâ duruyorsa yazar; değiştiyse yazmaz, false */
async function azHaberiYaz(db: Exec, subeId: string, ham: unknown, value: AzHaberDurumu): Promise<boolean> {
  const key = azKalanKey(subeId);
  const updatedAt = new Date();
  const yazilan =
    ham === null || ham === undefined
      ? await db.insert(t).values({ key, value, updatedAt }).onConflictDoNothing({ target: t.key }).returning({ key: t.key })
      : await db
          .update(t)
          .set({ value, updatedAt })
          .where(and(eq(t.key, key), sql`${t.value} = ${metin(ham)}::jsonb`))
          .returning({ key: t.key });
  return yazilan.length > 0;
}

export async function azHaberiHam(db: Exec, subeId: string): Promise<unknown> {
  const [r] = await db.select({ value: t.value }).from(t).where(eq(t.key, azKalanKey(subeId)));
  return r?.value ?? null;
}

/**
 * Kaydı ilerletir ve son hâlini döner. `ilerlet` şimdiki az kalanlarla sonraki hâli verir; arada kayıt değişirse `yeniden`
 * çağrılır (az kalanları da baştan okusun: stok da değişmiş olabilir). Değişmediyse yazmaz. `yaz: false` (e-postanın
 * önizlemesi) yalnız hesaplar; numara yazılınca verilecek olanla aynıdır
 */
export async function azHaberiIlerlet(db: Exec, subeId: string, ilkHam: unknown, ilerlet: (d: AzHaberDurumu, yeniden: boolean) => Promise<AzHaberDurumu>, yaz = true): Promise<AzHaberDurumu> {
  for (let ham = ilkHam, deneme = 1; ; ham = await azHaberiHam(db, subeId), deneme++) {
    const once = haberDurumuOku(ham);
    const sonra = await ilerlet(once, deneme > 1);
    if (!yaz || metin(sonra) === metin(once) || (await azHaberiYaz(db, subeId, ham, sonra)) || deneme === DENEME) return sonra;
  }
}

/**
 * Kafenin saklanan haberini düşürür: mal girişi, iptali, transfer, asgari seviye ve faturayı stoğa ekleme yazılınca zil sonraki
 * yüklemede defteri baştan okur. Damga, o sırada eski defteri okumakta olanın yazmasını da geri çevirir. Kaydı olmayan şubede
 * satır açılmaz
 */
export async function azHaberiEskit(db: Exec, subeler: readonly string[]): Promise<void> {
  if (!subeler.length) return;
  await db
    .update(t)
    .set({ value: sql`(${t.value} - 'haber') || jsonb_build_object('eskidi', (extract(epoch from clock_timestamp()) * 1000000)::bigint)` })
    .where(inArray(t.key, subeler.map(azKalanKey)));
}

/** Sabah e-postasıyla gitmiş haberlerin anahtarları (notification_log); anahtar şubeyi taşır, başka şubenin satırı okunmaz */
export async function gonderilmisHaberler(db: DB, anahtarlar: readonly string[]): Promise<Set<string>> {
  const l = s.notificationLog;
  return new Set((await db.select({ key: l.key }).from(l).where(inArray(l.key, [...anahtarlar]))).map((r) => r.key));
}
