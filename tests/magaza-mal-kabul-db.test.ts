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
//   seviye 3 listesinde yerleriyle; depo cümleleri ekranın koduna çevrilir.
// Kafenin çıktısının (Tuzla, Marina, Tümü) aynı kaldığı tests/stok-belgesi-sabit-db.test.ts'te.
//
// MAL_KABUL_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-mal-kabul-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { depoHataKodu } from "../src/lib/perakende/ic-depo-metin";
import { fisEylemHatasi, fisAcmaHatasi } from "../src/lib/perakende/mal-kabul";
import { BELGE_DEGISTI } from "../src/lib/perakende/sayim-onay";
import * as s from "../src/server/db/schema";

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
    assert.deepEqual([eski.ok, !eski.ok && eski.error], [false, BELGE_DEGISTI]);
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
});
