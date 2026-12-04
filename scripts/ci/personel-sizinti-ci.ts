// Personel sızıntı taraması CI'da (L6-b, 4 Aralık 2026; KALANLAR.md §4.7 L6): scripts/personel-sizinti.ts'in taraması
// (scanStaffLeaks; maliyet ve tutar anahtarları tests/helpers/leak-scan.ts'ten) panelin üretim derlemesine karşı koşar.
//
// Betik kendi geçici veritabanını kurar ve kapatır; canlıya ya da kalıcı bir veritabanına dokunmaz:
//   1. Yalnız bu bilgisayardaki Postgres (SIZINTI_DATABASE_URL, isLocalDbUrl): veritabanı silinip yeniden açılır,
//      migration'lar ve başlangıç verisi (tests/fixtures/baslangic, şubeler) yüklenir.
//   2. Bir personel hesabı açılır, oturum çerezi panelin kendi imzasıyla (AUTH_SECRET, signSession) üretilir.
//   3. `next start` (önceden `next build` alınmış olmalı) o veritabanıyla ayrı bir kapıda başlar; /api/health yanıt
//      verince personel çereziyle tarama koşar: personelin açabildiği her ekranın HTML'i ve RSC yükü, yönetici
//      ekranlarının personeli Bugün'e döndürmesi, kaldırılan ekranların yönlenmesi, /api/canli.
//   4. Sunucu kapanır. Sorun varsa çıkış kodu 1 (CI adımı düşer).
//
// Çalıştırma (CI: .github/workflows/ci.yml › "Personel sızıntı taraması"; yerelde derlemeden sonra):
//   SIZINTI_DATABASE_URL=postgres://localhost/lm_sizinti AUTH_SECRET=… npx tsx scripts/ci/personel-sizinti-ci.ts

import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";

import postgres from "postgres";

import { scanStaffLeaks } from "../personel-sizinti";
import { isLocalDbUrl } from "../test-db";

const PORT = Number(process.env.SIZINTI_PORT ?? 3199);
const BASE = `http://localhost:${PORT}`;
/** Sunucunun açılması için en çok (soğuk başlangıç, ilk istek derlenmiş sayfayı yükler) */
const START_MS = 90_000;

async function resetDatabase(url: string): Promise<void> {
  const target = new URL(url);
  const name = target.pathname.replace(/^\//, "");
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Veritabanı adı yalnız küçük harf, rakam ve _ olabilir: ${name}`);
  const server = new URL(url);
  server.pathname = "/postgres";
  const admin = postgres(server.href, { max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
}

/** Personel hesabı (şubesiz: bütün şubeler, seçici serbest) ve oturum çerezi */
async function staffCookie(url: string): Promise<string> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  let user: { id: number; name: string; session_version: number };
  try {
    [user] = await sql<{ id: number; name: string; session_version: number }[]>`
      insert into users (email, name, password_hash, role)
      values ('personel-sizinti@ci.invalid', 'Sızıntı Personel', 'x', 'staff')
      returning id, name, session_version`;
  } finally {
    await sql.end();
  }
  const { signSession } = await import("../../src/server/auth/session");
  const token = await signSession({ sub: String(user.id), name: user.name, role: "staff", sv: user.session_version });
  // Üretim sunucusu "__Host-" önekli adı okur; öneksiz eski ad da okunur (yerelde geliştirme sunucusu)
  return `__Host-laf_session=${token}; laf_session=${token}`;
}

function startServer(url: string): ChildProcess {
  const require = createRequire(import.meta.url);
  const nextBin = require.resolve("next/dist/bin/next");
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: url, NODE_ENV: "production", PORT: String(PORT) };
  // Canlının adresi ortamda kalmasın: sunucu yalnız geçici veritabanını görür
  delete env.DATABASE_URL_UNPOOLED;
  delete env.POSTGRES_URL;
  const child = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], { env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout?.on("data", (d: Buffer) => process.stdout.write(`[sunucu] ${d}`));
  child.stderr?.on("data", (d: Buffer) => process.stderr.write(`[sunucu] ${d}`));
  return child;
}

async function waitForServer(child: ChildProcess): Promise<void> {
  const until = Date.now() + START_MS;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`Sunucu açılmadan kapandı (çıkış ${child.exitCode})`);
    try {
      const res = await fetch(`${BASE}/api/health`, { redirect: "manual" });
      if (res.status > 0) return;
    } catch {
      // henüz dinlemiyor
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Sunucu ${START_MS / 1000} saniyede açılmadı`);
}

async function main(): Promise<number> {
  const url = process.env.SIZINTI_DATABASE_URL ?? "";
  if (!url) {
    console.error("SIZINTI_DATABASE_URL gerekli (bu bilgisayardaki Postgres'te geçici veritabanı; silinip yeniden açılır)");
    return 2;
  }
  if (!isLocalDbUrl(url)) {
    console.error("Yalnız bu bilgisayardaki sunucu (localhost) kabul edilir: veritabanı silinip yeniden açılır");
    return 2;
  }
  await resetDatabase(url);
  process.env.DATABASE_URL = url;
  delete process.env.DATABASE_URL_UNPOOLED;
  delete process.env.POSTGRES_URL;
  const { runMigrations } = await import("../migrate");
  await runMigrations(url);
  const { runSeed } = await import("../seed");
  await runSeed({ url });
  const cookie = await staffCookie(url);

  const server = startServer(url);
  try {
    await waitForServer(server);
    const { checked, admin, failures, cookie: cookieProblem } = await scanStaffLeaks({ base: BASE, cookie });
    if (cookieProblem) {
      console.error(cookieProblem);
      return 1;
    }
    console.log(`\n${checked} yanıt tarandı, ${admin} yönetici adresi denendi.`);
    if (failures.length) {
      console.error(`\n${failures.length} sorun:\n- ${failures.join("\n- ")}`);
      return 1;
    }
    console.log("Sızıntı yok.");
    return 0;
  } finally {
    server.kill("SIGTERM");
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
