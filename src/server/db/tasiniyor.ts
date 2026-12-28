import { sql } from "drizzle-orm";

import { dilli } from "../../lib/dil/hata";
import { TASINIYOR_KODU, tasiniyorMetin } from "../../lib/tasiniyor-metin";
import { UserError } from "../user-error";

/**
 * Veritabanı taşınırken (docs/planlar/coolify-tasima.md) eskisi salt okunur yapılır: okumalar sürer, her yazma Postgres'in
 * 25006 koduyla düşer. Bu dosya o reti her yerde aynı sonuca çevirir:
 * - eylem: `attempt()` ve atılan hatanın kodu (`tasiniyorIsaretli`), ekranda "Panel şu an yeni sunucusuna taşınıyor; …";
 * - kasanın, AsilPOS Uzaktan'ın ve sitenin uçları: 503 ve `Retry-After` (`tasiniyorYaniti`). 4xx ya da 200 dönülmez: kasa
 *   4xx'i kesin ret sayıp kaydı ayırır, 200'de gönderilmiş sayar; 503'te saklar ve sonra yeniden gönderir;
 * - önce dışarıya yazan işler: dışarıya gidilmeden `yazmaAcikOlmali`.
 *
 * "server-only" yazılmaz: betikler ve veritabanı testleri de kullanır.
 */

const SALT_OKUNUR = "25006";

/** Kasaya önerilen bekleme. Taşıma birkaç dakika sürer; kasa zaten kendi aralığıyla da dener */
export const TASINIYOR_BEKLEME_SN = 120;

/** Yazma denenmeden anlaşılan salt okunurluk (yazmaAcikOlmali) */
export class TasiniyorHatasi extends UserError {
  readonly code = SALT_OKUNUR;
  readonly digest = TASINIYOR_KODU;
  constructor() {
    super(dilli(tasiniyorMetin, (m) => m.ileti));
    this.name = "TasiniyorHatasi";
  }
}

/** Hata salt okunur veritabanına yazmaktan mı (drizzle ve çağıranlar asıl hatayı `cause`'da taşır) */
export function tasiniyorMu(e: unknown): boolean {
  for (let h: unknown = e, i = 0; h && typeof h === "object" && i < 6; h = (h as { cause?: unknown }).cause, i++) {
    if ((h as { code?: unknown }).code === SALT_OKUNUR) return true;
  }
  return false;
}

/**
 * Uçların yanıtı: hata taşınmadansa 503, `Retry-After` ve `govde`; değilse null (uç kendi hatasını yazar):
 * `return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500 })`
 */
export function tasiniyorYaniti(e: unknown, govde: Record<string, unknown> = { error: "tasiniyor" }): Response | null {
  if (!tasiniyorMu(e)) return null;
  return Response.json(govde, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": String(TASINIYOR_BEKLEME_SN) } });
}

/**
 * Önce dışarıya, sonra veritabanına yazan işin başında: veritabanı salt okunursa TasiniyorHatasi atılır, dışarıya hiç
 * gidilmez. Yoksa dışarısı değişir, kaydı panelde kalmazdı (sitede yeni fiyat, Paraşüt'te harcanmış yenileme belirteci).
 */
export async function yazmaAcikOlmali(db: { execute(q: ReturnType<typeof sql>): PromiseLike<unknown> }): Promise<void> {
  const satirlar = (await db.execute(sql`select current_setting('transaction_read_only') as kapali`)) as Iterable<{ kapali: string }>;
  if ([...satirlar][0]?.kapali === "on") throw new TasiniyorHatasi();
}

function isaretle(e: unknown): void {
  if (!tasiniyorMu(e) || (e as { digest?: unknown }).digest) return;
  try {
    (e as { digest?: string }).digest = TASINIYOR_KODU;
  } catch {
    // Dondurulmuş nesne: kodu Next hesaplar, ekran genel cümleyi gösterir
  }
}

interface Oturum {
  prepareQuery(...a: unknown[]): { execute(...a: unknown[]): Promise<unknown> };
  transaction(...a: unknown[]): Promise<unknown>;
}

/**
 * Panelin paylaşılan bağlantısı: salt okunur retinin hatası `digest` taşır, Next onu olduğu gibi tarayıcıya verir
 * (next/dist/server/app-render/create-error-handler.js). Hata aynı nesne olarak atılır, başka hiçbir şey değişmez.
 */
export function tasiniyorIsaretli<T extends { _: unknown }>(db: T): T {
  const oturum = (db._ as { session: Oturum }).session;
  const izle = async <R>(is: () => Promise<R>): Promise<R> => {
    try {
      return await is();
    } catch (e) {
      isaretle(e);
      throw e;
    }
  };
  const hazirla = oturum.prepareQuery.bind(oturum);
  oturum.prepareQuery = (...a) => {
    const sorgu = hazirla(...a);
    const calistir = sorgu.execute.bind(sorgu);
    sorgu.execute = (...x) => izle(() => calistir(...x));
    return sorgu;
  };
  const islem = oturum.transaction.bind(oturum);
  oturum.transaction = (...a) => izle(() => islem(...a));
  return db;
}
