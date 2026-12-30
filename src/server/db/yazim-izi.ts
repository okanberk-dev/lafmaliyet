import { AsyncLocalStorage } from "node:async_hooks";

import { kapaliSinifi } from "@/lib/veritabani-kapali";

import { isReadOnlyStatement } from "./retry";

/**
 * Eylemin yazım izi: düşen eylem "Kaydedilmedi" diyebilir mi (src/server/actions/util.ts › attempt; docs/UYARILAR.md)? Bir eylem
 * birkaç kez yazabilir; üçüncü sorguda düşerse ilk ikisi kalmıştır. Ortak istemcinin başarılı her yazımı (okuma dışındaki
 * sorgu, tamamlanan işlem) o eylemin izine geçer; iz boşsa ve düşen sorgu veritabanına ulaşmadıysa ya da geri çevrildiyse
 * hiçbir şeyin yazılmadığı kesindir. Kuşkuda "yazıldı" sayılır: ileti o zaman yalnız "yapılmış olabilir" der. İşlemin
 * içindeki sorgular ayrı ayrı sayılmaz (geri alınabilirler), işlemin tamamlanması sayılır. Siteye giden yazım da ize geçer
 * (src/server/site-link.ts › signedSiteFetch): fiyat önce sitede değişir, panelin kaydı ondan sonra düşebilir.
 * Test: tests/uyari-eylem.test.ts, tests/uyari-site-yazimi-db.test.ts
 */
export interface YazimIzi {
  yazildi: boolean;
}

interface Halka {
  iz: YazimIzi;
  /** Dıştaki eylem (eylem eylemi çağırınca) */
  ust?: Halka;
}
const depo = new AsyncLocalStorage<Halka>();

/** `fn`'i izi tutularak çalıştırır; iç içe eylemin yazımı dıştakinin izine de geçer */
export function izleyerek<T>(iz: YazimIzi, fn: () => T): T {
  return depo.run({ iz, ust: depo.getStore() }, fn);
}

/** Eylem bir şey yazdı (ya da yazmış olabilir); veritabanı dışına yazan da bunu çağırır */
export function isaretle(): void {
  for (let h = depo.getStore(); h; h = h.ust) h.iz.yazildi = true;
}

/** Yanıtı gelmeyen yazım yapılmış olabilir (bağlantı işin ortasında koptu) */
const yanitiKayip = (e: unknown): boolean => {
  const sinif = kapaliSinifi((e as { digest?: unknown } | null)?.digest);
  return sinif === "yanit_yok" || sinif === "baska";
};

type Calisan = { execute(...a: unknown[]): Promise<unknown> };
/** drizzle'ın oturumu (src/server/db/kapali.ts › kapaliIsaretli aynı iki yeri sarar) */
interface Oturum {
  prepareQuery(sorgu: { sql: string }, ...a: unknown[]): Calisan;
  transaction(govde: (tx: unknown) => Promise<unknown>, ayar?: { accessMode?: string }): Promise<unknown>;
}

/** Ortak istemcinin yazımlarını ize geçirir; sorgu, sonuç ve hata değişmez. `kapaliIsaretli`den sonra sarılır (hatanın sınıfını okur) */
export function yazimIzli<T extends { _: unknown }>(db: T): T {
  const oturum = (db._ as { session: Oturum }).session;
  const izle = async <R>(yazar: boolean, is: () => Promise<R>): Promise<R> => {
    if (!yazar || !depo.getStore()) return is();
    try {
      const sonuc = await is();
      isaretle();
      return sonuc;
    } catch (e) {
      if (yanitiKayip(e)) isaretle();
      throw e;
    }
  };
  const hazirla = oturum.prepareQuery.bind(oturum);
  oturum.prepareQuery = (sorgu, ...a) => {
    const hazir = hazirla(sorgu, ...a);
    const calistir = hazir.execute.bind(hazir);
    const yazar = !isReadOnlyStatement(sorgu.sql);
    hazir.execute = (...x) => izle(yazar, () => calistir(...x));
    return hazir;
  };
  const islem = oturum.transaction.bind(oturum);
  oturum.transaction = (govde, ayar) => izle(ayar?.accessMode !== "read only", () => islem(govde, ayar));
  return db;
}
