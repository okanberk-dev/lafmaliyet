// Mağaza sayımının bitişi ve onayı (KP-48b; docs/MAGAZA-STOK.md › Bitiş ve onay ekranı), gerçek Postgres'te, sunucu
// eylemleri ve telefonun okutma ucuyla (oturum çerezi ve köken başlığıyla):
// - Bitir: okutan cihazlar kişi ve cihaz adıyla (telefonun bildirdiği ya da tarayıcısından), telefonun gönderimde bildirdiği
//   bekleyen (`kuyrukta`, isteğe bağlı; bozuksa gönderim geçer); başka telefonda bekleyen varsa "hâlâ okutuyor olabilir"
//   (uyarır, engellemez); sürüm tutmazsa "Belge değişti, yeniden yükleyin"; bitirince sayan rakam görmez;
// - fark listesi yalnız yetkiliye: süzgeçler (fark olan, sayılmayan, iki kez sayılmış olabilir, bilinmeyen barkod, kasada
//   yok, uygulanmayan), arama (joker karakter kaçar), sayfa; özet onayın işlem geçmişine yazdığıyla aynı;
// - onay: seçimsiz reddedilir; sürüm tutmazsa reddedilir; iki eşzamanlı onay tek sonuç; Sıfırla ile onay, kasa uyguladı,
//   uygulanmayan satır ve neden, "Kasa uyguladı: geri çekilemez";
// - saymaya devam, geri çekme ve iptal: nedeni zorunlu, nedeni durumda görünür; başka şubenin belgesi ve kafe şubesi yok;
// - kör sayım değerle: kasanın beklenen ve fark sayıları veritabanındayken personelin Bitir, durum ve telefon yanıtlarında yok;
// - farkın para değeri (KP-24b): yalnız yöneticide ve doğru (eksik, fazla, net, sıfırlanacak, maliyetsiz; bütün belgeden);
//   Nairobi müdürünün yanıtında değer ve maliyet anahtarı yok, sorgusu alis_maliyeti'ni okumaz; onay ve işlem geçmişi para
//   yazmaz; uygulanmış sayımda da bugünkü maliyetle; Türk lirası mağaza ve KES mağaza.
// - açılış sayımı olmayan ilk sayım: uygulanmış sayım yokken uyarılır (sayan açarken, yetkili sayarken ve onaylarken);
//   yetkili onaylanmamış, tam, Mağaza'daki sayımı açılış sayımına çevirir (okutma ve fark kalır, sürüm artar, dosyadan yükleme
//   açılır, kasaya açılış sayımı diye gider); bölüm ve depo sayımı çevrilmez; uygulanmış sayımdan sonra uyarı da çevirme de yok.
// - deneme kipinde uygulanan sayım açılışı tüketmez ve çevrilmez; geri çekilmiş açılış sayımının geç "uygulandı"sından sonra
//   onaylanan ikinci açılış sayımı düz sayıma döner, yetkili yeniden onaylar.
// Kafenin çıktısının (Tuzla, Marina, Tümü) aynı kaldığı tests/stok-belgesi-sabit-db.test.ts'te.
//
// MAGAZA_SAYIM_ONAY_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-sayim-onay-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { cozHata } from "../src/lib/dil/hata";
import { BELGE_DEGISTI, cihazEtiketi, geridekiCihazlar, sayimEylemHatasi } from "../src/lib/perakende/sayim-onay";
import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { kasaGonderimi } from "../src/lib/perakende/stok-kasa";
import { KOR_SAYIM_YASAK_ANAHTARLAR } from "../src/lib/perakende/sayim-ucu";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

const SERVER_URL = process.env.MAGAZA_SAYIM_ONAY_TEST_DATABASE_URL;
const DB_NAME = `lm_magaza_sayim_onay_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const BASE = `https://${HOST}`;
const KASA = "KASA-0001-onay";
/** Kasanın ayırt edici sayıları: personelin hiçbir yanıtında geçmez */
const BEKLENEN_BEJ = 7919;
const BEKLENEN_PERDE = 6007;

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
type Yol = { GET?: (r: Request) => Promise<Response>; POST?: (r: Request) => Promise<Response> };

function anahtarlar(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) anahtarlar(x, out);
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      anahtarlar(x, out);
    }
  return out;
}

describe("mağaza sayımının bitişi ve onayı, veritabanında", { skip: !SERVER_URL && "MAGAZA_SAYIM_ONAY_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let eylem: typeof import("../src/server/actions/stok-belgesi");
  let acma: typeof import("../src/server/actions/magaza-sayim");
  let olaylarRoute: Yol;
  let belgeRoute: Yol;
  const jar = new Jar();
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "personel2" | "mombasaMuduru", Kisi>;
  const urun = { bej: 0, gri: 0, perde: 0, yastik: 0 };
  let sayim = 0;
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  /** Alış maliyetleri (alt birimde): bej girilmiş, gri girilmemiş, yastık (kasada yok) girilmiş, sayılmayan girilmiş */
  const MALIYET = { bej: 2_100_00, yastik: 9_999_00, sayilmayan: 500_00 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "magaza-sayim-onay-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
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
      // Türk lirası mağaza (farkın değeri Türk lirasıyla)
      { id: "kadikoy", name: "Kadıköy", sortOrder: 6, ...MAGAZA, country: "TR", currency: "TRY", locale: "tr" as const },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", ASIL, "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.personel2 = await u("Kamau", "kamau@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    session = await import("../src/server/auth/session");
    const k = await import("../src/server/perakende/katalog");
    const yeni = async (ad: string, barkod: string) => (await k.urunOlustur(kisi.ana, "nairobi", { ad, barkod, kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 })).urun.id;
    urun.bej = await yeni("Duvet Cover Beige", "8680000000013");
    urun.gri = await yeni("Duvet Cover Grey", "8680000000020");
    urun.perde = await yeni("Curtain 50% Linen", "8680000000037");
    urun.yastik = await yeni("Pillow", "8680000000044");
    b = await import("../src/server/perakende/stok-belgesi");
    eylem = await import("../src/server/actions/stok-belgesi");
    acma = await import("../src/server/actions/magaza-sayim");
    olaylarRoute = await import("../src/app/api/magaza/sayim/olaylar/route");
    belgeRoute = await import("../src/app/api/magaza/sayim/belge/route");
    const url2 = new URL(process.env.DATABASE_URL!);
    gunlukluIstemci = postgres(url2.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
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
  const cagir = async (route: Yol, yontem: "GET" | "POST", yol: string, o: { sorgu?: Record<string, string>; govde?: unknown; basliklar?: Record<string, string> } = {}) => {
    const u = new URL(`${BASE}${yol}`);
    for (const [k, v] of Object.entries(o.sorgu ?? {})) u.searchParams.set(k, v);
    const basliklar: Record<string, string> = { host: HOST, ...(yontem === "POST" ? { origin: BASE, "content-type": "application/json" } : {}), ...o.basliklar };
    const r = await route[yontem]!(new Request(u.href, { method: yontem, headers: basliklar, ...(o.govde !== undefined ? { body: JSON.stringify(o.govde) } : {}) }));
    const metin = await r.text();
    return { durum: r.status, govde: metin ? (JSON.parse(metin) as Record<string, unknown>) : null };
  };
  const simdi = () => new Date().toISOString();
  // Kimlik sıradan üretilir: rastgele UUID'nin rakamları arada bir kasanın sayısına denk geliyor, korMu onu sızıntı sanıyordu
  let olaySirasi = 0;
  const olayKimligi = () => `00000000-0000-4000-8000-${String(++olaySirasi).padStart(12, "0")}`;
  const olay = (barkod: string, bolum: string | null = null, adet = 1) => ({ id: olayKimligi(), barkod, adet, geriAlinan: null, bolum, zaman: simdi() });
  /** Telefonun gönderimi (oturumdaki kişiyle) */
  const gonder = (k: Kisi, belge: number, cihaz: string, olaylar: unknown[], ek: Record<string, unknown> = {}, basliklar?: Record<string, string>) =>
    cagir(olaylarRoute, "POST", "/api/magaza/sayim/olaylar", { govde: { v: 1, sube: "nairobi", belge, kisi: k.id, cihaz, cihazAdi: null, gonderim: simdi(), olaylar, ...ek }, basliklar });
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const korMu = (v: unknown, ad: string) => {
    const k = anahtarlar(v);
    for (const yasak of KOR_SAYIM_YASAK_ANAHTARLAR) assert.equal(k.has(yasak), false, `${ad}: ${yasak}`);
    const metin = JSON.stringify(v);
    for (const n of [BEKLENEN_BEJ, BEKLENEN_PERDE, BEKLENEN_BEJ - 2]) assert.equal(metin.includes(String(n)), false, `${ad}: kasanın sayısı ${n}`);
  };
  const hataKodu = (r: { ok: boolean; error?: string }) => (r.ok ? "ok" : sayimEylemHatasi(r.error ?? "").kod);
  const TELEFON_A = "tel-otieno-0000000000a1";
  const TELEFON_B = "tel-wanjiru-000000000b2";
  const TELEFON_C = "tel-kamau-00000000000c3";

  test("Bitir: cihazlar kişi ve cihaz adıyla, telefonun bildirdiği bekleyen; geride kalan uyarısı; sürüm tutmazsa reddedilir", async () => {
    await oturum(kisi.personel);
    const ac = await acma.magazaSayimiAc("nairobi", { kapsam: "tam" });
    assert.ok(ac.ok);
    sayim = ac.id;
    // Personelin telefonu: modelini tarayıcı söyler; kuyruğu boş
    const ua = { "user-agent": "Mozilla/5.0 (Linux; Android 11; TC21 Build/RKQ1.210614.002) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36" };
    const a = await gonder(kisi.personel, sayim, TELEFON_A, [olay("8680000000013", "Raf 1"), olay("8680000000020", "Raf 2"), olay("9999999999999")], { kuyrukta: 0 }, ua);
    assert.equal(a.durum, 200);
    // Müdürün telefonu: adı kendi bildirir, kuyruğunda 7 okutma kaldı; aynı rafta aynı ürünü saydı (iki kez sayılmış olabilir)
    await oturum(kisi.mudur);
    assert.equal((await gonder(kisi.mudur, sayim, TELEFON_B, [olay("8680000000013", " raf  1 ")], { kuyrukta: 7, cihazAdi: "SM-A515F" })).durum, 200);
    // Eski telefon alanı göndermez, bozuk değer gönderimi düşürmez (yok sayılır)
    await oturum(kisi.personel2);
    assert.equal((await gonder(kisi.personel2, sayim, TELEFON_C, [olay("8680000000044")], { kuyrukta: "çok" })).durum, 200);

    await oturum(kisi.personel);
    const r = await eylem.stokSayimCihazlari(sayim, "nairobi");
    assert.ok(r.ok, !r.ok ? r.error : "");
    korMu(r.data, "Bitir'in cihaz listesi (personel)");
    const by = new Map(r.data.cihazlar.map((c) => [c.cihaz, c]));
    assert.deepEqual([by.get(TELEFON_A)?.kisi, by.get(TELEFON_A)?.cihazAdi, by.get(TELEFON_A)?.kuyrukta, by.get(TELEFON_A)?.okutma], ["Otieno", "TC21", 0, 3]);
    assert.deepEqual([by.get(TELEFON_B)?.kisi, by.get(TELEFON_B)?.cihazAdi, by.get(TELEFON_B)?.kuyrukta], ["Wanjiru", "SM-A515F", 7]);
    assert.deepEqual([by.get(TELEFON_C)?.kisi, by.get(TELEFON_C)?.kuyrukta], ["Kamau", null]);
    // Personelin gözünden: müdürün telefonunda bekleyen var, Kamau az önce okuttu; kendisi sayılmaz
    const g = geridekiCihazlar(r.data.cihazlar, { cihaz: TELEFON_A, kisiId: kisi.personel.id, simdi: r.data.simdi });
    assert.deepEqual(g.map((x) => [x.kisi, x.neden]).sort(), [
      ["Kamau", "yeni"],
      ["Wanjiru", "bekleyen"],
    ]);
    // Müdür kuyruğunu boşalttı: bekleyen 0, cihaz adı korunur (adsız gönderim silmez)
    await oturum(kisi.mudur);
    assert.equal((await gonder(kisi.mudur, sayim, TELEFON_B, [olay("8680000000037")], { kuyrukta: 0 })).durum, 200);
    const t = (await db.select().from(s.magazaStokCihazlari).where(and(eq(s.magazaStokCihazlari.belgeId, sayim), eq(s.magazaStokCihazlari.cihaz, TELEFON_B))))[0];
    assert.deepEqual([t.kuyrukta, t.cihazAdi, t.kisiAdi], [0, "SM-A515F", "Wanjiru"]);

    // Sürüm tutmazsa reddedilir, belge değişmez; tutarsa kasaya gider
    await oturum(kisi.personel);
    const surum = (await belgeOku(sayim)).surum;
    const eski = await eylem.stokSayiminiBitir(sayim, surum - 1);
    assert.deepEqual([eski.ok, !eski.ok && eski.error], [false, cozHata(BELGE_DEGISTI, "en")]);
    assert.equal((await belgeOku(sayim)).durum, "sayiliyor");
    const bit = await eylem.stokSayiminiBitir(sayim, surum);
    assert.ok(bit.ok, !bit.ok ? bit.error : "");
    assert.equal(bit.data.durum, "kasada");
    assert.ok(bit.data.surum > surum, "bitiş yeni sürüm");
    korMu(bit.data, "Bitir'in yanıtı");
    assert.equal(hataKodu(await eylem.stokSayiminiBitir(sayim, bit.data.surum)), "zaten_bitti");
  });

  test("fark listesi yalnız yetkiliye: süzgeçler, iki kez, bilinmeyen, arama ve sayfa; başka şube ve kafe şubesi yok", async () => {
    const bel = await belgeOku(sayim);
    // Kasanın sonucu: bej 2 sayıldı, beklenen 7919; gri 1 sayıldı, beklenen 0 (fazla); perde 1 = 1; yastık kasada yok;
    // sayılmayan bir ürün (kasa kataloğundan) beklenen 6007
    const sayilmayan = (await (await import("../src/server/perakende/katalog")).urunOlustur(kisi.ana, "nairobi", { ad: "Throw Blanket", barkod: "8680000000051", kategoriYolu: "Living", fiyat: 100_00 })).urun.id;
    await b.kasaSonucuYaz(
      "nairobi",
      {
        belge: sayim,
        surum: bel.surum,
        kasa: KASA,
        egitim: false,
        satirlar: [
          [urun.bej, BEKLENEN_BEJ, 2 - BEKLENEN_BEJ, 0],
          [urun.gri, 0, 1, 1],
          [urun.perde, 1, 0, 0],
          [urun.yastik, 0, 1, 0],
        ],
        sayilmayanlar: [[sayilmayan, BEKLENEN_PERDE]],
        kasadaYok: [urun.yastik],
        disarida: 0,
      },
      db,
    );
    assert.equal((await belgeOku(sayim)).durum, "incelemede");
    // Personel göremez
    await assert.rejects(b.farkListesi(kisi.personel, sayim, "nairobi", {}, db), /yalnız yönetici ve müdür/);
    const hepsi = await b.farkListesi(kisi.mudur, sayim, "nairobi", {}, db);
    assert.equal(hepsi.toplam, 5);
    assert.deepEqual(hepsi.sayilar, { hepsi: 5, fark: 2, sayilmayan: 1, iki_kez: 1, bilinmeyen: 1, kasada_yok: 1, uygulanmadi: 0 });
    assert.deepEqual([hepsi.ozet.farkOlan, hepsi.ozet.eksik, hepsi.ozet.fazla, hepsi.ozet.sayilmayan, hepsi.ozet.sayilmayanBeklenen], [2, BEKLENEN_BEJ - 2, 1, 1, BEKLENEN_PERDE]);
    assert.deepEqual(
      hepsi.satirlar.map((x) => x.ad),
      ["Curtain 50% Linen", "Duvet Cover Beige", "Duvet Cover Grey", "Pillow", "Throw Blanket"],
    );
    const bej = hepsi.satirlar.find((x) => x.urunId === urun.bej)!;
    assert.deepEqual([bej.sayilan, bej.beklenen, bej.fark, bej.ikiKez, bej.barkod], [2, BEKLENEN_BEJ, 2 - BEKLENEN_BEJ, true, "8680000000013"]);
    // Süzgeçler
    const ad = async (suzgec: Parameters<typeof b.farkListesi>[3]) => (await b.farkListesi(kisi.mudur, sayim, "nairobi", suzgec, db)).satirlar.map((x) => x.ad);
    assert.deepEqual(await ad({ suzgec: "fark" }), ["Duvet Cover Beige", "Duvet Cover Grey"], "fark olan: büyük fark önce; kasada yok girmez");
    assert.deepEqual(await ad({ suzgec: "sayilmayan" }), ["Throw Blanket"]);
    assert.deepEqual(await ad({ suzgec: "iki_kez" }), ["Duvet Cover Beige"]);
    assert.deepEqual(await ad({ suzgec: "kasada_yok" }), ["Pillow"]);
    const bil = await b.farkListesi(kisi.mudur, sayim, "nairobi", { suzgec: "bilinmeyen" }, db);
    assert.deepEqual(bil.bilinmeyenler, [{ barkod: "9999999999999", sayilan: 1, okutma: 1 }]);
    // Arama: ad, barkod; "%" joker değil
    assert.deepEqual(await ad({ ara: "grey" }), ["Duvet Cover Grey"]);
    assert.deepEqual(await ad({ ara: "0000037" }), ["Curtain 50% Linen"]);
    assert.deepEqual(await ad({ ara: "50%" }), ["Curtain 50% Linen"]);
    assert.deepEqual(await ad({ ara: "%" }), ["Curtain 50% Linen"]);
    assert.deepEqual(await ad({ suzgec: "fark", ara: "grey" }), ["Duvet Cover Grey"]);
    // Ad araması Ürünler'in kuralıyla: harf katlaması
    assert.deepEqual(await ad({ ara: "gréy DUVET" }), ["Duvet Cover Grey"]);
    // Sayfa
    const s2 = await b.farkListesi(kisi.mudur, sayim, "nairobi", { boy: 2, sayfa: 2 }, db);
    assert.deepEqual([s2.toplam, s2.satirlar.map((x) => x.ad)], [5, ["Duvet Cover Grey", "Pillow"]]);
    // Başka şubenin müdürü ve kafe şubesi: belge yok
    await assert.rejects(b.farkListesi(kisi.mombasaMuduru, sayim, "nairobi", {}, db), /Belge bulunamadı|yalnız kendi şubenizde/);
    await assert.rejects(b.farkListesi(kisi.ana, sayim, "tuzla", {}, db), /Belge bulunamadı/);
    await assert.rejects(b.sayimCihazlari(kisi.ana, sayim, "marina", db), /Belge bulunamadı/);
    await oturum(kisi.mombasaMuduru);
    assert.equal(hataKodu(await eylem.stokSayimCihazlari(sayim, "nairobi")), "belge_yok");
  });

  test("farkın değeri yalnız yöneticide: eksik, fazla, net, sıfırlanacak ve maliyetsiz doğru; müdürün yanıtında ve sorgusunda maliyet yok", async () => {
    const pu = s.perakendeUrunler;
    const sayilmayan = (await db.select({ id: pu.id }).from(pu).where(eq(pu.barkod, "8680000000051")))[0].id;
    await db.update(pu).set({ alisMaliyeti: MALIYET.bej }).where(eq(pu.id, urun.bej));
    await db.update(pu).set({ alisMaliyeti: MALIYET.yastik }).where(eq(pu.id, urun.yastik));
    await db.update(pu).set({ alisMaliyeti: MALIYET.sayilmayan }).where(eq(pu.id, sayilmayan));
    // Yönetici: bej 7.917 eksik × 2.100; gri 1 fazla, maliyeti yok (maliyetsiz); perde fark 0; yastık kasada yok (değere
    // girmez); sayılmayan 6.007 × 500 (yalnız Sıfırla seçilirse)
    gunluk.length = 0;
    const yon = await b.farkListesi(kisi.ana, sayim, "nairobi", {}, gunlukluDb);
    assert.ok(
      gunluk.some((q) => /"alis_maliyeti"/.test(q)),
      "yöneticinin sorgusu alış maliyetini okur",
    );
    const eksik = (BEKLENEN_BEJ - 2) * MALIYET.bej;
    assert.deepEqual(yon.ozet.deger, { eksik, fazla: 0, net: -eksik, maliyetsiz: 1, sifirlanacak: BEKLENEN_PERDE * MALIYET.sayilmayan, sifirlanacakMaliyetsiz: 0, yonler: {
      eksik: { urun: 1, adet: BEKLENEN_BEJ - 2, maliyetsizUrun: 0, maliyetsizAdet: 0 },
      fazla: { urun: 1, adet: 1, maliyetsizUrun: 1, maliyetsizAdet: 1 },
      sifirlanacak: { urun: 1, adet: BEKLENEN_PERDE, maliyetsizUrun: 0, maliyetsizAdet: 0 },
    } });
    const d = new Map(yon.satirlar.map((x) => [x.ad, x.deger]));
    assert.deepEqual(Object.fromEntries(d), {
      "Curtain 50% Linen": { tur: "tutar", tutar: 0 },
      "Duvet Cover Beige": { tur: "tutar", tutar: -eksik },
      "Duvet Cover Grey": { tur: "maliyetsiz" },
      Pillow: { tur: "yok" },
      "Throw Blanket": { tur: "yok" },
    });
    assert.doesNotMatch(JSON.stringify(yon), /alisMaliyeti|"maliyet"/, "yöneticide de maliyetin kendisi yanıtta yok");
    // Özetin değeri bütün belgeden: ikinci sayfada ve süzgeçte de aynı
    const s2 = await b.farkListesi(kisi.ana, sayim, "nairobi", { boy: 2, sayfa: 3 }, db);
    assert.deepEqual([s2.satirlar.map((x) => x.ad), s2.ozet.deger], [["Throw Blanket"], yon.ozet.deger]);
    assert.deepEqual((await b.farkListesi(kisi.ana, sayim, "nairobi", { suzgec: "kasada_yok" }, db)).ozet.deger, yon.ozet.deger);
    const bil = await b.farkListesi(kisi.ana, sayim, "nairobi", { suzgec: "bilinmeyen" }, db);
    assert.deepEqual(bil.ozet.deger, yon.ozet.deger);
    // Nairobi müdürü: aynı belge, değer ve maliyet anahtarı yok, sorgusu alış maliyetini okumaz
    gunluk.length = 0;
    const mudur = await b.farkListesi(kisi.mudur, sayim, "nairobi", {}, gunlukluDb);
    assert.ok(
      gunluk.some((q) => /"magaza_stok_belge_satirlari"/.test(q)),
      "müdürün sorgusu belgenin satırlarını okur",
    );
    assert.deepEqual(
      gunluk.filter((q) => /alis_maliyeti/.test(q)),
      [],
      "müdürün sorgusu alış maliyetini okumaz",
    );
    assert.equal("deger" in mudur.ozet, false);
    for (const x of mudur.satirlar) assert.equal("deger" in x, false, x.ad);
    assert.doesNotMatch(JSON.stringify(mudur), /deger|tutar|maliyet/i, "müdürün yanıtında değer ya da maliyet izi yok");
    assert.equal(JSON.stringify(mudur).includes(String(eksik)), false, "müdürün yanıtında tutar yok");
    // Müdürün yanıtı yöneticininkinin değersiz hali (başka hiçbir alan değişmez)
    const { deger: _d, ...yonOzet } = yon.ozet;
    assert.deepEqual(mudur.ozet, yonOzet);
    assert.deepEqual(
      mudur.satirlar,
      yon.satirlar.map(({ deger: _x, ...x }) => x),
    );
    // Personel fark listesini hiç çağıramaz (kör sayım)
    await assert.rejects(b.farkListesi(kisi.personel, sayim, "nairobi", {}, db), /yalnız yönetici ve müdür/);
  });

  test("farkın değeri Türk lirası mağazada: alt birimde aynı kural (kuruş)", async () => {
    const k = await import("../src/server/perakende/katalog");
    const yeni = async (ad: string, barkod: string, alisMaliyeti?: number) =>
      (await k.urunOlustur(kisi.ana, "kadikoy", { ad, barkod, kategoriYolu: "Yatak Odası", fiyat: 100_00, ...(alisMaliyeti != null ? { alisMaliyeti } : {}) }, db)).urun.id;
    const nevresim = await yeni("Nevresim", "8690000000012", 1_234_56);
    const havlu = await yeni("Havlu", "8690000000029", 45_50);
    const yastik = await yeni("Yastık", "8690000000036");
    const b0 = s.magazaStokBelgeleri;
    const an = new Date();
    const [{ id }] = await db
      .insert(b0)
      .values({ branchId: "kadikoy", tur: "sayim", durum: "incelemede", surum: 900_001, kapsam: "tam", egitim: false, bittiAt: an, sonucAt: an, acildiAt: new Date(an.getTime() - 3_600_000) })
      .returning({ id: b0.id });
    await db.insert(s.magazaStokBelgeSatirlari).values([
      { belgeId: id, urunId: nevresim, sayilan: 1, beklenen: 4, fark: -3 },
      { belgeId: id, urunId: havlu, sayilan: 7, beklenen: 4, fark: 3 },
      { belgeId: id, urunId: yastik, sayilan: 0, beklenen: 2, sayilmadi: true },
    ]);
    const yon = await b.farkListesi(kisi.ana, id, "kadikoy", {}, db);
    assert.deepEqual(yon.ozet.deger, { eksik: 3 * 1_234_56, fazla: 3 * 45_50, net: 3 * 45_50 - 3 * 1_234_56, maliyetsiz: 0, sifirlanacak: 0, sifirlanacakMaliyetsiz: 1, yonler: {
      eksik: { urun: 1, adet: 3, maliyetsizUrun: 0, maliyetsizAdet: 0 },
      fazla: { urun: 1, adet: 3, maliyetsizUrun: 0, maliyetsizAdet: 0 },
      sifirlanacak: { urun: 1, adet: 2, maliyetsizUrun: 1, maliyetsizAdet: 2 },
    } });
    // Başka mağazanın müdürü bu belgeyi göremez
    await assert.rejects(b.farkListesi(kisi.mudur, id, "kadikoy", {}, db), /Belge bulunamadı|yalnız kendi şubenizde/);
    await db.delete(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id));
    await db.delete(b0).where(eq(b0.id, id));
  });

  test("kör sayım değerle: kasanın sayıları veritabanındayken personelin durum, Bitir ve telefon yanıtlarında yok", async () => {
    await oturum(kisi.personel);
    const sonra = await b.sayimSonrasi(kisi.personel, sayim, "nairobi", db);
    assert.equal(sonra.durum, "incelemede");
    assert.equal("yetkili" in sonra, false, "sayanın durumunda yetkili alanı yok");
    korMu(sonra, "durum (personel)");
    const c = await eylem.stokSayimCihazlari(sayim, "nairobi");
    assert.ok(c.ok);
    korMu(c.data, "Bitir'in cihaz listesi (incelemede)");
    const ekran = await cagir(belgeRoute, "GET", "/api/magaza/sayim/belge", { sorgu: { sube: "nairobi", belge: String(sayim), cihaz: TELEFON_A } });
    assert.equal(ekran.durum, 200);
    korMu(ekran.govde, "telefonun ekran verisi (incelemede)");
    // Yetkili görür
    const y = await b.sayimSonrasi(kisi.mudur, sayim, "nairobi", db);
    assert.deepEqual([y.yetkili?.egitim, y.yetkili?.uygulanmayan, y.yetkili?.kasaBekliyor], [false, 0, null]);
  });

  test("onay: seçimsiz ve eski sürümle reddedilir; iki eşzamanlı onay tek sonuç; Sıfırla, kasa uyguladı, geri çekilemez", async () => {
    await oturum(kisi.mudur);
    const surum = (await belgeOku(sayim)).surum;
    assert.equal(hataKodu(await eylem.stokSayiminiOnayla(sayim, { surum })), "karar_yok");
    assert.equal(hataKodu(await eylem.stokSayiminiOnayla(sayim, { sayilmayanlar: "sifirla", surum: surum + 5 })), "belge_degisti");
    assert.equal((await belgeOku(sayim)).durum, "incelemede");
    // Personel onaylayamaz (sunucu reddeder: kapı yönlendirir ya da hata döner)
    await oturum(kisi.personel);
    await assert.rejects(b.sayimiOnayla(kisi.personel, sayim, { sayilmayanlar: "sifirla", surum }, db), /yalnız yönetici ve müdür/);
    // İki yetkili aynı anda: biri onaylar, öbürü "Belge değişti" ya da "zaten onaylandı"
    const girdi = await bakilmisOnay(b, kisi.mudur, sayim, "sifirla", db);
    const [r1, r2] = await Promise.allSettled([b.sayimiOnayla(kisi.mudur, sayim, girdi, db), b.sayimiOnayla(kisi.ana, sayim, girdi, db)]);
    const tamam = [r1, r2].filter((x) => x.status === "fulfilled");
    const red = [r1, r2].filter((x): x is PromiseRejectedResult => x.status === "rejected");
    assert.equal(tamam.length, 1, "tek onay");
    assert.match(red[0].reason.message, /Belge değişti|zaten onaylandı/);
    const on = await belgeOku(sayim);
    assert.deepEqual([on.durum, on.sayilmayanlar], ["onaylandi", "sifirla"]);
    assert.equal((await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Stok sayımı onaylandı"))).length, 1);
    const kayit = (await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Stok sayımı onaylandı")).orderBy(desc(s.activityLog.id)))[0];
    // Ekranın özeti ile kaydın yazdığı aynı: 2 satırda fark, sıfırlanacak 1 ürün
    assert.match(kayit.detail ?? "", /2 satırda fark \(net \+1, -\d+\); sayılmayanlar sıfırlanacak \(1 ürün\)/);
    // Onay ve işlem geçmişi para yazmaz (geçmiş müdüre de açık): tutar, para birimi ve maliyet yok
    assert.doesNotMatch(kayit.detail ?? "", /KES|₺|maliyet|değer|tutar/i);
    for (const n of [(BEKLENEN_BEJ - 2) * MALIYET.bej, BEKLENEN_PERDE * MALIYET.sayilmayan]) assert.equal((kayit.detail ?? "").includes(String(n)), false, `kayıtta ${n}`);
    assert.deepEqual(Object.keys(on).filter((x) => /maliyet|deger/i.test(x)), [], "belgeye para yazılmaz");
    // Kasa uyguladı (gri uygulanmadı: kasada karşılığı yok); geri çekilemez
    await b.kasaUygulandiYaz("nairobi", { belge: sayim, surum: on.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [[urun.bej, 2]], uygulanmayan: [[urun.gri, "urun_yok"]] }, db);
    assert.equal((await belgeOku(sayim)).durum, "uygulandi");
    await oturum(kisi.mudur);
    assert.equal(hataKodu(await eylem.stokBelgesiniGeriCek(sayim, "Fark hatalı", on.surum)), "uygulandi");
    const y = await b.sayimSonrasi(kisi.mudur, sayim, "nairobi", db);
    assert.deepEqual([y.durum, y.yetkili?.uygulanmayan, !!y.uygulandi, y.onaylayan], ["uygulandi", 1, true, (await belgeOku(sayim)).onaylayanAdi]);
    // Uygulanmış sayımda değer bugünkü maliyetle: maliyet değişince değer de değişir (göç yok, eski değer saklanmaz)
    await db.update(s.perakendeUrunler).set({ alisMaliyeti: 1_000_00 }).where(eq(s.perakendeUrunler.id, urun.bej));
    const bugun = await b.farkListesi(kisi.ana, sayim, "nairobi", {}, db);
    assert.equal(bugun.ozet.deger?.eksik, (BEKLENEN_BEJ - 2) * 1_000_00);
    assert.equal("deger" in (await b.farkListesi(kisi.mudur, sayim, "nairobi", {}, db)).ozet, false);
    const uyg = await b.farkListesi(kisi.mudur, sayim, "nairobi", { suzgec: "uygulanmadi" }, db);
    assert.deepEqual(
      uyg.satirlar.map((x) => [x.ad, x.uygulanmadi]),
      [["Duvet Cover Grey", "urun_yok"]],
    );
  });

  test("saymaya devam, geri çekme ve iptal: sürümle, nedeni zorunlu, nedeni durumda; başka şubenin müdürü yapamaz", async () => {
    // Yeni sayım: bitir, saymaya devam, yeniden bitir, kasa sonucu, onay (sayılmayan yok: Değiştirme), geri çek
    await oturum(kisi.personel);
    const ac = await acma.magazaSayimiAc("nairobi", { kapsam: "tam" });
    assert.ok(ac.ok);
    const id = ac.id;
    assert.equal((await gonder(kisi.personel, id, TELEFON_A, [olay("8680000000013")])).durum, 200);
    const bit = await eylem.stokSayiminiBitir(id, (await belgeOku(id)).surum);
    assert.ok(bit.ok);
    // Personel saymaya devam edemez (yetkili işi)
    await assert.rejects(b.saymayaDevam(kisi.personel, id, db, bit.data.surum), /yalnız yönetici ve müdür/);
    await oturum(kisi.mudur);
    assert.equal(hataKodu(await eylem.stokSaymayaDevam(id, bit.data.surum - 1)), "belge_degisti");
    const dv = await eylem.stokSaymayaDevam(id, bit.data.surum);
    assert.ok(dv.ok);
    assert.equal((await belgeOku(id)).durum, "sayiliyor");
    const bit2 = await eylem.stokSayiminiBitir(id, dv.data.surum);
    assert.ok(bit2.ok);
    await b.kasaSonucuYaz("nairobi", { belge: id, surum: bit2.data.surum, kasa: KASA, egitim: true, satirlar: [[urun.bej, 2, -1, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    const ys = await b.sayimSonrasi(kisi.mudur, id, "nairobi", db);
    assert.equal(ys.yetkili?.egitim, true, "eğitim kipi yetkiliye");
    const on = await eylem.stokSayiminiOnayla(id, { ...(await bakilmisOnay(b, kisi.mudur, id, "degistirme", db)), surum: bit2.data.surum });
    assert.ok(on.ok, !on.ok ? on.error : "");
    assert.equal(hataKodu(await eylem.stokBelgesiniGeriCek(id, "", on.data.surum)), "neden_kisa");
    await oturum(kisi.mombasaMuduru);
    assert.equal(hataKodu(await eylem.stokBelgesiniGeriCek(id, "Fark hatalı", on.data.surum)), "belge_yok");
    await oturum(kisi.mudur);
    const gc = await eylem.stokBelgesiniGeriCek(id, "Fark hatalı", on.data.surum);
    assert.ok(gc.ok);
    const sg = await b.sayimSonrasi(kisi.personel, id, "nairobi", db);
    assert.deepEqual([sg.durum, sg.geriCekme?.neden], ["geri_cekildi", "Fark hatalı"]);
    korMu(sg, "geri çekilmiş sayımın durumu (personel)");

    // İptal: kasadayken, nedenle
    await oturum(kisi.personel);
    const ac3 = await acma.magazaSayimiAc("nairobi", { kapsam: "tam" });
    assert.ok(ac3.ok);
    assert.equal((await gonder(kisi.personel, ac3.id, TELEFON_A, [olay("8680000000020")])).durum, 200);
    const bit3 = await eylem.stokSayiminiBitir(ac3.id, (await belgeOku(ac3.id)).surum);
    assert.ok(bit3.ok);
    await oturum(kisi.mudur);
    assert.equal(hataKodu(await eylem.stokBelgesiniIptalEt(ac3.id, "ab", bit3.data.surum)), "neden_kisa");
    const ip = await eylem.stokBelgesiniIptalEt(ac3.id, "Yanlış açıldı", bit3.data.surum);
    assert.ok(ip.ok);
    const si = await b.sayimSonrasi(kisi.personel, ac3.id, "nairobi", db);
    assert.deepEqual([si.durum, si.iptal?.neden], ["iptal", "Yanlış açıldı"]);
    // İptal edilmiş sayıma geç okutma reddedilir (belge kapalı); telefonun kuyruğu boşalır
    await oturum(kisi.personel);
    const gec = await gonder(kisi.personel, ac3.id, TELEFON_A, [olay("8680000000013")], { kuyrukta: 0 });
    assert.equal(gec.durum, 200);
    assert.equal((gec.govde as { sonuclar: { kod?: string }[] }).sonuclar[0].kod, "belge_kapali");
  });

  test("açılış sayımı olmayan ilk sayım: uyarı; yetkili çevirir (okutmalar ve fark kalır, kasaya açılış diye gider); uygulanınca kapanır", async () => {
    const sube = "kisumu";
    await db.insert(s.branches).values({ id: sube, name: "Kisumu", sortOrder: 7, ...MAGAZA });
    const uye = async (name: string, email: string, role: Rol): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email, role, branchId: sube, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId: sube });
    const mudur = await uye("Atieno", "atieno@ornek.com", "manager");
    const personel = await uye("Barasa", "barasa@ornek.com", "staff");
    const k = await import("../src/server/perakende/katalog");
    const dosya = await import("../src/server/perakende/sayim-dosya");
    const kasa = await import("../src/server/perakende/stok-kasa");
    const urunId = (await k.urunOlustur(kisi.ana, sube, { ad: "Bath Mat", barkod: "8680000000099", kategoriYolu: "Bathroom", fiyat: 990_00 })).urun.id;
    const okut = (id: number) => b.okutmalariYaz(personel, id, { cihaz: TELEFON_A, gonderim: simdi(), olaylar: [{ id: olayKimligi(), barkod: "8680000000099", adet: 2, zaman: simdi() }] }, db);
    const adet = async (id: number) => (await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, id))).reduce((n, x) => n + x.adet, 0);
    const sonucYaz = (id: number, surum: number) => b.kasaSonucuYaz(sube, { belge: id, surum, kasa: KASA, egitim: false, satirlar: [[urunId, 5, -3, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);

    // Uygulanmış sayım yok: sayan da yetkili de bunu bilir; açılış sayımını yalnız yetkili seçer
    assert.deepEqual([await b.acilisBekleniyor(personel, sube, db), await b.acilisBekleniyor(mudur, sube, db)], [true, true]);
    assert.deepEqual([await b.acilisSecilebilir(personel, sube, db), await b.acilisSecilebilir(mudur, sube, db)], [false, true]);
    await assert.rejects(b.acilisBekleniyor(kisi.mudur, sube, db), { message: b.STOK_BASKA_SUBE });

    // Sayılırken: personel düz tam sayım açtı, okuttu
    const ilk = await b.belgeAc(personel, sube, { tur: "sayim", kapsam: "tam" }, db);
    await okut(ilk.id);
    assert.deepEqual(await b.acilisUyarisi(mudur, ilk.id, sube, db), { cevrilebilir: true });
    await assert.rejects(b.acilisUyarisi(personel, ilk.id, sube, db), { message: b.STOK_ONAY_YOK });
    await assert.rejects(dosya.sayimDosyalari(mudur, sube, ilk.id, db), { message: dosya.SAYIM_DOSYA_ACILIS_DEGIL });
    await assert.rejects(b.acilisaCevir(personel, ilk.id, db, ilk.surum), { message: b.STOK_ONAY_YOK });
    await assert.rejects(b.acilisaCevir(kisi.mudur, ilk.id, db, ilk.surum), { message: b.BELGE_YOK });
    await oturum(mudur);
    assert.equal(hataKodu(await eylem.stokSayiminiAcilisaCevir(ilk.id, ilk.surum + 9)), "belge_degisti");
    assert.equal((await belgeOku(ilk.id)).acilis, false);
    const c = await eylem.stokSayiminiAcilisaCevir(ilk.id, ilk.surum);
    assert.ok(c.ok, !c.ok ? c.error : "");
    const cevrilmis = await belgeOku(ilk.id);
    assert.deepEqual([cevrilmis.acilis, cevrilmis.durum, cevrilmis.surum > ilk.surum, await adet(ilk.id)], [true, "sayiliyor", true, 2], "okutmalar kalır, belge yeni sürüm alır");
    assert.deepEqual(await dosya.sayimDosyalari(mudur, sube, ilk.id, db), [], "dosyadan yükleme açıldı");
    assert.equal(await b.acilisUyarisi(mudur, ilk.id, sube, db), null, "açılış sayımında uyarı yok");
    assert.equal(hataKodu(await eylem.stokSayiminiAcilisaCevir(ilk.id, cevrilmis.surum)), "acilis_olmaz", "ikinci kez çevrilmez");
    const kayit = (await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, sube), eq(s.activityLog.action, "Stok sayımı açılış sayımına çevrildi"))))[0];
    assert.equal(kayit?.detail, `Sayım #${ilk.id}: sayılıyor; okutmalar değişmedi`);
    await b.belgeyiIptalEt(mudur, ilk.id, "Baştan sayılacak", db);

    // Kategori sayımı ve depodaki sayım da uygulanınca açılışı kapatır (uyarı), ama çevrilmez
    const bolum = await b.belgeAc(personel, sube, { tur: "sayim", kapsam: "bolum", kategoriler: ["Bathroom"] }, db);
    assert.deepEqual(await b.acilisUyarisi(mudur, bolum.id, sube, db), { cevrilebilir: false });
    await assert.rejects(b.acilisaCevir(mudur, bolum.id, db), /Açılış sayımı tam sayımdır/);
    await b.belgeyiIptalEt(mudur, bolum.id, "Baştan sayılacak", db);
    const depolu = await b.belgeAc(personel, sube, { tur: "sayim", kapsam: "tam" }, db);
    const depo = (await db.insert(s.magazaDepolari).values({ branchId: sube, ad: "Back room" }).returning({ id: s.magazaDepolari.id }))[0].id;
    await db.update(s.magazaStokBelgeleri).set({ depoId: depo }).where(eq(s.magazaStokBelgeleri.id, depolu.id));
    assert.deepEqual(await b.acilisUyarisi(mudur, depolu.id, sube, db), { cevrilebilir: false });
    await assert.rejects(b.acilisaCevir(mudur, depolu.id, db), /yalnız Mağaza'da yapılır/);
    await b.belgeyiIptalEt(mudur, depolu.id, "Baştan sayılacak", db);

    // Kasa ürünleri henüz çekmemiş: sayılanların hiçbiri kasada yok. Onay reddedilir, açılış hakkı harcanmaz, sayım yeniden açılır
    const erken = await b.belgeAc(mudur, sube, { tur: "sayim", kapsam: "tam", acilis: true }, db);
    await okut(erken.id);
    const erkenBitti = await b.sayimiBitir(personel, erken.id, db);
    await b.kasaSonucuYaz(sube, { belge: erken.id, surum: erkenBitti.surum, kasa: KASA, egitim: false, satirlar: [[urunId, 0, 2, 0]], sayilmayanlar: [], kasadaYok: [urunId], disarida: 0 }, db);
    assert.equal((await b.farkListesi(mudur, erken.id, sube, {}, db)).ozet.hicbiriKasadaYok, true);
    for (const sayilmayanlar of ["degistirme", "sifirla"] as const)
      await assert.rejects(b.sayimiOnayla(mudur, erken.id, { sayilmayanlar }, db), /Sayılan ürünler kasada henüz yok/);
    assert.equal((await belgeOku(erken.id)).durum, "incelemede");
    await b.belgeyiIptalEt(mudur, erken.id, "Baştan sayılacak", db);

    // Onaylanırken: kasa farkı hesapladı; çevirince fark kalır, eski sürümle onay reddedilir, kasaya açılış sayımı diye gider
    const son = await b.belgeAc(personel, sube, { tur: "sayim", kapsam: "tam" }, db);
    await okut(son.id);
    const bitti = await b.sayimiBitir(personel, son.id, db);
    assert.deepEqual(await b.acilisUyarisi(mudur, son.id, sube, db), { cevrilebilir: true }, "kasadayken de");
    await sonucYaz(son.id, bitti.surum);
    assert.deepEqual(await b.acilisUyarisi(mudur, son.id, sube, db), { cevrilebilir: true });
    const cv = await b.acilisaCevir(mudur, son.id, db, bitti.surum);
    assert.deepEqual([cv.durum, (await b.farkListesi(mudur, son.id, sube, {}, db)).ozet.eksik], ["incelemede", 3], "kasanın farkı kalır");
    await assert.rejects(b.sayimiOnayla(mudur, son.id, { sayilmayanlar: "degistirme", surum: bitti.surum }, db), { message: BELGE_DEGISTI });
    const onay = await b.sayimiOnayla(mudur, son.id, { sayilmayanlar: "degistirme", surum: cv.surum }, db);
    const [giden] = (await kasa.belgeListesi(sube, KASA, null, db)).belgeler;
    assert.deepEqual([giden.id, giden.acilis], [son.id, true]);
    assert.equal(await b.acilisUyarisi(mudur, son.id, sube, db), null, "onaylanmış sayımda uyarı yok");
    await b.kasaUygulandiYaz(sube, { belge: son.id, surum: onay.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [[urunId, 2]], uygulanmayan: [] }, db);

    // Mağazada uygulanmış sayım var: uyarı da çevirme de yok
    assert.equal(await b.acilisBekleniyor(personel, sube, db), false);
    const sonraki = await b.belgeAc(personel, sube, { tur: "sayim", kapsam: "tam" }, db);
    assert.equal(await b.acilisUyarisi(mudur, sonraki.id, sube, db), null);
    await assert.rejects(b.acilisaCevir(mudur, sonraki.id, db), { message: b.ACILIS_UYGULANMIS });
    assert.equal((await belgeOku(sonraki.id)).acilis, false);
    await b.belgeyiIptalEt(mudur, sonraki.id, "Deneme bitti", db);
  });

  test("deneme kipindeki sayım açılışı tüketmez; geç uygulanan açılış sayımından sonra ikincisi açılış diye kasaya gitmez", async () => {
    const sube = "eldoret";
    await db.insert(s.branches).values({ id: sube, name: "Eldoret", sortOrder: 8, ...MAGAZA });
    const [m] = await db.insert(s.users).values({ name: "Chebet", email: "chebet@ornek.com", role: "manager", branchId: sube, passwordHash: "x" }).returning({ id: s.users.id });
    const mudur: Kisi = { id: m.id, name: "Chebet", role: "manager", branchId: sube };
    const k = await import("../src/server/perakende/katalog");
    const dosya = await import("../src/server/perakende/sayim-dosya");
    const kasa = await import("../src/server/perakende/stok-kasa");
    const urunId = (await k.urunOlustur(kisi.ana, sube, { ad: "Tea Towel", barkod: "8680000000105", kategoriYolu: "Kitchen", fiyat: 450_00 })).urun.id;
    const okut = (id: number) => b.okutmalariYaz(mudur, id, { cihaz: TELEFON_A, gonderim: simdi(), olaylar: [{ id: olayKimligi(), barkod: "8680000000105", adet: 2, zaman: simdi() }] }, db);
    /** Bitir ve kasanın farkı: sayım incelemede; dönen sürümle onaylanır */
    const incele = async (id: number, egitim: boolean) => {
      const { surum } = await b.sayimiBitir(mudur, id, db);
      await b.kasaSonucuYaz(sube, { belge: id, surum, kasa: KASA, egitim, satirlar: [[urunId, 5, -3, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
      return surum;
    };
    const uygula = (id: number, surum: number, egitim: boolean) => b.kasaUygulandiYaz(sube, { belge: id, surum, kasa: KASA, egitim, an: new Date(), uygulanan: [[urunId, 2]], uygulanmayan: [] }, db);
    const onayla = async (id: number, surum: number) => b.sayimiOnayla(mudur, id, { ...(await bakilmisOnay(b, mudur, id, "degistirme", db)), surum }, db);

    // Kasa deneme kipinde: bu sayım açılışı kapatmaz (uyarı yok), açılış sayımına da çevrilmez
    const deneme = await b.belgeAc(mudur, sube, { tur: "sayim", kapsam: "tam" }, db);
    await okut(deneme.id);
    const ds = await incele(deneme.id, true);
    assert.equal(await b.acilisUyarisi(mudur, deneme.id, sube, db), null, "deneme sayımında uyarı ve düğme yok");
    await assert.rejects(b.acilisaCevir(mudur, deneme.id, db, ds), /deneme kipinde/);
    assert.equal((await belgeOku(deneme.id)).acilis, false);
    await uygula(deneme.id, (await onayla(deneme.id, ds)).surum, true);
    assert.deepEqual([await b.acilisBekleniyor(mudur, sube, db), await b.acilisSecilebilir(mudur, sube, db)], [true, true], "denemede uygulanan sayım açılışı tüketmez");
    const duz = await b.belgeAc(mudur, sube, { tur: "sayim", kapsam: "tam" }, db);
    assert.deepEqual(await b.acilisUyarisi(mudur, duz.id, sube, db), { cevrilebilir: true }, "gerçek ilk sayımda uyarı çıkar");
    await b.belgeyiIptalEt(mudur, duz.id, "Baştan sayılacak", db);

    // Gerçek açılış sayımı açılır, dosyadan yükleme açık; kasa uygular ama bildirimi yolda kalır, yetkili geri çeker
    const a = await b.belgeAc(mudur, sube, { tur: "sayim", kapsam: "tam", acilis: true }, db);
    assert.deepEqual(await dosya.sayimDosyalari(mudur, sube, a.id, db), []);
    await okut(a.id);
    const ao = await onayla(a.id, await incele(a.id, false));
    await b.belgeyiGeriCek(mudur, a.id, "Kasa yanıt vermiyor", db);

    // Yeni sayım henüz uygulanmış sayım yokken çevrildi; ardından ilkinin geç "uygulandı"sı geldi
    const iki = await b.belgeAc(mudur, sube, { tur: "sayim", kapsam: "tam" }, db);
    await okut(iki.id);
    await b.acilisaCevir(mudur, iki.id, db);
    await uygula(a.id, ao.surum, false);
    assert.equal((await belgeOku(a.id)).durum, "uygulandi");
    const is = await incele(iki.id, false);

    // Onay kasaya gitmez: sayım düz sayıma döner, yetkiliye söylenir; yenileyip yeni sürümle onaylar
    await oturum(mudur);
    const ret = await eylem.stokSayiminiOnayla(iki.id, { sayilmayanlar: "degistirme", surum: is });
    assert.equal(hataKodu(ret), "acilis_duze_dondu");
    const donen = await belgeOku(iki.id);
    assert.deepEqual([donen.acilis, donen.durum, donen.surum > is, donen.onaylayanId], [false, "incelemede", true, null]);
    assert.equal((await b.farkListesi(mudur, iki.id, sube, {}, db)).ozet.eksik, 3, "kasanın farkı kalır");
    const kayit = await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, sube), eq(s.activityLog.action, "Açılış sayımı düz sayıma döndü")));
    assert.deepEqual(kayit.map((x) => x.detail), [`Sayım #${iki.id}: mağazada uygulanmış sayım var, onay bekliyor`]);
    assert.equal(hataKodu(await eylem.stokSayiminiOnayla(iki.id, { sayilmayanlar: "degistirme", surum: is })), "belge_degisti");
    const io = await eylem.stokSayiminiOnayla(iki.id, { ...(await bakilmisOnay(b, mudur, iki.id, "degistirme", db)), surum: donen.surum });
    assert.ok(io.ok, !io.ok ? io.error : "");
    const [giden] = (await kasa.belgeListesi(sube, KASA, null, db)).belgeler;
    assert.deepEqual([giden.id, giden.acilis ?? false], [iki.id, false]);
    await uygula(iki.id, io.data.surum, false);
    const acilislar = (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.branchId, sube))).filter((x) => x.acilis && x.durum === "uygulandi");
    assert.deepEqual(acilislar.map((x) => x.id), [a.id], "uygulanmış tek açılış sayımı");
  });

  test("Bitir: kasadan okutan kişi son okutmanın adıyla; cihaz satırına sabit \"Kasa\" yazılmaz, adsız okutmada ekran şubenin dilinde", async () => {
    await oturum(kisi.personel);
    const ac = await acma.magazaSayimiAc("nairobi", { kapsam: "tam" });
    assert.ok(ac.ok);
    const id = ac.id;
    assert.equal((await gonder(kisi.personel, id, TELEFON_A, [olay("8680000000013")], { kuyrukta: 0 })).durum, 200);
    const kasadan = async (kisiAdi: string | null) => {
      const k = kasaGonderimi({
        v: 1,
        sube: "nairobi",
        kasa: KASA,
        belge: id,
        gonderim: simdi(),
        olaylar: [{ id: randomUUID(), perakendeId: null, barkod: "8680000000020", adet: 1, geriAlinan: null, bolum: null, kisi: kisiAdi, zaman: simdi() }],
      });
      assert.ok(k);
      const r = await b.kasaOkutmalariYaz("nairobi", { belge: id, kasa: KASA, gonderim: k.gonderim, kisiler: k.kisiler }, db);
      assert.equal(r.yazilan, 1);
    };
    // Önce Zawadi, sonra Mary okutur: görünen ad sonuncunun (alfabetik en büyük değil)
    await kasadan("Zawadi");
    await new Promise((r) => setTimeout(r, 5));
    await kasadan("Mary Wambui");
    const cihazSatiri = async () =>
      (await db.select().from(s.magazaStokCihazlari).where(and(eq(s.magazaStokCihazlari.belgeId, id), eq(s.magazaStokCihazlari.cihaz, `kasa:${KASA}`))))[0];
    assert.equal((await cihazSatiri()).kisiAdi, null, "kasanın satırında sabit ad yok");
    const en = onayMetinleri("en");
    const kasaOf = async () => {
      const r = await eylem.stokSayimCihazlari(id, "nairobi");
      assert.ok(r.ok, !r.ok ? r.error : "");
      return r.data.cihazlar.find((c) => c.cihaz === `kasa:${KASA}`)!;
    };
    const k1 = await kasaOf();
    assert.deepEqual([k1.kisi, k1.kisiId, k1.okutma], ["Mary Wambui", null, 2]);
    const g1 = geridekiCihazlar([k1], { cihaz: TELEFON_A, kisiId: kisi.personel.id, simdi: new Date().toISOString() });
    assert.deepEqual(g1.map((x) => [x.kisi, x.neden]), [["Mary Wambui", "yeni"]]);
    assert.equal(en.hala(k1.kisi!, cihazEtiketi(k1, en.kasa, en.telefon)), "Mary Wambui (Till) may still be scanning");
    // Kasa adı göndermedi: okutmada yer tutucu kalır (işlem geçmişi için), ekran kişi adı saymaz, şubenin dilinde "Till" der
    await new Promise((r) => setTimeout(r, 5));
    await kasadan(null);
    const k2 = await kasaOf();
    assert.deepEqual([k2.kisi, k2.okutma], [null, 3]);
    const satir = en.halaCihaz(cihazEtiketi(k2, en.kasa, en.telefon));
    assert.equal(satir, "Till may still be scanning");
    assert.doesNotMatch(JSON.stringify(k2) + satir, /Kasa"|"Kasa/, "İngilizce ekranda Türkçe yer tutucu yok");
    // Telefonun satırı kişinin adını taşımaya devam eder
    const tel = (await db.select().from(s.magazaStokCihazlari).where(and(eq(s.magazaStokCihazlari.belgeId, id), eq(s.magazaStokCihazlari.cihaz, TELEFON_A))))[0];
    assert.equal(tel.kisiAdi, "Otieno");
    await oturum(kisi.mudur);
    const ip = await eylem.stokBelgesiniIptalEt(id, "Deneme sayımı", (await belgeOku(id)).surum);
    assert.ok(ip.ok);
  });
});
