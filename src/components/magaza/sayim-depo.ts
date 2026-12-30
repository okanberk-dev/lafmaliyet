"use client";

/*
 * Telefonun sayım deposu (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu › Kuyruk): IndexedDB, yoksa (özel sekme, eski
 * tarayıcı) localStorage. Kuyruk ve sözlük sayfa yenilense, sekme kapansa ve yeni sürüm dağıtılsa da kalır (kayıt sürümlü,
 * alan eklemek uyumlu). Her değişiklik oku-değiştir-yaz tek IndexedDB işleminde: iki sekme aynı kuyruğa yazsa da okutma
 * kaybolmaz.
 */

const DB_ADI = "asilpos-sayim";
const DEPO = "kayit";

export interface Depo {
  oku(anahtar: string): Promise<unknown>;
  /** Kaydı okur, `fn` ile değiştirir ve yazar (tek işlem); yeni değeri döner */
  degistir<T>(anahtar: string, fn: (eski: unknown) => T): Promise<T>;
  yaz(anahtar: string, deger: unknown): Promise<void>;
  /** Anahtarı önekle başlayan bütün kayıtlar (telefondaki bütün kuyruklar) */
  tara(onek: string): Promise<{ anahtar: string; deger: unknown }[]>;
}

function idbAc(): Promise<IDBDatabase> {
  return new Promise((ok, red) => {
    const r = indexedDB.open(DB_ADI, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(DEPO)) r.result.createObjectStore(DEPO);
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => red(r.error);
    // dil-sabit: teknik; ekrana çıkmaz
    r.onblocked = () => red(new Error("IndexedDB kilitli"));
  });
}

class IdbDepo implements Depo {
  constructor(private readonly db: IDBDatabase) {}

  oku(anahtar: string): Promise<unknown> {
    return new Promise((ok, red) => {
      const r = this.db.transaction(DEPO, "readonly").objectStore(DEPO).get(anahtar);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => red(r.error);
    });
  }

  degistir<T>(anahtar: string, fn: (eski: unknown) => T): Promise<T> {
    return new Promise((ok, red) => {
      const tx = this.db.transaction(DEPO, "readwrite");
      const st = tx.objectStore(DEPO);
      let yeni: T;
      const r = st.get(anahtar);
      r.onsuccess = () => {
        try {
          yeni = fn(r.result);
          st.put(yeni, anahtar);
        } catch (e) {
          tx.abort();
          red(e);
        }
      };
      tx.oncomplete = () => ok(yeni);
      tx.onerror = () => red(tx.error);
      tx.onabort = () => red(tx.error ?? new Error("iptal"));
    });
  }

  async yaz(anahtar: string, deger: unknown): Promise<void> {
    await this.degistir(anahtar, () => deger);
  }

  tara(onek: string): Promise<{ anahtar: string; deger: unknown }[]> {
    return new Promise((ok, red) => {
      const out: { anahtar: string; deger: unknown }[] = [];
      const r = this.db.transaction(DEPO, "readonly").objectStore(DEPO).openCursor(IDBKeyRange.bound(onek, `${onek}\uffff`));
      r.onsuccess = () => {
        const c = r.result;
        if (!c) return ok(out);
        out.push({ anahtar: String(c.key), deger: c.value });
        c.continue();
      };
      r.onerror = () => red(r.error);
    });
  }
}

function yerelOku(anahtar: string): unknown {
  try {
    const v = localStorage.getItem(anahtar);
    return v == null ? undefined : JSON.parse(v);
  } catch {
    return undefined;
  }
}

class YerelDepo implements Depo {
  async oku(anahtar: string): Promise<unknown> {
    return yerelOku(anahtar);
  }

  // Okuma ile yazma arasında beklenmez: aynı anda gelen iki okutma birbirini ezmesin
  async degistir<T>(anahtar: string, fn: (eski: unknown) => T): Promise<T> {
    const yeni = fn(yerelOku(anahtar));
    localStorage.setItem(anahtar, JSON.stringify(yeni));
    return yeni;
  }

  async yaz(anahtar: string, deger: unknown): Promise<void> {
    localStorage.setItem(anahtar, JSON.stringify(deger));
  }

  async tara(onek: string): Promise<{ anahtar: string; deger: unknown }[]> {
    return yerelTara(onek);
  }
}

function yerelTara(onek: string): { anahtar: string; deger: unknown }[] {
  const out: { anahtar: string; deger: unknown }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const a = localStorage.key(i);
      if (!a?.startsWith(onek)) continue;
      try {
        out.push({ anahtar: a, deger: JSON.parse(localStorage.getItem(a) ?? "null") });
      } catch {
        // okunamayan kayıt atlanır
      }
    }
  } catch {
    // depo yok
  }
  return out;
}

let depo: Promise<Depo> | null = null;

/** Telefonun deposu (bir kez açılır) */
export function depoAc(): Promise<Depo> {
  // dil-sabit: teknik; ekrana çıkmaz
  depo ??= (typeof indexedDB === "undefined" ? Promise.reject(new Error("IndexedDB yok")) : idbAc().then((db) => new IdbDepo(db) as Depo)).catch(() => new YerelDepo());
  return depo;
}

/**
 * Telefondaki kayıtları depo AÇMADAN tarar (çıkış uyarısı; kafe dahil her hesabın çıkışında çalışır): sayımın IndexedDB
 * veritabanı hiç kurulmamışsa yalnız localStorage'a bakılır, böylece sayım yapmamış telefonda yeni veritabanı açılmaz.
 * Tarayıcı veritabanlarını listeleyemiyorsa (eski tarayıcı) yalnız localStorage. Hata olursa boş liste: çıkış engellenmez
 */
export async function varsaTara(onek: string): Promise<{ anahtar: string; deger: unknown }[]> {
  const yerel = yerelTara(onek);
  try {
    if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return yerel;
    const dbler = await indexedDB.databases();
    if (!dbler.some((d) => d.name === DB_ADI)) return yerel;
    return [...yerel, ...(await (await depoAc()).tara(onek))].filter((x, i, a) => a.findIndex((y) => y.anahtar === x.anahtar) === i);
  } catch {
    return yerel;
  }
}

const CIHAZ_ANAHTARI = "asilpos.sayim.cihaz";

/** Telefonun kalıcı kimliği (sır değil, rastgele; okutmanın `cihaz`'ı) */
export function cihazKimligi(): string {
  try {
    const v = localStorage.getItem(CIHAZ_ANAHTARI);
    if (v && /^[A-Za-z0-9_-]{8,64}$/.test(v)) return v;
    const yeni = `tel-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
    localStorage.setItem(CIHAZ_ANAHTARI, yeni);
    return yeni;
  } catch {
    return `tel-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  }
}
