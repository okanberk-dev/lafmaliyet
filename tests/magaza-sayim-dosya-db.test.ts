// Dosyadan açılış sayımı (KP-48c; docs/MAGAZA-STOK.md › Dosyadan açılış sayımı), gerçek Postgres'te, sunucu eylemleriyle
// (oturum çereziyle; dosya FormData'nın "dosya" alanında):
// - yetki: personel reddedilir, müdür ve yönetici geçer, başka şube ve "Tümü" reddedilir; kafe şubesinde mağaza tablolarına
//   ve kataloğa hiç sorgu gitmez (sorgu günlüğüyle); dosya seçilmemiş ve 4 MB'tan büyük dosya; kör sayım (yanıt anahtarları)
// - yalnız açılış sayımı ve yalnız sayım sürerken (önizleme, yükleme, geri alma); liste her durumda
// - önizleme yazmaz; hatalı satır varken "atla" seçilmeden yazılmaz; özet tutmazsa yazılmaz; yükleme olayları cihaz, cihaz
//   adı, kişi, bölüm ve belirleyici kimlikle yazar; belgenin açılışından önceki an kırpılmadan yazılır (telefon hâlâ kırpar);
//   gelecekteki an ve bilinmeyen barkod yazılmaz; aynı dosya ikinci kez 0 yazar; telefonun araya giren okutması (yalnız
//   uyarı) özeti bayatlatmaz, katalogdaki değişiklik bayatlatır; yalnız görünmeyen karakterli barkod hücresi stok koduna düşer
// - geri alma: geri alma olayları tek işlemde, ikinci geri alma etkisiz; geri alınan dosya yeniden yüklenir; t* geri
//   alınmamış en eski olay (dosyanın erken anı da)
// - Bitir'in cihaz listesinde dosya ("File: stock.csv"; geride kalan cihaz uyarısına girmez); işlem geçmişi satırları
// - 3.500 satırlık XLSX ve CSV dosyasının önizleme ve yükleme süresi (p95; hedef yerelde önizleme < 1,5 sn, yükleme < 3 sn)
//
// MAGAZA_SAYIM_DOSYA_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-sayim-dosya-db.test.ts

import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import ExcelJS from "exceljs";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { olayKimligiTohumu, uuidBicimi, type SayimDosyaOnizlemeSonucu, type SayimDosyaOnizlemesi } from "../src/lib/perakende/sayim-dosya";
import { cihazEtiketi, geridekiCihazlar } from "../src/lib/perakende/sayim-onay";
import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { KOR_SAYIM_YASAK_ANAHTARLAR } from "../src/lib/perakende/sayim-ucu";
import { okutmaBarkodu } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MAGAZA_SAYIM_DOSYA_TEST_DATABASE_URL;
const DB_NAME = `lm_magaza_sayim_dosya_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const BASE = `https://${HOST}`;

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
  delete(name: string) {
    this.values.delete(name);
  }
}

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

const sha256 = (v: string | Uint8Array) => createHash("sha256").update(v).digest("hex");
const saniye = (ms: number) => new Date(Math.floor(ms / 1000) * 1000);
/** Nairobi'nin duvar saati (UTC+3, yaz saati yok): "13/12/2026 09:30:00" */
const nairobiGunOnce = (d: Date) => {
  const t = new Date(d.getTime() + 3 * 3_600_000).toISOString();
  return `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)} ${t.slice(11, 19)}`;
};
const nairobiIso = (d: Date) => new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

function anahtarlar(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) anahtarlar(x, out);
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      anahtarlar(x, out);
    }
  return out;
}

function csv(satirlar: (string | number | null)[][]): Uint8Array {
  const govde = ["Barcode,SKU,Quantity,Counted at,Section", ...satirlar.map((r) => r.map((h) => (h === null ? "" : `"${String(h).replace(/"/g, '""')}"`)).join(","))].join("\r\n");
  return new TextEncoder().encode(govde + "\r\n");
}

function form(bayt: Uint8Array, ad: string, ek: Record<string, string> = {}): FormData {
  const f = new FormData();
  f.set("dosya", new File([new Uint8Array(bayt)], ad));
  for (const [k, v] of Object.entries(ek)) f.set(k, v);
  return f;
}

function p95(sureler: number[]): { ortanca: number; p95: number; en: number } {
  const x = [...sureler].sort((a, b) => a - b);
  return { ortanca: Math.round(x[Math.floor(x.length / 2)]), p95: Math.round(x[Math.min(x.length - 1, Math.ceil(x.length * 0.95) - 1)]), en: Math.round(x[x.length - 1]) };
}

describe("dosyadan açılış sayımı, veritabanında", { skip: !SERVER_URL && "MAGAZA_SAYIM_DOSYA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let veri: typeof import("../src/server/perakende/sayim-dosya");
  let eylem: typeof import("../src/server/actions/magaza-sayim-dosya");
  const jar = new Jar();
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "mombasaMuduru" | "tuzlaMuduru" | "eldoretMuduru", Kisi>;
  const urun = { bej: 0, gri: 0, kumas: 0, arsiv: 0, kupa: 0, yastik: 0, perde: 0, mombasa: 0 };
  let acilis = 0;
  let acildiAt = new Date();
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  const globalDb = globalThis as unknown as { __lafDb?: DB };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "magaza-sayim-dosya-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test", host: HOST, origin: BASE }) });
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
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      { id: "eldoret", name: "Eldoret", sortOrder: 6, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", ASIL, "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    kisi.tuzlaMuduru = await u("Tuzla Müdür", "tzmudur@ornek.com", "manager", "tuzla");
    kisi.eldoretMuduru = await u("Kiprop", "kiprop@ornek.com", "manager", "eldoret");
    session = await import("../src/server/auth/session");
    const k = await import("../src/server/perakende/katalog");
    const yeni = async (sube: string, girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(kisi.ana, sube, girdi)).urun.id;
    urun.bej = await yeni("nairobi", { ad: "Duvet Cover Beige", barkod: "8680000000013", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.gri = await yeni("nairobi", { ad: "Duvet Cover Grey", barkod: "8680000000020", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.kumas = await yeni("nairobi", { ad: "Curtain Fabric", barkod: "8680000000037", kategoriYolu: "Living > Fabric", satisBirimi: "metre", fiyat: 450_00 });
    urun.arsiv = await yeni("nairobi", { ad: "Old Cushion", barkod: "8680000000044", kategoriYolu: "Living > Cushions", fiyat: 300_00 });
    await k.urunArsivle(kisi.ana, "nairobi", urun.arsiv, true);
    urun.kupa = await yeni("nairobi", { ad: "Mug", sku: "KUPA-1", kategoriYolu: "Kitchen", fiyat: 250_00 });
    urun.yastik = await yeni("nairobi", { ad: "Pillow", barkod: "8680000000068", kategoriYolu: "Bedroom > Pillows", fiyat: 500_00 });
    urun.perde = await yeni("nairobi", { ad: "Curtain 50% Linen", barkod: "8680000000075", kategoriYolu: "Living > Curtains", fiyat: 900_00 });
    urun.mombasa = await yeni("mombasa", { ad: "Mombasa Only", barkod: "8680000000099", fiyat: 100_00 });
    b = await import("../src/server/perakende/stok-belgesi");
    veri = await import("../src/server/perakende/sayim-dosya");
    eylem = await import("../src/server/actions/magaza-sayim-dosya");
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
    // Nairobi'nin açılış sayımı (müdür açar)
    const ac = await b.belgeAc(kisi.mudur, "nairobi", { tur: "sayim", kapsam: "tam", acilis: true }, db);
    acilis = ac.id;
    acildiAt = (await db.select({ a: s.magazaStokBelgeleri.acildiAt }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, acilis)))[0].a;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const oturum = async (k: Kisi | null) => {
    jar.values.clear();
    if (!k) return;
    const sv = (await db.select().from(s.users).where(eq(s.users.id, k.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(k.id), name: k.name, role: k.role, sv }));
  };
  const o = () => s.magazaStokOkutmalari;
  const olaylar = (belgeId: number) => db.select().from(o()).where(eq(o().belgeId, belgeId)).orderBy(asc(o().varisAt), asc(o().id));
  const olaySayisi = async (belgeId: number) => (await db.select({ n: sql<number>`count(*)::int` }).from(o()).where(eq(o().belgeId, belgeId)))[0].n;
  const gecmis = (action: string) => db.select().from(s.activityLog).where(eq(s.activityLog.action, action)).orderBy(asc(s.activityLog.id));
  /** Önizlemenin sonucu (dosya hatası değil) */
  const onizleme = (r: Awaited<ReturnType<typeof eylem.magazaSayimDosyasiOnizle>>, ad: string): SayimDosyaOnizlemesi => {
    assert.ok(r.ok, `${ad}: önizleme reddedildi (${r.ok ? "" : r.metin})`);
    const d = (r as { ok: true; deger: SayimDosyaOnizlemeSonucu }).deger;
    assert.equal(d.tur, "onizleme", `${ad}: dosya hatası ${d.tur === "dosya_hatasi" ? d.hatalar.map((h) => h.kod).join(", ") : ""}`);
    return d as SayimDosyaOnizlemesi;
  };
  const kod = (r: { ok: boolean; kod?: string }) => (r.ok ? "ok" : r.kod);

  // Nairobi'nin ilk dosyası: geçerli, sıfır, bilinmeyen, adetle sayılmayan, gelecek, arşivdeki ürün, stok kodu
  const simdiAn = () => saniye(Date.now());
  let dosya1: Uint8Array;
  let dosya1Ozeti = "";
  let erken = new Date();

  test("yetki: personel reddedilir; müdür ve yönetici önizler; başka şube, 'Tümü' ve kafe şubesi reddedilir (kafede mağaza sorgusu yok)", async () => {
    erken = saniye(acildiAt.getTime() - 3_600_000);
    const simdi = simdiAn();
    dosya1 = csv([
      ["8680000000013", null, 3, erken.toISOString(), "Raf 1"],
      ["8680000000020", null, 2, nairobiGunOnce(new Date(simdi.getTime() - 10 * 60_000)), null],
      ["8680000009999", null, 1, nairobiIso(simdi), null],
      ["8680000000037", null, 1, nairobiIso(simdi), null],
      ["8680000000044", null, 1, nairobiIso(simdi), null],
      ["8680000000013", null, 0, nairobiIso(simdi), null],
      [null, "kupa-1", 4, nairobiIso(simdi), "Raf 2"],
      ["8680000000013", null, 2, nairobiIso(new Date(simdi.getTime() + 3_600_000)), null],
    ]);
    dosya1Ozeti = sha256(dosya1);
    // Personel: sayfa kapısı (stok.onay) yönlendirir; veri katmanı da reddeder
    await oturum(kisi.personel);
    await assert.rejects(eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya1, "stock.csv")), /NEXT_REDIRECT/, "personel önizleyemez");
    await assert.rejects(eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya1, "stock.csv", { ozet: "0".repeat(64), atla: "1" })), /NEXT_REDIRECT/, "personel yükleyemez");
    await assert.rejects(eylem.magazaSayimDosyalari("nairobi", acilis), /NEXT_REDIRECT/, "personel listeyi göremez");
    await assert.rejects(eylem.magazaSayimDosyasiniGeriAl("nairobi", acilis, `dosya:${dosya1Ozeti.slice(0, 16)}`), /NEXT_REDIRECT/, "personel geri alamaz");
    await assert.rejects(veri.sayimDosyasiOnizle(kisi.personel, "nairobi", acilis, { ad: "stock.csv", bayt: dosya1 }, db), new RegExp(b.STOK_ONAY_YOK), "veri katmanı personeli reddeder");
    // Müdür ve yönetici
    for (const k of [kisi.mudur, kisi.ana]) {
      await oturum(k);
      const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya1, "stock.csv")), k.name);
      assert.equal(d.dosyaAdi, "stock.csv", `${k.name}: dosya adı`);
      assert.match(d.ozet, /^[0-9a-f]{64}$/, `${k.name}: özet`);
      const kor = anahtarlar(d);
      for (const yasak of KOR_SAYIM_YASAK_ANAHTARLAR) assert.equal(kor.has(yasak), false, `${k.name}: önizlemede ${yasak}`);
      for (const yasak of ["id", "urunId", "barkod"]) assert.equal(kor.has(yasak), false, `${k.name}: yazımın alanı ${yasak} istemciye gitmez`);
    }
    // Başka şubenin müdürü, şubeler karışık, "Tümü"
    await oturum(kisi.mombasaMuduru);
    const baska = await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya1, "stock.csv"));
    assert.equal(kod(baska), "yetki_yok", "başka şubenin müdürü");
    assert.equal(kod(await eylem.magazaSayimDosyasiOnizle("mombasa", acilis, form(dosya1, "stock.csv"))), "belge_yok", "başka şubenin belgesi kendi şubesinden");
    assert.equal(kod(await eylem.magazaSayimDosyalari("mombasa", acilis)), "belge_yok", "başka şubenin dosyaları");
    await oturum(kisi.ana);
    assert.equal(kod(await eylem.magazaSayimDosyasiOnizle(ALL_BRANCHES, acilis, form(dosya1, "stock.csv"))), "belge_yok", "Tümü");
    assert.equal(kod(await eylem.magazaSayimDosyasiOnizle("mombasa", acilis, form(dosya1, "stock.csv"))), "belge_yok", "yönetici, yanlış şube");
    // Dosya seçilmedi, boş dosya, 4 MB'tan büyük dosya (veri katmanına inmez)
    assert.equal(kod(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, new FormData())), "dosya_secin", "dosya yok");
    assert.equal(kod(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(new Uint8Array(), "stock.csv"))), "dosya_secin", "boş dosya");
    const buyuk = await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(new Uint8Array(4 * 1024 * 1024 + 1), "stock.csv"));
    assert.ok(buyuk.ok && buyuk.deger.tur === "dosya_hatasi" && buyuk.deger.hatalar[0].kod === "dosya_cok_buyuk", "4 MB'tan büyük dosya");
    const bozukTur = await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya1, "stock.pdf"));
    assert.ok(bozukTur.ok && bozukTur.deger.tur === "dosya_hatasi" && bozukTur.deger.hatalar[0].kod === "tur_desteklenmiyor", "desteklenmeyen tür");
    // Kafe şubesi: kapı şubeler tablosunda durur, mağaza tablolarına ve kataloğa sorgu yok
    const asil = globalDb.__lafDb;
    globalDb.__lafDb = gunlukluDb;
    gunluk.length = 0;
    try {
      for (const [k, sube] of [
        [kisi.ana, "tuzla"],
        [kisi.ana, "marina"],
        [kisi.tuzlaMuduru, "tuzla"],
      ] as const) {
        await oturum(k);
        const sonuclar = [
          await eylem.magazaSayimDosyasiOnizle(sube, acilis, form(dosya1, "stock.csv")),
          await eylem.magazaSayimDosyasiYukle(sube, acilis, form(dosya1, "stock.csv", { ozet: "0".repeat(64), atla: "1" })),
          await eylem.magazaSayimDosyalari(sube, acilis),
          await eylem.magazaSayimDosyasiniGeriAl(sube, acilis, `dosya:${dosya1Ozeti.slice(0, 16)}`),
        ];
        for (const r of sonuclar) assert.deepEqual([r.ok, r.ok ? null : r.metin], [false, b.STOK_PERAKENDE_DEGIL], `${k.name} ${sube}`);
      }
    } finally {
      globalDb.__lafDb = asil;
    }
    assert.ok(
      gunluk.some((q) => /"branches"/.test(q)),
      "günlükte şube sorgusu yok: günlüklü bağlantı kullanılmadı",
    );
    assert.deepEqual(
      gunluk.filter((q) => /magaza_stok_|perakende_/.test(q)),
      [],
      "kafe şubesinde mağaza sorgusu",
    );
    assert.equal(await olaySayisi(acilis), 0, "hiçbir şey yazılmadı");
  });

  test("önizleme yazmaz; 'atla' seçilmeden ve özet tutmazsa yazılmaz; yükleme olayları dosyanın anıyla (kırpmadan) yazar", async () => {
    await oturum(kisi.mudur);
    const gecmisOnce = (await db.select({ n: sql<number>`count(*)::int` }).from(s.activityLog))[0].n;
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya1, "stock.csv")), "önizleme");
    assert.deepEqual(
      { satir: d.sayilar.satir, hata: d.sayilar.hata, uyari: d.sayilar.uyari, gecerli: d.sayilar.gecerli, yazilacak: d.sayilar.yazilacak, sifir: d.sayilar.sifir, atlanan: d.sayilar.atlanan, onceden: d.sayilar.onceden },
      { satir: 8, hata: 3, uyari: 1, gecerli: 4, yazilacak: 4, sifir: 1, atlanan: 4, onceden: 0 },
      "sayılar",
    );
    assert.deepEqual(
      d.satirlar.map((x) => [x.satir, x.durum, x.sorunlar.map((p) => p.kod).join(",")]),
      [
        [4, "hata", "bilinmeyen_barkod"],
        [5, "hata", "adetle_sayilmiyor"],
        [9, "hata", "zaman_gelecek"],
        [7, "uyari", "adet_sifir"],
        [2, "gecerli", ""],
        [3, "gecerli", ""],
        [6, "gecerli", ""],
        [8, "gecerli", ""],
      ],
      "önce hatalı, sonra uyarılı, sonra geçerli; nedenleriyle",
    );
    assert.equal(d.satirlar.find((x) => x.satir === 2)?.an, erken.toISOString(), "açılıştan önceki an önizlemede olduğu gibi");
    assert.equal(d.satirlar.find((x) => x.satir === 8)?.ad, "Mug", "stok koduyla eşlenen ürünün adı");
    assert.equal(d.satirlar.find((x) => x.satir === 6)?.ad, "Old Cushion", "arşivdeki ürün eşlenir");
    assert.equal(await olaySayisi(acilis), 0, "önizleme olay yazmaz");
    assert.equal((await db.select({ n: sql<number>`count(*)::int` }).from(s.activityLog))[0].n, gecmisOnce, "önizleme işlem geçmişine yazmaz");
    assert.equal((await db.select().from(s.magazaStokCihazlari).where(eq(s.magazaStokCihazlari.belgeId, acilis))).length, 0, "önizleme cihaz teması yazmaz");
    // Hatalı satır varken atla seçilmeden yazılmaz; özet tutmazsa yazılmaz; başka dosya önizlemenin özetiyle yazılmaz
    assert.equal(kod(await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya1, "stock.csv", { ozet: d.ozet }))), "atla", "atla yok");
    assert.equal(kod(await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya1, "stock.csv", { ozet: "f".repeat(64), atla: "1" }))), "degisti", "özet tutmuyor");
    assert.equal(kod(await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya1, "stock.csv", { ozet: "bozuk", atla: "1" }))), "degisti", "özet biçimsiz");
    const baskaDosya = csv([["8680000000013", null, 3, erken.toISOString(), "Raf 1"]]);
    assert.equal(kod(await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(baskaDosya, "stock.csv", { ozet: d.ozet, atla: "1" }))), "degisti", "başka dosya");
    assert.equal(await olaySayisi(acilis), 0, "reddedilen yükleme olay yazmaz");
    // Yükleme
    const r = await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya1, "stock.csv", { ozet: d.ozet, atla: "1" }));
    assert.ok(r.ok, `yüklendi (${r.ok ? "" : r.metin})`);
    if (!r.ok) return;
    const cihaz = `dosya:${dosya1Ozeti.slice(0, 16)}`;
    assert.deepEqual(r.deger, { dosyaAdi: "stock.csv", cihaz, yazilan: 4, onceden: 0, atlanan: 4 }, "sonuç");
    const yazilan = await olaylar(acilis);
    assert.deepEqual(
      yazilan.map((x) => [x.id, x.urunId, x.barkod, x.adet, x.bolum, x.cihaz, x.cihazAdi, x.kisiId, x.kisiAdi, x.gec, x.geriAlinan]).sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
      [
        [uuidBicimi(sha256(olayKimligiTohumu(acilis, dosya1Ozeti, 2))), urun.bej, "8680000000013", 3, "Raf 1", cihaz, "stock.csv", kisi.mudur.id, "Wanjiru", false, null],
        [uuidBicimi(sha256(olayKimligiTohumu(acilis, dosya1Ozeti, 3))), urun.gri, "8680000000020", 2, null, cihaz, "stock.csv", kisi.mudur.id, "Wanjiru", false, null],
        [uuidBicimi(sha256(olayKimligiTohumu(acilis, dosya1Ozeti, 6))), urun.arsiv, "8680000000044", 1, null, cihaz, "stock.csv", kisi.mudur.id, "Wanjiru", false, null],
        [uuidBicimi(sha256(olayKimligiTohumu(acilis, dosya1Ozeti, 8))), urun.kupa, null, 4, "Raf 2", cihaz, "stock.csv", kisi.mudur.id, "Wanjiru", false, null],
      ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
      "olaylar: belirleyici kimlik, ürün, barkod, adet, bölüm, cihaz, cihaz adı, yükleyen, geç değil",
    );
    const bej = yazilan.find((x) => x.urunId === urun.bej)!;
    assert.equal(bej.zaman.toISOString(), erken.toISOString(), "açılıştan önceki an kırpılmadan yazıldı");
    assert.ok(bej.zaman < acildiAt, "an belgenin açılışından önce");
    assert.equal(bej.istemciZamani.toISOString(), erken.toISOString(), "istemci zamanı dosyadaki an");
    assert.ok(
      yazilan.every((x) => x.zaman <= x.varisAt),
      "an varıştan sonraya düşmez",
    );
    assert.equal(yazilan.filter((x) => x.barkod === "8680000009999").length, 0, "bilinmeyen barkod yazılmadı");
    // Cihaz teması: kuyruk sıfır
    const [temas] = await db.select().from(s.magazaStokCihazlari).where(and(eq(s.magazaStokCihazlari.belgeId, acilis), eq(s.magazaStokCihazlari.cihaz, cihaz)));
    assert.deepEqual([temas?.cihazAdi, temas?.kisiId, temas?.kisiAdi, temas?.kuyrukta], ["stock.csv", kisi.mudur.id, "Wanjiru", 0], "cihaz teması");
    // İşlem geçmişi
    const [satir] = await gecmis("Açılış sayımı dosyadan yüklendi");
    assert.ok(satir, "işlem geçmişinde yükleme satırı yok");
    assert.match(satir.detail ?? "", /: stock\.csv; 4 satır yazıldı, 4 satır atlandı, 0 satır önceden yüklenmişti$/, "yükleme satırının ayrıntısı");
    assert.deepEqual([satir.userId, satir.userName, satir.branchId], [kisi.mudur.id, "Wanjiru", "nairobi"], "yükleyen ve şube");
  });

  test("aynı dosya ikinci kez: önizleme 'önceden yüklendi' der, yükleme 0 yazar", async () => {
    await oturum(kisi.mudur);
    const once = await olaySayisi(acilis);
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya1, "stock.csv")), "ikinci önizleme");
    assert.deepEqual([d.sayilar.yazilacak, d.sayilar.onceden], [0, 4], "yazılacak yok, dört satır önceden");
    assert.ok(
      d.notlar.some((n) => n.kod === "dosya_onceden" && n.param?.sayi === 4),
      "dosya önceden yüklendi notu",
    );
    // Ad değişse de aynı baytlar aynı dosya
    const r = await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya1, "stock (1).csv", { ozet: d.ozet, atla: "1" }));
    assert.ok(r.ok, `ikinci yükleme (${r.ok ? "" : r.metin})`);
    if (r.ok) assert.deepEqual([r.deger.yazilan, r.deger.onceden], [0, 4], "ikinci kez 0 yazıldı");
    assert.equal(await olaySayisi(acilis), once, "olay sayısı aynı");
    const satirlar = await gecmis("Açılış sayımı dosyadan yüklendi");
    assert.match(satirlar[satirlar.length - 1].detail ?? "", /0 satır yazıldı, 4 satır atlandı, 4 satır önceden yüklenmişti$/, "ikinci yüklemenin satırı");
  });

  test("yalnız görünmeyen karakterli barkod hücresi boştur: ürün stok koduyla eşlenir (sunucu stok kodunu da sorgular), yoksa nedeniyle hata", async () => {
    await oturum(kisi.mudur);
    const an = nairobiIso(new Date(Date.now() - 5 * 60_000));
    const dosya = csv([
      ["​", "KUPA-1", 2, an, null],
      ["­", "kupa-1", 1, an, null],
      ["​", null, 1, an, null],
    ]);
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya, "zwsp.csv")), "görünmeyen barkod");
    const satir = (n: number) => d.satirlar.find((x) => x.satir === n)!;
    for (const n of [2, 3]) {
      // Kupa ilk dosyadan sayıldı: "zaten sayıldı" uyarısı alır, yine yazılır
      const x = satir(n);
      assert.deepEqual([x.kodTuru, x.ad, x.durum, x.yazilir], ["sku", "Mug", "uyari", true], `satır ${n}: stok koduyla eşlendi ve yazılır`);
    }
    assert.deepEqual(
      satir(4).sorunlar.map((p) => p.kod),
      ["kod_yok"],
      "stok kodu da yoksa nedeniyle hata",
    );
    assert.ok(
      d.satirlar.every((x) => x.yazilir || x.onceden || x.durum === "hata" || x.adet === 0),
      "geçerli ama yazılmaz satır yok",
    );
  });

  test("stok kodu ekrandaki yazımıyla da eşlenir: sondaki nokta sayılmaz; tam eşitlik önce, iki ürün tutarsa hiçbiri", async () => {
    await oturum(kisi.mudur);
    const { urunOlustur } = await import("../src/server/perakende/katalog");
    for (const [ad, sku] of [["Tek noktalı", "NKT-1."], ["İki yazım noktalı", "NKT-2."], ["İki yazım noktasız", "NKT-2"], ["Belirsiz bir", "NKT-3."], ["Belirsiz iki", "NKT-3.."]]) {
      await urunOlustur(kisi.ana, "nairobi", { ad, sku, kategoriYolu: "Kitchen", fiyat: 250_00 }, db);
    }
    const an = nairobiIso(new Date(Date.now() - 5 * 60_000));
    const dosya = csv(["NKT-1", "nkt-1.", "NKT-2", "NKT-2.", "NKT-3", "NKT-3.."].map((sku) => [null, sku, 1, an, null]));
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya, "nokta.csv")), "noktalı stok kodu");
    assert.deepEqual(
      [2, 3, 4, 5, 6, 7].map((n) => d.satirlar.find((x) => x.satir === n)?.ad ?? null),
      ["Tek noktalı", "Tek noktalı", "İki yazım noktasız", "İki yazım noktalı", null, "Belirsiz iki"],
    );
    assert.deepEqual(d.satirlar.find((x) => x.satir === 6)!.sorunlar.map((x) => x.kod), ["bilinmeyen_sku"]);
  });

  test("telefon yolu açılıştan önceki anı hâlâ kırpar; gelecekteki an reddedilir", async () => {
    await oturum(kisi.personel);
    const id = randomUUID();
    const r = await b.okutmalariYaz(kisi.personel, acilis, { cihaz: "tel-otieno-0000000000a1", cihazAdi: null, gonderim: new Date().toISOString(), olaylar: [{ id, barkod: "8680000000013", adet: 1, zaman: erken.toISOString() }] }, db);
    assert.equal(r.yazilan, 1, "telefonun okutması yazıldı");
    const [x] = await db.select().from(o()).where(eq(o().id, id));
    assert.equal(x.zaman.toISOString(), acildiAt.toISOString(), "telefonun açılıştan önceki anı açılışa kırpıldı");
    // Gelecekteki an: tek satırlık dosya yazılmaz
    await oturum(kisi.mudur);
    const gelecek = csv([["8680000000068", null, 1, new Date(Date.now() + 3_600_000).toISOString(), null]]);
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(gelecek, "future.csv")), "gelecek");
    assert.deepEqual([d.sayilar.hata, d.satirlar[0].sorunlar[0]?.kod], [1, "zaman_gelecek"], "gelecek hata");
    assert.equal(kod(await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(gelecek, "future.csv", { ozet: d.ozet, atla: "1" }))), "yazilacak_yok", "yazılacak satır yok");
    assert.equal((await db.select().from(o()).where(eq(o().urunId, urun.yastik))).length, 0, "gelecekteki an yazılmadı");
  });

  test("özet: telefonun araya giren okutması (yalnız uyarı) bayatlatmaz; katalogdaki değişiklik bayatlatır ve hiçbir şey yazılmaz", async () => {
    await oturum(kisi.mudur);
    const an = nairobiIso(new Date(Date.now() - 5 * 60_000));
    const dosya2 = csv([
      ["8680000000075", null, 2, an, "Raf 3"],
      ["8680000000051", null, 1, an, "Raf 3"],
    ]);
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya2, "perde.csv")), "perde");
    assert.equal(d.sayilar.hata, 1, "bilinmeyen barkod");
    // Katalog değişti: bilinmeyen barkod artık ürün
    const k = await import("../src/server/perakende/katalog");
    await k.urunOlustur(kisi.ana, "nairobi", { ad: "New Throw", barkod: "8680000000051", kategoriYolu: "Living > Throws", fiyat: 700_00 });
    const once = await olaySayisi(acilis);
    assert.equal(kod(await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya2, "perde.csv", { ozet: d.ozet, atla: "1" }))), "degisti", "katalog değişti");
    assert.equal(await olaySayisi(acilis), once, "bayat özetle hiçbir şey yazılmadı");
    // Yeniden önizle; sonra telefon aynı ürünü okutur (dosyanın satırı "zaten sayıldı" uyarısı alır, yazılan değişmez)
    const d2 = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya2, "perde.csv")), "perde yeniden");
    assert.deepEqual([d2.sayilar.hata, d2.sayilar.yazilacak], [0, 2], "iki satır yazılacak");
    await b.okutmalariYaz(kisi.personel, acilis, { cihaz: "tel-otieno-0000000000a1", cihazAdi: null, gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), barkod: "8680000000075", adet: 1, zaman: new Date().toISOString() }] }, db);
    const d3 = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya2, "perde.csv")), "perde telefondan sonra");
    assert.deepEqual(d3.satirlar.find((x) => x.satir === 2)?.sorunlar, [{ kod: "zaten_sayilmis", seviye: "uyari", param: { sayilan: 1 } }], "zaten sayıldı uyarısı");
    assert.equal(d3.ozet, d2.ozet, "uyarı özeti değiştirmez");
    const r = await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya2, "perde.csv", { ozet: d2.ozet }));
    assert.ok(r.ok, `telefondan sonra eski özetle yüklendi (${r.ok ? "" : r.metin})`);
    if (r.ok) assert.equal(r.deger.yazilan, 2, "iki satır");
    const perde = await db.select({ t: sql<number>`sum(${o().adet})::int` }).from(o()).where(and(eq(o().belgeId, acilis), eq(o().urunId, urun.perde)));
    assert.equal(perde[0].t, 3, "dosya telefonun üstüne ekledi");
  });

  test("geri alma: dosyanın olayları tek işlemde geri alınır, ikinci geri alma etkisiz; geri alınan dosya yeniden yüklenir", async () => {
    await oturum(kisi.mudur);
    const cihaz = `dosya:${dosya1Ozeti.slice(0, 16)}`;
    // Geçersiz ve yüklenmemiş anahtar
    assert.equal(kod(await eylem.magazaSayimDosyasiniGeriAl("nairobi", acilis, "tel-otieno-0000000000a1")), "dosya_yok", "telefonun cihazı dosya değil");
    assert.equal(kod(await eylem.magazaSayimDosyasiniGeriAl("nairobi", acilis, `dosya:${"0".repeat(16)}`)), "dosya_yok", "yüklenmemiş dosya");
    const liste0 = await eylem.magazaSayimDosyalari("nairobi", acilis);
    assert.ok(liste0.ok, "liste");
    if (!liste0.ok) return;
    assert.deepEqual(
      liste0.deger.map((x) => [x.dosyaAdi, x.satir, x.geriAlinan, x.durum, x.yukleyen]),
      [
        ["stock.csv", 4, 0, "yuklendi", "Wanjiru"],
        ["perde.csv", 2, 0, "yuklendi", "Wanjiru"],
      ],
      "yüklenmiş iki dosya, eski önce",
    );
    const r = await eylem.magazaSayimDosyasiniGeriAl("nairobi", acilis, cihaz);
    assert.ok(r.ok, `geri alındı (${r.ok ? "" : r.metin})`);
    if (r.ok) assert.deepEqual(r.deger, { dosyaAdi: "stock.csv", geriAlinan: 4 }, "dört satır geri alındı");
    const geri = await db
      .select()
      .from(o())
      .where(and(eq(o().belgeId, acilis), eq(o().cihaz, cihaz), sql`${o().geriAlinan} is not null`));
    assert.equal(geri.length, 4, "dört geri alma olayı");
    const asillar = new Map((await db.select().from(o()).where(and(eq(o().cihaz, cihaz), isNull(o().geriAlinan)))).map((x) => [x.id, x]));
    for (const g of geri) {
      const a = asillar.get(g.geriAlinan!);
      assert.ok(a, `geri alma olayının asılı yok: ${g.geriAlinan}`);
      assert.deepEqual([g.id, g.adet, g.urunId, g.kisiId], [uuidBicimi(sha256(`geri:${a!.id}`)), -a!.adet, a!.urunId, kisi.mudur.id], "geri alma: belirleyici kimlik, eksi adet, aynı ürün, geri alan");
    }
    const [gs] = await gecmis("Dosyadan yüklenen açılış sayımı geri alındı");
    assert.ok(gs, "işlem geçmişinde geri alma satırı yok");
    assert.match(gs.detail ?? "", /: stock\.csv; 4 satır geri alındı$/, "geri alma satırının ayrıntısı");
    // İkinci geri alma etkisiz: olay ve işlem geçmişi yazılmaz
    const once = await olaySayisi(acilis);
    const r2 = await eylem.magazaSayimDosyasiniGeriAl("nairobi", acilis, cihaz);
    assert.ok(r2.ok && r2.deger.geriAlinan === 0, "ikinci geri alma 0");
    assert.equal(await olaySayisi(acilis), once, "ikinci geri alma olay yazmadı");
    assert.equal((await gecmis("Dosyadan yüklenen açılış sayımı geri alındı")).length, 1, "ikinci geri alma işlem geçmişine yazmadı");
    const liste1 = await eylem.magazaSayimDosyalari("nairobi", acilis);
    assert.ok(liste1.ok, "liste");
    const gl = liste1.ok ? liste1.deger.find((x) => x.cihaz === cihaz) : undefined;
    assert.deepEqual([gl?.satir, gl?.geriAlinan, gl?.durum], [0, 4, "geri_alindi"], "geri alınan dosya listede");
    // Geri alınan dosya yeniden yüklenir (yeni kuşak kimlikle), sonra yeniden geri alınır
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya1, "stock.csv")), "yeniden");
    assert.deepEqual([d.sayilar.yazilacak, d.sayilar.onceden], [4, 0], "geri alınmış satırlar yeniden yazılacak");
    const y = await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya1, "stock.csv", { ozet: d.ozet, atla: "1" }));
    assert.ok(y.ok && y.deger.yazilan === 4, "yeniden yüklendi");
    assert.equal((await db.select().from(o()).where(eq(o().id, uuidBicimi(sha256(olayKimligiTohumu(acilis, dosya1Ozeti, 2, 1)))))).length, 1, "kuşak 1 kimliği");
    const g2 = await eylem.magazaSayimDosyasiniGeriAl("nairobi", acilis, cihaz);
    assert.ok(g2.ok && g2.deger.geriAlinan === 4, "yeniden geri alındı");
  });

  test("Bitir: dosya cihaz listesinde 'File: stock.csv', geride kalan cihaz uyarısına girmez; t* geri alınmamış en eski olay", async () => {
    await oturum(kisi.mudur);
    // Geri alınmayan erken dosya: yastık açılıştan iki saat önce sayıldı
    const dahaErken = saniye(acildiAt.getTime() - 2 * 3_600_000);
    const dosya3 = csv([["8680000000068", null, 5, dahaErken.toISOString(), null]]);
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya3, "pillows.csv")), "yastık");
    const y = await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya3, "pillows.csv", { ozet: d.ozet }));
    assert.ok(y.ok && y.deger.yazilan === 1, "yastık yüklendi");
    const c = await b.sayimCihazlari(kisi.mudur, acilis, "nairobi", db);
    const dosyaCihazi = c.cihazlar.find((x) => x.cihaz === `dosya:${dosya1Ozeti.slice(0, 16)}`);
    assert.ok(dosyaCihazi, "dosya Bitir'in cihaz listesinde yok");
    assert.deepEqual([dosyaCihazi!.cihazAdi, dosyaCihazi!.kisi, dosyaCihazi!.kuyrukta], ["stock.csv", "Wanjiru", 0], "dosyanın adı, yükleyen, kuyruk sıfır");
    assert.equal(cihazEtiketi(dosyaCihazi!, "Till", "Phone", onayMetinleri("en").dosya), "File: stock.csv", "listede dosya adıyla");
    const geride = geridekiCihazlar(c.cihazlar, { cihaz: null, kisiId: kisi.mudur.id, simdi: c.simdi });
    assert.deepEqual(
      geride.filter((x) => x.cihaz.startsWith("dosya:")),
      [],
      "dosya şimdi yüklendi ama geride kalan cihaz değil",
    );
    assert.ok(
      geride.some((x) => x.cihaz === "tel-otieno-0000000000a1"),
      "telefon hâlâ uyarılır (son birkaç dakikada okuttu)",
    );
    // Bitir: satırlar olaylardan kurulur
    const bit = await b.sayimiBitir(kisi.mudur, acilis, db);
    assert.ok(bit.id === acilis, "bitirildi");
    const satirlar = new Map((await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, acilis))).map((x) => [x.urunId, x]));
    assert.equal(satirlar.get(urun.bej)?.ilkOkutma?.toISOString(), acildiAt.toISOString(), "bej: dosyanın erken olayı geri alındı, t* telefonun (kırpılmış) anı");
    assert.equal(satirlar.get(urun.bej)?.sayilan, 1, "bej: yalnız telefonun okutması");
    assert.equal(satirlar.has(urun.gri), false, "gri: yalnız geri alınan dosyada, satır yok");
    assert.equal(satirlar.get(urun.yastik)?.ilkOkutma?.toISOString(), dahaErken.toISOString(), "yastık: t* dosyanın açılıştan önceki anı");
    assert.equal(satirlar.get(urun.yastik)?.sayilan, 5, "yastık: dosyanın adedi");
    // Sayım bitti: önizleme, yükleme ve geri alma kapalı; liste okunur
    assert.equal(kod(await eylem.magazaSayimDosyasiOnizle("nairobi", acilis, form(dosya3, "pillows.csv"))), "kapali", "bitmiş sayımda önizleme");
    assert.equal(kod(await eylem.magazaSayimDosyasiYukle("nairobi", acilis, form(dosya3, "pillows.csv", { ozet: d.ozet }))), "kapali", "bitmiş sayımda yükleme");
    assert.equal(kod(await eylem.magazaSayimDosyasiniGeriAl("nairobi", acilis, `dosya:${sha256(dosya3).slice(0, 16)}`)), "kapali", "bitmiş sayımda geri alma");
    const liste = await eylem.magazaSayimDosyalari("nairobi", acilis);
    assert.ok(liste.ok && liste.deger.length === 3, "bitmiş sayımın dosya listesi okunur");
  });

  test("yalnız açılış sayımı: olağan sayımda önizleme, yükleme, liste ve geri alma reddedilir", async () => {
    await oturum(kisi.mombasaMuduru);
    const olagan = await b.belgeAc(kisi.mombasaMuduru, "mombasa", { tur: "sayim", kapsam: "tam" }, db);
    const dosya = csv([["8680000000099", null, 2, nairobiIso(new Date(Date.now() - 60_000)), null]]);
    assert.equal(kod(await eylem.magazaSayimDosyasiOnizle("mombasa", olagan.id, form(dosya, "m.csv"))), "acilis_degil", "önizleme");
    assert.equal(kod(await eylem.magazaSayimDosyasiYukle("mombasa", olagan.id, form(dosya, "m.csv", { ozet: "0".repeat(64) }))), "acilis_degil", "yükleme");
    assert.equal(kod(await eylem.magazaSayimDosyalari("mombasa", olagan.id)), "acilis_degil", "liste");
    assert.equal(kod(await eylem.magazaSayimDosyasiniGeriAl("mombasa", olagan.id, `dosya:${"0".repeat(16)}`)), "acilis_degil", "geri alma");
    await b.belgeyiIptalEt(kisi.mombasaMuduru, olagan.id, "Açılış sayımı açılacak", db);
    // Açılış sayımında geçer
    const ac = await b.belgeAc(kisi.mombasaMuduru, "mombasa", { tur: "sayim", kapsam: "tam", acilis: true }, db);
    const d = onizleme(await eylem.magazaSayimDosyasiOnizle("mombasa", ac.id, form(dosya, "m.csv")), "mombasa");
    const y = await eylem.magazaSayimDosyasiYukle("mombasa", ac.id, form(dosya, "m.csv", { ozet: d.ozet }));
    assert.ok(y.ok && y.deger.yazilan === 1, "mombasa yüklendi");
  });

  test("ölçüm: 3.500 satırlık dosyanın önizlemesi ve yüklemesi (XLSX ve CSV)", async (t) => {
    // Eldoret: 3.500 ürün
    const kodlar = Array.from({ length: 3500 }, (_, i) => `869${String(i + 1).padStart(10, "0")}`);
    const satirlar = kodlar.map((barkod, i) => ({ branchId: "eldoret", ad: `Product ${i + 1}`, barkod: okutmaBarkodu(barkod)!, sku: `EL-${i + 1}`, kategoriYolu: `Cat ${i % 20} > Sub ${i % 7}`, fiyat: 100_00 }));
    assert.deepEqual(satirlar.slice(0, 2).map((x) => x.barkod), kodlar.slice(0, 2), "barkod normalleşmiş haliyle");
    for (let i = 0; i < satirlar.length; i += 500) await db.insert(s.perakendeUrunler).values(satirlar.slice(i, i + 500));
    await db.execute(sql`analyze perakende_urunler`);
    const an = new Date(Date.now() - 30 * 60_000);
    const yerel = nairobiIso(an);
    // XLSX: barkod metin, adet sayı, sayım zamanı tarih hücresi (duvar saati), bölüm
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Count");
    ws.addRow(["Barcode", "Quantity", "Counted at", "Section"]);
    const duvar = new Date(an.getTime() + 3 * 3_600_000);
    kodlar.forEach((k, i) => {
      const r = ws.addRow([k, (i % 9) + 1, new Date(Date.UTC(duvar.getUTCFullYear(), duvar.getUTCMonth(), duvar.getUTCDate(), duvar.getUTCHours(), duvar.getUTCMinutes())), `Raf ${i % 30}`]);
      r.getCell(3).numFmt = "dd/mm/yyyy hh:mm";
    });
    const xlsx = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const csvBayt = csv(kodlar.map((k, i) => [k, null, (i % 9) + 1, yerel, `Raf ${i % 30}`]));
    await oturum(kisi.eldoretMuduru);
    const sureler = { xOnizleme: [] as number[], cOnizleme: [] as number[], xYukleme: [] as number[], cYukleme: [] as number[] };
    const olc = async <T>(liste: number[] | null, f: () => Promise<T>): Promise<T> => {
      const t0 = performance.now();
      const r = await f();
      liste?.push(performance.now() - t0);
      return r;
    };
    // Önizleme: aynı açık sayımda (ısınma 2, ölçüm 10)
    const ilk = await b.belgeAc(kisi.eldoretMuduru, "eldoret", { tur: "sayim", kapsam: "tam", acilis: true }, db);
    for (const [bayt, ad, liste] of [
      [xlsx, "stock.xlsx", sureler.xOnizleme],
      [csvBayt, "stock.csv", sureler.cOnizleme],
    ] as const) {
      for (let i = 0; i < 12; i++) {
        const d = onizleme(await olc(i < 2 ? null : liste, () => eylem.magazaSayimDosyasiOnizle("eldoret", ilk.id, form(bayt, ad))), ad);
        if (i === 0) assert.deepEqual([d.sayilar.satir, d.sayilar.yazilacak, d.sayilar.hata, d.sayilar.urun], [3500, 3500, 0, 3500], `${ad}: 3.500 satır yazılacak`);
      }
    }
    await b.belgeyiIptalEt(kisi.eldoretMuduru, ilk.id, "Ölçüm", db);
    // Yükleme: her ölçüm kendi açılış sayımına (önizleme ölçülmez), sonra iptal
    for (const [bayt, ad, liste] of [
      [xlsx, "stock.xlsx", sureler.xYukleme],
      [csvBayt, "stock.csv", sureler.cYukleme],
    ] as const) {
      for (let i = 0; i < 6; i++) {
        const ac = await b.belgeAc(kisi.eldoretMuduru, "eldoret", { tur: "sayim", kapsam: "tam", acilis: true }, db);
        const d = onizleme(await eylem.magazaSayimDosyasiOnizle("eldoret", ac.id, form(bayt, ad)), ad);
        const r = await olc(i < 1 ? null : liste, () => eylem.magazaSayimDosyasiYukle("eldoret", ac.id, form(bayt, ad, { ozet: d.ozet })));
        assert.ok(r.ok && r.deger.yazilan === 3500, `${ad}: 3.500 olay yazıldı (${r.ok ? r.deger.yazilan : r.metin})`);
        if (i === 0) {
          const [ozet] = await db.select({ n: sql<number>`count(*)::int`, t: sql<number>`sum(${o().adet})::int`, z: sql<Date>`min(${o().zaman})` }).from(o()).where(eq(o().belgeId, ac.id));
          assert.deepEqual([ozet.n, ozet.t], [3500, kodlar.reduce((n, _, j) => n + (j % 9) + 1, 0)], `${ad}: olay sayısı ve toplam adet`);
          assert.equal(new Date(ozet.z).toISOString(), saniye(Math.floor(an.getTime() / 60_000) * 60_000).toISOString(), `${ad}: an dosyadaki duvar saati (Nairobi)`);
        }
        await b.belgeyiIptalEt(kisi.eldoretMuduru, ac.id, "Ölçüm", db);
      }
    }
    const sonuc = {
      "XLSX önizleme (10)": p95(sureler.xOnizleme),
      "CSV önizleme (10)": p95(sureler.cOnizleme),
      "XLSX yükleme (5)": p95(sureler.xYukleme),
      "CSV yükleme (5)": p95(sureler.cYukleme),
    };
    for (const [ne, v] of Object.entries(sonuc)) t.diagnostic(`${ne}: ortanca ${v.ortanca} ms, p95 ${v.p95} ms, en çok ${v.en} ms`);
    // Hedef yerelde önizleme p95 < 1,5 sn, yükleme p95 < 3 sn; CI makinesi yavaş olabilir: iki katı payla denetlenir
    assert.ok(sonuc["XLSX önizleme (10)"].p95 < 3000 && sonuc["CSV önizleme (10)"].p95 < 3000, `önizleme p95 ${sonuc["XLSX önizleme (10)"].p95} / ${sonuc["CSV önizleme (10)"].p95} ms`);
    assert.ok(sonuc["XLSX yükleme (5)"].p95 < 6000 && sonuc["CSV yükleme (5)"].p95 < 6000, `yükleme p95 ${sonuc["XLSX yükleme (5)"].p95} / ${sonuc["CSV yükleme (5)"].p95} ms`);
    // Yükleme satırları işlem geçmişinde
    const kayit = await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, "eldoret"), eq(s.activityLog.action, "Açılış sayımı dosyadan yüklendi"))).orderBy(desc(s.activityLog.id)).limit(1);
    assert.match(kayit[0]?.detail ?? "", /: stock\.csv; 3500 satır yazıldı, 0 satır atlandı, 0 satır önceden yüklenmişti$/, "ölçümün yükleme satırı");
  });
});
