import { createRequire } from "node:module";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../../src/lib/branches";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

/** Tarayıcının çerez kutusu */
export class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

export interface DilOrtami {
  db: DB;
  /** İsteğin çerezleri; `yeniTarayici` boşaltır */
  jar(): Jar;
  yeniTarayici(): void;
  /** Aynı tarayıcının sonraki isteği: çerezler aynı, istek kabı yeni (oturum belleği kaba bağlıdır) */
  yeniIstek(): void;
  /** Yanıttan sonraya bırakılan işleri (`after`) çalıştırır */
  yanittanSonra(): Promise<void>;
  kapat(): Promise<void>;
}

/** Kişinin dili testlerinin veritabanı: göçler, kafe şubeleri ve İngilizce bir mağaza (Nairobi); Next'in istek işlevleri taklit */
export async function dilOrtami(sunucu: string, ad: string, asil: string): Promise<DilOrtami> {
  const admin = postgres(sunucu, { max: 1, onnotice: () => {} });
  await admin.unsafe(`DROP DATABASE IF EXISTS ${ad} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${ad}`);
  const url = new URL(sunucu);
  url.pathname = `/${ad}`;
  Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kisi-dili-testi-icin-en-az-otuz-iki-karakter", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: asil });
  delete process.env.RESEND_API_KEY;
  let kutu = new Jar();
  const sonraki: (() => unknown)[] = [];
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/headers", { cookies: async () => kutu, headers: async () => new Headers({ "next-action": "test" }) });
  stub("next/navigation", {
    redirect: (to: string) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { to });
    },
    notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
    },
    unstable_rethrow: (e: unknown) => {
      if ((e as Error)?.message === "NEXT_REDIRECT") throw e;
    },
  });
  stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
  const nextServer = require("next/server") as typeof import("next/server");
  stub("next/server", { ...nextServer, connection: async () => {}, after: (is: () => unknown) => void sonraki.push(is) });
  const db = (await import("../../src/server/db")).getDb();
  await migrate(db, { migrationsFolder: "drizzle" });
  for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
  await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", sortOrder: 4, currency: "KES", country: "KE", businessType: "perakende", locale: "en", active: true });
  return {
    db,
    jar: () => kutu,
    yeniTarayici: () => {
      kutu = new Jar();
    },
    yeniIstek: () => {
      const eski = kutu.values;
      kutu = new Jar();
      kutu.values = eski;
    },
    yanittanSonra: async () => {
      for (const is of sonraki.splice(0)) await is();
    },
    kapat: async () => {
      await db.$client.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${ad} WITH (FORCE)`);
      await admin.end();
    },
  };
}
