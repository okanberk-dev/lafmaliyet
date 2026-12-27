// Veritabanı işin ortasında kapanınca istemcinin yenilenmesi. postgres.js 3.4.9 sorgu sürerken kopan bağlantının yuvasında
// ölü sorguyu tutar (connection.js › closed, `query` boşaltılmaz). Yuva yeniden bağlanırken sunucu açılışı reddederse
// (kota doldu, parola değişti, sunucu kapanıyor) ret o ölü sorgunun yanıtı sayılır: sıradaki sorgu hiç düşmez, yuva da
// beklemeden yeniden bağlanır, durmadan. Aralık 2026'da yerel denemede ölçüldü: 25 saniyede 12–50 bin bağlantı denemesi;
// sayfa ve sağlık ucu yanıtsız kaldı, yani hata ekranı hiç çıkmadı. Veritabanı açılınca kendiliğinden düzeliyordu.
//
// Burada: bir iş bağlantı hatasıyla düştükten sonra bekleyen işlerin hiçbiri ESIK_MS boyunca sunucuya yazılamadıysa eski
// istemci kapatılır, yerine yenisi kurulur ve yazılmamış işler ona verilir: gerçek nedenle hemen düşerler ya da çalışırlar.
// Yazılmamış iş sunucuya hiç gitmedi, yazım da güvenle verilir. Sunucuda süren bir iş varken istemciye dokunulmaz; yalnız
// istemciyi doğrudan kullanan iş ($client: gece yedeği) burada görünmez, tam o anda yenilenirse yarıda kesilir ve hata verir.
//
// "server-only" yok ve Date okunmaz (retry.ts'teki nedenle). Test: tests/veritabani-kapali-sunucu.test.ts,
// tests/veritabani-baglanti-db.test.ts.

import type postgres from "postgres";

import { connectionErrorCode } from "./retry";

type Istemci = postgres.Sql;
type Islev = (...a: unknown[]) => unknown;
/** postgres.js'in sorgusu: `state` sorgu bir bağlantıya yazılınca dolar (connection.js › execute) */
type Sorgu = PromiseLike<unknown> & { state?: unknown; values(): PromiseLike<unknown> };

/** Açık veritabanına yeni bağlantı bundan çok daha kısa sürer; Neon geç uyanırsa en çok bir kez baştan bağlanılır */
const ESIK_MS = 1_000;

export interface TazeIstemci {
  /** drizzle'ın kullandığı istemci: unsafe ve begin izlenir, ötekiler o anki istemcinin kendisi */
  sql: Istemci;
  /** O anki gerçek istemci (yedek, geri yükleme, kapatma) */
  simdiki(): Istemci;
}

export function tazeIstemci(kur: () => Istemci): TazeIstemci {
  let istemci = kur();
  /** Bu istemcide bir iş bağlantı hatasıyla düştü: ölü sorgu tutan yuva olabilir */
  let supheli = false;
  let isler = new Set<{ an: number; yazildi: () => boolean }>();
  let bekci: ReturnType<typeof setTimeout> | null = null;

  function yenile() {
    const eski = istemci;
    istemci = kur();
    // drizzle tarih ve json çevirilerini kurulurken ilk istemcinin seçeneklerine yazdı (postgres-js/driver.js)
    Object.assign(istemci.options.parsers, eski.options.parsers);
    Object.assign(istemci.options.serializers, eski.options.serializers);
    supheli = false;
    console.warn(`[db] istemci yenilendi: ${isler.size} iş sunucuya hiç gönderilemeden bekliyordu`);
    isler = new Set();
    // Bekleyen işler CONNECTION_DESTROYED ile düşer (calistir yenisine verir)
    eski.end({ timeout: 0 }).catch(() => {});
  }

  function bekciKur() {
    if (!supheli || bekci !== null || isler.size === 0) return;
    bekci = setTimeout(() => {
      bekci = null;
      const simdi = performance.now();
      const bekleyen = [...isler];
      if (supheli && bekleyen.some((i) => simdi - i.an >= ESIK_MS) && bekleyen.every((i) => !i.yazildi())) yenile();
      else bekciKur();
    }, ESIK_MS);
  }

  /** İşi o anki istemciye verir; istemci iş yazılmadan yenilendiyse yenisine */
  async function calistir(ver: (c: Istemci) => { soz: PromiseLike<unknown>; yazildi: () => boolean }): Promise<unknown> {
    for (;;) {
      const sahip = istemci;
      const { soz, yazildi } = ver(sahip);
      const is = { an: performance.now(), yazildi };
      isler.add(is);
      bekciKur();
      try {
        return await soz;
      } catch (e) {
        const kod = connectionErrorCode(e);
        if (sahip !== istemci) {
          if (kod === "CONNECTION_DESTROYED" && !yazildi()) continue;
        } else if (kod !== null) {
          supheli = true;
        }
        throw e;
      } finally {
        isler.delete(is);
        if (isler.size > 0) bekciKur();
        else if (bekci !== null) {
          clearTimeout(bekci);
          bekci = null;
        }
      }
    }
  }

  function unsafe(...a: unknown[]) {
    let satirlar = false;
    let basladi: Promise<unknown> | null = null;
    const calis = () =>
      (basladi ??= calistir((c) => {
        const q = (c.unsafe as unknown as Islev)(...a) as Sorgu;
        return { soz: satirlar ? q.values() : q, yazildi: () => q.state != null };
      }));
    const bekleyen = {
      values() {
        satirlar = true;
        return bekleyen;
      },
      then: (tamam?: ((v: unknown) => unknown) | null, hata?: ((e: unknown) => unknown) | null) => calis().then(tamam, hata),
    };
    return bekleyen;
  }

  function begin(...a: unknown[]) {
    const govde = a[a.length - 1];
    if (typeof govde !== "function") return (istemci.begin as unknown as Islev)(...a);
    return calistir((c) => {
      let girdi = false;
      const izlenen = (...x: unknown[]) => {
        girdi = true;
        return (govde as Islev)(...x);
      };
      return { soz: (c.begin as unknown as Islev)(...a.slice(0, -1), izlenen) as PromiseLike<unknown>, yazildi: () => girdi };
    });
  }

  const sql = new Proxy(istemci, {
    get(_ilk, ad) {
      if (ad === "unsafe") return unsafe;
      if (ad === "begin") return begin;
      return Reflect.get(istemci, ad);
    },
  });
  return { sql, simdiki: () => istemci };
}
