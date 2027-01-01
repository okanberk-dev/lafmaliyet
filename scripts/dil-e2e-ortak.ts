/** Kişinin dili denemelerinin ortak parçaları (scripts/dil-e2e.ts, scripts/dil-aynilik-e2e.ts): tarayıcı, sunucu, kişiler */

import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";

import postgres from "postgres";

import { hashPassword } from "../src/server/auth/password";
import { yalnizBuAdres } from "../src/server/db/adres";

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
  selectOption(s: string, v: string): Promise<unknown>;
  setViewportSize(o: { width: number; height: number }): Promise<void>;
  keyboard: { press(k: string): Promise<void> };
  emulateMedia(o: { media: "screen" | "print" }): Promise<void>;
  screenshot(o: Record<string, unknown>): Promise<unknown>;
  on(olay: "pageerror", f: (e: Error) => void): void;
  $$(s: string): Promise<Oge[]>;
}
export interface Baglam {
  newPage(): Promise<Sayfa>;
  addCookies(c: Record<string, unknown>[]): Promise<void>;
  cookies(): Promise<{ name: string; value: string }[]>;
  clearCookies(): Promise<void>;
  close(): Promise<void>;
}
export interface Tarayici {
  newContext(o?: Record<string, unknown>): Promise<Baglam>;
  close(): Promise<void>;
  version(): string;
}

/**
 * Tarayıcı: projede ya da NODE_PATH'te kurulu Playwright. E2E_KANAL=chrome bu bilgisayardaki Chrome'u açar (kendi boş profiliyle).
 * `args`: tarayıcının ek başlatma seçenekleri (ör. sahte mikrofon)
 */
export async function tarayiciAc(args: string[] = []): Promise<Tarayici> {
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
  return pw.chromium.launch({ ...(kanal ? { channel: kanal } : {}), args });
}

export const ASIL_EPOSTA = "e2e-dil-asil@ornek.test";
export const MAGAZA = "e2e-dil-kes";
export const MAGAZA_ADI = "Kilimani E2E";
/** Adlar harfsiz Türkçe: İngilizce ekranda Türkçe harf kaçmış metin demektir */
const KISILER = {
  asil: { ad: "Owner E2E", eposta: ASIL_EPOSTA, rol: "admin", sube: null },
  mudur: { ad: "Manager E2E", eposta: "e2e-dil-manager@ornek.test", rol: "manager", sube: "tuzla" },
  personel: { ad: "Staff E2E", eposta: "e2e-dil-staff@ornek.test", rol: "staff", sube: "tuzla" },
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
            VALUES (${MAGAZA}, ${MAGAZA_ADI}, 'fiziksel', 'asilpos', true, 48, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', string_to_array(${"barkod,varyant,stok,malkabul,sayim"}, ','))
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

export const TR_MAGAZA = "e2e-dil-try";
export const TR_MAGAZA_ADI = "Moda E2E";
/** Mağazaya bağlı müdür ve personel (şube, rol): Kenya mağazasında ve Türkiye mağazasında */
const MAGAZA_KISILERI = {
  keMudur: { ad: "Shop Manager E2E", eposta: "e2e-dil-ke-manager@ornek.test", rol: "manager", sube: MAGAZA },
  kePersonel: { ad: "Shop Staff E2E", eposta: "e2e-dil-ke-staff@ornek.test", rol: "staff", sube: MAGAZA },
  trMudur: { ad: "Moda Manager E2E", eposta: "e2e-dil-tr-manager@ornek.test", rol: "manager", sube: TR_MAGAZA },
  trPersonel: { ad: "Moda Staff E2E", eposta: "e2e-dil-tr-staff@ornek.test", rol: "staff", sube: TR_MAGAZA },
} as const;
export type MagazaKisiAdi = keyof typeof MAGAZA_KISILERI;

/**
 * İki deneme mağazasının (Kenya ve Türkiye) kişileri ve içeriği: ürünler, iç depolar, kasanın son bildirdiği stok ve her
 * belge türünden her durumda bir belge. Adlar harfsiz: ekranda Türkçe harf görülürse veri değil kaçmış metindir. Eski koşunun
 * kayıtları önce silinir. `hazirla`dan sonra çağrılır
 */
export async function magazaHazirla(sql: postgres.Sql, parola: string): Promise<Record<MagazaKisiAdi, Kisi>> {
  await sql`INSERT INTO branches (id, name, kind, pos_source, active, sort_order, country, currency, business_type, sector, locale, features)
            VALUES (${TR_MAGAZA}, ${TR_MAGAZA_ADI}, 'fiziksel', 'asilpos', true, 49, 'TR', 'TRY', 'perakende', 'ev_yasam', 'tr', string_to_array('barkod,varyant,stok,malkabul,sayim', ','))
            ON CONFLICT (id) DO UPDATE SET active = true, locale = 'tr'`;
  await sql`UPDATE branches SET features = string_to_array('barkod,varyant,stok,malkabul,sayim,icdepo', ',') WHERE id IN (${MAGAZA}, ${TR_MAGAZA})`;
  const hash = await hashPassword(parola);
  const cikti = {} as Record<MagazaKisiAdi, Kisi>;
  for (const k of Object.keys(MAGAZA_KISILERI) as MagazaKisiAdi[]) {
    const { ad, eposta, rol, sube } = MAGAZA_KISILERI[k];
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO users (name, email, role, branch_id, password_hash) VALUES (${ad}, ${eposta}, ${rol}, ${sube}, ${hash})
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, branch_id = EXCLUDED.branch_id, password_hash = EXCLUDED.password_hash, locale = NULL, active = true
      RETURNING id`;
    cikti[k] = { id: r.id, ad, eposta };
  }
  for (const [sube, acan] of [[MAGAZA, cikti.kePersonel], [TR_MAGAZA, cikti.trPersonel]] as const) {
    const belgeler = sql`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_stok_cihazlari WHERE belge_id IN (${belgeler})`;
    await sql`DELETE FROM magaza_stok_belge_satirlari WHERE belge_id IN (${belgeler})`;
    await sql`DELETE FROM magaza_stok_okutmalari WHERE belge_id IN (${belgeler})`;
    await sql`DELETE FROM magaza_stok_raf_kayitlari WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_stok_belgeleri WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_stok_ozetleri WHERE branch_id = ${sube}`;
    await sql`DELETE FROM magaza_depolari WHERE branch_id = ${sube}`;
    await sql`DELETE FROM perakende_urun_gecmisi WHERE branch_id = ${sube}`;
    await sql`DELETE FROM perakende_urunler WHERE branch_id = ${sube}`;
    const urunler = Array.from({ length: 8 }, (_, i) => ({
      branch_id: sube,
      ad: `${["Duvet Cover", "Pillow Case", "Bath Towel", "Table Runner"][i % 4]} ${i + 1}`,
      barkod: `20000000000${i}${i}`.slice(-12),
      sku: `DVT-WHITE-200X220-${i + 1}`,
      grup_kodu: i < 4 ? "SET-A" : null,
      kategori_yolu: i % 2 ? "Bedroom > Bed Linen" : "Bathroom",
      satis_birimi: "adet",
      fiyat: 1_990_00 + i,
    }));
    const u = (await sql<{ id: number }[]>`INSERT INTO perakende_urunler ${sql(urunler)} RETURNING id`).map((x) => x.id);
    const depo = (await sql<{ id: number }[]>`INSERT INTO magaza_depolari (branch_id, ad, kod) VALUES (${sube}, 'Back Room', 'BR'), (${sube}, 'Upper Shelf', NULL) RETURNING id`).map((x) => x.id);
    await sql`INSERT INTO magaza_stok_ozetleri (branch_id, egitim, an, neden, gun, bakiyeler, depo_bakiyeleri, disarida, kasa_kimligi, anahtar)
              VALUES (${sube}, false, now(), 'gun_sonu', '2026-12-11', ${sql.json([[u[0], 12], [u[1], 3], [u[2], 0], [u[3], -2]])}, ${sql.json([[u[0], depo[0], 5]])}, 0, 'KASA-e2e-magaza', 'e2e-ozet')`;
    let surum = 0;
    const belge = async (tur: string, durum: string, o: { kapsam?: string; kaynak_tur?: string; neden?: string; depo_id?: number; hedef_depo_id?: number; iptal_nedeni?: string } = {}) => {
      const bitti = !["sayiliyor", "taslak"].includes(durum);
      const uygulandi = ["uygulandi", "geri_cekildi"].includes(durum);
      const [b] = await sql<{ id: number }[]>`
        INSERT INTO magaza_stok_belgeleri (branch_id, tur, durum, surum, kapsam, kaynak_tur, kaynak_no, neden, depo_id, hedef_depo_id, iptal_nedeni, acan_id, bitiren_id, bitti_at, sonuc_at, onaylayan_adi, onaylandi_at, uygulandi_at, iptal_at, geri_cekildi_at, egitim)
        VALUES (${sube}, ${tur}, ${durum}, ${++surum}, ${o.kapsam ?? null}, ${o.kaynak_tur ?? null}, ${o.kaynak_tur ? "DOC-1" : null}, ${o.neden ?? null}, ${o.depo_id ?? null}, ${o.hedef_depo_id ?? null}, ${o.iptal_nedeni ?? null}, ${acan.id},
                ${bitti ? acan.id : null}, ${bitti ? sql`now()` : null}, ${durum === "incelemede" || uygulandi ? sql`now()` : null}, ${uygulandi || durum === "onaylandi" ? "Owner E2E" : null}, ${uygulandi || durum === "onaylandi" ? sql`now()` : null},
                ${uygulandi ? sql`now()` : null}, ${durum === "iptal" ? sql`now()` : null}, ${durum === "geri_cekildi" ? sql`now()` : null}, false) RETURNING id`;
      for (const [i, urun] of u.slice(0, 3).entries()) {
        const sonuc = tur === "sayim" && bitti && durum !== "kasada" && durum !== "iptal";
        await sql`INSERT INTO magaza_stok_belge_satirlari (belge_id, urun_id, sayilan, ilk_okutma, son_okutma, beklenen, fark, hareket_gordu)
                  VALUES (${b.id}, ${urun}, ${i + 2}, now(), now(), ${sonuc ? 4 : null}, ${sonuc ? i - 2 : null}, ${sonuc ? i === 1 : null})`;
        await sql`INSERT INTO magaza_stok_okutmalari (id, belge_id, urun_id, adet, kisi_id, kisi_adi, cihaz, zaman, istemci_zamani) VALUES (gen_random_uuid(), ${b.id}, ${urun}, ${i + 2}, ${acan.id}, ${acan.ad}, 'e2e-cihaz', now(), now())`;
      }
    };
    // Mağazada tek sayım açık olabilir: öteki açık durumlara acikSayimDurumu geçirir
    for (const d of ["sayiliyor", "uygulandi", "iptal", "geri_cekildi"]) await belge("sayim", d, { kapsam: "tam" });
    for (const d of ["taslak", "onaylandi", "uygulandi", "iptal", "geri_cekildi"]) {
      await belge("mal_kabul", d, { kaynak_tur: d === "taslak" ? "tedarikci" : "ithalat" });
      await belge("cikis", d, { neden: d === "taslak" ? "hasar" : "numune" });
      await belge("transfer", d, { depo_id: depo[0], hedef_depo_id: depo[1] });
    }
  }
  return cikti;
}

/** Mağazanın açık sayımı, verilen durumda (kasanın hesabı ve yöneticinin onayı elle yazılır) */
export async function acikSayimDurumu(sql: postgres.Sql, sube: string, durum: "sayiliyor" | "kasada" | "incelemede" | "onaylandi" | "iptal"): Promise<void> {
  const [b] = await sql<{ id: number }[]>`SELECT id FROM magaza_stok_belgeleri WHERE branch_id = ${sube} AND tur = 'sayim' ORDER BY id LIMIT 1`;
  // Denemenin kendi açtığı sayım ("Sayım aç" düğmesi) kapanır: mağazada tek sayım açık olabilir
  await sql`UPDATE magaza_stok_belgeleri SET durum = 'iptal', iptal_at = now() WHERE branch_id = ${sube} AND tur = 'sayim' AND id <> ${b.id} AND durum IN ('sayiliyor', 'kasada', 'incelemede', 'onaylandi')`;
  const bitti = durum !== "sayiliyor";
  const sonuc = durum === "incelemede" || durum === "onaylandi";
  await sql`UPDATE magaza_stok_belgeleri SET durum = ${durum}, bitiren_id = ${bitti ? sql`acan_id` : null}, bitti_at = ${bitti ? sql`now()` : null}, sonuc_at = ${sonuc ? sql`now()` : null},
            onaylayan_adi = ${durum === "onaylandi" ? "Owner E2E" : null}, onaylandi_at = ${durum === "onaylandi" ? sql`now()` : null}, sayilmayanlar = ${durum === "onaylandi" ? "degistirme" : null}, uygulandi_at = NULL, iptal_at = ${durum === "iptal" ? sql`now()` : null}, iptal_nedeni = NULL WHERE id = ${b.id}`;
  await sql`UPDATE magaza_stok_belge_satirlari SET beklenen = ${sonuc ? 4 : null}, fark = ${sonuc ? sql`sayilan - 4` : null}, hareket_gordu = ${sonuc ? false : null}, karar = NULL WHERE belge_id = ${b.id}`;
}

/** Derlenmiş panel (`next build`) verilen klasörden, verilen portta */
export async function sunucuAc(klasor: string, port: number, dbUrl: string, secret: string): Promise<ChildProcess> {
  // Yarıda kalmış denemenin sunucusu kapıda durabilir: yeni derleme yerine o gezilirdi
  if (await fetch(`http://localhost:${port}/`, { redirect: "manual" }).then(() => true, () => false)) throw new Error(`${port} kapısı dolu: orada çalışan sunucuyu kapatın ya da E2E_PORT verin`);
  const p = spawn(process.execPath, [join(klasor, "node_modules/next/dist/bin/next"), "start", "-p", String(port)], {
    cwd: klasor,
    env: { ...process.env, ...yalnizBuAdres(dbUrl), AUTH_SECRET: secret, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL_EPOSTA, NODE_ENV: "production", PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.stderr?.on("data", (d: Buffer) => {
    if (/error/i.test(d.toString())) process.stderr.write(`  [sunucu ${port}] ${d.toString().slice(0, 300)}`);
  });
  const son = Date.now() + 90_000;
  while (Date.now() < son && p.exitCode === null) {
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
