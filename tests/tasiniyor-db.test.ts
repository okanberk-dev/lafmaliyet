// Panelin veritabanı taşınırken eskisi birkaç dakika salt okunurdur (docs/planlar/coolify-tasima.md; src/server/db/tasiniyor.ts).
// Gerçek Postgres'te, taşıma görevinin yaptığı gibi dondurulmuş (ALTER DATABASE … SET default_transaction_read_only = on)
// veritabanında, uçların kendisiyle ve imzalı isteklerle:
// - kasanın, AsilPOS Uzaktan'ın ve sitenin yazan her ucu 503, `Retry-After` ve tanınan bir yanıt verir: 4xx dönseydi kasa kaydı
//   kesin ret sayıp ayırır, 200 dönseydi gönderilmiş sayardı; hiçbir şey yazılmaz;
// - AYNI istek veritabanı açılınca geçer: 503, geçerli bir kaydı geri çeviren tek nedenin donma olduğunu gösterir;
// - kasanın yalnız okuyan uçları donukken de yanıt verir;
// - eylemler ve giriş "Panel şu an yeni sunucusuna taşınıyor…" der, oturum okuması ve sayfalar sürer;
// - donukken Paraşüt'ün tek kullanımlık yenileme belirteci harcanmaz, siteye fiyat yazılmaz (kaydı panelde kalmazdı).
//
// TASINIYOR_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TASINIYOR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/tasiniyor-db.test.ts

import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { businessDate } from "../src/lib/cash-report";
import { signedHeaders } from "../src/lib/karaoke/signature";
import { DEFAULT_PARASUT_ACCOUNT } from "../src/lib/parasut/accounts";
import { ARACI_PATH } from "../src/lib/parasut/araci";
import { addDays } from "../src/lib/reminders";
import { TASINIYOR_KODU, tasiniyorMetin } from "../src/lib/tasiniyor-metin";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { slipPng } from "./helpers/fis-gorsel";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.TASINIYOR_TEST_DATABASE_URL;
/** Eylemin yanıtı: cümle ve uyarı kodu (docs/UYARILAR.md) */
const EYLEMDE = { ok: false, error: `${tasiniyorMetin.tr.ileti} (P-112)`, kod: "P-112" };
const DB_NAME = `lm_tasima_donuk_${process.pid}`;
const BASE = "https://panel.deneme.test";
const SITE = "https://site.deneme.test";
const PARASUT = "https://parasut.deneme.test";
const ASIL = "asil@ornek.test";
const PAROLA = "Tasima-Testi-4821";
// Uydurma anahtarlar; gerçek değil
const ANAHTAR = { marina: "marina-uydurma-kasa-anahtari-0123456789-abcdefgh", nairobi: "nairobi-uydurma-kasa-anahtari-0123456789-abcdefg" };
const UZAKTAN = "uzaktan-uydurma-anahtari-0123456789-abcdefghijkl";
const SITE_ANAHTARI = "site-uydurma-anahtari-0123456789-abcdefghijklmno";
const KASA = "KASA-nairobi-A1";
/** Dün (iş günü): gün sonu taşınırken geliyor. Ondan önceki günün gün sonu gelmiş, fotoğrafı taşınırken geliyor */
const GUN = addDays(businessDate(new Date()), -1);
const ONCEKI_GUN = addDays(GUN, -1);

const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim"] };

type Isleyici = (r: NextRequest) => Promise<Response>;
interface Istek {
  ad: string;
  isle: () => Promise<Isleyici>;
  yontem?: "GET" | "POST";
  yol: string;
  sorgu?: Record<string, string>;
  /** İmzanın anahtarı; yoksa imzasız */
  anahtar?: string;
  /** Her gönderimde aynı gövde: kasa kaydını olduğu gibi yeniden gönderir */
  govde?: unknown;
  /** Donukken yanıtın gövdesi (varsayılan `{ error: "tasiniyor" }`) */
  donuk?: Record<string, unknown>;
}

const MENU: Istek = { ad: "menü", isle: async () => (await import("../src/app/api/panel/pos/menu/route")).GET, yol: "/api/panel/pos/menu", anahtar: ANAHTAR.marina };

class Kutu {
  degerler = new Map<string, string>();
  get(name: string) {
    const value = this.degerler.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string) {
    if (value === "") this.degerler.delete(name);
    else this.degerler.set(name, value);
  }
  delete(name: string) {
    this.degerler.delete(name);
  }
  getAll() {
    return [...this.degerler].map(([name, value]) => ({ name, value }));
  }
}

describe("taşınırken salt okunur veritabanı", { skip: !SERVER_URL && "TASINIYOR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let modul: typeof import("../src/server/db");
  const kutu = new Kutu();
  let basliklar = new Headers();
  /** Yanıttan sonraya bırakılan işler: donukken de koşulur, isteği bozmaz */
  const sonraki: (() => unknown)[] = [];
  const gunluk: string[] = [];
  const disari: { yontem: string; adres: string }[] = [];
  const gercekFetch = globalThis.fetch;
  let istekler: Istek[] = [];
  const db = (): DB => modul.getDb();

  /** Taşıma görevinin yaptığı ayar; yalnız yeni bağlantılar görür, bu yüzden havuz yenilenir */
  const ayarla = async (donuk: boolean) => {
    await admin.unsafe(`alter database ${DB_NAME} ${donuk ? "set default_transaction_read_only = on" : "reset default_transaction_read_only"}`);
    const g = globalThis as unknown as { __lafDb?: DB };
    await g.__lafDb?.$client.end();
    delete g.__lafDb;
  };

  const sessiz = async <T>(fn: () => Promise<T>): Promise<T> => {
    const sakli = { info: console.info, warn: console.warn, error: console.error };
    const topla = (...a: unknown[]) => void gunluk.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(" "));
    Object.assign(console, { info: topla, warn: topla, error: topla });
    try {
      return await fn();
    } finally {
      Object.assign(console, sakli);
    }
  };

  let ip = 0;
  const gonder = async (i: Istek) => {
    const yontem = i.yontem ?? "POST";
    const u = new URL(`${BASE}${i.yol}`);
    for (const [k, v] of Object.entries(i.sorgu ?? {})) u.searchParams.set(k, v);
    const metin = yontem === "POST" ? JSON.stringify(i.govde) : "";
    const h: Record<string, string> = { "x-forwarded-for": `10.1.0.${++ip}`, ...(i.anahtar ? signedHeaders(i.anahtar, yontem, u, metin, Date.now()) : {}) };
    if (yontem === "POST") h["content-type"] = "application/json";
    const isle = await i.isle();
    const r = await sessiz(() => isle(new Request(u.href, { method: yontem, headers: h, ...(yontem === "POST" ? { body: metin } : {}) }) as unknown as NextRequest));
    await sessiz(async () => {
      for (const fn of sonraki.splice(0)) await Promise.resolve(fn()).catch(() => {});
    });
    const yanit = await r.text();
    return { durum: r.status, bekle: r.headers.get("retry-after"), onbellek: r.headers.get("cache-control"), govde: (yanit ? JSON.parse(yanit) : null) as Record<string, unknown> | null };
  };

  /** Bütün tabloların satır sayısı: donukken hiçbir şey yazılmadığının kanıtı */
  const satirlar = async (): Promise<Record<string, number>> => {
    const tablolar = (await db().execute(sql`select table_name as ad from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)) as unknown as { ad: string }[];
    const say: Record<string, number> = {};
    for (const { ad } of tablolar) say[ad] = Number(((await db().execute(sql.raw(`select count(*) as n from "${ad}"`))) as unknown as { n: string }[])[0].n);
    return say;
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    for (const k of Object.keys(process.env)) if (/SYNC_SECRET|CLOUD_|^ASILPOS_|^PARASUT_|RESEND|ANTHROPIC|BLOB_|^PANEL_DATABASE/.test(k)) delete process.env[k];
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "tasiniyor-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      ADMIN_2FA_OPTIONAL: "1",
      LADMIN_ANA_ADMIN: ASIL,
      APP_URL: BASE,
      LAFFOGATO_URL: SITE,
      KARAOKE_SYNC_SECRET: SITE_ANAHTARI,
      ASILPOS_UZAKTAN_PANEL_SECRET: UZAKTAN,
      PARASUT_CLIENT_ID: "deneme-istemci",
      PARASUT_CLIENT_SECRET: "deneme-sir",
      PARASUT_COMPANY_ID: "424242",
      PARASUT_BASE_URL: PARASUT,
      PARASUT_ISSUER: PARASUT,
      PARASUT_AUTHORIZE_URL: `${PARASUT}/oauth/authorize`,
      PARASUT_TOKEN_URL: `${PARASUT}/oauth/token`,
    });
    globalThis.fetch = (async (girdi: string | URL | Request, init?: RequestInit) => {
      const u = new URL(typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.href : girdi.url);
      disari.push({ yontem: init?.method ?? "GET", adres: `${u.origin}${u.pathname}` });
      if (u.origin === PARASUT && u.pathname === "/oauth/token") return Response.json({ access_token: "ERISIM-YENI", refresh_token: "YENILEME-YENI", expires_in: 7200, created_at: Math.floor(Date.now() / 1000) });
      return Response.json({ error: "unavailable" }, { status: 500 });
    }) as typeof fetch;

    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => kutu, headers: async () => basliklar });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void sonraki.push(fn) });

    modul = await import("../src/server/db");
    await migrate(db(), { migrationsFolder: "drizzle" });
    await seedBranches(db());
    await db().insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "fethiye", name: "Fethiye", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 5 },
      { id: "bodrum", name: "Bodrum", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 6 },
    ]);
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, secret] of Object.entries(ANAHTAR)) await db().transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret, ...(id === "marina" ? { switchDay: ONCEKI_GUN } : {}) }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    (await import("../src/server/pos/tills")).forgetPosTills();
    const { hashPassword } = await import("../src/server/auth/password");
    const [asil] = await db().insert(s.users).values({ name: "Asıl", email: ASIL, role: "admin", passwordHash: await hashPassword(PAROLA) }).returning();
    const kisi = { id: asil.id, name: "Asıl", role: "admin" as const, branchId: null };

    // Mağazanın belgeleri: sayım, mal kabul ve çıkışı kasa çekti; ikinci mal kabul çekilmeyi bekliyor; taslak açık
    const { urunOlustur } = await import("../src/server/perakende/katalog");
    const urun = async (ad: string, barkod: string) => (await urunOlustur(kisi, "nairobi", { ad, barkod, fiyat: 1_000_00 })).urun.id;
    const [nevresim, tava] = [await urun("Duvet Cover", "8680000000013"), await urun("Frying Pan", "8680000000051")];
    const b = await import("../src/server/perakende/stok-belgesi");
    const simdi = () => new Date().toISOString();
    const okut = (id: number, urunId: number, adet: number) =>
      b.okutmalariYaz(kisi, id, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: simdi(), olaylar: [{ id: randomUUID(), barkod: null, urunId, adet, zaman: simdi() }] }, db());
    const sayim = await b.belgeAc(kisi, "nairobi", { tur: "sayim", kapsam: "tam" }, db());
    await okut(sayim.id, nevresim, 2);
    await b.sayimiBitir(kisi, sayim.id, db());
    const malKabul = async (no: string) => {
      const x = await b.belgeAc(kisi, "nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: no }, db());
      await okut(x.id, tava, 3);
      await b.belgeyiTamamla(kisi, x.id, db());
      return x.id;
    };
    const mk = await malKabul("C-2026-118");
    const cikis = await b.belgeAc(kisi, "nairobi", { tur: "cikis", neden: "hasar" }, db());
    await okut(cikis.id, nevresim, 1);
    await b.belgeyiTamamla(kisi, cikis.id, db());
    const taslak = await b.belgeAc(kisi, "nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "F-77", tedarikciAdi: "Acme Textiles" }, db());

    // Kafe: malzeme, dünün gün sonu, bir ürün, kurulum kodu, kasa açılışının belirteci
    const [malzeme] = await db().insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "gr", packagePrice: 100, packageSize: 1000, countUnit: "KG" }).returning({ id: s.ingredients.id });
    const kurulum = await import("../src/server/asilpos/kurulum");
    const kod = await kurulum.issueInstallCode(db(), { branchId: "fethiye", email: "kurulum@ornek.test", by: null });
    const session = await import("../src/server/auth/session");
    const belirtec = await session.signKasaAcilis({ sub: String(asil.id), sv: asil.sessionVersion, kasa: "kasa-a-00000001" });
    const [kategori] = await db().insert(s.categories).values({ name: "Tatlı", sortOrder: 1 }).returning({ id: s.categories.id });
    const { insertProduct } = await import("../src/server/data/product-create");
    const { syncSaleItems, setSaleItemBranches } = await import("../src/server/menu/sale-items");
    const kek = await db().transaction(async (tx) => {
      const p = await insertProduct(tx, { name: "Kek", size: "M", categoryId: kategori.id, price: 90 }, { changedBy: "Ali" });
      await syncSaleItems(tx, [p.id]);
      const [{ kalem }] = await tx.select({ kalem: s.products.saleItemId }).from(s.products).where(eq(s.products.id, p.id));
      await setSaleItemBranches(tx, { saleItemId: kalem!, changes: [{ branchId: "marina", onMenu: true }], by: "Ali" });
      return { id: p.id, kalem: kalem! };
    });
    const { writeMenuKaynagi } = await import("../src/server/asilpos/menu");
    await db().transaction((tx) => writeMenuKaynagi(tx, "marina", "karma", "Test"));
    const surucu = (await import("../src/server/storage/drivers")).memoryDriver();
    (await import("../src/server/storage/photos")).__setPhotoDriverForTests(surucu);

    const gunGovdesi = (date: string) => {
      const g: Record<string, unknown> = { ...(JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/kabul-gunu-2026-11-22.json"), "utf8")) as Record<string, unknown>), date };
      delete g.cashMoves;
      delete g.bankPos;
      return g;
    };
    const M = { anahtar: ANAHTAR.marina };
    const gunSonu = (date: string): Istek => ({ ad: "gün sonu", isle: async () => (await import("../src/app/api/pos/gun/route")).POST, yol: "/api/pos/gun", ...M, govde: gunGovdesi(date) });
    const onceki = await gonder(gunSonu(ONCEKI_GUN));
    assert.equal(onceki.durum, 200, JSON.stringify(onceki.govde));
    // Kasa menüyü önceden okumuş: işareti yerinde, donukken yalnız okur
    assert.equal((await gonder({ ...MENU, yontem: "GET" })).durum, 200);
    const N = { anahtar: ANAHTAR.nairobi };
    const n = (ek: Record<string, unknown>) => ({ v: 1, sube: "nairobi", kasa: KASA, anahtar: `tekrar-${randomUUID()}`, ...ek });
    const belgeSurumu = async (id: number) => (await db().select({ surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0].surum;
    const belgeler: Istek = { ad: "stok belgeleri (ilk çeken kasa belgeyi alır)", isle: async () => (await import("../src/app/api/panel/pos/stok/belgeler/route")).GET, yontem: "GET", yol: "/api/panel/pos/stok/belgeler", sorgu: { sube: "nairobi", kasa: KASA, v: "1" }, ...N };
    assert.equal((await gonder(belgeler)).durum, 200);
    await malKabul("C-2026-119");
    const TASINIYOR = tasiniyorMetin.tr.ileti;
    const uzaktan = async (govde: Record<string, unknown>) => {
      const r = await gonder({ ad: "", isle: async () => (await import("../src/app/api/asilpos/uzaktan/menu/route")).POST, yol: "/api/asilpos/uzaktan/menu", anahtar: UZAKTAN, govde: { v: 1, branch: "marina", actor: { email: ASIL, name: "Asıl", role: "sahip" }, ...govde } });
      return r;
    };
    const oku = await uzaktan({ op: "oku", item: { id: String(kek.kalem) } });
    assert.equal(oku.durum, 200, JSON.stringify(oku.govde));
    const kalem = (oku.govde!.items as { surum: string }[])[0];

    istekler = [
      gunSonu(GUN),
      { ad: "gün sonu fotoğrafı", isle: async () => (await import("../src/app/api/panel/pos/gun-fotografi/route")).POST, yol: "/api/panel/pos/gun-fotografi", ...M, govde: { version: 1, date: ONCEKI_GUN, tur: "kasa-okc", requestId: "01JF0000000000000000000001", gonderen: "Ayşe", gorsel: Buffer.from(slipPng(["PAVO", "Z RAPORU", "TOPLAM|*5.215,00"])).toString("base64") } },
      { ad: "mal girişi", isle: async () => (await import("../src/app/api/panel/pos/stok/giris/route")).POST, yol: "/api/panel/pos/stok/giris", ...M, govde: { sube: "marina", gun: GUN, kalemler: [{ malzeme: malzeme.id, miktar: 2, birim: "KG", carpan: 1000 }], anahtar: "kasa-kayit-0001", kisi: "Ayşe" } },
      { ad: "menü geçiş raporu", isle: async () => (await import("../src/app/api/panel/pos/menu/rapor/route")).POST, yol: "/api/panel/pos/menu/rapor", ...M, govde: { version: 1, sube: "marina", isaret: "0.0", kaynak: "karma", kip: "karma", at: simdi(), engelleyen: 0, genel: [], sayilar: { eslesen: 1, alanFarki: 0, kasadaVar: 0, eskiSite: 0, paneldeVar: 0, cakisan: 0, yerel: 0, zatenPanel: 0 }, satirlar: [] } },
      belgeler,
      { ad: "sayımın sonucu", isle: async () => (await import("../src/app/api/panel/pos/stok/belge/sonuc/route")).POST, yol: "/api/panel/pos/stok/belge/sonuc", ...N, govde: n({ belge: sayim.id, surum: await belgeSurumu(sayim.id), egitim: false, satirlar: [[nevresim, 3, -1, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }) },
      { ad: "belgenin durumu", isle: async () => (await import("../src/app/api/panel/pos/stok/belge/durum/route")).POST, yol: "/api/panel/pos/stok/belge/durum", ...N, govde: n({ belge: cikis.id, surum: await belgeSurumu(cikis.id), egitim: false, durum: "bekliyor", neden: "urun_yok", sayi: 1 }) },
      { ad: "belge uygulandı", isle: async () => (await import("../src/app/api/panel/pos/stok/belge/uygulandi/route")).POST, yol: "/api/panel/pos/stok/belge/uygulandi", ...N, govde: n({ belge: mk, surum: await belgeSurumu(mk), egitim: false, an: simdi(), uygulanan: [[tava, 3]], uygulanmayan: [], bakiyeler: [[tava, 3]] }) },
      { ad: "kasadaki okutma", isle: async () => (await import("../src/app/api/panel/pos/stok/belge/olaylar/route")).POST, yol: "/api/panel/pos/stok/belge/olaylar", ...N, govde: { v: 1, sube: "nairobi", kasa: KASA, belge: taslak.id, gonderim: simdi(), olaylar: [{ id: randomUUID(), barkod: "8680000000013", adet: 2, kisi: "Amina", zaman: simdi() }] } },
      { ad: "stok özeti", isle: async () => (await import("../src/app/api/panel/pos/stok/ozet/route")).POST, yol: "/api/panel/pos/stok/ozet", ...N, govde: n({ egitim: false, an: simdi(), neden: "gun_sonu", gun: GUN, bakiyeler: [[nevresim, 5]] }) },
      { ad: "deneme bitti", isle: async () => (await import("../src/app/api/panel/pos/stok/gecis/route")).POST, yol: "/api/panel/pos/stok/gecis", ...N, govde: n({ v: 4, an: simdi(), neden: "deneme_bitti", belgeler: [], duzeltmeler: [] }) },
      { ad: "kasa açılışı: giriş", isle: async () => (await import("../src/server/asilpos/acilis-route")).girisPOST, yol: "/api/asilpos/acilis/giris", govde: { eposta: ASIL, parola: PAROLA, kasa: { kimlik: "kasa-a-00000001", surum: "1.2.3" } }, donuk: { ok: false, error: "tasiniyor", mesaj: TASINIYOR } },
      { ad: "kasa açılışı: şubeye bağla", isle: async () => (await import("../src/server/asilpos/acilis-route")).baglaPOST, yol: "/api/asilpos/acilis/bagla", govde: { belirtec, sube: "bodrum", kasa: { kimlik: "kasa-a-00000001", surum: "1.2.3" } }, donuk: { ok: false, error: "tasiniyor", mesaj: TASINIYOR } },
      { ad: "kasa açılışı: personel teslimi", isle: async () => (await import("../src/server/asilpos/acilis-route")).teslimPOST, yol: "/api/asilpos/acilis/teslim", ...M, govde: {}, donuk: { ok: false, error: "tasiniyor", mesaj: TASINIYOR } },
      { ad: "kurulum kodu", isle: async () => (await import("../src/server/asilpos/kurulum-route")).POST, yol: "/api/asilpos/kurulum", govde: { kod: kod.raw, surum: "1.0.0" }, donuk: { ok: false, error: TASINIYOR } },
      { ad: "Uzaktan'dan fiyat", isle: async () => (await import("../src/app/api/asilpos/uzaktan/menu/route")).POST, yol: "/api/asilpos/uzaktan/menu", anahtar: UZAKTAN, govde: { v: 1, op: "fiyat", requestId: randomUUID(), branch: "marina", actor: { email: ASIL, name: "Asıl", role: "sahip" }, item: { id: String(kek.kalem) }, set: { priceMinor: 9_500 }, effectiveFrom: null, surum: kalem.surum }, donuk: { error: TASINIYOR, code: "tasiniyor" } },
    ];
    // Teslim ancak kasaya gönderilmiş personel varsa yazar
    const ilk = await import("../src/server/asilpos/ilk-personel");
    await ilk.saveIlkPersonel(db(), "marina", [{ ad: "Patron", rol: "patron", pin: "482915" }] as unknown as Parameters<typeof ilk.saveIlkPersonel>[2], "test");
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    assert.equal((await ilk.personelForKasa(db(), "marina", publicKey.export({ type: "spki", format: "der" }).toString("base64")))?.length, 1);
    // Süresi dolmak üzere olan Paraşüt oturumu
    const { readParasutConfig } = await import("../src/server/parasut/config");
    const { saveParasutToken } = await import("../src/server/parasut/client");
    await saveParasutToken(await readParasutConfig(DEFAULT_PARASUT_ACCOUNT), { access_token: "ERISIM-ESKI", refresh_token: "YENILEME-ESKI", expires_in: 60, created_at: Math.floor(Date.now() / 1000) } as Parameters<typeof saveParasutToken>[1]);
    disari.length = 0;
  });

  after(async () => {
    globalThis.fetch = gercekFetch;
    await (globalThis as unknown as { __lafDb?: DB }).__lafDb?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const parasutIstegi = (): Istek => ({ ad: "sitenin Paraşüt erişimi", isle: async () => (await import("../src/app/api/panel/parasut/anahtar/route")).POST, yol: ARACI_PATH, anahtar: SITE_ANAHTARI, govde: { companyId: "424242" } });

  test("donukken yazan her uç 503 ve Retry-After verir, hiçbir şey yazılmaz; dışarıya gidilmez", async () => {
    const once = await satirlar();
    await ayarla(true);
    const sapan: string[] = [];
    for (const i of istekler) {
      const r = await gonder(i);
      const beklenen = JSON.stringify([503, "120", "no-store", i.donuk ?? { error: "tasiniyor" }]);
      const gelen = JSON.stringify([r.durum, r.bekle, r.onbellek, r.govde]);
      if (gelen !== beklenen) sapan.push(`${i.ad}: ${gelen}`);
    }
    assert.deepEqual(sapan, []);
    assert.deepEqual(await satirlar(), once);
    assert.deepEqual(disari, []);
  });

  test("donukken kasanın yalnız okuyan uçları yanıt verir", async () => {
    const okuyan: Istek[] = [
      { ad: "bağlantı", isle: async () => (await import("../src/app/api/panel/pos/baglanti/route")).GET, yol: "/api/panel/pos/baglanti", sorgu: { sube: "marina", uygulanan: "", ksurum: "0.60.0", kbuild: "202612100900" }, anahtar: ANAHTAR.marina },
      MENU,
      { ad: "personel", isle: async () => (await import("../src/app/api/panel/pos/personel/route")).GET, yol: "/api/panel/pos/personel", sorgu: { sube: "marina" }, anahtar: ANAHTAR.marina },
      { ad: "ürünler", isle: async () => (await import("../src/app/api/panel/pos/urunler/route")).GET, yol: "/api/panel/pos/urunler", anahtar: ANAHTAR.marina },
      { ad: "gider kategorileri", isle: async () => (await import("../src/app/api/panel/pos/gider-kategorileri/route")).GET, yol: "/api/panel/pos/gider-kategorileri", anahtar: ANAHTAR.marina },
      { ad: "devir", isle: async () => (await import("../src/app/api/panel/pos/devir/route")).GET, yol: "/api/panel/pos/devir", sorgu: { date: GUN }, anahtar: ANAHTAR.marina },
      { ad: "malzemeler", isle: async () => (await import("../src/app/api/panel/pos/stok/malzemeler/route")).GET, yol: "/api/panel/pos/stok/malzemeler", sorgu: { sube: "marina" }, anahtar: ANAHTAR.marina },
      { ad: "uygulananlar", isle: async () => (await import("../src/app/api/panel/pos/stok/uygulananlar/route")).GET, yol: "/api/panel/pos/stok/uygulananlar", sorgu: { sube: "nairobi", kasa: KASA, v: "4" }, anahtar: ANAHTAR.nairobi },
    ];
    for (const i of okuyan) {
      const r = await gonder({ ...i, yontem: "GET" });
      assert.equal(r.durum, 200, `${i.ad}: ${JSON.stringify(r.govde).slice(0, 200)}`);
    }
  });

  test("donukken eylem ve giriş cümleyi söyler; oturum okunur, hata tarayıcıya tanınan kodla gider", async () => {
    const { attempt } = await import("../src/server/actions/util");
    const yaz = () => db().insert(s.categories).values({ name: "Yeni", sortOrder: 9 });
    assert.deepEqual(await sessiz(() => attempt(async () => void (await yaz()))), EYLEMDE);
    // İşlem içinde de; hatanın kodu en dıştaki nesnede (Next yalnız ona bakar)
    for (const is of [yaz, () => db().transaction(async (tx) => void (await tx.insert(s.categories).values({ name: "Yeni", sortOrder: 9 }))), () => db().execute(sql`update users set name = name`)]) {
      await assert.rejects(async () => void (await is()), (e: Error & { digest?: string }) => e.digest === TASINIYOR_KODU);
    }
    // Başka bir hata işaretlenmez
    await assert.rejects(async () => void (await db().execute(sql`select 1 / 0`)), (e: Error & { digest?: string }) => e.digest === undefined);
    const dal = await import("../src/server/auth/dal");
    const [kisi] = await db().select().from(s.users).where(eq(s.users.email, ASIL));
    await dal.startSession(kisi);
    const { tutucuyla } = await import("../src/server/auth/istek-tutucusu");
    assert.equal((await tutucuyla(() => dal.getCurrentUser()))?.email, ASIL);
    kutu.degerler.clear();
    basliklar = new Headers({ "next-action": "test", "x-forwarded-for": "10.2.0.1" });
    const form = new FormData();
    form.set("email", ASIL);
    form.set("password", PAROLA);
    const { loginAction } = await import("../src/server/actions/auth");
    await assert.rejects(sessiz(() => loginAction({}, form)), (e: Error & { digest?: string }) => e.digest === TASINIYOR_KODU);
  });

  test("donukken Paraşüt'ün yenileme belirteci harcanmaz: istek gitmez, site 503 ve Retry-After alır", async () => {
    disari.length = 0;
    const r = await gonder(parasutIstegi());
    assert.deepEqual([r.durum, r.bekle, r.govde], [503, "120", { error: "refresh_failed" }]);
    const { ParasutClient } = await import("../src/server/parasut/client");
    const { readParasutConfig } = await import("../src/server/parasut/config");
    const { tasiniyorMu } = await import("../src/server/db/tasiniyor");
    const istemci = new ParasutClient(await readParasutConfig(DEFAULT_PARASUT_ACCOUNT));
    await assert.rejects(sessiz(() => istemci.get("purchase_bills")), (e) => tasiniyorMu(e));
    assert.deepEqual(disari, []);
  });

  test("donukken sitenin menüsüne yazılmaz: önce veritabanına bakılır", async () => {
    disari.length = 0;
    const { callSite } = await import("../src/server/site-menu/sync");
    const { attempt } = await import("../src/server/actions/util");
    for (const yol of ["/api/panel/menu", "/api/panel/menu/items"]) {
      assert.deepEqual(await sessiz(() => attempt(() => callSite(SITE_ANAHTARI, yol, { method: "POST", body: "{}" }))), EYLEMDE, yol);
    }
    assert.deepEqual(disari, []);
    // Okuma sürer
    await sessiz(() => callSite(SITE_ANAHTARI, "/api/panel/menu"));
    assert.deepEqual(disari, [{ yontem: "GET", adres: `${SITE}/api/panel/menu` }]);
  });

  test("veritabanı açılınca aynı istekler geçer", async () => {
    await ayarla(false);
    const sapan: string[] = [];
    for (const i of istekler) {
      const r = await gonder(i);
      if (r.durum !== 200 && r.durum !== 201) sapan.push(`${i.ad}: ${r.durum} ${JSON.stringify(r.govde)}`);
    }
    assert.deepEqual(sapan, []);
    disari.length = 0;
    const r = await gonder(parasutIstegi());
    assert.deepEqual([r.durum, r.govde?.accessToken, disari.map((d) => d.adres)], [200, "ERISIM-YENI", [`${PARASUT}/oauth/token`]]);
  });
});
