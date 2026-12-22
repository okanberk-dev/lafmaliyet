/** Kişinin dili denemelerinin ortak parçaları (scripts/dil-e2e.ts, scripts/dil-aynilik-e2e.ts): tarayıcı, sunucu, kişiler */

import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { hashPassword } from "../src/server/auth/password";

import { isLocalDbUrl } from "./test-db";

const root = process.cwd();

// Playwright panelin bağımlılığı değil: kullanılan kadarının tipi
export interface Oge {
  boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
  isVisible(): Promise<boolean>;
}
export interface Sayfa {
  goto(url: string, o?: Record<string, unknown>): Promise<unknown>;
  url(): string;
  /** Yalnız metin: tsx'in `__name` sarmalayıcısı tarayıcıda tanımsız */
  evaluate<T>(kod: string): Promise<T>;
  waitForFunction(kod: string, a?: undefined, o?: Record<string, unknown>): Promise<unknown>;
  waitForURL(re: RegExp, o?: Record<string, unknown>): Promise<void>;
  waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  click(s: string, o?: Record<string, unknown>): Promise<void>;
  fill(s: string, v: string): Promise<void>;
  setViewportSize(o: { width: number; height: number }): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
}
export interface Baglam {
  newPage(): Promise<Sayfa>;
  addCookies(c: Record<string, unknown>[]): Promise<void>;
  cookies(): Promise<{ name: string; value: string }[]>;
  close(): Promise<void>;
}
export interface Tarayici {
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
  close(): Promise<void>;
  version(): string;
}

/** Tarayıcı: projede ya da NODE_PATH'te kurulu Playwright. E2E_KANAL=chrome bu bilgisayardaki Chrome'u açar (kendi boş profiliyle) */
export async function tarayiciAc(): Promise<Tarayici> {
  let pw: { chromium: { launch(o?: Record<string, unknown>): Promise<Tarayici> } };
  try {
    pw = createRequire(join(root, "package.json"))("playwright");
  } catch {
    try {
      pw = createRequire(join(process.env.NODE_PATH ?? "/yok", "x.js"))("playwright");
    } catch {
      console.error("Playwright bulunamadı: NODE_PATH ile kurulu olduğu node_modules'ü verin.");
      process.exit(2);
    }
  }
  const kanal = process.env.E2E_KANAL?.trim();
  return pw.chromium.launch(kanal ? { channel: kanal } : {});
}

export function yerelVeritabani(): string {
  const url = process.env.E2E_DATABASE_URL?.trim();
  if (url && isLocalDbUrl(url)) return url;
  console.error("E2E_DATABASE_URL bu bilgisayardaki, göçleri uygulanmış bir Postgres olmalı: deneme şube ve kişi yazar.");
  return process.exit(2);
}

export const ASIL_EPOSTA = "e2e-dil-asil@ornek.test";
export const MAGAZA = "e2e-dil-kes";
export const MAGAZA_ADI = "Kilimani E2E";
/** Adlar harfsiz Türkçe: İngilizce ekranda Türkçe harf kaçmış metin demektir */
const KISILER = {
  asil: { ad: "Owner E2E", eposta: ASIL_EPOSTA, rol: "admin", sube: null },
  mudur: { ad: "Manager E2E", eposta: "e2e-dil-mudur@ornek.test", rol: "manager", sube: "tuzla" },
  personel: { ad: "Staff E2E", eposta: "e2e-dil-personel@ornek.test", rol: "staff", sube: "tuzla" },
} as const;
export type KisiAdi = keyof typeof KISILER;
export interface Kisi {
  id: number;
  ad: string;
  eposta: string;
}

/** Deneme mağazası (Kenya, İngilizce) ve üç kişi; kişilerin dili seçilmemiş. Parola her koşuda yeniden üretilir */
export async function hazirla(sql: postgres.Sql, parola: string): Promise<Record<KisiAdi, Kisi>> {
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${MAGAZA}, ${MAGAZA_ADI}, 'fiziksel', 'asilpos', true, 48, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ${sql.array(["barkod", "varyant", "stok", "malkabul", "sayim"])})
            ON CONFLICT (id) DO UPDATE SET active = true, locale = 'en', features = EXCLUDED.features`;
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order) VALUES ('tuzla', 'Tuzla', 'fiziksel', 'asilpos', true, 0) ON CONFLICT (id) DO NOTHING`;
  const hash = await hashPassword(parola);
  const cikti = {} as Record<KisiAdi, Kisi>;
  for (const k of Object.keys(KISILER) as KisiAdi[]) {
    const { ad, eposta, rol, sube } = KISILER[k];
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${ad}, ${eposta}, ${rol}, ${sube}, ${hash})
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, branch_id = EXCLUDED.branch_id, password_hash = EXCLUDED.password_hash, locale = NULL, active = true
      RETURNING id`;
    cikti[k] = { id: r.id, ad, eposta };
  }
  return cikti;
}

/** Derlenmiş panel (`next build`) verilen klasörden, verilen portta */
export async function sunucuAc(klasor: string, port: number, dbUrl: string, secret: string): Promise<ChildProcess> {
  const p = spawn(process.execPath, [join(klasor, "node_modules/next/dist/bin/next"), "start", "-p", String(port)], {
    cwd: klasor,
    env: { ...process.env, DATABASE_URL: dbUrl, AUTH_SECRET: secret, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL_EPOSTA, NODE_ENV: "production", PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.stderr?.on("data", (d: Buffer) => {
    if (/error/i.test(d.toString())) process.stderr.write(`  [sunucu ${port}] ${d.toString().slice(0, 300)}`);
  });
  const son = Date.now() + 90_000;
  while (Date.now() < son) {
    const durum = await fetch(`http://localhost:${port}/giris`, { redirect: "manual" }).then(
      (r) => r.status,
      () => 599,
    );
    if (durum < 500) return p;
    await new Promise((r) => setTimeout(r, 300));
  }
  p.kill("SIGKILL");
  throw new Error(`Sunucu açılmadı: ${port}`);
}

export async function sunucuKapat(p: ChildProcess | null): Promise<void> {
  if (!p || p.exitCode !== null) return;
  await new Promise<void>((r) => {
    p.once("exit", () => r());
    p.kill("SIGTERM");
    setTimeout(() => p.kill("SIGKILL"), 5_000).unref();
  });
}

/** Giriş formu doldurulur ve yollanır; giriş sayfasından çıkana dek beklenir */
export async function girisYap(sayfa: Sayfa, eposta: string, parola: string): Promise<void> {
  await sayfa.waitForSelector("input[name='email']");
  await sayfa.fill("input[name='email']", eposta);
  await sayfa.fill("input[name='password']", parola);
  await sayfa.click("form button[type='submit']");
  await sayfa.waitForFunction("!location.pathname.endsWith('/giris')", undefined, { timeout: 30_000 });
  await durul(sayfa);
}

/** Sayfa çizilip durulana dek: başlık var, iskelet yok, metin art arda iki okumada aynı */
export async function durul(sayfa: Sayfa): Promise<void> {
  await sayfa.waitForFunction("!!document.querySelector('main h1, main h2')", undefined, { timeout: 30_000 }).catch(() => {});
  let onceki = "";
  for (let i = 0; i < 40; i++) {
    const simdi = await sayfa.evaluate<string>("location.pathname + document.title + document.body.innerText + document.querySelectorAll('main [aria-busy=true]').length").catch(() => String(i));
    if (simdi === onceki && !simdi.includes("Yükleniyor…")) return;
    onceki = simdi;
    await new Promise((r) => setTimeout(r, 400));
  }
}
