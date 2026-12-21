// Ayarlar › İşlem geçmişi › Daha eski kayıtlar, gerçek Postgres'te (docs/AYARLAR.md § 11): sunucu eylemi
// (src/server/actions/islem-gecmisi.ts) ve sorgusu (src/server/data/islem-gecmisi.ts). Tarih aralığının uçları kartın saat
// diliminde, şube kapsamı (şubesiz kayıt yalnız "Tümü"de), adını değiştiren hesabın bulunması, imleçte atlanan ya da iki
// kez gelen kayıt olmaması, tür süzgecinin kartın kuralıyla aynı sonucu vermesi, aramanın % ve _ kaçırması, roller (müdür
// ve personel reddedilir) ve yabancı para birimli şube. Oturum gerçek src/server/auth/dal.ts'le, çerezler taklit edilerek.
//
// ISLEM_GECMISI_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen
// kullanıcı): test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: ISLEM_GECMISI_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/islem-gecmisi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES, ONLINE_BRANCH_ID } from "../src/lib/branches";
import { activityActionLabel } from "../src/lib/import-labels";
import { ACTIVITY_KIND_IDS, activityKindOf, ESKI_SAYFA, eskiAralikGunleri, HESAPSIZ_ETIKET, islemCsvSatirlari } from "../src/lib/islem-gecmisi";
import { todayTR } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.ISLEM_GECMISI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_islem_gecmisi_${process.pid}`;
const SECRET = "islem-gecmisi-testi-icin-otuz-iki-karakterlik-anahtar-01";

/** Tarayıcının çerez kutusu: dal.ts cookies() ile bunu okur ve yazar */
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
}

type Key = "ali" | "mehmet" | "ayse" | "hasan";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager" | "staff"; branchId: string | null }> = {
  ali: { name: "Ali", email: "ali@ornek.com", role: "admin", branchId: null },
  mehmet: { name: "Mehmet", email: "mehmet@ornek.com", role: "manager", branchId: "tuzla" },
  ayse: { name: "Ayşe", email: "ayse@ornek.com", role: "staff", branchId: "marina" },
  // Adını sonradan değiştirecek hesap: eski kayıtlar "Hasan Yılmaz" adıyla yazılır
  hasan: { name: "Hasan Yılmaz", email: "hk@ornek.com", role: "staff", branchId: "tuzla" },
};

/** Kenya şubesi (yabancı para birimi; tests/helpers/para-altin-db.ts › KENYA ile aynı biçim): Ayarlar orada kapalı */
const NAIROBI = { id: "nairobi", name: "Nairobi", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 4, country: "KE", currency: "KES", businessType: "perakende" as const, locale: "en" as const, features: [] as string[] };

/** Tür süzgecinin denendiği işlem adları: her tür, ilk eşleşenin kazandığı adlar, Türkçe büyük harf, ilk aktarım */
const TUR_ADLARI = [
  "Fatura silindi",
  "Ürün silindi",
  "SİLİNDİ",
  "Karaoke oturumu bitirildi",
  "KULLANICI EKLENDİ",
  "Parola değiştirildi",
  "İki adımlı doğrulama açıldı",
  "SGK ayarları güncellendi",
  "Ayarlar güncellendi",
  "Paraşüt bağlantısı kuruldu",
  "PARAŞÜT",
  "Ödeme hatırlatıcısı eklendi",
  "Bildirim ayarı",
  "Satış fiyatı güncellendi",
  "Reçete değişti",
  "Kategori eklendi",
  "Fatura eklendi",
  "Hammadde eklendi",
  "POS aktarımı",
  "Satış kaydı",
  "Açık gün işaretlendi",
  "Stok sayımı kaydedildi",
  "Alınan miktar düzeltildi",
  "Gelir-gider eklendi",
  "Personel eklendi",
  "Yatırım eklendi",
  "Excel'den aktarım",
  "Yedek alındı",
  "ISIM",
  "İade",
];

describe("İşlem geçmişi › Daha eski kayıtlar: veritabanında", { skip: !SERVER_URL && "ISLEM_GECMISI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let scope: typeof import("../src/server/branch-scope");
  let islem: typeof import("../src/server/actions/islem-gecmisi");
  let ekranTipi: typeof import("../src/server/ekran-tipi");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;

  /** Kayıt (an mikrosaniyesiyle, UTC); kimliği döner */
  const kayit = async (at: string, action: string, o: { branchId?: string | null; userName?: string | null; userId?: number | null; detail?: string | null; via?: string | null } = {}) => {
    const [r] = await db
      .insert(s.activityLog)
      .values({ at: sql`${at}::timestamptz` as unknown as Date, action, branchId: o.branchId ?? null, userName: o.userName === undefined ? "Ali" : o.userName, userId: o.userId === undefined ? ids.ali : o.userId, detail: o.detail ?? null, via: o.via ?? null })
      .returning({ id: s.activityLog.id });
    return r.id;
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1" });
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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values(NAIROBI).onConflictDoNothing();
    for (const k of Object.keys(BASE) as Key[]) {
      const [row] = await db.insert(s.users).values({ ...BASE[k], passwordHash: "x" }).returning({ id: s.users.id });
      ids[k] = row.id;
    }
    dal = await import("../src/server/auth/dal");
    scope = await import("../src/server/branch-scope");
    islem = await import("../src/server/actions/islem-gecmisi");
    ekranTipi = await import("../src/server/ekran-tipi");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    reqHeaders = new Headers({ "next-action": "test" });
    await db.delete(s.activityLog);
  });

  const signIn = async (k: Key) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
  };

  type Girdi = Parameters<typeof import("../src/server/actions/islem-gecmisi").eskiIslemKayitlari>[0];
  /** Yönetici olarak, verilen şube kapsamında; başarısızsa testi düşürür */
  const oku = async (g: Girdi, kapsam = "hepsi") => {
    const r = await scope.withBranchScope(kapsam, () => islem.eskiIslemKayitlari(g));
    assert.ok(r.ok, `eylem başarısız: ${JSON.stringify(r)}`);
    return r.data;
  };
  const gun = (d: string, g: Omit<Girdi, "aralik" | "bas" | "bit"> = {}): Girdi => ({ aralik: "ozel", bas: d, bit: d, ...g });
  const kimlikler = (x: { kayitlar: { id: number }[] }) => x.kayitlar.map((k) => k.id);

  test("tarih aralığı kartın saat diliminde: günün ilk ve son mikrosaniyesi dahil, öncesi ve sonrası değil", async () => {
    await signIn("ali");
    const once = await kayit("2026-03-09T20:59:59.999999Z", "Fatura eklendi", { branchId: "tuzla" }); // 9 Mart 23:59:59,999999
    const ilk = await kayit("2026-03-09T21:00:00.000000Z", "Fatura eklendi", { branchId: "tuzla" }); // 10 Mart 00:00
    const son = await kayit("2026-03-10T20:59:59.999999Z", "Fatura eklendi", { branchId: "marina" }); // 10 Mart 23:59:59,999999
    const sonra = await kayit("2026-03-10T21:00:00.000000Z", "Fatura eklendi", { branchId: "marina" }); // 11 Mart 00:00
    const r = await oku(gun("2026-03-10"));
    assert.deepEqual(kimlikler(r), [son, ilk], "yalnız 10 Mart, yeniden eskiye");
    assert.deepEqual(r.aralik, { bas: "2026-03-10", bit: "2026-03-10" });
    assert.equal(r.sonraki, null);
    const iki = await oku({ aralik: "ozel", bas: "2026-03-09", bit: "2026-03-11" });
    assert.deepEqual(kimlikler(iki), [sonra, son, ilk, once], "üç gün: dördü de");
    // Hazır aralık bugünü kartın saatinde hesaplar; şimdi yazılan kayıt "bu hafta" ve "bu ay"da, "geçen ay"da değil
    const simdi = (await db.insert(s.activityLog).values({ action: "Ayarlar güncellendi", userName: "Ali", userId: ids.ali }).returning({ id: s.activityLog.id }))[0].id;
    for (const aralik of ["hafta", "ay"] as const) {
      const h = await oku({ aralik });
      assert.deepEqual(h.aralik, eskiAralikGunleri(aralik, todayTR()));
      assert.ok(kimlikler(h).includes(simdi), `${aralik}: bugünün kaydı var`);
    }
    assert.ok(!kimlikler(await oku({ aralik: "gecen-ay" })).includes(simdi), "geçen ay: bugünün kaydı yok");
  });

  test("şube kapsamı kartınki: şube seçiliyken yalnız o şubenin kayıtları, şubesiz kayıt yalnız Tümü'de", async () => {
    await signIn("ali");
    const tuzla = await kayit("2026-03-10T08:00:00Z", "Fatura eklendi", { branchId: "tuzla" });
    const marina = await kayit("2026-03-10T09:00:00Z", "Fatura eklendi", { branchId: "marina" });
    const sistem = await kayit("2026-03-10T10:00:00Z", "Yedek alındı", { branchId: null, userName: null, userId: null });
    const tumu = await oku(gun("2026-03-10"));
    assert.deepEqual(kimlikler(tumu), [sistem, marina, tuzla]);
    assert.deepEqual(kimlikler(await oku(gun("2026-03-10"), "tuzla")), [tuzla], "Tuzla: şubesiz kayıt yok");
    assert.deepEqual(kimlikler(await oku(gun("2026-03-10"), "marina")), [marina], "Marina: şubesiz kayıt yok");
    assert.deepEqual(kimlikler(await oku(gun("2026-03-10"), ONLINE_BRANCH_ID)), [], "kaydı olmayan şube boş");
    // Satırın şube etiketi ve CSV'nin şube sütunu
    const byId = new Map(tumu.kayitlar.map((k) => [k.id, k]));
    assert.equal(byId.get(tuzla)?.branch, "Tuzla");
    assert.equal(byId.get(tuzla)?.subeAdi, "Tuzla");
    assert.equal(byId.get(sistem)?.subeAdi, "İşletme geneli");
    assert.equal(byId.get(sistem)?.person.label, "Sistem");
    const [baslik, ...csv] = islemCsvSatirlari(tumu.kayitlar);
    assert.deepEqual(baslik, ["Tarih", "Kişi", "Şube", "İşlem", "Ayrıntı"]);
    assert.equal(csv.length, 3, "CSV yalnız yüklenen satırlar");
    assert.deepEqual(csv.map((r) => r[2]), ["İşletme geneli", "Marina", "Tuzla"]);
    // Şube seçiliyken satırda şube adı yazmaz (kartın kuralı), CSV'de yazar
    const t = await oku(gun("2026-03-10"), "tuzla");
    assert.equal(t.kayitlar[0].branch, null);
    assert.equal(islemCsvSatirlari(t.kayitlar)[1][2], "Tuzla");
  });

  test("adını değiştiren hesap: kişi süzgeci, bugünkü adı, eski adı ve e-postasıyla bulunur", async () => {
    await signIn("ali");
    const eski = [
      await kayit("2026-04-02T08:00:00Z", "Stok sayımı kaydedildi", { branchId: "tuzla", userName: "Hasan Yılmaz", userId: ids.hasan }),
      await kayit("2026-04-03T08:00:00Z", "Zayi eklendi", { branchId: "tuzla", userName: "Hasan Yılmaz", userId: ids.hasan }),
    ];
    await db.update(s.users).set({ name: "Hüseyin Kaya" }).where(eq(s.users.id, ids.hasan));
    const yeni = await kayit("2026-04-04T08:00:00Z", "Zayi eklendi", { branchId: "tuzla", userName: "Hüseyin Kaya", userId: ids.hasan });
    const baskasi = await kayit("2026-04-04T09:00:00Z", "Zayi eklendi", { branchId: "tuzla", userName: "Ali", userId: ids.ali });
    const sistem = await kayit("2026-04-04T10:00:00Z", "Yedek alındı", { userName: null, userId: null });
    const aralik = { aralik: "ozel" as const, bas: "2026-04-01", bit: "2026-04-30" };
    const hepsi = [yeni, ...eski].sort((x, y) => y - x);
    assert.deepEqual(kimlikler(await oku({ ...aralik, kisi: `hesap:${ids.hasan}` })), hepsi, "kişi süzgeci: eski adla yazılanlar dahil");
    assert.deepEqual(kimlikler(await oku({ ...aralik, ara: "hüseyin" })), hepsi, "bugünkü adıyla");
    assert.deepEqual(kimlikler(await oku({ ...aralik, ara: "HUSEYIN kaya" })), hepsi, "büyük harf ve aksansız");
    const eskiler = [...eski].sort((x, y) => y - x);
    assert.deepEqual(kimlikler(await oku({ ...aralik, ara: "Yılmaz" })), eskiler, "eski adıyla yalnız o adla yazılan kayıtlar");
    assert.deepEqual(kimlikler(await oku({ ...aralik, ara: "hasan yilmaz" })), eskiler);
    assert.deepEqual(kimlikler(await oku({ ...aralik, ara: "hk@ornek" })), hepsi, "e-postasıyla");
    assert.deepEqual(kimlikler(await oku({ ...aralik, kisi: "hesapsiz" })), [sistem], "hesabı olmayan kayıtlar");
    assert.deepEqual(kimlikler(await oku({ ...aralik, ara: "sistem" })), [sistem], "kayıttaki adı olmayan kayıt \"Sistem\" olarak");
    assert.ok(!kimlikler(await oku({ ...aralik, ara: "hüseyin" })).includes(baskasi));
    // Kişi seçicisi: bugünkü adlar, sonda hesapsızlar; yalnız ilk sayfada
    const ilk = await oku(aralik);
    assert.ok(ilk.kisiler?.some((k) => k.value === `hesap:${ids.hasan}` && k.label === "Hüseyin Kaya"), JSON.stringify(ilk.kisiler));
    assert.equal(ilk.kisiler?.at(-1)?.label, HESAPSIZ_ETIKET);
  });

  test("imleç: aynı anda ve aynı milisaniyede yazılan kayıtlar atlanmaz, iki kez gelmez", async () => {
    await signIn("ali");
    // 120 kayıt: 40'ı aynı anda, 40'ı aynı milisaniyenin farklı mikrosaniyelerinde, 40'ı ayrı saniyelerde; kimlik sırası
    // anın sırasıyla aynı değil (karışık yazılır)
    const anlar: string[] = [];
    for (let i = 0; i < 40; i++) anlar.push("2026-05-15T09:00:00.000000Z");
    for (let i = 0; i < 40; i++) anlar.push(`2026-05-15T10:00:00.123${String(i * 7 % 40).padStart(3, "0")}Z`);
    for (let i = 0; i < 40; i++) anlar.push(`2026-05-15T11:${String((i * 13) % 60).padStart(2, "0")}:00.000000Z`);
    const karisik = anlar.map((at, i) => ({ at, k: (i * 37) % anlar.length })).sort((x, y) => x.k - y.k);
    for (const [i, x] of karisik.entries()) await kayit(x.at, `Fatura eklendi ${i}`, { branchId: i % 2 ? "tuzla" : "marina" });
    const beklenen = (
      await db
        .select({ id: s.activityLog.id })
        .from(s.activityLog)
        .where(and(gte(s.activityLog.at, new Date("2026-05-14T21:00:00Z")), lt(s.activityLog.at, new Date("2026-05-15T21:00:00Z"))))
        .orderBy(desc(s.activityLog.at), desc(s.activityLog.id))
    ).map((r) => r.id);
    assert.equal(beklenen.length, 120);
    const gelen: number[] = [];
    const boylar: number[] = [];
    let imlec: string | null = null;
    for (let tur = 0; tur < 10; tur++) {
      const r: Awaited<ReturnType<typeof oku>> = await oku(gun("2026-05-15", { imlec }));
      boylar.push(r.kayitlar.length);
      gelen.push(...kimlikler(r));
      assert.equal("kisiler" in r, imlec === null, "kişi listesi yalnız ilk sayfada");
      imlec = r.sonraki;
      if (!imlec) break;
    }
    assert.deepEqual(boylar, [ESKI_SAYFA, ESKI_SAYFA, 20]);
    assert.deepEqual(gelen, beklenen, "sıra (an, kimlik) azalan; atlanan ve tekrar eden yok");
    assert.equal(new Set(gelen).size, 120);
    // Şube kapsamında da: Tuzla'nın 60 kaydı 50 + 10
    const tuzlaBeklenen = (
      await db
        .select({ id: s.activityLog.id })
        .from(s.activityLog)
        .where(eq(s.activityLog.branchId, "tuzla"))
        .orderBy(desc(s.activityLog.at), desc(s.activityLog.id))
    ).map((r) => r.id);
    const t1 = await oku(gun("2026-05-15"), "tuzla");
    const t2 = await oku(gun("2026-05-15", { imlec: t1.sonraki }), "tuzla");
    assert.equal(t2.sonraki, null);
    assert.deepEqual([...kimlikler(t1), ...kimlikler(t2)], tuzlaBeklenen);
    // Tam sayfa kadar kayıtta "daha var" denmez; bir fazlasında ikinci sayfa tek kayıt
    await db.delete(s.activityLog);
    for (let i = 0; i < ESKI_SAYFA; i++) await kayit(`2026-05-16T08:00:${String(i).padStart(2, "0")}.000000Z`, "Fatura eklendi");
    const elli = await oku(gun("2026-05-16"));
    assert.equal(elli.kayitlar.length, ESKI_SAYFA);
    assert.equal(elli.sonraki, null, "tam 50 kayıtta sonraki sayfa yok");
    const fazla = await kayit("2026-05-16T07:59:59.999999Z", "Fatura eklendi");
    const a1 = await oku(gun("2026-05-16"));
    assert.ok(a1.sonraki, "51 kayıtta ikinci sayfa var");
    const a2 = await oku(gun("2026-05-16", { imlec: a1.sonraki }));
    assert.deepEqual([kimlikler(a2), a2.sonraki], [[fazla], null]);
  });

  test("tür süzgeci kartın kuralıyla aynı sonucu verir (ilk eşleşen tür, Türkçe büyük harf, ilk aktarım)", async () => {
    await signIn("ali");
    const kimlik = new Map<number, string>();
    for (const [i, ad] of TUR_ADLARI.entries()) kimlik.set(await kayit(`2026-06-01T${String(8 + (i % 12)).padStart(2, "0")}:${String(i).padStart(2, "0")}:00Z`, ad), ad);
    const tumu = await oku(gun("2026-06-01"));
    assert.equal(tumu.kayitlar.length, TUR_ADLARI.length);
    for (const tur of ACTIVITY_KIND_IDS) {
      const r = await oku(gun("2026-06-01", { tur }));
      const gelen = kimlikler(r).sort((x, y) => x - y);
      const beklenen = [...kimlik].filter(([, ad]) => activityKindOf(activityActionLabel(ad)).kind === tur).map(([id]) => id).sort((x, y) => x - y);
      assert.deepEqual(gelen, beklenen, `${tur}: ${beklenen.map((id) => kimlik.get(id)).join(", ")}`);
    }
    // Her ad bir türe düşer: türlerin toplamı bütün kayıtlar
    let toplam = 0;
    for (const tur of ACTIVITY_KIND_IDS) toplam += (await oku(gun("2026-06-01", { tur }))).kayitlar.length;
    assert.equal(toplam, TUR_ADLARI.length);
    // İlk aktarım kartta "İlk veri aktarımı": arama o adla bulur
    const ilkAktarim = [...kimlik].find(([, ad]) => ad === "Excel'den aktarım")![0];
    assert.deepEqual(kimlikler(await oku(gun("2026-06-01", { ara: "ilk veri" }))), [ilkAktarim]);
    assert.equal(tumu.kayitlar.find((k) => k.id === ilkAktarim)?.action, "İlk veri aktarımı");
  });

  test("metin araması: % ve _ harf olarak aranır, sözcüklerin hepsi geçmeli, aksan ve büyük harf duyarsız", async () => {
    await signIn("ali");
    const yuzde = await kayit("2026-06-10T08:00:00Z", "Ürün güncellendi", { detail: "%50 indirim" });
    const elli = await kayit("2026-06-10T08:01:00Z", "Ürün güncellendi", { detail: "50 indirim" });
    const alt = await kayit("2026-06-10T08:02:00Z", "Ürün güncellendi", { detail: "a_b kodu" });
    const axb = await kayit("2026-06-10T08:03:00Z", "Ürün güncellendi", { detail: "axb kodu" });
    const ters = await kayit("2026-06-10T08:04:00Z", "Ürün güncellendi", { detail: "c\\d yolu" });
    const sut = await kayit("2026-06-10T08:05:00Z", "Hammadde güncellendi", { detail: "Süt fiyatı" });
    const kasa = await kayit("2026-06-10T08:06:00Z", "Kasa raporu", { userName: "AsilPOS (otomatik)", userId: null });
    const asistan = await kayit("2026-06-10T08:07:00Z", "Zayi eklendi", { via: "asistan" });
    const ara = (q: string) => oku(gun("2026-06-10", { ara: q })).then(kimlikler);
    assert.deepEqual(await ara("%50"), [yuzde], "% harf olarak");
    assert.deepEqual(await ara("%"), [yuzde]);
    assert.deepEqual((await ara("50")).sort(), [yuzde, elli].sort());
    assert.deepEqual(await ara("a_b"), [alt], "_ tek harf yerine geçmez");
    assert.deepEqual(await ara("_"), [alt]);
    assert.deepEqual(await ara("c\\d"), [ters], "ters bölü de kaçırılır");
    assert.ok(!(await ara("a_b")).includes(axb));
    for (const q of ["sut", "SÜT", "Süt", "süt fiyat", "FİYATI süt"]) assert.deepEqual(await ara(q), [sut], q);
    assert.deepEqual(await ara("süt kodu"), [], "sözcüklerin hepsi geçmeli");
    assert.deepEqual(await ara("asilpos otomatik"), [kasa], "kasanın eski adla yazılan satırı kartta görünen adıyla");
    assert.deepEqual(await ara("asistan"), [asistan], "aracı");
    assert.deepEqual(await ara("   "), (await oku(gun("2026-06-10"))).kayitlar.map((k) => k.id), "boş arama süzmez");
  });

  test("yalnız okur: kayıt silinmez, değişmez, işlem geçmişine satır yazılmaz", async () => {
    await signIn("ali");
    for (let i = 0; i < 5; i++) await kayit(`2026-07-01T0${i}:00:00Z`, "Fatura eklendi", { branchId: i % 2 ? "tuzla" : null });
    const ozet = async () => (await db.execute(sql`select count(*)::text || ':' || md5(string_agg(t::text, '|' order by t.id)) as h from activity_log t`)) as unknown as { h: string }[];
    const once = await ozet();
    await oku(gun("2026-07-01"));
    await oku(gun("2026-07-01", { ara: "fatura", tur: "fatura" }), "tuzla");
    await scope.withBranchScope("hepsi", () => islem.eskiIslemKayitlari({ aralik: "ozel", bas: "2025-01-01", bit: "2026-12-31" }));
    assert.deepEqual(await ozet(), once);
  });

  test("roller: müdür ve personel kendi ana ekranına yönlenir, veri almaz; oturumsuz girişe", async () => {
    await kayit("2026-03-10T08:00:00Z", "Fatura eklendi", { branchId: "tuzla" });
    for (const k of ["mehmet", "ayse", "hasan"] as const) {
      await signIn(k);
      let veri: unknown;
      await assert.rejects(
        scope.withBranchScope("tuzla", async () => (veri = await islem.eskiIslemKayitlari(gun("2026-03-10")))),
        (e: { message?: string; to?: string }) => e.message === "NEXT_REDIRECT" && typeof e.to === "string" && !e.to.startsWith("/panel/ayarlar"),
        `${k} reddedilir`,
      );
      assert.equal(veri, undefined, `${k}: veri dönmez`);
    }
    jar = new Jar();
    await assert.rejects(islem.eskiIslemKayitlari(gun("2026-03-10")), (e: { message?: string }) => e.message === "NEXT_REDIRECT", "oturumsuz");
    await signIn("ali");
    assert.equal((await oku(gun("2026-03-10"))).kayitlar.length, 1, "yönetici okur");
  });

  test("Ayarlar'ın kapalı olduğu şubede (yabancı para birimi) reddedilir", async () => {
    await signIn("ali");
    await kayit("2026-03-10T08:00:00Z", "Fatura eklendi", { branchId: "nairobi" });
    const r = await scope.withBranchScope("nairobi", () => islem.eskiIslemKayitlari(gun("2026-03-10")));
    const metin = await scope.withBranchScope("nairobi", () => ekranTipi.ekranKapaliHatasi("/panel/ayarlar"));
    assert.ok(metin, "Ayarlar Nairobi'de kapalı");
    assert.deepEqual(r, { ok: false, error: metin });
    // "Tümü"de yöneticinin bütün kayıtları (Nairobi'ninki dahil: kartın son 60 kaydı da öyle)
    assert.equal((await oku(gun("2026-03-10"))).kayitlar[0].subeAdi, "Nairobi");
  });

  test("geçersiz girdi kullanıcıya anlaşılır metinle döner", async () => {
    await signIn("ali");
    const hata = async (g: unknown) => {
      const r = await scope.withBranchScope("hepsi", () => islem.eskiIslemKayitlari(g as Girdi));
      assert.equal(r.ok, false, JSON.stringify(r));
      return (r as { error: string }).error;
    };
    assert.equal(await hata({ aralik: "yil" }), "Geçersiz aralık");
    assert.equal(await hata({ aralik: "ozel", bas: "2025-12-20", bit: "2026-12-21" }), "Aralık en çok 366 gün olabilir");
    assert.equal(await hata({ aralik: "ozel", bas: "2026-03-11", bit: "2026-03-10" }), "Başlangıç günü bitişten sonra olamaz");
    assert.equal(await hata({ aralik: "ozel", bas: null, bit: "2026-03-10" }), "Başlangıç ve bitiş gününü seçin");
    assert.equal(await hata({ aralik: "ozel", bas: "2026-02-30", bit: "2026-03-10" }), "Geçersiz tarih");
    assert.equal(await hata({ aralik: "ay", tur: "yok" }), "Geçersiz işlem türü");
    assert.equal(await hata({ aralik: "ay", kisi: "hesap:0" }), "Geçersiz kişi");
    assert.equal(await hata({ aralik: "ay", imlec: "2026-03-10T08:00:00Z~1" }), "Geçersiz sayfa");
    assert.equal(await hata({ aralik: "ay", imlec: "x'; drop table activity_log; --" }), "Geçersiz sayfa");
    assert.equal(await hata({ aralik: "ay", ara: "a".repeat(101) }), "Arama çok uzun");
    // 366 gün kabul
    assert.equal((await scope.withBranchScope("hepsi", () => islem.eskiIslemKayitlari({ aralik: "ozel", bas: "2025-12-21", bit: "2026-12-21" }))).ok, true);
  });
});
