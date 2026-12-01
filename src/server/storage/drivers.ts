/**
 * Fotoğraf deposunun sürücüleri (veritabanı ve "server-only" yok; tests/foto-altyapi.test.ts sınar): canlıda özel
 * Vercel Blob, yerelde dosya sistemi (.data/photos), testte bellek. Hangisinin seçildiği src/server/storage/photos.ts'te.
 * Anahtarlar rastgele ve bir kez yazılır ("kasa-z/2026/10/<uuid>.jpg"; tek ayrık: kasanın tekrar güvenli yolu satırsız
 * kalmış dosyanın üzerine yazar); Blob adresi hiçbir yere çıkmaz, dosya yalnız
 * /api/foto/[id]'den verilir.
 */

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";

import type { PhotoKind } from "@/lib/photo-rules";

export interface PhotoDriver {
  name: "blob" | "fs" | "memory";
  /**
   * Dosyayı yazar; yol varsa hata (`overwrite` verilmezse). `overwrite`: yalnız kasanın tekrar güvenli yolu
   * (src/server/asilpos/gun-fotografi.ts): yol requestId'den türer, satırı olmayan yarım kalmış dosyanın üzerine yazılır
   */
  put(key: string, bytes: Uint8Array, contentType: string, opts?: { overwrite?: boolean; signal?: AbortSignal }): Promise<void>;
  /** Yoksa null */
  get(key: string): Promise<Uint8Array | null>;
  /** Olmayan anahtar hata değildir. `signal`: ağ çağrısının süre sınırı (kasanın ucu kilit tutarken) */
  del(keys: string[], opts?: { signal?: AbortSignal }): Promise<void>;
  /**
   * Önekle başlayan yollar (yalnız kasanın ucunun satırsız kalmış dosyalarının süpürmesi; photos.ts cleanupPhotos). Yoksa
   * süpürme yapılmaz
   */
  list?(prefix: string): Promise<string[]>;
}

/** Depodaki yol: tür / yıl / ay / rastgele kimlik */
export function photoKey(kind: PhotoKind, now: Date, uuid: string, ext: "jpg" | "png" | "webp"): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${kind}/${y}/${m}/${uuid}.${ext}`;
}

/** Yalnız photoKey'in ürettiği biçim (dosya sisteminde ../ ile dışarı çıkılamaz) */
export const PHOTO_KEY_RE = /^[a-z-]+\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

/**
 * Aynı depodaki öteki dosyalar (personel belgeleri; src/server/staff-docs.ts): önek / yıl / ay / rastgele kimlik, PDF de
 * olabilir. Fotoğrafla aynı sürücü ve aynı yol kuralı; önek fotoğraf türlerinden ayrı ("personel-belge")
 */
export const STORED_KEY_RE = /^[a-z-]+\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;

/** Depodaki yol (fotoğraf dışı dosya): önek / yıl / ay / rastgele kimlik */
export function storedKey(prefix: string, now: Date, uuid: string, ext: "jpg" | "png" | "webp" | "pdf"): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${prefix}/${y}/${m}/${uuid}.${ext}`;
}

type BlobGetResult = { statusCode: number; stream: ReadableStream<Uint8Array> | null } | null;

/** @vercel/blob'un kullandığımız üç işlevi (testte sahtesi verilir; özel depo ayarlarını sabitler) */
export interface BlobApi {
  put(
    pathname: string,
    body: Buffer,
    options: { access: "private"; contentType: string; addRandomSuffix: false; allowOverwrite: boolean; cacheControlMaxAge: number; token?: string; abortSignal?: AbortSignal },
  ): Promise<unknown>;
  get(pathname: string, options: { access: "private"; token?: string }): Promise<BlobGetResult>;
  del(pathnames: string[], options?: { token?: string; abortSignal?: AbortSignal }): Promise<void>;
  list?(options: { prefix: string; limit: number; cursor?: string; token?: string }): Promise<{ blobs: { pathname: string }[]; cursor?: string; hasMore: boolean }>;
}

/** Listelemede en çok bu kadar sayfa (sayfa 1000 yol) */
const LIST_PAGES = 10;

/**
 * Özel Vercel Blob: okumak için anahtar gerekir, adresi tek başına işe yaramaz. Bir saatlik önbellek: silinen
 * fotoğraf en geç bir saatte önbellekten de düşer (içerik hiç değişmez: anahtarlar rastgele, üzerine yazılmaz).
 */
export function blobDriver(api: BlobApi, token?: string): PhotoDriver {
  const auth = token ? { token } : {};
  return {
    name: "blob",
    async put(key, bytes, contentType, opts) {
      const signal = opts?.signal ? { abortSignal: opts.signal } : {};
      await api.put(key, Buffer.from(bytes), { access: "private", contentType, addRandomSuffix: false, allowOverwrite: opts?.overwrite === true, cacheControlMaxAge: 3600, ...auth, ...signal });
    },
    async get(key) {
      const res = await api.get(key, { access: "private", ...auth });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      return new Uint8Array(await new Response(res.stream).arrayBuffer());
    },
    async del(keys, opts) {
      if (keys.length) await api.del(keys, opts?.signal ? { ...auth, abortSignal: opts.signal } : auth);
    },
    async list(prefix) {
      if (!api.list) return [];
      const keys: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < LIST_PAGES; page++) {
        const r = await api.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}), ...auth });
        keys.push(...r.blobs.map((b) => b.pathname));
        if (!r.hasMore || !r.cursor) break;
        cursor = r.cursor;
      }
      return keys;
    },
  };
}

function safePath(dir: string, key: string): string {
  if (!STORED_KEY_RE.test(key)) throw new Error(`Geçersiz fotoğraf anahtarı: ${key.slice(0, 80)}`);
  return join(dir, key);
}

/** Yerel geliştirme: dosyalar `dir` altında (varsayılan .data/photos; .gitignore'da) */
export function fsDriver(dir: string): PhotoDriver {
  return {
    name: "fs",
    async put(key, bytes, _contentType, opts) {
      const path = safePath(dir, key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: opts?.overwrite ? "w" : "wx" });
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(safePath(dir, key)));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    },
    async del(keys) {
      for (const key of keys) await rm(safePath(dir, key), { force: true });
    },
    async list(prefix) {
      try {
        const names = await readdir(join(dir, prefix), { recursive: true });
        return names.map((n) => prefix + n.split(sep).join("/")).filter((k) => STORED_KEY_RE.test(k));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw e;
      }
    },
  };
}

/** Testler için bellek deposu */
export function memoryDriver(): PhotoDriver & { keys(): string[] } {
  const files = new Map<string, Uint8Array>();
  return {
    name: "memory",
    async put(key, bytes, _contentType, opts) {
      if (files.has(key) && !opts?.overwrite) throw new Error("Anahtar zaten var");
      files.set(key, new Uint8Array(bytes));
    },
    async get(key) {
      return files.get(key) ?? null;
    },
    async del(keys) {
      for (const k of keys) files.delete(k);
    },
    async list(prefix) {
      return [...files.keys()].filter((k) => k.startsWith(prefix));
    },
    keys: () => [...files.keys()],
  };
}

/**
 * Depo çağrısının kesin süre sınırı. Sinyal AbortController.abort() ile kesilir: hata adı "AbortError" olur ve
 * @vercel/blob yalnız bunda yeniden denemeyi bırakır (AbortSignal.timeout'un "TimeoutError"ını yeniden denenebilir
 * sayar ve 10 denemeyi dakikalarca sürdürür). Sürücü sinyali dinlemese de söz en geç süre dolunca reddedilir.
 * `ms` yoksa sınır yok (telefondan yükleme bugünkü gibi).
 */
export async function withStoreDeadline<T>(ms: number | undefined, run: (signal?: AbortSignal) => Promise<T>): Promise<T> {
  if (!ms) return run(undefined);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Fotoğraf deposu ${ms} ms içinde yanıt vermedi`));
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
