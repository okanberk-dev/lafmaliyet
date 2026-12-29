// Mağazada mal kabul ve stok çıkışı ekranları (KP-49; docs/MAGAZA-STOK.md › Mal kabul ve stok çıkışı ekranları), gerçek
// Postgres'te, sunucu eylemleri ve telefonun okutma ucuyla (oturum çerezi ve köken başlığıyla):
// - mal kabul: personel tedarikçi faturasıyla açar (tedarikçinin adı zorunlu), telefon okutur (aynı kod art arda: adet
//   artar), bilinmeyen barkod Tamamla'yı durdurur (önizleme de söyler), geri alınınca Tamamla geçer; sürüm tutmazsa
//   reddedilir; kasa listede görür ve uygular, uygulanmayan satır nedeniyle; uygulanmış belge geri çekilmez;
// - aynı belge numarası (harf ve rakamlarıyla) uyarır, engellemez; iptal edilmiş belge sayılmaz;
// - arşivdeki ürün Tamamla'yı durdurur;
// - stok çıkışı: personel açar ve okutur ama tamamlayamaz; müdür tamamlar; kayıp ve diğer nedeni nota ister;
// - iki eşzamanlı Tamamla tek sonuç; geri çekme kasa uygulamadan önce; iptal yalnız yetkilide;
// - başka şubenin belgesi, başka türün adresi, kafe şubesi ve "Tümü" reddedilir; listede stok ve beklenen yok;
// - iç depolar ve depo transferi: Depolar eylemleri yalnız yetkilide; transfer eylemlerle açılır, telefonun ucuyla okutulur,
//   personel tamamlar; kaynakta bilinenden fazlası uyarısı yalnız yetkilinin önizlemesinde; depolu mal kabul ve çıkış; kasa
//   seviye 3 listesinde yerleriyle; depo cümleleri ekranın koduna çevrilir;
// - mal kabule dosyadan ekleme: satırlar okutma olayı olur (personel de ekler), bilinmeyen barkod okutmadaki gibi ürününü
//   bekler, bilinmeyen stok kodu listelenir ve yazılmaz, küsuratlı adet reddedilir, aynı dosya ikinci kez uyarır ve yazmaz,
//   başka mal kabule eklenmiş dosya uyarır, geri alınır; başka tür, başka şube ve kafe reddedilir; önizlemeden sonra giren
//   adet görülmeden üstüne eklenmez; Tamamla penceresi açıkken eklenen ya da geri alınan dosya "belge değişti" der;
// - yanıtı kaybolan okutma ve adet düzeltmesi dört belge türünde de iki kez sayılmaz (belge kapandıktan sonra da).
// Kafenin çıktısının (Tuzla, Marina, Tümü) aynı kaldığı tests/stok-belgesi-sabit-db.test.ts'te.
//
// MAL_KABUL_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-mal-kabul-db.test.ts

import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { depoHataKodu } from "../src/lib/perakende/ic-depo-metin";
import { fisEylemHatasi, fisAcmaHatasi } from "../src/lib/perakende/mal-kabul";
import { cozHata } from "../src/lib/dil/hata";
import { BELGE_DEGISTI } from "../src/lib/perakende/sayim-onay";
import { dosyaCihazi } from "../src/lib/perakende/sayim-dosya";
import * as s from "../src/server/db/schema";

/** İngilizce mağazanın dil seçmemiş kişisi iletiyi İngilizce okur (docs/DIL.md) */
const DEGISTI_EN = cozHata(BELGE_DEGISTI, "en");
const SERVER_URL = process.env.MAL_KABUL_TEST_DATABASE_URL;
const DB_NAME = `lm_mal_kabul_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const BASE = `https://${HOST}`;
const KASA = "KASA-0001-malkabul";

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

describe("mağazada mal kabul ve stok çıkışı, veritabanında", { skip: !SERVER_URL && "MAL_KABUL_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let k: typeof import("../src/server/perakende/katalog");
  let eylem: typeof import("../src/server/actions/stok-belgesi");
  let dosyaEylem: typeof import("../src/server/actions/magaza-mal-kabul-dosya");
  let olaylarRoute: Yol;
  let belgeRoute: Yol;
  const jar = new Jar();
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "mombasaMuduru" | "tuzlaMuduru", Kisi>;
  const urun = { bej: 0, gri: 0, perde: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "mal-kabul-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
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
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", ASIL, "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    kisi.tuzlaMuduru = await u("Ayşe", "ayse@ornek.com", "manager", "tuzla");
    session = await import("../src/server/auth/session");
    k = await import("../src/server/perakende/katalog");
    const yeni = async (ad: string, barkod: string) => (await k.urunOlustur(kisi.ana, "nairobi", { ad, barkod, kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 })).urun.id;
    urun.bej = await yeni("Duvet Cover Beige", "8680000000013");
    urun.gri = await yeni("Duvet Cover Grey", "8680000000020");
    urun.perde = await yeni("Curtain 50% Linen", "8680000000037");
    b = await import("../src/server/perakende/stok-belgesi");
    kasa = await import("../src/server/perakende/stok-kasa");
    eylem = await import("../src/server/actions/stok-belgesi");
    dosyaEylem = await import("../src/server/actions/magaza-mal-kabul-dosya");
    olaylarRoute = await import("../src/app/api/magaza/sayim/olaylar/route");
    belgeRoute = await import("../src/app/api/magaza/sayim/belge/route");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const oturum = async (x: Kisi | null) => {
    jar.values.clear();
    if (!x) return;
    const sv = (await db.select().from(s.users).where(eq(s.users.id, x.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(x.id), name: x.name, role: x.role, sv }));
  };
  const cagir = async (route: Yol, yontem: "GET" | "POST", yol: string, o: { sorgu?: Record<string, string>; govde?: unknown } = {}) => {
    const u = new URL(`${BASE}${yol}`);
    for (const [a, v] of Object.entries(o.sorgu ?? {})) u.searchParams.set(a, v);
    const basliklar: Record<string, string> = { host: HOST, ...(yontem === "POST" ? { origin: BASE, "content-type": "application/json" } : {}) };
    const r = await route[yontem]!(new Request(u.href, { method: yontem, headers: basliklar, ...(o.govde !== undefined ? { body: JSON.stringify(o.govde) } : {}) }));
    const metin = await r.text();
    return { durum: r.status, govde: metin ? (JSON.parse(metin) as Record<string, unknown>) : null };
  };
  const simdi = () => new Date().toISOString();
  const olay = (barkod: string, adet = 1, geriAlinan: string | null = null) => ({ id: randomUUID(), barkod, adet, geriAlinan, bolum: null, zaman: simdi() });
  /** Telefonun gönderimi (oturumdaki kişiyle; KP-48a'nın sabit sözleşmeli ucu, v:1) */
  const gonder = (x: Kisi, belge: number, cihaz: string, olaylar: unknown[], ek: Record<string, unknown> = {}) =>
    cagir(olaylarRoute, "POST", "/api/magaza/sayim/olaylar", { govde: { v: 1, sube: "nairobi", belge, kisi: x.id, cihaz, cihazAdi: null, gonderim: simdi(), olaylar, ...ek } });
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const hata = (r: { ok: boolean; error?: string }) => (r.ok ? "ok" : fisEylemHatasi(r.error ?? "").kod);
  const acHatasi = (r: { ok: boolean; error?: string }) => (r.ok ? "ok" : fisAcmaHatasi(r.error ?? ""));
  const TELEFON_A = "tel-otieno-0000000000a1";
  const TELEFON_B = "tel-wanjiru-000000000b2";

  test("mal kabul: aç, okut, bilinmeyen barkod Tamamla'yı durdurur, geri alınınca tamamlanır, kasa uygular", async () => {
    await oturum(kisi.personel);
    // Tedarikçi faturasında numara ve tedarikçinin adı zorunlu; düzeltme nedeni nota ister
    assert.equal(acHatasi(await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-0042" })), "tedarikci");
    assert.equal(acHatasi(await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", tedarikciAdi: "Acme" })), "fatura_no");
    assert.equal(acHatasi(await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme" })), "duzeltme_notu");
    // İthalatta tedarikçi isteğe bağlı
    const ith = await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "24KE0001234" });
    assert.ok(ith.ok, !ith.ok ? ith.error : "");
    const ac = await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-0042", tedarikciAdi: "Acme Textiles", not: "2 koli" });
    assert.ok(ac.ok, !ac.ok ? ac.error : "");
    const mk = ac.data.id;
    assert.equal(ac.data.durum, "taslak");

    // Telefonun ucu mal kabulü de alır (sözleşme aynı, v:1); belge yanıtı türü söyler
    const bilinmeyen = olay("9999999999999");
    const r1 = await gonder(kisi.personel, mk, TELEFON_A, [olay("8680000000013"), olay("8680000000013"), olay("8680000000013"), olay("8680000000020"), bilinmeyen]);
    assert.equal(r1.durum, 200, JSON.stringify(r1.govde));
    const ekran = await cagir(belgeRoute, "GET", "/api/magaza/sayim/belge", { sorgu: { sube: "nairobi", belge: String(mk), cihaz: TELEFON_A } });
    assert.equal(ekran.durum, 200, JSON.stringify(ekran.govde));
    assert.equal((ekran.govde as { belge?: { tur?: string } }).belge?.tur, "mal_kabul");

    // Önizleme: özet bilinmeyen dışında; bilinmeyen barkod engel; stok ve beklenen yok
    const on1 = await eylem.stokTamamlamaOnizlemesi(mk, "nairobi");
    assert.ok(on1.ok, !on1.ok ? on1.error : "");
    assert.deepEqual(on1.data.ozet, { urun: 2, adet: 4 });
    assert.deepEqual(on1.data.engeller, [{ kod: "bilinmeyen", sayi: 1 }]);
    for (const yasak of ["beklenen", "fark", "bakiye", "stok"]) assert.equal(JSON.stringify(on1.data).includes(`"${yasak}"`), false, yasak);

    const surum = (await belgeOku(mk)).surum;
    const red = await eylem.stokBelgesiniTamamla(mk, surum);
    assert.equal(hata(red), "bilinmeyen");
    assert.equal((await belgeOku(mk)).durum, "taslak");

    // Bilinmeyen okutma geri alınır: Tamamla geçer; sürüm tutmazsa "Belge değişti"
    assert.equal((await gonder(kisi.personel, mk, TELEFON_A, [olay("9999999999999", -1, bilinmeyen.id)])).durum, 200);
    const on2 = await eylem.stokTamamlamaOnizlemesi(mk, "nairobi");
    assert.ok(on2.ok);
    assert.deepEqual(on2.data.engeller, []);
    const eski = await eylem.stokBelgesiniTamamla(mk, surum - 1);
    assert.deepEqual([eski.ok, !eski.ok && eski.error], [false, DEGISTI_EN]);
    const tamam = await eylem.stokBelgesiniTamamla(mk, surum);
    assert.ok(tamam.ok, !tamam.ok ? tamam.error : "");
    assert.equal(tamam.data.durum, "onaylandi");
    assert.equal(hata(await eylem.stokBelgesiniTamamla(mk, tamam.data.surum)), "zaten_tamamlandi");

    // Liste: net ürün ve adet; durum onaylandı ("Kasaya gidiyor")
    const liste = await eylem.stokBelgeleriniListele("nairobi", { tur: "mal_kabul" });
    assert.ok(liste.ok);
    const satir = liste.data.belgeler.find((x) => x.id === mk);
    assert.deepEqual([satir?.durum, satir?.netUrun, satir?.adet, satir?.bilinmeyen, satir?.tedarikciAdi, satir?.kaynakNo], ["onaylandi", 2, 4, 0, "Acme Textiles", "INV-0042"]);

    // Kasa listede görür ve uygular; gri kasada yok (uygulanmadı)
    const l = await kasa.belgeListesi("nairobi", KASA, null, db);
    const giden = l.belgeler.find((x) => x.id === mk) as { id: number; surum: number; tur: string } | undefined;
    assert.ok(giden, "kasa listesinde mal kabul var");
    assert.equal(giden.tur, "mal_kabul");
    await b.kasaUygulandiYaz("nairobi", { belge: mk, surum: giden.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [[urun.bej, 3]], uygulanmayan: [[urun.gri, "urun_yok"]] }, db);
    assert.equal((await belgeOku(mk)).durum, "uygulandi");
    const detay = await eylem.stokBelgesiniGetir(mk);
    assert.ok(detay.ok);
    assert.deepEqual(
      detay.data.satirlar.map((x) => [x.urunId, x.sayilan, x.uygulanmadi]).sort((a, c) => Number(a[0]) - Number(c[0])),
      [
        [urun.bej, 3, null],
        [urun.gri, 1, "urun_yok"],
      ],
    );
    // Uygulanmış belge geri çekilmez
    await oturum(kisi.mudur);
    const geri = await eylem.stokBelgesiniGeriCek(mk, "Adet hatalı", (await belgeOku(mk)).surum);
    assert.equal(geri.ok, false);
    assert.equal((await belgeOku(mk)).durum, "uygulandi");
  });

  test("aynı belge numarası uyarır, engellemez; iptal edilmiş belge sayılmaz", async () => {
    await oturum(kisi.personel);
    const ilk = (await b.belgeleriListele(kisi.personel, "nairobi", { tur: "mal_kabul" }, db)).belgeler.find((x) => x.kaynakNo === "INV-0042");
    assert.ok(ilk, "ilk belge var");
    const ayni = await eylem.stokAyniBelgeNo("nairobi", " inv 0042 ");
    assert.ok(ayni.ok);
    assert.deepEqual(
      ayni.data.map((x) => x.id),
      [ilk.id],
    );
    // Engellemez: aynı numarayla ikinci belge açılır, kendisi uyarıda sayılmaz
    const ikinci = await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "inv/0042", tedarikciAdi: "Acme Textiles" });
    assert.ok(ikinci.ok, !ikinci.ok ? ikinci.error : "");
    const ikisi = await eylem.stokAyniBelgeNo("nairobi", "INV-0042", ikinci.data.id);
    assert.ok(ikisi.ok);
    assert.deepEqual(
      ikisi.data.map((x) => x.id),
      [ilk.id],
    );
    // İptal edilen sayılmaz (iptal yetkilinin)
    await oturum(kisi.mudur);
    const ip = await eylem.stokBelgesiniIptalEt(ikinci.data.id, "Yanlış açıldı", ikinci.data.surum);
    assert.ok(ip.ok, !ip.ok ? ip.error : "");
    const son = await eylem.stokAyniBelgeNo("nairobi", "INV-0042");
    assert.ok(son.ok);
    assert.deepEqual(
      son.data.map((x) => x.id),
      [ilk.id],
    );
    // Başka şubede aynı numara görünmez
    await oturum(kisi.mombasaMuduru);
    const baska = await eylem.stokAyniBelgeNo("mombasa", "INV-0042");
    assert.ok(baska.ok);
    assert.deepEqual(baska.data, []);
  });

  test("arşivdeki ürün Tamamla'yı durdurur; arşivden geri alınınca geçer", async () => {
    await oturum(kisi.personel);
    const ac = await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Açılışta unutulan koli" });
    assert.ok(ac.ok);
    assert.equal((await gonder(kisi.personel, ac.data.id, TELEFON_A, [olay("8680000000037")])).durum, 200);
    await k.urunArsivle(kisi.ana, "nairobi", urun.perde, true, db);
    const on = await eylem.stokTamamlamaOnizlemesi(ac.data.id, "nairobi");
    assert.ok(on.ok);
    assert.deepEqual(on.data.engeller, [{ kod: "arsiv", ad: "Curtain 50% Linen", sayi: 1 }]);
    const red = await eylem.stokBelgesiniTamamla(ac.data.id, ac.data.surum);
    assert.equal(hata(red), "arsiv");
    await k.urunArsivle(kisi.ana, "nairobi", urun.perde, false, db);
    const tamam = await eylem.stokBelgesiniTamamla(ac.data.id, ac.data.surum);
    assert.ok(tamam.ok, !tamam.ok ? tamam.error : "");
  });

  test("stok çıkışı: personel açar ve okutur, tamamlayamaz; müdür tamamlar; kayıp ve diğer nota ister", async () => {
    await oturum(kisi.personel);
    assert.equal(acHatasi(await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "kayip" })), "kayip_notu");
    assert.equal(acHatasi(await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "diger" })), "diger_notu");
    const ac = await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "hasar" });
    assert.ok(ac.ok, !ac.ok ? ac.error : "");
    const cikis = ac.data.id;
    assert.equal((await gonder(kisi.personel, cikis, TELEFON_A, [olay("8680000000013"), olay("8680000000013")])).durum, 200);
    // Personel Tamamla'yı göremez; sunucu da reddeder
    const red = await eylem.stokBelgesiniTamamla(cikis, ac.data.surum);
    assert.equal(hata(red), "yetki_yok");
    assert.equal((await belgeOku(cikis)).durum, "taslak");
    // Personel iptal de edemez (eylemin kapısı `stok.onay`: yetkisiz istek yönlendirilir)
    await assert.rejects(eylem.stokBelgesiniIptalEt(cikis, "Yanlış açıldı", ac.data.surum), /NEXT_REDIRECT/);
    await assert.rejects(b.belgeyiIptalEt(kisi.personel, cikis, "Yanlış açıldı", db, ac.data.surum), /yalnız yönetici ve müdür/);
    // Müdür okutmaya katılır ve tamamlar
    await oturum(kisi.mudur);
    assert.equal((await gonder(kisi.mudur, cikis, TELEFON_B, [olay("8680000000020")])).durum, 200);
    const tamam = await eylem.stokBelgesiniTamamla(cikis, ac.data.surum);
    assert.ok(tamam.ok, !tamam.ok ? tamam.error : "");
    const bel = await belgeOku(cikis);
    assert.deepEqual([bel.durum, bel.onaylayanAdi], ["onaylandi", "Wanjiru"]);
    // Kasa uygular
    const l = await kasa.belgeListesi("nairobi", KASA, null, db);
    assert.ok(l.belgeler.some((x) => x.id === cikis), "kasa listesinde çıkış var");
    await b.kasaUygulandiYaz("nairobi", { belge: cikis, surum: bel.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [[urun.bej, -2], [urun.gri, -1]], uygulanmayan: [] }, db);
    assert.equal((await belgeOku(cikis)).durum, "uygulandi");
  });

  test("numune (S-14): yalnız seviyesi 2 olan kasa için açılır; liste v=1'de vermez (kasa kimliği yazılmaz), v=2'de verir", async () => {
    const seviyeYaz = (seviye: number | null) =>
      db.execute(sql`insert into integration_state (key, value) values ('pos_kasa_stok:nairobi', ${JSON.stringify({ seviye, at: simdi() })}::jsonb)
        on conflict (key) do update set value = excluded.value`);
    await oturum(kisi.mudur);
    const sayi = async () => (await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.neden, "numune"))).length;
    // Kasa hiç sormadı, eski kasa (stok yok), seviye 1: açılmaz
    await db.execute(sql`delete from integration_state where key = 'pos_kasa_stok:nairobi'`);
    assert.equal(acHatasi(await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "numune" })), "numune_kasa");
    for (const seviye of [null, 0, 1]) {
      await seviyeYaz(seviye);
      assert.equal(acHatasi(await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "numune" })), "numune_kasa", String(seviye));
    }
    assert.equal(await sayi(), 0);
    // Mağaza kullanımı her seviyede açılır
    assert.equal(acHatasi(await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "ic_kullanim" })), "ok");
    // Seviye 2: açılır, okutulur, tamamlanır
    await seviyeYaz(2);
    const ac = await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "numune", not: "Otel fuarı" });
    assert.ok(ac.ok, !ac.ok ? ac.error : "");
    assert.equal((await gonder(kisi.mudur, ac.data.id, TELEFON_B, [olay("8680000000037")])).durum, 200);
    const tamam = await eylem.stokBelgesiniTamamla(ac.data.id, ac.data.surum);
    assert.ok(tamam.ok, !tamam.ok ? tamam.error : "");
    const gecmis = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Stok çıkışı açıldı"));
    assert.ok(gecmis.some((g) => g.detail?.includes(`#${ac.data.id}: neden numune`)), "işlem geçmişinde neden");
    // Konuşulan seviye 1 (kasa sonradan eski sürüme düştü ya da başka kasa): liste vermez, belgeyi kasaya bağlamaz
    const eskiKasa = "KASA-0002-eskisurum";
    const l1 = await kasa.belgeListesi("nairobi", eskiKasa, null, db, 1);
    assert.equal(l1.belgeler.some((x) => x.id === ac.data.id), false, "v=1 listesinde numune yok");
    assert.equal((await belgeOku(ac.data.id)).kasaKimligi, null);
    assert.equal((await belgeOku(ac.data.id)).cekildiAt, null);
    // Varsayılan seviye 1'dir
    assert.equal((await kasa.belgeListesi("nairobi", eskiKasa, null, db)).belgeler.some((x) => x.id === ac.data.id), false);
    // Seviye 2: verilir, neden numune
    const l2 = await kasa.belgeListesi("nairobi", eskiKasa, null, db, 2);
    const c = l2.belgeler.find((x) => x.id === ac.data.id);
    assert.ok(c, "v=2 listesinde numune var");
    assert.deepEqual([c.tur, c.neden, c.satirlar], ["cikis", "numune", [[urun.perde, "8680000000037", null, 1]]]);
    assert.equal((await belgeOku(ac.data.id)).kasaKimligi, eskiKasa);
    // Kasa uygular
    const bel = await belgeOku(ac.data.id);
    await b.kasaUygulandiYaz("nairobi", { belge: ac.data.id, surum: bel.surum, kasa: eskiKasa, egitim: false, an: new Date(), uygulanan: [[urun.perde, -1]], uygulanmayan: [] }, db);
    assert.equal((await belgeOku(ac.data.id)).durum, "uygulandi");
    // Veritabanı denetimi: bilinmeyen neden yazılamaz
    await assert.rejects(db.execute(sql`update magaza_stok_belgeleri set neden = 'hediye' where id = ${ac.data.id}`), (e: Error & { cause?: Error }) => /magaza_stok_belgeleri_neden_ck/.test(String(e.cause?.message)));
  });

  test("iki eşzamanlı Tamamla tek sonuç; geri çekme kasa uygulamadan önce, sonra kasanın geç uygulaması geçerli", async () => {
    await oturum(kisi.mudur);
    const ac = await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "tedarikciye_iade", not: "Lekeli parti" });
    assert.ok(ac.ok);
    assert.equal((await gonder(kisi.mudur, ac.data.id, TELEFON_B, [olay("8680000000020", 2)])).durum, 200);
    const [x, y] = await Promise.all([eylem.stokBelgesiniTamamla(ac.data.id, ac.data.surum), eylem.stokBelgesiniTamamla(ac.data.id, ac.data.surum)]);
    assert.equal([x, y].filter((r) => r.ok).length, 1, "tek Tamamla geçer");
    const kaybeden = [x, y].find((r) => !r.ok)!;
    assert.ok(["belge_degisti", "zaten_tamamlandi"].includes(hata(kaybeden)), hata(kaybeden));
    const gecmis = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Stok çıkışı tamamlandı"));
    assert.equal(gecmis.filter((g) => g.detail?.includes(`#${ac.data.id}:`)).length, 1, "işlem geçmişine tek kayıt");

    // Geri çekme: nedeni zorunlu; kasa uygulamadan önce
    const bel = await belgeOku(ac.data.id);
    assert.equal((await eylem.stokBelgesiniGeriCek(ac.data.id, "x", bel.surum)).ok, false, "kısa neden");
    const geri = await eylem.stokBelgesiniGeriCek(ac.data.id, "Ürün bulundu", bel.surum);
    assert.ok(geri.ok, !geri.ok ? geri.error : "");
    const g = await belgeOku(ac.data.id);
    assert.deepEqual([g.durum, g.geriCekmeNedeni], ["geri_cekildi", "Ürün bulundu"]);
    // Geri çekilmiş belge kasaya gitmez
    const l = await kasa.belgeListesi("nairobi", KASA, null, db);
    assert.equal(l.belgeler.some((z) => z.id === ac.data.id), false, "geri çekilen listede yok");
    // Taslak mal kabul geri çekilmez (önce tamamlanmalı); iptal edilir
    const t = await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "24KE0009999" });
    assert.ok(t.ok);
    assert.equal(hata(await eylem.stokBelgesiniGeriCek(t.data.id, "Yanlış belge", t.data.surum)), "tamamlanmadi");
    const ip = await eylem.stokBelgesiniIptalEt(t.data.id, "Ürün gelmedi", t.data.surum);
    assert.ok(ip.ok, !ip.ok ? ip.error : "");
    assert.equal((await belgeOku(t.data.id)).durum, "iptal");
  });

  test("başka şubenin belgesi, başka türün adresi, kafe şubesi ve Tümü reddedilir", async () => {
    const mk = (await b.belgeleriListele(kisi.ana, "nairobi", { tur: "mal_kabul" }, db)).belgeler[0];
    const cikis = (await b.belgeleriListele(kisi.ana, "nairobi", { tur: "cikis" }, db)).belgeler[0];
    // Mombasa'nın müdürü Nairobi'nin belgesini göremez, tamamlayamaz, iptal edemez
    await oturum(kisi.mombasaMuduru);
    assert.equal((await eylem.stokBelgesiniGetir(mk.id)).ok, false);
    assert.equal((await eylem.stokTamamlamaOnizlemesi(mk.id, "nairobi")).ok, false);
    assert.equal((await eylem.stokTamamlamaOnizlemesi(mk.id, "mombasa")).ok, false);
    assert.equal((await eylem.stokBelgesiniIptalEt(cikis.id, "Yanlış açıldı", cikis.surum)).ok, false);
    await assert.rejects(b.fisBasligi(kisi.mombasaMuduru, mk.id, "mombasa", "mal_kabul", db), /Belge bulunamadı|kendi şubenizde/);
    // Başka türün adresi: mal kabul çıkış ekranında, sayım ekranında bulunmaz
    await assert.rejects(b.fisBasligi(kisi.ana, mk.id, "nairobi", "cikis", db), /Belge bulunamadı/);
    await assert.rejects(b.sayimBasligi(kisi.ana, mk.id, "nairobi", db), /Belge bulunamadı/);
    const fb = await b.fisBasligi(kisi.ana, mk.id, "nairobi", "mal_kabul", db);
    assert.equal(fb.tur, "mal_kabul");
    // Kafe şubesi ve Tümü: açılmaz, listelenmez
    await oturum(kisi.tuzlaMuduru);
    assert.equal((await eylem.stokBelgesiAc("tuzla", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "X1" })).ok, false);
    assert.equal((await eylem.stokBelgeleriniListele("tuzla", { tur: "cikis" })).ok, false);
    await oturum(kisi.ana);
    for (const sube of ["tuzla", "marina", "online", "tumu", "all", ""]) {
      assert.equal((await eylem.stokBelgesiAc(sube, { tur: "cikis", neden: "hasar" })).ok, false, sube);
      assert.equal((await eylem.stokAyniBelgeNo(sube, "INV-0042")).ok, false, sube);
    }
    // Kafede mağaza tablosuna satır yazılmadı
    const kafeSatiri = await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.branchId, "tuzla"));
    assert.deepEqual(kafeSatiri, []);
  });
  test("depo transferi: Depolar yalnız yetkilide; eylemle açılır, telefonla okutulur, personel tamamlar; uyarı yalnız yetkilide; depolu mal kabul ve çıkış", async () => {
    const depoEylem = await import("../src/server/actions/magaza-depo");
    const seviyeYaz = (seviye: number) =>
      db.execute(sql`insert into integration_state (key, value) values ('pos_kasa_stok:nairobi', ${JSON.stringify({ seviye, at: simdi() })}::jsonb)
        on conflict (key) do update set value = excluded.value`);
    const ozellik = (features: string[]) => db.update(s.branches).set({ features }).where(eq(s.branches.id, "nairobi"));
    const depoKodu = (r: { ok: boolean; error?: string }) => (r.ok ? "ok" : depoHataKodu(r.error));
    await ozellik([...STOKLU, "icdepo"]);
    await seviyeYaz(3);
    try {
      // Personel Depolar'ı açamaz (eylemin kapısı stok.onay: yetkisiz istek yönlendirilir)
      await oturum(kisi.personel);
      await assert.rejects(depoEylem.magazaDepoKaydet("nairobi", { ad: "Back room" }), /NEXT_REDIRECT/);
      await assert.rejects(depoEylem.magazaDepolariListele("nairobi"), /NEXT_REDIRECT/);
      // Müdür depo açar; aynı ad (büyük-küçük harf ayrımsız) ve "Mağaza" adı ekranın koduyla reddedilir
      await oturum(kisi.mudur);
      const ac = await depoEylem.magazaDepoKaydet("nairobi", { ad: "Back room", kod: "br", not: null });
      assert.ok(ac.ok, !ac.ok ? ac.error : "");
      const arka = ac.data.id;
      assert.deepEqual([ac.data.ad, ac.data.kod], ["Back room", "BR"]);
      assert.equal(depoKodu(await depoEylem.magazaDepoKaydet("nairobi", { ad: "BACK ROOM", kod: null, not: null })), "ad_var");
      assert.equal(depoKodu(await depoEylem.magazaDepoKaydet("nairobi", { ad: "Shop floor", kod: null, not: null })), "ad_ayrilmis");
      const liste = await depoEylem.magazaDepolariListele("nairobi");
      assert.ok(liste.ok);
      assert.deepEqual(liste.data.map((x) => [x.ad, x.kod, x.arsiv, x.urun]), [["Back room", "BR", false, null]]);
      // Mombasa'nın müdürü Nairobi'nin deposunu düzenlemez
      await oturum(kisi.mombasaMuduru);
      assert.equal((await depoEylem.magazaDepoKaydet("nairobi", { id: arka, ad: "Başka", kod: null, not: null })).ok, false);

      // Transfer: personel açar (aynı yer ekranın koduyla reddedilir), telefon okutur, belge yanıtı türü söyler
      await oturum(kisi.personel);
      assert.equal(depoKodu(await eylem.stokBelgesiAc("nairobi", { tur: "transfer", depo: arka, hedefDepo: arka })), "ayni_yer");
      assert.equal(depoKodu(await eylem.stokBelgesiAc("nairobi", { tur: "transfer" })), "ayni_yer");
      const tr = await eylem.stokBelgesiAc("nairobi", { tur: "transfer", hedefDepo: arka, not: "Raf boşaltma" });
      assert.ok(tr.ok, !tr.ok ? tr.error : "");
      assert.deepEqual([tr.data.tur, tr.data.durum], ["transfer", "taslak"]);
      const r1 = await gonder(kisi.personel, tr.data.id, TELEFON_A, [olay("8680000000013"), olay("8680000000013"), olay("8680000000020")]);
      assert.equal(r1.durum, 200, JSON.stringify(r1.govde));
      const ekran = await cagir(belgeRoute, "GET", "/api/magaza/sayim/belge", { sorgu: { sube: "nairobi", belge: String(tr.data.id), cihaz: TELEFON_A } });
      assert.equal(ekran.durum, 200, JSON.stringify(ekran.govde));
      assert.equal((ekran.govde as { belge?: { tur?: string } }).belge?.tur, "transfer");

      // Kasanın son özeti: bej toplam 1 (hepsi Mağaza'da), gri toplam 5 (hepsi Mağaza'da): bej'de 2 aktarılıyor, 1 biliniyor
      await db
        .insert(s.magazaStokOzetleri)
        .values({ branchId: "nairobi", egitim: false, an: new Date("2026-12-21T08:00:00Z"), neden: "belge", bakiyeler: [[urun.bej, 1], [urun.gri, 5]], depoBakiyeleri: [], kasaKimligi: KASA, anahtar: randomUUID() })
        .onConflictDoUpdate({ target: [s.magazaStokOzetleri.branchId, s.magazaStokOzetleri.egitim], set: { bakiyeler: [[urun.bej, 1], [urun.gri, 5]], depoBakiyeleri: [] } });
      const pOn = await eylem.stokTamamlamaOnizlemesi(tr.data.id, "nairobi");
      assert.ok(pOn.ok, !pOn.ok ? pOn.error : "");
      assert.equal("kaynakUyarisi" in pOn.data, false, "personelin önizlemesinde kaynak uyarısı yok (kör sayım)");
      assert.deepEqual(pOn.data.ozet, { urun: 2, adet: 3 });
      assert.deepEqual(pOn.data.engeller, []);
      await oturum(kisi.mudur);
      const mOn = await eylem.stokTamamlamaOnizlemesi(tr.data.id, "nairobi");
      assert.ok(mOn.ok);
      assert.deepEqual(mOn.data.kaynakUyarisi, { satirlar: [{ ad: "Duvet Cover Beige", aktarilan: 2, bilinen: 1 }], toplam: 1, an: "2026-12-21T08:00:00.000Z" });

      // Uyarı engel değil: personel tamamlar; liste yerleriyle
      await oturum(kisi.personel);
      const tamam = await eylem.stokBelgesiniTamamla(tr.data.id, tr.data.surum);
      assert.ok(tamam.ok, !tamam.ok ? tamam.error : "");
      assert.equal(tamam.data.durum, "onaylandi");
      const tl = await eylem.stokBelgeleriniListele("nairobi", { tur: "transfer" });
      assert.ok(tl.ok);
      const ts = tl.data.belgeler.find((x) => x.id === tr.data.id);
      assert.deepEqual([ts?.durum, ts?.netUrun, ts?.adet, ts?.depo, ts?.hedefDepo], ["onaylandi", 2, 3, null, { id: arka, ad: "Back room" }]);

      // Depolu mal kabul ve çıkış: yer başlıkta; bulunmayan depo ekranın koduyla
      const mk = await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "24KE0007777", depo: arka });
      assert.ok(mk.ok, !mk.ok ? mk.error : "");
      assert.deepEqual((await b.fisBasligi(kisi.personel, mk.data.id, "nairobi", "mal_kabul", db)).depo, { id: arka, ad: "Back room" });
      const cx = await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "hasar", depo: arka });
      assert.ok(cx.ok, !cx.ok ? cx.error : "");
      assert.equal(depoKodu(await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "hasar", depo: 2_000_000_000 })), "yok");

      // Kasa (seviye 3) transferi yerleriyle ve depo listesiyle alır
      const l3 = await kasa.belgeListesi("nairobi", KASA, null, db, 3);
      assert.deepEqual(l3.depolar, [{ id: arka, ad: "Back room", kod: "BR", aktif: true }]);
      const giden = l3.belgeler.find((x) => x.id === tr.data.id) as Record<string, unknown> | undefined;
      assert.ok(giden, "kasa listesinde transfer var");
      assert.deepEqual([giden.tur, giden.durum, giden.depo, giden.hedefDepo], ["transfer", "onaylandi", undefined, arka]);

      // Kasa eskiyse ve İç depolar kapalıysa transfer açılmaz (ekranın koduyla)
      await seviyeYaz(2);
      assert.equal(depoKodu(await eylem.stokBelgesiAc("nairobi", { tur: "transfer", hedefDepo: arka })), "kasa_eski");
      await ozellik(STOKLU);
      assert.equal(depoKodu(await eylem.stokBelgesiAc("nairobi", { tur: "transfer", hedefDepo: arka })), "kapali");
      await oturum(kisi.mudur);
      for (const id of [mk.data.id, cx.data.id]) assert.ok((await eylem.stokBelgesiniIptalEt(id, "Deneme belgesi", (await belgeOku(id)).surum)).ok);
    } finally {
      // Numune testinin bıraktığı seviye
      await ozellik(STOKLU);
      await seviyeYaz(2);
    }
  });

  // ---------------------------------------------------------------- Dosyadan ekleme

  const csv = (satirlar: (string | number | null)[][], baslik = "Barcode,SKU,Quantity") => new TextEncoder().encode([baslik, ...satirlar.map((x) => x.map((h) => h ?? "").join(","))].join("\r\n") + "\r\n");
  const form = (bayt: Uint8Array, ek: Record<string, string> = {}, ad = "packing-list.csv") => {
    const f = new FormData();
    f.set("dosya", new File([new Uint8Array(bayt)], ad));
    for (const [a, v] of Object.entries(ek)) f.set(a, v);
    return f;
  };
  const cihazOf = (bayt: Uint8Array) => dosyaCihazi(createHash("sha256").update(bayt).digest("hex"));
  const dosyaKodu = (r: { ok: boolean; kod?: string }) => (r.ok ? "ok" : r.kod);
  const olaylarOf = (belge: number) => db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, belge));
  /** Belgenin ürün başına net toplamı (ürünsüz okutma barkoduyla) */
  const netOf = async (belge: number) => {
    const net = new Map<string, number>();
    for (const o of await olaylarOf(belge)) net.set(String(o.urunId ?? o.barkod), (net.get(String(o.urunId ?? o.barkod)) ?? 0) + o.adet);
    return Object.fromEntries([...net].filter(([, v]) => v !== 0));
  };
  const malKabulAc = async (no: string, ek: Record<string, unknown> = {}) => {
    const r = await eylem.stokBelgesiAc("nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: no, tedarikciAdi: "Acme Textiles", ...ek });
    assert.ok(r.ok, !r.ok ? r.error : "");
    return r.data;
  };
  const onizle = async (belge: number, bayt: Uint8Array) => {
    const r = await dosyaEylem.magazaMalKabulDosyasiOnizle("nairobi", belge, form(bayt));
    assert.ok(r.ok, !r.ok ? r.metin : "");
    assert.ok(r.deger.tur === "onizleme", r.deger.tur === "dosya_hatasi" ? JSON.stringify(r.deger.hatalar) : "");
    return r.deger;
  };
  const yukle = async (belge: number, bayt: Uint8Array, ozet: string, atla = false) => {
    const r = await dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", belge, form(bayt, { ozet, ...(atla ? { atla: "1" } : {}) }));
    assert.ok(r.ok, !r.ok ? r.metin : "");
    return r.deger;
  };

  test("mal kabule dosyadan ekleme: satırlar okutma olayı, bilinmeyen barkod bekler, bilinmeyen stok kodu ve küsurat yazılmaz; ikinci yükleme uyarır; geri alınır", async () => {
    await k.urunOlustur(kisi.ana, "nairobi", { ad: "Mug", sku: "MUG-1", barkod: "8680000000105", kategoriYolu: "Kitchen > Mugs", fiyat: 500_00 });
    const mug = (await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.sku, "MUG-1")))[0].id;
    // Okutan ekler: personel
    await oturum(kisi.personel);
    const mk = await malKabulAc("INV-0200");
    assert.equal((await gonder(kisi.personel, mk.id, TELEFON_A, [olay("8680000000013", 2)])).durum, 200);
    const dosya = csv([
      ["8680000000013", null, 5],
      [null, "mug-1", 3],
      ["8680000000990", null, 4],
      ["8680000000990", null, 2],
      [null, "NO-SUCH", 1],
      ["8680000000020", null, "2.5"],
      ["8680000000020", null, "abc"],
    ]);
    const on = await onizle(mk.id, dosya);
    const sorun = (satir: number) => on.satirlar.find((x) => x.satir === satir)?.sorunlar.map((x) => x.kod) ?? [];
    assert.ok(sorun(4).includes("bekleyen_barkod"), `bilinmeyen barkod: ${sorun(4)}`);
    assert.deepEqual([sorun(6), sorun(7).length, sorun(8).length], [["bilinmeyen_sku"], 1, 1], "yazılmayan satırlar nedeniyle listede");
    assert.deepEqual([on.sayilar.yazilacak, on.sayilar.atlanan, on.sayilar.bekleyen, on.sayilar.onceden], [4, 3, 1, 0]);
    assert.deepEqual(on.notlar.filter((x) => x.kod.startsWith("dosya_")), []);
    assert.equal((await olaylarOf(mk.id)).length, 1, "önizleme yazmaz");
    // Sorunlu satır varken atlama onayı ister
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", mk.id, form(dosya, { ozet: on.ozet }))), "atla");
    // Önizlenenden başka dosya önizlemenin özetiyle yazılmaz
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", mk.id, form(csv([["8680000000013", null, 50]]), { ozet: on.ozet, atla: "1" }))), "degisti");
    assert.equal((await gonder(kisi.personel, mk.id, TELEFON_A, [olay("8680000000013")])).durum, 200);
    const son = await yukle(mk.id, dosya, (await onizle(mk.id, dosya)).ozet, true);
    assert.deepEqual([son.yazilan, son.atlanan, son.onceden, son.bekleyen], [4, 3, 0, 1]);
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 8, [mug]: 3, "8680000000990": 6 });
    const yazilan = (await olaylarOf(mk.id)).filter((x) => x.cihaz === cihazOf(dosya));
    assert.equal(yazilan.length, 4, "satır başına bir okutma olayı");
    assert.ok(yazilan.every((x) => x.kisiAdi === kisi.personel.name && Math.abs(x.zaman.getTime() - Date.now()) < 60_000), "yazan ve yükleme anı");

    // Aynı dosya ikinci kez: uyarır, hiçbir şey yazmaz
    const on2 = await onizle(mk.id, dosya);
    assert.ok(on2.notlar.some((x) => x.kod === "dosya_onceden"), "aynı dosya uyarısı");
    assert.deepEqual([on2.sayilar.yazilacak, on2.sayilar.onceden], [0, 4]);
    const ikinci = await dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", mk.id, form(dosya, { ozet: on2.ozet, atla: "1" }));
    assert.ok(dosyaKodu(ikinci) === "yazilacak_yok" || (ikinci.ok && ikinci.deger.yazilan === 0), JSON.stringify(ikinci));
    assert.equal((await netOf(mk.id))[String(urun.bej)], 8, "ikinci yükleme saymaz");

    // Aynı dosya başka mal kabulde: uyarır, engellemez; sayımda değil
    const diger = await malKabulAc("INV-0201");
    const baska = (await onizle(diger.id, dosya)).notlar.find((x) => x.kod === "dosya_baska_belgede");
    assert.equal(baska?.param?.belgeler, `#${mk.id}`);

    // Bekleyen barkod Tamamla'yı okutmadaki gibi durdurur; ürün tanıtılınca kendiliğinden bağlanır
    const engel = await eylem.stokTamamlamaOnizlemesi(mk.id, "nairobi");
    assert.ok(engel.ok && engel.data.engeller.some((x) => x.kod === "bilinmeyen"), JSON.stringify(engel));
    assert.equal(hata(await eylem.stokBelgesiniTamamla(mk.id, mk.surum)), "bilinmeyen");
    const vazo = (await k.urunOlustur(kisi.ana, "nairobi", { ad: "Vase", barkod: "8680000000990", kategoriYolu: "Home > Decor", fiyat: 900_00 })).urun.id;
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 8, [mug]: 3, [vazo]: 6 });

    // Dosyalar listesi, geri alma (telefonun okuttuğu durur), ikinci geri alma etkisiz, yeniden yükleme
    const liste = await dosyaEylem.magazaMalKabulDosyalari("nairobi", mk.id);
    assert.ok(liste.ok && liste.deger.length === 1, JSON.stringify(liste));
    const geri = await dosyaEylem.magazaMalKabulDosyasiniGeriAl("nairobi", mk.id, cihazOf(dosya));
    assert.ok(geri.ok, !geri.ok ? geri.metin : "");
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 3 });
    await dosyaEylem.magazaMalKabulDosyasiniGeriAl("nairobi", mk.id, cihazOf(dosya));
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 3 }, "ikinci geri alma etkisiz");
    assert.equal((await onizle(diger.id, dosya)).notlar.some((x) => x.kod === "dosya_baska_belgede"), false, "geri alınmış dosya uyarmaz");
    await yukle(mk.id, dosya, (await onizle(mk.id, dosya)).ozet, true);
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 8, [mug]: 3, [vazo]: 6 }, "geri alınan dosya yeniden yüklenir");
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiniGeriAl("nairobi", diger.id, cihazOf(dosya))), "dosya_yok");

    // Okutma sayfası "yeniden okutmayın" uyarısını açılırken bilir (bağlantı hemen kesilse de telefondaki bilgi eksik kalmaz)
    const baslikta = async (id: number) => (await b.fisBasligi(kisi.personel, id, "nairobi", "mal_kabul", db)).dosyaVar;
    assert.equal(await baslikta(mk.id), true);
    assert.equal(await baslikta(diger.id), undefined, "dosyası olmayan ya da geri alınan mal kabulde anahtar yok");

    // Tamamlanır; kapanmış belgeye eklenmez ve geri alınmaz, dosyaları okunur; işlem geçmişinde satırı var
    const tamam = await eylem.stokBelgesiniTamamla(mk.id, (await belgeOku(mk.id)).surum);
    assert.ok(tamam.ok, !tamam.ok ? tamam.error : "");
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiOnizle("nairobi", mk.id, form(dosya))), "kapali");
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", mk.id, form(dosya, { ozet: on.ozet, atla: "1" }))), "kapali");
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiniGeriAl("nairobi", mk.id, cihazOf(dosya))), "kapali");
    assert.ok((await dosyaEylem.magazaMalKabulDosyalari("nairobi", mk.id)).ok);
    const gecmis = await db.select({ action: s.activityLog.action }).from(s.activityLog).where(eq(s.activityLog.branchId, "nairobi"));
    for (const ad of ["Mal kabule dosyadan eklendi", "Mal kabule dosyadan eklenen satırlar geri alındı"]) assert.ok(gecmis.some((x) => x.action === ad), ad);
  });

  test("mal kabule dosyadan ekleme: arşivdeki ürün uyarır; başka tür, şube ve kafe reddedilir; depolu mal kabul", async () => {
    await oturum(kisi.mudur);
    const mk = await malKabulAc("INV-0210");
    const dosya = csv([["8680000000020", null, 2]]);
    await db.update(s.perakendeUrunler).set({ arsivlendiAt: new Date() }).where(eq(s.perakendeUrunler.id, urun.gri));
    try {
      const on = await onizle(mk.id, dosya);
      assert.deepEqual(on.satirlar[0].sorunlar.map((x) => x.kod), ["arsivdeki_urun"]);
      assert.equal(on.sayilar.yazilacak, 1);
    } finally {
      await db.update(s.perakendeUrunler).set({ arsivlendiAt: null }).where(eq(s.perakendeUrunler.id, urun.gri));
    }
    // Başlığı eksik ve boş dosya; dosya seçilmemiş
    const basliksiz = await dosyaEylem.magazaMalKabulDosyasiOnizle("nairobi", mk.id, form(csv([["8680000000020"]], "Barcode")));
    assert.ok(basliksiz.ok && basliksiz.deger.tur === "dosya_hatasi", JSON.stringify(basliksiz));
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiOnizle("nairobi", mk.id, new FormData())), "dosya_secin");
    // Stok çıkışı ve sayım bu yoldan yüklenmez
    const cikis = await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "hasar" });
    assert.ok(cikis.ok, !cikis.ok ? cikis.error : "");
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiOnizle("nairobi", cikis.data.id, form(dosya))), "belge_yok");
    assert.ok((await eylem.stokBelgesiniIptalEt(cikis.data.id, "Deneme belgesi")).ok);
    // Başka mağazanın müdürü ve kafe
    await oturum(kisi.mombasaMuduru);
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiOnizle("nairobi", mk.id, form(dosya))), "yetki_yok");
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiOnizle("mombasa", mk.id, form(dosya))), "belge_yok");
    await oturum(kisi.ana);
    for (const sube of ["tuzla", "marina"])
      for (const r of [
        await dosyaEylem.magazaMalKabulDosyasiOnizle(sube, mk.id, form(dosya)),
        await dosyaEylem.magazaMalKabulDosyasiYukle(sube, mk.id, form(dosya, { ozet: "0".repeat(64) })),
        await dosyaEylem.magazaMalKabulDosyalari(sube, mk.id),
        await dosyaEylem.magazaMalKabulDosyasiniGeriAl(sube, mk.id, cihazOf(dosya)),
      ])
        assert.deepEqual([r.ok, r.ok ? null : r.metin], [false, b.STOK_PERAKENDE_DEGIL], sube);
    assert.equal((await olaylarOf(mk.id)).length, 0);

    // Depolu mal kabul: yer belgenin başlığında kalır, satırlar aynı yoldan yazılır
    const [depo] = await db.insert(s.magazaDepolari).values({ branchId: "nairobi", ad: "File room" }).returning({ id: s.magazaDepolari.id });
    await db.update(s.magazaStokBelgeleri).set({ depoId: depo.id }).where(eq(s.magazaStokBelgeleri.id, mk.id));
    await oturum(kisi.personel);
    await yukle(mk.id, dosya, (await onizle(mk.id, dosya)).ozet);
    assert.deepEqual([await netOf(mk.id), (await belgeOku(mk.id)).depoId], [{ [urun.gri]: 2 }, depo.id]);
    await oturum(kisi.mudur);
    assert.ok((await eylem.stokBelgesiniIptalEt(mk.id, "Deneme belgesi")).ok);
  });

  test("mal kabule dosyadan ekleme: önizlemeden sonra başka mal kabule eklenen dosya uyarı görülmeden yazılmaz; aynı anda iki belgeye yalnız biri yazar", async () => {
    await oturum(kisi.personel);
    const [a, c] = [await malKabulAc("INV-0220"), await malKabulAc("INV-0221")];
    const dosya = csv([["8680000000013", null, 4]]);
    // İki kişi kendi belgesinde önizler: ikisinde de uyarı yok
    const [onA, onC] = [await onizle(a.id, dosya), await onizle(c.id, dosya)];
    assert.deepEqual([onA.notlar, onC.notlar], [[], []]);
    await yukle(a.id, dosya, onA.ozet);
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", c.id, form(dosya, { ozet: onC.ozet }))), "degisti");
    assert.deepEqual(await netOf(c.id), {}, "bayat önizleme yazmaz");
    // Yeni önizleme uyarır; uyarıyı gören yine ekleyebilir
    const uyarili = await onizle(c.id, dosya);
    assert.equal(uyarili.notlar.find((x) => x.kod === "dosya_baska_belgede")?.param?.belgeler, `#${a.id}`);
    await yukle(c.id, dosya, uyarili.ozet);
    assert.deepEqual(await netOf(c.id), { [urun.bej]: 4 });
    // Gerçekten aynı anda: sıraya girer, ikincisi yeniden önizler
    for (let i = 0; i < 5; i++) {
      const esli = csv([["8680000000013", null, 100 + i]]);
      const [x, y] = [await onizle(a.id, esli), await onizle(c.id, esli)];
      const r = await Promise.all([
        dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", a.id, form(esli, { ozet: x.ozet })),
        dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", c.id, form(esli, { ozet: y.ozet })),
      ]);
      assert.deepEqual(r.map(dosyaKodu).sort(), ["degisti", "ok"], `eşzamanlı ${i}`);
    }
    await oturum(kisi.mudur);
    for (const x of [a, c]) assert.ok((await eylem.stokBelgesiniIptalEt(x.id, "Deneme belgesi")).ok, "iptal");
  });

  test("mal kabule dosyadan ekleme: elle düzeltilen satır dosya yeniden yüklenince eklenmez; okutma ekranı dosyadan satır olduğunu bilir", async () => {
    await oturum(kisi.personel);
    const mk = await malKabulAc("INV-0230");
    const ekran = async () => (await cagir(belgeRoute, "GET", "/api/magaza/sayim/belge", { sorgu: { sube: "nairobi", belge: String(mk.id), cihaz: TELEFON_A } })).govde?.dosyadan;
    assert.equal(await ekran(), false);
    const dosya = csv([["8680000000013", null, 10], ["8680000000020", null, 5]]);
    await yukle(mk.id, dosya, (await onizle(mk.id, dosya)).ozet);
    assert.equal(await ekran(), true);
    const satir = (await olaylarOf(mk.id)).find((x) => x.adet === 10)!;
    const duzelt = await eylem.stokAdetDuzelt(mk.id, { olayId: satir.id, yeniAdet: 8, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: TELEFON_A, zaman: simdi(), gonderim: simdi() });
    assert.ok(duzelt.ok, !duzelt.ok ? duzelt.error : "");
    const on = await onizle(mk.id, dosya);
    assert.deepEqual([on.sayilar.yazilacak, on.sayilar.onceden], [0, 2]);
    assert.deepEqual(on.satirlar.find((x) => x.satir === 2)?.sorunlar.map((x) => x.kod), ["elle_degisti"]);
    await yukle(mk.id, dosya, on.ozet);
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 8, [urun.gri]: 5 }, "düzeltilen adet iki kez eklenmez");
    // Başka dosyadaki aynı ürün: elle düzeltilmiş adet "zaten var" uyarısında tam görünür
    const ikinci = await onizle(mk.id, csv([["8680000000013", null, 1]]));
    assert.deepEqual(ikinci.satirlar[0].sorunlar.map((x) => [x.kod, x.param?.sayilan]), [["zaten_sayilmis", 8]]);
    // Dosya geri alınınca elle düzeltilen kalır; yeniden yükleme yalnız dosyayla geri alınan satırı yazar
    await dosyaEylem.magazaMalKabulDosyasiniGeriAl("nairobi", mk.id, cihazOf(dosya));
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 8 });
    assert.equal(await ekran(), false);
    await yukle(mk.id, dosya, (await onizle(mk.id, dosya)).ozet);
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 8, [urun.gri]: 5 });
    await oturum(kisi.mudur);
    assert.ok((await eylem.stokBelgesiniIptalEt(mk.id, "Deneme belgesi")).ok, "iptal");
  });

  test("mal kabule dosyadan ekleme: barkodu tanınmayan satır stok koduyla eşlenir; ayrı ürünlerin barkodu ve stok kodu uyarır; toplam satırı yazılmaz", async () => {
    const tepsi = (await k.urunOlustur(kisi.ana, "nairobi", { ad: "Tray", sku: "TRAY-1", kategoriYolu: "Kitchen > Trays", fiyat: 700_00 })).urun.id;
    await oturum(kisi.personel);
    const mk = await malKabulAc("INV-0240");
    const dosya = csv([["8680000000785", "tray-1", 6], ["8680000000013", "TRAY-1", 2], ["TOTAL", null, 8]]);
    const on = await onizle(mk.id, dosya);
    const kodlar = Object.fromEntries(on.satirlar.map((x) => [x.satir, x.sorunlar.map((p) => p.kod)]));
    assert.deepEqual(kodlar, { 2: ["sku_ile_eslesti"], 3: ["sku_baska_urun"], 4: ["barkod_degil"] });
    assert.deepEqual([on.sayilar.adet, on.sayilar.bekleyen], [8, 0]);
    await yukle(mk.id, dosya, on.ozet, true);
    assert.deepEqual(await netOf(mk.id), { [tepsi]: 6, [urun.bej]: 2 });
    const pencere = await eylem.stokTamamlamaOnizlemesi(mk.id, "nairobi");
    assert.ok(pencere.ok && pencere.data.engeller.length === 0, JSON.stringify(pencere));
    await oturum(kisi.mudur);
    assert.ok((await eylem.stokBelgesiniIptalEt(mk.id, "Deneme belgesi")).ok, "iptal");
  });

  test("mal kabule dosyadan ekleme: önizlemeden sonra aynı mal kabule giren adet görülmeden üstüne eklenmez", async () => {
    await oturum(kisi.personel);
    const mk = await malKabulAc("INV-0260");
    // Aynı liste iki kez kaydedilmiş: baytları ayrı, satırları aynı. İki önizlemede de uyarı yok
    const [a, c] = [csv([["8680000000013", null, 10], ["8680000000884", null, 6]]), csv([["8680000000013", null, 10], ["8680000000884", null, 6], [null, null, null]])];
    const [onA, onC] = [await onizle(mk.id, a), await onizle(mk.id, c)];
    assert.deepEqual(onC.satirlar.flatMap((x) => x.sorunlar.map((p) => p.kod)), ["bekleyen_barkod"]);
    await yukle(mk.id, a, onA.ozet);
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", mk.id, form(c, { ozet: onC.ozet }))), "degisti");
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 10, "8680000000884": 6 });
    // Yeni önizleme üstüne ekleneceğini söyler (ürün ve bekleyen barkod); gören yine ekleyebilir
    const uyarili = await onizle(mk.id, c);
    assert.deepEqual(uyarili.satirlar.map((x) => x.sorunlar.find((p) => p.kod === "zaten_sayilmis")?.param?.sayilan).sort(), [10, 6]);
    await yukle(mk.id, c, uyarili.ozet);
    assert.deepEqual(await netOf(mk.id), { [urun.bej]: 20, "8680000000884": 12 });

    // Telefon aynı ürünü okuttu: bayat önizleme yazmaz; dosyada olmayan ürünün okutması önizlemeyi bayatlatmaz
    const iki = await malKabulAc("INV-0261");
    const on = await onizle(iki.id, a);
    assert.equal((await gonder(kisi.personel, iki.id, TELEFON_A, [olay("8680000000020", 3)])).durum, 200);
    assert.equal((await onizle(iki.id, a)).ozet, on.ozet);
    assert.equal((await gonder(kisi.personel, iki.id, TELEFON_A, [olay("8680000000013", 10)])).durum, 200);
    assert.equal(dosyaKodu(await dosyaEylem.magazaMalKabulDosyasiYukle("nairobi", iki.id, form(a, { ozet: on.ozet }))), "degisti");
    assert.deepEqual(await netOf(iki.id), { [urun.gri]: 3, [urun.bej]: 10 });
    await oturum(kisi.mudur);
    for (const x of [mk, iki]) assert.ok((await eylem.stokBelgesiniIptalEt(x.id, "Deneme belgesi")).ok, "iptal");
  });

  test("Tamamla: pencere açıldıktan sonra dosya eklenir ya da geri alınırsa belge değişti; telefonun okutması eskisi gibi", async () => {
    await oturum(kisi.personel);
    const mk = await malKabulAc("INV-0270");
    const pencere = async () => {
      const r = await eylem.stokTamamlamaOnizlemesi(mk.id, "nairobi");
      assert.ok(r.ok, !r.ok ? r.error : "");
      return r.data;
    };
    const tamamla = async (p: { dosyaOlayi?: number }) => {
      const r = await eylem.stokBelgesiniTamamla(mk.id, mk.surum, p.dosyaOlayi);
      return r.ok ? "ok" : r.error;
    };
    assert.equal((await gonder(kisi.personel, mk.id, TELEFON_A, [olay("8680000000013", 2)])).durum, 200);
    const once = await pencere();
    assert.deepEqual([once.ozet, once.dosyaOlayi], [{ urun: 1, adet: 2 }, 0]);
    const dosya = csv([["8680000000020", null, 5000]]);
    await yukle(mk.id, dosya, (await onizle(mk.id, dosya)).ozet);
    assert.equal(await tamamla(once), DEGISTI_EN);
    assert.equal((await belgeOku(mk.id)).durum, "taslak");
    // Tersi: dosya düzeltilmek için geri alındı, pencere hâlâ eski toplamı gösteriyor
    const dolu = await pencere();
    assert.deepEqual(dolu.ozet, { urun: 2, adet: 5002 });
    await dosyaEylem.magazaMalKabulDosyasiniGeriAl("nairobi", mk.id, cihazOf(dosya));
    assert.equal(await tamamla(dolu), DEGISTI_EN);
    // Toplamı aynı kalan düzeltme de değişikliktir
    const bos = await pencere();
    assert.deepEqual(bos.ozet, once.ozet);
    assert.equal(await tamamla(once), DEGISTI_EN);
    // Telefonun okutması sayıya girmez: davranış aynı
    assert.equal((await gonder(kisi.personel, mk.id, TELEFON_A, [olay("8680000000013")])).durum, 200);
    assert.equal(await tamamla(bos), "ok");
    // Stok çıkışında alan yok
    const ck = await eylem.stokBelgesiAc("nairobi", { tur: "cikis", neden: "hasar" });
    assert.ok(ck.ok, !ck.ok ? ck.error : "");
    const cp = await eylem.stokTamamlamaOnizlemesi(ck.data.id, "nairobi");
    assert.ok(cp.ok && !("dosyaOlayi" in cp.data), "çıkışta alan yok");
    await oturum(kisi.mudur);
    assert.ok((await eylem.stokBelgesiniIptalEt(ck.data.id, "Deneme belgesi")).ok, "iptal");
  });

  test("mal kabule dosyadan ekleme: aynı dosyanın önizlemesi eklenmiş satırı belgedeki hâliyle anlatır", async () => {
    await oturum(kisi.personel);
    const mk = await malKabulAc("INV-0280");
    const dosya = csv([["8680000000846", "LAMP-1", 6], ["8680000000853", null, 4]]);
    await yukle(mk.id, dosya, (await onizle(mk.id, dosya)).ozet);
    // Birincisi yalnız stok koduyla kataloğa girdi, ikincisinin barkodu metreyle satılan ürüne verildi: ikisi de bekler
    await k.urunOlustur(kisi.ana, "nairobi", { ad: "Lamp", sku: "LAMP-1", kategoriYolu: "Home > Lighting", fiyat: 900_00 });
    await k.urunOlustur(kisi.ana, "nairobi", { ad: "Ribbon", barkod: "8680000000853", satisBirimi: "metre", kategoriYolu: "Home > Trim", fiyat: 50_00 });
    const on = await onizle(mk.id, dosya);
    assert.deepEqual(
      on.satirlar.map((x) => [x.satir, x.onceden, x.ad, x.sorunlar.map((p) => p.kod)]).sort((x, y) => Number(x[0]) - Number(y[0])),
      [
        [2, true, null, ["bekliyor_onceden"]],
        [3, true, null, ["onceden_adetle_degil"]],
      ],
    );
    assert.deepEqual([on.sayilar.onceden, on.sayilar.bekleyen, on.sayilar.hata], [2, 2, 0]);
    assert.ok(on.notlar.some((x) => x.kod === "dosya_onceden"), "aynı dosya uyarısı");
    const pencere = await eylem.stokTamamlamaOnizlemesi(mk.id, "nairobi");
    assert.ok(pencere.ok && pencere.data.engeller.some((x) => x.kod === "bilinmeyen" && x.sayi === 2), "önizleme Tamamla'nın engeliyle aynı şeyi söyler");
    // Söylenen yol: dosya geri alınıp yeniden eklenince satır stok koduyla ürününe yazılır
    await dosyaEylem.magazaMalKabulDosyasiniGeriAl("nairobi", mk.id, cihazOf(dosya));
    const yeni = await onizle(mk.id, dosya);
    assert.deepEqual(yeni.satirlar.find((x) => x.satir === 2)?.sorunlar.map((p) => p.kod), ["sku_ile_eslesti"]);
    await oturum(kisi.mudur);
    assert.ok((await eylem.stokBelgesiniIptalEt(mk.id, "Deneme belgesi")).ok, "iptal");
  });

  test("mal kabule dosyadan ekleme: Excel'de birleştirilmiş adet hücresi iki kez alınmaz", async () => {
    await oturum(kisi.personel);
    const mk = await malKabulAc("INV-0290");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Packing list");
    for (const x of [["Barcode", "Qty", "Carton"], ["8680000000013", 10, "C1"], [null, null, "C2"]]) ws.addRow(x);
    ws.mergeCells("A2:A3");
    ws.mergeCells("B2:B3");
    const dosya = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const r = await dosyaEylem.magazaMalKabulDosyasiOnizle("nairobi", mk.id, form(dosya, {}, "packing-list.xlsx"));
    assert.ok(r.ok && r.deger.tur === "onizleme", JSON.stringify(r));
    assert.deepEqual([r.deger.sayilar.adet, r.deger.sayilar.hata, r.deger.satirlar[0].sorunlar.map((x) => x.kod)], [10, 1, ["adet_birlesik"]]);
    await oturum(kisi.mudur);
    assert.ok((await eylem.stokBelgesiniIptalEt(mk.id, "Deneme belgesi")).ok, "iptal");
  });

  test("ölçüm: binlerce satırlık dosyadan sonra okutma, ekran, dosya listesi, Tamamla penceresi ve belge listesi bekletmez", async (t) => {
    await oturum(kisi.personel);
    // Mağazanın eski okutma geçmişi: başka belgede 80.000 olay
    const eski = await malKabulAc("INV-0250");
    await db.execute(sql`insert into magaza_stok_okutmalari (id, belge_id, urun_id, barkod, barkod_norm, adet, cihaz, zaman, istemci_zamani)
      select gen_random_uuid(), ${eski.id}, ${urun.gri}, '8680000000020', '8680000000020', 1, 'tel-eski-0000000000', now(), now() from generate_series(1, 80000)`);
    const mk = await malKabulAc("INV-0251");
    const SATIR = 8_000;
    const dosya = csv(Array.from({ length: SATIR }, (_, i) => [i % 2 ? "8680000000013" : `NV-${i}`, null, 1]));
    const sure = async (ad: string, f: () => Promise<unknown>) => {
      const bas = performance.now();
      await f();
      const ms = Math.round(performance.now() - bas);
      t.diagnostic(`${ad}: ${ms} ms`);
      return [ad, ms] as const;
    };
    const on = await onizle(mk.id, dosya);
    assert.equal(on.sayilar.yazilacak, SATIR);
    await sure("yükleme", () => yukle(mk.id, dosya, on.ozet));
    const olcum = [
      await sure("okutma", async () => assert.equal((await gonder(kisi.personel, mk.id, TELEFON_A, [olay("8680000000013")])).durum, 200)),
      await sure("ekran", async () => assert.equal((await cagir(belgeRoute, "GET", "/api/magaza/sayim/belge", { sorgu: { sube: "nairobi", belge: String(mk.id), cihaz: TELEFON_A } })).durum, 200)),
      await sure("dosya listesi", async () => {
        const l = await dosyaEylem.magazaMalKabulDosyalari("nairobi", mk.id);
        assert.ok(l.ok && l.deger[0].satir === SATIR, JSON.stringify(l));
      }),
      await sure("Tamamla penceresi", async () => {
        const o = await eylem.stokTamamlamaOnizlemesi(mk.id, "nairobi");
        assert.ok(o.ok && o.data.engeller.some((x) => x.kod === "bilinmeyen" && x.sayi === SATIR / 2), JSON.stringify(o));
      }),
      await sure("yeniden önizleme", () => onizle(mk.id, dosya)),
      await sure("belge listesi", async () => assert.ok((await eylem.stokBelgeleriniListele("nairobi", { tur: "mal_kabul" })).ok, "liste")),
    ];
    // Satır başına bütün geçmişi taramak (8.000 × 88.000) dakikalara varır; dizinle boş makinede her biri bir saniyenin altında
    assert.deepEqual(olcum.filter(([, ms]) => ms > 15_000), []);
    await oturum(kisi.mudur);
    for (const x of [eski, mk]) assert.ok((await eylem.stokBelgesiniIptalEt(x.id, "Deneme belgesi")).ok, "iptal");
  });

  test("mal kabul: barkodu olmayan ürün stok koduyla alınır; barkodlu ve arşivdeki ürünün stok kodu Tamamla'yı durdurur ve adıyla yazılır", async () => {
    await oturum(kisi.mudur);
    const k = await import("../src/server/perakende/katalog");
    const tepsi = (await k.urunOlustur(kisi.ana, "nairobi", { ad: "Serving Board", sku: "BRD-9", kategoriYolu: "Kitchen > Boards", fiyat: 700_00 })).urun.id;
    await k.urunOlustur(kisi.ana, "nairobi", { ad: "Jug", sku: "JUG-9", barkod: "8680000000570", kategoriYolu: "Kitchen > Jugs", fiyat: 700_00 });
    const eski = (await k.urunOlustur(kisi.ana, "nairobi", { ad: "Old Jar", sku: "JAR-9", kategoriYolu: "Kitchen > Jars", fiyat: 700_00 })).urun.id;
    await db.update(s.perakendeUrunler).set({ arsivlendiAt: new Date() }).where(eq(s.perakendeUrunler.id, eski));
    const mk = await malKabulAc("INV-0909");
    assert.equal((await gonder(kisi.mudur, mk.id, TELEFON_B, [olay("brd-9", 4), olay("JUG-9"), olay("JAR-9")])).durum, 200);
    assert.deepEqual(await netOf(mk.id), { [tepsi]: 4, "JUG-9": 1, "JAR-9": 1 });
    const { tamamlamaOnizlemesi } = await import("../src/server/perakende/stok-belgesi");
    const o = await tamamlamaOnizlemesi(kisi.mudur, mk.id, "nairobi", db);
    assert.deepEqual([o.engeller.map((e) => e.kod), o.bilinmeyen], [["bilinmeyen"], { kodlar: ["JAR-9", "JUG-9"], sayi: 2 }]);
    assert.ok((await eylem.stokBelgesiniIptalEt(mk.id, "Deneme belgesi")).ok);
  });

  // ---------------------------------------------------------------- Yanıtı kaybolan gönderim

  test("yanıtı kaybolan okutma ve adet düzeltmesi dört belge türünde de bir kez sayılır", async () => {
    await oturum(kisi.mudur);
    await db.update(s.branches).set({ features: [...STOKLU, "icdepo"] }).where(eq(s.branches.id, "nairobi"));
    await db.execute(sql`insert into integration_state (key, value) values ('pos_kasa_stok:nairobi', ${JSON.stringify({ seviye: 3, at: simdi() })}::jsonb)
      on conflict (key) do update set value = excluded.value`);
    const [depo] = await db.insert(s.magazaDepolari).values({ branchId: "nairobi", ad: "Resend room" }).returning({ id: s.magazaDepolari.id });
    const turler = {
      sayim: { tur: "sayim", kapsam: "tam" },
      mal_kabul: { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-0300", tedarikciAdi: "Acme Textiles" },
      cikis: { tur: "cikis", neden: "hasar" },
      transfer: { tur: "transfer", hedefDepo: depo.id },
    };
    try {
      for (const [tur, girdi] of Object.entries(turler)) {
        const ac = await eylem.stokBelgesiAc("nairobi", girdi as Parameters<typeof eylem.stokBelgesiAc>[1]);
        assert.ok(ac.ok, `${tur}: ${!ac.ok ? ac.error : ""}`);
        const id = ac.data.id;
        // Okutma: ilk gönderim yazıldı, yanıtı kayboldu; telefon aynı kimliklerle yeniden gönderir
        const ilk = [olay("8680000000013", 3), olay("8680000000020"), olay("8680000000884")];
        for (let i = 0; i < 3; i++) assert.equal((await gonder(kisi.mudur, id, TELEFON_B, ilk)).durum, 200, `${tur}: gönderim ${i}`);
        assert.deepEqual(await netOf(id), { [urun.bej]: 3, [urun.gri]: 1, "8680000000884": 1 }, `${tur}: okutma bir kez`);
        // Aynı anda iki gönderim (bağlantı dönünce)
        const es = [olay("8680000000020")];
        const ikisi = await Promise.all([gonder(kisi.mudur, id, TELEFON_B, es), gonder(kisi.mudur, id, TELEFON_B, es)]);
        assert.deepEqual(ikisi.map((x) => x.durum), [200, 200], `${tur}: eşzamanlı`);
        assert.equal((await netOf(id))[String(urun.gri)], 2, `${tur}: eşzamanlı gönderim bir kez`);
        // Adet düzeltme (geri al + yeni adet) aynı kimliklerle yinelenir
        const duzelt = [olay("8680000000013", -3, ilk[0].id), olay("8680000000013", 5)];
        for (let i = 0; i < 2; i++) assert.equal((await gonder(kisi.mudur, id, TELEFON_B, duzelt)).durum, 200, `${tur}: düzeltme ${i}`);
        assert.equal((await netOf(id))[String(urun.bej)], 5, `${tur}: düzeltme bir kez`);
        // Yeniden basan yeni kimlikle gelir: aynı okutma ikinci kez geri alınmaz
        const tekrar = await gonder(kisi.mudur, id, TELEFON_B, [olay("8680000000013", -3, ilk[0].id)]);
        assert.match(JSON.stringify(tekrar.govde), /zaten_geri_alindi/, `${tur}: ikinci geri alma reddedilir`);
        assert.equal((await netOf(id))[String(urun.bej)], 5, `${tur}: ikinci geri alma saymaz`);
        // Adet penceresi (geri alma ve yeni olay tek istekte): yanıtı kaybolan istek aynen yinelenir
        const pencere = { olayId: duzelt[1].id, yeniAdet: 8, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: TELEFON_B, zaman: simdi(), gonderim: simdi() };
        for (let i = 0; i < 2; i++) {
          const r = await eylem.stokAdetDuzelt(id, pencere);
          assert.ok(r.ok, `${tur}: adet penceresi ${i}: ${!r.ok ? r.error : ""}`);
        }
        assert.equal((await netOf(id))[String(urun.bej)], 8, `${tur}: adet penceresi bir kez`);
        const oncesi = (await olaylarOf(id)).length;
        // Belge kapandıktan sonra gelen yeniden gönderim de yazmaz
        assert.ok((await eylem.stokBelgesiniIptalEt(id, "Deneme belgesi")).ok, `${tur}: iptal`);
        assert.equal((await gonder(kisi.mudur, id, TELEFON_B, [...ilk, ...duzelt])).durum, 200, `${tur}: kapandıktan sonra`);
        assert.equal((await olaylarOf(id)).length, oncesi, `${tur}: kapanan belgeye yazılmaz`);
      }
    } finally {
      await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, "nairobi"));
      await db.execute(sql`update integration_state set value = ${JSON.stringify({ seviye: 2, at: simdi() })}::jsonb where key = 'pos_kasa_stok:nairobi'`);
    }
  });
});
