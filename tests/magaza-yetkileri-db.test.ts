// Mağaza yetki tablosu (KP-56; src/lib/perakende/magaza-yetkileri.ts) gerçek Postgres'te, veri katmanının ve kapıların
// kendisiyle. Kişiler: yönetici, Nairobi müdürü, Nairobi personeli, şubesiz personel ve başka mağazanın (Mombasa) müdürü.
// - Eylem satırları: tablonun eylem adı taşıyan her satırı için veri katmanında temsilî çağrılar; ✓ hücre yetki kapısından
//   geçer (başarır ya da yetkiyle ilgisi olmayan bir durum cümlesiyle döner), ✗ hücre beklenen cümleyi verir. Başka mağazanın
//   müdürü Nairobi'nin hiçbir belgesine ve kataloğuna giremez. Alış maliyeti yalnız yöneticide; kör sayımda personelin stoğu gizli.
// - Ekran satırları: sayfa kapısı (magazaKapisi, urunKapisi) oturumla; ✓ hücre Nairobi'yi açar, yeteneği olmayan yönlendirilir,
//   şubesiz kişi `subesiz` boş durumunu alır ve mağaza tablolarına, kataloğa hiç sorgu gitmez. Kafe şubesi bugünkü gibi.
// - Kayıt kuralları: mağaza ve yurt dışı şubesinin hesabı şubesiz kalamaz (createUser, saveUser), kafe personeli bugünkü gibi;
//   şube kurulumu şubesiz hesabı mağazaya bağlar, kafede dokunmaz; şube seçicisi şubesiz personele mağazayı seçtirmez, "Tümü"de
//   de göstermez (kontrol listesi, şube sorusu; kasa, vardiya ve stok sayfalarının şube sorusu) ve mağazaya yazdırmaz (formun
//   şubesi, kimlikle açılan kayıt).
// - Pasif şube: pasif mağazanın personeli oturumsuz, girişi reddedilir, bildirim almaz; pasif kafe şubesinin personeli bugünkü
//   gibi "Tümü"ye düşer.
//
// MAGAZA_YETKI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-yetkileri-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { BOLUM_YETKI_YOK } from "../src/lib/perakende/depo-bolumu";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { DEPO_YETKI_YOK } from "../src/lib/perakende/ic-depo";
import { yalnizAsilYonetici } from "../src/lib/asil-yonetici";
import { BUGUN_YOLU, izinli, MAGAZA_KISILERI, MAGAZA_YETKI_TABLOSU, PERSONEL_SUBESI_KAPALI, SUBESIZ_YENI_HESAP, subesizKalamazMetni, type MagazaKisisi } from "../src/lib/perakende/magaza-yetkileri";
import { can, type Capability } from "../src/lib/roles";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MAGAZA_YETKI_TEST_DATABASE_URL;
const DB_NAME = `lm_kp56_yetki_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const PAROLA = "Guclu-Parola-2026!x";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  getAll() {
    return [...this.values].map(([name, value]) => ({ name, value }));
  }
  has(name: string) {
    return this.values.has(name);
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
  delete(name: string) {
    this.values.delete(name);
  }
}

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim", "etiket"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
interface Kisi {
  id: number;
  name: string;
  role: Rol;
  branchId: string | null;
}
type KisiAdi = "ana" | "nairobiMuduru" | "nairobiPersoneli" | "subesiz" | "mombasaMuduru" | "tuzlaPersoneli" | "kamau" | "baraka" | "neema" | "njeri" | "deniz";

/** Tablonun dört kişisi bu testteki hesaplarla */
const TABLO_KISISI: Record<MagazaKisisi, KisiAdi> = { yonetici: "ana", mudur: "nairobiMuduru", personel: "nairobiPersoneli", subesiz: "subesiz" };

/** Yetki kapısının cümleleri: ✓ hücrede bunlardan biri dönerse kapı geçilmemiş demektir */
const BASKA_KATALOG = "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde";

describe("mağaza yetki tablosu, veritabanında", { skip: !SERVER_URL && "MAGAZA_YETKI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let dal: typeof import("../src/server/auth/dal");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let ub: typeof import("../src/server/perakende/urun-bul");
  let rk: typeof import("../src/server/perakende/raf-kaydi");
  let rn: typeof import("../src/server/perakende/raf-notlari");
  let ia: typeof import("../src/server/perakende/ice-aktarma");
  let sd: typeof import("../src/server/perakende/sayim-dosya");
  let sl: typeof import("../src/server/perakende/sayim-silme");
  let bd: typeof import("../src/server/perakende/barkod-duzeltme");
  let d: typeof import("../src/server/perakende/ic-depo");
  let bl: typeof import("../src/server/perakende/depo-bolumu");
  let bs: typeof import("../src/server/perakende/bolum-sayimi");
  let st: typeof import("../src/server/perakende/sayim-topla");
  let yb: typeof import("../src/server/perakende/yer-bolumleri");
  let et: typeof import("../src/server/perakende/etiket");
  let YETKI_CUMLELERI: readonly string[] = [];
  let jar = new Jar();
  let reqHeaders = new Headers({ "next-action": "test", host: HOST });
  const kisi = {} as Record<KisiAdi, Kisi>;
  const urun = { bej: 0, gri: 0, arsivlik: 0, mombasa: 0 };
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  const globalDb = globalThis as unknown as { __lafDb?: DB };
  let barkodSayac = 100;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "magaza-yetki-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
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
      // Pasif mağaza ve pasif kafe şubesi (kural c)
      { id: "nakuru", name: "Nakuru", sortOrder: 6, ...MAGAZA, active: false },
      { id: "kadikoy", name: "Kadıköy", kind: "fiziksel", posSource: "asilpos", sortOrder: 7, active: false, features: [] },
    ]);
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PAROLA);
    const u = async (ad: KisiAdi, name: string, role: Rol, branchId: string | null) => {
      const email = ad === "ana" ? ASIL : `${ad.toLowerCase()}@ornek.com`;
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: hash }).returning({ id: s.users.id }))[0].id;
      kisi[ad] = { id, name, role, branchId };
    };
    await u("ana", "Asıl", "admin", null);
    await u("nairobiMuduru", "Wanjiru", "manager", "nairobi");
    await u("nairobiPersoneli", "Otieno", "staff", "nairobi");
    await u("subesiz", "Şubesiz", "staff", null);
    await u("mombasaMuduru", "Achieng", "manager", "mombasa");
    await u("tuzlaPersoneli", "Ayşe", "staff", "tuzla");
    // Kayıt kuralının hesapları: Nairobi personeli (şubesi boşaltılmaya çalışılır), şube kurulumunda kullanılacak iki şubesiz
    // hesap, pasif mağazanın ve pasif kafenin personeli
    await u("kamau", "Kamau", "staff", "nairobi");
    await u("baraka", "Baraka", "staff", null);
    await u("neema", "Neema", "staff", null);
    await u("njeri", "Njeri", "staff", "nakuru");
    await u("deniz", "Deniz", "staff", "kadikoy");
    session = await import("../src/server/auth/session");
    dal = await import("../src/server/auth/dal");
    b = await import("../src/server/perakende/stok-belgesi");
    k = await import("../src/server/perakende/katalog");
    ub = await import("../src/server/perakende/urun-bul");
    rk = await import("../src/server/perakende/raf-kaydi");
    rn = await import("../src/server/perakende/raf-notlari");
    ia = await import("../src/server/perakende/ice-aktarma");
    sd = await import("../src/server/perakende/sayim-dosya");
    sl = await import("../src/server/perakende/sayim-silme");
    bd = await import("../src/server/perakende/barkod-duzeltme");
    d = await import("../src/server/perakende/ic-depo");
    bl = await import("../src/server/perakende/depo-bolumu");
    yb = await import("../src/server/perakende/yer-bolumleri");
    bs = await import("../src/server/perakende/bolum-sayimi");
    st = await import("../src/server/perakende/sayim-topla");
    et = await import("../src/server/perakende/etiket");
    YETKI_CUMLELERI = [DEPO_YETKI_YOK, b.STOK_YETKI_YOK, b.STOK_ONAY_YOK, b.STOK_SUBESIZ, b.STOK_BASKA_SUBE, b.BELGE_YOK, b.ACILIS_YETKI_YOK, magazaHata.tr.belge.acilis.isaretYetki, k.KATALOG_YETKI_YOK, k.KATALOG_SUBESIZ, k.URUN_BULMA_YETKI_YOK, BASKA_KATALOG];
    const yeni = async (sube: string, girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(kisi.ana, sube, girdi)).urun.id;
    urun.bej = await yeni("nairobi", { ad: "Duvet Cover Beige", barkod: "8680000000013", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00, alisMaliyeti: 900_00 });
    urun.gri = await yeni("nairobi", { ad: "Duvet Cover Grey", barkod: "8680000000020", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.arsivlik = await yeni("nairobi", { ad: "Old Cushion", barkod: "8680000000044", kategoriYolu: "Living > Cushions", fiyat: 300_00 });
    urun.mombasa = await yeni("mombasa", { ad: "Mombasa Only", barkod: "8680000000099", fiyat: 100_00 });
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // ---------------------------------------------------------------- Yardımcılar

  /** Kişinin panel oturumu yeni çerez kabında; `sube` verilirse şube çerezi de (yöneticinin seçimi) */
  const oturum = async (k0: Kisi | null, sube?: string) => {
    jar = new Jar();
    reqHeaders = new Headers({ "next-action": "test", host: HOST });
    if (!k0) return;
    const sv = (await db.select().from(s.users).where(eq(s.users.id, k0.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(k0.id), name: k0.name, role: k0.role, sv }));
    if (sube) jar.set(BRANCH_COOKIE, sube);
  };

  /** ✗ hücre: veri katmanı beklenen cümleyle reddeder */
  const reddeder = async (p: Promise<unknown>, cumle: string, ad: string) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", `${ad}: ${e.message}`);
      assert.equal(e.message, cumle, ad);
      return true;
    });
  };

  /** ✓ hücre: yetki kapısı geçilir (başarır ya da yetkiyle ilgisi olmayan bir durum cümlesiyle döner) */
  const gecer = async (p: Promise<unknown>, ad: string) => {
    try {
      await p;
    } catch (e) {
      assert.equal((e as Error).constructor.name, "UserError", `${ad}: ${(e as Error).message}`);
      assert.equal(YETKI_CUMLELERI.includes((e as Error).message), false, `${ad}: yetki kapısında kaldı: ${(e as Error).message}`);
    }
  };

  const CIHAZ = "tel-0123456789abcdef0056";
  const simdi = () => new Date().toISOString();
  const olay = (barkod = "8680000000013") => ({ id: randomUUID(), barkod, adet: 1, zaman: simdi() });
  const gonderim = (olaylar = [olay()]) => ({ cihaz: CIHAZ, gonderim: simdi(), olaylar });
  const IPTAL = "Yetki tablosu denemesi";
  const TOPLAMA = { secilen: [{ belge: 987_654_321, ad: "1. bölüm" }], ayni: [], fisler: [], secilmeyen: [] };

  /** Nairobi'nin açık sayımı varsa yönetici iptal eder (mağazada aynı anda tek açık sayım) */
  const kapat = async () => {
    // Her yerin açık sayımı ayrıdır (birlikte sayım): Mağaza'nınki de deponunki de kapanır
    for (const x of await b.acikSayimlar(kisi.ana, "nairobi")) await b.belgeyiIptalEt(kisi.ana, x.id, IPTAL);
  };
  /** Yöneticinin açtığı taze sayım (açıksa önceki iptal); `okut`la bir okutma, `bitir`le kasada */
  const tazeSayim = async (o: { acilis?: boolean; okut?: boolean; bitir?: boolean } = {}) => {
    await kapat();
    const { id } = await b.belgeAc(kisi.ana, "nairobi", { tur: "sayim", kapsam: "tam", ...(o.acilis ? { acilis: true } : {}) });
    if (o.okut || o.bitir) await b.okutmalariYaz(kisi.ana, id, gonderim());
    if (o.bitir) await b.sayimiBitir(kisi.ana, id);
    return id;
  };
  /** İptal edilmiş sayım; `silinmis`: asıl yönetici silmiş */
  const bitenSayim = async (silinmis = false) => {
    const id = await tazeSayim();
    await b.belgeyiIptalEt(kisi.ana, id, IPTAL);
    if (silinmis) await sl.sayimiSil(kisi.ana, id);
    return id;
  };
  const MAL_KABUL = { tur: "mal_kabul" as const, kaynakTur: "tedarikci" as const, kaynakNo: "INV-0056", tedarikciAdi: "Acme" };
  const CIKIS = { tur: "cikis" as const, neden: "hasar" as const };
  /** Yöneticinin açtığı fiş (mal kabul ya da çıkış); `okut`la bir okutma, `tamamla`yla onaylı */
  const tazeFis = async (girdi: typeof MAL_KABUL | typeof CIKIS, o: { okut?: boolean; tamamla?: boolean } = {}) => {
    const { id } = await b.belgeAc(kisi.ana, "nairobi", girdi);
    if (o.okut || o.tamamla) await b.okutmalariYaz(kisi.ana, id, gonderim());
    if (o.tamamla) await b.belgeyiTamamla(kisi.ana, id);
    return id;
  };
  /** Yöneticinin mal kabulünde katalogda olmayan kodla bir okutma ve onu "gri"ye geçirecek istek; `duzelt`: düzeltilmiş olarak */
  const yanlisKod = async (duzelt = false) => {
    const id = await tazeFis(MAL_KABUL);
    await b.okutmalariYaz(kisi.ana, id, gonderim([olay("KOLI-YETKI")]));
    const istek = { id: randomUUID(), kod: "KOLI-YETKI", urunId: urun.gri, okutma: 1, adet: 1 };
    if (duzelt) await bd.barkoduDuzelt(kisi.ana, id, istek);
    return { id, istek };
  };
  const yeniBarkod = () => `86811${String(barkodSayac++).padStart(7, "0")}`;
  const rev = async (id: number) => (await db.select({ rev: s.perakendeUrunler.rev }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, id)))[0].rev;
  /**
   * İç depoların çağrıları: Nairobi'de İç depolar açık ve kasa seviye 3'ü bildirmiş olarak (çağrıdan sonra bugünkü hale döner:
   * özellik kapalı, kasa kaydı yok); yöneticinin açtığı "Yetki deposu" bir kez
   */
  let yetkiDeposu = 0;
  let depoSayac = 0;
  const depoyla = async <T,>(fn: () => Promise<T>): Promise<T> => {
    await db.update(s.branches).set({ features: [...STOKLU, "icdepo"] }).where(eq(s.branches.id, "nairobi"));
    await db.execute(sql`insert into integration_state (key, value) values ('pos_kasa_stok:nairobi', ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)
      on conflict (key) do update set value = excluded.value`);
    try {
      if (!yetkiDeposu) yetkiDeposu = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Yetki deposu" })).id;
      return await fn();
    } finally {
      await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, "nairobi"));
      await db.execute(sql`delete from integration_state where key = 'pos_kasa_stok:nairobi'`);
    }
  };
  /** Yöneticinin açtığı boş depo (arşivlenmiş olarak da) */
  const tazeDepo = async (arsiv = false) => {
    const id = (await d.depoKaydet(kisi.ana, "nairobi", { ad: `Yetki deposu ${++depoSayac}` })).id;
    if (arsiv) await d.depoArsivle(kisi.ana, "nairobi", id);
    return id;
  };
  /** "Yetki deposu"nda yöneticinin açtığı boş bölüm (arşivlenmiş olarak da) */
  const tazeBolum = async (arsiv = false) => {
    const { id } = await bl.bolumKaydet(kisi.ana, "nairobi", yetkiDeposu, { ad: `Yetki bölümü ${++depoSayac}` });
    if (arsiv) await bl.bolumArsivle(kisi.ana, "nairobi", yetkiDeposu, id);
    return id;
  };
  /** Yöneticinin "Yetki deposu"na aktardığı, kasanın uyguladığı transfer */
  const uygulanmisTransfer = async () => {
    const { id } = await b.belgeAc(kisi.ana, "nairobi", { tur: "transfer", depo: null, hedefDepo: yetkiDeposu });
    await b.okutmalariYaz(kisi.ana, id, gonderim());
    const { surum } = await b.belgeyiTamamla(kisi.ana, id);
    await b.kasaUygulandiYaz("nairobi", { belge: id, surum, kasa: "KASA-yetki", egitim: false, an: new Date(), uygulanan: [], uygulanmayan: [], depoBakiyeleri: [], anahtar: randomUUID() });
    return id;
  };
  /** Yöneticinin açtığı, kasanın uyguladığı sayım (kapının baktığı yalnız belgenin durumu) */
  const uygulanmisSayim = async () => {
    const id = await tazeSayim({ bitir: true });
    await db.update(s.magazaStokBelgeleri).set({ durum: "uygulandi" }).where(eq(s.magazaStokBelgeleri.id, id));
    return id;
  };
  const nairobiUrunu = async () => (await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "nairobi")).orderBy(s.perakendeUrunler.id).limit(1))[0].id;
  /** Yöneticinin "Yetki deposu"nun yeni bölümünde açtığı taze bölüm sayımı; `incelemede`: bir okutmayla bitmiş, kasanın sonucu gelmiş */
  const tazeBolumSayimi = async (o: { incelemede?: boolean } = {}) => {
    await kapat();
    const bolumId = await tazeBolum();
    const { id } = await b.belgeAc(kisi.ana, "nairobi", { tur: "sayim", kapsam: "bolum", depo: yetkiDeposu, bolumler: [bolumId] });
    if (o.incelemede) {
      const g = gonderim();
      await b.okutmalariYaz(kisi.ana, id, { ...g, olaylar: g.olaylar.map((x) => ({ ...x, bolumId })) });
      await b.sayimiBitir(kisi.ana, id);
      await db.update(s.magazaStokBelgeleri).set({ durum: "incelemede", sonucAt: new Date() }).where(eq(s.magazaStokBelgeleri.id, id));
    }
    const [{ surum }] = await db.select({ surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id));
    return { id, bolumId, surum };
  };
  /** "Yetki deposu"nun yeni bölümündeki 1 adedi Bölümsüz'e taşır */
  const bolumTasiOrnegi = async (x: Kisi) => {
    const kaynakBolumId = await tazeBolum();
    const [u] = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "nairobi")).limit(1);
    await db.insert(s.magazaStokBolumHareketleri).values({ branchId: "nairobi", bolumId: kaynakBolumId, urunId: u.id, miktar: 1, islemId: randomUUID(), an: new Date() });
    const ozet = { branchId: "nairobi", egitim: false, an: new Date(), neden: "belge" as const, bakiyeler: [], depoBakiyeleri: [], kasaKimligi: "KASA-0001", anahtar: randomUUID() };
    const [onceki] = await db.select().from(s.magazaStokOzetleri).where(and(eq(s.magazaStokOzetleri.branchId, "nairobi"), eq(s.magazaStokOzetleri.egitim, false)));
    await db.insert(s.magazaStokOzetleri).values(ozet).onConflictDoUpdate({ target: [s.magazaStokOzetleri.branchId, s.magazaStokOzetleri.egitim], set: { depoBakiyeleri: [] } });
    try {
      return await bl.bolumTasi(x, "nairobi", { islemId: randomUUID(), depoId: yetkiDeposu, kaynakBolumId, hedefBolumId: null, satirlar: [{ urunId: u.id, adet: 1 }] });
    } finally {
      const o = s.magazaStokOzetleri;
      if (onceki) await db.update(o).set({ depoBakiyeleri: onceki.depoBakiyeleri }).where(and(eq(o.branchId, "nairobi"), eq(o.egitim, false)));
      else await db.delete(o).where(and(eq(o.branchId, "nairobi"), eq(o.egitim, false)));
      // Bölümün stoğu kalırsa öteki satırların sayıları değişir
      await db.delete(s.magazaStokBolumHareketleri).where(eq(s.magazaStokBolumHareketleri.bolumId, kaynakBolumId));
    }
  };
  const TRANSFER = () => ({ tur: "transfer" as const, hedefDepo: yetkiDeposu });
  const DEPO_YETKI = { personel: DEPO_YETKI_YOK, subesiz: DEPO_YETKI_YOK, baska: "" };
  const BOLUM_YETKI = { personel: BOLUM_YETKI_YOK, subesiz: BOLUM_YETKI_YOK, baska: "" };
  const SAYIM_DOSYASI = { ad: "sayim.csv", bayt: new TextEncoder().encode("barkod;adet\n8680000000013;2\n") };
  const URUN_DOSYASI = { ad: "urunler.csv", bayt: new TextEncoder().encode("ad;barkod;fiyat\nTea Towel;8681100000999;250\n") };

  /**
   * Tablonun eylem satırlarının veri katmanındaki temsilî çağrıları. `ret`: ✗ hücrenin cümlesi (personel ve şubesiz için
   * yalnız tabloda ✗ ise gerekir) ve başka mağazanın müdürünün aldığı cümle. Yönetici bütün bu satırlarda ✓, müdür
   * yalnız yöneticinin satırı dışında (`mudur`)
   */
  interface Cagri {
    ad: string;
    yap: (x: Kisi) => Promise<unknown>;
    ret: { mudur?: string; personel?: string; subesiz: string; baska: string };
  }
  const STOK = (personel?: string) => ({ ...(personel ? { personel } : {}), subesiz: personel === b.STOK_ONAY_YOK ? b.STOK_ONAY_YOK : b.STOK_SUBESIZ });
  const cagrilar = (): Record<string, Cagri[]> => ({
    sayim: [
      { ad: "belgeleriListele", yap: (x) => b.belgeleriListele(x, "nairobi"), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "belgeGetir", yap: async (x) => b.belgeGetir(x, await tazeSayim({ okut: true })), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "sayimCihazlari", yap: async (x) => b.sayimCihazlari(x, await tazeSayim({ okut: true }), "nairobi"), ret: { ...STOK(), baska: b.BELGE_YOK } },
    ],
    "urun-bul": [
      { ad: "urunBul", yap: (x) => ub.urunBul(x, "nairobi", "8680000000013"), ret: { subesiz: k.KATALOG_SUBESIZ, baska: BASKA_KATALOG } },
      { ad: "urunKarti", yap: (x) => ub.urunKarti(x, "nairobi", urun.gri), ret: { subesiz: k.KATALOG_SUBESIZ, baska: BASKA_KATALOG } },
    ],
    "sayim-say": [
      {
        ad: "belgeAc (sayım)",
        yap: async (x) => {
          await kapat();
          return b.belgeAc(x, "nairobi", { tur: "sayim", kapsam: "tam" });
        },
        ret: { ...STOK(), baska: b.STOK_BASKA_SUBE },
      },
      { ad: "okutmalariYaz (sayım)", yap: async (x) => b.okutmalariYaz(x, await tazeSayim(), gonderim()), ret: { ...STOK(), baska: b.BELGE_YOK } },
      {
        ad: "adetDuzelt",
        yap: async (x) => {
          const id = await tazeSayim();
          const o = olay();
          await b.okutmalariYaz(kisi.ana, id, gonderim([o]));
          return b.adetDuzelt(x, id, { olayId: o.id, yeniAdet: 2, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: CIHAZ, zaman: simdi(), gonderim: simdi() });
        },
        ret: { ...STOK(), baska: b.BELGE_YOK },
      },
      { ad: "sayimiBitir", yap: async (x) => b.sayimiBitir(x, await tazeSayim({ okut: true })), ret: { ...STOK(), baska: b.BELGE_YOK } },
    ],
    // Yanlış okutulan barkodu düzeltme: elle adet düzeltmesinin (adetDuzelt) kapısı
    "barkod-duzelt": [
      { ad: "duzeltmeUrunleri", yap: async (x) => bd.duzeltmeUrunleri(x, (await yanlisKod()).id, "Duvet"), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "duzeltmeKaynagi", yap: async (x) => bd.duzeltmeKaynagi(x, (await yanlisKod(true)).id, urun.bej), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "barkodDuzeltmesiniOnizle", yap: async (x) => yanlisKod().then(({ id, istek }) => bd.barkodDuzeltmesiniOnizle(x, id, istek)), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "barkoduDuzelt", yap: async (x) => yanlisKod().then(({ id, istek }) => bd.barkoduDuzelt(x, id, istek)), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "barkodDuzeltmesiniGeriAl", yap: async (x) => yanlisKod(true).then(({ id, istek }) => bd.barkodDuzeltmesiniGeriAl(x, id, { duzeltmeId: istek.id, id: randomUUID() })), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "duzeltmeleriOku", yap: async (x) => bd.duzeltmeleriOku(x, (await yanlisKod(true)).id), ret: { ...STOK(), baska: b.BELGE_YOK } },
    ],
    acilis: [
      {
        ad: "belgeAc (açılış sayımı)",
        yap: async (x) => {
          await kapat();
          return b.belgeAc(x, "nairobi", { tur: "sayim", kapsam: "tam", acilis: true });
        },
        ret: { personel: b.ACILIS_YETKI_YOK, subesiz: b.STOK_SUBESIZ, baska: b.STOK_BASKA_SUBE },
      },
      { ad: "acilisaCevir", yap: async (x) => b.acilisaCevir(x, await tazeSayim({ okut: true })), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.BELGE_YOK } },
    ],
    // ✓ hücre kapıdan geçip kuralın cümlesinde durur (sayım uygulanmamış; işaretlemenin kendisi tests/devir-seviyesi-db.test.ts'te)
    "acilis-isareti": [
      {
        ad: "acilisOlarakIsaretle",
        yap: async (x) => b.acilisOlarakIsaretle(x, await tazeSayim({ okut: true })),
        ret: { mudur: magazaHata.tr.belge.acilis.isaretYetki, ...STOK(b.STOK_ONAY_YOK), baska: magazaHata.tr.belge.acilis.isaretYetki },
      },
    ],
    beklenen: [{ ad: "farkListesi", yap: async (x) => b.farkListesi(x, await tazeSayim({ bitir: true }), "nairobi"), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.BELGE_YOK } }],
    onay: [
      // Onay kasanın farkını bekler: ✓ hücre kapıdan geçip "Fark henüz kasada hesaplanıyor" cümlesinde durur (onayın kendisi
      // tests/stok-belgesi-db.test.ts'te)
      { ad: "sayimiOnayla", yap: async (x) => b.sayimiOnayla(x, await tazeSayim({ bitir: true }), { sayilmayanlar: "degistirme" }), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.BELGE_YOK } },
      // Saymaya devam önce `stok.say`ı sorar (şubesiz kişi orada kalır), sonra geçişin yetkisini (`stok.onay`)
      { ad: "saymayaDevam", yap: async (x) => b.saymayaDevam(x, await tazeSayim({ bitir: true })), ret: { personel: b.STOK_ONAY_YOK, subesiz: b.STOK_SUBESIZ, baska: b.BELGE_YOK } },
      { ad: "belgeyiIptalEt", yap: async (x) => b.belgeyiIptalEt(x, await tazeSayim(), IPTAL), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.BELGE_YOK } },
      { ad: "belgeyiGeriCek", yap: async (x) => b.belgeyiGeriCek(x, await tazeFis(MAL_KABUL, { tamamla: true }), IPTAL), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.BELGE_YOK } },
    ],
    // ✓ hücre asıl yöneticidir (kisi.ana); öteki yöneticinin reddi tests/sayim-silme-db.test.ts'te
    "sayim-sil": [
      { ad: "sayimiSil", yap: async (x) => sl.sayimiSil(x, await bitenSayim()), ret: { mudur: yalnizAsilYonetici("sayimSilme"), ...STOK(b.STOK_ONAY_YOK), baska: yalnizAsilYonetici("sayimSilme") } },
      { ad: "sayimiGeriAl", yap: async (x) => sl.sayimiGeriAl(x, await bitenSayim(true)), ret: { mudur: yalnizAsilYonetici("sayimSilme"), ...STOK(b.STOK_ONAY_YOK), baska: yalnizAsilYonetici("sayimSilme") } },
      { ad: "silinenSayimlar", yap: (x) => sl.silinenSayimlar(x, "nairobi"), ret: { mudur: yalnizAsilYonetici("sayimSilme"), ...STOK(b.STOK_ONAY_YOK), baska: yalnizAsilYonetici("sayimSilme") } },
    ],
    "dosyadan-acilis": [
      { ad: "sayimDosyalari", yap: async (x) => sd.sayimDosyalari(x, "nairobi", await tazeSayim({ acilis: true })), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.STOK_BASKA_SUBE } },
      { ad: "sayimDosyasiOnizle", yap: async (x) => sd.sayimDosyasiOnizle(x, "nairobi", await tazeSayim({ acilis: true }), SAYIM_DOSYASI), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.STOK_BASKA_SUBE } },
    ],
    "mal-kabul-yaz": [
      { ad: "belgeAc (mal kabul)", yap: (x) => b.belgeAc(x, "nairobi", MAL_KABUL), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "okutmalariYaz (mal kabul)", yap: async (x) => b.okutmalariYaz(x, await tazeFis(MAL_KABUL), gonderim()), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "belgeyiTamamla (mal kabul)", yap: async (x) => b.belgeyiTamamla(x, await tazeFis(MAL_KABUL, { okut: true })), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "tamamlamaOnizlemesi", yap: async (x) => b.tamamlamaOnizlemesi(x, await tazeFis(MAL_KABUL, { okut: true }), "nairobi"), ret: { ...STOK(), baska: b.BELGE_YOK } },
      { ad: "ayniBelgeNoluMalKabuller", yap: (x) => b.ayniBelgeNoluMalKabuller(x, "nairobi", "INV-0056"), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "malKabulDosyalari", yap: async (x) => sd.malKabulDosyalari(x, "nairobi", await tazeFis(MAL_KABUL)), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "malKabulDosyasiOnizle", yap: async (x) => sd.malKabulDosyasiOnizle(x, "nairobi", await tazeFis(MAL_KABUL), SAYIM_DOSYASI), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
    ],
    "cikis-yaz": [
      { ad: "belgeAc (çıkış)", yap: (x) => b.belgeAc(x, "nairobi", CIKIS), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "okutmalariYaz (çıkış)", yap: async (x) => b.okutmalariYaz(x, await tazeFis(CIKIS), gonderim()), ret: { ...STOK(), baska: b.BELGE_YOK } },
    ],
    // Tamamla önce `stok.say`ı sorar (şubesiz kişi orada kalır), çıkışta geçişin yetkisi `stok.onay`
    "cikis-tamamla": [{ ad: "belgeyiTamamla (çıkış)", yap: async (x) => b.belgeyiTamamla(x, await tazeFis(CIKIS, { okut: true })), ret: { personel: b.STOK_ONAY_YOK, subesiz: b.STOK_SUBESIZ, baska: b.BELGE_YOK } }],
    "urun-yaz": [
      { ad: "urunOlustur", yap: (x) => k.urunOlustur(x, "nairobi", { ad: "Tea Towel", barkod: yeniBarkod(), kategoriYolu: "Kitchen > Towels", fiyat: 250_00 }), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
      { ad: "urunArsivle", yap: (x) => k.urunArsivle(x, "nairobi", urun.arsivlik, true), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
      { ad: "urunGetir", yap: (x) => k.urunGetir(x, "nairobi", urun.bej), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
      // Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026): seçilir ve geri alınır (Nairobi'nin varsayılanı testten sonra yine B)
      {
        ad: "magazaKdvYaz",
        yap: async (x) => {
          await k.magazaKdvYaz(x, "nairobi", "C");
          return k.magazaKdvYaz(x, "nairobi", null);
        },
        ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG },
      },
    ],
    fiyat: [
      { ad: "urunGuncelle (fiyat)", yap: (x) => k.urunGuncelle(x, "nairobi", urun.gri, { fiyat: 2_100_00 }), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
      { ad: "topluOnizle", yap: (x) => k.topluOnizle(x, "nairobi", { ids: [urun.gri] }, { tur: "yuzde", yuzde: 10 }), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
      { ad: "topluUygula", yap: async (x) => k.topluUygula(x, "nairobi", { tur: "yuzde", yuzde: 10 }, [[urun.gri, await rev(urun.gri)]]), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
    ],
    // Etiket (KP-52): PDF'in verisi ve mağaza içi kod da ürün düzenlemenin kapısında
    etiket: [
      { ad: "etiketOzeti", yap: (x) => et.etiketOzeti(x, "nairobi", { ids: [urun.bej] }), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
      { ad: "etiketVerisi", yap: (x) => et.etiketVerisi(x, "nairobi", { hedef: { ids: [urun.bej] }, boy: "orta", kopya: 1, baslangic: 1 }), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
      { ad: "magazaIciKodVer", yap: (x) => et.magazaIciKodVer(x, "nairobi", [urun.bej]), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
    ],
    "ice-aktarma": [
      { ad: "iceAktarmaOnizle", yap: (x) => ia.iceAktarmaOnizle(x, "nairobi", URUN_DOSYASI), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
      { ad: "iceAktarmaGecmisi", yap: (x) => ia.iceAktarmaGecmisi(x, "nairobi"), ret: { personel: k.KATALOG_YETKI_YOK, subesiz: k.KATALOG_YETKI_YOK, baska: BASKA_KATALOG } },
    ],
    "stok-adedi": [{ ad: "urunBul (stok adedi)", yap: (x) => ub.urunBul(x, "nairobi", "8680000000020"), ret: { subesiz: k.KATALOG_SUBESIZ, baska: BASKA_KATALOG } }],
    // İç depolar: Depolar ekranının listesi ve yönetimi yetkilide (kendi cümlesiyle), transfer ve yer seçimi sayanda
    depolar: [{ ad: "depolariListele", yap: (x) => depoyla(() => d.depolariListele(x, "nairobi")), ret: { ...DEPO_YETKI, baska: b.STOK_BASKA_SUBE } }],
    "depo-yonet": [
      { ad: "depoKaydet", yap: (x) => depoyla(() => d.depoKaydet(x, "nairobi", { ad: `Yetki rafı ${++depoSayac}` })), ret: { ...DEPO_YETKI, baska: b.STOK_BASKA_SUBE } },
      { ad: "depoArsivle", yap: (x) => depoyla(async () => d.depoArsivle(x, "nairobi", await tazeDepo())), ret: { ...DEPO_YETKI, baska: b.STOK_BASKA_SUBE } },
      { ad: "depoGeriAl", yap: (x) => depoyla(async () => d.depoGeriAl(x, "nairobi", await tazeDepo(true))), ret: { ...DEPO_YETKI, baska: b.STOK_BASKA_SUBE } },
    ],
    "depo-bolumleri": [{ ad: "depoBolumleriniListele", yap: (x) => depoyla(() => bl.depoBolumleriniListele(x, "nairobi", yetkiDeposu)), ret: { ...BOLUM_YETKI, baska: b.STOK_BASKA_SUBE } }],
    "bolumler-arasi": [
      { ad: "tasimaDepolari", yap: (x) => depoyla(() => bl.tasimaDepolari(x, "nairobi")), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "bolumdekiler", yap: (x) => depoyla(() => bl.bolumdekiler(x, "nairobi", yetkiDeposu, null)), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "esanlamliUrunler", yap: (x) => depoyla(() => bl.esanlamliUrunler(x, "nairobi", "towel")), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "bolumTasimalari", yap: (x) => depoyla(() => bl.bolumTasimalari(x, "nairobi", yetkiDeposu)), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "bolumTasimasininUrunleri", yap: (x) => depoyla(() => bl.bolumTasimasininUrunleri(x, "nairobi", 1)), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
    ],
    "bolum-tasi": [{ ad: "bolumTasi", yap: (x) => depoyla(() => bolumTasiOrnegi(x)), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } }],
    // Yetkisi olan, bu yerde böyle bir sayım bulunmadığı için geri döner: hiçbir şey toplanmaz
    "sayim-topla": [
      { ad: "toplamaEkrani", yap: (x) => st.toplamaEkrani(x, "nairobi", null, { ad: (n) => `Bölüm ${n}`, dil: "tr" }), ret: { personel: b.STOK_ONAY_YOK, subesiz: b.STOK_ONAY_YOK, baska: b.STOK_BASKA_SUBE } },
      { ad: "toplamaOnizle", yap: (x) => st.toplamaOnizle(x, "nairobi", null, TOPLAMA), ret: { ...BOLUM_YETKI, baska: b.STOK_BASKA_SUBE } },
      { ad: "toplamayiYaz", yap: (x) => st.toplamayiYaz(x, "nairobi", null, TOPLAMA, ""), ret: { ...BOLUM_YETKI, baska: b.STOK_BASKA_SUBE } },
    ],
    "bolum-sayimi": [
      {
        ad: "sayimBolumleriniYaz",
        yap: (x) =>
          depoyla(async () => {
            const { id, bolumId } = await tazeBolumSayimi();
            return bs.sayimBolumleriniYaz(x, id, { durumlar: [{ id: bolumId, durum: "bos" }] });
          }),
        ret: { ...STOK(), baska: b.BELGE_YOK },
      },
      { ad: "yenidenYokYaz", yap: (x) => depoyla(async () => bs.yenidenYokYaz(x, (await tazeBolumSayimi()).id, urun.bej, true)), ret: { ...STOK(), baska: b.BELGE_YOK } },
    ],
    "bolum-sayimi-onay": [
      {
        ad: "urunleriBastanSay",
        yap: (x) =>
          depoyla(async () => {
            const { id, surum } = await tazeBolumSayimi({ incelemede: true });
            return bs.urunleriBastanSay(x, id, { surum, urunler: [urun.bej] });
          }),
        ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.BELGE_YOK },
      },
      {
        ad: "urunleriSayimdanCikar",
        yap: (x) =>
          depoyla(async () => {
            const { id, surum } = await tazeBolumSayimi({ incelemede: true });
            return bs.urunleriSayimdanCikar(x, id, { surum, urunler: [urun.bej], cikar: true });
          }),
        ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.BELGE_YOK },
      },
    ],
    "magaza-bolumleri": [{ ad: "magazaBolumleriniListele", yap: (x) => yb.magazaBolumleriniListele(x, "nairobi", { yerel: "tr-TR", saatDilimi: "Africa/Nairobi", dil: "tr" }), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.STOK_BASKA_SUBE } }, { ad: "bolumYerleri", yap: (x) => yb.bolumYerleri(x, "nairobi"), ret: { ...STOK(b.STOK_ONAY_YOK), baska: b.STOK_BASKA_SUBE } }],
    "bolum-adi-ekle": [
      { ad: "yeniBolumEkle", yap: (x) => yb.yeniBolumEkle(x, "nairobi", null, `Yetki koridoru ${++depoSayac}`), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      {
        ad: "yeniBolumEkle (sayarken)",
        yap: async (x) => yb.yeniBolumEkle(x, "nairobi", null, `Yetki koridoru ${++depoSayac}`, await tazeSayim()),
        ret: { ...STOK(), baska: b.BELGE_YOK },
      },
    ],
    "bolum-yonet": [
      { ad: "bolumKaydet (Mağaza)", yap: (x) => bl.bolumKaydet(x, "nairobi", null, { ad: `Yetki koridoru ${++depoSayac}` }), ret: { ...BOLUM_YETKI, baska: b.STOK_BASKA_SUBE } },
      { ad: "bolumKaydet", yap: (x) => depoyla(() => bl.bolumKaydet(x, "nairobi", yetkiDeposu, { ad: `Yetki bölümü ${++depoSayac}` })), ret: { ...BOLUM_YETKI, baska: b.STOK_BASKA_SUBE } },
      { ad: "bolumleriEkle", yap: (x) => depoyla(() => bl.bolumleriEkle(x, "nairobi", yetkiDeposu, { adlar: [`Yetki bölümü ${++depoSayac}`, `Yetki bölümü ${++depoSayac}`] })), ret: { ...BOLUM_YETKI, baska: b.STOK_BASKA_SUBE } },
      { ad: "bolumArsivle", yap: (x) => depoyla(async () => bl.bolumArsivle(x, "nairobi", yetkiDeposu, await tazeBolum())), ret: { ...BOLUM_YETKI, baska: b.STOK_BASKA_SUBE } },
      { ad: "bolumGeriAl", yap: (x) => depoyla(async () => bl.bolumGeriAl(x, "nairobi", yetkiDeposu, await tazeBolum(true))), ret: { ...BOLUM_YETKI, baska: b.STOK_BASKA_SUBE } },
    ],
    "bolum-sec": [
      {
        ad: "okutmalariYaz (bölümle)",
        yap: (x) =>
          depoyla(async () => {
            const bolumId = await tazeBolum();
            const g = gonderim();
            return b.okutmalariYaz(x, (await b.belgeAc(kisi.ana, "nairobi", TRANSFER())).id, { ...g, olaylar: g.olaylar.map((o) => ({ ...o, bolumId })) });
          }),
        ret: { ...STOK(), baska: b.BELGE_YOK },
      },
      {
        ad: "okutmaBolumuDegistir",
        yap: (x) =>
          depoyla(async () => {
            const { id } = await b.belgeAc(kisi.ana, "nairobi", TRANSFER());
            await b.okutmalariYaz(kisi.ana, id, gonderim());
            return b.okutmaBolumuDegistir(x, id, { kaynakBolumId: null }, await tazeBolum());
          }),
        ret: { ...STOK(), baska: b.BELGE_YOK },
      },
    ],
    "transfer-yaz": [
      { ad: "belgeAc (transfer)", yap: (x) => depoyla(() => b.belgeAc(x, "nairobi", TRANSFER())), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      { ad: "okutmalariYaz (transfer)", yap: (x) => depoyla(async () => b.okutmalariYaz(x, (await b.belgeAc(kisi.ana, "nairobi", TRANSFER())).id, gonderim())), ret: { ...STOK(), baska: b.BELGE_YOK } },
      {
        ad: "belgeyiTamamla (transfer)",
        yap: (x) =>
          depoyla(async () => {
            const { id } = await b.belgeAc(kisi.ana, "nairobi", TRANSFER());
            await b.okutmalariYaz(kisi.ana, id, gonderim());
            return b.belgeyiTamamla(x, id);
          }),
        ret: { ...STOK(), baska: b.BELGE_YOK },
      },
      {
        ad: "tamamlamaOnizlemesi (transfer)",
        yap: (x) =>
          depoyla(async () => {
            const { id } = await b.belgeAc(kisi.ana, "nairobi", TRANSFER());
            await b.okutmalariYaz(kisi.ana, id, gonderim());
            return b.tamamlamaOnizlemesi(x, id, "nairobi");
          }),
        ret: { ...STOK(), baska: b.BELGE_YOK },
      },
    ],
    "yer-sec": [
      { ad: "belgeAc (mal kabul, depo)", yap: (x) => depoyla(() => b.belgeAc(x, "nairobi", { ...MAL_KABUL, depo: yetkiDeposu })), ret: { ...STOK(), baska: b.STOK_BASKA_SUBE } },
      {
        ad: "belgeAc (sayım, depo)",
        yap: (x) =>
          depoyla(async () => {
            await kapat();
            return b.belgeAc(x, "nairobi", { tur: "sayim", kapsam: "tam", depo: yetkiDeposu });
          }),
        ret: { ...STOK(), baska: b.STOK_BASKA_SUBE },
      },
    ],
    "depo-dagilimi": [{ ad: "urunBul (dağılım)", yap: (x) => ub.urunBul(x, "nairobi", "8680000000013"), ret: { subesiz: k.KATALOG_SUBESIZ, baska: BASKA_KATALOG } }],
    "son-yer": [{ ad: "urunBul (son bilinen yer)", yap: (x) => ub.urunBul(x, "nairobi", "8680000000013"), ret: { subesiz: k.KATALOG_SUBESIZ, baska: BASKA_KATALOG } }],
    "raf-notu-toplu": [
      { ad: "tasinacakRafNotlari", yap: (x) => depoyla(async () => rn.tasinacakRafNotlari(x, await uygulanmisTransfer())), ret: { personel: b.STOK_ONAY_YOK, subesiz: b.STOK_ONAY_YOK, baska: b.BELGE_YOK } },
      { ad: "sayimRafNotlari", yap: async (x) => rn.sayimRafNotlari(x, await uygulanmisSayim()), ret: { personel: b.STOK_ONAY_YOK, subesiz: b.STOK_ONAY_YOK, baska: b.BELGE_YOK } },
      { ad: "sayimRafNotunuDegistir", yap: async (x) => rn.sayimRafNotunuDegistir(x, await uygulanmisSayim(), { eski: "R1", yeni: "R2", urunIds: [await nairobiUrunu()] }), ret: { personel: b.STOK_ONAY_YOK, subesiz: b.STOK_ONAY_YOK, baska: b.BELGE_YOK } },
      { ad: "rafNotlariniTasi", yap: (x) => depoyla(async () => rn.rafNotlariniTasi(x, await uygulanmisTransfer(), [await nairobiUrunu()])), ret: { personel: b.STOK_ONAY_YOK, subesiz: b.STOK_ONAY_YOK, baska: b.BELGE_YOK } },
    ],
    "yer-duzelt": [{ ad: "urunYeriYaz", yap: async (x) => rk.urunYeriYaz(x, "nairobi", { urunId: await nairobiUrunu(), depoId: null, raflar: [`R${++depoSayac}`] }), ret: { subesiz: k.KATALOG_SUBESIZ, baska: BASKA_KATALOG } }],
  });

  // ---------------------------------------------------------------- Eylem satırları

  test("tablo: eylem adı taşıyan her satırın veri katmanında çağrısı var; çağrısız satırlar yalnız yöneticinin ve kasanın", () => {
    const c = cagrilar();
    for (const satir of MAGAZA_YETKI_TABLOSU.filter((x) => x.eylemler?.length)) assert.ok(c[satir.id]?.length, `${satir.id}: veri katmanında çağrı yok`);
    for (const id of Object.keys(c)) assert.ok(MAGAZA_YETKI_TABLOSU.some((x) => x.id === id), `${id}: tabloda satır yok`);
    // Maliyet ayrı testte; değerin (KP-24a, KP-24b) sunucu eylemi yok: sayfa veri katmanını okur (tests/magaza-stok-ozeti-db,
    // tests/magaza-sayim-onay-db)
    const cagrisiz = MAGAZA_YETKI_TABLOSU.filter((x) => (x.tur === "eylem" || x.tur === "kayit") && !c[x.id]).map((x) => x.id);
    assert.deepEqual(cagrisiz, ["maliyet", "deger", "subesiz-hesap"]);
  });

  for (const [satirId, liste] of Object.entries(cagrilarIsimleri())) {
    test(`eylem satırı ${satirId}: ✓ hücre kapıdan geçer, ✗ hücre beklenen cümleyi alır; başka mağazanın müdürü giremez`, async () => {
      const satir = MAGAZA_YETKI_TABLOSU.find((x) => x.id === satirId);
      assert.ok(satir, `${satirId}: tabloda`);
      const c = cagrilar()[satirId];
      assert.deepEqual(
        c.map((x) => x.ad),
        liste,
        `${satirId}: çağrı listesi`,
      );
      for (const cagri of c) {
        for (const tk of MAGAZA_KISILERI) {
          const x = kisi[TABLO_KISISI[tk]];
          const ad = `${satirId} · ${cagri.ad} · ${tk}`;
          if (izinli(satir, tk)) await gecer(cagri.yap(x), ad);
          else {
            const cumle = tk === "mudur" ? cagri.ret.mudur : tk === "personel" ? cagri.ret.personel : tk === "subesiz" ? cagri.ret.subesiz : undefined;
            assert.ok(cumle, `${ad}: ✗ hücrenin beklenen cümlesi yazılmamış`);
            await reddeder(cagri.yap(x), cumle, ad);
          }
        }
        await reddeder(cagri.yap(kisi.mombasaMuduru), cagri.ret.baska, `${satirId} · ${cagri.ad} · başka mağazanın müdürü`);
      }
    });
  }

  test("eylem satırı maliyet: alış maliyetini yalnız yönetici görür ve yazar; müdür yazamaz, görmez", async () => {
    const satir = MAGAZA_YETKI_TABLOSU.find((x) => x.id === "maliyet")!;
    assert.deepEqual(MAGAZA_KISILERI.map((tk) => izinli(satir, tk)), [true, false, false, false]);
    const yonetici = await k.urunGetir(kisi.ana, "nairobi", urun.bej);
    assert.equal((yonetici as { alisMaliyeti?: number | null } | null)?.alisMaliyeti, 900_00, "yönetici maliyeti görür");
    const mudur = await k.urunGetir(kisi.nairobiMuduru, "nairobi", urun.bej);
    assert.ok(mudur, "müdür ürünü açar");
    assert.equal((mudur as { alisMaliyeti?: number | null }).alisMaliyeti ?? null, null, "müdür maliyeti görmez");
    await reddeder(k.urunOlustur(kisi.nairobiMuduru, "nairobi", { ad: "Costly", barkod: yeniBarkod(), fiyat: 100_00, alisMaliyeti: 50_00 }), "Alış maliyetini yalnız yönetici yazar", "müdür maliyet yazamaz");
    const r = await k.urunOlustur(kisi.ana, "nairobi", { ad: "Costly", barkod: yeniBarkod(), fiyat: 100_00, alisMaliyeti: 50_00 });
    assert.equal((r.urun as { alisMaliyeti?: number | null }).alisMaliyeti, 50_00, "yönetici yazar");
    for (const x of [kisi.nairobiPersoneli, kisi.subesiz]) await reddeder(k.urunGetir(x, "nairobi", urun.bej), k.KATALOG_YETKI_YOK, `${x.name} ürünü açamaz`);
  });

  test("eylem satırı stok-adedi: kör sayım sürerken kapsamdaki ürünün adedi personele gizli, müdüre ve yöneticiye açık", async () => {
    await tazeSayim();
    try {
      const personel = await ub.urunBul(kisi.nairobiPersoneli, "nairobi", "8680000000013");
      assert.equal(personel?.stok.durum, "gizli", "personel");
      for (const x of [kisi.ana, kisi.nairobiMuduru]) {
        const kart = await ub.urunBul(x, "nairobi", "8680000000013");
        assert.ok(kart && kart.stok.durum !== "gizli", `${x.name}: ${kart?.stok.durum}`);
      }
    } finally {
      await kapat();
    }
    const sonra = await ub.urunBul(kisi.nairobiPersoneli, "nairobi", "8680000000013");
    assert.notEqual(sonra?.stok.durum, "gizli", "sayım kapanınca personele açık");
  });

  // ---------------------------------------------------------------- Ekran satırları (sayfa kapısı, oturumla)

  test("ekran satırları: ✓ hücre Nairobi'yi açar, yeteneği olmayan yönlendirilir, şubesiz kişi `subesiz` alır ve mağaza tablolarına sorgu gitmez", async () => {
    const kapi = await import("../src/app/panel/magaza/sayim/kapi");
    const ortak = await import("../src/app/panel/magaza/urunler/ortak");
    // Mağaza ekranları (Bugün'ün mağaza kartı ayrı testte: sayfası herkese açık, kartı çizilir ya da çizilmez)
    const ekranlar = MAGAZA_YETKI_TABLOSU.filter((x) => x.tur === "ekran" && x.yol !== BUGUN_YOLU);
    // Stok özeti (KP-24a) sekizinci ekran: stok.onay; İç depolar: Depo transferi (stok.say) ve Depolar (stok.onay),
    // deponun bölümleri Depolar'ın altında, bölümler arası taşıma (stok.say), Mağaza'nın bölümleri ve önceki sayımları
    // toplama (stok.onay) menüsüz. Etiketler (KP-52): katalog.yonet, kapısı ürün ekranlarınınki
    assert.equal(ekranlar.length, 15);
    for (const satir of ekranlar) {
      const yetenek = satir.yetenek![0] as Extract<Capability, "stok.say" | "stok.onay" | "katalog.yonet">;
      const urunSayfasi = /\/urunler|\/urun-bul|\/etiket/.test(satir.yol!);
      for (const tk of MAGAZA_KISILERI) {
        const x = kisi[TABLO_KISISI[tk]];
        const ad = `${satir.id} · ${tk}`;
        await oturum(x, x.role === "admin" ? "nairobi" : undefined);
        const ac = () => (urunSayfasi ? ortak.urunKapisi(yetenek as "katalog.yonet" | "stok.say") : kapi.magazaKapisi(yetenek));
        if (izinli(satir, tk)) {
          const r = await ac();
          assert.equal(r.acik, true, ad);
          assert.equal(r.acik && r.sube.id, "nairobi", ad);
        } else if (!can(x.role, yetenek)) {
          await assert.rejects(ac(), (e: Error & { to?: string }) => e.message === "NEXT_REDIRECT", `${ad}: yönlendirilir`);
        } else {
          assert.equal(tk, "subesiz", `${ad}: yeteneği olan tek ✗ şubesiz kişi`);
          const asil = globalDb.__lafDb;
          globalDb.__lafDb = gunlukluDb;
          gunluk.length = 0;
          let r: Awaited<ReturnType<typeof ac>>;
          try {
            r = await ac();
          } finally {
            globalDb.__lafDb = asil;
          }
          assert.deepEqual(r.acik ? "acik" : r.neden, "subesiz", ad);
          assert.ok(gunluk.some((q) => /"users"/.test(q)), `${ad}: günlüklü bağlantı kullanılmadı`);
          assert.deepEqual(
            gunluk.filter((q) => /magaza_stok_|perakende_/.test(q)),
            [],
            `${ad}: mağaza tablosuna sorgu`,
          );
        }
      }
    }
    // Şubesiz kişi mağazayı çerezle seçmiş olsa da (seçici göstermez) boş durum alır
    await oturum(kisi.subesiz, "nairobi");
    const r = await kapi.magazaKapisi("stok.say");
    assert.equal(!r.acik && r.neden, "subesiz");
    // Kafe bugünkü gibi: Tuzla'nın personeli kafe cümlesini, yönetici "Tümü"de tümü cümlesini alır
    await oturum(kisi.tuzlaPersoneli);
    const kafe = await kapi.magazaKapisi("stok.say");
    assert.equal(!kafe.acik && kafe.neden, "kafe");
    await oturum(kisi.ana, ALL_BRANCHES);
    const tumu = await kapi.magazaKapisi("stok.say");
    assert.equal(!tumu.acik && tumu.neden, "tumu");
  });

  // ---------------------------------------------------------------- Bugün'ün mağaza kartı (Karar 5)

  test("ekran satırı bugun: veri katmanı sayana kendi işini, yetkiliye bekleyenleri verir; şubesiz ve başka mağaza giremez", async () => {
    const satir = MAGAZA_YETKI_TABLOSU.find((x) => x.id === "bugun");
    assert.ok(satir, "bugun satırı tabloda");
    assert.deepEqual(MAGAZA_KISILERI.map((tk) => izinli(satir, tk)), [true, true, true, false], "yalnız şubesiz kişide kart yok");
    const t = s.magazaStokBelgeleri;
    const o = s.magazaStokOkutmalari;
    /** Şubenin taslak fişleri: sayı ve tekse kimliği (beklenen değer veritabanından; önceki testlerin taslakları da sayılır). Çıkışta yalnız geri alınmamış okutması olan */
    const taslak = async (sube: string, tur: "mal_kabul" | "cikis") => {
      const hepsi = (await db.select({ id: t.id }).from(t).where(and(eq(t.branchId, sube), eq(t.tur, tur), eq(t.durum, "taslak")))).map((x) => x.id);
      const ids: number[] = [];
      for (const id of hepsi) if (tur === "mal_kabul" || (await db.select({ adet: o.adet }).from(o).where(eq(o.belgeId, id))).reduce((n, x) => n + x.adet, 0) > 0) ids.push(id);
      return { sayi: ids.length, id: ids.length === 1 ? ids[0] : null };
    };
    await kapat();
    try {
      // Mombasa boş: kart "boş" satırını verir; tek taslak doğrudan belgeye
      assert.deepEqual(await b.magazaGunu(kisi.mombasaMuduru, "mombasa"), { sayim: null, malKabul: { sayi: 0, id: null }, onay: null, cikis: { sayi: 0, id: null } });
      const mk = (await b.belgeAc(kisi.mombasaMuduru, "mombasa", MAL_KABUL)).id;
      const ck = (await b.belgeAc(kisi.mombasaMuduru, "mombasa", CIKIS)).id;
      // Boş çıkış taslağı bekleyen değil; mal kabul taslağı kişinin kendi işi, boşken de görünür
      assert.deepEqual(await b.magazaGunu(kisi.mombasaMuduru, "mombasa"), { sayim: null, malKabul: { sayi: 1, id: mk }, onay: null, cikis: { sayi: 0, id: null } }, "boş çıkış taslağı sayılmaz");
      const [ilk, ikinci] = [olay(), olay()];
      await b.okutmalariYaz(kisi.mombasaMuduru, ck, gonderim([ilk]));
      await b.okutmalariYaz(kisi.mombasaMuduru, ck, gonderim([{ ...ilk, id: randomUUID(), adet: -1, geriAlinan: ilk.id } as ReturnType<typeof olay>]));
      assert.deepEqual((await b.magazaGunu(kisi.mombasaMuduru, "mombasa")).cikis, { sayi: 0, id: null }, "bütün okutmaları geri alınmış taslak sayılmaz");
      await b.okutmalariYaz(kisi.mombasaMuduru, ck, gonderim([ikinci]));
      assert.deepEqual(await b.magazaGunu(kisi.mombasaMuduru, "mombasa"), { sayim: null, malKabul: { sayi: 1, id: mk }, onay: null, cikis: { sayi: 1, id: ck } });
      assert.deepEqual(await b.magazaGunu(kisi.ana, "mombasa"), { sayim: null, malKabul: { sayi: 1, id: mk }, onay: null, cikis: { sayi: 1, id: ck } }, "yönetici her mağazada");
      await b.belgeyiIptalEt(kisi.mombasaMuduru, mk, IPTAL);
      await b.belgeyiIptalEt(kisi.mombasaMuduru, ck, IPTAL);

      // Nairobi: süren sayım, taslak mal kabul ve çıkış
      const sayim = (await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "sayim", kapsam: "tam" })).id;
      await tazeFis(MAL_KABUL);
      await tazeFis(CIKIS, { okut: true });
      const malKabul = await taslak("nairobi", "mal_kabul");
      const cikis = await taslak("nairobi", "cikis");
      assert.ok(malKabul.sayi >= 1 && cikis.sayi >= 1, `taslaklar: ${malKabul.sayi} mal kabul, ${cikis.sayi} çıkış`);
      const surer = { id: sayim, bolum: false, acilis: false };
      for (const x of [kisi.ana, kisi.nairobiMuduru]) assert.deepEqual(await b.magazaGunu(x, "nairobi"), { sayim: surer, malKabul, onay: null, cikis }, x.name);
      // Personel: kendi işi; yetkilinin alanları yok (sorgusu da yok: çıkış taslakları okunmaz)
      gunluk.length = 0;
      const personel = await b.magazaGunu(kisi.nairobiPersoneli, "nairobi", gunlukluDb);
      assert.deepEqual(personel, { sayim: surer, malKabul, onay: null, cikis: null }, "personel");
      const sorgular = gunluk.filter((q) => /magaza_stok_belgeleri/.test(q));
      assert.equal(sorgular.length, 2, `iki sorgu (süren sayım, taslak sayısı): ${sorgular.join(" | ")}`);
      assert.deepEqual(
        gunluk.filter((q) => /magaza_stok_okutmalari|magaza_stok_belge_satirlari|perakende_urunler/.test(q)),
        [],
        "okutma, belge satırı ve ürün okunmaz",
      );

      // Sayım incelemede (kasanın sonucu yazıldı; burada doğrudan): yetkiliye onay satırı, personelde sayım satırı da yok
      await b.okutmalariYaz(kisi.nairobiPersoneli, sayim, gonderim());
      await b.sayimiBitir(kisi.nairobiPersoneli, sayim);
      await db.update(t).set({ durum: "incelemede" }).where(eq(t.id, sayim));
      for (const x of [kisi.ana, kisi.nairobiMuduru]) assert.deepEqual(await b.magazaGunu(x, "nairobi"), { sayim: null, malKabul, onay: { id: sayim }, cikis }, `${x.name}: onay`);
      assert.deepEqual(await b.magazaGunu(kisi.nairobiPersoneli, "nairobi"), { sayim: null, malKabul, onay: null, cikis: null }, "personel: incelemedeki sayım yok");

      // Kapılar: şubesiz, başka mağaza, Tümü, kafe şubesi
      await reddeder(b.magazaGunu(kisi.subesiz, "nairobi"), b.STOK_SUBESIZ, "şubesiz");
      await reddeder(b.magazaGunu(kisi.mombasaMuduru, "nairobi"), b.STOK_BASKA_SUBE, "başka mağazanın müdürü");
      await reddeder(b.magazaGunu(kisi.ana, ALL_BRANCHES), b.STOK_TUMU, "Tümü");
      await reddeder(b.magazaGunu(kisi.ana, "tuzla"), b.STOK_PERAKENDE_DEGIL, "kafe şubesi");
      await reddeder(b.magazaGunu(kisi.tuzlaPersoneli, "tuzla"), b.STOK_PERAKENDE_DEGIL, "kafe personeli");
    } finally {
      await kapat();
    }
  });

  test("ekran satırı bugun: kartın yükleyicisi oturumla; Nairobi İngilizce, kafede, Tümü'de ve şubesizde mağaza tablosuna sorgu yok", async () => {
    const { loadMagazaKarti } = await import("../src/app/panel/bugun/today-magaza");
    const yukle = async (k0: Kisi, sube?: string) => {
      await oturum(k0, sube);
      const user = await dal.getCurrentUser();
      assert.ok(user, `${k0.name}: oturum`);
      const asil = globalDb.__lafDb;
      globalDb.__lafDb = gunlukluDb;
      gunluk.length = 0;
      try {
        return { kart: await loadMagazaKarti(user), sorgu: gunluk.filter((q) => /magaza_stok_|perakende_/.test(q)) };
      } finally {
        globalDb.__lafDb = asil;
      }
    };
    for (const [k0, sube] of [
      [kisi.ana, "nairobi"],
      [kisi.nairobiMuduru, undefined],
      [kisi.nairobiPersoneli, undefined],
    ] as const) {
      const { kart, sorgu } = await yukle(k0, sube);
      assert.ok(kart, `${k0.name}: kart çizilir`);
      assert.equal(kart.dil, "en", `${k0.name}: şubenin dili`);
      assert.equal(kart.gun.cikis === null, k0.role === "staff", `${k0.name}: yetkilinin alanları`);
      assert.ok(sorgu.length > 0, `${k0.name}: günlüklü bağlantı kullanıldı`);
    }
    for (const [k0, sube, ad] of [
      [kisi.subesiz, "nairobi", "şubesiz kişi (çerezle mağaza seçmiş olsa da)"],
      [kisi.subesiz, undefined, "şubesiz kişi"],
      [kisi.ana, ALL_BRANCHES, "Tümü"],
      [kisi.ana, "tuzla", "kafe şubesi"],
      [kisi.tuzlaPersoneli, undefined, "kafe personeli"],
    ] as const) {
      const { kart, sorgu } = await yukle(k0, sube);
      assert.equal(kart, null, `${ad}: kart yok`);
      assert.deepEqual(sorgu, [], `${ad}: mağaza tablosuna sorgu`);
    }
    // Stoğu kapalı mağaza: kart yok, sorgu yok
    await db.update(s.branches).set({ features: STOKLU.filter((f) => f !== "stok") }).where(eq(s.branches.id, "nairobi"));
    try {
      const { kart, sorgu } = await yukle(kisi.nairobiMuduru);
      assert.equal(kart, null, "stoğu kapalı mağaza: kart yok");
      assert.deepEqual(sorgu, [], "stoğu kapalı mağaza: sorgu yok");
    } finally {
      await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, "nairobi"));
    }
  });

  // ---------------------------------------------------------------- Kayıt kuralları

  test("kural a: mağaza ve yurt dışı şubesinin hesabı şubesiz kalamaz; kafe personeli bugünkü gibi şubesiz yapılır", async () => {
    const settings = await import("../src/server/actions/settings");
    await oturum(kisi.ana);
    const satir = async (id: number) => (await db.select().from(s.users).where(eq(s.users.id, id)))[0];
    const kaydet = async (id: number, branchId: string | null) => {
      const u = await satir(id);
      return settings.saveUser({ id, name: u.name, email: u.email, role: u.role as Rol, active: u.active, branchId, seen: { name: u.name, email: u.email, role: u.role as Rol, active: u.active, branchId: u.branchId ?? null } });
    };
    // Düzenleme: Nairobi personelinin şubesi boşaltılamaz; başka şubeye taşınır
    assert.deepEqual(await kaydet(kisi.kamau.id, null), { ok: false, error: subesizKalamazMetni("Nairobi") });
    assert.equal((await satir(kisi.kamau.id)).branchId, "nairobi", "şubesi değişmedi");
    const tasi = await kaydet(kisi.kamau.id, "mombasa");
    assert.equal(tasi.ok, true, JSON.stringify(tasi));
    assert.equal((await kaydet(kisi.kamau.id, "nairobi")).ok, true);
    // Kafe personeli bugünkü gibi şubesiz yapılır, geri bağlanır
    assert.equal((await kaydet(kisi.tuzlaPersoneli.id, null)).ok, true);
    assert.equal((await satir(kisi.tuzlaPersoneli.id)).branchId, null);
    assert.equal((await kaydet(kisi.tuzlaPersoneli.id, "tuzla")).ok, true);
    // Yeni hesap: kafe şubesi açıkken şubesiz personel açılır
    const yeni = (email: string, branchId: string | null) => settings.createUser({ mode: "password", name: "Yeni Personel", email, role: "staff", active: true, branchId, password: PAROLA });
    const r1 = await yeni("yeni1@ornek.com", null);
    assert.equal(r1.ok, true, JSON.stringify(r1));
    // Açık fiziksel şubelerin hepsi mağaza ya da yurt dışıysa yeni hesap şubesiz açılmaz; şubesiyle açılır
    const kafeler = (await db.select({ id: s.branches.id }).from(s.branches).where(and(eq(s.branches.kind, "fiziksel"), eq(s.branches.active, true), eq(s.branches.businessType, "kafe")))).map((x) => x.id);
    assert.deepEqual(kafeler.sort(), ["marina", "tuzla"]);
    await db.update(s.branches).set({ active: false }).where(inArray(s.branches.id, kafeler));
    try {
      assert.deepEqual(await yeni("yeni2@ornek.com", null), { ok: false, error: SUBESIZ_YENI_HESAP });
      assert.equal((await db.select().from(s.users).where(eq(s.users.email, "yeni2@ornek.com"))).length, 0, "hesap açılmadı");
      const r3 = await yeni("yeni3@ornek.com", "nairobi");
      assert.equal(r3.ok, true, JSON.stringify(r3));
    } finally {
      await db.update(s.branches).set({ active: true }).where(inArray(s.branches.id, kafeler));
    }
  });

  test("kural d: şube kurulumu şubesiz hesabı mağazaya bağlar; kafe şubesinde şubesiz kalır", async () => {
    const branches = await import("../src/server/actions/branches");
    jar = new Jar();
    reqHeaders = new Headers({ "next-action": "test", host: HOST });
    await dal.startYonetimSession((await db.select().from(s.users).where(eq(s.users.id, kisi.ana.id)))[0]);
    const r1 = await branches.sendBranchInstall({ id: "nairobi", email: "baraka@ornek.com" });
    assert.equal(r1.ok, true, JSON.stringify(r1));
    assert.equal(r1.ok && r1.data.account, "vardi", "var olan hesap kullanıldı");
    const sube = async (id: number) => (await db.select({ b: s.users.branchId }).from(s.users).where(eq(s.users.id, id)))[0].b;
    assert.equal(await sube(kisi.baraka.id), "nairobi", "mağazanın hesabı şubeye bağlandı");
    const gecmis = await db.select({ detail: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.action, "Kullanıcı güncellendi"));
    assert.ok(gecmis.some((g) => /Baraka \(personel\) · şube Nairobi/.test(g.detail ?? "")), "işlem geçmişinde");
    const r2 = await branches.sendBranchInstall({ id: "marina", email: "neema@ornek.com" });
    assert.equal(r2.ok, true, JSON.stringify(r2));
    assert.equal(await sube(kisi.neema.id), null, "kafede bugünkü gibi şubesiz");
  });

  test("kural b: şubesiz personel mağazayı ve yurt dışı şubesini seçemez; kafe şubesini seçer", async () => {
    const branches = await import("../src/server/actions/branches");
    const kapsam = await import("../src/server/branch-scope");
    await oturum(kisi.subesiz);
    assert.deepEqual(await branches.chooseBranchScope({ scope: "nairobi" }), { ok: true, data: { scope: ALL_BRANCHES } });
    assert.equal(jar.get(BRANCH_COOKIE)?.value, ALL_BRANCHES);
    // Çerez elle yazılmış olsa da kapsam "Tümü"
    jar.set(BRANCH_COOKIE, "nairobi");
    const st = await kapsam.branchScope();
    assert.equal(st.scope, ALL_BRANCHES);
    assert.equal(st.locked, false);
    assert.deepEqual(await branches.chooseBranchScope({ scope: "marina" }), { ok: true, data: { scope: "marina" } });
    // Kafe şubesine kilitli personel ve yönetici bugünkü gibi
    await oturum(kisi.ana);
    assert.deepEqual(await branches.chooseBranchScope({ scope: "nairobi" }), { ok: true, data: { scope: "nairobi" } });
    await oturum(kisi.nairobiPersoneli);
    assert.equal((await kapsam.branchScope()).scope, "nairobi");
  });

  test("kural b, \"Tümü\" ve yazım: şubesiz personel mağazanın kontrol listesini görmez, açmaz; mağazaya kasa raporu, sayım ve liste yazamaz", async () => {
    const kapsam = await import("../src/server/branch-scope");
    const kontrol = await import("../src/server/data/checklists");
    const kontrolEylemi = await import("../src/server/actions/checklists");
    const kasa = await import("../src/server/actions/cash-report");
    const { checklistDay, OTHER_BRANCH_TEXT } = await import("../src/lib/checklists");
    const { gorunmeyenSubeyeYazilmazMetni, gorunmeyenSubeninKaydiMetni } = await import("../src/lib/perakende/magaza-yetkileri");
    // Türk lirası mağaza (para kapısı kasa raporunu durdurmaz: kural b'nin kendisi reddetmeli) ve iki liste: bütün şubelerin
    // "Açılış listesi", Nairobi'nin kendi "Nairobi kapanış"ı
    await db.insert(s.branches).values({ id: "izmir", name: "İzmir Mağaza", kind: "fiziksel", posSource: "asilpos", sortOrder: 8, active: true, country: "TR", currency: "TRY", businessType: "perakende", sector: "ev_yasam", locale: "tr", features: STOKLU });
    const liste = async (name: string, branchId: string | null) => {
      const [t] = await db.insert(s.checklistTemplates).values({ name, branchId, schedule: "daily", opensAt: "00:00", dueAt: "23:59", staffAllowed: true, activeFrom: new Date("2020-01-01") }).returning();
      const [m] = await db.insert(s.checklistItems).values({ templateId: t.id, label: "Işıklar açık", type: "check" }).returning();
      return { id: t.id, madde: m.id };
    };
    const ortak = await liste("Açılış listesi", null);
    const nairobiListesi = await liste("Nairobi kapanış", "nairobi");
    const gun = checklistDay(new Date());
    const adlar = async () => (await kontrol.loadChecklistDay(gun, "staff")).map((l) => `${l.name}@${l.branchId}`).sort();
    const yaz = (templateId: number, itemId: number, branch: string | null) => kontrolEylemi.answerChecklistItem({ templateId, date: gun, itemId, branch, op: "ok" });
    const kayitlar = async () => (await db.select({ b: s.checklistRuns.branchId }).from(s.checklistRuns)).map((r) => r.b).sort();
    try {
      // Şubesiz personel, çerezde Nairobi kalmış: "Tümü"de yalnız kafe şubelerinin satırları, Nairobi'nin kendi listesi yok
      await oturum(kisi.subesiz, "nairobi");
      assert.equal((await kapsam.branchScope()).scope, ALL_BRANCHES);
      assert.deepEqual(await adlar(), ["Marina · Açılış listesi@marina", "Tuzla · Açılış listesi@tuzla"], "Tümü'de mağazanın satırı ve listesi yok");
      assert.deepEqual(
        (await kontrol.loadChecklistDays([gun], "staff")).get(gun)?.map((l) => l.branchId).sort(),
        ["marina", "tuzla"],
        "zil ve Bugün aynı yükleyiciden",
      );
      const gecmis = (await kontrol.loadChecklistHistory(gun, gun, "staff")).flatMap((d) => d.lists.map((l) => l.lite.branchId)).sort();
      assert.deepEqual(gecmis, ["marina", "tuzla"], "Geçmiş'te de yok");
      // Şube sorusu: adresin ?sube=nairobi'si ve ?sube=izmir'i yok sayılır; kafe şubesi kabul edilir
      assert.equal(await kontrol.checklistRunBranch("nairobi"), null, "Nairobi'nin satırı açılmaz, ekran şubeyi sorar");
      assert.equal(await kontrol.checklistRunBranch("izmir"), null);
      assert.equal(await kontrol.checklistRunBranch("marina"), "marina");
      // Yazım: bütün şubelerin listesine Nairobi kaydı, Nairobi'nin kendi listesi reddedilir; Marina'ya yazılır
      assert.deepEqual(await yaz(ortak.id, ortak.madde, "nairobi"), { ok: false, error: gorunmeyenSubeyeYazilmazMetni("Nairobi") });
      assert.deepEqual(await yaz(nairobiListesi.id, nairobiListesi.madde, null), { ok: false, error: OTHER_BRANCH_TEXT });
      assert.deepEqual(await kayitlar(), [], "mağazaya kayıt açılmadı");
      const marina = await yaz(ortak.id, ortak.madde, "marina");
      assert.equal(marina.ok, true, JSON.stringify(marina));
      assert.deepEqual(await kayitlar(), ["marina"]);
      // Formun şubesi: kasa ve sayım mağazaya yazılmaz, kafe şubesine yazılır; kimlikle açılan kayıt da reddedilir
      for (const f of [kapsam.formTillBranch, kapsam.formCountBranch]) {
        await reddeder(f("izmir"), gorunmeyenSubeyeYazilmazMetni("İzmir Mağaza"), `${f.name} izmir`);
        await reddeder(f("nairobi"), gorunmeyenSubeyeYazilmazMetni("Nairobi"), `${f.name} nairobi`);
        assert.equal(await f("marina"), "marina", `${f.name} marina`);
      }
      const ben = (await dal.getCurrentUser())!;
      assert.ok(ben, "şubesiz personelin oturumu");
      assert.equal(await kapsam.staffBranchRefusal(ben, "izmir"), gorunmeyenSubeninKaydiMetni("İzmir Mağaza"));
      assert.equal(await kapsam.staffBranchRefusal(ben, "marina"), null, "kafe şubesinin kaydı bugünkü gibi serbest");
      const rapor = { date: gun, zNo: null, receipts: null, zTotal: 10_000, cash: 3_000, card: 7_000, mealCard: 0, online: 0, other: 0, openingCash: 500, cashIn: 0, cashOut: 0, cashOutNote: null, countedCash: 3_500, handedOver: 2_400, bankPos: null, offRevenue: null, note: "kural b", discounts: null, countedBy: null, revision: 0, photos: [], handedTo: { kind: "banka" as const } };
      assert.deepEqual(await kasa.submitCashReport({ ...rapor, branchId: "izmir" }), { ok: false, error: gorunmeyenSubeyeYazilmazMetni("İzmir Mağaza") });
      assert.equal((await db.select().from(s.cashReports).where(eq(s.cashReports.branchId, "izmir"))).length, 0, "İzmir'e kasa raporu yazılmadı");
      // Şubesi pasif kafe personeli (kilitsiz) aynı kuralda
      await oturum(kisi.deniz, "nairobi");
      assert.deepEqual(await adlar(), ["Marina · Açılış listesi@marina", "Tuzla · Açılış listesi@tuzla"], "pasif kafenin personeli");
      await reddeder(kapsam.formTillBranch("izmir"), gorunmeyenSubeyeYazilmazMetni("İzmir Mağaza"), "pasif kafenin personeli kasa");
      // Yönetici "Tümü"de her kafenin satırını ve Nairobi'nin kendi listesini görür (bütün şubelerin listesi kafelerindir);
      // Nairobi personeli yalnız Nairobi'nin listesini, Tuzla personeli yalnız Tuzla'nın satırını
      await oturum(kisi.ana);
      const yonetici = (await kontrol.loadChecklistDay(gun, "admin")).map((l) => l.branchId).sort();
      assert.deepEqual(yonetici, ["marina", "nairobi", "tuzla"], "yönetici: kafelerin satırları, mağazanın kendi listesi");
      assert.equal(await kontrol.checklistRunBranch("izmir"), null, "mağaza ortak listeyi doldurmaz: yöneticiye de şube sorulur");
      assert.equal(await kapsam.formTillBranch("izmir"), "izmir");
      await oturum(kisi.nairobiPersoneli);
      assert.deepEqual(await adlar(), ["Nairobi kapanış@nairobi"], "Nairobi personeli kendi şubesinde");
      const kendi = await yaz(nairobiListesi.id, nairobiListesi.madde, null);
      assert.equal(kendi.ok, true, JSON.stringify(kendi));
      await oturum(kisi.tuzlaPersoneli);
      assert.deepEqual(await adlar(), ["Açılış listesi@tuzla"], "Tuzla personeli");
      await reddeder(kapsam.formTillBranch("izmir"), "Hesabınız Tuzla şubesinde; İzmir Mağaza kasasına yazamazsınız", "kilitli personelin kuralı aynı");
    } finally {
      const ids = [ortak.id, nairobiListesi.id];
      const kosular = (await db.select({ id: s.checklistRuns.id }).from(s.checklistRuns).where(inArray(s.checklistRuns.templateId, ids))).map((r) => r.id);
      if (kosular.length) await db.delete(s.checklistAnswers).where(inArray(s.checklistAnswers.runId, kosular));
      await db.delete(s.checklistRuns).where(inArray(s.checklistRuns.templateId, ids));
      await db.delete(s.checklistItems).where(inArray(s.checklistItems.templateId, ids));
      await db.delete(s.checklistTemplates).where(inArray(s.checklistTemplates.id, ids));
      await db.delete(s.branches).where(eq(s.branches.id, "izmir"));
    }
  });

  test("kural b, şube sorusu: kasa, vardiya ve stok sayfalarının sorusunda şubesiz personele mağaza yok; tek kafe + TRY mağazada soru yok", async () => {
    const kapsam = await import("../src/server/branch-scope");
    const est = await import("../src/server/data/stock-estimate");
    const { shiftBranches } = await import("../src/server/vardiya/store");
    const { tillBranches, toplamaSubeleri } = await import("../src/lib/branches");
    const { ekranAcikSubeler } = await import("../src/server/ekran-tipi");
    // Sayfaların kurduğu listeler görünen kütükten: kasa toplamaSubeleri, vardiya shiftBranches, Stok sayımı başlığındaki şube
    // adı tillBranches (`sayim`); stok sayfalarının sorusu ekranAcikSubeler(sayfanın yolu) (`stok`: dört sayfa aynı listeyi
    // vermeli, sayfaların kendi çağrısıyla aynı yollar)
    const STOK_SAYFALARI = ["/panel/sayim", "/panel/sayim/eldeki", "/panel/sayim/gecmis-donem", "/panel/sayim/mal-girisi"];
    const listeler = async () => {
      const g = await kapsam.gorunurSubeler();
      const ids = (rows: readonly { id: string }[]) => rows.map((b) => b.id);
      const [stok, ...digerleri] = STOK_SAYFALARI.map((yol) => ids(ekranAcikSubeler(yol, g.subeler)));
      digerleri.forEach((d, i) => assert.deepEqual(d, stok, `${STOK_SAYFALARI[i + 1]} sorusu Stok sayımı'nınkiyle aynı`));
      return { kasa: ids(toplamaSubeleri(g.subeler)), vardiya: ids(shiftBranches(g.subeler)), sayim: ids(tillBranches(g.subeler)), stok };
    };
    const ayni = (ids: string[]) => ({ kasa: ids, vardiya: ids, sayim: ids, stok: ids });
    await db.insert(s.branches).values({ id: "izmir", name: "İzmir Mağaza", kind: "fiziksel", posSource: "asilpos", sortOrder: 8, active: true, country: "TR", currency: "TRY", businessType: "perakende", sector: "ev_yasam", locale: "tr", features: STOKLU });
    try {
      // İki kafe: şubesiz personel "Tümü"de (çerezde mağaza kalmış olsa da) yalnız kafelerin düğmesini görür
      for (const cerez of [undefined, "izmir", "nairobi"]) {
        await oturum(kisi.subesiz, cerez);
        assert.equal((await kapsam.branchScope()).scope, ALL_BRANCHES, `çerez ${cerez}`);
        assert.deepEqual(await listeler(), ayni(["tuzla", "marina"]), `şubesiz, çerez ${cerez}`);
        assert.deepEqual(await est.pickStockBranch(), { ask: true, tills: [{ id: "tuzla", name: "Tuzla" }, { id: "marina", name: "Marina" }] }, "Tahmini stok: yalnız kafeler sorulur");
      }
      // Yönetici bugünkü gibi: vardiya ve sayımda bütün açık fiziksel şubeler, kasada Türk lirası olanlar
      await oturum(kisi.ana);
      // Stok sayfaları kafe ekranı: sorularında mağazanın düğmesi yöneticide de yok
      assert.deepEqual(await listeler(), { kasa: ["tuzla", "marina", "izmir"], vardiya: ["tuzla", "marina", "nairobi", "mombasa", "izmir"], sayim: ["tuzla", "marina", "nairobi", "mombasa", "izmir"], stok: ["tuzla", "marina"] });
      const yonetici = await est.pickStockBranch();
      assert.ok("ask" in yonetici, "yönetici Tümü'de sorulur");
      assert.deepEqual("ask" in yonetici && yonetici.tills.map((t) => t.id), ["tuzla", "marina", "izmir"], "ekransız (Kaçak raporu) bugünkü gibi");
      // Tahmini stok kafe ekranı: mağazanın düğmesi yöneticide de yok
      const tahmini = await est.pickStockBranch(undefined, { ekran: "/panel/sayim/tahmini" });
      assert.ok("ask" in tahmini, "yönetici Tümü'de iki kafe arasında sorulur");
      assert.deepEqual("ask" in tahmini && tahmini.tills.map((t) => t.id), ["tuzla", "marina"]);
      // Tek kafe (Marina geçici pasif) + Türk lirası mağaza: şubesiz personelde soru yok, sayfa kafeyle açılır
      await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "marina"));
      await oturum(kisi.subesiz);
      assert.deepEqual(await listeler(), ayni(["tuzla"]), "şubesiz: tek kafe");
      assert.equal((await kapsam.currentPhysicalBranch()).id, "tuzla", "form kafeyle açılır");
      assert.equal(await kapsam.currentTillBranch(), "tuzla", "kasa kafeyle açılır");
      assert.deepEqual(await est.pickStockBranch(), { id: "tuzla", name: "Tuzla" }, "Tahmini stok kafeyle açılır");
      // Yönetici, müdür ve mağazanın personeli bugünkü gibi
      await oturum(kisi.ana);
      assert.deepEqual(await listeler(), { kasa: ["tuzla", "izmir"], vardiya: ["tuzla", "nairobi", "mombasa", "izmir"], sayim: ["tuzla", "nairobi", "mombasa", "izmir"], stok: ["tuzla"] }, "yönetici: stok sayfalarında tek kafe, soru yok");
      const tek = await est.pickStockBranch();
      assert.ok("ask" in tek, "yönetici: ekransız (Kaçak raporu) tek kafe + mağaza bugünkü gibi sorulur");
      assert.deepEqual("ask" in tek && tek.tills.map((t) => t.id), ["tuzla", "izmir"]);
      assert.deepEqual(await est.pickStockBranch(undefined, { ekran: "/panel/sayim/tahmini" }), { id: "tuzla", name: "Tuzla" }, "Tahmini stok: yöneticide de kafeyle açılır");
      await oturum(kisi.nairobiMuduru);
      assert.deepEqual(await est.pickStockBranch(), { id: "nairobi", name: "Nairobi" }, "müdür kendi şubesinde");
      // Kendi şubesi (mağaza) seçiliyken ekran kapalıdır; kapı sayfayı daha önce durdurur, seçim değişmez
      assert.deepEqual(await est.pickStockBranch(undefined, { ekran: "/panel/sayim/tahmini" }), { id: "nairobi", name: "Nairobi" });
      await oturum(kisi.tuzlaPersoneli);
      assert.deepEqual(await est.pickStockBranch(), { id: "tuzla", name: "Tuzla" }, "Tuzla personeli kendi şubesinde");
      assert.equal((await kapsam.gorunurSubeler()).subeler.length, (await kapsam.gorunurSubeler()).kutuk.length, "kilitli personelde kütüğün kendisi");
    } finally {
      await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "marina"));
      await db.delete(s.branches).where(eq(s.branches.id, "izmir"));
    }
  });

  test("kural c: pasif mağazanın personeli oturumsuz, girişi reddedilir, bildirim almaz; pasif kafenin personeli bugünkü gibi", async () => {
    const reachable = await import("../src/server/notify/reachable");
    const auth = await import("../src/server/actions/auth");
    const kapsam = await import("../src/server/branch-scope");
    await oturum(kisi.njeri);
    assert.equal(await dal.getCurrentUser(), null, "pasif mağazanın personeli");
    await oturum(kisi.deniz);
    const deniz = await dal.getCurrentUser();
    assert.equal(deniz?.id, kisi.deniz.id, "pasif kafenin personeli oturumlu");
    const st = await kapsam.branchScope();
    assert.deepEqual([st.scope, st.locked], [ALL_BRANCHES, false], "kafe personeli bugünkü gibi Tümü'ye düşer");
    const ulasilan = (await reachable.reachableUsers(db)).map((u) => u.id);
    assert.equal(ulasilan.includes(kisi.njeri.id), false, "pasif mağazanın personeli bildirim almaz");
    assert.ok(ulasilan.includes(kisi.deniz.id), "pasif kafenin personeli bildirim alır");
    assert.ok(ulasilan.includes(kisi.nairobiPersoneli.id), "etkin mağazanın personeli bildirim alır");
    // Giriş: parola doğru, nedeni söylenir
    await oturum(null);
    const form = (email: string) => {
      const f = new FormData();
      f.set("email", email);
      f.set("password", PAROLA);
      return f;
    };
    const ret = await auth.loginAction({}, form("njeri@ornek.com"));
    assert.equal((ret as { error?: string }).error, PERSONEL_SUBESI_KAPALI);
    assert.equal(jar.get(session.SESSION_COOKIE), undefined, "oturum çerezi yazılmadı");
    await assert.rejects(auth.loginAction({}, form("deniz@ornek.com")), (e: Error & { to?: string }) => e.message === "NEXT_REDIRECT", "kafe personeli girer");
    // Şube yeniden açılınca mağazanın personeli de girer
    await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "nakuru"));
    try {
      await oturum(kisi.njeri);
      assert.equal((await dal.getCurrentUser())?.id, kisi.njeri.id);
    } finally {
      await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "nakuru"));
    }
  });

  /** Satırların çağrı adları (test adı ve listenin değişmediği) */
  function cagrilarIsimleri(): Record<string, string[]> {
    return {
      sayim: ["belgeleriListele", "belgeGetir", "sayimCihazlari"],
      "urun-bul": ["urunBul", "urunKarti"],
      "sayim-say": ["belgeAc (sayım)", "okutmalariYaz (sayım)", "adetDuzelt", "sayimiBitir"],
      "barkod-duzelt": ["duzeltmeUrunleri", "duzeltmeKaynagi", "barkodDuzeltmesiniOnizle", "barkoduDuzelt", "barkodDuzeltmesiniGeriAl", "duzeltmeleriOku"],
      acilis: ["belgeAc (açılış sayımı)", "acilisaCevir"],
      "acilis-isareti": ["acilisOlarakIsaretle"],
      beklenen: ["farkListesi"],
      onay: ["sayimiOnayla", "saymayaDevam", "belgeyiIptalEt", "belgeyiGeriCek"],
      "sayim-sil": ["sayimiSil", "sayimiGeriAl", "silinenSayimlar"],
      "dosyadan-acilis": ["sayimDosyalari", "sayimDosyasiOnizle"],
      "mal-kabul-yaz": ["belgeAc (mal kabul)", "okutmalariYaz (mal kabul)", "belgeyiTamamla (mal kabul)", "tamamlamaOnizlemesi", "ayniBelgeNoluMalKabuller", "malKabulDosyalari", "malKabulDosyasiOnizle"],
      "cikis-yaz": ["belgeAc (çıkış)", "okutmalariYaz (çıkış)"],
      "cikis-tamamla": ["belgeyiTamamla (çıkış)"],
      "urun-yaz": ["urunOlustur", "urunArsivle", "urunGetir", "magazaKdvYaz"],
      fiyat: ["urunGuncelle (fiyat)", "topluOnizle", "topluUygula"],
      etiket: ["etiketOzeti", "etiketVerisi", "magazaIciKodVer"],
      "ice-aktarma": ["iceAktarmaOnizle", "iceAktarmaGecmisi"],
      "stok-adedi": ["urunBul (stok adedi)"],
      depolar: ["depolariListele"],
      "depo-yonet": ["depoKaydet", "depoArsivle", "depoGeriAl"],
      "depo-bolumleri": ["depoBolumleriniListele"],
      "bolumler-arasi": ["tasimaDepolari", "bolumdekiler", "esanlamliUrunler", "bolumTasimalari", "bolumTasimasininUrunleri"],
      "bolum-tasi": ["bolumTasi"],
      "sayim-topla": ["toplamaEkrani", "toplamaOnizle", "toplamayiYaz"],
      "bolum-sayimi": ["sayimBolumleriniYaz", "yenidenYokYaz"],
      "bolum-sayimi-onay": ["urunleriBastanSay", "urunleriSayimdanCikar"],
      "magaza-bolumleri": ["magazaBolumleriniListele", "bolumYerleri"],
      "bolum-adi-ekle": ["yeniBolumEkle", "yeniBolumEkle (sayarken)"],
      "bolum-yonet": ["bolumKaydet (Mağaza)", "bolumKaydet", "bolumleriEkle", "bolumArsivle", "bolumGeriAl"],
      "bolum-sec": ["okutmalariYaz (bölümle)", "okutmaBolumuDegistir"],
      "transfer-yaz": ["belgeAc (transfer)", "okutmalariYaz (transfer)", "belgeyiTamamla (transfer)", "tamamlamaOnizlemesi (transfer)"],
      "yer-sec": ["belgeAc (mal kabul, depo)", "belgeAc (sayım, depo)"],
      "depo-dagilimi": ["urunBul (dağılım)"],
      "son-yer": ["urunBul (son bilinen yer)"],
      "raf-notu-toplu": ["tasinacakRafNotlari", "sayimRafNotlari", "sayimRafNotunuDegistir", "rafNotlariniTasi"],
      "yer-duzelt": ["urunYeriYaz"],
    };
  }
});
